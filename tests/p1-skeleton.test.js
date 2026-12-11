const assert = require('assert');
const { launchPersistent, makeProfile, fileUrl } = require('./helpers/browser');

(async () => {
  const profile = makeProfile('p1');
  let ctx = await launchPersistent(profile);
  try {
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(fileUrl('index.html'));
    await page.waitForFunction(() => window.__APP_READY__ === true, { timeout: 10000 });

    assert.deepStrictEqual(errors, [], '控制台不应有未捕获异常: ' + errors.join(','));

    const info = await page.evaluate(() => {
      const s = App.store.getState();
      return {
        ledgers: s.ledgers.length, accounts: s.accounts.length,
        categories: s.categories.length, rates: s.exchangeRates.length,
        visibleIds: App.store.getVisibleLedgerIds().length,
        navCount: document.querySelectorAll('#bottom-nav .nav-item').length,
        homeText: document.getElementById('view').textContent
      };
    });
    assert.strictEqual(info.ledgers, 1, '应创建 1 个默认账本');
    assert.strictEqual(info.accounts, 3, '应创建 3 个默认账户');
    assert.ok(info.categories > 40, '应生成预置分类，实际=' + info.categories);
    assert.ok(info.rates >= 4, '应有默认汇率');
    assert.strictEqual(info.visibleIds, 1, '拆分视图默认只显示一个账本');
    assert.strictEqual(info.navCount, 5, '底部应有 5 个导航');
    assert.ok(info.homeText.includes('月') && info.homeText.includes('流水'), '首页应渲染月历与流水区');

    for (const tab of ['accounts', 'stats', 'mine', 'home']) {
      await page.click(`[data-tab="${tab}"]`);
      const active = await page.evaluate(() => App.router.current());
      assert.strictEqual(active, tab, `切换到 ${tab} 应生效`);
    }

    await page.evaluate(async () => {
      const s = App.store.getState();
      await App.store.save('accounts', Object.assign({}, s.accounts[0], { name: '现金测试' }));
    });
    await page.close();

    const page2 = await ctx.newPage();
    await page2.goto(fileUrl('index.html'));
    await page2.waitForFunction(() => window.__APP_READY__ === true);
    const persisted = await page2.evaluate(() => App.store.getState().accounts.some(a => a.name === '现金测试'));
    assert.strictEqual(persisted, true, '刷新后账户改名应持久化');

    await ctx.close();
    console.log('P1 数据层与骨架测试通过');
    process.exit(0);
  } catch (e) {
    try { await ctx.close(); } catch (_) {}
    console.error('P1 测试失败:', e.stack || e.message);
    process.exit(1);
  }
})();
