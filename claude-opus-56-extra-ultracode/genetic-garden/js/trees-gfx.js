/* Genetic Garden — rendu des arbres.
   Chaque tronçon affiche SON ADN : écorce, feuilles, fleurs et fruits lisent la ligne de phénotype de seg.genome.
   Tout ce que le GPU doit savoir d'un tronçon tient dans une texture (uSeg, 8 texels par tronçon, 512 par arbre) et tout ce qui
   change à chaque image dans une autre (uTre, 8 texels par arbre). Bois, feuilles, fleurs et fruits s'accrochent à la même courbe et
   au même vent : ils restent solidaires, et la croissance ne coûte qu'un petit envoi de texture par arbre.
   uSeg : 0 p0,r0 | 1 p1,r1 | 2 t0,longueur | 3 t1,ligne ADN | 4 repère,distance au pied | 5 souplesse début/fin,rayon du collet,drapeaux
          6 feuillage,lumière,port,abondance des fleurs | 7 surbrillance,fruit,graine,portée du collet
   uTre : 0 pied,hauteur | 1 débourrement,virage,chute,vivant | 2 bois mort,bascule,sens,enfouissement | 3 centre et rayon de la couronne
          4 part des feuilles,part des fleurs,jeunesse,surbrillance | 5 souplesse,phase,demi-hauteur de couronne,mousse | 6 rayon du tronc */
