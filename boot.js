'use strict';
/* ---------- Robustez: errores, contexto, recuperación, actualización ---------- */
let lastErr=0;const errors=[];
function report(e){const msg=String(e?.message||e);if(e?.name==='AbortError')return;errors.push(`${clock(Date.now())} ${msg}`);if(errors.length>20)errors.shift();if(Date.now()-lastErr>5000){lastErr=Date.now();toast('Error: '+msg.slice(0,120))}}
addEventListener('error',e=>report(e.error||e.message));
addEventListener('unhandledrejection',e=>report(e.reason));

/* Diagnóstico para probar en el teléfono */
async function diagnostics(){
  const perm=async n=>{try{return (await navigator.permissions.query({name:n})).state}catch{return 'no consultable'}};
  const yn=b=>b?'sí':'no',out=[];
  out.push(['Versión',VERSION],['Contexto seguro (HTTPS)',yn(isSecureContext)],['Instalada',yn(matchMedia('(display-mode: standalone)').matches)],['Sin conexión lista',yn(navigator.serviceWorker?.controller)],
    ['Movimiento (API)',yn('DeviceMotionEvent' in window)],['Magnetómetro (API)',yn('Magnetometer' in window)],['Sensor de luz (API)',yn('AmbientLightSensor' in window)],['Bloqueo de pantalla',yn('wakeLock' in navigator)],['Compartir archivos',yn(navigator.canShare?.({files:[new File(['a'],'a.csv',{type:'text/csv'})]}))]);
  for(const [t,n] of [['Permiso micrófono','microphone'],['Permiso cámara','camera'],['Permiso ubicación','geolocation'],['Permiso acelerómetro','accelerometer'],['Permiso magnetómetro','magnetometer']])out.push([t,await perm(n)]);
  try{const e=await navigator.storage.estimate();out.push(['Almacenamiento usado',(e.usage/1048576).toFixed(1)+' MB']);out.push(['Almacenamiento protegido',yn(await navigator.storage.persisted())])}catch{}
  let motionHz=0;const off=listen(window,'devicemotion',e=>{if(e.accelerationIncludingGravity?.x!=null)motionHz++});await new Promise(r=>setTimeout(r,1000));off();out.push(['Eventos de movimiento por segundo',motionHz]);
  if(current!=='diag')return;
  const text=out.map(r=>r.join(': ')).join('\n')+'\n'+navigator.userAgent+(errors.length?'\n\nErrores:\n'+errors.join('\n'):'');
  add(h('table',null,out.map(([k,v])=>h('tr',null,h('td',null,k),h('td',null,String(v))))),errors.length?h('pre',{style:'white-space:pre-wrap;font-size:12px'},errors.join('\n')):note('Sin errores registrados.'),
    row(btn('Copiar informe',()=>navigator.clipboard?.writeText(text).then(()=>toast('Copiado')).catch(()=>toast('No se pudo copiar')))));
}

/* Recupera una grabación interrumpida (cierre del navegador o batería) */
async function recover(){
  try{const d=(await files.all()).find(f=>f.id==='draft');if(!d||recorder.active)return;
    await files.put({name:'recuperado_'+d.name,csv:d.csv,rows:d.rows,created:d.created});await files.del('draft');toast(`Se recuperó una grabación interrumpida (${d.rows} filas)`);if(current==='files')render()}catch(e){console.warn(e)}
}
render();keepAwake();recover();
if(!isSecureContext||!/^https?:$/.test(location.protocol))document.body.insertBefore(warn('Estás viendo una vista previa del archivo: los sensores, el micrófono, la cámara y el modo sin conexión no funcionan aquí. Publica la app en GitHub Pages (https) y ábrela en Chrome.'),main);
else if('serviceWorker' in navigator){
  const had=!!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('sw.js').catch(report);
  navigator.serviceWorker.addEventListener('controllerchange',()=>{if(had&&!$('#upd'))document.body.insertBefore(h('div',{id:'upd',className:'warn'},'Hay una versión nueva. ',btn('Recargar',()=>{recorder.stop();setTimeout(()=>location.reload(),400)})),main)});
}
