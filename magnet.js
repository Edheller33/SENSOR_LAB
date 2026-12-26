'use strict';
const hasMag=()=>'Magnetometer' in window;
const FLAG_HELP='Para usar el magnetómetro: abre chrome://flags/#enable-generic-sensor-extra-classes, elige Enabled y reinicia el navegador. En Brave permite además los sensores de movimiento. Samsung Internet puede no ofrecerlo.';
const fieldQuality=t=>t<25?['Campo débil para ser el terrestre: posible apantallamiento o calibración pendiente','#ffd43b']:t>65?['Campo mayor que el terrestre: imán, metal o corriente cerca','#ff6b6b']:['Dentro del rango terrestre (25–65 µT)','#81d98a'];
const calText=()=>calib.magCal?`Calibrado · residuo ${calib.magCal.rms.toFixed(2)} µT · cobertura ${calib.magCal.coverage}/8`:'Sin calibrar en la app';
function median(a){const s=[...a].sort((x,y)=>x-y);return s[s.length>>1]}
function smoother(mode){
  const win=[];let prev=null;
  return v=>{
    if(mode()==='median'){win.push(v);if(win.length>5)win.shift();return v.map((_,i)=>median(win.map(r=>r[i])))}
    if(mode()==='ema'){prev=prev?prev.map((p,i)=>p+.2*(v[i]-p)):v.slice();return prev.slice()}
    prev=null;win.length=0;return v;
  };
}

/* Calibración guiada: recoge muestras crudas, ajusta un elipsoide y valida la cobertura. */
function magCalibrate(){
  const info=h('p',null,'Gira el teléfono lentamente en TODAS las direcciones (dibuja ochos y voltéalo). Hazlo lejos de metales, imanes y computadoras.'),bar=h('progress',{max:30,value:0,style:'width:100%'}),zones=h('div',{className:'big'},'0/8 zonas');
  const pts=[];let stop=()=>{},timer=null,done=false,started=false;
  const finish=()=>{if(done)return;done=true;clearInterval(timer);stop();const r=DSP.magFit(pts);
    if(r.error){info.textContent=r.error+' Vuelve a intentarlo; se conserva la calibración anterior.';return}
    calib.magCal=r;delete calib.magOff;saveCalib();info.textContent=`Listo. Residuo ${r.rms.toFixed(2)} µT (${(r.rms/r.radius*100).toFixed(1)} %). Campo ajustado ${r.radius.toFixed(1)} µT. Si el residuo supera el 5 %, repite en otro sitio.`};
  openDlg('Calibrar magnetómetro',info,zones,bar,row(btn('Terminar ahora',finish),btn('Borrar calibración',()=>{delete calib.magCal;delete calib.magOff;saveCalib();toast('Calibración borrada')})));
  const close=()=>{done=true;clearInterval(timer);stop();dlg.removeEventListener('close',close)};
  dlg.addEventListener('close',close);onLeave(close);
  openSource('mag',v=>pts.push(v.slice(0,3)),{raw:true,hz:30}).then(st=>{
    stop=st.stop;if(done)return stop();
    let t=0;timer=setInterval(()=>{t+=.5;bar.value=t;if(pts.length>10){const mid=[0,1,2].map(i=>(Math.min(...pts.map(p=>p[i]))+Math.max(...pts.map(p=>p[i])))/2);zones.textContent=`${new Set(pts.map(p=>p.map((x,i)=>x>mid[i]?1:0).join(''))).size}/8 zonas`}if(t>=30)finish()},500);
  }).catch(e=>{info.textContent=e.message});
}

