'use strict';
/* ---------- Utilidades de acústica ---------- */
/* Analizador propio por herramienta; el micrófono se libera al salir. */
async function micTap(size){
  const token=viewToken,m=await openMic();
  if(token!==viewToken){m.close();throw new DOMException('Vista cerrada','AbortError')}
  const an=m.ctx.createAnalyser();an.fftSize=size;an.smoothingTimeConstant=0;m.src.connect(an);
  onLeave(()=>{try{m.src.disconnect(an)}catch{}m.close()});
  const tr=m.stream.getAudioTracks()[0];
  if(tr)onLeave(listen(tr,'ended',()=>toast('El micrófono se desconectó. Vuelve a abrir la herramienta.')));
  let buf=new Float32Array(size);
  return {sr:m.ctx.sampleRate,read(){an.getFloatTimeDomainData(buf);return buf},resize(n){an.fftSize=n;buf=new Float32Array(n)}};
}
const pref=(k,d)=>Object.assign(d,store.get(k,{}));
const ctl=(label,el)=>h('label',{className:'ctl'},h('span',null,label),el);
const sel=(obj,key,opts,save,after)=>select(opts,String(obj[key]),v=>{obj[key]=typeof obj[key]==='number'?+v:v;store.set(save,obj);after?.()});
function savePNG(canvas,name){canvas.toBlob(b=>{if(!b)return toast('No se pudo crear la imagen.');const u=URL.createObjectURL(b),a=h('a',{href:u,download:`${name}_${stamp()}.png`});document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),30000)})}
function freezer(){const s={on:false};s.el=btn('⏸ Congelar',()=>{s.on=!s.on;s.el.classList.toggle('on',s.on);s.el.textContent=s.on?'▶ Reanudar':'⏸ Congelar'});return s}
const hzTxt=f=>f>=1000?(f/1000).toFixed(f>=10000?1:2)+' kHz':f.toFixed(1)+' Hz';
const ampDb=a=>20*Math.log10(a+1e-10);

/* ---------- Medidor de sonido ---------- */
async function soundView(){
  const cfg=pref('meter',{w:'A',tau:.125});
  const big=h('div',{className:'big'},'—'),gauge=h('progress',{max:100,value:0,style:'width:100%'}),t=tiles(['Leq','Máx','Mín','Pico']),clip=warn('Saturación del micrófono: la lectura es inferior al valor real.'),c=h('canvas',{className:'chart'});
  clip.hidden=true;
  let energy=0,dur=0,hi=-Infinity,lo=Infinity,pk=-Infinity,ema=null,last=0,shown=NaN,buf=[];
  const reset=()=>{energy=dur=0;hi=pk=-Infinity;lo=Infinity;buf=[];ema=null};
  const off=()=>calib.sound??100;
  const ref=h('input',{type:'number',step:'any',placeholder:'dB de referencia'});
  add(big,gauge,t.el,clip,row(ctl('Ponderación',sel(cfg,'w',[['A','A (oído)'],['C','C (graves)'],['Z','Z (plana)']],'meter',reset)),ctl('Respuesta',sel(cfg,'tau',[['0.125','Rápida'],['1','Lenta']],'meter')),btn('Reiniciar',reset)),c,
    h('h3',null,'Calibrar contra un sonómetro'),row(ref,btn('Ajustar',()=>{const v=parseFloat(ref.value);if(!Number.isFinite(v)||!Number.isFinite(shown))return toast('Escribe la lectura de referencia con sonido presente.');calib.sound=off()+v-shown;saveCalib();reset();toast('Calibrado')})),
    note('Sin calibrar, el valor es relativo. Usa un sonido estable para calibrar. Las ponderaciones siguen las curvas IEC 61672, pero el teléfono no es un sonómetro certificado.'));
  recorder.arm({name:'sonometro',head:['nivel_dB','Leq_dB','pico_dBFS','ponderacion']});
  try{
    const m=await micTap(4096),dt=4096/m.sr;
    every(Math.round(dt*1000),()=>{
      const x=m.read(),now=performance.now();let p=0;for(const s of x)p=Math.max(p,Math.abs(s));
      const raw=DSP.level(x,m.sr,cfg.w)+3.01+off(),e=10**(raw/10),a=1-Math.exp(-dt/cfg.tau);
      ema=ema===null?e:ema+a*(e-ema);energy+=e*dt;dur+=dt;shown=10*Math.log10(ema);
      const leq=10*Math.log10(energy/dur);if(dur>.5){hi=Math.max(hi,shown);lo=Math.min(lo,shown)}pk=Math.max(pk,ampDb(p));clip.hidden=p<.99;
      buf.push([now,shown,leq]);while(buf[0][0]<now-30000)buf.shift();
      recorder.add([shown,leq,ampDb(p),cfg.w],now);
      if(now-last<100)return;last=now;
      big.textContent=`${Math.max(0,shown).toFixed(1)} dB${cfg.w}`;gauge.value=Math.max(0,Math.min(100,shown-20));
      t.set(0,fmt(leq,1));t.set(1,fmt(hi,1));t.set(2,fmt(lo,1));t.set(3,fmt(pk,1)+' dBFS');
      plot(c,[{label:'nivel',color:COLORS[1],pts:buf.map(v=>[v[0],v[1]])},{label:'Leq',color:COLORS[3],pts:buf.map(v=>[v[0],v[2]])}],{span:30000});
    });
  }catch(e){fail(e)}
}

