/**
 * 验收 1：分类增删图标
 * 大分类行尾「+」直接新增；标签行「−」进入删除模式，各分类右上角出现 ×，点击即删；
 * 已有流水的分类不允许删除（保护数据）。
 */
const assert = require('assert');
const { launchPersistent, makeProfile, fileUrl } = require('./helpers/browser');

(async () => {
  const ctx = await launchPersistent(makeProfile('p12-cat'));
  try {
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(fileUrl('index.html'));
    await page.waitForFunction(() => window.__APP_READY__ === true);
    assert.deepStrictEqual(errors, [], '启动不应有异常: ' + errors.join(','));

    // 打开记账页（支出）
    await page.evaluate(() => App.pages.add());
    await page.waitForSelector('.cat-grid [data-addcat]');

    // 1) 大分类「+」新增
    await page.click('[data-addcat]');
    await page.waitForSelector('.modal-input');
    await page.fill('.modal-input', '宠物');
    await page.click('.modal [data-yes]');
    await page.waitForFunction(() =>
      Array.from(document.querySelectorAll('.cat-grid .cat-item')).some(b => b.textContent.trim() === '宠物'));
    const added = await page.evaluate(() => {
      const c = App.store.getState().categories.find(x => x.name === '宠物');
      return c ? { kind: c.kind, parentId: c.parentId, builtin: c.builtin } : null;
    });
    assert.ok(added, '新大分类应写入数据');
    assert.strictEqual(added.kind, 'expense', '应挂在当前类型（支出）下');
    assert.strictEqual(added.parentId, null, '应是大分类');
    assert.strictEqual(added.builtin, false, '自定义分类 builtin=false');

    // 2) 选一个大分类后，小分类行尾「+」新增
    await page.click('.cat-grid .cat-item:has-text("餐饮")');
    await page.waitForSelector('[data-addsubcat]');
    await page.click('[data-addsubcat]');
    await page.waitForSelector('.modal-input');
    await page.fill('.modal-input', '夜宵');
    await page.click('.modal [data-yes]');
    await page.waitForFunction(() =>
      Array.from(document.querySelectorAll('.sub-grid .sub-item')).some(b => b.textContent.trim() === '夜宵'));
    const sub = await page.evaluate(() => {
      const c = App.store.getState().categories.find(x => x.name === '夜宵');
      const parent = App.store.getState().categories.find(x => x.name === '餐饮');
      return c ? { parentId: c.parentId, ok: c.parentId === parent.id } : null;
    });
    assert.ok(sub && sub.ok, '小分类应挂到所选大分类下');

    // 3)「−」进入删除模式，每个分类出现 ×
    const beforeX = await page.evaluate(() => document.querySelectorAll('.cat-grid .cat-x').length);
    assert.strictEqual(beforeX, 0, '平时不应显示删除 ×');
    await page.click('#cat-del-mode');
    await page.waitForSelector('.cat-grid .cat-x');
    const xCount = await page.evaluate(() => document.querySelectorAll('.cat-grid .cat-x').length);
    const majorCount = await page.evaluate(() =>
      App.store.getState().categories.filter(c => c.kind === 'expense' && !c.parentId).length);
    assert.strictEqual(xCount, majorCount, '删除模式下每个大分类都应有 ×');
    const addHidden = await page.evaluate(() => !!document.querySelector('[data-addcat]'));
    assert.strictEqual(addHidden, false, '删除模式下隐藏「+」，避免误操作');

    // 4) 点 × 删除「宠物」
    await page.evaluate(() => {
      const cats = App.store.getState().categories.filter(c => c.name === '宠物');
      const x = document.querySelector('[data-delcat="' + cats[0].id + '"]');
      x.click();
    });
    await page.waitForFunction(() =>
      !Array.from(document.querySelectorAll('.cat-grid .cat-item')).some(b => b.textContent.includes('宠物')));
    const stillThere = await page.evaluate(() =>
      App.store.getState().categories.some(c => c.name === '宠物'));
    assert.strictEqual(stillThere, false, '删除后分类应从数据中移除');

    // 5) 有流水的分类不能删
    const blocked = await page.evaluate(async () => {
      const s = App.store.getState();
      const food = s.categories.find(c => c.name === '餐饮' && !c.parentId);
      await App.store.save('transactions', {
        id: 'cat-guard-tx', ledgerId: s.ledgers[0].id, type: 'expense', amount: 100,
        accountId: s.accounts[0].id, categoryId: food.id, date: App.util.dateStr(), time: '10:00'
      });
      const x = document.querySelector('[data-delcat="' + food.id + '"]');
      x.click();
      await new Promise(r => setTimeout(r, 200));
      const toast = document.querySelector('.toast');
      return {
        toast: toast ? toast.textContent : '',
        exists: App.store.getState().categories.some(c => c.id === food.id)
      };
    });
    assert.ok(blocked.exists, '已有流水的分类不能被删除');
    assert.ok(blocked.toast.includes('已有流水'), '应提示不能删除的原因，实际：' + blocked.toast);

    // 6) 删除大分类连带删掉小分类
    const cascade = await page.evaluate(async () => {
      const s = App.store.getState();
      const major = s.categories.find(c => c.name === '通讯' && !c.parentId);
      const subs = s.categories.filter(c => c.parentId === major.id).map(c => c.id);
      const x = document.querySelector('[data-delcat="' + major.id + '"]');
      x.click();
      await new Promise(r => setTimeout(r, 300));
      const after = App.store.getState().categories;
      return {
        majorGone: !after.some(c => c.id === major.id),
        subsGone: subs.every(id => !after.some(c => c.id === id)),
        subCount: subs.length
      };
    });
    assert.ok(cascade.subCount > 0, '「通讯」应带小分类');
    assert.ok(cascade.majorGone && cascade.subsGone, '删大分类应连带删除其小分类');

    await ctx.close();
    console.log('P12 分类增删测试通过');
    process.exit(0);
  } catch (e) {
    try { await ctx.close(); } catch (_) { }
    console.error('P12 失败:', e.stack || e.message);
    process.exit(1);
  }
})();
