/**
 * 自动记账的逐笔识别：按卡号后四位/银行名匹配账户，按商户归类，入账后仍可修改。
 */
const assert = require('assert');
const { launchPersistent, makeProfile, fileUrl } = require('./helpers/browser');

(async () => {
  const ctx = await launchPersistent(makeProfile('p40-autobook-card'));
  try {
    const page = await ctx.newPage({ viewport: { width: 480, height: 860 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(fileUrl('index.html'));
    await page.waitForFunction(() => window.__APP_READY__ === true);

    const ids = await page.evaluate(async () => {
      const s = App.store.getState();
      const bank = s.accounts.find(a => a.type === 'bank');
      const ewallet = s.accounts.find(a => a.type === 'ewallet');
      await App.store.save('accounts', Object.assign({}, bank, {
        name: '工商银行信用卡', cardTail: '0001', balance: 100000
      }));
      await App.store.save('accounts', Object.assign({}, ewallet, {
        name: '微信零钱', balance: 50000
      }));
      const ccb = {
        id: App.util.uid(), ledgerId: bank.ledgerId, name: '建设银行储蓄卡', type: 'bank',
        currency: 'CNY', balance: 20000, sort: 5, archived: false, createdAt: Date.now()
      };
      await App.store.save('accounts', ccb);
      await App.autobook.setAccount('wechat', ewallet.id);
      return { bankId: bank.id, ewalletId: ewallet.id, ccbId: ccb.id };
    });

    // 1) 通知里带「使用工商银行信用卡(0001)支付」→ 按尾号认出账户，商户拼多多 → 购物
    const card = await page.evaluate(async () => {
      const d = await App.autobook.ingest('微信支付 ￥6.90 收款方：拼多多 使用工商银行信用卡(0001)支付');
      return {
        id: d.id, accountId: d.accountId, by: d.match.account.by, label: d.match.account.label,
        catLabel: d.match.category.label, catBy: d.match.category.by, categoryId: d.categoryId,
        merchant: d.merchant, amount: d.amount, card: d.card,
        explain: App.autobook.explainMatch(d)
      };
    });
    assert.strictEqual(card.amount, 690, '应识别 6.90 元');
    assert.strictEqual(card.card.tail, '0001', '应抽到卡号后四位');
    assert.strictEqual(card.card.bank, '工商银行', '应识别出银行');
    assert.strictEqual(card.card.kind, 'credit', '应识别为信用卡');
    assert.strictEqual(card.accountId, ids.bankId, '应按尾号匹配到工商银行信用卡');
    assert.strictEqual(card.by, 'cardTail', '识别依据应为卡号后四位');
    assert.strictEqual(card.merchant, '拼多多', '应识别商户为拼多多');
    assert.strictEqual(card.catLabel, '购物', '拼多多应归到购物');
    assert.strictEqual(card.catBy, 'merchant', '应按商户归类');
    assert.ok(card.categoryId, '应落到具体分类 id');
    assert.ok(card.explain.includes('0001'), '识别说明应写明尾号');
    assert.ok(card.explain.includes('购物'), '识别说明应写明分类');

    // 2) 尾号没配置过，但银行名对得上 → 按银行匹配
    const byBank = await page.evaluate(async () => {
      const d = await App.autobook.ingest('微信支付 ￥12.00 收款方：瑞幸咖啡 使用建设银行信用卡(7777)支付');
      return { accountId: d.accountId, by: d.match.account.by, label: d.match.account.label,
        cat: d.match.category.label };
    });
    assert.strictEqual(byBank.by, 'bank', '没有该尾号时应退回按银行匹配');
    assert.strictEqual(byBank.accountId, ids.ccbId, '应匹配到建设银行储蓄卡');
    assert.strictEqual(byBank.cat, '餐饮', '瑞幸应归到餐饮');

    // 3) 通知里没有任何卡信息 → 用兜底账户
    const fallback = await page.evaluate(async () => {
      const d = await App.autobook.ingest('微信支付 ￥3.00 收款方：地铁');
      return { accountId: d.accountId, by: d.match.account.by };
    });
    assert.strictEqual(fallback.by, 'default', '无卡信息应使用兜底账户');
    assert.strictEqual(fallback.accountId, ids.ewalletId, '兜底账户应为微信零钱');

    // 4) 确认入账后，账户扣款且流水带自动标记
    const confirmed = await page.evaluate(async (draftId) => {
      const tx = await App.autobook.confirm(draftId);
      return { txId: tx.id, amount: tx.amount, source: tx.source, auto: tx.autoImported,
        accountId: tx.accountId, balance: App.store.accountById(tx.accountId).balance };
    }, card.id);
    assert.strictEqual(confirmed.source, 'auto', '流水来源应为自动');
    assert.strictEqual(confirmed.auto, true, '应带自动入账标记');
    assert.strictEqual(confirmed.accountId, ids.bankId, '应记到识别出的信用卡');
    assert.strictEqual(confirmed.balance, 99310, '信用卡应扣 6.90 元');

    // 5) 自动入账的流水可以再改：金额改成 8.80，自动标记保留，余额按新金额重算
    const edited = await page.evaluate(async (txId) => {
      App.pages.record.openEdit(txId);
      await new Promise(r => setTimeout(r, 120));
      document.querySelector('#f-amount').value = '8.80';
      document.querySelector('.sheet-close').click();
      await new Promise(r => setTimeout(r, 400));
      const tx = App.store.getState().transactions.find(t => t.id === txId);
      return { amount: tx.amount, source: tx.source, auto: tx.autoImported,
        balance: App.store.accountById(tx.accountId).balance };
    }, confirmed.txId);
    assert.strictEqual(edited.amount, 880, '修改后金额应生效');
    assert.strictEqual(edited.source, 'auto', '修改后仍应保留自动来源');
    assert.strictEqual(edited.auto, true, '修改后仍应保留自动标记');
    assert.strictEqual(edited.balance, 99120, '余额应按修改后的金额重算');

    // 6) 自动记账面板显示识别说明和最近自动入账
    const panel = await page.evaluate(async () => {
      Array.prototype.slice.call(document.querySelectorAll('.sheet-mask')).forEach(m => m.remove());
      App.pages.autobook.openPanel();
      await new Promise(r => setTimeout(r, 150));
      const text = document.querySelector('.sheet-body').textContent;
      return {
        text: text,
        hasTailRow: text.includes('尾号 0001'),
        hasRecent: !!document.querySelector('[data-edit]'),
        matchLines: document.querySelectorAll('.match-line').length
      };
    });
    assert.ok(panel.hasTailRow, '面板应列出已配置卡号的账户');
    assert.ok(panel.matchLines >= 2, '草稿应显示识别依据');
    assert.ok(panel.hasRecent, '应能从这里修改最近自动入账的流水');

    assert.deepStrictEqual(errors, [], '不应有异常: ' + errors.join(','));
    await ctx.close();
    console.log('P40 自动识别账户与商户分类测试通过');
    process.exit(0);
  } catch (e) {
    try { await ctx.close(); } catch (_) { }
    console.error('P40 失败:', e.stack || e.message);
    process.exit(1);
  }
})();
