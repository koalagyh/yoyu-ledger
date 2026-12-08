/**
 * P66 首页翻月：左右箭头能真正切月（之前被「回到今天」逻辑打回去），
 * 点「2026 年 12 月」能弹出月份选择，选年选月后直接跳过去。
 */
const assert = require('assert');
const { launchPersistent, makeProfile, fileUrl } = require('./helpers/browser');

(async () => {
  const ctx = await launchPersistent(makeProfile('p66-month'), { viewport: { width: 480, height: 860 }, hasTouch: true, isMobile: true });
  try {
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(fileUrl('index.html'));
    await page.waitForFunction(() => window.__APP_READY__ === true);

    const today = await page.evaluate(() => {
      const d = new Date();
      return { y: d.getFullYear(), m: d.getMonth() + 1 };
    });
    const label = () => page.textContent('#month-label');
    const dayLabel = () => page.textContent('#day-label');

    // 初始就是本月
    assert.ok((await label()).includes(today.y + ' 年 ' + today.m + ' 月'), '初始应显示本月：' + await label());

    // 上一月：要真的切过去，不能被重渲染打回今天
    await page.tap('[data-act="prev"]');
    await page.waitForTimeout(120);
    const prevY = today.m === 1 ? today.y - 1 : today.y;
    const prevM = today.m === 1 ? 12 : today.m - 1;
    assert.strictEqual(await label(), prevY + ' 年 ' + prevM + ' 月', '点 ‹ 应切到上一月');
    assert.ok((await dayLabel()).startsWith(prevY + '-' + String(prevM).padStart(2, '0') + '-01'),
      '切到别的月份应默认选 1 号：' + await dayLabel());

    // 再点一次 › 回到本月，继续点要能跨年
    await page.tap('[data-act="next"]');
    await page.waitForTimeout(120);
    assert.strictEqual(await label(), today.y + ' 年 ' + today.m + ' 月', '点 › 应回到本月');
    const nextY = today.m === 12 ? today.y + 1 : today.y;
    const nextM = today.m === 12 ? 1 : today.m + 1;
    await page.tap('[data-act="next"]');
    await page.waitForTimeout(120);
    assert.strictEqual(await label(), nextY + ' 年 ' + nextM + ' 月', '再点 › 应切到下一月（跨年也对）');
    await page.tap('[data-act="prev"]');
    await page.waitForTimeout(120);
    assert.strictEqual(await label(), today.y + ' 年 ' + today.m + ' 月', '点 ‹ 应回到本月');

    // 点年月标题 → 弹月份选择
    await page.tap('#month-label');
    await page.waitForSelector('.mp-grid');
    const picker = await page.evaluate(() => ({
      title: document.querySelector('.sheet-head').textContent,
      year: document.getElementById('mp-year').textContent,
      months: document.querySelectorAll('.mp-item').length,
      active: (document.querySelector('.mp-item.active') || {}).textContent,
      today: (document.querySelector('.mp-item.today') || {}).textContent
    }));
    assert.ok(picker.title.includes('选择月份'), '应弹出月份选择：' + picker.title);
    assert.strictEqual(picker.months, 12, '应列出 12 个月');
    assert.strictEqual(picker.active, today.m + ' 月', '当前月份应高亮：' + picker.active);
    assert.strictEqual(picker.today, today.m + ' 月', '本月应有 today 标记');

    // 切到上一年，再选 3 月
    await page.tap('[data-mp="-1"]');
    await page.waitForTimeout(100);
    assert.strictEqual(await page.textContent('#mp-year'), (today.y - 1) + ' 年', '年份箭头应生效');
    await page.tap('.mp-item[data-month="2"]');
    await page.waitForTimeout(150);
    assert.strictEqual(await page.evaluate(() => document.querySelectorAll('.sheet-mask').length), 0, '选完应关闭弹层');
    assert.strictEqual(await label(), (today.y - 1) + ' 年 3 月', '选月后应跳到对应月份');
    assert.ok((await dayLabel()).startsWith((today.y - 1) + '-03-01'), '应定位到该月 1 号：' + await dayLabel());

    // 「回到本月」
    await page.tap('#month-label');
    await page.waitForSelector('#mp-this');
    await page.tap('#mp-this');
    await page.waitForTimeout(150);
    assert.strictEqual(await label(), today.y + ' 年 ' + today.m + ' 月', '回到本月应回到今天所在月份');

    // 切到别的页面再回来，仍然默认今天（原有规则不能被破坏）
    await page.tap('[data-act="prev"]');
    await page.waitForTimeout(120);
    await page.evaluate(() => App.router.go('accounts'));
    await page.waitForTimeout(80);
    await page.evaluate(() => App.nav.back());
    await page.waitForFunction(() => App.router.current() === 'home');
    await page.waitForTimeout(120);
    assert.strictEqual(await label(), today.y + ' 年 ' + today.m + ' 月', '回首页应回到今天所在月份');

    assert.deepStrictEqual(errors, [], '不应有 JS 报错：' + errors.join(' | '));
    console.log('P66 首页翻月与月份选择：通过');
  } finally {
    await ctx.close();
  }
})().catch(e => {
  console.error(e);
  process.exit(1);
});