/* ---------- Magnetómetro ---------- */
async function magnetometerView(){
  const cfg=pref('magview',{filter:'median',thr:5});
  const big=h('div',{className:'big'},'—'),q=h('div',{className:'note',style:'text-align:center'}),t=tiles(['x µT','y µT','z µT','Δ respecto a cero','Horizontal µT','Inclinación °','Ruido σ µT','Mín µT','Máx µT']),c=h('canvas',{className:'chart'}),cal=note(calText()),rate=note('');
  let zero=null,cur=null,acc=null,buf=[],hist=[],osc=null,gain=null;
  const zeroBtn=btn('Fijar cero',()=>{zero=zero?null:cur&&cur.slice(0,3);zeroBtn.classList.toggle('on',!!zero);zeroBtn.textContent=zero?'Quitar cero':'Fijar cero'});
  const soundOff=()=>{if(osc){osc.stop();gain.disconnect();osc=null}det.classList.remove('on')};
  const det=btn('🔔 Detector audible',async()=>{if(osc)return soundOff();const ctx=await audioCtx();osc=ctx.createOscillator();gain=ctx.createGain();gain.gain.value=0;osc.connect(gain).connect(ctx.destination);osc.start();det.classList.add('on')});
  onLeave(soundOff);
  add(big,q,t.el,c,row(zeroBtn,det,btn('Calibrar',magCalibrate)),
    row(ctl('Filtro',sel(cfg,'filter',[['none','Sin filtro'],['median','Mediana'],['ema','Suavizado']],'magview')),ctl('Umbral detector',sel(cfg,'thr',[['2','2 µT'],['5','5 µT'],['15','15 µT'],['50','50 µT']],'magview'))),cal,rate,
    note('"Fijar cero" resta el campo de fondo vectorial: solo es válido si no giras el teléfono. Inclinación y horizontal requieren tener el teléfono quieto.'));
  every(1000,()=>cal.textContent=calText());
  recorder.arm({name:'magnetometro',head:['x_uT','y_uT','z_uT','total_uT','delta_uT','horizontal_uT','inclinacion_deg']});
  openSource('tilt',()=>{},{vector:v=>acc=acc?acc.map((p,i)=>p+.15*(v[i]-p)):v}).catch(()=>{});
  const f=smoother(()=>cfg.filter);
  try{
    const st=await openSource('mag',(raw,now)=>{
      const v=f(raw.slice(0,3)),tot=Math.hypot(...v),d=zero?Math.hypot(...v.map((x,i)=>x-zero[i])):NaN,hd=acc&&DSP.heading(v,acc);
      cur=[...v,tot];buf.push([now,...cur]);while(buf[0][0]<now-10000)buf.shift();hist.push([now,tot]);while(hist[0][0]<now-3000)hist.shift();
      recorder.add([...cur,d,hd?hd.h:'',hd?hd.incl:''],now);
      if(osc){const base=zero?d:Math.abs(tot-45),over=base-cfg.thr;gain.gain.setTargetAtTime(over>0?.12:0,actx.currentTime,.02);osc.frequency.setTargetAtTime(Math.min(2000,300+Math.max(0,over)*12),actx.currentTime,.03)}
      t.set(3,fmt(d,1));t.set(4,hd?fmt(hd.h,1):'—');t.set(5,hd?fmt(hd.incl,1):'—');
    });
    watchdog(st);
    frame(()=>{if(!cur)return;const [x,y,z,tot]=cur,s=DSP.stats(hist.map(r=>r[1])),[msg,col]=fieldQuality(tot);
      big.textContent=tot.toFixed(1)+' µT';q.textContent=msg;q.style.color=col;t.set(0,fmt(x,1));t.set(1,fmt(y,1));t.set(2,fmt(z,1));t.set(6,fmt(s.sd,2));t.set(7,fmt(s.min,1));t.set(8,fmt(s.max,1));
      plot(c,['x','y','z','total'].map((n,i)=>({label:n,color:COLORS[i],pts:buf.map(r=>[r[0],r[i+1]])})).filter((_,i)=>settings.axis==='all'||['x','y','z','total'][i]===settings.axis));
      rate.textContent=`Tasa real: ${st.hz.toFixed(1)} Hz`});
  }catch(e){fail(e);add(warn(FLAG_HELP))}
}

