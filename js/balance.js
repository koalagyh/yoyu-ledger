(function (App) {
  'use strict';

  function visibleTransactions() {
    return App.store.visible(null, 'transactions');
  }

  function monthSummary(dateStr, opts) {
    var prefix = String(dateStr || App.util.dateStr()).slice(0, 7);
    var txs = visibleTransactions().filter(function (t) { return t.date.slice(0, 7) === prefix; });
    var income = 0, expense = 0;
    txs.forEach(function (t) {
      if (t.type === 'income') income += Number(t.amount || 0);
      else if (t.type === 'expense') expense += Number(t.amount || 0);
    });
    // 首页需要把未来周期账的预计期次也算进月收支（只影响展示，不动账户余额）
    if (opts && opts.includeProjected && App.recurring && App.recurring.projectRange) {
      App.recurring.projectRange(prefix + '-01', prefix + '-31', App.store.getVisibleLedgerIds()).forEach(function (t) {
        if (t.date.slice(0, 7) !== prefix) return; // 投影可能从规则起始月开始，这里只算本月
        if (t.type === 'income') income += Number(t.amount || 0);
        else if (t.type === 'expense') expense += Number(t.amount || 0);
      });
    }
    return { income: income, expense: expense, net: income - expense, count: txs.length };
  }

  function daySummary(dateStr) {
    // 借款的部分/全部还款也作为流水展示，但资金账户余额已在结算时调整，这里不能再算一次收支
    var repayments = App.loans && App.loans.repaymentFlow ? App.loans.repaymentFlow(dateStr) : [];
    var txs = visibleTransactions().filter(function (t) { return t.date === dateStr; }).concat(repayments);
    var income = 0, expense = 0;
    txs.forEach(function (t) {
      if (t.type === 'income') income += Number(t.amount || 0);
      else if (t.type === 'expense') expense += Number(t.amount || 0);
    });
    return { income: income, expense: expense, net: income - expense, transactions: txs };
  }

  function dailyMap(dateStr) {
    var prefix = String(dateStr || App.util.dateStr()).slice(0, 7);
    var map = {};
    visibleTransactions().forEach(function (t) {
      if (t.date.slice(0, 7) !== prefix) return;
      if (!map[t.date]) map[t.date] = { income: 0, expense: 0 };
      if (t.type === 'income') map[t.date].income += Number(t.amount || 0);
      else if (t.type === 'expense') map[t.date].expense += Number(t.amount || 0);
    });
    return map;
  }

  // 该月「还没到期」的周期账（预计），用于日历展示，不计入实际收支
  function projectedMap(monthStr) {
    var prefix = String(monthStr || App.util.dateStr()).slice(0, 7);
    var map = {};
    var list = App.recurring && App.recurring.projectRange
      ? App.recurring.projectRange(prefix + '-01', prefix + '-31', App.store.getVisibleLedgerIds())
      : [];
    list.forEach(function (t) {
      if (!map[t.date]) map[t.date] = { income: 0, expense: 0, items: [] };
      if (t.type === 'income') map[t.date].income += Number(t.amount || 0);
      else if (t.type === 'expense') map[t.date].expense += Number(t.amount || 0);
      map[t.date].items.push(t);
    });
    return map;
  }

  // 对账户应用一笔流水的余额变动。sign=+1 写入，-1 撤销。
  function applyDelta(tx, sign) {
    sign = sign === -1 ? -1 : 1;
    var amt = Number(tx.amount || 0) * sign;
    var state = App.store.getState();
    var updates = {};
    function adj(accountId, delta) {
      var a = state.accounts.find(function (x) { return x.id === accountId; });
      if (!a) return;
      if (!updates[accountId]) updates[accountId] = Object.assign({}, a);
      updates[accountId].balance += delta;
    }
    if (tx.type === 'expense') adj(tx.accountId, -amt);
    else if (tx.type === 'income') adj(tx.accountId, amt);
    else if (tx.type === 'transfer') {
      adj(tx.accountId, -amt);
      var toRate = tx.toRate || 1;
      var fromRate = tx.fromRate || 1;
      adj(tx.toAccountId, Math.round(amt * fromRate / toRate));
    } else if (tx.type === 'loan') {
      if (tx.loanDirection === 'lend') adj(tx.accountId, -amt);
      else if (tx.loanDirection === 'borrow') adj(tx.accountId, amt);
    }
    var names = Object.keys(updates);
    if (!names.length) return Promise.resolve();
    return App.db.bulkPut({ accounts: names.map(function (k) { return updates[k]; }) }).then(function () {
      names.forEach(function (k) { Object.assign(state.accounts.find(function (a) { return a.id === k; }), updates[k]); });
    });
  }

  // 账户余额 + 借款：借款单独成栏，且借出/借入都不改变总资产与净资产
  function totals() {
    var state = App.store.getState();
    var txs = visibleTransactions();
    var asset = 0, liability = 0, lendTotal = 0, borrowTotal = 0;
    App.store.getVisibleLedgerIds().forEach(function (lid) {
      state.accounts.filter(function (a) { return a.ledgerId === lid && !a.archived; }).forEach(function (a) {
        var v = a.balance * App.store.rateOf(a.currency);
        if (a.type === 'liability') liability -= Math.abs(v);
        else if (a.type === 'loan') return; // 借款账户是镜像，借款金额已单独在借款栏统计，不能重复计入资产
        else asset += v;
      });
    });
    txs.forEach(function (t) {
      if (t.type !== 'loan' || t.loanStatus !== 'open') return;
      // 部分结算后只统计剩余未结清金额
      var v = App.loans && App.loans.outstanding ? App.loans.outstanding(t) : Math.abs(Number(t.amount || 0));
      if (t.loanDirection === 'lend') lendTotal += v;
      else if (t.loanDirection === 'borrow') borrowTotal += v;
    });
    // 借出：账户少的钱在借款栏作为应收补回；借入：账户多的钱在借款栏作为应付扣掉
    asset += lendTotal - borrowTotal;
    return {
      asset: Math.round(asset), liability: Math.round(liability),
      net: Math.round(asset + liability),
      lendTotal: Math.round(lendTotal), borrowTotal: Math.round(borrowTotal),
      loanNet: Math.round(lendTotal - borrowTotal)
    };
  }

  function updateRatesOnline() {
    return fetch('https://open.er-api.com/v6/latest/CNY').then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    }).then(function (data) {
      if (!data || data.result !== 'success' || !data.rates) throw new Error('返回数据异常');
      var currencies = App.store.getState().exchangeRates.map(function (r) { return r.currency; });
      var updates = [];
      currencies.forEach(function (cur) {
        if (cur === 'CNY') return;
        var rate = data.rates[cur];
        if (!rate) return;
        var existing = App.store.getState().exchangeRates.find(function (r) { return r.currency === cur; });
        updates.push(Object.assign({}, existing, { rateToCNY: 1 / rate, updatedAt: Date.now() }));
      });
      if (!updates.length) return 0;
      return App.db.bulkPut({ exchangeRates: updates }).then(function () {
        updates.forEach(function (u) {
          var i = App.store.getState().exchangeRates.findIndex(function (r) { return r.currency === u.currency; });
          if (i >= 0) App.store.getState().exchangeRates[i] = u;
        });
        return updates.length;
      });
    });
  }

  App.balance = App.balance || {};
  Object.assign(App.balance, { visibleTransactions, monthSummary, daySummary, dailyMap, projectedMap, applyDelta, totals, updateRatesOnline });
})(window.App = window.App || {});
