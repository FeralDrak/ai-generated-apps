import * as T from 'three';
import { random, ground, clamp, maturity, senescence, growthWindows } from './life.js';
import { Batch, rgb, mix, tint, unit, treeMesh, flowerMesh, foliageCard } from './mesh.js';

const vertex = `
attribute vec2 meta;
attribute vec3 anchor;
#ifdef SEGMENTS
attribute vec3 joint0,joint1,joint2,joint3;
#endif
#ifdef GRASS
attribute vec4 tuft;
attribute vec3 variety;
#endif
uniform sampler2D records;
uniform float windTime;
uniform float sunlight;
varying vec3 tone;
varying vec2 tex;
varying vec3 point;
varying float distanceFog;
void main(){
  vec3 p=position, n=normal, col=color;
  float flex=meta.y;
  #ifdef GRASS
    float c=cos(tuft.w),s=sin(tuft.w);
    p.xz=mat2(c,-s,s,c)*p.xz;
    p*=variety.x; p.y*=variety.y; p+=tuft.xyz;
    col*=variety.z;
  #else
    if(meta.x>=0.){
      float idx=meta.x;
      vec2 uv0=(vec2(mod(idx,64.),floor(idx/64.))+.5)/vec2(64.,64.);
      vec4 data=texture2D(records,uv0);
      float dry=texture2D(records,uv0+vec2(0.,.5)).r;
      #ifdef SEGMENTS
        float g[5];
        ${growthWindows.map(([a,b],i)=>'g['+i+']=smoothstep('+a.toFixed(2)+','+b.toFixed(2)+',data.w);').join('\n')}
        p=(p-joint0-joint1-joint2-joint3)*g[int(anchor.x)]+joint0*g[0]+joint1*g[1]+joint2*g[2]+joint3*g[3];
      #else
      if(anchor.y>0.){
        float open=smoothstep(.36,.99,data.w)*(1.-dry*.55);
        vec3 delta=p-anchor;
        p.xz=anchor.xz+delta.xz*mix(.14,1.,open);
        p.y+=length(delta.xz)*(.95-open)*(1.-dry*2.5);
      }
      p.xz*=data.w*(.72+.28*data.w);
      p.y*=data.w;
      #endif
      flex*=data.w;
      p+=data.xyz;
      col=mix(col,vec3(.54,.42,.23)*(.62+dot(col,vec3(.25,.52,.23))*.56),dry*.87);
    }
  #endif
  float wave=sin(p.x*.82+p.z*.51+windTime*1.63)+.41*sin(p.x*2.04-p.z*1.21+windTime*2.4);
  p.x+=wave*.038*flex; p.z+=wave*.018*flex;
  float light=dot(normalize(n),normalize(vec3(-.64,.79,.37)));
  tone=col*(.79+.24*max(-.3,light));
  tex=uv;point=p;
  vec4 view=modelViewMatrix*vec4(p,1.);
  distanceFog=max(0.,-view.z);
  gl_Position=projectionMatrix*view;
}`;
const fragment=`
uniform sampler2D leafMap;
uniform sampler2D shadows;
uniform sampler2D litter;
uniform float sunlight;
varying vec3 tone;
varying vec2 tex;
varying vec3 point;
varying float distanceFog;
float hash(vec2 p){return fract(sin(dot(p,vec2(45.23,87.41)))*12936.153);}
float noise(vec2 p){vec2 i=floor(p), f=fract(p);f=f*f*(3.-2.*f);
return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);}
void main(){
 vec3 c=tone;
 #ifdef LEAVES
  vec4 leaves=texture2D(leafMap,tex);
  if(leaves.a<.41)discard;
  c*=.73+leaves.r*.44;
 #endif
 #ifdef TERRAIN
  float field=noise(point.xz*.16)*.55+noise(point.xz*.49)*.30+noise(point.xz*1.7)*.15;
  c=mix(vec3(.214,.341,.156),vec3(.57,.63,.29),field);
  c*=.73+.49*texture2D(litter,point.xz*.28).rgb;
 #endif
 #ifdef BARK
  vec2 bark=vec2(point.x*1.67+point.z,point.y*.15);
  float grain=noise(bark*47.)*.55+noise(bark*15.)*.45;
  c*=.76+grain*.44;
 #endif
 #ifdef RIDGES
  float detail=noise(point.xz*1.7+point.y*.37);
  c*=.93+.10*detail+.06*noise(point.xz*.16);
 #endif
 float shadow=texture2D(shadows,clamp(point.xz/128.+.5,0.,1.)).r;
 c*=mix(vec3(.62,.70,.59),vec3(1.),mix(shadow,1.,smoothstep(1.4,7.,point.y)));
 c*=mix(vec3(.37,.45,.58),vec3(1.055,1.025,.98),sunlight);
 float haze=1.-exp(-distanceFog*distanceFog*.000030);
 vec3 mist=mix(vec3(.31,.39,.48),vec3(.75,.825,.76),sunlight);
 gl_FragColor=vec4(mix(c,mist,haze*.79),1.);
}`;

