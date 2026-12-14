
// ===== 00_util.js =====
// ---------------------------------------------------------------- util: math, random, small matrix kit
// Everything in the game is made from these: no images, no sounds, no models are loaded.
const PI = Math.PI, TAU = PI * 2;
const clamp = (x, a, b) => x < a ? a : x > b ? b : x;
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const damp = (a, b, k, dt) => lerp(a, b, 1 - Math.exp(-k * dt));          // frame-rate independent easing
const wrapAngle = a => { while (a > PI) a -= TAU; while (a < -PI) a += TAU; return a; };
function RNG(seed) {                       // mulberry32
  let s = seed >>> 0;
  return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
// value noise + fbm (used for terrain heights on the CPU; the shaders have their own)
const Noise = (() => {
  const P = new Uint8Array(512), r = RNG(1337);
  for (let i = 0; i < 256; i++) P[i] = i;
  for (let i = 255; i > 0; i--) { const j = (r() * (i + 1)) | 0; const t = P[i]; P[i] = P[j]; P[j] = t; }
  for (let i = 0; i < 256; i++) P[i + 256] = P[i];
  const h = (x, y) => P[P[x & 255] + (y & 255)] / 255;
  const n2 = (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    return lerp(lerp(h(xi, yi), h(xi + 1, yi), u), lerp(h(xi, yi + 1), h(xi + 1, yi + 1), u), v) * 2 - 1;
  };
  const fbm = (x, y, o = 5) => { let a = 0.5, s = 0, f = 1; for (let i = 0; i < o; i++) { s += a * n2(x * f, y * f); f *= 2.03; a *= 0.5; } return s; };
  const ridge = (x, y, o = 5) => { let a = 0.5, s = 0, f = 1; for (let i = 0; i < o; i++) { s += a * (1 - Math.abs(n2(x * f, y * f))); f *= 2.1; a *= 0.5; } return s; };
  return { n2, fbm, ridge };
})();

// vec3 as plain arrays
const V3 = {
  add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
  sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  mul: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
  dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  len: a => Math.hypot(a[0], a[1], a[2]),
  norm: a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; },
  lerp: (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)],
  madd: (a, b, s) => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s],
};
// column-major 4x4 (GL convention)
const M4 = {
  ident: () => { const m = new Float32Array(16); m[0] = m[5] = m[10] = m[15] = 1; return m; },
  mul(a, b, o = new Float32Array(16)) {
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
      o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    }
    return o;
  },
  persp(fovy, asp, n, f) {
    const t = 1 / Math.tan(fovy / 2), m = new Float32Array(16);
    m[0] = t / asp; m[5] = t; m[10] = (f + n) / (n - f); m[11] = -1; m[14] = 2 * f * n / (n - f); return m;
  },
  ortho(l, r, b, t, n, f) {
    const m = M4.ident();
    m[0] = 2 / (r - l); m[5] = 2 / (t - b); m[10] = -2 / (f - n);
    m[12] = -(r + l) / (r - l); m[13] = -(t + b) / (t - b); m[14] = -(f + n) / (f - n); return m;
  },
  lookAt(eye, at, up) {
    const z = V3.norm(V3.sub(eye, at)), x = V3.norm(V3.cross(up, z)), y = V3.cross(z, x), m = new Float32Array(16);
    m[0] = x[0]; m[4] = x[1]; m[8] = x[2];
    m[1] = y[0]; m[5] = y[1]; m[9] = y[2];
    m[2] = z[0]; m[6] = z[1]; m[10] = z[2];
    m[12] = -V3.dot(x, eye); m[13] = -V3.dot(y, eye); m[14] = -V3.dot(z, eye); m[15] = 1; return m;
  },
  // a model matrix from a basis (right, up, forward) and a position. Our models face +z, right is -x? No: model +x = right, +y up, +z forward
  basis(p, r, u, f, s = 1) {
    const m = new Float32Array(16);
    m[0] = r[0] * s; m[1] = r[1] * s; m[2] = r[2] * s;
    m[4] = u[0] * s; m[5] = u[1] * s; m[6] = u[2] * s;
    m[8] = f[0] * s; m[9] = f[1] * s; m[10] = f[2] * s;
    m[12] = p[0]; m[13] = p[1]; m[14] = p[2]; m[15] = 1; return m;
  },
  invert(m) {
    const o = new Float32Array(16), a = m;
    const b00 = a[0] * a[5] - a[1] * a[4], b01 = a[0] * a[6] - a[2] * a[4], b02 = a[0] * a[7] - a[3] * a[4], b03 = a[1] * a[6] - a[2] * a[5];
    const b04 = a[1] * a[7] - a[3] * a[5], b05 = a[2] * a[7] - a[3] * a[6], b06 = a[8] * a[13] - a[9] * a[12], b07 = a[8] * a[14] - a[10] * a[12];
    const b08 = a[8] * a[15] - a[11] * a[12], b09 = a[9] * a[14] - a[10] * a[13], b10 = a[9] * a[15] - a[11] * a[13], b11 = a[10] * a[15] - a[11] * a[14];
    let d = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06; if (!d) return M4.ident(); d = 1 / d;
    o[0] = (a[5] * b11 - a[6] * b10 + a[7] * b09) * d; o[1] = (a[2] * b10 - a[1] * b11 - a[3] * b09) * d;
    o[2] = (a[13] * b05 - a[14] * b04 + a[15] * b03) * d; o[3] = (a[10] * b04 - a[9] * b05 - a[11] * b03) * d;
    o[4] = (a[6] * b08 - a[4] * b11 - a[7] * b07) * d; o[5] = (a[0] * b11 - a[2] * b08 + a[3] * b07) * d;
    o[6] = (a[14] * b02 - a[12] * b05 - a[15] * b01) * d; o[7] = (a[8] * b05 - a[10] * b02 + a[11] * b01) * d;
    o[8] = (a[4] * b10 - a[5] * b08 + a[7] * b06) * d; o[9] = (a[1] * b08 - a[0] * b10 - a[3] * b06) * d;
    o[10] = (a[12] * b04 - a[13] * b02 + a[15] * b00) * d; o[11] = (a[9] * b02 - a[8] * b04 - a[11] * b00) * d;
    o[12] = (a[5] * b07 - a[4] * b09 - a[6] * b06) * d; o[13] = (a[0] * b09 - a[1] * b07 + a[2] * b06) * d;
    o[14] = (a[13] * b01 - a[12] * b03 - a[14] * b00) * d; o[15] = (a[8] * b03 - a[9] * b01 + a[10] * b00) * d;
    return o;
  },
  xform(m, p) {           // point -> clip (x,y,z,w)
    return [m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13],
      m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14], m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15]];
  },
};
const fmtTime = t => {
  if (!isFinite(t) || t <= 0) return '--:--.---';
  const m = Math.floor(t / 60), s = t - m * 60;
  return m + ':' + (s < 10 ? '0' : '') + s.toFixed(3);
};
const QS = new URLSearchParams(location.search);

// ===== 01_gl.js =====
// ---------------------------------------------------------------- gl: a thin layer over WebGL2 (programs, meshes, render targets)
const GL = (() => {
  const G = { gl: null, hdr: false, msaa: 0, prog: null };
  G.init = function (canvas) {
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: true, stencil: false, premultipliedAlpha: false, powerPreference: 'high-performance', preserveDrawingBuffer: !!QS.get('shot') });
    if (!gl) return false;
    G.gl = gl;
    G.hdr = !!gl.getExtension('EXT_color_buffer_float') || !!gl.getExtension('EXT_color_buffer_half_float');
    gl.getExtension('OES_texture_float_linear');
    G.maxSamples = gl.getParameter(gl.MAX_SAMPLES) || 0;
    return true;
  };
  function compile(type, src, name) {
    const gl = G.gl, s = gl.createShader(type);
    gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(s), lines = src.split('\n');
      const m = /ERROR: \d+:(\d+)/.exec(log || ''), ln = m ? +m[1] : 0;
      console.error('shader ' + name + ':\n' + log + '\n' + lines.slice(Math.max(0, ln - 4), ln + 2).map((l, i) => (ln - 3 + i) + ': ' + l).join('\n'));
      throw new Error('shader compile failed: ' + name);
    }
    return s;
  }
  // a program: uniforms are found once and then set by name with u(name, value); the type comes from the program itself
  G.program = function (name, vs, fs) {
    const gl = G.gl, p = gl.createProgram();
    const head = '#version 300 es\nprecision highp float;\nprecision highp int;\nprecision highp sampler2DShadow;\n';
    gl.attachShader(p, compile(gl.VERTEX_SHADER, head + vs, name + '.vs'));
    gl.attachShader(p, compile(gl.FRAGMENT_SHADER, head + fs, name + '.fs'));
    const locs = ['aPos', 'aNrm', 'aCol', 'aUV', 'iA', 'iB', 'iC', 'iD'];
    locs.forEach((n, i) => gl.bindAttribLocation(p, i, n));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) { console.error(gl.getProgramInfoLog(p)); throw new Error('link failed: ' + name); }
    const U = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    let unit = 0;
    for (let i = 0; i < n; i++) {
      const info = gl.getActiveUniform(p, i), key = info.name.replace(/\[0\]$/, '');
      const u = { loc: gl.getUniformLocation(p, info.name), type: info.type, size: info.size };
      if (info.type === gl.SAMPLER_2D || info.type === gl.SAMPLER_2D_SHADOW || info.type === gl.SAMPLER_CUBE) u.unit = unit++;
      U[key] = u;
    }
    const prog = { p, U, name };
    prog.use = () => { if (G.prog !== prog) { gl.useProgram(p); G.prog = prog; } return prog; };
    prog.u = (k, v) => {
      const u = U[k]; if (!u) return prog;
      switch (u.type) {
        case gl.FLOAT: u.size > 1 ? gl.uniform1fv(u.loc, v) : gl.uniform1f(u.loc, v); break;
        case gl.FLOAT_VEC2: gl.uniform2fv(u.loc, v); break;
        case gl.FLOAT_VEC3: gl.uniform3fv(u.loc, v); break;
        case gl.FLOAT_VEC4: gl.uniform4fv(u.loc, v); break;
        case gl.FLOAT_MAT4: gl.uniformMatrix4fv(u.loc, false, v); break;
        case gl.FLOAT_MAT3: gl.uniformMatrix3fv(u.loc, false, v); break;
        case gl.INT: case gl.BOOL: gl.uniform1i(u.loc, v); break;
        case gl.SAMPLER_2D: case gl.SAMPLER_2D_SHADOW: case gl.SAMPLER_CUBE:
          gl.activeTexture(gl.TEXTURE0 + u.unit); gl.bindTexture(u.type === gl.SAMPLER_CUBE ? gl.TEXTURE_CUBE_MAP : gl.TEXTURE_2D, v); gl.uniform1i(u.loc, u.unit); break;
      }
      return prog;
    };
    return prog;
  };
  // a mesh: interleaved float attributes. layout: [[location, size], ...]; optional index array; optional per-instance buffer
  G.mesh = function (data, layout, index, opts = {}) {
    const gl = G.gl, vao = gl.createVertexArray(); gl.bindVertexArray(vao);
    const vb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vb);
    gl.bufferData(gl.ARRAY_BUFFER, data instanceof Float32Array ? data : new Float32Array(data), opts.dynamic ? gl.DYNAMIC_DRAW : gl.STATIC_DRAW);
    const stride = layout.reduce((a, l) => a + l[1], 0) * 4; let off = 0;
    for (const [loc, size] of layout) { gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, gl.FLOAT, false, stride, off); off += size * 4; }
    const m = { vao, vb, count: data.length / (stride / 4), mode: opts.mode || gl.TRIANGLES, stride, instances: 0 };
    if (index) {
      const ib = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
      const big = index.length > 65535 || index.some?.(i => i > 65535);
      const arr = big ? new Uint32Array(index) : new Uint16Array(index);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, arr, gl.STATIC_DRAW);
      m.ib = ib; m.count = index.length; m.itype = big ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT;
    }
    if (opts.inst) {             // per-instance attributes: inst = [[location, size], ...], capacity
      const iv = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, iv);
      const istride = opts.inst.reduce((a, l) => a + l[1], 0);
      gl.bufferData(gl.ARRAY_BUFFER, opts.cap * istride * 4, gl.DYNAMIC_DRAW); let io = 0;
      for (const [loc, size] of opts.inst) { gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, gl.FLOAT, false, istride * 4, io); gl.vertexAttribDivisor(loc, 1); io += size * 4; }
      m.iv = iv; m.istride = istride; m.cap = opts.cap;
    }
    gl.bindVertexArray(null);
    return m;
  };
  G.setInstances = function (m, arr, n) {
    const gl = G.gl; gl.bindBuffer(gl.ARRAY_BUFFER, m.iv); gl.bufferSubData(gl.ARRAY_BUFFER, 0, arr, 0, n * m.istride); m.instances = n;
  };
  G.draw = function (m, n) {
    const gl = G.gl; gl.bindVertexArray(m.vao);
    const inst = m.iv ? (n !== undefined ? n : m.instances) : 0;
    if (m.iv && !inst) return;
    if (m.ib) { inst ? gl.drawElementsInstanced(m.mode, m.count, m.itype, 0, inst) : gl.drawElements(m.mode, m.count, m.itype, 0); }
    else { inst ? gl.drawArraysInstanced(m.mode, 0, m.count, inst) : gl.drawArrays(m.mode, 0, m.count); }
  };
  G.tex = function (w, h, o = {}) {
    const gl = G.gl, t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    const fmt = o.fmt || (G.hdr ? 'rgba16f' : 'rgba8');
    const F = { rgba16f: [gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT], rgba8: [gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE], depth: [gl.DEPTH_COMPONENT24, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT] }[fmt];
    gl.texImage2D(gl.TEXTURE_2D, 0, F[0], w, h, 0, F[1], F[2], o.data || null);
    const filt = o.nearest ? gl.NEAREST : gl.LINEAR;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, o.mip ? gl.LINEAR_MIPMAP_LINEAR : filt);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filt);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, o.repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, o.repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE);
    if (fmt === 'depth' && o.compare) {
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
    }
    return t;
  };
  // a texture from a 2D canvas drawn by code (numbers, sponsor words)
  G.canvasTex = function (cv) {
    const gl = G.gl, t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, cv);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const af = gl.getExtension('EXT_texture_filter_anisotropic'); if (af) gl.texParameterf(gl.TEXTURE_2D, af.TEXTURE_MAX_ANISOTROPY_EXT, 8);
    return t;
  };
  // a render target: color texture (+ depth). msaa > 0 draws into multisampled renderbuffers and resolves to the texture
  G.target = function (w, h, o = {}) {
    const gl = G.gl, rt = { w, h, fb: gl.createFramebuffer() };
    rt.color = o.noColor ? null : G.tex(w, h, { fmt: o.fmt });
    gl.bindFramebuffer(gl.FRAMEBUFFER, rt.fb);
    if (rt.color) gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, rt.color, 0);
    if (o.depthTex) { rt.depth = G.tex(w, h, { fmt: 'depth', compare: o.compare }); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, rt.depth, 0); }
    else if (o.depth) { const rb = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, rb); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, rb); rt.rbd = rb; }
    if (o.noColor) { gl.drawBuffers([gl.NONE]); gl.readBuffer(gl.NONE); }
    if (o.msaa) {
      rt.ms = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, rt.ms);
      const fmt = (o.fmt || (G.hdr ? 'rgba16f' : 'rgba8')) === 'rgba16f' ? gl.RGBA16F : gl.RGBA8;
      const c = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, c); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, o.msaa, fmt, w, h);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, c);
      const d = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, d); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, o.msaa, gl.DEPTH_COMPONENT24, w, h);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, d);
      rt.msRb = [c, d];
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) { gl.deleteFramebuffer(rt.ms); rt.ms = null; }
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return rt;
  };
  G.freeTarget = function (rt) {
    if (!rt) return; const gl = G.gl;
    gl.deleteFramebuffer(rt.fb); if (rt.ms) gl.deleteFramebuffer(rt.ms);
    if (rt.color) gl.deleteTexture(rt.color); if (rt.depth) gl.deleteTexture(rt.depth); if (rt.rbd) gl.deleteRenderbuffer(rt.rbd);
    (rt.msRb || []).forEach(r => gl.deleteRenderbuffer(r));
  };
  G.bind = function (rt) {
    const gl = G.gl;
    if (!rt) { gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight); return; }
    gl.bindFramebuffer(gl.FRAMEBUFFER, rt.ms || rt.fb); gl.viewport(0, 0, rt.w, rt.h);
  };
  G.resolve = function (rt) {
    if (!rt.ms) return; const gl = G.gl;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, rt.ms); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, rt.fb);
    gl.blitFramebuffer(0, 0, rt.w, rt.h, 0, 0, rt.w, rt.h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  };
  G.fsTri = null;  // set in init of post
  return G;
})();

