'use strict';
// Ambiance sonore synthétisée : vent, oiseaux le jour, grillons la nuit, petits sons d'outils
(function (GG) {
  let ac = null, master, windG, windF, on = true, tBird = 2, tCrick = 1;
  const A = GG.audio = {
    start() {
      if (ac) return;
      try { ac = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return; }
      master = ac.createGain(); master.gain.value = on ? .8 : 0; master.connect(ac.destination);
    },
    toggle() { on = !on; if (master) master.gain.setTargetAtTime(on ? .8 : 0, ac.currentTime, .1); return on; },
    tone(f0, f1, dur, vol, type, pan, delay) {
      if (!ac || !on) return;
      const t = ac.currentTime + (delay || 0), o = ac.createOscillator(), g = ac.createGain();
      o.type = type || 'sine'; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + dur * .2); g.gain.linearRampToValueAtTime(0, t + dur);
      let out = g;
      if (ac.createStereoPanner) { const p = ac.createStereoPanner(); p.pan.value = pan || 0; g.connect(p); out = p; }
      o.connect(g); out.connect(master); o.start(t); o.stop(t + dur + .02);
    },
    blip(k) {
      if (k === 'cut') { A.tone(900, 200, .07, .12, 'square'); A.tone(1400, 300, .05, .08, 'square', 0, .05); }
      else if (k === 'plant') A.tone(180, 70, .18, .25, 'sine');
      else if (k === 'pollen') { A.tone(1500, 2100, .12, .08); A.tone(2100, 2900, .16, .06, 'sine', 0, .09); }
      else if (k === 'muta') { A.tone(300, 1300, .3, .08, 'sawtooth'); A.tone(1300, 240, .3, .06, 'triangle', 0, .12); }
      else if (k === 'take') A.tone(700, 1050, .1, .1, 'triangle');
      else if (k === 'water') A.tone(1800 + Math.random() * 900, 900, .06, .025, 'sine', Math.random() - .5);
      else if (k === 'tick') A.tone(1000, 1200, .04, .05, 'triangle');
    },
    update(dt, env, f) {
      if (!ac) return;
      tBird -= dt;
      if (tBird <= 0 && env.day > .5 && (f < .68 || f > .97)) {
        tBird = 1.2 + Math.random() * 5;
        const base = 2200 + Math.random() * 2200, pan = Math.random() * 1.6 - .8, n = 2 + (Math.random() * 4 | 0), up = Math.random() < .5;
        for (let i = 0; i < n; i++) A.tone(base * (up ? 1 : 1.25), base * (up ? 1.3 : .95), .07 + Math.random() * .05, .035, 'sine', pan, i * .13);
      } else if (tBird <= 0) tBird = 2;
      tCrick -= dt;
      if (tCrick <= 0) {
        tCrick = .55 + Math.random() * .25;
        if (env.night > .6 && f > .12 && f < .7) for (let i = 0; i < 3; i++) A.tone(4300, 4250, .035, .012, 'sine', .4, i * .05);
      }
    }
  };
})(window.GG);
