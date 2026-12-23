'use strict';
const main=$('#main'), dlg=$('#dlg');
const add=(...e)=>{main.append(...e.flat().filter(Boolean));return e[0]};
const note=t=>h('p',{className:'note'},t);
const warn=t=>h('div',{className:'warn'},t);
const btn=(t,fn,cls='')=>h('button',{className:'btn '+cls,type:'button',onclick:fn},t);
const row=(...k)=>h('div',{className:'row'},...k);
const select=(opts,val,fn)=>{const s=h('select',{onchange:()=>fn(s.value)},opts.map(([v,t])=>h('option',{value:v},t)));s.value=val;return s};
const tiles=labels=>{const out=labels.map(()=>h('strong',null,'—'));return {el:h('div',{className:'vals'},labels.map((l,i)=>h('div',null,h('span',null,l),out[i]))),set:(i,v)=>out[i].textContent=v}};
const fail=e=>{if(e.name==='AbortError')return;console.warn(e);add(warn('No disponible: '+(e.name==='NotAllowedError'?'permiso denegado. Actívalo en el candado de la barra de direcciones.':e.message)))};

/* Sin eventos en 2.5 s: casi siempre es Brave o un permiso de sitio bloqueado. */
function watchdog(st){const t=setTimeout(()=>{if(!st.count)add(warn('No llegan datos del sensor. En Brave: Ajustes → Privacidad y seguridad → Configuración de sitios → Sensores de movimiento → permitir. Revisa también el permiso del sitio.'))},2500);onLeave(()=>clearTimeout(t))}

/* ---------- Vista genérica de sensor ---------- */
async function sensorView(id,extra){
  const s=SRC[id], buf=[], span=10000;
  const show=tiles(s.ch), body=h('div'), rate=note('');
  add(show.el,body,rate);
  const pick=()=>{if(!s.total||settings.layout!=='shared'||settings.axis==='all')return s.ch.map((_,i)=>i);return [s.ch.indexOf(settings.axis)]};
  let canvases=[];
  const view=id==='gps'?'tiles':settings.view; /* GPS mezcla unidades: solo cifras y trayectoria */
  if(view==='graph'){
    canvases=(settings.layout==='shared'?[pick()]:s.ch.map((_,i)=>[i])).map(ix=>[h('canvas',{className:'chart'}),ix]);
    body.append(...canvases.map(c=>c[0]));
  }else if(view==='vector'){canvases=[[h('canvas',{style:'aspect-ratio:1'}),null]];body.append(canvases[0][0])}
  else if(view==='digital')body.append(h('div',{className:'big'},'—'));
  recorder.arm({name:id,head:s.ch.map(c=>`${c}${s.unit?' ('+s.unit+')':''}`)});
  let last=null,max=1e-9;
  try{
    const st=await openSource(id,(v,t)=>{last=v;buf.push([t,v]);while(buf.length&&buf[0][0]<t-span)buf.shift();recorder.add(v,t);extra?.(v,t)});
    watchdog(st);
    frame(()=>{
      if(!last)return;
      last.forEach((v,i)=>show.set(i,fmt(v,id==='gps'?(i<2?5:1):3)));
      if(view==='graph')for(const [c,ix] of canvases)plot(c,ix.map(i=>({label:s.ch[i],color:COLORS[i],pts:buf.map(([t,v])=>[t,v[i]])})),{span});
      else if(view==='vector')max=vector(canvases[0][0],last,max,s.unit);
      else if(view==='digital')body.firstChild.textContent=`${fmt(last.at(-1),3)} ${s.unit}`;
    });
    every(1000,()=>rate.textContent=`Tasa real: ${st.hz.toFixed(1)} Hz`);
  }catch(e){fail(e)}
}
function vector(c,v,max,unit){
  const [g,w,ht]=fit(c),cx=w/2,cy=ht/2,R=Math.min(cx,cy)-24,[x=0,y=0,z]=v;
  max=Math.max(max,Math.hypot(x,y),Math.abs(z||0));
  g.strokeStyle='#444';for(const f of [.5,1]){g.beginPath();g.arc(cx,cy,R*f,0,7);g.stroke()}
  g.strokeStyle=g.fillStyle='#81d98a';g.lineWidth=4;const X=cx+x/max*R,Y=cy-y/max*R;g.beginPath();g.moveTo(cx,cy);g.lineTo(X,Y);g.stroke();g.beginPath();g.arc(X,Y,7,0,7);g.fill();
  if(z!=null){g.fillStyle='#4dabf7';g.fillRect(w-18,cy,10,-z/max*R);g.fillText('z',w-16,ht-6)}
  g.fillStyle='#999';g.fillText(`escala ${fmtAxis(max)} ${unit}`,8,14);
  return max;
}