// ===== 02_shaders.js =====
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

// ===== 03_world.js =====
// ---------------------------------------------------------------- the world: an endless road through snow forest
// The road is a curve written as a function of distance s: its heading is a sum of slow waves (never more than ~80 degrees off north,
// so it never turns back on itself), its height a soft noise. Samples every DS metres live in a ring; chunks of road mesh,
// square tiles of ground and the trees on them are made ahead of the car and thrown away behind it, so memory stays flat.
const Road = (() => {
  const R = { DS: 2, CAP: 2048, n0: 0, n1: 0, HW: 5.6, BANK: 8.2 };
  const X = new Float64Array(R.CAP), Y = new Float64Array(R.CAP), Z = new Float64Array(R.CAP), H = new Float64Array(R.CAP), K = new Float64Array(R.CAP);
  const seedA = 0.37, seedB = 1.91;
  // heading and height as closed forms of s
  const env = (s, k) => 0.55 + 0.45 * Noise.n2(s / 700, k);
  R.heading = s => {
    const raw = 0.7 * Math.sin(s / 300 + seedA) * env(s, 3.1) + 0.62 * Math.sin(s / 104 + seedB) * env(s, 7.7) + 0.66 * Math.sin(s / 44 + 0.4) * env(s, 11.3) * smooth(-0.25, 0.25, Noise.n2(s / 380, 2.2)) + 0.25 * Math.sin(s / 1900);
    return 1.4 * Math.tanh(raw / 1.4);
  };
  R.height = s => 9 * Noise.fbm(s / 650, 4.4, 3) + 2.5 * Math.sin(s / 240 + 1);
  const idx = n => ((n % R.CAP) + R.CAP) % R.CAP;
  R.reset = function () {
    R.n0 = 0; R.n1 = 0; X[0] = 0; Z[0] = 0; Y[0] = R.height(0); H[0] = R.heading(0); K[0] = 0; R.n1 = 1;
    Grid.clear(); Grid.add(0, 0, 0);
  };
  // extend the road to s1 (and forget what lies more than 'keep' behind sBack)
  R.extend = function (sAhead, sBack) {
    const nA = Math.ceil(sAhead / R.DS);
    while (R.n1 <= nA) {
      const n = R.n1, p = idx(n - 1), i = idx(n), s = n * R.DS, hm = R.heading(s - R.DS / 2);
      X[i] = X[p] + Math.sin(hm) * R.DS; Z[i] = Z[p] + Math.cos(hm) * R.DS; Y[i] = R.height(s); H[i] = R.heading(s);
      K[i] = (R.heading(s + 1) - R.heading(s - 1)) / 2;
      if (n - R.n0 >= R.CAP) { Grid.remove(R.n0); R.n0++; }
      Grid.add(n, X[i], Z[i]); R.n1++;
    }
    const nB = Math.floor(sBack / R.DS);
    while (R.n0 < nB && R.n0 < R.n1 - 2) { Grid.remove(R.n0); R.n0++; }
  };
  R.has = n => n >= R.n0 && n < R.n1;
  // the frame at distance s: position on the centre line, forward, left, up (with a little bank into the curves)
  R.frame = function (s) {
    const f = s / R.DS, n = clamp(Math.floor(f), R.n0, R.n1 - 2), t = clamp(f - n, 0, 1), a = idx(n), b = idx(n + 1);
    const x = lerp(X[a], X[b], t), y = lerp(Y[a], Y[b], t), z = lerp(Z[a], Z[b], t), h = lerp(H[a], H[b], t), k = lerp(K[a], K[b], t);
    const fwd = [Math.sin(h), (Y[b] - Y[a]) / R.DS, Math.cos(h)], left = [Math.cos(h), 0, -Math.sin(h)];
    const bank = clamp(-k * 9, -0.05, 0.05);
    const up = V3.norm([left[0] * bank, 1, left[2] * bank]);
    return { p: [x, y, z], fwd: V3.norm(fwd), left, up, h, k, bank, s };
  };
  // the cross-section: height of the road surface (with the plough banks) at a lateral offset d
  R.bankH = (s, d) => { const ad = Math.abs(d), side = d > 0 ? 1 : -1; const wob = 0.25 * Noise.n2(s / 14, side * 9.1) + 0.15 * Noise.n2(s / 4.3, side * 3.3);
    return (0.95 + wob) * Math.exp(-Math.pow((ad - 9.6) / 1.15, 2)) - 0.004 * Math.min(ad, 6) ** 2 - Math.max(0, ad - 11.5) * 0.12; };
  R.surf = function (s, d) { const f = R.frame(s); return f.p[1] + d * f.bank + R.bankH(s, d); };
  // nearest point of the road to (x, z): local search from a hint (the car moves a few samples per frame)
  R.locate = function (x, z, hint) {
    let best = 1e18, bn = clamp(hint == null ? R.n0 : Math.round(hint / R.DS), R.n0, R.n1 - 1);
    if (hint == null) { const g = Grid.nearest(x, z, 80); if (g >= 0) bn = g; }
    for (let it = 0; it < 200; it++) {
      let moved = false;
      for (const dn of [-1, 1]) { const n = bn + dn; if (!R.has(n)) continue; const i = idx(n), d = (X[i] - x) ** 2 + (Z[i] - z) ** 2; const j = idx(bn), d0 = (X[j] - x) ** 2 + (Z[j] - z) ** 2; if (d < d0) { bn = n; moved = true; break; } }
      if (!moved) break;
    }
    // project onto the segment either side
    let res = null;
    for (const n of [bn - 1, bn]) { if (!R.has(n) || !R.has(n + 1)) continue; const a = idx(n), b = idx(n + 1);
      const ex = X[b] - X[a], ez = Z[b] - Z[a], L2 = ex * ex + ez * ez, t = clamp(((x - X[a]) * ex + (z - Z[a]) * ez) / L2, 0, 1);
      const px = X[a] + ex * t, pz = Z[a] + ez * t, d2 = (x - px) ** 2 + (z - pz) ** 2;
      if (d2 < best) { best = d2; const s = (n + t) * R.DS, h = Math.atan2(ex, ez); const lx = Math.cos(h), lz = -Math.sin(h); res = { s, d: (x - px) * lx + (z - pz) * lz }; } }
    return res || { s: bn * R.DS, d: 0 };
  };
  // distance from (x, z) to the road centre line (for the ground and the trees); far = 'big'
  R.dist = function (x, z, big = 90) {
    const n = Grid.nearest(x, z, big); if (n < 0) return { d: big, y: null };
    let best = 1e18, by = 0;
    for (let k = -3; k <= 3; k++) { const m = n + k; if (!R.has(m) || !R.has(m + 1)) continue; const a = idx(m), b = idx(m + 1);
      const ex = X[b] - X[a], ez = Z[b] - Z[a], L2 = ex * ex + ez * ez, t = clamp(((x - X[a]) * ex + (z - Z[a]) * ez) / L2, 0, 1);
      const d2 = (x - X[a] - ex * t) ** 2 + (z - Z[a] - ez * t) ** 2; if (d2 < best) { best = d2; by = lerp(Y[a], Y[b], t); } }
    return { d: Math.sqrt(best), y: by };
  };
  R.pt = n => { const i = idx(n); return [X[i], Y[i], Z[i]]; };
  return R;
})();
// a spatial hash of road samples (cells of 24 m) for distance queries
const Grid = (() => {
  const C = 24, G = { map: new Map() }, key = (i, j) => i * 100003 + j;
  G.clear = () => G.map.clear();
  const where = new Map();
  G.add = (n, x, z) => { const k = key(Math.floor(x / C), Math.floor(z / C)); let a = G.map.get(k); if (!a) G.map.set(k, a = []); a.push(n); where.set(n, k); };
  G.remove = n => { const k = where.get(n); if (k === undefined) return; const a = G.map.get(k); if (a) { const i = a.indexOf(n); if (i >= 0) a.splice(i, 1); if (!a.length) G.map.delete(k); } where.delete(n); };
  G.nearest = (x, z, r) => {
    const ci = Math.floor(x / C), cj = Math.floor(z / C), rr = Math.ceil(r / C); let best = r * r, bn = -1;
    for (let i = ci - rr; i <= ci + rr; i++) for (let j = cj - rr; j <= cj + rr; j++) { const a = G.map.get(key(i, j)); if (!a) continue;
      for (const n of a) { const p = Road.pt(n), d = (p[0] - x) ** 2 + (p[2] - z) ** 2; if (d < best) { best = d; bn = n; } } }
    return bn;
  };
  return G;
})();

