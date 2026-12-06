/**
 * 验收 5：负债账户按「欠款」录正数、显示负数；账户类型可自定义增删
 */
const assert = require('assert');
const { launchPersistent, makeProfile, fileUrl } = require('./helpers/browser');

(async () => {
  const ctx = await launchPersistent(makeProfile('p16-liab'));
  try {
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(fileUrl('index.html'));
    await page.waitForFunction(() => window.__APP_READY__ === true);

    // 1) 新增负债账户，填正数 59
    await page.evaluate(() => App.router.go('accounts'));
    await page.click('#add-account');
    await page.waitForSelector('#a-name');
    const labelBefore = await page.textContent('#a-bal-label');
    await page.fill('#a-name', '平安信用卡');
    await page.selectOption('#a-type', 'liability');
    const labelAfter = await page.textContent('#a-bal-label');
    await page.fill('#a-bal', '59');
    await page.click('#a-save');
    await page.waitForTimeout(400);

    assert.ok(labelAfter.includes('欠款'), '选负债类型后应提示填「欠款」正数，实际：' + labelAfter);

    const created = await page.evaluate(() => {
      const a = App.store.getState().accounts.find(x => x.name === '平安信用卡');
      const row = Array.from(document.querySelectorAll('.acc-row')).find(r => r.textContent.includes('平安信用卡'));
      return { balance: a.balance, rowText: row ? row.textContent : '' };
    });
    assert.strictEqual(created.balance, -5900, '录入 59 元欠款，应存为 -5900 分');
    assert.ok(created.rowText.includes('-59.00'), '列表应显示 -59.00，实际：' + created.rowText);

    // 2) 编辑时输入框回显正数（欠款金额），改成 80 后仍存负数
    const edited = await page.evaluate(async () => {
      const row = Array.from(document.querySelectorAll('.acc-row')).find(r => r.textContent.includes('平安信用卡'));
      row.click();
      await new Promise(r => setTimeout(r, 150));
      const shown = document.querySelector('#a-bal').value;
      document.querySelector('#a-bal').value = '80';
      document.querySelector('#a-save').click();
      await new Promise(r => setTimeout(r, 400));
      const a = App.store.getState().accounts.find(x => x.name === '平安信用卡');
      return { shown, balance: a.balance, totals: App.balance.totals() };
    });
    assert.strictEqual(edited.shown, '59', '编辑时应回显正数 59，实际：' + edited.shown);
    assert.strictEqual(edited.balance, -8000, '改成 80 后应存 -8000 分');
    assert.strictEqual(edited.totals.liability, -8000, '总负债应为 -80');

    // 3) 负债账户上记一笔支出（刷卡），欠款应更多
    const spend = await page.evaluate(async () => {
      const s = App.store.getState();
      const card = s.accounts.find(x => x.name === '平安信用卡');
      App.pages.add();
      const d = App.pages.record.getDraft();
      Object.assign(d, { type: 'expense', amount: 2000, accountId: card.id,
        categoryId: s.categories.find(c => c.kind === 'expense' && !c.parentId).id });
      await new Promise(r => { App.pages.record.saveTx(); setTimeout(r, 400); });
      return App.store.getState().accounts.find(x => x.id === card.id).balance;
    });
    assert.strictEqual(spend, -10000, '信用卡消费 20 后欠款变 100，应存 -10000 分');

    // 4) 账户类型：自定义新增
    await page.evaluate(() => { App.router.go('accounts'); });
    await page.click('#manage-types');
    await page.waitForSelector('#new-type');
    await page.fill('#new-type', '公积金');
    await page.click('#add-type');
    await page.waitForFunction(() => Array.from(document.querySelectorAll('#type-list .rule-row')).some(r => r.textContent.includes('公积金')));
    const addedType = await page.evaluate(() => App.store.accountTypes().some(t => t.name === '公积金'));
    assert.ok(addedType, '自定义类型应写入设置');

    // 5) 新类型能用于建账户
    await page.evaluate(() => { document.querySelector('.sheet-close').click(); App.router.go('accounts'); });
    await page.click('#add-account');
    await page.waitForSelector('#a-type');
    const options = await page.evaluate(() => Array.from(document.querySelectorAll('#a-type option')).map(o => o.textContent));
    assert.ok(options.includes('公积金'), '账户表单里应能选到新类型，实际：' + options.join(','));
    await page.evaluate(() => document.querySelector('.sheet-close').click());

    // 6) 删除类型：有账户在用也允许，但要弹确认框（口径已按验收 2-2 调整）
    const delGuard = await page.evaluate(async () => {
      document.querySelector('#manage-types').click();
      await new Promise(r => setTimeout(r, 150));
      const btn = document.querySelector('[data-deltype="bank"]');
      const disabled = btn.disabled;
      btn.click();
      await new Promise(r => setTimeout(r, 150));
      const msg = document.querySelector('.modal-msg') ? document.querySelector('.modal-msg').textContent : '';
      document.querySelector('.modal [data-no]').click();
      await new Promise(r => setTimeout(r, 150));
      return { disabled, msg, stillThere: App.store.accountTypes().some(t => t.id === 'bank') };
    });
    assert.strictEqual(delGuard.disabled, false, '有账户在用的类型也能删除');
    assert.ok(delGuard.msg.includes('确定要删除类型'), '删除类型应弹确认框，实际：' + delGuard.msg);
    assert.ok(delGuard.stillThere, '取消后类型应保留');

    const delFree = await page.evaluate(async () => {
      const btn = Array.from(document.querySelectorAll('[data-deltype]')).find(b => b.getAttribute('data-deltype') !== 'bank');
      const id = btn.getAttribute('data-deltype');
      const name = App.store.accountTypes().find(t => t.id === id).name;
      btn.click();
      await new Promise(r => setTimeout(r, 120));
      document.querySelector('.modal [data-yes]').click();
      await new Promise(r => setTimeout(r, 250));
      return { name, gone: !App.store.accountTypes().some(t => t.id === id) };
    });
    assert.ok(delFree.gone, '确认后类型应能删除（删的是：' + delFree.name + '）');

    assert.deepStrictEqual(errors, [], '不应有异常: ' + errors.join(','));
    await ctx.close();
    console.log('P16 负债符号与账户类型测试通过');
    process.exit(0);
  } catch (e) {
    try { await ctx.close(); } catch (_) { }
    console.error('P16 失败:', e.stack || e.message);
    process.exit(1);
  }
})();
