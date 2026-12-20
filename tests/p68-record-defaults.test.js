/**
 * P68 记账默认值：
 * 1) 新记一笔的账户默认是上一次记账用过的账户，而不是固定现金；
 * 2) 首页日历选中某天后点加号，记账日期默认是那天；
 * 3) 保存后首页仍停留在该天；编辑旧流水不受影响。
 */
const assert = require('assert');
const { launchPersistent, makeProfile, fileUrl } = require('./helpers/browser');

(async () => {
  const ctx = await launchPersistent(makeProfile('p68-record-defaults'),
    { viewport: { width: 480, height: 860 }, hasTouch: true, isMobile: true });
  try {
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(fileUrl('index.html'));
    await page.waitForFunction(() => window.__APP_READY__ === true);

    const today = await page.evaluate(() => App.util.dateStr());

    // 造两笔流水：第一笔用「银行卡」，第二笔用「电子钱包」。
    // 这样最近使用的账户应是「电子钱包」，而不是排在前面的「现金」。
    const ids = await page.evaluate(async (today) => {
      const s = App.store.getState();
      const bank = s.accounts.find(a => a.type === 'bank');
      const wallet = s.accounts.find(a => a.type === 'ewallet');
      const cash = s.accounts.find(a => a.type === 'cash');
      function tx(id, acc, day) {
        return { id, ledgerId: s.ledgers[0].id, type: 'expense', amount: 1000,
          accountId: acc.id, categoryId: s.categories.find(c => c.kind === 'expense' && !c.parentId).id,
          date: day, time: '12:00', note: '默认账户测试' };
      }
      await App.store.saveMany('transactions', [
        tx('p68-old1', bank, today),
        tx('p68-old2', wallet, today)
      ]);
      // 手动写入最近使用顺序：钱包最新，其次银行卡
      await App.store.saveSettings({ recentAccountIds: [wallet.id, bank.id, cash.id] });
      return { wallet: wallet.id, bank: bank.id, cash: cash.id };
    }, today);
    await page.waitForTimeout(120);

    // 1) 点加号：默认账户应是电子钱包
    await page.tap('[data-tab="add"]');
    await page.waitForSelector('.rec-account-row');
    const first = await page.evaluate(() => ({
      accountId: App.pages.record.getDraft().accountId,
      date: App.pages.record.getDraft().date,
      label: document.querySelector('.rec-account-row').textContent
    }));
    assert.strictEqual(first.accountId, ids.wallet,
      '默认账户应是上次用的电子钱包，不是现金：' + first.label);
    assert.strictEqual(first.date, today, '没选日期时应默认今天');

    // 关掉弹层回首页
    await page.evaluate(() => document.querySelector('.sheet-mask .sheet-close').click());
    await page.waitForTimeout(150);

    // 2) 选一个非今天的日期
    const picked = await page.evaluate((today) => {
      const cell = Array.prototype.slice.call(document.querySelectorAll('#cal-grid .cal-cell'))
        .find(c => c.getAttribute('data-date') && c.getAttribute('data-date') !== today);
      if (!cell) return null;
      cell.click();
      return cell.getAttribute('data-date');
    }, today);
    assert.ok(picked, '日历里应有其他日期可选');

    // 再点加号：日期应是选中的那天，账户仍是上次用的
    await page.tap('[data-tab="add"]');
    await page.waitForSelector('#f-date');
    const second = await page.evaluate(() => ({
      accountId: App.pages.record.getDraft().accountId,
      date: App.pages.record.getDraft().date,
      inputDate: document.getElementById('f-date').value
    }));
    assert.strictEqual(second.date, picked, '记账日期应跟随首页选中日：期望 ' + picked + '，实际 ' + second.date);
    assert.strictEqual(second.inputDate, picked, '日期输入框也应显示选中日');
    assert.strictEqual(second.accountId, ids.wallet, '默认账户仍应是上次用的账户');

    // 3) 保存后回首页，仍停留在选中日
    await page.evaluate(() => {
      document.querySelectorAll('.cat-grid .cat-item[data-cat]')[0].click();
    });
    await page.fill('#f-amount', '12');
    await page.evaluate(() => {
      const done = Array.prototype.find.call(document.querySelectorAll('.rec-key'),
        b => b.getAttribute('data-key') === 'done');
      done.click();
    });
    await page.waitForTimeout(350);
    const after = await page.evaluate(() => ({
      tab: App.router.current(),
      label: document.getElementById('day-label') ? document.getElementById('day-label').textContent : '',
      pickedDate: App.pages.home.getSelectedDate()
    }));
    assert.strictEqual(after.tab, 'home', '保存后应回首页');
    assert.ok(after.label.includes(picked), '保存后首页应停留在选中日：' + after.label);
    assert.strictEqual(after.pickedDate, picked, '首页选中日期应保持');

    // 4) 编辑旧流水时不受默认值影响
    await page.evaluate((id) => App.pages.record.openEdit(id), 'p68-old1');
    await page.waitForTimeout(150);
    const edit = await page.evaluate(() => ({
      accountId: App.pages.record.getDraft().accountId,
      date: App.pages.record.getDraft().date
    }));
    assert.strictEqual(edit.accountId, ids.bank, '编辑时应沿用原流水账户');
    assert.strictEqual(edit.date, today, '编辑时应沿用原流水日期');

    assert.deepStrictEqual(errors, [], '不应有 JS 报错：' + errors.join(' | '));
    console.log('P68 记账默认账户与日期：通过');
  } finally {
    await ctx.close();
  }
})().catch(e => {
  console.error(e);
  process.exit(1);
});
