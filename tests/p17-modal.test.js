/**
 * 验收 6：弹窗居中 + 点余额直接进编辑
 * 之前所有弹层贴在屏幕底部，内容被截断；现在应垂直居中且完整可见。
 */
const assert = require('assert');
const { launchPersistent, makeProfile, fileUrl } = require('./helpers/browser');

(async () => {
  const ctx = await launchPersistent(makeProfile('p17-modal'));
  try {
    const page = await ctx.newPage({ viewport: { width: 480, height: 820 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(fileUrl('index.html'));
    await page.waitForFunction(() => window.__APP_READY__ === true);

    // 1) 记账弹窗应垂直居中、不超出视口
    await page.evaluate(() => App.pages.add());
    await page.waitForSelector('.sheet');
    const box1 = await page.evaluate(() => {
      const r = document.querySelector('.sheet').getBoundingClientRect();
      return { top: r.top, bottom: r.bottom, center: r.top + r.height / 2, vh: window.innerHeight, vw: window.innerWidth, width: r.width, left: r.left };
    });
    assert.ok(Math.abs(box1.center - box1.vh / 2) < 30,
      '弹窗应垂直居中，实际中心 ' + Math.round(box1.center) + '，视口中心 ' + box1.vh / 2);
    assert.ok(box1.top >= 0 && box1.bottom <= box1.vh + 1, '弹窗不应超出视口上下边界');
    assert.ok(box1.width <= box1.vw * 0.95, '弹窗宽度应留边距，实际 ' + Math.round(box1.width));

    // 2) 其它弹层（确认框）也居中
    const modalBox = await page.evaluate(async () => {
      App.ui.confirmBox('测试确认框', () => { });
      await new Promise(r => setTimeout(r, 100));
      const m = document.querySelector('.modal').getBoundingClientRect();
      const res = { center: m.top + m.height / 2, vh: window.innerHeight };
      document.querySelector('.modal [data-no]').click();
      return res;
    });
    assert.ok(Math.abs(modalBox.center - modalBox.vh / 2) < 30, '确认框也应居中');

    // 3) 点账户余额直接进编辑
    const clickBal = await page.evaluate(async () => {
      document.querySelector('.sheet-close').click();
      const s = App.store.getState();
      await App.store.save('accounts', Object.assign({}, s.accounts[0], { balance: -5200 }));
      App.router.go('accounts');
      await new Promise(r => setTimeout(r, 100));
      const row = document.querySelector('.acc-row');
      const name = App.store.accountById(row.getAttribute('data-acc')).name;
      row.querySelector('.acc-balance').click();
      await new Promise(r => setTimeout(r, 150));
      const sheet = document.querySelector('.sheet-head span');
      return { name, title: sheet ? sheet.textContent : '',
        field: document.querySelector('#a-name') ? document.querySelector('#a-name').value : '',
        bal: document.querySelector('#a-bal') ? document.querySelector('#a-bal').value : '' };
    });
    assert.strictEqual(clickBal.title, '编辑账户', '点余额应打开编辑账户');
    assert.strictEqual(clickBal.field, clickBal.name, '应带出被点账户的名称');
    assert.strictEqual(clickBal.bal, '-52', '资产账户的负余额应照实回显 -52，不能变成正数，实际：' + clickBal.bal);

    // 4) 编辑弹窗同样居中
    const box2 = await page.evaluate(() => {
      const r = document.querySelector('.sheet').getBoundingClientRect();
      return { center: r.top + r.height / 2, vh: window.innerHeight, top: r.top, bottom: r.bottom };
    });
    assert.ok(Math.abs(box2.center - box2.vh / 2) < 30, '编辑账户弹窗应居中');
    assert.ok(box2.top >= 0 && box2.bottom <= box2.vh + 1, '编辑账户弹窗应完整可见');

    assert.deepStrictEqual(errors, [], '不应有异常: ' + errors.join(','));
    await ctx.close();
    console.log('P17 弹窗居中测试通过');
    process.exit(0);
  } catch (e) {
    try { await ctx.close(); } catch (_) { }
    console.error('P17 失败:', e.stack || e.message);
    process.exit(1);
  }
})();
