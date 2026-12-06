(function (App) {
  'use strict';

  var state = {
    ledgers: [], accounts: [], categories: [], transactions: [],
    recurringRules: [], exchangeRates: [], settings: null, adjustments: [],
    budgets: [], autoDrafts: []
  };
  var listeners = [];

  function getState() { return state; }

  function notify() { listeners.forEach(function (fn) { fn(state); }); }
  function onChange(fn) { listeners.push(fn); return function () { listeners = listeners.filter(function (f) { return f !== fn; }); }; }

  function load() {
    var names = App.db.STORES;
    return Promise.all(names.map(function (n) { return App.db.getAll(n); })).then(function (arrays) {
      names.forEach(function (n, i) { state[n] = n === 'settings' ? (arrays[i][0] || null) : arrays[i]; });
      // 主键是 UUID，读出来是按字符串排序的；账本按创建时间排，保证「我的账本」在最前
      state.ledgers.sort(function (a, b) { return (a.createdAt || 0) - (b.createdAt || 0); });
      state.accounts.sort(function (a, b) { return (a.sort || 0) - (b.sort || 0); });
      if (!state.ledgers.length) return seed();
      if (!state.settings) state.settings = App.model.createDefaultSettings(state.ledgers[0].id);
      return ensureLoanType().then(function () { return migrateLiabilitySign(); }).then(function () { return state; });
    });
  }

  // 老账本升级：确保「借款」账户类型存在（借款流水按对方姓名自动建账户要用）
  function ensureLoanType() {
    var list = ((state.settings && state.settings.accountTypes) || App.model.ACCOUNT_TYPES).slice();
    if (list.some(function (t) { return t.id === 'loan'; })) return Promise.resolve();
    list.push({ id: 'loan', name: '借款' });
    return saveSettings({ accountTypes: list });
  }

  // 旧数据里负债账户余额存的是正数，统一改成负数（只执行一次）
  function migrateLiabilitySign() {
    if (!state.settings || state.settings.liabilitySignV2) return Promise.resolve();
    var fixes = state.accounts.filter(function (a) {
      return a.type === 'liability' && Number(a.balance) > 0;
    }).map(function (a) { return Object.assign({}, a, { balance: -Math.abs(a.balance) }); });
    var p = fixes.length ? App.db.bulkPut({ accounts: fixes }) : Promise.resolve();
    return p.then(function () {
      fixes.forEach(function (f) {
        var i = state.accounts.findIndex(function (a) { return a.id === f.id; });
        if (i >= 0) state.accounts[i] = f;
      });
      return saveSettings({ liabilitySignV2: true });
    });
  }

  function seed() {
    var ledger = App.model.createDefaultLedger();
    var data = {
      ledgers: [ledger],
      accounts: App.model.createDefaultAccounts(ledger.id),
      categories: App.model.createDefaultCategories(ledger.id),
      transactions: [],
      recurringRules: [],
      exchangeRates: App.model.createDefaultRates(),
      settings: [App.model.createDefaultSettings(ledger.id)],
      adjustments: [],
      budgets: [],
      autoDrafts: []
    };
    return App.db.bulkPut(data).then(function () {
      Object.keys(data).forEach(function (k) { state[k] = k === 'settings' ? data[k][0] : data[k]; });
      return state;
    });
  }

  function save(storeName, obj) {
    return App.db.put(storeName, obj).then(function () {
      var idx = state[storeName].findIndex(function (o) { return o.id === obj.id; });
      if (idx >= 0) state[storeName][idx] = obj; else state[storeName].push(obj);
      notify();
      return obj;
    });
  }

  function saveSettings(patch) {
    var next = Object.assign({}, state.settings, patch);
    return App.db.put('settings', next).then(function () { state.settings = next; notify(); return next; });
  }

  function remove(storeName, id) {
    return App.db.del(storeName, id).then(function () {
      state[storeName] = state[storeName].filter(function (o) { return o.id !== id; });
      notify();
    });
  }

  function getVisibleLedgerIds() {
    if (!state.settings) return [];
    if (state.settings.viewMode === 'merged') {
      var sel = state.settings.selectedLedgerIds;
      if (sel && sel.length) return sel;
      return [state.settings.activeLedgerId];
    }
    return [state.settings.activeLedgerId];
  }

  function visible(filterFn, storeName) {
    var ids = getVisibleLedgerIds();
    return state[storeName].filter(function (o) {
      return ids.indexOf(o.ledgerId) >= 0 && (!filterFn || filterFn(o));
    });
  }

  function rateOf(currency) {
    var r = state.exchangeRates.find(function (x) { return x.currency === currency; });
    return r ? r.rateToCNY : 1;
  }

  function accountById(id) { return state.accounts.find(function (a) { return a.id === id; }); }
  function categoryById(id) { return state.categories.find(function (c) { return c.id === id; }); }

  function accountTypes() {
    var list = (state.settings && state.settings.accountTypes) || App.model.ACCOUNT_TYPES;
    return list.slice();
  }

  function saveAccountTypes(list) {
    return saveSettings({ accountTypes: list });
  }

  function resetForTest() {
    state.ledgers = []; state.accounts = []; state.categories = []; state.transactions = [];
    state.recurringRules = []; state.exchangeRates = []; state.settings = null; state.adjustments = [];
    state.budgets = []; state.autoDrafts = [];
    listeners = [];
  }

  App.store = { getState, onChange, load, seed, save, saveSettings, remove,
    getVisibleLedgerIds, visible, rateOf, accountById, categoryById, accountTypes, saveAccountTypes, resetForTest };
})(window.App = window.App || {});
