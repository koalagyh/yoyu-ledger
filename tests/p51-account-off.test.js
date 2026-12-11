/**
 * P51 账号功能默认关闭：界面上不留入口，隐私政策如实说明只存本机。
 *
 * 产品决定是「先不做云端账号」，那就要关干净：
 * 不能出现一个点进去发现没开通的按钮，也不能让隐私政策继续宣称会收集手机号。
 * 同时换设备的正路（备份导出/导入）必须还在。
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { launchPersistent, makeProfile, fileUrl } = require('./helpers/browser');

const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

(async () => {
  // 1) 隐私政策与协议要跟产品现状一致
  const privacy = read('PRIVACY.md');
  assert.ok(privacy.includes('当前版本说明'), '隐私政策应有当前版本说明');
  assert.ok(/未开放账号与同步功能/.test(privacy), '应明确说明账号功能未开放');
  assert.ok(/不会上传|只保存在你的设备/.test(privacy), '应说明数据不上传');
  assert.ok(privacy.includes('备份与恢复'), '应给出换设备的替代路径');
  assert.ok(privacy.includes('腾讯云开发'), '预留的云端条款仍应保留，供开放后使用');

  const ctx = await launchPersistent(makeProfile('p51-account-off'));
  try {
    const page = await ctx.newPage({ viewport: { width: 480, height: 860 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(fileUrl('index.html'));
    await page.waitForFunction(() => window.__APP_READY__ === true);

    // 2) 开关默认是关的
    const flag = await page.evaluate(() => ({
      enabled: App.cloud.enabled(),
      hasPanel: typeof App.pages.account === 'object'
    }));
    assert.strictEqual(flag.enabled, false, '账号功能默认应关闭');
    assert.strictEqual(flag.hasPanel, true, '模块应保留，只是不对外暴露');

    // 3) 「我的」页不出现账号入口
    const mine = await page.evaluate(async () => {
      App.router.go('mine');
      await new Promise(r => setTimeout(r, 300));
      return {
        hasBtn: !!document.querySelector('#account-btn'),
        text: document.body.textContent
      };
    });
    assert.strictEqual(mine.hasBtn, false, '不应出现登录/注册按钮');
    assert.ok(!mine.text.includes('账号与同步'), '不应出现「账号与同步」字样');

    // 4) 就算有代码路径直接调，也不能弹出登录框
    const direct = await page.evaluate(async () => {
      const ret = App.pages.account.openPanel();
      await new Promise(r => setTimeout(r, 200));
      return { ret: ret === null || ret === undefined, sheet: !!document.querySelector('.sheet-mask') };
    });
    assert.strictEqual(direct.ret, true, '未开放时 openPanel 应直接返回');
    assert.strictEqual(direct.sheet, false, '未开放时不应弹出任何弹层');

    // 5) 换设备的正路还在：备份入口必须存在
    const backup = await page.evaluate(async () => ({
      hasBtn: !!document.querySelector('#backup-btn'),
      text: document.body.textContent
    }));
    assert.strictEqual(backup.hasBtn, true, '应保留备份导出/恢复入口，换设备靠它');
    assert.ok(backup.text.includes('备份与恢复'), '页面上应有「备份与恢复」卡片');

    assert.deepStrictEqual(errors, [], '页面不应有 JS 报错：' + errors.join(' | '));

    console.log('P51 账号功能关闭：通过');
  } finally {
    await ctx.close();
  }
})().catch(e => {
  console.error(e);
  process.exit(1);
});
