/**
 * 预算模块：月度总预算、分类预算、已用/剩余/超支，首页与「我的」可见。
 */
const assert = require('assert');
const { launchPersistent, makeProfile, fileUrl } = require('./helpers/browser');

(async () => {
  const ctx = await launchPersistent(makeProfile('p35-budget'));
  try {
    const page = await ctx.newPage({ viewport: { width: 480, height: 860 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(fileUrl('index.html'));
    await page.waitForFunction(() => window.__APP_READY__ === true);

    const setup = await page.evaluate(async () => {
      const s = App.store.getState();
      const acc = s.accounts[0];
      const food = s.categories.find(c => c.kind === 'expense' && c.name === '餐饮' && !c.parentId);
      const lunch = s.categories.find(c => c.parentId === food.id && c.name === '午餐');
      const traffic = s.categories.find(c => c.kind === 'expense' && c.name === '交通' && !c.parentId);
      const date = App.util.dateStr();
      await App.balance.applyDelta({ type: 'expense', amount: 100000, accountId: acc.id }, 1);
      await App.store.save('transactions', { id: 'b-food', ledgerId: s.ledgers[0].id, type: 'expense',
        amount: 100000, accountId: acc.id, categoryId: food.id, subCategoryId: lunch.id,
        date: date, time: '12:00', note: '午餐', source: 'manual', createdAt: Date.now() });
      await App.balance.applyDelta({ type: 'expense', amount: 50000, accountId: acc.id }, 1);
      await App.store.save('transactions', { id: 'b-traffic', ledgerId: s.ledgers[0].id, type: 'expense',
        amount: 50000, accountId: acc.id, categoryId: traffic.id,
        date: date, time: '13:00', note: '打车', source: 'manual', createdAt: Date.now() });
      await App.budgets.setBudget(date, null, 200000);
      await App.budgets.setBudget(date, food.id, 80000);
      return { month: date.slice(0, 7), foodId: food.id };
    });

    const summary = await page.evaluate(() => App.budgets.summary());
    assert.strictEqual(summary.spent, 150000, '总已花应为 1500');
    assert.strictEqual(summary.budget, 200000, '总预算应为 2000');
    assert.strictEqual(summary.remaining, 50000, '剩余应为 500');
    assert.strictEqual(summary.percent, 75, '已用应为 75%');
    assert.strictEqual(summary.over, false, '还没超总预算');
    const food = summary.categories.find(c => c.categoryId === setup.foodId);
    assert.ok(food, '应有餐饮分类预算');
    assert.strictEqual(food.spent, 100000, '餐饮已花应包含小分类');
    assert.strictEqual(food.percent, 125, '餐饮应已超预算 125%');
    assert.strictEqual(food.over, true, '餐饮应标记超支');

    // 首页出现预算卡
    const home = await page.evaluate(() => {
      App.router.go('home');
      return { text: (document.getElementById('home-budget') || {}).textContent || '', has: !!document.getElementById('home-budget') };
    });
    assert.strictEqual(home.has, true, '设置预算后首页应出现预算卡');
    assert.ok(home.text.includes('本月预算') && home.text.includes('75%'), '首页应显示预算进度，实际：' + home.text);

    // 预算面板能打开并保存总预算
    const panel = await page.evaluate(async () => {
      App.pages.budgets.openPanel();
      await new Promise(r => setTimeout(r, 100));
      const text = document.querySelector('.sheet-body').textContent;
      document.querySelector('#budget-total').value = '3000';
      document.querySelector('#budget-save').click();
      await new Promise(r => setTimeout(r, 300));
      return { text, summary: App.budgets.summary() };
    });
    assert.ok(panel.text.includes('本月总预算') && panel.text.includes('分类预算'), '预算面板应有总预算和分类预算');
    assert.strictEqual(panel.summary.budget, 300000, '通过面板应能保存总预算 3000');

    // 「我的」有预算入口
    const mine = await page.evaluate(() => {
      Array.prototype.slice.call(document.querySelectorAll('.sheet-mask')).forEach(m => m.remove());
      App.router.go('mine');
      return document.getElementById('view').textContent;
    });
    assert.ok(mine.includes('预算'), '我的页应有预算入口');
    assert.ok(mine.includes('已用'), '我的页应显示预算使用情况');

    // 刷新后预算仍在
    await page.reload();
    await page.waitForFunction(() => window.__APP_READY__ === true);
    const persisted = await page.evaluate(() => App.budgets.summary());
    assert.strictEqual(persisted.budget, 300000, '刷新后预算应保留');

    assert.deepStrictEqual(errors, [], '不应有异常: ' + errors.join(','));
    await ctx.close();
    console.log('P35 预算模块测试通过');
    process.exit(0);
  } catch (e) {
    try { await ctx.close(); } catch (_) { }
    console.error('P35 失败:', e.stack || e.message);
    process.exit(1);
  }
})();
