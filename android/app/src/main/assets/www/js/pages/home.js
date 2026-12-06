(function (App) {
  'use strict';
  App.pages = App.pages || {};

  var curYear, curMonth, selectedDate;

  function categoryName(id) {
    var c = App.store.categoryById(id);
    return c ? c.name : '未分类';
  }

  var TYPE_TEXT = { expense: '支出', income: '收入', transfer: '转账', loan: '借款' };

  // 大类和小类一起显示：只有小类时补上父类，避免看不出归属
  function catLabel(t) {
    var c = App.store.categoryById(t.categoryId);
    if (!c) return '未分类';
    if (c.parentId) {
      var p = App.store.categoryById(c.parentId);
      return p ? p.name + ' · ' + c.name : c.name;
    }
    var sub = t.subCategoryId ? App.store.categoryById(t.subCategoryId) : null;
    return sub ? c.name + ' · ' + sub.name : c.name;
  }

  // 合并查看时标注这笔流水来自哪个账本
  function ledgerTag(ledgerId) {
    if (App.store.getVisibleLedgerIds().length <= 1) return '';
    var l = App.store.getState().ledgers.find(function (x) { return x.id === ledgerId; });
    return l ? '<span class="ledger-tag">' + App.util.escapeHtml(l.name) + '</span>' : '';
  }

  function renderCalendar() {
    var first = new Date(curYear, curMonth, 1);
    var startDow = (first.getDay() + 6) % 7;
    var days = App.util.daysInMonth(curYear, curMonth + 1);
    var monthStr = curYear + '-' + App.util.pad(curMonth + 1);
    var daily = App.balance.dailyMap(monthStr);
    var proj = App.balance.projectedMap(monthStr);
    var cells = [];
    for (var i = 0; i < startDow; i++) cells.push('<div class="cal-cell empty-cell"></div>');
    for (var d = 1; d <= days; d++) {
      var ds = monthStr + '-' + App.util.pad(d);
      var s = daily[ds] || {};
      var p = proj[ds] || null;
      var net = (s.income || 0) - (s.expense || 0);
      var amt = '';
      if (s.income || s.expense) {
        var cls = net >= 0 ? 'income' : 'expense';
        amt = '<span class="' + cls + ' cal-amt">' + (net >= 0 ? '+' : '') + App.util.fmtMoney(net) + '</span>' +
          (p ? '<span class="cal-dot" title="另有周期账待入账"></span>' : '');
      } else if (p) {
        // 还没到期的周期账：用浅色 + 虚下划线区分「预计」
        var pnet = (p.income || 0) - (p.expense || 0);
        amt = '<span class="cal-amt projected ' + (pnet >= 0 ? 'income' : 'expense') + '">' +
          (pnet >= 0 ? '+' : '') + App.util.fmtMoney(pnet) + '</span>';
      }
      cells.push('<div class="cal-cell' + (ds === selectedDate ? ' selected' : '') + '" data-date="' + ds + '">' +
        '<span class="cal-day">' + d + '</span>' + amt + '</div>');
    }
    return cells.join('');
  }

  function defaultDayForMonth() {
    var today = new Date();
    if (today.getFullYear() === curYear && today.getMonth() === curMonth) return App.util.dateStr(today);
    return curYear + '-' + App.util.pad(curMonth + 1) + '-01';
  }

  function renderDayDetail() {
    var s = App.balance.daySummary(selectedDate);
    var monthMap = App.balance.projectedMap(selectedDate.slice(0, 7));
    var projected = (monthMap[selectedDate] || {}).items || [];

    var rows = s.transactions.slice().sort(function (a, b) {
      return (b.time || '').localeCompare(a.time || '');
    }).map(function (t) {
      var repay = t.type === 'loanRepay';
      var lend = t.loanDirection === 'lend';
      var sign = repay ? (lend ? '+' : '-') : (t.type === 'income' ? '+' : (t.type === 'expense' ? '-' : ''));
      var cls = repay ? (lend ? 'income' : 'expense') : (t.type === 'income' ? 'income' : (t.type === 'expense' ? 'expense' : ''));
      var account = App.store.accountById(t.accountId);
      var label = catLabel(t);
      if (t.type === 'transfer') label = '转账';
      if (t.type === 'loan') label = (lend ? '借出' : '借入') + (t.counterparty ? ' · ' + t.counterparty : '');
      // 每次部分结算/结清都单独出现在当天流水里，避免只看到借出、看不到还钱
      if (repay) label = '还款' + (t.counterparty ? ' · ' + t.counterparty : '');
      var typeText = repay ? '还款' : (TYPE_TEXT[t.type] || '');
      var note = t.note ? ' · ' + App.util.escapeHtml(t.note) : '';
      var photo = t.photo ? ' <button class="photo-badge" data-photo="' + t.id + '">凭证</button>' : '';
      var autoTag = (t.autoImported || t.source === 'auto') ? ' <span class="auto-tag">自动</span>' : '';
      return '<div class="tx-row' + (repay ? ' repay-row' : '') + '" data-id="' + t.id + '"' +
        (repay ? ' data-repay="' + t.sourceTxId + '"' : '') + '>' +
        '<div class="tx-main"><div class="tx-cat">' + App.util.escapeHtml(label) + autoTag + note + '</div>' +
        '<div class="tx-sub">' + App.util.escapeHtml((account || {}).name || '') +
          (typeText ? '<span class="tx-type">' + typeText + '</span>' : '') +
          ledgerTag(t.ledgerId) + photo + '</div></div>' +
        '<div class="tx-amt ' + cls + '">' + sign + App.util.fmtMoney(t.amount) + '</div></div>';
    }).join('');

    // 周期账未来期次：只展示，不入账
    var projRows = projected.map(function (t) {
      var sign = t.type === 'income' ? '+' : (t.type === 'expense' ? '-' : '');
      var cls = t.type === 'income' ? 'income' : (t.type === 'expense' ? 'expense' : '');
      var label = catLabel(t);
      if (t.type === 'transfer') label = '转账';
      if (t.type === 'loan') label = t.loanDirection === 'lend' ? '借出' : '借入';
      var typeText = TYPE_TEXT[t.type] || '';
      var rule = App.store.getState().recurringRules.find(function (r) { return r.id === t.recurringRuleId; });
      var ruleName = rule ? App.recurring.ruleLabel(rule) : '周期';
      return '<div class="tx-row projected" data-proj="1">' +
        '<div class="tx-main"><div class="tx-cat">' + App.util.escapeHtml(label) + '<span class="proj-tag">预计</span>' +
          (t.note ? ' · ' + App.util.escapeHtml(t.note) : '') + '</div>' +
        '<div class="tx-sub">' + App.util.escapeHtml(ruleName) + ' · 到期自动入账' +
          (typeText ? '<span class="tx-type">' + typeText + '</span>' : '') +
          ledgerTag(t.ledgerId) + '</div></div>' +
        '<div class="tx-amt ' + cls + '">' + sign + App.util.fmtMoney(t.amount) + '</div></div>';
    }).join('');

    if (!rows && !projRows) return '<div class="empty">这一天没有流水</div>';
    return rows + projRows;
  }

  App.pages.home = function (view, params) {
    var today = new Date();
    if (params.date) {
      var d = App.util.parseDate(params.date);
      curYear = d.getFullYear(); curMonth = d.getMonth();
      selectedDate = params.date;
    } else if (curYear == null) {
      curYear = today.getFullYear(); curMonth = today.getMonth();
      selectedDate = App.util.dateStr(today);
    }
    var monthStr = curYear + '-' + App.util.pad(curMonth + 1);
    var m = App.balance.monthSummary(monthStr, { includeProjected: true });
    var budget = App.budgets ? App.budgets.summary(monthStr) : null;

    view.innerHTML =
      '<div class="card month-head">' +
        '<div class="row"><button class="nav-arrow" data-act="prev">‹</button>' +
        '<strong id="month-label">' + curYear + ' 年 ' + (curMonth + 1) + ' 月</strong>' +
        '<button class="nav-arrow" data-act="next">›</button></div>' +
        '<div class="sum-row">' +
          '<div><span class="muted">月收入 <span class="proj-hint">含预计</span></span><div class="income big" id="month-income">' + App.util.fmtMoney(m.income) + '</div></div>' +
          '<div><span class="muted">月支出 <span class="proj-hint">含预计</span></span><div class="expense big" id="month-expense">' + App.util.fmtMoney(m.expense) + '</div></div>' +
        '</div>' +
      '</div>' +
      (budget && budget.hasBudget
        ? '<div class="card budget-card" id="home-budget"><div class="row"><h3 style="margin:0">本月预算</h3>' +
          '<span class="' + (budget.over ? 'expense' : 'muted') + '">' +
          (budget.budget ? (budget.over ? '超支 ' : '剩余 ') + App.util.fmtMoney(Math.abs(budget.remaining)) : '仅分类预算') +
          '</span></div>' +
          (budget.budget ? '<div class="budget-bar big"><i style="width:' + Math.min(100, budget.percent) + '%"></i></div>' : '') +
          '<div class="tx-sub">已花 ' + App.util.fmtMoney(budget.spent) +
          (budget.budget ? ' · 预算 ' + App.util.fmtMoney(budget.budget) + ' · ' + budget.percent + '%' : '') + '</div>' +
          (budget.categories.length ? '<div class="budget-mini">' + budget.categories.slice(0, 3).map(function (c) {
            return '<span class="' + (c.over ? 'expense' : 'muted') + '">' + App.util.escapeHtml(c.name) + ' ' + c.percent + '%</span>';
          }).join('') + '</div>' : '') +
        '</div>'
        : '') +
      '<div class="card cal-card"><div class="cal-week"><span>一</span><span>二</span><span>三</span><span>四</span><span>五</span><span>六</span><span>日</span></div>' +
        '<div class="cal-grid" id="cal-grid">' + renderCalendar() + '</div></div>' +
      '<div class="card"><h3 id="day-label">' + selectedDate + ' 流水</h3>' +
        '<div id="day-detail">' + renderDayDetail() + '</div></div>';

    view.querySelector('[data-act="prev"]').onclick = function () {
      curMonth--; if (curMonth < 0) { curMonth = 11; curYear--; }
      selectedDate = defaultDayForMonth();
      App.router.go('home');
    };
    view.querySelector('[data-act="next"]').onclick = function () {
      curMonth++; if (curMonth > 11) { curMonth = 0; curYear++; }
      selectedDate = defaultDayForMonth();
      App.router.go('home');
    };
    view.querySelector('#cal-grid').addEventListener('click', function (e) {
      var cell = e.target.closest('[data-date]');
      if (!cell) return;
      selectedDate = cell.getAttribute('data-date');
      document.getElementById('day-label').textContent = selectedDate + ' 流水';
      document.getElementById('day-detail').innerHTML = renderDayDetail();
      Array.prototype.forEach.call(view.querySelectorAll('.cal-cell'), function (c) { c.classList.remove('selected'); });
      cell.classList.add('selected');
    });
    view.querySelector('#day-detail').addEventListener('click', function (e) {
      var badge = e.target.closest('[data-photo]');
      if (badge) {
        e.stopPropagation();
        var tx = App.store.getState().transactions.find(function (t) { return t.id === badge.getAttribute('data-photo'); });
        if (tx && tx.photo) {
          var blob = tx.photo instanceof Blob ? tx.photo : new Blob([tx.photo], { type: 'image/jpeg' });
          var imgUrl = URL.createObjectURL(blob);
          App.ui.sheet('凭证图片', '<img src="' + imgUrl + '" style="width:100%;border-radius:8px">', function () {});
        }
        return;
      }
      var row = e.target.closest('.tx-row');
      if (!row) return;
      if (row.classList.contains('projected')) return App.ui.toast('这是周期账的预计流水，到期后会自动入账');
      if (row.hasAttribute('data-repay')) return App.ui.toast('这是借款结算流水，点借款账户可以查看这笔借款');
      App.pages.record.openEdit(row.getAttribute('data-id'));
    });
  };
})(window.App = window.App || {});
