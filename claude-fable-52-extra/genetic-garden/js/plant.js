'use strict';
// Une plante = un arbre de tronçons. Chaque tronçon porte SA copie de l'ADN,
// héritée du tronçon précédent avec une chance de mutation somatique.
(function (GG) {
  const { rnd, rr, c01, lerp } = GG;
  const NEUTRAL = [158, 158, 150];

  class Plant {
    constructor(w, kind, dna, x, z, o) {
      o = o || {};
      this.w = w; this.id = ++w.nextId; this.kind = kind; this.dna = dna;
      this.x = x; this.z = z; this.y = w.heightAt(x, z);
      this.gen = o.gen || 1; this.mother = o.mother || 0; this.father = o.father || 0; this.origin = o.origin || 'graine';
      this.born = w.time; this.age = 0;
      this.ph = GG.pheno(dna, kind);
      this.life = this.ph.life * rr(.85, 1.15);
      this.jit = rr(-.015, .015);
      this.health = 1; this.light = 1; this.boost = 0; this.dying = 0; this.gone = false;
      this.segs = []; this.growing = []; this.tips = [];
      this.nMut = 0; this.flAcc = 0; this.chg = 1; this.vk = -1;
      this.h = .05; this.rad = .1;
      this.dirty = true; this.queued = false; this.mv = null; this.mi = null; this.batch = null;
      this.name = GG.nameOf(dna, kind);
      this.root = this.addSeg(null, 0, true);
    }

    addSeg(par, k, leader) {
      const T = this.kind === 1;
      let dna, ph, muts = null, gcol;
      if (!par) { dna = new Float32Array(this.dna); ph = this.ph; gcol = NEUTRAL; }
      else {
        const m = GG.somatic(par.dna, par.ph.mut); dna = m.dna; muts = m.muts;
        if (muts) { ph = GG.pheno(dna, this.kind); gcol = GG.hsl(rnd(), .95, .55); this.nMut++; this.w.onMutation(this, muts); }
        else { ph = par.ph; gcol = par.gcol; }
      }
      const s = {
        par, kids: [], depth: par ? par.depth + 1 : 0, dna, ph, muts, gcol, g: 0, sd: (rnd() * 4294967296) >>> 0,
        fs: 0, ft: 0, fy: -1, fq: 0, pol: null, polId: 0, r: ph.tipR, age0: this.age, dead: false
      };
      let dx, dy, dz;
      if (!par) {
        const a = rnd() * 6.283, t = T ? rr(0, .07) : rr(0, .22);
        dx = Math.cos(a) * t; dz = Math.sin(a) * t; dy = 1; s.rf = 1; s.az = rnd() * 6.283;
        s.x0 = this.x; s.y0 = this.y - .03; s.z0 = this.z;
      } else {
        const ex = par.ex, ey = par.ey, ez = par.ez;
        let ux, uy, uz;
        if (Math.abs(ey) < .9) { ux = -ez; uy = 0; uz = ex; } else { ux = 1; uy = 0; uz = 0; }
        const dd = ux * ex + uy * ey + uz * ez; ux -= ex * dd; uy -= ey * dd; uz -= ez * dd;
        const l = 1 / Math.hypot(ux, uy, uz); ux *= l; uy *= l; uz *= l;
        const vx = ey * uz - ez * uy, vy = ez * ux - ex * uz, vz = ex * uy - ey * ux;
        const az = par.az + k * ph.spiral + rr(-.3, .3);
        const tilt = leader ? ph.angle * rr(0, .28) : ph.angle * rr(.8, 1.2);
        const ct = Math.cos(tilt), st = Math.sin(tilt), ca = Math.cos(az), sa = Math.sin(az);
        dx = ex * ct + (ux * ca + vx * sa) * st; dy = ey * ct + (uy * ca + vy * sa) * st; dz = ez * ct + (uz * ca + vz * sa) * st;
        s.rf = par.rf * ph.reduc * (leader ? 1 : .88); s.az = par.az + ph.spiral * 1.7 + 1;
        s.x0 = par.x2; s.y0 = par.y2; s.z0 = par.z2;
      }
      let l = 1 / Math.hypot(dx, dy, dz); dx *= l; dy *= l; dz *= l;
      s.dx = dx; s.dy = dy; s.dz = dz;
      s.len = ph.len * s.rf * rr(.82, 1.18);
      // tangente de fin : courbure aléatoire + port (gravitropisme)
      const cu = ph.curve * (par ? 1 : .35);
      let ex = dx + rr(-1, 1) * cu, ez = dz + rr(-1, 1) * cu;
      let ey = dy + rr(-1, 1) * cu * .5 + (T ? (par ? ph.gravi * .9 : .35) : ph.gravi * .3 + .3);
      l = 1 / Math.hypot(ex, ey, ez); ex *= l; ey *= l; ez *= l;
      const end = () => { s.x2 = s.x0 + (dx + ex) * s.len * .5; s.y2 = s.y0 + (dy + ey) * s.len * .5; s.z2 = s.z0 + (dz + ez) * s.len * .5; };
      end();
      const minY = this.w.heightAt(s.x2, s.z2) + (T ? .35 : .04);
      if (par && s.y2 < minY) { ey += 1; l = 1 / Math.hypot(ex, ey, ez); ex *= l; ey *= l; ez *= l; end(); if (s.y2 < minY) { s.y2 = minY; } }
      s.ex = ex; s.ey = ey; s.ez = ez;
      // vecteur de référence perpendiculaire à la direction (repère des anneaux)
      let nx, ny, nz;
      if (Math.abs(dy) < .9) { nx = -dz; ny = 0; nz = dx; } else { nx = 1; ny = 0; nz = 0; }
      const d2 = nx * dx + ny * dy + nz * dz; nx -= dx * d2; ny -= dy * d2; nz -= dz * d2;
      l = 1 / Math.hypot(nx, ny, nz); s.nx = nx * l; s.ny = ny * l; s.nz = nz * l;
      s.dur = (T ? .3 : .075) * rr(.8, 1.2) / ph.vig;
      s.qx = s.x0; s.qy = s.y0; s.qz = s.z0;
      if (par) par.kids.push(s);
      this.segs.push(s); this.growing.push(s);
      return s;
    }

    branch(s) {
      const T = this.kind === 1, ph = s.ph, cap = T ? 420 : 14;
      if (s.depth < ph.maxDepth && this.segs.length < cap) {
        let n = Math.floor(ph.ramif) + (rnd() < ph.ramif % 1 ? 1 : 0);
        if (this.segs.length + n + 1 > cap) n = 0;
        if (T || n === 0 || rnd() < .75) this.addSeg(s, 0, true);
        for (let k = 1; k <= n; k++) this.addSeg(s, k, false);
      }
      if (!s.kids.length && this.tips.indexOf(s) < 0) this.tips.push(s);
    }

    grow(dt, f) {
      const T = this.kind === 1;
      let gf = T ? (f < .25 ? 1 : f < .5 ? .7 : f < .75 ? .15 : 0) : (f < .6 ? 1 : f < .75 ? lerp(1, .12, (f - .6) / .15) : 0);
      gf *= .25 + .75 * this.light;
      if (this.boost > 0) gf = Math.max(gf, .5) * 3;
      if (gf <= 0 || !this.growing.length) return;
      let mx = 0;
      for (let i = this.growing.length - 1; i >= 0; i--) {
        const s = this.growing[i], d = dt / s.dur * gf;
        s.g += d; if (d > mx) mx = d;
        if (s.g >= 1) { s.g = 1; this.growing[i] = this.growing[this.growing.length - 1]; this.growing.pop(); this.branch(s); this.chg = 1; }
      }
      this.chg += mx;
      if (this.chg > .03) { this.dirty = true; this.chg = 0; }
    }

    flowers(dt, f, year) {
      const T = this.kind === 1, w = this.w;
      const mature = this.health > .25 && (T ? (this.age > 2.2 && this.tips.length > 3) : (this.growing.length === 0 || this.age > .5));
      for (let i = 0; i < this.tips.length; i++) {
        const s = this.tips[i];
        if (s.kids.length || s.dead) { this.tips.splice(i--, 1); continue; }
        switch (s.fs) {
          case 0: {
            const b = s.ph.bloom + this.jit;
            if (mature && s.fy !== year && f >= b && f < b + (T ? .1 : .17) && rnd() < dt * 70) { s.fs = 1; s.ft = 0; s.fy = year; s.pol = null; }
            break;
          }
          case 1: s.ft += dt / .014; if (s.ft >= 1) { s.fs = 2; s.ft = 0; w.open.push(this, s); } break;
          case 2:
            s.ft += dt / (T ? .09 : .13);
            if ((s.pol && s.ft > .3) || s.ft >= 1) {
              if (!s.pol && rnd() < .3) { s.pol = new Float32Array(s.dna); s.polId = this.id; }   // autofécondation
              s.fs = 3; s.ft = 0;
            }
            break;
          case 3: s.ft += dt / .02; if (s.ft >= 1) { s.ft = 0; s.fs = s.pol ? 4 : 0; } break;
          case 4:
            s.ft = Math.min(1, s.ft + dt / (T ? .2 : .05));
            if (s.ft >= 1 && (!T || f >= .5 + (s.sd % 100) * .0012 || f < .02)) { w.release(this, s); s.fs = 0; s.ft = 0; s.pol = null; }
            break;
        }
        const q = s.fs * 8 + ((s.ft * (s.fs === 2 ? 1 : 6)) | 0);
        if (q !== s.fq) { s.fq = q; this.dirty = true; }
      }
    }

    update(dt, f, year) {
      this.age += dt;
      const T = this.kind === 1;
      if (this.dying > 0) {
        this.dying += dt / (T ? 1.2 : .09); this.chg += dt / (T ? 1.2 : .09);
        if (this.chg > .04) { this.chg = 0; this.dirty = true; }
        if (this.dying >= 1) this.gone = true;
        return;
      }
      if (this.boost > 0) { this.boost -= dt; this.health = Math.min(1, this.health + dt * 6); }
      const lack = .42 - this.light;
      this.health = c01(this.health + (lack > 0 ? -lack * (T ? 1.2 : 7) : (T ? .3 : 1.5)) * dt);
      if (this.health <= 0 || this.age > this.life) { this.kill(); return; }
      this.grow(dt, f);
      this.flAcc += dt;
      if (this.flAcc > .004) { this.flowers(this.flAcc, f, year); this.flAcc = 0; }
      // changements visuels saisonniers (feuillage, dessèchement, épaississement)
      const vk = T ? ((GG.leafF(f, this) * 14) | 0) + 32 * ((GG.autF(f, this) * 10) | 0) + 1024 * ((this.age * 3) | 0) : ((GG.dryF(f) * 8) | 0);
      if (vk !== this.vk) { this.vk = vk; this.dirty = true; }
    }

    // croissance accélérée hors écran (peuplement initial)
    pregrow(years, fEnd) {
      const dt = .012;
      for (let t = -years; t < 0; t += dt) { this.age += dt; this.grow(dt, (((fEnd + t) % 1) + 1) % 1); }
    }

    kill() { if (!this.dying) { this.dying = 1e-4; this.dirty = true; for (const s of this.segs) { s.fs = 0; } } }

    pollinate(s, donorDna, donorId) {
      if (s.fs !== 2 || s.pol) return false;
      s.pol = new Float32Array(donorDna); s.polId = donorId; return true;
    }

    // sécateur : supprime le tronçon et tout ce qu'il porte ; la coupe repartira
    cut(s) {
      if (s === this.root) { this.kill(); this.dying = .55; return; }
      const mark = x => { x.dead = true; for (const k of x.kids) mark(k); };
      mark(s);
      const p = s.par; p.kids.splice(p.kids.indexOf(s), 1);
      this.segs = this.segs.filter(x => !x.dead); this.growing = this.growing.filter(x => !x.dead); this.tips = this.tips.filter(x => !x.dead);
      if (!p.kids.length && this.growing.indexOf(p) < 0) { p.g = .9; this.growing.push(p); }
      this.dirty = true;
    }

    // mutagène : force des mutations dans l'ADN de ce tronçon
    irradiate(s) {
      const m = GG.somatic(s.dna, 1, 2);
      s.dna = m.dna; s.muts = (s.muts || []).concat(m.muts); s.ph = GG.pheno(s.dna, this.kind);
      s.gcol = GG.hsl(rnd(), .95, .55); this.nMut++; this.dirty = true;
      return m.muts;
    }
  }
  GG.Plant = Plant;

  // facteurs saisonniers (f = fraction de l'année : 0 printemps, .25 été, .5 automne, .75 hiver)
  GG.leafF = (f, p) => { const j = (p.id % 17) * .0025; return GG.smooth(.02 + j, .12 + j, f) * (1 - GG.smooth(.6 + j, .76 + j, f)); };
  GG.autF = (f, p) => { const j = (p.id % 17) * .0025; return GG.smooth(.5 + j, .66 + j, f); };
  GG.dryF = f => f > .5 ? GG.smooth(.68, .8, f) : 1 - GG.smooth(0, .05, f);
})(window.GG);
