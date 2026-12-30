import test from 'node:test'
import assert from 'node:assert/strict'
import {EventEmitter} from 'node:events'
import {idleController,idleMs} from './src/idleShutdown.js'
test('idle timeout is six hours',()=>assert.equal(idleMs,21_600_000))
function fixture(){
 const s={time:1,busy:false,stops:0}
 const c=idleController({now:()=>s.time,busy:()=>s.busy,stop:()=>s.stops++})
 function tab(){
   const ws=new EventEmitter()
   ws.readyState=1;ws.send=()=>{}
   c.attach(ws)
   return {reply:(safe,active=false)=>ws.emit('message',JSON.stringify({type:'canvas-idle',active,safe})),close:()=>ws.emit('close')}
 }
 return {s,c,tab}
}
test('closed tabs get a full grace period and work blocks shutdown',()=>{
 const {s,c,tab}=fixture(),a=tab()
 s.time+=idleMs;a.close();s.time+=idleMs-1;c.tick()
 assert.equal(s.stops,0)
 s.busy=true;s.time++;c.tick();assert.equal(s.stops,0)
 s.busy=false;c.tick();assert.equal(s.stops,1)
})
test('every open tab must confirm, and new activity cancels shutdown',()=>{
 const {s,c,tab}=fixture(),a=tab(),b=tab()
 s.time+=idleMs;c.tick();a.reply(true);c.tick();assert.equal(s.stops,0)
 b.reply(false);c.tick();assert.equal(s.stops,0)
 b.reply(true,true);c.tick();assert.equal(s.stops,0)
 s.time+=idleMs;c.tick();a.reply(true);b.reply(true);c.tick();assert.equal(s.stops,1)
})
