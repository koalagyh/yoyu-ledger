(function (App) {
  'use strict';

  // APK 套壳时由原生层注入 window.NativeLedger：
  //   requestNotificationPermission() -> boolean
  //   isNotificationAccessGranted() -> boolean
  //   onPaymentNotification(callback | callbackName) -> 注册支付通知回调
  //   ocrImageAsync(base64, token) -> 异步识别，回填 window.__nativeOcrResult(token, text)
  //   saveFileAsync(name, base64, token) -> 异步保存，回填 window.__nativeSaveResult(token, ok, path)
  // 同时兼容同步版本 ocrImage(base64) / saveFile(name, base64)。
  // 浏览器里这些能力不存在，模块会走降级路径。
  var paymentListeners = [];
  var pendingOcr = {};
  var pendingSave = {};
  var tokenSeq = 0;

  function nativeApi() {
    return window.NativeLedger || null;
  }

  function isNative() {
    return !!nativeApi();
  }

  function nextToken(prefix) {
    tokenSeq += 1;
    return prefix + '-' + Date.now() + '-' + tokenSeq;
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

  // 原生 OCR 结果回填
  window.__nativeOcrResult = function (token, payload) {
    var task = pendingOcr[token];
    if (!task) return;
    delete pendingOcr[token];
    var text = typeof payload === 'string' ? payload : ((payload && payload.text) || '');
    task.resolve({ text: text, engine: 'native' });
  };

  // 原生保存结果回填
  window.__nativeSaveResult = function (token, ok, path) {
    var task = pendingSave[token];
    if (!task) return;
    delete pendingSave[token];
    if (ok) task.resolve({ saved: true, name: task.name, path: path || '' });
    else task.reject(new Error('保存已取消'));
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

  // APK 里退出应用；浏览器里没有原生接口，返回 false 由调用方决定提示
  function exitApp() {
    var api = nativeApi();
    if (!api || typeof api.exitApp !== 'function') return false;
    try { api.exitApp(); return true; } catch (e) { return false; }
  }

  function notificationAccessGranted() {
    var api = nativeApi();
    if (!api || typeof api.isNotificationAccessGranted !== 'function') return null;
    try { return !!api.isNotificationAccessGranted(); } catch (e) { return null; }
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

  // APK 原生保存文件：优先异步「另存为」，失败再退回同步实现
  function saveFile(name, blob) {
    var api = nativeApi();
    if (!api) return Promise.reject(new Error('native-save-unavailable'));
    return blobToBase64(blob).then(function (base64) {
      if (typeof api.saveFileAsync === 'function') {
        return new Promise(function (resolve, reject) {
          var token = nextToken('save');
          var timer = setTimeout(function () {
            delete pendingSave[token];
            reject(new Error('保存超时'));
          }, 180000);
          pendingSave[token] = {
            name: name,
            resolve: function (v) { clearTimeout(timer); resolve(v); },
            reject: function (e) { clearTimeout(timer); reject(e); }
          };
          try {
            api.saveFileAsync(name, base64, token);
          } catch (e) {
            delete pendingSave[token];
            clearTimeout(timer);
            reject(e);
          }
        });
      }
      if (typeof api.saveFile !== 'function') throw new Error('native-save-unavailable');
      return Promise.resolve(api.saveFile(name, base64)).then(function (ok) {
        if (ok === false) throw new Error('保存被取消');
        return { saved: true, name: name, path: '' };
      });
    });
  }

  function ocrImage(blob) {
    var api = nativeApi();
    if (!api) return Promise.reject(new Error('native-ocr-unavailable'));
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () {
        var base64 = String(reader.result || '').split(',')[1] || '';
        if (typeof api.ocrImageAsync === 'function') {
          var token = nextToken('ocr');
          var timer = setTimeout(function () {
            delete pendingOcr[token];
            reject(new Error('识别超时'));
          }, 30000);
          pendingOcr[token] = {
            resolve: function (v) { clearTimeout(timer); resolve(v); },
            reject: function (e) { clearTimeout(timer); reject(e); }
          };
          try {
            api.ocrImageAsync(base64, token);
          } catch (e) {
            delete pendingOcr[token];
            clearTimeout(timer);
            reject(e);
          }
          return;
        }
        if (typeof api.ocrImage !== 'function') {
          reject(new Error('native-ocr-unavailable'));
          return;
        }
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

  App.bridge = { isNative, requestNotificationPermission, notificationAccessGranted, exitApp,
    onPaymentNotification, ocrImage, saveFile, blobToBase64, nativeApi };
})(window.App = window.App || {});