function material(uniforms,...flags) {
  return new T.ShaderMaterial({uniforms,vertexShader:vertex,fragmentShader:fragment,
    vertexColors:true,side:T.DoubleSide,defines:Object.fromEntries(flags.map(key=>[key,1]))});
}
function groundTexture(){
  const c=document.createElement('canvas');c.width=c.height=512;
  const ctx=c.getContext('2d'),rng=random(93614);
  ctx.fillStyle='#919383';ctx.fillRect(0,0,512,512);
  for(let i=0;i<22000;i++){
    const x=rng()*512,y=rng()*512,l=1+rng()**2*12,a=rng()*6.283,lum=75+rng()*135;
    ctx.strokeStyle='rgb('+lum+','+(lum+2)+','+(lum*.93)+')';
    ctx.lineWidth=.5+rng()*1.15;ctx.beginPath();ctx.moveTo(x,y);ctx.quadraticCurveTo(x+l*.38,y-l*.4,x+Math.cos(a)*l,y+Math.sin(a)*l);ctx.stroke();
  }
  const tex=new T.CanvasTexture(c);tex.wrapS=tex.wrapT=T.RepeatWrapping;tex.anisotropy=8;return tex;
}
function leafTexture() {
  const c=document.createElement('canvas'); c.width=c.height=128;
  const ctx=c.getContext('2d'), rng=random(54321);
  // Leaflets gather along a branching spray; holes in the silhouette admit sky.
  for(let spray=0;spray<14;spray++){
    const angle=rng()*6.283, len=18+rng()*39;
    for(let i=0;i<18;i++){
      const t=rng(), width=Math.sin(Math.PI*t)*13;
      const off=(rng()-.5)*width*2;
      const x=64+Math.cos(angle)*len*t-Math.sin(angle)*off,y=65+Math.sin(angle)*len*t+Math.cos(angle)*off;
      const v=Math.round(95+rng()*147);
      ctx.fillStyle='rgb('+v+','+v+','+v+')';
      ctx.beginPath(); ctx.ellipse(x,y,3+rng()*6,1.6+rng()*3.5,angle+(rng()-.5)*2.4,0,Math.PI*2);ctx.fill();
    }
  }
  const texture=new T.CanvasTexture(c); texture.anisotropy=4;return texture;
}

