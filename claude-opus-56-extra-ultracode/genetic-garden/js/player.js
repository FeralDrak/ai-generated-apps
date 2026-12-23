/* Genetic Garden — le promeneur : regard, marche, collisions, verrou de souris, zoom,
   promenade contemplative (F et écran titre) et vol libre du mode photo.
   Repère : yaw = 0 regarde vers -Z ; pitch > 0 regarde vers le haut. `pos` est la position de l'œil. */
'use strict';
(function (GG) {
  const { CFG, clamp, clamp01, lerp, smooth, TAU } = GG;
  const NONE = [];
  const STAND = 1.66, CROUCH = 0.42, RADIUS = 0.27, WADE = 0.45, LIMIT = 49.7, ZOOM_FOV = 18, LOOK = 0.0021;
  const terrain = GG.terrain, rnd = Math.random, D2R = Math.PI / 180;
  const depthAt = (x, z) => terrain.pondDist(x, z) < 1.35 ? terrain.waterLevel - terrain.height(x, z) : -1;
  const calm = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
  const inField = e => { const t = e.target; return t && t.tagName && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName); };

  class Player {
    constructor(game) {
      this.game = game; this.cam = game.gfx.camera; this.canvas = game.gfx.canvas;
      const S = CFG.SPAWN, P = CFG.POND, dx = P.x * 0.55 - S.x, dz = P.z * 0.55 - S.z;
      this.pos = new THREE.Vector3(S.x, 0, S.z); this.yaw = Math.atan2(-dx, -dz); this.pitch = -0.07;
      this.feet = terrain.height(S.x, S.z); this.eye = STAND; this.eyeGoal = STAND; this.pos.y = this.feet + STAND;
      this.vx = this.vy = this.vz = 0; this.grounded = true; this.jumpT = 0; this.dip = 0; this.speedNow = 0;
      this.stride = 0; this.bobK = 0; this.off = new THREE.Vector3();      // décalage de caméra résorbé en douceur
      this.zoom = 0; this._zoomK = 0; this._base = this.cam.fov; this.aim = false;
      this.locked = false; this.dragLook = false; this.dragging = false;   // dragLook : verrou impossible, on regarde en glissant
      this._want = false; this._pending = 0; this._retry = 0; this._retryT = 0; this._raw = true; this._fails = 0; this._byClick = false; this._ever = false;
      this.strolling = false; this._free = false; this._body = null; this._walkS = null;
      this.keys = new Set(); this.cHold = -1;
      this._n = [0, 0, 0]; this._a = [0, 0, 0]; this._b = [0, 0, 0];
      this._listen(); this._place(0);
    }

    /* ================= entrées ================= */
    _listen() {
      const c = this.canvas, live = () => { const s = this.game.state; return s === 'play' || s === 'photo'; };
      this.live = live;
      addEventListener('keydown', e => {
        if (inField(e) || e.ctrlKey || e.metaKey || e.altKey) return;
        const st = this.game.state, k = (e.key || '').toLowerCase();
        if (k === 'escape' && st === 'play' && !this.locked) {              // sans verrou, Échap ne « libère » rien : on ouvre la pause soi-même
          setTimeout(() => { if (this.game.state === 'play' && !this.game.panel && !this.locked && this.game.openPanel) this.game.openPanel('pause'); }, 0); return;
        }
        if (!live()) return;
        if (/^(Space|Arrow)/.test(e.code)) e.preventDefault();
        const first = !this.keys.has(e.code); this.keys.add(e.code); if (k === 'c') this.keys.add('c');
        if (!first || e.repeat) return;
        if (st === 'play') {
          if (!this.locked && !this.dragLook && this._retry <= 0 && /^(Key[WASDF]|Arrow\w+|Space)$/.test(e.code)) this.lock();      // refusé après Échap : la première touche de marche reprend la souris
          if (k === 'f') { this.stroll(!this.strolling); return; }
          if (this.strolling && /^(KeyW|KeyA|KeyS|KeyD|Arrow\w+|Space)$/.test(e.code)) this.stroll(false);
          if (this.strolling && k === 'c') this.stroll(false);
          else if (k === 'c' && !this._free) { this.eyeGoal = this.eyeGoal < (STAND + CROUCH) / 2 ? STAND : CROUCH; this.cHold = 0; }
          if (e.code === 'Space' && !this._free) this.jumpT = 0.14;
        }
      });
      addEventListener('keyup', e => {
        this.keys.delete(e.code); if ((e.key || '').toLowerCase() === 'c') { this.keys.delete('c'); if (this.cHold > 0.34 && !this._free) this.eyeGoal = this.eye; this.cHold = -1; }
      });
      const drop = () => { this.keys.clear(); this.aim = false; this.dragging = false; this.cHold = -1; };
      addEventListener('blur', drop);
      c.addEventListener('contextmenu', e => e.preventDefault());
      c.addEventListener('mousedown', e => {
        if (!live()) return; if (c.focus) c.focus({ preventScroll: true });
        if (e.button === 2) this.aim = true;
        if (!this.locked) {
          if (e.button === 0) this.dragging = true;
          if (this.game.state === 'play' && !this.dragLook) { this._byClick = true; this.lock(); }
        }
      });
      addEventListener('mouseup', e => { if (e.button === 2) this.aim = false; if (e.button === 0) this.dragging = false; });
      addEventListener('mousemove', e => {
        if (!live() || !(this.locked || this.dragging)) return;
        const mx = e.movementX || 0, my = e.movementY || 0; if (Math.abs(mx) > 500 || Math.abs(my) > 500) return;   // saut parasite de certains pilotes
        const s = this.game.settings, k = LOOK * (s.sensitivity || 1) * this._sens * (this.locked ? 1 : 1.5);
        const dy = my * k * (s.invertY ? -1 : 1);
        if (this.strolling) { const w = this._walkS; if (w) { w.ox = clamp(w.ox - mx * k, -1.4, 1.4); w.oy = clamp(w.oy - dy, -0.8, 0.8); w.oT = 2.5; } return; }
        this.yaw -= mx * k; this.pitch = clamp(this.pitch - dy, -1.53, 1.53);
      });
      this._sens = 1;
      document.addEventListener('pointerlockchange', () => {
        const on = document.pointerLockElement === c; this._pending = 0;
        if (on) {
          if (!this._want) { document.exitPointerLock(); return; }        // accordé trop tard : un panneau s'est ouvert entre-temps
          this.locked = true; this._ever = true; this.dragLook = false; this.dragging = false; this._fails = 0; this._retry = 0; this._byClick = false;
        } else if (this.locked) {
          this.locked = false; const lost = this._want; this._want = false; drop();
          if (lost) GG.emit('unlock');                                      // perdu sans qu'on l'ait demandé : Échap, changement de fenêtre
        }
      });
      document.addEventListener('pointerlockerror', () => { this._pending = 0; });
      GG.on('state', (s, old) => this._state(s, old));
    }

    _state(s, old) {
      if (s === 'title') { this._body = this._snap(); this._walkS = null; }
      else if (old === 'title') { this._recall(this._body); this._body = null; this._walkS = null; if (s === 'play') this.game.gfx.fade = 1; }
      if (s === 'photo') this.freeFly = true; else if (old === 'photo') this.freeFly = false;
      if (s !== 'play' && s !== 'photo') { this.keys.clear(); this.aim = false; this.dragging = false; this.vx = this.vz = 0; }
    }

    /* ================= verrou de la souris ================= */
    lock() { this._want = true; this._retry = 2.2; this._retryT = 0.2; this._ask(); }
    unlock() {
      this._want = false; this._retry = 0; this._byClick = false;
      if (document.pointerLockElement === this.canvas) document.exitPointerLock();
    }
    _ask() {
      const c = this.canvas; if (this.locked || this._pending > 0 || !this._want) return;
      if (!c.requestPointerLock) { this._refused(); return; }
      this._pending = 1; const done = () => { this._pending = 0; };
      const fail = e => { this._pending = 0; if (this._raw && e && e.name === 'NotSupportedError') { this._raw = false; this._ask(); } };   // pas de mouvement brut ici : mode ordinaire
      try { const p = this._raw ? c.requestPointerLock({ unadjustedMovement: true }) : c.requestPointerLock(); if (p && p.then) p.then(done, fail); } catch (e) { fail(e); }
    }
    // l'essai est épuisé : on attend un clic ; si les clics échouent aussi, on regarde en glissant
    _refused() { this._retry = 0; if (this._byClick) { this._byClick = false; if (++this._fails >= (this._ever ? 2 : 1)) { this.dragLook = true; GG.emit('toast', 'Le navigateur garde la souris : glissez, bouton enfoncé, pour regarder. Un clic bref utilise l\'outil.', 'info'); } } }
    _lockTick(dt) {
      if (this._pending > 0) this._pending -= dt;                           // ni oui ni non au bout d'une seconde : on réessaie
      if (!this._want || this.locked || this._retry <= 0) return;
      this._retry -= dt; if (this._retry <= 0) { this._refused(); return; }
      if ((this._retryT -= dt) <= 0) { this._retryT = 0.2; this._ask(); }
    }
    // les outils ne réagissent que si la souris commande vraiment le regard
    get armed() { return this.locked || this.dragLook; }

    /* ================= boucle ================= */
    update(dt) {
      const s = this.game.state; dt = Math.min(dt, 0.1); this._lockTick(dt); if (s === 'boot' || dt <= 0) return;
      const x = this.pos.x, z = this.pos.z;
      if (s === 'title') this._stroll(dt, true);
      else if (s === 'play' || s === 'photo') { if (this._free) this._fly(dt); else if (this.strolling) this._stroll(dt, false); else this._walk(dt); }
      const v = Math.hypot(this.pos.x - x, this.pos.z - z) / dt; this.speedNow += (Math.min(v, 9) - this.speedNow) * (1 - Math.exp(-14 * dt));
      this._zoom(dt); this._place(dt);
    }

    _place(dt) {
      const c = this.cam, o = this.off; let up = 0, side = 0, roll = 0; o.multiplyScalar(Math.exp(-(dt || 0) * 3.4));
      if (this.bobK > 0.001 && !this._free) {
        const a = this.stride * Math.PI, k = this.bobK; up = -Math.abs(Math.sin(a)) * 0.03 * k + 0.012 * k; side = Math.cos(a) * 0.011 * k; roll = Math.cos(a) * 0.0022 * k;
      }
      const cy = Math.cos(this.yaw), sy = Math.sin(this.yaw);
      c.position.set(this.pos.x + o.x + cy * side, this.pos.y + o.y + up - this.dip, this.pos.z + o.z - sy * side);
      c.rotation.set(this.pitch, this.yaw, roll, 'YXZ'); c.updateMatrixWorld();
    }

    _zoom(dt) {
      const c = this.cam, on = this.aim && this.live() && !this.strolling, title = this.game.state === 'title';
      this._zoomK += ((on ? 1 : 0) - this._zoomK) * (1 - Math.exp(-9 * dt)); if (!on && this._zoomK < 0.002) this._zoomK = 0; this.zoom = this._zoomK;
      if (this._free && this.zoom === 0) { this._base = c.fov; this._sens = Math.min(1, c.fov / 66); return; }         // en photo, le HUD peut régler la focale
      const base = this._free ? this._base : title ? 50 : this.game.settings.fov || 66, t = Math.tan(base * 0.5 * D2R), t1 = Math.min(t, Math.tan(ZOOM_FOV * 0.5 * D2R));
      const tan = t * Math.pow(t1 / t, this.zoom), fov = 2 * Math.atan(tan) / D2R; this._sens = tan / t;
      if (Math.abs(c.fov - fov) > 0.004) { c.fov = fov; c.updateProjectionMatrix(); }
    }

    /* ================= marche ================= */
    _axes() {
      const K = this.keys, h = k => K.has(k) ? 1 : 0;
      this.ix = Math.max(h('KeyD'), h('ArrowRight')) - Math.max(h('KeyA'), h('ArrowLeft'));
      this.iz = Math.max(h('KeyW'), h('ArrowUp')) - Math.max(h('KeyS'), h('ArrowDown'));
      this.run = K.has('ShiftLeft') || K.has('ShiftRight');
    }
    _walk(dt) {
      this._axes(); if (this.cHold >= 0) this.cHold += dt;
      const p = this.pos, low = clamp01((STAND - this.eye) / (STAND - CROUCH)), depth = Math.max(0, depthAt(p.x, p.z));
      if (this.jumpT > 0) {                                                 // saut ; accroupi, Espace relève d'abord
        this.jumpT -= dt; if (this.eyeGoal < STAND - 0.05) { this.eyeGoal = STAND; this.jumpT = 0; }
        else if (this.grounded && low < 0.3) { this.vy = 3.35 * (1 - 0.5 * clamp01(depth / WADE)); this.grounded = false; this.jumpT = 0; }
      }
      const run = this.run && low < 0.25, max = (run ? 5.1 : lerp(2.35, 0.95, low)) * lerp(1, 0.45, clamp01(depth / WADE));
      const l = Math.hypot(this.ix, this.iz) || 1, sy = Math.sin(this.yaw), cy = Math.cos(this.yaw), back = this.iz < 0 ? 0.8 : 1;
      const wx = (cy * this.ix - sy * this.iz) / l * max * back, wz = (-sy * this.ix - cy * this.iz) / l * max * back;
      const k = 1 - Math.exp(-dt * (this.grounded ? (this.ix || this.iz ? 7.5 : 6) : 1.1)); this.vx += (wx - this.vx) * k; this.vz += (wz - this.vz) * k;
      const v = Math.hypot(this.vx, this.vz), n = Math.max(1, Math.ceil(v * dt / 0.12)), h = dt / n, x0 = p.x, z0 = p.z;
      if (v > 0.002) for (let i = 0; i < n; i++) { p.x += this.vx * h; p.z += this.vz * h; this._collide(); }
      // vertical
      const g = terrain.height(p.x, p.z);
      if (this.grounded) { this.feet += (g - this.feet) * (1 - Math.exp(-15 * dt)); }
      else {
        this.vy -= 9.81 * dt; this.feet += this.vy * dt;
        if (this.feet <= g && this.vy < 0) { this.feet = g; this.dipV = -this.vy * 0.45; this.vy = 0; this.grounded = true; GG.emit('step', this._ground()); }
      }
      this.dipV = (this.dipV || 0) + (-this.dip * 160 - (this.dipV || 0) * 18) * dt; this.dip = clamp(this.dip + this.dipV * dt, -0.02, 0.16); if (calm.matches) this.dip = 0;
      const e = this.eyeGoal - this.eye, rate = 2.6; this.eye += clamp(e * (1 - Math.exp(-6.5 * dt)), -rate * dt, rate * dt);
      p.y = this.feet + this.eye;
      // pas
      const run01 = smooth(2.6, 4.8, v), d = Math.hypot(p.x - x0, p.z - z0), step = lerp(lerp(0.74, 0.5, low), 1.12, run01);
      if (this.grounded && d > 1e-5) { const a = Math.floor(this.stride + 0.5); this.stride += d / step; if (Math.floor(this.stride + 0.5) > a) GG.emit('step', this._ground()); }
      const bob = this.grounded && !calm.matches ? clamp01(d / dt / 2) * lerp(1, 0.4, low) * (1 + 0.5 * run01) : 0; this.bobK += (bob - this.bobK) * (1 - Math.exp(-7 * dt));
      if (this.stride > 1e4) this.stride -= 1e4;
    }
    _ground() { const p = this.pos, w = this.game.world; return depthAt(p.x, p.z) > 0.02 ? 'eau' : w && w.weather && w.weather.snowCover > 0.35 ? 'neige' : 'herbe'; }

    /* --- collisions : clôture, eau profonde, troncs, éléments du décor --- */
    _push(nx, nz, d) { this.pos.x += nx * d; this.pos.z += nz * d; const v = this.vx * nx + this.vz * nz; if (v < 0) { this.vx -= v * nx; this.vz -= v * nz; } }
    _collide() {
      const p = this.pos; this._trunks(RADIUS); this._props(RADIUS);
      for (let i = 0; i < 3; i++) { const q = depthAt(p.x, p.z) - WADE; if (q <= 0) break; this._shore(q); }
      if (p.x > LIMIT) this._push(-1, 0, p.x - LIMIT); else if (p.x < -LIMIT) this._push(1, 0, -LIMIT - p.x);
      if (p.z > LIMIT) this._push(0, -1, p.z - LIMIT); else if (p.z < -LIMIT) this._push(0, 1, -LIMIT - p.z);
    }
    // rochers, banc, ruches : { x, z, r, h? }
    _props(extra) {
      const p = this.pos, L = (this.game.terrain && this.game.terrain.props) || (GG.decor && GG.decor.props); if (!L) return;
      for (let i = 0; i < L.length; i++) {
        const o = L[i], dx = p.x - o.x, dz = p.z - o.z, R = (o.r || 0.3) + extra, d2 = dx * dx + dz * dz; if (d2 >= R * R) continue;
        if (o.h !== undefined && this.feet > terrain.height(o.x, o.z) + o.h - 0.05) continue;       // on a sauté par-dessus
        const d = Math.sqrt(d2) || 1e-3; this._push(dx / d, dz / d, R - d);
      }
    }
    // repousse vers la rive, le long de la plus grande pente du fond
    _shore(excess) {
      const p = this.pos, e = 0.12, gx = (terrain.height(p.x + e, p.z) - terrain.height(p.x - e, p.z)) / (2 * e), gz = (terrain.height(p.x, p.z + e) - terrain.height(p.x, p.z - e)) / (2 * e), g = Math.hypot(gx, gz);
      if (g < 0.03) { const dx = p.x - CFG.POND.x || 0.01, dz = p.z - CFG.POND.z || 0.01, d = Math.hypot(dx, dz); this._push(dx / d, dz / d, 0.1); }
      else this._push(gx / g, gz / g, Math.min(0.12, excess / g + 0.001));
    }
    // cylindres verticaux contre tronçons courbes de plus de 4 cm de rayon, à hauteur de corps
    _trunks(R) {
      const p = this.pos, trees = this.game.world.trees, lo = p.y - this.eye + 0.12, hi = p.y + 0.08, a = this._a, b = this._b; let hit = false;
      for (let i = 0; i < trees.length; i++) {
        const t = trees[i], dx = p.x - t.cx, dz = p.z - t.cz, c = t.crown + 1; if (dx * dx + dz * dz > c * c || t.lean > 0.05 || t.sink > 0.05 || t.gone) continue;
        const segs = t.segs;
        for (let j = 0; j < segs.length; j++) {
          const s = segs[j]; if (s.r0 < 0.04) continue; const y0 = Math.min(s.p0[1], s.p1[1]), y1 = Math.max(s.p0[1], s.p1[1]); if (y0 - s.r0 > hi || y1 + s.r0 < lo) continue;
          const mx = p.x - (s.p0[0] + s.p1[0]) * 0.5, mz = p.z - (s.p0[2] + s.p1[2]) * 0.5, m = s.len * 0.65 + s.r0 + R; if (mx * mx + mz * mz > m * m) continue;
          const n = 4; GG.curvePoint(s, 0, a);
          for (let q = 1; q <= n; q++) {
            GG.curvePoint(s, q / n, b); let u0 = 0, u1 = 1; const ey = b[1] - a[1];
            if (Math.abs(ey) > 1e-4) { const ua = (lo - a[1]) / ey, ub = (hi - a[1]) / ey; u0 = clamp01(Math.min(ua, ub)); u1 = clamp01(Math.max(ua, ub)); } else if (a[1] < lo || a[1] > hi) u1 = -1;
            if (u1 > u0) {
              const ex = b[0] - a[0], ez = b[2] - a[2], l2 = ex * ex + ez * ez || 1e-9, u = clamp(((p.x - a[0]) * ex + (p.z - a[2]) * ez) / l2, u0, u1), nx = p.x - a[0] - ex * u, nz = p.z - a[2] - ez * u;
              const r = lerp(s.r0, s.r1, (q - 1 + u) / n) + R, d = Math.hypot(nx, nz); if (d < r) { if (d > 1e-4) this._push(nx / d, nz / d, r - d); else this._push(1, 0, r); hit = true; }
            }
            a[0] = b[0]; a[1] = b[1]; a[2] = b[2];
          }
        }
      }
      return hit;
    }

    /* ================= vol libre (mode photo) ================= */
    get freeFly() { return this._free; }
    set freeFly(v) {
      v = !!v; if (v === this._free) return;
      if (v) { this._body = this._snap(); this._base = this.cam.fov; this.strolling = false; this.pos.copy(this.cam.position); this.off.set(0, 0, 0); this.dip = 0; this.bobK = 0; }
      this._free = v; this.vx = this.vy = this.vz = 0; if (!v) { this._recall(this._body); this._body = null; }
    }
    _fly(dt) {
      this._axes(); const p = this.pos, K = this.keys, up = (K.has('Space') ? 1 : 0) - (K.has('c') ? 1 : 0), cp = Math.cos(this.pitch), sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
      let x = cy * this.ix - sy * cp * this.iz, y = Math.sin(this.pitch) * this.iz + up, z = -sy * this.ix - cy * cp * this.iz; const l = Math.max(1, Math.hypot(x, y, z)), v = (this.run ? 7 : 2.4) * Math.max(0.2, this._sens), k = 1 - Math.exp(-4 * dt);
      this.vx += (x / l * v - this.vx) * k; this.vy += (y / l * v - this.vy) * k; this.vz += (z / l * v - this.vz) * k;
      p.x = clamp(p.x + this.vx * dt, -64, 64); p.z = clamp(p.z + this.vz * dt, -64, 64); const g = terrain.surface(p.x, p.z) + 0.12; p.y = clamp(p.y + this.vy * dt, g, g + 42);
    }

    /* ================= promenade contemplative =================
       On choisit un sujet (fleur ouverte, arbre, branche mutante, mare), un point de vue autour de lui, on s'y rend sans hâte,
       on tourne lentement autour, puis on repart. Position : vitesse amortie. Regard : ressort critique. */
    stroll(on) {
      on = !!on; if (on === this.strolling || (on && (this.game.state !== 'play' || this._free))) return;
      this.strolling = on;
      if (on) { this._walkS = null; this.aim = false; this.bobK = 0; GG.emit('toast', 'Promenade : une touche de déplacement vous rend la main', 'info'); }
      else this._land();
      GG.emit('stroll', on);
    }
    // fin de promenade : le corps reprend pied là où se trouvait la caméra, sans à-coup
    _land() {
      const p = this.pos, c = this.cam.position, h = c.y - terrain.height(c.x, c.z);
      const x = c.x, y = c.y, z = c.z; p.x = clamp(x, -LIMIT, LIMIT); p.z = clamp(z, -LIMIT, LIMIT); this.vx = this.vy = this.vz = 0; this.dip = 0; this.dipV = 0;
      if (this._walkS) { this.pitch = clamp(this.cam.rotation.x, -1.5, 1.5); }
      for (let i = 0; i < 260 && depthAt(p.x, p.z) > WADE; i++) this._shore(1);
      this.eye = clamp(h, CROUCH, STAND); this.eyeGoal = STAND; this.feet = terrain.height(p.x, p.z); p.y = this.feet + this.eye; for (let i = 0; i < 6 && this._trunks(RADIUS); i++);
      this.off.set(x - p.x, y - p.y, z - p.z); this.grounded = true; this._walkS = null;
    }

    _stroll(dt, title) {
      const p = this.pos; let w = this._walkS;
      if (!w) {
        w = this._walkS = { title, t: 0, phase: 'go', goal: null, seen: [], vx: this.vx, vy: 0, vz: this.vz, yv: 0, pv: 0, yaw: this.yaw, pitch: this.pitch, ox: 0, oy: 0, oT: 0, h: this.eye, hv: 0, turn: 0, lx: 0, ly: 0, lz: 0, side: rnd() < 0.5 ? -1 : 1, ph: rnd() * 9 };
        this._next(w);
        if (title) {                                                        // on commence déjà près du premier sujet
          const g = w.goal, a = g.ang + 0.5 * w.side, d = g.d + 3.4; p.x = g.s[0] + Math.cos(a) * d; p.z = g.s[2] + Math.sin(a) * d; w.h = lerp(g.h, 1.3, 0.5); p.y = terrain.surface(p.x, p.z) + w.h;
          w.yaw = Math.atan2(p.x - g.s[0], p.z - g.s[2]); w.pitch = Math.atan2(g.s[1] - p.y, Math.hypot(g.s[0] - p.x, g.s[2] - p.z)); w.vx = w.vz = 0;
        }
      }
      w.t += dt; w.ph += dt; const g = w.goal, vmax = (title ? 0.55 : 0.95) * (calm.matches ? 0.5 : 1);
      if (w.phase === 'stay') { g.ang += g.spin * dt; if (w.t > g.stay) { this._next(w); return this._stroll(dt, title); } }
      const ex = g.s[0] + Math.cos(g.ang) * g.d, ez = g.s[2] + Math.sin(g.ang) * g.d, dx = ex - p.x, dz = ez - p.z, dist = Math.hypot(dx, dz) || 1e-4;
      if (w.phase === 'go') {
        if (dist < g.near || w.t > 55) { w.phase = 'stay'; w.t = 0; }
        else if (dist < w.best - 0.15) { w.best = dist; w.still = 0; }
        else if ((w.still += dt) > 4.5) { w.still = 0; w.best = dist; w.turn = -w.turn; if (++w.tries > 2) { this._next(w); return this._stroll(dt, title); } }    // on n'avance plus : l'autre côté, puis un autre sujet
      }
      // allure : arrivée très progressive ; troncs et rochers se contournent tous du même côté, sinon on se coince entre deux
      const v = Math.min(vmax, dist * 0.42), k = 1 - Math.exp(-dt * 1.3), props = (this.game.terrain && this.game.terrain.props) || NONE, trees = this.game.world.trees; let tx = dx / dist * v, tz = dz / dist * v, free = true;
      for (let i = trees.length + props.length; i--;) {
        const t = i < trees.length ? trees[i] : null, o = t || props[i - trees.length]; if (t && (t.gone || !t.segs.length || t.height < 0.8)) continue;
        const qx = p.x - o.x, qz = p.z - o.z, q = Math.hypot(qx, qz), R = (t ? t.trunkRadius : o.r || 0.3) + 1.25; if (q > R) continue;
        if (!w.turn) w.turn = qx * dz - qz * dx > 0 ? 1 : -1; free = false; const f = (R - q) / 1.25 * 1.5 * vmax / (q || 1); tx += (qx - qz * w.turn) * f; tz += (qz + qx * w.turn) * f;
      }
      if (free) w.turn = 0; const tv = Math.hypot(tx, tz); if (tv > vmax) { tx *= vmax / tv; tz *= vmax / tv; }
      w.vx += (tx - w.vx) * k; w.vz += (tz - w.vz) * k; p.x = clamp(p.x + w.vx * dt, -49.4, 49.4); p.z = clamp(p.z + w.vz * dt, -49.4, 49.4);
      // hauteur : croisière propre à chaque trajet, puis celle du point de vue
      const near = 1 - smooth(1.2, 5, dist), want = lerp(g.cruise, g.h, near), hh = want + (calm.matches ? 0 : 0.03 * Math.sin(w.ph * 0.7)); w.hv += ((hh - w.h) * 1.1 - 2.1 * w.hv) * dt; w.h += w.hv * dt;       // ressort amorti : jamais d'à-coup
      const sy = terrain.surface(p.x, p.z); w.sy = w.sy === undefined ? sy : w.sy + (sy - w.sy) * (1 - Math.exp(-dt * 3)); p.y = Math.max(w.sy + w.h, sy + 0.2);
      this.eye = clamp(p.y - terrain.height(p.x, p.z), CROUCH, STAND); const cx = p.x, cz = p.z; this._trunks(0.3); this._props(0.25); this.feet = p.y - this.eye;
      if (p.x !== cx || p.z !== cz) { this.off.x += cx - p.x; this.off.z += cz - p.z; w.vx = clamp(w.vx + (p.x - cx) / dt, -vmax, vmax); w.vz = clamp(w.vz + (p.z - cz) / dt, -vmax, vmax); }   // le contact s'amortit au lieu de cogner
      // regard : devant soi en chemin, puis vers le sujet
      const sp = Math.hypot(w.vx, w.vz), look = smooth(11, 3.2, Math.hypot(g.s[0] - p.x, g.s[2] - p.z) - g.d * 0.4), wob = calm.matches ? 0 : 1 - look;
      const lx = g.s[0] - p.x, ly = g.s[1] - p.y, lz = g.s[2] - p.z, yS = Math.atan2(-lx, -lz), pS = Math.atan2(ly, Math.hypot(lx, lz)), yA = sp > 0.05 ? Math.atan2(-w.vx, -w.vz) : yS;
      const wrap = a => a - TAU * Math.round(a / TAU), yT = w.yaw + wrap(yA - w.yaw) + wrap(yS - yA) * look + wob * 0.32 * Math.sin(w.ph * 0.23 + 1), pT = lerp(-0.09, pS, look) + wob * 0.06 * Math.sin(w.ph * 0.31);
      const f = title ? 0.95 : 1.25; w.yv += ((yT - w.yaw) * f * f - 2 * f * w.yv) * dt; w.pv += ((pT - w.pitch) * f * f - 2 * f * w.pv) * dt; w.yv = clamp(w.yv, -0.7, 0.7); w.yaw += w.yv * dt; w.pitch += w.pv * dt;
      if ((w.oT -= dt) < 0) { const q = Math.exp(-dt * 0.8); w.ox *= q; w.oy *= q; }                    // coup d'œil du joueur, qui s'efface doucement
      this.yaw = w.yaw + w.ox; this.pitch = clamp(w.pitch + w.oy, -1.4, 1.4); this.bobK = 0; this.vx = w.vx; this.vz = w.vz;
    }

    // choisit le prochain sujet et son point de vue
    _next(w) {
      const W = this.game.world, p = this.pos, y = W.yearFrac, C = [], far = w.title && !w.goal ? 70 : 30, sun = this.game.gfx.u.uSunDir.value;
      const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw), last = w.goal ? w.goal.type : '';
      const add = (type, id, s, d, h, score, extra) => {
        const dx = s[0] - p.x, dz = s[2] - p.z, L = Math.hypot(dx, dz); if (L > far || L < 1.2 || w.seen.includes(id)) return;
        score += 0.25 * (dx * fx + dz * fz) / L - Math.abs(L - 11) * 0.022 - (type === last ? 0.55 : 0) + rnd() * 0.5; C.push({ type, id, s: s.slice(), d, h, score, stay: 7, spin: 0.045, near: 0.6, ...extra });
      };
      const H = W.herbs; for (let i = 0; i < 90 && H.length; i++) {
        const h = H[Math.floor(rnd() * H.length)]; if (!h.blooming || Math.abs(h.x - p.x) > far || Math.abs(h.z - p.z) > far) continue;
        const s = h.headPos(0), size = h.ph.flowerSize, tall = s[1] - h.y; add('fleur', h.id, s, 0.42 + size * 6 + tall * 0.35 + 0.35 * rnd(), clamp(tall + 0.08 + 0.22 * rnd(), 0.28, 1.6), 0.55 + size * 4 + h.ph.petalC * 1.2 + (h.ph.glow > 0.2 ? 0.8 * this.game.gfx.u.uNight.value : 0), { spin: 0.05 + 0.05 * rnd(), near: 0.3, stay: 7 + 3 * rnd() });
      }
      for (const t of W.trees) {
        if (t.gone || t.height < 1.5) continue; const m = t.segs[t.segs.length >> 1], b = t.dead ? 0 : GG.bloomCurve(y, m.ph.bloomDate, m.ph.bloomLength), s = [t.cx, t.y + t.height * 0.58, t.cz], d = clamp(t.height * 1.05 + t.crown * 0.6, 3.5, 13);
        add('arbre', t.id, s, d, 0.9 + rnd() * 0.9, 0.25 + b * 1.1 + (t.dead ? -0.5 : 0) + t.autumn * (1 - t.fall) * 0.9, { near: 1.6, spin: 0.03, stay: 8 + 3 * rnd() });
        if (t.height > 4 && t.leaf > 0.3) add('voûte', 'v' + t.id, [t.cx, t.y + t.height * 0.8, t.cz], Math.max(1.3, t.crown * 0.6), 1.1, 0.2 + b * 0.6, { near: 0.7, spin: 0.05, stay: 7 });
        for (let q = 0; q < 6; q++) { const g = t.segs[Math.floor(rnd() * t.segs.length)]; if (g.genome.origin && g.parent && g.parent.genome !== g.genome && g.p1[1] - t.y > 0.7 && g.p1[1] - t.y < 4.6) { add('mutation', 's' + g.id, g.p1, 1.5 + rnd(), clamp(g.p1[1] - t.y - 0.35, 0.8, 2.6), 0.95 + (g.leafy > 0 ? 0.25 : 0), { near: 0.5, stay: 7 }); break; } }
      }
      add('mare', 'mare', [CFG.POND.x, terrain.waterLevel, CFG.POND.z], CFG.POND.r * (1.2 + 0.2 * rnd()), 0.5 + 0.8 * rnd(), 0.9, { near: 1.2, spin: 0.035, stay: 10 });
      if (!C.length) { const a = rnd() * TAU, x = clamp(p.x + Math.cos(a) * 9, -40, 40), z = clamp(p.z + Math.sin(a) * 9, -40, 40); C.push({ type: 'pré', id: '', s: [x, terrain.surface(x, z) + 0.9, z], d: 3, h: 1.2, score: 0, stay: 5, spin: 0.05, near: 0.8 }); }
      C.sort((a, b) => b.score - a.score); let best = null, bs = 1e9;
      // quelques angles par sujet : on garde celui dont le chemin et la vue sont les plus dégagés, avec un faible pour le contre-jour
      for (let i = 0; i < Math.min(5, C.length); i++) for (let j = 0; j < 4; j++) {
        const c = C[i], a = Math.atan2(p.z - c.s[2], p.x - c.s[0]) + (rnd() - 0.5) * (j ? 2.4 : 0.8), ex = c.s[0] + Math.cos(a) * c.d, ez = c.s[2] + Math.sin(a) * c.d; if (Math.abs(ex) > 48.6 || Math.abs(ez) > 48.6) continue;
        const ey = terrain.surface(ex, ez) + c.h; let k = -c.score - 0.3 * (-Math.cos(a) * sun.x - Math.sin(a) * sun.z);
        for (let q = 1; q <= 9; q++) { const u = q / 9; k += this._clutter(lerp(p.x, ex, u), lerp(p.y, ey, u), lerp(p.z, ez, u), 0.55) * (q === 9 ? 2.5 : 0.6); }
        for (const o of (this.game.terrain && this.game.terrain.props) || NONE) if (Math.hypot(ex - o.x, ez - o.z) < (o.r || 0.3) + 0.5) k += 1.5;
        if (c.type === 'fleur') for (let q = 1; q <= 2; q++) k += this._clutter(lerp(ex, c.s[0], q / 3), lerp(ey, c.s[1], q / 3), lerp(ez, c.s[2], q / 3), 0.25);
        if (k < bs) { bs = k; best = c; best.ang = a; }
      }
      best = best || Object.assign(C[0], { ang: rnd() * TAU }); best.spin *= rnd() < 0.5 ? -1 : 1; best.cruise = [0.8, 1.15, 1.5][Math.floor(rnd() * 3)];
      w.goal = best; w.phase = 'go'; w.t = 0; w.best = 1e9; w.still = w.tries = 0; w.seen.push(best.id); if (w.seen.length > 7) w.seen.shift();
    }
    // encombrement de branches autour d'un point, 0..~1
    _clutter(x, y, z, r) {
      let k = 0; for (const t of this.game.world.trees) {
        const dx = x - t.cx, dz = z - t.cz, c = t.crown + r; if (dx * dx + dz * dz > c * c || y > t.y + t.height + r) continue;
        for (const s of t.segs) { const a = (s.p0[0] + s.p1[0]) / 2 - x, b = (s.p0[1] + s.p1[1]) / 2 - y, e = (s.p0[2] + s.p1[2]) / 2 - z, R = r + s.len * 0.45; if (a * a + b * b + e * e < R * R) { k += 0.25; if (k >= 1.5) return k; } }
      }
      return k;
    }

    /* ================= sauvegarde ================= */
    _snap() { return { x: this.pos.x, z: this.pos.z, yaw: this.yaw, pitch: this.pitch, eye: this.eyeGoal }; }
    _recall(o) {
      if (!o) return; const p = this.pos; p.x = clamp(+o.x || 0, -LIMIT, LIMIT); p.z = clamp(+o.z || 0, -LIMIT, LIMIT); this.yaw = +o.yaw || 0; this.pitch = clamp(+o.pitch || 0, -1.5, 1.5);
      this.eye = this.eyeGoal = clamp(+o.eye || STAND, CROUCH, STAND); this.vx = this.vy = this.vz = 0; this.grounded = true; this.dip = 0; this.bobK = 0; this.off.set(0, 0, 0);
      for (let i = 0; i < 260 && depthAt(p.x, p.z) > WADE; i++) this._shore(1);
      this.feet = terrain.height(p.x, p.z); p.y = this.feet + this.eye; for (let i = 0; i < 8 && this._trunks(RADIUS); i++);
    }
    serialize() { const o = this._body && (this.game.state === 'title' || this._free) ? this._body : this._snap(), f = v => +v.toFixed(3); return { x: f(o.x), z: f(o.z), yaw: f(o.yaw), pitch: f(o.pitch), eye: f(o.eye) }; }
    restore(o) { if (!o) return; if (this.game.state === 'title') this._body = Object.assign(this._snap(), o); else this._recall(o); this._place(0); }
  }
  GG.Player = Player;
})(globalThis.GG);