/* ---------- Brújula ---------- */
async function compass(){
  const cfg=pref('compass',{dec:0,target:null});
  const big=h('div',{className:'big'},'—'),c=h('canvas',{style:'aspect-ratio:1'}),sub=note(''),t=tiles(['Magnético °','Campo µT','Inclinación °','Estabilidad ±°']);
  const dec=h('input',{type:'number',step:'0.1',min:'-90',max:'90',value:String(cfg.dec),onchange:()=>{const v=+dec.value;cfg.dec=Number.isFinite(v)&&Math.abs(v)<=90?v:0;dec.value=cfg.dec;store.set('compass',cfg)}});
  const lock=btn('Fijar rumbo',()=>{cfg.target=cfg.target===null&&az!==null?Math.round(az):null;store.set('compass',cfg);paint()});
  const paint=()=>{lock.textContent=cfg.target===null?'Fijar rumbo':`Quitar rumbo ${cfg.target}°`;lock.classList.toggle('on',cfg.target!==null)};
  add(big,c,sub,t.el,row(lock,hasMag()&&btn('Calibrar',magCalibrate)),row(ctl('Declinación (este +)',dec)),
    h('p',{className:'note'},'Norte verdadero = magnético + declinación. ',h('a',{href:'https://www.ngdc.noaa.gov/geomag/calculators/magcalc.shtml',target:'_blank',rel:'noopener noreferrer'},'Calcula la de tu zona (NOAA)')));
  paint();
  let az=null,tl=[0,0],acc=null,sx=0,sy=0,init=false,hist=[],mag=NaN,incl=NaN,abs=true,source='';
  recorder.arm({name:'brujula',head:['azimut_magnetico_deg','azimut_verdadero_deg','campo_uT','inclinacion_deg','fuente']});
  /* promedio circular: evita el salto entre 359° y 0° */
  const push=(a,now)=>{const r=a/DEG,k=init?.18:1;init=true;sx+=k*(Math.cos(r)-sx);sy+=k*(Math.sin(r)-sy);az=(Math.atan2(sy,sx)*DEG+360)%360;hist.push([now,a]);while(hist[0][0]<now-2000)hist.shift();recorder.add([az,(az+cfg.dec+360)%360,mag,incl,source],now)};
  openSource('tilt',v=>tl=v,{vector:v=>acc=acc?acc.map((p,i)=>p+.15*(v[i]-p)):v}).catch(()=>{});
  let own=false;
  if(hasMag())try{const f=smoother(()=>'median');const st=await openSource('mag',(v,now)=>{const m=f(v.slice(0,3));mag=Math.hypot(...m);const hd=acc&&DSP.heading(m,acc);if(!hd)return;incl=hd.incl;source='magnetometro+acelerometro';push(hd.az,now)},{hz:30});watchdog(st);own=true}catch(e){if(e.name==='AbortError')throw e;console.warn(e)}
  if(!own)try{const st=await openSource('orient',(v,now,s)=>{abs=s.absolute;source=abs?'orientacion_absoluta':'orientacion_relativa';push(v[0],now)});watchdog(st)}catch(e){fail(e)}
  const card=['N','NE','E','SE','S','SO','O','NO'];
  frame(()=>{
    const tru=az===null?0:(az+cfg.dec+360)%360;
    const [g,w,ht]=fit(c),R=Math.min(w,ht)/2-14;g.translate(w/2,ht/2);g.textAlign='center';g.textBaseline='middle';
    g.strokeStyle='#555';g.beginPath();g.arc(0,0,R,0,7);g.stroke();
    g.save();g.rotate(-tru/DEG);for(let d=0;d<360;d+=5){const l=d%30?5:11;g.strokeStyle=d%30?'#555':'#999';g.beginPath();g.moveTo(0,-R);g.lineTo(0,-R+l);g.stroke();if(d%45===0){g.fillStyle=d?'#ddd':'#ff6b6b';g.font=(d%90?13:20)+'px system-ui';g.fillText(card[d/45],0,-R+26)}else if(d%30===0){g.fillStyle='#888';g.font='10px system-ui';g.fillText(d,0,-R+22)}g.rotate(5/DEG)}g.restore();
    if(cfg.target!==null){const a=(cfg.target-tru)/DEG;g.fillStyle='#4dabf7';g.beginPath();g.arc((R-46)*Math.sin(a),-(R-46)*Math.cos(a),7,0,7);g.fill()}
    g.fillStyle='#ff6b6b';g.beginPath();g.moveTo(0,-R-12);g.lineTo(-9,-R+4);g.lineTo(9,-R+4);g.fill();
    g.strokeStyle='#666';g.beginPath();g.arc(0,0,34,0,7);g.stroke();const bx=Math.max(-24,Math.min(24,-tl[1]*3)),by=Math.max(-24,Math.min(24,tl[0]*3));
    g.fillStyle=Math.hypot(tl[0],tl[1])<2?'#81d98a':'#ffd43b';g.beginPath();g.arc(bx,-by,11,0,7);g.fill();
    if(az===null)return;
    big.textContent=`${Math.round(tru)%360}° ${card[Math.round(tru/45)%8]}`;
    const dev=hist.map(r=>((r[1]-az+540)%360)-180),s=DSP.stats(dev);t.set(0,fmt(az,1));t.set(1,fmt(mag,1));t.set(2,fmt(incl,1));t.set(3,fmt(s.sd,1));
    const diff=cfg.target===null?'':` · desvío ${(((cfg.target-tru+540)%360)-180).toFixed(0)}°`;
    sub.textContent=(own?calText():abs?'Orientación del sistema (sin magnetómetro directo)':'Atención: orientación relativa; el norte puede no ser real')+(cfg.dec?' · norte verdadero':' · norte magnético')+diff+(Number.isFinite(mag)&&(mag<25||mag>65)?' · ⚠ interferencia':'')+(Math.hypot(tl[0],tl[1])>35?' · nivela el teléfono':'');
  });
}

