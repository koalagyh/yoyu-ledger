/**
 * 验收2-1：自定义外币币种
 * - 汇率表可新增任意 3 位币种代码和汇率，可删除
 * - 新增账户的币种下拉跟着汇率表走（不再只有固定五种）
 * - 外币账户按汇率折算进总资产
 */
const assert = require('assert');
const { launchPersistent, makeProfile, fileUrl } = require('./helpers/browser');

(async () => {
  const ctx = await launchPersistent(makeProfile('p21-cur'));
  try {
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(fileUrl('index.html'));
    await page.waitForFunction(() => window.__APP_READY__ === true);

    await page.evaluate(() => App.router.go('accounts'));
    await page.click('#manage-rates');
    await page.waitForSelector('#add-cur');

    // 1) 新增 AUD，汇率 4.7
    await page.click('#add-cur');
    await page.waitForSelector('#cur-code');
    await page.fill('#cur-code', 'aud');
    await page.fill('#cur-rate', '4.7');
    await page.click('#cur-save');
    await page.waitForFunction(() =>
      App.store.getState().exchangeRates.some(r => r.currency === 'AUD' && r.rateToCNY === 4.7));
    const added = await page.evaluate(() => {
      const r = App.store.getState().exchangeRates.find(x => x.currency === 'AUD');
      return { code: r.currency, rate: r.rateToCNY, builtin: r.builtin,
        visible: Array.from(document.querySelectorAll('[data-rate]')).some(i => i.getAttribute('data-rate') === 'AUD') };
    });
    assert.strictEqual(added.code, 'AUD', '小写输入应自动转大写');
    assert.strictEqual(added.rate, 4.7);
    assert.strictEqual(added.builtin, false, '自定义币种应标记为非内置');
    assert.ok(added.visible, '汇率列表应显示 AUD');

    // 2) 重复币种被拒绝
    await page.click('#add-cur');
    await page.fill('#cur-code', 'AUD');
    await page.fill('#cur-rate', '5');
    await page.click('#cur-save');
    await page.waitForTimeout(200);
    const dupe = await page.evaluate(() => ({
      rate: App.store.getState().exchangeRates.find(r => r.currency === 'AUD').rateToCNY,
      toasts: Array.prototype.map.call(document.querySelectorAll('.toast'), t => t.textContent).join(' | ')
    }));
    assert.strictEqual(dupe.rate, 4.7, '重复添加不能覆盖已有汇率');
    assert.ok(dupe.toasts.includes('已经存在'), '应提示已存在，实际：' + dupe.toasts);
    await page.evaluate(() => {
      var all = document.querySelectorAll('.sheet-mask');
      if (all.length) all[all.length - 1].querySelector('.sheet-close').click();
    });

    // 3) 账户币种下拉包含 AUD，且能按汇率折算
    const created = await page.evaluate(async () => {
      Array.prototype.slice.call(document.querySelectorAll('.sheet-mask')).forEach(m => m.remove());
      App.router.go('accounts');
      await new Promise(r => setTimeout(r, 80));
      document.querySelector('#add-account').click();
      await new Promise(r => setTimeout(r, 80));
      const options = Array.from(document.querySelectorAll('#a-cur option')).map(o => o.textContent);
      document.querySelector('#a-name').value = '澳元账户';
      document.querySelector('#a-cur').value = 'AUD';
      document.querySelector('#a-bal').value = '100';
      document.querySelector('#a-save').click();
      await new Promise(r => setTimeout(r, 400));
      const a = App.store.getState().accounts.find(x => x.name === '澳元账户');
      return { options, currency: a && a.currency, balance: a && a.balance,
        totals: App.balance.totals() };
    });
    assert.ok(created.options.includes('AUD'), '账户币种应包含自定义币种，实际：' + created.options.join(','));
    assert.strictEqual(created.currency, 'AUD');
    assert.strictEqual(created.balance, 10000, '100 澳元 = 10000 分（澳元单位）');
    assert.strictEqual(created.totals.asset, 47000, '100 AUD × 4.7 = 470 元 = 47000 分');

    // 4) 有账户在用的币种不能删；账户改掉后可以删
    const guarded = await page.evaluate(async () => {
      App.router.go('accounts');
      await new Promise(r => setTimeout(r, 80));
      document.querySelector('#manage-rates').click();
      await new Promise(r => setTimeout(r, 80));
      const btn = document.querySelector('[data-delrate="AUD"]');
      btn.click();
      await new Promise(r => setTimeout(r, 150));
      return {
        toasts: Array.prototype.map.call(document.querySelectorAll('.toast'), t => t.textContent).join(' | '),
        exists: App.store.getState().exchangeRates.some(r => r.currency === 'AUD')
      };
    });
    assert.ok(guarded.exists, '有账户在用币种时不应删除');
    assert.ok(guarded.toasts.includes('已有账户'), '应提示原因，实际：' + guarded.toasts);

    const removed = await page.evaluate(async () => {
      const s = App.store.getState();
      const a = s.accounts.find(x => x.name === '澳元账户');
      await App.store.remove('accounts', a.id);
      Array.prototype.slice.call(document.querySelectorAll('.sheet-mask')).forEach(m => m.remove());
      App.router.go('accounts');
      await new Promise(r => setTimeout(r, 80));
      document.querySelector('#manage-rates').click();
      await new Promise(r => setTimeout(r, 80));
      document.querySelector('[data-delrate="AUD"]').click();
      await new Promise(r => setTimeout(r, 120));
      document.querySelector('.modal [data-yes]').click();
      await new Promise(r => setTimeout(r, 300));
      return !App.store.getState().exchangeRates.some(r => r.currency === 'AUD');
    });
    assert.ok(removed, '没人用的自定义币种应能删除');

    assert.deepStrictEqual(errors, [], '不应有异常: ' + errors.join(','));
    await ctx.close();
    console.log('P21 自定义币种测试通过');
    process.exit(0);
  } catch (e) {
    try { await ctx.close(); } catch (_) { }
    console.error('P21 失败:', e.stack || e.message);
    process.exit(1);
  }
})();
