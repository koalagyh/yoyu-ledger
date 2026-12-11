# 有余 · 云函数（CloudBase）

账号、手机号绑定、增量同步的服务端。一个入口按 `action` 分发，与前端 `js/cloud.js` 的调用约定一一对应。

## 接口

`POST <HTTP 访问地址>`，body 为 JSON，`action` 决定行为。

| action | 入参 | 出参 | 说明 |
|---|---|---|---|
| `health` | — | `{ ok, service, time }` | 部署后先打这个确认通了 |
| `requestCode` | `phone, purpose(register\|login\|bind)` | `{ ok, sent, ttl }` | 60 秒一条、每天 10 条、5 分钟过期、一次性 |
| `register` | `phone, password, code` | `{ accountId, token, phone }` | 注册必须验证手机号 |
| `login` | `phone, password` | `{ accountId, token, phone }` | 密码登录，不烧短信 |
| `loginByCode` | `phone, code` | `{ accountId, token, phone, isNew }` | 验证码直登；没注册过自动建号（无密码），`isNew` 为真 |
| `bindPhone` | `token, phone, code` | `{ ok, accountId, phone }` | 换绑只改绑定，`accountId` 不变 |
| `deleteAccount` | `token, password` | `{ ok }` | 注销，真删数据 |
| `push` | `token, changes[]` | `{ seq, assigned[] }` | 单次最多 1000 条，同记录只留最新 |
| `pull` | `token, since` | `{ changes[], seq, hasMore }` | 一页 500 条，`hasMore` 为真就继续拉 |

失败统一返回 `{ "error": "中文提示" }`，前端直接展示。

## 部署步骤

**完整实操（含 2026 年新建环境只有 PG 的变化、pgdoc 插件、HTTP 路由）见 [`docs/cloud-deploy.md`](../../docs/cloud-deploy.md)。**

```bash
# 一键部署：装依赖 + 部署 + 打 health
ENV_ID=你的环境ID bash scripts/cloud-deploy.sh
```

控制台里还需要做四件事：

1. **启用 pgdoc 插件**：2026-10-30 后新建的环境默认 PostgreSQL，文档式 `db.collection()` 需要先在「数据库 → Document 编辑器」启用 Document 插件，否则第一个请求就报错。
2. **开 HTTP 访问**：「环境管理 → HTTP 访问服务 → 路由管理」把 `/ledger` 指向 `ledger` 函数，拿到形如 `https://xxx.app.tcloudbase.com/ledger` 的地址。
3. **配置 CORS**：允许你的域名（浏览器版）与 `https://appassets.androidplatform.net`（APK 内的 WebView），用 `CORS_ORIGIN` 环境变量，逗号分隔。本地调试可临时用 `*`。
4. **设置环境变量**：
   - `PHONE_KEY`：64 位十六进制（32 字节），`openssl rand -hex 32` 生成。**一旦上线不要再改**，改了旧账号按手机号就查不到了。
   - `TOKEN_KEY`：可选，默认同 `PHONE_KEY`。
   - `ALLOW_DEV_CODE`：开发环境设 `true` 才会在响应里回显验证码，**生产必须不设**。
   - `REGISTER_REQUIRE_CODE`：默认 `true`。只在内部联调时设 `false`。
   - 短信二选一：
     - 腾讯云：`SMS_SECRET_ID`、`SMS_SECRET_KEY`、`SMS_SDK_APP_ID`、`SMS_SIGN_NAME`、`SMS_TEMPLATE_ID`（或分别给 `SMS_TEMPLATE_REGISTER` / `SMS_TEMPLATE_LOGIN` / `SMS_TEMPLATE_BIND`）
     - 自建转发：`SMS_WEBHOOK_URL`（可选 `SMS_WEBHOOK_TOKEN`），会 POST `{ phone, code, purpose }`

   签名与模板的申请顺序、文案和审核避坑见 `docs/sms-setup.md`。**签名需要应用已上架或网站已备案**，在那之前用 `ALLOW_DEV_CODE=true` 或 `SMS_WEBHOOK_URL` 过渡，代码不用改。
5. **建集合与索引**（数据库 → Document 编辑器）：

| 集合 | 用途 | 索引 |
|---|---|---|
| `accounts` | 账号主体 | 默认 `_id` |
| `bindings` | 手机号绑定 | `phoneHash`（普通索引，**不能设唯一**，换绑后旧绑定保留） |
| `sessions` | 登录态 | `accountId` |
| `codes` | 验证码 | `phoneHash + createdAt` |
| `records` | 同步记录 | `accountId + seq`（复合，升序） |
| `counters` | 每账号 seq | 默认 `_id` |

权限全部设为**仅管理端可读写**（云函数内访问），不要开公有读。

## 前端接入

网页版在 `index.html` 里加一行即可，客户端代码不用改：

```html
<script>window.LEDGER_CLOUD = { endpoint: 'https://xxx.app.tcloudbase.com/ledger' };</script>
```

APK 里改 `android/app/src/main/assets/www/index.html` 同一行（记得先跑 `node scripts/sync-web.js` 前把改动写进源文件，避免被覆盖）。

没配置时前端走「本机演练」适配器，界面会如实标注「未上云」。

## 本地联调

```bash
cd cloudfunctions/ledger
node dev-server.js     # http://127.0.0.1:8787 ，内存存储，验证码直接回显
```

## 安全设计（都已实现，改代码时别破坏）

- 密码 `scrypt`（N=16384, r=8, p=1）+ 随机盐，只存哈希。
- 手机号存两份：AES-256-GCM 密文（回显/换绑用）+ HMAC-SHA256 哈希（查询用）。库里搜不到明文号码。
- 验证码与 token 同样只存 HMAC 哈希；验证码 5 次错误即锁、用过即废。
- 登录失败对「账号不存在」和「密码错误」返回同一句，并对不存在的账号也跑一次哈希，避免按响应时间枚举手机号。
- 所有数据操作都带 `accountId`，`push/pull` 的账号来自 token，不接受客户端传 accountId。
- 换绑手机号不换 `accountId`；旧绑定置 `revokedAt` 而不是删除，留痕可审计。

## 已知限制

- `seq` 用「读-自增-写」实现，同一账号并发推送可能撞号，只影响排序不影响数据完整性；要严格串行可改用事务。
- 云函数代码里的 TCB 访问层（`lib/store-tcb.js`）没有在真实环境跑过——本机没有 CloudBase 环境。测试覆盖的是同一套路由 + 内存存储（`tests/p45-cloud-functions.test.js`），部署后请先用 `health`、再用真实手机号走一遍注册登录。
- 凭证图片不走这里，后续单独接对象存储。
