// ---------------------------------------------------------------- shader library
// Light in this world: the sky (aurora, stars, moon) is drawn once a frame into a small equirect map (uEnv);
// every surface takes its ambient light and its reflections from that map, the moon gives the shadows, the car's lamps do the rest.
// Positions reach the GPU in world units; the view matrix sits at the camera (uVP has no translation) so far from home nothing shakes.
const SL = {};
SL.head = `uniform mat4 uVP; uniform vec3 uCam; uniform float uTime;\n`;
SL.common = SL.head + `
uniform vec3 uMoon; uniform vec3 uMoonCol; uniform sampler2D uEnv; uniform vec4 uFog;
uniform vec3 uHL0; uniform vec3 uHL1; uniform vec3 uHLD; uniform float uHLI; uniform vec3 uTL; uniform float uTLI; uniform float uScat;
uniform mat4 uShadowVP; uniform sampler2DShadow uShadow; uniform float uShadowOn;
const float PI = 3.14159265;
float hash1(float n) { return fract(sin(n) * 43758.5453123); }
float hash2(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float hash3(vec3 p) { p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float vnoise(vec2 p) { vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3. - 2. * f);
  return mix(mix(hash2(i), hash2(i + vec2(1, 0)), u.x), mix(hash2(i + vec2(0, 1)), hash2(i + vec2(1, 1)), u.x), u.y); }
float fbm(vec2 p) { float a = .5, s = 0.; for (int i = 0; i < 4; i++) { s += a * vnoise(p); p = p * 2.03 + 17.1; a *= .5; } return s; }
vec2 eqUV(vec3 d) { return vec2(atan(d.x, d.z) / (2. * PI) + .5, asin(clamp(d.y, -1., 1.)) / PI + .5); }
vec3 envAt(vec3 d, float lod) { return textureLod(uEnv, eqUV(d), lod).rgb; }
float shadowAt(vec3 wp, vec3 n) {
  if (uShadowOn < .5) return 1.;
  vec4 sp = uShadowVP * vec4(wp + n * .1, 1.); vec3 q = sp.xyz * .5 + .5;
  if (q.x < 0. || q.x > 1. || q.y < 0. || q.y > 1. || q.z > 1.) return 1.;
  float t = 1. / 1536., s = 0.; q.z -= .0015;
  s += texture(uShadow, q + vec3(-t, -t, 0)); s += texture(uShadow, q + vec3(t, -t, 0));
  s += texture(uShadow, q + vec3(-t, t, 0)); s += texture(uShadow, q + vec3(t, t, 0));
  vec2 e = smoothstep(vec2(0.), vec2(.08), q.xy) * smoothstep(vec2(1.), vec2(.92), q.xy);
  return mix(1., s * .25, e.x * e.y);
}
// the two lamps of the car: a cone each, bright near, falling off with distance; and the red glow of the tail
vec3 lampLight(vec3 wp, vec3 n, out vec3 ldir) {
  vec3 tot = vec3(0.); ldir = vec3(0., 1., 0.); float best = 0.;
  for (int i = 0; i < 2; i++) {
    vec3 L = (i == 0 ? uHL0 : uHL1) - wp; float d = length(L); vec3 l = L / d;
    float cone = smoothstep(.80, .965, dot(-l, uHLD)) + .08 * smoothstep(.2, .8, dot(-l, uHLD));
    float a = min(uHLI * cone / (1. + d * d * .018), 2.2) * smoothstep(.0, .6, d);
    tot += vec3(.92, .96, 1.) * a * max(dot(n, l), 0.);
    if (a > best) { best = a; ldir = l; }
  }
  vec3 T = uTL - wp; float td = length(T);
  tot += vec3(1., .05, .02) * uTLI / (1. + td * td * 4.) * max(dot(n, T / td), 0.) * smoothstep(3.5, 1., td);
  return tot;
}
// diffuse light: the sky map as ambient, the moon (with shadow), the lamps
vec3 diffuseLight(vec3 n, vec3 wp, float sh, out vec3 ldir) {
  vec3 amb = envAt(n, 5.2) * .7 + envAt(vec3(0., 1., 0.), 6.) * .12;
  return amb + uMoonCol * max(dot(n, uMoon), 0.) * sh + lampLight(wp, n, ldir);
}
`;
SL.frag = `
// light scattered toward the eye by the snowy air inside the lamp beams: a short march along the ray
vec3 scatter(vec3 wp) {
  if (uScat <= 0.) return vec3(0.);
  vec3 rd = wp - uCam; float tmax = min(length(rd), 46.); rd = normalize(rd);
  float j = hash2(gl_FragCoord.xy + fract(uTime) * 61.), acc = 0.;
  for (int k = 0; k < 7; k++) {
    float t = (float(k) + j) / 7.; t = t * t * tmax; vec3 p = uCam + rd * t;
    for (int i = 0; i < 2; i++) { vec3 L = p - (i == 0 ? uHL0 : uHL1); float d = length(L);
      acc += smoothstep(.86, .985, dot(L / d, uHLD)) / (1. + d * d * .02) * smoothstep(0., 1.5, d); }
  }
  float into = smoothstep(.0, .7, dot(rd, -uHLD));     // looking into the lamps: keep the air from turning to milk
  return vec3(.8, .88, 1.) * min(acc * tmax / 7. * .0016, .012 * (1. - .7 * into)) * uHLI * uScat;
}
vec3 fogged(vec3 c, vec3 wp) {
  vec3 v = wp - uCam; float d = length(v);
  float f = 1. - exp(-d * uFog.a * (1. + 1.2 * exp(-max(wp.y - uCam.y + 8., 0.) * .03)));
  vec3 fc = envAt(normalize(vec3(v.x, max(v.y, 0.) * .3 + .02, v.z)), 4.5) * uFog.rgb;
  return mix(c, fc, clamp(f, 0., 1.)) + scatter(wp);
}
`;
SL.fsTriVS = `
out vec2 vUV;
void main() { vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)); vUV = p; gl_Position = vec4(p * 2. - 1., 0., 1.); }`;

