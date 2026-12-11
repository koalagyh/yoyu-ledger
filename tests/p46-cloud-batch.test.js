/**
 * P46 分批同步：账本很大时不能一次全推，也不能只拉一页就当作同步完成。
 *
 * 用假适配器模拟云端分页（每页 100 条）与 seq 分配，验证：
 * 1. 推送按 200 一批，不超云函数单次上限；
 * 2. 拉取遇到 hasMore 会继续翻页，不会只拿第一页就推进游标；
 * 3. 推送不会漏记录，自己的推送不会被回灌；
 * 4. 没有新改动时再同步是空操作。
 */
const assert = require('assert');
const { launchPersistent, makeProfile, fileUrl } = require('./helpers/browser');

(async () => {
  const ctx = await launchPersistent(makeProfile('p46-cloud-batch'));
  try {
    const page = await ctx.newPage({ viewport: { width: 480, height: 860 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(fileUrl('index.html'));
    await page.waitForFunction(() => window.__APP_READY__ === true);

    const out = await page.evaluate(async () => {
      App.cloud._reset();
      await App.cloud.logout();
      await App.db.clearAll();
      await App.store.load();

      const st = App.store.getState();
      const ledgerId = st.ledgers[0].id;
      const accountId = st.accounts[0].id;
      const now = Date.now();

      // 450 笔本地流水：足够触发 3 批以上推送
      const local = [];
      for (let i = 0; i < 450; i++) {
        local.push({
          id: 'local_' + i, ledgerId: ledgerId, type: 'expense', amount: 100 + i,
          categoryId: null, accountId: accountId, date: '2026-12-06',
          note: '本地' + i, createdAt: now, updatedAt: now,
          // 第一笔带凭证图片：图片是 Blob，不能进 JSON 同步
          photo: i === 0 ? new Blob(['fake-image'], { type: 'image/jpeg' }) : null
        });
      }
      await App.db.bulkPut({ transactions: local });
      await App.store.load();

      // 假云端：250 条历史数据 + 分页 + seq 分配
      let seq = 0;
      const log = [];
      const stats = { pushCalls: 0, maxBatch: 0, pullCalls: 0, pulledTotal: 0 };
      for (let i = 0; i < 250; i++) {
        seq += 1;
        log.push({
          store: 'transactions', recordId: 'remote_' + i, op: 'put',
          data: { id: 'remote_' + i, ledgerId: ledgerId, type: 'expense', amount: 500,
            categoryId: null, accountId: accountId, date: '2026-12-05', createdAt: 1, updatedAt: 1 },
          at: 1, seq: seq
        });
      }

      const fake = {
        name: 'fake', label: '测试云',
        register: async () => ({ accountId: 'acc_test', token: 'tok', phone: '13800138000' }),
        login: async () => ({ accountId: 'acc_test', token: 'tok', phone: '13800138000' }),
        requestCode: async () => ({ ok: true, devCode: '123456' }),
        bindPhone: async () => ({ ok: true, accountId: 'acc_test', phone: '13800138000' }),
        push: async (token, changes) => {
          stats.pushCalls += 1;
          stats.maxBatch = Math.max(stats.maxBatch, changes.length);
          const assigned = changes.map(c => {
            seq += 1;
            log.push({ store: c.store, recordId: c.recordId, op: c.op, data: c.data, at: c.at || 1, seq: seq });
            return { store: c.store, recordId: c.recordId, seq: seq };
          });
          return { seq: seq, assigned: assigned };
        },
        pull: async (token, since) => {
          stats.pullCalls += 1;
          const rest = log.filter(r => r.seq > (since || 0)).sort((a, b) => a.seq - b.seq);
          const page = rest.slice(0, 100);
          stats.pulledTotal += page.length;
          return {
            changes: page.map(r => ({ store: r.store, recordId: r.recordId, op: r.op, data: r.data, at: r.at, seq: r.seq })),
            seq: page.length ? page[page.length - 1].seq : (since || 0),
            hasMore: rest.length > page.length
          };
        }
      };

      App.cloud.useAdapter(fake);
      await App.cloud.register('13800138000', 'abc123', '123456');
      const res = await App.cloud.syncNow();

      const state = App.store.getState();
      const txIds = new Set(log.filter(r => r.store === 'transactions').map(r => r.recordId));
      const res2 = await App.cloud.syncNow();

      return {
        stats: stats,
        res: res,
        res2: res2,
        seq: seq,
        lastSeq: App.cloud.status().lastSeq,
        pending: App.cloud.status().pending,
        remoteInState: state.transactions.filter(t => /^remote_/.test(t.id)).length,
        localInState: state.transactions.filter(t => /^local_/.test(t.id)).length,
        pushedTxIds: txIds.size,
        photoStripped: !('photo' in (log.find(r => r.recordId === 'local_0') || { data: {} }).data),
        localPhotoKept: !!state.transactions.find(t => t.id === 'local_0').photo,
        ledgers: state.ledgers.length
      };
    });

    // 1) 推送分批，单批不超过 200
    assert.ok(out.stats.pushCalls >= 3, '450+ 条应分成多批推送，实际 ' + out.stats.pushCalls + ' 批');
    assert.ok(out.stats.maxBatch <= 200, '单批不应超过 200 条，实际 ' + out.stats.maxBatch);
    // 450 笔本地流水 + 账户/分类/设置等，但不应把刚拉下来的 250 条远端记录再回传
    assert.ok(out.res.pushed >= 450, '本地数据应全部推送：' + out.res.pushed);
    assert.ok(out.res.pushed < 700, '刚拉下来的远端记录不应立刻回传：' + out.res.pushed);

    // 2) 拉取翻页，不能只拉第一页
    assert.ok(out.stats.pullCalls >= 3, '分页数据应连续拉取，实际 ' + out.stats.pullCalls + ' 次');
    assert.strictEqual(out.remoteInState, 250, '远端 250 条应全部落到本地');
    assert.strictEqual(out.localInState, 450, '本地 450 条不能被远端覆盖掉');

    // 3) 不丢记录，自己的推送不回灌成重复
    assert.strictEqual(out.pushedTxIds, 700, '云端应有 450 本地 + 250 远端共 700 条流水，实际 ' + out.pushedTxIds);
    assert.strictEqual(out.ledgers, 1, '不应多出账本');
    assert.strictEqual(out.photoStripped, true, '凭证图片不应随 JSON 上传（Blob 会变成空对象）');
    assert.strictEqual(out.localPhotoKept, true, '本机的凭证图片应保留');

    // 4) 游标追平、队列清空、再同步是空操作
    assert.strictEqual(out.lastSeq, out.seq, '游标应追平云端最新 seq');
    assert.strictEqual(out.pending, 0, '同步后待推送队列应清空');
    assert.strictEqual(out.res2.pushed, 0, '没有新改动时再同步不应重复上传');

    assert.deepStrictEqual(errors, [], '不应有异常: ' + errors.join(','));
    await ctx.close();
    console.log('P46 分批同步测试通过');
    process.exit(0);
  } catch (e) {
    try { await ctx.close(); } catch (_) { }
    console.error('P46 失败:', e.stack || e.message);
    process.exit(1);
  }
})();