function terrainGeometry() {
  const b=new Batch(),step=3,half=82,n=Math.ceil(half*2/step);
  for(let j=0;j<=n;j++)for(let i=0;i<=n;i++){
    const x=i*step-half,z=j*step-half;
    b.v([x,ground(x,z),z],unit([ground(x-.15,z)-ground(x+.15,z),.3,ground(x,z-.15)-ground(x,z+.15)]),[1,1,1]);
    if(i&&j){const k=j*(n+1)+i;b.quad(k-n-2,k-1,k,k-n-1);}
  }
  return b.geometry();
}
function grasses(scene, uniforms) {
  const rng=random(234141),mat=material(uniforms,'GRASS'),tiles=[];
  const makeTuft=(seedHeads)=>{
    const b=new Batch();
    for(let i=0;i<(seedHeads?5:17);i++){
      const a=rng()*6.283, x=(rng()-.5)*.62,z=(rng()-.5)*.62;
      const h=.12+rng()*.41, lean=h*(.15+rng()*.77), width=.009+rng()*.011;
      const f=[Math.cos(a),0,Math.sin(a)], s=[-f[2],0,f[0]];
      const n=unit([s[0]*.5,.86,s[2]*.5]);
      const color=mix(rgb(0x5b8343),rgb(0xb8bd70),rng()**1.4),low=tint(color,.72);
      const p=(t,k)=>[x+f[0]*lean*t*t+s[0]*width*k*(1-t*.78),h*t,z+f[2]*lean*t*t+s[2]*width*k*(1-t*.78)];
      const l=b.v(p(0,-1),n,low),r=b.v(p(0,1),n,low), m=b.v(p(.40,-1),n,color,.23),q=b.v(p(.40,1),n,color,.23);
      const t=b.v(p(.77,-1),n,tint(color,1.04),.61),u=b.v(p(.77,1),n,tint(color,1.07),.61),tip=b.v(p(1,0),n,tint(color,1.17),.95);
      b.quad(l,r,q,m);b.quad(m,q,u,t);b.tri(t,u,tip);
      if(seedHeads && i<3){
        const sh=h+.30+rng()*.24, c=mix(rgb(0xafa660),rgb(0xd4c188),rng());
        const end=[x+f[0]*lean*.7,sh,z+f[2]*lean*.7];
        b.quad(b.v([x-.007,0,z],n,low),b.v([x+.007,0,z],n,low),
          b.v([end[0]+.004,sh,end[2]],n,c,1.1),b.v([end[0]-.004,sh,end[2]],n,c,1.1));
        for(let k=0;k<7;k++){
          const side=k%2?1:-1,t=k/7,y=sh-.14+t*.14,dx=end[0]-.019+t*.019;
          b.tri(b.v([dx,y-.04,end[2]],n,c,1.1),b.v([dx+side*.022,y+.004,end[2]+.012],n,tint(c,1.1),1.15),
            b.v([dx+side*(.025+.013*(1-t)),y+.046,end[2]+.022],n,c,1.2));
        }
      }
    }
    return b.geometry();
  };
  const prototypes=[makeTuft(false),makeTuft(true)];
  for(let z=-60;z<60;z+=20)for(let x=-60;x<60;x+=20)for(let type=0;type<2;type++){
    const base=prototypes[type], g=new T.InstancedBufferGeometry();
    g.index=base.index;
    for(const key of Object.keys(base.attributes))g.setAttribute(key,base.attributes[key]);
    const pos=[],vars=[],near=Math.hypot(x+10,z)<36;
    const count=type?(near?245:95):(near?1870:800);
    for(let i=0;i<count;i++){
      const px=x+rng()*20,pz=z+rng()*20,y=ground(px,pz);
      pos.push(px,y-.013,pz,rng()*6.283);
      const patch=.84+.15*Math.sin(px*.6+pz*.48)+.16*Math.sin(px*.96-pz*.4);
      vars.push((.66+rng()*.79)*patch,.69+rng()*.7,.82+rng()*.29);
    }
    g.setAttribute('tuft',new T.InstancedBufferAttribute(new Float32Array(pos),4));
    g.setAttribute('variety',new T.InstancedBufferAttribute(new Float32Array(vars),3));g.instanceCount=count;
    g.boundingSphere=new T.Sphere(new T.Vector3(x+10,1,z+10),16);
    scene.add(new T.Mesh(g,mat));
    tiles.push({g,count,x:x+10,z:z+10});
  }
  return tiles;
}

