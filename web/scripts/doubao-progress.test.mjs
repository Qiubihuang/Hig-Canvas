import test from 'node:test'
import assert from 'node:assert/strict'
import {doubaoDuration,doubaoPercent} from '../src/queueEstimate.ts'

test('Doubao uses comparable submitted tasks and ignores queue time, local saves and manual collections',()=>{
  const task=(ms,attach=1)=>({status:'completed',doubaoTiming:{attach,submitted:3500,cardReady:ms+3500}})
  const current={id:'current',doubaoTiming:{attach:0}}
  const history=[task(1000),task(30000),task(40000),task(50000),task(200000),task(9000,null),
    {status:'completed',doubaoTiming:{cardReady:1}},{...task(400000),status:'failed'}]
  assert.equal(doubaoDuration(history,current),40000)
  assert.equal(doubaoDuration([],current),40000)
})
test('Doubao estimates stay monotone, never announce completion and stop at 95%',()=>{
  const p=[0,2500,5000,15000,25000,40000,45000,60000,300000].map(t=>doubaoPercent(t,40000))
  assert.equal(p[0],1)
  assert.equal(p.at(-1),95)
  assert.deepEqual(p,[...p].sort((a,b)=>a-b))
})
