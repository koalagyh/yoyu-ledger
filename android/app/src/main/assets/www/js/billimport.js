(function (App) {
  'use strict';

  /* 账单导入：微信支付 / 支付宝导出的 .xlsx 与 .csv
   *
   * 一条账单要变成一条流水，需要定四件事：
   *   日期时间、金额、收支方向 → 账单里直接有
   *   账户 → 看「收/付款方式」（工商银行信用卡(0001) / 零钱 / 余额宝），没有就建
   *   分类 → 看账单自带的分类（日用百货 / 餐饮美食），没有就建
   * 所以这里不做「猜」，只做「翻译」：账单写什么就记什么，落不到的才兜底。
   */

  var SOURCE_NAME = { wechat: '微信支付', alipay: '支付宝', unknown: '未知来源' };

  var ALIASES = {
    time: ['交易时间', '交易日期', '时间', '日期'],
    category: ['交易分类', '分类'],
    party: ['交易对方', '对方', '商户'],
    desc: ['商品说明', '商品名称', '商品'],
    type: ['收/支', '收／支', '收支'],
    amount: ['金额'],
    method: ['收/付款方式', '支付方式', '付款方式'],
    status: ['交易状态', '当前状态', '状态'],
    orderId: ['交易订单号', '交易单号', '订单号'],
    note: ['备注']
  };

  function pad(n) { return n < 10 ? '0' + n : String(n); }
  function clean(s) { return String(s == null ? '' : s).replace(/[\t\r\n]+/g, ' ').trim(); }

  /* ---------------- 读文件 ---------------- */

  function decode(buffer) {
    var bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
    // 支付宝导出的 csv 是 GB18030，微信的是 UTF-8；先按 UTF-8 严格解，失败再退 GBK
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch (e) {
      try { return new TextDecoder('gbk').decode(bytes); }
      catch (e2) { return new TextDecoder('utf-8').decode(bytes); }
    }
  }

  function parseCSV(text) {
    if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
    var rows = [], row = [], cur = '', quoted = false;
    for (var i = 0; i < text.length; i++) {
      var c = text[i];
      if (quoted) {
        if (c === '"') {
          if (text[i + 1] === '"') { cur += '"'; i++; } else quoted = false;
        } else cur += c;
        continue;
      }
      if (c === '"') quoted = true;
      else if (c === ',') { row.push(cur); cur = ''; }
      else if (c === '\n') { row.push(cur); rows.push(row); row = []; cur = ''; }
      else if (c === '\r') { /* 兼容 CRLF */ }
      else cur += c;
    }
    if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
    return rows;
  }

  /* ---------------- 表头与列 ---------------- */

  function findHeader(rows) {
    var limit = Math.min(rows.length, 40);
    for (var i = 0; i < limit; i++) {
      var joined = rows[i].join('|');
      if (/时间|日期/.test(joined) && /金额/.test(joined) &&
        /(收\/支|收／支|收支|交易类型|交易分类|支付方式)/.test(joined)) return i;
    }
    return -1;
  }

  function mapColumns(header) {
    var cols = {};
    Object.keys(ALIASES).forEach(function (key) {
      var names = ALIASES[key];
      for (var n = 0; n < names.length && cols[key] == null; n++) {
        for (var i = 0; i < header.length; i++) {
          if (clean(header[i]).indexOf(names[n]) >= 0) { cols[key] = i; break; }
        }
      }
    });
    return cols;
  }

  // 两家的表头长得很像，新版微信也有「交易分类」这一列，不能只看它
  function detectSource(header, preamble, filename) {
    var h = header.join('|');
    var wechat = 0, alipay = 0;
    if (h.indexOf('交易类型') >= 0) wechat += 2;
    if (h.indexOf('交易单号') >= 0) wechat += 2;
    if (h.indexOf('当前状态') >= 0) wechat += 1;
    if (h.indexOf('支付方式') >= 0) wechat += 1;
    if (h.indexOf('收/付款方式') >= 0) alipay += 2;
    if (h.indexOf('交易订单号') >= 0) alipay += 2;
    if (h.indexOf('对方账号') >= 0) alipay += 1;
    if (h.indexOf('交易分类') >= 0) alipay += 1;
    if (wechat !== alipay) return wechat > alipay ? 'wechat' : 'alipay';
    var text = (preamble || '') + '|' + (filename || '');
    if (/支付宝|alipay/i.test(text)) return 'alipay';
    if (/微信|wechat/i.test(text)) return 'wechat';
    return 'unknown';
  }

  /* ---------------- 字段解析 ---------------- */

  function parseWhen(raw) {
    var s = clean(raw);
    var m = s.match(/(\d{4})\s*[-/年.]\s*(\d{1,2})\s*[-/月.]\s*(\d{1,2})/);
    if (m) {
      var t = s.match(/(\d{1,2}):(\d{2})/);
      return { date: m[1] + '-' + pad(+m[2]) + '-' + pad(+m[3]), time: t ? pad(+t[1]) + ':' + t[2] : '00:00' };
    }
    // xlsx 里时间常被存成 Excel 序列号（如 46362.776）
    if (/^\d{5}(\.\d+)?$/.test(s)) {
      var serial = Number(s);
      if (serial > 20000 && serial < 80000) {
        var d = new Date(Math.round((serial - 25569) * 86400000));
        return {
          date: d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate()),
          time: pad(d.getUTCHours()) + ':' + pad(d.getUTCMinutes())
        };
      }
    }
    return null;
  }

  function parseAmount(raw) {
    var s = clean(raw).replace(/[¥￥,\s元]/g, '');
    if (!s) return 0;
    var n = Number(s);
    if (!isFinite(n)) return 0;
    return Math.round(n * 100);
  }

  function parseType(raw) {
    var s = clean(raw);
    if (s === '支出') return 'expense';
    if (s === '收入') return 'income';
    return '';
  }

  function buildNote(party, desc) {
    var p = clean(party), d = clean(desc);
    var masked = !p || p === '/' || p.indexOf('*') >= 0;
    var note = masked ? (d && d !== '/' ? d : p) : p;
    if (note === '/') note = '';
    return note.slice(0, 40);
  }

  // 收/付款方式 → 账户名、卡号尾号、账户类型
  // 「工商银行信用卡(0001)&碰一下立减」这种带优惠后缀的，只取 & 前面
  function methodInfo(raw) {
    var s = clean(raw);
    if (!s || s === '/') return null;
    s = s.split('&')[0].split('＋')[0].trim();
    if (!s) return null;
    var tail = '';
    var m = s.match(/[（(]\s*(\d{4})\s*[)）]\s*$/);
    if (m) tail = m[1];
    return { label: s, tail: tail, type: accountType(s) };
  }

  function accountType(label) {
    if (/信用卡|贷记卡|信用购|花呗|白条|月付/.test(label)) return 'liability';
    if (/余额宝|零钱|零钱通|余额|钱包/.test(label)) return 'ewallet';
    if (/银行|储蓄卡|借记卡/.test(label)) return 'bank';
    return 'ewallet';
  }

  // 收入类账单常常不写付款方式（微信红包、转账到账），钱其实是进了平台零钱
  function walletFor(source) {
    if (source === 'wechat') return { label: '零钱', tail: '', type: 'ewallet' };
    if (source === 'alipay') return { label: '支付宝余额', tail: '', type: 'ewallet' };
    return null;
  }

  /* ---------------- 行 → 记录 ---------------- */

  function recordsFromRows(rows, filename, fileKey) {
    var headerIdx = findHeader(rows);
    if (headerIdx < 0) throw new Error('认不出账单表头，请确认是微信/支付宝导出的原始账单');
    var header = rows[headerIdx].map(clean);
    var cols = mapColumns(header);
    var preamble = rows.slice(0, headerIdx).map(function (r) { return r.join(' '); }).join(' ');
    var source = detectSource(header, preamble, filename);
    if (cols.amount == null || cols.time == null) throw new Error('账单缺少「时间」或「金额」列');

    var out = [];
    for (var i = headerIdx + 1; i < rows.length; i++) {
      var row = rows[i];
      if (!row || !row.length) continue;
      var cell = function (key) { return cols[key] == null ? '' : clean(row[cols[key]]); };
      var when = parseWhen(cell('time'));
      var amount = parseAmount(cell('amount'));
      var rawType = cell('type');
      // 表头之外还有说明行（「注：」之类），没有时间的直接跳过
      if (!when && !rawType && !amount) continue;
      out.push({
        source: source,
        // 同一个文件导入的流水要能一起撤回，所以每行都记住来自哪个文件
        fileName: filename || '',
        fileKey: fileKey || filename || '',
        date: when ? when.date : '',
        time: when ? when.time : '',
        amount: amount,
        type: parseType(rawType),
        rawType: rawType,
        category: cell('category'),
        party: cell('party'),
        desc: cell('desc'),
        method: cell('method'),
        status: cell('status'),
        orderId: cell('orderId').replace(/\s+/g, ''),
        note: buildNote(cell('party'), cell('desc')),
        hasTime: !!when
      });
    }
    return { source: source, records: out };
  }

  function parseText(text, filename, fileKey) {
    return recordsFromRows(parseCSV(text), filename, fileKey);
  }

  function parseBuffer(buffer, filename, fileKey) {
    var name = String(filename || '').toLowerCase();
    var bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
    if (/\.xlsx$/.test(name)) {
      if (!App.xlsx) throw new Error('缺少 xlsx 解析组件');
      return recordsFromRows(App.xlsx.read(bytes), filename, fileKey);
    }
    if (/\.xls$/.test(name)) throw new Error('不支持旧版 .xls，请在微信/支付宝里重新导出为 .xlsx 或 .csv');
    return parseText(decode(bytes), filename, fileKey);
  }

  function parseFile(file, fileKey) {
    var name = file && file.name;
    return file.arrayBuffer().then(function (buf) { return parseBuffer(buf, name, fileKey); });
  }

  /* ---------------- 跳过规则 ---------------- */

  function skipReason(rec) {
    if (!rec.hasTime) return '没有日期';
    if (!rec.type) return '不计收支';
    if (!(rec.amount > 0)) return '金额为 0';
    if (/全额退款/.test(rec.status)) return '全额退款';
    if (/交易关闭|已撤销|退款成功|已全额退款/.test(rec.status)) return '已关闭或已退款';
    return '';
  }

  function fingerprint(rec) {
    if (rec.orderId) return 'bill:' + rec.source + ':' + rec.orderId;
    return 'bill:' + rec.source + ':' + rec.date + ':' + rec.time + ':' + rec.amount + ':' + rec.note;
  }

  /* ---------------- 账户 / 分类 落位 ---------------- */

  function ledgerIdOf(opts) {
    return (opts && opts.ledgerId) || App.store.getVisibleLedgerIds()[0];
  }

  function usableAccounts(ledgerId) {
    return App.store.getState().accounts.filter(function (a) {
      return a.ledgerId === ledgerId && !a.archived;
    });
  }

  function matchAccount(list, info) {
    var i;
    if (info.tail) {
      for (i = 0; i < list.length; i++) {
        if (String(list[i].cardTail || '') === info.tail) return list[i];
      }
    }
    for (i = 0; i < list.length; i++) if (list[i].name === info.label) return list[i];
    // 老账户可能只写了「工商银行信用卡」没填尾号，也能对上
    var bare = info.label.replace(/[（(]\s*\d{4}\s*[)）]\s*$/, '').trim();
    if (bare && bare !== info.label) {
      for (i = 0; i < list.length; i++) {
        if (list[i].name === bare && !list[i].cardTail) return list[i];
      }
    }
    return null;
  }

  function newAccount(info, ledgerId, sort, fileKey) {
    return {
      id: App.util.uid(), ledgerId: ledgerId, name: info.label, type: info.type,
      currency: 'CNY', balance: 0, sort: sort, archived: false,
      cardTail: info.tail || '', source: 'bill', importKey: fileKey || '',
      createdAt: Date.now(), updatedAt: Date.now()
    };
  }

  function parentCategories(ledgerId, kind) {
    return App.store.getState().categories.filter(function (c) {
      return c.ledgerId === ledgerId && c.kind === kind && !c.parentId;
    });
  }

  function matchCategory(list, name) {
    for (var i = 0; i < list.length; i++) if (list[i].name === name) return list[i];
    return null;
  }

  function newCategory(name, kind, ledgerId, sort, fileKey) {
    return {
      id: App.util.uid(), ledgerId: ledgerId, kind: kind, parentId: null,
      name: name, icon: '', sort: sort, builtin: false, importKey: fileKey || '',
      createdAt: Date.now(), updatedAt: Date.now()
    };
  }

  function defaultAccountId(ledgerId, source) {
    var settings = App.store.getState().settings || {};
    var mapped = (settings.autoImportAccounts || {})[source];
    if (mapped && App.store.accountById(mapped)) return mapped;
    var list = usableAccounts(ledgerId).filter(function (a) { return a.type !== 'loan'; });
    var wallet = list.filter(function (a) { return a.type === 'ewallet'; })[0];
    return (wallet || list[0] || {}).id || null;
  }

  /* ---------------- 计划（不落库，先给用户看） ---------------- */

  function plan(records, opts) {
    var ledgerId = ledgerIdOf(opts);
    var existing = {};
    App.store.getState().transactions.forEach(function (t) {
      if (t.billFingerprint) existing[t.billFingerprint] = true;
    });

    var accList = usableAccounts(ledgerId).slice();
    var catCache = { expense: parentCategories(ledgerId, 'expense').slice(), income: parentCategories(ledgerId, 'income').slice() };
    var accSort = accList.reduce(function (m, a) { return Math.max(m, a.sort || 0); }, 0) + 1;
    var catSort = { expense: 0, income: 0 };
    ['expense', 'income'].forEach(function (k) {
      catSort[k] = catCache[k].reduce(function (m, c) { return Math.max(m, c.sort || 0); }, 0) + 1;
    });

    var newAccounts = [], newCategories = [], items = [], skipped = {};
    var total = 0;

    records.forEach(function (rec) {
      total++;
      var reason = skipReason(rec);
      if (reason) { skipped[reason] = (skipped[reason] || 0) + 1; return; }
      var fp = fingerprint(rec);
      if (existing[fp]) { skipped['重复'] = (skipped['重复'] || 0) + 1; return; }
      existing[fp] = true;

      var info = methodInfo(rec.method);
      if (!info && rec.type === 'income') info = walletFor(rec.source);
      var acc = info ? matchAccount(accList, info) : null;
      var accIsNew = false;
      if (!acc) {
        if (info) {
          acc = newAccount(info, ledgerId, accSort++, rec.fileKey);
          accList.push(acc);
          newAccounts.push(acc);
          accIsNew = true;
        } else {
          var fallbackId = defaultAccountId(ledgerId, rec.source);
          acc = fallbackId ? App.store.accountById(fallbackId) : null;
        }
      }
      if (!acc) { skipped['没有可用账户'] = (skipped['没有可用账户'] || 0) + 1; return; }

      var kind = rec.type;
      var catName = clean(rec.category) || '其他';
      var cat = matchCategory(catCache[kind], catName);
      var catIsNew = false;
      if (!cat) {
        cat = newCategory(catName, kind, ledgerId, catSort[kind]++, rec.fileKey);
        catCache[kind].push(cat);
        newCategories.push(cat);
        catIsNew = true;
      }

      items.push({
        source: rec.source,
        fileKey: rec.fileKey || rec.fileName || '',
        fileName: rec.fileName || '',
        date: rec.date, time: rec.time, amount: rec.amount, type: kind,
        accountId: acc.id, accountName: acc.name, accountIsNew: accIsNew,
        categoryId: cat.id, categoryName: cat.name, categoryIsNew: catIsNew,
        note: rec.note || (rec.party || '账单导入'),
        orderId: rec.orderId, fingerprint: fp,
        billCategory: rec.category, payMethod: rec.method
      });
    });

    return {
      ledgerId: ledgerId, total: total, items: items,
      newAccounts: newAccounts, newCategories: newCategories, skipped: skipped
    };
  }

  /* ---------------- 落库 ---------------- */

  // 一次导入可能选了多个文件，每个文件单独成一条批次记录，删除时才能按文件撤回
  function groupImports(items, planned, now) {
    var groups = {}, order = [];
    items.forEach(function (it) {
      var key = it.fileKey || it.fileName || '账单导入';
      if (!groups[key]) {
        groups[key] = {
          id: App.util.uid(), ledgerId: planned.ledgerId,
          name: it.fileName || '账单导入', source: it.source || 'unknown',
          count: 0, income: 0, expense: 0,
          createdAt: now, updatedAt: now
        };
        order.push(key);
      }
      var g = groups[key];
      g.count++;
      if (it.type === 'income') g.income += it.amount; else g.expense += it.amount;
    });
    return { groups: groups, order: order };
  }

  function commit(planned, opts) {
    if (!planned || !planned.items.length) {
      return Promise.resolve({ added: 0, accounts: [], categories: [], imports: [] });
    }
    var now = Date.now();
    var grouped = groupImports(planned.items, planned, now);
    var imports = grouped.order.map(function (k) { return grouped.groups[k]; });
    var byKey = {};
    grouped.order.forEach(function (k) { byKey[k] = grouped.groups[k]; });

    // 本次导入新建的账户/分类，打上批次 ID；删除这个文件时可以一并回收
    var accounts = (planned.newAccounts || []).map(function (a) {
      var g = byKey[a.importKey];
      return g ? Object.assign({}, a, { importId: g.id }) : a;
    });
    var categories = (planned.newCategories || []).map(function (c) {
      var g = byKey[c.importKey];
      return g ? Object.assign({}, c, { importId: g.id }) : c;
    });

    var txs = planned.items.map(function (it) {
      var g = byKey[it.fileKey || it.fileName || '账单导入'];
      return {
        id: App.util.uid(), ledgerId: planned.ledgerId, type: it.type, amount: it.amount,
        currency: 'CNY', accountId: it.accountId, categoryId: it.categoryId, subCategoryId: null,
        date: it.date, time: it.time, note: it.note,
        source: 'bill', billSource: it.source, billOrderId: it.orderId,
        billFingerprint: it.fingerprint, billCategory: it.billCategory || '',
        importId: g ? g.id : null,
        createdAt: now, updatedAt: now
      };
    });

    return App.store.saveMany('accounts', accounts)
      .then(function () { return App.store.saveMany('categories', categories); })
      .then(function () { return App.store.saveMany('billImports', imports); })
      .then(function () { return App.store.saveMany('transactions', txs); })
      .then(function () {
        var deltas = {};
        txs.forEach(function (t) {
          var d = t.type === 'income' ? t.amount : -t.amount;
          deltas[t.accountId] = (deltas[t.accountId] || 0) + d;
        });
        var updates = Object.keys(deltas).map(function (id) {
          var a = App.store.accountById(id);
          return Object.assign({}, a, { balance: Number(a.balance || 0) + deltas[id], updatedAt: Date.now() });
        });
        return App.store.saveMany('accounts', updates);
      })
      .then(function () {
        return {
          added: txs.length,
          accounts: accounts.map(function (a) { return a.name; }),
          categories: categories.map(function (c) { return c.name; }),
          imports: imports
        };
      });
  }

  // 撤回一份账单：删掉它导入的全部流水、还原账户余额，再回收只属于它的账户和分类。
  // 不直接删账户余额，是因为导入后用户可能手动核对过余额，按原金额反向冲回才不破坏账。
  function removeImport(importId) {
    var st = App.store.getState();
    var imp = (st.billImports || []).find(function (x) { return x.id === importId; });
    if (!imp) return Promise.resolve({ removed: 0, accounts: [], categories: [] });

    var txs = st.transactions.filter(function (t) { return t.importId === importId; });
    var deltas = {};
    txs.forEach(function (t) {
      if (!t.accountId) return;
      var d = t.type === 'income' ? t.amount : -t.amount;
      deltas[t.accountId] = (deltas[t.accountId] || 0) - d;
    });
    var updates = Object.keys(deltas).map(function (id) {
      var a = App.store.accountById(id);
      if (!a) return null;
      return Object.assign({}, a, { balance: Number(a.balance || 0) + deltas[id], updatedAt: Date.now() });
    }).filter(Boolean);

    var accNames = [], catNames = [];
    return App.store.removeMany('transactions', txs.map(function (t) { return t.id; }))
      .then(function () {
        return updates.length ? App.store.saveMany('accounts', updates) : null;
      })
      .then(function () {
        var remain = App.store.getState().transactions;
        var usedAcc = {};
        remain.forEach(function (t) {
          if (t.accountId) usedAcc[t.accountId] = 1;
          if (t.toAccountId) usedAcc[t.toAccountId] = 1;
        });
        var delAcc = App.store.getState().accounts.filter(function (a) {
          return a.importId === importId && !usedAcc[a.id] && Math.abs(Number(a.balance || 0)) < 0.005;
        });
        accNames = delAcc.map(function (a) { return a.name; });
        return delAcc.length ? App.store.removeMany('accounts', delAcc.map(function (a) { return a.id; })) : null;
      })
      .then(function () {
        var remain = App.store.getState().transactions;
        var usedCat = {};
        remain.forEach(function (t) {
          if (t.categoryId) usedCat[t.categoryId] = 1;
          if (t.subCategoryId) usedCat[t.subCategoryId] = 1;
        });
        var allCats = App.store.getState().categories;
        var delCat = allCats.filter(function (c) {
          return c.importId === importId && !usedCat[c.id] &&
            !allCats.some(function (x) { return x.parentId === c.id; });
        });
        catNames = delCat.map(function (c) { return c.name; });
        return delCat.length ? App.store.removeMany('categories', delCat.map(function (c) { return c.id; })) : null;
      })
      .then(function () { return App.store.remove('billImports', importId); })
      .then(function () {
        return { removed: txs.length, accounts: accNames, categories: catNames };
      });
  }

  function importRecords(records, opts) {
    var p = plan(records, opts);
    return commit(p, opts).then(function (res) { return Object.assign({}, res, { planned: p }); });
  }

  /* ---------------- 界面 ---------------- */

  function skipText(skipped) {
    return Object.keys(skipped).map(function (k) { return k + ' ' + skipped[k] + ' 笔'; }).join('、');
  }

  function money(cents) { return App.util.fmtMoney(cents); }

  App.billimport = {
    SOURCE_NAME, decode, parseCSV, parseText, parseBuffer, parseFile,
    recordsFromRows, parseWhen, parseAmount, methodInfo, accountType, walletFor,
    skipReason, fingerprint, plan, commit, importRecords, removeImport
  };

  App.pages = App.pages || {};
  App.pages.billimport = {
    openPanel: function () {
      var html =
        '<div class="card"><h3 style="margin:0 0 6px">导入微信 / 支付宝账单</h3>' +
          '<div class="tx-sub">支持账单里导出的 .xlsx 和 .csv。每笔按账单的「收/付款方式」落到对应账户，按账单分类自动归类；' +
            '账户和分类不存在会自动建好。</div>' +
          '<div class="tx-sub" style="margin-top:6px">「不计收支」「全额退款」「交易关闭/已撤销」不会入账，同一份账单重复导入也不会重复记。</div>' +
          '<button class="btn-primary" id="bi-pick" style="width:100%;margin-top:12px">选择账单文件（可多选）</button>' +
          '<input type="file" id="bi-file" multiple accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" style="display:none">' +
        '</div>' +
        '<div id="bi-result"></div>';

      App.ui.sheet('账单导入', html, function (body, mask) {
        var input = body.querySelector('#bi-file');
        var result = body.querySelector('#bi-result');
        var pick = body.querySelector('#bi-pick');

        pick.onclick = function () { input.click(); };

        input.onchange = function () {
          var files = Array.prototype.slice.call(input.files || []);
          if (!files.length) return;
          result.innerHTML = '<div class="card"><div class="tx-sub">正在读取 ' + files.length + ' 个文件…</div></div>';
          Promise.all(files.map(function (f, i) {
            // 同名文件也可能选两次，fileKey 用「文件名 + 序号」保证批次能分开
            var key = f.name + '::' + i;
            return parseFile(f, key).then(function (r) {
              return { name: f.name, source: r.source, records: r.records };
            }, function (e) {
              return { name: f.name, error: e.message };
            });
          })).then(function (results) {
            var errors = results.filter(function (r) { return r.error; });
            var ok = results.filter(function (r) { return !r.error; });
            if (!ok.length) {
              result.innerHTML = '<div class="card"><div class="tx-sub" style="color:#dc2626">' +
                App.util.escapeHtml(errors.map(function (e) { return e.name + '：' + e.error; }).join('；')) + '</div></div>';
              return;
            }
            var records = [];
            ok.forEach(function (r) { records = records.concat(r.records); });
            var planned = plan(records);
            render(result, ok, errors, planned, mask);
          });
        };
      });
    }
  };

  function render(container, files, errors, planned, mask) {
    var srcNames = {};
    files.forEach(function (f) { srcNames[f.source] = (srcNames[f.source] || 0) + f.records.length; });
    var srcLine = Object.keys(srcNames).map(function (k) {
      return (SOURCE_NAME[k] || k) + ' ' + srcNames[k] + ' 笔';
    }).join(' · ');

    var html = '<div class="card">' +
      '<div class="row"><h3 style="margin:0">识别结果</h3>' +
        '<span class="muted">' + planned.items.length + ' / ' + planned.total + ' 笔</span></div>' +
      '<div class="tx-sub" style="margin-top:6px">' + App.util.escapeHtml(srcLine) + '</div>';

    var skipKeys = Object.keys(planned.skipped);
    if (skipKeys.length) {
      html += '<div class="tx-sub" style="margin-top:6px">已跳过：' + App.util.escapeHtml(skipText(planned.skipped)) + '</div>';
    }
    if (errors.length) {
      html += '<div class="tx-sub" style="margin-top:6px;color:#dc2626">未能读取：' +
        App.util.escapeHtml(errors.map(function (e) { return e.name + '（' + e.error + '）'; }).join('；')) + '</div>';
    }
    html += '</div>';

    if (planned.newAccounts.length || planned.newCategories.length) {
      html += '<div class="card"><h3 style="margin:0 0 6px">会自动创建</h3>';
      if (planned.newAccounts.length) {
        html += '<div class="tx-sub">账户：' + planned.newAccounts.map(function (a) {
          return App.util.escapeHtml(a.name);
        }).join('、') + '</div>';
      }
      if (planned.newCategories.length) {
        html += '<div class="tx-sub" style="margin-top:4px">分类：' + planned.newCategories.map(function (c) {
          return App.util.escapeHtml(c.name);
        }).join('、') + '</div>';
      }
      html += '</div>';
    }

    if (planned.items.length) {
      var preview = planned.items.slice(0, 8).map(function (it) {
        return '<div class="tx-row"><div class="tx-main">' +
          '<div class="tx-cat">' + App.util.escapeHtml(it.categoryName) +
            ' <span class="tx-type">' + (it.type === 'income' ? '收入' : '支出') + '</span></div>' +
          '<div class="tx-sub">' + App.util.escapeHtml(it.date + ' ' + it.time + ' · ' + it.note + ' · ' + it.accountName) + '</div>' +
          '</div><div class="tx-amt ' + (it.type === 'income' ? 'income' : 'expense') + '">' +
          (it.type === 'income' ? '+' : '-') + money(it.amount) + '</div></div>';
      }).join('');
      if (planned.items.length > 8) {
        preview += '<div class="tx-sub" style="margin-top:6px">还有 ' + (planned.items.length - 8) + ' 笔未展示</div>';
      }
      html += '<div class="card"><h3 style="margin:0 0 4px">预览</h3>' + preview + '</div>' +
        '<button class="btn-primary" id="bi-do" style="width:100%;margin-top:4px">导入 ' + planned.items.length + ' 笔</button>';
    } else {
      html += '<div class="card"><div class="empty">这份账单里没有可导入的新交易</div></div>';
    }

    container.innerHTML = html;
    var doBtn = container.querySelector('#bi-do');
    if (doBtn) {
      doBtn.onclick = function () {
        doBtn.disabled = true;
        doBtn.textContent = '正在写入…';
        commit(planned).then(function (res) {
          mask.remove();
          var msg = '已导入 ' + res.added + ' 笔';
          if (res.accounts.length) msg += '，新建账户 ' + res.accounts.length + ' 个';
          if (res.categories.length) msg += '，新建分类 ' + res.categories.length + ' 个';
          App.ui.toast(msg);
          // 回到「我的」，让用户直接看到刚导入的账单文件，可整份撤回
          App.router.go('mine');
        }).catch(function (e) {
          doBtn.disabled = false;
          doBtn.textContent = '导入 ' + planned.items.length + ' 笔';
          App.ui.toast('导入失败：' + e.message, 'error');
        });
      };
    }
  }
})(window.App = window.App || {});