'use strict';
(function (GG) {
  const T = THREE, { CFG, clamp, clamp01, lerp, smooth, V, TAU } = GG;
  const BLOCKS = 96, SLOTS = 512, SEGW = 32, LEAF_MAX = 4608, FLOWER_MAX = 4096, NEAR_LEAF = 13000, MID_LEAF = 24000, NEAR_FLOWER = 5000, MID_FLOWER = 22000, FRUIT_MAX = 2600, BUCKETS = 32;
  const NL = 12, NF = 5;                         // feuilles par bouquet, fleurs par corymbe
  const SH_A = 0.42, SH_B = 0.24;                 // part des bouquets dessinée dans les ombres proches / lointaines

  /* =====================================================================
     GLSL
     ===================================================================== */
  const SEG = /* glsl */`
uniform highp sampler2D uSeg, uTre; uniform float uNR, uNRF;
vec4 sg(int s,int k){ return texelFetch(uSeg,ivec2((s&255)*8+k,s>>8),0); }
vec4 tr(int s,int k){ return texelFetch(uTre,ivec2(k,s>>9),0); }
vec4 h4(vec2 p){ vec4 q=fract(vec4(p.xyxy)*vec4(.1031,.1030,.0973,.1099)); q+=dot(q,q.wzxy+33.33); return fract((q.xxyz+q.yzzw)*q.zywx); }
// point et tangente du tronçon (Hermite), voir GG.curvePoint
void cv(vec4 A,vec4 B,vec4 C,vec4 D,float t,out vec3 p,out vec3 d){ float t2=t*t,t3=t2*t,L=C.w;
  p=(2.*t3-3.*t2+1.)*A.xyz+(t3-2.*t2+t)*L*C.xyz+(3.*t2-2.*t3)*B.xyz+(t3-t2)*L*D.xyz;
  d=normalize((6.*t2-6.*t)*(A.xyz-B.xyz)+((3.*t2-4.*t+1.)*C.xyz+(3.*t2-2.*t)*D.xyz)*L+C.xyz*1e-4); }
// le vent : fonction continue de la position au repos et de la souplesse accumulée depuis le tronc
vec3 vent(vec3 p,float b,vec4 I0,vec4 I5){
  float g=ggGust(p.xz)+.025, a=I5.x*pow(max(p.y-I0.y,0.)/max(I0.w,1.),1.7), ph=I5.y;
  vec2 w=uWind.xy, s=vec2(-w.y,w.x); float q=dot(p.xz,w)*.45;
  float o=sin(uTime*1.25+ph-q*.4)*.5+sin(uTime*2.3+ph*1.7)*.2, f=dot(p,vec3(1.3,.9,1.1))+ph, o2=sin(uTime*2.5+f-q)*.5+sin(uTime*4.6+f*1.7)*.22;
  vec2 d=(w*(.62+o)+s*sin(uTime*1.7+ph*2.3)*.25)*g*a+(w*(.5+o2)+s*sin(uTime*3.2+f*2.1)*.4)*g*b;
  return vec3(d.x,(sin(uTime*3.0+f*1.3)*.4-.12)*g*b,d.y); }
vec3 couche(vec3 v,vec4 I2){ if(I2.y<.0005) return v; vec3 L=vec3(cos(I2.z),0.,sin(I2.z)); float c=cos(I2.y),s=sin(I2.y),l=dot(v,L),y=v.y;
  return v+vec3(0.,y*c-l*s-y,0.)+L*(y*s+l*c-l); }
// l'arbre mort bascule autour de son pied, épouse le sol puis s'y enfonce
vec3 pose(vec3 p,vec4 I0,vec4 I2,vec4 I6){
  if(I2.y>.0005){ p=I0.xyz+couche(p-I0.xyz,I2); p.y+=(ggHeight(p.xz)-I0.y)*smoothstep(.7,1.45,I2.y); }
  if(I2.w>0.){ float g=ggHeight(p.xz), s=I2.w; p.y=g+(p.y-g)*(1.-.94*s*s)-s*(I6.x*2.1+.08); }
  return p; }
`;
  const VOID = 'gl_Position=vec4(2.,2.,2.,1.);';

  /* ---------- bois ---------- */
  const WOOD_V = SEG + /* glsl */`
attribute float iS;
varying vec3 vW,vN,vD; varying vec4 vB; flat varying vec4 vF,vG;
float rayon(float t,vec4 A,float r1,float L,vec4 F,float dl,int fl){
  float k=mix(t,t*t*(3.-2.*t),.6), r=mix(A.w,r1,k), s=t*L; r+=(F.z-A.w)*exp(-s/dl);
  if((fl&8)>0){ float e=(s-dl*.87-.9*A.w)/(1.7*A.w); r*=1.+.27*exp(-e*e); }                       // bourrelet de greffe
  if((fl&2)>0){ float e=(1.-t)*L, x=(e-2.6*r)/(1.9*r); r*=(1.+.55*exp(-x*x)*smoothstep(.012,.004,r))*sqrt(clamp(e/(.012*L+r1*.6),0.,1.)); }   // bourgeon terminal
  return r; }
void main(){
  int S=int(iS+.5); vec4 A=sg(S,0),B=sg(S,1),C=sg(S,2),D=sg(S,3),E=sg(S,4),F=sg(S,5),H=sg(S,7),I0=tr(S,0),I2=tr(S,2),I5=tr(S,5);
  int fl=int(F.w+.5); bool pied=(fl&4)>0; float t=position.y, a=position.x*6.2831853; if(pied) t=mix(t,t*t,.65);
  vec3 p,d; cv(A,B,C,D,t,p,d);
  vec3 u=normalize(E.xyz-d*dot(E.xyz,d)), v=cross(d,u), q=u*cos(a)+v*sin(a);
  float L=max(C.w,.001), s=t*L, r=rayon(t,A,B.w,L,F,H.w,fl), dr=(rayon(min(t+.02,1.),A,B.w,L,F,H.w,fl)-r)/(.02*L);
  float ro=ggNoise(vec2(position.x,(E.w+s)*.55+I5.y)).r-.5; r*=1.+.16*ro*smoothstep(.015,.09,r);
  if(pied){ float lo=.5+.32*cos(a*5.+I5.y*3.)+.3*cos(a*3.-I5.y*2.), e=exp(-s/(1.7*A.w+.01)), k=e*(.28+.85*max(lo,0.)); dr-=r*k/(1.7*A.w+.01); r*=1.+k; }
  if(pied&&position.y<.001&&I2.y<.02) p.y-=.08+A.w*1.4;                  // debout, le pied descend sous terre
#ifndef DEPTH
  r=max(r,distance(p,uCam)*.00034);
#else
  r=max(r,.0022);
#endif
  if(pied&&position.y<.001&&I2.y>=.02) r=0.;                             // couché, la base se referme
  vec3 w=pose(p+q*r+vent(p,mix(F.x,F.y,t),I0,I5),I0,I2,tr(S,6));
#ifndef DEPTH
  vW=w; vN=couche(normalize(q-d*clamp(dr,-1.6,1.6)),I2); vD=couche(d,I2); vB=vec4(position.x,E.w+s,r,s);
  vF=vec4(D.w,max(H.x,tr(S,4).w),F.w+H.w*.25,I5.y); vG=vec4(I2.x,I2.w,I0.y,I5.w);
#endif
  gl_Position=projectionMatrix*viewMatrix*vec4(w,1.);
}`;
  const WOOD_F = /* glsl */`
varying vec3 vW,vN,vD; varying vec4 vB; flat varying vec4 vF,vG;
// écorce : x relief 0..1, y part d'écorce sombre, z part de détail clair. q : x en tours (période 1), y en tuiles de 50 cm
vec3 ecorce(vec2 q,int ty,float r){
  vec3 o;
  if(ty==0){ float w=texture2D(uNoise,q*vec2(1.,5.)).g, m=texture2D(uNoise,q*vec2(2.,.8)+.3).g, l=texture2D(uNoise,q*vec2(4.,9.)+.6).r;
    o=vec3(.5+(w-.5)*.35-.3*smoothstep(.8,.9,l),.30*smoothstep(.45,.75,m)+.22*smoothstep(.55,.8,w)+.35*smoothstep(.82,.9,l),smoothstep(.62,.8,m)*.35); }
  else if(ty==1){ float n=texture2D(uNoise,q*vec2(1.,.6)).g-.5; vec2 e=q+vec2(n*.10,0.);
    float a=abs(texture2D(uNoise,e*vec2(2.,.42)).r-.5), b=abs(texture2D(uNoise,e*vec2(4.,.95)+.37).r-.5), f=texture2D(uNoise,q*vec2(3.,2.)).g, z=texture2D(uNoise,q*vec2(9.,5.)).g;
    float c=smoothstep(.0,.15,a)*mix(.45,1.,smoothstep(.0,.16,b)); o=vec3(c*.80+(f*.20+(z-.5)*.22)*(.3+c),1.-smoothstep(.12,.72,c)+(z-.5)*.35,smoothstep(.5,.75,f)*c*.6); }
  else if(ty==2){ float w=texture2D(uNoise,q*vec2(1.,.7)).g, z=texture2D(uNoise,q*vec2(1.,2.3)+.15).g, l=texture2D(uNoise,q*vec2(1.,7.)+vec2(z*.9,w*.2)).r, m=texture2D(uNoise,q*vec2(2.,13.)+vec2(.4-z,w*.2)).r, e=fract(q.y*1.9+w*.45+.04*sin(q.x*6.2831853));
    float d=smoothstep(.63,.73,l)*.9+smoothstep(.72,.82,m)*.65, pl=smoothstep(.0,.05,e)*smoothstep(1.,.93,e);
    o=vec3(.55+.18*pl-.4*d,clamp(d+.35*(1.-pl)*smoothstep(.4,.6,w),0.,1.),smoothstep(.5,.75,w)*.5); }
  else { float n=texture2D(uNoise,q*vec2(1.,.8)).g-.5; vec2 e=q+vec2(n*.05,n*.07); float c=texture2D(uNoise,e*vec2(1.,.62)).b, k=texture2D(uNoise,e*vec2(2.,1.3)+.21).b, t=texture2D(uNoise,q*vec2(2.,1.1)+.7).r;
  float h=1.-smoothstep(.42,.80,c)*.8-smoothstep(.55,.85,k)*.28, z=texture2D(uNoise,q*vec2(7.,5.)).g; o=vec3(h+(t-.5)*.5+(z-.5)*.2,smoothstep(.45,.80,c)*.9+smoothstep(.62,.9,k)*.35+(z-.5)*.3,smoothstep(.5,.75,t)*.6); }
  return o; }
vec3 niv(vec2 q,float n,float f,int ty,float r){ vec3 a=vec3(0.); if(f<.98) a+=ecorce(vec2(q.x*n,q.y),ty,r)*(1.-f); if(f>.02) a+=ecorce(vec2(q.x*n*2.,q.y),ty,r)*f; return a; }
void main(){
  vec3 V=cameraPosition-vW; float dist=length(V); V/=dist; vec3 N=normalize(vN), D=normalize(vD); float r=vB.z, lp=fract(vF.z)*4.*.87; int fl=int(vF.z);                               // lp : rayon de la branche porteuse
  vec4 p10=ggPheno(vF.x,10), p11=ggPheno(vF.x,11); int ty=int(p10.w+.5);
  float lv=log2(max(r,.075)/.075), n=exp2(floor(lv)), f=smoothstep(.3,.7,fract(lv)); vec2 q=vec2(vB.x,vB.y*2.+vF.w*1.7);
  vec3 b=niv(q,n,f,ty,r); float rel=smoothstep(.010,.06,r);
#ifdef RELIEF
  float re=rel*(1.-smoothstep(7.,14.,dist)); if(re>.01){ const float e=.0042; float s=f>.5?2.*n:n, prof=(ty==1?.024:ty==3?.013:ty==2?.0035:.003)*re*smoothstep(.0,.16,r+.04);
    float hu=(niv(q+vec2(e/s,0.),n,f,ty,r).x-b.x)/(e/s*6.2831853*r), hv=(niv(q+vec2(0.,e),n,f,ty,r).x-b.x)/(e*.5); vec3 Ta=cross(D,N);
    N=normalize(N-clamp(prof*hu,-1.7,1.7)*Ta-clamp(prof*hv,-1.7,1.7)*D); }
#endif
  float g=texture2D(uNoise,q*vec2(n,.37)+.13).g; vec3 c1=p10.rgb,c2=p11.rgb; c1=mix(vec3(dot(c1,vec3(.35,.5,.15))),c1,.62); c2=mix(vec3(dot(c2,vec3(.35,.5,.15))),c2,.6);
  vec3 alb=mix(c1,c2,b.y*mix(.55,1.,rel)); alb=mix(alb,c1*1.25+.02,b.z*rel*.8); alb*=.72+.56*g;
  float ao=mix(1.,.45+.55*clamp(b.x*1.3,0.,1.),rel), gloss=ty==2?.28:ty==0?.16:.04;
  if(r<.012) alb=mix(alb,alb*vec3(.95,.82,.62)+c2*.25,.4);                                          // rameaux de l'année, plus colorés
  if(ty==2&&p10.r>.38){ float k=smoothstep(.62,.8,texture2D(uNoise,q*vec2(n,.5)+.5).g+.42*exp(-vB.y/.5)); alb=mix(alb,c2*(.5+g),k*rel); }     // gerçures noires au pied du bouleau
  if((fl&5)==0) ao*=mix(.5,1.,smoothstep(lp*.55,lp+2.2*r,vB.w));                                    // creux à l'aisselle des branches
  if((fl&8)>0){ float e=(vB.w-lp-.6*r)/(1.1*r); alb=mix(alb,vec3(.30,.22,.13)*(.6+.8*g),.62*exp(-e*e)); }                                     // cal clair de la greffe
  if(vG.x>0.){ float l=dot(alb,vec3(.3,.5,.2)); alb=mix(alb,vec3(.30,.285,.26)*(.55+1.15*l)*(.7+.6*g),vG.x*.9); gloss*=1.-vG.x; }           // bois mort, gris argenté
  float h=vW.y-vG.z, mo=vG.w*(.35*smoothstep(.0,.9,-N.z)+.25*smoothstep(.2,.9,N.y)*smoothstep(.02,.07,r))+vG.w*.75*exp(-max(h,0.)/.38)+vG.y*(.75+.6*N.y);
  float mk=smoothstep(.42,.72,mo*.95+(texture2D(uNoise,vec2(vB.x*n*3.,vB.y*1.7)).g-.5)*.75+(b.x-.6)*-.16)*smoothstep(.012,.04,r);
  if(mk>0.){ float z=texture2D(uNoise,vec2(vB.x*n*8.,vB.y*5.)).g; alb=mix(alb,mix(vec3(.030,.052,.010),vec3(.095,.135,.022),z),mk*.92); gloss*=1.-mk; ao=mix(ao,.75+.35*z,mk*.6); }
  alb*=1.-.42*uWet*(1.-.5*mk); gloss=mix(gloss,.55,uWet*(1.-mk));
  float ne=uSnow*smoothstep(.18,.62,N.y+(g-.5)*.5+(1.-smoothstep(.01,.03,r))*.12); if(ne>0.){ alb=mix(alb,vec3(.80,.86,.94),ne); gloss*=1.-ne; ao=mix(ao,1.,ne); }
  float cie=smoothstep(-.05,.5,h/(r*5.+.06)); ao*=mix(.55,1.,clamp(cie+max(N.y,0.),0.,1.));
  vec3 c=ggLight(alb,N,V,vW,0.,vec3(0.),ao,gloss);
  if(mk>0.) c+=alb*uSkyCol*mk*.5*pow(1.-max(dot(N,V),0.),2.);
  c*=1.+.5*vF.y; c+=vec3(1.,.85,.5)*vF.y*.10*pow(1.-max(dot(N,V),0.),2.);
  gl_FragColor=ggFinishPlant(c,vW,uGene>0.?ggPheno(vF.x,14).rgb:vec3(0.),vF.y*.42);
}`;

  /* ---------- où s'accroche un bouquet, et dans quel état il est ---------- */
  const CLUSTER = /* glsl */`
attribute vec4 iC;      // tronçon, seuil d'apparition (entier) + position sur le tronçon (fraction), graine, rang stable pour le niveau de détail
const vec3 UP=vec3(0.,1.,0.);
`;
  const LEAF_V = SEG + CLUSTER + /* glsl */`
attribute float aP;     // 0 limbe, 1 ramille
varying vec3 vW,vN,vC; varying vec4 vA,vT; varying vec3 vL; flat varying vec4 vF; flat varying vec4 vX;
void main(){
  int S=int(iC.x+.5); vec4 s6=sg(S,6), I1=tr(S,1), I4=tr(S,4); float th=floor(iC.y)/63., t=fract(iC.y), f=I4.x;
#ifdef DEPTH
  f*=projectionMatrix[0][0]<.03?${SH_B}:${SH_A};
#endif
  float sc=smoothstep(th,th+.12,s6.x*1.12); if(f<.999) sc*=1.-smoothstep(f*.84,f,iC.w);
  if(sc*I1.w<.02){ ${VOID} return; }
  vec4 A=sg(S,0),B=sg(S,1),C=sg(S,2),D=sg(S,3); vec3 P,d; cv(A,B,C,D,t,P,d); float row=D.w;
#ifndef DEPTH
  vec4 cp=projectionMatrix*viewMatrix*vec4(P,1.); if(cp.w<-.7||abs(cp.x)>cp.w+1.4||abs(cp.y)>cp.w+1.8){ ${VOID} return; }     // hors champ
  bool pres=distance(P,uCam)<uNR*(.82+.3*fract(iC.z*37.));
#ifdef NEAR
  if(!pres){ ${VOID} return; }
#else
  if(pres){ ${VOID} return; }
#endif
#endif
  vec4 p7=ggPheno(row,7), p8=ggPheno(row,8), p9=ggPheno(row,9), p15=ggPheno(row,15), I0=tr(S,0), I2=tr(S,2), I5=tr(S,5), E=sg(S,4), F=sg(S,5);
  float ev=p15.z, lf=max(ev,I1.x), au=(1.-ev)*I1.y, fa=(1.-ev)*I1.z, comp=pow(clamp(f,.03,1.),-.42), j=position.z;
  float fl=ggBloom(uYear,p15.x,p15.y)*min(1.,s6.w*1.6)*step(.001,I4.y), W=p8.w;                         // pendant la floraison, les jeunes feuilles restent petites
  vec4 h=h4(vec2(iC.z*917.,j+1.)), h0=h4(vec2(iC.z*531.,77.));
  float tient=smoothstep(.0,.05,h.x*.95+.05-fa), L=p7.w*(.78+.44*h.y)*I4.z*comp*mix(.2,1.,lf)*(1.-.74*fl)*sqrt(sc)*tient*I1.w;
  if(aP<.5&&L<.002){ ${VOID} return; }
  // la ramille qui porte les feuilles
  float port=smoothstep(-.7,.1,s6.z), ub=mix(-1.1,.3,port), az=iC.z*6.2831853, an=mix(1.08,.18,smoothstep(.82,1.,t));
  vec3 u=normalize(E.xyz-d*dot(E.xyz,d)), v=cross(d,u), si=u*cos(az)+v*sin(az), X=normalize(d*cos(an)+si*sin(an)+UP*ub*(.6+.4*h0.y));
  float Lw=(.12+2.*p7.w)*(.62+.76*h0.x)*mix(1.,comp,.5)*I4.z*mix(.55,1.,lf)*(1.-.45*fl)*sc, x=position.x, y=position.y;
  // un axe principal (6 feuilles) et deux pousses latérales (3 feuilles chacune)
  float br=aP>.5?j:j<6.?0.:j<9.?1.:2., s=aP>.5?x:br<.5?(j+.7)/6.:(mod(j,3.)+.8)/3., dk=mix(.5,.16,port), ang=j*2.39996+iC.z*19.;
  vec3 ua=normalize(cross(X,vec3(.03,1.,.05))), va=cross(ua,X), Q=P+X*A.w*.5, pos, n; float s0=br<.5?s:br<1.5?.22:.5;
  Q+=X*Lw*s0-UP*dk*Lw*s0*s0; if(br>.5){ X=normalize(X*.75+(br<1.5?ua:-ua)*(.75+.3*h0.z)+va*(h0.w-.5)*.9-UP*dk*s0); Lw*=.62; ua=normalize(cross(X,vec3(.03,1.,.05))); va=cross(ua,X); Q+=X*Lw*s-UP*dk*Lw*s*s; }
  bool con=ev>.5&&W<.3; vec3 w=ua*cos(ang)+va*sin(ang)*(con?.35:.6);          // persistant à feuilles linéaires : un conifère, ses « feuilles » sont des palmes d'aiguilles
  float g=ggGust(P.xz)+.03;
  if(aP>.5){ vec3 cote=normalize(cross(X,uCam-Q)+1e-4); pos=Q+cote*y*(.0005+.0010*(1.-s))*comp*step(.01,tient+1.-fa); n=normalize(normalize(uCam-Q)+cote*y*1.6); vA=vec4(x,y,0.,0.); }
  else {
    vec3 l=normalize(X*mix(.45,1.7,s*s)+w*(1.05-.4*s)+UP*(mix(-1.2,-.16,port))*(con?.35:1.)+(h.xyz-.5)*(con?.3:.55)); if(con){ L*=1.55; W=.5; }
    vec3 n0=normalize(mix(si*.9+w*.3,UP+si*.4+w*.2,port)+(h.yzw-.5)*.75);
    vec3 b=normalize(cross(n0,l)); n=cross(l,b);
    float fr=(sin(uTime*(5.5+4.*h.z)+h.w*40.)*.42+sin(uTime*2.7+h.x*30.)*.25)*g*(.5+6.*p7.w)*(.6+.8*W); b=b*cos(fr)+n*sin(fr); n=cross(l,b);
    float cu=mix(.34,.12,smoothstep(.1,.4,W)*.6)*(.5+h.z), hw=.5*W*L; vec3 l2=normalize(l-n*fr*.6-n*2.*cu*x*x);
#ifdef NEAR
    float palm=con?2.:step(.5,p9.y)*step(.62,W), e=palm>.5&&palm<1.5?1.12:x<.0?.5:x<.01?.62:x<.5?1.03:x<.9?1.:.36; hw*=x<-.01?min(1.,.06/W):e; vA=vec4(x,y*hw/max(L,1e-4),y,palm);
#else
    float e=pow(max(sin(PI*pow(clamp(x,0.,1.),.75)),0.),mix(.7,1.25,p9.x)); hw*=x<.01||x>.99?0.:con?.36:e*(p9.y>.5&&W<.62?.80:p9.y>.5?1.05:1.); vA=vec4(x,y*.5*W,y,0.);
#endif
    pos=Q+l2*x*L+b*y*hw+n*(abs(y)*hw*.42-cu*x*x*L); n=normalize(n-b*sign(y)*.38*step(.01,abs(y))+l*2.*cu*x);
  }
  float bo=mix(F.x,F.y,t); vec3 wp=pose(pos+vent(P,bo,I0,I5)+vec3(uWind.x,-.2,uWind.y)*g*Lw*s*(.10+.16*sin(uTime*3.4+iC.z*50.)),I0,I2,tr(S,6));
#ifndef DEPTH
  vec4 I3=tr(S,3); vec3 cr=(P-I3.xyz)/vec3(I3.w,I5.z,I3.w); float rc=length(cr), dc=distance(wp,uCam);
  vW=wp; vN=couche(n,I2); vC=normalize(cr+vec3(0.,.35,0.)+.001)*mix(.22,.62,smoothstep(5.,28.,dc));
  // teinte de cette feuille
  float jeune=1.-smoothstep(.45,1.,I1.x*(1.-ev)+ev), ta=smoothstep(h.w*.62,h.w*.62+.38,au);
  vec3 a=p7.rgb*(.74+.5*h.z)*mix(vec3(1.),vec3(1.22,1.06,.6),h.x*h.x*.8); a=mix(a,a*vec3(1.5,1.55,.75)+vec3(.05,.075,.0),jeune*.75);
  vec3 o=p8.rgb*(.50+.52*h.y); o=mix(o,o*vec3(.8,.75,1.)+vec3(.0,.03,.0),h.z*.4); a=mix(a,mix(vec3(.30,.27,.03),o,smoothstep(.25,.8,ta)),ta);
  a=mix(a,vec3(.13,.07,.025),smoothstep(.16,.0,h.x*.95+.05-fa)*step(.001,fa)*.6);
  vL=a; vT=vec4(jeune,ta,p9.w,h.w);
  vF=vec4(row,max(sg(S,7).x,I4.w)*.9,aP,W);
  vX=vec4(p9.x,p9.y,con?-1.:p9.z,mix(.42,1.,smoothstep(.25,1.,rc))*mix(.62,1.,s6.y)*mix(.78,1.05,s));
#endif
  gl_Position=projectionMatrix*viewMatrix*vec4(wp,1.);
}`;
  const LEAF_F = /* glsl */`
varying vec3 vW,vN,vC; varying vec4 vA,vT; varying vec3 vL; flat varying vec4 vF; flat varying vec4 vX;
#ifdef NEAR
// marge intérieure du limbe en longueurs de feuille (> 0 dedans) ; P = pointe, lobes, dentelure
float limbe(vec2 q,float W,vec3 P,int palm,float px){
  float ay=abs(q.y), x=q.x; if(x<.0) return .011-ay;
  if(palm==2){ float b=.25*pow(max(sin(PI*pow(min(x,1.),.6)),0.),.6), k=abs(fract((x-ay*1.25)*17.+step(0.,q.y)*.5)-.5)/17.; float f=smoothstep(.012,.026,px);   // aiguilles plus fines que le pixel : le peigne se referme en rameau plein
    return max(.012-ay,min(b*(1.-.52*f)*(1.-.35*f*abs(fract((x-ay)*6.)-.5))-ay,.0165-k-ay*.028+.034*f)); }
  if(palm==1){ // lobes en éventail (érable)
    float k=.9/W; vec2 v=vec2(x-.16,ay*k); float ph=atan(v.y,v.x), ro=length(v), m=(P.y-1.)*.5, dl=2.05/max(m,1.), i=min(floor(ph/dl+.5),m), e=abs(ph-i*dl)/(dl*.5);
    float R=(.84-.13*i-.05*i*i*step(1.5,m))*mix(1.,mix(.50,.42,P.x),pow(min(e,1.),.62)); R*=1.-P.z*.10*abs(fract(ph*4.6+ro*3.)*2.-1.); if(ph>2.62) R*=1.-smoothstep(2.62,3.1,ph)*.75; return (R-ro)*.8; }
  float s=pow(max(sin(PI*pow(min(x,1.),.75)),0.),mix(.7,1.25,P.x)), w=.5*W*s;
  if(P.y>.5) w*=.52+.50*pow(abs(cos((x-ay*.4)*PI*P.y*.5)),.8);
  w*=1.-.15*P.z*fract((x-ay*.4)*mix(15.,22.,P.z)); return x>1.?-1.:w-ay; }
#endif
void main(){
  vec3 V=cameraPosition-vW; float dist=length(V); V/=dist; vec3 N=normalize(vN); bool dos=dot(N,V)<0.; if(dos) N=-N; vec3 a=vL; float ao=vX.w, tr=.62, gl=.22*(1.-.65*smoothstep(10.,40.,dist)), al=1.;
#ifdef NEAR
  if(vF.z>.5){ a=ggPheno(vF.x,10).rgb*.5+vec3(.03,.045,.01); tr=0.; gl=.05; }
  else {
    float W=vF.w, px=max(fwidth(vA.y),fwidth(vA.x)), m=limbe(vA.xy,W,vX.xyz,int(vA.w+.5),px), fw=max(fwidth(m),1e-4); al=clamp(m/fw+.5,0.,1.); if(al<.12) discard;
    float ay=abs(vA.y), x=vA.x, ne=0.;
    if(vA.w>1.5) ne=smoothstep(.02,.0,ay); else if(vA.w>.5){ vec2 v=vec2(x-.16,ay*.9/W); float ph=atan(v.y,v.x), mm=(vX.y-1.)*.5, dl=2.05/max(mm,1.), e=abs(ph-min(floor(ph/dl+.5),mm)*dl)*length(v); ne=smoothstep(.014+px,.0,e);
      ne=max(ne,.45*smoothstep(.10,.0,abs(fract((length(v)-e*1.1)*8.)-.5))*smoothstep(.2,.05,e)); }
    else if(W<.22) ne=max(smoothstep(.012+px,.0,ay),.3*smoothstep(.25,.0,abs(fract(ay/W*8.)-.5)));
    else { float k=fract((x-ay*.85)*mix(9.,6.5,W)); ne=max(smoothstep(.012+.012*(1.-x)+px,.0,ay),.6*smoothstep(.09+px*6.,.0,abs(k-.5))*smoothstep(.0,.03,m)); }
    ne*=1.-smoothstep(3.,8.,dist);
    float pa=vT.z; if(pa>.03){ float z=texture2D(uNoise,vA.xy*vec2(.35,.5)+vT.w*3.).g; a=mix(a,mix(vec3(.62,.62,.34),vec3(.75,.55,.45),vT.w*.35),smoothstep(.0,.03,pa*.15*(.4+1.2*z)-m+.02*pa)*smoothstep(0.,.25,pa)); }
    a=mix(a,mix(a*1.45+vec3(.02,.03,.0),vec3(.10,.13,.02),vT.y*.6),ne*.55); a*=1.+.18*(texture2D(uNoise,vA.xy*.8+vT.w).g-.5); if(vT.y>.6) a*=1.-.35*smoothstep(.05,.0,m)*vT.w;
    tr*=1.-.45*ne; N=normalize(N+(vA.y>0.?1.:-1.)*ne*.12*V);
    if(x<0.){ a=a*.8+vec3(.05,.03,.01); tr=.2; }
  }
#endif
  if(dos){ float l=dot(a,vec3(.3,.55,.15)); a=mix(a,vec3(l)*vec3(1.05,1.15,.9),.34)*1.22; gl=.05; }
  float lg=dot(a,vec3(.25,.6,.15)); a=mix(vec3(lg),a,vX.z<-.5?.56:.76); vec3 tc=a*vec3(1.45,1.25,.55)*(vX.z<-.5?.6:1.); a*=1.-.18*uWet; gl=mix(gl,.62,uWet);
  if(uSnow>0.){ float s=uSnow*smoothstep(.25,.75,N.y+vC.y*.4+(ggNoise(vW.xz*.7).g-.5)*.6)*(dos?.3:1.); a=mix(a,vec3(.8,.86,.94),s); tr*=1.-s; }
  vec3 c=ggLight(a,normalize(N*(1.-length(vC))+vC),V,vW,tr,tc,ao,gl)+tc*uSunCol*(.035*ao*(1.-.6*uSnow));   // + lumière diffusée dans la masse du feuillage
  c*=1.+.5*vF.y; gl_FragColor=ggFinishPlant(c,vW,uGene>0.?ggPheno(vF.x,14).rgb:vec3(0.),vF.y*.34); gl_FragColor.a=al;
}`;

  /* ---------- fleurs ---------- */
  const FLOWER_V = SEG + CLUSTER + /* glsl */`
attribute vec2 aP;      // indice de pétale ou d'étamine ; pièce : 0 pétale, 1 cœur, 2 étamine, 3 pédoncule, 4 fleur entière (de loin)
varying vec3 vW,vN; varying vec4 vA; flat varying vec4 vF,vX,vY;
float prof(float t,float tip){ return pow(max(sin(PI*pow(clamp(t,0.,1.),mix(.62,.86,tip))),0.),mix(.36,1.15,tip))*mix(1.,.94,tip); }   // même profil que GG.petalProfile
void main(){
  int S=int(iC.x+.5); vec4 s6=sg(S,6), I1=tr(S,1), I4=tr(S,4); float th=floor(iC.y)/63., t=fract(iC.y), f=I4.y, j=position.z;
#ifdef DEPTH
  f*=projectionMatrix[0][0]<.03?${SH_B}:${SH_A};
#endif
  float sc=smoothstep(th,th+.12,s6.x*1.12); if(f<.999) sc*=1.-smoothstep(f*.84,f,iC.w); if(sc*I1.w<.02){ ${VOID} return; }
  vec4 A=sg(S,0),B=sg(S,1),C=sg(S,2),D=sg(S,3); float row=D.w; vec4 p15=ggPheno(row,15), h=h4(vec2(iC.z*733.,j+3.)), h0=h4(vec2(iC.z*311.,5.));
  float y0=uYear-(h.x-.5)*.16*p15.y, bl=ggBloom(y0,p15.x,p15.y); bool fin=y0>p15.x+.5*p15.y; if(bl<.004){ ${VOID} return; }
  vec4 p6=ggPheno(row,6); float R=p6.z*(1.+.45*smoothstep(.036,.043,p6.z)), nf=floor(mix(5.6,1.4,smoothstep(.030,.0425,p6.z))+h0.x*.8); if(j>=nf){ ${VOID} return; }
  vec3 P,d; cv(A,B,C,D,t,P,d);
#ifndef DEPTH
  vec4 cp=projectionMatrix*viewMatrix*vec4(P,1.); if(cp.w<-.7||abs(cp.x)>cp.w+1.4||abs(cp.y)>cp.w+1.8){ ${VOID} return; }
  bool pres=distance(P,uCam)<uNRF*(.82+.3*fract(iC.z*37.));
#ifdef NEAR
  if(!pres){ ${VOID} return; }
#else
  if(pres){ ${VOID} return; }
#endif
#endif
  vec4 p0=ggPheno(row,0), p3=ggPheno(row,3), p4=ggPheno(row,4), E=sg(S,4), F=sg(S,5), I0=tr(S,0), I2=tr(S,2), I5=tr(S,5);
  float comp=inversesqrt(clamp(f,.03,1.)), ouv=fin?1.:smoothstep(.12,.92,bl), gros=sqrt(sc)*comp*smoothstep(.0,.14,bl)*mix(.42,1.,ouv);
  float port=smoothstep(-.7,.1,s6.z), az=iC.z*6.2831853, an=mix(1.25,.25,smoothstep(.86,1.,t)); vec3 u=normalize(E.xyz-d*dot(E.xyz,d)), v=cross(d,u), si=u*cos(az)+v*sin(az);
  vec3 X=normalize(d*cos(an)+si*sin(an)+UP*mix(-.5,.45,port)); float ep=(.012+(.10+1.9*ggPheno(row,7).w)*h0.y*h0.y*.95)*mix(1.,comp,.5)*I4.z; vec3 P2=P+X*(ep+A.w*.6);   // éperon qui porte le corymbe
  float ga=(j+h.y*.6)*2.39996+az, ec=nf<1.5?.12:mix(.35,1.15,sqrt((j+.5)/nf)); vec3 ua=normalize(cross(X,vec3(.03,1.,.05))), va=cross(ua,X);
  vec3 k=normalize(X*cos(ec)+(ua*cos(ga)+va*sin(ga))*sin(ec));                    // direction du pédoncule
  float pl=(R*1.35+.012)*(.75+.6*h.z)*(nf<1.5?.45:1.)*mix(1.,comp,.6); vec3 K=P2+k*pl-UP*pl*.25*p6.w;   // centre de la fleur
  vec3 a=normalize(k+UP*.35*port-UP*1.7*smoothstep(.35,1.,p6.w)*(.5+.5*h.w)+(h.xyz-.5)*.35);   // axe de la fleur
  float g=ggGust(P.xz)+.03; a=normalize(a+vec3(uWind.x,0.,uWind.y)*g*.22*sin(uTime*3.3+h.w*30.)+.0001);
  vec3 e1=normalize(cross(a,vec3(.31,.2,.93))), e2=cross(a,e1), pos, n; float x=position.x, y=position.y, i=aP.x; R*=gros; vA=vec4(x,y,0.,aP.y);
  if(aP.y<.5){                                                                      // un pétale
    float m=p0.w, la=0.; if(i>=m){ i-=m; la=1.; m=max(3.,floor(p0.w*.88+.5)); if(i>=m){ i-=m; la=2.; m=max(3.,floor(p0.w*.76+.5)); } }
    vec2 hp=h4(vec2(iC.z*917.+j*7.,aP.x+11.)).xy; if(la>=p6.y||i>=m||(fin&&hp.x>bl*1.04)){ ${VOID} return; }
    float fi=(i+la*.5)/m*6.2831853+(hp.y-.5)*.16, lo=R*p3.x*(1.-.2*la), nt=p3.w, el=mix(1.5,p4.y+la*.32+(hp.x-.5)*.14,ouv), cu=p4.x*ouv*.8; vec3 er=e1*cos(fi)+e2*sin(fi), es=cross(a,er);
    float w;
#ifdef NEAR
    w=x<.05?.26:x<.35?1.02:x<.9?1.06:nt>.02?.86:.5; vX=vec4(p3.z,nt,p3.y,m); vA.y=y*w; w*=.5*p3.y*lo;                  // la silhouette exacte est découpée dans le fragment
#else
    w=prof(x,p3.z)*1.28; if(x>.99) w=nt*.4; if(x<.05) w=.16; w*=.5*p3.y*lo;
#endif
    float te=el+cu*x*.55, tt=el+cu*x*1.1, on=p4.z*sin(x*9.+y*3.+hp.x*20.)*.10*x; vec3 dir=er*cos(te)+a*sin(te); n=normalize(a*cos(tt)-er*sin(tt));
    pos=K+dir*x*lo+es*y*w+n*(y*y*w*.34+on*lo); n=normalize(n-es*y*.55*(1.-ouv*.35)-dir*on*2.); vA.z=la;
  } else if(aP.y<1.5){ float cr=R*ggPheno(row,2).w*.62*mix(.5,1.,ouv)*smoothstep(.0,.3,bl); pos=K+(e1*cos(y)+e2*sin(y))*cr*x+a*(cr*(.35+ggPheno(row,5).z)*sqrt(max(1.-x*x,0.))+R*.03); n=normalize(a*(1.02-x)+(e1*cos(y)+e2*sin(y))*x);
  } else if(aP.y<2.5){ if(i>=ggPheno(row,5).w||(fin&&h.y>bl)){ ${VOID} return; } vec2 q=h4(vec2(iC.z*917.+i,j)).xy; float b=i*2.39996, c=mix(.35,.85,q.x)*mix(.3,1.,ouv), sl=R*p6.x*mix(.55,1.,q.y)*ouv; vec3 q3=normalize(a*cos(c)+(e1*cos(b)+e2*sin(b))*sin(c)), co=normalize(cross(q3,uCam-K)+1e-4);
    pos=K+q3*sl*x+co*y*mix(.0003,.0008,x)*(.6+R*14.); n=a;
  } else if(aP.y<3.5){ bool e=i>.5; if(e&&j>.5){ ${VOID} return; } vec3 q3=e?mix(P,P2,x):mix(P2,K,x)+UP*x*(1.-x)*pl*.12, co=normalize(cross(e?X:k,uCam-K)+1e-4); pos=q3+co*y*(e?.0015-.0007*x:.0006); n=normalize(normalize(uCam-K)+co*y*1.6); vA.z=i;
  } else { if(fin&&h.y>bl) { ${VOID} return; } float rr=R*p3.x*mix(.62,.9,clamp(p3.y*p0.w*.18,0.,1.))*(1.-.35*smoothstep(.3,1.2,p4.y)); pos=K+(e1*x+e2*y)*rr+a*rr*(.25+.5*max(sin(p4.y),0.)); n=a; }
  vec3 wp=pose(pos+vent(P,mix(F.x,F.y,t),I0,I5)+vec3(uWind.x,-.15,uWind.y)*g*pl*(.12+.2*sin(uTime*3.6+iC.z*50.)),I0,I2,tr(S,6));
#ifndef DEPTH
  vec4 I3=tr(S,3); vec3 cr=(P-I3.xyz)/vec3(I3.w,I5.z,I3.w);
  vW=wp; vN=couche(n,I2); vF=vec4(row,max(sg(S,7).x,I4.w)*.8,h.w,j); vY=vec4(mix(.62,1.05,smoothstep(.2,1.,length(cr))),fin?1.-bl:0.,1.-ouv,0.);
#endif
  gl_Position=projectionMatrix*viewMatrix*vec4(wp,1.);
}`;
  const FLOWER_F = /* glsl */`
varying vec3 vW,vN; varying vec4 vA; flat varying vec4 vF,vX,vY;
void main(){
  vec3 V=normalize(cameraPosition-vW), N=normalize(vN); if(dot(N,V)<0.) N=-N; float al=1.; int pc=int(vA.w+.5); float row=vF.x, t=vA.x, y=vA.y, ao=vY.x, tr=.55, gl=.0; vec3 a,A=ggPheno(row,0).rgb; vec4 p1=ggPheno(row,1),p5=ggPheno(row,5);
  if(pc==0||pc==4){
#ifdef NEAR
    if(pc==0){ float tip=vX.x, nt=vX.y, w=pow(max(sin(PI*pow(clamp(t*mix(1.,.91,smoothstep(0.,.25,nt)),0.,1.),mix(.62,.86,tip))),0.),mix(.55,1.15,tip))*mix(1.,.94,tip); w=mix(max(w,.17),w,smoothstep(.0,.3,t)); float ay=abs(y), m=w-ay, co=max(ay-.18,0.);
      m=min(m,(1.-t-nt*.24*max(0.,1.-ay*2.8)-min(1.,nt*4.)*.42*co*co)*2.);      // échancrure au bout du pétale
      al=clamp(m/max(fwidth(m),1e-4)+.5,0.,1.); if(al<.12) discard; y/=max(w,.2); }
#endif
    if(pc==4) t=clamp(length(vec2(vA.x,vA.y)),0.,1.);
    float fo=.35+.65*ggPheno(row,4).w, k=0.; int m=int(p1.w+.5);
    if(m==1) k=1.-smoothstep(.05,.8,t); else if(m==2) k=1.-smoothstep(.24+.3*p5.x-.05,.24+.3*p5.x+.04,t);
    else if(m==3&&pc==0) k=smoothstep(.62-.3*p5.x,.95,max(abs(y),t*t)); else if(m==4&&pc==0) k=smoothstep(.34,.1,abs(fract(y*(1.5+2.*p5.x)+.5)-.5))*smoothstep(1.,.45,t)*.9;
    else if(m==5&&pc==0) k=smoothstep(.62,.72,texture2D(uNoise,vec2(t*.22,y*.09)*(1.5+p5.x)+vF.zw*.31).r)*smoothstep(1.,.75,t); else if(m>=3) k=.22;
    a=mix(A,p1.rgb,k*fo); a*=.86+.22*vF.z; if(m==0) a*=mix(.8,1.06,smoothstep(.0,.45,t)); if(pc==4) a=mix(a,ggPheno(row,2).rgb,.55*(1.-smoothstep(.1,.34,t)));
    ao*=mix(.62,1.,smoothstep(.0,.4,t)); a=mix(a,a*vec3(.85,.72,.55)+vec3(.02,.01,0.),vY.y*.35); a=mix(a,a*.75+vec3(.02,.04,.01),vY.z*.35*(1.-t));
  } else if(pc==1){ a=ggPheno(row,2).rgb*(.6+.5*texture2D(uNoise,vec2(vA.y*.35,t*.4)).a); tr=.1; }
  else if(pc==2){ vec3 c=ggPheno(row,2).rgb; a=t>.9?mix(c,vec3(.85,.55,.10),.5):mix(A,vec3(.75,.8,.6),.5); tr=.3; }
  else { a=vA.z>.5?ggPheno(row,10).rgb*.6:mix(vec3(.10,.15,.03),A*.4,.25); tr=vA.z>.5?0.:.2; }
  if(uSnow>0.) a=mix(a,vec3(.8,.86,.94),uSnow*.5*max(N.y,0.)); a*=1.-.12*uWet;
  vec3 c=ggLight(a,N,V,vW,tr,a,ao,gl+.35*uWet);
  float lu=p5.y*uNight; if(lu>.003&&pc!=3){ vec3 q=A/max(max(A.r,A.g),max(A.b,.05)); c+=mix(q*q,a,.2)*lu*(pc==0||pc==4?mix(.62,.26,t):.6)*(.8+.2*sin(uTime*.9+vF.z*20.)); }      // lueur de la couleur du pétale
  gl_FragColor=ggFinishPlant(c,vW,uGene>0.?mix(ggPheno(row,14).rgb,vec3(1.),.18):vec3(0.),vF.y*.5); gl_FragColor.a=al;
}`;

  /* ---------- fruits ---------- */
  const FRUIT_V = SEG + /* glsl */`
attribute vec4 iC; attribute float aP; varying vec3 vW,vN; varying float vY; flat varying vec4 vF;
void main(){
  int S=int(iC.x+.5); vec4 H=sg(S,7), I1=tr(S,1); float fr=H.y; if(fr<.03||I1.w<.5){ ${VOID} return; }
  vec4 A=sg(S,0),B=sg(S,1),C=sg(S,2),D=sg(S,3),E=sg(S,4),F=sg(S,5),I0=tr(S,0),I2=tr(S,2),I5=tr(S,5),h=h4(vec2(iC.z*617.,3.)); float row=D.w, R=ggPheno(row,13).w*.55*mix(.22,1.,smoothstep(.0,.65,fr))*(.85+.3*h.x);
  vec3 P,d; cv(A,B,C,D,iC.y,P,d); if(distance(P,uCam)>mix(28.,46.,h.y)){ ${VOID} return; }
  vec3 u=normalize(E.xyz-d*dot(E.xyz,d)), v=cross(d,u); float az=iC.z*6.2831853, st=.02+1.5*R+.035*h.z; vec3 si=u*cos(az)+v*sin(az), K=P+si*(A.w+.02+.10*h.w*h.w+R*.5)-vec3(0.,st+R,0.);
  float g=ggGust(P.xz)+.03, ba=sin(uTime*2.6+h.w*30.)*g*.35; vec3 os=vec3(uWind.x,0.,uWind.y)*ba, up=normalize(vec3(0.,1.,0.)-os), e1=normalize(cross(up,vec3(.3,.1,.9))), e2=cross(up,e1), n, pos;
  vec3 haut=P+si*A.w; K+=os*(st+R)*.7;
  if(aP>.5){ vec3 co=normalize(cross(up,uCam-K)+1e-4); pos=mix(haut,K+up*R*.8,position.x)+co*position.y*.0011; n=normalize(uCam-K); vY=2.; }
  else { vec3 q=position; float cr=1.-.20*exp(-dot(q.xz,q.xz)*9.)*step(0.,q.y); pos=K+(e1*q.x+up*q.y*.94+e2*q.z)*R*cr; n=normalize(e1*q.x+up*q.y+e2*q.z); vY=q.y; }
  vec3 wp=pose(pos+vent(P,mix(F.x,F.y,iC.y),I0,I5),I0,I2,tr(S,6));
  vW=wp; vN=couche(n,I2); vF=vec4(row,max(H.x,tr(S,4).w)*.6,fr,h.y); gl_Position=projectionMatrix*viewMatrix*vec4(wp,1.);
}`;
  const FRUIT_F = /* glsl */`
varying vec3 vW,vN; varying float vY; flat varying vec4 vF;
void main(){ vec3 V=normalize(cameraPosition-vW), N=normalize(vN); vec3 a=mix(vec3(.10,.17,.035),ggPheno(vF.x,13).rgb,smoothstep(.42,.92,vF.z+(vF.w-.5)*.2+vY*.06)); float gl=.55;
  if(vY>1.5){ a=vec3(.09,.10,.03); gl=0.; } else a*=mix(.8,1.1,smoothstep(-1.,.8,vY));
  if(uSnow>0.) a=mix(a,vec3(.8,.86,.94),uSnow*smoothstep(.3,.8,N.y)*.8);
  gl_FragColor=ggFinishPlant(ggLight(a,N,V,vW,.18,a,.95,gl),vW,uGene>0.?ggPheno(vF.x,14).rgb:vec3(0.),vF.y); }`;

  /* =====================================================================
     Géométries de base (partagées par tous les arbres)
     ===================================================================== */
  const geoOf = (pos, idx, extra, size) => { const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(new Float32Array(pos), 3)); if (extra) g.setAttribute('aP', new T.BufferAttribute(new Float32Array(extra), size)); g.setIndex(idx); return g; };
  function tube(rad, ts) {
    const p = [], ix = []; for (const t of ts) for (let i = 0; i <= rad; i++) p.push(i / rad, t, 0);
    for (let k = 0; k < ts.length - 1; k++) for (let i = 0; i < rad; i++) { const a = k * (rad + 1) + i, b = a + rad + 1; ix.push(a, a + 1, b, a + 1, b + 1, b); }
    return geoOf(p, ix);
  }
  // un bouquet de NL feuilles ; niveau 0 : limbe plié en sections + ramille, 1 : hexagone, 2 : losange
  function leafCluster(level) {
    const p = [], ix = [], a = [], add = (x, y, j, k) => { p.push(x, y, j); a.push(k); return p.length / 3 - 1; };
    for (let j = 0; j < NL; j++) {
      if (level === 0) {
        const xs = [-0.17, 0, 0.3, 0.66, 1]; let prev = null;
        for (const x of xs) { const r = [add(x, -1, j, 0), add(x, 0, j, 0), add(x, 1, j, 0)]; if (prev) for (let q = 0; q < 2; q++) ix.push(prev[q], r[q], prev[q + 1], r[q], r[q + 1], prev[q + 1]); prev = r; }
      } else if (level === 1) { const b = add(0, 0, j, 0), l1 = add(0.28, -1, j, 0), r1 = add(0.28, 1, j, 0), l2 = add(0.66, -1, j, 0), r2 = add(0.66, 1, j, 0), t = add(1, 0, j, 0); ix.push(b, l1, r1, l1, l2, r1, l2, r2, r1, l2, t, r2); }
      else { const b = add(0, 0, j, 0), l = add(0.42, -1, j, 0), r = add(0.42, 1, j, 0), t = add(1, 0, j, 0); ix.push(b, l, t, b, t, r); }
    }
    if (level === 0) for (let b = 0; b < 3; b++) { let pr = null; const k = b ? 3 : 5; for (let i = 0; i <= k; i++) { const r = [add(i / k, -1, b, 1), add(i / k, 1, b, 1)]; if (pr) ix.push(pr[0], r[0], pr[1], r[0], r[1], pr[1]); pr = r; } }
    return geoOf(p, ix, a, 1);
  }
  // un corymbe de NF fleurs ; niveau 0 : tout, 1 : pétales en losange + cœur, 2 : une rosace par fleur
  function flowerCluster(level, petals) {
    const p = [], ix = [], a = [], add = (x, y, j, i, k) => { p.push(x, y, j); a.push(i, k); return p.length / 3 - 1; };
    for (let j = 0; j < NF; j++) {
      if (level < 2) for (let i = 0; i < petals; i++) {
        if (level === 0) { let pr = null; for (const x of [0, 0.32, 0.7, 1]) { const r = [add(x, -1, j, i, 0), add(x, 0, j, i, 0), add(x, 1, j, i, 0)]; if (pr) for (let q = 0; q < 2; q++) ix.push(pr[q], r[q], pr[q + 1], r[q], r[q + 1], pr[q + 1]); pr = r; } }
        else { const b = add(0, 0, j, i, 0), l = add(0.62, -1, j, i, 0), r = add(0.62, 1, j, i, 0), t = add(1, 0, j, i, 0); ix.push(b, l, t, b, t, r); }
      }
      if (level === 0) {
        const n = 7, rings = [0.6, 1]; const c = add(0, 0, j, 0, 1), rows = rings.map(x => Array.from({ length: n }, (_, i) => add(x, i / n * TAU, j, 0, 1)));
        for (let i = 0; i < n; i++) { const q = (i + 1) % n; ix.push(c, rows[0][i], rows[0][q], rows[0][i], rows[1][i], rows[0][q], rows[0][q], rows[1][i], rows[1][q]); }
        for (let i = 0; i < 10; i++) { const s = [0, 1].map(x => [add(x, -1, j, i, 2), add(x, 1, j, i, 2)]); for (let q = 0; q < 1; q++) ix.push(s[q][0], s[q + 1][0], s[q][1], s[q + 1][0], s[q + 1][1], s[q][1]); }
        for (let b = 0; b < (j ? 1 : 2); b++) { let pr = null; for (const x of [0, 1]) { const r = [add(x, -1, j, b, 3), add(x, 1, j, b, 3)]; if (pr) ix.push(pr[0], r[0], pr[1], r[0], r[1], pr[1]); pr = r; } }
      } else if (level === 1) { const q = [0, 1, 2, 3].map(i => add(1, i / 4 * TAU, j, 0, 1)); ix.push(q[0], q[1], q[2], q[0], q[2], q[3]); }
      else { const q = [0, 1, 2, 3, 4].map(i => add(Math.cos(i / 5 * TAU), Math.sin(i / 5 * TAU), j, 0, 4)); ix.push(q[0], q[1], q[2], q[0], q[2], q[3], q[0], q[3], q[4]); }
    }
    return geoOf(p, ix, a, 2);
  }
  function fruitGeo() {
    const g = new T.SphereGeometry(1, 12, 8), p = Array.from(g.attributes.position.array), ix = Array.from(g.index.array), a = new Array(p.length / 3).fill(0), o = p.length / 3;
    p.push(0, -1, 0, 0, 1, 0, 1, -1, 0, 1, 1, 0); a.push(1, 1, 1, 1); ix.push(o, o + 2, o + 1, o + 1, o + 2, o + 3); return geoOf(p, ix, a, 1);
  }

  const mix32 = (a, k) => { let x = Math.imul(a ^ Math.imul(k + 1, 0x9E3779B1), 0x85EBCA6B); x ^= x >>> 13; x = Math.imul(x, 0xC2B2AE35); return (x ^ (x >>> 16)) >>> 0; };

  /* =====================================================================
     Vue d'un arbre : ses instances, réutilisée d'un arbre à l'autre
     ===================================================================== */
  class View {
    constructor(gfx, block) {
      this.g = gfx; this.block = block; this.base = block * SLOTS; this.sphere = new T.Sphere(); this.genomes = []; this.tree = null;
      const at = (n, k) => { const b = new T.InstancedBufferAttribute(new Float32Array(n * k), k); b.setUsage(T.DynamicDrawUsage); return b; };
      this.aThick = at(SLOTS, 1); this.aThin = at(SLOTS, 1); this.aLeaf = at(LEAF_MAX, 4); this.aFlower = null; this.mk = at;
      this.cumL = new Uint16Array(BUCKETS + 1); this.cumF = new Uint16Array(BUCKETS + 1); this.geos = {};
      const mesh = (mat, dep, casc, bind) => { const m = new T.Mesh(this.geo('t2', gfx.G.t2, 'iS', this.aThick), mat); m.matrixAutoUpdate = false; m.boundingSphere = this.sphere; m.visible = false; m.userData.tree = this; if (bind) m.onBeforeRender = bind; gfx.scene.add(m); if (dep) gfx.gfx.addCaster(m, dep, casc); return m; };
      const pass = (cum, k) => (r, s, cam, geo) => { const A = gfx.gfx.camA, B = gfx.gfx.camB, f = k === 0 ? this.fL : this.fF; geo.instanceCount = cum[Math.min(BUCKETS, Math.ceil(f * (cam === B ? SH_B : cam === A ? SH_A : 1) * BUCKETS))]; };
      this.thick = mesh(gfx.M.woodHi, gfx.M.woodD, 3); this.thin = mesh(gfx.M.woodHi, gfx.M.woodD, 1);
      this.leaf = mesh(gfx.M.leaf, null, 0, pass(this.cumL, 0));
      this.shade = mesh(gfx.M.leaf, gfx.M.leafD, 3, pass(this.cumL, 0)); this.shade.layers.disable(0); this.shade.geometry = this.geo('ls', gfx.G.l2, 'iC', this.aLeaf); // ombre du feuillage : géométrie légère, hors de la vue
      this.flower = mesh(gfx.M.flower, null, 0, pass(this.cumF, 1)); this.shadeF = mesh(gfx.M.flower, gfx.M.flowerD, 3, pass(this.cumF, 1)); this.shadeF.layers.disable(0);
      this.fL = this.fF = 1;
    }
    geo(key, base, name, attr) {
      let g = this.geos[key]; if (g) return g;
      g = this.geos[key] = new T.InstancedBufferGeometry(); g.index = base.index; for (const k in base.attributes) g.setAttribute(k, base.attributes[k]); g.setAttribute(name, attr); g.instanceCount = 0; return g;
    }
    bind(tree) { this.tree = tree; this.topo = this.geoV = -1; this.alive = tree.dead ? 0 : 1; this.wait = 0; this.nL = this.nF = this.nA = this.nB = 0; this.fruits = 0; this.hot = false; this.built = false; this.dist = 1; }
    free() { for (const g of this.genomes) this.g.gfx.pheno.release(g); this.genomes.length = 0; this.tree = null; for (const m of [this.thick, this.thin, this.leaf, this.shade, this.flower, this.shadeF]) m.visible = false; }
  }

  /* =====================================================================
     Le module
     ===================================================================== */
  class TreesGfx {
    constructor(game) {
      this.game = game; const gfx = this.gfx = game.gfx; this.scene = gfx.scene;
      this.seg = new Float32Array(BLOCKS * SLOTS * SEGW); this.tre = new Float32Array(BLOCKS * 32);
      const tex = (d, w, h) => { const t = new T.DataTexture(d, w, h, T.RGBAFormat, T.FloatType); t.minFilter = t.magFilter = T.NearestFilter; t.generateMipmaps = false; t.needsUpdate = true; return t; };
      this.segTex = tex(this.seg, 2048, BLOCKS * 2); this.treTex = tex(this.tre, 8, BLOCKS);
      const u = this.un = { uSeg: { value: this.segTex }, uTre: { value: this.treTex }, uNR: { value: 7 }, uNRF: { value: 5 } }, two = T.DoubleSide;
      const mat = (vertex, fragment, side, defines, a2c) => gfx.material({ vertex, fragment, uniforms: u, side, defines, alphaToCoverage: a2c });
      const M = this.M = {
        woodHi: mat(WOOD_V, WOOD_F, T.FrontSide, { RELIEF: 1 }), woodLo: mat(WOOD_V, WOOD_F, T.FrontSide),
        leaf: mat(LEAF_V, LEAF_F, two), leafN: mat(LEAF_V, LEAF_F, two, { NEAR: 1 }, true), flower: mat(FLOWER_V, FLOWER_F, two), flowerN: mat(FLOWER_V, FLOWER_F, two, { NEAR: 1 }, true), fruit: mat(FRUIT_V, FRUIT_F, two),
      };
      M.woodD = gfx.depthMaterial(M.woodLo); M.leafD = gfx.depthMaterial(M.leaf); M.flowerD = gfx.depthMaterial(M.flower);
      const G = this.G = {
        t0: tube(28, [0, .025, .06, .11, .18, .27, .38, .5, .62, .74, .85, .93, .97, 1]), t1: tube(14, [0, .04, .12, .3, .55, .8, .95, 1]), t2: tube(8, [0, .08, .4, .75, 1]),
        s0: tube(7, [0, .06, .2, .45, .7, .9, .965, 1]), s1: tube(5, [0, .25, .6, .92, 1]), s2: tube(3, [0, .5, 1]),
        l0: leafCluster(0), l1: leafCluster(1), l2: leafCluster(2), f2: flowerCluster(2), fruit: fruitGeo(),
      };
      for (const n of [8, 24]) { G['f0' + n] = flowerCluster(0, n); G['f1' + n] = flowerCluster(1, Math.min(n, 16)); }
      // bouquets détaillés, tous arbres confondus, dans un rayon de quelques mètres
      const near = (base, n, m) => { const g = new T.InstancedBufferGeometry(); g.index = base.index; for (const k in base.attributes) g.setAttribute(k, base.attributes[k]); const a = new T.InstancedBufferAttribute(new Float32Array(n * 4), 4); a.setUsage(T.DynamicDrawUsage); g.setAttribute('iC', a); g.instanceCount = 0; const o = new T.Mesh(g, m); o.frustumCulled = false; o.matrixAutoUpdate = false; this.scene.add(o); return o; };
      this.lists = [[G.l0, NEAR_LEAF, M.leafN], [G.l1, MID_LEAF, M.leaf], [G.f08, NEAR_FLOWER, M.flowerN], [G.f18, MID_FLOWER, M.flower], [G.f024, NEAR_FLOWER, M.flowerN], [G.f124, MID_FLOWER, M.flower]].map(([b, cap, m]) => { const mesh = near(b, cap, m); return { mesh, cap, a: mesh.geometry.attributes.iC, n: 0 }; });
      this.fruit = near(G.fruit, FRUIT_MAX, M.fruit);
      this.views = new Map(); this.pool = []; this.freeBlocks = []; for (let i = BLOCKS - 1; i >= 0; i--) this.freeBlocks.push(i);
      this.nearAt = new T.Vector3(1e9, 0, 0); this.nearDir = new T.Vector3(); this.dir = new T.Vector3(); this.cone = this.nearCone = 0; this.nearDirty = true; this.nearT = 0; this.fruitDirty = true; this.fruitT = 0; this.segNear = new Uint8Array(SLOTS); this.tmp = new Float32Array(LEAF_MAX * 4); this.set = new Set(); this.lp = {};
      this.hiTree = null; this.hiSet = new Set(); this.stats = { rebuilds: 0, writes: 0, ms: 0 };
      GG.on('tree:add', t => this._add(t)); GG.on('tree:remove', t => this._remove(t)); GG.on('quality', () => { this.nearDirty = true; });
      for (const t of game.world.trees) this._add(t); for (const v of this.views.values()) this._rebuild(v, true); this.update(0);
    }
    _add(t) { if (this.views.has(t)) return; const v = this.pool.pop() || (this.freeBlocks.length ? new View(this, this.freeBlocks.pop()) : null); if (!v) return; v.bind(t); this.views.set(t, v); }
    _remove(t) { const v = this.views.get(t); if (!v) return; if (this.hiTree === t) this.highlight(null); v.free(); this.views.delete(t); this.pool.push(v); this.nearDirty = this.fruitDirty = true; }

    /* Surligne un tronçon, la branche qu'il porte (branche = true), ou tout l'arbre (seg null). highlight(null) efface. */
    highlight(tree, seg, branche) {
      if (tree === this.hiTree && (seg || null) === this.hiSeg && !!branche === this.hiBr && (!seg || !branche || tree.topo === this.hiTopo)) return;
      this.hiTree = tree || null; this.hiSeg = seg || null; this.hiBr = !!branche; this.hiTopo = tree ? tree.topo : 0; this.hiSet.clear();
      if (tree && seg) { if (branche) for (const s of tree.descendants(seg)) this.hiSet.add(s); else this.hiSet.add(seg); const v = this.views.get(tree); if (v) v.hot = true; }
    }

    /* ---------- écriture des tronçons ---------- */
    _write(v, dt, first) {
      const t = v.tree, segs = t.segs, n = Math.min(segs.length, SLOTS), a = this.seg, B = v.base * SEGW, hi = this.hiSet, onIt = this.hiTree === t && this.hiSeg !== null, days = Math.max(0, this.game.world.time - (v.lastDay || 0));
      const k = first ? 1 : 1 - Math.exp(-(dt * 0.6 + days * 0.12)), kh = 1 - Math.exp(-dt * 9), c = [0, 0, 0], ue = this.ue || (this.ue = new Float32Array(SLOTS * 3)); let hot = false, fruits = 0, x0 = 1e9, x1 = -1e9, y1 = -1e9, y0 = 1e9, z0 = 1e9, z1 = -1e9;
      v.lastDay = this.game.world.time;
      for (let i = 0; i < n; i++) {
        const s = segs[i], o = B + i * SEGW, p = s.parent, ph = s.ph; s._gi = i;
        const lead = p ? p.kids[0] === s && s.order === p.order : true, po = p ? B + p._gi * SEGW : -1, L = Math.max(s.len, 1e-3), r0 = s.r0, r1 = s.r1;
        a[o] = s.p0[0]; a[o + 1] = s.p0[1]; a[o + 2] = s.p0[2]; a[o + 3] = r0; a[o + 4] = s.p1[0]; a[o + 5] = s.p1[1]; a[o + 6] = s.p1[2]; a[o + 7] = r1;
        a[o + 8] = s.t0[0]; a[o + 9] = s.t0[1]; a[o + 10] = s.t0[2]; a[o + 11] = L; a[o + 12] = s.t1[0]; a[o + 13] = s.t1[1]; a[o + 14] = s.t1[2]; a[o + 15] = s.genome.row;
        // repère transporté le long de la branche : l'écorce ne vrille pas et file d'un tronçon au suivant
        if (p) { const q = p._gi * 3; c[0] = ue[q]; c[1] = ue[q + 1]; c[2] = ue[q + 2]; } else { c[0] = 1; c[1] = 0; c[2] = 0.01; }
        const u = V.perp(s.t0, c, this.v0 || (this.v0 = [0, 0, 0])); a[o + 16] = u[0]; a[o + 17] = u[1]; a[o + 18] = u[2]; a[o + 19] = p ? a[po + 19] + a[po + 11] : 0;
        const w = V.perp(s.t1, u, this.v1 || (this.v1 = [0, 0, 0])), q = i * 3; ue[q] = w[0]; ue[q + 1] = w[1]; ue[q + 2] = w[2];
        const b0 = p ? a[po + 21] : 0, rm = (r0 + r1) * 0.5; a[o + 20] = b0; a[o + 21] = b0 + L * 0.085 * Math.min(1, 0.0042 / Math.max(rm, 1e-4)) * (1 + 0.8 * Math.max(0, -ph.tropism));
        const pr = p ? p.r1 : r0; a[o + 22] = p ? (lead ? Math.max(pr, r0) : Math.min(pr * 0.88, r0 * 2.1)) : r0;
        a[o + 23] = (lead ? 1 : 0) + (s.kids.length ? 0 : 2) + (p ? 0 : 4) + (s.grafted ? 8 : 0);
        const want = s.leafy * Math.min(1, 1.15 * L / s.target); s._la = s._la === undefined ? (first ? want : 0) : s._la + (want - s._la) * k;
        a[o + 24] = s._la; a[o + 25] = s.light; a[o + 26] = ph.tropism; a[o + 27] = ph.headCount;
        const wh = onIt && hi.has(s) ? 1 : 0; let h = s._hi || 0; if (v.hot) { h += (wh - h) * kh; if (Math.abs(wh - h) < 0.01) h = wh; else hot = true; s._hi = h; }
        a[o + 28] = h; a[o + 29] = s.fruit; a[o + 30] = (s.seed % 4096) / 4096; a[o + 31] = Math.max(0.003, lead ? 2.4 * pr : 1.15 * pr); if (s.fruit > 0.03) fruits++;
        const e = s.p1; if (e[0] < x0) x0 = e[0]; if (e[0] > x1) x1 = e[0]; if (e[1] < y0) y0 = e[1]; if (e[1] > y1) y1 = e[1]; if (e[2] < z0) z0 = e[2]; if (e[2] > z1) z1 = e[2];
      }
      v.hot = hot || (onIt && v.hot && hot); v.n = n; v.geoV = t.geo; v.wait = 0; if (fruits !== v.fruits) { v.fruits = fruits; this.fruitDirty = true; }
      v.bx = [x0, x1, Math.min(y0, t.y), y1, z0, z1]; this.stats.writes++;
      const tx = this.segTex; for (let r = 0; r * 256 < n; r++) tx.addUpdateRange((v.block * 2 + r) * 8192, Math.min(256, n - r * 256) * SEGW); tx.needsUpdate = true;
    }

    /* ---------- structure : listes d'instances ---------- */
    _rebuild(v, first) {
      const t = v.tree, segs = t.segs, pheno = this.gfx.pheno, old = v.genomes, keep = [], set = this.set; set.clear();
      for (const s of segs) if (!set.has(s.genome)) { set.add(s.genome); pheno.acquire(s.genome); keep.push(s.genome); }
      for (const g of old) pheno.release(g); v.genomes = keep;
      this._write(v, 0.016, first); v.topo = t.topo; v.built = true; this.stats.rebuilds++;
      const n = v.n, base = v.base, K = v.aThick.array, N = v.aThin.array; let a = 0, b = 0;
      for (let i = 0; i < n; i++) if (segs[i].r0 > 0.026) K[a++] = base + i; else N[b++] = base + i;
      v.nA = a; v.nB = b; this._flag(v.aThick, a); this._flag(v.aThin, b);
      // feuilles : le nombre de bouquets ne dépend que de l'ADN et de la longueur visée, leurs tirages que de la graine du tronçon
      let maxE = 0, d0 = 9, d1 = -9, petals = 0, tot = 0, totF = 0;
      const plan = this.plan || (this.plan = new Uint8Array(SLOTS * 2)), adult = t.mature;
      for (let i = 0; i < n; i++) {
        const s = segs[i], p = s.ph; plan[i] = plan[SLOTS + i] = 0; if (s.leafy <= 0 && !(s._la > 0.02)) continue;
        const L = p.leafSize, area = L * L * p.leafWidth * 0.62, dens = p.leafDensity * clamp(Math.sqrt(0.0042 / area), 0.8, 2.3);
        plan[i] = clamp(Math.round(s.target * 27 * dens), 3, 30); tot += plan[i]; if (p.evergreen > maxE) maxE = p.evergreen;
        if (adult) { plan[SLOTS + i] = clamp(Math.round(s.target * 62 * Math.pow(p.headCount, 1.25) * Math.pow(0.028 / p.flowerSize, 0.6)), 1, 30); totF += plan[SLOTS + i]; d0 = Math.min(d0, p.bloomDate); d1 = Math.max(d1, p.bloomDate + p.bloomLength); petals = Math.max(petals, p.petalLayers > 1 ? 24 : 8); }
      }
      v.maxE = maxE; v.d0 = d0; v.d1 = d1; v.petals = petals; v.nL = this._fill(v, segs, n, 0, Math.min(1, LEAF_MAX / Math.max(1, tot)), v.aLeaf, v.cumL, 11);
      if (totF && !v.aFlower) v.aFlower = v.mk(FLOWER_MAX, 4); v.nF = totF ? this._fill(v, segs, n, SLOTS, Math.min(1, FLOWER_MAX / totF), v.aFlower, v.cumF, 503) : 0;
      if (v.dist < 14) this.nearDirty = true; if (v.fruits) this.fruitDirty = true;
    }
    _flag(attr, n) { attr.clearUpdateRanges(); attr.addUpdateRange(0, Math.max(1, n * attr.itemSize)); attr.needsUpdate = true; }
    // écrit les bouquets triés par rang (tri par paquets) : dessiner moins d'instances garde toujours les mêmes
    _fill(v, segs, n, off, k, attr, cum, salt) {
      const tmp = this.tmp, out = attr.array, cap = out.length / 4, plan = this.plan, cnt = this.cnt || (this.cnt = new Uint16Array(BUCKETS + 1)); let m = 0; cnt.fill(0);
      for (let i = 0; i < n; i++) {
        const q = Math.max(plan[off + i] ? 1 : 0, Math.floor(plan[off + i] * k)), sd = segs[i].seed + salt;
        for (let j = 0; j < q && m < cap; j++) {
          const h = mix32(sd, j), rank = (h & 4095) / 4096, o = m * 4; let g = j * 0.618034 + ((h >>> 12) & 63) * 0.0022; g -= Math.floor(g);
          tmp[o] = v.base + i; tmp[o + 1] = Math.floor(j / q * 62) + (j === 0 ? 0.997 : 0.99 - 0.88 * g); tmp[o + 2] = (h >>> 18) / 16384; tmp[o + 3] = rank; cnt[(rank * BUCKETS | 0) + 1]++; m++;
        }
      }
      for (let i = 0; i < BUCKETS; i++) cnt[i + 1] += cnt[i]; cum.set(cnt);
      for (let i = 0; i < m; i++) { const o = i * 4, p = cnt[tmp[o + 3] * BUCKETS | 0]++ * 4; out[p] = tmp[o]; out[p + 1] = tmp[o + 1]; out[p + 2] = tmp[o + 2]; out[p + 3] = tmp[o + 3]; }
      this._flag(attr, m); return m;
    }

    /* ---------- bouquets détaillés autour de la caméra ---------- */
    // Les arbres proches sont dessinés par des listes communes, réduites aux tronçons du champ de vision : détaillées tout près, moyennes au-delà.
    _near(cam) {
      const R = this.un.uNR.value, RF = this.un.uNRF.value, kind = this.segNear, seg = this.seg, D = this.dir, cone = this.cone, lists = this.lists; for (const l of lists) l.n = 0;
      const [leafN, leafM, f8N, f8M, f24N, f24M] = lists;
      for (const v of [...this.views.values()].sort((a, b) => a.dist - b.dist)) {      // du plus proche au plus lointain : si une liste est pleine, ce sont les arbres du fond qui gardent leur modèle lointain
        v.near = v.built && v.dist < R * 1.12 + 1.9; if (!v.near) continue; const n0 = lists.map(l => l.n); let full = false;
        for (let i = 0; i < v.n; i++) {                              // 1 détaillé, 2 moyen, 4 fleur détaillée, 8 fleur moyenne
          const o = (v.base + i) * SEGW, dx = (seg[o] + seg[o + 4]) * 0.5 - cam.x, dy = (seg[o + 1] + seg[o + 5]) * 0.5 - cam.y, dz = (seg[o + 2] + seg[o + 6]) * 0.5 - cam.z, r = seg[o + 11] * 0.6 + 0.9, q = Math.sqrt(dx * dx + dy * dy + dz * dz);
          kind[i] = q - r > 0.4 && dx * D.x + dy * D.y + dz * D.z < cone * q ? 0 : (q - r < R * 1.12 ? 1 : 0) + (q + r > R * 0.82 ? 2 : 0) + (q - r < RF * 1.12 ? 4 : 0) + (q + r > RF * 0.82 ? 8 : 0);
        }
        const copy = (A, n, l, bit, max) => { const B = l.a.array, cap = l.cap; let m = l.n; for (let i = 0, e = n * 4; i < e; i += 4) if (kind[A[i] - v.base] & bit && A[i + 3] < max) { if (m >= cap) { full = true; break; } const o = m++ * 4; B[o] = A[i]; B[o + 1] = A[i + 1]; B[o + 2] = A[i + 2]; B[o + 3] = A[i + 3]; } l.n = m; };
        if (v.shade.visible) { copy(v.aLeaf.array, v.nL, leafN, 1, v.fL + 0.08); copy(v.aLeaf.array, v.nL, leafM, 2, v.fL + 0.08); }
        if (v.shadeF.visible) { const F = v.aFlower.array, k = v.petals === 8; copy(F, v.nF, k ? f8N : f24N, 4, v.fF + 0.08); copy(F, v.nF, k ? f8M : f24M, 8, v.fF + 0.08); }
        if (full) { lists.forEach((l, i) => { l.n = n0[i]; }); v.near = false; }
      }
      for (const l of lists) { l.mesh.geometry.instanceCount = l.n; l.mesh.visible = l.n > 0; if (l.n) this._flag(l.a, l.n); }
      this.nearAt.copy(cam); this.nearDir.copy(D); this.nearCone = cone; this.nearDirty = false; this.nearT = 0;
    }
    _fruits() {
      const a = this.fruit.geometry.attributes.iC, A = a.array; let m = 0;
      for (const v of this.views.values()) { if (!v.built || !v.fruits || v.topo !== v.tree.topo) continue; const segs = v.tree.segs; for (let i = 0; i < v.n; i++) { const s = segs[i]; if (s.fruit <= 0.03) continue; const q = 2 + mix32(s.seed, 91) % 3; for (let j = 0; j < q && m < FRUIT_MAX; j++) { const h = mix32(s.seed, 200 + j), o = m++ * 4; A[o] = v.base + i; A[o + 1] = 0.35 + 0.62 * ((h & 1023) / 1024); A[o + 2] = ((h >>> 10) & 4095) / 4096; A[o + 3] = 0; } } }
      this.fruit.geometry.instanceCount = m; this.fruit.visible = m > 0; if (m) this._flag(a, m); this.fruitDirty = false; this.fruitT = 0;
    }

    /* ---------- chaque image ---------- */
    update(dt) {
      const g = this.gfx, Q = g.quality, w = this.game.world, cam = g.camera.position, y = w.yearFrac, tre = this.tre, t0 = performance.now(), dead = w.trees;
      this.un.uNR.value = 6.2 * Math.min(1.3, 0.5 + 0.5 * Q.lod); this.un.uNRF.value = 3 * Math.min(1.3, 0.5 + 0.5 * Q.lod);
      if (dead.length !== this.views.size) { for (const t of dead) this._add(t); if (dead.length !== this.views.size) for (const t of [...this.views.keys()]) if (!dead.includes(t)) this._remove(t); }
      // 1. mises à jour étalées : la structure d'abord, les arbres proches d'abord
      for (const v of this.views.values()) { const t = v.tree, bx = v.bx; let d = 60; if (bx) { const dx = Math.max(bx[0] - cam.x, 0, cam.x - bx[1]), dy = Math.max(bx[2] - cam.y, 0, cam.y - bx[3]), dz = Math.max(bx[4] - cam.z, 0, cam.z - bx[5]); d = Math.sqrt(dx * dx + dy * dy + dz * dz); } v.dist = d; v.wait += dt + 0.004; const ch = !v.built || t.topo !== v.topo; v.score = v.hot || ch || t.geo !== v.geoV ? (v.hot ? 1e6 : 0) + v.wait * (ch ? 3 : 1) / (4 + d) : 0; }
      for (let i = 0; i < 64; i++) {
        let best = null; for (const v of this.views.values()) if (v.score > 0 && (!best || v.score > best.score)) best = v;
        if (!best || (i > 0 && performance.now() - t0 > 1.4)) break;
        if (!best.built || best.tree.topo !== best.topo) this._rebuild(best, false); else this._write(best, Math.min(0.5, best.wait), false); best.score = 0;
      }
      if (this.hiTree && this.hiSeg && this.hiBr && this.hiTree.topo !== this.hiTopo) this.highlight(this.hiTree, this.hiTree.segs.includes(this.hiSeg) ? this.hiSeg : null, true);
      // 2. état de chaque arbre
      const lod = Q.lod, dens = Q.leaves;
      for (const v of this.views.values()) {
        if (!v.built) continue; const t = v.tree, o = v.block * 32, bx = v.bx, e = t.ph.evergreen, H = Math.max(t.height, 0.02), P = GG.leafPhase(y, 0, t.phase, this.lp);
        if (e < 0.5) { const k = 1 / (1 - e); P.autumn = Math.min(1, t.autumn * k); P.fall = Math.min(1, t.fall * k); P.leaf = t.leaf > e + 0.001 ? t.leaf : Math.min(P.leaf, t.leaf); }
        v.alive = GG.damp(v.alive, t.dead ? 0 : 1, 0.8, dt); if (v.alive < 0.02 && t.dead) v.alive = 0;
        const al = v.alive, cx = (bx[0] + bx[1]) / 2, cz = (bx[4] + bx[5]) / 2, R = Math.max(bx[1] - bx[0], bx[5] - bx[4]) / 2 + 0.35, top = bx[3] - t.y, d = v.dist, dl = d / lod;
        const f = clamp(Math.pow(8.5 / Math.max(dl, 8.5), 0.95) * Math.min(1, dens), 0.1, 1); v.fL = f; v.fF = f * clamp(Math.pow(7 / Math.max(dl, 7), 0.25), 0.5, 1);
        const old = clamp01(t.age / (GG.CFG.YEAR * 9)), hi = this.hiTree === t && !this.hiSeg ? 1 : 0; v.hiT = GG.damp(v.hiT || 0, hi, 9, dt); if (v.hiT < 0.004) v.hiT = 0;
        tre[o] = t.x; tre[o + 1] = t.y; tre[o + 2] = t.z; tre[o + 3] = H;
        tre[o + 4] = P.leaf; tre[o + 5] = Math.max(P.autumn, 1 - al); tre[o + 6] = P.fall; tre[o + 7] = al;
        tre[o + 8] = t.deadness; tre[o + 9] = t.lean; tre[o + 10] = t.leanDir; tre[o + 11] = t.sink;
        tre[o + 12] = cx; tre[o + 13] = t.y + top * 0.6; tre[o + 14] = cz; tre[o + 15] = R;
        tre[o + 16] = f; tre[o + 17] = t.mature ? v.fF : 0; tre[o + 18] = lerp(0.36, 1, clamp01(H / 1.7)); tre[o + 19] = v.hiT;
        tre[o + 20] = Math.min(0.34, 0.03 * H) * (1 - 0.6 * t.deadness) * (1 - t.sink); tre[o + 21] = (t.id * 2.399) % TAU; tre[o + 22] = Math.max(0.3, top * 0.52); tre[o + 23] = clamp01(0.75 * old + 0.5 * t.deadness); tre[o + 24] = t.trunkRadius;
        // sphère englobante, bascule comprise
        const s = v.sphere, hh = top * 0.5, L = t.lean; s.center.set(cx, t.y + hh, cz);
        if (L > 0) { const lx = Math.cos(t.leanDir), lz = Math.sin(t.leanDir), l = (cx - t.x) * lx + (cz - t.z) * lz, c = Math.cos(L), q = Math.sin(L); s.center.x += lx * (hh * q + l * c - l); s.center.z += lz * (hh * q + l * c - l); s.center.y = t.y + hh * c - l * q; }
        s.radius = Math.hypot(R, hh) + 0.6;
        // niveaux de détail
        const lv = dl < 11 ? 0 : dl < 30 ? 1 : 2, gA = v.geo('t' + lv, this.G['t' + lv], 'iS', v.aThick), gB = v.geo('s' + lv, this.G['s' + lv], 'iS', v.aThin), m = lv === 0 ? this.M.woodHi : this.M.woodLo;
        gA.instanceCount = v.nA; gB.instanceCount = v.nB; v.thick.geometry = gA; v.thin.geometry = gB; v.thick.material = v.thin.material = m; v.thick.visible = v.nA > 0; v.thin.visible = v.nB > 0;
        const feu = Math.max(v.maxE, P.leaf) * (1 - P.fall * (1 - v.maxE)) * al; v.leaf.visible = v.shade.visible = v.nL > 0 && feu > 0.004; if (v.leaf.visible) v.leaf.geometry = v.shade.geometry;
        const fv = v.nF > 0 && al > 0.5 && y > v.d0 - 0.02 && y < v.d1 + 0.02; if (fv !== v.shadeF.visible && d < 14) this.nearDirty = true; v.flower.visible = v.shadeF.visible = fv; if (fv) v.flower.geometry = v.shadeF.geometry = v.geo('f2', this.G.f2, 'iC', v.aFlower);
      }
      this.treTex.needsUpdate = true;
      // 3. listes proches et fruits
      // (seuls les bouquets du champ de vision élargi de 17° sont retenus : on refait la liste quand le regard tourne)
      const c = g.camera, h = Math.tan(c.fov * Math.PI / 360), D = this.dir.set(0, 0, -1).applyQuaternion(c.quaternion); this.cone = Math.cos(Math.atan(h * Math.hypot(1, c.aspect)) + 0.3);
      this.nearT += dt; this.fruitT += dt; if (this.nearDirty || D.dot(this.nearDir) < 0.978 || Math.abs(this.cone - this.nearCone) > 0.01 || this.nearAt.distanceToSquared(cam) > 0.5 || this.nearT > 1.5) this._near(cam);
      for (const v of this.views.values()) if (v.near) v.leaf.visible = v.flower.visible = false;
      if (this.fruitDirty && this.fruitT > 0.6 || dt === 0) this._fruits();
      this.stats.ms = performance.now() - t0;
    }
  }
  GG.TreesGfx = TreesGfx;
})(globalThis.GG);
