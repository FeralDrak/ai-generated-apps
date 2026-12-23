/* Genetic Garden — l'écosystème : temps, météo, sol, lumière, croissance, insectes, reproduction, graines, généalogie, sauvegarde.
   Tout avance par petites tranches : chaque plante retient la date de sa dernière mise à jour (_t) et rattrape son retard quand son tour vient.
   Pas de DOM ni de THREE ici : ce fichier tourne aussi dans Node. */
'use strict';
(function (GG) {
  const { CFG, clamp, clamp01, lerp, smooth, RNG, TAU } = GG;
  const YEAR = CFG.YEAR, HALF = CFG.HALF, N = 50, NC = N * N, terrain = GG.terrain;
  const MAX_SEEDS = 4200, HERB_CAP = CFG.MAX_HERBS - 150, TREE_CAP = CFG.MAX_TREES - 4, MAX_STATS = 400, MAX_BOOK = 9000;
  const SEASONS = ['Printemps', 'Été', 'Automne', 'Hiver'];
  const now = () => globalThis.performance.now();
  // place prise par un rocher, le banc ou une ruche (GG.decor vient de terrain-gfx.js, absent dans Node)
  const taken = (x, z, m) => { const l = GG.decor && GG.decor.props; if (l) for (let i = 0; i < l.length; i++) { const p = l[i], d = p.r + m; if ((p.x - x) ** 2 + (p.z - z) ** 2 < d * d) return p.type; } return null; };
  // vue du banc sur la mare, laissée libre d'arbres
  const seat = (x, z) => { const b = GG.decor && GG.decor.bench; if (!b) return false; const P = CFG.POND, dx = P.x - b.x, dz = P.z - b.z, t = clamp01(((x - b.x) * dx + (z - b.z) * dz) / (dx * dx + dz * dz)); return Math.hypot(x - b.x - dx * t, z - b.z - dz * t) < 3.2; };
  const cellOf = (x, z) => clamp((z + HALF) / 2 | 0, 0, N - 1) * N + clamp((x + HALF) / 2 | 0, 0, N - 1);
  const WILD = 0.5;                                     // taux de mutation des graines sauvages, relatif à celui des croisements du joueur
  const LINE = 0.115;                                   // écart au-delà duquel une plante fonde sa propre lignée

  /* ---------- météo : fourchettes par type [min, max] ---------- */
  const SKY = {
    clair:   { cloud: [0.08, 0.3],  rain: [0, 0],      snow: [0, 0],     wind: [0.14, 0.42], mist: [0, 0.05] },
    voilé:   { cloud: [0.42, 0.56], rain: [0, 0],      snow: [0, 0],     wind: [0.12, 0.4],  mist: [0.04, 0.12] },
    nuageux: { cloud: [0.7, 0.86],  rain: [0, 0],      snow: [0, 0],     wind: [0.25, 0.6],  mist: [0.04, 0.14] },
    pluie:   { cloud: [0.9, 1],     rain: [0.45, 0.75], snow: [0, 0],    wind: [0.3, 0.6],   mist: [0.12, 0.28] },
    averse:  { cloud: [0.72, 0.88], rain: [0.75, 1],   snow: [0, 0],     wind: [0.5, 0.85],  mist: [0.06, 0.16] },
    brume:   { cloud: [0.3, 0.55],  rain: [0, 0],      snow: [0, 0],     wind: [0.02, 0.1],  mist: [0.65, 1] },
    neige:   { cloud: [0.8, 0.95],  rain: [0, 0],      snow: [0.45, 1],  wind: [0.05, 0.38], mist: [0.14, 0.32] },
  };
  const ODDS = [
    { clair: 34, voilé: 20, nuageux: 18, averse: 16, pluie: 7, brume: 5 },
    { clair: 48, voilé: 21, nuageux: 13, averse: 13, pluie: 5, brume: 0 },
    { clair: 24, voilé: 19, nuageux: 22, averse: 6, pluie: 18, brume: 11 },
    { clair: 26, voilé: 14, nuageux: 18, averse: 0, pluie: 5, brume: 7, neige: 30 },
  ];

  /* ---------- insectes : goûts innés (teintes 0-1 du cercle des couleurs), allure ---------- */
  const BUGS = {
    abeille:  { n: 25, hues: [0.73, 0.8, 0.27], white: 0.5, fly: 2.2, stay: [2.6, 5], reach: 9 },
    bourdon:  { n: 12, hues: [0.82, 0.9, 0.68], white: 0.4, fly: 1.7, stay: [3.2, 6.5], reach: 8 },
    papillon: { n: 14, hues: [0.95, 0.05, 0.88], white: 0.35, fly: 1.4, stay: [5, 11], reach: 13 },
    syrphe:   { n: 9, hues: [0.26, 0.2, 0.3], white: 0.95, fly: 2.4, stay: [3, 7], reach: 8 },
  };
  // attrait d'une corolle pour qui préfère la teinte `hue` : couleur × surface fleurie × nectar
  const taste = (hue, white, p) => { const d = GG.circDelta(hue, p.petalHue / 360) / 0.13; return lerp(white, 0.12 + 0.98 * Math.exp(-d * d), smooth(0.03, 0.12, p.petalSat)); };
  const display = p => p.kind === 'T' ? (0.5 + 0.5 * p.headCount) * (0.6 + 0.4 * p.e[42]) * (0.35 + 0.65 * p.nectar)
    : (0.3 + 0.7 * Math.min(1, p.flowerSize * Math.sqrt(p.headCount) / 0.12)) * (0.35 + 0.65 * p.nectar);

  const seasonalTemp = y => 10 + 11 * Math.cos((y - 0.4) * TAU);

  class World {
    constructor(o) {
      o = o || {}; this.seed = (o.seed >>> 0) || 1; this.rng = new RNG(GG.hashInt(this.seed + 4217));
      this.time = 0; this.speedIndex = 1; this.speed = CFG.SPEEDS[1]; this.daylight = 1;
      this.trees = []; this.herbs = []; this.seeds = []; this.insects = [];
      this.light = new GG.LightGrid(); this.soil = { n: N, moisture: new Float32Array(NC), fertility: new Float32Array(NC) };
      this.weather = { kind: 'clair', cloud: 0.2, rain: 0, snow: 0, wind: 0.28, windDir: 0.7, wetness: 0, snowCover: 0, mist: 0.02, temp: 14 };
      this.stats = { t: [], herbs: [], trees: [], seeds: [], blooming: [], species: [], names: [], diversity: [], hue: [], sat: [], hues: [], genes: {} };
      for (const k of World.STAT_GENES) this.stats.genes[k] = [];
      this.lines = [];                                  // lignées vivantes : {id, kind, name, n, e : phénotype moyen}
      this.groves = [];                                 // bosquets : là où les jeunes arbres percent, ailleurs le pré reste ouvert
      this.book = new Map();                            // généalogie : id -> {id, name, kind, m, f, gen, t : naissance, end : mort ou 0}
      this._ids = new Map(); this._cells = Array.from({ length: NC }, () => []);
      this._quiet = false; this._jobs = []; this._ahead = null; this._fore = false; this._nextSeed = 1; this._nextLine = 1; this._queue = [];
      this._hi = 0; this._hAcc = 0; this._ti = 0; this._si = 0; this._sAcc = 0; this._soilI = 0; this._soilDays = 0; this._soilRain = 0;
      this._li = -1; this._lightT = -99; this._statEvery = 1; this._statK = 0;
      this._env = { y: 0, year: 0, gf: 0, fit: 1, light: this.light }; this._pref = new Float32Array(36); this._prefWhite = 0.5;
      this._ep = { kind: 'clair', left: 60, dir: 0.7, cloud: 0.18, rain: 0, snow: 0, wind: 0.28, mist: 0.02 }; this._dayPrev = 1; this._gustT = 0;
      this._maps(); this._tick(0);
      if (!o.empty) this._found();
    }

    /* =====================================================================
       Terrain de jeu : cartes fixes et fondation
       ===================================================================== */
    _maps() {
      const s = (this.seed % 997) * 0.731, bm = this._baseM = new Float32Array(NC), bf = this._baseF = new Float32Array(NC);
      this._wet = new Uint8Array(NC);
      for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
        const x = i * 2 - HALF + 1, z = j * 2 - HALF + 1, k = j * N + i, h = terrain.height(x, z), q = terrain.pondDist(x, z);
        let ring = 0; for (let a = 0; a < 6; a++) ring += terrain.height(x + 7 * Math.cos(a * TAU / 6), z + 7 * Math.sin(a * TAU / 6)) / 6;
        const hollow = clamp((ring - h) / 0.45, -1, 1);                                  // un creux retient l'eau, une bosse la perd
        bm[k] = clamp(0.45 + 0.42 * smooth(3.2, 1.0, q) + 0.12 * hollow + 0.3 * GG.fbm2(x / 19 + s, z / 19 - s, 3), 0.13, 0.95);
        bf[k] = clamp(0.52 + 0.3 * GG.fbm2(x / 15 - s, z / 15 + 9 + s, 3) + 0.05 * hollow, 0.2, 0.85);
        this._wet[k] = q < 1.02 ? 1 : 0;
      }
      this.soil.moisture.set(bm); this.soil.fertility.set(bf);
    }
    // aptitude d'un lieu à porter un jeune arbre : forte dans les bosquets, faible dans les clairières
    _grove(x, z) { let g = 0.03; for (const c of this.groves) { const d = ((x - c.x) ** 2 + (z - c.z) ** 2) / (c.r * c.r); if (d < 6) g = Math.max(g, Math.exp(-d)); } return g; }

    _found() {
      const r = this.rng, S = CFG.SPAWN, P = CFG.POND, toView = (x, z) => {          // distance à l'axe départ → mare, gardé dégagé
        const dx = P.x - S.x, dz = P.z - S.z, t = clamp01(((x - S.x) * dx + (z - S.z) * dz) / (dx * dx + dz * dz)); return Math.hypot(x - S.x - dx * t, z - S.z - dz * t);
      };
      for (let k = 0; k < 900 && this.groves.length < 7; k++) {
        const x = r.range(-41, 41), z = r.range(-41, 41), c = { x, z, r: r.range(7.5, 11) };
        if (terrain.pondDist(x, z) < 1.7 || toView(x, z) < 11 || this.groves.some(g => Math.hypot(g.x - x, g.z - z) < 21 - k * 0.006)) continue;
        this.groves.push(c);
      }
      // 26 arbres fondateurs : chaque espèce trois ou quatre fois, là où l'eau lui convient
      const ids = GG.founderIds('T'), want = []; for (let i = 0; i < 26; i++) want.push(ids[i % ids.length]);
      const spots = [];
      want.forEach((id, i) => {
        const opt = GG.express(GG.founder(id, r, 0)).waterOpt; let best = null, bs = -9;
        for (let k = 0; k < 70; k++) {
          const lone = i % 6 === 5, g = r.pick(this.groves), x = lone ? r.range(-45, 45) : g.x + r.gauss() * g.r * 0.62, z = lone ? r.range(-45, 45) : g.z + r.gauss() * g.r * 0.62;
          if (!terrain.inField(x, z, 2.5) || terrain.pondDist(x, z) < 1.22 || Math.hypot(x - S.x, z - S.z) < 10 || toView(x, z) < 6 || taken(x, z, 1.2) || seat(x, z)) continue;
          let near = 99, kin = 0; for (const q of spots) { const d = Math.hypot(q.x - x, q.z - z); near = Math.min(near, d); if (q.id === id && d < 16) kin = 0.16; }
          if (near < 4.6) continue;
          const s = -Math.abs(this._baseM[cellOf(x, z)] - opt) * 2 + kin + r.next() * 0.45; if (s > bs) { bs = s; best = { id, x, z }; }
        }
        if (best) spots.push(best);
      });
      // naissances étalées sur les premières années (voir prewarm) ; quelques aînés sont déjà âgés
      for (let i = spots.length - 1; i > 0; i--) { const j = r.int(i + 1); [spots[i], spots[j]] = [spots[j], spots[i]]; }
      this._queue = spots.map((s, i) => ({ k: i / spots.length, t: 0, id: s.id, x: s.x, z: s.z, old: i < 6 ? r.range(3, 11) * YEAR : 0 }));
      this._bugsNew();
      // 2200 fleurs en nappes, selon l'humidité et l'ombre à venir
      const fid = GG.founderIds('F');
      for (let k = 0, left = 2200; left > 0; k++) {
        const id = fid[k % fid.length], p = GG.express(GG.founder(id, r, 0)); let c = null, bs = -9;
        for (let t = 0; t < 16; t++) {
          const x = r.range(-48, 48), z = r.range(-48, 48); if (terrain.pondDist(x, z) < 1.12) continue;
          const s = -Math.abs(this._baseM[cellOf(x, z)] - p.waterOpt) * 3 - Math.abs(this._grove(x, z) - p.shadeTol * 0.7) * 0.7 + r.next() * 0.5; if (s > bs) { bs = s; c = [x, z]; }
        }
        const rad = r.range(1.2, 3.6), n = Math.min(left, 10 + r.int(24)); left -= n;
        for (let i = 0; i < n; i++) {
          const x = c[0] + r.gauss() * rad, z = c[1] + r.gauss() * rad; if (!terrain.inField(x, z, 0.6) || terrain.pondDist(x, z) < 1.04 || taken(x, z, 0.12)) continue;
          const h = this._addHerb(GG.founder(id, r), x, z, null); h.age = r.range(0, h.annual ? 40 : h.life * 0.6); h.birth = -h.age; h.g = r.range(0.16, 0.6);
        }
      }
    }

    /* =====================================================================
       Naissances, morts, recherche
       ===================================================================== */
    _emit(ev, a, b, c, d) { if (!this._quiet) GG.emit(ev, a, b, c, d); }
    byId(id) { return this._ids.get(id) || null; }
    herbsNear(x, z, r, cb) {
      const i0 = Math.max(0, (x - r + HALF) >> 1), i1 = Math.min(N - 1, (x + r + HALF) >> 1), j0 = Math.max(0, (z - r + HALF) >> 1), j1 = Math.min(N - 1, (z + r + HALF) >> 1), r2 = r * r;
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const l = this._cells[j * N + i]; for (let k = l.length - 1; k >= 0; k--) { const h = l[k], dx = h.x - x, dz = h.z - z; if (dx * dx + dz * dz <= r2) cb(h); } }
    }
    treesNear(x, z, r, cb) { for (let i = this.trees.length - 1; i >= 0; i--) { const t = this.trees[i], dx = t.x - x, dz = t.z - z; if (dx * dx + dz * dz <= r * r) cb(t); } }
    _trunkDist(x, z) { let m = 1e9; for (const t of this.trees) { const d = (t.x - x) ** 2 + (t.z - z) ** 2; if (d < m) m = d; } return Math.sqrt(m); }

    // carte d'identité compacte d'un parent, partagée par tous ses enfants
    _ref(plant, seg) {
      const o = seg && seg.genome !== plant.genome ? seg : plant;
      return o._refc || (o._refc = { id: plant.id, name: plant.label || GG.speciesName(o.genome), genome: o.genome });
    }
    _register(p, m, f) { this._ids.set(p.id, p); this.book.set(p.id, { id: p.id, name: p.label || GG.speciesName(p.genome), kind: p.kind, m: m ? m.id : 0, f: f ? f.id : 0, gen: p.gen, t: p.birth, end: 0 }); }

    _addHerb(genome, x, z, o) {
      o = o || {}; const h = new GG.Herb({ genome, x, z, birth: this.time, mother: o.mother, father: o.father, gen: o.gen });
      if (o.name) h.label = o.name;
      this._dress(h); h._i = this.herbs.length;
      this._join(h, o.line);
      this.herbs.push(h); this._cells[h._c].push(h); this._register(h, o.mother, o.father);
      this._emit('herb:add', h); this._emit('plant:birth', h); return h;
    }
    // champs propres à l'écosystème, posés à la naissance comme au chargement
    _dress(h) {
      const p = h.ph; h._show = display(p); h._hue = p.petalHue / 360; h._sat = smooth(0.03, 0.12, p.petalSat); h._c = cellOf(h.x, h.z);
      h._t = this.time; h._ft = -99; h._fit = 0.8; h._crop = -1; h._shed = 0; h._dads = []; h._boost = 1; h._line = null; h._refc = null;
    }
    _removeHerb(h) {
      const last = this.herbs.pop(); if (last !== h) { this.herbs[h._i] = last; last._i = h._i; }
      const l = this._cells[h._c], i = l.indexOf(h); l[i] = l[l.length - 1]; l.pop();
      this._ids.delete(h.id); h._line.n--; h.gone = true; h._i = -1; const b = this.book.get(h.id); if (b) b.end = this.time;
      const F = this.soil.fertility; F[h._c] = Math.min(1, F[h._c] + 0.018 * (0.3 + h.ph.size) * h.g);       // la plante morte nourrit le sol
      this._emit('herb:remove', h);
    }
    _addTree(genome, x, z, o) {
      o = o || {}; const t = new GG.Tree({ genome, x, z, birth: this.time, mother: o.mother, father: o.father, gen: o.gen });
      if (o.name) t.label = o.name;
      t._t = this.time; t._fruits = 0; this._join(t, o.line);
      this.trees.push(t); this._leafOf(t); this._register(t, o.mother, o.father);
      this._emit('tree:add', t); this._emit('plant:birth', t); return t;
    }
    _removeTree(t) {
      const i = this.trees.indexOf(t); if (i < 0) return; this.trees.splice(i, 1); if (this._li > i) this._li--;
      this._ids.delete(t.id); t._line.n--; t.gone = true; const b = this.book.get(t.id); if (b && !b.end) b.end = this.time;
      this._feed(t.x, t.z, 2 + t.height * 0.35, 0.05 + 0.03 * Math.min(8, t.height)); this._emit('tree:remove', t);
    }
    // apporte de la matière organique autour d'un point
    _feed(x, z, r, a) { this._splash(this.soil.fertility, x, z, r, a); }
    _splash(f, x, z, r, a) {
      const n = Math.ceil(r / 2) + 1, ci = (x + HALF) >> 1, cj = (z + HALF) >> 1;
      for (let j = cj - n; j <= cj + n; j++) for (let i = ci - n; i <= ci + n; i++) {
        if (i < 0 || j < 0 || i >= N || j >= N) continue; const d = Math.hypot(i * 2 - HALF + 1 - x, j * 2 - HALF + 1 - z), w = 1 - smooth(r * 0.5, r + 1.4, d);
        if (w > 0) f[j * N + i] = clamp(f[j * N + i] + a * w, 0, 1);
      }
    }

    /* ---------- lignées : regroupement par ressemblance, pour les niches, les statistiques et les maladies propres à une espèce ---------- */
    _gap(e, f) { let s = 0; for (let i = 0; i < 64; i++) s += Math.abs(e[i] - f[i]); return s / 64; }
    _lineFor(g, hint, peek) {
      const p = GG.express(g); if (hint && this._gap(p.e, hint.e) < LINE) return hint;
      let best = null, bd = LINE; for (const l of this.lines) if (l.kind === g.kind) { const d = this._gap(p.e, l.e); if (d < bd) { bd = d; best = l; } }
      return best || (peek ? null : { id: this._nextLine++, kind: g.kind, name: GG.speciesName(g), n: 0, e: Float32Array.from(p.e) });
    }
    _join(plant, hint) { const l = plant._line = this._lineFor(plant.genome, hint); l.n++; if (!this.lines.includes(l)) this.lines.push(l); }
    // une fois l'an : la moyenne de chaque lignée suit ses membres, les lignées devenues semblables se confondent
    * _relines() {
      const sum = new Map(), H = this.herbs, add = p => { let s = sum.get(p._line); if (!s) sum.set(p._line, s = new Float64Array(65)); const e = p.ph.e; for (let i = 0; i < 64; i++) s[i] += e[i]; s[64]++; };
      this.trees.forEach(add); for (let i = 0; i < H.length; i++) { add(H[i]); if (i % 600 === 599) yield; }
      const L = this.lines; for (const [l, s] of sum) for (let i = 0; i < 64; i++) l.e[i] = s[i] / s[64]; yield;
      const to = new Map(); L.sort((a, b) => b.n - a.n);
      for (let i = 0; i < L.length; i++) for (let j = 0; j < i; j++) if (L[i].kind === L[j].kind && !to.has(L[j]) && this._gap(L[i].e, L[j].e) < LINE * 0.62) { to.set(L[i], L[j]); break; }
      if (to.size) { const mv = p => { const q = to.get(p._line); if (q) { p._line.n--; p._line = q; q.n++; } }; this.herbs.forEach(mv); this.trees.forEach(mv); }
      this.lines = L.filter(l => l.n > 0); yield;
      const seen = new Map(), look = p => { const l = p._line, d = this._gap(p.ph.e, l.e), b = seen.get(l); if (!b || d < b[0]) seen.set(l, [d, p]); };
      this.trees.forEach(look); for (let i = 0; i < H.length; i++) { look(H[i]); if (i % 600 === 599) yield; }
      for (const [l, b] of seen) l.name = GG.speciesName(b[1].genome);                 // nom de l'individu le plus typique
    }
    _plants(f) { this.herbs.forEach(f); this.trees.forEach(f); }
    lineOf(plant) { const l = plant && plant._line; return l ? { id: l.id, name: l.name, count: l.n } : null; }
    // parasites et maladies : ils frappent d'autant plus une lignée qu'elle est répandue
    _pest(line, kind) { const tot = kind === 'T' ? this.trees.length : this.herbs.length; return tot < 20 ? 0 : smooth(0.05, 0.32, line.n / tot); }

    /* =====================================================================
       Milieu : eau, lumière, nourriture, voisines
       ===================================================================== */
    // lumière au ras du sol ; les feuillages caducs ne font de l'ombre qu'en saison
    _ground(x, z) { return 1 - (1 - this.light.ground(x, z)) * this._canopy; }
    // gêne des voisines : proches, grandes, parentes, ou actives à la même saison
    _crowd(x, z, p, line, self) {
      const R = 1.25, size = p.size, date = p.bloomDate, i0 = Math.max(0, (x - R + HALF) >> 1), i1 = Math.min(N - 1, (x + R + HALF) >> 1), j0 = Math.max(0, (z - R + HALF) >> 1), j1 = Math.min(N - 1, (z + R + HALF) >> 1); let s = 0;
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const l = this._cells[j * N + i];
        for (let k = 0; k < l.length; k++) {
          const h = l[k]; if (h === self) continue; const dx = h.x - x, dz = h.z - z, d2 = dx * dx + dz * dz; if (d2 >= R * R) continue;
          const dt = (h.ph.bloomDate - date) * 7;
          s += (1 - Math.sqrt(d2) / R) * (0.3 + 0.7 * h.g) * (h.ph.size > size ? 1.1 : 0.8) * (h._line === line ? 1.25 : 0.4 + 0.5 / (1 + dt * dt * dt * dt));
        }
      }
      return s;
    }
    // adéquation d'une herbacée à un lieu, 0..1.3 ; les compromis évitent qu'un gène soit toujours bon à prendre
    _suit(p, x, z, crowd) {
      const c = cellOf(x, z), m = this.soil.moisture[c], f = this.soil.fertility[c], L = this._ground(x, z), e = p.e, s = p.shadeTol;
      const dw = (m - p.waterOpt) / 0.25, water = Math.exp(-dw * dw), need = lerp(0.8, 0.16, s);
      const light = smooth(need * 0.2, need, L) * (1 - 0.34 * s * smooth(0.5, 1, L));    // une plante d'ombre souffre en plein soleil
      const hunger = 0.16 + 0.3 * e[0] + 0.14 * e[1] + 0.1 * e[62], food = 0.5 + 0.55 * smooth(0, hunger * 1.4, f);
      return Math.min(1.3, 1.34 * water * light * food / (1 + 0.26 * crowd));
    }
    _suitTree(p, x, z) {
      const c = cellOf(x, z), dw = (this.soil.moisture[c] - p.waterOpt) / 0.34, food = 0.62 + 0.5 * smooth(0, 0.6, this.soil.fertility[c]);
      return clamp(1.18 * Math.exp(-dw * dw) * food, 0.12, 1.3);
    }
    soilAt(x, z, out) {
      out = out || {}; const fx = clamp((x + HALF) / 2 - 0.5, 0, N - 1.001), fz = clamp((z + HALF) / 2 - 0.5, 0, N - 1.001), i = fx | 0, j = fz | 0, u = fx - i, v = fz - j, k = j * N + i;
      const b = a => lerp(lerp(a[k], a[k + 1], u), lerp(a[k + N], a[k + N + 1], u), v);
      out.moisture = b(this.soil.moisture); out.fertility = b(this.soil.fertility); out.light = this._ground(x, z); return out;
    }

    // sol : l'eau revient vers son climat (saison, année sèche ou humide), la pluie du moment s'ajoute en temps réel
    _soil(days, rain, k0, k1) {
      const M = this.soil.moisture, F = this.soil.fertility, y = this.yearFrac, bm = this._baseM, bf = this._baseF, ca = this.light.ca;
      const clim = 0.1 * Math.cos((y - 0.88) * TAU) + this._yearWet, a = 1 - Math.exp(-days / 9), b = 1 - Math.exp(-days / 260), fall = smooth(0.57, 0.62, y) * (1 - smooth(0.76, 0.8, y)) * days * 0.0042;
      for (let k = k0; k < k1; k++) {
        const j = k / N | 0, i = k - j * N, cover = Math.min(1.5, ca[(j * 2 + 1) * CFG.SIZE + i * 2 + 1]);
        const want = this._wet[k] ? 0.98 : clamp(bm[k] + clim * (1 - 0.6 * smooth(0.6, 0.9, bm[k])) + 0.05 * cover, 0.06, 0.95);   // le sol reste frais sous les feuillages
        M[k] = clamp01(M[k] + (want - M[k]) * a + rain * (1 - M[k])); F[k] = clamp01(F[k] + (bf[k] - F[k]) * b + fall * cover * (1 - F[k]));
      }
    }

    /* =====================================================================
       Temps
       ===================================================================== */
    _tick(days) {
      const oy = this.year, os = this.season; this.time += days;
      this.year = Math.floor(this.time / YEAR); const d = this.time - this.year * YEAR; this.yearFrac = d / YEAR; this.day = Math.floor(d); this.season = Math.min(3, Math.floor(d / CFG.SEASON)); this.seasonName = SEASONS[this.season];
      if (oy !== this.year) { const a = GG.hash01(this.seed + this.year * 7, 31), b = GG.hash01(this.seed + this.year * 7, 32); this._yearWet = (a + b - 1) * 0.13; this._snowy = GG.hash01(this.seed + this.year, 33); }
      const e = this._env, y = this.yearFrac; e.y = y; e.year = this.year; e.gf = GG.growthFactor(y); e.light = this.light;
      this._sap = 1 + 0.9 * (1 - smooth(0.16, 0.34, y)); this._canopy = 0.3 + 0.7 * smooth(0.02, 0.13, y) * (1 - smooth(0.58, 0.74, y));
      if (days > 0 && os !== this.season) this._newSeason();
      if (days > 0 && oy !== this.year) this._emit('year', this.year);
    }
    _newSeason() {
      const s = this.season;
      if (s === 0) { this._job(this._relines()); this._bugsNew(); this._migrants(); for (const g of this.groves) { g.x = clamp(g.x + this.rng.gauss() * 0.7, -42, 42); g.z = clamp(g.z + this.rng.gauss() * 0.7, -42, 42); if (Math.hypot(g.x - CFG.SPAWN.x, g.z - CFG.SPAWN.z) < 14 || terrain.pondDist(g.x, g.z) < 1.6) { g.x *= 0.96; g.z *= 0.96; } } }
      else if (s === 1) this._job(this._sweepBook());
      if (this._statK++ % this._statEvery === 0) this._job(this._sample());
      this._emit('season', s);
    }
    // travaux annuels découpés en petites tranches, une par image (d'un seul tenant pendant prewarm)
    _job(g) { if (this._quiet) while (!g.next().done); else this._jobs.push(g); }
    setSpeed(i) { i = clamp(i | 0, 0, CFG.SPEEDS.length - 1); if (i === this.speedIndex) return; this.speedIndex = i; this.speed = CFG.SPEEDS[i]; GG.emit('speed', i); }

    async prewarm(years, onProgress) {
      const r = this.rng, t0 = this.time, end = t0 + (years === undefined ? 16 : years) * YEAR + 0.28 * YEAR; this._quiet = true;
      for (const q of this._queue) q.t = t0 + (end - t0) * 0.66 * Math.pow(q.k, 1.15);     // les fondateurs germent l'un après l'autre
      let last = now(), k = 0;
      while (this.time < end - 1e-6) {
        const left = end - this.time; this._advance(Math.min(left, left < 24 ? 1 : 2), k++, left > YEAR * 1.3 ? 2 : 1);
        if (onProgress && now() - last > 70) { await onProgress(clamp01((this.time - t0) / (end - t0))); last = now(); }
      }
      this._relight(); for (const t of this.trees) this._stepTree(t);
      for (const b of this.insects) { b.active = true; b.plantId = null; b.wait = r.next() * 1.5; }
      this._quiet = false; if (onProgress) await onProgress(1);
    }
    // un pas grossier de tout l'écosystème (prewarm) : les arbres un pas sur deux, les fleurs un pas sur `coarse`
    _advance(d, k, coarse) {
      this._tick(d); this._plantQueue(); this._soil(d, 0, 0, NC); if (k % 7 === 0) this._relight();
      coarse = coarse || 1; for (let i = k % coarse; i < this.herbs.length;) if (!this._stepHerb(this.herbs[i])) i += coarse;
      const lazy = this._env.gf <= 0 ? 6 : 2; for (let i = this.trees.length - 1; i >= 0; i--) if ((i + k) % lazy === 0) this._stepTree(this.trees[i]);
      for (let i = this.seeds.length - 1; i >= 0; i--) this._stepSeed(i);
    }
    _plantQueue() {
      while (this._queue.length && this._queue[0].t <= this.time) {
        const q = this._queue.shift(); if (this._trunkDist(q.x, q.z) < 3) continue;
        const t = this._addTree(GG.founder(q.id, this.rng), q.x, q.z, null); if (q.old) { t.age = Math.min(q.old, t.life * 0.4); t.birth = this.time - t.age; this.book.get(t.id).t = t.birth; }
      }
    }
    _relight() { const L = this.light; L.begin(); for (const t of this.trees) L.addTree(t); L.commit(); this._li = -1; this._lightT = this.time; }

    /* une image de jeu : dt en secondes réelles */
    update(dt) {
      if (!(dt > 0)) return; dt = Math.min(dt, 0.25);
      const sp = this.speed, days = dt * CFG.DAYS_PER_SEC * sp;
      this._sky(dt, days);
      if (this._jobs.length && this._jobs[0].next().done) this._jobs.shift();
      if (days > 0) {
        this._tick(days); if (this._queue.length) this._plantQueue();
        // sol : un tour complet en 20 images environ
        this._soilDays += days; this._soilRain += this.weather.rain * dt * 0.011; const a = this._soilI, b = Math.min(NC, a + 125); this._soilAcc = this._soilAcc || [0, 0];
        if (a === 0) { this._soilAcc[0] = this._soilDays; this._soilAcc[1] = this._soilRain; this._soilDays = this._soilRain = 0; }
        this._soil(this._soilAcc[0], this._soilAcc[1], a, b); this._soilI = b >= NC ? 0 : b;
        this._lightStep();
        // fleurs : toutes revues en 0,2 s, deux fois plus vite aux grandes vitesses
        this._hAcc += this.herbs.length * dt / (sp >= 16 ? 0.1 : 0.2);
        for (let k = Math.min(this.herbs.length, this._hAcc | 0), c = this._hAcc -= this._hAcc | 0; k > 0 && this.herbs.length; k--) { if (this._hi >= this.herbs.length) this._hi = 0; if (!this._stepHerb(this.herbs[this._hi])) this._hi++; }
        this._treeStep(sp);
        this._sAcc += this.seeds.length * Math.min(1, dt / (sp >= 16 ? 0.12 : 0.5));
        for (let k = this._sAcc | 0, c = this._sAcc -= this._sAcc | 0; k > 0 && this.seeds.length; k--) { if (--this._si < 0 || this._si >= this.seeds.length) this._si = this.seeds.length - 1; this._stepSeed(this._si); }
      }
      this._bugs(dt);
    }
    // ombre recalculée quelques arbres à la fois, dans le tampon caché, puis échangée d'un coup
    _lightStep() {
      if (this._li < 0) { if (this.time - this._lightT < 3 && !this._lightDirty) return; this._lightDirty = false; this._lightT = this.time; this._li = 0; this.light.begin(); return; }
      let budget = 400; while (this._li < this.trees.length && budget > 0) { const t = this.trees[this._li++]; this.light.addTree(t); budget -= t.segs.length; }
      if (this._li >= this.trees.length) { this.light.commit(); this._li = -1; }
    }
    // arbres : un pas quand le retard le justifie, sous un budget de tronçons par image
    _treeStep(sp) {
      const T = this.trees, gf = this._env.gf, step = (sp >= 64 ? 1.4 : sp >= 16 ? 0.7 : 0.3) * (gf > 0 ? 1 : sp >= 16 ? 2 : 4); let budget = sp >= 64 ? 1700 : sp >= 16 ? 1100 : 600;
      for (let i = T.length - 1; i >= 0; i--) {
        const t = T[i]; if (!t.dead) this._leafOf(t); else if (t.deadT > 1.45 && t.deadT < 1.56) this._stepTree(t);     // la chute se joue image par image
      }
      for (let n = T.length; n > 0 && budget > 0 && T.length; n--) {
        if (this._ti >= T.length) this._ti = 0; const t = T[this._ti]; if (this.time - t._t < step) { this._ti++; continue; }
        budget -= t.segs.length + 20; if (!this._stepTree(t)) this._ti++;
      }
    }
    _leafOf(t) { if (!t.dead) GG.leafPhase(this.yearFrac, t.ph.evergreen, t.phase, t); }

    /* =====================================================================
       Fleurs
       ===================================================================== */
    // renvoie true si la plante a quitté le pré
    _stepHerb(h) {
      const d = this.time - h._t; if (d <= 0) return false; h._t = this.time;
      const e = this._env, p = h.ph, y = e.y, c = h._c;
      if (h.pollen.length && h.bloomT >= 0) this._ripen(h, y);
      if (h.dying) { h.grow(d, e); if (h.gone) { this._removeHerb(h); return true; } return false; }
      if (this.time - h._ft > 4.5) {
        const el = Math.min(8, this.time - h._ft); h._ft = this.time; h._fit = this._suit(p, h.x, h.z, this._crowd(h.x, h.z, p, h._line, h)) * (1 - 0.22 * this._pest(h._line, 'F'));
        const F = this.soil.fertility; F[c] = Math.max(0, F[c] - 0.00035 * el * (0.35 + p.size) * h.g * e.gf);                      // ce que la plante puise
      }
      // une vivace repart au printemps sur ses réserves : elle est prête à sa date de floraison
      const gf = e.gf; if (h.age > 90) e.gf = gf * this._sap; e.fit = h._fit; h.grow(d, e); e.gf = gf;
      if (h.bloomT < 0) { if (h._crop !== -1 || h._shed) { h._crop = -1; h._shed = 0; } }
      else if (h.blooming && h.pollen.length < 5) {                                                                     // pollinisation de fond : vent, petits insectes
        const k = 0.42 * this._share * d * h._show * lerp(this._prefWhite, this._pref[Math.min(35, h._hue * 36 | 0)], h._sat);
        if (this.rng.next() < k) this._breeze(h);
      }
      return false;
    }
    // une butineuse anonyme arrive d'une fleur ouverte des environs, de préférence de la même couleur
    _breeze(h) {
      const r = this.rng, p = h.ph; let pick = null, sum = 0; const ci = (h.x + HALF) >> 1, cj = (h.z + HALF) >> 1, R = r.chance(0.15) ? 6 : 2;
      for (let j = Math.max(0, cj - R); j <= Math.min(N - 1, cj + R); j++) for (let i = Math.max(0, ci - R); i <= Math.min(N - 1, ci + R); i++) {
        const l = this._cells[j * N + i];
        for (let k = 0; k < l.length; k++) {
          const o = l[k]; if (o.open <= 0.35 || o === h || !o.blooming) continue; let dh = Math.abs(h._hue - o._hue); if (dh > 0.5) dh = 1 - dh; const ds = h._sat - o._sat, dx = o.x - h.x, dz = o.z - h.z;
          const w = o._show * (0.1 + 1 / (1 + dh * dh * 160 * Math.min(h._sat, o._sat) + ds * ds * 9)) / (1 + (dx * dx + dz * dz) * 0.06); sum += w; if (r.next() * sum < w) pick = o;
        }
      }
      if (pick && r.next() < GG.compat(h.genome, pick.genome)) this._fertilize(h, null, this._ref(pick));
      else if (r.next() < p.selfing * 0.4) this._fertilize(h, null, this._ref(h));                                      // faute de mieux, son propre pollen
    }
    _fertilize(plant, seg, father) {
      if (plant.kind === 'F') { if (plant.pollen.length >= 8) return false; plant._dads.length = plant.pollen.length; plant.pollen.push(father.genome); plant._dads.push(father); }
      else { if (!seg || seg.pollen) return false; seg.pollen = father.genome; seg._dad = father; seg.fruit = 0; plant._fruits++; }
      this._emit('pollinated', plant, seg, father); return true;
    }
    // graines mûres : elles partent une à une, ou toutes ensemble aux premières gelées
    _ripen(h, y) {
      const L = h.ph.bloomLength * YEAR, t = h.bloomT - (L * 0.9 + 8), frost = y > 0.722 || (h.dying && h.bloomT > L * 0.6); if (t <= 0 && !(frost && h.bloomT > L * 0.5)) return;
      if (h._crop < 0) {
        const e = h.ph.e, lon = h.ph.longevity, eager = clamp(2.9 / (lon + 0.55), 0.6, 1.8);                              // vivre peu, semer beaucoup
        const c = (0.75 + 1.65 * Math.pow(e[53], 0.8)) * (h.ph.pappus ? 1.4 : 1) * (0.86 + 0.14 * e[49]) * (1.24 - 0.3 * e[51] - 0.34 * e[62]) * (1 - Math.exp(-h.pollen.length * 0.55)) * clamp(h._fit + 0.25, 0.2, 1.2) * (0.4 + 0.6 * h.health) * eager;
        h._crop = Math.floor(c + this.rng.next());
      }
      const due = frost ? h._crop : Math.ceil(h._crop * clamp01(t / 9)); while (h._shed < due) { h._shed++; this._shedHerb(h); }
      if (frost) h.pollen.length = 0;
    }
    _shedHerb(h) {
      const r = this.rng, i = r.int(h.pollen.length), dad = h._dads[i] || this._ref(h), p = h.ph; if (h.pollen[i] !== dad.genome) return;
      const g = GG.cross(h.genome, dad.genome, r, h._boost * WILD), far = r.chance(0.07) ? 5 : 1,                        // de loin en loin, un oiseau ou un pelage
        d = far * p.dispersal * (0.15 + 0.85 * -Math.log(1 - r.next() * 0.97)), a = p.pappus ? this.weather.windDir + r.gauss() * 0.9 : r.range(0, TAU);
      this._sowWild(g, h.x + Math.cos(a) * d, h.z + Math.sin(a) * d, this._ref(h), dad, Math.max(h.gen, (dad.gen || 0)) + 1, h._line, h, null, p.pappus, p.seedCount);
    }
    _sowWild(genome, x, z, mother, father, gen, line, plant, seg, pappus, many) {
      const inside = terrain.inField(x, z, 0.4) && terrain.pondDist(x, z) > 1.03 && !taken(x, z, genome.kind === 'T' ? 1.1 : 0.12) && !(genome.kind === 'T' && seat(x, z));
      if (!this._quiet && (this.speed <= 4 || this.rng.next() < 6 / this.speed)) {
        const from = seg ? seg.p1.slice() : plant.headPos(this.rng.int(8)); GG.emit('seed:release', { from, to: [x, terrain.surface(x, z), z], pappus: !!pappus, kind: genome.kind, genome });
      }
      if (inside) this._addSeed({ genome, x, z, kind: genome.kind, mother, father, gen, line, dorm: this.rng.range(12, 40) + Math.max(0, 0.5 - this.yearFrac) * YEAR, odds: 1.25 - 0.022 * Math.min(22, many || 8) });      // beaucoup de graines : chacune est plus petite
    }
    _addSeed(o) {
      const s = { id: this._nextSeed++, x: o.x, z: o.z, genome: o.genome, kind: o.kind, age: 0, mother: o.mother || null, father: o.father || null, gen: o.gen || 0, dorm: o.dorm, odds: o.odds || 1, mine: !!o.mine, _t: this.time, _line: o.line || null, _name: o.name };
      if (this.seeds.length < MAX_SEEDS) this.seeds.push(s);
      else for (let k = 0; k < 9; k++) { const i = this.rng.int(this.seeds.length); if (!this.seeds[i].mine) { this.seeds[i] = s; break; } }      // la place manque : loterie
      return s;
    }
    _dropSeed(i) { const l = this.seeds.pop(); if (i < this.seeds.length) this.seeds[i] = l; }

    /* ---------- graines au sol ---------- */
    _stepSeed(i) {
      const s = this.seeds[i], d = this.time - s._t; if (d <= 0) return; s._t = this.time; s.age += d;
      const r = this.rng, y = this.yearFrac;
      if (s.age < s.dorm) return;
      if (s.mine) { this._dropSeed(i); this._sprout(s, true); return; }
      const rate = y < 0.24 ? (s.kind === 'T' ? 0.03 : 0.045) : y > 0.5 && y < 0.68 && s.kind === 'F' ? 0.013 : 0.0004;
      if (r.next() < rate * d) { this._dropSeed(i); this._sprout(s, false); }
      else if (r.next() < 0.002 * d * (s.age > YEAR * 1.6 ? 4 : 1)) this._dropSeed(i);                                  // mangée, moisie, perdue
    }
    // la graine s'ouvre : lumière, eau, place ? renvoie la plante, ou null
    _sprout(s, sure) {
      const r = this.rng, p = GG.express(s.genome), o = { mother: s.mother, father: s.father, gen: s.gen, line: s._line, name: s._name };
      if (s.kind === 'T') {
        const live = this.trees.length, near = this._trunkDist(s.x, s.z); if (live >= CFG.MAX_TREES || near < (sure ? 1.2 : 3.3)) return null;
        if (!sure) {
          const line = this._lineFor(s.genome, s._line, true), odds = 0.72 * this._treeOdds * this._grove(s.x, s.z) * smooth(0.12, lerp(0.85, 0.3, p.shadeTol), this.light.ground(s.x, s.z)) * smooth(0.25, 0.9, this._suitTree(p, s.x, s.z)) * (1 - 0.8 * (line ? this._pest(line, 'T') : 0));
          if (live >= TREE_CAP || Math.hypot(s.x - CFG.SPAWN.x, s.z - CFG.SPAWN.z) < 6 || terrain.pondDist(s.x, s.z) < 1.15 || r.next() >= odds) return null;
        }
        return this._addTree(s.genome, s.x, s.z, o);
      }
      if (this.herbs.length >= (sure ? CFG.MAX_HERBS : HERB_CAP)) return null;
      if (!sure) {
        const c = this._crowd(s.x, s.z, p, s._line, null), f = this._suit(p, s.x, s.z, c * 0.6), room = clamp(1.7 - this.herbs.length / 4000, 0, 1);
        if (r.next() >= 2.3 * s.odds * smooth(0.14, 0.95, f) * Math.exp(-0.24 * c) * room * (1 - 0.7 * (s._line ? this._pest(s._line, 'F') : 0))) return null;
      }
      return this._addHerb(s.genome, s.x, s.z, o);
    }
    get _treeOdds() { const n = this.trees.reduce((a, t) => a + (t.dead ? 0 : 1), 0); return clamp(1.5 - n / 36, 0.06, 1); }
    // chaque printemps, le vent et les oiseaux apportent quelques graines d'ailleurs
    _migrants() {
      const r = this.rng, put = (id, x, z, dorm) => { if (terrain.inField(x, z, 0.5) && terrain.pondDist(x, z) > 1.05 && !taken(x, z, 1)) this._addSeed({ genome: GG.founder(id, r), x, z, kind: GG.FOUNDERS.find(f => f.id === id).kind, dorm, odds: 1.25 }); };
      const f = GG.founderIds('F'), t = GG.founderIds('T'), id = r.pick(f), x = r.range(-46, 46), z = r.range(-46, 46);
      for (let i = 0; i < 9; i++) put(id, x + r.gauss() * 1.3, z + r.gauss() * 1.3, 1);                                   // un petit groupe, pour qu'il puisse se reproduire
      for (let i = 0; i < 4; i++) put(r.pick(f), r.range(-49, 49), r.range(-49, 49), 1);
      for (let i = 0; i < 8; i++) { const g = r.pick(this.groves); if (g) put(r.pick(t), g.x + r.gauss() * g.r * 0.8, g.z + r.gauss() * g.r * 0.8, 1); }
    }

    /* =====================================================================
       Arbres
       ===================================================================== */
    // ouverture des fleurs d'un tronçon, 0..1
    segOpen(t, s) { return t.dead || !t.mature || s.leafy <= 0 ? 0 : GG.bloomCurve(this.yearFrac, s.ph.bloomDate, s.ph.bloomLength); }
    _stepTree(t) {
      let d = this.time - t._t; if (d <= 0) return false; t._t = this.time; const e = this._env, y = e.y;
      if (t.dead) {
        t.grow(t.height < 1.6 ? d * 5 : d, e);                                                                           // un petit arbre mort disparaît vite
        if (t.gone) { this._removeTree(t); return true; } return false;
      }
      e.fit = this._suitTree(t.ph, t.x, t.z) * (1 - 0.15 * this._pest(t._line, 'T'));
      // jeunes arbres : l'ombre ou un sol contraire les épuise
      if (t.height < 3.5 && e.gf > 0) {
        const top = t.segs[0].p1, L = this.light.sample(t.x, top[1] + 0.6, t.z) * 0.5 + 0.5 * this.light.ground(t.x, t.z), need = lerp(0.62, 0.14, t.ph.shadeTol), bad = Math.max(0, 1 - L / need) + Math.max(0, 0.32 - e.fit) * 2;
        t.health = clamp01(t.health + d * e.gf * (bad > 0 ? -0.022 * bad : 0.01)); if (t.health <= 0) t.die('ombre');
      } else if (t.health < 1) t.health = Math.min(1, t.health + d * 0.004);
      if (!t.dead) {
        const F = this.soil.fertility, c = cellOf(t.x, t.z); F[c] = Math.max(0, F[c] - 0.0005 * d * e.gf);
        this._blossom(t, d, y); t.grow(d, e); if (t.mutBoost > 1) t.mutBoost = Math.max(1, t.mutBoost - d * 0.06);
      }
      if (t.dead) { this._fall(t); const b = this.book.get(t.id); if (b) b.end = this.time; } else this._leafOf(t);
      return false;
    }
    _fall(t) { t._fruits = 0; for (const s of t.segs) { s.pollen = null; s.fruit = 0; s._dad = null; } }
    // fleurs, fruits et graines : tout se joue au niveau du tronçon, avec son propre ADN
    _blossom(t, d, y) {
      const r = this.rng, p = t.ph;
      if (t.mature && y > p.bloomDate - 0.05 && y < p.bloomDate + p.bloomLength + 0.05) {
        const n = r.poisson(d * 3.6 * (0.35 + 0.65 * p.headCount) * (0.5 + this._share * 0.5));
        for (let i = 0; i < n; i++) { const s = r.pick(t.segs); if (!s.pollen && this.segOpen(t, s) > 0.3) this._pollenTree(t, s); }
      }
      if (!t._fruits) return;
      if (y > 0.8 || y < 0.02) return this._fall(t);
      const drop = 1 - Math.exp(-d * 0.11 * (0.6 + this.weather.wind)); let left = 0;
      for (const s of t.segs) {
        if (!s.pollen) continue; const end = s.ph.bloomDate + s.ph.bloomLength, ripe = 0.585 + 0.07 * GG.hash01(s.id, 9); s.fruit = Math.max(s.fruit, clamp01((y - end + 0.03) / (ripe - end + 0.03)));
        if (s.fruit >= 1 && r.next() < (y > 0.735 ? 1 : drop)) { this._shedTree(t, s); s.pollen = null; s._dad = null; s.fruit = 0; } else left++;
      }
      t._fruits = left;
    }
    // d'où vient le pollen d'un tronçon : un arbre fleuri proche et ressemblant, sinon l'arbre lui-même
    _pollenTree(t, s) {
      const r = this.rng; let pick = null, sum = 0;
      for (const o of this.trees) {
        if (o === t || o.dead || !o.mature || !o.segs.length) continue; const q = o.ph, open = GG.bloomCurve(this.yearFrac, q.bloomDate, q.bloomLength); if (open < 0.25) continue;
        const w = open * display(q) * (o._line === t._line ? 1.6 : 0.5) / (1 + ((o.x - t.x) ** 2 + (o.z - t.z) ** 2) / 330); sum += w; if (r.next() * sum < w) pick = o;
      }
      if (pick) { const b = r.pick(pick.segs), from = this.segOpen(pick, b) > 0.25 ? b : pick.segs[0]; if (r.next() < GG.compat(s.genome, from.genome)) return this._fertilize(t, s, this._ref(pick, from)); }
      if (r.next() < s.ph.selfing * 0.3) { const b = r.pick(t.segs); return this._fertilize(t, s, this._ref(t, b)); }
      return false;
    }
    _shedTree(t, s) {
      const r = this.rng, p = s.ph, dad = s._dad || this._ref(t); if (r.next() > 0.3 + 0.08 * p.seedCount) return;           // les oiseaux en mangent
      const g = GG.cross(s.genome, dad.genome, r, (s._boost || 1) * WILD), d = 0.8 + p.dispersal * (0.12 + 0.62 * -Math.log(1 - r.next() * 0.97)), a = p.pappus ? this.weather.windDir + r.gauss() * 0.9 : r.range(0, TAU);
      this._sowWild(g, s.p1[0] + Math.cos(a) * d, s.p1[2] + Math.sin(a) * d, this._ref(t, s), dad, t.gen + 1, t._line, t, s, p.pappus, p.seedCount * 3);
    }

    /* =====================================================================
       Insectes butineurs
       ===================================================================== */
    // au printemps, une partie des insectes laisse la place à une génération neuve, aux goûts différents
    _bugsNew() {
      const r = this.rng; let id = 1;
      for (const type in BUGS) for (let i = 0; i < BUGS[type].n; i++, id++) {
        let b = this.insects[id - 1]; if (!b) this.insects.push(b = { id, type, hue: 0, plantId: null, seg: null, head: 0, active: false, pollen: [], visits: 0, wait: r.next() * 4, flying: false, eta: 0, _last: [0, 0, 0, 0] }); else if (r.chance(0.5)) continue;
        b.hue = GG.fract(r.pick(BUGS[type].hues) + r.gauss() * 0.05 + 1); b.visits = 0; b.pollen.length = 0;
      }
      this._tastes();
    }
    _tastes() {                                          // goût moyen de la communauté, utilisé par la pollinisation de fond
      const f = this._pref.fill(0), n = this.insects.length; let w = 0;
      for (const b of this.insects) { w += BUGS[b.type].white / n; for (let i = 0; i < 36; i++) { const d = GG.circDelta(b.hue, (i + 0.5) / 36) / 0.13; f[i] += (0.12 + 0.98 * Math.exp(-d * d)) / n; } }
      for (let i = 0; i < 36; i++) f[i] = clamp(f[i] * 2.1, 0.3, 1); this._prefWhite = clamp01(w * 1.35);
    }
    // part de la pollinisation qui revient aux butineurs anonymes : les insectes visibles ne suivent plus quand le temps file
    get _share() { return this._quiet ? 1 : this.speed <= 1 ? 0.45 : this.speed <= 4 ? 0.75 : 1; }
    _bugs(dt) {
      const W = this.weather, y = this.yearFrac, slow = this.speed <= 4, season = y > 0.015 && y < 0.7;
      const awake = season && (!slow || (this.daylight > 0.3 && W.rain < 0.18 && W.snow < 0.05 && W.temp > 6)), pace = this.speed <= 1 ? 1 : this.speed <= 4 ? 1.6 : this.speed <= 16 ? 3 : 5, r = this.rng;
      for (const b of this.insects) {
        if ((b.wait -= dt * pace) > 0) continue;
        if (awake !== b.active) { b.active = awake; b.wait = r.range(0.2, 6); if (!awake) { b.flying = false; b.pollen.length = 0; } continue; }     // chacun s'endort et s'éveille à son heure
        if (!awake) { b.wait = 2; continue; }
        if (b.flying) {                                                                                                   // il se pose
          b.flying = false; const S = BUGS[b.type].stay, p = this._ids.get(b.plantId); b.wait = r.range(S[0], S[1]); if (p) this._visit(b, p); else b.wait = 0.1;
        } else this._hop(b);
      }
    }
    // choix de la prochaine fleur : couleur préférée, nectar, taille, distance, et pas une déjà visitée à l'instant
    _hop(b) {
      const r = this.rng, B = BUGS[b.type], at = this._ids.get(b.plantId); let x, z;
      if (at) { x = at.x; z = at.z; } else { const h = this.herbs.length && r.pick(this.herbs); x = h ? h.x : r.range(-45, 45); z = h ? h.z : r.range(-45, 45); }
      let pick = null, seg = null, sum = 0; const R = at ? Math.ceil(B.reach / 2) : 7, ci = (x + HALF) >> 1, cj = (z + HALF) >> 1;
      for (let k = 0; k < 46; k++) {
        const i = ci + r.int(R * 2 + 1) - R, j = cj + r.int(R * 2 + 1) - R; if (i < 0 || j < 0 || i >= N || j >= N) continue;
        const l = this._cells[j * N + i];
        for (let q = 0; q < l.length; q++) {
          const h = l[q]; if (!h.blooming || h === at || b._last.includes(h.id)) continue;
          let w = taste(b.hue, B.white, h.ph) * h._show * h.open; w *= w; w /= 1 + ((h.x - x) ** 2 + (h.z - z) ** 2) * 0.05; sum += w; if (r.next() * sum < w) pick = h;
        }
      }
      if (this.yearFrac < 0.45) for (const t of this.trees) {                                                              // les arbres en fleurs, vus de plus loin
        const p = t.ph; if (t.dead || !t.mature || t === at && r.chance(0.35) || GG.bloomCurve(this.yearFrac, p.bloomDate, p.bloomLength) < 0.3) continue; const d2 = (t.x - x) ** 2 + (t.z - z) ** 2; if (d2 > 700) continue;
        const s = r.pick(t.segs); if (this.segOpen(t, s) < 0.3) continue; let w = taste(b.hue, B.white, s.ph) * display(s.ph); w *= w * 5 / (1 + d2 * 0.02); sum += w; if (r.next() * sum < w) { pick = t; seg = s; }
      }
      if (!pick) { b.plantId = null; b.seg = null; b.wait = r.range(1, 4); return; }
      if (pick.kind === 'F') seg = null; b._last.shift(); b._last.push(pick.kind === 'F' ? pick.id : -1);
      const d = seg ? Math.hypot(seg.p1[0] - x, seg.p1[1] - pick.y, seg.p1[2] - z) : Math.hypot(pick.x - x, pick.z - z);
      b.plantId = pick.id; b.seg = seg; b.head = seg ? 0 : r.int(34); b.flying = true; b.eta = b.wait = 1 + d / B.fly;
    }
    _visit(b, p) {
      const r = this.rng, seg = p.kind === 'T' ? b.seg : null, open = seg ? this.segOpen(p, seg) > 0.2 && p.segs.includes(seg) : p.kind === 'F' && p.blooming; if (!open) { b.wait = 0.2; b.seg = null; return; }
      const g = seg ? seg.genome : p.genome; let ok = false; b.visits++;
      for (let i = b.pollen.length - 1; i >= 0 && !ok; i--) {
        const q = b.pollen[i]; if (q.plantId === p.id ? r.next() < p.ph.selfing * 0.3 : r.next() < GG.compat(g, q.genome)) { ok = this._fertilize(p, seg, q.ref); b.pollen.splice(i, 1); }
      }
      const ref = this._ref(p, seg); b.pollen.push({ genome: g, plantId: p.id, name: ref.name, ref }); if (b.pollen.length > 3) b.pollen.shift();
      b.fertile = ok; this._emit('insect:visit', b, p, seg, ok);
    }

    /* =====================================================================
       Météo : des épisodes en temps réel, tous les champs glissent doucement
       ===================================================================== */
    _episode(kind, len) {
      const r = this.rng, e = this._ep, s = SKY[kind]; e.kind = kind; for (const k of ['cloud', 'rain', 'snow', 'wind', 'mist']) e[k] = r.range(s[k][0], s[k][1]);
      e.left = len || (kind === 'averse' ? r.range(40, 70) : r.range(50, 150)); e.dir += r.range(-0.9, 0.9);
    }
    _nextSky() {
      const r = this.rng, o = ODDS[this.season], cur = this._ep.kind, wet = k => k === 'pluie' || k === 'averse' || k === 'neige'; let tot = 0;
      const w = k => k === cur ? 0 : k === 'neige' && this.speed > 4 ? 0 : wet(cur) && wet(k) ? o[k] * 0.15 : o[k];
      for (const k in o) tot += w(k); let u = r.next() * tot; for (const k in o) if ((u -= w(k)) < 0) return k; return 'voilé';
    }
    _sky(dt, days) {
      const W = this.weather, e = this._ep, r = this.rng, y = this.yearFrac, sp = this.speed;
      // brume du matin : elle se lève avec le jour
      const D = this.daylight, dawn = D > 0.1 && this._dayPrev <= 0.1; this._dayPrev = D;
      if (dawn && sp <= 4 && e.rain < 0.1 && e.snow < 0.1 && r.chance([0.3, 0.16, 0.5, 0.3][this.season])) this._episode('brume', r.range(60, 120));
      if ((e.left -= dt) <= 0) this._episode(this._nextSky());
      if (e.kind === 'neige' && y > 0.03 && y < 0.73) this._episode(r.chance(0.5) ? 'nuageux' : 'voilé');
      // en temps accéléré modéré, l'hiver est court : on lui laisse une chance de neige
      if (this.season === 3 && this._winter !== this.year) { this._winter = this.year; if (sp <= 4 && e.kind !== 'neige' && r.chance(sp > 1 ? 0.55 : 0.4)) e.next = 'neige'; }
      if (e.next && (e.left < 60 || sp > 1)) { const k = e.next; e.next = null; if (this.season === 3 && sp <= 4) this._episode(k, r.range(60, 140)); }
      const k = (cur, to, T) => cur + (to - cur) * (1 - Math.exp(-dt / T));
      this._gustT += dt; const g = GG.noise2(this._gustT / 23, this.seed % 91), g2 = GG.noise2(this._gustT / 41, 7.7);
      W.cloud = k(W.cloud, clamp01(e.cloud + 0.06 * g2), 9); const under = smooth(0.4, 0.68, W.cloud);                       // pas de pluie avant les nuages
      const wave = e.kind === 'averse' ? 0.75 + 0.35 * g : 0.92 + 0.12 * g; W.rain = k(W.rain, e.rain * under * wave, e.rain ? 5 : 4); W.snow = k(W.snow, e.snow * under * (0.85 + 0.25 * g), 6); if (W.rain < 0.004 && !e.rain) W.rain = 0; if (W.snow < 0.004 && !e.snow) W.snow = 0;
      W.wind = clamp01(k(W.wind, clamp01(e.wind * (1 + 0.55 * g) + 0.05 * g2), 7)); W.windDir += GG.circDelta(W.windDir / TAU, (e.dir + 0.5 * g2) / TAU) * TAU * (1 - Math.exp(-dt / 14)); W.mist = k(W.mist, e.mist, e.kind === 'brume' ? 14 : 11);
      W.temp = k(W.temp, Math.min(seasonalTemp(y) + (D - 0.6) * (6 - 4 * e.cloud) + (e.kind === 'clair' ? 1 : -0.8), e.snow ? 0.5 : 99), sp > 4 ? 0.6 : 5);
      W.wetness = clamp01(W.wetness + dt * (W.rain * 0.13 + (W.mist > 0.4 && W.wetness < 0.3 ? 0.01 : 0) - (W.rain < 0.03 ? (0.012 + 0.012 * clamp01(W.temp / 20) + 0.01 * W.wind) * (0.25 + W.wetness) : 0)));
      // manteau neigeux : il monte avec la neige, fond au redoux ; en temps très accéléré, il suit l'hiver de l'année
      const old = W.snowCover;
      if (sp >= 16) { const w = smooth(0.79, 0.86, y) * (1 - smooth(0.965, 0.995, y)); W.snowCover = k(old, w * clamp01(this._snowy * 1.6 - 0.35) * (sp > 16 ? 0.55 : 0.9), sp > 16 ? 0.45 : 0.9); }
      else W.snowCover = clamp01(old + (W.temp < 2.2 ? W.snow * dt / 30 : 0) - (W.temp > 0.4 || W.rain > 0.1 ? dt * (0.004 + 0.0045 * Math.max(0, W.temp) + 0.03 * W.rain) + days * 0.018 * Math.max(0, W.temp - 1) : W.snow < 0.05 ? dt * 0.0012 : 0));
      if (W.snowCover < old - 1e-5 && W.wetness < 0.45) W.wetness = Math.min(0.45, W.wetness + (old - W.snowCover) * 1.4); if (W.snowCover < 0.002 && W.snowCover < old) W.snowCover = 0;
      // le nom du temps suit ce qu'on voit, pas ce qui se prépare
      const kind = W.snow > 0.1 ? 'neige' : W.rain > 0.1 ? (e.kind === 'averse' || e.kind === 'pluie' ? e.kind : W.kind === 'averse' ? 'averse' : 'pluie') : W.mist > 0.42 ? 'brume' : W.cloud > 0.62 ? 'nuageux' : W.cloud > 0.36 ? 'voilé' : 'clair';
      if (kind !== W.kind) { W.kind = kind; this._emit('weather', kind); }
    }

    /* =====================================================================
       Gestes du joueur : toujours {ok, reason?, ...}
       ===================================================================== */
    _no(reason, more) { return Object.assign({ ok: false, reason }, more); }
    _alive(p) { return p && !p.gone && this._ids.get(p.id) === p; }
    water(x, z, r, amount) {
      if (terrain.isWater(x, z)) return this._no('La mare n\'a pas soif'); if (!terrain.inField(x, z, -1)) return this._no('C\'est au-delà de la clôture');
      r = r || 1.2; this._splash(this.soil.moisture, x, z, r, amount === undefined ? 0.2 : amount); const m = this.soilAt(x, z).moisture;
      this.herbsNear(x, z, r, h => { h._ft = -99; h.health = Math.min(1, h.health + 0.05); }); return { ok: true, moisture: m };
    }
    fertilize(x, z, r, amount) {
      if (terrain.isWater(x, z)) return this._no('Le compost se perdrait dans la mare'); if (!terrain.inField(x, z, -1)) return this._no('C\'est au-delà de la clôture');
      if (this.soilAt(x, z).fertility > 0.97) return this._no('Cette terre est déjà très riche');
      r = r || 1.2; this._feed(x, z, r, amount === undefined ? 0.2 : amount); this.herbsNear(x, z, r, h => { h._ft = -99; h.health = Math.min(1, h.health + 0.05); }); return { ok: true, fertility: this.soilAt(x, z).fertility };
    }
    // un lieu peut-il accueillir une plante mise en terre par le joueur ? renvoie une raison, ou null
    _spot(kind, x, z) {
      if (!terrain.inField(x, z, 0.35)) return 'C\'est trop près de la clôture'; if (terrain.pondDist(x, z) < 1.01) return kind === 'T' ? 'Un arbre ne tiendrait pas dans la mare' : 'Une graine se noierait dans la mare';
      const obstacle = taken(x, z, kind === 'T' ? 0.6 : 0.05); if (obstacle) return obstacle === 'rocher' ? 'Rien ne pousse sur un rocher' : obstacle === 'banc' ? 'Le banc occupe la place' : 'Laissons les ruches tranquilles';
      if (kind === 'T') { if (this.trees.length >= CFG.MAX_TREES) return 'Le pré porte déjà autant d\'arbres qu\'il peut en nourrir'; if (this._trunkDist(x, z) < 2) return 'Trop près d\'un autre tronc'; }
      else {
        if (this.herbs.length >= CFG.MAX_HERBS) return 'Le pré est plein : attendez que l\'hiver fasse de la place'; let near = 0; this.herbsNear(x, z, 0.1, h => { if (!h.dying) near++; }); if (near) return 'Une plante pousse déjà ici';
        let trunk = false; this.treesNear(x, z, 1.2, t => { if (Math.hypot(t.x - x, t.z - z) < t.trunkRadius + 0.08) trunk = true; }); if (trunk) return 'Il y a un tronc ici';
      }
      return null;
    }
    // une graine du joueur attend-elle déjà là ?
    _sown(kind, x, z) { return this.seeds.some(s => s.mine && Math.hypot(s.x - x, s.z - z) < (kind === 'T' && s.kind === 'T' ? 2 : 0.1)) ? 'Une graine attend déjà ici' : null; }
    sow(genome, x, z, o) {
      if (!genome) return this._no('Aucune graine en main'); const why = this._spot(genome.kind, x, z); if (why) return this._no(why); o = o || {};
      const seed = this._sown(genome.kind, x, z); if (seed) return this._no(seed);
      const s = this._addSeed({ genome, x, z, kind: genome.kind, mother: this._parent(o.mother), father: this._parent(o.father), gen: o.gen || 0, name: o.name, dorm: this.rng.range(1.5, 4), mine: true }); return { ok: true, seed: s };
    }
    _parent(p) { return !p ? null : p.genome || !this._ids.get(p.id) ? { id: p.id || 0, name: p.name || '', genome: p.genome || null } : this._ref(this._ids.get(p.id)); }
    plantCutting(genome, x, z, o) {
      if (!genome) return this._no('Aucun greffon en main'); const why = this._spot(genome.kind, x, z); if (why) return this._no(why); o = o || {};
      const q = { name: o.name, mother: this._parent(o.mother), father: this._parent(o.father), gen: o.gen || 0 }; let p;
      if (genome.kind === 'T') { p = this._addTree(genome, x, z, q); const s = p.segs[0]; s.len = Math.min(s.target * 0.92, 0.7); s.age = 20; s.r0 = 0.006; p.thicken(0); p.place(); p.topo++; this._emit('tree:grown', p); }
      else { p = this._addHerb(genome, x, z, q); p.g = 0.5; }
      return { ok: true, plant: p };
    }
    uproot(p) {
      if (!this._alive(p)) return this._no('Il n\'y a plus rien ici');
      if (p.kind === 'F') { this._feed(p.x, p.z, 0.8, 0.05); this._removeHerb(p); return { ok: true, name: p._refc ? p._refc.name : GG.speciesName(p.genome) }; }
      const name = GG.speciesName(p.genome); this._lightDirty = true;
      if (p.height < 2.2 || p.deadT > 1.56) { this._removeTree(p); return { ok: true, name }; }
      if (!p.dead) { p.die('déraciné'); this._fall(p); const b = this.book.get(p.id); if (b) b.end = this.time; }
      if (p.deadT < 1.508) p.deadT = 1.508; return { ok: true, name, toppled: true };                                       // un grand arbre bascule, puis retourne au sol
    }
    cutBranch(t, s) {
      if (!this._alive(t) || t.kind !== 'T') return this._no('Le sécateur ne taille que les branches'); if (!s || !t.segs.includes(s)) return this._no('Cette branche est déjà tombée');
      if (!s.parent) return this._no('C\'est le tronc : l\'arbre n\'y survivrait pas'); if (t.dead) return this._no('Le bois est mort, il n\'y a rien à bouturer');
      if (s.r0 > 0.11) return this._no('Branche trop épaisse pour le sécateur');
      const segs = t.remove(s, 'taille'); let f = 0; for (const q of t.segs) if (q.pollen) f++; t._fruits = f; t.thicken(0); t.place(); this._lightDirty = true; this._feed(t.x, t.z, 1.5, 0.01 * Math.min(10, segs.length));
      return { ok: true, genome: s.genome, name: GG.speciesName(s.genome), count: segs.length, segs, kind: 'T' };
    }
    graft(t, s, genome) {
      if (!genome) return this._no('Aucun greffon en main'); if (!this._alive(t) || t.kind !== 'T') return this._no('On ne greffe que sur un arbre'); if (genome.kind !== 'T') return this._no('Une fleur ne se greffe pas sur du bois');
      if (t.dead) return this._no('Cet arbre est mort, la greffe ne prendrait pas'); s = s || t.segs[0]; if (!t.segs.includes(s)) return this._no('Cette branche est tombée');
      if (s.len < s.target * 0.6) return this._no('Ce rameau est encore trop tendre'); const k = t.graft(s, genome); if (!k) return this._no('Cet arbre porte déjà trop de branches');
      return { ok: true, seg: k };
    }
    collectPollen(p, s) {
      if (!this._alive(p)) return this._no('Il n\'y a plus rien ici'); let g = p.genome;
      if (p.kind === 'F') { if (p.dying) return this._no('Cette plante se meurt'); if (!p.blooming) return this._no(p.seedhead > 0.3 ? 'Cette fleur est déjà montée en graines' : 'Cette fleur n\'est pas ouverte'); }
      else { if (p.dead) return this._no('Cet arbre est mort'); if (!p.mature) return this._no('Cet arbre est trop jeune pour fleurir'); s = this._openSeg(p, s); if (!s) return this._no('Aucune fleur ouverte sur cette branche'); g = s.genome; }
      const ph = GG.express(g), dull = p.kind === 'T' && ph.petalSat < 0.05; return { ok: true, pollen: { genome: g, kind: p.kind, plantId: p.id, name: this._ref(p, s).name, color: (dull ? ph.colC : ph.colA).slice() } };
    }
    // la fleur visée sur une branche : le tronçon lui-même, sinon le rameau fleuri le plus proche qu'il porte
    _openSeg(t, s) { if (s && this.segOpen(t, s) > 0.2) return s; const l = s ? t.descendants(s) : t.segs; for (const q of l) if (this.segOpen(t, q) > 0.2) return q; return null; }
    pollinate(p, s, pollen, n) {
      if (!pollen || !pollen.genome) return this._no('Prélevez d\'abord du pollen sur une fleur ouverte'); if (!this._alive(p)) return this._no('Il n\'y a plus rien ici');
      if (pollen.genome.kind !== p.kind) return this._no(p.kind === 'T' ? 'Le pollen d\'une fleur des prés ne féconde pas un arbre' : 'Le pollen d\'un arbre ne féconde pas une fleur des prés', { compat: 0 });
      const c = this.collectPollen(p, s); if (!c.ok) return this._no(c.reason); if (p.kind === 'T') s = this._openSeg(p, s); else s = null;
      const r = this.rng, g = c.pollen.genome, self = pollen.plantId === p.id, compat = self ? p.ph.selfing : GG.compat(g, pollen.genome);
      if (r.next() >= Math.max(compat, 0.35)) return this._no(self ? 'La fleur a refusé son propre pollen' : compat < 0.35 ? 'Trop loin de parenté : la pollinisation n\'a pas pris' : 'La pollinisation n\'a pas pris cette fois', { compat });
      const alive = this._ids.get(pollen.plantId), dad = { id: pollen.plantId || 0, name: pollen.name || GG.speciesName(pollen.genome), genome: pollen.genome }, mum = this._ref(p, s), out = []; n = n || 3 + r.int(4);
      for (let i = 0; i < n; i++) out.push(GG.cross(g, pollen.genome, r, Math.max(p._boost || 1, s && s._boost || 1)));
      this._fertilize(p, s, dad); return { ok: true, compat, genomes: out, mother: mum, father: dad, gen: Math.max(p.gen, alive ? alive.gen : pollen.gen || 0) + 1, kind: p.kind };
    }
    harvest(p, s) {
      if (!this._alive(p)) return this._no('Il n\'y a plus rien ici'); const r = this.rng, out = []; let dad, g = p.genome, boost = p._boost || 1, n;
      if (p.kind === 'F') {
        if (p.bloomT < 0 || p.open < 0.3) return this._no('Pas de fleur, pas de graines'); if (!p.pollen.length) return this._no(p.wilt > 0.6 ? 'Cette fleur n\'a pas été fécondée' : 'Pas encore de graines'); if (p.seedhead < 0.55) return this._no('Les graines ne sont pas encore mûres');
        if (p._crop >= 0 && p._shed >= p._crop) return this._no('Les graines sont déjà parties'); n = clamp(2 + Math.round(4 * p.ph.e[53]), 2, 6); const k = r.int(p.pollen.length); dad = p._dads[k] || this._ref(p); for (let i = 0; i < n; i++) out.push(GG.cross(g, p.pollen[k], r, boost));
        p._crop = p._shed = 0; p._crop = 0; p.pollen.length = 0; p._dads.length = 0;
      } else {
        const ripe = q => q.pollen && q.fruit >= 0.85, l = s ? p.descendants(s) : p.segs; let q = s && ripe(s) ? s : l.find(ripe);
        if (!q) return this._no(l.some(a => a.pollen) ? 'Les fruits ne sont pas encore mûrs' : 'Aucun fruit sur cette branche');
        s = q; g = s.genome; dad = s._dad || this._ref(p); n = clamp(s.ph.seedCount, 2, 5); for (let i = 0; i < n; i++) out.push(GG.cross(g, s.pollen, r, Math.max(boost, s._boost || 1))); s.pollen = null; s._dad = null; s.fruit = 0; p._fruits = Math.max(0, p._fruits - 1); p.geo++;
      }
      const a = this._ids.get(dad.id); return { ok: true, genomes: out, mother: this._ref(p, s), father: dad, gen: Math.max(p.gen, a ? a.gen : 0) + 1, kind: p.kind, seg: s || null };
    }
    cutFlower(h) {
      if (!this._alive(h) || h.kind !== 'F') return this._no('Il n\'y a pas de fleur ici'); if (h.dying) return this._no('Cette plante se meurt'); if (h.bloomT < 0 && h.bud < 0.3) return this._no('Il n\'y a pas de fleur à couper');
      const open = h.open > 0.3 && h.wilt < 0.5; h.bloomT = -1; h.open = h.bud = h.wilt = h.seedhead = 0; h.pollen.length = 0; h._dads.length = 0; h.bloomedYear = this.year; h.life += 20;                        // sans graines à nourrir, la plante dure un peu plus
      return { ok: true, genome: h.genome, name: this._ref(h).name, open };
    }
    irradiate(p, s) {
      if (!this._alive(p)) return this._no('Il n\'y a plus rien ici'); if (p.dead || p.dying) return this._no('Il n\'y a plus de vie à bousculer ici'); if (this.time - (p._rayT === undefined ? -99 : p._rayT) < 6) return this._no('Laissez-lui le temps de se remettre');
      p._rayT = this.time; if (p.kind === 'F') { p._boost = 8; p.health = Math.max(0.2, p.health - 0.12); return { ok: true, sprout: null, mutated: false }; }
      p.mutBoost = 9; const r = this.rng; s = s || null; let k = null, mutated = false; if (s) for (const q of p.descendants(s)) q._boost = 8;
      // un bourgeon part aussitôt du rameau visé : la prochaine copie, visible sans attendre
      if (s && p.segs.includes(s) && s.parent && s.kids.length < 4 && s.len >= s.target * 0.6) { const g = GG.somaticCopy(s.genome, r, 14); mutated = g !== s.genome; k = p.graft(s, g); if (k) { k.grafted = false; k.pot = 3; k._boost = 8; if (mutated) GG.emit('mutation', p, k); } }
      return { ok: true, sprout: k, mutated, loci: mutated ? k && k.genome.origin.loci.slice() : [] };
    }

    /* =====================================================================
       Mémoire : généalogie et statistiques
       ===================================================================== */
    // ancêtres connus, des parents vers les plus lointains : [{id, name, kind, depth, side 'mère'|'père', of, alive, gen, born, died, genome|null}]
    lineage(plant, max) {
      max = max || 40; const out = [], seen = new Set([plant.id]), q = [], refs = new Map();
      const push = (id, side, of, depth, ref) => { if (ref) refs.set(id, ref); if (id && !seen.has(id)) { seen.add(id); q.push([id, side, of, depth]); } };
      const b0 = this.book.get(plant.id), m = plant.mother, f = plant.father; push(m ? m.id : b0 ? b0.m : 0, 'mère', plant.id, 1, m); push(f ? f.id : b0 ? b0.f : 0, 'père', plant.id, 1, f);
      while (q.length && out.length < max) {
        const [id, side, of, depth] = q.shift(), b = this.book.get(id), p = this._ids.get(id), ref = refs.get(id); if (!b && !ref) continue;
        out.push({ id, name: ref ? ref.name : b.name, kind: plant.kind, depth, side, of, alive: !!p && !p.dead && !p.dying, gen: b ? b.gen : null, born: b ? b.t : null, died: b && b.end ? b.end : null, genome: ref && ref.genome || (p ? p.genome : null) });
        if (b) { const lm = p && p.mother, lf = p && p.father; push(b.m, 'mère', id, depth + 1, lm); push(b.f, 'père', id, depth + 1, lf); }
      }
      return out;
    }
    // on oublie les ancêtres au-delà de la quatrième génération avant les vivants
    * _sweepBook() {
      const keep = new Set(), from = this.time; let front = [], n = 0; const see = id => { if (id && !keep.has(id) && this.book.has(id)) { keep.add(id); front.push(id); } };
      this._plants(p => see(p.id)); yield; for (const s of this.seeds) { if (s.mother) see(s.mother.id); if (s.father) see(s.father.id); } yield;
      for (let d = 0; d < 4 && front.length && keep.size < MAX_BOOK; d++) { const f = front; front = []; for (const id of f) { const b = this.book.get(id); see(b.m); see(b.f); if (++n % 1200 === 0) yield; } }
      yield; for (const b of this.book.values()) { if (!keep.has(b.id) && b.t < from) this.book.delete(b.id); if (++n % 1500 === 0) yield; }
    }
    * _sample() {
      const S = this.stats, H = this.herbs, bins = new Array(13).fill(0), g = World.STAT_GENES, sum = new Float64Array(g.length), names = new Set(); let n = 0, open = 0, hx = 0, hy = 0, sat = 0;
      for (let k = 0; k < H.length; k++) {
        if (k % 500 === 499) yield; const h = H[k]; if (!h || h.dying) continue; const p = h.ph; n++; if (h.blooming) open++; names.add(GG.speciesName(h.genome)); const w = p.petalSat, a = p.petalHue / 360 * TAU; hx += Math.cos(a) * w; hy += Math.sin(a) * w; sat += w; bins[w < 0.045 ? 12 : Math.min(11, p.petalHue / 30 | 0)]++;
        for (let i = 0; i < g.length; i++) sum[i] += p.e[GG.LOCUS[g[i]]];
      }
      let trees = 0; for (const t of this.trees) if (!t.dead) { trees++; names.add(GG.speciesName(t.genome)); }
      let sp = 0, simp = 0; for (const l of this.lines) { if (l.n >= (l.kind === 'T' ? 1 : 4)) sp++; if (l.kind === 'F') simp += (l.n / Math.max(1, H.length)) ** 2; }
      const r3 = v => Math.round(v * 1000) / 1000; n = n || 1;
      S.t.push(r3(this.time / YEAR)); S.herbs.push(H.length); S.trees.push(trees); S.seeds.push(this.seeds.length); S.blooming.push(open); S.species.push(sp); S.names.push(names.size); S.diversity.push(r3(1 - simp)); S.hue.push(r3(GG.fract(Math.atan2(hy, hx) / TAU + 1))); S.sat.push(r3(sat / n / 0.27)); S.hues.push(bins.map(b => Math.round(b / n * 100)));
      g.forEach((k, i) => S.genes[k].push(r3(sum[i] / n)));
      if (S.t.length > MAX_STATS) { const half = a => { for (let i = 0; i < a.length >> 1; i++) a[i] = a[i * 2]; a.length = a.length >> 1; }; for (const k in S) if (k !== 'genes') half(S[k]); for (const k in S.genes) half(S.genes[k]); this._statEvery *= 2; }
    }
  }
  World.STAT_GENES = ['size', 'petalCount', 'petalLayers', 'flowerSize', 'nectar', 'bloomDate', 'shadeTol', 'waterOpt', 'longevity', 'selfing', 'glow', 'mutability'];
  GG.World = World;
})(globalThis.GG);

