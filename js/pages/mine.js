(function (App) {
  'use strict';
  App.pages = App.pages || {};

  App.pages.mine = function (view) {
    var rules = App.store.getState().recurringRules.filter(function (r) {
      return App.store.getVisibleLedgerIds().indexOf(r.ledgerId) >= 0;
    });
    var list = rules.length ? rules.map(function (r) {
      var tpl = r.template || {};
      return '<div class="rule-row" data-rule="' + r.id + '">' +
        '<div><div>' + App.recurring.ruleLabel(r) + ' · ' + (App.recurring.TYPE_NAMES[tpl.type] || '') + ' ' + App.util.fmtMoney(tpl.amount) + '</div>' +
        '<div class="tx-sub">下次 ' + (r.nextRunDate || '已完成') + ' · ' + (r.status === 'active' ? '进行中' : r.status === 'paused' ? '已暂停' : '已完成') +
        ' · 已生成 ' + (r.generatedCount || 0) + ' 期</div></div>' +
        '<button class="link-btn" data-toggle="' + r.id + '">' + (r.status === 'active' ? '暂停' : '恢复') + '</button>' +
        '<button class="link-btn" data-del="' + r.id + '">删除</button></div>';
    }).join('') : '<div class="empty">暂无周期计划</div>';

    var s = App.store.getState();
    var settings = s.settings || {};
    var visibleCount = App.store.getVisibleLedgerIds().length;
    var modeText = settings.viewMode === 'merged' ? '合并 ' + visibleCount + ' 本' : '只看自己';
    var lastBackup = settings.lastBackupAt
      ? new Date(settings.lastBackupAt).toLocaleString('zh-CN') : '还没有备份过';

    view.innerHTML =
      '<div class="card"><h3>周期入账计划</h3><div id="rule-list">' + list + '</div></div>' +
      '<div class="card"><h3>账本管理</h3>' +
        '<div class="tx-sub">' + s.ledgers.length + ' 本账本 · 当前' + modeText + '；勾选多本可合并查看</div>' +
        '<button class="btn-ghost" id="ledger-btn" style="width:100%;margin-top:10px">管理账本</button></div>' +
      '<div class="card"><h3>智能记账</h3>' +
        '<div class="tx-sub">一句话记一笔，或拍凭证自动识别金额；识别结果都能改。</div>' +
        '<button class="btn-ghost" id="ai-record-btn" style="width:100%;margin-top:10px">AI 文字记账</button></div>' +
      '<div class="card"><h3>预算 <span class="muted">' + App.budgets.monthLabel(App.util.dateStr()) + '</span></h3>' +
        '<div class="tx-sub">' + (App.budgets.summary().hasBudget
          ? '已用 ' + App.budgets.summary().percent + '% · ' +
            (App.budgets.summary().over ? '超支 ' : '剩余 ') + App.util.fmtMoney(Math.abs(App.budgets.summary().remaining))
          : '还没设置本月预算') + '</div>' +
        '<button class="btn-ghost" id="budget-btn" style="width:100%;margin-top:10px">设置预算</button></div>' +
      '<div class="card"><h3>自动记账 <span class="muted">' +
        (App.autobook ? App.autobook.pending().length + ' 条待确认' : '') + '</span></h3>' +
        '<div class="tx-sub">微信/支付宝通知先变成草稿，确认后入账，并标注「自动」</div>' +
        '<button class="btn-ghost" id="autobook-btn" style="width:100%;margin-top:10px">自动记账设置 / 待确认</button></div>' +
      '<div class="card"><h3>备份与恢复</h3>' +
        '<div class="tx-sub">' + App.util.escapeHtml(lastBackup) + ' · 支持 .json 备份文件</div>' +
        '<button class="btn-ghost" id="backup-btn" style="width:100%;margin-top:10px">导出 / 恢复</button></div>' +
      '<div class="card"><h3>账单导入</h3>' +
        '<div class="tx-sub">支持微信 / 支付宝导出的 .csv 账单，自动去重</div>' +
        '<button class="btn-ghost" id="bill-btn" style="width:100%;margin-top:10px">导入账单</button></div>';

    view.querySelectorAll('[data-toggle]').forEach(function (b) {
      b.onclick = async function (e) {
        e.stopPropagation();
        var id = b.getAttribute('data-toggle');
        var r = App.store.getState().recurringRules.find(function (x) { return x.id === id; });
        var next = r.status === 'active' ? 'paused' : 'active';
        if (next === 'active') {
          var nextDate = App.recurring.calcNextDate(r, App.util.dateStr());
          await App.store.save('recurringRules', Object.assign({}, r, { status: next, nextRunDate: nextDate }));
        } else {
          await App.store.save('recurringRules', Object.assign({}, r, { status: next }));
        }
        App.router.go('mine');
      };
    });
    view.querySelectorAll('[data-del]').forEach(function (b) {
      b.onclick = function (e) {
        e.stopPropagation();
        var id = b.getAttribute('data-del');
        App.ui.confirmBox('删除这个周期计划？已生成的流水会保留。', async function () {
          await App.store.remove('recurringRules', id);
          App.router.go('mine');
        });
      };
    });
    var aiRecord = view.querySelector('#ai-record-btn');
    if (aiRecord) aiRecord.onclick = function () { App.pages.record.openAI(); };
    var budget = view.querySelector('#budget-btn');
    if (budget) budget.onclick = function () { App.pages.budgets && App.pages.budgets.openPanel(); };
    var autobook = view.querySelector('#autobook-btn');
    if (autobook) autobook.onclick = function () { App.pages.autobook && App.pages.autobook.openPanel(); };
    var backup = view.querySelector('#backup-btn');
    if (backup) backup.onclick = function () { App.pages.backup && App.pages.backup.openPanel(); };
    var ledger = view.querySelector('#ledger-btn');
    if (ledger) ledger.onclick = function () { App.pages.ledgers.openPanel(); };
    var bill = view.querySelector('#bill-btn');
    if (bill) bill.onclick = function () { App.pages.billimport && App.pages.billimport.openPanel(); };
  };

  // 账本管理：独立模块。勾选多本 = 合并查看（金额相加、标注来源）
  App.pages.ledgers = {
    openPanel: function () {
      var state = App.store.getState();
      var settings = state.settings || {};
      var visible = App.store.getVisibleLedgerIds();
      var merged = settings.viewMode === 'merged';
      var rows = state.ledgers.map(function (l) {
        var checked = visible.indexOf(l.id) >= 0;
        var txCount = state.transactions.filter(function (t) { return t.ledgerId === l.id; }).length;
        var accCount = state.accounts.filter(function (a) { return a.ledgerId === l.id && !a.archived; }).length;
        return '<label class="ledger-row">' +
          '<input type="checkbox" data-ledger-check="' + l.id + '"' + (checked ? ' checked' : '') + '>' +
          '<div class="ledger-info"><div>' + App.util.escapeHtml(l.name) +
            (l.source === 'imported' ? ' <span class="ledger-tag">导入</span>' : '') +
            (l.id === settings.activeLedgerId ? ' <span class="ledger-tag self">当前</span>' : '') +
          '</div><div class="tx-sub">' + accCount + ' 个账户 · ' + txCount + ' 笔流水</div></div></label>';
      }).join('');

      var html =
        '<div class="tx-sub" style="margin-bottom:10px">勾选多个账本即合并查看：账户余额与收支会相加，每条记录会标注来自哪个账本。右上角按钮可随时切换「只看自己 / 合并」。</div>' +
        '<div class="card">' + (rows || '<div class="empty">还没有账本</div>') + '</div>' +
        '<div class="row" style="margin-bottom:8px"><span class="muted">当前视图</span><span id="lg-mode">' +
          (merged ? '合并 ' + visible.length + ' 本' : '只看自己') + '</span></div>' +
        '<button class="btn-ghost" id="lg-import" style="width:100%">导入他人账本（.json 备份文件）</button>';

      App.ui.sheet('账本管理', html, function (body, mask) {
        body.querySelectorAll('[data-ledger-check]').forEach(function (cb) {
          cb.onchange = async function () {
            var ids = Array.prototype.map.call(body.querySelectorAll('[data-ledger-check]:checked'), function (c) {
              return c.getAttribute('data-ledger-check');
            });
            if (!ids.length) { cb.checked = true; return App.ui.toast('至少保留一个账本', 'error'); }
            var patch = { selectedLedgerIds: ids, viewMode: ids.length > 1 ? 'merged' : 'split' };
            if (ids.length === 1) patch.activeLedgerId = ids[0];
            await App.store.saveSettings(patch);
            mask.remove();
            App.router.go('mine');
            App.pages.ledgers.openPanel();
          };
        });
        body.querySelector('#lg-import').onclick = function () {
          var inp = document.createElement('input');
          inp.type = 'file'; inp.accept = '.json,application/json';
          inp.onchange = function () {
            var f = inp.files[0]; if (!f) return;
            App.backup.readFile(f).then(function (p) { return App.backup.importLedger(p); }).then(function (l) {
              App.ui.toast('已导入账本：' + l.name);
              mask.remove();
              App.router.go('mine');
              App.pages.ledgers.openPanel();
            }).catch(function (e) { App.ui.toast('导入失败：' + e.message, 'error'); });
          };
          inp.click();
        };
      });
    }
  };
})(window.App = window.App || {});
