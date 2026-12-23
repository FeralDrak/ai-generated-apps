/* Genetic Garden — le décor permanent : sol, herbe, mare, clôture, haie et paysage lointain.
   Tout est calculé par code. L'herbe est faite de carreaux de brins calés sur le monde (rien ne glisse quand on marche),
   chaque brin a un rang : la distance, l'ombre et la qualité ne gardent que les premiers rangs, donc tout apparaît en fondu. */
'use strict';
(function (GG) {
  const T = THREE, { CFG, clamp, clamp01, lerp, smooth, TAU, terrain, noise2 } = GG, H2 = CFG.HALF, POND = CFG.POND, FENCE = 50.6;

  /* =====================================================================
     Plan du décor (sans GL : lisible par les autres modules dans GG.decor)
     ===================================================================== */
  const decor = GG.decor = (() => {
    const r = new GG.RNG(4242), gate = { x: 16, z: FENCE, w: 1.5 }, rocks = [], props = [];
    // le banc regarde le pré par-dessus la mare
    const a = 1.12, dir = [Math.cos(a), Math.sin(a)]; let d = POND.r; while (terrain.pondDist(POND.x + dir[0] * d, POND.z + dir[1] * d) < 1.3) d += 0.05;
    const bench = { x: POND.x + dir[0] * d, z: POND.z + dir[1] * d, yaw: Math.atan2(dir[0], dir[1]) };   // yaw : lacet d'une caméra assise (avant = -sin, -cos)
    const hives = [[27.2, 46.3, -0.12], [29.5, 46.8, 0.1]].map(([x, z, yaw]) => ({ x, z, yaw, y: terrain.height(x, z) + 0.36 }));
    const rock = (x, z, s) => rocks.push({ x, z, s, sx: r.range(0.85, 1.35), sy: r.range(0.55, 0.85), rot: r.range(0, TAU), v: r.int(3), seed: r.next() });
    for (const [b, q, s] of [[3.5, 1.12, 0.62], [3.66, 1.2, 0.34], [5.2, 1.14, 0.48], [0.1, 1.17, 0.4], [2.4, 1.2, 0.28]]) { let e = 6; const c = Math.cos(b), k = Math.sin(b); while (terrain.pondDist(POND.x + c * e, POND.z + k * e) < q) e += 0.05; rock(POND.x + c * e, POND.z + k * e, s); }
    for (const [x, z, s] of [[-33, -14, 1.15], [-31.6, -12.7, 0.5], [-34.4, -12.4, 0.36], [25, 8, 0.85], [26.3, 9.1, 0.4], [6, -31, 1.0], [7.5, -30.2, 0.42], [41, -36, 0.8], [-43, 38, 0.7], [19.5, 38.4, 0.3], [-19, 4, 0.38]]) rock(x, z, s);
    for (const k of rocks) props.push({ x: k.x, z: k.z, r: k.s * k.sx * 0.86, type: 'rocher' });
    for (const o of [-0.55, 0, 0.55]) props.push({ x: bench.x + Math.cos(bench.yaw) * o, z: bench.z - Math.sin(bench.yaw) * o, r: 0.36, type: 'banc' });
    for (const h of hives) props.push({ x: h.x, z: h.z, r: 0.44, type: 'ruche' });
    // sentier : du portillon au départ, puis au banc
    const path = [[gate.x, 62], [gate.x, FENCE], [15.2, 43], [CFG.SPAWN.x, CFG.SPAWN.z], [6.5, 35.6], [bench.x + dir[0] * 1.1 + 0.6, bench.z + dir[1] * 1.1]];
    return { gate, rocks, props, bench, hives, path };
  })();
  const distPath = (x, z) => {
    let m = 1e9; const p = decor.path;
    for (let i = 0; i < p.length - 1; i++) { const ax = p[i][0], az = p[i][1], dx = p[i + 1][0] - ax, dz = p[i + 1][1] - az, t = clamp01(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)); m = Math.min(m, Math.hypot(x - ax - dx * t, z - az - dz * t)); }
    return m;
  };
  /* Parcelles de la campagne : même découpage en JS (haies, bois) et en GLSL (cultures) */
  const LC = Math.cos(0.42), LS = Math.sin(0.42), LX = 92, LZ = 68;
  const fract = GG.fract, ghash = (x, y) => { x = fract(x * 123.34); y = fract(y * 456.21); const d = x * (x + 45.32) + y * (y + 45.32); return fract((x + d) * (y + d)); };
  function land(x, z) {
    let u = LC * x + LS * z, v = -LS * x + LC * z; const u0 = u, v0 = v; u += Math.sin(v0 * 0.021 + 1.3) * 9; v += Math.sin(u0 * 0.017 + 0.4) * 11;
    const gu = u / LX + 0.37, gv = v / LZ + 0.22, iu = Math.floor(gu), iv = Math.floor(gv), fu = gu - iu, fv = gv - iv;
    const eu = Math.min(fu, 1 - fu) * LX, ev = Math.min(fv, 1 - fv) * LZ, side = eu < ev ? 0 : 1;
    const bu = side ? iu : (fu < 0.5 ? iu : iu + 1), bv = side ? (fv < 0.5 ? iv : iv + 1) : iv;
    return { edge: Math.min(eu, ev), kind: ghash(iu + 7.3, iv + 7.3), border: GG.hash01(bu * 2 + side, bv * 7 + 91) };
  }

  /* =====================================================================
     GLSL propre au décor
     ===================================================================== */
  const GX = /* glsl */`
uniform sampler2D uField, uLitter, uMask;   // champs vivants, feuilles mortes, plan fixe (mare, hautes herbes, sentier)
uniform vec3 uGA, uGB;                      // herbe verte, herbe sèche (saison)
uniform vec4 uGS;                           // hauteur (m), sécheresse, épis, givre
uniform vec4 uGQ;                           // densité, taille d'un pixel à 1 m, niveau de l'eau, glace
vec4 gxM(vec2 p){ return textureLod(uMask,p/128.0+0.5,0.0); }
float gxDepth(float q){ return 1.25*pow(max(1.0-q*q,0.0),0.8); }   // profondeur d'eau selon la distance normée à la mare (même cuvette que GG.terrain)
vec4 gxF(vec2 p){ return textureLod(uField,p/128.0+0.5,0.0); }
// part de sol couverte d'herbe, 0..1
float gxCover(vec2 p, vec4 M, vec4 F){
  float n=ggNoise(p*0.047+0.31).g, b=ggNoise(p*0.29).g;
  return smoothstep(1.02,1.2,M.r+(b-0.5)*0.14)*mix(0.1,1.0,smoothstep(0.08,0.6,F.b+(n-0.5)*0.3))*(1.0-0.88*M.b*smoothstep(0.2,0.5,b+0.12))*mix(0.62,1.0,smoothstep(0.2,0.42,n+F.r*0.12));
}
// teintes de l'herbe en un point : verte, sèche, et part sèche ; partagé par les brins et le sol pour que rien ne se voie à la jonction
void gxTint(vec2 p, vec4 M, vec4 F, out vec3 g, out vec3 b, out float dry){
  vec4 n=ggNoise(p*0.0191+0.37), m=ggNoise(p*0.083+0.11);
  dry=clamp(uGS.y+(0.52-F.r)*0.85*(0.35+uGS.y)+(n.g-0.5)*0.55*(0.25+uGS.y)+(m.g-0.5)*0.45*(0.3+uGS.y)-0.35*M.g*(1.0-uGS.y)-0.5*(1.0-smoothstep(1.1,1.7,M.r)),0.0,1.0);
  g=uGA*mix(vec3(1.2,1.06,0.86),vec3(0.8,0.93,1.05),clamp(n.r*0.7+F.g*0.55-0.1,0.0,1.0))*(0.8+0.4*m.r);
  b=uGB*(0.82+0.36*m.g);
  g*=mix(vec3(0.7,0.86,0.95),vec3(1.0),smoothstep(0.1,0.75,F.b));
}
float gxSheen(vec2 p){ return smoothstep(0.16,0.95,ggGust(p)); }   // dos des brins couchés par la rafale
// lumière sur l'herbe ; t = hauteur dans le brin 0..1 ; le pied reste dans l'ombre de ses voisins
vec3 gxLit(vec3 c, vec3 N, vec3 V, float sh, float t){
  float nl=dot(N,uSunDir), o=t*(2.0-t), dif=max((nl+0.3)/1.3,0.0), thru=pow(max(dot(V,-uSunDir),0.0),4.0), k=sh*mix(0.2,1.0,o);
  vec3 amb=mix(uGroundCol,uSkyCol,N.y*0.5+0.5)*mix(0.26,1.0,o);
  return c*(uSunCol*dif*k*0.86+amb)+c*vec3(1.25,1.25,0.62)*uSunCol*k*(0.1+0.95*thru);
}
`;
  // ombres lues au sommet : bien moins cher que par pixel sur des brins fins, et chaque brin garde sa propre lumière
  const GXV = /* glsl */`
float gxShV(vec3 wp){
  vec3 a=(uShMA*vec4(wp,1.0)).xyz; vec2 e=abs(a.xy-0.5); float s=1.0;
  if(max(e.x,e.y)<0.47){ float k=1.2*uShP.x, z=a.z-0.0006; s=0.25*(texture(uShA,vec3(a.xy+vec2(k,0.4*k),z))+texture(uShA,vec3(a.xy+vec2(-0.4*k,k),z))+texture(uShA,vec3(a.xy+vec2(-k,-0.4*k),z))+texture(uShA,vec3(a.xy+vec2(0.4*k,-k),z))); }
  else { vec3 b=(uShMB*vec4(wp+vec3(0.0,0.05,0.0),1.0)).xyz; vec2 f=abs(b.xy-0.5); float k=0.8*uShP.y, z=b.z-0.0009; if(max(f.x,f.y)<0.499&&b.z<1.0) s=0.5*(texture(uShB,vec3(b.xy+k,z))+texture(uShB,vec3(b.xy-k,z))); }
  float n=ggNoise(wp.xz*0.0021-uWindOff*0.0016).g;
  return mix(1.0,s,uShP.z)*(1.0-uShP.w*smoothstep(0.45,0.72,n));
}
vec2 gxTurn(vec2 r, float o){ if(o>3.5){ r.x=-r.x; o-=4.0; } return o<0.5?r:o<1.5?vec2(-r.y,r.x):o<2.5?-r:vec2(r.y,-r.x); }
`;
  // densité de l'herbe proche selon la distance (même formule des deux côtés)
  const dens = d => 1 / (1 + (d / 5.8) * (d / 5.8)) * (1 - smooth(20, 29, d));
  const PATCH_K = 1500, FAR_K = 288, R_NEAR = 30, R1 = 5.6, R2 = 14, R_FAR = 66;

  /* ---------- brins ---------- */
  const BLADE_V = /* glsl */`
attribute vec4 aB, iP; attribute vec3 aC;
varying vec3 vW,vN,vS; centroid varying vec3 vC,vT;   // vT : hauteur, travers, lumière reçue (au centroïde : le MSAA extrapolerait hors des brins fins)
void main(){
  float s=position.x, t=position.y; vec2 k=gxTurn(aC.xy,iP.z), xz=iP.xy+gxTurn(aB.xy-0.5,iP.z)*PATCH;
  vec4 M=gxM(xz), F=gxF(xz); float d=distance(xz,uCam.xz);
  #ifdef FAR
    float dn=smoothstep(13.0,25.0,d)*(1.0-smoothstep(46.0,64.0,d))*mix(1.0,0.55,smoothstep(26.0,46.0,d));
  #else
    float dn=1.0/(1.0+(d/5.8)*(d/5.8))*(1.0-smoothstep(20.0,29.0,d));
  #endif
  float want=gxCover(xz,M,F)*dn*uGQ.x, vis=clamp((want-aB.z)/(0.22*want+1e-5),0.0,1.0);
  if(vis<0.03){ gl_Position=vec4(2.0,2.0,2.0,1.0); return; }
  vec3 h=ggHash3(aB.w*91.7+iP.w*57.3), c2=ggHash3(aC.z*37.1+iP.w*23.9); vec4 n=ggNoise(xz*0.071+0.11);
  // hauteur : saison, sol, touffe, lumière
  float H=uGS.x*(0.58+0.72*n.g)*(0.62+0.55*h.y)*(0.72+0.5*c2.x)*mix(0.72,1.25,F.g)*mix(0.8,1.12,F.r)*mix(0.62,1.0,smoothstep(0.1,0.7,F.b));
  H*=(1.0+1.25*M.g)*(1.0-0.62*M.b)*(1.0-0.28*uSnow)*mix(0.35,1.0,vis);
  float ear=0.0;
  #ifndef FAR
    ear=step(1.0-0.022*uGS.z*(0.2+1.5*M.g+n.r*n.r),h.z)*step(0.5,uGS.z*2.0)*(1.0-uSnow); H*=1.0+ear*(0.9+0.5*h.x);
  #endif
  float a=h.x*6.2831853; vec2 dir=normalize(k*(1.6+c2.y)+vec2(cos(a),sin(a))*0.75+1e-4);
  float lean=(0.22+0.62*h.z)*(1.0-0.72*ear);
  vec3 w=ggSway(vec3(xz.x,0.0,xz.y),1.0,aC.z*6.0+h.y*2.0);
  vec2 bend=dir*lean*H+w.xz*H*(1.25-0.4*ear);
  // on écarte l'herbe autour des pieds
  vec2 fo=xz-uCam.xz; float fd=length(fo); float fk=smoothstep(0.42,0.1,fd)*step(uCam.y-ggHeight(uCam.xz),2.2); bend+=fo/max(fd,0.02)*fk*H*1.1; H*=1.0-0.45*fk;
  float bl=length(bend); bend*=min(1.0,0.92*H/max(bl,1e-4)); bl=min(bl,0.92*H); float sag=0.42*bl*bl/max(H*H,1e-6);
  float tb=t*sqrt(t); vec3 p=vec3(xz.x+bend.x*tb,ggHeight(xz)-0.012+H*t*(1.0-sag*t),xz.y+bend.y*tb);
  vec3 tan0=normalize(vec3(bend.x*1.5*sqrt(t+0.01),H*(1.0-2.0*sag*t)+1e-4,bend.y*1.5*sqrt(t+0.01)));
  // largeur : jamais plus fine qu'un pixel, et les brins s'élargissent quand ils se raréfient
  vec3 V0=normalize(uCam-p); vec2 sd=vec2(-dir.y,dir.x); vec2 fc=normalize(vec2(-V0.z,V0.x)+1e-4); sd=normalize(mix(sd,fc*(dot(sd,fc)<0.0?-1.0:1.0),0.35+0.45*smoothstep(3.0,14.0,d)));
  float w0=(0.0019+0.0019*h.y+0.0012*c2.z)*(1.0+0.5*M.g);
  #ifdef FAR
    w0=max(0.011+0.008*h.y,d*uGQ.y*0.62);
  #else
    w0=max(w0*(1.0+d*0.05),d*uGQ.y*0.44);
  #endif
  float pr=mix((1.0-t)*(0.75+1.1*t),0.0,step(0.999,t)); if(h.y<0.10&&d<14.0) w0*=1.9;
  if(ear>0.5) pr=t<0.7?0.2:0.85*sin(3.1416*clamp((t-0.66)/0.34,0.0,1.0));
  vec3 S=vec3(sd.x,0.0,sd.y), N=normalize(cross(S,tan0)); if(N.y<0.0) N=-N;
  p+=S*s*w0*pr; vW=p; vS=S*0.75;
  vN=normalize(mix(N,vec3(0.0,1.0,0.0),0.3+0.45*smoothstep(4.0,30.0,d)));
  // couleur
  vec3 g,b; float dry; gxTint(xz,M,F,g,b,dry);
  float isDry=smoothstep(-0.12,0.12,dry-mix(h.z,c2.y,0.45)*0.96-0.02);
  vec3 c=mix(g*(0.72+0.56*h.x)*mix(vec3(1.0),vec3(1.18,1.05,0.8),c2.x*0.6),b*(0.75+0.5*h.x),mix(isDry,dry,smoothstep(8.0,40.0,d)));
  c=mix(c,b,0.22*t*t*(0.4+dry)); if(ear>0.5) c=mix(c,mix(vec3(0.20,0.165,0.085),vec3(0.16,0.12,0.085),h.x)*(1.0-0.3*(1.0-uGS.y)),smoothstep(0.5,0.75,t)*0.85);
  float gu=gxSheen(xz); c*=1.0+0.42*gu*t;
  c*=1.0-0.18*uWet;
  c=mix(c,vec3(0.44,0.475,0.53),clamp(uSnow*1.2-0.45-0.5*h.y,0.0,0.7)*smoothstep(0.0,0.6,t)); c=mix(c,vec3(0.30,0.34,0.37),uGS.w*(0.12+0.38*t)*(0.4+0.6*h.z));
  vC=c; vT=vec3(mix(t,0.5+0.5*t,smoothstep(5.0,26.0,d)),s,gxShV(p+vec3(0.0,0.02,0.0)));
  gl_Position=projectionMatrix*viewMatrix*vec4(p,1.0);
}`;
  const BLADE_F = /* glsl */`
varying vec3 vW,vN,vS; centroid varying vec3 vC,vT;
void main(){
  float t=clamp(vT.x,0.0,1.0), s=clamp(vT.y,-1.0,1.0), sh=clamp(vT.z,0.0,1.0); vec3 V=normalize(cameraPosition-vW), N=normalize(vN+vS*s);
  vec3 c=max(vC,0.0)*(1.0-0.16*(1.0-smoothstep(0.0,0.3,abs(s))));
  c=gxLit(c,N,V,sh,t);
  vec3 H=normalize(V+uSunDir); c+=(uSunCol*sh*pow(max(dot(N,H),0.0),22.0)*0.085+uSkyCol*0.02)*t*(1.0+1.5*uWet);
  gl_FragColor=ggFinish(c,vW);
}`;
  /* ---------- feuilles mortes posées dans l'herbe ---------- */
  const LEAF_V = /* glsl */`
attribute vec4 aB, iP; varying vec3 vW,vN,vC; centroid varying vec2 vT;
void main(){
  vec2 xz=iP.xy+gxTurn(aB.xy-0.5,iP.z); float d=distance(xz,uCam.xz); vec4 L=textureLod(uLitter,xz/128.0+0.5,0.0);
  float want=L.a*(1.0-smoothstep(5.0,15.0,d)*0.7)*(1.0-smoothstep(14.0,19.0,d))*uGQ.x*1.3, vis=clamp((want-aB.z)*7.0,0.0,1.0)*(1.0-smoothstep(0.35,0.7,uSnow));
  if(vis<0.03){ gl_Position=vec4(2.0,2.0,2.0,1.0); return; }
  vec3 h=ggHash3(aB.w*77.7+iP.w*31.3); float a=h.x*6.2831853, sz=(0.018+0.019*h.y)*vis*(1.0+d*0.03);
  vec2 q=position.xy*vec2(1.0,0.62+0.25*h.z); vec3 l=vec3(q.x,abs(position.y)*(0.5*h.z-0.12)+q.x*q.x*(0.7*h.y-0.2),q.y);
  float ti=(h.z-0.5)*1.1; l.xy=ggRot(ti)*l.xy; vec2 r=ggRot(a)*l.xz; vec3 N=vec3(-sin(ti)*0.0,1.0,0.0); N.xz=ggRot(a)*vec2(ti*0.7,position.y*(0.6*h.z));
  vec3 p=vec3(xz.x+r.x*sz,ggHeight(xz)+0.004+0.028*h.y+l.y*sz,xz.y+r.y*sz);
  vec3 c=L.rgb*L.rgb; c=mix(c,vec3(0.12,0.070,0.034),0.18+0.7*h.y*h.y)*(0.62+0.6*h.z); c=mix(c,vec3(0.075,0.05,0.032),smoothstep(0.66,0.86,uYear)*0.82+(uYear<0.4?0.85:0.0));
  vC=c*(1.0-0.3*uWet); vW=p; vN=normalize(N); vT=vec2(gxShV(p+vec3(0.0,0.02,0.0)),position.y); gl_Position=projectionMatrix*viewMatrix*vec4(p,1.0);
}`;
  const LEAF_F = /* glsl */`
varying vec3 vW,vN,vC; centroid varying vec2 vT;
void main(){ vec3 V=normalize(cameraPosition-vW), N=normalize(vN); vec3 c=vC*(0.75+0.25*smoothstep(0.0,0.12,abs(vT.y))); gl_FragColor=ggFinish(gxLit(c,N,V,vT.x,0.62),vW); }`;

  /* ---------- sol ---------- */
  const GROUND_V = `varying vec3 vW,vN; void main(){ vW=position; vN=normal; gl_Position=projectionMatrix*viewMatrix*vec4(position,1.0); }`;
  const GROUND_F = /* glsl */`
varying vec3 vW,vN; uniform vec3 uL1,uL2,uL3; uniform float uRain;
vec2 gDx,gDy; vec4 gN(vec2 p, float s){ return textureGrad(uNoise,p*s,gDx*s,gDy*s); }
float bump(vec2 p, float peb){ float a=gN(p,0.83).g*0.05+gN(p+3.1,3.9).g*0.016; vec4 c=gN(p+(gN(p,1.1).rg-0.5)*0.16,1.7); return a+(1.0-smoothstep(0.22,0.6,c.b))*0.012*peb; }
void main(){
  vec2 p=vW.xz; vec3 V=cameraPosition-vW; float d=length(V); V/=d; gDx=dFdx(p); gDy=dFdy(p);
  float r=max(abs(p.x),abs(p.y)), inn=1.0-smoothstep(60.0,63.0,r); vec4 M=vec4(9.0,0.0,0.0,0.0), F=vec4(0.5,0.5,1.0,0.0), L=vec4(0.0);
  if(inn>0.0){ M=mix(M,gxM(p),inn); F=mix(F,gxF(p),inn); L=textureLod(uLitter,p/128.0+0.5,0.0); L.rgb*=L.rgb; L.a*=inn; }
  // sous l'eau : on déplace un peu la lecture pour faire trembler le fond
  float dep=gxDepth(M.r);
  if(dep>0.0){ vec2 wv=ggNoise(p*0.21+uTime*0.021).rg+ggNoise(p*0.47-uTime*0.033).gr-1.0; p+=wv*min(dep,0.5)*0.22*(1.0-uGQ.w); }
  vec4 n0=gN(p,0.037), n1=gN(p+7.7,0.23), n2=gN(p,1.27), n3=gN(p+1.3,5.3);
  float kf=smoothstep(3.0,24.0,d), shore=1.0-smoothstep(1.02,1.2+0.1*(n1.g-0.5),M.r), peb=shore*smoothstep(0.42,0.6,n0.g*0.5+n1.g*0.5+0.06);
  // relief de près
  vec3 N=normalize(vN); float bk=1.0-smoothstep(9.0,26.0,d);
  if(bk>0.0){ float e=0.012, b0=bump(p,peb), bx=bump(p+vec2(e,0.0),peb), bz=bump(p+vec2(0.0,e),peb); N=normalize(N+vec3(b0-bx,0.0,b0-bz)/e*bk*0.75*(1.0-0.7*uSnow)); }
  if(uSnow>0.0){ const float e=0.06; float h0=ggNoise(p*0.16).g; N=normalize(N+vec3(h0-ggNoise((p+vec2(e,0.0))*0.16).g,0.0,h0-ggNoise((p+vec2(0.0,e))*0.16).g)*uSnow*1.7); }   // congères
  float sh=ggShadow(vW,N)*ggClouds(vW.xz), cov=gxCover(p,M,F);
  // terre, mousse, vase, galets
  float bk0=1.0-smoothstep(5.0,20.0,d);
  float ro=floor(n1.r*5.0)*0.7, f1=gN(ggRot(0.4+ro)*p*vec2(1.0,0.14),1.9).a, f2=gN(ggRot(-0.8+ro)*p*vec2(1.0,0.15),1.7).a, f3=gN(ggRot(1.7-ro)*p*vec2(1.0,0.14),1.5).a, fib=smoothstep(0.35,0.95,max(f1,max(f2*0.95,f3*0.9)));   // brindilles couchées, en tous sens
  float moist=clamp(F.r*0.75+0.35*shore+uWet*0.7+(n1.r-0.5)*0.3,0.0,1.0);
  vec3 soil=mix(vec3(0.150,0.112,0.072),vec3(0.044,0.032,0.021),moist)*(0.62+0.76*n2.g)*(0.8+0.4*n3.g);
  soil=mix(soil,vec3(0.20,0.18,0.15)*(0.6+0.7*n3.r),smoothstep(0.2,0.1,n2.b)*smoothstep(0.5,0.62,n1.b)*0.6*bk);
  float moss=smoothstep(0.42,0.75,n1.g*0.6+n2.g*0.25+F.r*0.35+(1.0-F.b)*0.22-0.05)*(1.0-0.8*M.b);
  soil=mix(soil,vec3(0.044,0.058,0.017)*(0.4+0.75*n3.g+0.5*f3),moss*(1.0-shore)*0.8); soil*=0.7+0.6*mix(0.5,f1*0.6+f3*0.4,bk0);
  vec3 pc=mix(mix(vec3(0.16,0.15,0.135),vec3(0.26,0.235,0.19),n2.r),vec3(0.12,0.115,0.11),n3.r*0.7);
  soil=mix(soil,vec3(0.052,0.043,0.028)*(0.7+0.6*n2.g),shore*(1.0-peb)*0.8);
  vec4 gp=gN(p+(gN(p,1.1).rg-0.5)*0.16,1.7); soil=mix(soil,pc*(0.45+0.75*n2.g)*(1.0-0.45*moist),peb*0.9*(1.0-smoothstep(0.30,0.52,gp.b+(n2.r-0.5)*0.35)));
  // herbe rase, puis couleur moyenne des brins au loin
  vec3 g,b; float dry; gxTint(p,M,F,g,b,dry); vec3 gr=mix(g,b,dry), lnd=gr; float gu=gxSheen(p);
  float ga=cov, o0=smoothstep(57.0,64.0,r), ras=1.0-smoothstep(0.055,0.13,uGS.x);   // ras : herbe courte de l'hiver, qui laisse voir et éclaire le sol
  if(r>51.0){                                     // la campagne : parcelles, sillons, chaumes
    vec2 q=ggRot(0.42)*vW.xz, u=q+vec2(sin(q.y*0.021+1.3)*9.0,sin(q.x*0.017+0.4)*11.0), s=vec2(92.0,68.0), gg=u/s+vec2(0.37,0.22), id=floor(gg), f=fract(gg), e2=min(f,1.0-f)*s;
    float edge=min(e2.x,e2.y), k=ggHash(id+7.3); if(k>=0.86&&length(vW.xz)<146.0) k=0.1; float row=sin(((k>0.5?u.x:u.y))*2.1), px=fwidth(u.x)+fwidth(u.y);
    vec3 cu=k<0.36?gr*vec3(0.96,1.02,0.9)*(0.86+0.3*n0.g):k<0.60?uL1:k<0.75?uL2:k<0.86?uL3:vec3(0.03,0.034,0.018);
    if(k>=0.36&&k<0.86) cu*=(0.7+0.6*n0.g)*(1.0+(0.06+0.16*n1.g)*row*(1.0-smoothstep(0.3,1.3,px)))*(0.8+0.4*n1.r)*(0.75+0.5*n2.g);
    float bd=smoothstep(4.5,1.5,edge+(n0.g-0.5)*4.0); cu=mix(cu,vec3(0.035,0.045,0.018)+gr*0.35,bd);
    float o=smoothstep(57.0,64.0,r+(n1.g-0.5)*3.0); lnd=mix(gr,cu,o); ga=mix(cov,1.0,o); gu*=1.0-0.5*o;
    float hd=smoothstep(2.8,1.0,abs(r-55.4)+(n1.g-0.5)*1.6); lnd=mix(lnd,vec3(0.036,0.034,0.018)*(0.7+0.6*n2.g),hd*0.85);
  }
  float amt=ga*mix(0.28+0.66*fib,1.0,kf);
  vec3 base=mix(soil,vec3(0.034,0.032,0.026),0.0), amb=mix(uGroundCol,uSkyCol,N.y*0.5+0.5), H=normalize(V+uSunDir);
  // tapis de feuilles mortes
  if(L.a>0.01){ vec4 l1=gN(p,1.02), l2=gN(ggRot(1.1)*p+0.37,1.31); float m=max(smoothstep(0.62,0.5,l1.b),smoothstep(0.55,0.42,l2.b)); m=mix(m,0.8,kf); float la=smoothstep(0.0,0.75,L.a*1.25+(n1.g-0.5)*0.7);
    vec3 lc=mix(L.rgb,vec3(0.10,0.058,0.03),0.38+0.45*l2.r)*(0.55+0.7*l1.r)*(0.75+0.5*n3.g); lc=mix(lc,vec3(0.062,0.042,0.027),uYear<0.4?0.85:smoothstep(0.66,0.86,uYear)*0.8);
    base=mix(base,lc,la*m*0.92); amt*=1.0-0.72*la*m; lnd=mix(lnd,lc,la*m*0.6*kf); }
  float ao=mix(1.0,mix(0.42+0.3*ras,0.9,kf),ga*(1.0-uSnow));
  base=mix(base,gr*(0.16+0.3*fib),ga*0.6*(1.0-kf)*(1.0-uSnow)); base*=1.0-0.42*uWet;
  vec3 cS=base*(uSunCol*max((dot(N,uSunDir)+0.06)/1.06,0.0)*sh+amb)*ao;
  float gl=clamp(max(uWet*0.8,shore*smoothstep(1.09,1.0,M.r))*(0.4+0.6*n1.g),0.0,1.0); if(gl>0.0&&dep<=0.0) cS+=(uSunCol*sh*pow(max(dot(N,H),0.0),50.0)*0.55+uSkyCol*0.35*pow(1.0-max(dot(N,V),0.0),4.0))*gl*(1.0-0.75*ga)*(1.0-0.75*peb);
  lnd=mix(lnd,mix(lnd,b,0.55),(1.0-kf)*smoothstep(0.55,0.8,f2)*ga); lnd*=(1.0+0.42*gu*0.75)*(1.0-0.18*uWet)*mix(1.0,0.72+0.56*n2.g,1.0-0.6*kf); lnd=mix(lnd,base*1.15,kf*(1.0-o0)*ras*0.6); lnd=mix(lnd,vec3(0.30,0.34,0.37),uGS.w*(0.16+0.12*f1)); base=mix(base,vec3(0.26,0.29,0.32),uGS.w*0.2*f2);
  vec3 c=mix(cS,gxLit(lnd,normalize(N+vec3(0.0,0.7,0.0)),V,sh,mix(0.06+0.26*fib*fib+0.2*ras,0.72,kf)),amt);
  // neige : elle tient d'abord dans les creux et à découvert
  if(uSnow>0.001){ float s=smoothstep(0.0,0.3,uSnow*1.45-0.35*n1.g-0.22*n2.g-0.4*(1.0-F.b)*(1.0-uSnow)-0.5*shore*(1.0-uSnow)); vec3 a=vec3(0.44,0.475,0.53)*(0.86+0.12*n1.r+0.1*n0.g);
    float sp=pow(gN(p,9.0).a,60.0)*step(0.6,fract(n3.a*7.0+dot(V,vec3(3.1,1.7,2.3))))*bk; vec3 cw=a*(uSunCol*max((dot(N,uSunDir)+0.15)/1.15,0.0)*sh*0.9+amb*1.05)+uSunCol*sh*sp*1.6;
    c=mix(c,cw,s*(dep>0.0?0.0:1.0)*mix(0.96,0.86,ga*n0.r)); }
  if(dep>0.0){                                    // vase et caustiques, lumière avalée par la profondeur
    vec2 cw=(ggNoise(p*0.31+uTime*0.015).rg-0.5)*0.35; float ca=1.0-abs(ggNoise(p*0.37+cw+uTime*0.017).r*2.0-1.0)*1.5-abs(ggNoise(p*0.43-cw-uTime*0.014+0.4).r*2.0-1.0)*1.5; vec3 bed=mix(vec3(0.075,0.064,0.036),pc*0.7,peb*0.8+0.1)*(0.55+0.8*n2.g); bed=mix(bed,vec3(0.043,0.052,0.020),smoothstep(0.48,0.66,n1.g)*0.6);
    c=bed*(uSunCol*max(uSunDir.y,0.0)*sh*(0.75+1.5*pow(max(ca,0.0),2.0)*smoothstep(0.0,0.12,dep)*(1.0-uGQ.w))+amb)*exp(-dep*(1.0+0.9/max(V.y,0.25))*vec3(1.75,1.3,1.7)); }
  gl_FragColor=ggFinish(c,vW);
}`;

  /* ---------- mare ---------- */
  const WATER_V = `varying vec3 vW; void main(){ vW=position; gl_Position=projectionMatrix*viewMatrix*vec4(position,1.0); }`;
  const WATER_F = /* glsl */`
varying vec3 vW; uniform sampler2D uRefl; uniform mat4 uReflM; uniform float uReflK, uRain; uniform vec3 uPondC;
vec2 rings(vec2 p, float dn){ vec2 o=vec2(0.0); for(int l=0;l<2;l++){ vec2 q=p*(l==0?2.3:3.7)+float(l)*4.7, id=floor(q); float r=ggHash(id+0.3), t=fract(uTime*(0.75+0.5*r)+r*9.0); if(ggHash(id+floor(uTime*(0.75+0.5*r)+r*9.0)*1.7)<dn){ vec2 c=q-id-0.5-(vec2(ggHash(id+1.1),ggHash(id+2.2))-0.5)*0.5; float e=length(c), w=e-t*0.42; o+=c/max(e,1e-3)*sin(w*62.0)*exp(-w*w*420.0)*(1.0-t)*(1.0-t); } } return o; }
void main(){
  vec2 p=vW.xz; vec3 V=cameraPosition-vW; float d=length(V); V/=d; float qd=gxM(p).r, dep=gxDepth(qd), ice=uGQ.w;
  // rides : deux trains de vagues portés par le vent, plus vives sous la rafale
  float g=ggGust(p), am=(0.05+0.55*g*g+0.25*g)*(1.0-ice)*smoothstep(0.0,0.3,dep)/(1.0+d*0.07); vec2 w=uWind.xy; float tt=uTime; mat2 R7=ggRot(0.7);
  vec2 q1=p*0.21-w*tt*0.045, q2=R7*p*0.47-w*tt*0.08; float a0=ggNoise(q1).r, b0=ggNoise(q2).r; const float E=0.012;
  vec2 s=vec2(ggNoise(q1+vec2(E,0.0)).r-a0,ggNoise(q1+vec2(0.0,E)).r-a0)+(vec2(ggNoise(q2+vec2(E,0.0)).r-b0,ggNoise(q2+vec2(0.0,E)).r-b0)*0.8)*R7; float ph=dot(p,w)*15.0-tt*3.1+a0*11.0; s+=w*cos(ph)*0.035*smoothstep(0.2,0.8,g); vec4 a=vec4(a0,b0,0.0,0.0);
  s=s*am*3.2; if(uRain>0.01) s+=rings(p,uRain*0.75)*0.34*(1.0-ice);
  vec3 N=normalize(vec3(-s.x,1.0,-s.y)); if(ice>0.0){ vec4 c=ggNoise(p*0.6); N=normalize(mix(N,vec3((c.g-0.5)*0.05,1.0,(c.r-0.5)*0.04),ice)); }
  vec3 R=reflect(-V,N); R.y=abs(R.y)+0.002; float nv=max(dot(N,V),0.0), F=0.02+0.98*pow(1.0-nv,5.0);
  vec3 sky=mix(uFogCol,uSkyCol*0.82,smoothstep(0.0,0.55,R.y))+uFogSun*pow(max(dot(R,uSunDir),0.0),7.0)*0.3;
  if(uReflK>0.0){ vec4 q=uReflM*vec4(vW,1.0); vec2 u=q.xy/q.w*0.5+0.5+N.xz*vec2(0.32,0.5); vec4 t=textureLod(uRefl,clamp(u,0.002,0.998),0.0); sky=mix(sky,t.rgb,t.a*uReflK); }
  // la rive d'en face, trop basse pour le rendu miroir : on la retrouve par le calcul
  vec2 o=p-uPondC.xy, e=normalize(R.xz+1e-5); float rl=max(length(o)/max(qd,0.2),uPondC.z), bq=dot(o,e), l=-bq+sqrt(max(bq*bq-dot(o,o)+rl*rl,0.0)), hh=l*R.y/max(length(R.xz),1e-3); vec2 bp=p+e*(l+1.2);
  vec4 M=gxM(bp), Fd=gxF(bp); vec3 g1,b1c; float dry; gxTint(bp,M,Fd,g1,b1c,dry); float hb=0.13+uGS.x*(0.6+1.3*ggNoise(bp*0.9).g);
  vec3 bank=mix(mix(g1,b1c,dry),vec3(0.55,0.6,0.66),uSnow*0.85)*(uSunCol*max(uSunDir.y,0.1)*0.42+uSkyCol*0.55); sky=mix(sky,bank,(1.0-smoothstep(hb*0.75,hb*1.15,hh))*0.92);
  float sh=ggShadow(vW,vec3(0.0,1.0,0.0))*ggClouds(p), sp=pow(max(dot(R,uSunDir),0.0),900.0)*14.0+pow(max(dot(R,uSunDir),0.0),90.0)*0.22;
  vec3 T=exp(-max(dep,0.0)*(1.0+0.6/max(V.y,0.2))*vec3(1.9,1.0,1.5)); float tr=T.g;
  vec3 body=vec3(0.018,0.034,0.020)*(uSunCol*max(uSunDir.y,0.0)*(0.35+0.65*sh)*0.5+uSkyCol*0.8);
  float edge=smoothstep(1.03,1.008,qd);
  vec3 refl=sky+uSunCol*sp*sh; float A=1.0-tr*(1.0-F); vec3 c=refl*F+body*(1.0-tr)*(1.0-F);
  if(ice>0.0){ vec4 k=ggNoise(p*0.19+0.2), k2=ggNoise(p*0.83); float cr=smoothstep(0.045,0.0,abs(k.g-0.5))*0.5+smoothstep(0.03,0.0,abs(k2.g-0.52))*0.3, wh=clamp(0.14+0.36*smoothstep(0.42,0.8,k2.g*0.5+k.r*0.5)+cr*0.5+uSnow*smoothstep(0.35,0.6,k.r*0.6+k2.g*0.5),0.0,0.96);
    float fi=ice*smoothstep(1.35-ice*1.5,1.55-ice*1.5,length(o)/uPondC.z+(k2.g-0.5)*0.2+ice*0.4); vec3 ci=vec3(0.34,0.385,0.42)*(uSunCol*max(uSunDir.y,0.0)*sh+uSkyCol)*wh+refl*F*0.7; c=mix(c,ci+body*(1.0-wh),fi); A=mix(A,max(wh,0.86),fi); }
  A=clamp(A,0.0,1.0)*edge; c*=edge; if(A<0.002) discard;
  vec4 f=ggFinish(c/A,vW); gl_FragColor=vec4(f.rgb*A,A);
}`;

  /* ---------- bois : rondins fendus et planches ---------- */
  const WOOD_V = /* glsl */`
attribute vec4 iA,iB,iC,iD; varying vec3 vW,vN; varying vec4 vG, vP;   // iA départ+demi-largeur, iB arrivée+demi-épaisseur, iC roulis, graine, effilement, irrégularité, iD couleur+peinture
void main(){
  vec3 ax=iB.xyz-iA.xyz; float L=length(ax); ax/=L; vec3 rf=abs(ax.y)>0.85?vec3(1.0,0.0,0.0):vec3(0.0,1.0,0.0), u=normalize(cross(rf,ax)), v=cross(ax,u); float c=cos(iC.x), s=sin(iC.x); vec3 u2=u*c+v*s, v2=v*c-u*s; u=u2; v=v2;
  float t=position.z; vec2 q; float ac;
  #ifdef LOG
    float an=atan(position.y,position.x); vec4 n=ggNoise(vec2(an*0.09+iC.y*3.7,t*L*0.13+iC.y*5.1)); float r=(1.0-iC.z*t)*(1.0+iC.w*(n.g-0.5)*1.5); q=position.xy*vec2(iA.w,iB.w)*r*(abs(normal.z)>0.5&&length(position.xy)<0.01?0.0:1.0); ac=(an+3.1416)*iA.w;
  #else
    q=vec2(position.x*(iA.w-abs(uv.x)*0.006),position.y*(iB.w-abs(uv.y)*0.006)); q*=1.0-iC.z*t; ac=abs(normal.x)>abs(normal.y)?q.y:q.x+0.31;
  #endif
  vec2 bow=(ggNoise(vec2(iC.y*7.3,t*L*0.05+iC.y)).rg-0.5)*iC.w*0.5*sin(3.1416*t);
  vec3 p=mix(iA.xyz,iB.xyz,t)+u*(q.x+bow.x)+v*(q.y+bow.y);
  vW=p; vN=normalize(u*normal.x+v*normal.y+ax*normal.z); vG=vec4(ac,t*L,iC.y,abs(normal.z)); vP=vec4(iD); gl_Position=projectionMatrix*viewMatrix*vec4(p,1.0);
}`;
  const WOOD_F = /* glsl */`
varying vec3 vW,vN; varying vec4 vG,vP;
void main(){
  vec3 N=normalize(vN), V=normalize(cameraPosition-vW); float sd=vG.z; vec2 g=vG.w>0.5?vec2(length(vW.xz)*5.0,sd):vec2(vG.x*4.6+sd*7.3,vG.y*0.33+sd*3.1);
  float f=texture2D(uNoise,g).g, f2=texture2D(uNoise,g*vec2(3.7,2.3)+0.3).g, big=texture2D(uNoise,vec2(vW.x+vW.z,vW.y)*0.21+sd).g, hg=max(vW.y-ggHeight(vW.xz),0.0);
  float near=1.0-smoothstep(5.0,16.0,distance(vW,uCam)), cr=smoothstep(0.36,0.29,f2)*near;
  vec3 T1=normalize(cross(N,vec3(0.13,0.99,0.07))); float gr=(texture2D(uNoise,g*vec2(3.7,2.3)+vec2(0.31,0.3)).g-f2); N=normalize(N+T1*gr*1.6*near);
  vec3 c=mix(vec3(0.115,0.100,0.082),vec3(0.235,0.215,0.188),smoothstep(0.2,0.85,f*0.45+f2*0.35+big*0.3)); c=mix(c,vec3(0.12,0.085,0.055),smoothstep(0.5,0.8,big)*0.35); float f3=texture2D(uNoise,g*vec2(8.3,3.1)+0.7).g; c*=(1.0-0.62*cr)*mix(1.0,0.62+0.76*f3,near);
  float gloss=0.0;
  if(vP.a>0.0){ float ch=smoothstep(0.37,0.43,f*0.5+f2*0.3+big*0.32); vec3 pt=vP.rgb*(0.62+0.42*f+0.3*big)*(1.0-0.35*smoothstep(0.42,0.1,hg))*(1.0-0.2*smoothstep(0.42,0.34,f2)*near); c=mix(c,pt,ch*vP.a); gloss=0.18*ch; } else c*=vP.rgb;
  float m=smoothstep(0.54,0.74,big*0.42+f*0.22+f2*0.2+0.34*max(N.y,0.0)+0.30*smoothstep(0.45,0.0,hg)-0.05-0.22*vP.a); c=mix(c,vec3(0.055,0.075,0.018)*(0.6+0.9*f2),m*0.8); c=mix(c,vec3(0.30,0.31,0.25),smoothstep(0.66,0.74,f2*0.4+big*0.65)*0.35*(1.0-vP.a));
  c*=1.0-0.35*uWet; gloss+=0.35*uWet; c=mix(c,vec3(0.46,0.495,0.55),smoothstep(0.45,0.8,N.y+(f-0.5)*0.3)*smoothstep(0.1,0.5,uSnow)); c=mix(c,vec3(0.45,0.5,0.56),uGS.w*0.25*(0.5+0.5*N.y));
  float ao=mix(0.45,1.0,smoothstep(0.0,0.22,hg));
  gl_FragColor=ggFinish(ggLight(c,N,V,vW,0.0,vec3(0.0),ao,gloss),vW);
}`;

  /* ---------- rochers et galets ---------- */
  const ROCK_V = /* glsl */`
attribute vec4 iA,iB,iC; varying vec3 vW,vN,vL; varying vec4 vP;   // iA position+taille, iB rotation, sx, sy, graine, iC couleur+mousse
void main(){ vec3 q=position*vec3(iB.y,iB.z,1.0), n=normal/vec3(iB.y,iB.z,1.0); q.xz=ggRot(iB.x)*q.xz; n.xz=ggRot(iB.x)*n.xz; vW=iA.xyz+q*iA.w; vN=normalize(n); vL=q*max(iA.w,0.12)+iB.w*13.0; vP=iC; gl_Position=projectionMatrix*viewMatrix*vec4(vW,1.0); }`;
  const ROCK_F = /* glsl */`
varying vec3 vW,vN,vL; varying vec4 vP;
vec4 tri(vec3 p, vec3 w, float s){ return texture2D(uNoise,p.zy*s)*w.x+texture2D(uNoise,p.xz*s)*w.y+texture2D(uNoise,p.xy*s)*w.z; }
void main(){
  vec3 N=normalize(vN), V=normalize(cameraPosition-vW), w=pow(abs(N),vec3(4.0)); w/=w.x+w.y+w.z; float hg=vW.y-ggHeight(vW.xz);
  vec4 a=tri(vL,w,0.41), b=tri(vL,w,1.9), c0=tri(vL,w,6.7); vec3 e=dFdx(vW), f=dFdy(vW); float hb=a.g*0.05+b.g*0.022+c0.g*0.006; vec3 r1=cross(f,N), r2=cross(N,e); float dt=dot(e,r1);
  float nr=1.0-smoothstep(4.0,18.0,distance(vW,uCam)); N=normalize(abs(dt)*N-0.75*nr*sign(dt)*(dFdx(hb)*r1+dFdy(hb)*r2)+1e-9*N);
  vec3 c=vP.rgb*(0.5+0.75*a.g)*(0.5+0.45*b.g+0.32*c0.g+0.24*mix(0.5,tri(vL,w,1.3).a,nr)); c=mix(c,vec3(0.045,0.042,0.038),smoothstep(0.40,0.30,b.g*0.5+a.g*0.3+c0.g*0.2)*0.55);
  c=mix(c,vec3(0.34,0.35,0.29),smoothstep(0.03,-0.03,a.b-0.2+(b.g-0.5)*0.55+(c0.g-0.5)*0.6)*0.38*vP.a); c=mix(c,vec3(0.36,0.25,0.06),smoothstep(0.16,0.10,b.b)*smoothstep(0.55,0.65,a.r)*0.6*vP.a);
  float m=smoothstep(0.30,0.62,N.y*0.55+(a.g-0.5)*1.1+(b.g-0.5)*0.7+(c0.g-0.5)*0.5+0.16*(1.0-smoothstep(0.0,0.3,hg)))*vP.a; c=mix(c,mix(vec3(0.045,0.075,0.012),vec3(0.085,0.115,0.022),b.g)*(0.55+0.9*c0.g),m*0.93);
  float wt=max(uWet,1.0-smoothstep(0.0,0.05,vW.y-uGQ.z)); wt=vW.y<uGQ.z+0.05&&gxM(vW.xz).r<1.3?wt:uWet; c*=1.0-0.45*wt;
  c=mix(c,vec3(0.46,0.495,0.55),smoothstep(0.35,0.75,N.y+(b.g-0.5)*0.4)*smoothstep(0.08,0.5,uSnow));
  gl_FragColor=ggFinish(ggLight(c,N,V,vW,0.0,vec3(0.0),mix(0.35,1.0,smoothstep(-0.02,0.25,hg)),0.06+0.4*wt*(1.0-m)),vW);
}`;

  /* ---------- feuillages de décor : haie et arbres du voisinage ---------- */
  const FOL_V = /* glsl */`
attribute vec4 iA,iB,aK; attribute vec3 aQ; uniform vec4 uTr;      // aK : genre (0 bois, 1 feuilles), ombre propre, hasard, phase ; uTr : feuilles, automne, chute, fleurs
varying vec3 vW,vN; varying vec4 vC; varying vec2 vU; varying float vF;
void main(){
  float al=step(1.5,iB.w), gr=iB.w-2.0*al, ev=step(0.86,iB.z), lf=mix(uTr.x*(1.0-smoothstep(aK.z*0.8,aK.z*0.8+0.2,uTr.z*1.02)),1.0,ev), c=cos(iB.x), s=sin(iB.x); mat2 R=mat2(c,-s,s,c);
  vec3 p=position+aQ*lf*(1.0+0.5*al), n=normal; p.xz=R*p.xz; n.xz=R*n.xz; vec3 wp=iA.xyz+p*vec3(iA.w,iB.y,iA.w);
  wp+=ggSway(wp,0.05*iB.y*position.y*(0.5+aK.x),aK.w*6.0+gr*9.0)+(aK.x>0.5?ggSway(wp,0.05,aK.w*40.0)*aQ.y:vec3(0.0));
  float h=iB.z/0.86, sd=fract(gr*7.0+aK.z*0.35);
  vec3 gn=mix(vec3(0.052,0.082,0.018),vec3(0.078,0.112,0.024),h)*mix(vec3(1.35,1.4,1.0),vec3(1.0),smoothstep(0.06,0.24,uYear)); gn=mix(gn,vec3(0.022,0.045,0.017),ev);
  vec3 au=h<0.3?vec3(0.36,0.20,0.03):h<0.55?vec3(0.30,0.105,0.022):h<0.8?vec3(0.17,0.095,0.035):vec3(0.24,0.045,0.02);
  vec3 col=mix(gn,au*(0.65+0.6*sd),(1.0-ev)*smoothstep(aK.z*0.5,aK.z*0.5+0.5,uTr.y))*(0.72+0.5*aK.z);
  if(aK.x<0.5) col=mix(vec3(0.075,0.062,0.048),vec3(0.13,0.118,0.10),fract(gr*3.0));
  vC=vec4(col,aK.y); vF=aK.x; vU=uv; vW=wp; vN=normalize(n); gl_Position=projectionMatrix*viewMatrix*vec4(wp,1.0);
  if(aK.x>0.5&&lf<0.02) gl_Position=vec4(2.0,2.0,2.0,1.0);
}`;
  const FOL_CUT = `float cut(vec4 t){ return (t.b-0.42)/max(fwidth(t.b),0.02)+0.5; }`;
  const FOL_F = /* glsl */`
varying vec3 vW,vN; varying vec4 vC; varying vec2 vU; varying float vF; uniform sampler2D uAtlas; uniform vec4 uTr; ${FOL_CUT}
void main(){
  vec4 t=texture2D(uAtlas,vU); vec3 V=normalize(cameraPosition-vW), N=normalize(vN), c=vC.rgb; float a=1.0;
  if(vF>0.5){ a=clamp(cut(t),0.0,1.0); if(a<0.35) discard; c*=0.55+0.85*t.r; c=mix(c,vec3(0.62,0.58,0.5),t.g*uTr.w); c=mix(c,vec3(0.46,0.495,0.55),smoothstep(0.2,0.7,N.y+t.r*0.3)*smoothstep(0.15,0.6,uSnow)*0.8); }
  else { c*=0.6+0.8*texture2D(uNoise,vec2(vU.x*0.5,vW.y*0.5)).g; c=mix(c,vec3(0.46,0.495,0.55),smoothstep(0.35,0.8,N.y)*smoothstep(0.15,0.6,uSnow)); }
  c*=1.0-0.25*uWet;
  gl_FragColor=vec4(ggFinish(ggLight(c,N,V,vW,vF*0.5,c*vec3(1.3,1.35,0.5),vC.a,0.0),vW).rgb,a);
}`;
  const FOL_D = `varying vec2 vU; varying float vF; uniform sampler2D uAtlas; void main(){ if(vF>0.5&&texture2D(uAtlas,vU).b<0.45) discard; gl_FragColor=vec4(1.0); }`;

  /* ---------- bois et haies au loin : panneaux tournés vers le joueur, silhouette calculée ---------- */
  const WOODS_V = /* glsl */`
attribute vec4 iA,iB; uniform vec4 uTr; varying vec3 vW,vX,vZ,vC; varying vec2 vU,vP2; varying vec2 vI;    // iA pied + demi-largeur signée, iB hauteur, portrait 0-4, graine, teinte
void main(){ vec3 z=uCam-iA.xyz; z.y=0.0; z=normalize(z); vec3 x=vec3(z.z,0.0,-z.x); vec2 q=position.xy; vec3 wp=iA.xyz+x*q.x*abs(iA.w)+vec3(0.0,q.y*iB.x,0.0);
  float h=iB.w, ev=step(2.5,iB.y)*step(iB.y,3.5); vec3 gn=mix(vec3(0.045,0.070,0.019),vec3(0.068,0.096,0.026),h)*mix(vec3(1.35,1.4,1.0),vec3(1.0),smoothstep(0.06,0.24,uYear)), au=h<0.4?vec3(0.27,0.16,0.035):h<0.75?vec3(0.24,0.10,0.028):vec3(0.14,0.085,0.035);
  vC=ev>0.5?vec3(0.022,0.040,0.020):mix(gn,au,uTr.y*(0.6+0.4*fract(h*9.0))); vI=vec2(iB.z,ev>0.5?1.0:uTr.x*(1.0-0.94*uTr.z)); float u=clamp((q.x*sign(iA.w)*0.5+0.5),0.004,0.996); vU=vec2((iB.y+u)*0.2,q.y*0.5+0.5); vP2=vec2(u,q.y); vW=wp; vX=x*sign(iA.w); vZ=z; gl_Position=projectionMatrix*viewMatrix*vec4(wp,1.0); }`;
  const WOODS_F = /* glsl */`
varying vec3 vW,vX,vZ,vC; varying vec2 vU,vP2; varying vec2 vI; uniform sampler2D uImp;
void main(){
  vec4 A=texture2D(uImp,vU), B=texture2D(uImp,vU-vec2(0.0,0.5)); float k=smoothstep(0.0,0.75,vI.y), n=texture2D(uNoise,vP2*vec2(1.3,1.1)+vI.x*7.0).g;   // rangée haute : feuillé ; basse : nu
  vec4 t=A.a*smoothstep(n-0.12,n+0.12,k*1.3-0.12)>B.a?A:B; float a=clamp((t.a-0.40)/max(fwidth(t.a),0.05)+0.5,0.0,1.0); if(a<0.3) discard;
  float wood=smoothstep(0.48,0.40,t.b/max(t.a,0.05)), sd=wood>0.5?t.b*3.0:(t.b/max(t.a,0.3)-0.5)*2.0; vec2 nn=(t.rg/max(t.a,0.05))*2.0-1.0; vec3 N=normalize(vX*nn.x+vec3(0.0,nn.y,0.0)+vZ*sqrt(max(1.0-dot(nn,nn),0.05))), V=normalize(cameraPosition-vW);
  vec3 col=mix(vC*(0.45+1.0*sd),vec3(0.10,0.086,0.072)*(0.6+0.6*sd),wood); col=mix(col,vec3(0.55,0.6,0.66),uSnow*0.6*smoothstep(0.1,0.8,N.y+0.2*n));
  vec3 c=gxLit(col,N,V,ggClouds(vW.xz),clamp(0.25+vP2.y*0.75,0.0,1.0)); gl_FragColor=vec4(ggFinish(c,vW).rgb,a);
}`;
  // cuisson des portraits : normale, clarté (bois < 0,5 < feuilles), découpe
  const BAKE_V = 'attribute vec3 aQ; attribute vec4 aK; uniform float lf; varying vec3 vN; varying vec2 vU; varying vec4 vK; void main(){ vN=normal; vU=uv; vK=aK; gl_Position=projectionMatrix*viewMatrix*vec4(position+aQ*lf,1.0); if(aK.x>0.5&&lf<0.5) gl_Position=vec4(2.0,2.0,2.0,1.0); }';
  const BAKE_F = 'uniform sampler2D uAtlas; varying vec3 vN; varying vec2 vU; varying vec4 vK; void main(){ vec3 n=normalize(vN); float s; if(vK.x>0.5){ vec4 t=texture2D(uAtlas,vU); if(t.b<0.45) discard; s=0.5+0.5*clamp((0.35+0.8*t.r)*vK.y*(0.7+0.5*vK.z),0.0,1.0); } else s=0.3*vK.y; gl_FragColor=vec4(n.xy*0.5+0.5,s,1.0); }';

  /* ---------- joncs et nénuphars ---------- */
  const REED_V = /* glsl */`
attribute vec4 iA,iB; varying vec3 vW,vN; centroid varying vec3 vC,vT;   // iA x, z, hauteur, graine ; iB penchant, genre, largeur
void main(){
  float t=position.y, s=position.x, H=iA.z*mix(0.62,1.0,smoothstep(0.02,0.2,uYear)*(1.0-smoothstep(0.78,0.95,uYear))), ty=iB.z; vec3 h=ggHash3(iA.w*91.0); vec2 xz=iA.xy; vec3 w=ggSway(vec3(xz.x,0.0,xz.y),0.16*H,iA.w*6.3);
  vec2 bend=iB.xy*H+w.xz; vec3 p=vec3(xz.x+bend.x*t*t,ggHeight(xz)-0.03+H*t*(1.0-0.25*dot(bend,bend)/(H*H)*t),xz.y+bend.y*t*t); vec3 V0=normalize(uCam-p); vec3 S=normalize(vec3(-V0.z,0.0,V0.x)+1e-4);
  float wd=ty>0.5?(t<0.74?0.28:(t<0.96?1.25:0.12)):(1.0-t*t)*1.0+0.02; p+=S*s*max(iB.w*wd,distance(uCam,p)*uGQ.y*0.36);
  float br=clamp(smoothstep(0.42,0.66,uYear)+smoothstep(0.12,0.0,uYear),0.0,1.0); vec3 c=mix(mix(vec3(0.055,0.098,0.022),vec3(0.085,0.125,0.035),h.x),vec3(0.175,0.138,0.078)*(0.65+0.6*h.y),clamp(br*1.25-h.z*0.25+0.25*t*t,0.0,1.0)); if(ty>0.5&&t>0.73&&t<0.965) c=vec3(0.060,0.034,0.019);
  vC=mix(c,vec3(0.5,0.55,0.6),uSnow*0.35*t); vN=normalize(V0*vec3(1.0,0.0,1.0)+vec3(0.0,0.35,0.0)); vW=p; vT=vec3(t,s,0.0); gl_Position=projectionMatrix*viewMatrix*vec4(p,1.0);
}`;
  const REED_F = `varying vec3 vW,vN; centroid varying vec3 vC,vT; void main(){ vec3 V=normalize(cameraPosition-vW), S=normalize(cross(vec3(0.0,1.0,0.0),V)), N=normalize(vN+S*vT.y*0.9); gl_FragColor=ggFinish(gxLit(vC,N,V,ggShadow(vW,N)*ggClouds(vW.xz),clamp(0.35+0.65*vT.x,0.0,1.0)),vW); }`;
  const PAD_V = /* glsl */`
attribute vec4 iA,iB; varying vec3 vW,vN,vC; varying vec2 vQ;      // iA x, z, rayon, rotation ; iB graine
void main(){ vec3 h=ggHash3(iB.x*53.0); float gs=smoothstep(0.03+0.05*h.x,0.2+0.05*h.x,uYear)*(1.0-smoothstep(0.62+0.08*h.y,0.76,uYear)), r=iA.z*gs; vec2 q=ggRot(iA.w)*position.xy; float e=length(position.xy);
  vec2 xz=iA.xy+q*r+uWind.xy*sin(uTime*0.7+iB.x*9.0)*0.012; float y=uGQ.z+0.006+iB.x*0.004+0.018*r*e*e*(1.0+sin(atan(q.y,q.x)*3.0+h.z*6.0))+ (ggNoise(xz*0.33-uWind.xy*uTime*0.05).g-0.5)*0.014;
  vW=vec3(xz.x,gs<0.03?-50.0:y,xz.y); vN=normalize(vec3(-q.x*0.12,1.0,-q.y*0.12)); vQ=position.xy; vC=mix(mix(vec3(0.045,0.092,0.022),vec3(0.075,0.125,0.030),h.y),vec3(0.20,0.13,0.035),smoothstep(0.45,0.7,uYear)*(0.4+0.6*h.z)); gl_Position=projectionMatrix*viewMatrix*vec4(vW,1.0); }`;
  const PAD_F = `varying vec3 vW,vN,vC; varying vec2 vQ; void main(){ vec3 V=normalize(cameraPosition-vW), N=normalize(vN); if(!gl_FrontFacing) N=-N; float a=atan(vQ.y,vQ.x), e=length(vQ), v=smoothstep(0.94,1.0,cos(a*13.0))*(1.0-0.5*e); vec3 c=vC*(0.85+0.3*ggNoise(vQ*0.4+vC.xy*9.0).g)*(1.0+0.35*v); c=mix(c,vec3(0.16,0.08,0.04),smoothstep(0.92,1.0,e)*0.5); gl_FragColor=ggFinish(ggLight(c,N,V,vW,0.1,c,1.0,0.32),vW); }`;
  /* ---------- crêtes à l'horizon ---------- */
  const RIDGE_V = `varying vec3 vW; varying float vR; void main(){ vW=position; vR=uv.x; gl_Position=projectionMatrix*viewMatrix*vec4(position,1.0); }`;
  const RIDGE_F = `varying vec3 vW; varying float vR; void main(){ float n=texture2D(uNoise,vW.xz*0.004+vW.y*0.006).g; vec3 c=mix(vec3(0.035,0.052,0.03),vec3(0.05,0.065,0.035),n); c=mix(c,vec3(0.5,0.55,0.62),uSnow*0.7); c*=uSunCol*0.3+uSkyCol; gl_FragColor=ggFinish(mix(c,uFogCol,0.30+0.3*vR),vW); }`;

  /* =====================================================================
     Fabrique de géométries
     ===================================================================== */
  class Mesher {                                  // accumule des attributs, puis en fait une géométrie
    constructor(def) { this.def = def; this.a = {}; for (const k in def) this.a[k] = []; this.i = []; this.n = 0; }
    v(o) { for (const k in this.def) { const s = o[k]; for (let j = 0; j < this.def[k]; j++) this.a[k].push(s ? s[j] : 0); } return this.n++; }
    t(a, b, c) { this.i.push(a, b, c); }
    geo(inst) { const g = inst ? new T.InstancedBufferGeometry() : new T.BufferGeometry(); for (const k in this.def) g.setAttribute(k, new T.BufferAttribute(new Float32Array(this.a[k]), this.def[k])); g.setIndex(this.n > 65535 ? new T.BufferAttribute(new Uint32Array(this.i), 1) : new T.BufferAttribute(new Uint16Array(this.i), 1)); return g; }
  }
  // clone léger d'une géométrie avec ses propres instances ; data = {nom: [taille, tableau]}
  function instanced(geo, data, dynamic) {
    const g = new T.InstancedBufferGeometry(); g.index = geo.index; for (const k in geo.attributes) g.setAttribute(k, geo.attributes[k]); let n = 0;
    for (const k in data) { const [s, arr] = data[k], b = new T.InstancedBufferAttribute(arr instanceof Float32Array ? arr : new Float32Array(arr), s); if (dynamic) b.setUsage(T.DynamicDrawUsage); g.setAttribute(k, b); n = b.count; }
    g.instanceCount = dynamic ? 0 : n; return g;
  }

  // sol : grille de 0,5 m dans le pré, puis anneaux carrés qui s'arrondissent jusqu'aux collines ; un seul maillage, donc aucune fente
  function groundGeometry() {
    const N = 216, E = 54, pos = [], idx = [], push = (x, z, y) => { pos.push(x, y === undefined ? terrain.height(x, z) : y, z); return pos.length / 3 - 1; };
    const tri = (a, b, c) => { const A = a * 3, B = b * 3, C = c * 3, k = (pos[B + 2] - pos[A + 2]) * (pos[C] - pos[A]) - (pos[B] - pos[A]) * (pos[C + 2] - pos[A + 2]); if (k > 0) idx.push(a, b, c); else idx.push(a, c, b); };
    for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) push(-E + 2 * E * i / N, -E + 2 * E * j / N);
    const at = (i, j) => j * (N + 1) + i;
    // autour de la mare, 12,5 cm : la rive reste nette ; les bords du carré fin suivent les arêtes voisines
    const s0 = 2 * E / N, pi = Math.floor((POND.x - 11 + E) / s0), pj = Math.floor((POND.z - 11 + E) / s0), pn = 44, K = 4, fine = pos.length / 3, hc = (i, j) => pos[at(i, j) * 3 + 1];
    for (let j = 0; j <= pn * K; j++) for (let i = 0; i <= pn * K; i++) { const x = -E + (pi + i / K) * s0, z = -E + (pj + j / K) * s0; let y; const ei = i === 0 || i === pn * K, ej = j === 0 || j === pn * K; if (ei || ej) { const a = Math.floor(i / K), b = Math.floor(j / K), fa = i / K - a, fb = j / K - b; y = ei ? (fb ? lerp(hc(pi + a, pj + b), hc(pi + a, pj + b + 1), fb) : hc(pi + a, pj + b)) : (fa ? lerp(hc(pi + a, pj + b), hc(pi + a + 1, pj + b), fa) : hc(pi + a, pj + b)); } push(x, z, y === undefined ? terrain.height(x, z) - 0.022 * smooth(0.9, 0.97, terrain.pondDist(x, z)) * (1 - smooth(1.0, 1.05, terrain.pondDist(x, z))) : y); }
    const af = (i, j) => fine + j * (pn * K + 1) + i; for (let j = 0; j < pn * K; j++) for (let i = 0; i < pn * K; i++) { tri(af(i, j), af(i, j + 1), af(i + 1, j + 1)); tri(af(i, j), af(i + 1, j + 1), af(i + 1, j)); }
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) if (i >= pi && i < pi + pn && j >= pj && j < pj + pn) continue; else if ((i + j) & 1) { tri(at(i, j), at(i, j + 1), at(i + 1, j)); tri(at(i + 1, j), at(i, j + 1), at(i + 1, j + 1)); } else { tri(at(i, j), at(i, j + 1), at(i + 1, j + 1)); tri(at(i, j), at(i + 1, j + 1), at(i + 1, j)); }
    let loop = [], m = N; for (let i = 0; i < N; i++) loop.push(at(i, 0)); for (let j = 0; j < N; j++) loop.push(at(N, j)); for (let i = N; i > 0; i--) loop.push(at(i, N)); for (let j = N; j > 0; j--) loop.push(at(0, j));
    [55, 57, 60, 64, 69, 75, 82, 91, 102, 115, 130, 147, 167, 190, 216, 246, 280, 318, 360, 405, 440].forEach((R, k) => {
      const half = k === 0 || k === 2, m2 = half ? m / 2 : m, w = smooth(62, 150, R), next = [];
      for (let s = 0; s < 4; s++) for (let i = 0; i < m2; i++) {
        const u = -1 + 2 * i / m2; let x = s === 0 ? u : s === 1 ? 1 : s === 2 ? -u : -1, z = s === 0 ? -1 : s === 1 ? u : s === 2 ? 1 : -u;
        // répartition régulière en angle quand l'anneau devient rond
        const a = Math.atan(u * Math.PI / 4 * 1.273) , c = 1 / Math.hypot(x, z); void a; x = lerp(x, x * c, w) * R; z = lerp(z, z * c, w) * R; next.push(push(x, z, R > 430 ? terrain.height(x, z) - 60 : undefined));
      }
      const L = loop.length, M = next.length; for (let j = 0; j < M; j++) { const a = next[j], b = next[(j + 1) % M]; if (half) { const i0 = loop[2 * j], i1 = loop[2 * j + 1], i2 = loop[(2 * j + 2) % L]; tri(i0, a, i1); tri(i1, a, b); tri(i1, b, i2); } else { const i0 = loop[j], i1 = loop[(j + 1) % L]; tri(i0, a, b); tri(i0, b, i1); } }
      loop = next; m = m2;
    });
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(new Float32Array(pos), 3)); g.setIndex(new T.BufferAttribute(new Uint32Array(idx), 1)); g.computeVertexNormals();
    const nm = g.attributes.normal, q = [0, 0, 0]; for (let j = 0; j <= pn * K; j++) for (let i = 0; i <= pn * K; i++) if (i % (pn * K) === 0 || j % (pn * K) === 0) { const k = af(i, j); terrain.normal(pos[k * 3], pos[k * 3 + 2], q); nm.setXYZ(k, q[0], q[1], q[2]); if (i % K === 0 && j % K === 0) nm.setXYZ(at(pi + i / K, pj + j / K), q[0], q[1], q[2]); }
    return g;
  }
  // un carreau de brins : K brins rangés par rang croissant, SEG étages, quel que soit le préfixe la répartition reste régulière (suite R2)
  function bladePatch(K, seg, per, size) {
    const m = new Mesher({ position: 3, aB: 4, aC: 3 }), r = new GG.RNG(77 + size), clumps = []; const nc = size > 1 ? 40 : 9;
    for (let i = 0; i < nc; i++) clumps.push([r.next(), r.next(), r.next()]);
    for (let k = 0; k < K; k++) {
      let x = fract(0.5 + (k + 1) * 0.7548776662 + r.range(-0.05, 0.05)), z = fract(0.5 + (k + 1) * 0.5698402910 + r.range(-0.05, 0.05)), b = null, bd = 9;
      for (const c of clumps) for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) { const d = Math.hypot(c[0] + i - x, c[1] + j - z); if (d < bd) { bd = d; b = [c[0] + i, c[1] + j, c[2]]; } }
      const pull = size > 1 ? 0.15 : 0.42 * r.next(), dx = x - b[0], dz = z - b[1]; x -= dx * pull; z -= dz * pull; const cd = [dx / (bd + 0.05) * 0.5, dz / (bd + 0.05) * 0.5, b[2]];
      for (let q = 0; q < per; q++) {
        const B = [x + (q ? r.range(-0.06, 0.06) / size : 0), z + (q ? r.range(-0.06, 0.06) / size : 0), (k + 0.5) / K, r.next()]; let p = -1;
        for (let s = 0; s < seg; s++) { const t = s / seg, a = m.v({ position: [-1, t, 0], aB: B, aC: cd }), c = m.v({ position: [1, t, 0], aB: B, aC: cd }); if (p >= 0) { m.t(p, p + 1, a); m.t(a, p + 1, c); } p = a; }
        const tip = m.v({ position: [0, 1, 0], aB: B, aC: cd }); m.t(p, p + 1, tip);
      }
    }
    const g = m.geo(); g.perRank = per * (2 * (seg - 1) + 1) * 3; return g;
  }
  function rockGeometry(seed, detail) {
    const r = new GG.RNG(seed), src = new T.IcosahedronGeometry(1, detail).attributes.position, m = new Map(), pos = [], idx = [], cuts = [];
    for (let i = 0; i < 10; i++) { const n = GG.V.norm([r.gauss(), r.gauss() * 0.8 + 0.2, r.gauss()]); cuts.push([n, r.range(0.62, 0.92)]); }
    for (let i = 0; i < src.count; i++) {
      const p = [src.getX(i), src.getY(i), src.getZ(i)], k = p.map(x => Math.round(x * 2e3)).join(); let j = m.get(k);
      if (j === undefined) { j = pos.length / 3; m.set(k, j); const f = 1 + 0.17 * noise2(p[0] * 1.3 + seed, p[2] * 1.3 + p[1]) + 0.07 * noise2(p[0] * 3.1 + p[1] * 2, p[2] * 3.1 + seed); for (let q = 0; q < 3; q++) p[q] *= f; for (const [n, d] of cuts) { const e = GG.V.dot(p, n) - d; if (e > 0) for (let q = 0; q < 3; q++) p[q] -= n[q] * e * 0.86; } const g = 0.03 * noise2(p[0] * 7 + 9, p[2] * 7 + p[1] * 5); pos.push(p[0] * (1 + g), p[1] * (1 + g), p[2] * (1 + g)); }
      idx.push(j);
    }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(new Float32Array(pos), 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
  }
  function logGeometry() {                        // section ronde, 5 tronçons, bouts fermés
    const m = new Mesher({ position: 3, normal: 3, uv: 2 }), n = 9, L = 5; let base = 0;
    for (let l = 0; l <= L; l++) for (let i = 0; i <= n; i++) { const a = -Math.PI + 1e-3 + i / n * (TAU - 2e-3), c = Math.cos(a), s = Math.sin(a); m.v({ position: [c, s, l / L], normal: [c, s, 0] }); }
    for (let l = 0; l < L; l++) for (let i = 0; i < n; i++) { const a = l * (n + 1) + i; m.t(a, a + 1, a + n + 1); m.t(a + 1, a + n + 2, a + n + 1); }
    for (const e of [0, 1]) { base = m.n; const nz = e ? 1 : -1; m.v({ position: [0, 0, e], normal: [0, 0, nz] }); for (let i = 0; i <= n; i++) { const a = -Math.PI + 1e-3 + i / n * (TAU - 2e-3); m.v({ position: [Math.cos(a) * 0.999, Math.sin(a) * 0.999, e], normal: [0, 0, nz] }); } for (let i = 0; i < n; i++) if (e) m.t(base, base + 1 + i, base + 2 + i); else m.t(base, base + 2 + i, base + 1 + i); }
    return m.geo();
  }
  function plankGeometry() {                      // planche chanfreinée : 4 faces + 4 arêtes abattues ; uv = signe du chanfrein
    const m = new Mesher({ position: 3, normal: 3, uv: 2 }), P = [[1, -1, 0, 1], [1, 1, 0, 1], [1, 1, 1, 0], [-1, 1, 1, 0], [-1, 1, 0, 1], [-1, -1, 0, 1], [-1, -1, 1, 0], [1, -1, 1, 0]], h = Math.SQRT1_2;
    const nrm = [[1, 0], [h, h], [0, 1], [-h, h], [-1, 0], [-h, -h], [0, -1], [h, -h]], L = 3;
    for (let f = 0; f < 8; f++) { const a = P[f], b = P[(f + 1) % 8], s = m.n; for (let l = 0; l <= L; l++) for (const p of [a, b]) m.v({ position: [p[0], p[1], l / L], normal: [nrm[f][0], nrm[f][1], 0], uv: [p[2], p[3]] }); for (let l = 0; l < L; l++) { const i = s + l * 2; m.t(i, i + 1, i + 2); m.t(i + 1, i + 3, i + 2); } }
    for (const e of [0, 1]) { const s = m.n; for (const p of P) m.v({ position: [p[0], p[1], e], normal: [0, 0, e ? 1 : -1], uv: [p[2], p[3]] }); for (let i = 1; i < 7; i++) if (e) m.t(s, s + i, s + i + 1); else m.t(s, s + i + 1, s + i); }
    return m.geo();
  }
  /* Feuillages : bois en prismes et bouquets de feuilles en cartes. La carte garde son centre (position) et son étendue (aQ) pour pouvoir rétrécir en hiver. */
  const FOL = { position: 3, normal: 3, uv: 2, aQ: 3, aK: 4 };
  function card(m, r, c, n, size, tile, ao) {
    const V = GG.V, d = V.norm([n[0] + r.gauss() * 0.55, n[1] + r.gauss() * 0.45 + 0.15, n[2] + r.gauss() * 0.55]), u = V.perp(d, [r.gauss(), r.gauss() * 0.4, r.gauss()]), v = V.cross(d, u), k = [1, ao, r.next(), r.next()], tx = tile % 2 * 0.5, ty = (tile >> 1) * 0.5, s = m.n;
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) m.v({ position: c, normal: n, uv: [tx + 0.25 + a * 0.24, ty + 0.25 + b * 0.24], aQ: [0, 1, 2].map(i => (u[i] * a + v[i] * b) * size), aK: k });
    m.t(s, s + 1, s + 2); m.t(s, s + 2, s + 3);
  }
  function stick(m, a, b, r0, r1, sides, ao, ph) {
    const d = GG.V.norm([b[0] - a[0], b[1] - a[1], b[2] - a[2]]), u = GG.V.perp(d, [1, 0, 0]), v = GG.V.cross(d, u), s = m.n;
    for (let i = 0; i <= sides; i++) { const c = Math.cos(i / sides * TAU), q = Math.sin(i / sides * TAU), n = [0, 1, 2].map(k => u[k] * c + v[k] * q); m.v({ position: a.map((x, k) => x + n[k] * r0), normal: n, uv: [i / sides, 0], aK: [0, ao, 0, ph] }); m.v({ position: b.map((x, k) => x + n[k] * r1), normal: n, uv: [i / sides, 1], aK: [0, ao, 0, ph] }); }
    for (let i = 0; i < sides; i++) { const k = s + i * 2; m.t(k, k + 2, k + 1); m.t(k + 1, k + 2, k + 3); }
  }
  // marque la fin du préfixe « allégé » ; les cartes allégées sont agrandies dans le shader (graine + 2)
  const lodMark = m => { m.lite = m.i.length; };
  function bushGeometry(seed) {
    const r = new GG.RNG(seed), m = new Mesher(FOL), lobes = Array.from({ length: 7 }, () => [r.range(-0.6, 0.6), r.range(0.3, 0.78), r.range(-0.45, 0.45), r.range(0.28, 0.46)]);
    const twigs = []; for (let i = 0; i < 14; i++) { const l = lobes[i % 7], a = [r.range(-0.18, 0.18), 0, r.range(-0.15, 0.15)], b = [l[0] + r.gauss() * 0.2, l[1] + r.range(0, 0.3), l[2] + r.gauss() * 0.2], c = [lerp(a[0], b[0], 0.45) + r.gauss() * 0.05, b[1] * 0.55, lerp(a[2], b[2], 0.45) + r.gauss() * 0.05]; stick(m, a, c, 0.014, 0.008, 3, 0.4, 0.3); stick(m, c, b, 0.008, 0.002, 3, 0.7, 0.3); twigs.push(c); }
    for (let i = 0; i < 200; i++) { if (i === 84) lodMark(m); const l = r.pick(lobes), n = GG.V.norm([r.gauss(), r.gauss() + 0.25, r.gauss()]), k = 0.72 + 0.3 * r.next(), p = [l[0] + n[0] * l[3] * k, Math.max(0.06, l[1] + n[1] * l[3] * k), l[2] + n[2] * l[3] * k], o = GG.V.norm([p[0] * 0.8 + n[0] * 0.6, p[1] - 0.35 + n[1] * 0.5, p[2] * 0.9 + n[2] * 0.6]); card(m, r, p, o, r.range(0.085, 0.14), r.int(2), lerp(0.35, 1, clamp01(p[1] * 0.7 + 0.3 * k))); }
    for (const c of twigs) for (let j = 0; j < 2; j++) stick(m, c, [c[0] + r.gauss() * 0.22, c[1] + r.range(0.08, 0.4), c[2] + r.gauss() * 0.22], 0.005, 0.0015, 2, 0.6, 0.3);
    const g = m.geo(); g.lite = m.lite; return g;
  }
  function treeGeometry(seed, type) {             // hauteur 1 ; type 0 : couronne ronde, 1 : élancée, 2 : étalée
    const r = new GG.RNG(seed), m = new Mesher(FOL), tips = [], up = [0.42, 0.95, 0.24][type], V = GG.V;
    if (type === 3) {                              // conifère : verticilles retombants
      stick(m, [0, -0.02, 0], [0, 0.97, 0], 0.02, 0.003, 6, 0.6, 0); for (let i = 0; i < 26; i++) { const y = lerp(0.1, 0.99, i / 25), R = (1 - y) * 0.27 + 0.012, k = 4 + Math.round(15 * (1 - y)); for (let j = 0; j < k; j++) { const a = j / k * TAU + i * 0.7 + r.range(-0.15, 0.15), q = R * r.range(0.5, 1.05), c = [Math.cos(a) * q, y - q * 0.42 + r.gauss() * 0.008, Math.sin(a) * q]; card(m, r, c, V.norm([Math.cos(a), 0.45, Math.sin(a)]), 0.022 + 0.034 * (1 - y), 2 + r.int(2), lerp(0.35, 1, q / R)); if (j % 3 === 0) stick(m, [0, y, 0], c, 0.004, 0.001, 3, 0.4, 0); } }
      const g = m.geo(); g.lite = m.i.length; return g;
    }
    const grow = (p, d, len, rad, lv) => {
      let q = p, e = d; const n = lv === 0 ? 4 : 2; for (let i = 0; i < n; i++) { e = V.norm([e[0] + r.gauss() * 0.13, e[1] + r.gauss() * 0.08 + 0.06, e[2] + r.gauss() * 0.13]); const b = [0, 1, 2].map(k => q[k] + e[k] * len / n), r1 = rad * (1 - 0.32 / n * (i + 1)); stick(m, q, b, rad * (1 - 0.32 / n * i) * (lv === 0 && i === 0 ? 1.25 : 1), r1, lv === 0 ? 7 : lv === 1 ? 5 : 3, 0.8, lv * 0.2); if (lv === 0 && i > 0 && i < 3) { const a = r.range(0, TAU); grow(b, V.norm([Math.cos(a), up, Math.sin(a)]), len * 0.55, rad * 0.4, 1); } q = b; }
      if (lv >= 3) { tips.push([q, e]); return; } if (lv === 2) tips.push([q, e]);
      const nb = lv === 0 ? 5 : 3; let a = r.range(0, TAU); for (let i = 0; i < nb; i++) { a += 2.4; const o = V.perp(e, [Math.cos(a), 0, Math.sin(a)]), k = i === 0 ? 0.35 : r.range(0.6, 1.0); grow(q, V.norm([e[0] + o[0] * k, e[1] + o[1] * k + up * 0.35, e[2] + o[2] * k]), len * r.range(0.55, 0.78), rad * (i === 0 ? 0.58 : 0.42), lv + 1); }
    };
    grow([0, -0.02, 0], [0, 1, 0], [0.3, 0.34, 0.24][type], 0.0185, 0); const ramilles = () => { for (const [p, e] of tips) for (let i = 0; i < 4; i++) { const d = V.norm([e[0] + r.gauss() * 0.6, e[1] + r.gauss() * 0.4 + 0.25, e[2] + r.gauss() * 0.6]), L = r.range(0.035, 0.085); stick(m, p, [p[0] + d[0] * L, p[1] + d[1] * L, p[2] + d[2] * L], 0.0011, 0.0005, 2, 0.8, 0.6); } }; let cy = 0; for (const [p] of tips) cy += p[1] / tips.length;
    const per = Math.max(2, Math.round(640 / tips.length)); for (let i = 0; i < per; i++) { if (i === Math.ceil(per * 0.4)) lodMark(m); for (const [p] of tips) { const c = [p[0] + r.gauss() * 0.045, p[1] + r.gauss() * 0.04, p[2] + r.gauss() * 0.045], o = V.norm([c[0], (c[1] - cy) * 1.1 + 0.05, c[2]]), dd = Math.hypot(c[0], c[1] - cy, c[2]) * 2.6; card(m, r, c, o, r.range(0.036, 0.06), 2 + r.int(2), lerp(0.4, 1, clamp01(dd * 0.6 + (c[1] - cy) * 0.9 + 0.2))); } }
    ramilles(); const g = m.geo(); g.lite = m.lite; return g;
  }
  // atlas des feuillages : R clarté, G fleur, B découpe ; 2 rameaux (haie) et 2 masses de petites feuilles (arbres)
  function foliageAtlas() {
    const S = 256, cv = document.createElement('canvas'); cv.width = cv.height = S * 2; const c = cv.getContext('2d'), r = new GG.RNG(31); c.fillStyle = 'rgb(110,0,0)'; c.fillRect(0, 0, S * 2, S * 2);
    const leaf = (x, y, a, L, W) => { const l = r.range(70, 200) | 0; for (const [s, k] of [[-1, 0.86], [1, 1.1]]) { c.save(); c.translate(x, y); c.rotate(a); c.fillStyle = `rgb(${Math.min(255, l * k) | 0},0,255)`; c.beginPath(); c.moveTo(0, 0); c.quadraticCurveTo(L * 0.42, s * W, L, 0); c.closePath(); c.fill(); c.restore(); } };
    const bloom = (x, y, R) => { for (let i = 0; i < 5; i++) { const a = i / 5 * TAU; c.fillStyle = 'rgb(200,255,255)'; c.beginPath(); c.arc(x + Math.cos(a) * R * 0.6, y + Math.sin(a) * R * 0.6, R * 0.5, 0, TAU); c.fill(); } };
    for (let k = 0; k < 4; k++) {
      c.save(); c.beginPath(); c.rect(k % 2 * S, (k >> 1) * S, S, S); c.clip(); c.translate(k % 2 * S + S / 2, (k >> 1) * S + S / 2);
      if (k < 2) for (let b = 0; b < 5; b++) { const a0 = b / 5 * TAU + r.range(-0.3, 0.3); let x = 0, y = 0, a = a0; for (let i = 0; i < 6; i++) { a += r.gauss() * 0.14; const nx = x + Math.cos(a) * 17, ny = y + Math.sin(a) * 17; c.strokeStyle = 'rgb(60,0,255)'; c.lineWidth = 2.4; c.beginPath(); c.moveTo(x, y); c.lineTo(nx, ny); c.stroke(); x = nx; y = ny; for (const s of [-1, 1]) leaf(x, y, a + s * r.range(0.6, 1.1), r.range(22, 34), r.range(11, 17)); if (r.chance(0.3)) bloom(x + r.gauss() * 9, y + r.gauss() * 9, 6); } leaf(x, y, a, 28, 13); }
      else for (let i = 0; i < 190; i++) { const q = Math.sqrt(r.next()) * 102, a = r.range(0, TAU); leaf(Math.cos(a) * q * r.range(0.9, 1.05), Math.sin(a) * q, a + r.gauss() * 0.9, r.range(15, 25), r.range(7, 11)); if (i % 16 === 0) bloom(Math.cos(a + 1) * q, Math.sin(a + 1) * q, 4); }
      c.restore();
    }
    const t = new T.CanvasTexture(cv); t.flipY = false; t.colorSpace = T.NoColorSpace; t.generateMipmaps = true; t.minFilter = T.LinearMipmapLinearFilter; t.anisotropy = 4; return t;
  }

  /* =====================================================================
     Saisons de l'herbe et des cultures : clés le long de l'année
     ===================================================================== */
  // y, verte rgb, sèche rgb, hauteur (m), sécheresse, épis
  const KEYS = [
    [0.00, .084, .106, .038, .20, .152, .084, .062, .50, 0], [0.05, .084, .124, .037, .22, .165, .084, .085, .20, 0], [0.14, .083, .130, .035, .205, .195, .092, .118, .03, 0],
    [0.24, .070, .110, .031, .215, .210, .098, .142, .06, .55], [0.34, .067, .099, .030, .235, .232, .108, .150, .22, 1], [0.44, .071, .094, .031, .245, .244, .110, .148, .52, 1],
    [0.54, .074, .092, .032, .225, .215, .098, .132, .60, .9], [0.66, .072, .083, .033, .19, .175, .085, .105, .64, .5], [0.78, .063, .072, .032, .180, .134, .072, .076, .66, .12], [0.90, .061, .070, .032, .160, .120, .067, .062, .64, 0], [1.00, .084, .106, .038, .20, .152, .084, .062, .50, 0]];
  const LANDK = [  // blé, colza, terre
    [0.00, .062, .120, .026, .060, .115, .028, .085, .062, .042], [0.09, .058, .135, .024, .18, .21, .030, .090, .066, .044], [0.17, .056, .130, .024, .37, .325, .040, .070, .085, .035], [0.24, .085, .135, .030, .12, .155, .032, .055, .100, .026], [0.33, .27, .205, .070, .17, .150, .055, .055, .105, .025],
    [0.45, .34, .245, .088, .24, .175, .080, .070, .100, .028], [0.52, .26, .195, .092, .16, .115, .062, .105, .082, .042], [0.62, .115, .082, .050, .075, .105, .030, .090, .064, .042], [0.75, .070, .085, .034, .060, .092, .028, .082, .060, .042], [1.00, .062, .120, .026, .060, .115, .028, .085, .062, .042]];
  const keyed = (K, y, out) => { let i = 1; while (i < K.length - 1 && y > K[i][0]) i++; const a = K[i - 1], b = K[i], t = smooth(a[0], b[0], y); for (let j = 1; j < a.length; j++) out[j - 1] = a[j] + (b[j] - a[j]) * t; return out; };

  /* =====================================================================
     Le module
     ===================================================================== */
  class TerrainGfx {
    constructor(game) {
      this.game = game; this.gfx = game.gfx; this.decor = decor; this.props = decor.props; this.bench = decor.bench; this.hives = decor.hives; this.gate = decor.gate;
      this.group = new T.Group(); this.group.name = 'decor'; this.gfx.scene.add(this.group); this.tick = 0; this.k9 = new Array(9).fill(0); this.l9 = new Array(9).fill(0);
      const v3 = () => ({ value: new T.Vector3() }), v4 = (a, b, c, d) => ({ value: new T.Vector4(a, b, c, d) });
      this._fields(); this._mask();
      this.u = {
        uField: { value: this.fieldTex }, uLitter: { value: this.litterTex }, uMask: { value: this.maskTex }, uGA: v3(), uGB: v3(), uGS: v4(0.12, 0, 0, 0), uGQ: v4(0.66, 0.001, terrain.waterLevel, 0),
        uL1: v3(), uL2: v3(), uL3: v3(), uTr: v4(1, 0, 0, 0), uRain: { value: 0 }, uRefl: { value: null }, uReflM: { value: new T.Matrix4() }, uReflK: { value: 0 }, uPondC: { value: new T.Vector3(POND.x, POND.z, POND.r) }, uAtlas: { value: foliageAtlas() },
      };
      this._season(0); this._ground(); this._grass(); this._water(); this._wood(); this._rocks(); this._foliage(); this._pondPlants(); this._horizon();
      this._onQuality = GG.on('quality', () => this._quality()); this._quality(); this.update(0);
    }
    mat(o) { const u = Object.assign({}, this.u, o.uniforms || {}); return this.gfx.material(Object.assign({}, o, { uniforms: u, vertex: GX + (o.shV ? GXV : '') + o.vertex, fragment: GX + o.fragment })); }
    add(geo, mat, order) { const m = new T.Mesh(geo, mat); m.frustumCulled = false; m.matrixAutoUpdate = false; m.renderOrder = order || 0; this.group.add(m); return m; }

    /* ---------- champs vivants : humidité, fertilité, lumière, feuilles mortes ---------- */
    _fields() {
      const n = 128, mk = d => { const t = new T.DataTexture(d, n, n, T.RGBAFormat, T.UnsignedByteType); t.minFilter = t.magFilter = T.LinearFilter; t.generateMipmaps = false; t.needsUpdate = true; return t; };
      this.fNow = new Float32Array(n * n * 8); this.fGoal = new Float32Array(n * n * 8); this.fTmp = new Float32Array(n * n);
      this.fieldTex = mk(this.fBytes = new Uint8Array(n * n * 4)); this.litterTex = mk(this.lBytes = new Uint8Array(n * n * 4)); this.fieldT = 0; this._sample(); this.fNow.set(this.fGoal); this._uploadFields();
    }
    _sample() {
      const w = this.game.world, n = 128, G = this.fGoal, L = this.fTmp, so = w.soil, m = so && so.n || 50, sc = m / 100; let i = 0;
      const at = (a, x, z) => { x = clamp((x + 50) * sc - 0.5, 0, m - 1.001); z = clamp((z + 50) * sc - 0.5, 0, m - 1.001); const ix = x | 0, iz = z | 0, fx = x - ix, fz = z - iz, o = iz * m + ix; return (a[o] * (1 - fx) + a[o + 1] * fx) * (1 - fz) + (a[o + m] * (1 - fx) + a[o + m + 1] * fx) * fz; };
      for (let z = 0; z < n; z++) for (let x = 0; x < n; x++, i++) L[i] = w.light ? w.light.ground(x - 63.5, z - 63.5) : 1;
      for (let z = 0; z < n; z++) for (let x = 0; x < n; x++) {
        const o = z * n + x, x0 = x ? o - 1 : o, x1 = x < n - 1 ? o + 1 : o, dz = z ? -n : 0, dw = z < n - 1 ? n : 0, g = o * 8;
        G[g] = so ? clamp01(at(so.moisture, x - 63.5, z - 63.5)) : 0.5; G[g + 1] = so ? clamp01(at(so.fertility, x - 63.5, z - 63.5)) : 0.5;
        G[g + 2] = (L[o] * 4 + (L[x0] + L[x1] + L[o + dz] + L[o + dw]) * 2 + L[x0 + dz] + L[x1 + dz] + L[x0 + dw] + L[x1 + dw]) / 16; G[g + 3] = 0; G[g + 4] = G[g + 5] = G[g + 6] = 0; G[g + 7] = 0;
      }
      // feuilles mortes : elles tombent en automne sous chaque couronne, gardent sa couleur, et pourrissent au printemps
      const y = w.yearFrac, k = y < 0.3 ? 0.8 * (1 - smooth(0, 0.22, y)) : smooth(0.56, 0.75, y); this.litter = k > 0.01;
      if (k > 0.01) {
        for (const t of w.trees) {
          const e = t.ph.evergreen || 0, a = k * (1 - e) * clamp01(t.ph.leafDensity * 1.15) * smooth(0.4, 1.6, t.crown) * (t.dead ? 1 - smooth(0, 1, t.deadT || 0) : 1); if (a < 0.02) continue;
          const R = t.crown * 1.35 + 0.8, c = t.ph.colAutumn, cx = t.x + (t.cx - t.x) * 0.7 + 63.5, cz = t.z + (t.cz - t.z) * 0.7 + 63.5;
          for (let z = Math.max(0, Math.ceil(cz - R)); z <= Math.min(n - 1, cz + R); z++) for (let x = Math.max(0, Math.ceil(cx - R)); x <= Math.min(n - 1, cx + R); x++) { const q = Math.hypot(x - cx, z - cz) / R; if (q > 1) continue; const f = a * (1 - smooth(0.35, 1, q)), g = (z * n + x) * 8; G[g + 4] += c[0] * f; G[g + 5] += c[1] * f; G[g + 6] += c[2] * f; G[g + 7] += f; }
        }
        for (let g = 0; g < G.length; g += 8) { const s = G[g + 7]; if (s > 0) { G[g + 4] = Math.sqrt(G[g + 4] / s); G[g + 5] = Math.sqrt(G[g + 5] / s); G[g + 6] = Math.sqrt(G[g + 6] / s); G[g + 7] = Math.min(1, s); } else { G[g + 4] = 0.42; G[g + 5] = 0.3; G[g + 6] = 0.18; } }
      }
    }
    _uploadFields() { const A = this.fNow, f = this.fBytes, l = this.lBytes; for (let i = 0, j = 0; i < A.length; i += 8, j += 4) { f[j] = A[i] * 255; f[j + 1] = A[i + 1] * 255; f[j + 2] = A[i + 2] * 255; l[j] = A[i + 4] * 255; l[j + 1] = A[i + 5] * 255; l[j + 2] = A[i + 6] * 255; l[j + 3] = A[i + 7] * 255; } this.fieldTex.needsUpdate = this.litterTex.needsUpdate = true; }
    // plan fixe, 0,5 m par texel : R distance à la mare, G hautes herbes, B sentier
    _mask() {
      const n = 256, d = new Uint16Array(n * n * 4), hf = T.DataUtils.toHalfFloat, r = decor;
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
        const x = (i + 0.5) / 2 - 64, z = (j + 0.5) / 2 - 64, o = (j * n + i) * 4, m = Math.max(Math.abs(x), Math.abs(z)), nz = noise2(x / 1.9 + 5, z / 1.9) * 0.5 + 0.5;
        let tall = Math.exp(-(((m - 50.7) / 0.75) ** 2)) * (0.55 + 0.6 * nz) + (m > 51.5 ? 0.35 : 0); tall = Math.max(tall, smooth(0.66, 0.86, noise2(x / 2.6 + 31, z / 2.6 - 12) * 0.5 + 0.5) * 0.75 * smooth(0.45, 0.6, noise2(x / 17 + 3, z / 17) * 0.5 + 0.5));
        for (const k of r.rocks) { const e = Math.hypot(x - k.x, z - k.z) - k.s; if (e < 1) tall = Math.max(tall, 0.75 * smooth(0.7, 0.05, e) * (0.5 + 0.6 * nz)); }
        for (const h of r.hives) tall *= smooth(0.4, 1.1, Math.hypot(x - h.x, z - h.z + 0.4)); const q = terrain.pondDist(x, z); if (q < 1.6) tall = Math.max(tall, 0.5 * smooth(1.55, 1.25, q) * smooth(1.08, 1.2, q) * nz);
        const pd = distPath(x + noise2(x / 3, z / 3) * 0.45, z + noise2(z / 3 + 9, x / 3) * 0.45), bd = Math.hypot(x - r.bench.x, z - r.bench.z), wear = Math.max(Math.exp(-((pd / 0.52) ** 2)) * (0.6 + 0.4 * nz), smooth(1.4, 0.3, bd) * 0.75, ...r.hives.map(h => smooth(1.1, 0.35, Math.hypot(x - h.x, z - h.z + 0.35)) * 0.6));
        d[o] = hf(Math.min(4, q)); d[o + 1] = hf(clamp01(tall * (1 - wear))); d[o + 2] = hf(clamp01(wear)); d[o + 3] = hf(1);
      }
      const t = this.maskTex = new T.DataTexture(d, n, n, T.RGBAFormat, T.HalfFloatType); t.minFilter = t.magFilter = T.LinearFilter; t.generateMipmaps = false; t.needsUpdate = true;
    }
    _season(dt) {
      const w = this.game.world, y = w.yearFrac, u = this.u, k = keyed(KEYS, y, this.k9), l = keyed(LANDK, y, this.l9), ww = w.weather || {}, temp = ww.temp === undefined ? 12 : ww.temp, l0 = GG.leafPhase(y, 0, 0, this.lp || (this.lp = {})), s = dt > 0 ? 1 - Math.exp(-dt * 0.35) : 1;
      u.uGA.value.set(k[0], k[1], k[2]); u.uGB.value.set(k[3], k[4], k[5]);
      const cold = smooth(0.74, 0.79, y) * (1 - smooth(0.965, 0.998, y)) * (1 - smooth(1.5, 6, temp)), snow = this.gfx.u.uSnow.value; this.cold = lerp(this.cold === undefined ? cold : this.cold, cold, s); this.rain = lerp(this.rain || 0, (ww.rain || 0) * (1 - clamp01(ww.snow || 0)), s * 2 > 1 ? 1 : s * 2);
      u.uGS.value.set(k[6], k[7], k[8], this.cold * (1 - 0.6 * snow)); u.uGQ.value.w = smooth(0.15, 0.9, Math.max(this.cold, snow * smooth(0.7, 0.75, y))); u.uRain.value = this.rain;
      u.uL1.value.fromArray(l, 0); u.uL2.value.fromArray(l, 3); u.uL3.value.fromArray(l, 6); u.uTr.value.set(l0.leaf, l0.autumn, l0.fall, smooth(0.07, 0.11, y) * (1 - smooth(0.18, 0.23, y)));
    }

    /* ---------- sol et horizon ---------- */
    _ground() { this.ground = this.add(groundGeometry(), this.mat({ vertex: GROUND_V, fragment: GROUND_F }), 5); }   // dessiné après le reste : l'herbe et les arbres le masquent
    _horizon() {
      const m = new Mesher({ position: 3, uv: 2 }), n = 220; for (const [R, h, s, k] of [[640, 46, 2.1, 0], [860, 84, 5.7, 1]]) { const b = m.n; for (let i = 0; i <= n; i++) { const a = i / n * TAU, c = Math.cos(a), q = Math.sin(a), e = h * (0.62 + 0.38 * noise2(c * 2.6 + s, q * 2.6) + 0.14 * noise2(c * 9 + s, q * 9) + 0.03 * noise2(c * 41, q * 41 + s)); m.v({ position: [c * R, -30, q * R], uv: [k, 0] }); m.v({ position: [c * R, e, q * R], uv: [k, 1] }); if (i < n) { const j = b + i * 2; m.t(j, j + 2, j + 1); m.t(j + 1, j + 2, j + 3); } } }
      this.ridge = this.add(m.geo(), this.mat({ vertex: RIDGE_V, fragment: RIDGE_F, side: T.DoubleSide, light: true }), 6);
      // bois et haies de la campagne
      const asp = this._bake(), r = new GG.RNG(808), A = [], B = [], put = (x, z, h, ty) => { A.push(x, terrain.height(x, z) - 0.3, z, h * asp[ty] * r.range(0.85, 1.2) * (r.chance(0.5) ? 1 : -1)); B.push(h, ty, r.next(), r.next()); }, step = 8.5, leafy = () => r.next() < 0.6 ? 0 : r.next() < 0.5 ? 1 : 2;
      for (let gz = -430; gz < 430; gz += step) for (let gx = -430; gx < 430; gx += step) {
        const x = gx + r.range(-3.6, 3.6), z = gz + r.range(-3.6, 3.6), d = Math.hypot(x, z); if (d < 104 || d > 425) continue; const q = land(x, z), con = r.next();
        if (q.kind >= 0.86 && d > 150) { const ev = GG.hash01(Math.floor(x / 60), Math.floor(z / 60)) > 0.6 ? con < 0.75 : con < 0.12; put(x, z, ev ? r.range(11, 18) : r.range(9, 15), ev ? 3 : leafy()); if (r.chance(0.6)) put(x + r.range(-4, 4), z + r.range(-4, 4), r.range(8, 13), leafy()); }
        else if (q.edge < 3.6 && q.border > 0.3) { if (r.chance(0.3)) put(x, z, r.range(8, 13), leafy()); put(x, z, r.range(2.2, 4), 4); if (r.chance(0.6)) put(x + r.range(-3, 3), z + r.range(-3, 3), r.range(1.8, 3.2), 4); }
        else if (r.chance(0.006)) put(x, z, r.range(9, 13), leafy());
      }
      const q = new Mesher({ position: 3 }); q.v({ position: [-1, 0, 0] }); q.v({ position: [1, 0, 0] }); q.v({ position: [1, 1, 0] }); q.v({ position: [-1, 1, 0] }); q.t(0, 1, 2); q.t(0, 2, 3);
      this.woods = this.add(instanced(q.geo(), { iA: [4, A], iB: [4, B] }), this.mat({ vertex: WOODS_V, fragment: WOODS_F, side: T.DoubleSide, alphaToCoverage: true, uniforms: { uImp: { value: this.impRT.texture } } }), 4);
    }
    // portraits des cinq silhouettes (trois feuillus, un conifère, un buisson), avec et sans feuilles ; renvoie leur demi-largeur relative
    _bake() {
      const S = 256, rt = this.impRT = new T.WebGLRenderTarget(S * 5, S * 2, { minFilter: T.LinearMipmapLinearFilter, magFilter: T.LinearFilter, generateMipmaps: true, depthBuffer: true }), r = this.gfx.renderer, sc = new T.Scene(), cam = new T.OrthographicCamera(-1, 1, 1, 0, 0.1, 10), out = [];
      const mat = new T.ShaderMaterial({ vertexShader: BAKE_V, fragmentShader: BAKE_F, uniforms: { uAtlas: this.u.uAtlas, lf: { value: 1 } }, side: T.DoubleSide }), old = r.getRenderTarget(); cam.position.set(0, 0, 5); cam.updateMatrixWorld();
      const mesh = new T.Mesh(this.folGeo[0], mat); mesh.frustumCulled = false; sc.add(mesh); r.setClearColor(0x000000, 0); r.setRenderTarget(rt); r.clear(true, true, false); rt.scissorTest = true;
      this.folGeo.forEach((g, i) => { const p = g.attributes.position, q = g.attributes.aQ; let X = 0, Y = 0; for (let k = 0; k < p.count; k++) { X = Math.max(X, Math.abs(p.getX(k) + q.getX(k))); Y = Math.max(Y, p.getY(k) + q.getY(k)); } out[i] = X / Y; cam.left = -X * 1.02; cam.right = X * 1.02; cam.top = Y * 1.01; cam.bottom = 0; cam.updateProjectionMatrix(); mesh.geometry = g; for (let l = 0; l < 2; l++) { rt.viewport.set(i * S, l * S, S, S); rt.scissor.set(i * S, l * S, S, S); mat.uniforms.lf.value = l; r.setRenderTarget(rt); r.render(sc, cam); } });
      rt.viewport.set(0, 0, S * 5, S * 2); rt.scissor.set(0, 0, S * 5, S * 2); rt.scissorTest = false; r.setRenderTarget(old); r.setClearColor(0x000000, 1); mat.dispose(); return out;
    }

    /* ---------- herbe ---------- */
    _grass() {
      const cells = (R, S) => { const l = [], n = Math.ceil(R / S) + 1; for (let z = -n; z <= n; z++) for (let x = -n; x <= n; x++) { const d = Math.hypot(x, z) * S; if (d < R + S) l.push([x, z, d]); } l.sort((a, b) => a[2] - b[2]); return Int16Array.from(l.flatMap(c => [c[0], c[1]])); };
      this.cellN = cells(R_NEAR, 1); this.cellF = cells(R_FAR, 4); this.fr = new T.Frustum(); this.vp = new T.Matrix4(); this.vpOld = new T.Matrix4();
      const hy = this.hy = new Float32Array(128 * 128); for (let z = 0; z < 128; z++) for (let x = 0; x < 128; x++) hy[z * 128 + x] = terrain.height(x - 63.5, z - 63.5);
      const near = this.mat({ vertex: BLADE_V, fragment: BLADE_F, side: T.DoubleSide, shV: true, defines: { PATCH: '1.0' } }), far = this.mat({ vertex: BLADE_V, fragment: BLADE_F, side: T.DoubleSide, shV: true, defines: { PATCH: '4.0', FAR: 1 } });
      const lay = (K, seg, per, size, cap, mat) => { const g = bladePatch(K, seg, per, size), i = instanced(g, { iP: [4, new Float32Array(cap * 4)] }, true), m = this.add(i, mat, -2); return { m, g: i, a: i.attributes.iP, d: i.attributes.iP.array, n: 0, per: g.perRank, K, cap }; };
      this.lods = [lay(PATCH_K, 4, 1, 1, 190, near), lay(Math.ceil(PATCH_K * dens(R1 - 1.3)), 2, 1, 1, 760, near), lay(Math.ceil(PATCH_K * dens(R2 - 1.3)), 1, 1, 1, 2600, near), lay(FAR_K, 1, 3, 4, 900, far), lay(Math.ceil(FAR_K * 0.62), 1, 3, 4, 900, far)];
      // le rang est rapporté au carreau complet : on le corrige pour les carreaux allégés
      for (const [i, K] of [[1, PATCH_K], [2, PATCH_K], [4, FAR_K]]) { const l = this.lods[i], b = l.g.attributes.aB; for (let j = 0; j < b.count; j++) b.array[j * 4 + 2] *= l.K / K; }
      const L = new Mesher({ position: 3, aB: 4 }), r = new GG.RNG(5); this.leafK = 260;
      for (let k = 0; k < this.leafK; k++) { const B = [fract(k * 0.7548776662 + 0.3), fract(k * 0.5698402910 + 0.7), (k + 0.5) / this.leafK, r.next()], s = L.n; for (const p of [[-1, 0, 0], [-0.5, 0.72, 0], [-0.5, -0.72, 0], [0.25, 0.8, 0], [0.25, -0.8, 0], [1.25, 0, 0], [0, 0, 0]]) L.v({ position: p, aB: B }); for (const [a, b] of [[0, 1], [1, 3], [3, 5], [5, 4], [4, 2], [2, 0]]) L.t(s + 6, s + a, s + b); }
      const lg = instanced(L.geo(), { iP: [4, new Float32Array(900 * 4)] }, true); this.leaves = { m: this.add(lg, this.mat({ vertex: LEAF_V, fragment: LEAF_F, side: T.DoubleSide, shV: true }), -1), g: lg, a: lg.attributes.iP, d: lg.attributes.iP.array, n: 0, cap: 900 };
    }
    // ne garde que les carreaux visibles, du plus proche au plus lointain
    _cull() {
      const cam = this.gfx.camera; cam.updateMatrixWorld(); this.vp.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); if (!this.dirty && this.vp.equals(this.vpOld)) return; this.vpOld.copy(this.vp); this.dirty = false;
      const P = this.fr.setFromProjectionMatrix(this.vp).planes, p = cam.position, [a, b, c, f0, f1] = this.lods, lv = this.leaves; for (const l of this.lods) l.n = 0; lv.n = 0;
      const vis = (x, y, z, r) => { for (let i = 0; i < 4; i++) { const q = P[i], n = q.normal; if (n.x * x + n.y * y + n.z * z + q.constant < -r) return false; } return true; };
      const put = (l, x, z, h) => { if (l.n >= l.cap) return; const o = l.n++ * 4, d = l.d; d[o] = x; d[o + 1] = z; d[o + 2] = Math.floor(h * 7.999); d[o + 3] = fract(h * 97.31); };
      const cx = Math.floor(p.x) + 0.5, cz = Math.floor(p.z) + 0.5, C = this.cellN, F = this.fNow;
      for (let i = 0; i < C.length; i += 2) {
        const x = cx + C[i], z = cz + C[i + 1]; if (x < -62.4 || x > 62.4 || z < -62.4 || z > 62.4) continue; const o = (z + 63.5 | 0) * 128 + (x + 63.5 | 0); if (!vis(x, this.hy[o] + 0.1, z, 0.95)) continue;
        const d = Math.hypot(x - p.x, z - p.z), h = GG.hash01(x + 900, z + 900); put(d < R1 ? a : d < R2 ? b : c, x, z, h); if (this.litter && d < 20 && F[o * 8 + 7] > 0.02) put(lv, x, z, h);
      }
      const fx = Math.floor(p.x / 4) * 4 + 2, fz = Math.floor(p.z / 4) * 4 + 2, D = this.cellF;
      for (let i = 0; i < D.length; i += 2) {
        const x = fx + D[i] * 4, z = fz + D[i + 1] * 4; if (x < -62 || x > 62 || z < -62 || z > 62) continue; const d = Math.hypot(x - p.x, z - p.z); if (d < 9.5) continue; if (!vis(x, this.hy[(z + 63.5 | 0) * 128 + (x + 63.5 | 0)] + 0.1, z, 3.2)) continue; put(d < 42 ? f0 : f1, x, z, GG.hash01(x + 77, z + 33));
      }
      this.pebbles.visible = Math.hypot(p.x - POND.x, p.z - POND.z) < 40; this.pads.visible = this.u.uTr.value.x > 0.01;
      for (const f of this.fol) {
        f.near.n = f.far.n = 0; for (const q of f.l) { const R = f.rad * Math.max(q[3], q[5]); if (!vis(q[0], q[1] + q[5] * 0.5, q[2], R)) continue; const d = Math.hypot(q[0] - p.x, q[2] - p.z), t = d < 14 + 3.4 * q[5] ? f.near : f.far, o = t.n++ * 4, a = t.g.attributes.iA.array, b = t.g.attributes.iB.array; a[o] = q[0]; a[o + 1] = q[1]; a[o + 2] = q[2]; a[o + 3] = q[3]; b[o] = q[4]; b[o + 1] = q[5]; b[o + 2] = q[6]; b[o + 3] = t === f.far ? q[7] + 2 : q[7]; }
        for (const t of [f.near, f.far]) { t.g.instanceCount = t.n; t.m.visible = t.n > 0; if (t.n) for (const k of ['iA', 'iB']) { const at = t.g.attributes[k]; at.clearUpdateRanges(); at.addUpdateRange(0, t.n * 4); at.needsUpdate = true; } }
      }
      for (const l of [...this.lods, lv]) { l.g.instanceCount = l.n; l.m.visible = l.n > 0; if (l.n) { l.a.clearUpdateRanges(); l.a.addUpdateRange(0, l.n * 4); l.a.needsUpdate = true; } }
    }
    _quality() {
      const q = this.gfx.quality, k = clamp(q.grass / 1.5, 0.1, 1); this.u.uGQ.value.x = k;
      for (const l of this.lods) l.g.setDrawRange(0, Math.min(l.K, Math.ceil(l.per === undefined ? l.K : (l === this.lods[0] || l === this.lods[3] ? l.K : l.K) * k)) * l.per);
      this.leaves.g.setDrawRange(0, Math.ceil(this.leafK * Math.min(1, k * 1.35)) * 18); this.reflOn = q.post > 1 && q.grass >= 0.9; this.reflEvery = q.grass >= 0.9 ? 1 : 2; this.dirty = true;
    }

    /* ---------- mare ---------- */
    _water() {
      const m = new Mesher({ position: 3 }), nr = 14, na = 96, y = terrain.waterLevel; m.v({ position: [POND.x, y, POND.z] });
      for (let i = 1; i <= nr; i++) for (let j = 0; j < na; j++) { const a = j / na * TAU, c = Math.cos(a), s = Math.sin(a), R = 1 / (terrain.pondDist(POND.x + c * 5, POND.z + s * 5) / 5) * 1.05 * i / nr; m.v({ position: [POND.x + c * R, y, POND.z + s * R] }); }
      for (let j = 0; j < na; j++) { const k = (j + 1) % na; m.t(0, 1 + k, 1 + j); for (let i = 0; i < nr - 1; i++) { const a = 1 + i * na + j, b = 1 + i * na + k; m.t(a, b, a + na); m.t(b, b + na, a + na); } }
      const mat = this.mat({ vertex: WATER_V, fragment: WATER_F, transparent: true }); mat.premultipliedAlpha = true; this.water = this.add(m.geo(), mat, 1);
      const rt = this.reflRT = new T.WebGLRenderTarget(16, 16, { type: T.HalfFloatType, minFilter: T.LinearFilter, magFilter: T.LinearFilter, generateMipmaps: false, depthBuffer: true, samples: 2 }); this.u.uRefl.value = rt.texture; for (const k of ['uRefl']) mat.uniforms[k].value = rt.texture;
      this.reflCam = new T.PerspectiveCamera(); this.reflCam.layers.set(2); this.reflCam.layers.enable(4);   // calque 2 : ce qui projette une ombre lointaine ; calque 4 : libre, pour ajouter le ciel ou autre au reflet
    }
    // la scène vue depuis sous l'eau, en petit : arbres, haie, clôture et ciel
    _reflect() {
      if (this.gfx.frame === 0) return;       // cartes d'ombre neuves ou redimensionnées : les lire avant leur premier rendu les casserait
      const cam = this.gfx.camera, p = cam.position, d = Math.hypot(p.x - POND.x, p.z - POND.z), u = this.u; let k = this.reflOn && p.y > terrain.waterLevel + 0.05 ? 1 - smooth(48, 62, d) : 0;
      if (k > 0) { const P = this.fr.planes, y = terrain.waterLevel; for (let i = 0; i < 4 && k > 0; i++) if (P[i].normal.x * POND.x + P[i].normal.y * y + P[i].normal.z * POND.z + P[i].constant < -10.5) k = 0; }
      u.uReflK.value = k; if (k <= 0) return; if (d > 26 && this.tick % 2) return;
      const g = this.gfx, r = g.renderer, rt = this.reflRT, c = this.reflCam, y2 = 2 * terrain.waterLevel, W = Math.min(960, g.width >> 1), H = Math.max(2, Math.round(W * g.height / g.width)); if (rt.width !== W || rt.height !== H) rt.setSize(W, H);
      if (!this.skyIn && this.game.sky) { const s = this.game.sky, m = s.dome || s.mesh || s.skyMesh; if (m && m.isObject3D) m.traverse(o => o.layers.enable(4)); this.skyIn = true; }
      const f = this._f || (this._f = new T.Vector3()), up = this._up || (this._up = new T.Vector3()); f.set(0, 0, -1).applyQuaternion(cam.quaternion); up.set(0, 1, 0).applyQuaternion(cam.quaternion);
      c.position.set(p.x, y2 - p.y, p.z); c.up.set(up.x, -up.y, up.z); c.lookAt(p.x + f.x, y2 - p.y - f.y, p.z + f.z); c.updateMatrixWorld(); c.projectionMatrix.copy(cam.projectionMatrix); c.projectionMatrixInverse.copy(cam.projectionMatrixInverse); u.uReflM.value.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse);
      const old = r.getRenderTarget(); r.setClearColor(0x000000, 0); r.setRenderTarget(rt); r.clear(true, true, false); r.render(g.scene, c); r.setRenderTarget(old); r.setClearColor(0x000000, 1);
    }

    /* ---------- bois ouvragé : clôture, portillon, banc, ruches ---------- */
    _wood() {
      const logs = { iA: [], iB: [], iC: [], iD: [] }, planks = { iA: [], iB: [], iC: [], iD: [] }, r = new GG.RNG(1789), Ht = terrain.height;
      const beam = (b, p, q, w, h, o) => { o = o || {}; b.iA.push(p[0], p[1], p[2], w); b.iB.push(q[0], q[1], q[2], h); b.iC.push(o.roll || 0, r.next(), o.taper || 0, o.irr || 0); const c = o.col || [1, 1, 1]; b.iD.push(c[0], c[1], c[2], o.paint || 0); };
      const G = decor.gate, sides = [[-1, -1, 1, 0], [1, -1, 0, 1], [1, 1, -1, 0], [-1, 1, 0, -1]], posts = [];
      for (const [sx, sz, dx, dz] of sides) { const n = 40, L = FENCE * 2; for (let i = 0; i < n; i++) { let x = sx * FENCE + dx * L * i / n, z = sz * FENCE + dz * L * i / n; const j = i ? 0.14 : 0; x += r.range(-j, j) * (dx ? 1 : 0.35); z += r.range(-j, j) * (dz ? 1 : 0.35); if (Math.abs(z - G.z) < 1 && Math.abs(x - G.x) < 1.45) x = G.x + Math.sign(x - G.x || 1) * (G.w / 2 + 0.09); posts.push({ x, z, h: r.range(1.08, 1.24), l: [r.gauss() * 0.03, r.gauss() * 0.03] }); } }
      // le portillon réclame ses deux poteaux
      const near = posts.filter(p => Math.abs(p.z - G.z) < 1).sort((a, b) => Math.abs(a.x - G.x) - Math.abs(b.x - G.x)), pl = near.find(p => p.x < G.x), pr = near.find(p => p.x > G.x); pl.x = G.x - G.w / 2 - 0.09; pr.x = G.x + G.w / 2 + 0.09; pl.z = pr.z = G.z; pl.gate = pr.gate = true;
      posts.forEach((p, i) => { const y = Ht(p.x, p.z), w = (p.gate ? 0.085 : r.range(0.055, 0.075)); p.y = y; beam(logs, [p.x, y - 0.35, p.z], [p.x + p.l[0], y + p.h + (p.gate ? 0.18 : 0), p.z + p.l[1]], w, w * r.range(0.8, 1.1), { roll: r.range(0, TAU), taper: 0.12, irr: 0.34 }); void i; });
      posts.forEach((p, i) => { const q = posts[(i + 1) % posts.length]; if (p.gate && q.gate) return; const dx = q.x - p.x, dz = q.z - p.z, L = Math.hypot(dx, dz), ex = dx / L * 0.16, ez = dz / L * 0.16, nx = -dz / L * 0.075, nz = dx / L * 0.075;
        for (const h of [0.34, 0.68, 1.0]) { if (r.chance(0.035)) continue; const drop = r.chance(0.03) ? 0.42 : 0, a = Ht(p.x, p.z) + h + r.range(-0.035, 0.035), b = Ht(q.x, q.z) + h + r.range(-0.035, 0.035) - Math.min(drop, h - 0.08), w = r.range(0.038, 0.052), s = r.chance(0.5) ? 1 : 0; beam(logs, s ? [q.x + ex + nx, b, q.z + ez + nz] : [p.x - ex + nx, a, p.z - ez + nz], s ? [p.x - ex + nx, a, p.z - ez + nz] : [q.x + ex + nx, b, q.z + ez + nz], w * 1.12, w * 0.74, { roll: r.range(-0.4, 0.4) + (r.chance(0.5) ? 1.57 : 0), taper: 0.24, irr: 0.42 }); } });
      { // portillon : cadre, lisses et écharpe
        const y = Ht(G.x, G.z) + 0.1, x0 = G.x - G.w / 2 + 0.03, x1 = G.x + G.w / 2 - 0.03, z = G.z + 0.01; for (const x of [x0 + 0.035, x1 - 0.035]) beam(planks, [x, y, z], [x, y + 1.05, z], 0.035, 0.022, { irr: 0.02 });
        for (const h of [0.12, 0.42, 0.72, 0.98]) beam(planks, [x0, y + h, z - 0.035], [x1, y + h - 0.012, z - 0.035], 0.012, 0.038, { irr: 0.02 }); beam(planks, [x0 + 0.05, y + 0.12, z - 0.056], [x1 - 0.05, y + 0.96, z - 0.056], 0.034, 0.010, { roll: 1.57, irr: 0.02 }); beam(planks, [x1 - 0.05, y + 0.86, z - 0.09], [x1 + 0.14, y + 0.86, z - 0.09], 0.012, 0.012, { col: [0.05, 0.05, 0.055], paint: 1 });
      }
      { // banc
        const b = decor.bench, c = Math.cos(b.yaw), s = Math.sin(b.yaw), y = Ht(b.x, b.z), P = (l, h, f) => [b.x + c * l - s * f, y + h, b.z - s * l - c * f];   // l : vers la droite, f : vers l'avant (l'eau)
        for (const l of [-0.62, 0.62]) { beam(planks, P(l, -0.15, 0.19), P(l, 0.42, 0.16), 0.042, 0.042, { irr: 0.03 }); beam(planks, P(l, -0.15, -0.2), P(l * 1.01, 0.86, -0.31), 0.04, 0.035, { irr: 0.03 }); beam(planks, P(l, 0.39, 0.21), P(l, 0.375, -0.24), 0.03, 0.035, {}); }
        for (const f of [0.17, 0.035, -0.10]) beam(planks, P(-0.8 + r.range(-0.01, 0.01), 0.443, f), P(0.8 + r.range(-0.01, 0.01), 0.443, f), 0.06, 0.018, { irr: 0.03 }); beam(planks, P(-0.79, 0.62, -0.262), P(0.79, 0.625, -0.262), 0.014, 0.055, { roll: 0, irr: 0.03 }); beam(planks, P(-0.79, 0.77, -0.28), P(0.79, 0.765, -0.28), 0.014, 0.055, { irr: 0.03 });
      }
      const paints = [[[0.165, 0.225, 0.225], [0.215, 0.27, 0.262]], [[0.285, 0.195, 0.085], [0.335, 0.31, 0.25]]];
      decor.hives.forEach((h, i) => { // ruches : pieds, plancher, corps, hausse, toit de tôle
        const c = Math.cos(h.yaw), s = Math.sin(h.yaw), y = Ht(h.x, h.z), P = (l, e, f) => [h.x + c * l + s * f, y + e, h.z - s * l + c * f], [A, B] = paints[i], up = (e0, e1, w, d, o) => beam(planks, P(0, e0, 0), P(0, e1, 0), w, d, Object.assign({ roll: -h.yaw + Math.PI / 2 }, o));
        for (const l of [-0.2, 0.2]) for (const f of [-0.18, 0.18]) beam(planks, P(l, -0.12, f), P(l, 0.27, f), 0.026, 0.026, {}); beam(planks, P(-0.27, 0.285, 0), P(0.27, 0.285, 0), 0.27, 0.017, {});
        beam(planks, P(-0.2, 0.298, -0.32), P(0.2, 0.298, -0.32), 0.065, 0.008, { col: A, paint: 1 }); up(0.303, 0.61, 0.235, 0.235, { col: A, paint: 1, irr: 0 }); up(0.613, 0.775, 0.238, 0.238, { col: B, paint: 1 }); if (i) up(0.778, 0.94, 0.236, 0.236, { col: A, paint: 1 }); const t = i ? 0.943 : 0.778; up(t, t + 0.085, 0.262, 0.262, { col: [0.17, 0.18, 0.185], paint: 0.93 });
        beam(planks, P(-0.13, 0.322, -0.236), P(0.13, 0.322, -0.236), 0.004, 0.012, { col: [0.012, 0.01, 0.008], paint: 1 }); for (const e of [0.5, 0.71]) beam(planks, P(-0.075, e, -0.243), P(0.075, e, -0.243), 0.012, 0.014, { col: e > 0.6 ? B : A, paint: 1 }); h.top = y + t + 0.085;
      });
      const build = (geo, b, log) => { const mat = this.mat({ vertex: WOOD_V, fragment: WOOD_F, defines: log ? { LOG: 1 } : {} }), g = instanced(geo, { iA: [4, b.iA], iB: [4, b.iB], iC: [4, b.iC], iD: [4, b.iD] }), m = this.add(g, mat); this.gfx.addCaster(m, this.gfx.depthMaterial(mat), 3); return m; };
      this.fence = build(logGeometry(), logs, true); this.planks = build(plankGeometry(), planks, false);
    }

    /* ---------- pierres ---------- */
    _rocks() {
      const mat = this.mat({ vertex: ROCK_V, fragment: ROCK_F }), dm = this.gfx.depthMaterial(mat), r = new GG.RNG(66), by = [[], [], []]; for (const k of decor.rocks) by[k.v].push(k);
      this.rockMeshes = by.map((l, v) => { if (!l.length) return null; const A = [], B = [], C = []; if (!v) for (const h of decor.hives) { A.push(h.x + 0.04, h.top + 0.035, h.z + 0.03, 0.095); B.push(h.x, 1.2, 0.55, 0.4); C.push(0.2, 0.19, 0.17, 0.5); } for (const k of l) { A.push(k.x, terrain.height(k.x, k.z) + k.s * k.sy * 0.28, k.z, k.s); B.push(k.rot, k.sx, k.sy, k.seed); const g = 0.15 + 0.09 * k.seed; C.push(g * 1.02, g * 0.97, g * 0.88, 1); } const m = this.add(instanced(rockGeometry(11 + v * 7, 9), { iA: [4, A], iB: [4, B], iC: [4, C] }), mat); this.gfx.addCaster(m, dm, 3); return m; }).filter(Boolean);
      // galets de la rive, plus serrés par endroits
      const A = [], B = [], C = [], pal = [[0.17, 0.16, 0.145], [0.25, 0.225, 0.18], [0.12, 0.118, 0.115], [0.21, 0.16, 0.115], [0.32, 0.305, 0.27]];
      for (let i = 0; i < 5200 && A.length < 4 * 1100; i++) { const a = r.range(0, TAU), q = 1.03 + r.gauss() * 0.065, R = 5 / terrain.pondDist(POND.x + Math.cos(a) * 5, POND.z + Math.sin(a) * 5) * q, x = POND.x + Math.cos(a) * R, z = POND.z + Math.sin(a) * R; if (noise2(x / 2.1 + 8, z / 2.1) * 0.5 + 0.5 < 0.45 + r.next() * 0.25) continue; const s = 0.012 + 0.045 * Math.pow(r.next(), 2.6), c = r.pick(pal), k = r.range(0.75, 1.2); A.push(x, terrain.height(x, z) + s * 0.12, z, s); B.push(r.range(0, TAU), r.range(0.9, 1.6), r.range(0.42, 0.75), r.next()); C.push(c[0] * k, c[1] * k, c[2] * k, 0.12); }
      this.pebbles = this.add(instanced(rockGeometry(5, 1), { iA: [4, A], iB: [4, B], iC: [4, C] }), mat); this.gfx.addCaster(this.pebbles, dm, 1);
    }

    /* ---------- haie et arbres du voisinage ---------- */
    _foliage() {
      const mat = this.mat({ vertex: FOL_V, fragment: FOL_F, side: T.DoubleSide, alphaToCoverage: true }), dm = this.gfx.depthMaterial(mat, FOL_D), r = new GG.RNG(2024), bush = [[], [], []], tree = [[], [], [], []], G = decor.gate;
      const put = (l, x, z, sx, sy, hue) => l.push([x, terrain.height(x, z) - 0.05, z, sx, r.range(0, TAU), sy, hue, r.next()]);
      for (let s = 0; s < 4; s++) for (let u = -57; u < 57; u += r.range(1.15, 1.75)) for (let k = 0; k < 2; k++) {
        const o = 54.1 + k * 1.5 + r.gauss() * 0.35, x = s === 0 ? u : s === 1 ? o : s === 2 ? -u : -o, z = s === 0 ? -o : s === 1 ? u : s === 2 ? o : -u; if (Math.hypot(x - G.x, (z - G.z) * 0.35) < 2.6) continue;
        const lo = noise2(u / 11 + s * 9, s * 3.3) * 0.5 + 0.5; if (k === 0 && lo < 0.22 && r.chance(0.7)) continue; const h = lerp(1.0, 2.5, lo) * r.range(0.8, 1.2) * (k ? 1.12 : 0.85), sp = GG.hash01(Math.floor(u / 4.5) + s * 100, 7); put(bush[r.int(3)], x + r.gauss() * 0.2, z, r.range(1.05, 1.5) * (0.8 + 0.2 * h), h, sp * 0.97);
      }
      // arbres voisins : quelques-uns dans la haie, d'autres dans les prés alentour, avec des trouées vers les collines
      for (let i = 0, tries = 0; i < 62 && tries < 2500; tries++) { const a = r.range(0, TAU), d = i < 16 ? r.range(56, 62) : r.range(64, 112), x = Math.cos(a) * d * 1.06, z = Math.sin(a) * d * 1.06, m = Math.max(Math.abs(x), Math.abs(z)); if (m < 56.5 || Math.hypot(x - G.x, z - G.z) < 7) continue; if (noise2(Math.cos(a) * 2.4 + 5, Math.sin(a) * 2.4 + 2) < -0.12 && i >= 16) continue; if (i >= 16 && land(x, z).edge > 9 && r.chance(0.8)) continue; const h = i < 16 ? r.range(5.5, 9) : r.range(9, 15), ty = i > 20 && r.chance(0.12) ? 3 : r.next() < 0.55 ? 0 : r.next() < 0.45 ? 1 : 2; put(tree[ty], x, z, h * (ty === 1 ? 0.8 : 1), h * (ty === 3 ? 1.2 : 1), ty === 3 ? 0.95 : r.next() * 0.85); i++; }
      // trois versions : complète près du joueur, allégée au loin (toutes deux triées par le champ de vision), et une allégée complète pour les ombres et le reflet
      this.fol = []; const mk = (geo, l, rad) => {
        const A = [], B = []; for (const q of l) { A.push(q[0], q[1], q[2], q[3]); B.push(q[4], q[5], q[6], q[7] + 2); } const all = instanced(geo, { iA: [4, A], iB: [4, B] }), m = this.add(all, mat); all.setDrawRange(0, geo.lite); this.gfx.addCaster(m, dm, 2); m.layers.disable(0);
        const dyn = lite => { const g = instanced(geo, { iA: [4, new Float32Array(A.length)], iB: [4, new Float32Array(A.length)] }, true); if (lite) g.setDrawRange(0, geo.lite); return { g, m: this.add(g, mat), n: 0 }; }; this.fol.push({ l, rad, near: dyn(false), far: dyn(true) }); return m;
      };
      const bg = bush.map((l, i) => bushGeometry(300 + i)), tg = tree.map((l, i) => treeGeometry(40 + i * 3, i)); this.folGeo = [...tg, bg[0]]; this.bushes = bush.map((l, i) => mk(bg[i], l, 1.1)); this.neighbours = tree.map((l, i) => mk(tg[i], l, 0.75));
    }

    /* ---------- joncs, massettes et nénuphars ---------- */
    _pondPlants() {
      const r = new GG.RNG(909), A = [], B = [], m = new Mesher({ position: 3 }), at = (a, q) => { const R = 5 / terrain.pondDist(POND.x + Math.cos(a) * 5, POND.z + Math.sin(a) * 5) * q; return [POND.x + Math.cos(a) * R, POND.z + Math.sin(a) * R]; };
      const T9 = [0, 0.25, 0.5, 0.735, 0.745, 0.85, 0.955, 0.965, 1]; T9.forEach((t, i) => { m.v({ position: [-1, t, 0] }); m.v({ position: [1, t, 0] }); if (i) { const k = i * 2; m.t(k - 2, k - 1, k); m.t(k, k - 1, k + 1); } });
      for (const [a0, n, sp] of [[3.95, 190, 0.15], [4.35, 120, 0.09], [2.75, 170, 0.12], [5.75, 150, 0.11], [0.35, 80, 0.06], [3.2, 60, 0.05]]) for (let i = 0; i < n; i++) { const [x, z] = at(a0 + r.gauss() * sp, 0.95 + r.gauss() * 0.04), cat = r.chance(0.09), a = r.range(0, TAU), k = r.range(0.04, 0.24) * (cat ? 0.4 : 1); A.push(x, z, (cat ? r.range(1.05, 1.5) : r.range(0.55, 1.2)), r.next()); B.push(Math.cos(a) * k, Math.sin(a) * k, cat ? 1 : 0, cat ? 0.0095 : r.range(0.0022, 0.0046)); }
      const mat = this.mat({ vertex: REED_V, fragment: REED_F, side: T.DoubleSide }); this.reeds = this.add(instanced(m.geo(), { iA: [4, A], iB: [4, B] }), mat); this.gfx.addCaster(this.reeds, this.gfx.depthMaterial(mat), 3);
      const p = new Mesher({ position: 3 }), C = [], D = [], n = 20; p.v({ position: [0, 0, 0] }); for (let i = 0; i <= n; i++) { const a = 0.17 + i / n * (TAU - 0.34); p.v({ position: [Math.cos(a), Math.sin(a), 0] }); if (i) p.t(0, i, i + 1); }
      const got = []; for (const [a0, q0, k, sp] of [[4.0, 0.72, 17, 1.25], [2.7, 0.66, 13, 1.0], [5.6, 0.74, 9, 0.8]]) for (let i = 0; i < k; i++) { const [cx, cz] = at(a0, q0), x = cx + r.gauss() * sp, z = cz + r.gauss() * sp * 0.8, R = r.range(0.07, 0.17); if (terrain.pondDist(x, z) > 0.88 || got.some(g => Math.hypot(g[0] - x, g[1] - z) < (g[2] + R) * 0.92)) continue; got.push([x, z, R]); C.push(x, z, R, r.range(0, TAU)); D.push(r.next(), 0, 0, 0); }
      const pm = this.mat({ vertex: PAD_V, fragment: PAD_F, side: T.DoubleSide }); this.pads = this.add(instanced(p.geo(), { iA: [4, C], iB: [4, D] }), pm);
    }

    /* ---------- à chaque image ---------- */
    update(dt) {
      const g = this.gfx, w = this.game.world; this.tick++; this._season(dt);
      this.u.uGQ.value.y = 2 * Math.tan(g.camera.fov * Math.PI / 360) / Math.max(1, g.height);
      if ((this.fieldT -= dt) <= 0) { this.fieldT = (w.speed || 1) >= 16 ? 0.5 : 2; this._sample(); this.dirty = this.dirty || this.litter; }
      if (this.tick % 4 === 0) { const A = this.fNow, B = this.fGoal, k = Math.min(1, dt * 4 * ((w.speed || 1) >= 16 ? 4 : 1.2)); let ch = 0; for (let i = 0; i < A.length; i++) { const d = (B[i] - A[i]) * k; if (d > 0.001 || d < -0.001) { A[i] += d; ch = 1; } } if (ch) this._uploadFields(); }
      this._cull(); this._reflect();
    }
  }
  GG.TerrainGfx = TerrainGfx;
})(globalThis.GG);
