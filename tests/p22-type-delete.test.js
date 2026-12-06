/**
 * 验收2-2：账户类型即使有账户在用也能删除（需确认）；删除账户必须弹确认框
 */
const assert = require('assert');
const { launchPersistent, makeProfile, fileUrl } = require('./helpers/browser');

(async () => {
  const ctx = await launchPersistent(makeProfile('p22-type'));
  try {
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(fileUrl('index.html'));
    await page.waitForFunction(() => window.__APP_READY__ === true);

    await page.evaluate(() => App.router.go('accounts'));

    // 1) 类型列表里，有账户在用的「银行卡」也能点删除，且弹确认框
    await page.click('#manage-types');
    await page.waitForSelector('[data-deltype]');
    const before = await page.evaluate(() => {
      const b = document.querySelector('[data-deltype="bank"]');
      return { disabled: b.disabled, text: b.closest('.rule-row').textContent };
    });
    assert.strictEqual(before.disabled, false, '有账户在用的类型也不应被禁用');
    assert.ok(before.text.includes('账户在用'), '应提示有多少账户在用，实际：' + before.text);

    await page.evaluate(() => document.querySelector('[data-deltype="bank"]').click());
    await page.waitForSelector('.modal [data-yes]');
    const confirmText = await page.textContent('.modal-msg');
    assert.ok(confirmText.includes('确定要删除类型'), '删除类型要确认，实际：' + confirmText);
    assert.ok(confirmText.includes('账户会保留'), '应说明账户不会跟着删，实际：' + confirmText);

    // 取消时类型还在
    await page.click('.modal [data-no]');
    await page.waitForTimeout(150);
    assert.ok(await page.evaluate(() => App.store.accountTypes().some(t => t.id === 'bank')), '取消后类型应保留');

    // 确认后类型删除，但账户还在
    await page.evaluate(() => document.querySelector('[data-deltype="bank"]').click());
    await page.click('.modal [data-yes]');
    await page.waitForTimeout(300);
    const after = await page.evaluate(() => ({
      typeGone: !App.store.accountTypes().some(t => t.id === 'bank'),
      accountStill: App.store.getState().accounts.some(a => a.type === 'bank')
    }));
    assert.ok(after.typeGone, '确认后类型应被删除');
    assert.ok(after.accountStill, '类型删除不应连带删掉账户');

    // 2) 账户页把原「银行卡」账户放到「其他」分组
    await page.evaluate(() => {
      Array.prototype.slice.call(document.querySelectorAll('.sheet-mask')).forEach(m => m.remove());
      App.router.go('accounts');
    });
    await page.waitForTimeout(150);
    const grouped = await page.evaluate(() => {
      const cards = Array.from(document.querySelectorAll('.card'));
      const other = cards.find(c => c.querySelector('.group-title') && c.querySelector('.group-title').textContent.includes('其他'));
      return { hasOther: !!other, text: other ? other.textContent : '' };
    });
    assert.ok(grouped.hasOther, '被删类型的账户应归到「其他」');
    assert.ok(grouped.text.includes('银行卡'), '账户名仍应显示，实际：' + grouped.text);

    // 3) 编辑这个账户时，原来的类型值不能被悄悄改掉
    const preserved = await page.evaluate(async () => {
      const row = Array.from(document.querySelectorAll('.acc-row')).find(r => r.textContent.includes('银行卡'));
      row.click();
      await new Promise(r => setTimeout(r, 120));
      const sel = document.querySelector('#a-type');
      return { value: sel.value, option: sel.options[sel.selectedIndex].textContent };
    });
    assert.strictEqual(preserved.value, 'bank', '编辑时应保留原类型值');
    assert.ok(preserved.option.includes('原类型'), '应标注这是已删除的原类型，实际：' + preserved.option);
    await page.evaluate(() => document.querySelector('.sheet-close').click());

    // 4) 删除账户必须弹确认框，取消不删、确认才删
    const delFlow = await page.evaluate(async () => {
      const s = App.store.getState();
      const acc = s.accounts.find(a => a.type === 'bank');
      const before = App.store.getState().accounts.length;
      const row = Array.from(document.querySelectorAll('.acc-row')).find(r => r.textContent.includes('银行卡'));
      row.click();
      await new Promise(r => setTimeout(r, 120));
      document.querySelector('#a-del').click();
      await new Promise(r => setTimeout(r, 120));
      const msg = document.querySelector('.modal-msg') ? document.querySelector('.modal-msg').textContent : '';
      document.querySelector('.modal [data-no]').click();
      await new Promise(r => setTimeout(r, 120));
      const afterCancel = App.store.getState().accounts.length;

      row.click();
      await new Promise(r => setTimeout(r, 120));
      document.querySelector('#a-del').click();
      await new Promise(r => setTimeout(r, 120));
      document.querySelector('.modal [data-yes]').click();
      await new Promise(r => setTimeout(r, 300));
      return { msg, before, afterCancel, afterYes: App.store.getState().accounts.length, id: acc.id };
    });
    assert.ok(delFlow.msg.includes('确定要删除账户'), '删除账户应弹确认框，实际：' + delFlow.msg);
    assert.strictEqual(delFlow.afterCancel, delFlow.before, '取消后账户应保留');
    assert.strictEqual(delFlow.afterYes, delFlow.before - 1, '确认后账户应被删除');

    assert.deepStrictEqual(errors, [], '不应有异常: ' + errors.join(','));
    await ctx.close();
    console.log('P22 类型删除与账户确认测试通过');
    process.exit(0);
  } catch (e) {
    try { await ctx.close(); } catch (_) { }
    console.error('P22 失败:', e.stack || e.message);
    process.exit(1);
  }
})();
