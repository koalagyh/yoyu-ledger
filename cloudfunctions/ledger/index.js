'use strict';

/**
 * 云函数入口。HTTP 访问服务会把它暴露成一个 URL，前端 js/cloud.js 往这个 URL POST：
 *   { "action": "login", "phone": "...", "password": "..." }
 *
 * 成功：200 + 业务 JSON
 * 失败：{ error: "给用户看的中文提示" }，状态码按错误类型返回
 *
 * 必需环境变量：
 *   PHONE_KEY   64 位十六进制（32 字节），手机号加密与查询哈希都用它；换掉会导致旧账号查不到
 *   TOKEN_KEY   可选，默认同 PHONE_KEY
 *   ALLOW_DEV_CODE  开发期设 true 才在响应里回显验证码，生产必须不设
 *   REGISTER_REQUIRE_CODE  默认 true，注册必须验证手机号
 */

const { createRouter, httpError } = require('./lib/router');
const { createSms } = require('./lib/sms');

let cachedRouter = null;

function buildRouter() {
  if (cachedRouter) return cachedRouter;
  const env = process.env;

  let store;
  if (env.LEDGER_STORE === 'memory') {
    // 只用于本地联调
    store = require('./lib/store-memory').createMemoryStore();
  } else {
    store = require('./lib/store-tcb').createTcbStore();
  }

  cachedRouter = createRouter({
    store: store,
    sms: createSms(env),
    config: {
      phoneKey: env.PHONE_KEY,
      tokenKey: env.TOKEN_KEY || env.PHONE_KEY,
      allowDevCode: env.ALLOW_DEV_CODE === 'true',
      requireCodeForRegister: env.REGISTER_REQUIRE_CODE !== 'false'
    }
  });
  return cachedRouter;
}

function parseEvent(event) {
  if (!event) return {};
  if (typeof event.body === 'string' && event.body) {
    try {
      return JSON.parse(event.body);
    } catch (e) {
      throw httpError('请求体不是合法 JSON');
    }
  }
  if (event.body && typeof event.body === 'object') return event.body;
  return event;
}

function corsHeaders() {
  return {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': process.env.CORS_ORIGIN || '*',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Cache-Control': 'no-store'
  };
}

async function handle(event) {
  // 浏览器跨域预检：直接放行，不带业务逻辑
  if (event && (event.httpMethod === 'OPTIONS' || event.requestContext && event.requestContext.httpMethod === 'OPTIONS')) {
    return { statusCode: 204, headers: corsHeaders(), body: '' };
  }
  const payload = parseEvent(event);
  const router = buildRouter();
  const result = await router(payload);
  return result;
}

exports.main = async function (event) {
  try {
    const body = await handle(event);
    return { statusCode: 200, headers: corsHeaders(), body: JSON.stringify(body) };
  } catch (e) {
    const status = e && e.status ? e.status : 500;
    const message = status >= 500 ? '服务暂时不可用，请稍后再试' : e.message;
    if (status >= 500) console.error('[ledger] 未预期错误', e);
    return { statusCode: status, headers: corsHeaders(), body: JSON.stringify({ error: message }) };
  }
};

// 本地调试与测试直接调 router，不经过 HTTP 包装
exports._router = buildRouter;
