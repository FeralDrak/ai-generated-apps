import { ground, random, trait, species, maturity, genes } from './life.js';

const svg=(viewBox,content)=>'<svg aria-hidden="true" viewBox="'+viewBox+'" fill="none" xmlns="http://www.w3.org/2000/svg">'+content+'</svg>';
const line=(path)=>svg('0 0 24 24','<path d="'+path+'" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>');
export const icons={
  leaf:svg('0 0 34 44','<g stroke="#e7d897" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M7 40Q17 28 19 15Q21 9 27 3M13 31Q2 28 3 17Q15 18 14 30ZM17 23Q29 23 31 12Q20 12 17 23ZM20 15Q13 10 17 3Q24 6 20 15Z"/><path d="M13 30L6 21M18 22L27 16M20 14L18 7"/></g>'),
  sun:line('M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5M16.3 12a4.3 4.3 0 1 1-8.6 0a4.3 4.3 0 1 1 8.6 0'),
  moon:line('M19 15a8 8 0 0 1-10-10 8 8 0 1 0 10 10'),
  dna:line('M4 3c12 0 4 18 16 18M20 3C8 3 16 21 4 21M7 5h10M9 8h6M9 16h6M7 19h10'),
  pause:svg('0 0 24 24','<g fill="currentColor"><rect x="6" y="4" width="4.3" height="16" rx="1"/><rect x="14" y="4" width="4.3" height="16" rx="1"/></g>'),
  play:svg('0 0 24 24','<path d="M6 3.5L21 12 6 20.5Z" fill="currentColor"/>'),
  muted:line('M3 9h4l5-4v14l-5-4H3zM16 9l5 6m0-6l-5 6'),
  sound:line('M3 9h4l5-4v14l-5-4H3zM15 8q5 4 0 8m3-11q8 7 0 14')
};
const toolsArt=[
  '<path fill="#9b7144" stroke="#473a2e" stroke-width="1.5" d="m25 28 3-3 13 12q2 2-1 4-1 1-3-1Z"/><path stroke="#d3b57b" d="m28 28 10 9"/><circle cx="20" cy="19" r="13.5" fill="#bda677" stroke="#544b38" stroke-width="1.6"/><circle cx="20" cy="19" r="10.5" stroke="#f4e8b9" stroke-width="2" fill="#99b4a1"/><path d="M12 20q0-8 8-9" stroke="#fcf9dc" stroke-width="2.5" stroke-linecap="round"/><path d="m24 29 4-4" stroke="#63503a" stroke-width="2"/>',
  '<g transform="rotate(35 24 24)"><path d="M22 20h5l-1 21q-.5 3-3 0Z" fill="#bb8d57" stroke="#53462f"/><path d="M21 14h7l-1 9h-5Z" fill="#bbc1a9" stroke="#566450"/><path d="M20 15Q16 6 24 2q8 4 5 13Z" fill="#d5b782" stroke="#715d42"/><path d="M23 14q-3-6 0-10m3 10q2-6-1-9" stroke="#a18960"/><path d="M22 18h5m-4 2h4" stroke="#778271"/></g><g fill="#e9cd6d"><circle cx="32" cy="7" r="1.5"/><circle cx="37" cy="11" r="1"/><circle cx="30" cy="3" r="1"/></g>',
  '<g transform="rotate(-13 24 23)"><path d="M12 6h25v32l-3 2H11Z" fill="#c1a477" stroke="#65553b"/><path d="M11 6h26v5H11z" fill="#d9c299" stroke="#78674a"/><path d="M14 14h20v19H14z" fill="#ece0b8"/><path d="M23 31V18m0 8q-7-1-6-6 7 0 6 6Zm0-2q0-7 8-7 0 6-8 7Z" fill="#7a8d56" stroke="#566746"/><path d="M13 36h21" stroke="#9f8158" stroke-dasharray="2 2"/></g>',
  '<path d="M30 15q4-11 10-5 5 8-7 14" stroke="#687d71" stroke-width="5"/><path d="M30 15q4-11 10-5 5 8-7 14" stroke="#bdc7a9" stroke-width="2"/><path d="M14 19 6 13l-3 2 11 15Z" fill="#a9bba6" stroke="#566c61"/><path d="m3 15-2-5 4-3 5 3-3 4Z" fill="#c3cbb1" stroke="#66786b"/><path d="M13 16q9-3 20 0l2 16q-9 7-22 1Z" fill="#91ab9b" stroke="#4c685d" stroke-width="1.5"/><ellipse cx="23" cy="16" rx="10" ry="3" fill="#657c6d" stroke="#c3d1b5"/><path d="M17 20v10m4-10v12" stroke="#b4c4ab"/>',
  '<g transform="rotate(12 24 22)"><path d="M22 23 14 4q6 2 12 17l10-15q1 8-10 19Z" fill="#c9ccba" stroke="#59695c"/><path d="m22 23-6 14q-2 5-5 3-2-2 1-6l8-12Zm4 0 7 11q3 7-1 8-2 0-4-5l-5-12Z" fill="#b98655" stroke="#66503d" stroke-width="1.5"/><circle cx="23.5" cy="22.5" r="2.7" fill="#d0bb7d" stroke="#756849"/></g>'
];
export const kits=['Observer','Polliniser','Semer','Arroser','Tailler'];
export const toolIcon=i=>svg('0 0 46 44',toolsArt[i]);

