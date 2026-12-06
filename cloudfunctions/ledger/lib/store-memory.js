'use strict';

/**
 * 内存存储：接口与 store-tcb.js 完全一致。
 * 用途有两个：
 * 1. 单元测试（p45）不用连真云环境就能把注册/登录/换绑/同步跑通；
 * 2. 本地 `node dev-server.js` 起一个假云端调前端。
 * 进程退出数据即丢，绝不能用在上线环境。
 */

function clone(v) {
  return v == null ? v : JSON.parse(JSON.stringify(v));
}

function createMemoryStore() {
  const tables = {
    accounts: new Map(),
    bindings: new Map(),
    sessions: new Map(),
    codes: new Map(),
    records: new Map(),
    counters: new Map()
  };

  function recordKey(accountId, store, recordId) {
    return accountId + '|' + store + '|' + recordId;
  }

  return {
    name: 'memory',

    /* 账号 */
    getAccount: function (id) {
      return Promise.resolve(clone(tables.accounts.get(id) || null));
    },
    createAccount: function (acc) {
      tables.accounts.set(acc.id, clone(acc));
      return Promise.resolve(clone(acc));
    },
    updateAccount: function (id, patch) {
      const cur = tables.accounts.get(id);
      if (!cur) return Promise.resolve(null);
      const next = Object.assign({}, cur, patch);
      tables.accounts.set(id, next);
      return Promise.resolve(clone(next));
    },

    /* 手机号绑定 */
    getBindingByPhone: function (hash) {
      for (const b of tables.bindings.values()) {
        if (b.phoneHash === hash && !b.revokedAt) return Promise.resolve(clone(b));
      }
      return Promise.resolve(null);
    },
    listBindings: function (accountId) {
      const list = [];
      for (const b of tables.bindings.values()) {
        if (b.accountId === accountId) list.push(clone(b));
      }
      return Promise.resolve(list);
    },
    createBinding: function (b) {
      tables.bindings.set(b.id, clone(b));
      return Promise.resolve(clone(b));
    },
    updateBinding: function (id, patch) {
      const cur = tables.bindings.get(id);
      if (!cur) return Promise.resolve(null);
      const next = Object.assign({}, cur, patch);
      tables.bindings.set(id, next);
      return Promise.resolve(clone(next));
    },

    /* 会话 */
    createSession: function (s) {
      tables.sessions.set(s.id, clone(s));
      return Promise.resolve(clone(s));
    },
    getSession: function (id) {
      return Promise.resolve(clone(tables.sessions.get(id) || null));
    },
    deleteSession: function (id) {
      tables.sessions.delete(id);
      return Promise.resolve(true);
    },
    deleteSessionsOf: function (accountId) {
      for (const [k, v] of Array.from(tables.sessions.entries())) {
        if (v.accountId === accountId) tables.sessions.delete(k);
      }
      return Promise.resolve(true);
    },

    /* 验证码 */
    createCode: function (c) {
      tables.codes.set(c.id, clone(c));
      return Promise.resolve(clone(c));
    },
    getLatestCode: function (phoneHash, purpose) {
      let best = null;
      for (const c of tables.codes.values()) {
        if (c.phoneHash !== phoneHash || c.purpose !== purpose) continue;
        if (!best || c.createdAt > best.createdAt) best = c;
      }
      return Promise.resolve(clone(best));
    },
    updateCode: function (id, patch) {
      const cur = tables.codes.get(id);
      if (!cur) return Promise.resolve(null);
      const next = Object.assign({}, cur, patch);
      tables.codes.set(id, next);
      return Promise.resolve(clone(next));
    },
    countCodesSince: function (phoneHash, since) {
      let n = 0;
      for (const c of tables.codes.values()) {
        if (c.phoneHash === phoneHash && c.createdAt >= since) n += 1;
      }
      return Promise.resolve(n);
    },

    /* 数据记录 */
    pushRecords: function (accountId, changes) {
      const counter = tables.counters.get(accountId) || { seq: 0 };
      const assigned = [];
      changes.forEach(function (c) {
        counter.seq += 1;
        const rec = {
          accountId: accountId,
          store: c.store,
          recordId: c.recordId,
          op: c.op,
          data: c.op === 'del' ? null : clone(c.data || null),
          at: c.at || Date.now(),
          seq: counter.seq
        };
        tables.records.set(recordKey(accountId, c.store, c.recordId), rec);
        assigned.push({ store: c.store, recordId: c.recordId, seq: rec.seq });
      });
      tables.counters.set(accountId, counter);
      return Promise.resolve({ seq: counter.seq, assigned: assigned });
    },
    pullRecords: function (accountId, since, limit) {
      const max = limit || 500;
      const list = [];
      for (const rec of tables.records.values()) {
        if (rec.accountId !== accountId || rec.seq <= since) continue;
        list.push(clone(rec));
      }
      list.sort(function (a, b) { return a.seq - b.seq; });
      const page = list.slice(0, max);
      return Promise.resolve({
        changes: page,
        seq: page.length ? page[page.length - 1].seq : since,
        hasMore: list.length > page.length
      });
    },
    getSeq: function (accountId) {
      const counter = tables.counters.get(accountId);
      return Promise.resolve(counter ? counter.seq : 0);
    },
    purgeAccount: function (accountId) {
      tables.accounts.delete(accountId);
      tables.counters.delete(accountId);
      for (const [k, v] of Array.from(tables.bindings.entries())) {
        if (v.accountId === accountId) tables.bindings.delete(k);
      }
      for (const [k, v] of Array.from(tables.sessions.entries())) {
        if (v.accountId === accountId) tables.sessions.delete(k);
      }
      for (const [k, v] of Array.from(tables.records.entries())) {
        if (v.accountId === accountId) tables.records.delete(k);
      }
      return Promise.resolve(true);
    },

    /* 仅测试用：直接看库里存了什么，用来断言没存明文手机号/密码 */
    _dump: function () {
      return {
        accounts: Array.from(tables.accounts.values()).map(clone),
        bindings: Array.from(tables.bindings.values()).map(clone),
        codes: Array.from(tables.codes.values()).map(clone),
        records: Array.from(tables.records.values()).map(clone)
      };
    }
  };
}

module.exports = { createMemoryStore };
