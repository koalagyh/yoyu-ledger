/**
 * v2 数据底座：预算、自动记账草稿、自动入账设置；旧 v1 备份仍能恢复。
 */
const assert = require('assert');
const { launchPersistent, makeProfile, fileUrl } = require('./helpers/browser');

(async () => {
  const profile = makeProfile('p33-v2-data');
  const ctx = await launchPersistent(profile);
  try {
    const page = await ctx.newPage({ viewport: { width: 480, height: 860 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(fileUrl('index.html'));
    await page.waitForFunction(() => window.__APP_READY__ === true);

    const base = await page.evaluate(async () => {
      const s = App.store.getState();
      const acc = s.accounts[0];
      const cat = s.categories.find(c => c.kind === 'expense' && !c.parentId);
      await App.store.save('budgets', {
        id: 'budget-test', ledgerId: s.ledgers[0].id, month: App.util.dateStr().slice(0, 7),
        categoryId: null, amount: 300000, createdAt: Date.now()
      });
      await App.store.save('autoDrafts', {
        id: 'draft-test', ledgerId: s.ledgers[0].id, source: 'wechat', raw: '微信支付 ￥38.00',
        amount: 3800, type: 'expense', merchant: '测试商户', accountId: acc.id, categoryId: cat.id,
        date: App.util.dateStr(), time: '12:00', status: 'pending', auto: true, createdAt: Date.now()
      });
      return {
        stores: App.db.STORES,
        budgets: s.budgets.length,
        drafts: s.autoDrafts.length,
        settings: s.settings,
        version: App.backup.VERSION
      };
    });
    assert.ok(base.stores.includes('budgets') && base.stores.includes('autoDrafts'), 'v2 应有预算和自动草稿仓库');
    assert.ok(base.stores.includes('billImports'), 'v4 应有账单导入批次仓库');
    assert.strictEqual(base.budgets, 1, '预算应写入内存状态');
    assert.strictEqual(base.drafts, 1, '自动草稿应写入内存状态');
    assert.strictEqual(base.settings.autoImportEnabled, true, '默认开启自动记账');
    assert.deepStrictEqual(base.settings.autoImportAccounts, {}, '默认未映射微信/支付宝账户');
    assert.strictEqual(base.version, 3, '备份版本应升到 3（新增账单导入批次）');

    // 刷新后新仓库的数据仍在
    await page.reload();
    await page.waitForFunction(() => window.__APP_READY__ === true);
    const persisted = await page.evaluate(() => ({
      budget: App.store.getState().budgets.find(b => b.id === 'budget-test'),
      draft: App.store.getState().autoDrafts.find(d => d.id === 'draft-test')
    }));
    assert.ok(persisted.budget && persisted.budget.amount === 300000, '预算刷新后应保留');
    assert.ok(persisted.draft && persisted.draft.raw.includes('微信支付'), '自动草稿刷新后应保留');

    // 新备份包含新仓库；v1 旧备份缺这两个字段也能通过校验/恢复
    const backup = await page.evaluate(() => {
      const payload = App.backup.exportData();
      const old = JSON.parse(JSON.stringify(payload));
      old.version = 1;
      delete old.budgets;
      delete old.autoDrafts;
      delete old.billImports;
      let oldOk = true, err = '';
      try { App.backup.validate(old); } catch (e) { oldOk = false; err = e.message; }
      return { version: payload.version, hasBudgets: Array.isArray(payload.budgets), hasDrafts: Array.isArray(payload.autoDrafts), oldOk, err };
    });
    assert.strictEqual(backup.version, 3);
    assert.ok(backup.hasBudgets && backup.hasDrafts, 'v2 备份应包含预算和自动草稿');
    assert.strictEqual(backup.oldOk, true, 'v1 旧备份应兼容，实际：' + backup.err);

    const restoredOld = await page.evaluate(async () => {
      const payload = App.backup.exportData();
      payload.version = 1;
      delete payload.budgets;
      delete payload.autoDrafts;
      await App.backup.restore(payload);
      return {
        budgets: App.store.getState().budgets.length,
        drafts: App.store.getState().autoDrafts.length,
        txs: App.store.getState().transactions.length
      };
    });
    assert.strictEqual(restoredOld.budgets, 0, 'v1 备份恢复后预算为空，不应报错');
    assert.strictEqual(restoredOld.drafts, 0, 'v1 备份恢复后自动草稿为空，不应报错');

    assert.deepStrictEqual(errors, [], '不应有异常: ' + errors.join(','));
    await ctx.close();
    console.log('P33 v2 数据底座测试通过');
    process.exit(0);
  } catch (e) {
    try { await ctx.close(); } catch (_) { }
    console.error('P33 失败:', e.stack || e.message);
    process.exit(1);
  }
})();
