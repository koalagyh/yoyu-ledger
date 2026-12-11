const assert = require('assert');
const { launchPersistent, makeProfile, fileUrl } = require('./helpers/browser');

(async () => {
  const profile = makeProfile('p4');
  let ctx = await launchPersistent(profile);
  try {
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(fileUrl('index.html'));
    await page.waitForFunction(() => window.__APP_READY__ === true);
    assert.deepStrictEqual(errors, [], '不应有异常: ' + errors.join(','));

    const r = await page.evaluate(async () => {
      const s = App.store.getState();
      const u = App.util;
      const bank = s.accounts.find(a => a.type === 'bank');
      const cash = s.accounts.find(a => a.type === 'cash');

      await App.store.save('accounts', Object.assign({}, bank, { balance: 1000000 }));
      await App.store.save('accounts', Object.assign({}, cash, { balance: 50000 }));
      const totals1 = App.balance.totals();

      const usd = { id: 'acc-usd', ledgerId: s.ledgers[0].id, name: '美元账户', type: 'bank',
        currency: 'USD', balance: 10000, sort: 9, archived: false, createdAt: Date.now() };
      await App.store.save('accounts', usd);
      await App.store.save('exchangeRates', Object.assign({}, s.exchangeRates.find(x => x.currency === 'USD'), { rateToCNY: 7.2 }));
      const totals2 = App.balance.totals();

      // 借款影响资产/负债
      await App.balance.applyDelta({ type: 'loan', amount: 200000, accountId: bank.id, loanDirection: 'lend' }, 1);
      await App.store.save('transactions', { id: 'loan1', ledgerId: s.ledgers[0].id, type: 'loan',
        amount: 200000, accountId: bank.id, loanDirection: 'lend', loanStatus: 'open', date: u.dateStr(), time: '10:00' });
      const totals3 = App.balance.totals();

      await App.balance.applyDelta({ type: 'loan', amount: 100000, accountId: bank.id, loanDirection: 'borrow' }, 1);
      await App.store.save('transactions', { id: 'loan2', ledgerId: s.ledgers[0].id, type: 'loan',
        amount: 100000, accountId: bank.id, loanDirection: 'borrow', loanStatus: 'open', date: u.dateStr(), time: '11:00' });
      const totals4 = App.balance.totals();

      App.router.go('accounts');
      const viewText = document.getElementById('view').textContent;
      return { totals1, totals2, totals3, totals4, viewText };
    });

    assert.strictEqual(r.totals1.asset, 1050000, '现金+银行卡 = 10500 元');
    assert.strictEqual(r.totals2.asset, 1122000, '加 100 美元按 7.2 折算 = 11220 元');
    assert.strictEqual(r.totals3.asset, 1122000, '借出 2000：账户少 2000，借款栏应收补回，总资产不变');
    assert.strictEqual(r.totals3.loanNet, 200000, '借款栏应显示借出 2000');
    assert.strictEqual(r.totals4.asset, 1122000, '借入 1000：账户多 1000，借款栏应付扣掉，总资产不变');
    assert.strictEqual(r.totals4.liability, 0, '借入的钱进借款栏，不再计入总负债');
    assert.strictEqual(r.totals4.net, 1122000, '借入不改变净资产');
    assert.strictEqual(r.totals4.borrowTotal, 100000, '借款栏应显示借入 1000');
    assert.ok(r.viewText.includes('总资产') && r.viewText.includes('净资产'), '页面应显示资产负债汇总');

    await ctx.close();
    console.log('P4 账户模块测试通过');
    process.exit(0);
  } catch (e) {
    try { await ctx.close(); } catch (_) {}
    console.error('P4 测试失败:', e.stack || e.message);
    process.exit(1);
  }
})();
