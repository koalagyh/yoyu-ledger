/**
 * APK 套壳工程检查：原生桥契约、通知服务、资源同步、异步回调协议。
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { launchPersistent, makeProfile, fileUrl } = require('./helpers/browser');

const ROOT = path.resolve(__dirname, '..');
const ANDROID = path.join(ROOT, 'android');

function read(p) {
  return fs.readFileSync(path.join(ANDROID, p), 'utf8');
}

(async () => {
  // 1) 工程骨架
  ['settings.gradle', 'build.gradle', 'gradle.properties', 'app/build.gradle',
    'app/src/main/AndroidManifest.xml',
    'app/src/main/java/cn/yoyu/ledger/MainActivity.java',
    'app/src/main/java/cn/yoyu/ledger/LedgerBridge.java',
    'app/src/main/java/cn/yoyu/ledger/PayNotificationService.java',
    'app/src/main/java/cn/yoyu/ledger/PendingStore.java',
    'app/src/main/res/values/strings.xml',
    'app/src/main/res/mipmap-xxxhdpi/ic_launcher.png',
    'app/src/main/res/mipmap-xxhdpi/ic_launcher.png',
    'app/src/main/res/mipmap-xhdpi/ic_launcher.png'
  ].forEach(function (f) {
    assert.ok(fs.existsSync(path.join(ANDROID, f)), '缺少 APK 工程文件：' + f);
  });
  assert.ok(!fs.existsSync(path.join(ANDROID, 'app/src/main/res/mipmap-anydpi-v26/ic_launcher.xml')),
    '上架包用普通 PNG 图标，避免自适应图标被裁成圆角后与商店提交图不一致');

  const manifest = read('app/src/main/AndroidManifest.xml');
  assert.ok(/android.service.notification.NotificationListenerService/.test(manifest),
    '清单应注册通知监听服务');
  assert.ok(/BIND_NOTIFICATION_LISTENER_SERVICE/.test(manifest), '通知服务需要绑定权限');
  assert.ok(!/android.permission.RECORD_AUDIO/.test(manifest), '语音已下线，不应再申请录音权限');
  assert.ok(!/android.permission.POST_NOTIFICATIONS/.test(manifest), 'App 不推送通知，不应申请通知发送权限');
  assert.ok(/android.permission.CAMERA/.test(manifest), '拍照凭证需要相机权限');
  const mainJava = read('app/src/main/java/cn/yoyu/ledger/MainActivity.java');
  assert.ok(!/RECORD_AUDIO/.test(mainJava), 'MainActivity 不应再请求录音权限');
  assert.ok(!/POST_NOTIFICATIONS/.test(mainJava), 'MainActivity 不应再请求通知发送权限');

  // 2) 原生桥方法必须覆盖 js/bridge.js 用到的能力
  const bridgeJava = read('app/src/main/java/cn/yoyu/ledger/LedgerBridge.java');
  const jsBridge = fs.readFileSync(path.join(ROOT, 'js/bridge.js'), 'utf8');
  ['requestNotificationPermission', 'onPaymentNotification', 'ocrImageAsync', 'saveFileAsync']
    .forEach(function (m) {
      assert.ok(bridgeJava.includes(m), 'LedgerBridge 缺少方法 ' + m);
      assert.ok(jsBridge.includes(m), 'js/bridge.js 应使用 ' + m);
    });
  assert.ok(/addJavascriptInterface\(new LedgerBridge\(this\), "NativeLedger"\)/.test(
    read('app/src/main/java/cn/yoyu/ledger/MainActivity.java')),
    '应注入名为 NativeLedger 的 JS 接口');

  // 3) 支付通知只监听微信、支付宝
  const svc = read('app/src/main/java/cn/yoyu/ledger/PayNotificationService.java');
  assert.ok(svc.includes('com.tencent.mm'), '应监听微信包名');
  assert.ok(svc.includes('com.eg.android.AlipayGphone'), '应监听支付宝包名');

  // 4) APK 里的前端资源必须与网页版一致
  execFileSync(process.execPath, [path.join(ROOT, 'scripts/sync-web.js'), '--check'], { stdio: 'pipe' });

  // 5) 异步回调协议：ocrImageAsync / saveFileAsync 通过 token 回填
  const ctx = await launchPersistent(makeProfile('p39-android'));
  try {
    const page = await ctx.newPage({ viewport: { width: 480, height: 860 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(fileUrl('index.html'));
    await page.waitForFunction(() => window.__APP_READY__ === true);

    const r = await page.evaluate(async () => {
      window.__ocrToken = '';
      window.__saveToken = '';
      window.NativeLedger = {
        isNotificationAccessGranted: function () { return true; },
        ocrImageAsync: function (base64, token) {
          window.__ocrToken = token;
          // 模拟原生线程稍后回调
          setTimeout(function () { window.__nativeOcrResult(token, '合计 ￥23.50\n商户：便利店'); }, 20);
        },
        saveFileAsync: function (name, base64, token) {
          window.__saveToken = token;
          window.__saveName = name;
          setTimeout(function () { window.__nativeSaveResult(token, true, 'content://downloads/1'); }, 20);
        }
      };
      const ocr = await App.ocr.recognize(new Blob(['fake-image'], { type: 'image/png' }));
      const saved = await App.bridge.saveFile('账本备份.json', new Blob(['{"v":2}']));
      return {
        ocrAmount: ocr.amount, ocrEngine: ocr.engine,
        saved: saved.saved, savedPath: saved.path, savedName: saved.name,
        ocrToken: window.__ocrToken, saveToken: window.__saveToken,
        access: App.bridge.notificationAccessGranted()
      };
    });

    assert.strictEqual(r.ocrEngine, 'native', 'APK 内应走原生 OCR');
    assert.strictEqual(r.ocrAmount, 2350, '原生识别文本应解析出 23.50 元');
    assert.ok(r.ocrToken.startsWith('ocr-'), 'OCR 应带 token 回调');
    assert.strictEqual(r.saved, true, '原生另存为应成功');
    assert.strictEqual(r.savedPath, 'content://downloads/1', '应带回保存位置');
    assert.ok(r.saveToken.startsWith('save-'), '保存应带 token 回调');
    assert.strictEqual(r.access, true, '应能读到通知使用权状态');
    assert.deepStrictEqual(errors, [], '不应有异常: ' + errors.join(','));

    await ctx.close();
  } catch (e) {
    try { await ctx.close(); } catch (_) { }
    throw e;
  }

  console.log('P39 APK 套壳工程测试通过');
  process.exit(0);
})().catch(function (e) {
  console.error('P39 失败:', e.stack || e.message);
  process.exit(1);
});