/* ---------- Cinemática ---------- */
function clino(){
  const t=tiles(['Azimut °','Balanceo °','Cabeceo °']),c=h('canvas',{style:'aspect-ratio:2'});add(t.el,c);
  let o=[NaN,NaN,NaN],p=null;
  recorder.arm({name:'clinometro',head:['azimut_deg','balanceo_deg','cabeceo_deg']});
  openSource('orient',v=>o=v).catch(fail);
  openSource('tilt',(v,now)=>{p=v;recorder.add([o[0],v[1],v[0]],now)}).then(watchdog).catch(fail);
  frame(()=>{if(!p)return;t.set(0,fmt(o[0],1));t.set(1,fmt(p[1],1));t.set(2,fmt(p[0],1));
    const [g,w,ht]=fit(c);g.translate(w/2,ht/2);g.rotate(p[1]/DEG);g.strokeStyle='#81d98a';g.lineWidth=4;const dy=Math.max(-ht/2,Math.min(ht/2,p[0]/45*ht/2));g.beginPath();g.moveTo(-w,dy);g.lineTo(w,dy);g.stroke()});
}
function protractor(){
  const big=h('div',{className:'big'},'—'),sub=note(''),c=h('canvas',{style:'aspect-ratio:1;touch-action:none'});
  let mode='sensor',zero=0,raw=0,arms=[0,90],drag=0;
  const modeSel=select([['sensor','Sensor (teléfono vertical)'],['touch','Táctil (arrastra los brazos)']],mode,v=>mode=v);
  add(row(modeSel,btn('Poner a cero',()=>zero=zero?0:raw)),big,sub,c);
  recorder.arm({name:'transportador',head:['desde_vertical_deg','desde_horizontal_deg','entre_brazos_deg']});
  openSource('tilt',v=>raw=v[2]).then(watchdog).catch(fail);
  const move=e=>{if(mode!=='touch'||!e.buttons)return;const r=c.getBoundingClientRect(),a=Math.atan2(r.top+r.height/2-e.clientY,e.clientX-r.left-r.width/2)*DEG;arms[drag]=a};
  c.onpointerdown=e=>{const r=c.getBoundingClientRect(),a=Math.atan2(r.top+r.height/2-e.clientY,e.clientX-r.left-r.width/2)*DEG;const d=x=>Math.abs(((a-x+540)%360)-180);drag=d(arms[0])<d(arms[1])?0:1;c.setPointerCapture(e.pointerId);move(e)};
  c.onpointermove=move;
  let n=0;
  frame(()=>{
    const [g,w,ht]=fit(c),R=Math.min(w,ht)/2-10;g.translate(w/2,ht/2);g.strokeStyle='#555';g.fillStyle='#999';g.beginPath();g.arc(0,0,R,0,7);g.stroke();
    for(let a=0;a<360;a+=10){const r=a/DEG,l=a%30?6:12;g.beginPath();g.moveTo(R*Math.cos(r),R*Math.sin(r));g.lineTo((R-l)*Math.cos(r),(R-l)*Math.sin(r));g.stroke()}
    const rel=((raw-zero+540)%360)-180;
    const line=(deg,col)=>{g.strokeStyle=col;g.lineWidth=4;g.beginPath();g.moveTo(0,0);g.lineTo(R*Math.cos(deg/DEG),-R*Math.sin(deg/DEG));g.stroke()};
    let between=NaN;
    if(mode==='sensor'){line(90,'#666');line(90+rel,'#81d98a');big.textContent=fmt(rel,1)+'°';sub.textContent=`Desde vertical ${fmt(Math.abs(rel),1)}° · desde horizontal ${fmt(90-Math.abs(rel),1)}°`}
    else{line(arms[0],'#81d98a');line(arms[1],'#4dabf7');between=Math.abs(((arms[0]-arms[1]+540)%360)-180);big.textContent=fmt(between,1)+'°';sub.textContent='Ángulo entre brazos'}
    if(++n%6===0)recorder.add(mode==='sensor'?[rel,90-Math.abs(rel),'']:['','',between]);
  });
}
function motionviz(){
  const c=h('canvas',{style:'aspect-ratio:1'}),trail=[];add(c,note('El punto muestra la aceleración lineal (x, y). Estela de 2 s.'));
  recorder.arm({name:'visualizador',head:['ax','ay','az']});
  openSource('linacc',(v,t)=>{trail.push([t,v[0],v[1]]);while(trail[0][0]<t-2000)trail.shift();recorder.add(v.slice(0,3),t)}).then(watchdog).catch(fail);
  frame(()=>{const [g,w,ht]=fit(c);g.strokeStyle='#444';g.beginPath();g.moveTo(w/2,0);g.lineTo(w/2,ht);g.moveTo(0,ht/2);g.lineTo(w,ht/2);g.stroke();
    trail.forEach(([,x,y],i)=>{g.fillStyle=`rgba(129,217,138,${(i+1)/trail.length})`;g.beginPath();g.arc(w/2+x*w/20,ht/2-y*ht/20,i===trail.length-1?14:4,0,7);g.fill()})});
}
function video(){
  const v=h('video',{playsInline:true,muted:true}),c=h('canvas'),stage=h('div',{className:'stage'}),info=note('1) Elige un video. 2) Marca los dos extremos de la referencia. 3) Marca el objeto en cada cuadro.');
  const len=h('input',{type:'number',value:'1',min:'0.001',step:'any'}),fps=h('input',{type:'number',value:'30',min:'1',max:'960'});
  let url=null,ref=[],pts=[];
  const file=h('input',{type:'file',accept:'video/*',onchange:()=>{if(!file.files[0])return;if(url)URL.revokeObjectURL(url);url=URL.createObjectURL(file.files[0]);v.src=url;ref=[];pts=[]}});
  onLeave(()=>{v.removeAttribute('src');if(url)URL.revokeObjectURL(url)});
  const draw=()=>{if(!v.videoWidth)return;c.width=v.videoWidth;c.height=v.videoHeight;const g=c.getContext('2d'),r=Math.max(4,c.width/150);g.drawImage(v,0,0);g.fillStyle='#ffd43b';ref.forEach(p=>g.fillRect(p[0]-r,p[1]-r,2*r,2*r));g.fillStyle='#ff6b6b';pts.forEach(p=>{g.beginPath();g.arc(p.x,p.y,r,0,7);g.fill()});info.textContent=`t = ${v.currentTime.toFixed(3)} s · referencia ${ref.length}/2 · ${pts.length} puntos`};
  const step=n=>{v.currentTime=Math.min(v.duration||0,Math.max(0,v.currentTime+n/Math.max(1,+fps.value||30)))};
  v.onloadeddata=()=>{v.currentTime=.001};v.onseeked=draw;v.onerror=()=>toast('Formato de video no compatible.');
  c.onclick=e=>{if(!v.videoWidth)return;const r=c.getBoundingClientRect(),x=(e.clientX-r.left)*c.width/r.width,y=(e.clientY-r.top)*c.height/r.height;if(ref.length<2){ref.push([x,y]);draw()}else{pts=pts.filter(p=>Math.abs(p.t-v.currentTime)>1e-4);pts.push({t:v.currentTime,x,y});draw();step(1)}};
  v.hidden=true;stage.append(v,c);
  add(row(file),row('Referencia (m)',len,'FPS',fps),stage,row(btn('◀ Cuadro',()=>step(-1)),btn('Cuadro ▶',()=>step(1)),btn('Deshacer',()=>{pts.length?pts.pop():ref.pop();draw()})),info);
  recorder.arm({name:'video',head:['t_s','x_m','y_m','vx_ms','vy_ms'],snapshot:()=>{
    if(ref.length<2||!pts.length||!(+len.value>0))return null;
    const px=Math.hypot(ref[1][0]-ref[0][0],ref[1][1]-ref[0][1]);if(!px)return null;
    const k=+len.value/px,s=[...pts].sort((a,b)=>a.t-b.t),o=s[0];
    return s.map((p,i)=>{const q=s[i-1],dt=q?p.t-q.t:0;return [p.t-o.t,(p.x-o.x)*k,(o.y-p.y)*k,dt?(p.x-q.x)*k/dt:'',dt?(q.y-p.y)*k/dt:'']})}});
  add(note('El botón rojo guarda el CSV de los puntos marcados.'));
}

