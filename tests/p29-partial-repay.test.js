/**
 * 部分结算：一笔借款分多次还；记账页与借款明细页的「借出 / 部分结算 / 已结清」三种状态
 */
const assert = require('assert');
const { launchPersistent, makeProfile, fileUrl } = require('./helpers/browser');

(async () => {
  const ctx = await launchPersistent(makeProfile('p29-partial'));
  try {
    const page = await ctx.newPage({ viewport: { width: 480, height: 860 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(fileUrl('index.html'));
    await page.waitForFunction(() => window.__APP_READY__ === true);

    const base = await page.evaluate(async () => {
      const bank = App.store.getState().accounts.find(a => a.type === 'bank');
      await App.store.save('accounts', Object.assign({}, bank, { balance: 2000000, name: '招商储蓄卡' }));
      return { bankId: bank.id, asset: App.balance.totals().asset, net: App.balance.totals().net };
    });

    // 记一笔 10000 的借出
    const created = await page.evaluate(async (bankId) => {
      App.pages.add();
      document.querySelector('[data-type="loan"]').click();
      await new Promise(r => setTimeout(r, 60));
      const d = App.pages.record.getDraft();
      Object.assign(d, { loanDirection: 'lend', accountId: bankId, counterparty: '哥哥' });
      document.querySelector('#f-party').value = '哥哥';
      document.querySelector('#f-amount').value = '10000';
      document.querySelector('#f-note').value = '借给哥哥';
      document.querySelector('#f-loan-status').value = 'open';
      document.querySelector('.sheet-close').click();
      await new Promise(r => setTimeout(r, 500));
      const s = App.store.getState();
      const acc = s.accounts.find(a => a.type === 'loan' && a.counterparty === '哥哥');
      const tx = s.transactions.find(t => t.note === '借给哥哥');
      return { accId: acc.id, txId: tx.id, accBalance: acc.balance,
        bank: App.store.accountById(bankId).balance, totals: App.balance.totals() };
    }, base.bankId);
    assert.strictEqual(created.accBalance, 1000000, '借款账户应显示欠我 10000');
    assert.strictEqual(created.bank, 1000000, '资金账户应少 10000');
    assert.strictEqual(created.totals.asset, base.asset, '借款不改变总资产');
    assert.strictEqual(created.totals.lendTotal, 1000000, '借款栏应为 10000');

    // 明细页选「部分结算」还 2500
    const partial1 = await page.evaluate(async (ctxData) => {
      App.router.go('accounts');
      await new Promise(r => setTimeout(r, 120));
      document.querySelector('.acc-row[data-acc="' + ctxData.accId + '"]').click();
      await new Promise(r => setTimeout(r, 120));
      const sel = document.querySelector('[data-loan-action="' + ctxData.txId + '"]');
      sel.value = 'partial';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
      await new Promise(r => setTimeout(r, 100));
      const input = document.querySelector('.modal-mask:not(.sheet-mask) .modal-input');
      const prompt = document.querySelector('.modal-mask:not(.sheet-mask) .modal-msg').textContent;
      input.value = '2500';
      document.querySelector('.modal-mask:not(.sheet-mask) [data-yes]').click();
      await new Promise(r => setTimeout(r, 400));
      const sheet = document.querySelector('.sheet-mask:last-of-type');
      const tx = App.store.getState().transactions.find(t => t.id === ctxData.txId);
      return {
        prompt,
        repaid: tx.repayments ? tx.repayments.reduce((s, r) => s + r.amount, 0) : 0,
        outstanding: App.loans.outstanding(tx),
        status: tx.loanStatus,
        accBalance: App.store.accountById(ctxData.accId).balance,
        bank: App.store.getState().accounts.find(a => a.name === '招商储蓄卡').balance,
        totals: App.balance.totals(),
        body: sheet ? sheet.querySelector('.sheet-body').textContent : ''
      };
    }, created);
    assert.ok(partial1.prompt.includes('未结清'), '部分结算应提示当前未结清金额');
    assert.strictEqual(partial1.repaid, 250000, '应记录本次还款 2500');
    assert.strictEqual(partial1.outstanding, 750000, '应剩 7500 未结清');
    assert.strictEqual(partial1.status, 'open', '未还清时仍是未结清');
    assert.strictEqual(partial1.accBalance, 750000, '借款账户应减到 7500');
    assert.strictEqual(partial1.bank, 1250000, '资金账户应收到 2500 还款');
    assert.strictEqual(partial1.totals.lendTotal, 750000, '借款合计应减到 7500');
    assert.ok(partial1.body.includes('已还') && partial1.body.includes('2,500.00'), '明细应显示累计已还');
    assert.ok(partial1.body.includes('7,500.00'), '明细应显示剩余未结清');

    // 记账页选「部分结算」再还 3000
    const partial2 = await page.evaluate(async () => {
      Array.prototype.slice.call(document.querySelectorAll('.sheet-mask')).forEach(m => m.remove());
      App.pages.add();
      document.querySelector('[data-type="loan"]').click();
      await new Promise(r => setTimeout(r, 60));
      const d = App.pages.record.getDraft();
      Object.assign(d, { loanDirection: 'lend', counterparty: '哥哥' });
      document.querySelector('#f-party').value = '哥哥';
      document.querySelector('#f-amount').value = '3000';
      document.querySelector('#f-loan-status').value = 'partial';
      document.querySelector('.sheet-close').click();
      await new Promise(r => setTimeout(r, 500));
      const tx = App.store.getState().transactions.find(t => t.note === '借给哥哥');
      return { repaid: tx.repayments.reduce((s, r) => s + r.amount, 0),
        outstanding: App.loans.outstanding(tx),
        accBalance: App.store.getState().accounts.find(a => a.type === 'loan').balance,
        bank: App.store.getState().accounts.find(a => a.name === '招商储蓄卡').balance,
        totals: App.balance.totals(),
        count: App.store.getState().transactions.filter(t => t.type === 'loan').length };
    });
    assert.strictEqual(partial2.repaid, 550000, '累计已还应是 5500');
    assert.strictEqual(partial2.outstanding, 450000, '应剩 4500 未结清');
    assert.strictEqual(partial2.accBalance, 450000, '借款账户应减到 4500');
    assert.strictEqual(partial2.bank, 1550000, '资金账户应再收到 3000');
    assert.strictEqual(partial2.totals.lendTotal, 450000, '借款合计应减到 4500');
    assert.strictEqual(partial2.count, 1, '结算不应新增借款流水');

    // 明细页选「已结清」：不用填金额，一次还清剩余
    const full = await page.evaluate(async (ctxData) => {
      App.router.go('accounts');
      await new Promise(r => setTimeout(r, 120));
      document.querySelector('.acc-row[data-acc="' + ctxData.accId + '"]').click();
      await new Promise(r => setTimeout(r, 120));
      const sel = document.querySelector('[data-loan-action="' + ctxData.txId + '"]');
      sel.value = 'settled';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
      await new Promise(r => setTimeout(r, 100));
      const confirm = document.querySelector('.modal-mask:not(.sheet-mask)');
      const msg = confirm.querySelector('.modal-msg').textContent;
      confirm.querySelector('[data-yes]').click();
      await new Promise(r => setTimeout(r, 400));
      const sheet = document.querySelector('.sheet-mask:last-of-type');
      const tx = App.store.getState().transactions.find(t => t.id === ctxData.txId);
      return { msg, status: tx.loanStatus, repaid: tx.repayments.reduce((s, r) => s + r.amount, 0),
        gray: !!(sheet && sheet.querySelector('[data-loan-tx].settled')),
        accBalance: App.store.accountById(ctxData.accId).balance,
        bank: App.store.getState().accounts.find(a => a.name === '招商储蓄卡').balance,
        totals: App.balance.totals() };
    }, created);
    assert.ok(full.msg.includes('4,500.00'), '已结清应提示剩余金额且不用填金额');
    assert.strictEqual(full.status, 'settled', '应标记为已结清');
    assert.strictEqual(full.repaid, 1000000, '累计已还应等于借款本金');
    assert.ok(full.gray, '已结清应置灰');
    assert.strictEqual(full.accBalance, 0, '借款账户应归零');
    assert.strictEqual(full.bank, 2000000, '资金账户应收到全部还款');
    assert.strictEqual(full.totals.lendTotal, 0, '借款合计应归零');

    // 选「借出」恢复未结清，撤销最近一次结算
    const reopened = await page.evaluate(async (ctxData) => {
      const sel = document.querySelector('[data-loan-action="' + ctxData.txId + '"]');
      sel.value = 'open';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
      await new Promise(r => setTimeout(r, 100));
      const confirm = document.querySelector('.modal-mask:not(.sheet-mask)');
      confirm.querySelector('[data-yes]').click();
      await new Promise(r => setTimeout(r, 400));
      const tx = App.store.getState().transactions.find(t => t.id === ctxData.txId);
      return { status: tx.loanStatus, outstanding: App.loans.outstanding(tx),
        accBalance: App.store.accountById(ctxData.accId).balance,
        bank: App.store.getState().accounts.find(a => a.name === '招商储蓄卡').balance,
        totals: App.balance.totals() };
    }, created);
    assert.strictEqual(reopened.status, 'open', '应恢复未结清');
    assert.strictEqual(reopened.outstanding, 450000, '恢复后只剩上次未结清的 4500');
    assert.strictEqual(reopened.accBalance, 450000, '借款账户应恢复到 4500');
    assert.strictEqual(reopened.bank, 1550000, '撤销结算应把 4500 从资金账户扣回');
    assert.strictEqual(reopened.totals.lendTotal, 450000, '借款合计应恢复到 4500');

    // 再借 2000，然后记账页「已结清」一次还清这个人的所有借款（金额都不用填）
    const settleAll = await page.evaluate(async (bankId) => {
      Array.prototype.slice.call(document.querySelectorAll('.sheet-mask')).forEach(m => m.remove());
      App.pages.add();
      document.querySelector('[data-type="loan"]').click();
      await new Promise(r => setTimeout(r, 60));
      Object.assign(App.pages.record.getDraft(), { loanDirection: 'lend', accountId: bankId, counterparty: '哥哥' });
      document.querySelector('#f-party').value = '哥哥';
      document.querySelector('#f-amount').value = '2000';
      document.querySelector('#f-note').value = '再借 2000';
      document.querySelector('#f-loan-status').value = 'open';
      document.querySelector('.sheet-close').click();
      await new Promise(r => setTimeout(r, 500));
      const before = { acc: App.store.getState().accounts.find(a => a.type === 'loan').balance,
        bank: App.store.accountById(bankId).balance };
      App.pages.add();
      document.querySelector('[data-type="loan"]').click();
      await new Promise(r => setTimeout(r, 60));
      Object.assign(App.pages.record.getDraft(), { loanDirection: 'lend', counterparty: '哥哥' });
      document.querySelector('#f-party').value = '哥哥';
      document.querySelector('#f-amount').value = '';
      document.querySelector('#f-loan-status').value = 'settled';
      document.querySelector('.sheet-close').click();
      await new Promise(r => setTimeout(r, 600));
      const s = App.store.getState();
      return { before, accBalance: s.accounts.find(a => a.type === 'loan').balance,
        bank: App.store.accountById(bankId).balance,
        open: s.transactions.filter(t => t.type === 'loan' && t.loanStatus !== 'settled').length,
        totals: App.balance.totals(),
        asset: App.balance.totals().asset };
    }, base.bankId);
    assert.strictEqual(settleAll.before.acc, 650000, '第二笔借款后应共欠 6500');
    assert.strictEqual(settleAll.accBalance, 0, '全部结清后借款账户应归零');
    assert.strictEqual(settleAll.open, 0, '这个人的借款应全部结清');
    assert.strictEqual(settleAll.bank, 2000000, '资金账户应收回全部 10000');
    assert.strictEqual(settleAll.totals.lendTotal, 0, '借款合计应归零');
    assert.strictEqual(settleAll.asset, base.asset, '多次结算后总资产仍不变');

    assert.deepStrictEqual(errors, [], '不应有异常: ' + errors.join(','));
    await ctx.close();
    console.log('P29 部分结算测试通过');
    process.exit(0);
  } catch (e) {
    try { await ctx.close(); } catch (_) { }
    console.error('P29 失败:', e.stack || e.message);
    process.exit(1);
  }
})();
