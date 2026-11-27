'use strict';
(function (GG) {
  const HEAD = `#version 300 es
precision highp float;
precision highp sampler2DShadow;
precision highp sampler2D;
`;
  const LIGHT = `
uniform vec3 u_sun, u_sunCol, u_ambS, u_ambG, u_fogCol, u_cam;
uniform float u_fog, u_shStr, u_shTx, u_time;
uniform sampler2DShadow u_sh;
float shadow(vec4 sp, float bias){
  vec3 c = sp.xyz * .5 + .5;
  if (c.x < 0. || c.x > 1. || c.y < 0. || c.y > 1. || c.z > 1.) return 1.;
  c.z -= bias;
  float s = texture(u_sh, c + vec3(-u_shTx, -u_shTx, 0.)) + texture(u_sh, c + vec3(u_shTx, -u_shTx, 0.))
          + texture(u_sh, c + vec3(-u_shTx, u_shTx, 0.)) + texture(u_sh, c + vec3(u_shTx, u_shTx, 0.));
  return mix(1., s * .25, u_shStr);
}
vec3 fogged(vec3 col, vec3 wp){
  float d = distance(wp, u_cam);
  return mix(col, u_fogCol, 1. - exp(-pow(d * u_fog, 1.6)));
}
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p){
  vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
`;
  const WIND = `
uniform vec3 u_wind; uniform float u_time;
float windWave(vec2 p){
  float ph = u_time * 1.3 + p.x * .11 + p.y * .13;
  return (sin(ph) * .55 + sin(ph * 2.1 + 1.3) * .25 + .35) * (.6 + .4 * sin(u_time * .23 + p.x * .02 - p.y * .015)) * u_wind.z;
}
`;
  const GROUND = `
uniform vec3 u_g1, u_g2, u_tip;
vec3 ground(vec2 p){
  float n1 = vnoise(p * .045), n2 = vnoise(p * .3 + 7.), n3 = vnoise(p * 2.1);
  vec3 g = mix(u_g1, u_g2, clamp(n1 * .75 + n2 * .35, 0., 1.));
  float outF = smoothstep(50.5, 53., max(abs(p.x), abs(p.y)));
  g = mix(g, g * vec3(1.12, 1.04, .8), outF * .6);
  return g * (.86 + .28 * n3);
}
`;
  GG.SH = {
    plantV: HEAD + WIND + `
layout(location=0) in vec3 a_pos; layout(location=1) in vec4 a_nrm; layout(location=2) in vec4 a_c1;
layout(location=3) in vec4 a_c2; layout(location=4) in vec4 a_ex;
uniform mat4 u_vp, u_svp;
out vec3 v_n, v_wp, v_c1, v_c2; out vec2 v_uv; out vec4 v_sp; flat out float v_mat;
void main(){
  vec3 p = a_pos;
  float w = windWave(p.xz);
  p.xz += u_wind.xy * (w * a_c2.a);
  float fl = sin(u_time * 7. + p.x * 9. + p.y * 7. + p.z * 8.) * a_ex.z * .014 * (.4 + u_wind.z);
  p += vec3(fl, fl * .6, -fl);
  v_wp = p; v_n = a_nrm.xyz; v_c1 = a_c1.rgb; v_c2 = a_c2.rgb; v_uv = a_ex.xy; v_mat = floor(a_c1.a * 255. + .5);
  v_sp = u_svp * vec4(p, 1.);
  gl_Position = u_vp * vec4(p, 1.);
}`,
    depthF: HEAD + `void main(){}`,
    plantF: HEAD + LIGHT + `
in vec3 v_n, v_wp, v_c1, v_c2; in vec2 v_uv; in vec4 v_sp; flat in float v_mat;
out vec4 o;
void main(){
  if (v_mat > 39.5) { o = vec4(v_c1 * (.35 + .3 * sin(u_time * 6.)), 1.); return; }
  vec3 n = normalize(v_n); if (!gl_FrontFacing) n = -n;
  vec3 col = v_c1; float thin = 0.;
  float u = v_uv.x, v = v_uv.y;
  if (v_mat > 9.5 && v_mat < 19.5) {
    float pt = v_mat - 10., m = 0.; thin = 1.;
    if (pt > 3.5) m = smoothstep(.5, .85, max(abs(u - .5) * 2., v * v));
    else if (pt > 2.5) {
      vec2 g = vec2(u * 3., v * 5.), id = floor(g), fr = fract(g) - .5;
      fr += (vec2(hash(id + 1.3), hash(id + 2.7)) - .5) * .4;
      m = step(.4, hash(id)) * (1. - smoothstep(.14, .3, length(fr))) * (1. - smoothstep(.7, 1., v));
    }
    else if (pt > 1.5) m = smoothstep(.5, .8, abs(sin(u * 11.))) * (1. - smoothstep(.45, .95, v));
    else if (pt > .5) m = 1. - smoothstep(.05, .6, v);
    col = mix(col, v_c2, m);
    col *= .8 + .2 * smoothstep(0., .35, v);
  } else if (v_mat > .5 && v_mat < 1.5) {
    thin = 1.;
    col *= 1. - .2 * (1. - smoothstep(0., .07, abs(u - .5)));
    col *= .82 + .3 * v;
  }
  float ndl = dot(n, u_sun);
  float sh = shadow(v_sp, .0009 + .0025 * (1. - abs(ndl)));
  float dif = max(ndl, 0.) + thin * max(-ndl, 0.) * .6;
  dif = mix(dif, dif * .6 + .3, thin * .5);
  vec3 amb = mix(u_ambG, u_ambS, n.y * .5 + .5);
  o = vec4(fogged(col * (amb + u_sunCol * dif * sh), v_wp), 1.);
}`,
    terrV: HEAD + `
layout(location=0) in vec3 a_pos; layout(location=1) in vec3 a_nrm;
uniform mat4 u_vp, u_svp;
out vec3 v_wp, v_n; out vec4 v_sp;
void main(){ v_wp = a_pos; v_n = a_nrm; v_sp = u_svp * vec4(a_pos, 1.); gl_Position = u_vp * vec4(a_pos, 1.); }`,
    terrF: HEAD + LIGHT + GROUND + `
in vec3 v_wp, v_n; in vec4 v_sp; out vec4 o;
void main(){
  vec3 n = normalize(v_n);
  vec3 g0 = ground(v_wp.xz);
  vec3 col = mix(g0, u_tip * (g0.g / max(u_g2.g, .01)), .42) * .93;
  float d = vnoise(v_wp.xz * .8 + 3.);
  col = mix(col, vec3(.3, .23, .15), smoothstep(.74, .9, d) * .35);
  float sh = shadow(v_sp, .0012);
  vec3 lit = mix(u_ambG, u_ambS, .85) + u_sunCol * max(dot(n, u_sun), 0.) * sh;
  o = vec4(fogged(col * lit, v_wp), 1.);
}`,
    grassV: HEAD + WIND + `
layout(location=0) in vec2 a_v; layout(location=1) in vec4 a_i;
uniform mat4 u_vp, u_svp; uniform vec3 u_cam; uniform float u_L, u_gh; uniform sampler2D u_hm; uniform vec2 u_hmS;
out vec3 v_wp; out vec4 v_sp; out vec2 v_t;
void main(){
  vec2 p = u_cam.xz + (fract(a_i.xy - u_cam.xz / u_L + .5) - .5) * u_L;
  float d = distance(p, u_cam.xz);
  float fr = u_L * (.2 + .29 * fract(a_i.z * 7.31 + a_i.w * 3.7));
  float fade = 1. - smoothstep(fr * .6, fr, d);
  float y0 = texture(u_hm, (p + u_hmS.x) / (2. * u_hmS.x) * u_hmS.y + .5 * (1. - u_hmS.y)).r;
  float h = (.1 + .24 * a_i.z * a_i.z) * u_gh * fade, t = a_v.y, ang = a_i.w * 6.2832;
  vec2 dir = vec2(cos(ang), sin(ang));
  float wd = (.009 + .012 * a_i.z + d * .0012) * (1. - t * .92) * a_v.x;
  vec2 lean = dir * (.1 + .3 * a_i.w) + u_wind.xy * windWave(p) * .55;
  vec3 wp = vec3(p.x + dir.y * wd + lean.x * h * t * t, y0 + h * t * (1. - .15 * t), p.y - dir.x * wd + lean.y * h * t * t);
  v_wp = wp; v_t = vec2(t, a_i.z);
  v_sp = u_svp * vec4(p.x, y0 + .06, p.y, 1.);
  gl_Position = u_vp * vec4(wp, 1.);
}`,
    grassF: HEAD + LIGHT + GROUND + `
in vec3 v_wp; in vec4 v_sp; in vec2 v_t; out vec4 o;
void main(){
  vec3 base = ground(v_wp.xz);
  vec3 col = mix(base * .7, mix(base, u_tip, .75) * (.85 + .35 * v_t.y), v_t.x);
  float sh = shadow(v_sp, .0015);
  vec3 lit = mix(u_ambG, u_ambS, .85) * (.6 + .4 * v_t.x) + u_sunCol * (max(u_sun.y, 0.) * .75 + .25) * sh * (.55 + .45 * v_t.x);
  o = vec4(fogged(col * lit, v_wp), 1.);
}`,
    skyV: HEAD + `
layout(location=0) in vec2 a_p; uniform mat4 u_ivp; uniform vec3 u_cam; out vec3 v_d;
void main(){ vec4 w = u_ivp * vec4(a_p, 1., 1.); v_d = w.xyz / w.w - u_cam; gl_Position = vec4(a_p, 1., 1.); }`,
    skyF: HEAD + `
in vec3 v_d; out vec4 o;
uniform vec3 u_zen, u_hor, u_sunD, u_sunC, u_cloud, u_fogCol; uniform float u_night, u_time, u_cov;
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p){
  vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p){ float v = 0., a = .5; for (int i = 0; i < 5; i++) { v += a * vnoise(p); p = p * 2.03 + 11.3; a *= .5; } return v; }
void main(){
  vec3 d = normalize(v_d);
  float h = max(d.y, 0.);
  vec3 col = mix(u_hor, u_zen, pow(h, .55));
  float sd = max(dot(d, u_sunD), 0.);
  col += u_sunC * (pow(sd, 900.) * 6. + pow(sd, 60.) * .35 + pow(sd, 6.) * .18);
  float md = max(dot(d, -u_sunD), 0.);
  col += vec3(.85, .9, 1.) * (smoothstep(.9992, .9995, md) + pow(md, 300.) * .2) * u_night;
  if (u_night > .01 && d.y > 0.) {
    vec3 a = abs(d); vec2 uv = a.y > a.x && a.y > a.z ? d.xz / a.y : a.x > a.z ? d.yz / a.x : d.xy / a.z;
    vec2 g = floor(uv * 190.); float s = hash(g + floor(a.x * 2.) * 13.);
    col += step(.992, s) * u_night * smoothstep(0., .25, d.y) * (.55 + .45 * sin(u_time * 2.5 + s * 400.)) * fract(s * 77.) * 1.3;
  }
  if (d.y > .015) {
    vec2 uv = d.xz / (d.y + .1) * 1.1 + u_time * vec2(.008, .004);
    float c = smoothstep(u_cov, u_cov + .28, fbm(uv));
    float c2 = smoothstep(u_cov, u_cov + .28, fbm(uv + u_sunD.xz * .12));
    vec3 cc = u_cloud * (.72 + .38 * clamp(c - c2 + .5, 0., 1.)) + u_sunC * pow(sd, 8.) * .25;
    col = mix(col, cc, c * smoothstep(.015, .22, d.y) * .9);
  }
  col = mix(col, u_fogCol, smoothstep(.06, -.03, d.y));
  o = vec4(col, 1.);
}`,
    partV: HEAD + `
layout(location=0) in vec3 a_pos; layout(location=1) in vec2 a_sa; layout(location=2) in vec4 a_col;
uniform mat4 u_vp; uniform float u_px; out vec4 v_col; out float v_add;
void main(){ gl_Position = u_vp * vec4(a_pos, 1.); gl_PointSize = clamp(a_sa.x * u_px / gl_Position.w, 1., 80.); v_col = a_col; v_add = a_sa.y; }`,
    partF: HEAD + `
in vec4 v_col; in float v_add; out vec4 o;
void main(){
  float d = length(gl_PointCoord - .5) * 2.;
  float a = (v_add > .5 ? pow(max(1. - d, 0.), 2.) : 1. - smoothstep(.7, 1., d)) * v_col.a;
  o = vec4(v_col.rgb * a, a * (1. - v_add));
}`
  };
})(window.GG);