// ---------------------------------------------------------------- chunks and tiles
const World = (() => {
  const W = { chunks: new Map(), tiles: new Map(), CH: 32, TILE: 96, TN: 25, treeR: 520, hiR: 130, density: 1 };
  // the ground's own shape away from the road: rolling hills, a few deeper hollows
  W.natural = (x, z) => 28 * Noise.fbm(x / 520, z / 520, 4) + 10 * Noise.fbm(x / 140 + 7, z / 140, 3) - 6;
  W.groundH = function (x, z) {
    const r = Road.dist(x, z, 90), nat = W.natural(x, z);
    if (r.y === null) return nat;
    const t = smooth(13, 70, r.d), near = r.y - 0.55 - Math.max(0, r.d - 11.5) * 0.1;
    return lerp(Math.min(near + 0.4, near + (nat - r.y) * 0.05), nat + (r.y - nat) * Math.exp(-r.d / 120) * 0.6, t);
  };
  // forest density: big woods and open snowfields
  W.forest = (x, z) => smooth(-0.12, 0.22, Noise.fbm(x / 260 + 31, z / 260 - 17, 3)) * (0.35 + 0.65 * smooth(-0.3, 0.2, Noise.n2(x / 60, z / 60)));
  // ---- a chunk of road: the surface out to the plough banks and the ground join, and the marker poles
  W.makeChunk = function (c) {
    const N = W.CH, D = [-17, -13.5, -11.6, -10.6, -9.7, -8.8, -7.9, -7.0, -6.2, -5.6, -4.6, -3.4, -2.3, -1.15, 0, 1.15, 2.3, 3.4, 4.6, 5.6, 6.2, 7.0, 7.9, 8.8, 9.7, 10.6, 11.6, 13.5, 17];
    const v = [], ix = [], ND = D.length, s0 = c * N * Road.DS, base = Math.floor(s0 / 512) * 512;
    const rows = [];
    for (let i = 0; i <= N; i++) {
      const s = s0 + i * Road.DS, f = Road.frame(s), row = [];
      for (let j = 0; j < ND; j++) { const d = D[j]; let y = f.p[1] + d * f.bank + Road.bankH(s, d);
        if (Math.abs(d) > 16) { const gx = f.p[0] + f.left[0] * d, gz = f.p[2] + f.left[2] * d; y = Math.min(y, W.groundH(gx, gz) + 0.1); }
        row.push([f.p[0] + f.left[0] * d, y, f.p[2] + f.left[2] * d]); }
      rows.push(row);
    }
    for (let i = 0; i <= N; i++) for (let j = 0; j < ND; j++) {
      const p = rows[i][j], a = rows[Math.min(i + 1, N)][j], b = rows[Math.max(i - 1, 0)][j], cc = rows[i][Math.min(j + 1, ND - 1)], dd = rows[i][Math.max(j - 1, 0)];
      const n = V3.norm(V3.cross(V3.sub(a, b), V3.sub(cc, dd)));
      const s = s0 + i * Road.DS;
      v.push(p[0], p[1], p[2], n[0], n[1], n[2], 0, 0, 0, 0, s - base, D[j]);
    }
    for (let i = 0; i < N; i++) for (let j = 0; j < ND - 1; j++) { const a = i * ND + j, b = a + ND; ix.push(a, b, a + 1, a + 1, b, b + 1); }
    // marker poles: orange, every 48 m, each side, at the inner foot of the bank
    for (let i = 0; i < N; i += 24) {
      const s = s0 + i * Road.DS;
      for (const side of [-1, 1]) {
        const d = side * 7.6, f = Road.frame(s), y0 = f.p[1] + d * f.bank + Road.bankH(s, d) - 0.1, p = [f.p[0] + f.left[0] * d, y0, f.p[2] + f.left[2] * d];
        const box = (h0, h1, band) => { const r = 0.045, ex = f.left, ez = [f.fwd[0], 0, f.fwd[2]];
          const P = (a, b, h) => [p[0] + ex[0] * a * r + ez[0] * b * r, p[1] + h, p[2] + ex[2] * a * r + ez[2] * b * r];
          const faces = [[[-1, -1], [1, -1], [0, -1]], [[1, -1], [1, 1], [1, 0]], [[1, 1], [-1, 1], [0, 1]], [[-1, 1], [-1, -1], [-1, 0]]];
          for (const [A, B, Nn] of faces) { const k = v.length / 12, nrm = V3.norm([ex[0] * Nn[0] + ez[0] * Nn[1], 0, ex[2] * Nn[0] + ez[2] * Nn[1]]);
            for (const [q, h] of [[A, h0], [B, h0], [B, h1], [A, h1]]) { const pp = P(q[0], q[1], h); v.push(pp[0], pp[1], pp[2], nrm[0], nrm[1], nrm[2], 1, band, 0, 0, 0, 0); }
            ix.push(k, k + 1, k + 2, k, k + 2, k + 3); }
        };
        box(0, 1.45, 0); box(1.45, 1.62, 1); box(1.62, 1.8, 0);
      }
    }
    return { mesh: GL.mesh(v, [[0, 3], [1, 3], [2, 4], [3, 2]], ix), s0 };
  };
  // ---- a tile of ground (with its trees)
  W.makeTile = function (ti, tj) {
    const T = W.TILE, n = W.TN, x0 = ti * T, z0 = tj * T, st = T / (n - 1), hs = [];
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) hs.push(W.groundH(x0 + i * st, z0 + j * st));
    const v = [], ix = [], hAt = (i, j) => hs[clamp(j, 0, n - 1) * n + clamp(i, 0, n - 1)];
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const x = x0 + i * st, z = z0 + j * st, y = hAt(i, j);
      const hl = i > 0 ? hAt(i - 1, j) : W.groundH(x - st, z), hr = i < n - 1 ? hAt(i + 1, j) : W.groundH(x + st, z);
      const hd = j > 0 ? hAt(i, j - 1) : W.groundH(x, z - st), hu = j < n - 1 ? hAt(i, j + 1) : W.groundH(x, z + st);
      const nn = V3.norm([hl - hr, 2 * st, hd - hu]);
      v.push(x, y, z, nn[0], nn[1], nn[2], i * st, j * st);
    }
    for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) { const a = j * n + i; ix.push(a, a + n, a + 1, a + 1, a + n, a + n + 1); }
    const mesh = GL.mesh(v, [[0, 3], [1, 3], [3, 2]], ix);
    // trees: a jittered grid, kept where the wood is thick and clear of the road
    const rng = RNG((ti * 73856093) ^ (tj * 19349663)), tr = [], G = 6.2, m = Math.floor(T / G);
    for (let b = 0; b < m; b++) for (let a = 0; a < m; a++) {
      const x = x0 + (a + rng()) * G, z = z0 + (b + rng()) * G, fd = W.forest(x, z), r1 = rng(), r2 = rng(), r3 = rng(), r4 = rng();
      if (r1 > fd * W.density) continue;
      const rd = Road.dist(x, z, 30);
      if (rd.d < 12.5 + r2 * 6) continue;
      const fx = (x - x0) / st, fz = (z - z0) / st, i = Math.floor(fx), j = Math.floor(fz), u = fx - i, w = fz - j;
      const y = lerp(lerp(hAt(i, j), hAt(i + 1, j), u), lerp(hAt(i, j + 1), hAt(i + 1, j + 1), u), w);
      const sc = (0.55 + 0.75 * r3 * r3) * (rd.d < 22 ? 0.85 : 1);
      tr.push(x, y - 0.2, z, sc, r4 * TAU, rng(), (rng() - 0.5) * 1.2, 0.55 + 0.45 * rng());
    }
    return { mesh, trees: new Float32Array(tr), nTrees: tr.length / 8, x: x0 + T / 2, z: z0 + T / 2, inst: null };
  };
  W.free = m => { if (!m) return; const gl = GL.gl; gl.deleteVertexArray(m.vao); gl.deleteBuffer(m.vb); if (m.ib) gl.deleteBuffer(m.ib); if (m.iv) gl.deleteBuffer(m.iv); };
  W.reset = function () {
    for (const c of W.chunks.values()) W.free(c.mesh); for (const t of W.tiles.values()) W.free(t.mesh); W.chunks.clear(); W.tiles.clear();
    Road.reset(); Road.extend(1500, 0);
  };
  // keep the world around the car: road samples, chunks of road, tiles of ground. budget: a few new things per frame
  W.update = function (s, pos, fwd, budget = 3) {
    Road.extend(s + 1500, s - 700);
    const c0 = Math.max(0, Math.floor((s - 260) / (W.CH * Road.DS))), c1 = Math.floor((s + 1100) / (W.CH * Road.DS));
    for (const [k, c] of W.chunks) if (k < c0 - 1 || k > c1 + 1) { W.free(c.mesh); W.chunks.delete(k); }
    let made = 0;
    for (let k = c0; k <= c1 && made < budget + 2; k++) if (!W.chunks.has(k)) { W.chunks.set(k, W.makeChunk(k)); made++; }
    // tiles: everything within reach ahead, a little behind
    const T = W.TILE, R = W.treeR + 160, ci = Math.floor(pos[0] / T), cj = Math.floor(pos[2] / T), rr = Math.ceil(R / T);
    for (const [k, t] of W.tiles) { const dx = t.x - pos[0], dz = t.z - pos[2], d = Math.hypot(dx, dz), ahead = dx * fwd[0] + dz * fwd[2];
      if (d > R + T * 1.5 || (ahead < -260 && d > 300)) { W.free(t.mesh); if (t.inst) W.free(t.inst); W.tiles.delete(k); } }
    const want = [];
    for (let i = ci - rr; i <= ci + rr; i++) for (let j = cj - rr; j <= cj + rr; j++) {
      const k = i * 100003 + j; if (W.tiles.has(k)) continue;
      const x = (i + 0.5) * T, z = (j + 0.5) * T, dx = x - pos[0], dz = z - pos[2], d = Math.hypot(dx, dz), ahead = dx * fwd[0] + dz * fwd[2];
      if (d > R || (ahead < -200 && d > 240)) continue;
      want.push([d - ahead * 0.5, i, j, k]);
    }
    want.sort((a, b) => a[0] - b[0]);
    for (let q = 0; q < want.length && made < budget + 2; q++) { const [, i, j, k] = want[q]; W.tiles.set(k, W.makeTile(i, j)); made++; }
    return made;
  };
  return W;
})();

