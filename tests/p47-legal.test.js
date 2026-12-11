/**
 * P47 隐私政策与注销：
 * 1. 提交商店的 PRIVACY.md / TERMS.md 必须与 App 内条款同源（防止改了代码没改文档）；
 * 2. 政策必须覆盖监管会查的点：手机号、通知读取、相机、麦克风、第三方 SDK、保存期限、注销方式；
 * 3. 「我的」能打开条款，账号设置能注销，密码错误不许注销，注销后云端与本机都清干净。
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { launchPersistent, makeProfile, fileUrl } = require('./helpers/browser');

const ROOT = path.join(__dirname, '..');

function read(p) { return fs.readFileSync(path.join(ROOT, p), 'utf8'); }

(async () => {
  /* 1) 文档与源同步 */
  const check = execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'build-legal.js'), '--check'], { encoding: 'utf8' });
  assert.ok(check.includes('PRIVACY.md'), '生成脚本应校验 PRIVACY.md');

  const privacy = read('PRIVACY.md');
  const terms = read('TERMS.md');
  ['手机号', '通知', '相机', '麦克风', '第三方', '注销', '14 周岁', '腾讯云开发', 'ML Kit']
    .forEach(function (k) {
      assert.ok(privacy.includes(k), '隐私政策缺少关键内容：' + k);
    });
  assert.ok(terms.includes('免责'), '用户协议应有免责条款');
  assert.ok(fs.existsSync(path.join(ROOT, 'docs', 'privacy.html')), '应有可挂域名的隐私政策网页');
  assert.ok(read('docs/privacy.html').includes('通知读取'), '网页版隐私政策内容应与 Markdown 一致');

  /* 2) App 内条款与注销 */
  const ctx = await launchPersistent(makeProfile('p47-legal'));
  try {
    const page = await ctx.newPage({ viewport: { width: 480, height: 860 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    // 注销流程在账号面板里，账号功能默认关闭，这条测试显式打开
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

    // 2.1 条款入口能打开
    const legal = await page.evaluate(async () => {
      const hasPrivacy = !!document.querySelector('#legal-privacy');
      const hasTerms = !!document.querySelector('#legal-terms');
      document.querySelector('#legal-privacy').click();
      await new Promise(r => setTimeout(r, 200));
      const title = (document.querySelector('.sheet-head span') || {}).textContent || '';
      const text = (document.querySelector('.legal-body') || {}).textContent || '';
      document.querySelector('.sheet-close').click();
      return { hasPrivacy, hasTerms, title, text };
    });
    assert.strictEqual(legal.hasPrivacy, true, '「我的」应有隐私政策入口');
    assert.strictEqual(legal.hasTerms, true, '「我的」应有用户协议入口');
    assert.ok(legal.title.includes('隐私政策'), '应打开隐私政策：' + legal.title);
    assert.ok(legal.text.includes('通知'), '隐私政策应说明通知读取');
    assert.ok(legal.text.includes('注销'), '隐私政策应说明注销方式');

    // 2.2 注册并记一笔，然后注销
    const setup = await page.evaluate(async () => {
      const c = await App.cloud.requestCode('13800138000', 'register');
      await App.cloud.register('13800138000', 'abc123', c.devCode);
      await App.store.save('transactions', {
        id: 'tx_legal_1', ledgerId: App.store.getVisibleLedgerIds()[0], type: 'expense',
        amount: 888, categoryId: null, accountId: App.store.getState().accounts[0].id,
        date: App.util.dateStr(), createdAt: Date.now(), updatedAt: Date.now()
      });
      App.router.go('mine');
      document.querySelector('#account-btn').click();
      await new Promise(r => setTimeout(r, 200));
      return { hasDelete: !!document.querySelector('#ac-delete') };
    });
    assert.strictEqual(setup.hasDelete, true, '账号设置应有注销入口');

    // 2.3 密码错误不能注销
    const wrong = await page.evaluate(async () => {
      document.querySelector('#ac-delete').click();
      await new Promise(r => setTimeout(r, 200));
      document.querySelector('#del-pwd').value = 'wrong-pwd';
      document.querySelector('#del-submit').click();
      await new Promise(r => setTimeout(r, 500));
      return {
        hint: (document.querySelector('#del-hint') || {}).textContent || '',
        loggedIn: App.cloud.status().loggedIn
      };
    });
    assert.ok(wrong.hint.includes('密码'), '密码错误应给出提示：' + wrong.hint);
    assert.strictEqual(wrong.loggedIn, true, '密码错误时不应注销成功');

    // 2.4 正确密码注销：云端账号消失、本机清空
    const done = await page.evaluate(async () => {
      document.querySelector('#del-pwd').value = 'abc123';
      document.querySelector('#del-submit').click();
      await new Promise(r => setTimeout(r, 800));
      const st = App.cloud.status();
      let loginError = '';
      try { await App.cloud.login('13800138000', 'abc123'); } catch (e) { loginError = e.message; }
      return {
        loggedIn: st.loggedIn,
        transactions: App.store.getState().transactions.length,
        ledgers: App.store.getState().ledgers.length,
        loginError: loginError
      };
    });
    assert.strictEqual(done.loggedIn, false, '注销后应退出登录');
    assert.strictEqual(done.transactions, 0, '注销后本机流水应清空');
    assert.strictEqual(done.ledgers, 1, '注销后应回到一本干净的默认账本');
    assert.ok(done.loginError.includes('手机号或密码不对'), '注销后原账号应无法登录：' + done.loginError);

    assert.deepStrictEqual(errors, [], '不应有异常: ' + errors.join(','));
    await ctx.close();
    console.log('P47 隐私政策与注销测试通过');
    process.exit(0);
  } catch (e) {
    try { await ctx.close(); } catch (_) { }
    console.error('P47 失败:', e.stack || e.message);
    process.exit(1);
  }
})();
