import {test} from 'node:test'
import assert from 'node:assert/strict'
import {AssetStore} from './src/assetStore.js'
import {homeProjects} from './src/homeProjects.js'
import {localStudio} from './src/localStudio.js'

test('two projects, four pages, last active page, switch, trash and restore',async()=>{
 const store=Object.create(AssetStore.prototype)
 store.save=()=>{}
 store.dataDir='.'
 function project(name){
   const p=store.emptyProject(name)
   const page=store.emptyProject(name).canvases[0]
   page.name='画布 2'
   page.nodes=[{kind:'video',mediaUrl:'/media/clip.mp4',prompt:'sample text'}]
   p.canvases.push(page)
   p.activeCanvasId=page.id
   return p
 }
 const a=project('alpha'),b=project('beta')
 store.db={project:a,otherProjects:[b],assets:[]}
 const rows=homeProjects(store,'beta sample')
 assert.equal(rows.length,2)
 assert.equal(rows.flatMap(p=>p.pages).length,4)
 assert.equal(rows.flatMap(p=>p.pages).filter(c=>c.match).length,1)
 assert.ok(!JSON.stringify(rows).includes('sample text'))
 store.changeProject({action:'switch',currentId:a.projectId,id:b.projectId})
 assert.equal(store.db.project.activeCanvasId,b.activeCanvasId)
 store.changeProject({action:'delete',currentId:b.projectId})
 assert.equal(homeProjects(store).length,1)
 let restore
 localStudio({get(){},post(route,handler){if(route==='/api/local/trash')restore=handler}}, {},{},{},store)
 await restore({body:{kind:'projects',id:b.projectId}},{json(){}})
 assert.equal(homeProjects(store).flatMap(p=>p.pages).length,4)
})
