// ---------------------------------------------------------------- words (zh / en) and the few things on screen
const I18N = (() => {
  const S = {
    zh: { start: '轻触开始', hint: '戴上耳机 · 横屏', paint: '车漆', drift: '漂 移', driftBtn: '漂移', tip: '左边按住转向　右边按住漂移',
      paused: '暂停', steer: '转向', sound: '声音', quality: '画质', resume: '继续', on: '开', off: '关', touch: '按键', tilt: '倾斜',
      qa: '自动', q0: '流畅', q1: '均衡', q2: '高', rotate: '请把手机横过来', rotOk: '仍然竖屏玩', km: '公里',
      keys: '键盘：← → 转向　空格 漂移　Esc 暂停', p0: '极夜黑', p1: '深海蓝', p2: '勃艮第', p3: '冷杉绿', m: '米', driftEnd: '漂移' },
    en: { start: 'Tap to drive', hint: 'Headphones on · landscape', paint: 'Paint', drift: 'DRIFT', driftBtn: 'DRIFT', tip: 'Hold left side to steer · hold right side to drift',
      paused: 'Paused', steer: 'Steering', sound: 'Sound', quality: 'Quality', resume: 'Resume', on: 'On', off: 'Off', touch: 'Buttons', tilt: 'Tilt',
      qa: 'Auto', q0: 'Smooth', q1: 'Balanced', q2: 'High', rotate: 'Turn your phone sideways', rotOk: 'Play upright anyway', km: 'km',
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
    $('rotOk').addEventListener('click', () => { $('rotate').classList.remove('need'); U.rotOk = true; });
    // 小红书小工具容器注入 window.xhs，且壳常锁竖屏；禁用 Web DeviceOrientation，转向只用触屏
    U.inMiniTool = !!(window.xhs && (window.xhs.miniTool || window.xhs.AI));
    try { if (!U.inMiniTool && window.top !== window.self) U.inMiniTool = true; } catch (e) { U.inMiniTool = true; }
    if (U.inMiniTool) {
      document.documentElement.classList.add('xhs-embed');
      U.rotOk = true;
      try { if (Input.mode === 'tilt') Input.setMode('touch'); } catch (e) { }
    }
    const chips = (id, items, get, setf) => { const el = $(id); el.innerHTML = ''; items.forEach(([v, label]) => { const b = document.createElement('button'); b.className = 'chip' + (get() === v ? ' on' : ''); b.textContent = label;
      b.addEventListener('click', async () => { await setf(v); chips(id, items, get, setf); }); el.appendChild(b); }); };
    U.opts = () => {
      const steer = U.inMiniTool ? [['touch', T('touch')]] : [['touch', T('touch')], ['tilt', T('tilt')]];
      chips('oSteer', steer, () => Input.mode, v => Input.setMode(v));
      chips('oSound', [[false, T('on')], [true, T('off')]], () => Sound.muted, v => Sound.mute(v));
      chips('oQ', [[-1, T('qa')], [0, T('q0')], [1, T('q1')], [2, T('q2')]], () => app.autoQ ? -1 : app.quality, v => app.setQuality(v));
    };
    Input.bindTouch($('touch'));
    const rot = () => { const need = !U.rotOk && innerHeight > innerWidth && matchMedia('(pointer: coarse)').matches; $('rotate').classList.toggle('need', need); };
    addEventListener('resize', rot); rot();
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
