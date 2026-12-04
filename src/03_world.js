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
