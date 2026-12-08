/**
 * P64 从统计分类明细点开流水编辑，返回应回到分类流水列表，而不是首页。
 */
const assert = require('assert');
const { launchPersistent, makeProfile, fileUrl } = require('./helpers/browser');

(async () => {
  const ctx = await launchPersistent(makeProfile('p64-edit-return'), { viewport: { width: 480, height: 860 } });
  try {
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(fileUrl('index.html'));
    await page.waitForFunction(() => window.__APP_READY__ === true);

    // 造一笔有分类的流水，并进入统计 → 分类排行 → 分类明细
    await page.evaluate(async () => {
      await App.db.clearAll();
      App.store.resetForTest();
      await App.store.load();
      const st = App.store.getState();
      const cat = st.categories.find(c => c.kind === 'expense' && !c.parentId);
      await App.store.save('transactions', {
        id: 'p64-tx', ledgerId: App.store.getVisibleLedgerIds()[0], type: 'expense',
        amount: 8800, categoryId: cat.id, accountId: st.accounts[0].id,
        date: App.util.dateStr(), time: '12:30', note: '地铁'
      });
      App.router.go('stats');
    });
    await page.waitForSelector('.st-rank.tappable');
    await page.click('.st-rank.tappable');
    await page.waitForSelector('.st-tx');
    const before = await page.evaluate(() => ({
      tab: App.router.current(),
      sub: App.router.currentParams().sub,
      rows: document.querySelectorAll('.st-tx').length
    }));
    assert.strictEqual(before.tab, 'stats');
    assert.strictEqual(before.sub, 'cat');
    assert.ok(before.rows > 0);

    // 点某笔流水进入编辑弹层
    await page.click('.st-tx');
    await page.waitForSelector('.sheet-mask');
    assert.strictEqual(await page.evaluate(() => !!document.querySelector('.sheet-mask')), true);

    // 横滑/系统返回：先关弹层，留在分类流水列表
    await page.evaluate(() => App.nav.back());
    await page.waitForFunction(() => !document.querySelector('.sheet-mask'));
    await page.waitForTimeout(500);
    const after = await page.evaluate(() => ({
      tab: App.router.current(),
      sub: App.router.currentParams().sub,
      rows: document.querySelectorAll('.st-tx').length
    }));
    assert.strictEqual(after.tab, 'stats', '编辑返回后应仍在统计页');
    assert.strictEqual(after.sub, 'cat', '应回到分类流水列表，不是首页');
    assert.ok(after.rows > 0, '列表应还在');

    // 再返回一次才是统计总览
    await page.evaluate(() => App.nav.back());
    await page.waitForTimeout(120);
    assert.strictEqual(await page.evaluate(() => App.router.currentParams().sub || 'main'), 'main');

    assert.deepStrictEqual(errors, [], '不应有 JS 报错：' + errors.join(' | '));
    console.log('P64 编辑流水返回层级：通过');
  } finally {
    await ctx.close();
  }
})().catch(e => {
  console.error(e);
  process.exit(1);
});
