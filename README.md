# 有余 · 个人账本

一个纯本地运行的记账软件，只在你电脑浏览器里跑，数据存在本机。

## 怎么打开

双击 `index.html`，用 Chrome 或 Edge 打开即可。无需安装、无需登录、无需联网。

> **重要：不要用编辑器/IDE 的内置预览面板打开。**
> 预览面板通常把页面放在沙箱 iframe 里，浏览器会禁止该环境访问 IndexedDB（报错 `access to the Indexed Database API is denied in this context`）。请到文件管理器里双击 `index.html`，或把文件拖进 Chrome / Edge 窗口。

## 存储降级（受限环境）

程序启动时会自动探测存储能力，按三级降级；localStorage 也是持久化保存，不再弹容量警告，只有「仅内存」会显示顶部红色提示：

| 顺序 | 后端 | 说明 |
|---|---|---|
| 1 | IndexedDB | 正常情况，双击打开即走这一层 |
| 2 | localStorage | IndexedDB 被禁用时自动切换，数据仍在，但容量有限 |
| 3 | 内存 | 全部本地存储被禁用（如沙箱预览），数据刷新即失，顶部红色提示条会告知 |

当前存储类型仍可通过 `App.storageText()` 查看；界面上只有内存模式会主动提示。

## 主要功能

- **首页**：月历显示每天收支，点某天看当天流水；顶部显示本月收入和支出。
- **记账**：底部"+"记一笔，分支出、收入、转账、借款；可选分类、账户、日期、备注，可挂周期规则、拍照凭证。
- **账户**：总资产、总负债、净资产；各账户余额可手动核对；支持多币种按汇率折算。
- **周期入账**：每月固定日 / 每月多个日 / 每周 / 间隔周期，到日子自动生成流水并扣余额。
- **统计**：点「统计」进入月度报表——顶部左右箭头翻月（也可切按年/自定义），四张卡看支出、收入、结余、日均支出；下面是收支趋势（支出/收入/结余/收支 × 柱状/折线）、单日最高收支、支出分布环形图和分类排行。分类排行按占比从高到低排，可在「分类 / 标签」间切换。
  - **收支汇总**：近 12 个月收入/支出/结余三条曲线，下面按月列出三项数字，点某个月直接跳回那个月。
  - **分类汇总**：支出、收入两列，大类下展开小类，点任意大类进明细。
  - **分类明细**：分类流水按天分组列出每一笔（时间、账户、备注），上方折线图可按日/周/月/季/年切换；「标签汇总」把小类当标签做环形图与排行榜。
- **我的**：账号与同步、备份恢复、账单导入、多账本管理、合并/拆分视图、周期计划管理。
- **账单导入**：直接吃微信支付、支付宝导出的账单文件（`.xlsx` 与 `.csv` 都行，支付宝的 GBK 编码也能读）。每笔按账单里的「收/付款方式」落到对应账户（示例银行信用卡(0001)、零钱、余额宝……），按账单自带的分类（日用百货、餐饮美食……）归类，缺的账户和分类自动建好；「不计收支」「全额退款」「交易关闭/已撤销」「0 元」自动跳过，同一份账单重复导入按交易单号去重。
- **按文件撤回**：导入过的账单会按文件列在「我的 → 账单导入」下方，显示日期、笔数和收支合计。删掉某一份，就只撤回它导入的流水并反向还原账户余额；只属于它的账户和分类会一并回收，其他账单不受影响，之后还可以重新导入。
- **预算（v2）**：月度总预算 + 分类预算，首页显示已用/剩余/超支；只统计实际支出。
- **自动记账（v2）**：微信/支付宝支付通知先变成可改草稿，确认后入账，流水带「自动」标记。
- **AI 记账（v2）**：一句话解析金额、收支、分类、账户、日期，填进记账页后仍可修改。
- **拍照 OCR（v2）**：拍凭证自动识别合计/实付金额；APK 内优先用原生 OCR，浏览器不支持时提示手动填写。
- **账号与同步（暂未开放）**：手机验证码直登、密码登录、换绑、注销、增量同步的代码与服务端都已完成并通过测试，但**当前版本关闭了入口**（`App.cloud.enabled()` 默认 false），「我的」页不显示账号卡，数据只存本机。要重新启用，在 `index.html` 加一行 `window.LEDGER_CLOUD_ENABLED = true;` 并按 `docs/cloud-deploy.md` 部署。换设备当前走「备份与恢复」导出/导入 JSON。
- **隐私政策 / 用户协议（v3）**：App 内「我的 → 关于与条款」可查看；`PRIVACY.md`、`TERMS.md`、`docs/*.html` 由 `js/legal.js` 统一生成，保证 App 内与提交材料一字不差。

