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

  // 换月统一走 month 参数，避免重渲染时又被「回到今天」打回去
  function gotoMonth(y, m) {
    while (m < 0) { m += 12; y--; }
    while (m > 11) { m -= 12; y++; }
    App.router.go('home', { month: y + '-' + App.util.pad(m + 1) });
  }

  function shiftMonth(delta) {
    gotoMonth(curYear, curMonth + delta);
  }

  /* ---------------- 月份选择：iOS 风格滚轮 ----------------
   * 点「2026 年 12 月」，在标题正下方弹出一个小浮层：年和月各一列滚轮，
   * 上下滑动带吸附，停在整行即选中，点「确定」跳到该月。
   * 行高必须和 CSS 里的 .mp-cell 一致，吸附位置才准。
   */
  var WHEEL_H = 36;

  function wheelHTML(list, selected, key) {
    var cells = list.map(function (it, i) {
      return '<button type="button" class="mp-cell' + (i === selected ? ' on' : '') + '" data-' + key +
        '="' + it.value + '">' + it.label + '</button>';
    }).join('');
    var spacer = '<div class="mp-spacer"></div>';
    return '<div class="mp-wheel" id="mp-' + key + '" data-wheel="' + key + '">' +
      spacer + cells + spacer + '</div>';
  }

  function wheelCells(el) {
    return Array.prototype.slice.call(el.querySelectorAll('.mp-cell'));
  }

  function wheelIndex(el) {
    var n = wheelCells(el).length;
    var i = Math.round(el.scrollTop / WHEEL_H);
    return Math.max(0, Math.min(n - 1, i));
  }

  function openMonthPicker() {
    if (document.querySelector('.mp-mask')) return;

    var today = new Date();
    var baseYear = today.getFullYear();
    var from = baseYear - 60;
    var years = [];
    for (var y = from; y <= baseYear + 30; y++) years.push({ value: y, label: y + ' 年' });
    var months = [];
    for (var i = 0; i < 12; i++) months.push({ value: i, label: (i + 1) + ' 月' });

    var mask = document.createElement('div');
    mask.className = 'mp-mask';
    mask.innerHTML =
      '<div class="mp-pop" id="mp-pop" role="dialog" aria-label="选择月份">' +
        '<div class="mp-title" id="mp-title"></div>' +
        '<div class="mp-wheels">' +
          wheelHTML(years, curYear - from, 'year') +
          wheelHTML(months, curMonth, 'month') +
          '<div class="mp-band"></div>' +
          '<div class="mp-fade top"></div><div class="mp-fade bottom"></div>' +
        '</div>' +
        '<div class="mp-actions">' +
          '<button type="button" class="btn-ghost" id="mp-this">本月</button>' +
          '<button type="button" class="btn-primary" id="mp-ok">确定</button>' +
        '</div>' +
      '</div>';
    document.body.appendChild(mask);

    var pop = mask.querySelector('#mp-pop');
    var yEl = mask.querySelector('#mp-year');
    var mEl = mask.querySelector('#mp-month');
    var title = mask.querySelector('#mp-title');
    var pick = { y: curYear, m: curMonth };
    // 点了某一行就立刻算选中，哪怕滚动动画还没走完，紧接着点「确定」也不会选错
    var tapped = { year: 0, month: 0 };
    var tapIdx = { year: -1, month: -1 };

    // 浮层贴在年月标题下方，宽度比屏幕窄，避免挡住整个页面
    var anchor = document.getElementById('month-label');
    var r = anchor ? anchor.getBoundingClientRect() : null;
    var pw = pop.offsetWidth;
    var ph = pop.offsetHeight;
    var vw = window.innerWidth;
    var vh = window.innerHeight;
    var left = r ? r.left + r.width / 2 - pw / 2 : (vw - pw) / 2;
    left = Math.max(10, Math.min(vw - pw - 10, left));
    var top = r ? r.bottom + 6 : 60;
    if (top + ph > vh - 10) top = Math.max(10, r ? r.top - ph - 6 : 10);
    pop.style.left = Math.round(left) + 'px';
    pop.style.top = Math.round(top) + 'px';

    yEl.scrollTop = (curYear - from) * WHEEL_H;
    mEl.scrollTop = curMonth * WHEEL_H;
    paintTitle();

    function paintTitle() {
      title.textContent = pick.y + ' 年 ' + (pick.m + 1) + ' 月';
    }

    function watch(el, list, key) {
      var raf = 0;
      el.addEventListener('scroll', function () {
        if (raf) return;
        raf = requestAnimationFrame(function () {
          raf = 0;
          var idx = wheelIndex(el);
          wheelCells(el).forEach(function (c, k) { c.classList.toggle('on', k === idx); });
          pick[key] = list[idx].value;
          paintTitle();
        });
      }, { passive: true });
    }
    watch(yEl, years, 'y');
    watch(mEl, months, 'm');

    function bindRow(el, list, key) {
      var name = key === 'y' ? 'year' : 'month';
      el.addEventListener('touchstart', function () { tapIdx[name] = -1; }, { passive: true });
      el.addEventListener('click', function (e) {
        var cell = e.target.closest && e.target.closest('.mp-cell');
        if (!cell) return;
        var idx = wheelCells(el).indexOf(cell);
        if (idx < 0) return;
        tapIdx[name] = idx;
        tapped[name] = Date.now();
        pick[key] = list[idx].value;
        paintTitle();
        el.scrollTo({ top: idx * WHEEL_H, behavior: 'smooth' });
      });
    }
    bindRow(yEl, years, 'y');
    bindRow(mEl, months, 'm');

    function valueOf(el, list, name) {
      if (tapIdx[name] >= 0 && Date.now() - tapped[name] < 600) return list[tapIdx[name]].value;
      return list[wheelIndex(el)].value;
    }

    function close() {
      document.removeEventListener('keydown', onKey);
      if (mask.parentNode) mask.remove();
    }
    function onKey(e) { if (e.key === 'Escape') close(); }
    document.addEventListener('keydown', onKey);
    mask.addEventListener('click', function (e) { if (e.target === mask) close(); });

    mask.querySelector('#mp-this').onclick = function () {
      var t = new Date();
      pick.y = t.getFullYear();
      pick.m = t.getMonth();
      paintTitle();
      tapIdx.year = pick.y - from;
      tapIdx.month = pick.m;
      tapped.year = tapped.month = Date.now();
      yEl.scrollTo({ top: tapIdx.year * WHEEL_H, behavior: 'smooth' });
      mEl.scrollTo({ top: pick.m * WHEEL_H, behavior: 'smooth' });
    };

    mask.querySelector('#mp-ok').onclick = function () {
      var y = valueOf(yEl, years, 'year');
      var m = valueOf(mEl, months, 'month');
      close();
      gotoMonth(y, m);
    };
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
      var rowHtml = '<div class="tx-row' + (repay ? ' repay-row' : '') + '" data-id="' + t.id + '"' +
        (repay ? ' data-repay="' + t.sourceTxId + '"' : '') + '>' +
        '<div class="tx-main"><div class="tx-cat">' + App.util.escapeHtml(label) + autoTag + note + '</div>' +
        '<div class="tx-sub">' + App.util.escapeHtml((account || {}).name || '') +
          (typeText ? '<span class="tx-type">' + typeText + '</span>' : '') +
          ledgerTag(t.ledgerId) + photo + '</div></div>' +
        '<div class="tx-amt ' + cls + '">' + sign + App.util.fmtMoney(t.amount) + '</div></div>';
      // 左滑露出红色删除；还款流水是借款结算自动生成的，不给在这里删
      return '<div class="tx-swipe" data-id="' + t.id + '">' + rowHtml +
        (repay ? '' : '<button class="tx-del" data-del="' + t.id + '" aria-label="删除">删除</button>') + '</div>';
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

  /* ---------------- 流水的长按与左滑 ----------------
   * 长按弹「编辑 / 删除」，左滑露出红色删除按钮。
   * 用 pointer 事件而不是 touch，鼠标和触屏走同一套逻辑，桌面调试和自动化测试也能用。
   */

  var SWIPE_W = 76;
  var LONG_PRESS_MS = 500;
  var press = null;          // 当前按下的这一行
  var openWrap = null;       // 当前滑开的行，同一时间只允许一行
  var suppressClickUntil = 0; // 长按/滑动结束后抑制紧随其后的 click
  var suppressDeleteClickUntil = 0; // 触屏直接在 pointerup 删除，别再被随后的 click 触发一次

  function closeSwipe() {
    if (!openWrap) return;
    openWrap.classList.remove('open');
    openWrap = null;
  }

  function deleteTx(id) {
    App.ui.confirmBox('删除后无法恢复，确定删除这笔流水？', function () {
      App.store.remove('transactions', id).then(function () {
        App.ui.toast('已删除');
        App.router.go('home');
      });
    });
  }

  function rowMenu(id) {
    var tx = App.store.getState().transactions.find(function (t) { return t.id === id; });
    if (!tx) return;
    var isLoan = tx.type === 'loan';
    var html =
      '<div class="tx-sub" style="margin-bottom:10px">' +
        (isLoan ? '借款记录关联着借款账户，删除会打乱还款进度。' : '删除后无法恢复。') + '</div>' +
      '<button class="btn-primary" id="row-edit" style="width:100%">编辑</button>' +
      (isLoan ? '' : '<button class="btn-ghost" id="row-del" style="width:100%;margin-top:8px;color:var(--expense)">删除</button>');

    App.ui.sheet('这笔流水', html, function (body, mask) {
      body.querySelector('#row-edit').onclick = function () {
        mask.remove();
        App.pages.record.openEdit(id);
      };
      var del = body.querySelector('#row-del');
      if (del) del.onclick = function () {
        mask.remove();
        deleteTx(id);
      };
    });
  }

  function bindTxGestures(view) {
    // 首页可能复用同一个 view 反复渲染，重复绑定会让一次长按弹出两层菜单
    if (view.getAttribute('data-tx-gesture') === '1') return;
    view.setAttribute('data-tx-gesture', '1');

    view.addEventListener('pointerdown', function (e) {
      var row = e.target.closest('.tx-row');
      if (!row) { closeSwipe(); return; }
      if (e.target.closest('.tx-del') || e.target.closest('[data-photo]')) return;
      if (row.classList.contains('projected')) return;
      var wrap = row.closest('.tx-swipe');
      if (!wrap) return;
      if (openWrap && openWrap !== wrap) closeSwipe();

      press = {
        row: row,
        wrap: wrap,
        x: e.clientX,
        y: e.clientY,
        base: wrap.classList.contains('open') ? -SWIPE_W : 0,
        horiz: false,
        fired: false,
        timer: null
      };
      row.style.transition = 'none';
      press.timer = setTimeout(function () {
        if (!press || press.horiz) return;
        press.fired = true;
        suppressClickUntil = Date.now() + 900;
        try { if (navigator.vibrate) navigator.vibrate(12); } catch (err) { }
        rowMenu(wrap.getAttribute('data-id'));
      }, LONG_PRESS_MS);
    });

    view.addEventListener('pointermove', function (e) {
      if (!press) return;
      var dx = e.clientX - press.x;
      var dy = e.clientY - press.y;
      if (!press.horiz) {
        // 竖着划是滚动页面：取消长按计时，也不能误判成左滑
        if (Math.abs(dy) > 8 && Math.abs(dy) > Math.abs(dx)) {
          clearTimeout(press.timer);
          press = null;
          return;
        }
        if (Math.abs(dx) < 8 || Math.abs(dx) <= Math.abs(dy)) return;
        press.horiz = true;
        clearTimeout(press.timer);
      }
      var next = Math.max(-SWIPE_W, Math.min(0, press.base + dx));
      press.last = next;
      press.row.style.transform = 'translateX(' + next + 'px)';
    });

    function endPress() {
      if (!press) return;
      clearTimeout(press.timer);
      var p = press;
      press = null;
      p.row.style.transition = '';
      p.row.style.transform = '';
      if (p.horiz) {
        var off = p.last == null ? p.base : p.last;
        if (off <= -SWIPE_W / 2) {
          p.wrap.classList.add('open');
          openWrap = p.wrap;
        } else if (openWrap === p.wrap) {
          openWrap = null;
        }
        suppressClickUntil = Date.now() + 300;
      }
    }

    view.addEventListener('pointerup', endPress);
    view.addEventListener('pointercancel', endPress);
    view.addEventListener('pointerleave', endPress);

    // Android WebView 里触屏点红色删除按钮只发 pointerdown/up、不发 click，
    // 所以触屏直接在 pointerup 上处理；鼠标仍走下面的 click，互不重复。
    view.addEventListener('pointerup', function (e) {
      var del = e.target.closest('.tx-del');
      if (!del || e.pointerType !== 'touch') return;
      e.preventDefault();
      suppressDeleteClickUntil = Date.now() + 700;
      deleteTx(del.getAttribute('data-del'));
    });
  }

  App.pages.home = function (view, params) {
    var today = new Date();
    var p = params || {};
    if (p.month && /^\d{4}-\d{2}$/.test(p.month)) {
      // 翻月/选月走 month 参数，否则每次重渲染都会被打回「今天」
      var ym = p.month.split('-');
      curYear = Number(ym[0]);
      curMonth = Number(ym[1]) - 1;
      selectedDate = p.date || defaultDayForMonth();
    } else if (p.date) {
      var d = App.util.parseDate(p.date);
      curYear = d.getFullYear(); curMonth = d.getMonth();
      selectedDate = p.date;
    } else if (typeof selectedDate === 'undefined') {
      // 只有第一次进入（还没选过日期）才显示今天；
      // 之后记账、切 tab、返回都保留用户选的那天，不再被重置
      curYear = today.getFullYear(); curMonth = today.getMonth();
      selectedDate = App.util.dateStr(today);
    }
    var monthStr = curYear + '-' + App.util.pad(curMonth + 1);
    var m = App.balance.monthSummary(monthStr, { includeProjected: true });
    var budget = App.budgets ? App.budgets.summary(monthStr) : null;

    view.innerHTML =
      '<div class="card month-head">' +
        '<div class="row"><button class="nav-arrow" data-act="prev">‹</button>' +
        '<button class="month-label-btn" id="month-label" title="点这里选择月份">' + curYear + ' 年 ' + (curMonth + 1) + ' 月</button>' +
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

    view.querySelector('[data-act="prev"]').onclick = function () { shiftMonth(-1); };
    view.querySelector('[data-act="next"]').onclick = function () { shiftMonth(1); };
    view.querySelector('#month-label').onclick = function () { openMonthPicker(); };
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
      // 删除按钮先处理：刚滑完紧接着点删除是正常操作，不能被「抑制误触」挡掉
      var del = e.target.closest('.tx-del');
      if (del) {
        e.stopPropagation();
        if (Date.now() < suppressDeleteClickUntil) return;
        deleteTx(del.getAttribute('data-del'));
        return;
      }
      // 长按或刚滑完，紧跟的 click 是手势的副产物，别当成「打开编辑」
      if (Date.now() < suppressClickUntil) return;
      // 已经滑开时，点一下先收回，避免误触进入编辑
      if (openWrap) { closeSwipe(); return; }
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

    bindTxGestures(view);
  };

  // 记账页点加号时读取：默认记到用户在日历上选的那天
  App.pages.home.getSelectedDate = function () { return selectedDate; };
})(window.App = window.App || {});
