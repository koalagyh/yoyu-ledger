/**
 * P48 手机验证码直登：输手机号 + 验证码就能进，没注册过自动建号。
 *
 * 分两段跑：
 *   1. 云函数层——验证码一次性、用途隔离、建号不重复、换号后账号不变；
 *   2. 界面层——「我的」里能切到验证码登录，登录后换设备能拉回数据。
 * 这一段不碰真实短信通道，用假通道把码取出来。
 */
const assert = require('assert');
const { createRouter } = require('../cloudfunctions/ledger/lib/router');
const { createMemoryStore } = require('../cloudfunctions/ledger/lib/store-memory');
const { launchPersistent, makeProfile, fileUrl } = require('./helpers/browser');

const PHONE_KEY = 'c'.repeat(64);

function makeEnv() {
  const sent = [];
  let clock = Date.now();
  const store = createMemoryStore();
  const router = createRouter({
    store: store,
    sms: {
      name: 'fake',
      enabled: true,
      send: async function (phone, code, purpose) { sent.push({ phone: phone, code: code, purpose: purpose }); }
    },
    config: {
      phoneKey: PHONE_KEY,
      tokenKey: PHONE_KEY,
      allowDevCode: false,
      requireCodeForRegister: true,
      now: function () { return clock; }
    }
  });
  return {
    router: router,
    sent: sent,
    advance: function (ms) { clock += ms; }
  };
}

function lastCode(env, purpose) {
  const hit = env.sent.filter(function (s) { return s.purpose === purpose; });
  assert.ok(hit.length, '应该发出过 ' + purpose + ' 验证码');
  return hit[hit.length - 1].code;
}

async function expectError(promise, re, label) {
  try {
    await promise;
  } catch (e) {
    assert.ok(re.test(e.message), label + ' 应提示「' + re + '」，实际：' + e.message);
    return e;
  }
  throw new Error(label + ' 本应失败，却成功了');
}

