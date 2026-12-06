(function (App) {
  'use strict';

  function pickPhoto(cb) {
    var input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.setAttribute('capture', 'environment');
    input.onchange = function () {
      var file = input.files && input.files[0];
      if (!file) return;
      compress(file).then(function (blob) { cb(blob); })
        .catch(function (e) { App.ui.toast('图片处理失败：' + e.message, 'error'); });
    };
    input.click();
  }

  function compress(file) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () {
        var img = new Image();
        img.onload = function () {
          var max = 1280;
          var scale = Math.min(1, max / Math.max(img.width, img.height));
          var canvas = document.createElement('canvas');
          canvas.width = Math.round(img.width * scale);
          canvas.height = Math.round(img.height * scale);
          canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
          canvas.toBlob(function (blob) { resolve(blob); }, 'image/jpeg', 0.7);
        };
        img.onerror = function () { reject(new Error('图片解码失败')); };
        img.src = reader.result;
      };
      reader.onerror = function () { reject(new Error('读取文件失败')); };
      reader.readAsDataURL(file);
    });
  }

  // 语音不可用时（沙箱、未授权、浏览器不支持）给一个能用的手动输入入口
  function manualInput(cb, reason) {
    App.ui.sheet('语音不可用，手动输入',
      '<div class="tx-sub">当前环境用不了语音识别（' + App.util.escapeHtml(reason || '未授权') + '），常见于预览面板沙箱或浏览器未允许麦克风。</div>' +
      '<div class="tx-sub" style="margin-top:8px">可以直接输入要记的内容，例如「午餐 38 元」，会填到备注里。</div>' +
      '<label class="field" style="margin-top:10px"><span>输入内容</span>' +
        '<textarea id="voice-manual" rows="3" placeholder="午餐 38 元"></textarea></label>' +
      '<button class="btn-primary" id="voice-ok" style="width:100%">填入备注</button>' +
      '<div class="tx-sub" style="margin-top:8px">想用语音：双击 index.html 用 Chrome / Edge 打开，并在浏览器里允许麦克风权限。</div>',
      function (body, mask) {
        body.querySelector('#voice-ok').onclick = function () {
          var v = body.querySelector('#voice-manual').value.trim();
          if (!v) return App.ui.toast('请输入内容', 'error');
          mask.remove();
          cb(v);
        };
      });
  }

  function voice(cb) {
    var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) return manualInput(cb, '浏览器不支持语音识别');
    var rec = new SR();
    rec.lang = 'zh-CN';
    rec.interimResults = false;
    rec.onresult = function (e) {
      cb(e.results[0][0].transcript);
      App.ui.toast('已识别');
    };
    rec.onerror = function (e) {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed' || e.error === 'audio-capture') {
        return manualInput(cb, e.error);
      }
      App.ui.toast('语音识别失败：' + e.error, 'error');
      manualInput(cb, e.error);
    };
    try {
      rec.start();
      App.ui.toast('请说话…');
    } catch (err) {
      manualInput(cb, err.message || '无法启动语音');
    }
  }

  App.media = { pickPhoto, compress, voice, manualInput };
})(window.App = window.App || {});
