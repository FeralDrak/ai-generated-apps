/* Genetic Garden — les outils du jardinier : visée, actions sur le monde, inventaire (pollen, graines, greffons).
   La visée lance un rayon depuis le centre de l'écran sur les fleurs (têtes, tiges, feuilles), les tronçons d'arbres,
   la mare et le relief, et garde le meilleur compromis entre proximité et précision. */
'use strict';
(function (GG) {
  const { clamp, clamp01, lerp, smooth } = GG, terrain = GG.terrain;
  const svg = d => '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + '</svg>';
  const TOOLS = GG.TOOLS = [
    { id: 'loupe', name: 'Loupe', hint: "Lire l'ADN d'une plante ou d'une branche", icon: svg('<circle cx="10" cy="10" r="6.3"/><path d="M14.7 14.7 20.5 20.5"/><path d="M7 9.200c.4-1.300 1.400-2.100 2.700-2.300"/>') },
    { id: 'pinceau', name: 'Pinceau', hint: 'Prélever du pollen, puis le poser sur une autre fleur', icon: svg('<path d="M20.500 3.500 11.600 12.400"/><path d="M11.600 12.400c-1.800-1.100-4.300-.5-5.300 1.500-.9 1.900-.2 4.300-3 6 3.300 1 7.800.1 9.200-2.900.8-1.700.5-3.500-.9-4.600z"/>') },
    { id: 'semoir', name: 'Semoir', hint: 'Semer une graine du sachet, récolter les graines mûres', icon: svg('<path d="M6 6.500 7.200 4l2.400 1.300L12 4l2.400 1.300L16.800 4 18 6.500V20H6z"/><circle cx="12" cy="13" r="1.300"/><path d="M12 11.700V9.300M13.200 12.600l2.300-.8M12.800 14l1.400 2M11.200 14l-1.400 2M10.800 12.600l-2.300-.8"/>') },
    { id: 'secateur', name: 'Sécateur', hint: 'Couper une branche ou une fleur, garder le greffon', icon: svg('<path d="M7.600 3c-.8 4.300.8 7.700 4.400 10.200M16.400 3c.8 4.300-.8 7.700-4.400 10.200"/><circle cx="12" cy="13.200" r="1.200"/><path d="M11.200 14.200 8 21M12.800 14.200 16 21"/>') },
    { id: 'greffoir', name: 'Greffoir', hint: 'Greffer un rameau sur une branche, ou le bouturer au sol', icon: svg('<path d="M11.200 12.800 18.300 3.600c2.200 2.900 1.500 7.200-1.900 10.300z"/><path d="m11.200 12.800 5.200 1.100-1 1.300-5.300-1z"/><path d="m10.100 14.200-5.300 4.500c-.9.900.7 2.700 1.800 1.900l5.800-5.700"/>') },
    { id: 'arrosoir', name: 'Arrosoir', hint: 'Maintenir pour humidifier le sol', icon: svg('<path d="M8.500 10.500h9V20h-9z"/><path d="M8.500 16.500 4.200 9.300M2.300 10.300l3.500-2.100"/><path d="M10.500 10.500c-.3-5.800 9.800-6.600 10 .3.100 2.700-1.300 4.500-3 5.500"/>') },
    { id: 'compost', name: 'Compost', hint: 'Maintenir pour enrichir le sol', icon: svg('<path d="M5 10.500h14L17.500 20.500h-11z"/><path d="M5 10.500c1.300-2.300 3.200-1.300 4-2.200 1.300-1.500 3.700-1.500 5 .2.900 1.100 3.500.1 5 2"/><path d="M5.200 10C4.300 1.800 19.700 1.800 18.800 10"/>') },
    { id: 'prisme', name: 'Prisme', hint: "Maintenir sur une plante pour stimuler ses mutations", icon: svg('<path d="M12 4.500 19.500 18h-15z"/><path d="m1.800 13.600 7-2"/><path d="m14.500 10 7.500.4M15.600 12l6.200 2.200M16.800 14.300l4.400 3.300"/>') },
    { id: 'beche', name: 'Bêche', hint: 'Maintenir pour déterrer une plante et enrichir le sol', icon: svg('<path d="M12 4v9M9.300 3.500h5.400"/><path d="M7.700 12.500h8.600v3.800c0 2.300-1.900 4-4.300 5.200-2.400-1.200-4.300-2.900-4.300-5.200z"/>') },
  ];
  const IX = {}; TOOLS.forEach((t, i) => IX[t.id] = i);
  const HOLD = { arrosoir: 1, compost: 1, prisme: 1, beche: 1 }, BRANCHY = { loupe: 1, pinceau: 1, semoir: 1, secateur: 1, greffoir: 1, prisme: 1 };
  const REACH = 4.2, HIGH = 9, FAR = 40, MAX_PACKETS = 40, MAX_CUTTINGS = 20, TICK = 0.25;
  const num = n => n > 1 ? 's' : '', pct = v => Math.round(clamp01(v) * 100) + ' %';
  const lite = o => o ? { id: o.id, name: o.name, genome: o.genome || null } : null, kin = p => ({ mother: lite(p.mother), father: lite(p.father), gen: p.gen || 0 }), rgb = c => [c[0], c[1], c[2]];

  /* ---------- distance rayon-segment, sans allocation : renvoie la distance, laisse t (rayon) et u (segment) dans rT, rU ---------- */
  let rT = 0, rU = 0;
  function raySeg(ox, oy, oz, dx, dy, dz, ax, ay, az, bx, by, bz) {
    const ex = bx - ax, ey = by - ay, ez = bz - az, wx = ox - ax, wy = oy - ay, wz = oz - az;
    const b = dx * ex + dy * ey + dz * ez, c = ex * ex + ey * ey + ez * ez, dw = dx * wx + dy * wy + dz * wz, ew = ex * wx + ey * wy + ez * wz, den = c - b * b;
    let u = den > 1e-10 ? (ew - b * dw) / den : 0; u = u < 0 ? 0 : u > 1 ? 1 : u; let t = u * b - dw; if (t < 0) { t = 0; u = c > 0 ? clamp01(ew / c) : 0; }
    rT = t; rU = u; const x = wx + t * dx - u * ex, y = wy + t * dy - u * ey, z = wz + t * dz - u * ez; return Math.sqrt(x * x + y * y + z * z);
  }
  const bloomSeg = (tree, s, y) => !tree.dead && s.leafy > 0 && tree.mature && GG.bloomCurve(y, s.ph.bloomDate, s.ph.bloomLength) > 0.2;

  class Tools {
    constructor(game) {
      this.game = game; this.TOOLS = TOOLS; this.current = 0; this.vision = 0; this._vk = 0;
      this.target = null; this.prompt = null; this.progress = 0; this.holding = false; this.pouring = false;
      this.inv = { pollen: null, seeds: [], cuttings: [], seedIndex: 0, cuttingIndex: 0 };
      this._id = 1; this._press = false; this._latch = false; this._tick = 0; this._wheel = 0; this._wheelT = 0; this._drag = null; this._promptT = 0; this._again = 0; this._spot = null;
      this._hit = { s: 1e9, t: 0, kind: '', plant: null, seg: null, head: -1, x: 0, y: 0, z: 0 }; this._g = { t: 1e9, x: 0, y: 0, z: 0, water: false }; this._tmp = [0, 0, 0]; this._tmp2 = [0, 0, 0]; this._b = { k: 1, up: 1, H: 1, c: 1, s: 0, ang: 0, x: 1, z: 0, g: 0, t: 0 }; this._va = [0, 0, 0]; this._vb = [0, 0, 0];
      this._starter(); this.hands = GG.Hands ? new GG.Hands(game, this) : null; this._listen();
    }
    get tool() { return TOOLS[this.current]; }
    get ready() { const g = this.game, p = g.player; return g.state === 'play' && (!p || (!p.strolling && !p.freeFly)); }

    // un jardinier qui débute a de quoi semer tout de suite
    _starter() {
      const r = new GG.RNG((Math.random() * 4294967296) >>> 0), pick = [['coquelicot', 10], ['campanule', 10], ['cerisier', 4]];
      for (const [id, n] of pick) { const gs = []; for (let i = 0; i < n; i++) gs.push(GG.founder(id, r)); this.inv.seeds.push({ id: this._id++, kind: gs[0].kind, genomes: gs, name: GG.speciesName(gs[0]), mother: null, father: null, gen: 0 }); }
    }

    /* ================= entrées ================= */
    _listen() {
      const cv = this.game.gfx.canvas, busy = e => { const t = e.target; return t && t.tagName && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName); };
      cv.addEventListener('mousedown', e => {
        if (e.button !== 0 || !this.ready) return; const p = this.game.player;
        if (p && !p.armed) return;                                          // ce clic sert à reprendre la souris (voir Player)
        if (p && !p.locked) { this._drag = { x: e.clientX, y: e.clientY, t: 0, shift: e.shiftKey }; return; }      // sans verrou : clic ou glissé ?
        this.press(e.shiftKey);
      });
      addEventListener('mousemove', e => { const d = this._drag; if (d && Math.hypot(e.clientX - d.x, e.clientY - d.y) > 6) this._drag = null; });
      addEventListener('mouseup', e => { if (e.button !== 0) return; const d = this._drag; this._drag = null; if (d && !this._press) { this.press(d.shift); this.release(); } else this.release(); });
      addEventListener('blur', () => { this._drag = null; this.release(); });
      addEventListener('wheel', e => {
        if (!this.ready || e.ctrlKey || (e.target !== cv && !(this.game.player && this.game.player.locked))) return; const now = performance.now();
        if (now - this._wheelT > 250) this._wheel = 0; this._wheel += e.deltaMode === 1 ? e.deltaY * 34 : e.deltaY;
        if (Math.abs(this._wheel) >= 40 && now - this._wheelT > 45) { this.select(this.current + Math.sign(this._wheel)); this._wheel = 0; this._wheelT = now; }
      }, { passive: true });
      addEventListener('keydown', e => {
        if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || busy(e)) return; const s = this.game.state, k = (e.key || '').toLowerCase();
        if (k === 'v' && (s === 'play' || s === 'photo')) { this.setVision(!this.vision); return; }
        if (!this.ready) return; const m = /^(?:Digit|Numpad)([1-9])$/.exec(e.code);
        if (m) this.select(+m[1] - 1); else if (k === 'x') this.cyclePacket(e.shiftKey ? -1 : 1);
      });
      GG.on('state', s => { if (s !== 'play') { this.release(); this._clear(); } else this._fresh = true; });
      const gone = p => { const t = this.target; if (t && t.plant === p) this._clear(); }; GG.on('herb:remove', gone); GG.on('tree:remove', gone);
    }
    select(i) {
      const n = TOOLS.length; i = ((i % n) + n) % n; if (i === this.current) return; this.release(); this.current = i; this.progress = 0; this._latch = false; this._promptT = 0; this._fresh = true; GG.emit('tool', i);
    }
    setVision(b) { this.vision = b ? 1 : 0; GG.emit('vision', this.vision); }
    cyclePacket(dir) {
      const v = this.inv, cut = this.tool.id === 'greffoir', l = cut ? v.cuttings : v.seeds, k = cut ? 'cuttingIndex' : 'seedIndex'; if (l.length < 2) return;
      v[k] = (v[k] + (dir < 0 ? -1 : 1) + l.length) % l.length; this._changed();
    }
    _changed() { const v = this.inv; v.seedIndex = clamp(v.seedIndex, 0, Math.max(0, v.seeds.length - 1)); v.cuttingIndex = clamp(v.cuttingIndex, 0, Math.max(0, v.cuttings.length - 1)); this._promptT = 0; GG.emit('inventory', v); }
    get packet() { return this.inv.seeds[this.inv.seedIndex] || null; }
    get cutting() { return this.inv.cuttings[this.inv.cuttingIndex] || null; }

    /* ================= boucle ================= */
    update(dt) {
      this._vk = clamp01(this._vk + (this.vision ? dt : -dt) / 0.6); this.game.gfx.u.uGene.value = smooth(0, 1, this._vk);
      if (this.ready && this.game.uiVisible !== false) { this._aim(); this._work(dt); this._speak(dt); }
      else { if (this._press || this.holding) this.release(); if (this.game.state === 'play') { if (this.game.player && this.game.player.strolling) this._aim(true); else this._clear(); } if (this.prompt) this.prompt = null; }
      if (this.hands) this.hands.update(dt);
    }

    /* ================= visée ================= */
    _aim(free) {
      const cam = this.game.gfx.camera, m = cam.matrixWorld.elements, o = cam.position, dx = -m[8], dy = -m[9], dz = -m[10], id = free ? 'loupe' : this.tool.id, loupe = id === 'loupe';
      const zf = Math.min(1.2, Math.tan(cam.fov * Math.PI / 360) / 0.649), H = this._hit, G = this._g, y = this.game.world.yearFrac, max = loupe ? FAR : 15;
      H.s = 1e9; H.t = max; H.plant = null; H.seg = null; H.head = -1;
      this._ground(o.x, o.y, o.z, dx, dy, dz, max);
      const lim = Math.min(max, G.t + 0.35);                                // rien de visible derrière le relief
      if (id !== 'greffoir') this._herbs(o.x, o.y, o.z, dx, dy, dz, lim, zf, id);
      this._trees(o.x, o.y, o.z, dx, dy, dz, lim, zf, id, y);
      let kind = '', plant = null, seg = null, head = -1, dist = 0, x = 0, yy = 0, z = 0; this.tooFar = false;
      if (H.plant) {
        const reach = loupe ? FAR : H.seg && BRANCHY[id] ? HIGH : REACH + 0.4;
        if (H.t <= reach) { kind = H.plant.kind; plant = H.plant; seg = H.seg; head = H.head; dist = H.t; x = H.x; yy = H.y; z = H.z; } else if (G.t > REACH) this.tooFar = true;
      }
      if (!kind && !this.tooFar && G.t <= (loupe ? FAR : REACH)) { kind = G.water ? 'eau' : 'sol'; dist = G.t; x = G.x; yy = G.y; z = G.z; }
      const T = this.target;
      if (!kind) { if (T || this._fresh) this._set(null); return; }
      if (T && T.kind === kind && T.plant === plant && T.seg === seg && !this._fresh) { T.head = head; T.dist = dist; const p = T.point; p[0] = x; p[1] = yy; p[2] = z; return; }
      this._set({ kind, plant, seg, head, point: [x, yy, z], dist });
    }
    _set(t) {
      const old = this.target, g = this.game; this.target = t; this._fresh = false; this._promptT = 0; const h = t && t.kind === 'F' ? t.plant : null, s = t && t.kind === 'T' ? t : null;
      if (g.herbs && g.herbs.highlight) g.herbs.highlight(h); if (g.trees && g.trees.highlight) g.trees.highlight(s ? s.plant : null, s ? s.seg : null, this.tool.id === 'secateur');
      if (!(old === null && t === null)) GG.emit('target', t);
    }
    _clear() { if (this.target) this._set(null); this.prompt = null; this.tooFar = false; }

    // premier point du sol ou de l'eau rencontré : pas croissant, puis dichotomie
    _ground(ox, oy, oz, dx, dy, dz, max) {
      const G = this._g, wl = terrain.waterLevel; G.t = 1e9; G.water = false; if (dy > 0.35) return;
      let t = 0.05, last = 0, hit = false;
      for (let i = 0; i < 90 && t < max; i++) { const h = oy + dy * t - terrain.height(ox + dx * t, oz + dz * t); if (h < 0) { hit = true; break; } last = t; t += Math.max(0.12, h * 0.75, t * 0.02); }
      if (hit) { let a = last, b = t; for (let i = 0; i < 9; i++) { const m = (a + b) / 2; if (oy + dy * m < terrain.height(ox + dx * m, oz + dz * m)) b = m; else a = m; } t = (a + b) / 2; } else t = 1e9;
      if (dy < -1e-4 && oy > wl) { const w = (wl - oy) / dy; if (w < t && w < max && terrain.isWater(ox + dx * w, oz + dz * w)) { t = w; G.water = true; } }
      if (t < 1e8) { G.t = t; G.x = ox + dx * t; G.y = oy + dy * t; G.z = oz + dz * t; }
    }

    _herbs(ox, oy, oz, dx, dy, dz, max, zf, id) {
      const L = this.game.world.herbs, H = this._hit, keep = this.target ? this.target.plant : null, seedOnly = id === 'semoir', stick = this.holding ? -0.6 : -0.05;
      for (let i = 0, n = L.length; i < n; i++) {
        const h = L[i], S = h.ph.size * h.scale, x = h.x - ox, z = h.z - oz, y = h.y + S * 0.5 - oy, t = x * dx + y * dy + z * dz, R = S * 0.95 + 0.07;
        if (t < -R || t > max + R) continue; const q = R + 0.03 * t * zf; if (x * x + y * y + z * z - t * t > q * q) continue;
        if (h.gone || (seedOnly && !this._ripe(h, null))) continue;
        this._herb(h, x, h.y - oy, z, dx, dy, dz, max, zf, (h === keep ? stick : 0) + (id === 'pinceau' && !h.blooming ? 0.4 : 0), H);
      }
    }
    // test fin : la plante est courbée par le vent comme à l'écran ; hx, hy, hz = son pied vu de l'œil
    _herb(h, hx, hy, hz, dx, dy, dz, max, zf, bias, H) {
      const k = GG.herbScale(h.g) * h.scale, P = h.plan, ph = h.ph, a = this._tmp, b = this._tmp2, ox = -hx, oy = -hy, oz = -hz; this._bend(h);
      let bs = H.s, bt = 0, bh = -1;
      if (h.bud > 0.05 || h.open > 0 || h.seedhead > 0) {
        const r0 = ph.flowerSize * h.scale * (0.4 + 0.6 * Math.max(h.open, h.seedhead * 0.7)) * Math.max(0.3, h.bud), heads = P.heads;
        for (let i = 0; i < heads.length; i++) {
          const q = heads[i]; this._bent(q.p[0], q.p[1], q.p[2], a); const x = a[0] - ox, y = a[1] - oy, z = a[2] - oz, t = x * dx + y * dy + z * dz; if (t <= 0) continue;
          const d = Math.sqrt(Math.max(0, x * x + y * y + z * z - t * t)), r = r0 * q.size, tol = (0.012 + 0.0125 * t) * zf; if (d > r + tol) continue;
          const sc = t + (d > r ? (d - r) / tol * (0.12 + 0.05 * t) : 0.02 * d / r) + bias; if (sc < bs) { bs = sc; bt = t; bh = i; }
        }
      }
      for (let i = 0; i < P.stems.length; i++) {
        const q = P.stems[i]; if (q.len * k < 0.03 && i) continue; const n = q.len * k > 0.12 ? 3 : 1; this._bent(q.p0[0], q.p0[1], q.p0[2], a);
        for (let j = 1; j <= n; j++) {
          if (n === 1) this._bent(q.p1[0], q.p1[1], q.p1[2], b); else { GG.curvePoint(q, j / n, b); this._bent(b[0], b[1], b[2], b); }
          const d = raySeg(ox, oy, oz, dx, dy, dz, a[0], a[1], a[2], b[0], b[1], b[2]), t = rT, tol = (0.005 + 0.0065 * t) * zf; if (d < q.r0 + tol) { const sc = t + 0.04 + d / (q.r0 + tol) * (0.08 + 0.05 * t) + bias; if (sc < bs) { bs = sc; bt = t; bh = -1; } }
          a[0] = b[0]; a[1] = b[1]; a[2] = b[2];
        }
      }
      for (let i = 0; i < P.leaves.length; i++) {
        const q = P.leaves[i], l = q.size; if (q.at > h.g + 0.05) continue; this._bent(q.p[0], q.p[1], q.p[2], a); this._bent(q.p[0] + q.dir[0] * l, q.p[1] + q.dir[1] * l, q.p[2] + q.dir[2] * l, b);
        const d = raySeg(ox, oy, oz, dx, dy, dz, a[0], a[1], a[2], b[0], b[1], b[2]), t = rT, r = l * k * Math.min(0.22, ph.leafWidth * 0.3), tol = (0.004 + 0.004 * t) * zf;
        if (d < r + tol) { const sc = t + 0.07 + d / (r + tol) * (0.1 + 0.05 * t) + bias; if (sc < bs) { bs = sc; bt = t; bh = -1; } }
      }
      if (bs < H.s && bt > 0.04 && bt <= max) {
        H.s = bs; H.t = bt; H.plant = h; H.seg = null; H.head = bh;
        if (bh >= 0) { const p = P.heads[bh].p; this._bent(p[0], p[1], p[2], a); H.x = h.x + a[0]; H.y = h.y + a[1]; H.z = h.z + a[2]; } else { H.x = h.x + ox + dx * bt; H.y = h.y + oy + dy * bt; H.z = h.z + oz + dz * bt; }
      }
    }

    _trees(ox, oy, oz, dx, dy, dz, max, zf, id, year) {
      const L = this.game.world.trees, H = this._hit, T = this.target, a = this._tmp, b = this._tmp2, keep = T ? T.seg : null, seedOnly = id === 'semoir', paint = id === 'pinceau', va = this._va, vb = this._vb, wind = this.game.gfx.u.uWind.value.z;
      for (let i = 0; i < L.length; i++) {
        const t = L[i], h = t.height * 0.5, R = Math.hypot(t.crown, h) + 0.5, cx = t.cx - ox, cy = t.y + h - oy, cz = t.cz - oz, tc = cx * dx + cy * dy + cz * dz; if (t.gone || t.lean > 0.12 || t.sink > 0.3) continue;
        if (tc < -R || tc - R > Math.min(max, H.s)) continue; if (cx * cx + cy * cy + cz * cz - tc * tc > R * R) continue;
        const soft = 0.055 * t.leaf * (1 - t.fall), segs = t.segs, sway = (0.02 + Math.min(0.34, 0.03 * t.height)) * (0.05 + wind) * 1.2;
        for (let j = 0; j < segs.length; j++) {
          const s = segs[j], p = s.p0, q = s.p1, mx = (p[0] + q[0]) * 0.5 - ox, my = (p[1] + q[1]) * 0.5 - oy, mz = (p[2] + q[2]) * 0.5 - oz, tm = mx * dx + my * dy + mz * dz, r = s.len * 0.62 + s.r0; if (tm < -r || tm - r > max || tm - r > H.s) continue;
          const tol = (0.004 + 0.0055 * Math.max(0, tm)) * zf + soft * s.leafy, rr = r + tol + sway; if (mx * mx + my * my + mz * mz - tm * tm > rr * rr) continue;
          if (seedOnly && !this._ripe(t, s)) continue; const n = s.len > 0.3 ? 5 : 3, bias = (s === keep ? (this.holding ? -0.6 : -0.05) : 0) + (paint && !bloomSeg(t, s, year) ? 0.35 : 0); this._vent(t, s, va, vb); a[0] = p[0] + va[0]; a[1] = p[1] + va[1]; a[2] = p[2] + va[2];
          for (let k = 1; k <= n; k++) {
            const f = k / n; GG.curvePoint(s, f, b); b[0] += lerp(va[0], vb[0], f); b[1] += lerp(va[1], vb[1], f); b[2] += lerp(va[2], vb[2], f);
            const d = raySeg(ox, oy, oz, dx, dy, dz, a[0], a[1], a[2], b[0], b[1], b[2]), rad = lerp(s.r0, s.r1, (k - 1 + rU) / n);
            if (d < rad + tol) {
              const tt = Math.max(0.02, d < rad ? rT - Math.sqrt(rad * rad - d * d) : rT), sc = tt + (d > rad ? 0.03 + (d - rad) / tol * (0.16 + 0.05 * tt) : 0) + bias;
              if (sc < H.s && tt <= max) { H.s = sc; H.t = tt; H.plant = t; H.seg = s; H.head = -1; H.x = ox + dx * tt; H.y = oy + dy * tt; H.z = oz + dz * tt; }
            }
            a[0] = b[0]; a[1] = b[1]; a[2] = b[2];
          }
        }
      }
    }
    /* Le vent déplace ce que le joueur voit : on refait ici le calcul des shaders (ggGust, et « vent » de trees-gfx.js)
       pour les seuls tronçons proches du rayon. */
    _gust(x, z) {
      const w = this.game.gfx.u.uWind.value, o = this.game.gfx.u.uWindOff.value, im = this.game.gfx.noiseTex.image, d = im.data, n = im.width, u = ((x - o.x) * 0.0085) * n - 0.5, v = ((z - o.y) * 0.0085) * n - 0.5, i = Math.floor(u), j = Math.floor(v), fu = u - i, fv = v - j;
      const at = (a, b) => d[((((b % n) + n) % n) * n + (((a % n) + n) % n)) * 4], g = ((at(i, j) * (1 - fu) + at(i + 1, j) * fu) * (1 - fv) + (at(i, j + 1) * (1 - fu) + at(i + 1, j + 1) * fu) * fv) / 255; return w.z * (0.3 + 1.5 * g * g);
    }
    _vent(t, s, oa, ob) {
      const w = this.game.gfx.u.uWind.value, T = this.game.gfx.time, ph = (t.id * 2.399) % 6.283185307, amp = Math.min(0.34, 0.03 * t.height) * (1 - 0.6 * (t.deadness || 0)), top = Math.max(1, t.height); let b1 = 0, b0 = 0;
      for (let q = s; q; q = q.parent) { const k = q.len * 0.085 * Math.min(1, 0.0084 / Math.max(q.r0 + q.r1, 1e-4)) * (1 + 0.8 * Math.max(0, -q.ph.tropism)); b1 += k; if (q !== s) b0 += k; }
      for (let e = 0; e < 2; e++) {
        const p = e ? s.p1 : s.p0, o = e ? ob : oa, b = e ? b1 : b0, g = this._gust(p[0], p[2]) + 0.025, a = amp * Math.pow(Math.max(p[1] - t.y, 0) / top, 1.7), q = (p[0] * w.x + p[2] * w.y) * 0.45, f = p[0] * 1.3 + p[1] * 0.9 + p[2] * 1.1 + ph;
        const o1 = Math.sin(T * 1.25 + ph - q * 0.4) * 0.5 + Math.sin(T * 2.3 + ph * 1.7) * 0.2, o2 = Math.sin(T * 2.5 + f - q) * 0.5 + Math.sin(T * 4.6 + f * 1.7) * 0.22, m = ((0.62 + o1) * a + (0.5 + o2) * b) * g, l = (Math.sin(T * 1.7 + ph * 2.3) * 0.25 * a + Math.sin(T * 3.2 + f * 2.1) * 0.4 * b) * g;
        o[0] = w.x * m - w.y * l; o[1] = (Math.sin(T * 3 + f * 1.3) * 0.4 - 0.12) * g * b; o[2] = w.y * m + w.x * l;
      }
    }
    // courbure de la plante entière sous le vent, la fanaison et la neige : copie de herb() et plant() (herbs-gfx.js)
    _bend(h) {
      const u = this.game.gfx.u, w = u.uWind.value, T = this.game.gfx.time, B = this._b, f = h.swayPhase, wi = h.wither, g = this._gust(h.x, h.z), q = (h.x * w.x + h.z * w.y) * 0.45;
      B.k = GG.herbScale(h.g) * h.scale; B.up = lerp(0.22, 1, smooth(0.1, 0.62, h.g)) * (1 - 0.6 * smooth(0.45, 1, wi)); B.H = Math.max(Math.max(0.03, h.plan.height) * B.k * B.up, 0.004); B.c = Math.cos(h.rot); B.s = Math.sin(h.rot);
      const a = g * lerp(0.2, 0.5, smooth(0.05, 0.9, B.H)) * (1 - 0.5 * wi), m = 0.75 + Math.sin(T * 1.55 + f - q) * 0.5 + Math.sin(T * 3.1 + f * 1.7 - q * 1.6) * 0.22, l = Math.sin(T * 2.1 + f * 2.3) * 0.28, e = 1.55 * wi * wi + 0.28 * (1 - GG.clamp01(h.health)) + 0.16 * u.uSnow.value + 0.03;
      const x = (w.x * m - w.y * l) * a + Math.cos(f * 5) * e, z = (w.y * m + w.x * l) * a + Math.sin(f * 5) * e; B.ang = Math.hypot(x, z); B.x = x / Math.max(B.ang, 1e-5); B.z = z / Math.max(B.ang, 1e-5); B.g = g * 0.1; B.t = T * 3.3 + f * 3;
    }
    // point du plan -> position par rapport au pied, en mètres
    _bent(x, y, z, o) {
      const B = this._b, k = B.k, px = (x * B.c - z * B.s) * k, pz = (x * B.s + z * B.c) * k, py = y * B.up * k, h = Math.max(py, 0), th = (B.ang + B.g * Math.sin(B.t + px * 23 + pz * 31)) * Math.min(h / B.H, 1.15);
      const c = Math.cos(th), s = Math.sin(th), big = Math.abs(th) > 1e-3, u = px * B.x + pz * B.z, e = h * (big ? (1 - c) / th : th * 0.5) + u * c - u;
      o[0] = px + B.x * e; o[1] = h * (big ? s / th : 1) - u * s; o[2] = pz + B.z * e; return o;
    }

    /* ================= ce qu'on peut faire ================= */
    _ripe(p, seg) { return p.kind === 'F' ? p.seedhead >= 0.55 && p.open >= 0.3 && p.pollen.length > 0 && !p.dying && !(p._crop >= 0 && p._shed >= p._crop) : !!seg && !p.dead && !!seg.pollen && seg.fruit >= 0.85; }
    _name(t) { return t ? GG.speciesName(t.seg ? t.seg.genome : t.plant.genome) : ''; }
    _genome(t) { return t.seg ? t.seg.genome : t.plant.genome; }
    // invite de l'outil pour la cible : [texte, possible]
    _offer() {
      const t = this.target, id = this.tool.id, v = this.inv, w = this.game.world, plant = t && t.plant, y = w.yearFrac;
      const p = this.game.player; if (p && !p.armed && p._retry < 1.5) return ['Cliquez pour reprendre la souris', true];      // le navigateur n'a pas rendu la souris : seul un geste la reprend
      if (!t) return this.tooFar && id !== 'loupe' ? ['Trop loin : approchez-vous', false] : null;
      const dead = plant && (plant.dead || plant.dying);
      switch (id) {
        case 'loupe': return plant ? ["Clic : lire l'ADN" + (t.seg && t.seg.parent ? ' de ce tronçon' : ''), true] : null;
        case 'pinceau': {
          const po = v.pollen; if (!plant) return po ? null : ['Visez une fleur ouverte', false];
          const open = t.kind === 'F' ? plant.blooming : bloomSeg(plant, t.seg, y); if (!open) return [dead ? 'Cette plante est morte' : t.kind === 'F' ? "Cette fleur n'est pas ouverte" : "Pas de fleurs sur ce rameau", false];
          if (!po) return ['Clic : prélever le pollen', true]; const g = this._genome(t);
          if (po.kind !== t.kind) return ['Clic : prélever ce pollen à la place', true];
          if (po.plantId === plant.id) return ['Clic : féconder avec son propre pollen', true];
          const c = GG.compat(g, po.genome); return c < 0.35 ? ['Clic : tenter ce croisement lointain (1 chance sur 3)', true] : ['Clic : polliniser, affinité ' + pct(c), true];
        }
        case 'semoir': {
          if (plant) return ['Clic : récolter les graines', true]; const s = this.packet; if (!s) return ['Aucune graine : récoltez, ou pollinisez au pinceau', false];
          if (!s.genomes.length) return ['Aucune graine dans ce sachet', false]; if (t.kind === 'eau') return ["Pas dans l'eau", false];
          const why = w._spot(s.kind, t.point[0], t.point[2]) || w._sown(s.kind, t.point[0], t.point[2]); return why ? [why, false] : ['Clic : semer ' + s.name, true];
        }
        case 'secateur':
          if (!plant) return null; if (t.kind === 'F') return plant.dying ? ['Cette plante se meurt', false] : plant.bloomT < 0 && plant.bud < 0.3 ? ['Pas de fleur à couper', false] : ['Clic : couper les fleurs, garder une bouture', true];
          if (!t.seg.parent) return ['Visez une branche, pas le tronc', false]; if (dead) return ['Ce bois est mort', false]; if (t.seg.r0 > 0.11) return ['Branche trop épaisse pour le sécateur', false]; { const n = this._count(plant, t.seg); return ['Clic : couper ' + (n > 1 ? 'la branche (' + n + ' tronçons)' : 'ce rameau'), true]; }
        case 'greffoir': {
          const c = this.cutting; if (!c) return ["Rien à planter : coupez d'abord un rameau ou une fleur au sécateur", false]; if (t.kind === 'eau') return ["Pas dans l'eau", false];
          if (t.kind === 'sol') { const why = w._spot && w._spot(c.kind, t.point[0], t.point[2]); return why ? [why, false] : ['Clic : bouturer ' + c.name, true]; }
          if (dead) return ['Cet arbre est mort', false]; if (c.kind === 'F') return ['Une bouture de fleur se plante au sol', false]; if (t.seg.len < t.seg.target * 0.6) return ['Ce rameau est encore trop tendre', false];
          return ['Clic : greffer ' + c.name, true];
        }
        case 'arrosoir': { const q = this._soil(); return !q ? null : q.water ? ["La mare n'a pas soif", false] : q.moisture > 0.985 ? ["Le sol est gorgé d'eau", false] : ['Maintenir : arroser (sol humide à ' + pct(q.moisture) + ')', true]; }
        case 'compost': { const q = this._soil(); return !q ? null : q.water ? ["Pas dans l'eau", false] : q.fertility > 0.965 ? ['Le sol est déjà très riche', false] : ['Maintenir : nourrir le sol (fertilité ' + pct(q.fertility) + ')', true]; }
        case 'prisme': return !plant ? ['Visez une plante', false] : dead ? ['Cette plante est morte', false] : ['Maintenir : stimuler les mutations' + (t.seg && t.seg.parent ? ' de cette branche' : ''), true];
        case 'beche': return !plant || plant.lean > 0 ? null : ['Maintenir : déterrer ' + GG.speciesName(plant.genome), true];
      }
      return null;
    }
    _count(tree, seg) { if (this._cs !== seg || this._ct !== tree.topo) { this._cs = seg; this._ct = tree.topo; this._cn = tree.descendants(seg).length; } return this._cn; }
    // sol visé par l'arrosoir ou le compost : le point au sol, ou le pied de la plante
    _soil() {
      const t = this.target; if (!t) return null; const x = t.plant ? t.plant.x : t.point[0], z = t.plant ? t.plant.z : t.point[2], s = this._spot || (this._spot = {}); s.x = x; s.z = z; s.y = terrain.surface(x, z); s.water = t.kind === 'eau' || terrain.isWater(x, z);
      const q = this.game.world.soilAt ? this.game.world.soilAt(x, z) : null; s.moisture = q ? q.moisture : 0.5; s.fertility = q ? q.fertility : 0.5; return s;
    }
    _speak(dt) {
      if ((this._promptT -= dt) > 0) return; this._promptT = 0.12; const o = this._offer(), p = this.prompt;
      if (!o) this.prompt = null; else if (!p || p.text !== o[0] || p.ok !== o[1]) this.prompt = { text: o[0], ok: o[1] };
    }

    /* ================= actions ================= */
    use() { this.press(false); if (!HOLD[this.tool.id]) this.release(); }
    press(shift) { if (!this.ready || this.game.uiVisible === false) return; this._press = true; this._latch = false; this._again = 0.35; const t = this.target; this._last = t && t.kind === 'sol' ? [t.point[0], t.point[2], 0.05] : null; this._go(shift, true); }
    release() {
      if (this.holding && this.pouring && this._poured > 0.4) { const q = this._soil(); if (q) GG.emit('toast', this.tool.id === 'arrosoir' ? 'Sol humide à ' + pct(q.moisture) : 'Fertilité du sol : ' + pct(q.fertility), 'info'); }
      this._press = false; this.holding = false; this.pouring = false; this._latch = false; this.progress = 0; this._poured = 0; this._promptT = 0;
    }
    _go(shift, first) {
      const id = this.tool.id, t = this.target, o = this._offer(), take = id === 'pinceau' && shift && t && t.plant;
      if (HOLD[id]) { if (o && !o[1]) this._no(o[0]); return; }
      if (!take && (!o || !o[1])) { if (o) this._no(o[0]); else if (first && this.hands) this.hands.use(false); return; }
      const r = id === 'loupe' ? this._look(t) : id === 'pinceau' ? this._brush(t, shift) : id === 'semoir' ? this._sow(t) : id === 'secateur' ? this._cut(t) : this._graft(t); this._done(id, t, r);
    }
    _no(why) { if (this.hands) this.hands.use(false); GG.emit('toast', why, 'non'); }
    _done(id, t, r) {
      if (!r) return; this._promptT = 0; if (r.ok) { if (this.hands) this.hands.use(true); if (r.say) GG.emit('toast', r.say, 'ok'); } else this._no(r.reason || 'Rien ne se passe'); GG.emit('use', id, t, r);
    }
    _burst(type, p, o) { const f = this.game.fauna; if (f && f.burst) f.burst(type, p[0], p[1], p[2], o || {}); }

    _look(t) { const h = this.game.hud; if (h && h.openSheet) h.openSheet(t.plant, t.seg || null); return { ok: true }; }

    _brush(t, shift) {
      const w = this.game.world, v = this.inv;
      if (!v.pollen || shift || v.pollen.kind !== t.kind) {
        const r = w.collectPollen(t.plant, t.seg || null); if (!r.ok) return r; const p = r.pollen; v.pollen = { genome: p.genome, kind: p.kind || t.kind, plantId: p.plantId, name: p.name || this._name(t), color: rgb(p.color || GG.express(p.genome).colC) };
        this._burst('pollen', t.point, { color: v.pollen.color, n: 14 }); this._changed(); r.say = 'Pollen ' + GG.de(v.pollen.name); return r;
      }
      const r = w.pollinate(t.plant, t.seg || null, v.pollen, 6); if (!r.ok) return r;
      this._burst('pollen', t.point, { color: v.pollen.color, n: 20 }); const n = r.genomes ? r.genomes.length : 0; if (!n) return { ok: false, reason: "La fécondation n'a pas pris", compat: r.compat };
      const s = this.addSeeds(r, t.kind); if (!s) return { ok: false, reason: 'Semencier plein : semez quelques sachets' }; r.say = n + ' graine' + num(n) + ' ' + GG.de(s.name); return r;
    }
    // range des graines dans le semencier ; même mère et même père : même sachet
    addSeeds(r, kind) {
      const v = this.inv, m = lite(r.mother), f = lite(r.father), same = (a, b) => (a ? a.id : 0) === (b ? b.id : 0) && (!a || !a.genome || !b.genome || !GG.changedLoci(a.genome, b.genome).length); let s = v.seeds.find(q => q.mother && m && same(q.mother, m) && same(q.father, f) && q.genomes.length < 60);
      if (!s) {
        if (v.seeds.length >= MAX_PACKETS) return null; const a = m && m.name || GG.speciesName(r.genomes[0]), b = f && f.name || '', ga = a.split(' '), gb = b.split(' ');
        s = { id: this._id++, kind: kind || r.genomes[0].kind, genomes: [], name: !b || a === b ? a : ga[0] === gb[0] ? a + ' × ' + gb.slice(1).join(' ') : ga[0] + ' × ' + gb[0], mother: m, father: f, gen: r.gen || 0 }; v.seeds.push(s); v.seedIndex = v.seeds.length - 1;
      } else v.seedIndex = v.seeds.indexOf(s);
      s.genomes.push(...r.genomes); this._changed(); return s;
    }
    _sow(t) {
      const w = this.game.world, v = this.inv;
      if (t.plant) {
        const r = w.harvest(t.plant, t.seg || null); if (!r.ok) return r; if (!r.genomes || !r.genomes.length) return { ok: false, reason: 'Aucune graine viable' }; const s = this.addSeeds(r, t.kind); if (!s) return { ok: false, reason: 'Semencier plein : semez quelques sachets' };
        this._burst('graines', t.point, { n: 10, color: GG.express(r.genomes[0]).colFruit }); r.say = r.genomes.length + ' graine' + num(r.genomes.length) + ' ' + GG.de(s.name); return r;
      }
      const s = this.packet, g = s.genomes[s.genomes.length - 1], r = w.sow(g, t.point[0], t.point[2], { mother: s.mother, father: s.father, gen: s.gen }); if (!r.ok) return r;
      s.genomes.pop(); if (!r.genome) r.genome = g; this._last = [t.point[0], t.point[2], s.kind === 'T' ? 2.5 : 0.2]; this._burst('graines', t.point, { n: 5 }); const n = s.genomes.length; r.say = 'Graine semée' + (n ? ', il en reste ' + n : ' : sachet vide');
      if (!n) { v.seeds.splice(v.seedIndex, 1); this._press = false; } this._changed(); return r;                 // sachet vide : la rafale s'arrête, le suivant attend un nouveau clic
    }
    _cut(t) {
      const w = this.game.world, v = this.inv; if (v.cuttings.length >= MAX_CUTTINGS) return { ok: false, reason: 'Trop de greffons : utilisez-en quelques-uns' };
      if (t.kind === 'F') {
        const h = t.plant, fl = h.open > 0.2, g = h.genome, r = w.cutFlower(h); if (!r.ok) return r; const name = GG.speciesName(g); v.cuttings.push({ id: this._id++, genome: g, kind: 'F', name, ...kin(h) }); v.cuttingIndex = v.cuttings.length - 1; this._changed();
        this._burst(fl ? 'petales' : 'feuilles', t.point, { color: fl ? h.ph.colA : h.ph.colLeaf, n: 12 }); r.genome = r.genome || g; r.say = 'Bouture ' + GG.de(name); return r;
      }
      const r = w.cutBranch(t.plant, t.seg); if (!r.ok) return r; const g = r.genome || t.seg.genome, name = r.name || GG.speciesName(g); v.cuttings.push({ id: this._id++, genome: g, kind: 'T', name, ...kin(t.plant) }); v.cuttingIndex = v.cuttings.length - 1; this._changed();
      this._burst('feuilles', t.point, { color: t.seg.ph.colLeaf, n: clamp(6 + (r.count || 1) * 2, 8, 40) }); r.say = 'Greffon ' + GG.de(name) + (r.count > 1 ? ' (' + r.count + ' tronçons coupés)' : ''); return r;
    }
    _graft(t) {
      const w = this.game.world, v = this.inv, c = this.cutting; let r;
      if (t.kind === 'T') { r = w.graft(t.plant, t.seg, c.genome); if (!r.ok) return r; this._burst('feuilles', t.point, { color: GG.express(c.genome).colLeaf, n: 8 }); r.say = 'Greffon ' + GG.de(c.name) + ' posé'; }
      else { r = w.plantCutting(c.genome, t.point[0], t.point[2], { name: c.name, mother: c.mother, father: c.father, gen: c.gen }); if (!r.ok) return r; this._burst('terre', t.point, { n: 10 }); r.say = 'Bouture ' + GG.de(c.name) + ' plantée'; }
      v.cuttings.splice(v.cuttingIndex, 1); this._changed(); return r;
    }

    /* actions maintenues, et semis en rafale */
    _work(dt) {
      const d = this._drag; if (d && HOLD[this.tool.id] && (d.t += dt) > 0.18) { this._drag = null; this.press(d.shift); }
      if (!this._press) return; const id = this.tool.id, t = this.target;
      if (id === 'semoir') {                                               // bouton maintenu : on sème en marchant, une graine tous les 20 cm (arbres : 2,5 m)
        const l = this._last; if (t && t.kind === 'sol' && l && (this._again -= dt) <= 0 && Math.hypot(t.point[0] - l[0], t.point[2] - l[1]) > l[2]) { this._again = 0.22; const o = this._offer(); if (o && o[1]) this._go(false, false); } return;
      }
      if (!HOLD[id] || this._latch) return;
      if (id === 'arrosoir' || id === 'compost') {
        const q = this._soil(), wet = id === 'arrosoir', lvl = q ? (wet ? q.moisture : q.fertility) : 0; if (!q || q.water || lvl > (wet ? 0.985 : 0.965)) { if (this.holding) { this.holding = false; this.pouring = false; } this.progress = q && !q.water ? lvl : 0; return; }
        if (!this.holding) { this.holding = true; this.pouring = true; this._tick = -0.22; this._poured = 0; } this.progress = lvl; this._poured += dt; if ((this._tick += dt) < TICK) return; this._tick -= TICK;
        const w = this.game.world, r = wet ? w.water(q.x, q.z, 0.9, 0.07) : w.fertilize(q.x, q.z, 0.9, 0.055), a = Math.random() * 6.28, m = 0.35 * Math.sqrt(Math.random()), p = this._tmp; p[0] = q.x + Math.cos(a) * m; p[2] = q.z + Math.sin(a) * m; p[1] = terrain.height(p[0], p[2]) + (wet ? 0.03 : 0.35);
        this._burst(wet ? 'eau' : 'terre', p, { n: wet ? 12 : 9 }); this._promptT = 0; GG.emit('use', id, t, r || { ok: true }); return;
      }
      // prisme et bêche : rester sur la même plante jusqu'au bout
      const key = t && t.plant ? (t.seg && id === 'prisme' ? t.seg : t.plant) : null, o = key ? this._offer() : null; 
      if (this.holding && key !== this._key) { if ((this._lost += dt) < 0.3) return; this.holding = false; this.progress = 0; this._key = null; }       // le vent peut dérober la cible un instant
      if (!key || !o || !o[1]) { this.holding = false; this.progress = 0; return; }
      if (!this.holding) { this.holding = true; this._key = key; this.progress = 0; this._tick = 0; } this._lost = 0; this.progress = Math.min(1, this.progress + dt / (id === 'prisme' ? 1.2 : 0.8));
      if (id === 'prisme' && (this._tick += dt) > 0.2) { this._tick = 0; this._burst('etincelles', t.point, { n: 3, color: GG.express(this._genome(t)).colId }); }
      if (this.progress < 1) return; this._latch = true; this.holding = false; this.progress = 0; const w = this.game.world, name = this._name(t); let r;
      if (id === 'prisme') { r = w.irradiate(t.plant, t.seg || null); if (r.ok) { this._burst('etincelles', t.point, { n: 26, color: GG.express(this._genome(t)).colId }); const l = r.loci ? r.loci.length : 0; r.say = !r.sprout ? name + (t.kind === 'F' ? ' : ses graines muteront davantage' : ' : ses prochaines copies muteront davantage') : r.mutated ? 'Un bourgeon mutant est sorti : ' + (l > 1 ? l + ' gènes modifiés' : 'un gène modifié') : 'Un bourgeon est sorti, fidèle à sa branche'; } }
      else { const p = [t.plant.x, t.plant.y + 0.05, t.plant.z], n = GG.speciesName(t.plant.genome); r = w.uproot(t.plant); if (r.ok) { this._burst('terre', p, { n: 26 }); r.say = r.toppled ? n + ' bascule : son bois nourrira le sol' : 'Vous avez déterré ' + n + ' : le sol s\'enrichit'; } }
      this._done(id, t, r);
    }

    /* ================= sauvegarde ================= */
    serialize() {
      const v = this.inv, S = GG.genomeToString, p = v.pollen, K = o => o ? { id: o.id, name: o.name, g: o.genome ? S(o.genome) : undefined } : null;
      return { v: 1, current: this.current, seedIndex: v.seedIndex, cuttingIndex: v.cuttingIndex, pollen: p ? { g: S(p.genome), st: p.genome.steps, kind: p.kind, plantId: p.plantId, name: p.name, color: p.color.map(c => +c.toFixed(3)) } : null,
        seeds: v.seeds.map(s => ({ kind: s.kind, name: s.name, mother: K(s.mother), father: K(s.father), gen: s.gen, g: s.genomes.map(S) })), cuttings: v.cuttings.map(c => ({ kind: c.kind, name: c.name, mother: K(c.mother), father: K(c.father), gen: c.gen, g: S(c.genome), st: c.genome.steps })) };
    }
    restore(o) {
      if (!o || o.v !== 1) return; const v = this.inv, R = (s, k, st) => { const g = GG.genomeFromString(s, k); g.steps = st || 0; return g; }, K = (m, k) => m ? { id: m.id, name: m.name, genome: m.g ? R(m.g, k) : null } : null, p = o.pollen;
      v.pollen = p ? { genome: R(p.g, p.kind, p.st), kind: p.kind, plantId: p.plantId, name: p.name, color: p.color } : null;
      v.seeds = (o.seeds || []).map(s => ({ id: this._id++, kind: s.kind, genomes: s.g.map(g => R(g, s.kind)), name: s.name, mother: K(s.mother, s.kind), father: K(s.father, s.kind), gen: s.gen || 0 })); v.cuttings = (o.cuttings || []).map(c => ({ id: this._id++, genome: R(c.g, c.kind, c.st), kind: c.kind, name: c.name, mother: K(c.mother, c.kind), father: K(c.father, c.kind), gen: c.gen || 0 }));
      v.seedIndex = o.seedIndex | 0; v.cuttingIndex = o.cuttingIndex | 0; this.current = clamp(o.current | 0, 0, TOOLS.length - 1); this._changed();
    }
  }
  Tools.TOOLS = TOOLS; Tools.INDEX = IX; GG.Tools = Tools;
})(globalThis.GG);
