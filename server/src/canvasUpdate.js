import {execFile,spawn} from 'node:child_process'
import {promisify} from 'node:util'
import {existsSync} from 'node:fs'
import path from 'node:path'

export function canvasUpdate(app,root,queue,agent){
  const git=async(...args)=>(await promisify(execFile)('git',args,{
    cwd:root,windowsHide:true,timeout:90000,
    env:{...process.env,GIT_TERMINAL_PROMPT:'0',GCM_INTERACTIVE:'never'}
  })).stdout.trim()
  let checking=false, target='', stopping=false
  const busy=()=>queue.running || queue.jobs.some(j=>['running','queued'].includes(j.status)) ||
    agent.tasks.some(t=>t.status==='running')
  app.post('/api/canvas-update/:action',async(req,res)=>{
    if(req.get('origin')!=='http://'+req.get('host') || req.get('X-Hig-Update')!=='1')return res.sendStatus(403)
    if(checking||stopping)return res.status(409).json({error:'已有更新正在进行'})
    checking=true
    let error='请通过 Git 克隆安装，并确认已安装 Git。'
    try {
      if(!existsSync(path.join(root,'.git')))throw Error()
      const head=await git('rev-parse','HEAD')
      error='仅支持从 Hig-Canvas 官方仓库的 main 分支更新。'
      if(await git('branch','--show-current')!=='main' ||
        !/^https:\/\/github\.com\/Qiubihuang\/Hig-Canvas(\.git)?$/i.test(await git('remote','get-url','origin')))throw Error()
      error='检测到本地代码修改，请先提交或处理改动。'
      await git('diff','--quiet','HEAD','--')
      if(req.params.action==='check'){
        target=''
        error='无法连接 GitHub，请检查网络和仓库访问权限。可在项目目录运行 git fetch origin 登录后重试。'
        await git('-c','http.version=HTTP/1.1','fetch','--no-tags','origin','main')
        const next=await git('rev-parse','FETCH_HEAD')
        if(head!==next){
          error='本机版本领先或已分叉，无法自动快进更新。'
          await git('merge-base','--is-ancestor',head,next)
          target=next
        }
        return res.json({version:head.slice(0,7),target})
      }
      if(req.params.action!=='apply'||!target||target!==req.body?.target)return res.status(409).json({error:'请重新检查版本'})
      error='无法快进更新，请检查本地版本。'
      await git('merge-base','--is-ancestor',head,target)
      if(busy())return res.status(409).json({error:'请等待生成和创作任务完成后再试。'})
      if(process.platform==='darwin')return res.status(409).json({error:'请先关闭服务，再双击「update.command」完成更新。'})
      error='更新窗口启动失败，请关闭服务后双击 update.cmd。'
      queue.saveState()
      const child=spawn('cmd.exe',['/d','/c','update.cmd'],{
        cwd:root,detached:true,stdio:'ignore',env:{...process.env,HIG_TARGET:target,HIG_PARENT:String(process.pid)}
      })
      await new Promise((resolve,reject)=>{child.once('spawn',resolve);child.once('error',reject)})
      child.unref()
      stopping=true
      res.json({ok:true})
      setTimeout(()=>process.exit(0),800)
    } catch {res.status(409).json({error})}
    finally {checking=false}
  })
}
