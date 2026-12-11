'use strict';

/**
 * 业务路由：一个入口按 action 分发，和前端 js/cloud.js 的调用约定一一对应。
 *
 * 前端只做「本地优先 + 增量同步」，所有校验都在这里重做一遍：
 * 客户端传来的东西一律不可信。
 */

const sec = require('./security');

const PHONE_RE = /^1[3-9]\d{9}$/;
const MAX_PUSH_PER_CALL = 1000;
const MAX_PULL_PAGE = 500;
const MAX_CODE_ATTEMPTS = 5;

const DEFAULT_CONFIG = {
  codeTtlMs: 5 * 60 * 1000,
  codeIntervalMs: 60 * 1000,
  codeDailyLimit: 10,
  sessionTtlMs: 90 * 24 * 60 * 60 * 1000,
  allowDevCode: false,
  requireCodeForRegister: true,
  now: function () { return Date.now(); }
};

function httpError(message, status) {
  const e = new Error(message);
  e.status = status || 400;
  return e;
}

function createRouter(options) {
  const store = options.store;
  const sms = options.sms || null;
  const config = Object.assign({}, DEFAULT_CONFIG, options.config || {});
  const phoneKey = sec.keyFrom(options.config && options.config.phoneKey, 'PHONE_KEY');
  const tokenKey = sec.keyFrom(options.config && (options.config.tokenKey || options.config.phoneKey), 'TOKEN_KEY');

  function now() { return config.now(); }

  function requireString(v, name, max) {
    const s = String(v == null ? '' : v).trim();
    if (!s) throw httpError('请填写' + name);
    if (max && s.length > max) throw httpError(name + '太长了');
    return s;
  }

  function requirePhone(v) {
    const p = requireString(v, '手机号', 11);
    if (!PHONE_RE.test(p)) throw httpError('请输入 11 位手机号');
    return p;
  }

  function requirePassword(v) {
    const p = String(v == null ? '' : v);
    if (p.length < 6) throw httpError('密码至少 6 位');
    if (p.length > 64) throw httpError('密码最多 64 位');
    return p;
  }

  function requirePurpose(v) {
    const p = String(v || 'bind');
    if (p !== 'register' && p !== 'bind' && p !== 'login') throw httpError('验证码用途不正确');
    return p;
  }

  /* ---------------- 会话 ---------------- */

  async function createSession(accountId) {
    const token = sec.randomToken();
    const t = now();
    await store.createSession({
      id: sec.tokenHash(token, tokenKey),
      accountId: accountId,
      createdAt: t,
      expiresAt: t + config.sessionTtlMs
    });
    return token;
  }

  async function requireSession(token) {
    const raw = String(token || '');
    if (!raw) throw httpError('请先登录', 401);
    const s = await store.getSession(sec.tokenHash(raw, tokenKey));
    if (!s) throw httpError('登录已失效，请重新登录', 401);
    if (s.expiresAt && s.expiresAt < now()) {
      await store.deleteSession(s.id);
      throw httpError('登录已过期，请重新登录', 401);
    }
    const acc = await store.getAccount(s.accountId);
    if (!acc || acc.status !== 'active') throw httpError('账号不可用', 403);
    return { session: s, account: acc };
  }

  async function findActiveBinding(phone) {
    return store.getBindingByPhone(sec.phoneHash(phone, phoneKey));
  }

  function publicPhone(binding) {
    return sec.decryptPhone(binding.phoneEnc, phoneKey);
  }

  /* ---------------- 验证码 ---------------- */

  async function verifyCode(phone, purpose, code) {
    const hash = sec.phoneHash(phone, phoneKey);
    const rec = await store.getLatestCode(hash, purpose);
    if (!rec) throw httpError('请先获取验证码');
    if (rec.usedAt) throw httpError('验证码已使用，请重新获取');
    if (rec.expiresAt < now()) throw httpError('验证码已过期，请重新获取');
    if ((rec.attempts || 0) >= MAX_CODE_ATTEMPTS) throw httpError('验证码错误次数过多，请重新获取');

    const input = String(code == null ? '' : code).trim();
    if (!input) throw httpError('请输入验证码');
    if (!sec.safeEqual(sec.hashCode(input, phoneKey), rec.codeHash)) {
      await store.updateCode(rec.id, { attempts: (rec.attempts || 0) + 1 });
      throw httpError('验证码不对');
    }
    // 一次性：验过立刻作废，防止同一个码被重复用
    await store.updateCode(rec.id, { usedAt: now(), attempts: (rec.attempts || 0) + 1 });
    return true;
  }

  async function requestCode(payload) {
    const phone = requirePhone(payload.phone);
    const purpose = requirePurpose(payload.purpose);
    const hash = sec.phoneHash(phone, phoneKey);
    const t = now();

    const latest = await store.getLatestCode(hash, purpose);
    if (latest && t - latest.createdAt < config.codeIntervalMs) {
      const wait = Math.ceil((config.codeIntervalMs - (t - latest.createdAt)) / 1000);
      throw httpError('请求太频繁，请 ' + wait + ' 秒后再试', 429);
    }
    const usedToday = await store.countCodesSince(hash, t - 24 * 60 * 60 * 1000);
    if (usedToday >= config.codeDailyLimit) throw httpError('今天验证码次数已用完，请明天再试', 429);

    const code = sec.randomCode();
    const record = {
      id: 'code_' + sec.randomToken().slice(0, 16),
      phoneHash: hash,
      purpose: purpose,
      codeHash: sec.hashCode(code, phoneKey),
      createdAt: t,
      expiresAt: t + config.codeTtlMs,
      usedAt: null,
      attempts: 0
    };
    await store.createCode(record);

    if (sms && sms.enabled) {
      try {
        await sms.send(phone, code, purpose);
      } catch (e) {
        // 发不出去就让这个码作废，避免用户拿不到码却占用了限流额度
        await store.updateCode(record.id, { usedAt: now() });
        throw httpError('短信发送失败，请稍后再试', 502);
      }
      return { ok: true, sent: true, ttl: Math.round(config.codeTtlMs / 1000) };
    }

    if (config.allowDevCode) {
      // 只在没有短信通道的开发环境返回，生产必须关掉
      return { ok: true, sent: false, devCode: code, ttl: Math.round(config.codeTtlMs / 1000) };
    }
    await store.updateCode(record.id, { usedAt: now() });
    throw httpError('短信通道未配置，暂时无法发送验证码', 503);
  }

  /* ---------------- 账号 ---------------- */

  async function register(payload) {
    const phone = requirePhone(payload.phone);
    const password = requirePassword(payload.password);
    const existing = await findActiveBinding(phone);
    if (existing) throw httpError('这个手机号已经注册过了，直接登录即可');

    if (config.requireCodeForRegister) {
      await verifyCode(phone, 'register', payload.code);
    }

    const t = now();
    const accountId = 'acc_' + sec.randomToken().slice(0, 20);
    await store.createAccount({
      id: accountId,
      passwordHash: sec.hashPassword(password),
      status: 'active',
      createdAt: t,
      updatedAt: t
    });
    await store.createBinding({
      id: 'bind_' + sec.randomToken().slice(0, 16),
      accountId: accountId,
      phoneHash: sec.phoneHash(phone, phoneKey),
      phoneEnc: sec.encryptPhone(phone, phoneKey),
      isPrimary: true,
      verifiedAt: t,
      revokedAt: null
    });
    const token = await createSession(accountId);
    return { accountId: accountId, token: token, phone: phone };
  }

  async function login(payload) {
    const phone = requirePhone(payload.phone);
    const password = String(payload.password == null ? '' : payload.password);
    const binding = await findActiveBinding(phone);
    // 账号不存在和密码错误返回同一句，避免被用来枚举手机号
    const bad = httpError('手机号或密码不对', 401);
    if (!binding) {
      // 仍然做一次哈希，避免「存在/不存在」的响应时间差泄露信息
      sec.verifyPassword(password, sec.hashPassword('dummy-password'));
      throw bad;
    }
    const account = await store.getAccount(binding.accountId);
    if (!account || account.status !== 'active') throw bad;
    if (!sec.verifyPassword(password, account.passwordHash)) throw bad;

    const token = await createSession(account.id);
    return { accountId: account.id, token: token, phone: publicPhone(binding) };
  }

  /**
   * 验证码直登：输手机号 + 验证码就能进，不用记密码。
   * 手机号没注册过就当场建号——这正是「换手机登录」的常见路径，
   * 让用户先设密码再登录只会多一道门槛。
   * 这样建出来的账号 passwordHash 为空，密码登录走不通，只能继续用验证码。
   */
  async function loginByCode(payload) {
    const phone = requirePhone(payload.phone);
    await verifyCode(phone, 'login', payload.code);

    let binding = await findActiveBinding(phone);
    let isNew = false;

    if (binding) {
      const account = await store.getAccount(binding.accountId);
      if (!account || account.status !== 'active') throw httpError('账号不可用', 403);
    } else {
      const t = now();
      const accountId = 'acc_' + sec.randomToken().slice(0, 20);
      await store.createAccount({
        id: accountId,
        passwordHash: null,
        status: 'active',
        createdAt: t,
        updatedAt: t
      });
      binding = await store.createBinding({
        id: 'bind_' + sec.randomToken().slice(0, 16),
        accountId: accountId,
        phoneHash: sec.phoneHash(phone, phoneKey),
        phoneEnc: sec.encryptPhone(phone, phoneKey),
        isPrimary: true,
        verifiedAt: t,
        revokedAt: null
      });
      isNew = true;
    }

    const token = await createSession(binding.accountId);
    return { accountId: binding.accountId, token: token, phone: phone, isNew: isNew };
  }

  async function bindPhone(payload) {
    const ctx = await requireSession(payload.token);
    const phone = requirePhone(payload.phone);
    await verifyCode(phone, 'bind', payload.code);

    const owner = await findActiveBinding(phone);
    if (owner && owner.accountId !== ctx.account.id) throw httpError('这个手机号已经绑了别的账号');

    const t = now();
    const bindings = await store.listBindings(ctx.account.id);
    const primary = bindings.find(function (b) { return b.isPrimary && !b.revokedAt; });

    if (primary && publicPhone(primary) === phone) {
      return { ok: true, accountId: ctx.account.id, phone: phone, unchanged: true };
    }
    if (primary) await store.updateBinding(primary.id, { isPrimary: false, revokedAt: t });
    await store.createBinding({
      id: 'bind_' + sec.randomToken().slice(0, 16),
      accountId: ctx.account.id,
      phoneHash: sec.phoneHash(phone, phoneKey),
      phoneEnc: sec.encryptPhone(phone, phoneKey),
      isPrimary: true,
      verifiedAt: t,
      revokedAt: null
    });
    // 关键：只换绑定，accountId 不变，历史数据自然还在
    return { ok: true, accountId: ctx.account.id, phone: phone };
  }

  // 注销：隐私政策里承诺的「可注销」，必须真的删干净
  async function deleteAccount(payload) {
    const ctx = await requireSession(payload.token);
    if (ctx.account.passwordHash) {
      if (!sec.verifyPassword(String(payload.password || ''), ctx.account.passwordHash)) {
        throw httpError('密码不对，无法注销');
      }
    }
    await store.purgeAccount(ctx.account.id);
    return { ok: true };
  }

  /* ---------------- 同步 ---------------- */

  function normalizeChanges(input) {
    if (!Array.isArray(input)) throw httpError('changes 必须是数组');
    if (input.length > MAX_PUSH_PER_CALL) {
      throw httpError('单次最多上传 ' + MAX_PUSH_PER_CALL + ' 条，请分批');
    }
    return input.map(function (c) {
      if (!c || typeof c !== 'object') throw httpError('变更格式不对');
      const storeName = String(c.store || '');
      if (!/^[a-zA-Z]{1,32}$/.test(storeName)) throw httpError('变更的数据表名不合法');
      const recordId = String(c.recordId || '').slice(0, 128);
      if (!recordId) throw httpError('变更缺少记录 ID');
      const op = c.op === 'del' ? 'del' : 'put';
      let data = null;
      if (op === 'put') {
        if (!c.data || typeof c.data !== 'object') throw httpError('变更缺少数据');
        data = c.data;
      }
      return { store: storeName, recordId: recordId, op: op, data: data, at: Number(c.at) || now() };
    });
  }

  async function push(payload) {
    const ctx = await requireSession(payload.token);
    const changes = normalizeChanges(payload.changes);
    if (!changes.length) {
      return { seq: await store.getSeq(ctx.account.id), assigned: [] };
    }
    return store.pushRecords(ctx.account.id, changes);
  }

  async function pull(payload) {
    const ctx = await requireSession(payload.token);
    const since = Math.max(0, Number(payload.since) || 0);
    const page = await store.pullRecords(ctx.account.id, since, MAX_PULL_PAGE);
    return {
      changes: (page.changes || []).map(function (c) {
        return { store: c.store, recordId: c.recordId, op: c.op, data: c.data, at: c.at, seq: c.seq };
      }),
      seq: page.seq,
      hasMore: !!page.hasMore
    };
  }

  async function syncState(payload) {
    const ctx = await requireSession(payload.token);
    return { seq: await store.getSeq(ctx.account.id) };
  }

  /* ---------------- 分发 ---------------- */

  const actions = {
    health: async function () { return { ok: true, service: 'yoyu-ledger', time: now() }; },
    requestCode: requestCode,
    register: register,
    login: login,
    loginByCode: loginByCode,
    bindPhone: bindPhone,
    deleteAccount: deleteAccount,
    push: push,
    pull: pull,
    syncState: syncState
  };

  return async function handle(event) {
    const payload = event || {};
    const action = String(payload.action || '');
    const fn = actions[action];
    if (!fn) throw httpError('不支持的操作：' + (action || '(空)'), 404);
    return fn(payload);
  };
}

module.exports = { createRouter, httpError, DEFAULT_CONFIG, MAX_PUSH_PER_CALL, MAX_PULL_PAGE };
