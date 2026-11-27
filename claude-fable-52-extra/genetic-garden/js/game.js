'use strict';
// Boucle de jeu : promeneur en vue subjective, outils, entrées
(function (GG) {
  const $ = id => document.getElementById(id), UI = GG.UI, A = GG.audio, HALF = GG.HALF;
  const TOOLS = [
    { k: 'loupe', n: 'Loupe', i: '🔍', r: 40, h: '<b>Clic</b> : épingler la fiche génétique du tronçon visé · <b>B</b> : remonter au tronçon parent' },
    { k: 'secateur', n: 'Sécateur', i: '✂️', r: 7, h: '<b>Clic</b> : couper le tronçon visé (à la base : abattre la plante)' },
    { k: 'pinceau', n: 'Pinceau', i: '🖌️', r: 7, h: '<b>Clic</b> sur une fleur ouverte : prélever son pollen, puis le déposer sur une autre' },
    { k: 'graines', n: 'Graines', i: '🌰', r: 9, h: '<b>Clic</b> sur une plante : récolter graine ou bouture · <b>clic au sol</b> : semer · <b>X</b> : autre graine' },
    { k: 'arrosoir', n: 'Arrosoir', i: '💧', r: 9, h: '<b>Maintenir le clic</b> : arroser — la croissance s\'accélère' },
    { k: 'mutagene', n: 'Mutagène', i: '☢️', r: 14, h: '<b>Clic</b> : provoquer des mutations dans l\'ADN du tronçon visé' }
  ];
  const SPEEDS = [0, 1, 3, 10, 30, 100];
  const G = GG.game = { speed: 1, si: 1, dayT: .37, geneView: false, tool: 0, sel: null, pollen: null, bag: { type: 'sauvage', kind: 0 }, env: null, started: false };
  let world, R, canvas, last = 0, keys = {}, yaw = 0, pitch = -.06, pos = [0, 0, 44], vy = 0, ground = true, crouch = false, eye = 1.7;
  let locked = false, mdown = false, dragged = 0, hit = null, eyeFix = 0, noLockT = 0, lockFails = 0, pendingLock = false, uiT = 0, showStats = false, showHelp = false, tReal = 0, waterT = 0, bob = 0;

  function fail(msg) { const e = $('err'); e.style.display = 'flex'; e.textContent = msg; }
  function resize() { const d = Math.min(window.devicePixelRatio || 1, 1.5); canvas.width = Math.round(canvas.clientWidth * d); canvas.height = Math.round(canvas.clientHeight * d); }
  function setTool(i) { G.tool = (i + TOOLS.length) % TOOLS.length; UI.tool(G.tool); A.blip('tick'); hintLine(); }
  function hintLine() {
    const t = TOOLS[G.tool]; let x = '';
    if (t.k === 'pinceau') x = G.pollen ? ` — pinceau chargé du pollen de <b>${G.pollen.name} n°${G.pollen.id}</b> (clic droit : vider)` : ' — pinceau vide';
    if (t.k === 'graines') { const b = G.bag; x = b.type === 'sauvage' ? ` — en main : <b>graine sauvage ${b.kind ? 'd\'arbre' : 'de fleur'}</b>` : ` — en main : <b>${b.type} de ${b.name}</b> ×${b.n}`; }
    UI.hint(t.h + x);
  }
  const say = (m) => world.log(m, 'you');
  const viewDir = () => { const cp = Math.cos(pitch); return [Math.sin(yaw) * cp, Math.sin(pitch), -Math.cos(yaw) * cp]; };
  const camPos = () => [pos[0], pos[1] + eye + Math.sin(bob) * .03, pos[2]];

  // la fleur ouverte la plus proche du point visé sur cette plante
  function openTip(p, h, st) {
    let best = null, bd = 1e9;
    for (const s of p.tips) if (s.fs === st && !s.kids.length) { const d = Math.hypot(s.qx - h.x, s.qy - h.y, s.qz - h.z); if (d < bd) { bd = d; best = s; } }
    return best;
  }
  function act(right) {
    const t = TOOLS[G.tool].k, h = hit;
    if (t === 'pinceau' && right) { G.pollen = null; hintLine(); return; }
    if (right) return;
    if (t === 'loupe') {
      if (h && h.type === 'seg') { G.sel = { p: h.p, s: h.s }; UI.inspect(h.p, h.s); A.blip('take'); } else { G.sel = null; UI.inspect(null); }
      return;
    }
    if (!h) return;
    if (t === 'graines' && h.type === 'ground') {
      if (Math.abs(h.x) > HALF - .5 || Math.abs(h.z) > HALF - .5) { say('On ne sème que dans le pré.'); return; }
      const b = G.bag; let dna, o;
      if (b.type === 'sauvage') { dna = GG.founder(b.kind); o = { origin: 'semis sauvage' }; }
      else if (b.type === 'graine') { dna = GG.fuse(GG.gamete(b.dna), GG.gamete(b.pol)); o = { origin: 'semis', gen: b.gen + 1, mother: b.mother, father: b.father }; }
      else { dna = new Float32Array(b.dna); o = { origin: 'bouture de n°' + b.mother, gen: b.gen }; }
      const p = world.add(b.kind, dna, h.x, h.z, o); p.boost = .05;
      GG.fx('cut', h.x, h.y + .05, h.z, [120, 90, 60], 6); A.blip('plant'); say(`Vous semez : ${p.name} n°${p.id}`);
      if (b.type !== 'sauvage' && --b.n <= 0) G.bag = { type: 'sauvage', kind: b.kind };
      hintLine(); return;
    }
    if (h.type !== 'seg') return;
    const p = h.p, s = h.s;
    if (t === 'secateur') {
      GG.fx('cut', h.x, h.y, h.z, s.ph.fCol, 14, .15); A.blip('cut');
      say(s === p.root ? `Vous abattez ${p.name} n°${p.id}` : `Vous taillez ${p.name} n°${p.id}`);
      p.cut(s);
      if (G.sel && (G.sel.s.dead || G.sel.p.dying)) { G.sel = null; UI.inspect(null); }
    } else if (t === 'pinceau') {
      const f = s.fs === 2 ? s : openTip(p, h, 2);
      if (!f) { say('Visez une fleur ouverte.'); return; }
      if (!G.pollen || G.pollen.id === p.id) { G.pollen = { dna: new Float32Array(f.dna), id: p.id, kind: p.kind, name: GG.nameOf(f.dna, p.kind) }; GG.fx('pollen', f.qx, f.qy, f.qz, [255, 225, 110], 6); A.blip('take'); say(`Pollen prélevé sur ${G.pollen.name} n°${p.id}`); }
      else if (G.pollen.kind !== p.kind) say('Ce pollen ne peut pas féconder cette plante (fleur × arbre).');
      else if (p.pollinate(f, G.pollen.dna, G.pollen.id)) { GG.fx('pollen', f.qx, f.qy, f.qz, [255, 225, 110], 10); A.blip('pollen'); say(`Fleur de n°${p.id} fécondée par le pollen de n°${G.pollen.id} — graines à venir`); }
      else say('Cette fleur est déjà fécondée.');
      hintLine();
    } else if (t === 'graines') {
      const f = s.fs === 4 ? s : openTip(p, h, 4);
      if (f) { G.bag = { type: 'graine', kind: p.kind, dna: new Float32Array(f.dna), pol: new Float32Array(f.pol), n: 5, mother: p.id, father: f.polId, gen: p.gen, name: p.name }; f.fs = 0; f.ft = 0; f.pol = null; p.dirty = true; say(`Graines récoltées sur ${p.name} n°${p.id} (père : n°${G.bag.father})`); }
      else { G.bag = { type: 'bouture', kind: p.kind, dna: new Float32Array(s.dna), n: 3, mother: p.id, gen: p.gen, name: GG.nameOf(s.dna, p.kind) }; say(`Bouture prélevée sur ${p.name} n°${p.id} — clone exact de ce tronçon`); }
      A.blip('take'); hintLine();
    } else if (t === 'mutagene') {
      const m = p.irradiate(s); GG.fx('muta', h.x, h.y, h.z, [190, 255, 120], 16, .1); A.blip('muta');
      say(`Mutation induite sur n°${p.id} : ${m.map(i => GG.GENES[i].n.toLowerCase()).join(', ')}`);
      if (G.sel && G.sel.s === s) UI.inspect(p, s);
    }
  }
  function water(dt) {
    const h = hit; if (!h) return;
    waterT -= dt; if (waterT <= 0) { waterT = .05; GG.fx('water', h.x, h.y + 1.1, h.z, [150, 205, 255], 5, .5); A.blip('water'); }
    for (const p of world.plants) if (Math.hypot(p.x - h.x, p.z - h.z) < 2.3) p.boost = Math.max(p.boost, .1);
  }

  function describe(h) {
    if (!h) return '';
    if (h.type === 'ground') return TOOLS[G.tool].k === 'graines' ? 'sol — clic pour semer' : '';
    const p = h.p, s = h.s, T = p.kind === 1;
    let part = s.depth === 0 ? (T ? 'tronc' : 'tige') : s.kids.length ? 'branche' : T ? 'rameau' : 'tige florale';
    if (!s.kids.length && s.fs) part += ['', ' · bouton', ' · fleur ouverte', ' · fleur fanée', ' · fruit'][s.fs];
    const m = GG.diff(s.dna, p.dna).length;
    return `<i>${p.name}</i> n°${p.id} · ${part}${m ? ` <span class="m">✦ ${m} gène${m > 1 ? 's' : ''} muté${m > 1 ? 's' : ''}</span>` : ''}`;
  }

  function move(dt) {
    let fx = 0, fz = 0;
    if (keys.KeyW || keys.ArrowUp) fz += 1; if (keys.KeyS || keys.ArrowDown) fz -= 1;
    if (keys.KeyD || keys.ArrowRight) fx += 1; if (keys.KeyA || keys.ArrowLeft) fx -= 1;
    const l = Math.hypot(fx, fz), sp = (crouch ? 1.3 : keys.ShiftLeft || keys.ShiftRight ? 6.5 : 3) / (l || 1);
    const sy = Math.sin(yaw), cy = Math.cos(yaw);
    pos[0] += (sy * fz + cy * fx) * sp * dt; pos[2] += (-cy * fz + sy * fx) * sp * dt;
    const lim = HALF - .4; pos[0] = GG.clamp(pos[0], -lim, lim); pos[2] = GG.clamp(pos[2], -lim, lim);
    world.collide(pos);
    const g = world.heightAt(pos[0], pos[2]);
    if (keys.Space && ground) { vy = 4.2; ground = false; }
    vy -= 12 * dt; pos[1] += vy * dt;
    if (pos[1] <= g) { pos[1] = g; vy = 0; ground = true; } else if (ground && pos[1] - g < .25) pos[1] = g; else ground = false;
    eye += ((eyeFix || (crouch ? .55 : 1.7)) - eye) * Math.min(1, dt * 9);
    if (l && ground) bob += dt * sp * l * 2.6;
  }

  function frame(now) {
    const dt = Math.min(.1, Math.max(.001, (now - last) / 1000)); last = now; tReal += dt;
    const f = world.time % 1;
    if (G.started) {
      move(dt);
      let sdt = dt * G.speed / GG.YEAR, n = 0;
      while (sdt > 1e-9 && n++ < 3) { const d = Math.min(sdt, .012); world.step(d); sdt -= d; }
    }
    G.dayT = (G.dayT + dt / 420 * (keys.KeyT ? 60 : G.env && G.env.el < -.12 ? 2.5 : 1)) % 1;
    const env = G.env = GG.envAt(G.dayT, f, tReal);
    world.insects(dt, env.day > .5 ? 1 : 0);
    const left = R.process(f, G.started ? 5 : 40);
    if (!G.started && !left) { $('start').classList.remove('loading'); $('go').textContent = 'Entrer dans le pré'; }
    const cam = camPos(), d = viewDir();
    hit = G.started ? world.pick(cam[0], cam[1], cam[2], d[0], d[1], d[2], TOOLS[G.tool].r) : null;
    if (mdown && TOOLS[G.tool].k === 'arrosoir') water(dt);
    if (G.sel && (G.sel.p.gone || G.sel.s.dead)) { G.sel = null; UI.inspect(null); }
    if (hit && hit.type === 'seg' && !(G.sel && G.sel.s === hit.s)) R.setHighlight(hit.p, hit.s, [255, 255, 255]);
    else if (G.sel) R.setHighlight(G.sel.p, G.sel.s, [255, 190, 60]);
    else R.setHighlight(null);
    GG.updateParts(dt, world, env.wind); GG.ambient(dt, world, env, cam);
    R.draw(cam, yaw, pitch, env, dt);
    A.update(dt, env, f);
    UI.tip(describe(hit));
    uiT -= dt;
    if (uiT <= 0) { uiT = .25; UI.hud(world, G); UI.journal(world); if (showStats) UI.stats(world, true); if (G.sel) UI.inspect(G.sel.p, G.sel.s); }
  }
  function loop(now) { frame(now); requestAnimationFrame(loop); }

  function start() {
    canvas = $('c');
    try { world = GG.world = new GG.World(); R = GG.renderer = new GG.Renderer(canvas, world); }
    catch (e) { fail('Impossible de démarrer : ' + e.message + ' — ce jeu demande un navigateur avec WebGL2.'); throw e; }
    pos[1] = world.heightAt(pos[0], pos[2]);
    resize(); window.addEventListener('resize', resize);
    UI.init(TOOLS, setTool); UI.tool(0); hintLine();
    const L = { w: 'Z', a: 'Q', s: 'S', d: 'D' }; UI.keys(L);
    if (navigator.keyboard && navigator.keyboard.getLayoutMap) navigator.keyboard.getLayoutMap().then(m => { for (const [k, c] of [['w', 'KeyW'], ['a', 'KeyA'], ['s', 'KeyS'], ['d', 'KeyD']]) if (m.get(c)) L[k] = m.get(c).toUpperCase(); UI.keys(L); }).catch(() => { });

    $('start').addEventListener('click', () => {
      if ($('start').classList.contains('loading')) return;
      $('start').style.display = 'none'; G.started = true; A.start(); lock();
    });
    const lock = () => { if (canvas.requestPointerLock) { try { const r = canvas.requestPointerLock(); if (r && r.catch) r.catch(() => { }); } catch (e) { } } };
    document.addEventListener('pointerlockchange', () => { locked = document.pointerLockElement === canvas; if (locked) lockFails = 0; $('resume').style.display = locked || !G.started ? 'none' : 'block'; });
    // capture refusée (navigateur intégré, ou juste après Échap) : on bascule en « glisser pour regarder, clic pour agir »
    document.addEventListener('pointerlockerror', () => { lockFails++; noLockT = performance.now() + (lockFails >= 3 ? 1e12 : 1500); if (G.started) $('resume').style.display = 'block'; });
    canvas.addEventListener('mousedown', e => {
      if (!G.started) return;
      mdown = e.button === 0; dragged = 0;
      pendingLock = false;
      if (!locked) { if (performance.now() > noLockT) { pendingLock = true; lock(); } return; }
      act(e.button === 2);
    });
    window.addEventListener('mouseup', e => {
      if (!locked && !pendingLock && G.started && e.button !== 1 && dragged < 5 && e.target === canvas) act(e.button === 2);   // sans capture de souris : clic = outil, glisser = regarder
      mdown = false;
    });
    window.addEventListener('mousemove', e => {
      if (!G.started) return;
      if (locked || (e.buttons & 1)) { yaw += e.movementX * .0023; pitch = GG.clamp(pitch - e.movementY * .0023, -1.5, 1.5); dragged += Math.abs(e.movementX) + Math.abs(e.movementY); }
    });
    canvas.addEventListener('contextmenu', e => e.preventDefault());
    window.addEventListener('wheel', e => { if (G.started) setTool(G.tool + (e.deltaY > 0 ? 1 : -1)); }, { passive: true });
    window.addEventListener('keydown', e => {
      if (e.code === 'Tab') { e.preventDefault(); if (!e.repeat) { showStats = !showStats; UI.stats(world, showStats); } return; }
      keys[e.code] = true;
      if (e.repeat || !G.started) return;
      if (e.code.startsWith('Digit')) { const n = +e.code.slice(5); if (n >= 1 && n <= TOOLS.length) setTool(n - 1); return; }
      const k = e.key.toLowerCase();
      if (k === 'f' || k === 'r') { G.si = GG.clamp(G.si + (k === 'f' ? 1 : -1), 0, SPEEDS.length - 1); G.speed = SPEEDS[G.si]; A.blip('tick'); uiT = 0; }
      else if (k === 'p') { if (G.speed) { G.prev = G.si; G.si = 0; } else G.si = G.prev || 1; G.speed = SPEEDS[G.si]; uiT = 0; }
      else if (k === 'g') { G.geneView = R.geneView = !G.geneView; R.markAll(); uiT = 0; }
      else if (k === 'c') crouch = !crouch;
      else if (k === 'h') { showHelp = !showHelp; $('help').style.display = showHelp ? 'block' : 'none'; }
      else if (k === 'm') say(A.toggle() ? 'Son activé' : 'Son coupé');
      else if (k === 'b' && G.sel && G.sel.s.par) { G.sel.s = G.sel.s.par; UI.inspect(G.sel.p, G.sel.s); }
      else if (k === 'x') { const b = G.bag; G.bag = { type: 'sauvage', kind: b.type === 'sauvage' ? 1 - b.kind : b.kind }; hintLine(); }
      else if (k === 'escape') { showHelp = false; $('help').style.display = 'none'; }
    });
    window.addEventListener('keyup', e => { keys[e.code] = false; });
    window.addEventListener('blur', () => { keys = {}; mdown = false; });
    // crochets de test
    GG.dbg = {
      frame(n, dt) { for (let i = 0; i < (n || 1); i++) frame(last + (dt || 16.7)); },
      cam(x, z, y, p, e) { pos[0] = x; pos[2] = z; pos[1] = world.heightAt(x, z); yaw = y || 0; pitch = p || 0; eyeFix = e || 0; if (e) eye = e; },
      go() { $('start').style.display = 'none'; G.started = true; },
      act(t, right) { G.tool = t; const c = camPos(), d = viewDir(); hit = world.pick(c[0], c[1], c[2], d[0], d[1], d[2], TOOLS[t].r); act(right); return hit && hit.type; },
      get hit() { return hit; }, G
    };
    last = performance.now(); requestAnimationFrame(loop);
  }
  window.addEventListener('DOMContentLoaded', start);
})(window.GG);
