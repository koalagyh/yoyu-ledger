(function (App) {
  'use strict';

  var state = {
    ledgers: [], accounts: [], categories: [], transactions: [],
    recurringRules: [], exchangeRates: [], settings: null, adjustments: [],
    budgets: [], autoDrafts: [], billImports: []
  };
  var listeners = [];

  // 同步变更队列：每个记录只保留最新一条（最终状态同步，不做操作重放）
  var changeMap = {};
  // 应用远端数据时置为 true，避免把「拉下来的数据」又当成本地改动推回去
  var suppressChanges = false;

  function getState() { return state; }

  function notify() { listeners.forEach(function (fn) { fn(state); }); }
  function onChange(fn) { listeners.push(fn); return function () { listeners = listeners.filter(function (f) { return f !== fn; }); }; }

  function changeKey(store, recordId) { return store + '|' + recordId; }

  function loadChanges() {
    return App.db.getAll('changes').then(function (list) {
      changeMap = {};
      list.forEach(function (c) { changeMap[changeKey(c.store, c.recordId)] = c; });
    });
  }

  function recordChange(storeName, recordId, op, data) {
    if (suppressChanges) return Promise.resolve(null);
    var key = changeKey(storeName, recordId);
    var prev = changeMap[key];
    var c = {
      id: prev ? prev.id : App.util.uid(),
      store: storeName,
      recordId: recordId,
      op: op,
      at: Date.now(),
      data: op === 'del' ? null : data
    };
    changeMap[key] = c;
    return App.db.put('changes', c).then(function () { return c; });
  }

  function pendingChanges() {
    return Object.keys(changeMap).map(function (k) { return changeMap[k]; });
  }

  // 只清掉「推送期间没有再改过」的条目，否则可能丢掉用户刚做的修改
  function clearPushed(pushed) {
    var tasks = [];
    (pushed || []).forEach(function (p) {
      var key = changeKey(p.store, p.recordId);
      var cur = changeMap[key];
      if (cur && cur.id === p.id && cur.at === p.at) {
        delete changeMap[key];
        tasks.push(App.db.del('changes', cur.id));
      }
    });
    return Promise.all(tasks);
  }

  function clearAllChanges() {
    changeMap = {};
    return App.db.getAll('changes').then(function (list) {
      return Promise.all(list.map(function (c) { return App.db.del('changes', c.id); }));
    });
  }

  // 把远端变更写进本地：同一记录以 updatedAt 较新的为准（LWW）
  // force=true 用于「空壳设备首次登录」，本地没有要保护的数据，云端一律覆盖
  function applyRemote(items, opts) {
    var force = !!(opts && opts.force);
    var puts = {};
    var dels = [];
    (items || []).forEach(function (c) {
      if (!c || !c.store) return;
      if (c.op === 'del') { dels.push(c); return; }
      if (!c.data) return;
      var rec = c.data;
      if (!force && rec.id && rec.updatedAt) {
        var cur = c.store === 'settings'
          ? state.settings
          : (state[c.store] || []).find(function (x) { return x.id === rec.id; });
        // 本地这份更新，就不被远端覆盖
        if (cur && (cur.updatedAt || 0) > (rec.updatedAt || 0)) return;
      }
      (puts[c.store] = puts[c.store] || []).push(rec);
    });
    suppressChanges = true;
    var p = Object.keys(puts).length ? App.db.bulkPut(puts) : Promise.resolve();
    return p.then(function () {
      return dels.reduce(function (chain, c) {
        return chain.then(function () { return App.db.del(c.store, c.recordId); });
      }, Promise.resolve());
    }).then(function () {
      suppressChanges = false;
      return load({ noSeed: true });
    }).then(function (s) {
      // 云端也没有数据时，补一份默认账本，避免界面空转
      if (!s.ledgers.length) return seed();
      return s;
    }).then(function (s) {
      notify();
      return s;
    }).catch(function (e) {
      suppressChanges = false;
      throw e;
    });
  }

  function load(opts) {
    var names = App.db.STORES;
    return Promise.all(names.map(function (n) { return App.db.getAll(n); })).then(function (arrays) {
      names.forEach(function (n, i) { state[n] = n === 'settings' ? (arrays[i][0] || null) : arrays[i]; });
      // 主键是 UUID，读出来是按字符串排序的；账本按创建时间排，保证「我的账本」在最前
      state.ledgers.sort(function (a, b) { return (a.createdAt || 0) - (b.createdAt || 0); });
      state.accounts.sort(function (a, b) { return (a.sort || 0) - (b.sort || 0); });
      // 从云端拉数据时不能顺手 seed，否则空壳设备会多出一本默认账本
      if (!state.ledgers.length) {
        if (opts && opts.noSeed) return null;
        return seed();
      }
      if (!state.settings) state.settings = App.model.createDefaultSettings(state.ledgers[0].id);
      return ensureLoanType().then(function () { return migrateLiabilitySign(); });
    }).then(function () {
      return loadChanges();
    }).then(function () { return state; });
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
      autoDrafts: [],
      billImports: []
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
      return recordChange(storeName, obj.id, 'put', obj);
    }).then(function () { return obj; });
  }

  // 批量写：账单导入一次上千笔，逐条 save 会开上千次事务，慢到能看见卡顿
  function recordChanges(storeName, list) {
    if (suppressChanges || !list.length) return Promise.resolve([]);
    var now = Date.now();
    var changes = list.map(function (obj) {
      var key = changeKey(storeName, obj.id);
      var prev = changeMap[key];
      return {
        id: prev ? prev.id : App.util.uid(),
        store: storeName, recordId: obj.id, op: 'put', at: now, data: obj
      };
    });
    changes.forEach(function (c) { changeMap[changeKey(c.store, c.recordId)] = c; });
    return App.db.bulkPut({ changes: changes }).then(function () { return changes; });
  }

  // 批量删除也要进同步队列，否则另一端会把删掉的流水又拉回来
  function recordDeletes(storeName, ids) {
    if (suppressChanges || !ids.length) return Promise.resolve([]);
    var now = Date.now();
    var changes = ids.map(function (id) {
      var prev = changeMap[changeKey(storeName, id)];
      return {
        id: prev ? prev.id : App.util.uid(),
        store: storeName, recordId: id, op: 'del', at: now, data: null
      };
    });
    changes.forEach(function (c) { changeMap[changeKey(c.store, c.recordId)] = c; });
    return App.db.bulkPut({ changes: changes }).then(function () { return changes; });
  }

  function saveMany(storeName, list) {
    list = (list || []).filter(Boolean);
    if (!list.length) return Promise.resolve([]);
    var payload = {};
    payload[storeName] = list;
    return App.db.bulkPut(payload).then(function () {
      list.forEach(function (obj) {
        var idx = state[storeName].findIndex(function (o) { return o.id === obj.id; });
        if (idx >= 0) state[storeName][idx] = obj; else state[storeName].push(obj);
      });
      notify();
      return recordChanges(storeName, list);
    }).then(function () { return list; });
  }

  function saveSettings(patch) {
    var next = Object.assign({}, state.settings, patch, { updatedAt: Date.now() });
    return App.db.put('settings', next).then(function () {
      state.settings = next; notify();
      return recordChange('settings', 'settings', 'put', next);
    }).then(function () { return next; });
  }

  function remove(storeName, id) {
    return App.db.del(storeName, id).then(function () {
      state[storeName] = state[storeName].filter(function (o) { return o.id !== id; });
      notify();
      return recordChange(storeName, id, 'del');
    });
  }

  function removeMany(storeName, ids) {
    ids = (ids || []).filter(Boolean);
    if (!ids.length) return Promise.resolve(0);
    return App.db.bulkDel(storeName, ids).then(function () {
      var gone = {};
      ids.forEach(function (id) { gone[id] = true; });
      state[storeName] = state[storeName].filter(function (o) { return !gone[o.id]; });
      notify();
      return recordDeletes(storeName, ids);
    }).then(function () { return ids.length; });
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
    state.budgets = []; state.autoDrafts = []; state.billImports = [];
    listeners = [];
  }

  App.store = { getState, onChange, load, seed, save, saveMany, saveSettings, remove, removeMany,
    getVisibleLedgerIds, visible, rateOf, accountById, categoryById, accountTypes, saveAccountTypes, resetForTest,
    recordChange, recordChanges, recordDeletes, pendingChanges, clearPushed, clearAllChanges, applyRemote };
})(window.App = window.App || {});
