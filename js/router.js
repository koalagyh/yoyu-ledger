(function (App) {
  'use strict';

  var TABS = [
    { id: 'home', name: '首页' },
    { id: 'accounts', name: '账户' },
    { id: 'add', name: '+' },
    { id: 'stats', name: '统计' },
    { id: 'mine', name: '我的' }
  ];
  var current = 'home';
  var currentEntry = { tab: 'home', params: {}, scroll: 0 };
  var history = [];

  function renderNav() {
    var nav = document.getElementById('bottom-nav');
    if (!nav) return;
    nav.innerHTML = TABS.map(function (t) {
      var cls = 'nav-item' + (t.id === current ? ' active' : '') + (t.id === 'add' ? ' nav-add' : '');
      return '<button class="' + cls + '" data-tab="' + t.id + '">' + t.name + '</button>';
    }).join('');
  }

  function routeKey(tab, params) {
    return tab + '|' + JSON.stringify(params || {});
  }

  function scrollTop() {
    return window.scrollY || document.documentElement.scrollTop || 0;
  }

  function renderEntry(entry) {
    current = entry.tab;
    currentEntry = entry;
    renderNav();
    var view = document.getElementById('view');
    view.innerHTML = '';
    var render = App.pages[entry.tab];
    if (render) render(view, entry.params || {});
    // 回到上一页时恢复它原来的滚动位置，而不是从顶部开始
    var target = entry.scroll || 0;
    requestAnimationFrame(function () { window.scrollTo(0, target); });
  }

  function go(tab, params) {
    if (!TABS.some(function (t) { return t.id === tab; })) tab = 'home';
    var entry = { tab: tab, params: Object.assign({}, params || {}), scroll: 0 };
    if (routeKey(currentEntry.tab, currentEntry.params) !== routeKey(tab, entry.params)) {
      currentEntry.scroll = scrollTop();
      history.push(currentEntry);
    }
    renderEntry(entry);
  }

  // 返回上一页：优先回到同一 tab 的上一个子页面，并恢复滚动位置
  function back() {
    if (!history.length) return false;
    renderEntry(history.pop());
    return true;
  }

  function init() {
    var nav = document.getElementById('bottom-nav');
    nav.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-tab]');
      if (btn) go(btn.getAttribute('data-tab'));
    });
    renderNav();
    go('home');
  }

  App.router = {
    TABS: TABS, go: go, init: init, back: back,
    current: function () { return current; },
    currentParams: function () { return Object.assign({}, currentEntry.params); },
    historyDepth: function () { return history.length; }
  };
})(window.App = window.App || {});
