/* Genetic Garden — rendu des fleurs.
   Le GPU fait pousser les plantes. Deux textures lui suffisent :
   - uState : 4 texels par fleur (place, croissance, bouton, éclosion, fanaison…), rafraîchis à chaque image ;
   - uPlan  : le plan adulte de chaque fleur (tiges, feuilles, têtes), écrit une seule fois à sa naissance.
   Les tampons d'instances ne contiennent que des numéros de texels : recomposer les niveaux de détail ne coûte presque rien.
   Niveaux : 0 macro (étamines, fleurons, duvet), 1 proche (vrais pétales), 2 moyen (corolle redessinée par le shader), 3 lointain (touches de couleur). */
'use strict';
(function (GG) {
  const T = THREE, { CFG, TAU, clamp } = GG;
  const PER = 64, ROWS = Math.ceil((CFG.MAX_HERBS + 220) / PER), SLOTS = PER * ROWS, PW = 2048, PH = 1024;

  /* =====================================================================
     GLSL commun aux sommets : lire une fleur, la courber, trouver ses têtes
     ===================================================================== */
  const VERT = /* glsl */`
uniform highp sampler2D uState,uPlan;
uniform vec4 uLod;                  // distances des niveaux 0,1,2 ; w = taille angulaire d'un pixel
uniform float uTier;                // niveau dessiné par ce maillage (10 : aigrettes, niveaux 0 et 1 ensemble)
varying vec2 vF;                    // intervalle de trame gardé (fondu entre niveaux)
#define TAU 6.28318530718
#define NOWHERE vec4(2.0,2.0,2.0,1.0)
struct Herb{ vec3 pos; float rot,k,g,bud,open,wilt,seed,wither,row,phase,hi,H,vig,up,wd,dist,ld,gust,ang; vec2 dir; } hb;
struct Head{ vec3 o,a,u,w; float R,op,bud,wilt,rnd,rs,cb; } hd;
vec4 ggPl(int i){ return texelFetch(uPlan,ivec2(i&2047,i>>11),0); }

void herb(float slot){
  int s=int(slot+0.5); ivec2 o=ivec2((s&63)*4,s>>6);
  vec4 a=texelFetch(uState,o,0),b=texelFetch(uState,o+ivec2(1,0),0),c=texelFetch(uState,o+ivec2(2,0),0),d=texelFetch(uState,o+ivec2(3,0),0);
  hb.pos=a.xyz; hb.rot=a.w; hb.k=b.x; hb.g=b.y; hb.bud=b.z; hb.open=b.w; hb.wilt=c.x; hb.seed=c.y; hb.wither=c.z; hb.row=c.w; hb.phase=d.x; hb.hi=d.y; hb.vig=d.w;
  // à faible croissance (jeune pousse, rosette d'hiver) la tige est encore télescopée ; fanée, elle s'affaisse
  hb.wd=mix(0.22,1.0,smoothstep(0.1,0.62,hb.g)); hb.up=hb.wd*(1.0-0.6*smoothstep(0.45,1.0,hb.wither));
  hb.H=max(d.z*hb.k*hb.up,0.004); hb.dist=distance(uCam,hb.pos+vec3(0.0,hb.H*0.5,0.0));
  hb.ld=hb.dist*clamp(0.045/max(ggPheno(hb.row,6).z*hb.k,1e-4),1.0,3.0);      // distance « ressentie » par les têtes : les petites fleurs changent plus tôt de niveau
}
// le vent courbe la plante entière : un angle qui croît du pied vers la tête
float rowOf(float slot){ int s=int(slot+0.5); return texelFetch(uState,ivec2((s&63)*4+2,s>>6),0).w; }      // pour écarter au plus tôt les sommets superflus
void wind(){
  hb.gust=ggGust(hb.pos.xz);
  vec2 w=ggSway(hb.pos,mix(0.2,0.5,smoothstep(0.05,0.9,hb.H))*(1.0-0.5*hb.wither),hb.phase).xz;
  w+=vec2(cos(hb.phase*5.0),sin(hb.phase*5.0))*(1.55*hb.wither*hb.wither+0.28*(1.0-hb.vig)+0.16*uSnow+0.03);
  hb.ang=length(w); hb.dir=w/max(hb.ang,1e-5);
}
// choisit si ce niveau dessine la plante, et sa part de la trame de fondu
bool level(float d){
  vec4 c=projectionMatrix*viewMatrix*vec4(hb.pos+vec3(0.0,hb.H*0.5,0.0),1.0); float m=hb.H*0.8+0.3;
  if(hb.k<=0.0||abs(c.x)>c.w+m*projectionMatrix[0][0]||abs(c.y)>c.w+m*projectionMatrix[1][1]) return false;
  float f1=1.0-smoothstep(uLod.y-0.7,uLod.y+0.7,d), f2=1.0-smoothstep(uLod.z-2.0,uLod.z+2.0,hb.dist); vF=vec2(0.0,1.0);
#ifdef DEPTH
  return f2>0.5;
#else
  if(uTier>5.0){ vF.y=f1; return f1>0.0; }
  if(uTier<0.5) return d<uLod.x;
  if(uTier<1.5){ vF.y=f1; return d>=uLod.x&&f1>0.0; }
  if(uTier<2.5){ vF=vec2(f1,f2); return f1<1.0&&f2>0.0; }
  vF.x=f2; return f2<1.0;
#endif
}
bool tier(){ if(!level(hb.dist)) return false; wind(); return true; }
bool tierH(){ if(!level(hb.ld)) return false; wind(); return true; }
// direction du plan -> monde, à l'endroit où la tige est inclinée de th
vec3 turn(vec3 v, float th){
  float c=cos(hb.rot),s=sin(hb.rot); v.xz=vec2(v.x*c-v.z*s,v.x*s+v.z*c);
  float u=dot(v.xz,hb.dir),ct=cos(th),st=sin(th); vec2 q=v.xz+hb.dir*(u*ct+v.y*st-u); return vec3(q.x,v.y*ct-u*st,q.y);
}
// point du plan (tige) -> monde ; toutes les pièces passent par ici, donc tout reste attaché
vec3 plant(vec3 p, out float th){
  p*=vec3(hb.wd,hb.up,hb.wd)*hb.k; float c=cos(hb.rot),s=sin(hb.rot); p.xz=vec2(p.x*c-p.z*s,p.x*s+p.z*c);
  float y=max(p.y,0.0),f=min(y/hb.H,1.15);
  th=(hb.ang+hb.gust*0.1*sin(uTime*3.3+hb.phase*3.0+dot(p.xz,vec2(23.0,31.0))))*f;
  float ct=cos(th),st=sin(th),a=abs(th)>1e-3?st/th:1.0,b=abs(th)>1e-3?(1.0-ct)/th:th*0.5,u=dot(p.xz,hb.dir),al=y*b+u*ct;
  vec2 q=p.xz+hb.dir*(al-u); return hb.pos+vec3(q.x,y*a-u*st,q.y);
}
float fold(){ return mix(0.32,1.0,smoothstep(0.0,0.75,hb.bud)); }    // les rayons d'ombelle se déploient avec les boutons
vec3 perp(vec3 a){ vec3 r=abs(a.x)<0.9?vec3(1.0,0.0,0.0):vec3(0.0,0.0,1.0); return normalize(r-a*dot(a,r)); }

// lit une tête : h0 = place, taille ; h1 = axe, ordre d'éclosion ; h2 = attache, numéro de fleur + rayon du pédoncule
void head(vec4 h0, vec4 h1, vec4 h2){
  float th; hd.o=plant(mix(h2.xyz,h0.xyz,fold()),th); hd.rnd=ggHash1(dot(h0.xyz,vec3(127.1,311.7,74.7))+hb.phase); hd.rs=fract(h2.w)*0.01*hb.k;
  vec3 a=normalize(normalize(h1.xyz)-vec3(0.0,1.0,0.0)*(1.1*hb.wither+0.35*(1.0-hb.vig))), u=perp(a), w=cross(a,u); float r=hd.rnd*TAU,c=cos(r),s=sin(r);
  hd.a=turn(a,th); hd.u=turn(u*c+w*s,th); hd.w=turn(w*c-u*s,th);
  float at=max(h1.w,0.0); hd.R=ggPheno(hb.row,6).z*h0.w*hb.k*(1.0-0.25*hb.wither);
  hd.bud=smoothstep(0.0,0.25,hb.bud)*mix(0.35,1.0,hb.bud); hd.op=smoothstep(at*0.55,at*0.55+0.45,hb.open);
  float ny=ggPheno(hb.row,12).w; hd.op*=1.0-0.88*ny*smoothstep(0.15+0.3*hd.rnd,0.6+0.3*hd.rnd,uNight);
  hd.wilt=smoothstep(at*0.4,at*0.4+0.6,hb.wilt);
  float cs=ggPheno(hb.row,2).w, full=hd.R*(ggPheno(hb.row,0).w>10.5?0.11+0.24*cs:0.16+0.343*cs); hd.cb=full*hd.bud*mix(0.6,1.0,hd.op); hd.o-=hd.a*(full-hd.cb);
}
`;

  /* --- forme des pétales : la même pour les vrais pétales et pour les corolles redessinées --- */
  const PETAL = /* glsl */`
// demi-largeur le long du pétale — formule de GG.petalProfile (portrait.js), les bouts ronds un peu plus pleins
float petalW(float t, float tip){ return pow(max(sin(PI*pow(clamp(t,0.0,1.0),mix(0.62,0.86,tip))),0.0),mix(0.36,1.15,tip))*mix(1.0,0.94,tip); }
float petalHash(float rnd, float code){ return ggHash1(rnd*61.7+code*0.7313+0.17); }
// arc de cercle : (rayon, hauteur) après une longueur t, l'angle allant de a à b sur [0,1]
vec2 arc(float a, float b, float t){ float k=b-a; k=abs(k)<0.01?0.01:k; return vec2(sin(a+k*t)-sin(a),cos(a)-cos(a+k*t))/k; }
#define SPL 0.38
vec2 spine(vec3 th, float t){ return t<SPL?SPL*arc(th.x,th.y,t/SPL):SPL*arc(th.x,th.y,1.0)+(1.0-SPL)*arc(th.y,th.z,(t-SPL)/(1.0-SPL)); }
float slope(vec3 th, float t){ return t<SPL?mix(th.x,th.y,t/SPL):mix(th.y,th.z,(t-SPL)/(1.0-SPL)); }
// angles d'élévation (base, milieu, bout) : du fuseau fermé à la corolle épanouie. cup, curl : gènes ; o : éclosion ; w : flétrissement
vec3 petalAngles(float cup, float curl, float o, float w){
  vec3 C=vec3(0.55,1.5708,2.18), O=vec3(cup+mix(0.24,-0.8,smoothstep(0.2,1.15,cup)),cup+mix(0.03,0.2,smoothstep(0.2,1.15,cup)),cup+curl*0.85);
  float bell=smoothstep(0.5,1.15,cup); vec3 W=mix(O-vec3(0.2,0.75,1.6),mix(O,C,0.55),bell);
  return mix(C,mix(O,W,w),o);
}
`;

  /* =====================================================================
     GLSL commun aux fragments : couleurs et motifs
     ===================================================================== */
  const FRAG = PETAL + /* glsl */`
varying vec2 vF; uniform float uA2C;
void dither(){ if(vF.x>0.0||vF.y<1.0){ float n=ggIGN(gl_FragCoord.xy); if(n<vF.x||n>=vF.y) discard; } }
// bord net : couverture d'après la distance signée au contour (0 = bord)
float cover(float sd){ return clamp(0.5+sd/max(fwidth(sd),1e-5),0.0,1.0); }
void cut(float a){ if(a<(uA2C>0.5?0.06:0.5)) discard; }
vec4 finish(vec3 c, vec3 wp, float row, float hi, float a){ vec4 o=ggFinishPlant(c,wp,uGene>0.0?ggPheno(row,14).rgb:vec3(0.0),hi); o.a=a; return o; }
float line(float x, float w){ float a=max(fwidth(x),1e-5); return 1.0-smoothstep(w-a*0.5,w+a,x); }
/* comme ggLight, avec en plus sh2 : l'ombre que la fleur se porte à elle-même (trop fine pour la carte d'ombre) */
vec3 lit(vec3 alb, vec3 N, vec3 V, vec3 wp, float trans, vec3 tc, float ao, float gloss, float sh2){
  float sh=ggShadow(wp,N)*ggClouds(wp.xz)*sh2, nl=dot(N,uSunDir), dif=max((nl+0.12)/1.12,0.0), back=max((-nl+0.2)/1.2,0.0), thru=pow(max(dot(V,-uSunDir),0.0),5.0);
  vec3 amb=mix(uGroundCol,uSkyCol,N.y*0.5+0.5)*ao, H=normalize(V+uSunDir); vec3 c=alb*(uSunCol*dif*sh+amb)+tc*trans*(uSunCol*sh*(back*0.62+thru*0.75)+amb*0.22);
  float p=mix(12.0,120.0,gloss); return c+(uSunCol*sh*pow(max(dot(N,H),0.0),p)*(p+8.0)*0.02*max(nl,0.0)+uSkyCol*0.6*ao)*(0.04+0.5*pow(1.0-max(dot(N,V),0.0),5.0))*gloss;
}
vec3 soft(vec3 c){ return c*0.62/(1.0+0.9*dot(c,vec3(0.3,0.6,0.1))); }
vec3 dry(vec3 c, float k){ float l=dot(c,vec3(0.3,0.6,0.1)); return mix(c,vec3(0.165,0.118,0.066)*(0.35+1.3*sqrt(l)),k); }
/* contour d'un pétale : x en demi-largeurs, t le long ; q = demi-largeur / longueur. Rend la distance signée, en demi-largeurs. */
float petalEdge(float x, float t, float tip, float notch, float q){
  float w=petalW(t,tip); w=max(w,t<0.4?0.13:0.0);
  float one=exp(-x*x*11.0), teeth=0.5+0.5*cos(x*8.6), d=1.0-notch*mix(0.26*one,0.2*teeth,smoothstep(0.6,0.85,notch))-t;
  return min(w-abs(x),notch>0.01?d/max(q,0.08):9.0);
}
// taches et nervures, dessinées dans le repère du pétale ; rend la couleur, écrit le relief h et le trait v
vec3 petalPaint(float x, float t, float sd, float q, float seed, vec4 A4, vec4 B4, vec4 p4, vec4 p5, out float h, out float v){
  vec3 A=A4.rgb, B=mix(A,B4.rgb,0.35+0.65*p4.w); float m=B4.w, sc=p5.x, w=max(petalW(t,0.3),0.2), u=x/w;
  vec4 nz=textureLod(uNoise,vec2(x*q*0.9+seed*7.0,t*0.35+seed*3.0),0.0); float wob=(nz.r-0.5);
  // nervures naturelles, toujours là : un éventail fin qui se ramifie
  float f=u*mix(2.6,8.0,smoothstep(0.08,0.45,q))+wob*0.5, e1=abs(fract(f)-0.5), e2=abs(fract(f*2.0+0.5)-0.5), b2=smoothstep(0.35,0.7,t);
  float far=smoothstep(0.07,0.3,fwidth(f)); v=(1.0-far)*(smoothstep(0.17,0.0,e1)*(1.0-0.5*t)+0.6*b2*smoothstep(0.15,0.0,e2)*(1.0-t*0.6));
  h=(1.0-far)*(sin((fract(f)-0.5)*6.28318)*(1.0-0.45*t)+0.5*b2*sin((fract(f*2.0+0.5)-0.5)*6.28318))*(0.4+0.6*smoothstep(1.0,0.5,abs(u)));
  vec3 c=mix(A*vec3(0.74,0.72,0.76),A,smoothstep(0.0,0.42,t)); c=mix(c,c*1.06+0.012,smoothstep(0.55,1.0,t)); c*=1.0-0.1*v;
  if(m>0.5&&m<1.5) c=mix(B,c,smoothstep(0.03,0.46+0.5*sc,t+wob*0.16+0.05*v));                                              // dégradé
  else if(m<2.5&&m>1.5){ float e=0.24+0.3*sc, r=t+wob*0.1+0.028*sin(u*17.0+seed*9.0); c=mix(B*mix(0.8,1.0,smoothstep(0.0,e,t)),c,smoothstep(e-0.03,e+0.03,r)); c=mix(c,mix(A,vec3(1.0),0.35),0.25*smoothstep(0.1,0.0,abs(r-e-0.055))); }   // œil, cerné d'un halo clair
  else if(m<3.5&&m>2.5){ float bw=0.13+0.26*sc; c=mix(B,c,smoothstep(bw*0.45,bw,min(sd,(1.0-t)/max(q,0.1))+wob*0.16+0.1*smoothstep(0.5,0.0,t))); }   // liseré
  else if(m<4.5&&m>3.5){ float n=2.0+floor(2.5*sc+0.5), g=u*n*0.5+wob*0.35*t, g1=abs(fract(g+0.5)-0.5), g2=abs(fract(g*2.0+0.5)-0.5), k=mix(0.17,0.045,t);
    float s=max(line(g1,k),line(g2,k*0.8)*smoothstep(0.38,0.6,t+0.1*wob))*smoothstep(1.02,0.82,t); s=max(s,smoothstep(0.2,0.04,t)); c=mix(c,B,s); }      // nervures teintées
  else if(m>4.5){ float cs=mix(0.17,0.085,sc); vec2 g=vec2(x*q,t*0.8)/cs; g.x+=0.5*mod(floor(g.y),2.0); vec2 id=floor(g), r=fract(sin(vec2(dot(id,vec2(127.1,311.7)),dot(id,vec2(269.5,183.3)))+seed*40.0)*43758.5453);
    float R=(0.13+0.2*r.y)*smoothstep(1.05,0.6,t+0.35*r.x)*step(0.08,t), d=length((fract(g)-0.5-0.32*(r-0.5))*vec2(1.0,0.8)); float s=1.0-smoothstep(R*0.72,R*0.72+max(fwidth(d),0.05),d); s*=step(0.02,R); c=mix(c,B,s); c=mix(c,mix(A,vec3(1.0),0.25),0.35*smoothstep(R*1.7,R,d)*(1.0-s)); }   // mouchetures, auréolées
  c*=0.95+0.1*nz.g; return c;
}
// lumière d'un pétale : diffuse douce, lumière traversante colorée, velours rasant, lueur nocturne
vec3 petalLight(vec3 c, vec3 N, vec3 V, vec3 wp, float ao, float thin, float v, float glow, float t, float ph, float sh2){
  vec3 alb=c*0.52/(1.0+1.2*dot(c,vec3(0.3,0.6,0.1))), tc=c*c/(max(c.r,max(c.g,c.b))+0.12)*0.8; float nv=max(dot(N,V),0.0);
  vec3 o=lit(alb,N,V,wp,0.66*thin*(1.0-0.42*v),tc,ao,0.12,sh2);
  o+=(c*0.4+0.08)*pow(1.0-nv,3.5)*(uSkyCol*0.5+uSunCol*0.045)*ao;
  if(glow>0.001) o+=glow*uNight*(c*c*0.5+c*0.24)*(0.2+0.85*exp(-t*3.6)+0.5*v*(1.0-0.5*t)+0.5*pow(1.0-nv,2.0)+0.22*smoothstep(0.7,1.0,t))*(0.88+0.12*sin(uTime*0.9+ph*6.0));
  return o;
}
`;

  /* =====================================================================
     Tiges
     ===================================================================== */
  const STEM_V = /* glsl */`
attribute float aI; varying vec3 vW,vN; varying vec2 vS; flat varying vec4 vR;
void main(){
  int i=int(aI+0.5); vec4 a=ggPl(i),b=ggPl(i+1),c=ggPl(i+2),d=ggPl(i+3); herb(floor(c.w)); if(!tier()){ gl_Position=NOWHERE; return; }
  float t=position.y,t2=t*t,t3=t2*t; vec3 p=(2.0*t3-3.0*t2+1.0)*a.xyz+(t3-2.0*t2+t)*b.xyz+(3.0*t2-2.0*t3)*c.xyz+(t3-t2)*d.xyz;
  vec3 q=(6.0*t2-6.0*t)*(a.xyz-c.xyz)+(3.0*t2-4.0*t+1.0)*b.xyz+(3.0*t2-2.0*t)*d.xyz;
  bool ray=d.w>0.5&&d.w<1.5; if(ray) p=mix(a.xyz,p,fold());
  float th; vec3 w=plant(p,th), D=normalize(turn(q*vec3(hb.wd,hb.up,hb.wd)+vec3(0.0,1e-5,0.0),th)), ch=turn(c.xyz-a.xyz,0.0); vec3 ref=abs(ch.z)>0.75*length(ch)?vec3(1.0,0.0,0.0):vec3(0.0,0.0,1.0);
  float r=mix(a.w,b.w,t)*0.6*hb.k*(1.0-0.45*hb.wither)*(d.w<0.5?1.0+0.7*exp(-t*16.0):ray?0.72:1.0); if(d.w>1.5&&d.w<2.5) r*=smoothstep(0.0,0.3,hb.bud); else if(d.w>0.5) r*=smoothstep(0.2,0.45,hb.g);
  float px=uLod.w*hb.dist*0.5; vec3 N;
  if(uTier>2.5){ N=normalize(cross(D,uCam-w)); r=max(r,px*0.6)*position.x; w+=N*r; N=normalize(uCam-w); vS=vec2(0.5,t); }
  else{ vec3 X=normalize(cross(D,ref)),Y=cross(X,D); float f=position.x*TAU; N=X*cos(f)+Y*sin(f); w+=N*max(r,r>0.0?px*(ray?0.3:0.6):0.0); vS=vec2(position.x,t); }
  vW=w; vN=N; vR=vec4(hb.row,hb.wither,hb.hi,hb.phase+a.x*90.0); gl_Position=projectionMatrix*viewMatrix*vec4(w,1.0);
}`;
  const STEM_F = FRAG + /* glsl */`
uniform float uTier; varying vec3 vW,vN; varying vec2 vS; flat varying vec4 vR;
void main(){
  dither(); vec4 s=ggPheno(vR.x,12); vec3 c=s.rgb*vec3(0.62,0.80,0.34)*(uTier>2.5?0.6:1.0), V=normalize(cameraPosition-vW), N=normalize(vN); if(!gl_FrontFacing) N=-N;
  float rib=sin(vS.x*6.28318*5.0), n=texture2D(uNoise,vec2(vS.x*0.5+vR.w,vS.y*1.7)).g; c=mix(c,c*vec3(1.7,0.72,0.8),0.5*smoothstep(0.7,0.2,vS.y+0.5*n)*fract(vR.w*3.7)); c*=0.86+0.28*n+0.06*rib;
  c=dry(c,clamp(vR.y*1.7,0.0,0.94)); float nv=max(dot(N,V),0.0);
  vec3 o=ggLight(c,N,V,vW,0.22,c*vec3(1.3,1.35,0.6),mix(0.5,1.0,smoothstep(0.0,0.14,vS.y)),0.18); o+=(c*1.1+vec3(0.014,0.016,0.008))*pow(1.0-nv,3.0)*(uSkyCol*0.4+uSunCol*0.07);   // duvet à contre-jour
  o=mix(o,vec3(0.85,0.9,1.0)*(uSkyCol+uSunCol*0.18),uSnow*0.55*smoothstep(0.3,0.9,N.y)); gl_FragColor=finish(o,vW,vR.x,vR.z,1.0);
}`;

  /* =====================================================================
     Feuilles
     ===================================================================== */
  const LEAF_V = /* glsl */`
attribute float aI; varying vec3 vW,vN,vT; varying vec2 vX; flat varying vec4 vR,vL;
vec3 lb,er,ey,es; float e0,e1,len,W,fo,un,hs;
vec3 leaf(float x, float t){
  float k=e1-e0; k=abs(k)<0.01?0.01:k; vec2 q=vec2(sin(e0+k*t)-sin(e0),cos(e0)-cos(e0+k*t))/k*len; float a=e0+k*t, f=fo*(1.0-0.45*t), xn=x/max(W,1e-5);
  float h=abs(x)*sin(f)+un*W*(sin(t*13.0+hs*20.0+xn*1.3)*xn*xn+0.35*sin(t*7.0+hs*9.0)*xn); vec2 n=vec2(-sin(a),cos(a));
  return lb+er*(q.x+n.x*h)+ey*(q.y+n.y*h)+es*x*cos(f);
}
void main(){
  int i=int(aI+0.5); vec4 a=ggPl(i),b=ggPl(i+1); herb(b.w); if(!tier()){ gl_Position=NOWHERE; return; }
  float lw=ggPheno(hb.row,8).w, g=hb.g, at=max(b.z,0.0); vec4 p9=ggPheno(hb.row,9); bool coty=b.z<-0.5; hs=ggHash1(dot(a.xyz,vec3(91.7,37.3,51.1))+b.x*3.7);
  float gr=coty?smoothstep(0.0,0.05,g)*(1.0-smoothstep(0.2,0.4,g)):smoothstep(at-0.03,at+0.24,g); if(gr<=0.0){ gl_Position=NOWHERE; return; }
  bool ros=a.y<0.012; float lin=1.0-smoothstep(0.12,0.3,lw), juv=1.0-smoothstep(0.12,0.5,g), w=hb.wither, hw=coty?0.3:min(0.6,lw*0.5); hw=mix(hw,max(hw,0.2),juv*0.7);
  len=a.w*hb.k*gr*(1.0-0.22*w); W=len*hw*(1.0-0.5*w);
  float fl=hb.gust*sin(uTime*4.6+hb.phase*7.0+hs*40.0)*0.16;
  e0=b.y+0.3+fl-0.8*w-0.35*(1.0-hb.vig); if(ros&&!coty) e0=mix(min(e0,0.42),e0,smoothstep(0.2,0.5,g));          // rosette plaquée au sol en hiver
  e1=e0-mix(0.6,1.35,hs)*mix(1.0,1.15,lin)*(ros?1.0:0.85)-1.3*w-0.3*uSnow; fo=mix(0.5,0.22,smoothstep(0.1,0.7,lw))+0.7*w; un=(0.05+0.16*smoothstep(0.3,0.9,lw)*hs)*(1.0-lin)+0.25*w;
  float th; lb=plant(a.xyz,th); er=turn(vec3(cos(b.x),0.0,sin(b.x)),th); ey=turn(vec3(0.0,1.0,0.0),th); es=cross(ey,er);
  // l'enveloppe du limbe déborde d'une demi-maille : le contour exact est découpé au pixel
  float t=position.y, dl=position.z, tb=clamp(t+(t<0.42?dl:-dl),0.0,1.0), env=lin>0.5?1.0:min(1.0,0.12+1.05*pow(max(sin(PI*pow(tb,0.75)),0.0),0.6)); float x=position.x*W*env, ex=W*0.03+1e-5;
  vec3 P=leaf(x,t),px=leaf(x+ex,t),pt=leaf(x,t+0.02); vec3 N=normalize(cross(pt-P,px-P)); vT=normalize(px-P);
  if(ros){ float y=ggHeight(P.xz)+0.004+0.012*hs; P.y=max(P.y,y); }
#ifdef DEPTH
  P=mix(leaf(0.0,t),P,p9.y>0.5?0.5:0.8);
#endif
  vW=P; vN=N; vX=vec2(position.x*env,t); vR=vec4(hb.row,hs,hb.hi,w); vL=vec4(hw,coty?1.0:juv,(ros?0.2:0.12)*(1.0-lin),hb.vig); gl_Position=projectionMatrix*viewMatrix*vec4(P,1.0);
}`;
  const LEAF_F = FRAG + /* glsl */`
varying vec3 vW,vN,vT; varying vec2 vX; flat varying vec4 vR,vL;
void main(){
  dither(); float row=vR.x, x=abs(vX.x), t=vX.y, q=vL.x, juv=vL.y, pet=vL.z; vec4 p7=ggPheno(row,7),p8=ggPheno(row,8),p9=ggPheno(row,9); float lin=1.0-smoothstep(0.12,0.3,p8.w);
  // silhouette : profil, lobes couchés vers la pointe, dents, pétiole
  float tb=(t-pet)/(1.0-pet), k=mix(mix(0.7,1.25,p9.x),0.32+0.25*p9.x,lin), lob=p9.y*(1.0-smoothstep(0.55,0.9,juv)), np=(lob-1.0)*0.5;
  float s=clamp(tb-x*q*0.75,0.0,1.0), wb=pow(max(sin(PI*pow(clamp(tb,0.0,1.0),0.75)),0.0),k), w=wb, vein=0.0, fd=1.0-smoothstep(0.2,0.55,fwidth(tb)*max(np*2.0,1.0));
  if(np>0.5){ float c=0.5-0.5*cos(6.28318*s*(np+0.62)+0.5); float dp=(0.62+0.24*p9.z)*fd; w*=mix(1.0,mix(1.0-dp,1.06,smoothstep(0.02,0.8,c)),smoothstep(0.98,0.8,tb)); }
  float nt=mix(9.0,17.0,1.0-lin)*(np>0.5?1.7:1.0), sw=fract(s*nt), ft=1.0-smoothstep(0.2,0.5,fwidth(s*nt)); w*=1.0-(0.15*p9.z*(1.0-juv*0.7))*(1.0-lin*0.8)*(sw*ft+0.5*(1.0-ft));
  w=max(w,tb<0.5?0.03/max(q,0.03):0.0); float a=cover(w-x); cut(a);
  // nervures : une centrale, des latérales vers les lobes ; parallèles si la feuille est linéaire
  float mid=line(x*q,0.007+0.014*(1.0-t)), nv=np>0.5?np+0.62:6.5, sv=(tb-x*q*0.75)*nv+(np>0.5?0.08:0.0), sd=abs(fract(sv)-0.5), lat=line(sd,0.035)*smoothstep(1.0,0.6,x/max(w,0.05))*(1.0-smoothstep(0.15,0.4,fwidth(sv)));
  float par=smoothstep(0.32,0.5,abs(fract(vX.x*5.0)-0.5))*(1.0-smoothstep(0.15,0.4,fwidth(vX.x*5.0))); vein=max(mid,mix(lat,par*0.5,lin));
  vec4 nz=texture2D(uNoise,vec2(vX.x*q*1.6+vR.y*5.0,t*1.3)); vec3 c=mix(p7.rgb,vec3(dot(p7.rgb,vec3(0.35,0.55,0.1)))*vec3(0.92,1.06,0.36),0.5)*vec3(0.62,0.6,0.38); c=mix(c,c*vec3(1.25,1.2,0.85),0.5*juv+0.25*(vR.y-0.5)); c*=0.82+0.36*nz.g;
  if(p9.w>0.02&&juv<0.9){ float e=x/max(w,0.05)+0.5*(nz.g-0.5)+0.35*(nz.r-0.5); c=mix(c,vec3(0.62,0.62,0.38),smoothstep(1.02-0.75*p9.w,1.12-0.75*p9.w,e)*0.85); }      // panachure : marge crème
  float au=smoothstep(0.5,0.72,uYear)*(1.0-smoothstep(0.86,0.97,uYear))*(1.0-ggPheno(row,15).z)*smoothstep(0.15,0.7,vR.y+0.3*nz.g); c=mix(c,p8.rgb*0.55,au*0.75);
  c=mix(c,vec3(0.36,0.33,0.07),0.7*(1.0-vL.w)*smoothstep(0.2,0.8,nz.r+0.4*t)); c=mix(c,c*1.35+vec3(0.02,0.03,0.005),vein*0.7);
  float br=clamp(vR.w*2.2-0.55*(1.0-t)-0.5*nz.r,0.0,1.0); c=dry(c,br*0.95);
  float cell=texture2D(uNoise,vec2(vX.x*q,t)*vec2(5.0,5.0)).b; c*=0.9+0.2*cell; vec3 V=normalize(cameraPosition-vW), N=normalize(vN); bool top=gl_FrontFacing; if(!top) N=-N;
  { vec3 X=normalize(vT), Y=cross(normalize(vN),X); float up=top?1.0:-1.0, sg=vX.x<0.0?-1.0:1.0, wv=sin((fract(sv)-0.5)*6.28318)*(1.0-smoothstep(0.15,0.4,fwidth(sv)))*(1.0-lin); N=normalize(N+up*(0.30*wv*(Y*-0.8+X*sg*0.55)+X*lin*0.3*sin((fract(vX.x*5.0)-0.5)*6.28318)+X*sg*0.5*smoothstep(0.1,0.0,x*q)*(1.0-lin*0.5))+(X*(nz.r-0.5)+Y*(nz.g-0.5))*(0.35+1.6*br)); } if(!top) c=mix(c,c*0.85+vec3(0.03,0.045,0.03),0.6);
  float ao=mix(0.42,1.0,smoothstep(0.0,0.4,t)); vec3 o=ggLight(c,N,V,vW,0.44*(1.0-0.6*vein)*(1.0-0.5*br),c*vec3(1.45,1.6,0.45)+vec3(0.005,0.012,0.0),ao,(top?0.3:0.12)*(1.0-br));
  o=mix(o,vec3(0.86,0.91,1.0)*(uSkyCol+uSunCol*0.2),uSnow*0.75*smoothstep(0.35,0.8,N.y*(top?1.0:0.0)+0.5*(nz.r-0.5))); gl_FragColor=finish(o,vW,row,vR.z,a);
}`;

  /* =====================================================================
     Pétales et sépales (niveaux 0 et 1)
     ===================================================================== */
  const CORE = /* glsl */`
// profil du cœur : v dans [0,0.4] réceptacle vert, [0.4,1] dôme ou capsule. Rend (rayon, hauteur).
float cR,cH,cB,cap,btn;
void coreSize(){ vec4 p2=ggPheno(hb.row,2); float R=hd.R*hd.bud, sh=ggPheno(hb.row,5).z, pap=ggPheno(hb.row,15).w, s=smoothstep(0.0,0.8,hb.seed); btn=1.0-smoothstep(1.0,4.0,ggPheno(hb.row,5).w); cap=s*(1.0-pap)*(1.0-btn); btn*=s*(1.0-pap); float o=smoothstep(0.0,0.7,hd.op);
  cR=R*mix(min(p2.w,0.1),p2.w,max(o,s))*0.98; cH=cR*mix(0.14,1.15,sh); cB=hd.cb; cR=mix(cR,max(cR*0.8,R*0.27),cap); cH=mix(cH,max(cH,R*0.62),cap); cH=mix(cH,max(cH*1.25,cR*0.75),btn); cR=mix(cR,R*0.13,s*pap); cH=mix(cH,R*0.13,s*pap); }
vec2 coreP(float v){ if(v<0.4){ float t=v/0.4; return vec2(mix(hd.rs,cR*mix(1.04,0.8,cap),pow(t,0.7)),-cB*(1.0-t)*(1.0-0.3*t)); }
  float t=(v-0.4)/0.6, b=t*1.5708; vec2 d=vec2(cR*cos(b),cH*sin(b)); vec2 c=vec2(cR*mix(0.8,1.0,sin(t*2.6))*(1.0-smoothstep(0.72,1.0,t)*0.55),cH*t); return mix(d,t>0.985?vec2(0.0,cH*0.97):c,cap); }
`;
  const PETAL_V = PETAL + CORE + /* glsl */`
attribute vec2 aI; varying vec3 vW,vN,vT,vH,vX; flat varying vec4 vR,vS,vK,vC; flat varying vec3 vU;
vec3 an; float L,W,r0,imb,ru,sd,o1,cx,tw,ph;
vec3 pt(float x, float t, vec2 q, float a){
  float r=r0+q.x*L, xn=x/max(W,1e-6), st=mix(1.0,smoothstep(0.55,0.96,sin(a)),o1), k=st/max(r,0.05*L)+cx*(1.0-st)/W, g=clamp(x*k,-2.7,2.7);
  float sx=sin(g)/k, h=(1.0-cos(g))/k; vec2 n=normalize(mix(vec2(-1.0,0.0),vec2(-sin(a),cos(a)),o1)); h+=xn*W*imb*(1.0-st)-xn*r*0.16*st;
  h+=ru*W*(0.30*sin(t*17.0+sd*21.0+xn*2.2)*abs(xn)*xn*xn*sign(xn)+0.13*sin(xn*6.5+sd*12.0+t*3.0)*t)*smoothstep(0.08,0.6,t);
  vec2 rz=vec2(r,q.y*L)+n*h; float f=ph+tw*t, c=cos(f), s=sin(f); vec3 eR=hd.u*c+hd.w*s, eT=hd.w*c-hd.u*s; return eR*rz.x+eT*sx+hd.a*rz.y;
}
void main(){
  int i=int(aI.x+0.5); vec4 h2=ggPl(i+2); herb(floor(h2.w)); if(!tierH()||hb.bud<=0.0){ gl_Position=NOWHERE; return; } head(ggPl(i),ggPl(i+1),h2);
  vec4 p2=ggPheno(hb.row,2),p3=ggPheno(hb.row,3),p4=ggPheno(hb.row,4),p6=ggPheno(hb.row,6); float n=ggPheno(hb.row,0).w, pap=ggPheno(hb.row,15).w;
  float code=aI.y; bool sep=code>255.5; float k=sep?0.0:floor(code/32.0), j=code-(sep?256.0:k*32.0), m=sep?(n>10.5?8.0:5.0):max(3.0,floor(n*(1.0-0.12*k)+0.5));
  sd=petalHash(hd.rnd,code); float s2=fract(sd*7.31+0.37), wide=smoothstep(0.55,1.2,p3.y*m/6.0), R=hd.R*hd.bud, wl=hd.wilt, fall=0.0, tilt=0.0;
  float tip=p3.z, t=position.y;
  if(!sep){
    o1=smoothstep(0.0,1.0,clamp(hd.op*1.45-0.4*k/max(p6.y,1.0)-0.06*sd,0.0,1.0)); float th1=0.3+0.6*sd; float lim=smoothstep(0.0,th1,wl); fall=(wl-th1)/0.1;
    float cup=p4.y+0.25*k+(sd-0.5)*0.13+mod(j,2.0)*0.13*wide*(1.0-smoothstep(0.7,1.2,p4.y))+hb.gust*0.05*sin(uTime*5.0+sd*30.0);
    an=petalAngles(min(cup,1.45),p4.x+(s2-0.5)*0.22,o1,lim); an-=vec3(0.0,0.05,0.1)*uSnow;
    float L0=R*p3.x*(1.0-0.2*k)*(0.95+0.1*s2); L=L0*mix(0.6,1.0,o1)*(1.0-0.2*lim); W=min(L0*p3.y*0.5,L0*0.62)*(1.0-0.5*lim)*mix(0.9,1.0,o1); r0=R*p2.w*0.5*o1; imb=0.13+0.05*wide; ru=(p4.z+0.55*lim)*o1; cx=0.3+0.25*max(p4.x,0.0); tw=(1.0-o1)*0.95;
    ph=(j+0.5*k)/m*TAU+(sd-0.5)*0.1;
  }else{                                                      // sépales : ils gainent le bouton, puis s'étalent sous la corolle
    o1=smoothstep(0.05,0.8,hd.op); float so=clamp(p4.y,-0.4,1.2)*0.8-0.42-1.3*max(hb.seed*pap,0.0); coreSize(); float hy=length(vec2(cR,cB)), sl=atan(cB,cR), sg=smoothstep(0.1,0.9,hb.seed); an=mix(vec3(1.0,1.58,2.06),vec3(sl+0.3,mix(sl,so,0.75)-0.12,so-0.15-0.5*sg),o1); tip=0.85;
    float L0=R*(n>10.5?0.36:0.42)*(0.92+0.16*sd); L=mix(L0*1.25,hy+L0*0.62*(1.0-0.35*sg),o1); W=mix(L0*(n>10.5?0.34:0.42),max(L0*0.32,PI*cR/m*1.2),o1); r0=mix(cR*0.96,hd.rs*0.9,o1); imb=0.1; ru=0.08; cx=0.5; tw=0.0; ph=(j+0.5)/m*TAU;
  }
  if(L<1e-5||W<1e-6){ gl_Position=NOWHERE; return; }
  float dl=position.z, tm=pow(0.5,1.0/mix(0.62,0.86,tip)), env=min(1.02,max(petalW(t<tm?min(t+dl,tm):max(t-dl,tm),tip),t<0.4?0.14:0.0)+0.015), x=position.x*W*env, ex=W*0.04, t2=t>0.97?t-0.03:t+0.03;
  float gp=9.0; if(!sep){ gp=PI*(r0+spine(an,t).x*L)/m/W; env=max(env,gp*1.12*(1.0-smoothstep(0.42,0.76,t-dl))*smoothstep(0.65,1.05,p4.y)*o1); x=position.x*W*env; }
  vec2 q=spine(an,t), q2=spine(an,t2); float a=slope(an,t); vec3 P=pt(x,t,q,a), X=pt(x+ex,t,q,a), Q=pt(x,t2,q2,slope(an,t2)); vec3 N=normalize(cross((Q-P)*(t2>t?1.0:-1.0),X-P)); vT=normalize(X-P);
  vec3 w=hd.o+P; float gd=0.0; if(sep) w-=hd.a*(cB*mix(0.12,1.02,o1)+o1*R*0.02);
  if(fall>0.0){                                                // le pétale se détache, tournoie, se pose, puis s'efface
    float f=min(fall,1.0), e=f*f*(1.6-0.6*f), y0=hd.o.y; vec3 c=pt(0.0,0.5,spine(an,0.5),slope(an,0.5)); vec2 dr=uWind.xy*(0.05+0.35*uWind.z)*(0.4+s2)+vec2(cos(sd*40.0),sin(sd*40.0))*0.05; vec3 g=hd.o+c; g.xz+=dr*(y0-hb.pos.y+0.1)*2.2*f+0.03*sin(f*vec2(11.0,9.0)+sd*9.0); float gy=ggHeight(g.xz)+0.006+0.012*s2; g.y=mix(g.y,gy,e);
    vec3 ax=normalize(vec3(sd-0.5,0.35,s2-0.5)); float an2=f*(4.0+5.0*s2), ca=cos(an2), sa=sin(an2); vec3 d=P-c; d=d*ca+cross(ax,d)*sa+ax*dot(ax,d)*(1.0-ca); N=N*ca+cross(ax,N)*sa+ax*dot(ax,N)*(1.0-ca);
    d.y*=mix(1.0,0.22,smoothstep(0.6,1.0,f)); d*=(1.0-smoothstep(2.0,5.5,fall))*smoothstep(0.0,0.35,hb.bud); w=g+d; gd=f;
  }
  vH=vec3(dot(P,hd.u),dot(P,hd.w),dot(P,hd.a))/max(hd.R,1e-5); vU=vec3(dot(uSunDir,hd.u),dot(uSunDir,hd.w),dot(uSunDir,hd.a)); vec2 rim=(vec2(r0,0.0)+spine(an,0.86)*L)/max(hd.R,1e-5); vC=vec4(p2.w*0.95*o1,p2.w*(0.1+0.8*ggPheno(hb.row,5).z)*o1,rim.x,fall>0.0?-9.0:rim.y);
  vW=w; vN=N; vX=vec3(position.x*env,t,gp); vR=vec4(hb.row,sd,hb.hi,sep?max(hb.wither,hb.seed*0.85):max(max(wl*1.05,hb.wither),fall>0.0?0.75:0.0)); vS=vec4(sep?9.0:k,W/max(L,1e-5),o1,gd); vK=vec4(p6.y,hd.R,hb.phase+hd.rnd,mod(j,2.0)); gl_Position=projectionMatrix*viewMatrix*vec4(w,1.0);
}`;
  const PETAL_F = FRAG + /* glsl */`
varying vec3 vW,vN,vT,vH,vX; flat varying vec4 vR,vS,vK,vC; flat varying vec3 vU;
// ombres de la fleur sur elle-même : le cœur (une sphère) et le bord opposé de la corolle (un cercle à hauteur vC.w)
float selfShadow(){
  if(vC.w<-5.0) return 1.0; vec3 c=vec3(0.0,0.0,vC.y*0.4)-vH; float b=dot(c,vU), d=sqrt(max(dot(c,c)-b*b,0.0)), s=1.0-0.6*(1.0-smoothstep(vC.x*0.55,vC.x*1.25+0.02,d))*smoothstep(0.0,0.1,b);
  float k=max(dot(vU.xy,vU.xy),0.004), h=dot(vH.xy,vU.xy), q=max(h*h-k*(dot(vH.xy,vH.xy)-vC.z*vC.z),0.0), l=(-h+sqrt(q))/k, z=vH.z+l*vU.z; s*=mix(1.0,mix(0.5,1.0,smoothstep(vC.w-0.14,vC.w+0.06,z)),smoothstep(0.02,0.2,l)*smoothstep(0.02,0.15,vC.w));
  return s;
}
void main(){
  dither(); float x=vX.x,t=vX.y,row=vR.x,seed=vR.y,q=vS.y; bool top=gl_FrontFacing; vec3 V=normalize(cameraPosition-vW), N=normalize(vN), X=normalize(vT); if(!top) N=-N;
  if(vS.x>8.5){                                                // sépale
    float sd=petalW(t,0.85)-abs(x); sd=max(sd,t<0.3?0.55-abs(x):-1.0); float a=cover(sd); cut(a); vec3 c=mix(ggPheno(row,12).rgb,ggPheno(row,7).rgb,0.5)*vec3(0.72,0.76,0.38); float n=texture2D(uNoise,vec2(x*0.3+seed*5.0,t*0.7)).g, m=line(abs(x),0.06), v=smoothstep(0.35,0.5,abs(fract(x*2.6)-0.5));
    c*=0.75+0.45*n; c=mix(c,c*1.4,0.5*m+0.18*v); c=mix(c,c*vec3(1.6,0.75,0.8),0.35*smoothstep(0.6,1.0,t)); c=dry(c,clamp(vR.w*1.5-0.3*(1.0-t),0.0,0.92)); N=normalize(N+X*0.3*sin((fract(x*2.6)-0.5)*6.28318));
    vec3 o=ggLight(c,N,V,vW,0.35,c*vec3(1.4,1.6,0.5),mix(0.55,1.0,t),0.16); o+=(c+0.02)*pow(1.0-max(dot(N,V),0.0),3.0)*(uSkyCol*0.35+uSunCol*0.05); gl_FragColor=finish(o,vW,row,vR.z,a); return;
  }
  vec4 p0=ggPheno(row,0),p1=ggPheno(row,1),p3=ggPheno(row,3),p4=ggPheno(row,4),p5=ggPheno(row,5);
  float sd=petalEdge(x,t,p3.z,p3.w,q), g=vX.z, bell=smoothstep(0.65,1.05,p4.y)*vS.z; if(bell>0.0) sd=max(sd,g*1.06*(1.0-smoothstep(0.42,0.76,t))*bell-abs(x)); float a=cover(sd); cut(a); float h,v; vec3 c=petalPaint(x,t,sd,q,seed,p0,p1,p4,p5,h,v); c*=0.94+0.12*fract(seed*5.3);
  float bud=1.0-vS.z; c=mix(c,c*0.8+ggPheno(row,12).rgb*0.22,(top?0.12:0.3)*smoothstep(0.55,0.0,t)+0.3*bud*smoothstep(0.7,0.1,t));       // l'onglet et le revers verdissent
  vec4 nz=texture2D(uNoise,vec2(x*q*1.2+seed*3.0,t*1.1)); float br=clamp(vR.w*2.0-1.1*min(sd*1.3,1.0)-0.55*(1.0-t)+0.7*(nz.g-0.5),0.0,1.0); c=dry(c,br*0.95); c=mix(c,c*0.72,0.5*smoothstep(0.1,0.6,vR.w));
  // relief : nervures et papilles, qui donnent le velouté de près
  float gr=texture2D(uNoise,vec2(x*q+seed,t)*9.0).a, bp=1.0-smoothstep(0.004,0.02,fwidth(t)); N=normalize(N+X*(h*(top?-0.18:0.18)*(1.0-0.6*bud)+(gr-0.5)*0.09*bp+(nz.r-0.5)*1.6*br)+cross(N,X)*(nz.g-0.5)*(0.25+1.4*br)); c*=1.0+(gr-0.5)*0.07*bp;
  float k=vS.x, in1=k<vK.x-1.5?mix(0.62,1.0,smoothstep(0.55,0.86,t)):1.0, ao=mix(0.36,1.0,smoothstep(0.0,0.45,t))*in1*mix(1.0,0.86,vK.w)*mix(1.0,0.9,smoothstep(0.25,0.0,sd)*(1.0-t)); if(!top) ao=mix(ao,1.0,0.35);
  float ov=smoothstep(-0.12,0.12,abs(x)-g)*(1.0-bell)*step(0.05,g); ao*=1.0-(top==(x<0.0)?0.5:0.0)*ov*(1.0-0.5*t); ao*=1.0-(top==(x<0.0)?0.22:0.05)*smoothstep(0.3,0.0,abs(abs(x)-g)+0.05)*(1.0-0.6*t)*(1.0-bell);     // le voisin recouvre un bord
  if(k<0.5&&vK.w>0.5) c*=0.97; c=mix(c,c*1.1+0.02,smoothstep(0.09,0.0,sd)*0.5);             // tranche plus claire
  vec3 o=petalLight(c,N,V,vW,ao,(1.0-0.55*bud)*mix(0.65,1.0,in1),v,p5.y*(1.0-br),t,vK.z,selfShadow());
  o=mix(o,vec3(0.86,0.91,1.0)*(uSkyCol+uSunCol*0.2),uSnow*0.35*smoothstep(0.5,0.9,N.y)*nz.r); gl_FragColor=finish(o,vW,row,vR.z,a);
}`;

  /* =====================================================================
     Cœur : réceptacle, dôme à fleurons, capsule ; puis fleurons et étamines de près
     ===================================================================== */
  const CORE_V = CORE + /* glsl */`
attribute float aI; varying vec3 vW,vN; varying vec3 vQ; flat varying vec4 vR,vS;
void main(){
  int i=int(aI+0.5); vec4 h2=ggPl(i+2); herb(floor(h2.w)); if(!tierH()||hb.bud<=0.0){ gl_Position=NOWHERE; return; } head(ggPl(i),ggPl(i+1),h2); coreSize();
  float v=position.y, f=position.x*TAU, c=cos(f), s=sin(f); vec2 p=coreP(v), q=coreP(min(v+0.02,1.0))-coreP(max(v-0.02,0.0)); float rib=1.0+0.07*cap*cos(f*8.0)*smoothstep(0.42,0.6,v)*(1.0-smoothstep(0.9,1.0,v)); p.x*=rib;
  vec3 e=hd.u*c+hd.w*s, w=hd.o+e*p.x+hd.a*p.y, N=normalize(e*q.y-hd.a*q.x+hd.a*(v>0.99?1.0:1e-6)); N=normalize(N-(hd.w*c-hd.u*s)*cap*0.35*sin(f*8.0)*-1.0*step(0.42,v));
  vW=w; vN=N; float t=clamp((v-0.4)/0.6,0.0,1.0), rr=cos(t*1.5708); vQ=vec3(vec2(c,s)*rr,v); vR=vec4(hb.row,hd.rnd,hb.hi,max(hd.wilt,hb.wither)); vS=vec4(cap,hd.op,hb.seed,btn); gl_Position=projectionMatrix*viewMatrix*vec4(w,1.0);
}`;
  const CORE_F = FRAG + /* glsl */`
varying vec3 vW,vN; varying vec3 vQ; flat varying vec4 vR,vS;
void main(){
  dither(); float row=vR.x; vec4 p2=ggPheno(row,2),p5=ggPheno(row,5); vec3 V=normalize(cameraPosition-vW), N=normalize(vN), g=ggPheno(row,12).rgb*vec3(0.62,0.78,0.3), c; float n=texture2D(uNoise,vQ.xy*0.4+vR.y).g, ao=1.0, glow=0.0;
  if(vQ.z<0.4){ c=g*(0.7+0.5*n); c=dry(c,clamp(vR.w*1.3+vS.z-0.3,0.0,0.9)); ao=0.75; }
  else{
    // phyllotaxie : le fleuron le plus proche sur la spirale à angle d'or
    float cnt=floor(mix(34.0,140.0,smoothstep(0.1,0.36,p2.w))), r=length(vQ.xy), n0=r*r*cnt, best=9.0, bi=0.0; float px=fwidth(vQ.x)+fwidth(vQ.y), sp=1.77/sqrt(cnt);
    if(px<sp*0.6){ for(int k=-6;k<=6;k++){ float o=k==0?0.0:sign(float(k))*(abs(k)==1?1.0:abs(k)==2?5.0:abs(k)==3?8.0:abs(k)==4?13.0:abs(k)==5?21.0:34.0); float m=floor(n0+0.5)+o; if(m<0.0||m>=cnt) continue; float rr=sqrt((m+0.5)/cnt), a=m*2.39996; float d=distance(vQ.xy,vec2(cos(a),sin(a))*rr); if(d<best){ best=d; bi=m; } } }
    float e=best<8.0?smoothstep(sp*0.62,sp*0.1,best):0.6, st=smoothstep(4.0,14.0,p5.w); c=soft(p2.rgb); c=mix(c*0.42,c*1.12,e); c=mix(c,mix(c,g,0.55),smoothstep(0.55,0.0,r)*(1.0-0.6*vS.y)); c*=0.85+0.3*n; ao=mix(0.55,1.0,e);
    c=mix(c,c*0.7+g*0.3,st*0.5); c=dry(c,clamp(max(max(vR.w*1.25-0.2,vS.x),vS.w),0.0,0.92)); c*=1.0-0.45*vS.w; if(vS.x>0.0) c=mix(c,mix(vec3(0.15,0.12,0.062),ggPheno(row,13).rgb*0.22,0.2)*(0.55+0.8*n),vS.x*0.85); glow=p5.y*(1.0-vR.w); if(ggPheno(row,15).w>0.5) c=mix(c,vec3(0.30,0.25,0.17)*(0.6+0.8*e),smoothstep(0.1,0.5,vS.z));
  }
  vec3 o=ggLight(c,N,V,vW,0.12,c,ao,0.12); o+=glow*uNight*p2.rgb*0.35; gl_FragColor=finish(o,vW,row,vR.z,1.0);
}`;
  const FLORET_V = CORE + /* glsl */`
attribute float aI; varying vec3 vW,vN; varying vec2 vX; flat varying vec4 vR,vS;
void main(){
  int i=int(aI+0.5); vec4 h2=ggPl(i+2); float cs=ggPheno(rowOf(floor(h2.w)),2).w; if(position.z>=floor(mix(34.0,140.0,smoothstep(0.1,0.36,cs)))){ gl_Position=NOWHERE; return; }
  herb(floor(h2.w)); float gr=1.0-smoothstep(uLod.x*0.38,uLod.x*0.65,hb.ld); if(!tierH()||gr<=0.0||hb.bud<=0.0){ gl_Position=NOWHERE; return; } head(ggPl(i),ggPl(i+1),h2); coreSize();
  float st=smoothstep(4.0,14.0,ggPheno(hb.row,5).w), cnt=floor(mix(34.0,140.0,smoothstep(0.1,0.36,cs))), n=position.z; gr*=(1.0-smoothstep(0.0,0.4,hb.seed)*(1.0-btn/max(smoothstep(0.0,0.8,hb.seed),1e-3)))*smoothstep(0.1,0.5,hd.op); if(n>=cnt||gr<=0.0){ gl_Position=NOWHERE; return; }
  float rho=sqrt((n+0.5)/cnt), a=n*2.39996, sb=rho, cb=sqrt(max(1.0-rho*rho,0.0)); vec3 e=hd.u*cos(a)+hd.w*sin(a); vec3 p=e*cR*sb*0.97+hd.a*cH*cb, N=normalize(e*sb*cH+hd.a*(cb+0.15)*cR), X=normalize(hd.w*cos(a)-hd.u*sin(a)), Y=cross(N,X);
  // les fleurons s'ouvrent du bord vers le centre
  float op=smoothstep(0.0,0.25,hd.op*1.35-1.0+rho*0.9+0.1*ggHash1(n+hd.rnd*50.0))*(1.0-0.6*hd.wilt), s=cR*0.93/sqrt(cnt)*gr, ring=floor(position.y+0.5), f=position.x*TAU; float rr,z;
  if(ring<0.5){ rr=0.75; z=-0.3; } else if(ring<1.5){ rr=mix(0.85,0.7,op); z=mix(0.6,0.9,op); } else if(ring<2.5){ rr=mix(0.35,1.05,op); z=mix(1.05,1.65,op); } else { rr=0.0; z=mix(1.15,0.7,op); }
  z*=mix(1.0,0.4,st)*(0.85+0.3*ggHash1(n*1.7)); vec3 d=X*cos(f)+Y*sin(f); float ww=1.0+0.18*op*cos(f*5.0)*step(1.5,ring); vec3 w=hd.o+p+(d*rr*ww+N*z)*s;
  vN=normalize(ring>2.5?N:d*mix(1.0,0.35,step(1.5,ring))+N*(ring<1.5?0.25:0.9)); vW=w; vX=vec2(ring/3.0,op); vR=vec4(hb.row,ggHash1(n+hd.rnd*9.0),hb.hi,max(hd.wilt,hb.wither)); vS=vec4(rho,st,0.0,hb.phase); gl_Position=projectionMatrix*viewMatrix*vec4(w,1.0);
}`;
  const FLORET_F = FRAG + /* glsl */`
varying vec3 vW,vN; varying vec2 vX; flat varying vec4 vR,vS;
void main(){
  float row=vR.x, h=vX.x; vec4 p2=ggPheno(row,2); vec3 V=normalize(cameraPosition-vW), N=normalize(vN), g=ggPheno(row,12).rgb; if(!gl_FrontFacing) N=-N;
  vec3 c=soft(p2.rgb); c=mix(c*0.34,c*1.2,smoothstep(0.1,0.7,h)); c=mix(c*0.45,c,smoothstep(1.0,0.75,h)*vX.y+1.0-vX.y); c=mix(c,mix(c,g*0.8,0.5),(1.0-vX.y)*0.7); c*=0.85+0.3*vR.y;
  c=mix(c,vec3(0.55,0.3,0.03),0.45*vX.y*smoothstep(0.55,0.68,h)*smoothstep(0.85,0.7,h)*(1.0-vS.y)); c=dry(c,clamp(vR.w*1.4-0.15,0.0,0.92));
  vec3 o=ggLight(c,N,V,vW,0.25,c,mix(0.45,1.0,smoothstep(0.1,0.65,h)),0.2); o+=ggPheno(row,5).y*uNight*(1.0-vR.w)*p2.rgb*0.4*h; gl_FragColor=finish(o,vW,row,vR.z,1.0);
}`;
  const STAMEN_V = PETAL + CORE + /* glsl */`
attribute float aI; varying vec3 vW,vN; varying vec2 vX; flat varying vec4 vR;
void main(){
  int i=int(aI+0.5); vec4 h2=ggPl(i+2); float n=position.z; vec4 p5=ggPheno(rowOf(floor(h2.w)),5); bool pis=n>39.5; if(p5.w<0.5||(pis&&p5.w>9.5)||(!pis&&n>=p5.w)){ gl_Position=NOWHERE; return; }
  herb(floor(h2.w)); float gr=1.0-smoothstep(uLod.x*0.38,uLod.x*0.65,hb.ld); if(!tierH()||gr<=0.0||hb.bud<=0.0){ gl_Position=NOWHERE; return; } head(ggPl(i),ggPl(i+1),h2); coreSize();
  float cup=ggPheno(hb.row,4).y, R=hd.R*hd.bud, h=ggHash1(n*3.1+hd.rnd*77.0), o=smoothstep(0.15,0.75,hd.op); gr*=o*(1.0-smoothstep(0.55,1.0,hd.wilt))*(1.0-smoothstep(0.0,0.3,hb.seed)); if(gr<=0.0){ gl_Position=NOWHERE; return; }
  float a=n*2.39996+hd.rnd*6.0, len=R*ggPheno(hb.row,6).x*(0.62+0.3*h)*gr, e0=mix(1.45,1.0,o)+0.3*(h-0.5), e1=clamp(mix(0.62,1.35,smoothstep(0.1,1.0,cup))+0.5*(h-0.5),0.3,1.5)-0.7*hd.wilt+hb.gust*0.12*sin(uTime*6.0+n);
  float rb=cR*mix(0.86,0.98,h), zb=cH*0.3, th=0.0095*R+0.00016; vec3 e=hd.u*cos(a)+hd.w*sin(a);
  if(pis){ len=min(R*(0.2+0.75*ggPheno(hb.row,6).x),R)*gr; e0=1.57; e1=1.35; rb=0.0; zb=cH*0.9; th*=1.7; }
  float t=min(position.y,1.0), f=position.x*TAU, u=position.y-1.0; vec2 q=arc(e0,e1,t)*len; float al=mix(e0,e1,t); vec3 D=e*cos(al)+hd.a*sin(al), X=normalize(cross(D,abs(dot(D,hd.u))<0.9?hd.u:hd.w)), Y=cross(D,X), d=X*cos(f)+Y*sin(f); vec3 w=hd.o+e*(rb+q.x)+hd.a*(zb+q.y);
  if(u<0.0){ vN=d; w+=d*th*mix(1.0,0.6,t); vX=vec2(0.0,t); }
  else if(pis){ float z=(u*2.0-1.0); w+=(d*sqrt(max(1.0-z*z,0.0))*(1.0+0.3*cos(f*3.0))*1.9+D*z*0.9)*th; vN=normalize(d*(1.0-abs(z))+D*z); vX=vec2(2.0,u); }    // stigmate trilobé
  else{ // anthère : un petit fuseau posé en travers du filet
    vec3 A=normalize(mix(Y,D,0.25+0.4*h)), B=normalize(cross(A,X)); float z=u*2.0-1.0, s=(0.020*R+0.0004)*(1.0-0.35*hd.wilt); d=X*cos(f)+B*sin(f); float pr=sqrt(max(1.0-z*z,0.0)); w+=(A*z*1.75+d*pr*(0.72+0.1*cos(f*2.0)))*s; vN=normalize(d*pr+A*z*0.6); vX=vec2(1.0,u); }
  vW=w; vR=vec4(hb.row,h,hb.hi,max(hd.wilt,hb.wither)); gl_Position=projectionMatrix*viewMatrix*vec4(w,1.0);
}`;
  const STAMEN_F = FRAG + /* glsl */`
varying vec3 vW,vN; varying vec2 vX; flat varying vec4 vR;
void main(){
  float row=vR.x; vec3 C=ggPheno(row,2).rgb, A=ggPheno(row,0).rgb, V=normalize(cameraPosition-vW), N=normalize(vN), c; if(!gl_FrontFacing) N=-N;
  if(vX.x<0.5) c=mix(mix(C,vec3(0.8,0.8,0.55),0.45),A,0.35)*0.42; else if(vX.x<1.5){ c=soft(mix(C,vec3(0.95,0.62,0.1),0.45)); float g=texture2D(uNoise,vW.xz*90.0+vW.y*70.0).a; c*=0.72+0.5*g; } else c=mix(ggPheno(row,12).rgb,vec3(0.7,0.72,0.3),0.4);
  c=dry(c,clamp(vR.w*1.6,0.0,0.92)); vec3 o=ggLight(c,N,V,vW,0.35,c,0.92,0.22); o+=ggPheno(row,5).y*uNight*(1.0-vR.w)*C*(vX.x>0.5?0.75:0.25); gl_FragColor=finish(o,vW,row,vR.z,1.0);
}`;

  /* =====================================================================
     Aigrettes : une sphère de petits parachutes
     ===================================================================== */
  const PAPPUS_V = /* glsl */`
attribute float aI; varying vec3 vW,vN; varying vec3 vX; flat varying vec4 vR;
void main(){
  int i=int(aI+0.5); vec4 h2=ggPl(i+2); herb(floor(h2.w)); float n=position.z, cnt=hb.ld<uLod.x?96.0:48.0; if(hb.seed<=0.0||n>=cnt||!tierH()){ gl_Position=NOWHERE; return; } head(ggPl(i),ggPl(i+1),h2);
  float h=ggHash1(n*1.37+hd.rnd*31.0), s=smoothstep(0.1*h,0.7+0.3*h,hb.seed), off=1.0-smoothstep(0.0,0.9,hb.bud), Rp=hd.R*mix(0.35,1.05,s)*(1.0+1.8*off), z=1.0-2.0*(n+0.5)/cnt*0.93, r=sqrt(max(1.0-z*z,0.0)), a=n*2.39996; vec3 D=normalize(hd.a*z+(hd.u*cos(a)+hd.w*sin(a))*r);
  D=normalize(D+uWind.xyx*vec3(1.0,0.0,0.0)*hb.gust*0.22+vec3(0.0,0.0,uWind.y)*hb.gust*0.22+0.05*sin(uTime*4.0+h*30.0)*hb.gust); vec3 X=normalize(cross(D,abs(D.y)<0.9?vec3(0.0,1.0,0.0):vec3(1.0,0.0,0.0))), Y=cross(D,X), w; float part=position.y, k=(1.0-off)*step(0.001,s);
  float len=Rp*(0.93+0.14*h), us=Rp*(cnt>60.0?0.27:0.36)*mix(0.25,1.0,s), q=position.x;
  if(part<0.5){ float f=q*TAU*0.25+0.785+h*6.0; vec2 c=vec2(cos(f),sin(f)); w=D*(len*0.86+us*0.42)+(X*c.x+Y*c.y)*us*1.3; vX=vec3(c*1.3,0.0); if(q>3.5){ w=D*len*0.82; vX=vec3(0.0); } vN=D; }       // ombrelle de soies, en entonnoir
  else{ vec3 S=normalize(cross(D,uCam-hd.o)); float e=mod(q,2.0)*2.0-1.0, m=floor(q/2.0+0.01), pw=uLod.w*hb.dist*0.5; if(part<1.5){ w=D*mix(0.3,0.84,m)*len+S*e*max(0.00009,pw*0.7); vX=vec3(e,m,1.0); } else { w=D*mix(0.13,0.32,m*0.5)*len+S*e*(m>0.5&&m<1.5?0.028:0.006)*Rp; vX=vec3(e,m*0.5,2.0); } vN=normalize(D+normalize(uCam-hd.o)); }
  w=hd.o+w*mix(0.4,1.0,k)*step(0.02,k)+(uWind.xyy*vec3(1.0,0.0,1.0)*0.5+vec3(0.0,0.25,0.0))*off*(0.3+h)*0.5; vW=w; vR=vec4(hb.row,h,hb.hi,k); gl_Position=projectionMatrix*viewMatrix*vec4(w,1.0);
}`;
  const PAPPUS_F = FRAG + /* glsl */`
varying vec3 vW,vN; varying vec3 vX; flat varying vec4 vR;
void main(){
  dither(); vec3 c=vec3(0.62,0.61,0.58), V=normalize(cameraPosition-vW), N=normalize(vN); float a=1.0;
  if(vX.z<0.5){ float r=length(vX.xy), f=atan(vX.y,vX.x)/6.28318*17.0+vR.y*3.0, wd=max(fwidth(vX.x)+fwidth(vX.y),0.001), d=abs(fract(f)-0.5)/17.0*6.28318*r; float ed=1.0-smoothstep(0.8+0.2*ggHash1(floor(f)+vR.y*9.0),1.02,r); a=clamp(0.022/wd,0.2,1.0)*(1.0-smoothstep(0.012,0.012+wd,d))*ed; a=max(a,0.24*ed*smoothstep(0.02,0.16,wd)); a=max(a,(1.0-smoothstep(0.05,0.09,r))*0.9); }
  else if(vX.z<1.5){ a=0.75; c*=0.8; } else { a=1.0-smoothstep(0.7,1.0,abs(vX.x)); c=vec3(0.2,0.12,0.055); }
  a*=vR.w; if(uA2C>0.5){ a=clamp(a+(ggIGN(gl_FragCoord.xy+vR.y*17.0)-0.5)*0.25,0.0,1.0)*step(0.03,a); } cut(a); if(!gl_FrontFacing) N=-N;
  vec3 o=ggLight(c*0.75,N,V,vW,vX.z<1.5?0.75:0.1,c,1.0,0.0); o+=ggPheno(vR.x,5).y*uNight*0.25*c; gl_FragColor=finish(o,vW,vR.x,vR.z,a);
}`;

  /* =====================================================================
     Corolle redessinée (niveaux 2 et 3) : une coupe de révolution dont le shader découpe les pétales
     ===================================================================== */
  const COROL_V = PETAL + /* glsl */`
attribute float aI; varying vec3 vW,vN; varying vec3 vQ; flat varying vec4 vR,vS,vK;
void main(){
  int i=int(aI+0.5); vec4 h0=ggPl(i),h1=ggPl(i+1),h2=ggPl(i+2); herb(floor(h2.w)); if(!tierH()||hb.bud<=0.0){ gl_Position=NOWHERE; return; } head(h0,h1,h2);
  vec4 p2=ggPheno(hb.row,2),p3=ggPheno(hb.row,3),p4=ggPheno(hb.row,4); float R=hd.R*hd.bud, t=max(position.y,0.0), f=position.x*TAU, c=cos(f), s=sin(f), pap=ggPheno(hb.row,15).w, mode=0.0, wl=hd.wilt; vec3 toC=normalize(uCam-hd.o); float px=uLod.w*hb.dist, cov=1.0;
  if(hb.seed>0.15&&wl>0.6) mode=pap>0.5?2.0:3.0;
  if(mode>0.5){
    float rr=mode<2.5?hd.R*1.18*smoothstep(0.15,0.7,hb.seed)*smoothstep(0.0,0.5,hb.bud):hd.R*0.25; rr=max(rr,px*0.8); vec3 X=normalize(cross(vec3(0.0,1.0,0.0),toC)+vec3(1e-4,0.0,0.0)), Y=cross(toC,X); float e=position.y<0.0?0.0:position.y<0.01?0.5:1.0; if(position.y>0.01) e=max(position.y,0.5);
    vQ=vec3(vec2(c,s)*e*1.06,e); vW=hd.o+(X*c+Y*s*(mode>2.5?1.35:1.0))*e*1.06*rr+(mode>2.5?hd.a*rr:vec3(0.0)); vN=normalize(toC+(X*c+Y*s)*e*0.9);
  }else{
    float far=smoothstep(4.5,1.2,R/px); vec3 a=normalize(mix(hd.a,toC*sign(dot(toC,hd.a)+0.35),0.5*far)); if(far>0.0){ hd.u=normalize(hd.u-a*dot(a,hd.u)); hd.w=cross(a,hd.u); }
    float o1=smoothstep(0.0,1.0,min(hd.op*1.25,1.0)); vec3 an=petalAngles(p4.y,p4.x,o1,smoothstep(0.0,0.8,wl)); float L=R*p3.x*mix(0.6,1.0,o1)*(1.0-0.15*wl), r0=R*p2.w*0.5*o1, k=max(1.0,px*1.05/max(r0+L*0.85,1e-4)); cov=clamp(1.6/k,0.5,1.0); k*=1.0+0.35*smoothstep(16.0,60.0,hb.dist); L*=k; r0*=k;
    vec2 q=spine(an,t)*L; float r=position.y<0.0?0.0:r0+q.x, z=position.y<0.0?-0.04*R:q.y; float sl=slope(an,t); vec3 e=hd.u*c+hd.w*s;
#ifdef DEPTH
    r*=0.86;
#endif
    vW=hd.o+e*r+a*z; vN=normalize(position.y<0.0?a:a*cos(sl)-e*sin(sl)); vQ=vec3(vec2(c,s)*r/max(R*k,1e-5),position.y<0.0?-0.25:t);
  }
  vR=vec4(hb.row,hd.rnd,hb.hi,max(wl,hb.wither)); vS=vec4(mode,hd.op,cov,hb.seed); vK=vec4(p3.x*mix(0.6,1.0,hd.op),0.0,hb.phase,uTier); gl_Position=projectionMatrix*viewMatrix*vec4(vW,1.0);
}`;
  const COROL_F = FRAG + /* glsl */`
varying vec3 vW,vN; varying vec3 vQ; flat varying vec4 vR,vS,vK;
void main(){
  dither(); float row=vR.x, rnd=vR.y, r=length(vQ.xy), a=1.0, ao=1.0, h, v=0.0, t=vQ.z; vec4 p0=ggPheno(row,0),p1=ggPheno(row,1),p2=ggPheno(row,2),p4=ggPheno(row,4),p5=ggPheno(row,5); vec3 V=normalize(cameraPosition-vW), N=normalize(vN), g=ggPheno(row,12).rgb*vec3(0.62,0.78,0.3), c=g; bool top=gl_FrontFacing; float thin=1.0, glow=p5.y;
  if(vS.x>2.5){ a=cover(1.0-r); c=mix(vec3(0.29,0.23,0.126),ggPheno(row,13).rgb*0.42,0.2)*(1.0-0.4*r); thin=0.1; glow=0.0; }
  else if(vS.x>1.5){ float n=ggHash(floor(vQ.xy*9.0)+rnd*50.0), n2=ggHash(floor(vQ.xy*17.0)+rnd*20.0); a=(0.34+0.4*n*n2+0.25*smoothstep(0.55,0.95,r))*(1.0-smoothstep(0.86,1.0,r)); a=max(a,1.0-smoothstep(0.1,0.17,r)); c=mix(vec3(0.72,0.70,0.66),vec3(0.24,0.15,0.08),1.0-smoothstep(0.08,0.2,r)); thin=1.0; glow*=0.4; a=clamp(a+(ggIGN(gl_FragCoord.xy)-0.5)*0.25,0.0,1.0); }
  else{
    vec4 p3=ggPheno(row,3); float lay=ggPheno(row,6).y, q0=min(p3.y*0.5,0.62), f=atan(vQ.y,vQ.x), n=p0.w, cs=p2.w*mix(0.5,1.0,vS.y)*0.98, sd=-9.0, ks=0.0, ts=t, xs=0.0, seed=0.0; bool hit=false; float o=vS.y;
    float aa=max(fwidth(vQ.x),fwidth(vQ.y));
    if(r<cs&&(top||t<0.0)){ hit=true; c=mix(soft(p2.rgb)*(1.45+0.3*smoothstep(cs,0.0,r)),p0.rgb*0.9,0.65*smoothstep(0.12,0.5,aa)); c=dry(c,clamp(vR.w*1.25-0.2,0.0,0.9)); thin=0.1; }
    else for(int k=3;k>=0;k--){ float fk=float(k); if(fk>lay-0.5) continue; float s=1.0-0.2*fk, tk=t/s; if(tk>1.0||tk<0.0) continue; float m=max(3.0,floor(n*(1.0-0.12*fk)+0.5)), u=f/6.2831853*m-0.5*fk, j=floor(u+0.5), dl=(u-j)/m*6.2831853; float x=r*dl/max(p3.x*s*q0,1e-3), h2=petalHash(rnd,fk*32.0+mod(j+m,m));
      if(vR.w>0.3+0.6*h2+0.03) continue; float e=petalEdge(x,tk,p3.z,p3.w,q0); if(e+aa*2.0/q0>0.0){ sd=e; ks=fk; ts=tk; xs=x; seed=h2; hit=true; break; } }
    if(!hit){ if(t<0.16&&!top&&r<0.4) c=g; else discard; }
    if(sd>-8.0){ a=clamp(0.5+sd*q0*p3.x/max(aa,1e-4)*0.7,0.0,1.0); c=petalPaint(xs,ts,max(sd,0.0),q0,seed,p0,p1,p4,p5,h,v); c*=0.94+0.12*fract(seed*5.3); float bud=1.0-o; c=mix(c,g*(0.75+0.4*seed),smoothstep(0.75,0.5,ts+0.1*seed)*smoothstep(0.35,0.9,bud)); if(!top) c=mix(c,g,smoothstep(0.3,0.12,ts)); c=dry(c,clamp(vR.w*1.7-0.45*(1.0-ts)-0.3*seed,0.0,0.92)); ao=mix(0.45,1.0,smoothstep(0.0,0.5,ts))*(ks<lay-1.5?mix(0.7,1.0,smoothstep(0.6,0.85,ts)):1.0); thin=1.0-0.5*bud; }
    a*=vS.z;
  }
  if(vK.w>2.5&&uA2C>0.5) a+=(ggIGN(gl_FragCoord.xy+rnd*31.0)-0.5)*0.24*step(0.05,a)*step(a,0.95); cut(a); if(!top) N=-N; vec3 o=petalLight(c,N,V,vW,ao,thin,0.0,glow*(1.0-min(vR.w*1.5,1.0)),clamp(t,0.0,1.0),vK.z+rnd,1.0); gl_FragColor=finish(o,vW,row,vR.z,a);
}`;

  /* =====================================================================
     Géométries de base (les sommets ne portent que des paramètres)
     ===================================================================== */
  function geo(pos, idx) { const g = new T.InstancedBufferGeometry(); g.setAttribute('position', new T.BufferAttribute(new Float32Array(pos), 3)); g.setIndex(idx); return g; }
  // nappe (x de -1 à 1, t de 0 à 1) ; z = pas en t, pour l'enveloppe
  function sheet(nx, nt) {
    const p = [], ix = []; for (let j = 0; j <= nt; j++) for (let i = 0; i <= nx; i++) p.push(i / nx * 2 - 1, j / nt, 1 / nt);
    for (let j = 0; j < nt; j++) for (let i = 0; i < nx; i++) { const a = j * (nx + 1) + i, b = a + 1, c = a + nx + 1, d = c + 1; if (i < nx / 2) ix.push(a, c, d, a, d, b); else ix.push(a, c, b, b, c, d); }
    return geo(p, ix);
  }
  function tubeInto(p, ix, sides, ts, z) {
    const o = p.length / 3; for (const t of ts) for (let i = 0; i < sides; i++) p.push(i / sides, t, z);
    for (let j = 0; j < ts.length - 1; j++) for (let i = 0; i < sides; i++) { const a = o + j * sides + i, b = o + j * sides + (i + 1) % sides, c = a + sides, d = b + sides; ix.push(a, b, c, b, d, c); }
  }
  const range = (n, a, b) => Array.from({ length: n + 1 }, (_, i) => a + (b - a) * i / n);
  // tube à couture (la coordonnée x va jusqu'à 1 pour que les textures se raccordent)
  function tube(sides, rings) { const p = [], ix = []; for (let j = 0; j <= rings; j++) for (let i = 0; i <= sides; i++) p.push(i / sides, j / rings, 0); const w = sides + 1; for (let j = 0; j < rings; j++) for (let i = 0; i < sides; i++) { const a = j * w + i; ix.push(a, a + 1, a + w, a + 1, a + w + 1, a + w); } return geo(p, ix); }
  function ribbon(n) { const p = [], ix = []; for (let j = 0; j <= n; j++) p.push(-1, j / n, 0, 1, j / n, 0); for (let j = 0; j < n; j++) { const a = j * 2; ix.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } return geo(p, ix); }
  function core(sides, lo, hi) { const p = [], ix = []; const v = [...range(lo, 0, 0.399), ...range(hi, 0.401, 1)]; tubeInto(p, ix, sides, v, 0); return geo(p, ix); }
  function florets(n) { const p = [], ix = []; for (let k = 0; k < n; k++) { const o = p.length / 3; tubeInto(p, ix, 5, [0, 1, 2], k); p.push(0, 3, k); for (let i = 0; i < 5; i++) ix.push(o + 10 + i, o + 10 + (i + 1) % 5, o + 15); } return geo(p, ix); }
  function stamens(n) { const p = [], ix = [], a = [0, 0.35, 0.7, 0.99], b = [1.0, 1.12, 1.5, 1.88, 2.0]; for (let k = 0; k < n; k++) { tubeInto(p, ix, 3, a, k); tubeInto(p, ix, 6, b, k); } tubeInto(p, ix, 5, a, 40); tubeInto(p, ix, 9, b, 40); return geo(p, ix); }
  function pappus(n) {
    const p = [], ix = []; for (let k = 0; k < n; k++) {
      let o = p.length / 3; for (let i = 0; i < 5; i++) p.push(i, 0, k); for (let i = 0; i < 4; i++) ix.push(o + i, o + (i + 1) % 4, o + 4);
      o += 5; for (let i = 0; i < 4; i++) p.push(i, 1, k); ix.push(o, o + 1, o + 2, o + 1, o + 3, o + 2); o += 4; for (let i = 0; i < 6; i++) p.push(i, 2, k); ix.push(o, o + 1, o + 2, o + 1, o + 3, o + 2, o + 2, o + 3, o + 4, o + 3, o + 5, o + 4);
    }
    return geo(p, ix);
  }
  function corolla(sides, ts) { const p = [0, -1, 0], ix = [], w = sides; for (const t of ts) for (let i = 0; i < sides; i++) p.push(i / sides, t, 0); for (let i = 0; i < sides; i++) ix.push(0, 1 + i, 1 + (i + 1) % sides); for (let j = 0; j < ts.length - 1; j++) for (let i = 0; i < sides; i++) { const a = 1 + j * w + i, b = 1 + j * w + (i + 1) % w; ix.push(a, a + w, b, b, a + w, b + w); } return geo(p, ix); }

  /* =====================================================================
     Le module
     ===================================================================== */
  class HerbsGfx {
    constructor(game) {
      this.game = game; const gfx = this.gfx = game.gfx;
      // --- textures
      this.S = new Float32Array(SLOTS * 16); this.stTex = this._tex(this.S, PER * 4, ROWS);
      this.P = new Float32Array(PW * PH * 4); this.plTex = this._tex(this.P, PW, PH); this.plRanges = 0;
      // --- emplacements
      this.herbs = new Array(SLOTS).fill(null); this.mode = new Uint8Array(SLOTS); this.fadeT = new Float32Array(SLOTS); this.genome = new Array(SLOTS).fill(null);
      this.rec = new Int32Array(SLOTS * 12);        // [bloc, classe, tiges, n, nPrincipales, feuilles, n, têtes, n, lointain, n, pétales par tête]
      this.free = []; for (let i = SLOTS - 1; i >= 0; i--) this.free.push(i); this.top = 0;
      this.slot = new Map(); this.queue = new Set(); this.limbo = []; this.blocks = [0, 1, 2, 3, 4].map(() => new Set()); this.bump = 0; this.tmp = new Float32Array(2048 * 4);
      this._pt = [0, 0, 0]; this._v = [0, 0, 0]; this._hiHerb = null;
      this.nearT = this.farT = 1e9; this.nearDirty = this.farDirty = true; this.genNear = this.genFar = 0; this.nc = [1e9, 0, 0]; this.dir = [0, 0, 0]; this.fc = [1e9, 0, 0]; this.syncT = 0; this.bins = new Int32Array(64);
      this.d0 = this.d1 = this.d2 = 0; this.z = 1; this.stats = { near: 0, petals: 0, far: 0 };
      this.lod = new T.Vector4(); this._materials(); this._meshes();
      for (const h of game.world.herbs) this._birth(h, true);
      GG.on('herb:add', h => { if (!this.slot.has(h)) this.queue.add(h); }); GG.on('herb:remove', h => this._death(h)); GG.on('quality', () => { this.d0 = this.d1 = this.d2 = this.want0 = this.want1 = this.want2 = 0; this.nearDirty = this.farDirty = true; });
    }
    _tex(data, w, h) { const t = new T.DataTexture(data, w, h, T.RGBAFormat, T.FloatType); t.minFilter = t.magFilter = T.NearestFilter; t.generateMipmaps = false; t.needsUpdate = true; return t; }

    _materials() {
      const g = this.gfx, U = this.U = { uState: { value: this.stTex }, uPlan: { value: this.plTex }, uLod: { value: this.lod }, uA2C: { value: 1 } };
      this.mk = (vertex, fragment, tier, o) => { const m = g.material(Object.assign({ vertex: VERT + vertex, fragment, side: T.DoubleSide, uniforms: { uTier: { value: tier } } }, o || {})); Object.assign(m.uniforms, U); return m; };
    }
    // un lot : une géométrie, son tampon d'instances (n composantes), un maillage
    _batch(g, mat, cap, size, caster) {
      const arr = new Float32Array(cap * size), at = new T.InstancedBufferAttribute(arr, size); at.setUsage(T.DynamicDrawUsage); g.setAttribute('aI', at); g.instanceCount = 0;
      const mesh = new T.Mesh(g, mat); mesh.frustumCulled = false; mesh.matrixAutoUpdate = false; mesh.visible = false; this.gfx.scene.add(mesh);
      if (caster) this.gfx.addCaster(mesh, this.gfx.depthMaterial(mat), 1);
      return { mesh, g, arr, at, cap: cap * size, size, n: 0 };
    }
    _meshes() {
      const mk = this.mk, a2c = { alphaToCoverage: true }, B = (g, m, c, s, k) => this._batch(g, m, c, s, k);
      this.stem = [B(tube(8, 14), mk(STEM_V, STEM_F, 0), 9000, 1), B(tube(5, 7), mk(STEM_V, STEM_F, 1), 24000, 1), B(tube(3, 4), mk(STEM_V, STEM_F, 2), 60000, 1, true), B(ribbon(3), mk(STEM_V, STEM_F, 3), 26000, 1)];
      this.leaf = [B(sheet(8, 18), mk(LEAF_V, LEAF_F, 0, a2c), 9000, 1), B(sheet(4, 8), mk(LEAF_V, LEAF_F, 1, a2c), 24000, 1), B(sheet(2, 4), mk(LEAF_V, LEAF_F, 2, a2c), 60000, 1, true), B(sheet(2, 2), mk(LEAF_V, LEAF_F, 3, a2c), 34000, 1)];
      this.petal = [B(sheet(6, 12), mk(PETAL_V, PETAL_F, 0, a2c), 26000, 2), B(sheet(2, 6), mk(PETAL_V, PETAL_F, 1, a2c), 70000, 2)];
      this.core = [B(core(28, 5, 9), mk(CORE_V, CORE_F, 0), 4000, 1), B(core(10, 2, 4), mk(CORE_V, CORE_F, 1), 9000, 1)];
      this.floret = B(florets(140), mk(FLORET_V, FLORET_F, 0), 700, 1); this.stamen = B(stamens(30), mk(STAMEN_V, STAMEN_F, 0), 1200, 1);
      this.pappus = B(pappus(96), mk(PAPPUS_V, PAPPUS_F, 10, a2c), 900, 1);
      this.corol = [B(corolla(8, [0, 0.45, 1]), mk(COROL_V, COROL_F, 2, a2c), 40000, 1, true), B(corolla(6, [0, 1]), mk(COROL_V, COROL_F, 3, a2c), 36000, 1)];
      this.nearB = [...this.stem.slice(0, 3), ...this.leaf.slice(0, 3), ...this.petal, ...this.core, this.floret, this.stamen, this.pappus, this.corol[0]]; this.farB = [this.stem[3], this.leaf[3], this.corol[1]];
    }

    /* ---------- naissances et morts ---------- */
    _alloc(n) {
      // blocs jumelés : de 64 à 1024 texels, coupés à la demande et recollés à la libération
      let c = 0; while ((64 << c) < n) c++; if (c > 4) return -1; this.lastClass = c;
      let k = c, b; while (k < 5 && !this.blocks[k].size) k++;
      if (k > 4) { if (this.bump + 1024 > PW * PH) return -1; b = this.bump; this.bump += 1024; k = 4; } else { b = this.blocks[k].values().next().value; this.blocks[k].delete(b); }
      while (k > c) { k--; this.blocks[k].add(b + (64 << k)); }
      return b;
    }
    _free(b, c) { while (c < 4 && this.blocks[c].delete(b ^ (64 << c))) { b &= ~(64 << c); c++; } this.blocks[c].add(b); }
    _birth(h, initial) {
      if (!this.free.length) return false; const s = this.free.pop();
      if (!this._pack(h, s)) { this.free.push(s); return false; }
      this.slot.set(h, s); this.herbs[s] = h; this.genome[s] = h.genome; this.mode[s] = 1; this.fadeT[s] = initial ? 1 : 0; if (s >= this.top) this.top = s + 1;
      const S = this.S, o = s * 16; S[o] = h.x; S[o + 1] = h.y - 0.003; S[o + 2] = h.z; S[o + 3] = h.rot; S[o + 4] = 0; S[o + 5] = h.g; S[o + 6] = h.bud; S[o + 7] = h.open; S[o + 8] = h.open > 0 ? h.wilt : 0; S[o + 9] = h.seedhead; S[o + 10] = h.wither;
      S[o + 11] = this.gfx.pheno.acquire(h.genome); S[o + 12] = h.swayPhase; S[o + 13] = 0; S[o + 14] = Math.max(0.03, h.plan.height); S[o + 15] = h.health; this.nearDirty = this.farDirty = true; return true;
    }
    _death(h) {
      if (this.queue.delete(h)) return; const s = this.slot.get(h); if (s === undefined) return;
      this.slot.delete(h); this.mode[s] = 2; this.fadeT[s] = 1; this.herbs[s] = null;       // s'efface en une demi-seconde
    }
    _bury(s) {          // l'emplacement ne resservira qu'une fois toutes les listes recomposées sans lui
      this.mode[s] = 0; this.S[s * 16 + 4] = 0; this.gfx.pheno.release(this.genome[s]); this.genome[s] = null; const r = s * 12;
      this.limbo.push({ s, b: this.rec[r], c: this.rec[r + 1], n: this.genNear, f: this.genFar });
    }
    _reap() { const L = this.limbo; let k = 0; for (let i = 0; i < L.length; i++) { const e = L[i]; if (this.genNear > e.n && this.genFar > e.f) { this.free.push(e.s); this._free(e.b, e.c); } else L[k++] = e; } L.length = k; }

    /* ---------- plan d'une fleur -> texels ----------
       tige   : [p0,r0][m0,r1][p1,emplacement][m1,genre] — courbe d'Hermite ; genre 0 tige, 1 rayon d'ombelle, 2 pédicelle, 3 rameau ou cou
       feuille: [p,taille][azimut,élévation,sortie,emplacement] ; tête : [p,taille][axe,ordre][attache,emplacement + rayon] */
    _pack(h, slot) {
      const pl = h.plan, ph = h.ph, a = this.tmp, fs = ph.flowerSize, dep = ph.petalCount > 10 ? 0.11 + 0.24 * ph.centerSize : 0.16 + 0.343 * ph.centerSize, infl = ph.inflorescence; let n = 0;
      const put = (x, y, z, w) => { a[n++] = x; a[n++] = y; a[n++] = z; a[n++] = w; };
      const stem = (p0, m0, p1, m1, r0, r1, kind) => { if (n > 3500) return; put(p0[0], p0[1], p0[2], r0); put(m0[0], m0[1], m0[2], r1); put(p1[0], p1[1], p1[2], slot); put(m1[0], m1[1], m1[2], kind); };
      const sc = (v, k) => [v[0] * k, v[1] * k, v[2] * k], main = pl.stems.filter(s => s.p0[1] === 0), others = pl.stems.filter(s => s.p0[1] !== 0);
      // à quelle tige tient chaque tête ?
      const owner = new Map(); let j = 0; for (const q of pl.heads) { for (let i = 0; i < pl.stems.length; i++) { const s = pl.stems[(j + i) % pl.stems.length], e = s.p1; if (e[0] === q.p[0] && e[1] === q.p[1] && e[2] === q.p[2]) { owner.set(s, q); q._s = s; j = (j + i) % pl.stems.length; break; } } }
      const joint = q => { const d = fs * q.size * dep; return [q.p[0] - q.axis[0] * d, q.p[1] - q.axis[1] * d, q.p[2] - q.axis[2] * d]; }, rad = new Map(), more = [];
      for (const s of main) {
        const q = owner.get(s), tilt = q ? GG.V.dot(q.axis, s.t1) : 1;
        if (!q) { stem(s.p0, sc(s.t0, s.len), s.p1, sc(s.t1, s.len), s.r0, s.r1, 0); continue; }
        // la tête penche : la tige s'arrête un peu avant, un cou recourbé la prolonge
        const dl = clamp(fs * q.size * (1.6 + 6 * Math.sqrt(1 - tilt)), 0.004, s.len * 0.45) / s.len, tc = 1 - dl, c = GG.curvePoint(s, tc), e = GG.curvePoint(s, tc - 0.01), d = sc([c[0] - e[0], c[1] - e[1], c[2] - e[2]], 100), rc = s.r0 + (s.r1 - s.r0) * tc;
        stem(s.p0, sc(s.t0, s.len * tc), c, sc(d, tc), Math.max(s.r0, fs * q.size * 0.09), Math.max(rc, fs * q.size * 0.07), 0); const k = dl * s.len; const r1 = Math.max(s.r1, fs * q.size * 0.07); more.push([c, sc(d, dl), joint(q), sc(q.axis, k * (1 + 0.7 * (1 - tilt))), Math.max(rc, r1), r1]); rad.set(q, r1);
      }
      for (const m of more) stem(m[0], m[1], m[2], m[3], m[4], m[5], 3);
      for (const s of others) { const q = owner.get(s); if (!q) continue; const L = Math.min(s.len, fs * q.size * 5 + s.len * 0.25), ray = infl === 2 || infl === 3; stem(s.p0, sc(s.t0, s.len), joint(q), sc(q.axis, L), s.r0, s.r1, ray ? 1 : 3); rad.set(q, s.r1); if (ray) q._a = s.p0; }
      const pt = this._pt;
      for (const q of pl.heads) if (!q._s) {                       // grappe : un pédicelle depuis le point le plus proche de la tige
        let bd = 1e9, bs = main[0], bt = 0.5; for (const s of main) for (let i = 8; i <= 20; i++) { GG.curvePoint(s, i / 20, pt); const d = (pt[0] - q.p[0]) ** 2 + (pt[1] - q.p[1]) ** 2 + (pt[2] - q.p[2]) ** 2; if (d < bd) { bd = d; bs = s; bt = i / 20; } }
        const t = clamp(bt - Math.sqrt(bd) * 0.45 / bs.len, 0, 1), p = GG.curvePoint(bs, t), e = joint(q), L = Math.hypot(e[0] - p[0], e[1] - p[1], e[2] - p[2]), r = bs.r1 * 0.5; q._m = bs;
        stem(p, [(q.p[0] - p[0]) * 1.1, L * 0.9, (q.p[2] - p[2]) * 1.1], e, sc(q.axis, L), r, r * 0.8, 2); rad.set(q, r * 0.8);
      }
      const nStem = n / 16, leaf0 = n / 4;
      for (const l of pl.leaves) { if (n > 3800) break; put(l.p[0], l.p[1], l.p[2], l.size); put(Math.atan2(l.dir[2], l.dir[0]), Math.asin(clamp(l.dir[1], -1, 1)), l.p[1] < 0.012 ? l.at * 0.5 : l.at, slot); }
      const nLeaf = (n / 4 - leaf0) / 2, az = h.swayPhase; for (let i = 0; i < 2; i++) { put(0, 0.006, 0, 0.105); put(az + i * Math.PI, 0.35, -1, slot); }      // deux cotylédons
      const head0 = n / 4, put3 = (p, size, ax, at, an, r) => { put(p[0], p[1], p[2], size); put(ax[0], ax[1], ax[2], at); put(an[0], an[1], an[2], slot + clamp(r * 100, 0.01, 0.95)); };
      for (const q of pl.heads) put3(q.p, q.size, q.axis, q.at, q._a || q.p, rad.get(q) || 0.001);
      // de loin, huit têtes suffisent à dire l'inflorescence ; un peu plus grandes, pour la même quantité de couleur
      const nHead = pl.heads.length, nFar = Math.min(nHead, 8); let far0 = head0;
      if (nHead > nFar) { far0 = n / 4; const k = Math.pow(nHead / nFar, 0.45); for (let i = 0; i < nFar; i++) { const q = pl.heads[Math.floor((i + 0.5) * nHead / nFar)]; put3(q.p, q.size * k, q.axis, q.at, q._a || q.p, 0.001); } }
      for (const q of pl.heads) { q._s = q._a = q._m = undefined; }
      const len = n / 4, b = this._alloc(len); if (b < 0) return false;
      this.P.set(a.subarray(0, n), b * 4); const R = this.rec, r = slot * 12; if (this.plRanges < 200) { this.plTex.addUpdateRange(b * 4, n); this.plRanges++; } else this.plRanges = 999;
      let np = 0; for (let k = 0; k < ph.petalLayers; k++) np += Math.max(3, Math.round(ph.petalCount * (1 - 0.12 * k)));
      R[r] = b; R[r + 1] = this.lastClass; R[r + 2] = b; R[r + 3] = nStem; R[r + 4] = main.length + more.length; R[r + 5] = b + leaf0; R[r + 6] = nLeaf; R[r + 7] = b + head0; R[r + 8] = nHead; R[r + 9] = b + far0; R[r + 10] = nFar; R[r + 11] = np; return true;
    }

    /* ---------- états : lissés, pour que la croissance reste fluide même quand le temps file ---------- */
    _states(dt) {
      const S = this.S, H = this.herbs, up = 1 - Math.exp(-dt * 7), slow = 1 - Math.exp(-dt * 1.4), hk = 1 - Math.exp(-dt * 12);
      for (let s = 0, o = 0, n = this.top; s < n; s++, o += 16) {
        const m = this.mode[s]; if (m === 0) continue;
        if (m === 2) { const f = this.fadeT[s] -= dt * 2; S[o + 10] = Math.min(1, S[o + 10] + dt * 1.5); S[o + 13] *= 0.8; if (f <= 0) this._bury(s); else S[o + 4] *= 1 - Math.min(1, dt * 6 * (1.2 - f)); continue; }
        const h = H[s]; let g = S[o + 5], f = this.fadeT[s];
        if (g !== h.g || f < 1 || S[o + 4] === 0) { g += (h.g - g) * up; if (Math.abs(g - h.g) < 1e-4) g = h.g; if (f < 1) this.fadeT[s] = f = Math.min(1, f + dt * 1.6); S[o + 5] = g; S[o + 4] = h.scale * GG.herbScale(g) * f * (2 - f); }
        const open = h.open, bd = h.bud - S[o + 6], od = open - S[o + 7];
        S[o + 6] = Math.abs(bd) < 1e-3 ? h.bud : S[o + 6] + bd * (bd > 0 ? up : slow); S[o + 7] = Math.abs(od) < 1e-3 ? open : S[o + 7] + od * (od > 0 ? up : slow);
        if (open > 0) S[o + 8] += (h.wilt - S[o + 8]) * up; else if (S[o + 6] < 0.04 || S[o + 8] < 0.02) S[o + 8] = 0;             // une floraison finie reste fanée jusqu'à ce que la tête disparaisse
        const sd = h.seedhead - S[o + 9]; if (sd > 0) S[o + 9] += sd * up; else if (S[o + 6] < 0.04 || open > 0) S[o + 9] = h.seedhead;
        S[o + 10] += (h.wither - S[o + 10]) * up; S[o + 15] += (GG.clamp01(h.health) - S[o + 15]) * slow;
        const hi = h === this._hiHerb ? 1 : 0; if (S[o + 13] !== hi) S[o + 13] = Math.abs(S[o + 13] - hi) < 0.01 ? hi : S[o + 13] + (hi - S[o + 13]) * hk;
      }
      this.stTex.needsUpdate = true;
    }

    /* ---------- niveaux de détail ---------- */
    _lists() {
      const c = this.gfx.camera.position, mv = (a, d) => (c.x - a[0]) ** 2 + (c.y - a[1]) ** 2 + (c.z - a[2]) ** 2 > d * d; this.nearT++; this.farT++;
      const lod = this.gfx.quality.lod, m = this.gfx.camera.matrixWorld.elements, v = this.dir, z = clamp(0.649 / Math.tan(this.gfx.camera.fov * Math.PI / 360), 1, 3.5); if (Math.abs(z - this.z) > 0.12) { this.z = z; this.want2 = 0; this.nearT = 99; this.farT = 99; } this.want2 = this.want2 || 19 * lod * Math.min(z, 1.5); this.want0 = this.want0 || 2.7 * lod; this.want1 = this.want1 || 7.5 * lod;
      if (mv(this.nc, 0.35) || -m[8] * v[0] - m[9] * v[1] - m[10] * v[2] < 0.985 || (this.nearDirty && this.nearT > 5) || this.nearT > 20) this._near(c); else if (mv(this.fc, 2.5) || (this.farDirty && this.farT > 10) || this.farT > 80) this._far(c);
    }
    _emit(b) { const n = Math.min(b.n, b.cap); b.g.instanceCount = n / b.size; b.mesh.visible = n > 0; if (n) { b.at.clearUpdateRanges(); b.at.addUpdateRange(0, n); b.at.needsUpdate = true; } }
    _run(b, first, n, step) { let k = b.n; const a = b.arr; if (k + n > b.cap) n = Math.max(0, b.cap - k); for (let i = 0; i < n; i++) a[k++] = first + i * step; b.n = k; }
    _near(c) {
      const lod = this.gfx.quality.lod, S = this.S, R = this.rec, M = 0.5, D2 = Math.max(this.d2, this.want2), bins = this.bins, cam = this.gfx.camera, m = cam.matrixWorld.elements, tv = Math.tan(cam.fov * Math.PI / 360), ax = Math.atan(tv * cam.aspect) + 0.22, ay = Math.atan(tv) + 0.22, cx = Math.cos(ax), sx = Math.sin(ax), cy = Math.cos(ay), sy = Math.sin(ay); bins.fill(0); for (const b of this.nearB) b.n = 0;
      const A0 = Math.max(this.d0, this.want0), A1 = Math.max(this.d1, this.want1) + 0.7, d0 = A0 + M, d1 = A1 + M, d2 = D2 + 2.4 + M, q2 = d2 * d2, st = this.stem, lf = this.leaf; let cnt = 0;
      for (let s = 0, o = 0, r = 0, n = this.top; s < n; s++, o += 16, r += 12) {
        if (!this.mode[s]) continue; const dx = S[o] - c.x, dz = S[o + 2] - c.z, dy = S[o + 1] + S[o + 14] * S[o + 4] * 0.5 - c.y, e = dx * dx + dy * dy + dz * dz; if (e > q2) continue;
        const rd = 0.75 + S[o + 14] * S[o + 4] * 0.8, vz = -(dx * m[8] + dy * m[9] + dz * m[10]), out = Math.abs(dx * m[0] + dy * m[1] + dz * m[2]) * cx - vz * sx > rd || Math.abs(dx * m[4] + dy * m[5] + dz * m[6]) * cy - vz * sy > rd;
        if (out && e > 100) { cnt++; continue; }                   // hors champ : seules les plantes voisines peuvent encore jeter une ombre dans la vue
        const d = Math.sqrt(e), h = this.herbs[s], q = clamp(0.045 / (this.genome[s].ph.flowerSize * S[o + 4] + 1e-4), 1, 3), nl = R[r + 6] + (h && h.g < 0.45 && h.age < 40 ? 2 : 0), blo = S[o + 6] > 0 || (h && h.bud > 0), nh = blo ? R[r + 8] : 0; cnt++;
        this._run(st[2], R[r + 2], R[r + 3], 4); this._run(lf[2], R[r + 5], nl, 2); if (nh) this._run(this.corol[0], R[r + 7], nh, 3);
        const np = nh * (R[r + 11] + 6); if (np) bins[Math.min(63, d * q * 2 | 0)] += np;
        if (d >= d1 || out) continue;
        const e0 = Math.min(this.d0, this.want0) - M; if (d > e0) { this._run(st[1], R[r + 2], R[r + 3], 4); this._run(lf[1], R[r + 5], nl, 2); }
        if (d < d0) { this._run(st[0], R[r + 2], R[r + 3], 4); this._run(lf[0], R[r + 5], nl, 2); }
        const a1 = (d - M) * q, a0 = (d + M) * q; if (!nh || a1 >= A1) continue;
        if (a0 > Math.min(this.d0, this.want0)) { this._petals(this.petal[1], r, nh, h); this._run(this.core[1], R[r + 7], nh, 3); }
        if (S[o + 9] + (h ? h.seedhead : 0) > 0 && this.genome[s].ph.pappus) this._run(this.pappus, R[r + 7], nh, 3);
        if (a1 < A0) { this._petals(this.petal[0], r, nh, h); this._run(this.core[0], R[r + 7], nh, 3); if (a1 < A0 * 0.65 && (S[o + 7] > 0.05 || (h && h.open > 0))) { this._run(this.floret, R[r + 7], nh, 3); if (this.genome[s].ph.stamens) this._run(this.stamen, R[r + 7], nh, 3); } }
      }
      for (const b of this.nearB) this._emit(b);
      // si les pétales sont trop nombreux autour de nous, les niveaux se rapprochent doucement
      const z = this.z; let sum = 0, a0 = 2.7 * lod * z, a1 = 7.5 * lod * z; for (let i = 0; i < 64; i++) { sum += bins[i]; if (sum > 5000 * lod * z && a0 > (i + 0.5) / 2) a0 = Math.max(1.1, (i + 0.5) / 2); if (sum > 16000 * lod * z) { a1 = Math.max(a0 + 1, Math.min(a1, (i + 0.5) / 2)); break; } }
      this.want0 = a0; this.want1 = a1; this.stats.near = cnt; this.stats.petals = sum; this.nc[0] = c.x; this.nc[1] = c.y; this.nc[2] = c.z; this.dir[0] = -m[8]; this.dir[1] = -m[9]; this.dir[2] = -m[10]; this.nearT = 0; this.nearDirty = false; this.genNear++;
    }
    _petals(b, r, nh, h) {
      const a = b.arr, R = this.rec, ph = this.genome[r / 12].ph, L = ph.petalLayers, n = ph.petalCount, ns = n > 10 ? 8 : 5; let k = b.n; if (k + nh * (R[r + 11] + ns) * 2 > b.cap) return;
      for (let i = 0; i < nh; i++) { const t = R[r + 7] + i * 3; for (let l = 0; l < L; l++) { const m = Math.max(3, Math.round(n * (1 - 0.12 * l))); for (let j = 0; j < m; j++) { a[k++] = t; a[k++] = l * 32 + j; } } for (let j = 0; j < ns; j++) { a[k++] = t; a[k++] = 256 + j; } }
      b.n = k;
    }
    _far(c) {
      const S = this.S, R = this.rec, d2 = Math.min(this.d2 || 1e9, this.want2) - 5, q = d2 * d2; for (const b of this.farB) b.n = 0;
      for (let s = 0, o = 0, r = 0, n = this.top; s < n; s++, o += 16, r += 12) {
        if (!this.mode[s]) continue; const dx = S[o] - c.x, dz = S[o + 2] - c.z; if (dx * dx + dz * dz < q) continue; const h = this.herbs[s], nl = R[r + 6], k = Math.max(1, Math.ceil(nl / 7));
        this._run(this.stem[3], R[r + 2], R[r + 4], 4); this._run(this.leaf[3], R[r + 5], Math.ceil(nl / k), 2 * k); if (S[o + 6] > 0 || (h && h.bud > 0)) this._run(this.corol[1], R[r + 9], R[r + 10], 3);
      }
      for (const b of this.farB) this._emit(b); this.stats.far = this.corol[1].n; this.fc[0] = c.x; this.fc[1] = c.y; this.fc[2] = c.z; this.farT = 0; this.farDirty = false; this.genFar++;
    }

    /* ---------- interface publique ---------- */
    highlight(herb) { this._hiHerb = herb || null; }

    // filet de sécurité : rattrape les fleurs nées ou mortes sans événement
    _sync() { const w = this.game.world.herbs; if (w.length === this.slot.size + this.queue.size) return; const set = new Set(w); for (const h of this.slot.keys()) if (!set.has(h)) this._death(h); for (const h of w) if (!this.slot.has(h)) this.queue.add(h); }

    update(dt) {
      dt = Math.min(dt, 0.1); if ((this.syncT += dt) > 2) { this.syncT = 0; this._sync(); }
      if (this.queue.size) { let n = 16; for (const h of this.queue) { if (n-- <= 0) break; if (this._birth(h, false) || !this.limbo.length) this.queue.delete(h); else break; } }
      this._states(dt); this._lists(); if (this.limbo.length) this._reap();
      const k = 1 - Math.exp(-dt * 3), g = this.gfx; this.d0 = this.d0 ? this.d0 + (this.want0 - this.d0) * k : this.want0; this.d1 = this.d1 ? this.d1 + (this.want1 - this.d1) * k : this.want1; this.d2 = this.d2 ? this.d2 + (this.want2 - this.d2) * k : this.want2;
      this.lod.set(this.d0, this.d1, this.d2, 2 * Math.tan(g.camera.fov * Math.PI / 360) / Math.max(200, g.height)); this.U.uA2C.value = g.quality.msaa > 0 ? 1 : 0;
      if (this.plRanges) { if (this.plRanges === 999) this.plTex.clearUpdateRanges(); this.plTex.needsUpdate = true; this.plRanges = 0; }
    }
  }
  GG.HerbsGfx = HerbsGfx;
})(globalThis.GG);
