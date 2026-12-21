'use strict';
(()=>{
const byId=id=>document.getElementById(id), $=byId;
const sim=new Block.Simulation();
const ZONES=Object.fromEntries(Block.zones.map(z=>[z.id,{...z,k:z.limit}]));
const ORDER=Block.zones.map(z=>z.id),zoneState=Block.state,PAGE_SIZE=12;
const rosterEl=$('roster'),detailEl=$('detail'),queueNotice=$('queueNotice'),queueRoutes=$('queueRoutes'),alertsEl=$('alerts');
let t=0, running=false, speed=1, active=false, people=sim.people;
let selectedId=null,selectedZone=null,query='',resultPage=0;
const clock=s=>[Math.floor(s/60),Math.floor(s%60)].map(n=>String(n).padStart(2,'0')).join(':');
const cache=new WeakMap();
function setHTML(el,txt){
  if(cache.get(el)===txt&&el.childNodes.length)return;
  const focused=el.contains(document.activeElement)?document.activeElement:null;
  const focusKey=focused?.closest('details')?.dataset.section, focusId=focused?.dataset.id||focused?.dataset.zone;
  el.innerHTML=txt;cache.set(el,txt);
  if(focusKey)el.querySelector('details[data-section="'+focusKey+'"] summary')?.focus({preventScroll:true});
  if(focusId)el.querySelector('[data-id="'+focusId+'"],[data-zone="'+focusId+'"]')?.focus({preventScroll:true});
}
function stateLabel(state) {
  if (state === "empty") return "Пусто";
  if (state === "ok") return "Норма";
  if (state === "warn") return "Близко к порогу";
  return "Перегрузка";
}

function hash(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[c]));
}

function humanCount(n) {
  const many = n % 100 >= 11 && n % 100 <= 14;
  const few = n % 10 >= 2 && n % 10 <= 4;
  return n + (few && !many ? " человека" : " человек");
}

function renderRoster(c) {
  const q = query.trim().toLowerCase().replace(/^а(?=-?\d)/,'a');
  if (selectedId || selectedZone) {
    rosterEl.textContent = "";
    return;
  }
  const rooms = ORDER.filter((id) => !q || id.toLowerCase().includes(q) || ZONES[id].name.toLowerCase().includes(q) || ({wc1:"санузел 1",wc2:"санузел 2"}[id] || "").includes(q));
  const matches = q ? people.filter((p) => p.id.toLowerCase().includes(q) || p.id.toLowerCase().replace('-', '').includes(q)) : [];
  const rows = rooms.map((id) => {
    const zone = ZONES[id];
    const state = zoneState(c[id], zone.k);
    return `<button class="room-row" data-zone="${id}" type="button">
      <span class="swatch" title="${stateLabel(state)}"><i class="${state}"></i></span>
      <span>${esc(zone.name)}</span><span class="row-value">${c[id]} / ${zone.k}</span></button>`;
  });
  rows.push(...matches.map((p) => `<button class="person-row" data-id="${p.id}" type="button">
    <b>${p.id}</b><span class="row-value">${esc(ZONES[p.zone].name)}</span></button>`));
  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  resultPage = Math.min(resultPage, pages - 1);
  const start = resultPage * PAGE_SIZE;
  const pager = pages > 1 ? `<div class="pager">
    <button type="button" data-page="-1" aria-label="Предыдущая страница" ${resultPage === 0 ? "disabled" : ""}>←</button>
    <span>${resultPage + 1} из ${pages}</span>
    <button type="button" data-page="1" aria-label="Следующая страница" ${resultPage + 1 === pages ? "disabled" : ""}>→</button></div>` : "";
  const markup = `<div class="roster-head"><h2 class="panel-title">${q ? "Результаты поиска" : "Помещения"}</h2>${q ? "" : '<span>Люди / порог</span>'}</div>
    ${rows.length ? rows.slice(start, start + PAGE_SIZE).join("") : '<p class="meta">Совпадений нет.</p>'}${pager}`;
  setHTML(rosterEl, markup);
}

function rssiRows(person) {
  const rows = ORDER.map((id) => {
    const noise = ((hash(person.id + id) + Math.floor(t) * 13) % 7) - 3;
    let value = -99 + (noise % 3);
    if (id === person.zone) value = -62 + noise;
    else if (id === "hall" || person.zone === "hall") value = -84 + noise;
    return { id, value };
  });
  rows.sort((a, b) => b.value - a.value);
  return rows.slice(0, 4).map((r) => {
    const here = r.id === person.zone;
    return `<tr class="${here ? "here" : ""}"><td>${esc(ZONES[r.id].name)}</td><td class="num">${r.value} дБм</td></tr>`;
  }).join("");
}

