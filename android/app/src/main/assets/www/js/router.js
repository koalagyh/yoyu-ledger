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

  function renderNav() {
    var nav = document.getElementById('bottom-nav');
    if (!nav) return;
    nav.innerHTML = TABS.map(function (t) {
      var cls = 'nav-item' + (t.id === current ? ' active' : '') + (t.id === 'add' ? ' nav-add' : '');
      return '<button class="' + cls + '" data-tab="' + t.id + '">' + t.name + '</button>';
    }).join('');
  }

  function go(tab, params) {
    if (!TABS.some(function (t) { return t.id === tab; })) tab = 'home';
    current = tab;
    renderNav();
    var view = document.getElementById('view');
    view.innerHTML = '';
    var render = App.pages[tab];
    if (render) render(view, params || {});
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

  App.router = { TABS, go, init, current: function () { return current; } };
})(window.App = window.App || {});
