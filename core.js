'use strict';
const VERSION='1.1.0', G0=9.80665;
const $=s=>document.querySelector(s);
function h(tag,props,...kids){
  const e=document.createElement(tag);
  for(const [k,v] of Object.entries(props||{})){
    if(k.startsWith('on'))e.addEventListener(k.slice(2),v);
    else if(k in e&&k!=='list')e[k]=v; else e.setAttribute(k,v);
  }
  e.append(...kids.flat().filter(x=>x!=null&&x!==false));
  return e;
}
const fmt=(v,d=2)=>Number.isFinite(v)?v.toFixed(d):'—';
const store={
  get(k,d){try{const v=localStorage.getItem('sl.'+k);return v==null?d:JSON.parse(v)}catch{return d}},
  set(k,v){try{localStorage.setItem('sl.'+k,JSON.stringify(v))}catch{}}
};
const settings=Object.assign({view:'graph',layout:'shared',axis:'all',time:'elapsed',line:2,rate:'ui',awake:true},store.get('settings',{}));
const RATES={max:['Más rápida',60],game:['Juego',50],ui:['IU',15],normal:['Normal',5]};
const calib=store.get('calib',{});
const saveCalib=()=>store.set('calib',calib);

/* ---------- Ciclo de vida: todo recurso abierto se libera al cambiar de vista ---------- */
let cleanups=[], viewToken=0;
const onLeave=fn=>cleanups.push(fn);
function leave(){viewToken++;const c=cleanups;cleanups=[];c.reverse().forEach(f=>{try{f()}catch(e){console.warn(e)}})}
function every(ms,fn){const id=setInterval(fn,ms);onLeave(()=>clearInterval(id))}
function frame(fn){let id,run=true;const loop=t=>{if(!run)return;fn(t);id=requestAnimationFrame(loop)};id=requestAnimationFrame(loop);onLeave(()=>{run=false;cancelAnimationFrame(id)})}
function listen(t,ev,fn,opt){t.addEventListener(ev,fn,opt);return ()=>t.removeEventListener(ev,fn,opt)}

/* ---------- Audio y cámara compartidos ---------- */
let actx=null;
async function audioCtx(){actx=actx||new AudioContext();if(actx.state!=='running')await actx.resume();return actx}
let mic=null;
async function openMic(){
  if(!mic)mic={n:0,p:(async()=>{
    const stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:false,noiseSuppression:false,autoGainControl:false}});
    const ctx=await audioCtx(), an=ctx.createAnalyser();an.fftSize=4096;an.smoothingTimeConstant=.5;
    const src=ctx.createMediaStreamSource(stream);src.connect(an);
    return {stream,ctx,an,src};
  })()};
  const m=mic;m.n++;
  try{const r=await m.p;let done=false;
    return {...r,close(){if(done)return;done=true;if(--m.n===0){r.src.disconnect();r.stream.getTracks().forEach(t=>t.stop());if(mic===m)mic=null}}};
  }catch(e){if(mic===m)mic=null;throw e}
}
/* Abre la cámara; se cierra sola al salir de la vista, incluso si el permiso llega tarde. */
async function openCam(video,facing='environment'){
  const token=viewToken;
  const stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:facing,width:{ideal:640},height:{ideal:480}}});
  const close=()=>{stream.getTracks().forEach(t=>t.stop());video.srcObject=null};
  if(token!==viewToken){close();throw new DOMException('Vista cerrada','AbortError')}
  onLeave(close);
  video.muted=true;video.playsInline=true;video.srcObject=stream;await video.play();
  return {stream,track:stream.getVideoTracks()[0],close};
}

