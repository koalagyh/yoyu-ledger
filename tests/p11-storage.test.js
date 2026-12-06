/**
 * P11 存储降级测试
 * 覆盖三种运行环境：
 *  1. 正常（IndexedDB 可用）
 *  2. IndexedDB 被禁用、localStorage 可用（预览面板等受限环境）
 *  3. 全部本地存储被禁用（沙箱窗口）→ 内存兜底，必须明确告知用户数据不保存
 */
const assert = require('assert');
const { launchPersistent, makeProfile, fileUrl } = require('./helpers/browser');

async function openApp(page) {
  await page.goto(fileUrl('index.html'));
  await page.waitForFunction(() => window.__APP_READY__ === true, { timeout: 15000 });
}

function blockIndexedDB() {
  Object.defineProperty(window, 'indexedDB', {
    configurable: true,
    get() { throw new DOMException('access denied', 'SecurityError'); }
  });
}

function blockLocalStorage() {
  Object.defineProperty(window, 'localStorage', {
    configurable: true,
    get() { throw new DOMException('access denied', 'SecurityError'); }
  });
}

(async () => {
  console.log('P11 存储降级测试');

  // ---------- 1. 正常环境 ----------
  {
    const ctx = await launchPersistent(makeProfile('p11-idb'));
    const page = await ctx.newPage();
    await openApp(page);

    const r = await page.evaluate(() => ({
      kind: App.db.kind(),
      banner: !!document.getElementById('app-banner'),
      accounts: App.store.getState().accounts.length
    }));
    assert.strictEqual(r.kind, 'idb', '正常环境应使用 IndexedDB');
    assert.strictEqual(r.banner, false, '正常环境不应出现存储警告条');
    assert.ok(r.accounts > 0, '默认账户应已初始化');
    console.log('  ✓ 正常环境走 IndexedDB，无警告');
    await ctx.close();
  }

  // ---------- 2. IndexedDB 被禁用，localStorage 可用 ----------
  {
    const ctx = await launchPersistent(makeProfile('p11-local'));
    const page = await ctx.newPage();
    await page.addInitScript(blockIndexedDB);
    await openApp(page);

    const r1 = await page.evaluate(async () => {
      const s = App.store.getState();
      const acc = s.accounts[0];
      await App.store.save('accounts', Object.assign({}, acc, { name: '现金标记' }));
      await App.store.save('transactions', {
        id: 'p11-tx', ledgerId: s.ledgers[0].id, type: 'expense', amount: 1234,
        accountId: acc.id, date: App.util.dateStr(), time: '10:00', note: '降级测试'
      });
      const b = document.getElementById('app-banner');
      return {
        kind: App.db.kind(),
        bannerText: b ? b.textContent : '',
        bannerClass: b ? b.className : '',
        storageText: App.storageText(),
        pages: document.getElementById('view').innerHTML.length
      };
    });
    assert.strictEqual(r1.kind, 'local', 'IndexedDB 被禁用时应降级到 localStorage');
    assert.strictEqual(r1.bannerText, '', 'localStorage 也是持久化保存，不应再弹警告条');
    assert.strictEqual(r1.bannerClass, '', 'localStorage 模式不应出现警告样式');
    assert.ok(r1.storageText.includes('localStorage'), '存储状态文案仍应说明用的是 localStorage');
    assert.ok(r1.pages > 100, '降级后界面仍应正常渲染');
    console.log('  ✓ IndexedDB 禁用时降级 localStorage，不再弹容量警告');

    await page.reload();
    await page.waitForFunction(() => window.__APP_READY__ === true, { timeout: 15000 });
    const r2 = await page.evaluate(() => {
      const s = App.store.getState();
      const acc = s.accounts.find(a => a.name === '现金标记');
      return {
        kind: App.db.kind(),
        renamed: !!acc,
        tx: s.transactions.filter(t => t.id === 'p11-tx').length
      };
    });
    assert.strictEqual(r2.kind, 'local', '刷新后仍应使用 localStorage');
    assert.ok(r2.renamed, '刷新后账户改名应保留（数据真的存住了）');
    assert.strictEqual(r2.tx, 1, '刷新后流水应保留');
    console.log('  ✓ localStorage 降级模式下数据刷新不丢');
    await ctx.close();
  }

  // ---------- 3. 全部本地存储被禁用 → 内存兜底 ----------
  {
    const ctx = await launchPersistent(makeProfile('p11-memory'));
    const page = await ctx.newPage();
    await page.addInitScript(blockIndexedDB);
    await page.addInitScript(blockLocalStorage);
    await openApp(page);

    const r1 = await page.evaluate(async () => {
      const s = App.store.getState();
      await App.store.save('transactions', {
        id: 'p11-mem', ledgerId: s.ledgers[0].id, type: 'expense', amount: 999,
        accountId: s.accounts[0].id, date: App.util.dateStr(), time: '09:00'
      });
      const b = document.getElementById('app-banner');
      return {
        kind: App.db.kind(),
        bannerText: b ? b.textContent : '',
        bannerClass: b ? b.className : '',
        tx: App.store.getState().transactions.length,
        storageText: App.storageText()
      };
    });
    assert.strictEqual(r1.kind, 'memory', '全部存储被禁用时应退回内存');
    assert.ok(r1.bannerText.includes('刷新'), '必须明确告知刷新会丢数据');
    assert.ok(r1.bannerClass.includes('error'), '内存模式应显示错误级提示');
    assert.ok(r1.tx >= 1, '内存模式下仍可正常记账（不崩溃）');
    assert.ok(r1.storageText.includes('内存'), '存储状态文案应说明是内存');
    console.log('  ✓ 全禁用时退回内存，界面可用且有强提示');

    await page.reload();
    await page.waitForFunction(() => window.__APP_READY__ === true, { timeout: 15000 });
    const r2 = await page.evaluate(() => ({
      tx: App.store.getState().transactions.length,
      banner: !!document.getElementById('app-banner')
    }));
    assert.strictEqual(r2.tx, 0, '内存模式刷新后数据应清空（如实反映不保存）');
    assert.ok(r2.banner, '刷新后仍应提示数据不会保存');
    console.log('  ✓ 内存模式刷新后清空，与提示一致（不假装保存）');
    await ctx.close();
  }

  console.log('P11 全部通过');
})().catch(e => {
  console.error('P11 失败：', e && e.stack || e);
  process.exit(1);
});
