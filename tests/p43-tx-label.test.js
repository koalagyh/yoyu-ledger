/**
 * 首页流水显示：大类 · 小类都要出现，并用小字标出这笔是支出/收入/转账/借款。
 */
const assert = require('assert');
const { launchPersistent, makeProfile, fileUrl } = require('./helpers/browser');

(async () => {
  const ctx = await launchPersistent(makeProfile('p43-tx-label'));
  try {
    const page = await ctx.newPage({ viewport: { width: 480, height: 860 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(fileUrl('index.html'));
    await page.waitForFunction(() => window.__APP_READY__ === true);

    const r = await page.evaluate(async () => {
      const st = App.store.getState();
      const ledgerId = App.store.getVisibleLedgerIds()[0];
      const acc = st.accounts[0];
      const acc2 = st.accounts[1] || st.accounts[0];
      const today = App.util.dateStr();
      const major = st.categories.find(c => c.kind === 'expense' && !c.parentId);
      const sub = st.categories.find(c => c.parentId === major.id);
      const incomeCat = st.categories.find(c => c.kind === 'income' && !c.parentId);

      const base = { ledgerId: ledgerId, date: today, createdAt: Date.now(), updatedAt: Date.now() };
      await App.store.save('transactions', Object.assign({}, base, {
        id: 'tx_sub', type: 'expense', amount: 5600, accountId: acc.id,
        categoryId: major.id, subCategoryId: sub ? sub.id : null, note: '有子分类'
      }));
      await App.store.save('transactions', Object.assign({}, base, {
        id: 'tx_income', type: 'income', amount: 10000, accountId: acc.id,
        categoryId: incomeCat ? incomeCat.id : null, note: '工资'
      }));
      await App.store.save('transactions', Object.assign({}, base, {
        id: 'tx_transfer', type: 'transfer', amount: 2000, accountId: acc.id, toAccountId: acc2.id, note: '挪钱'
      }));
      await App.store.save('transactions', Object.assign({}, base, {
        id: 'tx_loan', type: 'loan', amount: 3000, accountId: acc.id, loanDirection: 'lend',
        counterparty: '小王', loanStatus: 'open', note: '借钱'
      }));

      App.router.go('home', { date: today });
      await new Promise(res => setTimeout(res, 200));

      function read(id) {
        const row = document.querySelector('.tx-row[data-id="' + id + '"]');
        if (!row) return null;
        return {
          cat: row.querySelector('.tx-cat').textContent.trim(),
          sub: row.querySelector('.tx-sub').textContent.trim(),
          typeTag: (row.querySelector('.tx-type') || {}).textContent || ''
        };
      }
      return {
        major: major.name, sub: sub ? sub.name : null,
        expense: read('tx_sub'), income: read('tx_income'),
        transfer: read('tx_transfer'), loan: read('tx_loan')
      };
    });

    assert.ok(r.expense, '应有支出流水');
    assert.ok(r.expense.cat.includes(r.major), '主行应显示大类：' + r.expense.cat);
    if (r.sub) {
      assert.ok(r.expense.cat.includes(r.sub), '主行应显示小类：' + r.expense.cat);
      assert.ok(r.expense.cat.includes('·'), '大类和小类之间应有分隔');
    }
    assert.strictEqual(r.expense.typeTag, '支出', '副行应小字标注「支出」');
    assert.ok(r.expense.sub.includes('支出'), '副行文本应包含类型');

    assert.strictEqual(r.income.typeTag, '收入', '收入流水应标注「收入」');
    assert.strictEqual(r.transfer.typeTag, '转账', '转账流水应标注「转账」');
    assert.ok(r.transfer.cat.includes('转账'), '转账主行应写「转账」');
    assert.strictEqual(r.loan.typeTag, '借款', '借款流水应标注「借款」');
    assert.ok(r.loan.cat.includes('借出'), '借款主行应区分借出/借入');

    assert.deepStrictEqual(errors, [], '不应有异常: ' + errors.join(','));
    await ctx.close();
    console.log('P43 流水大类小类与类型标注测试通过');
    process.exit(0);
  } catch (e) {
    try { await ctx.close(); } catch (_) { }
    console.error('P43 失败:', e.stack || e.message);
    process.exit(1);
  }
})();
