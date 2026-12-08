/**
 * P63 首页横滑经过底部「+」不应误开记账页，双击退出仍然生效。
 */
const assert = require('assert');
const { launchPersistent, makeProfile, fileUrl } = require('./helpers/browser');

(async () => {
  const ctx = await launchPersistent(makeProfile('p63-swipe'), { viewport: { width: 480, height: 860 } });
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

    async function drag(box, dx) {
      const x = Math.round(box.x + box.width / 2);
      const y = Math.round(box.y + box.height / 2);
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + dx, y, { steps: 8 });
      await page.mouse.up();
      await page.waitForTimeout(100);
    }

    // 从底部「+」开始横滑：算手势，不算点击
    const addBox = await page.locator('[data-tab="add"]').boundingBox();
    assert.ok(addBox, '底部应有加号按钮');
    await drag(addBox, -120);
    const afterNavSwipe = await page.evaluate(() => ({
      tab: App.router.current(),
      sheet: !!document.querySelector('.sheet-mask')
    }));
    assert.strictEqual(afterNavSwipe.sheet, false, '横滑经过加号不应打开记账页');
    assert.strictEqual(afterNavSwipe.tab, 'home');

    // 等过双击窗口后，在首页正常横滑两次仍应询问退出
    await page.waitForTimeout(1500);
    const labelBox = await page.locator('#month-label').boundingBox();
    await drag(labelBox, -120);
    await page.waitForTimeout(100);
    assert.strictEqual(await page.evaluate(() => !!document.querySelector('.modal-mask')), false);
    await drag(labelBox, -120);
    await page.waitForSelector('.modal-mask');
    const msg = await page.textContent('.modal-msg');
    assert.ok(msg.includes('退出'), '两次同方向横滑应询问退出：' + msg);
    await page.click('.modal-actions [data-yes]');
    await page.waitForTimeout(80);
    assert.strictEqual(await page.evaluate(() => window.__exited), true, '确认后应调用退出');

    assert.deepStrictEqual(errors, [], '不应有 JS 报错：' + errors.join(' | '));
    console.log('P63 横滑误触加号修复：通过');
  } finally {
    await ctx.close();
  }
})().catch(e => {
  console.error(e);
  process.exit(1);
});
