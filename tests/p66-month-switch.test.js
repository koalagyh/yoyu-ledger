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

    // 点年月标题 → 上方弹出 iOS 风格滚轮（年 + 月两列）
    await page.tap('#month-label');
    await page.waitForSelector('.mp-pop');
    const picker = await page.evaluate(() => {
      const pop = document.querySelector('.mp-pop').getBoundingClientRect();
      return {
        title: document.getElementById('mp-title').textContent,
        wheels: document.querySelectorAll('.mp-wheel').length,
        years: document.querySelectorAll('#mp-year .mp-cell').length,
        months: document.querySelectorAll('#mp-month .mp-cell').length,
        active: (document.querySelector('#mp-month .mp-cell.on') || {}).textContent,
        top: pop.top, bottom: pop.bottom, width: pop.width,
        vh: window.innerHeight, vw: window.innerWidth
      };
    });
    assert.ok(picker.title.includes(today.y + ' 年 ' + today.m + ' 月'), '标题应显示当前年月：' + picker.title);
    assert.strictEqual(picker.wheels, 2, '应有年、月两列滚轮');
    assert.ok(picker.years > 30, '年份应能滚很远：' + picker.years);
    assert.strictEqual(picker.months, 12, '月份应有 12 行');
    assert.strictEqual(picker.active, today.m + ' 月', '当前月份应高亮：' + picker.active);
    assert.ok(picker.top < picker.vh / 2, '浮层应在上半屏：top=' + picker.top);
    assert.ok(picker.width <= 280, '浮层应比屏幕小：width=' + picker.width);

    // 滚到上一年：滚动位置按行高吸附，标题跟着变
    await page.evaluate(() => {
      const el = document.getElementById('mp-year');
      const cells = [...el.querySelectorAll('.mp-cell')];
      const idx = cells.findIndex(c => Number(c.getAttribute('data-year')) === new Date().getFullYear() - 1);
      el.scrollTop = idx * 36;
    });
    await page.waitForTimeout(180);
    assert.ok((await page.textContent('#mp-title')).includes((today.y - 1) + ' 年'),
      '滚轮滚到上一年，标题应更新：' + await page.textContent('#mp-title'));

    // 滚到 3 月，点「确定」跳过去
    await page.evaluate(() => { document.getElementById('mp-month').scrollTop = 2 * 36; });
    await page.waitForTimeout(180);
    await page.tap('#mp-ok');
    await page.waitForTimeout(180);
    assert.strictEqual(await page.evaluate(() => document.querySelectorAll('.mp-mask').length), 0, '确定后应关闭浮层');
    assert.strictEqual(await label(), (today.y - 1) + ' 年 3 月', '选完应跳到对应月份');
    assert.ok((await dayLabel()).startsWith((today.y - 1) + '-03-01'), '应定位到该月 1 号：' + await dayLabel());

    // 「本月」+「确定」回到今天
    await page.tap('#month-label');
    await page.waitForSelector('#mp-this');
    await page.tap('#mp-this');
    await page.waitForTimeout(200);
    await page.tap('#mp-ok');
    await page.waitForTimeout(200);
    assert.strictEqual(await label(), today.y + ' 年 ' + today.m + ' 月', '回到本月应回到今天所在月份');

    // 点浮层外面只关闭，不改月份
    await page.tap('#month-label');
    await page.waitForSelector('.mp-pop');
    await page.evaluate(() => document.querySelector('.mp-mask').click());
    await page.waitForTimeout(120);
    assert.strictEqual(await page.evaluate(() => document.querySelectorAll('.mp-mask').length), 0, '点外面应关闭浮层');
    assert.strictEqual(await label(), today.y + ' 年 ' + today.m + ' 月', '关闭浮层不应改变月份');

    // 翻到上个月后切到别的页面再回来，应保留用户翻到的月份，不被重置为今天
    await page.tap('[data-act="prev"]');
    await page.waitForTimeout(120);
    await page.evaluate(() => App.router.go('accounts'));
    await page.waitForTimeout(80);
    await page.evaluate(() => App.nav.back());
    await page.waitForFunction(() => App.router.current() === 'home');
    await page.waitForTimeout(120);
    assert.strictEqual(await label(), prevY + ' 年 ' + prevM + ' 月', '回首页应保留翻到的月份');

    assert.deepStrictEqual(errors, [], '不应有 JS 报错：' + errors.join(' | '));
    console.log('P66 首页翻月与月份选择：通过');
  } finally {
    await ctx.close();
  }
})().catch(e => {
  console.error(e);
  process.exit(1);
});
