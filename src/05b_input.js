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
