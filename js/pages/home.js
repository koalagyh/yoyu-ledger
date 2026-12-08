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

  // 点「2026 年 12 月」弹出月份选择：先选年，再点月份，直接跳过去
  function openMonthPicker() {
    var year = curYear;
    var mask = App.ui.sheet('选择月份',
      '<div class="mp-year">' +
        '<button class="nav-arrow" data-mp="-1">‹</button>' +
        '<strong id="mp-year">' + year + ' 年</strong>' +
        '<button class="nav-arrow" data-mp="1">›</button>' +
      '</div>' +
      '<div class="mp-grid" id="mp-grid"></div>' +
      '<button class="btn-ghost" id="mp-this" style="width:100%;margin-top:12px">回到本月</button>',
      function (body) {
        var grid = body.querySelector('#mp-grid');
        function paint() {
          body.querySelector('#mp-year').textContent = year + ' 年';
          var t = new Date();
          var html = '';
          for (var i = 0; i < 12; i++) {
            var cls = 'mp-item';
            if (year === curYear && i === curMonth) cls += ' active';
            if (year === t.getFullYear() && i === t.getMonth()) cls += ' today';
            html += '<button class="' + cls + '" data-month="' + i + '">' + (i + 1) + ' 月</button>';
          }
          grid.innerHTML = html;
        }
        paint();
        body.querySelectorAll('[data-mp]').forEach(function (b) {
          b.onclick = function () { year += Number(b.getAttribute('data-mp')); paint(); };
        });
        grid.onclick = function (e) {
          var btn = e.target.closest('[data-month]');
          if (!btn) return;
          var m = Number(btn.getAttribute('data-month'));
          close();
          gotoMonth(year, m);
        };
        body.querySelector('#mp-this').onclick = function () {
          var t = new Date();
          close();
          gotoMonth(t.getFullYear(), t.getMonth());
        };
        function close() { mask.querySelector('.sheet-close').click(); }
      });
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
    } else {
      // 每次从别的页面回到首页，都默认显示今天；只有记账回来带 date 时定位到那天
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
})(window.App = window.App || {});
