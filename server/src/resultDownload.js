// Request a small first range. Hosts without range support return a normal stream.
export async function resultDownload(url,signal,request=fetch){
 const chunk=256*1024
 const ctrl=new AbortController()
 const joined=AbortSignal.any([signal,ctrl.signal])
 const range=(start,end,tag)=>request(url,{signal:joined,headers:{
   Range:'bytes='+start+'-'+end,'Accept-Encoding':'identity',...(tag?{'If-Range':tag}:{})
 }})
 try{
   const first=await range(0,chunk-1)
   if(first.status===200)return first
   const match=/^bytes 0-(\d+)\/(\d+)$/.exec(first.headers.get('content-range')||'')
   const size=Number(match?.[2])
   const tag=first.headers.get('etag')
   if(first.status!==206||!size||Number(match[1])!==Math.min(size,chunk)-1||size>32*1024*1024||!tag||tag.startsWith('W/'))throw Error('range unsupported')
   const blocks=[]
   async function read(r,start,end){
     if(r.status!==206||r.headers.get('etag')!==tag||r.headers.get('content-range')!=='bytes '+start+'-'+end+'/'+size)throw Error('range mismatch')
     const bytes=new Uint8Array(await r.arrayBuffer())
     if(bytes.length!==end-start+1)throw Error('short range')
     blocks[start/chunk]=bytes
   }
   let offset=chunk
   async function worker(){
     while(offset<size){
       const start=offset,end=Math.min(start+chunk,size)-1
       offset+=chunk
       await read(await range(start,end,tag),start,end)
     }
   }
   await Promise.all([read(first,0,Math.min(size,chunk)-1).then(worker),worker(),worker(),worker()])
   return new Response(new Blob(blocks),{headers:{'content-type':first.headers.get('content-type')||'application/octet-stream'}})
 }catch(e){
   ctrl.abort()
   if(signal.aborted)throw e
   return request(url,{signal})
 }
}
