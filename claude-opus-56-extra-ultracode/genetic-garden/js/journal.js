/* Genetic Garden — le journal : ce que le joueur a vu. Logique pure (ni DOM ni THREE), l'interface est dans carnet.js.
   species : espèces rencontrées, dans l'ordre des rencontres
   log     : chronique datée du pré, du plus ancien au plus récent
   goals   : observations facultatives, chacune constatée par un événement ou un état réel du jeu */
'use strict';
(function (GG) {
  const { CFG } = GG, YEAR = CFG.YEAR;
  const MAX_LOG = 200, MAX_SPECIES = 700, MAX_MINE = 1600;
  const nf = n => String(Math.round(n)).replace(/\B(?=(\d{3})+$)/g, '\u202f');
  const metres = h => h.toFixed(1).replace('.', ',') + ' m';
  const list = a => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' et ' + a[a.length - 1];
  const de = GG.de, vieux = n => (/^[AEIOUÉ]/.test(n) ? 'vieil ' : 'vieux ') + n;
  const nameOf = x => !x ? '' : typeof x === 'string' ? x : x.name || '';

  // empreinte d'un ADN, pour reconnaître les enfants du joueur même après une sauvegarde
  const print = g => { let h = 2166136261; const d = g.dna; for (let i = 0; i < d.length; i++) h = Math.imul(h ^ d[i], 16777619); return h >>> 0; };
  // écart perçu entre deux couleurs de pétales (distance OKLab)
  const petalGap = (a, b) => Math.sqrt((a.petalL - b.petalL) ** 2 + (a.petalC - b.petalC) ** 2 + 2 * a.petalC * b.petalC * (1 - Math.cos((a.petalHue - b.petalHue) * Math.PI / 180)));

  /* ---------- dates ---------- */
  const PARTS = [['début du printemps', 'plein printemps', 'fin du printemps'], ["début de l'été", 'plein été', "fin de l'été"], ["début de l'automne", 'plein automne', "fin de l'automne"], ["début de l'hiver", 'plein hiver', "fin de l'hiver"]];
  GG.yearNumber = t => Math.floor(t / YEAR) + 1;                       // l'an 1 est la première année du pré
  GG.seasonText = t => { const f = ((t % YEAR) + YEAR) % YEAR / YEAR * 4, s = Math.floor(f); return PARTS[s & 3][Math.min(2, Math.floor((f - s) * 3))]; };
  GG.dateText = t => 'An ' + GG.yearNumber(t) + ', ' + GG.seasonText(t);

  /* ---------- observations ---------- */
  GG.GOAL_GROUPS = [['temps', 'Prendre le temps'], ['visites', 'Petites visites'], ['vies', 'Le cours des vies'], ['heredite', "L'hérédité"], ['mains', 'De vos mains']];
  const GOALS = [
    ['aube', 'temps', 'Contempler un lever de soleil, assis dans l\'herbe', 'Asseyez-vous (C) face au soleil levant. N, maintenu, avance l\'heure du jour.'],
    ['mare', 'temps', 'Rester un moment assis au bord de la mare', 'L\'eau est au creux du pré ; C pour s\'asseoir sur la berge.'],
    ['promenade', 'temps', 'Se laisser promener sans toucher à rien', 'F confie vos pas au hasard ; une minute suffit.'],
    ['feuilles', 'temps', 'Se tenir sous un arbre qui perd ses feuilles', 'À l\'automne, sous une couronne, en levant les yeux.'],
    ['neige', 'temps', 'Voir tomber la première neige', 'En hiver, certains jours seulement, et quand le temps passe doucement.'],
    ['saisons', 'temps', 'Être là pour les quatre saisons', 'Un an dure huit minutes ; T accélère le temps.'],
    ['papillon', 'visites', 'Voir un papillon se poser tout près de soi', 'Restez immobile parmi des fleurs ouvertes.'],
    ['abeille', 'visites', 'Suivre une même abeille sur trois fleurs', 'Gardez-la des yeux : elle ne va jamais très loin.'],
    ['fecondation', 'visites', 'Surprendre un insecte en train de féconder une fleur', 'Il doit déjà porter le pollen d\'une cousine.'],
    ['aigrette', 'visites', 'Voir une aigrette partir au vent', 'Les capitules mûrs lâchent leurs graines les jours de vent.'],
    ['eclosion', 'vies', 'Assister à l\'éclosion d\'une fleur', 'Choisissez un bouton bien gonflé et attendez.'],
    ['sommeil', 'vies', 'Trouver une fleur refermée pour la nuit', 'Certaines dorment, d\'autres non : c\'est dans leur ADN.'],
    ['pousse', 'vies', 'Repérer un arbre né cette année', 'Il est plus petit que les fleurs qui l\'entourent.'],
    ['doyen', 'vies', 'Saluer un arbre de plus de vingt-cinq ans', 'Peu d\'arbres vivent aussi longtemps.'],
    ['chute', 'vies', 'Voir tomber un arbre', 'Un arbre mort reste debout un an ou deux, puis cède.'],
    ['adn', 'heredite', 'Regarder un arbre à travers la vision ADN', 'V : chaque couleur est un ADN différent.'],
    ['mutante', 'heredite', 'Trouver une branche qui a muté', 'Son ADN n\'est plus celui du tronc. La vision ADN la trahit.'],
    ['variante', 'heredite', 'Trouver une branche dont les fleurs ont changé de couleur', 'Au printemps, sur les grands arbres en fleurs.'],
    ['lueur', 'heredite', 'Trouver une fleur qui luit dans la nuit', 'Le gène est récessif : il faut le recevoir des deux parents.'],
    ['vingt', 'heredite', 'Réunir vingt espèces dans l\'herbier', 'Il suffit de les regarder un instant.'],
    ['croisement', 'mains', 'Marier deux espèces différentes', 'Au pinceau : du pollen de l\'une sur le cœur de l\'autre.'],
    ['semis', 'mains', 'Semer une graine et la voir lever', 'Le semoir, puis un peu d\'eau et quelques jours.'],
    ['hybride', 'mains', 'Voir fleurir un enfant de vos croisements', 'Il ressemblera à ses deux parents, et à aucun des deux.'],
    ['greffe', 'mains', 'Réussir une greffe', 'Un rameau pris au sécateur, posé au greffoir sur un autre arbre.'],
    ['greffon', 'mains', 'Voir fleurir votre greffon', 'Il garde l\'ADN de son arbre d\'origine.'],
  ];

  class Journal {
    constructor(game) {
      this.game = game; this.species = []; this.log = []; this._sp = new Map();
      this.goals = GOALS.map(g => ({ id: g[0], group: g[1], title: g[2], hint: g[3], done: null }));
      this._goal = new Map(this.goals.map(g => [g.id, g]));
      this.version = 0;                    // change quand une liste change : l'interface sait quand se redessiner
      this.unread = { species: 0, log: 0, goals: 0 };   // nouveautés depuis la dernière lecture de chaque page
      this._mine = new Map();              // empreintes des graines issues des croisements du joueur -> 1, ou 2 si semée
      this._bloomed = new Set();           // espèces hybrides du joueur dont la première fleur est notée
      this._seasons = 0;                   // saisons vécues, un bit par saison
      this._rec = null; this._recT = -1e9; this._mutT = -1e9; this._last = null;
      this._hold = {}; this._queue = []; this._discT = 0; this._aim = null; this._aimT = 0;
      this._opening = []; this._trail = new Map(); this._tick = 0; this._slow = 0;
      this._cen = null; this._cenAt = -1e9; this.census = null; this._lost = [];
      this._listen();
    }
    get world() { return this.game.world; }
    get doneCount() { let n = 0; for (const g of this.goals) if (g.done !== null) n++; return n; }

    /* =====================================================================
       Événements
       ===================================================================== */
    _listen() {
      const on = (ev, fn) => GG.on(ev, (a, b, c, d) => { try { fn(a, b, c, d); } catch (e) { if (!this._err) { this._err = true; console.error('[journal] ' + ev, e); } } });
      on('target', t => { this._aim = t && t.plant ? t : null; this._aimT = 0; });
      on('use', (tool, target, res) => this._use(tool, target, res));
      on('plant:birth', p => this._birth(p));
      on('herb:bloom', h => this._bloom(h));
      on('plant:death', (p, why) => this._death(p, why));
      on('tree:toppled', t => this._toppled(t));
      on('mutation', (t, s) => this._mutation(t, s));
      on('insect:visit', (b, p, seg, ok) => this._visit(b, p, ok));
      on('seed:release', s => { if (s.pappus && s.from && this._near(s.from[0], s.from[1], s.from[2], 8)) this.achieve('aigrette'); });
      on('season', () => this._census());
      on('year', () => { this._yearDue = true; });
    }
    get _here() { const s = this.game.state; return s === 'play' || s === 'photo'; }
    // le joueur est-il à moins de r mètres du point, et le regarde-t-il ? cone : cosinus minimal
    _near(x, y, z, r, cone) {
      if (!this._here) return false;
      const cam = this.game.gfx && this.game.gfx.camera, q = (cam && cam.position) || (this.game.player && this.game.player.pos); if (!q) return false;
      const dx = x - q.x, dy = y - q.y, dz = z - q.z, d = Math.hypot(dx, dy, dz); if (d > r) return false;
      if (d < 0.6 || !cam || !cam.matrixWorld) return true;
      const e = cam.matrixWorld.elements; return -(dx * e[8] + dy * e[9] + dz * e[10]) / d > (cone === undefined ? 0.55 : cone);
    }
    get _seated() {
      const p = this.game.player; if (!p || !p.pos || (p.speedNow || 0) > 0.15) return false;
      return p.pos.y - GG.terrain.height(p.pos.x, p.pos.z) < 1.3;
    }
    get _night() { const g = this.game.gfx; return g && g.u ? g.u.uNight.value : 0; }

    _use(tool, target, r) {
      if (!r || !r.ok) return;
      if (tool === 'pinceau' && r.genomes) {
        for (const g of r.genomes) this._own(g, 1);
        const a = nameOf(r.mother), b = nameOf(r.father); if (a && b && a !== b && r.genomes.length) this.achieve('croisement');
      } else if (tool === 'semoir') { const g = r.seed && r.seed.genome || r.genome; if (g) { const k = print(g); if (this._mine.has(k)) this._mine.set(k, 2); else this._sown = (this._sown || new Set()).add(k); } }
      else if (tool === 'greffoir' && r.seg) this.achieve('greffe');
    }
    _own(g, v) { this._mine.set(print(g), v); if (this._mine.size > MAX_MINE) this._mine.delete(this._mine.keys().next().value); }
    isMine(g) { return this._mine.size > 0 && this._mine.has(print(g)); }

    _birth(p) {
      if (!this._mine.size && !this._sown) return; const k = print(p.genome);
      if (this._mine.get(k) === 2 || (this._sown && this._sown.has(k))) this.achieve('semis');
    }
    _bloom(h) {
      if (this._opening.length < 24 && this._near(h.x, h.y + 0.2, h.z, 7, 0.3)) this._opening.push(h);
      if (this.isMine(h.genome)) this._firstFlower(h);
    }
    _firstFlower(p) {
      this.achieve('hybride'); const n = GG.speciesName(p.genome), sp = this.meet(p, true); if (sp) sp.mine = true;
      if (this._bloomed.has(n)) return; this._bloomed.add(n);
      this.note('Première fleur ' + de(n) + ', né' + (p.kind === 'T' ? '' : 'e') + ' de vos croisements' + this._where(p.x, p.z) + '. ' + GG.describe(p.genome) + '.', 'hybride', n);
    }
    _where(x, z) {
      const q = GG.terrain.pondDist(x, z); if (q < 1.9) return ', au bord de la mare';
      const r = Math.max(Math.abs(x), Math.abs(z)); return r > 41 ? ', le long de la clôture' : r < 13 ? ', au milieu du pré' : '';
    }
    _death(p, why) {
      if (p.kind !== 'T' || p.height < 5 || p.age < YEAR * 7) return;
      const n = GG.speciesName(p.genome), y = Math.round(p.age / YEAR), w = this._where(p.x, p.z), k = GG.hashInt(p.id * 7 + 3) & 3, of = y + ' ans et ' + metres(p.height);
      const dna = new Set(p.segs.map(s => s.genome)).size, own = dna > 2 ? 'portaient ' + dna + ' ADN différents.' : 'portaient tous le même ADN.';
      this.note(why !== 'âge' ? (why === 'déraciné' ? 'Vous avez déterré un ' + n + ' de ' + of : 'Un ' + n + ' de ' + of + ' a dépéri') + w + '. Ses ' + p.segs.length + ' rameaux ' + own
        : k === 0 ? 'Un ' + n + ' de ' + of + ' s\'est éteint de vieillesse' + w + '. Il reste debout, sans feuilles.' : k === 1 ? n + ' : le grand arbre de ' + of + ' n\'a plus refait de feuilles' + w + '.'
        : k === 2 ? 'Mort d\'un ' + n + ' de ' + y + ' ans' + w + '. Ses ' + p.segs.length + ' rameaux ' + own : 'Un ' + n + ' né il y a ' + y + ' ans s\'est desséché' + w + ', haut de ' + metres(p.height) + '.', 'mort', n);
    }
    _toppled(t) {
      if (this._near(t.x, t.y + Math.min(3, t.height * 0.5), t.z, 60, 0.35)) this.achieve('chute');
      if (t.height < 3.5 || t.deathCause === 'déraciné') return; const n = GG.speciesName(t.genome), w = this._where(t.x, t.z);
      const k = GG.hashInt(t.id * 11 + 5) & 3;
      this.note(k === 0 ? 'Le ' + vieux(n) + ' est tombé' + w + '. La lumière revient à cet endroit.' : k === 1 ? 'Chute du ' + vieux(n) + w + ' ; son bois nourrira le sol.'
        : k === 2 ? 'Un craquement' + w + ' : le ' + vieux(n) + ' est à terre.' : 'Mort depuis plus d\'un an, le ' + vieux(n) + ' a fini par céder' + w + '.', 'chute', n);
    }
    // une branche dont les fleurs changent nettement de couleur : rare, donc digne d'être notée
    _mutation(tree, seg) {
      const w = this.world; if (!w || !seg.parent || w.time - this._mutT < 40 || seg.pot < 3 || tree.dead || tree.height < 2.2) return;
      const a = seg.parent.ph, b = seg.ph; if (petalGap(a, b) < 0.15) return;
      const ca = GG.petalColorName(a), cb = GG.petalColorName(b); if (ca === cb) return;
      this._mutT = w.time; const n = GG.speciesName(tree.genome);
      this.note('Mutation sur un ' + n + this._where(tree.x, tree.z) + ' : une branche neuve fleurira ' + cb + ', quand le reste de l\'arbre fleurit ' + ca + '.', 'mutation', n);
    }
    _visit(b, p, fertile) {
      if (!p || !this._here) return;
      const y = p.kind === 'T' ? null : p.y + (p.height || 0.4); if (y === null) return;
      if (b.type === 'papillon' && this._near(p.x, y, p.z, 3.5)) this.achieve('papillon');
      if (fertile && this._near(p.x, y, p.z, 5)) this.achieve('fecondation');
      if ((b.type === 'abeille' || b.type === 'bourdon') && this._goal.get('abeille').done === null) {
        if (!this._near(p.x, y, p.z, 7, 0.6)) { this._trail.delete(b.id); return; }
        const tr = this._trail.get(b.id) || []; if (tr[tr.length - 1] !== p.id) tr.push(p.id); this._trail.set(b.id, tr);
        if (tr.length >= 3) { this.achieve('abeille'); this._trail.clear(); } else if (this._trail.size > 40) this._trail.delete(this._trail.keys().next().value);
      }
    }

    /* =====================================================================
       Espèces
       ===================================================================== */
    // inscrit l'espèce d'une plante dans l'herbier ; renvoie sa planche
    meet(plant, quiet) {
      const n = GG.speciesName(plant.genome); let sp = this._sp.get(n);
      if (!sp) {
        if (this.species.length >= MAX_SPECIES) return null;
        sp = { name: n, kind: plant.kind, dna: GG.genomeToString(plant.genome), t: this.world.time, alive: 1, seeds: 0, peak: 1, lost: false, mine: this.isMine(plant.genome), _g: plant.genome };
        const c = this.census && this.census.get(n); if (c) { sp.alive = c[0]; sp.seeds = c[1]; }
        this.species.push(sp); this._sp.set(n, sp); this.version++; this.unread.species++; if (!quiet) this._queue.push(n);
        if (this.species.length >= 20) this.achieve('vingt');
      } else if (!sp.mine && this._mine.size && this.isMine(plant.genome)) { sp.mine = true; this.version++; }
      return sp;
    }
    get(name) { return this._sp.get(name) || null; }
    genomeOf(sp) { return sp._g || (sp._g = GG.genomeFromString(sp.dna, sp.kind)); }

    /* effectifs : on compte le pré par petites tranches, sans à-coup. Les graines en dormance comptent à part :
       une annuelle absente l'hiver n'est pas une espèce éteinte. */
    _census() { const w = this.world; if (!this._cen && w) this._cen = { i: 0, m: new Map(), parts: [w.herbs.slice(), w.trees.slice(), (w.seeds || []).slice()] }; }
    _count(ms) {
      const c = this._cen; if (!c) return; const end = performance.now() + ms; let go = true;
      while (go && c.parts.length) {
        const a = c.parts[0], slot = c.parts.length === 1 ? 1 : 0;
        for (; c.i < a.length && go; c.i++) {
          if ((c.i & 7) === 7) go = performance.now() < end; const p = a[c.i]; if (!p || !p.genome || p.dead || p.dying || p.gone) continue;
          const n = GG.speciesName(p.genome); let e = c.m.get(n); if (!e) c.m.set(n, e = [0, 0]); e[slot]++;
        }
        if (c.i >= a.length) { c.parts.shift(); c.i = 0; }
      }
      if (c.parts.length) return;
      this._cen = null; this._cenAt = this.world.time; this.census = c.m;
      for (const sp of this.species) {
        const e = c.m.get(sp.name), a = e ? e[0] : 0, s = e ? e[1] : 0, was = sp.alive + sp.seeds; sp.alive = a; sp.seeds = s; if (a > sp.peak) sp.peak = a;
        // une espèce qui comptait et qui n'est plus : annoncée une seule fois, au bilan du printemps
        if (was > 0 && a + s === 0 && !sp.lost && sp.peak >= (sp.kind === 'T' ? 2 : 8)) { sp.lost = true; this._lost.push(sp.name); }
      }
      this.version++;
    }
    // recensement complet tout de suite (ouverture du carnet) ; au plus une fois tous les deux jours de simulation
    refresh() { if (!this.world || (this.census && Math.abs(this.world.time - this._cenAt) < 2 && !this._cen)) return; this._census(); this._count(1e9); }

    /* =====================================================================
       Chronique
       ===================================================================== */
    // species : nom cité dans le texte (plusieurs : séparés par |), rendu cliquable par le carnet. kind : 'mort' | 'chute' | 'hybride' | 'mutation' | 'record' | 'saison' | 'extinction' | 'note'
    note(text, kind, species) {
      const key = text.replace(/[\d\u202f,]+/g, '#'), t = this.world ? this.world.time : 0;
      for (let i = this.log.length - 1, n = 0; i >= 0 && n < 14; i--, n++) if (this.log[i].k === key) return false;       // pas de redite
      this.log.push({ t, text, kind: kind || 'note', sp: species || '', k: key }); if (this.log.length > MAX_LOG) this.log.splice(0, this.log.length - MAX_LOG);
      this.version++; this.unread.log++; return true;
    }
    // bilan du printemps : deux chiffres et ce qui a changé depuis l'an passé
    _spring() {
      const w = this.world; let herbs = 0; const hue = new Map();
      for (const h of w.herbs) { if (h.dying || h.gone) continue; herbs++; const c = GG.petalColorName(h.ph); hue.set(c, (hue.get(c) || 0) + 1); }
      let trees = 0; for (const t of w.trees) if (!t.dead) trees++;
      const top = [...hue].sort((a, b) => b[1] - a[1])[0], now = { herbs, trees, color: top ? top[0] : '' }, p = this._last; this._last = now;
      const lost = this._lost.filter(n => { const q = this._sp.get(n); return q && !q.alive && !q.seeds; }); this._lost = [];
      if (lost.length) { const L = lost.length > 3 ? [lost[0], lost[1]] : lost; this.note(lost.length === 1 ? lost[0] + ' n\'est pas reparu au printemps. Il en reste une planche dans l\'herbier.' : lost.length + ' espèces de l\'herbier n\'ont pas reparu au printemps : ' + list(lost.length > 3 ? [...L, (lost.length - 2) + ' autres'] : L) + '.', 'extinction', L.join('|')); }
      if (!p) return; const dt = trees - p.trees, r = herbs / Math.max(1, p.herbs);
      const head = nf(herbs) + ' fleurs et ' + trees + ' arbres au réveil du pré';
      this.note(p.color && now.color && p.color !== now.color ? head + '. La couleur dominante, l\'an passé ' + p.color + ', est maintenant ' + now.color + '.'
        : r < 0.72 ? head + ' : l\'hiver a été rude pour les fleurs.' : r > 1.35 ? head + ' : les semis de l\'automne ont bien pris.'
        : dt >= 2 ? head + ', soit ' + dt + ' arbres de plus qu\'au printemps dernier.' : dt <= -2 ? head + ', soit ' + -dt + ' arbres de moins qu\'au printemps dernier.'
        : head + '.', 'saison');
    }
    _records() {
      const w = this.world; let best = null; for (const t of w.trees) if (!t.dead && (!best || t.height > best.height)) best = t;
      if (!best) return;
      if (!this._rec) { this._rec = { h: best.height, id: best.id }; return; }                                       // premier passage : l'état des lieux, sans l'annoncer
      if (best.height > this._rec.h) {
        const jump = best.height - (this._rec.said || this._rec.h); this._rec.said = this._rec.said || this._rec.h; this._rec.h = best.height;
        if (jump > 0.5 && best.height > 6 && w.time - this._recT > YEAR * 0.9) { this._recT = w.time; this._rec.said = best.height; const n = GG.speciesName(best.genome); this.note('Jamais arbre n\'a été si haut ici : ' + metres(best.height) + ' pour un ' + n + ' de ' + Math.max(1, Math.round(best.age / YEAR)) + ' ans' + this._where(best.x, best.z) + '.', 'record', n); }
      }
    }

    /* =====================================================================
       Observations
       ===================================================================== */
    achieve(id) {
      const g = this._goal.get(id); if (!g || g.done !== null) return false;
      g.done = this.world ? this.world.time : 0; this.version++; this.unread.goals++;
      GG.emit('toast', 'Observation notée : ' + g.title[0].toLowerCase() + g.title.slice(1), 'ok'); return true;
    }
    // avancement en clair, pour les observations qui se comptent
    progress(id) {
      if (id === 'vingt') return this.species.length + ' sur 20';
      if (id === 'saisons') { const n = ['printemps', 'été', 'automne', 'hiver'].filter((s, i) => this._seasons >> i & 1); return n.length ? 'Vues : ' + n.join(', ') : ''; }
      return '';
    }
    // vrai quand la condition a tenu s secondes d'affilée
    _held(id, cond, dt, s) { if (this._goal.get(id).done !== null) return; const v = this._hold[id] = cond ? (this._hold[id] || 0) + dt : 0; if (v >= s) this.achieve(id); }

    _watch(dt) {
      const g = this.game, w = this.world, ww = w.weather || {}, pl = g.player, todo = id => this._goal.get(id).done === null;
      if (!this._here) return;
      this._seasons |= 1 << (w.season & 3); if (this._seasons === 15) this.achieve('saisons');
      const seated = this._seated, night = this._night;
      if (todo('aube')) {
        const s = g.gfx && g.gfx.u && g.gfx.u.uSunDir.value, h = g.sky ? g.sky.hour : 12, e = g.gfx && g.gfx.camera && g.gfx.camera.matrixWorld && g.gfx.camera.matrixWorld.elements;
        let facing = false; if (s && e && h > 4.5 && h < 9 && s.y > -0.08 && s.y < 0.34) { const l = Math.hypot(s.x, s.z) * Math.hypot(e[8], e[10]) || 1; facing = -(s.x * e[8] + s.z * e[10]) / l > 0.7; }
        this._held('aube', seated && facing && night < 0.75, dt, 6);
      }
      if (pl && pl.pos) {
        if (todo('mare')) { const q = GG.terrain.pondDist(pl.pos.x, pl.pos.z); this._held('mare', seated && q > 0.9 && q < 1.55, dt, 8); }
        if (todo('feuilles')) { let under = false; for (const t of w.trees) if (!t.dead && t.fall > 0.08 && t.fall < 0.92 && t.ph.evergreen < 0.5 && t.height > 3 && Math.hypot(t.cx - pl.pos.x, t.cz - pl.pos.z) < t.crown) { under = true; break; } this._held('feuilles', under, dt, 4); }
      }
      this._held('promenade', !!(pl && pl.strolling), dt, 45);
      this._held('neige', (ww.snow || 0) > 0.12, dt, 3);
      // ce que le joueur vise
      const a = this._aim;
      if (a && this._aimT > 0.5) {
        const p = a.plant, y = w.yearFrac;
        if (p.kind === 'F') {
          if (night > 0.5 && p.ph.nyctinasty > 0.5 && p.open > 0.4 && p.wilt < 0.4) this.achieve('sommeil');
          if (night > 0.5 && p.ph.glow > 0.1 && p.blooming) this.achieve('lueur');
          if (p.blooming && this.isMine(p.genome)) this._firstFlower(p);
        } else if (!p.dead) {
          if (g.tools && g.tools.vision > 0.5) this.achieve('adn');
          if (p.age < YEAR && p.height < 0.9) this.achieve('pousse');
          if (p.age > YEAR * 25) this.achieve('doyen');
          const s = a.seg;
          if (s && s !== p.segs[0]) {
            let own = null; for (let q = s; q; q = q.parent) if (q.grafted) { own = q; break; }
            const bloom = GG.bloomCurve(y, s.ph.bloomDate, s.ph.bloomLength) > 0.35 && s.leafy > 0;
            if (own) { if (bloom) this.achieve('greffon'); }
            else if (s.genome.steps > p.genome.steps) { this.achieve('mutante'); if (bloom && petalGap(s.ph, p.ph) > 0.13 && GG.petalColorName(s.ph) !== GG.petalColorName(p.ph)) this.achieve('variante'); }
            if (bloom && night > 0.5 && s.ph.glow > 0.1) this.achieve('lueur');
          }
        }
      }
      // fleurs en train de s'ouvrir sous les yeux du joueur
      for (let i = this._opening.length - 1; i >= 0; i--) {
        const h = this._opening[i], see = this._near(h.x, h.y + (h.height || 0.2), h.z, 7, 0.45);
        if (h.gone || h.dying || !todo('eclosion') || (h.open < 0.05 && h.bloomT < 0)) this._opening.splice(i, 1);
        else if (h.open > 0.8) { if (see) this.achieve('eclosion'); this._opening.splice(i, 1); }
      }
    }

    /* =====================================================================
       Boucle
       ===================================================================== */
    update(dt) {
      const w = this.world; if (!w) return;
      if (this._aim) {                                               // un regard d'un instant suffit, mais pas un simple balayage
        const b = this._aimT; this._aimT += dt; if (b < 0.3 && this._aimT >= 0.3 && this._here) this.meet(this._aim.plant);
      }
      this._discT -= dt;
      if (this._queue.length && this._discT <= 0 && this._here) {    // une annonce à la fois, regroupée
        const q = this._queue, n = q.length, tot = this.species.length; this._discT = tot < 12 ? 9 : 7;
        GG.emit('toast', n === 1 ? 'Nouvelle dans l\'herbier : ' + q[0] : n + ' nouvelles planches dans l\'herbier : ' + (n > 3 ? list([q[0], q[1], (n - 2) + ' autres']) : list(q)), 'decouverte'); this._queue = [];
      }
      if (this._cen) this._count(0.6);
      if ((this._tick += dt) >= 0.25) { this._watch(this._tick); this._tick = 0; }
      if ((this._slow += dt) >= 3) {
        this._slow = 0; this._records(); if (!this._last) this._spring();
        if (this._mine.size) for (const t of w.trees) if (t.mature && !t.dead && !this._bloomed.has(GG.speciesName(t.genome)) && GG.bloomCurve(w.yearFrac, t.ph.bloomDate, t.ph.bloomLength) > 0.4 && this.isMine(t.genome)) this._firstFlower(t);
      }
      if (this._yearDue && w.yearFrac > 0.1) { this._yearDue = false; this._spring(); }     // le bilan attend que le pré ait reverdi
    }

    /* =====================================================================
       Sauvegarde
       ===================================================================== */
    serialize() {
      const goals = {}; for (const g of this.goals) if (g.done !== null) goals[g.id] = Math.round(g.done * 10) / 10;
      return {
        v: 1, species: this.species.map(s => [s.name, s.kind, s.dna, Math.round(s.t * 10) / 10, s.alive, s.seeds, (s.mine ? 1 : 0) + (s.lost ? 2 : 0), s.peak]),
        log: this.log.map(l => [Math.round(l.t * 10) / 10, l.text, l.kind, l.sp]), goals, seasons: this._seasons,
        mine: [...this._mine].map(([k, v]) => k.toString(36) + (v === 2 ? '+' : '')).join(' '), sown: this._sown ? [...this._sown].slice(-300).map(k => k.toString(36)).join(' ') : '',
        bloomed: [...this._bloomed], rec: this._rec, recT: this._recT, mutT: this._mutT, last: this._last, unread: this.unread,
      };
    }
    restore(o) {
      if (!o || o.v !== 1) return;
      this.species = []; this._sp.clear();
      for (const s of o.species || []) { const sp = { name: s[0], kind: s[1], dna: s[2], t: s[3], alive: s[4], seeds: s[5], mine: !!(s[6] & 1), lost: !!(s[6] & 2), peak: s[7] || 1, _g: null }; this.species.push(sp); this._sp.set(sp.name, sp); }
      this.log = (o.log || []).map(l => ({ t: l[0], text: l[1], kind: l[2], sp: l[3] || '', k: l[1].replace(/[\d\u202f,]+/g, '#') }));
      for (const g of this.goals) g.done = o.goals && g.id in o.goals ? o.goals[g.id] : null;
      this._seasons = o.seasons || 0; this._mine = new Map((o.mine || '').split(' ').filter(Boolean).map(s => s.endsWith('+') ? [parseInt(s.slice(0, -1), 36), 2] : [parseInt(s, 36), 1]));
      this._sown = o.sown ? new Set(o.sown.split(' ').map(s => parseInt(s, 36))) : null; this._bloomed = new Set(o.bloomed || []);
      this._rec = o.rec || null; this._recT = o.recT === undefined || o.recT === null ? -1e9 : o.recT; this._mutT = o.mutT === undefined || o.mutT === null ? -1e9 : o.mutT; this._last = o.last || null;
      Object.assign(this.unread, o.unread || {}); this._queue = []; this.census = null; this._cenAt = -1e9; this.version++;
    }
  }
  GG.Journal = Journal;
})(globalThis.GG);
