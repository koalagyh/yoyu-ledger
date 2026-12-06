/**
 * P56 账单按文件撤回：
 * 一次导入两个文件 → 各自一条批次记录 → 删除其中一份，只撤它导入的流水，
 * 账户余额反向冲回，只属于它的账户/分类回收，另一份不受影响；撤回后还能重新导入。
 */
const assert = require('assert');
const { launchPersistent, makeProfile, fileUrl } = require('./helpers/browser');

const CSV_A =
  '交易时间,交易分类,交易对方,商品说明,收/支,金额,支付方式,交易状态,交易单号\n' +
  '2026-12-01 10:00:00,餐饮,餐厅A,午餐,支出,30.00,测试银行(9999),支付成功,A001\n' +
  '2026-12-01 11:00:00,测试分类A,超市B,日用品,支出,20.00,测试银行(9999),支付成功,A002\n';

const CSV_B =
  '交易时间,交易分类,交易对方,商品说明,收/支,金额,支付方式,交易状态,交易单号\n' +
  '2026-12-02 09:00:00,工资,公司,工资,收入,1000.00,/,已存入零钱,B001\n' +
  '2026-12-02 12:00:00,购物,餐厅C,晚餐,支出,50.00,支付宝余额,支付成功,B002\n';

(async () => {
  const ctx = await launchPersistent(makeProfile('p56-bill-batch'));
  try {
    const page = await ctx.newPage({ viewport: { width: 480, height: 860 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(fileUrl('index.html'));
    await page.waitForFunction(() => window.__APP_READY__ === true);

    const first = await page.evaluate(async ({ a, b }) => {
      await App.db.clearAll();
      App.store.resetForTest();
      await App.store.load();

      const B = App.billimport;
      const pa = B.parseBuffer(new TextEncoder().encode(a), 'bill-a.csv', 'bill-a.csv::0');
      const pb = B.parseBuffer(new TextEncoder().encode(b), 'bill-b.csv', 'bill-b.csv::1');
      const planned = B.plan(pa.records.concat(pb.records));
      const res = await B.commit(planned);

      const st = App.store.getState();
      const acc = name => {
        const x = st.accounts.find(v => v.name === name);
        return x ? { id: x.id, balance: x.balance, importId: x.importId || '' } : null;
      };
      const batches = st.billImports.map(x => ({
        id: x.id, name: x.name, count: x.count, income: x.income, expense: x.expense
      })).sort((x, y) => x.name.localeCompare(y.name));

      return {
        added: res.added,
        txCount: st.transactions.length,
        batches,
        importedTx: st.transactions.filter(t => t.importId).length,
        bank: acc('测试银行(9999)'),
        wallet: acc('零钱'),
        alipay: acc('支付宝余额'),
        hasTestCat: !!st.categories.find(c => c.name === '测试分类A')
      };
    }, { a: CSV_A, b: CSV_B });

    assert.deepStrictEqual(errors, [], '不应有异常：' + errors.join(' | '));
    assert.strictEqual(first.added, 4, '两个文件共导入 4 笔');
    assert.strictEqual(first.txCount, 4);
    assert.strictEqual(first.batches.length, 2, '两个文件应各有一条批次记录');
    assert.strictEqual(first.importedTx, 4, '每笔导入流水都应带 importId');
    assert.deepStrictEqual(first.batches.map(x => [x.name, x.count, x.income, x.expense]), [
      ['bill-a.csv', 2, 0, 5000],
      ['bill-b.csv', 2, 100000, 5000]
    ], '批次应记录文件名、笔数与收支合计');
    assert.strictEqual(first.bank.balance, -5000, '测试银行卡支出 50');
    assert.ok(first.bank.importId, '新建账户应绑定批次');
    assert.strictEqual(first.wallet.balance, 100000, '零钱收入 1000');
    assert.strictEqual(first.alipay.balance, -5000, '支付宝余额支出 50');
    assert.strictEqual(first.hasTestCat, true, '应创建账单里的新分类');

    const afterDeleteA = await page.evaluate(async () => {
      const batch = App.store.getState().billImports.find(x => x.name === 'bill-a.csv');
      const res = await App.billimport.removeImport(batch.id);
      const st = App.store.getState();
      return {
        res,
        txCount: st.transactions.length,
        batches: st.billImports.map(x => x.name),
        bankGone: !st.accounts.find(a => a.name === '测试银行(9999)'),
        testCatGone: !st.categories.find(c => c.name === '测试分类A'),
        foodCat: !!st.categories.find(c => c.name === '餐饮'),
        wallet: (st.accounts.find(a => a.name === '零钱') || {}).balance,
        alipay: (st.accounts.find(a => a.name === '支付宝余额') || {}).balance
      };
    });

    assert.strictEqual(afterDeleteA.res.removed, 2, '删除 bill-a 应只撤 2 笔');
    assert.strictEqual(afterDeleteA.txCount, 2, 'bill-b 的 2 笔应保留');
    assert.deepStrictEqual(afterDeleteA.batches, ['bill-b.csv'], '只应剩下 bill-b 批次');
    assert.strictEqual(afterDeleteA.bankGone, true, '只属于该批次的账户应回收');
    assert.strictEqual(afterDeleteA.testCatGone, true, '只属于该批次的分类应回收');
    assert.strictEqual(afterDeleteA.foodCat, true, '默认分类不能被误删');
    assert.strictEqual(afterDeleteA.wallet, 100000, '另一份账单的余额不受影响');
    assert.strictEqual(afterDeleteA.alipay, -5000);

    const reimport = await page.evaluate(async ({ a }) => {
      const B = App.billimport;
      const parsed = B.parseBuffer(new TextEncoder().encode(a), 'bill-a.csv', 'bill-a.csv::2');
      const planned = B.plan(parsed.records);
      const res = await B.commit(planned);
      return { items: planned.items.length, added: res.added, txCount: App.store.getState().transactions.length };
    }, { a: CSV_A });
    assert.strictEqual(reimport.items, 2, '撤回后同一份账单应能重新识别');
    assert.strictEqual(reimport.added, 2, '撤回后同一份账单应能重新导入');
    assert.strictEqual(reimport.txCount, 4);

    // 界面：列表里点删除 → 二次确认 → 只撤这一份
    await page.evaluate(() => App.router.go('mine'));
    await page.waitForSelector('#bill-imports .bill-file');
    const listNames = await page.evaluate(() =>
      Array.from(document.querySelectorAll('.bill-file-name')).map(e => e.textContent.trim()).sort());
    assert.deepStrictEqual(listNames, ['bill-a.csv', 'bill-b.csv'], '列表应显示两份账单');

    await page.evaluate(() => {
      const row = Array.from(document.querySelectorAll('.bill-file'))
        .find(el => el.textContent.includes('bill-b.csv'));
      row.querySelector('[data-bill-del]').click();
    });
    await page.waitForSelector('.modal-mask');
    await page.click('.modal-actions [data-yes]');
    await page.waitForFunction(() =>
      App.store.getState().billImports.length === 1 &&
      document.querySelectorAll('.bill-file-name').length === 1, { timeout: 10000 });

    const afterUi = await page.evaluate(() => ({
      batches: App.store.getState().billImports.map(x => x.name),
      txCount: App.store.getState().transactions.length,
      list: Array.from(document.querySelectorAll('.bill-file-name')).map(e => e.textContent.trim())
    }));
    assert.deepStrictEqual(afterUi.batches, ['bill-a.csv'], '界面删除后只剩 bill-a');
    assert.strictEqual(afterUi.txCount, 2, '界面删除应撤掉 bill-b 的 2 笔');
    assert.deepStrictEqual(afterUi.list, ['bill-a.csv'], '列表应同步刷新');

    assert.deepStrictEqual(errors, [], '页面不应有 JS 报错：' + errors.join(' | '));
    console.log('P56 账单按文件撤回：通过');
  } finally {
    await ctx.close();
  }
})().catch(e => {
  console.error(e);
  process.exit(1);
});
