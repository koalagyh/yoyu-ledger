/**
 * 点底部加号记账：弹层底下是首页，退出后自动回到首页日历流水；
 * 只填了金额、没选分类也必须存下来（记到「未分类」）。
 */
const assert = require('assert');
const { launchPersistent, makeProfile, fileUrl } = require('./helpers/browser');

(async () => {
  const ctx = await launchPersistent(makeProfile('p41-add-back'));
  try {
    const page = await ctx.newPage({ viewport: { width: 480, height: 860 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(fileUrl('index.html'));
    await page.waitForFunction(() => window.__APP_READY__ === true);

    // 1) 点加号：弹层打开，底下不能是空白，应该是首页日历
    const opened = await page.evaluate(async () => {
      document.querySelector('[data-tab="add"]').click();
      await new Promise(r => setTimeout(r, 200));
      return {
        tab: App.router.current(),
        sheet: !!document.querySelector('.sheet-mask'),
        hasCalendar: !!document.getElementById('cal-grid'),
        navActive: (document.querySelector('.nav-item.active') || {}).textContent
      };
    });
    assert.strictEqual(opened.sheet, true, '点加号应打开记账弹层');
    assert.strictEqual(opened.hasCalendar, true, '弹层底下应是首页日历，不能是空白页');
    assert.strictEqual(opened.navActive, '+', '底部导航应停在加号');

    // 2) 只填金额、不选分类，点 X：这笔要存下来，并回到首页
    const closed = await page.evaluate(async () => {
      const before = App.store.getState().transactions.length;
      const amount = document.querySelector('#f-amount');
      amount.value = '25.50';
      amount.dispatchEvent(new Event('input', { bubbles: true }));
      const note = document.querySelector('#f-note');
      note.value = '只填金额就退出';
      note.dispatchEvent(new Event('input', { bubbles: true }));
      document.querySelector('.sheet-mask .sheet-close').click();
      await new Promise(r => setTimeout(r, 800));
      const tx = App.store.getState().transactions.find(t => t.note === '只填金额就退出');
      return {
        before,
        after: App.store.getState().transactions.length,
        tx: tx ? { amount: tx.amount, type: tx.type, categoryId: tx.categoryId || null, accountId: tx.accountId } : null,
        tab: App.router.current(),
        sheet: !!document.querySelector('.sheet-mask'),
        navActive: (document.querySelector('.nav-item.active') || {}).textContent,
        hasCalendar: !!document.getElementById('cal-grid'),
        dayText: (document.getElementById('day-detail') || {}).textContent || ''
      };
    });
    assert.strictEqual(closed.after, closed.before + 1, '没选分类也要保存，不能把填的内容丢掉');
    assert.ok(closed.tx, '自动保存的流水应可查到');
    assert.strictEqual(closed.tx.amount, 2550, '金额应保存为 2550 分');
    assert.strictEqual(closed.tx.type, 'expense', '默认应记为支出');
    assert.strictEqual(closed.tx.categoryId, null, '没选分类时归为未分类');
    assert.ok(closed.tx.accountId, '没选账户时应用第一个资金账户兜底');
    assert.strictEqual(closed.sheet, false, '退出后弹层应关闭');
    assert.strictEqual(closed.tab, 'home', '退出后应自动回到首页');
    assert.strictEqual(closed.navActive, '首页', '底部导航应切回首页');
    assert.strictEqual(closed.hasCalendar, true, '回到首页后应显示日历');
    assert.ok(closed.dayText.includes('只填金额就退出'), '首页当天流水里应能看到这笔');

    // 3) 空草稿点加号再退出：同样回到首页，不留空白
    const empty = await page.evaluate(async () => {
      const before = App.store.getState().transactions.length;
      document.querySelector('[data-tab="add"]').click();
      await new Promise(r => setTimeout(r, 200));
      document.querySelector('.sheet-mask .sheet-close').click();
      await new Promise(r => setTimeout(r, 500));
      return {
        before,
        after: App.store.getState().transactions.length,
        tab: App.router.current(),
        hasCalendar: !!document.getElementById('cal-grid')
      };
    });
    assert.strictEqual(empty.after, empty.before, '空草稿不应新增流水');
    assert.strictEqual(empty.tab, 'home', '空草稿退出也应回首页');
    assert.strictEqual(empty.hasCalendar, true, '空草稿退出后首页日历应在');

    assert.deepStrictEqual(errors, [], '不应有异常: ' + errors.join(','));
    await ctx.close();
    console.log('P41 加号记账返回首页测试通过');
    process.exit(0);
  } catch (e) {
    try { await ctx.close(); } catch (_) { }
    console.error('P41 失败:', e.stack || e.message);
    process.exit(1);
  }
})();