/* =====================================================================
   Sauvegarde compacte
   Les génomes sont dédupliqués. Un enfant dont les deux parents sont connus s'écrit comme une méiose : quel brin à chaque gène,
   plus ses mutations ; un tronçon mutant, comme la différence avec le précédent ; les autres, allèle par allèle, par rang d'apparition récente.
   ===================================================================== */
(function (GG) {
  const { CFG, clamp, clamp01, lerp, smooth, TAU, V } = GG, W = GG.World, YEAR = CFG.YEAR, HALF = CFG.HALF;

  class Bits {
    constructor(a) { this.a = a || new Uint8Array(1 << 17); this.i = 0; this.v = 0; this.b = 0; }
    w(v, n) { if (n > 16) { this.w(v & 65535, 16); this.w(v >>> 16, n - 16); return; } this.v |= v << this.b; this.b += n; while (this.b >= 8) { if (this.i >= this.a.length) { const t = new Uint8Array(this.a.length * 2); t.set(this.a); this.a = t; } this.a[this.i++] = this.v & 255; this.v >>>= 8; this.b -= 8; } }
    r(n) { if (n > 16) { const l = this.r(16); return (l | this.r(n - 16) << 16) >>> 0; } while (this.b < n) { this.v |= this.a[this.i++] << this.b; this.b += 8; } const x = this.v & (1 << n) - 1; this.v >>>= n; this.b -= n; return x; }
    // entier positif de taille libre (Exp-Golomb d'ordre k)
    wu(v, k) { v += 1 << k; const n = 31 - Math.clz32(v), q = n - k; if (q + 1 + n <= 16) this.w((1 << q) - 1 | (v - (1 << n)) << q + 1, q + 1 + n); else { this.w((1 << q) - 1, q + 1); this.w(v - (1 << n), n); } }
    ru(k) { let n = k; while (this.r(1)) n++; return this.r(n) + (1 << n) - (1 << k); }
    ws(v, k) { this.wu(v < 0 ? -2 * v - 1 : 2 * v, k); }
    rs(k) { const v = this.ru(k); return v & 1 ? -(v + 1) / 2 : v / 2; }
    wq(x, a, b, n) { this.w(Math.round(clamp01((x - a) / (b - a)) * ((1 << n) - 1)), n); }
    rq(a, b, n) { return a + (b - a) * this.r(n) / ((1 << n) - 1); }
    // direction unitaire, projetée sur l'octaèdre
    wd(d, n) { const s = Math.abs(d[0]) + Math.abs(d[1]) + Math.abs(d[2]) || 1; let x = d[0] / s, z = d[2] / s; if (d[1] < 0) { const t = x; x = (1 - Math.abs(z)) * (t < 0 ? -1 : 1); z = (1 - Math.abs(t)) * (z < 0 ? -1 : 1); } this.wq(x, -1, 1, n); this.wq(z, -1, 1, n); }
    rd(n) { let x = this.rq(-1, 1, n), z = this.rq(-1, 1, n); const y = 1 - Math.abs(x) - Math.abs(z); if (y < 0) { const t = x; x = (1 - Math.abs(z)) * (t < 0 ? -1 : 1); z = (1 - Math.abs(t)) * (z < 0 ? -1 : 1); } return V.norm([x, y, z]); }
    text() { if (this.b) this.w(0, 8 - this.b); let s = ''; for (let i = 0; i < this.i; i += 24576) s += String.fromCharCode.apply(null, this.a.subarray(i, Math.min(this.i, i + 24576))); return btoa(s); }
    static from(t) { const s = atob(t), a = new Uint8Array(s.length + 4); for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i); return new Bits(a); }
  }

  /* ---------- génomes ---------- */
  // rang d'apparition récente des allèles, gène par gène
  class Recent {
    constructor() { this.l = new Uint16Array(64 * 160); this.n = new Uint8Array(64); }
    put(b, i, s) {
      const l = this.l, o = i * 160, n = this.n[i]; let prev = s;
      for (let j = o; j < o + n; j++) { const c = l[j]; l[j] = prev; if (c === s) { b.wu(j - o + 1, 3); return; } prev = c; }
      if (n < 160) { l[o + n] = prev; this.n[i]++; } b.wu(0, 3); b.w(s, 12);
    }
    get(b, i) {
      const l = this.l, o = i * 160, k = b.ru(3) - 1, s = k >= 0 ? l[o + k] : b.r(12), n = k >= 0 ? k : Math.min(159, this.n[i]); if (k < 0 && this.n[i] < 160) this.n[i]++;
      for (let j = o + n; j > o; j--) l[j] = l[j - 1]; l[o] = s; return s;
    }
  }
  const al = (d, i, a) => d[i * 4 + a * 2] << 4 | d[i * 4 + a * 2 + 1];
  const setAl = (d, i, a, s) => { d[i * 4 + a * 2] = s >> 4; d[i * 4 + a * 2 + 1] = s & 15; };

  class GenomeBook {
    constructor(parents) { this.b = new Bits(); this.ix = new Map(); this.rec = new Recent(); this.par = parents; this.n = 0; this.maxId = 0; }
    add(g) {
      let k = this.ix.get(g); if (k !== undefined) return k; const b = this.b, d = g.dna, o = g.origin;
      if (o && o.parent.dna) {                            // tronçon mutant
        const p = this.add(o.parent), ch = GG.changedLoci(o.parent, g); b.w(1, 2); b.wu(this.n - 1 - p, 4); b.wu(o.loci.length, 1); for (const l of o.loci) b.w(l, 6);
        b.wu(ch.length, 1); for (const l of ch) { b.w(l, 6); b.w(al(d, l, 0), 12); b.w(al(d, l, 1), 12); } b.wu(Math.max(0, g.steps - o.parent.steps), 1);
      } else {
        const q = this.par.get(g); let ok = false;
        if (q && q[0] && q[1] && q[0] !== g && q[1] !== g) {   // enfant de deux parents connus
          const m = this.add(q[0]), f = this.add(q[1]), A = this._meiosis(d, 0, q[0].dna), B = A && this._meiosis(d, 1, q[1].dna);
          if (B) { ok = true; b.w(2, 2); b.wu(this.n - 1 - m, 6); b.wu(this.n - 1 - f, 6); this._half(A); this._half(B); }
        }
        if (!ok) { b.w(0, 1); b.w(0, 1); b.w(g.kind === 'T' ? 1 : 0, 1); b.wu(g.steps, 0); for (let i = 0; i < 64; i++) { this.rec.put(b, i, al(d, i, 0)); this.rec.put(b, i, al(d, i, 1)); } }
      }
      k = this.n++; this.ix.set(g, k); if (g.id > this.maxId) this.maxId = g.id; return k;
    }
    // retrouve les brins suivis par un gamète ; null si le parent n'explique pas l'enfant
    _meiosis(d, side, p) {
      const cross = new Uint8Array(64), mut = [];
      for (let c = 0; c < 8; c++) {
        let st = 0; for (let j = 0; j < 8; j++) { const s = al(d, c * 8 + j, side), a = al(p, c * 8 + j, 0), z = al(p, c * 8 + j, 1); if (a !== z && (s === a || s === z)) { st = s === z ? 1 : 0; break; } }
        for (let j = 0; j < 8; j++) {
          const i = c * 8 + j, s = al(d, i, side), here = al(p, i, st); if (j === 0) cross[i] = st;
          if (s !== here) { if (s === al(p, i, st ^ 1)) { st ^= 1; cross[i] ^= 1; } else mut.push(i, s); }
        }
        if (mut.length > 40) return null;
      }
      return [cross, mut];
    }
    _half([cross, mut]) {
      const b = this.b; let last = -1;                    // le brin de départ de chaque chromosome, puis les enjambements, puis les mutations
      for (let c = 0; c < 8; c++) b.w(cross[c * 8], 1);
      let n = 0; for (let i = 0; i < 64; i++) if (i & 7 && cross[i]) n++; b.wu(n, 2); for (let i = 0; i < 64; i++) if (i & 7 && cross[i]) { b.wu(i - last - 1, 2); last = i; }
      b.wu(mut.length / 2, 1); for (let i = 0; i < mut.length; i += 2) { b.w(mut[i], 6); b.w(mut[i + 1], 12); }
    }
  }
  function readGenomes(text, n) {
    const b = Bits.from(text), rec = new Recent(), out = [];
    const half = (d, side, p) => {
      const start = b.r(8), cross = new Uint8Array(64); let last = -1; for (let n = b.ru(2); n > 0; n--) { last += b.ru(2) + 1; cross[last] = 1; }
      let st = 0; for (let i = 0; i < 64; i++) { if (!(i & 7)) st = start >> (i >> 3) & 1; else if (cross[i]) st ^= 1; setAl(d, i, side, al(p, i, st)); }
      for (let n = b.ru(1); n > 0; n--) { const i = b.r(6); setAl(d, i, side, b.r(12)); }
    };
    for (let k = 0; k < n; k++) {
      const t = b.r(2); let g;
      if (t === 1) {
        const p = out[k - 1 - b.ru(4)], loci = []; for (let n = b.ru(1); n > 0; n--) loci.push(b.r(6));
        const d = new Uint8Array(p.dna); for (let n = b.ru(1); n > 0; n--) { const l = b.r(6); setAl(d, l, 0, b.r(12)); setAl(d, l, 1, b.r(12)); } g = new GG.Genome(d, p.kind); g.origin = { parent: p, loci }; g.steps = p.steps + b.ru(1);
      } else if (t === 2) { const m = out[k - 1 - b.ru(6)], f = out[k - 1 - b.ru(6)], d = new Uint8Array(256); half(d, 0, m.dna); half(d, 1, f.dna); g = new GG.Genome(d, m.kind); }
      else { const kind = b.r(1) ? 'T' : 'F', steps = b.ru(0), d = new Uint8Array(256); for (let i = 0; i < 64; i++) { setAl(d, i, 0, rec.get(b, i)); setAl(d, i, 1, rec.get(b, i)); } g = new GG.Genome(d, kind); g.steps = steps; }
      out.push(g);
    }
    return out;
  }

  /* ---------- écriture ---------- */
  const CAUSES = ['âge', 'conditions', 'fin de cycle', 'hiver', 'ombre', 'déraciné'], TYPES = ['abeille', 'bourdon', 'papillon', 'syrphe'];
  const r3 = v => Math.round(v * 1000) / 1000, perp0 = [0.36, 0.48, 0.8];
  // Encoder des milliers de génomes prend quelques images : on s'y met peu avant la sauvegarde automatique attendue, par petites tranches.
  // Un génome ne change jamais ; serialize() n'a plus qu'à ajouter les derniers nés.
  const parentsOf = (w, m) => { const f = p => { if (p.mother && p.father && p.mother.genome && p.father.genome) m.set(p.genome, [p.mother.genome, p.father.genome]); }; w.herbs.forEach(f); w.trees.forEach(f); w.seeds.forEach(f); return m; };
  W.prototype._foresee = function* () {
    const G = new GenomeBook(parentsOf(this, new Map())), key = p => p._line ? p._line.id : 0; yield; const all = this.herbs.concat(this.seeds).sort((a, b) => key(a) - key(b)); let n = 0; yield;
    for (const t of this.trees.slice()) { for (const s of t.segs) G.add(s.genome); yield; }
    for (const p of all) { G.add(p.genome); if (p.mother && p.mother.genome) G.add(p.mother.genome); if (p.father && p.father.genome) G.add(p.father.genome); if (++n % 160 === 0) yield; }
    this._ahead = { G, time: this.time }; this._fore = false;
  };
  // à appeler avant une sauvegarde automatique : lance la préparation, puis répond vrai quand elle est prête
  W.prototype.foresee = function () { if (this._ahead && this.time - this._ahead.time < 100) return true; if (!this._fore) { this._fore = true; this._job(this._foresee()); } return false; };
  W.prototype.serialize = function () {
    const T = this.time, ahead = this._ahead && T - this._ahead.time < 130 ? this._ahead.G : null; this._ahead = null;
    const lines = this.lines.filter(l => l.n > 0), lx = new Map(lines.map((l, i) => [l, i + 1])), herbs = this.herbs.slice().sort((a, b) => lx.get(a._line) - lx.get(b._line) || a.id - b.id), seeds = this.seeds.slice().sort((a, b) => (lx.get(a._line) || 0) - (lx.get(b._line) || 0));
    const G = ahead || new GenomeBook(null); G.par = parentsOf(this, new Map()); const names = [], nx = new Map(), name = s => { let i = nx.get(s); if (i === undefined) { nx.set(s, i = names.length); names.push(s); } return i; };
    const R = new Bits(), rx = new Map(); let rn = 0;
    const ref = o => { if (!o) return 0; let i = rx.get(o); if (i) return i; const g = o.genome ? G.add(o.genome) + 1 : 0; R.wu(o.id || 0, 12); R.wu(g, 11); const own = o.genome && GG.speciesName(o.genome) === o.name; R.w(own ? 1 : 0, 1); if (!own) R.wu(name(o.name), 6); rx.set(o, i = ++rn); return i; };
    const kin = (b, p) => { b.wu(ref(p.mother), 10); b.wu(ref(p.father), 10); b.wu(p.gen || 0, 4); }, opt = (b, v, f) => { b.w(v ? 1 : 0, 1); if (v) f(v); }, day = v => Math.max(0, Math.round(v * 16));
    // arbres
    const A = new Bits(); let sid = 0;
    for (const t of this.trees) {
      A.wu(t.id, 12); A.wu(G.add(t.genome), 10); A.wq(t.x, -HALF, HALF, 17); A.wq(t.z, -HALF, HALF, 17); A.w(t.rng.s >>> 0, 32); A.wu(day(t.age), 13); A.ws(Math.round((T - t.birth) * 16), 13); kin(A, t); A.wu(lx.get(t._line) || 0, 3); A.wq(t.health, 0, 1, 8); A.wu(t.renewed + 1, 3); A.wu(day(T - t._t), 3);
      opt(A, t.label, v => A.wu(name(v), 6)); opt(A, t.mutBoost > 1, () => A.wq(t.mutBoost, 0, 16, 8)); opt(A, t.dead, () => { A.wq(t.deadT, 0, 4, 16); A.w(Math.max(0, CAUSES.indexOf(t.deathCause)), 3); });
      const at = new Map(); A.wu(t.segs.length, 7); let prev = t.genome;
      t.segs.forEach((s, i) => {
        at.set(s, i); const p = s.parent, pg = p ? p.genome : prev; if (p) A.wu(i - at.get(p) - 1, 3); A.ws(s.id - sid - 1, 1); sid = s.id;
        const same = s.genome === pg; A.w(same ? 1 : 0, 1); if (!same) A.wu(G.add(s.genome), 10);
        const follow = p && Math.abs(s.t0[0] - p.t1[0]) + Math.abs(s.t0[1] - p.t1[1]) + Math.abs(s.t0[2] - p.t1[2]) < 1e-3; A.w(follow ? 1 : 0, 1); if (!follow) A.wd(s.t0, 12); A.wd(s.t1, 12);
        const u = V.perp(s.t1, perp0), w = V.cross(s.t1, u); A.wq(Math.atan2(V.dot(s.u, w), V.dot(s.u, u)), -Math.PI, Math.PI, 9); A.wq(((s.az % TAU) + TAU) % TAU, 0, TAU, 9);
        A.wq(s.target, 0, 8, 13); const full = s.len >= s.target; A.w(full ? 1 : 0, 1); if (!full) A.wq(s.len / s.target, 0, 1, 11); A.wq(Math.sqrt(s.r0 / 0.7), 0, 1, 12);
        A.wu(Math.round(s.age), 9); A.wq(s.light, 0, 1, 6); A.wu(s.pot, 1); A.wu(s.order, 0); opt(A, s.starve > 0, () => A.wq(s.starve, 0, 64, 8)); opt(A, s.grafted, () => 0); opt(A, s._boost > 1, () => 0); opt(A, s.pollen, () => { A.wu(ref(s._dad), 10); A.wq(s.fruit, 0, 1, 6); });
      });
    }
    // fleurs
    const H = new Bits(); let last = 0, ln = -1;
    for (const h of herbs) {
      const l = lx.get(h._line) || 0; H.w(l === ln ? 1 : 0, 1); if (l !== ln) { H.wu(l, 4); ln = l; last = 0; } H.wu(h.id - last, 7); last = h.id; H.wu(G.add(h.genome), 11); H.wq(h.x, -HALF, HALF, 14); H.wq(h.z, -HALF, HALF, 14); H.wu(day(T - h.birth), 12); H.wu(day(T - h._t), 1); kin(H, h);
      H.wq(h.g, 0, 1, 9); H.wq(h.health, 0, 1, 6); H.w(h.bloomedYear === this.year ? 1 : 0, 1); opt(H, h.label, v => H.wu(name(v), 6)); opt(H, h._boost > 1, () => 0);
      const base = new GG.RNG(h.seed); base.next(); base.next(); base.next(); const extra = Math.round(h.life - Math.max(0.55, h.ph.longevity * base.range(0.8, 1.2)) * YEAR); opt(H, extra > 0, () => H.wu(extra, 4));
      opt(H, h.dying, () => { H.wq(h.wither, 0, 1, 7); H.w(Math.max(0, CAUSES.indexOf(h.deathCause)), 3); }); opt(H, h.bloomT < 0 && h.bud > 0, () => H.wq(h.bud, 0, 1, 5));
      opt(H, h.bloomT >= 0, () => { H.wu(day(h.bloomT), 7); H.w(h.seedhead > 0.02 ? 1 : 0, 1); H.wu(h.pollen.length, 1); for (let i = 0; i < h.pollen.length; i++) H.wu(ref(h._dads[i] || this._ref(h)), 10); H.wu(h._crop + 1, 0); H.wu(h._shed, 0); });
    }
    // graines
    const S = new Bits();
    for (const s of seeds) { S.wu(G.add(s.genome), 11); S.wq(s.x, -HALF, HALF, 13); S.wq(s.z, -HALF, HALF, 13); S.wu(Math.round(s.age), 6); S.wu(Math.round(Math.max(0, s.dorm - s.age)), 4); kin(S, s); S.wu(lx.get(s._line) || 0, 4); S.wq(s.odds, 0.5, 1.5, 5); opt(S, s.mine, () => 0); opt(S, s._name, v => S.wu(name(v), 6)); }
    // généalogie
    const K = new Bits(), book = [...this.book.values()].sort((a, b) => a.id - b.id); last = 0;
    for (const b of book) { K.wu(b.id - last - 1, 1); last = b.id; K.wu(name(b.name), 7); K.w(b.kind === 'T' ? 1 : 0, 1); K.wu(b.m ? Math.max(0, b.id - b.m) : 0, 11); K.wu(b.f ? Math.max(0, b.id - b.f) : 0, 11); K.wu(b.gen || 0, 4); K.ws(Math.round(T - b.t), 10); opt(K, b.end, v => K.wu(Math.max(0, Math.round(T - v)), 8)); }
    const M = new Bits(); for (const f of [this.soil.moisture, this.soil.fertility]) for (let i = 0; i < f.length; i++) M.wq(f[i], 0, 1, 8);
    const L = lines.map(l => { const b = new Bits(); for (let i = 0; i < 64; i++) b.wq(l.e[i], 0, 1, 8); return [l.id, l.kind, l.name, b.text()]; }), we = {}, ep = {}; for (const k in this.weather) we[k] = typeof this.weather[k] === 'number' ? r3(this.weather[k]) : this.weather[k]; for (const k in this._ep) ep[k] = typeof this._ep[k] === 'number' ? r3(this._ep[k]) : this._ep[k];
    return { v: 1, seed: this.seed, rng: this.rng.s, time: T, speed: this.speedIndex, weather: we, ep, gust: r3(this._gustT), groves: this.groves.map(g => [r3(g.x), r3(g.z), r3(g.r)]), bugs: this.insects.map(b => [TYPES.indexOf(b.type), r3(b.hue), b.visits]),
      ids: [GG.newPlantId() + 1, sid + this.trees.length + 2, G.maxId + 1, this._nextSeed, this._nextLine], n: [G.n, rn, this.trees.length, herbs.length, seeds.length, book.length], names, lines: L, g: G.b.text(), r: R.text(), t: A.text(), h: H.text(), s: S.text(), k: K.text(), soil: M.text(), stats: this.stats, every: [this._statEvery, this._statK], queue: this._queue };
  };

  /* ---------- lecture ---------- */
  W.deserialize = function (o) {
    if (!o || o.v !== 1) throw new Error('sauvegarde inconnue');
    GG.reserveGenomeIds(o.ids[2]); GG.reserveIds(o.ids[0], o.ids[1]);
    const w = new W({ seed: o.seed, empty: true }), T = o.time, G = readGenomes(o.g, o.n[0]); w._quiet = true; w._tick(T); w._jobs.length = 0; w.rng.s = o.rng >>> 0; w._winter = w.season === 3 ? w.year : -1;
    w.speedIndex = o.speed; w.speed = CFG.SPEEDS[o.speed]; Object.assign(w.weather, o.weather); Object.assign(w._ep, o.ep); w._gustT = o.gust || 0; w.groves = o.groves.map(g => ({ x: g[0], z: g[1], r: g[2] })); w._queue = o.queue || []; w._nextSeed = o.ids[3]; w._nextLine = o.ids[4];
    w.lines = o.lines.map(l => { const b = Bits.from(l[3]), e = new Float32Array(64); for (let i = 0; i < 64; i++) e[i] = b.rq(0, 1, 8); return { id: l[0], kind: l[1], name: l[2], n: 0, e }; });
    const M = Bits.from(o.soil); for (const f of [w.soil.moisture, w.soil.fertility]) for (let i = 0; i < f.length; i++) f[i] = M.rq(0, 1, 8);
    const R = Bits.from(o.r), refs = [null]; for (let i = 0; i < o.n[1]; i++) { const id = R.ru(12), g = R.ru(11), genome = g ? G[g - 1] : null; refs.push({ id, name: R.r(1) ? GG.speciesName(genome) : o.names[R.ru(6)], genome }); }
    const kin = b => ({ mother: refs[b.ru(10)], father: refs[b.ru(10)], gen: b.ru(4) }), line = (p, i) => { p._line = w.lines[i - 1] || w._lineFor(p.genome); if (!w.lines.includes(p._line)) w.lines.push(p._line); p._line.n++; };
    const A = Bits.from(o.t); let sid = 0;
    for (let k = 0; k < o.n[2]; k++) {
      const id = A.ru(12), genome = G[A.ru(10)], x = A.rq(-HALF, HALF, 17), z = A.rq(-HALF, HALF, 17), rs = A.r(32), age = A.ru(13) / 16, birth = T - A.rs(13) / 16, t = new GG.Tree(Object.assign({ id, genome, x, z, birth }, kin(A))); t.rng.s = rs; t.age = age; line(t, A.ru(3)); t.health = A.rq(0, 1, 8); t.renewed = A.ru(3) - 1; t._t = T - A.ru(3) / 16; t._fruits = 0;
      if (A.r(1)) t.label = o.names[A.ru(6)]; if (A.r(1)) t.mutBoost = A.rq(0, 16, 8); let deadT = 0; if (A.r(1)) { t.dead = true; deadT = A.rq(0, 4, 16); t.deathCause = CAUSES[A.r(3)]; t.leaf = 0; t.fall = 1; }
      t.segs = []; const n = A.ru(7);
      for (let i = 0; i < n; i++) {
        const p = i ? t.segs[i - 1 - A.ru(3)] : null, id = sid += A.rs(1) + 1, g = A.r(1) ? (p ? p.genome : genome) : G[A.ru(10)], s = new GG.Segment(t, p, g); s.id = id; s.seed = GG.hashInt(id * 7919);
        s.t0 = A.r(1) ? p.t1.slice() : A.rd(12); s.t1 = A.rd(12); const u = V.perp(s.t1, perp0), v = V.cross(s.t1, u), a = A.rq(-Math.PI, Math.PI, 9), c = Math.cos(a), q = Math.sin(a); s.u = [u[0] * c + v[0] * q, u[1] * c + v[1] * q, u[2] * c + v[2] * q]; s.az = A.rq(0, TAU, 9);
        s.target = A.rq(0, 8, 13); s.len = A.r(1) ? s.target : s.target * A.rq(0, 1, 11); s.r0 = A.rq(0, 1, 12) ** 2 * 0.7; s.age = A.ru(9); s.light = A.rq(0, 1, 6); s.pot = A.ru(1); s.order = A.ru(0); if (A.r(1)) s.starve = A.rq(0, 64, 8); s.grafted = !!A.r(1); if (A.r(1)) s._boost = 8;
        if (A.r(1)) { s._dad = refs[A.ru(10)]; s.fruit = A.rq(0, 1, 6); s.pollen = s._dad ? s._dad.genome : null; if (s.pollen) t._fruits++; }
        if (p) p.kids.push(s); t.segs.push(s);
      }
      if (t.dead) { t.deadT = deadT; t.deadness = smooth(0, 0.35, deadT); if (deadT > 1.5) t.lean = 1.5 * clamp01((deadT - 1.5) / 0.035) ** 3; t.sink = smooth(1.9, 3.1, deadT); }
      t.thicken(0); t.place(); w.trees.push(t); w._ids.set(t.id, t); w._leafOf(t);
    }
    const H = Bits.from(o.h); let last = 0, ln = 0;
    for (let k = 0; k < o.n[3]; k++) {
      if (!H.r(1)) { ln = H.ru(4); last = 0; } const id = last += H.ru(7), genome = G[H.ru(11)], x = H.rq(-HALF, HALF, 14), z = H.rq(-HALF, HALF, 14), birth = T - H.ru(12) / 16, late = H.ru(1) / 16, h = new GG.Herb(Object.assign({ id, genome, x, z, birth }, kin(H))), p = h.ph;
      w._dress(h); line(h, ln); h._t = T - late; h.age = h._t - birth; h.g = H.rq(0, 1, 9); h.health = H.rq(0, 1, 6); if (H.r(1)) h.bloomedYear = w.year; if (H.r(1)) h.label = o.names[H.ru(6)]; if (H.r(1)) h._boost = 8; if (H.r(1)) h.life += H.ru(4);
      if (H.r(1)) { h.dying = true; h.wither = H.rq(0, 1, 7); h.deathCause = CAUSES[H.r(3)]; } if (H.r(1)) h.bud = H.rq(0, 1, 5);
      if (H.r(1)) {
        h.bloomT = H.ru(7) / 16; h.bud = 1; const seeded = H.r(1); for (let n = H.ru(1); n > 0; n--) { const d = refs[H.ru(10)]; if (d && d.genome) { h.pollen.push(d.genome); h._dads.push(d); } } h._crop = H.ru(0) - 1; h._shed = H.ru(0);
        const L = p.bloomLength * YEAR, b = h.bloomT; h.open = smooth(0, Math.min(6, L * 0.3), b); h.wilt = smooth(L * 0.85, L * 0.85 + 6, b); h.seedhead = seeded || h.pollen.length ? smooth(L * 0.9 + 2, L * 0.9 + 9, b) : 0;      // mêmes courbes que Herb.grow
      }
      h._i = w.herbs.length; w.herbs.push(h); w._cells[h._c].push(h); w._ids.set(h.id, h);
    }
    const S = Bits.from(o.s);
    for (let k = 0; k < o.n[4]; k++) { const genome = G[S.ru(11)], x = S.rq(-HALF, HALF, 13), z = S.rq(-HALF, HALF, 13), age = S.ru(6), rest = S.ru(4), q = kin(S), l = w.lines[S.ru(4) - 1] || null, odds = S.rq(0.5, 1.5, 5), mine = !!S.r(1), s = w._addSeed(Object.assign(q, { genome, x, z, kind: genome.kind, dorm: age + rest, line: l, odds, mine, name: S.r(1) ? o.names[S.ru(6)] : undefined })); s.age = age; }
    const K = Bits.from(o.k); last = 0;
    for (let k = 0; k < o.n[5]; k++) { const id = last += K.ru(1) + 1, name = o.names[K.ru(7)], kind = K.r(1) ? 'T' : 'F', m = K.ru(11), f = K.ru(11), gen = K.ru(4), t = T - K.rs(10); w.book.set(id, { id, name, kind, m: m ? id - m : 0, f: f ? id - f : 0, gen, t, end: K.r(1) ? T - K.ru(8) : 0 }); }
    w.stats = o.stats; [w._statEvery, w._statK] = o.every; w.insects.length = 0; w._bugsNew(); o.bugs.forEach((b, i) => { const q = w.insects[i]; if (q) { q.hue = b[1]; q.visits = b[2]; } }); w._tastes(); w.rng.s = o.rng >>> 0;
    w._relight(); w._quiet = false; return w;
  };
})(globalThis.GG);
