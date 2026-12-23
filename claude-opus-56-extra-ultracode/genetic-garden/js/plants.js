/* Genetic Garden — les corps des plantes : comment un ADN devient une forme qui grandit.
   Tree  : un arbre fait de tronçons (entre deux embranchements), chacun avec son propre ADN hérité du précédent.
   Herb  : une fleur, avec son plan (tiges, feuilles, têtes) déduit de son ADN, et ses états de croissance.
   LightGrid : l'ombre portée par les feuillages, pour la concurrence entre arbres et sous les couronnes.
   Pas de DOM ni de THREE ici. */
'use strict';
(function (GG) {
  const { CFG, clamp, clamp01, lerp, smooth, V, TAU, RNG } = GG;
  const YEAR = CFG.YEAR;

  /* =====================================================================
     Saisons
     ===================================================================== */
  // 0 = début du printemps. Vitesse de croissance végétale au fil de l'année.
  GG.growthFactor = y => smooth(0.0, 0.08, y) * (1 - smooth(0.52, 0.72, y)) * (0.75 + 0.25 * Math.cos((y - 0.22) * TAU));
  // état du feuillage d'un arbre : leaf (taille 0..1), autumn (virage 0..1), fall (fraction tombée 0..1)
  GG.leafPhase = function (y, evergreen, offset, out) {
    out = out || {}; const e = clamp01(evergreen), t = y - (offset || 0);
    const bud = t > 0.9 ? 0 : smooth(0.015, 0.13, t);
    out.leaf = Math.max(e, bud); out.autumn = (1 - e) * smooth(0.5, 0.64, t); out.fall = (1 - e) * smooth(0.57, 0.75, t);
    if (t > 0.9) { out.autumn = 1 - e; out.fall = 1 - e; }
    return out;
  };
  // fleurs d'un tronçon d'arbre : ouverture 0..1 selon son propre ADN (même formule en GLSL : ggBloom)
  GG.bloomCurve = (y, date, len) => smooth(date, date + len * 0.28, y) * (1 - smooth(date + len * 0.72, date + len, y));

  /* =====================================================================
     Grille d'ombre
     ===================================================================== */
  class LightGrid {
    constructor() {
      this.n = CFG.SIZE; this.ny = 22; this.y0 = -3;
      const s = this.n * this.n * this.ny;
      this.a = new Float32Array(s); this.b = new Float32Array(s);            // tampon lu / tampon en construction
      this.ca = new Float32Array(this.n * this.n); this.cb = new Float32Array(this.n * this.n); // couvert vu du sol
    }
    begin() { this.b.fill(0); this.cb.fill(0); }
    commit() { let t = this.a; this.a = this.b; this.b = t; t = this.ca; this.ca = this.cb; this.cb = t; }
    addTree(tree) {
      const n = this.n, ny = this.ny, H = CFG.HALF, b = this.b, cb = this.cb;
      if (tree.dead) return;
      for (const s of tree.segs) {
        if (s.leafy <= 0) continue;
        const p = s.p1, w = s.leafy * s.ph.leafDensity * clamp01(s.len / 0.35);
        const ix = Math.floor(p[0] + H), iy = Math.floor(p[1] - this.y0), iz = Math.floor(p[2] + H);
        for (let q = 1; q <= 5; q++) {
          const y = iy - q; if (y < 0) break; if (y >= ny) continue;
          const r = q >> 1, k = w * 0.15 * Math.pow(1.42, -q);
          for (let dx = -r; dx <= r; dx++) for (let dz = -r; dz <= r; dz++) {
            const x = ix + dx, z = iz + dz; if (x < 0 || z < 0 || x >= n || z >= n) continue;
            b[(y * n + z) * n + x] += k;
          }
        }
        for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
          const x = ix + dx, z = iz + dz; if (x < 0 || z < 0 || x >= n || z >= n) continue;
          cb[z * n + x] += w * 0.055 * (dx || dz ? 0.7 : 1.4);
        }
      }
    }
    // lumière reçue en un point, 0..1
    sample(x, y, z) {
      const n = this.n, ix = Math.floor(x + CFG.HALF), iy = Math.floor(y - this.y0), iz = Math.floor(z + CFG.HALF);
      if (ix < 0 || iz < 0 || ix >= n || iz >= n || iy < 0) return 1; if (iy >= this.ny) return 1;
      return Math.exp(-this.a[(iy * n + iz) * n + ix]);
    }
    // lumière au ras du sol, 0..1
    ground(x, z) {
      const n = this.n, ix = Math.floor(x + CFG.HALF), iz = Math.floor(z + CFG.HALF);
      if (ix < 0 || iz < 0 || ix >= n || iz >= n) return 1;
      return Math.exp(-0.85 * this.ca[iz * n + ix]);
    }
  }
  GG.LightGrid = LightGrid;

  /* =====================================================================
     Arbre
     ===================================================================== */
  let nextPlant = 1, nextSeg = 1;
  GG.reserveIds = (p, s) => { nextPlant = Math.max(nextPlant, p); nextSeg = Math.max(nextSeg, s); };
  GG.newPlantId = () => nextPlant++;

  class Segment {
    constructor(tree, parent, genome) {
      this.id = nextSeg++; this.tree = tree; this.parent = parent; this.kids = [];
      this.genome = genome; this.ph = GG.express(genome);
      this.order = parent ? parent.order : 0;      // 0 = axe principal, 1 = branche, 2 = rameau…
      this.depth = parent ? parent.depth + 1 : 0;  // nombre d'embranchements depuis le sol
      this.pot = 1;                                // générations encore possibles au-delà
      this.t0 = [0, 1, 0]; this.t1 = [0, 1, 0]; this.u = [1, 0, 0]; this.az = 0;
      this.p0 = [0, 0, 0]; this.p1 = [0, 0, 0];
      this.len = 0.01; this.target = 0.5;
      this.r0 = 0.0015; this.r1 = 0.001;           // rayons à la base et au bout
      this.age = 0; this.light = 1; this.starve = 0; this.tipDist = 0; this.leafy = 1;
      this.grafted = false;                        // tronçon greffé par le joueur
      this.pollen = null;                          // génome du père si ses fleurs ont été fécondées cette année
      this.fruit = 0;                              // 0..1, mûrissement des fruits
      this.seed = GG.hashInt(this.id * 7919);      // pour les tirages visuels stables (feuilles, fleurs)
    }
  }
  GG.Segment = Segment;

  class Tree {
    constructor(o) {
      this.kind = 'T'; this.id = o.id || nextPlant++; this.genome = o.genome; this.ph = GG.express(o.genome);
      this.x = o.x; this.z = o.z; this.y = GG.terrain.height(o.x, o.z) - 0.04;
      this.rng = new RNG(o.seed || GG.hashInt(this.id * 104729 + 13));
      this.age = 0; this.birth = o.birth || 0;     // en jours
      this.mother = o.mother || null; this.father = o.father || null; // {name, genomeId, id}
      this.gen = o.gen || 0;                       // génération
      this.life = this.ph.longevity * YEAR * this.rng.range(0.85, 1.15);
      this.health = 1; this.vigor = 1; this.phase = this.rng.range(-0.022, 0.022);
      this.leaf = 1; this.autumn = 0; this.fall = 0;   // saison (voir GG.leafPhase)
      this.dead = false; this.deadT = 0; this.deadness = 0; this.lean = 0; this.leanDir = this.rng.range(0, TAU); this.sink = 0; this.gone = false;
      this.topo = 0; this.geo = 0;                 // compteurs : structure changée / positions-rayons changés
      this.height = 0.02; this.crown = 0.1; this.cx = 0; this.cz = 0; // boîte : hauteur, rayon de couronne et son centre
      this.segs = []; this.renewed = -1;
      this._plan();
      const s = new Segment(this, null, this.genome);
      s.pot = this.P0; s.target = this.lengthAt(0);
      const a = this.rng.range(0, TAU), k = 0.05 + 0.13 * this.ph.sinuosity;
      s.t1 = V.norm([Math.cos(a) * k, 1, Math.sin(a) * k]); V.perp(s.t1, [Math.cos(a * 3), 0, Math.sin(a * 3)], s.u); s.az = this.rng.range(0, TAU);
      s.p0 = [this.x, this.y, this.z]; s.p1 = s.p0.slice();
      this.segs.push(s); this.place();
    }
    // combien de générations de tronçons, et quelle longueur à chacune, pour atteindre la taille adulte
    _plan() {
      const p = this.ph, want = 50 + 245 * Math.pow(p.e[0], 1.15) + 55 * p.leafDensity, lat = lerp(0.88, 0.5, p.apical), nb = p.branchCount - 1, N = [0, 1];
      let P = 1; while (P < 16) { const k = Math.max(1, Math.floor(P * lat)); N[P + 1] = 1 + N[P] + nb * N[Math.min(k, P)]; if (N[P + 1] > want) break; P++; }
      this.P0 = Math.max(5, P); this.latK = lat;
      this.w = []; let sum = 0;
      for (let d = 0; d < this.P0; d++) { const w = (d === 0 ? 1.0 + 1.7 * p.internode : 1) * Math.pow(lerp(0.84, 0.93, p.apical), d); this.w.push(w); sum += w; }
      this.unit = p.size / (sum * lerp(0.93, 1.02, p.apical));
    }
    lengthAt(d) { return this.unit * (d < this.w.length ? this.w[d] : this.w[this.w.length - 1]); }

    /* --- croissance : dt en jours ; env = {gf : saison 0..1, fit : eau+sol 0..1.3, light : LightGrid|null} --- */
    grow(dt, env) {
      this.age += dt;
      if (this.dead) return this.decay(dt);
      const old = smooth(0.8, 1.02, this.age / this.life);
      this.vigor = clamp(env.fit, 0.05, 1.3) * (1 - 0.85 * old) * (0.4 + 0.6 * this.health);
      const step = dt * env.gf * this.vigor, segs = this.segs; let topo = false;
      for (let i = 0, n = segs.length; i < n; i++) {
        const s = segs[i]; s.age += dt;
        if (s.len < s.target) {                                    // l'extrémité s'allonge
          const L = env.light ? env.light.sample(s.p1[0], s.p1[1] + 0.2, s.p1[2]) : 1; s.light += (L - s.light) * Math.min(1, dt * 0.2);
          s.len = Math.min(s.target, s.len + s.target * step / s.ph.growth * (0.35 + 0.65 * s.light) * (1.35 - 0.7 * s.len / s.target));
          if (s.len >= s.target && s.pot > 1) { this.branch(s, env); topo = true; }
        }
        if (s.kids.length === 0 && env.light && (i + (this.age | 0)) % 3 === 0) {     // un rameau à l'ombre finit par sécher
          const L = env.light.sample(s.p1[0], s.p1[1] + 0.2, s.p1[2]); s.light += (L - s.light) * 0.3;
          const need = lerp(0.42, 0.08, s.ph.shadeTol);
          s.starve = s.light < need ? s.starve + dt * 3 * env.gf : Math.max(0, s.starve - dt * 2);
        }
      }
      // branches mortes de l'ombre ou de vieillesse
      if (segs.length > 6) for (let i = segs.length - 1; i > 0; i--) {
        const s = segs[i]; if (s.kids.length || s.age < 40) continue;
        if (s.starve > 60 || (old > 0.1 && this.rng.chance(old * 0.0035 * dt))) { this.remove(s, s.starve > 60 ? 'shade' : 'age'); topo = true; break; }
      }
      // vie de l'arbre adulte : chaque printemps, quelques rameaux neufs, donc de nouvelles copies de l'ADN
      const yr = Math.floor(this.age / YEAR);
      if (env.gf > 0.6 && this.renewed !== yr && this.age > YEAR * 4 && old < 0.5) { this.renewed = yr; topo = this.renew(env) || topo; }
      if (this.age > this.life) this.die('âge');
      if (topo) this.topo++;
      this.thicken(dt); this.place();
    }

    // au bout d'un tronçon : embranchement. Chaque nouveau tronçon reçoit une copie de l'ADN, avec chance de mutation.
    branch(s, env) {
      const p = s.ph, r = this.rng, n = p.branchCount, base = s.t1;
      if (this.segs.length > CFG.MAX_SEGS - n) return;
      const ang = p.branchAngle * Math.PI / 180, sym = 1 - smooth(0.25, 0.7, p.apical), order = s.order;
      for (let i = 0; i < n; i++) {
        const leader = i === 0, g = GG.somaticCopy(s.genome, r, this.mutBoost || 1), c = new Segment(this, s, g);
        s.az += p.phyllotaxis * Math.PI / 180; const az = s.az + r.range(-0.25, 0.25) + (leader ? Math.PI : 0);
        const a = leader ? ang * (0.12 + 0.5 * sym) * r.range(0.6, 1.2) : ang * lerp(1.12, 0.78, sym) * r.range(0.8, 1.15);
        const w = V.cross(base, s.u), d = [0, 0, 0], ca = Math.cos(a), sa = Math.sin(a), cz = Math.cos(az), sz = Math.sin(az);
        for (let k = 0; k < 3; k++) d[k] = base[k] * ca + (s.u[k] * cz + w[k] * sz) * sa;
        c.order = leader ? order : order + 1;
        this.steer(d, c, env, s.p1); V.norm(d);
        // tangente de départ : la flèche prolonge le tronçon, la branche part déjà de côté
        c.t0 = leader ? base.slice() : V.norm([lerp(d[0], base[0], 0.25), lerp(d[1], base[1], 0.25), lerp(d[2], base[2], 0.25)]);
        const k = 0.42 * p.sinuosity + 0.05; c.t1 = V.norm([d[0] + r.gauss() * k * 0.6, d[1] + r.gauss() * k * 0.35, d[2] + r.gauss() * k * 0.6]);
        V.perp(c.t1, s.u, c.u); c.az = s.az;
        c.pot = leader ? s.pot - 1 : Math.max(1, Math.min(s.pot - 1, Math.floor((s.pot - 1) * this.latK) + (r.chance(0.25) ? 1 : 0)));
        c.target = this.lengthAt(Math.max(c.depth, this.P0 - c.pot)) * (leader ? 1 : lerp(1.62, 0.6, p.apical)) * r.range(0.78, 1.2) * lerp(0.75, 1.3, c.ph.internode) / lerp(0.75, 1.3, this.ph.internode) * (c.pot <= 4 && order + (leader ? 0 : 1) > 0 ? 1 + 0.9 * Math.max(0, -c.ph.tropism) : 1);
        c.p0 = s.p1.slice(); c.p1 = s.p1.slice(); c.light = s.light;
        if (!leader && env && env.light) {       // un bourgeon latéral étouffé ne démarre pas
          const L = env.light.sample(s.p1[0] + d[0] * c.target, s.p1[1] + d[1] * c.target, s.p1[2] + d[2] * c.target);
          if (L < lerp(0.4, 0.08, p.shadeTol) && r.chance(0.8)) continue;
        }
        s.kids.push(c); this.segs.push(c);
        if (g !== s.genome) GG.emit('mutation', this, c);
      }
    }
    // port de l'arbre : pesanteur, lumière, et garde au sol
    steer(d, c, env, p) {
      const tr = c.ph.tropism, o = Math.min(3, c.order);
      if (c.order === 0) d[1] += lerp(0.12, 0.75, this.ph.apical);
      else {
        // chaque branche tend vers sa propre inclinaison, et s'écarte du tronc
        const hang = tr < 0 ? -tr * smooth(1.5, 4.5, c.depth) : 0, jit = this.rng.gauss() * 0.3 * (1 - hang);
        const aim = (tr < 0 ? lerp(0.45, -1.3, hang) : 0.2 + 0.7 * tr) + jit;
        d[1] += (aim - d[1]) * (0.3 + 0.4 * hang); d[0] *= 1 - 0.45 * hang; d[2] *= 1 - 0.45 * hang;
        const rx = p[0] - this.x, rz = p[2] - this.z, rl = Math.hypot(rx, rz) || 1, out = 0.3 * (1 - 0.75 * Math.abs(tr)) / rl;
        d[0] += rx * out; d[2] += rz * out;
      }
      if (env && env.light) {
        const q = 1.6, L = env.light, gx = L.sample(p[0] + q, p[1], p[2]) - L.sample(p[0] - q, p[1], p[2]), gz = L.sample(p[0], p[1], p[2] + q) - L.sample(p[0], p[1], p[2] - q);
        d[0] += gx * 0.55; d[2] += gz * 0.55;
      }
      const h = p[1] - this.y; if (d[1] < 0 && h < 1.3) d[1] *= smooth(0.25, 1.3, h);
    }
    renew(env) {
      const r = this.rng, c = this.segs.filter(s => s.tipDist <= 2 && s.depth > 1 && s.kids.length < 3 && s.light > 0.45 && s.starve === 0 && Math.hypot(s.p1[0] - this.x, s.p1[2] - this.z) < this.ph.size * lerp(0.5, 0.24, this.ph.apical) && s.p1[1] - this.y < this.ph.size * 1.05);
      let n = Math.min(c.length, 2 + r.int(7)), did = false;
      while (n-- > 0 && this.segs.length < CFG.MAX_SEGS - 4) {
        const s = r.pick(c); if (s.kids.length > 2) continue;
        s.pot = Math.max(s.pot, 2); const g = GG.somaticCopy(s.genome, r, this.mutBoost || 1), k = new Segment(this, s, g);
        const a = s.ph.branchAngle * Math.PI / 180 * r.range(0.7, 1.1), az = r.range(0, TAU), w = V.cross(s.t1, s.u), d = [0, 0, 0];
        for (let i = 0; i < 3; i++) d[i] = s.t1[i] * Math.cos(a) + (s.u[i] * Math.cos(az) + w[i] * Math.sin(az)) * Math.sin(a);
        k.order = s.order + (s.kids.length ? 1 : 0); this.steer(d, k, env, s.p1); V.norm(d); k.t0 = d.slice(); k.t1 = V.norm([d[0] + r.gauss() * 0.15, d[1] + r.gauss() * 0.1, d[2] + r.gauss() * 0.15]);
        V.perp(k.t1, s.u, k.u); k.pot = r.chance(0.35) ? 2 : 1; k.target = this.lengthAt(this.P0 - 1) * r.range(0.7, 1.3);
        k.p0 = s.p1.slice(); k.p1 = s.p1.slice(); s.kids.push(k); this.segs.push(k); did = true;
        if (g !== s.genome) GG.emit('mutation', this, k);
      }
      return did;
    }
    // greffe : un nouveau rameau portant l'ADN du greffon
    graft(seg, genome) {
      if (this.dead || this.segs.length > CFG.MAX_SEGS + 20) return null;
      const r = this.rng, k = new Segment(this, seg, genome), t = 0.98, d = [0, 0, 0], a = 0.75, az = r.range(0, TAU), w = V.cross(seg.t1, seg.u);
      for (let i = 0; i < 3; i++) d[i] = seg.t1[i] * Math.cos(a) + (seg.u[i] * Math.cos(az) + w[i] * Math.sin(az)) * Math.sin(a);
      d[1] += 0.35; V.norm(d); k.order = seg.order + 1; k.t0 = d.slice(); k.t1 = V.norm([d[0], d[1] + 0.2, d[2]]); V.perp(k.t1, seg.u, k.u);
      k.pot = 4; k.grafted = true; k.target = Math.max(0.3, this.lengthAt(Math.min(this.P0 - 1, seg.depth + 1)) * 0.8); k.len = 0.12 * t;
      k.p0 = seg.p1.slice(); k.p1 = seg.p1.slice(); seg.kids.push(k); this.segs.push(k); this.topo++; this.thicken(0); this.place();
      return k;
    }
    // retire un tronçon et tout ce qu'il porte ; renvoie la liste retirée
    remove(seg, why) {
      const out = [], walk = s => { out.push(s); s.kids.forEach(walk); }; walk(seg);
      const set = new Set(out); this.segs = this.segs.filter(s => !set.has(s));
      if (seg.parent) { const k = seg.parent.kids, i = k.indexOf(seg); if (i >= 0) k.splice(i, 1); }
      this.topo++; GG.emit('branch:fall', this, out, why); return out;
    }
    descendants(seg) { const out = [], walk = s => { out.push(s); s.kids.forEach(walk); }; walk(seg); return out; }

    // rayons : loi des sections (Léonard de Vinci), des extrémités vers le tronc
    thicken(dt) {
      const segs = this.segs, E = 2.12, k = 0.0078, mature = 1 + 0.55 * smooth(0.1, 1, this.age / this.life), rate = dt > 0 ? 1 - Math.exp(-dt * 0.09) : 0;
      for (let i = segs.length - 1; i >= 0; i--) {
        const s = segs[i]; let a = Math.pow(k * s.ph.thickness * (0.55 + 0.45 * Math.min(1, s.age / 120)), E), td = 99, m = 0;
        for (const c of s.kids) { a += Math.pow(c._rt, E); td = Math.min(td, c.tipDist + 1); m = Math.max(m, c.r0); }
        s.tipDist = s.kids.length ? td : 0; s._rt = Math.pow(a, 1 / E);
        const want = s._rt * mature * lerp(0.95, 1.2, s.ph.taper * (s.depth === 0 ? 1 : 0.3)); if (want > s.r0) s.r0 += (want - s.r0) * rate;
        s.r1 = s.kids.length ? Math.min(s.r0, Math.max(m, s.r0 * 0.45)) : s.r0 * 0.4;
        s.leafy = s.r0 > 0.05 ? 0 : s.tipDist === 0 ? 1 : s.tipDist === 1 ? 0.75 : s.tipDist === 2 ? 0.35 : 0;
      }
    }
    // positions, du tronc vers les extrémités
    place() {
      let h = 0, minx = 1e9, maxx = -1e9, minz = 1e9, maxz = -1e9;
      for (const s of this.segs) {
        const p0 = s.parent ? s.parent.p1 : null;
        if (p0) { s.p0[0] = p0[0]; s.p0[1] = p0[1]; s.p0[2] = p0[2]; } else { s.p0[0] = this.x; s.p0[1] = this.y; s.p0[2] = this.z; }
        for (let i = 0; i < 3; i++) s.p1[i] = s.p0[i] + s.len * 0.5 * (s.t0[i] + s.t1[i]);
        const y = s.p1[1] - this.y; if (y > h) h = y;
        if (s.p1[0] < minx) minx = s.p1[0]; if (s.p1[0] > maxx) maxx = s.p1[0]; if (s.p1[2] < minz) minz = s.p1[2]; if (s.p1[2] > maxz) maxz = s.p1[2];
      }
      this.height = h; this.crown = Math.max(maxx - minx, maxz - minz) / 2 + 0.1; this.cx = (minx + maxx) / 2; this.cz = (minz + maxz) / 2; this.geo++;
    }
    get mature() { return this.age > YEAR * 2.6 && this.height > 1.2; }
    get trunkRadius() { return this.segs.length ? this.segs[0].r0 : 0; }

    /* --- mort : l'arbre reste debout, perd ses branches, bascule, puis retourne au sol --- */
    die(why) { if (this.dead) return; this.dead = true; this.deathCause = why; this.leaf = 0; this.fall = 1; GG.emit('plant:death', this, why); }
    decay(dt) {
      const a = this.deadT, b = this.deadT = a + dt / YEAR;
      this.deadness = smooth(0, 0.35, b);
      if (b > 0.3 && this.segs.length > 12 && this.lean < 0.05 && this.rng.chance(0.09 * dt)) {
        const t = this.segs.filter(s => !s.kids.length && s.parent); if (t.length) this.remove(this.rng.pick(t), 'mort');
      }
      if (b > 1.5) { const q = clamp01((b - 1.5) / 0.035); this.lean = 1.5 * q * q * q; if (a <= 1.5 + 0.035 && b > 1.5 + 0.035) GG.emit('tree:toppled', this); }
      this.sink = smooth(1.9, 3.1, b); if (b > 3.1) this.gone = true;
    }
  }
  GG.Tree = Tree;

  /* =====================================================================
     Fleur (plante herbacée)
     ===================================================================== */
  /* Plan adulte, en mètres, autour du pied (0,0,0). Tout grandit par GG.herbScale(g).
     stems  : {p0,p1,t0,t1,len,r0,r1}
     leaves : {p, dir, up, size, at}      at = croissance g à partir de laquelle la feuille sort
     heads  : {p, axis, size, at}         at = 0..1, ordre d'éclosion ; size multiplie flowerSize */
  GG.herbScale = g => 0.06 + 0.94 * Math.pow(clamp01(g), 0.85);

  function mkStem(plan, p0, d0, d1, len, r0, r1) {
    const s = { p0, t0: V.norm(d0.slice()), t1: V.norm(d1.slice()), len, r0, r1, p1: [0, 0, 0] };
    for (let i = 0; i < 3; i++) s.p1[i] = p0[i] + len * 0.5 * (s.t0[i] + s.t1[i]);
    plan.stems.push(s); return s;
  }
  const rotAbout = (d, u, w, a, az) => { const ca = Math.cos(a), sa = Math.sin(a), cz = Math.cos(az), sz = Math.sin(az); return [0, 1, 2].map(k => d[k] * ca + (u[k] * cz + w[k] * sz) * sa); };

  GG.buildHerbPlan = function (genome, seed) {
    const p = GG.express(genome), r = new RNG(seed), plan = { stems: [], leaves: [], heads: [], height: 0 }, H = p.size;
    const gold = p.phyllotaxis * Math.PI / 180, spread = p.branchAngle * Math.PI / 180, nStem = p.branchCount, rs = (0.0012 + 0.0042 * Math.sqrt(H)) * p.thickness;
    const linear = 1 - smooth(0.12, 0.3, p.leafWidth), leafLen = p.leafSize * (0.8 + 0.5 * H) * (1 + 1.5 * linear);
    let az = r.range(0, TAU);
    const head = (pos, axis, size, at) => {                         // l'inclinaison fait pencher la tête
      const a = V.norm(axis.slice()), tilt = p.headTilt * (0.7 + 0.5 * r.next()) * 2.5, out = Math.hypot(a[0], a[2]) > 0.15 ? Math.atan2(a[2], a[0]) : r.range(0, TAU);
      const t = Math.min(tilt, 2.6), ax = V.norm([Math.cos(out) * Math.sin(t) + a[0] * Math.cos(t), a[1] * Math.cos(t), Math.sin(out) * Math.sin(t) + a[2] * Math.cos(t)]);
      if (plan.heads.length < 34) plan.heads.push({ p: pos.slice(), axis: ax, size, at }); plan.height = Math.max(plan.height, pos[1]);
    };
    const nBase = Math.round((2 + 5 * p.leafDensity) * (1 + 0.35 * linear));       // rosette
    for (let i = 0; i < nBase; i++) {
      az += gold; const up = lerp(0.35, 2.4, linear) * r.range(0.7, 1.3), d = V.norm([Math.cos(az), up, Math.sin(az)]);
      plan.leaves.push({ p: [Math.cos(az) * 0.006, 0.004, Math.sin(az) * 0.006], dir: d, up: V.norm([-Math.cos(az) * d[1], Math.hypot(d[0], d[2]), -Math.sin(az) * d[1]]), size: leafLen * r.range(0.8, 1.2) * (linear > 0.5 ? 1.25 : 1), at: i / nBase * 0.35 });
    }
    for (let i = 0; i < nStem; i++) {
      const first = i === 0, a0 = r.range(0, TAU) + i * TAU / nStem, lean = (nStem > 1 ? spread * r.range(0.35, 0.8) : 0.05) + 0.04, h = H * (first ? 1 : r.range(0.68, 0.98));
      const k = p.sinuosity * 0.5, d0 = [Math.cos(a0) * Math.sin(lean), Math.cos(lean), Math.sin(a0) * Math.sin(lean)];
      const st = mkStem(plan, [Math.cos(a0) * 0.004 * nStem, 0, Math.sin(a0) * 0.004 * nStem], d0, [d0[0] * 0.6 + r.gauss() * k * 0.5, 1, d0[2] * 0.6 + r.gauss() * k * 0.5], h, rs, rs * lerp(0.75, 0.4, p.taper));
      const infl = p.inflorescence, nH = Math.max(1, Math.round(p.headCount / (infl ? Math.sqrt(nStem) : 1))), top = st.t1, u = V.perp(top, [1, 0, 0]), w = V.cross(top, u);
      // feuilles de la tige
      const nl = Math.round((1.5 + 6 * p.leafDensity * H) * (infl === 1 || infl === 4 ? 0.8 : 1) * (1 - 0.7 * linear * (p.leafSize > 0.12 ? 1 : 0)));
      const lim = infl === 1 || infl === 4 ? 0.52 : 0.82;
      for (let j = 0; j < nl; j++) {
        const t = lerp(0.14, lim, (j + 0.5) / nl), pos = GG.curvePoint(st, t); az += gold;
        const pair = p.phyllotaxis > 165 && j % 2 ? az + Math.PI : az, upv = r.range(0.25, 0.8), d = V.norm([Math.cos(pair), upv, Math.sin(pair)]);
        plan.leaves.push({ p: pos, dir: d, up: V.norm([-Math.cos(pair) * d[1], Math.hypot(d[0], d[2]), -Math.sin(pair) * d[1]]), size: leafLen * lerp(1, 0.45, t) * r.range(0.8, 1.15), at: 0.2 + 0.5 * t });
      }
      const tip = st.p1, fs = p.flowerSize, dly = first ? 0 : 0.25 * r.next();
      if (infl === 0) {                                             // solitaire : une fleur par tige, plus quelques rameaux
        head(tip, top, 1, dly);
        const extra = Math.min(3, Math.floor(p.headCount / 7));
        for (let j = 0; j < extra; j++) {
          const t = 0.45 + 0.35 * (j + r.next()) / extra, q = GG.curvePoint(st, t), a = az += gold, d = V.norm([Math.cos(a), 0.9, Math.sin(a)]), e = mkStem(plan, q, d, V.norm([d[0] * 0.35, 1, d[2] * 0.35]), h * (1 - t) * r.range(0.6, 0.95) + fs, rs * 0.55, rs * 0.35);
          head(e.p1, e.t1, r.range(0.7, 0.9), 0.35 + 0.5 * r.next());
        }
      } else if (infl === 1 || infl === 4) {                        // grappe / verticilles : de bas en haut
        const n = infl === 4 ? Math.max(4, nH) : nH, per = infl === 4 ? 4 : 1, sz = lerp(0.9, 0.5, clamp01(n / 26));
        for (let j = 0; j < n; j++) {
          const tier = Math.floor(j / per), f = tier / Math.max(1, Math.ceil(n / per) - 1 || 1), t = lerp(0.5, 0.99, f), q = GG.curvePoint(st, t);
          const a = per > 1 ? tier * 0.6 + (j % per) * TAU / per : (az += gold), pl = fs * 0.75 * (1 - 0.5 * f), d = V.norm([Math.cos(a), 0.45, Math.sin(a)]), pos = [q[0] + d[0] * pl, q[1] + d[1] * pl, q[2] + d[2] * pl];
          head(pos, d, sz * (1 - 0.5 * f), f * 0.75);
        }
      } else {                                                       // ombelle (rayons d'un seul point) / corymbe (étagé)
        const n = Math.max(3, nH), R = H * (infl === 2 ? 0.2 : 0.26) * (0.5 + 0.5 * Math.sqrt(n / 14)), sz = lerp(0.95, 0.42, clamp01(n / 27));
        for (let j = 0; j < n; j++) {
          const rr = Math.sqrt((j + 0.4) / n), a = j * 2.39996 + 0.2, from = infl === 2 ? tip : GG.curvePoint(st, 1 - 0.3 * rr);
          const to = [tip[0] + (u[0] * Math.cos(a) + w[0] * Math.sin(a)) * R * rr, tip[1] + R * (infl === 2 ? 0.75 - 0.35 * rr * rr : 0.3 - 0.05 * rr), tip[2] + (u[2] * Math.cos(a) + w[2] * Math.sin(a)) * R * rr];
          const dd = [to[0] - from[0], to[1] - from[1], to[2] - from[2]], L = Math.hypot(dd[0], dd[1], dd[2]), d = V.norm(dd);
          const e = mkStem(plan, from, d, V.norm([d[0] * 0.7, d[1] + 0.35, d[2] * 0.7]), L, rs * 0.42, rs * 0.25);
          head(e.p1, V.norm([d[0] * 0.55, 1, d[2] * 0.55]), sz, 0.6 * rr);
        }
      }
    }
    for (const s of plan.stems) plan.height = Math.max(plan.height, s.p1[1]);
    return plan;
  };

  class Herb {
    constructor(o) {
      this.kind = 'F'; this.id = o.id || nextPlant++; this.genome = o.genome; this.ph = GG.express(o.genome);
      this.x = o.x; this.z = o.z; this.y = GG.terrain.height(o.x, o.z); this.seed = o.seed || GG.hashInt(this.id * 15485863 + 5);
      const r = new RNG(this.seed); this.rot = r.range(0, TAU); this.scale = r.range(0.82, 1.16); this.swayPhase = r.range(0, TAU);
      this.age = 0; this.birth = o.birth || 0; this.mother = o.mother || null; this.father = o.father || null; this.gen = o.gen || 0;
      this.life = Math.max(0.55, this.ph.longevity * r.range(0.8, 1.2)) * YEAR; this.annual = this.ph.longevity < 1.45;
      this.g = 0.02;          // croissance végétative 0..1
      this.bud = 0;           // taille des boutons 0..1
      this.open = 0;          // éclosion 0..1
      this.wilt = 0;          // pétales fanés et tombés 0..1
      this.seedhead = 0;      // capitule de graines 0..1
      this.wither = 0;        // la plante entière brunit et s'affaisse 0..1
      this.health = 1; this.dying = false; this.gone = false; this.bloomT = -1; this.bloomedYear = -1;
      this.pollen = [];       // génomes des pères reçus pendant la floraison en cours
      this._plan = null;
    }
    get plan() { return this._plan || (this._plan = GG.buildHerbPlan(this.genome, this.seed)); }
    get height() { return this.plan.height * this.scale * GG.herbScale(this.g); }
    get blooming() { return this.open > 0.35 && this.wilt < 0.4 && !this.dying; }
    /* dt en jours ; env = {y : fraction d'année, year : année entière, gf, fit 0..1.3} */
    grow(dt, env) {
      this.age += dt; const p = this.ph, y = env.y, winter = y > 0.74;
      if (this.dying) { this.wither = Math.min(1, this.wither + dt / 9); if (this.wither >= 1) this.gone = true; return; }
      const f = env.fit;
      if (f < 0.35) this.health -= dt * (0.35 - f) * 0.09; else this.health = Math.min(1, this.health + dt * 0.02 * f);
      const cap = 0.55 + 0.45 * clamp01(f); if (this.g < cap) this.g = Math.min(cap, this.g + dt / p.growth * env.gf * clamp(f, 0.1, 1.25));
      // floraison : à sa date, ou dès la maturité pour une plante née tard dans la saison
      if (this.bloomT < 0) {
        const past = y - p.bloomDate, ready = this.g > 0.72 && this.bloomedYear !== env.year && y < 0.66;
        this.bud = ready ? clamp01(Math.max(smooth(-0.12, -0.005, past), this.g > 0.9 ? 0.4 : 0)) : Math.max(0, this.bud - dt / 6);
        if (ready && past > 0 && (past < p.bloomLength || this.annual || this.age < YEAR * 0.8)) { this.bloomT = 0; this.bud = 1; this.wilt = 0; this.seedhead = 0; this.pollen.length = 0; this.bloomedYear = env.year; GG.emit('herb:bloom', this); }
      } else {
        this.bloomT += dt; const L = p.bloomLength * YEAR;
        this.open = smooth(0, Math.min(6, L * 0.3), this.bloomT); this.wilt = smooth(L * 0.85, L * 0.85 + 6, this.bloomT);
        this.seedhead = this.pollen.length ? smooth(L * 0.9 + 2, L * 0.9 + 9, this.bloomT) : 0;
        if (this.bloomT > L + 22 || winter) { if (this.annual) this.die('fin de cycle'); this.open = 0; this.bud = 0; this.bloomT = -1; this.seedhead = 0; }
      }
      if (winter) {                                                  // hiver : les vivaces rentrent en rosette
        if (this.annual && this.g > 0.4) this.die('hiver'); else { this.g = Math.max(0.16, this.g - dt / 20); if (p.hardiness < 0.35) this.health -= dt * (0.35 - p.hardiness) * 0.05; }
      }
      if (this.age > this.life) this.die('âge'); else if (this.health <= 0) this.die('conditions');
    }
    die(why) { if (this.dying) return; this.dying = true; this.deathCause = why; GG.emit('plant:death', this, why); }
    // position monde de la tête i (hors vent) — même formule que le shader des fleurs
    headPos(i, out) {
      const h = this.plan.heads[i % this.plan.heads.length], k = GG.herbScale(this.g) * this.scale, c = Math.cos(this.rot), s = Math.sin(this.rot);
      out = out || [0, 0, 0]; out[0] = this.x + (h.p[0] * c - h.p[2] * s) * k; out[1] = this.y + h.p[1] * k; out[2] = this.z + (h.p[0] * s + h.p[2] * c) * k; return out;
    }
  }
  GG.Herb = Herb;
})(globalThis.GG);