// ===== 04_meshes.js =====
// ---------------------------------------------------------------- meshes, all made here: the car, its wheels, spruces, the far ranges
const Meshes = (() => {
  const M = {};
  M.car = function (kind) {            // a low wedge supercar, all creases and flat planes. kind 1 carries a wing
    const v = [], ix = [], ng = kind === 1, Lh = 2.42;
    const c4 = (p0, p1, p2, p3, t) => { const t2 = t * t, t3 = t2 * t; return 0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3); };
    const prof = pts => z => { if (z <= pts[0][0]) return pts[0][1]; const n = pts.length; if (z >= pts[n - 1][0]) return pts[n - 1][1];
      let i = 0; while (pts[i + 1][0] < z) i++; const a = pts[Math.max(i - 1, 0)], b = pts[i], c = pts[i + 1], d = pts[Math.min(i + 2, n - 1)]; return c4(a[1], b[1], c[1], d[1], (z - b[0]) / (c[0] - b[0])); };
    // side view: a straight wedge from the nose to the windscreen, a long engine cover, a cut-off tail
    const deck = prof([[-2.42, 0.86], [-2.0, 0.89], [-1.2, 0.88], [-0.4, 0.84], [0.4, 0.78], [0.95, 0.73], [1.45, 0.635], [2.0, 0.53], [2.42, 0.42]]);
    const roofP = [[-2.25, 0.88], [-1.6, 0.98], [-0.9, 1.07], [-0.4, 1.12], [0.05, 1.11], [0.55, 0.96], [1.05, 0.75]];
    const roofF = prof(roofP), roof = z => (z < roofP[0][0] || z > roofP[roofP.length - 1][0]) ? 0 : roofF(z);
    const hump = z => 0.15 * Math.exp(-Math.pow((z - 1.45) / 0.5, 2)) + 0.07 * Math.exp(-Math.pow((z + 1.45) / 0.6, 2));     // the fenders stand up over the wheels
    const width = z => 1.0 * (1 - 0.2 * Math.pow(smooth(1.55, 2.42, z), 1.2) - 0.1 * smooth(-1.7, -2.42, z)) + 0.035 * (Math.exp(-Math.pow((z - 1.45) / 0.55, 2)) + Math.exp(-Math.pow((z + 1.45) / 0.6, 2)));
    const NZ = 120, sect = [];
    for (let i = 0; i <= NZ; i++) {
      const u = i / NZ * 2 - 1, z = Lh * (u * 1.2 - u * u * u * 0.2), w = width(z), dk = deck(z), cr = dk + hump(z), rf = Math.max(roof(z), dk), cab = rf - dk;
      const k = Math.min(1, cab / 0.1), wt = w * 0.6, b0 = 0.12 + smooth(1.8, 2.42, z) * 0.08 + smooth(-1.9, -2.42, z) * 0.16;
      const sl = cab > 0.05 && (z > 0.12 || (z < -0.86 && z > -1.12)) ? 1 : 0, gl = cab > 0.12 && z > -0.86 && z < 0.98 ? 1 : 0;
      const P = [[0, b0], [w * 0.8, b0], [w - 0.05, b0 + 0.035], [w - 0.03, b0 + 0.13], [w, lerp(b0, cr, 0.42)], [w - 0.06, cr - 0.065], [w - 0.14, cr],
        [lerp(w * 0.6, wt + 0.1, k), dk + 0.02 * k], [lerp(w * 0.33, wt - 0.08, k), lerp(dk - 0.012, rf - 0.035, k)], [0, lerp(dk - 0.02, rf, k)]];
      const part = [0, 0, 0, 0, 0, 0, 0, gl, sl];
      const half = [];                 // every segment gets its own two vertices: the creases stay sharp, the parts stay crisp
      for (let s = 0; s < P.length - 1; s++) half.push([P[s][0], P[s][1], part[s]], [P[s + 1][0], P[s + 1][1], part[s]]);
      const ring = half.map(h => [Math.max(h[0], 0), h[1], z, h[2]]);
      for (let q = half.length - 1; q >= 0; q--) ring.push([-Math.max(half[q][0], 0), half[q][1], z, half[q][2]]);
      sect.push(ring);
    }
    const NR = sect[0].length, P = (i, q) => sect[clamp(i, 0, NZ)][(q + NR) % NR];
    for (let i = 0; i <= NZ; i++) for (let q = 0; q <= NR; q++) {
      const p = P(i, q), a = P(i + 1, q), b2 = P(i - 1, q), c = P(i, q + 1), d = P(i, q - 1);
      let n = V3.cross(V3.sub(c, d), V3.sub(a, b2)); if (V3.len(n) < 1e-7) n = [0, 1, 0]; n = V3.norm(n);
      if (i === 0) n = V3.norm(V3.add(n, [0, 0, -0.6])); if (i === NZ) n = V3.norm(V3.add(n, [0, 0, 0.6]));
      v.push(p[0], p[1], p[2], n[0], n[1], n[2], p[3], lerp(0.45, 1, smooth(0.12, 0.5, p[1])), 0, 0, i / NZ, q / NR);
    }
    for (let i = 0; i < NZ; i++) for (let q = 0; q < NR; q++) { const a = i * (NR + 1) + q, b2 = a + NR + 1; ix.push(a, a + 1, b2, a + 1, b2 + 1, b2); }
    for (const i of [0, NZ]) {
      const base = v.length / 12, zz = sect[i][0][2], nz = i ? 1 : -1; let cy = 0; for (const p of sect[i]) cy += p[1]; cy /= NR;
      v.push(0, cy, zz, 0, 0, nz, 0, 0.8, 0, 0, i ? 1 : 0, 0);
      for (let q = 0; q <= NR; q++) { const p = sect[i][q % NR]; v.push(p[0], p[1], zz, 0, 0, nz, 0, 0.8, 0, 0, i ? 1 : 0, 0); }
      for (let q = 0; q < NR; q++) i ? ix.push(base, base + 1 + q + 1, base + 1 + q) : ix.push(base, base + 1 + q, base + 1 + q + 1);
    }
    const box = (cx, cy, cz, sx, sy, sz, part, ao = 1) => {
      const x0 = cx - sx / 2, x1 = cx + sx / 2, y0 = cy - sy / 2, y1 = cy + sy / 2, z0 = cz - sz / 2, z1 = cz + sz / 2;
      const F = [[[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1]], [[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1]],
        [[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0]], [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0]],
        [[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [0, 1, 0]], [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, -1, 0]]];
      for (const f of F) { const base = v.length / 12; for (let k = 0; k < 4; k++) v.push(f[k][0], f[k][1], f[k][2], f[4][0], f[4][1], f[4][2], part, ao, 0, 0, 0, 0); ix.push(base, base + 1, base + 2, base, base + 2, base + 3); }
    };
    if (ng) { box(0, 1.16, -2.15, 1.86, 0.025, 0.32, 2); for (const sd of [1, -1]) { box(sd * 0.93, 1.09, -2.15, 0.025, 0.2, 0.4, 2); box(sd * 0.42, 1.03, -2.1, 0.035, 0.24, 0.12, 2); } }
    else box(0, 0.905, -2.36, 1.7, 0.03, 0.12, 2);           // a lip spoiler on the tail
    const mz = 0.72, my = deck(mz) + 0.07;
    for (const sd of [1, -1]) { box(sd * 0.86, my, mz, 0.12, 0.055, 0.085, 7); box(sd * 0.76, my - 0.02, mz + 0.01, 0.1, 0.02, 0.04, 2); }
    for (const sd of [0.11, -0.11]) box(sd, 0.29, -2.4, 0.13, 0.09, 0.08, 6);   // centre exhaust in the diffuser
    for (const sd of [0.62, 0.36, -0.36, -0.62]) box(sd, 0.31, -2.25, 0.02, 0.11, 0.36, 2);   // diffuser fins
    return GL.mesh(v, [[0, 3], [1, 3], [2, 4], [3, 2]], ix);
  };
  // a wheel: axis along x, the outside face at +x. The rim's spokes are painted in the shader
  M.wheel = function () {
    const v = [], ix = [], R = 0.345, r = 0.262, w = 0.28, seg = 28;
    const ring = (x, rad, nx, part, ao) => { const base = v.length / 12; for (let i = 0; i <= seg; i++) { const a = i / seg * TAU; v.push(x, Math.cos(a) * rad, Math.sin(a) * rad, nx[0], nx[1] * Math.cos(a), nx[1] * Math.sin(a), part, ao, 0, 0, 0, 0); } return base; };
    const band = (a, b2) => { for (let i = 0; i < seg; i++) ix.push(a + i, b2 + i, a + i + 1, a + i + 1, b2 + i, b2 + i + 1); };
    band(ring(-w / 2, R - 0.012, [-0.4, 0.9], 2, 0.7), ring(-w / 2 + 0.03, R, [0, 1], 2, 0.9)); band(ring(-w / 2 + 0.03, R, [0, 1], 2, 0.9), ring(w / 2 - 0.03, R, [0, 1], 2, 1));
    band(ring(w / 2 - 0.03, R, [0.5, 0.86], 2, 1), ring(w / 2, R - 0.03, [0.9, 0.4], 2, 1)); band(ring(w / 2, R - 0.03, [1, 0], 2, 1), ring(w / 2 - 0.004, r, [1, 0], 2, 1));
    band(ring(w / 2 - 0.004, r, [0.3, -0.95], 3, 0.9), ring(w / 2 - 0.05, r - 0.012, [0.3, -0.95], 3, 0.6));
    band(ring(w / 2 - 0.05, r - 0.012, [1, 0], 3, 1), ring(w / 2 - 0.035, 0.001, [1, 0], 3, 1));
    band(ring(-w / 2, R - 0.012, [-1, 0], 2, 0.5), ring(-w / 2, 0.001, [-1, 0], 2, 0.5));
    return GL.mesh(v, [[0, 3], [1, 3], [2, 4], [3, 2]], ix);
  };
  // ---- a spruce, 1 unit = 1 m at scale 1 (about 15 m tall). Tiers that droop, ragged edges, snow lying on each tier's top.
  // aCol: x part (0 needles, 1 trunk), y snow on this face, z height 0..1 (for sway and ao), w unused
  M.tree = function (tiers, seg, seed) {
    const v = [], ix = [], rng = RNG(seed), Ht = 15;
    const put = (p, n, part, snow, h) => { v.push(p[0], p[1], p[2], n[0], n[1], n[2], part, snow, h, 0); return v.length / 10 - 1; };
    // trunk
    for (let i = 0; i < 5; i++) { const a0 = i / 5 * TAU, a1 = (i + 1) / 5 * TAU, r = 0.28;
      const P = (a, y, rr) => [Math.cos(a) * rr, y, Math.sin(a) * rr], n0 = [Math.cos(a0), 0, Math.sin(a0)], n1 = [Math.cos(a1), 0, Math.sin(a1)];
      const k = put(P(a0, -0.5, r), n0, 1, 0, 0); put(P(a1, -0.5, r), n1, 1, 0, 0); put(P(a1, 3, r * 0.6), n1, 1, 0, 0.2); put(P(a0, 3, r * 0.6), n0, 1, 0, 0.2);
      ix.push(k, k + 1, k + 2, k, k + 2, k + 3); }
    for (let t = 0; t < tiers; t++) {
      const f = t / (tiers - 1), yb = lerp(1.6, Ht * 0.82, Math.pow(f, 0.92)), rb = lerp(3.6, 0.55, Math.pow(f, 0.85)) * (0.9 + rng() * 0.2), ht = lerp(3.2, 1.9, f) * (Ht / 15);
      const yt = yb + ht, sag = 0.45 + 0.3 * rng(), rot = rng() * TAU;
      const top = [], mid = [], edge = [];
      for (let i = 0; i <= seg; i++) {
        const a = rot + i / seg * TAU, jag = i === seg ? edge[0].j : 0.75 + 0.5 * rng(), c = Math.cos(a), s = Math.sin(a);
        top.push([c * rb * 0.1, yt, s * rb * 0.1]);
        mid.push([c * rb * 0.62 * (0.9 + 0.2 * jag), yb + ht * 0.28 + sag * 0.15, s * rb * 0.62 * (0.9 + 0.2 * jag)]);
        edge.push({ p: [c * rb * jag, yb - sag * jag, s * rb * jag], j: jag });
      }
      const hN = yb / (Ht * 1.05);
      for (let i = 0; i < seg; i++) {
        // upper face (snow), from the stem out to the bend, then the drooping skirt (needles below)
        const A = top[i], B = top[i + 1], C = mid[i + 1], D = mid[i], E = edge[i + 1].p, F = edge[i].p;
        // smooth normals round the tier: each vertex leans out along its own direction
        const rn = (p, up) => V3.norm([p[0] * up, 1, p[2] * up]);
        let k = put(A, rn(A, 2.2), 0, 1, hN); put(B, rn(B, 2.2), 0, 1, hN); put(C, rn(C, 0.5), 0, 0.9, hN); put(D, rn(D, 0.5), 0, 0.9, hN); ix.push(k, k + 1, k + 2, k, k + 2, k + 3);
        k = put(D, rn(D, 0.7), 0, 0.7, hN); put(C, rn(C, 0.7), 0, 0.7, hN); put(E, rn(E, 1.1), 0, 0.15, hN); put(F, rn(F, 1.1), 0, 0.15, hN); ix.push(k, k + 1, k + 2, k, k + 2, k + 3);
        // underside, dark
        const dn = [0, -1, 0]; k = put(F, dn, 0, 0, hN * 0.4); put(E, dn, 0, 0, hN * 0.4); put([0, yb + 0.3, 0], dn, 0, 0, hN * 0.2); ix.push(k, k + 1, k + 2);
      }
    }
    // the leader at the very top
    { const k = put([0, Ht * 0.82 + 2.2, 0], [0, 1, 0], 0, 0.6, 1); for (let i = 0; i < 4; i++) { const a = i / 4 * TAU; put([Math.cos(a) * 0.25, Ht * 0.82 + 0.6, Math.sin(a) * 0.25], [Math.cos(a), 0.3, Math.sin(a)], 0, 0.3, 1); }
      for (let i = 0; i < 4; i++) ix.push(k, k + 1 + i, k + 1 + (i + 1) % 4); }
    return { v, ix };
  };
  M.treeMesh = function (tiers, seg, cap) { const t = M.tree(tiers, seg, 7 + tiers); return GL.mesh(t.v, [[0, 3], [1, 3], [2, 4]], t.ix, { inst: [[4, 4], [5, 4]], cap }); };
  // ---- the far ranges: a ring (radius 2600, snowy peaks) and a nearer one (1300, low forested hills). Positions relative to the eye
  M.mountains = function () {
    const v = [], ix = [], SEG = 720;
    const ring = (R, part, hf) => {
      const rows = 6, base = v.length / 10, P = [];
      for (let i = 0; i <= SEG; i++) {
        const a = i / SEG * TAU, ca = Math.cos(a), sa = Math.sin(a), H = hf(a, ca, sa);
        for (let r = 0; r < rows; r++) { const t = r / (rows - 1), rr = R * (1 + (1 - t) * 0.04), h = t === 0 ? -80 : H * Math.pow(t, 0.9);
          P.push([sa * rr * (1 - t * 0.06), h, ca * rr * (1 - t * 0.06), t]); }
      }
      for (let i = 0; i <= SEG; i++) for (let r = 0; r < rows; r++) {
        const p = P[i * rows + r], q1 = P[Math.min(i + 1, SEG) * rows + r], q0 = P[Math.max(i - 1, 0) * rows + r], u1 = P[i * rows + Math.min(r + 1, rows - 1)], u0 = P[i * rows + Math.max(r - 1, 0)];
        let n = V3.norm(V3.cross(V3.sub(q1, q0), V3.sub(u1, u0))); if (n[0] * p[0] + n[2] * p[2] > 0) n = V3.mul(n, -1);
        v.push(p[0], p[1], p[2], n[0], n[1], n[2], part, p[3], 0, 0);
      }
      for (let i = 0; i < SEG; i++) for (let r = 0; r < rows - 1; r++) { const a = base + i * rows + r, b = a + rows; ix.push(a, a + 1, b, a + 1, b + 1, b); }
    };
    ring(2600, 0, (a, ca, sa) => 120 + 520 * Math.pow(Math.max(0, Noise.ridge(ca * 2.4 + 9, sa * 2.4, 5) - 0.32), 1.5) * (0.6 + 0.6 * Math.max(0, ca)) + 60 * Noise.fbm(ca * 9, sa * 9, 3));
    ring(1300, 1, (a, ca, sa) => 40 + 70 * Math.max(0, Noise.fbm(ca * 4 + 3, sa * 4, 4) + 0.3) + 8 * Math.abs(Math.sin(a * 900)) );
    return GL.mesh(v, [[0, 3], [1, 3], [2, 4]], ix);
  };
  M.blob = () => GL.mesh([-1.25, 0, -2.75, 1.25, 0, -2.75, 1.25, 0, 2.75, -1.25, 0, 2.75], [[0, 3]], [0, 2, 1, 0, 3, 2]);
  return M;
})();

// ===== 05_car.js =====
// ---------------------------------------------------------------- the car: an arcade model that is easy to hold and generous to slide
// Heading psi (forward = (sin psi, cos psi) on x/z; psi grows to the left). The velocity has its own direction phi.
// With grip, phi follows psi quickly; held in a drift, grip is low, the nose swings past the path and phi follows slowly,
// so the tail hangs out; let go and the body comes back into line, with a little shove out of the corner.
const Car = (() => {
  const C = {};
  C.make = function () {
    return { x: 0, z: 0, y: 0, psi: 0, phi: 0, v: 0, r: 0, s: 0, d: 0, beta: 0, steerVis: 0, wheel: 0, drifting: false, driftT: 0, driftDist: 0, lastDrift: 0, boost: 0,
      roll: 0, pitch: 0, latA: 0, rpm: 900, gear: 1, odo: 0, bankHit: 0, inSnow: 0, pos: [0, 0, 0], fwd: [0, 0, 1], left: [1, 0, 0], up: [0, 1, 0], M: M4.ident(), events: [], thr: 1, brake: 0 };
  };
  C.place = function (c, s, d) {
    const f = Road.frame(s); c.s = s; c.d = d; c.x = f.p[0] + f.left[0] * d; c.z = f.p[2] + f.left[2] * d; c.psi = c.phi = f.h; c.v = 30; c.r = 0; c.beta = 0;
    C.pose(c, 0);
  };
  C.VMAX = 46;          // m/s, about 165 km/h on the straights
  C.step = function (c, dt, inp) {
    const v0 = Math.max(c.v, 0.1), u = -clamp(inp.steer, -1, 1);
    // what the road does ahead: the speed it allows without sliding, the heading it wants
    const look = 14 + v0 * 0.45, kA = Math.max(Math.abs(Road.frame(c.s + look).k), Math.abs(Road.frame(c.s + look * 1.8).k) * 0.8);
    const hA = Road.heading(c.s + look);
    const drift = !!inp.drift && v0 > 13;
    if (drift && !c.drifting) { c.driftT = 0; c.driftDist = 0; c.events.push({ t: 'driftStart' }); }
    if (!drift && c.drifting) { if (c.driftT > 0.7) { c.boost = Math.min(1, 0.4 + c.driftT * 0.25); c.events.push({ t: 'driftEnd', dist: c.driftDist, time: c.driftT }); } }
    c.drifting = drift;
    if (drift) { c.driftT += dt; c.driftDist += v0 * dt; }
    // auto throttle: hold a cruise; ease off for a bend we cannot take with grip (unless sliding through it)
    const vCurve = Math.sqrt(19 / Math.max(kA, 1e-4)), vT = Math.min(C.VMAX + c.boost * 6, drift ? Math.max(vCurve * 1.25, 30) : Math.max(vCurve, 22));
    const acc = c.v < vT ? 6.5 * (1 - c.v / (C.VMAX + 10)) + 2.2 * c.boost : -Math.min(8, (c.v - vT) * 1.5);
    c.thr = c.v < vT ? 1 : 0; c.brake = c.v > vT + 2 ? 1 : 0;
    c.v += acc * dt;
    c.boost = Math.max(0, c.boost - dt * 0.9);
    // yaw: the stick, plus a hand that keeps the car pointing down the road when the stick is let go
    const assist = wrapAngle(hA - c.psi) * 1.7 - clamp(c.d, -6, 6) * 0.025 * (Math.abs(u) < 0.1 ? 1 : 0);
    const aw = Math.abs(u) < 0.1 ? 0.75 : 0.25;
    let rT;
    const k = drift ? 1.9 : 7.5, aMax = drift ? 15.5 : 20;
    if (drift) {
      // in a slide the stick sets how far the tail hangs out; the tyres decide how fast the path bends
      const kRoad = Road.frame(c.s + 12).k;
      const sg = Math.abs(u) > 0.1 ? Math.sign(u) : (Math.abs(c.beta) > 0.05 ? Math.sign(c.beta) : Math.sign(kRoad || 1));
      const betaT = sg * (Math.abs(u) > 0.1 ? 0.26 + 0.46 * Math.abs(u) : 0.3) + clamp(assist, -0.6, 0.6) * 0.25;
      const pathRate = clamp(c.beta * k, -aMax / v0, aMax / v0);
      if (c.driftT < dt * 1.5 && Math.abs(c.beta) < 0.15) c.r += sg * 0.9;      // the flick that breaks the tail loose
      rT = pathRate + (betaT - c.beta) * 5;
    }
    else { const rMax = 19 / v0; rT = clamp(u * rMax * 1.15 + assist * aw, -rMax * 1.25, rMax * 1.25); }
    c.r = damp(c.r, rT, drift ? 6 : 8, dt);
    // after a slide, the body swings back into line
    c.beta = wrapAngle(c.psi - c.phi);
    if (!drift) c.r -= c.beta * 5 * dt;
    c.psi += c.r * dt;
    c.beta = wrapAngle(c.psi - c.phi);
    if (Math.abs(c.beta) > 0.95) { c.psi = c.phi + Math.sign(c.beta) * 0.95; c.r *= 0.9; c.beta = Math.sign(c.beta) * 0.95; }
    // the path follows the nose, limited by what the tyres can hold on snow
    const dphi = clamp(c.beta * k * dt, -aMax / v0 * dt, aMax / v0 * dt);
    c.phi += dphi; c.latA = dphi / dt * v0;
    c.beta = wrapAngle(c.psi - c.phi);
    if (drift) c.v -= Math.abs(c.beta) * 3.2 * dt;
    // off the packed road: soft snow drags, the plough bank turns the car back
    c.inSnow = Math.abs(c.d) > Road.HW + 0.4 ? smooth(Road.HW + 0.4, Road.BANK - 0.6, Math.abs(c.d)) : 0;
    c.v -= c.inSnow * 5 * dt;
    c.v = Math.max(c.v, 4);
    c.x += Math.sin(c.phi) * c.v * dt; c.z += Math.cos(c.phi) * c.v * dt;
    c.odo += c.v * dt;
    const loc = Road.locate(c.x, c.z, c.s); c.s = loc.s; c.d = loc.d;
    if (Math.abs(c.d) > Road.BANK - 1.0) {
      const f = Road.frame(c.s), side = Math.sign(c.d), over = Math.abs(c.d) - (Road.BANK - 1.0);
      c.x -= f.left[0] * side * over; c.z -= f.left[2] * side * over; c.d = side * (Road.BANK - 1.0);
      // the part of the velocity going into the bank is lost; the car is turned along it
      const vn = Math.sin(wrapAngle(c.phi - f.h)) * c.v * side;
      if (vn > 0) { c.phi = f.h - side * 0.05; c.v *= 1 - Math.min(0.35, vn / 60); c.psi = lerp(c.psi, c.phi + c.beta * 0.5, 0.5); c.r *= 0.5;
        c.beta = wrapAngle(c.psi - c.phi);
        if (vn > 1.5) c.events.push({ t: 'bank', v: vn, side }); }
    }
    // the engine: six gears, the needle follows
    const g = [0, 13, 21, 29, 37, 45, 60]; let gear = 1; while (gear < 6 && c.v > g[gear]) gear++;
    if (gear !== c.gear) { c.events.push({ t: 'shift', up: gear > c.gear }); c.gear = gear; }
    const lo = g[gear - 1], hi = g[gear];
    c.rpm = damp(c.rpm, 2600 + 4600 * clamp((c.v - lo) / (hi - lo), 0, 1) + (drift ? 900 : 0) + c.boost * 400, 10, dt);
    C.pose(c, dt, u);
  };
  // where the body sits: on the road surface, rolled by the corner, pitched by the brakes
  C.pose = function (c, dt, u = 0) {
    const f = Road.frame(c.s), y = Road.surf(c.s, c.d);
    c.y = dt ? damp(c.y, y, 30, dt) : y;
    const fwd0 = [Math.sin(c.psi), 0, Math.cos(c.psi)];
    const slope = f.fwd[1] * (fwd0[0] * f.fwd[0] + fwd0[2] * f.fwd[2]);
    c.roll = dt ? damp(c.roll, clamp(c.latA * 0.0045, -0.06, 0.06) + f.bank, 6, dt) : f.bank;
    c.pitch = dt ? damp(c.pitch, -slope + c.brake * 0.012 - c.thr * 0.006, 6, dt) : -slope;
    let fwd = V3.norm([fwd0[0], -c.pitch, fwd0[2]]), left = V3.norm(V3.cross([0, 1, 0], fwd));
    let up = V3.cross(fwd, left);
    const cr = Math.cos(c.roll), sr = Math.sin(c.roll);
    const up2 = V3.add(V3.mul(up, cr), V3.mul(left, sr)), left2 = V3.add(V3.mul(left, cr), V3.mul(up, -sr));
    c.fwd = fwd; c.left = left2; c.up = up2;
    c.pos = [c.x, c.y + 0.015, c.z];
    c.M = M4.basis(c.pos, c.left, c.up, c.fwd);
    if (dt) { c.wheel += c.v * dt / 0.345; c.steerVis = damp(c.steerVis, clamp(u * 0.42 - (c.drifting ? c.beta * 0.7 : 0), -0.6, 0.6), 12, dt); }
  };
  // where a wheel touches the snow (local x left, z forward)
  C.wheelAt = (c, lx, lz) => V3.madd(V3.madd(V3.madd(c.pos, c.left, lx), c.fwd, lz), c.up, 0.02);
  // a driver for the title and for tests: keeps a line, slides the long bends
  C.pilot = function (c, t) {
    const v = c.v, look = 12 + v * 0.5, hT = Road.heading(c.s + look), kA = Math.abs(Road.frame(c.s + look).k);
    const want = C.pilotLine || 0, dir = c.drifting ? c.phi : c.psi;
    const err = wrapAngle(hT - dir) + clamp(want - c.d, -4, 4) * 0.06;
    const kS = Road.frame(c.s + look).k, drift = (kA > 0.0075 && v > 26) || (c.drifting && kA > 0.004);
    if (drift) return { steer: clamp(-err * 3, -1, 1), drift };
    return { steer: clamp(-err * 2.6, -1, 1), drift };
  };
  return C;
})();

