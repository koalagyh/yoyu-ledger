(function (App) {
  'use strict';

  var VERSION = 3;
  var DATA_STORES = ['ledgers', 'accounts', 'categories', 'transactions', 'recurringRules', 'exchangeRates', 'settings', 'adjustments', 'budgets', 'autoDrafts', 'billImports'];
  // 后加的仓库：旧备份没有这些字段，恢复时按空数组处理
  var OPTIONAL_STORES = ['budgets', 'autoDrafts', 'billImports'];

  function exportData() {
    var state = App.store.getState();
    var payload = { version: VERSION, exportedAt: new Date().toISOString(), app: 'personal-ledger' };
    DATA_STORES.forEach(function (k) {
      payload[k] = k === 'settings' ? (state.settings ? [state.settings] : []) : (state[k] || []);
    });
    return payload;
  }

  function markBackup() {
    return App.store.saveSettings({ lastBackupAt: Date.now() });
  }

  // 是否优先使用「另存为」对话框让用户选位置（测试环境可关掉，走普通下载）
  var pickerEnabled = true;

  // 受限环境（预览面板沙箱等）不能弹「另存为」：先解释原因，再给出能真正拿到 .json 的路径
  function showSaveFallback(payload, blob, name, reason) {
    var json = JSON.stringify(payload, null, 2);
    var framed = false;
    try { framed = window.self !== window.top; } catch (e) { framed = true; }
    var why = framed
      ? '当前是预览面板的沙箱内嵌窗口，浏览器不允许内嵌页弹出系统「另存为」窗口。这是预览环境的限制，不是账本数据的问题。'
      : (reason && reason.name
        ? '保存窗口被浏览器拒绝（' + reason.name + '），当前窗口不能直接选择位置。'
        : '当前环境没有提供「另存为」文件窗口（预览面板的沙箱内嵌窗口也会这样）。');
    var previous = Array.prototype.slice.call(document.querySelectorAll('.sheet-mask'));
    previous.forEach(function (m) { m.remove(); });
    App.ui.sheet('保存备份',
      '<div class="card" style="padding:12px">' +
        '<div class="row"><span class="muted">文件名</span><strong id="sv-name">' + App.util.escapeHtml(name) + '</strong></div>' +
        '<div class="row tx-sub" style="margin-top:6px"><span>格式</span><span>JSON（.json，一个文件包含全部账本）</span></div>' +
      '</div>' +
      '<div class="tx-sub" style="margin-top:10px">' + App.util.escapeHtml(why) + '</div>' +
      '<button class="btn-primary" id="sv-newwin" style="width:100%;margin-top:12px">在新窗口打开并保存（推荐）</button>' +
      '<div class="tx-sub" style="margin-top:6px">新窗口不是内嵌预览，点「导出备份文件」会直接弹出系统保存位置，保存成一个 .json 文件。</div>' +
      '<button class="btn-ghost" id="sv-download" style="width:100%;margin-top:12px">直接下载到默认下载文件夹</button>' +
      '<div class="tx-sub" id="sv-result" style="margin-top:8px"></div>' +
      '<details style="margin-top:14px"><summary class="link-btn" id="sv-copy">复制备份内容</summary>' +
        '<div class="tx-sub" style="margin-top:6px">只有新窗口和下载都被环境拦截时，才需要手动复制。</div>' +
        '<textarea id="sv-text" readonly style="width:100%;height:96px;font-size:11px;font-family:monospace;border:1px solid var(--border);border-radius:8px;padding:8px">' +
        App.util.escapeHtml(json) + '</textarea>' +
        '<button class="btn-ghost" id="sv-copy-btn" style="width:100%;margin-top:8px">复制到剪贴板</button>' +
      '</details>',
      function (body) {
        function copy() {
          var ta = body.querySelector('#sv-text');
          ta.focus(); ta.select();
          var ok = false;
          try { ok = document.execCommand('copy'); } catch (e) { }
          function done(copied) {
            body.querySelector('#sv-result').textContent = copied
              ? '已复制。粘贴到记事本，另存为 ' + name + '（编码 UTF-8）。'
              : '自动复制失败，请手动全选文本框内容并复制。';
          }
          if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(json).then(function () { done(true); }, function () { done(ok); });
          } else done(ok);
        }
        body.querySelector('#sv-newwin').onclick = function () {
          var w = null;
          try { w = window.open(location.href, '_blank'); } catch (e) { w = null; }
          body.querySelector('#sv-result').textContent = w
            ? '已在新窗口打开。请在新窗口进入「我的 → 备份与恢复 → 导出备份文件」，会直接弹出保存位置。'
            : '浏览器拦截了新窗口。请把地址栏里的 index.html 复制到 Chrome / Edge 新标签页打开，再导出。';
        };
        body.querySelector('#sv-copy-btn').onclick = copy;
        body.querySelector('#sv-download').onclick = function () {
          var url = URL.createObjectURL(blob);
          var a = document.createElement('a');
          a.href = url; a.download = name;
          document.body.appendChild(a); a.click(); a.remove();
          setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
          markBackup();
          body.querySelector('#sv-result').textContent =
            '已发起下载。若下载文件夹里没有该文件，说明预览窗口禁止下载，请用「在新窗口打开并保存」。';
        };
      });
  }

  // 导出：优先让用户自己选保存位置；不能选时给明确的替代方式
  function download() {
    var payload = exportData();
    var name = '账本备份-' + App.util.dateStr() + '.json';
    var blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });

    // APK 套壳：优先交给原生层保存，能直接落到用户选的文件夹
    if (App.bridge && App.bridge.isNative() && App.bridge.saveFile) {
      return App.bridge.saveFile(name, blob).then(function (r) {
        return markBackup().then(function () { showExported(name, (r && r.name) || name); });
      }).catch(function (err) {
        if (err && /取消/.test(err.message)) return;
        showSaveFallback(payload, blob, name, err);
      });
    }

    if (pickerEnabled && typeof window.showSaveFilePicker === 'function') {
      var picked;
      try {
        picked = window.showSaveFilePicker({
          suggestedName: name,
          types: [{ description: '账本备份（JSON）', accept: { 'application/json': ['.json'] } }]
        });
      } catch (err) {
        // 沙箱里有些浏览器会同步抛 SecurityError，不能让它冒泡成页面异常
        showSaveFallback(payload, blob, name, err);
        return payload;
      }
      return Promise.resolve(picked).then(function (handle) {
        return handle.createWritable().then(function (w) {
          return w.write(blob).then(function () { return w.close(); });
        }).then(function () {
          return markBackup();
        }).then(function () {
          showExported(name, handle.name || name);
        });
      }).catch(function (err) {
        if (err && err.name === 'AbortError') return; // 用户主动取消
        showSaveFallback(payload, blob, name, err);
      });
    }
    showSaveFallback(payload, blob, name, null);
    return payload;
  }

  function showExported(name, chosenName) {
    var prev = document.querySelector('.sheet-mask');
    if (prev) prev.remove(); // 不叠在备份面板上，避免两个弹窗互相遮挡
    App.ui.sheet('导出完成',
      '<div class="card">' +
        '<div class="row"><span>文件名</span><strong id="exp-name">' + App.util.escapeHtml(chosenName || name) + '</strong></div>' +
        '<div class="row tx-sub" style="margin-top:8px"><span>格式</span><span>JSON（.json，本应用专用备份）</span></div>' +
        '<div class="row tx-sub" style="margin-top:8px"><span>大小</span><span>' + Math.max(1, Math.round(JSON.stringify(exportData()).length / 1024)) + ' KB</span></div>' +
      '</div>' +
      '<div class="tx-sub" id="exp-where">' + (chosenName
        ? '已保存到你刚才选择的位置。'
        : '已交给浏览器下载。默认在「下载 / Downloads」文件夹；Chrome / Edge 按 Ctrl+J 可看到该文件的确切位置。') + '</div>' +
      '<button class="btn-primary" id="exp-ok" style="width:100%;margin-top:14px">知道了</button>',
      function (body, mask) {
        body.querySelector('#exp-ok').onclick = function () { mask.remove(); };
      });
  }

  function validate(payload) {
    if (!payload || typeof payload !== 'object') throw new Error('文件不是有效 JSON');
    if (payload.app !== 'personal-ledger') throw new Error('不是本应用的备份文件');
    if (!payload.version || payload.version > VERSION) throw new Error('备份版本不兼容');
    DATA_STORES.forEach(function (k) {
      var optional = OPTIONAL_STORES.indexOf(k) >= 0;
      if (optional) {
        if (payload[k] != null && !Array.isArray(payload[k])) throw new Error('备份数据格式不对：' + k);
        return;
      }
      if (!Array.isArray(payload[k])) throw new Error('备份缺少数据：' + k);
    });
    return true;
  }

  function restore(payload) {
    validate(payload);
    var data = {};
    DATA_STORES.forEach(function (k) {
      data[k] = Array.isArray(payload[k]) ? payload[k] : [];
    });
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
    var billImports = (payload.billImports || []).filter(function (b) { return b.ledgerId === sourceLedger.id; }).map(function (b) {
      return Object.assign({}, b, { id: newId(b.id), ledgerId: newLedgerId });
    });
    var transactions = (payload.transactions || []).filter(function (t) { return t.ledgerId === sourceLedger.id; }).map(function (t) {
      return Object.assign({}, t, { id: newId(t.id), ledgerId: newLedgerId,
        accountId: t.accountId ? newId(t.accountId) : null,
        toAccountId: t.toAccountId ? newId(t.toAccountId) : null,
        categoryId: t.categoryId ? newId(t.categoryId) : null,
        subCategoryId: t.subCategoryId ? newId(t.subCategoryId) : null,
        importId: t.importId ? newId(t.importId) : null });
    });
    var rules = (payload.recurringRules || []).filter(function (r) { return r.ledgerId === sourceLedger.id; }).map(function (r) {
      var tpl = Object.assign({}, r.template);
      if (tpl.accountId) tpl.accountId = newId(tpl.accountId);
      if (tpl.toAccountId) tpl.toAccountId = newId(tpl.toAccountId);
      if (tpl.categoryId) tpl.categoryId = newId(tpl.categoryId);
      if (tpl.subCategoryId) tpl.subCategoryId = newId(tpl.subCategoryId);
      return Object.assign({}, r, { id: newId(r.id), ledgerId: newLedgerId, template: tpl });
    });
    var budgets = (payload.budgets || []).filter(function (b) { return b.ledgerId === sourceLedger.id; }).map(function (b) {
      return Object.assign({}, b, { id: newId(b.id), ledgerId: newLedgerId,
        categoryId: b.categoryId ? newId(b.categoryId) : null });
    });
    var puts = { ledgers: [ledger], accounts, categories, transactions, recurringRules: rules };
    if (budgets.length) puts.budgets = budgets;
    if (billImports.length) puts.billImports = billImports;
    return App.db.bulkPut(puts).then(function () {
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

  App.backup = { VERSION, exportData, download, validate, restore, importLedger, readFile, switchLedger, setViewMode,
    _setPicker: function (v) { pickerEnabled = !!v; } };

  App.pages = App.pages || {};
  App.pages.backup = {
    openPanel: function () {
      var settings = App.store.getState().settings || {};
      var last = settings.lastBackupAt
        ? new Date(settings.lastBackupAt).toLocaleString('zh-CN')
        : '还没有备份过';
      var html =
        '<div class="card"><h3>备份</h3>' +
          '<div class="tx-sub" style="margin-bottom:8px">把全部账本、账户、流水、分类、周期计划、汇率打包成<b>一个 .json 文件</b>，选一个文件夹保存即可，换设备或重装系统都靠它恢复。</div>' +
          '<div class="row"><span class="muted">文件格式</span><span>.json（本应用专用备份）</span></div>' +
          '<div class="row" style="margin-top:6px"><span class="muted">上次备份</span><span id="last-backup">' + App.util.escapeHtml(last) + '</span></div>' +
          '<button class="btn-primary" id="bk-export" style="width:100%;margin-top:12px">保存备份文件（.json）</button></div>' +
        '<div class="card"><h3>恢复</h3>' +
          '<div class="tx-sub" style="margin-bottom:8px">从本应用导出的 .json 备份恢复，会覆盖当前全部数据。</div>' +
          '<button class="btn-ghost" id="bk-restore" style="width:100%">选择备份文件恢复</button></div>' +
        '<div class="card"><h3>支持的格式</h3>' +
          '<div class="rule-row"><div><div>备份 / 恢复</div><div class="tx-sub">.json —— 只能是本应用导出的备份文件</div></div></div>' +
          '<div class="rule-row"><div><div>账单导入</div><div class="tx-sub">.csv —— 微信 / 支付宝导出的账单</div></div></div>' +
          '<div class="tx-sub" style="margin-top:8px">微信账单是压缩包，需先解压出 .csv 再导入；支付宝可直接选 .csv。</div></div>';

      App.ui.sheet('备份与恢复', html, function (body) {
        body.querySelector('#bk-export').onclick = function () { download(); };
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
      });
    }
  };
})(window.App = window.App || {});
