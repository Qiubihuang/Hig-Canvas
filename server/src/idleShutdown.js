import fs from 'node:fs'
import path from 'node:path'

export const idleMs=6*60*60*1000

export function idleController({now=Date.now,busy,stop}){
  let last=now()
  const clients=new Map()
  function touch(){ last=now() }
  function attach(ws){
    touch()
    clients.set(ws,false)
    ws.on('close',()=>{clients.delete(ws);if(!clients.size)touch()})
    ws.on('message',raw=>{
      if(raw.length>100)return
      let msg
      try{msg=JSON.parse(raw.toString())}catch{return}
      if(msg?.type!=='canvas-idle')return
      clients.set(ws,msg.safe===true)
      if(msg.active){touch();checking=0}
    })
  }
  let checking=0
  function tick(){
    if(busy()||now()-last<idleMs){checking=0;return}
    if(!clients.size)return stop()
    if(!checking){
      checking=now()
      for(const ws of clients.keys()){
        clients.set(ws,false)
        if(ws.readyState===1)ws.send('{"type":"idle-check"}')
      }
    }else if([...clients.values()].every(Boolean))stop()
    else if(now()-checking>=60000)checking=0
  }
  return {touch,attach,tick,reset(){touch();checking=0}}
}

export function installIdle({app,wss,dir,busy,stop}){
  const file=path.join(dir,'idle-shutdown.json')
  let enabled=false,requests=0
  try{enabled=JSON.parse(fs.readFileSync(file,'utf8')).enabled===true}catch{}
  const timer=idleController({busy:()=>requests>0||busy(),stop})
  wss.on('connection',timer.attach)
  app.use((req,res,next)=>{
    if(!['GET','HEAD','OPTIONS'].includes(req.method)||req.path.startsWith('/media/')||req.path.startsWith('/exports/')){
      requests++
      res.once('close',()=>{requests--})
    }
    next()
  })
  app.get('/api/system/idle',(_,res)=>res.json({enabled}))
  app.post('/api/system/idle',(req,res)=>{
    if(req.headers['x-hig-idle']!=='1'||typeof req.body?.enabled!=='boolean')return res.sendStatus(400)
    try{
      fs.mkdirSync(dir,{recursive:true})
      fs.writeFileSync(file,JSON.stringify({enabled:req.body.enabled}))
      enabled=req.body.enabled
      timer.reset()
      res.json({enabled})
    }catch{res.sendStatus(500)}
  })
  setInterval(()=>{if(enabled)timer.tick()},10000).unref()
}
