/**
 * 记账页点 X / 点遮罩退出时，已经填好的这一笔自动保存；空草稿直接关闭。
 */
const assert = require('assert');
const { launchPersistent, makeProfile, fileUrl } = require('./helpers/browser');

(async () => {
  const ctx = await launchPersistent(makeProfile('p31-autosave'));
  try {
    const page = await ctx.newPage({ viewport: { width: 480, height: 860 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(fileUrl('index.html'));
    await page.waitForFunction(() => window.__APP_READY__ === true);

    // 1) 空草稿点 X：直接关掉，不报错也不新增流水
    const empty = await page.evaluate(async () => {
      const before = App.store.getState().transactions.length;
      App.pages.add();
      document.querySelector('.sheet-mask:last-of-type .sheet-close').click();
      await new Promise(r => setTimeout(r, 150));
      return { before, after: App.store.getState().transactions.length,
        sheet: !!document.querySelector('.sheet-mask') };
    });
    assert.strictEqual(empty.before, empty.after, '空草稿不应自动保存');
    assert.strictEqual(empty.sheet, false, '空草稿也应正常关闭');

    // 2) 填好一笔支出后点 X：自动保存
    const closed = await page.evaluate(async () => {
      const before = App.store.getState().transactions.length;
      App.pages.add();
      document.querySelector('[data-type="expense"]').click();
      await new Promise(r => setTimeout(r, 60));
      document.querySelector('[data-cat]').click();
      await new Promise(r => setTimeout(r, 60));
      document.querySelector('#f-amount').value = '88.80';
      document.querySelector('#f-note').value = '关掉也要存';
      document.querySelector('.sheet-mask:last-of-type .sheet-close').click();
      await new Promise(r => setTimeout(r, 600));
      const tx = App.store.getState().transactions.find(t => t.note === '关掉也要存');
      return {
        before, after: App.store.getState().transactions.length,
        tx: tx ? { amount: tx.amount, type: tx.type, categoryId: tx.categoryId } : null,
        sheet: !!document.querySelector('.sheet-mask'),
        toast: Array.prototype.map.call(document.querySelectorAll('.toast'), t => t.textContent)
      };
    });
    assert.strictEqual(closed.after, closed.before + 1, '点 X 应自动保存已填好的支出');
    assert.ok(closed.tx, '自动保存的流水应可查到');
    assert.strictEqual(closed.tx.amount, 8880, '金额应正确保存为分');
    assert.strictEqual(closed.tx.type, 'expense', '类型应正确保存');
    assert.ok(closed.tx.categoryId, '分类应正确保存');
    assert.strictEqual(closed.sheet, false, '自动保存后弹窗应关闭');
    assert.ok(closed.toast.some(t => t.includes('已自动保存')), '应提示已自动保存');

    // 3) 点遮罩退出同样保存，避免点偏一点就丢单
    const mask = await page.evaluate(async () => {
      const before = App.store.getState().transactions.length;
      App.pages.add();
      document.querySelector('[data-type="income"]').click();
      await new Promise(r => setTimeout(r, 60));
      document.querySelector('[data-cat]').click();
      await new Promise(r => setTimeout(r, 60));
      document.querySelector('#f-amount').value = '12.34';
      document.querySelector('#f-note').value = '点遮罩也存';
      const el = document.querySelector('.sheet-mask:last-of-type');
      el.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await new Promise(r => setTimeout(r, 600));
      const tx = App.store.getState().transactions.find(t => t.note === '点遮罩也存');
      return { before, after: App.store.getState().transactions.length, amount: tx && tx.amount };
    });
    assert.strictEqual(mask.after, mask.before + 1, '点遮罩退出也应自动保存');
    assert.strictEqual(mask.amount, 1234, '点遮罩保存的金额应正确');

    assert.deepStrictEqual(errors, [], '不应有异常: ' + errors.join(','));
    await ctx.close();
    console.log('P31 关闭自动保存测试通过');
    process.exit(0);
  } catch (e) {
    try { await ctx.close(); } catch (_) { }
    console.error('P31 失败:', e.stack || e.message);
    process.exit(1);
  }
})();
