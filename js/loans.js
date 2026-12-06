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

  function balanceFor(account) {
    return relatedTxs(account).reduce(function (sum, t) {
      if (t.loanStatus === 'settled') return sum;
      var v = Math.abs(Number(t.amount || 0));
      return sum + (t.loanDirection === 'lend' ? v : -v);
    }, 0);
  }

  // 借款账户余额 = 未结清借出 - 未结清借入（只是镜像，不参与总资产）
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

  function toggleStatus(txId) {
    var t = App.store.getState().transactions.find(function (x) { return x.id === txId; });
    if (!t || t.type !== 'loan') return Promise.resolve(null);
    var next = Object.assign({}, t, {
      loanStatus: t.loanStatus === 'settled' ? 'open' : 'settled',
      updatedAt: Date.now()
    });
    return App.store.save('transactions', next)
      // 结清＝对方还钱：把当初资金账户的变动反向记回；恢复未结清则再扣回去
      .then(function () { return App.balance.applyDelta(next, next.loanStatus === 'settled' ? -1 : 1); })
      .then(function () { return recomputeAll(); })
      .then(function () { return next; });
  }

  App.loans = { loanAccounts, findAccount, ensureAccount, relatedTxs, balanceFor,
    recompute, recomputeAll, toggleStatus };
})(window.App = window.App || {});
