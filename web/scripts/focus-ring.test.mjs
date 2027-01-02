import test from 'node:test'
import assert from 'node:assert/strict'
import {build} from 'esbuild'
import {createRequire} from 'node:module'
import {fileURLToPath} from 'node:url'
import {createElement} from 'react'
import {renderToStaticMarkup} from 'react-dom/server'

const result=await build({
  entryPoints:[fileURLToPath(new URL('../src/components/WireCurve.tsx',import.meta.url))],
  bundle:true,write:false,platform:'node',format:'cjs',external:['react']
})
const mod={exports:{}}
new Function('module','exports','require',result.outputFiles[0].text)(mod,mod.exports,createRequire(import.meta.url))

test('focus ring follows the card below its title with a constant screen stroke',()=>{
  const node={x:-120,y:25,width:420,height:240,kind:'image'}
  for(const zoom of [.05,.16,.52,1,2,4]){
    const svg=renderToStaticMarkup(createElement(mod.exports.NodeFocusRing,{node,zoom,id:'ring'}))
    const rect=svg.match(/<rect [^>]*stroke="url\(#ring\)"[^>]*>/)?.[0]
    assert.ok(rect)
    const attr=name=>Number(rect.match(new RegExp(' '+name+'="([^"]+)"'))[1])
    assert.ok(Math.abs(attr('stroke-width')*zoom-2.25)<.001)
    assert.equal(attr('x')+attr('width')/2,node.x+node.width/2)
    assert.equal(attr('y')+attr('height')/2,node.y+24+node.height/2)
  }
})
