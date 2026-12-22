/* Слои векторной карты. Координаты совпадают с планом блока, ось Y направлена вниз. */
const Floor = (B=>{
 const paths={
  hall:'M82 164H416V253H379V825H226V739H293V253H82Z',
  '553':'M379 739H653V963H325V825H379Z'
 };
 const wall='M82 180V164H133V15H653V963H19V253H82V242 M133 164H150M186 164H236M274 164H338M382 164H416M210 15V164M307 15V164M416 15V178M416 235V253 M82 253H293V490M293 540V572M293 623V739H19M19 553H293 M653 253H379V433M379 484V592M379 643V754M379 805V825H300M379 496H653M379 739H653 M226 739V755M226 805V963M226 825H247M325 825V963';
 const doors='M150 164H186M236 164H274M338 164H382M416 178V235M293 490V540M293 572V623M379 433V484M379 592V643M379 754V805M226 755V805M247 825H300';
 const view='-10 -20 1176 674';
 const shape=z=>{let [x,y,w,h]=z.box;return paths[z.id]||('M'+x+' '+y+'h'+w+'v'+h+'h-'+w+'Z')};
 // Линия состояния отступает от стен внутрь помещения. У коридора и 553 сложный контур.
 function inset(z,p){
  if(z.id==='hall')return 'M'+(82+p)+' '+(164+p)+'H'+(416-p)+'V'+(253-p)+'H'+(379-p)+'V'+(825-p)+'H'+(226+p)+'V'+(739+p)+'H'+(293+p)+'V'+(253-p)+'H'+(82+p)+'Z';
  if(z.id==='553')return 'M'+(379+p)+' '+(739+p)+'H'+(653-p)+'V'+(963-p)+'H'+(325+p)+'V'+(825+p)+'H'+(379+p)+'Z';
  const [x,y,w,h]=z.box;
  return 'M'+(x+p)+' '+(y+p)+'h'+(w-2*p)+'v'+(h-2*p)+'H'+(x+p)+'Z';
 }
 const palette={
  empty:{fill:'#D0D0D0',name:'Пусто'},
  ok:{fill:'#EDEBEE',name:'Норма'},
  warn:{fill:'#EDEBEE',stroke:'#F4D654',width:3.0,dash:'8 5',name:'Близко к порогу'},
  over:{fill:'#EDEBEE',stroke:'#DA6263',width:3.4,name:'Перегрузка'}
 };
 // Отображение всего блока на одной схеме. Преобразование общее для проёмов,
 // стен и людей. Подписи и радиусы меток сохраняют экранные пропорции.
 const scale=1.18, matrix='matrix(0 -1 '+scale+' 0 0 653)';
 const anchors={
  551:[269,32],552:[512,32],553:[755,32],554:[755,461],555:[568,392],556:[269,392],
  kitchen:[31,32],hall:[208.5,454,'Коридор'],wash:[89.5,278,'Душевая'],
  shower:[89.5,374,'Умывальная'],wc1:[89.5,468,'Санузел 1'],wc2:[894,357,'Санузел 2']
 };
 const portraitView='0 -2 672 981';
 const narrow={
  551:[426,292],552:[426,535],553:[426,778],554:[66,778],555:[66,592],556:[66,292],
  wc1:[171,94,'С/У 1'],wc2:[274,897,'С/У 2'],shower:[258,94,'Умыв.'],wash:[361,94,'Душ'],
  kitchen:[610,84,'Кухня'],hall:[195,218,'Коридор']
 };
 function caption(z,live,active,portrait){
  if(portrait){
   const [px,py,name]=narrow[z.id];
   return '<text class="zid" text-anchor="middle" x="'+px+'" y="'+py+'">'+(name||z.short)+'</text>';
  }
  const [u,y,title]=anchors[z.id],x=u*scale;
  return '<text class="zid" x="'+x+'" y="'+y+'" text-anchor="'+(title?'middle':'start')+'">'+
    (title||z.short)+'</text>';
 }
 const gradient=(id,color)=>'<radialGradient id="glow-'+id+'"><stop stop-color="'+color+'" stop-opacity=".85"/><stop offset=".44" stop-color="'+color+'" stop-opacity=".52"/><stop offset="1" stop-color="'+color+'" stop-opacity="0"/></radialGradient>';
 const definitions=transform=>'<defs>'+gradient('warn',palette.warn.stroke)+gradient('over',palette.over.stroke)+
 B.zones.map(z=>'<clipPath id="clip-'+z.id+'"><path transform="'+transform+'" d="'+inset(z,5)+'"/></clipPath>').join('')+'</defs>';
 const frames=[matrix,'translate(0 0)'].map(m=>definitions(m)+'<g transform="'+m+'">');
 function background(counts,selection=null,live=false,portrait=false){
  const surfaces=B.zones.map(z=>{
   const focus=z.id===selection,state=live?null:B.state(counts[z.id]||0,z.limit);
   const p=live?{fill:focus?'#a6e4d7':'#EDEBEE'}:palette[state];
   const info=live?'':', '+(counts[z.id]||0)+' из '+z.limit+', '+p.name;
   const aria=live?'':' role="button" tabindex="0" aria-label="'+z.name+info+'"';
   let s='<g data-zone="'+z.id+'"'+(live?'':' data-state="'+state+'"')+'>'+
    '<path class="zone"'+aria+' fill="'+p.fill+'" d="'+shape(z)+'"><title>'+z.name+info+'</title></path>';
   if(p.stroke){
    const outline=(color,width)=>'<path pointer-events="none" fill="none" stroke="'+color+'" stroke-width="'+width+'" '+(p.dash?'stroke-dasharray="'+p.dash+'" ':'')+'d="'+inset(z,7)+'"/>';
    s+=outline('var(--'+state+')',p.width);
   }
   if(live && focus){
    const [x,y,w,h]=z.box;
    const xy=[x+w/2,y+h/2];
    // Keep the marker clear of the centered bathroom labels.
    if(z.type==='shared')xy[portrait?1:0]+=portrait?36:-28;
    const [cx,cy]=xy;
    s+='<g id="live-dot" transform="translate('+cx+' '+cy+') '+(portrait?'':'scale(1 '+1/scale+')')+'"><title>ESP32 · '+z.name+'</title>'+
       '<circle r="19" fill="#1444c4" opacity=".18"/><circle r="12" fill="#1245cf" stroke="white" stroke-width="4"/></g>';
   }
   return s+'</g>';
  }).join('');
  // Перекрашиваем только существующие стены, оставляя вход и двери открытыми.
  const selected=B.zones.find(z=>z.id===selection);
  const highlight=selected?'<clipPath id="selected-walls"><path d="'+inset(selected,-3.2)+'"/></clipPath>'+
   '<use class="selected-walls" href="#walls" clip-path="url(#selected-walls)" stroke="var(--focus)"/>':'';
  return frames[Number(portrait)]+surfaces+
   '<g stroke="var(--wall)" stroke-width="3.3"><path id="walls" pointer-events="none" d="'+wall+'" stroke-linecap="square" fill="none"/>'+highlight+'</g>'+
   '<path d="'+doors+'" pointer-events="none" stroke="var(--door)" stroke-width="4" fill="none"/></g>'+
   B.zones.map(z=>caption(z,live,z.id===selection,portrait)).join('')+
   (portrait?'<g fill="#0f6e73" pointer-events="none"><text class="zid" x="14" y="188">Вход</text><path d="M12 208H104m-10 -9 10 9 -10 9" fill="none" stroke="#0f6e73" stroke-width="3"/></g>':
   '<g fill="#0f6e73" pointer-events="none"><text class="zid" x="243" y="630" text-anchor="middle">Вход</text>'+
   '<path d="M243 607V553m-8 9 8-9 8 9" fill="none" stroke="#0f6e73" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></g>');
 }
 // Positions in the existing corridor polygon, before screen rotation.
 function hallPoints(tags){
  const anchors={'hall-554':[320,781],'hall-middle':[336,500],'hall-kitchen':[319,209]}
  const used=[],points=[]
  // Reserve physical positions before distributing simulated occupants.
  tags.forEach((t,i)=>{
   if(!Object.hasOwn(anchors,t.section))return
   const [x,y]=anchors[t.section]
   const n=tags.slice(0,i).filter(a=>a.section===t.section).length
   const maxOffset=t.section==='hall-middle'?136:68
   const offset=Math.min(maxOffset,Math.ceil(n/2)*34)*(n%2?1:-1)
   const xy=t.section==='hall-middle'?[x,y+offset]:[x+offset,y]
   points[i]=xy;used.push(xy)
  })
  const slots=[500,452,548,404,596,356,644,308,692,260,740,212,782].map(y=>[336,y])
  tags.forEach((t,i)=>{
   if(points[i])return
   const xy=slots.find(([x,y])=>used.every(([a,b])=>Math.hypot(a-x,b-y)>=34))||[336,500]
   points[i]=xy;used.push(xy)
  })
  return points
 }
 function screen(p,portrait){return portrait?p.xy:[scale*p.xy[1],653-p.xy[0]]}
 function markers(list){
  return list.map(p=>'<g pointer-events="none" id="aura-'+p.id+'"><circle r="30"/></g>').join('')+
   list.map(p=>'<g data-id="'+p.id+'" id="tag-'+p.id+'" role="button" tabindex="0" class="motion">'+
    '<title>'+p.id+'</title><circle r="10" fill="transparent" class="focus-ring" stroke-width="2"/>'+
    '<circle class="tag" r="6"/></g>').join('');
 }
 return {background,markers,hallPoints,screen,view,portraitView,shape,palette,wall,doors}
})(typeof module!=='undefined'?require('./model.js'):Block);
if(typeof module!=='undefined')module.exports=Floor;