// ---- the sky: night gradient, stars, a milky band, the moon, and the aurora
// The aurora is a set of vertical curtains standing at a distance ahead. A ray climbs through N thin horizontal layers;
// in each layer it asks how near it is to a curtain, so the lower edge is sharp and the light fades upward, green into violet.
// Along each curtain: folds that drift, fine vertical rays, and slow pulses of brightness that travel along its length.
SL.sky = SL.common + SL.frag + `
uniform float uAurI; uniform vec3 uAurOff;
vec3 aurora(vec3 d, int N) {
  float hl = length(d.xz);
  if (d.y < .008) return vec3(0.);
  float qn = hl / d.y, az = atan(d.x, d.z), t = uTime;
  float jit = hash2(gl_FragCoord.xy + fract(t * 7.) * 13.);
  vec3 col = vec3(0.);
  for (int c = 0; c < 4; c++) {
    float fc = float(c);
    // each curtain: where it stands (azimuth, reach), how far (in units of its lower height), how thick
    float az0 = c == 0 ? .05 : c == 1 ? .75 : c == 2 ? -.55 : 2.75, span = c == 0 ? 1.9 : c == 1 ? 1.3 : c == 2 ? 1.2 : 1.25;
    float zc = c == 0 ? 2.9 : c == 1 ? 6.5 : c == 2 ? 1.7 : 3.8, th = c == 0 ? .30 : c == 1 ? .7 : c == 2 ? .22 : .42, hs = c == 2 ? 1.0 : 1.6;
    float a = az - az0 + uAurOff.x * (1. + fc * .5); a = a - 6.2832 * floor((a + 3.1416) / 6.2832);
    float along = smoothstep(span, span * .35, abs(a));
    if (along <= 0.) continue;
    float warp = vnoise(vec2(a * 1.6 + fc * 7.3, t * .025 + uAurOff.z)) * 2. - 1.;
    float r = zc * (1. + .28 * sin(a * 2.3 + t * .03 + fc * 2.1) + .14 * sin(a * 6.1 - t * .055 + fc) + .22 * warp);
    float rays = .25 + .75 * pow(vnoise(vec2(a * 22. + warp * 4. + t * .09, fc * 3.)), 1.4);
    rays *= .5 + .9 * pow(vnoise(vec2(a * 95. - t * .35, fc + 5.)), 2.);
    float pulse = .5 + .5 * sin(a * 5.5 - t * .45 + warp * 3.) * (.6 + .4 * sin(a * 1.7 + t * .13 + fc));
    float gain = (c == 0 ? 1. : c == 1 ? .6 : c == 2 ? .32 : .5) * rays * (.35 + .65 * pulse) * along;
    vec3 acc = vec3(0.);
    for (int i = 0; i < 40; i++) {
      if (i >= N) break;
      float fi = (float(i) + jit) / float(N), h = 1. + fi * hs;
      float v = (h * qn - r) / (th * (1. + fi * .6));
      float band = exp(-v * v);
      vec3 cc = mix(vec3(.10, 1., .42), vec3(.05, .8, .75), smoothstep(.15, .45, fi));
      cc = mix(cc, vec3(.45, .16, .95), smoothstep(.45, .95, fi));
      cc = mix(cc, vec3(1., .22, .5), (1. - smoothstep(0., .06, fi)) * .5);
      acc += cc * band * exp(-fi * 2.8);
    }
    col += acc * gain / float(N) * 4.2;
  }
  return col * uAurI * smoothstep(.008, .08, d.y);
}
vec3 skyCol(vec3 d, int N, float stars) {
  float h = max(d.y, 0.);
  vec3 c = mix(vec3(.010, .022, .040), vec3(.0016, .0035, .010), pow(h, .5));
  // a glow low over the forest where the aurora light gathers, and the moon's veil
  c += vec3(.008, .03, .024) * exp(-h * 9.) * uAurI * (.6 + .4 * smoothstep(-.3, .8, d.z));
  float md = max(dot(d, uMoon), 0.);
  c += vec3(.20, .24, .32) * (pow(md, 40.) * .10 + pow(md, 400.) * .35);
  if (stars > 0.) {
    vec3 sp = d * 220.; vec3 id = floor(sp); float r = hash3(id);
    if (r > .985) { vec3 cen = id + .5 + (vec3(hash3(id + 1.), hash3(id + 2.), hash3(id + 3.)) - .5) * .6; float dd = length(sp - cen);
      float tw = .65 + .35 * sin(uTime * (1.5 + r * 4.) + r * 60.);
      c += mix(vec3(.7, .8, 1.), vec3(1., .85, .7), hash3(id + 7.)) * smoothstep(.22, 0., dd) * pow((r - .985) / .015, 3.) * tw * 2.2 * smoothstep(0., .25, h); }
    // the milky band
    float mw = exp(-pow(dot(d, normalize(vec3(.6, .2, -.77))) * 3.2, 2.)) * fbm(vec2(atan(d.x, d.z) * 3., d.y * 4.));
    c += vec3(.03, .035, .05) * mw * smoothstep(0., .3, h) * stars;
  }
  // the moon: a disc with dark seas
  if (md > .99975) { vec3 tg = normalize(cross(uMoon, vec3(0., 1., 0.))); vec2 mp = vec2(dot(d, tg), dot(d, cross(tg, uMoon))) * 2000.;
    float m = .75 + .25 * fbm(mp * .12); c = mix(c, vec3(1.6, 1.62, 1.7) * m, smoothstep(.99975, .99985, md)); }
  c += aurora(d, N);
  return c;
}
`;
SL.skyVS = SL.head + `
uniform mat4 uInvVP; out vec3 vDir;
void main() { vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)) * 2. - 1.;
  vec4 a = uInvVP * vec4(p, -1., 1.), b = uInvVP * vec4(p, 1., 1.); vDir = b.xyz / b.w - a.xyz / a.w; gl_Position = vec4(p, 1., 1.); }`;