/* ---------- Detector de tono / afinador ---------- */
async function pitchView(){
  const cfg=pref('tuner',{a4:440});
  const big=h('div',{className:'big',style:'font-size:56px'},'—'),sub=note('Emite un sonido sostenido (30–4000 Hz).'),g=h('canvas',{style:'height:110px'}),c=h('canvas',{className:'chart',style:'height:170px'});
  const a4=h('input',{type:'number',min:'415',max:'466',step:'1',value:String(cfg.a4),onchange:()=>{const v=+a4.value;if(v>=415&&v<=466){cfg.a4=v;store.set('tuner',cfg)}else a4.value=cfg.a4}});
  add(big,sub,g,c,row(ctl('La4 (Hz)',a4)));
  recorder.arm({name:'tono',head:['frecuencia_Hz','nota','cents']});
  try{
    const m=await micTap(8192);let recent=[],hist=[],lastAt=0;
    every(70,()=>{
      const now=performance.now(),f=detectPitch(m.read().subarray(0,4096),m.sr,4000,30);
      let cents=null;
      if(f){if(recent.length&&Math.abs(Math.log2(f/recent.at(-1)))>.08)recent=[];recent.push(f);if(recent.length>5)recent.shift();
        const med=[...recent].sort((a,b)=>a-b)[recent.length>>1],n=noteOf(med,cfg.a4);cents=n.cents;lastAt=now;
        big.textContent=n.name;sub.textContent=`${med.toFixed(2)} Hz · ${n.cents>0?'+':''}${n.cents} cents · objetivo ${n.ref.toFixed(2)} Hz`;
        hist.push([now,med]);recorder.add([med,n.name,n.cents],now)}
      else if(now-lastAt>800){recent=[];big.textContent='—'}
      while(hist.length&&hist[0][0]<now-10000)hist.shift();
      const [x,w,ht]=fit(g),cx=w/2,cy=ht-10,R=Math.min(w/2-10,ht-24);x.strokeStyle='#555';x.lineWidth=2;x.textAlign='center';x.fillStyle='#999';
      for(let v=-50;v<=50;v+=10){const a=v/50*1.1-Math.PI/2;x.beginPath();x.moveTo(cx+R*Math.cos(a),cy+R*Math.sin(a));x.lineTo(cx+(R-(v?8:16))*Math.cos(a),cy+(R-(v?8:16))*Math.sin(a));x.stroke()}
      x.fillText('−50',cx-R*.95,cy);x.fillText('+50',cx+R*.95,cy);
      if(cents!==null||now-lastAt<800){const v=cents??noteOf(recent.at(-1),cfg.a4).cents,a=v/50*1.1-Math.PI/2;x.strokeStyle=Math.abs(v)<=5?'#81d98a':'#ffd43b';x.lineWidth=4;x.beginPath();x.moveTo(cx,cy);x.lineTo(cx+(R-4)*Math.cos(a),cy+(R-4)*Math.sin(a));x.stroke()}
      plot(c,[{label:'frecuencia Hz',color:COLORS[1],pts:hist,dots:true}]);
    });
  }catch(e){fail(e)}
}

