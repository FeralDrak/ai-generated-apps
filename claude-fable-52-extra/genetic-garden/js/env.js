'use strict';
// Ambiance : course du soleil, couleurs du ciel et des saisons, particules
(function (GG) {
  const { smooth, lerp, rnd, rr } = GG;
  const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  const mul3 = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
  // teintes de l'herbe au milieu de chaque saison : [sombre, clair, pointe, hauteur]
  const SEAS = [
    [[.17, .37, .09], [.27, .48, .12], [.5, .74, .24], .9],
    [[.2, .36, .09], [.34, .45, .13], [.6, .7, .26], 1.12],
    [[.29, .33, .11], [.43, .4, .15], [.7, .6, .27], .95],
    [[.33, .37, .3], [.47, .49, .43], [.76, .8, .74], .6]
  ];
  GG.SEASONS = ['Printemps', 'Été', 'Automne', 'Hiver'];

  // dayT : 0 = minuit, .5 = midi ; f = fraction de l'année
  GG.envAt = function (dayT, f, t) {
    const a = (dayT - .25) * 6.2832, k = .9 + .3 * Math.sin((f - .125) * 6.2832);
    let sx = Math.cos(a), sy = Math.sin(a) * k + (k - 1) * .25, sz = .55;
    let l = 1 / Math.hypot(sx, sy, sz); sx *= l; sy *= l; sz *= l;
    const el = sy, day = smooth(-.1, .12, el), high = smooth(.02, .4, el), night = 1 - smooth(-.28, -.06, el), sun = el > -.06;
    const e = { sunD: [sx, sy, sz], day, night, el };
    if (sun) {
      const sl = Math.max(sy, .06); l = 1 / Math.hypot(sx, sl, sz);
      e.light = [sx * l, sl * l, sz * l];
      e.sunCol = mul3(mix3([1.2, .52, .2], [1.1, 1.02, .9], high), smooth(-.06, .08, el) * 1.05);
      e.shStr = smooth(0, .12, el) * .93;
    } else {
      const my = Math.max(-sy, .2); l = 1 / Math.hypot(sx, my, sz);
      e.light = [-sx * l, my * l, -sz * l];
      const mi = smooth(.06, .25, -el);
      e.sunCol = mul3([.42, .52, .8], mi * .5); e.shStr = mi * .7;
    }
    e.ambS = mix3([.085, .115, .2], [.36, .44, .58], day);
    e.ambG = mix3([.04, .052, .08], [.2, .21, .14], day);
    e.zen = mix3([.018, .03, .085], mix3([.17, .2, .42], [.15, .35, .74], high), day);
    e.hor = mix3([.055, .08, .15], mix3([.98, .52, .26], [.6, .75, .91], high), day);
    e.fogCol = mul3(e.hor, .97);
    e.cloud = mix3([.07, .08, .13], mix3([1, .64, .45], [1, 1, 1], high), day);
    e.sunC = mul3(mix3([1, .45, .15], [1, .95, .8], high), smooth(-.09, .02, el));
    e.fog = .0036 + .0042 * day * (1 - high) + (f > .5 && f < .7 ? .0012 : 0);
    e.cov = .5 + .1 * Math.sin(t * .011) + .05 * Math.sin(t * .037);
    const wa = .6 + .5 * Math.sin(t * .007);
    e.wind = [Math.cos(wa), Math.sin(wa), .55 + .3 * Math.sin(t * .05) + .2 * Math.sin(t * .013 + 2)];
    // saison : interpolation cyclique entre les 4 palettes
    const u = ((f - .125 + 1) % 1) * 4, i = Math.floor(u) % 4, j = (i + 1) % 4, w = smooth(.15, .85, u - Math.floor(u));
    e.g1 = mix3(SEAS[i][0], SEAS[j][0], w); e.g2 = mix3(SEAS[i][1], SEAS[j][1], w);
    e.tip = mix3(SEAS[i][2], SEAS[j][2], w); e.gh = lerp(SEAS[i][3], SEAS[j][3], w);
    return e;
  };

  // ---- particules (graines, pollen, feuilles mortes, lucioles, neige, eau)
  const PT = {
    seed: { size: .034, life: 4.5, grav: -.5, vt: .45, wob: 1, sp: .5, up: .6 },
    pollen: { size: .06, life: 1.3, grav: 0, vt: 9, wob: .3, sp: .35, up: .1, add: 1 },
    leaf: { size: .1, life: 8, grav: -1.2, vt: 1.1, wob: 1.6, sp: .3, up: 0 },
    cut: { size: .06, life: 1.4, grav: -5, vt: 6, wob: .5, sp: 1.6, up: 1 },
    water: { size: .045, life: .9, grav: -7, vt: 20, wob: 0, sp: .9, up: -.5 },
    muta: { size: .13, life: 1.1, grav: .4, vt: 9, wob: .4, sp: .9, up: .3, add: 1 },
    firefly: { size: .2, life: 8, grav: 0, vt: 9, wob: .7, sp: .15, up: 0, add: 1 },
    snow: { size: .04, life: 12, grav: -.8, vt: .85, wob: .7, sp: .2, up: 0 }
  };
  const parts = GG.parts = [];
  GG.fx = function (type, x, y, z, col, n, spread) {
    const T = PT[type]; spread = spread || 0;
    for (let i = 0; i < (n || 1) && parts.length < 1400; i++) {
      const life = T.life * rr(.7, 1.2);
      parts.push({
        T, x: x + rr(-1, 1) * spread, y: y + rr(-1, 1) * spread * .3, z: z + rr(-1, 1) * spread,
        vx: rr(-1, 1) * T.sp, vy: rr(-.4, 1) * T.sp + T.up, vz: rr(-1, 1) * T.sp, life, max: life,
        r: col[0] / 255, g: col[1] / 255, b: col[2] / 255, sd: rnd() * 60
      });
    }
  };
  GG.updateParts = function (dt, world, wind) {
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i], T = p.T; p.life -= dt;
      p.vy += T.grav * dt; if (p.vy < -T.vt) p.vy = -T.vt;
      const dr = Math.exp(-dt * 1.5); p.vx *= dr; p.vz *= dr; if (T.grav === 0) p.vy *= dr;
      const w = T.wob, ph = p.life * 2.3 + p.sd, drift = T.vt < 2 ? wind[2] * .8 : 0;
      p.x += (p.vx + Math.sin(ph) * w * .5 + wind[0] * drift) * dt; p.y += (p.vy + Math.sin(ph * 1.7) * w * .25) * dt;
      p.z += (p.vz + Math.cos(ph * 1.3) * w * .5 + wind[1] * drift) * dt;
      if (p.life <= 0 || (T.grav < 0 && p.y < world.heightAt(p.x, p.z) + .01)) { parts[i] = parts[parts.length - 1]; parts.pop(); }
    }
  };
  // émissions d'ambiance autour du promeneur
  GG.ambient = function (dt, world, env, cam) {
    const f = world.time % 1, P = world.plants;
    const fall = smooth(.56, .64, f) * (1 - smooth(.72, .78, f));
    if (fall > 0 && P.length) for (let k = 0; k < 3; k++) if (rnd() < fall * dt * 14) {
      const p = P[(rnd() * P.length) | 0];
      if (!p.kind || p.dying || !p.tips.length) continue;
      const s = p.tips[(rnd() * p.tips.length) | 0];
      GG.fx('leaf', s.qx, s.qy, s.qz, s.ph.fAut, 1, .4);
    }
    if (env.night > .7 && f > .12 && f < .6 && rnd() < dt * 14) {
      const a = rnd() * 6.283, d = rr(2, 26), x = cam[0] + Math.cos(a) * d, z = cam[2] + Math.sin(a) * d;
      GG.fx('firefly', x, world.heightAt(x, z) + rr(.3, 2.2), z, [215, 255, 90], 1);
    }
    const snow = smooth(.8, .84, f) * (1 - smooth(.93, .98, f));
    if (snow > 0) for (let k = 0; k < 4; k++) if (rnd() < snow * dt * 22) {
      const a = rnd() * 6.283, d = Math.sqrt(rnd()) * 20;
      GG.fx('snow', cam[0] + Math.cos(a) * d, cam[1] + rr(3, 9), cam[2] + Math.sin(a) * d, [250, 252, 255], 1);
    }
  };
})(window.GG);