// ===== 05b_input.js =====
// ---------------------------------------------------------------- input: touch (left half steers, right half drifts), tilt, keys, pads
const Input = (() => {
  const I = { mode: 'touch', on: {}, touching: false, tilt: 0, tiltOK: false };
  const keys = new Set(); let tl = 0, tr = 0, td = 0, steerS = 0;
  const ptrs = new Map();
  try { I.mode = localStorage.getItem('nl.steer') || 'touch'; } catch (e) { }
  addEventListener('keydown', e => {
    if (e.repeat) return; keys.add(e.code);
    if (e.code === 'Escape' || e.code === 'KeyP') I.on.pause && I.on.pause();
    if (e.code === 'Enter' || e.code === 'Space') I.on.any && I.on.any(e);
    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space'].includes(e.code)) e.preventDefault();
  });
  addEventListener('keyup', e => keys.delete(e.code));
  addEventListener('blur', () => { keys.clear(); ptrs.clear(); recount(); });
  // touches: anywhere on the left half steers (which side of its middle says which way), anywhere on the right half drifts
  function logicalW() {
    return document.body.classList.contains('force-land') ? Math.max(innerWidth, innerHeight) : innerWidth;
  }
  function rectLogicalMidX(a, b) {
    // force-land 下事件已是逻辑坐标，getBoundingClientRect 仍是屏幕坐标
    if (document.body.classList.contains('force-land')) {
      return ((a.top + a.bottom) / 2 + (b.top + b.bottom) / 2) / 2;
    }
    return (a.right + b.left) / 2;
  }
  function recount() {
    tl = tr = td = 0; const w = logicalW();
    for (const p of ptrs.values()) { if (p.x < w * 0.5) (p.x < w * 0.25 ? tl++ : tr++); else td++; }
    // use the button centres for the split so a thumb resting between them reads cleanly
    const L = document.getElementById('tL'), R = document.getElementById('tR');
    if (L && R) { tl = tr = 0; const a = L.getBoundingClientRect(), b = R.getBoundingClientRect(), mid = rectLogicalMidX(a, b);
      for (const p of ptrs.values()) if (p.x < w * 0.5) { if (p.x < mid) tl++; else tr++; } }
    for (const [id, el] of [['tL', tl], ['tR', tr], ['tD', td]]) { const e = document.getElementById(id); if (e) e.classList.toggle('dn', el > 0); }
    I.touching = ptrs.size > 0;
  }
  I.bindTouch = function (layer) {
    const down = e => { if (e.pointerType === 'mouse' && e.button !== 0) return; ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY, ox: e.clientX }); recount(); e.preventDefault(); I.on.touch && I.on.touch(); };
    const move = e => { const p = ptrs.get(e.pointerId); if (!p) return; p.x = e.clientX; p.y = e.clientY; recount(); e.preventDefault(); };
    const up = e => { ptrs.delete(e.pointerId); recount(); };
    layer.addEventListener('pointerdown', down, { passive: false }); addEventListener('pointermove', move, { passive: false });
    addEventListener('pointerup', up); addEventListener('pointercancel', up);
    // no pinch, no double-tap zoom, no scroll, no long-press menu
    for (const ev of ['gesturestart', 'gesturechange', 'dblclick', 'contextmenu']) document.addEventListener(ev, e => e.preventDefault(), { passive: false });
    document.addEventListener('touchmove', e => e.preventDefault(), { passive: false });
  };
  // tilt: the phone held in landscape is a wheel
  function onTilt(e) {
    const ang = (screen.orientation && screen.orientation.angle) || window.orientation || 0;
    const g = e.beta == null ? 0 : (ang === 90 ? e.beta : ang === -90 || ang === 270 ? -e.beta : e.gamma);
    I.tilt = clamp((g || 0) / 22, -1, 1); I.tiltOK = true;
  }
  I.setMode = async function (m) {
    // 小工具禁用 Web DeviceOrientation；倾斜转向请用平台陀螺仪 API（此处保持触屏，不改变驾驶手感主路径）
    if (m === 'tilt' && window.xhs && window.xhs.miniTool) m = 'touch';
    if (m === 'tilt') {
      try { if (window.DeviceOrientationEvent && DeviceOrientationEvent.requestPermission) { const r = await DeviceOrientationEvent.requestPermission(); if (r !== 'granted') m = 'touch'; } } catch (e) { m = 'touch'; }
      if (m === 'tilt') addEventListener('deviceorientation', onTilt);
    } else removeEventListener('deviceorientation', onTilt);
    I.mode = m; try { localStorage.setItem('nl.steer', m); } catch (e) { }
    return m;
  };
  if (I.mode === 'tilt' && !(window.xhs && window.xhs.miniTool)) addEventListener('deviceorientation', onTilt);
  else if (I.mode === 'tilt') I.mode = 'touch';
  I.poll = function (dt) {
    let s = 0, drift = false;
    if (keys.has('ArrowLeft') || keys.has('KeyA')) s -= 1; if (keys.has('ArrowRight') || keys.has('KeyD')) s += 1;
    if (keys.has('Space') || keys.has('ShiftLeft') || keys.has('ShiftRight') || keys.has('KeyK')) drift = true;
    if (I.mode === 'tilt' && I.tiltOK) s += I.tilt; else s += (tr > 0 ? 1 : 0) - (tl > 0 ? 1 : 0);
    if (td > 0) drift = true;
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const p of pads) { if (!p) continue; const ax = p.axes[0] || 0; if (Math.abs(ax) > 0.12) s += ax; if (p.buttons[0] && p.buttons[0].pressed || p.buttons[7] && p.buttons[7].value > 0.4 || p.buttons[5] && p.buttons[5].pressed) drift = true;
      if (p.buttons[9] && p.buttons[9].pressed && !I.padStart) I.on.pause && I.on.pause(); I.padStart = p.buttons[9] && p.buttons[9].pressed; }
    s = clamp(s, -1, 1);
    // a digital press ramps in so the car does not snap
    steerS = Math.abs(s - steerS) < 1e-3 ? s : damp(steerS, s, Math.abs(s) > Math.abs(steerS) ? 9 : 14, dt || 1 / 60);
    return { steer: steerS, drift };
  };
  return I;
})();

// ===== 06_fx.js =====
// ---------------------------------------------------------------- effects: thrown snow, tyre marks pressed into the road
const FX = (() => {
  const N = 2400, F = { n: 0, cap: N };
  const P = new Float32Array(N * 12), inst = new Float32Array(N * 12); let head = 0;
  const rnd = Math.random;
  // p, v, life, size, grow, brightness, alpha
  F.emit = function (p, v, life, size, grow, b, a) {
    const o = head * 12; head = (head + 1) % N;
    P[o] = p[0]; P[o + 1] = p[1]; P[o + 2] = p[2]; P[o + 3] = v[0]; P[o + 4] = v[1]; P[o + 5] = v[2]; P[o + 6] = life; P[o + 7] = life; P[o + 8] = size; P[o + 9] = grow; P[o + 10] = b; P[o + 11] = a;
  };
  F.update = function (dt) {
    let n = 0; const dr = Math.exp(-2.2 * dt);
    for (let i = 0; i < N; i++) {
      const o = i * 12; if (P[o + 6] <= 0) continue;
      P[o + 6] -= dt; P[o + 3] *= dr; P[o + 5] *= dr; P[o + 4] = P[o + 4] * dr - 2.2 * dt;
      P[o] += P[o + 3] * dt; P[o + 1] += P[o + 4] * dt; P[o + 2] += P[o + 5] * dt; P[o + 8] += P[o + 9] * dt;
      const t = Math.max(P[o + 6], 0) / P[o + 7], q = n * 12;
      inst[q] = P[o]; inst[q + 1] = P[o + 1]; inst[q + 2] = P[o + 2]; inst[q + 3] = P[o + 8];
      inst[q + 4] = P[o + 10]; inst[q + 5] = P[o + 10]; inst[q + 6] = P[o + 10] * 1.04; inst[q + 7] = P[o + 11] * Math.min(1, (1 - t) * 8) * t;
      inst[q + 8] = (i * 1.7) % 6.28 + (1 - t) * 0.8; inst[q + 9] = 0; inst[q + 10] = 0; inst[q + 11] = 0; n++;
    }
    F.n = n; return inst;
  };
  F.clear = () => { P.fill(0); head = 0; F.n = 0; };
  // what the car throws up: powder off the rear tyres when sliding, a wall of it on the bank, a light mist at speed
  F.car = function (c, dt) {
    const sp = c.v, slip = Math.abs(c.beta), sideV = Math.sin(c.beta) * sp;
    const rear = side => Car.wheelAt(c, side * 0.82, -1.45);
    const amt = (slip > 0.1 ? Math.min(1, (slip - 0.08) * 2.6) : 0) * smooth(8, 20, sp);
    for (const side of [-1, 1]) {
      const p0 = rear(side);
      // the slide: big soft clouds rolling out behind and to the outside
      let k = amt * dt * 120; while (k > 0) { if (rnd() < k) {
        const out = V3.add(V3.mul(c.fwd, -sp * (0.25 + rnd() * 0.25)), V3.mul(c.left, sideV * (0.3 + rnd() * 0.3) + (rnd() - 0.5) * 3));
        F.emit(V3.madd(p0, c.left, side * 0.1), [out[0], 1.2 + rnd() * 2.2, out[2]], 1.1 + rnd() * 1.5, 0.5 + rnd() * 0.4, 3.2 + rnd() * 2.4, 0.9 + rnd() * 0.1, 0.38 + 0.3 * amt); } k -= 1; }
      // in the soft snow by the road, both wheels plough
      if (c.inSnow > 0.1 && sp > 6 && rnd() < c.inSnow * dt * 50) F.emit(p0, [c.fwd[0] * sp * 0.3 + (rnd() - 0.5) * 3, 2 + rnd() * 3, c.fwd[2] * sp * 0.3 + (rnd() - 0.5) * 3], 1.2 + rnd(), 0.5, 2.6, 0.95, 0.45);
      // a fine mist off the tyres at speed
      if (sp > 25 && rnd() < dt * 14 * smooth(25, 45, sp)) F.emit(p0, [c.fwd[0] * sp * 0.6 + (rnd() - 0.5), 0.4 + rnd() * 0.6, c.fwd[2] * sp * 0.6 + (rnd() - 0.5)], 0.6 + rnd() * 0.5, 0.25, 1.6, 0.9, 0.12);
    }
    const mark = sp > 6 && Math.abs(c.d) < Road.BANK - 0.6 ? clamp((slip - 0.07) * 4, 0, 1) * 0.9 + c.inSnow * 0.5 : 0;
    Skid.feed(c, Math.min(1, mark));
  };
  // a burst of snow where the car touches the bank
  F.bank = function (c, side, v) {
    const p0 = V3.madd(V3.madd(c.pos, c.left, side * 1.1), c.up, 0.4), n = Math.min(70, 12 + v * 4) | 0;
    for (let i = 0; i < n; i++) F.emit(V3.madd(p0, c.fwd, (rnd() - 0.3) * 3), [c.fwd[0] * c.v * 0.5 + c.left[0] * side * (2 + rnd() * 5), 2 + rnd() * 6, c.fwd[2] * c.v * 0.5 + c.left[2] * side * (2 + rnd() * 5)], 1 + rnd() * 1.6, 0.4 + rnd() * 0.5, 2.2, 0.95, 0.55);
  };
  return F;
})();
// marks in the snow: two ribbons from the rear tyres, a ring of quads with the oldest written over (about 1.5 km of marks)
const Skid = (() => {
  const MAXQ = 4200, S = { mesh: null }, FL = 7, data = new Float32Array(MAXQ * 6 * FL); let q = 0, used = 0, dirty = false; const last = [null, null];
  S.init = function () { S.mesh = GL.mesh(data, [[0, 3], [2, 4]], null, { dynamic: true }); S.mesh.count = 0; };
  S.clear = function () { q = 0; used = 0; last[0] = last[1] = null; data.fill(0); dirty = true; if (S.mesh) S.mesh.count = 0; };
  S.feed = function (c, a) {
    for (let k = 0; k < 2; k++) {
      const side = k ? 1 : -1, ctr = Car.wheelAt(c, side * 0.82, -1.45);
      const loc = { s: c.s + V3.dot(V3.sub(ctr, c.pos), c.fwd), d: c.d + side * 0.82 };
      ctr[1] = Road.surf(loc.s, loc.d) + 0.03;
      const across = V3.norm([c.left[0], 0, c.left[2]]), w = 0.17 + 0.05 * Math.abs(Math.sin(c.beta));
      const l = V3.madd(ctr, across, w), r = V3.madd(ctr, across, -w), prev = last[k];
      if (prev && a > 0.02 && prev.a > 0.02 && V3.len(V3.sub(ctr, prev.c)) < 5) {
        if (V3.len(V3.sub(ctr, prev.c)) < 0.6) continue;
        const o = q * 6 * FL, put = (j, p, u, al) => { const b = o + j * FL; data[b] = p[0]; data[b + 1] = p[1]; data[b + 2] = p[2]; data[b + 3] = u; data[b + 4] = 0; data[b + 5] = 0; data[b + 6] = al; };
        put(0, prev.l, 0, prev.a); put(1, prev.r, 1, prev.a); put(2, r, 1, a); put(3, prev.l, 0, prev.a); put(4, r, 1, a); put(5, l, 0, a);
        q = (q + 1) % MAXQ; used = Math.min(MAXQ, used + 1); dirty = true;
      }
      last[k] = { c: ctr, l, r, a };
    }
  };
  S.flush = function () { if (!dirty) return; const gl = GL.gl; gl.bindBuffer(gl.ARRAY_BUFFER, S.mesh.vb); gl.bufferSubData(gl.ARRAY_BUFFER, 0, data, 0, used * 6 * FL); S.mesh.count = used * 6; dirty = false; };
  return S;
})();