SL.skyFS = SL.sky + `
uniform int uSteps; in vec3 vDir; out vec4 o;
void main() { vec3 d = normalize(vDir); vec3 c = skyCol(d, uSteps, 1.);
  c += scatter(uCam + d * 60.);
  o = vec4(c, 1.); }`;
// the sky map: the same sky with fewer layers, and below the horizon a dark wall of forest over snow, so the car and the ice reflect the world
SL.envFS = SL.sky + `
uniform vec3 uGround; in vec2 vUV; out vec4 o;
void main() {
  float ph = (vUV.x - .5) * 2. * PI, th = (vUV.y - .5) * PI;
  vec3 d = vec3(cos(th) * sin(ph), sin(th), cos(th) * cos(ph));
  vec3 c = skyCol(d, 14, 0.);
  float az = atan(d.x, d.z), tl = .035 + .05 * vnoise(vec2(az * 6., 1.)) + .025 * pow(abs(sin(az * 140. + vnoise(vec2(az * 40., 3.)) * 4.)), 3.);
  vec3 trees = vec3(.004, .008, .01) + uGround * .08;
  if (d.y < tl) c = mix(trees, c, smoothstep(tl - .004, tl, d.y));
  if (d.y < 0.) c = mix(trees, uGround, smoothstep(-.02, -.25, d.y));
  o = vec4(c, 1.);
}`;

