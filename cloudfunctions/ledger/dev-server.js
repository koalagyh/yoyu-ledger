'use strict';

/**
 * 本地假云端：用内存存储跑真实路由，端口 8787。
 * 前端联调时在 index.html 里加一行：
 *   <script>window.LEDGER_CLOUD = { endpoint: 'http://127.0.0.1:8787' };</script>
 * 就能把注册、登录、换绑、同步整条链路走一遍，验证码会直接回显。
 *
 * 这不是生产服务：数据在进程内存里，重启即清空。
 */

const http = require('http');
const { createRouter } = require('./lib/router');
const { createMemoryStore } = require('./lib/store-memory');

const PORT = Number(process.env.PORT || 8787);
const PHONE_KEY = process.env.PHONE_KEY || 'a'.repeat(64);
// 联调时把发码间隔调小，才能连着走「换设备登录」；生产走默认 60 秒
const CODE_INTERVAL_MS = Number(process.env.CODE_INTERVAL_MS || 60 * 1000);

const router = createRouter({
  store: createMemoryStore(),
  sms: { name: 'none', enabled: false, send: async function () { throw new Error('no sms'); } },
  config: {
    phoneKey: PHONE_KEY,
    tokenKey: PHONE_KEY,
    allowDevCode: true,
    requireCodeForRegister: true,
    codeIntervalMs: CODE_INTERVAL_MS
  }
});

const server = http.createServer(function (req, res) {
  const cors = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Content-Type': 'application/json; charset=utf-8'
  };
  if (req.method === 'OPTIONS') {
    res.writeHead(204, cors);
    return res.end();
  }
  let raw = '';
  req.on('data', function (chunk) { raw += chunk; });
  req.on('end', async function () {
    try {
      const payload = raw ? JSON.parse(raw) : {};
      const out = await router(payload);
      res.writeHead(200, cors);
      res.end(JSON.stringify(out));
    } catch (e) {
      const status = e.status || 500;
      res.writeHead(status, cors);
      res.end(JSON.stringify({ error: e.message }));
    }
  });
});

server.listen(PORT, '127.0.0.1', function () {
  console.log('假云端已启动：http://127.0.0.1:' + PORT + '（内存存储，验证码会直接回显）');
});