/* ---------- Acústica ---------- */
async function soundView(){
  add(note('Estimación: calibra el desplazamiento (⚙️) contra un sonómetro. No es un instrumento certificado.'));
  await sensorView('sound');
}
async function pitchView(){
  const big=h('div',{className:'big'},'—'),sub=note('Emite un sonido sostenido (50–2000 Hz).');add(big,sub);
  let at=0;
  await sensorView('pitch',v=>{const n=noteOf(v[0]);at=performance.now();big.textContent=`${n.name}  ${v[0].toFixed(1)} Hz`;sub.textContent=`${n.cents>0?'+':''}${n.cents} cents respecto a ${n.ref.toFixed(2)} Hz`});
}
function tonegen(){
  let osc=null,gain,freq=440,wave='sine',vol=.15,run=0;
  const num=h('input',{type:'number',value:'440',min:'20',max:'20000',step:'any'}),sl=h('input',{type:'range',min:'0',max:'1000',value:String(Math.round(Math.log(22)/Math.log(1000)*1000)),'aria-label':'Frecuencia'});
  const set=(f,from)=>{freq=Math.min(20000,Math.max(20,+f||440));if(from!==num)num.value=String(+freq.toFixed(2));if(from!==sl)sl.value=String(Math.log(freq/20)/Math.log(1000)*1000);if(osc)osc.frequency.setTargetAtTime(freq,actx.currentTime,.01)};
  sl.oninput=()=>set((20*1000**(sl.value/1000)).toFixed(1),sl);num.onchange=()=>set(num.value);
  const stop=()=>{run++;if(!osc)return;gain.gain.setTargetAtTime(0,actx.currentTime,.02);osc.stop(actx.currentTime+.15);osc=null;play.textContent='▶ Emitir';play.classList.remove('on')};
  const play=btn('▶ Emitir',async()=>{if(osc)return stop();const my=++run,ctx=await audioCtx();if(my!==run)return;osc=ctx.createOscillator();gain=ctx.createGain();osc.type=wave;osc.frequency.value=freq;gain.gain.value=0;gain.gain.setTargetAtTime(vol,ctx.currentTime,.02);osc.connect(gain).connect(ctx.destination);osc.start();play.textContent='■ Detener';play.classList.add('on')});
  onLeave(stop);
  const vs=h('input',{type:'range',min:'0',max:'1',step:'.01',value:'.15','aria-label':'Volumen',oninput:()=>{vol=+vs.value;if(osc)gain.gain.setTargetAtTime(vol,actx.currentTime,.02)}});
  add(warn('Empieza con volumen bajo; los tonos agudos pueden dañar el oído aunque se perciban débiles.'),row(num,'Hz',select([['sine','Senoidal'],['square','Cuadrada'],['triangle','Triangular'],['sawtooth','Sierra']],wave,v=>{wave=v;if(osc)osc.type=v})),sl,row([100,261.63,440,1000,5000].map(f=>btn(String(f),()=>set(f)))),h('p',null,'Volumen'),vs,row(play));
}
async function audioView(kind){
  const c=h('canvas',{style:'height:300px'}),info=h('div',{className:'big'},'—');let frozen=false;
  const fz=btn('Congelar',()=>{frozen=!frozen;fz.classList.toggle('on',frozen)});
  add(info,c,row(fz));
  let data=[];
  const head={scope:['tiempo_ms','amplitud'],spectrum:['frecuencia_Hz','nivel_dBFS'],spectrogram:['tiempo_s','pico_Hz','nivel_dBFS']}[kind];
  recorder.arm({name:{scope:'osciloscopio',spectrum:'espectro',spectrogram:'espectrograma'}[kind],head,snapshot:()=>data.slice()});
  try{
    const m=await openMic();if(!c.isConnected){m.close();return}onLeave(m.close);
    const sr=m.ctx.sampleRate,time=new Float32Array(m.an.fftSize),freq=new Float32Array(m.an.frequencyBinCount),t0=performance.now(),FMAX=Math.min(8000,sr/2),bins=Math.floor(FMAX/(sr/m.an.fftSize));
    const off=document.createElement('canvas');off.width=300;off.height=256;const og=off.getContext('2d');
    frame(()=>{
      if(frozen)return;
      if(kind==='scope'){
        m.an.getFloatTimeDomainData(time);let s=1;while(s<time.length/2&&!(time[s-1]<0&&time[s]>=0))s++;if(s>=time.length/2)s=0;
        const n=Math.min(1200,time.length-s),[g,w,ht]=fit(c);let peak=0;
        g.strokeStyle='#333';g.beginPath();g.moveTo(0,ht/2);g.lineTo(w,ht/2);g.stroke();g.strokeStyle='#81d98a';g.lineWidth=settings.line;g.beginPath();
        data=[];for(let i=0;i<n;i++){const y=time[s+i];peak=Math.max(peak,Math.abs(y));data.push([i/sr*1000,y]);g[i?'lineTo':'moveTo'](i/n*w,ht/2-y*ht/2)}g.stroke();
        g.fillStyle='#999';g.fillText(`${(n/sr*1000).toFixed(1)} ms`,w-52,ht-6);info.textContent=`Amplitud pico ${peak.toFixed(3)}`;return;
      }
      m.an.getFloatFrequencyData(freq);let pk=3;for(let i=4;i<bins;i++)if(freq[i]>freq[pk])pk=i;
      const f=pk*sr/m.an.fftSize,db=freq[pk];info.textContent=db>-90?`${f.toFixed(0)} Hz · ${db.toFixed(0)} dBFS`:'silencio';
      const [g,w,ht]=fit(c);
      if(kind==='spectrum'){
        data=[];g.fillStyle='#81d98a';for(let i=0;i<bins;i++){const y=Math.max(0,(freq[i]+110)/100);g.fillRect(i/bins*w,ht-14,Math.max(1,w/bins),-y*(ht-20));data.push([i*sr/m.an.fftSize,Number.isFinite(freq[i])?freq[i]:''])}
      }else{
        og.drawImage(off,-1,0);
        for(let y=0;y<256;y++){const v=Math.min(1,Math.max(0,(freq[Math.floor((255-y)/256*bins)]+110)/80));og.fillStyle=`hsl(${260-v*220} 90% ${v*60}%)`;og.fillRect(299,y,1,1)}
        g.drawImage(off,0,0,w,ht-14);data.push([(performance.now()-t0)/1000,f,Number.isFinite(db)?db:'']);if(data.length>MAX_ROWS)data.shift();
      }
      g.fillStyle='#999';g.font='11px system-ui';
      for(let k=0;k<=FMAX;k+=2000){if(kind==='spectrum')g.fillText(k/1000+'k',Math.min(w-18,k/FMAX*w),ht-2);else g.fillText(k/1000+' kHz',4,Math.max(10,(ht-14)*(1-k/FMAX)))}
    });
  }catch(e){fail(e)}
}

