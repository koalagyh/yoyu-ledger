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
      const rows = B.parseCSV(csv);
      const parsed = B.parse({ arrayBuffer: () => Promise.resolve(new TextEncoder().encode(csv).buffer) });
      const p = await parsed;

      const acc = App.store.getState().accounts.find(a => a.type === 'bank');
      const before = acc.balance;
      const salary = App.store.getState().categories.find(c => c.kind === 'income' && c.name === '其他' && !c.parentId);
      const expense = App.store.getState().categories.find(c => c.kind === 'expense' && c.name === '其他' && !c.parentId);
      const res1 = await B.importRows(p, acc.id, function (row) { return row.type === 'income' ? salary : expense; });
      const after1 = App.store.accountById(acc.id).balance;
      const res2 = await B.importRows(p, acc.id, function (row) { return row.type === 'income' ? salary : expense; });
      return { rows, source: p.source, parsedRows: p.rows, res1, res2, before, after1 };
    });

    assert.strictEqual(r.rows.length, 4, 'CSV 应解析出 4 行(含表头)');
    assert.strictEqual(r.parsedRows.length, 3, '应解析出 3 笔交易');
    assert.strictEqual(r.parsedRows[0].amount, 500000, '5000 元 = 500000 分');
    assert.strictEqual(r.parsedRows[0].type, 'income', '工资是收入');
    assert.strictEqual(r.parsedRows[1].type, 'expense', '午餐是支出');
    assert.strictEqual(r.res1.added, 3, '首次导入 3 笔');
    assert.strictEqual(r.res2.added, 0, '重复导入应跳过全部');
    assert.strictEqual(r.res2.skipped, 3, '应跳过 3 笔重复');
    assert.strictEqual(r.after1, r.before + 500000 - 3850 - 12000, '余额应按收支变动');

    await ctx.close();
    console.log('P8 账单导入测试通过');
    process.exit(0);
  } catch (e) {
    try { await ctx.close(); } catch (_) {}
    console.error('P8 测试失败:', e.stack || e.message);
    process.exit(1);
  }
})();
