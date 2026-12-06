(function (App) {
  'use strict';

  var state = {
    ledgers: [], accounts: [], categories: [], transactions: [],
    recurringRules: [], exchangeRates: [], settings: null, adjustments: []
  };
  var listeners = [];

  function getState() { return state; }

  function notify() { listeners.forEach(function (fn) { fn(state); }); }
  function onChange(fn) { listeners.push(fn); return function () { listeners = listeners.filter(function (f) { return f !== fn; }); }; }

  function load() {
    var names = App.db.STORES;
    return Promise.all(names.map(function (n) { return App.db.getAll(n); })).then(function (arrays) {
      names.forEach(function (n, i) { state[n] = n === 'settings' ? (arrays[i][0] || null) : arrays[i]; });
      if (!state.ledgers.length) return seed();
      if (!state.settings) state.settings = App.model.createDefaultSettings(state.ledgers[0].id);
      return state;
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
      adjustments: []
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
    if (state.settings.viewMode === 'merged') return state.ledgers.map(function (l) { return l.id; });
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

  function resetForTest() {
    state.ledgers = []; state.accounts = []; state.categories = []; state.transactions = [];
    state.recurringRules = []; state.exchangeRates = []; state.settings = null; state.adjustments = [];
    listeners = [];
  }

  App.store = { getState, onChange, load, seed, save, saveSettings, remove,
    getVisibleLedgerIds, visible, rateOf, accountById, categoryById, resetForTest };
})(window.App = window.App || {});
