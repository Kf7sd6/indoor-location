'use strict'
const $=id=>document.getElementById(id)
const {Z,zones,Simulation}=Block
const narrow=matchMedia('(max-width: 570px) and (orientation: portrait), (max-aspect-ratio: 4/5) and (min-width: 901px)')
const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;')
let records=[],sim=null,archive=[],room='',selected='',past=false,connected=false
const real=()=>connected?records.filter(t=>t.active):[]
const name=t=>esc(localStorage.getItem('tag:'+t.id)|| (t.virtual?'Метка '+t.id.slice(2):t.id))
const label=t=>t.virtual?'Симуляция':t.active&&connected?'LIVE':'Нет связи'
const back='<button id="back">‹ &nbsp; Все метки</button>'
const clock=new Intl.DateTimeFormat('ru',{hour:'2-digit',minute:'2-digit',second:'2-digit'})
function slots(z,n){
 const [x,y,w,h]=z.box
 if(z.id==='hall')return Array.from({length:n},(_,i)=>[336,292+i*450/Math.max(9,n-1)])
 let left=x+68,right=x+w-68,top=y+76,bottom=y+h-46,cols=Math.min(n,3)
 if(narrow.matches){left=x+38;right=x+w-38;if(z.id==='kitchen')top=y+108}
 if(z.type==='shared'){
  cols=2
  left=x+23;right=x+w-23;top=y+h/2+39;bottom=top
  if(!narrow.matches){return Array.from({length:n},(_,i)=>[x+w/2+(z.id==='wc1'?18:30),y+18+i*(h-36)/Math.max(1,n-1)])}
 }
 const rows=Math.ceil(n/cols)
 return Array.from({length:n},(_,i)=>{
  const row=Math.floor(i/cols),width=Math.min(cols,n-row*cols)
  return [width===1?(left+right)/2:left+i%cols*(right-left)/(width-1),
   rows===1?(top+bottom)/2:top+row*(bottom-top)/(rows-1)]
 })
}
function draw(tags){
 const portrait=narrow.matches
 $('map').setAttribute('viewBox',portrait?Floor.portraitView:Floor.view)
 const groups=Object.fromEntries(zones.map(z=>[z.id,tags.filter(t=>t.zone===z.id)]))
 const counts=Object.fromEntries(zones.map(z=>[z.id,groups[z.id].length]))
 const html=Floor.background(counts,room,false,portrait)
 if($('plan').source!==html){$('plan').innerHTML=html;$('plan').source=html}
 const old=new Map([...$('dots').children].map(el=>[el.dataset.tag,el]))
 for(const z of zones){
  const group=groups[z.id],points=slots(z,group.length)
  group.forEach((t,i)=>{
   const [x,y]=Floor.screen({xy:points[i]},portrait)
   let el=old.get(t.id)
   old.delete(t.id)
   if(!el){
    el=document.createElementNS('http://www.w3.org/2000/svg','g')
    el.dataset.tag=t.id
    el.setAttribute('role','button');el.setAttribute('tabindex','0')
    el.innerHTML='<circle r="20" fill="transparent"/><circle class="ring" r="17"/><circle class="core" r="14" stroke="white" stroke-width="3"/><text y="5" text-anchor="middle"></text>'
    el.style.setProperty('--pin',color(t))
    el.querySelector('text').textContent=t.virtual?Number(t.id.slice(2)):''
    $('dots').append(el)
   }
   if(el.dataset.place!==z.id){
    el.dataset.place=z.id
    if(!matchMedia('(prefers-reduced-motion: reduce)').matches)el.animate([{opacity:.75},{opacity:1}],220)
   }
   el.setAttribute('transform','translate('+x+' '+y+')'+(z.type==='shared'?' scale(.82)':''))
   el.setAttribute('class',(t.virtual?'virtual':'live')+(selected===t.id?' selected':''))
   el.setAttribute('aria-label',(localStorage.getItem('tag:'+t.id)||t.id)+' · '+z.name)
  })
 }
 for(const el of old.values())el.remove()
}
function render(){
 $('status').textContent=connected?(real().length?'В сети · ESP32: '+real().length:'Ожидание метки'):'Нет связи с сервером'
 $('status').classList.toggle('online',real().length>0)
 const tags=[...real(),...(sim?.tags||[])]
 draw(tags)
 const all=[...records,...(sim?.tags||archive)]
 const t=all.find(p=>p.id===selected)
 const list=$('list'),top=$('top')
 if($('rename'))return
 $('search').hidden=!!(t||room)
 const expanded=$('moves')?.open
 const scroll=list.scrollTop
 let title,body
 if(t){
  const here=tags.includes(t)
  title=(room?back.replace('Все метки',Z[room].name):past?back.replace('Все метки','История меток'):back)+'<h2><span>'+name(t)+'</span><button id="edit" aria-label="Переименовать" title="Переименовать"><svg viewBox="0 0 24 24"><path d="m4 16 13-13 4 4-13 13-5 1zM14 6l4 4"/></svg></button></h2>'
  body='<small>'+label(t)+'</small><h3>'+(here?Z[t.zone].name:'Неактивна')+'</h3><p>ID · '+t.id+'</p>'+
   '<details id="moves" '+(expanded?'open':'')+'><summary>Перемещения</summary>'+
   t.moves.map(m=>'<div class="move"><time>'+clock.format(m.time)+'</time>'+Z[m.zone].name+'</div>').join('')+'</details>'
 }else{
  const rows=past?all:room?tags.filter(t=>t.zone===room):tags
  const z=Z[room]
  title=(past||room?back:'')+'<h2>'+(past?'История меток':room?z.name:'Метки')+
   '<small>'+rows.length+(room?' из '+z.limit:'')+'</small></h2>'
  if(room&&rows.length>z.limit)title+='<strong>Перегрузка</strong>'
  const query=$('query').value.trim().toLowerCase()
  const matches=room?rows:rows.filter(p=>[(localStorage.getItem('tag:'+p.id)||name(p)),p.id,Z[p.zone].name].join(' ').toLowerCase().includes(query))
  body=matches.map(p=>'<button class="row" data-tag="'+p.id+'"><i style="--pin:'+color(p)+'">'+(p.virtual?p.id.slice(2):'')+'</i><span>'+name(p)+'<small>'+Z[p.zone].name+'</small></span><em>'+(p.virtual?'':label(p))+'</em></button>').join('')||
   '<p>'+(room?'В помещении никого нет':query?'Ничего не найдено':past?'Перемещений пока нет':'Нет активных меток')+'</p>'
 }
 if(top.source!==title){top.innerHTML=title;top.source=title}
 if(list.source!==body){list.innerHTML=body;list.source=body;list.scrollTop=scroll}
}
function select(id='',zone='',history=false){
 $('rename')?.remove()
 $('top').source=null
 selected=id;room=zone;past=history
 $('list').scrollTop=0
 if($('moves'))$('moves').open=false
 render()
}
document.addEventListener('click',e=>{
 const target=e.target
 if(!target.closest('#settings'))$('settings').open=false
 const tag=target.closest('[data-tag]'),zone=target.closest('[data-zone]')
 if($('field').classList.contains('full')&&(tag||zone))$('expand').click()
 if(tag){
  if(selected===tag.dataset.tag)select()
  else select(tag.dataset.tag,tag.closest('#dots')?'':room,tag.closest('#dots')?false:past)
 }else if(zone)select('',room===zone.dataset.zone?'':zone.dataset.zone)
 else if(target.closest('#history'))select('','',!past)
 else if(target.closest('#back'))selected?select('',room,past):select()
 else if(target.closest('#map'))select()
 else if(target.closest('#edit')){
  const h=$('top').querySelector('h2')
  h.innerHTML='<form id="rename"><input maxlength="32" aria-label="Имя метки" placeholder="Имя метки"><button>Готово</button></form>'
  const input=h.querySelector('input')
  input.value=localStorage.getItem('tag:'+selected)||''
  input.focus();input.select()
  $('rename').onsubmit=event=>{
   event.preventDefault()
   localStorage.setItem('tag:'+selected,input.value.trim())
   h.replaceChildren();$('top').source=null;render()
  }
 }
})
document.addEventListener('keydown',e=>{
 if(e.key==='Escape'&&$('field').classList.contains('full')){$('expand').click();return}
 if(e.key==='Escape'&&e.target===$('query'))return
 if(e.key==='Escape'){if($('rename'))select(selected,room,past);else select()}
 if(['Enter',' '].includes(e.key)&&e.target.closest('#map')){
  e.preventDefault();e.target.dispatchEvent(new MouseEvent('click',{bubbles:true}))
 }
})
function toggle(mode){
 archive=sim?.tags||archive
 sim=mode?new Simulation(real(),mode==='over'):null
 $('settings').open=false
 $('play').setAttribute('aria-pressed',String(!!sim))
 $('play').textContent=sim?(sim.over?'Перегрузка':'Симуляция'):'Симуляция'
 if(selected.startsWith('V-'))select()
 else render()
}
$('play').onclick=()=>toggle(sim?null:'normal')
document.querySelectorAll('[data-mode]').forEach(b=>b.onclick=()=>toggle(b.dataset.mode))
setInterval(()=>{if(sim?.tick(real()))render()},500)
narrow.addEventListener('change',()=>{zoom(1);render()})
function update(data){records=data;connected=true;render()}
let polling
async function poll(){
 try{
  const r=await fetch('/api/events',{signal:AbortSignal.timeout(3500)})
  if(!r.ok)throw Error()
  const data=await r.json()
  if(polling)update(data)
 }catch{if(polling){connected=false;render()}}
}
function connect(){
 const ws=new WebSocket((location.protocol==='https:'?'wss://':'ws://')+location.host+'/stream')
 const timeout=setTimeout(()=>ws.close(),6000)
 ws.onmessage=e=>{
  clearTimeout(timeout);clearInterval(polling);polling=null
  update(JSON.parse(e.data))
 }
 ws.onclose=()=>{
  clearTimeout(timeout)
  if(!polling){polling=setInterval(poll,4000);poll()}
  setTimeout(connect,2500)
 }
}
const colors=['#1859dc','#007a70','#7641c9','#ad4823','#276889','#b02761']
const color=t=>t.virtual?colors[(Number(t.id.slice(2))-1)%colors.length]:'#003cba'
$('query').oninput=render
function theme(value){
 document.documentElement.dataset.theme=value
 const title=value==='dark'?'Светлая тема':'Тёмная тема'
 $('theme').title=title
 $('theme').setAttribute('aria-label',title)
}
theme(document.documentElement.dataset.theme)
$('theme').onclick=()=>{
 const next=document.documentElement.dataset.theme==='light'?'dark':'light'
 theme(next)
 localStorage.setItem('geo-theme',next)
}
function sheet(open){
 $('panel').classList.toggle('expanded',open)
 $('handle').setAttribute('aria-expanded',String(open))
}
$('handle').onclick=e=>{if(!e.detail||Math.abs(e.clientY-startY)<=12)sheet(!$('panel').classList.contains('expanded'))}
let startY
$('handle').onpointerdown=e=>{startY=e.clientY;e.target.setPointerCapture(e.pointerId)}
$('handle').onpointerup=e=>{
 if(Math.abs(e.clientY-startY)>12){
  sheet(e.clientY<startY)
 }
}
let scale=1,x=0,y=0,drag=null
const map=$('map')
function zoom(next){
 scale=Math.max(1,Math.min(3,next))
 const clamp=(n,size)=>Math.sign(n)*Math.min(Math.abs(n),size*(scale-1)/2)
 x=clamp(x,map.clientWidth);y=clamp(y,map.clientHeight)
 map.style.transform='translate('+x+'px,'+y+'px) scale('+scale+')'
 $('fit').textContent=Math.round(scale*100)+'%'
 $('minus').disabled=scale===1
 $('plus').disabled=scale===3
}
$('plus').onclick=()=>zoom(scale+.5)
$('minus').onclick=()=>zoom(scale-.5)
$('fit').onclick=()=>zoom(1)
$('expand').onclick=()=>{
 const full=$('field').classList.toggle('full')
 $('expand').setAttribute('aria-label',full?'Свернуть карту':'Развернуть карту')
 zoom(1)
}
map.onpointerdown=e=>{if(scale>1)drag={a:e.clientX,b:e.clientY,x,y}}
map.onpointermove=e=>{
 if(!drag||Math.hypot(e.clientX-drag.a,e.clientY-drag.b)<4)return
 map.setPointerCapture(e.pointerId)
 drag.moved=true
 x=drag.x+e.clientX-drag.a;y=drag.y+e.clientY-drag.b;zoom(scale)
}
map.onpointercancel=()=>drag=null
map.onpointerup=()=>{
 if(drag?.moved)map.addEventListener('click',e=>e.stopPropagation(),{once:true})
 drag=null
}
window.addEventListener('resize',()=>zoom(scale))
zoom(1)
render();connect()
