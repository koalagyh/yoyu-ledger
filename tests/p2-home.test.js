const assert = require('assert');
const { launchPersistent, makeProfile, fileUrl } = require('./helpers/browser');

(async () => {
  const profile = makeProfile('p2');
  let ctx = await launchPersistent(profile);
  try {
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(fileUrl('index.html'));
    await page.waitForFunction(() => window.__APP_READY__ === true);
    assert.deepStrictEqual(errors, [], '不应有异常: ' + errors.join(','));

    await page.evaluate(async () => {
      const s = App.store.getState();
      const ledger = s.ledgers[0];
      const acc = s.accounts[0];
      const util = App.util;
      const today = util.dateStr();
      const yesterday = util.addDays(today, -1);
      const tx1 = { id: 'tx-test-1', ledgerId: ledger.id, type: 'expense', amount: 3800,
        accountId: acc.id, categoryId: null, date: today, time: '12:00', note: '午餐' };
      const tx2 = { id: 'tx-test-2', ledgerId: ledger.id, type: 'income', amount: 1000000,
        accountId: acc.id, categoryId: null, date: today, time: '09:00', note: '工资' };
      const tx3 = { id: 'tx-test-3', ledgerId: ledger.id, type: 'expense', amount: 5600,
        accountId: acc.id, categoryId: null, date: yesterday, time: '18:00', note: '晚餐' };
      await App.db.bulkPut({ transactions: [tx1, tx2, tx3] });
      await App.store.load();
      App.router.go('home');
    });

    const home = await page.evaluate(() => ({
      income: document.getElementById('month-income').textContent,
      expense: document.getElementById('month-expense').textContent,
      selected: document.querySelector('.cal-cell.selected').getAttribute('data-date'),
      detail: document.getElementById('day-detail').textContent,
      cells: document.querySelectorAll('.cal-cell[data-date]').length
    }));
    assert.strictEqual(home.income, '10,000.00', '月收入应为 10000');
    assert.strictEqual(home.expense, '94.00', '月支出应为 94 (38+56)');
    assert.ok(home.cells >= 28, '日历应渲染整月');
    assert.ok(home.detail.includes('午餐') && home.detail.includes('工资'), '当日明细应含今天两笔');
    assert.ok(!home.detail.includes('晚餐'), '当日明细不应含昨天的账');

    const yesterday = await page.evaluate(() => {
      const util = App.util;
      const d = util.addDays(util.dateStr(), -1);
      const cell = document.querySelector('[data-date="' + d + '"]');
      cell.click();
      return { label: document.getElementById('day-label').textContent, detail: document.getElementById('day-detail').textContent };
    });
    assert.ok(yesterday.detail.includes('晚餐'), '点昨天应显示昨天明细');
    assert.ok(!yesterday.detail.includes('午餐'), '点昨天不应显示今天的账');

    await ctx.close();
    console.log('P2 首页月历流水测试通过');
    process.exit(0);
  } catch (e) {
    try { await ctx.close(); } catch (_) {}
    console.error('P2 测试失败:', e.stack || e.message);
    process.exit(1);
  }
})();
