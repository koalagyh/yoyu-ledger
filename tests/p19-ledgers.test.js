/**
 * 验收 8：账本管理独立模块 + 多选合并 + 来源标注 + 右上角常驻切换
 */
const assert = require('assert');
const { launchPersistent, makeProfile, fileUrl } = require('./helpers/browser');

(async () => {
  const ctx = await launchPersistent(makeProfile('p19-ledger'));
  try {
    const page = await ctx.newPage({ viewport: { width: 480, height: 820 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(fileUrl('index.html'));
    await page.waitForFunction(() => window.__APP_READY__ === true);

    // 准备：自己的账本记一笔，另造一个「老婆的账本」并导入
    const prep = await page.evaluate(async () => {
      const s = App.store.getState();
      const u = App.util;
      const cat = s.categories.find(c => c.kind === 'expense' && !c.parentId);
      App.pages.add();
      const d = App.pages.record.getDraft();
      Object.assign(d, { type: 'expense', amount: 10000, accountId: s.accounts[0].id, categoryId: cat.id, note: '我的支出' });
      await new Promise(r => { App.pages.record.saveTx(); setTimeout(r, 400); });

      // 构造他人账本：复制当前备份，改名后导入
      const payload = App.backup.exportData();
      payload.ledgers = payload.ledgers.map(l => Object.assign({}, l, { name: '老婆的账本' }));
      payload.accounts = payload.accounts.map(a => Object.assign({}, a, { name: '她的' + a.name }));
      payload.transactions = payload.transactions.map(t => Object.assign({}, t, { note: '她的支出' }));
      const led = await App.backup.importLedger(payload);
      return { ledgers: App.store.getState().ledgers.map(l => l.name), imported: led.name };
    });
    assert.strictEqual(prep.ledgers.length, 2, '应有 2 个账本，实际：' + prep.ledgers.join(','));

    // 1) 我的页有独立的「账本管理」入口
    await page.evaluate(() => App.router.go('mine'));
    assert.ok(await page.$('#ledger-btn'), '「我的」应有账本管理入口');
    await page.click('#ledger-btn');
    await page.waitForSelector('[data-ledger-check]');
    const panel = await page.evaluate(() => ({
      rows: document.querySelectorAll('[data-ledger-check]').length,
      mode: document.querySelector('#lg-mode').textContent,
      checked: Array.prototype.filter.call(document.querySelectorAll('[data-ledger-check]'), c => c.checked).length,
      hasImport: !!document.querySelector('#lg-import'),
      text: document.querySelector('.sheet-body').textContent
    }));
    assert.strictEqual(panel.rows, 2, '应列出 2 个账本');
    assert.strictEqual(panel.checked, 1, '默认只勾选自己的账本');
    assert.strictEqual(panel.mode, '只看自己', '默认是只看自己');
    assert.ok(panel.hasImport, '导入他人账本应在这个模块里');
    assert.ok(panel.text.includes('合并'), '应说明合并是什么意思');

    // 2) 勾选第二个账本（按名字找，不依赖顺序）→ 进入合并视图
    await page.evaluate(() => {
      const row = Array.from(document.querySelectorAll('.ledger-row')).find(r => r.textContent.includes('老婆的账本'));
      row.querySelector('input').click();
    });
    await page.waitForTimeout(400);
    const merged = await page.evaluate(() => ({
      viewMode: App.store.getState().settings.viewMode,
      visible: App.store.getVisibleLedgerIds().length,
      toggle: document.querySelector('#ledger-toggle').textContent
    }));
    assert.strictEqual(merged.viewMode, 'merged', '多选后应进入合并视图');
    assert.strictEqual(merged.visible, 2, '合并视图应包含 2 个账本');
    assert.strictEqual(merged.toggle, '合并 2 本', '右上角按钮应显示合并本数，实际：' + merged.toggle);

    // 3) 关掉账本管理面板，合并后账户与流水相加，并标注来源
    await page.evaluate(() => {
      const close = document.querySelector('.sheet-mask .sheet-close');
      if (close) close.click();
    });
    const homeView = await page.evaluate(async () => {
      App.router.go('home');
      await new Promise(r => setTimeout(r, 150));
      const detail = document.getElementById('day-detail');
      return {
        expense: App.balance.monthSummary(App.util.dateStr().slice(0, 7)).expense,
        tags: Array.from(detail.querySelectorAll('.ledger-tag')).map(t => t.textContent),
        rows: detail.querySelectorAll('.tx-row').length
      };
    });
    assert.strictEqual(homeView.expense, 20000, '合并后支出应为 200 元（两本各 100）');
    assert.strictEqual(homeView.rows, 2, '合并后当天应有 2 笔流水');
    assert.ok(homeView.tags.length === 2 && homeView.tags.some(t => t.includes('老婆')), '每笔流水应标注来源账本，实际：' + homeView.tags.join(','));

    const accView = await page.evaluate(async () => {
      App.router.go('accounts');
      await new Promise(r => setTimeout(r, 150));
      return {
        tags: Array.from(document.querySelectorAll('.acc-row .ledger-tag')).map(t => t.textContent),
        rows: document.querySelectorAll('.acc-row').length
      };
    });
    assert.ok(accView.tags.length >= 2, '合并后账户也应标注来源，实际：' + accView.tags.length);
    assert.strictEqual(accView.rows, 6, '合并后应显示两本账本的账户（3+3）');

    // 4) 右上角按钮切回只看自己
    await page.click('#ledger-toggle');
    await page.waitForTimeout(400);
    const split = await page.evaluate(() => ({
      viewMode: App.store.getState().settings.viewMode,
      visible: App.store.getVisibleLedgerIds().length,
      toggle: document.querySelector('#ledger-toggle').textContent,
      expense: App.balance.monthSummary(App.util.dateStr().slice(0, 7)).expense,
      tags: document.querySelectorAll('.ledger-tag').length
    }));
    assert.strictEqual(split.viewMode, 'split', '点按钮应切回只看自己');
    assert.strictEqual(split.visible, 1, '只看自己时只含 1 个账本');
    assert.strictEqual(split.toggle, '只看自己', '按钮文案应变为只看自己');
    assert.strictEqual(split.expense, 10000, '只看自己时支出应回到 100 元');
    assert.strictEqual(split.tags, 0, '只看自己时不需要来源标注');

    // 5) 按钮在任意页面都在
    for (const tab of ['home', 'accounts', 'stats', 'mine']) {
      await page.evaluate(t => App.router.go(t), tab);
      await page.waitForTimeout(80);
      const visible = await page.evaluate(() => {
        const b = document.getElementById('ledger-toggle');
        if (!b) return false;
        const r = b.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && r.top >= 0 && r.right <= window.innerWidth + 1;
      });
      assert.ok(visible, tab + ' 页右上角应有常驻切换按钮');
    }

    assert.deepStrictEqual(errors, [], '不应有异常: ' + errors.join(','));
    await ctx.close();
    console.log('P19 账本管理测试通过');
    process.exit(0);
  } catch (e) {
    try { await ctx.close(); } catch (_) { }
    console.error('P19 失败:', e.stack || e.message);
    process.exit(1);
  }
})();
