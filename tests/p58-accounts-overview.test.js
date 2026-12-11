/**
 * P58 账户页：净资产卡片排版、小眼睛隐私开关、账户类型分组折叠、账户行图标。
 */
const assert = require('assert');
const { launchPersistent, makeProfile, fileUrl } = require('./helpers/browser');

(async () => {
  const ctx = await launchPersistent(makeProfile('p58-accounts'));
  try {
    const page = await ctx.newPage({ viewport: { width: 480, height: 860 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(fileUrl('index.html'));
    await page.waitForFunction(() => window.__APP_READY__ === true);
    await page.evaluate(async () => {
      await App.db.clearAll();
      App.store.resetForTest();
      await App.store.load();
      const st = App.store.getState();
      await App.store.save('accounts', {
        id: 'p58-card', ledgerId: App.store.getVisibleLedgerIds()[0],
        name: '测试储蓄卡', type: 'bank', currency: 'CNY', balance: 1234567,
        cardTail: '0001', sort: 99, archived: false, createdAt: Date.now()
      });
      App.router.go('accounts');
    });
    await page.waitForSelector('.net-card');

    const base = await page.evaluate(() => {
      const net = document.querySelector('.net-value');
      const sub = document.querySelector('.net-sub');
      const groups = Array.prototype.slice.call(document.querySelectorAll('.acc-group'));
      return {
        netText: net.textContent,
        netSize: parseFloat(getComputedStyle(net).fontSize),
        subText: sub.textContent,
        loanText: document.querySelector('.loan-line').textContent,
        groupCount: groups.length,
        groupIcons: document.querySelectorAll('.acc-group-icon').length,
        rowIcons: document.querySelectorAll('.acc-icon').length,
        rows: document.querySelectorAll('.acc-row').length,
        firstName: Array.prototype.map.call(document.querySelectorAll('.acc-name'), e => e.textContent)
          .find(x => x.includes('测试储蓄卡')) || ''
      };
    });
    assert.ok(/[\d,]/.test(base.netText), '净资产应有金额：' + base.netText);
    assert.ok(base.netSize >= 24, '净资产数字应足够大：' + base.netSize);
    assert.ok(base.subText.includes('总资产') && base.subText.includes('总负债'), '总资产/总负债应分行显示');
    assert.ok(base.loanText.includes('借款') && base.loanText.includes('借 '), '借款信息应保留');
    assert.ok(base.groupCount >= 2, '应按账户类型分组');
    assert.strictEqual(base.groupIcons, base.groupCount, '每个分组应有图标');
    assert.strictEqual(base.rowIcons, base.rows, '每个账户行应有图标');
    assert.ok(base.firstName.includes('测试储蓄卡'), '默认应显示真实账户名');

    // 小眼睛：隐藏所有资产数字与账户名，再点恢复
    await page.click('[data-privacy-eye]');
    await page.waitForTimeout(80);
    const hidden = await page.evaluate(() => ({
      net: document.querySelector('.net-value').textContent,
      subs: document.querySelector('.net-sub').textContent,
      balances: Array.prototype.map.call(document.querySelectorAll('.acc-balance'), e => e.textContent),
      names: Array.prototype.map.call(document.querySelectorAll('.acc-name'), e => e.textContent),
      groupCounts: Array.prototype.map.call(document.querySelectorAll('.acc-group-head .muted'), e => e.textContent)
    }));
    assert.ok(hidden.net.includes('••••') && !/\d/.test(hidden.net), '净资产应隐藏：' + hidden.net);
    assert.ok(!/\d/.test(hidden.subs), '总资产/总负债应隐藏：' + hidden.subs);
    assert.ok(hidden.balances.length && hidden.balances.every(x => x.includes('••••')), '所有账户余额应隐藏');
    assert.ok(hidden.names.length && hidden.names.every(x => x === '已隐藏'), '所有账户名应隐藏');
    assert.ok(hidden.groupCounts.every(x => !/\d/.test(x)), '分组数量也应隐藏');

    await page.click('[data-privacy-eye]');
    await page.waitForTimeout(80);
    const restored = await page.evaluate(() => ({
      net: document.querySelector('.net-value').textContent,
      name: Array.prototype.map.call(document.querySelectorAll('.acc-name'), e => e.textContent)
        .find(x => x.includes('测试储蓄卡')) || ''
    }));
    assert.ok(/\d/.test(restored.net), '再点应恢复金额');
    assert.ok(restored.name.includes('测试储蓄卡'), '再点应恢复账户名');

    // 分组折叠：点第一组隐藏账户行，再点展开
    const beforeRows = await page.locator('.acc-row').count();
    await page.click('.acc-group-head');
    await page.waitForTimeout(80);
    const collapsed = await page.evaluate(() => ({
      rows: document.querySelectorAll('.acc-row').length,
      chevron: (document.querySelector('.acc-chevron') || {}).textContent || ''
    }));
    assert.ok(collapsed.rows < beforeRows, '折叠后该组账户行应隐藏');
    assert.strictEqual(collapsed.chevron, '▸', '折叠后箭头应朝右');
    await page.click('.acc-group-head');
    await page.waitForTimeout(80);
    const reopened = await page.evaluate(() => ({
      rows: document.querySelectorAll('.acc-row').length,
      chevron: (document.querySelector('.acc-chevron') || {}).textContent || ''
    }));
    assert.strictEqual(reopened.rows, beforeRows, '再点应恢复账户行');
    assert.strictEqual(reopened.chevron, '▾');

    assert.deepStrictEqual(errors, [], '不应有 JS 报错：' + errors.join(' | '));
    console.log('P58 账户总览与隐私开关：通过');
  } finally {
    await ctx.close();
  }
})().catch(e => {
  console.error(e);
  process.exit(1);
});
