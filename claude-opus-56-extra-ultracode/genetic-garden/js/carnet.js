/* Genetic Garden — le carnet : écran titre, pause et réglages, et les cinq pages du carnet
   (semencier, herbier, évolution, observations, chronique). La logique des rencontres est dans journal.js. */
'use strict';
(function (GG) {
  const { CFG, clamp, clamp01, lerp, linToCss, TAU } = GG, YEAR = CFG.YEAR;
  const nf = n => String(Math.round(n)).replace(/\B(?=(\d{3})+$)/g, '\u202f');
  const dec = (x, d) => x.toFixed(d).replace('.', ',');
  const size = m => m < 0.1 ? dec(m * 100, 1) + ' cm' : m < 1 ? Math.round(m * 100) + ' cm' : dec(m, 1) + ' m';
  const plural = (n, one, many) => nf(n) + ' ' + (n > 1 ? many || one + 's' : one);
  const low = s => s[0].toLowerCase() + s.slice(1);
  const nameOf = x => !x ? '' : typeof x === 'string' ? x : x.name || '';

  /* =====================================================================
     Petites aides : DOM, SVG, icônes
     ===================================================================== */
  function el(tag, o, ...kids) {
    const e = document.createElement(tag); o = o || {};
    for (const k in o) {
      const v = o[k]; if (v === undefined || v === null || v === false) continue;
      if (k === 'cls') e.className = v; else if (k === 'text') e.textContent = v; else if (k === 'on') for (const n in v) e.addEventListener(n, v[n]); else if (k === 'html') e.innerHTML = v; else e.setAttribute(k, v === true ? '' : v);
    }
    for (const k of kids.flat(3)) if (k !== null && k !== undefined && k !== false) e.append(k);
    return e;
  }
  const svg = (tag, a, ...kids) => { const e = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const k in a) if (a[k] !== undefined) e.setAttribute(k, a[k]); for (const k of kids) e.append(k); return e; };
  const icon = d => '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + '</svg>';
  const ICONS = {
    graines: icon('<path d="M4.5 3h11v13.5a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1z"/><path d="M4.5 3l1.6 3h7.8l1.6-3"/><path d="M10 14.4c-1.7 0-2.3-1.3-2.3-2.3 0-1.1 1.2-2.4 2.3-3.4 1.1 1 2.3 2.3 2.3 3.4 0 1-.6 2.3-2.3 2.3z"/>'),
    herbier: icon('<path d="M10 17.5V9"/><path d="M10 13.5c-3 .2-4.8-1.2-5.2-3.6 2.9-.2 4.8 1 5.2 3.6z"/><path d="M10 11.6c2.6.1 4.2-1.1 4.5-3.2-2.6-.1-4.2 1-4.5 3.2z"/><circle cx="10" cy="5.6" r="2.6"/><circle cx="10" cy="5.6" r=".6"/>'),
    evo: icon('<path d="M3 16.8h14.2"/><path d="M3.4 13.2c2.2-.4 2.9-5.4 5.2-5.4 2.1 0 2.4 3 4.2 3 1.9 0 2.2-6 4.2-7"/>'),
    obs: icon('<circle cx="6.1" cy="12.4" r="3.4"/><circle cx="13.9" cy="12.4" r="3.4"/><path d="M9.5 11.8c.3-.3.7-.3 1 0"/><path d="M3 11l1.9-5.4c.3-.8 1.6-.8 1.8.1L7 7.4M17 11l-1.9-5.4c-.3-.8-1.6-.8-1.8.1L13 7.4"/>'),
    log: icon('<path d="M4 16.6L5 12C7 6.5 11.4 3.6 16.6 3.4c.1 5-2.4 9.4-8.200 10.600L5.600 14.400"/><path d="M5 12c2.500.4 5.300-1.600 7.400-4.400"/>'),
    mort: icon('<path d="M10 17.500V8M10 11.500L6 8.200M10 9.800l3.800-3.600M7.800 9.700l-.4-3M10 8V4.500"/>'),
    chute: icon('<path d="M2.800 16.600h14.400"/><path d="M4.200 14.400L15 9.200M8.300 12.400L8.600 8M11.600 10.800l3.600 2.200"/>'),
    hybride: icon('<circle cx="10" cy="10" r="1.900"/><path d="M10 8.100c-2.600-1.700-2.300-5 0-5.300 2.300.3 2.600 3.600 0 5.300zM10 11.900c-2.600 1.700-2.300 5 0 5.300 2.300-.3 2.600-3.600 0-5.300zM8.100 10c-1.700-2.600-5-2.300-5.300 0 .3 2.300 3.600 2.600 5.300 0zM11.900 10c1.700-2.600 5-2.300 5.300 0-.3 2.300-3.600 2.600-5.300 0z"/>'),
    mutation: icon('<path d="M6.500 2.800c0 4.800 7 5.600 7 14.400M13.500 2.800c0 4.800-7 5.600-7 14.400"/><path d="M7.400 5.200h5.200M7.400 14.800h5.200"/>'),
    record: icon('<path d="M5 3v14M3.200 3h3.600M3.200 17h3.600"/><path d="M13 17v-5"/><circle cx="13" cy="8" r="4.200"/>'),
    saison: icon('<path d="M3 15.500h14"/><path d="M5.600 15.500a4.400 4.400 0 0 1 8.800 0M10 8V5M4.900 10.200L3 8.300M15.100 10.200L17 8.300"/>'),
    extinction: icon('<path d="M10 17.500v-7"/><path d="M10 10.500c0-3 1.600-4.600 4-4.600 1.400 0 2.200.8 2.200 2"/><path d="M14.800 10.400l-.6 1.400M17 10.200l.4 1.500M10 14.500c-2 .1-3.600-.6-4.400-2.300"/>'),
    note: icon('<path d="M5 4.500h10M5 8.500h10M5 12.500h6"/>'),
  };
  const kbd = t => el('span', { cls: 'kbd', text: t });

  /* =====================================================================
     Dessin des planches
     ===================================================================== */
  const art = new Map();                                              // images déjà dessinées, la plus ancienne sort la première
  function cached(key, w, h, draw) {
    let s = art.get(key); if (s) { art.delete(key); art.set(key, s); return s; }
    s = document.createElement('canvas'); s.width = Math.max(1, Math.round(w)); s.height = Math.max(1, Math.round(h)); draw(s.getContext('2d'), s.width, s.height);
    art.set(key, s); if (art.size > 420) art.delete(art.keys().next().value); return s;
  }
  const flowerArt = (g, px) => { px = Math.max(8, Math.round(px / 8) * 8); return cached('f' + g.id + ':' + px, px, px, c => GG.drawFlower(c, g, px / 2, px / 2, px * 0.46, { rot: -Math.PI / 2 })); };

  // l'arbre adulte que donnerait cet ADN, élevé en pépinière : sans mutation, hors du pré
  const nursery = new WeakMap();
  function grown(g) {
    let t = nursery.get(g); if (t) return t;
    t = new GG.Tree({ genome: g, x: 0, z: 0, id: -1, seed: 1 + g.dna[0] * 257 + g.dna[70] * 31 }); t.mutBoost = 1e-12; t.renew = () => false; t.life = 1e7;
    const env = { gf: 1, fit: 1, light: null }; for (let i = 0; i < 260 && t.height < t.ph.size * 0.94 && t.segs.length < 330; i++) t.grow(5, env);
    t.leaf = 0; nursery.set(g, t); return t;
  }
  const mix = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

  // plante entière, pied en (x, y), dans une boîte w × h ; renvoie la hauteur dessinée et l'échelle (px/m)
  function drawHerb(c, g, x, y, w, h) {
    const p = GG.express(g), plan = GG.buildHerbPlan(g, 7 + g.dna[0] * 31 + g.dna[66]), fs = p.flowerSize; let mx = 0.02, top = 0.02;
    for (const q of plan.heads) { mx = Math.max(mx, Math.abs(q.p[0]) + fs * q.size); top = Math.max(top, q.p[1] + fs * q.size); }
    for (const l of plan.leaves) { mx = Math.max(mx, Math.abs(l.p[0] + l.dir[0] * l.size)); top = Math.max(top, l.p[1] + l.dir[1] * l.size); }
    const k = Math.min(h / top, w / 2 / mx), a = [0, 0, 0];
    for (const l of plan.leaves.slice().sort((u, v) => u.dir[2] - v.dir[2])) {
      const f = Math.hypot(l.dir[0], l.dir[1]); GG.drawLeaf(c, g, x + l.p[0] * k, y - l.p[1] * k, l.size * k * Math.max(0.35, f), Math.atan2(-l.dir[1], l.dir[0]), 0);
    }
    c.strokeStyle = linToCss(mix(p.colStem, [1, 1, 1], 0.06)); c.lineCap = 'round';
    for (const s of plan.stems) { c.beginPath(); for (let i = 0; i <= 8; i++) { GG.curvePoint(s, i / 8, a); i ? c.lineTo(x + a[0] * k, y - a[1] * k) : c.moveTo(x + a[0] * k, y - a[1] * k); } c.lineWidth = Math.max(0.9, 1.15 * k * (s.r0 + s.r1)); c.stroke(); }
    for (const q of plan.heads.slice().sort((u, v) => u.p[2] - v.p[2])) {
      const r = Math.max(2.4, fs * q.size * k * 1.12), im = flowerArt(g, Math.min(220, r * 2.4)), z = Math.abs(q.axis[2]) + 0.75, l = Math.hypot(q.axis[0], q.axis[1], z), an = Math.atan2(-q.axis[1], q.axis[0]);
      c.save(); c.translate(x + q.p[0] * k, y - q.p[1] * k); c.rotate(an); c.scale(Math.max(0.5, z / l), 1); c.rotate(q.at * 7); c.drawImage(im, -r / 0.92, -r / 0.92, 2 * r / 0.92, 2 * r / 0.92); c.restore();
    }
    return { h: plan.height * k, k, m: plan.height };
  }
  function drawTree(c, g, x, y, w, h, bare) {
    const t = grown(g), p = t.ph, k = Math.min(h / (t.height * 1.05), w / 2 / t.crown), ox = x - (t.cx - t.x) * k, a = [0, 0, 0], rng = new GG.RNG(5);
    GG.drawTree(c, t, ox, y, k * Math.max(1.2, t.height), 'bark');
    if (!bare) {
      const L = clamp(p.leafSize * k * 1.5, 1.8, 7), W = Math.max(0.7, L * clamp(p.leafWidth, 0.2, 0.9) * 0.5), tone = [mix(p.colLeaf, [0, 0, 0], 0.35), p.colLeaf, mix(p.colLeaf, [1, 1, 0.8], 0.14)].map(v => linToCss(v, 0.92)), hang = clamp01(-p.tropism);
      const tips = t.segs.filter(s => s.leafy > 0), n = Math.round(clamp(2600 / Math.max(1, tips.length), 6, 34) * p.leafDensity * 0.8);
      for (let q = 0; q < 3; q++) { c.fillStyle = tone[q]; for (const s of tips) for (let i = 0; i < n / 3; i++) { GG.curvePoint(s, rng.next(), a); c.beginPath(); c.ellipse(ox + (a[0] - t.x) * k + rng.gauss() * L * 0.9, y - (a[1] - t.y) * k + rng.gauss() * L * 0.8 + hang * L, L, W, lerp(rng.range(0, TAU), Math.PI / 2, hang), 0, 7); c.fill(); } }
      const r = clamp(p.flowerSize * k * 1.5, 1.2, 5), A = linToCss(p.colA), C = linToCss(p.colC);
      for (const s of tips) { const m = Math.round(p.headCount * 3 * rng.next() + p.headCount * 0.6); for (let i = 0; i < m; i++) { GG.curvePoint(s, rng.next(), a); const fx = ox + (a[0] - t.x) * k + rng.gauss() * L, fy = y - (a[1] - t.y) * k + rng.gauss() * L; c.fillStyle = A; c.beginPath(); c.arc(fx, fy, r, 0, 7); c.fill(); if (r > 1.8) { c.fillStyle = C; c.beginPath(); c.arc(fx, fy, r * 0.3, 0, 7); c.fill(); } } }
    }
    return { h: t.height * k, k, m: t.height };
  }
  /* planche complète : la plante et son échelle à gauche, la fleur et la feuille à droite */
  function drawPlate(c, g, w, h, u) {
    const p = GG.express(g), T = g.kind === 'T', base = h - 16 * u, x = w * 0.375, line = 'rgba(222,235,205,.3)', ink = '#a5b096';
    const o = (T ? drawTree : drawHerb)(c, g, x, base, w * 0.47, base - 24 * u);
    c.strokeStyle = line; c.lineWidth = 1; c.beginPath(); c.moveTo(12 * u, base + 0.5); c.lineTo(w * 0.62, base + 0.5);
    const sx = Math.round(20 * u) + 0.5, top = Math.round(base - o.h) + 0.5; c.moveTo(sx, base); c.lineTo(sx, top); c.moveTo(sx - 4, top); c.lineTo(sx + 4, top); c.stroke();
    c.fillStyle = ink; c.font = 11.5 * u + 'px Bahnschrift, "Segoe UI", sans-serif'; c.textBaseline = 'middle'; c.fillText(size(o.m), sx - 5 * u, top - 10 * u);
    const r = Math.min(h * 0.235, w * 0.16), fx = w * 0.805, fy = 12 * u + r; c.drawImage(flowerArt(g, 2 * r / 0.92), fx - r / 0.92, fy - r / 0.92, 2 * r / 0.92, 2 * r / 0.92);
    c.textAlign = 'center'; c.fillText('fleur, ' + size(p.flowerSize * 2), fx, fy + r + 13 * u);
    const two = T && p.evergreen < 0.5, len = two ? Math.min(w * 0.165, h * 0.42) : Math.min(w * 0.25, h * 0.52), ly = h - 42 * u;
    GG.drawLeaf(c, g, fx - (two ? len * 1.02 : len * 0.44), ly, len, -0.08, 0); if (two) GG.drawLeaf(c, g, fx + len * 0.14, ly, len, -0.08, 1);
    c.fillStyle = ink; c.fillText((two ? 'été et automne, ' : 'feuille, ') + size(p.leafSize), fx, h - 13 * u); c.textAlign = 'left';
  }
  // vignette de l'herbier : la fleur sur ses feuilles, ou l'arbre et sa fleur
  function drawCard(c, g, w, h) {
    const p = GG.express(g);
    if (g.kind === 'T') { drawTree(c, g, w * 0.46, h * 0.97, w * 0.84, h * 0.93); const r = h * 0.17; c.drawImage(flowerArt(g, 2 * r / 0.92), w * 0.8 - r, h * 0.8 - r, 2 * r, 2 * r); return; }
    const r = h * (0.3 + 0.1 * clamp01(p.flowerSize / 0.07)), len = h * 0.56; GG.drawLeaf(c, g, w / 2, h * 0.56, len, 0.62, 0); GG.drawLeaf(c, g, w / 2, h * 0.56, len, Math.PI - 0.62, 0);
    c.strokeStyle = linToCss(p.colStem); c.lineWidth = Math.max(1.5, h * 0.018); c.beginPath(); c.moveTo(w / 2, h * 0.45); c.quadraticCurveTo(w / 2 + h * 0.03, h * 0.8, w / 2, h); c.stroke();
    c.drawImage(flowerArt(g, 2 * r / 0.92), w / 2 - r / 0.92, h * 0.44 - r / 0.92, 2 * r / 0.92, 2 * r / 0.92);
  }
  /* signature de l'ADN : 64 gènes en 8 chromosomes, allèle maternel au-dessus, paternel au-dessous ; pâle = peu exprimé */
  const dnaX = (i, w) => { const gap = w * 0.012, b = (w - 7 * gap) / 64; return [i * b + (i >> 3) * gap, b]; };
  const share = (g, i, al) => { const v0 = g.value(i, 0), v1 = g.value(i, 1), d0 = g.dominance(i, 0), d1 = g.dominance(i, 1), m = GG.LOCI[i].mode; if (m === 'd') return (d1 > d0 ? 1 : 0) === al ? 1 : 0; if (m === 'r') return (v1 < v0 ? 1 : 0) === al ? 1 : 0; const a = (0.12 + d0 / 15) ** 2, b = (0.12 + d1 / 15) ** 2; return (al ? b : a) / (a + b); };
  function drawDna(c, g, w, h, hot) {
    const mid = h / 2, own = g.origin ? g.origin.loci : [];
    for (let i = 0; i < 64; i++) {
      const [x, b] = dnaX(i, w), bw = Math.max(1, b - Math.max(1, b * 0.28));
      if (hot === i) { c.fillStyle = 'rgba(242,200,75,.22)'; c.fillRect(x - b * 0.14, 0, b, h); }
      for (let al = 0; al < 2; al++) { const v = 2 + g.value(i, al) * (mid - 4); c.globalAlpha = 0.26 + 0.74 * Math.min(1, share(g, i, al) * 1.25); c.fillStyle = own.includes(i) ? '#d592ff' : al ? '#7fc6ff' : '#ff9f7d'; c.fillRect(x, al ? mid + 1 : mid - 1 - v, bw, v); }
      c.globalAlpha = 1;
    }
  }

  /* =====================================================================
     Statistiques du pré, mises en forme pour les graphiques
     ===================================================================== */
  // gènes suivis au fil des ans : clé, titre, valeur exprimée 0..1 -> grandeur, mise en forme
  const decode = k => v => GG.LOCI[GG.LOCUS[k]].dec(v, 'F'), pct = v => Math.round(v * 100) + ' %';
  const GENES = [
    ['size', 'Taille des plantes', decode('size'), size], ['petalCount', 'Pétales par fleur', v => 3 + 18.99 * Math.pow(v, 1.7), v => dec(v, 1)],
    ['flowerSize', 'Diamètre des fleurs', v => 2 * decode('flowerSize')(v), size], ['bloomDate', 'Date de floraison', decode('bloomDate'), v => GG.seasonText(v * YEAR), true],
    ['longevity', 'Longévité', decode('longevity'), v => dec(v, 1) + ' ans'], ['nectar', 'Nectar', v => v, pct], ['waterOpt', 'Besoin en eau', v => v, pct], ['mutability', 'Taux de mutation', decode('mutability'), v => dec(v * 100, 1) + ' %'],
  ];
  // classes de teinte des pétales (30 degrés chacune, la treizième pour les blancs), dans l'ordre du cercle à partir du bleu
  const HUES = [[6, 'turquoise'], [7, 'bleu ciel'], [8, 'bleu'], [9, 'violet'], [10, 'mauve'], [11, 'magenta'], [0, 'rose vif'], [1, 'orangé'], [2, 'ambre'], [3, 'jaune'], [4, 'vert tendre'], [5, 'vert'], [12, 'blanc et crème']]
    .map(([k, name]) => { const h = k * 30 + 15; return { k, name, css: linToCss(k === 12 ? GG.oklch(0.93, 0.02, 95) : GG.oklch(lerp(0.66, 0.86, Math.exp(-(((h - 98) / 34) ** 2))), 0.17, h)) }; });

  /* =====================================================================
     Le carnet
     ===================================================================== */
  const PAGES = [
    ['graines', 'Semencier'], ['herbier', 'Herbier'], ['evo', 'Évolution'], ['obs', 'Observations'], ['log', 'Chronique'],
  ];
  const KEYS = [
    ['Se déplacer', [[['ZQSD', 'flèches'], 'marcher'], [['Maj'], 'courir'], [['Espace'], 'sauter'], [['C'], "s'asseoir dans l'herbe, se relever"], [['F'], 'promenade contemplative']]],
    ['Agir', [[['Clic'], "utiliser l'outil en main"], [['Clic droit'], 'zoomer, maintenu'], [['Molette', '1 à 9'], "changer d'outil"], [['X'], 'sachet ou greffon suivant'], [['Maj', 'Clic'], 'au pinceau, prélever un autre pollen'], [['V'], 'vision ADN']]],
    ['Observer', [[['E'], 'fiche ADN de la plante visée'], [['Tab', 'J'], 'carnet'], [['T', 'R'], 'accélérer, ralentir le temps'], [['N'], "avancer l'heure du jour, maintenu"], [['P'], 'mode photo'], [['H'], "masquer l'interface"], [['Échap'], 'pause']]],
  ];

  class Carnet {
    constructor(game) {
      this.game = game; this.page = 'graines'; this.jobs = []; this.sel = { pack: null, sp: null, kid: 0 }; this.kids = { mode: 'seeds', roll: 0 };
      this.filter = 'tout'; this.range = 0; this.table = false; this.t = 0; this.key = ''; this.savedAt = 0; this.wasd = false;
      const ui = document.getElementById('ui') || document.body.appendChild(el('div', { id: 'ui' }));
      this.tip = el('div', { cls: 'gc-tip', role: 'status' }); this._title(); this._pause(); this._book(); ui.append(this.elTitle, this.elPause, this.elBook, this.tip);
      GG.on('state', () => this._show()); GG.on('panel', (n, old) => this._panel(n, old));
      GG.on('inventory', () => { if (this.open && this.page === 'graines') this._dirty = true; });
      GG.on('saved', () => { this.savedAt = Date.now(); if (this.game.panel === 'pause') this._syncPause(); }); GG.on('settings', () => { if (this.game.panel === 'pause') this._syncPause(); });
      addEventListener('keydown', e => this._key(e)); addEventListener('resize', () => { if (this.open) this._dirty = true; });
      // sur un clavier QWERTY, les touches de marche se lisent WASD
      try { const k = navigator.keyboard; if (k && k.getLayoutMap) k.getLayoutMap().then(m => { if (m.get('KeyW') === 'w') { this.wasd = true; for (const n of document.querySelectorAll('.gc [data-w]')) n.textContent = n.dataset.w; } }, () => {}); } catch (e) { /* clavier inconnu : on garde ZQSD */ }
      this._show();
    }
    get pausesWorld() { return this.game.panel === 'pause'; }
    get open() { return this.game.panel === 'carnet'; }
    get journal() { return this.game.journal; }
    get inv() { const t = this.game.tools; return t && t.inv || { seeds: [], cuttings: [], seedIndex: 0, cuttingIndex: 0 }; }

    /* ---------- affichage, clavier ---------- */
    _show() { this.elTitle.classList.toggle('open', this.game.state === 'title'); if (this.game.state === 'title') { this._ask(this.titleGo, null); this._syncTitle(); if (document.hasFocus()) this.enterBtn.focus({ preventScroll: true }); } }
    _panel(n, old) {
      this.elPause.classList.toggle('open', n === 'pause'); this.elBook.classList.toggle('open', n === 'carnet'); this._tip(null);
      if (n === 'pause') { this._ask(this.pauseAsk, null); this._syncPause(); this.resumeBtn.focus({ preventScroll: true }); }
      if (n === 'carnet') { this.journal && this.journal.refresh && this.journal.refresh(); this._go(this.page, true); }
      if ((old === 'pause' || old === 'carnet') && !n) { this.jobs.length = 0; if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur(); const v = document.getElementById('view'); if (v) v.focus({ preventScroll: true }); }
    }
    _key(e) {
      const g = this.game, k = (e.key || '').toLowerCase(), t = e.target, field = t && t.tagName === 'INPUT' && t.type !== 'range'; if (e.ctrlKey || e.altKey || e.metaKey) return;
      if (k === 'tab') {
        if (g.state === 'play' || g.state === 'photo' || g.state === 'boot') { e.preventDefault(); if (g.state === 'play' && !e.repeat) g.openPanel('carnet'); }
        else if (this.open) { e.preventDefault(); if (!e.repeat) g.closePanel(); }
        else if (g.panel === 'pause' || g.state === 'title') this._trap(e, g.panel === 'pause' ? this.elPause : this.elTitle);
        return;
      }
      if (field) return;
      if (k === 'j' && !e.repeat) { if (g.state === 'play' || g.panel === 'fiche') g.openPanel('carnet'); else if (this.open) g.closePanel(); return; }
      if (k === 'escape' && g.state === 'title') { this._ask(this.titleGo, null); return; }
      const root = this.open ? this.elBook : g.panel === 'pause' ? this.elPause : g.state === 'title' ? this.elTitle : null;
      if (root && /^arrow/.test(k) && !(t && t.type === 'range' && /left|right/.test(k)) && !(t && t.dataset && t.dataset.arrows && /left|right/.test(k))) { e.preventDefault(); this._arrow(k.slice(5), root); }
    }
    _focusables(root) { return [...root.querySelectorAll('button, input, [tabindex="0"]')].filter(b => !b.disabled && b.offsetParent !== null); }
    _trap(e, root) { const f = this._focusables(root); if (!f.length) return; const i = f.indexOf(document.activeElement); if (e.shiftKey ? i <= 0 : i === f.length - 1 || i < 0) { e.preventDefault(); f[e.shiftKey ? f.length - 1 : 0].focus(); } }
    // les flèches vont à l'élément le plus proche dans leur direction
    _arrow(dir, root) {
      const f = this._focusables(root), a = document.activeElement; if (!f.includes(a)) { f[0] && f[0].focus(); return; }
      const r = a.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2; let best = null, bd = 1e9;
      for (const b of f) {
        if (b === a) continue; const q = b.getBoundingClientRect(); let along, off;
        if (dir === 'left' || dir === 'right') { along = dir === 'right' ? q.left - r.right : r.left - q.right; off = Math.max(0, Math.max(q.top - r.bottom, r.top - q.bottom)) * 3 + Math.abs(q.top + q.height / 2 - cy) * 0.3; }
        else { along = dir === 'down' ? q.top - r.bottom : r.top - q.bottom; off = Math.max(0, Math.max(q.left - r.right, r.left - q.right)) * 3 + Math.abs(q.left + q.width / 2 - cx) * 0.3; }
        if (along < -4) continue; const d = Math.max(0, along) + off; if (d < bd) { bd = d; best = b; }
      }
      if (best) { best.focus(); if (best.scrollIntoView) best.scrollIntoView({ block: 'nearest' }); }
    }
    // remplace des boutons par une question ; q = {text, yes, no, act}
    _ask(host, q) {
      const old = host.parentNode && host.parentNode.querySelector('.gc-ask'); if (old) old.remove(); host.hidden = false; host.style.display = ''; if (!q) return;
      const back = () => { this._ask(host, null); q.from && q.from.focus(); }, no = el('button', { cls: 'btn', text: q.no, on: { click: back } });
      host.style.display = 'none'; host.after(el('div', { cls: 'gc-ask', role: 'alertdialog', 'aria-label': q.text }, el('p', { text: q.text }), el('div', {}, el('button', { cls: 'btn warn', text: q.yes, on: { click: q.act } }), no))); no.focus();
    }

    /* =====================================================================
       Écran titre
       ===================================================================== */
    _title() {
      const g = this.game, W = (z, w) => { const k = kbd(z); k.dataset.w = w; return k; };
      this.enterBtn = el('button', { cls: 'btn primary', on: { click: () => g.enter() } });
      this.newBtn = el('button', { cls: 'btn', text: 'Nouveau pré', on: { click: () => g.hasSave ? this._ask(this.titleGo, { from: this.newBtn, text: 'Votre pré, son herbier et ses sachets seront effacés pour de bon. Un autre pré poussera à sa place, avec d\'autres plantes.', yes: 'Effacer et recommencer', no: 'Garder mon pré', act: () => g.newGarden() }) : g.newGarden() } });
      this.titleGo = el('div', { cls: 'go' }, this.enterBtn, this.newBtn); this.titleState = el('p', { cls: 'state num' });
      const mouse = '<svg viewBox="0 0 48 66" fill="none" stroke="#a5b096" stroke-width="1.6" aria-hidden="true"><path d="M24 2.500c11.500 0 19.500 8 19.500 19v22c0 11.500-8 20-19.500 20S4.500 55 4.500 43.500v-22c0-11 8-19 19.500-19z"/><path d="M24 2.500C12.500 2.500 4.500 10.500 4.500 21.500V27H24z" fill="#f2c84b" fill-opacity=".9" stroke="none"/><path d="M4.500 27h39M24 2.500V27"/><rect x="20.500" y="10" width="7" height="11" rx="3.500" fill="#141c15"/></svg>';
      this.elTitle = el('section', { cls: 'gc gc-title', 'aria-label': 'Genetic Garden, écran titre' },
        el('div', { cls: 'hero' }, el('h1', {}, el('span', { text: 'Genetic' }), el('span', { text: 'Garden' })),
          el('p', { cls: 'lede', text: 'Un hectare de pré où chaque fleur et chaque branche porte son propre ADN. Regardez-les pousser, croisez-les, laissez faire le temps.' }), this.titleGo, this.titleState),
        el('div', { cls: 'keys' },
          el('figure', {}, el('div', { cls: 'gc-cap' }, W('Z', 'W'), W('Q', 'A'), W('S', 'S'), W('D', 'D')), el('figcaption', {}, el('b', { text: 'Marcher' }), 'Maj pour courir')),
          el('figure', {}, el('div', { html: mouse }), el('figcaption', {}, el('b', { text: "Clic : utiliser l'outil" }), "Molette : changer d'outil", el('br'), 'Clic droit : zoomer')),
          el('div', { cls: 'gc-short' }, [['E', 'fiche ADN'], ['V', 'vision ADN'], ['T', 'presser le temps'], ['Tab', 'carnet'], ['F', 'promenade'], ['Échap', 'pause, réglages']].map(k => el('span', {}, kbd(k[0]), k[1])))));
    }
    _syncTitle() {
      const g = this.game, w = g.world; this.enterBtn.textContent = g.hasSave ? 'Reprendre' : 'Entrer dans le pré'; if (!w) return;
      let t = 0; for (const x of w.trees) if (!x.dead) t++; this.titleState.textContent = GG.dateText(w.time) + ' : ' + plural(w.herbs.length, 'fleur') + ' et ' + plural(t, 'arbre') + (g.hasSave ? ' vous attendent.' : ' ont poussé avant vous.');
    }

    /* =====================================================================
       Pause et réglages
       ===================================================================== */
    _pause() {
      const g = this.game, S = g.settings, R = this.rows = {}, set = (k, v) => { S[k] = v; g.applySettings(); if (!g.applySettings) this._syncPause(); };
      const Q = g.gfx && g.gfx.QUALITIES || { basse: 1, moyenne: 1, haute: 1, ultra: 1 };
      const range = (k, label, min, max, step, fmt, hint) => {
        const id = 'gc-' + k, i = el('input', { type: 'range', id, min, max, step }), o = el('output', { for: id });
        i.addEventListener('input', () => { set(k, +i.value); R[k](); }); R[k] = () => { i.value = S[k]; i.style.setProperty('--k', (S[k] - min) / (max - min) * 100 + '%'); o.textContent = fmt(S[k]); };
        return el('div', { cls: 'gc-set' }, el('label', { for: id }, label, hint && el('small', { text: hint })), el('div', { cls: 'gc-range' }, i, o));
      };
      const toggle = (k, label, hint) => { const b = el('button', { cls: 'gc-switch', role: 'switch', 'aria-label': label, on: { click: () => { set(k, !S[k]); R[k](); } } }); R[k] = () => b.setAttribute('aria-checked', !!S[k]); return el('div', { cls: 'gc-set' }, el('div', {}, label, hint && el('small', { text: hint })), b); };
      const seg = el('div', { cls: 'gc-seg', role: 'radiogroup', 'aria-label': 'Qualité de l\'image' }, Object.keys(Q).map(q => el('button', { role: 'radio', 'data-q': q, text: q[0].toUpperCase() + q.slice(1), on: { click: () => { set('quality', q); R.quality(); } } })));
      this.fps = el('small'); R.quality = () => { for (const b of seg.children) b.setAttribute('aria-checked', b.dataset.q === S.quality); };
      this.resumeBtn = el('button', { cls: 'btn primary', text: 'Reprendre la promenade', on: { click: () => g.closePanel() } });
      this.saveBtn = el('button', { cls: 'btn', text: 'Sauvegarder maintenant', on: { click: () => { const ok = g.save(); this.saveNote.textContent = ok ? 'Pré sauvegardé à l\'instant.' : 'La sauvegarde n\'a pas pu se faire.'; } } });
      const fresh = el('button', { cls: 'btn', text: 'Nouveau pré', on: { click: () => this._ask(this.pauseAsk, { from: fresh, text: 'Ce pré, son herbier et ses sachets seront effacés pour de bon.', yes: 'Effacer et recommencer', no: 'Garder mon pré', act: () => g.newGarden() }) } });
      this.pauseAsk = el('div', { cls: 'fresh' }, fresh); this.saveNote = el('p', { cls: 'muted', style: 'font-size:.92em' }); this.pauseDate = el('p', { cls: 'muted num' });
      const G = (...k) => el('div', { cls: 'gc-group' }, k);
      this.elPause = el('section', { cls: 'gc gc-pause', role: 'dialog', 'aria-label': 'Pause' }, el('div', { cls: 'gc-veil', on: { click: () => g.closePanel() } }),
        el('div', { cls: 'gc-book' },
          el('div', { cls: 'gc-rail' }, el('header', {}, el('h2', { text: 'Le pré attend' }), this.pauseDate),
            el('div', { cls: 'menu' }, this.resumeBtn, el('button', { cls: 'btn', text: 'Ouvrir le carnet', on: { click: () => g.openPanel('carnet') } }), this.saveBtn, el('div', {}, this.pauseAsk), this.saveNote)),
          el('div', { cls: 'gc-page' },
            el('section', {}, el('h2', { text: 'Réglages' }),
              G(el('div', { cls: 'gc-set full' }, el('div', {}, 'Qualité de l\'image', this.fps), seg), range('fov', 'Champ de vision', 50, 95, 1, v => Math.round(v) + '°')),
              G(range('sensitivity', 'Sensibilité de la souris', 0.2, 3, 0.05, v => '× ' + dec(v, 2)), toggle('invertY', 'Inverser l\'axe vertical')),
              G(range('volume', 'Volume', 0, 1, 0.05, v => Math.round(v * 100) + ' %'), range('music', 'Musique', 0, 1, 0.05, v => Math.round(v * 100) + ' %')),
              G(toggle('dayCycle', 'Cycle du jour', 'Le soleil et la lune tournent d\'eux-mêmes'), toggle('hints', 'Aides à l\'écran', 'Rappels des touches et des gestes'), toggle('autosave', 'Sauvegarde automatique', 'Toutes les 90 secondes, et en quittant'))),
            el('section', {}, el('h2', { text: 'Touches' }), el('dl', { cls: 'gc-keys' }, KEYS.map(([t, rows]) => [el('h3', { text: t }), rows.map(([k, d]) => el('div', {}, el('dt', {}, k.map(x => { const b = kbd(x); if (x === 'ZQSD') b.dataset.w = 'WASD'; return b; })), el('dd', { text: d })))]))))));
      this._quiet(this.elPause);
    }
    _fps() { this.fps.textContent = Math.round(this.game.fps || 60) + ' images par seconde'; }
    _syncPause() {
      this._fps();
      for (const k in this.rows) this.rows[k](); const w = this.game.world; if (w) this.pauseDate.textContent = GG.dateText(w.time);
      const m = this.savedAt ? Math.floor((Date.now() - this.savedAt) / 60000) : -1; this.saveNote.textContent = m < 0 ? '' : m < 1 ? 'Pré sauvegardé à l\'instant.' : 'Dernière sauvegarde il y a ' + m + ' min.';
    }
    // la molette et les clics d'un panneau ne doivent pas atteindre les outils
    _quiet(root) { for (const n of ['wheel', 'mousedown', 'mouseup', 'contextmenu']) root.addEventListener(n, e => { if (n !== 'mouseup') e.stopPropagation(); }, { passive: true }); }

    /* =====================================================================
       Carnet : cadre et navigation
       ===================================================================== */
    _book() {
      const g = this.game; this.tabs = {};
      const tabs = el('nav', { cls: 'gc-tabs', role: 'tablist', 'aria-label': 'Pages du carnet' }, PAGES.map(([id, label]) => {
        const n = el('span', { cls: 'n' }), b = el('button', { role: 'tab', id: 'gc-tab-' + id, 'aria-controls': 'gc-page', title: label, html: ICONS[id], on: { click: () => this._go(id) } }); b.append(el('span', { text: label }), n); this.tabs[id] = { b, n }; return b;
      }));
      this.bookDate = el('p', { cls: 'muted num' }); this.pageEl = el('div', { cls: 'gc-page', id: 'gc-page', role: 'tabpanel' });
      this.elBook = el('section', { cls: 'gc gc-carnet', role: 'dialog', 'aria-label': 'Carnet' }, el('div', { cls: 'gc-veil', on: { click: () => g.closePanel() } }),
        el('div', { cls: 'gc-book' }, el('div', { cls: 'gc-rail' }, el('header', {}, el('h2', { text: 'Carnet' }), this.bookDate), tabs,
          el('footer', {}, el('span', {}, kbd('Tab'), ' refermer'), el('span', {}, kbd('Flèches'), ' parcourir'))), this.pageEl));
      this._quiet(this.elBook);
    }
    _go(id, first) {
      const same = this.page === id && !first; this.page = id; for (const [k] of PAGES) { const t = this.tabs[k].b; t.setAttribute('aria-selected', k === id); t.tabIndex = 0; }
      const u = this.journal && this.journal.unread; if (u) { if (id === 'herbier') u.species = 0; if (id === 'obs') u.goals = 0; if (id === 'log') u.log = 0; }
      if (!same) this._draw(true); if (first) this.tabs[id].b.focus({ preventScroll: true });
    }
    _counts() {
      const j = this.journal; if (!j) return; const u = j.unread || {}, put = (id, t, isNew) => { const n = this.tabs[id].n; if (n.textContent !== t) n.textContent = t; n.classList.toggle('new', !!isNew); };
      put('graines', String(this.inv.seeds.length + this.inv.cuttings.length)); put('herbier', String(j.species.length), u.species > 0); put('obs', j.doneCount + '/' + j.goals.length, u.goals > 0); put('log', u.log > 0 ? String(u.log) : '', true);
      this.bookDate.textContent = GG.dateText(this.game.world.time);
    }
    // redessine la page en gardant défilement et focus
    _draw(fresh) {
      const a = document.activeElement, k = a && this.pageEl.contains(a) ? a.dataset.k : null, sc = fresh ? {} : Object.fromEntries([...this.pageEl.querySelectorAll('[data-scroll]')].map(e => [e.dataset.scroll, e.scrollTop]));
      this.jobs.length = 0; this._dirty = false; this._tip(null); this.charts = null; this.pageEl.setAttribute('aria-labelledby', 'gc-tab-' + this.page); this.live = null;
      this.pageEl.replaceChildren(...this['_p_' + this.page]()); this._counts(); this.key = this._pageKey();
      for (const e of this.pageEl.querySelectorAll('[data-scroll]')) if (sc[e.dataset.scroll]) e.scrollTop = sc[e.dataset.scroll];
      if (k) { const e = this.pageEl.querySelector('[data-k="' + CSS.escape(k) + '"]'); if (e) e.focus({ preventScroll: true }); }
      if (this.page === 'evo') this._plot();
    }
    _pageKey() {
      const j = this.journal, s = this.game.world.stats; if (!j) return '';
      return this.page === 'herbier' ? j.species.length + this.filter : this.page === 'obs' ? j.doneCount + '|' + j.progress('vingt') : this.page === 'log' ? String(j.log.length ? j.log[j.log.length - 1].t + '|' + j.log.length : 0) : this.page === 'evo' ? String(s && s.t ? s.t[s.t.length - 1] : 0) : '';
    }
    update(dt) {
      this.t += dt; const g = this.game;
      if (this.jobs.length) { const t0 = performance.now(); while (this.jobs.length && performance.now() - t0 < 5) this.jobs.shift()(); }
      if (g.state === 'title') { if ((this.tick = (this.tick || 0) + dt) > 1) { this.tick = 0; this._syncTitle(); } return; }
      if (g.panel === 'pause') { if ((this.tick = (this.tick || 0) + dt) > 0.5) { this.tick = 0; this._fps(); } return; }
      if (!this.open) return;
      if (this._dirty && !this.typing) { this._draw(); return; }
      if ((this.tick = (this.tick || 0) + dt) > 0.5) {
        this.tick = 0; this._counts(); if (this.journal && this.journal.refresh) { this.refT = (this.refT || 0) + 1; if (this.refT > 8) { this.refT = 0; this.journal._census(); } }
        if (this.live) this.live(); if (!this.typing && !this.hovering && this._pageKey() !== this.key) this._draw();
      }
    }
    // termine tout de suite les dessins en attente (tests)
    flush() { while (this.jobs.length) this.jobs.shift()(); }
    // dessine dans un canvas dès qu'il y a du temps, à la résolution de l'écran
    _paint(cv, fn) { this.jobs.push(() => { if (!cv.isConnected) return; const d = Math.min(2, devicePixelRatio || 1), w = cv.clientWidth, h = cv.clientHeight; if (!w || !h) return; cv.width = Math.round(w * d); cv.height = Math.round(h * d); const c = cv.getContext('2d'); fn(c, cv.width, cv.height, d * parseFloat(getComputedStyle(cv).fontSize) / 14); }); return cv; }
    _portrait(g, cls) { return this._paint(el('canvas', { cls, 'aria-hidden': 'true' }), (c, w) => c.drawImage(flowerArt(g, w), 0, 0, w, w)); }
    _header(title, sub, ...tools) { return el('header', {}, el('div', {}, el('h2', { text: title }), sub && el('p', { text: sub })), tools.length ? el('div', { cls: 'tools' }, tools) : null); }
    _seg(label, opts, cur, pick) { return el('div', { cls: 'gc-seg', role: 'group', 'aria-label': label }, opts.map(([v, t]) => el('button', { 'aria-pressed': String(v === cur), 'data-k': label + v, text: t, on: { click: () => pick(v) } }))); }

    /* infobulle : rows = [[couleur|null, valeur, libellé]] */
    _tip(x, y, title, rows) {
      const t = this.tip; if (x === null) { t.classList.remove('show'); return; }
      t.replaceChildren(...[title && el('b', { text: title }), ...(rows || []).map(([c, v, l]) => el('div', { cls: 'r', style: c ? '' : 'grid-template-columns:auto 1fr' }, c && el('i', { style: 'background:' + c }), el('b', { text: v }), el('span', { text: l })))].filter(Boolean));
      const w = t.offsetWidth, h = t.offsetHeight, W = innerWidth, H = innerHeight; t.style.transform = 'translate(' + Math.round(x + 18 + w > W - 8 ? x - w - 14 : x + 18) + 'px,' + Math.round(clamp(y - h / 2, 8, H - h - 8)) + 'px)'; t.classList.add('show');
    }

    /* =====================================================================
       Éléments communs aux fiches
       ===================================================================== */
    _plate(g) { const cv = el('canvas', { role: 'img', 'aria-label': 'Planche : ' + GG.describe(g) }); this._paint(cv, (c, w, h, u) => drawPlate(c, g, w, h, u)); return el('div', { cls: 'plate' }, cv); }
    _dna(g) {
      let hot = -1; const cv = el('canvas', { role: 'img', 'aria-label': 'Signature ADN, 64 gènes' }), draw = () => { const c = cv.getContext('2d'); c.clearRect(0, 0, cv.width, cv.height); drawDna(c, g, cv.width, cv.height, hot); };
      this._paint(cv, (c, w, h) => drawDna(c, g, w, h));
      cv.addEventListener('pointermove', e => {
        const r = cv.getBoundingClientRect(), x = e.clientX - r.left; let i = 0; while (i < 63 && dnaX(i + 1, r.width)[0] <= x) i++;
        if (i !== hot) { hot = i; draw(); } const l = GG.LOCI[i], t = al => GG.geneText(i, g.value(i, al), g.kind);
        this._tip(e.clientX, r.top - 40, GG.geneLabel(i, g.kind) + ' : ' + GG.geneText(i, GG.expressed(g, i), g.kind), [['var(--mother)', t(0), ''], ['var(--father)', t(1), '']]);
      });
      cv.addEventListener('pointerleave', () => { hot = -1; draw(); this._tip(null); });
      const key = (c, t) => el('span', {}, c && el('i', { style: 'background:' + c }), t);
      return el('div', { cls: 'gc-dna' }, cv, el('p', {}, key('var(--mother)', 'allèle maternel'), key('var(--father)', 'paternel'), g.origin && key('var(--mutation)', 'muté'), key(null, 'pâle : peu exprimé')));
    }
    _facts(rows) { return el('dl', { cls: 'gc-facts' }, rows.filter(Boolean).map(([t, d]) => el('div', {}, el('dt', { text: t }), el('dd', { text: d })))); }

    /* =====================================================================
       Semencier
       ===================================================================== */
    _p_graines() {
      const inv = this.inv, packs = [...inv.seeds.map((p, i) => ({ key: 's' + p.id, p, i, seed: true })), ...inv.cuttings.map((p, i) => ({ key: 'c' + p.id, p, i, seed: false }))];
      const head = this._header('Semencier', packs.length ? 'Les graines de vos croisements et les rameaux prélevés.' : '');
      if (!packs.length) {
        const cv = el('canvas', { style: 'width:18.2em;height:5.6em', 'aria-hidden': 'true' }), r = new GG.RNG(11), a = GG.founder('campanule', r), b = GG.founder('marguerite', r), kid = GG.cross(a, b, r);
        this._paint(cv, (c, w, h) => { const s = h * 0.78, y = h * 0.11; c.drawImage(flowerArt(a, s), 0, y, s, s); c.drawImage(flowerArt(b, s), h * 1.12, y, s, s); c.drawImage(flowerArt(kid, h), w - h, 0, h, h); c.fillStyle = '#a5b096'; c.font = h * 0.24 + 'px Bahnschrift, "Segoe UI", sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('×', h * 0.95, h / 2); c.fillText('=', h * 2.07, h / 2); });
        return [head, el('div', { cls: 'gc-body' }, el('div', { cls: 'gc-empty' }, cv, el('strong', { text: 'Pas encore de graines' }),
          el('p', { text: 'Prenez le pinceau, touchez une fleur ouverte pour en prélever le pollen, puis déposez-le sur une autre. Les graines qui en naissent arrivent ici, dans un sachet au nom de leurs deux parents.' }),
          el('p', { text: 'Le sécateur, lui, prélève des rameaux à greffer ou à bouturer.' })))];
      }
      const cur = inv.seeds[inv.seedIndex]; let s = packs.find(q => q.key === this.sel.pack); if (!s) { s = packs.find(q => q.seed && q.p === cur) || packs[0]; this.sel.pack = s.key; this.sel.kid = 0; }
      const card = q => {
        const g = q.seed ? q.p.genomes[0] : q.p.genome, n = q.seed ? q.p.genomes.length : 1, held = q.seed ? q.i === inv.seedIndex : q.i === inv.cuttingIndex;
        return el('button', { cls: 'gc-pack', 'aria-pressed': String(q === s), 'data-k': q.key, title: held ? 'En main' : null, on: { click: () => { this.sel.pack = q.key; this.sel.kid = 0; this.kids = { mode: 'seeds', roll: 0 }; this._draw(); }, dblclick: () => this._take(q) } },
          held && el('span', { cls: 'hand' }), g ? this._portrait(g) : el('canvas'), el('span', { cls: 'name', text: q.p.name || (g ? GG.speciesName(g) : 'Sachet') }), el('span', { cls: 'qty num', text: q.seed ? plural(n, 'graine') : q.p.kind === 'T' ? 'greffon' : 'bouture' }));
      };
      const group = (t, list, sub) => list.length ? [el('div', { cls: 'gc-kind' }, el('h3', { text: t }), el('span', { text: sub })), el('div', { cls: 'gc-packs' }, list.map(card))] : null;
      const left = el('div', { cls: 'gc-col', 'data-scroll': 'packs' }, group('Sachets de graines', packs.filter(q => q.seed), 'le point jaune marque le sachet en main'), group('Rameaux', packs.filter(q => !q.seed), 'copies exactes de la plante d\'origine'));
      return [head, el('div', { cls: 'gc-body split' }, left, el('div', { cls: 'gc-col', 'data-scroll': 'sheet' }, this._packSheet(s)))];
    }
    _take(q) {
      const inv = this.inv, t = this.game.tools, L = GG.TOOLS || t && t.TOOLS || [], id = q.seed ? 'semoir' : 'greffoir'; if (q.seed) inv.seedIndex = q.i; else inv.cuttingIndex = q.i;
      let i = L.findIndex ? L.findIndex(x => x.id === id) : -1; if (i < 0) i = q.seed ? 2 : 4; if (t && t.select) t.select(i); GG.emit('inventory'); this.game.closePanel();
    }
    _packSheet(q) {
      const p = q.p, inv = this.inv, all = q.seed ? p.genomes : [p.genome], mode = q.seed ? this.kids.mode : 'kids', rng = new GG.RNG(1 + this.kids.roll * 7919 + GG.hashInt(all[0] ? all[0].dna[8] * 251 + all[0].dna[130] * 7 + all.length : 1));
      if (!all[0]) return el('p', { cls: 'muted', text: 'Ce sachet est vide.' });
      const memo = this._memo || (this._memo = {}), mk = q.key + ':' + mode + ':' + this.kids.roll + ':' + all.length; let kids;
      if (memo.k === mk) kids = memo.v; else { kids = mode === 'seeds' ? all.slice(0, 8) : Array.from({ length: 8 }, () => { const a = rng.int(all.length); let b = rng.int(all.length); if (all.length > 1 && b === a) b = (a + 1) % all.length; return GG.cross(all[a], all[b], rng); }); memo.k = mk; memo.v = kids; }
      const at = Math.min(this.sel.kid, kids.length - 1), g = kids[Math.max(0, at)] || all[0], ph = GG.express(g);
      const title = el('div', { cls: 'name latin', text: p.name || GG.speciesName(all[0]) }), rename = () => {
        const i = el('input', { cls: 'name', value: p.name || '', maxlength: 40, 'aria-label': 'Nom du sachet' }); this.typing = true; let done = false;
        const end = ok => { if (done) return; done = true; this.typing = false; if (ok && i.value.trim()) { p.name = i.value.trim(); GG.emit('inventory'); } this._draw(); const b = this.pageEl.querySelector('[data-k=rename]'); if (b && ok !== null) b.focus(); };
        i.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') end(true); if (e.key === 'Escape') { e.preventDefault(); end(false); } if (e.key === 'Tab') { e.preventDefault(); end(true); } }); i.addEventListener('blur', () => { if (i.isConnected && !done) { done = true; this.typing = false; if (i.value.trim()) p.name = i.value.trim(); GG.emit('inventory'); this._dirty = true; } });
        title.replaceWith(i); i.focus(); i.select();
      };
      const drop = el('button', { cls: 'btn quiet', 'data-k': 'drop', text: q.seed ? 'Vider' : 'Jeter', on: { click: () => {
        if (!drop.classList.contains('warn')) { drop.classList.remove('quiet'); drop.classList.add('warn'); drop.textContent = q.seed ? 'Vider vraiment' : 'Jeter vraiment'; setTimeout(() => { if (drop.isConnected) { drop.classList.remove('warn'); drop.classList.add('quiet'); drop.textContent = q.seed ? 'Vider' : 'Jeter'; } }, 3500); return; }
        const L = q.seed ? inv.seeds : inv.cuttings, i = L.indexOf(p); if (i >= 0) L.splice(i, 1); const f = q.seed ? 'seedIndex' : 'cuttingIndex'; if (inv[f] > i || inv[f] >= L.length) inv[f] = Math.max(0, inv[f] - 1); this.sel.pack = null; GG.emit('inventory'); this._draw();
      } } });
      const m = nameOf(p.mother), f = nameOf(p.father), par = (n, who, label) => { const sp = this.journal && this.journal.get && this.journal.get(n); return el('div', {}, sp && this._portrait(this.journal.genomeOf(sp)), el('div', {}, el('small', { cls: who, text: label }), el('div', { cls: 'latin', text: n }))); };
      const span = (k, fmt) => { let a = 1e9, b = -1e9; for (const x of all) { const v = GG.express(x)[k]; a = Math.min(a, v); b = Math.max(b, v); } const u = fmt(a), v = fmt(b); return u === v ? u : u + ' à ' + v; };
      const glow = all.filter(x => GG.express(x).glow > 0.1).length;
      const kidRow = el('div', { cls: 'row' }, kids.map((k, i) => { const b = el('button', { 'aria-pressed': String(i === at), 'data-k': 'kid' + i, 'aria-label': GG.describe(k), on: { click: () => { this.sel.kid = i; this._draw(); }, pointermove: e => this._tip(e.clientX, e.clientY - 46, GG.describe(k)), pointerleave: () => this._tip(null) } }, this._portrait(k)); return b; }));
      return el('div', { cls: 'gc-sheet' }, this._plate(g),
        el('div', {}, el('div', { cls: 'head' }, title, el('span', { cls: 'status num', text: q.seed ? plural(all.length, 'graine') : 'copie exacte' })), el('p', { cls: 'desc muted', text: (q.seed && kids.length > 1 ? (mode === 'seeds' ? 'Graine ' : 'Enfant ') + (at + 1) + ' : ' + low(GG.describe(g)) : GG.describe(g)) + '.' })),
        el('div', { cls: 'gc-actions' }, el('button', { cls: 'btn primary', 'data-k': 'take', text: q.seed ? 'Semer ces graines' : ph.kind === 'T' ? 'Greffer ce rameau' : 'Prendre cette bouture', on: { click: () => this._take(q) } }), q.seed && el('button', { cls: 'btn', 'data-k': 'rename', text: 'Renommer', on: { click: rename } }), drop),
        m && el('div', { cls: 'gc-parents' }, par(m, 'mother', 'mère'), f ? el('span', { cls: 'x', text: '×' }) : el('span'), f ? par(f, 'father', 'père') : el('span')),
        el('div', { cls: 'gc-kids' }, el('header', {}, el('h3', { text: 'Descendance possible' }), q.seed && this._seg('Descendance', [['seeds', 'Ces graines'], ['kids', 'Leurs enfants']], mode, v => { this.kids = { mode: v, roll: 0 }; this.sel.kid = 0; this._draw(); })),
          kidRow, el('div', { cls: 'say' }, el('p', { text: mode === 'seeds' ? (all.length > 8 ? 'Les huit premières graines du sachet, telles qu\'elles fleuriront.' : 'L\'ADN est déjà fixé : voici comment ces graines fleuriront.') : q.seed && all.length > 1 ? 'Si ces graines se croisaient entre elles : les caractères cachés des grands-parents peuvent resurgir.' : 'Si elle se fécondait elle-même : ses caractères cachés peuvent resurgir.' }),
            mode === 'kids' && el('button', { cls: 'btn quiet', 'data-k': 'roll', text: 'Autre tirage', on: { click: () => { this.kids.roll++; this.sel.kid = 0; this._draw(); } } }))),
        this._facts([['Taille adulte', span('size', size)], ['Pétales', span('petalCount', v => String(v))], ['Floraison', GG.geneText(GG.LOCUS.bloomDate, ph.e[GG.LOCUS.bloomDate], g.kind)], ['Lueur nocturne', glow ? glow === all.length ? 'toutes luisent' : glow + ' sur ' + all.length : 'aucune'], q.seed && p.gen !== undefined && ['Génération', p.gen ? String(p.gen) : 'graines d\'origine']]),
        this._dna(g));
    }

    /* =====================================================================
       Herbier
       ===================================================================== */
    _p_herbier() {
      const j = this.journal, all = j ? j.species : [], F = this.filter, gone = s => !s.alive && !s.seeds;
      const nF = all.filter(s => s.kind === 'F').length, head = this._header('Herbier', all.length ? plural(all.length, 'espèce rencontrée', 'espèces rencontrées') + (nF && nF < all.length ? ' : ' + plural(nF, 'fleur') + ' et ' + plural(all.length - nF, 'arbre') : '') + '.' : '',
        all.length ? this._seg('Filtrer', [['tout', 'Toutes'], ['F', 'Fleurs'], ['T', 'Arbres'], ['mine', 'Vos croisements'], ['gone', 'Disparues']], F, v => { this.filter = v; this._draw(true); }) : null);
      const empty = (a, b) => [head, el('div', { cls: 'gc-body' }, el('div', { cls: 'gc-empty' }, el('strong', { text: a }), el('p', { text: b })))];
      if (!all.length) return empty('Aucune planche pour l\'instant', 'Posez le regard un instant sur une fleur ou sur un arbre du pré : son espèce viendra s\'inscrire ici, avec son portrait et son ADN.');
      const list = all.filter(s => F === 'tout' || F === s.kind || (F === 'mine' && s.mine) || (F === 'gone' && gone(s))).reverse();
      if (!list.length) return F === 'mine' ? empty('Aucun de vos croisements n\'a encore fleuri', 'Semez les graines de votre semencier, donnez-leur un peu d\'eau, puis guettez leur première fleur.') : F === 'gone' ? empty('Aucune espèce n\'a disparu', 'Toutes celles que vous avez rencontrées vivent encore dans le pré, ou y dorment en graines.') : empty('Rien ici pour l\'instant', 'Les arbres se laissent regarder de loin comme de près.');
      let sel = list.find(s => s.name === this.sel.sp); if (!sel) { sel = list[0]; this.sel.sp = sel.name; }
      const qty = s => s.alive ? nf(s.alive) + ' en vie' : s.seeds ? 'en graines' : 'disparue', cells = new Map();
      const grid = el('div', { cls: 'gc-plates' }, list.map(s => {
        const g = j.genomeOf(s), cv = el('canvas', { 'aria-hidden': 'true' }), n = el('span', { cls: 'qty num', text: qty(s) });
        this._paint(cv, (c, w, h) => c.drawImage(cached('c' + g.id + ':' + w + 'x' + h, w, h, (k, a, b) => drawCard(k, g, a, b)), 0, 0));
        const b = el('button', { cls: gone(s) ? 'gone' : '', 'aria-pressed': String(s === sel), 'data-k': 'sp' + s.name, on: { click: () => { this.sel.sp = s.name; for (const [q, e] of cells) e.b.setAttribute('aria-pressed', String(q === s)); side.replaceChildren(this._spSheet(s)); side.scrollTop = 0; } } }, cv, el('span', { cls: 'name' }, s.mine && el('i', { cls: 'gc-mine', title: 'Issue de vos croisements' }), s.name), n);
        cells.set(s, { b, n }); return b;
      }));
      const side = el('div', { cls: 'gc-col', 'data-scroll': 'sheet' }, this._spSheet(sel));
      this.live = () => { for (const [s, e] of cells) { const t = qty(s); if (e.n.textContent !== t) { e.n.textContent = t; e.b.classList.toggle('gone', gone(s)); } } };
      return [head, el('div', { cls: 'gc-body split' }, el('div', { cls: 'gc-col', 'data-scroll': 'sp' }, grid), side)];
    }
    _spSheet(s) {
      const g = this.journal.genomeOf(s), p = GG.express(g), G = k => GG.geneText(GG.LOCUS[k], p.e[GG.LOCUS[k]], g.kind), T = s.kind === 'T', gone = !s.alive && !s.seeds;
      const life = s.alive ? plural(s.alive, 'individu') + ' en vie' + (s.seeds ? ', ' + plural(s.seeds, 'graine') + ' en terre' : '') : s.seeds ? plural(s.seeds, 'graine') + ' en terre, aucune levée' : 'Disparue du pré';
      return el('div', { cls: 'gc-sheet' }, this._plate(g), el('div', {}, el('div', { cls: 'name latin', text: s.name }), el('p', { cls: 'desc muted', text: GG.describe(g) + '.' })),
        el('p', { cls: 'status' + (gone ? ' gone' : ''), text: life + '.' }), s.mine && el('p', {}, el('i', { cls: 'gc-mine' }), 'Née de vos croisements.'),
        this._facts([['Première rencontre', GG.dateText(s.t)], ['Floraison', G('bloomDate') + ', ' + G('bloomLength')], ['Taille adulte', G('size')], ['Longévité', G('longevity')], T ? ['Port', G('tropism')] : ['Inflorescence', G('inflorescence')], ['Graines', G('dispersal')], ['Sol et lumière', G('waterOpt') + (p.shadeTol > 0.55 ? ', supporte l\'ombre' : p.shadeTol < 0.3 ? ', plein soleil' : ', mi-ombre')], ['La nuit', p.glow > 0.1 ? 'luit doucement' : T ? 'ne luit pas' : G('nyctinasty')]]),
        this._dna(g), el('p', { cls: 'muted', style: 'font-size:.88em', text: 'D\'après le premier individu rencontré ; chaque plante de l\'espèce a son propre ADN.' }));
    }

    /* =====================================================================
       Évolution
       ===================================================================== */
    // world.stats -> séries prêtes à tracer (stats.t est en années ; les gènes sont des moyennes de valeurs exprimées, 0..1)
    _series() {
      const s = this.game.world.stats; if (!s || !s.t || s.t.length < 3) return null;
      const n = s.t.length, from = this.range ? s.t[n - 1] - this.range : -1e9; let a = 0; while (a < n - 3 && s.t[a] < from) a++;
      const cut = v => v && v.length === n ? v.slice(a) : null, lines = [], genes = [], add = (L, v, title, sub, f, zero) => { if (v = cut(v)) L.push({ v, title, sub, f, zero }); };
      add(lines, s.herbs, 'Fleurs', 'plantes en vie', nf, true); add(lines, s.trees, 'Arbres', 'arbres en vie', nf, true); add(lines, s.names || s.species, 'Espèces', 'présentes dans le pré', nf, true);
      add(lines, s.diversity, 'Diversité', 'chance que deux fleurs diffèrent', pct, true);
      for (const [k, title, val, f, days] of GENES) { const v = s.genes && cut(s.genes[k]); if (v) genes.push({ v: v.map(val), title, f, days }); }
      const H = cut(s.hues), hue = H && H[0] && H[0].length === 13 ? { bins: HUES, rows: H.map(h => { let sum = 0; for (const v of h) sum += v; return HUES.map(q => sum ? h[q.k] / sum : 0); }) } : null;
      return { t: cut(s.t).map(v => v * YEAR), lines, genes, hue };
    }
    _p_evo() {
      const S = this.series = this._series();
      const head = this._header('Évolution', S ? 'Ce que devient le pré, saison après saison.' : '', S ? [this._seg('Période', [[0, 'Depuis le début'], [20, '20 ans'], [5, '5 ans']], this.range, v => { this.range = v; this._draw(true); }), this._seg('Présentation', [[false, 'Courbes'], [true, 'Tableau']], this.table, v => { this.table = v; this._draw(true); })] : null);
      if (!S) return [head, el('div', { cls: 'gc-body' }, el('div', { cls: 'gc-empty' }, el('strong', { text: 'Il faut un peu de recul' }), el('p', { text: 'Le pré est recensé à chaque saison. Revenez après quelques mois : les premières courbes seront tracées.' })))];
      if (this.table) return [head, el('div', { cls: 'gc-body evo', 'data-scroll': 'evo', tabindex: 0, 'data-k': 'table' }, this._evoTable(S))];
      const fig = c => { c.val = el('span', { cls: 'v num' }); c.host = el('div', { cls: 'host', tabindex: 0, role: 'img', 'data-arrows': 1, 'data-k': 'ch' + c.title }); return c.el = el('figure', { cls: 'gc-chart' + (c.wide ? ' wide' : '') }, el('header', {}, el('h3', { text: c.title }), c.val), c.sub && el('div', { cls: 'sub', text: c.sub }), c.host); };
      this.charts = [...S.lines]; if (S.hue) this.charts.push({ title: 'Couleur des pétales', sub: 'part de chaque couleur parmi les fleurs, dans sa teinte réelle', wide: true, hue: S.hue }); this.charts.push(...S.genes);
      return [head, el('div', { cls: 'gc-body evo', 'data-scroll': 'evo' }, el('div', { cls: 'gc-charts' }, this.charts.map((c, i) => [S.genes.length && c === S.genes[0] && el('h3', { cls: 'gc-over', text: 'Quelques gènes, en moyenne sur toutes les fleurs' }), fig(c)])))];
    }
    _evoTable(S) {
      const cols = [...S.lines, ...S.genes], idx = []; let y = -1; S.t.forEach((t, i) => { const q = Math.floor(t / YEAR); if (q !== y) { y = q; idx.push(i); } }); if (idx[idx.length - 1] !== S.t.length - 1) idx.push(S.t.length - 1);
      const top = i => { if (!S.hue) return null; let b = 0; S.hue.rows[i].forEach((v, k) => { if (v > S.hue.rows[i][b]) b = k; }); const h = S.hue.bins[b]; return el('td', {}, el('i', { style: 'background:' + h.css }), h.name + ', ' + Math.round(S.hue.rows[i][b] * 100) + ' %'); };
      return el('table', { cls: 'gc-table' }, el('thead', {}, el('tr', {}, el('th', { text: 'Date' }), cols.map(c => el('th', { text: c.title })), S.hue && el('th', { text: 'Couleur dominante' }))),
        el('tbody', {}, idx.reverse().map(i => el('tr', {}, el('td', { text: 'An ' + GG.yearNumber(S.t[i]) + (i === S.t.length - 1 ? ', ' + GG.seasonText(S.t[i]) : '') }), cols.map(c => el('td', { text: c.f(c.v[i]) })), top(i)))));
    }
    // tracé en SVG, une fois la largeur connue ; un même curseur parcourt tous les graphiques
    _plot() {
      const S = this.series, C = this.charts; if (!C || !S) return; const t = S.t, n = t.length, t0 = t[0], t1 = t[n - 1];
      const nice = (a, b, k) => { const raw = (b - a) / k || 1, p = Math.pow(10, Math.floor(Math.log10(raw))), m = raw / p, st = (m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * p, r = []; for (let v = Math.ceil(a / st - 1e-9) * st; v <= b + st * 1e-6; v += st) r.push(v); return r; };
      for (const c of C) {
        const W = Math.max(120, c.host.clientWidth), H = c.wide ? 168 : 118, R = c.wide ? 4 : 7, B = 20, P = 8; let lo = 0, hi = 1, ticks = [[0, '0 %'], [0.5, '50 %'], [1, '100 %']];
        if (!c.hue) {
          const a = Math.min(...c.v), b = Math.max(...c.v), m = (b - a) * 0.18 || Math.abs(b) * 0.1 || 1; lo = c.zero ? 0 : a >= 0 ? Math.max(0, a - m) : a - m; hi = b + (b - lo) * 0.1; if (hi <= lo) hi = lo + 1;
          ticks = c.days ? nice(lo * YEAR, hi * YEAR, 2.4).map(d => [d / YEAR, 'jour ' + Math.round(d)]) : nice(lo, hi, 2.4).map(v => [v, c.f(v)]);
        }
        const L = Math.ceil(Math.max(...ticks.map(q => q[1].length)) * 5.9) + 9, x = v => L + (v - t0) / (t1 - t0) * (W - L - R), y = v => P + (1 - (v - lo) / (hi - lo)) * (H - P - B), g = svg('svg', { viewBox: '0 0 ' + W + ' ' + H, height: H, 'aria-hidden': 'true' }); c.x = x; c.y = y;
        // années en abscisse
        const y0 = Math.ceil(t0 / YEAR), y1 = Math.floor(t1 / YEAR), room = Math.max(1, Math.floor((W - L) / 46)), st = [1, 2, 5, 10, 20, 50, 100].find(q => (y1 - y0) / q <= room) || 200;
        if (c.hue) {
          const K = c.hue.bins.length, lo = new Float32Array(n);
          for (let k = 0; k < K; k++) { let any = false, d = '', back = ''; for (let i = 0; i < n; i++) { const a = lo[i], b = a + c.hue.rows[i][k]; if (b - a > 0.0005) any = true; d += (i ? 'L' : 'M') + x(t[i]).toFixed(1) + ' ' + y(b).toFixed(1); back = 'L' + x(t[i]).toFixed(1) + ' ' + y(a).toFixed(1) + back; lo[i] = b; } if (any) g.append(svg('path', { d: d + back + 'Z', fill: c.hue.bins[k].css, stroke: '#1b251c', 'stroke-width': 1 })); }
        } else {
          for (const [v] of ticks) if (v > lo) { const q = Math.round(y(v)) + 0.5; g.append(svg('line', { class: 'grid', x1: L, x2: W - R, y1: q, y2: q })); }
          const path = c.v.map((v, i) => (i ? 'L' : 'M') + x(t[i]).toFixed(1) + ' ' + y(v).toFixed(1)).join('');
          g.append(svg('path', { class: 'wash', d: path + 'L' + x(t1).toFixed(1) + ' ' + y(lo) + 'L' + x(t0).toFixed(1) + ' ' + y(lo) + 'Z' }), svg('path', { class: 'line', d: path }));
          c.dot = svg('circle', { class: 'dot', r: 4.5 }); g.append(c.dot);
        }
        for (const [v, txt] of ticks) { const e = svg('text', { x: L - 7, y: Math.min(H - B, y(v) + 4), 'text-anchor': 'end' }); e.textContent = txt; g.append(e); }
        g.append(svg('line', { class: 'axis', x1: L, x2: W - R, y1: H - B + 0.5, y2: H - B + 0.5 }));
        for (let q = Math.ceil((y0 + 1) / st) * st; q <= y1 + 1; q += st) { const px = x((q - 1) * YEAR); if (px < L + 12 || px > W - 14) continue; const e = svg('text', { x: px, y: H - 5, 'text-anchor': 'middle' }); e.textContent = 'An ' + q; g.append(svg('line', { class: 'axis', x1: Math.round(px) + 0.5, x2: Math.round(px) + 0.5, y1: H - B, y2: H - B + 4 }), e); }
        c.cross = svg('line', { class: c.hue ? 'cross on-hue' : 'cross', y1: P, y2: H - B, visibility: 'hidden' }); g.insertBefore(c.cross, c.dot || null); c.host.replaceChildren(g);
        const near = e => { const r = c.host.getBoundingClientRect(), v = t0 + (e.clientX - r.left - L) / (W - L - R) * (t1 - t0); let a = 0, b = n - 1; while (b - a > 1) { const m = (a + b) >> 1; if (t[m] < v) a = m; else b = m; } return v - t[a] < t[b] - v ? a : b; };
        c.host.onpointermove = e => { const i = near(e); this._cross(i, c, e.clientX, c.host.getBoundingClientRect().top + 50); }; c.host.onpointerleave = () => this._cross(-1);
        c.host.onkeydown = e => { if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return; const i = clamp((this.at === undefined || this.at < 0 ? n - 1 : this.at) + (e.key === 'ArrowLeft' ? -1 : 1), 0, n - 1), r = c.host.getBoundingClientRect(); this._cross(i, c, r.left + x(t[i]), r.top + 50); }; c.host.onblur = () => this._cross(-1);
        c.host.setAttribute('aria-label', c.hue ? 'Répartition des couleurs de pétales, de l\'an ' + GG.yearNumber(t0) + ' à l\'an ' + GG.yearNumber(t1) : c.title + ' : de ' + c.f(c.v[0]) + ' à ' + c.f(c.v[n - 1]) + ', de l\'an ' + GG.yearNumber(t0) + ' à l\'an ' + GG.yearNumber(t1));
      }
      this._cross(-1);
    }
    _cross(i, on, px, py) {
      const S = this.series, C = this.charts; if (!C) return; const last = S.t.length - 1, k = i < 0 ? last : i; this.at = i; this.hovering = i >= 0;
      for (const c of C) {
        const X = c.x(S.t[k]); c.cross.setAttribute('visibility', i < 0 ? 'hidden' : 'visible'); c.cross.setAttribute('x1', Math.round(X) + 0.5); c.cross.setAttribute('x2', Math.round(X) + 0.5);
        if (c.hue) { let b = 0; c.hue.rows[k].forEach((v, q) => { if (v > c.hue.rows[k][b]) b = q; }); c.val.textContent = c.hue.bins[b].name + ', ' + Math.round(c.hue.rows[k][b] * 100) + ' %'; }
        else { c.dot.setAttribute('cx', X); c.dot.setAttribute('cy', c.y(c.v[k])); c.val.textContent = c.f(c.v[k]); }
      }
      if (i < 0) { this._tip(null); return; }
      const rows = on.hue ? on.hue.rows[k].map((v, q) => [v, q]).filter(a => a[0] >= 0.005).sort((a, b) => b[0] - a[0]).slice(0, 9).map(([v, q]) => [on.hue.bins[q].css, Math.round(v * 100) + ' %', on.hue.bins[q].name]) : [[null, on.f(on.v[k]), on.title.toLowerCase()]];
      this._tip(px, py, GG.dateText(S.t[k]), rows);
    }

    /* =====================================================================
       Observations et chronique
       ===================================================================== */
    _p_obs() {
      const j = this.journal, G = GG.GOAL_GROUPS || [], done = j.doneCount, r = new GG.RNG(8), ids = GG.founderIds('F');
      const item = (g, i) => {
        const ok = g.done !== null, pr = ok ? '' : j.progress(g.id); let mark = el('span', { cls: 'ring', 'aria-hidden': 'true' });
        if (ok) { const f = this._stamp || (this._stamp = {}); const fl = f[g.id] || (f[g.id] = GG.founder(ids[(GG.hashInt(g.id.charCodeAt(0) * 31 + g.id.length * 7 + g.id.charCodeAt(2)) + i) % ids.length], r)); mark = this._portrait(fl); }     // une observation faite fleurit
        return el('li', { cls: ok ? 'done' : '' }, mark, el('div', {}, el('div', { cls: 't', text: g.title }), el('div', { cls: 'h', text: ok ? GG.dateText(g.done) : g.hint + (pr ? ' ' + pr + '.' : '') })));
      };
      return [this._header('Observations', done === j.goals.length ? 'Tout a été vu. Le pré, lui, continue.' : done ? done + ' sur ' + j.goals.length + (done > 1 ? ' sont notées' : ' est notée') + '. Rien ne presse.' : 'Quelques scènes à guetter, si le cœur vous en dit. Rien ne presse.'),
        el('div', { cls: 'gc-body' }, el('div', { cls: 'gc-col', style: 'height:100%', 'data-scroll': 'obs', tabindex: 0, 'data-k': 'obs' }, el('div', { cls: 'gc-goals' }, G.map(([id, t]) => { const L = j.goals.filter(g => g.group === id); return el('section', {}, el('h3', {}, t, el('span', { cls: 'num', text: L.filter(g => g.done !== null).length + ' sur ' + L.length })), el('ul', {}, L.map(item))); }))))];
    }
    _p_log() {
      const j = this.journal, L = j.log, head = this._header('Chronique', L.length ? 'Ce qui s\'est passé dans le pré, que vous l\'ayez vu ou non.' : '');
      if (!L.length) return [head, el('div', { cls: 'gc-body' }, el('div', { cls: 'gc-empty' }, el('strong', { text: 'La page est encore blanche' }), el('p', { text: 'La mort d\'un grand arbre, une branche qui change de couleur, la première fleur d\'un de vos croisements : les événements du pré s\'écriront ici d\'eux-mêmes.' })))];
      const years = []; for (let i = L.length - 1; i >= 0; i--) { const y = GG.yearNumber(L[i].t); if (!years.length || years[years.length - 1][0] !== y) years.push([y, []]); years[years.length - 1][1].push(L[i]); }
      const link = (n, t) => j.get(n) ? el('button', { text: n, 'data-k': 'lg' + t + n, title: 'Voir la planche', on: { click: () => { this.sel.sp = n; this.filter = 'tout'; this._go('herbier'); } } }) : el('i', { text: n });
      const text = l => { const p = el('p'); let s = l.text; for (const n of l.sp ? l.sp.split('|') : []) { const at = s.indexOf(n); if (at < 0) continue; p.append(s.slice(0, at), link(n, l.t)); s = s.slice(at + n.length); } p.append(s, el('small', { text: GG.seasonText(l.t) })); return p; };
      return [head, el('div', { cls: 'gc-body' }, el('div', { cls: 'gc-col', style: 'height:100%', 'data-scroll': 'log', tabindex: 0, 'data-k': 'log' }, el('div', { cls: 'gc-log' }, years.map(([y, a]) => el('section', {}, el('h3', { text: 'An ' + y }), el('ol', {}, a.map(l => { const li = el('li', { cls: l.kind, html: ICONS[l.kind] || ICONS.note }); li.append(text(l)); return li; })))))))];
    }
  }
  GG.Carnet = Carnet; GG.carnetArt = { flowerArt, drawPlate, drawCard, drawDna, drawHerb, drawTree, grown };
})(globalThis.GG);
