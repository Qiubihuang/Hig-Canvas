import assert from 'node:assert/strict'
import test from 'node:test'
import {build} from 'esbuild'
import {fileURLToPath} from 'node:url'

const src=fileURLToPath(new URL('../src/components/imageEditGeometry.ts',import.meta.url))
const result=await build({entryPoints:[src],bundle:true,write:false,format:'esm'})
const {initialEdit,rotateEdit,hitShape,between,adjustBox,tiles}=await import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].contents).toString('base64'))
const erase=await build({entryPoints:[fileURLToPath(new URL('../src/components/smartErase.ts',import.meta.url))],bundle:true,write:false,format:'esm'})
const {canClose,nearPoint,sampleBox}=await import('data:text/javascript;base64,'+Buffer.from(erase.outputFiles[0].contents).toString('base64'))

test('lasso closes only with non-collinear vertices, snap distance uses screen pixels',()=>{
  const a={x:10,y:10},b={x:16,y:10}
  assert.equal(canClose([a,b]),false)
  assert.equal(canClose([a,b,{x:20,y:10}]),false)
  assert.equal(canClose([a,b,{x:20,y:30}]),true)
  assert.equal(nearPoint(a,b,1),true)
  assert.equal(nearPoint(a,b,2),false)
})

test('selection and repair coordinates survive rotation and respect cropped source bounds',()=>{
  const edit=initialEdit(1200,800)
  edit.crop={x:200,y:100,w:800,h:600}
  edit.masks=[
    {kind:'polygon',points:[{x:220,y:130},{x:230,y:135},{x:250,y:170}]},
    {kind:'ellipse',box:{x:230,y:160,w:40,h:60}},
    {kind:'brush',points:[{x:276,y:200}],size:40},
    {kind:'subtract',points:[{x:900,y:600}],size:40}
  ]
  edit.repairs=[{x:225,y:123,turns:0,image:{}}]
  assert.deepEqual(sampleBox(edit.crop,edit.masks),{x:200,y:100,w:224,h:248})
  const r=rotateEdit(edit)
  assert.deepEqual(r.masks[0].points[0],{x:670,y:220})
  assert.deepEqual(r.masks[1].box,{x:580,y:230,w:60,h:40})
  assert.deepEqual(sampleBox(r.crop,r.masks),{x:452,y:200,w:248,h:224})
  assert.deepEqual(rotateEdit(rotateEdit(rotateEdit(r))),edit)
})

test('rotation keeps crop, ellipse, annotation and source aligned',()=>{
  const edit={...initialEdit(600,800),crop:{x:20,y:60,w:500,h:700},marks:[
    {kind:'ellipse',box:{x:40,y:200,w:100,h:150},filled:true,color:'#123abc'},
    {kind:'pen',points:[{x:40,y:250},{x:180,y:500}],color:'#fff'}
  ]}
  const r=rotateEdit(edit)
  assert.deepEqual(r.crop,{x:40,y:20,w:700,h:500})
  assert.deepEqual(r.marks[0].box,{x:450,y:40,w:150,h:100})
  assert.deepEqual(r.marks[1].points[0],{x:550,y:40})
  assert.deepEqual(rotateEdit(rotateEdit(rotateEdit(r))),edit)
})

test('hits the top shape and allows selecting through the corners of an ellipse',()=>{
  const box=between({x:80,y:120},{x:20,y:10})
  const marks=[{kind:'rect',box},{kind:'ellipse',box},{kind:'pen',points:[]}]
  assert.equal(hitShape(marks,{x:50,y:65}),1)
  assert.equal(hitShape(marks,{x:22,y:11}),0)
  assert.equal(hitShape(marks,{x:180,y:11}),-1)
})

test('resize edges independently, keep positive dimensions and respect cropped bounds',()=>{
  const box={x:40,y:40,w:60,h:60}
  const view={x:10,y:20,w:150,h:170}
  assert.deepEqual(adjustBox(box,'move',500,-500,view),{...box,x:100,y:20})
  assert.deepEqual(adjustBox(box,'n',-10,10,view),{...box,y:50,h:50})
  assert.deepEqual(adjustBox(box,'w',-10,10,view),{...box,x:30,w:70})
  assert.deepEqual(adjustBox(box,'e',-10,10,view),{...box,w:50})
  assert.deepEqual(adjustBox(box,'s',-10,10,view),{...box,h:70})
  assert.deepEqual(adjustBox(box,'se',-500,-500,view),{...box,w:1,h:1})
})

test('odd pixel counts split into complete, gapless tiles after crop',()=>{
  const pieces=tiles({...initialEdit(100,100,'3×3'),crop:{x:5,y:7,w:91,h:83}})
  assert.equal(pieces.length,9)
  assert.equal(pieces.reduce((n,p)=>n+p.w*p.h,0),91*83)
  assert.deepEqual(pieces[0],{x:5,y:7,w:30,h:28})
  assert.equal(pieces[3].x+pieces[3].w,pieces[4].x)
  assert.equal(pieces[4].y+pieces[4].h,pieces[7].y)
})
