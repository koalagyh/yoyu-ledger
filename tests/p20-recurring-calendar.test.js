/**
 * 验收 9：周期账在其它月份的日历上也要显示（预计）
 * - 未来期次以「预计」形式出现在日历和当日明细
 * - 不入账、不改余额、不计入实际收支
 * - 有期数限制的规则，超出期数不再显示
 */
const assert = require('assert');
const { launchPersistent, makeProfile, fileUrl } = require('./helpers/browser');

(async () => {
  const ctx = await launchPersistent(makeProfile('p20-proj'));
  try {
    const page = await ctx.newPage({ viewport: { width: 480, height: 860 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(fileUrl('index.html'));
    await page.waitForFunction(() => window.__APP_READY__ === true);

    // 建一个「每月 8 号 65 元」的周期账（从今天起算，下一次是本月 8 号）
    const setup = await page.evaluate(async () => {
      const s = App.store.getState();
      const cat = s.categories.find(c => c.kind === 'expense' && !c.parentId);
      const tx = {
        type: 'expense', amount: 6500, accountId: s.accounts[0].id, categoryId: cat.id,
        note: '会员费', date: App.util.dateStr(), ledgerId: s.ledgers[0].id
      };
      await App.recurring.saveRule({ ruleType: 'monthly-day', daysOfMonth: [8], endType: 'forever' }, tx);
      const rule = App.store.getState().recurringRules[0];
      return { next: rule.nextRunDate, amount: rule.template.amount, txCount: App.store.getState().transactions.length };
    });
    assert.ok(setup.next, '周期规则应算出下次执行日期');

    // 1) 看下个月：日历 8 号应显示 -65.00（预计）
    const nextMonth = await page.evaluate(async (next) => {
      const d = new Date(next + 'T00:00:00');
      d.setMonth(d.getMonth() + 1);
      const key = App.util.dateStr(d);
      App.router.go('home', { date: key });
      await new Promise(r => setTimeout(r, 200));
      const cell = document.querySelector('[data-date="' + key + '"]');
      const proj = cell ? cell.querySelector('.cal-amt.projected') : null;
      return {
        key,
        cellText: cell ? cell.textContent : '',
        hasProjected: !!proj,
        projText: proj ? proj.textContent : '',
        dayDetail: document.getElementById('day-detail').textContent,
        hasProjRow: !!document.querySelector('#day-detail .tx-row.projected'),
        txCount: App.store.getState().transactions.length,
        monthExpense: App.balance.monthSummary(key.slice(0, 7)).expense
      };
    }, setup.next);
    assert.ok(nextMonth.hasProjected, '下个月 8 号日历应显示预计金额，单元格内容：' + nextMonth.cellText);
    assert.ok(nextMonth.projText.includes('65.00'), '预计金额应为 -65.00，实际：' + nextMonth.projText);
    assert.ok(nextMonth.hasProjRow, '当日明细应列出预计流水');
    assert.ok(nextMonth.dayDetail.includes('预计'), '明细应标注「预计」');
    assert.strictEqual(nextMonth.txCount, setup.txCount, '预计流水不能写进账本');
    assert.strictEqual(nextMonth.monthExpense, 0, '预计不能计入实际月支出');

    // 2) 翻月份时，下方明细要跟着切到当月（原来会停留在上一次选中的日期）
    const flip = await page.evaluate(async () => {
      App.router.go('home', { date: App.util.dateStr() });
      await new Promise(r => setTimeout(r, 150));
      document.querySelector('[data-act="next"]').click();
      await new Promise(r => setTimeout(r, 200));
      const label = document.getElementById('day-label').textContent;
      const month = document.getElementById('month-label').textContent;
      return { label, month };
    });
    assert.ok(flip.label.startsWith(flip.month.replace(/[^0-9]/g, '').slice(0, 4)) || flip.label.includes('-'),
      '明细日期应属于当前月份，实际：' + flip.label + ' / ' + flip.month);
    const labelMonth = flip.label.slice(0, 7).split('-')[1];
    const shownMonth = String(Number(flip.month.match(/(\d+)\s*月/)[1]));
    assert.strictEqual(String(Number(labelMonth)), shownMonth, '明细应切到所看月份，实际 ' + flip.label + ' vs ' + flip.month);

    // 3) 有期数限制：连续 2 期，第 3 个月不再显示
    const limited = await page.evaluate(async () => {
      const s = App.store.getState();
      await App.store.remove('recurringRules', s.recurringRules[0].id);
      const cat = s.categories.find(c => c.kind === 'expense' && !c.parentId);
      const tx = { type: 'expense', amount: 6500, accountId: s.accounts[0].id, categoryId: cat.id,
        note: '分期', date: App.util.dateStr(), ledgerId: s.ledgers[0].id };
      await App.recurring.saveRule({ ruleType: 'monthly-day', daysOfMonth: [8], endType: 'count', count: 2 }, tx);
      const rule = App.store.getState().recurringRules[0];
      const base = new Date(rule.nextRunDate + 'T00:00:00');
      function shift(n) { const d = new Date(base); d.setMonth(d.getMonth() + n); return App.util.dateStr(d); }
      return { m1: shift(0), m2: shift(1), m3: shift(2) };
    });
    const counts = await page.evaluate((days) => {
      const out = {};
      Object.keys(days).forEach(k => {
        const map = App.balance.projectedMap(days[k].slice(0, 7));
        out[k] = (map[days[k]] || { items: [] }).items.length;
      });
      return out;
    }, limited);
    assert.strictEqual(counts.m1, 1, '第 1 期应显示');
    assert.strictEqual(counts.m2, 1, '第 2 期应显示');
    assert.strictEqual(counts.m3, 0, '超过 2 期后不再显示预计，实际：' + JSON.stringify(counts));

    // 4) 预计流水不可点开编辑
    const clickProj = await page.evaluate(async (key) => {
      App.router.go('home', { date: key });
      await new Promise(r => setTimeout(r, 200));
      const row = document.querySelector('#day-detail .tx-row.projected');
      if (!row) return { ok: false };
      row.click();
      await new Promise(r => setTimeout(r, 150));
      return { ok: true, sheetOpen: !!document.querySelector('.sheet-mask'), toast: (document.querySelector('.toast') || {}).textContent };
    }, limited.m1);
    assert.ok(clickProj.ok, '应有预计流水行');
    assert.strictEqual(clickProj.sheetOpen, false, '预计流水不应打开编辑');
    assert.ok(clickProj.toast.includes('预计'), '应提示这是预计流水，实际：' + clickProj.toast);

    assert.deepStrictEqual(errors, [], '不应有异常: ' + errors.join(','));
    await ctx.close();
    console.log('P20 周期账日历投影测试通过');
    process.exit(0);
  } catch (e) {
    try { await ctx.close(); } catch (_) { }
    console.error('P20 失败:', e.stack || e.message);
    process.exit(1);
  }
})();
