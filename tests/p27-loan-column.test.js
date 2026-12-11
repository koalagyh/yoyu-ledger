/**
 * 验收2-7：借款单独成栏；借出/借入只动账户，不动总资产与净资产
 */
const assert = require('assert');
const { launchPersistent, makeProfile, fileUrl } = require('./helpers/browser');

(async () => {
  const ctx = await launchPersistent(makeProfile('p27-loan'));
  try {
    const page = await ctx.newPage({ viewport: { width: 480, height: 860 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(fileUrl('index.html'));
    await page.waitForFunction(() => window.__APP_READY__ === true);

    const base = await page.evaluate(async () => {
      const s = App.store.getState();
      const bank = s.accounts.find(a => a.type === 'bank');
      await App.store.save('accounts', Object.assign({}, bank, { balance: 1000000 }));
      return { asset: App.balance.totals().asset, net: App.balance.totals().net, bankId: bank.id };
    });

    // 1) 用招商储蓄卡借出 3000：账户少 3000，总资产不变
    const lend = await page.evaluate(async (bankId) => {
      const s = App.store.getState();
      const cat = s.categories.find(c => c.kind === 'expense' && !c.parentId);
      Object.assign(s.accounts.find(a => a.id === bankId), { name: '招商储蓄卡' });
      await App.store.save('accounts', Object.assign({}, s.accounts.find(a => a.id === bankId), { name: '招商储蓄卡' }));
      App.pages.add();
      const d = App.pages.record.getDraft();
      Object.assign(d, { type: 'loan', loanDirection: 'lend', amount: 300000, accountId: bankId,
        categoryId: cat.id, counterparty: '老王', note: '借给老王' });
      await new Promise(r => { App.pages.record.saveTx(); setTimeout(r, 400); });
      return {
        bank: App.store.accountById(bankId).balance,
        totals: App.balance.totals()
      };
    }, base.bankId);
    assert.strictEqual(lend.bank, 700000, '招商储蓄卡应少 3000 元');
    assert.strictEqual(lend.totals.asset, base.asset, '借出后总资产不应变化');
    assert.strictEqual(lend.totals.net, base.net, '借出后净资产不应变化');
    assert.strictEqual(lend.totals.lendTotal, 300000, '借款栏借出应为 3000');
    assert.strictEqual(lend.totals.borrowTotal, 0, '此时没有借入');

    // 2) 再借入 1000：账户多 1000，总资产与净资产仍不变
    const borrow = await page.evaluate(async (bankId) => {
      const s = App.store.getState();
      App.pages.add();
      const d = App.pages.record.getDraft();
      Object.assign(d, { type: 'loan', loanDirection: 'borrow', amount: 100000, accountId: bankId,
        counterparty: '小李', note: '向小李借' });
      await new Promise(r => { App.pages.record.saveTx(); setTimeout(r, 400); });
      App.router.go('accounts');
      await new Promise(r => setTimeout(r, 150));
      return {
        bank: App.store.accountById(bankId).balance,
        totals: App.balance.totals(),
        view: document.getElementById('view').textContent
      };
    }, base.bankId);
    assert.strictEqual(borrow.bank, 800000, '借入后招商储蓄卡应多 1000 元');
    assert.strictEqual(borrow.totals.asset, base.asset, '借入后总资产不应变化');
    assert.strictEqual(borrow.totals.net, base.net, '借入后净资产不应变化');
    assert.strictEqual(borrow.totals.borrowTotal, 100000, '借款栏借入应为 1000');
    assert.strictEqual(borrow.totals.loanNet, 200000, '借款净额应为借出 3000 - 借入 1000 = 2000');
    assert.ok(borrow.view.includes('借款'), '账户页净资产右侧应有借款栏目');
    assert.ok(borrow.view.includes('借 '), '借款栏应标注借出/借入');

    // 3) 结清后借款不再挂在借款栏（账户余额保留实际变化）
    const settled = await page.evaluate(async () => {
      const s = App.store.getState();
      const tx = s.transactions.find(t => t.note === '借给老王');
      await App.store.save('transactions', Object.assign({}, tx, { loanStatus: 'settled' }));
      return App.balance.totals();
    });
    assert.strictEqual(settled.lendTotal, 0, '已结清的借出不应计入借款栏');

    // 4) 统计页也显示借款
    const stats = await page.evaluate(async () => {
      App.router.go('stats');
      await new Promise(r => setTimeout(r, 150));
      return document.getElementById('view').textContent;
    });
    assert.ok(stats.includes('借款'), '统计页资产负债也应有借款');

    assert.deepStrictEqual(errors, [], '不应有异常: ' + errors.join(','));
    await ctx.close();
    console.log('P27 借款栏目测试通过');
    process.exit(0);
  } catch (e) {
    try { await ctx.close(); } catch (_) { }
    console.error('P27 失败:', e.stack || e.message);
    process.exit(1);
  }
})();