## 数据安全

- 数据存在浏览器的 IndexedDB 里，刷新、关闭、重启电脑都不丢。
- **务必定期备份**："我的 → 备份与恢复 → 保存备份文件（.json）"，会弹出系统保存位置，选一个文件夹即可得到一个 `.json` 文件，存到 U 盘或网盘。
- 如果在预览面板里点导出，浏览器沙箱会禁止弹保存框；弹层里点「在新窗口打开并保存」，在独立窗口里再导出即可直接保存文件。
- 换设备：在新设备打开软件，用"从备份文件恢复"导入即可。
- 家人的账本：让对方导出备份，你用"导入他人账本"加载，会出现第二个账本，可在合并/拆分视图间切换。

## 安卓 APK

浏览器版和 APK 共用同一套 `index.html + css/ + js/`，APK 只是套了一层 WebView 并注入 `window.NativeLedger`。

**安装包**：`dist/有余-v2.5.0-debug.apk`（约 20 MB，debug 证书签名，可直接安装）。

安装步骤：把 APK 传到手机 → 点击安装 → 系统提示"未知来源"时允许 → 打开后按提示授予相机、录音、通知权限。
自动记账还需要额外一步：在"我的 → 自动记账 → 申请通知权限"里打开"有余"的通知使用权（系统设置页），否则读不到微信/支付宝的支付通知。

**构建**（改了网页代码后重新打包）：

```bash
bash scripts/build-apk.sh          # 调试包，产物复制到 dist/
bash scripts/build-apk.sh release  # 发布包（当前同样用 debug 证书）
```

脚本会自动先把网页资源同步进 `android/app/src/main/assets/www`，再调 Gradle 打包。

**本机工具链**（已装好，无需 Android Studio）：

| 组件 | 位置 |
|---|---|
| JDK 17 | `C:\Program Files\Eclipse Adoptium\jdk-17.0.21.9-hotspot` |
| Android SDK | `C:\Users\wangg\Android\Sdk`（platform 34、build-tools 34.0.0、platform-tools） |
| Gradle 8.7 | `C:\Users\wangg\Android\tools\gradle-8.7` |

### 并行开发约定

网页版是主代码，APK 不单独改前端：

1. 改 `index.html` / `css/` / `js/`
2. `node scripts/sync-web.js` 同步到 APK 资源目录
3. `bash scripts/build-apk.sh` 重新出包

`tests/p39-android-shell.test.js` 会检查 `assets/www` 与网页版是否一致，忘记同步会直接测试失败。

### 原生桥契约

| 方法 | 作用 |
|---|---|
| `requestNotificationPermission()` | 打开系统的通知使用权页面，返回当前是否已授权 |
| `isNotificationAccessGranted()` | 只查询通知使用权状态 |
| `onPaymentNotification(callbackName)` | 注册回调名，原生收到通知后调用 `window.__nativePayment(通知原文)` |
| `ocrImageAsync(base64, token)` | 原生 ML Kit 中文 OCR，完成后回调 `window.__nativeOcrResult(token, 文本)` |
| `saveFileAsync(name, base64, token)` | 弹系统"另存为"，完成后回调 `window.__nativeSaveResult(token, 是否成功, 路径)` |

