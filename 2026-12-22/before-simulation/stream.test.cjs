const assert=require('node:assert/strict')
const http=require('node:http')
const {once}=require('node:events')
const WS=require('./vendor/ws')
const server=http.createServer(),tags=new Map()
require('./stream.cjs')(server,{tags,prune(){},viewer:k=>k==='read',writer:k=>k==='write'})
async function run(){
 server.listen(0,'127.0.0.1');await once(server,'listening')
 const url='ws://127.0.0.1:'+server.address().port
 const tracker=(authorization='write')=>new WS(url+'/tracker',{headers:{authorization,'X-Tag':'ESP-000000000001','X-Boot':'abcd0123'}})
 const bad=tracker('read')
 assert.equal((await once(bad,'unexpected-response'))[1].statusCode,401)
 const view=async key=>{
  const v=new WS(url+'/stream');await once(v,'open');v.send(key);return v
 }
 assert.equal((await once(await view('write'),'close'))[0],4001)
 const v=await view('read'),next=async()=>JSON.parse((await once(v,'message'))[0])
 assert.deepEqual(await next(),[])
 let t=tracker();await once(t,'open')
 const emit=async b=>{
  const frame=Buffer.from(b),ack=once(t,'message')
  t.send(frame)
  const [bytes,binary]=await ack
  assert.ok(binary);assert.deepEqual(bytes,frame)
 }
 let seq=65533
 for(const [i,name] of ['554','kitchen','556','hall','toilet','shower'].entries()){
  const data=next()
  seq=(seq+1)&65535
  await emit([i+1,seq>>8,seq&255])
  assert.equal((await data)[0].zone,name)
 }
 const prev=[...tags.values()][0]
 t.close();await once(t,'close');t=tracker();await once(t,'open')
 await emit([6,0,seq]);assert.equal([...tags.values()][0],prev)
 const v2=await view('read')
 assert.deepEqual(JSON.parse((await once(v2,'message'))[0]),[prev])
 t.send(Buffer.from([0,0,1]));assert.equal((await once(t,'close'))[0],1008)
 v.close();v2.close();server.close()
 console.log('Stream OK')
}
const timer=setTimeout(()=>process.exit(1),6000)
run().then(()=>clearTimeout(timer)).catch(e=>{console.error(e);process.exit(1)})
