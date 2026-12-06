/**
 * 支付通知自动记账：微信/支付宝识别 → 可改草稿 → 确认入账 → 流水标「自动」。
 */
const assert = require('assert');
const { launchPersistent, makeProfile, fileUrl } = require('./helpers/browser');

(async () => {
  const ctx = await launchPersistent(makeProfile('p34-autobook'));
  try {
    const page = await ctx.newPage({ viewport: { width: 480, height: 860 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(fileUrl('index.html'));
    await page.waitForFunction(() => window.__APP_READY__ === true);

    const base = await page.evaluate(async () => {
      const s = App.store.getState();
      const ewallet = s.accounts.find(a => a.type === 'ewallet');
      const bank = s.accounts.find(a => a.type === 'bank');
      await App.store.save('accounts', Object.assign({}, ewallet, { name: '微信零钱', balance: 100000 }));
      await App.store.save('accounts', Object.assign({}, bank, { name: '支付宝余额', balance: 50000 }));
      await App.autobook.setAccount('wechat', ewallet.id);
      await App.autobook.setAccount('alipay', bank.id);
      return { ewalletId: ewallet.id, bankId: bank.id };
    });

    // 1) 微信付款通知 → 支出草稿，账户映射到微信零钱，分类猜到餐饮
    const wechat = await page.evaluate(async () => {
      const d = await App.autobook.ingest('微信支付 ￥38.00 收款方：瑞幸咖啡');
      return {
        id: d.id, source: d.source, amount: d.amount, type: d.type, merchant: d.merchant,
        accountId: d.accountId, categoryId: d.categoryId, status: d.status, auto: d.auto,
        pending: App.autobook.pending().length
      };
    });
    assert.strictEqual(wechat.source, 'wechat', '应识别为微信支付');
    assert.strictEqual(wechat.amount, 3800, '应识别金额 38 元');
    assert.strictEqual(wechat.type, 'expense', '「收款方」不能误判成收入');
    assert.ok(wechat.merchant.includes('瑞幸'), '应识别商户');
    assert.strictEqual(wechat.accountId, base.ewalletId, '应映射到微信零钱');
    assert.ok(wechat.categoryId, '应猜到一个分类');
    assert.strictEqual(wechat.status, 'pending', '通知应先进入待确认草稿');
    assert.strictEqual(wechat.auto, true, '草稿应标记自动来源');
    assert.strictEqual(wechat.pending, 1, '待确认草稿应有 1 条');

    // 重复通知不重复生成草稿
    const dup = await page.evaluate(async () => {
      const d = await App.autobook.ingest('微信支付 ￥38.00 收款方：瑞幸咖啡');
      return { duplicate: !!d.duplicate, pending: App.autobook.pending().length };
    });
    assert.strictEqual(dup.duplicate, true, '同一条通知应去重');
    assert.strictEqual(dup.pending, 1, '重复通知不应增加草稿');

    // 2) 纠正金额后确认入账：账户扣款、流水带自动标记
    const confirmed = await page.evaluate(async (ids) => {
      const tx = await App.autobook.confirm(ids.draftId, { amount: 4000, accountId: ids.bankId });
      const draft = App.store.getState().autoDrafts.find(d => d.id === ids.draftId);
      App.router.go('home', { date: App.util.dateStr() });
      await new Promise(r => setTimeout(r, 120));
      return {
        tx: { id: tx.id, amount: tx.amount, source: tx.source, autoImported: tx.autoImported, accountId: tx.accountId },
        draftStatus: draft.status,
        pending: App.autobook.pending().length,
        bank: App.store.accountById(ids.bankId).balance,
        detail: document.querySelector('#day-detail').textContent
      };
    }, { draftId: wechat.id, bankId: base.bankId });
    assert.strictEqual(confirmed.tx.amount, 4000, '确认时应使用纠正后的金额');
    assert.strictEqual(confirmed.tx.source, 'auto', '流水来源应为自动');
    assert.strictEqual(confirmed.tx.autoImported, true, '流水应带自动入账标记');
    assert.strictEqual(confirmed.tx.accountId, base.bankId, '确认时应使用纠正后的账户');
    assert.strictEqual(confirmed.draftStatus, 'confirmed', '草稿应标记已确认');
    assert.strictEqual(confirmed.pending, 0, '确认后不再待确认');
    assert.strictEqual(confirmed.bank, 46000, '支付宝余额应扣 40 元');
    assert.ok(confirmed.detail.includes('自动'), '首页流水应显示「自动」标记');

    // 3) 支付宝收款通知 → 收入草稿 → 入账加钱
    const alipay = await page.evaluate(async (bankId) => {
      const d = await App.autobook.ingest('支付宝 收款 12.34 元 已到账');
      const tx = await App.autobook.confirm(d.id);
      return { type: d.type, amount: d.amount, source: d.source, txAmount: tx.amount,
        bank: App.store.accountById(bankId).balance };
    }, base.bankId);
    assert.strictEqual(alipay.source, 'alipay', '应识别为支付宝');
    assert.strictEqual(alipay.type, 'income', '收款应识别为收入');
    assert.strictEqual(alipay.amount, 1234, '应识别 12.34 元');
    assert.strictEqual(alipay.txAmount, 1234, '入账金额应正确');
    assert.strictEqual(alipay.bank, 47234, '支付宝余额应增加 12.34 元');

    // 4) 忽略草稿不产生流水
    const ignored = await page.evaluate(async () => {
      const before = App.store.getState().transactions.length;
      const d = await App.autobook.ingest('支付宝 支出 5.00 元 商户：便利店');
      await App.autobook.ignore(d.id);
      return { before, after: App.store.getState().transactions.length, pending: App.autobook.pending().length };
    });
    assert.strictEqual(ignored.after, ignored.before, '忽略草稿不应产生流水');
    assert.strictEqual(ignored.pending, 0, '忽略后待确认应为 0');

    // 5) APK 原生桥：注册通知回调后能自动进草稿
    const native = await page.evaluate(async () => {
      window.NativeLedger = {
        requestNotificationPermission: function () { return true; },
        onPaymentNotification: function (cb) { window.__nativePay = cb; }
      };
      const bound = App.autobook.bindNative();
      const perm = await App.autobook.requestPermission();
      window.__nativePay('微信支付 ￥6.60 收款方：地铁');
      await new Promise(r => setTimeout(r, 200));
      return { bound, granted: perm.granted, pending: App.autobook.pending().length,
        raw: (App.autobook.pending()[0] || {}).raw };
    });
    assert.strictEqual(native.bound, true, '应能注册 APK 支付通知回调');
    assert.strictEqual(native.granted, true, '应能调用 APK 通知权限');
    assert.strictEqual(native.pending, 1, '原生通知应进入待确认草稿');
    assert.ok((native.raw || '').includes('6.60'), '原生通知内容应保留');

    // 6) 关闭「先确认」后，原生通知直接入账并带自动标记
    const direct = await page.evaluate(async (ewalletId) => {
      var d = App.autobook.pending()[0];
      if (d) await App.autobook.confirm(d.id);
      await App.autobook.setReview(false);
      window.__nativePay('微信支付 ￥9.90 收款方：便利店');
      await new Promise(r => setTimeout(r, 350));
      var tx = App.store.getState().transactions.filter(t => t.autoImported).pop();
      return { pending: App.autobook.pending().length,
        amount: tx && tx.amount, source: tx && tx.source,
        balance: App.store.accountById(ewalletId).balance };
    }, base.ewalletId);
    assert.strictEqual(direct.pending, 0, '直接入账模式不应留下草稿');
    assert.strictEqual(direct.amount, 990, '直接入账金额应正确');
    assert.strictEqual(direct.source, 'auto', '直接入账仍应标记自动来源');
    assert.strictEqual(direct.balance, 98350, '微信零钱应扣掉 6.60 + 9.90 两笔');

    // 7) 「我的」有自动记账入口
    const mine = await page.evaluate(() => {
      Array.prototype.slice.call(document.querySelectorAll('.sheet-mask')).forEach(m => m.remove());
      App.router.go('mine');
      return document.getElementById('view').textContent;
    });
    assert.ok(mine.includes('自动记账'), '我的页应有自动记账入口');
    assert.ok(mine.includes('待确认'), '应显示待确认数量');

    assert.deepStrictEqual(errors, [], '不应有异常: ' + errors.join(','));
    await ctx.close();
    console.log('P34 支付通知自动记账测试通过');
    process.exit(0);
  } catch (e) {
    try { await ctx.close(); } catch (_) { }
    console.error('P34 失败:', e.stack || e.message);
    process.exit(1);
  }
})();
