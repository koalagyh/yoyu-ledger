# 把同步跑通：云开发部署实操

> **当前状态：账号与同步功能已关闭入口**（`App.cloud.enabled()` 默认 false），「我的」页不显示账号卡，数据只存本机。
> 这份文档保留，供将来重新启用时照做；启用前先在 `index.html` 加一行 `window.LEDGER_CLOUD_ENABLED = true;`。

目标：网页和 APK 登录同一个手机号，换设备能把记录拉回来。

---

## 零、先知道 2026 年的三个变化

不提前说清楚，你会照着旧教程卡在莫名其妙的地方。

1. **新建环境只有 PostgreSQL 了。** 2026-10-30 起，控制台建环境不再提供「文档型数据库」选项。存量环境不受影响，新环境默认 PG。
2. **要用 `db.collection()` 必须启用 pgdoc 插件。** 我们的云函数是文档式写法，在 PG 环境里要先在控制台启用 Document 插件（pgdoc），启用后 SDK 调用方式不变。**这一步不做，部署完第一个请求就报错。**
3. **免费体验版是 3000 资源点/月**（约 3 元额度），不是无限免费。够开发和十几个人内测，日活上来要升个人版（19.9 元/月）。

---

## 一、开通环境

1. 打开 <https://console.cloud.tencent.com/tcb>，微信或 QQ 登录，完成**实名认证**（个人认证即可）。
2. 点「新建环境」：
   - 地域：**上海**（新加坡仅支持 PG，面向海外，我们用不上）
   - 环境名称：`yoyu`（会自动生成形如 `yoyu-3gxxxxxx` 的环境 ID，**记下来**）
   - 套餐：选**免费体验版**。若提示需要兑换码，按页面说明去购买页领取（一次性，每个账号一个）
3. 创建完成后进环境，左侧「环境管理 → 概览」能看到环境 ID。

> 免费环境单次 6 个月，到期前 1 个月内可以再续 6 个月，不会自动续费，记得设个提醒。

---

## 二、启用 pgdoc（关键，别跳过）

1. 左侧「数据库」→ 顶部数据库类型选 **PostgreSQL**。
2. 切到 **Document 编辑器**，按提示**启用 Document 插件（pgdoc）**。
3. 启用后会出现 `pgdoc_data` 这类 schema，**不要手工改**，后续都通过文档接口操作。

没启用就部署，云函数会报找不到集合或方法不存在。

---

## 三、建集合、索引、权限

在 Document 编辑器里新建 6 个集合：

| 集合 | 用途 | 索引 |
|---|---|---|
| `accounts` | 账号主体 | 无需额外索引 |
| `bindings` | 手机号绑定 | `phoneHash` 单字段（**普通索引，不要唯一**） |
| `sessions` | 登录态 | `accountId` 单字段 |
| `codes` | 验证码 | `phoneHash` + `createdAt` 复合 |
| `records` | 同步记录 | `accountId` + `seq` 复合（**升序**） |
| `counters` | 每账号 seq | 无需额外索引 |

两个容易踩的点：

- `bindings.phoneHash` **不能设唯一索引**。换绑时旧绑定会被标记 `revokedAt` 但保留，同一手机号历史上可能有多条，设唯一会直接写不进去。
- `records` 的复合索引顺序必须是 `accountId` 在前、`seq` 在后，且 `seq` 升序。同步拉取靠 `accountId 相等 + seq 大于游标` 走索引，顺序反了会全表扫。

**权限**：pgdoc 只支持基础权限四档，全部选「所有用户不可读写」。数据只从云函数访问，客户端不直连数据库。

---

## 四、部署云函数

两种方式，选一种。

**方式 A：脚本（推荐）**

```bash
# 已经登录过 CLI
ENV_ID=你的环境ID bash scripts/cloud-deploy.sh

# 或直接用密钥（建议子账号，只授权云开发）
ENV_ID=你的环境ID TCB_SECRET_ID=xxx TCB_SECRET_KEY=yyy bash scripts/cloud-deploy.sh
```

