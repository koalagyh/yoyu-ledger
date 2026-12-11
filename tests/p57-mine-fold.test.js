/**
 * P57 我的页卡片折叠：每张卡片右上角「显示全部」，默认正文最多两行，点开完整显示，再点收回。
 */
const assert = require('assert');
const { launchPersistent, makeProfile, fileUrl } = require('./helpers/browser');

(async () => {
  const ctx = await launchPersistent(makeProfile('p57-mine-fold'));
  try {
    const page = await ctx.newPage({ viewport: { width: 480, height: 860 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(fileUrl('index.html'));
    await page.waitForFunction(() => window.__APP_READY__ === true);

    // 造多条周期计划，让第一张卡片明显超过两行
    await page.evaluate(async () => {
      await App.db.clearAll();
      App.store.resetForTest();
      await App.store.load();
      const st = App.store.getState();
      const ledgerId = App.store.getVisibleLedgerIds()[0];
      for (let i = 0; i < 5; i++) {
        await App.store.save('recurringRules', {
          id: 'fold-rule-' + i, ledgerId, status: 'active',
          nextRunDate: '2027-01-' + (10 + i), generatedCount: 0,
          rule: { type: 'monthly', days: [10 + i] },
          template: { type: 'expense', amount: 1142 + i, accountId: st.accounts[0].id, categoryId: null }
        });
      }
      App.router.go('mine');
    });
    await page.waitForSelector('#view .mine-card');

    const folded = await page.evaluate(() => {
      const cards = Array.prototype.slice.call(document.querySelectorAll('#view .mine-card'));
      return cards.map(c => {
        const body = c.querySelector('.mine-card-body');
        const btn = c.querySelector('[data-mine-more]');
        return {
          title: (c.querySelector('h3') || {}).textContent || '',
          label: btn ? btn.textContent.trim() : '',
          maxHeight: getComputedStyle(body).maxHeight,
          overflow: getComputedStyle(body).overflow
        };
      });
    });
    // 自动记账卡片已按需求下线，现在是 7 张卡片
    assert.ok(folded.length >= 7, '每张卡片都应参与折叠，实际 ' + folded.length);
    for (const c of folded) {
      assert.strictEqual(c.label, '显示全部', c.title + ' 右上角应有「显示全部」');
      assert.strictEqual(c.overflow, 'hidden', c.title + ' 未展开时应裁剪内容');
    }
    const rule = folded.find(c => c.title.includes('周期入账计划'));
    assert.ok(rule && parseFloat(rule.maxHeight) <= 41, '正文最多两行，实际 ' + JSON.stringify(rule));

    // 点开后完整显示，按钮变「收起」
    await page.click('#view .mine-card [data-mine-more]');
    await page.waitForTimeout(80);
    const expanded = await page.evaluate(() => {
      const card = document.querySelector('#view .mine-card');
      const body = card.querySelector('.mine-card-body');
      return {
        expanded: card.classList.contains('expanded'),
        label: card.querySelector('[data-mine-more]').textContent.trim(),
        maxHeight: getComputedStyle(body).maxHeight,
        clipped: body.scrollHeight > body.clientHeight + 2
      };
    });
    assert.strictEqual(expanded.expanded, true, '点击应展开');
    assert.strictEqual(expanded.label, '收起', '展开后按钮应变「收起」');
    assert.strictEqual(expanded.maxHeight, 'none', '展开后不应裁剪');
    assert.strictEqual(expanded.clipped, false, '展开后长列表应完整显示');

    // 再点一次收回
    await page.click('#view .mine-card [data-mine-more]');
    await page.waitForTimeout(80);
    const collapsed = await page.evaluate(() => {
      const card = document.querySelector('#view .mine-card');
      return {
        expanded: card.classList.contains('expanded'),
        label: card.querySelector('[data-mine-more]').textContent.trim(),
        clipped: card.querySelector('.mine-card-body').scrollHeight > card.querySelector('.mine-card-body').clientHeight + 2
      };
    });
    assert.strictEqual(collapsed.expanded, false, '再点应收回');
    assert.strictEqual(collapsed.label, '显示全部');
    assert.strictEqual(collapsed.clipped, true, '收回后超长内容应隐藏');

    // 展开后卡片里的原操作按钮仍然可用
    await page.evaluate(() => {
      const card = Array.prototype.slice.call(document.querySelectorAll('#view .mine-card'))
        .find(c => (c.querySelector('h3') || {}).textContent === '账本管理');
      card.querySelector('[data-mine-more]').click();
    });
    await page.click('#ledger-btn');
    await page.waitForSelector('.sheet-head span');
    const sheetTitle = await page.textContent('.sheet-head span');
    assert.ok(sheetTitle.includes('账本管理'), '展开后的操作按钮应可用：' + sheetTitle);

    assert.deepStrictEqual(errors, [], '不应有 JS 报错：' + errors.join(' | '));
    console.log('P57 我的页卡片折叠：通过');
  } finally {
    await ctx.close();
  }
})().catch(e => {
  console.error(e);
  process.exit(1);
});
