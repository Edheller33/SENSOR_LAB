'use strict';
/* Matemática pura (sin DOM): se prueba por separado. */
const DSP=(()=>{
  function fft(re,im){
    const n=re.length;
    for(let i=1,j=0;i<n;i++){let b=n>>1;for(;j&b;b>>=1)j^=b;j^=b;if(i<j){let t=re[i];re[i]=re[j];re[j]=t;t=im[i];im[i]=im[j];im[j]=t}}
    for(let len=2;len<=n;len<<=1){const a=-2*Math.PI/len,wr=Math.cos(a),wi=Math.sin(a);
      for(let i=0;i<n;i+=len){let cr=1,ci=0;for(let k=0;k<len/2;k++){const p=i+k,q=p+len/2,tr=re[q]*cr-im[q]*ci,ti=re[q]*ci+im[q]*cr;re[q]=re[p]-tr;im[q]=im[p]-ti;re[p]+=tr;im[p]+=ti;const c=cr*wr-ci*wi;ci=cr*wi+ci*wr;cr=c}}}
  }
  const COEF={rect:[1],hann:[.5,.5],hamming:[.54,.46],blackman:[.35875,.48829,.14128,.01168],flattop:[.21557895,.41663158,.277263158,.083578947,.006947368]};
  const cache=new Map();
  function window_(name,n){
    const key=name+n;let w=cache.get(key);if(w)return w;
    const c=COEF[name],v=new Float32Array(n);let s=0,s2=0;
    for(let i=0;i<n;i++){let x=0;c.forEach((a,k)=>x+=(k%2?-a:a)*Math.cos(2*Math.PI*k*i/n));v[i]=x;s+=x;s2+=x*x}
    w={v,s,s2};cache.set(key,w);return w;
  }
  /* Potencia por bin. Normalizada para que una senoidal de amplitud 1 dé 1 (0 dBFS) en su pico. */
  function power(x,name){
    const n=x.length,w=window_(name,n),re=new Float64Array(n),im=new Float64Array(n);
    for(let i=0;i<n;i++)re[i]=x[i]*w.v[i];fft(re,im);
    const p=new Float64Array(n/2),k=4/(w.s*w.s);
    for(let i=0;i<n/2;i++)p[i]=(re[i]*re[i]+im[i]*im[i])*k*(i?1:.25);
    return p;
  }
  const db=p=>10*Math.log10(p+1e-20);
  /* Curvas de ponderación IEC 61672 (ganancia en potencia). */
  function weight(type,f){
    if(type==='Z')return 1;
    const f2=f*f,c=(12194**2*f2)/((f2+20.6**2)*(f2+12194**2));
    if(type==='C')return (c*10**(.062/20))**2;
    const a=c*f2/Math.sqrt((f2+107.7**2)*(f2+737.9**2));
    return (a*10**(2/20))**2;
  }
  /* Nivel RMS ponderado en dBFS (senoidal de amplitud 1 = -3.01 dB). */
  function level(x,sr,type){
    const n=x.length,w=window_('hann',n),re=new Float64Array(n),im=new Float64Array(n);
    for(let i=0;i<n;i++)re[i]=x[i]*w.v[i];fft(re,im);
    let s=0;for(let i=1;i<n/2;i++)s+=2*(re[i]*re[i]+im[i]*im[i])*weight(type,i*sr/n);
    return db(s/(n*w.s2));
  }
  /* Picos con interpolación parabólica. */
  function peaks(p,sr,n,count=5,floor=-90){
    const c=[];for(let i=3;i<p.length-1;i++)if(p[i]>p[i-1]&&p[i]>=p[i+1]&&db(p[i])>floor)c.push(i);
    c.sort((a,b)=>p[b]-p[a]);
    const out=[];
    for(const i of c){if(out.some(o=>Math.abs(o.i-i)<6))continue;const a=db(p[i-1]),b=db(p[i]),d=db(p[i+1]),den=a-2*b+d,s=den?.5*(a-d)/den:0;out.push({i,f:(i+s)*sr/n,db:b-.25*(a-d)*s});if(out.length===count)break}
    return out;
  }
  /* Distorsión armónica: energía de armónicos 2..6 frente a la fundamental. */
  function thd(p,sr,n,f0){
    const at=f=>{const i=Math.round(f*n/sr);if(i+4>=p.length)return 0;let s=0;for(let k=i-4;k<=i+4;k++)s+=p[k];return s};
    const h1=at(f0);let h=0;for(let k=2;k<=6;k++)h+=at(f0*k);return h1?Math.sqrt(h/h1)*100:NaN;
  }
  function solve(A,b){
    const n=b.length,M=A.map((r,i)=>[...r,b[i]]);
    for(let c=0;c<n;c++){let p=c;for(let r=c+1;r<n;r++)if(Math.abs(M[r][c])>Math.abs(M[p][c]))p=r;[M[c],M[p]]=[M[p],M[c]];if(Math.abs(M[c][c])<1e-10)return null;
      for(let r=0;r<n;r++){if(r===c)continue;const k=M[r][c]/M[c][c];for(let j=c;j<=n;j++)M[r][j]-=k*M[c][j]}}
    return M.map((r,i)=>r[n]/r[i]);
  }
  function lsq(rows,y){const m=rows[0].length,A=Array.from({length:m},()=>Array(m).fill(0)),b=Array(m).fill(0);rows.forEach((r,k)=>{for(let i=0;i<m;i++){b[i]+=r[i]*y[k];for(let j=0;j<m;j++)A[i][j]+=r[i]*r[j]}});return solve(A,b)}
  /* Calibración magnética: elipsoide alineado a ejes (sesgo fijo + escala por eje). */
  function magFit(pts){
    if(pts.length<30)return {error:'Muy pocas muestras.'};
    const mean=[0,1,2].map(i=>pts.reduce((s,v)=>s+v[i],0)/pts.length);
    const q=pts.map(v=>v.map((x,i)=>x-mean[i]));
    const span=[0,1,2].map(i=>Math.max(...q.map(v=>v[i]))-Math.min(...q.map(v=>v[i])));
    const top=Math.max(...span);
    if(top<20||Math.min(...span)<top*.5)return {error:'Faltan orientaciones: gira el teléfono sobre los tres ejes.'};
    /* |v-c|^2 = R^2  ->  |v|^2 = 2c·v + (R^2-|c|^2) */
    const s=lsq(q.map(v=>[2*v[0],2*v[1],2*v[2],1]),q.map(v=>v[0]**2+v[1]**2+v[2]**2));
    if(!s)return {error:'No se pudo ajustar.'};
    let c=s.slice(0,3),R=Math.sqrt(s[3]+c[0]**2+c[1]**2+c[2]**2),scale=[1,1,1];
    const u=q.map(v=>v.map(x=>x/R));
    const e=lsq(u.map(v=>[v[0]**2,v[1]**2,v[2]**2,v[0],v[1],v[2]]),u.map(()=>1));
    if(e&&e[0]>0&&e[1]>0&&e[2]>0){
      const ce=[0,1,2].map(i=>-e[i+3]/(2*e[i])),G=1+[0,1,2].reduce((t,i)=>t+e[i]*ce[i]**2,0),ax=[0,1,2].map(i=>Math.sqrt(G/e[i])*R);
      const r=Math.cbrt(ax[0]*ax[1]*ax[2]),sc=ax.map(a=>r/a);
      if(sc.every(k=>k>.7&&k<1.4)){c=ce.map(x=>x*R);scale=sc;R=r}
    }
    const off=c.map((x,i)=>x+mean[i]);
    const rms=Math.sqrt(pts.reduce((t,v)=>t+(Math.hypot(...v.map((x,i)=>(x-off[i])*scale[i]))-R)**2,0)/pts.length);
    const oct=new Set(pts.map(v=>v.map((x,i)=>x>off[i]?1:0).join(''))).size;
    if(oct<6)return {error:`Cobertura insuficiente (${oct}/8 zonas). Gira en más direcciones.`};
    return {off,scale,radius:R,rms,coverage:oct};
  }
  const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
  const unit=a=>{const n=Math.hypot(...a);return n?a.map(x=>x/n):null};
  /* Rumbo compensado por inclinación e inclinación magnética. acc apunta hacia arriba en reposo. */
  function heading(mag,acc){
    const up=unit(acc),B=Math.hypot(...mag);if(!up||!B)return null;
    const east=unit(cross(mag,up));if(!east)return null;
    const north=cross(up,east),down=-(mag[0]*up[0]+mag[1]*up[1]+mag[2]*up[2]);
    return {az:(Math.atan2(east[1],north[1])*180/Math.PI+360)%360,incl:Math.asin(Math.max(-1,Math.min(1,down/B)))*180/Math.PI,h:Math.sqrt(Math.max(0,B*B-down*down)),v:down};
  }
  function stats(a){const n=a.length;if(!n)return {mean:NaN,sd:NaN,min:NaN,max:NaN};let s=0,lo=Infinity,hi=-Infinity;for(const x of a){s+=x;lo=Math.min(lo,x);hi=Math.max(hi,x)}const m=s/n;return {mean:m,sd:Math.sqrt(a.reduce((t,x)=>t+(x-m)**2,0)/n),min:lo,max:hi}}
  return {fft,window:window_,power,db,weight,level,peaks,thd,magFit,heading,stats};
})();
if(typeof module!=='undefined')module.exports=DSP;
