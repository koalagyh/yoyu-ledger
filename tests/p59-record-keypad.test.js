/**
 * P59 记账页：分类图标网格、内置数字键盘、账户选择弹层、转账布局、AI 图标建议。
 */
const assert = require('assert');
const { launchPersistent, makeProfile, fileUrl } = require('./helpers/browser');

(async () => {
  const ctx = await launchPersistent(makeProfile('p59-keypad'));
  try {
    const page = await ctx.newPage({ viewport: { width: 480, height: 860 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(fileUrl('index.html'));
    await page.waitForFunction(() => window.__APP_READY__ === true);
    await page.evaluate(() => App.pages.add());
    await page.waitForSelector('.rec-keypad');

    const shape = await page.evaluate(() => {
      const keys = Array.prototype.map.call(document.querySelectorAll('.rec-key'), b => b.getAttribute('data-key'));
      return {
        keys,
        cats: document.querySelectorAll('.cat-grid .cat-item[data-cat]').length,
        icons: document.querySelectorAll('.cat-grid .cat-icon').length,
        iconLabels: Array.prototype.map.call(document.querySelectorAll('.cat-grid .cat-icon'), e => e.getAttribute('data-icon')),
        hasAmount: !!document.querySelector('#f-amount'),
        hasDate: !!document.querySelector('#f-date')
      };
    });
    for (const k of ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '+', '-', '*', '/', 'back', 'ac', 'done']) {
      assert.ok(shape.keys.includes(k), '数字键盘缺少按键 ' + k);
    }
    assert.ok(shape.cats > 0 && shape.icons === shape.cats, '每个大类应有图标');
    assert.ok(shape.iconLabels.every(Boolean), '图标不应为空');
    assert.ok(shape.hasAmount && shape.hasDate, '金额与日期栏应保留');

    // 输入备注时隐藏自定义键盘，避免遮住备注；点回金额再显示
    await page.click('#f-note');
    await page.waitForTimeout(60);
    const noteMode = await page.evaluate(() => getComputedStyle(document.querySelector('.rec-keypad')).display === 'none');
    assert.strictEqual(noteMode, true, '备注聚焦时应隐藏数字键盘');
    await page.click('#f-amount');
    await page.waitForTimeout(60);
    const amountMode = await page.evaluate(() => getComputedStyle(document.querySelector('.rec-keypad')).display !== 'none');
    assert.strictEqual(amountMode, true, '回到金额栏应恢复数字键盘');

    // 展开全部分类并选一个小类后，上半区仍可滚动，底部键盘完整可见
    await page.click('#cat-more');
    await page.waitForTimeout(60);
    await page.click('.cat-grid .cat-item[data-cat]');
    await page.waitForTimeout(80);
    const layout = await page.evaluate(() => {
      const scroll = document.querySelector('.rec-scroll');
      const keypad = document.querySelector('.rec-keypad');
      const entry = document.querySelector('.rec-entry');
      const sheet = document.querySelector('.sheet');
      scroll.scrollTop = 200;
      return {
        scrollable: scroll.scrollHeight > scroll.clientHeight + 10,
        scrolled: scroll.scrollTop > 0,
        keypadBottom: keypad.getBoundingClientRect().bottom,
        entryBottom: entry.getBoundingClientRect().bottom,
        sheetBottom: sheet.getBoundingClientRect().bottom,
        innerHeight: window.innerHeight
      };
    });
    assert.strictEqual(layout.scrollable, true, '展开分类后上半区应可滚动');
    assert.strictEqual(layout.scrolled, true, '小分类区应能往下滚');
    assert.ok(layout.keypadBottom <= layout.innerHeight, '键盘不应被挤出屏幕：' + JSON.stringify(layout));
    assert.ok(layout.entryBottom <= layout.sheetBottom + 2, '输入区不应溢出弹层');

    // 数字键盘能算 7 + 8 = 15，点「完成」直接保存
    await page.click('.cat-grid .cat-item[data-cat]');
    await page.click('.rec-key[data-key="ac"]');
    await page.click('.rec-key[data-key="7"]');
    await page.click('.rec-key[data-key="+"]');
    await page.click('.rec-key[data-key="8"]');
    await page.click('.rec-key[data-key="+"]');
    const display = await page.inputValue('#f-amount');
    assert.strictEqual(display, '15', '键盘应算出 7+8=15，实际 ' + display);
    await page.click('.rec-key[data-key="done"]');
    await page.waitForFunction(() => App.store.getState().transactions.some(t => t.amount === 1500), { timeout: 5000 });

    // 账户选择弹层：搜索 + 最近使用 + 选中回填
    await page.evaluate(() => App.pages.add());
    await page.waitForSelector('[data-picker]');
    await page.click('[data-picker]');
    await page.waitForSelector('#acc-search');
    const picker = await page.evaluate(() => ({
      rows: document.querySelectorAll('.acc-pick-row[data-pick-account]').length,
      accounts: App.store.getState().accounts.filter(a => a.type !== 'loan' && !a.archived).length,
      hasNone: !!document.querySelector('.acc-pick-row.none')
    }));
    assert.ok(picker.rows >= 2 && picker.hasNone, '账户弹层应列出账户和「不选择账户」');
    const target = await page.evaluate(() => {
      const row = document.querySelectorAll('.acc-pick-row[data-pick-account]')[1];
      row.click();
      return row.getAttribute('data-pick-account');
    });
    await page.waitForTimeout(120);
    const picked = await page.evaluate(() => App.pages.record.getDraft().accountId);
    assert.strictEqual(picked, target, '点弹层账户应回填草稿');

    // AI 根据备注给出分类图标建议，点一下采用，不擅自改分类
    await page.fill('#f-note', '午餐');
    await page.waitForTimeout(120);
    const suggest = await page.evaluate(() => ({
      shown: !!document.querySelector('[data-ai-cat]'),
      categoryId: App.pages.record.getDraft().categoryId
    }));
    assert.strictEqual(suggest.shown, true, '输入「午餐」应出现 AI 分类建议');
    assert.strictEqual(suggest.categoryId, null, 'AI 只建议，不应擅自改分类');
    await page.click('[data-ai-cat]');
    await page.waitForTimeout(80);
    assert.ok(await page.evaluate(() => !!App.pages.record.getDraft().categoryId), '点建议后应采用分类');

    // 转账布局：两个账户选择区 + 两个快捷入口
    await page.click('[data-type="transfer"]');
    await page.waitForTimeout(100);
    const transfer = await page.evaluate(() => ({
      tiles: document.querySelectorAll('.acc-pick .acc-tile').length,
      rows: Array.prototype.map.call(document.querySelectorAll('.rec-account-row'), e => e.textContent),
      chips: document.querySelectorAll('[data-picker]').length,
      parties: !!document.querySelector('#f-from-party') && !!document.querySelector('#f-to-party')
    }));
    assert.strictEqual(transfer.tiles, 0, '转账不应平铺账户');
    assert.strictEqual(transfer.chips, 2, '转账应有两个账户选择入口');
    assert.ok(transfer.rows.some(x => x.includes('转出账户')) && transfer.rows.some(x => x.includes('转入账户')));
    assert.strictEqual(transfer.parties, true, '转账应有转出人/转入人');

    assert.deepStrictEqual(errors, [], '不应有 JS 报错：' + errors.join(' | '));
    console.log('P59 记账页数字键盘与分类选择：通过');
  } finally {
    await ctx.close();
  }
})().catch(e => {
  console.error(e);
  process.exit(1);
});