/* ---------- Fuentes de datos ---------- */
/* Se pide el permiso si el navegador lo ofrece, pero no se bloquea: si no llegan datos, el aviso lo explica. */
async function askSensor(E){try{await E?.requestPermission?.()}catch(e){console.info(e.message)}}
function motion(pick){
  return async emit=>{
    if(!('DeviceMotionEvent' in window))throw Error('Este navegador no expone sensores de movimiento.');
    await askSensor(DeviceMotionEvent);
    return listen(window,'devicemotion',e=>{const v=pick(e);if(v&&v.every(Number.isFinite))emit(v)});
  };
}
const xyz=a=>a&&a.x!=null?[a.x,a.y,a.z]:null;
function generic(cls,read){
  return async emit=>{
    if(!(cls in window))throw Error(`El navegador no expone ${cls}. En Chrome o Brave activa chrome://flags/#enable-generic-sensor-extra-classes y reinicia.`);
    const s=new window[cls]({frequency:RATES[settings.rate][1]});
    await new Promise((ok,ko)=>{
      const t=setTimeout(()=>{s.stop();ko(Error(cls+' no respondió.'))},3000);
      s.onerror=e=>{clearTimeout(t);ko(Error(`${cls}: ${e.error.name}. ${e.error.message}`))};
      s.onreading=()=>{clearTimeout(t);ok();emit(read(s))};
      s.start();
    });
    return ()=>s.stop();
  };
}
function orientation(emit){
  const ev='ondeviceorientationabsolute' in window?'deviceorientationabsolute':'deviceorientation';
  return listen(window,ev,e=>{
    if(e.alpha==null)return;
    const scr=screen.orientation?screen.orientation.angle:0;
    emit([(360-e.alpha+scr)%360,e.beta,e.gamma],e.absolute===true);
  });
}
function analyserSource(read){
  return async emit=>{
    const m=await openMic(), buf=new Float32Array(m.an.fftSize);
    const id=setInterval(()=>{m.an.getFloatTimeDomainData(buf);const v=read(buf,m.ctx.sampleRate);if(v)emit(v)},Math.max(50,1000/RATES[settings.rate][1]));
    return ()=>{clearInterval(id);m.close()};
  };
}
const rms=b=>{let s=0;for(const x of b)s+=x*x;return Math.sqrt(s/b.length)};
/* Autocorrelación normalizada (McLeod). Devuelve Hz o null. */
function detectPitch(buf,sr,fmax=2000,fmin=50){
  if(rms(buf)<.01)return null;
  const N=Math.min(2048,buf.length>>1), max=Math.min(N-1,Math.floor(sr/fmin)), min=Math.floor(sr/fmax), d=new Float32Array(max+1);
  for(let lag=0;lag<=max;lag++){let a=0,m=0;for(let i=0;i<N;i++){const x=buf[i],y=buf[i+lag];a+=x*y;m+=x*x+y*y}d[lag]=m?2*a/m:0}
  let lag=1;while(lag<max&&d[lag]>0)lag++;
  const peaks=[];
  while(lag<max){while(lag<max&&d[lag]<=0)lag++;let best=lag;while(lag<max&&d[lag]>0){if(d[lag]>d[best])best=lag;lag++}if(best<max)peaks.push(best)}
  if(!peaks.length)return null;
  const top=Math.max(...peaks.map(p=>d[p]));if(top<.6)return null;
  const p=peaks.find(p=>d[p]>=.9*top);
  if(p<min)return null;
  const a=d[p-1],b=d[p],c=d[p+1],den=a-2*b+c, shift=den?.5*(a-c)/den:0;
  return sr/(p+shift);
}
const NOTES=['Do','Do#','Re','Re#','Mi','Fa','Fa#','Sol','Sol#','La','La#','Si'];
function noteOf(f,a4=440){const m=Math.round(69+12*Math.log2(f/a4)),ref=a4*2**((m-69)/12);return {name:NOTES[(m%12+12)%12]+(Math.floor(m/12)-1),cents:Math.round(1200*Math.log2(f/ref)),ref}}