function context(canvas,w,h) {
  const scale=Math.min(window.devicePixelRatio||1,2);
  canvas.width=Math.max(1,Math.round(w*scale));canvas.height=Math.max(1,Math.round(h*scale));
  const ctx=canvas.getContext('2d');ctx.scale(scale,scale);return ctx;
}
export function drawBarcode(canvas,dna){
  const w=canvas.clientWidth||210,h=canvas.clientHeight||14,ctx=context(canvas,w,h);
  const palette=['#889d74','#c1ab6c','#9ba493','#c28461','#708b89','#a9ad72','#b8a0a1','#738759'];
  const alleles=genes.flatMap(([k])=>dna[k]);let x=0;
  const bars=alleles.flatMap((v,i)=>[{v,width:1+Math.floor(v*4),i},{v:1-v,width:1+Math.round(v*5)%3,i:i+3}]);
  const total=bars.reduce((s,b)=>s+b.width+.56,0);
  for(const b of bars){ctx.fillStyle=palette[(Math.floor(b.v*30)+b.i)%palette.length];ctx.fillRect(x,0,b.width*w/total,h);x+=(b.width+.56)*w/total;}
}
export function botanical(canvas,p,segment){
  const w=canvas.clientWidth||220,h=canvas.clientHeight||136,ctx=context(canvas,w,h);
  ctx.translate(w/2,h/2);ctx.scale(Math.min(w/219,h/140),Math.min(w/219,h/140));
  ctx.lineCap='round';ctx.lineJoin='round';
  const rng=random(p.seed+(segment?.id||0)),dna=segment?.dna||p.dna;
  const stroke=(path,col,width)=>{ctx.strokeStyle=col;ctx.lineWidth=width;ctx.stroke(new Path2D(path));};
  function leaf(x,y,l,a,broad){
    ctx.save();ctx.translate(x,y);ctx.rotate(a);
    const bw=l*(broad?.36:.15), path=new Path2D();
    path.moveTo(0,0);
    for(let side=0;side<2;side++)for(let i=side?11:1;side?i>=0:i<=12;side?i--:i++){
      const t=i/12, edge=Math.sin(t*Math.PI)**.75*bw*(i%2?.83:1);
      path.lineTo((side?-1:1)*edge+t*t*l*.1,-l*t);
    }
    path.closePath();const grad=ctx.createLinearGradient(-bw,0,bw,0);grad.addColorStop(0,'#718257');grad.addColorStop(.56,'#a1ab75');grad.addColorStop(1,'#607c52');
    ctx.fillStyle=grad;ctx.fill(path);ctx.strokeStyle='#61744e';ctx.lineWidth=.7;ctx.stroke(path);
    stroke('M0 0Q0 '+(-l*.5)+' '+l*.1+' '+(-l),'#566e48',.8);
    for(let i=1;i<6;i++){const t=i/7, e=Math.sin(t*Math.PI)*bw*.87;stroke('M'+l*.06*t+' '+(-l*t)+'l'+e+' '+(-l*.13)+'M'+l*.06*t+' '+(-l*t)+'l'+(-e)+' '+(-l*.13),'#738559',.48);}
    ctx.restore();
  }
  const stem=(path)=>{stroke(path,'#62744c',2.5);stroke(path,'#a8b27c',1.05);};
  if(p.family==='alder'){
    stroke('M-33 68Q-19 33 3 10Q16-12 31-53','#74684f',3.7);
    for(const [x,y,a,l] of [[-19,39,-1.2,42],[-8,22,.91,44],[2,9,-.86,47],[13,-10,1.02,39],[20,-24,-.59,36],[28,-43,.67,24]])leaf(x,y,l,a,true);
    ctx.save();ctx.translate(4,10);ctx.rotate(-.55);for(let i=0;i<14;i++){ctx.fillStyle=i%2?'#8c7850':'#aa9768';ctx.beginPath();ctx.ellipse(-1+i%2*2,8+i*1.6,3,2.7,0,0,6.283);ctx.fill();}ctx.restore();
    return;
  }
  stem('M-19 71C-14 50 -10 27 -6 12S-6-13 6-36');
  stem('M-12 43C6 23 26 20 36-4');stem('M-11 28C-21 15 -30 11 -38-10');
  for(const [x,y,l,a] of [[-15,56,38,-1.03],[-14,51,35,.83],[-8,25,27,-.88],[3,29,26,.96],[-25,9,17,-1.07],[26,12,15,-.37],[-5,0,20,.64]])leaf(x,y,l*(.87+trait(dna,'leaf')*.25),a,p.family==='poppy');
  function bloom(x,y,r,turn,squash){
    ctx.save();ctx.translate(x,y);ctx.rotate(turn);ctx.scale(1,squash);
    const n=p.form.petals, pop=p.family==='poppy', butter=p.family==='butter', corn=p.family==='corn';
    const hue=p.form.hue,shade=pop?'#a24435':corn?'#615783':butter?'#b49a42':'#a09e7d';
    for(let i=0;i<n;i++){
      ctx.save();ctx.rotate(i*6.283/n+.06*rng());const length=r*(.89+rng()*.18);
      const width=length*(pop?.79:butter?.66:corn?.32:.17)*(.82+trait(dna,'shape')*.34);
      const path=new Path2D();path.moveTo(0,-r*.12);path.bezierCurveTo(-width,-length*.56,-width*.90,-length*1.08,0,-length);
      path.bezierCurveTo(width*.76,-length*1.05,width,-length*.73,0,-r*.12);
      const grad=ctx.createLinearGradient(0,-length,0,0);grad.addColorStop(0,p.family==='daisy'?'#fffdf0':'hsl('+hue+' 68% 71%)');
      grad.addColorStop(.55,p.family==='daisy'?'#f8f6dc':'hsl('+hue+' 65% 59%)');grad.addColorStop(1,pop?'#754836':corn?'#58577e':butter?'#dbad47':'#d7cfa0');
      ctx.fillStyle=grad;ctx.fill(path);ctx.strokeStyle=shade;ctx.lineWidth=.63;ctx.stroke(path);
      stroke('M0 '+(-r*.18)+'Q'+(-width*.23)+' '+(-length*.66)+' 0 '+(-length*.89),shade,.37);ctx.restore();
    }
    ctx.fillStyle=pop?'#615141':corn?'#6f6482':'#c9a136';ctx.beginPath();ctx.ellipse(0,0,r*.235,r*.218,0,0,6.283);ctx.fill();
    for(let i=0;i<73;i++){const a=i*2.4,rad=Math.sqrt(i/73)*r*.22;ctx.fillStyle=i%3===0?'#826d34':pop||corn?'#b8a174':'#e8c45a';ctx.beginPath();ctx.arc(Math.cos(a)*rad,Math.sin(a)*rad,.37+rng()*.4,0,6.283);ctx.fill();}
    ctx.restore();
  }
  bloom(-38,-11,13,-.4,.61);bloom(36,-6,18,.40,.76);bloom(7,-35,27,-.24,.88);
}
export function compass(canvas,yaw) {
  const w=canvas.clientWidth,h=canvas.clientHeight;if(!w)return;
  const ctx=context(canvas,w,h),heading=(-yaw*180/Math.PI+3600)%360;
  for(let k=Math.floor((heading-60)/5)*5;k<=heading+60;k+=5){
    const x=w/2+(k-heading)*w/106;
    if(x<0||x>w)continue;
    const deg=(k+360)%360,major=deg%45===0,mid=deg%15===0;
    ctx.globalAlpha=Math.min(1,(1-Math.abs(x-w/2)/(w/2))*1.65);
    ctx.fillStyle='#fff9e7';ctx.fillRect(x,major?22:mid?24:27,major?1.5:1,major?9:mid?7:4);
    if(major){ctx.textAlign='center';ctx.font='600 13px Segoe UI, sans-serif';ctx.fillText(['N','NE','E','SE','S','SO','O','NO'][deg/45],x,16);}
  }
}
let atlas;
export function drawMap(canvas,world,player,large=false){
  const w=canvas.clientWidth||300,h=canvas.clientHeight||300,ctx=context(canvas,w,h);
  if(!atlas){
    atlas=document.createElement('canvas');atlas.width=atlas.height=512;const ac=atlas.getContext('2d');
    const img=ac.createImageData(512,512);
    for(let y=0;y<512;y++)for(let x=0;x<512;x++){
      const v=ground(x/5.12-50,y/5.12-50),k=(y*512+x)*4,t=Math.sin(v*27);
      const contour= t>.974?18:0, shade=v*10+Math.sin(x*1.6+y*1.2)*1.7;
      img.data[k]=165+shade-contour;img.data[k+1]=177+shade-contour;img.data[k+2]=129+shade-contour;img.data[k+3]=255;
    }
    ac.putImageData(img,0,0);
    const rng=random(1244);
    for(let i=0;i<1100;i++){const x=rng()*512,y=rng()*512;ac.strokeStyle='#7c8d6666';ac.lineWidth=1;ac.beginPath();ac.moveTo(x-2,y+1);ac.lineTo(x-3,y-2);ac.moveTo(x,y+1);ac.lineTo(x+2,y-3);ac.stroke();}
  }
  ctx.drawImage(atlas,0,0,w,h);ctx.strokeStyle='#576f4e33';ctx.lineWidth=.7;
  for(let i=1;i<5;i++){ctx.beginPath();ctx.moveTo(w*i/5,0);ctx.lineTo(w*i/5,h);ctx.moveTo(0,h*i/5);ctx.lineTo(w,h*i/5);ctx.stroke();}
  for(const tree of world.plants){
    if(tree.family!=='alder')continue;
    const x=(tree.x/100+.5)*w,y=(tree.z/100+.5)*h,r=(.016+.009*trait(tree.dna,'leaf'))*w*maturity(tree);
    for(let i=0;i<5;i++){const a=i*1.4;ctx.beginPath();ctx.arc(x+Math.cos(a)*r*.67,y+Math.sin(a)*r*.67,r*.70,0,6.283);ctx.fillStyle=['#758b61','#819769','#81956b','#788d60','#899d70'][i];ctx.fill();ctx.strokeStyle='#667c5959';ctx.stroke();}
  }
  ctx.save();ctx.translate((player.x/100+.5)*w,(player.z/100+.5)*h);ctx.rotate(-player.yaw);
  const r=large?8:5;ctx.fillStyle='#f9edb74a';ctx.beginPath();ctx.moveTo(0,0);ctx.arc(0,0,r*3.8,-2.03,-1.11);ctx.closePath();ctx.fill();
  ctx.beginPath();ctx.moveTo(0,-r*1.45);ctx.lineTo(r,r);ctx.lineTo(0,r*.53);ctx.lineTo(-r,r);ctx.closePath();ctx.fillStyle='#fff3c1';ctx.fill();ctx.strokeStyle='#394f38';ctx.lineWidth=1.4;ctx.stroke();ctx.restore();
}

