// ---------------------------------------------------------------- post: bloom chain, speed streaks, lens, film curve
const Post = (() => {
  const P = { scene: null, mips: [], w: 0, h: 0, levels: 5, msaa: 4 };
  let pDown, pUp, pComp, tri;
  const fs = body => `uniform sampler2D tA; uniform sampler2D tB; uniform vec4 uP; uniform vec4 uQ; uniform vec4 uS; in vec2 vUV; out vec4 o;\n` + body;
  P.init = function () {
    const gl = GL.gl; tri = gl.createVertexArray();
    // down: 5 taps; the first step keeps only what is brighter than the paper (uP.z = knee)
    pDown = GL.program('down', SL.fsTriVS, fs(`
void main() { vec2 t = uP.xy; vec3 c = texture(tA, vUV).rgb * .5;
  c += (texture(tA, vUV + t * vec2(-1., -1.)).rgb + texture(tA, vUV + t * vec2(1., -1.)).rgb + texture(tA, vUV + t * vec2(-1., 1.)).rgb + texture(tA, vUV + t * vec2(1., 1.)).rgb) * .125;
  if (uP.z > 0.) { float l = max(c.r, max(c.g, c.b)); c *= smoothstep(uP.z * .6, uP.z * 1.6, l); c = min(c, vec3(40.)); }
  o = vec4(c, 1.); }`));
    pUp = GL.program('up', SL.fsTriVS, fs(`
void main() { vec2 t = uP.xy; vec3 c = texture(tA, vUV).rgb * 4.;
  c += (texture(tA, vUV + t * vec2(-1., 0.)).rgb + texture(tA, vUV + t * vec2(1., 0.)).rgb + texture(tA, vUV + t * vec2(0., -1.)).rgb + texture(tA, vUV + t * vec2(0., 1.)).rgb) * 2.;
  c += texture(tA, vUV + t * vec2(-1., -1.)).rgb + texture(tA, vUV + t * vec2(1., -1.)).rgb + texture(tA, vUV + t * vec2(-1., 1.)).rgb + texture(tA, vUV + t * vec2(1., 1.)).rgb;
  o = vec4(c / 16. * uP.z, 1.); }`));
    // composite. uP = exposure, speed 0..1, time, turbo 0..1; uQ = bloom, vignette, flash, saturation; uS = sun on screen (uv), strength, aspect
    pComp = GL.program('comp', SL.fsTriVS, fs(`
vec3 film(vec3 x) { x = max(x, 0.); return clamp((x * (2.51 * x + .03)) / (x * (2.43 * x + .59) + .14), 0., 1.); }
float h21(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
void main() {
  vec2 c = vUV - .5; float r2 = dot(c, c);
  float amt = uP.y * .075 * smoothstep(.02, .32, r2);
  vec3 col = vec3(0.); float jit = h21(gl_FragCoord.xy + uP.z) / 8.;
  for (int i = 0; i < 8; i++) { float t = (float(i) + jit * 8.) / 8.; col += texture(tA, vUV - c * amt * t).rgb; }
  col /= 8.;
  float fr = (uP.y * .5 + uP.w) * .012 * r2;
  col.r = mix(col.r, texture(tA, vUV - c * (amt + fr * 4.)).r, .6); col.b = mix(col.b, texture(tA, vUV + c * fr * 4.).b, .6);
  vec3 bl = texture(tB, vUV).rgb; col += bl * uQ.x;
  // the sun in the glass: a veil and a few ghosts on the line through the middle of the frame
  if (uS.z > 0.) {
    vec2 a = vec2(uS.w, 1.); vec2 sv = (vUV - uS.xy) * a; float d = length(sv);
    col += vec3(1., .7, .4) * uS.z * (.05 / (d * 6. + .25) ) * .35;
    for (int i = 0; i < 4; i++) { float k = .35 + float(i) * .42; vec2 g = uS.xy + (.5 - uS.xy) * k * 2.; float gd = length((vUV - g) * a); float rad = .03 + .035 * float(i);
      col += vec3(.9 - .2 * float(i), .6, .35 + .2 * float(i)) * smoothstep(rad, rad * .72, gd) * smoothstep(rad * .2, rad * .9, gd + .01) * uS.z * .035; }
    float ang = atan(sv.y, sv.x); col += vec3(1., .8, .55) * uS.z * pow(max(0., cos(ang * 6.)), 24.) * smoothstep(.45, .0, d) * .06;
  }
  col *= uP.x; col += vec3(.2, .45, 1.) * uP.w * r2 * .25;
  col = film(col);
  float l = dot(col, vec3(.2126, .7152, .0722)); col = mix(vec3(l), col, uQ.w);
  col *= 1. - r2 * uQ.y * (1. + uP.y * .9);
  col = pow(col, vec3(1. / 2.2));
  col += (h21(gl_FragCoord.xy * 1.3 + uP.z * 60.) - .5) * .018;
  col = mix(col, vec3(1.), uQ.z);
  o = vec4(col, 1.); }`));
  };
  P.resize = function (w, h, msaa) {
    if (w === P.w && h === P.h && msaa === P.msaa) return;
    GL.freeTarget(P.scene); P.mips.forEach(m => GL.freeTarget(m)); P.mips = [];
    P.w = w; P.h = h; P.msaa = msaa;
    P.scene = GL.target(w, h, { depth: true, msaa: Math.min(msaa, GL.maxSamples) });
    let mw = w >> 1, mh = h >> 1;
    for (let i = 0; i < P.levels && mw > 8 && mh > 8; i++) { P.mips.push(GL.target(mw, mh)); mw >>= 1; mh >>= 1; }
  };
  const pass = (prog, src, dst, p) => { const gl = GL.gl; GL.bind(dst); prog.use().u('tA', src).u('uP', p); gl.bindVertexArray(tri); gl.drawArrays(gl.TRIANGLES, 0, 3); };
  P.run = function (o) {
    const gl = GL.gl; GL.resolve(P.scene);
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.depthMask(false);
    let src = P.scene;
    for (let i = 0; i < P.mips.length; i++) { pass(pDown, src.color, P.mips[i], [1 / src.w, 1 / src.h, i === 0 ? (GL.hdr ? 1.15 : 0.82) : 0, 0]); src = P.mips[i]; }
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
    for (let i = P.mips.length - 1; i > 0; i--) pass(pUp, P.mips[i].color, P.mips[i - 1], [1 / P.mips[i].w, 1 / P.mips[i].h, 0.75, 0]);
    gl.disable(gl.BLEND);
    GL.bind(null);
    pComp.use().u('tA', P.scene.color).u('tB', P.mips[0].color).u('uP', [o.exposure, o.speed, o.time % 100, o.turbo]).u('uQ', [o.bloom, o.vignette, o.flash, o.sat]).u('uS', o.sun);
    gl.bindVertexArray(tri); gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.depthMask(true); gl.enable(gl.DEPTH_TEST);
  };
  return P;
})();
