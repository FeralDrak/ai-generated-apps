/* Genetic Garden — le son, entièrement synthétisé : vent, feuillages, oiseaux, grillons, grenouilles, insectes, pluie, pas, outils.
   La musique est lue dans l'ADN des plantes voisines : A, C, G et T deviennent les degrés d'une gamme qui change avec la saison. */
'use strict';
(function (GG) {
  const { clamp01, lerp, smooth, TAU } = GG, rnd = Math.random, rr = (a, b) => a + (b - a) * rnd();
  // gammes par saison, en demi-tons : pentatonique majeure, lydien, dorien, pentatonique mineure
  const SCALES = [[0, 2, 4, 7, 9], [0, 2, 4, 6, 7, 9, 11], [0, 2, 3, 5, 7, 9, 10], [0, 3, 5, 7, 10]], ROOT = [62, 60, 57, 55];
  const midi = n => 440 * Math.pow(2, (n - 69) / 12);

  class Sound {
    constructor(game) {
      this.game = game; this.ctx = null; this.t = 0; this.next = { bird: 2, cricket: 0, frog: 3, owl: 20, phrase: 5, pad: 2, drop: 0 }; this.stepSide = 1; this.lastUse = 0;
      const wake = () => this.unlock(); for (const e of ['pointerdown', 'keydown']) addEventListener(e, wake, { passive: true });
      document.addEventListener('visibilitychange', () => { if (this.ctx && this.ctx.suspend) document.hidden ? this.ctx.suspend() : this.ctx.resume(); });
      GG.on('settings', () => this.levels()); this._events();
    }
    unlock() { if (this.ctx) { if (this.ctx.state === 'suspended' && !document.hidden) this.ctx.resume(); return; } const C = window.AudioContext || window.webkitAudioContext; if (!C) return; try { this.build(new C({ latencyHint: 'playback' })); } catch (e) { this.ctx = null; } }

    // construit le graphe dans un contexte donné (temps réel, ou hors ligne pour les mesures)
    build(ctx) {
      this.ctx = ctx; const g = v => { const n = ctx.createGain(); n.gain.value = v; return n; };
      this.master = g(0); const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -16; comp.ratio.value = 3; comp.attack.value = 0.01; comp.release.value = 0.3; this.master.connect(comp).connect(ctx.destination);
      this.amb = g(1); this.fx = g(1); this.mus = g(0.5); this.amb.connect(this.master); this.fx.connect(this.master); this.mus.connect(this.master);
      // réverbération de plein air : courte, douce, sans grave
      const len = Math.floor(ctx.sampleRate * 2.6), ir = ctx.createBuffer(2, len, ctx.sampleRate); for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); let l = 0; for (let i = 0; i < len; i++) { const k = i / len; l += ((rnd() * 2 - 1) - l) * lerp(0.75, 0.12, k); d[i] = l * Math.pow(1 - k, 3.2) * (i < 900 ? i / 900 : 1); } }
      const cv = ctx.createConvolver(); cv.buffer = ir; this.rev = g(1); const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 220; this.rev.connect(hp).connect(cv).connect(this.master);
      // bruits en boucle
      const mk = pink => { const n = ctx.sampleRate * 5 | 0, b = ctx.createBuffer(1, n, ctx.sampleRate), d = b.getChannelData(0); let b0 = 0, b1 = 0, b2 = 0; for (let i = 0; i < n; i++) { const w = rnd() * 2 - 1; if (pink) { b0 = 0.997 * b0 + w * 0.029; b1 = 0.985 * b1 + w * 0.032; b2 = 0.95 * b2 + w * 0.048; d[i] = (b0 + b1 + b2 + w * 0.02) * 1.6; } else d[i] = w * 0.5; } for (let i = 0; i < 2000; i++) { const k = i / 2000; d[i] = d[i] * k + d[n - 2000 + i] * (1 - k); } return b; };
      this.pink = mk(true); this.white = mk(false);
      const loop = (buf, type, f, q, pan) => { const s = ctx.createBufferSource(); s.buffer = buf; s.loop = true; s.loopEnd = buf.duration - 0.05; const fl = ctx.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q; const ga = g(0), p = ctx.createStereoPanner(); p.pan.value = pan || 0; s.connect(fl).connect(ga).connect(p).connect(this.amb); s.start(0, rnd() * 4); return { g: ga.gain, f: fl.frequency, pan: p.pan }; };
      this.wind = [loop(this.pink, 'bandpass', 260, 0.7, -0.45), loop(this.pink, 'bandpass', 420, 0.8, 0.45)];
      this.leaves = loop(this.white, 'bandpass', 3400, 0.6, 0.1); this.rain = loop(this.white, 'highpass', 2600, -3, 0); this.rainLow = loop(this.pink, 'bandpass', 700, 0.5, 0); this.lap = loop(this.pink, 'bandpass', 520, 1.6, 0);
      // bourdonnement de l'insecte le plus proche
      const o = ctx.createOscillator(), o2 = ctx.createOscillator(), f = ctx.createBiquadFilter(), bg = g(0), bp = ctx.createStereoPanner(); o.type = 'sawtooth'; o2.type = 'triangle'; o.frequency.value = 225; o2.frequency.value = 228; f.type = 'lowpass'; f.frequency.value = 900; f.Q.value = 2; o.connect(f); o2.connect(f); f.connect(bg).connect(bp).connect(this.amb); o.start(); o2.start(); this.buzz = { g: bg.gain, a: o.frequency, b: o2.frequency, f: f.frequency, pan: bp.pan };
      this.levels(1.5);
    }
    levels(fade) { if (!this.ctx) return; const s = this.game.settings, t = this.ctx.currentTime; this.master.gain.setTargetAtTime(Math.pow(s.volume === undefined ? 0.7 : s.volume, 1.6) * 1.4, t, fade || 0.1); this.mus.gain.setTargetAtTime((s.music === undefined ? 0.5 : s.music) * 0.9, t, 0.2); }

    /* --- briques --- */
    // note sinusoïdale à enveloppe ; f peut être une suite [[temps, fréquence]…]
    tone(o) {
      const c = this.ctx, t = c.currentTime + (o.at || 0), n = c.createOscillator(), g = c.createGain(), p = c.createStereoPanner(); n.type = o.type || 'sine';
      if (Array.isArray(o.f)) { n.frequency.setValueAtTime(o.f[0][1], t); for (const [q, f] of o.f.slice(1)) n.frequency.linearRampToValueAtTime(f, t + q); } else n.frequency.value = o.f;
      const a = o.a === undefined ? 0.01 : o.a; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(o.v, t + a); g.gain.setValueAtTime(o.v, t + a + (o.h || 0)); g.gain.exponentialRampToValueAtTime(0.0001, t + a + (o.h || 0) + o.d); p.pan.value = Math.max(-1, Math.min(1, o.pan || 0));
      n.connect(g).connect(p).connect(o.out || this.fx); if (o.rev) { const r = c.createGain(); r.gain.value = o.rev; p.connect(r).connect(this.rev); }
      if (o.vib) { const l = c.createOscillator(), lg = c.createGain(); l.frequency.value = o.vib[0]; lg.gain.value = o.vib[1]; l.connect(lg).connect(n.frequency); l.start(t); l.stop(t + a + (o.h || 0) + o.d + 0.05); }
      n.start(t); n.stop(t + a + (o.h || 0) + o.d + 0.05);
    }
    // souffle filtré
    puff(o) {
      const c = this.ctx, t = c.currentTime + (o.at || 0), s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(), p = c.createStereoPanner(); s.buffer = o.pink ? this.pink : this.white; f.type = o.type || 'bandpass'; f.Q.value = o.q === undefined ? 1 : o.q; f.frequency.setValueAtTime(o.f, t); if (o.f2) f.frequency.exponentialRampToValueAtTime(o.f2, t + o.d);
      const a = o.a || 0.005; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(o.v, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + o.d); p.pan.value = Math.max(-1, Math.min(1, o.pan || 0)); s.connect(f).connect(g).connect(p).connect(o.out || this.fx); if (o.rev) { const r = c.createGain(); r.gain.value = o.rev; p.connect(r).connect(this.rev); } s.start(t, rnd() * 4); s.stop(t + a + o.d + 0.05);
    }
    // lame de kalimba feutrée, pour la musique
    pluck(m, v, at, pan) {
      const f = midi(m), out = this.mus; this.tone({ f, v, a: 0.006, d: 2.4, at, pan, out, rev: 0.55 }); this.tone({ f: f * 2.002, v: v * 0.22, a: 0.004, d: 0.9, at, pan, out, rev: 0.3 }); this.tone({ f: f * 5.4, v: v * 0.045, a: 0.002, d: 0.12, at, pan, out });
    }
    // position d'un point par rapport à la caméra : {pan, dist}
    at3(x, y, z) { const e = this.game.gfx.camera.matrixWorld.elements, dx = x - e[12], dy = y - e[13], dz = z - e[14], d = Math.hypot(dx, dy, dz) || 1; return { d, pan: (dx * e[0] + dy * e[1] + dz * e[2]) / d * 0.85 }; }

    /* --- voix du pré --- */
    bird(kind, vol, pan) {
      const out = this.amb, rev = 0.5, v = vol; let t = 0;
      if (kind === 0) { const n = 2 + (rnd() * 4 | 0), b = rr(3200, 4300); for (let i = 0; i < n; i++) { this.tone({ f: [[0, b * rr(0.95, 1.05)], [0.05, b * 1.25], [0.11, b * 0.9]], v, a: 0.012, h: 0.05, d: 0.06, at: t, pan, out, rev }); t += rr(0.13, 0.2); } }               // mésange
      else if (kind === 1) { const b = rr(2100, 2700); for (let i = 0; i < 4 + rnd() * 5; i++) { const f = b * [1, 1.125, 1.25, 1.5, 0.89][rnd() * 5 | 0]; this.tone({ f: [[0, f], [0.08, f * rr(0.92, 1.12)], [0.16, f * rr(0.95, 1.05)]], v: v * 0.9, a: 0.02, h: 0.09, d: 0.09, at: t, pan, out, rev, vib: [28, 40] }); t += rr(0.18, 0.42); } }   // merle
      else if (kind === 2) { const b = rr(4600, 5600); for (let i = 0; i < 9 + rnd() * 9; i++) { this.tone({ f: [[0, b * (1 - i * 0.015)], [0.03, b * 0.82]], v: v * 0.55, a: 0.004, h: 0.012, d: 0.03, at: t, pan, out, rev }); t += 0.062; } }                         // pinson
      else if (kind === 3) { const f = rr(610, 660); this.tone({ f, v: v * 0.8, a: 0.03, h: 0.16, d: 0.14, pan, out, rev: 0.9 }); this.tone({ f: f * 0.8, v: v * 0.8, a: 0.03, h: 0.24, d: 0.2, at: 0.42, pan, out, rev: 0.9 }); }                                             // coucou
      else { const f = rr(430, 480); for (const [q, h] of [[0, 0.22], [0.45, 0.4], [1.1, 0.16]]) this.tone({ f: [[0, f], [0.1, f * 1.06], [h, f]], v: v * 0.7, a: 0.05, h, d: 0.2, at: q, pan, out, rev: 0.8 }); }                                                      // tourterelle
    }
    cricket(vol, pan, f) { for (let i = 0; i < 3; i++) this.tone({ f, v: vol, a: 0.006, h: 0.018, d: 0.02, at: i * 0.048, pan, out: this.amb }); }
    frog(vol, pan) { const f = rr(170, 230), n = 1 + (rnd() * 3 | 0); for (let i = 0; i < n; i++) this.tone({ type: 'sawtooth', f: [[0, f], [0.12, f * 1.35], [0.22, f * 1.1]], v: vol, a: 0.02, h: 0.12, d: 0.08, at: i * 0.34, pan, out: this.amb, rev: 0.3, vib: [42, 60] }); }

    // quelques notes lues dans l'ADN : chaque base est un degré, chaque gène un petit motif
    phrase(genome, kind, fast, from) {
      const w = this.game.world, s = SCALES[w.season || 0], root = ROOT[w.season || 0] + (kind === 'T' ? -12 : 0), start = from === undefined ? (rnd() * 58 | 0) : from, n = fast ? 6 : 5 + (rnd() * 6 | 0); let t = 0, deg = 2;
      for (let i = 0; i < n; i++) {
        const v = genome.dna[(start + (i >> 1)) * 4 % 256], base = i & 1 ? v >> 4 & 3 : v >> 6 & 3; deg += [-2, -1, 1, 3][base]; if (deg < 0) deg += 4; if (deg > s.length * 2) deg -= s.length;
        const m = root + 12 * Math.floor(deg / s.length) + s[deg % s.length]; this.pluck(m, fast ? 0.12 : rr(0.07, 0.12), t, rr(-0.4, 0.4)); t += fast ? 0.11 : [0.38, 0.38, 0.76, 1.14][v & 3];
      }
      return t;
    }
    pad() {
      const w = this.game.world, s = SCALES[w.season || 0], root = ROOT[w.season || 0] - 12, d = rnd() * s.length | 0, night = this.game.gfx.u.uNight.value, c = this.ctx, t = c.currentTime;
      for (const [k, i] of [[0, 0], [2, 1], [4, 2], [7, 3]]) { if (i === 3 && rnd() < 0.5) continue; const q = d + k, m = root + 12 * Math.floor(q / s.length) + s[q % s.length]; for (const det of [-3, 3]) { const o = c.createOscillator(), g = c.createGain(), f = c.createBiquadFilter(), p = c.createStereoPanner(); o.type = 'triangle'; o.frequency.value = midi(m); o.detune.value = det + rr(-1, 1); f.type = 'lowpass'; f.frequency.value = lerp(900, 480, night); p.pan.value = det / 8 + rr(-0.2, 0.2); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.022, t + 5 + i); g.gain.linearRampToValueAtTime(0, t + 15 + i); o.connect(f).connect(g).connect(p).connect(this.mus); p.connect(this.rev); o.start(t); o.stop(t + 17 + i); } }
    }

    /* --- effets --- */
    sfx(name) {
      if (!this.ctx) return; const T = o => this.tone(o), P = o => this.puff(o);
      switch (name) {
        case 'tool': P({ f: 1900, f2: 900, q: 1.2, v: 0.09, d: 0.07 }); T({ f: 720, v: 0.035, a: 0.002, d: 0.05 }); break;
        case 'pinceau': for (let i = 0; i < 3; i++) P({ f: 4200 + i * 700, q: 1.4, v: 0.045, a: 0.02, d: 0.09, at: i * 0.09 }); break;
        case 'pollinise': [0, 4, 7, 11].forEach((n, i) => T({ f: midi(74 + n), v: 0.055, a: 0.005, d: 0.9, at: i * 0.075, rev: 0.6 })); break;
        case 'semoir': for (let i = 0; i < 4; i++) P({ f: rr(1600, 3000), q: 3, v: 0.06, d: 0.035, at: i * 0.05 }); P({ pink: 1, f: 380, q: 0.8, v: 0.14, d: 0.12, at: 0.16 }); break;
        case 'secateur': P({ f: 3400, q: 2.5, v: 0.17, d: 0.035 }); P({ f: 1500, q: 2, v: 0.2, d: 0.06, at: 0.055 }); T({ f: [[0, 1900], [0.05, 1300]], type: 'triangle', v: 0.03, a: 0.001, d: 0.06, at: 0.055 }); break;
        case 'greffoir': P({ f: 900, f2: 2400, q: 1.6, v: 0.09, a: 0.04, d: 0.18 }); T({ f: midi(69), v: 0.05, d: 0.7, at: 0.2, rev: 0.5 }); T({ f: midi(76), v: 0.05, d: 0.9, at: 0.32, rev: 0.5 }); break;
        case 'arrosoir': for (let i = 0; i < 5; i++) { const f = rr(700, 1900); T({ f: [[0, f], [0.05, f * 1.7]], v: 0.018, a: 0.003, d: 0.05, at: rnd() * 0.22, pan: rr(-0.4, 0.4) }); } P({ f: 5200, q: 0.7, v: 0.05, a: 0.05, d: 0.2 }); break;
        case 'compost': P({ pink: 1, f: 420, f2: 260, q: 0.8, v: 0.2, a: 0.02, d: 0.2 }); break;
        case 'prisme': for (let i = 0; i < 6; i++) T({ f: midi(86 + [0, 2, 6, 7, 11, 14][i]), v: 0.026, a: 0.01, d: 0.7, at: i * 0.05, pan: rr(-0.6, 0.6), rev: 0.8 }); break;
        case 'beche': P({ pink: 1, f: 300, q: 0.7, v: 0.36, d: 0.13 }); P({ f: 1500, q: 0.9, v: 0.1, d: 0.17, at: 0.09 }); break;
        case 'recolte': [0, 5, 9].forEach((n, i) => T({ f: midi(72 + n), v: 0.05, d: 0.5, at: i * 0.06, rev: 0.4 })); break;
        case 'non': T({ f: [[0, 300], [0.12, 235]], type: 'triangle', v: 0.05, a: 0.01, d: 0.13 }); break;
        case 'decouverte': [0, 7, 12, 16, 19].forEach((n, i) => T({ f: midi(67 + n), v: 0.05, a: 0.008, d: 1.6, at: i * 0.11, rev: 0.8 })); break;
        case 'page': P({ f: 1600, f2: 3600, q: 0.7, v: 0.07, a: 0.05, d: 0.14 }); break;
        case 'photo': P({ f: 2600, q: 1.6, v: 0.2, d: 0.03 }); P({ f: 1700, q: 1.6, v: 0.16, d: 0.05, at: 0.09 }); break;
        case 'chute': P({ pink: 1, f: 130, q: 0.6, v: 0.9, a: 0.02, d: 0.9, rev: 0.4 }); P({ f: 900, f2: 300, q: 0.6, v: 0.25, a: 0.06, d: 0.8 }); break;
        case 'craque': for (let i = 0; i < 5; i++) P({ f: rr(700, 1700), q: 4, v: rr(0.05, 0.16), d: 0.03, at: i * i * 0.035 }); break;
      }
    }
    _events() {
      const near = (x, y, z, max) => { const a = this.at3(x, y, z); return a.d < max ? a : null; };
      GG.on('tool', () => this.sfx('tool')); GG.on('panel', () => this.sfx('page')); GG.on('toast', (t, k) => { if (k === 'decouverte') this.sfx('decouverte'); else if (k === 'non') this.sfx('non'); }); GG.on('photo', () => this.sfx('photo'));
      GG.on('use', (id, target, res) => {
        if (!this.ctx || (res && res.ok === false)) return; const now = this.ctx.currentTime, held = id === 'arrosoir' || id === 'compost'; if (held && now - this.lastUse < 0.24) return; this.lastUse = now;
        if (id === 'loupe') { const g = target && (target.seg ? target.seg.genome : target.plant && target.plant.genome); if (g) this.phrase(g, target.kind, true, 32); return; }
        if (id === 'pinceau' && res && res.genomes) this.sfx('pollinise'); else if (id === 'semoir' && res && res.genomes) this.sfx('recolte'); else this.sfx(id);
      });
      GG.on('step', s => { if (!this.ctx) return; this.stepSide *= -1; const pan = this.stepSide * 0.14; if (s === 'eau') { this.puff({ f: 900, f2: 420, q: 0.8, v: 0.16, a: 0.02, d: 0.2, pan }); this.tone({ f: [[0, 420], [0.08, 760]], v: 0.03, a: 0.01, d: 0.07, pan }); } else if (s === 'neige') { this.puff({ f: 2300, f2: 1300, q: 1.2, v: 0.09, a: 0.03, d: 0.13, pan }); this.puff({ pink: 1, f: 320, q: 0.8, v: 0.09, d: 0.09, pan }); } else { this.puff({ pink: 1, f: rr(230, 330), q: 0.7, v: 0.13, a: 0.01, d: 0.09, pan }); this.puff({ f: rr(2600, 3800), q: 0.7, v: 0.028, a: 0.02, d: 0.12, pan }); } });
      GG.on('branch:fall', (tree, segs, why) => { if (!this.ctx || !segs || !segs[0]) return; const a = near(segs[0].p0[0], segs[0].p0[1], segs[0].p0[2], 22); if (a && (why === 'taille' || segs[0].r0 > 0.012)) this.sfx('craque'); });
      GG.on('bird', (x, y, z) => { if (!this.ctx) return; const a = near(x, y, z, 55); if (a) this.bird(rnd() * 3 | 0, 0.045 / (1 + a.d * a.d / 90), a.pan); });
      GG.on('tree:toppled', t => { if (this.ctx && near(t.x, t.y, t.z, 60)) this.sfx('chute'); });
    }

    update(dt) {
      const c = this.ctx; if (!c || (c.state === 'suspended' && !c.startRendering)) return; const g = this.game, w = g.world, W = w.weather, cam = g.gfx.camera.position, t = c.currentTime, set = (p, v, k) => p.setTargetAtTime(v, t, k || 0.4), N = this.next;
      this.t += dt; const night = g.gfx.u.uNight.value, day = 1 - night, gust = 0.5 + 0.5 * Math.sin(this.t * 0.23) * Math.sin(this.t * 0.11 + 1) + 0.25 * Math.sin(this.t * 0.71), wind = W.wind * (0.55 + 0.75 * clamp01(gust));
      set(this.wind[0].g, 0.05 + 0.34 * wind * wind + 0.05 * wind); set(this.wind[1].g, 0.03 + 0.26 * wind * wind); set(this.wind[0].f, 190 + 360 * wind); set(this.wind[1].f, 330 + 620 * wind);
      // bruissement : arbres feuillus alentour (échantillon rafraîchi de temps en temps)
      if ((this.scan = (this.scan || 0) - dt) <= 0) { this.scan = 0.7; let l = 0; for (const q of w.trees) { if (q.dead) continue; const d = Math.hypot(q.x - cam.x, q.z - cam.z); if (d < 26) l += q.leaf * (1 - q.fall) * Math.min(1, q.height / 6) / (1 + d * d / 40); } this.foliage = Math.min(1.4, l); this.pond = Math.max(0, 1 - Math.max(0, GG.terrain.pondDist(cam.x, cam.z) - 0.9) / 1.6); }
      set(this.leaves.g, 0.012 * wind + 0.1 * (this.foliage || 0) * wind * wind); set(this.leaves.f, 2600 + 1800 * wind);
      set(this.rain.g, 0.13 * W.rain); set(this.rainLow.g, 0.16 * W.rain); set(this.lap.g, 0.05 * this.pond * (0.5 + 0.5 * Math.sin(this.t * 1.7) * Math.sin(this.t * 0.9))); set(this.lap.f, 460 + 140 * Math.sin(this.t * 2.3));
      const bz = g.fauna && g.fauna.nearestInsect; if (bz && bz.dist < 5 && bz.type !== 'papillon') { const f = bz.type === 'bourdon' ? 148 : bz.type === 'syrphe' ? 285 : 226, j = 6 * Math.sin(this.t * 7.3) + 5 * Math.sin(this.t * 3.1); set(this.buzz.a, f + j, 0.06); set(this.buzz.b, f * 1.012 + j, 0.06); set(this.buzz.g, 0.05 / (1 + bz.dist * bz.dist * 1.6), 0.12); if (bz.x !== undefined) set(this.buzz.pan, this.at3(bz.x, bz.y, bz.z).pan, 0.1); } else set(this.buzz.g, 0, 0.25);
      // oiseaux : surtout à l'aube et au printemps, presque muets sous la pluie et l'hiver
      const y = w.yearFrac, spring = 0.35 + 0.65 * (1 - smooth(0.3, 0.6, y)) + (y > 0.75 ? -0.2 : 0), h = g.sky ? g.sky.hour : 10, dawn = Math.exp(-Math.pow((h - 6.3) / 1.6, 2));
      if ((N.bird -= dt * day * spring * (1 - 0.85 * W.rain) * (1 + 1.6 * dawn)) <= 0) { N.bird = rr(1.2, 5.5); const k = rnd(); this.bird(k < 0.34 ? 0 : k < 0.6 ? 1 : k < 0.82 ? 2 : k < 0.9 && y < 0.3 ? 3 : 4, rr(0.008, 0.032), rr(-0.9, 0.9)); }
      const warm = smooth(0.18, 0.28, y) * (1 - smooth(0.55, 0.68, y)), cr = warm * smooth(0.35, 0.9, night) * (1 - W.rain); if (cr > 0.05 && (N.cricket -= dt) <= 0) { N.cricket = rr(0.14, 0.34); const p = rnd() < 0.5 ? -0.55 : 0.5; this.cricket(0.0075 * cr * rr(0.6, 1), p + rr(-0.1, 0.1), p < 0 ? 4350 : 4720); }
      if (night > 0.4 && y < 0.5 && this.pond > 0.02 && (N.frog -= dt) <= 0) { N.frog = rr(1.5, 6); const a = this.at3(GG.CFG.POND.x, 0, GG.CFG.POND.z); this.frog(0.02 * this.pond, a.pan * 0.8); }
      if (night > 0.7 && (N.owl -= dt) <= 0) { N.owl = rr(22, 60); const f = rr(330, 370), pan = rr(-0.8, 0.8); this.tone({ f, v: 0.022, a: 0.08, h: 0.5, d: 0.35, pan, out: this.amb, rev: 1.2 }); this.tone({ f: f * 0.985, v: 0.022, a: 0.06, h: 0.9, d: 0.5, at: 1.7, pan, out: this.amb, rev: 1.2, vib: [6, 9] }); }
      if (W.rain > 0.15 && (N.drop -= dt * W.rain) <= 0) { N.drop = rr(0.03, 0.12); const f = rr(1800, 5200); this.puff({ f, q: 5, v: rr(0.01, 0.035), d: 0.02, pan: rr(-0.9, 0.9), out: this.amb }); }
      // musique lue dans l'ADN d'une plante proche
      if (g.settings.music > 0.01) {
        if ((N.pad -= dt) <= 0) { N.pad = rr(12, 17); this.pad(); }
        if ((N.phrase -= dt) <= 0) { let best = null, bd = 1e9; w.herbsNear(cam.x, cam.z, 9, p => { if (p.open > 0.4) { const d = Math.hypot(p.x - cam.x, p.z - cam.z) * rr(0.6, 1.4); if (d < bd) { bd = d; best = p; } } }); if (!best && w.trees.length) best = w.trees[rnd() * w.trees.length | 0]; N.phrase = (best ? this.phrase(best.genome, best.kind) : 0) + rr(3.5, 11) * (1 + 0.6 * night); this.playing = best; }
      }
    }
  }
  GG.Sound = Sound; void TAU;
})(globalThis.GG);
