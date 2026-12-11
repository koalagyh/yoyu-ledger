(function (App) {
  'use strict';

  // 颜色从 CSS 变量读，深浅色主题切换时图表跟着变
  function readVar(name, fallback) {
    var span = document.createElement('span');
    span.style.color = 'var(' + name + ')';
    document.body.appendChild(span);
    var color = getComputedStyle(span).color;
    span.remove();
    return color && color !== 'rgba(0, 0, 0, 0)' ? color : fallback;
  }

  var COLORS = [];
  for (var ci = 1; ci <= 9; ci++) COLORS.push(readVar('--viz-series-' + ci, '#3b82f6'));

  var THEME = {
    income: readVar('--income', '#16a34a'),
    expense: readVar('--expense', '#dc2626'),
    accent: readVar('--accent', '#2563eb'),
    text: readVar('--text', '#1f2937'),
    muted: readVar('--muted-text', '#6b7280'),
    border: readVar('--border', '#e5e7eb'),
    card: readVar('--card', '#ffffff')
  };

  var FONT = '10px -apple-system, BlinkMacSystemFont, "Microsoft YaHei", sans-serif';

  function setup(canvas) {
    var dpr = window.devicePixelRatio || 1;
    var w = canvas.clientWidth || 320, h = canvas.clientHeight || 200;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    var ctx = canvas.getContext('2d');
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.scale(dpr, dpr);
    return { ctx: ctx, w: w, h: h };
  }

  function alpha(color, a) {
    var m = String(color).match(/\d+(\.\d+)?/g);
    if (!m || m.length < 3) return color;
    return 'rgba(' + m[0] + ',' + m[1] + ',' + m[2] + ',' + a + ')';
  }

  // 金额都是「分」，坐标轴用紧凑写法：1.2万 / 4.0k / 35
  function short(cents) {
    var v = Number(cents || 0) / 100;
    var abs = Math.abs(v);
    if (abs >= 10000) return (v / 10000).toFixed(abs >= 100000 ? 0 : 1) + '万';
    if (abs >= 1000) return (v / 1000).toFixed(1) + 'k';
    if (abs >= 1) return String(Math.round(v));
    return v ? v.toFixed(2) : '0';
  }

  function niceTicks(min, max, count) {
    if (max <= min) max = min + 1;
    var span = max - min;
    var step = Math.pow(10, Math.floor(Math.log(span / count) / Math.LN10));
    var err = span / count / step;
    if (err >= 7.5) step *= 10;
    else if (err >= 3.5) step *= 5;
    else if (err >= 1.5) step *= 2;
    var lo = Math.floor(min / step) * step;
    var hi = Math.ceil(max / step) * step;
    var out = [];
    for (var v = lo; v <= hi + step * 0.001; v += step) {
      out.push(Math.round(v * 1000) / 1000);
      if (out.length > 12) break;
    }
    return out;
  }

  function roundRect(ctx, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }

  function emptyText(ctx, s, text) {
    ctx.fillStyle = THEME.muted;
    ctx.font = '12px -apple-system, "Microsoft YaHei", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text || '暂无数据', s.w / 2, s.h / 2);
  }

  /* 趋势图：柱状 / 折线，支持负值（结余会掉到 0 以下）
   * opts = { labels, series: [{ values, color, area }], type: 'bar'|'line' } */
  function drawTrend(canvas, opts) {
    opts = opts || {};
    var s = setup(canvas), ctx = s.ctx;
    ctx.clearRect(0, 0, s.w, s.h);
    var labels = opts.labels || [];
    var series = (opts.series || []).filter(function (x) { return x && x.values && x.values.length; });
    if (!labels.length || !series.length) return emptyText(ctx, s);

    var padL = 34, padR = 10, padT = 12, padB = 20;
    var cw = Math.max(10, s.w - padL - padR);
    var ch = Math.max(10, s.h - padT - padB);

    var min = 0, max = 0;
    series.forEach(function (se) {
      se.values.forEach(function (v) {
        v = Number(v) || 0;
        if (v > max) max = v;
        if (v < min) min = v;
      });
    });
    var ticks = niceTicks(min, max, 4);
    min = ticks[0]; max = ticks[ticks.length - 1];
    function y(v) { return padT + ch - (v - min) / (max - min) * ch; }

    ctx.font = FONT;
    ctx.textBaseline = 'middle';
    ticks.forEach(function (t) {
      var yy = Math.round(y(t)) + 0.5;
      ctx.strokeStyle = t === 0 ? THEME.border : alpha(THEME.border, 0.75);
      ctx.beginPath();
      ctx.moveTo(padL, yy);
      ctx.lineTo(padL + cw, yy);
      ctx.stroke();
      ctx.fillStyle = THEME.muted;
      ctx.textAlign = 'right';
      ctx.fillText(short(t), padL - 6, yy);
    });

    var step = cw / labels.length;
    var zero = y(0);

    if ((opts.type || 'bar') === 'bar') {
      var groupW = step * 0.66;
      var barW = Math.max(2, groupW / series.length);
      series.forEach(function (se, si) {
        ctx.fillStyle = se.color || COLORS[si % COLORS.length];
        se.values.forEach(function (v, i) {
          var top = y(Number(v) || 0);
          var h = Math.abs(zero - top);
          if (h < 0.6) return;
          var x = padL + step * i + (step - groupW) / 2 + si * barW;
          roundRect(ctx, x, Math.min(zero, top), Math.max(1, barW - 1.2), h, Math.min(3, barW / 2));
          ctx.fill();
        });
      });
    } else {
      series.forEach(function (se, si) {
        var color = se.color || COLORS[si % COLORS.length];
        var pts = se.values.map(function (v, i) {
          return { x: padL + step * (i + 0.5), y: y(Number(v) || 0) };
        });
        if (se.area !== false) {
          var grad = ctx.createLinearGradient(0, padT, 0, padT + ch);
          grad.addColorStop(0, alpha(color, 0.24));
          grad.addColorStop(1, alpha(color, 0.01));
          ctx.beginPath();
          ctx.moveTo(pts[0].x, zero);
          pts.forEach(function (p) { ctx.lineTo(p.x, p.y); });
          ctx.lineTo(pts[pts.length - 1].x, zero);
          ctx.closePath();
          ctx.fillStyle = grad;
          ctx.fill();
        }
        ctx.beginPath();
        pts.forEach(function (p, i) { if (i) ctx.lineTo(p.x, p.y); else ctx.moveTo(p.x, p.y); });
        ctx.strokeStyle = color;
        ctx.lineWidth = 2;
        ctx.lineJoin = 'round';
        ctx.stroke();
        ctx.lineWidth = 1;
        if (pts.length <= 40) {
          ctx.fillStyle = color;
          pts.forEach(function (p) {
            ctx.beginPath();
            ctx.arc(p.x, p.y, 2, 0, Math.PI * 2);
            ctx.fill();
          });
        }
      });
    }

    // x 轴标签最多 6 个，避免挤成一团
    var stride = Math.max(1, Math.ceil(labels.length / 6));
    ctx.fillStyle = THEME.muted;
    ctx.textAlign = 'center';
    labels.forEach(function (l, i) {
      if (i % stride) return;
      ctx.fillText(String(l), padL + step * (i + 0.5), padT + ch + 12);
    });
  }

  /* 环形图。opts = { inner, center: { label, value } } */
  function drawDonut(canvas, data, opts) {
    opts = opts || {};
    var s = setup(canvas), ctx = s.ctx;
    ctx.clearRect(0, 0, s.w, s.h);
    data = data || [];
    var total = data.reduce(function (t, d) { return t + Number(d.value || 0); }, 0);
    var cx = s.w / 2, cy = s.h / 2;
    var outer = Math.min(cx, cy) - 8;
    var inner = outer * (opts.inner || 0.64);

    if (!total) {
      ctx.beginPath();
      ctx.arc(cx, cy, (outer + inner) / 2, 0, Math.PI * 2);
      ctx.strokeStyle = THEME.border;
      ctx.lineWidth = Math.max(1, outer - inner);
      ctx.stroke();
      ctx.lineWidth = 1;
      ctx.fillStyle = THEME.muted;
      ctx.font = '12px -apple-system, "Microsoft YaHei", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('暂无数据', cx, cy);
      return;
    }

    var start = -Math.PI / 2;
    var gap = data.length > 1 ? 0.014 : 0;
    data.forEach(function (d, i) {
      var angle = Number(d.value || 0) / total * Math.PI * 2;
      if (angle <= 0) { start += angle; return; }
      var from = start + gap / 2, to = start + angle - gap / 2;
      ctx.beginPath();
      ctx.arc(cx, cy, outer, from, to);
      ctx.arc(cx, cy, inner, to, from, true);
      ctx.closePath();
      ctx.fillStyle = d.color || COLORS[i % COLORS.length];
      ctx.fill();
      start += angle;
    });

    if (opts.center) {
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = THEME.muted;
      ctx.font = '11px -apple-system, "Microsoft YaHei", sans-serif';
      ctx.fillText(opts.center.label || '', cx, cy - 10);
      ctx.fillStyle = THEME.text;
      ctx.font = '600 15px -apple-system, "Microsoft YaHei", sans-serif';
      ctx.fillText(opts.center.value || '', cx, cy + 8);
    }
  }

  function drawPie(canvas, data) { drawDonut(canvas, data, {}); }

  // 兼容旧调用：每日收支双柱
  function drawBars(canvas, data) {
    drawTrend(canvas, {
      labels: data.map(function (d) { return Number(String(d.date).slice(8, 10)); }),
      series: [
        { values: data.map(function (d) { return d.income || 0; }), color: THEME.income },
        { values: data.map(function (d) { return d.expense || 0; }), color: THEME.expense }
      ],
      type: 'bar'
    });
  }

  App.charts = { drawPie, drawDonut, drawBars, drawTrend, COLORS, THEME, alpha, short };
})(window.App = window.App || {});
