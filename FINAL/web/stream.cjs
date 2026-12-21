const {WebSocketServer,WebSocket}=require('./vendor/ws')
const zones=[null,'554','kitchen','556','hall','toilet','shower']

module.exports=function attach(server,{tags,prune,viewer,writer}){
 const wss=new WebSocketServer({noServer:true,maxPayload:512,perMessageDeflate:false})
 const viewers=new Set(), devices=new Map(), latest=new Map()
 function send(ws,body){
  if(ws.bufferedAmount>65536)return ws.terminate()
  if(ws.readyState===WebSocket.OPEN)ws.send(body)
 }
 function snapshot(){
  prune()
  return JSON.stringify([...tags.values()].filter(x=>/^ESP-[A-F0-9]{12}$/i.test(x.id)))
 }
 function publish(){
  const data=snapshot()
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
    const timer=setTimeout(()=>ws.terminate(),5000)
    ws.on('close',()=>{clearTimeout(timer);viewers.delete(ws)})
    ws.on('message',(data,binary)=>{
     clearTimeout(timer)
     if(binary||viewers.has(ws)||!viewer(data.toString()))return ws.close(4001)
     viewers.add(ws)
     send(ws,snapshot())
    })
    return
   }
   devices.get(id)?.terminate()
   devices.set(id,ws)
   ws.on('close',()=>{if(devices.get(id)===ws)devices.delete(id)})
   ws.on('message',(data,binary)=>{
    if(devices.get(id)!==ws)return
    if(!binary||data.length!==3||!zones[data[0]])return ws.close(1008)
    const zone=zones[data[0]], seq=data.readUInt16BE(1), prev=latest.get(id)
    if(prev?.boot===boot && ((seq-prev.seq)&65535)>=32768)return ws.close(1008)
    if(prev?.boot===boot && seq===prev.seq && prev.zone!==zone)return ws.close(1008)
    if(!tags.has(id)&&tags.size>=300)return ws.close(1013)
    if(prev?.boot!==boot||prev.seq!==seq||tags.get(id)?.zone!==zone){
     latest.set(id,{boot,seq,zone})
     tags.set(id,{id,zone,rssi:null,time:Date.now()})
     publish()
    }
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
 },30000)
 timer.unref()
 server.on('close',()=>clearInterval(timer))
 return publish
}
