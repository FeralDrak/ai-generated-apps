'use strict';
// Interface : bandeaux, fiche génétique (loupe), journal, statistiques
(function (GG) {
  const $ = id => document.getElementById(id), css = GG.css;
  const UI = GG.UI = {};
  const fr = (v, d) => v.toFixed(d == null ? 1 : d).replace('.', ',');

  UI.init = function (tools, pick) {
    $('hotbar').innerHTML = tools.map((t, i) => `<div data-i="${i}"><kbd>${i + 1}</kbd><em>${t.i}</em><span>${t.n}</span></div>`).join('');
    $('hotbar').addEventListener('mousedown', e => { const d = e.target.closest('div[data-i]'); if (d) { e.stopPropagation(); pick(+d.dataset.i); } });
  };
  UI.tool = i => { [...$('hotbar').children].forEach((d, k) => d.classList.toggle('on', k === i)); };
  UI.tip = h => { if (UI._tip !== h) { UI._tip = h; $('tip').innerHTML = h; } };
  UI.hint = h => { if (UI._hint !== h) { UI._hint = h; $('hint').innerHTML = h; } };

  UI.hud = function (w, g) {
    const f = w.time % 1, si = Math.min(3, (f * 4) | 0), el = g.env.el;
    const hour = el < -.1 ? 'Nuit' : el < .1 ? (g.dayT < .5 ? 'Aube' : 'Crépuscule') : g.dayT < .42 ? 'Matin' : g.dayT < .58 ? 'Midi' : 'Après-midi';
    $('tl').innerHTML = `<div class="s">${GG.SEASONS[si]} <small>· an ${Math.floor(w.time) + 1}</small></div>
      <div class="bar"><b style="width:${(f * 100).toFixed(1)}%;background-position:${(f * 100).toFixed(0)}% 0"></b></div>
      <div>${g.speed ? 'Temps ×' + g.speed : '<b>En pause</b>'} <small>· ${hour}${g.geneView ? ' · <span style="color:#ff8ad0">vue génétique</span>' : ''}</small></div>`;
    $('tr').innerHTML = `<div>🌼 <b>${w.nHerb}</b> fleurs &nbsp; 🌳 <b>${w.nTree}</b> arbres</div>
      <small>${w.seeds.length} graines en dormance · ${w.bugs.length} papillons<br>génération la plus avancée : ${w.maxGen}</small>`;
  };
  UI.journal = function (w) {
    const now = performance.now(), ev = w.events.filter(e => now - e.t < 13000).slice(-5);
    const h = ev.map(e => `<div class="${e.cls}" style="opacity:${now - e.t > 10000 ? 0 : 1}">${e.msg}</div>`).join('');
    if (h !== UI._j) { UI._j = h; $('journal').innerHTML = h; }
  };

  // portrait : corolle vue de dessus + silhouette de feuille, dessinés d'après le phénotype
  UI.portrait = function (cv, ph) {
    const c = cv.getContext('2d'), W = cv.width, cx = W * .54, cy = W * .46;
    c.clearRect(0, 0, W, W);
    const R = ph.heart * .75 + ph.pLen, sc = W * .43 / R, p = ph.pTip, vm = .4 + .32 * p, tipW = p > .6 ? (p - .6) * 1.4 : 0, ntc = Math.max(0, (p - .72) / .28);
    const sh = t => t < vm ? .22 + .78 * Math.sin(1.5708 * t / vm) : tipW + (1 - tipW) * Math.pow(Math.cos(1.5708 * (t - vm) / (1 - vm)), .8);
    for (let ly = 0; ly < ph.layers; ly++) {
      const L = ph.pLen * sc * (1 - .2 * ly), hw = L * ph.pW, r0 = ph.heart * .7 * sc, k = 1 - ly * .1;
      for (let i = 0; i < ph.pN; i++) {
        c.save(); c.translate(cx, cy); c.rotate((i + ly * .5) / ph.pN * 6.2832 - 1.5708); c.translate(r0, 0);
        c.beginPath();
        for (let j = 0; j <= 10; j++) c.lineTo(j / 10 * L, -hw * sh(j / 10));
        c.lineTo(L * (1 - ntc * .16), 0);
        for (let j = 10; j >= 0; j--) c.lineTo(j / 10 * L, hw * sh(j / 10));
        c.closePath();
        let fill = css(GG.mixc(ph.pCol, [0, 0, 0], 1 - k));
        if (ph.pat === 1) { const g = c.createLinearGradient(0, 0, L, 0); g.addColorStop(.05, css(ph.pCol2)); g.addColorStop(.6, fill); fill = g; }
        c.fillStyle = fill; c.fill();
        c.strokeStyle = 'rgba(0,0,0,.22)'; c.lineWidth = .8; c.stroke();
        if (ph.pat === 4) { c.strokeStyle = css(ph.pCol2); c.lineWidth = Math.max(1.5, hw * .22); c.stroke(); }
        if (ph.pat === 2) { c.strokeStyle = css(ph.pCol2); c.lineWidth = Math.max(1, hw * .13); for (const q of [-.45, 0, .45]) { c.beginPath(); c.moveTo(0, 0); c.lineTo(L * .72, q * hw); c.stroke(); } }
        if (ph.pat === 3) { c.fillStyle = css(ph.pCol2); for (let j = 0; j < 5; j++) { c.beginPath(); c.arc(L * (.2 + .13 * j), hw * (((j * 7 + i) % 5) / 5 - .4) * .9, Math.max(1, hw * .13), 0, 6.3); c.fill(); } }
        c.restore();
      }
    }
    c.fillStyle = css(ph.cCol); c.beginPath(); c.arc(cx, cy, Math.max(2.5, ph.heart * sc * .85), 0, 6.3); c.fill();
    c.strokeStyle = 'rgba(0,0,0,.3)'; c.stroke();
    // feuille
    const L = 16 + ph.fSize * 55, hw = L * ph.fW, a = ph.fPos, q = a + (1 - a) * .55;
    c.save(); c.translate(7, W - 7); c.rotate(-.75);
    c.beginPath(); c.moveTo(0, 0); c.lineTo(a * L, -hw); c.lineTo(q * L, -hw * .62); c.lineTo(L, 0); c.lineTo(q * L, hw * .62); c.lineTo(a * L, hw); c.closePath();
    c.fillStyle = css(ph.fCol); c.fill(); c.strokeStyle = 'rgba(0,0,0,.35)'; c.stroke();
    c.beginPath(); c.moveTo(0, 0); c.lineTo(L, 0); c.stroke(); c.restore();
  };

  const FS = ['au repos', 'bouton qui s\'ouvre', 'fleur ouverte', 'fleur fanée', 'fruit en formation'];
  UI.inspect = function (p, s) {
    const el = $('inspect');
    if (!p) { el.style.display = 'none'; UI._ins = null; return; }
    const T = p.kind === 1, ph = s.ph, dG = GG.diff(s.dna, p.dna), dP = s.par ? GG.diff(s.dna, s.par.dna) : [];
    const part = s.depth === 0 ? (T ? 'tronc' : 'tige principale') : (s.kids.length ? (T ? 'branche' : 'tige') : (T ? 'rameau terminal' : 'tige florale')) + ' · niveau ' + s.depth;
    const meter = v => `<span class="meter"><i style="width:${Math.round(GG.c01(v) * 100)}%"></i></span>`;
    let fl = '';
    if (!s.kids.length) fl = `<br>Floraison : <b>${FS[s.fs]}</b>${s.pol ? ` · fécondée par le pollen de n°${s.polId}${s.polId === p.id ? ' (autofécondation)' : ''}` : s.fs === 2 ? ' · en attente de pollen' : ''}`;
    let h = `<div class="top"><canvas id="por" width="118" height="118"></canvas><div>
      <h2>${GG.nameOf(s.dna, p.kind)}</h2>
      <div class="meta">${T ? 'Arbre' : 'Fleur'} n°${p.id} · génération ${p.gen} · ${p.origin}<br>
      Âge <b>${fr(p.age)}</b> / ${fr(p.life)} ans · hauteur <b>${p.h < 1 ? Math.round(p.h * 100) + ' cm' : fr(p.h) + ' m'}</b>${p.dying ? ' · <b style="color:#e9a27a">mourant</b>' : ''}<br>
      ${p.mother ? `Parents : n°${p.mother} × n°${p.father}` : 'Parents inconnus'} · ${p.segs.length} tronçons, <b>${p.nMut}</b> mutation${p.nMut > 1 ? 's' : ''} somatique${p.nMut > 1 ? 's' : ''}<br>
      Santé ${meter(p.health)} &nbsp; Lumière ${meter(p.light)}</div></div></div>
      <h3>Tronçon visé — ${part}</h3>
      <div class="meta">Longueur <b>${Math.round(s.len * s.g * 100)} cm</b> · diamètre <b>${fr(s.r * 2000, 0)} mm</b> · croissance ${Math.round(s.g * 100)} %${fl}<br>
      ${dG.length ? `ADN de ce tronçon : <b style="color:var(--mut)">${dG.length} gène${dG.length > 1 ? 's' : ''} différent${dG.length > 1 ? 's' : ''}</b> de la graine` : 'ADN de ce tronçon : identique à celui de la graine'}${dP.length ? ' · ✦ = muté sur ce tronçon même' : ''}</div><div class="cols"><div class="col">`;
    let grp = '';
    GG.GENES.forEach((g, i) => {
      if (g.g !== grp) { grp = g.g; h += `<h3>${GG.GROUPS[grp]}</h3>`; }
      const a = s.dna[i * 2], b = s.dna[i * 2 + 1];
      const bar = v => { const c = GG.alleleColor(g.k, v, p.kind); return `<span class="al"><i style="width:${Math.round(6 + v * 94)}%${c ? ';background:' + css(c) : ''}"></i></span>`; };
      h += `<div class="g${dG.includes(i) ? ' mut' : ''}${dP.includes(i) ? ' new' : ''}"><span class="gn">${g.n}</span>${bar(a)}${bar(b)}<span class="gv">${GG.geneText(g.k, ph, p.kind).replace(/(\d)\.(\d)/g, '$1,$2')}</span></div>`;
      if (g.k === 'fAutomne') h += '</div><div class="col">';
    });
    el.innerHTML = h + '</div></div>'; el.style.display = 'block';
    UI.portrait($('por'), ph);
  };

  UI.stats = function (w, show) {
    const el = $('stats'); el.style.display = show ? 'block' : 'none';
    if (!show) return;
    if (!el.firstChild) el.innerHTML = '<h2>Le pré en chiffres</h2><div id="stT" class="meta"></div><canvas id="stC" width="612" height="300"></canvas>';
    $('stT').innerHTML = `${w.births} naissances · ${w.deaths} morts · ${w.nMutTotal} mutations somatiques · génération ${w.maxGen} · an ${Math.floor(w.time) + 1}`;
    const c = $('stC').getContext('2d'), H = w.hist, W = 612;
    c.clearRect(0, 0, W, 300); c.font = '11px Segoe UI'; c.fillStyle = '#b9b7a6';
    c.fillText('Populations au fil des années — fleurs (vert), arbres ×10 (brun), graines (pointillé)', 4, 12);
    if (H.length > 1) {
      const t0 = H[0][0], t1 = H[H.length - 1][0], mx = Math.max(100, ...H.map(r => Math.max(r[1], r[2] * 10, r[3] * .5)));
      const line = (k, sc, col, dash) => { c.beginPath(); c.setLineDash(dash || []); H.forEach((r, i) => { const x = (r[0] - t0) / (t1 - t0 || 1) * (W - 8) + 4, y = 168 - r[k] * sc / mx * 146; i ? c.lineTo(x, y) : c.moveTo(x, y); }); c.strokeStyle = col; c.lineWidth = 2; c.stroke(); };
      line(3, .5, 'rgba(255,255,255,.4)', [3, 4]); line(1, 1, '#9fd96b'); line(2, 10, '#c9955c');
      c.setLineDash([]); c.fillText('an ' + (Math.floor(t0) + 1), 4, 182); c.textAlign = 'right'; c.fillText('an ' + (Math.floor(t1) + 1), W - 4, 182); c.textAlign = 'left';
    }
    c.fillText('Teintes de pétales dans le pré (fleurs vivantes)', 4, 204);
    const bins = new Array(26).fill(0), iT = GG.GI.pTeinte, iS = GG.GI.pSat;
    for (const p of w.plants) if (!p.kind) { if (GG.expr(p.dna, iS) < .2) bins[25]++; else bins[Math.min(24, (GG.expr(p.dna, iT) * 25) | 0)]++; }
    const bm = Math.max(1, ...bins);
    bins.forEach((n, i) => { c.fillStyle = i === 25 ? '#f4f1e6' : css(GG.hsl(GG.petHue((i + .5) / 25), .9, .55)); const bh = n / bm * 78; c.fillRect(4 + i * 23.3, 294 - bh, 20, bh + 2); });
  };

  UI.keys = function (L) {
    const k = s => `<kbd class="k">${s}</kbd>`;
    $('keys').innerHTML = [
      [L.w + L.a + L.s + L.d, 'se déplacer'], ['Souris', 'regarder'], ['Maj', 'courir'], ['C', 's\'accroupir près des fleurs'],
      ['1–6 / molette', 'choisir un outil'], ['Clic', 'utiliser l\'outil'], ['R / F', 'ralentir / accélérer le temps'], ['P', 'pause'],
      ['G', 'vue génétique (chimères)'], ['T', 'faire tourner le soleil'], ['Tab', 'statistiques du pré'], ['H', 'aide · M : son']
    ].map(r => `<div>${k(r[0])} ${r[1]}</div>`).join('');
    $('help').innerHTML = `<h2>Jardin génétique — aide</h2><table>
      <tr><td>${L.w} ${L.a} ${L.s} ${L.d} · Maj · Espace · C</td><td>marcher · courir · sauter · s'accroupir</td></tr>
      <tr><td>🔍 Loupe</td><td>fiche du tronçon visé : son ADN propre (2 allèles par gène), ce qu'il exprime, ses mutations. <b>B</b> remonte au tronçon parent.</td></tr>
      <tr><td>✂️ Sécateur</td><td>coupe le tronçon et ce qu'il porte ; la coupe repart, avec de nouvelles copies d'ADN.</td></tr>
      <tr><td>🖌️ Pinceau</td><td>prélève le pollen d'une fleur ouverte puis le dépose sur une autre : vous choisissez les parents.</td></tr>
      <tr><td>🌰 Graines</td><td>récolte une graine (fruit mûr) ou une bouture (clone du tronçon, mutations comprises), puis sème au sol. <b>X</b> change de graine sauvage.</td></tr>
      <tr><td>💧 Arrosoir</td><td>accélère la croissance et soigne les plantes alentour.</td></tr>
      <tr><td>☢️ Mutagène</td><td>force des mutations dans l'ADN du tronçon visé ; tout ce qui en repoussera en héritera.</td></tr>
      <tr><td>G</td><td>vue génétique : chaque lignée de tronçons mutés prend sa couleur, les chimères apparaissent.</td></tr>
      <tr><td>R / F · P · T</td><td>ralentir / accélérer le temps · pause · faire tourner le soleil</td></tr>
      <tr><td>Tab · M · H</td><td>statistiques · son · cette aide</td></tr></table>
      <p class="meta" style="margin:8px 0 0;color:#b9b7a6">Hérédité : chaque graine reçoit un allèle de chaque parent pour chaque gène (méiose), avec de rares mutations. Dans une plante, chaque tronçon copie l'ADN du tronçon qui le porte — et la copie n'est pas toujours fidèle.</p>`;
  };
})(window.GG);
