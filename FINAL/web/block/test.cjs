'use strict';
const assert=require('node:assert/strict');
const B=require('./model.js'),F=require('./map.js');
const s=new B.Simulation();
// Читаем реальные границы и проёмы из того же SVG, который виден на карте.
function lines(d){
 const words=d.match(/[MHV]|\d+/g),result=[];
 let x,y;
 for(let i=0;i<words.length;){
  const cmd=words[i++],v=+words[i++];
  if(cmd==='M'){x=v;y=+words[i++];continue}
  const a=cmd==='H'?v:x,b=cmd==='V'?v:y;
  result.push([Math.min(x,a),Math.min(y,b),Math.max(x,a),Math.max(y,b)]);x=a;y=b;
 }
 return result;
}
const walls=lines(F.wall),doors=lines(F.doors);
function clearance([x,y],[l,t,r,b]){
 return Math.max(l-x,0,x-r)**2+Math.max(t-y,0,y-b)**2;
}
function contains(id,[x,y]){
 const inside=(a,b,w,h)=>a-1e-6<=x&&x<=a+w+1e-6&&b-1e-6<=y&&y<=b+h+1e-6;
 if(id==='hall')return inside(82,164,334,89)||inside(293,253,86,486)||inside(226,739,153,86);
 if(id==='553'&&inside(325,825,54,138))return true;
 return inside(...B.Z[id].box);
}
const ids=s.people.map(p=>p.id),monitor=[],lastDoor={};
let crossings=0,gap=Infinity,minWall=Infinity,maxSpeed=0,queueMax=0,previous;
for(let frame=0;frame<=7500;frame++){
 const time=frame/100;
 s.seek(frame/10);
 const c=s.counts();
 assert.equal(Object.values(c).reduce((a,b)=>a+b),18);
 assert.deepEqual(s.people.map(p=>p.id),ids);
 assert.equal(new Set(ids).size,18);
 for(const p of s.people){
  assert(contains(p.zone,p.xy),'Метка за границей зоны '+p.id+' '+time);
  for(const w of walls)minWall=Math.min(minWall,clearance(p.xy,w));
  for(let j=0;j<p.i;j++){
   const q=s.people[j],d=B.distance(p.xy,q.xy);
   gap=Math.min(gap,d);
   assert(d>=18,'Сближение '+p.id+' '+q.id+' '+time);
  }
  if(p.id===B.tracked&&p.zone!==monitor.at(-1)?.[1])monitor.push([time,p.zone]);
  if(!previous)continue;
  const before=previous[p.i],step=B.distance(p.xy,before.xy);
  maxSpeed=Math.max(step*100,maxSpeed);
  assert(step<=.685,'Скачок '+p.id+' '+time);
  if(before.zone===p.zone)continue;
  ++crossings;
  assert(p.zone==='hall'||before.zone==='hall');
  const room=p.zone==='hall'?before.zone:p.zone;
  const door=doors.find(d=>clearance(B.Z[room].door,d)===0);
  assert(door&&clearance(p.xy,door)<.5,'Пересечение вне проёма '+room+' '+time);
  assert(frame-(lastDoor[room]??-200)>=200,'Дверь занята '+room+' '+time);
  lastDoor[room]=frame;
 }
 previous=s.people;
 const queue=s.people.filter(p=>p.wait);
 assert.deepEqual(queue.map(p=>p.id),s.gates.kitchen.wait.map(p=>p.id));
 queueMax=Math.max(queueMax,queue.length);
 if(frame%10===0){
  const svg=F.background(c);
  assert.equal((svg.match(/data-zone=/g)||[]).length,12);
  assert(!/undefined|NaN/.test(svg));
 }
}
assert(Math.sqrt(minWall)>9,'Расстояние до стен '+Math.sqrt(minWall));
assert.equal(crossings,52);
assert(s.people.every(p=>p.home===p.zone&&!p.wait&&!p.dest));
assert.deepEqual(monitor,[[0,'554'],[5.3,'hall'],[23.9,'kitchen'],[45.2,'hall'],[56.6,'554']]);
const initial=JSON.stringify(s.seek(0).people);
const snapshots=[...Array(B.end+1)].map((_,i)=>JSON.stringify(s.seek(i).people));
for(let i=B.end;i>=0;i--)assert.equal(JSON.stringify(s.seek(i).people),snapshots[i]);
assert.equal(JSON.stringify(s.people),initial);
for(const [sec,n,waiting] of [[15,3,4],[20,6,3],[30,9,0],[50,5,5],[75,0,0]]){
 s.seek(sec*10);
 assert.equal(s.counts().kitchen,n);
 assert.equal(s.gates.kitchen.wait.length,waiting);
}
console.log({crossings,gap,minWall:Math.sqrt(minWall),maxSpeed,queueMax,monitor});
for(const [n,state,fill,stroke,dash] of [
 [0,'empty','#D0D0D0','#666666',true],
 [7,'ok','#EDEBEE',null,false],
 [8,'warn','#EDEBEE','#F4D654',true],
 [10,'warn','#EDEBEE','#F4D654',true],
 [11,'over','#EDEBEE','#DA6263',false]
]){
 for(const focus of [null,'hall']){
  const g=F.background({hall:n},focus).split('data-zone="hall"')[1].split('</g>')[0];
  assert(g.includes('data-state="'+state+'"'));
  assert(g.includes('fill="'+fill+'"'));
  assert.equal(g.includes('stroke-dasharray'),dash);
  if(stroke)assert(g.includes('stroke="'+stroke+'"'));
 }
}
const base={id:'M1',time:150000,zone:'554',rssi:-60};
const rows=[base,{...base,time:160000,zone:'hall'}];
assert.equal(B.device(rows,160000).zone,'hall');
assert.equal(B.device([{...base,zone:null}],160000).zone,null);
assert.equal(B.device([{...base,zone:'unknown'}],160000).zone,null);
assert.equal(B.device([],160000),null);
assert.equal(B.device([base],210000).zone,'554');
assert.equal(B.device([{...base,zone:'toilet'}],210000).zone,'wc2');
assert.equal(B.device([{...base,zone:'shower'}],210000).zone,'shower');
assert.equal(B.device([base],209999).zone,'554');
assert.throws(()=>B.device([{...base,rssi:1}],160000));
assert.throws(()=>B.device([...rows,{...base,id:'M2'}],160000));
for(const zone of [null,'554','hall','kitchen']){
 const svg=F.background({},zone,true);
 assert(!svg.includes('data-state='));
 assert.equal((svg.match(/fill="#a6e4d7"/g)||[]).length,zone?1:0);
 if(zone)assert(svg.includes('fill="#a6e4d7" d="'+F.shape(B.Z[zone])+'"'));
}
console.log('Проверено 7 501 состояние модели, повторная прокрутка, очереди, цвета и данные метки.');

for(const portrait of [true,false]){
 for(const zone of [null,'554','556','hall','kitchen','shower','wc2']){
  const svg=F.background({},zone,true,portrait);
  assert.equal((svg.match(/id="live-dot"/g)||[]).length,zone?1:0);
  assert(!svg.includes('NaN'));
  assert(!F.background({},zone,false,portrait).includes('live-dot'));
 }
}