function hills(scene,uniforms){
  const rng=random(89324), b=new Batch(), leaves=new Batch(), rings=5, steps=570;
  const hillHeights=(a,layer)=>{
    const n=layer+1;
    return (layer===0?5:9+layer*5.2) + Math.sin(a*5.0+n*5.2)*(2+layer*1.2) + Math.sin(a*9+n*1.9)*(1.9+layer*.64)
      + Math.cos(a*15.0+n)*(.9+layer*.56)+Math.sin(a*31+n*1.4)*1.0+Math.sin(a*52+n)*.53+Math.cos(a*94-n)*.22;
  };
  const palette=[0x688262,0x6d8b7c,0x779398,0x849da5,0x829ba9];
  // Distant ridges are individual shaded landforms all around the meadow.
  for(let k=0;k<rings;k++){
    const radius=80+k*23, start=b.pos.length/3,rows=13;
    for(let i=0;i<=steps;i++){
      const a=(i%steps)/steps*6.2831853,h=hillHeights(a,k);
      for(let j=0;j<rows;j++){
        const t=j/(rows-1),gully=Math.sin(a*(32+k*6)+Math.sin(a*11)*1.8+t*2);
        const rock=Math.sin(a*70+t*7+k)*.45+Math.sin(a*134+t*15)*.25+gully*.8;
        const r=radius-24+t*25+(1-t)*gully*5;
        const f=Math.sin(a*12+k)*.065+gully*.085+rock*.06;
        const col=tint(rgb(palette[k]),.77+t*.23+f);
        b.v([Math.sin(a)*r,-3+(h+3)*t+rock*Math.sin(t*Math.PI)*2.0,Math.cos(a)*r],unit([Math.sin(a)*.3,.87,Math.cos(a)*.3]),col);
        if(i&&j){const q=start+i*rows+j;b.quad(q-rows-1,q-1,q,q-rows);}
      }
    }
  }
  for(let i=0;i<1900;i++){
    const a=rng()*6.283,r=55+rng()*30,x=Math.sin(a)*r,z=Math.cos(a)*r;
    const base=ground(x,z)-.16,h=2+rng()*4.8;
    const col=mix(rgb(0x506b43),rgb(0x80935b),rng());
    const dx=Math.cos(a)*h*.030,dz=-Math.sin(a)*h*.030,normal=[-Math.sin(a),.45,-Math.cos(a)],bark=rgb(0x4e5848);
    b.quad(b.v([x-dx,base,z-dz],normal,bark),b.v([x+dx,base,z+dz],normal,bark),
      b.v([x+dx*.55,base+h*.70,z+dz*.55],normal,bark),b.v([x-dx*.55,base+h*.70,z-dz*.55],normal,bark));
    foliageCard(leaves,[x,base+h*.29,z],h*.44,h*.41,a+1.57,.10,tint(col,.73),normal,0);
    for(let j=0;j<4;j++){
      foliageCard(leaves,[x+(rng()-.5)*h*.32,base+h*.59+rng()*h*.18,z+(rng()-.5)*h*.32],
      h*(.33+rng()*.16),h*(.38+rng()*.12),a+1.57+rng()*.45,(rng()-.5)*.5,col,unit([Math.sin(a),.7,Math.cos(a)]),0);
    }
  }
  scene.add(new T.Mesh(b.geometry(),material(uniforms,'RIDGES')),new T.Mesh(leaves.geometry(),material(uniforms,'LEAVES')));
}
function stones(scene,uniforms){
  const b=new Batch(),rng=random(6551);
  for(let i=0;i<95;i++){
    const x=(rng()-.5)*99,z=(rng()-.5)*99,sz=.12+rng()**2*.94,start=b.pos.length/3;
    for(let y=0;y<5;y++)for(let j=0;j<8;j++){
      const a=j/8*6.283,lat=y/4*Math.PI,rough=.84+rng()*.24;
      const n=[Math.cos(a)*Math.sin(lat),Math.cos(lat),Math.sin(a)*Math.sin(lat)];
      const col=mix(rgb(0x828679),rgb(0xa3a497),rng()*.64);
      b.v([x+n[0]*sz*rough,ground(x,z)+n[1]*sz*.49,z+n[2]*sz*.78],n,col);
      if(y){const u=start+y*8+j,v=start+y*8+(j+1)%8;b.quad(u-8,v-8,v,u);}
    }
  }
  scene.add(new T.Mesh(b.geometry(),material(uniforms)));
}

