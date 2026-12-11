/**
 * 拍照凭证 OCR：识别金额并填进可修改的记账金额；APK 原生 OCR 优先。
 */
const assert = require('assert');
const { launchPersistent, makeProfile, fileUrl } = require('./helpers/browser');

(async () => {
  const ctx = await launchPersistent(makeProfile('p37-ocr'));
  try {
    const page = await ctx.newPage({ viewport: { width: 480, height: 860 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(fileUrl('index.html'));
    await page.waitForFunction(() => window.__APP_READY__ === true);

    const parse = await page.evaluate(() => ({
      a: App.ocr.parseAmount('合计 ￥38.00'),
      b: App.ocr.parseAmount('实付 25.50 元'),
      c: App.ocr.parseAmount('商品 10.00\n合计 38.00'),
      d: App.ocr.parseAmount('没有金额')
    }));
    assert.strictEqual(parse.a, 3800, '应识别 ￥38.00');
    assert.strictEqual(parse.b, 2550, '应识别 25.50 元');
    assert.strictEqual(parse.c, 3800, '应优先取「合计」金额，而不是商品单价');
    assert.strictEqual(parse.d, 0, '没有金额应返回 0');

    // 浏览器 TextDetector 可用时：拍照后自动填金额
    const ui = await page.evaluate(async () => {
      window.TextDetector = function () {
        this.detect = function () {
          return Promise.resolve([{ rawValue: '瑞幸咖啡' }, { rawValue: '合计 ￥38.00' }]);
        };
      };
      window.createImageBitmap = function () { return Promise.resolve({ close: function () { } }); };
      App.media.pickPhoto = function (cb) { cb(new Blob(['fake-image'], { type: 'image/png' })); };
      App.pages.add();
      document.querySelector('#f-photo').click();
      await new Promise(r => setTimeout(r, 350));
      const d = App.pages.record.getDraft();
      return {
        amountInput: document.querySelector('#f-amount').value,
        amount: d.amount,
        photo: !!d.photo,
        toasts: Array.prototype.map.call(document.querySelectorAll('.toast'), t => t.textContent)
      };
    });
    assert.strictEqual(ui.amountInput, '38.00', 'OCR 金额应填进输入框');
    assert.strictEqual(ui.amount, 3800, '草稿金额应为 38 元');
    assert.strictEqual(ui.photo, true, '凭证图片仍应保留');
    assert.ok(ui.toasts.some(t => t.includes('OCR') && t.includes('38.00')), '应提示识别结果');

    // APK 原生 OCR 优先：bridge 返回文字也能解析
    const native = await page.evaluate(async () => {
      window.NativeLedger = {
        ocrImage: function () { return '合计 ￥66.00'; }
      };
      const r = await App.ocr.recognize(new Blob(['fake'], { type: 'image/png' }));
      return { engine: r.engine, amount: r.amount, text: r.text };
    });
    assert.strictEqual(native.engine, 'native', 'APK 内应优先用原生 OCR');
    assert.strictEqual(native.amount, 6600, '原生 OCR 金额应正确');

    // 没有 OCR 能力时给出明确错误，不崩溃
    const unavailable = await page.evaluate(async () => {
      window.NativeLedger = null;
      window.TextDetector = undefined;
      window.createImageBitmap = undefined;
      try {
        await App.ocr.recognize(new Blob(['x'], { type: 'image/png' }));
        return { ok: false };
      } catch (e) {
        return { ok: true, code: e.code, message: e.message };
      }
    });
    assert.strictEqual(unavailable.ok, true, '没有 OCR 能力应 reject');
    assert.strictEqual(unavailable.code, 'OCR_UNAVAILABLE', '应给出可识别的错误码');
    assert.ok(unavailable.message.includes('手动'), '应提示手动填写金额');

    assert.deepStrictEqual(errors, [], '不应有异常: ' + errors.join(','));
    await ctx.close();
    console.log('P37 拍照 OCR 测试通过');
    process.exit(0);
  } catch (e) {
    try { await ctx.close(); } catch (_) { }
    console.error('P37 失败:', e.stack || e.message);
    process.exit(1);
  }
})();
