const http=require('node:http')
const crypto=require('node:crypto')
const {Z,enter}=require('./model.js')
const {UPLOAD_KEY}=process.env
if(UPLOAD_KEY && UPLOAD_KEY.length<24)throw Error('UPLOAD_KEY must contain at least 24 characters')
const writer=auth=>Boolean(UPLOAD_KEY && auth==='Bearer '+UPLOAD_KEY)
const records=new Map(), leases=new Map()
function receive(id,zone){
 if(!records.has(id)){
  if(records.size>=300){
   const old=[...records].find(([,t])=>!t.active)
   if(!old)return false
   records.delete(old[0])
  }
  const alias=crypto.createHmac('sha256',UPLOAD_KEY).update(id).digest('hex').slice(0,10).toUpperCase()
  records.set(id,{id:'ESP-'+alias,moves:[]})
 }
 const tag=records.get(id),wasActive=tag.active
 tag.active=true
 return enter(tag,zone==='toilet'?'wc2':zone,Date.now())||!wasActive
}
function leave(id){
 const tag=records.get(id)
 if(tag)tag.active=false
}
const snapshot=()=>[...records.values()]
const files=new Map(['index.html','style.css','model.js','map.js','app.js'].map(name=>[
 '/'+(name==='index.html'?'':name),require('node:fs').readFileSync(__dirname+'/'+name)
]))
const server=http.createServer(async(req,res)=>{
 const path=req.url.split('?')[0]
 res.setHeader('Cache-Control','no-store')
 function reply(code,data){
  res.writeHead(code,{'Content-Type':'application/json'})
  res.end(JSON.stringify(data))
 }
 if(path==='/health')return reply(200,{ok:true,configured:!!UPLOAD_KEY})
 if(files.has(path)){
  res.setHeader('Content-Type',(path==='/'?'text/html':path.endsWith('.js')?'text/javascript':'text/css')+'; charset=utf-8')
  return res.end(files.get(path))
 }
 if(path!=='/api/events')return reply(404,{})
 if(req.method==='GET')return reply(200,snapshot())
 if(req.method!=='POST')return reply(405,{})
 if(!writer(req.headers.authorization))return reply(401,{})
 try{
  let body=''
  for await(const chunk of req){body+=chunk;if(body.length>1024)return reply(413,{})}
  const {id,zone}=JSON.parse(body)
  if(!/^ESP-[A-F0-9]{12}$/i.test(id)||typeof id!=='string'||typeof zone!=='string'||!(zone==='toilet'||Object.hasOwn(Z,zone)))return reply(422,{})
  if(receive(id,zone))publish()
  if(!records.get(id)?.active)return reply(429,{})
  clearTimeout(leases.get(id))
  leases.set(id,setTimeout(()=>{leases.delete(id);leave(id);publish()},10000))
  reply(200,{ok:true})
 }catch{reply(400,{})}
})
const publish=require('./stream.cjs')(server,{snapshot,writer,leave,enter(id,zone){
 clearTimeout(leases.get(id));leases.delete(id)
 return receive(id,zone)
}})
if(require.main===module)server.listen(process.env.PORT||3000,process.env.HOST||'0.0.0.0')
module.exports=server