const DEG=180/Math.PI;
const SRC={
  gforce:{name:'Fuerza G',unit:'g',ch:['x','y','z','total'],start:emit=>motion(e=>xyz(e.accelerationIncludingGravity))(v=>{const k=(calib.gforce||1)/G0,[x,y,z]=v.map(n=>n*k);emit([x,y,z,Math.hypot(x,y,z)])})},
  linacc:{name:'Aceleración lineal',unit:'m/s²',ch:['x','y','z','total'],zero:true,total:true,start:motion(e=>xyz(e.acceleration))},
  gyro:{name:'Giroscopio',unit:'rad/s',ch:['x','y','z','total'],zero:true,total:true,start:motion(e=>{const r=e.rotationRate;return r&&r.alpha!=null?[r.alpha/DEG,r.beta/DEG,r.gamma/DEG]:null})},
  tilt:{name:'Inclinación',unit:'°',ch:['cabeceo','balanceo','en_pantalla'],start:emit=>motion(e=>xyz(e.accelerationIncludingGravity))(([x,y,z])=>emit([Math.atan2(y,Math.hypot(x,z))*DEG,Math.atan2(x,z)*DEG,Math.atan2(x,y)*DEG]))},
  orient:{name:'Orientación',unit:'°',ch:['azimut','cabeceo','balanceo'],start:async emit=>{await askSensor(window.DeviceOrientationEvent);return orientation(emit)}},
  mag:{name:'Magnetómetro',unit:'µT',ch:['x','y','z','total'],total:true,offset:true,start:generic('Magnetometer',s=>[s.x,s.y,s.z])},
  light:{name:'Luz',unit:'lx',ch:['iluminancia'],start:generic('AmbientLightSensor',s=>[s.illuminance*(calib.light||1)])},
  sound:{name:'Nivel sonoro',unit:'dB aprox.',ch:['nivel'],start:analyserSource(b=>[Math.max(0,20*Math.log10(rms(b)||1e-6)+(calib.sound??100))])},
  pitch:{name:'Tono',unit:'Hz',ch:['frecuencia'],start:analyserSource((b,sr)=>{const f=detectPitch(b,sr);return f?[f]:null})},
  gps:{name:'GPS',unit:'',ch:['latitud','longitud','altitud_m','velocidad_ms','rumbo_deg','precision_m'],start:async emit=>{
    if(!navigator.geolocation)throw Error('Sin geolocalización.');
    let ko,ok;const fail=new Promise((_,r)=>ko=r),first=new Promise(r=>ok=r);
    const id=navigator.geolocation.watchPosition(p=>{const c=p.coords;emit([c.latitude,c.longitude,c.altitude??NaN,c.speed??NaN,c.heading??NaN,c.accuracy]);ok()},e=>{if(e.code===1)ko(Error('Permiso de ubicación denegado.'))},{enableHighAccuracy:true,maximumAge:0});
    try{await Promise.race([first,fail,new Promise(r=>setTimeout(r,1500))])}catch(e){navigator.geolocation.clearWatch(id);throw e}
    return ()=>navigator.geolocation.clearWatch(id);
  }}
};

/* Abre una fuente con diezmado según la tasa elegida, calibración y medición de Hz reales. */
async function openSource(id,cb,opts={}){
  const s=SRC[id], token=viewToken, min=1000/(opts.hz||RATES[settings.rate][1])-4;
  const gone=()=>new DOMException('Vista cerrada','AbortError');
  let last=-1e9,n=0,t0=performance.now();
  const st={hz:0,count:0,absolute:false,stop(){}};
  const offVec=opts.vector?await motion(e=>xyz(e.accelerationIncludingGravity))(opts.vector):null;
  if(offVec){if(token!==viewToken){offVec();throw gone()}onLeave(offVec)}
  const stop=await s.start((raw,abs)=>{
    const t=performance.now();if(id!=='gps'&&t-last<min)return;last=t;n++;st.count++;st.absolute=abs;
    if(t-t0>=1000){st.hz=n*1000/(t-t0);n=0;t0=t}
    let v=raw.slice(0,s.total?3:raw.length);
    const off=calib[id+'Off'],mc=id==='mag'&&calib.magCal;
    if(!opts.raw){if(mc)v=v.map((x,i)=>(x-mc.off[i])*mc.scale[i]);else if(off&&(s.zero||s.offset))v=v.map((x,i)=>x-(off[i]||0))}
    if(s.total)v.push(Math.hypot(...v));
    cb(v,t,st);
  });
  st.stop=stop;
  if(token!==viewToken){stop();throw gone()}
  onLeave(stop);
  return st;
}

