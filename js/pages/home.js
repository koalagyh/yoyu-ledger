(function (App) {
  'use strict';
  App.pages = App.pages || {};

  var curYear, curMonth, selectedDate;

  function categoryName(id) {
    var c = App.store.categoryById(id);
    return c ? c.name : '未分类';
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
    var daily = App.balance.dailyMap(curYear + '-' + App.util.pad(curMonth + 1));
    var cells = [];
    for (var i = 0; i < startDow; i++) cells.push('<div class="cal-cell empty-cell"></div>');
    for (var d = 1; d <= days; d++) {
      var ds = curYear + '-' + App.util.pad(curMonth + 1) + '-' + App.util.pad(d);
      var s = daily[ds] || {};
      var net = (s.income || 0) - (s.expense || 0);
      var amt = '';
      if (s.income || s.expense) {
        var cls = net >= 0 ? 'income' : 'expense';
        amt = '<span class="' + cls + ' cal-amt">' + (net >= 0 ? '+' : '') + App.util.fmtMoney(net) + '</span>';
      }
      cells.push('<div class="cal-cell' + (ds === selectedDate ? ' selected' : '') + '" data-date="' + ds + '">' +
        '<span class="cal-day">' + d + '</span>' + amt + '</div>');
    }
    return cells.join('');
  }

  function renderDayDetail() {
    var s = App.balance.daySummary(selectedDate);
    if (!s.transactions.length) return '<div class="empty">这一天没有流水</div>';
    return s.transactions.slice().sort(function (a, b) {
      return (b.time || '').localeCompare(a.time || '');
    }).map(function (t) {
      var sign = t.type === 'income' ? '+' : (t.type === 'expense' ? '-' : '');
      var cls = t.type === 'income' ? 'income' : (t.type === 'expense' ? 'expense' : '');
      var account = App.store.accountById(t.accountId);
      var label = categoryName(t.categoryId);
      if (t.type === 'transfer') label = '转账';
      if (t.type === 'loan') label = (t.loanDirection === 'lend' ? '借出' : '借入') + (t.counterparty ? ' · ' + t.counterparty : '');
      var note = t.note ? ' · ' + App.util.escapeHtml(t.note) : '';
      var photo = t.photo ? ' <button class="photo-badge" data-photo="' + t.id + '">凭证</button>' : '';
      return '<div class="tx-row" data-id="' + t.id + '">' +
        '<div class="tx-main"><div class="tx-cat">' + App.util.escapeHtml(label) + note + '</div>' +
        '<div class="tx-sub">' + App.util.escapeHtml((account || {}).name || '') + ledgerTag(t.ledgerId) + photo + '</div></div>' +
        '<div class="tx-amt ' + cls + '">' + sign + App.util.fmtMoney(t.amount) + '</div></div>';
    }).join('');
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
    var m = App.balance.monthSummary(monthStr);

    view.innerHTML =
      '<div class="card month-head">' +
        '<div class="row"><button class="nav-arrow" data-act="prev">‹</button>' +
        '<strong id="month-label">' + curYear + ' 年 ' + (curMonth + 1) + ' 月</strong>' +
        '<button class="nav-arrow" data-act="next">›</button></div>' +
        '<div class="sum-row">' +
          '<div><span class="muted">月收入</span><div class="income big" id="month-income">' + App.util.fmtMoney(m.income) + '</div></div>' +
          '<div><span class="muted">月支出</span><div class="expense big" id="month-expense">' + App.util.fmtMoney(m.expense) + '</div></div>' +
        '</div>' +
      '</div>' +
      '<div class="card cal-card"><div class="cal-week"><span>一</span><span>二</span><span>三</span><span>四</span><span>五</span><span>六</span><span>日</span></div>' +
        '<div class="cal-grid" id="cal-grid">' + renderCalendar() + '</div></div>' +
      '<div class="card"><h3 id="day-label">' + selectedDate + ' 流水</h3>' +
        '<div id="day-detail">' + renderDayDetail() + '</div></div>';

    view.querySelector('[data-act="prev"]').onclick = function () {
      curMonth--; if (curMonth < 0) { curMonth = 11; curYear--; }
      App.router.go('home');
    };
    view.querySelector('[data-act="next"]').onclick = function () {
      curMonth++; if (curMonth > 11) { curMonth = 0; curYear++; }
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
      if (row) App.pages.record.openEdit(row.getAttribute('data-id'));
    });
  };
})(window.App = window.App || {});
