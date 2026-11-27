'use strict';
// ADN diploïde : chaque gène porte 2 allèles dans [0,1]. dom : 0 = codominance, 1 = le plus fort domine, -1 = récessif fort
(function (GG) {
  const { rnd, gauss, lerp, c01, hsl } = GG;
  const G = GG.GENES = [
    ['taille', 'Longueur de tronçon', 'S', 0], ['epais', 'Épaisseur', 'S', 0],
    ['ramif', 'Ramification', 'S', 0], ['angle', 'Angle des branches', 'S', 0],
    ['spirale', 'Phyllotaxie', 'S', 0], ['courbe', 'Courbure', 'S', 0],
    ['gravi', 'Port', 'S', 0], ['reduc', 'Réduction par niveau', 'S', 0],
    ['ordre', 'Niveaux de branches', 'S', 0], ['ecorce', 'Teinte écorce / tige', 'S', 0],
    ['fTaille', 'Taille des feuilles', 'F', 0], ['fForme', 'Largeur des feuilles', 'F', 0],
    ['fPointe', 'Galbe des feuilles', 'F', 0], ['fTeinte', 'Teinte des feuilles', 'F', 0],
    ['fDens', 'Densité du feuillage', 'F', 0], ['fAutomne', 'Couleur d\'automne', 'F', 0],
    ['pNb', 'Nombre de pétales', 'P', 0], ['pLong', 'Longueur des pétales', 'P', 0],
    ['pLarg', 'Largeur des pétales', 'P', 0], ['pPointe', 'Bout des pétales', 'P', 0],
    ['pCoupe', 'Galbe de la corolle', 'P', 0], ['pTeinte', 'Teinte des pétales', 'P', 0],
    ['pSat', 'Saturation', 'P', 0], ['pLum', 'Clarté', 'P', 0],
    ['motif', 'Motif des pétales', 'P', 1], ['mTeinte', 'Teinte du motif', 'P', 0],
    ['couches', 'Rangs de pétales', 'P', -1], ['coeur', 'Taille du cœur', 'P', 0],
    ['cTeinte', 'Teinte du cœur', 'P', 0], ['inflo', 'Inflorescence', 'P', 1],
    ['vigueur', 'Vigueur', 'V', 0], ['longev', 'Longévité', 'V', 0],
    ['fecond', 'Fécondité', 'V', 0], ['disper', 'Dispersion (graines)', 'V', 0],
    ['saison', 'Époque de floraison', 'V', 0], ['ombre', 'Tolérance à l\'ombre', 'V', 0],
    ['mutab', 'Instabilité de l\'ADN', 'V', 0], ['fruit', 'Teinte du fruit', 'V', 0]
  ].map(a => ({ k: a[0], n: a[1], g: a[2], d: a[3] }));
  const NG = GG.NG = G.length, I = GG.GI = {};
  G.forEach((g, i) => { I[g.k] = i; });
  GG.GROUPS = { S: 'Structure', F: 'Feuillage', P: 'Fleur', V: 'Vie' };
  GG.MOTIFS = ['uni', 'cœur dégradé', 'rayures', 'taches', 'liseré'];
  GG.INFLOS = ['solitaire', 'épi', 'ombelle'];

  // Lignées fondatrices (valeurs non précisées : tirées au hasard)
  const FOUND = [[
    { taille: .7, ramif: .3, ordre: .3, pNb: .12, pLong: .8, pLarg: .9, pPointe: .7, pCoupe: .72, pTeinte: .29, pSat: .95, pLum: .2, motif: .3, mTeinte: .97, couches: .1, coeur: .25, cTeinte: .1, inflo: .1 },
    { taille: .6, ordre: .45, pNb: .86, pLong: .62, pLarg: .1, pPointe: .45, pCoupe: .52, pSat: 0, pLum: .97, motif: .05, couches: .2, coeur: .8, cTeinte: .95, inflo: .1 },
    { taille: .65, pNb: .5, pLong: .5, pLarg: .3, pPointe: .92, pCoupe: .55, pTeinte: .95, pSat: .85, pLum: .3, motif: .1, couches: .5, coeur: .3, cTeinte: .2, inflo: .1 },
    { taille: .35, ramif: .7, ordre: .7, pNb: .2, pLong: .35, pLarg: .78, pPointe: .55, pCoupe: .7, pTeinte: .02, pSat: 1, pLum: .3, motif: .05, couches: .1, coeur: .35, cTeinte: .9, inflo: .1 },
    { taille: .9, ramif: .15, ordre: .1, pNb: .2, pLong: .4, pLarg: .6, pCoupe: .95, pTeinte: .75, pSat: .8, pLum: .35, motif: .3, mTeinte: .03, couches: .1, inflo: .5 },
    { taille: .85, ramif: .5, ordre: .5, pNb: .2, pLong: .2, pLarg: .6, pCoupe: .5, pSat: .04, pLum: .95, motif: .05, coeur: .4, cTeinte: .8, couches: .1, inflo: .92 },
    { taille: .5, pNb: .22, pLong: .55, pLarg: .7, pPointe: .9, pCoupe: .5, pTeinte: .5, pSat: .8, pLum: .6, motif: .92, mTeinte: .03, couches: .15, coeur: .2, inflo: .1 },
    { taille: .45, ramif: .6, ordre: .55, pNb: .4, pLong: .6, pLarg: .4, pPointe: .2, pCoupe: .3, pTeinte: .16, pSat: .95, pLum: .35, motif: .5, mTeinte: .3, couches: .1, coeur: .5, cTeinte: .3, inflo: .1 }
  ], [
    { taille: .55, epais: .8, ramif: .7, angle: .7, gravi: .6, ordre: .72, ecorce: .25, fTaille: .5, fForme: .7, fTeinte: .5, fAutomne: .5, longev: .9, vigueur: .4, pSat: .2, pLum: .85, pTeinte: .1, pNb: .2 },
    { taille: .8, epais: .3, ramif: .4, angle: .15, gravi: .85, ordre: .62, ecorce: .95, fTaille: .25, fForme: .6, fTeinte: .2, fAutomne: .95, longev: .4, vigueur: .8, pNb: .15, pSat: .3 },
    { taille: .45, ramif: .6, angle: .55, gravi: .62, ordre: .66, ecorce: .4, fAutomne: .1, pTeinte: .5, pSat: .55, pLum: .85, pNb: .2, pLarg: .7, pLong: .7, fruit: .3, inflo: .8, fTeinte: .4 },
    { taille: .6, ramif: .5, angle: .5, gravi: .04, courbe: .6, fForme: .08, fTaille: .6, fTeinte: .3, ordre: .78, ecorce: .5, fAutomne: .8, pNb: .1 }
  ]];

  GG.founder = function (kind, which) {
    const list = FOUND[kind], a = list[which == null ? (rnd() * list.length) | 0 : which % list.length];
    const d = new Float32Array(NG * 2);
    for (let i = 0; i < NG; i++) {
      const base = a[G[i].k] != null ? a[G[i].k] : lerp(.2, .8, rnd());
      d[i * 2] = c01(base + gauss() * .05); d[i * 2 + 1] = c01(base + gauss() * .05);
    }
    return d;
  };
  GG.expr = function (d, i) {
    const a = d[i * 2], b = d[i * 2 + 1], m = G[i].d;
    return m === 0 ? (a + b) * .5 : m > 0 ? Math.max(a, b) : Math.min(a, b);
  };
  function mutate(v, sd) { return rnd() < .12 ? rnd() : c01(v + gauss() * sd); }
  // Méiose : un allèle sur deux par gène, avec rare mutation
  GG.gamete = function (d) {
    const g = new Float32Array(NG);
    for (let i = 0; i < NG; i++) { let v = d[i * 2 + (rnd() < .5 ? 0 : 1)]; if (rnd() < .025) v = mutate(v, .16); g[i] = v; }
    return g;
  };
  GG.fuse = function (ga, gb) {
    const d = new Float32Array(NG * 2);
    for (let i = 0; i < NG; i++) { d[i * 2] = ga[i]; d[i * 2 + 1] = gb[i]; }
    return d;
  };
  // Copie somatique d'un tronçon vers le suivant : p = chance qu'une mutation survienne
  GG.somatic = function (d, p, force) {
    const c = new Float32Array(d); let muts = null;
    if (force || rnd() < p) {
      const n = force || (rnd() < .2 ? 2 : 1); muts = [];
      for (let k = 0; k < n; k++) {
        const j = (rnd() * NG * 2) | 0, old = c[j]; let v = mutate(old, .24);
        if (Math.abs(v - old) < .1) v = c01(old + (rnd() < .5 ? -1 : 1) * (.12 + rnd() * .2));
        if (Math.abs(v - old) < .05) v = old > .5 ? old - .25 : old + .25;
        c[j] = v; muts.push(j >> 1);
      }
    }
    return { dna: c, muts };
  };
  GG.diff = function (a, b) {
    const r = [];
    for (let i = 0; i < NG; i++) if (Math.abs(a[i * 2] - b[i * 2]) > 1e-4 || Math.abs(a[i * 2 + 1] - b[i * 2 + 1]) > 1e-4) r.push(i);
    return r;
  };
  const petHue = GG.petHue = t => (((55 - t * 190) % 360) + 360) % 360 / 360;

  // Phénotype : traduction de l'ADN en mesures concrètes. kind : 0 = fleur, 1 = arbre
  GG.pheno = function (d, kind) {
    const e = k => GG.expr(d, I[k]), T = kind === 1, P = {};
    P.len = T ? lerp(1.2, 3.2, e('taille')) : lerp(.14, .6, e('taille'));
    P.tipR = T ? lerp(.009, .02, e('epais')) : lerp(.0035, .009, e('epais'));
    P.ramif = T ? lerp(.7, 2.4, e('ramif')) : lerp(0, 2.6, e('ramif'));
    P.angle = T ? lerp(.35, 1.25, e('angle')) : lerp(.25, 1.1, e('angle'));
    P.spiral = lerp(1.6, 3.0, e('spirale'));
    P.curve = lerp(0, .55, e('courbe'));
    P.gravi = lerp(-.5, .55, e('gravi'));
    P.reduc = T ? lerp(.68, .92, e('reduc')) : lerp(.5, .85, e('reduc'));
    P.maxDepth = Math.round(T ? lerp(3, 6.3, e('ordre')) : lerp(0, 2.3, e('ordre')));
    const ec = e('ecorce');
    P.bark = T ? hsl(lerp(.04, .1, ec), lerp(.4, .08, ec), lerp(.23, .74, ec * ec)) : hsl(lerp(.2, .32, ec), .45, lerp(.26, .4, ec));
    P.fSize = T ? lerp(.14, .3, e('fTaille')) : lerp(.07, .2, e('fTaille'));
    P.fW = lerp(.13, .5, e('fForme'));
    P.fPos = lerp(.25, .68, e('fPointe'));
    const ft = e('fTeinte');
    P.fCol = hsl(lerp(.19, .4, ft), lerp(.62, .42, ft), lerp(.4, .27, ft));
    P.fN = T ? lerp(4, 10, e('fDens')) : lerp(3, 8.4, e('fDens'));
    P.fAut = hsl(lerp(0, .15, e('fAutomne')), .82, lerp(.36, .5, e('fAutomne')));
    P.pN = Math.round(3 + 18 * Math.pow(e('pNb'), 1.6));
    P.pLen = T ? lerp(.045, .09, e('pLong')) : lerp(.035, .14, e('pLong'));
    P.pW = lerp(.16, .6, e('pLarg'));
    P.pTip = e('pPointe');
    P.pCup = lerp(-1, 1, e('pCoupe'));
    P.pCol = hsl(petHue(e('pTeinte')), lerp(.04, 1, e('pSat')), lerp(.4, .93, e('pLum')));
    P.pat = Math.min(4, (e('motif') * 5) | 0);
    const mt = e('mTeinte');
    P.pCol2 = mt < .07 ? [250, 248, 240] : mt > .93 ? [42, 16, 46] : hsl(petHue(mt), .9, .42);
    P.layers = 1 + Math.min(2, (e('couches') * 3) | 0);
    P.heart = lerp(.12, .55, e('coeur')) * P.pLen;
    const ct = e('cTeinte');
    P.cCol = hsl(lerp(.03, .16, ct), .85, lerp(.14, .55, ct));
    P.inflo = Math.min(2, (e('inflo') * 3) | 0);
    P.vig = lerp(.65, 1.5, e('vigueur'));
    P.life = (T ? lerp(9, 34, e('longev')) : lerp(.9, 3.2, e('longev'))) * (1.25 - .5 * e('vigueur'));
    P.seeds = lerp(2, 6, e('fecond')) * (1.25 - .5 * e('longev'));
    P.disp = T ? lerp(5, 24, e('disper')) : lerp(.7, 7, e('disper'));
    P.bloom = T ? lerp(.03, .15, e('saison')) : lerp(.06, .48, e('saison'));
    P.shade = e('ombre');
    P.mut = lerp(.025, .17, e('mutab'));
    P.fruitCol = hsl(petHue(lerp(.1, .85, e('fruit'))), .85, .42);
    return P;
  };

  // Valeur lisible d'un gène exprimé (pour la loupe)
  GG.geneText = function (k, P, kind) {
    const cm = v => (v * 100 < 10 ? (v * 100).toFixed(1) : Math.round(v * 100)) + ' cm', deg = v => Math.round(v * 57.3) + '°';
    switch (k) {
      case 'taille': return cm(P.len); case 'epais': return 'ø ' + (P.tipR * 2000).toFixed(0) + ' mm';
      case 'ramif': return (1 + P.ramif).toFixed(1) + ' / nœud'; case 'angle': return deg(P.angle);
      case 'spirale': return deg(P.spiral); case 'courbe': return Math.round(P.curve * 180) + ' %';
      case 'gravi': return P.gravi < -.15 ? 'pleureur' : P.gravi > .25 ? 'dressé' : 'étalé';
      case 'reduc': return '×' + P.reduc.toFixed(2); case 'ordre': return P.maxDepth + ' niveaux';
      case 'fTaille': return cm(P.fSize); case 'fForme': return P.fW < .22 ? 'étroite' : P.fW > .38 ? 'large' : 'ovale';
      case 'fPointe': return P.fPos < .4 ? 'ovée' : P.fPos > .55 ? 'spatulée' : 'elliptique';
      case 'fDens': return '~' + P.fN.toFixed(0) + ' / tronçon';
      case 'pNb': return P.pN + ' pétales'; case 'pLong': return cm(P.pLen);
      case 'pLarg': return Math.round(P.pW * 200) + ' %';
      case 'pPointe': return P.pTip < .33 ? 'pointu' : P.pTip < .66 ? 'arrondi' : 'échancré';
      case 'pCoupe': return P.pCup > .35 ? 'en coupe' : P.pCup < -.35 ? 'réfléchie' : 'à plat';
      case 'motif': return GG.MOTIFS[P.pat]; case 'couches': return P.layers + (P.layers > 1 ? ' rangs' : ' rang');
      case 'coeur': return cm(P.heart * 2); case 'inflo': return kind ? 'bouquets ×' + (1 + P.inflo) : GG.INFLOS[P.inflo];
      case 'vigueur': return '×' + P.vig.toFixed(2); case 'longev': return P.life.toFixed(1) + ' ans';
      case 'fecond': return '~' + P.seeds.toFixed(1) + ' graines'; case 'disper': return P.disp.toFixed(1) + ' m';
      case 'saison': return P.bloom < .25 ? 'printemps' : P.bloom < .5 ? 'été' : 'automne';
      case 'ombre': return Math.round(P.shade * 100) + ' %'; case 'mutab': return (P.mut * 100).toFixed(0) + ' % / copie';
    }
    return '';
  };
  // Couleur associée à un allèle (pastilles de la loupe)
  GG.alleleColor = function (k, v, kind) {
    switch (k) {
      case 'pTeinte': return hsl(petHue(v), .9, .55); case 'mTeinte': return v < .07 ? [250, 248, 240] : v > .93 ? [42, 16, 46] : hsl(petHue(v), .9, .42);
      case 'fTeinte': return hsl(lerp(.19, .4, v), .55, .35); case 'fAutomne': return hsl(lerp(0, .15, v), .82, .45);
      case 'cTeinte': return hsl(lerp(.03, .16, v), .85, lerp(.14, .55, v)); case 'fruit': return hsl(petHue(lerp(.1, .85, v)), .85, .42);
      case 'ecorce': return kind ? hsl(.07, .25, lerp(.16, .7, v * v)) : hsl(lerp(.2, .32, v), .45, .33);
      case 'pSat': return hsl(.95, v, .6); case 'pLum': return hsl(0, 0, lerp(.3, .95, v));
    }
    return null;
  };
  // Nom pseudo-latin déduit du phénotype
  const HG = ['Trifolia', 'Quadrella', 'Pentaria', 'Hexalis', 'Stellaria', 'Radiata', 'Multiflora', 'Corona'];
  const TG = ['Pendula', 'Quercina', 'Betulia', 'Populina', 'Prunella', 'Tiliana'];
  const EP = [[55, 'lutea'], [35, 'aurea'], [15, 'aurantiaca'], [-15, 'rubra'], [-50, 'rosea'], [-80, 'purpurea'], [-110, 'violacea'], [-140, 'caerulea']];
  GG.nameOf = function (d, kind) {
    const e = k => GG.expr(d, I[k]), P = GG.pheno(d, kind);
    let gen;
    if (kind) gen = P.gravi < -.15 ? TG[0] : TG[1 + Math.min(4, (e('ecorce') * 2.5 + e('angle') * 2.5) | 0)];
    else gen = (P.inflo === 1 ? 'Spica ' : P.inflo === 2 ? 'Umbella ' : '') + HG[Math.min(7, Math.max(0, P.pN <= 6 ? P.pN - 3 : 4 + ((P.pN - 7) / 4 | 0)))].toLowerCase();
    gen = gen.charAt(0).toUpperCase() + gen.slice(1);
    let ep = 'alba';
    if (e('pSat') > .22) { const h = 55 - e('pTeinte') * 190; ep = EP.reduce((b, x) => Math.abs(x[0] - h) < Math.abs(b[0] - h) ? x : b)[1]; }
    const m = ['', ' ocellata', ' striata', ' maculata', ' marginata'][P.pat];
    return gen + ' ' + ep + m + (P.layers > 1 ? ' plena' : '');
  };
})(window.GG);