const skyVert=`varying vec3 ray;void main(){ray=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`;
const skyFrag=`
varying vec3 ray;
uniform float sunlight;
uniform sampler2D clouds;
float cloud(vec2 uv){return texture2D(clouds,uv).r;}
void main(){
 vec3 d=normalize(ray);
 float h=max(0.,d.y);
 vec3 sky=mix(vec3(.80,.87,.89),vec3(.32,.64,.855),pow(clamp(h*1.48,0.,1.),.61));
 vec2 c=d.xz/(h+.078)*.086+vec2(.32,.43);
 float shape=cloud(c);
 float density=smoothstep(.52,.697,shape)*smoothstep(-.015,.10,h);
 float bright=clamp(.85+3.3*(shape-cloud(c+vec2(-.004,.001))),.64,1.);
 vec3 cloudColor=mix(vec3(.75,.80,.80),vec3(1.,.984,.918),bright);
 sky=mix(sky,cloudColor,density*.96);
 float sun=max(0.,dot(d,normalize(vec3(-.62,.62,.34))));
 sky+=vec3(.13,.095,.04)*pow(sun,8.);
 sky=mix(sky*vec3(.31,.40,.54),sky,sunlight);
 gl_FragColor=vec4(sky,1.);
}`;
function cloudsTexture(){
  const size=512, vals=new Float32Array(size*size),rng=random(5423);
  for(let f=4,weight=.51;f<=256;f*=2,weight*=.52){
    const grid=Float32Array.from({length:f*f},rng);
    for(let y=0;y<size;y++)for(let x=0;x<size;x++){
      let u=x/size*f,v=y/size*f;
      const i=u|0,j=v|0;u-=i;v-=j;u=u*u*(3-2*u);v=v*v*(3-2*v);
      const at=(a,b)=>grid[(b%f)*f+(a%f)];
      vals[y*size+x]+=weight*((at(i,j)*(1-u)+at(i+1,j)*u)*(1-v)+(at(i,j+1)*(1-u)+at(i+1,j+1)*u)*v);
    }
  }
  const image=Uint8Array.from(vals,v=>clamp(v*255,0,255));
  const tex=new T.DataTexture(image,size,size,T.RedFormat);
  tex.wrapS=tex.wrapT=T.RepeatWrapping;tex.magFilter=T.LinearFilter;tex.minFilter=T.LinearMipmapLinearFilter;tex.generateMipmaps=true;tex.needsUpdate=true;return tex;
}

