/* Genetic Garden — l'outil tenu en main : neuf petits modèles procéduraux, éclairés comme le reste du pré,
   dessinés dans une tranche de profondeur réservée (ils ne traversent jamais le décor) et avec leur propre focale. */
'use strict';
(function (GG) {
  const T = THREE, { clamp, clamp01, lerp, smooth, TAU, V } = GG;
  const FOV = 46, IDS = ['loupe', 'pinceau', 'semoir', 'secateur', 'greffoir', 'arrosoir', 'compost', 'prisme', 'beche'];
  const calm = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };

  /* ---------- petit atelier de géométrie ----------
     Tout est fondu dans un seul tampon par pièce : position, normale, couleur, matière (genre, brillance, métal, libre).
     genres : 0 uni, 1 bois veiné, 2 métal, 3 terre, 4 poils du pinceau, 5 feuille, 6 pomme percée, 7 douelles du seau */
  const BRASS = [0.78, 0.5, 0.17], STEEL = [0.62, 0.64, 0.66], ZINC = [0.5, 0.54, 0.57], IRON = [0.13, 0.13, 0.135];
  const m4 = (p, r, s) => new T.Matrix4().compose(new T.Vector3(...(p || [0, 0, 0])), new T.Quaternion().setFromEuler(new T.Euler(...(r || [0, 0, 0]))), new T.Vector3(...(s === undefined ? [1, 1, 1] : s.length ? s : [s, s, s])));
  class Kit {
    constructor() { this.p = []; this.n = []; this.c = []; this.m = []; this.i = []; }
    add(geo, col, mat, M) {
      if (M) geo.applyMatrix4(M); const a = geo.attributes.position, n = geo.attributes.normal, o = this.p.length / 3, tmp = [0, 0, 0], fm = typeof mat === 'function';
      for (let i = 0; i < a.count; i++) {
        const x = a.getX(i), y = a.getY(i), z = a.getZ(i), c = typeof col === 'function' ? col(x, y, z, tmp) : col;
        this.p.push(x, y, z); this.n.push(n.getX(i), n.getY(i), n.getZ(i)); this.c.push(c[0], c[1], c[2]); const q = fm ? mat(i) : mat; this.m.push(q[0], q[1], q[2] || 0, q[3] || 0);
      }
      if (geo.index) for (let i = 0; i < geo.index.count; i++) this.i.push(o + geo.index.getX(i)); else for (let i = 0; i < a.count; i++) this.i.push(o + i);
      geo.dispose(); return this;
    }
    build() {
      const g = new T.BufferGeometry(), f = (k, a, n) => g.setAttribute(k, new T.BufferAttribute(new Float32Array(a), n));
      f('position', this.p, 3); f('normal', this.n, 3); f('aCol', this.c, 3); f('aMat', this.m, 4); g.setIndex(this.i); return g;
    }
  }
  const lathe = (prof, seg) => { const g = new T.LatheGeometry(prof.map(p => new T.Vector2(Math.max(0, p[0]), p[1])), seg || 28); return g; };
  const ball = (r, d) => new T.IcosahedronGeometry(r, d === undefined ? 2 : d);
  // tube le long d'une courbe lisse passant par pts ; rads : rayon à chaque point ; k : aplatissement
  function tube(pts, rads, seg, sub, k) {
    const cv = new T.CatmullRomCurve3(pts.map(p => new T.Vector3(...p))), n = (pts.length - 1) * (sub || 5), R = seg || 10, P = [], N = [], I = [], p = new T.Vector3(), t = new T.Vector3(); let u = null;
    for (let i = 0; i <= n; i++) {
      const s = i / n; cv.getPoint(s, p); cv.getTangent(s, t); const d = [t.x, t.y, t.z]; u = V.perp(d, u || (Math.abs(d[0]) < 0.8 ? [1, 0, 0] : [0, 0, 1])); const w = V.cross(d, u);
      const f = s * (rads.length - 1), j = Math.min(rads.length - 2, Math.floor(f)), r = rads.length > 1 ? lerp(rads[j], rads[j + 1], f - j) : rads[0];
      for (let q = 0; q <= R; q++) { const a = q / R * TAU, c = Math.cos(a), e = Math.sin(a) * (k || 1); P.push(p.x + (u[0] * c + w[0] * e) * r, p.y + (u[1] * c + w[1] * e) * r, p.z + (u[2] * c + w[2] * e) * r); const nn = V.norm([u[0] * c * (k || 1) + w[0] * Math.sin(a), u[1] * c * (k || 1) + w[1] * Math.sin(a), u[2] * c * (k || 1) + w[2] * Math.sin(a)]); N.push(...nn); }
    }
    for (let i = 0; i < n; i++) for (let q = 0; q < R; q++) { const a = i * (R + 1) + q, b = a + R + 1; I.push(a, a + 1, b, b, a + 1, b + 1); }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(N, 3)); g.setIndex(I); return g;
  }
  // plaque découpée, chanfreinée ; pts : contour lissé
  function plate(pts, depth, bevel, smoothIt) {
    const sh = new T.Shape(); if (smoothIt) { sh.moveTo(...pts[0]); sh.splineThru(pts.slice(1).map(p => new T.Vector2(...p))); } else pts.forEach((p, i) => i ? sh.lineTo(...p) : sh.moveTo(...p)); sh.closePath();
    const g = new T.ExtrudeGeometry(sh, { depth, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2, curveSegments: 6 }); g.translate(0, 0, -depth / 2); g.deleteAttribute('uv'); return g;
  }
  // surface paramétrée (u, v) -> point ; normales calculées
  function sheet(nu, nv, f) {
    const P = [], I = []; for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) P.push(...f(i / nu, j / nv)); for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = j * (nu + 1) + i, b = a + nu + 1; I.push(a, a + 1, b, b, a + 1, b + 1); }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(P, 3)); g.setIndex(I); g.computeVertexNormals(); return g;
  }
  const metal = r => [2, 0.6, 1, r === undefined ? 0.25 : r], wood = g => [1, g === undefined ? 0.35 : g, 0, 0];
  const WALNUT = [0.075, 0.032, 0.015], ASH = [0.27, 0.165, 0.08], turned = (prof, seg) => lathe(prof, seg || 26);

  /* ---------- les modèles : unités en mètres, l'outil pointe vers +y ---------- */
  const MODELS = {
    loupe() {
      const k = new Kit(), R = 0.052;
      k.add(new T.TorusGeometry(R, 0.0042, 14, 64), BRASS, metal(0.12)); k.add(new T.TorusGeometry(R - 0.0008, 0.0026, 10, 64), BRASS, metal(0.2), m4([0, 0, 0.0036])); k.add(new T.TorusGeometry(R - 0.0008, 0.0026, 10, 64), BRASS, metal(0.2), m4([0, 0, -0.0036]));
      for (let i = 0; i < 4; i++) { const a = i * TAU / 4 + 0.78; k.add(lathe([[0, 0.0016], [0.0021, 0.0014], [0.0023, 0], [0.0021, -0.0014], [0, -0.0016]], 10), BRASS, metal(0.1), m4([Math.cos(a) * (R + 0.0044), Math.sin(a) * (R + 0.0044), 0], [0, 0, a - Math.PI / 2])); }
      k.add(turned([[0, -0.052], [0.0055, -0.053], [0.0062, -0.058], [0.0042, -0.061], [0.0042, -0.066], [0.0068, -0.0675], [0.0072, -0.07], [0.0068, -0.0725], [0.005, -0.074], [0.0062, -0.083], [0.0078, -0.085], [0.0078, -0.0885], [0, -0.089]]), BRASS, metal(0.15));
      k.add(turned([[0.0066, -0.088], [0.0084, -0.096], [0.0098, -0.112], [0.0094, -0.132], [0.0078, -0.15], [0.0084, -0.165], [0.0104, -0.176], [0.0098, -0.187], [0.005, -0.193], [0, -0.194]]), WALNUT, wood(0.8));
      k.add(turned([[0.0099, -0.1115], [0.0104, -0.1125], [0.0104, -0.1145], [0.0099, -0.1155]]), BRASS, metal(0.15));
      const lens = new Kit(); for (const s of [1, -1]) lens.add(sheet(40, 8, (u, v) => { const r = v * (R - 0.0015), a = u * TAU * s; return [Math.cos(a) * r, Math.sin(a) * r, s * 0.0052 * (1 - v * v)]; }), [1, 1, 1], [0, 1, 0, 0]);
      return { solid: k.build(), glass: lens.build() };
    },
    pinceau() {
      const k = new Kit(), lac = [0.016, 0.06, 0.045];
      k.add(turned([[0, -0.17], [0.0022, -0.168], [0.0031, -0.15], [0.0036, -0.09], [0.0052, -0.035], [0.0058, -0.01], [0.005, 0.012], [0.0044, 0.02]], 22), (x, y, z, o) => { const b = y < -0.158 ? 1 : 0; o[0] = lerp(lac[0], 0.6, b); o[1] = lerp(lac[1], 0.36, b); o[2] = lerp(lac[2], 0.1, b); return o; }, [0, 0.95, 0]);
      k.add(turned([[0.0046, 0.017], [0.0049, 0.0175], [0.0049, 0.0215], [0.0044, 0.022], [0.0045, 0.0265], [0.0049, 0.0272], [0.0049, 0.0295], [0.0044, 0.0302], [0.0043, 0.046], [0.004, 0.0475]], 22), BRASS, metal(0.1));
      const tuft = (r0, r1, L, col) => sheet(26, 10, (u, v) => { const a = u * TAU, w = (r0 + (r1 - r0) * Math.sin(Math.PI * Math.pow(v, 0.7) * 0.62)) * Math.pow(1 - v, 0.55 - 0.1 * v) * (1 + 0.06 * Math.sin(a * 9) * v), b = v * v * 0.003; return [Math.cos(a) * w + b, 0.0455 + L * v, Math.sin(a) * w * 0.92]; });
      k.add(tuft(0.0042, 0.0098, 0.034), [0.32, 0.2, 0.1], [4, 0.1, 0, 0]);
      for (let i = 0; i < 26; i++) { const a = i * 2.4, r = 0.0015 + 0.0035 * GG.hash01(i, 1), h = 0.024 + 0.012 * GG.hash01(i, 2); k.add(tube([[Math.cos(a) * r, 0.05, Math.sin(a) * r], [Math.cos(a) * r * 1.35, 0.05 + h * 0.55, Math.sin(a) * r * 1.35], [Math.cos(a) * r * 0.55 + 0.002, 0.047 + h, Math.sin(a) * r * 0.55]], [0.0005, 0.00012], 4, 3), [0.38, 0.24, 0.12], [4, 0.1, 0, 0]); }
      return { solid: k.build() };
    },
    semoir() {
      const k = new Kit(), W = 0.037, H = 0.1, paper = [0.42, 0.33, 0.2];
      const face = s => (u, v) => { const x = (u * 2 - 1) * W, y = v * H, e = 1 - Math.pow(Math.abs(u * 2 - 1), 3), low = Math.pow(1 - v, 0.6), open = smooth(0.55, 1, v); return [x * (1 - 0.03 * open), y + (v > 0.99 ? 0.0012 * Math.sin(u * 47) + 0.0008 * Math.sin(u * 113) : 0) - (s < 0 ? 0 : 0.006 * open * e), s * (0.0012 + e * (0.0075 * low * smooth(0, 0.12, v) + 0.0085 * open))]; };
      const front = new T.BufferGeometry(); { const g = sheet(18, 24, face(1)), n = g.attributes.position.count, uv = []; for (let j = 0; j <= 24; j++) for (let i = 0; i <= 18; i++) uv.push(i / 18, j / 24); front.copy(g); front.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); void n; }
      k.add(sheet(18, 24, (u, v) => face(-1)(1 - u, v)), paper, [0, 0.05, 0]);
      for (const s of [-1, 1]) k.add(sheet(3, 24, (u, v) => { const a = face(1)(s > 0 ? 1 : 0, v), b = face(-1)(s > 0 ? 1 : 0, v), q = s > 0 ? u : 1 - u; return [a[0] + s * 0.0006 * Math.sin(q * Math.PI), lerp(a[1], b[1], q), lerp(a[2], b[2], q)]; }), paper, [0, 0.05, 0]);
      k.add(tube([[-W, 0.0012, 0], [0, 0.0008, 0], [W, 0.0012, 0]], [0.0016], 6, 6), [0.34, 0.26, 0.15], [0, 0.05, 0]);
      for (let i = 0; i < 46; i++) { const a = GG.hash01(i, 5) * 2 - 1, b = GG.hash01(i, 6) * 2 - 1, d = GG.hash01(i, 7); k.add(ball(0.0023, 1), d < 0.5 ? [0.1, 0.055, 0.025] : [0.2, 0.12, 0.05], [0, 0.55, 0], m4([a * W * 0.8, 0.079 + 0.007 * d - 0.004 * a * a, b * 0.0052 * (1 - a * a * 0.6)], [d * 9, a * 7, b * 5], [0.75, 1.15, 0.7])); }
      return { solid: k.build(), front };
    },
    secateur() {
      const A = new Kit(), B = new Kit(), C = new Kit(), red = [0.17, 0.011, 0.009];
      A.add(plate([[-0.0105, -0.006], [-0.0128, 0.006], [-0.0142, 0.02], [-0.0108, 0.036], [-0.002, 0.05], [0.0098, 0.0585], [0.0092, 0.046], [0.006, 0.03], [0.0062, 0.014], [0.0098, 0.003], [0.007, -0.008]], 0.0022, 0.0009, true), (x, y, z, o) => { const e = smooth(-0.004, 0.003, x - 0.011 * smooth(0.0, 0.06, y)); o[0] = lerp(0.72, 0.42, e); o[1] = lerp(0.74, 0.44, e); o[2] = lerp(0.76, 0.47, e); return o; }, metal(0.16), m4([0, 0, 0.0021]));
      B.add(plate([[0.0105, -0.006], [0.0132, 0.006], [0.0178, 0.02], [0.0186, 0.034], [0.0146, 0.047], [0.0118, 0.0505], [0.0124, 0.04], [0.0096, 0.026], [0.0022, 0.014], [-0.0088, 0.006], [-0.008, -0.007]], 0.0032, 0.0012, true), [0.3, 0.31, 0.33], metal(0.42), m4([0, 0, -0.0021]));
      const grip = (K, s) => {
        K.add(tube([[0, -0.002, 0], [s * 0.0085, -0.014, 0], [s * 0.0145, -0.028, 0]], [0.0068, 0.0058], 12, 4, 0.55), [0.3, 0.31, 0.33], metal(0.4));
        K.add(tube([[s * 0.0125, -0.022, 0], [s * 0.0205, -0.042, 0], [s * 0.0235, -0.068, 0], [s * 0.0205, -0.094, 0], [s * 0.0165, -0.114, 0], [s * 0.0185, -0.126, 0]], [0.0064, 0.0078, 0.0082, 0.0076, 0.0078, 0.006], 14, 5, 0.78), red, [0, 0.85, 0]);
        K.add(ball(0.0059, 2), red, [0, 0.85, 0], m4([s * 0.0185, -0.126, 0], [0, 0, 0], [1, 0.8, 0.8]));
        for (let i = 0; i < 4; i++) K.add(tube([[s * 0.031, -0.055 - i * 0.009, 0.0035], [s * 0.0325, -0.055 - i * 0.009, 0], [s * 0.031, -0.055 - i * 0.009, -0.0035]], [0.0009], 5, 3), [0.06, 0.005, 0.004], [0, 0.5, 0]);
      };
      grip(A, 1); grip(B, -1);
      C.add(lathe([[0, 0.0066], [0.0044, 0.0064], [0.0052, 0.0054], [0.0052, 0.0034], [0.0074, 0.003], [0.0074, -0.0038], [0.0046, -0.0042], [0.0042, -0.0062], [0, -0.0064]], 6), STEEL, metal(0.3), m4([0, 0, 0], [Math.PI / 2, 0, 0]));
      const coil = []; for (let i = 0; i <= 54; i++) { const a = i / 54; coil.push([lerp(-0.0125, 0.0125, a), -0.031 + 0.0036 * Math.sin(a * 40), 0.0036 * Math.cos(a * 40)]); } C.add(tube(coil, [0.00075], 5, 1), STEEL, metal(0.3));
      return { solid: C.build(), a: A.build(), b: B.build() };
    },
    greffoir() {
      const k = new Kit(), out = [[-0.0078, 0.0], [-0.0092, -0.02], [-0.0098, -0.045], [-0.009, -0.072], [-0.0055, -0.086], [0.002, -0.0885], [0.0072, -0.082], [0.0082, -0.06], [0.0068, -0.035], [0.0074, -0.014], [0.0078, 0.0]];
      k.add(plate(out, 0.0062, 0.0022, true), [0.1, 0.045, 0.02], wood(0.75)); k.add(plate(out.map(p => [p[0] * 0.98, p[1] * 0.995]), 0.0018, 0.0004, true), BRASS, metal(0.2), m4([0, 0, 0], [0, 0, 0], [1.05, 1.012, 1]));
      k.add(plate([[-0.0088, -0.004], [-0.0084, 0.011], [0.0084, 0.011], [0.0086, -0.004]], 0.0066, 0.0022), BRASS, metal(0.14));
      for (const y of [-0.022, -0.062]) for (const z of [1, -1]) k.add(ball(0.0021, 1), BRASS, metal(0.12), m4([-0.001, y, z * 0.0052], [0, 0, 0], [1, 1, 0.45]));
      k.add(plate([[-0.0066, 0.008], [-0.0068, 0.05], [-0.0062, 0.064], [-0.002, 0.071], [0.0042, 0.066], [0.0062, 0.054], [0.0064, 0.008]], 0.0004, 0.0006), (x, y, z, o) => { const e = smooth(-0.001, -0.0062, x); o[0] = lerp(0.46, 0.8, e); o[1] = lerp(0.48, 0.82, e); o[2] = lerp(0.52, 0.85, e); return o; }, metal(0.1));
      k.add(plate([[0.0002, 0.0138], [0.0002, 0.042], [0.0014, 0.0445], [0.0026, 0.042], [0.0026, 0.0138]], 0.0018, 0.0002), [0.2, 0.21, 0.23], metal(0.3));
      return { solid: k.build() };
    },
    arrosoir() {
      const k = new Kit(), Z = metal(0.5); Z[0] = 2.5;
      k.add(lathe([[0, 0.004], [0.083, 0.004], [0.0845, 0], [0.087, 0.002], [0.087, 0.006], [0.0842, 0.009], [0.0825, 0.05], [0.0805, 0.0535], [0.0832, 0.057], [0.0806, 0.0605], [0.0782, 0.138], [0.0805, 0.141], [0.081, 0.145], [0.0785, 0.1475], [0.0758, 0.1445], [0.0752, 0.02], [0, 0.02]], 44), ZINC, Z);
      k.add(sheet(26, 6, (u, v) => { const a = Math.PI + u * Math.PI, r = 0.079 * v; return [Math.cos(a) * r, 0.1465 + 0.01 * (1 - v * v) * Math.sin(u * Math.PI), Math.sin(a) * r]; }), ZINC, Z);
      k.add(tube([[-0.079, 0.147, 0.0], [-0.03, 0.1535, -0.003], [0.03, 0.1535, -0.003], [0.079, 0.147, 0.0]], [0.0022], 8, 6), ZINC, Z);
      k.add(lathe([[0, 0.112], [0.0752, 0.112]], 36), [0.05, 0.075, 0.08], [0, 1, 0.4]);
      k.add(tube([[0, 0.153, -0.035], [0, 0.192, -0.028], [0, 0.214, 0.012], [0, 0.202, 0.062], [0, 0.158, 0.107], [0, 0.098, 0.122], [0, 0.062, 0.086]], [0.0052, 0.0062, 0.0075, 0.0082, 0.0075, 0.006, 0.005], 12, 5, 0.6), ZINC, Z);
      k.add(tube([[0, 0.034, -0.074], [0, 0.058, -0.112], [0, 0.112, -0.168], [0, 0.176, -0.226]], [0.021, 0.0165, 0.0125, 0.0098], 16, 6), ZINC, Z);
      k.add(tube([[0, 0.128, -0.078], [0, 0.129, -0.12], [0, 0.128, -0.178]], [0.0026], 7, 4), ZINC, Z);
      const M = m4([0, 0.17, -0.2205], [-0.72, 0, 0]); for (const y of [0.0]) void y;
      k.add(lathe([[0.0102, 0], [0.0128, 0.002], [0.0128, 0.007], [0.0106, 0.009], [0.0122, 0.018], [0.029, 0.042], [0.0315, 0.0435], [0.0325, 0.046], [0.0312, 0.0485]], 30), BRASS, metal(0.3), M.clone());
      k.add(lathe([[0.031, 0.0484], [0.024, 0.0512], [0.012, 0.0532], [0, 0.0538]], 30), BRASS, [6, 0.6, 1, 0.3], M.clone());
      return { solid: k.build(), rose: M.clone().multiply(m4([0, 0.054, 0])) };
    },
    compost() {
      const k = new Kit(), h = 0.13, hand = [0.15, 0.09, 0.044];
      k.add(lathe([[0, 0.004], [0.064, 0.004], [0.066, 0], [0.069, 0.001], [0.0705, 0.006], [0.087, h - 0.002], [0.0868, h], [0.0805, h], [0.0798, h - 0.004], [0.077, 0.1]], 60), hand, [7, 0.25, 0]);
      for (const [y, w] of [[0.022, 0.011], [0.098, 0.012]]) { const r = q => 0.0699 + (0.087 - 0.0705) * q / h + 0.0012; k.add(lathe([[r(y) - 0.0015, y], [r(y), y + 0.0004], [r(y + w), y + w - 0.0004], [r(y + w) - 0.0015, y + w]], 60), IRON, metal(0.55)); k.add(ball(0.0022, 1), IRON, metal(0.4), m4([r(y) * 0.72, y + w / 2, r(y) * 0.72])); }
      const bump = (x, z) => 0.021 * (1 - (x * x + z * z) / 0.0062) + 0.007 * GG.noise2(x * 62 + 3, z * 62) + 0.0035 * GG.noise2(x * 160, z * 160 + 7);
      k.add(sheet(48, 16, (u, v) => { const a = u * TAU, r = v * 0.0792, x = Math.cos(a) * r, z = Math.sin(a) * r; return [x, 0.111 + Math.max(-0.004, bump(x, z)), z]; }), [0.036, 0.0215, 0.0125], [3, 0.12, 0]);
      const at = i => { const a = i * 2.39996, r = 0.073 * Math.sqrt(GG.hash01(i, 21)), x = Math.cos(a) * r, z = Math.sin(a) * r; return [x, 0.111 + bump(x, z), z]; };
      for (let i = 0; i < 110; i++) { const s = 0.0022 + 0.0044 * Math.pow(GG.hash01(i, 22), 2), q = GG.hash01(i, 23), p = at(i); k.add(ball(s, 1), q < 0.75 ? [0.03 + 0.02 * q, 0.018 + 0.011 * q, 0.0105] : [0.07, 0.045, 0.024], [3, 0.1, 0], m4([p[0], p[1] + s * 0.4, p[2]], [q * 9, i, q * 4], [1, 0.75, 0.9])); }
      for (let i = 0; i < 15; i++) { const p = at(i + 200), a = GG.hash01(i, 24) * TAU, l = 0.008 + 0.012 * GG.hash01(i, 25); k.add(tube([[p[0] - Math.cos(a) * l, p[1] + 0.002, p[2] - Math.sin(a) * l], [p[0], p[1] + 0.006, p[2]], [p[0] + Math.cos(a) * l, p[1] + 0.003, p[2] + Math.sin(a) * l]], [0.0008], 5, 3), [0.26, 0.18, 0.075], [0, 0.2, 0]); }
      for (let i = 0; i < 9; i++) { const p = at(i + 330); leafInto(k, [p[0], p[1] + 0.004, p[2]], V.norm([Math.cos(i * 2.1), 0.25, Math.sin(i * 2.1)]), [0, 1, 0], 0.019 + 0.008 * GG.hash01(i, 26), 0.55, 0.4, 0, i % 3 ? [0.15, 0.06, 0.02] : [0.07, 0.07, 0.02], 0.3); }
      for (const s of [-1, 1]) k.add(ball(0.0045, 1), IRON, metal(0.45), m4([s * 0.0868, 0.118, 0], [0, 0, 0], [0.7, 1.4, 1]));
      const arc = []; for (let i = 0; i <= 8; i++) { const a = Math.PI * i / 8; arc.push([-Math.cos(a) * 0.09, 0.119 + Math.sin(a) * 0.088, Math.sin(a) * 0.026]); } k.add(tube(arc, [0.0021], 7, 4), IRON, metal(0.45));
      k.add(tube([[-0.024, 0.2045, 0.0252], [0, 0.2072, 0.026], [0.024, 0.2045, 0.0252]], [0.0062, 0.0076, 0.0062], 14, 5), ASH, wood(0.4));
      return { solid: k.build() };
    },
    prisme() {
      const k = new Kit(), L = 0.092, up = 0.012;
      k.add(turned([[0, -0.052], [0.005, -0.054], [0.0056, -0.058], [0.004, -0.062], [0.0066, -0.066], [0.0066, -0.069], [0, -0.07]]), BRASS, metal(0.12)); k.add(turned([[0.0058, -0.069], [0.0078, -0.078], [0.0088, -0.098], [0.0074, -0.122], [0.0086, -0.144], [0.0078, -0.155], [0, -0.158]]), WALNUT, wood(0.8));
      const y0 = up - L / 2 - 0.006, y1 = up + L / 2 + 0.006;
      k.add(tube([[0, -0.054, 0], [0.012, -0.0525, 0], [0.031, -0.046, 0], [0.0375, -0.03, 0], [0.038, up, 0], [0.0372, y1 - 0.008, 0], [0.03, y1 + 0.003, 0], [0.014, y1 + 0.0062, 0], [0, y1 + 0.0062, 0]], [0.0033, 0.003, 0.0028, 0.0026, 0.0026, 0.0026, 0.0026, 0.0026, 0.003], 10, 5), BRASS, metal(0.14));
      k.add(ball(0.0042, 2), BRASS, metal(0.1), m4([0, y1 + 0.0072, 0])); k.add(turned([[0.0022, y0 - 0.008], [0.0022, y0 + 0.004]]), BRASS, metal(0.2)); k.add(turned([[0.0022, y1 - 0.004], [0.0022, y1 + 0.007]]), BRASS, metal(0.2));
      const caps = new Kit(); for (const [y, s] of [[y0 + 0.004, 1], [y1 - 0.004, -1]]) { const g = new T.CylinderGeometry(0.0245, 0.0245, 0.0036, 3).toNonIndexed(); g.computeVertexNormals(); caps.add(g, BRASS, metal(0.16), m4([0, y, 0])); caps.add(lathe([[0.007, 0], [0.006, 0.003], [0.003, 0.005]], 14), BRASS, metal(0.12), m4([0, y - s * 0.001, 0], [s > 0 ? Math.PI : 0, 0, 0])); }
      const gl = new Kit(), g = new T.CylinderGeometry(0.0232, 0.0232, L, 3).toNonIndexed(); g.computeVertexNormals(); gl.add(g, [1, 1, 1], [1, 1, 0, 0], m4([0, up, 0]));
      return { solid: k.build(), caps: caps.build(), prism: gl.build() };
    },
    beche() {
      const k = new Kit(), W = 0.058, H = 0.155, cut = u => 0.018 * Math.pow(Math.abs(u), 2.6);
      const f = off => (a, b) => { const u = a * 2 - 1, y = lerp(H - cut(u) , 0, 1 - b) + (b === 0 ? 0 : 0), w = W * lerp(1, 0.93, b), z = 0.021 * (1 - u * u) * lerp(1, 0.7, b) - 0.016 * b * b; return [u * w, y, z + off]; };
      const steel = (x, y, z, o) => { const e = smooth(0.085, 0.15, y + 0.6 * Math.abs(x)); o[0] = lerp(0.19, 0.6, e); o[1] = lerp(0.187, 0.6, e); o[2] = lerp(0.185, 0.6, e); return o; };
      k.add(sheet(22, 20, f(0.0011)), steel, metal(0.5)); k.add(sheet(22, 20, (a, b) => f(-0.0011)(1 - a, b)), steel, metal(0.5));
      for (const s of [-1, 1]) k.add(tube([[s * 0.016, 0.0005, 0.0128], [s * 0.036, 0.0005, 0.0075], [s * W, 0.0005, -0.0008]], [0.0036, 0.0034, 0.0026], 9, 4, 0.7), [0.2, 0.205, 0.215], metal(0.4));
      k.add(tube([[0, 0.066, 0.0142], [0, 0.035, 0.0175], [0, 0, 0.0185], [0, -0.075, 0.0185]], [0.0022, 0.0105, 0.0142, 0.0148], 16, 6), [0.17, 0.175, 0.185], metal(0.42));
      for (const y of [-0.022, -0.055]) k.add(ball(0.0033, 1), [0.3, 0.3, 0.32], metal(0.3), m4([0, y, 0.033], [0, 0, 0], [1, 1, 0.5]));
      k.add(tube([[0, -0.07, 0.0185], [0, -0.2, 0.0185], [0, -0.46, 0.0215]], [0.0136, 0.0128, 0.0134], 16, 7), ASH, wood(0.4));
      const soil = (x, y) => GG.noise2(x * 70 + 5, y * 70) + 0.4 * GG.noise2(x * 190, y * 190);
      for (let i = 0; i < 260; i++) { const u = (GG.hash01(i, 31) * 2 - 1) * 0.94, b = Math.pow(GG.hash01(i, 32), 0.42); if (soil(u * W, b * H) < 0.25 - 0.3 * smooth(0.6, 1, b)) continue; const p = f(0.0012)((u + 1) / 2, b * 0.99), s = 0.0009 + 0.0022 * Math.pow(GG.hash01(i, 33), 2.2); k.add(ball(s, 1), [0.045, 0.027, 0.015], [3, 0.1, 0], m4(p, [i, i * 2, 0], [1.2, 1.1, 0.7])); }
      return { solid: k.build() };
    },
  };

  // feuille plate légèrement creusée, ajoutée au tampon
  function leafInto(k, p, dir, up, len, width, tip, lobes, col, gloss) {
    const side = V.norm(V.cross(dir, up)), n = V.cross(side, dir), W = len * Math.min(0.55, width * 0.5);
    k.add(sheet(6, 18, (u, v) => {
      const x = u * 2 - 1; let w = Math.pow(Math.sin(Math.PI * Math.pow(clamp(v, 0.004, 0.999), 0.75)), lerp(0.7, 1.25, tip)); if (lobes) w *= 0.6 + 0.4 * Math.abs(Math.cos(v * Math.PI * lobes / 2));
      const s = x * w * W, y = len * v, h = Math.abs(x) * w * W * 0.45 - v * v * len * 0.28; return [0, 1, 2].map(i => p[i] + side[i] * s + dir[i] * y + n[i] * h);
    }), (x, y, z, o) => { o[0] = col[0]; o[1] = col[1]; o[2] = col[2]; return o; }, i => [5, gloss === undefined ? 0.35 : gloss, Math.floor(i / 7) / 18, (i % 7) / 3 - 1]);
  }
  // le rameau du greffon : son bois, ses feuilles et une fleur en bouton d'après son ADN
  function twig(genome) {
    const p = GG.express(genome), k = new Kit(), tree = p.kind === 'T', sin = p.sinuosity, L = 0.115, bark = tree ? p.colBark : p.colStem, dk = tree ? p.colBark2 : p.colStem;
    const pt = [0, 1, 2, 3, 4].map(i => [0.006 * sin * Math.sin(i * 2.1) * (i ? 1 : 0), L * (i / 4 - 0.36), 0.005 * sin * Math.cos(i * 1.7) * (i ? 1 : 0)]);
    k.add(tube(pt, tree ? [0.0042, 0.0037, 0.0031, 0.0025, 0.0014] : [0.0028, 0.0026, 0.0023, 0.0019, 0.0012], 10, 5), (x, y, z, o) => { const s = GG.noise2(x * 900, y * 240) * 0.5 + 0.5; for (let i = 0; i < 3; i++) o[i] = lerp(bark[i], dk[i], s * 0.7); return o; }, [0, 0.2, 0]);
    k.add(plate([[-0.0036, -0.0418], [0.0036, -0.0418], [0.0036, -0.041], [-0.0036, -0.041]], 0.0058, 0.0004), [0.62, 0.55, 0.34], [0, 0.1, 0]);
    const n = Math.round(4 + 4 * p.leafDensity), len = clamp(p.leafSize * 0.55, 0.026, 0.05); let az = 0.6;
    for (let i = 0; i < n; i++) {
      az += p.phyllotaxis * Math.PI / 180; const t = lerp(0.42, 1, i / (n - 1)), q = [0, 1, 2].map(j => { const f = t * 4, a = Math.min(3, Math.floor(f)); return lerp(pt[a][j], pt[a + 1][j], f - a); });
      const d = V.norm([Math.cos(az), lerp(0.35, 1.4, t), Math.sin(az) * 0.8]); leafInto(k, q, d, V.norm([-Math.cos(az) * d[1], Math.hypot(d[0], d[2]), -Math.sin(az) * d[1]]), len * lerp(1, 0.75, t), p.leafWidth, p.leafTip, p.leafLobes, p.colLeaf.map(c => c * 0.72));
    }
    const b = pt[4]; for (let i = 0; i < 5; i++) { const a = i / 5 * TAU; leafInto(k, b, V.norm([Math.cos(a) * 0.45, 1, Math.sin(a) * 0.45]), V.norm([-Math.cos(a), 0.45, -Math.sin(a)]), 0.013 + 0.12 * p.flowerSize, 0.9, 0.3, 0, p.colA, 0.2); }
    return k.build();
  }

  /* ---------- le sachet : papier kraft, portrait de la fleur, nom ---------- */
  function paintPacket(c, genome, name) {
    const g = c.getContext('2d'), W = c.width, H = c.height, r = new GG.RNG(41), p = genome ? GG.express(genome) : null;
    g.fillStyle = '#cdb68a'; g.fillRect(0, 0, W, H); for (let i = 0; i < 900; i++) { g.fillStyle = r.chance(0.5) ? 'rgba(90,60,25,.10)' : 'rgba(255,240,205,.12)'; g.fillRect(r.range(0, W), r.range(0, H), r.range(1, 9), 1); }
    if (!p) { g.strokeStyle = 'rgba(80,55,25,.5)'; g.lineWidth = 3; g.setLineDash([9, 7]); g.strokeRect(34, 74, W - 68, H - 170); g.setLineDash([]); return; }
    const band = GG.linToCss(p.colA), dark = '#3a2a16'; g.fillStyle = '#f0e6cb'; g.beginPath(); g.ellipse(W / 2, H * 0.415, W * 0.41, H * 0.3, 0, 0, 7); g.fill(); g.strokeStyle = band; g.lineWidth = 5; g.stroke(); g.strokeStyle = 'rgba(58,42,22,.55)'; g.lineWidth = 1.5; g.beginPath(); g.ellipse(W / 2, H * 0.415, W * 0.435, H * 0.32, 0, 0, 7); g.stroke();
    if (p.kind === 'T') { GG.drawLeaf(g, genome, W * 0.5, H * 0.575, H * 0.27, -2.2, 0); GG.drawLeaf(g, genome, W * 0.5, H * 0.575, H * 0.27, -0.95, 0); GG.drawFlower(g, genome, W * 0.5, H * 0.405, W * 0.2); }
    else { g.strokeStyle = GG.linToCss(p.colStem); g.lineWidth = 5; g.beginPath(); g.moveTo(W * 0.5, H * 0.415); g.quadraticCurveTo(W * 0.47, H * 0.575, W * 0.52, H * 0.7); g.stroke(); GG.drawLeaf(g, genome, W * 0.49, H * 0.615, W * 0.24, -0.6, 0); GG.drawFlower(g, genome, W * 0.5, H * 0.385, W * 0.29); }
    g.fillStyle = band; g.fillRect(0, H * 0.965, W, H * 0.035); g.fillStyle = dark; g.textAlign = 'center'; g.textBaseline = 'middle';
    const lines = (name || '').split(name && name.includes(' × ') ? ' × ' : ' '), hyb = name && name.includes(' × '); let s = 34; g.font = 'italic ' + s + 'px "Sitka Text", Constantia, Georgia, serif'; while (s > 16 && lines.some(l => g.measureText(l).width > W * 0.88)) { s -= 2; g.font = 'italic ' + s + 'px "Sitka Text", Constantia, Georgia, serif'; }
    lines.slice(0, 2).forEach((l, i) => g.fillText((hyb && i ? '× ' : '') + l, W / 2, H * 0.8 + i * s * 1.05));
  }

  /* ---------- shaders ---------- */
  const VERT = `attribute vec3 aCol; attribute vec4 aMat; uniform mat4 uHP; varying vec3 vW,vN,vP,vC; varying vec4 vM;
void main(){ vP=position; vC=aCol; vM=aMat; vec4 w=modelMatrix*vec4(position,1.0); vW=w.xyz; vN=mat3(modelMatrix)*normal; gl_Position=uHP*viewMatrix*w; gl_Position.z=gl_Position.z*0.05-0.95*gl_Position.w; }`;
  const ENV = `vec3 hEnv(vec3 R){ float n=ggNoise(R.xz*0.33+0.27).r; vec3 sky=mix(uFogCol,uSkyCol*1.15,smoothstep(0.05,0.8,R.y)); sky=mix(sky,vec3(dot(sky,vec3(0.3,0.55,0.15)))*vec3(1.02,1.0,0.97),0.45); vec3 gnd=mix(uGroundCol*0.55,uGroundCol*0.2,smoothstep(0.0,-0.8,R.y)); return mix(gnd,sky,smoothstep(0.02,0.16,R.y+(n-0.5)*0.22)); }
`;
  const FRAG = ENV + `uniform vec4 uTip; varying vec3 vW,vN,vP,vC; varying vec4 vM;
void main(){
  vec3 N=normalize(vN), V=normalize(cameraPosition-vW); if(!gl_FrontFacing) N=-N; vec3 a=vC; float k=vM.x, gl=vM.y, me=vM.z, ro=vM.w, ao=1.0, tr=0.0; vec3 tc=vec3(0.0);
  float fine=ggNoise(vP.xy*9.0+vP.z*7.0).g;
  if(k<0.5) a*=0.88+0.24*fine;
  else if(k<1.5){ float g=ggNoise(vec2((vP.x+vP.z*0.8)*26.0+ggNoise(vP.xy*2.0).r*0.35,vP.y*1.1)).g, f=ggNoise(vec2((vP.x+vP.z)*95.0,vP.y*4.0)).r; a*=0.55+0.75*g+0.25*(f-0.5); a=mix(a,a.gbr*0.9+a*0.3,0.08*f); }
  else if(k<2.2){ float s=ggNoise(vec2(vP.x*9.0+vP.z*7.0,vP.y*9.0)).g, w=ggNoise(vec2(vP.x*2.0+vP.z*2.0,vP.y*60.0)).a; ro=clamp(ro+(s-0.5)*0.3+(w-0.5)*0.05,0.02,1.0); a*=0.8+0.3*s; if(vM.w>0.45){ float u=smoothstep(0.5,0.72,ggNoise(vP.xy*4.2+vP.z*3.0).g+0.25*(ggNoise(vP.xy*21.0).a-0.5))*(1.0-smoothstep(0.1,0.145,vP.y)); a=mix(a,vec3(0.042,0.021,0.011)*(0.7+0.6*s),u*0.9); me*=1.0-0.93*u; } }
  else if(k<2.8){ vec2 q=vec2(atan(vP.x,vP.z)*0.35,vP.y*3.2)*1.1; float s=ggNoise(q).b, r=ggNoise(q*0.43+0.3).g; a*=0.86+0.2*s; a=mix(a,vec3(0.36,0.37,0.35),0.4*smoothstep(0.45,0.75,r)); ro=clamp(ro+0.22*(s-0.5)+0.3*smoothstep(0.45,0.8,r),0.1,1.0); }
  else if(k<3.5){ float s=ggNoise(vP.xz*30.0+vP.y*23.0).a, r=ggNoise(vP.xz*11.0+vP.y*9.0).g; a*=0.45+0.7*s+0.5*r; ao=0.75; N=normalize(N+(vec3(ggNoise(vP.xz*24.0).a,ggNoise(vP.zy*24.0+0.3).a,ggNoise(vP.xy*24.0+0.7).a)-0.5)*0.7); }
  else if(k<4.5){ float s=ggNoise(vec2(atan(vP.x,vP.z)*2.1,vP.y*2.0)).a, h=smoothstep(0.053,0.072,vP.y+0.004*s); a*=0.5+0.85*s; a=mix(a,uTip.rgb*(0.75+0.5*s),uTip.a*h); tr=0.35; tc=a; }
  else if(k<5.5){ float e=abs(ro), rib=1.0-smoothstep(0.03,0.1,e), vn=1.0-smoothstep(0.05,0.3,abs(fract(me*7.0-e*1.5)-0.5)*2.0); a*=0.8+0.3*fine; a*=1.0-0.18*(1.0-e)*(1.0-rib); a=mix(a,a*1.7+0.012,rib*0.55+vn*0.16*(1.0-rib)); ao=0.55+0.45*smoothstep(0.0,0.6,me); tr=0.35; tc=a*vec3(1.05,1.15,0.55); me=0.0; ro=0.0; }
  else if(k<6.5){ vec3 l=vP-vec3(0.0,0.17,-0.2205); vec2 e=vec2(l.x,dot(l,vec3(0.0,0.6594,0.7518)))*175.0; vec2 c=fract(e+vec2(0.5*floor(mod(e.y,2.0)),0.0))-0.5; float h=smoothstep(0.2,0.27,length(c)); a*=mix(0.05,1.0,h); me*=0.3+0.7*h; }
  else { float t=atan(vP.x,vP.z)*18.0/PI, c=abs(fract(t)-0.5)*2.0, id=floor(t); float g=ggNoise(vec2(fract(t)*0.18+id*0.137,vP.y*1.6)).g; a*=(0.5+0.8*g)*(0.75+0.5*ggHash1(id)); a*=mix(0.25,1.0,smoothstep(1.0,0.9,c)); if(vP.y<0.12&&length(vP.xz)<0.0785) ao=0.35; }
  vec3 c=ggLight(a,N,V,vW,tr,tc,ao,k>1.7&&k<2.8?0.0:gl);
  if(me>0.0){ vec3 R=reflect(-V,N); float nv=max(dot(N,V),0.0), sh=ggShadow(vW,N), s=pow(max(dot(R,uSunDir),0.0),mix(320.0,14.0,sqrt(ro)))*mix(7.0,0.55,sqrt(ro)); vec3 f=a+(1.0-a)*pow(1.0-nv,5.0)*0.8, e=mix(hEnv(R),mix(uGroundCol,uSkyCol,N.y*0.5+0.5)*0.75,ro*0.75); c=mix(c,f*(e*mix(0.55,1.0,sh)+uSunCol*sh*(s+0.12*ro*max(dot(N,uSunDir),0.0))),me); }
  gl_FragColor=ggFinish(c,vW);
}`;
  const PAPER = `uniform sampler2D uMap; varying vec3 vW,vN,vP,vC; varying vec4 vM; varying vec2 vU;
void main(){ vec3 N=normalize(vN), V=normalize(cameraPosition-vW); if(!gl_FrontFacing) N=-N; vec3 a=pow(texture2D(uMap,vU).rgb,vec3(2.2))*0.64; float f=ggNoise(vP.xy*13.0).g, w=ggNoise(vP.xy*4.0+0.4).r; a*=0.9+0.2*f; N=normalize(N+vec3(f-0.5,w-0.5,0.0)*0.22); gl_FragColor=ggFinish(ggLight(a,N,V,vW,0.12,a,1.0,0.08),vW); }`;
  const GLASS = ENV + `uniform float uCharge; varying vec3 vW,vN,vP,vC; varying vec4 vM;
void main(){ vec3 N=normalize(vN), V=normalize(cameraPosition-vW); if(!gl_FrontFacing) N=-N; float nv=max(dot(N,V),0.0), F=0.04+0.96*pow(1.0-nv,5.0), sh=ggShadow(vW,N); vec3 R=reflect(-V,N), c; float a;
  if(vM.x<0.5){ float r=length(vP.xy)/0.0505, rim=smoothstep(0.82,1.0,r); vec3 s=uSunCol*sh*pow(max(dot(R,uSunDir),0.0),2600.0)*2.0; c=hEnv(R)*(0.6+0.5*rim)+s*4.0; a=clamp(F*0.75+0.035+0.17*rim+dot(s,vec3(0.2)),0.0,0.9); c=mix(c,c*vec3(0.85,1.0,0.95),rim); }
  else {                                                                  // prisme : fond vu par réfraction, arêtes vives, une bande de spectre qui glisse sur les faces
    vec3 H=refract(-V,N,0.66), H2=refract(-V,N,0.70); float L=dot(uSkyCol+uSunCol*sh*0.4,vec3(0.33)), r=length(vP.xz)/0.0232, edge=smoothstep(0.91,0.99,r), y=(vP.y-0.012)/0.046, ed2=smoothstep(0.9,1.0,abs(y));
    float x=H.x*1.2+H.z*0.8+y*0.62+(vP.x*0.8+vP.z*0.6)*26.0+uTime*0.02, f=fract(x), g=f*9.0, band=smoothstep(0.02,0.16,f)*(1.0-smoothstep(0.46,0.6,f)); vec3 ir=clamp(vec3(1.7-abs(g-1.6),1.6-abs(g-2.7),1.7-abs(g-4.0)),0.0,1.0); ir=mix(vec3(0.75),ir*ir*(3.0-2.0*ir),0.72); band*=0.45+0.55*pow(1.0-abs(y),0.5);
    float sp=pow(max(dot(R,uSunDir),0.0),200.0)*sh, a0=0.05+0.75*F, a1=0.46*band, a2=0.55*max(edge,0.5*ed2), a3=clamp(sp,0.0,1.0)*0.8; c=(mix(hEnv(R),vec3(hEnv(H).r,hEnv(H).g,hEnv(H2).b)*0.6,0.4)*a0+ir*L*0.95*a1+(uSkyCol*0.75+uSunCol*sh*0.3)*a2+uSunCol*sp*6.0*a3)/(a0+a1+a2+a3);
    c+=(0.5+0.5*cos(6.2831853*(vec3(0.0,0.33,0.67)+x+vP.y*9.0)))*uCharge*(1.3+0.6*sin(uTime*17.0+vP.y*70.0))*(0.35+0.65*L); a=1.0-(1.0-a0)*(1.0-a1)*(1.0-a2)*(1.0-a3); a=clamp(a+uCharge*0.45,0.0,0.96); if(!gl_FrontFacing) a*=0.35; }
  gl_FragColor=vec4(ggFinish(c,vW).rgb,a); }`;
  // gouttes qui tombent de la pomme : trajectoires balistiques en repère monde
  const JETV = `attribute vec4 aD; uniform mat4 uHP,uRose; uniform vec3 uFwd; uniform float uJet; varying vec2 vU; varying float vA;
void main(){ float s=aD.w, t=fract(uTime*(1.5+0.5*s)+aD.z); vec3 o=(uRose*vec4(aD.x,0.0,aD.y,1.0)).xyz, dir=normalize((uRose*vec4(aD.x*9.0,1.0,aD.y*9.0,0.0)).xyz), v=dir*0.95+uFwd*(0.55+0.35*s); float T=t*0.62; vec3 p=o+v*T+vec3(0.0,-4.9*T*T,0.0), vel=v+vec3(0.0,-9.8*T,0.0);
  vec4 c=viewMatrix*vec4(p,1.0); vec2 d=normalize((viewMatrix*vec4(vel,0.0)).xy+1e-5); vec2 n=vec2(-d.y,d.x); float on=step(ggHash1(aD.z*77.0),uJet)*smoothstep(0.0,0.05,t); c.xy+=(n*position.x*0.0021+d*position.y*(0.006+0.012*t))*on; vU=position.xy; vA=on*(1.0-smoothstep(0.75,1.0,t));
  gl_Position=uHP*c; gl_Position.z=gl_Position.z*0.05-0.95*gl_Position.w; }`;
  const JETF = `varying vec2 vU; varying float vA; void main(){ float r=dot(vU,vU); if(r>1.0||vA<0.01) discard; vec3 c=mix(uSkyCol*0.9,uFogCol*1.2,0.5)+uSunCol*0.22*smoothstep(0.6,0.0,length(vU-vec2(0.3,0.3))); gl_FragColor=vec4(c,vA*0.62*(1.0-r*r)); }`;

  /* ---------- poses : p position dans la vue, r rotation (x, y, z), s échelle ---------- */
  const POSE = {
    loupe: { p: [0.205, -0.112, -0.43], r: [-0.16, -0.32, 0.52], s: 0.86 },
    pinceau: { p: [0.2, -0.15, -0.4], r: [-0.72, 0.05, 0.62], s: 1.12 },
    semoir: { p: [0.18, -0.158, -0.42], r: [0.1, -0.42, 0.13], s: 0.98 },
    secateur: { p: [0.19, -0.128, -0.42], r: [-0.42, -0.12, 0.62], s: 1.02 },
    greffoir: { p: [0.205, -0.135, -0.42], r: [-0.42, -0.42, 0.42], s: 0.98 },
    arrosoir: { p: [0.262, -0.272, -0.6], r: [0.06, 0.5, 0.0], s: 0.86 },
    compost: { p: [0.235, -0.262, -0.53], r: [0.3, -0.25, 0.05], s: 0.86 },
    prisme: { p: [0.19, -0.1, -0.43], r: [-0.12, -0.45, 0.3], s: 0.96 },
    beche: { p: [0.225, -0.17, -0.55], r: [-0.62, -0.4, 0.46], s: 0.96 },
  };

  class Hands {
    constructor(game, tools) {
      this.game = game; this.tools = tools; const gfx = game.gfx;
      this.cam = new T.PerspectiveCamera(FOV, 1, 0.02, 6); this.u = { uHP: { value: this.cam.projectionMatrix }, uTip: { value: new T.Vector4(1, 0.8, 0.2, 0) }, uCharge: { value: 0 } };
      this.mat = gfx.material({ vertex: VERT, fragment: FRAG, uniforms: this.u, side: T.DoubleSide });
      this.glass = gfx.material({ vertex: VERT, fragment: GLASS, uniforms: this.u, side: T.FrontSide, transparent: true });
      this.glassB = gfx.material({ vertex: VERT, fragment: GLASS, uniforms: this.u, side: T.BackSide, transparent: true });
      this.canvas = document.createElement('canvas'); this.canvas.width = 256; this.canvas.height = 346; this.map = new T.CanvasTexture(this.canvas); this.map.colorSpace = T.NoColorSpace; this.map.anisotropy = 4;
      this.paper = gfx.material({ vertex: VERT.replace('varying vec4 vM;', 'varying vec4 vM; varying vec2 vU;').replace('vP=position;', 'vP=position; vU=uv;').replace('vC=aCol; vM=aMat;', 'vC=vec3(1.0); vM=vec4(0.0);').replace('attribute vec3 aCol; attribute vec4 aMat;', ''), fragment: PAPER, uniforms: Object.assign({ uMap: { value: this.map } }, this.u), side: T.DoubleSide });
      this.root = new T.Group(); this.rig = new T.Group(); this.root.add(this.rig); gfx.scene.add(this.root); this.items = {}; this.cur = -1; this.raise = 0; this.root.visible = false;
      this.act = null; this.actT = 0; this.hold = 0; this.breath = 0; this.ly = 0; this.lp = 0; this.lag = [0, 0]; this.sw = [0, 0, 0]; this.spin = 0.3; this.zoomK = 0; this.done = 0;
      this.P = new T.Vector3(); this.E = new T.Euler(); this._v = new T.Vector3(); this._packet = null; this._twig = null;
    }
    // chaque modèle est construit à sa première sortie (quelques ms)
    _item(id) {
      let it = this.items[id]; if (it) return it; const g = MODELS[id](), grp = new T.Group(); it = this.items[id] = { grp, g };
      const mesh = (geo, mat, order) => { const m = new T.Mesh(geo, mat); m.frustumCulled = false; m.renderOrder = order || 0; grp.add(m); return m; };
      it.solid = mesh(g.solid, this.mat, 1); if (g.glass) it.glass = mesh(g.glass, this.glass, 90); if (g.a) { it.a = mesh(g.a, this.mat, 1); it.b = mesh(g.b, this.mat, 1); }
      if (g.front) it.front = mesh(g.front, this.paper, 1); if (g.prism) { it.prism = mesh(g.prism, this.glass, 90); it.back = mesh(g.prism, this.glassB, 89); it.caps = mesh(g.caps, this.mat, 1); }
      if (id === 'arrosoir') it.jet = this._jet(grp, g.rose);
      grp.visible = false; this.rig.add(grp); return it;
    }
    _jet(grp, rose) {
      const n = 90, g = new T.InstancedBufferGeometry(), d = new Float32Array(n * 4); g.setAttribute('position', new T.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
      for (let i = 0; i < n; i++) { const a = i * 2.39996, r = 0.027 * Math.sqrt((i + 0.5) / n); d.set([Math.cos(a) * r, Math.sin(a) * r, GG.hash01(i, 3), GG.hash01(i, 4)], i * 4); }
      g.setAttribute('aD', new T.InstancedBufferAttribute(d, 4)); g.instanceCount = n;
      const u = { uHP: this.u.uHP, uRose: { value: new T.Matrix4() }, uFwd: { value: new T.Vector3() }, uJet: { value: 0 } }, m = new T.Mesh(g, this.game.gfx.material({ vertex: JETV, fragment: JETF, uniforms: u, transparent: true, light: false, side: T.DoubleSide })); m.frustumCulled = false; m.renderOrder = 91; m.visible = false; grp.add(m); return { m, u, rose };
    }

    prepare() { for (const id of IDS) this._item(id); }                 // tous les modèles d'avance, pour préparer leurs shaders au chargement
    use(ok) { this.act = ok === false ? 'non' : 'oui'; this.actT = 0; }

    // position monde (approchée) de la pointe de l'outil, corrigée de la différence de focale
    tip(out, forward) {
      const c = this.game.gfx.camera, k = Math.tan(c.fov * Math.PI / 360) / Math.tan(FOV * Math.PI / 360), v = this._v, id = IDS[this.cur], P = POSE[id] || POSE.loupe;
      if (id === 'arrosoir' && this.items.arrosoir) { v.setFromMatrixPosition(this.items.arrosoir.jet.u.uRose.value).applyMatrix4(c.matrixWorldInverse.copy(c.matrixWorld).invert()); } else v.set(P.p[0] * 0.7, P.p[1] * 0.5, P.p[2]);
      v.x *= k; v.y *= k; if (forward) v.z -= forward; v.applyMatrix4(c.matrixWorld); out = out || [0, 0, 0]; out[0] = v.x; out[1] = v.y; out[2] = v.z; return out;
    }

    /* met à jour les pièces qui dépendent de l'inventaire */
    _dress() {
      const inv = this.tools.inv, tip = this.u.uTip.value, po = inv.pollen, k = po ? 1 : 0; tip.w += (k - tip.w) * 0.2;
      if (po) { const c = po.color || [0.85, 0.6, 0.08]; tip.x = c[0]; tip.y = c[1]; tip.z = c[2]; }
      if (this.cur === 2) { const s = inv.seeds[inv.seedIndex] || null, key = s ? s.id + '|' + s.name : ''; if (key !== this._packet) { this._packet = key; paintPacket(this.canvas, s && s.genomes[0], s && s.name); this.map.needsUpdate = true; } }
      if (this.cur === 4) { const it = this.items.greffoir, c = inv.cuttings[inv.cuttingIndex] || null; if (it && (c ? c.id : 0) !== this._twig) { this._twig = c ? c.id : 0; if (it.twig) { it.grp.remove(it.twig); it.twig.geometry.dispose(); it.twig = null; } if (c) { it.twig = new T.Mesh(twig(c.genome), this.mat); it.twig.frustumCulled = false; it.twig.position.set(-0.034, -0.004, 0.016); it.twig.rotation.set(0.12, 0.5, 0.3); it.grp.add(it.twig); } } }
    }

    update(dt) {
      const G = this.game, tools = this.tools, pl = G.player, cam = G.gfx.camera, want = tools.current;
      const show = G.state === 'play' && G.uiVisible !== false && !(pl && (pl.strolling || pl.freeFly));
      if (want !== this.cur || !show) { this.raise -= dt / 0.14; if (this.raise <= 0) { this.raise = 0; if (show && want !== this.cur) this._swap(want); } } else this.raise = Math.min(1, this.raise + dt / 0.3);
      if (this.cur < 0 || this.raise <= 0) { this.root.visible = false; if (pl) { this.ly = pl.yaw; this.lp = pl.pitch; } return; }
      this.root.visible = true; const id = IDS[this.cur], it = this._item(id), P0 = POSE[id], mv = calm.matches ? 0.25 : 1; this._dress();
      if (this.cam.aspect !== cam.aspect) { this.cam.aspect = cam.aspect; this.cam.updateProjectionMatrix(); }

      /* repères : la main suit le regard avec un léger retard, respire, accompagne le pas */
      this.root.position.copy(cam.position); this.root.quaternion.copy(cam.quaternion); this.breath += dt;
      const yaw = pl ? pl.yaw : 0, pitch = pl ? pl.pitch : 0, zk = pl ? pl.zoom : 0, q = 1 - Math.exp(-13 * dt); this.ly += (yaw - this.ly) * q; this.lp += (pitch - this.lp) * q; if (Math.abs(yaw - this.ly) > 1) this.ly = yaw;
      const lx = clamp((yaw - this.ly) * 0.55, -0.1, 0.1) * mv, lyy = clamp((pitch - this.lp) * 0.5, -0.08, 0.08) * mv, b = this.breath, bk = pl ? pl.bobK || 0 : 0, ph = pl ? pl.stride * Math.PI : 0, vy = pl && !pl.grounded ? clamp(pl.vy * 0.006, -0.02, 0.02) : 0; this.sw[1] += (vy - this.sw[1]) * (1 - Math.exp(-8 * dt));
      this.rig.position.set(-lx * 0.12 + mv * 0.0016 * Math.sin(b * 0.9) + 0.007 * bk * Math.cos(ph), lyy * -0.1 + mv * 0.0028 * Math.sin(b * 1.45) - 0.0065 * bk * Math.abs(Math.sin(ph)) - this.sw[1], 0);
      this.rig.rotation.set(lyy + mv * 0.006 * Math.sin(b * 1.45 + 0.6), lx, lx * 0.4 + mv * 0.004 * Math.sin(b * 0.8) + 0.01 * bk * Math.cos(ph));

      /* geste : une impulsion (use) et un maintien (hold) */
      const dur = id === 'loupe' ? 0.5 : id === 'secateur' ? 0.42 : 0.6; if (this.act) { this.actT += dt / dur; if (this.actT >= 1) { this.act = null; this.actT = 0; } }
      const a = this.actT, yes = this.act === 'oui', imp = this.act ? Math.sin(Math.PI * Math.pow(a, 0.7)) : 0, I = yes ? imp : 0, no = this.act === 'non' ? Math.sin(a * 24) * (1 - a) * 0.06 : 0;
      this.hold += ((tools.holding ? 1 : 0) - this.hold) * (1 - Math.exp(-9 * dt)); const h = this.hold, pr = tools.holding ? tools.progress : 0, t = this.breath; this.zoomK += (zk - this.zoomK) * (1 - Math.exp(-12 * dt));
      const p = this.P.set(P0.p[0], P0.p[1], P0.p[2]), e = this.E.set(P0.r[0], P0.r[1], P0.r[2], 'YXZ'), wide = clamp(cam.aspect / 1.7778, 0.5, 1.12); p.x *= wide;
      if (id === 'loupe') { const z = Math.max(this.zoomK, I * 0.8); p.x = lerp(p.x, 0, z); p.y = lerp(p.y, 0, z); p.z = lerp(p.z, -0.2, z); e.x = lerp(e.x, 0, z); e.y = lerp(e.y, 0, z); e.z = lerp(e.z, 0.12, z); }
      else { p.y -= 0.1 * this.zoomK; p.x += 0.06 * this.zoomK; }
      if (id === 'pinceau') { p.x -= 0.1 * I; p.y += 0.055 * I; p.z -= 0.07 * I; e.z += 0.18 * I + 0.16 * Math.sin(a * 22) * I; e.x -= 0.25 * I; }
      else if (id === 'semoir') { p.x -= 0.05 * I; p.y += 0.035 * I + 0.006 * Math.sin(a * 34) * I; p.z -= 0.05 * I; e.z += 0.95 * I + 0.1 * Math.sin(a * 34) * I; e.x -= 0.5 * I; }
      else if (id === 'secateur') { const c = yes ? smooth(0.1, 0.32, a) * (1 - smooth(0.5, 0.95, a)) : 0; it.a.rotation.z = lerp(-0.25, 0.02, c); it.b.rotation.z = lerp(0.25, -0.02, c); p.x -= 0.055 * I; p.y += 0.035 * I; p.z -= 0.06 * I; e.x -= 0.15 * I; }
      else if (id === 'greffoir') { p.x -= 0.055 * I; p.y += 0.04 * I; p.z -= 0.05 * I; e.z += 0.5 * Math.sin(a * TAU) * (yes ? 1 - a : 0); e.y += 0.5 * I; if (it.twig) it.twig.position.y = -0.004 + 0.03 * I; }
      else if (id === 'arrosoir') { e.x -= 0.62 * h; e.z += 0.05 * Math.sin(t * 2.3) * h; e.y += 0.06 * Math.sin(t * 1.7) * h; p.y += 0.07 * h; p.x -= 0.03 * h; p.z -= 0.03 * h; }
      else if (id === 'compost') { e.z += (0.75 + 0.09 * Math.sin(t * 13)) * h; e.x -= 0.35 * h; p.y += (0.085 + 0.006 * Math.sin(t * 13)) * h; p.x -= 0.02 * h; }
      else if (id === 'prisme') { p.x -= 0.075 * h; p.y += 0.045 * h; p.z -= 0.03 * h; e.z -= 0.2 * h; this.spin += dt * (0.35 * mv + 9 * h * (0.3 + pr)); it.prism.rotation.y = it.back.rotation.y = it.caps.rotation.y = this.spin; }
      else if (id === 'beche') { const d = h * smooth(0, 0.75, pr); p.x -= 0.07 * h; p.y += 0.05 * h - 0.09 * d + 0.12 * I; p.z -= 0.05 * h + 0.1 * d - 0.03 * I; e.x += -0.55 * h + 0.75 * I + 0.03 * Math.sin(t * 40) * d; e.z -= 0.25 * h; }
      this.u.uCharge.value += ((id === 'prisme' ? h * (0.15 + pr) + I : 0) - this.u.uCharge.value) * (1 - Math.exp(-10 * dt));
      p.x += no; const r = this.raise, up = 1 - Math.pow(1 - r, 3); p.y -= (1 - up) * 0.3; e.x -= (1 - up) * 0.7; e.z -= (1 - up) * 0.25;
      it.grp.position.copy(p); it.grp.rotation.copy(e); it.grp.scale.setScalar(P0.s); this.root.updateMatrixWorld(true);
      if (it.jet) { const j = it.jet, on = tools.holding && tools.pouring ? 1 : 0; j.u.uJet.value += (on * smooth(0.35, 0.9, h) - j.u.uJet.value) * (1 - Math.exp(-9 * dt)); j.m.visible = j.u.uJet.value > 0.02; j.u.uRose.value.multiplyMatrices(it.solid.matrixWorld, j.rose); this._v.set(0, 0, -1).applyQuaternion(cam.quaternion); this._v.y = 0; j.u.uFwd.value.copy(this._v.normalize()); }
    }
    _swap(i) { if (this.cur >= 0) this._item(IDS[this.cur]).grp.visible = false; this.cur = i; this._item(IDS[i]).grp.visible = true; this.hold = 0; this.act = null; this.actT = 0; }
  }
  GG.Hands = Hands; GG.paintPacket = paintPacket;
})(globalThis.GG);
