(function (App) {
  'use strict';

  function parseAmount(text) {
    text = String(text || '').replace(/\s+/g, ' ');
    var patterns = [
      /(?:合计|总计|实付|应付|应收|金额|消费|付款)\s*[:：]?\s*(?:¥|￥)?\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/,
      /(?:¥|￥)\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/,
      /([0-9][0-9,]*(?:\.[0-9]{1,2})?)\s*元/
    ];
    for (var i = 0; i < patterns.length; i++) {
      var m = text.match(patterns[i]);
      if (!m) continue;
      var cents = App.util.toCents(String(m[1]).replace(/,/g, ''));
      if (cents > 0) return cents;
    }
    return 0;
  }

  function fromText(text, engine) {
    var amount = parseAmount(text);
    return { text: String(text || ''), amount: amount, engine: engine || 'text', confidence: amount > 0 ? 0.8 : 0 };
  }

  // 浏览器 TextDetector（部分 Chrome / Android WebView 可用）
  function browserDetect(blob) {
    if (!window.TextDetector || !window.createImageBitmap) return Promise.reject(new Error('browser-ocr-unavailable'));
    return window.createImageBitmap(blob).then(function (bitmap) {
      var detector = new window.TextDetector();
      return detector.detect(bitmap).then(function (items) {
        try { if (bitmap.close) bitmap.close(); } catch (e) { }
        var text = (items || []).map(function (i) { return i.rawValue || ''; }).join('\n');
        return fromText(text, 'browser');
      });
    });
  }

  function recognize(blob) {
    if (!blob) return Promise.reject(new Error('没有凭证图片'));
    // APK 套壳优先用原生 ML Kit / OCR，识别率和中文支持更好
    if (App.bridge && App.bridge.isNative && App.bridge.isNative()) {
      return App.bridge.ocrImage(blob).then(function (r) {
        var amount = Number(r.amount || 0) || parseAmount(r.text);
        return { text: r.text || '', amount: amount, engine: r.engine || 'native', confidence: amount > 0 ? 0.9 : 0 };
      }).catch(function () { return browserDetect(blob); });
    }
    return browserDetect(blob).catch(function () {
      var e = new Error('当前环境不支持 OCR，请手动填写金额');
      e.code = 'OCR_UNAVAILABLE';
      throw e;
    });
  }

  App.ocr = { parseAmount, fromText, recognize };
})(window.App = window.App || {});
