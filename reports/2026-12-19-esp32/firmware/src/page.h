#pragma once
const char page[] PROGMEM = R"HTML(<!doctype html>
<html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Замеры комнат</title>
<style>
*{box-sizing:border-box}body{margin:auto;max-width:510px;padding:24px 16px 56px;font:16px/1.45 system-ui;color:#172d32;background:#eef3f1;overflow-wrap:anywhere}
header,.row{display:flex;align-items:center;justify-content:space-between;gap:12px}
header{font-weight:650;font-size:13px;letter-spacing:.04em;color:#37685f}
h1{font-size:30px;letter-spacing:-1px;margin:20px 0 14px}h2{font-size:19px;margin:0 0 8px}p{margin:8px 0;color:#52666b;font-size:15px}
section{background:white;border:1px solid #dfe7e4;padding:18px;border-radius:20px;margin:12px 0}
button,input{width:100%;padding:14px;border:0;border-radius:12px;font:inherit}
input{border:1px solid #aebfba;margin:8px 0}button{background:#096b56;color:white;font-weight:650;cursor:pointer;margin-top:8px}
button:disabled{opacity:.42;cursor:default}.remove{font-size:14px;padding:12px;width:auto;background:#fff2eb;color:#992f17;margin:0}
.row{border-top:1px solid #e6edeb;padding:6px 0}.row span{min-width:0}progress{width:100%;height:14px;accent-color:#096b56}
#msg{color:#08634c}#err{color:#a73516}small{color:#52666b}#current{font-size:22px}
</style>
<header>ESP32 · ROOMS <span id="link">Подключение…</span></header>
<h1>Замеры комнат</h1>
<section><h2 id="storage">Архив на плате</h2><p id="space"></p>
<p>Каждый скан записывается отдельно. Для повторного замера введите то же название. Все серии останутся в архиве для ПК.</p></section>
<p role="alert" id="err"></p>
<section>
<form id="new"><label for="name"><b>Название помещения</b></label>
<input id="name" required maxlength="80" placeholder="Например, Кабинет 305">
<label for="scans"><b>Количество измерений</b></label>
<input id="scans" type="number" inputmode="numeric" min="1" step="1" required value="24" aria-describedby="estimate">
<small id="estimate"></small>
<p>Медленно пройдите по комнате с платой, не выходя в коридор. Замер сохранится автоматически.</p>
<button id="start" disabled>Начать замер</button></form>
<div id="run" hidden><h2 id="where"></h2><progress id="bar"></progress><p id="count"></p>
<p>Оставайтесь в комнате до окончания замера.</p><button id="stop">Остановить замер</button></div>
<p role="status" id="msg"></p></section>
<section><h2 id="draft">Черновик</h2><div id="rows"></div>
<p>Для выгрузки на ПК нажимать «Применить» не нужно. Здесь хранится только последний профиль каждой комнаты. Применение заменит всю действующую модель. Удаление профиля не затрагивает архив.</p>
<button id="apply" disabled>Применить</button></section>
<section><small>Сейчас на плате</small><h2 id="current">—</h2><p id="active"></p><small id="found"></small></section>
<p>После проверки отключитесь от ESP32-Rooms и включите раздачу интернета для передачи на сайт.</p>
<script>
const el=id=>document.getElementById(id)
let data,busy=false,timer,previous,pending
function estimate(){
 if(!data)return
 const field=el('scans'),n=Number(field.value),max=data.maxTarget
 field.max=max
 const valid=Number.isInteger(n)&&n>=1&&n<=max
 el('start').disabled=!valid
 const seconds=n*5
 const duration=[Math.floor(seconds/60)+' мин',seconds%60+' с'].filter(v=>!v.startsWith('0 ')).join(' ')
 el('estimate').textContent=max===0?'Недостаточно места в архиве':(valid?'Примерно '+duration+' · ':'Введите целое число · ')+'от 1 до '+max
}
el('scans').oninput=estimate
function draw(s){
 data=s
 el('link').textContent='● На связи'
 el('run').hidden=!s.name
 el('new').hidden=!!s.name
 el('storage').textContent='В архиве сканов · '+s.stored
 el('space').textContent='Свободно '+Math.floor(s.free/1024)+' КиБ'+(s.maxTarget===0?' · запись остановлена, выгрузите архив':'')
 if(!s.name)estimate()
 el('where').textContent=s.name
 el('bar').max=s.total
 el('bar').value=s.done
 el('count').textContent='Сканирований '+s.done+' из '+s.total
 el('msg').textContent=s.message
 el('draft').textContent='Черновик · '+s.draft.length+' из '+s.limit
 el('apply').disabled=!!s.name||s.draft.length<2
 const key=JSON.stringify([s.draft,s.name])
 if(previous!==key){
  el('rows').replaceChildren(...s.draft.map(name=>{
   const row=document.createElement('div'),label=document.createElement('span'),btn=document.createElement('button')
   row.className='row';label.textContent=name;btn.textContent='Удалить';btn.className='remove';btn.disabled=!!s.name
   btn.onclick=()=>confirm('Удалить «'+name+'» из черновика?')&&request('remove',name)
   row.append(label,btn);return row
  }))
  previous=key
 }
 el('current').textContent=s.current||'Комната не определена'
 el('active').textContent='Действующие комнаты · '+s.active.join(', ')
 el('found').textContent=s.found<0?'Ожидание сканирования':'Видимых точек Wi-Fi · '+s.found
}
async function request(op='',name='',scans=''){
 if(busy){
  if(op && !pending)pending={op,name,scans,version:JSON.stringify(data.draft)}
  return
 }
 busy=true;clearTimeout(timer)
 const c=new AbortController(),timeout=setTimeout(()=>c.abort(),12000)
 try{
  const opts={cache:'no-store',signal:c.signal}
  if(op){
   el('err').textContent=''
   opts.method='POST'
   opts.body=new URLSearchParams({op,name,scans,token:data.token,version:JSON.stringify(data.draft)})
  }
  const r=await fetch(op?'/edit':'/state',opts)
  if(!r.ok){el('err').textContent=r.status===403?'Подключитесь к ESP32-Rooms и откройте http://192.168.4.1/':await r.text();return}
  draw(await r.json())
  if(op==='start')el('name').value=''
 }catch{el('link').textContent='Нет связи · повтор…';if(op)el('err').textContent='Проверьте результат после восстановления связи.'}
 finally{busy=false;clearTimeout(timeout);if(pending){
  const job=pending;pending=null
  if(job.version===JSON.stringify(data.draft))request(job.op,job.name,job.scans)
  else timer=setTimeout(()=>request(),2300)
 }else timer=setTimeout(()=>request(),2300)}
}
el('new').onsubmit=e=>{e.preventDefault();if(!el('start').disabled)request('start',el('name').value.trim(),String(Number(el('scans').value)))}
el('stop').onclick=()=>confirm('Остановить замер и оставить записанные сканы?')&&request('stop')
el('apply').onclick=()=>confirm('Заменить все действующие комнаты на '+data.draft.join(', ')+'?')&&request('apply')
request()
</script></html>)HTML";