/* ---------- Magna-AR ---------- */
async function magnaar(){
  const v=h('video'),c=h('canvas',{style:'position:absolute;inset:0;height:100%;background:none;margin:0'}),stage=h('div',{className:'stage'},v,c),info=h('div',{className:'big'},'—');v.style.margin='0';
  let m=null,zero=null,trail=[];
  const zeroBtn=btn('Restar fondo',()=>{zero=zero?null:m&&m.slice(0,3);trail=[];zeroBtn.classList.toggle('on',!!zero)});
  add(info,stage,row(zeroBtn,btn('Calibrar',magCalibrate)),note('Restar fondo vale mientras no gires el teléfono. Flecha: componentes x, y. Círculo: componente z.'));
  recorder.arm({name:'magna_ar',head:['x_uT','y_uT','z_uT','total_uT']});
  try{await openCam(v)}catch(e){fail(e)}
  const f=smoother(()=>'ema');
  try{const st=await openSource('mag',(x,t)=>{const s=f(x.slice(0,3));m=[...s,Math.hypot(...s)];recorder.add(m,t)});watchdog(st)}catch(e){fail(e);add(warn(FLAG_HELP));return}
  frame(()=>{if(!m)return;const [g,w,ht]=fit(c),[x,y,z]=zero?m.slice(0,3).map((a,i)=>a-zero[i]):m,tot=Math.hypot(x,y,z),cx=w/2,cy=ht/2,k=Math.min(w,ht)*.4/Math.max(zero?10:60,tot);
    info.textContent=(zero?'Δ ':'')+tot.toFixed(1)+' µT';const X=cx+x*k,Y=cy-y*k,a=Math.atan2(Y-cy,X-cx),hue=Math.max(0,200-tot*2);
    trail.push([X,Y]);if(trail.length>25)trail.shift();g.fillStyle=`hsl(${hue} 90% 60% / .35)`;trail.forEach(p=>g.fillRect(p[0]-2,p[1]-2,4,4));
    g.strokeStyle=g.fillStyle=`hsl(${hue} 90% 60%)`;g.lineWidth=7;g.beginPath();g.moveTo(cx,cy);g.lineTo(X,Y);g.stroke();g.beginPath();g.moveTo(X+10*Math.cos(a),Y+10*Math.sin(a));g.lineTo(X+16*Math.cos(a+2.5),Y+16*Math.sin(a+2.5));g.lineTo(X+16*Math.cos(a-2.5),Y+16*Math.sin(a-2.5));g.fill();
    g.beginPath();g.arc(cx,cy,8+Math.min(80,Math.abs(z)*k/3),0,7);g.lineWidth=2;g.stroke();g.fillText(z>0?'z sale de la pantalla':'z entra en la pantalla',8,16)});
}
