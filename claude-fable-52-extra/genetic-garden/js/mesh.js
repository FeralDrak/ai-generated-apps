'use strict';
// Générateur de géométrie procédurale : tiges courbes, feuilles, corolles.
// Sommet = 28 octets : pos f32x3 | normale i8x4 | couleur1 rgb + matière | couleur2 rgb + balancement | u, v, frémissement, -
(function (GG) {
  const { c01, smooth, mixc } = GG;
  const MAXV = 140000, STR = 28;
  const buf = new ArrayBuffer(MAXV * STR), F = new Float32Array(buf), U8 = new Uint8ClampedArray(buf), I8 = new Int8Array(buf);
  const IDX = new Uint32Array(MAXV * 4);
  let nv = 0, ni = 0;
  let c1r = 0, c1g = 0, c1b = 0, mat = 0, c2r = 0, c2g = 0, c2b = 0, by = 0, swK = 0, swP = 1.5;
  const TAN = [158, 132, 84], GREY = [112, 104, 94];

  function V(x, y, z, nx, ny, nz, u, v, fl) {
    if (nv >= MAXV) return nv - 1;
    const o = nv * 7; F[o] = x; F[o + 1] = y; F[o + 2] = z;
    const b = nv * STR + 12;
    I8[b] = nx * 127; I8[b + 1] = ny * 127; I8[b + 2] = nz * 127;
    U8[b + 4] = c1r; U8[b + 5] = c1g; U8[b + 6] = c1b; U8[b + 7] = mat;
    const h = y - by;
    U8[b + 8] = c2r; U8[b + 9] = c2g; U8[b + 10] = c2b; U8[b + 11] = h > 0 ? swK * Math.pow(h, swP) * 255 : 0;
    U8[b + 12] = u * 255; U8[b + 13] = v * 255; U8[b + 14] = fl * 255; U8[b + 15] = 0;
    return nv++;
  }
  function tri(a, b, c) { IDX[ni++] = a; IDX[ni++] = b; IDX[ni++] = c; }
  function C1(c, m, k) { k = k || 1; c1r = c[0] * k; c1g = c[1] * k; c1b = c[2] * k; mat = m; }
  function C2(c) { c2r = c[0]; c2g = c[1]; c2b = c[2]; }

  // point + repère sur la courbe de Bézier d'un tronçon (longueur courante L, paramètre t)
  let Px, Py, Pz, Tx, Ty, Tz, Nx, Ny, Nz, Bx, By, Bz;
  function frame(s, L, t) {
    const ca = (2 * t - t * t) * L * .5, cb = t * t * L * .5;
    Px = s.x0 + s.dx * ca + s.ex * cb; Py = s.y0 + s.dy * ca + s.ey * cb; Pz = s.z0 + s.dz * ca + s.ez * cb;
    Tx = s.dx * (1 - t) + s.ex * t; Ty = s.dy * (1 - t) + s.ey * t; Tz = s.dz * (1 - t) + s.ez * t;
    let l = 1 / Math.hypot(Tx, Ty, Tz); Tx *= l; Ty *= l; Tz *= l;
    const d = s.nx * Tx + s.ny * Ty + s.nz * Tz;
    Nx = s.nx - Tx * d; Ny = s.ny - Ty * d; Nz = s.nz - Tz * d;
    l = 1 / Math.hypot(Nx, Ny, Nz); Nx *= l; Ny *= l; Nz *= l;
    Bx = Ty * Nz - Tz * Ny; By = Tz * Nx - Tx * Nz; Bz = Tx * Ny - Ty * Nx;
  }
  function tube(s, L, r0, r1, ns, nr, flare) {
    let prev = -1;
    for (let j = 0; j <= nr; j++) {
      const t = j / nr; frame(s, L, t);
      const r = (r0 + (r1 - r0) * t) * (flare && j === 0 ? 1.6 : 1), first = nv;
      for (let k = 0; k < ns; k++) {
        const an = k / ns * 6.2832, c = Math.cos(an), sn = Math.sin(an);
        const ox = Nx * c + Bx * sn, oy = Ny * c + By * sn, oz = Nz * c + Bz * sn;
        V(Px + ox * r, Py + oy * r, Pz + oz * r, ox, oy, oz, 0, t, 0);
      }
      if (prev >= 0) for (let k = 0; k < ns; k++) { const k2 = (k + 1) % ns; tri(prev + k, first + k, prev + k2); tri(prev + k2, first + k, first + k2); }
      prev = first;
    }
  }
  // petit pédicelle droit (3 pans)
  function twig(ax, ay, az, bx, by_, bz, r) {
    const i = nv;
    V(ax + r, ay, az, 1, 0, 0, 0, 0, 0); V(ax - r * .5, ay, az + r * .87, -.5, 0, .87, 0, 0, 0); V(ax - r * .5, ay, az - r * .87, -.5, 0, -.87, 0, 0, 0);
    V(bx + r, by_, bz, 1, 0, 0, 0, 1, 0); V(bx - r * .5, by_, bz + r * .87, -.5, 0, .87, 0, 1, 0); V(bx - r * .5, by_, bz - r * .87, -.5, 0, -.87, 0, 1, 0);
    for (let k = 0; k < 3; k++) { const k2 = (k + 1) % 3; tri(i + k, i + 3 + k, i + k2); tri(i + k2, i + 3 + k, i + 3 + k2); }
  }
  // feuille : 6 sommets (base, 2 flancs, 2 épaules, pointe)
  function leaf(px, py, pz, dx, dy, dz, sx, sy, sz, L, hw, a, droop, fl) {
    let nx = sy * dz - sz * dy, ny = sz * dx - sx * dz, nz = sx * dy - sy * dx;
    if (ny < 0) { nx = -nx; ny = -ny; nz = -nz; }
    const c = a + (1 - a) * .55, w2 = hw * .62, k = .94, q = .33;
    const i0 = V(px, py, pz, nx, ny, nz, .5, 0, 0);
    let x = px + dx * a * L, y = py + dy * a * L - droop * L * .2, z = pz + dz * a * L;
    V(x - sx * hw, y - sy * hw, z - sz * hw, (nx - sx * q) * k, (ny - sy * q) * k, (nz - sz * q) * k, 0, a, fl * .5);
    V(x + sx * hw, y + sy * hw, z + sz * hw, (nx + sx * q) * k, (ny + sy * q) * k, (nz + sz * q) * k, 1, a, fl * .5);
    x = px + dx * c * L; y = py + dy * c * L - droop * L * .55; z = pz + dz * c * L;
    V(x - sx * w2, y - sy * w2, z - sz * w2, (nx - sx * q) * k, (ny - sy * q) * k, (nz - sz * q) * k, .1, c, fl * .8);
    V(x + sx * w2, y + sy * w2, z + sz * w2, (nx + sx * q) * k, (ny + sy * q) * k, (nz + sz * q) * k, .9, c, fl * .8);
    V(px + dx * L, py + dy * L - droop * L, pz + dz * L, nx, ny, nz, .5, 1, fl);
    tri(i0, i0 + 2, i0 + 1); tri(i0 + 1, i0 + 2, i0 + 4); tri(i0 + 1, i0 + 4, i0 + 3); tri(i0 + 3, i0 + 4, i0 + 5);
  }
  function blob(x, y, z, r) {      // fruit : octaèdre
    const i = nv;
    V(x, y + r, z, 0, 1, 0, .5, .5, 0); V(x, y - r, z, 0, -1, 0, .5, .5, 0);
    V(x + r, y, z, 1, 0, 0, .5, .5, 0); V(x, y, z + r, 0, 0, 1, .5, .5, 0); V(x - r, y, z, -1, 0, 0, .5, .5, 0); V(x, y, z - r, 0, 0, -1, .5, .5, 0);
    for (let k = 0; k < 4; k++) { const a = i + 2 + k, b = i + 2 + (k + 1) % 4; tri(i, b, a); tri(i + 1, a, b); }
  }
  const SH = new Float32Array(8);
  // fleur : cœur + rangs de pétales façonnés par l'ADN (ph). open/wilt dans [0,1]
  function flower(cx, cy, cz, ax, ay, az, ph, sc, open, wilt, ns, maxN, rot, gcol, seedHead) {
    let l = 1 / Math.hypot(ax, ay, az); ax *= l; ay *= l; az *= l;
    let ux, uy, uz;
    if (Math.abs(ay) < .95) { ux = az; uy = 0; uz = -ax; } else { ux = 1; uy = 0; uz = 0; }
    const d = ux * ax + uy * ay + uz * az; ux -= ax * d; uy -= ay * d; uz -= az * d;
    l = 1 / Math.hypot(ux, uy, uz); ux *= l; uy *= l; uz *= l;
    const vx = ay * uz - az * uy, vy = az * ux - ax * uz, vz = ax * uy - ay * ux;
    const rh = ph.heart * sc * (.55 + .45 * open) * (seedHead ? 1.35 : 1);
    C1(gcol || (seedHead ? [96, 70, 40] : open < .05 ? ph.fCol : mixc(ph.cCol, [90, 66, 40], wilt * .7)), 20);
    const top = V(cx + ax * rh * .75, cy + ay * rh * .75, cz + az * rh * .75, ax, ay, az, .5, .5, 0);
    for (let k = 0; k < 6; k++) {
      const an = k * 1.0472, c = Math.cos(an), s = Math.sin(an), rx = ux * c + vx * s, ry = uy * c + vy * s, rz = uz * c + vz * s;
      V(cx + rx * rh, cy + ry * rh, cz + rz * rh, rx * .8 + ax * .6, ry * .8 + ay * .6, rz * .8 + az * .6, .5, .5, 0);
    }
    for (let k = 0; k < 6; k++) tri(top, top + 1 + k, top + 1 + (k + 1) % 6);
    if (open < .03 || seedHead) return;
    const n = Math.min(ph.pN, maxN), cup = ph.pCup, p = ph.pTip;
    const vm = .4 + .32 * p, tipW = p > .6 ? (p - .6) * 1.4 : 0, ntc = Math.max(0, (p - .72) / .28);
    for (let j = 0; j <= ns; j++) {
      const t = j / ns;
      SH[j] = t < vm ? .22 + .78 * Math.sin(1.5708 * t / vm) : tipW + (1 - tipW) * Math.pow(Math.cos(1.5708 * (t - vm) / (1 - vm)), .8);
    }
    C2(gcol || ph.pCol2);
    const kap = -.25 - .9 * Math.max(-cup, 0) - .25 * Math.max(cup, 0);
    for (let ly = 0; ly < ph.layers; ly++) {
      const Lp = ph.pLen * sc * (1 - .2 * ly) * (.3 + .7 * open) * (1 - .35 * wilt), hwMax = Lp * ph.pW;
      const bOpen = (cup > 0 ? .2 + cup * .8 : .2 + cup * .5) + ly * .35;
      const b0 = 1.4 + (bOpen - 1.4) * open - wilt * 1.3, step = Lp / ns;
      C1(gcol || mixc(ph.pCol, [120, 90, 50], wilt * .75), 10 + ph.pat, 1 - ly * .08);
      for (let i = 0; i < n; i++) {
        const th = (i + ly * .5) / n * 6.2832 + rot, c = Math.cos(th), s = Math.sin(th);
        const rx = ux * c + vx * s, ry = uy * c + vy * s, rz = uz * c + vz * s;
        const wx = -ux * s + vx * c, wy = -uy * s + vy * c, wz = -uz * s + vz * c;
        let px = cx + rx * rh * .75, py = cy + ry * rh * .75, pz = cz + rz * rh * .75, prev = -1;
        for (let j = 0; j <= ns; j++) {
          const t = j / ns, be = b0 + kap * t, cb = Math.cos(be), sb = Math.sin(be);
          const dx = rx * cb + ax * sb, dy = ry * cb + ay * sb, dz = rz * cb + az * sb;
          const nx = dy * wz - dz * wy, ny = dz * wx - dx * wz, nz = dx * wy - dy * wx;
          const hw = hwMax * SH[j], cr = hw * .22, nt = j === ns ? ntc * Lp * .16 : 0, q = .35, k = .94;
          const i0 = V(px - wx * hw, py - wy * hw, pz - wz * hw, (nx - wx * q) * k, (ny - wy * q) * k, (nz - wz * q) * k, 0, t, t * .6);
          V(px - nx * cr - dx * nt, py - ny * cr - dy * nt, pz - nz * cr - dz * nt, nx, ny, nz, .5, t, t * .6);
          V(px + wx * hw, py + wy * hw, pz + wz * hw, (nx + wx * q) * k, (ny + wy * q) * k, (nz + wz * q) * k, 1, t, t * .6);
          if (prev >= 0) { tri(prev, i0, prev + 1); tri(prev + 1, i0, i0 + 1); tri(prev + 1, i0 + 1, prev + 2); tri(prev + 2, i0 + 1, i0 + 2); }
          prev = i0; px += dx * step; py += dy * step; pz += dz * step;
        }
      }
    }
  }

  let rs = 1;
  const R = () => (rs = (Math.imul(rs, 1664525) + 1013904223) >>> 0) / 4294967296;
  function radii(s, T, age) {
    if (!s.kids.length) { s.r = s.ph.tipR * (.3 + .7 * s.g) * (T ? 1 + Math.min(1, (age - s.age0) * .07) : 1); return s.r; }
    const n = T ? 2.8 : 2.4; let sum = 0; for (const k of s.kids) sum += Math.pow(radii(k, T, age), n);
    s.r = Math.max(Math.pow(sum, 1 / n) * 1.02, s.ph.tipR); return s.r;
  }

  // Construit le maillage complet d'une plante (coordonnées monde)
  GG.buildMesh = function (p, f, geneView) {
    nv = 0; ni = 0;
    const T = p.kind === 1; by = p.y; swK = T ? .0045 : .22; swP = T ? 1.6 : 1.5;
    radii(p.root, T, p.age);
    const dying = p.dying, dead = dying > 0;
    const lf = T ? (dead ? Math.max(0, GG.leafF(f, p) * (1 - dying * 5)) : GG.leafF(f, p)) : 1;
    const aut = T ? GG.autF(f, p) : 0, young = 1 - smooth(.08, .25, f);
    const dry = T ? c01(dying * 2) : Math.max(GG.dryF(f), c01(dying * 1.6));
    let nLeafy = 0;
    if (T) for (const s of p.segs) if (s.r < s.ph.tipR * 3.4) nLeafy++;
    const lod = T ? Math.min(1, 3400 / (nLeafy * p.ph.fN + 1)) : 1;
    for (const s of p.segs) {
      const L = s.len * s.g, ph = s.ph;
      s.qx = s.x0 + (s.dx + s.ex) * L * .5; s.qy = s.y0 + (s.dy + s.ey) * L * .5; s.qz = s.z0 + (s.dz + s.ez) * L * .5;
      if (L < .003) continue;
      rs = s.sd | 1;
      const term = !s.kids.length;
      let r1 = s.r * .35;
      if (!term) { r1 = 0; for (const k of s.kids) if (k.r > r1) r1 = k.r; r1 = Math.min(r1, s.r); }
      let bark = T ? mixc(ph.bark, [96, 112, 52], c01(1 - s.r / (ph.tipR * 3)) * .45) : ph.bark;
      bark = mixc(bark, T ? GREY : TAN, dry * .8);
      C1(geneView ? s.gcol : bark, 0); C2(bark);
      const ns = T ? (s.r > .09 ? 8 : s.r > .035 ? 6 : s.r > .015 ? 4 : 3) : (s.r > .006 ? 4 : 3);
      tube(s, L, s.r, r1, ns, T ? (s.r > .02 ? 3 : 2) : 3, T && s === p.root);
      let lc = T ? mixc(mixc(ph.fCol, [150, 190, 70], young * .4), ph.fAut, aut) : mixc(ph.fCol, TAN, dry * .85);
      if (geneView) lc = mixc(s.gcol, [255, 255, 255], .25);
      if (T) {
        if (lf > .02 && s.r < ph.tipR * 3.4) {
          const nL = Math.max(1, Math.round(ph.fN * lod)), gs = Math.min(1, s.g * 1.6) * lf;
          for (let i = 0; i <= nL; i++) {
            const last = i === nL, t = last ? 1 : .12 + .88 * (i + R() * .6) / nL, az = i * 2.4 + R();
            frame(s, L, t);
            const c = Math.cos(az), sn = Math.sin(az);
            let rx = Nx * c + Bx * sn, ry = Ny * c + By * sn, rz = Nz * c + Bz * sn;
            let dx = last ? Tx : rx * .8 + Tx * .5, dy = last ? Ty : ry * .8 + Ty * .5 - .12, dz = last ? Tz : rz * .8 + Tz * .5;
            let l = 1 / Math.hypot(dx, dy, dz); dx *= l; dy *= l; dz *= l;
            let sx = -dz, sz = dx, sy = (R() - .5) * .8; l = 1 / (Math.hypot(sx, sy, sz) || 1);
            if (Math.abs(dy) > .97) { sx = 1; sz = 0; l = 1; }
            const sz2 = ph.fSize * (.7 + .6 * R()) * gs;
            C1(lc, 1, .82 + .36 * R());
            leaf(Px + rx * s.r, Py + ry * s.r, Pz + rz * s.r, dx, dy, dz, sx * l, sy * l, sz * l, sz2, sz2 * ph.fW, ph.fPos, .35, 1);
          }
        }
      } else {
        const lsz = ph.fSize * (1 - .45 * dry);
        if (s === p.root) {           // rosette basale
          const nR = Math.round(ph.fN), gs = Math.min(1, s.g * 2 + .12);
          for (let i = 0; i < nR; i++) {
            const az = i * 2.4 + R() * .5, el = .3 + R() * .55, ce = Math.cos(el);
            C1(lc, 1, .85 + .3 * R());
            leaf(s.x0, s.y0 + .03, s.z0, Math.cos(az) * ce, Math.sin(el), Math.sin(az) * ce, -Math.sin(az), 0, Math.cos(az), lsz * 1.9 * gs * (.7 + .5 * R()), lsz * 1.9 * gs * ph.fW, ph.fPos, .55, .6);
          }
        }
        if (L > .06) for (let i = 0; i < 3; i++) {     // feuilles de tige
          frame(s, L, .2 + i * .27);
          const az = s.az + i * 2.6, c = Math.cos(az), sn = Math.sin(az), rx = Nx * c + Bx * sn, ry = Ny * c + By * sn, rz = Nz * c + Bz * sn;
          let dx = rx * .8 + Tx * .6, dy = ry * .8 + Ty * .6, dz = rz * .8 + Tz * .6, l = 1 / Math.hypot(dx, dy, dz); dx *= l; dy *= l; dz *= l;
          let sx = -dz, sz = dx; l = 1 / (Math.hypot(sx, sz) || 1);
          C1(lc, 1, .85 + .3 * R());
          leaf(Px, Py, Pz, dx, dy, dz, sx * l, 0, sz * l, lsz * (1 - i * .2) * s.g, lsz * (1 - i * .2) * s.g * ph.fW, ph.fPos, .45, .7);
        }
      }
      // fleurs / fruits au bout des tronçons terminaux
      if (!term || dead) continue;
      const fs = s.fs, open = fs === 1 ? s.ft : fs === 2 || fs === 3 ? 1 : 0, wilt = fs === 3 ? s.ft : 0;
      const gc = geneView ? s.gcol : null, rot = (s.sd % 628) / 100;
      s.fr = 0;
      if (T) {
        if (!fs) continue;
        const nb = 2 + ph.inflo; s.fr = ph.pLen * 2.2;
        for (let i = 0; i < nb; i++) {
          frame(s, L, 1 - i * .28);
          const az = i * 2.4 + rot, c = Math.cos(az), sn = Math.sin(az), k = i ? 1 : 0;
          const rx = (Nx * c + Bx * sn) * k, ry = (Ny * c + By * sn) * k, rz = (Nz * c + Bz * sn) * k, o = s.r + ph.pLen * .5;
          if (fs === 4) { C1(gc || mixc([110, 150, 60], ph.fruitCol, smooth(.4, 1, s.ft)), 20); blob(Px + rx * o, Py + ry * o - .03, Pz + rz * o, .022 + .04 * s.ft); }
          else flower(Px + rx * o, Py + ry * o, Pz + rz * o, rx + Tx * .5, ry + Ty * .5 + .6, rz + Tz * .5, ph, 1, open, wilt, 2, 7, rot + i, gc, false);
        }
      } else if (s.g > .7) {
        frame(s, L, 1);
        const ex = Px, ey = Py, ez = Pz, sh = fs === 4;
        s.fr = ph.pLen * 1.3;
        if (ph.inflo === 0) flower(ex, ey, ez, Tx, Ty + .7, Tz, ph, 1, open, wilt, 4, 21, rot, gc, sh);
        else if (ph.inflo === 1) {
          for (let i = 0; i < 7; i++) {
            frame(s, L, .4 + .6 * i / 6);
            const az = i * 2.4 + rot, c = Math.cos(az), sn = Math.sin(az), rx = Nx * c + Bx * sn, ry = Ny * c + By * sn, rz = Nz * c + Bz * sn;
            flower(Px + rx * (s.r + .008), Py + ry * (s.r + .008), Pz + rz * (s.r + .008), rx + Tx * .6, ry + Ty * .6, rz + Tz * .6, ph, .5, c01(open * 1.6 - (6 - i) * .1), wilt, 2, 6, az, gc, sh);
          }
        } else {
          const pl = Math.max(.035, L * .3); s.fr = pl + ph.pLen;
          for (let i = 0; i < 7; i++) {
            const az = i * 1.0472 + rot, c = Math.cos(az), sn = Math.sin(az), k = i < 6 ? .62 : 0, kt = i < 6 ? .78 : 1;
            const dx = (Nx * c + Bx * sn) * k + Tx * kt, dy = (Ny * c + By * sn) * k + Ty * kt, dz = (Nz * c + Bz * sn) * k + Tz * kt;
            C1(geneView ? s.gcol : bark, 0);
            twig(ex, ey, ez, ex + dx * pl, ey + dy * pl, ez + dz * pl, .0022);
            flower(ex + dx * pl, ey + dy * pl, ez + dz * pl, dx, dy + .9, dz, ph, .46, open, wilt, 2, 6, az, gc, sh);
          }
        }
      }
    }
    // enveloppe + affaissement des plantes mourantes
    const k = dead ? 1 - smooth(.62, 1, dying) : 1;
    let h = .05, r2 = .01;
    for (let i = 0; i < nv; i++) {
      const o = i * 7;
      if (k < 1) { F[o] = p.x + (F[o] - p.x) * k; F[o + 1] = p.y + (F[o + 1] - p.y) * k; F[o + 2] = p.z + (F[o + 2] - p.z) * k; }
      const dx = F[o] - p.x, dz = F[o + 2] - p.z, d = dx * dx + dz * dz;
      if (d > r2) r2 = d; if (F[o + 1] - p.y > h) h = F[o + 1] - p.y;
    }
    p.h = h; p.rad = Math.sqrt(r2);
    p.mv = new Uint8Array(buf.slice(0, nv * STR)); p.mi = IDX.slice(0, ni); p.nv = nv;
    p.dirty = false;
  };

  // API bas niveau pour les autres maillages (clôture, papillons, surbrillance)
  GG.MB = {
    STR, begin(baseY, k, pw) { nv = 0; ni = 0; by = baseY || 0; swK = k || 0; swP = pw || 1.5; },
    V, tri, C1, C2, tube, flower, leaf,
    end() { return { mv: new Uint8Array(buf.slice(0, nv * STR)), mi: IDX.slice(0, ni), nv, ni }; },
    view() { return { mv: new Uint8Array(buf, 0, nv * STR), mi: IDX.subarray(0, ni), nv, ni }; },
    box(x0, y0, z0, x1, y1, z1) {
      const P = [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]];
      const Q = [[0, 3, 2, 1, 0, 0, -1], [4, 5, 6, 7, 0, 0, 1], [0, 4, 7, 3, -1, 0, 0], [1, 2, 6, 5, 1, 0, 0], [3, 7, 6, 2, 0, 1, 0], [0, 1, 5, 4, 0, -1, 0]];
      for (const q of Q) {
        const i = nv;
        for (let k = 0; k < 4; k++) { const p = P[q[k]]; V(p[0], p[1], p[2], q[4], q[5], q[6], k & 1, k >> 1, 0); }
        tri(i, i + 1, i + 2); tri(i, i + 2, i + 3);
      }
    },
    // surbrillance d'un tronçon (manchon légèrement gonflé)
    highlight(p, s, col) {
      nv = 0; ni = 0; by = p.y; swK = p.kind ? .0045 : .22; swP = p.kind ? 1.6 : 1.5;
      C1(col, 40); C2(col);
      const L = s.len * s.g, pad = p.kind ? .02 : .006;
      if (L > .003) tube(s, L, s.r + pad, (s.kids.length ? s.r : s.r * .35) + pad, 6, 3, false);
      return this.view();
    }
  };
})(window.GG);
