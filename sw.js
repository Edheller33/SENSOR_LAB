'use strict';
const C='sensorlab-v1.1.0';
const ASSETS=['./','index.html','core.js','info.js','tools.js','dsp.js','acoustics.js','magnet.js','boot.js','manifest.webmanifest','icon-192.png','icon-512.png'];
self.addEventListener('install',e=>e.waitUntil(caches.open(C).then(c=>c.addAll(ASSETS.map(u=>new Request(u,{cache:'reload'})))).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x.startsWith('sensorlab-')&&x!==C).map(x=>caches.delete(x)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{
  const u=new URL(e.request.url);
  if(e.request.method!=='GET'||u.origin!==location.origin||u.pathname.endsWith('/ping.txt'))return;
  e.respondWith(caches.open(C).then(async c=>(await c.match(e.request,{ignoreSearch:true}))||fetch(e.request)));
});
