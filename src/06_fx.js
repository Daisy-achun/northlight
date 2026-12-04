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
