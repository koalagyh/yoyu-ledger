/**
 * 验收 3：账户不再平铺列出，只留一个选择入口；点开弹层搜索/选择，最近使用优先。
 */
const assert = require('assert');
const { launchPersistent, makeProfile, fileUrl } = require('./helpers/browser');

(async () => {
  const ctx = await launchPersistent(makeProfile('p14-picker'));
  try {
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(fileUrl('index.html'));
    await page.waitForFunction(() => window.__APP_READY__ === true);

    await page.evaluate(() => App.pages.add());
    await page.waitForSelector('[data-picker]');

    // 1) 记账页不再列出账户平铺卡片，只有一个所选账户入口
    const shape = await page.evaluate(() => ({
      tiles: document.querySelectorAll('.acc-pick .acc-tile').length,
      label: document.querySelector('[data-picker]').textContent.trim(),
      hasAmountRow: !!document.querySelector('#f-amount')
    }));
    assert.strictEqual(shape.tiles, 0, '记账页不应再平铺列出账户');
    assert.ok(shape.label.length > 0, '应显示当前选择的账户');
    assert.strictEqual(shape.hasAmountRow, true, '金额栏应可见');

    // 2) 点入口打开弹层，选第三个账户后回填
    await page.click('[data-picker]');
    await page.waitForSelector('.acc-pick-row[data-pick-account]');
    const picked = await page.evaluate(async () => {
      const rows = Array.prototype.slice.call(document.querySelectorAll('.acc-pick-row[data-pick-account]'));
      const target = rows[2];
      const id = target.getAttribute('data-pick-account');
      target.click();
      await new Promise(r => setTimeout(r, 100));
      return {
        id,
        label: document.querySelector('[data-picker]').textContent.trim(),
        draftId: App.pages.record.getDraft().accountId,
        closed: !document.querySelector('.acc-pick-row[data-pick-account]')
      };
    });
    assert.strictEqual(picked.closed, true, '选完账户应关闭弹层');
    assert.strictEqual(picked.draftId, picked.id, '草稿里的账户应同步更新');
    assert.ok(picked.label.length > 0, '所选账户应显示在金额栏左侧');

    // 3) 记一笔后，该账户排到弹层最前
    const recent = await page.evaluate(async () => {
      const s = App.store.getState();
      const target = s.accounts[2];
      App.pages.add();
      const d = App.pages.record.getDraft();
      d.type = 'expense';
      d.amount = 500;
      d.accountId = target.id;
      d.categoryId = s.categories.find(c => c.kind === 'expense' && !c.parentId).id;
      await new Promise(r => { App.pages.record.saveTx(); setTimeout(r, 400); });
      App.pages.add();
      await new Promise(r => setTimeout(r, 100));
      document.querySelector('[data-picker]').click();
      await new Promise(r => setTimeout(r, 100));
      const first = Array.prototype.slice.call(document.querySelectorAll('.acc-pick-row[data-pick-account]'))
        .find(r => r.getAttribute('data-pick-account'));
      return {
        targetId: target.id,
        firstId: first.getAttribute('data-pick-account'),
        recentIds: (App.store.getState().settings.recentAccountIds || [])
      };
    });
    assert.strictEqual(recent.firstId, recent.targetId, '刚用过的账户应排在弹层第一位');
    assert.strictEqual(recent.recentIds[0], recent.targetId, '最近使用应记进设置');

    // 4) 转账只有两个选择入口，不再平铺账户
    const transfer = await page.evaluate(async () => {
      Array.prototype.slice.call(document.querySelectorAll('.sheet-mask')).forEach(m => m.remove());
      App.pages.add();
      await new Promise(r => setTimeout(r, 100));
      document.querySelector('[data-type="transfer"]').click();
      await new Promise(r => setTimeout(r, 100));
      return {
        tiles: document.querySelectorAll('.acc-pick .acc-tile').length,
        rows: Array.prototype.map.call(document.querySelectorAll('.rec-account-row'), e => e.textContent),
        pickers: document.querySelectorAll('[data-picker]').length
      };
    });
    assert.strictEqual(transfer.tiles, 0, '转账也不应平铺账户');
    assert.strictEqual(transfer.pickers, 2, '转账应有转出/转入两个选择入口');
    assert.ok(transfer.rows.some(x => x.includes('转出账户')) && transfer.rows.some(x => x.includes('转入账户')));

    assert.deepStrictEqual(errors, [], '不应有异常: ' + errors.join(','));
    await ctx.close();
    console.log('P14 账户选择弹层测试通过');
    process.exit(0);
  } catch (e) {
    try { await ctx.close(); } catch (_) { }
    console.error('P14 失败:', e.stack || e.message);
    process.exit(1);
  }
})();
