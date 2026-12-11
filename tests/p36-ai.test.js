/**
 * AI 记账：本地自然语言解析金额/收支/分类/账户/日期，并填进可修改的记账草稿。
 */
const assert = require('assert');
const { launchPersistent, makeProfile, fileUrl } = require('./helpers/browser');

(async () => {
  const ctx = await launchPersistent(makeProfile('p36-ai'));
  try {
    const page = await ctx.newPage({ viewport: { width: 480, height: 860 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(fileUrl('index.html'));
    await page.waitForFunction(() => window.__APP_READY__ === true);

    const ids = await page.evaluate(async () => {
      const s = App.store.getState();
      const ewallet = s.accounts.find(a => a.type === 'ewallet');
      const bank = s.accounts.find(a => a.type === 'bank');
      await App.store.save('accounts', Object.assign({}, ewallet, { name: '微信零钱' }));
      return { ewalletId: ewallet.id, bankId: bank.id };
    });

    const lunch = await page.evaluate(() => {
      const p = App.ai.parse('昨天午餐 38 元 微信零钱');
      return { type: p.type, amount: p.amount, accountId: p.accountId, categoryId: p.categoryId,
        date: p.date, note: p.note, catName: App.store.categoryById(p.categoryId).name,
        yesterday: App.util.addDays(App.util.dateStr(), -1) };
    });
    assert.strictEqual(lunch.type, 'expense', '午餐应识别为支出');
    assert.strictEqual(lunch.amount, 3800, '应识别 38 元');
    assert.strictEqual(lunch.accountId, ids.ewalletId, '应识别「微信零钱」账户');
    assert.strictEqual(lunch.catName, '餐饮', '应识别为餐饮');
    assert.strictEqual(lunch.date, lunch.yesterday, '「昨天」应解析成昨天');

    const salary = await page.evaluate(() => {
      const p = App.ai.parse('工资 10000 到银行卡');
      return { type: p.type, amount: p.amount, accountId: p.accountId,
        catName: App.store.categoryById(p.categoryId).name };
    });
    assert.strictEqual(salary.type, 'income', '工资应识别为收入');
    assert.strictEqual(salary.amount, 1000000, '应识别 10000 元');
    assert.strictEqual(salary.accountId, ids.bankId, '应识别银行卡');
    assert.strictEqual(salary.catName, '工资', '应识别为工资分类');

    const explicitDate = await page.evaluate(() => App.ai.parse('12月1日 打车 25.5 元').date);
    assert.ok(/^\d{4}-12-01$/.test(explicitDate), '应识别 12 月 1 日，实际：' + explicitDate);

    const bad = await page.evaluate(() => App.ai.parse('今天心情不错'));
    assert.ok(bad.error && bad.error.includes('金额'), '没金额应给出提示');

    // 从记账页点「AI 记账」→ 识别 → 填入，金额/类型/分类同步
    const filled = await page.evaluate(async () => {
      Array.prototype.slice.call(document.querySelectorAll('.sheet-mask')).forEach(m => m.remove());
      App.pages.add();
      document.querySelector('#f-ai').click();
      await new Promise(r => setTimeout(r, 80));
      document.querySelector('#ai-text').value = '午餐 38 元 微信零钱';
      document.querySelector('#ai-parse').click();
      await new Promise(r => setTimeout(r, 80));
      const preview = document.querySelector('#ai-preview').textContent;
      document.querySelector('#ai-fill').click();
      await new Promise(r => setTimeout(r, 120));
      const d = App.pages.record.getDraft();
      return {
        preview,
        amount: document.querySelector('#f-amount') ? document.querySelector('#f-amount').value : '',
        activeTab: (document.querySelector('.rec-tab.active') || {}).textContent || '',
        draft: { type: d.type, amount: d.amount, categoryId: d.categoryId, note: d.note },
        aiSheet: Array.prototype.some.call(document.querySelectorAll('.sheet-head span'), s => s.textContent === 'AI 记账')
      };
    });
    assert.ok(filled.preview.includes('餐饮') && filled.preview.includes('38.00'), 'AI 预览应显示分类和金额');
    assert.strictEqual(filled.amount, '38.00', 'AI 结果应填进金额输入框');
    assert.strictEqual(filled.activeTab, '支出', '应切到支出页签');
    assert.strictEqual(filled.draft.type, 'expense', '草稿类型应为支出');
    assert.strictEqual(filled.draft.amount, 3800, '草稿金额应为 38 元');
    assert.ok(filled.draft.categoryId, '草稿应带分类');
    assert.strictEqual(filled.aiSheet, false, '填入后 AI 弹层应关闭');

    // 「我的」有 AI 记账入口
    const mine = await page.evaluate(() => {
      Array.prototype.slice.call(document.querySelectorAll('.sheet-mask')).forEach(m => m.remove());
      App.router.go('mine');
      return document.getElementById('view').textContent;
    });
    assert.ok(mine.includes('智能记账') && mine.includes('AI 文字记账'), '我的页应有 AI 记账入口');

    assert.deepStrictEqual(errors, [], '不应有异常: ' + errors.join(','));
    await ctx.close();
    console.log('P36 AI 记账测试通过');
    process.exit(0);
  } catch (e) {
    try { await ctx.close(); } catch (_) { }
    console.error('P36 失败:', e.stack || e.message);
    process.exit(1);
  }
})();
