/* 横屏提示 + 小工具锁竖屏时的「假横屏」布局（旋转 #app 并重映射触点）。
   手机横过来后自动进入横屏；仅保留「仍然竖屏玩」。 */
(function () {
  var el = document.getElementById('rotate');
  var btn = document.getElementById('rotOk');
  var stage = document.getElementById('app');
  if (!el || !btn || !stage) return;

  var allowPortrait = false;
  var forced = false;
  var xhsLand = false;

  function viewportLandscape() {
    var w = window.innerWidth || 0;
    var h = window.innerHeight || 0;
    return w > 0 && h > 0 && w > h;
  }

  function deviceLandscape() {
    if (viewportLandscape()) return true;
    if (xhsLand) return true;
    try {
      var t = screen.orientation && screen.orientation.type;
      if (t && String(t).indexOf('landscape') === 0) return true;
    } catch (e) {}
    try {
      var o = window.orientation;
      if (o === 90 || o === -90) return true;
    } catch (e) {}
    try {
      if (screen.width && screen.height && screen.width > screen.height) return true;
    } catch (e) {}
    return false;
  }

  function isCoarsePointer() {
    try {
      return window.matchMedia('(pointer: coarse)').matches;
    } catch (e) {
      return true;
    }
  }

  function setForced(on) {
    if (forced === on) return;
    forced = on;
    document.body.classList.toggle('force-land', on);
    try {
      window.dispatchEvent(new Event('resize'));
    } catch (e) {}
  }

  function sync() {
    var coarse = isCoarsePointer();
    var vpLand = viewportLandscape();
    var devLand = deviceLandscape();

    if (allowPortrait || !coarse) {
      el.classList.add('off');
      el.classList.remove('need');
      setForced(false);
      return;
    }

    if (vpLand) {
      el.classList.add('off');
      el.classList.remove('need');
      setForced(false);
      return;
    }

    if (devLand) {
      el.classList.add('off');
      el.classList.remove('need');
      setForced(true);
      return;
    }

    el.classList.remove('off');
    el.classList.add('need');
    setForced(false);
  }

  btn.addEventListener('click', function () {
    allowPortrait = true;
    el.classList.add('off');
    el.classList.remove('need');
    setForced(false);
    try {
      if (window.UI) window.UI.rotOk = true;
    } catch (e) {}
  });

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

  function pollXhs() {
    try {
      var mt = window.xhs && window.xhs.miniTool;
      if (!mt || typeof mt.getWindowInfo !== 'function') return;
      Promise.resolve(mt.getWindowInfo()).then(function (info) {
        if (!info) return;
        var sw = info.screenWidth || 0;
        var sh = info.screenHeight || 0;
        xhsLand = !!(sw > 0 && sh > 0 && sw > sh);
        sync();
      }).catch(function () {});
    } catch (e) {}
  }

  sync();
  pollXhs();
  setInterval(function () {
    sync();
    pollXhs();
  }, 800);
})();
