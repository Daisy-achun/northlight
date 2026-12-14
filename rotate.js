/* 横屏提示 + 小工具锁竖屏时的「假横屏」（旋转 #app 并重映射触点）。
   小红书禁用网页 DeviceOrientation；改用：
   1) miniTool.getWindowInfo 的 screen 宽高
   2) miniTool 陀螺仪角速度：转约 90° 后视为横屏
   3) 点主文案「请把手机横过来」可确认进入

   进门后：横屏横操作、竖屏竖操作；提示只出现一次。 */
(function () {
  var el = document.getElementById('rotate');
  var btn = document.getElementById('rotOk');
  var stage = document.getElementById('app');
  var main = el && (el.querySelector('[data-rot-main]') || el.querySelector('[data-t="rotate"]'));
  if (!el || !btn || !stage) return;

  var gateDone = false;
  var forced = false;
  var xhsLand = false;
  var gyroLand = false;
  var userConfirmLand = false;
  var gyroOn = false;
  var accum = 0;
  var moving = false;
  var lastGyroT = 0;
  var gyroHandler = null;

  function inXhs() {
    try {
      return !!(window.xhs && (window.xhs.miniTool || window.xhs.AI));
    } catch (e) {
      return false;
    }
  }

  if (inXhs()) {
    try { document.documentElement.classList.add('xhs-embed'); } catch (e) {}
  }

  function viewportLandscape() {
    var w = window.innerWidth || 0;
    var h = window.innerHeight || 0;
    return w > 0 && h > 0 && w > h;
  }

  function deviceLandscape() {
    if (viewportLandscape()) return true;
    if (xhsLand || gyroLand || userConfirmLand) return true;
    try {
      var t = screen.orientation && screen.orientation.type;
      if (t && String(t).indexOf('landscape') === 0) return true;
    } catch (e) {}
    try {
      var o = window.orientation;
      if (o === 90 || o === -90 || o === 270) return true;
    } catch (e) {}
    return false;
  }

  function isCoarsePointer() {
    try {
      if (navigator.maxTouchPoints > 0) return true;
      return window.matchMedia('(pointer: coarse)').matches;
    } catch (e) {
      return true;
    }
  }

  function clearForceInsets() {
    var root = document.documentElement;
    ['--gl', '--gt', '--gr', '--gb'].forEach(function (k) {
      root.style.removeProperty(k);
    });
  }

  function setForced(on) {
    if (forced === on) return;
    forced = on;
    document.body.classList.toggle('force-land', on);
    if (on) pollXhs();
    else clearForceInsets();
    try {
      window.dispatchEvent(new Event('resize'));
    } catch (e) {}
  }

  function showGate(show) {
    if (show) {
      el.classList.remove('off');
      el.classList.add('need');
    } else {
      el.classList.add('off');
      el.classList.remove('need');
    }
  }

  function finishGate() {
    if (gateDone) return;
    gateDone = true;
    showGate(false);
  }

  function sync() {
    var coarse = isCoarsePointer();
    if (!coarse) {
      showGate(false);
      setForced(false);
      stopGyro();
      return;
    }

    var land = deviceLandscape();

    if (!gateDone) {
      if (land) {
        finishGate();
        setForced(!viewportLandscape());
        startGyro();
        return;
      }
      showGate(true);
      setForced(false);
      startGyro();
      return;
    }

    showGate(false);
    if (land) {
      setForced(!viewportLandscape());
      startGyro();
    } else {
      userConfirmLand = false;
      setForced(false);
      startGyro();
    }
  }

  function enterLandscape() {
    userConfirmLand = true;
    gyroLand = true;
    finishGate();
    sync();
  }

  function enterPortraitPlay() {
    userConfirmLand = false;
    gyroLand = false;
    finishGate();
    setForced(false);
    try {
      if (window.UI) window.UI.rotOk = true;
    } catch (e) {}
    sync();
  }

  btn.addEventListener('click', function (e) {
    e.preventDefault();
    e.stopPropagation();
    enterPortraitPlay();
  });

  function bindMainConfirm(node) {
    if (!node) return;
    node.addEventListener('click', function (e) {
      e.preventDefault();
      enterLandscape();
    });
  }
  bindMainConfirm(main);
  bindMainConfirm(el.querySelector('svg'));

  function miniTool() {
    try {
      return window.xhs && window.xhs.miniTool;
    } catch (e) {
      return null;
    }
  }

  function hasGyroApi(mt) {
    return !!(mt &&
      typeof mt.startGyroscope === 'function' &&
      typeof mt.stopGyroscope === 'function' &&
      typeof mt.onGyroscopeChange === 'function' &&
      typeof mt.offGyroscopeChange === 'function');
  }

  function onGyroFrame(frame) {
    if (!frame) return;
    var x = frame.x || 0, y = frame.y || 0, z = frame.z || 0;
    var rate = Math.sqrt(x * x + y * y + z * z);
    var now = Date.now();
    var dt = lastGyroT ? Math.min(0.25, (now - lastGyroT) / 1000) : 0.06;
    lastGyroT = now;

    if (rate > 0.7) {
      accum += rate * dt;
      moving = true;
    } else if (moving && rate < 0.28) {
      moving = false;
      if (accum > 0.85) {
        if (!forced) {
          gyroLand = true;
        } else {
          gyroLand = false;
          userConfirmLand = false;
        }
        sync();
      }
      accum = 0;
    } else if (!moving) {
      accum *= 0.9;
    }
  }

  function startGyro() {
    var mt = miniTool();
    if (!hasGyroApi(mt) || gyroOn) return;
    gyroHandler = onGyroFrame;
    try {
      mt.onGyroscopeChange(gyroHandler);
      Promise.resolve(mt.startGyroscope({ interval: 'ui' })).then(function () {
        gyroOn = true;
      }).catch(function () {
        try { mt.offGyroscopeChange(gyroHandler); } catch (e) {}
        gyroHandler = null;
      });
    } catch (e) {
      gyroHandler = null;
    }
  }

  function stopGyro() {
    var mt = miniTool();
    if (!mt || !gyroOn && !gyroHandler) return;
    try {
      if (typeof mt.stopGyroscope === 'function') {
        Promise.resolve(mt.stopGyroscope()).catch(function () {});
      }
    } catch (e) {}
    try {
      if (gyroHandler && typeof mt.offGyroscopeChange === 'function') {
        mt.offGyroscopeChange(gyroHandler);
      }
    } catch (e) {}
    gyroOn = false;
    gyroHandler = null;
    accum = 0;
    moving = false;
    lastGyroT = 0;
  }

  function remapEvent(e) {
    if (!forced) return;
    var W = window.innerWidth || 0;
    if (W < 1) return;
    var sx = e.clientX;
    var sy = e.clientY;
    var lx = sy;
    var ly = W - sx;
    try {
      Object.defineProperty(e, 'clientX', { configurable: true, get: function () { return lx; } });
      Object.defineProperty(e, 'clientY', { configurable: true, get: function () { return ly; } });
      Object.defineProperty(e, 'pageX', { configurable: true, get: function () { return lx; } });
      Object.defineProperty(e, 'pageY', { configurable: true, get: function () { return ly; } });
      Object.defineProperty(e, 'x', { configurable: true, get: function () { return lx; } });
      Object.defineProperty(e, 'y', { configurable: true, get: function () { return ly; } });
    } catch (err) {}
  }

  ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'click'].forEach(function (type) {
    document.addEventListener(type, remapEvent, true);
  });

  window.addEventListener('resize', sync, { passive: true });
  window.addEventListener('orientationchange', function () {
    setTimeout(sync, 50);
    setTimeout(sync, 300);
  });
  try {
    if (screen.orientation && screen.orientation.addEventListener) {
      screen.orientation.addEventListener('change', function () { setTimeout(sync, 50); });
    }
  } catch (e) {}

  // force-land：逻辑左≈原 top（含胶囊）；逻辑上≈原 right
  function applyForceLandInsets(info) {
    var root = document.documentElement;
    var ww = Number(info && info.windowWidth) || window.innerWidth || 0;
    var wh = Number(info && info.windowHeight) || window.innerHeight || 0;
    var sa = (info && info.safeArea) || {};
    var insetTop = Number(sa.top) || 0;
    var insetLeft = Number(sa.left) || 0;
    var insetRight = sa.right != null ? Math.max(0, ww - Number(sa.right)) : 0;
    var insetBottom = sa.bottom != null ? Math.max(0, wh - Number(sa.bottom)) : 0;
    var padTop = insetTop;
    try {
      var mb = (info && info.menuButtons) || {};
      var caps = [mb.capsule, mb.back, mb.me, mb.share];
      for (var i = 0; i < caps.length; i++) {
        var r = caps[i];
        if (!r || !(r.width > 0) || !(r.height > 0)) continue;
        if (r.bottom != null) padTop = Math.max(padTop, Number(r.bottom) || 0);
      }
    } catch (e) {}
    var gl = Math.max(72, padTop + 12);
    var gt = Math.max(8, insetRight + 6);
    var gr = Math.max(12, insetBottom + 8);
    var gb = Math.max(12, insetLeft + 8);
    root.style.setProperty('--gl', gl + 'px');
    root.style.setProperty('--gt', gt + 'px');
    root.style.setProperty('--gr', gr + 'px');
    root.style.setProperty('--gb', gb + 'px');
  }

  function readXhsInfo(info) {
    if (!info) return;
    var sw = Number(info.screenWidth) || 0;
    var sh = Number(info.screenHeight) || 0;
    if (sw > 0 && sh > 0) xhsLand = sw > sh;
    if (forced || document.body.classList.contains('force-land')) {
      applyForceLandInsets(info);
    }
    sync();
  }

  function pollXhs() {
    var mt = miniTool();
    if (!mt || typeof mt.getWindowInfo !== 'function') return;
    Promise.resolve(mt.getWindowInfo()).then(readXhsInfo).catch(function () {});
  }

  if (!inXhs()) {
    try {
      window.addEventListener('deviceorientation', function (e) {
        if (e.beta == null || e.gamma == null) return;
        var land = Math.abs(e.gamma) > 40 && Math.abs(e.gamma) > Math.abs(e.beta) + 5;
        if (land !== gyroLand) {
          gyroLand = land;
          sync();
        }
      }, true);
    } catch (e) {}
  }

  sync();
  pollXhs();
  setInterval(function () {
    sync();
    pollXhs();
  }, 500);

  document.addEventListener('visibilitychange', function () {
    if (document.hidden) stopGyro();
    else sync();
  });
})();
