import {spawn} from 'node:child_process'
import {createInterface} from 'node:readline'
import {randomUUID} from 'node:crypto'
import {setTimeout as sleep} from 'node:timers/promises'
import {resolveCli} from './agentClients.js'
import {syncSkills} from './webSkills.js'

async function connect(signal,work){
  const [exe,...args]=resolveCli('codex')||[]
  if(!exe)throw Error('需要安装 Codex CLI 并登录 LibTV MCP')
  const child=spawn(exe,[...args,'app-server','-c','mcp_servers.libtv.url="https://mcp.liblib.tv/mcp"'],{windowsHide:true,stdio:['pipe','pipe','ignore']})
  const lines=createInterface({input:child.stdout})[Symbol.asyncIterator]()
  const stop=()=>child.kill()
  signal.addEventListener('abort',stop)
  child.on('error',stop)
  child.stdin.on('error',stop)
  let seq=0
  async function rpc(method,params,notify=false){
    signal.throwIfAborted()
    const id=notify?undefined:++seq
    child.stdin.write(JSON.stringify({jsonrpc:'2.0',id,method,params})+'\n')
    if(notify)return
    for(;;){
      const {value,done}=await lines.next()
      if(done)throw Error('Codex 连接中断或超时，请检查 LibTV 授权')
      const msg=JSON.parse(value)
      if(msg.id!==id||msg.method)continue
      if(msg.error)throw Error('LibTV MCP 不可用，请检查网络和 OAuth 登录')
      return msg.result
    }
  }
  try{
    await rpc('initialize',{clientInfo:{name:'hig_skills',version:'1.0'},capabilities:{experimentalApi:true}})
    await rpc('initialized',{},true)
    const {thread}=await rpc('thread/start',{ephemeral:true,sandbox:'read-only',approvalPolicy:'never'})
    return await work(async(tool,args)=>{
      const r=await rpc('mcpServer/tool/call',{server:'libtv',threadId:thread.id,tool,arguments:args})
      const text=r.content?.[0]?.text||''
      if(r.isError||!text.includes('{'))throw Error('LibTV 请求失败，请检查授权和项目权限')
      const data=JSON.parse(text.slice(text.indexOf('{')))
      if(data.status==='blocked')throw Error('LibTV 未允许本次操作 '+(data.code||''))
      return data
    })
  }finally{signal.removeEventListener('abort',stop);stop()}
}

export async function collect(call,projectId,selection,signal){
  const {canEdit}=await call('target_project',{projectId})
  if(!canEdit)throw Error('请使用有编辑权限的测试画布')
  const parts=[]
  let runId
  for(let i=1;i<=6;i++){
    const message=(i===1?'请按原文提供此技能可公开分享的 Markdown 内容，从第一行开始。':'请从上次停下的位置继续下一段，不重复。')+
      '每段不超过 1500 字符，保留格式，不改写，仅返回正文。末尾另起一行标记【待续】或【全文结束】。无法提供请回复【不可用】。仅文字，不执行技能，不修改画布，不生成素材。'
    const run=await call('run_agent',{projectId,...(runId?{runId}:{skills:[selection]}),message,autoGenerate:false,idempotencyKey:randomUUID()})
    if(!run.runId||run.projectId!==projectId)throw Error('无法确认运行所属画布')
    runId=run.runId
    let status
    do{
      await sleep(3500,undefined,{signal})
      status=await call('get_agent_status',{projectId,runId})
    }while(!status.isTerminal)
    if(status.status!=='completed')throw Error('远端任务未完成，未写入技能')
    const text=status.recentMessages?.filter(m=>m.role==='assistant').at(-1)?.preview?.trim()||''
    const match=text.match(/^([\s\S]+?)\s*【(待续|全文结束)】$/)
    if(!match||text.includes('【不可用】')||!match[1].trim()||parts.includes(match[1]))throw Error('回复缺段、重复或未提供可用正文，已停止')
    parts.push(match[1])
    if(match[2]==='全文结束')return {body:parts.join('\n\n'),rounds:i}
  }
  throw Error('已达 6 轮上限，未取得结束标记')
}

let active=false
export function registerLibTv(app,manager,scan){
  app.post('/api/prompt-skills/libtv-online',async(req,res)=>{
    if(req.get('X-Hig-Sync')!=='1'||!req.is('application/json'))return res.sendStatus(403)
    if(active)return res.status(409).json({error:'已有 LibTV 请求进行中'})
    const {query,ref,space,confirm}=req.body
    if(typeof query!=='string'||!query.trim()||query.length>200)return res.status(400).json({error:'请输入技能关键词'})
    const controller=new AbortController()
    res.on('close',()=>controller.abort())
    const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(ref?360000:60000)])
    active=true
    try{
      const result=await connect(signal,async call=>{
        const data=await call('search_skill_templates',{query,pageSize:20})
        if(!Array.isArray(data.candidates))throw Error('无法读取技能目录')
        if(!ref)return {items:data.candidates.map(({name,description,skillRefId,version})=>({name,description,skillRefId,version}))}
        const item=data.candidates.find(x=>x.skillRefId===ref)
        if(!item?.selection||confirm!==true||!/^\d+$/.test(space))throw Error('请确认技能和测试空间编号')
        scan()
        const local=manager.listSkills().find(s=>s.id.startsWith('local_web_')&&(s.body.includes('name: '+ref.split('/').at(-1)+'\n')||s.description.includes(ref)))
        if(local)return {name:local.name,status:'已找到本地版本',rounds:0}
        const projects=(await call('list_projects',{pageSize:100})).data.projectMetaList.filter(p=>String(p.projectSpaceId)===space)
        if(projects.length!==1)throw Error('需要仅含一张画布的测试空间，请核对编号')
        const {body,rounds}=await collect(call,projects[0].uuid,item.selection,signal)
        const [saved]=syncSkills(manager,[{name:item.name+' · 对话版',key:'agent-reply:'+ref,description:'Agent 分段回复，未经原文核验 · '+ref,files:{'SKILL.md':body}}])
        if(saved.reason)throw Error(saved.reason)
        return {...saved,rounds}
      })
      res.json(result)
    }catch(e){res.status(400).json({error:signal.aborted?'等待超时，请检查远端对话':e.message})}
    finally{active=false}
  })
}
