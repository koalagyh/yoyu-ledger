(function (App) {
  'use strict';

  // 只读第一个工作表，够用：微信/支付宝导出的账单都只有一个 sheet。
  // 不依赖任何第三方库，解压用 js/vendor/tiny-inflate.js。

  function u16(v, o) { return v[o] | (v[o + 1] << 8); }
  function u32(v, o) {
    return (v[o] | (v[o + 1] << 8) | (v[o + 2] << 16) | (v[o + 3] << 24)) >>> 0;
  }

  function decodeUtf8(bytes) {
    return new TextDecoder('utf-8').decode(bytes);
  }

  // zip 的中央目录在文件末尾，从后往前找 EOCD 签名
  function readEntries(bytes) {
    var min = Math.max(0, bytes.length - 66000);
    var eocd = -1;
    for (var i = bytes.length - 22; i >= min; i--) {
      if (u32(bytes, i) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('不是有效的 xlsx 文件（找不到 zip 目录）');
    var count = u16(bytes, eocd + 10);
    var offset = u32(bytes, eocd + 16);
    var files = {};
    var p = offset;
    for (var k = 0; k < count; k++) {
      if (p + 46 > bytes.length || u32(bytes, p) !== 0x02014b50) break;
      var method = u16(bytes, p + 10);
      var compSize = u32(bytes, p + 20);
      var rawSize = u32(bytes, p + 24);
      var nameLen = u16(bytes, p + 28);
      var extraLen = u16(bytes, p + 30);
      var commentLen = u16(bytes, p + 32);
      var localOff = u32(bytes, p + 42);
      var name = decodeUtf8(bytes.subarray(p + 46, p + 46 + nameLen));
      files[name] = { method: method, compSize: compSize, rawSize: rawSize, localOff: localOff };
      p += 46 + nameLen + extraLen + commentLen;
    }
    return files;
  }

  function entryBytes(bytes, entry) {
    var p = entry.localOff;
    if (u32(bytes, p) !== 0x04034b50) throw new Error('xlsx 内部结构损坏');
    var start = p + 30 + u16(bytes, p + 26) + u16(bytes, p + 28);
    var data = bytes.subarray(start, start + entry.compSize);
    if (entry.method === 0) return data;
    if (entry.method !== 8) throw new Error('xlsx 使用了不支持的压缩方式（' + entry.method + '）');
    if (typeof window.tinyInflate !== 'function') throw new Error('缺少解压组件');
    return window.tinyInflate(data, new Uint8Array(entry.rawSize));
  }

  function parseXml(text) {
    var doc = new DOMParser().parseFromString(text, 'application/xml');
    if (doc.getElementsByTagName('parsererror').length) throw new Error('xlsx 内容解析失败');
    return doc;
  }

  function textOf(el) {
    var ts = el.getElementsByTagName('t');
    if (!ts.length) return el.textContent || '';
    var s = '';
    for (var i = 0; i < ts.length; i++) s += ts[i].textContent || '';
    return s;
  }

  // 共享字符串表：富文本会被拆成多个 <r><t>，需要拼起来
  function sharedStrings(doc) {
    var list = [];
    var sis = doc.getElementsByTagName('si');
    for (var i = 0; i < sis.length; i++) list.push(textOf(sis[i]));
    return list;
  }

  function colIndex(ref) {
    var letters = String(ref || '').match(/^[A-Z]+/);
    if (!letters) return -1;
    var s = letters[0], n = 0;
    for (var i = 0; i < s.length; i++) n = n * 26 + (s.charCodeAt(i) - 64);
    return n - 1;
  }

  function cellText(c, shared) {
    var t = c.getAttribute('t');
    if (t === 'inlineStr') return textOf(c);
    var v = c.getElementsByTagName('v')[0];
    if (!v) return '';
    var raw = v.textContent || '';
    if (t === 's') {
      var idx = Number(raw);
      return shared[idx] == null ? '' : shared[idx];
    }
    return raw;
  }

  function readSheet(doc, shared) {
    var rows = [];
    var rowEls = doc.getElementsByTagName('row');
    for (var i = 0; i < rowEls.length; i++) {
      var rowEl = rowEls[i];
      var cells = [];
      var cs = rowEl.getElementsByTagName('c');
      for (var j = 0; j < cs.length; j++) {
        var c = cs[j];
        var idx = colIndex(c.getAttribute('r'));
        if (idx < 0) idx = cells.length;
        cells[idx] = cellText(c, shared);
      }
      for (var k = 0; k < cells.length; k++) if (cells[k] == null) cells[k] = '';
      rows.push(cells);
    }
    return rows;
  }

  // 返回二维字符串数组；空单元格补 ''，列位置保持与 Excel 一致
  function read(buffer) {
    var bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
    if (!bytes.length) throw new Error('文件是空的');
    if (!(bytes[0] === 0x50 && bytes[1] === 0x4b)) throw new Error('不是 xlsx 文件（文件头不是 zip）');
    var files = readEntries(bytes);
    var sheetName = Object.keys(files).filter(function (n) { return /^xl\/worksheets\/sheet\d+\.xml$/.test(n); })
      .sort()[0];
    if (!sheetName) throw new Error('xlsx 里没有工作表');
    var shared = files['xl/sharedStrings.xml']
      ? sharedStrings(parseXml(decodeUtf8(entryBytes(bytes, files['xl/sharedStrings.xml']))))
      : [];
    var doc = parseXml(decodeUtf8(entryBytes(bytes, files[sheetName])));
    return readSheet(doc, shared);
  }

  App.xlsx = { read: read, _readEntries: readEntries };
})(window.App = window.App || {});
