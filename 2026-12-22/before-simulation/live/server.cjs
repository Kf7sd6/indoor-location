const http=require('node:http')
const crypto=require('node:crypto')
const {Z,enter}=require('./model.js')
module.exports=function create({legacy,uploadHash}){
let aliasKey
function writer(auth){
 const token=(auth||'').match(/^Bearer (.+)$/)?.[1]
 if(!token)return false
 const hash=crypto.createHash('sha256').update(token).digest('hex')
 if(hash!==uploadHash)return false
 aliasKey=crypto.createHmac('sha256',token).update('public aliases').digest()
 return true
}
const records=new Map(), leases=new Map()
function receive(id,zone){
 if(!records.has(id)){
  if(records.size>=300){
   const old=[...records].find(([,t])=>!t.active)
   if(!old)return false
   records.delete(old[0])
  }
  const alias=crypto.createHmac('sha256',aliasKey).update(id).digest('hex').slice(0,10).toUpperCase()
  records.set(id,{id:'ESP-'+alias,moves:[]})
 }
 const tag=records.get(id),wasActive=tag.active
 const section=zone.startsWith('hall-')?zone:null
 const moved=section!==tag.section
 tag.section=section
 if(section)zone='hall'
 tag.active=true
 tag.lastSeen=Date.now()
 clearTimeout(leases.get(id))
 leases.set(id,setTimeout(()=>{leave(id);publish()},11000).unref())
 return enter(tag,zone==='toilet'?'wc2':zone,tag.lastSeen)||!wasActive||moved
}
function leave(id){
 clearTimeout(leases.get(id))
 leases.delete(id)
 const tag=records.get(id)
 if(tag)tag.active=false
}
const snapshot=()=>[...records.values()]
const files=new Map(['index.html','style.css','model.js','map.js','app.js','NeverMind-DemiBold.ttf','NeverMind-LICENSE.txt'].map(name=>[
 '/'+(name==='index.html'?'':name),require('node:fs').readFileSync(__dirname+'/'+name)
]))
const server=http.createServer(async(req,res)=>{
 const path=req.url.split('?')[0]
 res.setHeader('Cache-Control','no-store')
 function reply(code,data){
  res.writeHead(code,{'Content-Type':'application/json'})
  res.end(JSON.stringify(data))
 }
 if(path==='/health')return reply(200,{ok:true,configured:!!uploadHash,version:'2026-12-22'})
 if(files.has(path)){
  res.setHeader('Content-Type',path.endsWith('.ttf')?'font/ttf':path.endsWith('.txt')?'text/plain; charset=utf-8':(path==='/'?'text/html':path.endsWith('.js')?'text/javascript':'text/css')+'; charset=utf-8')
  return res.end(files.get(path))
 }
 if(path!=='/api/events')return legacy(req,res)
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
  reply(200,{ok:true})
 }catch{reply(400,{})}
})
const publish=require('./stream.cjs')(server,{snapshot,writer,leave,enter:receive})
return server
}