// ---- snow ground: drifts, wind ripples, glitter that catches the lamps and the moon
SL.terrVS = SL.head + `
in vec3 aPos; in vec3 aNrm; in vec2 aUV; out vec3 vW; out vec3 vN; out vec2 vL;
void main() { vW = aPos; vN = aNrm; vL = aUV; gl_Position = uVP * vec4(aPos - uCam, 1.); }`;
SL.snowLib = `
// fresh snow: a white that is a little blue in shadow, a glitter of single crystals, soft ripples
vec3 snowShade(vec3 n0, vec3 wp, vec2 local, float sh, float dens) {
  vec3 v = normalize(uCam - wp); float dist = length(uCam - wp);
  float k = 1. - smoothstep(30., 90., dist);
  vec2 g = vec2(vnoise(wp.xz * .9 + vec2(.5, 0.)) - vnoise(wp.xz * .9 - vec2(.5, 0.)), vnoise(wp.xz * .9 + vec2(0., .5)) - vnoise(wp.xz * .9 - vec2(0., .5)));
  float rip = sin(dot(wp.xz, vec2(.8, 2.2)) + vnoise(wp.xz * .3) * 6.);
  vec3 n = normalize(n0 + vec3(g.x, 0., g.y) * .10 * k + vec3(rip * .015, 0., rip * .008) * k);
  vec3 ld; vec3 L = diffuseLight(n, wp, sh, ld);
  vec3 alb = vec3(.80, .86, .95) * (.92 + .08 * vnoise(wp.xz * .05)) * dens;
  vec3 c = alb * L;
  // glitter: a crystal here and there turns its face to the eye and to a light
  vec2 cell = floor(local * 38.); float hh = hash2(cell);
  if (hh > .975) {
    vec3 gn = normalize(vec3(hash2(cell + 3.) - .5, .6, hash2(cell + 7.) - .5));
    float gm = pow(max(dot(reflect(-v, gn), uMoon), 0.), 60.) * sh, gl = pow(max(dot(reflect(-v, gn), ld), 0.), 40.);
    vec2 f = fract(local * 38.) - .5; float dot2 = smoothstep(.5, .1, length(f));
    c += vec3(.8, .9, 1.) * dot2 * (gm * 3. * length(uMoonCol) + gl * length(L - envAt(n, 5.2) * .7) * 6.) * (1. - smoothstep(25., 60., dist));
  }
  return c;
}
`;
SL.terrFS = SL.common + SL.frag + SL.snowLib + `
in vec3 vW; in vec3 vN; in vec2 vL; out vec4 o;
void main() { vec3 n = normalize(vN); float sh = shadowAt(vW, n);
  float rock = smoothstep(.72, .55, n.y);
  vec3 c = snowShade(n, vW, vL, sh, 1.);
  c = mix(c, vec3(.03, .035, .04) * diffuseLight(n, vW, sh, n), rock * smoothstep(.4, .7, vnoise(vW.xz * .15 + vW.y * .2)));
  o = vec4(fogged(c, vW), 1.); }`;

// ---- the road: packed snow over dark ice; the cars before us cut two shiny ruts per lane; a plough bank each side; marker poles
SL.roadVS = SL.head + `
in vec3 aPos; in vec3 aNrm; in vec4 aCol; in vec2 aUV; out vec3 vW; out vec3 vN; out vec4 vC; out vec2 vS;
void main() { vW = aPos; vN = aNrm; vC = aCol; vS = aUV; gl_Position = uVP * vec4(aPos - uCam, 1.); }`;
SL.roadFS = SL.common + SL.frag + SL.snowLib + `
in vec3 vW; in vec3 vN; in vec4 vC; in vec2 vS; out vec4 o;
void main() {
  vec3 n = normalize(vN); float sh = shadowAt(vW, n); vec3 v = normalize(uCam - vW); float dist = length(uCam - vW);
  float s = vS.x, d = vS.y, ad = abs(d); vec3 c;
  if (vC.x > .5) {                     // a marker pole: orange, with a band that throws the lamps back
    vec3 ld; vec3 L = diffuseLight(n, vW, sh, ld);
    float band = vC.y; vec3 alb = band > .5 ? vec3(.8) : vec3(.55, .12, .02);
    c = alb * L;
    if (band > .5) { vec3 lv = normalize(uHL0 - vW); float back = pow(max(dot(lv, v), 0.), 4.); c += vec3(1., .95, .85) * back * uHLI * 2.5 / (1. + dot(uHL0 - vW, uHL0 - vW) * .004); }
    o = vec4(fogged(c, vW), 1.); return;
  }
  vec2 local = vec2(s, d);
  if (ad < 5.6) {
    // the ruts: two per lane, polished by tyres into ice
    float lane = ad < .0 ? 0. : 1.;
    float wob = .12 * sin(s * .07) + .08 * sin(s * .21 + 1.);
    float r1 = abs(abs(d - wob) - 1.0), r2 = abs(abs(d - wob) - 2.55), rut = min(r1, r2);
    float ice = smoothstep(.40, .12, rut + (vnoise(vec2(s * .35, d * 2.)) - .5) * .45) * (.55 + .45 * vnoise(vec2(s * .08, d)));
    float dust = smoothstep(.35, .75, fbm(vec2(s * .09, d * .9)));               // drifted snow across the lanes
    ice *= 1. - dust * .8;
    ice *= 1. - smoothstep(4.3, 5.4, ad);
    // the centre line, half buried
    float cl = step(abs(d - wob * .3), .07) * step(.45, fract(s / 12.)) * smoothstep(.55, .3, vnoise(vec2(s * .4, 1.)));
    vec3 snowC = snowShade(n, vW, local, sh, .82 - .1 * (1. - smoothstep(3., 5.5, ad)));
    vec3 ld; vec3 L = diffuseLight(n, vW, sh, ld);
    vec3 iceAlb = vec3(.035, .045, .06);
    vec3 icy = iceAlb * L;
    // the ice is a dark mirror: the aurora lies in it, blurred by the grain of the surface
    vec3 rn = normalize(n + vec3(vnoise(vec2(s * 2.1, d * 6.)) - .5, 0., vnoise(vec2(s * 1.7 + 4., d * 5.)) - .5) * .06);
    vec3 r = reflect(-v, rn); r.y = abs(r.y);
    float fr = .04 + .96 * pow(1. - max(dot(v, rn), 0.), 5.);
    icy += envAt(r, 1.6 + 2. * (1. - ice)) * fr * .9;
    icy += vec3(.9, .95, 1.) * pow(max(dot(r, ld), 0.), 90.) * (length(L) - length(envAt(n, 5.2))) * .8;
    c = mix(snowC, icy, ice);
    c = mix(c, vec3(.55, .42, .08) * L, cl * (1. - ice) * .8);
  } else {
    c = snowShade(n, vW, local, sh, 1.);
  }
  o = vec4(fogged(c, vW), 1.);
}`;

