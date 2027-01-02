import test from 'node:test'
import assert from 'node:assert/strict'
import {seedSpeech} from './src/seedSpeech.js'

test('Seed speech quote never submits a generation',async()=>{
 const calls=[]
 const hf={run:async args=>{calls.push(args[1]);return {credits:.08}}}
 await assert.rejects(seedSpeech(hf,' ','',false))
 assert.deepEqual(await seedSpeech(hf,'hello','',true),{credits:.08})
 assert.deepEqual(calls,['cost'])
})
test('Failed audio retrieval reports job ID without retrying creation',async()=>{
 const calls=[]
 const hf={run:async args=>{calls.push(args[1]);return args[1]==='create'?['task42']:{result_url:'https://example.org/a.wav'}}}
 await assert.rejects(seedSpeech(hf,'hello','',false),/task42/)
 assert.deepEqual(calls,['create','wait'])
})

test('Seed voice style and script match for quote and creation',async()=>{
 const calls=[]
 const hf={run:async args=>{calls.push(args);return {credits:.08}}}
 const tone={voice:'Grady',style:'warm'}
 await seedSpeech(hf,'hello','',true,tone)
 await assert.rejects(seedSpeech(hf,'hello','',false,tone))
 assert.deepEqual(calls[0].slice(2),calls[1].slice(2))
 assert.ok(calls[0].includes('--voice-style')&&calls[0].includes('warm'))
 await assert.rejects(seedSpeech(hf,'hello','',false,{voice:'invalid',style:'warm'}))
 assert.equal(calls.length,2)
})
