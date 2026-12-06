/**
 * 「我的」页账号卡片：未登录可注册登录，登录后显示脱敏手机号、同步状态和换绑入口。
 */
const assert = require('assert');
const { launchPersistent, makeProfile, fileUrl } = require('./helpers/browser');

(async () => {
  const ctx = await launchPersistent(makeProfile('p44-account-ui'));
  try {
    const page = await ctx.newPage({ viewport: { width: 480, height: 860 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    // 账号功能默认关闭，这条测试专门验它，所以先显式打开
    await page.addInitScript(() => { window.LEDGER_CLOUD_ENABLED = true; });
    await page.goto(fileUrl('index.html'));
    await page.waitForFunction(() => window.__APP_READY__ === true);

    await page.evaluate(async () => {
      App.cloud._reset();
      await App.cloud.logout();
      await App.db.clearAll();
      await App.store.load();
      App.router.go('mine');
    });

    // 1) 未登录：卡片有入口
    const guest = await page.evaluate(() => ({
      hasCard: document.body.textContent.includes('账号与同步'),
      btn: (document.querySelector('#account-btn') || {}).textContent || ''
    }));
    assert.strictEqual(guest.hasCard, true, '「我的」应有账号与同步卡片');
    assert.ok(guest.btn.includes('登录'), '未登录应显示登录入口');

    // 2) 打开弹层 → 切到注册 → 发验证码 → 填手机号密码注册
    const reg = await page.evaluate(async () => {
      document.querySelector('#account-btn').click();
      await new Promise(r => setTimeout(r, 200));
      const sheetTitle = (document.querySelector('.sheet-head span') || {}).textContent || '';
      document.querySelector('#ac-switch').click();
      await new Promise(r => setTimeout(r, 200));
      const regTitle = (document.querySelector('.sheet-head span') || {}).textContent || '';
      document.querySelector('#ac-phone').value = '13700137000';
      // 注册必须先拿验证码，演练模式会自动回填
      document.querySelector('#ac-send').click();
      await new Promise(r => setTimeout(r, 300));
      const codeHint = (document.querySelector('#ac-hint') || {}).textContent || '';
      const code = (document.querySelector('#ac-code') || {}).value || '';
      document.querySelector('#ac-pwd').value = 'abc123';
      document.querySelector('#ac-submit').click();
      await new Promise(r => setTimeout(r, 900));
      return {
        sheetTitle, regTitle, codeHint, code,
        sheetGone: !document.querySelector('.sheet-mask'),
        text: document.body.textContent
      };
    });
    assert.ok(reg.sheetTitle.includes('登录'), '首次应打开登录弹层');
    assert.ok(reg.regTitle.includes('注册'), '应能切到注册');
    assert.ok(reg.codeHint.includes('验证码'), '注册应能发送验证码：' + reg.codeHint);
    assert.ok(/^\d{6}$/.test(reg.code), '验证码应自动回填：' + reg.code);
    assert.strictEqual(reg.sheetGone, true, '注册成功后弹层应关闭');
    assert.ok(reg.text.includes('137****7000'), '登录后应显示脱敏手机号');
    assert.ok(reg.text.includes('本机演练'), '未配置云环境时应如实提示只在本机演练');

    // 3) 账号设置里能立即同步、换绑、退出
    const panel = await page.evaluate(async () => {
      document.querySelector('#account-btn').click();
      await new Promise(r => setTimeout(r, 200));
      const has = {
        sync: !!document.querySelector('#ac-sync'),
        rebind: !!document.querySelector('#ac-rebind'),
        logout: !!document.querySelector('#ac-logout')
      };
      document.querySelector('#ac-sync').click();
      await new Promise(r => setTimeout(r, 800));
      const hint = (document.querySelector('#ac-hint') || {}).textContent || '';
      return { has, hint };
    });
    assert.strictEqual(panel.has.sync, true, '应有立即同步');
    assert.strictEqual(panel.has.rebind, true, '应有换绑手机号');
    assert.strictEqual(panel.has.logout, true, '应有退出登录');
    assert.ok(panel.hint.includes('同步完成'), '同步后应给出结果：' + panel.hint);

    // 4) 换绑弹层能发码并换绑
    const rebind = await page.evaluate(async () => {
      document.querySelector('#ac-rebind').click();
      await new Promise(r => setTimeout(r, 200));
      document.querySelector('#rb-phone').value = '13600136000';
      document.querySelector('#rb-send').click();
      await new Promise(r => setTimeout(r, 300));
      const hint = (document.querySelector('#rb-hint') || {}).textContent || '';
      document.querySelector('#rb-submit').click();
      await new Promise(r => setTimeout(r, 600));
      return { hint, text: document.body.textContent, phone: App.cloud.status().phone };
    });
    assert.ok(rebind.hint.includes('验证码'), '演练模式应回显验证码');
    assert.strictEqual(rebind.phone, '13600136000', '换绑后手机号应更新');
    assert.ok(rebind.text.includes('136****6000'), '卡片应显示新手机号');

    assert.deepStrictEqual(errors, [], '不应有异常: ' + errors.join(','));
    await ctx.close();
    console.log('P44 账号界面测试通过');
    process.exit(0);
  } catch (e) {
    try { await ctx.close(); } catch (_) { }
    console.error('P44 失败:', e.stack || e.message);
    process.exit(1);
  }
})();
