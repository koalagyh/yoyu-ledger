/**
 * P65 首页横滑只做「两次退出」：不能翻出记账页，也不能翻出别的 tab。
 * 用真实触摸事件（CDP touch）跑，因为真机上手势走的是 touch 而不是 mouse。
 * 之前两个坑：① 记完账后 add 留在历史栈，首页一滑就弹记账页；② 浏览器在横向拖动开始就把 pointer 事件 cancel 掉，手势根本没生效。
 */
const assert = require('assert');
const { launchPersistent, makeProfile, fileUrl } = require('./helpers/browser');

(async () => {
  const ctx = await launchPersistent(makeProfile('p65-home-swipe'),
    { viewport: { width: 480, height: 860 }, hasTouch: true, isMobile: true });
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

    // 手指横滑：起点固定，分 8 步移动，最后抬手
    async function swipe(x, y, dx) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
      for (let i = 1; i <= 8; i++) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + dx * i / 8, y }] });
      }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await page.waitForTimeout(150);
    }

    const labelBox = await page.locator('#month-label').boundingBox();
    const cx = Math.round(labelBox.x + labelBox.width / 2);
    const cy = Math.round(labelBox.y + labelBox.height / 2);

    // 先记一笔并保存：这一步最容易把记账页留在历史栈里
    await page.tap('[data-tab="add"]');
    await page.waitForSelector('.rec-keypad');
    await page.evaluate(() => document.querySelectorAll('.cat-grid .cat-item[data-cat]')[0].click());
    await page.fill('#f-amount', '12');
    await page.evaluate(() => {
      const done = Array.prototype.find.call(document.querySelectorAll('.rec-key'), b => b.getAttribute('data-key') === 'done');
      done.click();
    });
    await page.waitForTimeout(300);
    const saved = await page.evaluate(() => ({
      tab: App.router.current(),
      sheet: !!document.querySelector('.sheet-mask'),
      depth: App.router.historyDepth()
    }));
    assert.strictEqual(saved.tab, 'home', '保存后应回首页');
    assert.strictEqual(saved.sheet, false, '保存后弹层应关闭');
    assert.strictEqual(saved.depth, 0, '记账是弹层临时页，不该留在历史栈里：' + saved.depth);

    // 首页横滑一次：还是首页，不弹记账页、不弹退出确认
    await swipe(cx, cy, -120);
    const once = await page.evaluate(() => ({
      tab: App.router.current(),
      sheet: !!document.querySelector('.sheet-mask'),
      modal: !!document.querySelector('.modal-mask')
    }));
    assert.strictEqual(once.tab, 'home', '首页横滑一次应仍是首页，实际 ' + once.tab);
    assert.strictEqual(once.sheet, false, '首页横滑不该弹出记账页');
    assert.strictEqual(once.modal, false, '第一次横滑不该弹退出确认');

    // 同方向第二次：询问是否退出；「取消」要能点掉（不能被手势的点击抑制吃掉）
    await swipe(cx, cy, -120);
    await page.waitForSelector('.modal-mask');
    assert.ok((await page.textContent('.modal-msg')).includes('退出'), '第二次同方向横滑应询问退出');
    await page.tap('.modal-actions [data-no]');
    await page.waitForTimeout(150);
    assert.strictEqual(await page.evaluate(() => document.querySelectorAll('.modal-mask').length), 0, '点取消应关闭确认框');

    // 从底部「+」位置横滑：算手势，不算点加号
    const navBox = await page.locator('[data-tab="add"]').boundingBox();
    await swipe(Math.round(navBox.x + navBox.width / 2), Math.round(navBox.y + navBox.height / 2), -120);
    const navSwipe = await page.evaluate(() => ({
      tab: App.router.current(),
      sheet: !!document.querySelector('.sheet-mask')
    }));
    assert.strictEqual(navSwipe.sheet, false, '横滑经过加号不该打开记账页');
    assert.strictEqual(navSwipe.tab, 'home');

    // 但正常点一下加号还得能记账
    await page.waitForTimeout(500);
    await page.tap('[data-tab="add"]');
    await page.waitForTimeout(300);
    assert.strictEqual(await page.evaluate(() => !!document.querySelector('.sheet-mask')), true, '点加号应打开记账页');
    await page.tap('.sheet-close');
    await page.waitForTimeout(300);

    // 逛过别的 tab 再回首页，横滑也不该翻出那个 tab
    await page.evaluate(() => App.router.go('accounts'));
    await page.waitForTimeout(80);
    await page.evaluate(() => App.router.go('home'));
    await page.waitForTimeout(1600);
    await swipe(cx, cy, 120);
    const afterTabs = await page.evaluate(() => ({
      tab: App.router.current(),
      sheet: !!document.querySelector('.sheet-mask'),
      modal: !!document.querySelector('.modal-mask')
    }));
    assert.strictEqual(afterTabs.tab, 'home', '首页横滑不该翻出刚去过的 tab：' + afterTabs.tab);
    assert.strictEqual(afterTabs.sheet, false, '首页横滑不该弹出记账页');
    assert.strictEqual(afterTabs.modal, false, '切过 tab 后第一次横滑仍不该弹退出');

    // 反方向算另一次，不会立刻触发退出；同方向再来一次才问
    await swipe(cx, cy, 120);
    await page.waitForSelector('.modal-mask');
    assert.ok((await page.textContent('.modal-msg')).includes('退出'));
    await page.tap('.modal-actions [data-yes]');
    await page.waitForTimeout(120);
    assert.strictEqual(await page.evaluate(() => window.__exited), true, '确认后应调用退出');

    assert.deepStrictEqual(errors, [], '不应有 JS 报错：' + errors.join(' | '));
    console.log('P65 首页横滑两次退出（触摸）：通过');
  } finally {
    await ctx.close();
  }
})().catch(e => {
  console.error(e);
  process.exit(1);
});