export class Landscape {
  constructor(canvas,world){
    this.world=world;
    this.renderer=new T.WebGLRenderer({canvas,antialias:true,alpha:false,powerPreference:'high-performance'});
    this.renderer.setPixelRatio(Math.min(devicePixelRatio,1.45));
    this.scene=new T.Scene();this.camera=new T.PerspectiveCamera(62,1,.035,490);this.camera.rotation.order='YXZ';
    this.data=new Float32Array(64*64*4);
    this.records=new T.DataTexture(this.data,64,64,T.RGBAFormat,T.FloatType);this.records.needsUpdate=true;
    this.free=Array.from({length:2048},(_,i)=>2047-i);this.slots=new Map();
    this.shadowCanvas=document.createElement('canvas');this.shadowCanvas.width=this.shadowCanvas.height=1024;
    this.shadowMap=new T.CanvasTexture(this.shadowCanvas);this.shadowMap.flipY=false;
    this.uniforms={records:{value:this.records},leafMap:{value:leafTexture()},litter:{value:groundTexture()},shadows:{value:this.shadowMap},windTime:{value:0},sunlight:{value:1}};
    this.solid=material(this.uniforms);this.wood=material(this.uniforms,'SEGMENTS','BARK');this.leaf=material(this.uniforms,'SEGMENTS','LEAVES');
    this.tiles=new Map();this.dirty=new Set();
    this.sky=new T.Mesh(new T.SphereGeometry(360,36,18),new T.ShaderMaterial({vertexShader:skyVert,fragmentShader:skyFrag,side:T.BackSide,depthWrite:false,
      uniforms:{sunlight:this.uniforms.sunlight,clouds:{value:cloudsTexture()}}}));
    this.sky.renderOrder=-5; this.scene.add(this.sky,new T.Mesh(terrainGeometry(),material(this.uniforms,'TERRAIN')));
    hills(this.scene,this.uniforms);this.grassTiles=grasses(this.scene,this.uniforms);stones(this.scene,this.uniforms);
    for(const p of world.plants)this.change(p,'birth');
    this.flush();this.updateState();this.resize();
  }
  tile(p){return Math.floor(p.x/12)+','+Math.floor(p.z/12);}
  change(p,event){
    if(event==='birth' && !this.slots.has(p.id))this.slots.set(p.id,this.free.pop());
    if(event==='death'){this.free.push(this.slots.get(p.id));this.slots.delete(p.id);}
    this.dirty.add(this.tile(p));
    if(p.family==='alder')this.shadowDirty=true;
  }
  flush(){
    if(!this.dirty.size)return;
    for(const key of this.dirty){
      for(const m of this.tiles.get(key)||[]){this.scene.remove(m);m.geometry.dispose();}
      const solid=new Batch(),wood=new Batch(true),leaf=new Batch(true),meshes=[];
      for(const p of this.world.plants){
        if(this.tile(p)!==key)continue;
        solid.slot=wood.slot=leaf.slot=this.slots.get(p.id);
        if(p.family==='alder')treeMesh(wood,leaf,p);else flowerMesh(solid,p);
      }
      const [cx,cz]=key.split(',').map(Number);
      for(const [batch,mat] of [[solid,this.solid],[wood,this.wood],[leaf,this.leaf]]){
        if(!batch.pos.length)continue;
        const g=batch.geometry();g.boundingSphere=new T.Sphere(new T.Vector3(cx*12+6,5,cz*12+6),20);
        const m=new T.Mesh(g,mat);this.scene.add(m);meshes.push(m);
      }
      this.tiles.set(key,meshes);
    }
    this.dirty.clear();
    if(this.shadowDirty)this.paintShadows();
  }
  updateState(){
    for(const p of this.world.plants){
      const i=this.slots.get(p.id)*4;
      this.data[i]=p.x;this.data[i+1]=ground(p.x,p.z);this.data[i+2]=p.z;
      this.data[i+3]=maturity(p);this.data[i+64*32*4]=senescence(p);
    }
    this.records.needsUpdate=true;
  }
  paintShadows(){
    const ctx=this.shadowCanvas.getContext('2d');
    ctx.setTransform(2,0,0,2,0,0);ctx.fillStyle='white';ctx.fillRect(0,0,512,512);
    for(const p of this.world.plants){
      const m=maturity(p),x=(p.x+64)*4,z=(p.z+64)*4;
      if(p.family!=='alder'){
        for(const head of p.heads||[]){
          const px=x+(head[0]+head[1]*.60)*4*m,pz=z+(head[2]-head[1]*.30)*4*m;
          ctx.strokeStyle='rgba(35,35,35,.36)';ctx.lineWidth=.17;ctx.beginPath();ctx.moveTo(x,z);ctx.lineTo(px,pz);ctx.stroke();
          ctx.fillStyle='rgba(35,35,35,.46)';ctx.beginPath();ctx.ellipse(px,pz,.53*m,.30*m,-.42,0,Math.PI*2);ctx.fill();
        }
        continue;
      }
      for(const n of p.branches||[]){
        if(n.cut||n.depth!==3)continue;
        const px=x+(n.end[0]+n.end[1]*.60)*4*m,pz=z+(n.end[2]-n.end[1]*.30)*4*m,r=p.form.height*.68*m;
        const g=ctx.createRadialGradient(px,pz,0,px,pz,r);g.addColorStop(0,'rgba(15,15,15,.40)');g.addColorStop(1,'rgba(15,15,15,0)');
        ctx.fillStyle=g;ctx.fillRect(px-r,pz-r,r*2,r*2);
      }
    }
    this.shadowMap.needsUpdate=true;this.shadowDirty=false;this.shadowDay=this.world.days;
  }
  resize(){const w=innerWidth,h=innerHeight;this.renderer.setSize(w,h,false);this.camera.aspect=w/h;this.camera.updateProjectionMatrix();}
  render(time,light){
    if(this.shadowDay===undefined||this.world.days-this.shadowDay>1)this.paintShadows();
    const {x,z}=this.camera.position;
    if(!this.grassOrigin||Math.hypot(x-this.grassOrigin.x,z-this.grassOrigin.z)>2){
      this.grassOrigin={x,z};
      for(const tile of this.grassTiles){
        const d=Math.max(0,Math.hypot(tile.x-x,tile.z-z)-12);
        tile.g.instanceCount=Math.round(tile.count*clamp(1-d/65,.15,1)**1.9);
      }
    }
    this.uniforms.windTime.value=time;this.uniforms.sunlight.value=light;this.sky.position.copy(this.camera.position);this.renderer.render(this.scene,this.camera);
  }
}