// ===== 07_post.js =====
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

// ===== 08_audio.js =====
// ---------------------------------------------------------------- sound, all synthesised: the engine, wind, snow under sliding tyres, and a slow pad under the sky
const Sound = (() => {
  const A = { ctx: null, on: false, muted: false };
  let master, eng, wind, hiss, crunch, noiseBuf, pad, padG, bells;
  try { A.muted = localStorage.getItem('nl.mute') === '1'; } catch (e) { }
  const mk = (type, o = {}) => { const n = A.ctx['create' + type](); for (const k in o) { if (n[k] && n[k].setValueAtTime) n[k].value = o[k]; else n[k] = o[k]; } return n; };
  const chain = (...n) => { for (let i = 0; i < n.length - 1; i++) n[i].connect(n[i + 1]); return n[n.length - 1]; };
  const set = (p, v, tc = 0.05) => p.setTargetAtTime(v, A.ctx.currentTime, tc);
  function shaper(k) { const c = new Float32Array(1024); for (let i = 0; i < 1024; i++) { const x = i / 512 - 1; c[i] = Math.tanh(x * k); } return mk('WaveShaper', { curve: c, oversample: '2x' }); }
  function noiseSrc() { const s = mk('BufferSource', { buffer: noiseBuf, loop: true }); s.start(0, Math.random() * 2); return s; }
  // a flat-plane six: two saws and a square, through a soft clipper and a filter that opens with load
  function engineVoice(out) {
    const g = mk('Gain', { gain: 0 }), lp = mk('BiquadFilter', { type: 'lowpass', frequency: 900, Q: 1.4 }), sh = shaper(2.2), pre = mk('Gain', { gain: 0.5 });
    const o1 = mk('Oscillator', { type: 'sawtooth' }), o2 = mk('Oscillator', { type: 'sawtooth' }), o3 = mk('Oscillator', { type: 'square' });
    o1.connect(mk('Gain', { gain: 0.5 })).connect(pre); o2.connect(mk('Gain', { gain: 0.45 })).connect(pre); o3.connect(mk('Gain', { gain: 0.12 })).connect(pre);
    chain(pre, sh, lp, g); g.connect(out); [o1, o2, o3].forEach(o => o.start());
    return { set(rpm, load, gain) { const f = rpm / 60 * 3; set(o1.frequency, f, 0.03); set(o2.frequency, f * 0.5 * 1.004, 0.03); set(o3.frequency, f * 1.5, 0.03);
      set(lp.frequency, 300 + rpm * (0.12 + 0.3 * load), 0.06); set(g.gain, gain, 0.08); } };
  }
  A.start = function () {
    if (A.ctx) { if (A.ctx.state === 'suspended') A.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    A.ctx = new AC(); const ctx = A.ctx, sr = ctx.sampleRate;
    noiseBuf = ctx.createBuffer(1, sr * 3, sr); { const d = noiseBuf.getChannelData(0); let b = 0; for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; b = b * 0.7 + w * 0.3; d[i] = w * 0.5 + b * 0.5; } }
    master = mk('Gain', { gain: A.muted ? 0 : 0.9 }); const comp = mk('DynamicsCompressor', { threshold: -16, ratio: 4, attack: 0.005, release: 0.25 }); chain(master, comp, ctx.destination);
    // a long hall for the pad and the bells
    const rv = mk('Convolver'), len = sr * 4, ir = ctx.createBuffer(2, len, sr);
    for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.6); }
    rv.buffer = ir; const rvG = mk('Gain', { gain: 0.7 }); chain(rv, rvG, master);
    eng = engineVoice(master);
    const voice = (type, f, q, dest = master) => { const g = mk('Gain', { gain: 0 }), fl = mk('BiquadFilter', { type, frequency: f, Q: q }); chain(noiseSrc(), fl, g, dest); return { g, f: fl }; };
    wind = voice('lowpass', 500, 0.5); hiss = voice('bandpass', 2400, 0.8); crunch = voice('lowpass', 700, 2);
    // the pad: four slow notes, each a pair of detuned triangles, breathing through a filter
    padG = mk('Gain', { gain: 0 }); const plp = mk('BiquadFilter', { type: 'lowpass', frequency: 900, Q: 0.5 }); chain(padG, plp, master); plp.connect(rv);
    const lfo = mk('Oscillator', { type: 'sine', frequency: 0.05 }), lg = mk('Gain', { gain: 420 }); chain(lfo, lg, plp.frequency); lfo.start();
    pad = [];
    for (let i = 0; i < 4; i++) { const g = mk('Gain', { gain: 0.06 }); g.connect(padG); const o1 = mk('Oscillator', { type: 'triangle' }), o2 = mk('Oscillator', { type: 'sine' }); o1.connect(g); o2.connect(g); o1.start(); o2.start(); pad.push({ o1, o2 }); }
    bells = mk('Gain', { gain: 0.05 }); bells.connect(rv); bells.connect(master);
    A.on = true; A.chord(0);
  };
  // A minor-ish colours that never resolve: A, C, E, B / F, A, C, G / C, E, G, D / G, B, D, A
  const CH = [[57, 60, 64, 71], [53, 57, 60, 67], [48, 55, 64, 62], [55, 59, 62, 69]];
  const hz = m => 440 * Math.pow(2, (m - 69) / 12);
  A.chord = function (i) { if (!A.on) return; const c = CH[i % CH.length]; pad.forEach((p, k) => { set(p.o1.frequency, hz(c[k]), 1.6); set(p.o2.frequency, hz(c[k]) * 1.004, 1.6); }); A.ci = i; };
  A.bell = function () { if (!A.on) return; const c = CH[(A.ci || 0) % CH.length], m = c[(Math.random() * 4) | 0] + 24 + (Math.random() < 0.3 ? 12 : 0), t = A.ctx.currentTime;
    const o = mk('Oscillator', { type: 'sine', frequency: hz(m) }), g = mk('Gain', { gain: 0 }); chain(o, g, bells); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.5, t + 0.01); g.gain.exponentialRampToValueAtTime(0.001, t + 3.5); o.start(t); o.stop(t + 3.6); };
  A.mute = function (m) { A.muted = m; try { localStorage.setItem('nl.mute', m ? '1' : '0'); } catch (e) { } if (A.on) set(master.gain, m ? 0 : 0.9, 0.1); };
  A.thump = function (p) { if (!A.on) return; const t = A.ctx.currentTime, o = mk('Oscillator', { type: 'sine', frequency: 90 }), g = mk('Gain', { gain: 0 }); chain(o, g, master);
    o.frequency.exponentialRampToValueAtTime(40, t + 0.25); g.gain.linearRampToValueAtTime(0.5 * clamp(p, 0.1, 1), t + 0.01); g.gain.exponentialRampToValueAtTime(0.001, t + 0.35); o.start(t); o.stop(t + 0.4);
    const n = noiseSrc(), ng = mk('Gain', { gain: 0 }), f = mk('BiquadFilter', { type: 'lowpass', frequency: 1200 }); chain(n, f, ng, master); ng.gain.linearRampToValueAtTime(0.4 * clamp(p, 0.1, 1), t + 0.01); ng.gain.exponentialRampToValueAtTime(0.001, t + 0.5); n.stop(t + 0.6); };
  A.update = function (c, o) {
    if (!A.on || !c) return;
    const sp = c.v, slip = Math.abs(c.beta);
    eng.set(c.rpm, c.thr * (c.drifting ? 1 : 0.7), o.quiet ? 0.04 : 0.11 + 0.05 * c.thr);
    set(wind.g.gain, Math.pow(sp / 50, 2) * 0.32 + 0.03, 0.2); set(wind.f.frequency, 250 + sp * 18, 0.2);
    const sl = clamp((slip - 0.08) * 3, 0, 1) * smooth(8, 20, sp);
    set(hiss.g.gain, sl * 0.3, 0.06); set(hiss.f.frequency, 1500 + sp * 30 + slip * 800, 0.1);
    set(crunch.g.gain, (sl * 0.25 + c.inSnow * 0.5) * smooth(4, 20, sp), 0.06); set(crunch.f.frequency, 400 + sp * 8, 0.1);
    set(padG.gain, o.pad, 1.2);
  };
  return A;
})();

