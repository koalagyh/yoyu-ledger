(function (App) {
  'use strict';

  // APK 套壳时由原生层注入 window.NativeLedger：
  //   requestNotificationPermission() -> boolean
  //   onPaymentNotification(callback) -> 注册支付通知回调
  //   ocrImage(base64) -> string | { text }
  //   saveFile(name, base64) -> boolean（可选，备份可直接写文件）
  // 浏览器里这些能力不存在，模块会走降级路径。
  function nativeApi() {
    return window.NativeLedger || null;
  }

  function isNative() {
    return !!nativeApi();
  }

  function requestNotificationPermission() {
    var api = nativeApi();
    if (!api || typeof api.requestNotificationPermission !== 'function') {
      return Promise.resolve({ granted: false, reason: 'not-native' });
    }
    try {
      return Promise.resolve(api.requestNotificationPermission()).then(function (v) {
        if (typeof v === 'boolean') return { granted: v, reason: v ? '' : 'denied' };
        return v || { granted: false, reason: 'unknown' };
      }, function (e) {
        return { granted: false, reason: (e && e.message) || 'denied' };
      });
    } catch (e) {
      return Promise.resolve({ granted: false, reason: e.message || 'denied' });
    }
  }

  function onPaymentNotification(cb) {
    var api = nativeApi();
    if (!api || typeof api.onPaymentNotification !== 'function') return false;
    try { api.onPaymentNotification(cb); return true; } catch (e) { return false; }
  }

  function ocrImage(blob) {
    var api = nativeApi();
    if (!api || typeof api.ocrImage !== 'function') return Promise.reject(new Error('native-ocr-unavailable'));
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () {
        var base64 = String(reader.result || '').split(',')[1] || '';
        try {
          Promise.resolve(api.ocrImage(base64)).then(function (v) {
            if (typeof v === 'string') resolve({ text: v, engine: 'native' });
            else resolve({ text: (v && v.text) || '', engine: 'native', amount: v && v.amount });
          }, reject);
        } catch (e) { reject(e); }
      };
      reader.onerror = function () { reject(new Error('读取图片失败')); };
      reader.readAsDataURL(blob);
    });
  }

  App.bridge = { isNative, requestNotificationPermission, onPaymentNotification, ocrImage, nativeApi };
})(window.App = window.App || {});
