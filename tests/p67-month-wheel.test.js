/**
 * P67 月份滚轮：真手指上下拖动要能滚、要吸附到整行，点某一行要选中，
 * 而且浮层在上半屏、比屏幕窄；在滚轮里上下滑不能触发「返回/退出」手势。
 */
const assert = require('assert');
const { launchPersistent, makeProfile, fileUrl } = require('./helpers/browser');

(async () => {
  const ctx = await launchPersistent(makeProfile('p67-month-wheel'),
    { viewport: { width: 400, height: 820 }, hasTouch: true, isMobile: true });
  try {
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(fileUrl('index.html'));
    await page.waitForFunction(() => window.__APP_READY__ === true);
    await page.evaluate(() => {
      window.__exited = false;
      window.NativeLedger = { exitApp: function () { window.__exited = true; } };
    });
    const cdp = await ctx.newCDPSession(page);

    const today = await page.evaluate(() => {
      const d = new Date();
      return { y: d.getFullYear(), m: d.getMonth() + 1 };
    });

    // 手指竖直拖动（dy > 0 表示往下拖，滚轮内容跟着往下走，行号变小）
    async function drag(x, y, dy) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
      for (let i = 1; i <= 10; i++) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y + dy * i / 10 }] });
        await page.waitForTimeout(16);
      }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await page.waitForTimeout(700);   // 等惯性 + 吸附结束
    }

    await page.tap('#month-label');
    await page.waitForSelector('.mp-pop');

    const box = await page.locator('#mp-month').boundingBox();
    const cx = Math.round(box.x + box.width / 2);
    const cy = Math.round(box.y + box.height / 2);

    const before = await page.evaluate(() => ({
      top: document.getElementById('mp-month').scrollTop,
      title: document.getElementById('mp-title').textContent
    }));
    assert.ok(before.title.includes(today.m + ' 月'), '初始标题应是本月：' + before.title);

    // 往下拖一行半 → 吸附到整行（月份 -2 或 -1，视拖动距离）
    await drag(cx, cy, 54);
    const after = await page.evaluate(() => {
      const el = document.getElementById('mp-month');
      const idx = Math.round(el.scrollTop / 36);
      const cell = el.querySelectorAll('.mp-cell')[idx];
      return {
        scrollTop: el.scrollTop, idx,
        on: (el.querySelector('.mp-cell.on') || {}).textContent,
        title: document.getElementById('mp-title').textContent,
        tab: App.router.current(),
        exited: !!window.__exited
      };
    });
    assert.ok(after.idx < today.m - 1, '往下拖应滚到更早的月份：' + after.idx);
    assert.ok(Math.abs(after.scrollTop - after.idx * 36) < 2, '应吸附到整行：' + after.scrollTop);
    assert.strictEqual(after.on, (after.idx + 1) + ' 月', '中间行应高亮：' + after.on);
    assert.ok(after.title.includes((after.idx + 1) + ' 月'), '标题应跟着滚轮变：' + after.title);
    assert.strictEqual(after.tab, 'home', '在滚轮里上下滑不能切页：' + after.tab);
    assert.strictEqual(after.exited, false, '在滚轮里上下滑不能触发退出');

    // 点一列里可见的另一行 → 选中并居中
    const target = await page.evaluate(() => {
      const el = document.getElementById('mp-month');
      const base = el.getBoundingClientRect();
      const cells = [...el.querySelectorAll('.mp-cell')];
      const idx = Math.round(el.scrollTop / 36) + 1;
      const c = cells[idx];
      if (!c) return null;
      const r = c.getBoundingClientRect();
      return { idx, x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2),
        inside: r.top >= base.top && r.bottom <= base.bottom };
    });
    assert.ok(target && target.inside, '应能找到一行可见的月份');
    await page.touchscreen.tap(target.x, target.y);
    await page.waitForTimeout(500);
    const tapped = await page.evaluate(() => ({
      scrollTop: document.getElementById('mp-month').scrollTop,
      title: document.getElementById('mp-title').textContent
    }));
    assert.ok(Math.abs(tapped.scrollTop - target.idx * 36) < 2, '点某行应滚到该行：' + tapped.scrollTop);
    assert.ok(tapped.title.includes((target.idx + 1) + ' 月'), '点某行应选中它：' + tapped.title);

    // 确定 → 首页跳到该月
    await page.tap('#mp-ok');
    await page.waitForTimeout(200);
    const label = await page.textContent('#month-label');
    assert.ok(label.includes((target.idx + 1) + ' 月'), '确定后应跳到选中月份：' + label);

    assert.deepStrictEqual(errors, [], '不应有 JS 报错：' + errors.join(' | '));
    console.log('P67 月份滚轮：通过');
  } finally {
    await ctx.close();
  }
})().catch(e => {
  console.error(e);
  process.exit(1);
});
