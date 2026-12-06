/**
 * P50 真 HTTP 端到端：本地起一个假云端，前端走真实 fetch，而不是内存适配器。
 *
 * 为什么单独加这一条：前面 p42 用的是「本机演练」适配器，接口签名对但没走网络；
 * 真正上云后出问题的往往是 HTTP 层——CORS、JSON 包装、错误码、token 传递。
 * 这里把 dev-server 拉起来，用浏览器真实请求跑一遍，部署前就能发现这类问题。
 */
const assert = require('assert');
const { spawn } = require('child_process');
const path = require('path');
const { launchPersistent, makeProfile, fileUrl } = require('./helpers/browser');

const PORT = 8791;
const BASE = 'http://127.0.0.1:' + PORT;
const PHONE = '13800138000';

function startServer() {
  const proc = spawn(process.execPath, ['dev-server.js'], {
    cwd: path.join(__dirname, '..', 'cloudfunctions', 'ledger'),
    env: Object.assign({}, process.env, { PORT: String(PORT), CODE_INTERVAL_MS: '100' }),
    stdio: ['ignore', 'pipe', 'pipe']
  });
  return proc;
}

async function waitHealth(timeoutMs) {
  const deadline = Date.now() + (timeoutMs || 15000);
  let lastErr = null;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(BASE, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'health' })
      });
      const body = await res.json();
      if (body && body.ok) return body;
      lastErr = new Error('health 返回异常：' + JSON.stringify(body));
    } catch (e) {
      lastErr = e;
    }
    await new Promise(r => setTimeout(r, 200));
  }
  throw lastErr || new Error('假云端没起来');
}

function call(action, payload) {
  return fetch(BASE, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(Object.assign({ action: action }, payload || {}))
  }).then(async r => {
    const body = await r.json();
    if (!r.ok || (body && body.error)) throw new Error((body && body.error) || ('HTTP ' + r.status));
    return body;
  });
}

(async () => {
  const server = startServer();
  let ctx = null;
  try {
    // 1) 服务本身通了
    const health = await waitHealth();
    assert.strictEqual(health.service, 'yoyu-ledger', 'health 应返回服务名');

    // 2) 跨域预检要放行，否则浏览器里所有请求都会被拦
    const pre = await fetch(BASE, { method: 'OPTIONS' });
    assert.ok(pre.status === 204 || pre.status === 200, 'OPTIONS 预检应放行，实际 ' + pre.status);
    assert.strictEqual(pre.headers.get('access-control-allow-origin'), '*', '预检应返回 CORS 头');

    // 3) 服务端直连跑一遍：发码 → 登录 → 推送 → 拉取
    const asked = await call('requestCode', { phone: PHONE, purpose: 'login' });
    assert.ok(/^\d{6}$/.test(asked.devCode || ''), '联调环境应回显验证码');
    const login = await call('loginByCode', { phone: PHONE, code: asked.devCode });
    assert.ok(login.token, '应拿到 token');
    assert.strictEqual(login.isNew, true, '首次登录应自动建号');

    const pushed = await call('push', {
      token: login.token,
      changes: [{
        store: 'transactions', recordId: 'tx_http_1', op: 'put',
        data: { id: 'tx_http_1', amount: 999, note: 'HTTP 端到端', updatedAt: Date.now() },
        at: Date.now()
      }]
    });
    assert.ok(pushed.seq >= 1, '推送后 seq 应递增');
    const pulled = await call('pull', { token: login.token, since: 0 });
    const hit = (pulled.changes || []).find(c => c.recordId === 'tx_http_1');
    assert.ok(hit, '拉取应能取回刚推的记录');
    assert.strictEqual(hit.data.note, 'HTTP 端到端', '记录内容应原样返回');

    // 4) 前端走真实网络：不是「本机演练」，而是真的 POST 到服务
    ctx = await launchPersistent(makeProfile('p50-http-e2e'));
    const page = await ctx.newPage({ viewport: { width: 480, height: 860 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    // 页面脚本执行前就把 endpoint 塞进去，App 启动时才会选真实适配器
    await page.addInitScript(ep => { window.LEDGER_CLOUD = { endpoint: ep }; }, BASE);
    await page.goto(fileUrl('index.html'));
    await page.waitForFunction(() => window.__APP_READY__ === true);

    const devA = await page.evaluate(async (phone) => {
      App.cloud._reset();
      await App.cloud.logout();
      await App.db.clearAll();
      await App.store.load();

      const st0 = App.cloud.status();
      const c = await App.cloud.requestCode(phone, 'login');
      const s = await App.cloud.loginByCode(phone, c.devCode);
      const state = App.store.getState();
      await App.store.save('transactions', {
        id: 'tx_http_2', ledgerId: App.store.getVisibleLedgerIds()[0], type: 'expense',
        amount: 2500, categoryId: null, accountId: state.accounts[0].id,
        date: App.util.dateStr(), note: '真网络同步', createdAt: Date.now(), updatedAt: Date.now()
      });
      const res = await App.cloud.syncNow();
      return {
        adapter: st0.adapter, isRealCloud: st0.isRealCloud,
        accountId: s.accountId, pushed: res.pushed,
        pending: App.store.pendingChanges().length,
        token: App.cloud.loadSession().token
      };
    }, PHONE);

    assert.strictEqual(devA.adapter, 'cloudbase', '配置 endpoint 后应走真实云适配器');
    assert.strictEqual(devA.isRealCloud, true, '界面不应再显示「本机演练」');
    assert.ok(devA.pushed >= 1, '应把本地记录推到服务端');
    assert.strictEqual(devA.pending, 0, '推送成功后待同步队列应清空');

    // 服务端确实收到了这条记录（用同一个 token 从外部查，绕开前端缓存）
    const serverSide = await call('pull', { token: devA.token, since: 0 });
    assert.ok(
      (serverSide.changes || []).some(c => c.recordId === 'tx_http_2'),
      '服务端应存有刚同步的记录'
    );

    // 5) 换设备：清空本地数据，用同一手机号重新收码登录，记录应拉回来
    const devB = await page.evaluate(async (phone) => {
      await App.cloud.logout();
      await App.db.clearAll();
      await App.store.load();
      const blank = App.store.getState().transactions.length;

      await new Promise(r => setTimeout(r, 150)); // 等过发码间隔
      const c = await App.cloud.requestCode(phone, 'login');
      const s = await App.cloud.loginByCode(phone, c.devCode);
      const res = await App.cloud.syncNow();
      const tx = App.store.getState().transactions.find(t => t.id === 'tx_http_2');
      return {
        blank, accountId: s.accountId, pulled: res.pulled,
        restored: !!tx, amount: tx && tx.amount,
        pending: App.store.pendingChanges().length
      };
    }, PHONE);

    assert.strictEqual(devB.blank, 0, '清空后本地应无记录');
    assert.strictEqual(devB.accountId, devA.accountId, '同一手机号登录应是同一账号');
    assert.ok(devB.pulled >= 1, '应拉回云端记录');
    assert.strictEqual(devB.restored, true, '记录应恢复');
    assert.strictEqual(devB.amount, 2500, '金额应一致');
    assert.strictEqual(devB.pending, 0, '拉回的数据不该再被当成待推送');

    assert.deepStrictEqual(errors, [], '页面不应有 JS 报错：' + errors.join(' | '));

    console.log('P50 真 HTTP 端到端同步：通过');
  } finally {
    if (ctx) await ctx.close();
    server.kill();
  }
})().catch(e => {
  console.error(e);
  process.exit(1);
});
