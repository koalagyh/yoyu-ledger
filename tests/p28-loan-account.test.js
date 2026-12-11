/**
 * 借款账户：填对方姓名自动建账户、点账户看借款流水、点流水结清后置灰并更新合计
 */
const assert = require('assert');
const { launchPersistent, makeProfile, fileUrl } = require('./helpers/browser');

(async () => {
  const ctx = await launchPersistent(makeProfile('p28-loan-acc'));
  try {
    const page = await ctx.newPage({ viewport: { width: 480, height: 860 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(fileUrl('index.html'));
    await page.waitForFunction(() => window.__APP_READY__ === true);

    const base = await page.evaluate(async () => {
      const s = App.store.getState();
      const bank = s.accounts.find(a => a.type === 'bank');
      await App.store.save('accounts', Object.assign({}, bank, { balance: 1000000, name: '招商储蓄卡' }));
      const t = App.balance.totals();
      return { bankId: bank.id, asset: t.asset, net: t.net };
    });

    // 1) 借出 3000，对方姓名「哥哥」→ 自动生成哥哥借款账户
    const created = await page.evaluate(async (bankId) => {
      App.pages.add();
      const d = App.pages.record.getDraft();
      Object.assign(d, { type: 'loan', loanDirection: 'lend', amount: 300000,
        accountId: bankId, counterparty: '哥哥', note: '借给哥哥' });
      await new Promise(r => { App.pages.record.saveTx(); setTimeout(r, 500); });
      const s = App.store.getState();
      const acc = s.accounts.find(a => a.type === 'loan' && a.counterparty === '哥哥');
      const tx = s.transactions.find(t => t.note === '借给哥哥');
      return {
        acc: acc ? { id: acc.id, name: acc.name, balance: acc.balance, counterparty: acc.counterparty } : null,
        txLoanAccountId: tx && tx.loanAccountId,
        bank: App.store.accountById(bankId).balance,
        totals: App.balance.totals(),
        typeExists: App.store.accountTypes().some(t => t.id === 'loan')
      };
    }, base.bankId);
    assert.ok(created.typeExists, '应存在「借款」账户类型');
    assert.ok(created.acc, '填写对方姓名后应自动生成借款账户');
    assert.strictEqual(created.acc.name, '哥哥借款账户', '借款账户按姓名命名');
    assert.strictEqual(created.acc.balance, 300000, '借出 3000 后借款账户应显示欠我 3000');
    assert.strictEqual(created.txLoanAccountId, created.acc.id, '借款流水应关联到该借款账户');
    assert.strictEqual(created.bank, 700000, '招商储蓄卡应少 3000');
    assert.strictEqual(created.totals.asset, base.asset, '借款账户不能重复计入总资产');
    assert.strictEqual(created.totals.net, base.net, '借款不改变净资产');
    assert.strictEqual(created.totals.loanNet, 300000, '借款栏应为借出 3000');

    // 2) 账户页点借款账户 → 看到对应借款流水
    const detail = await page.evaluate(async (accId) => {
      App.router.go('accounts');
      await new Promise(r => setTimeout(r, 150));
      const view = document.getElementById('view').textContent;
      const row = document.querySelector('.acc-row[data-acc="' + accId + '"]');
      if (row) row.click();
      await new Promise(r => setTimeout(r, 150));
      const sheet = document.querySelector('.sheet-mask:last-of-type');
      return {
        viewHasLoanGroup: view.includes('借款'),
        viewHasAccount: view.includes('哥哥借款账户'),
        title: sheet ? sheet.querySelector('.sheet-head span').textContent : '',
        body: sheet ? sheet.querySelector('.sheet-body').textContent : '',
        rows: sheet ? sheet.querySelectorAll('[data-loan-tx]').length : 0
      };
    }, created.acc.id);
    assert.ok(detail.viewHasLoanGroup, '账户页应有借款分组');
    assert.ok(detail.viewHasAccount, '账户页应列出自动生成的借款账户');
    assert.strictEqual(detail.title, '哥哥借款账户', '点借款账户应打开其明细');
    assert.ok(detail.body.includes('借款流水'), '明细里应列出借款流水');
    assert.strictEqual(detail.rows, 1, '应看到 1 笔借给哥哥的流水');
    assert.ok(detail.body.includes('未结清'), '未结清状态应可见');

    // 3) 点这笔流水 → 确认 → 已结清置灰，借款合计归零
    const settled = await page.evaluate(async (accId) => {
      const row = document.querySelector('[data-loan-tx]');
      row.click();
      await new Promise(r => setTimeout(r, 100));
      const confirm = document.querySelector('.modal-mask:not(.sheet-mask)');
      const msg = confirm ? confirm.querySelector('.modal-msg').textContent : '';
      if (confirm) confirm.querySelector('[data-yes]').click();
      await new Promise(r => setTimeout(r, 350));
      const sheet = document.querySelector('.sheet-mask:last-of-type');
      const t = App.store.getState().transactions.find(x => x.note === '借给哥哥');
      return {
        msg,
        status: t.loanStatus,
        gray: !!(sheet && sheet.querySelector('[data-loan-tx].settled')),
        tag: sheet ? sheet.querySelector('.sheet-body').textContent : '',
        accBalance: App.store.accountById(accId).balance,
        totals: App.balance.totals(),
        bank: App.store.getState().accounts.find(a => a.name === '招商储蓄卡').balance
      };
    }, created.acc.id);
    assert.ok(settled.msg.includes('已结清'), '结清前应有确认框');
    assert.strictEqual(settled.status, 'settled', '点确认后流水应为已结清');
    assert.ok(settled.gray, '已结清流水应置灰');
    assert.ok(settled.tag.includes('已结清'), '明细应显示已结清标记');
    assert.strictEqual(settled.accBalance, 0, '结清后借款账户余额应归零');
    assert.strictEqual(settled.totals.lendTotal, 0, '结清后借款合计应更新');
    assert.strictEqual(settled.totals.asset, base.asset, '结清（对方还钱）不应改变总资产');
    assert.strictEqual(settled.bank, 1000000, '结清借出应把 3000 还回资金账户');

    // 4) 再点一次 → 恢复未结清，合计恢复
    const reopened = await page.evaluate(async (accId) => {
      const row = document.querySelector('[data-loan-tx]');
      row.click();
      await new Promise(r => setTimeout(r, 100));
      const confirm = document.querySelector('.modal-mask:not(.sheet-mask)');
      if (confirm) confirm.querySelector('[data-yes]').click();
      await new Promise(r => setTimeout(r, 350));
      return { balance: App.store.accountById(accId).balance, totals: App.balance.totals() };
    }, created.acc.id);
    assert.strictEqual(reopened.balance, 300000, '恢复未结清后借款账户余额应恢复');
    assert.strictEqual(reopened.totals.lendTotal, 300000, '恢复未结清后借款合计应恢复');

    // 5) 同一人再借入 1000 → 复用同一账户，净欠款变 2000
    const borrow = await page.evaluate(async () => {
      const s = App.store.getState();
      const bankId = s.accounts.find(a => a.name === '招商储蓄卡').id;
      App.pages.add();
      const d = App.pages.record.getDraft();
      Object.assign(d, { type: 'loan', loanDirection: 'borrow', amount: 100000,
        accountId: bankId, counterparty: '哥哥', note: '向哥哥借' });
      await new Promise(r => { App.pages.record.saveTx(); setTimeout(r, 500); });
      const accs = App.store.getState().accounts.filter(a => a.type === 'loan' && a.counterparty === '哥哥');
      return { count: accs.length, balance: accs[0].balance, totals: App.balance.totals() };
    });
    assert.strictEqual(borrow.count, 1, '同一个人的借款应复用同一个借款账户');
    assert.strictEqual(borrow.balance, 200000, '借出 3000 + 借入 1000 后净欠我 2000');
    assert.strictEqual(borrow.totals.loanNet, 200000, '借款净额应更新为 2000');

    // 6) 记账页选已有借款账户 → 自动带入对方姓名
    const picked = await page.evaluate(async (accId) => {
      Array.prototype.slice.call(document.querySelectorAll('.sheet-mask')).forEach(m => m.remove());
      App.pages.add();
      document.querySelector('[data-type="loan"]').click();
      await new Promise(r => setTimeout(r, 100));
      const tile = document.querySelector('.loan-pick [data-pick="' + accId + '"]');
      if (tile) tile.click();
      await new Promise(r => setTimeout(r, 100));
      const d = App.pages.record.getDraft();
      return { tile: !!tile, party: d.counterparty, loanAccountId: d.loanAccountId };
    }, created.acc.id);
    assert.ok(picked.tile, '借款页应平铺已有借款账户供选择');
    assert.strictEqual(picked.party, '哥哥', '点借款账户应带入对方姓名');
    assert.strictEqual(picked.loanAccountId, created.acc.id, '点借款账户应关联到该账户');

    assert.deepStrictEqual(errors, [], '不应有异常: ' + errors.join(','));
    await ctx.close();
    console.log('P28 借款账户测试通过');
    process.exit(0);
  } catch (e) {
    try { await ctx.close(); } catch (_) { }
    console.error('P28 失败:', e.stack || e.message);
    process.exit(1);
  }
})();
