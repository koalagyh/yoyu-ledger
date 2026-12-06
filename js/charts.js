(function (App) {
  'use strict';

  function resolveSeries(n) {
    var span = document.createElement('span');
    span.style.color = 'var(--viz-series-' + n + ')';
    document.body.appendChild(span);
    var color = getComputedStyle(span).color;
    span.remove();
    return color;
  }
  var COLORS = [];
  for (var ci = 1; ci <= 9; ci++) COLORS.push(resolveSeries(ci));

  function setup(canvas) {
    var dpr = window.devicePixelRatio || 1;
    var w = canvas.clientWidth || 320, h = canvas.clientHeight || 200;
    canvas.width = w * dpr; canvas.height = h * dpr;
    var ctx = canvas.getContext('2d');
    ctx.scale(dpr, dpr);
    return { ctx: ctx, w: w, h: h };
  }

  function drawPie(canvas, data) {
    var s = setup(canvas), ctx = s.ctx;
    ctx.clearRect(0, 0, s.w, s.h);
    var total = data.reduce(function (t, d) { return t + d.value; }, 0);
    if (!total) return;
    var cx = s.w / 2, cy = s.h / 2, r = Math.min(cx, cy) - 8;
    var start = -Math.PI / 2;
    data.forEach(function (d, i) {
      var angle = d.value / total * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, r, start, start + angle);
      ctx.closePath();
      ctx.fillStyle = COLORS[i % COLORS.length];
      ctx.fill();
      start += angle;
    });
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.55, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
  }

  function drawBars(canvas, data) {
    var s = setup(canvas), ctx = s.ctx;
    ctx.clearRect(0, 0, s.w, s.h);
    if (!data.length) return;
    var pad = 24, cw = s.w - pad * 2, ch = s.h - 34;
    var max = Math.max.apply(null, data.map(function (d) { return Math.max(d.income || 0, d.expense || 0); })) || 1;
    var groupW = cw / data.length;
    var barW = Math.max(1, groupW / 3);
    ctx.strokeStyle = '#e5e7eb';
    ctx.beginPath(); ctx.moveTo(pad, ch + 1); ctx.lineTo(s.w - pad, ch + 1); ctx.stroke();
    data.forEach(function (d, i) {
      var x = pad + i * groupW + groupW / 2;
      var ih = (d.income || 0) / max * ch;
      var eh = (d.expense || 0) / max * ch;
      ctx.fillStyle = '#16a34a';
      ctx.fillRect(x - barW, ch - ih, barW, ih);
      ctx.fillStyle = '#dc2626';
      ctx.fillRect(x, ch - eh, barW, eh);
    });
  }

  App.charts = { drawPie, drawBars, COLORS };
})(window.App = window.App || {});
