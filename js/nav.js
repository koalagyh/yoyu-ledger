(function (App) {
  'use strict';

  var SWIPE_MIN = 80;      // 横向滑动超过这个距离才算返回手势
  var MAX_TIME = 900;      // 慢速拖动不算
  var DOUBLE_MS = 1300;    // 首页同方向连续两次的时间窗
  var lastDir = null;
  var lastAt = 0;
  var suppressClickUntil = 0; // 横滑经过底部导航时，别把抬手当成点「+」
  var pressTarget = null;     // 这次手势按下的元素，用来判断抬手算不算点击

  // 先关最上层的弹层。记账弹层要点 × 而不是直接 remove，否则会把草稿丢掉
  function closeTop() {
    // 月份滚轮浮层：直接移除，不改变当前月份
    var wheel = document.querySelectorAll('.mp-mask');
    if (wheel.length) {
      wheel[wheel.length - 1].remove();
      return true;
    }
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

  // 捕获阶段拦掉横滑后那一下误触点击。只拦底部导航和手势起点上的按钮，
  // 否则横滑后马上弹出的「取消」也会被吃掉
  document.addEventListener('click', function (e) {
    if (Date.now() >= suppressClickUntil) return;
    var t = e.target;
    var inNav = !!(t && t.closest && t.closest('#bottom-nav'));
    var sameOrigin = !!(pressTarget && t && (t === pressTarget || pressTarget.contains(t)));
    if (inNav || sameOrigin) {
      e.preventDefault();
      e.stopPropagation();
    }
  }, true);

  function bindSwipe() {
    var el = document.getElementById('app') || document.body;
    if (!el || el.getAttribute('data-nav-swipe') === '1') return;
    el.setAttribute('data-nav-swipe', '1');
    var start = null;
    var moved = false;

    function begin(x, y, target) {
      moved = false;
      pressTarget = target;
      start = {
        x: x, y: y, t: Date.now(),
        fromNav: !!(target && target.closest && target.closest('#bottom-nav'))
      };
    }

    function track(x, y) {
      if (!start) return false;
      var dx = x - start.x;
      var dy = y - start.y;
      if (Math.abs(dx) > 10 || Math.abs(dy) > 10) moved = true;
      return moved;
    }

    // 手势结束：返回 true 表示这次抬手不能当成点击
    function finish(x, y) {
      if (!start) return false;
      var s = start;
      var dragged = moved;
      start = null;
      moved = false;
      // 只有真的拖动过才吞掉这次点击；单纯点一下底部 tab 还是要能切页
      var swallow = dragged;
      if (swallow) suppressClickUntil = Date.now() + 400;
      var dx = x - s.x;
      var dy = y - s.y;
      if (Date.now() - s.t > MAX_TIME || Math.abs(dx) < SWIPE_MIN || Math.abs(dy) > 40) return swallow;
      var dir = dx < 0 ? 'left' : 'right';
      if (back()) { lastDir = null; lastAt = 0; return swallow; }
      var now = Date.now();
      if (App.router.current && App.router.current() === 'home' &&
          lastDir === dir && now - lastAt < DOUBLE_MS) {
        lastDir = null; lastAt = 0;
        requestExit();
        return swallow;
      }
      lastDir = dir;
      lastAt = now;
      return swallow;
    }

    // 触摸屏：pointer 事件在横向拖动刚开始时会被浏览器 pointercancel 掉（交给滚动手势），
    // 只能自己处理 touch 事件，并在确认是横向滑动时 preventDefault 抢回控制权
    el.addEventListener('touchstart', function (e) {
      if (e.touches.length !== 1 || ignored(e)) { start = null; return; }
      begin(e.touches[0].clientX, e.touches[0].clientY, e.target);
    }, { passive: true });

    el.addEventListener('touchmove', function (e) {
      if (!start || e.touches.length !== 1) return;
      var t = e.touches[0];
      track(t.clientX, t.clientY);
      var dx = Math.abs(t.clientX - start.x);
      var dy = Math.abs(t.clientY - start.y);
      // 横向为主时才拦，纵向留给页面滚动
      if (dx > 12 && dx > dy) e.preventDefault();
    }, { passive: false });

    el.addEventListener('touchend', function (e) {
      if (!start) return;
      var t = (e.changedTouches && e.changedTouches[0]) || null;
      if (!t) { start = null; return; }
      finish(t.clientX, t.clientY);
    });

    el.addEventListener('touchcancel', function () { start = null; moved = false; });

    // 鼠标/触控板：继续用 pointer 事件，触摸指针交给上面的 touch 流程
    el.addEventListener('pointerdown', function (e) {
      if (e.pointerType === 'touch') return;
      if (ignored(e)) { start = null; moved = false; return; }
      // 防止横向拖动变成文字选择/拖拽
      e.preventDefault();
      begin(e.clientX, e.clientY, e.target);
    });
    el.addEventListener('pointermove', function (e) {
      if (e.pointerType === 'touch') return;
      track(e.clientX, e.clientY);
    });
    el.addEventListener('pointerup', function (e) {
      if (e.pointerType === 'touch') return;
      finish(e.clientX, e.clientY);
    });
    el.addEventListener('pointercancel', function () { start = null; moved = false; });
  }

  App.nav = { back: back, requestExit: requestExit, bindSwipe: bindSwipe,
    _state: function () { return { lastDir: lastDir, lastAt: lastAt }; } };
  // 给原生层调用的同步接口：true 表示这次返回已被页面消费
  window.App.navBack = function () { return !!back(); };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bindSwipe);
  else bindSwipe();
})(window.App = window.App || {});