// ===== 10_ui.js =====
// ---------------------------------------------------------------- words (zh / en) and the few things on screen
const I18N = (() => {
  const S = {
    zh: { start: '轻触开始', hint: '戴上耳机 · 横屏', paint: '车漆', drift: '漂 移', driftBtn: '漂移', tip: '左边按住转向　右边按住漂移',
      paused: '暂停', steer: '转向', sound: '声音', quality: '画质', resume: '继续', on: '开', off: '关', touch: '按键', tilt: '倾斜',
      qa: '自动', q0: '流畅', q1: '均衡', q2: '高', rotate: '请把手机横过来', rotSub: '横过来后会自动进入；若已横过来可点上面这行字继续', rotOk: '仍然竖屏玩', km: '公里',
      keys: '键盘：← → 转向　空格 漂移　Esc 暂停', p0: '极夜黑', p1: '深海蓝', p2: '勃艮第', p3: '冷杉绿', m: '米', driftEnd: '漂移' },
    en: { start: 'Tap to drive', hint: 'Headphones on · landscape', paint: 'Paint', drift: 'DRIFT', driftBtn: 'DRIFT', tip: 'Hold left side to steer · hold right side to drift',
      paused: 'Paused', steer: 'Steering', sound: 'Sound', quality: 'Quality', resume: 'Resume', on: 'On', off: 'Off', touch: 'Buttons', tilt: 'Tilt',
      qa: 'Auto', q0: 'Smooth', q1: 'Balanced', q2: 'High', rotate: 'Turn your phone sideways', rotSub: 'It enters automatically when sideways; tap the line above if already rotated', rotOk: 'Play upright anyway', km: 'km',
      keys: 'Keys: ← → steer · Space drift · Esc pause', p0: 'Polar Night', p1: 'Deep Ocean', p2: 'Burgundy', p3: 'Fir Green', m: 'm', driftEnd: 'Drift' },
  };
  let lang = QS.get('lang') || (/^zh/i.test(navigator.language || '') ? 'zh' : 'en'); if (!S[lang]) lang = 'en';
  return { t: k => (S[lang][k] !== undefined ? S[lang][k] : S.en[k] !== undefined ? S.en[k] : k), lang };
})();
const T = I18N.t;
// dark gloss paints: body, stripe, the colour of the light line on the sill
const PAINTS = [
  [[0.006, 0.007, 0.010], [0.022, 0.024, 0.028], [0.35, 0.95, 1.0]],
  [[0.003, 0.014, 0.05], [0.006, 0.007, 0.01], [0.45, 0.8, 1.0]],
  [[0.075, 0.004, 0.012], [0.01, 0.006, 0.008], [1.0, 0.35, 0.22]],
  [[0.004, 0.028, 0.02], [0.008, 0.01, 0.009], [0.45, 1.0, 0.7]],
];
const UI = (() => {
  const U = { paint: 0 }; const $ = id => document.getElementById(id);
  let msgT = 0, tipT = 0;
  try { U.paint = clamp(+(localStorage.getItem('nl.paint') || 1) | 0, 0, PAINTS.length - 1); } catch (e) { }
  U.init = function (app) {
    U.app = app; document.documentElement.lang = I18N.lang;
    document.querySelectorAll('[data-t]').forEach(e => { e.textContent = T(e.dataset.t); });
    // paints
    const row = document.querySelector('#paints .row');
    PAINTS.forEach((p, i) => { const b = document.createElement('button'); b.className = 'sw'; const c = p[0].map(x => Math.round(Math.pow(x * 6, 1 / 2.2) * 255));
      b.style.background = `radial-gradient(circle at 35% 30%, rgb(${c.map(x => Math.min(255, x + 70))}) 0%, rgb(${c}) 45%, #000 100%)`; b.setAttribute('aria-label', T('p' + i));
      b.addEventListener('click', e => { e.stopPropagation(); U.setPaint(i); }); row.appendChild(b); });
    U.setPaint(U.paint);
    $('title').addEventListener('click', () => app.play());
    $('pz').addEventListener('pointerdown', e => { e.stopPropagation(); app.pause(); });
    $('resume').addEventListener('click', () => app.resume());
    // 小红书小工具：禁用 Web DeviceOrientation；横屏门禁交给 rotate.js（横过来自动假横屏）
    U.inMiniTool = !!(window.xhs && (window.xhs.miniTool || window.xhs.AI));
    try { if (!U.inMiniTool && window.top !== window.self) U.inMiniTool = true; } catch (e) { U.inMiniTool = true; }
    if (U.inMiniTool) {
      document.documentElement.classList.add('xhs-embed');
      try { if (Input.mode === 'tilt') Input.setMode('touch'); } catch (e) { }
    }
    window.UI = U;
    const chips = (id, items, get, setf) => { const el = $(id); el.innerHTML = ''; items.forEach(([v, label]) => { const b = document.createElement('button'); b.className = 'chip' + (get() === v ? ' on' : ''); b.textContent = label;
      b.addEventListener('click', async () => { await setf(v); chips(id, items, get, setf); }); el.appendChild(b); }); };
    U.opts = () => {
      const steer = U.inMiniTool ? [['touch', T('touch')]] : [['touch', T('touch')], ['tilt', T('tilt')]];
      chips('oSteer', steer, () => Input.mode, v => Input.setMode(v));
      chips('oSound', [[false, T('on')], [true, T('off')]], () => Sound.muted, v => Sound.mute(v));
      chips('oQ', [[-1, T('qa')], [0, T('q0')], [1, T('q1')], [2, T('q2')]], () => app.autoQ ? -1 : app.quality, v => app.setQuality(v));
    };
    Input.bindTouch($('touch'));
  };
  U.setPaint = function (i) { U.paint = i; try { localStorage.setItem('nl.paint', i); } catch (e) { }
    document.querySelectorAll('#paints .sw').forEach((b, k) => b.classList.toggle('on', k === i)); document.querySelector('#paints .nm').textContent = T('p' + i); };
  U.show = function (which) {
    for (const id of ['title', 'hud', 'touch', 'pause']) $(id).classList.toggle('on', which === id || (which === 'play' && (id === 'hud' || id === 'touch')));
    $('touch').classList.toggle('on', which === 'play'); if (which === 'play') { tipT = 7; document.querySelector('#touch .tip').classList.add('on'); }
    if (which === 'pause') U.opts();
  };
  U.boot = on => $('boot').classList.toggle('on', on);
  U.msg = function (a, sec = 2.4) { const m = $('msg'); m.textContent = a; m.classList.add('on'); msgT = sec; };
  let lastSp = -1, lastD = -1;
  U.hud = function (c, dt) {
    const sp = Math.round(c.v * 3.6); if (sp !== lastSp) { $('spd').firstChild.textContent = sp; lastSp = sp; }
    const d = Math.floor(c.odo / 100) / 10; if (d !== lastD) { $('dist').firstChild.textContent = d.toFixed(1); lastD = d; }
    const dr = $('drift'); dr.classList.toggle('on', c.drifting && c.driftT > 0.25);
    if (c.drifting) dr.lastChild.textContent = Math.round(c.driftDist) + ' ' + T('m');
    if (msgT > 0 && (msgT -= dt) <= 0) $('msg').classList.remove('on');
    if (tipT > 0 && (tipT -= dt) <= 0) document.querySelector('#touch .tip').classList.remove('on');
  };
  U.fail = function (text) { const b = $('boot'); b.classList.add('on'); b.querySelector('span').textContent = text; };
  return U;
})();