function renderDetail(c) {
  const back = byId("back");
  back.hidden = !selectedId && !selectedZone;
  back.textContent = selectedId && selectedZone ? "← К помещению" : query.trim() ? "← К результатам" : "← К помещениям";
  if (selectedId) {
    const p = people.find((x) => x.id === selectedId);
    if (!p) {
      detailEl.innerHTML = "";
      return;
    }
    const zone = ZONES[p.zone];
    const n = c[p.zone];
    const state = zoneState(n, zone.k);
    const u = n / zone.k;
    const open = (name) => detailEl.querySelector(`details[data-section="${name}"][data-owner="${p.id}"]`)?.open ? "open" : "";
    const path = p.history.map(h => `<li><time>${clock(h.t)},${Math.floor((h.t+1e-8)*10)%10}</time><span>${esc(ZONES[h.zone].name)}</span></li>`).reverse().join("");
    const motion = p.wait ? 'Ожидает прохода' : p.dest ? 'В движении' : 'В помещении';
    const target = p.dest && p.dest !== p.zone ? `<span>Направление</span><b>${ZONES[p.dest].name}</b>` : '';
    const markup = `
      <h2 class="who">${esc(p.id)}</h2>
      <p class="where">${esc(zone.name)}</p>
      <span class="pill ${state}">${esc(stateLabel(state))}</span>
      <div class="kv">
        <span>Состояние</span><b>${motion}</b>${target}
        <span>Комната проживания</span><b>${p.home}</b>
        <span>Загрузка зоны</span><b>${n} / ${zone.k} · ${Math.round(u*100)} %</b>
      </div>
<details data-section="signal" data-owner="${p.id}" ${open("signal")}><summary>Модельный сигнал</summary>
        <p class="meta">дБм — единица мощности сигнала. Например, −60 дБм сильнее −62 дБм. Симуляция рассчитывает эти значения по помещению метки.</p>
        <table class="rssi"><thead><tr><th>Помещение</th><th>Мощность</th></tr></thead><tbody>${rssiRows(p)}</tbody></table>
      </details>
      <details data-section="history" data-owner="${p.id}" ${open("history")}><summary>История перемещений</summary>
        <ul class="timeline">${path}</ul>
      </details>`;
    setHTML(detailEl, markup);
    return;
  }

  if (selectedZone) {
    const zone = ZONES[selectedZone];
    const n = c[selectedZone];
    const state = zoneState(n, zone.k);
    const over = Math.max(0, n - zone.k);
    const density = (n / zone.area).toFixed(2).replace(".", ",");
    const inside = people.filter((p) => p.zone === selectedZone);
    const waiting = selectedZone === 'hall' ? inside.filter(p=>p.wait).length : sim.gates[selectedZone].wait.length;
    const queueLabel = selectedZone === 'hall' ? 'Ожидают в коридоре' : 'Очередь у двери';
    const buttons = inside.map((p) => `<button type="button" class="${p.wait ? "wait" : ""}" title="${p.wait ? "Ожидает прохода" : p.id}" data-id="${p.id}">${esc(p.id)}</button>`).join("");
    const markup = `
      <h2 class="who">${esc(zone.name)}</h2>
      <p class="where">Блок 551–556</p>
      <span class="pill ${state}">${esc(stateLabel(state))}</span>
      <div class="kv">
        <span>Людей в помещении</span><b>${humanCount(n)}</b>
        <span>Порог загрузки</span><b>${zone.k}</b>
        <span>Заполнение</span><b>${Math.round(n / zone.k * 100)}%</b>
        <span>Плотность</span><b>${density} чел./м²</b>
        <span>Превышение</span><b>${over}</b>
        <span>${queueLabel}</span><b>${humanCount(waiting)}</b>
        <span>Максимум</span><b>${sim.peak[selectedZone] || 0}</b>
        <span>Площадь</span><b>${zone.area.toLocaleString("ru")} м²</b>
      </div>
      <h3 class="panel-title">Люди в помещении</h3>
      ${buttons ? `<div class="person-grid">${buttons}</div>` : '<p class="meta">В помещении нет людей.</p>'}`;
    setHTML(detailEl, markup);
    return;
  }

  detailEl.textContent = "";
}

