/**
 * 验收 3：账户选择改为平铺卡片 + 最近使用优先
 * - 不再用下拉列表（手机端不好点）
 * - 每个账户显示名称和余额，选中高亮
 * - 记完账后该账户排到最前面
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
    await page.waitForSelector('.acc-pick .acc-tile');

    // 1) 不再是下拉框，而是一格一个账户
    const shape = await page.evaluate(() => ({
      select: !!document.querySelector('#f-account'),
      tiles: document.querySelectorAll('.acc-pick .acc-tile').length,
      accounts: App.store.getState().accounts.filter(a => !a.archived).length,
      firstName: document.querySelector('.acc-pick .acc-tile .acc-tile-name').textContent,
      hasBalance: /-?[\d,]+\.\d{2}/.test(document.querySelector('.acc-pick .acc-tile').textContent)
    }));
    assert.strictEqual(shape.select, false, '不应再有账户下拉框');
    assert.strictEqual(shape.tiles, shape.accounts, '每个账户一个平铺卡片');
    assert.ok(shape.hasBalance, '卡片上应显示余额');

    // 2) 点卡片切换选中账户
    const picked = await page.evaluate(async () => {
      const tiles = Array.from(document.querySelectorAll('.acc-pick .acc-tile'));
      const target = tiles[2];
      const id = target.getAttribute('data-pick');
      target.click();
      await new Promise(r => setTimeout(r, 100));
      const active = document.querySelector('.acc-pick .acc-tile.active');
      return { id, activeId: active ? active.getAttribute('data-pick') : null, draftId: App.pages.record.getDraft().accountId };
    });
    assert.strictEqual(picked.activeId, picked.id, '点击后应高亮所选账户');
    assert.strictEqual(picked.draftId, picked.id, '草稿里的账户应同步更新');

    // 3) 记一笔后，该账户排到最前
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
      const first = document.querySelector('.acc-pick .acc-tile');
      return {
        targetId: target.id,
        firstId: first.getAttribute('data-pick'),
        recentIds: (App.store.getState().settings.recentAccountIds || [])
      };
    });
    assert.strictEqual(recent.firstId, recent.targetId, '刚用过的账户应排在第一位');
    assert.strictEqual(recent.recentIds[0], recent.targetId, '最近使用应记进设置');

    // 4) 转账有两个独立的账户选择区
    const transfer = await page.evaluate(async () => {
      const tab = document.querySelector('[data-type="transfer"]');
      tab.click();
      await new Promise(r => setTimeout(r, 100));
      const grids = Array.from(document.querySelectorAll('.acc-pick'));
      return {
        count: grids.length,
        fields: grids.map(g => g.getAttribute('data-field')),
        label: Array.from(document.querySelectorAll('.sec-label')).map(s => s.textContent.trim())
      };
    });
    assert.strictEqual(transfer.count, 2, '转账应有转出、转入两个选择区');
    assert.deepStrictEqual(transfer.fields, ['accountId', 'toAccountId'], '两个选择区字段应区分');
    assert.ok(transfer.label.some(t => t.includes('转出账户')) && transfer.label.some(t => t.includes('转入账户')), '应有转出/转入标签');

    assert.deepStrictEqual(errors, [], '不应有异常: ' + errors.join(','));
    await ctx.close();
    console.log('P14 账户平铺选择测试通过');
    process.exit(0);
  } catch (e) {
    try { await ctx.close(); } catch (_) { }
    console.error('P14 失败:', e.stack || e.message);
    process.exit(1);
  }
})();
