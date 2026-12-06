/**
 * APK 套壳桥接：通知回调、通知权限、原生 OCR、原生保存 .json 文件。
 */
const assert = require('assert');
const { launchPersistent, makeProfile, fileUrl } = require('./helpers/browser');

(async () => {
  const ctx = await launchPersistent(makeProfile('p38-native'));
  try {
    const page = await ctx.newPage({ viewport: { width: 480, height: 860 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(fileUrl('index.html'));
    await page.waitForFunction(() => window.__APP_READY__ === true);

    const bridge = await page.evaluate(async () => {
      window.__saved = null;
      window.__got = '';
      window.__cbName = '';
      window.NativeLedger = {
        requestNotificationPermission: function () { return true; },
        // 模拟 Android JavascriptInterface：只接受回调名，不接受 JS 函数
        onPaymentNotification: function (cb) {
          if (typeof cb !== 'string') throw new Error('expect callback name');
          window.__cbName = cb;
        },
        saveFile: function (name, base64) { window.__saved = { name: name, base64: base64 }; return true; },
        ocrImage: function () { return '合计 ￥88.00'; }
      };
      const perm = await App.bridge.requestNotificationPermission();
      const bound = App.bridge.onPaymentNotification(function (raw) { window.__got = raw; });
      window.__nativePayment('微信支付 ￥6.60 收款方：地铁');
      const saved = await App.bridge.saveFile('测试备份.json', new Blob(['{"app":"personal-ledger"}'], { type: 'application/json' }));
      return {
        isNative: App.bridge.isNative(), granted: perm.granted, bound: bound,
        cbName: window.__cbName, got: window.__got,
        saved: saved, nativeName: window.__saved && window.__saved.name,
        json: window.__saved ? atob(window.__saved.base64) : ''
      };
    });
    assert.strictEqual(bridge.isNative, true, '注入 NativeLedger 后应识别为 APK');
    assert.strictEqual(bridge.granted, true, '应能申请通知权限');
    assert.strictEqual(bridge.bound, true, '应能注册通知回调');
    assert.strictEqual(bridge.cbName, '__nativePayment', 'Android 接口应收到回调名');
    assert.ok(bridge.got.includes('6.60'), '原生通知应回到 JS 监听器');
    assert.strictEqual(bridge.saved.saved, true, '原生保存应成功');
    assert.strictEqual(bridge.nativeName, '测试备份.json', '原生保存应带文件名');
    assert.ok(bridge.json.includes('personal-ledger'), '原生保存的 base64 应是文件内容');

    // 备份页在 APK 内直接走原生保存，不再弹浏览器下载
    const backup = await page.evaluate(async () => {
      Array.prototype.slice.call(document.querySelectorAll('.sheet-mask')).forEach(m => m.remove());
      App.backup._setPicker(false);
      App.pages.backup.openPanel();
      await new Promise(r => setTimeout(r, 80));
      document.querySelector('#bk-export').click();
      await new Promise(r => setTimeout(r, 400));
      return {
        title: (document.querySelector('.sheet-head span') || {}).textContent || '',
        name: (document.querySelector('#exp-name') || {}).textContent || '',
        saved: window.__saved
      };
    });
    assert.strictEqual(backup.title, '导出完成', 'APK 内保存后应显示完成回执');
    assert.ok(backup.name.endsWith('.json'), '应显示 .json 文件名');
    assert.ok(backup.saved && backup.saved.base64.length > 20, '应调用原生保存文件');

    assert.deepStrictEqual(errors, [], '不应有异常: ' + errors.join(','));
    await ctx.close();
    console.log('P38 APK 桥接测试通过');
    process.exit(0);
  } catch (e) {
    try { await ctx.close(); } catch (_) { }
    console.error('P38 失败:', e.stack || e.message);
    process.exit(1);
  }
})();
