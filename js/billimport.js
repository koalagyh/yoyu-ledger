(function (App) {
  'use strict';

  function decode(buffer) {
    var bytes = new Uint8Array(buffer);
    try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
    catch (e) { return new TextDecoder('gbk').decode(bytes); }
  }

  function parseCSV(text) {
    var lines = text.split(/\r?\n/).filter(function (l) { return l.trim(); });
    return lines.map(function (line) {
      var cells = [], cur = '', quoted = false;
      for (var i = 0; i < line.length; i++) {
        var c = line[i];
        if (c === '"') { if (quoted && line[i + 1] === '"') { cur += '"'; i++; } else quoted = !quoted; }
        else if (c === ',' && !quoted) { cells.push(cur); cur = ''; }
        else cur += c;
      }
      cells.push(cur);
      return cells.map(function (s) { return s.trim(); });
    });
  }

  function detectSource(rows) {
    var head = rows.slice(0, 8).map(function (r) { return r.join(' '); }).join(' ');
    if (/支付宝|alipay|交易号/.test(head)) return 'alipay';
    if (/微信|wechat|交易单号/.test(head)) return 'wechat';
    return 'unknown';
  }

  function findHeader(rows, keywords) {
    for (var i = 0; i < Math.min(rows.length, 15); i++) {
      var row = rows[i];
      if (keywords.every(function (k) { return row.some(function (c) { return c.indexOf(k) >= 0; }); })) return i;
    }
    return -1;
  }

  function parse(file) {
    return file.arrayBuffer().then(function (buf) {
      var text = decode(buf);
      var rows = parseCSV(text);
      var source = detectSource(rows);
      var headerIdx = findHeader(rows, ['时间', '金额']);
      if (headerIdx < 0) throw new Error('无法识别账单表头，请确认是微信/支付宝导出的 CSV');
      var header = rows[headerIdx];
      function col(keys) {
        for (var i = 0; i < header.length; i++) {
          for (var j = 0; j < keys.length; j++) if (header[i].indexOf(keys[j]) >= 0) return i;
        }
        return -1;
      }
      var iTime = col(['时间', '日期']);
      var iAmount = col(['金额']);
      var iType = col(['收/支', '收支']);
      var iParty = col(['对方', '交易对方']);
      var iNote = col(['商品', '说明', '备注']);
      var iPay = col(['支付方式', '付款方式']);

      var out = [];
      for (var r = headerIdx + 1; r < rows.length; r++) {
        var row = rows[r];
        if (row.length < 2) continue;
        var amountRaw = row[iAmount] || '';
        var amount = App.util.toCents(String(amountRaw).replace(/[¥￥,]/g, ''));
        if (!amount || amount <= 0) continue;
        var typeRaw = iType >= 0 ? row[iType] : '';
        var type = /收入/.test(typeRaw) ? 'income' : 'expense';
        var ts = (row[iTime] || '').trim();
        var m = ts.match(/(\d{4})[-/](\d{1,2})[-/](\d{1,2})\s*(\d{1,2}):(\d{2})/);
        var date = m ? m[1] + '-' + App.util.pad(+m[2]) + '-' + App.util.pad(+m[3]) : App.util.dateStr();
        var time = m ? App.util.pad(+m[4]) + ':' + m[5] : '00:00';
        out.push({
          date: date, time: time, amount: amount, type: type,
          party: iParty >= 0 ? row[iParty] : '', note: iNote >= 0 ? row[iNote] : '',
          payMethod: iPay >= 0 ? row[iPay] : '',
          fingerprint: date + '|' + amount + '|' + (iParty >= 0 ? row[iParty] : '') + '|' + (iNote >= 0 ? row[iNote] : '')
        });
      }
      return { source: source, rows: out };
    });
  }

  function importRows(parsed, accountId, categoryFor) {
    var state = App.store.getState();
    var ledgerId = App.store.getVisibleLedgerIds()[0];
    var existing = {};
    state.transactions.forEach(function (t) { if (t.billFingerprint) existing[t.billFingerprint] = true; });
    var toAdd = [], skipped = 0;
    parsed.rows.forEach(function (r) {
      if (existing[r.fingerprint]) { skipped++; return; }
      existing[r.fingerprint] = true;
      var cat = categoryFor ? categoryFor(r) : null;
      toAdd.push({
        id: App.util.uid(), ledgerId: ledgerId, type: r.type, amount: r.amount, currency: 'CNY',
        accountId: accountId, categoryId: cat ? cat.id : null, subCategoryId: null,
        date: r.date, time: r.time, note: [r.party, r.note].filter(Boolean).join(' · '),
        billFingerprint: r.fingerprint, source: 'bill', createdAt: Date.now(), updatedAt: Date.now()
      });
    });
    var accounts = {};
    toAdd.forEach(function (t) {
      var a = App.store.accountById(t.accountId);
      if (!a) return;
      if (!accounts[a.id]) accounts[a.id] = Object.assign({}, a);
      accounts[a.id].balance += (t.type === 'income' ? t.amount : -t.amount);
    });
    var puts = { transactions: toAdd };
    if (Object.keys(accounts).length) puts.accounts = Object.keys(accounts).map(function (k) { return accounts[k]; });
    return App.db.bulkPut(puts).then(function () {
      var st = App.store.getState();
      toAdd.forEach(function (t) { st.transactions.push(t); });
      Object.keys(accounts).forEach(function (k) {
        var i = st.accounts.findIndex(function (a) { return a.id === k; });
        if (i >= 0) st.accounts[i] = accounts[k];
      });
      return { added: toAdd.length, skipped: skipped };
    });
  }

  App.billimport = { decode, parseCSV, detectSource, parse, importRows };

  App.pages = App.pages || {};
  App.pages.billimport = {
    openPanel: function () {
      App.ui.sheet('账单导入', '<div class="muted" style="font-size:12px">选择微信/支付宝导出的 CSV 文件（微信加密 zip 请先解压）</div>' +
        '<button class="btn-primary" id="bi-pick" style="width:100%;margin-top:12px">选择账单文件</button>' +
        '<div id="bi-preview"></div>',
        function (body) {
          body.querySelector('#bi-pick').onclick = function () {
            var inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.csv,text/csv';
            inp.onchange = function () {
              var f = inp.files[0]; if (!f) return;
              parse(f).then(function (parsed) {
                var accs = App.store.getState().accounts.filter(function (a) { return !a.archived; });
                var html = '<div class="sec-label">识别来源：' + (parsed.source === 'unknown' ? '未知' : parsed.source) + '，共 ' + parsed.rows.length + ' 笔</div>' +
                  '<label class="field"><span>记入账户</span><select id="bi-account">' +
                  accs.map(function (a) { return '<option value="' + a.id + '">' + App.util.escapeHtml(a.name) + '</option>'; }).join('') + '</select></label>' +
                  '<div class="muted" style="font-size:12px">预览前 5 笔：</div>' +
                  parsed.rows.slice(0, 5).map(function (r) {
                    return '<div class="tx-row"><div><div>' + App.util.escapeHtml(r.note || r.party) + '</div><div class="tx-sub">' + r.date + '</div></div>' +
                      '<div class="' + (r.type === 'income' ? 'income' : 'expense') + '">' + (r.type === 'income' ? '+' : '-') + App.util.fmtMoney(r.amount) + '</div></div>';
                  }).join('') +
                  '<button class="btn-primary" id="bi-import" style="width:100%;margin-top:12px">确认导入</button>';
                body.querySelector('#bi-preview').innerHTML = html;
                body.querySelector('#bi-import').onclick = function () {
                  var aid = body.querySelector('#bi-account').value;
                  importRows(parsed, aid, function (r) {
                    var kind = r.type;
                    return App.store.getState().categories.find(function (c) { return c.kind === kind && c.name === '其他' && !c.parentId; });
                  }).then(function (res) {
                    App.ui.toast('导入 ' + res.added + ' 笔，跳过重复 ' + res.skipped + ' 笔');
                    App.router.go('home');
                  }).catch(function (e) { App.ui.toast('导入失败：' + e.message, 'error'); });
                };
              }).catch(function (e) { App.ui.toast('解析失败：' + e.message, 'error'); });
            };
            inp.click();
          };
        });
    }
  };
})(window.App = window.App || {});
