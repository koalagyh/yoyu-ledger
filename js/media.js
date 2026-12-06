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

  function voice(cb) {
    var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) return App.ui.toast('当前浏览器不支持语音识别', 'error');
    var rec = new SR();
    rec.lang = 'zh-CN';
    rec.interimResults = false;
    rec.onresult = function (e) { cb(e.results[0][0].transcript); };
    rec.onerror = function (e) { App.ui.toast('语音识别失败：' + e.error, 'error'); };
    rec.start();
    App.ui.toast('请说话…');
  }

  App.media = { pickPhoto, compress, voice };
})(window.App = window.App || {});
