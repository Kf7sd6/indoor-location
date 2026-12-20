/* Геометрия блока 551–556. Все размеры рисунка даны в координатах исходного SVG.
 * door = [x, y, nx, ny], нормаль направлена из помещения в коридор.
 * Пороги используются в учебных сценариях и определены только для симуляции. */
const Block = (() => {
const zones = [
 ['551','Комната 551',20,5,[379,253,274,243],[379,458, -1,0]],
 ['552','Комната 552',20,5,[379,496,274,243],[379,618, -1,0]],
 ['553','Комната 553',20.7,5,[379,739,274,224],[379,780, -1,0]],
 ['554','Комната 554',13.9,3,[19,739,207,224],[226,780, 1,0]],
 ['555','Комната 555',15.3,4,[19,553,274,186],[293,598, 1,0]],
 ['556','Комната 556',24.7,6,[19,253,274,300],[293,515, 1,0]],
 ['kitchen','Кухня',16.9,6,[416,15,237,238],[416,206,-1,0]],
 ['hall','Коридор',25.4,10,[293,253,86,486],null],
 ['shower','Душевая',4.3,1,[210,15,97,149],[255,164,0,1]],
 ['wash','Умывальная',4.9,2,[307,15,109,149],[360,164,0,1]],
 ['wc1','Санузел у входа',3.4,1,[133,15,77,149],[168,164,0,1]],
 ['wc2','Санузел у 554',4.1,1,[226,825,99,138],[273,825,0,-1]]
].map(([id,name,area,limit,box,door],i)=>({id,name,area,limit,box,door,short:i<6?id:({wc1:'С/У 1',wc2:'С/У 2',wash:'Умыв.',shower:'Душ'}[id]||name),type:i<6?'room':id==='hall'?'hall':'shared'}));
const Z=Object.fromEntries(zones.map(z=>[z.id,z]));
const H='hall',K='kitchen', end=750;
const tracked='A-010';
const standard=Object.fromEntries(zones.map(z=>[z.id,z.limit]));
const state=(n,k)=>n===0?'empty':n>k?'over':n>=k*.8?'warn':'ok';
const edges=zones.filter(z=>z.door);
const tag=i=>'A-'+String(i+1).padStart(3,'0');
const pretty=t=>String(Math.floor(t/600)).padStart(2,'0')+':'+String(Math.floor(t/10)%60).padStart(2,'0');
const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
// Координаты движения (u,v) соответствуют развёрнутому на экране плану.
// Преобразование в координаты исходного плана выполняется один раз для каждого положения.
const origin=[[439,142],[337,180],[365,77],[596,94],[689,164],[554,198],
 [823,142],[903,86],[907,203],[854,525],[791,582],[917,572],
 [589,497],[684,556],[697,433],[489,481],[395,529],[322,448]];
const idFor=i=>String(551+Math.floor(i/3));
const doorway=z=>[z.door[1],653-z.door[0]];
const offset=(p,d)=>[p[0],p[1]+d];
const world=([x,y])=>[653-y,x];
// Ломаная параметризована пройденным расстоянием. Пересечение границы не меняет координаты.
function line(points){
 const stops=[0];
 for(let i=1;i<points.length;i++)stops.push(stops[i-1]+distance(points[i-1],points[i]));
 const length=stops.at(-1);
 function at(s){
  if(s<=0)return points[0];
  for(let i=1;i<points.length;i++)if(s<stops[i]){
   const f=(s-stops[i-1])/(stops[i]-stops[i-1]);
   return points[i-1].map((x,k)=>x+f*(points[i][k]-x));
  }
  return points.at(-1);
 }
 return {length,at,stops};
}
function fromDoor(id,slot,door=doorway(Z[id])){
 return line([door,offset(door,Z[id].door[2]*34),slot]);
}
const inbound=60, outbound=780/11.4;
const holding=line([[190,237],[190,193],[154,174],[111,193],[64,166],[72,118],[111,125],[148,110],[191,103],[209,55]]);
const approach=line([[190,237],[190,297],[780,297]]);
const exit=line([[190,237],[190,337],[780,337]]);
const spacing=34, stop=24, interval=2;
// Каждый следующий участник занимает освободившееся место, проходя расстояние до него.
// При движении к двери учитываются все ещё занятые позиции впереди.
function queuePosition(t,free,rank,first,speed){
 let minimum=0;
 for(let j=0;j<=rank;j++){
  const remaining=(first+interval*j-t)*speed;
  minimum=Math.max(minimum,spacing*(rank-j)+Math.min(stop,remaining));
 }
 return {s:Math.max(free,minimum),waiting:free<=minimum+1e-7&&minimum>=stop-1e-7};
}
const kitchenTrips=[[1,2.7],[16,2.6],[2,4.84],[17,4.6],[4,4.1],[13,4.55],[7,3.6],[10,5.3],[11,7.4]];
function meal(number,depart,order){
 const home=idFor(number-1), door=doorway(Z[home]), room=fromDoor(home,origin[number-1]);
 const [u,v]=door, entry=9.9+interval*order, back=8-order, leave=43.2+interval*back;
 const near=60+u-190,far=100+u-190;
 const join=depart+Math.abs(v-297)/inbound,turn=leave+far/outbound;
 const arrive=turn+Math.abs(v-337)/outbound, finish=arrive+room.length/outbound;
 const place=holding.stops[back+1],rise=38.4+back*.42;
 const events=[[0,home],[depart,H],[entry,K],[leave,H],[arrive,home]];
 function position(t){
  if(t<depart)return {pt:room.at((depart-t)*inbound),dest:t>depart-room.length/inbound?K:null};
  if(t<join)return {pt:offset(door,Math.sign(297-v)*inbound*(t-depart)),dest:K};
  if(t<entry){
   const q=queuePosition(t,near-(t-join)*inbound,order,9.9,inbound);
   return {pt:approach.at(q.s),dest:K,wait:q.waiting?K:null};
  }
  if(t<rise)return {pt:holding.at(Math.min(place,(t-entry)*inbound)),dest:t<entry+place/inbound?K:null};
  if(t<leave){
   const q=queuePosition(t,place-(t-rise)*outbound,back,43.2,outbound);
   return {pt:holding.at(q.s),dest:home,wait:q.waiting?K:null};
  }
  if(t<turn)return {pt:exit.at((t-leave)*outbound),dest:home};
  if(t<arrive)return {pt:offset([u,337],Math.sign(v-337)*(t-turn)*outbound),dest:home};
  return {pt:room.at((t-arrive)*outbound),dest:t<finish?home:null};
 }
 return {events,position};
}
// Встречные потоки следуют по разным сторонам коридора. Начало и конец маршрута
// проходят через отдельные стороны проёма с учётом времени его освобождения.
function exchange(number,target,start,reverse,guest){
 const home=idFor(number-1), spot=origin[number-1];
 function path(a,b,from,to,depart){
  const A=doorway(Z[a]),D=doorway(Z[b]),dir=Math.sign(D[0]-A[0]);
  const margin=Math.abs(A[0]-D[0])<35?20:17;
  A[0]-=dir*margin;D[0]-=dir*margin;
  const lane=dir===1?337:297;
  const first=fromDoor(a,from,A), last=fromDoor(b,to,D);
  const mid=line([A,[A[0],lane],[D[0],lane],D]);
  const speed=46, arrive=depart+mid.length/speed;
  const begin=depart-first.length/speed, finish=arrive+last.length/speed;
  const at=t=>t<depart?first.at((depart-t)*speed):t<arrive?mid.at((t-depart)*speed):last.at((t-arrive)*speed);
  return {arrive,position:t=>({pt:at(t),dest:t>begin&&t<finish?b:null})};
 }
 const a=path(home,target,spot,guest,start), b=path(target,home,guest,spot,reverse);
 return {events:[[0,home],[start,H],[a.arrive,target],[reverse,H],[b.arrive,home]],
         position:t=>(t<(start+reverse)/2?a:b).position(t)};
}
const routes=origin.map((pt,i)=>({events:[[0,idFor(i)]],position:()=>({pt})}));
kitchenTrips.forEach(([n,d],i)=>{routes[n-1]=meal(n,d,i)});
routes[2]=exchange(3,'556',13.5,31.8,[442,550]);
routes[17]=exchange(18,'551',13.5,31.8,[415,153]);
routes[5]=exchange(6,'555',23,68.3,[618,515]);
routes[14]=exchange(15,'552',23,68.3,[627,113]);
function sample(i,t){
 const r=routes[i],pos=r.position(t);
 const history=r.events.filter(([at])=>at<=t+1e-8).map(([time,zone])=>({t:time,zone}));
 const zone=history.at(-1).zone;
 return {i,id:tag(i),home:idFor(i),zone,xy:world(pos.pt),dest:pos.dest||null,wait:pos.wait||null,
         hop:pos.wait?(zone===H?K:H):null,history};
}
function count(people){
 const c=Object.fromEntries(zones.map(z=>[z.id,0]));
 for(const p of people)c[p.zone]++;
 return c;
}
const transitions=routes.flatMap(r=>r.events.map(([at,zone],j)=>({at,zone,from:r.events[j-1]?.[1]}))).sort((a,b)=>a.at-b.at);
class Simulation {
 constructor(){this.seek(0)}
 seek(tick){
  this.tick=Math.max(0,Math.min(end,tick));
  const sec=this.tick/10;
  this.people=routes.map((_,i)=>sample(i,sec));
  const n=count([]);this.peak={...n};
  for(const {at,zone,from} of transitions){
   if(at>sec+1e-8)break;
   if(from)n[from]--;
   this.peak[zone]=Math.max(this.peak[zone],++n[zone]);
  }
  this.gates=Object.fromEntries(edges.map(z=>[z.id,{wait:this.people.filter(p=>p.wait===z.id)}]));
  return this;
 }
 counts(){return count(this.people)}
}

function readRows(data,now=Date.now()){
 if(!Array.isArray(data))throw Error('Нужен массив записей API');
 let byId=new Map();
 for(const x of data){
  if(!x||typeof x.id!=='string'||!/^[A-Za-z0-9_-]{1,24}$/.test(x.id)||!Number.isFinite(x.time)||!(x.zone===null||typeof x.zone==='string')||!(x.rssi===null||Number.isInteger(x.rssi)&&x.rssi>=-127&&x.rssi<=0))throw Error('Проверьте поля id, zone, rssi и time');
  const zone=x.zone==='toilet'?'wc2':x.zone;
  if(!byId.has(x.id)||byId.get(x.id).time<x.time)byId.set(x.id,{id:x.id,time:x.time,zone:Object.hasOwn(Z,zone)?zone:null,rssi:x.rssi,unknown:x.zone!==null&&!Object.hasOwn(Z,zone)});
 }
 return [...byId.values()];
}
// В стендовом режиме цветом отмечаем только зону одной физической метки.
function device(data,now=Date.now()){
 const rows=readRows(data,now);
 if(rows.length>1)throw Error('Для стенда нужен один ID');
 return rows[0]||null;
}
return {zones,Z,H,K,standard,state,Simulation,tracked,end,pretty,distance,readRows,device};
})();
if(typeof module!=='undefined')module.exports=Block;
