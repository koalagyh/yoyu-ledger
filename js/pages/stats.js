(function (App) {
  'use strict';
  App.pages = App.pages || {};

  var range = null;

  function defaultRange() {
    var d = App.util.dateStr();
    return { mode: 'month', start: d.slice(0, 7) + '-01', end: d };
  }

  function effectiveRange() {
    if (!range) range = defaultRange();
    var r = range;
    if (r.mode === 'month') {
      var y = r.start.slice(0, 4), m = r.start.slice(5, 7);
      return { start: r.start, end: y + '-' + m + '-' + App.util.pad(App.util.daysInMonth(Number(y), Number(m))) };
    }
    if (r.mode === 'year') {
      var yy = r.start.slice(0, 4);
      return { start: yy + '-01-01', end: yy + '-12-31' };
    }
    return { start: r.start, end: r.end };
  }

  function inRange(t, r) { return t.date >= r.start && t.date <= r.end; }

  function compute() {
    var r = effectiveRange();
    var txs = App.balance.visibleTransactions().filter(function (t) { return inRange(t, r); });
    var income = 0, expense = 0, byCat = {}, byDay = {};
    txs.forEach(function (t) {
      if (t.type === 'income') income += Number(t.amount || 0);
      else if (t.type === 'expense') {
        expense += Number(t.amount || 0);
        var c = App.store.categoryById(t.categoryId);
        var name = c ? c.name : '未分类';
        byCat[name] = (byCat[name] || 0) + Number(t.amount || 0);
      }
      if (!byDay[t.date]) byDay[t.date] = { income: 0, expense: 0 };
      if (t.type === 'income') byDay[t.date].income += Number(t.amount || 0);
      if (t.type === 'expense') byDay[t.date].expense += Number(t.amount || 0);
    });
    var cats = Object.keys(byCat).map(function (k) { return { name: k, value: byCat[k] }; })
      .sort(function (a, b) { return b.value - a.value; });
    var days = Object.keys(byDay).sort().map(function (k) { return { date: k, income: byDay[k].income, expense: byDay[k].expense }; });
    return { income, expense, net: income - expense, cats, days, count: txs.length };
  }

  App.pages.stats = function (view) {
    if (!range) range = defaultRange();
    var r = effectiveRange();
    var d = compute();
    var totals = App.balance.totals();

    view.innerHTML =
      '<div class="card"><div class="seg" id="range-mode">' +
        [['month', '按月'], ['year', '按年'], ['custom', '自定义']].map(function (x) {
          return '<button data-mode="' + x[0] + '" class="' + (range.mode === x[0] ? 'active' : '') + '">' + x[1] + '</button>';
        }).join('') + '</div>' +
        '<div class="row" style="font-size:13px"><span>' + r.start + ' ~ ' + r.end + '</span></div>' +
        '<div id="custom-range" style="display:' + (range.mode === 'custom' ? 'block' : 'none') + '">' +
          '<label class="field"><span>开始</span><input type="date" id="r-start" value="' + range.start + '"></label>' +
          '<label class="field"><span>结束</span><input type="date" id="r-end" value="' + range.end + '"></label></div>' +
      '</div>' +
      '<div class="card"><div class="sum-row">' +
        '<div><span class="muted">收入</span><div class="income big" id="st-income">' + App.util.fmtMoney(d.income) + '</div></div>' +
        '<div><span class="muted">支出</span><div class="expense big" id="st-expense">' + App.util.fmtMoney(d.expense) + '</div></div>' +
        '<div><span class="muted">结余</span><div class="big" id="st-net">' + App.util.fmtMoney(d.net) + '</div></div>' +
      '</div></div>' +
      '<div class="card"><h3>支出分布</h3><canvas id="pie" style="width:100%;height:200px"></canvas>' +
        '<div id="pie-legend" class="legend"></div></div>' +
      '<div class="card"><h3>每日趋势</h3><canvas id="bars" style="width:100%;height:160px"></canvas>' +
        '<div class="muted" style="font-size:11px">绿=收入 红=支出</div></div>' +
      '<div class="card"><h3>分类排行</h3><div id="ranking">' +
        (d.cats.length ? d.cats.map(function (c, i) {
          var pct = d.expense ? (c.value / d.expense * 100).toFixed(1) : '0.0';
          return '<div class="rank-row"><span>' + (i + 1) + '. ' + App.util.escapeHtml(c.name) + '</span>' +
            '<span class="expense">' + App.util.fmtMoney(c.value) + ' · ' + pct + '%</span></div>';
        }).join('') : '<div class="empty">暂无支出数据</div>') + '</div></div>' +
      '<div class="card"><h3>资产负债</h3><div class="row"><span>总资产</span><span>' + App.util.fmtMoney(totals.asset) + '</span></div>' +
        '<div class="row"><span>总负债</span><span>' + App.util.fmtMoney(totals.liability) + '</span></div>' +
        '<div class="row"><span>净资产</span><span class="' + (totals.net >= 0 ? 'income' : 'expense') + '">' + App.util.fmtMoney(totals.net) + '</span></div>' +
        '<div class="row"><span>借款（借 ' + App.util.fmtMoney(totals.lendTotal) + ' / 贷 ' + App.util.fmtMoney(totals.borrowTotal) + '）</span>' +
          '<span>' + (totals.loanNet >= 0 ? '+' : '') + App.util.fmtMoney(totals.loanNet) + '</span></div></div>';

    App.charts.drawPie(view.querySelector('#pie'), d.cats.slice(0, 8));
    App.charts.drawBars(view.querySelector('#bars'), d.days);
    var legend = view.querySelector('#pie-legend');
    legend.innerHTML = d.cats.slice(0, 8).map(function (c, i) {
      return '<span class="legend-item"><i style="background:' + App.charts.COLORS[i % App.charts.COLORS.length] + '"></i>' +
        App.util.escapeHtml(c.name) + '</span>';
    }).join('');

    view.querySelectorAll('[data-mode]').forEach(function (b) {
      b.onclick = function () {
        range.mode = b.getAttribute('data-mode');
        if (range.mode === 'month') range.start = App.util.dateStr().slice(0, 7) + '-01';
        if (range.mode === 'year') range.start = App.util.dateStr().slice(0, 4) + '-01-01';
        App.router.go('stats');
      };
    });
    var cs = view.querySelector('#r-start'), ce = view.querySelector('#r-end');
    if (cs) cs.onchange = function () { range.start = cs.value; App.router.go('stats'); };
    if (ce) ce.onchange = function () { range.end = ce.value; App.router.go('stats'); };
  };

  App.pages.stats.setRange = function (r) { range = r; };
  App.pages.stats.compute = compute;
})(window.App = window.App || {});
