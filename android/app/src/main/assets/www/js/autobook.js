(function (App) {
  'use strict';

  var SOURCE_NAMES = { wechat: '微信支付', alipay: '支付宝', notification: '支付通知' };
  var CATEGORY_WORDS = {
    '餐饮': ['餐', '饭', '外卖', '咖啡', '奶茶', '火锅', '烧烤', '肯德基', '麦当劳', '瑞幸', '星巴克', '美团', '饿了么'],
    '交通': ['打车', '滴滴', '高德', '地铁', '公交', '加油', '停车', '铁路', '12306', '机票'],
    '购物': ['淘宝', '天猫', '京东', '拼多多', '超市', '便利店', '商城', '购物', '商场'],
    '居住': ['房租', '物业', '水费', '电费', '燃气', '维修', '家政'],
    '娱乐': ['电影', '游戏', '视频', '音乐', '旅行', '酒店', '门票', '健身'],
    '医疗': ['医院', '药', '诊所', '体检', '挂号'],
    '教育': ['学费', '课程', '书', '培训', '考试'],
    '通讯': ['话费', '流量', '宽带', '会员', '充值'],
    '人情': ['红包', '礼物', '请客', '转账'],
    '工资': ['工资', '薪资', '月薪', '代发'],
    '奖金': ['奖金', '年终奖', '绩效'],
    '投资': ['利息', '分红', '基金', '理财'],
    '兼职': ['兼职', '稿费', '副业']
  };

  function norm(s) { return String(s == null ? '' : s).trim(); }

  function detectSource(raw) {
    if (/支付宝|alipay/i.test(raw)) return 'alipay';
    if (/微信|wechat/i.test(raw)) return 'wechat';
    return 'notification';
  }

  function parseAmount(raw) {
    var patterns = [
      /(?:¥|￥|RMB|CNY)\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/i,
      /(?:金额|付款|支付|消费|收款|实付|合计|总计|到账)\s*[:：]?\s*(?:¥|￥)?\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/,
      /([0-9][0-9,]*(?:\.[0-9]{1,2})?)\s*元/
    ];
    for (var i = 0; i < patterns.length; i++) {
      var m = raw.match(patterns[i]);
      if (!m) continue;
      var cents = App.util.toCents(String(m[1]).replace(/,/g, ''));
      if (cents > 0) return cents;
    }
    return 0;
  }

  function parseType(raw) {
    // 「收款方」是付款通知里的商户字段，不能当成收入
    if (/退款|收款(?!方)|收入|到账|红包|转入/.test(raw)) return 'income';
    return 'expense';
  }

  function cleanMerchant(s) {
    return norm(s).replace(/[，,。;；\n].*$/, '').replace(/(付款|支付|消费|转账|收款)$/g, '').trim();
  }

  function parseMerchant(raw) {
    var patterns = [
      /(?:收款方|商户|商家|交易对方|付款给|转账给)\s*[:：]?\s*([^，,。;；\n]+)/,
      /(?:向|在)\s*([^，,。;；\n]+?)\s*(?:付款|支付|消费|转账)/
    ];
    for (var i = 0; i < patterns.length; i++) {
      var m = raw.match(patterns[i]);
      if (m && cleanMerchant(m[1])) return cleanMerchant(m[1]);
    }
    var fallback = raw.replace(/(?:¥|￥)\s*[0-9][0-9,]*(?:\.[0-9]{1,2})?/g, '')
      .replace(/[0-9][0-9,]*(?:\.[0-9]{1,2})?\s*元/g, '')
      .replace(/微信支付|支付宝|支付通知|付款成功|收款成功/g, '')
      .replace(/[\n\r]/g, ' ').trim();
    return fallback.slice(0, 30) || '未识别商户';
  }

  function parentCategories(kind) {
    var ids = App.store.getVisibleLedgerIds();
    return App.store.getState().categories.filter(function (c) {
      return c.kind === kind && !c.parentId && ids.indexOf(c.ledgerId) >= 0;
    });
  }

  function guessCategory(raw, type) {
    var cats = parentCategories(type);
    var words = Object.keys(CATEGORY_WORDS);
    for (var i = 0; i < words.length; i++) {
      var name = words[i];
      var cat = cats.find(function (c) { return c.name === name; });
      if (!cat) continue;
      var hit = CATEGORY_WORDS[name].some(function (w) { return raw.indexOf(w) >= 0; });
      if (!hit) continue;
      var sub = App.store.getState().categories.find(function (c) {
        return c.parentId === cat.id && raw.indexOf(c.name) >= 0;
      });
      return { categoryId: cat.id, subCategoryId: sub ? sub.id : null };
    }
    var other = cats.find(function (c) { return c.name === '其他'; });
    return { categoryId: other ? other.id : null, subCategoryId: null };
  }

  function usableAccounts() {
    var ids = App.store.getVisibleLedgerIds();
    return App.store.getState().accounts.filter(function (a) {
      return ids.indexOf(a.ledgerId) >= 0 && !a.archived && a.type !== 'loan';
    });
  }

  function defaultAccount(source) {
    var settings = App.store.getState().settings || {};
    var mapped = (settings.autoImportAccounts || {})[source];
    var acc = mapped ? App.store.accountById(mapped) : null;
    if (acc && !acc.archived && acc.type !== 'loan') return acc.id;
    var list = usableAccounts();
    var ewallet = list.find(function (a) { return a.type === 'ewallet'; });
    return (ewallet || list[0] || {}).id || null;
  }

  function parse(raw, opts) {
    raw = norm(raw);
    var source = detectSource(raw);
    var amount = parseAmount(raw);
    var type = parseType(raw);
    var merchant = parseMerchant(raw);
    var cat = guessCategory(raw, type);
    var at = opts && opts.at ? new Date(opts.at) : new Date();
    return {
      source: source,
      sourceName: SOURCE_NAMES[source],
      amount: amount,
      type: type,
      merchant: merchant,
      categoryId: cat.categoryId,
      subCategoryId: cat.subCategoryId,
      accountId: (opts && opts.accountId) || defaultAccount(source),
      date: (opts && opts.date) || App.util.dateStr(at),
      time: (opts && opts.time) || App.util.timeStr(at),
      confidence: amount > 0 ? (merchant !== '未识别商户' ? 0.9 : 0.75) : 0
    };
  }

  function fingerprint(p) {
    return [p.source, p.amount, p.date, p.merchant, norm(p.raw).slice(0, 60)].join('|');
  }

  function pending() {
    var ids = App.store.getVisibleLedgerIds();
    return App.store.getState().autoDrafts.filter(function (d) {
      return d.status === 'pending' && ids.indexOf(d.ledgerId) >= 0;
    }).sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0); });
  }

  function ingest(raw, opts) {
    raw = norm(raw);
    if (!raw) return Promise.reject(new Error('通知内容为空'));
    var p = parse(raw, opts);
    if (!p.amount) return Promise.reject(new Error('没有识别到金额，可手动记一笔'));
    if (!p.accountId) return Promise.reject(new Error('还没有可用于自动记账的资金账户'));
    var fp = fingerprint(Object.assign({ raw: raw }, p));
    var existing = App.store.getState().autoDrafts.find(function (d) { return d.autoFingerprint === fp; });
    if (existing) return Promise.resolve(Object.assign({}, existing, { duplicate: true }));
    var txExisting = App.store.getState().transactions.find(function (t) { return t.autoFingerprint === fp; });
    if (txExisting) return Promise.resolve({ duplicate: true, transactionId: txExisting.id });
    var ledgerId = App.store.getVisibleLedgerIds()[0];
    var draft = Object.assign({}, p, {
      id: App.util.uid(), ledgerId: ledgerId, raw: raw, autoFingerprint: fp,
      status: 'pending', auto: true, createdAt: Date.now()
    });
    return App.store.save('autoDrafts', draft);
  }

  function confirm(id, patch) {
    var draft = App.store.getState().autoDrafts.find(function (d) { return d.id === id; });
    if (!draft) return Promise.reject(new Error('找不到这条草稿'));
    if (draft.status !== 'pending') return Promise.reject(new Error('这条草稿已经处理过了'));
    var data = Object.assign({}, draft, patch || {});
    var amount = Math.round(Number(data.amount || 0));
    if (!(amount > 0)) return Promise.reject(new Error('请输入金额'));
    var account = App.store.accountById(data.accountId);
    if (!account || account.type === 'loan') return Promise.reject(new Error('请选择资金账户'));
    var tx = {
      id: App.util.uid(), ledgerId: draft.ledgerId, type: data.type === 'income' ? 'income' : 'expense',
      amount: amount, currency: 'CNY', accountId: data.accountId,
      categoryId: data.categoryId || null, subCategoryId: data.subCategoryId || null,
      date: data.date || App.util.dateStr(), time: data.time || App.util.timeStr(),
      note: data.note || data.merchant || '自动入账',
      source: 'auto', autoImported: true, autoDraftId: draft.id, autoFingerprint: draft.autoFingerprint,
      createdAt: Date.now(), updatedAt: Date.now()
    };
    return App.balance.applyDelta(tx, 1).then(function () {
      return App.store.save('transactions', tx);
    }).then(function () {
      return App.store.save('autoDrafts', Object.assign({}, draft, {
        status: 'confirmed', transactionId: tx.id, confirmedAt: Date.now(),
        amount: amount, type: tx.type, accountId: tx.accountId, categoryId: tx.categoryId,
        merchant: data.merchant || draft.merchant
      }));
    }).then(function () { return tx; });
  }

  function ingestAndConfirm(raw, opts) {
    return ingest(raw, opts).then(function (d) {
      if (!d || d.duplicate || !d.id) return d;
      return confirm(d.id).then(function (tx) { return Object.assign({}, d, { confirmedTx: tx }); });
    });
  }

  function ignore(id) {
    var draft = App.store.getState().autoDrafts.find(function (d) { return d.id === id; });
    if (!draft) return Promise.reject(new Error('找不到这条草稿'));
    return App.store.save('autoDrafts', Object.assign({}, draft, { status: 'ignored', ignoredAt: Date.now() }));
  }

  function setAccount(source, accountId) {
    var settings = App.store.getState().settings || {};
    var map = Object.assign({}, settings.autoImportAccounts || {});
    map[source] = accountId;
    return App.store.saveSettings({ autoImportAccounts: map });
  }

  function setEnabled(on) { return App.store.saveSettings({ autoImportEnabled: !!on }); }
  function setReview(on) { return App.store.saveSettings({ autoImportReview: !!on }); }

  function requestPermission() {
    return App.bridge ? App.bridge.requestNotificationPermission() : Promise.resolve({ granted: false, reason: 'not-native' });
  }

  function bindNative() {
    if (!App.bridge || !App.bridge.onPaymentNotification) return false;
    return App.bridge.onPaymentNotification(function (raw) {
      var settings = App.store.getState().settings || {};
      if (settings.autoImportEnabled === false) return;
      var direct = settings.autoImportReview === false;
      var job = direct ? ingestAndConfirm(raw, { at: Date.now() }) : ingest(raw, { at: Date.now() });
      job.then(function (d) {
        if (!d || d.duplicate) return;
        App.ui.toast(direct ? '已自动入账' : '收到支付通知，已生成待确认草稿');
      }).catch(function (e) { App.ui.toast('通知识别失败：' + e.message, 'error'); });
    });
  }

  App.autobook = { SOURCE_NAMES, detectSource, parseAmount, parseType, parseMerchant, parse,
    fingerprint, pending, ingest, ingestAndConfirm, confirm, ignore, setAccount, setEnabled, setReview,
    requestPermission, bindNative, defaultAccount };

  App.pages = App.pages || {};
  App.pages.autobook = {
    openPanel: function () {
      var settings = App.store.getState().settings || {};
      var accs = usableAccounts();
      var drafts = pending();
      function accountOptions(selected) {
        return accs.map(function (a) {
          return '<option value="' + a.id + '"' + (a.id === selected ? ' selected' : '') + '>' +
            App.util.escapeHtml(a.name) + '</option>';
        }).join('');
      }
      function categoryOptions(type, selected) {
        return parentCategories(type).map(function (c) {
          return '<option value="' + c.id + '"' + (c.id === selected ? ' selected' : '') + '>' +
            App.util.escapeHtml(c.name) + '</option>';
        }).join('');
      }
      var draftHtml = drafts.length ? drafts.map(function (d) {
        return '<div class="card auto-draft" data-draft="' + d.id + '">' +
          '<div class="row"><strong>' + App.util.escapeHtml(d.sourceName || SOURCE_NAMES[d.source] || '通知') + '</strong>' +
            '<span class="auto-tag">待确认</span></div>' +
          '<div class="tx-sub" style="margin-top:4px">' + App.util.escapeHtml(d.raw.slice(0, 120)) + '</div>' +
          '<label class="field" style="margin-top:8px"><span>金额（元）</span><input type="number" step="0.01" data-field="amount" value="' +
            App.util.toYuan(d.amount).toFixed(2) + '"></label>' +
          '<label class="field"><span>类型</span><select data-field="type">' +
            '<option value="expense"' + (d.type === 'expense' ? ' selected' : '') + '>支出</option>' +
            '<option value="income"' + (d.type === 'income' ? ' selected' : '') + '>收入</option></select></label>' +
          '<label class="field"><span>账户（识别不准可改）</span><select data-field="accountId">' + accountOptions(d.accountId) + '</select></label>' +
          '<label class="field"><span>分类</span><select data-field="categoryId">' + categoryOptions(d.type, d.categoryId) + '</select></label>' +
          '<div class="rec-tools"><button data-confirm="' + d.id + '">确认入账</button><button data-ignore="' + d.id + '">忽略</button></div>' +
        '</div>';
      }).join('') : '<div class="empty">暂无待确认的支付通知</div>';

      var html =
        '<div class="card"><div class="row"><h3 style="margin:0">自动记账</h3>' +
          '<label class="switch-row"><input type="checkbox" id="ab-enabled"' + (settings.autoImportEnabled !== false ? ' checked' : '') + '> 开启</label></div>' +
          '<div class="tx-sub" style="margin-top:6px">微信/支付宝支付通知先变成草稿，确认后才入账；账户识别不准可在这里改。APK 内开启通知权限后可自动接收。</div>' +
          '<label class="switch-row" style="margin-top:8px"><input type="checkbox" id="ab-review"' +
            (settings.autoImportReview !== false ? ' checked' : '') + '> 先确认再入账（关闭则识别后直接入账）</label>' +
          '<button class="btn-ghost" id="ab-perm" style="width:100%;margin-top:10px">申请通知权限（APK）</button></div>' +
        '<div class="card"><h3>账户映射</h3>' +
          '<label class="field"><span>微信支付默认账户</span><select id="ab-wechat">' + accountOptions((settings.autoImportAccounts || {}).wechat) + '</select></label>' +
          '<label class="field"><span>支付宝默认账户</span><select id="ab-alipay">' + accountOptions((settings.autoImportAccounts || {}).alipay) + '</select></label>' +
          '<div class="tx-sub">通知里识别到微信/支付宝时，默认记到对应账户。</div></div>' +
        '<div class="card"><h3>模拟一条通知</h3>' +
          '<div class="tx-sub">浏览器版没有通知权限，可以先粘贴一条通知验证识别；APK 会直接接收系统通知。</div>' +
          '<label class="field" style="margin-top:8px"><span>通知内容</span><textarea id="ab-raw" rows="3" placeholder="微信支付 ￥38.00 收款方：瑞幸咖啡"></textarea></label>' +
          '<button class="btn-primary" id="ab-ingest" style="width:100%">识别为草稿</button></div>' +
        '<div class="card"><h3>待确认草稿 <span class="muted">' + drafts.length + '</span></h3>' + draftHtml + '</div>';

      App.ui.sheet('自动记账', html, function (body, mask) {
        function refresh() { mask.remove(); App.pages.autobook.openPanel(); }
        body.querySelector('#ab-enabled').onchange = function (e) { setEnabled(e.target.checked); };
        body.querySelector('#ab-review').onchange = function (e) { setReview(e.target.checked); };
        body.querySelector('#ab-wechat').onchange = function (e) { setAccount('wechat', e.target.value); };
        body.querySelector('#ab-alipay').onchange = function (e) { setAccount('alipay', e.target.value); };
        body.querySelector('#ab-perm').onclick = function () {
          requestPermission().then(function (r) {
            App.ui.toast(r && r.granted ? '通知权限已开启' : '浏览器版不支持通知权限，APK 内会生效', r && r.granted ? '' : 'error');
          });
        };
        body.querySelector('#ab-ingest').onclick = function () {
          var raw = body.querySelector('#ab-raw').value.trim();
          if (!raw) return App.ui.toast('请先粘贴一条通知', 'error');
          var direct = !body.querySelector('#ab-review').checked;
          var job = direct ? ingestAndConfirm(raw) : ingest(raw);
          job.then(function (d) {
            if (d && d.duplicate) App.ui.toast('这条通知已经识别过了');
            else App.ui.toast(direct ? '已自动入账' : '已生成待确认草稿');
            refresh();
          }).catch(function (e) { App.ui.toast(e.message, 'error'); });
        };
        body.querySelectorAll('.auto-draft').forEach(function (card) {
          var id = card.getAttribute('data-draft');
          var typeSel = card.querySelector('[data-field="type"]');
          var catSel = card.querySelector('[data-field="categoryId"]');
          typeSel.onchange = function () {
            catSel.innerHTML = categoryOptions(typeSel.value, null);
          };
          card.querySelector('[data-confirm]').onclick = function () {
            var patch = {
              amount: App.util.toCents(card.querySelector('[data-field="amount"]').value),
              type: typeSel.value,
              accountId: card.querySelector('[data-field="accountId"]').value,
              categoryId: catSel.value || null
            };
            confirm(id, patch).then(function () {
              App.ui.toast('已自动入账');
              refresh();
            }).catch(function (e) { App.ui.toast(e.message, 'error'); });
          };
          card.querySelector('[data-ignore]').onclick = function () {
            ignore(id).then(function () { App.ui.toast('已忽略'); refresh(); })
              .catch(function (e) { App.ui.toast(e.message, 'error'); });
          };
        });
      });
    }
  };
})(window.App = window.App || {});