/* ---------- Generador de tono ---------- */
function tonegen(){
  const cfg={mode:'tone',wave:'sine',f:440,f2:444,from:100,to:8000,secs:10,vol:.15};
  let nodes=[],gain=null,run=0,timer=null;
  const num=(key,min,max)=>{const i=h('input',{type:'number',min:String(min),max:String(max),step:'any',value:String(cfg[key]),onchange:()=>{cfg[key]=Math.min(max,Math.max(min,+i.value||cfg[key]));i.value=cfg[key];if(key==='f')sl.value=pos(cfg.f);if(gain)start()}});return i};
  const pos=f=>String(Math.round(Math.log(f/20)/Math.log(1000)*1000));
  const fIn=num('f',20,20000),now=h('div',{className:'big'},'440 Hz');
  const sl=h('input',{type:'range',min:'0',max:'1000',value:pos(440),'aria-label':'Frecuencia',oninput:()=>{cfg.f=+(20*1000**(sl.value/1000)).toFixed(1);fIn.value=cfg.f;now.textContent=cfg.f+' Hz';if(nodes[0]&&cfg.mode!=='sweep'&&cfg.mode!=='noise')nodes[0].frequency.setTargetAtTime(cfg.f,actx.currentTime,.01)}});
  const stop=()=>{run++;clearInterval(timer);if(gain){const g=gain,t=actx.currentTime;g.gain.cancelScheduledValues(t);g.gain.setTargetAtTime(0,t,.02);nodes.forEach(n=>{try{n.stop(t+.15)}catch{}});setTimeout(()=>g.disconnect(),300)}nodes=[];gain=null;play.textContent='▶ Emitir';play.classList.remove('on')};
  async function start(){
    stop();const my=run,ctx=await audioCtx();if(my!==run)return;
    gain=ctx.createGain();gain.gain.value=0;gain.gain.setTargetAtTime(cfg.mode==='dual'?cfg.vol/2:cfg.vol,ctx.currentTime,.02);gain.connect(ctx.destination);
    const osc=f=>{const o=ctx.createOscillator();o.type=cfg.wave;o.frequency.value=f;o.connect(gain);o.start();nodes.push(o);return o};
    if(cfg.mode==='noise'||cfg.mode==='pink'){
      const b=ctx.createBuffer(1,ctx.sampleRate*4,ctx.sampleRate),d=b.getChannelData(0);let b0=0,b1=0,b2=0;
      for(let i=0;i<d.length;i++){const w=Math.random()*2-1;if(cfg.mode==='noise')d[i]=w*.6;else{b0=.99765*b0+w*.099046;b1=.963*b1+w*.2965164;b2=.57*b2+w*1.0526913;d[i]=(b0+b1+b2+w*.1848)*.15}}
      const s=ctx.createBufferSource();s.buffer=b;s.loop=true;s.connect(gain);s.start();nodes.push(s);now.textContent=cfg.mode==='noise'?'Ruido blanco':'Ruido rosa';
    }else if(cfg.mode==='sweep'){
      const o=osc(cfg.from),t0=ctx.currentTime;o.frequency.setValueAtTime(cfg.from,t0);o.frequency.exponentialRampToValueAtTime(cfg.to,t0+cfg.secs);
      timer=setInterval(()=>{const k=(ctx.currentTime-t0)/cfg.secs;if(k>=1)return stop();now.textContent=hzTxt(cfg.from*(cfg.to/cfg.from)**k)},100);
    }else{osc(cfg.f);if(cfg.mode==='dual'){osc(cfg.f2);now.textContent=`${cfg.f} + ${cfg.f2} Hz · batido ${Math.abs(cfg.f-cfg.f2).toFixed(1)} Hz`}else now.textContent=cfg.f+' Hz'}
    play.textContent='■ Detener';play.classList.add('on');
  }
  const play=btn('▶ Emitir',()=>gain?stop():start());onLeave(stop);
  const groups={tone:row(ctl('Frecuencia Hz',fIn)),dual:row(ctl('Segundo tono Hz',num('f2',20,20000))),sweep:row(ctl('Desde Hz',num('from',20,20000)),ctl('Hasta Hz',num('to',20,20000)),ctl('Duración s',num('secs',1,120)))};
  const vis=()=>{groups.tone.hidden=cfg.mode!=='tone'&&cfg.mode!=='dual';groups.dual.hidden=cfg.mode!=='dual';groups.sweep.hidden=cfg.mode!=='sweep'};
  const pick=(key,opts)=>select(opts,cfg[key],v=>{cfg[key]=v;vis();if(gain)start()});
  add(warn('Empieza con volumen bajo; los tonos agudos pueden dañar el oído aunque se perciban débiles.'),now,
    row(ctl('Modo',pick('mode',[['tone','Tono'],['dual','Dos tonos'],['sweep','Barrido'],['noise','Ruido blanco'],['pink','Ruido rosa']])),ctl('Onda',pick('wave',[['sine','Senoidal'],['square','Cuadrada'],['triangle','Triangular'],['sawtooth','Sierra']]))),
    groups.tone,groups.dual,sl,groups.sweep,row([100,261.63,440,1000,5000].map(f=>btn(String(f),()=>{cfg.f=f;fIn.value=f;sl.value=pos(f);now.textContent=f+' Hz';if(gain)start()}))),
    h('p',null,'Volumen'),h('input',{type:'range',min:'0',max:'1',step:'.01',value:'.15','aria-label':'Volumen',oninput:e=>{cfg.vol=+e.target.value;if(gain)gain.gain.setTargetAtTime(cfg.mode==='dual'?cfg.vol/2:cfg.vol,actx.currentTime,.02)}}),row(play));
  vis();
}

