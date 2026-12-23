/* Genetic Garden — assemblage : chargement, boucle, états de jeu, réglages, sauvegarde. */
'use strict';
(function (GG) {
  const SAVE = 'genetic-garden:pre', SET = 'genetic-garden:reglages';
  const params = new URLSearchParams(location.search);
  const DEFAULTS = { quality: 'haute', volume: 0.7, music: 0.5, sensitivity: 1, invertY: false, fov: 66, dayCycle: true, autosave: true, hints: true };
  const pause = () => new Promise(r => { const c = new MessageChannel(); c.port1.onmessage = r; c.port2.postMessage(0); });   // rend la main même onglet caché

  class Game {
    constructor() {
      this.state = 'boot';          // boot | title | play | menu (panneau ouvert) | photo
      this.panel = null;
      this.settings = Object.assign({}, DEFAULTS, this._read(SET) || {});
      this.uiVisible = true; this.last = 0; this.fps = 60; this.slow = 0; this.saveT = 0; this.errors = 0;
    }
    _read(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } }
    saveSettings() { try { localStorage.setItem(SET, JSON.stringify(this.settings)); } catch (e) { /* stockage indisponible */ } GG.emit('settings', this.settings); }
    get hasSave() { try { return !!localStorage.getItem(SAVE); } catch (e) { return false; } }

    async boot() {
      const msg = document.getElementById('bootmsg'), bar = document.getElementById('bootbar'), step = async (t, k) => { msg.textContent = t; bar.style.width = Math.round(k * 100) + '%'; await pause(); await pause(); };
      try {
        await step('On accorde la lumière…', 0.05);
        this.gfx = new GG.Gfx(document.getElementById('view')); this.gfx.setQuality(this.settings.quality);
        await this._makeWorld(params.has('neuf') ? null : this._read(SAVE), step);
        if (params.has('neuf') && !params.has('manuel')) { try { history.replaceState(null, '', location.pathname); } catch (e) { /* adresse inchangée */ } }   // recharger la page doit reprendre ce pré, pas en créer un autre
        await step('Le ciel se lève…', 0.72); this.sky = new GG.Sky(this);
        await step("L'herbe pousse…", 0.76); this.terrain = new GG.TerrainGfx(this);
        await step('Les arbres déplient leurs branches…', 0.82); this.trees = new GG.TreesGfx(this);
        await step('Les fleurs s\'ouvrent…', 0.88); this.herbs = new GG.HerbsGfx(this);
        await step('Les abeilles arrivent…', 0.92); this.fauna = new GG.Fauna(this); this.sound = new GG.Sound(this);
        this.player = new GG.Player(this); this.tools = new GG.Tools(this); this.journal = new GG.Journal(this); this.carnet = new GG.Carnet(this); this.hud = new GG.Hud(this);
        if (this._saved) this._restoreExtras(this._saved); else this.player.restore(this._viewpoint());
        await step('Les outils se rangent…', 0.97); this._warm();
        await step('Voilà.', 1); this.applySettings(); addEventListener('resize', () => this.gfx.resize());
        this.gfx.renderer.domElement.addEventListener('webglcontextlost', e => { e.preventDefault(); this.save(); this.ready = false; const b = document.getElementById('boot'); msg.textContent = 'La carte graphique a interrompu l\'affichage. Rechargez la page : votre pré est sauvegardé.'; bar.parentElement.style.display = 'none'; b.classList.remove('done'); b.style.display = ''; });
        document.addEventListener('visibilitychange', () => { this.last = 0; if (document.hidden && this.settings.autosave && this.state !== 'boot') this.save(); });
        addEventListener('beforeunload', () => { if (this.settings.autosave && this.state !== 'boot') this.save(); });
        GG.on('unlock', () => { if (this.state === 'play') this.openPanel('pause'); });       // Échap libère la souris : on ouvre la pause
        addEventListener('keydown', e => { if (e.key === 'Escape' && this.panel) { e.preventDefault(); this.closePanel(); } });
        this.setState('title'); this.frame(0.016); document.getElementById('boot').classList.add('done'); this.ready = true;
        const loop = t => { requestAnimationFrame(loop); const dt = this.last ? Math.min(0.1, Math.max(0, (t - this.last) / 1000)) : 0.016; this.last = t; this.frame(dt); this._pace(dt); };
        if (!params.has('manuel')) requestAnimationFrame(loop);
      } catch (e) { console.error(e); msg.textContent = 'Le pré n\'a pas pu s\'ouvrir : ' + (e && e.message || e) + ' (WebGL 2 est nécessaire)'; bar.parentElement.style.display = 'none'; }
    }
    // prépare d'avance les shaders des objets encore cachés (outils, pluie, neige, flou…) : sans cela l'image se fige à leur première apparition
    _warm() {
      const g = this.gfx, r = g.renderer, cs = g.casters; if (this.tools.hands) this.tools.hands.prepare();
      r.compile(g.scene, g.camera); for (const c of cs) { c.mat = c.mesh.material; c.mesh.material = c.depthMat; } r.compile(g.scene, g.camA); for (const c of cs) c.mesh.material = c.mat;
      g.fsQuad.material = g.mDof; r.compile(g.fsScene, g.fsCam);
    }
    async _makeWorld(saved, step) {
      this._saved = null;
      if (saved && saved.v === 1) { try { await step('Le pré se souvient…', 0.3); this.world = GG.World.deserialize(saved.world); this._saved = saved; return; } catch (e) { console.warn('sauvegarde illisible', e); } }
      const seed = params.has('graine') ? +params.get('graine') || 1 : (Math.random() * 1e9) >>> 0;
      this.world = new GG.World({ seed }); const years = params.has('ans') ? +params.get('ans') : 16;
      await this.world.prewarm(years, async k => step('Seize printemps passent sur le pré…', 0.08 + 0.62 * k));
    }
    // premier regard sur un pré neuf : on cherche l'endroit le plus fleuri, avec du champ devant soi et si possible la mare au loin
    _viewpoint() {
      const w = this.world, P = GG.CFG.POND, T = GG.terrain, out = { x: GG.CFG.SPAWN.x, z: GG.CFG.SPAWN.z, yaw: 0.9, pitch: -0.13 }; let best = -1;
      for (let x = -38; x <= 38; x += 4) for (let z = -38; z <= 38; z += 4) {
        if (T.pondDist(x, z) < 1.25) continue; let shut = false; w.treesNear(x, z, 2.4, () => { shut = true; }); if (shut) continue;
        const fl = [], tr = []; w.herbsNear(x, z, 12, h => { if (h.open > 0.35 && h.wilt < 0.5 && !h.dying) fl.push(h); }); if (fl.length < 12) continue; w.treesNear(x, z, 9, t => { if (t.height > 1) tr.push(t); });
        const px = P.x - x, pz = P.z - z, pl = Math.hypot(px, pz), cl = Math.hypot(x, z) || 1;
        for (let k = 0; k < 16; k++) {
          const yaw = k * Math.PI / 8, fx = -Math.sin(yaw), fz = -Math.cos(yaw); let s = 0;
          for (const h of fl) { const dx = h.x - x, dz = h.z - z, d = Math.hypot(dx, dz); if (d > 1.1 && (dx * fx + dz * fz) / d > 0.8) s += (0.5 + h._show) / (1 + d * d / 18); }
          for (const t of tr) { const dx = t.x - x, dz = t.z - z, d = Math.hypot(dx, dz); if ((dx * fx + dz * fz) / d > 0.85) s *= 0.72; }
          s *= 1 + 0.3 * GG.smooth(0.8, 0.97, (px * fx + pz * fz) / pl) * GG.smooth(8, 14, pl) - 0.25 * (x * fx + z * fz) / cl * GG.smooth(10, 38, cl);
          if (s > best) { best = s; out.x = x; out.z = z; out.yaw = yaw; }
        }
      }
      return out;
    }
    _restoreExtras(s) { try { if (s.player) this.player.restore(s.player); if (s.tools) this.tools.restore(s.tools); if (s.journal) this.journal.restore(s.journal); if (s.sky) this.sky.restore(s.sky); } catch (e) { console.warn(e); } }
    save() {
      if (!this.ready || this.state === 'boot' || (params.has('manuel') && !params.has('garder'))) return false;
      try { localStorage.setItem(SAVE, JSON.stringify({ v: 1, at: Date.now(), world: this.world.serialize(), player: this.player.serialize(), tools: this.tools.serialize(), journal: this.journal.serialize(), sky: this.sky.serialize() })); this.saveT = 0; GG.emit('saved'); return true; }
      catch (e) { if (!this._warned) { this._warned = true; console.warn('Sauvegarde impossible', e); GG.emit('toast', 'Sauvegarde impossible : stockage plein ou bloqué'); } return false; }
    }
    // nouveau pré : on efface la sauvegarde et on recharge proprement
    newGarden(seed) { this.state = 'boot'; this.ready = false; try { localStorage.removeItem(SAVE); } catch (e) { /* rien */ } location.search = '?neuf' + (seed ? '&graine=' + seed : ''); }

    /* Un seul panneau à la fois : 'pause', 'carnet' ou 'fiche'. Chaque interface écoute l'événement 'panel' (nouveau, ancien) pour s'afficher ou se cacher. */
    openPanel(name) { const old = this.panel; if (old === name) return; this.panel = name; this.setState('menu'); this.player.unlock(); GG.emit('panel', name, old); }
    closePanel() { const old = this.panel; if (!old) return; this.panel = null; GG.emit('panel', null, old); this.setState('play'); this.player.lock(); }
    enter() { this.panel = null; this.setState('play'); this.player.lock(); }     // depuis l'écran titre
    setState(s) { const old = this.state; if (old === s) return; this.state = s; GG.emit('state', s, old); }
    applySettings() {
      const s = this.settings; if (this.gfx.quality.name !== s.quality) { this.gfx.setQuality(s.quality); if (this.ready) s.chosen = true; }       // un choix du joueur n'est jamais corrigé d'office
      this.gfx.camera.fov = s.fov; this.gfx.camera.updateProjectionMatrix(); this.sky.locked = !s.dayCycle; this.saveSettings();
    }
    // machine trop juste : après une dizaine de secondes sous 30 images par seconde, on allège d'un cran, tant que le joueur n'a rien choisi
    _pace(dt) {
      const Q = ['basse', 'moyenne', 'haute', 'ultra'], s = this.settings, i = Q.indexOf(s.quality); if (s.chosen || i <= 0 || document.hidden || this.state === 'menu') { this.slow = 0; return; }
      this.slow = Math.max(0, this.slow + (dt > 1 / 30 ? dt : -2 * dt)); if (this.slow < 10) return;
      this.slow = 0; s.quality = Q[i - 1]; this.gfx.setQuality(s.quality); this.saveSettings(); GG.emit('toast', 'Image allégée pour rester fluide. La qualité se règle dans la pause.', 'info');
    }
    // appelle un module sans qu'une erreur isolée n'arrête le jeu
    _run(name, dt) { const m = this[name]; if (!m || !m.update) return; try { m.update(dt); } catch (e) { if (this.errors++ < 8) console.error('[' + name + ']', e); } }
    frame(dt) {
      this.fps = GG.lerp(this.fps, 1 / Math.max(dt, 0.001), 0.05); const g = this.gfx, w = this.world;
      this._run('player', dt);                                   // place la caméra
      const frozen = this.state === 'menu' && this.carnet && this.carnet.pausesWorld; if (this.state !== 'boot') this._run('world', frozen ? 0 : dt); if (this.sky) this.sky.locked = frozen || !this.settings.dayCycle;
      g.u.uYear.value = w.yearFrac; const ww = w.weather, wd = g.u.uWind.value; wd.x = Math.cos(ww.windDir); wd.y = Math.sin(ww.windDir); wd.z = ww.wind; const adv = dt * (0.8 + 5 * ww.wind); wd.w += adv; g.u.uWindOff.value.x += wd.x * adv; g.u.uWindOff.value.y += wd.y * adv;
      g.u.uWet.value = ww.wetness; g.u.uSnow.value = ww.snowCover;
      for (const m of ['sky', 'terrain', 'trees', 'herbs', 'fauna', 'tools', 'journal', 'carnet', 'hud', 'sound']) this._run(m, dt);
      if (g.fade > 0 && this.state !== 'boot') g.fade = Math.max(0, g.fade - dt / 1.6);
      g.render(dt);
      if (this.settings.autosave && this.state === 'play' && (this.saveT += dt) > 85) {      // l'écriture fige l'image une cinquantaine de millisecondes : on la prépare, puis on attend que le regard se pose
        const c = g.camera, m = this._pose || (this._pose = { q: c.quaternion.clone(), p: c.position.clone(), t: 0 }); m.t = m.q.angleTo(c.quaternion) < 1e-3 && m.p.distanceTo(c.position) < 2e-3 ? m.t + dt : 0; m.q.copy(c.quaternion); m.p.copy(c.position);
        if ((w.foresee() && m.t > 0.3) || this.saveT > 130) this.save();
      }
    }
  }
  GG.Game = Game;
  const game = GG.game = new Game(); game.boot();
})(globalThis.GG);