// ---- spruces: drooping tiers, snow lying on top of each; instanced (iA: position, scale; iB: turn, tint, lean, snow)
SL.treeVS = SL.head + `
in vec3 aPos; in vec3 aNrm; in vec4 aCol; in vec4 iA; in vec4 iB; out vec3 vW; out vec3 vN; out vec4 vC; out vec4 vI; out vec3 vO;
void main() {
  float c = cos(iB.x), s = sin(iB.x); vec3 p = aPos * iA.w;
  p.xz = mat2(c, -s, s, c) * p.xz; vec3 nn = aNrm; nn.xz = mat2(c, -s, s, c) * nn.xz;
  p.xz += iB.z * vec2(c, s) * p.y * p.y * .004;
  p.x += sin(uTime * .9 + iA.x * .1 + iA.z * .07) * .02 * p.y * aCol.z;
  vW = iA.xyz + p; vN = nn; vC = aCol; vI = iB; vO = aPos; gl_Position = uVP * vec4(vW - uCam, 1.);
}`;
SL.treeFS = SL.common + SL.frag + `
in vec3 vW; in vec3 vN; in vec4 vC; in vec4 vI; in vec3 vO; out vec4 o;
void main() {
  vec3 n = normalize(vN); if (!gl_FrontFacing) n = -n;
  float sh = shadowAt(vW, n);
  float br = vnoise(vO.xz * 9. + vO.y * 3.) ;
  float snow = clamp(vC.y * vI.w * 1.3 + (n.y - .55) * 1.6, 0., 1.) * smoothstep(.25, .55, br + vC.y * .3);
  vec3 needles = mix(vec3(.010, .026, .022), vec3(.018, .03, .02), vI.y) * (.7 + .5 * br);
  vec3 alb = vC.x > .5 ? vec3(.04, .03, .025) : mix(needles, vec3(.78, .84, .94), snow);
  vec3 ld; vec3 L = diffuseLight(n, vW, sh, ld);
  vec3 c = alb * L * (.45 + .55 * vC.z);
  o = vec4(fogged(c, vW), 1.);
}`;
SL.depthVS = SL.head + `
in vec3 aPos; uniform mat4 uModel; void main() { gl_Position = uVP * (uModel * vec4(aPos, 1.) - vec4(uCam, 0.)); }`;
SL.treeDepthVS = SL.head + `
in vec3 aPos; in vec4 iA; in vec4 iB;
void main() { float c = cos(iB.x), s = sin(iB.x); vec3 p = aPos * iA.w; p.xz = mat2(c, -s, s, c) * p.xz; gl_Position = uVP * vec4(iA.xyz + p - uCam, 1.); }`;
SL.depthFS = `out vec4 o; void main() { o = vec4(1.); }`;

