/* Genetic Garden — l'interface en jeu : réticule, outils, cadran, carte de la plante visée, messages, aide,
   la fiche ADN (panneau 'fiche') et le mode photo. Rien n'est reconstruit à chaque image : seul ce qui change est écrit. */
'use strict';
(function (GG) {
  const { CFG, clamp, clamp01, lerp, damp, LOCI, linToCss } = GG;
  const N = LOCI.length;

  /* =====================================================================
     Petites aides
     ===================================================================== */
  const mk = html => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };
  const esc = s => String(s === undefined || s === null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const txt = (n, s) => { if (n._s !== s) n.textContent = n._s = s; };
  const htm = (n, s) => { if (n._s !== s) n.innerHTML = n._s = s; };
  const flag = (n, c, on) => { on = !!on; const k = '_' + c; if (n[k] !== on) { n[k] = on; n.classList.toggle(c, on); } };
  const style = (n, k, v) => { const q = '$' + k; if (n[q] !== v) { n[q] = v; n.style.setProperty(k, v); } };
  const fr = (x, d) => x.toFixed(d).replace('.', ',').replace('-', '−');
  const plural = (n, s, p) => n + ' ' + (n > 1 ? p || s + 's' : s);
  const pc = x => Math.round(x * 100) + '\u00a0%';
  const css = x => (clamp01(x) * 100).toFixed(1) + '%';      // pour les feuilles de style
  const kbd = k => '<span class="kbd">' + k + '</span>';
  const metres = m => m < 1 ? Math.max(1, Math.round(m * 100)) + ' cm' : fr(m, m < 10 ? 1 : 0) + ' m';
  const store = { get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* stockage indisponible */ } } };

  const dpr = () => clamp(devicePixelRatio || 1, 1, 2);
  // met un canvas à la taille voulue (px CSS) et renvoie son contexte, effacé
  function fit(cv, w, h) {
    const k = dpr(), W = Math.round(w * k), H = Math.round(h * k);
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; cv.style.width = w + 'px'; cv.style.height = h + 'px'; }
    const c = cv.getContext('2d'); c.setTransform(k, 0, 0, k, 0, 0); c.clearRect(0, 0, w, h); return c;
  }
  // vignettes de fleurs : dessinées une fois par génome, les 90 dernières restent en mémoire
  const thumbs = new Map();
  function flower(genome, px) {
    const key = genome.id + ':' + px; let cv = thumbs.get(key);
    if (cv) { thumbs.delete(key); thumbs.set(key, cv); return cv; }
    cv = document.createElement('canvas'); cv.width = cv.height = px; GG.drawFlower(cv.getContext('2d'), genome, px / 2, px / 2, px * 0.48, { rot: -0.5 });
    thumbs.set(key, cv); if (thumbs.size > 90) thumbs.delete(thumbs.keys().next().value); return cv;
  }
  const paintFlower = (cv, g, size) => { const id = g.id + ':' + size; if (cv._g === id) return; cv._g = id; fit(cv, size, size).drawImage(flower(g, Math.round(size * dpr())), 0, 0, size, size); };

  /* =====================================================================
     Dire l'état d'une plante en français
     ===================================================================== */
  function ageText(d) {
    if (d < CFG.YEAR) return plural(Math.max(1, Math.round(d)), 'jour');
    const y = Math.floor(d / CFG.YEAR), s = Math.floor(d % CFG.YEAR / CFG.SEASON); return plural(y, 'an') + (y < 5 && s ? ' et ' + plural(s, 'saison') : '');
  }
  const deLatin = n => GG.de(n).slice(0, -n.length) + '<em class="latin">' + esc(n) + '</em>';
  const nameOf = p => p.label || GG.speciesName(p.genome);           // un hybride semé par le joueur garde son étiquette
  const lost = p => !p || p.gone || (p.dead && p.sink >= 1);
  function stageText(p, w) {
    const y = w.yearFrac;
    if (p.kind === 'T') {
      if (p.dead) return p.lean > 0.5 ? 'mort, couché : il retourne au sol' : 'mort, encore debout';
      const who = p.height < 1.2 ? 'jeune plant' : !p.mature ? 'jeune arbre' : p.age > p.life * 0.82 ? 'vieil arbre' : 'arbre adulte';
      const s = p.mature && GG.bloomCurve(y, p.ph.bloomDate, p.ph.bloomLength) > 0.2 ? 'en fleurs' : p.fall > 0.85 || p.leaf < 0.12 ? 'sans feuilles' : p.autumn > 0.35 ? "aux couleurs d'automne" : p.leaf < 0.6 ? 'qui débourre' : 'en feuilles';
      return who + ' ' + s;
    }
    if (p.dying) return 'se dessèche';
    if (p.open > 0.35) return p.wilt < 0.4 ? 'en fleur' : p.seedhead > 0.5 ? 'en graines' : 'défleurie';
    if (p.bud > 0.25) return 'en boutons';
    return p.g < 0.24 ? (y > 0.72 || y < 0.06) && p.age > 30 ? "en rosette d'hiver" : 'jeune pousse' : p.g < 0.72 ? 'en croissance' : 'en feuilles';
  }
  const healthText = p => p.dead || p.dying ? 'en fin de vie' : p.health > 0.85 ? 'pleine santé' : p.health > 0.6 ? 'bonne santé' : p.health > 0.3 ? 'santé fragile' : 'santé critique';
  const healthNow = p => p.dead || p.dying ? 0 : clamp01(p.health);
  const segName = s => s.depth ? 'Tronçon ' + (s.depth + 1) + ' depuis le sol' : 'Tronc';
  const chain = s => { const a = []; for (; s; s = s.parent) a.unshift(s); return a; };

  /* =====================================================================
     Dire un gène en français
     ===================================================================== */
  const B = 'ACGT';
  const val = (g, i) => GG.geneText(i, GG.expressed(g, i), g.kind);
  // effet d'une différence entre deux génomes sur un gène ; seen : le mot change, mute : rien ne s'exprime
  function change(i, A, C) {
    const x = GG.expressed(A, i), y = GG.expressed(C, i), a = GG.geneText(i, x, A.kind), b = GG.geneText(i, y, C.kind);
    const p = a.split(' '), q = b.split(' '); if (a !== b) while (p.length > 1 && q.length > 1 && p[p.length - 1] === q[q.length - 1]) { p.pop(); q.pop(); }      // « 7,5 → 7,2 m » plutôt que « 7,5 m → 7,2 m »
    return { i, a, b, a2: p.join(' '), d: y - x, seen: a !== b, mute: Math.abs(y - x) < 0.004 || a.startsWith('muet') };
  }
  const changes = (A, C) => GG.changedLoci(A, C).map(i => change(i, A, C)).sort((p, q) => q.seen - p.seen || Math.abs(q.d) - Math.abs(p.d));
  const effectText = c => c.seen ? c.a2 + ' → ' + c.b : c.a + (c.mute ? ', mutation masquée' : ', à peine modifié');
  // gènes de couleur : la teinte qu'ils donnent réellement
  const TINT = { petalHue: 'colA', petalSat: 'colA', petalLight: 'colA', hueShift: 'colB', centerHue: 'colC', leafHue: 'colLeaf', leafTone: 'colLeaf', barkHue: 'colBark', barkTone: 'colBark', autumnHue: 'colAutumn', fruitHue: 'colFruit' };
  const tint = (g, i) => { let k = TINT[LOCI[i].key]; if (k === 'colBark' && g.kind === 'F') k = LOCI[i].key === 'barkHue' ? 'colStem' : null; return k ? linToCss(GG.express(g)[k]) : null; };
  const dot = col => col ? '<i class="hud-dot" style="background:' + col + '"></i>' : '';
  // le même génome si les deux copies du gène étaient celles d'un seul parent : montre la couleur portée par un allèle
  function pure(g, i, al) { const d = new Uint8Array(g.dna), o = i * 4; d[o] = d[o + 2] = g.dna[o + al * 2]; return new GG.Genome(d, g.kind); }
  // part de chaque allèle dans ce qui s'exprime
  function weights(g, i) {
    const o = i * 4, d = g.dna, m = LOCI[i].mode; if (m === 'd') return d[o + 3] > d[o + 1] ? [0, 1] : [1, 0];
    if (m === 'r') return d[o] === d[o + 2] ? [0.5, 0.5] : d[o] < d[o + 2] ? [1, 0] : [0, 1];
    const a = (0.12 + d[o + 1] / 15) ** 2, b = (0.12 + d[o + 3] / 15) ** 2; return [a / (a + b), b / (a + b)];
  }
  const isHet = (g, i) => Math.abs(g.dna[i * 4] - g.dna[i * 4 + 2]) > 6;
  function whyText(g, i) {
    const w = weights(g, i), m = LOCI[i].mode, d0 = g.dominance(i, 0), d1 = g.dominance(i, 1);
    if (g.dna[i * 4] === g.dna[i * 4 + 2]) return 'Ses deux parents lui ont transmis la même valeur.';
    if (m === 'd') return 'Gène à dominance stricte : seul l\'allèle ' + (w[1] ? 'du père' : 'de la mère') + " s'exprime (" + Math.max(d0, d1) + ' contre ' + Math.min(d0, d1) + ').';
    if (m === 'r') return 'Gène récessif : il ne se montre que si les deux copies sont fortes. La plus faible décide.';
    return 'Les deux allèles se mélangent, à la mesure de leur dominance : ' + pc(w[0]) + ' mère, ' + pc(w[1]) + ' père.';
  }
  // six bases en couleur ; ref : les bases d'avant, ce qui diffère ressort en violet
  function seqHtml(bases, ref) { let s = ''; for (let k = 0; k < 6; k++) { const mu = ref && ref[k] !== bases[k]; s += '<b class="' + bases[k] + (k > 3 ? ' do' : '') + (mu ? ' mu' : '') + '">' + bases[k] + '</b>'; } return s; }

  /* Origine des allèles d'une plante née de graine : pour chaque brin, quel brin du parent, et quelles mutations.
     Renvoie [mère, père] ; null quand le génome du parent n'est pas connu. */
  function parentGenome(world, ref) {
    if (ref && ref.genome) return ref.genome; const p = ref && world.byId && world.byId(ref.id); if (!p || !p.genome) return null;
    if (ref.genomeId && p.segs && p.genome.id !== ref.genomeId) { const s = p.segs.find(q => q.genome.id === ref.genomeId); if (s) return s.genome; }
    return p.genome;
  }
  function origins(world, plant) {
    return [plant.mother, plant.father].map((ref, al) => {
      const P = parentGenome(world, ref); if (!P) return null; const g = plant.genome, src = new Int8Array(N), mut = new Map();
      for (let i = 0; i < N; i++) {
        const o = i * 4, v = g.dna[o + al * 2], d = g.dna[o + al * 2 + 1], e0 = P.dna[o] === v && P.dna[o + 1] === d, e1 = P.dna[o + 2] === v && P.dna[o + 3] === d;
        src[i] = e0 && e1 ? 2 : e0 ? 0 : e1 ? 1 : 3;
        if (src[i] === 3) { const s = GG.alleleBases(g, i, al), dist = q => { const t = GG.alleleBases(P, i, q); let n = 0; for (let k = 0; k < 6; k++) n += t[k] !== s[k]; return n; }, q = dist(1) < dist(0) ? 1 : 0; src[i] = q; mut.set(i, GG.alleleBases(P, i, q)); }
      }
      for (let c = 0; c < 8; c++) { for (let j = 1; j < 8; j++) if (src[c * 8 + j] === 2) src[c * 8 + j] = src[c * 8 + j - 1]; for (let j = 6; j >= 0; j--) if (src[c * 8 + j] === 2) src[c * 8 + j] = src[c * 8 + j + 1]; if (src[c * 8] === 2) for (let j = 0; j < 8; j++) src[c * 8 + j] = 0; }
      if (mut.size > 16) return null;                               // ce n'est pas le bon génome (branche disparue depuis)
      let cross = 0; for (let i = 0; i < N; i++) if (i % 8 && src[i] !== src[i - 1]) cross++;
      return { genome: P, src, mut, cross };
    });
  }
  // descendance encore présente dans le pré
  function kin(world, p) {
    const is = q => (q.mother && q.mother.id === p.id) || (q.father && q.father.id === p.id); let n = 0, s = 0;
    for (const q of world.trees) if (is(q)) n++; for (const q of world.herbs) if (is(q)) n++; if (world.seeds) for (const q of world.seeds) if (is(q)) s++;
    return { n, s };
  }

  /* =====================================================================
     Conditions du sol comparées aux besoins
     ===================================================================== */
  const gauge = label => '<div class="hud-g"><span>' + label + '</span><div class="tr"><i></i><b></b></div><em></em></div>';
  const setGauge = (n, v, lo, hi, text, ok) => { style(n, '--v', css(clamp01(v))); style(n, '--a', css(clamp01(lo))); style(n, '--b', css(clamp01(hi))); txt(n.lastElementChild, text); flag(n, 'ko', !ok); };
  const waterWord = v => v < 0.3 ? 'sec' : v < 0.55 ? 'frais' : v < 0.85 ? 'humide' : "gorgé d'eau";
  function fillSoil(box, world, x, z, plant) {
    if (!world.soilAt) { box.hidden = true; return; } box.hidden = false;
    const s = world.soilAt(x, z), g = box.children, p = plant && plant.ph; let top = 0, tips = 0;
    if (plant && plant.segs && !plant.dead) for (const q of plant.segs) if (!q.kids.length) { top += q.light; tips++; } if (tips) s.light = top / tips;      // pour un arbre : la lumière que reçoivent ses rameaux, pas l'ombre à son pied
    const T = p && plant.kind === 'T', o = p ? p.waterOpt : 0.5, tol = T ? 0.2 : 0.15, need = !p ? 0 : T ? lerp(0.46, 0.1, p.shadeTol) : lerp(0.62, 0.13, p.shadeTol);
    const dw = s.moisture - o, wOk = Math.abs(dw) < tol, food = !p ? 0.3 : T ? 0.3 : 0.12 + 0.2 * p.e[0] + 0.1 * p.e[1] + 0.07 * p.e[62], hot = p && !T && p.shadeTol > 0.7 && s.light > 0.85;
    setGauge(g[0], s.moisture, p ? o - tol : 0, p ? o + tol : 0, !p ? waterWord(s.moisture) : wOk ? 'lui convient' : dw < 0 ? 'trop sec' : 'trop humide', wOk || !p);
    setGauge(g[1], s.fertility, p ? food : 0, p ? 1 : 0, p && s.fertility < food ? 'trop pauvre' : s.fertility < 0.3 ? 'maigre' : s.fertility < 0.6 ? 'correcte' : 'riche', !p || s.fertility >= food);
    setGauge(g[2], s.light, p ? need : 0, p ? 1 : 0, !p ? (s.light > 0.75 ? 'plein soleil' : s.light > 0.4 ? 'mi-ombre' : 'ombre') : hot ? 'trop vive' : s.light >= need ? (s.light > 0.75 ? 'plein soleil' : 'suffisante') : 'trop sombre', !p || (s.light >= need && !hot));
  }
  const SOIL = gauge('Eau') + gauge('Fertilité') + gauge('Lumière');

  /* =====================================================================
     Icônes
     ===================================================================== */
  const svg = (d, c) => '<svg viewBox="0 0 20 20" class="' + (c || 'ic') + '" aria-hidden="true">' + d + '</svg>';
  const CLOUD = '<path d="M6 13.2h7.6a2.9 2.9 0 0 0 .5-5.8 4.2 4.2 0 0 0-8-.8A3.35 3.35 0 0 0 6 13.2z"/>';
  const WEATHER = {
    clair: '<circle cx="10" cy="10" r="3.3"/><path d="M10 3v1.8M10 15.200v1.800M3 10h1.800M15.200 10h1.800M5.050 5.050l1.300 1.300M13.650 13.650l1.300 1.300M5.050 14.950l1.300-1.300M13.650 6.350l1.300-1.300"/>',
    lune: '<path d="M14.800 12.300A6 6 0 0 1 7.700 5.200a6 6 0 1 0 7.100 7.100z"/>',
    'voilé': '<circle cx="10" cy="8" r="3.200"/><path d="M4 13.500h12M6 16h8"/>', nuageux: CLOUD,
    pluie: CLOUD + '<path d="M7 15l-.7 2M10.300 15l-.7 2M13.600 15l-.7 2"/>', averse: CLOUD + '<path d="M7.500 14.700l-1.200 3.300M11 14.700l-1.200 3.300M14.500 14.700l-1.200 3.300"/>',
    brume: '<path d="M3.500 7h9M6 10h10.500M3.500 13h8M13.500 13h3"/>', neige: CLOUD + '<path d="M7 16v.1M10 17.300v.1M13 16v.1" stroke-width="2.200"/>',
  };
  const WNAME = { clair: 'ciel clair', 'voilé': 'ciel voilé', nuageux: 'nuages', pluie: 'pluie', averse: 'averse', brume: 'brume', neige: 'neige' };

  /* =====================================================================
     Aide des premières minutes : une suggestion à la fois
     ===================================================================== */
  const HINTS = [
    { id: 'marcher', t: kbd('Z') + kbd('Q') + kbd('S') + kbd('D') + ' pour marcher, la souris pour regarder', ok: h => h.walked > 6 },
    { id: 'viser', t: "Approchez-vous d'une fleur et visez-la : elle se présente", ok: h => h.card.seen > 1.2 },
    { id: 'fiche', t: kbd('E') + ' ouvre la fiche ADN de la plante visée', ok: h => h.did.fiche },
    { id: 'outil', t: 'La molette, ou ' + kbd('1') + ' à ' + kbd('9') + ", change d'outil", ok: h => h.did.outil },
    { id: 'pollen', t: 'Avec le pinceau, un clic sur une fleur ouverte prélève son pollen', ok: h => h.inv && h.inv.pollen },
    { id: 'croiser', t: 'Déposez ce pollen sur une autre fleur ouverte : leurs deux ADN se mêleront dans les graines', when: h => h.inv && h.inv.pollen, ok: h => h.did.croiser },
    { id: 'semer', t: 'Le semoir met vos graines en terre. ' + kbd('X') + ' change de sachet', when: h => h.inv && h.inv.seeds && h.inv.seeds.length, ok: h => h.did.semer },
    { id: 'temps', t: kbd('T') + ' accélère le temps, ' + kbd('R') + ' le ralentit', ok: h => h.did.temps },
    { id: 'vision', t: kbd('V') + ' vision ADN : une teinte par génome. Regardez un arbre, branche après branche', ok: h => h.did.vision },
    { id: 'promenade', t: kbd('F') + ' promenade : le pré défile, il suffit de regarder', ok: h => h.did.promenade },
    { id: 'carnet', t: kbd('Tab') + ' ouvre le carnet du pré', ok: h => h.did.carnet },
  ];

  const SEASON_COL = ['#a6d86a', '#f2c84b', '#e0935a', '#b7d3e6'];
  const arc = (r, a, b) => { const p = t => (Math.sin(t * GG.TAU) * r).toFixed(2) + ' ' + (-Math.cos(t * GG.TAU) * r).toFixed(2); return 'M' + p(a) + 'A' + r + ' ' + r + ' 0 0 1 ' + p(b); };

  /* =====================================================================
     HUD
     ===================================================================== */
  class Hud {
    constructor(game) {
      this.game = game; this.mode = ''; this.nudge = 0; this.walked = 0; this.did = {}; this.shift = 0; this.barT = 0; this.passT = 0; this.queue = []; this.toasts = []; this.discT = 0;
      this.card = { key: '', shown: '', t: 0, r: 0, seen: 0 }; this.hint = { cur: null, t: 0, gap: 4, out: 0, done: store.get('genetic-garden:aide') || {} };
      this.ui = document.getElementById('ui') || document.body.appendChild(mk('<div id="ui"></div>'));
      const r = this.root = this.ui.appendChild(mk(`<div class="hud" data-mode="off">
        <div class="hud-ret"><svg viewBox="-24 -24 48 48" aria-hidden="true"><circle class="r0" r="8.500"/><circle class="bg" r="17"/><circle class="r1" r="17" pathLength="100" transform="rotate(-90)"/><circle class="pt" r="1.600"/></svg><p class="hud-prompt"></p></div>
        <div class="hud-dial panel"><div class="tx"><p class="se"></p><p class="ho"><span></span><i class="we"></i><span></span></p><p class="sp"><i></i><i></i><i></i><i></i><span></span></p></div>
          <svg viewBox="-42 -42 84 84" aria-hidden="true"><defs><clipPath id="hudsky"><circle r="26"/></clipPath></defs>
            ${SEASON_COL.map((c, i) => '<path class="ye" d="' + arc(35, i / 4 + 0.012, (i + 1) / 4 - 0.012) + '" stroke="' + c + '"/>').join('')}
            <g clip-path="url(#hudsky)"><rect class="sky" x="-26" y="-26" width="52" height="52"/><g class="hr"><circle class="sun" cy="-17" r="5"/><path class="moon" d="M3.200 19.500a4.600 4.600 0 1 1-4-6.600 3.900 3.900 0 0 0 4 6.600z"/></g><path class="gr" d="M-27 5q13-6 27-2.500t27-1.500v28h-54z"/></g>
            <g class="da"><circle cy="-35" r="4.200"/></g></svg></div>
        <aside class="hud-card panel" aria-live="off"><div class="hd"><canvas></canvas><div><p class="latin nm"></p><p class="ds"></p></div></div>
          <p class="st"></p><div class="hl"><i></i><span></span></div><div class="sg"><p class="s1"></p><p class="s2"></p><ul></ul></div><div class="so">${SOIL}</div><p class="ke">${kbd('E')} fiche ADN</p></aside>
        <div class="hud-toasts" aria-live="polite"></div><p class="hud-disc" aria-live="polite"></p><p class="hud-hint panel"></p><p class="hud-pass"></p>
        <div class="hud-bar"><div class="de"><p class="nm"><b></b><span></span></p><div class="co"><canvas></canvas><span></span></div></div><ol class="sl"></ol></div>
      </div>`));
      const $ = s => r.querySelector(s);
      this.n = {
        ring: $('.r1'), ret: $('.hud-ret'), prompt: $('.hud-prompt'), dial: $('.hud-dial'), season: $('.se'), hour: $('.ho span'), we: $('.we'), temp: $('.ho span:last-child'), speed: $('.sp'), speedT: $('.sp span'), years: r.querySelectorAll('.ye'), sky: $('.sky'), hr: $('.hr'), day: $('.da'),
        card: $('.hud-card'), cFlower: $('.hud-card canvas'), cName: $('.hud-card .nm'), cDesc: $('.hud-card .ds'), cHead: $('.hud-card .hd'), cState: $('.hud-card .st'), cHealth: $('.hud-card .hl'), cHealthT: $('.hud-card .hl span'), cSeg: $('.hud-card .sg'), s1: $('.s1'), s2: $('.s2'), cList: $('.hud-card ul'), cSoil: $('.hud-card .so'), cKey: $('.hud-card .ke'),
        toasts: $('.hud-toasts'), disc: $('.hud-disc'), hint: $('.hud-hint'), pass: $('.hud-pass'), bar: $('.hud-bar'), tName: $('.de b'), tHint: $('.de .nm span'), tCo: $('.de .co'), tCv: $('.de canvas'), tCt: $('.co span'), slots: $('.sl'),
      };
      this.slots = null; this.sheet = new Sheet(this); this.photo = new Photo(this); this._events();
    }
    get inv() { return this.game.tools && this.game.tools.inv; }

    _events() {
      const g = this.game, on = GG.on;
      on('toast', (t, k) => this.toast(t, k)); on('tool', () => { this.did.outil = true; this._tool(true); }); on('inventory', () => this._tool(true));
      on('speed', () => { this.did.temps = true; }); on('use', (id, tg, r) => { if (r && r.ok !== false) { if (id === 'pinceau' && r.genomes) this.did.croiser = true; if (id === 'semoir' && !r.genomes) this.did.semer = true; } });
      on('panel', (now, old) => { if (now === 'fiche') { this.did.fiche = true; this.sheet.show(); } else if (old === 'fiche') this.sheet.hide(); if (now === 'carnet') this.did.carnet = true; });
      on('state', s => { this.nudge = 0; if (s !== 'photo' && this.photo.on) this.photo.leave(); });
      on('settings', s => { if (this._hints0 === false && s.hints) { this.hint.done = {}; store.set('genetic-garden:aide', {}); } this._hints0 = s.hints; });
      on('unlock', () => { if (this.photo.on && !this.photo.free) setTimeout(() => this.photo.close(), 0); });     // Échap en photo : on revient au pré, pas à la pause
      const typing = e => e.target && e.target.matches && e.target.matches('input[type=text],input[type=number],textarea,select');
      addEventListener('keydown', e => {
        if (e.ctrlKey || e.metaKey || e.altKey || typing(e)) return; const k = (e.key || '').toLowerCase(), st = g.state, sheet = g.panel === 'fiche';
        if (st === 'photo' && this.photo.key(e, k)) return;
        if (st !== 'play' && st !== 'photo' && !sheet) return;
        if (k === 'n') { this.nudge = Math.max(this.nudge, 0.01); return; } if (e.repeat) return;
        if (k === 't') this._speed(1); else if (k === 'r') this._speed(-1);
        else if (k === 'e' && st !== 'photo') sheet ? g.closePanel() : this.inspect();
        else if (k === 'h' && !sheet) this.toggle(); else if (k === 'p' && st === 'play') this.photo.open();
      });
      addEventListener('keyup', e => { if ((e.key || '').toLowerCase() === 'n') this.nudge = 0; }); addEventListener('blur', () => { this.nudge = 0; });
    }
    _speed(d) { const w = this.game.world, i = clamp(w.speedIndex + d, 0, CFG.SPEEDS.length - 1); if (i !== w.speedIndex && w.setSpeed) w.setSpeed(i); this.did.temps = true; }
    inspect() { const t = this.game.tools && this.game.tools.target; if (t && t.plant) this.openSheet(t.plant, t.seg); else this.toast('Visez une plante pour lire son ADN', 'non'); }
    openSheet(plant, seg) { if (!plant) return; this.sheet.set(plant, seg); if (this.game.panel === 'fiche') this.sheet.show(); else this.game.openPanel('fiche'); }
    toggle() { const g = this.game; g.uiVisible = g.uiVisible === false; if (g.uiVisible) return; if (!this._hid) { this._hid = true; this.passing(kbd('H') + " pour retrouver l'interface", 3); } }
    // mention passagère, lisible même quand le reste est caché
    passing(html, s) { htm(this.n.pass, html); this.passT = s; flag(this.n.pass, 'show', true); }

    /* --- messages --- */
    toast(text, kind) {
      if (!text) return; if (kind === 'decouverte') { this.queue.push(text); if (this.queue.length > 3) this.queue.shift(); return; }
      const same = this.toasts.find(t => t.text === text); if (same) { same.t = 3.6; same.n.classList.remove('out'); return; }
      const n = mk('<p class="' + (kind || 'info') + '"></p>'); n.textContent = text; this.n.toasts.appendChild(n); this.toasts.push({ n, text, t: 2.6 + Math.min(3, text.length * 0.035) });
      if (this.toasts.length > 4) this.toasts.shift().n.remove();
    }
    _messages(dt) {
      for (let i = this.toasts.length - 1; i >= 0; i--) { const t = this.toasts[i]; t.t -= dt; if (t.t < 0) { t.n.remove(); this.toasts.splice(i, 1); } else if (t.t < 0.35) flag(t.n, 'out', true); }
      if (this.mode !== 'play' && this.mode !== 'stroll') flag(this.n.disc, 'show', false);                      // les découvertes attendent que la vue soit dégagée
      else if (this.discT > 0) { this.discT -= dt; flag(this.n.disc, 'show', this.discT > 0.9); } else if (this.queue.length) { txt(this.n.disc, this.queue.shift()); this.discT = this.queue.length ? 4.2 : 6; }
      if (this.passT > 0 && (this.passT -= dt) <= 0) flag(this.n.pass, 'show', false);
    }

    /* --- outils --- */
    _list() { const t = this.game.tools; return t && (t.TOOLS || GG.TOOLS || (GG.Tools && GG.Tools.TOOLS)) || []; }
    _tool(wake) {
      const t = this.game.tools, L = this._list(); if (!t || !L.length) return; const inv = t.inv || {};
      if (!this.slots) { this.n.slots.innerHTML = L.map((o, i) => '<li>' + (o.icon || '') + '<small>' + (i + 1) + '</small><i></i></li>').join(''); this.slots = [...this.n.slots.children]; }
      for (let i = 0; i < L.length; i++) flag(this.slots[i], 'cur', i === t.current);
      const badge = (id, n, col) => { const i = L.findIndex(o => o.id === id); if (i < 0) return; const b = this.slots[i].lastElementChild; txt(b, n ? String(n) : ''); flag(b, 'on2', !!(n || col)); style(b, 'background', col || 'var(--text)'); flag(b, 'co', !!col); };
      const seeds = inv.seeds || [], cuts = inv.cuttings || [], po = inv.pollen;
      badge('pinceau', 0, po && linToCss(po.color || GG.express(po.genome).colA)); badge('semoir', seeds.length); badge('greffoir', cuts.length);
      const cur = L[t.current] || L[0], n = this.n; txt(n.tName, cur.name); txt(n.tHint, cur.hint || '');
      let g = null, h = ''; const many = (l, i, w) => l.length > 1 ? ' <small>' + w + ' ' + (i + 1) + ' sur ' + l.length + ', ' + kbd('X') + ' suivant</small>' : '';
      if (cur.id === 'pinceau') { if (po) { g = po.genome; h = dot(linToCss(po.color || GG.express(po.genome).colA)) + 'pollen ' + deLatin(po.name) + ' <small>' + kbd('Maj') + '+' + kbd('Clic') + ' en prélever un autre</small>'; } }
      else if (cur.id === 'semoir') { const i = inv.seedIndex || 0, s = seeds[i]; if (s) { g = s.genomes && s.genomes[0]; h = '<em class="latin">' + esc(s.name) + '</em>, ' + plural(s.genomes ? s.genomes.length : 0, 'graine') + many(seeds, i, 'sachet'); } else h = 'Aucun sachet : fécondez une fleur, ou récoltez des graines mûres'; }
      else if (cur.id === 'greffoir') { const i = inv.cuttingIndex || 0, s = cuts[i]; if (s) { g = s.genome; h = (s.kind === 'F' ? 'bouture ' : 'greffon ') + deLatin(s.name) + many(cuts, i, ''); } else h = 'Aucun greffon ni bouture : coupez une branche ou une fleur au sécateur'; }
      htm(n.tCt, h); flag(n.tCo, 'show', !!h); n.tCv.style.display = g ? '' : 'none'; if (g) paintFlower(n.tCv, g, 34);
      flag(n.bar, 'full', !!g); if (wake) this.barT = 0;
    }

    /* --- cadran --- */
    _dial() {
      const g = this.game, w = g.world, s = g.sky, n = this.n, we = w.weather || {}, h = s && s.hour !== undefined ? s.hour : 12;
      txt(n.season, w.seasonName + ', an ' + (w.year + 1)); const m = Math.floor((h % 1) * 6) * 10; txt(n.hour, Math.floor(h) % 24 + ' h ' + (m < 10 ? '00' : m));
      const el = s && s.sunElevation !== undefined ? Math.sin(s.sunElevation * Math.PI / 180) : Math.sin((h - 6) / 24 * GG.TAU), day = s && s.daylight !== undefined ? s.daylight : clamp01(el * 4 + 0.35), kind = we.kind || 'clair', ico = kind === 'clair' && day < 0.25 ? 'lune' : kind;
      if (this._ico !== ico) { this._ico = ico; n.we.innerHTML = svg(WEATHER[ico] || WEATHER.clair); n.we.title = WNAME[kind] || kind; }
      txt(n.temp, Math.round(we.temp === undefined ? 15 : we.temp) + ' °C');
      const sp = w.speedIndex === undefined ? 1 : w.speedIndex; if (this._sp !== sp) { this._sp = sp; for (let i = 0; i < 4; i++) flag(n.speed.children[i], 'on2', i < sp); txt(n.speedT, sp ? 'temps ×' + CFG.SPEEDS[sp] : 'temps arrêté'); flag(n.speed, 'stop', !sp); }
      if (this._season !== w.season) { this._season = w.season; n.years.forEach((p, i) => flag(p, 'cur', i === w.season)); }
      const a = Math.round(w.yearFrac * 720) / 2; if (this._ya !== a) { this._ya = a; n.day.setAttribute('transform', 'rotate(' + a + ')'); }
      const b = Math.round((h - 12) * 15); if (this._ha !== b) { this._ha = b; n.hr.setAttribute('transform', 'rotate(' + b + ')'); }
      const q = Math.round(day * 24), low = Math.round(clamp01(1 - Math.abs(el) * 3.5) * 8); if (this._dq !== q * 9 + low) { this._dq = q * 9 + low; const k = q / 24, z = low / 8 * 0.55, c = (x, y, o) => Math.round(lerp(lerp(x, y, k), o, z * (0.35 + 0.65 * k))); n.sky.setAttribute('fill', 'rgb(' + c(20, 120, 232) + ',' + c(30, 176, 158) + ',' + c(58, 220, 118) + ')'); }
    }

    /* --- carte de la plante visée --- */
    _card(dt) {
      const t = this.game.tools, tg = t && t.target, C = this.card, L = this._list(), loupe = t && L[t.current] && L[t.current].id === 'loupe'; let p = null, s = null, soil = false;
      if (tg && tg.plant && !lost(tg.plant) && (loupe || tg.dist < 3.2)) { p = tg.plant; s = p.kind === 'T' ? tg.seg || p.segs[0] : null; } else if (tg && tg.kind === 'sol' && loupe && tg.point && this.game.world.soilAt) soil = true;
      const key = p ? p.id * 1e6 + (s ? s.id : 0) : soil ? -1 : 0; if (key !== C.key) { C.key = key; C.t = 0; } C.t += dt; C.r -= dt; if (p) C.seen += dt;
      if (key && C.t > 0.13 && C.shown !== key) { C.shown = key; C.r = 0; p ? this._cardPlant(p, s) : this._cardSoil(); flag(this.n.card, 'show', true); }
      else if (!key && C.shown && C.t > 0.45) { C.shown = 0; flag(this.n.card, 'show', false); }
      if (C.shown === key && key && C.r <= 0) { C.r = 0.5; if (p) this._cardState(p); else fillSoil(this.n.cSoil, this.game.world, tg.point[0], tg.point[2], null); }
    }
    _cardPlant(p, s) {
      const n = this.n, g = s ? s.genome : p.genome; paintFlower(n.cFlower, g, 58); n.cHead.hidden = false; txt(n.cName, nameOf(p)); txt(n.cDesc, GG.describe(g));
      n.cSoil.hidden = true; n.cState.hidden = n.cHealth.hidden = n.cKey.hidden = false; n.cSeg.hidden = !s; this._cardState(p); if (!s) return;
      const list = changes(p.genome, g), way = chain(s); let k = 0; for (let i = 1; i < way.length; i++) if (way[i].genome !== way[i - 1].genome) k++;
      const graft = way.some(q => q.grafted); txt(n.s1, segName(s) + (graft ? ', sur une greffe' : ''));
      txt(n.s2, !s.depth ? "L'ADN de la graine, au départ de tout l'arbre" : !list.length ? 'Même ADN que le tronc' : plural(list.length, 'gène différent', 'gènes différents') + ' du tronc' + (graft ? '' : ', en ' + plural(k, 'mutation'))); flag(n.s2, 'mutation', list.length > 0);
      htm(n.cList, list.slice(0, 4).map(c => '<li><span>' + LOCI[c.i].label + '</span><b>' + dot(c.seen && tint(p.genome, c.i)) + esc(c.seen ? c.a2 + ' → ' : effectText(c)) + (c.seen ? dot(tint(g, c.i)) + esc(c.b) : '') + '</b></li>').join('') + (list.length > 4 ? '<li><span>et ' + plural(list.length - 4, 'autre') + '</span></li>' : ''));
    }
    _cardState(p) { const n = this.n, h = healthNow(p); txt(n.cState, ageText(p.age) + ', ' + stageText(p, this.game.world)); style(n.cHealth, '--v', css(h)); flag(n.cHealth, 'ko', h < 0.4); txt(n.cHealthT, healthText(p)); }
    _cardSoil() { const n = this.n; n.cHead.hidden = n.cHealth.hidden = n.cSeg.hidden = n.cKey.hidden = true; n.cState.hidden = false; txt(n.cState, 'Le sol, ici'); }

    /* --- aide --- */
    _hint(dt) {
      const H = this.hint, n = this.n.hint, end = c => { H.done[c.id] = 1; store.set('genetic-garden:aide', H.done); };
      if (this.game.settings.hints === false) { if (H.cur) { H.cur = null; flag(n, 'show', false); } return; }
      if (H.cur) {
        H.t += dt; if (H.cur.id === 'marcher' && this.game.player.dragLook) htm(n, H.cur.t.replace('la souris', 'glissez la souris')); if (!H.out) { if (H.cur.ok(this)) { end(H.cur); flag(n, 'ok', true); H.out = 1.1; } else if (H.t > 75) { end(H.cur); H.out = 0.01; } }
        else if ((H.out -= dt) <= 0) { H.cur = null; H.out = 0; H.gap = 3.5; flag(n, 'show', false); }
      } else if ((H.gap -= dt) <= 0) {
        H.gap = 1; const c = HINTS.find(q => !H.done[q.id] && (!q.when || q.when(this))); if (!c) return;
        if (c.ok(this)) { end(c); H.gap = 0; return; } H.cur = c; H.t = 0; H.out = 0; flag(n, 'ok', false); htm(n, c.t); flag(n, 'show', true);
      }
    }

    update(dt) {
      const g = this.game, st = g.state, pl = g.player, n = this.n, stroll = !!(pl && pl.strolling), t = g.tools;
      const mode = st === 'photo' ? 'photo' : g.uiVisible === false ? 'off' : st === 'play' ? (stroll ? 'stroll' : 'play') : st === 'menu' ? (g.panel === 'fiche' ? 'fiche' : 'menu') : 'off';
      if (mode !== this.mode) {
        if (mode === 'stroll') { this.did.promenade = true; this.passing('Promenade. ' + kbd('F') + ' ou un pas pour reprendre la marche', 4.5); }
        this.mode = mode; this.root.dataset.mode = mode; this.barT = 0;
      }
      if (this.nudge && g.sky && g.sky.nudge) { this.nudge = Math.min(3.2, this.nudge + dt * 2.4); g.sky.nudge(this.nudge * dt); }
      this._messages(dt);
      if (mode === 'play') {
        if (pl) this.walked += (pl.speedNow || 0) * dt; if (t && t.vision) this.did.vision = true;
        const k = t ? Math.round((t.progress || 0) * 100) : 0; if (this._k !== k) { this._k = k; n.ring.style.strokeDashoffset = 100 - k; flag(n.ret, 'act', k > 0); }
        flag(n.ret, 'tg', t && t.target && t.target.plant); const p = t && t.prompt; txt(n.prompt, p ? p.text : ''); flag(n.prompt, 'no', p && p.ok === false);
        if (t && !this.slots) this._tool(true); if (t && this._cur !== t.current) { this._cur = t.current; this._tool(true); }
        this.barT += dt; flag(n.bar, 'dim', this.barT > 6); this._card(dt); this._hint(dt);
      }
      if (mode === 'play' || mode === 'fiche') this._dial();
      if (g.panel === 'fiche') this.sheet.tick(dt); if (this.photo.on) this.photo.tick(dt);
      this._shift(dt);
    }
    // quand la fiche est ouverte, l'image glisse pour que la plante visée reste visible à côté du panneau
    _shift(dt) {
      const want = this.game.panel === 'fiche' ? this.sheet.shift : 0; if (this.shift === want) return;
      this.shift = Math.abs(this.shift - want) < 0.0008 ? want : damp(this.shift, want, 7, dt); const c = this.game.gfx.camera;
      c.view = this.shift ? { enabled: true, fullWidth: 1, fullHeight: 1, offsetX: -this.shift, offsetY: 0, width: 1, height: 1 } : null; c.updateProjectionMatrix();
    }
  }

  /* =====================================================================
     Dessins de la fiche
     ===================================================================== */
  // planche : la plante adulte et fleurie, d'après son plan de croissance, vue légèrement de dessus
  function drawHerb(c, herb, w, h) {
    const plan = herb.plan, g = herb.genome, p = herb.ph, e = 0.34, ce = Math.cos(e), se = Math.sin(e), P = v => [v[0], v[1] * ce - v[2] * se, v[1] * se + v[2] * ce], items = [];
    let x0 = 0, x1 = 0, y0 = 0, y1 = 0.02; const box = (x, y, r) => { x0 = Math.min(x0, x - r); x1 = Math.max(x1, x + r); y0 = Math.min(y0, y - r); y1 = Math.max(y1, y + r); };
    for (const s of plan.stems) { const q = P(s.p1); box(q[0], q[1], 0); items.push([(P(s.p0)[2] + q[2]) / 2, 0, s]); }
    for (const l of plan.leaves) { const a = P(l.p), d = P(l.dir); box(a[0] + d[0] * l.size, a[1] + d[1] * l.size, 0); items.push([a[2] + d[2] * l.size * 0.5, 1, l, a, d]); }
    for (const q of plan.heads) { const a = P(q.p); box(a[0], a[1], p.flowerSize * q.size); items.push([a[2] + 0.02, 2, q, a, P(q.axis)]); }
    const k = Math.min((h - 10) / (y1 - y0), (w - 10) / (x1 - x0)), ox = w / 2 - (x0 + x1) / 2 * k, oy = h - 5 + y0 * k, stem = linToCss(p.colStem), pt = [0, 0, 0]; items.sort((a, b) => a[0] - b[0]); c.lineCap = 'round';
    for (const it of items) {
      if (it[1] === 0) { const s = it[2]; c.strokeStyle = stem; c.lineWidth = Math.max(1.1, 2 * s.r0 * k); c.beginPath(); for (let i = 0; i <= 8; i++) { const q = P(GG.curvePoint(s, i / 8, pt)); i ? c.lineTo(ox + q[0] * k, oy - q[1] * k) : c.moveTo(ox + q[0] * k, oy - q[1] * k); } c.stroke(); }
      else if (it[1] === 1) { const d = it[4]; GG.drawLeaf(c, g, ox + it[3][0] * k, oy - it[3][1] * k, it[2].size * k * Math.max(0.35, Math.hypot(d[0], d[1])), Math.atan2(-d[1], d[0]), 0); }
      else { const a = it[4], r = Math.max(2.6, p.flowerSize * it[2].size * k), t = Math.atan2(-a[1], a[0]); c.save(); c.translate(ox + it[3][0] * k, oy - it[3][1] * k); c.rotate(t); c.scale(Math.max(0.34, Math.abs(a[2])), 1); c.rotate(-t); c.drawImage(flower(g, 128), -r, -r, 2 * r, 2 * r); c.restore(); }
    }
  }
  // fleur, feuille et écorce côte à côte : le portrait d'un ADN d'arbre
  function drawTrio(cv, g, w, h) { const c = fit(cv, w, h), p = GG.express(g), r = h * 0.46; c.drawImage(flower(g, 128), 0, h / 2 - r, 2 * r, 2 * r); GG.drawLeaf(c, g, 2 * r + 14, h * 0.62, h * 0.8, -0.35, 0); const x = w - 15; c.fillStyle = linToCss(p.colBark); c.fillRect(x, h * 0.12, 12, h * 0.76); c.fillStyle = linToCss(p.colBark2); for (let i = 0; i < 7; i++) { const q = GG.hash01(i, g.dna[24]); p.barkPattern === 2 ? c.fillRect(x + 12 * q * 0.4, h * (0.16 + 0.1 * i), 7, 1.4) : c.fillRect(x + 1 + 9 * q, h * (0.14 + 0.09 * i), 1.6, p.barkPattern ? h * 0.13 : 2); } }

  /* =====================================================================
     Fiche ADN
     ===================================================================== */
  const TABS = [['heritage', 'De tronçon en tronçon'], ['genome', 'Génome'], ['sequence', 'Séquence'], ['parents', 'Parents']];
  const FILTERS = [['tous', 'Tous'], ['het', 'Hétérozygotes'], ['mut', 'Mutés']];

  class Sheet {
    constructor(hud) {
      this.hud = hud; this.game = hud.game; this.plant = null; this.seg = null; this.g = null; this.gene = GG.LOCUS.petalHue; this.filter = 'tous'; this.tabs = { T: 'heritage', F: 'genome' }; this.hist = []; this.shift = 0; this.open = false; this.hover = null; this.t = 0;
      const e = this.el = hud.ui.appendChild(mk(`<section class="fiche on" role="dialog" aria-label="Fiche ADN" tabindex="-1" hidden>
        <header><canvas class="fl"></canvas><div class="id"><h2 class="latin"></h2><p class="ds"></p><p class="st"></p></div><button class="btn back" hidden></button><button class="btn close">Fermer ${kbd('Échap')}</button></header>
        <div class="bd"><aside class="scroll" tabindex="-1">
            <figure><canvas class="tree" tabindex="0" role="img"></canvas><figcaption></figcaption><div class="share"></div></figure>
            <dl class="facts"></dl><h3>Là où elle pousse</h3><div class="soil">${SOIL}</div></aside>
          <div class="mn"><section class="path"><p class="pt"></p><ol class="frise"></ol></section>
            <div class="tabs" role="tablist" aria-label="Lecture de l'ADN">${TABS.map(t => '<button role="tab" id="fi-t-' + t[0] + '" data-tab="' + t[0] + '" aria-controls="fi-p-' + t[0] + '">' + t[1] + '</button>').join('')}</div>
            <div class="pg heritage scroll" id="fi-p-heritage" role="tabpanel" aria-labelledby="fi-t-heritage"></div>
            <div class="pg genome" id="fi-p-genome" role="tabpanel" aria-labelledby="fi-t-genome">
              <div class="kar" role="group" aria-label="Les huit chromosomes">${GG.CHROMOSOMES.map((n, c) => '<div class="ch"><p>' + n + '</p>' + LOCI.slice(c * 8, c * 8 + 8).map(l => '<button class="ge" data-g="' + l.i + '" tabindex="-1"><i class="m"></i><i class="f"></i></button>').join('') + '</div>').join('')}</div>
              <p class="lg"><i class="m"></i>mère <i class="f"></i>père. Longueur : valeur de l'allèle. Éclat : son poids dans ce qui s'exprime. <span class="mutation">Cerclé : muté</span></p>
              <div class="lo"><div class="det" aria-live="polite"></div><div class="li"><div class="flt" role="group" aria-label="Filtrer les gènes">${FILTERS.map(f => '<button data-f="' + f[0] + '">' + f[1] + ' <span class="num"></span></button>').join('')}</div><div class="all scroll" tabindex="-1"><div>${GG.CHROMOSOMES.map((n, c) => '<div class="gp"><h4>' + n + '</h4>' + LOCI.slice(c * 8, c * 8 + 8).map(l => '<button class="gr" data-g="' + l.i + '" tabindex="-1"><span>' + l.label + '</span><b></b></button>').join('') + '</div>').join('')}</div></div></div></div></div>
            <div class="pg sequence scroll" id="fi-p-sequence" role="tabpanel" aria-labelledby="fi-t-sequence"></div>
            <div class="pg parents scroll" id="fi-p-parents" role="tabpanel" aria-labelledby="fi-t-parents"></div>
          </div></div></section>`));
      const $ = s => e.querySelector(s), $$ = s => [...e.querySelectorAll(s)];
      this.n = { flower: $('.fl'), name: $('h2'), desc: $('.id .ds'), state: $('.id .st'), back: $('.back'), close: $('.close'), tree: $('.tree'), cap: $('figcaption'), share: $('.share'), facts: $('.facts'), soil: $('.soil'), path: $('.path'), pt: $('.pt'), frise: $('.frise'), her: $('.heritage'), seq: $('.sequence'), par: $('.parents'), det: $('.det'), kar: $('.kar'), all: $('.all'), flt: $$('.flt button'), ge: $$('.ge'), gr: $$('.gr'), gp: $$('.gp'), tabs: $$('[data-tab]'), pages: $$('.pg') };
      this.base = document.createElement('canvas'); this._events();
    }
    get world() { return this.game.world; }

    _events() {
      const e = this.el, n = this.n;
      e.addEventListener('click', ev => {
        const b = ev.target.closest('button'); if (!b) return; const d = b.dataset;
        if (b === n.close) this.game.closePanel(); else if (b === n.back) this.goBack(); else if (d.tab) this.tab(d.tab); else if (d.f) { this.filter = d.f; this._filter(); }
        else if (d.p) { const p = this.world.byId(+d.p); if (p && !lost(p)) this.visit(p); } else if (d.k !== undefined) this.pick(this.way[+d.k]); else if (d.u !== undefined) { const s = this.plant.segs.find(q => q.genome.id === +d.u); if (s) this.pick(s); }
        else if (d.g !== undefined) { if (b.classList.contains('ch-g')) this.tab('genome'); this.setGene(+d.g); }
      });
      // survol d'un gène, dans les chromosomes, la liste ou la séquence
      const over = ev => { const b = ev.target.closest('[data-g]'); if (b && !b.classList.contains('ch-g') && +b.dataset.g !== this.gene) this.setGene(+b.dataset.g, true); };
      n.kar.addEventListener('mouseover', over); n.seq.addEventListener('mouseover', over); n.kar.addEventListener('focusin', over);
      e.addEventListener('keydown', ev => this._key(ev));
      const at = ev => { const r = n.tree.getBoundingClientRect(); return this._hit(ev.clientX - r.left, ev.clientY - r.top); };
      n.tree.addEventListener('mousemove', ev => { if (!this.isTree) return; const s = at(ev); if (s !== this.hover) { this.hover = s; n.tree.style.cursor = s ? 'pointer' : ''; this._treeTop(); } });
      n.tree.addEventListener('mouseleave', () => { if (this.hover) { this.hover = null; this._treeTop(); } });
      n.tree.addEventListener('click', ev => { const s = this.isTree && at(ev); if (s) this.pick(s); });
      addEventListener('resize', () => { if (this.open) { this._layout(); this._draw(); } });
    }
    _key(ev) {
      const k = ev.key, a = document.activeElement, n = this.n, stop = () => { ev.preventDefault(); ev.stopPropagation(); }, D = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[k];
      if (k === 'Tab') {                                            // Tab circule dans la fiche (dans le pré, il ouvre le carnet)
        const f = [...this.el.querySelectorAll('button,[tabindex="0"]')].filter(x => x.tabIndex >= 0 && !x.disabled && x.offsetParent), i = f.indexOf(a); stop(); if (f.length) f[(i + (ev.shiftKey ? -1 : 1) + f.length) % f.length].focus(); return;
      }
      if (!D) { if (k.startsWith('Page') || k === ' ' || k === 'Enter') ev.stopPropagation(); return; }
      if (a.classList.contains('ge')) { stop(); const i = +a.dataset.g, c = (i >> 3) + D[0], j = (i & 7) + D[1]; if (c >= 0 && c < 8 && j >= 0 && j < 8) { this.setGene(c * 8 + j); n.ge[c * 8 + j].focus(); } }
      else if (a.dataset.tab && D[0]) { stop(); const v = n.tabs.filter(t => !t.hidden), i = v.indexOf(a), b = v[(i + D[0] + v.length) % v.length]; this.tab(b.dataset.tab); b.focus(); }
      else if (a.dataset.k !== undefined && D[0]) { stop(); const s = this.way[+a.dataset.k + D[0]]; if (s) { const l = this.long; this.pick(s, l); n.frise.children[Math.min(+a.dataset.k + D[0], n.frise.children.length - 1)].firstChild.focus(); } }
      else if (a === n.tree && this.isTree) {                       // dans l'arbre : haut vers les rameaux, bas vers le sol, côtés entre frères
        stop(); const s = this.seg, up = s.kids[0], sib = s.parent ? s.parent.kids : [s], to = D[1] < 0 ? up : D[1] > 0 ? s.parent : sib[(sib.indexOf(s) + D[0] + sib.length) % sib.length]; if (to) this.pick(to);
      } else { ev.stopPropagation(); if (D[1]) { const sc = a.closest('.scroll') || this.n.pages.find(p => !p.hidden && p.classList.contains('scroll')); if (sc) sc.scrollTop += D[1] * 40; } }
    }

    /* --- ouverture --- */
    set(plant, seg) { this.plant = plant; this.hist.length = 0; this._take(seg); }
    _take(seg) { this.isTree = this.plant.kind === 'T'; this.seg = this.isTree ? (seg && this.plant.segs.includes(seg) ? seg : this.plant.segs[0]) : null; this.g = this.seg ? this.seg.genome : this.plant.genome; this.long = null; this.topo = -1; }
    show() {
      const t = this.game.tools && this.game.tools.target; if (!this.plant && t && t.plant) this.set(t.plant, t.seg);
      if (!this.plant) { setTimeout(() => this.game.closePanel(), 0); return; }
      this.open = true; this.el.hidden = false; this._layout(); this.render(); this.el.scrollTop = 0; this.n.all.scrollTop = 0; requestAnimationFrame(() => this.el.classList.add('in')); this.el.focus({ preventScroll: true });
    }
    hide() { this.open = false; this.el.classList.remove('in'); this.el.hidden = true; this.hover = null; this._mark(true); const v = document.getElementById('view'); if (v) v.focus({ preventScroll: true }); }
    visit(p) { this.hist.push([this.plant, this.seg]); if (this.hist.length > 20) this.hist.shift(); this.plant = p; this._take(null); this.render(); this.el.focus({ preventScroll: true }); }
    goBack() { const h = this.hist.pop(); if (!h) return; this.plant = h[0]; this._take(h[1]); this.render(); }
    _layout() { const r = this.el.getBoundingClientRect(), W = innerWidth, free = W - r.right; this.shift = free > 220 ? clamp((r.right + W) / 2 / W - 0.5, 0, 0.42) : 0; this.hud.root.classList.toggle('tight', free < 240); }
    // surligne dans le pré le tronçon ou la fleur dont on lit la fiche
    _mark(off) { const g = this.game, T = g.trees, H = g.herbs; if (T && T.highlight) T.highlight(off || !this.isTree ? null : this.plant, off || !this.isTree ? null : this.seg, false); if (H && H.highlight) H.highlight(off || this.isTree ? null : this.plant); }

    // choisit un tronçon ; long : garde affiché un chemin plus long que lui (navigation dans la frise)
    pick(s, long) { if (!s || !this.isTree) return; const w = long || (this.way && this.way.includes(s) ? this.long || this.way[this.way.length - 1] : null); this.seg = s; this.g = s.genome; this.long = w && w !== s ? w : null; this._head(); this._path(); this._treeTop(); this._share(); this._page(); this._mark(); }

    /* --- rendu --- */
    render() { this.orig = origins(this.world, this.plant); this.el.classList.toggle('is-tree', this.isTree); this._head(); this._facts(); this._draw(); this._path(); this.tab(this.tabs[this.plant.kind], true); this._mark(); }
    _head() {
      const n = this.n, p = this.plant, a = nameOf(p), b = GG.speciesName(this.g); paintFlower(n.flower, this.g, 88); txt(n.name, a);
      txt(n.desc, GG.describe(this.g) + (this.isTree && a !== b ? '. Ce tronçon ressemblerait plutôt à ' + b : '')); this._state();
      const h = this.hist[this.hist.length - 1]; n.back.hidden = !h; if (h) htm(n.back, 'Revenir à <em class="latin">' + esc(nameOf(h[0])) + '</em>');
    }
    _state() { const p = this.plant; txt(this.n.state, lost(p) ? "Cette plante n'est plus dans le pré. Voici l'ADN qu'elle portait." : (p.kind === 'T' ? metres(p.height) + ' de haut, ' : metres(Math.max(0.01, p.height)) + ', ') + stageText(p, this.world) + ', ' + healthText(p)); }
    _facts() {
      const p = this.plant, w = this.world, k = kin(w, p), f = [], par = (r, c) => {
        if (!r) return '<span class="no">' + (p.gen ? 'inconnu' + (c === 'm' ? 'e' : '') : 'graine venue avec le pré') + '</span>'; const q = w.byId && w.byId(r.id), ok = q && !lost(q) && !q.dead, name = '<em class="latin">' + esc(r.name) + '</em>';
        if (r.id === p.id) return name; return q && !lost(q) ? '<button class="lk" data-p="' + r.id + '" title="Voir sa fiche">' + name + '</button> <span class="no">' + (ok ? 'à ' + metres(Math.hypot(q.x - p.x, q.z - p.z)) : c === 'm' ? 'morte' : 'mort') + '</span>' : name + ' <span class="no">disparu' + (c === 'm' ? 'e' : '') + '</span>';
      };
      const life = p.life ? clamp01(p.age / p.life) : 0; f.push(['Âge', ageText(p.age) + ' <span class="no">sur ' + plural(Math.max(1, Math.round((p.life || 0) / CFG.YEAR)), 'an') + ' environ</span><i class="ln" style="--v:' + css(life) + '"></i>']);
      f.push(['Génération', p.gen ? p.gen === 1 ? '1re' : p.gen + 'e' : 'fondatrice']);
      if (p.mother && p.father && p.mother.id === p.father.id) f.push(['<span class="mother">Mère</span> et <span class="father">père</span>', par(p.mother, 'm') + ' <span class="no">(autofécondation)</span>']);
      else if (p.mother || p.father || p.gen) f.push(['<span class="mother">Mère</span>', par(p.mother, 'm')], ['<span class="father">Père</span>', par(p.father, 'f')]);
      f.push(['Descendance', k.n || k.s ? [k.n ? plural(k.n, 'plante') : '', k.s ? plural(k.s, 'graine') + ' en terre' : ''].filter(Boolean).join(', ') : 'aucune en vie']);
      if (this.isTree) f.push(['Mutations', val(this.g, GG.LOCUS.mutability)]);
      const fc = document.activeElement, at = fc && this.n.facts.contains(fc) ? fc.dataset.p : 0; htm(this.n.facts, f.map(q => '<div><dt>' + q[0] + '</dt><dd>' + q[1] + '</dd></div>').join('')); if (at && !this.n.facts.contains(fc)) { const b = this.n.facts.querySelector('[data-p="' + at + '"]'); if (b) b.focus({ preventScroll: true }); } fillSoil(this.n.soil, w, p.x, p.z, p);
    }
    // l'arbre peint par ADN (fond gardé en mémoire), ou la planche de la fleur
    _draw() {
      const n = this.n, w = n.tree.parentElement.clientWidth || 260, h = clamp(Math.round(innerHeight * 0.45 - 112), 190, 420); this.size = [w, h]; n.share.hidden = !this.isTree;
      if (!this.isTree) { drawHerb(fit(n.tree, w, h), this.plant, w, h); n.tree.setAttribute('aria-label', 'Dessin de la plante adulte, en fleurs'); n.tree.tabIndex = -1; txt(n.cap, 'Ce que son ADN dessine à maturité.'); return; }
      const t = this.plant, c = fit(this.base, w, h), H = Math.max(1.2, t.height); let l = 0.4, r = 0.4; for (const s of t.segs) { l = Math.max(l, t.x - s.p1[0]); r = Math.max(r, s.p1[0] - t.x); }
      const k = Math.min((h - 16) / H, (w - 14) / (l + r)), x = (w - (l + r) * k) / 2 + l * k, y = h - 6; this.view = [x, y, k]; n.tree.tabIndex = 0; this.topo = t.topo; this.drawnH = t.height;
      GG.drawTree(c, t, x, y, H * k, 'gene'); c.fillStyle = '#d592ff'; c.strokeStyle = '#0d140e'; c.lineWidth = 1;
      const a = [0, 0, 0], pts = this.pts = new Float32Array(t.segs.length * 8); this.segs = t.segs.slice();
      t.segs.forEach((s, i) => { for (let q = 0; q < 4; q++) { GG.curvePoint(s, q / 3, a); pts[i * 8 + q * 2] = x + (a[0] - t.x) * k; pts[i * 8 + q * 2 + 1] = y - (a[1] - t.y) * k; } });
      t.segs.forEach((s, i) => { if (s.parent && s.genome !== s.parent.genome) { c.beginPath(); c.arc(pts[i * 8], pts[i * 8 + 1], 2.7, 0, 7); c.fill(); c.stroke(); } });
      const ids = new Map(); for (const s of t.segs) ids.set(s.genome.id, (ids.get(s.genome.id) || 0) + 1); this.pop = [...ids].sort((p, q) => q[1] - p[1]);
      n.tree.setAttribute('aria-label', 'Arbre dessiné par ADN : ' + t.segs.length + ' tronçons, ' + ids.size + ' ADN différents. Flèches pour passer de tronçon en tronçon.'); this._share(); this._treeTop();
    }
    _curve(c, s, w, col) { const v = this.view, t = this.plant, a = [0, 0, 0]; c.strokeStyle = col; c.lineWidth = w; c.beginPath(); for (let i = 0; i <= 6; i++) { GG.curvePoint(s, i / 6, a); const x = v[0] + (a[0] - t.x) * v[2], y = v[1] - (a[1] - t.y) * v[2]; i ? c.lineTo(x, y) : c.moveTo(x, y); } c.stroke(); }
    _treeTop() {
      if (!this.isTree || !this.view) return; const n = this.n, c = fit(n.tree, this.size[0], this.size[1]), k = this.view[2]; c.lineCap = 'round';
      for (let s = this.seg; s; s = s.parent) this._curve(c, s, Math.max(5, 2 * k * s.r0 + 5), 'rgba(242,200,75,.38)');
      c.drawImage(this.base, 0, 0, this.size[0], this.size[1]); this._curve(c, this.seg, Math.max(3.4, 2 * k * this.seg.r0 + 1), '#f2c84b');
      const q = this.hover; if (q && q !== this.seg) this._curve(c, q, Math.max(3, 2 * k * q.r0 + 1), '#fff');
      const s = q || this.seg, d = GG.changedLoci(this.plant.genome, s.genome).length; txt(n.cap, segName(s) + ', à ' + metres(Math.max(0, s.p0[1] - this.plant.y)) + ' : ' + (!s.depth ? 'ADN de la graine' : d ? plural(d, 'gène') + (d > 1 ? ' différents' : ' différent') + ' du tronc' : 'même ADN que le tronc')); flag(n.cap, 'hov', !!q);
    }
    _hit(x, y) {
      let best = 13 * 13, s = null; const p = this.pts; if (!p) return null;
      for (let i = 0; i < this.segs.length; i++) for (let q = 0; q < 3; q++) { const o = i * 8 + q * 2, ax = p[o], ay = p[o + 1], dx = p[o + 2] - ax, dy = p[o + 3] - ay, t = clamp01(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy + 1e-6)), e = (ax + dx * t - x) ** 2 + (ay + dy * t - y) ** 2 - Math.min(20, (this.segs[i].r0 * this.view[2]) ** 2); if (e < best) { best = e; s = this.segs[i]; } }
      return s;
    }
    // part de chaque ADN dans l'arbre
    _share() {
      const t = this.plant, L = this.pop || [], cut = 26, more = L.slice(cut).reduce((a, q) => a + q[1], 0);
      const html = '<div class="bar">' + L.slice(0, cut).map(q => { const s = t.segs.find(z => z.genome.id === q[0]); return s ? '<button tabindex="-1" data-u="' + q[0] + '" class="' + (q[0] === this.g.id ? 'cur' : '') + '" style="flex:' + q[1] + ';background:' + linToCss(s.ph.colId) + '" aria-label="ADN porté par ' + plural(q[1], 'tronçon') + '" title="' + plural(q[1], 'tronçon') + '"></button>' : ''; }).join('') + (more ? '<i style="flex:' + more + '"></i>' : '') + '</div><p><b>' + plural(L.length, 'ADN différent', 'ADN différents') + '</b> dans ' + plural(t.segs.length, 'tronçon') + '</p>';
      htm(this.n.share, html);
    }

    // la frise : du sol au tronçon, une copie à chaque embranchement
    _path() {
      const n = this.n; n.path.hidden = !this.isTree; if (!this.isTree) return; const w = this.way = chain(this.long || this.seg), at = w.indexOf(this.seg); let mut = 0, graft = 0;
      htm(n.frise, w.map((s, i) => {
        const p = s.parent, d = p && s.genome !== p.genome ? GG.changedLoci(p.genome, s.genome).length : 0; if (i <= at) { if (s.grafted) graft++; else if (d) mut++; }
        return '<li class="' + (d ? s.grafted ? 'gf ' : 'mu ' : '') + (s === this.seg ? 'cur ' : '') + (i > at ? 'far' : '') + '" style="--c:' + linToCss(s.ph.colId) + '"><button data-k="' + i + '" tabindex="' + (s === this.seg ? 0 : -1) + '" aria-label="' + segName(s) + (d ? s.grafted ? ', greffe' : ', ' + plural(d, 'gène muté', 'gènes mutés') : ', copie identique') + '"' + (s === this.seg ? ' aria-current="true"' : '') + '><em>' + (d ? s.grafted ? 'greffe' : plural(d, 'gène') : '') + '</em><i class="nd"></i><i class="br"></i><span>' + (i ? i + 1 : 'sol') + '</span></button></li>';
      }).join(''));
      htm(n.pt, at ? '<b>' + plural(at - graft, 'copie') + "</b> de l'ADN entre la graine et ce tronçon : " + (at - mut - graft ? plural(at - mut - graft, "à l'identique", "à l'identique") : 'aucune identique') + (mut ? ', <b class="mutation">' + mut + ' avec mutation</b>' : ", aucune mutation") + (graft ? '. Et <b class="gfx">' + plural(graft, 'greffe') + '</b>' : '') + '.' : "<b>Le tronc</b> porte l'ADN de la graine. À chaque embranchement, les tronçons suivants le recopient.");
      const c = n.frise.children[at]; if (c && n.frise.scrollWidth > n.frise.clientWidth) n.frise.scrollLeft = c.offsetLeft - n.frise.clientWidth / 2;
    }

    tab(id, quiet) {
      if (id === 'heritage' && !this.isTree) id = 'genome'; this.cur = id; if (!quiet) this.tabs[this.plant.kind] = id;
      for (const b of this.n.tabs) { const s = b.dataset.tab === id; b.hidden = b.dataset.tab === 'heritage' && !this.isTree; b.setAttribute('aria-selected', s); b.tabIndex = s ? 0 : -1; }
      for (const p of this.n.pages) p.hidden = !p.classList.contains(id); this._page();
    }
    _page() { this._mutations(); if (this.cur === 'heritage') this._heritage(); else if (this.cur === 'genome') this._genome(); else if (this.cur === 'sequence') this._sequence(); else this._parents(); }
    // ce qui a muté : gène -> [bases d'avant sur le brin maternel, sur le brin paternel]
    _mutations() {
      const M = this.mut = new Map(), g = this.g, t = this.plant.genome; this.from = 'tronc';
      if (this.isTree && this.seg.depth) { for (const i of GG.changedLoci(t, g)) M.set(i, [0, 1].map(al => { const a = GG.alleleBases(t, i, al); return a === GG.alleleBases(g, i, al) ? null : a; })); return; }
      this.from = 'parents'; this.orig.forEach((o, al) => { if (o) for (const [i, b] of o.mut) { const m = M.get(i) || [null, null]; m[al] = b; M.set(i, m); } });
    }

    /* --- page « De tronçon en tronçon » --- */
    _heritage() {
      const t = this.plant, w = chain(this.seg), out = []; let same = 0; const flush = () => { if (same) out.push('<li class="id"><span>' + plural(same, 'copie') + " à l'identique</span></li>"); same = 0; };
      for (let i = 1; i < w.length; i++) {
        const s = w[i], A = s.parent.genome, C = s.genome, L = s.genome === A ? [] : changes(A, C); if (!L.length) { same++; continue; } flush();
        const lines = L.slice(0, s.grafted ? 5 : 12).map(c => {
          const seq = [0, 1].map(al => { const a = GG.alleleBases(A, c.i, al), b = GG.alleleBases(C, c.i, al); return a === b ? '' : '<span class="sq ' + (al ? 'f' : 'm') + '" aria-label="' + (al ? 'père' : 'mère') + ', ' + a + ' devient ' + b + '">' + seqHtml(a, b).replace(/ mu/g, ' av') + '<u>→</u>' + seqHtml(b, a) + '</span>'; }).join('');
          return '<div class="ev"><div><button class="ch-g" data-g="' + c.i + '" title="Voir ce gène dans le génome">' + LOCI[c.i].label + '</button><p class="' + (c.seen ? '' : 'no') + '">' + (c.seen ? dot(tint(A, c.i)) + esc(c.a2) + ' → ' + dot(tint(C, c.i)) + '<b>' + esc(c.b) + '</b>' : esc(c.a.startsWith('muet') ? 'gène ' + c.a : c.mute ? 'reste ' + c.a + " : l'allèle muté est masqué" : 'reste ' + c.a + ', à peine modifié')) + '</p></div>' + (s.grafted ? '' : '<div>' + seq + '</div>') + '</div>';
        }).join('');
        out.push('<li class="' + (s.grafted ? 'gf' : 'mu') + '" style="--c:' + linToCss(s.ph.colId) + '"><p class="wh"><b>' + (s.grafted ? 'Greffe' : 'Mutation') + '</b> ' + (i === 1 ? 'au premier embranchement' : 'au ' + i + 'e embranchement') + ', à ' + metres(Math.max(0, s.p0[1] - t.y)) + ' du sol</p>' + lines + (s.grafted && L.length > 5 ? '<p class="no">et ' + (L.length - 5) + " autres gènes : cet ADN vient d'une autre plante</p>" : '') + '</li>');
      }
      flush(); const n = t.descendants(this.seg).length - 1, d = changes(t.genome, this.g), carry = t.segs.filter(s => s.genome === this.g).length;
      this.n.her.innerHTML = '<div class="st"><ol><li class="so"><p class="wh"><b>La graine</b>, un ADN reçu de deux parents</p></li>' + out.join('') + '<li class="en"><p class="wh"><b>' + (this.seg.depth ? 'Ce tronçon' : 'Le tronc') + '</b>' + (n ? ' transmet son ADN à ' + (n > 1 ? 'tout ce qui pousse au-dessus : ' + n + ' tronçons' : "l'unique tronçon qui le prolonge") : ' est au bout de la branche') + '</p></li></ol></div>'
        + '<div class="cmp"><h3>' + (this.seg.depth ? 'Comparé au tronc' : 'Son portrait') + '</h3>' + (this.seg.depth ? '<figure><canvas></canvas><figcaption>tronc</figcaption></figure>' : '') + '<figure class="me"><canvas></canvas><figcaption>' + (this.seg.depth ? 'ce tronçon' : 'fleur, feuille, écorce') + '</figcaption></figure>'
        + (this.seg.depth ? d.length ? '<p>' + (d.some(c => c.seen) ? '' : 'Rien ne se voit : ') + '<b class="mutation">' + plural(d.length, 'gène') + '</b> sur 64 ' + (d.length > 1 ? 'diffèrent' : 'diffère') + '. ' + (carry > 1 ? 'Cet ADN est porté par ' + carry + ' tronçons.' : 'Seul ce tronçon porte cet ADN.') + '</p>' : '<p>Aucune différence : les copies ont toutes été fidèles.</p>' : '<p>Cliquez un tronçon dans l\'arbre pour suivre les copies de l\'ADN jusqu\'à lui.</p>')
        + '<p class="no">À chaque embranchement, le nouveau tronçon recopie l\'ADN de celui qui le porte. Ici, ' + val(this.g, GG.LOCUS.mutability).replace(' par copie', '') + ' des copies changent une ou plusieurs bases, et tout ce qui pousse ensuite en hérite. Ses fleurs et ses graines aussi.</p></div>';
      const cv = this.n.her.querySelectorAll('canvas'), W = 150; if (cv.length > 1) drawTrio(cv[0], t.genome, W, 64); drawTrio(cv[cv.length - 1], this.g, W, 64);
    }

    /* --- page « Génome » --- */
    _genome() {
      const g = this.g, n = this.n, M = this.mut; let het = 0;
      for (let i = 0; i < N; i++) {
        const w = weights(g, i), b = n.ge[i], m = M.get(i), h = isHet(g, i); if (h) het++;
        for (let al = 0; al < 2; al++) { const q = b.children[al]; style(q, '--v', css(Math.max(0.04, g.value(i, al)))); style(q, '--o', (0.32 + 0.68 * Math.min(1, w[al] * 1.25)).toFixed(2)); flag(q, 'mu', m && m[al]); }
        b.setAttribute('aria-label', GG.geneLabel(i, g.kind) + ' : ' + val(g, i) + (m ? ', muté' : '')); const r = n.gr[i]; txt(r.firstElementChild, GG.geneLabel(i, g.kind)); htm(r.lastElementChild, dot(tint(g, i)) + esc(val(g, i))); flag(r, 'mu', !!m); flag(r, 'het', h);
      }
      const c = [N, het, M.size]; n.flt.forEach((b, i) => txt(b.lastElementChild, String(c[i]))); if (this.filter === 'mut' && !M.size) this.filter = 'tous'; n.flt[2].disabled = !M.size; this.el.classList.toggle('no-mut', !M.size); this._filter(); this.setGene(this.gene, true);
    }
    _filter() {
      const f = this.filter, n = this.n; n.flt.forEach(b => b.setAttribute('aria-pressed', b.dataset.f === f));
      for (let i = 0; i < N; i++) { const ok = f === 'tous' || (f === 'het' ? isHet(this.g, i) : this.mut.has(i)); flag(n.ge[i], 'off', !ok); if (n.gr[i].hidden === ok) n.gr[i].hidden = !ok; }
      n.gp.forEach((p, c) => { p.hidden = !n.gr.slice(c * 8, c * 8 + 8).some(r => !r.hidden); });
    }
    setGene(i, quiet) {
      const n = this.n, g = this.g, l = LOCI[i], m = this.mut.get(i), w = weights(g, i); n.ge[this.gene].tabIndex = -1; flag(n.ge[this.gene], 'cur', false); flag(n.gr[this.gene], 'cur', false);
      this.gene = i; n.ge[i].tabIndex = 0; flag(n.ge[i], 'cur', true); flag(n.gr[i], 'cur', true); if (!quiet && !n.gr[i].hidden && this.cur === 'genome') n.gr[i].scrollIntoView({ block: 'nearest' });
      const col = TINT[l.key], al = a => '<div class="al ' + (a ? 'f' : 'm') + '"><p><b>' + (a ? 'Père' : 'Mère') + '</b><span>' + (col ? dot(tint(pure(g, i, a), i)) : '') + esc(GG.geneText(i, g.value(i, a), g.kind)) + '</span></p><i style="--v:' + css(g.value(i, a)) + ';--o:' + (0.32 + 0.68 * Math.min(1, w[a] * 1.25)).toFixed(2) + '"></i><p class="sq ' + (a ? 'f' : 'm') + '">' + seqHtml(GG.alleleBases(g, i, a), m && m[a]) + '<small>dominance ' + g.dominance(i, a) + ' sur 15</small></p></div>';
      const was = m && this.from === 'tronc' ? change(i, this.plant.genome, g) : null, mt = !m ? '' : '<p class="mutation">' + (was ? was.seen ? 'Muté depuis le tronc : ' + esc(was.a2) + ' → ' + esc(was.b) + '.' : was.mute ? 'Muté depuis le tronc, sans que rien ne se voie.' : 'Muté depuis le tronc, à peine.' : 'Muté à la conception : ' + (m[0] && m[1] ? 'les deux allèles diffèrent de ceux des parents.' : "l'allèle " + (m[0] ? 'de la mère' : 'du père') + " n'est plus tout à fait le sien.")) + '</p>';
      const html = '<h4>' + GG.geneLabel(i, g.kind) + '</h4><p class="no">Chromosome ' + (l.chr + 1) + ', gène ' + (i % 8 + 1) + '</p>' + al(0) + al(1) + '<p class="ex">Exprimé : ' + dot(tint(g, i)) + '<b>' + esc(val(g, i)) + '</b></p><p class="why">' + whyText(g, i) + '</p>' + mt; htm(n.det, html);
      if (this.cur === 'sequence') { const q = n.seq.querySelector('.inf'); if (q) htm(q, '<b>' + GG.geneLabel(i, g.kind) + '</b>, ' + GG.CHROMOSOMES[l.chr].toLowerCase() + ' : <span class="mother">' + esc(GG.geneText(i, g.value(i, 0), g.kind)) + '</span> et <span class="father">' + esc(GG.geneText(i, g.value(i, 1), g.kind)) + '</span>, exprimé ' + esc(val(g, i)) + (m ? ' <span class="mutation">(muté)</span>' : '')); n.seq.querySelectorAll('.cur').forEach(x => x.classList.remove('cur')); n.seq.querySelectorAll('[data-g="' + i + '"]').forEach(x => x.classList.add('cur')); }
    }

    /* --- page « Séquence » --- */
    _sequence() {
      const g = this.g, M = this.mut, line = (c, al) => { let s = '<div class="sq ' + (al ? 'f' : 'm') + '">'; for (let i = c * 8; i < c * 8 + 8; i++) { const m = M.get(i); s += '<span data-g="' + i + '">' + seqHtml(GG.alleleBases(g, i, al), m && m[al]) + '</span>'; } return s + '</div>'; };
      const d = [...M.values()].reduce((a, m) => a + [0, 1].reduce((b, al) => b + (m[al] ? 1 : 0), 0), 0);
      this.n.seq.innerHTML = '<p class="no">768 bases : deux brins, <span class="mother">mère</span> et <span class="father">père</span>, six bases par gène. Les quatre premières donnent sa valeur, les deux dernières sa dominance. ' + (d ? '<span class="mutation">En violet, ce qui a changé ' + (this.from === 'tronc' ? 'depuis le tronc.' : 'par rapport aux parents.') + '</span>' : this.from === 'tronc' ? 'Rien n\'a changé depuis le tronc.' : '') + '</p>' + GG.CHROMOSOMES.map((n, c) => '<div class="cr"><p>' + n + '</p><div>' + line(c, 0) + line(c, 1) + '</div></div>').join('') + '<p class="inf"></p>'; this.setGene(this.gene, true);
    }

    /* --- page « Parents » : la méiose, brin par brin --- */
    _parents() {
      const p = this.plant, O = this.orig, refs = [p.mother, p.father], L = this.world.lineage ? this.world.lineage(p) : [], self = refs[0] && refs[1] && refs[0].id === refs[1].id; let h = '';
      if (!refs[0] && !refs[1]) { this.n.par.innerHTML = '<p>' + (p.gen ? "Ses parents ne sont pas connus." : "Sa lignée est venue avec le pré : ses parents ont vécu ailleurs, avant lui.") + '</p><p class="no">Quand une fleur en féconde une autre, chaque parent donne un brin de chacun de ses huit chromosomes, recomposé à partir des deux siens. Les plantes nées ici montrent ce mélange.</p>'; return; }
      h = '<p>Chaque parent a donné un brin de chaque chromosome, recomposé à partir de ses deux brins à lui. ' + (this.isTree ? "C'est l'ADN de la graine, celui du tronc." : '') + '</p>';
      for (let al = 0; al < 2; al++) {
        const r = refs[al], o = O[al], live = r && this.world.byId && this.world.byId(r.id), c = al ? 'f' : 'm', gp = L.filter(q => r && q.of === r.id && q.depth === 2), gm = gp.find(q => q.side === 'mère'), gf = gp.find(q => q.side === 'père');
        h += '<div class="pa ' + c + '"><div class="pw">' + (o ? '<canvas data-al="' + al + '"></canvas>' : '') + '<div><b>' + (al ? 'Père' : 'Mère') + (self ? ' (la même fleur, ou la même plante)' : '') + '</b><p class="latin">' + (r ? esc(r.name) : 'inconnu') + '</p>' + (live && !lost(live) && r.id !== p.id ? '<button class="lk" data-p="' + r.id + '">voir sa fiche</button>' : r ? '<span class="no">n\'est plus dans le pré</span>' : '') + '</div></div>';
        if (o) h += '<div class="st8">' + GG.CHROMOSOMES.map((n, k) => '<div><p>' + n + '</p>' + LOCI.slice(k * 8, k * 8 + 8).map(l => '<i class="s' + o.src[l.i] + (o.mut.has(l.i) ? ' mu' : '') + '" title="' + GG.geneLabel(l.i, p.kind) + ' : ' + esc(GG.geneText(l.i, p.genome.value(l.i, al), p.kind)) + '"></i>').join('') + '</div>').join('') + '</div><p class="no">' + plural(o.cross, 'enjambement') + ' entre ses deux brins, ' + (o.mut.size ? '<span class="mutation">' + plural(o.mut.size, 'mutation') + ' : ' + [...o.mut.keys()].map(i => GG.geneLabel(i, p.kind).toLowerCase()).slice(0, 5).join(', ') + '</span>' : 'aucune mutation') + '.' + (gm || gf ? ' Clair : reçu ' + deLatin(gm ? gm.name : 'sa mère') + '. Sombre : reçu ' + deLatin(gf ? gf.name : 'son père') + '.' : '') + '</p>';
        else h += '<p class="no">' + (r ? "Son génome n'a pas été gardé : on ne peut plus voir lesquels de ses brins ont été transmis." : 'Inconnu.') + '</p>';
        h += '</div>';
      }
      this.n.par.innerHTML = h + '<p class="no lg2">Teinte claire : le brin que le parent tenait de sa propre mère ; sombre, celui de son père. Un changement de teinte au milieu du chromosome est un enjambement.</p>';
      this.n.par.querySelectorAll('canvas').forEach(cv => paintFlower(cv, O[+cv.dataset.al].genome, 54));
    }

    // le monde continue pendant la lecture : on rafraîchit doucement ce qui vit
    tick(dt) {
      if (!this.open || (this.t += dt) < 0.8) return; this.t = 0; this._state(); this._facts(); this._mark();
      if (!this.isTree || this.plant.topo === this.topo && Math.abs(this.plant.height - this.drawnH) < 0.03 * this.drawnH) return;
      if (!this.plant.segs.length) return; if (!this.plant.segs.includes(this.seg)) { let s = this.seg; while (s && !this.plant.segs.includes(s)) s = s.parent; this.long = null; this.hud.toast('Le tronçon que vous lisiez est tombé', 'info'); this._draw(); this.way = null; this.pick(s || this.plant.segs[0]); return; }
      if (this.long && !this.plant.segs.includes(this.long)) { this.long = null; this._path(); } this._draw();
    }
  }

  /* =====================================================================
     Mode photo
     ===================================================================== */
  const FORMATS = [['Plein cadre', 0], ['3:2', 1.5], ['16:9', 16 / 9], ['2,39', 2.39], ['1:1', 1], ['4:5', 0.8], ['9:16', 9 / 16]];
  const MOODS = [['Naturel', {}], ['Doux', { saturation: 0.98, contrast: 0.93, vignette: 0.12, bloom: 0.2 }], ['Vif', { saturation: 1.3, contrast: 1.12, vignette: 0.26, bloom: 0.1 }], ['Argentique', { saturation: 0.76, contrast: 1.15, vignette: 0.42, bloom: 0.13 }], ['Noir et blanc', { saturation: 0, contrast: 1.2, vignette: 0.36, bloom: 0.1 }]];
  const STOPS = [1.4, 2, 2.8, 4, 5.6, 8, 11, 16, 22];

  class Photo {
    constructor(hud) {
      this.hud = hud; this.game = hud.game; this.on = false; this.free = false; this.count = 0; this.v = Object.assign({ focal: 28, stop: 3, ev: 0, grain: 0, format: 0, mood: 0, grid: false, hd: false }, store.get('genetic-garden:photo') || {});
      this.v.format = clamp(this.v.format | 0, 0, FORMATS.length - 1); this.v.mood = clamp(this.v.mood | 0, 0, MOODS.length - 1);
      const row = (k, label, min, max, step) => '<label><span>' + label + '</span><output></output><input type="range" data-v="' + k + '" min="' + min + '" max="' + max + '" step="' + step + '"></label>', chips = (k, L) => '<div class="cs" role="group">' + L.map((f, i) => '<button data-c="' + k + '" data-i="' + i + '">' + f[0] + '</button>').join('') + '</div>';
      const e = this.el = hud.ui.appendChild(mk(`<div class="photo" hidden><div class="gn"></div><div class="fr"><i class="g1"></i><i class="g2"></i><svg viewBox="-20 -20 40 40" class="fo" aria-hidden="true"><path d="M-12-6v-6h6M12-6v-6h-6M-12 6v6h6M12 6v6h-6"/></svg></div>
        <p class="ln num"></p><p class="ks">${kbd('Clic')} photographier ${kbd('Molette')} focale ${kbd('Maj')}+${kbd('Molette')} ouverture ${kbd('O')} réglages ${kbd('P')} sortir</p><p class="ks fk">${kbd('Clic')} dans l'image : reprendre le regard ${kbd('Entrée')} photographier ${kbd('P')} sortir</p><p class="ks dk">${kbd('Glisser')} regarder ${kbd('Entrée')} photographier ${kbd('Molette')} focale ${kbd('O')} réglages ${kbd('P')} sortir</p>
        <div class="op panel on" role="group" aria-label="Réglages de la photo">${row('focal', 'Focale', 0, 1, 0.005)}${row('stop', 'Ouverture', 0, STOPS.length - 1, 1)}${row('ev', 'Exposition', -2, 2, 0.1)}${row('grain', 'Grain', 0, 1, 0.05)}
          <p>Format</p>${chips('format', FORMATS)}<p>Ambiance</p>${chips('mood', MOODS)}<div class="cs"><button data-b="grid">Grille des tiers</button><button data-b="hd">Double définition</button></div>
          <div class="act"><button class="btn primary sh">Photographier</button><button class="btn ex">Sortir</button></div></div>
        <figure class="last"><canvas></canvas><figcaption></figcaption></figure><div class="flash"></div></div>`));
      const $ = s => e.querySelector(s); this.n = { fr: $('.fr'), gn: $('.gn'), ln: $('.ln'), op: $('.op'), last: $('.last'), lastC: $('.last canvas'), lastT: $('.last figcaption'), flash: $('.flash'), fo: $('.fo'), in: [...e.querySelectorAll('input')], ch: [...e.querySelectorAll('[data-c]')], tg: [...e.querySelectorAll('[data-b]')] };
      e.addEventListener('input', ev => { const k = ev.target.dataset.v; if (!k) return; const x = +ev.target.value; this.v[k] = k === 'focal' ? 14 * Math.pow(200 / 14, x) : x; this.sync(); });
      e.addEventListener('click', ev => { const b = ev.target.closest('button'); if (!b) return; if (b.dataset.c) this.v[b.dataset.c] = +b.dataset.i; else if (b.dataset.b) this.v[b.dataset.b] = !this.v[b.dataset.b]; else if (b.classList.contains('sh')) this.shoot(); else this.close(); this.sync(); });
      // les flèches règlent un curseur, elles ne font pas marcher
      this.n.op.addEventListener('keydown', ev => { if (/^(Arrow|Page|Home|End| $)/.test(ev.key) || (ev.key === 'Enter' && ev.target.tagName === 'BUTTON')) ev.stopPropagation(); });
      addEventListener('wheel', ev => { if (!this.on || this.n.op.contains(ev.target)) return; const s = Math.sign(ev.deltaY || ev.deltaX); if (ev.shiftKey) this.v.stop = clamp(this.v.stop + s, 0, STOPS.length - 1); else this.v.focal = clamp(this.v.focal * Math.pow(1.09, -s), 14, 200); this.sync(); }, { passive: true });
      addEventListener('mousedown', ev => { if (!this.on || ev.button !== 0 || this.n.op.contains(ev.target) || performance.now() - this.t0 < 250) return; const pl = this.game.player; if (!this.free && pl && pl.dragLook) return;      // sans verrou de souris, cliquer sert à regarder : Entrée déclenche
        if (this.free || (pl && pl.locked === false)) { this.options(false); return; } this.shoot(); });
      for (const m of [this.n.last, this.n.flash]) m.addEventListener('animationend', () => m.classList.remove('go'));      // sinon l'animation repart quand la vue photo réapparaît
      addEventListener('resize', () => { if (this.on) this.sync(); });
      this._back = () => { if (this.set !== undefined && this.game.gfx.exposure === this.set) this.game.gfx.exposure = this.base; };
    }
    open() {
      const g = this.game, x = g.gfx; if (this.on) return; this.on = true; this.free = false; this.t0 = performance.now(); this.set = undefined; this.fov = x.camera.fov; this.dist = 4; this.goal = 4; this.ft = 0;
      this.saved = { dof: Object.assign({}, x.dof), grade: Object.assign({}, x.grade) }; if (g.player) g.player.freeFly = true; if (g.trees && g.trees.highlight) g.trees.highlight(null, null, false); if (g.herbs && g.herbs.highlight) g.herbs.highlight(null);
      this.n.last.classList.remove('go'); this.n.flash.classList.remove('go'); this.el.classList.toggle('drag', !!(g.player && g.player.dragLook));
      this.el.hidden = false; this.n.op.classList.remove('show'); this.el.classList.remove('bare', 'free'); this.sync(); g.setState('photo');
    }
    close() { if (!this.on) return; const free = this.free; this.leave(); this.game.setState('play'); const p = this.game.player; if (p && p.lock && (free || p.locked === false)) p.lock(); }
    // rend au moteur tous ses réglages
    leave() {
      const g = this.game, x = g.gfx; if (!this.on) return; this.on = false; this.free = false; Object.assign(x.dof, this.saved.dof); Object.assign(x.grade, this.saved.grade); this._back(); this.set = undefined;
      x.camera.fov = g.settings.fov || 66; x.camera.updateProjectionMatrix(); if (g.player) g.player.freeFly = false; this.el.hidden = true; store.set('genetic-garden:photo', this.v);
    }
    options(on) { const p = this.game.player; this.free = on; this.n.op.classList.toggle('show', on); this.el.classList.toggle('free', on); if (p) on ? p.unlock && p.unlock() : p.lock && p.lock(); if (on) this.n.in[0].focus({ preventScroll: true }); else if (document.activeElement) document.activeElement.blur(); }
    key(e, k) {
      if (e.repeat) return false;
      if (k === 'p' || k === 'escape') { e.preventDefault(); this.close(); return true; } if (k === 'o') { this.options(!this.free); return true; }
      if (k === 'h') { this.el.classList.toggle('bare'); return true; } if (k === 'enter') { this.shoot(); return true; } return false;
    }
    get stop() { return STOPS[this.v.stop | 0] || 5.6; }
    frame() { const W = innerWidth, H = innerHeight, r = FORMATS[this.v.format][1]; if (!r) return [0, 0, W, H]; const w = r > W / H ? W : H * r, h = r > W / H ? W / r : H; return [(W - w) / 2, (H - h) / 2, w, h]; }
    sync() {
      const n = this.n, v = this.v, f = this.frame(), vals = { focal: Math.log(v.focal / 14) / Math.log(200 / 14), stop: v.stop, ev: v.ev, grain: v.grain }, out = { focal: Math.round(v.focal) + ' mm', stop: 'f/' + String(this.stop).replace('.', ','), ev: (v.ev > 0 ? '+' : '') + fr(v.ev, 1) + ' IL', grain: v.grain ? pc(v.grain) : 'aucun' };
      n.fr.style.cssText = 'left:' + f[0] + 'px;top:' + f[1] + 'px;width:' + f[2] + 'px;height:' + f[3] + 'px'; n.fr.classList.toggle('full', !v.format); n.fr.classList.toggle('grid', !!v.grid);
      for (const i of n.in) { const k = i.dataset.v; if (document.activeElement !== i || k !== 'focal') i.value = vals[k]; i.previousElementSibling.textContent = out[k]; }
      for (const b of n.ch) b.setAttribute('aria-pressed', v[b.dataset.c] === +b.dataset.i); for (const b of n.tg) b.setAttribute('aria-pressed', !!v[b.dataset.b]); this.out = out;
      if (v.grain && !this.tile) this._tile(); n.gn.style.opacity = v.grain * 0.3; n.gn.style.display = v.grain ? '' : 'none'; if (this.on) Object.assign(this.game.gfx.grade, this.saved.grade, MOODS[v.mood][1]);
    }
    _tile() { const c = this.tile = document.createElement('canvas'), s = c.width = c.height = 256, x = c.getContext('2d'), d = x.createImageData(s, s), r = new GG.RNG(77); for (let i = 0; i < s * s; i++) { const v = clamp(128 + r.gauss() * 46, 0, 255); d.data[i * 4] = d.data[i * 4 + 1] = d.data[i * 4 + 2] = v; d.data[i * 4 + 3] = 255; } x.putImageData(d, 0, 0); this.n.gn.style.backgroundImage = 'url(' + c.toDataURL() + ')'; }

    // distance du premier obstacle au centre de l'image : sol, fleurs, bois et feuillages
    measure() {
      const g = this.game, w = g.world, o = g.gfx.camera.position, d = this._d || (this._d = new THREE.Vector3()), p = this._p || (this._p = [0, 0, 0]); d.set(0, 0, -1).applyQuaternion(g.gfx.camera.quaternion); let best = 80;
      for (let t = 0.15, i = 0; i < 140 && t < best; i++) { const y = o.y + d.y * t - GG.terrain.surface(o.x + d.x * t, o.z + d.z * t); if (y < 0.004) { best = t; break; } t += Math.max(0.015, y * 0.5); }
      const near = (x, y, z, r) => { const ax = x - o.x, ay = y - o.y, az = z - o.z, t = ax * d.x + ay * d.y + az * d.z; if (t < 0.06 || t > best) return; const ex = ax - d.x * t, ey = ay - d.y * t, ez = az - d.z * t; if (ex * ex + ey * ey + ez * ez < r * r) best = t; };
      for (const h of w.herbs) {
        const ax = h.x - o.x, az = h.z - o.z, ay = h.y + 0.35 - o.y, t = ax * d.x + ay * d.y + az * d.z; if (t < -1 || t > best + 1.2) continue; const ex = ax - d.x * t, ey = ay - d.y * t, ez = az - d.z * t; if (ex * ex + ey * ey + ez * ez > 1.4) continue;
        const H = h.height; if (h.open > 0.15 && h.wilt < 0.8) for (let i = 0; i < h.plan.heads.length; i++) { h.headPos(i, p); near(p[0], p[1], p[2], 0.012 + h.ph.flowerSize * h.scale * h.plan.heads[i].size); } for (let i = 0; i < 6; i++) near(h.x, h.y + H * i / 6, h.z, 0.03);
      }
      for (const t of w.trees) { const cy = t.y + t.height / 2, R = Math.hypot(t.crown * 1.3, t.height / 2) + 0.5, ax = t.cx - o.x, ay = cy - o.y, az = t.cz - o.z, k = ax * d.x + ay * d.y + az * d.z; if (k < -R || k > best + R || ax * ax + ay * ay + az * az - k * k > R * R) continue; for (const s of t.segs) { const r = Math.max(s.r0 * 1.1, s.leafy > 0 && t.leaf * (1 - t.fall) > 0.3 ? 0.16 : 0.02), m = 1 + Math.min(5, Math.ceil(s.len / 0.3)); for (let i = 0; i <= m; i++) { GG.curvePoint(s, i / m, p); near(p[0], p[1], p[2], r); } } }
      return best;
    }
    tick(dt) {
      const x = this.game.gfx, c = x.camera, v = this.v, want = 2 * Math.atan(12 / v.focal) * 180 / Math.PI; this.fov = Math.abs(this.fov - want) < 0.02 ? want : damp(this.fov, want, 9, dt); c.fov = this.fov; c.updateProjectionMatrix();
      if (this.set === undefined || x.exposure !== this.set) this.base = x.exposure; this.set = x.exposure = this.base * Math.pow(2, v.ev); queueMicrotask(this._back);     // le ciel retrouve sa valeur après l'image
      if ((this.ft -= dt) <= 0) { this.ft = 0.14; this.goal = this.measure(); txt(this.n.ln, this.out.focal + '   ' + this.out.stop + '   ' + this.out.ev + '   mise au point ' + (this.goal > 60 ? "à l'infini" : 'à ' + metres(this.goal)) + (v.format ? '   ' + FORMATS[v.format][0] : '') + (v.mood ? '   ' + MOODS[v.mood][0] : '')); }
      this.dist = damp(this.dist, this.goal, 7, dt); flag(this.n.fo, 'ok', Math.abs(this.dist - this.goal) < 0.05 * this.goal);
      // profondeur de champ d'un objectif réel (24 × 36), adoucie de très près pour garder un sujet lisible
      const f = v.focal, a = f * f / (this.stop * Math.max(20, this.dist * 1000 - f)) * 30 / 11; x.dof.focus = this.dist; x.dof.strength = Math.min(a, 2.6 * Math.pow(1.4 / this.stop, 0.55)); x.dof.on = x.dof.strength > 0.03;
    }
    shoot() {
      if (!this.on || this.busy) return; const g = this.game, x = g.gfx, q = x.quality, pr = q.pr, v = this.v, w = g.world; this.busy = true;
      try {
        x.exposure = this.base * Math.pow(2, v.ev); if (v.hd) { q.pr = Math.min(2, pr * 2) / Math.min(1.5, Math.min(devicePixelRatio || 1, 1.5)); x.resize(true); }
        x.render(0); const f = this.frame(), kx = x.canvas.width / innerWidth, ky = x.canvas.height / innerHeight, cv = document.createElement('canvas'), W = cv.width = Math.round(f[2] * kx), H = cv.height = Math.round(f[3] * ky), c = cv.getContext('2d');   // rendre puis lire dans la même tâche
        c.drawImage(x.canvas, f[0] * kx, f[1] * ky, f[2] * kx, f[3] * ky, 0, 0, W, H);
        if (v.grain) { if (!this.tile) this._tile(); c.save(); c.globalCompositeOperation = 'overlay'; c.globalAlpha = v.grain * 0.3; c.scale(kx, kx); c.fillStyle = c.createPattern(this.tile, 'repeat'); c.fillRect(0, 0, W / kx, H / kx); c.restore(); }
        if (v.hd) { q.pr = pr; x.resize(true); x.render(0); } this._back();
        const name = 'genetic-garden-an' + (w.year + 1) + '-' + String(w.seasonName || '').toLowerCase().normalize('NFD').replace(/[^a-z]/g, '') + '-' + Date.now().toString(36) + '.png'; this.name = name; this.size = [W, H];
        cv.toBlob(b => { if (!b) return; const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = name; if (!g.noDownload) a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 20000); }, 'image/png');
        const n = this.n, tw = W > H ? 190 : 190 * W / H, th = W > H ? 190 * H / W : 190; fit(n.lastC, tw, th).drawImage(cv, 0, 0, tw, th); n.lastT.textContent = W + ' × ' + H + ', dans vos téléchargements';
        for (const m of [n.last, n.flash]) { m.classList.remove('go'); void m.offsetWidth; m.classList.add('go'); } this.count++; GG.emit('photo', name);
      } catch (e) { q.pr = pr; x.resize(true); this.hud.toast("La photo n'a pas pu être enregistrée", 'non'); }
      this.busy = false;
    }
  }

  GG.Hud = Hud;
})(globalThis.GG);
