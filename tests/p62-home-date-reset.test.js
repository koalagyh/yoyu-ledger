/**
 * P62 首页日期：选中某天后切到别的页面，再回首页应默认显示今天。
 */
const assert = require('assert');
const { launchPersistent, makeProfile, fileUrl } = require('./helpers/browser');

(async () => {
  const ctx = await launchPersistent(makeProfile('p62-home-date'));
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

    // 切到账户再返回
    await page.evaluate(() => App.router.go('accounts'));
    await page.waitForTimeout(80);
    await page.evaluate(() => App.nav.back());
    await page.waitForFunction(() => App.router.current() === 'home');
    await page.waitForTimeout(80);
    label = await page.textContent('#day-label');
    assert.ok(label.includes(today), '返回首页应回到今天：期望 ' + today + '，实际 ' + label);
    const selected = await page.evaluate(() => {
      const c = document.querySelector('#cal-grid .cal-cell.selected');
      return c ? c.getAttribute('data-date') : null;
    });
    assert.strictEqual(selected, today, '日历高亮也应回到今天');

    // 从统计、记账等页面回来同样重置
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
        // 走真实返回路径：切换 tab 不记历史，非首页统一回首页
        App.nav.back();
      });
      await page.waitForTimeout(120);
      label = await page.textContent('#day-label');
      assert.ok(label.includes(today), tab + ' 返回后应显示今天：' + label);
    }

    assert.deepStrictEqual(errors, [], '不应有 JS 报错：' + errors.join(' | '));
    console.log('P62 首页日期返回重置：通过');
  } finally {
    await ctx.close();
  }
})().catch(e => {
  console.error(e);
  process.exit(1);
});