// ---- distant ranges: a ring that travels with the eye. part 0: snowy peaks, 1: forested hills nearer
SL.mtnVS = SL.head + `
in vec3 aPos; in vec3 aNrm; in vec4 aCol; out vec3 vW; out vec3 vN; out vec4 vC;
void main() { vW = aPos + vec3(uCam.x, uCam.y - 60., uCam.z); vN = aNrm; vC = aCol; gl_Position = uVP * vec4(vW - uCam, 1.); }`;
SL.mtnFS = SL.common + SL.frag + `
in vec3 vW; in vec3 vN; in vec4 vC; out vec4 o;
void main() {
  vec3 n = normalize(vN); vec3 dir = normalize(vW - uCam); float az = atan(dir.x, dir.z);
  float h = vC.y;
  float rock = smoothstep(.62, .45, n.y + (vnoise(vec2(az * 60., h * 8.)) - .5) * .4) * smoothstep(.15, .4, h);
  vec3 alb = mix(vec3(.75, .8, .9), vec3(.05, .055, .065), rock);
  if (vC.x > .5) alb = mix(vec3(.012, .02, .02), vec3(.5, .55, .62), smoothstep(.5, .8, vnoise(vec2(az * 220., h * 30.))) * .5);
  vec3 L = envAt(n, 5.2) * 1.2 + uMoonCol * max(dot(n, uMoon), 0.) * .9;
  vec3 c = alb * L;
  float far = vC.x > .5 ? .55 : .75;
  vec3 fc = envAt(normalize(vec3(dir.x, .03, dir.z)), 4.5) * uFog.rgb;
  c = mix(c, fc, far * (1. - h * .35));
  o = vec4(c, 1.);
}`;

