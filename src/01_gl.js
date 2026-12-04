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
