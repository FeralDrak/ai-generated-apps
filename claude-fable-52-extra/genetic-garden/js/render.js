'use strict';
// Moteur de rendu WebGL2 : ombres portées, terrain, plantes par lots, herbe instanciée, ciel, particules
(function (GG) {
  const M = GG.M, SH = GG.SH, MB = GG.MB, HALF = GG.HALF;
  const NG = 200000, GL_L = 56, MAXP = 1400;

  class Renderer {
    constructor(canvas, world) {
      const gl = this.gl = canvas.getContext('webgl2', { antialias: true, powerPreference: 'high-performance' });
      if (!gl) throw new Error('WebGL2 indisponible');
      this.canvas = canvas; this.world = world;
      const mk = (v, f) => this.prog(v, f);
      this.P = { plant: mk(SH.plantV, SH.plantF), depth: mk(SH.plantV, SH.depthF), terr: mk(SH.terrV, SH.terrF), grass: mk(SH.grassV, SH.grassF), sky: mk(SH.skyV, SH.skyF), part: mk(SH.partV, SH.partF) };
      this.proj = M.create(); this.view = M.create(); this.vp = M.create(); this.ivp = M.create(); this.lvp = M.create();
      this.fov = 1.15; this.time = 0; this.geneView = false; this.qh = 0; this.planes = new Float32Array(24);
      this.scr = new Uint8Array(1 << 21); this.scrI = new Uint32Array(1 << 19);
      this.chunks = []; for (let i = 0; i < 100; i++) { const b = this.batch(); b.cx = (i % 10) * 10 - 45; b.cz = ((i / 10) | 0) * 10 - 45; b.cy = 0; b.r = 9; b.plants = []; this.chunks.push(b); }
      this.trees = []; this.bugB = this.batch(); this.hlB = this.batch(); this.hlOn = false;
      this.initTerrain(); this.initGrass(); this.initMisc(); this.initShadow(); this.initFence();
    }
    prog(vs, fs) {
      const gl = this.gl, p = gl.createProgram();
      for (const [t, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
        const s = gl.createShader(t); gl.shaderSource(s, src); gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error('Shader : ' + gl.getShaderInfoLog(s));
        gl.attachShader(p, s);
      }
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('Programme : ' + gl.getProgramInfoLog(p));
      return { p, u: {} };
    }
    u(pr, n) { let l = pr.u[n]; if (l === undefined) l = pr.u[n] = this.gl.getUniformLocation(pr.p, n); return l; }
    batch() {
      const gl = this.gl, vao = gl.createVertexArray(), vbo = gl.createBuffer(), ibo = gl.createBuffer(), S = MB.STR;
      gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, vbo); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, S, 0);
      gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.BYTE, true, S, 12);
      gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 4, gl.UNSIGNED_BYTE, true, S, 16);
      gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 4, gl.UNSIGNED_BYTE, true, S, 20);
      gl.enableVertexAttribArray(4); gl.vertexAttribPointer(4, 4, gl.UNSIGNED_BYTE, true, S, 24);
      gl.bindVertexArray(null);
      return { vao, vbo, ibo, n: 0, dirty: false, cx: 0, cy: 0, cz: 0, r: 1e9 };
    }
    upload(b, mv, mi, usage) {
      const gl = this.gl; gl.bindVertexArray(b.vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, b.vbo); gl.bufferData(gl.ARRAY_BUFFER, mv, usage || gl.DYNAMIC_DRAW);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mi, usage || gl.DYNAMIC_DRAW);
      b.n = mi.length; gl.bindVertexArray(null);
    }
    initTerrain() {
      const gl = this.gl, w = this.world, N = GG.TN, E = GG.TEXT, st = 2 * E / (N - 1);
      const v = new Float32Array(N * N * 6), idx = new Uint32Array((N - 1) * (N - 1) * 6), h = w.hm;
      for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
        const o = (j * N + i) * 6, hx = h[j * N + Math.min(N - 1, i + 1)] - h[j * N + Math.max(0, i - 1)], hz = h[Math.min(N - 1, j + 1) * N + i] - h[Math.max(0, j - 1) * N + i];
        const l = 1 / Math.hypot(hx, 2 * st, hz);
        v[o] = -E + i * st; v[o + 1] = h[j * N + i]; v[o + 2] = -E + j * st; v[o + 3] = -hx * l; v[o + 4] = 2 * st * l; v[o + 5] = -hz * l;
      }
      let k = 0;
      for (let j = 0; j < N - 1; j++) for (let i = 0; i < N - 1; i++) { const a = j * N + i; idx[k++] = a; idx[k++] = a + N; idx[k++] = a + 1; idx[k++] = a + 1; idx[k++] = a + N; idx[k++] = a + N + 1; }
      this.terrVao = gl.createVertexArray(); gl.bindVertexArray(this.terrVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, v, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0);
      gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);
      this.terrN = idx.length; gl.bindVertexArray(null);
      this.hmTex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, this.hmTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, N, N, 0, gl.RED, gl.FLOAT, h);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    }
    initGrass() {
      const gl = this.gl, inst = new Float32Array(NG * 4);
      for (let i = 0; i < inst.length; i++) inst[i] = Math.random();
      this.grassVao = gl.createVertexArray(); gl.bindVertexArray(this.grassVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, 0, 1, 0, -1, .5, 1, .5, 0, 1]), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, inst, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 0, 0); gl.vertexAttribDivisor(1, 1);
      gl.bindVertexArray(null);
    }
    initMisc() {
      const gl = this.gl;
      this.skyVao = gl.createVertexArray(); gl.bindVertexArray(this.skyVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      this.pData = new Float32Array(MAXP * 9);
      this.partVao = gl.createVertexArray(); gl.bindVertexArray(this.partVao);
      this.partBuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this.partBuf); gl.bufferData(gl.ARRAY_BUFFER, this.pData.byteLength, gl.DYNAMIC_DRAW);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 36, 0);
      gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 36, 12);
      gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 36, 20);
      gl.bindVertexArray(null);
    }
    initShadow() {
      const gl = this.gl, S = this.SM = gl.getParameter(gl.MAX_TEXTURE_SIZE) >= 4096 ? 4096 : 2048;
      this.shTex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, this.shTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24, S, S, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
      this.shFbo = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, this.shFbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.shTex, 0);
      gl.drawBuffers([gl.NONE]); gl.readBuffer(gl.NONE); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }
    initFence() {            // clôture de bois autour de l'hectare
      const w = this.world, H = HALF + .6, st = 2.5, pts = [];
      for (let x = -H; x < H; x += st) pts.push([x, -H]); for (let z = -H; z < H; z += st) pts.push([H, z]);
      for (let x = H; x > -H; x -= st) pts.push([x, H]); for (let z = H; z > -H; z -= st) pts.push([-H, z]);
      MB.begin(0, 0); MB.C2([0, 0, 0]);
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i], b = pts[(i + 1) % pts.length], ya = w.heightAt(a[0], a[1]), yb = w.heightAt(b[0], b[1]), t = ((i * 37) % 9) / 9;
        MB.C1([112 + t * 30, 86 + t * 22, 58 + t * 14], 0);
        MB.box(a[0] - .06, ya - .2, a[1] - .06, a[0] + .06, ya + 1.12 + t * .08, a[1] + .06);
        const dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz), nx = -dz / l * .025, nz = dx / l * .025;
        for (const hh of [.45, .9]) {
          const i0 = MB.V(a[0] - nx, ya + hh + .05, a[1] - nz, 0, 1, 0, 0, 0, 0); MB.V(a[0] + nx, ya + hh + .05, a[1] + nz, 0, 1, 0, 0, 0, 0);
          MB.V(b[0] + nx, yb + hh + .05, b[1] + nz, 0, 1, 0, 0, 0, 0); MB.V(b[0] - nx, yb + hh + .05, b[1] - nz, 0, 1, 0, 0, 0, 0);
          MB.tri(i0, i0 + 1, i0 + 2); MB.tri(i0, i0 + 2, i0 + 3);
          for (const sg of [-1, 1]) {
            const j0 = MB.V(a[0] + nx * sg, ya + hh + .05, a[1] + nz * sg, nx * 40 * sg, 0, nz * 40 * sg, 0, 0, 0); MB.V(b[0] + nx * sg, yb + hh + .05, b[1] + nz * sg, nx * 40 * sg, 0, nz * 40 * sg, 0, 0, 0);
            MB.V(b[0] + nx * sg, yb + hh - .05, b[1] + nz * sg, nx * 40 * sg, 0, nz * 40 * sg, 0, 0, 0); MB.V(a[0] + nx * sg, ya + hh - .05, a[1] + nz * sg, nx * 40 * sg, 0, nz * 40 * sg, 0, 0, 0);
            MB.tri(j0, j0 + 1, j0 + 2); MB.tri(j0, j0 + 2, j0 + 3);
          }
        }
      }
      const m = MB.end(); this.fenceB = this.batch(); this.upload(this.fenceB, m.mv, m.mi, this.gl.STATIC_DRAW);
    }

    // reconstruit les maillages des plantes modifiées, dans la limite d'un budget de temps
    process(f, budget) {
      const w = this.world, gl = this.gl, t0 = performance.now(), Q = w.dirtyQ;
      for (const p of w.removed) {
        if (!p.batch) continue;
        if (p.kind) { const i = this.trees.indexOf(p.batch); if (i >= 0) this.trees.splice(i, 1); gl.deleteBuffer(p.batch.vbo); gl.deleteBuffer(p.batch.ibo); gl.deleteVertexArray(p.batch.vao); }
        else { const a = p.batch.plants, i = a.indexOf(p); if (i >= 0) a.splice(i, 1); p.batch.dirty = true; }
        p.batch = null;
      }
      w.removed.length = 0;
      let built = 0;
      while (this.qh < Q.length && (performance.now() - t0 < budget || built < 2)) {
        const p = Q[this.qh++]; p.queued = false;
        if (p.gone) continue;
        GG.buildMesh(p, f, this.geneView); built++;
        if (p.kind) {
          if (!p.batch) { p.batch = this.batch(); this.trees.push(p.batch); }
          const b = p.batch; b.cx = p.x; b.cy = p.y + p.h * .5; b.cz = p.z; b.r = Math.max(p.h * .5, p.rad) + 1.5;
          this.upload(b, p.mv, p.mi);
        } else {
          if (!p.batch) { const ci = GG.clamp(((p.x + HALF) / 10) | 0, 0, 9), cj = GG.clamp(((p.z + HALF) / 10) | 0, 0, 9); p.batch = this.chunks[cj * 10 + ci]; p.batch.plants.push(p); p.batch.cy = p.y; }
          p.batch.dirty = true;
        }
      }
      if (this.qh >= Q.length) { Q.length = 0; this.qh = 0; } else if (this.qh > 1500) { Q.splice(0, this.qh); this.qh = 0; }
      for (const b of this.chunks) if (b.dirty) {
        b.dirty = false; let nb = 0, nI = 0;
        for (const p of b.plants) if (p.mv) { nb += p.mv.length; nI += p.mi.length; }
        if (nb > this.scr.length) this.scr = new Uint8Array(nb * 2); if (nI > this.scrI.length) this.scrI = new Uint32Array(nI * 2);
        let ob = 0, oi = 0, hm = 0;
        for (const p of b.plants) if (p.mv) {
          this.scr.set(p.mv, ob); const base = ob / MB.STR, mi = p.mi, S = this.scrI;
          for (let k = 0; k < mi.length; k++) S[oi + k] = mi[k] + base;
          ob += p.mv.length; oi += mi.length; if (p.h > hm) hm = p.h;
        }
        b.r = 8.5 + hm;
        this.upload(b, this.scr.subarray(0, ob), this.scrI.subarray(0, oi));
      }
      return this.qh < Q.length ? Q.length - this.qh : 0;
    }
    markAll() { for (const p of this.world.plants) if (!p.queued) { p.queued = true; this.world.dirtyQ.push(p); } }
    setHighlight(p, s, col) { if (!p) { this.hlOn = false; return; } const m = MB.highlight(p, s, col); this.upload(this.hlB, m.mv, m.mi); this.hlOn = m.ni > 0; }

    visible(b) {
      const P = this.planes;
      for (let i = 0; i < 24; i += 4) if (P[i] * b.cx + P[i + 1] * b.cy + P[i + 2] * b.cz + P[i + 3] < -b.r) return false;
      return true;
    }
    common(pr, e) {
      const gl = this.gl, u = n => this.u(pr, n); gl.useProgram(pr.p);
      gl.uniformMatrix4fv(u('u_vp'), false, this.vp); gl.uniformMatrix4fv(u('u_svp'), false, this.lvp);
      gl.uniform3fv(u('u_sun'), e.light); gl.uniform3fv(u('u_sunCol'), e.sunCol); gl.uniform3fv(u('u_ambS'), e.ambS); gl.uniform3fv(u('u_ambG'), e.ambG);
      gl.uniform3fv(u('u_fogCol'), e.fogCol); gl.uniform3fv(u('u_cam'), this.cam); gl.uniform1f(u('u_fog'), e.fog);
      gl.uniform1f(u('u_shStr'), e.shStr); gl.uniform1f(u('u_shTx'), .8 / this.SM); gl.uniform1f(u('u_time'), this.time);
      gl.uniform3fv(u('u_wind'), e.wind); gl.uniform1i(u('u_sh'), 0);
      gl.uniform3fv(u('u_g1'), e.g1); gl.uniform3fv(u('u_g2'), e.g2); gl.uniform3fv(u('u_tip'), e.tip);
    }
    drawBatches(all) {
      const gl = this.gl, T = gl.TRIANGLES, U = gl.UNSIGNED_INT; let n = 0;
      const d = b => { if (b.n && (all || this.visible(b))) { gl.bindVertexArray(b.vao); gl.drawElements(T, b.n, U, 0); n++; } };
      for (const b of this.trees) d(b); for (const b of this.chunks) d(b); d(this.fenceB);
      return n;
    }
    buildBugs(bugs) {
      MB.begin(0, 0);
      for (const b of bugs) {
        const fx = b.hx, fz = b.hz, rx = fz, rz = -fx, a = (Math.sin(this.time * 30 + b.ph * 7) * .95 + .45) * b.flap + (1 - b.flap) * (1.1 + Math.sin(this.time * 3 + b.ph) * .25);
        const ca = Math.cos(a), sa = Math.sin(a);
        MB.C1(b.c1, 10 + b.pat); MB.C2(b.c2);
        for (const sg of [-1, 1]) {
          const wx = rx * ca * sg, wy = sa, wz = rz * ca * sg, nx = -wy * sg * fz, ny = ca, nz = wy * sg * fx;
          const i = MB.V(b.x + fx * .026, b.y, b.z + fz * .026, nx, ny, nz, .5, 0, 0); MB.V(b.x - fx * .022, b.y, b.z - fz * .022, nx, ny, nz, .5, 0, 0);
          MB.V(b.x + fx * .048 + wx * .072, b.y + wy * .072, b.z + fz * .048 + wz * .072, nx, ny, nz, 0, 1, 0);
          MB.V(b.x - fx * .038 + wx * .054, b.y + wy * .054, b.z - fz * .038 + wz * .054, nx, ny, nz, 1, 1, 0);
          MB.tri(i, i + 1, i + 2); MB.tri(i + 1, i + 3, i + 2);
        }
      }
      const m = MB.view(); this.upload(this.bugB, m.mv, m.mi);
    }

    draw(cam, yaw, pitch, e, dt) {
      const gl = this.gl, c = this.canvas, w = this.world;
      this.time += dt; this.cam = cam;
      const cp = Math.cos(pitch), dir = [Math.sin(yaw) * cp, Math.sin(pitch), -Math.cos(yaw) * cp];
      M.perspective(this.proj, this.fov, c.width / c.height, .06, 700);
      M.lookAt(this.view, cam, [cam[0] + dir[0], cam[1] + dir[1], cam[2] + dir[2]], [0, 1, 0]);
      M.mul(this.vp, this.proj, this.view); M.invert(this.ivp, this.vp);
      const m = this.vp, P = this.planes, rows = [[1, 0], [-1, 0], [1, 1], [-1, 1], [1, 2], [-1, 2]];
      for (let i = 0; i < 6; i++) {
        const s = rows[i][0], r = rows[i][1]; let a = m[3] + s * m[r], b = m[7] + s * m[4 + r], cc = m[11] + s * m[8 + r], d = m[15] + s * m[12 + r];
        const l = 1 / Math.hypot(a, b, cc); P[i * 4] = a * l; P[i * 4 + 1] = b * l; P[i * 4 + 2] = cc * l; P[i * 4 + 3] = d * l;
      }
      const L = e.light, lv = M.create(), lp = M.create();
      M.lookAt(lv, [L[0] * 220, 2 + L[1] * 220, L[2] * 220], [0, 2, 0], [0, 1, 0]);
      M.ortho(lp, -82, 82, -82, 82, 90, 350); M.mul(this.lvp, lp, lv);
      this.buildBugs(w.bugs);
      gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND); gl.depthMask(true);
      // 1. carte d'ombres vue du soleil (ou de la lune)
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.shFbo); gl.viewport(0, 0, this.SM, this.SM); gl.clear(gl.DEPTH_BUFFER_BIT);
      if (e.shStr > .02) {
        const pd = this.P.depth; gl.useProgram(pd.p);
        gl.uniformMatrix4fv(this.u(pd, 'u_vp'), false, this.lvp); gl.uniform1f(this.u(pd, 'u_time'), this.time); gl.uniform3fv(this.u(pd, 'u_wind'), e.wind);
        this.drawBatches(true);
      }
      // 2. scène
      gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, c.width, c.height);
      gl.clearColor(e.fogCol[0], e.fogCol[1], e.fogCol[2], 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.shTex);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.hmTex);
      this.common(this.P.terr, e); gl.bindVertexArray(this.terrVao); gl.drawElements(gl.TRIANGLES, this.terrN, gl.UNSIGNED_INT, 0);
      this.common(this.P.plant, e); this.nDraw = this.drawBatches(false);
      if (this.bugB.n) { gl.bindVertexArray(this.bugB.vao); gl.drawElements(gl.TRIANGLES, this.bugB.n, gl.UNSIGNED_INT, 0); }
      const pg = this.P.grass; this.common(pg, e);
      gl.uniform1i(this.u(pg, 'u_hm'), 1); gl.uniform1f(this.u(pg, 'u_L'), GL_L); gl.uniform1f(this.u(pg, 'u_gh'), e.gh);
      gl.uniform2f(this.u(pg, 'u_hmS'), GG.TEXT, (GG.TN - 1) / GG.TN);
      gl.bindVertexArray(this.grassVao); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 5, NG);
      gl.uniform1f(this.u(pg, 'u_L'), 20); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 5, 170000);
      const ps = this.P.sky; gl.useProgram(ps.p);
      gl.uniformMatrix4fv(this.u(ps, 'u_ivp'), false, this.ivp); gl.uniform3fv(this.u(ps, 'u_cam'), cam);
      gl.uniform3fv(this.u(ps, 'u_zen'), e.zen); gl.uniform3fv(this.u(ps, 'u_hor'), e.hor); gl.uniform3fv(this.u(ps, 'u_sunD'), e.sunD);
      gl.uniform3fv(this.u(ps, 'u_sunC'), e.sunC); gl.uniform3fv(this.u(ps, 'u_cloud'), e.cloud); gl.uniform3fv(this.u(ps, 'u_fogCol'), e.fogCol);
      gl.uniform1f(this.u(ps, 'u_night'), e.night); gl.uniform1f(this.u(ps, 'u_time'), this.time); gl.uniform1f(this.u(ps, 'u_cov'), e.cov);
      gl.bindVertexArray(this.skyVao); gl.drawArrays(gl.TRIANGLES, 0, 3);
      // 3. surbrillance + particules (transparence)
      gl.enable(gl.BLEND); gl.depthMask(false);
      if (this.hlOn) { gl.blendFunc(gl.ONE, gl.ONE); this.common(this.P.plant, e); gl.bindVertexArray(this.hlB.vao); gl.drawElements(gl.TRIANGLES, this.hlB.n, gl.UNSIGNED_INT, 0); }
      const parts = GG.parts, D = this.pData, n = Math.min(parts.length, MAXP);
      if (n) {
        const lit = .35 + .65 * e.day;
        for (let i = 0; i < n; i++) {
          const p = parts[i], T = p.T, o = i * 9, add = T.add || 0;
          let a = Math.min(1, p.life / .5, (p.max - p.life) / .25); if (T === undefined) a = 0;
          if (add && T.life > 5) a *= .35 + .65 * Math.max(0, Math.sin(p.life * 2.2 + p.sd));
          const k = add ? 1 : lit;
          D[o] = p.x; D[o + 1] = p.y; D[o + 2] = p.z; D[o + 3] = T.size; D[o + 4] = add; D[o + 5] = p.r * k; D[o + 6] = p.g * k; D[o + 7] = p.b * k; D[o + 8] = a;
        }
        const pp = this.P.part; gl.useProgram(pp.p); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        gl.uniformMatrix4fv(this.u(pp, 'u_vp'), false, this.vp); gl.uniform1f(this.u(pp, 'u_px'), c.height / (2 * Math.tan(this.fov / 2)));
        gl.bindVertexArray(this.partVao); gl.bindBuffer(gl.ARRAY_BUFFER, this.partBuf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, D, 0, n * 9);
        gl.drawArrays(gl.POINTS, 0, n);
      }
      gl.depthMask(true); gl.disable(gl.BLEND); gl.bindVertexArray(null);
    }
  }
  GG.Renderer = Renderer;
})(window.GG);
