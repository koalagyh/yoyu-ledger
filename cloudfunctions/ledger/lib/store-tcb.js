'use strict';

/**
 * 腾讯云开发（CloudBase）存储实现。接口与 store-memory.js 一致。
 *
 * 集合与索引（建库时按 README 建好，否则 where + orderBy 会报缺索引）：
 *   accounts   _id=accountId
 *   bindings   _id=bindingId  索引：phoneHash
 *   sessions   _id=tokenHash  索引：accountId
 *   codes      _id=codeId     索引：phoneHash + createdAt
 *   records    _id=accountId|store|recordId   索引：accountId + seq
 *   counters   _id=accountId
 *
 * 说明：seq 用「读-自增-再读」实现。同一账号并发推送极罕见（一个用户同时只在一台设备上操作），
 * 即使撞号也只影响排序，不会丢记录；真要严格串行可换 db.startTransaction。
 */

function createTcbStore(options) {
  const opts = options || {};
  const cloud = opts.cloud || require('@cloudbase/node-sdk');
  // SDK 4.x 仍导出 SYMBOL_CURRENT_ENV，但不同版本可能改名；
  // 取不到就交给 init 自己用「当前环境」，不至于因为一个常量报错起不来
  const currentEnv = cloud.SYMBOL_CURRENT_ENV || undefined;
  const app = opts.app || cloud.init({ env: opts.env || currentEnv });
  const db = app.database();
  const _ = db.command;

  function col(name) { return db.collection(name); }

  function first(res) {
    const list = (res && res.data) || [];
    return list.length ? list[0] : null;
  }

  async function getDoc(name, id) {
    try {
      const res = await col(name).doc(id).get();
      return first(res);
    } catch (e) {
      // 文档不存在时不同版本 SDK 行为不一致，统一当 null
      if (e && (e.code === 'DATABASE_DOCUMENT_NOT_EXIST' || /not exist/i.test(e.message || ''))) return null;
      throw e;
    }
  }

  function strip(doc) {
    if (!doc) return null;
    const out = Object.assign({}, doc);
    delete out._id;
    return out;
  }

  return {
    name: 'tcb',

    getAccount: async function (id) {
      const doc = await getDoc('accounts', id);
      if (!doc) return null;
      const out = strip(doc);
      out.id = doc._id;
      return out;
    },
    createAccount: async function (acc) {
      await col('accounts').doc(acc.id).set(strip(acc));
      return acc;
    },
    updateAccount: async function (id, patch) {
      await col('accounts').doc(id).update(patch);
      return this.getAccount(id);
    },

    getBindingByPhone: async function (hash) {
      const res = await col('bindings').where({ phoneHash: hash, revokedAt: null }).limit(1).get();
      const doc = first(res);
      if (!doc) return null;
      const out = strip(doc);
      out.id = doc._id;
      return out;
    },
    listBindings: async function (accountId) {
      const res = await col('bindings').where({ accountId: accountId }).limit(50).get();
      return ((res && res.data) || []).map(function (doc) {
        const out = strip(doc);
        out.id = doc._id;
        return out;
      });
    },
    createBinding: async function (b) {
      await col('bindings').doc(b.id).set(strip(b));
      return b;
    },
    updateBinding: async function (id, patch) {
      await col('bindings').doc(id).update(patch);
      return null;
    },

    createSession: async function (s) {
      await col('sessions').doc(s.id).set(strip(s));
      return s;
    },
    getSession: async function (id) {
      const doc = await getDoc('sessions', id);
      if (!doc) return null;
      const out = strip(doc);
      out.id = doc._id;
      return out;
    },
    deleteSession: async function (id) {
      try { await col('sessions').doc(id).remove(); } catch (e) { }
      return true;
    },
    deleteSessionsOf: async function (accountId) {
      try { await col('sessions').where({ accountId: accountId }).remove(); } catch (e) { }
      return true;
    },

    createCode: async function (c) {
      await col('codes').doc(c.id).set(strip(c));
      return c;
    },
    getLatestCode: async function (phoneHash, purpose) {
      const res = await col('codes')
        .where({ phoneHash: phoneHash, purpose: purpose })
        .orderBy('createdAt', 'desc')
        .limit(1)
        .get();
      const doc = first(res);
      if (!doc) return null;
      const out = strip(doc);
      out.id = doc._id;
      return out;
    },
    updateCode: async function (id, patch) {
      try { await col('codes').doc(id).update(patch); } catch (e) { }
      return null;
    },
    countCodesSince: async function (phoneHash, since) {
      const res = await col('codes').where({ phoneHash: phoneHash, createdAt: _.gte(since) }).count();
      return (res && res.total) || 0;
    },

    pushRecords: async function (accountId, changes) {
      let seq = await this.getSeq(accountId);
      const assigned = [];
      for (const c of changes) {
        seq += 1;
        const id = accountId + '|' + c.store + '|' + c.recordId;
        await col('records').doc(id).set({
          accountId: accountId,
          store: c.store,
          recordId: c.recordId,
          op: c.op,
          data: c.op === 'del' ? null : c.data,
          at: c.at || Date.now(),
          seq: seq
        });
        assigned.push({ store: c.store, recordId: c.recordId, seq: seq });
      }
      await col('counters').doc(accountId).set({ seq: seq });
      return { seq: seq, assigned: assigned };
    },
    pullRecords: async function (accountId, since, limit) {
      const max = limit || 500;
      const res = await col('records')
        .where({ accountId: accountId, seq: _.gt(since) })
        .orderBy('seq', 'asc')
        .limit(max + 1)
        .get();
      const list = ((res && res.data) || []).map(function (doc) {
        const out = strip(doc);
        out.id = doc._id;
        return out;
      });
      const page = list.slice(0, max);
      return {
        changes: page,
        seq: page.length ? page[page.length - 1].seq : since,
        hasMore: list.length > max
      };
    },
    getSeq: async function (accountId) {
      const doc = await getDoc('counters', accountId);
      return doc ? Number(doc.seq || 0) : 0;
    },
    purgeAccount: async function (accountId) {
      await col('accounts').doc(accountId).remove().catch(function () { });
      await col('counters').doc(accountId).remove().catch(function () { });
      await col('bindings').where({ accountId: accountId }).remove().catch(function () { });
      await col('sessions').where({ accountId: accountId }).remove().catch(function () { });
      await col('records').where({ accountId: accountId }).remove().catch(function () { });
      return true;
    }
  };
}

module.exports = { createTcbStore };
