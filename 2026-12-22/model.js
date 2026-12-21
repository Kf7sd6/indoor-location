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
 ['shower','Умывальная',4.3,2,[210,15,97,149],[255,164,0,1]],
 ['wash','Душевая',4.9,2,[307,15,109,149],[360,164,0,1]],
 ['wc1','Санузел у входа',3.4,2,[133,15,77,149],[168,164,0,1]],
 ['wc2','Санузел у 554',4.1,2,[226,825,99,138],[273,825,0,-1]]
].map(([id,name,area,limit,box,door],i)=>({id,name,area,limit,box,door,short:i<6?id:({wc1:'С/У 1',wc2:'С/У 2',wash:'Душ',shower:'Умыв.'}[id]||name),type:i<6?'room':id==='hall'?'hall':'shared'}));
const Z=Object.fromEntries(zones.map(z=>[z.id,z]));
const state=(n,k)=>n===0?'empty':n>k?'over':n>=k*.8?'warn':'ok';
const rooms=zones.filter(z=>z.id!=='hall');
const graph=Object.fromEntries(zones.map(z=>[z.id,z.door?['hall']:rooms.map(r=>r.id)]));
const pick=a=>a[Math.floor(Math.random()*a.length)];
function enter(tag,zone,now){
 if(tag.zone===zone)return false;
 tag.zone=zone;
 tag.moves.unshift({zone,time:now});
 tag.moves.length=Math.min(50,tag.moves.length);
 return true;
}
class Simulation {
 constructor(real=[],over=false,now=Date.now()){
  this.tags=[];
  this.over=over;
  for(let i=1;i<=16;i++){
   const choices=rooms.filter(r=>this.free(r.id,real));
   if(!choices.length)break;
   const tag={id:'V-'+String(i).padStart(2,'0'),moves:[],virtual:true};
   enter(tag,over&&i<=4?'554':pick(choices).id,now);
   tag.next=now+1000+i*620;
   this.tags.push(tag);
  }
 }
 free(id,real){
  const count=list=>list.filter(t=>t.zone===id).length;
  return count(this.tags)<Z[id].limit-Math.max(1,count(real));
 }
 tick(real,now=Date.now()){
  let changed=false;
  for(const t of this.tags){
   if(t.next>now || (this.over && t.zone==='554'))continue;
   const options=graph[t.zone].filter(id=>this.free(id,real));
   if(!options.length)continue;
   enter(t,pick(options),now);
   t.next=now+(t.zone==='hall'?2500:7500)*(1+Math.random()*1.7);
   changed=true;
  }
  return changed;
 }
}
return {zones,Z,state,Simulation,graph,enter};
})();
if(typeof module!=='undefined')module.exports=Block;