/* ---------- Gráfica ---------- */
const COLORS=['#ff6b6b','#69db7c','#4dabf7','#ffd43b','#da77f2','#ff922b','#38d9a9','#e6e6e6'];
function fit(c){const r=c.getBoundingClientRect(),d=devicePixelRatio||1,w=Math.round(r.width*d),ht=Math.round(r.height*d);if(c.width!==w||c.height!==ht){c.width=w;c.height=ht}const g=c.getContext('2d');g.setTransform(d,0,0,d,0,0);g.clearRect(0,0,r.width,r.height);return [g,r.width,r.height]}
function extent(vals){let lo=Infinity,hi=-Infinity;for(const v of vals){if(!Number.isFinite(v))continue;if(v<lo)lo=v;if(v>hi)hi=v}if(lo===Infinity)return [0,1];if(hi-lo<1e-6){lo-=1;hi+=1}const p=(hi-lo)*.08;return [lo-p,hi+p]}
const fmtAxis=(v,step)=>{if(step>0)return v.toFixed(Math.max(0,Math.min(3,Math.ceil(-Math.log10(step)))));return Math.abs(v)>=1000?v.toFixed(0):Math.abs(v)>=10?v.toFixed(1):v.toFixed(2)};
/* series: [{label,color,pts:[[t,v]],right}] */
function plot(canvas,series,{span=10000,xy=false,dots=false}={}){
  const [g,w,ht]=fit(canvas);
  const right=series.some(s=>s.right), L=46, R=right?46:8, T=20, B=xy?18:6;
  const now=performance.now();
  const [x0,x1]=xy?extent(series.flatMap(s=>s.pts.map(p=>p[0]))):[now-span,now];
  const ey=side=>extent(series.filter(s=>!!s.right===side).flatMap(s=>s.pts.map(p=>p[1])));
  const Y=[ey(false),ey(true)];
  const px=x=>L+(x-x0)/(x1-x0)*(w-L-R), py=(y,r)=>{const [a,b]=Y[r?1:0];return ht-B-(y-a)/(b-a)*(ht-T-B)};
  g.font='11px system-ui';g.strokeStyle='#333';g.fillStyle='#999';g.lineWidth=1;
  for(let i=0;i<=4;i++){const y=T+i*(ht-T-B)/4;g.beginPath();g.moveTo(L,y);g.lineTo(w-R,y);g.stroke();
    g.fillText(fmtAxis(Y[0][1]-i*(Y[0][1]-Y[0][0])/4,(Y[0][1]-Y[0][0])/4),2,y+4);
    if(right)g.fillText(fmtAxis(Y[1][1]-i*(Y[1][1]-Y[1][0])/4),w-R+4,y+4)}
  if(xy){g.fillText(fmtAxis(x0),L,ht-4);g.fillText(fmtAxis(x1),w-R-34,ht-4)}
  let lx=L;
  for(const s of series){
    g.strokeStyle=g.fillStyle=s.color;g.lineWidth=settings.line==1?1:settings.line==2?2:4;
    g.fillText(s.label,lx,12);lx+=g.measureText(s.label).width+10;
    g.save();g.beginPath();g.rect(L-4,T-4,w-L-R+8,ht-T-B+8);g.clip();g.beginPath();let pen=false;
    for(const [t,v] of s.pts){if(!Number.isFinite(v)){pen=false;continue}const X=px(t),Yy=py(v,s.right);if(dots||s.dots){g.fillRect(X-3,Yy-3,6,6)}else if(pen)g.lineTo(X,Yy);else g.moveTo(X,Yy);pen=true}
    g.stroke();g.restore();
  }
}

