const assert = require('assert');
const { launchPersistent, makeProfile, fileUrl } = require('./helpers/browser');

(async () => {
  const profile = makeProfile('p5');
  let ctx = await launchPersistent(profile);
  try {
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(fileUrl('index.html'));
    await page.waitForFunction(() => window.__APP_READY__ === true);
    assert.deepStrictEqual(errors, [], '不应有异常: ' + errors.join(','));

    const dates = await page.evaluate(() => {
      const R = App.recurring;
      return {
        monthly: R.calcNextDate({ ruleType: 'monthly-day', daysOfMonth: [8], startDate: '2026-12-01' }, '2026-12-01'),
        multi: R.calcNextDate({ ruleType: 'monthly-multi', daysOfMonth: [8, 18, 28], startDate: '2026-12-01' }, '2026-12-09'),
        weekly: R.calcNextDate({ ruleType: 'weekly', weekdays: [1], startDate: '2026-12-01' }, '2026-12-02'),
        interval: R.calcNextDate({ ruleType: 'interval', intervalDays: 14, startDate: '2026-12-01' }, '2026-12-01'),
        monthEnd: R.calcNextDate({ ruleType: 'monthly-day', daysOfMonth: [31], startDate: '2026-01-01' }, '2026-02-01')
      };
    });
    assert.strictEqual(dates.monthly, '2026-12-08', '每月8号');
    assert.strictEqual(dates.multi, '2026-12-18', '每月8/18/28，过了8号应是18号');
    assert.strictEqual(dates.weekly, '2026-12-07', '每周一的下一个周一');
    assert.strictEqual(dates.interval, '2026-12-15', '每14天');
    assert.strictEqual(dates.monthEnd, '2026-02-28', '31号在2月应落到28号');

    const gen = await page.evaluate(async () => {
      const s = App.store.getState();
      const ledger = s.ledgers[0];
      const acc = s.accounts[0];
      const before = acc.balance;
      const rule = {
        id: 'rule-test-1', ledgerId: ledger.id,
        template: { type: 'expense', amount: 300000, currency: 'CNY', accountId: acc.id,
          categoryId: null, note: '房租', time: '09:00' },
        ruleType: 'monthly-day', daysOfMonth: [1, 2, 3], weekdays: [1], intervalDays: 7,
        startDate: '2026-12-01', endType: 'count', count: 3, untilDate: null,
        nextRunDate: '2026-12-01', status: 'active', generatedCount: 0
      };
      await App.store.save('recurringRules', rule);
      const n1 = await App.recurring.runDueRules();
      const txCount1 = App.store.getState().transactions.filter(t => t.recurringRuleId === 'rule-test-1').length;
      const bal1 = App.store.accountById(acc.id).balance;
      const n2 = await App.recurring.runDueRules();
      const txCount2 = App.store.getState().transactions.filter(t => t.recurringRuleId === 'rule-test-1').length;
      const ruleState = App.store.getState().recurringRules.find(r => r.id === 'rule-test-1');
      return { before, n1, txCount1, bal1, n2, txCount2, ruleState };
    });

    assert.strictEqual(gen.n1, 3, '连续3期应生成3笔');
    assert.strictEqual(gen.txCount1, 3, '应有3笔流水');
    assert.strictEqual(gen.bal1, gen.before - 900000, '3期共扣9000元');
    assert.strictEqual(gen.n2, 0, '第二次运行不应重复生成');
    assert.strictEqual(gen.txCount2, 3, '幂等：仍是3笔');
    assert.strictEqual(gen.ruleState.status, 'done', '连续3期完成后规则状态应为 done');

    await ctx.close();
    console.log('P5 周期入账测试通过');
    process.exit(0);
  } catch (e) {
    try { await ctx.close(); } catch (_) {}
    console.error('P5 测试失败:', e.stack || e.message);
    process.exit(1);
  }
})();