/* ---------- Osciloscopio ---------- */
async function scopeView(){
  const cfg=pref('scope',{ms:20,gain:1,level:0});
  const t=tiles(['Frecuencia','Vpp rel.','RMS dBFS']),c=h('canvas',{style:'height:300px'}),fz=freezer();let data=[];
  const lvl=h('input',{type:'range',min:'-0.5',max:'0.5',step:'0.01',value:String(cfg.level),'aria-label':'Nivel de disparo',oninput:()=>{cfg.level=+lvl.value;store.set('scope',cfg)}});
  add(t.el,c,row(ctl('Ventana',sel(cfg,'ms',[2,5,10,20,50,100].map(v=>[String(v),v+' ms']),'scope')),ctl('Ganancia',sel(cfg,'gain',[1,2,5,10,20,50].map(v=>[String(v),'×'+v]),'scope')),fz.el,btn('PNG',()=>savePNG(c,'osciloscopio'))),h('p',{className:'note'},'Nivel de disparo (línea amarilla)'),lvl);
  recorder.arm({name:'osciloscopio',head:['tiempo_ms','amplitud'],snapshot:()=>data.slice()});
  try{
    const m=await micTap(16384);
    frame(()=>{
      const [g,w,ht]=fit(c);
      if(!fz.on){
        const x=m.read(),n=Math.min(x.length-1,Math.round(cfg.ms/1000*m.sr));let s=x.length-n;
        for(let i=x.length-n;i>0;i--)if(x[i-1]<cfg.level&&x[i]>=cfg.level){s=i;break}
        data=Array.from({length:n},(_,i)=>[i/m.sr*1000,x[s+i]]);
        let lo=1,hi=-1,e=0;for(const v of x){lo=Math.min(lo,v);hi=Math.max(hi,v);e+=v*v}
        const f=detectPitch(x.subarray(x.length-4096),m.sr,4000,30);
        t.set(0,f?hzTxt(f):'—');t.set(1,(hi-lo).toFixed(3));t.set(2,ampDb(Math.sqrt(e/x.length)).toFixed(1));
      }
      g.strokeStyle='#2c2c2c';g.lineWidth=1;g.beginPath();for(let i=1;i<10;i++){g.moveTo(i*w/10,0);g.lineTo(i*w/10,ht)}for(let i=1;i<8;i++){g.moveTo(0,i*ht/8);g.lineTo(w,i*ht/8)}g.stroke();
      const Y=v=>ht/2-Math.max(-1,Math.min(1,v*cfg.gain))*ht/2;
      g.strokeStyle='#ffd43b55';g.beginPath();g.moveTo(0,Y(cfg.level));g.lineTo(w,Y(cfg.level));g.stroke();
      g.strokeStyle='#81d98a';g.lineWidth=settings.line;g.beginPath();data.forEach(([,v],i)=>g[i?'lineTo':'moveTo'](i/(data.length-1)*w,Y(v)));g.stroke();
      g.fillStyle='#999';g.fillText(`${cfg.ms/10} ms/div`,w-70,ht-6);
    });
  }catch(e){fail(e)}
}

