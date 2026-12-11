/**
 * P52 流水手势：长按弹「编辑 / 删除」，左滑露出红色删除，点删除要二次确认。
 *
 * 手势用 pointer 事件实现，所以这里用鼠标模拟（触屏走的是同一套逻辑）。
 * 重点防两件事：长按之后紧跟着的 click 不能又打开编辑；滑开状态点一下应先收回。
 */
const assert = require('assert');
const { launchPersistent, makeProfile, fileUrl } = require('./helpers/browser');

async function seedOne(page) {
  return page.evaluate(async () => {
    await App.db.clearAll();
    await App.store.load();
    const st = App.store.getState();
    await App.store.save('transactions', {
      id: 'tx_gesture_1',
      ledgerId: App.store.getVisibleLedgerIds()[0],
      type: 'expense',
      amount: 660,
      categoryId: null,
      accountId: st.accounts[0].id,
      date: App.util.dateStr(),
      note: '手势测试',
      createdAt: Date.now(),
      updatedAt: Date.now()
    });
    App.router.go('home');
    return true;
  });
}

(async () => {
  const ctx = await launchPersistent(makeProfile('p52-tx-gesture'));
  try {
    const page = await ctx.newPage({ viewport: { width: 480, height: 860 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(fileUrl('index.html'));
    await page.waitForFunction(() => window.__APP_READY__ === true);

    // 1) 记账页不再有「保存」按钮
    await seedOne(page);
    const noSave = await page.evaluate(async () => {
      App.pages.add();
      await new Promise(r => setTimeout(r, 200));
      const hasSave = !!document.querySelector('#f-save');
      const hint = (document.body.textContent || '').includes('退出即自动保存');
      document.querySelector('.sheet-close').click();
      return { hasSave, hint };
    });
    assert.strictEqual(noSave.hasSave, false, '记账页不应再有保存按钮');
    assert.strictEqual(noSave.hint, true, '应提示退出即自动保存');

    await page.waitForSelector('#day-detail .tx-row');
    const box = await page.locator('#day-detail .tx-row').first().boundingBox();
    assert.ok(box, '应有流水行');

    // 2) 长按 → 弹出编辑 / 删除
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(650);
    await page.mouse.up();
    await page.waitForTimeout(150);

    const menu = await page.evaluate(() => ({
      open: !!document.querySelector('.sheet-mask'),
      hasEdit: !!document.querySelector('#row-edit'),
      hasDel: !!document.querySelector('#row-del'),
      editingOpened: !!document.querySelector('#record-body')
    }));
    assert.strictEqual(menu.open, true, '长按应弹出操作层');
    assert.strictEqual(menu.hasEdit, true, '应有「编辑」');
    assert.strictEqual(menu.hasDel, true, '应有「删除」');
    assert.strictEqual(menu.editingOpened, false, '长按不应顺带打开编辑页');

    // 3) 点编辑 → 进入编辑流水
    await page.click('#row-edit');
    await page.waitForTimeout(200);
    const editing = await page.evaluate(() => ({
      title: (document.querySelector('.sheet-head span') || {}).textContent || '',
      amount: (document.querySelector('#f-amount') || {}).value || ''
    }));
    assert.ok(editing.title.includes('编辑'), '应进入编辑流水：' + editing.title);
    assert.strictEqual(editing.amount, '6.60', '应带出原金额：' + editing.amount);
    await page.evaluate(() => document.querySelector('.sheet-close').click());
    await page.waitForTimeout(300);

    // 4) 左滑 → 露出删除按钮，行保持滑开
    const box2 = await page.locator('#day-detail .tx-row').first().boundingBox();
    await page.mouse.move(box2.x + box2.width - 40, box2.y + box2.height / 2);
    await page.mouse.down();
    await page.mouse.move(box2.x + box2.width - 130, box2.y + box2.height / 2, { steps: 12 });
    await page.mouse.up();
    await page.waitForTimeout(200);

    const swiped = await page.evaluate(() => {
      const wrap = document.querySelector('.tx-swipe');
      const del = document.querySelector('.tx-del');
      return {
        open: wrap ? wrap.classList.contains('open') : false,
        delVisible: !!del,
        editingOpened: !!document.querySelector('#record-body')
      };
    });
    assert.strictEqual(swiped.delVisible, true, '每行都应有删除按钮（藏在行下面）');
    assert.strictEqual(swiped.open, true, '左滑超过一半应保持滑开');
    assert.strictEqual(swiped.editingOpened, false, '滑动不应打开编辑页');

    // 5) 点红色删除 → 二次确认 → 真删掉
    await page.click('.tx-del');
    await page.waitForTimeout(200);
    const confirm = await page.evaluate(() => ({
      shown: !!document.querySelector('.modal-mask'),
      text: (document.querySelector('.modal-msg') || {}).textContent || ''
    }));
    assert.strictEqual(confirm.shown, true, '删除前应二次确认');
    assert.ok(confirm.text.includes('无法恢复'), '确认文案应说明不可恢复');

    await page.click('.modal-actions [data-yes]');
    await page.waitForTimeout(400);
    const after = await page.evaluate(() => ({
      exists: !!App.store.getState().transactions.find(t => t.id === 'tx_gesture_1'),
      rows: document.querySelectorAll('#day-detail .tx-row').length
    }));
    assert.strictEqual(after.exists, false, '确认后应真的删除');
    assert.strictEqual(after.rows, 0, '列表里不应再有这一行');

    // 6) 触屏：用 CDP 派发真实 touch 事件，验证手机上左滑也能露出删除
    const touchCtx = await launchPersistent(makeProfile('p52-touch'), {
      viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true
    });
    try {
      const touchPage = await touchCtx.newPage();
      const touchErrors = [];
      touchPage.on('pageerror', e => touchErrors.push(e.message));
      await touchPage.goto(fileUrl('index.html'));
      await touchPage.waitForFunction(() => window.__APP_READY__ === true);
      await seedOne(touchPage);
      await touchPage.waitForSelector('#day-detail .tx-row');

      const tbox = await touchPage.locator('#day-detail .tx-row').first().boundingBox();
      const client = await touchCtx.newCDPSession(touchPage);
      const y = Math.round(tbox.y + tbox.height / 2);
      const startX = Math.round(tbox.x + tbox.width - 30);
      await client.send('Input.dispatchTouchEvent', {
        type: 'touchStart', touchPoints: [{ x: startX, y: y }]
      });
      for (let i = 1; i <= 10; i++) {
        await client.send('Input.dispatchTouchEvent', {
          type: 'touchMove', touchPoints: [{ x: startX - i * 12, y: y }]
        });
        await touchPage.waitForTimeout(16);
      }
      await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await touchPage.waitForTimeout(250);

      const touchSwipe = await touchPage.evaluate(() => {
        const wrap = document.querySelector('.tx-swipe');
        return {
          open: wrap ? wrap.classList.contains('open') : false,
          delVisible: !!document.querySelector('.tx-del'),
          touchAction: wrap ? getComputedStyle(wrap).touchAction : ''
        };
      });
      assert.strictEqual(touchSwipe.delVisible, true, '触屏每行也应有删除按钮');
      assert.strictEqual(touchSwipe.open, true, '触屏左滑后应保持滑开：' + JSON.stringify(touchSwipe));
      assert.ok(/pan-y/.test(touchSwipe.touchAction), '滑动容器应声明 touch-action: pan-y');

      // 真机 WebView 点红色按钮不派发 click，必须在 pointerup 上就能删除
      const delBox = await touchPage.locator('.tx-del').boundingBox();
      assert.ok(delBox, '删除按钮应有可点击区域');
      const dx = Math.round(delBox.x + delBox.width / 2);
      const dy = Math.round(delBox.y + delBox.height / 2);
      await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: dx, y: dy }] });
      await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await touchPage.waitForSelector('.modal-mask', { timeout: 3000 });
      const confirmText = await touchPage.textContent('.modal-msg');
      assert.ok(confirmText.includes('无法恢复'), '触屏点删除应弹确认框：' + confirmText);
      await touchPage.click('.modal-actions [data-yes]');
      await touchPage.waitForFunction(() =>
        !App.store.getState().transactions.find(t => t.id === 'tx_gesture_1'), { timeout: 5000 });

      assert.deepStrictEqual(touchErrors, [], '触屏页面不应有 JS 报错：' + touchErrors.join(' | '));
    } finally {
      await touchCtx.close();
    }

    assert.deepStrictEqual(errors, [], '页面不应有 JS 报错：' + errors.join(' | '));
    console.log('P52 流水长按与左滑删除：通过');
  } finally {
    await ctx.close();
  }
})().catch(e => {
  console.error(e);
  process.exit(1);
});
