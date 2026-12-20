// Локальный фронтенд для стенда. Node.js 20+. Доступ только через loopback.
'use strict';
const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const port = Number(process.env.FRONT_PORT || 8080);
const url = new URL(process.env.EVENTS_URL || 'http://127.0.0.1:3000/api/events');
const key = process.env.DEVICE_KEY;
const tag = process.env.TAG_ID;
if (url.username || url.password || (url.protocol !== 'https:' &&
  !(url.protocol === 'http:' && ['localhost','127.0.0.1','[::1]'].includes(url.hostname)))) {
  throw Error('Для внешнего API требуется HTTPS. Задайте ключ через DEVICE_KEY.');
}
const files = ['index.html','app.js','style.css','model.js','map.js'];
const types = {js:'text/javascript',html:'text/html',css:'text/css'};
http.createServer(async (req,res)=>{
  function send(status,data,type='application/json') {
    res.writeHead(status,{'Content-Type':type+'; charset=utf-8',
      'X-Content-Type-Options':'nosniff','Cache-Control':'no-store','Cross-Origin-Resource-Policy':'same-origin'});
    res.end(data);
  }
  if(!['127.0.0.1:'+port,'localhost:'+port].includes(req.headers.host))return send(403,'{}');
  if(req.method!=='GET')return send(405,'{}');
  const name=req.url.split('?')[0].slice(1)||'index.html';
  if(name==='api/events'){
    if(!key)return send(503,'{}');
    try{
      const data=await fetch(url,{headers:{Authorization:'Bearer '+key},redirect:'error',signal:AbortSignal.timeout(5500)});
      if(!data.ok)return send(data.status,'{}');
      const rows=await data.json();
      if(!Array.isArray(rows))return send(502,'{}');
      return send(200,JSON.stringify(rows.filter(row=>!tag||row.id===tag).map(({id,zone,rssi,time})=>({id,zone,rssi,time}))));
    }catch{return send(502,'{}')}
  }
  if(!files.includes(name))return send(404,'{}');
  try{
    let content=await fs.readFile(path.join(__dirname,name));
    if(name==='index.html'&&key)content=content.toString().replace('<html lang="ru">','<html lang="ru" data-api="events">');
    return send(200,content,types[name.split('.').pop()]);
  }catch{return send(404,'{}')}
}).listen(port,'127.0.0.1',()=>console.log('Карта открывается по адресу http://127.0.0.1:'+port));