// ---- the car: deep gloss paint that carries the sky; glass; satin black; alloy; lamps
SL.carVS = SL.head + `
in vec3 aPos; in vec3 aNrm; in vec4 aCol; in vec2 aUV;
uniform mat4 uModel; out vec3 vW; out vec3 vN; out vec3 vL; out vec4 vC;
void main() { vec4 w = uModel * vec4(aPos, 1.); vW = w.xyz; vN = mat3(uModel) * aNrm; vL = aPos; vC = aCol; gl_Position = uVP * vec4(w.xyz - uCam, 1.); }`;
SL.carFS = SL.common + SL.frag + `
in vec3 vW; in vec3 vN; in vec3 vL; in vec4 vC; out vec4 o;
uniform vec3 uPaintA; uniform vec3 uPaintB; uniform vec3 uPaintC; uniform float uStyle;
uniform float uBrake; uniform float uKind; uniform float uSpin; uniform float uGlow;
vec3 refl(vec3 r, float lod) { vec3 e = envAt(r, lod); return e; }
void main() {
  vec3 n = normalize(vN); vec3 v = normalize(uCam - vW); float part = vC.x; float ao = vC.y;
  float x = vL.z, y = vL.y, lat = vL.x;
  vec3 c; float sh = shadowAt(vW, n); float ndv = dot(n, v);
  vec2 aq = abs(vec2(abs(x) - 1.45, y - .345));
  float hx = max(aq.y, aq.x * .866 + aq.y * .5);
  if (part < 1.5) {
    if (abs(lat) > .5 && hx < .40) discard;
    if (ndv < -.25) { o = vec4(fogged(vec3(.002), vW), 1.); return; }
    ndv = max(ndv, .02);
  }
  vec3 r = reflect(-v, n);
  vec3 ld; vec3 L = diffuseLight(n, vW, sh, ld);
  if (part < .5) {
    vec3 alb = uPaintA; float gloss = 1.; float al = abs(lat);
    float top = step(.62, y) * step(al, .34);
    if (uStyle < .5) { alb = mix(alb, uPaintB, top * step(abs(al - .14), .055)); }
    float line = step(.75, al) * step(.26, y) * step(y, .86) * (smoothstep(.01, .004, abs(x - (.98 - (y - .3) * .45))) + smoothstep(.01, .004, abs(x - (-.22 + (y - .3) * .25))));
    line += step(.45, y) * smoothstep(.01, .003, abs(al - .64)) * step(1.1, x) * step(x, 2.28);
    line += step(.45, y) * smoothstep(.01, .003, abs(x - 1.1)) * step(al, .64);
    alb *= 1. - .85 * clamp(line, 0., 1.);
    float black = step(y, .235);
    black += step(.78, al) * step(.34, y) * step(y, .74) * step(-1.12, x) * step(x, -.3 - (.74 - y) * 1.3);
    black += step(2.18, x) * step(y, .33) * step(.18, al) + step(1.95, x) * step(y, .37) * step(.66, al);
    float rear = step(x, -2.3);
    black += rear * step(y, .37) + rear * step(abs(y - .785), .04) * step(al, .93) + rear * step(.46, y) * step(y, .70) * step(al, .62);
    float louv = step(.85, y) * step(-2.12, x) * step(x, -1.15) * step(al, .44);
    if (black > .5) { float hexg = step(.5, fract(lat * 30. + .5 * step(.5, fract(y * 30.)))) * step(.35, fract(y * 30.));
      alb = vec3(.010) * (.6 + .9 * hexg * step(.37, y) * step(abs(x), 2.0) + .8 * hexg * step(2.2, x) + 1.2 * rear * step(y, .37) * step(.8, fract(lat * 7.)));
      gloss = .12; }
    alb = mix(alb, vec3(.008), louv * step(.45, fract(x * 13.))); gloss = mix(gloss, .3, louv * .5);
    // the accent: a thin line of light along the sill, and the lamps
    float acc = step(.8, al) * smoothstep(.007, .003, abs(y - .262)) * step(-1.8, x) * step(x, 1.75);
    float hl = step(.40, al) * step(al, .72) * step(.36, y) * step(abs(x - (2.1 + (al - .40) * .4)), .035);
    float tl = rear * step(al, .9) * (step(abs(y - .785), .011) + step(.79, al) * step(abs(y - .70), .085) * step(abs(al - .845), .02) + step(.62, al) * step(abs(y - .615), .008) * step(al, .88));
    alb *= smoothstep(.40, .45, hx) * .75 + .25;
    float fl = hash2(floor(vL.xy * 900.) + floor(vL.z * 900.));
    vec3 base = alb * mix(.5, 1.15, pow(ndv, .7)) * (.96 + .08 * fl);
    c = base * L * ao;
    // clear coat: the whole sky, sharp; the lamps of the car itself do not reach its own paint
    float f = .06 + .94 * pow(1. - ndv, 5.);
    c += refl(r, .0) * f * gloss * 1.6 * mix(.5, 1., ao);
    c += uMoonCol * (pow(max(dot(r, uMoon), 0.), 1200.) * 60. + pow(max(dot(r, uMoon), 0.), 80.) * 1.2) * sh * gloss;
    c += vec3(.8, .9, 1.) * fl * pow(max(dot(r, uMoon), 0.), 14.) * .06 * gloss * length(uMoonCol);   // metal flake
    c = mix(c, uPaintC * 2.2 * uGlow, acc);
    c = mix(c, vec3(.9, .96, 1.) * 14., clamp(hl, 0., 1.));
    c = mix(c, vec3(1., .03, .015) * (2.2 + 10. * uBrake), clamp(tl, 0., 1.));
  } else if (part < .66) {
    c = vec3(.01) * L + refl(r, 1.) * .04;
  } else if (part < 1.5) {
    float f = .08 + .92 * pow(1. - ndv, 5.);
    c = vec3(.003, .004, .006) + refl(r, 0.) * f * 1.8 + uMoonCol * pow(max(dot(r, uMoon), 0.), 900.) * 40. * sh;
  } else if (part < 2.5) {
    float rr = length(vL.yz); float wall = smoothstep(.27, .30, rr) * smoothstep(.345, .33, rr) * step(.1, vL.x);
    c = vec3(.014 + .01 * wall) * L * ao + refl(r, 3.) * .02;
  } else if (part < 3.5) {
    float rr = length(vL.yz), a = atan(vL.z, vL.y);
    float t = abs(fract(a / 6.2832 * 5.) - .5);
    float spoke = smoothstep(.19, .16, t) * (1. - smoothstep(.04, .025, t) * step(.095, rr)) * step(rr, .25);
    spoke = mix(spoke, .42, uSpin * .8);
    float hub = step(rr, .06), lip = step(.238, rr); float m = max(max(spoke, hub), lip);
    vec3 behind = mix(vec3(.004), vec3(.06) * (.8 + .2 * sin(rr * 300.)), step(.075, rr) * step(rr, .205));
    vec3 alb = mix(behind, mix(vec3(.12, .125, .135), vec3(.5), lip), m);
    c = alb * L * ao + refl(r, 1.5) * (.03 + .3 * m * (.25 + pow(1. - max(ndv, 0.), 3.))) + refl(r, 0.) * lip * .3;
  } else if (part < 6.5) {
    c = vec3(.05) * L + refl(r, 1.) * .2;
  } else {
    float f = .06 + .94 * pow(1. - max(ndv, 0.), 5.);
    c = uPaintA * L + refl(r, 0.) * f * 1.4;
  }
  o = vec4(fogged(c, vW), 1.);
}`;

// ---- tyre marks: pressed snow, darker; drawn multiplied over the road so they take its light
SL.skidVS = SL.head + `
in vec3 aPos; in vec4 aCol; out vec4 vC; out vec3 vW;
void main() { vC = aCol; vW = aPos; gl_Position = uVP * vec4(aPos - uCam, 1.); }`;
SL.skidFS = SL.common + SL.frag + `
in vec4 vC; in vec3 vW; out vec4 o;
void main() { float u = vC.x; float tread = .7 + .3 * step(.5, fract(u * 4.)) ; float edge = smoothstep(0., .18, u) * smoothstep(1., .82, u);
  float a = vC.w * edge * tread * (1. - smoothstep(60., 140., length(vW - uCam)) * .6);
  o = vec4(vec3(1. - a * .72), 1.); }`;

