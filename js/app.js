(function (App) {
  'use strict';

  var KIND_TEXT = {
    idb: 'IndexedDB（本机数据库）',
    local: '浏览器 localStorage（IndexedDB 被禁用）',
    memory: '仅内存（不保存）'
  };

  function showStorageNotice() {
    var kind = App.db.kind();
    if (kind === 'idb') return;
    if (kind === 'local') {
      App.ui.banner('当前环境禁用了 IndexedDB，已改用浏览器 localStorage 保存，数据仍在。容量有限，建议定期导出备份。', 'warn');
      return;
    }
    App.ui.banner('当前环境禁止一切本地存储（常见于预览面板的沙箱窗口），数据只存在内存里，刷新就没了。请到文件夹里双击 index.html，用 Chrome / Edge 打开使用。', 'error');
  }

  // 右上角常驻的「只看自己 / 合并」切换
  function mountLedgerToggle() {
    var app = document.getElementById('app');
    if (!app || document.getElementById('ledger-toggle')) return;
    var btn = document.createElement('button');
    btn.id = 'ledger-toggle';
    btn.className = 'ledger-toggle';
    btn.onclick = function () {
      var s = App.store.getState().settings;
      if (!s) return;
      if (s.viewMode === 'merged') {
        return App.store.saveSettings({ viewMode: 'split' }).then(refresh);
      }
      var ids = App.store.getState().ledgers.map(function (l) { return l.id; });
      return App.store.saveSettings({ viewMode: 'merged', selectedLedgerIds: ids }).then(refresh);
    };
    app.appendChild(btn);
    function refresh() { update(); App.router.go(App.router.current()); }
    function update() {
      var s = App.store.getState().settings;
      var merged = s && s.viewMode === 'merged';
      var n = merged ? App.store.getVisibleLedgerIds().length : 0;
      btn.textContent = merged ? '合并 ' + n + ' 本' : '只看自己';
      btn.title = merged ? '当前把多个账本合在一起看，点击只看自己' : '当前只看自己的账本，点击合并查看全部';
      btn.classList.toggle('merged', !!merged);
    }
    update();
    App.store.onChange(update);
  }

  function boot() {
    App.store.load().then(function () {
      return App.recurring.runDueRules();
    }).then(function (n) {
      App.router.init();
      mountLedgerToggle();
      window.__APP_READY__ = true;
      if (n > 0) App.ui.toast('已自动记 ' + n + ' 笔周期账');
      showStorageNotice();
    }).catch(function (e) {
      document.getElementById('view').innerHTML = '<div class="card">启动失败：' + App.util.escapeHtml(e.message) + '</div>';
      console.error(e);
    });
  }

  App.storageText = function () { return KIND_TEXT[App.db.kind()] || '未知'; };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})(window.App = window.App || {});
