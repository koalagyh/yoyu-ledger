# vivo 商店素材

本目录文件由 `node scripts/make-store-assets.js` 生成，**全部使用合成演示数据**，不含任何真实账单、账户或截图。

| 文件 | 规格 | 用途 |
|---|---|---|
| `icon-512.png` | 512×512 PNG，直角 | vivo 后台 ICON（要求 256 或 512、≤500KB） |
| `shot-01-home.png` | 1080×1920 | 首页：月历 + 收支 + 年月滚轮 |
| `shot-02-record.png` | 1080×1920 | 记账：图标分类 + 内置数字键盘 |
| `shot-03-accounts.png` | 1080×1920 | 账户：净资产 + 分组折叠 + 隐私开关 |
| `shot-04-stats.png` | 1080×1920 | 统计：收支与分类排行 |
| `shot-05-mine.png` | 1080×1920 | 我的：备份、账本、账单导入 |

vivo 截图要求：jpg/png、1080×1920、单张 ≤2MB、3–5 张、统一竖屏、不能出现 iPhone 外观。上面 5 张都符合。

重新生成：

```bash
node scripts/make-store-assets.js
```

生成脚本内的演示数据写死在 `seedDemo()` 里，改金额/商户名不会影响真实账本（跑在独立的临时浏览器配置里）。

图标同时已按密度放进 `android/app/src/main/res/mipmap-*/ic_launcher.png`，安装到桌面的图标与这里提交的 PNG 同源，保证一致。
