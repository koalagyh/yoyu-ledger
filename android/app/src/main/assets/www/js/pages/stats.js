(function (App) {
  'use strict';
  App.pages = App.pages || {};

  /* 统计模块：一个 tab 里放四屏
   *   main  月/年/自定义区间总览（四指标 + 趋势 + 分布 + 排行）
   *   trend 收支汇总（多月曲线 + 每月卡片）
   *   cats  分类汇总（支出/收入两列，大类带小类）
   *   cat   某个分类的明细（分类流水 / 标签汇总）
   */
  var RANGE = null;
  var sub = 'main';
  var opts = {
    catId: null,
    catKind: 'expense',
    catTab: 'flow',
    catFrom: 'main',
    gran: 'day',
    listMode: 'cat',
    trendSeries: 'expense',
    trendType: 'bar',
    distMode: 'expense'
  };

  var WEEKDAY = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

  function pad(n) { return App.util.pad(n); }
  function fmt(c) { return App.util.fmtMoney(c); }
  function esc(s) { return App.util.escapeHtml(s); }

  var ICON_TREND = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 19V9M10 19V5M16 19v-7M22 19H2"/></svg>';
  var ICON_LIST = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/></svg>';

  /* ---------------- 区间 ---------------- */

  function defaultRange() {
    var d = App.util.dateStr();
    return { mode: 'month', start: d.slice(0, 7) + '-01', end: d };
  }

  function effectiveRange() {
    if (!RANGE) RANGE = defaultRange();
    var r = RANGE;
    if (r.mode === 'month') {
      var y = r.start.slice(0, 4), m = r.start.slice(5, 7);
      return { start: y + '-' + m + '-01', end: y + '-' + m + '-' + pad(App.util.daysInMonth(Number(y), Number(m))) };
    }
    if (r.mode === 'year') {
      var yy = r.start.slice(0, 4);
      return { start: yy + '-01-01', end: yy + '-12-31' };
    }
    return { start: r.start, end: r.end };
  }

  function setMonth(key) {
    var y = Number(key.slice(0, 4)), m = Number(key.slice(5, 7));
    RANGE = { mode: 'month', start: key + '-01', end: key + '-' + pad(App.util.daysInMonth(y, m)) };
  }

  function periodLabel(r) {
    if (RANGE.mode === 'month') {
      return Number(r.start.slice(0, 4)) + '年' + Number(r.start.slice(5, 7)) + '月';
    }
    if (RANGE.mode === 'year') return r.start.slice(0, 4) + '年';
    return r.start + ' ~ ' + r.end;
  }

  function daysBetween(start, end) {
    var a = App.util.parseDate(start), b = App.util.parseDate(end);
    return Math.round((b - a) / 86400000) + 1;
  }

  // 日均支出的分母：本期已过去的天数；整段都在过去的，用整段天数
  function divisor(r) {
    var today = App.util.dateStr();
    if (today < r.start) return Math.max(1, daysBetween(r.start, r.end));
    var end = today < r.end ? today : r.end;
    return Math.max(1, daysBetween(r.start, end));
  }

  function shift(delta) {
    var r = effectiveRange();
    if (RANGE.mode === 'year') {
      var y = Number(r.start.slice(0, 4)) + delta;
      RANGE = { mode: 'year', start: y + '-01-01', end: y + '-12-31' };
    } else if (RANGE.mode === 'custom') {
      var span = daysBetween(r.start, r.end);
      RANGE = { mode: 'custom', start: App.util.addDays(r.start, delta * span), end: App.util.addDays(r.end, delta * span) };
    } else {
      var d = App.util.parseDate(r.start.slice(0, 7) + '-01');
      d.setMonth(d.getMonth() + delta);
      setMonth(d.getFullYear() + '-' + pad(d.getMonth() + 1));
    }
    App.router.go('stats', { sub: 'main' });
  }

  /* ---------------- 聚合 ---------------- */

  function inRange(t, r) { return t.date >= r.start && t.date <= r.end; }

  // 一笔流水归属哪个大类、哪个小类（小类就是「标签」）
  function resolveCat(t) {
    var c = App.store.categoryById(t.categoryId);
    if (!c) return { id: 'none', name: '未分类', sub: '未标记' };
    if (c.parentId) {
      var p = App.store.categoryById(c.parentId);
      return { id: p ? p.id : c.id, name: p ? p.name : c.name, sub: c.name };
    }
    var s = t.subCategoryId ? App.store.categoryById(t.subCategoryId) : null;
    return { id: c.id, name: c.name, sub: s ? s.name : '未标记' };
  }

  function collect(r) {
    var out = {
      income: 0, expense: 0, count: 0,
      expCat: {}, incCat: {}, expTag: {}, incTag: {}, dayMap: {}, catTxs: {}
    };

    App.balance.visibleTransactions().forEach(function (t) {
      if (!inRange(t, r)) return;
      var isExp = t.type === 'expense', isInc = t.type === 'income';
      if (!isExp && !isInc) return;
      var amt = Number(t.amount || 0);
      var day = out.dayMap[t.date] || (out.dayMap[t.date] = { income: 0, expense: 0 });
      if (isInc) { out.income += amt; day.income += amt; } else { out.expense += amt; day.expense += amt; }
      out.count++;

      var info = resolveCat(t);
      var cats = isExp ? out.expCat : out.incCat;
      var tags = isExp ? out.expTag : out.incTag;

      var c = cats[info.id];
      if (!c) c = cats[info.id] = { id: info.id, name: info.name, value: 0, count: 0, subs: {} };
      c.value += amt;
      c.count++;
      var sb = c.subs[info.sub];
      if (!sb) sb = c.subs[info.sub] = { name: info.sub, value: 0, count: 0 };
      sb.value += amt;
      sb.count++;

      var tg = tags[info.sub];
      if (!tg) tg = tags[info.sub] = { name: info.sub, value: 0, count: 0, catId: info.id, catName: info.name };
      tg.value += amt;
      tg.count++;

      if (isExp) (out.catTxs[info.id] = out.catTxs[info.id] || []).push(t);
    });

    function toList(map) {
      return Object.keys(map).map(function (k) {
        var c = map[k];
        c.subs = Object.keys(c.subs).map(function (s) { return c.subs[s]; })
          .sort(function (a, b) { return b.value - a.value; });
        return c;
      }).sort(function (a, b) { return b.value - a.value; });
    }
    function tagsOf(map) {
      return Object.keys(map).map(function (k) { return map[k]; })
        .sort(function (a, b) { return b.value - a.value; });
    }

    var days = Object.keys(out.dayMap).sort().map(function (k) {
      return { date: k, income: out.dayMap[k].income, expense: out.dayMap[k].expense };
    });

    // 图表要连续的时间轴，没流水的日子补 0
    var series = [];
    var d = App.util.parseDate(r.start), end = App.util.parseDate(r.end);
    var guard = 0;
    while (d <= end && guard++ < 400) {
      var ds = App.util.dateStr(d);
      var m = out.dayMap[ds] || { income: 0, expense: 0 };
      series.push({ date: ds, income: m.income, expense: m.expense, net: m.income - m.expense });
      d.setDate(d.getDate() + 1);
    }

    var maxExpense = { date: '', value: 0 }, maxIncome = { date: '', value: 0 };
    series.forEach(function (x) {
      if (x.expense > maxExpense.value) maxExpense = { date: x.date, value: x.expense };
      if (x.income > maxIncome.value) maxIncome = { date: x.date, value: x.income };
    });

    return {
      start: r.start, end: r.end,
      income: out.income, expense: out.expense, net: out.income - out.expense, count: out.count,
      cats: toList(out.expCat), incomeCats: toList(out.incCat),
      tags: tagsOf(out.expTag), incomeTags: tagsOf(out.incTag),
      days: days, daySeries: series,
      maxExpense: maxExpense, maxIncome: maxIncome,
      dailyAvg: Math.round(out.expense / divisor(r)),
      catTxs: out.catTxs
    };
  }

  function compute() {
    if (!RANGE) RANGE = defaultRange();
    return collect(effectiveRange());
  }

  /* ---------------- 通用片段 ---------------- */

  function money(cents) {
    var n = Number(cents || 0);
    return (n < 0 ? '-¥' : '¥') + fmt(Math.abs(n));
  }

  function metric(label, cents, cls, id) {
    return '<div class="st-metric"><span>' + label + '</span><b class="' + cls + '"' +
      (id ? ' id="' + id + '"' : '') + '>' + money(cents) + '</b></div>';
  }

  function seg(group, items, active) {
    return '<div class="st-seg" data-seg="' + group + '">' + items.map(function (it) {
      return '<button data-val="' + it[0] + '"' + (it[0] === active ? ' class="active"' : '') + '>' + it[1] + '</button>';
    }).join('') + '</div>';
  }

  function navBar(title, right) {
    return '<div class="st-nav">' +
      '<button class="st-back" id="st-back" aria-label="返回">‹</button>' +
      '<div class="st-nav-title">' + esc(title) + '</div>' +
      '<div class="st-nav-right">' + (right || '') + '</div></div>';
  }

  function colorAt(i) { return App.charts.COLORS[i % App.charts.COLORS.length]; }

  function iconOf(name, i) {
    var color = colorAt(i);
    return '<span class="st-icon" style="color:' + color + ';background:' + App.charts.alpha(color, 0.12) + '">' +
      esc(String(name || '?').slice(0, 1)) + '</span>';
  }

  function donutData(list, limit) {
    var top = list.slice(0, limit || 8);
    var rest = list.slice(limit || 8);
    var out = top.map(function (c, i) { return { name: c.name, value: c.value, count: c.count, color: colorAt(i) }; });
    if (rest.length) {
      out.push({
        name: '其他',
        value: rest.reduce(function (s, c) { return s + c.value; }, 0),
        count: rest.reduce(function (s, c) { return s + c.count; }, 0),
        color: App.charts.THEME.muted
      });
    }
    return out;
  }

  function legendHtml(list, total) {
    return list.map(function (c) {
      var p = total ? (c.value / total * 100) : 0;
      return '<span><i style="background:' + c.color + '"></i>' + esc(c.name) + ' ' + p.toFixed(1) + '%</span>';
    }).join('');
  }

  /* ---------------- 主屏 ---------------- */

  function renderMain(view, d) {
    var r = effectiveRange();
    var income = opts.distMode === 'income';
    // 分布图固定按大类看占比；下面的排行可以在「分类 / 标签」之间切
    var distList = income ? d.incomeCats : d.cats;
    var list = opts.listMode === 'tag' ? (income ? d.incomeTags : d.tags) : distList;
    var total = income ? d.income : d.expense;

    view.innerHTML =
      '<div class="st-top">' +
        '<button class="st-arrow" id="st-prev" aria-label="上一期">‹</button>' +
        '<button class="st-period" id="st-period">' + esc(periodLabel(r)) + '</button>' +
        '<button class="st-arrow" id="st-next" aria-label="下一期">›</button>' +
      '</div>' +
      '<div class="st-metrics">' +
        metric('支出', d.expense, 'expense', 'st-expense') +
        metric('收入', d.income, 'income', 'st-income') +
        metric('结余', d.net, d.net >= 0 ? 'income' : 'expense', 'st-net') +
        metric('日均支出', d.dailyAvg, 'muted', 'st-daily') +
      '</div>' +
      '<div class="st-entries">' +
        '<button class="st-entry" data-sub="trend">' + ICON_TREND + '<span>收支汇总</span></button>' +
        '<button class="st-entry" data-sub="cats">' + ICON_LIST + '<span>分类汇总</span></button>' +
      '</div>' +
      trendCard(d) +
      distCard(d, distList, total) +
      rankCard(list, total) +
      assetCard();

    drawTrendChart(view, d);
    drawDistChart(view, distList, total, income);

    view.querySelector('#st-prev').onclick = function () { shift(-1); };
    view.querySelector('#st-next').onclick = function () { shift(1); };
    view.querySelector('#st-period').onclick = openPeriod;
    view.querySelectorAll('[data-sub]').forEach(function (b) {
      b.onclick = function () { App.router.go('stats', { sub: b.getAttribute('data-sub') }); };
    });
    bindSeg(view, function (group, val) {
      if (group === 'trendSeries') opts.trendSeries = val;
      else if (group === 'trendType') opts.trendType = val;
      else if (group === 'distMode') opts.distMode = val;
      else if (group === 'listMode') opts.listMode = val;
      App.router.go('stats', { sub: 'main' });
    });
    view.querySelectorAll('.st-rank.tappable').forEach(function (row) {
      row.onclick = function () {
        App.router.go('stats', {
          sub: 'cat', catId: row.getAttribute('data-cat'),
          kind: opts.distMode, from: 'main', tab: 'flow'
        });
      };
    });
  }

  function bindSeg(view, handler) {
    view.querySelectorAll('.st-seg[data-seg]').forEach(function (box) {
      box.addEventListener('click', function (e) {
        var b = e.target.closest('[data-val]');
        if (!b) return;
        handler(box.getAttribute('data-seg'), b.getAttribute('data-val'));
      });
    });
  }

  function trendCard(d) {
    return '<div class="card st-card">' +
      '<div class="st-card-head"><h3>收支趋势</h3>' +
        seg('trendSeries', [['expense', '支出'], ['income', '收入'], ['net', '结余'], ['both', '收支']], opts.trendSeries) +
      '</div>' +
      '<canvas id="bars" class="st-chart"></canvas>' +
      '<div class="st-card-foot">' +
        seg('trendType', [['bar', '柱状'], ['line', '折线']], opts.trendType) +
        '<div class="st-legend" id="trend-legend"></div>' +
      '</div>' +
      '<div class="st-peaks">' +
        '<div><span>单日最高支出</span><b class="expense">' + money(d.maxExpense.value) + '</b><em>' +
          (d.maxExpense.date ? d.maxExpense.date.slice(5).replace('-', '/') : '—') + '</em></div>' +
        '<div><span>单日最高收入</span><b class="income">' + money(d.maxIncome.value) + '</b><em>' +
          (d.maxIncome.date ? d.maxIncome.date.slice(5).replace('-', '/') : '—') + '</em></div>' +
      '</div>' +
    '</div>';
  }

  function drawTrendChart(view, d) {
    var canvas = view.querySelector('#bars');
    if (!canvas) return;
    var labels = d.daySeries.map(function (x) { return String(Number(x.date.slice(8, 10))); });
    var T = App.charts.THEME;
    var series = [], legend = '';

    if (opts.trendSeries === 'both') {
      series = [
        { values: d.daySeries.map(function (x) { return x.income; }), color: T.income },
        { values: d.daySeries.map(function (x) { return x.expense; }), color: T.expense }
      ];
      legend = '<span><i style="background:' + T.income + '"></i>收入</span>' +
        '<span><i style="background:' + T.expense + '"></i>支出</span>';
    } else {
      var key = opts.trendSeries;
      var color = key === 'expense' ? T.expense : (key === 'income' ? T.income : T.accent);
      series = [{ values: d.daySeries.map(function (x) { return x[key]; }), color: color }];
      legend = '<span><i style="background:' + color + '"></i>' +
        (key === 'expense' ? '支出' : key === 'income' ? '收入' : '结余') + '合计 ' +
        fmt(key === 'expense' ? d.expense : key === 'income' ? d.income : d.net) + '</span>';
    }

    var type = opts.trendType;
    if (opts.trendSeries === 'net') type = 'line'; // 结余有负值，柱状不好看
    App.charts.drawTrend(canvas, { labels: labels, series: series, type: type });
    var box = view.querySelector('#trend-legend');
    if (box) box.innerHTML = legend;
  }

  function distCard(d, list, total) {
    var data = donutData(list, 8);
    return '<div class="card st-card">' +
      '<div class="st-card-head"><h3>' + (opts.distMode === 'income' ? '收入分布' : '支出分布') + '</h3>' +
        seg('distMode', [['expense', '支出'], ['income', '收入']], opts.distMode) +
      '</div>' +
      '<canvas id="pie" class="st-pie"></canvas>' +
      '<div class="st-legend" id="pie-legend">' + legendHtml(data, total) + '</div>' +
    '</div>';
  }

  function drawDistChart(view, list, total, isIncome) {
    var canvas = view.querySelector('#pie');
    if (!canvas) return;
    var data = donutData(list, 8);
    App.charts.drawDonut(canvas, data, {
      center: {
        label: isIncome ? '收入' : '支出',
        value: App.util.fmtMoney(total)
      }
    });
    var box = view.querySelector('#pie-legend');
    if (box) box.innerHTML = legendHtml(data, total);
  }

  function rankCard(list, total) {
    var tagMode = opts.listMode === 'tag';
    var onlyUnlabeled = tagMode && list.length === 1 && list[0].name === '未标记';
    var rows = onlyUnlabeled
      ? '<div class="empty">这些记录还没有细分小类，<br>记账时选上小类，这里就能按标签汇总</div>'
      : (list.length ? list.map(function (c, i) {
        var p = total ? (c.value / total * 100) : 0;
        var color = colorAt(i);
        var hint = tagMode ? (c.catName ? '来自 ' + c.catName : '') : '';
        return '<div class="st-rank' + (tagMode ? '' : ' tappable') + '"' +
          (tagMode ? '' : ' data-cat="' + c.id + '"') + '>' +
          iconOf(c.name, i) +
          '<div class="st-rank-main">' +
            '<div class="st-rank-line"><b>' + esc(c.name) + '</b><em>' + fmt(c.value) + '</em></div>' +
            '<div class="st-rank-meta"><span>' + p.toFixed(1) + '%</span><span>· ' + c.count + ' 笔</span>' +
              (hint ? '<span class="st-rank-hint">' + esc(hint) + '</span>' : '') + '</div>' +
            '<div class="st-bar"><i style="width:' + Math.max(1.5, p) + '%;background:' + color + '"></i></div>' +
          '</div></div>';
      }).join('') : '<div class="empty">这个区间没有' + (opts.distMode === 'income' ? '收入' : '支出') + '记录</div>');

    return '<div class="card st-card">' +
      '<div class="st-card-head"><h3>分类排行</h3>' +
        seg('listMode', [['cat', '分类'], ['tag', '标签']], opts.listMode) +
      '</div>' +
      '<div class="st-sortbar"><span>占比 高 → 低</span><span>共 ' + list.length + ' 项</span></div>' +
      '<div id="st-ranks">' + rows + '</div>' +
    '</div>';
  }

  function assetCard() {
    var totals = App.balance.totals();
    return '<div class="card"><h3>资产负债</h3>' +
      '<div class="row"><span>总资产</span><span>' + fmt(totals.asset) + '</span></div>' +
      '<div class="row"><span>总负债</span><span>' + fmt(totals.liability) + '</span></div>' +
      '<div class="row"><span>净资产</span><span class="' + (totals.net >= 0 ? 'income' : 'expense') + '">' + fmt(totals.net) + '</span></div>' +
      '<div class="row"><span>借款（借 ' + fmt(totals.lendTotal) + ' / 贷 ' + fmt(totals.borrowTotal) + '）</span>' +
        '<span>' + (totals.loanNet >= 0 ? '+' : '') + fmt(totals.loanNet) + '</span></div></div>';
  }

  /* ---------------- 区间选择 ---------------- */

  function openPeriod() {
    var r = effectiveRange();
    var html =
      '<div class="seg" id="pm-mode">' +
        [['month', '按月'], ['year', '按年'], ['custom', '自定义']].map(function (x) {
          return '<button data-mode="' + x[0] + '"' + (RANGE.mode === x[0] ? ' class="active"' : '') + '>' + x[1] + '</button>';
        }).join('') + '</div>' +
      '<div id="pm-custom" style="display:' + (RANGE.mode === 'custom' ? 'block' : 'none') + '">' +
        '<label class="field"><span>开始</span><input type="date" id="pm-start" value="' + r.start + '"></label>' +
        '<label class="field"><span>结束</span><input type="date" id="pm-end" value="' + r.end + '"></label>' +
      '</div>' +
      '<button class="btn-primary" id="pm-ok" style="width:100%;margin-top:6px">确定</button>';

    App.ui.sheet('统计区间', html, function (body, mask) {
      var mode = RANGE.mode;
      body.querySelectorAll('#pm-mode button').forEach(function (b) {
        b.onclick = function () {
          mode = b.getAttribute('data-mode');
          body.querySelectorAll('#pm-mode button').forEach(function (x) { x.classList.toggle('active', x === b); });
          body.querySelector('#pm-custom').style.display = mode === 'custom' ? 'block' : 'none';
        };
      });
      body.querySelector('#pm-ok').onclick = function () {
        if (mode === 'month') {
          setMonth(effectiveRange().start.slice(0, 7));
        } else if (mode === 'year') {
          var y = effectiveRange().start.slice(0, 4);
          RANGE = { mode: 'year', start: y + '-01-01', end: y + '-12-31' };
        } else {
          var s = body.querySelector('#pm-start').value, e = body.querySelector('#pm-end').value;
          if (!s || !e || s > e) return App.ui.toast('起止日期不对', 'error');
          RANGE = { mode: 'custom', start: s, end: e };
        }
        mask.remove();
        App.router.go('stats', { sub: 'main' });
      };
    });
  }

  /* ---------------- 收支汇总 ---------------- */

  function monthKeys() {
    var txs = App.balance.visibleTransactions();
    var earliest = null;
    txs.forEach(function (t) { if (!earliest || t.date < earliest) earliest = t.date; });
    var endKey = effectiveRange().start.slice(0, 7);
    var startKey = earliest && earliest.slice(0, 7) < endKey ? earliest.slice(0, 7) : endKey;
    // 至少给 6 个月：只有一个月时曲线会退化成一个点，看不出趋势
    var endDate = App.util.parseDate(endKey + '-01');
    var minDate = new Date(endDate.getFullYear(), endDate.getMonth() - 5, 1);
    var minKey = minDate.getFullYear() + '-' + pad(minDate.getMonth() + 1);
    if (startKey > minKey) startKey = minKey;

    var keys = [];
    var y = Number(startKey.slice(0, 4)), m = Number(startKey.slice(5, 7));
    var ey = Number(endKey.slice(0, 4)), em = Number(endKey.slice(5, 7));
    var guard = 0;
    while ((y < ey || (y === ey && m <= em)) && guard++ < 120) {
      keys.push(y + '-' + pad(m));
      m++;
      if (m > 12) { m = 1; y++; }
    }
    return keys.slice(-12);
  }

  function renderTrend(view) {
    var months = monthKeys();
    var selectedKey = effectiveRange().start.slice(0, 7);
    var data = months.map(function (k) {
      var s = App.balance.monthSummary(k + '-01');
      return { key: k, income: s.income, expense: s.expense, net: s.income - s.expense, count: s.count };
    });

    // 曲线要连续，但列表只列有流水的月份（选中的那个月即使为空也留着，方便点回来）
    var rows = data.filter(function (m) { return m.count > 0 || m.key === selectedKey; })
      .slice().reverse().map(function (m) {
      return '<button class="st-month" data-month="' + m.key + '">' +
        '<div class="st-month-title">' + Number(m.key.slice(0, 4)) + '年' + Number(m.key.slice(5, 7)) + '月</div>' +
        '<div class="st-month-cols">' +
          '<div><b class="income">' + money(m.income) + '</b><span>收入</span></div>' +
          '<div><b class="expense">' + money(m.expense) + '</b><span>支出</span></div>' +
          '<div><b class="' + (m.net >= 0 ? 'income' : 'expense') + '">' + money(m.net) + '</b><span>结余</span></div>' +
        '</div></button>';
    }).join('');

    view.innerHTML = navBar('收支汇总', '按月') +
      '<div class="card st-card">' +
        '<canvas id="trend-lines" class="st-chart"></canvas>' +
        '<div class="st-legend">' +
          '<span><i style="background:' + App.charts.THEME.income + '"></i>收入</span>' +
          '<span><i style="background:' + App.charts.THEME.expense + '"></i>支出</span>' +
          '<span><i style="background:' + App.charts.THEME.accent + '"></i>结余</span>' +
        '</div>' +
      '</div>' +
      '<div class="st-months">' + (rows || '<div class="empty">还没有流水</div>') + '</div>';

    App.charts.drawTrend(view.querySelector('#trend-lines'), {
      labels: data.map(function (m) { return Number(m.key.slice(5, 7)) + '月'; }),
      series: [
        { values: data.map(function (m) { return m.income; }), color: App.charts.THEME.income, area: false },
        { values: data.map(function (m) { return m.expense; }), color: App.charts.THEME.expense, area: false },
        { values: data.map(function (m) { return m.net; }), color: App.charts.THEME.accent, area: false }
      ],
      type: 'line'
    });

    bindBack(view, 'main');
    view.querySelectorAll('[data-month]').forEach(function (b) {
      b.onclick = function () {
        setMonth(b.getAttribute('data-month'));
        App.router.go('stats', { sub: 'main' });
      };
    });
  }

  /* ---------------- 分类汇总 ---------------- */

  function activeLedgerName() {
    var st = App.store.getState();
    var id = st.settings && st.settings.activeLedgerId;
    var l = st.ledgers.find(function (x) { return x.id === id; });
    return l ? l.name : '全部账本';
  }

  function catColumn(title, list, kind) {
    var body = list.length ? list.map(function (c) {
      // 只有「未标记」一个小类时不再单列一行，否则等于把大类金额重复一遍（导入的账单都没有小类）
      var subs = c.subs.filter(function (s) { return !(s.name === '未标记' && c.subs.length === 1); });
      return '<div class="st-col-group">' +
        '<div class="st-col-cat" data-cat="' + c.id + '" data-kind="' + kind + '">' +
          '<span>' + esc(c.name) + '</span><span>' + fmt(c.value) + '</span></div>' +
        subs.map(function (s) {
          return '<div class="st-col-sub"><span>' + esc(s.name) + '</span><span>' + fmt(s.value) + '</span></div>';
        }).join('') +
      '</div>';
    }).join('') : '<div class="empty">暂无</div>';

    return '<div class="st-col"><h4><i class="dot ' + kind + '"></i>' + title + '</h4>' + body + '</div>';
  }

  function renderCatSummary(view, d) {
    var r = effectiveRange();
    view.innerHTML = navBar('分类汇总') +
      '<div class="st-sub-line">' + esc(activeLedgerName()) + ' · ' + r.start + ' ~ ' + r.end + '</div>' +
      '<div class="st-metrics three">' +
        metric('支出', d.expense, 'expense') +
        metric('收入', d.income, 'income') +
        metric('结余', d.net, d.net >= 0 ? 'income' : 'expense') +
      '</div>' +
      '<div class="st-cols">' + catColumn('支出', d.cats, 'expense') + catColumn('收入', d.incomeCats, 'income') + '</div>';

    bindBack(view, 'main');
    view.querySelectorAll('.st-col-cat').forEach(function (row) {
      row.onclick = function () {
        App.router.go('stats', {
          sub: 'cat', catId: row.getAttribute('data-cat'),
          kind: row.getAttribute('data-kind'), from: 'cats', tab: 'flow'
        });
      };
    });
  }

  /* ---------------- 分类明细 ---------------- */

  function weekStart(dateStr) {
    var d = App.util.parseDate(dateStr);
    var dow = (d.getDay() + 6) % 7;
    d.setDate(d.getDate() - dow);
    return App.util.dateStr(d);
  }

  function windowKeys(gran, r) {
    var keys = [];
    var end = App.util.parseDate(r.end);
    if (gran === 'day') {
      var d = App.util.parseDate(r.start), guard = 0;
      while (d <= end && guard++ < 400) { keys.push(App.util.dateStr(d)); d.setDate(d.getDate() + 1); }
      return keys;
    }
    if (gran === 'week') {
      var w = weekStart(r.end);
      for (var i = 7; i >= 0; i--) keys.push(App.util.addDays(w, -7 * i));
      return keys;
    }
    if (gran === 'month') {
      for (var i = 11; i >= 0; i--) {
        var dt = new Date(end.getFullYear(), end.getMonth() - i, 1);
        keys.push(dt.getFullYear() + '-' + pad(dt.getMonth() + 1));
      }
      return keys;
    }
    if (gran === 'quarter') {
      var q = Math.floor(end.getMonth() / 3);
      for (var i = 7; i >= 0; i--) {
        var idx = q - i;
        var yy = end.getFullYear() + Math.floor(idx / 4);
        var qq = ((idx % 4) + 4) % 4;
        keys.push(yy + '-Q' + (qq + 1));
      }
      return keys;
    }
    for (var i = 4; i >= 0; i--) keys.push(String(end.getFullYear() - i));
    return keys;
  }

  function bucketKey(dateStr, gran) {
    if (gran === 'day') return dateStr;
    if (gran === 'week') return weekStart(dateStr);
    if (gran === 'month') return dateStr.slice(0, 7);
    if (gran === 'quarter') return dateStr.slice(0, 4) + '-Q' + Math.ceil(Number(dateStr.slice(5, 7)) / 3);
    return dateStr.slice(0, 4);
  }

  function bucketLabel(key, gran) {
    if (gran === 'week') return Number(key.slice(5, 7)) + '/' + Number(key.slice(8, 10));
    if (gran === 'month') return Number(key.slice(5, 7)) + '月';
    if (gran === 'quarter') return key.slice(2, 4) + 'Q' + key.slice(-1);
    if (gran === 'year') return key.slice(2);
    return String(Number(key.slice(8, 10)));
  }

  function bucketSeries(txs, gran, r) {
    var keys = windowKeys(gran, r);
    var map = {};
    keys.forEach(function (k) { map[k] = 0; });
    txs.forEach(function (t) {
      var k = bucketKey(t.date, gran);
      if (k in map) map[k] += Number(t.amount || 0);
    });
    return { labels: keys.map(function (k) { return bucketLabel(k, gran); }), values: keys.map(function (k) { return map[k]; }) };
  }

  function groupByDay(txs) {
    var map = {}, order = [];
    txs.forEach(function (t) {
      if (!map[t.date]) { map[t.date] = []; order.push(t.date); }
      map[t.date].push(t);
    });
    order.sort(function (a, b) { return b.localeCompare(a); });
    return order.map(function (date) {
      var list = map[date].slice().sort(function (a, b) { return (b.time || '').localeCompare(a.time || ''); });
      return {
        date: date,
        list: list,
        total: list.reduce(function (s, t) { return s + Number(t.amount || 0); }, 0)
      };
    });
  }

  function dayLabel(dateStr) {
    var d = App.util.parseDate(dateStr);
    return (d.getMonth() + 1) + '月' + d.getDate() + '日 ' + WEEKDAY[d.getDay()];
  }

  function renderCatDetail(view) {
    var cat = App.store.categoryById(opts.catId);
    if (!cat) return App.router.go('stats', { sub: 'main' });

    var r = effectiveRange();
    var kind = opts.catKind;
    var all = App.balance.visibleTransactions().filter(function (t) {
      return t.type === kind && resolveCat(t).id === cat.id;
    });
    var inRangeTxs = all.filter(function (t) { return inRange(t, r); });
    var total = inRangeTxs.reduce(function (s, t) { return s + Number(t.amount || 0); }, 0);

    var head = navBar(cat.name, inRangeTxs.length + ' 笔') +
      '<div class="st-sub-line">' + r.start + ' ~ ' + r.end + ' · 合计 ' + fmt(total) + '</div>' +
      '<div class="st-tabs">' +
        '<button data-tab="flow"' + (opts.catTab === 'flow' ? ' class="active"' : '') + '>分类流水</button>' +
        '<button data-tab="tag"' + (opts.catTab === 'tag' ? ' class="active"' : '') + '>标签汇总</button>' +
      '</div>';

    if (opts.catTab === 'tag') {
      var d = compute();
      var source = (kind === 'income' ? d.incomeCats : d.cats).find(function (c) { return c.id === cat.id; });
      var allSubs = source ? source.subs : [];
      var subs = allSubs.filter(function (s) { return !(s.name === '未标记' && allSubs.length === 1); });
      var data = donutData(subs, 8);
      var subTotal = subs.reduce(function (s, c) { return s + c.value; }, 0);

      view.innerHTML = head +
        (subs.length
          ? '<div class="card st-card">' +
              '<canvas id="cat-tag-pie" class="st-pie"></canvas>' +
              '<div class="st-legend">' + legendHtml(data, subTotal) + '</div>' +
            '</div>'
          : '<div class="card"><div class="empty">这个分类下的记录还没有细分小类，<br>记一笔时选上小类，这里就会按标签汇总</div></div>') +
        (subs.length
          ? '<div class="card st-card"><div class="st-sortbar"><span>标签</span><span>共 ' + subs.length + ' 个</span></div>' +
              subs.map(function (s, i) {
                var p = subTotal ? (s.value / subTotal * 100) : 0;
                return '<div class="st-rank">' + iconOf(s.name, i) +
                  '<div class="st-rank-main">' +
                    '<div class="st-rank-line"><b>' + esc(s.name) + '</b><em>' + fmt(s.value) + '</em></div>' +
                    '<div class="st-rank-meta"><span>' + p.toFixed(1) + '%</span><span>· 共 ' + s.count + ' 笔</span></div>' +
                  '</div></div>';
              }).join('') +
            '</div>'
          : '');

      var pie = view.querySelector('#cat-tag-pie');
      if (pie) {
        App.charts.drawDonut(pie, data, {
          center: { label: '合计', value: App.util.fmtMoney(subTotal) }
        });
      }
    } else {
      var series = bucketSeries(all, opts.gran, r);
      var groups = groupByDay(inRangeTxs);

      view.innerHTML = head +
        '<div class="st-gran">' +
          seg('gran', [['day', '日'], ['week', '周'], ['month', '月'], ['quarter', '季'], ['year', '年']], opts.gran) +
        '</div>' +
        '<div class="card st-card"><canvas id="cat-chart" class="st-chart"></canvas></div>' +
        '<div class="st-days">' + (groups.length ? groups.map(function (g) {
          return '<div class="st-day">' +
            '<div class="st-day-head"><span>' + dayLabel(g.date) + '</span>' +
              '<span>' + (kind === 'income' ? '收 ' : '支 ') + fmt(g.total) + '</span></div>' +
            g.list.map(function (t) {
              var sub = t.subCategoryId ? App.store.categoryById(t.subCategoryId) : null;
              var acc = App.store.accountById(t.accountId);
              var meta = [t.time, acc ? '账户:' + acc.name : '', t.note].filter(Boolean).join(' · ');
              return '<div class="st-tx" data-tx="' + t.id + '">' +
                iconOf(cat.name, 0) +
                '<div class="st-tx-main">' +
                  '<div class="st-tx-line"><b>' + esc(cat.name) + (sub ? ' [' + esc(sub.name) + ']' : '') + '</b>' +
                    '<em class="' + (kind === 'income' ? 'income' : 'expense') + '">' + fmt(t.amount) + '</em></div>' +
                  '<div class="st-tx-sub">' + esc(meta) + '</div>' +
                '</div></div>';
            }).join('') +
          '</div>';
        }).join('') : '<div class="empty">这个区间没有记录</div>') + '</div>';

      App.charts.drawTrend(view.querySelector('#cat-chart'), {
        labels: series.labels,
        series: [{ values: series.values, color: kind === 'income' ? App.charts.THEME.income : App.charts.THEME.expense }],
        type: 'line'
      });

      view.querySelectorAll('[data-tx]').forEach(function (row) {
        row.onclick = function () { App.pages.record.openEdit(row.getAttribute('data-tx')); };
      });
    }

    bindBack(view, opts.catFrom || 'main');
    view.querySelectorAll('[data-tab]').forEach(function (b) {
      b.onclick = function () {
        opts.catTab = b.getAttribute('data-tab');
        App.router.go('stats', {
          sub: 'cat', catId: opts.catId, kind: opts.catKind, from: opts.catFrom, tab: opts.catTab
        });
      };
    });
    bindSeg(view, function (group, val) {
      if (group === 'gran') {
        opts.gran = val;
        App.router.go('stats', { sub: 'cat', catId: opts.catId, kind: opts.catKind, from: opts.catFrom, tab: 'flow' });
      }
    });
  }

  function bindBack(view, target) {
    var back = view.querySelector('#st-back');
    if (back) back.onclick = function () { App.router.go('stats', { sub: target }); };
  }

  /* ---------------- 入口 ---------------- */

  App.pages.stats = function (view, params) {
    params = params || {};
    if (!RANGE) RANGE = defaultRange();

    sub = params.sub || 'main';
    if (params.month) setMonth(params.month);
    if (params.catId) opts.catId = params.catId;
    if (params.kind) opts.catKind = params.kind;
    if (params.from) opts.catFrom = params.from;
    if (params.tab) opts.catTab = params.tab;

    var d = compute();
    if (sub === 'trend') return renderTrend(view, d);
    if (sub === 'cats') return renderCatSummary(view, d);
    if (sub === 'cat') return renderCatDetail(view, d);
    return renderMain(view, d);
  };

  App.pages.stats.setRange = function (r) {
    RANGE = { mode: r.mode || 'month', start: r.start, end: r.end };
    sub = 'main';
  };
  App.pages.stats.compute = compute;
  App.pages.stats.reset = function () { RANGE = null; sub = 'main'; };
})(window.App = window.App || {});
