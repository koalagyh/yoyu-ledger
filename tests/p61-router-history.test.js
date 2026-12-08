/**
 * P61 路由历史：统计页进分类详情再返回，要回到原来的统计列表和滚动位置；再返回才回首页。
 */
const assert = require('assert');
const { launchPersistent, makeProfile, fileUrl } = require('./helpers/browser');

(async () => {
  const ctx = await launchPersistent(makeProfile('p61-router'), { viewport: { width: 480, height: 860 }, hasTouch: true, isMobile: true });
  try {
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(fileUrl('index.html'));
    await page.waitForFunction(() => window.__APP_READY__ === true);

    await page.evaluate(async () => {
      await App.db.clearAll();
      App.store.resetForTest();
      await App.store.load();
      const st = App.store.getState();
      const cat = st.categories.find(c => c.kind === 'expense' && !c.parentId);
      await App.store.save('transactions', {
        id: 'p61-tx', ledgerId: App.store.getVisibleLedgerIds()[0], type: 'expense',
        amount: 12345, categoryId: cat.id, accountId: st.accounts[0].id,
        date: App.util.dateStr(), time: '12:00', note: '路由历史'
      });
      App.router.go('stats');
    });
    await page.waitForSelector('.st-rank.tappable');
    await page.evaluate(() => window.scrollTo(0, 620));
    await page.waitForTimeout(120);
    const before = await page.evaluate(() => ({
      tab: App.router.current(),
      sub: App.router.currentParams().sub,
      scroll: window.scrollY
    }));
    assert.ok(before.scroll > 300, '统计列表应可滚动，实际 ' + before.scroll);

    await page.click('.st-rank.tappable');
    await page.waitForFunction(() => App.router.currentParams().sub === 'cat');
    const detail = await page.evaluate(() => ({
      tab: App.router.current(),
      sub: App.router.currentParams().sub,
      hasBack: !!document.querySelector('#st-back')
    }));
    assert.strictEqual(detail.tab, 'stats');
    assert.strictEqual(detail.sub, 'cat');
    assert.strictEqual(detail.hasBack, true, '分类详情应有返回按钮');

    // 手势/系统返回走同一条路径，应回到刚才的统计列表和滑轨位置
    const cdp = await ctx.newCDPSession(page);
    const sx = 240, sy = 300;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: sx, y: sy }] });
    for (let i = 1; i <= 8; i++) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: sx - 120 * i / 8, y: sy }] });
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForFunction(() => !App.router.currentParams().sub || App.router.currentParams().sub === 'main');
    await page.waitForTimeout(150);
    const restored = await page.evaluate(() => ({
      tab: App.router.current(),
      sub: App.router.currentParams().sub || 'main',
      scroll: window.scrollY
    }));
    assert.strictEqual(restored.tab, 'stats');
    assert.ok(Math.abs(restored.scroll - before.scroll) < 30,
      '应恢复原滚动位置：' + before.scroll + ' -> ' + restored.scroll);

    // 再返回一次才回首页
    await page.evaluate(() => App.nav.back());
    await page.waitForFunction(() => App.router.current() === 'home');
    assert.strictEqual(await page.evaluate(() => App.router.current()), 'home');

    assert.deepStrictEqual(errors, [], '不应有 JS 报错：' + errors.join(' | '));
    console.log('P61 路由历史与滚动恢复：通过');
  } finally {
    await ctx.close();
  }
})().catch(e => {
  console.error(e);
  process.exit(1);
});
