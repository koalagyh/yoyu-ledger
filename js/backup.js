(function (App) {
  'use strict';

  var VERSION = 1;
  var DATA_STORES = ['ledgers', 'accounts', 'categories', 'transactions', 'recurringRules', 'exchangeRates', 'settings', 'adjustments'];

  function exportData() {
    var state = App.store.getState();
    var payload = { version: VERSION, exportedAt: new Date().toISOString(), app: 'personal-ledger' };
    DATA_STORES.forEach(function (k) {
      payload[k] = k === 'settings' ? (state.settings ? [state.settings] : []) : (state[k] || []);
    });
    return payload;
  }

  function download() {
    var payload = exportData();
    var blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = '账本备份-' + App.util.dateStr() + '.json';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    return payload;
  }

  function validate(payload) {
    if (!payload || typeof payload !== 'object') throw new Error('文件不是有效 JSON');
    if (payload.app !== 'personal-ledger') throw new Error('不是本应用的备份文件');
    if (!payload.version || payload.version > VERSION) throw new Error('备份版本不兼容');
    DATA_STORES.forEach(function (k) {
      if (!Array.isArray(payload[k])) throw new Error('备份缺少数据：' + k);
    });
    return true;
  }

  function restore(payload) {
    validate(payload);
    var data = {};
    DATA_STORES.forEach(function (k) { data[k] = payload[k]; });
    return App.db.clearAll().then(function () {
      return App.db.bulkPut(data);
    }).then(function () {
      return App.store.load();
    });
  }

  // 导入他人账本：重建 ID 映射，作为新账本加入，不覆盖现有数据
  function importLedger(payload) {
    validate(payload);
    var state = App.store.getState();
    var sourceLedger = (payload.ledgers || [])[0];
    if (!sourceLedger) throw new Error('备份中没有账本');
    var map = {};
    function newId(old) {
      if (!map[old]) map[old] = App.util.uid();
      return map[old];
    }
    var newLedgerId = newId(sourceLedger.id);
    var ledger = Object.assign({}, sourceLedger, { id: newLedgerId, name: sourceLedger.name + '（导入）', source: 'imported', importedFrom: sourceLedger.name, createdAt: Date.now() });
    var accounts = (payload.accounts || []).filter(function (a) { return a.ledgerId === sourceLedger.id; }).map(function (a) {
      return Object.assign({}, a, { id: newId(a.id), ledgerId: newLedgerId });
    });
    var acctIds = {};
    accounts.forEach(function (a) { acctIds[a.id] = a; });
    var categories = (payload.categories || []).filter(function (c) { return c.ledgerId === sourceLedger.id; }).map(function (c) {
      return Object.assign({}, c, { id: newId(c.id), ledgerId: newLedgerId, parentId: c.parentId ? newId(c.parentId) : null });
    });
    var transactions = (payload.transactions || []).filter(function (t) { return t.ledgerId === sourceLedger.id; }).map(function (t) {
      return Object.assign({}, t, { id: newId(t.id), ledgerId: newLedgerId,
        accountId: t.accountId ? newId(t.accountId) : null,
        toAccountId: t.toAccountId ? newId(t.toAccountId) : null,
        categoryId: t.categoryId ? newId(t.categoryId) : null,
        subCategoryId: t.subCategoryId ? newId(t.subCategoryId) : null });
    });
    var rules = (payload.recurringRules || []).filter(function (r) { return r.ledgerId === sourceLedger.id; }).map(function (r) {
      var tpl = Object.assign({}, r.template);
      if (tpl.accountId) tpl.accountId = newId(tpl.accountId);
      if (tpl.toAccountId) tpl.toAccountId = newId(tpl.toAccountId);
      if (tpl.categoryId) tpl.categoryId = newId(tpl.categoryId);
      if (tpl.subCategoryId) tpl.subCategoryId = newId(tpl.subCategoryId);
      return Object.assign({}, r, { id: newId(r.id), ledgerId: newLedgerId, template: tpl });
    });
    return App.db.bulkPut({ ledgers: [ledger], accounts, categories, transactions, recurringRules: rules }).then(function () {
      return App.store.load();
    }).then(function () { return ledger; });
  }

  function readFile(file) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () {
        try { resolve(JSON.parse(reader.result)); }
        catch (e) { reject(new Error('JSON 解析失败')); }
      };
      reader.onerror = function () { reject(new Error('读取文件失败')); };
      reader.readAsText(file);
    });
  }

  function switchLedger(id) { return App.store.saveSettings({ activeLedgerId: id }); }
  function setViewMode(mode) { return App.store.saveSettings({ viewMode: mode }); }

  App.backup = { VERSION, exportData, download, validate, restore, importLedger, readFile, switchLedger, setViewMode };

  App.pages = App.pages || {};
  App.pages.backup = {
    openPanel: function () {
      var state = App.store.getState();
      var html = '<div class="card"><h3>备份</h3><p class="muted" style="font-size:12px">导出全部账本、账户、流水、分类、汇率、周期计划</p>' +
        '<button class="btn-primary" id="bk-export" style="width:100%">导出备份文件</button></div>' +
        '<div class="card"><h3>恢复</h3><p class="muted" style="font-size:12px">从备份文件恢复（会覆盖当前全部数据）</p>' +
        '<button class="btn-ghost" id="bk-restore" style="width:100%">选择备份文件恢复</button></div>' +
        '<div class="card"><h3>账本管理</h3>' +
        state.ledgers.map(function (l) {
          return '<div class="rule-row"><span>' + App.util.escapeHtml(l.name) + (l.source === 'imported' ? '（导入）' : '') + '</span>' +
            '<button class="link-btn" data-ledger="' + l.id + '">切换</button></div>';
        }).join('') +
        '<div class="seg" style="margin-top:10px"><button data-view="split" class="' + (state.settings.viewMode === 'split' ? 'active' : '') + '">拆分 view</button>' +
        '<button data-view="merged" class="' + (state.settings.viewMode === 'merged' ? 'active' : '') + '">合并 view</button></div>' +
        '<button class="btn-ghost" id="bk-import-ledger" style="width:100%;margin-top:8px">导入他人账本</button></div>';

      App.ui.sheet('备份与恢复', html, function (body) {
        body.querySelector('#bk-export').onclick = function () { download(); App.ui.toast('已导出备份文件'); };
        body.querySelector('#bk-restore').onclick = function () {
          var inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.json,application/json';
          inp.onchange = function () {
            var f = inp.files[0]; if (!f) return;
            App.ui.confirmBox('恢复会覆盖当前所有数据，确定吗？', async function () {
              try { var p = await readFile(f); await restore(p); App.ui.toast('恢复成功'); App.router.go('home'); }
              catch (e) { App.ui.toast('恢复失败：' + e.message, 'error'); }
            });
          };
          inp.click();
        };
        body.querySelector('#bk-import-ledger').onclick = function () {
          var inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.json,application/json';
          inp.onchange = function () {
            var f = inp.files[0]; if (!f) return;
            readFile(f).then(function (p) { return importLedger(p); }).then(function (l) {
              App.ui.toast('已导入账本：' + l.name); App.router.go('home');
            }).catch(function (e) { App.ui.toast('导入失败：' + e.message, 'error'); });
          };
          inp.click();
        };
        body.querySelectorAll('[data-ledger]').forEach(function (b) {
          b.onclick = async function () { await switchLedger(b.getAttribute('data-ledger')); App.router.go('home'); };
        });
        body.querySelectorAll('[data-view]').forEach(function (b) {
          b.onclick = async function () { await setViewMode(b.getAttribute('data-view')); App.router.go('mine'); };
        });
      });
    }
  };
})(window.App = window.App || {});
