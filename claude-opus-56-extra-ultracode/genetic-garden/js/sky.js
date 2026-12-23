/* Genetic Garden — ciel et lumière : horloge du jour, astres, atmosphère, nuages, et toute la lumière du pré.
   1. L'atmosphère (Rayleigh, Mie, ozone, diffusion multiple) est calculée une fois au chargement dans deux petites textures 3D,
      lues à la fois par le dôme et par ce fichier : le ciel, la brume et la lumière ambiante sortent donc de la même source.
   2. Les nuages sont de vrais volumes, mais calculés par petites bandes dans une carte du ciel rafraîchie en continu ;
      le dôme n'a plus qu'à la lire, en compensant la dérive du vent.
   3. Chaque image, _light() traduit heure + saison + météo en uniforms partagés. */
'use strict';
(function (GG) {
  const T = THREE, { clamp, clamp01, lerp, smooth, TAU } = GG, RAD = Math.PI / 180;

  /* =====================================================================
     Atmosphère (kilomètres)
     ===================================================================== */
  const RG = 6360, RT = 6460, BR = [5.802e-3, 13.558e-3, 33.1e-3], BM = 3.996e-3, BMX = 4.44e-3, BO = [0.65e-3, 1.881e-3, 0.085e-3];
  const NA = 16, NV = 40, NS = 40, E0 = -17, E1 = 62;                    // azimut, hauteur du regard, hauteur du soleil
  const A0 = Math.asinh(E0 / 5), A1 = Math.asinh(E1 / 5), sunCoord = e => clamp01((Math.asinh(e / 5) - A0) / (A1 - A0));
  const EL0 = 3.2;                                                       // la table part un peu au-dessus de l'horizon, dont la physique est trop rousse
  const GM = 0.77;                                                       // asymétrie de Mie, reprise dans le shader
  const phaseR = mu => 0.0596831 * (1 + mu * mu), phaseM = mu => 0.1193662 * (1 - GM * GM) * (1 + mu * mu) / ((2 + GM * GM) * Math.pow(1 + GM * GM - 2 * GM * mu, 1.5));
  // luminance moyenne voulue du ciel selon la hauteur du soleil : la physique donne les teintes, l'œil règle les intensités
  const LUM = [[-17, 0.0004], [-13, 0.0035], [-10, 0.0125], [-7, 0.036], [-5, 0.066], [-3, 0.108], [-1, 0.16], [1, 0.2], [4, 0.25], [9, 0.3], [20, 0.35], [62, 0.37]];
  // teinte moyenne de la voûte : l'œil s'adapte, sinon le couchant serait uniformément rouge. La nuit tire vers le bleu.
  const HUE = [[-17, [0.5, 1, 2.6]], [-11, [0.55, 1, 2.5]], [-8, [0.62, 1, 2.35]], [-6, [0.80, 0.97, 2.0]], [-4, [1.0, 0.94, 1.66]], [-2, [1.12, 0.92, 1.42]], [0, [1.14, 0.93, 1.28]], [2, [1.08, 0.95, 1.2]], [5, [0.95, 0.98, 1.25]], [10, [0.8, 1, 1.42]], [25, [0.57, 1.0, 1.86]], [62, [0.48, 1.0, 2.06]]];
  const curve = (t, x) => { let i = 0; while (i < t.length - 2 && x > t[i + 1][0]) i++; const a = t[i], b = t[i + 1]; return lerp(a[1], b[1], clamp01((x - a[0]) / (b[0] - a[0]))); };
  const PALE = [0.92, 1.0, 1.36];
  const lum = c => c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722;

  class Atmosphere {
    constructor() {
      this._transmittance(); this._multiple(); this._sky();
    }
    _transmittance() {
      const nh = this.nh = 32, nm = this.nm = 64, t = this.tr = new Float32Array(nh * nm * 3);
      for (let i = 0; i < nh; i++) for (let j = 0; j < nm; j++) {
        const h = 100 * (i / (nh - 1)) ** 2 + 0.001, r = RG + h, mh = -Math.sqrt(1 - (RG / r) ** 2), k = j / (nm - 1), mu = lerp(mh, 1, k * k) + 1e-5;
        const L = -r * mu + Math.sqrt(r * r * (mu * mu - 1) + RT * RT); let a = 0, b = 0, c = 0;
        for (let s = 0; s < 48; s++) { const u0 = (s / 48) ** 1.6 * L, u1 = ((s + 1) / 48) ** 1.6 * L, u = (u0 + u1) / 2, q = Math.sqrt(r * r + u * u + 2 * r * u * mu) - RG, d = u1 - u0; a += Math.exp(-q / 8) * d; b += Math.exp(-q / 1.2) * d; c += Math.max(0, 1 - Math.abs(q - 25) / 15) * d; }
        for (let c3 = 0; c3 < 3; c3++) t[(i * nm + j) * 3 + c3] = Math.exp(-(BR[c3] * a + BMX * b + BO[c3] * c));
      }
    }
    // lumière du soleil parvenant à l'altitude h sous l'angle mu ; s'éteint en douceur derrière la Terre
    sunAt(h, mu, o) {
      h = clamp(h, 0.001, 100); const r = RG + h, mh = -Math.sqrt(1 - (RG / r) ** 2), vis = smooth(-0.011, 0.007, mu - mh); if (vis <= 0) { o[0] = o[1] = o[2] = 0; return o; }
      const nm = this.nm, x = Math.sqrt(h / 100) * (this.nh - 1), y = Math.sqrt(clamp01((mu - mh) / (1 - mh))) * (nm - 1), i = Math.min(this.nh - 2, x | 0), j = Math.min(nm - 2, y | 0), fx = x - i, fy = y - j, t = this.tr;
      for (let c = 0; c < 3; c++) { const a = (i * nm + j) * 3 + c, b = a + nm * 3; o[c] = vis * lerp(lerp(t[a], t[a + 3], fy), lerp(t[b], t[b + 3], fy), fx); }
      return o;
    }
    // diffusion multiple, supposée isotrope (approximation de Hillaire)
    _multiple() {
      const nh = this.mh = 10, nm = this.mm = 28, out = this.ms = new Float32Array(nh * nm * 3), S = [0, 0, 0], NT = 5, NP = 5, NK = 14;
      for (let i = 0; i < nh; i++) for (let j = 0; j < nm; j++) {
        const h = 60 * (i / (nh - 1)) ** 2 + 0.05, r = RG + h, ms = -0.35 + 1.35 * j / (nm - 1), sx = Math.sqrt(1 - ms * ms), L = [0, 0, 0], F = [0, 0, 0];
        for (let a = 0; a < NT; a++) for (let b = 0; b < NP; b++) {
          const mu = -1 + 2 * (a + 0.5) / NT, az = Math.PI * (b + 0.5) / NP, dx = Math.sqrt(1 - mu * mu) * Math.cos(az), dc = r * r * (mu * mu - 1), hit = mu < 0 && dc + RG * RG > 0;
          const len = hit ? -r * mu - Math.sqrt(dc + RG * RG) : -r * mu + Math.sqrt(dc + RT * RT), tv = [1, 1, 1]; let px = 0, py = r;
          for (let s = 0; s < NK; s++) {
            const u0 = (s / NK) ** 1.8 * len, u1 = ((s + 1) / NK) ** 1.8 * len, u = (u0 + u1) / 2, d = u1 - u0; px = dx * u; const pz2 = (1 - mu * mu) * u * u - px * px; py = r + mu * u;
            const q = Math.sqrt(px * px + py * py + pz2), y = q - RG, dr = Math.exp(-y / 8), dm = Math.exp(-y / 1.2), oz = Math.max(0, 1 - Math.abs(y - 25) / 15); this.sunAt(y, (py * ms + px * sx) / q, S);
            for (let c = 0; c < 3; c++) { const sc = BR[c] * dr + BM * dm, ex = BR[c] * dr + BMX * dm + BO[c] * oz, st = Math.exp(-ex * d), w = tv[c] * (1 - st) / ex * sc; L[c] += w * S[c] * 0.0795775; F[c] += w; tv[c] *= st; }
          }
          if (hit) { this.sunAt(0.01, ms, S); for (let c = 0; c < 3; c++) L[c] += tv[c] * S[c] * Math.max(0, ms) * 0.25 / Math.PI; }
        }
        const n = NT * NP; for (let c = 0; c < 3; c++) out[(i * nm + j) * 3 + c] = L[c] / n / (1 - F[c] / n);
      }
    }
    _msAt(h, mu, o) {
      const nm = this.mm, x = Math.sqrt(clamp01(h / 60)) * (this.mh - 1), y = clamp01((mu + 0.35) / 1.35) * (nm - 1), i = Math.min(this.mh - 2, x | 0), j = Math.min(nm - 2, y | 0), fx = x - i, fy = y - j, t = this.ms;
      for (let c = 0; c < 3; c++) { const a = (i * nm + j) * 3 + c, b = a + nm * 3; o[c] = lerp(lerp(t[a], t[a + 3], fy), lerp(t[b], t[b + 3], fy), fx); } return o;
    }
    // table (azimut, regard, soleil) : part de Rayleigh (+ diffusion multiple) et part de Mie, sans leur fonction de phase
    _sky() {
      const n = NA * NV * NS, R = this.R = new Float32Array(n * 4), M = this.M = new Float32Array(n * 4), S = [0, 0, 0], P = [0, 0, 0], K = 26, H = 0.35, r0 = RG + H;
      for (let s = 0; s < NS; s++) {
        const e = 5 * Math.sinh(lerp(A0, A1, s / (NS - 1))) * RAD, sy = Math.sin(e), sx = Math.cos(e); let sum = 0, sw = 0; const mean = [0, 0, 0];
        for (let v = 0; v < NV; v++) {
          const el = (EL0 + (90 - EL0) * (v / (NV - 1)) ** 2) * RAD, dy = Math.sin(el), dh = Math.cos(el), L = -r0 * dy + Math.sqrt(r0 * r0 * (dy * dy - 1) + RT * RT);
          for (let a = 0; a < NA; a++) {
            const ca = 1 - 2 * a / (NA - 1), dx = dh * ca, o = ((s * NV + v) * NA + a) * 4; let t0 = 1, t1 = 1, t2 = 1;
            for (let k = 0; k < K; k++) {
              const u0 = (k / K) ** 2 * L, u1 = ((k + 1) / K) ** 2 * L, u = (u0 + u1) / 2, d = u1 - u0, px = dx * u, py = r0 + dy * u, q = Math.sqrt(r0 * r0 + u * u + 2 * r0 * u * dy), y = q - RG;
              const dr = Math.exp(-y / 8), dm = Math.exp(-y / 1.2), oz = Math.max(0, 1 - Math.abs(y - 25) / 15), mu = (py * sy + px * sx) / q; this.sunAt(y, mu, S); this._msAt(y, mu, P);
              for (let c = 0; c < 3; c++) {
                const ex = BR[c] * dr + BMX * dm + BO[c] * oz, st = Math.exp(-ex * d), tv = c === 0 ? t0 : c === 1 ? t1 : t2, w = tv * (1 - st) / ex;
                R[o + c] += w * (S[c] * BR[c] * dr + P[c] * (BR[c] * dr + BM * dm) * 12.6); M[o + c] += w * S[c] * BM * dm;
                if (c === 0) t0 *= st; else if (c === 1) t1 *= st; else t2 *= st;
              }
            }
            const mu = dy * sy + dh * ca * sx, pr = phaseR(mu), pm = phaseM(mu), w = dh * (v + 0.5); sum += w * (lum([R[o], R[o + 1], R[o + 2]]) * pr + lum([M[o], M[o + 1], M[o + 2]]) * pm); sw += w; for (let c = 0; c < 3; c++) mean[c] += w * (R[o + c] * pr + M[o + c] * pm);
          }
        }
        const g = curve(LUM, e / RAD) * sw / Math.max(sum, 1e-12), wb = [0, 1, 2].map(c => curve(HUE.map(x => [x[0], x[1][c]]), e / RAD) / Math.max(mean[c] / sum, 1e-6)), wl = 1 / (wb[0] * mean[0] / sum * 0.2126 + wb[1] * mean[1] / sum * 0.7152 + wb[2] * mean[2] / sum * 0.0722);
        for (let i = s * NV * NA * 4, end = (s + 1) * NV * NA * 4; i < end; i += 4) {
          const v = Math.floor(i / 4 / NA) % NV, el = EL0 + (90 - EL0) * (v / (NV - 1)) ** 2, white = 0.42 * Math.exp(-el / 9) * smooth(2, 25, e / RAD), sat = 1.22 - 0.16 * smooth(-1, 12, e / RAD);      // de jour, l'horizon blanchit
          for (const t of [R, M]) { for (let c = 0; c < 3; c++) t[i + c] *= wb[c] * wl; const l = lum([t[i], t[i + 1], t[i + 2]]); for (let c = 0; c < 3; c++) t[i + c] = Math.max(0, lerp(lerp(l, t[i + c], sat), l * PALE[c], white)) * g; t[i + 3] = 1; }
        }
      }
      const tex = f => { const d = new Uint16Array(f.length); for (let i = 0; i < f.length; i++) d[i] = T.DataUtils.toHalfFloat(Math.min(f[i], 6e4)); const t = new T.Data3DTexture(d, NA, NV, NS); t.format = T.RGBAFormat; t.type = T.HalfFloatType; t.minFilter = t.magFilter = T.LinearFilter; t.unpackAlignment = 1; t.needsUpdate = true; return t; };
      this.texR = tex(R); this.texM = tex(M);
    }
    // même lecture que le shader ; e, el en degrés, ca = cosinus de l'azimut relatif au soleil
    at(e, el, ca, o) {
      const z = sunCoord(e) * (NS - 1), y = Math.sqrt(clamp01((el - EL0) / (90 - EL0))) * (NV - 1), x = (0.5 - 0.5 * ca) * (NA - 1), k = Math.min(NS - 2, z | 0), j = Math.min(NV - 2, y | 0), i = Math.min(NA - 2, x | 0), fz = z - k, fy = y - j, fx = x - i;
      const mu = Math.sin(el * RAD) * Math.sin(e * RAD) + Math.cos(el * RAD) * Math.cos(e * RAD) * ca, pr = phaseR(mu), pm = phaseM(mu); o[0] = o[1] = o[2] = 0;
      for (let q = 0; q < 8; q++) { const w = (q & 1 ? fx : 1 - fx) * (q & 2 ? fy : 1 - fy) * (q & 4 ? fz : 1 - fz), p = (((k + (q >> 2)) * NV + j + ((q >> 1) & 1)) * NA + i + (q & 1)) * 4; for (let c = 0; c < 3; c++) o[c] += w * (this.R[p + c] * pr + this.M[p + c] * pm); }
      return o;
    }
  }

  /* =====================================================================
     GLSL
     ===================================================================== */
  const FS = 'void main(){ gl_Position=vec4(position.xy,0.0,1.0); }';
  // bruit 3D périodique : r masse des nuages (Perlin-Worley), g et b bourgeonnements, a Perlin doux
  const NOISE3 = /* glsl */`
uniform float uZ;
uvec3 pcg(uvec3 v){ v=v*1664525u+1013904223u; v.x+=v.y*v.z; v.y+=v.z*v.x; v.z+=v.x*v.y; v^=v>>16u; v.x+=v.y*v.z; v.y+=v.z*v.x; v.z+=v.x*v.y; return v; }
vec3 h3(vec3 c, float per, uint s){ return vec3(pcg(uvec3(mod(c,per))+s*uvec3(131u,277u,911u)))/4294967295.0; }
float perlin(vec3 p, float per){ p*=per; vec3 i=floor(p), f=p-i, u=f*f*f*(f*(f*6.0-15.0)+10.0); float r=0.0;
  for(int k=0;k<8;k++){ vec3 o=vec3(k&1,(k>>1)&1,(k>>2)&1); vec3 g=normalize(h3(i+o,per,7u)*2.0-1.0+1e-4); vec3 w=mix(1.0-u,u,o); r+=w.x*w.y*w.z*dot(g,f-o); } return r; }
float worley(vec3 p, float per){ p*=per; vec3 i=floor(p), f=p-i; float m=9.0; for(int x=-1;x<=1;x++)for(int y=-1;y<=1;y++)for(int z=-1;z<=1;z++){ vec3 o=vec3(x,y,z), d=o+h3(i+o,per,3u)-f; m=min(m,dot(d,d)); } return 1.0-min(sqrt(m),1.0); }
void main(){ vec3 p=vec3(gl_FragCoord.xy/128.0,uZ);
  float a=0.0, k=1.0, s=0.0; for(int i=0;i<5;i++){ a+=k*perlin(p,4.0*exp2(float(i))); s+=k; k*=0.52; } a=clamp(a/s*1.75+0.5,0.0,1.0);
  float w4=worley(p,4.0), w8=worley(p,8.0), w16=worley(p,16.0), w32=worley(p,32.0);
  float wb=w4*0.6+w8*0.28+w16*0.12, g=w8*0.6+w16*0.28+w32*0.12, b=w16*0.62+w32*0.38;
  float r=clamp((a-(1.0-wb)*0.72)/(1.0-(1.0-wb)*0.72)*1.15+0.12,0.0,1.0);
  gl_FragColor=vec4(r,g,b,a); }`;

  // coque nuageuse : hauteur moyenne et rayon de courbure (plus serré que la Terre, pour que les nuages plongent vers l'horizon)
  const SHELL = /* glsl */`
const float HC=1500.0, RC=650000.0;
vec2 ggMapUV(vec2 p){ float r=max(length(p),1.0), e=atan(HC/r-r/(2.0*RC)); return 0.5+p/r*(1.0-e*0.6366198)*0.496; }
`;
  /* carte des nuages, vue du pré : r soleil diffusé, g lumière du ciel diffusée, b voiles de cirrus, a transparence */
  const CLOUDS = /* glsl */`
uniform sampler3D uN3; uniform sampler2D uNoise; uniform float uSize, uCov, uDeck, uEvo, uCi, uQ; uniform vec2 uOff, uOffHi; uniform vec3 uL;
${SHELL}
const float H0=1050.0;
float gH;                                                    // épaisseur de la couche
float field(vec2 p){ float w=textureLod(uNoise,p/26000.0+0.13,0.0).r*0.6+textureLod(uNoise,p.yx/9700.0+0.4,0.0).r*0.4; return clamp(uCov+(w-0.5)*mix(0.95,0.35,uDeck),0.0,1.0); }
float shape(vec3 p, float c, float h, out vec4 n){
  n=textureLod(uN3,vec3(p.x,p.y*1.25+uEvo,p.z)/4300.0,0.0);
  float top=mix(0.42+0.58*c,1.0,uDeck), prof=smoothstep(0.0,0.09,h)*(1.0-smoothstep(top*0.38,top,h)); prof=mix(prof,smoothstep(0.0,0.2,h)*(1.0-smoothstep(0.6,1.0,h)),uDeck);
  float t=1.0-c*mix(0.86,1.08,uDeck); return clamp((n.r*mix(1.0,prof,0.86)*(0.35+0.65*step(0.001,prof))-t)/max(1.0-t,0.06),0.0,1.0)*smoothstep(0.0,0.05,prof);
}
// bords rongés par les petits bourgeons : ronds en haut, effilochés dessous
float erode(float ds, vec3 p, float h, float fine){ if(fine<=0.0) return ds; vec4 n=textureLod(uN3,vec3(p.x,p.y-uEvo*1.7,p.z)/1250.0,0.0); float f=n.g*0.55+n.b*0.45; if(fine>0.9) f=mix(f,textureLod(uN3,p.zxy/390.0,0.0).g,0.30); f=mix(1.0-f,f,clamp(h*6.0,0.0,1.0)); float k=clamp(1.25*(1.0-f)-0.16,0.0,0.9)*fine*mix(1.0,0.4,uDeck); return clamp((ds-k)/(1.0-k),0.0,1.0); }
float ggIGN(vec2 p){ return fract(52.9829189*fract(dot(p,vec2(0.06711056,0.00583715)))); }
float hg(float m, float g){ return (1.0-g*g)/pow(1.0+g*g-2.0*g*m,1.5); }
void main(){
  vec2 q=(gl_FragCoord.xy/uSize-0.5)/0.496; float rho=length(q); if(rho>1.012){ gl_FragColor=vec4(0.0,0.0,0.0,1.0); return; }
  float e=max((1.0-rho)*1.5707963,0.004), se=sin(e), ce=cos(e); vec3 d=vec3(q.x/max(rho,1e-5)*ce,se,q.y/max(rho,1e-5)*ce);
  gH=mix(950.0,1250.0,uCov); float a=ce*ce/(2.0*RC);
  float t0=2.0*H0/(se+sqrt(se*se+4.0*a*H0)), t1=2.0*(H0+gH)/(se+sqrt(se*se+4.0*a*(H0+gH)));
  // grands pas dans le vide, pas fins dès qu'on touche un nuage
  float N=mix(54.0,24.0,smoothstep(0.03,0.75,se))*uQ, big=(t1-t0)/N, sm=max(big*0.3,14.0), m=dot(d,uL), jit=ggIGN(gl_FragCoord.xy), t=t0+jit*big; int hole=9;
  float Tr=1.0, S=0.0, A=0.0, sig=mix(0.042,0.016,uDeck);
  float p0=mix(hg(m,0.72),hg(m,-0.15),0.45), p1=mix(hg(m,0.45),hg(m,-0.1),0.5), p2=mix(hg(m,0.2),1.0,0.5);
  float fine=1.0-smoothstep(9000.0,34000.0,t0);
  if(uCov>0.004) for(int i=0;i<150;i++){
    if(t>t1) break;
    vec3 p=d*t; float alt=p.y+ce*ce*t*t/(2.0*RC), h=(alt-H0)/gH, dt=hole<5?sm:big; p.y=alt; p.xz+=uOff;
    float c=field(p.xz), ds=0.0; vec4 n; if(c>0.03) ds=shape(p,c,h,n);
    if(ds<=0.0){ hole++; t+=dt; continue; }
    if(hole>=5){ hole=0; t=max(t-big*(0.75-0.25*jit),t0+0.1); continue; }          // on revient un peu en arrière, à pas fins
    hole=0; ds=erode(ds,p,h,fine); if(ds<=0.0){ t+=dt; continue; }
    // épaisseur vers la source, puis vers le haut du nuage
    float ts=0.0, tu=0.0, prev=0.0; vec4 z;
    for(int j=1;j<=5;j++){ float s=22.0*float(j*j)+18.0*float(j); vec3 r=p+uL*(prev+s)*0.5; float h2=(r.y-H0)/gH, q2=shape(r,c,h2,z); if(j<3&&q2>0.0) q2=erode(q2,r,h2,fine); ts+=q2*(s-prev); prev=s; }
    { vec3 r=p+vec3(0.0,110.0,0.0); tu+=shape(r,c,(r.y-H0)/gH,z)*200.0; r.y+=240.0; tu+=shape(r,c,(r.y-H0)/gH,z)*320.0; }
    ts*=sig; tu*=sig;
    float s=exp(-ts)*p0+0.55*exp(-ts*0.36)*p1+0.3*exp(-ts*0.12)*p2;
    float am=(0.42+0.58*clamp(h*1.25,0.0,1.0))*(0.30+0.70*exp(-tu*0.30)), w=1.0-exp(-ds*sig*dt);
    S+=Tr*w*s; A+=Tr*w*am; Tr*=1.0-w; if(Tr<0.012){ Tr=0.0; break; }
    t+=dt;
  }
  // cirrus : longues fibres peignées par le vent d'altitude
  float th=2.0*8200.0/(se+sqrt(se*se+4.0*a*8200.0)); vec2 c=(d.xz*th+uOffHi)/1000.0; c=mat2(0.829,0.559,-0.559,0.829)*c;
  vec2 wp=vec2(textureLod(uN3,vec3(c*0.021,0.3),0.0).a,textureLod(uN3,vec3(c*0.021,0.7),0.0).a)-0.5; vec2 f=c+wp*vec2(3.0,2.1);
  float body=textureLod(uN3,vec3(f*vec2(0.017,0.036),0.11),0.0).a, fib=textureLod(uN3,vec3(f*vec2(0.034,0.31)+wp*0.3,0.5),0.0).a, fi2=textureLod(uN3,vec3(f*vec2(0.09,0.83),0.8),0.0).a, tuf=textureLod(uN3,vec3(f*vec2(0.12,0.2),0.2),0.0).g;
  float ci=smoothstep(0.66-0.5*uCi,1.02-0.3*uCi,body*0.72+0.34*fib)*(0.30+0.42*fib+0.34*fi2+0.42*tuf)*0.86; ci=ci*uCi+smoothstep(0.55,1.0,uCi)*0.26*(0.6+0.8*body);
  gl_FragColor=vec4(S,A,clamp(ci,0.0,1.0),Tr);
}`;

  const DOME_VS = 'varying vec3 vD; void main(){ vD=position; gl_Position=projectionMatrix*viewMatrix*vec4(position+cameraPosition,1.0); gl_Position.z=gl_Position.w; }';
  const DOME_FS = /* glsl */`
varying vec3 vD;
uniform sampler3D uSkR, uSkM, uN3; uniform sampler2D uMapA, uMapB;
uniform vec3 uSunT, uTint, uSunDisc, uGlow, uOver, uNZen, uNHor, uMoon, uMoonX, uMoonY, uMoonL, uClSun, uClAmb, uCiSun, uMetA, uMetB;
uniform vec4 uK;                  // x coordonnée du soleil dans la table, y part de ciel couvert, z épaisseur de la brume d'horizon (rad), w nuit étoilée
uniform vec4 uK2;                 // x taille d'un pixel (rad), y arc-en-ciel, z météore, w luminosité de la lune
uniform vec4 uK3;                 // x rotation du ciel (rad), y mélange des cartes, z visibilité à travers la brume, w halo de cirrus
uniform vec4 uMapOff;             // dérive depuis chaque carte
${SHELL}
float hash21(vec2 p){ p=fract(p*vec2(0.1031,0.1030)); p+=dot(p,p.yx+33.33); return fract((p.x+p.y)*p.x); }
vec3 hash23(vec2 p){ vec3 q=fract(p.xyx*vec3(0.1031,0.1030,0.0973)); q+=dot(q,q.yxz+33.33); return fract((q.xxy+q.yzz)*q.zyx); }
// étoiles tirées dans une grille posée sur les six faces d'un cube : ni pôle ni couture
vec3 starLayer(vec2 uv, float face, float n, float lo, float dens){
  vec2 g=uv*n, c=floor(g); vec3 h=hash23(c+face*137.0+n), k=hash23(c*1.7+face*53.0+n+9.0); if(k.x>dens) return vec3(0.0);
  vec2 q=(g-c-(0.09+0.82*h.xy))*(1.5707963/n); float mag=lo*(0.35+1.3*k.z)+(1.0-lo)*pow(h.z,7.0), r=uK2.x*(0.80+0.65*mag);
  float i=exp(-dot(q,q)/(r*r))*mag*(0.72+0.28*sin(uTime*(1.3+3.6*k.y)+k.z*40.0));
  return i*mix(vec3(1.0,0.80,0.62),vec3(0.70,0.83,1.0),smoothstep(0.0,0.5,k.z));
}
vec3 nightSky(vec3 d){
  float c=cos(uK3.x), s=sin(uK3.x); vec3 ax=vec3(0.0,0.6947,-0.7193), v=d*c+cross(ax,d)*s+ax*dot(ax,d)*(1.0-c), a=abs(v); vec2 uv; float f;
  if(a.x>a.y&&a.x>a.z){ uv=v.yz/a.x; f=v.x>0.0?0.0:1.0; } else if(a.y>a.z){ uv=v.xz/a.y; f=v.y>0.0?2.0:3.0; } else { uv=v.xy/a.z; f=v.z>0.0?4.0:5.0; }
  uv=atan(uv)*0.63661977+0.5;
  // voie lactée : bande galactique, nuées d'étoiles et sillon de poussière
  vec3 gn=vec3(0.52,0.36,0.774); float la=dot(v,gn), n1=textureLod(uN3,v*0.42+0.2,0.0).a, n2=textureLod(uN3,v*1.35+0.5,0.0).a, core=0.55+0.45*dot(v,normalize(vec3(0.83,-0.2,-0.46)));
  float wd=0.16+0.10*core, band=exp(-la*la/(wd*wd)), dust=smoothstep(0.38,0.72,n1*0.55+n2*0.6-abs(la+0.05*(n1-0.5))*2.6);
  float mw=band*(0.35+1.1*n1*n2+0.35*core)*(1.0-0.72*dust*core);
  vec3 col=starLayer(uv,f,15.0,0.22,0.26)*1.6+starLayer(uv,f,37.0,0.14,0.30)*0.60+starLayer(uv,f,110.0,0.30,0.16+0.62*band)*(0.055+0.085*mw);
  return col*1.15+mw*mix(vec3(0.034,0.044,0.075),vec3(0.066,0.060,0.071),core*band*0.8);
}
vec3 bow(float a, float c, float w){ vec3 x=(vec3(a)-c-vec3(0.85,0.0,-0.85)*w)/(w*0.62); return exp(-x*x); }
void main(){
  vec3 d=normalize(vD); float el=asin(clamp(d.y,-1.0,1.0)), ep=max(el,0.0), mu=dot(d,uSunT); vec2 dh=normalize(d.xz+vec2(1e-6,0.0));
  float hz=exp(-pow(ep/uK.z,1.5)), sl=pow(max(dot(d,uSunDir),0.0),8.0); vec3 fog=mix(uFogCol,uFogSun,sl);
  if(d.y<-0.02){ gl_FragColor=vec4(fog,1.0); return; }
  // atmosphère
  vec3 q=vec3(0.5-0.5*dot(dh,normalize(uSunT.xz)),sqrt(max(ep-${(EL0 * RAD).toFixed(5)},0.0)*${(1 / ((90 - EL0) * RAD)).toFixed(5)}),uK.x); q=(q*vec3(${NA - 1}.0,${NV - 1}.0,${NS - 1}.0)+0.5)/vec3(${NA}.0,${NV}.0,${NS}.0);
  float g2=${(GM * GM).toFixed(5)}, pm=0.1193662*(1.0-g2)*(1.0+mu*mu)/((2.0+g2)*pow(1.0+g2-${(2 * GM).toFixed(4)}*mu,1.5));
  vec3 sky=(texture(uSkR,q).rgb*0.0596831*(1.0+mu*mu)+texture(uSkM,q).rgb*pm)*uTint;
  sky=mix(sky,uOver*(0.86+0.28*smoothstep(0.0,1.2,ep)),uK.y);
  sky+=mix(uNHor,uNZen,smoothstep(0.0,1.0,ep*1.05));
  // vision ADN : bleu-vert abyssal
  sky=mix(sky,mix(vec3(0.0065,0.030,0.036),vec3(0.0012,0.0068,0.0135),smoothstep(0.0,0.95,ep)),uGene);
  float clear=uK3.z*(1.0-hz*0.85), starK=max(uK.w*(1.0-uK.y),uGene*0.85)*clear;
  // lune
  float mm=dot(d,uMoon), lit=0.0; vec3 moon=vec3(0.0);
  if(uK2.w>0.0){
    float ma=acos(clamp(mm,-1.0,1.0)), R=0.0205; moon=vec3(0.62,0.76,1.0)*(0.055*exp(-ma*9.0)+0.16*exp(-ma*34.0))*uK2.w;
    if(ma<R*1.2){ vec2 m=vec2(dot(d,uMoonX),dot(d,uMoonY))/R; float r2=dot(m,m); lit=smoothstep(R+uK2.x,R-uK2.x,ma);
      vec3 n=vec3(m,sqrt(max(1.0-r2,0.0))); vec2 t=m*0.115+vec2(0.31,0.62); vec4 a=textureLod(uNoise,t,1.0), b=textureLod(uNoise,t+vec2(0.0035,0.0),1.0), c=textureLod(uNoise,t+vec2(0.0,0.0035),1.0);
      vec3 nn=normalize(n+vec3((a.b-b.b)*1.3+(a.g-b.g)*1.5,(a.b-c.b)*1.3+(a.g-c.g)*1.5,0.0)); float mar=smoothstep(0.42,0.66,a.r*0.7+a.g*0.35);
      float l=smoothstep(-0.05,0.55,dot(nn,uMoonL))*(0.72+0.28*n.z); moon=moon*(1.0-lit*0.6*l)+lit*mix(vec3(1.0,0.96,0.88),vec3(0.44,0.49,0.58),mar*0.85)*(l*0.46+0.010)*min(uK2.w*1.3,1.0); }
  }
  vec3 col=sky; if(starK>0.002) col+=nightSky(d)*starK*(1.0-lit)*(1.0-0.55*exp(-(1.0-mm)*9.0)*uK2.w);
  col+=moon*uK3.z;
  // étoile filante
  if(uK2.z>0.0){ vec3 ab=uMetA-uMetB; float t=clamp(dot(d-uMetB,ab)/dot(ab,ab),0.0,1.0), w=uK2.x*(0.7+0.9*t); vec3 x=d-uMetB-ab*t; col+=vec3(0.85,0.95,1.0)*exp(-dot(x,x)/(w*w))*t*t*(1.6+3.0*smoothstep(0.93,1.0,t))*uK2.z*clear; }
  // couronne et disque du soleil
  float sa=acos(clamp(mu,-1.0,1.0)), ds=smoothstep(0.0112,0.0098,sa);
  vec3 sun=uGlow*(0.30*exp(-sa*7.5)+0.75*exp(-sa*26.0)+2.2*exp(-sa*95.0)); vec3 disc=uSunDisc*ds*(0.62+0.38*sqrt(max(1.0-sa*sa/0.000122,0.0)));
  // cirrus puis cumulus
  float te=d.y/max(sqrt(1.0-d.y*d.y),1e-4), rr=RC*(-te+sqrt(te*te+2.0*HC/RC)); vec2 p=dh*rr;
  vec4 c=mix(textureLod(uMapA,ggMapUV(p-uMapOff.xy),0.0),textureLod(uMapB,ggMapUV(p-uMapOff.zw),0.0),uK3.y); vec2 u0=ggMapUV(p); float ci=mix(textureLod(uMapA,u0,0.0).b,textureLod(uMapB,u0,0.0).b,uK3.y);
  float far=exp(-pow(ep/(0.085+0.55*uK.z),1.35)), gk=1.0-0.86*uGene; ci*=(1.0-far)*gk;
  col=mix(col,uCiSun*(0.62+0.5*pow(max(mu,0.0),3.0)+1.7*pow(max(mu,0.0),24.0))+uClAmb*0.8,ci*0.72); sun*=1.0-0.25*ci; disc*=1.0-0.85*smoothstep(0.0,0.9,ci);
  if(uK3.w>0.0){ float h=(sa-0.384)/0.022; col+=uGlow*uK3.w*vec3(1.0,0.93,0.86)*(h<0.0?exp(-h*h*9.0):exp(-h*0.8))*0.055*(0.4+ci); }
  float al=(1.0-c.a)*(1.0-far)*gk; vec3 cl=(c.r*uClSun+c.g*uClAmb)*(1.0-far)*gk;
  // liseré : au ras des bords minces, face au soleil, la lumière perce
  float rim=c.a*(1.0-c.a)*4.0; cl+=uClSun*rim*(0.55*pow(max(mu,0.0),18.0)+1.6*pow(max(mu,0.0),160.0))*(1.0-far)*gk;
  col=col*(1.0-al)+cl; float seen=1.0-al; disc*=seen*seen*seen; sun*=0.25+0.75*seen;
  col=mix(col,mix(cl,vec3(0.004,0.022,0.028),0.6)+sky*0.5,al*uGene*0.75);
  // la brume d'horizon rejoint exactement celle qui baigne le décor
  col=mix(col,fog,hz);
  col+=sun*(1.0-0.45*hz)*(1.0-0.95*uGene)+disc*uK3.z*(1.0-uGene);
  // arc-en-ciel : arc double à 42° et 51° du point opposé au soleil, bande sombre d'Alexandre entre les deux
  if(uK2.y>0.0){ float a=degrees(acos(clamp(-mu,-1.0,1.0))); vec3 b=bow(a,41.6,0.95)+0.33*bow(a,51.6,-1.55); float in1=smoothstep(41.8,39.5,a)*(0.35+0.65*smoothstep(10.0,40.0,a));
    float ox=smoothstep(41.5,43.5,a)*smoothstep(51.0,49.0,a); col*=1.0-0.10*uK2.y*ox; col+=uK2.y*uFogSun*(b*vec3(0.24,0.21,0.30)+0.035*in1)*(0.75+0.25*al)*smoothstep(-0.02,0.05,el); }
  gl_FragColor=vec4(max(col,0.0),1.0);
}`;

  /* =====================================================================
     Le ciel
     ===================================================================== */
  const mix3 = (o, b, k) => { o[0] += (b[0] - o[0]) * k; o[1] += (b[1] - o[1]) * k; o[2] += (b[2] - o[2]) * k; return o; };
  const mul3 = (o, k) => { o[0] *= k; o[1] *= k; o[2] *= k; return o; };
  const grey = (o, k, t) => { const l = lum(o); for (let i = 0; i < 3; i++) o[i] = lerp(o[i], l * t[i], k); return o; };
  const COOL = [0.93, 1.0, 1.13], SNOWY = [0.97, 1.0, 1.06], LAT = 44 * RAD, SL = Math.sin(LAT), CL = Math.cos(LAT);
  const SWAP = -8.2;                        // hauteur du soleil (°) où la lumière directe, éteinte, passe du soleil à la lune
  const MAPS = { basse: [896, 48, 0.75], moyenne: [1152, 48, 0.9], haute: [1536, 56, 1], ultra: [2048, 64, 1.1] };   // taille, images par rafraîchissement, pas

  // direction d'un astre d'après son angle horaire et sa déclinaison ; est = +x, sud = +z
  function celestial(o, H, dec) { const s = Math.sin(dec), c = Math.cos(dec), ch = Math.cos(H); return o.set(-c * Math.sin(H), SL * s + CL * c * ch, SL * c * ch - CL * s).normalize(); }

  class Sky {
    constructor(game) {
      this.game = game; const gfx = this.gfx = game.gfx;
      this.hour = 8.5; this.locked = false; this.night = 0;                 // night : nuits écoulées (phase de la lune)
      this.sunElevation = 0; this.daylight = 1; this.rainbow = 0; this._push = 0;
      this.sunDir = new T.Vector3(0, 1, 0); this.moonDir = new T.Vector3(0, -1, 0);
      this.atmo = new Atmosphere();
      this.cl = { cov: 0.25, ci: 0.3, deck: 0, offX: 0, offZ: 0, evo: 0 };  // nuages, amortis
      this._wet = 0; this._met = { t: -1, next: 14, a: new T.Vector3(), b: new T.Vector3(), dur: 1 }; this._rng = new GG.RNG(4242);
      this._base = { sat: gfx.grade.saturation, bloom: gfx.grade.bloom };
      const C = this._c = {}; for (const k of ['sun', 'sky', 'gnd', 'fog', 'fogS', 'over', 'cs', 'ca', 'ci', 'a', 'b', 't']) C[k] = [0, 0, 0];
      this._noise3(); this._maps(); this._dome();
      GG.on('quality', () => { this._maps(); this._prime = true; });
      this.update(0);
    }

    /* ---------- fabrication ---------- */
    _pass(mat, target, layer) { const g = this.gfx, r = g.renderer; g.fsQuad.material = mat; r.setRenderTarget(target, layer || 0); r.render(g.fsScene, g.fsCam); }
    _noise3() {
      const n = 128, rt = this.n3 = new T.WebGL3DRenderTarget(n, n, n, { depthBuffer: false, format: T.RGBAFormat, type: T.UnsignedByteType, minFilter: T.LinearFilter, magFilter: T.LinearFilter, generateMipmaps: false });
      rt.texture.wrapS = rt.texture.wrapT = rt.texture.wrapR = T.RepeatWrapping;
      const m = new T.ShaderMaterial({ vertexShader: FS, fragmentShader: NOISE3, uniforms: { uZ: { value: 0 } }, depthTest: false, depthWrite: false });
      for (let i = 0; i < n; i++) { m.uniforms.uZ.value = (i + 0.5) / n; this._pass(m, rt, i); }
      this.gfx.renderer.setRenderTarget(null); m.dispose();
    }
    _maps() {
      const q = MAPS[this.gfx.quality.name] || MAPS.haute; if (this.map && this.map.size === q[0]) return;
      if (this.map) this.map.rt.forEach(t => t.dispose());
      const mk = () => { const t = new T.WebGLRenderTarget(q[0], q[0], { type: T.HalfFloatType, minFilter: T.LinearFilter, magFilter: T.LinearFilter, depthBuffer: false, generateMipmaps: false }); t.scissorTest = true; t.off = new T.Vector2(); return t; };
      this.map = { size: q[0], tiles: q[1], rt: [mk(), mk(), mk()], a: 0, b: 1, c: 2, i: 0, cov: 0, hour: 0 }; this._prime = true;
      if (!this.mCloud) this.mCloud = new T.ShaderMaterial({ vertexShader: FS, fragmentShader: CLOUDS, depthTest: false, depthWrite: false, uniforms: {
        uN3: { value: this.n3.texture }, uNoise: { value: this.gfx.noiseTex }, uSize: { value: 1 }, uCov: { value: 0 }, uDeck: { value: 0 }, uEvo: { value: 0 }, uCi: { value: 0 }, uQ: { value: 1 }, uOff: { value: new T.Vector2() }, uOffHi: { value: new T.Vector2() }, uL: { value: new T.Vector3(0, 1, 0) } } });
      this.mCloud.uniforms.uSize.value = q[0]; this.mCloud.uniforms.uQ.value = q[2];
    }
    _dome() {
      const v = () => ({ value: new T.Vector3() }), v4 = () => ({ value: new T.Vector4() }), tx = x => ({ value: x });
      this.du = { uSkR: tx(this.atmo.texR), uSkM: tx(this.atmo.texM), uN3: tx(this.n3.texture), uMapA: tx(null), uMapB: tx(null), uSunT: { value: this.sunDir }, uMoon: { value: this.moonDir }, uTint: v(), uSunDisc: v(), uGlow: v(), uOver: v(), uNZen: v(), uNHor: v(),
        uMoonX: v(), uMoonY: v(), uMoonL: v(), uClSun: v(), uClAmb: v(), uCiSun: v(), uMetA: { value: this._met.a }, uMetB: { value: this._met.b }, uK: v4(), uK2: v4(), uK3: v4(), uMapOff: v4() };
      const mat = this.gfx.material({ side: T.BackSide, light: false, depthWrite: false, vertex: DOME_VS, fragment: DOME_FS, uniforms: this.du });
      this.mesh = new T.Mesh(new T.BoxGeometry(1000, 1000, 1000), mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = -100; this.mesh.matrixAutoUpdate = false; this.gfx.scene.add(this.mesh);
    }

    /* ---------- horloge ---------- */
    // avance l'heure en douceur (touche maintenue ou saut ponctuel)
    nudge(h) { this._push += h; }
    // un cycle dure environ 11 minutes : la nuit file (2 min 30), les heures dorées s'attardent
    secondsPerHour(e) { return lerp(16.2, 32, smooth(-9, -3, e)) + 16 * smooth(-7, -1, e) * (1 - smooth(6, 17, e)); }
    _astro(dt) {
      // hauteur saisonnière du soleil, amortie : à ×64 une année dure 7 secondes, le soleil ne doit pas rebondir
      const y = this.game.world ? this.game.world.yearFrac || 0 : 0.15, dec = (1.5 + 10.5 * Math.cos((y - 0.3) * TAU)) * RAD; this._dec = dt > 0 && this._dec !== undefined ? GG.damp(this._dec, dec, 0.22, dt) : dec;
      const a = (this.hour - 13) / 24 * TAU, H = a - 0.12 * Math.sin(a); celestial(this.sunDir, H, this._dec); celestial(this.moonDir, H + Math.PI, 10 * RAD); this.sunElevation = Math.asin(clamp(this.sunDir.y, -1, 1)) / RAD; this._H = H;
    }

    update(dt) {
      const p = this._push * (1 - Math.exp(-5 * dt)); this._push -= p; if (Math.abs(this._push) < 1e-5) this._push = 0;
      const h = this.hour + p + (this.locked ? 0 : dt / this.secondsPerHour(this.sunElevation));
      if (this.hour < 13 && h >= 13) this.night++; this.hour = ((h % 24) + 24) % 24;
      this._astro(this._w0 ? dt : 0); this._weather(dt); this._light(); this._clouds(); this._sparkle(dt);
    }

    _weather(dt) {
      const w = this.game.world && this.game.world.weather || {}, c = this.cl, k = this._w0 ? 1 - Math.exp(-dt * 0.45) : 1; this._w0 = true; this.w = w;
      const cloud = clamp01(w.cloud || 0), kind = w.kind, ci = kind === 'voilé' ? 1 : kind === 'clair' ? 0.42 : kind === 'nuageux' ? 0.5 : 0.35;
      c.cov += (cloud - c.cov) * k; c.ci += (ci - c.ci) * k; c.deck += (smooth(0.62, 0.95, cloud) - c.deck) * k;
      // jamais tout à fait droit dans le vent du sol ; dérive en mètres
      const v = dt * (9 + 26 * (w.wind || 0)), a = (w.windDir || 0) + 0.25; c.offX -= Math.cos(a) * v; c.offZ -= Math.sin(a) * v; c.evo += dt * 2.2;
      // l'arc-en-ciel se souvient de la pluie une minute durant
      const r = w.rain || 0; this._wet = Math.max(this._wet * Math.exp(-dt / 45), smooth(0.1, 0.5, r));
      const e = this.sunElevation, bow = smooth(0.12, 0.6, this._wet) * (1 - smooth(0.12, 0.4, r)) * (1 - smooth(0.62, 0.88, cloud)) * smooth(1, 5, e) * (1 - smooth(34, 41, e)) * (1 - (w.mist || 0));
      const old = this.rainbow; this.rainbow = dt > 0 ? old + (bow - old) * (1 - Math.exp(-dt * 0.5)) : bow; if (old < 0.4 && this.rainbow >= 0.4) GG.emit('sky:rainbow');
    }

    /* ---------- heure + saison + météo -> lumière ---------- */
    // couleur du ciel dans une direction (hauteur en degrés, cosinus de l'azimut relatif au soleil), teinte du moment comprise
    _at(el, ca, o) { const t = this.du.uTint.value; this.atmo.at(this.sunElevation, el, ca, o); o[0] *= t.x; o[1] *= t.y; o[2] *= t.z; return o; }
    _light() {
      const g = this.gfx, u = g.u, d = this.du, C = this._c, w = this.w, A = this.atmo, e = this.sunElevation, dawn = this._H < 0;
      const cloud = this.cl.cov, rain = w.rain || 0, snow = w.snow || 0, mist = w.mist || 0, cover = w.snowCover || 0, y = this.game.world ? this.game.world.yearFrac || 0 : 0.15, gene = u.uGene.value;
      const over = smooth(0.55, 0.95, cloud), day = smooth(-6, 9, e), night = 1 - smooth(-9, 0.5, e), low = smooth(-6, 0, e) * (1 - smooth(8, 22, e)), winter = smooth(0.7, 0.8, y) * (1 - smooth(0.95, 1, y)), autumn = smooth(0.5, 0.58, y) * (1 - smooth(0.7, 0.78, y));
      this.daylight = day; u.uNight.value = night; if (this.game.world) this.game.world.daylight = day;
      const veil = (1 - 0.94 * over) * (1 - 0.3 * smooth(0.6, 1, this.cl.ci)) * (1 - 0.62 * mist) * (1 - 0.6 * rain) * (1 - 0.5 * snow);

      // aube rose et or, crépuscule violet : une légère teinte sur la même physique
      const tk = smooth(-9, -3, e) * (1 - smooth(4, 14, e)), tint = d.uTint.value; if (dawn) tint.set(1 + 0.05 * tk, 1 - 0.02 * tk, 1 - 0.02 * tk); else tint.set(1 + 0.03 * tk, 1 - 0.07 * tk, 1 + 0.09 * tk);

      // --- soleil direct : la couleur vient de l'air traversé, puis une lueur d'horizon prolonge les ombres après le coucher
      A.sunAt(0.05, Math.sin(Math.max(e, 2.4) * RAD), C.a); const la = Math.max(C.a[0], 1e-4), hue = lerp(0.72, 0.92, smooth(3, 25, e)), I = 3.35 * smooth(-0.9, 3.2, e) * lerp(0.5, 1, smooth(1, 13, e));
      for (let i = 0; i < 3; i++) C.sun[i] = lerp(1, C.a[i] / la, hue); C.sun[0] *= I; C.sun[1] *= I * lerp(1, 0.985, day); C.sun[2] *= I;
      const gl = smooth(-7.6, -3.2, e) * (1 - smooth(0, 4, e)) * 0.52; C.sun[0] += gl; C.sun[1] += gl * (dawn ? 0.56 : 0.46); C.sun[2] += gl * (dawn ? 0.52 : 0.66);
      mul3(C.sun, veil);

      // --- ciel ambiant : moyenne de la voûte
      C.sky.fill(0); for (let j = 0; j < SAMPLES.length; j++) { const q = SAMPLES[j]; this._at(q[0], q[1], C.t); for (let i = 0; i < 3; i++) C.sky[i] += C.t[i] * q[2]; }
      const L0 = lum(C.sky); mul3(C.sky, lerp(lerp(1.34, 1.85, low), 3.8, smooth(2, -5, e)));      // au crépuscule, le sol reste lisible
      // couverture : gris doux, un peu plus sombre sous la pluie, plus clair sous la neige
      const oL = L0 * lerp(1.42, 1.12, low) * (1 - 0.25 * rain) * (1 + 0.28 * snow) * (1 + 0.25 * cover); for (let i = 0; i < 3; i++) C.over[i] = lerp(COOL[i], C.sky[i] / Math.max(lum(C.sky), 1e-5), 0.28) * oL;
      for (let i = 0; i < 3; i++) C.sky[i] = lerp(C.sky[i], C.over[i] * 1.62, Math.max(over, mist * 0.8)) * (1 + 0.22 * cloud * (1 - over)); grey(C.sky, 0.2 * winter, SNOWY);

      // --- brume : le ciel au ras de l'horizon, de côté et vers le soleil
      C.fog.fill(0); for (let i = 0; i < 4; i++) { this._at(lerp(9, 1.6, smooth(-8, -2, e)), FOG_CA[i], C.t); for (let c = 0; c < 3; c++) C.fog[c] += C.t[c] * 0.25; }
      this._at(2.2, 0.985, C.fogS); const fs = lerp(0.8, 0.5, low); mul3(C.fogS, fs);
      mix3(C.fog, C.over, over * 0.94); mix3(C.fogS, C.over, over * 0.86); grey(C.fog, 0.35 * winter, SNOWY);
      if (mist > 0 || snow > 0) { const k = Math.max(mist * 0.9, snow * 0.6), l = L0 * lerp(2.35, 1.6, over); for (let i = 0; i < 3; i++) { C.t[i] = lerp(COOL[i], 1, 0.6) * l * lerp(1, C.sun[i] / Math.max(lum(C.sun), 1e-4), 0.3 * day * (1 - over)); } mix3(C.fog, C.t, k); for (let i = 0; i < 3; i++) C.t[i] = C.t[i] * 1.08 + C.sun[i] * 0.3; mix3(C.fogS, C.t, k); }

      // --- nuit : fond bleu nuit, puis clair de lune quand le soleil est assez loin
      const nk = 1 - smooth(-13, -3.5, e), lit = this._moonPhase(), mv = (1 - smooth(-11.8, SWAP - 0.2, e)) * smooth(1, 9, this.moonDir.y / RAD) * (0.78 + 0.22 * lit), mveil = (1 - 0.72 * over) * (1 - 0.5 * mist) * (1 - 0.4 * rain);
      d.uNZen.value.set(0.0045, 0.0092, 0.0265).multiplyScalar(nk * (1 - 0.35 * over)); d.uNHor.value.set(0.0145, 0.0260, 0.0540).multiplyScalar(nk * (1 + 0.5 * mist));
      const nh = d.uNHor.value; C.fog[0] += nh.x; C.fog[1] += nh.y; C.fog[2] += nh.z;
      const moonUp = e < SWAP; if (moonUp) { C.sun[0] = 0.43 * mv * mveil; C.sun[1] = 0.60 * mv * mveil; C.sun[2] = 1.18 * mv * mveil; }
      // la lueur du couchant s'éteint dans la brume avant l'échange des astres : aucun saut possible
      const gk = smooth(SWAP + 0.4, -4.6, e); if (gk < 1) { for (let i = 0; i < 3; i++) C.t[i] = C.fog[i] * (1 + 0.55 * mv * (1 - over)); mix3(C.fogS, C.t, 1 - gk); } else { C.fogS[0] += nh.x; C.fogS[1] += nh.y; C.fogS[2] += nh.z; }
      { const q = (1 - smooth(-7.5, -2, e)) * (1 + 0.45 * over) * (1 + 0.75 * (1 - mv)); C.sky[0] += 0.060 * q; C.sky[1] += 0.098 * q; C.sky[2] += 0.182 * q; }

      // --- rebond du sol : herbe, terre, ou neige qui renvoie tout
      const sy = Math.max(moonUp ? this.moonDir.y : this.sunDir.y, 0.04) * 0.9 + 0.04;
      for (let i = 0; i < 3; i++) { const alb = lerp(lerp(GRASS[i], DRY[i], Math.max(autumn, winter) * 0.8), 0.62 + 0.03 * i, cover); C.gnd[i] = alb * (C.sun[i] * sy + C.sky[i] * 0.9) + C.sky[i] * 0.09; }

      // --- nuages : ils voient le soleil un peu plus tard que nous, et rougissent par-dessous
      A.sunAt(2.2, Math.sin(Math.max(e, -1.2) * RAD), C.cs); const cn = Math.max(C.cs[0], 1e-4), ce = smooth(-3.6, 0.8, e) * lerp(0.42, 1, smooth(0, 16, e)); for (let i = 0; i < 3; i++) C.cs[i] = lerp(1, C.cs[i] / cn, 0.88) * ce * 0.98;
      A.sunAt(8.2, Math.sin(Math.max(e, -2.5) * RAD), C.ci); const kn = Math.max(C.ci[0], 1e-4), ke = smooth(-6.4, -2.2, e) * lerp(0.5, 1, smooth(0, 14, e)); for (let i = 0; i < 3; i++) C.ci[i] = lerp(1, C.ci[i] / kn, 0.8) * ke * 0.86; if (e < 3) C.ci[2] += 0.10 * ke * (1 - smooth(-3, 3, e));
      mul3(C.cs, 1 - 0.55 * over - 0.3 * rain * (1 - over));
      const mc = moonUp ? mv * 0.115 : 0; C.cs[0] += 0.66 * mc; C.cs[1] += 0.84 * mc; C.cs[2] += 1.2 * mc; C.ci[0] += 0.4 * mc; C.ci[1] += 0.52 * mc; C.ci[2] += 0.8 * mc;
      for (let i = 0; i < 3; i++) C.ca[i] = lerp(C.sky[i] * 0.62 + C.fog[i] * 0.34, C.over[i] * 1.32 + nh.getComponent(i) * 0.75, over) * (1 - 0.12 * rain) * lerp(1, 0.62, nk * (1 - over));

      // --- vision ADN : la brume devient abyssale, comme le ciel
      if (gene > 0) { mix3(C.fog, GENE, gene * 0.96); mix3(C.fogS, GENE, gene * 0.96); mul3(C.cs, 1 - 0.85 * gene); mul3(C.ca, 1 - 0.8 * gene); }

      // --- écriture
      const sd = u.uSunDir.value, S = moonUp ? this.moonDir : this.sunDir, se = Math.asin(S.y) / RAD, lo = moonUp ? 6 : 2.6, y1 = Math.sin((lo + softplus(se - lo, 1.2)) * RAD), hx = Math.hypot(S.x, S.z) || 1, k = Math.sqrt(1 - y1 * y1) / hx; sd.set(S.x * k, y1, S.z * k);
      u.uSunCol.value.fromArray(C.sun); u.uSkyCol.value.fromArray(C.sky); u.uGroundCol.value.fromArray(C.gnd); u.uFogCol.value.fromArray(C.fog); u.uFogSun.value.fromArray(C.fogS);
      const rosee = smooth(-5, 1, e) * (1 - smooth(8, 22, e)) * (dawn ? 1 : 0.3) * (1 + 0.8 * autumn);
      u.uFogDen.value = (0.0021 + 0.0026 * rosee + 0.0009 * cloud + 0.0013 * night + 0.0058 * rain + 0.0085 * snow + 0.031 * mist * mist + 0.004 * mist) * (1 - 0.35 * gene);
      u.uShP.value.w = 0.62 * smooth(0.02, 0.4, cloud) * (1 - 0.6 * over) * (moonUp ? 0.7 : 1) * smooth(-1, 6, moonUp ? 9 : e);
      u.uShP.value.z = moonUp ? 1 : lerp(0.45, 1, smooth(-1, 3, e));
      const bright = 1 + 0.22 * over * day - 0.25 * cover * day + 0.08 * rain * day - 0.06 * mist * day; g.exposure = lerp(curve(EXPO, e) * bright, 1.3 + 0.75 * night, gene * 0.8);
      g.shaft = (moonUp ? 0.35 * mv : lerp(0.22, 0.6, low) * smooth(-0.6, 2.5, e)) * (1 - over) * (1 + 0.5 * mist) * (1 - gene);
      this._grade(low, night, over, mist, winter);

      // --- dôme
      const disc = smooth(-1.6, 0.2, e) * (1 - 0.92 * over) * (1 - 0.8 * mist); A.sunAt(0.05, Math.sin(Math.max(e, 0.8) * RAD), C.b); const bn = Math.max(C.b[0], 1e-4);
      d.uSunDisc.value.set(1, lerp(1, C.b[1] / bn, 0.62), lerp(1, C.b[2] / bn, 0.62)).multiplyScalar(lerp(9, 26, smooth(0, 16, e)) * disc);
      d.uGlow.value.set(1, lerp(1, C.b[1] / bn, 0.75), lerp(1, C.b[2] / bn, 0.75)).multiplyScalar(lerp(0.5, 0.85, smooth(0, 20, e)) * smooth(-3.5, 1.5, e) * (1 - 0.8 * over) * (1 - 0.35 * mist));
      d.uOver.value.fromArray(C.over); d.uClSun.value.fromArray(C.cs); d.uClAmb.value.fromArray(C.ca); d.uCiSun.value.fromArray(C.ci);
      const haze = 0.10 + 0.05 * low + 0.10 * cloud * over + 0.22 * rain + 0.4 * snow + 1.9 * mist * mist + 0.3 * mist;
      d.uK.value.set(sunCoord(e), over, haze, 1 - smooth(-11.5, -5, e)); d.uK3.value.set(-this._H - this.night * 0.09, d.uK3.value.y, (1 - mist * 0.93) * (1 - 0.7 * snow), smooth(0.6, 1, this.cl.ci) * smooth(4, 12, e) * (1 - over));
      d.uK2.value.set(g.camera.fov * RAD / Math.max(1, g.height), this.rainbow * (1 - gene) * 1.15, d.uK2.value.z, smooth(-1, 5, this.moonDir.y / RAD) * lerp(1, 0.16, smooth(-7, 1, e)) * (1 - 0.85 * over));
    }
    // saturation et halo suivent l'ambiance ; en mode photo, c'est la photo qui commande
    _grade(low, night, over, mist, winter) {
      if (this.game.state === 'photo') return; const b = this._base, g = this.gfx.grade;
      g.saturation = b.sat * (1 + 0.02 * low - 0.10 * over - 0.05 * winter - 0.06 * mist - 0.16 * night); g.bloom = b.bloom * (1 + 0.55 * low + 0.8 * night + 0.5 * mist);
    }
    // lunaison de 9 nuits, sans nouvelle lune : les nuits restent claires. Renvoie la fraction éclairée.
    _moonPhase() {
      const d = this.du, psi = 1.85 * Math.sin((this.night + 0.8) / 9 * TAU), m = this.moonDir, X = d.uMoonX.value, Y = d.uMoonY.value; X.set(0, SL, -CL).cross(m).normalize(); Y.crossVectors(m, X).normalize();
      d.uMoonL.value.set(Math.sin(psi) * 0.985, Math.sin(psi) * 0.17, Math.cos(psi)); return 0.5 + 0.5 * Math.cos(psi);
    }

    /* ---------- carte des nuages ---------- */
    _clouds() {
      const m = this.map, c = this.cl, r = this.gfx.renderer, uni = this.mCloud.uniforms, d = this.du;
      if (Math.abs(c.cov - m.cov) > 0.35 || Math.abs(GG.circDelta(m.hour / 24, this.hour / 24)) > 1.6 / 24) this._prime = true;       // saut d'heure ou de météo : tout redessiner
      const snap = t => {
        const L = this.sunElevation < SWAP ? this.moonDir : this.sunDir; t.off.set(c.offX, c.offZ); uni.uOff.value.copy(t.off); uni.uOffHi.value.set(c.offX * 0.55, c.offZ * 0.55); uni.uL.value.copy(L); if (L.y < -0.055) { uni.uL.value.y = -0.055; uni.uL.value.normalize(); }
        uni.uCov.value = c.cov; uni.uDeck.value = c.deck; uni.uEvo.value = c.evo; uni.uCi.value = c.ci; m.cov = c.cov; m.hour = this.hour;
      };
      if (this._prime) { this._prime = false; const t = m.rt[m.a]; snap(t); t.scissor.set(0, 0, m.size, m.size); this._pass(this.mCloud, t); const o = m.rt[m.b]; o.off.copy(t.off); m.solo = true; m.i = 0; }
      else {
        const t = m.rt[m.c], n = Math.min(m.tiles - m.i, Math.abs(this._push) > 0.002 ? 5 : 1); if (m.i === 0) snap(t);           // plus vite quand le joueur avance l'heure
        const y0 = Math.round(m.i / m.tiles * m.size), y1 = Math.round((m.i + n) / m.tiles * m.size); t.scissor.set(0, y0, m.size, y1 - y0); this._pass(this.mCloud, t);
        if ((m.i += n) >= m.tiles) { const a = m.solo ? m.b : m.a; if (!m.solo) m.a = m.b; m.b = m.c; m.c = a; m.solo = false; m.i = 0; }
      }
      r.setRenderTarget(null);
      const A = m.rt[m.a], B = m.solo ? A : m.rt[m.b]; d.uMapA.value = A.texture; d.uMapB.value = B.texture; d.uK3.value.y = m.solo ? 0 : m.i / m.tiles;
      d.uMapOff.value.set(A.off.x - c.offX, A.off.y - c.offZ, B.off.x - c.offX, B.off.y - c.offZ);
    }

    /* ---------- étoiles filantes ---------- */
    _sparkle(dt) {
      const m = this._met, r = this._rng, k = this.du.uK2.value; k.z = 0; if (this.sunElevation > -10 && this.gfx.u.uGene.value < 0.5) { m.t = -1; return; }
      if (m.t < 0) { if ((m.next -= dt) > 0) return; m.next = r.range(18, 55); m.t = 0; m.dur = r.range(0.7, 1.5); this.meteor(); if (this.cl.cov < 0.8) GG.emit('sky:meteor'); }
      m.t += dt / m.dur; if (m.t >= 1.25) { m.t = -1; return; }
      const f = (o, s) => { s = clamp01(s) * m.len; const c = Math.cos(s), q = Math.sin(s); return o.set(m.p[0] * c + m.v[0] * q, m.p[1] * c + m.v[1] * q, m.p[2] * c + m.v[2] * q); };
      const h = 1 - (1 - Math.min(1, m.t)) ** 1.6; f(m.a, h); f(m.b, Math.max(0, h - 0.42 * Math.min(1, m.t * 3)) - 0.001); k.z = smooth(0, 0.12, m.t) * (1 - smooth(0.7, 1.25, m.t));
    }
    // tire une trajectoire au hasard, plutôt haut dans le ciel
    meteor() {
      const m = this._met, r = this._rng, az = r.range(0, TAU), el = r.range(0.55, 1.15), a2 = az + r.range(0.7, 2.4) * (r.chance(0.5) ? 1 : -1); m.t = Math.max(0, m.t);
      m.p = [Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el)]; m.v = GG.V.perp(m.p, [Math.cos(a2), -0.55, Math.sin(a2)]); m.len = r.range(0.28, 0.6);
    }

    /* ---------- divers ---------- */
    get timeText() { const h = Math.floor(this.hour), m = Math.floor((this.hour - h) * 60); return h + ' h ' + String(m).padStart(2, '0'); }
    serialize() { return { h: +this.hour.toFixed(3), n: this.night, x: Math.round(this.cl.offX), z: Math.round(this.cl.offZ) }; }
    restore(o) { if (!o) return; if (isFinite(o.h)) this.hour = ((+o.h % 24) + 24) % 24; this.night = o.n | 0; this.cl.offX = +o.x || 0; this.cl.offZ = +o.z || 0; this._push = 0; this._w0 = false; this._prime = true; }
  }
  // points de la voûte et poids, pour la lumière ambiante
  const SAMPLES = [[80, 1, 0.22], [52, 0.7, 0.13], [52, -0.7, 0.15], [30, 0.95, 0.09], [30, 0, 0.13], [30, -1, 0.1], [12, 0.5, 0.09], [12, -0.6, 0.09]], FOG_CA = [0.35, -0.1, -0.55, -0.98];
  const GRASS = [0.105, 0.135, 0.045], DRY = [0.15, 0.125, 0.065], GENE = [0.0075, 0.033, 0.040];
  const EXPO = [[-20, 1.7], [-12, 1.7], [-7, 1.68], [-3, 1.52], [1, 1.24], [6, 1.1], [14, 1.03], [30, 0.98], [62, 0.95]];
  const softplus = (x, k) => x > 12 * k ? x : k * Math.log1p(Math.exp(x / k));
  GG.Sky = Sky;
})(globalThis.GG);
