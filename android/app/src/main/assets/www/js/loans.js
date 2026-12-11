(function (App) {
  'use strict';

  function norm(s) { return String(s || '').trim(); }

  function loanAccounts() {
    var ids = App.store.getVisibleLedgerIds();
    return App.store.getState().accounts.filter(function (a) {
      return a.type === 'loan' && !a.archived && ids.indexOf(a.ledgerId) >= 0;
    });
  }

  function findAccount(name, ledgerId) {
    var n = norm(name);
    if (!n) return null;
    return App.store.getState().accounts.find(function (a) {
      return a.type === 'loan' && !a.archived && a.ledgerId === ledgerId && norm(a.counterparty) === n;
    }) || null;
  }

  // 记借款时，按对方姓名自动建（或复用）一个「XX借款账户」
  function ensureAccount(tx) {
    var name = norm(tx && tx.counterparty);
    if (!name) return Promise.resolve(null);
    var ledgerId = (tx && tx.ledgerId) || App.store.getVisibleLedgerIds()[0];
    var acc = findAccount(name, ledgerId);
    if (acc) return Promise.resolve(acc);
    var data = {
      id: App.util.uid(), ledgerId: ledgerId, name: name + '借款账户',
      type: 'loan', currency: 'CNY', balance: 0, sort: 98, archived: false,
      counterparty: name, auto: true, createdAt: Date.now()
    };
    return App.store.save('accounts', data);
  }

  // 同一个人的所有借款流水（借出 / 借入）
  function relatedTxs(account) {
    if (!account) return [];
    var name = norm(account.counterparty);
    return App.store.getState().transactions.filter(function (t) {
      if (t.type !== 'loan') return false;
      return (t.loanAccountId && t.loanAccountId === account.id) ||
        (!!name && norm(t.counterparty) === name);
    });
  }

  function sumRepaid(t) {
    return (t.repayments || []).reduce(function (s, r) {
      return s + Math.abs(Number(r.amount || 0));
    }, 0);
  }

  // 结算日期：记账页选了哪天就记到哪天，没填则按今天
  function repayDate(dateStr) {
    var s = norm(dateStr);
    return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : App.util.dateStr();
  }

  // 每次还款都生成一条「还款流水」（只是展示，不重复记资金账户余额）
  function repaymentFlow(day) {
    var loans = App.store.visible(function (t) { return t.type === 'loan'; }, 'transactions');
    var rows = [];
    loans.forEach(function (t) {
      (t.repayments || []).forEach(function (r) {
        var at = Number(r.at || 0);
        var date = r.date || (at ? App.util.dateStr(new Date(at)) : t.date);
        if (day && date !== day) return;
        rows.push({
          id: t.id + '-repay-' + (r.id || r.at),
          sourceTxId: t.id,
          type: 'loanRepay',
          loanDirection: t.loanDirection,
          counterparty: t.counterparty,
          amount: Math.abs(Number(r.amount || 0)),
          date: date,
          time: r.time || (at ? App.util.timeStr(new Date(at)) : (t.time || '')),
          accountId: t.accountId,
          ledgerId: t.ledgerId,
          note: r.note || '部分还款'
        });
      });
    });
    return rows;
  }

  // 一笔借款还剩多少没还（部分结算后逐次减少）
  function outstanding(t) {
    if (!t || t.type !== 'loan' || t.loanStatus === 'settled') return 0;
    return Math.max(0, Math.abs(Number(t.amount || 0)) - sumRepaid(t));
  }

  // 借款账户余额 = 未结清借出 - 未结清借入（只是镜像，不参与总资产）
  function balanceFor(account) {
    return relatedTxs(account).reduce(function (sum, t) {
      return sum + (t.loanDirection === 'lend' ? outstanding(t) : -outstanding(t));
    }, 0);
  }

  // 还款/撤还款时，把资金账户的钱反向记回（借出还钱→加回；借入还钱→扣掉）
  function moveMoney(t, amount, sign) {
    if (!amount) return Promise.resolve();
    var synthetic = Object.assign({}, t, { amount: amount });
    return App.balance.applyDelta(synthetic, sign);
  }

  // 部分结算：本次还多少，未结清金额就减多少
  function partialRepay(txId, amount, dateStr) {
    var t = App.store.getState().transactions.find(function (x) { return x.id === txId; });
    if (!t || t.type !== 'loan') return Promise.reject(new Error('找不到这笔借款'));
    var left = outstanding(t);
    amount = Math.round(Number(amount || 0));
    if (!(amount > 0)) return Promise.reject(new Error('请输入本次还款金额'));
    if (amount > left) return Promise.reject(new Error('本次还款不能超过未结清金额 ' + App.util.fmtMoney(left)));
    var now = Date.now();
    var item = { id: App.util.uid(), amount: amount, at: now,
      date: repayDate(dateStr), time: App.util.timeStr(new Date(now)), note: '部分还款' };
    var repayments = (t.repayments || []).concat([item]);
    var next = Object.assign({}, t, { repayments: repayments, updatedAt: now });
    if (sumRepaid(next) >= Math.abs(Number(t.amount || 0))) {
      next.loanStatus = 'settled';
      item.note = '结清还款';
    }
    return App.store.save('transactions', next)
      .then(function () { return moveMoney(t, amount, -1); })
      .then(function () { return recomputeAll(); })
      .then(function () { return next; });
  }

  // 已结清：不用填金额，一次还清剩余部分
  function fullRepay(txId, dateStr) {
    var t = App.store.getState().transactions.find(function (x) { return x.id === txId; });
    if (!t) return Promise.resolve(null);
    var left = outstanding(t);
    if (!left) return Promise.resolve(t);
    return partialRepay(txId, left, dateStr);
  }

  // 撤销最近一次结算：无论是否已全部结清，都退掉最后一笔还款流水
  function reopen(txId) {
    var t = App.store.getState().transactions.find(function (x) { return x.id === txId; });
    if (!t || t.type !== 'loan') return Promise.resolve(null);
    var list = (t.repayments || []).slice();
    var last = list.pop();
    if (!last) return Promise.resolve(t);
    var amount = Math.abs(Number(last.amount || 0));
    var next = Object.assign({}, t, { repayments: list, loanStatus: 'open', updatedAt: Date.now() });
    return App.store.save('transactions', next)
      .then(function () { return moveMoney(t, amount, 1); })
      .then(function () { return recomputeAll(); })
      .then(function () { return next; });
  }

  // 兼容原来的「点流水切换结清」入口
  function toggleStatus(txId, dateStr) {
    var t = App.store.getState().transactions.find(function (x) { return x.id === txId; });
    if (!t) return Promise.resolve(null);
    return t.loanStatus === 'settled' ? reopen(txId) : fullRepay(txId, dateStr);
  }

  // 记账页选「部分结算 / 已结清」时用：按对方借款账户的未结清借款依次处理
  function openTxsOf(accountId) {
    var acc = App.store.accountById(accountId);
    if (!acc) return [];
    return relatedTxs(acc).filter(function (t) { return outstanding(t) > 0; })
      .sort(function (a, b) { return (a.createdAt || 0) - (b.createdAt || 0); });
  }

  function repayAccount(accountId, amount, dateStr) {
    var left = Math.round(Number(amount || 0));
    var chain = openTxsOf(accountId).reduce(function (p, t) {
      return p.then(function () {
        if (left <= 0) return null;
        var pay = Math.min(left, outstanding(t));
        left -= pay;
        return partialRepay(t.id, pay, dateStr);
      });
    }, Promise.resolve());
    return chain.then(function () { return left; });
  }

  function settleAccount(accountId, dateStr) {
    return openTxsOf(accountId).reduce(function (p, t) {
      return p.then(function () { return fullRepay(t.id, dateStr); });
    }, Promise.resolve());
  }

  function recompute(accOrId) {
    var account = typeof accOrId === 'string' ? App.store.accountById(accOrId) : accOrId;
    if (!account || account.type !== 'loan') return Promise.resolve(null);
    var v = balanceFor(account);
    if (account.balance === v) return Promise.resolve(account);
    return App.store.save('accounts', Object.assign({}, account, { balance: v }));
  }

  function recomputeAll() {
    return loanAccounts().reduce(function (chain, a) {
      return chain.then(function () { return recompute(a); });
    }, Promise.resolve());
  }

  App.loans = { loanAccounts, findAccount, ensureAccount, relatedTxs, outstanding, sumRepaid,
    repaymentFlow, partialRepay, fullRepay, reopen, toggleStatus, openTxsOf, repayAccount, settleAccount,
    balanceFor, recompute, recomputeAll };
})(window.App = window.App || {});
