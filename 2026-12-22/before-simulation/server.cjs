const http = require('node:http')
const read = file => require('node:fs').readFileSync(__dirname+'/'+file,'utf8')
const digest = value => require('node:crypto').createHash('sha256').update(value).digest('hex')
const key = process.env.DEVICE_KEY ? digest(process.env.DEVICE_KEY) : null
const uploadHash = process.env.UPLOAD_KEY ? digest(process.env.UPLOAD_KEY) : null
const zones = ['Коридор А1','826','Коридор А2','917']
function validZone(zone){
 return zone===null || (typeof zone==='string' && zone.length>0 && zone===zone.trim() &&
  Buffer.byteLength(zone)<=80 && !/[\x00-\x1f\x7f-\x9f]/u.test(zone))
}
const tags = new Map()
const page = read('index.html').replace('src="app.js"','src="/school-app.js"')
const live = page.slice(0,page.indexOf('<header>'))+`
<header><div><p class="eyebrow">ESP32 · тест · <a href="/demo">Имитация</a></p>
<h1>Карта присутствия</h1><p>Последнее сообщение каждой метки за минуту. Только вымышленные ID.</p></div>
<form id="login"><input type="password" placeholder="Ключ доступа" required id="secret">
<button class="primary">Подключить</button></form></header>
<p id="status">Введите ключ для просмотра данных.</p>
<main><div class="board"><div id="plans"></div></div><aside id="aside">
<section id="manage" hidden>
<h3>Привязка метки</h3>
<form id="binding" style="display:grid;gap:10px;margin-bottom:24px">
<select id="tag" aria-label="Метка"></select>
<input id="nickname" placeholder="Псевдоним" maxlength="32" required>
<div><button id="bind" class="primary">Привязать</button> <button type="button" id="unbind">Отвязать</button></div>
<small>Имена сохраняются только в этом браузере. Выберите метку из списка после её первого сообщения.</small></form></section>
<h3>Проверка без платы</h3><select id="room">${zones.map(z=>'<option>'+z+'</option>').join('')}</select>
<button id="send" disabled>Отправить TEST-01</button><div id="list"></div></aside></main>
<div hidden id="stats"></div><div hidden id="alerts"></div><div hidden id="detail"></div>
<div hidden id="roster"></div><div hidden id="graphWrap"></div></div><script src="/live.js"></script>`
const js = read('app.js')
const liveJS = js.slice(0,js.lastIndexOf('buildPlans();'))+`
buildPlans()
const el = id => document.getElementById(id)
let token = ''
${read('bindings.js')}
function draw(rows){
 populate(rows)
 const mapped = ${JSON.stringify(zones)}
 people = rows.filter(r=>mapped.includes(r.zone)).map(r=>makePerson(r.id,[r.zone],0))
 buildDots()
 document.querySelectorAll('[data-person] title').forEach(t=>{
  const id=t.parentNode.dataset.person
  t.textContent=(aliases.get(id)||id)
 })
 renderDots()
 el('list').replaceChildren(...rows.map(r=>{
   const line=document.createElement('p')
   line.textContent=(aliases.has(r.id)?aliases.get(r.id)+' · ':'')+r.id+' · '+(r.zone||'Зона неизвестна')+(r.rssi===null?'':' · '+r.rssi+' дБм')+' · '+new Date(r.time).toLocaleTimeString()
   if(r.zone && !mapped.includes(r.zone)) line.textContent+=' · пока нет на плане'
   if(mapped.includes(r.zone)){
   line.style.cursor='pointer'
   line.onclick=()=>{selectPerson(r.id);renderDots()}
  }
  return line
 }))
}
draw([])
async function refresh(sample){
 if(!token)return
 try{
  const headers={Authorization:'Bearer '+token,'Content-Type':'application/json'}
  if(sample){
   const sent=await fetch('/school-api/events',{method:'POST',headers,body:JSON.stringify({id:'TEST-01',zone:el('room').value,rssi:-55})})
   if(!sent.ok)throw Error('Ошибка отправки '+sent.status)
  }
  const res=await fetch('/school-api/events',{headers})
  if(!res.ok)throw Error(res.status===401?'Проверьте ключ':'Ошибка '+res.status)
  const rows=await res.json()
  draw(rows)
  el('manage').hidden=false
  el('send').disabled=false
  el('status').textContent='На связи · меток: '+rows.length+' · '+new Date().toLocaleTimeString()
 }catch(e){el('manage').hidden=true;draw([]);el('send').disabled=true;el('status').textContent=e.message}
}
el('login').onsubmit=e=>{e.preventDefault();token=el('secret').value.trim();refresh()}
el('send').onclick=()=>refresh(true)
setInterval(()=>refresh(),3000)`
const files = new Map([['/school',['text/html',live]],['/demo',['text/html',page]],['/styles.css',['text/css',read('styles.css')]],['/school-app.js',['text/javascript',js]],['/live.js',['text/javascript',liveJS]]])
function prune(){
 for(const [id,row] of tags) if(!/^ESP-[0-9A-F]{12}$/i.test(id) && Date.now()-row.time>=60000) tags.delete(id)
}
setInterval(prune,5000).unref()
async function legacy(req,res){
 const path=req.url.split('?')[0]
 res.setHeader('Cache-Control','no-store')
 function reply(code,data){
  res.writeHead(code,{'Content-Type':'application/json'})
  res.end(JSON.stringify(data))
 }
 if(path==='/health')return reply(200,{ok:true,configured:!!key})
 if(files.has(path)){
  const [type,data]=files.get(path)
  res.writeHead(200,{'Content-Type':type+'; charset=utf-8'})
  return res.end(data)
 }
 if(path!=='/school-api/events')return reply(404,{})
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
}
const server=require('./live/server.cjs')({legacy,uploadHash})
if(require.main===module)server.listen(process.env.PORT||3000,'0.0.0.0')
module.exports=server
