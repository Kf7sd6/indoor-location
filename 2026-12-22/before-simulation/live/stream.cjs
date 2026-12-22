const {WebSocketServer,WebSocket}=require('../vendor/ws')
const zones=[null,'554','kitchen','556','hall','toilet','shower','hall-554','hall-middle','hall-kitchen']

module.exports=function attach(server,{snapshot,enter,leave,writer}){
 const wss=new WebSocketServer({noServer:true,maxPayload:512,perMessageDeflate:false})
 const viewers=new Set(), devices=new Map(), latest=new Map()
 function send(ws,body){
  if(ws.bufferedAmount>65536)return ws.terminate()
  if(ws.readyState===WebSocket.OPEN)ws.send(body)
 }
 function publish(){
  const data=JSON.stringify(snapshot())
  for(const ws of viewers)send(ws,data)
 }
 server.on('upgrade',(req,socket,head)=>{
  const device=req.url==='/tracker'
  const id=req.headers['x-tag'],boot=req.headers['x-boot']
  if(device){
   if(!writer(req.headers.authorization)||!/^ESP-[A-F0-9]{12}$/.test(id)||!/^[a-f0-9]{8}$/i.test(boot||'')){
    socket.end('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');return
   }
  }else if(req.url!=='/stream'){socket.destroy();return}
  wss.handleUpgrade(req,socket,head,ws=>{
   ws.on('error',()=>ws.terminate())
   ws.alive=true
   ws.on('pong',()=>{ws.alive=true})
   if(!device){
    viewers.add(ws)
    ws.on('close',()=>viewers.delete(ws))
    ws.on('message',()=>ws.close(1008))
    send(ws,JSON.stringify(snapshot()))
    return
   }
   if(!devices.has(id)&&devices.size>=300)return ws.close(1013)
   devices.get(id)?.terminate()
   devices.set(id,ws)
   ws.on('close',()=>{if(devices.get(id)===ws){devices.delete(id);latest.delete(id);leave(id);publish()}})
   ws.on('message',(data,binary)=>{
    if(devices.get(id)!==ws)return
    if(!binary||data.length!==3||!zones[data[0]])return ws.close(1008)
    const zone=zones[data[0]], seq=data.readUInt16BE(1), prev=latest.get(id)
    if(prev?.boot===boot && ((seq-prev.seq)&65535)>=32768)return ws.close(1008)
    if(prev?.boot===boot && seq===prev.seq && prev.zone!==zone)return ws.close(1008)
    latest.set(id,{boot,seq,zone})
    if(enter(id,zone))publish()
    send(ws,data)
   })
  })
 })
 const timer=setInterval(()=>{
  for(const ws of wss.clients){
   if(!ws.alive){ws.terminate();continue}
   ws.alive=false
   if(ws.readyState===WebSocket.OPEN)ws.ping()
  }
 },5000)
 timer.unref()
 server.on('close',()=>clearInterval(timer))
 return publish
}
