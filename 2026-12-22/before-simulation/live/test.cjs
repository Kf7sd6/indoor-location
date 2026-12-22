const http=require('node:http')
const assert=require('node:assert/strict')
const test=require('node:test')
const {Simulation,Z,graph}=require('./model')
const {once}=require('node:events')
const WS=require('../vendor/ws')
test('Граф, четыре состояния и лимиты демонстрации',()=>{
 const sim=new Simulation([],false,0)
 const {state}=require('./model')
 const states=()=>new Set(Object.values(Z).map(z=>state(sim.count(z.id,[]),z.limit)))
 assert.equal(states().size,4)
 let simultaneous=0
 for(let i=1;i<=5000;i++){
  const prev=sim.tags.map(t=>t.zone)
  sim.tick([],i*500)
  sim.tags.forEach((t,j)=>assert(t.zone===prev[j]||graph[prev[j]].includes(t.zone)))
  if(states().size===4)simultaneous++
  for(const z of Object.values(Z))assert(sim.count(z.id,[])<=z.limit+(z.type==='room'?1:-1))
 }
 assert(simultaneous>3000)
 for(const portrait of [true,false])assert(!require('./map').background({},null,false,portrait).includes('м²'))
 assert.equal(new Simulation([],true).tags.filter(t=>t.zone==='554').length,4)
})
test('Открытый просмотр, защищённая запись, история и отключение',async t=>{
 process.env.UPLOAD_KEY=require('node:crypto').randomBytes(24).toString('hex')
 const server=require('./server.cjs')({uploadHash:require('node:crypto').createHash('sha256').update(process.env.UPLOAD_KEY).digest('hex')})
 server.listen(0,'127.0.0.1');await once(server,'listening')
 const url='ws://127.0.0.1:'+server.address().port
 const sockets=[]
 t.after(()=>{sockets.forEach(s=>s.terminate());server.close()})
 const view=new WS(url+'/stream');sockets.push(view)
 const next=async()=>JSON.parse((await once(view,'message'))[0])
 assert.deepEqual(await next(),[])
 const device=i=>new WS(url+'/tracker',{headers:{authorization:'Bearer '+process.env.UPLOAD_KEY,'X-Tag':'ESP-00000000000'+i,'X-Boot':'abcd0123'}})
 const bad=new WS(url+'/tracker')
 assert.equal((await once(bad,'unexpected-response'))[1].statusCode,401)
 const a=device(1),b=device(2);sockets.push(a,b)
 await Promise.all([once(a,'open'),once(b,'open')])
 async function send(ws,zone,seq){
  const ack=once(ws,'message'),frame=Buffer.from([zone,0,seq])
  ws.send(frame);assert.deepEqual((await ack)[0],frame)
 }
 t.mock.timers.enable({apis:["setTimeout","Date"],now:Date.now()})
 let p=next();await send(a,1,1);assert.equal((await p)[0].zone,'554')
 t.mock.timers.tick(10000)
 await send(a,1,2)
 t.mock.timers.tick(10999)
 const read=async()=> (await fetch(url.replace('ws:','http:')+'/api/events')).json()
 assert.equal((await read())[0].active,true)
 p=next();t.mock.timers.tick(1)
 const expired=(await p)[0]
 assert.equal(expired.active,false)
 assert.equal(expired.moves.length,1)
 p=next();await send(a,1,3)
 assert.equal((await p)[0].active,true)
 t.mock.timers.reset()
 p=next();await send(b,4,1);assert.equal((await p).length,2)
 p=next();await send(a,4,4);assert.equal((await p)[0].moves.length,2)
 const floor=require('./map')
 const xs=[]
 for(const [code,section] of [[7,'hall-554'],[8,'hall-middle'],[9,'hall-kitchen']]){
  p=next();await send(a,code,code)
  const [tag]=(await p)
  assert.equal(tag.zone,'hall');assert.equal(tag.section,section)
  assert.equal(tag.moves.length,2)
  const [sim,xy]=floor.hallPoints([{virtual:true},tag])
  assert.notDeepEqual(sim,xy)
  xs.push(floor.screen({xy},false)[0])
  assert.deepEqual(floor.screen({xy},true),xy)
 }
 assert(xs[0]>xs[1]&&xs[1]>xs[2])
 p=next();await send(a,4,10);assert.equal((await p)[0].section,null)
 p=next();a.close();const rows=await p
 assert.equal(rows[0].active,false);assert.equal(rows[0].moves.length,2)
 assert.equal(rows[1].active,true)
 const api=url.replace('ws:','http:')+'/api/events'
 assert.deepEqual(await (await fetch(api)).json(),rows)
 assert.equal((await fetch(api,{method:'POST'})).status,401)
})
test('Потеря питания без закрытия сокета', {timeout:14000},async t=>{
 const server=http.createServer()
 const key='test'
 let done;const inactive=new Promise(resolve=>{done=resolve})
 require('./stream.cjs')(server,{snapshot:()=>[],writer:a=>a===key,enter:()=>true,leave:()=>done(true)})
 server.listen(0,'127.0.0.1');await once(server,'listening')
 const ws=new WS('ws://127.0.0.1:'+server.address().port+'/tracker',{autoPong:false,headers:{authorization:key,'X-Tag':'ESP-000000000003','X-Boot':'abcd0123'}})
 t.after(()=>{ws.terminate();server.close()})
 await once(ws,'open')
 ws.send(Buffer.from([1,0,1]));await once(ws,'message')
 await once(ws,'close')
 assert(await inactive)
})