/* ---------- Luz ---------- */
function luminance(video,cv,rect){
  const g=cv.getContext('2d',{willReadFrequently:true});cv.width=32;cv.height=32;
  const [x,y,w,ht]=rect||[0,0,video.videoWidth,video.videoHeight];g.drawImage(video,x,y,w,ht,0,0,32,32);
  const d=g.getImageData(0,0,32,32).data;let R=0,G=0,B=0;for(let i=0;i<d.length;i+=4){R+=d[i];G+=d[i+1];B+=d[i+2]}
  const n=d.length/4;R/=n;G/=n;B/=n;return {R,G,B,Y:(.2126*R+.7152*G+.0722*B)/2.55};
}
async function lightView(){
  if('AmbientLightSensor' in window){await sensorView('light');return}
  const v=h('video'),big=h('div',{className:'big'},'—'),c=h('canvas',{className:'chart'}),buf=[],cv=document.createElement('canvas');
  add(warn('El navegador no expone el sensor de luz (en Chrome: chrome://flags/#enable-generic-sensor-extra-classes). Modo cámara: valor RELATIVO, no lux.'),big,c,v);
  recorder.arm({name:'luz_relativa',head:['luminancia_rel_pct']});
  try{await openCam(v,'user');every(1000/RATES[settings.rate][1],()=>{if(!v.videoWidth)return;const Y=luminance(v,cv).Y,t=performance.now();buf.push([t,Y]);while(buf[0][0]<t-10000)buf.shift();big.textContent=Y.toFixed(1)+' %';recorder.add([Y],t);plot(c,[{label:'luminancia relativa',color:COLORS[3],pts:buf}])})}catch(e){fail(e)}
}
async function colordet(){
  const v=h('video'),mark=h('div',{style:'position:absolute;width:40px;height:40px;border:2px solid #fff;box-shadow:0 0 0 1px #000;transform:translate(-50%,-50%);left:50%;top:50%;pointer-events:none'}),stage=h('div',{className:'stage'},v,mark),sw=h('div',{className:'card big'},'—'),sub=note('Toca la imagen para mover el recuadro.');
  let pos=[.5,.5],cur=null;const cv=document.createElement('canvas');
  stage.onclick=e=>{const r=v.getBoundingClientRect();pos=[(e.clientX-r.left)/r.width,(e.clientY-r.top)/r.height];const s=stage.getBoundingClientRect();mark.style.left=e.clientX-s.left+'px';mark.style.top=e.clientY-s.top+'px'};
  add(sw,stage,sub,row(btn('Copiar HEX',()=>cur&&navigator.clipboard?.writeText(cur).then(()=>toast('Copiado '+cur)).catch(()=>toast('No se pudo copiar.')))));
  recorder.arm({name:'color',head:['R','G','B','HEX']});
  try{await openCam(v);every(200,()=>{if(!v.videoWidth)return;const side=v.videoWidth*40/v.clientWidth,{R,G,B}=luminance(v,cv,[pos[0]*v.videoWidth-side/2,pos[1]*v.videoHeight-side/2,side,side]);
    cur='#'+[R,G,B].map(n=>pad(Math.round(n).toString(16))).join('').toUpperCase();sw.textContent=cur;sw.style.background=cur;sw.style.color=(R*.3+G*.6+B*.1)>140?'#000':'#fff';recorder.add([Math.round(R),Math.round(G),Math.round(B),cur])})}catch(e){fail(e)}
}
function colorgen(){
  const show=col=>{const d=h('div',{className:'full',style:'background:'+col},h('button',{className:'btn',style:'opacity:.6',onclick:()=>{d.remove();document.exitFullscreen?.().catch(()=>{})}},'Cerrar'));document.body.append(d);d.requestFullscreen?.().catch(()=>{});onLeave(()=>d.remove())};
  const custom=h('input',{type:'color',value:'#ff8800'});
  add(row([['R','#FF0000'],['G','#00FF00'],['B','#0000FF'],['Y','#FFFF00'],['C','#00FFFF'],['M','#FF00FF'],['Blanco','#FFFFFF']].map(([n,c])=>h('button',{className:'btn',style:`background:${c};color:#000;${n==='B'?'color:#fff':''}`,onclick:()=>show(c)},n))),row('Personalizado',custom,btn('Pantalla completa',()=>show(custom.value))),note('Sube el brillo del teléfono para mayor intensidad.'));
}
async function proximeter(){
  const v=h('video'),big=h('div',{className:'big'},'—'),sub=note('Deja la imagen despejada unos segundos; luego interrumpe la luz con el objeto.'),tb=h('table'),cv=document.createElement('canvas');
  let mode='timer',base=null,dark=false,hits=[],data=[],alive=true,th=35;
  const reset=()=>{hits=[];data=[];base=null;dark=false;big.textContent='—';tb.replaceChildren()};
  const sens=h('input',{type:'range',min:'10',max:'80',value:'35','aria-label':'Umbral',oninput:()=>th=+sens.value});
  add(row(select([['timer','Temporizador (entre interrupciones)'],['pend','Péndulo (periodo)']],mode,m=>{mode=m;reset()}),btn('Reiniciar',reset),btn('Cambiar cámara',()=>flip())),big,sub,h('p',{className:'note'},'Caída de luz necesaria (%)'),sens,v,tb);
  recorder.arm({name:'proximetro',head:['evento','t_s','intervalo_s'],snapshot:()=>data.slice()});
  let cam=null,facing='user';
  async function flip(){cam?.close();facing=facing==='user'?'environment':'user';base=null;try{cam=await openCam(v,facing)}catch(e){fail(e)}}
  onLeave(()=>alive=false);
  const tick=now=>{
    if(!alive)return;
    if(v.videoWidth&&v.readyState>1){
      const Y=luminance(v,cv).Y;if(base===null)base=Y;
      const isDark=Y<base*(1-th/100);
      if(!isDark&&!dark)base=base*.95+Y*.05;
      if(isDark&&!dark){
        hits.push(now);const need=mode==='pend'?2:1,i=hits.length-1;
        if(i>=need&&i%need===0){const dt=(now-hits[i-need])/1000;data.push([data.length+1,(now-hits[0])/1000,dt]);
          const mean=data.reduce((a,r)=>a+r[2],0)/data.length;big.textContent=dt.toFixed(3)+' s';sub.textContent=`Promedio ${mean.toFixed(3)} s · n=${data.length}`;
          tb.prepend(h('tr',null,h('td',null,'#'+data.length),h('td',null,dt.toFixed(3)+' s')))}
      }
      dark=isDark;
    }
    next();
  };
  const next=()=>v.requestVideoFrameCallback?v.requestVideoFrameCallback(tick):requestAnimationFrame(tick);
  try{cam=await openCam(v,facing);next()}catch(e){fail(e)}
}
function strobe(){
  const v=h('video');v.hidden=true;let cam=null,timer=null,f=4,run=0;
  const out=h('div',{className:'big'},'4 Hz'),sl=h('input',{type:'range',min:'1',max:'10',step:'.5',value:'4','aria-label':'Frecuencia',oninput:()=>{f=+sl.value;out.textContent=f+' Hz'}});
  const stop=()=>{run++;clearTimeout(timer);cam?.track.applyConstraints({advanced:[{torch:false}]}).catch(()=>{});cam?.close();cam=null;go.textContent='Encender';go.classList.remove('on')};
  const go=btn('Encender',async()=>{
    if(go.classList.contains('on'))return stop();
    if(!confirm('Las luces intermitentes pueden provocar crisis en personas con epilepsia fotosensible. ¿Confirmas que no hay nadie susceptible presente?'))return;
    go.classList.add('on');go.textContent='Apagar';const my=++run;
    try{const c=await openCam(v);if(my!==run)return c.close();cam=c;if(!c.track.getCapabilities?.().torch){stop();add(warn('Este navegador no permite controlar el flash.'));return}
      let on=false;const loop=async()=>{if(my!==run)return;on=!on;try{await c.track.applyConstraints({advanced:[{torch:on}]})}catch{return stop()}if(my===run)timer=setTimeout(loop,500/f)};loop();
      setTimeout(()=>{if(my===run)stop()},60000);
    }catch(e){stop();fail(e)}
  });
  onLeave(stop);
  add(warn('Beta. Riesgo para personas fotosensibles. Se apaga solo a los 60 s.'),out,sl,row(go),v);
}
function wifi(){
  const t=tiles(['Latencia ms','Bajada est. Mb/s','RTT est. ms','Red']),c=h('canvas',{className:'chart'}),buf=[];
  add(warn('Los navegadores no permiten leer la intensidad Wi-Fi (dBm). Aquí se mide la calidad de la conexión.'),t.el,c);
  recorder.arm({name:'red',head:['latencia_ms','bajada_est_Mbps','rtt_est_ms','tipo']});
  let busy=false;
  const ping=async()=>{if(busy||!c.isConnected)return;busy=true;const a=performance.now();let ms=NaN;
    try{const r=await fetch('ping.txt?n='+Date.now(),{cache:'no-store',signal:AbortSignal.timeout(4000)});if(r.ok){await r.text();ms=performance.now()-a}}catch{}
    busy=false;if(!c.isConnected)return;const n=navigator.connection||{},kind=navigator.onLine?(n.type||n.effectiveType||'en línea'):'sin conexión',now=performance.now();
    t.set(0,fmt(ms,0));t.set(1,n.downlink??'—');t.set(2,n.rtt??'—');t.set(3,kind);
    buf.push([now,ms]);while(buf[0][0]<now-60000)buf.shift();plot(c,[{label:'latencia ms',color:COLORS[2],pts:buf}],{span:60000});recorder.add([ms,n.downlink??'',n.rtt??'',kind],now)};
  ping();every(1500,ping);
}

