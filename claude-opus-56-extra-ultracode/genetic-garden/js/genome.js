/* Genetic Garden — l'ADN.
   Un génome diploïde : 8 chromosomes × 8 gènes, deux allèles par gène (mère, père).
   Chaque allèle tient sur 6 bases ACGT : 4 pour sa valeur (0-255), 2 pour sa dominance (0-15).
   Stockage : Uint8Array(256), octet = [gène*4 + allèle*2 + (0 valeur | 1 dominance)].
   - méiose + fécondation  : GG.cross(mère, père, rng)
   - copie d'un tronçon    : GG.somaticCopy(génome, rng) -> le même génome, ou un mutant
   - lecture du génome     : GG.express(génome) -> phénotype (mis en cache) */
'use strict';
(function (GG) {
  const { clamp01, lerp, smooth } = GG;
  const N = 64, CHR = 8;
  const pc = v => Math.round(v * 100) + ' %';
  const cm = m => m < 1 ? (m * 100 < 10 ? (m * 100).toFixed(1).replace('.', ',') : Math.round(m * 100)) + ' cm' : m.toFixed(1).replace('.', ',') + ' m';
  const T = k => k === 'T';
  const deg = v => Math.round(v) + '°';

  const PATTERNS = GG.PATTERNS = ['uni', 'dégradé', 'œil', 'liseré', 'nervures', 'mouchetures'];
  const BARKS = GG.BARKS = ['lisse', 'crevassée', 'rubanée', 'écailleuse'];
  const INFLOS = GG.INFLOS = ['solitaire', 'grappe', 'ombelle', 'corymbe', 'verticilles'];
  const petalHue = v => (205 + v * 273) % 360;
  const fruitHue = v => (290 + v * 190) % 360;

  /* Table des gènes. mode : q = additif pondéré par la dominance, d = l'allèle dominant l'emporte, r = récessif (il faut deux copies).
     dec(v, kind) : valeur 0..1 -> grandeur utile ; txt(x, v, kind) : la même chose en clair. */
  const L = [
    // Chromosome 1 — Stature
    ['size', 'Taille adulte', 'q', (v, k) => T(k) ? 3.2 + 11 * Math.pow(v, 1.15) : 0.1 + 1.05 * Math.pow(v, 1.5), x => cm(x)],
    ['growth', 'Vitesse de croissance', 'q', (v, k) => T(k) ? lerp(50, 19, v) : lerp(34, 11, v), (x, v, k) => T(k) ? Math.round(x) + ' j par tronçon' : 'adulte en ' + Math.round(x) + ' j'],
    ['longevity', 'Longévité', 'q', (v, k) => T(k) ? 12 + 40 * Math.pow(v, 1.3) : 0.8 + 3.7 * Math.pow(v, 1.4), x => x.toFixed(x < 10 ? 1 : 0).replace('.', ',') + ' ans'],
    ['thickness', 'Épaisseur du bois', 'q', v => 0.6 + 1.1 * v, x => '× ' + x.toFixed(2).replace('.', ',')],
    ['sinuosity', 'Sinuosité', 'q', v => v, x => pc(x)],
    ['taper', 'Effilement', 'q', v => v, x => pc(x)],
    ['barkHue', "Teinte de l'écorce", 'q', v => lerp(28, 96, v), (x, v, k) => !T(k) ? v < 0.35 ? 'verte' : v < 0.65 ? 'vert olive' : 'olive' : x < 45 ? 'rousse' : x < 65 ? 'brune' : x < 82 ? 'fauve' : 'grise'],
    ['barkTone', "Clarté de l'écorce", 'q', v => 0.24 + 0.62 * Math.pow(v, 1.4), (x, v, k) => !T(k) ? 'sans effet' : x < 0.35 ? 'sombre' : x < 0.52 ? 'moyenne' : x < 0.7 ? 'claire' : 'blanche'],
    // Chromosome 2 — Ramure
    ['branchAngle', 'Angle des branches', 'q', (v, k) => T(k) ? 18 + 64 * v : 10 + 48 * v, x => deg(x)],
    ['branchCount', 'Branches par nœud', 'd', (v, k) => T(k) ? 2 + Math.floor(Math.pow(v, 1.5) * 2.7) : 1 + Math.floor(Math.pow(v, 1.6) * 5.5), (x, v, k) => T(k) ? x + ' par nœud' : x + (x > 1 ? ' tiges' : ' tige')],
    ['apical', 'Dominance de la flèche', 'q', v => v, x => pc(x)],
    ['internode', 'Longueur des entre-nœuds', 'q', v => v, x => pc(x)],
    ['phyllotaxis', 'Angle de phyllotaxie', 'q', v => 85 + 95 * v, x => deg(x)],
    ['tropism', 'Port de la ramure', 'q', v => v * 2 - 1, x => x < -0.45 ? 'pleureur' : x < -0.1 ? 'retombant' : x < 0.35 ? 'étalé' : x < 0.7 ? 'ascendant' : 'fastigié'],
    ['barkPattern', "Motif de l'écorce", 'd', v => Math.min(3, Math.floor(v * 4)), (x, v, k) => T(k) ? BARKS[x] : 'sans effet'],
    ['mutability', 'Taux de mutation', 'q', v => 0.025 * Math.pow(10, v * 1.1), x => pc(x) + ' par copie'],
    // Chromosome 3 — Feuillage
    ['leafSize', 'Taille des feuilles', 'q', (v, k) => T(k) ? 0.05 + 0.1 * v : 0.03 + 0.15 * Math.pow(v, 1.2), x => cm(x)],
    ['leafWidth', 'Largeur des feuilles', 'q', v => 0.1 + 0.85 * v, x => x < 0.25 ? 'linéaire' : x < 0.45 ? 'lancéolée' : x < 0.7 ? 'ovale' : 'arrondie'],
    ['leafTip', 'Pointe des feuilles', 'q', v => v, x => x < 0.35 ? 'obtuse' : x < 0.7 ? 'aiguë' : 'acuminée'],
    ['leafLobes', 'Lobes des feuilles', 'd', v => v < 0.5 ? 0 : 3 + 2 * Math.floor((v - 0.5) / 0.5 * 3.99), x => x ? x + ' lobes' : 'entière'],
    ['leafSerration', 'Dentelure', 'q', v => clamp01((v - 0.35) / 0.65), x => x < 0.05 ? 'lisse' : x < 0.5 ? 'dentée' : 'très dentée'],
    ['leafDensity', 'Densité du feuillage', 'q', v => 0.35 + 0.95 * v, x => x < 0.6 ? 'clair' : x < 1 ? 'moyen' : 'dense'],
    ['leafHue', 'Teinte des feuilles', 'q', v => v, x => x > 0.9 ? 'pourpre' : x < 0.3 ? 'vert jaune' : x < 0.65 ? 'vert' : 'vert bleuté'],
    ['leafTone', 'Clarté des feuilles', 'q', v => 0.36 + 0.28 * v, x => x < 0.45 ? 'sombre' : x < 0.55 ? 'moyenne' : 'claire'],
    // Chromosome 4 — Corolle
    ['petalCount', 'Nombre de pétales', 'q', (v, k) => T(k) ? 4 + Math.floor(v * 4.5) : 3 + Math.floor(Math.pow(v, 1.7) * 18.99), x => x + ' pétales'],
    ['petalLayers', 'Rangs de pétales', 'd', (v, k) => 1 + Math.floor(Math.pow(v, 2.4) * (T(k) ? 2.99 : 3.99)), x => x + (x > 1 ? ' rangs' : ' rang')],
    ['petalLength', 'Longueur des pétales', 'q', v => 0.62 + 0.5 * v, x => pc(x)],
    ['petalWidth', 'Largeur des pétales', 'q', v => 0.14 + 0.96 * v, x => x < 0.35 ? 'étroits' : x < 0.7 ? 'moyens' : 'larges'],
    ['petalTip', 'Pointe des pétales', 'q', v => v, x => x < 0.35 ? 'ronde' : x < 0.7 ? 'ogivale' : 'pointue'],
    ['petalNotch', 'Échancrure', 'q', v => clamp01((v - 0.55) / 0.45), x => x < 0.05 ? 'aucune' : x < 0.5 ? 'légère' : 'profonde'],
    ['petalCurl', 'Enroulement', 'q', v => (v * 2 - 1) * 1.2, x => x < -0.4 ? "vers l'extérieur" : x > 0.4 ? "vers l'intérieur" : 'plat'],
    ['petalCup', 'Ouverture de la corolle', 'q', v => lerp(-28, 74, v), x => x < -5 ? 'réfléchie' : x < 22 ? 'étalée' : x < 48 ? 'en coupe' : 'en cloche'],
    // Chromosome 5 — Pigments
    ['petalHue', 'Couleur des pétales', 'q', v => petalHue(v), x => hueName(x)],
    ['petalSat', 'Saturation', 'q', v => 0.27 * Math.pow(v, 0.85), x => x < 0.05 ? 'blanche' : x < 0.12 ? 'pastel' : x < 0.19 ? 'franche' : 'vive'],
    ['petalLight', 'Clarté des pétales', 'q', v => 0.4 + 0.55 * v, x => x < 0.52 ? 'sombre' : x < 0.72 ? 'moyenne' : 'claire'],
    ['hueShift', 'Seconde couleur', 'q', v => (v - 0.5) * 170, x => (x < 0 ? '−' : '+') + Math.abs(Math.round(x)) + '° de teinte'],
    ['pattern', 'Motif des pétales', 'd', v => Math.min(5, Math.floor(v * 6)), x => PATTERNS[x]],
    ['patternStrength', 'Force du motif', 'q', v => v, x => pc(x)],
    ['patternScale', 'Échelle du motif', 'q', v => v, x => pc(x)],
    ['glow', 'Lueur nocturne', 'r', v => smooth(0.55, 0.92, v), x => x < 0.03 ? 'absente' : pc(x)],
    // Chromosome 6 — Cœur
    ['centerSize', 'Taille du cœur', 'q', v => 0.1 + 0.34 * v, x => pc(x)],
    ['centerHue', 'Couleur du cœur', 'q', v => v, x => x < 0.25 ? 'vert' : x < 0.7 ? 'jaune' : x < 0.85 ? 'orangé' : 'noir'],
    ['centerShape', 'Relief du cœur', 'q', v => v, x => x < 0.35 ? 'plat' : x < 0.7 ? 'bombé' : 'conique'],
    ['stamens', "Nombre d'étamines", 'q', v => v < 0.22 ? 0 : 3 + Math.floor((v - 0.22) / 0.78 * 26), x => x ? x + ' étamines' : 'cachées'],
    ['stamenLength', 'Longueur des étamines', 'q', v => 0.14 + 0.72 * v, x => pc(x)],
    ['petalRuffle', 'Ondulation', 'q', v => v * v, x => x < 0.12 ? 'lisse' : x < 0.45 ? 'ondulée' : 'froissée'],
    ['flowerSize', 'Taille des fleurs', 'q', (v, k) => T(k) ? 0.015 + 0.027 * v : 0.013 + 0.064 * Math.pow(v, 1.4), x => cm(x * 2)],
    ['headTilt', 'Inclinaison des fleurs', 'q', v => v, x => x < 0.3 ? 'dressées' : x < 0.65 ? 'penchées' : 'pendantes'],
    // Chromosome 7 — Cycle
    ['inflorescence', 'Inflorescence', 'd', v => Math.min(4, Math.floor(v * 5)), x => INFLOS[x]],
    ['headCount', 'Abondance des fleurs', 'q', (v, k) => T(k) ? 0.15 + 0.85 * v : 1 + Math.floor(Math.pow(v, 1.5) * 26), (x, v, k) => T(k) ? pc(x) : x + (x > 1 ? ' fleurs' : ' fleur')],
    ['bloomDate', 'Date de floraison', 'q', (v, k) => T(k) ? 0.03 + 0.24 * v : 0.05 + 0.5 * v, x => dateName(x)],
    ['bloomLength', 'Durée de floraison', 'q', (v, k) => T(k) ? 0.07 + 0.1 * v : 0.11 + 0.24 * v, x => Math.round(x * 96) + ' j'],
    ['nyctinasty', 'Fermeture nocturne', 'q', v => smooth(0.45, 0.72, v), x => x < 0.1 ? 'reste ouverte' : x < 0.7 ? 'se referme un peu' : 'se ferme la nuit'],
    ['seedCount', 'Nombre de graines', 'q', (v, k) => T(k) ? 1 + Math.floor(v * 5.5) : 2 + Math.floor(v * 20), x => x + ' par fleur'],
    ['dispersal', 'Dispersion', 'q', (v, k) => T(k) ? 3 * Math.pow(12, v) : 0.5 * Math.pow(52, v), (x, v) => (v > 0.6 ? 'aigrettes, ' : 'chute, ') + (x < 10 ? x.toFixed(1).replace('.', ',') : Math.round(x)) + ' m'],
    ['selfing', 'Autofécondation', 'q', v => v, x => pc(x)],
    // Chromosome 8 — Adaptation
    ['shadeTol', "Tolérance à l'ombre", 'q', v => v, x => pc(x)],
    ['waterOpt', "Besoin en eau", 'q', v => 0.14 + 0.72 * v, x => x < 0.3 ? 'sol sec' : x < 0.55 ? 'sol frais' : 'sol humide'],
    ['hardiness', 'Rusticité', 'q', v => v, x => pc(x)],
    ['evergreen', 'Feuillage persistant', 'q', v => smooth(0.7, 0.84, v), x => x < 0.5 ? 'caduc' : 'persistant'],
    ['autumnHue', "Teinte d'automne", 'q', v => lerp(102, 18, v), x => x > 85 ? 'or' : x > 60 ? 'ambre' : x > 38 ? 'rouille' : 'pourpre'],
    ['variegation', 'Panachure', 'q', v => clamp01((v - 0.62) / 0.38), x => x < 0.05 ? 'aucune' : pc(x)],
    ['nectar', 'Nectar', 'q', v => v, x => pc(x)],
    ['fruitHue', 'Couleur des fruits', 'q', v => fruitHue(v), x => hueName(x)],
  ];
  const LOCI = GG.LOCI = L.map((a, i) => ({ i, key: a[0], label: a[1], mode: a[2], dec: a[3], txt: a[4], chr: i >> 3 }));
  const IX = GG.LOCUS = {}; LOCI.forEach(l => IX[l.key] = l.i);
  // une fleur n'a ni bois ni écorce : ces deux gènes y décrivent la tige
  const TIGE = { thickness: 'Épaisseur de la tige', barkHue: 'Teinte de la tige' };
  GG.geneLabel = (i, kind) => kind === 'F' && TIGE[LOCI[i].key] || LOCI[i].label;
  GG.CHROMOSOMES = ['Stature', 'Ramure', 'Feuillage', 'Corolle', 'Pigments', 'Cœur', 'Cycle', 'Adaptation'];

  function hueName(h) {
    return h < 14 ? 'rose' : h < 40 ? 'rouge' : h < 74 ? 'orange' : h < 112 ? 'jaune' : h < 175 ? 'vert' : h < 235 ? 'bleu ciel' : h < 283 ? 'bleu' : h < 318 ? 'violet' : h < 348 ? 'magenta' : 'rose';
  }
  function dateName(x) {
    const i = Math.floor(x * 4) & 3, f = (x * 4) % 1, d = ['du printemps', "de l'été", "de l'automne", "de l'hiver"][i];
    return f < 0.34 ? 'début ' + d : f < 0.67 ? ['plein printemps', 'plein été', "milieu de l'automne", "cœur de l'hiver"][i] : 'fin ' + d;
  }
  // nom de couleur en clair pour une couleur OKLCH
  GG.colorName = function (l, c, h) {
    if (c < 0.035) return l > 0.8 ? 'blanc' : l > 0.5 ? 'gris perle' : 'sombre';
    if (c < 0.075 && l > 0.82) return h > 60 && h < 130 ? 'crème' : 'blanc rosé';
    const n = hueName(h);
    if (n === 'rouge' && l > 0.72) return 'saumon';
    if (n === 'rouge' && l < 0.5) return 'pourpre';
    if ((n === 'rose' || n === 'magenta') && l < 0.52) return 'grenat';
    if (n === 'violet' && l > 0.75) return 'lilas';
    if (n === 'bleu' && l > 0.75) return 'bleu pâle';
    return n;
  };

  /* ---------- le génome ---------- */
  let nextId = 1;
  class Genome {
    constructor(dna, kind) {
      this.id = nextId++; this.dna = dna; this.kind = kind;     // kind : 'F' fleur, 'T' arbre
      this.ph = null;                                            // phénotype mis en cache
      this.origin = null;                                        // mutation somatique : {parent: Genome, loci: [indices]}
      this.steps = 0;                                            // mutations somatiques cumulées depuis la graine
      this.row = -1; this.rowRefs = 0;                           // ligne dans la texture GPU (gfx-core.js)
    }
    value(i, allele) { return this.dna[i * 4 + allele * 2] / 255; }
    dominance(i, allele) { return this.dna[i * 4 + allele * 2 + 1]; }
  }
  GG.Genome = Genome;
  GG.reserveGenomeIds = n => { nextId = Math.max(nextId, n); };

  /* valeur exprimée d'un gène, 0..1 */
  GG.expressed = function (g, i) {
    const d = g.dna, o = i * 4, v0 = d[o] / 255, v1 = d[o + 2] / 255, d0 = d[o + 1], d1 = d[o + 3], m = LOCI[i].mode;
    if (m === 'd') return d1 > d0 ? v1 : v0;
    if (m === 'r') return Math.min(v0, v1);
    const w0 = (0.12 + d0 / 15) ** 2, w1 = (0.12 + d1 / 15) ** 2;
    return (v0 * w0 + v1 * w1) / (w0 + w1);
  };

  /* le phénotype : toutes les grandeurs utiles à la simulation et au rendu */
  GG.express = function (g) {
    if (g.ph) return g.ph;
    const k = g.kind, ph = { kind: k }, e = ph.e = new Float32Array(N);
    for (let i = 0; i < N; i++) { e[i] = GG.expressed(g, i); ph[LOCI[i].key] = LOCI[i].dec(e[i], k); }
    // --- pétales
    const h = ph.petalHue, yel = Math.exp(-Math.pow((h - 98) / 34, 2));
    ph.petalC = ph.petalSat; ph.petalL = clamp01(lerp(ph.petalLight, 0.87, yel * 0.65));
    ph.colA = GG.oklch(ph.petalL, ph.petalC, h);
    const l2 = ph.petalL > 0.52 ? ph.petalL - 0.29 : ph.petalL + 0.29, h2 = (h + ph.hueShift + 360) % 360;
    ph.colB = GG.oklch(l2, Math.max(0.09, ph.petalC * 0.95), h2); ph.hueB = h2; ph.lightB = l2;
    // --- cœur : vert -> jaune -> orangé -> presque noir
    const c = ph.centerHue;
    ph.colC = c < 0.85 ? GG.oklch(lerp(0.6, 0.82, smooth(0, 0.45, c)) - 0.16 * smooth(0.65, 0.85, c), 0.16, lerp(128, 55, smooth(0.1, 0.85, c))) : GG.oklch(0.24, 0.05, 40);
    // --- feuilles
    const lh = ph.leafHue, lt = ph.leafTone;
    if (lh > 0.9) ph.colLeaf = GG.oklch(lt * 0.78, 0.09, 12); else ph.colLeaf = GG.oklch(lt, 0.105 + 0.03 * (1 - lh), lerp(116, 152, lh / 0.9));
    ph.colAutumn = GG.oklch(lerp(0.74, 0.5, e[IX.autumnHue]), 0.165, ph.autumnHue);
    // --- écorce (arbres), tige (fleurs)
    const bt = ph.barkTone, bc = 0.055 * (1 - smooth(0.55, 0.85, bt) * 0.75);
    ph.colBark = GG.oklch(bt, bc, ph.barkHue); ph.colBark2 = GG.oklch(bt > 0.62 ? 0.27 : bt * 0.62, bc * 0.8, ph.barkHue - 8);
    ph.colStem = GG.oklch(lerp(0.42, 0.62, lt), 0.1, lerp(128, 95, e[IX.barkHue]));
    ph.colFruit = GG.oklch(lerp(0.5, 0.7, smooth(0.5, 0.9, e[IX.fruitHue])), 0.18, ph.fruitHue);
    ph.fruitSize = k === 'T' ? 0.016 + 0.034 * e[IX.seedCount] * (0.5 + e[IX.flowerSize]) : 0.006 + 0.01 * e[IX.flowerSize];
    ph.pappus = e[IX.dispersal] > 0.6;
    ph.germline = 0.4 + 2.6 * e[IX.mutability];                 // mutations attendues par gamète
    // --- couleur d'identité pour la vision ADN : proche entre cousins, décalée par les mutations somatiques
    let proj = 0; for (let i = 0; i < N; i++) proj += (e[i] - 0.5) * (GG.hash01(i, 77) - 0.5);
    ph.idHue = (((proj * 480 + (k === 'T' ? 150 : 20)) % 360) + 360) % 360;
    if (g.origin) { const o = GG.express(g.origin.parent); ph.idHue = (o.idHue + 42 + 70 * GG.hash01(g.origin.loci[0] || 0, g.steps)) % 360; }
    ph.colId = GG.oklch(0.74, 0.17, ph.idHue);
    return g.ph = ph;
  };

  /* écrit le phénotype dans une ligne de texture : 16 texels RGBA (voir CONTRACT) */
  GG.packPhenotype = function (g, a, o) {
    const p = GG.express(g);
    const rows = [
      p.colA[0], p.colA[1], p.colA[2], p.petalCount,
      p.colB[0], p.colB[1], p.colB[2], p.pattern,
      p.colC[0], p.colC[1], p.colC[2], p.centerSize,
      p.petalLength, p.petalWidth, p.petalTip, p.petalNotch,
      p.petalCurl, p.petalCup * Math.PI / 180, p.petalRuffle, p.patternStrength,
      p.patternScale, p.glow, p.centerShape, p.stamens,
      p.stamenLength, p.petalLayers, p.flowerSize, p.headTilt,
      p.colLeaf[0], p.colLeaf[1], p.colLeaf[2], p.leafSize,
      p.colAutumn[0], p.colAutumn[1], p.colAutumn[2], p.leafWidth,
      p.leafTip, p.leafLobes, p.leafSerration, p.variegation,
      p.colBark[0], p.colBark[1], p.colBark[2], p.barkPattern,
      p.colBark2[0], p.colBark2[1], p.colBark2[2], p.sinuosity,
      p.colStem[0], p.colStem[1], p.colStem[2], p.nyctinasty,
      p.colFruit[0], p.colFruit[1], p.colFruit[2], p.fruitSize,
      p.colId[0], p.colId[1], p.colId[2], g.steps,
      p.bloomDate, p.bloomLength, p.evergreen, p.pappus ? 1 : 0,
    ];
    for (let i = 0; i < 64; i++) a[o + i] = rows[i];
  };

  /* ---------- mutations ---------- */
  // une mutation ponctuelle : une seule base change parmi les 6 d'un allèle
  function pointMutation(dna, locus, allele, rng) {
    const o = locus * 4 + allele * 2;
    if (rng.chance(0.12)) { const s = rng.chance(0.5) ? 0 : 2; dna[o + 1] ^= (1 + rng.int(3)) << s; return; }
    const r = rng.next(), base = r < 0.2 ? 3 : r < 0.52 ? 2 : r < 0.8 ? 1 : 0; // base de poids fort -> grand effet, plus rare
    dna[o] ^= (1 + rng.int(3)) << (base * 2);
  }

  // copie d'un tronçon d'arbre vers le suivant : le plus souvent à l'identique, parfois avec des mutations
  GG.somaticCopy = function (g, rng, boost) {
    const p = Math.min(0.95, GG.express(g).mutability * (boost || 1));
    if (!rng.chance(p)) return g;
    const dna = new Uint8Array(g.dna), loci = [], n = 1 + rng.poisson(0.9 * Math.sqrt(boost || 1));
    for (let i = 0; i < n; i++) { const l = rng.int(N); pointMutation(dna, l, rng.int(2), rng); if (!loci.includes(l)) loci.push(l); }
    const m = new Genome(dna, g.kind); m.origin = { parent: g, loci }; m.steps = g.steps + 1;
    return m;
  };

  /* ---------- reproduction sexuée ---------- */
  // méiose : pour chaque chromosome on part d'un brin au hasard, avec 0 à 3 enjambements
  GG.gamete = function (g, rng, boost) {
    const out = new Uint8Array(N * 2), d = g.dna;
    for (let c = 0; c < CHR; c++) {
      let strand = rng.int(2);
      for (let j = 0; j < 8; j++) {
        if (j && rng.chance(0.14)) strand ^= 1;
        const l = c * 8 + j; out[l * 2] = d[l * 4 + strand * 2]; out[l * 2 + 1] = d[l * 4 + strand * 2 + 1];
      }
    }
    const n = rng.poisson(GG.express(g).germline * (boost || 1));
    for (let i = 0; i < n; i++) {
      const l = rng.int(N), r = rng.next(), base = r < 0.2 ? 3 : r < 0.52 ? 2 : r < 0.8 ? 1 : 0;
      if (rng.chance(0.12)) out[l * 2 + 1] ^= (1 + rng.int(3)) << (rng.int(2) * 2); else out[l * 2] ^= (1 + rng.int(3)) << (base * 2);
    }
    return out;
  };
  GG.cross = function (mother, father, rng, boost) {
    const a = GG.gamete(mother, rng, boost), b = GG.gamete(father, rng, boost), dna = new Uint8Array(N * 4);
    for (let i = 0; i < N; i++) { dna[i * 4] = a[i * 2]; dna[i * 4 + 1] = a[i * 2 + 1]; dna[i * 4 + 2] = b[i * 2]; dna[i * 4 + 3] = b[i * 2 + 1]; }
    return new Genome(dna, mother.kind);
  };

  /* ---------- parenté ---------- */
  GG.distance = function (a, b) {        // écart moyen entre phénotypes, 0 (jumeaux) .. ~0.35 (étrangers)
    const x = GG.express(a).e, y = GG.express(b).e; let s = 0;
    for (let i = 0; i < N; i++) s += Math.abs(x[i] - y[i]);
    return s / N;
  };
  GG.compat = (a, b) => a.kind !== b.kind ? 0 : 1 - smooth(0.125, 0.2, GG.distance(a, b));   // chance qu'un croisement prenne
  GG.changedLoci = function (a, b) {     // gènes dont au moins un allèle diffère
    const r = []; for (let i = 0; i < N; i++) { const o = i * 4; if (a.dna[o] !== b.dna[o] || a.dna[o + 1] !== b.dna[o + 1] || a.dna[o + 2] !== b.dna[o + 2] || a.dna[o + 3] !== b.dna[o + 3]) r.push(i); }
    return r;
  };
  GG.heterozygosity = function (g) { let n = 0; for (let i = 0; i < N; i++) if (Math.abs(g.dna[i * 4] - g.dna[i * 4 + 2]) > 6) n++; return n / N; };

  /* ---------- écriture en clair ---------- */
  const B = 'ACGT';
  GG.alleleBases = function (g, i, al) {
    const v = g.dna[i * 4 + al * 2], d = g.dna[i * 4 + al * 2 + 1];
    return B[v >> 6 & 3] + B[v >> 4 & 3] + B[v >> 2 & 3] + B[v & 3] + B[d >> 2 & 3] + B[d & 3];
  };
  // gènes portés par tous mais sans effet sur la forme d'un des deux groupes : la fiche le dit, plutôt que de décrire l'écorce d'une fleur
  const MUET = { F: ['barkTone', 'barkPattern', 'apical', 'internode', 'tropism'], T: ['inflorescence', 'nyctinasty', 'hardiness'] };
  GG.geneText = (i, v, kind) => { const l = LOCI[i]; return MUET[kind].includes(l.key) ? 'muet chez les ' + (kind === 'T' ? 'arbres' : 'fleurs') : l.txt(l.dec(v, kind), v, kind); };
  GG.genomeToString = function (g) { let s = ''; for (let i = 0; i < 256; i++) s += String.fromCharCode(g.dna[i]); return btoa(s); };
  GG.genomeFromString = function (str, kind) { const s = atob(str), d = new Uint8Array(256); for (let i = 0; i < 256; i++) d[i] = s.charCodeAt(i); return new Genome(d, kind); };

  /* ---------- noms ---------- */
  const PRE = ['Lum', 'Cal', 'Ver', 'Flor', 'Sylv', 'Aqu', 'Anem', 'Ros', 'Camp', 'Delph', 'Lyc', 'Mel', 'Euphr', 'Hel', 'Cor', 'Tris', 'Galan', 'Or', 'Ser', 'Vir', 'Azur', 'Nymph', 'Astr', 'Myos'];
  const SUF_F = ['ella', 'aria', 'anthus', 'opsis', 'ium', 'inia', 'ula', 'andra', 'issa', 'ea', 'etia', 'alis'];
  const SUF_T = ['odendron', 'ylus', 'ornus', 'axus', 'inus', 'ambra', 'ulmus', 'arbor', 'obetula', 'aesculus'];
  const LATIN = { blanc: 'alba', crème: 'alba', 'blanc rosé': 'rosea', 'gris perle': 'alba', sombre: 'nigra', rose: 'rosea', saumon: 'rosea', rouge: 'rubra', pourpre: 'purpurea', grenat: 'rubra', orange: 'aurantiaca', jaune: 'lutea', vert: 'viridis', 'bleu ciel': 'caerulea', 'bleu pâle': 'caerulea', bleu: 'caerulea', violet: 'violacea', lilas: 'violacea', magenta: 'purpurea' };
  GG.petalColorName = ph => GG.colorName(ph.petalL, ph.petalC, ph.petalHue);
  // clé de genre : port de l'inflorescence et ordre de grandeur du nombre de pétales ; seuils larges, pour qu'une lignée ne change pas de nom à chaque génération
  GG.genusKey = function (ph) {
    const pcnt = ph.petalCount, b = pcnt <= 4 ? 0 : pcnt <= 7 ? 1 : pcnt <= 15 ? 2 : 3;
    return ph.kind === 'T' ? 'T' + (ph.leafLobes ? 1 : 0) + ph.barkPattern + (ph.leafWidth < 0.4 ? 0 : 1) + (ph.tropism < -0.3 ? 0 : 1) + (ph.apical > 0.6 ? 1 : 0)
      : 'F' + ph.inflorescence + b;
  };
  GG.speciesName = function (g) {
    const ph = GG.express(g); if (ph.name) return ph.name;
    const key = GG.genusKey(ph); let h = 7; for (let i = 0; i < key.length; i++) h = GG.hashInt(h * 31 + key.charCodeAt(i));
    const suf = ph.kind === 'T' ? SUF_T : SUF_F, genus = PRE[h % PRE.length] + suf[(h >>> 8) % suf.length];
    const c = [];                                                 // le trait le plus saillant donne l'épithète
    const add = (n, s) => c.push([s, n]);
    add('noctiluca', ph.glow > 0.1 ? 3 : 0); add('variegata', ph.variegation * 1.6);
    if (ph.kind === 'T') { add('pendula', -ph.tropism * 1.4); add('fastigiata', ph.tropism * 1.15); add('atropurpurea', ph.leafHue > 0.9 ? 1.9 : 0); add('tortuosa', ph.sinuosity * 1.15); add('sempervirens', ph.evergreen * 1.2); add('gigantea', (ph.size - 10) / 3.4); }
    else { add('plena', (ph.petalLayers - 1) * 0.55); add('gigantea', (ph.size - 0.8) * 3); add('nana', (0.2 - ph.size) * 8); add('nutans', ph.headTilt * 1.05); add('undulata', ph.petalRuffle * 1.25); add('stellata', ph.petalTip > 0.6 && ph.petalWidth < 0.4 ? 1 : 0); add('multiflora', ph.headCount / 21); }
    if (ph.patternStrength > 0.45) add([null, null, 'ocellata', 'marginata', 'venosa', 'maculata'][ph.pattern] || 'picta', ph.pattern > 1 ? ph.patternStrength * 1.1 : 0);
    c.sort((a, b2) => b2[0] - a[0]);
    const ep = c[0][0] > 0.98 ? c[0][1] : LATIN[GG.petalColorName(ph)] || 'vulgaris';
    return ph.name = genus + ' ' + ep;
  };
  GG.describe = function (g) {
    const p = GG.express(g), col = GG.petalColorName(p);
    if (p.kind === 'T') return 'Arbre ' + LOCI[IX.tropism].txt(p.tropism) + ', écorce ' + BARKS[p.barkPattern] + ', fleurs ' + ({ blanc: 'blanches', bleu: 'bleues', violet: 'violettes', vert: 'vertes', 'blanc rosé': 'blanc rosé', orange: 'orange', crème: 'crème', lilas: 'lilas', saumon: 'saumon', magenta: 'magenta', grenat: 'grenat' }[col] || col + (/[se]$/.test(col) && !/ /.test(col) ? 's' : ''));
    const cb = GG.colorName(p.lightB, Math.max(0.09, p.petalC), p.hueB), pat = p.pattern && p.patternStrength > 0.25 ? ', ' + PATTERNS[p.pattern] + (p.pattern > 3 ? ' de couleur ' : ' ') + cb : '';
    return 'Fleur ' + ({ blanc: 'blanche', bleu: 'bleue', violet: 'violette', vert: 'verte' }[col] || col) + ' à ' + p.petalCount + ' pétales' + (p.petalLayers > 1 ? ' sur ' + p.petalLayers + ' rangs' : '') + pat + ', ' + (p.inflorescence ? 'en ' + INFLOS[p.inflorescence] : 'solitaire');
  };

  /* ---------- espèces fondatrices ----------
     Valeurs cibles 0..1 pour les gènes caractéristiques ; le reste vient d'un tirage propre à l'espèce. */
  const F = GG.FOUNDERS = [
    { id: 'coquelicot', kind: 'F', g: { size: .52, growth: .75, longevity: .12, sinuosity: .5, branchCount: .45, leafSize: .5, leafWidth: .35, leafLobes: .85, leafSerration: .7, petalCount: .18, petalLayers: .15, petalLength: .6, petalWidth: .97, petalTip: .1, petalCurl: .55, petalCup: .52, petalHue: .655, petalSat: .92, petalLight: .3, pattern: .4, patternStrength: .8, hueShift: .5, glow: .1, centerSize: .35, centerHue: .92, centerShape: .5, stamens: .85, stamenLength: .3, petalRuffle: .7, flowerSize: .72, headTilt: .15, inflorescence: .08, bloomDate: .4, dispersal: .42, waterOpt: .3, shadeTol: .2, hardiness: .6 } },
    { id: 'marguerite', kind: 'F', g: { size: .5, growth: .55, longevity: .55, sinuosity: .2, branchCount: .5, leafSize: .35, leafWidth: .22, leafLobes: .3, leafSerration: .75, petalCount: .93, petalLayers: .4, petalLength: .8, petalWidth: .2, petalTip: .25, petalCurl: .42, petalCup: .3, petalHue: .9, petalSat: .03, petalLight: .97, pattern: .05, centerSize: .8, centerHue: .5, centerShape: .5, stamens: .1, petalRuffle: .1, flowerSize: .6, headTilt: .15, inflorescence: .1, bloomDate: .5, bloomLength: .7, dispersal: .35, waterOpt: .5, shadeTol: .3, hardiness: .75, nyctinasty: .3, seedCount: .8 } },
    { id: 'bleuet', kind: 'F', g: { size: .56, growth: .65, longevity: .25, branchCount: .6, leafSize: .4, leafWidth: .08, leafTip: .9, leafLobes: .2, petalCount: .68, petalLayers: .72, petalLength: .55, petalWidth: .42, petalTip: .55, petalNotch: .9, petalCurl: .4, petalCup: .5, petalHue: .21, petalSat: .82, petalLight: .42, hueShift: .72, pattern: .22, patternStrength: .5, centerSize: .45, centerHue: .3, stamens: .5, stamenLength: .45, petalRuffle: .3, flowerSize: .5, inflorescence: .06, bloomDate: .55, dispersal: .55, waterOpt: .3, shadeTol: .15, hardiness: .6 } },
    { id: 'campanule', kind: 'F', g: { size: .64, growth: .45, longevity: .6, thickness: .4, sinuosity: .3, branchCount: .3, leafSize: .4, leafWidth: .42, leafTip: .8, petalCount: .28, petalLayers: .1, petalLength: .85, petalWidth: .6, petalTip: .75, petalCurl: .1, petalCup: .95, petalHue: .33, petalSat: .6, petalLight: .55, hueShift: .4, pattern: .7, patternStrength: .55, centerSize: .15, centerHue: .4, stamens: .3, stamenLength: .7, flowerSize: .42, headTilt: .85, inflorescence: .3, headCount: .62, bloomDate: .48, bloomLength: .6, dispersal: .25, waterOpt: .6, shadeTol: .75, hardiness: .7 } },
    { id: 'ombelle', kind: 'F', g: { size: .82, growth: .5, longevity: .3, thickness: .6, branchCount: .35, leafSize: .75, leafWidth: .7, leafLobes: .95, leafSerration: .8, petalCount: .3, petalLayers: .1, petalLength: .4, petalWidth: .8, petalNotch: .75, petalCup: .3, petalHue: .55, petalSat: .08, petalLight: .95, pattern: .1, centerSize: .5, centerHue: .2, stamens: .5, stamenLength: .8, flowerSize: .25, headTilt: .05, inflorescence: .5, headCount: .97, bloomDate: .6, bloomLength: .5, dispersal: .4, waterOpt: .65, shadeTol: .4, hardiness: .7, seedCount: .3 } },
    { id: 'jonquille', kind: 'F', g: { size: .4, growth: .8, longevity: .8, sinuosity: .1, branchCount: .1, leafSize: .9, leafWidth: .06, leafTip: .7, leafLobes: .1, leafDensity: .3, petalCount: .36, petalLayers: .5, petalLength: .7, petalWidth: .52, petalTip: .7, petalCurl: .5, petalCup: .42, petalHue: .93, petalSat: .75, petalLight: .85, hueShift: .3, pattern: .4, patternStrength: .6, centerSize: .6, centerHue: .72, centerShape: .8, stamens: .3, stamenLength: .3, flowerSize: .55, headTilt: .4, inflorescence: .08, bloomDate: .04, bloomLength: .35, dispersal: .15, waterOpt: .55, shadeTol: .55, hardiness: .95 } },
    { id: 'phlox', kind: 'F', g: { size: .3, growth: .6, longevity: .5, branchCount: .85, leafSize: .28, leafWidth: .4, petalCount: .3, petalLayers: .1, petalLength: .6, petalWidth: .72, petalTip: .15, petalNotch: .7, petalCup: .22, petalHue: .5, petalSat: .55, petalLight: .78, hueShift: .6, pattern: .42, patternStrength: .75, centerSize: .2, centerHue: .5, stamens: .25, flowerSize: .3, headTilt: .1, inflorescence: .7, headCount: .6, bloomDate: .25, bloomLength: .65, dispersal: .3, waterOpt: .45, shadeTol: .5, hardiness: .6 } },
    { id: 'salicaire', kind: 'F', g: { size: .8, growth: .5, longevity: .6, thickness: .5, branchCount: .4, leafSize: .45, leafWidth: .18, leafTip: .9, petalCount: .37, petalLayers: .1, petalLength: .6, petalWidth: .4, petalTip: .3, petalCup: .25, petalHue: .47, petalSat: .72, petalLight: .55, pattern: .72, patternStrength: .4, centerSize: .15, centerHue: .5, stamens: .5, stamenLength: .8, petalRuffle: .5, flowerSize: .3, headTilt: .1, inflorescence: .92, headCount: .95, bloomDate: .8, bloomLength: .6, dispersal: .4, waterOpt: .95, shadeTol: .3, hardiness: .7 } },
    { id: 'aigrette', kind: 'F', g: { size: .22, growth: .85, longevity: .6, sinuosity: .3, branchCount: .55, leafSize: .6, leafWidth: .25, leafLobes: .95, leafSerration: .95, leafDensity: .7, petalCount: .98, petalLayers: .93, petalLength: .7, petalWidth: .14, petalTip: .2, petalCup: .4, petalHue: .92, petalSat: .9, petalLight: .8, pattern: .2, patternStrength: .4, hueShift: .35, centerSize: .25, centerHue: .6, stamens: .1, flowerSize: .38, headTilt: .05, inflorescence: .05, bloomDate: .12, bloomLength: .9, dispersal: .88, seedCount: .9, waterOpt: .45, shadeTol: .3, hardiness: .85, nyctinasty: .9, selfing: .8 } },
    // --- arbres
    { id: 'cerisier', kind: 'T', g: { size: .42, growth: .7, longevity: .35, thickness: .5, sinuosity: .55, branchAngle: .42, branchCount: .45, apical: .3, internode: .5, phyllotaxis: .55, tropism: .62, barkHue: .15, barkTone: .4, barkPattern: .6, leafSize: .45, leafWidth: .5, leafTip: .8, leafLobes: .2, leafSerration: .7, leafDensity: .55, leafHue: .4, leafTone: .5, petalCount: .28, petalLayers: .55, petalWidth: .75, petalNotch: .8, petalCup: .35, petalHue: .52, petalSat: .3, petalLight: .88, pattern: .4, patternStrength: .5, centerHue: .6, stamens: .55, flowerSize: .75, headCount: .95, bloomDate: .3, bloomLength: .6, autumnHue: .7, fruitHue: .52, evergreen: .1, waterOpt: .5, shadeTol: .35, dispersal: .4 } },
    { id: 'chene', kind: 'T', g: { size: .68, growth: .3, longevity: .85, thickness: .85, sinuosity: .75, branchAngle: .62, branchCount: .55, apical: .22, internode: .35, phyllotaxis: .4, tropism: .45, barkHue: .6, barkTone: .28, barkPattern: .35, leafSize: .55, leafWidth: .5, leafTip: .15, leafLobes: .85, leafSerration: .1, leafDensity: .8, leafHue: .35, leafTone: .35, petalCount: .2, petalLayers: .1, petalHue: .97, petalSat: .35, petalLight: .8, flowerSize: .2, headCount: .3, bloomDate: .35, autumnHue: .55, fruitHue: .75, evergreen: .15, waterOpt: .45, shadeTol: .5, dispersal: .2, mutability: .5 } },
    { id: 'bouleau', kind: 'T', g: { size: .62, growth: .85, longevity: .25, thickness: .3, sinuosity: .35, branchAngle: .38, branchCount: .3, apical: .78, internode: .5, phyllotaxis: .55, tropism: .4, barkHue: .7, barkTone: .97, barkPattern: .6, leafSize: .25, leafWidth: .6, leafTip: .85, leafLobes: .2, leafSerration: .8, leafDensity: .5, leafHue: .2, leafTone: .75, petalCount: .3, petalHue: .95, petalSat: .4, petalLight: .85, flowerSize: .15, headCount: .35, bloomDate: .15, autumnHue: .08, fruitHue: .85, evergreen: .1, waterOpt: .55, shadeTol: .15, dispersal: .8 } },
    { id: 'saule', kind: 'T', g: { size: .5, growth: .8, longevity: .4, thickness: .65, sinuosity: .5, branchAngle: .55, branchCount: .5, apical: .25, internode: .75, phyllotaxis: .6, tropism: .06, barkHue: .8, barkTone: .4, barkPattern: .3, leafSize: .7, leafWidth: .08, leafTip: .9, leafLobes: .1, leafSerration: .3, leafDensity: .75, leafHue: .15, leafTone: .7, petalCount: .3, petalHue: .98, petalSat: .5, petalLight: .9, flowerSize: .1, headCount: .5, bloomDate: .1, autumnHue: .12, fruitHue: .9, evergreen: .1, waterOpt: .98, shadeTol: .3, dispersal: .6 } },
    { id: 'magnolia', kind: 'T', g: { size: .3, growth: .4, longevity: .5, thickness: .6, sinuosity: .6, branchAngle: .5, branchCount: .35, apical: .4, internode: .4, tropism: .7, barkHue: .85, barkTone: .55, barkPattern: .05, leafSize: .85, leafWidth: .55, leafTip: .5, leafLobes: .1, leafSerration: .05, leafDensity: .6, leafHue: .6, leafTone: .4, petalCount: .75, petalLayers: .7, petalLength: .85, petalWidth: .55, petalTip: .5, petalCup: .85, petalHue: .43, petalSat: .55, petalLight: .75, hueShift: .55, pattern: .22, patternStrength: .85, centerHue: .3, stamens: .5, flowerSize: 1, headCount: .6, bloomDate: .06, bloomLength: .8, autumnHue: .3, fruitHue: .45, evergreen: .3, waterOpt: .6, shadeTol: .6, dispersal: .3 } },
    { id: 'erable', kind: 'T', g: { size: .45, growth: .55, longevity: .45, thickness: .5, sinuosity: .45, branchAngle: .55, branchCount: .75, apical: .35, internode: .55, tropism: .5, barkHue: .4, barkTone: .35, barkPattern: .85, leafSize: .6, leafWidth: .95, leafTip: .8, leafLobes: .7, leafSerration: .75, leafDensity: .65, leafHue: .5, leafTone: .5, petalCount: .3, petalHue: .68, petalSat: .6, petalLight: .4, flowerSize: .25, headCount: .5, bloomDate: .2, autumnHue: .95, fruitHue: .6, evergreen: .1, waterOpt: .55, shadeTol: .65, dispersal: .7 } },
    { id: 'cypres', kind: 'T', g: { size: .72, growth: .5, longevity: .7, thickness: .55, sinuosity: .15, branchAngle: .72, branchCount: .95, apical: .96, internode: .12, phyllotaxis: .55, tropism: .35, barkHue: .2, barkTone: .25, barkPattern: .35, leafSize: .35, leafWidth: .05, leafTip: 1, leafLobes: .05, leafSerration: 0, leafDensity: 1, leafHue: .8, leafTone: .12, petalCount: .2, petalHue: .8, petalSat: .6, petalLight: .5, flowerSize: .05, headCount: .15, bloomDate: .2, autumnHue: .4, fruitHue: .58, evergreen: .97, waterOpt: .35, shadeTol: .8, dispersal: .35 } },
  ];
  // un individu fondateur : la moyenne de l'espèce + de la variation entre ses deux allèles
  GG.founder = function (id, rng, spread) {
    const sp = F.find(f => f.id === id), sd = spread === undefined ? 0.05 : spread;
    const own = new GG.RNG(GG.hashInt(id.length * 977 + id.charCodeAt(0) * 131 + id.charCodeAt(2)));
    const dna = new Uint8Array(N * 4);
    for (let i = 0; i < N; i++) {
      const d0 = own.range(0.3, 0.7), key = LOCI[i].key, t = key in sp.g ? sp.g[key] : key === 'glow' ? 0.12 : key === 'variegation' ? 0.2 : key === 'evergreen' ? 0.2 : d0;
      for (let a = 0; a < 2; a++) {
        let v = t + rng.gauss() * sd * (LOCI[i].mode === 'd' ? 0.35 : 1);
        if (rng.chance(0.035) && LOCI[i].mode !== 'd') v = rng.next();                    // allèle rare, souvent caché
        if (key === 'glow' && rng.chance(0.09)) v = rng.range(0.8, 1);                     // l'allèle récessif de la lueur circule en silence
        let dom = Math.round(clamp01(0.5 + rng.gauss() * 0.25) * 15);
        if (Math.abs(v - t) > 0.2) dom = rng.int(5);                                       // un allèle rare est plutôt récessif
        dna[i * 4 + a * 2] = Math.round(clamp01(v) * 255); dna[i * 4 + a * 2 + 1] = dom;
      }
    }
    return new Genome(dna, sp.kind);
  };
  GG.founderIds = kind => F.filter(f => f.kind === kind).map(f => f.id);
})(globalThis.GG);