浏览器里这些能力不存在时自动降级：通知用"我的 → 自动记账"粘贴模拟，OCR 提示手动填金额，备份走浏览器另存为/下载。

## 需要联网的功能

平时完全离线。只有这些情况会联网：
1. 账户 → 汇率管理 → 一键联网更新汇率
2. 我的 → 账号与同步（当前版本已关闭入口，见下方说明）

## 云端（可选）

账号与同步的服务端在 `cloudfunctions/ledger`，是腾讯云开发（CloudBase）的一个云函数，按 `action` 分发：

```
register / login / loginByCode / requestCode / bindPhone / deleteAccount / push / pull / syncState / health
```

- **从零部署**（开通环境 → pgdoc 插件 → 建集合索引 → 部署 → HTTP 路由 → 前端接入）见 `docs/cloud-deploy.md`，一键脚本 `ENV_ID=xxx bash scripts/cloud-deploy.sh`。
- 云函数细节、接口约定见 `cloudfunctions/ledger/README.md`；短信签名与模板见 `docs/sms-setup.md`。
- 本地联调不用云环境：`cd cloudfunctions/ledger && node dev-server.js`，前端指向 `http://127.0.0.1:8787` 即可，验证码会直接回显。
- 没配 `window.LEDGER_CLOUD` 时前端走「本机演练」适配器，界面会标注「未上云」，数据不出设备。

安全要点：密码 scrypt 哈希、手机号 AES-256-GCM 加密 + HMAC 查询哈希、验证码与 token 只存哈希、数据严格按账号隔离、`accountId` 只从 token 推导。

## 测试

```bash
node tests/run-all.js
```

逐阶段测试位于 `tests/p0-*.test.js` 到 `tests/p56-*.test.js`；p11 覆盖三种存储环境降级，p33–p38 覆盖 v2 的预算、自动记账、AI、OCR 和 APK 桥接，p39 校验 APK 工程与前端资源同步，p41–p44 覆盖记账退出回首页、云同步、流水大类小类标注和账号界面，p45 覆盖云函数（验证码限流、越权隔离、换绑、注销），p46 覆盖大账本分批同步与凭证图片不入云，p47 覆盖隐私政策与注销，p48 覆盖验证码直登（自动建号、用途隔离、换号不换账号），p49–p50 覆盖云开发部署配置与真 HTTP 端到端同步，p51–p53 覆盖账号关闭、流水手势（含触屏左滑）与语音下线，p54 覆盖账单导入（合成 xlsx/GBK csv 样本、账户与分类自动创建、跳过与去重规则），p55 覆盖统计报表（翻月、四指标、收支汇总、分类汇总、分类流水与标签汇总、分类/标签切换），p56 覆盖账单按文件撤回（余额回滚、账户分类回收、重新导入）。

云函数单独测（不需要云环境）：

```bash
node tests/p45-cloud-functions.test.js   # 内存存储 + 假短信通道
node scripts/build-legal.js --check      # 条款文档是否与 js/legal.js 一致
```

## 隐私与仓库卫生

- 仓库里**只允许**放 `tests/fixtures` 下两份纯合成账单样本；真实账单、回单、截图、备份文件一律不进 Git（`.gitignore` 已按扩展名拦截）。
- 提交前跑 `npm run privacy:check`：扫描手机号、邮箱、身份证号、16–19 位卡号/订单号，以及账单/图片类文件。
- 启用提交钩子（一次性）：`git config core.hooksPath .githooks`，之后每次 commit 自动跑同一检查。
- 如果曾经把真实账单提交进历史，仅删文件不够，必须重写历史并 `git gc --prune=now`；本项目历史中的旧样本与含金额的工作日志已按此清理。

## 技术说明

- 原生 HTML/CSS/JS，无框架、无构建、无外部依赖。
- 数据层 IndexedDB，不可用时自动降级 localStorage / 内存，金额以整数"分"存储避免浮点误差。
- 图表用 Canvas 手绘。
- 安卓 APK 后续用套壳方式跟上，与浏览器版共用代码。