/* ---------- Analizador de espectro ---------- */
const FFT_SIZES=[2048,4096,8192,16384,32768].map(n=>[String(n),String(n)]);
const WINDOWS=[['hann','Hann'],['hamming','Hamming'],['blackman','Blackman-Harris'],['flattop','Flat top (amplitud)'],['rect','Rectangular']];
async function spectrumView(){
  const cfg=pref('spec',{n:8192,win:'hann',view:'line',scale:'log',w:'Z',avg:.6,floor:-110,max:0});
  if(!cfg.max)cfg.max=20000;
  const big=h('div',{className:'big'},'—'),c=h('canvas',{style:'height:340px;touch-action:none'}),read=note('Toca la gráfica para leer una frecuencia.'),tb=h('table'),fz=freezer();
  let hold=false,peakHold=null,ref=null,sm=null,cursor=null,freqs=[],tm=null,tap=null,lastTb=0,thdTxt='';
  const holdBtn=btn('Retener picos',()=>{hold=!hold;peakHold=null;holdBtn.classList.toggle('on',hold)});
  const refBtn=btn('Fijar referencia',()=>{ref=ref?null:sm&&Float64Array.from(sm);refBtn.classList.toggle('on',!!ref);refBtn.textContent=ref?'Quitar referencia':'Fijar referencia'});
  const clear=()=>{sm=peakHold=ref=null;refBtn.classList.remove('on');refBtn.textContent='Fijar referencia'};
  add(big,c,read,row(fz.el,holdBtn,refBtn,btn('PNG',()=>savePNG(c,'espectro'))),
    row(ctl('Vista',sel(cfg,'view',[['line','Línea'],['third','1/3 oct.'],['octave','Octavas']],'spec')),ctl('Escala',sel(cfg,'scale',[['log','Log'],['lin','Lineal']],'spec')),ctl('Hasta',sel(cfg,'max',[['2000','2 kHz'],['5000','5 kHz'],['8000','8 kHz'],['20000','20 kHz']],'spec'))),
    row(ctl('Tamaño FFT',sel(cfg,'n',FFT_SIZES,'spec',()=>{tap?.resize(cfg.n);clear()})),ctl('Ventana',sel(cfg,'win',WINDOWS,'spec',clear)),ctl('Ponderación',sel(cfg,'w',[['Z','Z'],['A','A'],['C','C']],'spec',clear))),
    row(ctl('Promedio',sel(cfg,'avg',[['0','Sin'],['0.6','Medio'],['0.85','Alto'],['0.96','Muy alto']],'spec')),ctl('Piso dB',sel(cfg,'floor',[['-90','−90'],['-110','−110'],['-130','−130']],'spec'))),
    h('h3',null,'Picos principales'),tb);
  recorder.arm({name:'espectro',head:['frecuencia_Hz','nivel_dBFS'],snapshot:()=>freqs.slice()});
  const fmin=()=>cfg.scale==='log'?20:0;
  const X=(f,w)=>cfg.scale==='log'?Math.log(f/20)/Math.log(cfg.max/20)*w:f/cfg.max*w;
  const F=(x,w)=>cfg.scale==='log'?20*(cfg.max/20)**(x/w):x/w*cfg.max;
  const touch=e=>{const r=c.getBoundingClientRect();cursor=Math.max(0,Math.min(1,(e.clientX-r.left)/r.width))};
  c.onpointerdown=touch;c.onpointermove=e=>{if(e.buttons)touch(e)};
  try{
    tap=await micTap(cfg.n);
    frame(now=>{
      const sr=tap.sr,df=sr/cfg.n;
      if(!fz.on&&(!tm||now-tm>33)){
        tm=now;const p=DSP.power(tap.read(),cfg.win);for(let i=1;i<p.length;i++)p[i]*=DSP.weight(cfg.w,i*df);
        if(!sm||sm.length!==p.length)sm=Float64Array.from(p);else for(let i=0;i<p.length;i++)sm[i]=cfg.avg*sm[i]+(1-cfg.avg)*p[i];
        if(hold){if(!peakHold||peakHold.length!==p.length)peakHold=Float64Array.from(sm);else for(let i=0;i<p.length;i++)peakHold[i]=Math.max(peakHold[i],sm[i])}
      }
      if(!sm)return;
      const [g,w,ht]=fit(c),H=ht-16,lo=cfg.floor,Y=d=>H-Math.max(0,Math.min(1,d/-lo+1))*H;
      g.font='11px system-ui';g.lineWidth=1;g.strokeStyle='#2c2c2c';g.fillStyle='#888';
      for(let d=0;d>lo;d-=20){g.beginPath();g.moveTo(0,Y(d));g.lineTo(w,Y(d));g.stroke();g.fillText(d+' dB',2,Y(d)+11)}
      const ticks=cfg.scale==='log'?[50,100,200,500,1000,2000,5000,10000]:[1,2,3,4].map(k=>k*cfg.max/5);
      for(const f of ticks)if(f<cfg.max){const x=X(f,w);g.beginPath();g.moveTo(x,0);g.lineTo(x,H);g.stroke();g.fillText(f>=1000?f/1000+'k':f,x-8,ht-3)}
      /* máximo por columna de pantalla: no se pierden picos al comprimir */
      const curve=(a,color,fill,width)=>{g.beginPath();for(let x=0;x<=w;x+=1){const i0=Math.max(1,Math.floor(F(x,w)/df)),i1=Math.min(a.length-1,Math.max(i0,Math.ceil(F(x+1,w)/df)-1));let v=0;for(let i=i0;i<=i1;i++)v=Math.max(v,a[i]);const y=Y(DSP.db(v));x?g.lineTo(x,y):g.moveTo(x,y)}g.strokeStyle=color;g.lineWidth=width;g.stroke();if(fill){g.lineTo(w,H);g.lineTo(0,H);g.fillStyle=fill;g.fill()}};
      if(cfg.view==='line'){
        const gr=g.createLinearGradient(0,0,0,H);gr.addColorStop(0,'#81d98acc');gr.addColorStop(1,'#4dabf722');
        curve(sm,'#81d98a',gr,settings.line);
        if(ref)curve(ref,'#4dabf7',null,1);if(peakHold)curve(peakHold,'#ff6b6b',null,1);
      }else{
        const step=cfg.view==='third'?1/3:1;
        for(let k=-6/step;k<=4.4/step;k++){const fc=1000*2**(k*step),a=fc*2**(-step/2),b=fc*2**(step/2);if(b<fmin()+1||a>cfg.max)continue;
          const sum=s=>{let v=0;for(let i=Math.max(1,Math.ceil(a/df));i<s.length&&i*df<b;i++)v+=s[i];return v/DSP.window(cfg.win,cfg.n).s2*DSP.window(cfg.win,cfg.n).s**2/cfg.n};
          const x0=Math.max(0,X(Math.max(a,1),w)),x1=Math.min(w,X(b,w)),v=sum(sm);if(x1<=x0)continue;
          g.fillStyle=`hsl(${140-Math.max(0,DSP.db(v)-lo)*1.2} 65% 55%)`;if(v)g.fillRect(x0+1,Y(DSP.db(v)),Math.max(1,x1-x0-2),H-Y(DSP.db(v)));
          if(peakHold){g.fillStyle='#ff6b6b';g.fillRect(x0+1,Y(DSP.db(sum(peakHold))),Math.max(1,x1-x0-2),2)}
          if(ref){g.fillStyle='#4dabf7';g.fillRect(x0+1,Y(DSP.db(sum(ref))),Math.max(1,x1-x0-2),2)}}
      }
      if(cursor!==null){const f=Math.max(df,F(cursor*w,w)),i=Math.min(sm.length-1,Math.round(f/df));g.strokeStyle='#ffd43b';g.lineWidth=1;g.beginPath();g.moveTo(cursor*w,0);g.lineTo(cursor*w,H);g.stroke();
        read.textContent=`Cursor: ${hzTxt(i*df)} · ${DSP.db(sm[i]).toFixed(1)} dB${ref?` · diferencia ${(DSP.db(sm[i])-DSP.db(ref[i])).toFixed(1)} dB`:''}`}
      if(now-lastTb>300){lastTb=now;
        const pk=DSP.peaks(sm,sr,cfg.n,5,cfg.floor+25),f0=pk[0];
        thdTxt=f0&&f0.f>40&&f0.f<cfg.max/3&&f0.db>-60?` · THD ≈ ${DSP.thd(sm,sr,cfg.n,f0.f).toFixed(1)} %`:'';
        big.textContent=f0?`${hzTxt(f0.f)} · ${f0.db.toFixed(0)} dB`:'silencio';
        tb.replaceChildren(h('tr',null,['Frecuencia','Nivel dBFS','Nota'].map(x=>h('th',null,x))),...pk.map(p=>{const n=noteOf(p.f);return h('tr',null,h('td',null,hzTxt(p.f)),h('td',null,p.db.toFixed(1)),h('td',null,`${n.name} ${n.cents>0?'+':''}${n.cents}`))}),h('tr',null,h('td',{colSpan:3},`Resolución ${df.toFixed(2)} Hz${thdTxt}`)));
        freqs=Array.from(sm,(v,i)=>[+(i*df).toFixed(3),+DSP.db(v).toFixed(2)]).filter(r=>r[0]<=cfg.max);
      }
    });
  }catch(e){fail(e)}
}