// ===== 99_main.js =====
// ---------------------------------------------------------------- main: states, the frame loop, cameras, drawing
const App = (() => {
  const A = { state: 'boot', time: 0, quality: 1, autoQ: true, shake: 0, rs: 1 };
  let gl, canvas, P = {}, carMesh, wheelMesh, treeHi, treeLo, mtnMesh, blobMesh, partMesh, flakeMesh, envRT, shadowRT, shadowSize = 0, tri;
  let eye = [0, 5, -10], at = [0, 0, 0], upV = [0, 1, 0], fov = 62, camYaw = 0, camH = 1.6, VP = M4.ident(), lightVP = M4.ident();
  const car = Car.make();
  const ID = M4.ident();
  // quality levels: pixel budget, msaa, moon shadow map, how far the forest is drawn, aurora layers, light in the air
  const QL = [
    { px: 0.6e6, msaa: 0, shadow: 0, treeR: 300, hiR: 70, dens: 0.6, flakes: 500, steps: 14, scat: 0 },
    { px: 1.15e6, msaa: 0, shadow: 1024, treeR: 430, hiR: 105, dens: 0.82, flakes: 1100, steps: 22, scat: 1 },
    { px: 2.4e6, msaa: 4, shadow: 2048, treeR: 580, hiR: 150, dens: 1, flakes: 2000, steps: 30, scat: 1 },
  ];
  try { const q = localStorage.getItem('nl.q'); if (q !== null && q !== '-1') { A.quality = +q; A.autoQ = false; } else A.quality = matchMedia('(pointer: coarse)').matches ? 1 : 2; } catch (e) { }
  if (QS.get('quality')) { A.quality = +QS.get('quality'); A.autoQ = false; }
  const MOON = V3.norm([-0.55, 0.42, -0.6]);

  A.init = function () {
    canvas = document.getElementById('gl');
    if (!GL.init(canvas)) { UI.fail('WebGL2 不可用 · WebGL2 is not available'); return; }
    gl = GL.gl;
    try {
      P.sky = GL.program('sky', SL.skyVS, SL.skyFS); P.env = GL.program('env', SL.fsTriVS, SL.envFS);
      P.terr = GL.program('terr', SL.terrVS, SL.terrFS); P.road = GL.program('road', SL.roadVS, SL.roadFS);
      P.tree = GL.program('tree', SL.treeVS, SL.treeFS); P.depth = GL.program('depth', SL.depthVS, SL.depthFS); P.treeDepth = GL.program('treeDepth', SL.treeDepthVS, SL.depthFS);
      P.mtn = GL.program('mtn', SL.mtnVS, SL.mtnFS); P.car = GL.program('car', SL.carVS, SL.carFS); P.skid = GL.program('skid', SL.skidVS, SL.skidFS);
      P.part = GL.program('part', SL.partVS, SL.partFS); P.flake = GL.program('flake', SL.flakeVS, SL.flakeFS); P.blob = GL.program('blob', SL.blobVS, SL.blobFS);
    } catch (e) { UI.fail('图形初始化失败 · ' + e.message); throw e; }
    Post.init(); Skid.init(); tri = gl.createVertexArray();
    carMesh = Meshes.car(0); wheelMesh = Meshes.wheel(); mtnMesh = Meshes.mountains(); blobMesh = Meshes.blob();
    treeHi = Meshes.treeMesh(7, 11, 8000); treeLo = Meshes.treeMesh(4, 6, 40000);
    const quad = [-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0];
    partMesh = GL.mesh(quad, [[0, 3]], [0, 1, 2, 0, 2, 3], { inst: [[4, 4], [5, 4], [6, 4]], cap: FX.cap });
    flakeMesh = GL.mesh(quad, [[0, 3]], [0, 1, 2, 0, 2, 3], { inst: [[4, 4]], cap: 2000 });
    { const r = RNG(5), d = new Float32Array(2000 * 4); for (let i = 0; i < 2000; i++) { d[i * 4] = r(); d[i * 4 + 1] = r(); d[i * 4 + 2] = r(); d[i * 4 + 3] = 0.018 + r() * r() * 0.03; } GL.setInstances(flakeMesh, d, 2000); }
    envRT = GL.target(A.quality === 2 ? 512 : 256, A.quality === 2 ? 256 : 128, {}); gl.bindTexture(gl.TEXTURE_2D, envRT.color); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    setShadow();
    UI.init(A);
    Input.on.pause = () => A.state === 'play' ? A.pause() : A.state === 'pause' ? A.resume() : 0;
    Input.on.any = () => { if (A.state === 'title') A.play(); };
    const wake = () => Sound.start(); addEventListener('pointerdown', wake); addEventListener('keydown', wake);
    document.addEventListener('visibilitychange', () => { if (document.hidden && A.state === 'play') A.pause(); });
    setTimeout(() => {
      applyQuality(); reset();
      // let the world fill in before the curtain goes up
      for (let i = 0; i < 400 && World.update(car.s, car.pos, car.fwd, 8) > 0; i++);
      if (QS.get('play')) A.play(true); else A.toTitle();
      UI.boot(false); requestAnimationFrame(frame);
    }, 30);
  };
  function setShadow() { const n = QL[A.quality].shadow; if (n === shadowSize) return; GL.freeTarget(shadowRT); shadowRT = n ? GL.target(n, n, { noColor: true, depthTex: true, compare: true }) : null; shadowSize = n; }
  function applyQuality() { const q = QL[A.quality]; setShadow(); World.treeR = q.treeR; World.hiR = q.hiR;
    if (World.density !== q.dens) { World.density = q.dens; for (const t of World.tiles.values()) { World.free(t.mesh); } World.tiles.clear(); } packT = 0; }
  A.setQuality = function (q, auto) {
    if (q === -1) { A.autoQ = true; try { localStorage.setItem('nl.q', '-1'); } catch (e) { } return; }
    A.quality = q; if (!auto) { A.autoQ = false; try { localStorage.setItem('nl.q', q); } catch (e) { } } A.rs = 1; applyQuality();
  };
  function reset() { World.reset(); FX.clear(); Skid.clear(); Car.place(car, 40, -1.8); car.odo = 0; camYaw = car.psi; }
  // ---- states
  A.toTitle = function () { A.state = 'title'; UI.show('title'); shot.t = 0; };
  A.play = function (instant) {
    Sound.start();
    // 小工具全屏由容器统一管理，禁止页面自行申请全屏或锁横屏，避免卡住开玩
    A.state = 'play'; car.odo = 0; UI.show('play'); Car.pilotLine = 0;
  };
  A.pause = function () { if (A.state !== 'play') return; A.state = 'pause'; UI.show('pause'); };
  A.resume = function () { A.state = 'play'; UI.show('play'); };

  // ---- the frame
  let last = 0, acc = 0, slow = 0, fast = 0, packT = 0, chordT = 0, bellT = 4, ftAvg = 1 / 60;
  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000 || 0.016); last = now;
    if (A.state === 'boot') return;
    governor(dt);
    const running = A.state !== 'pause' && !A.frozen;
    if (running) { A.time += dt; step(dt); }
    camera(running ? dt : 0);
    render(running ? dt : 0);
  }
  // keep the frame rate: first trade resolution (60% to 100%), then step the level down; step up again if there is room
  function governor(dt) {
    if (QS.get('shot')) return;
    ftAvg = lerp(ftAvg, dt, 0.05);
    if (ftAvg > 1 / 50) { slow += dt; fast = 0; } else if (ftAvg < 1 / 58) { fast += dt; slow = Math.max(0, slow - dt); }
    if (slow > 1.2) { slow = 0; if (A.rs > 0.62) A.rs = Math.max(0.6, A.rs - 0.1); else if (A.autoQ && A.quality > 0) A.setQuality(A.quality - 1, true); }
    if (fast > 4) { fast = 0; if (A.rs < 1) A.rs = Math.min(1, A.rs + 0.05); }
  }
  function step(dt) {
    const H = 1 / 120; acc += dt; let n = 0;
    const inp = A.state === 'play' ? Input.poll(dt) : Car.pilot(car, A.time);
    while (acc >= H && n++ < 8) { acc -= H; Car.step(car, H, inp); }
    if (acc > H) acc = 0;
    FX.car(car, dt);
    for (const e of car.events) {
      if (e.t === 'bank') { FX.bank(car, e.side, e.v); Sound.thump(e.v / 12); A.shake = Math.max(A.shake, Math.min(1, e.v / 10)); }
      if (e.t === 'driftEnd' && A.state === 'play' && e.dist > 40) UI.msg(T('driftEnd') + ' ' + Math.round(e.dist) + ' ' + T('m'));
    }
    car.events.length = 0;
    World.update(car.s, car.pos, car.fwd, 2);
    A.shake = Math.max(0, A.shake - dt * 2.5);
    // the sky breathes; now and then it brightens and a bell answers
    const t = A.time;
    A.aur = (0.82 + 0.18 * Math.sin(t * 0.13)) * (0.88 + 0.12 * Math.sin(t * 0.41 + 1)) + 0.35 * Math.pow(Math.max(0, Math.sin(t * 0.07 + 2)), 8);
    if ((chordT -= dt) <= 0) { chordT = 11; Sound.chord(((t / 11) | 0) % 4); }
    if ((bellT -= dt) <= 0) { bellT = 3 + Math.random() * 7 * (1.6 - A.aur); Sound.bell(); }
    Sound.update(car, { quiet: A.state !== 'play', pad: A.state === 'title' ? 0.6 : 0.42 });
    if (A.state === 'play') UI.hud(car, dt);
  }

  // ---- cameras. play: a low chase that swings wide in a slide. title: a few slow shots that circle the car
  const shot = { t: 0, k: 0 };
  function camera(dt) {
    if (A.freeCam) { eye = A.freeCam.e; at = A.freeCam.a; fov = A.freeCam.f; upV = [0, 1, 0]; return; }
    const c = car, sp = c.v, k = sp / C_V;
    if (A.state === 'title') {
      shot.t += dt; if (shot.t > 9) { shot.t = 0; shot.k = (shot.k + 1) % 4; }
      const ph = shot.t / 9, f = c.fwd, l = c.left;
      let off, look = V3.madd(c.pos, c.up, 0.7);
      if (shot.k === 0) off = V3.add(V3.mul(f, 6.5 - ph * 2), V3.add(V3.mul(l, 3.2 - ph * 5.5), [0, 0.7, 0]));        // low, in front, sliding across
      else if (shot.k === 1) { off = V3.add(V3.mul(f, -7.5), V3.add(V3.mul(l, -2.2), [0, 2.4 + ph * 0.8, 0])); look = V3.madd(V3.madd(c.pos, f, 40), [0, 1, 0], 9); }   // behind, the sky ahead
      else if (shot.k === 2) off = V3.add(V3.mul(f, -1.5 + ph * 3.5), V3.add(V3.mul(l, 5.2), [0, 0.55, 0]));             // alongside, low
      else { off = V3.add(V3.mul(f, -4 + ph * 7), V3.add(V3.mul(l, 15), [0, 4.5, 0])); look = V3.madd(V3.madd(c.pos, f, 3), [0, 1, 0], 5.5); }   // wide from the side, the sky over the road
      eye = V3.add(c.pos, off); at = look; upV = [0, 1, 0]; fov = shot.k === 1 ? 64 : shot.k === 3 ? 66 : 48;
    } else {
      // the eye follows a blend of where the car points and where it goes, so in a slide you see its side
      const want = c.phi + c.beta * 0.45;
      camYaw = dt ? camYaw + wrapAngle(want - camYaw) * (1 - Math.exp(-(c.drifting ? 3.2 : 5) * dt)) : want;
      const dir = [Math.sin(camYaw), 0, Math.cos(camYaw)], side = [Math.cos(camYaw), 0, -Math.sin(camYaw)];
      const dist = 5.8 + 1.4 * k + (c.drifting ? 0.6 : 0), h = 1.4 + 0.3 * k;
      camH = dt ? damp(camH, c.pos[1], 6, dt) : c.pos[1];
      eye = [c.pos[0] - dir[0] * dist, camH + h, c.pos[2] - dir[2] * dist];
      at = [c.pos[0] + dir[0] * (4 + 4 * k), camH + 1.45 + 0.2 * k, c.pos[2] + dir[2] * (4 + 4 * k)];
      fov = dt ? damp(fov, 58 + 16 * smooth(0.2, 1, k) + c.boost * 6, 4, dt) : 62;
      const roll = clamp(-c.latA * 0.0018, -0.035, 0.035); upV = V3.norm(V3.madd([0, 1, 0], side, roll));
      const sh = A.shake * 0.12 + Math.pow(k, 3) * 0.008; if (sh > 0 && dt) eye = V3.add(eye, [(Math.random() - 0.5) * sh, (Math.random() - 0.5) * sh, (Math.random() - 0.5) * sh]);
      // The plough bank crests near |d| = 9.6. When a slide hangs the tail into that wall the eye
      // swings past the crest and into the ridge: the car is hidden and only the lamps bloom on a
      // flat face of snow. Hold the eye on the car's side of the crest, and above the snow there.
      const crest = 8.6; let es = c.s - dist;
      for (let n = 0; n < 3; n++) {
        const el = Road.locate(eye[0], eye[2], es); es = el.s;
        const ad = Math.abs(el.d); if (ad <= crest || ad > 22) break;
        const f = Road.frame(el.s), sd = Math.sign(el.d), pull = Math.min(6, ad - crest);
        eye[0] -= f.left[0] * sd * pull; eye[2] -= f.left[2] * sd * pull;
      }
      const el = Road.locate(eye[0], eye[2], es), gy = Road.surf(el.s, clamp(el.d, -12, 12)) + 0.9; if (eye[1] < gy) eye[1] = gy;
    }
  }
  const C_V = 46;

  // ---- drawing
  const TR = (x, y, z, ry, rx) => { const c = Math.cos(ry), s = Math.sin(ry), cb = Math.cos(rx), sb = Math.sin(rx), m = new Float32Array(16);
    m[0] = c; m[1] = 0; m[2] = -s; m[4] = s * sb; m[5] = cb; m[6] = c * sb; m[8] = s * cb; m[9] = -sb; m[10] = c * cb; m[12] = x; m[13] = y; m[14] = z; m[15] = 1; return m; };
  const tmpM = new Float32Array(16);
  let hiBuf = new Float32Array(8000 * 8), loBuf = new Float32Array(40000 * 8);
  // which trees to draw, and how finely: tiles in view, near ones with the fine spruce
  function packTrees() {
    const q = QL[A.quality], fwd = V3.norm([at[0] - eye[0], 0, at[2] - eye[2]]), cosLim = Math.cos((fov * 1.1) * PI / 180 * 0.5 + 0.5);
    let nh = 0, nl = 0;
    for (const t of World.tiles.values()) {
      if (!t.nTrees) continue;
      const dx = t.x - eye[0], dz = t.z - eye[2], d = Math.hypot(dx, dz);
      if (d > q.treeR + 70) continue;
      if (d > 140 && (dx * fwd[0] + dz * fwd[2]) / d < cosLim) continue;
      const hi = d < q.hiR + 50;
      const tr = t.trees;
      for (let i = 0; i < t.nTrees; i++) {
        const o = i * 8, ex = tr[o] - eye[0], ez = tr[o + 2] - eye[2], dd = Math.hypot(ex, ez);
        if (dd > q.treeR) continue;
        if (hi && dd < q.hiR && nh < 8000) { hiBuf.set(tr.subarray(o, o + 8), nh * 8); nh++; }
        else if (nl < 40000) { loBuf.set(tr.subarray(o, o + 8), nl * 8); nl++; }
      }
    }
    GL.setInstances(treeHi, hiBuf, nh); GL.setInstances(treeLo, loBuf, nl);
  }
  function common(pr, vp, camPos) {
    const hl = lamps();
    pr.use().u('uVP', vp || VP).u('uCam', camPos || eye).u('uTime', A.time).u('uMoon', MOON).u('uMoonCol', [0.085, 0.10, 0.14]).u('uEnv', envRT.color)
      .u('uFog', [1, 1, 1, 0.0011]).u('uHL0', hl.a).u('uHL1', hl.b).u('uHLD', hl.d).u('uHLI', 7).u('uTL', hl.t).u('uTLI', 0.35 + car.brake * 1.2).u('uScat', QL[A.quality].scat)
      .u('uShadowVP', lightVP).u('uShadowOn', shadowRT ? 1 : 0);
    if (shadowRT) pr.u('uShadow', shadowRT.depth);
    return pr;
  }
  let lampCache = null;
  function lamps() {
    if (lampCache) return lampCache;
    const c = car, b = V3.madd(V3.madd(c.pos, c.fwd, 2.1), c.up, 0.52);
    return (lampCache = { a: V3.madd(b, c.left, 0.62), b: V3.madd(b, c.left, -0.62), d: V3.norm(V3.madd(c.fwd, c.up, -0.07)), t: V3.madd(V3.madd(c.pos, c.fwd, -2.6), c.up, 0.75) });
  }
  function drawCar(pr, shadow) {
    if (!shadow) { const p = PAINTS[UI.paint]; pr.u('uPaintA', p[0]).u('uPaintB', p[1]).u('uPaintC', p[2]).u('uStyle', 0).u('uBrake', car.brake).u('uKind', 0).u('uSpin', smooth(10, 40, car.v)).u('uGlow', 1); }
    pr.u('uModel', car.M); GL.draw(carMesh);
    for (let w = 0; w < 4; w++) {
      const left = w % 2 === 0, front = w < 2, st = front ? car.steerVis : 0;
      const m = TR(left ? 0.815 : -0.815, 0.345, front ? 1.45 : -1.45, (left ? 0 : PI) + st, (left ? 1 : -1) * car.wheel);
      pr.u('uModel', M4.mul(car.M, m, tmpM)); GL.draw(wheelMesh);
    }
  }
  function render(dt) {
    const q = QL[A.quality]; lampCache = null;
    let dpr = window.devicePixelRatio || 1; const cw = canvas.clientWidth, ch = canvas.clientHeight; if (!cw || !ch) return;
    const budget = q.px * A.rs * A.rs; if (cw * ch * dpr * dpr > budget) dpr = Math.sqrt(budget / (cw * ch));
    const w = Math.max(2, Math.round(cw * dpr)), h = Math.max(2, Math.round(ch * dpr));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    Post.resize(w, h, q.msaa);
    const proj = M4.persp(fov * PI / 180, w / h, 0.25, 9000), view = M4.lookAt([0, 0, 0], V3.sub(at, eye), upV); VP = M4.mul(proj, view);
    if ((packT -= dt || 0.016) <= 0) { packT = 0.2; packTrees(); }
    const aurOff = [car.x * 0.0004, 0, car.z * 0.0004];
    // 1. the sky map
    GL.bind(envRT); gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.depthMask(false);
    common(P.env).u('uAurI', A.aur || 1).u('uAurOff', aurOff).u('uGround', [0.05, 0.08, 0.095].map(x => x * (0.7 + 0.3 * (A.aur || 1)))).u('uScat', 0);
    gl.bindVertexArray(tri); gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindTexture(gl.TEXTURE_2D, envRT.color); gl.generateMipmap(gl.TEXTURE_2D);
    gl.enable(gl.DEPTH_TEST); gl.depthMask(true);
    // 2. moon shadows: an orthographic box over the ground around the car, snapped to its texels
    if (shadowRT) {
      const R = 46, D = 220, fwd = V3.norm([at[0] - eye[0], 0, at[2] - eye[2]]), focus = V3.madd(car.pos, fwd, 16);
      const rgt = V3.norm(V3.cross([0, 1, 0], MOON)), upL = V3.cross(MOON, rgt), tex = 2 * R / shadowSize;
      const fr = Math.round(V3.dot(focus, rgt) / tex) * tex - V3.dot(focus, rgt), fu = Math.round(V3.dot(focus, upL) / tex) * tex - V3.dot(focus, upL);
      const fc = V3.add(focus, V3.add(V3.mul(rgt, fr), V3.mul(upL, fu)));
      const lv = M4.lookAt(V3.mul(MOON, D), [0, 0, 0], [0, 1, 0]), lp = M4.ortho(-R, R, -R, R, 1, D * 2), lvp = M4.mul(lp, lv);
      const T = M4.ident(); T[12] = -fc[0]; T[13] = -fc[1]; T[14] = -fc[2]; lightVP = M4.mul(lvp, T);
      GL.bind(shadowRT); gl.disable(gl.CULL_FACE); gl.clear(gl.DEPTH_BUFFER_BIT); gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(2, 4);
      P.depth.use().u('uVP', lvp).u('uCam', fc); drawCar(P.depth, true);
      P.treeDepth.use().u('uVP', lvp).u('uCam', fc); GL.draw(treeHi); GL.draw(treeLo);
      gl.disable(gl.POLYGON_OFFSET_FILL);
    }
    // 3. the scene
    GL.bind(Post.scene); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.depthFunc(gl.LEQUAL);
    gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK); gl.frontFace(gl.CCW); gl.disable(gl.CULL_FACE);
    common(P.road); for (const c of World.chunks.values()) GL.draw(c.mesh);
    common(P.terr); for (const t of World.tiles.values()) GL.draw(t.mesh);
    common(P.tree); GL.draw(treeHi); GL.draw(treeLo);
    common(P.mtn); GL.draw(mtnMesh);
    // marks in the snow (multiplied), then the soft dark under the car
    gl.enable(gl.BLEND); gl.depthMask(false); gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(-2, -4);
    Skid.flush(); if (Skid.mesh.count) { gl.blendFunc(gl.DST_COLOR, gl.ZERO); common(P.skid); GL.draw(Skid.mesh); }
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    { const m = Float32Array.from(car.M); m[13] += 0.02; P.blob.use().u('uVP', VP).u('uCam', eye).u('uModel', m).u('uTint', [0, 0, 0, 0.75]); GL.draw(blobMesh); }
    gl.disable(gl.POLYGON_OFFSET_FILL); gl.disable(gl.BLEND); gl.depthMask(true);
    common(P.car); drawCar(P.car, false);
    // the sky last, only where nothing stands in front of it
    gl.depthMask(false); common(P.sky).u('uInvVP', M4.invert(VP)).u('uAurI', A.aur || 1).u('uAurOff', aurOff).u('uSteps', q.steps); gl.bindVertexArray(tri); gl.drawArrays(gl.TRIANGLES, 0, 3);
    // thrown snow, falling snow
    const fwdV = V3.norm(V3.sub(at, eye)), right = V3.norm(V3.cross(fwdV, upV)), up2 = V3.cross(right, fwdV);
    const inst = FX.update(dt);
    gl.enable(gl.BLEND);
    const dbg = window.__nl.dbg || {};
    if (FX.n && !dbg.noPart) { GL.setInstances(partMesh, inst, FX.n); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); common(P.part).u('uRight', right).u('uUp', up2); GL.draw(partMesh); }
    gl.blendFunc(gl.ONE, gl.ONE);
    const vel = A.state === 'title' && shot.k !== 1 ? [0, 0, 0] : [Math.sin(car.phi) * car.v, 0, Math.cos(car.phi) * car.v];
    common(P.flake).u('uRight', right).u('uUp', up2).u('uVel', vel).u('uBox', 22); if (!dbg.noFlake) GL.draw(flakeMesh, q.flakes);
    gl.disable(gl.BLEND); gl.depthMask(true);
    Post.run({ exposure: 1.5, speed: A.state === 'play' && !A.freeCam ? smooth(32, 55, car.v) * 0.45 : 0, time: A.time, turbo: car.boost * 0.5, bloom: 0.2, vignette: 0.7, flash: 0, sat: 1.08, sun: [0, 0, 0, w / h] });
  }
  // ---- for scripts and tests
  window.__nl = { A, car, Road, World, FX, Car, get eye() { return eye; },
    sim(sec, fn) { const H = 1 / 120; for (let t = 0; t < sec; t += H) { Car.step(car, H, fn ? fn(car, t) : Car.pilot(car, t)); car.events.length = 0; if (((t / H) | 0) % 30 === 0) World.update(car.s, car.pos, car.fwd, 6); } },
    tick(sec, fn) { for (let t = 0; t < sec; t += 1 / 60) { A.time += 1 / 60; const old = Input.poll; if (fn) Input.poll = () => fn(car); step(1 / 60); Input.poll = old; camera(1 / 60); FX.update(1 / 60); } packT = 0; },
    fill() { for (let i = 0; i < 400 && World.update(car.s, car.pos, car.fwd, 8) > 0; i++); packT = 0; },
    view(e, a, f) { A.freeCam = e ? { e, a, f: f || 50 } : null; } };
  return A;
})();
if (document.readyState === 'loading') addEventListener('DOMContentLoaded', () => App.init()); else App.init();
