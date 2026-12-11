/**
 * 验收 2：去掉「时间」字段
 * 记账页不再出现时间输入；流水列表不再显示时间；
 * 但内部仍记录时间戳用于同日排序，不能因此打乱顺序。
 */
const assert = require('assert');
const { launchPersistent, makeProfile, fileUrl } = require('./helpers/browser');

(async () => {
  const ctx = await launchPersistent(makeProfile('p13-time'));
  try {
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(fileUrl('index.html'));
    await page.waitForFunction(() => window.__APP_READY__ === true);

    // 1) 记账页没有时间字段
    await page.evaluate(() => App.pages.add());
    await page.waitForSelector('#f-date');
    const form = await page.evaluate(() => ({
      hasTimeInput: !!document.querySelector('#f-time'),
      hasTimeLabel: Array.from(document.querySelectorAll('.field > span')).some(s => s.textContent.includes('时间'))
    }));
    assert.strictEqual(form.hasTimeInput, false, '不应再有时间输入框');
    assert.strictEqual(form.hasTimeLabel, false, '不应再有「时间」标签');

    // 2) 通过界面正常记一笔，内部时间仍自动写入
    await page.click('.cat-grid .cat-item:has-text("餐饮")');
    await page.fill('#f-amount', '12.5');
    await page.fill('#f-note', '早餐');
    // 关掉记账页就等于保存，不再有「保存」按钮
    await page.click('.sheet-close');
    await page.waitForTimeout(400);
    const saved = await page.evaluate(() => {
      const tx = App.store.getState().transactions.find(t => t.note === '早餐');
      return tx ? { time: tx.time, date: tx.date, amount: tx.amount } : null;
    });
    assert.ok(saved, '应成功记账');
    assert.strictEqual(saved.amount, 1250, '金额应为 1250 分');
    assert.ok(/^\d{2}:\d{2}$/.test(saved.time), '内部仍应自动写入时间用于排序，实际：' + saved.time);

    // 3) 列表不显示时间，但仍按时间倒序
    const list = await page.evaluate(async () => {
      // 清掉前面那笔，否则它的时间就是「现在」，会随运行时刻不同而打乱顺序
      await App.db.clearAll();
      await App.store.load();
      const s = App.store.getState();
      const day = App.util.dateStr();
      const base = { ledgerId: s.ledgers[0].id, type: 'expense', accountId: s.accounts[0].id, date: day };
      await App.db.bulkPut({ transactions: [
        Object.assign({}, base, { id: 'ord-a', amount: 100, time: '08:00', note: '早' }),
        Object.assign({}, base, { id: 'ord-b', amount: 200, time: '20:00', note: '晚' })
      ] });
      await App.store.load();
      App.router.go('home');
      const rows = Array.from(document.querySelectorAll('#day-detail .tx-row'));
      return {
        notes: rows.map(r => r.querySelector('.tx-cat').textContent),
        subs: rows.map(r => r.querySelector('.tx-sub').textContent),
        html: document.getElementById('day-detail').innerHTML
      };
    });
    assert.ok(!/\d{2}:\d{2}/.test(list.html), '流水列表不应出现时间，实际：' + list.html.replace(/<[^>]+>/g, ' '));
    assert.ok(list.notes[0].includes('晚'), '应按时间倒序：20:00 的在前，实际顺序：' + list.notes.join(' | '));

    assert.deepStrictEqual(errors, [], '不应有异常: ' + errors.join(','));
    await ctx.close();
    console.log('P13 去掉时间字段测试通过');
    process.exit(0);
  } catch (e) {
    try { await ctx.close(); } catch (_) { }
    console.error('P13 失败:', e.stack || e.message);
    process.exit(1);
  }
})();