/* ---------- Espectrograma ---------- */
const MAPS={inferno:['#000004','#320a5e','#781c6d','#bc3754','#ed6925','#fbb61a','#fcffa4'],viridis:['#440154','#414487','#2a788e','#22a884','#7ad151','#fde725'],hielo:['#000000','#06245c','#1763b5','#3fb6e0','#c9f4ff','#ffffff'],gris:['#000000','#ffffff']};
function lut(name){const c=document.createElement('canvas');c.width=256;c.height=1;const g=c.getContext('2d'),gr=g.createLinearGradient(0,0,256,0),s=MAPS[name]||MAPS.inferno;s.forEach((col,i)=>gr.addColorStop(i/(s.length-1),col));g.fillStyle=gr;g.fillRect(0,0,256,1);return g.getImageData(0,0,256,1).data}
async function spectrogramView(){
  const cfg=pref('sgram',{n:4096,scale:'log',max:8000,map:'inferno',floor:-100,top:-20,speed:50,view:'2d'});
  const W=600,H=384,big=h('div',{className:'big'},'—'),c=h('canvas',{style:'height:380px;touch-action:none'}),read=note('Congela y toca la imagen para leer tiempo y frecuencia.'),fz=freezer();
  const off=document.createElement('canvas');off.width=W;off.height=H;const og=off.getContext('2d');
  let cols=[],colors=lut(cfg.map),cursor=null,tap=null,dirty=true,added=0;
  const F=y=>cfg.scale==='log'?40*(cfg.max/40)**y:y*cfg.max; /* y: 0 abajo, 1 arriba */
  function column(col,x){
    const img=og.createImageData(1,H),df=col.sr/(col.db.length*2),n=col.db.length;
    for(let py=0;py<H;py++){const a=F((H-1-py)/H)/df,b=F((H-py)/H)/df;let v;
      if(b-a<1){const m=(a+b)/2,i=Math.min(n-2,Math.floor(m));v=col.db[i]+(col.db[i+1]-col.db[i])*(m-i)}
      else{v=-200;for(let i=Math.floor(a);i<Math.min(n,Math.ceil(b));i++)v=Math.max(v,col.db[i])}
      const k=Math.round(Math.max(0,Math.min(1,(v-cfg.floor)/(cfg.top-cfg.floor)))*255)*4,o=py*4;img.data[o]=colors[k];img.data[o+1]=colors[k+1];img.data[o+2]=colors[k+2];img.data[o+3]=255}
    og.putImageData(img,x,0);
  }
  function redraw(){og.fillStyle='#000';og.fillRect(0,0,W,H);colors=lut(cfg.map);cols.forEach((col,i)=>column(col,W-cols.length+i))}
  const changed=()=>{redraw();dirty=true},restart=()=>{cols=[];tap?.resize(cfg.n);changed()};
  add(big,c,read,row(fz.el,btn('Limpiar',()=>{cols=[];changed()}),btn('PNG',()=>savePNG(c,'espectrograma')),btn('CSV matriz',()=>{
      if(!cols.length)return toast('Aún no hay datos.');
      const step=Math.max(1,Math.ceil(Math.min(cfg.max/(cols[0].sr/cfg.n),cols[0].db.length)/512)),df=cols[0].sr/cfg.n,bins=[];
      for(let i=1;i<cols[0].db.length&&i*df<=cfg.max;i+=step)bins.push(i);
      saveFile('espectrograma_matriz',toCSV(['tiempo_s',...bins.map(i=>(i*df).toFixed(1)+' Hz')],cols.map(k=>[k.t,...bins.map(i=>{let v=-200;for(let j=i;j<i+step&&j<k.db.length;j++)v=Math.max(v,k.db[j]);return +v.toFixed(1)})])),cols.length)})),
    row(ctl('Vista',sel(cfg,'view',[['2d','Plano'],['3d','Cascada 3D']],'sgram',changed)),ctl('Colores',sel(cfg,'map',Object.keys(MAPS).map(k=>[k,k]),'sgram',changed)),ctl('Escala',sel(cfg,'scale',[['log','Log'],['lin','Lineal']],'sgram',changed))),
    row(ctl('Hasta',sel(cfg,'max',[['2000','2 kHz'],['5000','5 kHz'],['8000','8 kHz'],['20000','20 kHz']],'sgram',changed)),ctl('Tamaño FFT',sel(cfg,'n',FFT_SIZES.slice(0,4),'sgram',restart)),ctl('Velocidad',sel(cfg,'speed',[['100','Lenta'],['50','Media'],['25','Rápida']],'sgram',()=>{cols=[];changed();setSpeed()}))),
    row(ctl('Piso dB',sel(cfg,'floor',[['-120','−120'],['-100','−100'],['-80','−80']],'sgram',changed)),ctl('Techo dB',sel(cfg,'top',[['-40','−40'],['-20','−20'],['0','0']],'sgram',changed))),
    note('FFT grande: más detalle en frecuencia. FFT pequeña: más detalle en el tiempo.'));
  recorder.arm({name:'espectrograma',head:['tiempo_s','pico_Hz','nivel_dBFS'],snapshot:()=>cols.map(k=>[k.t,k.f,k.peak])});
  const touch=e=>{const r=c.getBoundingClientRect();cursor=[(e.clientX-r.left)/r.width,(e.clientY-r.top)/r.height];dirty=true};
  c.onpointerdown=touch;c.onpointermove=e=>{if(e.buttons)touch(e)};
  redraw();
  let timer=null,t0=0;onLeave(()=>clearInterval(timer));
  function setSpeed(){clearInterval(timer);if(!tap)return;timer=setInterval(()=>{
    if(fz.on)return;const p=DSP.power(tap.read(),'hann'),db=Float32Array.from(p,DSP.db),df=tap.sr/cfg.n;
    let pk=3;for(let i=4;i<db.length&&i*df<=cfg.max;i++)if(db[i]>db[pk])pk=i;
    cols.push({t:+((performance.now()-t0)/1000).toFixed(3),db,sr:tap.sr,f:+(pk*df).toFixed(1),peak:+db[pk].toFixed(1)});if(cols.length>W)cols.shift();
    added++;og.drawImage(off,-1,0);column(cols.at(-1),W-1);dirty=true;
  },cfg.speed)}
  try{
    tap=await micTap(cfg.n);t0=performance.now();setSpeed();
    let lastText=0;
    frame(now=>{
      const last=cols.at(-1);
      if(last&&now-lastText>200){lastText=now;big.textContent=last.peak>cfg.floor+20?`Pico ${hzTxt(last.f)}`:'silencio'}
      if(!dirty)return;dirty=false;
      const [g,w,ht]=fit(c),L=38,pw=w-L,ph=ht-18;g.font='11px system-ui';
      if(cfg.view==='3d'){
        for(let i=39;i>=0;i--){const col=cols[cols.length-1-i*4];if(!col)continue;const d=i/40,x0=d*w*.22,ww=w*.76,base=ph-d*ph*.62,df=col.sr/(col.db.length*2);
          g.beginPath();g.moveTo(x0,base);for(let x=0;x<=ww;x+=2){const b=Math.min(col.db.length-1,Math.round(F(x/ww)/df)),b2=Math.min(col.db.length-1,Math.round(F((x+2)/ww)/df));let v=col.db[b];for(let j=b;j<b2;j++)v=Math.max(v,col.db[j]);const k=Math.max(0,Math.min(1,(v-cfg.floor)/(cfg.top-cfg.floor)));g.lineTo(x0+x,base-k*ph*.36)}
          g.lineTo(x0+ww,base);g.fillStyle='#111';g.fill();const k=Math.round((1-d*.7)*200+40)*4;g.strokeStyle=`rgb(${colors[k]},${colors[k+1]},${colors[k+2]})`;g.lineWidth=1.5;g.stroke()}
        g.fillStyle='#999';g.fillText(`${cfg.scale==='log'?'40 Hz':'0'} → ${cfg.max/1000} kHz`,6,ht-4);return;
      }
      g.imageSmoothingEnabled=true;g.drawImage(off,L,0,pw,ph);
      g.fillStyle='#aaa';g.strokeStyle='#fff3';
      const ticks=cfg.scale==='log'?[100,200,500,1000,2000,5000,10000,20000]:[0,1,2,3,4,5].map(k=>k*cfg.max/5);
      for(const f of ticks){const y=cfg.scale==='log'?Math.log(f/40)/Math.log(cfg.max/40):f/cfg.max;if(y<0||y>1.001)continue;const Y=ph*(1-y);g.fillText(f>=1000?f/1000+'k':f,2,Math.max(10,Math.min(ph,Y+4)));g.beginPath();g.moveTo(L-4,Y);g.lineTo(L,Y);g.stroke()}
      const span=cols.length>1?(cols.at(-1).t-cols[0].t)/(cols.length-1)*W:W*cfg.speed/1000;
      for(let k=0;k<=4;k++)g.fillText(`−${(span*(1-k/4)).toFixed(0)}s`,L+Math.min(pw-24,k*pw/4),ht-4);
      if(cursor){const [cx,cy]=cursor,x=cx*w,y=cy*ht;g.strokeStyle='#fff';g.beginPath();g.moveTo(x,0);g.lineTo(x,ph);g.moveTo(L,y);g.lineTo(w,y);g.stroke();
        const i=Math.floor((x-L)/pw*W)-(W-cols.length),col=cols[i],f=F(1-y/ph);
        if(col&&y<=ph&&x>=L){const b=Math.min(col.db.length-1,Math.round(f/(col.sr/(col.db.length*2))));read.textContent=`t = ${col.t.toFixed(2)} s · ${hzTxt(f)} · ${col.db[b].toFixed(1)} dBFS`}}
    });
  }catch(e){fail(e)}
}
