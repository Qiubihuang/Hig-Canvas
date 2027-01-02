import test from 'node:test'
import assert from 'node:assert/strict'
import {uploadName,repairUploadNames} from './src/uploadNames.js'

test('recover only lossless UTF-8 names and their generated titles',()=>{
  const name='会议室_开灯_b02-v001.png'
  const old=Buffer.from(name).toString('latin1')
  assert.equal(uploadName(old),name)
  for(const s of [name,'café.png','image.png','场景 07 · 定稿'])assert.equal(uploadName(s),s)
  const url='/media/example.png'
  const db={assets:[{url,source:'upload',name:old}],project:{canvases:[{nodes:[
    {mediaUrl:url,title:old.slice(0,20)},{mediaUrl:url,title:'手工名称'}
  ]}]}}
  repairUploadNames(db)
  assert.equal(db.assets[0].name,name)
  assert.deepEqual(db.project.canvases[0].nodes.map(n=>n.title),[name,'手工名称'])
  assert.equal(repairUploadNames(db).size,0)
})
