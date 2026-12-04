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
    if (!instant && matchMedia('(pointer: coarse)').matches) { const el = document.documentElement; try { (el.requestFullscreen || el.webkitRequestFullscreen).call(el).then(() => screen.orientation && screen.orientation.lock && screen.orientation.lock('landscape').catch(() => { })).catch(() => { }); } catch (e) { } }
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
