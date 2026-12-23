/* Genetic Garden — portrait 2D d'une fleur, d'une feuille ou d'un arbre d'après son ADN (fiches, sachets, herbier). */
'use strict';
(function (GG) {
  const { clamp01, lerp, linToCss } = GG;
  const mix = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
  // demi-largeur d'un pétale (0..1 le long du pétale) — même profil que le shader des fleurs (ggPetalWidth)
  GG.petalProfile = (t, tip) => Math.pow(Math.sin(Math.PI * Math.pow(clamp01(t), lerp(0.62, 0.86, tip))), lerp(0.36, 1.15, tip)) * lerp(1, 0.94, tip);

  function petalPath(c, L, W, p) {
    const n = 14, tip = p.petalTip, notch = p.petalNotch * 0.3, pt = []; c.beginPath(); c.moveTo(0, 0);
    for (let i = 1; i <= n; i++) { const t = i / n; pt.push([L * t, W * Math.max(GG.petalProfile(t, tip), i === n ? 0 : 0.12)]); }
    for (const [x, y] of pt) c.lineTo(x, -y * (1 + p.petalRuffle * 0.16 * Math.sin(x / L * 21)));
    if (notch > 0.01) { const k = pt.length - 1; pt[k][0] = L * 0.985; pt[k][1] = Math.max(pt[k][1], W * 0.42 * (1 - tip * 0.5)); c.lineTo(pt[k][0], -pt[k][1]); c.lineTo(L * (1 - notch), 0); }
    for (let i = pt.length - 1; i >= 0; i--) c.lineTo(pt[i][0], pt[i][1] * (1 + p.petalRuffle * 0.16 * Math.sin(pt[i][0] / L * 19 + 1)));
    c.closePath();
  }
  /* Fleur vue de dessus, centrée en (x, y), rayon r en pixels. opts = {rot, glow} */
  GG.drawFlower = function (c, genome, x, y, r, opts) {
    const p = GG.express(genome), o = opts || {}, n = p.petalCount, layers = p.petalLayers, rng = new GG.RNG(genome.dna[8] * 251 + genome.dna[96] + 3);
    c.save(); c.translate(x, y); c.rotate(o.rot || 0); c.lineJoin = 'round';
    const cup = clamp01(Math.max(0, p.petalCup) / 74), L0 = r * lerp(1, 0.78, cup) * lerp(0.86, 1, clamp01(p.petalLength - 0.4));
    for (let k = 0; k < layers; k++) {
      const L = L0 * (1 - 0.2 * k), W = Math.min(L * p.petalWidth * 0.5, L * 0.62), m = Math.max(3, Math.round(n * (1 - 0.12 * k)));
      for (let i = 0; i < m; i++) {
        c.save(); c.rotate((i + k * 0.5) / m * GG.TAU + (rng.next() - 0.5) * 0.05); petalPath(c, L, W, p);
        const s = 0.35 + 0.65 * p.patternStrength, g = c.createLinearGradient(0, 0, L, 0), A = p.colA, B = p.colB, dark = mix(A, [0, 0, 0], 0.28);
        if (p.pattern === 1) { g.addColorStop(0, linToCss(mix(A, B, s))); g.addColorStop(0.75, linToCss(A)); g.addColorStop(1, linToCss(A)); }
        else if (p.pattern === 2) { const e = 0.24 + 0.3 * p.patternScale; g.addColorStop(0, linToCss(mix(A, B, s))); g.addColorStop(e * 0.85, linToCss(mix(A, B, s))); g.addColorStop(e, linToCss(A)); g.addColorStop(1, linToCss(A)); }
        else { g.addColorStop(0, linToCss(dark)); g.addColorStop(0.3, linToCss(A)); g.addColorStop(1, linToCss(mix(A, [1, 1, 1], 0.08))); }
        c.fillStyle = g; c.fill(); c.save(); c.clip();
        if (p.pattern === 3) { c.strokeStyle = linToCss(mix(A, B, s)); c.lineWidth = W * (0.25 + 0.4 * p.patternScale); petalPath(c, L, W, p); c.stroke(); }
        if (p.pattern === 4) { c.strokeStyle = linToCss(mix(A, B, s), 0.85); c.lineWidth = Math.max(0.6, r * 0.012); const v = 3 + Math.round(4 * p.patternScale); for (let q = 0; q < v; q++) { const a = (q / (v - 1) - 0.5) * 1.5; c.beginPath(); c.moveTo(0, 0); c.quadraticCurveTo(L * 0.5, a * W * 1.1, L * 0.92, a * W * 0.8); c.stroke(); } }
        if (p.pattern === 5) { c.fillStyle = linToCss(mix(A, B, s)); const q = 5 + Math.round(9 * p.patternScale); for (let d = 0; d < q; d++) { c.beginPath(); c.arc(L * (0.15 + 0.7 * rng.next()), (rng.next() - 0.5) * W * 1.3, r * (0.016 + 0.022 * rng.next()), 0, 7); c.fill(); } }
        c.restore(); petalPath(c, L, W, p); c.strokeStyle = linToCss(mix(A, [0, 0, 0], 0.45), 0.5); c.lineWidth = Math.max(0.5, r * 0.01); c.stroke(); c.restore();
      }
    }
    if (p.stamens) { c.strokeStyle = linToCss(mix(p.colC, [1, 1, 1], 0.3)); c.fillStyle = linToCss(mix(p.colC, [1, 0.85, 0.3], 0.5)); c.lineWidth = Math.max(0.5, r * 0.012); const sl = r * lerp(0.18, 0.62, p.stamenLength); for (let i = 0; i < p.stamens; i++) { const a = i * 2.39996, d = sl * (0.6 + 0.4 * rng.next()); c.beginPath(); c.moveTo(0, 0); c.lineTo(Math.cos(a) * d, Math.sin(a) * d); c.stroke(); c.beginPath(); c.arc(Math.cos(a) * d, Math.sin(a) * d, r * 0.022, 0, 7); c.fill(); } }
    const cr = r * p.centerSize * 0.72, g = c.createRadialGradient(-cr * 0.3, -cr * 0.3, 0, 0, 0, cr); g.addColorStop(0, linToCss(mix(p.colC, [1, 1, 1], 0.25))); g.addColorStop(1, linToCss(mix(p.colC, [0, 0, 0], 0.35)));
    c.fillStyle = g; c.beginPath(); c.arc(0, 0, cr, 0, 7); c.fill();
    c.restore();
  };
  /* Feuille, pétiole en (x, y), pointant vers l'angle a, longueur len px. autumn 0..1 */
  GG.drawLeaf = function (c, genome, x, y, len, a, autumn) {
    const p = GG.express(genome), W = len * Math.min(0.6, p.leafWidth * 0.5), n = 40, side = s => { for (let i = s > 0 ? 0 : n; s > 0 ? i <= n : i >= 0; i += s) { const t = i / n; let w = Math.pow(Math.sin(Math.PI * Math.pow(t, 0.75)), lerp(0.7, 1.25, p.leafTip)); if (p.leafLobes) w *= 0.62 + 0.38 * Math.abs(Math.cos(t * Math.PI * (p.leafLobes / 2))); w *= 1 - 0.1 * p.leafSerration * ((i * 3) % 2); c.lineTo(t * len, s * w * W); } };
    const T = p.kind === 'T', needle = T && p.evergreen > 0.5 && p.leafWidth < 0.3, palm = T && !needle && p.leafLobes && p.leafWidth > 0.62;      // mêmes formes que les feuilles du pré
    c.save(); c.translate(x, y); c.rotate(a); const col = mix(p.colLeaf, p.colAutumn, autumn || 0);
    if (needle) {
      c.lineCap = 'round'; c.strokeStyle = linToCss(col); c.lineWidth = Math.max(0.6, len * 0.02); c.beginPath();
      for (let i = 0; i < 17; i++) { const t = 0.03 + i / 17 * 0.95, h = len * 0.25 * Math.pow(Math.sin(Math.PI * Math.pow(t, 0.6)), 0.6); for (const q of [-1, 1]) { c.moveTo(t * len, 0); c.lineTo(t * len + h * 0.8, q * h); } } c.stroke();
      c.strokeStyle = linToCss(mix(p.colBark, col, 0.35)); c.lineWidth = Math.max(0.7, len * 0.026); c.beginPath(); c.moveTo(-len * 0.12, 0); c.lineTo(len, 0); c.stroke(); c.restore(); return;
    }
    c.beginPath();
    if (palm) {
      const m = (p.leafLobes - 1) / 2, dl = 2.05 / Math.max(m, 1);
      for (let k = 0; k <= 96; k++) {
        const an = (k / 48 - 1) * 3.1, u = Math.abs(an), i = Math.min(Math.floor(u / dl + 0.5), m), e = Math.min(1, Math.abs(u - i * dl) / (dl * 0.5));
        let R = (0.84 - 0.13 * i - (m > 1.5 ? 0.05 * i * i : 0)) * lerp(1, lerp(0.5, 0.42, p.leafTip), Math.pow(e, 0.62)); if (u > 2.62) R *= 1 - 0.75 * clamp01((u - 2.62) / 0.48); R *= 1 - 0.09 * p.leafSerration * (k % 2);
        c.lineTo((0.16 + R * Math.cos(an)) * len, R * Math.sin(an) * p.leafWidth / 0.9 * len);
      }
    } else { c.moveTo(0, 0); side(1); side(-1); }
    c.closePath();
    c.fillStyle = linToCss(col); c.fill(); if (p.variegation > 0.05) { c.strokeStyle = linToCss([0.85, 0.85, 0.6], p.variegation); c.lineWidth = W * 0.35 * p.variegation; c.save(); c.clip(); c.stroke(); c.restore(); }
    c.strokeStyle = linToCss(mix(col, [1, 1, 0.8], 0.3)); c.lineWidth = Math.max(0.5, len * 0.012); c.beginPath(); c.moveTo(-len * 0.12, 0); c.lineTo(len * 0.94, 0); c.stroke(); c.restore();
  };
  /* Silhouette d'arbre d'après ses tronçons, pied en (x, y), haute de h px au plus. colorBy : 'bark' | 'gene'. mark : tronçon à souligner */
  GG.drawTree = function (c, tree, x, y, h, colorBy, mark) {
    const k = h / Math.max(1.2, tree.height), a = [0, 0, 0], b = [0, 0, 0]; c.save(); c.lineCap = 'round';
    const line = (s, w, col) => { c.strokeStyle = col; c.beginPath(); for (let i = 0; i <= 4; i++) { GG.curvePoint(s, i / 4, a); const px = x + (a[0] - tree.x) * k, py = y - (a[1] - tree.y) * k; i ? c.lineTo(px, py) : c.moveTo(px, py); } c.lineWidth = w; c.stroke(); }; void b;
    if (mark) { for (let s = mark; s; s = s.parent) line(s, Math.max(3, 2 * k * s.r0 + 3), 'rgba(242,200,75,.45)'); }
    for (const s of tree.segs) line(s, Math.max(0.8, 2 * k * (s.r0 + s.r1) / 2), linToCss(colorBy === 'gene' ? s.ph.colId : mix(s.ph.colBark, [1, 1, 1], 0.12)));
    if (colorBy !== 'gene') for (const s of tree.segs) if (s.leafy > 0 && tree.leaf > 0.05 && tree.fall < 0.9) { c.fillStyle = linToCss(mix(s.ph.colLeaf, s.ph.colAutumn, tree.autumn), 0.75); for (let i = 0; i < 3; i++) { const q = GG.hash01(s.id, i); GG.curvePoint(s, 0.3 + 0.7 * q, a); c.beginPath(); c.arc(x + (a[0] - tree.x) * k + (GG.hash01(s.id, i + 9) - 0.5) * k * 0.5, y - (a[1] - tree.y) * k + (q - 0.5) * k * 0.4, Math.max(1.2, k * 0.16 * tree.leaf), 0, 7); c.fill(); } }
    if (mark) { c.strokeStyle = '#f2c84b'; line(mark, Math.max(2, 2 * k * mark.r0 + 1), '#f2c84b'); }
    c.restore();
  };
})(globalThis.GG);
