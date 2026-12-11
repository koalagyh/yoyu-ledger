(function (App) {
  'use strict';

  var TYPE_NAMES = { expense: '支出', income: '收入', transfer: '转账', loan: '借款' };

  function daysInMonth(y, m) { return new Date(y, m, 0).getDate(); }

  // 计算 >= from 的下一次执行日期
  function calcNextDate(rule, from) {
    from = from || rule.startDate;
    var fy = Number(from.slice(0, 4)), fm = Number(from.slice(5, 7)), fd = Number(from.slice(8, 10));
    if (rule.ruleType === 'monthly-day' || rule.ruleType === 'monthly-multi') {
      var days = (rule.daysOfMonth || [8]).slice().sort(function (a, b) { return a - b; });
      var y = fy, m = fm;
      for (var k = 0; k < 240; k++) {
        var dim = daysInMonth(y, m);
        for (var i = 0; i < days.length; i++) {
          var day = Math.min(days[i], dim);
          // 必须真正比较年月日，否则跨月后永远匹配不上
          var after = (y > fy) || (y === fy && m > fm) || (y === fy && m === fm && day >= fd);
          if (after) return y + '-' + App.util.pad(m) + '-' + App.util.pad(day);
        }
        m++; if (m > 12) { m = 1; y++; }
      }
      return null;
    }
    if (rule.ruleType === 'weekly') {
      var wds = (rule.weekdays || [1]).slice().sort(function (a, b) { return a - b; });
      var cur = App.util.parseDate(from);
      for (var j = 0; j < 30; j++) {
        var dow = (cur.getDay() + 6) % 7 + 1;
        if (wds.indexOf(dow) >= 0 && App.util.dateStr(cur) >= from) return App.util.dateStr(cur);
        cur.setDate(cur.getDate() + 1);
      }
      return null;
    }
    if (rule.ruleType === 'interval') {
      var n = Math.max(1, Number(rule.intervalDays || 7));
      var start = App.util.parseDate(rule.startDate);
      var base = Math.max(0, Math.ceil((App.util.parseDate(from) - start) / 86400000));
      return App.util.addDays(rule.startDate, base + n);
    }
    return null;
  }

  function reachedEnd(rule, date) {
    if (rule.endType === 'count') return rule.generatedCount >= Number(rule.count || 1);
    if (rule.endType === 'until') return !!rule.untilDate && date > rule.untilDate;
    return false;
  }

  // 打开应用/聚焦时补齐到今天的所有到期流水；返回生成笔数
  function runDueRules() {
    var today = App.util.dateStr();
    var rules = App.store.getState().recurringRules.filter(function (r) { return r.status === 'active'; });
    var generated = 0;
    var puts = { transactions: [], recurringRules: [] };
    var accounts = {};

    rules.forEach(function (rule) {
      var guard = 0;
      while (rule.nextRunDate && rule.nextRunDate <= today && guard++ < 500) {
        if (reachedEnd(rule, rule.nextRunDate)) { rule.status = 'done'; break; }
        var occurrence = rule.nextRunDate;
        var existing = App.store.getState().transactions.some(function (t) {
          return t.recurringRuleId === rule.id && t.occurrenceDate === occurrence;
        });
        if (!existing) {
          var tpl = rule.template;
          var tx = Object.assign({}, tpl, {
            id: App.util.uid(),
            ledgerId: rule.ledgerId,
            date: occurrence,
            time: tpl.time || '00:00',
            recurringRuleId: rule.id,
            occurrenceDate: occurrence,
            source: 'recurring',
            createdAt: Date.now(), updatedAt: Date.now()
          });
          puts.transactions.push(tx);
          applyToAccounts(tx, accounts);
          rule.generatedCount++;
          generated++;
        }
        var next = calcNextDate(rule, App.util.addDays(occurrence, 1));
        rule.nextRunDate = next;
        if (!next) { rule.status = 'done'; break; }
      }
      // 期数用完 / 超过截止日期，规则就该收尾（不必等到下次到期才判断）
      if (rule.endType === 'count' && Number(rule.generatedCount || 0) >= Number(rule.count || 0)) {
        rule.status = 'done'; rule.nextRunDate = null;
      } else if (rule.endType === 'until' && rule.untilDate && rule.nextRunDate && rule.nextRunDate > rule.untilDate) {
        rule.status = 'done'; rule.nextRunDate = null;
      }
      puts.recurringRules.push(rule);
    });

    if (!puts.transactions.length && !puts.recurringRules.length) return Promise.resolve(0);
    var byStore = { transactions: puts.transactions, recurringRules: puts.recurringRules };
    if (Object.keys(accounts).length) byStore.accounts = Object.keys(accounts).map(function (k) { return accounts[k]; });
    return App.db.bulkPut(byStore).then(function () {
      var state = App.store.getState();
      puts.transactions.forEach(function (tx) { state.transactions.push(tx); });
      puts.recurringRules.forEach(function (r) {
        var i = state.recurringRules.findIndex(function (x) { return x.id === r.id; });
        if (i >= 0) state.recurringRules[i] = r;
      });
      Object.keys(accounts).forEach(function (k) {
        var i = state.accounts.findIndex(function (a) { return a.id === k; });
        if (i >= 0) state.accounts[i] = accounts[k];
      });
      return generated;
    });
  }

  function applyToAccounts(tx, accounts) {
    function adj(id, delta) {
      var a = App.store.accountById(id);
      if (!a) return;
      if (!accounts[id]) accounts[id] = Object.assign({}, a);
      accounts[id].balance += delta;
    }
    var amt = Number(tx.amount || 0);
    if (tx.type === 'expense') adj(tx.accountId, -amt);
    else if (tx.type === 'income') adj(tx.accountId, amt);
    else if (tx.type === 'transfer') { adj(tx.accountId, -amt); adj(tx.toAccountId, amt); }
    else if (tx.type === 'loan') adj(tx.accountId, tx.loanDirection === 'borrow' ? amt : -amt);
  }

  function saveRule(rule, tx) {
    if (!rule) return Promise.resolve();
    var tpl = {
      type: tx.type, amount: tx.amount, currency: tx.currency,
      accountId: tx.accountId, toAccountId: tx.toAccountId,
      categoryId: tx.categoryId, subCategoryId: tx.subCategoryId,
      note: tx.note, loanDirection: tx.loanDirection, counterparty: tx.counterparty,
      time: tx.time
    };
    var r = Object.assign({}, rule, {
      id: rule.id || App.util.uid(),
      ledgerId: tx.ledgerId,
      template: tpl,
      nextRunDate: calcNextDate(rule, App.util.addDays(tx.date, 1)),
      generatedCount: 0,
      lastRunDate: null,
      status: 'active',
      createdAt: Date.now()
    });
    if (!r.nextRunDate) return Promise.resolve();
    return App.store.save('recurringRules', r);
  }

  // 投影未来期次（不写库、不改余额），用于日历上显示「预计」的周期账
  function projectRange(start, end, ledgerIds) {
    var out = [];
    var today = App.util.dateStr();
    var rules = App.store.getState().recurringRules.filter(function (r) {
      return r.status === 'active' && ledgerIds.indexOf(r.ledgerId) >= 0;
    });
    rules.forEach(function (rule) {
      var remaining = rule.endType === 'count'
        ? Math.max(0, Number(rule.count || 0) - Number(rule.generatedCount || 0))
        : Infinity;
      var made = 0, guard = 0;
      var cursor = rule.nextRunDate;
      while (cursor && cursor <= end && guard++ < 400 && made < remaining) {
        if (rule.endType === 'until' && rule.untilDate && cursor > rule.untilDate) break;
        if (cursor > today) {
          var tpl = rule.template || {};
          out.push({
            id: 'proj-' + rule.id + '-' + cursor,
            ledgerId: rule.ledgerId,
            type: tpl.type, amount: tpl.amount,
            categoryId: tpl.categoryId, subCategoryId: tpl.subCategoryId,
            accountId: tpl.accountId, toAccountId: tpl.toAccountId,
            loanDirection: tpl.loanDirection, counterparty: tpl.counterparty,
            note: tpl.note,
            date: cursor,
            projected: true,
            recurringRuleId: rule.id
          });
          made++;
        }
        cursor = calcNextDate(rule, App.util.addDays(cursor, 1));
      }
    });
    return out;
  }

  function ruleLabel(r) {
    if (!r) return '周期';
    if (r.ruleType === 'monthly-day') return '每月 ' + r.daysOfMonth.join('/') + ' 号';
    if (r.ruleType === 'monthly-multi') return '每月 ' + r.daysOfMonth.join('/') + ' 号';
    if (r.ruleType === 'weekly') return '每周 ' + (r.weekdays || []).join('/');
    if (r.ruleType === 'interval') return '每 ' + r.intervalDays + ' 天';
    return '周期';
  }

  function openRuleSheet(current, cb) {
    var cur = current || { ruleType: 'monthly-day', daysOfMonth: [8], weekdays: [1], intervalDays: 7,
      endType: 'forever', count: 3, untilDate: '' };
    var html = '<div class="sec-label">规则类型</div><div class="seg" id="rule-type">' +
      [['monthly-day', '每月固定日'], ['monthly-multi', '每月多个日'], ['weekly', '每周'], ['interval', '间隔周期']]
        .map(function (x) { return '<button data-rule="' + x[0] + '" class="' + (cur.ruleType === x[0] ? 'active' : '') + '">' + x[1] + '</button>'; }).join('') + '</div>' +
      '<div id="rule-params"></div>' +
      '<div class="sec-label">结束方式</div><div class="seg" id="end-type">' +
      [['forever', '长期'], ['count', '连续 N 期'], ['until', '截止日期']]
        .map(function (x) { return '<button data-end="' + x[0] + '" class="' + (cur.endType === x[0] ? 'active' : '') + '">' + x[1] + '</button>'; }).join('') + '</div>' +
      '<div id="end-params"></div>' +
      '<button class="btn-primary" id="rule-save" style="width:100%;margin-top:12px">确定</button>' +
      '<button class="btn-ghost" id="rule-clear" style="width:100%;margin-top:8px">清除周期</button>';

    App.ui.sheet('周期入账设置', html, function (body, mask) {
      function renderParams() {
        var p = body.querySelector('#rule-params');
        if (cur.ruleType === 'monthly-day' || cur.ruleType === 'monthly-multi') {
          p.innerHTML = '<label class="field"><span>每月几号（多个用逗号分隔，如 8,18,28）</span><input id="r-days" value="' + cur.daysOfMonth.join(',') + '"></label>';
        } else if (cur.ruleType === 'weekly') {
          p.innerHTML = '<label class="field"><span>每周几（1=周一，多个用逗号分隔）</span><input id="r-weekdays" value="' + cur.weekdays.join(',') + '"></label>';
        } else {
          p.innerHTML = '<label class="field"><span>间隔天数</span><input id="r-interval" type="number" min="1" value="' + cur.intervalDays + '"></label>';
        }
        var e = body.querySelector('#end-params');
        if (cur.endType === 'count') e.innerHTML = '<label class="field"><span>期数</span><input id="r-count" type="number" min="1" value="' + cur.count + '"></label>';
        else if (cur.endType === 'until') e.innerHTML = '<label class="field"><span>截止日期</span><input id="r-until" type="date" value="' + (cur.untilDate || '') + '"></label>';
        else e.innerHTML = '';
      }
      function sync() {
        var d = body.querySelector('#r-days'); if (d) cur.daysOfMonth = d.value.split(/[,，]/).map(function (s) { return Math.min(28, Math.max(1, parseInt(s) || 8)); });
        var w = body.querySelector('#r-weekdays'); if (w) cur.weekdays = w.value.split(/[,，]/).map(function (s) { return Math.min(7, Math.max(1, parseInt(s) || 1)); });
        var i = body.querySelector('#r-interval'); if (i) cur.intervalDays = Math.max(1, parseInt(i.value) || 7);
        var c = body.querySelector('#r-count'); if (c) cur.count = Math.max(1, parseInt(c.value) || 1);
        var u = body.querySelector('#r-until'); if (u) cur.untilDate = u.value;
      }
      renderParams();
      body.querySelectorAll('[data-rule]').forEach(function (b) {
        b.onclick = function () { sync(); cur.ruleType = b.getAttribute('data-rule');
          body.querySelectorAll('[data-rule]').forEach(function (x) { x.classList.remove('active'); });
          b.classList.add('active'); renderParams(); };
      });
      body.querySelectorAll('[data-end]').forEach(function (b) {
        b.onclick = function () { sync(); cur.endType = b.getAttribute('data-end');
          body.querySelectorAll('[data-end]').forEach(function (x) { x.classList.remove('active'); });
          b.classList.add('active'); renderParams(); };
      });
      body.querySelector('#rule-save').onclick = function () { sync(); cb(cur); mask.remove(); };
      body.querySelector('#rule-clear').onclick = function () { cb(null); mask.remove(); };
    });
  }

  App.recurring = { calcNextDate, reachedEnd, runDueRules, saveRule, openRuleSheet, ruleLabel, projectRange, TYPE_NAMES };
})(window.App = window.App || {});
