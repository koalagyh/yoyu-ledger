/**
 * P60 返回与退出：横滑先关弹层/回首页；首页同方向连续两次才询问退出。
 */
const assert = require('assert');
const { launchPersistent, makeProfile, fileUrl } = require('./helpers/browser');

(async () => {
  const ctx = await launchPersistent(makeProfile('p60-nav'));
  try {
    const page = await ctx.newPage({ viewport: { width: 480, height: 860 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(fileUrl('index.html'));
    await page.waitForFunction(() => window.__APP_READY__ === true);

    await page.evaluate(() => {
      window.__exited = false;
      window.NativeLedger = { exitApp: function () { window.__exited = true; } };
    });

    // 非首页：一次返回直接回首页
    const fromAccount = await page.evaluate(() => {
      App.router.go('accounts');
      const handled = App.nav.back();
      return { handled, tab: App.router.current() };
    });
    assert.strictEqual(fromAccount.handled, true, '账户页返回应被消费');
    assert.strictEqual(fromAccount.tab, 'home', '账户页返回应回首页');

    // 弹层优先关闭
    const sheet = await page.evaluate(() => {
      App.pages.budgets.openPanel();
      return { opened: !!document.querySelector('.sheet-mask') };
    });
    assert.strictEqual(sheet.opened, true);
    const fromSheet = await page.evaluate(() => ({
      handled: App.nav.back(),
      closed: !document.querySelector('.sheet-mask')
    }));
    assert.strictEqual(fromSheet.handled, true, '返回应先关弹层');
    assert.strictEqual(fromSheet.closed, true, '弹层应被关闭');

    // 首页第一下左滑：不退出、不弹确认
    const box = await page.locator('#month-label').boundingBox();
    assert.ok(box, '首页应有月份标题作为滑动起点');
    const y = Math.round(box.y + box.height / 2);
    const x = Math.round(box.x + box.width / 2);
    async function swipeLeft() {
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x - 120, y, { steps: 8 });
      await page.mouse.up();
      await page.waitForTimeout(80);
    }
    await swipeLeft();
    const first = await page.evaluate(() => ({
      modal: !!document.querySelector('.modal-mask'),
      exited: window.__exited
    }));
    assert.strictEqual(first.modal, false, '首页第一次左滑不应直接弹退出');
    assert.strictEqual(first.exited, false);

    // 同方向第二下：询问确认，点确认才调用原生退出
    await swipeLeft();
    await page.waitForSelector('.modal-mask');
    const msg = await page.textContent('.modal-msg');
    assert.ok(msg.includes('退出'), '首页第二次同方向滑动应询问退出：' + msg);
    await page.click('.modal-actions [data-yes]');
    await page.waitForTimeout(80);
    const exited = await page.evaluate(() => window.__exited);
    assert.strictEqual(exited, true, '确认后应调用原生退出');

    assert.deepStrictEqual(errors, [], '不应有 JS 报错：' + errors.join(' | '));
    console.log('P60 返回与双击退出：通过');
  } finally {
    await ctx.close();
  }
})().catch(e => {
  console.error(e);
  process.exit(1);
});
