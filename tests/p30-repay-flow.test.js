/**
 * 部分结算还款要在「流水」里单独体现，且不重复计入月收支/本金流水。
 */
const assert = require('assert');
const { launchPersistent, makeProfile, fileUrl } = require('./helpers/browser');

(async () => {
  const ctx = await launchPersistent(makeProfile('p30-repay-flow'));
  try {
    const page = await ctx.newPage({ viewport: { width: 480, height: 860 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(fileUrl('index.html'));
    await page.waitForFunction(() => window.__APP_READY__ === true);

    const day = '2026-12-06';
    const base = await page.evaluate(async () => {
      const bank = App.store.getState().accounts.find(a => a.type === 'bank');
      await App.store.save('accounts', Object.assign({}, bank, { balance: 2000000, name: '招商储蓄卡' }));
      return { bankId: bank.id, asset: App.balance.totals().asset };
    });

    // 12 月 1 日借出 10000 给哥哥
    const loan = await page.evaluate(async ({ bankId, day }) => {
      App.pages.add();
      document.querySelector('[data-type="loan"]').click();
      await new Promise(r => setTimeout(r, 60));
      Object.assign(App.pages.record.getDraft(), {
        loanDirection: 'lend', accountId: bankId, counterparty: '哥哥',
        date: '2026-12-01', note: '借给哥哥'
      });
      document.querySelector('#f-party').value = '哥哥';
      document.querySelector('#f-amount').value = '10000';
      document.querySelector('#f-date').value = '2026-12-01';
      document.querySelector('#f-note').value = '借给哥哥';
      document.querySelector('#f-loan-status').value = 'open';
      document.querySelector('.sheet-close').click();
      await new Promise(r => setTimeout(r, 500));
      const s = App.store.getState();
      const tx = s.transactions.find(t => t.note === '借给哥哥');
      const acc = s.accounts.find(a => a.type === 'loan' && a.counterparty === '哥哥');
      // 先清掉默认的 12 月 6 日状态，确认借出当天没有还款流水
      return { txId: tx.id, accId: acc.id,
        repayOnLoanDay: App.loans.repaymentFlow('2026-12-01').length,
        flowOnDay: App.balance.daySummary(day).transactions.length,
        monthly: App.balance.monthSummary('2026-12') };
    }, { ...base, day });
    assert.strictEqual(loan.repayOnLoanDay, 0, '刚借出时不应有还款流水');
    assert.strictEqual(loan.flowOnDay, 0, '借出在 12 月 1 日，12 月 6 日应暂无流水');

    // 12 月 6 日在记账页部分结算还 2500
    const partial = await page.evaluate(async ({ bankId, day, txId }) => {
      App.pages.add();
      document.querySelector('[data-type="loan"]').click();
      await new Promise(r => setTimeout(r, 60));
      Object.assign(App.pages.record.getDraft(), { loanDirection: 'lend', accountId: bankId, counterparty: '哥哥' });
      document.querySelector('#f-party').value = '哥哥';
      document.querySelector('#f-loan-status').value = 'partial';
      document.querySelector('#f-amount').value = '2500';
      document.querySelector('#f-date').value = day;
      document.querySelector('.sheet-close').click();
      await new Promise(r => setTimeout(r, 500));

      App.router.go('home', { date: day });
      await new Promise(r => setTimeout(r, 150));
      const rows = App.balance.daySummary(day).transactions;
      const repay = rows.find(t => t.type === 'loanRepay');
      return {
        repay,
        count: rows.length,
        loanCount: App.store.getState().transactions.filter(t => t.type === 'loan').length,
        detail: document.querySelector('#day-detail').textContent,
        rowHtml: document.querySelector('#day-detail').innerHTML,
        monthly: App.balance.monthSummary('2026-12'),
        bank: App.store.accountById(bankId).balance,
        asset: App.balance.totals().asset,
        sourceTxId: repay && repay.sourceTxId,
        expectedTxId: txId
      };
    }, { ...base, ...loan, day });
    assert.strictEqual(partial.count, 1, '当天应只看到一条还款流水');
    assert.ok(partial.repay, '部分结算应生成还款流水');
    assert.strictEqual(partial.repay.amount, 250000, '还款流水金额应为 2500');
    assert.strictEqual(partial.repay.date, day, '还款流水应使用记账页选择的日期');
    assert.strictEqual(partial.repay.sourceTxId, partial.expectedTxId, '还款流水应指回原借款');
    assert.strictEqual(partial.loanCount, 1, '结算不能新增借款本金流水');
    assert.ok(partial.detail.includes('还款 · 哥哥'), '日流水里应显示还款对象');
    assert.ok(partial.detail.includes('2,500.00'), '日流水里应显示还款金额');
    assert.ok(partial.rowHtml.includes('data-repay="' + partial.expectedTxId + '"'), '还款行应有可识别的结算标记');
    assert.strictEqual(partial.monthly.income, 0, '还款不是新的收入，不能计入月收入');
    assert.strictEqual(partial.monthly.expense, 0, '还款不是新的支出，不能计入月支出');
    assert.strictEqual(partial.bank, 1250000, '资金账户应收到 2500 还款');
    assert.strictEqual(partial.asset, base.asset, '还款只把借款换成现金，总资产不变');

    // 再还一次，应新增第二条还款流水；撤销最近一次结算后该行消失
    const second = await page.evaluate(async ({ bankId, day }) => {
      App.pages.add();
      document.querySelector('[data-type="loan"]').click();
      await new Promise(r => setTimeout(r, 60));
      Object.assign(App.pages.record.getDraft(), { loanDirection: 'lend', accountId: bankId, counterparty: '哥哥' });
      document.querySelector('#f-party').value = '哥哥';
      document.querySelector('#f-loan-status').value = 'partial';
      document.querySelector('#f-amount').value = '1500';
      document.querySelector('#f-date').value = day;
      document.querySelector('.sheet-close').click();
      await new Promise(r => setTimeout(r, 500));
      const before = App.loans.repaymentFlow(day).map(r => r.amount);
      const tx = App.store.getState().transactions.find(t => t.type === 'loan');
      await App.loans.reopen(tx.id);
      return { before, after: App.loans.repaymentFlow(day).map(r => r.amount) };
    }, { ...base, day });
    assert.deepStrictEqual(second.before, [250000, 150000], '两次部分还款应各有独立流水');
    assert.deepStrictEqual(second.after, [250000], '撤销最近一次结算应同时移除对应还款流水');

    assert.deepStrictEqual(errors, [], '不应有异常: ' + errors.join(','));
    await ctx.close();
    console.log('P30 还款流水测试通过');
    process.exit(0);
  } catch (e) {
    try { await ctx.close(); } catch (_) { }
    console.error('P30 失败:', e.stack || e.message);
    process.exit(1);
  }
})();
