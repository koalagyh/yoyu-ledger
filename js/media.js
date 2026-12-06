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

  // 语音输入已下线：浏览器语音识别在网页版和 APK 里都不可靠（沙箱、权限、厂商服务差异），
  // 识别失败率高反而打断记账。这里只保留拍照与压缩。
  App.media = { pickPhoto, compress };
})(window.App = window.App || {});
