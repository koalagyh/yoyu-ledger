(function (App) {
  'use strict';

  function monthKey(d) {
    return String(d || App.util.dateStr()).slice(0, 7);
  }

  function visibleBudgets(month) {
    var ids = App.store.getVisibleLedgerIds();
    var m = monthKey(month);
    return App.store.getState().budgets.filter(function (b) {
      return b.month === m && ids.indexOf(b.ledgerId) >= 0;
    });
  }

  function expenseTransactions(month) {
    var prefix = monthKey(month);
    return App.balance.visibleTransactions().filter(function (t) {
      return t.type === 'expense' && String(t.date || '').slice(0, 7) === prefix;
    });
  }

  function subIdsOf(categoryId) {
    return App.store.getState().categories.filter(function (c) {
      return c.parentId === categoryId;
    }).map(function (c) { return c.id; });
  }

  function spentFor(month, categoryId) {
    var txs = expenseTransactions(month);
    if (!categoryId) {
      return txs.reduce(function (s, t) { return s + Number(t.amount || 0); }, 0);
    }
    var ids = [categoryId].concat(subIdsOf(categoryId));
    return txs.reduce(function (s, t) {
      return s + (ids.indexOf(t.categoryId) >= 0 || ids.indexOf(t.subCategoryId) >= 0 ? Number(t.amount || 0) : 0);
    }, 0);
  }

  function findBudget(month, categoryId) {
    var m = monthKey(month);
    var ledgerId = App.store.getVisibleLedgerIds()[0];
    return visibleBudgets(m).find(function (b) {
      return b.ledgerId === ledgerId && (b.categoryId || null) === (categoryId || null);
    }) || null;
  }

  function setBudget(month, categoryId, amount) {
    var m = monthKey(month);
    var ledgerId = App.store.getVisibleLedgerIds()[0];
    var cents = Math.round(Number(amount || 0));
    var existing = findBudget(m, categoryId);
    if (!(cents > 0)) {
      return existing ? App.store.remove('budgets', existing.id) : Promise.resolve(null);
    }
    var data = existing ? Object.assign({}, existing, { amount: cents, updatedAt: Date.now() })
      : { id: App.util.uid(), ledgerId: ledgerId, month: m, categoryId: categoryId || null,
        amount: cents, createdAt: Date.now(), updatedAt: Date.now() };
    return App.store.save('budgets', data);
  }

  function removeBudget(id) { return App.store.remove('budgets', id); }

  function summary(month) {
    var m = monthKey(month);
    var list = visibleBudgets(m);
    var totalBudget = list.find(function (b) { return !b.categoryId; });
    var spent = spentFor(m, null);
    var total = totalBudget ? Number(totalBudget.amount || 0) : 0;
    var cats = list.filter(function (b) { return !!b.categoryId; }).map(function (b) {
      var cat = App.store.categoryById(b.categoryId);
      var s = spentFor(m, b.categoryId);
      var amount = Number(b.amount || 0);
      return {
        id: b.id, categoryId: b.categoryId, name: cat ? cat.name : '已删除分类',
        budget: amount, spent: s, remaining: amount - s,
        percent: amount > 0 ? Math.round(s / amount * 100) : 0,
        over: s > amount
      };
    }).sort(function (a, b) { return b.spent - a.spent; });
    return {
      month: m, hasBudget: list.length > 0,
      budget: total, spent: spent, remaining: total - spent,
      percent: total > 0 ? Math.round(spent / total * 100) : 0,
      over: total > 0 && spent > total,
      categories: cats
    };
  }

  function monthLabel(month) {
    var p = monthKey(month).split('-');
    return p[0] + ' 年 ' + Number(p[1]) + ' 月';
  }

  App.budgets = { monthKey, monthLabel, visibleBudgets, expenseTransactions, spentFor,
    findBudget, setBudget, removeBudget, summary };

  App.pages = App.pages || {};
  App.pages.budgets = {
    openPanel: function (month) {
      var m = monthKey(month);
      var s = summary(m);
      var cats = App.store.getState().categories.filter(function (c) {
        return c.kind === 'expense' && !c.parentId && App.store.getVisibleLedgerIds().indexOf(c.ledgerId) >= 0;
      }).sort(function (a, b) { return a.sort - b.sort; });
      var catRows = cats.map(function (c) {
        var b = findBudget(m, c.id);
        var spent = spentFor(m, c.id);
        var amount = b ? Number(b.amount) : 0;
        var pct = amount > 0 ? Math.round(spent / amount * 100) : 0;
        return '<div class="budget-row" data-budget-cat="' + c.id + '">' +
          '<div class="row"><span>' + App.util.escapeHtml(c.name) + '</span>' +
            '<span class="muted">已花 ' + App.util.fmtMoney(spent) + '</span></div>' +
          '<div class="budget-line"><input type="number" step="0.01" min="0" data-budget-amount="' + c.id + '" value="' +
            (amount ? App.util.toYuan(amount).toFixed(2) : '') + '" placeholder="不设预算">' +
            '<span class="budget-pct' + (amount > 0 && spent > amount ? ' expense' : '') + '">' +
            (amount > 0 ? pct + '%' : '—') + '</span></div>' +
          (amount > 0 ? '<div class="budget-bar"><i style="width:' + Math.min(100, pct) + '%"></i></div>' : '') +
        '</div>';
      }).join('');

      var html =
        '<div class="card"><div class="row"><h3 style="margin:0">' + monthLabel(m) + '</h3>' +
          '<input type="month" id="budget-month" value="' + m + '" style="border:1px solid var(--border);border-radius:8px;padding:5px;font-size:12px"></div>' +
          '<div class="tx-sub" style="margin-top:6px">预算只统计实际支出（含自动入账），不含周期账预计。</div>' +
          '<label class="field" style="margin-top:10px"><span>本月总预算（元）</span>' +
            '<input type="number" step="0.01" min="0" id="budget-total" value="' +
            (s.budget ? App.util.toYuan(s.budget).toFixed(2) : '') + '" placeholder="例如 3000"></label>' +
          '<div class="row"><span class="muted">已花 ' + App.util.fmtMoney(s.spent) + '</span>' +
            '<span class="' + (s.over ? 'expense' : '') + '">' + (s.budget ? (s.over ? '超支 ' : '剩余 ') + App.util.fmtMoney(Math.abs(s.remaining)) : '未设置') + '</span></div>' +
          (s.budget ? '<div class="budget-bar big"><i style="width:' + Math.min(100, s.percent) + '%"></i></div>' : '') +
          '<button class="btn-primary" id="budget-save" style="width:100%;margin-top:12px">保存预算</button></div>' +
        '<div class="card"><h3>分类预算</h3>' +
          '<div class="tx-sub" style="margin-bottom:6px">留空表示这个分类不单独设预算；分类预算会同时计入总预算。</div>' +
          catRows + '</div>';

      App.ui.sheet('预算', html, function (body, mask) {
        body.querySelector('#budget-month').onchange = function (e) {
          mask.remove();
          App.pages.budgets.openPanel(e.target.value || m);
        };
        body.querySelector('#budget-save').onclick = async function () {
          var total = App.util.toCents(body.querySelector('#budget-total').value);
          await setBudget(m, null, total);
          var inputs = body.querySelectorAll('[data-budget-amount]');
          for (var i = 0; i < inputs.length; i++) {
            var cid = inputs[i].getAttribute('data-budget-amount');
            await setBudget(m, cid, App.util.toCents(inputs[i].value));
          }
          App.ui.toast('预算已保存');
          mask.remove();
          App.router.go(App.router.current());
        };
      });
    }
  };
})(window.App = window.App || {});