脚本会装依赖、部署、并尝试打一次 health。

**方式 B：控制台手工**

云函数 → 新建 → 名称 `ledger`、运行时 Nodejs18.15、上传 `cloudfunctions/ledger` 目录（先本地 `npm install --omit=dev`）、入口 `index.main`、超时 20 秒。

---

## 五、环境变量

云函数 → `ledger` → 函数配置 → 环境变量：

| 变量 | 值 | 备注 |
|---|---|---|
| `PHONE_KEY` | `openssl rand -hex 32` 的输出 | **上线后不能改**，改了旧账号按手机号查不到 |
| `TOKEN_KEY` | 可留空，默认同 `PHONE_KEY` | |
| `ALLOW_DEV_CODE` | **不要设** | 设了会把验证码回显给任何人 |
| `CORS_ORIGIN` | 见下方 | 浏览器与 APK 的跨域白名单 |
| `SMS_*` | 见 `docs/sms-setup.md` | 签名没下来之前先不配 |

`CORS_ORIGIN` 要包含两个来源，用逗号分隔：

```
https://你的域名,https://appassets.androidplatform.net
```

第二个是 APK 内 WebView 的 origin，漏了会出现「网页能登录、APK 登录一直转圈」。

---

## 六、开 HTTP 访问

左侧「环境管理 → HTTP 访问服务」，先打开总开关，然后「路由管理 → 新建」：

| 配置项 | 填什么 |
|---|---|
| 域名 | 默认域名（`<环境ID>.app.tcloudbase.com`） |
| 触发路径 | `/ledger` |
| 关联资源类型 | 云函数 |
| 云函数 | `ledger` |
| 版本 | `$LATEST`（以后重新部署自动生效） |

配完访问地址就是：

```
https://<环境ID>.app.tcloudbase.com/ledger
```

验证：

```bash
curl -X POST https://<环境ID>.app.tcloudbase.com/ledger \
  -H 'Content-Type: application/json' -d '{"action":"health"}'
# 期望 {"ok":true,"service":"yoyu-ledger","time":...}
```

---

## 七、前端接上

在 `index.html` 的 `</body>` 前加一行（**源文件**，不是 android 里的副本）：

```html
<script>window.LEDGER_CLOUD = { endpoint: 'https://<环境ID>.app.tcloudbase.com/ledger' };</script>
```

然后同步到 APK：

```bash
node scripts/sync-web.js
```

打开网页，「我的 → 登录 / 注册」里那句「还没配置云环境，只在本机演练」应该消失，账号卡片上「云端」显示「腾讯云开发」。

---

## 八、验收：换设备真能拉回

1. 设备 A 记两笔账 → 我的 → 登录（验证码直登）→ 同步完成。
2. 设备 B（或浏览器无痕窗口）打开 → 用**同一个手机号**验证码登录 → 记录应出现。
3. 设备 A 改一笔 → 同步；设备 B 同步 → 改动过来。
4. 设备 A 删一笔 → 同步；设备 B 同步 → 也删掉，不会复活。

四步都过，同步才算真的通了。第 4 步最容易出问题——删了又回来，通常是 `records` 的复合索引没建对。

---

## 九、成本与坑

- **资源点**：3000 点/月，约 3 元。云函数调用、数据库读写都扣点。单人日常记账完全够；几十个日活后建议升个人版 19.9 元/月。
- **免费环境不支持加购资源包和按量付费**，点用完就停，不会偷偷扣钱，这点对个人开发者反而友好。
- **默认域名只适合开发**，浏览器直接访问会出现安全提示中间页。上架前要绑已备案的自定义域名。
- **环境变量改完要重新部署**才生效，只改配置不重部署，线上还是旧值。
- **`PHONE_KEY` 一旦上线就别动**。它同时用于手机号加密和查询哈希，换了等于所有账号的手机号都「查无此人」。