/* ---------- CSV, almacenamiento, exportación ---------- */
const pad=(n,l=2)=>String(n).padStart(l,'0');
const stamp=(d=new Date())=>`${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}_${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`;
const clock=ms=>{const d=new Date(ms);return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${pad(d.getMilliseconds(),3)}`};
function cell(v){
  if(typeof v==='number')return Number.isFinite(v)?String(+v.toFixed(7)):'';
  let s=String(v??'');
  if(/^[=+\-@\t\r]/.test(s)&&!/^-?\d+(\.\d+)?$/.test(s))s="'"+s; /* evita inyección de fórmulas */
  return /[",\n\r]/.test(s)?'"'+s.replace(/"/g,'""')+'"':s;
}
const toCSV=(head,rows)=>[head,...rows].map(r=>r.map(cell).join(',')).join('\r\n')+'\r\n';
let dbp;
function db(){return dbp||(dbp=new Promise((ok,ko)=>{const r=indexedDB.open('sensorlab',1);r.onupgradeneeded=()=>r.result.createObjectStore('files',{keyPath:'id',autoIncrement:true});r.onsuccess=()=>ok(r.result);r.onerror=()=>{dbp=null;ko(r.error)}}))}
async function tx(mode,op){const d=await db();return new Promise((ok,ko)=>{const t=d.transaction('files',mode),rq=op(t.objectStore('files'));t.oncomplete=()=>ok(rq.result);t.onerror=t.onabort=()=>ko(t.error)})}
const files={all:()=>tx('readonly',s=>s.getAll()),put:r=>tx('readwrite',s=>s.put(r)),del:id=>tx('readwrite',s=>s.delete(id))};
function download(name,text,type='text/csv'){
  const u=URL.createObjectURL(new Blob(['\ufeff'+text],{type:type+';charset=utf-8'}));
  const a=h('a',{href:u,download:name});document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),30000);
}
async function share(name,text){
  const file=new File(['\ufeff'+text],name,{type:'text/csv'});
  if(navigator.canShare?.({files:[file]})){try{await navigator.share({files:[file],title:name})}catch(e){if(e.name!=='AbortError'){download(name,text);toast('No se pudo compartir; se descargó el archivo.')}}}
  else{download(name,text);toast('Compartir no disponible; se descargó el archivo.')}
}
async function saveFile(name,csv,rows){
  const rec={name:`${name}_${stamp()}.csv`,csv,rows,created:Date.now()};
  try{await files.put(rec);navigator.storage?.persist?.();toast(`Guardado: ${rows} filas (📁)`)}
  catch(e){console.error(e);download(rec.name,csv);toast('Sin espacio local; se descargó el CSV.')}
}
function toast(msg){const t=h('div',{style:'position:fixed;left:12px;right:12px;bottom:100px;background:#000e;padding:12px;border-radius:10px;z-index:30;text-align:center',role:'status'},msg);(($('#dlg').open&&$('#dlg'))||document.body).append(t);setTimeout(()=>t.remove(),3500)}

/* ---------- Grabador (botón rojo) ---------- */
const MAX_ROWS=300000;
const recorder={
  cfg:null,active:false,rows:[],t0:0,w0:0,
  /* cfg: {name, head, snapshot?()->filas para captura instantánea} */
  arm(cfg){this.cfg=cfg;$('#rec').hidden=false;onLeave(()=>{this.stop();this.cfg=null;$('#rec').hidden=true})},
  time(t){return settings.time==='clock'?clock(this.w0+(t-this.t0)):+((t-this.t0)/1000).toFixed(4)},
  add(values,t=performance.now()){if(!this.active)return;this.rows.push([this.time(t),...values]);if(this.rows.length>=MAX_ROWS){toast('Límite de filas alcanzado');this.stop()}},
  toggle(){
    if(!this.cfg)return;
    if(this.cfg.snapshot){const rows=this.cfg.snapshot();if(rows?.length)saveFile(this.cfg.name,toCSV(this.cfg.head,rows),rows.length);else toast('Aún no hay datos.');return}
    if(this.active){this.stop();return}
    this.active=true;this.rows=[];this.t0=performance.now();this.w0=Date.now();
    this.head=[settings.time==='clock'?'hora':'tiempo_s',...this.cfg.head];
    $('#rec').classList.add('on');$('#rec').textContent='■';$('#recinfo').hidden=false;$('#recinfo').textContent='● 0 s';
    let ticks=0;this.timer=setInterval(()=>{$('#recinfo').textContent=`● ${((performance.now()-this.t0)/1000).toFixed(0)} s · ${this.rows.length} filas`;
      /* borrador cada 10 s (60 s si es muy grande) por si el navegador se cierra */
      if(++ticks%(this.rows.length>50000?240:40)===0&&this.rows.length)files.put({id:'draft',name:`${this.cfg.name}_${stamp()}.csv`,csv:toCSV(this.head,this.rows),rows:this.rows.length,created:Date.now()}).catch(()=>{})},250);
  },
  stop(){
    if(!this.active)return;this.active=false;clearInterval(this.timer);
    $('#rec').classList.remove('on');$('#rec').textContent='●';$('#recinfo').hidden=true;
    if(this.rows.length)saveFile(this.cfg.name,toCSV(this.head,this.rows),this.rows.length).then(()=>files.del('draft')).catch(()=>{});else toast('Grabación sin datos.');
    this.rows=[];
  }
};

/* ---------- Pantalla encendida ---------- */
let wake=null;
async function keepAwake(){
  try{if(settings.awake&&!wake&&document.visibilityState==='visible'){wake=await navigator.wakeLock?.request('screen');wake?.addEventListener('release',()=>wake=null)}else if(!settings.awake&&wake){await wake.release();wake=null}}catch{}
}
