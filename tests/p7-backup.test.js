const assert = require('assert');
const { launchPersistent, makeProfile, fileUrl } = require('./helpers/browser');

(async () => {
  const profile = makeProfile('p7');
  let ctx = await launchPersistent(profile);
  try {
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(fileUrl('index.html'));
    await page.waitForFunction(() => window.__APP_READY__ === true);
    assert.deepStrictEqual(errors, [], '不应有异常: ' + errors.join(','));

    const r = await page.evaluate(async () => {
      const s = App.store.getState();
      const ledger = s.ledgers[0], acc = s.accounts[0];
      const food = s.categories.find(c => c.kind === 'expense' && c.name === '餐饮');
      await App.store.save('transactions', { id: 'bk1', ledgerId: ledger.id, type: 'expense',
        amount: 12345, accountId: acc.id, categoryId: food.id, date: App.util.dateStr(), time: '12:00', note: '备份测试' });

      const payload = App.backup.exportData();
      App.backup.validate(payload);
      const json = JSON.stringify(payload);

      // 清空后恢复
      await App.db.clearAll();
      await App.store.load();
      const cleared = App.store.getState().transactions.length;
      await App.backup.restore(JSON.parse(json));
      const restored = App.store.getState().transactions.find(t => t.id === 'bk1');

      // 导入他人账本
      await App.backup.importLedger(JSON.parse(json));
      const ledgers = App.store.getState().ledgers.length;
      const imported = App.store.getState().ledgers.find(l => l.source === 'imported');
      const importedTx = App.store.getState().transactions.filter(t => t.ledgerId === imported.id);

      // 视图切换
      // 合并视图现在由「账本管理」的多选决定：勾选全部账本
      const allIds = App.store.getState().ledgers.map(l => l.id);
      await App.store.saveSettings({ selectedLedgerIds: allIds });
      await App.backup.setViewMode('merged');
      const mergedIds = App.store.getVisibleLedgerIds().length;
      await App.backup.setViewMode('split');
      await App.backup.switchLedger(ledger.id);
      const splitIds = App.store.getVisibleLedgerIds().length;

      return { cleared, restored, ledgers, importedTxCount: importedTx.length, mergedIds, splitIds,
        jsonLen: json.length };
    });

    assert.strictEqual(r.cleared, 0, '清空后应为 0 笔');
    assert.ok(r.restored && r.restored.amount === 12345, '恢复后流水应完整');
    assert.strictEqual(r.ledgers, 2, '导入后应有 2 个账本');
    assert.strictEqual(r.importedTxCount, 1, '导入账本应含该账本的全部流水');
    assert.strictEqual(r.mergedIds, 2, '合并视图应显示 2 个账本');
    assert.strictEqual(r.splitIds, 1, '拆分视图只显示 1 个账本');

    await ctx.close();
    console.log('P7 多账本与备份测试通过');
    process.exit(0);
  } catch (e) {
    try { await ctx.close(); } catch (_) {}
    console.error('P7 测试失败:', e.stack || e.message);
    process.exit(1);
  }
})();