export class Ambience{
  async toggle(){
    if(!this.ctx){
      this.ctx=new AudioContext();
      const ctx=this.ctx,buffer=ctx.createBuffer(1,ctx.sampleRate*3,ctx.sampleRate),samples=buffer.getChannelData(0);
      let last=0;for(let i=0;i<samples.length;i++){last=(last+.025*(Math.random()*2-1))/1.025;samples[i]=last*2;}
      const breeze=ctx.createBufferSource();breeze.buffer=buffer;breeze.loop=true;
      this.gain=ctx.createGain();this.gain.gain.value=.19;breeze.connect(this.gain).connect(ctx.destination);breeze.start();
      this.timer=setInterval(()=>{if(this.active && Math.random()>.28)this.bird();},2700);
    }
    if(this.active){this.active=false;await this.ctx.suspend();}
    else{await this.ctx.resume();this.active=true;this.bird();}
    return this.active;
  }
  bird(){
    const c=this.ctx,t=c.currentTime+.05,f=1900+Math.random()*1300;
    for(let i=0,n=2+Math.floor(Math.random()*3);i<n;i++){
      const o=c.createOscillator(),g=c.createGain(),a=t+i*.16;o.type='sine';
      o.frequency.setValueAtTime(f,a);o.frequency.exponentialRampToValueAtTime(f*(1.15+Math.random()*.34),a+.063);o.frequency.exponentialRampToValueAtTime(f*.89,a+.13);
      g.gain.setValueAtTime(.0001,a);g.gain.exponentialRampToValueAtTime(.015,a+.025);g.gain.exponentialRampToValueAtTime(.0001,a+.14);o.connect(g).connect(c.destination);o.start(a);o.stop(a+.15);o.onended=()=>{o.disconnect();g.disconnect();};
    }
  }
}