(async () => {
  /* ---------------- 一、云函数层 ---------------- */

  const env = makeEnv();

  // 1) 登录用途的验证码能发出来
  const asked = await env.router({ action: 'requestCode', phone: '13800138000', purpose: 'login' });
  assert.strictEqual(asked.sent, true, '应真的走短信通道');
  const code = lastCode(env, 'login');
  assert.ok(/^\d{6}$/.test(code), '验证码应是 6 位数字');

  // 2) 错的验证码不能进
  await expectError(
    env.router({ action: 'loginByCode', phone: '13800138000', code: '000000' === code ? '111111' : '000000' }),
    /验证码不对/,
    '错码登录'
  );

  // 3) 对的验证码直接建号并登录
  const first = await env.router({ action: 'loginByCode', phone: '13800138000', code: code });
  assert.ok(first.token, '应返回登录态');
  assert.strictEqual(first.isNew, true, '没注册过的号应自动建号');
  assert.strictEqual(first.phone, '13800138000');

  // 4) 验证码用过就作废，不能拿同一个码再登一次
  await expectError(
    env.router({ action: 'loginByCode', phone: '13800138000', code: code }),
    /已使用|请先获取/,
    '复用验证码'
  );

  // 5) 同一个号再登，还是同一个账号（数据不会分裂成两本）
  env.advance(61 * 1000);
  await env.router({ action: 'requestCode', phone: '13800138000', purpose: 'login' });
  const second = await env.router({ action: 'loginByCode', phone: '13800138000', code: lastCode(env, 'login') });
  assert.strictEqual(second.accountId, first.accountId, '重复登录应是同一个账号');
  assert.strictEqual(second.isNew, false, '老号登录不该标记为新账号');

  // 6) 验证码账号没有密码，密码登录走不通（不能靠空密码蒙进去）
  await expectError(
    env.router({ action: 'login', phone: '13800138000', password: '' }),
    /手机号或密码不对/,
    '无密码账号用空密码登录'
  );
  await expectError(
    env.router({ action: 'login', phone: '13800138000', password: 'whatever' }),
    /手机号或密码不对/,
    '无密码账号随便填密码'
  );

  // 7) 注册用途的码不能拿来登录（用途隔离）
  env.advance(61 * 1000);
  await env.router({ action: 'requestCode', phone: '13800138001', purpose: 'register' });
  await expectError(
    env.router({ action: 'loginByCode', phone: '13800138001', code: lastCode(env, 'register') }),
    /请先获取验证码/,
    '拿注册码去登录'
  );

  // 8) 换绑手机号后，用新号验证码登录还是同一个账号
  env.advance(61 * 1000);
  await env.router({ action: 'requestCode', phone: '13800138002', purpose: 'bind' });
  await env.router({
    action: 'bindPhone', token: second.token, phone: '13800138002', code: lastCode(env, 'bind')
  });
  env.advance(61 * 1000);
  await env.router({ action: 'requestCode', phone: '13800138002', purpose: 'login' });
  const rebound = await env.router({ action: 'loginByCode', phone: '13800138002', code: lastCode(env, 'login') });
  assert.strictEqual(rebound.accountId, first.accountId, '换号后登录应还是原账号，历史数据才跟得过去');

  // 9) 无密码账号注销不需要密码（否则用户会被永久卡住）
  const deleted = await env.router({ action: 'deleteAccount', token: rebound.token });
  assert.strictEqual(deleted.ok, true, '验证码账号应能直接注销');

  // 10) 60 秒内重复索取验证码要被限流
  await env.router({ action: 'requestCode', phone: '13800138003', purpose: 'login' });
  await expectError(
    env.router({ action: 'requestCode', phone: '13800138003', purpose: 'login' }),
    /请求太频繁/,
    '60 秒内重复发码'
  );

  /* ---------------- 二、界面层 ---------------- */

  const ctx = await launchPersistent(makeProfile('p48-code-login'));
  try {
    const page = await ctx.newPage({ viewport: { width: 480, height: 860 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    // 账号入口默认关闭，这条测试验的就是它，先打开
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

    const ui = await page.evaluate(async () => {
      document.querySelector('#account-btn').click();
      await new Promise(r => setTimeout(r, 200));
      const loginTitle = (document.querySelector('.sheet-head span') || {}).textContent || '';
      const hasCodeMode = !!document.querySelector('#ac-code-mode');
      document.querySelector('#ac-code-mode').click();
      await new Promise(r => setTimeout(r, 200));
      const codeTitle = (document.querySelector('.sheet-head span') || {}).textContent || '';
      const hasPwdField = !!document.querySelector('#ac-pwd');

      document.querySelector('#ac-phone').value = '13900139000';
      document.querySelector('#ac-send').click();
      await new Promise(r => setTimeout(r, 300));
      const hint = (document.querySelector('#ac-hint') || {}).textContent || '';
      const code = (document.querySelector('#ac-code') || {}).value || '';
      document.querySelector('#ac-submit').click();
      await new Promise(r => setTimeout(r, 900));

      return {
        loginTitle, hasCodeMode, codeTitle, hasPwdField, hint, code,
        sheetGone: !document.querySelector('.sheet-mask'),
        text: document.body.textContent,
        st: App.cloud.status()
      };
    });

    assert.strictEqual(ui.hasCodeMode, true, '登录弹层应有「用验证码登录」入口');
    assert.ok(ui.codeTitle.includes('验证码登录'), '应切到验证码登录弹层：' + ui.codeTitle);
    assert.strictEqual(ui.hasPwdField, false, '验证码登录不该再要密码');
    assert.ok(/^\d{6}$/.test(ui.code), '演练模式应回填验证码：' + ui.code);
    assert.strictEqual(ui.sheetGone, true, '登录成功后弹层应关闭');
    assert.ok(ui.text.includes('139****9000'), '登录后应显示脱敏手机号');
    assert.strictEqual(ui.st.loggedIn, true, '应是已登录状态');
    assert.strictEqual(ui.st.hasPassword, false, '验证码账号应标记为无密码');

    // 退出后用同一个号再登，仍是同一个 accountId（数据归属不变）
    const again = await page.evaluate(async () => {
      const before = App.cloud.status().accountId;
      await App.cloud.logout();
      const r = await App.cloud.requestCode('13900139000', 'login');
      await App.cloud.loginByCode('13900139000', r.devCode);
      return { before, after: App.cloud.status().accountId };
    });
    assert.strictEqual(again.after, again.before, '重新登录应是同一个账号');

    assert.deepStrictEqual(errors, [], '页面不应有 JS 报错：' + errors.join(' | '));
  } finally {
    await ctx.close();
  }

  console.log('P48 验证码直登：通过');
})().catch(e => {
  console.error(e);
  process.exit(1);
});
