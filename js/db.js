(function (App) {
  'use strict';

  var DB_NAME = 'ledger-app';
  // v2：预算、自动记账草稿；v3：同步变更队列；v4：账单导入批次
  // onupgradeneeded 只补新仓库，旧数据原样保留
  var DB_VERSION = 4;
  var STORES = ['ledgers', 'accounts', 'categories', 'transactions', 'recurringRules', 'exchangeRates', 'settings', 'adjustments', 'budgets', 'autoDrafts', 'billImports'];
  // 同步用的变更队列，不属于业务数据，不进 store.state，也不进备份
  var EXTRA_STORES = ['changes'];
  var ALL_STORES = STORES.concat(EXTRA_STORES);
  var LS_PREFIX = 'ledger-app:';

  var backendPromise = null;
  var backendKind = 'pending'; // pending | idb | local | memory

  /* ---------------- 环境探测 ---------------- */

  function probeIndexedDB() {
    return new Promise(function (resolve) {
      var settled = false;
      function finish(ok) { if (!settled) { settled = true; resolve(ok); } }
      try {
        if (!window.indexedDB) return finish(false);
        var req = indexedDB.open(DB_NAME + '-probe', 1);
        req.onupgradeneeded = function () { };
        req.onsuccess = function () {
          try { req.result.close(); indexedDB.deleteDatabase(DB_NAME + '-probe'); } catch (e) { }
          finish(true);
        };
        req.onerror = function () { finish(false); };
        req.onblocked = function () { finish(false); };
        setTimeout(function () { finish(false); }, 1500);
      } catch (e) {
        // 沙箱 iframe 里 open() 会同步抛 SecurityError
        finish(false);
      }
    });
  }

  function probeLocalStorage() {
    try {
      var k = '__ledger_probe__';
      localStorage.setItem(k, '1');
      var v = localStorage.getItem(k);
      localStorage.removeItem(k);
      return v === '1';
    } catch (e) { return false; }
  }

  /* ---------------- IndexedDB 后端 ---------------- */

  function idbBackend() {
    var dbp = null;
    function openDb() {
      if (dbp) return dbp;
      dbp = new Promise(function (resolve, reject) {
        var req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = function () {
          var db = req.result;
          ALL_STORES.forEach(function (name) {
            if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, { keyPath: 'id' });
          });
        };
        req.onsuccess = function () { resolve(req.result); };
        req.onerror = function () { reject(req.error || new Error('IndexedDB 打开失败')); };
        req.onblocked = function () { reject(new Error('IndexedDB 被其他窗口占用')); };
      });
      return dbp;
    }

    return openDb().then(function (db) {
      return {
        kind: 'idb',
        getAll: function (store) {
          return new Promise(function (resolve, reject) {
            var t = db.transaction(store, 'readonly');
            var r = t.objectStore(store).getAll();
            r.onsuccess = function () { resolve(r.result || []); };
            r.onerror = function () { reject(r.error); };
          });
        },
        put: function (store, obj) {
          return new Promise(function (resolve, reject) {
            var t = db.transaction(store, 'readwrite');
            t.objectStore(store).put(obj);
            t.oncomplete = function () { resolve(obj); };
            t.onerror = function () { reject(t.error); };
          });
        },
        bulkPut: function (itemsByStore) {
          var names = Object.keys(itemsByStore);
          return new Promise(function (resolve, reject) {
            var t = db.transaction(names, 'readwrite');
            names.forEach(function (name) {
              var s = t.objectStore(name);
              (itemsByStore[name] || []).forEach(function (obj) { s.put(obj); });
            });
            t.oncomplete = function () { resolve(true); };
            t.onerror = function () { reject(t.error); };
          });
        },
        del: function (store, id) {
          return new Promise(function (resolve, reject) {
            var t = db.transaction(store, 'readwrite');
            t.objectStore(store).delete(id);
            t.oncomplete = function () { resolve(id); };
            t.onerror = function () { reject(t.error); };
          });
        },
        // 删除一整批导入流水时，逐条 del 会开上千个事务，必须放在同一个事务里
        bulkDel: function (store, ids) {
          return new Promise(function (resolve, reject) {
            var t = db.transaction(store, 'readwrite');
            var s = t.objectStore(store);
            (ids || []).forEach(function (id) { s.delete(id); });
            t.oncomplete = function () { resolve((ids || []).length); };
            t.onerror = function () { reject(t.error); };
          });
        },
        clearAll: function () {
          return new Promise(function (resolve, reject) {
            var t = db.transaction(ALL_STORES, 'readwrite');
            ALL_STORES.forEach(function (s) { t.objectStore(s).clear(); });
            t.oncomplete = function () { resolve(true); };
            t.onerror = function () { reject(t.error); };
          });
        }
      };
    });
  }

  /* ---------------- localStorage 后端 ---------------- */

  function localBackend() {
    function readStore(name) {
      try {
        var raw = localStorage.getItem(LS_PREFIX + name);
        if (!raw) return {};
        var o = JSON.parse(raw);
        return (o && typeof o === 'object') ? o : {};
      } catch (e) { return {}; }
    }
    function writeStore(name, map) {
      try {
        localStorage.setItem(LS_PREFIX + name, JSON.stringify(map));
      } catch (e) {
        throw new Error('本地存储空间不足，请导出备份后清理数据');
      }
    }
    return {
      kind: 'local',
      getAll: function (store) {
        var map = readStore(store);
        return Promise.resolve(Object.keys(map).map(function (k) { return map[k]; }));
      },
      put: function (store, obj) {
        var map = readStore(store);
        map[obj.id] = obj;
        writeStore(store, map);
        return Promise.resolve(obj);
      },
      bulkPut: function (itemsByStore) {
        Object.keys(itemsByStore).forEach(function (name) {
          var map = readStore(name);
          (itemsByStore[name] || []).forEach(function (obj) { map[obj.id] = obj; });
          writeStore(name, map);
        });
        return Promise.resolve(true);
      },
      del: function (store, id) {
        var map = readStore(store);
        delete map[id];
        writeStore(store, map);
        return Promise.resolve(id);
      },
      bulkDel: function (store, ids) {
        var map = readStore(store);
        (ids || []).forEach(function (id) { delete map[id]; });
        writeStore(store, map);
        return Promise.resolve((ids || []).length);
      },
      clearAll: function () {
        ALL_STORES.forEach(function (name) { writeStore(name, {}); });
        return Promise.resolve(true);
      }
    };
  }

  /* ---------------- 内存后端（最后的兜底） ---------------- */

  function memoryBackend() {
    var mem = {};
    ALL_STORES.forEach(function (n) { mem[n] = {}; });
    return {
      kind: 'memory',
      getAll: function (store) {
        return Promise.resolve(Object.keys(mem[store] || {}).map(function (k) { return mem[store][k]; }));
      },
      put: function (store, obj) {
        mem[store] = mem[store] || {};
        mem[store][obj.id] = obj;
        return Promise.resolve(obj);
      },
      bulkPut: function (itemsByStore) {
        Object.keys(itemsByStore).forEach(function (name) {
          mem[name] = mem[name] || {};
          (itemsByStore[name] || []).forEach(function (obj) { mem[name][obj.id] = obj; });
        });
        return Promise.resolve(true);
      },
      del: function (store, id) {
        if (mem[store]) delete mem[store][id];
        return Promise.resolve(id);
      },
      bulkDel: function (store, ids) {
        (ids || []).forEach(function (id) { if (mem[store]) delete mem[store][id]; });
        return Promise.resolve((ids || []).length);
      },
      clearAll: function () {
        STORES.forEach(function (n) { mem[n] = {}; });
        return Promise.resolve(true);
      }
    };
  }

  /* ---------------- 选择后端 ---------------- */

  function resolveBackend() {
    if (backendPromise) return backendPromise;
    backendPromise = probeIndexedDB().then(function (ok) {
      if (!ok) return null;
      return idbBackend().then(null, function () { return null; });
    }).then(function (b) {
      if (b) { backendKind = 'idb'; return b; }
      if (probeLocalStorage()) { backendKind = 'local'; return localBackend(); }
      backendKind = 'memory'; return memoryBackend();
    });
    return backendPromise;
  }

  function call(method) {
    var args = Array.prototype.slice.call(arguments, 1);
    return resolveBackend().then(function (b) { return b[method].apply(b, args); });
  }

  App.db = {
    STORES: STORES,
    kind: function () { return backendKind; },
    ready: function () { return resolveBackend().then(function (b) { return b.kind; }); },
    open: resolveBackend,
    getAll: function (s) { return call('getAll', s); },
    put: function (s, o) { return call('put', s, o); },
    bulkPut: function (m) { return call('bulkPut', m); },
    del: function (s, id) { return call('del', s, id); },
    bulkDel: function (s, ids) { return call('bulkDel', s, ids); },
    clearAll: function () { return call('clearAll'); },
    _reset: function () { backendPromise = null; backendKind = 'pending'; }
  };
})(window.App = window.App || {});
