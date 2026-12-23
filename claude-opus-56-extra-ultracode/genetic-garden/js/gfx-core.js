/* Genetic Garden — socle de rendu : moteur, uniforms partagés, éclairage GLSL commun, ombres en deux cascades,
   texture des phénotypes (le GPU lit l'ADN exprimé de chaque plante) et post-traitement. */
'use strict';
(function (GG) {
  const T = THREE, { CFG } = GG;

  const QUALITIES = {
    basse:   { name: 'basse',   pr: 0.8,  msaa: 0, shA: 1024, shB: 1024, shBEvery: 8, grass: 0.35, leaves: 0.5, lod: 0.6, post: 1 },
    moyenne: { name: 'moyenne', pr: 1.0,  msaa: 2, shA: 1536, shB: 1536, shBEvery: 6, grass: 0.6,  leaves: 0.75, lod: 0.8, post: 2 },
    haute:   { name: 'haute',   pr: 1.0,  msaa: 4, shA: 2048, shB: 2048, shBEvery: 4, grass: 1.0,  leaves: 1.0, lod: 1.0, post: 2 },
    ultra:   { name: 'ultra',   pr: 1.5,  msaa: 4, shA: 3072, shB: 3072, shBEvery: 3, grass: 1.5,  leaves: 1.25, lod: 1.4, post: 2 },
  };

  /* ---------- GLSL commun à tous les matériaux (sommets et fragments) ---------- */
  const COMMON = /* glsl */`
#define PI 3.14159265359
uniform float uTime, uDt, uYear, uNight, uWet, uSnow, uGene, uFogDen;
uniform vec3 uSunDir, uSunCol, uSkyCol, uGroundCol, uFogCol, uFogSun, uCam;
uniform vec4 uWind;                 // xy : direction, z : force 0..1, w : distance parcourue par le vent
uniform vec2 uWindOff;              // déplacement cumulé du vent (m) : reste continu quand la direction tourne
uniform highp sampler2D uPheno;     // une ligne par génome, 16 texels (voir GG.packPhenotype)
uniform sampler2D uNoise;           // 256x256 répétable : r = bruit doux, g = fbm, b = cellules, a = bruit blanc
uniform sampler2D uHeightTex;       // hauteur du sol, 128 m centrés sur le pré
uniform highp sampler2DShadow uShA, uShB;
uniform mat4 uShMA, uShMB;
uniform vec4 uShP;                  // 1/taille A, 1/taille B, force, (libre)

float ggHash(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
float ggHash1(float n){ return fract(sin(n*12.9898)*43758.5453); }
vec3 ggHash3(float n){ return fract(sin(vec3(n,n+1.7,n+3.1)*vec3(12.9898,78.233,37.719))*43758.5453); }
vec4 ggNoise(vec2 uv){ return textureLod(uNoise, uv, 0.0); }
vec4 ggPheno(float row, int i){ return texelFetch(uPheno, ivec2(i, int(row+0.5)), 0); }
float ggHeight(vec2 xz){ return textureLod(uHeightTex, xz/128.0+0.5, 0.0).r; }
mat2 ggRot(float a){ float c=cos(a), s=sin(a); return mat2(c,-s,s,c); }
// ouverture des fleurs d'un arbre selon la date (même courbe que GG.bloomCurve)
float ggBloom(float y, float date, float len){ return smoothstep(date,date+len*0.28,y)*(1.0-smoothstep(date+len*0.72,date+len,y)); }

// rafales qui traversent le pré, 0..1 environ
float ggGust(vec2 xz){ float g=ggNoise((xz-uWindOff)*0.0085).r; return uWind.z*(0.3+1.5*g*g); }
// déplacement dû au vent en un point du monde ; flex = amplitude en mètres à pleine force, ph = phase propre
vec3 ggSway(vec3 wp, float flex, float ph){
  float g=ggGust(wp.xz), q=dot(wp.xz,uWind.xy)*0.45;
  float o=sin(uTime*1.55+ph-q)*0.5+sin(uTime*3.1+ph*1.7-q*1.6)*0.22;
  vec2 side=vec2(-uWind.y,uWind.x);
  vec2 d=uWind.xy*(0.75+o)+side*sin(uTime*2.1+ph*2.3)*0.28;
  float a=g*flex; return vec3(d.x*a, -0.22*a*(0.75+o), d.y*a);
}
`;
  const LIGHT = /* glsl */`
const vec2 GG_DISK[8]=vec2[8](vec2(-.326,-.406),vec2(-.840,-.074),vec2(-.696,.457),vec2(-.203,.621),vec2(.962,-.195),vec2(.473,-.480),vec2(.519,.767),vec2(.185,-.893));
float ggIGN(vec2 p){ return fract(52.9829189*fract(dot(p,vec2(0.06711056,0.00583715)))); }
// 1 = plein soleil, 0 = ombre
float ggShadow(vec3 wp, vec3 N){
  float nl=clamp(dot(N,uSunDir),0.0,1.0);
  vec3 a=(uShMA*vec4(wp+N*(0.012+0.03*(1.0-nl)),1.0)).xyz;
  float ang=ggIGN(gl_FragCoord.xy)*6.2831853; mat2 R=ggRot(ang);
  vec2 e=abs(a.xy-0.5); float inA=1.0-smoothstep(0.42,0.49,max(e.x,e.y));
  float s=0.0;
  if(inA>0.0){ float k=1.7*uShP.x, z=a.z-0.00035; float sA=0.0; for(int i=0;i<8;i++) sA+=texture(uShA,vec3(a.xy+R*GG_DISK[i]*k,z)); s+=sA*0.125*inA; }
  if(inA<1.0){ vec3 b=(uShMB*vec4(wp+N*0.09,1.0)).xyz; float k=1.35*uShP.y, z=b.z-0.0011; float sB=0.0;
    vec2 f=abs(b.xy-0.5); if(max(f.x,f.y)<0.499&&b.z<1.0){ for(int i=0;i<4;i++) sB+=texture(uShB,vec3(b.xy+R*GG_DISK[i*2]*k,z)); sB*=0.25; } else sB=1.0;
    s+=sB*(1.0-inA); }
  return mix(1.0,s,uShP.z);
}
// ombre mouvante des nuages
float ggClouds(vec2 xz){ float n=ggNoise(xz*0.0021-uWindOff*0.0016).g; return 1.0-uShP.w*smoothstep(0.45,0.72,n); }
/* éclairage commun, en HDR linéaire.
   alb albédo, N normale, V vers l'œil, trans/transCol lumière traversante (feuilles, pétales), ao 0..1, gloss 0..1 */
vec3 ggLight(vec3 alb, vec3 N, vec3 V, vec3 wp, float trans, vec3 transCol, float ao, float gloss){
  float sh=ggShadow(wp,N)*ggClouds(wp.xz), nl=dot(N,uSunDir);
  float dif=max((nl+0.12)/1.12,0.0), back=max((-nl+0.2)/1.2,0.0), thru=pow(max(dot(V,-uSunDir),0.0),5.0);
  vec3 amb=mix(uGroundCol,uSkyCol,N.y*0.5+0.5)*ao;
  vec3 c=alb*(uSunCol*dif*sh+amb);
  c+=transCol*trans*(uSunCol*sh*(back*0.62+thru*0.75)+amb*0.22);
  if(gloss>0.0){ vec3 H=normalize(V+uSunDir); float p=mix(12.0,140.0,gloss), f=0.04+0.5*pow(1.0-max(dot(N,V),0.0),5.0);
    c+=(uSunCol*sh*pow(max(dot(N,H),0.0),p)*(p+8.0)*0.02*max(nl,0.0)+uSkyCol*0.6*ao)*f*gloss; }
  return c;
}
vec3 ggFog(vec3 c, vec3 wp){
  vec3 d=wp-cameraPosition; float L=length(d); d/=max(L,1e-4);
  float h=exp(-max(wp.y+1.0,0.0)*0.06), f=1.0-exp(-L*uFogDen*mix(0.55,1.6,h));
  float s=pow(max(dot(d,uSunDir),0.0),8.0);
  return mix(c,mix(uFogCol,uFogSun,s),clamp(f,0.0,1.0));
}
// sortie finale d'un élément de décor ; la vision ADN éteint le décor
vec4 ggFinish(vec3 c, vec3 wp){
  if(uGene>0.0){ float l=dot(c,vec3(0.3,0.6,0.1)); c=mix(c,vec3(0.035,0.055,0.085)*(0.25+l*1.6),uGene*0.93); }
  return vec4(ggFog(c,wp),1.0);
}
// sortie finale d'une plante : la vision ADN la colore selon son génome (id = texel 14 du phénotype) ; hi = surbrillance 0..1
vec4 ggFinishPlant(vec3 c, vec3 wp, vec3 id, float hi){
  if(uGene>0.0){ float l=dot(c,vec3(0.3,0.6,0.1)); c=mix(c,id*(0.16+1.15*sqrt(max(l,0.0)))*(0.55+0.45*(1.0-uNight)),uGene*0.96); }
  c=ggFog(c,wp);
  c+=hi*(0.10+0.05*sin(uTime*4.0))*vec3(1.0,0.92,0.62)*(1.0-0.75*uNight);
  return vec4(c,1.0);
}
`;

  /* ---------- texture des phénotypes ---------- */
  class PhenoTexture {
    constructor() {
      const w = CFG.PHENO_W, h = CFG.PHENO_ROWS;
      this.data = new Float32Array(w * h * 4); this.free = []; for (let i = h - 1; i >= 1; i--) this.free.push(i); this.data.fill(0.3, 0, 64);     // ligne 0 : repli neutre si la table déborde
      this.tex = new T.DataTexture(this.data, w, h, T.RGBAFormat, T.FloatType);
      this.tex.minFilter = this.tex.magFilter = T.NearestFilter; this.tex.generateMipmaps = false; this.tex.needsUpdate = true; this.dirty = false;
    }
    // réserve (ou partage) une ligne pour ce génome ; à rendre par release()
    acquire(g) {
      if (g.rowRefs++ > 0) return g.row;
      g.row = this.free.length ? this.free.pop() : 0;
      GG.packPhenotype(g, this.data, g.row * 64);
      if (this.tex.updateRanges.length < 400) this.tex.addUpdateRange(g.row * 64, 64); else { this.tex.clearUpdateRanges(); this.full = true; }
      if (this.full) this.tex.clearUpdateRanges();
      this.dirty = true; return g.row;
    }
    release(g) { if (g.rowRefs > 0 && --g.rowRefs === 0) { if (g.row > 0) this.free.push(g.row); g.row = -1; } }
    flush() { if (this.dirty) { this.tex.needsUpdate = true; this.dirty = false; this.full = false; } }
  }

  /* ---------- le moteur ---------- */
  class Gfx {
    constructor(canvas) {
      this.canvas = canvas;
      const r = this.renderer = new T.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance', stencil: false });
      r.outputColorSpace = T.LinearSRGBColorSpace; r.toneMapping = T.NoToneMapping; r.autoClear = false; r.info.autoReset = false;
      r.setClearColor(0x000000, 1); T.ColorManagement.enabled = false;
      this.scene = new T.Scene(); this.scene.matrixWorldAutoUpdate = true;
      this.camera = new T.PerspectiveCamera(66, 1, 0.045, 1400);
      this.pheno = new PhenoTexture();
      this.quality = Object.assign({}, QUALITIES.haute); this.QUALITIES = QUALITIES;
      this.casters = []; this.frame = 0; this.time = 0; this.width = 1; this.height = 1;
      this.exposure = 1; this.shaft = 0.5;                       // réglés par le ciel
      this.dof = { on: false, focus: 3, strength: 1 };           // mode photo
      this.grade = { saturation: 1.08, contrast: 1.06, vignette: 0.28, bloom: 0.09 };
      this.fade = 1;                                             // 1 = noir complet (fondu), 0 = image
      this._noise(); this._height();
      const v3 = (x, y, z) => ({ value: new T.Vector3(x, y, z) }), f = x => ({ value: x });
      const mkShadow = () => { const t = new T.DepthTexture(4, 4, T.FloatType); t.compareFunction = T.LessEqualCompare; return t; };
      // uniforms partagés PAR RÉFÉRENCE : les écrire une fois suffit pour tous les matériaux
      this.u = {
        uTime: f(0), uDt: f(0.016), uYear: f(0.15), uNight: f(0), uWet: f(0), uSnow: f(0), uGene: f(0), uFogDen: f(0.0022),
        uSunDir: v3(0.45, 0.72, 0.52), uSunCol: v3(3.1, 2.85, 2.4), uSkyCol: v3(0.42, 0.56, 0.78), uGroundCol: v3(0.2, 0.22, 0.13),
        uFogCol: v3(0.55, 0.68, 0.82), uFogSun: v3(1.0, 0.86, 0.66), uCam: v3(0, 0, 0), uWind: { value: new T.Vector4(0.8, 0.6, 0.35, 0) }, uWindOff: { value: new T.Vector2() },
        uPheno: { value: this.pheno.tex }, uNoise: { value: this.noiseTex }, uHeightTex: { value: this.heightTex },
        uShA: { value: mkShadow() }, uShB: { value: mkShadow() }, uShMA: { value: new T.Matrix4() }, uShMB: { value: new T.Matrix4() }, uShP: { value: new T.Vector4(1 / 2048, 1 / 2048, 1, 0.35) },
      };
      this.u.uSunDir.value.normalize();
      this._shadows(); this._post(); this.resize();
    }

    /* Fabrique un ShaderMaterial relié aux uniforms communs.
       o = { vertex, fragment, uniforms, side, transparent, depthWrite, blending, alphaToCoverage, defines, light:true }
       vertex et fragment sont les corps complets (déclarations + main) ; le GLSL commun est ajouté devant. */
    material(o) {
      return new T.ShaderMaterial({
        uniforms: Object.assign({}, this.u, o.uniforms || {}), defines: Object.assign({}, o.defines || {}),
        vertexShader: COMMON + o.vertex, fragmentShader: COMMON + (o.light === false ? '' : LIGHT) + o.fragment,
        side: o.side === undefined ? T.FrontSide : o.side, transparent: !!o.transparent, depthWrite: o.depthWrite === undefined ? !o.transparent : o.depthWrite,
        depthTest: o.depthTest === undefined ? true : o.depthTest, blending: o.blending || T.NormalBlending, alphaToCoverage: !!o.alphaToCoverage,
      });
    }
    /* Version « ombre » d'un matériau : même shader de sommets compilé avec DEPTH défini.
       fragment : corps optionnel (pour discard) ; par défaut, rien. Les uniforms propres sont partagés. */
    depthMaterial(mat, fragment, side) {
      return new T.ShaderMaterial({
        uniforms: mat.uniforms, defines: Object.assign({ DEPTH: 1 }, mat.defines), vertexShader: mat.vertexShader,
        fragmentShader: COMMON + (fragment || 'void main(){ gl_FragColor=vec4(1.0); }'), side: side === undefined ? T.DoubleSide : side,
      });
    }
    /* Déclare un objet qui projette une ombre. cascades : 1 = proche (18 m), 2 = tout le pré, 3 = les deux */
    addCaster(mesh, depthMat, cascades) {
      const c = cascades === undefined ? 3 : cascades; if (c & 1) mesh.layers.enable(1); if (c & 2) mesh.layers.enable(2);
      const e = { mesh, depthMat, mat: null }; this.casters.push(e); return e;
    }
    removeCaster(mesh) { const i = this.casters.findIndex(c => c.mesh === mesh); if (i >= 0) this.casters.splice(i, 1); }

    setQuality(name) {
      Object.assign(this.quality, QUALITIES[name] || QUALITIES.haute);
      const q = this.quality; for (const [k, s] of [['A', q.shA], ['B', q.shB]]) { const t = this['sh' + k]; if (t.width !== s) { t.setSize(s, s); } }
      this.u.uShP.value.x = 1 / q.shA; this.u.uShP.value.y = 1 / q.shB; this.frame = 0;
      this.resize(true); GG.emit('quality', q);
    }

    /* ---------- textures de service ---------- */
    _noise() {
      const n = 256, d = new Uint8Array(n * n * 4), r = new GG.RNG(9137);
      const layer = (cells) => { const g = new Float32Array(cells * cells); for (let i = 0; i < g.length; i++) g[i] = r.next(); return (x, y) => { x *= cells / n; y *= cells / n; const ix = Math.floor(x), iy = Math.floor(y); let fx = x - ix, fy = y - iy; fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy); const at = (a, b) => g[((b + cells) % cells) * cells + ((a + cells) % cells)]; return (at(ix, iy) * (1 - fx) + at(ix + 1, iy) * fx) * (1 - fy) + (at(ix, iy + 1) * (1 - fx) + at(ix + 1, iy + 1) * fx) * fy; }; };
      const L = [4, 8, 16, 32, 64, 128].map(layer), pts = []; for (let i = 0; i < 196; i++) pts.push([r.next() * n, r.next() * n]);
      const B = 16, grid = Array.from({ length: B * B }, () => []); pts.forEach(p => grid[Math.floor(p[1] / n * B) * B + Math.floor(p[0] / n * B)].push(p));
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
        const o = (y * n + x) * 4; let f = 0, a = 0.5, s = 0; for (const l of L) { f += l(x, y) * a; s += a; a *= 0.5; }
        let m = 1e9; const cx = Math.floor(x / n * B), cy = Math.floor(y / n * B);
        for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) for (const p of grid[((cy + j + B) % B) * B + ((cx + i + B) % B)]) { let dx = Math.abs(p[0] - x), dy = Math.abs(p[1] - y); dx = Math.min(dx, n - dx); dy = Math.min(dy, n - dy); m = Math.min(m, dx * dx + dy * dy); }
        const lo = L[0](x, y) * 0.5 + L[1](x, y) * 0.35 + L[2](x, y) * 0.15;
        d[o] = GG.clamp01((lo - 0.5) * 1.5 + 0.5) * 255; d[o + 1] = GG.clamp01((f / s - 0.5) * 1.8 + 0.5) * 255; d[o + 2] = Math.min(1, Math.sqrt(m) / 18) * 255; d[o + 3] = r.next() * 255;
      }
      const t = this.noiseTex = new T.DataTexture(d, n, n, T.RGBAFormat, T.UnsignedByteType);
      t.wrapS = t.wrapT = T.RepeatWrapping; t.minFilter = T.LinearMipmapLinearFilter; t.magFilter = T.LinearFilter; t.generateMipmaps = true; t.needsUpdate = true;
    }
    _height() {
      const n = 512, d = new Uint16Array(n * n);
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) d[j * n + i] = T.DataUtils.toHalfFloat(GG.terrain.height(((i + 0.5) / n - 0.5) * 128, ((j + 0.5) / n - 0.5) * 128));
      const t = this.heightTex = new T.DataTexture(d, n, n, T.RedFormat, T.HalfFloatType); t.minFilter = t.magFilter = T.LinearFilter; t.generateMipmaps = false; t.needsUpdate = true;
    }

    /* ---------- ombres ---------- */
    _shadows() {
      const mk = s => { const rt = new T.WebGLRenderTarget(s, s, { minFilter: T.NearestFilter, magFilter: T.NearestFilter, generateMipmaps: false, depthBuffer: true, count: 1 }); const d = new T.DepthTexture(s, s, T.FloatType); d.compareFunction = T.LessEqualCompare; d.minFilter = d.magFilter = T.LinearFilter; rt.depthTexture = d; return rt; };
      this.shA = mk(this.quality.shA); this.shB = mk(this.quality.shB);
      this.u.uShA.value = this.shA.depthTexture; this.u.uShB.value = this.shB.depthTexture;
      this.camA = new T.OrthographicCamera(-18, 18, 18, -18, 1, 140); this.camA.layers.set(1);
      this.camB = new T.OrthographicCamera(-76, 76, 76, -76, 1, 260); this.camB.layers.set(2);
      this._bias = new T.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
    }
    _aim(cam, center, half, size, dist, mat) {
      const d = this.u.uSunDir.value; cam.position.copy(center).addScaledVector(d, dist); cam.up.set(0, 1, 0); if (Math.abs(d.y) > 0.98) cam.up.set(0, 0, 1);
      cam.lookAt(center); cam.updateMatrixWorld(true);
      // calage sur la grille de texels : pas de scintillement quand on marche
      const t = 2 * half / size, p = center.clone().applyMatrix4(cam.matrixWorldInverse.copy(cam.matrixWorld).invert()), o = new T.Vector3(0, 0, 0).applyMatrix4(cam.matrixWorldInverse);
      const sx = o.x - Math.round(o.x / t) * t, sy = o.y - Math.round(o.y / t) * t, m = cam.matrixWorld.elements;
      cam.position.x += m[0] * sx + m[4] * sy; cam.position.y += m[1] * sx + m[5] * sy; cam.position.z += m[2] * sx + m[6] * sy;
      cam.updateMatrixWorld(true); cam.updateProjectionMatrix();
      mat.multiplyMatrices(this._bias, new T.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse)); void p;
    }
    _renderShadows() {
      const r = this.renderer, q = this.quality; for (const c of this.casters) { c.mat = c.mesh.material; c.mesh.material = c.depthMat; }
      const fwd = new T.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion); fwd.y = 0; fwd.normalize();
      const cA = this.camera.position.clone().addScaledVector(fwd, 9); cA.y = GG.terrain.height(GG.clamp(cA.x, -60, 60), GG.clamp(cA.z, -60, 60)) + 1;
      this._aim(this.camA, cA, 18, q.shA, 60, this.u.uShMA.value); r.setRenderTarget(this.shA); r.clear(true, true, false); r.render(this.scene, this.camA);
      if (this.frame % q.shBEvery === 0 || this.forceShadow) { this._aim(this.camB, new T.Vector3(0, 2, 0), 76, q.shB, 130, this.u.uShMB.value); r.setRenderTarget(this.shB); r.clear(true, true, false); r.render(this.scene, this.camB); this.forceShadow = false; }
      for (const c of this.casters) c.mesh.material = c.mat; r.setRenderTarget(null);
    }

    /* ---------- post-traitement ---------- */
    _post() {
      this.fsScene = new T.Scene(); this.fsCam = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
      const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
      this.fsQuad = new T.Mesh(g); this.fsQuad.frustumCulled = false; this.fsScene.add(this.fsQuad);
      const vs = 'varying vec2 vUv; void main(){ vUv=position.xy*0.5+0.5; gl_Position=vec4(position.xy,0.0,1.0); }';
      const mk = (fs, u) => new T.ShaderMaterial({ vertexShader: vs, fragmentShader: 'varying vec2 vUv;\n' + fs, uniforms: u, depthTest: false, depthWrite: false });
      const tx = () => ({ value: null }), v2 = () => ({ value: new T.Vector2() });
      this.mDown = mk(`uniform sampler2D tA; uniform vec2 px; uniform float first; void main(){ vec3 c=vec3(0.0); float w=0.0;
        for(int i=-1;i<=1;i++)for(int j=-1;j<=1;j++){ vec3 s=clamp(texture2D(tA,vUv+vec2(i,j)*px).rgb,vec3(0.0),vec3(40.0)); if(!(s.x+s.y+s.z<1e3)) s=vec3(0.0); float k=(2.0-abs(float(i)))*(2.0-abs(float(j))); if(first>0.5)k/=1.0+dot(s,vec3(0.3)); c+=s*k; w+=k; } gl_FragColor=vec4(c/w,1.0); }`, { tA: tx(), px: v2(), first: { value: 0 } });
      this.mUp = mk(`uniform sampler2D tA,tB; uniform vec2 px; uniform float k; void main(){ vec3 c=texture2D(tA,vUv).rgb*4.0; c+=(texture2D(tA,vUv+vec2(px.x,0.)).rgb+texture2D(tA,vUv-vec2(px.x,0.)).rgb+texture2D(tA,vUv+vec2(0.,px.y)).rgb+texture2D(tA,vUv-vec2(0.,px.y)).rgb)*2.0;
        c+=texture2D(tA,vUv+px).rgb+texture2D(tA,vUv-px).rgb+texture2D(tA,vUv+vec2(px.x,-px.y)).rgb+texture2D(tA,vUv+vec2(-px.x,px.y)).rgb; gl_FragColor=vec4(texture2D(tB,vUv).rgb+c/16.0*k,1.0); }`, { tA: tx(), tB: tx(), px: v2(), k: { value: 0.9 } });
      this.mShaft = mk(`uniform sampler2D tA,tD; uniform vec2 sun; uniform float asp; uniform vec3 col; void main(){ vec2 d=(sun-vUv)/22.0; float n=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(0.06711056,0.00583715)))); vec2 u=vUv+d*n; float a=0.0,w=1.0;
        for(int i=0;i<22;i++){ vec2 c=clamp(u,0.001,0.999); float sky=step(0.99999,texture2D(tD,c).r); vec2 e=(c-sun)*vec2(asp,1.0); a+=sky*w*exp(-dot(e,e)*7.0); w*=0.955; u+=d; } gl_FragColor=vec4(col*a/14.0,1.0); }`, { tA: tx(), tD: tx(), sun: v2(), asp: { value: 1 }, col: { value: new T.Vector3() } });
      this.mDof = mk(`uniform sampler2D tA,tD; uniform vec2 px; uniform float focus,strength,near,far; float lin(float d){ return near*far/(far-d*(far-near)); }
        float coc(float z){ return clamp(abs(z-focus)/max(z,0.05)*strength*11.0,0.0,13.0); }
        void main(){ float z0=lin(texture2D(tD,vUv).r), c0=coc(z0); vec3 s=texture2D(tA,vUv).rgb; float w=1.0; float a=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(0.06711056,0.00583715))))*6.28;
        for(int i=1;i<48;i++){ float r=sqrt(float(i)/48.0)*13.0; a+=2.39996; vec2 o=vec2(cos(a),sin(a))*r; vec2 q=vUv+o*px; float z=lin(texture2D(tD,q).r), c=coc(z); if(z>z0) c=min(c,c0*1.6+0.4); float k=smoothstep(r-1.2,r+1.2,c); vec3 t=min(texture2D(tA,q).rgb,vec3(24.0)); k*=1.0+dot(t,vec3(0.12)); s+=t*k; w+=k; } gl_FragColor=vec4(s/w,1.0); }`, { tA: tx(), tD: tx(), px: v2(), focus: { value: 3 }, strength: { value: 1 }, near: { value: 0.05 }, far: { value: 1000 } });
      this.mFinal = mk(`uniform sampler2D tA,tB,tS; uniform float exposure,bloom,sat,contrast,vig,time,fade,night,gene; uniform vec2 res;
        vec3 neutral(vec3 c){ float st=0.8-0.04, d=0.15; float x=min(c.r,min(c.g,c.b)); float o=x<0.08?x-6.25*x*x:0.04; c-=o; float p=max(c.r,max(c.g,c.b)); if(p<st)return c; float e=1.0-st; float np=1.0-e*e/(p+e-st); c*=np/p; float g=1.0-1.0/(d*(p-np)+1.0); return mix(c,vec3(np),g); }
        void main(){ vec3 c=clamp(texture2D(tA,vUv).rgb,vec3(0.0),vec3(1e4)); if(!(c.x+c.y+c.z<1e5)) c=vec3(0.0); vec3 b=texture2D(tB,vUv).rgb; c=mix(c,b*0.36,bloom)+b*bloom*0.18; c+=texture2D(tS,vUv).rgb; c*=exposure;
        vec2 q=vUv-0.5; q.x*=res.x/res.y*0.75; c*=1.0-vig*smoothstep(0.25,0.95,length(q)*1.35);
        float l=dot(c,vec3(0.2126,0.7152,0.0722)); c=max(mix(vec3(l),c,sat*(1.0-0.25*night)),0.0); c=pow(c/0.18,vec3(contrast))*0.18;
        c=neutral(c); c=mix(12.92*c,1.055*pow(max(c,vec3(0.0)),vec3(1.0/2.4))-0.055,step(0.0031308,c));
        float n=fract(sin(dot(gl_FragCoord.xy+fract(time)*61.0,vec2(12.9898,78.233)))*43758.5453); c+=(n-0.5)*0.014; gl_FragColor=vec4(c*(1.0-fade),1.0); }`,
        { tA: tx(), tB: tx(), tS: tx(), exposure: { value: 1 }, bloom: { value: 0.1 }, sat: { value: 1 }, contrast: { value: 1 }, vig: { value: 0.25 }, time: { value: 0 }, fade: { value: 0 }, night: { value: 0 }, gene: { value: 0 }, res: v2() });
    }
    _pass(mat, target) { this.fsQuad.material = mat; this.renderer.setRenderTarget(target); this.renderer.render(this.fsScene, this.fsCam); }

    resize(force) {
      const w = Math.max(2, this.canvas.clientWidth || innerWidth), h = Math.max(2, this.canvas.clientHeight || innerHeight), pr = Math.min(this.quality.pr * Math.min(devicePixelRatio || 1, 1.5), 2);
      const W = Math.max(2, Math.round(w * pr)), H = Math.max(2, Math.round(h * pr)); if (!force && W === this.width && H === this.height) return;
      this.width = W; this.height = H; this.renderer.setPixelRatio(1); this.renderer.setSize(W, H, false);
      this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
      for (const t of [this.rt, this.rtDof, this.rtShaft, ...(this.chain || [])]) if (t) t.dispose();
      const o = { type: T.HalfFloatType, minFilter: T.LinearFilter, magFilter: T.LinearFilter, depthBuffer: false, generateMipmaps: false };
      this.rt = new T.WebGLRenderTarget(W, H, { ...o, depthBuffer: true, samples: this.quality.msaa }); this.rt.depthTexture = new T.DepthTexture(W, H, T.UnsignedIntType);
      this.rtDof = new T.WebGLRenderTarget(W, H, o); this.rtShaft = new T.WebGLRenderTarget(Math.max(1, W >> 2), Math.max(1, H >> 2), o);
      this.chain = []; let cw = W >> 1, ch = H >> 1; for (let i = 0; i < 6 && cw > 8 && ch > 8; i++) { this.chain.push(new T.WebGLRenderTarget(cw, ch, o), new T.WebGLRenderTarget(cw, ch, o)); cw >>= 1; ch >>= 1; }
    }

    render(dt) {
      const u = this.u, r = this.renderer; this.resize(); r.info.reset(); this.time += dt; u.uTime.value = this.time; u.uDt.value = dt;
      this.camera.updateMatrixWorld(); u.uCam.value.copy(this.camera.position); this.pheno.flush();
      this._renderShadows();
      r.setRenderTarget(this.rt); r.clear(true, true, false); r.render(this.scene, this.camera);
      let src = this.rt.texture;
      if (this.dof.on) { const m = this.mDof.uniforms; m.tA.value = src; m.tD.value = this.rt.depthTexture; m.px.value.set(1 / this.width * this.height / 720, 1 / this.height * this.height / 720); m.focus.value = this.dof.focus; m.strength.value = this.dof.strength; m.near.value = this.camera.near; m.far.value = this.camera.far; this._pass(this.mDof, this.rtDof); src = this.rtDof.texture; }
      // halo
      const c = this.chain, n = c.length / 2; let prev = src, pw = this.width, ph = this.height;
      for (let i = 0; i < n; i++) { const m = this.mDown.uniforms; m.tA.value = prev; m.px.value.set(1 / pw, 1 / ph); m.first.value = i ? 0 : 1; this._pass(this.mDown, c[i * 2]); prev = c[i * 2].texture; pw = c[i * 2].width; ph = c[i * 2].height; }
      for (let i = n - 2; i >= 0; i--) { const m = this.mUp.uniforms, lo = i === n - 2 ? c[(i + 1) * 2] : c[(i + 1) * 2 + 1]; m.tA.value = lo.texture; m.tB.value = c[i * 2].texture; m.px.value.set(1 / lo.width, 1 / lo.height); this._pass(this.mUp, c[i * 2 + 1]); }
      // rayons du soleil
      const s = new T.Vector3().copy(u.uSunDir.value).multiplyScalar(500).add(this.camera.position).project(this.camera), fw = new T.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion).dot(u.uSunDir.value), k = this.shaft * GG.smooth(0.15, 0.6, fw), m2 = this.mShaft.uniforms;
      m2.tD.value = this.rt.depthTexture; m2.sun.value.set(s.x * 0.5 + 0.5, s.y * 0.5 + 0.5); m2.asp.value = this.width / this.height; m2.col.value.copy(u.uSunCol.value).multiplyScalar(k * 0.13);
      if (k > 0.001 && this.quality.post > 1) this._pass(this.mShaft, this.rtShaft); else { r.setRenderTarget(this.rtShaft); r.clear(true, false, false); }
      const f = this.mFinal.uniforms, g = this.grade; f.tA.value = src; f.tB.value = n > 1 ? c[1].texture : src; f.tS.value = this.rtShaft.texture; f.exposure.value = this.exposure; f.bloom.value = g.bloom; f.sat.value = g.saturation; f.contrast.value = g.contrast; f.vig.value = g.vignette; f.time.value = this.time; f.fade.value = this.fade; f.night.value = u.uNight.value; f.gene.value = u.uGene.value; f.res.value.set(this.width, this.height);
      this._pass(this.mFinal, null); this.frame++;
    }
  }
  GG.Gfx = Gfx; GG.GLSL = { COMMON, LIGHT };
})(globalThis.GG);
