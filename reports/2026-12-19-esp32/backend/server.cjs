const http = require('node:http')
const digest = value => require('node:crypto').createHash('sha256').update(value).digest('hex')
// Standalone API for local experiments. Supply distinct temporary keys.
const key = process.env.DEVICE_KEY && digest(process.env.DEVICE_KEY)
const uploadHash = process.env.UPLOAD_KEY && digest(process.env.UPLOAD_KEY)
if(!key || !uploadHash || key===uploadHash) throw Error('Set distinct DEVICE_KEY and UPLOAD_KEY')
function validZone(zone){
 return zone===null || (typeof zone==='string' && zone.length>0 && zone===zone.trim() &&
  Buffer.byteLength(zone)<=80 && !/[\x00-\x1f\x7f-\x9f]/u.test(zone))
}
const tags = new Map()
function prune(){
 for(const [id,row] of tags) if(Date.now()-row.time>=60000) tags.delete(id)
}
setInterval(prune,5000)
http.createServer(async(req,res)=>{
 const path=req.url.split('?')[0]
 res.setHeader('Cache-Control','no-store')
 function reply(code,data){
  res.writeHead(code,{'Content-Type':'application/json'})
  res.end(JSON.stringify(data))
 }
 if(path==='/health')return reply(200,{ok:true,configured:!!key})
 if(path!=='/api/events')return reply(404,{})
 if(!key)return reply(503,{error:'Set DEVICE_KEY'})
 const auth=digest((req.headers.authorization||'').match(/^Bearer (.+)$/)?.[1]||'')
 if(auth!==key && !(req.method==='POST' && auth===uploadHash))return reply(401,{})
 prune()
 if(req.method==='GET')return reply(200,[...tags.values()])
 if(req.method!=='POST')return reply(405,{})
 try{
  req.setEncoding('utf8')
  let body=''
  for await(const chunk of req){
   body+=chunk
   if(body.length>1024)return reply(413,{})
  }
  const {id,zone,rssi}=JSON.parse(body)
  if(typeof id!=='string'||!/^[A-Za-z0-9_-]{1,24}$/.test(id)||!validZone(zone)||(rssi!==null&&(!Number.isInteger(rssi)||rssi < -127||rssi>0)))return reply(422,{})
  if(tags.size>=300&&!tags.has(id))return reply(429,{})
  tags.set(id,{id,zone,rssi,time:Date.now()})
  reply(200,{ok:true})
 }catch{reply(400,{})}
}).listen(process.env.PORT||3000,'127.0.0.1')
