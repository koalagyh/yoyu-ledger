'use strict';

/**
 * 生成 vivo 上架素材：
 *   docs/store/icon-512.png          512×512 直角图标（vivo 要求 256/512、≤500KB）
 *   docs/store/shot-01..05.png       1080×1920 竖屏截图（3–5 张、≤2MB）
 *
 * 截图里的数据全部是脚本注入的合成演示数据，绝不摄入真实账本。
 * 运行：node scripts/make-store-assets.js
 */
const fs = require('fs');
const path = require('path');
const { launchPersistent, makeProfile, fileUrl } = require('../tests/helpers/browser');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'docs', 'store');

// 与 Android 矢量图标一致的账本图形
const ICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 108 108">
<rect width="108" height="108" fill="#2F6BFF"/>
<path fill="#FFFFFF" d="M32,30 L68,30 A6,6 0 0 1 74,36 L74,72 A6,6 0 0 1 68,78 L32,78 A4,4 0 0 1 28,74 L28,34 A4,4 0 0 1 32,30 Z"/>
<path fill="#D6E2FF" d="M36,30 L42,30 L42,78 L36,78 Z"/>
<path fill="#2F6BFF" d="M49,42 L66,42 L66,46 L49,46 Z"/>
<path fill="#8FA9E8" d="M49,52 L66,52 L66,56 L49,56 Z"/>
<path fill="#2F6BFF" d="M49,62 L53,62 L53,70 L49,70 Z M56,58 L60,58 L60,70 L56,70 Z M63,54 L67,54 L67,70 L63,70 Z"/>
</svg>`;

// 合成演示数据：金额与名称均为示例，不含任何真实账本信息。
// 分类和账户用应用自己的默认数据，保证界面渲染和真机一致。
async function seedDemo(page) {
  await page.evaluate(async function () {
    const st = App.store.getState();
    const cats = st.categories;
    function catId(kind, name) {
      const c = cats.find(function (x) { return x.kind === kind && x.name === name && !x.parentId; });
      return c ? c.id : (cats.find(function (x) { return x.kind === kind && !x.parentId; }) || {}).id;
    }
    const accounts = st.accounts;
    const now = new Date();
    const ym = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0');
    const tx = [];
    const rows = [
      [1, 'expense', '餐饮', 3800, '午餐', '12:30'],
      [2, 'expense', '交通', 600, '地铁通勤', '08:40'],
      [3, 'expense', '购物', 12800, '日用品', '19:20'],
      [5, 'expense', '餐饮', 2650, '晚饭', '18:10'],
      [5, 'income', '工资', 1200000, '月薪', '10:00'],
      [8, 'expense', '娱乐', 4500, '电影', '20:00'],
      [10, 'expense', '居住', 180000, '房租', '09:00'],
      [12, 'expense', '医疗', 3200, '药品', '15:30'],
      [15, 'income', '投资', 36000, '基金收益', '11:00'],
      [18, 'expense', '餐饮', 4200, '朋友聚餐', '19:50'],
      [20, 'expense', '通讯', 5800, '话费充值', '10:20'],
      [22, 'expense', '教育', 9800, '书籍', '14:00'],
      [24, 'income', '兼职', 80000, '稿费', '16:00'],
      [25, 'expense', '人情', 20000, '红包', '12:00'],
      [28, 'expense', '其他', 1500, '杂项', '17:00'],
      [new Date().getDate(), 'expense', '餐饮', 2800, '今日午餐', '12:10']
    ];
    rows.forEach(function (r, i) {
      tx.push({
        id: 'demo_store_' + i,
        ledgerId: st.ledgers[0].id,
        type: r[1],
        amount: r[3],
        categoryId: catId(r[1], r[2]),
        accountId: accounts[i % accounts.length].id,
        date: ym + '-' + String(r[0]).padStart(2, '0'),
        time: r[5],
        note: r[4],
        createdAt: Date.now() - (30 - r[0]) * 86400000
      });
    });
    await App.store.saveMany('transactions', tx);
    const patch = {};
    accounts.forEach(function (a, i) {
      patch[a.id] = i === 1 ? 925600 : (i === 0 ? 32600 : 84230);
    });
    await Promise.all(accounts.map(function (a) {
      return App.store.save('accounts', Object.assign({}, a, { balance: patch[a.id] }));
    }));
  });
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const ctx = await launchPersistent(makeProfile('store-assets'), {
    viewport: { width: 540, height: 960 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true
  });
  try {
    // 1) 图标：用与 Android 矢量图完全一致的图形，512×512 直角。
    // 浏览器上下文带 2 倍像素比，把 SVG 自身尺寸写成 256，截出来正好 512 物理像素。
    const iconPage = await ctx.newPage();
    await iconPage.setViewportSize({ width: 256, height: 256 });
    const iconSvg256 = ICON_SVG.replace('width="512" height="512"', 'width="256" height="256"');
    // isMobile 上下文必须声明 viewport，否则布局视口会被放大到 980px，SVG 只占左上角
    await iconPage.setContent('<meta name="viewport" content="width=device-width,initial-scale=1"><style>html,body{margin:0;padding:0}</style>' + iconSvg256);
    await iconPage.screenshot({ path: path.join(OUT, 'icon-512.png') });
    await iconPage.close();

    // 2) 截图：注入合成数据后逐页截屏
    const page = await ctx.newPage();
    await page.goto(fileUrl('index.html'));
    await page.waitForFunction(() => window.__APP_READY__ === true);
    await seedDemo(page);
    // 回到首页并定位到演示数据所在月份
    await page.evaluate(function () {
      const d = new Date();
      App.router.go('home', { month: d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') });
    });
    await page.waitForTimeout(400);

    const shots = [
      { name: 'shot-01-home', tab: 'home', note: '点年月标题可弹出 iOS 风格滚轮' },
      { name: 'shot-02-record', tab: 'add', note: '记账：内置数字键盘与图标分类' },
      { name: 'shot-03-accounts', tab: 'accounts', note: '账户：净资产、分组折叠、隐私开关' },
      { name: 'shot-04-stats', tab: 'stats', note: '统计：收支概览与分类排行' },
      { name: 'shot-05-mine', tab: 'mine', note: '我的：账本管理、备份与导入' }
    ];
    for (const s of shots) {
      await page.evaluate(function (tab) { App.router.go(tab); }, s.tab);
      await page.waitForTimeout(320);
      await page.screenshot({ path: path.join(OUT, s.name + '.png') });
    }
    await page.close();
    console.log('素材已生成：' + OUT);
  } finally {
    await ctx.close();
  }
}

main().catch(function (e) { console.error(e); process.exit(1); });
