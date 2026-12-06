/**
 * P45 云函数：注册 / 登录 / 换绑 / 增量同步 / 注销 / 安全边界。
 *
 * 不连真实云环境：用内存存储 + 假短信通道 + 可控时钟，把云函数的业务与安全规则跑一遍。
 * 这些断言对应的都是「上线后会真的出事」的点：验证码被复用、越权读别人数据、
 * 手机号明文落库、换绑把账号换丢、删掉的记录又被同步回来。
 */
const assert = require('assert');
const { createRouter } = require('../cloudfunctions/ledger/lib/router');
const { createMemoryStore } = require('../cloudfunctions/ledger/lib/store-memory');

const PHONE_KEY = 'b'.repeat(64);
const PWD = 'abc123';

function makeEnv(overrides) {
  const sent = [];
  let clock = Date.now();
  const store = createMemoryStore();
  const config = Object.assign({
    phoneKey: PHONE_KEY,
    tokenKey: PHONE_KEY,
    allowDevCode: false,
    requireCodeForRegister: true,
    now: function () { return clock; }
  }, overrides || {});
  const router = createRouter({
    store: store,
    sms: {
      name: 'fake',
      enabled: true,
      send: async function (phone, code, purpose) { sent.push({ phone: phone, code: code, purpose: purpose }); }
    },
    config: config
  });
  return {
    router: router,
    store: store,
    sent: sent,
    advance: function (ms) { clock += ms; },
    clock: function () { return clock; }
  };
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

async function registerUser(env, phone, password) {
  await env.router({ action: 'requestCode', phone: phone, purpose: 'register' });
  const code = env.sent[env.sent.length - 1].code;
  return env.router({ action: 'register', phone: phone, password: password || PWD, code: code });
}

(async () => {
  /* 1) 健康检查 */
  const env = makeEnv();
  const health = await env.router({ action: 'health' });
  assert.strictEqual(health.ok, true, 'health 应返回 ok');

  /* 2) 验证码：发送、限流、只存哈希 */
  const phoneA = '13800138000';
  await env.router({ action: 'requestCode', phone: phoneA, purpose: 'register' });
  assert.strictEqual(env.sent.length, 1, '应通过短信通道发出 1 条验证码');
  assert.ok(/^\d{6}$/.test(env.sent[0].code), '验证码应是 6 位数字');
  const codeA = env.sent[0].code;

  await expectError(env.router({ action: 'requestCode', phone: phoneA, purpose: 'register' }), /频繁/, '60 秒内重复发码');
  const dumpAfterCode = env.store._dump();
  assert.strictEqual(JSON.stringify(dumpAfterCode.codes).includes(codeA), false, '验证码不能明文存库');

  /* 3) 注册：必须带验证码，错了要计数 */
  await expectError(env.router({ action: 'register', phone: phoneA, password: PWD }), /验证码/, '不带验证码注册');
  await expectError(env.router({ action: 'register', phone: phoneA, password: PWD, code: '000000' }), /验证码不对/, '验证码错误');
  for (let i = 0; i < 4; i++) {
    await expectError(env.router({ action: 'register', phone: phoneA, password: PWD, code: '000000' }), /验证码/, '连续错误 ' + (i + 2));
  }
  await expectError(env.router({ action: 'register', phone: phoneA, password: PWD, code: codeA }), /次数过多/, '错误 5 次后应锁死');

  /* 4) 重新发码后注册成功；密码与手机号不能明文落库 */
  env.advance(61 * 1000);
  await env.router({ action: 'requestCode', phone: phoneA, purpose: 'register' });
  const codeA2 = env.sent[env.sent.length - 1].code;
  const accA = await env.router({ action: 'register', phone: phoneA, password: PWD, code: codeA2 });
  assert.ok(accA.accountId && accA.token, '注册应返回 accountId 与 token');
  assert.strictEqual(accA.phone, phoneA, '注册应回显手机号');

  const dump = env.store._dump();
  const acc = dump.accounts[0];
  const bind = dump.bindings[0];
  assert.ok(acc.passwordHash.startsWith('scrypt$'), '密码必须是 scrypt 哈希');
  assert.strictEqual(JSON.stringify(acc).includes(PWD), false, '库里不能出现明文密码');
  assert.strictEqual(JSON.stringify(bind).includes(phoneA), false, '手机号不能明文落库');
  assert.strictEqual(bind.phoneHash.length, 64, '手机号应有 64 位查询哈希');
  assert.ok(bind.phoneEnc && bind.phoneEnc.split('.').length === 3, '手机号应有 AES-GCM 密文');

  /* 5) 重复注册 / 登录 */
  env.advance(61 * 1000);
  await expectError(env.router({ action: 'requestCode', phone: phoneA, purpose: 'register' }).then(function () {
    return env.router({ action: 'register', phone: phoneA, password: PWD, code: env.sent[env.sent.length - 1].code });
  }), /已经注册/, '同一手机号重复注册');
  await expectError(env.router({ action: 'login', phone: phoneA, password: 'wrong-pwd' }), /手机号或密码不对/, '密码错误');
  await expectError(env.router({ action: 'login', phone: '13900000000', password: PWD }), /手机号或密码不对/, '账号不存在时提示应一致');
  const loginA = await env.router({ action: 'login', phone: phoneA, password: PWD });
  assert.strictEqual(loginA.accountId, accA.accountId, '登录应回到同一个 accountId');
  assert.notStrictEqual(loginA.token, accA.token, '每次登录应发新 token');

  /* 6) 增量同步：seq 递增、同记录只留最新、墓碑可下发 */
  const push1 = await env.router({
    action: 'push', token: loginA.token,
    changes: [
      { store: 'transactions', recordId: 't1', op: 'put', data: { id: 't1', amount: 100 }, at: 1 },
      { store: 'transactions', recordId: 't2', op: 'put', data: { id: 't2', amount: 200 }, at: 2 }
    ]
  });
  assert.deepStrictEqual(push1.assigned.map(function (x) { return x.seq; }), [1, 2], 'seq 应从 1 连续递增');

  const pull1 = await env.router({ action: 'pull', token: loginA.token, since: 0 });
  assert.strictEqual(pull1.changes.length, 2, '应拉回 2 条变更');
  assert.strictEqual(pull1.seq, 2, '游标应停在最后一条的 seq');
  assert.strictEqual(pull1.hasMore, false, '没有更多数据');

  const pullSince = await env.router({ action: 'pull', token: loginA.token, since: 1 });
  assert.strictEqual(pullSince.changes.length, 1, 'since=1 只应回 1 条');

  const push2 = await env.router({
    action: 'push', token: loginA.token,
    changes: [{ store: 'transactions', recordId: 't1', op: 'put', data: { id: 't1', amount: 999 }, at: 3 }]
  });
  assert.strictEqual(push2.seq, 3, '改同一条也应占一个新 seq');
  const dumpRec = env.store._dump().records.filter(function (r) { return r.recordId === 't1'; });
  assert.strictEqual(dumpRec.length, 1, '同一记录在云端只保留一份最新状态');
  assert.strictEqual(dumpRec[0].data.amount, 999, '云端应是较新的值');

  const pushDel = await env.router({
    action: 'push', token: loginA.token,
    changes: [{ store: 'transactions', recordId: 't2', op: 'del' }]
  });
  const pullDel = await env.router({ action: 'pull', token: loginA.token, since: pushDel.seq - 1 });
  assert.strictEqual(pullDel.changes[0].op, 'del', '删除应以墓碑形式下发');
  assert.strictEqual(pullDel.changes[0].data, null, '墓碑不带数据');

  /* 7) 账号隔离：B 看不到 A 的数据 */
  env.advance(61 * 1000);
  const accB = await registerUser(env, '13700137000');
  const pullB = await env.router({ action: 'pull', token: accB.token, since: 0 });
  assert.strictEqual(pullB.changes.length, 0, '新账号不应看到别人的流水');
  const pushB = await env.router({
    action: 'push', token: accB.token,
    changes: [{ store: 'transactions', recordId: 't1', op: 'put', data: { id: 't1', amount: 1 } }]
  });
  assert.strictEqual(pushB.assigned[0].seq, 1, '每个账号的 seq 独立计数');

  /* 8) 换绑：accountId 不变，旧号失效，新号可登录 */
  env.advance(61 * 1000);
  const phoneA2 = '13600136000';
  await env.router({ action: 'requestCode', phone: phoneA2, purpose: 'bind' });
  const bindCode = env.sent[env.sent.length - 1].code;
  const rebind = await env.router({ action: 'bindPhone', token: loginA.token, phone: phoneA2, code: bindCode });
  assert.strictEqual(rebind.accountId, accA.accountId, '换绑不能改变 accountId');
  await expectError(env.router({ action: 'login', phone: phoneA, password: PWD }), /手机号或密码不对/, '旧号换绑后应无法登录');
  const loginNew = await env.router({ action: 'login', phone: phoneA2, password: PWD });
  assert.strictEqual(loginNew.accountId, accA.accountId, '新号登录应回到同一个账号');
  const dataStill = await env.router({ action: 'pull', token: loginNew.token, since: 0 });
  assert.ok(dataStill.changes.length >= 2, '换绑后历史数据应原样还在');

  const bindings = env.store._dump().bindings.filter(function (b) { return b.accountId === accA.accountId; });
  assert.strictEqual(bindings.filter(function (b) { return b.revokedAt; }).length, 1, '旧号应标记为已撤销');
  assert.strictEqual(bindings.filter(function (b) { return b.isPrimary && !b.revokedAt; }).length, 1, '只应有一个主绑定');

  /* 9) 不能抢占别人已绑定的号码 */
  env.advance(61 * 1000);
  await env.router({ action: 'requestCode', phone: '13700137000', purpose: 'bind' });
  const takenCode = env.sent[env.sent.length - 1].code;
  await expectError(env.router({ action: 'bindPhone', token: loginNew.token, phone: '13700137000', code: takenCode }),
    /别的账号/, '不能把别人的手机号绑过来');

  /* 10) 无效 token 一律 401 */
  await expectError(env.router({ action: 'pull', token: 'not-a-token', since: 0 }), /登录/, '伪造 token');
  await expectError(env.router({ action: 'push', token: '', changes: [] }), /登录/, '空 token');

  /* 11) 入参校验：非法表名、超量、空记录 */
  await expectError(env.router({ action: 'push', token: loginNew.token, changes: [{ store: 'trans actions', recordId: 'x', op: 'put', data: {} }] }),
    /表名/, '非法数据表名');
  await expectError(env.router({ action: 'push', token: loginNew.token, changes: [{ store: 'transactions', recordId: '', op: 'put', data: {} }] }),
    /记录 ID/, '缺少记录 ID');
  await expectError(env.router({ action: 'push', token: loginNew.token, changes: [{ store: 'transactions', recordId: 'x', op: 'put' }] }),
    /缺少数据/, 'put 必须带数据');
  const tooMany = new Array(1001).fill(0).map(function (_, i) {
    return { store: 'transactions', recordId: 'bulk' + i, op: 'put', data: { id: 'bulk' + i } };
  });
  await expectError(env.router({ action: 'push', token: loginNew.token, changes: tooMany }), /最多上传/, '单次超量推送');
  await expectError(env.router({ action: 'nope' }), /不支持的操作/, '未知 action');

  /* 12) 拉取分页：超过一页时必须 hasMore，游标只推进到本页最后一条 */
  const paged = makeEnv();
  const accP = await registerUser(paged, '13500135000');
  const bulk = [];
  for (let i = 0; i < 501; i++) bulk.push({ store: 'transactions', recordId: 'p' + i, op: 'put', data: { id: 'p' + i }, at: i });
  await paged.router({ action: 'push', token: accP.token, changes: bulk });
  const page1 = await paged.router({ action: 'pull', token: accP.token, since: 0 });
  assert.strictEqual(page1.changes.length, 500, '一页最多 500 条');
  assert.strictEqual(page1.hasMore, true, '还有数据时必须告诉客户端继续拉');
  assert.strictEqual(page1.seq, 500, '游标只能推进到本页最后一条，不能跳到最新');
  const page2 = await paged.router({ action: 'pull', token: accP.token, since: page1.seq });
  assert.strictEqual(page2.changes.length, 1, '第二页应拿到剩下的 1 条');
  assert.strictEqual(page2.hasMore, false, '拉完就没有更多了');

  /* 13) 会话过期 */
  const shortEnv = makeEnv({ sessionTtlMs: 1000 });
  const accS = await registerUser(shortEnv, '13400134000');
  shortEnv.advance(2000);
  await expectError(shortEnv.router({ action: 'pull', token: accS.token, since: 0 }), /过期/, '过期会话应被拒绝');

  /* 14) 注销：密码校验 + 数据真的删干净 */
  await expectError(env.router({ action: 'deleteAccount', token: loginNew.token, password: 'bad' }), /密码不对/, '注销时密码错误');
  await env.router({ action: 'deleteAccount', token: loginNew.token, password: PWD });
  await expectError(env.router({ action: 'pull', token: loginNew.token, since: 0 }), /登录|账号/, '注销后 token 应失效');
  const left = env.store._dump().records.filter(function (r) { return r.accountId === accA.accountId; });
  assert.strictEqual(left.length, 0, '注销应清掉该账号的全部数据');
  await expectError(env.router({ action: 'login', phone: phoneA2, password: PWD }), /手机号或密码不对/, '注销后不能再登录');

  /* 15) 开发模式：没有短信通道时回显验证码（生产必须关闭） */
  const devEnv = makeEnv({ allowDevCode: true });
  devEnv.store._dump();
  const devRouter = createRouter({
    store: devEnv.store,
    sms: { name: 'none', enabled: false, send: async function () { throw new Error('no sms'); } },
    config: { phoneKey: PHONE_KEY, allowDevCode: true, requireCodeForRegister: true }
  });
  const dev = await devRouter({ action: 'requestCode', phone: '13300133000', purpose: 'register' });
  assert.ok(/^\d{6}$/.test(dev.devCode || ''), '开发模式应回显验证码');

  console.log('P45 云函数测试通过');
})().catch(function (e) {
  console.error('P45 失败:', e.stack || e.message);
  process.exit(1);
});
