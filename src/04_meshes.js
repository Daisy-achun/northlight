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