/* ---------- Magnetismo ---------- */
function compass(){
  const big=h('div',{className:'big'},'—'),c=h('canvas',{style:'aspect-ratio:1'}),sub=note('Sostén el teléfono plano, lejos de metales.');add(big,c,sub);
  let az=NaN,tl=[0,0];
  recorder.arm({name:'brujula',head:['azimut_deg','cabeceo_deg','balanceo_deg']});
  openSource('orient',(v,t,st)=>{az=v[0];if(!st.absolute)sub.textContent='Atención: orientación relativa; el norte puede no ser real.';recorder.add(v,t)}).then(watchdog).catch(fail);
  openSource('tilt',v=>tl=v).catch(()=>{});
  const card=['N','NE','E','SE','S','SO','O','NO'];
  frame(()=>{const [g,w,ht]=fit(c),R=Math.min(w,ht)/2-12,a=Number.isFinite(az)?az:0;g.translate(w/2,ht/2);
    g.strokeStyle='#555';g.beginPath();g.arc(0,0,R,0,7);g.stroke();g.textAlign='center';g.textBaseline='middle';
    g.save();g.rotate(-a/DEG);for(let i=0;i<8;i++){g.fillStyle=i?'#ccc':'#ff6b6b';g.font=(i%2?13:20)+'px system-ui';g.fillText(card[i],0,-R+20);g.rotate(Math.PI/4)}g.restore();
    g.fillStyle='#ff6b6b';g.beginPath();g.moveTo(0,-R-10);g.lineTo(-8,-R+4);g.lineTo(8,-R+4);g.fill();
    g.beginPath();g.arc(0,0,34,0,7);g.stroke();const bx=Math.max(-60,Math.min(60,-tl[1]*3)),by=Math.max(-60,Math.min(60,tl[0]*3));
    g.fillStyle=Math.hypot(tl[0],tl[1])<2?'#81d98a':'#ffd43b';g.beginPath();g.arc(bx,-by,14,0,7);g.fill();
    big.textContent=Number.isFinite(az)?`${az.toFixed(0)}° ${card[Math.round(az/45)%8]}`:'—'});
}
async function magnaar(){
  const v=h('video'),c=h('canvas',{style:'position:absolute;inset:0;height:100%;background:none;margin:0'}),stage=h('div',{className:'stage'},v,c),info=h('div',{className:'big'},'—');v.style.margin='0';
  add(info,stage);let m=null;
  recorder.arm({name:'magna_ar',head:['x_uT','y_uT','z_uT','total_uT']});
  try{await openCam(v)}catch(e){fail(e)}
  try{const st=await openSource('mag',(x,t)=>{m=x;recorder.add(x,t)});watchdog(st)}catch(e){fail(e);return}
  frame(()=>{if(!m)return;const [g,w,ht]=fit(c),[x,y,z,tot]=m,cx=w/2,cy=ht/2,k=Math.min(w,ht)*.4/Math.max(60,tot);
    info.textContent=tot.toFixed(1)+' µT';const X=cx+x*k,Y=cy-y*k,a=Math.atan2(Y-cy,X-cx);g.strokeStyle=g.fillStyle=z>0?'#ffd43b':'#4dabf7';g.lineWidth=6;
    g.beginPath();g.moveTo(cx,cy);g.lineTo(X,Y);g.stroke();g.beginPath();g.moveTo(X+10*Math.cos(a),Y+10*Math.sin(a));g.lineTo(X+14*Math.cos(a+2.5),Y+14*Math.sin(a+2.5));g.lineTo(X+14*Math.cos(a-2.5),Y+14*Math.sin(a-2.5));g.fill();
    g.beginPath();g.arc(cx,cy,8+Math.abs(z)*k/3,0,7);g.lineWidth=2;g.stroke();g.fillText(z>0?'z sale de la pantalla':'z entra en la pantalla',8,16)});
}

