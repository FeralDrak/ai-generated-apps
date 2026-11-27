import * as T from 'three';
import { random, trait, branches, species } from './life.js';

export const rgb = h => [h >> 16 & 255, h >> 8 & 255, h & 255].map(x=>x/255);
export const tint = (a,v) => a.map(x=>Math.min(1,x*v));
export const mix = (a,b,n) => a.map((v,i)=>v+(b[i]-v)*n);
export const plus = (a,b) => a.map((v,i)=>v+b[i]);
export const scale = (a,s) => a.map(v=>v*s);
export const sub = (a,b) => a.map((v,i)=>v-b[i]);
export const unit = a => scale(a,1/(Math.hypot(...a)||1));
export const cross3 = (a,b) => [a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
export function hsl(h,s,l) {
  const f=n=>{const k=(n+h/30)%12;return l-s*Math.min(l,1-l)*Math.max(-1,Math.min(k-3,9-k,1));};
  return [f(0),f(8),f(4)];
}
export class Batch {
  constructor(segmented=false) { this.pos=[]; this.norm=[]; this.color=[]; this.meta=[]; this.tex=[]; this.anchor=[]; this.center=null; this.index=[]; this.slot=-1; this.joints=segmented?[[],[],[],[]]:null; this.node=null; }
  v(p,n,c,wind=0,u=0,v=0) {
    const i=this.pos.length/3;
    this.pos.push(...p);this.norm.push(...n);this.color.push(...c);this.meta.push(this.slot,wind);this.tex.push(u,v);
    this.anchor.push(...(this.center || [this.node?.depth||0,0,0]));
    if(this.joints)for(let j=0;j<4;j++)this.joints[j].push(...(this.node?.path[j]||[0,0,0]));
    return i;
  }
  tri(a,b,c) { this.index.push(a,b,c); }
  quad(a,b,c,d) { this.index.push(a,b,c,a,c,d); }
  geometry() {
    const g = new T.BufferGeometry();
    for(const [key,array,n] of [['position',this.pos,3],['normal',this.norm,3],['color',this.color,3],['meta',this.meta,2],['uv',this.tex,2],['anchor',this.anchor,3]]) {
      g.setAttribute(key,new T.Float32BufferAttribute(array,n));
    }
    if(this.joints)this.joints.forEach((array,i)=>g.setAttribute('joint'+i,new T.Float32BufferAttribute(array,3)));
    g.setIndex(this.index); return g;
  }
}
export function tube(b,a,e,r1,r2,color,sides=6,wind=0) {
  const d=unit(sub(e,a)), s=unit(cross3(d,Math.abs(d[1])>.92?[0,0,1]:[0,1,0])), t=cross3(d,s);
  const base=b.pos.length/3;
  for(let i=0;i<sides;i++){
    const angle=i*2*Math.PI/sides, n=plus(scale(s,Math.cos(angle)),scale(t,Math.sin(angle)));
    const c=tint(color,0.86+0.17*(0.5+Math.sin(i*81.6)*0.5));
    b.v(plus(a,scale(n,r1)),n,c,wind*.65); b.v(plus(e,scale(n,r2)),n,tint(c,1.08),wind);
  }
  for(let i=0;i<sides;i++) {const j=base+i*2,k=base+((i+1)%sides)*2;b.quad(j,k,k+1,j+1);}
}
function leaf(b,at,length,width,angle,rise,color,wind) {
  const f=[Math.cos(angle),0,Math.sin(angle)],side=[-f[2],0,f[0]];
  let prev;
  for(let row=0;row<6;row++){
    const t=row/5, w=Math.sin(t*Math.PI)**0.83*width*(row%2?1:.85);
    const middle=plus(at,[f[0]*length*t,rise*t+Math.sin(t*Math.PI)*length*.22,f[2]*length*t]);
    const ids=[-1,0,1].map(k=>b.v(plus(middle,plus(scale(side,w*k),[0,-Math.abs(k)*w*.32,0])),unit([side[0]*k*.38,.9,side[2]*k*.38]),tint(color,k?1:1.23),wind));
    if(prev){b.quad(prev[0],prev[1],ids[1],ids[0]);b.quad(prev[1],prev[2],ids[2],ids[1]);}
    prev=ids;
  }
}
function head(b,p,at,r,rng,tiltAngle,lean) {
  b.center=at;
  const f=p.form,s=species[p.family], pop=p.family==='poppy',corn=p.family==='corn',butter=p.family==='butter';
  const norm=unit([Math.cos(tiltAngle)*lean,1,Math.sin(tiltAngle)*lean]);
  const side=unit(cross3(norm,[0,0,1])), up=cross3(side,norm);
  const to=(x,y,z)=>plus(at,plus(scale(side,x),plus(scale(norm,y),scale(up,z))));
  const floral=hsl(f.hue,s.sat,s.light), n=f.petals, offset=rng()*6.283, shape=trait(p.dna,'shape');
  const wind=.95, baseRadius=pop?.10:.20;
  for(let i=0;i<n;i++){
    const ang=offset+i*6.283/n + (rng()-.5)*.09, ca=Math.cos(ang),sa=Math.sin(ang);
    const len=r*(.91+rng()*.16), breadth=len*(pop?.72:butter?.56:corn?.27:.115)*(.68+shape*.7);
    const wave=rng()*6.28, twist=(rng()-.5)*.25, col=tint(floral,.93+rng()*.10);
    let prev;
    for(let row=0;row<5;row++){
      const t=row/4, reach=len*(baseRadius+(1-baseRadius)*t);
      const w=breadth*(pop||butter?Math.sin(t*2.12+.16):Math.sin(.13+t*2.83))**.7;
      const ids=[];
      for(const k of [-1,0,1]){
        const lateral=k*w + twist*reach*t;
        const rr=reach-((pop||butter)?k*k:1-k*k)*len*.043*t;
        const height=len*(pop?.61*t*t:butter?.27*t*t:.23*Math.sin(t*Math.PI)-.11*t) + Math.cos(i+wave+k*2.4)*t*t*len*(pop?.18:.055)+Math.abs(k)*w*.26;
        let c=col;
        if(row===0)c=mix(col,pop?rgb(0x47262c):rgb(0xd9b750),pop?.85:.34);
        if(f.pattern===1 && row===1)c=tint(c,.87);
        if(f.pattern===2 && k===0)c=tint(c,.90);
        ids.push(b.v(to(ca*rr-sa*lateral,height,sa*rr+ca*lateral),norm,tint(c,1-.035*Math.abs(k)),wind));
      }
      if(prev){b.quad(prev[0],prev[1],ids[1],ids[0]);b.quad(prev[1],prev[2],ids[2],ids[1]);}prev=ids;
    }
  }
  const core=pop?rgb(0x332939):corn?rgb(0x514294):rgb(0xe7ae24);
  const center=b.v(to(0,r*.19,0),norm,tint(core,1.17),wind), ring=[];
  for(let i=0;i<12;i++){const a=i*6.283/12;ring.push(b.v(to(Math.cos(a)*r*.235,r*.045,Math.sin(a)*r*.235),norm,core,wind));}
  for(let i=0;i<12;i++)b.tri(center,ring[i],ring[(i+1)%12]);
  for(let i=0;i<15;i++){
    const a=i*2.40, rad=Math.sqrt(i/15)*r*.20, x=Math.cos(a)*rad,z=Math.sin(a)*rad,y=r*(.20-.12*i/15),d=r*.029;
    const c=tint(core,1.20+rng()*.14);
    b.tri(b.v(to(x-d,y,z),norm,c,wind),b.v(to(x+d,y,z),norm,c,wind),b.v(to(x,y+d*1.3,z+d),norm,c,wind));
  }
  b.center=null;
}
export function flowerMesh(b,p) {
  const rng=random(p.seed), height=p.form.height, curve=trait(p.dna,'curve');
  const stem=hsl(85+trait(p.dna,'leaf')*17,.36,.32), leafCol=hsl(88+trait(p.dna,'leaf')*18,.39,.32);
  const count=1+Math.floor(trait(p.dna,'fork')*4);
  p.heads=[];
  for(let j=0;j<count;j++){
    const yaw=rng()*6.283, h=height*(j===0?1:.54+rng()*.38), reach=(j===0?.055:height*(.20+rng()*.19))*(.7+curve);
    const end=[Math.cos(yaw)*reach,h,Math.sin(yaw)*reach], mid=[end[0]*.35,h*.47,end[2]*.35];
    tube(b,[0,0,0],mid,p.form.width*.9,p.form.width*.65,stem,4,.20);tube(b,mid,end,p.form.width*.65,p.form.width*.44,stem,4,.95);
    for(let i=0;i<3;i++){
      const t=.15+i*.16, a=yaw+i*2.42;
      leaf(b,[end[0]*t*.6,h*t,end[2]*t*.6],h*(.18+rng()*.14),.02+trait(p.dna,'leaf')*.017,a,h*(.055+rng()*.07),leafCol,t*.8);
    }
    const radius=(p.family==='poppy'?.119:p.family==='daisy'?.105:p.family==='corn'?.075:.059)*(.79+trait(p.dna,'shape')*.48);
    head(b,p,end,radius,rng,yaw,j===0?.45+rng()*.6:rng()*1.05);
    p.heads.push(end);
  }
}

export function foliageCard(b,center,w,h,angle,lean,color,normal,wind) {
  const u=[Math.cos(angle)*w,0,Math.sin(angle)*w], v=[-Math.sin(angle)*lean*h,h*(1-Math.abs(lean)*.4),Math.cos(angle)*lean*h];
  const a=b.v(sub(sub(center,u),v),normal,tint(color,.87),wind,0,0);
  const c=b.v(plus(sub(center,v),u),normal,tint(color,.92),wind,1,0);
  const d=b.v(plus(plus(center,u),v),normal,tint(color,1.08),wind,1,1);
  const e=b.v(plus(sub(center,u),v),normal,color,wind,0,1);
  b.quad(a,c,d,e);
}
export function treeMesh(b,canopy,p) {
  const list=branches(p);
  p.branches=list;
  for(const node of list){
    if(node.cut)continue;
    const rng=random(p.seed^Math.imul(node.id+1,72413));
    b.node=canopy.node=node;
    const {start,end,depth,dna,radius}=node;
    const bark=hsl(31+trait(dna,'hue')*12,.18,.29+depth*.012);
    const arc=[(rng()-.5)*node.length*.14,0,(rng()-.5)*node.length*.14];
    const middle=plus(mix(start,end,.48),arc);
    tube(b,start,middle,radius*(depth===0?1.35:1),radius*.84,bark,depth<2?9:5,depth*.05);
    tube(b,middle,end,radius*.84,radius*(depth===4?.20:.69),bark,depth<2?9:5,depth*.05);
    if(depth<3)continue;
    const size=p.form.height*(depth===4?.131:.115)*(.68+trait(dna,'leaf')*.65);
    const leafHue=75+trait(dna,'hue')*29;
    for(let i=0;i<(depth===4?13:6);i++){
      const yaw=rng()*6.283, ny=rng()*2-1,flat=Math.sqrt(1-ny*ny);
      const n=[Math.cos(yaw)*flat,ny,Math.sin(yaw)*flat], pos=plus(end,scale(n,size*(.18+rng()*.95)));
      const sun=n[0]*-.65+n[1]*.58+n[2]*.48;
      const col=hsl(leafHue-sun*6+rng()*6,.32+rng()*.10,.31+sun*.072+rng()*.065 + (pos[1]/p.form.height-.7)*.07);
      foliageCard(canopy,pos,size*(.45+rng()*.34),size*(.39+rng()*.32),rng()*6.283,(rng()-.5)*1.55,col,unit([n[0],n[1]*.5+.45,n[2]]),.9);
    }
  }
}
