import test from 'node:test'
import assert from 'node:assert/strict'
import {build} from 'esbuild'
import {fileURLToPath} from 'node:url'

const {outputFiles}=await build({
  stdin:{contents:"export * from './components/paramPopup'; export * from './data/modelOrder'",
    resolveDir:fileURLToPath(new URL('../src/',import.meta.url))},
  bundle:true,write:false,platform:'node',format:'cjs'
})
function setup(){
  const mod={exports:{}}
  const win=new EventTarget()
  new Function('module','exports','window','innerWidth','innerHeight',outputFiles[0].text)(mod,mod.exports,win,1280,800)
  return {win,...mod.exports}
}

test('the existing model list opens synchronously, resets scrolling and closes on escape or selection',()=>{
  const {win,bindParamPopup}=setup()
  const rows={scrollTop:400}
  let top=500
  const button=Object.assign(new EventTarget(),{
    getBoundingClientRect:()=>({left:1120,top,bottom:top+32}),
    setAttribute(name,value){this[name]=value},focus(){this.focused=true},contains:t=>t===button
  })
  const panel=Object.assign(new EventTarget(),{
    style:{},hidden:true,classList:{toggle(){}},querySelector:()=>rows,contains:t=>t===panel,
    closest:()=>null
  })
  const click=()=>button.dispatchEvent(new Event('click'))
  const unbind=bindParamPopup(button,panel,'model')
  click()
  assert.equal(panel.hidden,false)
  assert.equal(button['aria-expanded'],'true')
  assert.equal(rows.scrollTop,0)
  assert.equal(panel.style.bottom,'305px')
  assert.equal(panel.style.left,'1038px')
  panel.dispatchEvent(new Event('click'))
  assert.equal(panel.hidden,false)
  win.dispatchEvent(Object.assign(new Event('keydown'),{key:'Escape'}))
  assert.equal(panel.hidden,true)
  assert.equal(button.focused,true)
  top=100
  click()
  assert.equal(panel.style.top,'137px')
  assert.equal(panel.style.bottom,'auto')
  panel.closest=selector=>selector==='.model-rows button'
  panel.dispatchEvent(new Event('click'))
  assert.equal(panel.hidden,true)
  click()
  win.dispatchEvent(new Event('pointerdown'))
  assert.equal(button['aria-expanded'],'false')
  unbind()
  click()
  assert.equal(panel.hidden,true)
})

test('cached menu search retains order, aliases, variants and the empty model',()=>{
  const {modelVersions,orderedModels,filterModels,selectedVersion}=setup()
  const choices=[{id:'gpt_image_2_5',label:'GPT Image 2.5'},{id:'seedance_2_0',label:'Seedance 2.0'}].flatMap(modelVersions)
  const rows=orderedModels(choices,'')
  assert.equal(filterModels(rows,''),rows)
  assert.equal(filterModels(rows,'即梦 fast')[0].model.value,'fast')
  assert.deepEqual(filterModels(rows,'GPT'),orderedModels(choices,'GPT'))
  assert.equal(selectedVersion({id:'',label:'无模型/后期'}).id,'')
})
