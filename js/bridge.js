(function (App) {
  'use strict';

  // APK 套壳时由原生层注入 window.NativeLedger：
  //   requestNotificationPermission() -> boolean
  //   onPaymentNotification(callback) -> 注册支付通知回调
  //   ocrImage(base64) -> string | { text }
  //   saveFile(name, base64) -> boolean（可选，备份可直接写文件）
  // 浏览器里这些能力不存在，模块会走降级路径。
  var paymentListeners = [];

  function nativeApi() {
    return window.NativeLedger || null;
  }

  function isNative() {
    return !!nativeApi();
  }

  // 原生层收到通知后调用 window.__nativePayment('通知原文')；
  // 这样 Java/Kotlin 的 JavascriptInterface 不需要理解 JS 函数。
  window.__nativePayment = function (raw) {
    var text = typeof raw === 'string' ? raw : (raw && (raw.text || raw.raw)) || '';
    if (!text) return;
    paymentListeners.forEach(function (cb) {
      try { cb(text); } catch (e) { }
    });
  };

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
    if (typeof cb !== 'function') return false;
    paymentListeners.push(cb);
    var api = nativeApi();
    if (!api || typeof api.onPaymentNotification !== 'function') return false;
    // 兼容两种原生实现：直接接收函数（测试/JS 桥）或接收回调名（Android JavascriptInterface）
    try { api.onPaymentNotification(cb); return true; } catch (e) {
      try { api.onPaymentNotification('__nativePayment'); return true; } catch (e2) { return false; }
    }
  }

  function blobToBase64(blob) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () { resolve(String(reader.result || '').split(',')[1] || ''); };
      reader.onerror = function () { reject(new Error('读取文件失败')); };
      reader.readAsDataURL(blob);
    });
  }

  // APK 原生保存文件：name + base64，由原生层弹系统文件选择器/写入下载目录
  function saveFile(name, blob) {
    var api = nativeApi();
    if (!api || typeof api.saveFile !== 'function') return Promise.reject(new Error('native-save-unavailable'));
    return blobToBase64(blob).then(function (base64) {
      return Promise.resolve(api.saveFile(name, base64)).then(function (ok) {
        if (ok === false) throw new Error('保存被取消');
        return { saved: true, name: name };
      });
    });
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

  App.bridge = { isNative, requestNotificationPermission, onPaymentNotification, ocrImage, saveFile, blobToBase64, nativeApi };
})(window.App = window.App || {});
