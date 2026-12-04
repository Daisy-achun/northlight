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
