/* Genetic Garden — socle commun : constantes, hasard, bruit, couleurs, événements, relief.
   Aucun accès au DOM ni à THREE ici : ce fichier tourne aussi dans Node pour les tests. */
'use strict';
globalThis.GG = globalThis.GG || {};
(function (GG) {
  const CFG = GG.CFG = {
    SIZE: 100, HALF: 50,            // le pré : 100 m × 100 m = 1 hectare
    YEAR: 96, SEASON: 24,           // jours de simulation par an / par saison
    DAYS_PER_SEC: 0.2,              // à vitesse ×1 : un an = 8 minutes
    SPEEDS: [0, 1, 4, 16, 64],
    MAX_HERBS: 6400,
    MAX_TREES: 64,
    MAX_SEGS: 420,                  // tronçons par arbre
    PHENO_ROWS: 8192, PHENO_W: 16,  // texture des phénotypes (voir genome.js)
    POND: { x: -8, z: 23, r: 8.2 },
    SPAWN: { x: 14, z: 35 },
  };

  /* ---------- maths ---------- */
  const TAU = Math.PI * 2;
  GG.TAU = TAU;
  const clamp = GG.clamp = (x, a, b) => x < a ? a : x > b ? b : x;
  const clamp01 = GG.clamp01 = x => x < 0 ? 0 : x > 1 ? 1 : x;
  const lerp = GG.lerp = (a, b, t) => a + (b - a) * t;
  const smooth = GG.smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
  GG.fract = x => x - Math.floor(x);
  GG.damp = (a, b, lambda, dt) => lerp(a, b, 1 - Math.exp(-lambda * dt));
  // « de » ou « d' » devant un nom
  GG.de = n => (/^[aeiouàâéèêëîïôûœæ]/i.test(n) ? 'd\'' : 'de ') + n;       // « de » élidé, avec le nom : d'Euphrium, de Rosissa
  // distance signée la plus courte sur un cercle de périmètre 1
  GG.circDelta = (a, b) => { let d = b - a; d -= Math.round(d); return d; };

  /* ---------- hasard reproductible ---------- */
  class RNG {
    constructor(seed) { this.s = (seed >>> 0) || 1; }
    next() {
      let t = this.s = (this.s + 0x6D2B79F5) >>> 0;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    }
    range(a, b) { return a + (b - a) * this.next(); }
    int(n) { return Math.floor(this.next() * n); }
    chance(p) { return this.next() < p; }
    pick(arr) { return arr[Math.floor(this.next() * arr.length)]; }
    gauss() { return Math.sqrt(-2 * Math.log(1 - this.next())) * Math.cos(TAU * this.next()); }
    poisson(l) { const L = Math.exp(-l); let k = 0, p = 1; do { k++; p *= this.next(); } while (p > L && k < 60); return k - 1; }
    fork() { return new RNG((this.next() * 4294967296) >>> 0); }
  }
  GG.RNG = RNG;
  GG.hashInt = function (x) { x = Math.imul(x ^ (x >>> 16), 0x45d9f3b); x = Math.imul(x ^ (x >>> 16), 0x45d9f3b); return (x ^ (x >>> 16)) >>> 0; };
  GG.hash01 = (a, b) => GG.hashInt(((a | 0) * 73856093) ^ (((b || 0) | 0) * 19349663)) / 4294967296;

  /* ---------- bruit de valeur, continu et lisse, [-1, 1] ---------- */
  function vhash(ix, iz) {
    let h = Math.imul(ix, 374761393) + Math.imul(iz, 668265263) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }
  const noise2 = GG.noise2 = function (x, z) {
    const ix = Math.floor(x), iz = Math.floor(z);
    let fx = x - ix, fz = z - iz;
    fx = fx * fx * fx * (fx * (fx * 6 - 15) + 10); fz = fz * fz * fz * (fz * (fz * 6 - 15) + 10);
    const a = vhash(ix, iz), b = vhash(ix + 1, iz), c = vhash(ix, iz + 1), d = vhash(ix + 1, iz + 1);
    return (a + (b - a) * fx + (c - a) * fz + (a - b - c + d) * fx * fz) * 2 - 1;
  };
  GG.fbm2 = function (x, z, oct) {
    let s = 0, a = 0.5, n = 0;
    for (let i = 0; i < oct; i++) { s += a * noise2(x, z); n += a; a *= 0.5; const t = x * 1.62 - z * 1.18; z = x * 1.18 + z * 1.62; x = t + 17.3; }
    return s / n;
  };

  /* ---------- événements ---------- */
  const bus = new Map();
  GG.on = (ev, fn) => { if (!bus.has(ev)) bus.set(ev, []); bus.get(ev).push(fn); return fn; };
  GG.off = (ev, fn) => { const l = bus.get(ev); if (l) { const i = l.indexOf(fn); if (i >= 0) l.splice(i, 1); } };
  GG.emit = (ev, a, b, c, d) => { const l = bus.get(ev); if (l) for (let i = 0; i < l.length; i++) l[i](a, b, c, d); };

  /* ---------- couleurs : OKLCH -> sRGB linéaire (ramené dans le gamut en baissant la chroma) ---------- */
  function oklabToLin(L, a, b, out) {
    const l = L + 0.3963377774 * a + 0.2158037573 * b, m = L - 0.1055613458 * a - 0.0638541728 * b, s = L - 0.0894841775 * a - 1.2914855480 * b;
    const l3 = l * l * l, m3 = m * m * m, s3 = s * s * s;
    out[0] = 4.0767416621 * l3 - 3.3077115913 * m3 + 0.2309699292 * s3;
    out[1] = -1.2684380046 * l3 + 2.6097574011 * m3 - 0.3413193965 * s3;
    out[2] = -0.0041960863 * l3 - 0.7034186147 * m3 + 1.7076147010 * s3;
    return out;
  }
  // L 0..1, C 0..~0.32, h en degrés
  GG.oklch = function (L, C, h, out) {
    out = out || [0, 0, 0];
    const ca = Math.cos(h * Math.PI / 180), sa = Math.sin(h * Math.PI / 180);
    let c = C;
    for (let i = 0; i < 14; i++) {
      oklabToLin(L, c * ca, c * sa, out);
      if (out[0] >= -0.002 && out[1] >= -0.002 && out[2] >= -0.002 && out[0] <= 1.002 && out[1] <= 1.002 && out[2] <= 1.002) break;
      c *= 0.88;
    }
    out[0] = clamp01(out[0]); out[1] = clamp01(out[1]); out[2] = clamp01(out[2]);
    return out;
  };
  const enc = v => v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
  GG.linToHex = rgb => '#' + [0, 1, 2].map(i => Math.round(enc(clamp01(rgb[i])) * 255).toString(16).padStart(2, '0')).join('');
  GG.linToCss = (rgb, a) => 'rgba(' + [0, 1, 2].map(i => Math.round(enc(clamp01(rgb[i])) * 255)).join(',') + ',' + (a === undefined ? 1 : a) + ')';

  /* ---------- relief ---------- */
  const P = CFG.POND;
  function baseHeight(x, z) {
    return 1.35 * noise2(x / 41 + 3.1, z / 41 - 7.7) + 0.5 * noise2(x / 15 + 11.3, z / 15 + 4.9) + 0.07 * noise2(x / 3.7, z / 3.7);
  }
  // rayon de la mare dans une direction donnée : contour irrégulier
  function pondR(x, z) {
    const a = Math.atan2(z - P.z, x - P.x);
    return P.r * (1 + 0.13 * Math.sin(a * 2 + 0.6) + 0.07 * Math.sin(a * 3 - 1.2) + 0.03 * Math.sin(a * 7));
  }
  // niveau d'eau : juste sous le point le plus bas du pourtour, pour que la mare tienne dans son creux
  let ringMin = 9;
  for (let i = 0; i < 48; i++) for (const k of [1.25, 1.6, 2.0, 2.3]) {
    const a = i / 48 * TAU, d = P.r * k; ringMin = Math.min(ringMin, baseHeight(P.x + Math.cos(a) * d, P.z + Math.sin(a) * d));
  }
  const pondLevel = ringMin - 0.06;
  const terrain = GG.terrain = {
    waterLevel: pondLevel,
    // distance normalisée au centre de la mare : < 1 dans l'eau
    pondDist(x, z) { const d = Math.hypot(x - P.x, z - P.z); return d > 40 ? 9 : d / pondR(x, z); },
    height(x, z) {
      let h = baseHeight(x, z);
      const q = terrain.pondDist(x, z);
      if (q < 2.2) {
        // cuvette en pente douce, puis berge qui rejoint le terrain naturel
        const inner = q < 1 ? pondLevel - 1.25 * Math.pow(1 - q * q, 0.8) : pondLevel + 0.22 * smooth(1, 1.7, q);
        h = lerp(inner, Math.max(h, pondLevel + 0.03), smooth(1.05, 2.2, q));
      }
      const r = Math.max(Math.abs(x), Math.abs(z));
      if (r > 54) {  // au-delà du pré : collines
        const d = Math.hypot(x, z), t = smooth(58, 260, d);
        h += t * (13 + 17 * (0.5 + 0.5 * noise2(x / 96 + 40, z / 96 - 21)) + 6 * noise2(x / 37, z / 37));
      }
      return h;
    },
    normal(x, z, out) {
      const e = 0.35, hx = terrain.height(x + e, z) - terrain.height(x - e, z), hz = terrain.height(x, z + e) - terrain.height(x, z - e);
      const nx = -hx, ny = 2 * e, nz = -hz, l = 1 / Math.hypot(nx, ny, nz);
      out = out || [0, 0, 0]; out[0] = nx * l; out[1] = ny * l; out[2] = nz * l; return out;
    },
    isWater(x, z) { return terrain.pondDist(x, z) < 1.0 && terrain.height(x, z) < pondLevel - 0.02; },
    inField(x, z, margin) { const m = CFG.HALF - (margin || 0); return x > -m && x < m && z > -m && z < m; },
  };
  // y du sol, ou de l'eau si le point est dans la mare
  terrain.surface = (x, z) => Math.max(terrain.height(x, z), terrain.pondDist(x, z) < 1 ? pondLevel : -1e9);

  /* ---------- petites aides vectorielles sur tableaux ---------- */
  const V = GG.V = {
    norm(a) { const l = Math.hypot(a[0], a[1], a[2]) || 1; a[0] /= l; a[1] /= l; a[2] /= l; return a; },
    cross(a, b, o) { o = o || [0, 0, 0]; const x = a[1] * b[2] - a[2] * b[1], y = a[2] * b[0] - a[0] * b[2], z = a[0] * b[1] - a[1] * b[0]; o[0] = x; o[1] = y; o[2] = z; return o; },
    dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
    // vecteur perpendiculaire à d, le plus proche possible de ref
    perp(d, ref, o) {
      o = o || [0, 0, 0]; const k = d[0] * ref[0] + d[1] * ref[1] + d[2] * ref[2];
      o[0] = ref[0] - d[0] * k; o[1] = ref[1] - d[1] * k; o[2] = ref[2] - d[2] * k;
      if (Math.hypot(o[0], o[1], o[2]) < 1e-4) { const r2 = Math.abs(d[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]; return V.perp(d, r2, o); }
      return V.norm(o);
    },
  };
  // point d'un tronçon courbe (Hermite cubique, tangentes t0/t1 unitaires, mises à l'échelle par len)
  GG.curvePoint = function (s, t, out) {
    out = out || [0, 0, 0];
    const t2 = t * t, t3 = t2 * t, h1 = 2 * t3 - 3 * t2 + 1, h2 = t3 - 2 * t2 + t, h3 = -2 * t3 + 3 * t2, h4 = t3 - t2, L = s.len;
    for (let i = 0; i < 3; i++) out[i] = h1 * s.p0[i] + h2 * L * s.t0[i] + h3 * s.p1[i] + h4 * L * s.t1[i];
    return out;
  };
})(globalThis.GG);
