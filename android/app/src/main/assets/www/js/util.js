(function (App) {
  'use strict';

  function uid() {
    if (window.crypto && window.crypto.randomUUID) return window.crypto.randomUUID();
    return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
  }

  function toCents(yuan) {
    var n = Number(yuan);
    if (!isFinite(n)) return 0;
    return Math.round(n * 100);
  }

  function toYuan(cents) {
    return (Number(cents || 0) / 100);
  }

  function fmtMoney(cents, opts) {
    opts = opts || {};
    var neg = Number(cents) < 0;
    var s = Math.abs(toYuan(cents)).toFixed(2);
    var parts = s.split('.');
    parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    var out = (opts.sign && !neg ? '+' : '') + (neg ? '-' : '') + parts.join('.');
    if (opts.currency) out = opts.currency + ' ' + out;
    return out;
  }

  function pad(n) { return n < 10 ? '0' + n : String(n); }

  function dateStr(d) {
    d = d || new Date();
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }

  function timeStr(d) {
    d = d || new Date();
    return pad(d.getHours()) + ':' + pad(d.getMinutes());
  }

  function parseDate(s) {
    var p = String(s || '').split('-');
    return new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
  }

  function addDays(s, n) {
    var d = parseDate(s);
    d.setDate(d.getDate() + n);
    return dateStr(d);
  }

  function daysInMonth(year, month) {
    return new Date(year, month, 0).getDate();
  }

  function monthKey(date) { return String(date).slice(0, 7); }
  function yearKey(date) { return String(date).slice(0, 4); }

  function escapeHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function el(tag, cls, html) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html != null) e.innerHTML = html;
    return e;
  }

  function clamp(n, min, max) { return Math.min(max, Math.max(min, n)); }

  function sum(arr, fn) {
    var t = 0;
    for (var i = 0; i < arr.length; i++) t += fn ? fn(arr[i], i) : arr[i];
    return t;
  }

  App.util = { uid, toCents, toYuan, fmtMoney, pad, dateStr, timeStr, parseDate, addDays,
    daysInMonth, monthKey, yearKey, escapeHtml, el, clamp, sum };
})(window.App = window.App || {});
