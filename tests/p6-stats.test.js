const assert = require('assert');
const { launchPersistent, makeProfile, fileUrl } = require('./helpers/browser');

(async () => {
  const profile = makeProfile('p6');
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
      const salary = s.categories.find(c => c.kind === 'income' && c.name === '工资');
      const txs = [
        { id: 'st1', ledgerId: ledger.id, type: 'expense', amount: 5000, accountId: acc.id, categoryId: food.id, date: '2026-12-03', time: '12:00' },
        { id: 'st2', ledgerId: ledger.id, type: 'expense', amount: 3000, accountId: acc.id, categoryId: food.id, date: '2026-12-05', time: '18:00' },
        { id: 'st3', ledgerId: ledger.id, type: 'income', amount: 20000, accountId: acc.id, categoryId: salary.id, date: '2026-12-01', time: '09:00' },
        { id: 'st4', ledgerId: ledger.id, type: 'expense', amount: 7000, accountId: acc.id, categoryId: food.id, date: '2026-11-15', time: '12:00' }
      ];
      await App.db.bulkPut({ transactions: txs });
      await App.store.load();

      App.pages.stats.setRange({ mode: 'month', start: '2026-12-01', end: '2026-12-31' });
      const month = App.pages.stats.compute();
      App.router.go('stats');
      const hasPie = !!document.querySelector('#pie');
      const hasBars = !!document.querySelector('#bars');

      App.pages.stats.setRange({ mode: 'custom', start: '2026-11-01', end: '2026-11-30' });
      const nov = App.pages.stats.compute();
      App.pages.stats.setRange({ mode: 'year', start: '2026-01-01', end: '2026-12-31' });
      const year = App.pages.stats.compute();

      return { month, nov, year, hasPie, hasBars };
    });

    assert.strictEqual(r.month.income, 20000, '12月收入 200');
    assert.strictEqual(r.month.expense, 8000, '12月支出 80');
    assert.strictEqual(r.month.cats.length, 1, '12月只有餐饮一类');
    assert.strictEqual(r.month.cats[0].value, 8000, '餐饮合计 80');
    assert.strictEqual(r.month.days.length, 3, '12月有3天数据');
    assert.strictEqual(r.nov.expense, 7000, '11月支出 70');
    assert.strictEqual(r.year.expense, 15000, '全年支出 150');
    assert.strictEqual(r.hasPie, true, '饼图 canvas 应存在');
    assert.strictEqual(r.hasBars, true, '柱状图 canvas 应存在');

    await ctx.close();
    console.log('P6 统计模块测试通过');
    process.exit(0);
  } catch (e) {
    try { await ctx.close(); } catch (_) {}
    console.error('P6 测试失败:', e.stack || e.message);
    process.exit(1);
  }
})();
