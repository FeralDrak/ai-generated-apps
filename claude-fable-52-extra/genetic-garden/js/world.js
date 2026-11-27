'use strict';
// Le pré : relief, temps, écosystème (pollinisation, graines, lumière, papillons)
(function (GG) {
  const { rnd, rr, c01, smooth } = GG;
  const HALF = GG.HALF = 50;          // pré de 100 m x 100 m = 1 hectare
  const YEAR = GG.YEAR = 240;         // secondes réelles par année à vitesse x1
  const TN = GG.TN = 193, TEXT = GG.TEXT = 240, GC = 40, CS = 2.5;
  const MAXH = 1500, MAXT = 42;

  class World {
    constructor() {
      this.time = .06; this.nextId = 0; this.boot = true;
      this.plants = []; this.seeds = []; this.open = []; this.dirtyQ = []; this.removed = [];
      this.events = []; this.hist = []; this.histT = 0; this.acc = 0; this.bugs = [];
      this.nHerb = 0; this.nTree = 0; this.births = 0; this.deaths = 0; this.maxGen = 1; this.nMutTotal = 0;
      this.dens = new Uint8Array(GC * GC); this.shade = new Float32Array(GC * GC);
      const hm = this.hm = new Float32Array(TN * TN);
      for (let j = 0; j < TN; j++) for (let i = 0; i < TN; i++) {
        const x = -TEXT + i * 2 * TEXT / (TN - 1), z = -TEXT + j * 2 * TEXT / (TN - 1), d = Math.hypot(x, z);
        hm[j * TN + i] = (GG.fbm(x * .02 + 10, z * .02 + 3, 3) - .5) * 3.6 + (GG.noise2(x * .09, z * .09) - .5) * .3
          + smooth(64, 175, d) * (5 + 34 * GG.fbm(x * .007 + 50, z * .007 + 70, 4));
      }
      this.populate();
      this.boot = false;
    }
    heightAt(x, z) {
      const u = GG.clamp((x + TEXT) / (2 * TEXT) * (TN - 1), 0, TN - 1.001), v = GG.clamp((z + TEXT) / (2 * TEXT) * (TN - 1), 0, TN - 1.001);
      const i = u | 0, j = v | 0, fx = u - i, fy = v - j, h = this.hm, o = j * TN + i;
      return (h[o] * (1 - fx) + h[o + 1] * fx) * (1 - fy) + (h[o + TN] * (1 - fx) + h[o + TN + 1] * fx) * fy;
    }
    cell(x, z) { return GG.clamp(((z + HALF) / CS) | 0, 0, GC - 1) * GC + GG.clamp(((x + HALF) / CS) | 0, 0, GC - 1); }
    log(msg, cls) { if (this.boot) return; this.events.push({ t: performance.now(), msg, cls: cls || '' }); if (this.events.length > 40) this.events.shift(); }
    onMutation(p, muts) {
      this.nMutTotal++;
      const now = performance.now();
      if (!this.boot && p.kind === 1 && now - (this.mutLogT || 0) > 6000 && (this.mutLogT = now)) this.log(`Mutation somatique sur ${p.name} n°${p.id} : ${muts.map(i => GG.GENES[i].n.toLowerCase()).join(', ')}`, 'mut');
    }
    add(kind, dna, x, z, o) {
      const p = new GG.Plant(this, kind, dna, x, z, o);
      this.plants.push(p); this.births++; if (p.gen > this.maxGen) this.maxGen = p.gen;
      p.queued = true; this.dirtyQ.push(p);
      if (kind) this.nTree++; else { this.nHerb++; this.dens[this.cell(x, z)]++; }
      return p;
    }
    populate() {
      const f = this.time % 1, L = HALF - 4;
      for (let i = 0, tries = 0; i < 17 && tries < 600; tries++) {
        const x = rr(-L, L), z = rr(-L, L);
        if (Math.hypot(x, z - 40) < 9 || this.plants.some(p => Math.hypot(p.x - x, p.z - z) < 11)) continue;
        const p = this.add(1, GG.founder(1, i), x, z, { origin: 'fondateur' });
        p.pregrow(Math.min(p.life * rr(.12, .7), 16), f); i++;
      }
      for (let k = 0; k < 48; k++) {
        const cx = rr(-L, L), cz = rr(-L, L), n = 9 + (rnd() * 11 | 0), sp = rr(2.5, 7);
        for (let i = 0; i < n; i++) {
          const x = GG.clamp(cx + GG.gauss() * sp, -L, L), z = GG.clamp(cz + GG.gauss() * sp, -L, L);
          const p = this.add(0, GG.founder(0, k), x, z, { origin: 'fondateur' });
          p.pregrow(Math.min(p.life * .6, rr(.1, .7)), f);
        }
      }
      this.ecology(.001, f);
      for (let i = 0; i < 45; i++) this.step(.003);      // quelques semaines simulées : le pré s'ouvre déjà en fleurs
    }

    step(dt) {
      if (dt <= 0) return;
      this.time += dt;
      const f = this.time % 1, year = Math.floor(this.time), P = this.plants;
      for (let i = P.length - 1; i >= 0; i--) {
        const p = P[i]; p.update(dt, f, year);
        if (p.dirty && !p.queued) { p.queued = true; this.dirtyQ.push(p); }
        if (p.gone) {
          P[i] = P[P.length - 1]; P.pop(); this.removed.push(p); this.deaths++;
          if (p.kind) { this.nTree--; this.log(`${p.name} n°${p.id} est mort à ${p.age.toFixed(1)} ans`, 'dead'); }
          else { this.nHerb--; const c = this.cell(p.x, p.z); if (this.dens[c]) this.dens[c]--; }
        }
      }
      this.acc += dt;
      if (this.acc > .006) { this.ecology(this.acc, f); this.acc = 0; }
    }

    ecology(dt, f) {
      const P = this.plants, sh = this.shade, trees = [];
      sh.fill(0);
      for (const p of P) if (p.kind && p.h > 2 && !p.dying) {
        trees.push(p);
        const cr = p.rad * .85, k = .72 * (.3 + .7 * GG.leafF(f, p)), i0 = Math.max(0, ((p.x - cr + HALF) / CS) | 0), i1 = Math.min(GC - 1, ((p.x + cr + HALF) / CS) | 0);
        const j0 = Math.max(0, ((p.z - cr + HALF) / CS) | 0), j1 = Math.min(GC - 1, ((p.z + cr + HALF) / CS) | 0);
        for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
          const dx = (i + .5) * CS - HALF - p.x, dz = (j + .5) * CS - HALF - p.z;
          if (dx * dx + dz * dz < cr * cr) sh[j * GC + i] = Math.min(1, sh[j * GC + i] + k);
        }
      }
      for (const p of P) {
        if (p.kind) {
          let l = 1;
          for (const q of trees) if (q !== p && q.h > p.h * 1.3 && Math.hypot(q.x - p.x, q.z - p.z) < q.rad * .7) l = Math.min(l, .3 + .45 * p.ph.shade);
          p.light = l;
        } else {
          const c = this.cell(p.x, p.z);
          p.light = c01(1 - sh[c] * (1 - .8 * p.ph.shade) - Math.max(0, this.dens[c] - 4) * .07);
        }
      }
      // pollinisation par le vent et les insectes invisibles
      const O = this.open; let w = 0;
      for (let i = 0; i < O.length; i += 2) if (O[i + 1].fs === 2 && !O[i].dying) { O[w++] = O[i]; O[w++] = O[i + 1]; }
      O.length = w;
      const n = w >> 1;
      for (let i = 0; i < n; i++) {
        const p = O[i * 2], s = O[i * 2 + 1];
        if (s.pol || rnd() > dt * 28) continue;
        for (let t = 0; t < 6; t++) {
          const j = (rnd() * n) | 0, q = O[j * 2], qs = O[j * 2 + 1];
          if (qs === s || q.kind !== p.kind || Math.hypot(q.x - p.x, q.z - p.z) > (p.kind ? 48 : 15)) continue;
          p.pollinate(s, qs.dna, q.id); break;
        }
      }
      // germination des graines
      const S = this.seeds;
      for (let i = S.length - 1; i >= 0; i--) {
        const sd = S[i]; sd.t -= dt; sd.age += dt;
        let drop = sd.age > 1.6;
        if (!drop && sd.t <= 0 && f < (sd.kind ? .3 : .42) && rnd() < dt * 14) drop = this.germinate(sd) || rnd() < .5;
        if (drop) { S[i] = S[S.length - 1]; S.pop(); }
      }
      // graines apportées par le vent : le pré ne s'éteint jamais et reçoit du sang neuf
      if (!this.boot) {
        if (this.nHerb < 60 || rnd() < dt * 2) this.seedIn(0);
        if (this.nTree < 5 || rnd() < dt * .35) this.seedIn(1);
      }
      this.histT += dt;
      if (this.histT > .05) { this.histT = 0; this.hist.push([this.time, this.nHerb, this.nTree, S.length]); if (this.hist.length > 400) this.hist.shift(); }
    }
    seedIn(kind) {
      this.seeds.push({ kind, dna: GG.founder(kind), x: rr(-HALF + 2, HALF - 2), z: rr(-HALF + 2, HALF - 2), t: 0, age: 0, gen: 1, mother: 0, father: 0, wind: true });
    }
    germinate(sd) {
      if (Math.abs(sd.x) > HALF - 1 || Math.abs(sd.z) > HALF - 1) return false;
      const c = this.cell(sd.x, sd.z);
      if (sd.kind) {
        if (this.nTree >= MAXT) return false;
        for (const p of this.plants) if (p.kind && Math.hypot(p.x - sd.x, p.z - sd.z) < 7 + p.root.r * 4) return false;
        if (rnd() > .07) return false;
      } else {
        const pr = (1 - this.dens[c] / 5) * (1 - this.nHerb / MAXH) * (1 - this.shade[c] * .6);
        if (rnd() > pr) return false;
      }
      const p = this.add(sd.kind, sd.dna, sd.x, sd.z, { gen: sd.gen, mother: sd.mother, father: sd.father, origin: sd.wind ? 'graine apportée par le vent' : 'graine' });
      if (sd.kind) this.log(`Un arbre germe : ${p.name} n°${p.id}`, 'born');
      return true;
    }
    // un fruit mûr libère ses graines : méiose du tronçon porteur x méiose du pollen reçu
    release(p, s) {
      const T = p.kind === 1, ph = s.ph;
      let n = T ? (rnd() < .22 ? 1 : 0) : Math.floor(ph.seeds) + (rnd() < ph.seeds % 1 ? 1 : 0);
      if (this.seeds.length > 3500) n = Math.min(n, 1);
      for (let i = 0; i < n; i++) {
        const a = rnd() * 6.283, d = ph.disp * (.12 + rnd() * rnd() * 1.7);
        this.seeds.push({ kind: p.kind, dna: GG.fuse(GG.gamete(s.dna), GG.gamete(s.pol)), x: s.qx + Math.cos(a) * d, z: s.qz + Math.sin(a) * d, t: rr(.02, .1), age: 0, gen: p.gen + 1, mother: p.id, father: s.polId });
      }
      if (n && GG.fx && !this.boot) GG.fx('seed', s.qx, s.qy, s.qz, T ? ph.fruitCol : [245, 240, 225], T ? 1 : 3);
    }

    // papillons : pollinisateurs visibles, en temps réel
    insects(dt, day) {
      const B = this.bugs, O = this.open, n = O.length >> 1, f = this.time % 1;
      const want = Math.round(Math.min(36, 3 + n / 3) * day * (f < .68 && n > 0 ? 1 : 0));
      if (B.length < want && rnd() < dt * 2) {
        const a = rnd() * 6.283;
        B.push({ x: Math.cos(a) * 60, y: this.heightAt(0, 0) + rr(3, 8), z: Math.sin(a) * 60, p: null, s: null, st: 0, tm: 0, pol: null, polId: 0, kind: 0, ph: rnd() * 9, c1: GG.hsl(rnd(), .85, .6), c2: GG.hsl(rnd(), .7, .25), pat: 1 + (rnd() * 4 | 0), hx: 1, hz: 0, flap: 0 });
      }
      for (let i = B.length - 1; i >= 0; i--) {
        const b = B[i]; b.ph += dt;
        const leave = i >= want;
        if (b.st === 1) {        // posé sur une fleur
          b.tm -= dt; b.flap = .25;
          if (b.s && !b.s.dead) { b.x = b.s.qx; b.y = b.s.qy + .025; b.z = b.s.qz; }
          if (b.tm <= 0 || !b.s || b.s.fs !== 2) { b.st = 0; b.p = null; }
          continue;
        }
        b.flap = 1;
        if (!leave && (!b.p || b.s.fs !== 2 || b.p.dying)) {
          b.p = null;
          for (let t = 0; t < 8 && n; t++) {
            const j = (rnd() * n) | 0, q = O[j * 2], qs = O[j * 2 + 1];
            if (qs.fs === 2 && Math.hypot(q.x - b.x, q.z - b.z) < (t < 6 ? 22 : 200)) { b.p = q; b.s = qs; break; }
          }
        }
        let tx, ty, tz;
        if (b.p) { tx = b.s.qx; ty = b.s.qy + .03; tz = b.s.qz; }
        else if (leave) { tx = b.x * 1.5 + b.hx; ty = b.y + 3; tz = b.z * 1.5 + b.hz; }
        else { tx = Math.sin(b.ph * .13 + i) * 40; tz = Math.cos(b.ph * .11 + i * 2) * 40; ty = this.heightAt(tx, tz) + 1.5; }
        let dx = tx - b.x, dy = ty - b.y, dz = tz - b.z; const d = Math.hypot(dx, dy, dz) || 1;
        if (b.p && d < .09) {
          b.st = 1; b.tm = rr(1.5, 3.5);
          if (b.pol && b.kind === b.p.kind && b.polId !== b.p.id && b.p.pollinate(b.s, b.pol, b.polId) && GG.fx) GG.fx('pollen', b.x, b.y, b.z, [255, 230, 120], 5);
          b.pol = new Float32Array(b.s.dna); b.polId = b.p.id; b.kind = b.p.kind;
          continue;
        }
        const sp = Math.min(2.6, d * 2 + .3), wob = Math.min(1, d);
        b.hx = dx / d; b.hz = dz / d;
        b.x += (dx / d * sp + Math.sin(b.ph * 5.1) * .8 * wob) * dt;
        b.y += (dy / d * sp + Math.sin(b.ph * 7.3) * 1.1 * wob) * dt;
        b.z += (dz / d * sp + Math.cos(b.ph * 4.3) * .8 * wob) * dt;
        const g = this.heightAt(b.x, b.z) + .08; if (b.y < g) b.y = g;
        if (leave && (Math.abs(b.x) > 75 || Math.abs(b.z) > 75 || b.y > 30)) { B[i] = B[B.length - 1]; B.pop(); }
      }
    }

    // visée : tronçon de plante ou sol le plus proche le long du rayon
    pick(ox, oy, oz, dx, dy, dz, maxD) {
      let best = null, bs = 1e9;
      for (const p of this.plants) {
        const R = Math.max(p.h * .5, p.rad) + .3, cx = p.x - ox, cy = p.y + p.h * .5 - oy, cz = p.z - oz;
        const tca = cx * dx + cy * dy + cz * dz;
        if (tca < -R || tca > maxD + R || cx * cx + cy * cy + cz * cz - tca * tca > R * R) continue;
        for (const s of p.segs) {
          const ux = s.qx - s.x0, uy = s.qy - s.y0, uz = s.qz - s.z0, wx = ox - s.x0, wy = oy - s.y0, wz = oz - s.z0;
          const b = dx * ux + dy * uy + dz * uz, c = ux * ux + uy * uy + uz * uz, d = dx * wx + dy * wy + dz * wz, e = ux * wx + uy * wy + uz * wz;
          const den = c - b * b;
          let tc = den > 1e-9 ? GG.c01((e - b * d) / den) : 0;
          let sc = tc * b - d; if (sc < 0) { sc = 0; tc = c > 1e-9 ? GG.c01(e / c) : 0; }
          if (sc > maxD) continue;
          const ex = wx + sc * dx - tc * ux, ey = wy + sc * dy - tc * uy, ez = wz + sc * dz - tc * uz, dist = Math.hypot(ex, ey, ez);
          const tol = s.r + (tc > .6 ? s.fr || 0 : 0) + .012 + sc * .012;
          if (dist < tol) { const score = sc + dist * 4; if (score < bs) { bs = score; best = { type: 'seg', p, s, t: sc, x: ox + dx * sc, y: oy + dy * sc, z: oz + dz * sc }; } }
        }
      }
      let tg = -1, prev = 0;
      for (let t = .25; t <= maxD; t += .4) {
        if (oy + dy * t < this.heightAt(ox + dx * t, oz + dz * t)) { let a = prev, b = t; for (let k = 0; k < 6; k++) { const m = (a + b) / 2; if (oy + dy * m < this.heightAt(ox + dx * m, oz + dz * m)) b = m; else a = m; } tg = b; break; }
        prev = t;
      }
      if (tg > 0 && (!best || best.t > tg + .15)) { const x = ox + dx * tg, z = oz + dz * tg; return { type: 'ground', t: tg, x, y: this.heightAt(x, z), z }; }
      return best;
    }
    // collision du promeneur avec les troncs
    collide(pos) {
      for (const p of this.plants) if (p.kind && p.h > 1.5) {
        const r = p.root.r * 1.5 + .28, dx = pos[0] - p.x, dz = pos[2] - p.z, d = Math.hypot(dx, dz);
        if (d < r && d > 1e-4) { pos[0] = p.x + dx / d * r; pos[2] = p.z + dz / d * r; }
      }
    }
  }
  GG.World = World;
})(window.GG);
