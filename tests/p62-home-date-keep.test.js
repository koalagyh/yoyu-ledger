/**
 * P62 首页日期：选中某天后，记账、切 tab、返回都不再把日期重置为今天；
 * 只有第一次进入还没选过时才是今天。
 */
const assert = require('assert');
const { launchPersistent, makeProfile, fileUrl } = require('./helpers/browser');

(async () => {
  const ctx = await launchPersistent(makeProfile('p62-home-date-keep'));
  try {
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(fileUrl('index.html'));
    await page.waitForFunction(() => window.__APP_READY__ === true);

    const today = await page.evaluate(() => App.util.dateStr());
    const picked = await page.evaluate((today) => {
      const cell = Array.prototype.slice.call(document.querySelectorAll('#cal-grid .cal-cell'))
        .find(c => c.getAttribute('data-date') && c.getAttribute('data-date') !== today);
      if (!cell) return null;
      cell.click();
      return cell.getAttribute('data-date');
    }, today);
    assert.ok(picked, '日历里应有其他日期可选');
    let label = await page.textContent('#day-label');
    assert.ok(label.includes(picked), '点击后应显示所选日期：' + label);

    // 切到账户再返回：保留所选日期
    await page.evaluate(() => App.router.go('accounts'));
    await page.waitForTimeout(80);
    await page.evaluate(() => App.nav.back());
    await page.waitForFunction(() => App.router.current() === 'home');
    await page.waitForTimeout(80);
    label = await page.textContent('#day-label');
    assert.ok(label.includes(picked), '切 tab 返回后应保留所选日期：期望 ' + picked + '，实际 ' + label);
    const selected = await page.evaluate(() => {
      const c = document.querySelector('#cal-grid .cal-cell.selected');
      return c ? c.getAttribute('data-date') : null;
    });
    assert.strictEqual(selected, picked, '日历高亮也应保留');

    // 从统计、我的、记账回来同样保留
    for (const tab of ['stats', 'mine', 'add']) {
      await page.evaluate((t) => {
        if (t === 'add') App.pages.add(); else App.router.go(t);
      }, tab);
      await page.waitForTimeout(80);
      await page.evaluate(() => {
        Array.prototype.slice.call(document.querySelectorAll('.sheet-mask')).forEach(m => {
          const close = m.querySelector('.sheet-close');
          if (close) close.click(); else m.remove();
        });
        App.nav.back();
      });
      await page.waitForTimeout(120);
      label = await page.textContent('#day-label');
      assert.ok(label.includes(picked), tab + ' 返回后应保留所选日期：期望 ' + picked + '，实际 ' + label);
    }

    assert.deepStrictEqual(errors, [], '不应有 JS 报错：' + errors.join(' | '));
    console.log('P62 首页日期保持：通过');
  } finally {
    await ctx.close();
  }
})().catch(e => {
  console.error(e);
  process.exit(1);
});
