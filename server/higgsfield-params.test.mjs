import {Higgsfield} from './src/higgsfield.js'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
const dataDir=mkdtempSync(join(tmpdir(),'hig-params-'))
process.on('exit',()=>rmSync(dataDir,{recursive:true,force:true}))
const hf=new Higgsfield({dataDir,resolveMediaPath:()=>fileURLToPath(import.meta.url)})
let cost,create
hf.run=async args=>{
 if(args[0]==='account')return {email:'mock@example.invalid'}
 if(args[0]==='workspace')return [{id:'one',is_selected:true}]
 if(args[0]==='upload')return {id:'11111111-1111-1111-1111-111111111111'}
 if(args[0]==='model')return JSON.parse(readFileSync(new URL('../config/'+args[2]+'.json',import.meta.url)))
 if(args[1]==='cost'){cost=args;return {credits:1}}
 create=args;throw Error('mocked')
}
for(const [modelPreset,hfOptions,resolution,refVideoUrl,expected] of [
 ['seedance_2_5',{bitrate_mode:'high'},'720P',null,['--generate_audio','false','--bitrate_mode','high','--mode','t2v']],
 ['seedance_2_5',{mode:'video_extension',extension_mode:'backward'},'1080P','/media/test.mp4',['--video-references','--extension_mode','backward']],
 ['gpt_image_2_5',{quality:'medium',background:'transparent'},'2K',null,['--background','transparent','--quality','medium']],
 ['kling3_0',{},'1080P',null,['--mode','pro','--sound','off']],
 ['kling_4_5_preview',{prompt_mode:'precision'},'1080P',null,['--prompt_mode','precision']],
 ['nano_banana_pro',{},'1K',null,['--resolution','1k']]
]){
 const kind=hf.catalog.find(m=>m.id===modelPreset).kind
 const spec={kind,modelPreset,hfOptions,prompt:'test',duration:5,resolution,nativeAudio:false,refVideoUrl}
 await hf.estimate(spec)
 await assert.rejects(hf.queueAndWait(hf.compile(spec).prompt,{}),/mocked/)
 assert.equal(create[1],'create')
 assert.deepEqual(cost,['generate','cost',...create.slice(2)])
 for(const value of expected)assert.ok(create.includes(value),value)
 console.log('PASS',modelPreset)
}
await assert.rejects(hf.estimate({kind:'video',modelPreset:'seedance_2_5',prompt:'test',hfOptions:{mode:'video_extension'}}),/视频节点/)
await assert.rejects(hf.estimate({kind:'video',modelPreset:'seedance_2_5',prompt:'test',hfOptions:{bitrate_mode:'bad'}}),/bitrate_mode/)


for(const [modelPreset,hfOptions] of [
 ['bytedance_image_upscale',{resolution:'4k'}],
 ['image_background_remover',{}],
 ['3d_jutsu_angles',{resolution:'2k',aspect_ratio:'1:1'}],
 ['nano_banana_3_layer_separation',{layer_count:3}],
 ['flux_2_pro_outpaint',{expand_left:256,expand_right:0,expand_top:0,expand_bottom:0}],
 ['nano_banana_2_relight',{brightness:50,color:'#ffffff',light_source:'fml',light_quality:'soft'}]
]){
 const spec={kind:'image',modelPreset,prompt:'test',refImageUrls:['/media/test.png'],hfOptions}
 const params=Object.entries(hfOptions).map(([name,value])=>({name,type:typeof value==='number'?'integer':'string'}))
 params.push({name:'image_references',type:'array'})
 if(modelPreset==='3d_jutsu_angles')params.push({name:'prompt',type:'string'})
 hf.schemas.set(modelPreset,Promise.resolve({params}))
 await hf.estimate(spec)
 await assert.rejects(hf.queueAndWait(hf.compile(spec).prompt,{}),/mocked/)
 assert.deepEqual(cost,['generate','cost',...create.slice(2)])
 assert.ok(create.includes('--image-references'))
 assert.equal(create.includes('--prompt'),modelPreset==='3d_jutsu_angles')
 for(const [key,value] of Object.entries(hfOptions))assert.equal(create[create.indexOf('--'+key)+1],String(value))
 await assert.rejects(hf.estimate({...spec,refImageUrls:[]}),/原图/)
 console.log('PASS',modelPreset)
}
