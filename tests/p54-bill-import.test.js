const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { launchPersistent, makeProfile, fileUrl } = require('./helpers/browser');

// 真实的微信 xlsx（DEFLATE 压缩）与支付宝 GBK csv 结构，数据为合成样本
const WECHAT = path.join(__dirname, 'fixtures', 'wechat-bill.xlsx');
const ALIPAY = path.join(__dirname, 'fixtures', 'alipay-bill.csv');

function b64(p) { return fs.readFileSync(p).toString('base64'); }

(async () => {
  let ctx;
  try {
    /* ---------- A. 解析 + 规则 + 落库 ---------- */
    ctx = await launchPersistent(makeProfile('p54'));
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(fileUrl('index.html'));
    await page.waitForFunction(() => window.__APP_READY__ === true);

    const r = await page.evaluate(async ({ w, a }) => {
      function bytes(b64s) {
        const bin = atob(b64s);
        const u = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
        return u;
      }
      await App.db.clearAll();
      App.store.resetForTest();
      await App.store.load();

      const B = App.billimport;
      const wechat = B.parseBuffer(bytes(w), 'wechat-bill.xlsx');
      const alipay = B.parseBuffer(bytes(a), 'alipay-bill.csv');
      const all = wechat.records.concat(alipay.records);
      const planned = B.plan(all);
      const res = await B.commit(planned);

      const acc = name => {
        const x = App.store.getState().accounts.find(a2 => a2.name === name);
        return x ? { balance: x.balance, tail: x.cardTail || '', type: x.type } : null;
      };
      const item = cents => planned.items.find(i => i.amount === cents) || null;
      const again = B.plan(all);

      return {
        sources: [wechat.source, alipay.source],
        counts: [wechat.records.length, alipay.records.length],
        total: planned.total,
        items: planned.items.length,
        skipped: planned.skipped,
        newAccounts: planned.newAccounts.map(x => x.name),
        newCategories: planned.newCategories.map(x => x.name + '/' + x.kind),
        acc0001: acc('示例银行信用卡(0001)'),
        accQian: acc('零钱'),
        accQianTong: acc('零钱通'),
        accGuangda: acc('示例银行信用购'),
        alipayRow: (() => { const it = item(250); return it && { date: it.date, time: it.time, type: it.type, cat: it.categoryName, acc: it.accountName, note: it.note }; })(),
        wechatScan: (() => { const it = item(5300); return it && { date: it.date, time: it.time, acc: it.accountName, cat: it.categoryName, note: it.note }; })(),
        wechatSerial: (() => { const it = item(2800); return it && { date: it.date, time: it.time, acc: it.accountName }; })(),
        incomeRow: (() => { const it = planned.items.find(i => i.type === 'income' && i.source === 'alipay'); return it && { amount: it.amount, cat: it.categoryName, acc: it.accountName }; })(),
        wechatIncome: (() => { const it = planned.items.find(i => i.type === 'income' && i.source === 'wechat'); return it && { amount: it.amount, acc: it.accountName }; })(),
        txCount: App.store.getState().transactions.length,
        againItems: again.items.length,
        againSkipped: again.skipped,
        res: res
      };
    }, { w: b64(WECHAT), a: b64(ALIPAY) });

    assert.deepStrictEqual(errors, [], '不应有异常: ' + errors.join(','));

    assert.deepStrictEqual(r.sources, ['wechat', 'alipay'], '两份账单来源应识别正确');
    assert.deepStrictEqual(r.counts, [5, 9], '应解析出微信 5 条、支付宝 9 条');
    assert.strictEqual(r.total, 14, '合计 14 条');
    assert.strictEqual(r.items, 7, '应导入 7 笔');

    assert.strictEqual(r.skipped['不计收支'], 4, '不计收支应跳过 4 笔');
    assert.strictEqual(r.skipped['全额退款'], 1, '全额退款应跳过');
    assert.strictEqual(r.skipped['金额为 0'], 1, '0 元订单应跳过');
    assert.strictEqual(r.skipped['已关闭或已退款'], 1, '交易关闭应跳过');

    assert.deepStrictEqual(r.newAccounts,
      ['零钱', '零钱通', '示例银行信用卡(0001)', '示例银行信用购', '支付宝余额'],
      '账单里没有的账户应自动创建');
    assert.deepStrictEqual(r.newCategories, ['餐饮美食/expense', '转账红包/income', '日用百货/expense'],
      '账单分类应自动创建');

    // 支付宝：2.50 元、日用百货、示例银行信用卡(0001)
    assert.deepStrictEqual(r.alipayRow, {
      date: '2026-11-29', time: '12:13', type: 'expense',
      cat: '日用百货', acc: '示例银行信用卡(0001)', note: '示例超市'
    }, '支付宝样例行应落成 2026-11-29 的 2.50 元支出');

    // 微信：xlsx 里时间可能存成 Excel 序列号，也要还原成正确时刻
    assert.strictEqual(r.wechatScan.date, '2026-12-04', '序列号应还原成 2026-12-04');
    assert.strictEqual(r.wechatScan.time, '18:38', '序列号应还原出时分');
    assert.strictEqual(r.wechatScan.acc, '零钱', '扫二维码付款记到零钱');
    assert.strictEqual(r.wechatScan.cat, '餐饮美食', '按微信分类餐饮美食');
    assert.strictEqual(r.wechatSerial.date, '2026-12-04');
    assert.strictEqual(r.wechatSerial.time, '12:00');
    assert.strictEqual(r.wechatSerial.acc, '零钱通');

    assert.strictEqual(r.incomeRow.amount, 751, '支付宝 7.51 元应为收入');
    assert.strictEqual(r.wechatIncome.amount, 20000, '微信红包 200 元应为收入');
    assert.strictEqual(r.incomeRow.cat, '转账红包');
    assert.strictEqual(r.incomeRow.acc, '支付宝余额', '收入没写付款方式时落到支付宝余额，不是兜底的电子钱包');

    assert.deepStrictEqual(r.acc0001, { balance: -2016, tail: '0001', type: 'liability' },
      '信用卡账户是负债类，带尾号，余额为负');
    assert.strictEqual(r.accQian.balance, 14700, '零钱：支出 53 收入 200');
    assert.strictEqual(r.accQianTong.balance, -2800, '零钱通支出 28');
    assert.strictEqual(r.accGuangda.type, 'liability', '信用购按负债处理');

    assert.strictEqual(r.txCount, 7, '落库 7 笔');
    assert.strictEqual(r.againItems, 0, '重复导入不应产生新流水');
    assert.strictEqual(r.againSkipped['重复'], 7, '重复导入应全部识别为重复');
    assert.strictEqual(r.res.added, 7);

    await ctx.close();
    ctx = null;

    /* ---------- B. 界面：选文件 → 预览 → 导入 ---------- */
    ctx = await launchPersistent(makeProfile('p54-ui'));
    const page2 = await ctx.newPage();
    const errors2 = [];
    page2.on('pageerror', e => errors2.push(e.message));
    await page2.goto(fileUrl('index.html'));
    await page2.waitForFunction(() => window.__APP_READY__ === true);
    await page2.evaluate(async () => {
      await App.db.clearAll();
      App.store.resetForTest();
      await App.store.load();
      App.pages.billimport.openPanel();
    });

    const accept = await page2.getAttribute('#bi-file', 'accept');
    assert.ok(/\.xlsx/.test(accept) && /\.csv/.test(accept), '文件选择应接受 xlsx 与 csv');

    await page2.setInputFiles('#bi-file', [WECHAT, ALIPAY]);
    await page2.waitForSelector('#bi-do', { timeout: 20000 });

    const summary = await page2.evaluate(() => document.querySelector('#bi-result').textContent);
    assert.ok(/7 \/ 14/.test(summary), '预览应显示 7 / 14 笔：' + summary);
    assert.ok(summary.indexOf('已跳过') >= 0, '应显示跳过原因');
    assert.ok(summary.indexOf('示例银行信用卡(0001)') >= 0, '应提示将新建的账户');
    assert.ok(summary.indexOf('日用百货') >= 0, '应提示将新建的分类');

    await page2.click('#bi-do');
    await page2.waitForFunction(() => App.store.getState().transactions.length === 7, { timeout: 20000 });
    await page2.waitForSelector('#bill-imports .bill-file', { timeout: 20000 });
    const imported = await page2.evaluate(() => ({
      count: App.store.getState().billImports.length,
      names: Array.from(document.querySelectorAll('.bill-file-name')).map(e => e.textContent.trim())
    }));
    assert.strictEqual(imported.count, 2, '两个文件应各生成一条导入记录');
    assert.ok(imported.names.includes('wechat-bill.xlsx'), '应列出微信账单文件：' + imported.names.join(','));
    assert.ok(imported.names.includes('alipay-bill.csv'), '应列出支付宝账单文件：' + imported.names.join(','));

    assert.deepStrictEqual(errors2, [], '界面流程不应有异常: ' + errors2.join(','));

    await ctx.close();
    console.log('P54 账单导入（xlsx + csv、账户/分类自动创建、跳过规则）测试通过');
    process.exit(0);
  } catch (e) {
    if (ctx) { try { await ctx.close(); } catch (_) {} }
    console.error('P54 测试失败:', e.stack || e.message);
    process.exit(1);
  }
})();
