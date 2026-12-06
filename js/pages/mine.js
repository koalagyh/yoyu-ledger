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

    view.innerHTML =
      '<div class="card"><h3>周期入账计划</h3><div id="rule-list">' + list + '</div></div>' +
      '<div class="card"><h3>数据存储</h3><div class="row"><span>存储方式</span><span class="muted" id="storage-kind">' +
        App.util.escapeHtml(App.storageText ? App.storageText() : '未知') + '</span></div>' +
        (App.db.kind() === 'memory' ? '<div class="tx-sub" style="margin-top:6px">当前数据不会保存，请改用 Chrome / Edge 直接打开 index.html。</div>' : '') +
      '</div>' +
      '<div class="card"><button class="btn-ghost" id="backup-btn" style="width:100%">备份与恢复</button>' +
      '<button class="btn-ghost" id="bill-btn" style="width:100%;margin-top:8px">账单导入</button></div>';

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
    var backup = view.querySelector('#backup-btn');
    if (backup) backup.onclick = function () { App.pages.backup && App.pages.backup.openPanel(); };
    var bill = view.querySelector('#bill-btn');
    if (bill) bill.onclick = function () { App.pages.billimport && App.pages.billimport.openPanel(); };
  };
})(window.App = window.App || {});
