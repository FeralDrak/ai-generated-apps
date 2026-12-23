/* Genetic Garden — la vie qui bouge : insectes, libellules, lucioles, oiseaux, et tout ce qui vole au vent
   (feuilles, pétales, aigrettes, pollen, pluie, neige, brume).
   Les insectes de la simulation sautent de fleur en fleur ; ici on leur donne un vrai vol entre les deux.
   Les particules ont une trajectoire en forme close : le processeur n'écrit qu'à la naissance, le shader fait le reste. */
'use strict';
(function (GG) {
  const T3 = THREE, { CFG, TAU, clamp, clamp01, lerp, smooth, RNG } = GG;
  const rnd = Math.random, rr = (a, b) => a + (b - a) * Math.random();
  const HID = 0, FLY = 1, HOVER = 2, LAND = 3, SIT = 4, HOME = 5, ROAM = 6;

  /* =====================================================================
     GLSL partagé par la faune et les particules
     ===================================================================== */
  const LIB = /* glsl */`
// ombre à un seul échantillon, utilisable dans le shader de sommets
float fnShadow(vec3 wp){
  vec3 a=(uShMA*vec4(wp,1.0)).xyz; vec2 e=abs(a.xy-0.5); float s=1.0;
  if(max(e.x,e.y)<0.485) s=texture(uShA,vec3(a.xy,a.z-0.0009));
  else { vec3 b=(uShMB*vec4(wp,1.0)).xyz; vec2 f=abs(b.xy-0.5); if(max(f.x,f.y)<0.498&&b.z<1.0) s=texture(uShB,vec3(b.xy,b.z-0.0016)); }
  float n=ggNoise(wp.xz*0.0021-uWindOff*0.0016).g;
  return mix(1.0,s,uShP.z)*(1.0-uShP.w*smoothstep(0.45,0.72,n));
}
// même éclairage que ggLight, avec l'ombre déjà connue
vec3 fnLight(vec3 alb, vec3 N, vec3 V, float sh, float trans){
  float nl=dot(N,uSunDir), dif=max((nl+0.12)/1.12,0.0), back=max((-nl+0.2)/1.2,0.0), thru=pow(max(dot(V,-uSunDir),0.0),5.0);
  vec3 amb=mix(uGroundCol,uSkyCol,N.y*0.5+0.5);
  return alb*(uSunCol*dif*sh+amb)+alb*trans*1.3*(uSunCol*sh*(back*0.62+thru*0.75)+amb*0.22);
}
`;
  const WRAP = /* glsl */`
uniform vec3 uCtr; uniform float uPx;      // centre de la boîte qui suit la caméra ; taille d'un pixel à 1 m
vec3 fnWrap(vec3 p, vec3 B){ return mod(p-uCtr+0.5*B,B)-0.5*B+uCtr; }
float fnEdge(vec3 p, vec3 B){ vec3 e=abs(p-uCtr)/(0.5*B); return 1.0-smoothstep(0.80,1.0,max(e.x,max(e.y,e.z))); }
`;

  /* =====================================================================
     Fabrique de géométrie
     ===================================================================== */
  class Geo {
    constructor() { this.p = []; this.n = []; this.c = []; this.k = []; this.i = []; }
    vert(x, y, z, nx, ny, nz, c, k) { this.p.push(x, y, z); this.n.push(nx, ny, nz); this.c.push(c[0], c[1], c[2], c[3]); this.k.push(k[0], k[1], k[2], k[3]); return this.p.length / 3 - 1; }
    /* Corps de révolution le long de z. f(t) -> [z, rayon x, rayon y, centre y, centre x] ; col(t, a, z) -> [r,g,b,w] ; a = 0 en haut, PI en bas.
       w ≥ 0 : brillance ; w < 0 : poil (lumière traversante) */
    static at(f, t, a, o) { const q = f(t); o[0] = (q[4] || 0) + q[1] * Math.sin(a); o[1] = q[3] + q[2] * Math.cos(a); o[2] = q[0]; return o; }
    static nor(f, t, a, o) {
      t = clamp(t, 0.004, 0.996); const e = 0.004, A = Geo.at(f, t + e, a, []), B = Geo.at(f, t - e, a, []), C = Geo.at(f, t, a + 0.02, []), D = Geo.at(f, t, a - 0.02, []), q = f(t);
      const n = GG.V.cross([A[0] - B[0], A[1] - B[1], A[2] - B[2]], [C[0] - D[0], C[1] - D[1], C[2] - D[2]], o); GG.V.norm(n);
      if (n[0] * Math.sin(a) * q[1] + n[1] * Math.cos(a) * q[2] + n[2] * (t < 0.5 ? 1e-3 : -1e-3) * Math.sign(f(0)[0] - f(1)[0]) < 0) { n[0] = -n[0]; n[1] = -n[1]; n[2] = -n[2]; } return n;
    }
    lathe(f, n, m, col, k) {
      const b = this.p.length / 3, P = [], N = [];
      for (let i = 0; i <= n; i++) for (let j = 0; j <= m; j++) { const t = i / n, a = j / m * TAU; Geo.at(f, t, a, P); Geo.nor(f, t, a, N); this.vert(P[0], P[1], P[2], N[0], N[1], N[2], col(t, a, P[2]), k); }
      for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) { const q = b + i * (m + 1) + j; this.i.push(q, q + 1, q + m + 1, q + 1, q + m + 2, q + m + 1); }
    }
    ball(c, r, n, m, col, k) { this.lathe(Geo.sphere(c, r), n, m, typeof col === 'function' ? col : () => col, k); }
    static sphere(c, r) { return t => { const q = t * Math.PI, s = Math.sin(q); return [c[2] + r[2] * Math.cos(q), r[0] * s, r[1] * s, c[1], c[0]]; }; }
    // tube le long d'une ligne brisée : pattes, antennes
    tube(pts, rad, m, col, k) {
      const b = this.p.length / 3, n = pts.length;
      for (let i = 0; i < n; i++) {
        const A = pts[Math.max(0, i - 1)], B = pts[Math.min(n - 1, i + 1)], d = GG.V.norm([B[0] - A[0], B[1] - A[1], B[2] - A[2]]), u = GG.V.perp(d, [0.3, 1, 0.2]), w = GG.V.cross(d, u);
        for (let j = 0; j <= m; j++) { const a = j / m * TAU, c = Math.cos(a), s = Math.sin(a), nx = u[0] * c + w[0] * s, ny = u[1] * c + w[1] * s, nz = u[2] * c + w[2] * s; this.vert(pts[i][0] + nx * rad[i], pts[i][1] + ny * rad[i], pts[i][2] + nz * rad[i], nx, ny, nz, col, k); }
      }
      for (let i = 0; i < n - 1; i++) for (let j = 0; j < m; j++) { const q = b + i * (m + 1) + j; this.i.push(q, q + 1, q + m + 1, q + 1, q + m + 2, q + m + 1); }
    }
    // poils : un triangle effilé par poil, plantés sur la surface f
    hair(f, count, len, wid, col, k, r, t0, t1) {
      const P = [], N = [];
      for (let i = 0; i < count; i++) {
        const t = lerp(t0 || 0.02, t1 || 0.98, r.next()), a = r.range(0, TAU); Geo.at(f, t, a, P); Geo.nor(f, t, a, N); const c = col(t, a, P[2]); if (!c) continue;
        const L = len * r.range(0.6, 1.25), d = GG.V.norm([N[0] + r.gauss() * 0.22, N[1] + r.gauss() * 0.22, N[2] - 0.35 + r.gauss() * 0.22]), s = GG.V.norm(GG.V.cross(d, [r.gauss(), r.gauss(), r.gauss()])), w = wid * r.range(0.7, 1.2);
        const n = GG.V.norm([N[0] + d[0], N[1] + d[1], N[2] + d[2]]), b = r.range(0.75, 1.2), c0 = [c[0] * 0.6 * b, c[1] * 0.6 * b, c[2] * 0.6 * b, -0.3], c1 = [Math.min(1, c[0] * 1.15 * b), Math.min(1, c[1] * 1.15 * b), Math.min(1, c[2] * 1.15 * b), -0.7];
        const q = this.vert(P[0] - s[0] * w, P[1] - s[1] * w, P[2] - s[2] * w, n[0], n[1], n[2], c0, k); this.vert(P[0] + s[0] * w, P[1] + s[1] * w, P[2] + s[2] * w, n[0], n[1], n[2], c0, k); this.vert(P[0] + d[0] * L, P[1] + d[1] * L, P[2] + d[2] * L, n[0], n[1], n[2], c1, k); this.i.push(q, q + 1, q + 2);
      }
    }
    // aile de papillon : éventail (r le long du rayon, a du bord d'attaque au bord arrière) ; col = (r, a, côté, 0|1 postérieure)
    wing(side, hind, root, th0, th1, R, nr, na) {
      const b = this.p.length / 3, k = [root[0] * side, root[1], root[2], hind ? 7 : 6];
      for (let i = 0; i <= nr; i++) for (let j = 0; j <= na; j++) { const u = i / nr, a = j / na, th = lerp(th0, th1, a) + 0.13 * Math.sin(Math.PI * u) * (hind ? 0 : 1 - a), q = R(a) * u; this.vert(q * Math.cos(th), 0, q * Math.sin(th), 0, 1, 0, [u, a, side, hind ? 1 : 0], k); }
      for (let i = 0; i < nr; i++) for (let j = 0; j < na; j++) { const q = b + i * (na + 1) + j; this.i.push(q, q + 1, q + na + 1, q + 1, q + na + 2, q + na + 1); }
    }
    build() {
      const g = new T3.InstancedBufferGeometry(), F = (a, n) => new T3.BufferAttribute(new Float32Array(a), n);
      g.setAttribute('position', F(this.p, 3)); g.setAttribute('normal', F(this.n, 3)); g.setAttribute('aCol', F(this.c, 4)); g.setAttribute('aK', F(this.k, 4)); g.setIndex(this.i); return g;
    }
  }

  /* =====================================================================
     Insectes : modèles. Unité = longueur du corps (envergure d'une aile pour le papillon), avant = +z, pattes posées en y = 0.
     Numéros de pièces (aK.w) : 0 fixe, 1 abdomen, 2 tête, 3 patte, 4 antenne, 5 pelote de pollen, 6-7 ailes de papillon, 9 trompe
     ===================================================================== */
  const DARK = [0.018, 0.013, 0.01, 0.35];
  function hymenoptera(kind, near) {
    const g = new Geo(), r = new RNG(41 + kind.length), bee = kind === 'abeille', bum = kind === 'bourdon', syr = kind === 'syrphe';
    const TH = bum ? { c: [0, 0.37, 0.12], r: [0.21, 0.2, 0.2] } : syr ? { c: [0, 0.32, 0.13], r: [0.15, 0.14, 0.17] } : { c: [0, 0.34, 0.12], r: [0.155, 0.15, 0.17] };
    const thorax = Geo.sphere(TH.c, TH.r), hz = bum ? 0.37 : 0.35, hy = bum ? 0.31 : 0.3, HR = syr ? [0.13, 0.125, 0.08] : [0.12, 0.125, 0.078], head = Geo.sphere([0, hy, hz], HR);
    const aw = bum ? 0.225 : syr ? 0.15 : 0.152, ah = syr ? 0.55 : 0.96, al = bum ? 0.6 : 0.62, az = bum ? 0.0 : -0.01, ay = TH.c[1] - 0.005, sg = syr ? 5 : 6;
    const abdomen = t => { const q = Math.pow(Math.sin(Math.PI * Math.pow(t * 0.93 + 0.05, bum ? 0.66 : 0.6)), 0.75), f = t * sg - Math.floor(t * sg), w = aw * q * (1 + 0.045 * (f - 0.5) * (bum ? 0 : 1)); return [az - al * t, w, w * ah, ay - (syr ? 0.05 : 0.13) * t * t]; };
    const yel = [0.62, 0.34, 0.03, 0.55], amber = [0.42, 0.185, 0.03, 0.3], blk = [0.022, 0.014, 0.01, 0.4], tawny = [0.42, 0.235, 0.075, 0.05];
    const bandT = z => z > 0.2 ? [0.7, 0.36, 0.022] : z < -0.02 ? [0.5, 0.26, 0.022] : [0.022, 0.016, 0.013], bandA = t => bum ? (t < 0.27 ? [0.66, 0.34, 0.022] : t < 0.7 ? [0.022, 0.016, 0.013] : [0.72, 0.66, 0.56]) : (() => { const s = t * sg, f = s - Math.floor(s); return t < 0.16 ? [0.5, 0.3, 0.1] : f > 0.62 ? [0.55, 0.4, 0.2] : null; })();
    const under = c => [c[0] * 0.45, c[1] * 0.45, c[2] * 0.45, 0.02];
    const colT = syr ? (t, a) => { const s = Math.cos(a) > 0.2 && Math.abs(Math.sin(a)) < 0.45 && Math.abs(Math.abs(Math.sin(a)) - 0.22) < 0.09; return s ? [0.2, 0.16, 0.07, 0.6] : [0.075, 0.06, 0.03, 0.65]; } : bum ? (t, a, z) => under(bandT(z)) : () => [0.12, 0.066, 0.025, 0.03];
    const colA = syr ? t => { const s = t * sg, i = Math.floor(s), f = s - i; return i < 1 ? (f > 0.45 && f < 0.95 ? yel : blk) : i > 3 ? [0.3, 0.16, 0.03, 0.5] : (f > 0.12 && f < 0.56) || (f > 0.72 && f < 0.82) ? yel : blk; }
      : bum ? t => under(bandA(t)) : (t, a) => { const s = t * sg, i = Math.floor(s), f = s - i, d = Math.cos(a) < -0.55; if (f > 0.8 && i < 5) return [0.5, 0.36, 0.17, 0.05]; const am = f < (i < 3 ? 0.5 : 0.16); return am ? (d ? [0.4, 0.22, 0.07, 0.2] : i < 3 ? amber : [0.2, 0.08, 0.02, 0.3]) : [0.045, 0.022, 0.012, 0.35]; };
    g.lathe(thorax, near ? 12 : 6, near ? 16 : 8, colT, [0, 0, 0, 0]);
    g.lathe(abdomen, near ? (bum ? 18 : 40) : 14, near ? 16 : 8, colA, [0, ay, az, 1]);
    g.lathe(head, near ? 9 : 5, near ? 14 : 7, syr ? () => [0.4, 0.28, 0.08, 0.3] : () => DARK, [0, hy, hz, 2]);
    const eye = syr ? [0.15, 0.035, 0.018, 0.85] : [0.012, 0.009, 0.01, 0.9], ex = syr ? 0.07 : 0.088, er = syr ? [0.075, 0.105, 0.078] : [0.045, 0.082, 0.056];
    for (const s of [1, -1]) g.ball([s * ex, hy + 0.012, hz + 0.018], er, near ? 8 : 4, near ? 10 : 6, eye, [0, hy, hz, 2]);
    if (!near) return g.build();
    // poils
    if (bee) { g.hair(thorax, 1300, 0.062, 0.0034, () => tawny, [0, 0, 0, 0], r); g.hair(abdomen, 900, 0.034, 0.003, bandA, [0, ay, az, 1], r); g.hair(head, 220, 0.04, 0.003, (t, a) => Math.cos(a) > -0.3 ? [0.4, 0.27, 0.11] : null, [0, hy, hz, 2], r); }
    if (bum) { g.hair(thorax, 2300, 0.075, 0.0042, (t, a, z) => bandT(z), [0, 0, 0, 0], r); g.hair(abdomen, 2700, 0.066, 0.0042, bandA, [0, ay, az, 1], r); g.hair(head, 260, 0.05, 0.0035, () => [0.035, 0.026, 0.02], [0, hy, hz, 2], r); }
    if (syr) g.hair(thorax, 200, 0.03, 0.004, () => [0.45, 0.33, 0.14], [0, 0, 0, 0], r);
    // pattes : hanche, genou, pied ; la dernière paire porte les pelotes de pollen
    const w = bum ? 1.25 : 1, legs = [[0.2, 0.17, 0.27, 0.3, 0.25, 0.42], [0.1, 0.23, 0.3, 0.11, 0.35, 0.1], [0.0, 0.21, 0.31, -0.1, 0.33, -0.3]];
    for (const s of [1, -1]) {
      legs.forEach((L, i) => {
        const hip = [s * 0.07 * w, 0.24, L[0]], kn = [s * L[1] * w, L[2], L[3]], ft = [s * L[4] * w, 0, L[5]], mid = [lerp(kn[0], ft[0], 0.62), lerp(kn[1], ft[1], 0.7), lerp(kn[2], ft[2], 0.62)], c = syr ? [0.4, 0.22, 0.04, 0.3] : bum ? DARK : [0.05, 0.028, 0.016, 0.3], fat = i === 2 && !syr ? 1.7 : 1;
        g.tube([hip, kn, mid, [ft[0], 0.012, ft[2]], [ft[0] + s * 0.02, 0.0, ft[2] + (i === 2 ? -0.03 : 0.03)]], [0.02 * w, 0.019 * w, 0.021 * fat * w, 0.009, 0.005], 5, c, [hip[0], hip[1], hip[2], 3]);
        if (i === 2 && !syr) { const pc = [lerp(kn[0], ft[0], 0.42) + s * 0.012, lerp(kn[1], ft[1], 0.45), lerp(kn[2], ft[2], 0.42)]; g.ball(pc, [0.048 * w, 0.075 * w, 0.055 * w], 6, 8, [hip[0], hip[1], hip[2], 0], [pc[0], pc[1], pc[2], 5]); }
      });
      const a0 = [s * 0.028, hy + 0.07, hz + 0.07]; g.tube(syr ? [a0, [s * 0.03, hy + 0.09, hz + 0.11], [s * 0.045, hy + 0.07, hz + 0.14]] : [a0, [s * 0.075, hy + 0.14, hz + 0.13], [s * 0.1, hy + 0.12, hz + 0.21], [s * 0.115, hy + 0.07, hz + 0.27]], syr ? [0.01, 0.017, 0.006] : [0.009, 0.011, 0.012, 0.01], 5, DARK, [a0[0], a0[1], a0[2], 4]);
    }
    g.tube([[0, hy - 0.1, hz + 0.02], [0, hy - 0.2, hz + 0.05], [0, 0.0, hz + 0.05]], [0.017, 0.012, 0.005], 5, [0.09, 0.035, 0.015, 0.4], [0, hy - 0.1, hz + 0.02, 9]);
    return g.build();
  }
  const spline = (P, x) => { let i = 0; while (i < P.length - 2 && x > P[i + 1][0]) i++; const t = clamp01((x - P[i][0]) / (P[i + 1][0] - P[i][0])), a = P[Math.max(0, i - 1)], b = P[i], c = P[i + 1], d = P[Math.min(P.length - 1, i + 2)], h = c[0] - b[0], m0 = (c[1] - a[1]) / (c[0] - a[0] || 1) * h, m1 = (d[1] - b[1]) / (d[0] - b[0] || 1) * h, t2 = t * t, t3 = t2 * t; return (2 * t3 - 3 * t2 + 1) * b[1] + (t3 - 2 * t2 + t) * m0 + (3 * t2 - 2 * t3) * c[1] + (t3 - t2) * m1; };
  function butterfly() {
    const g = new Geo(), r = new RNG(77), y = 0.17, fuzz = [0.12, 0.08, 0.05], bd = [0.035, 0.024, 0.018, 0.1];
    const th = Geo.sphere([0, y, 0.04], [0.055, 0.058, 0.1]), ab = t => [-0.03 - 0.42 * t, 0.04 * Math.pow(Math.sin(Math.PI * Math.pow(t * 0.94 + 0.04, 0.6)), 0.7), 0.042 * Math.pow(Math.sin(Math.PI * Math.pow(t * 0.94 + 0.04, 0.6)), 0.7), y - 0.05 * t * t];
    g.lathe(th, 6, 8, () => bd, [0, 0, 0, 0]); g.lathe(ab, 14, 8, t => (t * 7) % 1 > 0.7 ? [0.12, 0.09, 0.06, 0.1] : bd, [0, y, -0.03, 1]); g.ball([0, y + 0.012, 0.155], [0.038, 0.038, 0.034], 5, 8, bd, [0, y, 0.15, 2]);
    g.hair(th, 300, 0.034, 0.0026, () => fuzz, [0, 0, 0, 0], r); g.hair(ab, 110, 0.018, 0.0022, () => fuzz, [0, y, -0.03, 1], r, 0.02, 0.5);
    for (const s of [1, -1]) {
      g.ball([s * 0.028, y + 0.018, 0.168], [0.02, 0.025, 0.022], 5, 7, [0.05, 0.03, 0.02, 0.85], [0, y, 0.15, 2]);
      g.tube([[s * 0.014, y + 0.045, 0.175], [s * 0.09, y + 0.14, 0.31], [s * 0.16, y + 0.2, 0.44], [s * 0.18, y + 0.215, 0.475], [s * 0.19, y + 0.22, 0.495]], [0.0045, 0.004, 0.0045, 0.012, 0.006], 4, [0.03, 0.02, 0.015, 0.1], [s * 0.014, y + 0.045, 0.175, 4]);
      for (const L of [[0.07, 0.1, 0.12], [0.0, 0.14, -0.04]]) g.tube([[s * 0.03, y - 0.04, L[0]], [s * 0.08, y - 0.06, L[2] * 0.7 + L[0] * 0.3], [s * L[1], 0, L[2]]], [0.008, 0.006, 0.004], 4, bd, [s * 0.03, y - 0.04, L[0], 3]);
      const F = [[0, 0.96], [0.08, 1.02], [0.2, 0.95], [0.4, 0.82], [0.62, 0.75], [0.85, 0.7], [1, 0.6]], H = [[0, 0.42], [0.14, 0.6], [0.35, 0.72], [0.6, 0.74], [0.8, 0.64], [1, 0.46]], D = Math.PI / 180;
      g.wing(s, true, [0.02, y + 0.03, 0.025], 16 * D, -101 * D, a => spline(H, a) * (1 + 0.018 * Math.cos(a * TAU * 7)), 7, 28);
      g.wing(s, false, [0.02, y + 0.04, 0.06], 40 * D, -27 * D, a => spline(F, a) * (1 + 0.008 * Math.cos(a * TAU * 8)), 8, 18);
    }
    g.tube([[0, y - 0.02, 0.17], [0, y - 0.07, 0.2], [0, 0.01, 0.2]], [0.006, 0.005, 0.003], 4, bd, [0, y - 0.02, 0.17, 9]);
    return g.build();
  }
  function dragonfly() {
    const g = new Geo(), y = 0.12, A = [[0, 0.034], [0.06, 0.036], [0.2, 0.021], [0.55, 0.019], [0.8, 0.027], [0.93, 0.024], [1, 0.012]], tag = [1, 0, 0, 1.55], drk = [0, 0, 0, 1.5];   // w > 1 : rouge = part de la teinte propre à l'individu, vert = œil
    g.ball([0, y, 0.1], [0.068, 0.085, 0.125], 10, 12, (t, a) => Math.abs(Math.sin(a * 2 + t * 5)) < 0.28 ? drk : tag, [0, 0, 0, 0]);
    g.lathe(t => [0.0 - 0.7 * t, spline(A, t), spline(A, t) * 0.95, y + 0.012 - 0.03 * t * t], 44, 9, (t, a) => { const f = t * 9 % 1; return f > 0.84 || (Math.cos(a) > 0.8 && f > 0.35 && t < 0.75) ? drk : tag; }, [0, y, 0, 1]);
    g.ball([0, y + 0.005, 0.245], [0.05, 0.042, 0.035], 6, 8, [0.35, 0, 0, 1.4], [0, y, 0.22, 2]);
    for (const s of [1, -1]) {
      g.ball([s * 0.04, y + 0.018, 0.25], [0.046, 0.05, 0.05], 8, 10, [0.6, 1, 0, 1.95], [0, y, 0.22, 2]);
      for (const z of [0.2, 0.16, 0.11]) g.tube([[s * 0.03, y - 0.06, z], [s * 0.08, y - 0.085, z + 0.03], [s * 0.06, 0.0, z + 0.06]], [0.007, 0.006, 0.003], 4, DARK, [s * 0.03, y - 0.06, z, 3]);
    }
    return g.build();
  }

  const INSTANCE = /* glsl */`
attribute vec4 aCol, aK, iA, iF, iU, iP;   // iA : position, échelle ; iF : avant, angle d'aile ; iU : haut, vol 0..1 ; iP : teinte, graine, pollen, marche
vec3 rX(vec3 v,float a){ float c=cos(a),s=sin(a); return vec3(v.x,c*v.y-s*v.z,s*v.y+c*v.z); }
vec3 rY(vec3 v,float a){ float c=cos(a),s=sin(a); return vec3(c*v.x+s*v.z,v.y,-s*v.x+c*v.z); }
`;
  const INSECT_VS = INSTANCE + /* glsl */`
varying vec4 vCol; varying vec3 vN, vW; flat varying vec4 vI; flat varying float vId;
void main(){
  vec3 p=position, n=normal, q=aK.xyz; float id=aK.w, fly=iU.w, sd=iP.y*6.283; vec4 col=aCol;
  if(id>0.5&&id<1.5){ float a=0.055*sin(uTime*9.0+sd)*(1.0-0.7*fly)-0.13*fly; p=q+rX(p-q,a); n=rX(n,a); }        // l'abdomen respire
  else if(id>1.5&&id<2.5){ float a=0.12*sin(uTime*1.7+sd)*(1.0-fly); p=q+rY(rX(p-q,-0.1*(1.0-fly)),a); n=rY(n,a); }
  else if(id>2.5&&id<5.5&&!(id>3.5&&id<4.5)){                                                                // pattes et pelotes de pollen
    vec3 h=q; if(id>4.5){ h=aCol.xyz; p=q+(p-q)*iP.z; col=vec4(mix(vec3(0.55,0.24,0.012),vec3(0.60,0.36,0.05),iP.y),0.0); }
    float ph=h.z*31.0+(h.x>0.0?0.0:3.14), a=sin(iP.w+ph)*0.28*(1.0-fly); p=h+rY(p-h,a); p.y+=max(cos(iP.w+ph),0.0)*0.03*(1.0-fly)*step(p.y,h.y*0.6);
    p=h+rX(p-h,fly*1.0); p.x=h.x+(p.x-h.x)*(1.0-0.4*fly); n=rX(n,fly*1.0); }
  else if(id>3.5&&id<4.5){ float a=0.14*sin(uTime*2.6+sd+q.x*40.0)*(1.0-0.5*fly); p=q+rY(rX(p-q,a),a*0.7); }
  else if(id>5.5&&id<7.5){                                                                                    // ailes de papillon
    float fam=floor(iP.x*5.999); vec3 w=position; if(id>6.5&&fam>4.5){ float g=exp(-pow((aCol.y-0.66)/0.045,2.0)); w+=normalize(w+vec3(1e-4,0.0,0.0))*g*0.24*aCol.x*aCol.x*aCol.x; }
    float al=iF.w-(id>6.5?0.05:0.0)*fly+iP.w*aCol.x*aCol.x*0.45, c=cos(al), s=sin(al), cam=0.05*sin(aCol.x*3.14)*(1.0-aCol.y*0.6);
    p=q+vec3(aCol.z*(w.x*c-cam*s),w.x*s+cam*c,w.z); n=vec3(-aCol.z*s,c,0.0); }
  else if(id>8.5){ p.y=q.y+(p.y-q.y)*(1.0-fly)*(0.75+0.25*sin(uTime*4.0+sd)); }
  vec3 F=iF.xyz, U=iU.xyz, R=cross(U,F); vW=iA.xyz+(R*p.x+U*p.y+F*p.z)*iA.w; vN=R*n.x+U*n.y+F*n.z; vCol=col; vI=iP; vId=id;
  gl_Position=projectionMatrix*viewMatrix*vec4(vW,1.0);
}`;
  const INSECT_FS = /* glsl */`
varying vec4 vCol; varying vec3 vN, vW; flat varying vec4 vI; flat varying float vId;
float disc(vec2 p, vec2 c, float r, float s){ return 1.0-smoothstep(r-s,r+s,length(p-c)); }
/* motif d'une aile : r = de l'attache (0) au bord (1), a = du bord d'attaque au bord arrière. Six familles selon la teinte. */
vec3 wingPat(float fam, float hue, float r, float a, float hind, float top, float sd){
  float N=hind>0.5?7.0:8.0, an=a*N, cf=fract(an)-0.5, dv=abs(fract(an+0.5)-0.5)/N*r*1.4, m=1.0-r;
  float vein=(1.0-smoothstep(0.004,0.013,dv))*smoothstep(0.10,0.35,r); vec2 q=vec2(a*(hind>0.5?1.7:1.15)*max(r,0.3),r);   // repère à peu près isométrique
  vec2 c=vec2(cf/N*(hind>0.5?1.7:1.15)*r,r); float t=hue*0.9+0.1*sd; vec3 k; vec3 ink=vec3(0.018,0.013,0.012);
  if(fam<0.5){                                                       // piéride : craie, pointe sombre
    k=mix(vec3(0.80,0.81,0.74),vec3(0.84,0.76,0.52),t); if(hind<0.5){ k=mix(k,vec3(0.05,0.045,0.05),smoothstep(0.80,0.88,r+0.12*(0.35-a))*step(a,0.62)*(1.0-smoothstep(0.4,0.6,a))); k=mix(k,ink,disc(q,vec2(0.36,0.62),0.055,0.01)); }
    k*=1.0-0.35*(1.0-smoothstep(0.0,0.3,r)); if(top<0.5) k=mix(mix(k,vec3(0.62,0.62,0.30),0.6),vec3(0.22,0.25,0.13),(hind>0.5?0.75:0.25)*(1.0-smoothstep(0.01,0.045,dv))); }
  else if(fam<1.5){                                                  // citron ou aurore : jaune vif, pointe orange
    vec3 y=mix(vec3(0.80,0.62,0.05),vec3(0.62,0.70,0.12),t); k=y*(0.8+0.2*r); if(hind<0.5) k=mix(k,vec3(0.88,0.27,0.02),smoothstep(0.52,0.66,r)*(1.0-smoothstep(0.42,0.7,a))*step(0.45,sd));
    k=mix(k,vec3(0.85,0.25,0.02),disc(q,vec2(hind>0.5?0.42:0.3,0.5),0.035,0.012)); k=mix(k,ink,smoothstep(0.965,0.99,r)*0.6); if(top<0.5) k=mix(k*vec3(0.75,0.85,0.8),vec3(0.35,0.42,0.12),vein*0.5); }
  else if(fam<2.5){                                                  // orange nervuré de noir, marge pointée de blanc
    k=mix(vec3(0.82,0.24,0.015),vec3(0.75,0.36,0.03),t)*(0.85+0.25*r); if(top<0.5) k=mix(k,vec3(0.72,0.45,0.17),0.65); k=mix(k,ink,1.0-smoothstep(0.008,0.02,dv)*smoothstep(0.05,0.25,r));
    float mg=smoothstep(0.80,0.835,r+(hind<0.5?0.16*smoothstep(0.45,0.1,a):0.0)); k=mix(k,ink,mg); float w=max(disc(c,vec2(0.0,0.945),0.017,0.005),disc(c,vec2(0.0,0.885),0.013,0.005)); if(hind<0.5) w=max(w,disc(c,vec2(0.0,0.79),0.022,0.006)*step(a,0.38)); k=mix(k,vec3(0.86,0.84,0.78),w); }
  else if(fam<3.5){                                                  // azuré : bleu à reflets ; dessous beige à ocelles
    k=mix(vec3(0.08,0.24,0.62),vec3(0.22,0.18,0.60),t)*(0.75+0.45*r); k=mix(k,ink,smoothstep(0.88,0.95,r)); k=mix(k,ink,vein*0.35); k*=1.0-0.4*(1.0-smoothstep(0.0,0.25,r));
    if(top<0.5){ k=mix(vec3(0.52,0.46,0.36),vec3(0.32,0.42,0.55),1.0-smoothstep(0.0,0.35,r)); float o=min(length(c-vec2(0.0,0.66+0.05*sin(floor(an)*2.1))),length(c-vec2(0.0,0.40+0.03*sin(floor(an)*3.7)))); k=mix(k,vec3(0.8,0.78,0.72),1.0-smoothstep(0.036,0.044,o)); k=mix(k,ink,1.0-smoothstep(0.019,0.026,o)); k=mix(k,vec3(0.85,0.28,0.03),disc(c,vec2(0.0,0.865),0.032,0.008)); k=mix(k,ink,disc(c,vec2(0.0,0.905),0.018,0.006)); }
    k=mix(k,vec3(0.62,0.63,0.62),smoothstep(0.968,0.98,r)); }
  else if(fam<4.5){                                                  // paon du jour : rouge brique, quatre ocelles
    k=mix(vec3(0.42,0.055,0.018),vec3(0.50,0.11,0.02),t)*(0.7+0.4*r); k=mix(k,vec3(0.09,0.06,0.045),smoothstep(0.86,0.93,r)); vec2 e=hind>0.5?vec2(0.42,0.70):vec2(0.17,0.76); float d=length(q-e)*(hind>0.5?1.0:1.1);
    k=mix(k,vec3(0.72,0.56,0.28),1.0-smoothstep(0.175,0.19,d)); k=mix(k,ink,1.0-smoothstep(0.135,0.15,d)); k=mix(k,vec3(0.13,0.22,0.62),(1.0-smoothstep(0.085,0.10,d))*(0.55+0.45*step(0.5,fract(d*42.0)))); k=mix(k,vec3(0.6,0.62,0.8),disc(q,e+vec2(0.03,0.03),0.022,0.01));
    if(hind<0.5){ k=mix(k,ink,disc(q,vec2(0.14,0.46),0.06,0.012)); k=mix(k,vec3(0.7,0.5,0.2),disc(q,vec2(0.14,0.57),0.042,0.012)); } if(top<0.5) k=mix(vec3(0.03,0.022,0.018),vec3(0.075,0.055,0.04),0.5+0.5*sin(r*46.0+2.2*sin(a*9.0+r*5.0)+1.1*sin(a*31.0+r*13.0))); }
  else {                                                             // machaon : jaune paille, dessins noirs, bande bleue et œil rouge
    k=mix(vec3(0.82,0.62,0.18),vec3(0.80,0.70,0.36),t); k=mix(k,ink,1.0-smoothstep(0.009,0.018,dv)*smoothstep(0.02,0.2,r)); if(hind<0.5){ k=mix(k,ink,smoothstep(0.30,0.22,r)*0.9); k=mix(k,ink,step(a,0.4)*(1.0-smoothstep(0.026,0.034,abs(r-0.5)))); k=mix(k,ink,step(a,0.36)*(1.0-smoothstep(0.02,0.03,abs(r-0.64)))); }
    float b=smoothstep(0.735,0.76,r); k=mix(k,ink,b); k=mix(k,vec3(0.80,0.62,0.2),disc(c,vec2(0.0,0.93),0.03,0.006)); if(hind>0.5){ k=mix(k,vec3(0.10,0.22,0.62),b*disc(c,vec2(0.0,0.82),0.05,0.02)); k=mix(k,vec3(0.72,0.07,0.02),disc(q,vec2(0.93*1.7*0.7,0.72),0.085,0.012)); } if(top<0.5) k=mix(k,vec3(0.72,0.62,0.36),0.3); }
  return k;
}
void main(){
  vec3 V=normalize(cameraPosition-vW), N=normalize(vN), alb=clamp(vCol.rgb,0.0,1.0), tc=vec3(0.0); float gl=clamp(vCol.w,0.0,1.0), tr=0.0, ao=1.0;
  if(vId>5.5&&vId<7.5){
    float top=step(0.0,dot(N,V)), fam=floor(vI.x*5.999), hu=fract(vI.x*5.999); if(top<0.5) N=-N;
    alb=wingPat(fam,hu,alb.x,alb.y,vCol.w,top,vI.y); alb=pow(max(alb,0.0),vec3(1.18))*(fam<1.5?0.36:0.52)*(0.93+0.14*ggHash(floor(vec2(vCol.x*90.0,vCol.y*120.0))));
    if(fam>2.5&&fam<3.5&&top>0.5){ float f=pow(max(dot(N,V),0.0),1.5); alb*=0.5+0.5*f; alb.r*=0.6+0.9*(1.0-f); }
    tr=0.7; tc=alb*1.05; gl=0.04;
  } else {
    if(vCol.w<0.0){ tr=min(-vCol.w,1.0); tc=alb*1.5; }
    if(vCol.w>1.25){ vec3 t=vI.x<0.4?vec3(0.018,0.10,0.30):vI.x<0.7?vec3(0.02,0.14,0.05):vec3(0.27,0.022,0.01); alb=mix(mix(vec3(0.015,0.015,0.018),t,alb.r),vec3(0.10,0.05,0.025),alb.g*0.7); gl=min(vCol.w-1.0,1.0); }   // libellule
    ao=0.55+0.45*smoothstep(-0.8,0.3,N.y);
  }
  vec3 c=ggLight(alb,N,V,vW,tr,tc,ao,gl);
  if(uGene>0.0){ float l=dot(c,vec3(0.3,0.6,0.1)); c=mix(c,vec3(1.0,0.74,0.34)*(0.05+1.2*l),uGene*0.72); }
  gl_FragColor=vec4(ggFog(c,vW),1.0);
}`;

  /* Ailes translucides (abeille, bourdon, syrphe, libellule) : repliées au repos, éventail flou en vol. position = (long, large), aK = (côté, postérieure) */
  const MEMBRANE_VS = INSTANCE + /* glsl */`
varying vec4 vU; varying vec3 vW, vN; varying float vSh; flat varying vec4 vI;
const vec4 WR[4]=vec4[4](vec4(0.075,0.46,0.15,0.07),vec4(0.11,0.52,0.15,0.08),vec4(0.09,0.42,0.13,0.0),vec4(0.035,0.19,0.145,0.075));   // attache, écart avant-arrière
const vec4 WL[4]=vec4[4](vec4(0.68,0.23,0.46,0.16),vec4(0.76,0.27,0.52,0.19),vec4(0.80,0.27,0.0,0.0),vec4(0.56,0.125,0.53,0.155));    // longueur et largeur, avant puis arrière
void main(){
  int ty=int(iP.w+0.5); float s=aK.x, h=aK.y, u=position.x, v=position.y, fly=iU.w; bool drg=ty==3;
  vec3 root=WR[ty].xyz; root.x*=s; root.z-=h*WR[ty].w; float L=h>0.5?WL[ty].z:WL[ty].x, W=h>0.5?WL[ty].w:WL[ty].y;
  float pr=drg?pow(sin(3.1416*pow(u*0.94+0.03,0.72)),0.42):pow(sin(3.1416*pow(u*0.95+0.025,1.35)),0.62);
  float back=(ty==2?0.72:0.5)+0.16*h; vec3 d=drg?normalize(vec3(s,0.03,h>0.5?-0.10:0.10)):normalize(vec3(s*sin(back),-0.10,-cos(back)));   // au repos : ramenées sur le dos
  vec3 w=normalize(cross(d,vec3(0.0,1.0,0.0)))*s; vec3 rest=root+d*u*L+w*(v-0.5)*W*pr+vec3(0.0,0.02*h,0.0);
  float f=mix(-0.75,1.1,v), amp=drg?0.72:1.0; f*=amp; vec3 q=normalize(vec3(0.0,0.86,drg?0.1:-0.5)); vec3 df=normalize(vec3(s*cos(f),0.0,h>0.5?-0.22:0.10)+q*sin(f)); vec3 fan=root+df*u*L;
  vec3 p=mix(rest,fan,smoothstep(0.0,1.0,fly)), n=normalize(mix(vec3(0.0,1.0,0.0),cross(q,df)*s,fly));
  vec3 F=iF.xyz, U=iU.xyz, R=cross(U,F); vW=iA.xyz+(R*p.x+U*p.y+F*p.z)*iA.w; vN=R*n.x+U*n.y+F*n.z; vU=vec4(u,v,h,fly); vI=iP; vSh=fnShadow(vW);
  gl_Position=projectionMatrix*viewMatrix*vec4(vW,1.0); if(L<=0.0) gl_Position=vec4(2.0,2.0,2.0,1.0);
}`;
  const MEMBRANE_FS = /* glsl */`
varying vec4 vU; varying vec3 vW, vN; varying float vSh; flat varying vec4 vI;
void main(){
  float u=vU.x, v=vU.y, fly=vU.w; vec3 V=normalize(cameraPosition-vW), N=normalize(vN); if(dot(N,V)<0.0) N=-N; bool drg=vI.w>2.5;
  // au repos : membrane nervurée
  float nv=drg?11.0:4.0, a1=abs(fract(v*nv+0.25*sin(u*7.0))-0.5)/nv, a2=drg?abs(fract(u*22.0+floor(v*nv)*0.5)-0.5)/22.0:abs(fract(u*4.0+v*1.3)-0.5)/4.0;
  float vein=max(1.0-smoothstep(0.006,0.02,a1),(1.0-smoothstep(0.004,0.012,a2))*0.7*step(0.25,u)); vein=max(vein,1.0-smoothstep(0.02,0.05,1.0-v));
  float pt=drg?step(0.84,u)*step(u,0.91)*step(0.72,v):0.0;
  // en vol : flou de battement, plus dense aux deux bouts de la course, avec quelques ailes fantômes
  float e=2.0*v-1.0, dens=0.30/sqrt(max(1.0-e*e,0.03)), g=0.0; for(int i=0;i<3;i++){ float x=sin(uTime*(drg?71.0:133.0)+vI.y*40.0+vU.z*(drg?1.6:0.2)+float(i)*0.9)*0.48+0.5; g+=exp(-pow((v-x)/0.045,2.0))*(0.5-0.12*float(i)); }
  float rim=smoothstep(0.0,0.12,u)*(1.0-smoothstep(0.86,1.0,u));
  float aRest=0.20+0.55*vein+0.7*pt, aFly=(0.16*dens+0.42*g)*rim*(0.35+0.65*u); float a=mix(aRest,aFly,fly);
  vec3 H=normalize(V+uSunDir); float sp=pow(max(abs(dot(N,H)),0.0),60.0); vec3 iris=0.5+0.5*cos(6.283*(dot(N,V)*1.6+u*0.7+vec3(0.0,0.33,0.67)));
  vec3 base=mix(vec3(0.42,0.36,0.26),vec3(0.05,0.035,0.02),vein*0.85*(1.0-fly)); base=mix(base,vec3(0.02),pt*(1.0-fly));
  vec3 c=base*(uSunCol*clamp(vSh,0.0,1.0)*0.42+mix(uGroundCol,uSkyCol,0.6)*0.9)+(iris*0.35+0.65)*(uSunCol*clamp(vSh,0.0,1.0)*sp*1.6+uSkyCol*0.07)*(1.0-0.6*fly);
  if(uGene>0.0) c=mix(c,vec3(1.0,0.74,0.34)*dot(c,vec3(0.33)),uGene*0.7); a=clamp(a+sp*0.35*clamp(vSh,0.0,1.0)*(1.0-fly),0.0,0.92);
  gl_FragColor=vec4(ggFog(c,vW),a);
}`;

  /* =====================================================================
     Oiseaux. Unité = longueur du corps, avant = +z.
     aB = (pièce, …) : 0 corps (angle, z), 1 aile (envergure, corde, côté), 2 queue (large, long), 3 bec, 4 œil, 5 patte
     Espèces : 0 rouge-gorge, 1 mésange bleue, 2 merle, 3 hirondelle, 4 étourneau, 5 oie
     ===================================================================== */
  function birdGeo() {
    const g = new Geo(), R = [[0, 0.028], [0.05, 0.07], [0.12, 0.1], [0.19, 0.106], [0.27, 0.1], [0.36, 0.116], [0.5, 0.146], [0.66, 0.14], [0.79, 0.1], [0.9, 0.06], [1, 0.03]], C = [[0, 0.05], [0.15, 0.062], [0.3, 0.04], [0.5, 0], [0.8, 0.0], [1, 0.03]];
    const body = t => [0.4 - 0.7 * t, spline(R, t) * 0.95, spline(R, t), spline(C, t)];
    g.lathe(body, 22, 14, (t, a) => [a > Math.PI ? TAU - a : a, 0.4 - 0.7 * t, 0, 0], [0, 0, 0, 0]);
    g.lathe(t => [0.385 + 0.105 * t, 0.026 * (1 - t) + 0.002, 0.03 * Math.pow(1 - t, 0.8) + 0.002, 0.048 - 0.012 * t], 4, 6, () => [0, 0, 0, 0], [0, 0, 0, 3]);
    for (const s of [1, -1]) { g.ball([s * 0.083, 0.082, 0.325], [0.014, 0.019, 0.019], 5, 7, [0, 0, 0, 0], [0, 0, 0, 4]); g.tube([[s * 0.045, -0.1, -0.02], [s * 0.05, -0.15, -0.045], [s * 0.05, -0.205, -0.01], [s * 0.05, -0.21, 0.05]], [0.014, 0.007, 0.006, 0.004], 4, [0, 0, 0, 0], [0, 0, 0, 5]); }
    const grid = (nu, nv, part, side) => { const b = g.p.length / 3; for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) g.vert(i / nu, j / nv, 0, 0, 1, 0, [i / nu, j / nv, side, 0], [0, 0, 0, part]); for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) { const q = b + i * (nv + 1) + j; g.i.push(q, q + 1, q + nv + 1, q + 1, q + nv + 2, q + nv + 1); } };
    grid(14, 4, 1, 1); grid(14, 4, 1, -1); grid(8, 4, 2, 0); return g.build();
  }
  const BIRD_VS = /* glsl */`
attribute vec4 aCol, aK, iA, iF, iU, iP;   // iA : position, échelle ; iF : avant, angle du bras ; iU : haut, repli (1 ailes fermées, 2 perché) ; iP : espèce, angle de la main, tête lacet, tête tangage
varying vec3 vN, vW, vL; varying vec4 vC; flat varying vec2 vS; varying float vSh;
const vec4 SP[6]=vec4[6](vec4(0.74,0.40,0.05,0.0),vec4(0.74,0.42,0.12,0.0),vec4(0.80,0.40,-0.15,0.0),vec4(1.02,0.30,1.0,0.0),vec4(0.88,0.36,0.0,0.0),vec4(0.98,0.33,-0.1,1.0));   // demi-envergure, corde, fourche, cou
float rb(float z){ return 0.146-0.31*max(z-0.05,0.0)-0.116*smoothstep(-0.02,-0.33,z); }   // rayon du corps, pour y plaquer l'aile pliée
void main(){
  int sp=int(iP.x+0.5); float part=aK.w, fold=min(iU.w,1.0), perch=clamp(iU.w-1.0,0.0,1.0); vec4 S=SP[sp]; vec3 p=position, n=normal;
  if(part>0.5&&part<1.5){
    float s=aCol.x, c=aCol.y, sd=aCol.z, H=S.x, wr=0.42*H, X=s*H, o=max(s-0.42,0.0)/0.58, pt=sp==3?1.0:sp==4||sp==5?0.6:0.2;
    float ch=S.y*mix(1.0-0.75*pow(s,4.0),1.0-0.92*pow(s,1.5),pt), le=0.17+0.09*sin(min(s/0.42,1.0)*1.57)-(0.10+0.32*pt)*pow(o,1.5), a1=iF.w, a2=a1+iP.y;
    float x=X<wr?X*cos(a1):wr*cos(a1)+(X-wr)*cos(a2), y=X<wr?X*sin(a1):wr*sin(a1)+(X-wr)*sin(a2);
    vec3 op=vec3(sd*(0.05+x),0.055+y+0.035*sin(c*3.14)*(1.0-s),le-c*ch);
    float zf=0.14-s*0.54-c*0.05*(1.0-s), an=mix(0.28,mix(1.75,0.95,s),c), r=rb(zf)+0.007+0.004*sin(c*3.14); vec3 cl=vec3(sd*sin(an)*r*0.97,cos(an)*r+0.004+0.02*smoothstep(0.02,0.14,zf),zf);
    p=mix(op,cl,fold); n=normalize(mix(vec3(0.0,1.0,0.0),vec3(sd*sin(an),cos(an),0.0),fold));
  } else if(part>1.5&&part<2.5){
    float x=aCol.x*2.0-1.0, t=aCol.y, sprd=mix(0.62,0.16,fold); float len=0.30*(1.0+S.z*(sp==3?1.1*pow(abs(x),2.2)-0.25:-0.12*abs(x))); p=vec3(x*(0.035+t*len*sprd*0.55),0.03-0.006*abs(x)-t*0.02,-0.235-t*len); n=vec3(x*0.3,1.0,0.0);
  } else if(part>4.5) { p.y=-0.1+(p.y+0.1)*perch; if(perch<0.01) p=vec3(0.0); }
  if(S.w>0.0&&part<4.5&&!(part>0.5&&part<2.5)){ float w=smoothstep(0.14,0.30,p.z); p.z+=w*0.30; p.xy*=mix(1.0,0.55,smoothstep(0.1,0.22,position.z)*(1.0-smoothstep(0.36,0.40,position.z)*0.0)); p.y+=w*0.015; }
  else if(part<0.5||(part>2.5&&part<4.5)){ float w=smoothstep(0.17,0.29,p.z), cy=cos(iP.z*w), sy=sin(iP.z*w), cx=cos(iP.w*w), sx=sin(iP.w*w); vec3 q=vec3(0.0,0.05,0.2), v=p-q; v=vec3(v.x,cx*v.y-sx*v.z,sx*v.y+cx*v.z); n=vec3(n.x,cx*n.y-sx*n.z,sx*n.y+cx*n.z); p=q+vec3(cy*v.x+sy*v.z,v.y,-sy*v.x+cy*v.z); n=vec3(cy*n.x+sy*n.z,n.y,-sy*n.x+cy*n.z); }
  vec3 F=iF.xyz, U=iU.xyz, R=cross(U,F); vW=iA.xyz+(R*p.x+U*p.y+F*p.z)*iA.w; vN=R*n.x+U*n.y+F*n.z; vL=position; vC=vec4(aCol.xyz,fold); vS=vec2(iP.x,part); vSh=fnShadow(vW+vec3(0.0,0.05,0.0));
  gl_Position=projectionMatrix*viewMatrix*vec4(vW,1.0);
}`;
  const BIRD_FS = /* glsl */`
varying vec3 vN, vW, vL; varying vec4 vC; flat varying vec2 vS; varying float vSh;
void main(){
  float sp=floor(vS.x+0.5), part=vS.y; vec3 V=normalize(cameraPosition-vW), N=normalize(vN), k=vec3(0.03); float gl=0.05;
  vec3 back,belly,brst,wing,cap; float z=vC.y, a=clamp(vC.x,0.0,PI), dn=a/PI;                // dn : 0 dos, 1 ventre
  if(sp<0.5){ back=vec3(0.105,0.075,0.038); belly=vec3(0.50,0.46,0.38); brst=vec3(0.40,0.10,0.014); wing=back*0.85; cap=back; }
  else if(sp<1.5){ back=vec3(0.13,0.17,0.055); belly=vec3(0.66,0.50,0.07); brst=belly; wing=vec3(0.07,0.15,0.34); cap=vec3(0.05,0.14,0.42); }
  else if(sp<2.5){ back=belly=brst=wing=cap=vec3(0.012,0.011,0.011); gl=0.25; }
  else if(sp<3.5){ back=cap=vec3(0.014,0.022,0.07); belly=vec3(0.52,0.45,0.36); brst=belly; wing=vec3(0.016,0.018,0.03); gl=0.3; }
  else if(sp<4.5){ back=belly=brst=cap=vec3(0.02,0.022,0.02); wing=vec3(0.03,0.024,0.018); gl=0.3; }
  else { back=vec3(0.13,0.105,0.08); belly=vec3(0.42,0.39,0.34); brst=vec3(0.22,0.18,0.14); wing=vec3(0.12,0.10,0.08); cap=vec3(0.14,0.11,0.08); }
  float n=ggNoise(vec2(z*2.3+a*0.4,a*0.9+z)).g;
  if(part<0.5){
    float d=dn+(n-0.5)*0.12; k=mix(back,belly,smoothstep(0.44,0.58,d));
    if(sp<0.5){ float f=smoothstep(0.02,0.07,z)*smoothstep(0.30,0.36,d+0.35*smoothstep(0.26,0.36,z)-0.05); k=mix(k,brst,f); }
    else if(sp<1.5){ if(z>0.19){ k=mix(vec3(0.72,0.72,0.70),cap,1.0-smoothstep(0.22,0.26,d)); k=mix(k,vec3(0.02,0.03,0.07),(1.0-smoothstep(0.016,0.028,abs(d-0.37)))*step(0.2,z)); k=mix(k,vec3(0.02,0.03,0.08),max(smoothstep(0.78,0.84,d),1.0-smoothstep(0.198,0.215,z))); } }
    else if(sp>2.5&&sp<3.5){ k=mix(k,vec3(0.30,0.06,0.015),smoothstep(0.22,0.25,z)*smoothstep(0.5,0.58,d)); k=mix(k,back,(1.0-smoothstep(0.02,0.035,abs(z-0.195)))*smoothstep(0.5,0.58,d)); }
    else if(sp>4.5) k=mix(k,vec3(0.5,0.49,0.46),smoothstep(-0.13,-0.19,z)*smoothstep(0.38,0.5,d));
    else if(sp>3.5) k+=vec3(0.22,0.19,0.13)*step(0.80,ggNoise(vec2(a*0.9,z*3.2)).a)*0.5;
    k*=0.82+0.36*ggNoise(vec2(z*9.0,a*1.3)).r;
  } else if(part<1.5){
    float s=vC.x, c=vC.y; float fz=fract(s*17.0), cut=s>0.40?1.0-0.10*(1.0-smoothstep(0.0,0.35,min(fz,1.0-fz)))-(sp>4.5?0.1*step(0.5,s):0.0):1.0; if(c>cut&&vC.w<0.5) discard;
    k=wing*(0.9+0.35*smoothstep(0.35,0.6,c)*(fz*0.5)); if(sp<1.5) k=mix(k,sp<0.5?vec3(0.22,0.15,0.07):vec3(0.62,0.64,0.62),(1.0-smoothstep(0.02,0.035,abs(c-0.52)))*step(s,0.5)); k*=1.0-0.5*(1.0-smoothstep(0.0,0.07,fz))*step(0.45,c);
    vec3 G=normalize(cross(dFdx(vW),dFdy(vW))); if(dot(G,V)<0.0) G=-G; N=normalize(mix(N*sign(dot(N,V)+1e-4),G,0.6)); if(N.y<0.0) k=mix(k,vec3(dot(k,vec3(0.4)))+0.05,sp>1.5&&sp<2.5?0.05:0.35);
  } else if(part<2.5){ float x=abs(vC.x*2.0-1.0); k=sp<0.5?vec3(0.16,0.07,0.025):wing; k*=0.8+0.4*fract(x*4.0); if(dot(N,V)<0.0) N=-N; if(sp>4.5) k=mix(vec3(0.5,0.49,0.46),vec3(0.07,0.055,0.045),smoothstep(0.42,0.48,vC.y)*(1.0-smoothstep(0.84,0.90,vC.y))); }
  else if(part<3.5){ k=sp>1.5&&sp<2.5?vec3(0.75,0.27,0.015):sp>4.5?vec3(0.6,0.22,0.04):vec3(0.035,0.03,0.025); gl=0.35; }
  else if(part<4.5){ k=vec3(0.01); gl=0.95; }
  else k=sp>4.5?vec3(0.5,0.2,0.05):vec3(0.10,0.05,0.03);
  vec3 c=fnLight(k,N,V,clamp(vSh,0.0,1.0),part>0.5&&part<2.5?0.35:0.0); if(gl>0.0){ vec3 H=normalize(V+uSunDir); c+=(uSunCol*clamp(vSh,0.0,1.0)*pow(max(dot(N,H),0.0),mix(14.0,120.0,gl))*(0.25+gl)+uSkyCol*0.35)*gl*(0.05+0.4*pow(1.0-max(dot(N,V),0.0),4.0)); }
  gl_FragColor=ggFinish(c,vW);
}`;

  /* =====================================================================
     Particules à trajectoire en forme close : frottement linéaire, donc
     p(t) = p0 + v0·e + chute·(t − e), avec e = (1 − exp(−k t)) / k
     ===================================================================== */
  /* Objets fins et mats : 0 feuille, 1 pétale, 2 éclat de bois, 3 motte de terre, 4 graine */
  const FLAKE_VS = /* glsl */`
attribute vec4 iA, iB, iC, iD, iE, iG;   // iA : départ, naissance ; iB : vitesse, vie ; iC : couleur, type ; iD : taille, graine, largeur, lobes+pointe ; iE : k, chute, atterrissage, hauteur au sol ; iG : dérive xz, vrille, balancement
uniform vec4 uPond;                       // centre xz, rayon, niveau de l'eau
varying vec3 vN, vW, vC; varying vec2 vU; flat varying vec4 vS; varying float vSh;
void main(){
  float t=uTime-iA.w; if(t<0.0||t>iB.w){ gl_Position=vec4(2.0,2.0,2.0,1.0); return; }
  float ty=iC.w, tt=min(t,iE.z), e=(1.0-exp(-iE.x*tt))/iE.x, g=tt-e, sd=iD.y*6.283; vec3 p=iA.xyz+iB.xyz*e+vec3(iG.x,-iE.y,iG.y)*g;
  float land=smoothstep(iE.z-0.3,iE.z,t), air=smoothstep(0.0,0.9,tt)*(1.0-land*0.0), om=2.3+iD.y*1.6, sw=sin(om*tt+sd), sa=sd*3.0+tt*iG.z*0.35; vec2 dir=vec2(cos(sa),sin(sa));
  p.xz+=dir*sw*iG.w*air; p.y+=(sw*sw-0.5)*iG.w*0.45*air*(1.0-land);                 // balancement d'une feuille qui glisse sur l'air
  float gy=ggHeight(p.xz), wet=0.0, rest=iE.w; if(distance(p.xz,uPond.xy)<uPond.z&&gy<uPond.w){ gy=uPond.w; wet=1.0; rest=0.004; p.xz+=uWind.xy*uWind.z*0.06*max(t-iE.z,0.0); p.y+=0.0; gy+=0.004*sin(uTime*1.7+p.x*3.0+p.z*2.0); }
  p.y=mix(max(p.y,gy+rest),gy+rest,land);
  float s=iD.x*smoothstep(0.0,0.18,t+0.05)*(1.0-smoothstep(iB.w-1.2,iB.w,t)); float u=uv.y, v=uv.x-0.5;
  vec3 q; float curl; if(ty<1.5){ float w=iD.z; curl=(ty<0.5?0.5:0.9)*(0.4+iD.y*0.9); u=ty<0.5?mix(-0.22,1.0,u):u; float b=(u-0.45); q=vec3(v*w,curl*(b*b*0.55+v*v*w*w*1.2),b); } else q=vec3(v*iD.z,(uv.x*uv.y-0.25)*0.25*iD.z,u-0.5);
  vec3 n=normalize(vec3(-2.4*v*iD.z*curl,1.0,-1.1*(u-0.45)*curl)); if(ty>1.5) n=vec3(0.0,1.0,0.0);
  // orientation : bascule dans le sens du balancement, tournoie, puis se couche au sol
  float tilt=(1.0-land)*(ty<1.5?cos(om*tt+sd)*1.05:tt*iG.z*2.0), roll=(1.0-land)*(ty<1.5?0.5*sin(om*0.63*tt+sd*2.0)+(iD.y>0.7?tt*iG.z*2.2:0.0):tt*iG.z*3.1)+land*(iD.y-0.5)*0.7*(1.0-wet), yaw=sd*2.0+tt*iG.z;
  mat2 A=ggRot(roll), B=ggRot(tilt), C=ggRot(yaw); q*=s; q.xy=A*q.xy; n.xy=A*n.xy; q.yz=B*q.yz; n.yz=B*n.yz; q.xz=C*q.xz; n.xz=C*n.xz;
  vW=p+q; vN=n; vU=vec2(uv.x-0.5,u); vC=iC.rgb; vS=vec4(ty,iD.w,iD.z,iD.y); vSh=fnShadow(p+vec3(0.0,0.03,0.0)); gl_Position=projectionMatrix*viewMatrix*vec4(vW,1.0);
}`;
  const FLAKE_FS = /* glsl */`
varying vec3 vN, vW, vC; varying vec2 vU; flat varying vec4 vS; varying float vSh;
void main(){
  float u=vU.y, v=abs(vU.x)*2.0, ty=vS.x, tr=0.0; vec3 k=vC;
  if(ty<0.5){ float lob=floor(vS.y), tip=fract(vS.y)/0.9, w;
    if(u<0.0) w=0.045/max(vS.z,0.08); else { w=pow(sin(PI*pow(clamp(u,0.0,1.0),mix(0.62,0.80,tip))),mix(0.55,1.1,tip)); if(lob>0.5) w*=0.50+0.50*pow(abs(cos(PI*u*lob*0.5)),0.8); }
    if(v>w) discard; float md=(1.0-smoothstep(0.02,0.07,v*vS.z)), sv=1.0-smoothstep(0.0,0.16,abs(fract(u*7.0-v*vS.z*1.6)-0.5)*2.0-0.02); k*=0.86+0.26*ggNoise(vec2(u*0.7+vS.w*7.0,vU.x*0.6)).g; k=mix(k,k*1.45+0.015,max(md*0.55,sv*0.22)); k*=mix(1.0,0.65,smoothstep(0.7,1.0,v/w)*vS.w); k=mix(vec3(dot(k,vec3(0.25,0.6,0.15))),k,0.76); tr=0.62; }
  else if(ty<1.5){ float no=fract(vS.y)/0.9, tip=floor(vS.y)*0.1, w=max(pow(sin(PI*pow(clamp(u,0.0,1.0),mix(0.62,0.86,tip))),mix(0.55,1.15,tip)),0.12*(1.0-u)); if(v>w||u>1.0-no*0.3*(1.0-v)) discard; k*=0.90+0.10*u; k=mix(k,k*0.86,(1.0-smoothstep(0.0,0.25,abs(fract(vU.x*7.0)-0.5)))*0.5); tr=0.85; }
  else if(ty<2.5) k*=0.75+0.5*ggNoise(vec2(vU.x*0.4+vS.w,u*0.06)).g; else if(ty<3.5){ if(length(vec2(vU.x*2.0,u*2.0-1.0))>0.75+0.25*ggNoise(vec2(vU.x,u)*0.3+vS.w).r) discard; } else if(length(vec2(vU.x*2.0,u*2.0-1.0))>1.0) discard;
  vec3 V=normalize(cameraPosition-vW), N=normalize(vN); if(dot(N,V)<0.0) N=-N;
  vec3 c=fnLight(k,N,V,clamp(vSh,0.0,1.0),tr); gl_FragColor=ggFinish(c,vW);
}`;
  /* Flocons de lumière, panneaux face à l'œil (couleurs prémultipliées) : 0 goutte, 1 poussière, 2 pollen, 3 étincelle, 4 aigrette en voyage */
  const SOFT_VS = /* glsl */`
attribute vec4 iA, iB, iC, iD;           // iA : départ, naissance ; iB : vitesse (ou arrivée), vie ; iC : couleur, type ; iD : taille, graine, k, chute
uniform float uPx; varying vec2 vU; varying vec4 vC; flat varying vec2 vS; varying vec3 vW; varying float vSh;
void main(){
  float t=uTime-iA.w; if(t<0.0||t>iB.w){ gl_Position=vec4(2.0,2.0,2.0,1.0); return; }
  float ty=iC.w, q=t/iB.w, e=(1.0-exp(-iD.z*t))/iD.z, g=t-e, s=iD.x, al=1.0, sd=iD.y*6.283; vec2 c=position.xy; vec3 p, X, Y; vec3 cr=vec3(viewMatrix[0][0],viewMatrix[1][0],viewMatrix[2][0]), cu=vec3(viewMatrix[0][1],viewMatrix[1][1],viewMatrix[2][1]);
  if(ty>3.5){ float k=q*q*(3.0-2.0*q)*0.35+q*0.65; vec3 d=iB.xyz-iA.xyz; p=iA.xyz+d*k; float L=length(d.xz), up=min(0.5+L*0.09,3.5); p.y+=sin(PI*pow(q,0.8))*up; float w=min(1.0,min(t,iB.w-t)*0.6)*(0.10+0.02*L); p+=vec3(sin(t*0.9+sd),0.6*sin(t*1.3+sd*2.0),cos(t*0.8+sd*3.0))*w; p.y=max(p.y,ggHeight(p.xz)+0.03);
    X=normalize(cr+cu*0.35*sin(t*1.1+sd)); Y=normalize(cross(normalize(cameraPosition-p),X)); al=smoothstep(0.0,0.04,q)*(1.0-smoothstep(0.94,1.0,q)); s=max(s,distance(cameraPosition,p)*uPx*1.6); }
  else { float dr=ty<0.5?0.25:ty<1.5?1.1:0.8; p=iA.xyz+iB.xyz*e+vec3(uWind.x*uWind.z*dr,-iD.w,uWind.y*uWind.z*dr)*g; X=cr; Y=cu;
    if(ty<0.5){ vec3 v=iB.xyz*exp(-iD.z*t)+vec3(0.0,-iD.w,0.0)*(1.0-exp(-iD.z*t)), D=normalize(cameraPosition-p); float sp=length(v); Y=v/max(sp,1e-3); X=normalize(cross(Y,D)+vec3(1e-4)); float w=max(s,distance(cameraPosition,p)*uPx*0.9); al=min(1.0,s/w*1.5); X*=w; Y*=max(w,min(sp*0.0075,0.035)); s=1.0; }
    else if(ty<1.5){ s*=0.45+1.5*sqrt(q); float a=sd+t*0.25*(iD.y-0.5); c=ggRot(a)*c; al=smoothstep(0.0,0.08,q)*pow(1.0-q,1.6); p.y=max(p.y,ggHeight(p.xz)+s*0.25); }
    else if(ty<2.5){ p+=vec3(sin(t*1.7+sd),sin(t*2.1+sd*2.0)*0.6,cos(t*1.5+sd))*0.05*t; s=max(s,distance(cameraPosition,p)*uPx*0.9); al=smoothstep(0.0,0.05,q)*(1.0-smoothstep(0.6,1.0,q)); }
    else { p+=vec3(sin(t*3.0+sd),sin(t*2.3+sd*2.0),cos(t*2.7+sd))*0.06*t; s*=(0.35+0.65*abs(sin(t*9.0+sd*4.0)))*(1.0-q*0.5); al=smoothstep(0.0,0.04,q)*(1.0-smoothstep(0.5,1.0,q)); } }
  vW=p+(X*c.x+Y*c.y)*s; vU=position.xy; vC=vec4(iC.rgb,al); vS=vec2(ty,iD.y); vSh=fnShadow(p); gl_Position=projectionMatrix*viewMatrix*vec4(vW,1.0);
}`;
  const SOFT_FS = /* glsl */`
varying vec2 vU; varying vec4 vC; flat varying vec2 vS; varying vec3 vW; varying float vSh;
void main(){
  float r=length(vU), ty=vS.x, a=0.0, add=0.0; vec3 V=normalize(cameraPosition-vW), c, amb=mix(uGroundCol,uSkyCol,0.7); float ph=pow(max(dot(V,-uSunDir),0.0),6.0); if(r>1.0) discard;
  if(ty<0.5){ a=(1.0-smoothstep(0.55,1.0,r))*0.55; float hl=1.0-smoothstep(0.0,0.5,length(vU-vec2(-0.25,0.35))); c=mix(uFogCol,uSkyCol,0.5)*0.75*vC.rgb+hl*(uSkyCol*0.8+uSunCol*0.5*clamp(vSh,0.0,1.0))+uSunCol*ph*clamp(vSh,0.0,1.0)*0.6; }
  else if(ty<1.5){ float n=ggNoise(vU*0.11+vS.y*7.0+vec2(0.0,uTime*0.01)).g; a=(1.0-smoothstep(0.1,1.0,r))*smoothstep(0.25,0.8,n+0.25*(1.0-r))*0.42*smoothstep(-0.02,0.30,vW.y-ggHeight(vW.xz)); c=vC.rgb*(uSunCol*clamp(vSh,0.0,1.0)*(0.55+ph*0.9)+amb); }
  else if(ty<2.5){ a=(1.0-smoothstep(0.3,1.0,r))*0.85; add=0.35; c=vC.rgb*(uSunCol*clamp(vSh,0.0,1.0)*(0.5+ph*1.8)+amb*0.9); }
  else if(ty<3.5){ vec3 h=0.5+0.5*cos(6.283*(vS.y*1.7+uTime*0.6+vec3(0.0,0.33,0.67))); float st=max(exp(-abs(vU.x)*14.0-abs(vU.y)*2.5),exp(-abs(vU.y)*14.0-abs(vU.x)*2.5)); a=(exp(-r*r*14.0)*1.6+st*0.8)*(1.0-smoothstep(0.7,1.0,r)); add=1.0; c=mix(h,vec3(1.0),0.25)*vC.rgb*3.2; }
  else { // aigrette : parasol de soies au-dessus de l'akène
    vec2 q=vU-vec2(0.0,-0.15); float an=atan(q.x,q.y), rr=length(q), hw=1.05; float sil=(1.0-smoothstep(0.10,0.45,abs(fract(an*4.6+0.5)-0.5)*2.0*rr))*step(abs(an),hw)*(1.0-smoothstep(0.80,0.95,rr)); float tuft=smoothstep(0.35,0.85,rr)*step(abs(an),hw)*(1.0-smoothstep(0.85,1.0,rr))*0.35;
    float stalk=(1.0-smoothstep(0.012,0.035,abs(vU.x)))*step(vU.y,-0.12)*step(-0.78,vU.y), seed=1.0-smoothstep(0.7,1.0,length((vU-vec2(0.0,-0.82))*vec2(15.0,6.5))); a=clamp(sil*0.75+tuft+stalk*0.8+seed,0.0,1.0); c=mix(vec3(0.85,0.85,0.80),vC.rgb*0.35,max(seed,stalk*0.6))*(uSunCol*clamp(vSh,0.0,1.0)*(0.42+ph*1.4)+amb*0.9); }
  a*=vC.a*(1.0-uGene*0.94); c=ggFog(c,vW); gl_FragColor=vec4(c*a,a*(1.0-add));
}`;

  /* --- nuées qui suivent la caméra : position repliée dans une boîte, aucune écriture par image --- */
  const RAIN_VS = WRAP + /* glsl */`
attribute vec4 aR; uniform vec3 uOff, uVel; uniform float uAmt; varying vec2 vU; varying float vA; varying vec3 vW;
void main(){
  vec3 B=vec3(24.0,13.0,24.0), p=fnWrap(aR.xyz*B+uOff,B), d=normalize(uVel), D=normalize(cameraPosition-p); float L=distance(cameraPosition,p), w=max(0.0011,L*uPx*0.62), len=0.26+0.30*aR.w; vec3 X=normalize(cross(d,D)+1e-5);
  p+=X*position.x*w+d*position.y*len*0.5; vW=p; vU=position.xy; vA=fnEdge(p,B)*min(1.0,0.0011/w*2.0+0.30)*smoothstep(0.5,2.2,L)*step(max(ggHeight(p.xz)-0.05,-90.0),p.y)*uAmt; gl_Position=projectionMatrix*viewMatrix*vec4(p,1.0);
}`;
  const RAIN_FS = /* glsl */`
varying vec2 vU; varying float vA; varying vec3 vW;
void main(){ float a=max(1.0-vU.x*vU.x,0.0)*smoothstep(-1.0,-0.4,-vU.y)*(1.0-smoothstep(0.5,1.0,-vU.y))*vA*0.66*(1.0-uGene*0.8); float ph=pow(max(dot(normalize(vW-cameraPosition),uSunDir),0.0),4.0); vec3 c=mix(uSkyCol,uFogCol,0.45)*1.12+uSunCol*(0.06+0.25*ph); gl_FragColor=vec4(c*a,a); }`;
  const SPLASH_VS = WRAP + /* glsl */`
attribute vec4 aR; uniform vec4 uPond; uniform float uAmt; varying vec2 vU; varying vec3 vK;
void main(){
  float per=0.30+0.22*aR.w, ph=uTime/per+aR.z*7.0, id=floor(ph), t=fract(ph); vec3 h=ggHash3(id*0.713+aR.x*91.0+aR.y*37.0), B=vec3(17.0,30.0,17.0); vec3 p=fnWrap(vec3(h.x*17.0,0.0,h.y*17.0),B); float gy=ggHeight(p.xz), wet=0.0; if(distance(p.xz,uPond.xy)<uPond.z&&gy<uPond.w){ gy=uPond.w; wet=1.0; }
  float s=0.026+0.022*h.z; vec3 X=normalize(vec3(viewMatrix[0][0],0.0,viewMatrix[2][0])); p.y=gy+(wet>0.5?0.0:0.03+0.05*h.z);   // la mare dessine déjà ses ronds
  p+=X*position.x*s*1.5+vec3(0.0,(position.y*0.5+0.5)*s*1.7,0.0); vec2 e=abs(p.xz-uCtr.xz)/8.5; vK=vec3(t,h.z,uAmt*(1.0-smoothstep(0.35,1.0,max(e.x,e.y)))*step(aR.w,uAmt*1.3)); vU=position.xy; gl_Position=projectionMatrix*viewMatrix*vec4(p,1.0);
}`;
  const SPLASH_FS = /* glsl */`
varying vec2 vU; varying vec3 vK;
void main(){ float t=vK.x, y=vU.y*0.5+0.5, a=(1.0-smoothstep(0.0,0.35+0.6*t,length(vec2(vU.x,y*1.8))))*0.34*(1.0-t);
  for(int i=0;i<4;i++){ float k=float(i), h=fract(vK.y*(7.3+k*5.1)+k*0.37), vx=(h-0.5)*2.2, vy=2.2+1.1*fract(h*9.7); vec2 q=vec2(vx*t*0.8,vy*t-3.1*t*t), d=vec2(vU.x,y)-q; a=max(a,(1.0-smoothstep(0.015,0.07,length(d*vec2(1.0,0.5))))*0.7*step(0.0,q.y)); }
  a*=vK.z*(1.0-t*t)*0.55*(1.0-uGene*0.85); if(a<0.01) discard; vec3 c=mix(uSkyCol,uFogCol,0.5)*0.85+uSunCol*0.05; gl_FragColor=vec4(c*a,a); }`;
  const SNOW_VS = WRAP + /* glsl */`
attribute vec4 aR; uniform vec3 uOff; uniform float uAmt; varying vec2 vU; varying vec2 vA; varying vec3 vW;
void main(){
  float far=step(0.62,aR.w), f=(44.0+floor(fract(aR.w*17.0)*41.0))/64.0; vec3 B=far>0.5?vec3(46.0,16.0,46.0):vec3(13.0,8.0,13.0), h=aR.xyz*B, o=uOff*f; float a=aR.w*57.0;
  vec3 p=h+o+vec3(sin(uTime*0.7+a)+0.4*sin(uTime*1.9+a*2.0),0.0,cos(uTime*0.6+a*1.7))*0.16; p=fnWrap(p,B); float L=distance(cameraPosition,p), s=mix(0.0055,0.0145,pow(fract(aR.w*31.0),1.6))*(far>0.5?2.0:1.0), w=max(s,L*uPx*1.0);
  vA=vec2(fnEdge(p,B)*min(1.0,(s*s)/(w*w)*1.2)*smoothstep(0.2,0.7,L)*step(ggHeight(p.xz)-0.02,p.y)*step(fract(aR.w*7.3),0.25+uAmt),fract(aR.w*13.0)); vec3 cr=vec3(viewMatrix[0][0],viewMatrix[1][0],viewMatrix[2][0]), cu=vec3(viewMatrix[0][1],viewMatrix[1][1],viewMatrix[2][1]); vec2 c=ggRot(uTime*(vA.y-0.5)*1.4+a)*position.xy;
  p+=(cr*c.x+cu*c.y)*w*1.35; vW=p; vU=position.xy; gl_Position=projectionMatrix*viewMatrix*vec4(p,1.0);
}`;
  const SNOW_FS = /* glsl */`
varying vec2 vU; varying vec2 vA; varying vec3 vW; uniform float uAmt;
void main(){ float r=length(vU), an=atan(vU.y,vU.x); r/=0.72+0.28*cos(an*(vA.y>0.5?3.0:5.0)+vA.y*9.0)*0.35; float a=(1.0-smoothstep(0.25,1.0,r))*vA.x*0.92*min(1.0,uAmt*3.0)*(1.0-uGene*0.8); if(a<0.004) discard; vec3 c=mix(uSkyCol,uFogCol,0.35)*1.45+uSunCol*0.32; gl_FragColor=vec4(ggFog(c,vW)*a,a); }`;
  /* Poussières et pollen en suspension : ne se voient que dans le soleil, surtout à contre-jour */
  const MOTE_VS = WRAP + /* glsl */`
attribute vec4 aR; uniform vec3 uOff; uniform float uAmt; varying vec2 vU; varying vec4 vC;
void main(){
  vec3 B=vec3(11.0,5.5,11.0); float a=aR.w*61.0; vec3 p=aR.xyz*B+uOff+vec3(sin(uTime*0.23+a),0.55*sin(uTime*0.31+a*2.0),cos(uTime*0.19+a*1.4))*0.45; p=fnWrap(p,B); float L=distance(cameraPosition,p), s=mix(0.0012,0.0032,fract(aR.w*31.0)), w=max(s,L*uPx*0.8);
  float up=p.y-ggHeight(p.xz), sun=fnShadow(p), ph=pow(max(dot(normalize(p-cameraPosition),uSunDir),0.0),3.0), tw=0.55+0.45*sin(uTime*(1.0+aR.w*2.0)+a*3.0); float k=sun*(0.10+1.3*ph)*tw*fnEdge(p,B)*min(1.0,(s*s)/(w*w)*2.0)*smoothstep(0.25,0.8,L)*smoothstep(0.02,0.2,up)*uAmt*(1.0-uGene);
  vC=vec4(uSunCol*mix(vec3(1.0,0.72,0.28),vec3(1.0,0.93,0.8),fract(aR.w*5.0))*k,0.0); vec3 cr=vec3(viewMatrix[0][0],viewMatrix[1][0],viewMatrix[2][0]), cu=vec3(viewMatrix[0][1],viewMatrix[1][1],viewMatrix[2][1]); p+=(cr*position.x+cu*position.y)*w; vU=position.xy; gl_Position=k>0.002?projectionMatrix*viewMatrix*vec4(p,1.0):vec4(2.0,2.0,2.0,1.0);
}`;
  const MOTE_FS = /* glsl */`varying vec2 vU; varying vec4 vC; void main(){ float r=length(vU), a=exp(-r*r*3.0)*(1.0-smoothstep(0.8,1.0,r)); gl_FragColor=vec4(vC.rgb*a*0.55,0.0); }`;
  /* Lucioles : chacune dérive autour de son coin d'herbe et appelle à son rythme */
  const FLY_VS = WRAP + /* glsl */`
attribute vec4 aR; uniform float uAmt; varying vec2 vU; varying float vK;
void main(){
  vec3 B=vec3(46.0,40.0,46.0); float a=aR.w*47.0; vec3 p=fnWrap(vec3(aR.x*46.0,0.0,aR.y*46.0),B); vec2 dr=vec2(sin(uTime*0.21+a)+0.5*sin(uTime*0.53+a*2.3),cos(uTime*0.17+a*1.3)+0.5*cos(uTime*0.47+a)); p.xz+=dr*1.1; p.y=ggHeight(p.xz)+0.25+1.5*aR.z*aR.z+0.22*sin(uTime*0.6+a*3.0);
  float per=2.6+2.8*fract(aR.w*9.0), t=fract(uTime/per+aR.w*13.0)*per, on=smoothstep(0.0,0.22,t)*(1.0-smoothstep(0.55,1.35,t)), L=distance(cameraPosition,p); vec2 e=abs(p.xz-uCtr.xz)/23.0;
  vK=(on+0.015)*uAmt*(1.0-smoothstep(0.75,1.0,max(e.x,e.y)))*smoothstep(0.2,0.6,L)*(1.0-0.6*uGene)*step(max(abs(p.x),abs(p.z)),62.0); float w=0.085+L*0.004; vec3 cr=vec3(viewMatrix[0][0],viewMatrix[1][0],viewMatrix[2][0]), cu=vec3(viewMatrix[0][1],viewMatrix[1][1],viewMatrix[2][1]); p+=(cr*position.x+cu*position.y)*w; vU=position.xy; gl_Position=vK>0.001?projectionMatrix*viewMatrix*vec4(p,1.0):vec4(2.0,2.0,2.0,1.0);
}`;
  const FLY_FS = /* glsl */`varying vec2 vU; varying float vK; uniform float uGlow; void main(){ float r=length(vU); if(r>1.0) discard; float core=exp(-r*r*160.0)*7.0, halo=exp(-r*r*7.0)*0.16*(1.0-smoothstep(0.6,1.0,r)); gl_FragColor=vec4((vec3(0.95,1.0,0.55)*core+vec3(0.55,0.95,0.12)*halo)*vK*uGlow,0.0); }`;
  /* Brume rampante : grands voiles au ras du sol, fondus dans le relief */
  const MIST_VS = WRAP + /* glsl */`
attribute vec4 aR; uniform vec3 uOff; varying vec2 vU; varying vec3 vW; flat varying vec2 vS; varying float vA;
void main(){
  vec3 B=vec3(96.0,60.0,96.0), p=fnWrap(vec3(aR.x*96.0+uOff.x*(0.6+0.0*aR.w),0.0,aR.y*96.0+uOff.z*0.6),B); float gy=ggHeight(p.xz), L=distance(uCam.xz,p.xz); vec2 to=normalize(uCam.xz-p.xz+1e-3); vec3 X=vec3(-to.y,0.0,to.x); float w=9.0+7.0*aR.w, h=1.5+1.9*aR.z;
  vec2 e=abs(p.xz-uCtr.xz)/48.0; vA=smoothstep(4.0,12.0,L)*(1.0-smoothstep(0.75,1.0,max(e.x,e.y)))*(1.0-smoothstep(54.0,62.0,max(abs(p.x),abs(p.z)))); p+=X*position.x*w; p.y=gy-0.9+(position.y*0.5+0.5)*(h+0.9); vW=p; vU=position.xy; vS=aR.zw; gl_Position=projectionMatrix*viewMatrix*vec4(p,1.0);
}`;
  const MIST_FS = /* glsl */`
varying vec2 vU; varying vec3 vW; flat varying vec2 vS; varying float vA; uniform vec3 uOff; uniform float uAmt;
void main(){
  float h=vW.y-ggHeight(vW.xz); vec2 q=(vW.xz-uOff.xz*0.6)*0.021; float n=ggNoise(vec2(q.x+q.y*0.7+vS.x*3.0,h*0.055+uTime*0.0035+vS.y*5.0)).g, n2=ggNoise(vec2(q.x*3.1-q.y*2.0,h*0.17-uTime*0.006+vS.x)).g;
  float a=smoothstep(0.0,0.7,h)*(1.0-smoothstep(0.35,1.0,vU.y*0.5+0.5))*(1.0-smoothstep(0.25,1.0,abs(vU.x)))*smoothstep(0.28,0.78,n*0.7+n2*0.42)*vA*uAmt*0.55*(1.0-uGene); if(a<0.003) discard;
  float s=pow(max(dot(normalize(vW-cameraPosition),uSunDir),0.0),5.0); vec3 c=mix(uFogCol,uFogSun,s*0.8)*1.03; gl_FragColor=vec4(c*a,a);
}`;

  /* =====================================================================
     Réserve de particules : anneau préalloué, envoi partiel vers le GPU
     ===================================================================== */
  class Pool {
    constructor(scene, base, names, max, mat, order) {
      this.S = names.length * 4; this.max = this.cap = max; this.a = new Float32Array(max * this.S); this.head = 0; this.used = 0; this.n = 0; this.last = -1; this.start = 0;
      this.buf = new T3.InstancedInterleavedBuffer(this.a, this.S, 1); this.buf.setUsage(T3.DynamicDrawUsage); this.r = [{ start: 0, count: 0 }, { start: 0, count: 0 }];
      const g = this.geo = new T3.InstancedBufferGeometry(); g.index = base.index; for (const k in base.attributes) g.setAttribute(k, base.attributes[k]);
      names.forEach((n, i) => g.setAttribute(n, new T3.InterleavedBufferAttribute(this.buf, 4, i * 4))); g.instanceCount = 0;
      this.mesh = new T3.Mesh(g, mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = order; this.mesh.visible = false; scene.add(this.mesh);
    }
    // place pour une particule qui s'éteindra à l'instant `end` ; renvoie son décalage dans le tableau
    slot(end) { const i = this.head; this.head = i + 1 >= this.cap ? 0 : i + 1; if (this.n < this.cap) this.n++; if (i >= this.used) this.used = i + 1; if (end > this.last) this.last = end; return i * this.S; }
    flush(now) {
      const h = this.head, b = this.buf, S = this.S;
      if (this.n) {
        b.updateRanges.length = 0; let s = this.start; if (s >= this.cap) s = 0;
        if (this.n >= this.cap) { this.r[0].start = 0; this.r[0].count = this.cap * S; b.updateRanges.push(this.r[0]); }
        else if (h > s) { this.r[0].start = s * S; this.r[0].count = (h - s) * S; b.updateRanges.push(this.r[0]); }
        else { this.r[0].start = 0; this.r[0].count = h * S; this.r[1].start = s * S; this.r[1].count = (this.cap - s) * S; if (h) b.updateRanges.push(this.r[0]); b.updateRanges.push(this.r[1]); }
        b.needsUpdate = true; this.start = h; this.n = 0;
      }
      this.mesh.visible = now < this.last; this.geo.instanceCount = this.used; if (!this.mesh.visible) { this.used = 0; this.head = this.start = 0; }
    }
  }
  // tampon d'instances réécrit à chaque image (insectes, oiseaux)
  class Crowd {
    constructor(scene, geo, max, mat, order) {
      this.max = max; this.n = 0; this.a = new Float32Array(max * 16); this.buf = new T3.InstancedInterleavedBuffer(this.a, 16, 1); this.buf.setUsage(T3.DynamicDrawUsage); this.r = { start: 0, count: 0 };
      ['iA', 'iF', 'iU', 'iP'].forEach((k, i) => geo.setAttribute(k, new T3.InterleavedBufferAttribute(this.buf, 4, i * 4))); geo.instanceCount = 0; this.geo = geo;
      this.mesh = new T3.Mesh(geo, mat); this.mesh.frustumCulled = false; this.mesh.visible = false; this.mesh.renderOrder = order || 0; scene.add(this.mesh);
    }
    put(b, scale, wing, p0, p1, p2, p3) {
      if (this.n >= this.max) return; const a = this.a; let o = this.n++ * 16;
      a[o++] = b.x; a[o++] = b.y; a[o++] = b.z; a[o++] = scale; a[o++] = b.fx; a[o++] = b.fy; a[o++] = b.fz; a[o++] = wing; a[o++] = b.ux; a[o++] = b.uy; a[o++] = b.uz; a[o++] = b.fly; a[o++] = p0; a[o++] = p1; a[o++] = p2; a[o] = p3;
    }
    flush() { const n = this.n; this.mesh.visible = n > 0; this.geo.instanceCount = n; if (n) { this.r.start = 0; this.r.count = n * 16; this.buf.updateRanges.length = 0; this.buf.updateRanges.push(this.r); this.buf.needsUpdate = true; } this.n = 0; }
  }

  /* =====================================================================
     Caractères : taille réelle un peu généreuse (m), vitesses (m/s), temps de pose (s)
     ===================================================================== */
  const KIND = {
    abeille:  { ix: 0, len: 0.0195, v: 2.7, acc: 4.5, wob: 0.75, wf: 1.0, alt: 0.55, stay: [2.5, 6.5], hover: 0.9, buzz: 1 },
    bourdon:  { ix: 1, len: 0.0265, v: 2.2, acc: 3.2, wob: 0.5,  wf: 0.7, alt: 0.6,  stay: [2, 5],     hover: 0.6, buzz: 1 },
    syrphe:   { ix: 2, len: 0.0165, v: 3.6, acc: 9,   wob: 0.18, wf: 0.5, alt: 0.45, stay: [2, 5],     hover: 2.6, buzz: 1 },
    papillon: { ix: 3, len: 0.045,  v: 1.45, acc: 3,  wob: 1.15, wf: 1.0, alt: 0.8,  stay: [5, 14],    hover: 0,   buzz: 0 },
  };
  const newBody = () => ({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, fx: 0, fy: 0, fz: 1, ux: 0, uy: 1, uz: 0, fly: 1 });
  // redresse le repère (avant, haut) vers une consigne, sans à-coup
  function aim(b, fx, fy, fz, ux, uy, uz, k) {
    let l = Math.hypot(fx, fy, fz); if (l > 1e-5) { b.fx += (fx / l - b.fx) * k; b.fy += (fy / l - b.fy) * k; b.fz += (fz / l - b.fz) * k; } l = Math.hypot(b.fx, b.fy, b.fz); if (l < 1e-3) { b.fx = 1; b.fy = b.fz = 0; l = 1; } b.fx /= l; b.fy /= l; b.fz /= l;
    b.ux += (ux - b.ux) * k; b.uy += (uy - b.uy) * k; b.uz += (uz - b.uz) * k; const d = b.ux * b.fx + b.uy * b.fy + b.uz * b.fz; b.ux -= d * b.fx; b.uy -= d * b.fy; b.uz -= d * b.fz; l = Math.hypot(b.ux, b.uy, b.uz);
    if (l < 1e-3) { b.ux = b.fy; b.uy = b.fz; b.uz = -b.fx; const e = b.ux * b.fx + b.uy * b.fy + b.uz * b.fz; b.ux -= e * b.fx; b.uy -= e * b.fy; b.uz -= e * b.fz; l = Math.hypot(b.ux, b.uy, b.uz) || 1; } b.ux /= l; b.uy /= l; b.uz /= l;
  }
  const wob = (t, s) => Math.sin(t * 1.31 + s) * 0.6 + Math.sin(t * 2.63 + s * 1.7) * 0.4 + Math.sin(t * 5.1 + s * 2.9) * 0.22;

  class Fauna {
    constructor(game) {
      this.game = game; const gfx = this.gfx = game.gfx, sc = gfx.scene, W = game.world, P = CFG.POND;
      this.now = 0; this._gust = 0; this.bugs = []; this.byBug = new Map(); this.stamp = 0; this.nearestInsect = { dist: 1e9, type: null, x: 0, y: 0, z: 0, flying: 0 }; this._nd = 1e9;
      this.noise = gfx.noiseTex.image.data; this._v = [0, 0, 0]; this._sway = [0, 0, 0]; this._d = [0, 0, 0]; this._n = [0, 0, 0]; this._c = [0, 0, 0]; this._fwd = new T3.Vector3();
      this.u = { uCtr: { value: new T3.Vector3() }, uPx: { value: 0.0012 }, uPond: { value: new T3.Vector4(P.x, P.z, P.r * 1.3, GG.terrain.waterLevel) } };
      const L = o => gfx.material(Object.assign({}, o, { vertex: LIB + o.vertex, fragment: LIB + o.fragment, uniforms: Object.assign({}, this.u, o.uniforms) }));
      const soft = o => { const m = L(Object.assign({ transparent: true, side: T3.DoubleSide }, o)); m.premultipliedAlpha = true; return m; };

      /* insectes */
      const mi = gfx.material({ vertex: INSECT_VS, fragment: INSECT_FS, side: T3.DoubleSide }); this.matInsect = mi;
      this.near = ['abeille', 'bourdon', 'syrphe'].map(k => new Crowd(sc, hymenoptera(k, true), 40, mi)); this.far = ['abeille', 'bourdon', 'syrphe'].map(k => new Crowd(sc, hymenoptera(k, false), 80, mi));
      this.flies = new Crowd(sc, butterfly(), 80, mi); this.drag = new Crowd(sc, dragonfly(), 8, mi); gfx.addCaster(this.flies.mesh, gfx.depthMaterial(mi), 1);
      const wg = new Geo(); for (const s of [1, -1]) for (const h of [0, 1]) { const b = wg.p.length / 3; for (let i = 0; i <= 6; i++) for (let j = 0; j <= 7; j++) wg.vert(i / 6, j / 7, 0, 0, 1, 0, [0, 0, 0, 0], [s, h, 0, 0]); for (let i = 0; i < 6; i++) for (let j = 0; j < 7; j++) { const q = b + i * 8 + j; wg.i.push(q, q + 1, q + 8, q + 1, q + 9, q + 8); } }
      this.membranes = new Crowd(sc, wg.build(), 96, L({ vertex: MEMBRANE_VS, fragment: MEMBRANE_FS, side: T3.DoubleSide, transparent: true }), 6);
      this.dragons = Array.from({ length: 6 }, (_, i) => Object.assign(newBody(), { i, on: false, vis: 0, t: rr(0, 3), tx: P.x, ty: 0, tz: P.z, hue: rnd(), seed: rnd(), cap: rr(0, TAU) }));

      /* oiseaux */
      this.birdCrowd = new Crowd(sc, birdGeo(), 26, L({ vertex: BIRD_VS, fragment: BIRD_FS, side: T3.DoubleSide }));
      this.birds = Array.from({ length: 26 }, (_, i) => Object.assign(newBody(), { i, on: false, sp: 0, mode: 0, scale: 0.2, ph: rnd() * 9, a1: 0, a2: 0, fold: 0, hy: 0, hp: 0, hyT: 0, t: 0, gl: 0, ox: 0, oy: 0, oz: 0, seed: rnd() * 99, tx: 0, ty: 0, tz: 0, tree: null, topo: 0, sing: 0 }));
      this.flockT = rr(6, 16); this.perchT = rr(3, 9);

      /* particules */
      const quad = new T3.PlaneGeometry(2, 2), leaf = new T3.PlaneGeometry(1, 1, 2, 4);
      this.flakes = new Pool(sc, leaf, ['iA', 'iB', 'iC', 'iD', 'iE', 'iG'], 2200, L({ vertex: FLAKE_VS, fragment: FLAKE_FS, side: T3.DoubleSide }), 0);
      this.softs = new Pool(sc, quad, ['iA', 'iB', 'iC', 'iD'], 1500, soft({ vertex: 'attribute float aNil;\n' + SOFT_VS, fragment: SOFT_FS }), 9);
      const N = 6000, rand = new Float32Array(N * 4), rg = new RNG(2024); for (let i = 0; i < N * 4; i++) rand[i] = rg.next(); const aR = new T3.InstancedBufferAttribute(rand, 4);
      const cloud = (vs, fs, un, order) => { const g = new T3.InstancedBufferGeometry(); g.index = quad.index; g.setAttribute('position', quad.attributes.position); g.setAttribute('aR', aR); g.instanceCount = 0; const u = Object.assign({ uAmt: { value: 0 }, uOff: { value: new T3.Vector3() } }, un), m = new T3.Mesh(g, soft({ vertex: vs, fragment: fs, uniforms: u })); m.frustumCulled = false; m.visible = false; m.renderOrder = order; sc.add(m); return { mesh: m, geo: g, u }; };
      this.rain = cloud(RAIN_VS, RAIN_FS, { uVel: { value: new T3.Vector3(0, -9, 0) } }, 12); this.splash = cloud(SPLASH_VS, SPLASH_FS, null, 11); this.snow = cloud(SNOW_VS, SNOW_FS, null, 12);
      this.motes = cloud(MOTE_VS, MOTE_FS, null, 10); this.glow = cloud(FLY_VS, FLY_FS, { uGlow: { value: 1 } }, 10); this.mist = cloud(MIST_VS, MIST_FS, null, 8);

      this.fallMem = new Map(); this.quota = { seed: 20, visit: 6, fall: 200 };
      this._quality(); this._events(); void W;
    }

    _quality() {
      const q = this.gfx.quality, d = clamp(q.grass, 0.35, 1.4); this.dens = d; this.lod = q.lod || 1;
      this.flakes.cap = Math.round(this.flakes.max * clamp(d * 0.75, 0.35, 1)); this.softs.cap = Math.round(this.softs.max * clamp(d * 0.8, 0.4, 1));
      for (const p of [this.flakes, this.softs]) { p.head = p.start = Math.min(p.head, p.cap - 1); p.used = Math.min(p.used, p.cap); p.n = 0; }
      this.count = { rain: Math.min(6000, Math.round(5000 * d)), splash: Math.round(900 * d), snow: Math.min(6000, Math.round(4600 * d)), motes: Math.round(620 * d), glow: Math.round(140 * Math.min(1.2, d + 0.25)), mist: Math.round(30 * Math.min(1.25, d + 0.2)) };
    }
    _events() {
      GG.on('quality', () => this._quality());
      GG.on('seed:release', e => this._seed(e));
      GG.on('branch:fall', (tree, segs, why) => this._branch(tree, segs, why));
      GG.on('tree:toppled', t => this._topple(t));
      GG.on('insect:visit', (ins, plant) => { const b = ins && this.byBug.get(ins.id); if (b && plant) b.pol = Math.min(1, b.pol + 0.35); });
    }

    /* ---------- vent côté processeur : même formule que ggSway ---------- */
    _noiseR(u, v) {
      const D = this.noise; u = u * 256 - 0.5; v = v * 256 - 0.5; const x = Math.floor(u), y = Math.floor(v), fx = u - x, fy = v - y, a = (y & 255) * 256, b = ((y + 1) & 255) * 256, i = x & 255, j = (x + 1) & 255;
      return ((D[(a + i) * 4] * (1 - fx) + D[(a + j) * 4] * fx) * (1 - fy) + (D[(b + i) * 4] * (1 - fx) + D[(b + j) * 4] * fx) * fy) / 255;
    }
    _gustAt(x, z) { const w = this.gfx.u.uWind.value, o = this.gfx.u.uWindOff.value, n = this._noiseR((x - o.x) * 0.0085, (z - o.y) * 0.0085); return this._gust = w.z * (0.3 + 1.5 * n * n); }
    sway(x, z, flex, ph, out) {
      const w = this.gfx.u.uWind.value, t = this.now, g = this._gustAt(x, z), q = (x * w.x + z * w.y) * 0.45;
      const o = Math.sin(t * 1.55 + ph - q) * 0.5 + Math.sin(t * 3.1 + ph * 1.7 - q * 1.6) * 0.22, s = Math.sin(t * 2.1 + ph * 2.3) * 0.28, a = g * flex;
      out[0] = (w.x * (0.75 + o) - w.y * s) * a; out[1] = -0.22 * a * (0.75 + o); out[2] = (w.y * (0.75 + o) + w.x * s) * a; return out;
    }

    /* =====================================================================
       Insectes de la simulation
       ===================================================================== */
    _newBug(ins) {
      const T = KIND[ins.type] || KIND.abeille, b = Object.assign(newBody(), { ins, T, id: ins.id, seed: GG.hash01(ins.id, 5), s2: GG.hash01(ins.id, 9) * TAU, h0: -1, hue: 0, st: HID, t: 0, ft: 0, vis: 0, mark: 0, lost: false,
        plant: null, pid: null, seg: null, head: 0, hop: 0, hx: 0, hy: 0, hz: 0, sx: 0, sy: 0, sz: 0, gx: 0, gy: 0, gz: 0, gux: 0, guy: 1, guz: 0, gfx: 0, gfy: 0, gfz: 1, th: rnd() * TAU, rho: rr(0.2, 0.5), crawl: 0, walk: 0, pol: ins.pollen && ins.pollen.length ? 0.7 : 0, size: rr(0.92, 1.08), flap: rnd() * 6, wing: 1.4, bend: 0, glide: 0, open: 0, dist: 0 });
      this._look(b); this.bugs.push(b); this.byBug.set(ins.id, b);
      if (ins.active !== false && this._goal(b)) { this._pose(b); b.vis = 1; if (rnd() < 0.75) { this._snap(b); b.st = SIT; b.t = rr(0.5, T.stay[1]); b.fly = 0; } else { b.x = b.gx + rr(-3, 3); b.z = b.gz + rr(-3, 3); b.y = GG.terrain.surface(b.x, b.z) + rr(0.7, 1.4); b.st = FLY; } }   // au chargement, le pré est déjà peuplé
      return b;
    }
    // livrée : la famille d'ailes vient de l'individu et de son goût, la nuance de sa teinte ; change avec la génération
    _look(b) { const h = b.ins.hue === undefined ? GG.hash01(b.id, 3) : b.ins.hue; b.h0 = b.ins.hue; const q = h * 7.3 + GG.hash01(b.id, 3) * 6, n = Math.floor(q) % 6, t = h * 3.7; b.hue = (n + clamp(t - Math.floor(t), 0.02, 0.98)) / 5.999; }
    _snap(b) { b.x = b.gx; b.y = b.gy; b.z = b.gz; b.ux = b.gux; b.uy = b.guy; b.uz = b.guz; b.fx = b.gfx; b.fy = b.gfy; b.fz = b.gfz; b.vx = b.vy = b.vz = 0; }
    // lit la fleur visée par la simulation ; faux si elle n'existe plus
    _goal(b) {
      const i = b.ins, p = i.plantId === null || i.plantId === undefined ? null : this.game.world.byId(i.plantId); b.pid = i.plantId; b.seg = i.seg || null; b.head = i.head | 0; b.hop = 0; b.plant = p && !p.gone && !p.dead && !p.dying ? p : null; b.rho = rr(0.12, 0.45); b.th = rnd() * TAU; return !!b.plant;
    }
    /* Où et comment se poser : écrit la position (g), le haut (gu) et l'avant (gf) voulus */
    _pose(b) {
      const p = b.plant, v = this._v, d = this._d;
      if (p.kind === 'T') {
        const segs = p.segs; let s = b.seg; if (!s || !s.p1 || s.tree !== p) s = segs[Math.floor(b.seed * segs.length)] || segs[0]; if (!s) return;
        const a = b.th, r = 0.02 + s.r1; if (b.fs !== s) { b.fs = s; b.fb = this._flex(s, 1); } v[0] = s.p1[0]; v[1] = s.p1[1]; v[2] = s.p1[2]; this._vent(p, v, b.fb); b.gx = v[0] + Math.cos(a) * r; b.gy = v[1] + 0.01; b.gz = v[2] + Math.sin(a) * r;
        b.gux = Math.cos(a) * 0.5; b.guy = 0.86; b.guz = Math.sin(a) * 0.5; b.gfx = -Math.sin(a); b.gfy = 0.1; b.gfz = Math.cos(a); return;
      }
      const H = p.plan.heads, h = H[(b.head + b.hop) % H.length], ph = p.ph; this._head(p, h, v, d);
      const ax = d[0], ay = d[1], az = d[2], R = this._flowerR(p, h), cup = ph.petalCup * Math.PI / 180 * clamp01(p.open * 1.2);
      const e = GG.V.perp(d, Math.abs(ay) < 0.9 ? UP : EX, this._n), qx = ay * e[2] - az * e[1], qy = az * e[0] - ax * e[2], qz = ax * e[1] - ay * e[0], C = Math.cos(b.th), S = Math.sin(b.th);
      const rx = e[0] * C + qx * S, ry = e[1] * C + qy * S, rz = e[2] * C + qz * S, tx = qx * C - e[0] * S, ty = qy * C - e[1] * S, tz = qz * C - e[2] * S;   // radial et tangent sur la corolle
      if (cup > 0.8) {                                     // corolle en cloche : accroché au bord, tête vers le cœur
        const k = R * Math.sin(cup) * 0.95, o = R * Math.cos(cup) * 0.75 + 0.002; b.gx = v[0] + ax * k + rx * o; b.gy = v[1] + ay * k + ry * o; b.gz = v[2] + az * k + rz * o;
        b.gux = rx * 0.45 + ax * 0.75; b.guy = ry * 0.45 + ay * 0.75; b.guz = rz * 0.45 + az * 0.75; b.gfx = -rx * 0.8 - ax * 0.45; b.gfy = -ry * 0.8 - ay * 0.45; b.gfz = -rz * 0.8 - az * 0.45; return;
      }
      const big = b.T.ix === 3, ro = R * b.rho * (big ? 0.7 : 1), k = R * (0.05 + 0.16 * ph.centerShape * ph.centerSize * 2.5 * (1 - b.rho)) + Math.max(0, Math.tan(Math.max(cup, 0))) * ro * 0.8; b.gx = v[0] + ax * k + rx * ro; b.gy = v[1] + ay * k + ry * ro; b.gz = v[2] + az * k + rz * ro;
      const lean = big && ay < 0.4 ? 0.6 : 0; b.gux = ax; b.guy = ay + lean; b.guz = az; b.gfx = tx * 0.8 - rx * 0.5; b.gfy = ty * 0.8 - ry * 0.5; b.gfz = tz * 0.8 - rz * 0.5;
    }
    _flowerR(p, h) { return p.ph.flowerSize * h.size * p.scale * GG.herbScale(p.g) * (0.35 + 0.65 * clamp01(p.open)); }
    /* Tête de fleur dans le vent : position (o) et axe (a), avec le même cintrage que le shader des fleurs (plant et turn dans herbs-gfx.js) */
    _head(p, h, o, a) {
      const k = GG.herbScale(p.g) * p.scale, up = lerp(0.22, 1, smooth(0.1, 0.62, p.g)) * (1 - 0.6 * smooth(0.45, 1, p.wither)), H = Math.max(Math.max(0.03, p.plan.height) * k * up, 0.004), w = this.sway(p.x, p.z, lerp(0.2, 0.5, smooth(0.05, 0.9, H)) * (1 - 0.5 * p.wither), p.swayPhase, this._sway), vg = 1 - clamp01(p.health);
      const m = 1.55 * p.wither * p.wither + 0.28 * vg + 0.16 * this.gfx.u.uSnow.value + 0.03, wx = w[0] + Math.cos(p.swayPhase * 5) * m, wz = w[2] + Math.sin(p.swayPhase * 5) * m, ang = Math.hypot(wx, wz), dx = wx / Math.max(ang, 1e-5), dz = wz / Math.max(ang, 1e-5), c = Math.cos(p.rot), s = Math.sin(p.rot);
      const px = (h.p[0] * c - h.p[2] * s) * k, py = h.p[1] * k * up, pz = (h.p[0] * s + h.p[2] * c) * k, y = Math.max(py, 0), th = (ang + this._gust * 0.1 * Math.sin(this.now * 3.3 + p.swayPhase * 3 + px * 23 + pz * 31)) * Math.min(y / H, 1.15), ct = Math.cos(th), st = Math.sin(th), A = Math.abs(th) > 1e-3 ? st / th : 1, B = Math.abs(th) > 1e-3 ? (1 - ct) / th : th * 0.5, u = px * dx + pz * dz, q = y * B + u * ct - u;
      o[0] = p.x + px + dx * q; o[1] = p.y + y * A - u * st; o[2] = p.z + pz + dz * q;
      const ax = h.axis[0] * c - h.axis[2] * s, ay = h.axis[1], az = h.axis[0] * s + h.axis[2] * c, v = ax * dx + az * dz, r = v * ct + ay * st - v; a[0] = ax + dx * r; a[1] = ay * ct - v * st; a[2] = az + dz * r; GG.V.norm(a); return o;
    }
    // souplesse accumulée du tronc jusqu'au point t du tronçon (voir _write dans trees-gfx.js)
    _flex(s, t) { let b = 0, k = t; for (let q = s; q; q = q.parent) { b += k * Math.max(q.len, 1e-3) * 0.085 * Math.min(1, 0.0042 / Math.max((q.r0 + q.r1) * 0.5, 1e-4)) * (1 + 0.8 * Math.max(0, -q.ph.tropism)); k = 1; } return b; }
    // le vent sur un point de l'arbre : même formule que vent() dans trees-gfx.js ; déplace v
    _vent(t, v, b) {
      const w = this.gfx.u.uWind.value, T = this.now, H = Math.max(t.height, 0.02), g = this._gustAt(v[0], v[2]) + 0.025, a = Math.min(0.34, 0.03 * H) * (1 - 0.6 * t.deadness) * Math.pow(Math.max(v[1] - t.y, 0) / Math.max(H, 1), 1.7), ph = t.id * 2.399 % TAU, q = (v[0] * w.x + v[2] * w.y) * 0.45;
      const o = Math.sin(T * 1.25 + ph - q * 0.4) * 0.5 + Math.sin(T * 2.3 + ph * 1.7) * 0.2, f = v[0] * 1.3 + v[1] * 0.9 + v[2] * 1.1 + ph, o2 = Math.sin(T * 2.5 + f - q) * 0.5 + Math.sin(T * 4.6 + f * 1.7) * 0.22, s1 = Math.sin(T * 1.7 + ph * 2.3) * 0.25, s2 = Math.sin(T * 3.2 + f * 2.1) * 0.4;
      v[0] += (w.x * (0.62 + o) - w.y * s1) * g * a + (w.x * (0.5 + o2) - w.y * s2) * g * b; v[1] += (Math.sin(T * 3 + f * 1.3) * 0.4 - 0.12) * g * b; v[2] += (w.y * (0.62 + o) + w.x * s1) * g * a + (w.y * (0.5 + o2) + w.x * s2) * g * b; return v;
    }

    _hideout(b) {                                         // ruche pour les abeilles, talus pour les bourdons, feuillage ou haie pour les autres
      const hv = this.game.terrain && this.game.terrain.hives; b.hx = clamp(b.x + rr(-9, 9), -48, 48); b.hz = clamp(b.z + rr(-9, 9), -48, 48); b.hy = GG.terrain.surface(b.hx, b.hz) + 0.05;
      if (b.T.ix <= 1 && hv && hv.length) { const h = hv[b.T.ix === 0 ? Math.floor(b.seed * hv.length) % hv.length : 0], x = h.x !== undefined ? h.x : h.position ? h.position.x : h[0], z = h.z !== undefined ? h.z : h.position ? h.position.z : h[2], y = h.y !== undefined ? h.y : h.position ? h.position.y : h[1]; b.hx = x; b.hz = z; b.hy = y === undefined || y < GG.terrain.height(x, z) + 0.1 ? GG.terrain.height(x, z) + 0.45 : y; if (b.T.ix === 1) { b.hx += 1.4; b.hy = GG.terrain.height(b.hx, z) + 0.04; } return; }
      let best = null, bd = 400; const ts = this.game.world.trees; for (let i = 0; i < ts.length; i++) { const t = ts[i], d = (t.x - b.x) ** 2 + (t.z - b.z) ** 2; if (!t.dead && t.height > 1.5 && d < bd) { bd = d; best = t; } }
      if (best && b.T.ix >= 2) { b.hx = best.cx || best.x; b.hz = best.cz || best.z; b.hy = best.y + best.height * 0.7; }
    }
    _takeoff(b, st) { b.st = st; b.ft = 0; const k = b.T.ix === 3 ? 0.7 : 0.45; b.vx = b.ux * k + rr(-0.2, 0.2); b.vy = Math.max(0.25, b.uy * k); b.vz = b.uz * k + rr(-0.2, 0.2); }

    _bug(b, dt) {
      const T = b.T, ins = b.ins, now = this.now, act = ins.active !== false && !b.lost, cam = this.gfx.camera.position, but = T.ix === 3;
      if (b.st === HID) {
        b.vis = 0; if (!act || (b.t -= dt) > 0) return; if (!this._goal(b)) { b.t = 1; if (!b.wait) { b.wait = 1; return; } } b.wait = 0; this._hideout(b); b.x = b.hx; b.y = b.hy + 0.1; b.z = b.hz; b.fly = 1; this._takeoff(b, b.plant ? FLY : ROAM);
      }
      if (!act && b.st !== HOME && rnd() < dt * 0.6) { this._hideout(b); if (b.st === SIT || b.st === LAND) this._takeoff(b, HOME); else { b.st = HOME; b.ft = 0; } }
      if (b.st !== HOME) b.vis = Math.min(1, b.vis + dt * 2.5);
      if (b.plant && b.st !== HOME && b.st !== ROAM) { if (b.plant.gone || b.plant.id !== b.pid || (b.plant.kind === 'T' ? b.plant.dead : b.plant.dying)) { b.plant = null; if (b.st === SIT || b.st === LAND) this._takeoff(b, ROAM); else b.st = ROAM; }
        else { this._pose(b); if ((b.st === SIT || b.st === LAND) && Math.abs(b.gx - b.x) + Math.abs(b.gy - b.y) + Math.abs(b.gz - b.z) > 0.9) this._takeoff(b, FLY); } }   // la fleur n'est plus où elle était : on y retourne en volant

      if (b.st === SIT) {
        // butine : avance par petits à-coups autour du cœur
        if ((b.crawl -= dt) < -1.1) b.crawl = rr(0.3, 1.2); const mv = b.crawl > 0 ? 1 : 0, sp = but ? 0.35 : 1.5; b.th += mv * sp * dt; b.walk += mv * dt * 13; if (!mv && !but) b.pol = Math.min(1, b.pol + dt * 0.04);
        const k = 1 - Math.exp(-dt * 14); b.x += (b.gx - b.x) * k; b.y += (b.gy - b.y) * k; b.z += (b.gz - b.z) * k; b.vx = b.vy = b.vz = 0; aim(b, b.gfx, b.gfy, b.gfz, b.gux, b.guy, b.guz, 1 - Math.exp(-dt * 7)); b.fly = Math.max(0, b.fly - dt * 6);
        const moved = ins.plantId !== b.pid || (ins.seg && ins.seg !== b.seg); b.ft += dt; if (moved && b.ft > (but ? 2.2 : 1.3)) b.t = Math.min(b.t, 0.2);      // la simulation l'appelle ailleurs
        if ((b.t -= dt) < 0) {
          if (moved) { this._takeoff(b, this._goal(b) ? FLY : ROAM); }
          else if (b.plant.kind === 'F' && b.plant.plan.heads.length > 1 && rnd() < 0.6) { b.hop = 1 + Math.floor(rnd() * 5); b.th = rnd() * TAU; this._takeoff(b, FLY); }     // une autre fleur du même pied
          else if (rnd() < 0.35) this._takeoff(b, FLY); else b.t = rr(T.stay[0], T.stay[1]);
        }
      } else if (b.st === LAND) {
        b.t = Math.min(1, b.t + dt / (but ? 0.6 : 0.42)); const q = b.t * b.t * (3 - 2 * b.t); b.x = lerp(b.sx, b.gx, q); b.y = lerp(b.sy, b.gy, q) + Math.sin(q * Math.PI) * 0.012; b.z = lerp(b.sz, b.gz, q); aim(b, b.gfx, b.gfy, b.gfz, b.gux, b.guy, b.guz, 1 - Math.exp(-dt * (3 + 9 * q))); b.fly = 1 - smooth(0.72, 1, b.t);
        if (b.t >= 1) { b.st = SIT; b.ft = 0; b.t = rr(T.stay[0], T.stay[1]); b.open = rnd() < 0.7 ? 1 : 0; b.crawl = 0; }
      } else {
        b.fly = Math.min(1, b.fly + dt * 7); b.ft += dt; let tx, ty, tz;
        if (b.st === HOME) { tx = b.hx; ty = b.hy; tz = b.hz; } else if (b.st === ROAM) { if (b.ft > 1.5 && ins.plantId !== b.pid || b.ft > 5) { b.ft = 0; if (this._goal(b)) { b.st = FLY; this._pose(b); } else { b.sx = clamp(b.x + rr(-6, 6), -47, 47); b.sz = clamp(b.z + rr(-6, 6), -47, 47); } } tx = b.sx || b.x; tz = b.sz || b.z; ty = GG.terrain.surface(tx, tz) + 0.9; }
        else { tx = b.gx + b.gux * 0.07; ty = b.gy + b.guy * 0.07 + 0.02; tz = b.gz + b.guz * 0.07; }
        let dx = tx - b.x, dy = ty - b.y, dz = tz - b.z, D = Math.hypot(dx, dy, dz), dh = Math.hypot(dx, dz); const s = b.s2;
        // trajet long et hors de vue : on raccourcit
        if (b.st === FLY && D > 14 && b.ft > 1 && b.dist > 34 && (tx - cam.x) ** 2 + (tz - cam.z) ** 2 > 1150) { b.x = tx - dx / D * 3; b.z = tz - dz / D * 3; b.y = GG.terrain.surface(b.x, b.z) + 1; return; }
        if (b.st === HOVER && D > 0.7) { b.st = FLY; b.ft = 0; }      // la fleur a changé pendant l'approche
        if (b.st === HOVER) {
          // vol stationnaire devant la fleur, tourné vers elle
          b.t -= dt; const r = but ? 0.12 : 0.06, hx = tx + b.gux * 0.05 + Math.cos(s + now * 0.7) * r, hy = ty + 0.05 + Math.sin(now * 2.1 + s) * 0.015, hz = tz + b.guz * 0.05 + Math.sin(s + now * 0.7) * r, k = 1 - Math.exp(-dt * 5); b.vx += ((hx - b.x) * 5 - b.vx) * k; b.vy += ((hy - b.y) * 5 - b.vy) * k; b.vz += ((hz - b.z) * 5 - b.vz) * k;
          if (b.t < 0) { b.st = LAND; b.t = 0; b.sx = b.x; b.sy = b.y; b.sz = b.z; }
        } else {
          let vm = T.v * b.size; if (T.ix === 2 && b.st === FLY) vm *= Math.sin(b.ft * 1.9 + s) > -0.25 ? 1.25 : 0.05;               // le syrphe file, puis s'arrête net dans l'air
          const far = smooth(0.4, 2.2, D), v = Math.min(vm, D * 2.1 + 0.12) / Math.max(D, 1e-3), g = GG.terrain.surface(b.x, b.z), low = g + (dh > 0.8 ? T.alt : 0.05), lift = far * (0.3 + 0.35 * T.alt) + (b.y < low ? (low - b.y) * 3 : 0), wa = T.wob * (0.15 + 0.85 * far), wt = now * T.wf;
          let ax = dx * v + wob(wt, s) * wa, ay = dy * v + lift + wob(wt * 1.3, s + 4) * wa * 0.55, az = dz * v + wob(wt * 1.1, s + 9) * wa; const w = this.gfx.u.uWind.value; ax += w.x * w.z * 0.35 * far; az += w.y * w.z * 0.35 * far;
          const k = 1 - Math.exp(-dt * T.acc); b.vx += (ax - b.vx) * k; b.vy += (ay - b.vy) * k; b.vz += (az - b.vz) * k; const sp = Math.hypot(b.vx, b.vy, b.vz), mx = T.v * 1.4; if (sp > mx) { b.vx *= mx / sp; b.vy *= mx / sp; b.vz *= mx / sp; }
          if (b.st === FLY && D < (but ? 0.16 : 0.13)) { if (but || rnd() < 0.3) { b.st = LAND; b.t = 0; b.sx = b.x; b.sy = b.y; b.sz = b.z; } else { b.st = HOVER; b.t = T.hover * rr(0.25, 1); } }
          if (b.st === FLY && b.ft > 40) { b.x = tx; b.y = ty; b.z = tz; }
          if (b.st === HOME) { if (D < 0.35 || b.ft > 30) { b.vis -= dt * 3; if (b.vis <= 0) { b.st = HID; b.vis = 0; b.t = rr(0, 9); if (b.lost) b.dead = true; return; } } if (act && b.ft > 2) { b.st = this._goal(b) ? FLY : ROAM; b.ft = 0; } }
        }
        b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt; const g2 = GG.terrain.surface(b.x, b.z) + 0.04; if (b.y < g2) { b.y = g2; if (b.vy < 0) b.vy *= -0.3; }
        // cap : dans le sens du vol, ou vers la fleur en approche ; incliné dans les virages
        const hs = Math.hypot(b.vx, b.vz), near = 1 - smooth(0.25, 0.7, hs); aim(b, lerp(b.vx, dx / (D + 0.01), near), (but ? 0.35 : 0.2) * (0.4 + hs * 0.3) + b.vy * 0.25, lerp(b.vz, dz / (D + 0.01), near), (dx * 0.12) / (1 + D), 1, (dz * 0.12) / (1 + D), 1 - Math.exp(-dt * (but ? 5 : 8)));
      }
      // ailes de papillon : battement ample entrecoupé de planés ; au repos, fermées ou s'ouvrant lentement au soleil
      if (but) {
        if (b.st === SIT) { const o = b.open * smooth(-0.25, 0.75, Math.sin(now * 0.75 + s2(b))) * (1 - this.gfx.u.uNight.value); b.wing += (lerp(1.5, 0.1, o) - b.wing) * (1 - Math.exp(-dt * 4)); b.bend *= 0.8; }
        else { if (b.glide > 0) b.glide -= dt; else if (rnd() < dt * 0.35 && b.st !== LAND) b.glide = rr(0.25, 0.7); const f = b.glide > 0 ? 0 : 1; b.flap += dt * TAU * (7.6 + 1.4 * b.seed) * (f ? 1 : 0); const w = f ? 0.42 + 0.98 * Math.sin(b.flap) : 0.32; b.wing += (w - b.wing) * (f ? 0.85 : 1 - Math.exp(-dt * 12)); b.bend = f ? -Math.cos(b.flap) : 0; b.y += Math.cos(b.flap) * f * 0.55 * dt * b.fly; }
      }
    }

    _insects(dt) {
      const L = this.game.world.insects || EMPTY, B = this.bugs, cam = this.gfx.camera.position, m = ++this.stamp; for (let i = 0; i < L.length; i++) { const b = this.byBug.get(L[i].id) || this._newBug(L[i]); b.ins = L[i]; b.mark = m; b.lost = false; if (b.h0 !== b.ins.hue && b.st === HID) this._look(b); }
      let nd = 1e9, nb = null; const zoom = Math.tan(this.gfx.camera.fov * Math.PI / 360) / 0.65, lim = 2.4 * this.lod / zoom;
      for (let i = B.length - 1; i >= 0; i--) {
        const b = B[i]; if (b.mark !== m) b.lost = true; b.dist = Math.hypot(b.x - cam.x, b.y - cam.y, b.z - cam.z); this._bug(b, dt); if (b.lost && (b.st === HID || b.dead)) { this.byBug.delete(b.id); B[i] = B[B.length - 1]; B.pop(); continue; }
        if (b.vis <= 0.01) continue; const T = b.T, d = b.dist, sc = T.len * b.size * b.vis * (1 + (0.55 + 1.15 * b.fly) * smooth(1.2, 10, d) * Math.min(1, zoom));   // grossis de loin, surtout en vol, pour rester visibles
        if (T.ix === 3) this.flies.put(b, sc, b.wing, b.hue, b.seed, 0, b.bend);
        else { const n = d < lim; (n ? this.near : this.far)[T.ix].put(b, sc, 0, b.hue, b.seed, b.pol, b.walk); if (d < 26) this.membranes.put(b, sc, 0, b.hue, b.seed, b.pol, T.ix); }
        if (T.buzz) { const e = d * (1 + 2 * (1 - b.fly)); if (e < nd) { nd = e; nb = b; } }                    // posé, on l'entend à peine
      }
      const N = this.nearestInsect; N.dist = nd; if (nb) { N.type = nb.ins.type; N.x = nb.x; N.y = nb.y; N.z = nb.z; N.flying = nb.fly; }
    }

    /* ---------- libellules : filent et s'arrêtent net au-dessus de la mare, l'été ---------- */
    _dragonflies(dt) {
      const W = this.game.world, y = W.yearFrac, w = W.weather, P = CFG.POND, ok = y > 0.17 && y < 0.56 && w.rain < 0.15 && this.gfx.u.uNight.value < 0.3 && w.temp > 12, lvl = GG.terrain.waterLevel, n = Math.round(3 + 3 * this.dens / 1.4), cam = this.gfx.camera.position;
      for (let i = 0; i < 6; i++) {
        const b = this.dragons[i]; b.on = ok && i < n; b.vis = clamp01(b.vis + (b.on ? dt * 0.8 : -dt * 0.8)); if (b.vis <= 0) { b.x = P.x + Math.cos(i * 2.1) * P.r; b.z = P.z + Math.sin(i * 2.1) * P.r; b.y = lvl + 0.5; b.vx = b.vy = b.vz = 0; continue; }
        if ((b.t -= dt) < 0) { b.t = rr(1.1, 4.2); const a = rnd() * TAU, r = P.r * Math.sqrt(rnd()) * 1.12; b.tx = P.x + Math.cos(a) * r; b.tz = P.z + Math.sin(a) * r;
          if (rnd() < 0.5 && Math.hypot(cam.x - P.x, cam.z - P.z) < P.r + 7) { const f = this._fwd, l = Math.hypot(f.x, f.z) || 1, q = rr(1.8, 6), e = rr(-0.5, 0.5) * q, x = cam.x + (f.x * q - f.z * e) / l, z = cam.z + (f.z * q + f.x * e) / l; if (Math.hypot(x - P.x, z - P.z) < P.r * 1.15) { b.tx = x; b.tz = z; } }   // curieuses : elles viennent voir le promeneur
          b.ty = Math.max(lvl + rr(0.25, 1.25), GG.terrain.height(b.tx, b.tz) + 0.55); if (rnd() < 0.6) b.cap = Math.atan2(b.tx - b.x, b.tz - b.z); }
        const dx = b.tx - b.x, dy = b.ty - b.y, dz = b.tz - b.z, D = Math.hypot(dx, dy, dz), v = Math.min(5.2, D * 4) / Math.max(D, 1e-3), k = 1 - Math.exp(-dt * 7), t = this.now; b.vx += (dx * v + Math.sin(t * 3 + i) * 0.05 - b.vx) * k; b.vy += (dy * v + Math.sin(t * 2.3 + i * 2) * 0.06 - b.vy) * k; b.vz += (dz * v + Math.cos(t * 2.7 + i) * 0.05 - b.vz) * k; b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
        const hs = Math.hypot(b.vx, b.vz); if (hs > 0.6) b.cap = Math.atan2(b.vx, b.vz); aim(b, Math.sin(b.cap), -hs * 0.05, Math.cos(b.cap), b.vx * 0.03, 1, b.vz * 0.03, 1 - Math.exp(-dt * 9)); b.fly = 1;
        const d = Math.hypot(b.x - cam.x, b.z - cam.z), s = 0.082 * b.vis * (1 + 1.2 * smooth(2.5, 14, d)); this.drag.put(b, s, 0, b.hue, b.seed, 0, 0); this.membranes.put(b, s, 0, b.hue, b.seed, 0, 3);
      }
    }

    /* =====================================================================
       Oiseaux
       ===================================================================== */
    _bird(sp, mode, scale) { for (const b of this.birds) if (!b.on) { b.on = true; b.sp = sp; b.mode = mode; b.scale = scale; b.fold = 0; b.fly = 0; b.t = 0; b.gl = 0; b.hy = b.hp = b.hyT = 0; b.tree = null; b.k = 1; return b; } return null; }
    /* Une volée : 'hirondelle' (rase le pré), 'etourneau' (groupe serré), 'oie' (en V, très haut) */
    flock(kind) {
      const cam = this.gfx.camera.position, a = rnd() * TAU, dx = Math.cos(a), dz = Math.sin(a), sw = kind === 'hirondelle', oie = kind === 'oie', n = Math.round((sw ? rr(3, 6) : oie ? rr(7, 12) : rr(6, 13)) * clamp(0.6 + this.dens * 0.4, 0.6, 1.1)), off = rr(-1, 1) * (oie ? 38 : 22), far = oie ? 190 : sw ? 75 : 130, h = oie ? rr(38, 56) : sw ? rr(6, 12) : rr(15, 26);
      const x = cam.x - dx * far - dz * off, z = cam.z - dz * far + dx * off, y = Math.max(0, GG.terrain.height(clamp(x, -60, 60), clamp(z, -60, 60))) + h; let k = 0;
      for (let i = 0; i < n; i++) {
        const b = this._bird(sw ? 3 : oie ? 5 : 4, 1, (sw ? 0.19 : oie ? 0.82 : 0.22) * rr(0.94, 1.06)); if (!b) break; const row = (i + 1) >> 1, side = i & 1 ? 1 : -1, ba = oie ? -row * 1.5 : rr(-4.5, 4.5), la = oie ? side * row * 1.35 : rr(-4, 4);
        b.ox = la; b.oy = oie ? rr(-0.3, 0.3) : rr(-2, 2); b.oz = ba; b.x = x + dx * ba - dz * la; b.z = z + dz * ba + dx * la; b.y = y + b.oy; b.vx = dx; b.vz = dz; b.vy = 0; b.fx = dx; b.fz = dz; b.fy = 0; b.ux = b.uz = 0; b.uy = 1; b.v0 = oie ? 11 : sw ? 8.5 : 12.5; b.dx = dx; b.dz = dz; b.h = y; b.life = far * 2 / b.v0 + (sw ? 26 : 4); b.tx = cam.x; b.tz = cam.z; b.ty = y; b.nx = 0; k++;
      }
      if (k) GG.emit('bird', x + dx * far, y, z + dz * far); return k;
    }
    // un petit oiseau vient se percher : branche assez forte, à bonne distance du promeneur
    perch(near) {
      const cam = this.gfx.camera.position, ts = this.game.world.trees; if (!ts.length) return null;
      for (let q = 0; q < 26; q++) {
        const t = ts[Math.floor(rnd() * ts.length)], d = Math.hypot(t.x - cam.x, t.z - cam.z); if (t.gone || t.lean > 0.02 || t.height < 2.4 || d > (near || 34) || d < 2) continue; const s = t.segs[Math.floor(rnd() * t.segs.length)]; if (!s || s.depth < 1 || s.r1 < 0.0045 || s.r1 > 0.05 || Math.abs(s.t1[1]) > 0.62 || s.len < 0.15) continue;
        const b = this._bird([0, 0, 1, 1, 2][Math.floor(rnd() * 5)], 2, 0.16); if (!b) return null; b.scale = b.sp === 2 ? 0.25 : b.sp === 1 ? 0.135 : 0.15; b.tree = t; b.seg = s; b.topo = t.topo; b.q = rr(0.35, 0.9); this._perchPos(b); const a = rnd() * TAU; b.x = b.tx + Math.cos(a) * 38; b.z = b.tz + Math.sin(a) * 38; b.y = b.ty + rr(3, 9); b.vx = -Math.cos(a) * 7; b.vz = -Math.sin(a) * 7; b.vy = 0; b.life = rr(14, 45); b.sing = rr(1.5, 4); b.v0 = b.sp === 2 ? 8 : 7; return b;
      }
      return null;
    }
    _perchPos(b) { const s = b.seg, v = GG.curvePoint(s, b.q, this._v), r = lerp(s.r0, s.r1, b.q); if (b.fs !== s) { b.fs = s; b.fb = this._flex(s, b.q); } this._vent(b.tree, v, b.fb); b.tx = v[0]; b.ty = v[1] + r * 0.9 + 0.2 * b.scale; b.tz = v[2]; b.bx = s.t1[2]; b.bz = -s.t1[0]; }
    // la branche est-elle toujours là ? (la liste des tronçons n'est relue que si l'arbre a changé)
    _branchOk(b) { const t = b.tree; if (t.gone || t.lean > 0.02) return false; if (t.topo !== b.topo) { if (t.segs.indexOf(b.seg) < 0) return false; b.topo = t.topo; b.fs = null; } return true; }
    // s'envole, droit devant ou à l'opposé du promeneur
    _flee(b) { const cam = this.gfx.camera.position, a = Math.atan2(b.z - cam.z, b.x - cam.x) + rr(-1, 1), c = Math.cos(a), s = Math.sin(a); b.mode = 4; b.t = 0; b.tx = b.x + c * 60; b.tz = b.z + s * 60; b.ty = b.y + rr(5, 14); b.hy = b.hp = 0; if (Math.hypot(b.vx, b.vz) < 1.5) { b.vx = c * 1.5; b.vz = s * 1.5; b.vy = 1.6; } }
    _birds(dt) {
      const W = this.game.world, w = W.weather, night = this.gfx.u.uNight.value, y = W.yearFrac, cam = this.gfx.camera.position, calm = night < 0.35 && w.rain < 0.35 && w.snow < 0.5;
      if ((this.flockT -= dt) < 0) { this.flockT = rr(28, 75); if (calm) this.flock(y > 0.05 && y < 0.55 && rnd() < 0.6 ? 'hirondelle' : (y > 0.52 && y < 0.82 || y < 0.08) && rnd() < 0.6 ? 'oie' : 'etourneau'); }
      if ((this.perchT -= dt) < 0) { this.perchT = rr(9, 26); let n = 0; for (const b of this.birds) if (b.on && b.mode >= 2 && b.mode < 4) n++; if (calm && n < 3) this.perch(); }
      for (let i = 0; i < this.birds.length; i++) {
        const b = this.birds[i]; if (!b.on) continue; b.t += dt; const m = b.mode, big = b.sp === 5; let flapHz = big ? 3.1 : b.sp === 3 ? 5.5 : b.sp === 4 ? 8 : 12, amp = big ? 0.55 : 0.95, fold = 0;
        if (m === 3) {                                        // perché : regarde autour, sautille, chante
          if (!this._branchOk(b)) b.life = 0; else this._perchPos(b);
          b.x = b.tx; b.y = b.ty; b.z = b.tz; if ((b.nx -= dt) < 0) { b.nx = rr(0.35, 2.4); b.hyT = rr(-1.15, 1.15); b.hpT = rr(0.35, 0.8); if (rnd() < 0.16) b.k = -b.k; }
          b.hy += (b.hyT - b.hy) * (1 - Math.exp(-dt * 16)); b.hp += ((b.hpT || 0.55) - b.hp) * (1 - Math.exp(-dt * 14)); const hop = b.sing > 0 && b.sing < 0.16 ? 0.02 : 0; if ((b.sing -= dt) < 0) { b.sing = rr(3, 9); if (calm) GG.emit('bird', b.x, b.y, b.z); } b.y += hop;
          aim(b, b.bx * b.k, 0.62, b.bz * b.k, 0, 1, 0, 1 - Math.exp(-dt * 9)); b.fly = 2; b.a1 *= 0.7; b.a2 *= 0.7; const d2 = (b.x - cam.x) ** 2 + (b.y - cam.y) ** 2 + (b.z - cam.z) ** 2;
          if (b.t > b.life || !calm || d2 < 4.5) this._flee(b);
          continue;
        }
        let ax, ay, az, v = b.v0;
        if (m === 1 && b.sp === 3) {                          // hirondelles : grandes boucles au ras du pré et de la mare
          if ((b.nx -= dt) < 0) { b.nx = rr(1.1, 2.8); if (b.t > b.life - 7) { b.tx = b.x + b.dx * 90; b.tz = b.z + b.dz * 90; b.ty = 25; } else { const a = rnd() * TAU, r = rr(4, 28); b.tx = clamp(cam.x + Math.cos(a) * r, -46, 46); b.tz = clamp(cam.z + Math.sin(a) * r, -46, 46); b.ty = GG.terrain.surface(b.tx, b.tz) + (rnd() < 0.45 ? rr(1.2, 3) : rr(5, 13)); } }
          ax = b.tx - b.x; ay = b.ty - b.y; az = b.tz - b.z; b.gl -= dt; if (b.gl < -rr(0.6, 1.4)) b.gl = rr(0.3, 1.1);
        } else if (m === 1) { const q = b.t * b.v0; void q; ax = b.dx * 10 + wob(this.now * 0.35, b.seed) * (big ? 0.5 : 3); az = b.dz * 10 + wob(this.now * 0.31, b.seed + 5) * (big ? 0.5 : 3); ay = b.h + b.oy - b.y + wob(this.now * 0.4, big ? 1 : b.seed) * 1.2; if (!big) { b.gl -= dt; if (b.gl < -rr(0.8, 1.6)) b.gl = rr(0.15, 0.5); } }
        else { if (m === 2) { if (this._branchOk(b)) this._perchPos(b); else this._flee(b); } ax = b.tx - b.x; ay = b.ty - b.y; az = b.tz - b.z; const D = Math.hypot(ax, ay, az); if (m === 2) { ay += Math.min(2.5, D * 0.08) + (D > 6 ? wob(this.now * 0.9, b.seed) * 1.5 : 0); v = Math.min(b.v0, 0.7 + D * 1.7); if (D < 0.12) { b.mode = 3; b.t = 0; b.nx = 0.3; b.k = b.vx * b.bx + b.vz * b.bz > 0 ? 1 : -1; b.vx = b.vy = b.vz = 0; continue; } if (D < 2.5) { amp = 1.15; flapHz = 14; } } b.gl -= dt; if (b.gl < -0.55 && (m === 4 || D > 7)) b.gl = 0.28; if (b.gl > 0) fold = 1; }
        const l = Math.hypot(ax, ay, az) || 1, k = 1 - Math.exp(-dt * (m === 1 ? b.sp === 3 ? 1.9 : 1.2 : 4)), px = b.vx, pz = b.vz; b.vx += (ax / l * v - b.vx) * k; b.vy += (ay / l * v - b.vy) * k; b.vz += (az / l * v - b.vz) * k; b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
        if (Math.abs(b.x) < 62 && Math.abs(b.z) < 62) { const g = GG.terrain.surface(b.x, b.z) + 0.6; if (b.y < g) { b.y = g; b.vy = Math.max(b.vy, 0.5); } }
        const sp = Math.hypot(b.vx, b.vz) || 1, tx = (b.vx - px) / Math.max(dt, 1e-3), tz = (b.vz - pz) / Math.max(dt, 1e-3), brake = m === 2 && sp < 2.5 ? 0.9 * (1 - sp / 2.5) : 0; aim(b, b.vx, b.vy * 0.75 + brake * 3, b.vz, clamp(tx * 0.07, -0.9, 0.9), 1, clamp(tz * 0.07, -0.9, 0.9), 1 - Math.exp(-dt * 7));
        const gl = b.gl > 0 ? 1 : 0; b.ph += dt * TAU * flapHz * (gl ? 0 : 1); const s = Math.sin(b.ph), k2 = 1 - Math.exp(-dt * 26); b.a1 += ((gl ? 0.1 : 0.12 + amp * s) - b.a1) * k2; b.a2 += ((gl ? -0.12 : -0.18 + amp * 0.75 * Math.sin(b.ph - 1.25)) - b.a2) * k2; b.fly += (fold - b.fly) * (1 - Math.exp(-dt * 22));
        const dc = Math.hypot(b.x - cam.x, b.z - cam.z); if ((m === 1 && b.t > b.life) || (m === 1 && b.sp !== 3 && b.t > 6 && dc > 215) || (m === 4 && (dc > 70 || b.t > 12))) b.on = false;
      }
      for (const b of this.birds) if (b.on) this.birdCrowd.put(b, b.scale * (1 + (b.sp === 5 ? 0.3 : 0.8) * smooth(14, 70, Math.hypot(b.x - cam.x, b.z - cam.z))), b.a1, b.sp, b.a2, b.hy, b.hp);
    }

    /* =====================================================================
       Naissance des particules
       ===================================================================== */
    /* Objet mat. ty 0 feuille, 1 pétale, 2 éclat, 3 motte, 4 graine. rest = temps passé au sol. Renvoie l'instant d'atterrissage (s). */
    _flake(ty, x, y, z, vx, vy, vz, kd, vt, rest, size, wid, shape, r, g, b, bal, spin, delay) {
      const w = this.gfx.u.uWind.value, air = ty < 1.5 ? (ty ? 2.0 : 1.5) : 0.1, dx = w.x * w.z * air * rr(0.6, 1.2), dz = w.y * w.z * air * rr(0.6, 1.2), off = ty > 2.5 ? 0.01 : 0.015 + 0.075 * rnd() * rnd();
      let gy = GG.terrain.surface(x, z) + off, t = (Math.max(y - gy, 0) + Math.max(vy, 0) / kd) / vt + 1 / kd + 0.05;
      for (let i = 0; i < 3; i++) { const E = Math.exp(-kd * t), e = (1 - E) / kd, q = t - e; gy = GG.terrain.surface(x + vx * e + dx * q, z + vz * e + dz * q) + off; const f = y + vy * e - vt * q - gy, d = vy * E - vt * (1 - E); if (Math.abs(d) > 1e-3) t = Math.max(0.05, t - f / d); }
      const P = this.flakes, life = t + rest, t0 = this.now + (delay || 0); let o = P.slot(t0 + life); const a = P.a;
      a[o++] = x; a[o++] = y; a[o++] = z; a[o++] = t0; a[o++] = vx; a[o++] = vy; a[o++] = vz; a[o++] = life; a[o++] = r; a[o++] = g; a[o++] = b; a[o++] = ty; a[o++] = size; a[o++] = rnd(); a[o++] = wid; a[o++] = shape; a[o++] = kd; a[o++] = vt; a[o++] = t; a[o++] = off; a[o++] = dx; a[o++] = dz; a[o++] = spin; a[o] = bal; return t;
    }
    /* Panneau léger. ty 0 goutte, 1 poussière, 2 pollen, 3 étincelle, 4 aigrette (vx,vy,vz = point d'arrivée) */
    _soft(ty, x, y, z, vx, vy, vz, life, size, kd, vt, r, g, b, delay) { const P = this.softs, a = P.a, t0 = this.now + (delay || 0); let o = P.slot(t0 + life); a[o++] = x; a[o++] = y; a[o++] = z; a[o++] = t0; a[o++] = vx; a[o++] = vy; a[o++] = vz; a[o++] = life; a[o++] = r; a[o++] = g; a[o++] = b; a[o++] = ty; a[o++] = size; a[o++] = rnd(); a[o++] = kd; a[o] = vt; }

    leafFall(tree, seg, autumn, x, y, z, vy) {            // une feuille de ce tronçon : sa forme et sa couleur viennent de son ADN
      const p = seg.ph, k = clamp01(autumn + rr(-0.25, 0.15)), v = lerp(rr(0.74, 1.2), rr(0.5, 1.02), k), A = p.colAutumn, L = p.colLeaf, q = rr(-0.06, 0.06), lin = 1 - smooth(0.1, 0.3, p.leafWidth);
      this._flake(0, x, y, z, rr(-0.4, 0.4), vy || 0, rr(-0.4, 0.4), 2.6, rr(0.85, 1.35), rr(16, 42) * (0.4 + 0.6 * this.dens) * (GG.terrain.isWater(x, z) ? 1.6 : 1), p.leafSize * rr(0.8, 1.15) * (1 + 0.5 * lin), Math.max(0.12, p.leafWidth * (p.leafLobes ? 1.15 : 1)), p.leafLobes + p.leafTip * 0.9, clamp01(lerp(L[0], A[0], k) * v + q * 0.3), clamp01(lerp(L[1], A[1], k) * v), clamp01(lerp(L[2], A[2], k) * v), rr(0.16, 0.42), rr(-2.4, 2.4)); void tree;
    }
    petalFall(p, x, y, z, R, vy) {
      const s = R * p.petalLength * rr(0.85, 1.05), w = p.petalWidth, v = rr(0.92, 1.06); this._flake(1, x, y, z, rr(-0.3, 0.3), vy || 0, rr(-0.3, 0.3), 3.2, rr(0.48, 0.85), rr(12, 30) * (0.4 + 0.6 * this.dens), s, clamp(w, 0.2, 1), Math.round(p.petalTip * 9) + p.petalNotch * 0.9, Math.min(1, p.colA[0] * v), Math.min(1, p.colA[1] * v), Math.min(1, p.colA[2] * v), rr(0.14, 0.34), rr(-3, 3));
    }

    /* ---------- ce qui tombe tout seul : feuilles d'automne, pétales des arbres et des fleurs ---------- */
    _falling(dt) {
      const W = this.game.world, y = W.yearFrac, ts = W.trees, cam = this.gfx.camera.position, w = W.weather, gust = 0.45 + 1.1 * Math.max(0, wob(this.now * 0.5, 3)) * (0.4 + w.wind); let budget = 26;
      for (let i = 0; i < ts.length; i++) {
        const t = ts[i]; if (t.dead || !t.segs.length) continue; const d = Math.hypot(t.x - cam.x, t.z - cam.z), near = 1 / (1 + d * d / 520), sz = Math.min(1.6, t.segs.length / 130), old = this.fallMem.get(t.id), f = t.fall || 0; this.fallMem.set(t.id, f); const df = old === undefined ? 0 : Math.max(0, f - old);
        let rate = (t.leaf || 0) * (1 - f) * (0.012 + 7.5 * smooth(0.25, 0.8, t.autumn || 0)) * (0.35 + 1.5 * w.wind) * gust * sz * near * dt + Math.min(df * 420 * sz, 10) * near; rate *= this.dens * (t.ph.evergreen > 0.5 ? 0.12 : 1);
        while (rate > 0 && budget > 0) { if (rate < 1 && rnd() > rate) break; rate--; let s = null; for (let q = 0; q < 5; q++) { const c = t.segs[Math.floor(rnd() * t.segs.length)]; if (c.leafy > 0.2) { s = c; break; } } if (!s) break; budget--; const v = GG.curvePoint(s, rr(0.2, 1), this._v), r = s.ph.leafSize * 1.4; this.leafFall(t, s, t.autumn || 0, v[0] + rr(-r, r), v[1] + rr(-r, r), v[2] + rr(-r, r)); }
        // pétales : chaque tronçon a sa propre date de fin de floraison
        let n = t.mature === false ? 0 : this.dens * sz * near * 46 * dt * gust * Math.min(1.5, t.ph.headCount * 1.6); while (n > 0 && budget > 0) { if (n < 1 && rnd() > n) break; n--; const s = t.segs[Math.floor(rnd() * t.segs.length)], p = s.ph; if (s.leafy <= 0 || p.headCount * 0.9 + 0.1 < rnd()) continue; const q = (y - p.bloomDate) / p.bloomLength; if (q < 0.3 || q > 1.05 || (q < 0.68 && rnd() > 0.1)) continue; budget--; const v = GG.curvePoint(s, rr(0.4, 1), this._v), r = 0.06; this.petalFall(p, v[0] + rr(-r, r), v[1] + rr(-r, r), v[2] + rr(-r, r), p.flowerSize); }
      }
    }

    /* ---------- événements du pré ---------- */
    _seed(e) {
      if (!e || !e.from || !e.to || this.quota.seed < 1) return; const f = e.from, t = e.to, c = this.gfx.camera.position; if (Math.min(Math.hypot(f[0] - c.x, f[2] - c.z), Math.hypot(t[0] - c.x, t[2] - c.z)) > 42) return; this.quota.seed--;
      if (e.pappus) { const L = Math.hypot(t[0] - f[0], t[2] - f[2]); this._soft(4, f[0], f[1], f[2], t[0], t[1] + 0.02, t[2], clamp(L / rr(0.7, 1.3) + 2, 4, 26), rr(0.017, 0.022), 1, 0, 0.35, 0.22, 0.1); }
      else { const T = Math.sqrt(2 * Math.max(0.15, f[1] - t[1]) / 9.8) + 0.25; this._flake(4, f[0], f[1], f[2], (t[0] - f[0]) / T, 1.1, (t[2] - f[2]) / T, 0.35, 28, 5, e.kind === 'T' ? 0.014 : 0.006, 0.7, 0, 0.13, 0.07, 0.03, 0, 4); }
    }
    _branch(tree, segs, why) {
      if (!segs || !segs.length || this.quota.fall < 12) return; const s0 = segs[0], c = this.gfx.camera.position, d = Math.hypot(s0.p0[0] - c.x, s0.p0[2] - c.z); if (d > 45) return; const cut = why === 'taille', p = s0.p0, W = tree.ph.colBark, R = clamp(s0.r0 / 0.02, 0.4, 3);
      const n = Math.round((cut ? 12 : 4) * Math.min(2, R)), m = tree.dead ? 0 : Math.min(cut ? 70 : 24, Math.round(segs.length * (cut ? 5 : 3))); this.quota.fall -= (n + m) * 0.5;
      for (let i = 0; i < n; i++) { const k = rnd() < 0.55, q = rr(0.7, 1.2); this._flake(2, p[0], p[1], p[2], rr(-1, 1), rr(0.3, 1.9), rr(-1, 1), 0.9, 10, 7, rr(0.012, 0.035) * Math.min(1.6, R), rr(0.2, 0.5), 0, (k ? 0.42 : W[0]) * q, (k ? 0.27 : W[1]) * q, (k ? 0.12 : W[2]) * q, 0, rr(-7, 7)); }
      const lf = (tree.leaf === undefined ? 1 : tree.leaf) * (1 - (tree.fall || 0)); for (let i = 0; i < m * lf * Math.min(1, this.dens); i++) { const s = segs[Math.floor(rnd() * segs.length)]; if (s.leafy <= 0) continue; const v = GG.curvePoint(s, rnd(), this._v); this.leafFall(tree, s, tree.autumn || 0, v[0] + rr(-0.1, 0.1), v[1] + rr(-0.1, 0.1), v[2] + rr(-0.1, 0.1), rr(-0.4, 0.5)); }
      if (cut) for (let i = 0; i < 3; i++) this._soft(1, p[0], p[1], p[2], rr(-0.3, 0.3), rr(0, 0.3), rr(-0.3, 0.3), rr(0.8, 1.5), 0.1 * Math.min(2, R), 2, 0.1, 0.5, 0.36, 0.2);
    }
    _topple(t) {                                           // l'arbre mort s'abat : la poussière se lève le long du tronc
      const c = this.gfx.camera.position; if (Math.hypot(t.x - c.x, t.z - c.z) > 70) return; const dx = Math.cos(t.leanDir), dz = Math.sin(t.leanDir), H = Math.max(1.5, t.height), n = Math.round(30 * clamp(this.dens, 0.5, 1.2));
      for (let i = 0; i < n; i++) { const q = rr(0.05, 1) * H, s = rr(-1, 1) * (0.3 + 0.25 * q), x = t.x + dx * q - dz * s, z = t.z + dz * q + dx * s, y = GG.terrain.surface(x, z); this._soft(1, x, y + 0.1, z, dx * rr(-0.3, 0.9) - dz * s * 1.4, rr(0.4, 1.4), dz * rr(-0.3, 0.9) + dx * s * 1.4, rr(2.2, 5), rr(0.45, 1.15), 1.6, -0.03, 0.33, 0.26, 0.17, rr(0, 0.12)); }
      for (let i = 0; i < 46; i++) { const q = rnd() * H, s = rr(-1, 1) * 0.5, x = t.x + dx * q - dz * s, z = t.z + dz * q + dx * s, y = GG.terrain.surface(x, z), W = t.ph.colBark, k = rr(0.7, 1.2), bark = rnd() < 0.55; this._flake(bark ? 2 : 3, x, y + 0.05, z, rr(-1.3, 1.3), rr(1, 3.2), rr(-1.3, 1.3), 0.8, 12, 9, rr(0.02, 0.07), rr(0.3, 0.8), 0, (bark ? W[0] : 0.07) * k, (bark ? W[1] : 0.045) * k, (bark ? W[2] : 0.025) * k, 0, rr(-6, 6)); }
    }

    /* Gerbes demandées par les outils. o = {color: [r,g,b] linéaire, n, dir: [x,y,z] ou Vector3, speed, size} */
    burst(type, x, y, z, o) {
      o = o || EMPTY_O; const D = o.dir, dx = D ? D.x !== undefined ? D.x : D[0] : 0, dy = D ? D.y !== undefined ? D.y : D[1] : 0, dz = D ? D.z !== undefined ? D.z : D[2] : 0, c = o.color, v = o.speed === undefined ? 1 : o.speed, S = o.size || 1, q = clamp(0.5 + this.dens * 0.5, 0.6, 1.2), N = (d) => Math.max(1, Math.round((o.n === undefined ? d : o.n) * q));
      if (type === 'eau') {
        for (let i = N(26); i > 0; i--) { const V = (D ? 2.3 : 0.7) * v * rr(0.75, 1.2), j = 0.34, vx = dx * V + rr(-j, j), vy = (D ? dy * V : 1.4) + rr(-j, j) * 0.8, vz = dz * V + rr(-j, j), t = this._drop(x + rr(-0.03, 0.03), y, z + rr(-0.03, 0.03), vx, vy, vz, rr(0.0028, 0.0062) * S, c, rr(0, 0.07)); void t; }
      } else if (type === 'terre') {
        for (let i = N(20); i > 0; i--) { const k = rr(0.6, 1.5), C = c || SOIL; this._flake(3, x + rr(-0.06, 0.06), y + 0.02, z + rr(-0.06, 0.06), dx * v + rr(-0.75, 0.75) * v, rr(0.8, 2.1) * v + dy * v, dz * v + rr(-0.75, 0.75) * v, 0.7, 14, rr(3, 7), rr(0.010, 0.034) * S, rr(0.7, 1.1), 0, C[0] * k, C[1] * k, C[2] * k, 0, rr(-7, 7)); }
        for (let i = 0; i < 4; i++) this._soft(1, x + rr(-0.08, 0.08), y + 0.05, z + rr(-0.08, 0.08), rr(-0.25, 0.25), rr(0.1, 0.45), rr(-0.25, 0.25), rr(1, 2), rr(0.09, 0.18) * S, 2, 0, 0.26, 0.19, 0.12);
      } else if (type === 'pollen') {
        const C = c || GOLD; for (let i = N(38); i > 0; i--) { const V = rr(0.12, 0.6) * v, a = rnd() * TAU; this._soft(2, x + rr(-0.012, 0.012), y + rr(-0.008, 0.012), z + rr(-0.012, 0.012), dx * V + Math.cos(a) * V * 0.7, dy * V + rr(0.02, 0.4) * v, dz * V + Math.sin(a) * V * 0.7, rr(1.6, 3.6), rr(0.0026, 0.0058) * S, 3, 0.03, C[0] * 1.15, C[1] * 1.05, C[2]); }
        for (let i = 0; i < 3; i++) this._soft(1, x, y, z, dx * 0.2 + rr(-0.15, 0.15), 0.12, dz * 0.2 + rr(-0.15, 0.15), rr(1, 1.8), rr(0.05, 0.08) * S, 2.5, 0, C[0] * 0.55, C[1] * 0.55, C[2] * 0.55);
      } else if (type === 'petales' || type === 'feuilles') {
        const leaf = type === 'feuilles', C = c || (leaf ? GREEN : PINK); for (let i = N(14); i > 0; i--) { const k = rr(0.8, 1.15); this._flake(leaf ? 0 : 1, x + rr(-0.05, 0.05), y + rr(-0.03, 0.05), z + rr(-0.05, 0.05), dx * v + rr(-0.8, 0.8) * v, dy * v + rr(0.4, 1.7) * v, dz * v + rr(-0.8, 0.8) * v, 2.8, leaf ? rr(0.9, 1.3) : rr(0.5, 0.85), rr(5, 12), (leaf ? rr(0.035, 0.07) : rr(0.012, 0.024)) * S, leaf ? 0.45 : 0.7, leaf ? 0.5 : 0, Math.min(1, C[0] * k), Math.min(1, C[1] * k), Math.min(1, C[2] * k), rr(0.12, 0.3), rr(-3, 3)); }
      } else if (type === 'graines') {
        const C = c || SEED; for (let i = N(10); i > 0; i--) { const k = rr(0.75, 1.2); this._flake(4, x + rr(-0.02, 0.02), y, z + rr(-0.02, 0.02), dx * 1.6 * v + rr(-0.5, 0.5), dy * 1.6 * v + rr(0.2, 0.9), dz * 1.6 * v + rr(-0.5, 0.5), 0.35, 28, rr(3, 6), rr(0.004, 0.008) * S, rr(0.6, 0.9), 0, C[0] * k, C[1] * k, C[2] * k, 0, rr(-6, 6)); }
      } else if (type === 'etincelles') {
        for (let i = N(42); i > 0; i--) { const a = rnd() * TAU, e = rr(-0.5, 1), V = rr(0.15, 0.95) * v, h = Math.sqrt(Math.max(0, 1 - e * e)); this._soft(3, x + Math.cos(a) * h * 0.03, y + e * 0.03, z + Math.sin(a) * h * 0.03, dx * V + Math.cos(a) * h * V, dy * V + e * V, dz * V + Math.sin(a) * h * V, rr(0.9, 2.4), rr(0.012, 0.03) * S, 2.2, -0.12, c ? c[0] : 1, c ? c[1] : 1, c ? c[2] : 1, rr(0, 0.15)); }
      }
    }
    // une goutte, et l'éclaboussure qu'elle fera en touchant le sol
    _drop(x, y, z, vx, vy, vz, size, c, delay) {
      const k = 0.45, vt = 9.8 / k; let t = 0.6; for (let i = 0; i < 5; i++) { const E = Math.exp(-k * t), e = (1 - E) / k, q = t - e, gy = GG.terrain.surface(x + vx * e, z + vz * e) + 0.02, f = y + vy * e - vt * q - gy, d = vy * E - vt * (1 - E); if (d < -0.05) t = clamp(t - f / d, 0.03, 3); else t += 0.3; }
      const r = c ? c[0] : 1, g = c ? c[1] : 1, b = c ? c[2] : 1; this._soft(0, x, y, z, vx, vy, vz, t, size, k, vt, r, g, b, delay);
      if (rnd() < 0.5) { const e = (1 - Math.exp(-k * t)) / k, gx = x + vx * e, gz = z + vz * e, gy = GG.terrain.surface(gx, gz) + 0.02; for (let i = 0; i < 2; i++) this._soft(0, gx, gy, gz, rr(-0.5, 0.5), rr(0.6, 1.3), rr(-0.5, 0.5), rr(0.14, 0.24), size * 0.55, k, vt, r, g, b, (delay || 0) + t); }
      return t;
    }

    /* ---------- pluie, neige, brume, poussières, lucioles : seuls quelques uniforms changent ---------- */
    _ambient(dt) {
      const g = this.gfx, W = this.game.world, w = W.weather, y = W.yearFrac, u = g.u, wd = u.uWind.value, cam = g.camera, C = this.u.uCtr.value, night = u.uNight.value, F = this._fwd.set(0, 0, -1).applyQuaternion(cam.quaternion), n = this.count;
      this.u.uPx.value = 2 * Math.tan(cam.fov * Math.PI / 360) / Math.max(200, g.height) * (g.height > 1300 ? 1.25 : 1); C.copy(cam.position).addScaledVector(F, 4.2); if (F.y > -0.7) C.y = cam.position.y + 1.6 + 2.2 * Math.max(F.y, 0);
      const drift = (o, vx, vy, vz, bx, by, bz) => { o.x = (o.x + vx * dt) % (bx * 64); o.y = (o.y + vy * dt) % (by * 64); o.z = (o.z + vz * dt) % (bz * 64); };
      const set = (c, amt, count) => { c.u.uAmt.value = amt; c.mesh.visible = amt > 0.004 && count > 0; c.geo.instanceCount = count; };
      const rain = w.rain || 0, snow = w.snow || 0; set(this.rain, Math.min(1, 0.25 + rain) * (rain > 0.01 ? 1 : 0), Math.round(n.rain * smooth(0, 0.9, rain))); if (rain > 0.01) { const V = this.rain.u.uVel.value.set(wd.x * wd.z * 3.4, -9.2, wd.y * wd.z * 3.4); drift(this.rain.u.uOff.value, V.x, V.y, V.z, 24, 13, 24); }
      set(this.splash, rain > 0.02 ? Math.min(1, rain * 1.2) : 0, n.splash);
      set(this.snow, snow, Math.round(n.snow * smooth(0, 0.7, snow))); if (snow > 0.004) { const s = 0.75 + 0.5 * wob(this.now * 0.3, 2) * wd.z; drift(this.snow.u.uOff.value, wd.x * wd.z * 1.7 * s, -0.95, wd.y * wd.z * 1.7 * s, 46 * 13, 16, 46 * 13); }
      const warm = smooth(0.02, 0.12, y) * (1 - smooth(0.66, 0.8, y)), dry = (1 - smooth(0.0, 0.2, rain)) * (1 - smooth(0, 0.2, snow)); set(this.motes, (1 - smooth(0.15, 0.5, night)) * dry * (0.3 + 0.7 * warm), n.motes); drift(this.motes.u.uOff.value, wd.x * wd.z * 0.32, -0.018, wd.y * wd.z * 0.32, 11, 5.5, 11);
      const lu = smooth(0.13, 0.22, y) * (1 - smooth(0.46, 0.54, y)) * smooth(0.45, 0.85, night) * dry; set(this.glow, lu, n.glow); this.glow.u.uGlow.value = 2.2 / Math.max(0.5, g.exposure);
      set(this.mist, w.mist || 0, n.mist); drift(this.mist.u.uOff.value, wd.x * (0.25 + wd.z), 0, wd.y * (0.25 + wd.z), 96 * 5, 1, 96 * 5);
    }

    update(dt) {
      this.now = this.gfx.time + dt; const q = this.quota; q.seed = Math.min(30, q.seed + dt * 16); q.fall = Math.min(220, q.fall + dt * 60);
      if (dt > 0) { this._insects(dt); this._dragonflies(dt); this._birds(dt); this._falling(dt); this._ambient(dt); for (let i = 0; i < 3; i++) { this.near[i].flush(); this.far[i].flush(); } this.flies.flush(); this.drag.flush(); this.membranes.flush(); this.birdCrowd.flush(); }
      this.flakes.flush(this.now); this.softs.flush(this.now);
    }
  }
  const UP = [0, 1, 0], EX = [1, 0, 0], EMPTY = [], EMPTY_O = {}, SOIL = [0.075, 0.046, 0.026], GOLD = [0.92, 0.58, 0.07], GREEN = [0.09, 0.17, 0.03], PINK = [0.8, 0.42, 0.55], SEED = [0.16, 0.09, 0.04], s2 = b => b.s2;
  GG.Fauna = Fauna;
})(globalThis.GG);
