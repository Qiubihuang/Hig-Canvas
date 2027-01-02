import assert from 'node:assert/strict'
import test from 'node:test'
import {build} from 'esbuild'
import {createRequire} from 'node:module'
import {fileURLToPath} from 'node:url'

const {outputFiles}=await build({
  stdin:{contents:"export * from './components/production/layout'; export {useStudioStore as studio} from './store/studioStore'",
    resolveDir:fileURLToPath(new URL('../src/',import.meta.url))},
  bundle:true,write:false,platform:'node',format:'cjs'
})
const storage=new Map()
const sessionStorage={getItem:key=>storage.get(key)??null,setItem:(key,value)=>storage.set(key,value),removeItem:key=>storage.delete(key)}
function load(local={getItem:()=>null}){
  const mod={exports:{}}
  new Function('module','exports','require','sessionStorage','localStorage','innerWidth','requestAnimationFrame','cancelAnimationFrame',outputFiles[0].text)(
    mod,mod.exports,createRequire(import.meta.url),sessionStorage,local,1440,fn=>{fn();return 1},()=>{})
  return mod.exports
}
test('last layout wins across projects, archive defaults, reload and new sessions',()=>{
  storage.clear()
  const saved=new Map()
  const local={getItem:k=>saved.get(k)??null,setItem:(k,v)=>saved.set(k,v)}
  const ui=load(local)
  storage.set('hig.production.layout.A','managed')
  storage.set('hig.production.layout.B','simple')
  const enter=(app,projectId,archive)=>{
    app.studio.setState({projectId,production:archive?{archive:{key:'film'}}:{}})
    app.enterProjectLayout()
    return app.useFilm.getState().enabled
  }
  assert.equal(enter(ui,'A',true),true)
  ui.toggleFilm()
  assert.equal(enter(ui,'C',true),false)
  assert.equal(enter(load(local),'A',true),false)
  ui.toggleFilm()
  assert.equal(enter(ui,'B',false),true)
  storage.clear()
  assert.equal(enter(load(local),'D',false),true)
  storage.clear()
})
test('refresh preserves the canvas and collapsed panels without opening a hidden sidebar',()=>{
  const layout=load()
  layout.film({enabled:true,mode:'canvas'})
  layout.togglePane('chat')
  layout.togglePane('files')
  const next=load()
  const s=next.useFilm.getState()
  assert.equal(s.enabled,true)
  assert.equal(s.mode,'canvas')
  assert.equal(s.chat,false)
  assert.equal(s.projects,true)
  assert.equal(s.files,false)
  next.setView('canvas')
  assert.equal(next.useFilm.getState().files,false)
  next.togglePane('chat')
  assert.equal(load().useFilm.getState().chat,true)
})

test('documents and chat share a single persistent panel without changing the canvas',()=>{
  const ui=load()
  ui.film({enabled:true,mode:'canvas',reading:'chat',chat:false})
  ui.toggleReading('documents')
  const refreshed=load()
  const state=refreshed.useFilm.getState()
  assert.equal(state.mode,'canvas')
  assert.equal(state.reading,'documents')
  assert.equal(state.chat,true)
  refreshed.toggleReading('chat')
  assert.equal(refreshed.useFilm.getState().reading,'chat')
  assert.equal(refreshed.useFilm.getState().chat,true)
  refreshed.toggleReading('chat')
  assert.equal(load().useFilm.getState().chat,false)
})

test('list, canvas and grid follow the selected source in both directions',()=>{
  const {studio,film,review,switchView,useFilm}=load()
  const nodes=['a','b'].map(id=>({id,kind:'image',mediaUrl:'/media/'+id+'.jpg'}))
  const canvasId='page'
  studio.setState({nodes,activeCanvasId:canvasId,canvases:[{id:canvasId,nodes}],zoom:.37,
    focusNode:(id,zoom,animate)=>{
      assert.equal(zoom,.37)
      assert.equal(animate,true)
      studio.setState({selectedNodeIds:[id]})
    }})
  film({enabled:true,mode:'list'})
  const first={canvasId,nodeId:'a',url:'/media/a-old.jpg'}
  review(first)
  switchView('canvas')
  assert.deepEqual(studio.getState().selectedNodeIds,['a'])
  assert.equal(useFilm.getState().locatedNode,'a')
  switchView('grid')
  assert.deepEqual(useFilm.getState().choice,first)
  switchView('canvas')
  studio.setState({selectedNodeIds:['b']})
  switchView('list')
  assert.deepEqual(useFilm.getState().choice,{canvasId,nodeId:'b',url:'/media/b.jpg'})
  switchView('canvas')
  assert.deepEqual(studio.getState().selectedNodeIds,['b'])
})

test('pan follows a straight path, retargets smoothly and yields to user input',async()=>{
  const {outputFiles}=await build({entryPoints:[fileURLToPath(new URL('../src/store/navigationPan.ts',import.meta.url))],write:false,format:'cjs'})
  const mod={exports:{}}
  const win=new EventTarget()
  win.matchMedia=()=>({matches:false})
  const frames=new Map()
  let serial=0,time=0
  new Function('module','exports','window','performance','requestAnimationFrame','cancelAnimationFrame',outputFiles[0].text)(
    mod,mod.exports,win,{now:()=>time},fn=>{frames.set(++serial,fn);return serial},id=>frames.delete(id))
  function step(ms){
    time+=ms
    const jobs=[...frames.values()]
    frames.clear()
    jobs.forEach(fn=>fn(time))
  }
  let point={panX:0,panY:0}
  const go=(panX,panY)=>mod.exports.navigationPan(point,{panX,panY},next=>{point=next;return true})
  go(400,300)
  step(190)
  assert.deepEqual(point,{panX:200,panY:150})
  go(-300,150)
  assert.equal(frames.size,1)
  step(50)
  assert.ok(point.panX<200&&point.panX>0)
  step(650)
  assert.deepEqual(point,{panX:-300,panY:150})
  go(200,100)
  step(40)
  const before=point
  win.dispatchEvent(new Event('wheel'))
  step(700)
  assert.equal(point,before)
  // Navigate from storyboard 11 to the offscreen video as it loads.
  const zoom=.9906064848790251
  const centered=(x,width)=>({panX:512-(x+width/2)*zoom,panY:768*.382-(854+231/2)*zoom})
  point=centered(1172,410)
  const goal=centered(3120,408)
  go(goal.panX,goal.panY)
  const mediaResize=new Event('resize')
  Object.defineProperty(mediaResize,'target',{value:{tagName:'VIDEO'}})
  win.dispatchEvent(mediaResize)
  step(700)
  assert.deepEqual(point,goal)
  go(0,0)
  win.dispatchEvent(new Event('resize'))
  step(700)
  assert.deepEqual(point,goal)
  win.matchMedia=()=>({matches:true})
  go(100,50)
  assert.deepEqual(point,{panX:100,panY:50})
  assert.equal(frames.size,0)
})
