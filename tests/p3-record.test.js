const assert = require('assert');
const { launchPersistent, makeProfile, fileUrl } = require('./helpers/browser');

(async () => {
  const profile = makeProfile('p3');
  let ctx = await launchPersistent(profile);
  try {
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(fileUrl('index.html'));
    await page.waitForFunction(() => window.__APP_READY__ === true);
    assert.deepStrictEqual(errors, [], '不应有异常: ' + errors.join(','));

    // 直接驱动记账内部逻辑：设置 draft 后保存，覆盖四类
    const result = await page.evaluate(async () => {
      const u = App.util;
      const s = App.store.getState();
      const accs = s.accounts;
      const foodCat = s.categories.find(c => c.kind === 'expense' && c.name === '餐饮');
      const salaryCat = s.categories.find(c => c.kind === 'income' && c.name === '工资');
      const orig = accs.map(a => a.balance);
      const out = {};

      async function rec(draft) {
        // 通过 UI 打开 -> 改 draft -> 保存
        App.pages.add();
        const d = App.pages.record.getDraft();
        Object.assign(d, draft);
        await new Promise((resolve, reject) => {
          const origToast = App.ui.toast;
          App.pages.record.saveTx();
          setTimeout(resolve, 300);
        });
      }

      await rec({ type: 'expense', amount: u.toCents('38'), accountId: accs[0].id, categoryId: foodCat.id, note: '午餐' });
      out.afterExpense = App.store.accountById(accs[0].id).balance;

      await rec({ type: 'income', amount: u.toCents('100'), accountId: accs[0].id, categoryId: salaryCat.id, note: '工资' });
      out.afterIncome = App.store.accountById(accs[0].id).balance;

      await rec({ type: 'transfer', amount: u.toCents('50'), accountId: accs[0].id, toAccountId: accs[1].id });
      out.afterTransferFrom = App.store.accountById(accs[0].id).balance;
      out.afterTransferTo = App.store.accountById(accs[1].id).balance;

      await rec({ type: 'loan', amount: u.toCents('200'), accountId: accs[0].id, loanDirection: 'lend', counterparty: '测试用户' });
      out.afterLend = App.store.accountById(accs[0].id).balance;

      out.txCount = App.store.getState().transactions.length;
      out.loans = App.store.getState().transactions.filter(t => t.type === 'loan').map(t => ({ dir: t.loanDirection, status: t.loanStatus }));
      return out;
    });

    assert.strictEqual(result.afterExpense, -3800, '支出 38 应扣 3800 分');
    assert.strictEqual(result.afterIncome, 6200, '收入 100 后余额应为 6200 分');
    assert.strictEqual(result.afterTransferFrom, 1200, '转出 50 后应为 1200 分');
    assert.strictEqual(result.afterTransferTo, 5000, '转入 50 后应为 5000 分');
    assert.strictEqual(result.afterLend, -18800, '借出 200 后应为 -18800 分');
    assert.strictEqual(result.txCount, 4, '应有 4 笔流水');
    assert.strictEqual(result.loans[0].dir, 'lend', '借款方向应正确');
    assert.strictEqual(result.loans[0].status, 'open', '借款默认未结清');

    // 编辑第一笔：38 -> 50，余额应补差 12 元
    const edited = await page.evaluate(async () => {
      const s = App.store.getState();
      const acc = s.accounts[0];
      const tx = s.transactions.find(t => t.note === '午餐');
      const before = acc.balance;
      App.pages.record.openEdit(tx.id);
      const d = App.pages.record.getDraft();
      d.amount = 5000;
      await new Promise((resolve, reject) => {
        App.pages.record.saveTx();
        setTimeout(resolve, 300);
      });
      return { before, after: App.store.accountById(acc.id).balance, amount: App.store.getState().transactions.find(t => t.id === tx.id).amount };
    });
    assert.strictEqual(edited.amount, 5000, '编辑后金额应为 50 元');
    assert.strictEqual(edited.after, edited.before - 1200, '编辑后余额应只补差额');

    await ctx.close();
    console.log('P3 记账页测试通过');
    process.exit(0);
  } catch (e) {
    try { await ctx.close(); } catch (_) {}
    console.error('P3 测试失败:', e.stack || e.message);
    process.exit(1);
  }
})();
