/**
 * 验收2-5：首页月收入/月支出要把周期账的预计金额算进去（账户余额不动）
 */
const assert = require('assert');
const { launchPersistent, makeProfile, fileUrl } = require('./helpers/browser');

(async () => {
  const ctx = await launchPersistent(makeProfile('p25-month'));
  try {
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(fileUrl('index.html'));
    await page.waitForFunction(() => window.__APP_READY__ === true);

    const setup = await page.evaluate(async () => {
      const s = App.store.getState();
      const cat = s.categories.find(c => c.kind === 'expense' && !c.parentId);
      await App.recurring.saveRule({ ruleType: 'monthly-day', daysOfMonth: [8], endType: 'forever' }, {
        type: 'expense', amount: 6500, accountId: s.accounts[0].id, categoryId: cat.id,
        note: '会员费', date: App.util.dateStr(), ledgerId: s.ledgers[0].id
      });
      const rule = App.store.getState().recurringRules[0];
      const d = new Date(rule.nextRunDate + 'T00:00:00');
      d.setMonth(d.getMonth() + 1);
      return { key: App.util.dateStr(d).slice(0, 7), txCount: App.store.getState().transactions.length,
        balance: App.store.accountById(s.accounts[0].id).balance };
    });

    const r = await page.evaluate(async (key) => {
      App.router.go('home', { date: key + '-08' });
      await new Promise(res => setTimeout(res, 200));
      return {
        actual: App.balance.monthSummary(key),
        withProjected: App.balance.monthSummary(key, { includeProjected: true }),
        displayExpense: document.getElementById('month-expense').textContent,
        hasHint: document.getElementById('month-label').parentElement.parentElement.textContent.includes('含预计'),
        txCount: App.store.getState().transactions.length,
        balance: App.store.getState().accounts[0].balance
      };
    }, setup.key);

    assert.strictEqual(r.actual.expense, 0, '实际支出应为 0（未来期次还没入账）');
    assert.strictEqual(r.withProjected.expense, 6500, '含预计的月支出应为 65 元');
    assert.ok(r.displayExpense.includes('65.00'), '首页应显示月支出 65.00，实际：' + r.displayExpense);
    assert.ok(r.hasHint, '应标注「含预计」，避免误以为是实际支出');
    assert.strictEqual(r.txCount, setup.txCount, '预计不能写进流水');
    assert.strictEqual(r.balance, setup.balance, '预计不能改账户余额');

    // 统计页仍按实际入账统计
    const stats = await page.evaluate(async (key) => {
      App.router.go('stats');
      await new Promise(res => setTimeout(res, 150));
      return App.balance.monthSummary(key).expense;
    }, setup.key);
    assert.strictEqual(stats, 0, '统计页应只统计实际入账');

    assert.deepStrictEqual(errors, [], '不应有异常: ' + errors.join(','));
    await ctx.close();
    console.log('P25 月支出含预计测试通过');
    process.exit(0);
  } catch (e) {
    try { await ctx.close(); } catch (_) { }
    console.error('P25 失败:', e.stack || e.message);
    process.exit(1);
  }
})();
