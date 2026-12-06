/**
 * 验收 4：账户点开即可改余额 + 资产负债口径
 * - 新建的账户（含负债类）点一下就能打开编辑，直接改余额
 * - 总资产只算资产类账户；总负债以负数呈现；净资产 = 总资产 + 总负债
 */
const assert = require('assert');
const { launchPersistent, makeProfile, fileUrl } = require('./helpers/browser');

(async () => {
  const ctx = await launchPersistent(makeProfile('p15-acc'));
  try {
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(fileUrl('index.html'));
    await page.waitForFunction(() => window.__APP_READY__ === true);

    // 1) 通过界面新建一个负债账户
    await page.evaluate(() => App.router.go('accounts'));
    await page.click('#add-account');
    await page.waitForSelector('#a-name');
    await page.fill('#a-name', '平安信用卡');
    await page.selectOption('#a-type', 'liability');
    await page.fill('#a-bal', '59');
    await page.click('#a-save');
    await page.waitForFunction(() =>
      Array.from(document.querySelectorAll('.acc-row')).some(r => r.textContent.includes('平安信用卡')));

    // 2) 点它必须能打开编辑（原 bug：新建账户点不开）
    await page.evaluate(() => {
      const row = Array.from(document.querySelectorAll('.acc-row')).find(r => r.textContent.includes('平安信用卡'));
      row.click();
    });
    await page.waitForSelector('#a-name');
    const opened = await page.evaluate(() => ({
      title: document.querySelector('.sheet-head span').textContent,
      name: document.querySelector('#a-name').value,
      type: document.querySelector('#a-type').value,
      bal: document.querySelector('#a-bal').value
    }));
    assert.strictEqual(opened.title, '编辑账户', '点账户应直接进入编辑');
    assert.strictEqual(opened.name, '平安信用卡', '应带出该账户名称');
    assert.strictEqual(opened.type, 'liability', '应带出负债类型');
    assert.strictEqual(opened.bal, '59', '应带出余额');

    // 3) 在编辑框里改余额（人工校对场景）
    await page.fill('#a-bal', '59');
    await page.click('#a-save');
    await page.waitForTimeout(300);

    // 4) 资产负债口径：现金 -52、信用卡 59 → 资产 -52、负债 -59、净资产 -111
    const t = await page.evaluate(async () => {
      const s = App.store.getState();
      const cash = s.accounts.find(a => a.type === 'cash');
      await App.store.save('accounts', Object.assign({}, cash, { balance: -5200 }));
      App.router.go('accounts');
      const view = document.getElementById('view').textContent;
      return { totals: App.balance.totals(), view };
    });
    assert.strictEqual(t.totals.asset, -5200, '总资产只算资产类账户，现金 -52 → -5200 分');
    assert.strictEqual(t.totals.liability, -5900, '总负债以负数呈现：信用卡欠 59 → -5900 分');
    assert.strictEqual(t.totals.net, -11100, '净资产 = -52 + (-59) = -111');
    assert.ok(t.view.includes('-52.00'), '页面应显示总资产 -52.00，实际：' + t.view.slice(0, 120));
    assert.ok(t.view.includes('-59.00'), '页面应显示总负债 -59.00');
    assert.ok(t.view.includes('-111.00'), '页面应显示净资产 -111.00');

    // 5) 账户流水入口还在
    const detail = await page.evaluate(async () => {
      const row = Array.from(document.querySelectorAll('.acc-row')).find(r => r.textContent.includes('平安信用卡'));
      row.click();
      await new Promise(r => setTimeout(r, 150));
      const btn = document.querySelector('#a-txs');
      if (!btn) return { ok: false };
      btn.click();
      await new Promise(r => setTimeout(r, 150));
      return { ok: !!document.querySelector('#back-edit'), text: document.querySelector('.sheet-head span').textContent };
    });
    assert.ok(detail.ok, '编辑弹窗里应有「查看该账户流水」并能打开流水页');

    assert.deepStrictEqual(errors, [], '不应有异常: ' + errors.join(','));
    await ctx.close();
    console.log('P15 账户编辑与资产负债口径测试通过');
    process.exit(0);
  } catch (e) {
    try { await ctx.close(); } catch (_) { }
    console.error('P15 失败:', e.stack || e.message);
    process.exit(1);
  }
})();