/* ---------- Otros ---------- */
function manualLog(name,label,unit,extra=()=>[],extraHead=[]){
  const inp=h('input',{type:'number',step:'any',placeholder:unit}),c=h('canvas',{className:'chart'}),buf=[],data=[];
  const push=(val,src)=>{const t=Date.now();data.push([clock(t),val,src,...extra()]);buf.push([data.length,val]);plot(c,[{label:`${label} (${unit})`,color:COLORS[1],pts:buf,dots:true}],{xy:true})};
  add(row(inp,btn('Añadir lectura',()=>{if(inp.value===''||!Number.isFinite(+inp.value))return toast('Escribe un número.');push(+inp.value,'manual');inp.value=''})),c);
  recorder.arm({name,head:['hora',`${label}_${unit}`,'origen',...extraHead],snapshot:()=>data.slice()});
  return push;
}
function barometer(){
  const big=h('div',{className:'big'},'—'),sub=note('');
  add(warn('Tu A34 no tiene barómetro. La consulta usa un modelo meteorológico y envía tu ubicación (redondeada) a open-meteo.com.'),big,sub);
  let push;
  const ask=btn('Consultar presión de mi zona',()=>{ask.disabled=true;sub.textContent='Consultando…';
    const no=m=>{ask.disabled=false;sub.textContent=m};
    navigator.geolocation.getCurrentPosition(async p=>{try{
      const r=await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${p.coords.latitude.toFixed(2)}&longitude=${p.coords.longitude.toFixed(2)}&current=surface_pressure,pressure_msl`,{signal:AbortSignal.timeout(8000)});
      if(!r.ok)throw Error('HTTP '+r.status);const j=(await r.json()).current;if(!ask.isConnected)return;
      const hPa=j.surface_pressure,alt=44330*(1-(hPa/j.pressure_msl)**(1/5.255));big.textContent=hPa.toFixed(1)+' hPa';sub.textContent=`Nivel del mar ${j.pressure_msl.toFixed(1)} hPa · altitud implícita ≈ ${alt.toFixed(0)} m · Datos: Open-Meteo`;push(hPa,'modelo Open-Meteo');ask.disabled=false;
    }catch(e){no('Sin datos: '+e.message)}},()=>no('Ubicación no disponible.'),{timeout:10000})});
  add(row(ask));push=manualLog('barometro','presion','hPa');
}
function temperature(){
  const t=tiles(['Batería %','Cargando']);let level='',chg='';
  add(warn('La web no puede leer la temperatura de la batería. Registra a mano la que muestre otra fuente.'),t.el);
  navigator.getBattery?.().then(b=>{const u=()=>{level=Math.round(b.level*100);chg=b.charging?'sí':'no';t.set(0,level);t.set(1,chg)};u();onLeave(listen(b,'levelchange',u));onLeave(listen(b,'chargingchange',u))});
  manualLog('temperatura','temperatura','C',()=>[level,chg],['bateria_pct','cargando']);
}
function ruler(){
  const def=96/25.4*(160/96); /* punto de partida; requiere calibración */
  let ppmm=calib.ppmm||def,a=1,b=5,drag=null;
  const c=h('canvas',{style:'height:62vh;touch-action:none'}),out=h('div',{className:'big'},''),card=h('input',{type:'range',min:'150',max:'700',step:'1',value:String(Math.round(ppmm*85.6)),'aria-label':'Ancho de tarjeta'}),box=h('div',{style:'height:44px;background:#4dabf7;border-radius:8px;margin:8px 0;max-width:100%'}),panel=h('div',{hidden:true},note('Pon el lado largo de una tarjeta bancaria sobre la barra azul y ajusta hasta que coincidan.'),box,card);
  card.oninput=()=>{const w=Math.min(+card.value,main.clientWidth-28);box.style.width=w+'px';ppmm=w/85.6;calib.ppmm=ppmm;saveCalib()};
  add(out,row(btn('Calibrar con tarjeta',()=>{panel.hidden=!panel.hidden;box.style.width=ppmm*85.6+'px'})),panel,c);
  if(!calib.ppmm)add(warn('Sin calibrar: las medidas son aproximadas.'));
  recorder.arm({name:'regla',head:['distancia_cm'],snapshot:()=>[[Math.abs(b-a)]]});
  const y=e=>Math.max(0,(e.clientY-c.getBoundingClientRect().top-10)/ppmm/10);
  c.onpointerdown=e=>{const p=y(e);drag=Math.abs(p-a)<Math.abs(p-b)?'a':'b';c.setPointerCapture(e.pointerId)};
  c.onpointermove=e=>{if(!e.buttons||!drag)return;drag==='a'?a=y(e):b=y(e)};
  frame(()=>{const [g,w,ht]=fit(c);g.strokeStyle=g.fillStyle='#bbb';g.font='13px system-ui';
    for(let mm=0;10+mm*ppmm<ht;mm++){const Y=10+mm*ppmm,l=mm%10===0?34:mm%5===0?24:14;g.beginPath();g.moveTo(0,Y);g.lineTo(l,Y);g.stroke();if(mm%10===0)g.fillText(mm/10,40,Y+4)}
    for(const [p,col] of [[a,'#ff6b6b'],[b,'#81d98a']]){const Y=10+p*10*ppmm;g.fillStyle=col;g.fillRect(60,Y-1,w-60,2);g.beginPath();g.arc(w-30,Y,16,0,7);g.fill()}
    out.textContent=Math.abs(b-a).toFixed(2)+' cm'});
}
async function gpsView(){
  const path=h('canvas',{className:'chart'}),pts=[],dist=note('');
  add(note('El navegador no informa el número de satélites. Rumbo y velocidad aparecen al desplazarte.'),dist,path);
  let d=0,prev=null;
  await sensorView('gps',v=>{const [la,lo,,,,acc]=v;if(acc>50)return;
    if(prev){const R=6371000,dl=(la-prev[0])/DEG,dn=(lo-prev[1])/DEG,q=Math.sin(dl/2)**2+Math.cos(la/DEG)*Math.cos(prev[0]/DEG)*Math.sin(dn/2)**2,s=2*R*Math.asin(Math.sqrt(q));if(s<Math.max(3,acc/2))return;d+=s}
    prev=[la,lo];pts.push([lo,la]);dist.textContent=`Distancia aproximada: ${d.toFixed(0)} m`;plot(path,[{label:'trayectoria (lon, lat)',color:COLORS[2],pts,dots:true}],{xy:true})});
}

/* ---------- Combinación ---------- */
const COMBO=['gforce','linacc','gyro','orient','mag','light','sound','pitch','gps'];
function combined(name,ids){
  const latest={},status=h('div'),charts=h('div'),series={};
  add(status,charts);
  const head=ids.flatMap(id=>SRC[id].ch.map(c=>`${id}_${c}`));
  recorder.arm({name,head});
  for(const id of ids){
    const t=tiles(SRC[id].ch),c=h('canvas',{className:'chart',style:'height:150px'});series[id]=[];
    status.append(h('h3',null,SRC[id].name+(SRC[id].unit?` (${SRC[id].unit})`:'')),t.el,c);
    openSource(id,(v,now)=>{latest[id]=v;const b=series[id];b.push([now,v]);while(b[0][0]<now-10000)b.shift()}).catch(e=>{if(e.name!=='AbortError')status.append(warn(`${SRC[id].name}: ${e.message}`))});
    frame(()=>{const v=latest[id];if(!v)return;v.forEach((x,i)=>t.set(i,fmt(x,id==='gps'&&i<2?6:2)));plot(c,SRC[id].ch.map((n,i)=>({label:n,color:COLORS[i],pts:series[id].map(([tm,val])=>[tm,val[i]])})).filter((_,i)=>id!=='gps'||i===3))});
  }
  every(1000/RATES[settings.rate][1],()=>{if(!Object.keys(latest).length)return;recorder.add(ids.flatMap(id=>latest[id]||SRC[id].ch.map(()=>'')))});
}
function multi(){
  const chosen=new Set(store.get('multi',['gforce','gyro']));
  const box=h('div',{className:'card'},COMBO.map(id=>h('label',{className:'chk'},h('input',{type:'checkbox',checked:chosen.has(id),onchange:e=>{e.target.checked?chosen.add(id):chosen.delete(id);store.set('multi',[...chosen])}}),SRC[id].name)));
  add(box,row(btn('Iniciar sensores',()=>{if(!chosen.size)return toast('Elige al menos uno.');box.nextSibling.remove();box.remove();combined('multiregistro',[...chosen])},'on')));
}
function dual(){
  let [a,b]=store.get('dual',['gforce','gyro']);
  const opts=COMBO.filter(i=>i!=='gps').map(i=>[i,SRC[i].name]),area=h('div');
  let stops=[],gen=0;const A=[],B=[],c=h('canvas',{className:'chart',style:'height:320px'});
  add(row(select(opts,a,v=>{a=v;start()}),select(opts,b,v=>{b=v;start()})),c,area);
  const tot=id=>SRC[id].ch.length-1;
  async function start(){
    const my=++gen;stops.forEach(f=>f());stops=[];A.length=B.length=0;area.replaceChildren();store.set('dual',[a,b]);
    recorder.stop();recorder.cfg={name:'dual',head:[`${a} (${SRC[a].unit})`,`${b} (${SRC[b].unit})`]};
    const ia=a,ib=b;
    for(const [id,buf] of [[ia,A],[ib,B]]){try{const st=await openSource(id,(v,t)=>{buf.push([t,v[tot(id)]]);while(buf[0][0]<t-10000)buf.shift()});if(my!==gen){st.stop();return}stops.push(st.stop)}catch(e){if(my===gen)area.append(warn(`${SRC[id].name}: ${e.message}`))}}
  }
  recorder.arm({name:'dual',head:[]});start();onLeave(()=>gen++);
  frame(()=>plot(c,[{label:SRC[a].name+' →izq',color:COLORS[1],pts:A},{label:SRC[b].name+' →der',color:COLORS[2],pts:B,right:true}]));
  every(1000/RATES[settings.rate][1],()=>{if(A.length||B.length)recorder.add([A.at(-1)?.[1]??'',B.at(-1)?.[1]??''])});
}

/* ---------- Gráfico manual ---------- */
function plotter(){
  const ta=h('textarea',{placeholder:'x,y — un par por línea\n1,2.1\n2,3.9\n3,6.2',value:store.get('plot','')}),c=h('canvas',{className:'chart',style:'height:300px'}),out=note('');
  let pts=[],fitOn=true;
  const draw=()=>{store.set('plot',ta.value);let bad=0;
    pts=ta.value.split('\n').filter(l=>l.trim()).map(l=>{const p=l.trim().split(/[;\t]|,\s*|\s+/).filter(Boolean).map(Number);if(p.length!==2||!p.every(Number.isFinite)){bad++;return null}return p}).filter(Boolean).sort((a,b)=>a[0]-b[0]);
    const s=[{label:'datos',color:COLORS[2],pts,dots:true}];out.textContent=bad?`${bad} línea(s) ignoradas. Usa punto decimal.`:'';
    const n=pts.length;if(fitOn&&n>1){let sx=0,sy=0,sxx=0,sxy=0;for(const [x,y] of pts){sx+=x;sy+=y;sxx+=x*x;sxy+=x*y}const den=n*sxx-sx*sx;
      if(den){const m=(n*sxy-sx*sy)/den,q=(sy-m*sx)/n,my=sy/n;let r=0,t=0;for(const [x,y] of pts){r+=(y-m*x-q)**2;t+=(y-my)**2}
        s.push({label:'ajuste',color:COLORS[0],pts:[[pts[0][0],m*pts[0][0]+q],[pts[n-1][0],m*pts[n-1][0]+q]]});out.textContent+=` y = ${m.toPrecision(5)}·x ${q<0?'−':'+'} ${Math.abs(q).toPrecision(5)} · R² = ${t?(1-r/t).toFixed(4):'1'}`}}
    if(n)plot(c,s,{xy:true});else fit(c)};
  ta.oninput=draw;
  add(ta,row(h('label',{className:'chk'},h('input',{type:'checkbox',checked:true,onchange:e=>{fitOn=e.target.checked;draw()}}),'Ajuste lineal')),out,c);
  recorder.arm({name:'manual',head:['x','y'],snapshot:()=>pts});draw();
}

/* ---------- Juego ---------- */
function play(){
  const G=[
    {id:'level',n:'Nivel perfecto',d:'Mantén el teléfono plano (±1.5°) durante 3 s.',src:'tilt',hold:3,ok:v=>Math.hypot(v[0],v[1])<1.5},
    {id:'still',n:'Pulso de cirujano',d:'En la mano, sin moverlo, 8 s.',src:'linacc',hold:8,ok:v=>v[3]<.25},
    {id:'a440',n:'Canta un La',d:'Sostén 440 Hz (±25 cents) 2 s. También vale en otra octava.',src:'pitch',hold:2,ok:v=>{const c=((1200*Math.log2(v[0]/440))%1200+1200)%1200;return Math.min(c,1200-c)<25}},
    {id:'north',n:'Busca el norte',d:'Apunta a 0° (±5°) durante 2 s.',src:'orient',hold:2,ok:v=>v[0]<5||v[0]>355}];
  const scores=store.get('scores',{});
  const area=h('div');
  add(G.map(g=>h('button',{className:'item',onclick:()=>start(g)},h('span',{className:'ic'},'🎮'),h('b',null,g.n,h('br'),h('small',null,g.d+(scores[g.id]?` Mejor: ${scores[g.id]} s`:''))))),area);
  let gen=0,stopSrc=()=>{};
  async function start(g){
    const my=++gen;stopSrc();const big=h('div',{className:'big'},'0.0 s'),bar=h('progress',{max:g.hold,value:0,style:'width:100%'});area.replaceChildren(h('h3',null,g.n),note(g.d),big,bar);area.scrollIntoView();
    const t0=performance.now();let since=null,done=false,lastT=0;
    try{const st=await openSource(g.src,(v,t)=>{if(done||my!==gen)return;if(!g.ok(v)||t-lastT>700)since=null;lastT=t;if(g.ok(v)&&since===null)since=t;const held=since===null?0:(t-since)/1000;bar.value=held;big.textContent=held.toFixed(1)+' s';
      if(held>=g.hold){done=true;const total=+((t-t0)/1000).toFixed(1);if(!scores[g.id]||total<scores[g.id]){scores[g.id]=total;store.set('scores',scores)}big.textContent=`¡Logrado en ${total} s!`;navigator.vibrate?.(200);st.stop()}});
      if(my!==gen)return st.stop();stopSrc=st.stop}catch(e){fail(e)}
  }
  onLeave(()=>gen++);
}

/* ---------- Catálogo ---------- */
const T=(id,name,icon,run,sensor)=>({id,name,icon,run,sensor});
const CAT=[
 ['Cinemática',[T('gforce','Medidor de Fuerza-G','🧭',()=>sensorView('gforce'),'acelerómetro (con gravedad)'),T('linacc','Acelerómetro Lineal','➡️',()=>sensorView('linacc'),'acelerómetro fusionado'),T('gyro','Giroscopio','🔄',()=>sensorView('gyro'),'giroscopio'),T('clino','Clinómetro','📐',clino,'orientación + acelerómetro'),T('protractor','Transportador','📏',protractor,'acelerómetro / táctil'),T('motionviz','Visualizador de Movimiento','⚫',motionviz,'acelerómetro'),T('video','Análisis de Video','🎞️',video,'archivo de video')]],
 ['Acústica',[T('soundmeter','Medidor de Sonido','🔊',soundView,'micrófono'),T('pitchdet','Detector de Tono','🎵',pitchView,'micrófono'),T('tonegen','Generador de Tono','🔈',tonegen,'altavoz'),T('scope','Osciloscopio','〰️',()=>audioView('scope'),'micrófono'),T('spectrum','Analizador de Espectro','📊',()=>audioView('spectrum'),'micrófono'),T('spectrogram','Espectrograma','🌈',()=>audioView('spectrogram'),'micrófono')]],
 ['Luz',[T('light','Sensor de Luz','☀️',lightView,'sensor de luz o cámara'),T('colordet','Detector de Color','💧',colordet,'cámara trasera'),T('colorgen','Generador de Color','🎨',colorgen,'pantalla'),T('proximeter','Proxímetro','⏱️',proximeter,'cámara (fotopuerta)'),T('strobe','Estroboscopio (beta)','⚡',strobe,'flash'),T('wifi','WiFi / Red','📶',wifi,'API de red')]],
 ['Magnetismo',[T('compass','Brújula','🧭',compass,'orientación absoluta'),T('magnetometer','Magnetómetro','🧲',()=>sensorView('mag'),'magnetómetro'),T('magnaar','Magna-AR','🧊',magnaar,'magnetómetro + cámara')]],
 ['Otros',[T('barometer','Barómetro','🌡️',barometer,'modelo en línea / manual'),T('ruler','Regla','📏',ruler,'pantalla táctil'),T('gps','GPS','📍',gpsView,'GNSS'),T('temp','Temperatura del Sistema','🔋',temperature,'manual + batería')]],
 ['Combinación',[T('multi','Multi Registro','🔀',multi,'varios'),T('dual','Sensor Dual','➿',dual,'dos sensores'),T('coaster','Montaña Rusa','🎢',()=>combined('montana_rusa',['gforce','linacc','gyro','gps']),'G, aceleración, giro, GPS'),T('flight','Grabadora de avión','✈️',()=>combined('vuelo',['gps','gforce','gyro']),'GPS, G, giro')]],
 ['Plotting',[T('plotter','Gráfico de Datos Manuales','📈',plotter,'captura manual')]],
 ['Juego',[T('play','Play - Desafíos','🎮',play,'varios')]]
];
const TOOLS=Object.fromEntries(CAT.flatMap(c=>c[1]).map(t=>[t.id,t]));

/* ---------- Diálogos ---------- */
function openDlg(title,...kids){dlg.replaceChildren(row(h('h3',{style:'flex:1;margin:0'},title),btn('✕',()=>dlg.close())),...kids.flat().filter(Boolean));if(!dlg.open)dlg.showModal();dlg.scrollTop=0}
const ul=(a,tag='ul')=>h(tag,null,a.map(x=>h('li',null,x)));
function lessonText(t,i){const l=i.l;return `PLAN DE LECCIÓN — ${t.name}\nNivel: ${l.nivel}\nObjetivo: ${l.obj}\nMateriales: ${l.mat}\n\nProcedimiento:\n${l.pasos.map((p,n)=>`${n+1}. ${p}`).join('\n')}\n\nPreguntas de análisis:\n${l.preg.map(p=>'- '+p).join('\n')}\n\nEvaluación sugerida: datos en CSV (40%), análisis y respuestas (40%), discusión de errores (20%).\n`}
function showInfo(id){
  const t=TOOLS[id],i=INFO[id],l=i.l,link=(href,txt)=>h('li',null,h('a',{href,target:'_blank',rel:'noopener noreferrer'},txt));
  openDlg(t.name,
    h('p',null,h('b',null,'Fuente: '),t.sensor,h('br'),h('b',null,'Proveedor: '),'API web del navegador (el fabricante del chip no se expone).',h('br'),h('b',null,'Tasa elegida: '),`${RATES[settings.rate][0]} (hasta ${RATES[settings.rate][1]} Hz). La tasa real se muestra bajo la gráfica.`),
    h('h3',null,'Datos'),h('p',null,i.d),h('h3',null,'Principio físico'),h('p',null,i.p),
    h('h3',null,'Casos de uso en investigación y desarrollo'),ul(i.u),
    h('h3',null,'Plan de lección STEM'),h('p',null,`${l.nivel} · ${l.obj}`),h('p',null,h('b',null,'Materiales: '),l.mat),ul(l.pasos,'ol'),h('p',null,h('b',null,'Preguntas:')),ul(l.preg),
    row(btn('Descargar plan (.txt)',()=>download(`leccion_${id}.txt`,lessonText(t,i),'text/plain'))),
    h('h3',null,'Recursos'),h('ul',null,link('https://es.wikipedia.org/wiki/'+i.w,'Artículo de referencia (Wikipedia)'),link('https://developer.mozilla.org/es/docs/Web/API','APIs web (MDN)')));
}
function showSettings(){
  const opt=(label,key,opts)=>row(h('span',{style:'flex:1'},label),select(opts,String(settings[key]),v=>{settings[key]=key==='line'?+v:key==='awake'?v==='true':v;store.set('settings',settings);keepAwake();render();showSettings()}));
  const id=current==='magnetometer'||current==='magnaar'?'mag':current;
  const cal=[];
  const sample=(src,secs,done)=>{const got=[];let stop=()=>{};toast(`Calibrando ${secs} s…`);openSource(src,v=>got.push(v)).then(st=>{stop=st.stop;setTimeout(()=>{stop();if(got.length<3)return toast('Sin datos suficientes.');done(got);saveCalib();toast('Calibración guardada')},secs*1000)}).catch(e=>toast(e.message))};
  const mean=(a,i)=>a.reduce((s,v)=>s+v[i],0)/a.length;
  if(id==='linacc'||id==='gyro')cal.push(note('Deja el teléfono inmóvil.'),btn('Poner a cero',()=>{delete calib[id+'Off'];sample(id,2,g=>calib[id+'Off']=[0,1,2].map(i=>mean(g,i)))}));
  if(id==='mag')cal.push(note('Gira el teléfono en todas direcciones durante 10 s, lejos de metales (corrige el sesgo fijo).'),btn('Calibrar magnetómetro',()=>{delete calib.magOff;sample('mag',10,g=>calib.magOff=[0,1,2].map(i=>{const [lo,hi]=g.reduce(([l,u],v)=>[Math.min(l,v[i]),Math.max(u,v[i])],[1e9,-1e9]);return (lo+hi)/2}))}));
  if(id==='gforce')cal.push(note('Teléfono inmóvil: ajusta el total a 1 g.'),btn('Calibrar a 1 g',()=>{delete calib.gforce;sample('gforce',2,g=>calib.gforce=1/mean(g,3))}));
  const offset=(label,key,def)=>{const i=h('input',{type:'number',step:'any',value:String(calib[key]??def)});cal.push(row(h('span',{style:'flex:1'},label),i,btn('Guardar',()=>{const v=+i.value;if(!Number.isFinite(v))return toast('Valor no válido');calib[key]=v;saveCalib();toast('Guardado')})))};
  if(id==='soundmeter')offset('Desplazamiento dB','sound',100);
  if(id==='light')offset('Factor de lux','light',1);
  openDlg('Ajustes',
    opt('Visualización de datos','view',[['graph','Gráfica'],['digital','Digital'],['vector','Vectorial']]),
    opt('Gráficos multidimensionales','layout',[['shared','Uno compartido'],['multi','Individuales']]),
    opt('Eje mostrado','axis',[['all','Todos'],['total','Total'],['x','x'],['y','y'],['z','z']]),
    opt('Marca de tiempo CSV','time',[['elapsed','Transcurrido'],['clock','Hora del reloj']]),
    opt('Ancho de línea','line',[['1','Delgada'],['2','Media'],['3','Gruesa']]),
    opt('Tasa de recopilación','rate',Object.entries(RATES).map(([k,[n,f]])=>[k,`${n} (≤${f} Hz)`])),
    opt('Mantener pantalla encendida','awake',[['true','Sí'],['false','No']]),
    cal.length?[h('h3',null,'Calibrar'),...cal,row(btn('Borrar calibración',()=>{['linaccOff','gyroOff','magOff','gforce','sound','light'].forEach(k=>delete calib[k]);saveCalib();toast('Calibración borrada')}))]:note('Abre un sensor compatible para calibrarlo.'),
    note(`Versión ${VERSION}. Vista y eje aplican a las pantallas de un solo sensor.`));
}

/* ---------- Carpeta ---------- */
async function filesView(){
  let list;try{list=await files.all()}catch(e){return fail(e)}
  if(current!=='files')return;
  if(!list.length){add(note('Aún no hay datos guardados. Graba con el botón rojo.'));return}
  list.sort((a,b)=>b.created-a.created);
  add(list.map(f=>h('div',{className:'card'},h('div',{style:'overflow-wrap:anywhere'},f.name),note(`${f.rows} filas · ${(f.csv.length/1024).toFixed(1)} KB`),row(
    btn('Compartir',()=>share(f.name,f.csv)),btn('Descargar',()=>download(f.name,f.csv)),
    btn('Ver',()=>openDlg(f.name,h('pre',{style:'overflow:auto;font-size:12px'},f.csv.split('\r\n').slice(0,100).join('\n')))),
    btn('Renombrar',async()=>{const n=prompt('Nuevo nombre',f.name.replace(/\.csv$/,''))?.replace(/[\\/:*?"<>|]/g,'').trim();if(n){await files.put({...f,name:n+'.csv'});render()}}),
    btn('Borrar',async()=>{if(confirm('¿Borrar '+f.name+'?')){await files.del(f.id);render()}})))));
  add(note('Compartir abre el menú de Android (Gmail, Drive, Dropbox, etc.).'));
}

/* ---------- Navegación ---------- */
let current='';
function home(filter=''){
  const list=h('div'),norm=s=>s.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase();
  const draw=q=>list.replaceChildren(...CAT.flatMap(([cat,ts])=>{const m=ts.filter(t=>norm(t.name+' '+cat).includes(norm(q)));return m.length?[h('h2',null,cat),...m.map(t=>h('button',{className:'item',onclick:()=>location.hash=t.id},h('span',{className:'ic'},t.icon),h('b',null,t.name),h('span',null,'›')))]:[]}));
  const q=h('input',{type:'search',placeholder:'Buscar herramienta…',hidden:!filter,style:'width:100%',oninput:()=>draw(q.value),'aria-label':'Buscar'});
  add(q,list);draw(filter);
  return q;
}
let searchBox=null;
function render(){
  leave();main.replaceChildren();if(dlg.open)dlg.close();
  current=location.hash.slice(1);
  const t=Object.hasOwn(TOOLS,current)?TOOLS[current]:null;
  $('#title').textContent=t?t.name:current==='files'?'Datos guardados':'EAMR Sensor Lab';
  $('#back').hidden=!current;$('#bSearch').hidden=!!current;$('#bInfo').hidden=!t;
  window.scrollTo(0,0);
  if(t)Promise.resolve(t.run()).catch(fail);
  else if(current==='files')filesView();
  else searchBox=home();
}
$('#back').onclick=()=>location.hash='';
$('#bFiles').onclick=()=>location.hash='files';
$('#bInfo').onclick=()=>showInfo(current);
$('#bSet').onclick=showSettings;
$('#bSearch').onclick=()=>{searchBox.hidden=false;searchBox.focus()};
$('#rec').onclick=()=>recorder.toggle();
window.addEventListener('hashchange',render);
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')keepAwake();else recorder.stop()});
document.addEventListener('pointerdown',keepAwake,{once:true});
render();keepAwake();
if('serviceWorker' in navigator)navigator.serviceWorker.register('sw.js').catch(e=>console.warn(e));
