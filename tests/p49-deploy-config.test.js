/**
 * P49 部署配置自检：保证「文档说的」和「代码里写的」是同一件事。
 *
 * 这一条不联网、不碰真实云环境，防的是很具体的一类事故：
 * 照着文档操作，结果函数名、入口、SDK 版本、访问路径对不上，部署完请求全 404。
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const exists = (p) => fs.existsSync(path.join(ROOT, p));

// 1) 部署配置与云函数目录对得上
const rc = JSON.parse(read('cloudbaserc.json'));
assert.ok(Array.isArray(rc.functions) && rc.functions.length === 1, '应只声明一个云函数');
const fn = rc.functions[0];
assert.strictEqual(fn.name, 'ledger', '函数名应为 ledger');
assert.strictEqual(fn.handler, 'index.main', '入口应为 index.main');
assert.ok(exists('cloudfunctions/ledger/index.js'), '函数目录应存在');
assert.ok(/exports\.main\s*=/.test(read('cloudfunctions/ledger/index.js')), 'index.js 应导出 main，与 handler 对应');
assert.ok(/^Nodejs18/.test(fn.runtime), '运行时应是 Node 18，与 package.json 的 engines 一致');
assert.strictEqual(fn.installDependency, true, '应让云端安装依赖，否则 require 会失败');

// 2) SDK 版本必须支持 PG 环境的 pgdoc 文档接口
const pkg = JSON.parse(read('cloudfunctions/ledger/package.json'));
const sdkRange = (pkg.dependencies || {})['@cloudbase/node-sdk'] || '';
const major = Number((sdkRange.match(/(\d+)/) || [])[1] || 0);
assert.ok(major >= 4, '新版环境是 PG 模式，文档接口需要 @cloudbase/node-sdk 4.x，当前：' + sdkRange);

// 3) 存储层不能因为一个常量取不到就起不来
const storeSrc = read('cloudfunctions/ledger/lib/store-tcb.js');
assert.ok(/SYMBOL_CURRENT_ENV/.test(storeSrc), '仍应优先使用当前环境常量');
assert.ok(/opts\.env \|\| currentEnv/.test(storeSrc), '取不到常量时应回落到 init 的默认环境');

// 4) 部署脚本要能拦住「没给环境 ID 就往下跑」
const deploySh = read('scripts/cloud-deploy.sh');
assert.ok(/ENV_ID/.test(deploySh), '部署脚本应要求 ENV_ID');
assert.ok(/fn deploy ledger/.test(deploySh), '部署脚本应调用 fn deploy');
assert.ok(/health/.test(deploySh), '部署后应验证 health');

// 5) 文档必须写清 2026 年的两个硬变化，否则用户会照着旧教程卡住
const doc = read('docs/cloud-deploy.md');
assert.ok(/pgdoc/.test(doc), '文档应说明要启用 pgdoc 插件');
assert.ok(/app\.tcloudbase\.com/.test(doc), '访问地址应是 app.tcloudbase.com，不是旧的 service.tcloudbase.com');
assert.ok(/CORS_ORIGIN/.test(doc) && /appassets\.androidplatform\.net/.test(doc), '文档应说明 APK 的跨域来源');
assert.ok(/PHONE_KEY/.test(doc), '文档应说明 PHONE_KEY 不可更换');

// 6) 前端接入示例与文档一致（避免一边写 service 一边写 app）
const cfReadme = read('cloudfunctions/ledger/README.md');
assert.ok(!/service\.tcloudbase\.com/.test(cfReadme), '云函数 README 不应再出现旧域名');
assert.ok(/app\.tcloudbase\.com/.test(cfReadme), '云函数 README 应使用新域名');

// 7) 短信清单与实现对齐：登录用途要有独立模板变量
const smsDoc = read('docs/sms-setup.md');
assert.ok(/SMS_TEMPLATE_LOGIN/.test(smsDoc), '短信清单应包含登录模板');
assert.ok(/SMS_TEMPLATE_LOGIN/.test(read('cloudfunctions/ledger/lib/sms.js')), 'sms.js 应支持登录模板');

console.log('P49 部署配置自检：通过');