function renderAlerts(c) {
  const blocks = [];
  const overs = ORDER.filter((id) => c[id] > ZONES[id].k);
  if (overs.length) {
    const text = overs.map((id) => `${ZONES[id].name}: ${c[id]} из ${ZONES[id].k}`).join("; ");
    blocks.push(`<div class="alert danger"><b>Порог превышен.</b> ${esc(text)}.</div>`);
  }

  const queues = new Map();
  for (const p of people) {
    if (!p.wait) continue;
    const key = p.zone + "|" + p.hop;
    queues.set(key, (queues.get(key) || 0) + 1);
  }
  const rows = Array.from(queues.keys()).sort().map((key) => {
    const [from, to] = key.split("|");
    return `<li class="queue-route">
      <span class="queue-path"><span>${esc(ZONES[from].name)}</span><span class="queue-arrow">→</span><span>${esc(ZONES[to].name)}</span></span>
      <span class="queue-count">${humanCount(queues.get(key))}</span>
    </li>`;
  }).join("");
  setHTML(queueRoutes,rows);
  queueNotice.hidden = queues.size === 0;
  const otherAlerts = blocks.join("");
  setHTML(alertsEl,otherAlerts);
}

function selectPerson(id) {
  selectedId = id;
  renderPanels();
}

function selectZone(id) {
  selectedZone = id;
  selectedId = null;
  renderPanels();
}



