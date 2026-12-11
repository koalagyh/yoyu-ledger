const assert = require('assert');
const { launchPersistent, makeProfile, fileUrl } = require('./helpers/browser');

(async () => {
  const profile = makeProfile('p8');
  let ctx = await launchPersistent(profile);
  try {
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(fileUrl('index.html'));
    await page.waitForFunction(() => window.__APP_READY__ === true);
    assert.deepStrictEqual(errors, [], '不应有异常: ' + errors.join(','));

    const r = await page.evaluate(async () => {
      const B = App.billimport;
      const csv = '交易时间,交易对方,商品说明,收/支,金额,支付方式\n' +
        '2026-12-01 09:00:00,某公司,工资,收入,5000.00,银行卡\n' +
        '2026-12-02 12:30:00,餐厅,午餐,支出,38.50,余额\n' +
        '2026-12-03 18:00:00,超市,日用品,支出,120.00,银行卡\n';
      const bytes = new TextEncoder().encode(csv);
      const rows = B.parseCSV(csv);
      const parsed = B.parseBuffer(bytes, 'demo.csv');

      const bank = App.store.getState().accounts.find(a => a.name === '银行卡');
      const before = bank.balance;
      const planned = B.plan(parsed.records);
      const res1 = await B.commit(planned);
      const after1 = App.store.accountById(bank.id).balance;
      const yue = App.store.getState().accounts.find(a => a.name === '余额');
      const yueBalance = yue ? yue.balance : null;
      const again = B.plan(B.parseBuffer(bytes, 'demo.csv').records);
      const res2 = await B.commit(again);
      return {
        rows: rows.length, source: parsed.source, records: parsed.records,
        plannedAccounts: planned.newAccounts.map(a => a.name),
        res1, res2, before, after1, yueBalance,
        skippedAgain: again.skipped
      };
    });

    assert.strictEqual(r.rows, 4, 'CSV 应解析出 4 行(含表头)');
    assert.strictEqual(r.records.length, 3, '应解析出 3 笔交易');
    assert.strictEqual(r.records[0].amount, 500000, '5000 元 = 500000 分');
    assert.strictEqual(r.records[0].type, 'income', '工资是收入');
    assert.strictEqual(r.records[1].type, 'expense', '午餐是支出');
    assert.deepStrictEqual(r.plannedAccounts, ['余额'], '只给没有的账户建号，已有的银行卡直接复用');
    assert.strictEqual(r.res1.added, 3, '首次导入 3 笔');
    assert.strictEqual(r.res2.added, 0, '重复导入应跳过全部');
    assert.strictEqual(r.skippedAgain['重复'], 3, '应跳过 3 笔重复');
    assert.strictEqual(r.after1, r.before + 500000 - 12000, '银行卡：工资 +5000、超市 -120');
    assert.strictEqual(r.yueBalance, -3850, '「余额」是另一张账户，午餐 -38.50 记在它身上');

    await ctx.close();
    console.log('P8 账单导入测试通过');
    process.exit(0);
  } catch (e) {
    try { await ctx.close(); } catch (_) {}
    console.error('P8 测试失败:', e.stack || e.message);
    process.exit(1);
  }
})();
