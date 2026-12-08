(function (App) {
  'use strict';

  var SWIPE_MIN = 80;      // 横向滑动超过这个距离才算返回手势
  var MAX_TIME = 900;      // 慢速拖动不算
  var DOUBLE_MS = 1300;    // 首页同方向连续两次的时间窗
  var lastDir = null;
  var lastAt = 0;
  var suppressClickUntil = 0; // 横滑经过底部导航时，别把抬手当成点「+」

  // 先关最上层的弹层。记账弹层要点 × 而不是直接 remove，否则会把草稿丢掉
  function closeTop() {
    var sheets = document.querySelectorAll('.sheet-mask');
    if (sheets.length) {
      var sheet = sheets[sheets.length - 1];
      var close = sheet.querySelector('.sheet-close');
      if (close) close.click(); else sheet.remove();
      return true;
    }
    var modals = document.querySelectorAll('.modal-mask:not(.sheet-mask)');
    if (modals.length) {
      var modal = modals[modals.length - 1];
      var cancel = modal.querySelector('[data-no]');
      if (cancel) cancel.click(); else modal.remove();
      return true;
    }
    return false;
  }

  function back() {
    if (closeTop()) return true;
    // 先回到路由栈里的上一页（同一 tab 的子页面也算），再谈非首页回首页
    if (App.router.back && App.router.back()) return true;
    var cur = App.router.current ? App.router.current() : 'home';
    if (cur !== 'home') {
      App.router.go('home');
      return true;
    }
    return false;
  }

  function requestExit() {
    App.ui.confirmBox('确定退出有余？', function () {
      var api = App.bridge && App.bridge.nativeApi && App.bridge.nativeApi();
      if (api && typeof api.exitApp === 'function') {
        try { api.exitApp(); return; } catch (e) { }
      }
      App.ui.toast('浏览器环境不会关闭应用');
    });
  }

  function ignored(e) {
    return !!(e.target && e.target.closest &&
      e.target.closest('.tx-swipe, .acc-pick, .rec-chip-row, .cat-grid, .rec-keypad, input, textarea, select'));
  }

  // 捕获阶段拦掉横滑后那一下误触点击
  document.addEventListener('click', function (e) {
    if (Date.now() < suppressClickUntil) {
      e.preventDefault();
      e.stopPropagation();
    }
  }, true);

  function bindSwipe() {
    var el = document.getElementById('app') || document.body;
    if (!el || el.getAttribute('data-nav-swipe') === '1') return;
    el.setAttribute('data-nav-swipe', '1');
    var start = null;
    el.addEventListener('pointerdown', function (e) {
      if (ignored(e)) { start = null; return; }
      // 防止横向拖动变成文字选择/拖拽，否则下一次指针事件会被 pointercancel
      e.preventDefault();
      start = {
        x: e.clientX, y: e.clientY, t: Date.now(),
        fromNav: !!(e.target && e.target.closest && e.target.closest('#bottom-nav'))
      };
    });
    el.addEventListener('pointerup', function (e) {
      if (!start) return;
      var s = start;
      start = null;
      var dx = e.clientX - s.x;
      var dy = e.clientY - s.y;
      if (Date.now() - s.t > MAX_TIME || Math.abs(dx) < SWIPE_MIN || Math.abs(dy) > 40) return;
      // 从底部导航开始划：这是一次手势，不是点「+」
      if (s.fromNav) suppressClickUntil = Date.now() + 400;
      var dir = dx < 0 ? 'left' : 'right';
      if (back()) { lastDir = null; lastAt = 0; return; }
      var now = Date.now();
      if (App.router.current && App.router.current() === 'home' &&
          lastDir === dir && now - lastAt < DOUBLE_MS) {
        lastDir = null; lastAt = 0;
        requestExit();
        return;
      }
      lastDir = dir;
      lastAt = now;
    });
    el.addEventListener('pointercancel', function () { start = null; });
  }

  App.nav = { back: back, requestExit: requestExit, bindSwipe: bindSwipe,
    _state: function () { return { lastDir: lastDir, lastAt: lastAt }; } };
  // 给原生层调用的同步接口：true 表示这次返回已被页面消费
  window.App.navBack = function () { return !!back(); };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bindSwipe);
  else bindSwipe();
})(window.App = window.App || {});