const svg=$('map');
const narrow=matchMedia('(max-width: 600px)');
let liveZone=null;
function reorient(){
 svg.setAttribute('viewBox',narrow.matches?Floor.portraitView:Floor.view);
 if(active)$('rooms').innerHTML=Floor.background({},liveZone,true,narrow.matches);
 else {zoneKey='';renderMap(sim.counts())}
}
svg.setAttribute('viewBox',narrow.matches?Floor.portraitView:Floor.view);
narrow.addEventListener('change',reorient);
$('people').innerHTML=Floor.markers(people);
const nodes=people.map(p=>{
 const marker=$('tag-'+p.id),aura=$('aura-'+p.id);
 return {marker,dot:marker.querySelector('.tag'),ring:marker.querySelector('.focus-ring'),aura,spot:aura.firstElementChild};
});
function moveDots(){
 for(const p of people){
  const node=nodes[p.i], [x,y]=Floor.screen(p,narrow.matches);
  const pos='translate('+x.toFixed(3)+' '+y.toFixed(3)+')';
  node.marker.setAttribute('transform',pos);
  if(!node.aura.hasAttribute('display'))node.spot.setAttribute('transform',pos);
 }
}
let zoneKey='',lastState='';
function renderMap(c){
 const focus=selectedId?people.find(p=>p.id===selectedId).zone:selectedZone;
 const key=ORDER.map(id=>c[id]).join('/')+':'+focus;
 if(key!==zoneKey){
  zoneKey=key;
  const area=document.activeElement?.closest('#rooms [data-zone]')?.dataset.zone;
  $('rooms').innerHTML=Floor.background(c,focus,false,narrow.matches);
  if(area)$('rooms').querySelector('[data-zone="'+area+'"] .zone')?.focus({preventScroll:true});
 }
 for(const p of people){
  const {marker,dot,ring,aura,spot}=nodes[p.i],isSelected=p.id===selectedId;
  const st=zoneState(c[p.zone],ZONES[p.zone].k);
  if(st==='warn'||st==='over'){
   aura.removeAttribute('display');aura.setAttribute('clip-path','url(#clip-'+p.zone+')');
   // Граница подсветки остаётся на месте, двигается только пятно.
   spot.setAttribute('fill','url(#glow-'+st+')');
  }else aura.setAttribute('display','none');
  marker.setAttribute('aria-label',p.id+', '+ZONES[p.zone].name);
  marker.firstElementChild.textContent=p.id+' · '+ZONES[p.zone].name;
  dot.setAttribute('fill',p.wait?'#fffdf9':p.dest?'#0f6e73':'#160C0D');
  dot.setAttribute('class','tag'+(p.wait?' wait':'')+(isSelected&&!p.wait?' sel':''));
  if(isSelected)ring.setAttribute('stroke','#0f6e73');else ring.removeAttribute('stroke');
 }
 moveDots();
}
function renderStats(c){
 const waiting=people.filter(p=>p.wait).length;
 const stats=[['Время',clock(t)+' / '+clock(Block.end/10)],['Люди',people.length],
   ['В коридоре',c.hall],['В очереди',waiting]];
 setHTML($('stats'),stats.map(([label,value])=>'<div class="stat"><span>'+label+'</span><strong>'+value+'</strong></div>').join(''));
 $('btnPlay').dataset.running=String(running);
 $('playLabel').textContent=running?'Пауза':t>=75?'Сначала':'Пуск';
 $('btnStep').disabled=$('btnReset').disabled=t>=75;
 for(const btn of $('speeds').children)btn.setAttribute('aria-pressed',String(+btn.dataset.speed===speed));
}
function renderPanels(){
 const c=sim.counts();
 renderRoster(c);renderDetail(c);renderAlerts(c);renderStats(c);renderMap(c);
}
let frameId,prev=null;
function display(tick,force=false){
 sim.seek(tick); t=sim.tick/10;people=sim.people;
 $('seek').value=String(Math.floor(sim.tick));
 const key=people.map(p=>p.zone+(p.wait?'w':p.dest?'m':'s')).join('/');
 if(force||lastState!==key){
  lastState=key;renderPanels();
 }else {
  if(Math.floor(t)!==lastSecond){renderStats(sim.counts());if(selectedId)renderDetail(sim.counts())}
  moveDots();
 }
 lastSecond=Math.floor(t);
}
let lastSecond=0;
function frame(now){
 if(active||!running)return;
 if(prev==null)prev=now;
 const elapsed=Math.min(65,Math.max(0,now-prev));prev=now;
 const tick=Math.min(Block.end,sim.tick+elapsed*speed/100);
 if(tick===Block.end)running=false;
 display(tick,!running);
 if(running)frameId=requestAnimationFrame(frame);
}
function pause(){
 running=false;prev=null;cancelAnimationFrame(frameId);
}
function rewind(){
 pause();selectedId=selectedZone=null;query='';resultPage=0;$('search').value='';
 display(0,true);
}
$('btnPlay').onclick=()=>{
 if(running)pause();else{
  if(sim.tick>=Block.end)rewind();
  running=true;prev=null;frameId=requestAnimationFrame(frame);
 }
 renderStats(sim.counts());
};
$('btnRestart').onclick=rewind;
$('btnReset').onclick=()=>{pause();display(Block.end,true)};
$('btnStep').onclick=()=>{pause();display(sim.tick+10,true)};
$('seek').oninput=e=>{pause();display(+e.target.value,true)};
for(const n of [1,4,10]){
 const btn=document.createElement('button');btn.type='button';btn.dataset.speed=n;btn.textContent=n+'×';
 btn.onclick=()=>{speed=n;renderStats(sim.counts())};
 $('speeds').append(btn);
}
$('search').oninput=e=>{
 query=e.target.value;selectedId=selectedZone=null;resultPage=0;renderPanels();
};
function choose(el){
 if(active)return;
 const tag=el.closest('[data-id]'),room=el.closest('[data-zone]');
 if(tag){if(svg.contains(el))selectedZone=null;selectPerson(tag.dataset.id)}
 else if(room)selectZone(room.dataset.zone);
}
svg.onclick=e=>choose(e.target);
svg.onkeydown=e=>{
 if(e.key===' '||e.key==='Enter'){e.preventDefault();e.stopPropagation();choose(e.target)}
};
$('aside').onclick=e=>{
 const page=e.target.closest('[data-page]');
 if(e.target.closest('#back')){
  if(selectedId)selectedId=null;else selectedZone=null;
  renderPanels();
 }else if(page){resultPage+=+page.dataset.page;renderPanels()}
 else choose(e.target);
};
window.addEventListener('keydown',e=>{
 if(active||e.target.matches('input,textarea,button,summary'))return;
 if(e.code==='Space'){e.preventDefault();$('btnPlay').click()}
 if(e.code==='Escape')$('back').click();
});
let socket,retry,deadline,failures=0;
function stopStream(){
 clearTimeout(retry);clearTimeout(deadline);
 const old=socket;socket=null;old?.close();
 clearInterval(poll);revision++;controller?.abort();controller=null;
}
function drawTags(data){
 const tags=data.filter(x=>/^ESP-[0-9A-F]{12}$/i.test(x.id));
 const rec=Block.device(tags);
 if(rec)lastReading=rec;
 showReading(lastReading,lastReading?'':'Нет данных метки');
 if(!rec && lastReading)byId('instruction').textContent='Нет новых данных · последнее известное положение';
}
function connectStream(){
 if(!active||!access||socket||document.hidden)return;
 clearTimeout(retry);
 const ws=socket=new WebSocket((location.protocol==='https:'?'wss://':'ws://')+location.host+'/stream');
 deadline=setTimeout(()=>ws.close(),9000);
 ws.onopen=()=>{if(socket===ws)ws.send(access)};
 ws.onmessage=e=>{
  if(socket!==ws)return;
  clearTimeout(deadline);clearInterval(poll);failures=0;
  revision++;controller?.abort();controller=null;
  try{drawTags(JSON.parse(e.data))}
  catch{byId('instruction').textContent='Ошибка данных метки'}
 };
 ws.onclose=e=>{
  if(socket!==ws)return;
  clearTimeout(deadline);socket=null;
  if(e.code===4001)return disconnectTag('Проверьте ключ доступа');
  clearInterval(poll);refresh();poll=setInterval(refresh,700);
  retry=setTimeout(connectStream,Math.min(10000,500*2**Math.min(5,failures++)));
 };
}
let access='';
function disconnectTag(message){
  stopStream();
  access='';lastReading=null;
  $('login').hidden=false;$('logout').hidden=true;
  showReading(null,message);
}
$('login').onsubmit=e=>{
  e.preventDefault();access=$('secret').value.trim();$('secret').value='';
  if(!access)return;
  $('login').hidden=true;$('logout').hidden=false;
  connectStream();
};
$('logout').onclick=()=>disconnectTag('Введите ключ доступа');
let poll,controller,lastReading,revision=0;
function showReading(rec,message){
  const zone=rec?.zone||null;
  liveZone=zone;byId('rooms').innerHTML=Floor.background({},zone,true,narrow.matches);
  $('tagRoom').textContent=message||(zone?ZONES[zone].name:rec?.unknown?'Зона вне плана':'Зона не определена');
  $('reading').replaceChildren();
  if(rec){
    const values=[['Идентификатор',rec.id],['Время приёма',new Date(rec.time).toLocaleTimeString('ru')]];
    for(const [label,value] of values){
      const dt=document.createElement('span'),dd=document.createElement('b');
      dt.textContent=label;dd.textContent=value;$('reading').append(dt,dd);
    }
  }
  byId('instruction').textContent=socket?.readyState===WebSocket.OPEN?'Обновление при смене помещения · WebSocket':'Последнее известное положение';
}
async function refresh(){
  if(!active || !access || document.hidden || controller)return;
  const request=++revision;
  const current=controller=new AbortController();
  const timeout=setTimeout(()=>current.abort(),7000);
  try{
    const result=await fetch('/api/events',{cache:'no-store',headers:{Authorization:'Bearer '+access},signal:current.signal});
    if(request!==revision)return;
    if(result.status===401)return disconnectTag('Проверьте ключ доступа');
    if(!result.ok)throw Error('API');
    const data=await result.json();
    if(request!==revision)return;
    drawTags(data);
    byId('instruction').textContent='Резервный опрос · восстановление WebSocket';
  }catch(error){
    if(request!==revision)return;
    const message=error.message==='Для стенда нужен один ID'?'Выберите ID на сервере':'Нет связи с сервером';
    showReading(lastReading,lastReading?'':message);
    if(lastReading)byId('instruction').textContent=message+' · последнее известное положение';
  }finally{
    clearTimeout(timeout);
    if(controller===current)controller=null;
  }
}

function switchMode(real){
 if(active===real)return;
 active=real;pause();stopStream();
 $('simMode').setAttribute('aria-pressed',String(!real));$('realMode').setAttribute('aria-pressed',String(real));
 document.querySelector('main').classList.toggle('connected',real);
 for(const id of ['legend','simInfo','toolbar','stats'])$(id).hidden=real;
 document.querySelector('.map-status').hidden=real;
 $('people').style.display=real?'none':'';$('tagInfo').hidden=!real;
 if(real){
  showReading(lastReading,access?'Получение данных…':'Введите ключ доступа');connectStream();
 }else{
  zoneKey='';$('instruction').textContent='Выберите точку или помещение на плане. Бирюзовым отмечены движущиеся люди.';renderPanels();
 }
}
$('simMode').onclick=()=>switchMode(false);
$('realMode').onclick=()=>switchMode(true);
document.addEventListener('visibilitychange',()=>{
 if(document.hidden){pause();if(!active)renderStats(sim.counts())}
 else if(active){stopStream();connectStream()}
});
display(0,true);
if(document.documentElement.dataset.api==='events'){
 $('modes').hidden=false;switchMode(true);
}
})();