// ---- particles: thrown snow (lit by the world, blended) — instance iA: position, size; iB: colour, alpha; iC: spin, kind
SL.partVS = SL.head + `
in vec3 aPos; in vec4 iA; in vec4 iB; in vec4 iC; uniform vec3 uRight; uniform vec3 uUp; out vec2 vQ; out vec4 vC; out vec3 vW; out float vK;
void main() { float c = cos(iC.x), s = sin(iC.x); vec2 q = mat2(c, -s, s, c) * aPos.xy;
  vec3 p = iA.xyz + (uRight * q.x + uUp * q.y) * iA.w; vQ = aPos.xy; vC = iB; vW = p; vK = iC.y; gl_Position = uVP * vec4(p - uCam, 1.); }`;
SL.partFS = SL.common + SL.frag + `
in vec2 vQ; in vec4 vC; in vec3 vW; in float vK; out vec4 o;
void main() { float r = length(vQ) * 2.; if (r > 1.) discard;
  float a = vC.a * (1. - r * r) * (1. - r * r) * (.75 + .25 * vnoise(vQ * 6. + vC.rg * 20.));
  vec3 ld; vec3 L = envAt(vec3(0., 1., 0.), 5.) * 2.6 + envAt(normalize(vW - uCam), 3.) * .8 + lampLight(vW, normalize(uCam - vW), ld) * .9 + uMoonCol * 1.4;
  vec3 T = uTL - vW; L += vec3(1., .06, .03) * uTLI * 1.1 / (1. + dot(T, T) * .9);
  vec3 c = vC.rgb * L; o = vec4(fogged(c, vW) * a, a); }`;
// ---- falling snow: flakes in a box that wraps around the eye; lit by the beams, streaked by speed
SL.flakeVS = SL.common + `
in vec3 aPos; in vec4 iA; uniform vec3 uRight; uniform vec3 uUp; uniform vec3 uVel; uniform float uBox; out vec2 vQ; out vec3 vC; out float vA;
void main() {
  vec3 seed = iA.xyz; float t = uTime;
  vec3 drift = vec3(sin(t * .7 + seed.x * 6.) * .5 + 1.2, -1.4 - seed.y * .6, cos(t * .5 + seed.z * 6.) * .4) * t;
  vec3 p = mod(seed * uBox + drift - uCam + uBox * 50., uBox) - uBox * .5;
  vec3 w = uCam + p + vec3(0., uBox * .15, 0.);
  // streak along the motion relative to the eye
  vec3 vel = vec3(1.2, -1.6, 0.) - uVel; float sp = length(vel);
  vec3 dir = vel / max(sp, .001); float st = clamp(sp * .016, 0., .9);
  vec3 ax = normalize(dir - dot(dir, normalize(p)) * normalize(p) + vec3(0., 1e-4, 0.));
  float size = iA.w;
  vec3 off = uRight * aPos.x * size + uUp * aPos.y * size;
  off += ax * aPos.y * size * st * 14.;
  vec3 ld; vec3 L = min(lampLight(w, normalize(uCam - w), ld) * .8, vec3(2.5)) + envAt(vec3(0., 1., 0.), 5.) * 1.6 + uMoonCol * .6;
  vC = vec3(.9, .95, 1.) * L; vQ = aPos.xy;
  float dist = length(p); vA = smoothstep(.6, 2.5, dist) * smoothstep(uBox * .5, uBox * .3, dist) / (1. + st * 6.);
  gl_Position = uVP * vec4(w + off - uCam, 1.);
}`;
SL.flakeFS = `
in vec2 vQ; in vec3 vC; in float vA; out vec4 o;
void main() { float r = length(vQ) * 2.; float a = smoothstep(1., .2, r) * vA; o = vec4(vC * a, 0.); }`;
// ---- a soft dark shadow under the car (the moonlight makes a sharp one; this is the contact)
SL.blobVS = SL.head + `
in vec3 aPos; uniform mat4 uModel; out vec2 vQ; void main() { vQ = aPos.xz; vec4 w = uModel * vec4(aPos, 1.); gl_Position = uVP * vec4(w.xyz - uCam, 1.); }`;
SL.blobFS = `
in vec2 vQ; uniform vec4 uTint; out vec4 o;
void main() { vec2 q = vQ / vec2(1.15, 2.55); float r = length(q); float a = smoothstep(1., .35, r); o = vec4(uTint.rgb * a * uTint.a, a * uTint.a); }`;
