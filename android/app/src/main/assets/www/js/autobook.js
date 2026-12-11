(function (App) {
  'use strict';

  var SOURCE_NAMES = { wechat: '微信支付', alipay: '支付宝', notification: '支付通知' };

  // 银行别名表：通知里可能写「工商银行」，也可能写「工行」
  var BANKS = [
    { name: '工商银行', alias: ['工商银行', '工行', 'icbc'] },
    { name: '建设银行', alias: ['建设银行', '建行', 'ccb'] },
    { name: '农业银行', alias: ['农业银行', '农行', 'abc'] },
    { name: '中国银行', alias: ['中国银行', '中行', 'boc'] },
    { name: '招商银行', alias: ['招商银行', '招行', 'cmb'] },
    { name: '交通银行', alias: ['交通银行', '交行', 'bocom'] },
    { name: '邮储银行', alias: ['邮储银行', '邮政储蓄', '邮政银行', 'psbc'] },
    { name: '浦发银行', alias: ['浦发银行', '浦发', 'spdb'] },
    { name: '中信银行', alias: ['中信银行', '中信'] },
    { name: '民生银行', alias: ['民生银行', '民生'] },
    { name: '兴业银行', alias: ['兴业银行', '兴业'] },
    { name: '光大银行', alias: ['光大银行', '光大'] },
    { name: '平安银行', alias: ['平安银行', '平安'] },
    { name: '华夏银行', alias: ['华夏银行', '华夏'] },
    { name: '广发银行', alias: ['广发银行', '广发'] },
    { name: '北京银行', alias: ['北京银行'] },
    { name: '上海银行', alias: ['上海银行'] },
    { name: '宁波银行', alias: ['宁波银行'] },
    { name: '江苏银行', alias: ['江苏银行'] },
    { name: '浙商银行', alias: ['浙商银行', '浙商'] },
    { name: '网商银行', alias: ['网商银行', '网商'] },
    { name: '微众银行', alias: ['微众银行', '微众'] }
  ];

  // 商户 → 分类。先看商户名，命中率比全文扫描高很多
  var MERCHANT_RULES = [
    { cat: '购物', sub: '日用品', words: ['拼多多', '淘宝', '天猫', '京东', '唯品会', '得物', '苏宁', '抖音商城', '快手小店',
      '闲鱼', '盒马', '山姆', '沃尔玛', '永辉', '华润万家', '罗森', '全家', '便利蜂', '7-11', '711', '美宜佳',
      '名创优品', '优衣库', '无印良品', '商场', '超市', '便利店', '商城', '购物'] },
    { cat: '餐饮', sub: '外卖', words: ['美团', '饿了么', '肯德基', '麦当劳', '汉堡王', '必胜客', '海底捞', '西贝',
      '老乡鸡', '沙县', '兰州拉面', '瑞幸', '星巴克', '库迪', '蜜雪冰城', '茶百道', '古茗', '霸王茶姬', '喜茶',
      '奈雪', '咖啡', '奶茶', '火锅', '烧烤', '面馆', '餐厅', '饭店', '快餐', '早餐', '午餐', '晚餐'] },
    { cat: '交通', sub: '打车', words: ['滴滴', '高德打车', '曹操', 'T3出行', '首汽', '地铁', '公交', '轨道交通',
      '12306', '铁路', '机票', '航空', '加油', '中石化', '中石油', '壳牌', '停车', '高速', 'ETC', '出租车'] },
    { cat: '居住', sub: '水电', words: ['房租', '租金', '物业', '水费', '电费', '燃气', '供暖', '维修', '家政', '自如', '贝壳'] },
    { cat: '娱乐', sub: '电影', words: ['电影', '猫眼', '淘票票', '万达影城', 'KTV', '游戏', 'Steam', '腾讯视频',
      '爱奇艺', '优酷', '哔哩哔哩', 'B站', '网易云音乐', 'QQ音乐', '健身', '旅行', '酒店', '门票', '景区'] },
    { cat: '医疗', sub: '门诊', words: ['医院', '诊所', '药房', '药店', '大药房', '体检', '挂号', '口腔', '牙科'] },
    { cat: '教育', sub: '课程', words: ['学费', '课程', '培训', '书店', '图书', '考试', '学校', '幼儿园'] },
    { cat: '通讯', sub: '话费', words: ['话费', '流量', '中国移动', '中国联通', '中国电信', '宽带', '充值', '会员'] },
    { cat: '人情', sub: '红包', words: ['红包', '礼物', '请客', '礼金', '份子'] },
    { cat: '工资', sub: '月薪', words: ['工资', '薪资', '月薪', '代发'] },
    { cat: '奖金', sub: '年终奖', words: ['奖金', '年终奖', '绩效', '奖励'] },
    { cat: '投资', sub: '利息', words: ['利息', '分红', '基金', '理财', '余额宝', '收益'] },
    { cat: '兼职', sub: '副业', words: ['兼职', '稿费', '副业', '外包'] }
  ];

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

  function bankOf(text) {
    var s = String(text || '').toLowerCase();
    for (var i = 0; i < BANKS.length; i++) {
      var b = BANKS[i];
      for (var j = 0; j < b.alias.length; j++) {
        if (s.indexOf(b.alias[j].toLowerCase()) >= 0) return b.name;
      }
    }
    return '';
  }

  function kindOf(text) {
    if (/信用卡|贷记卡/.test(text)) return 'credit';
    if (/储蓄卡|借记卡|银行卡/.test(text)) return 'debit';
    return '';
  }

  // 从通知里抽支付卡：银行、卡号后四位、卡类型
  function parseCard(raw) {
    var m;
    var tailFirst = [
      /使用\s*([^，,。;；\n()（）]{2,20}?)\s*[（(]\s*(\d{4})\s*[)）]\s*支付/,
      /(?:支付方式|付款方式|扣款方式|支付账户)\s*[:：]?\s*([^，,。;；\n()（）]{2,20}?)\s*[（(]\s*(\d{4})\s*[)）]/,
      /([^，,。;；\n]{2,14}(?:银行|信用卡|储蓄卡|借记卡))\s*[（(]\s*(\d{4})\s*[)）]/
    ];
    for (var i = 0; i < tailFirst.length; i++) {
      m = raw.match(tailFirst[i]);
      if (m) {
        var label = norm(m[1]);
        return { label: label, tail: m[2], bank: bankOf(label) || bankOf(raw), kind: kindOf(label) || kindOf(raw) };
      }
    }
    m = raw.match(/(?:尾号|卡号后四位|末四位|后四位)\s*[:：]?\s*(\d{4})/);
    if (m) {
      return { label: '', tail: m[1], bank: bankOf(raw), kind: kindOf(raw) };
    }
    var bank = bankOf(raw);
    if (bank) return { label: bank, tail: '', bank: bank, kind: kindOf(raw) };
    return null;
  }

  function cleanMerchant(s) {
    return norm(s)
      // 商户名后面常跟一句支付方式，不能算进商户
      .replace(/\s*使用\s*[^，,。;；\n]{2,24}?支付.*$/, '')
      .replace(/\s*(?:支付方式|付款方式|扣款方式|支付账户)\s*[:：].*$/, '')
      .replace(/\s*(?:余额|零钱|银行卡|花呗|信用卡|储蓄卡)\s*支付.*$/, '')
      .replace(/[，,。;；\n].*$/, '')
      .replace(/(付款|支付|消费|转账|收款)$/g, '')
      .trim();
  }

  function parseMerchant(raw) {
    var patterns = [
      /(?:收款方|商户|商家|交易对方|付款给|转账给|收款人)\s*[:：]?\s*([^，,。;；\n]+)/,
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

  function findSub(catId, name) {
    if (!name) return null;
    var sub = App.store.getState().categories.find(function (c) {
      return c.parentId === catId && c.name === name;
    });
    return sub ? sub.id : null;
  }

  // 分类：先用商户名匹配，再看全文，最后落到「其他」
  function guessCategory(raw, type, merchant) {
    var cats = parentCategories(type);
    var scope = [norm(merchant), norm(raw)];
    for (var s = 0; s < scope.length; s++) {
      var text = scope[s];
      if (!text) continue;
      for (var i = 0; i < MERCHANT_RULES.length; i++) {
        var rule = MERCHANT_RULES[i];
        var cat = cats.find(function (c) { return c.name === rule.cat; });
        if (!cat) continue;
        var hit = rule.words.some(function (w) {
          return text.toLowerCase().indexOf(w.toLowerCase()) >= 0;
        });
        if (!hit) continue;
        var subId = findSub(cat.id, rule.sub);
        if (!subId) {
          var sub = App.store.getState().categories.find(function (c) {
            return c.parentId === cat.id && text.indexOf(c.name) >= 0;
          });
          subId = sub ? sub.id : null;
        }
        return { categoryId: cat.id, subCategoryId: subId, by: s === 0 ? 'merchant' : 'keyword', label: rule.cat };
      }
    }
    // 直接命中分类名（用户自建分类也能用）
    for (var k = 0; k < cats.length; k++) {
      if (cats[k].name && raw.indexOf(cats[k].name) >= 0) {
        return { categoryId: cats[k].id, subCategoryId: null, by: 'category', label: cats[k].name };
      }
    }
    var other = cats.find(function (c) { return c.name === '其他'; });
    return { categoryId: other ? other.id : null, subCategoryId: null, by: 'fallback', label: other ? '其他' : '' };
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

  function accountMatchesBank(a, bank) {
    if (!bank) return false;
    var b = BANKS.find(function (x) { return x.name === bank; });
    var name = String(a.name || '');
    if (name.indexOf(bank) >= 0) return true;
    if (!b) return false;
    return b.alias.some(function (al) { return name.toLowerCase().indexOf(al.toLowerCase()) >= 0; });
  }

  // 账户识别：卡号后四位 → 银行名 → 兜底账户
  function resolveAccount(card, source) {
    var list = usableAccounts();
    if (card && card.tail) {
      var byTail = list.filter(function (a) { return String(a.cardTail || '') === String(card.tail); });
      if (byTail.length) {
        var pick = byTail.find(function (a) { return card.bank && accountMatchesBank(a, card.bank); }) || byTail[0];
        return { accountId: pick.id, by: 'cardTail', label: pick.name };
      }
    }
    if (card && card.bank) {
      var byBank = list.filter(function (a) { return accountMatchesBank(a, card.bank); });
      if (byBank.length) {
        var prefer = byBank;
        if (card.kind === 'credit') prefer = byBank.filter(function (a) { return /信用卡|贷记卡/.test(a.name); });
        else if (card.kind === 'debit') prefer = byBank.filter(function (a) { return /储蓄卡|借记卡/.test(a.name); });
        var chosen = (prefer.length ? prefer : byBank)[0];
        return { accountId: chosen.id, by: 'bank', label: chosen.name };
      }
    }
    var id = defaultAccount(source);
    var acc = App.store.accountById(id);
    return { accountId: id, by: 'default', label: acc ? acc.name : '' };
  }

  function parse(raw, opts) {
    raw = norm(raw);
    var source = detectSource(raw);
    var amount = parseAmount(raw);
    var type = parseType(raw);
    var merchant = parseMerchant(raw);
    var card = parseCard(raw);
    var cat = guessCategory(raw, type, merchant);
    var acc = (opts && opts.accountId)
      ? { accountId: opts.accountId, by: 'manual', label: (App.store.accountById(opts.accountId) || {}).name || '' }
      : resolveAccount(card, source);
    var at = opts && opts.at ? new Date(opts.at) : new Date();
    return {
      source: source,
      sourceName: SOURCE_NAMES[source],
      amount: amount,
      type: type,
      merchant: merchant,
      card: card,
      categoryId: cat.categoryId,
      subCategoryId: cat.subCategoryId,
      accountId: acc.accountId,
      match: {
        account: { by: acc.by, label: acc.label },
        category: { by: cat.by, label: cat.label }
      },
      date: (opts && opts.date) || App.util.dateStr(at),
      time: (opts && opts.time) || App.util.timeStr(at),
      confidence: amount > 0 ? (card && card.tail ? 0.95 : (merchant !== '未识别商户' ? 0.85 : 0.7)) : 0
    };
  }

  // 给界面用的一句话解释：为什么记到这个账户 / 这个分类
  function explainMatch(p) {
    var parts = [];
    if (p.card && p.card.tail) {
      parts.push('卡号尾号 ' + p.card.tail + (p.card.bank ? '（' + p.card.bank + '）' : ''));
    } else if (p.card && p.card.bank) {
      parts.push('按' + p.card.bank + '匹配');
    } else {
      parts.push('未带卡号，用兜底账户');
    }
    var byName = { cardTail: '按尾号匹配', bank: '按银行匹配', default: '兜底账户', manual: '手动指定' };
    parts.push(byName[(p.match || {}).account && p.match.account.by] || '');
    var catName = ((p.match || {}).category || {}).label;
    var byCat = { merchant: '按商户', keyword: '按关键词', category: '按分类名', fallback: '未匹配' };
    if (catName) parts.push(catName + '（' + (byCat[p.match.category.by] || '推断') + '）');
    return parts.filter(Boolean).join(' · ');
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

  function recentAuto(limit) {
    var ids = App.store.getVisibleLedgerIds();
    return App.store.getState().transactions.filter(function (t) {
      return t.source === 'auto' && ids.indexOf(t.ledgerId) >= 0;
    }).sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0); }).slice(0, limit || 5);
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

  App.autobook = { SOURCE_NAMES, BANKS, detectSource, parseAmount, parseType, parseMerchant, parseCard,
    parse, explainMatch, resolveAccount, guessCategory, fingerprint, pending, recentAuto,
    ingest, ingestAndConfirm, confirm, ignore, setAccount, setEnabled, setReview,
    requestPermission, bindNative, defaultAccount };

  App.pages = App.pages || {};
  App.pages.autobook = {
    openPanel: function () {
      var settings = App.store.getState().settings || {};
      var accs = usableAccounts();
      var drafts = pending();
      var recents = recentAuto(5);
      var withTail = accs.filter(function (a) { return a.cardTail; });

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
          '<div class="match-line">' + App.util.escapeHtml(explainMatch(d)) + '</div>' +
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

      var recentHtml = recents.length ? recents.map(function (t) {
        var cat = t.categoryId ? App.store.categoryById(t.categoryId) : null;
        return '<div class="auto-recent" data-tx="' + t.id + '">' +
          '<div><div>' + App.util.escapeHtml(t.note || '自动入账') + '</div>' +
          '<div class="tx-sub">' + App.util.escapeHtml(t.date) + ' · ' + App.util.escapeHtml(cat ? cat.name : '未分类') + '</div></div>' +
          '<div style="text-align:right"><div>' + (t.type === 'income' ? '+' : '-') +
            App.util.escapeHtml(App.util.fmtMoney(t.amount)) + '</div>' +
            '<button class="link-btn" data-edit="' + t.id + '">修改</button></div></div>';
      }).join('') : '<div class="empty">还没有自动入账的流水</div>';

      var tailHtml = withTail.length ? withTail.map(function (a) {
        return '<div class="row"><span>' + App.util.escapeHtml(a.name) + '</span>' +
          '<span class="muted">尾号 ' + App.util.escapeHtml(String(a.cardTail)) + '</span></div>';
      }).join('') : '<div class="tx-sub">还没有账户填写卡号后四位。到「账户 → 编辑」里补上，通知里带卡号时就能直接对上。</div>';

      var html =
        '<div class="card"><div class="row"><h3 style="margin:0">自动记账</h3>' +
          '<label class="switch-row"><input type="checkbox" id="ab-enabled"' + (settings.autoImportEnabled !== false ? ' checked' : '') + '> 开启</label></div>' +
          '<div class="tx-sub" style="margin-top:6px">微信/支付宝的支付通知会先变成草稿，确认后入账；入账后仍可在流水里改。</div>' +
          '<label class="switch-row" style="margin-top:8px"><input type="checkbox" id="ab-review"' +
            (settings.autoImportReview !== false ? ' checked' : '') + '> 先确认再入账（关闭则识别后直接入账）</label>' +
          '<button class="btn-ghost" id="ab-perm" style="width:100%;margin-top:10px">申请通知权限（APK）</button></div>' +
        '<div class="card"><h3>账户识别</h3>' +
          '<div class="tx-sub">每一笔按通知里的信息自动判断，不用手工指定：先按卡号后四位匹配账户，其次按银行名匹配，最后才用下面的兜底账户。</div>' +
          '<div class="group-title" style="margin-top:10px">已配置卡号的账户</div>' + tailHtml +
          '<div class="group-title" style="margin-top:12px">兜底账户</div>' +
          '<label class="field"><span>微信支付</span><select id="ab-wechat">' + accountOptions((settings.autoImportAccounts || {}).wechat) + '</select></label>' +
          '<label class="field"><span>支付宝</span><select id="ab-alipay">' + accountOptions((settings.autoImportAccounts || {}).alipay) + '</select></label>' +
          '<div class="tx-sub">通知里没有卡号信息时，才用兜底账户。</div></div>' +
        '<div class="card"><h3>模拟一条通知</h3>' +
          '<div class="tx-sub">浏览器版没有通知权限，可以先粘贴一条通知验证识别；APK 会直接接收系统通知。</div>' +
          '<label class="field" style="margin-top:8px"><span>通知内容</span><textarea id="ab-raw" rows="3" placeholder="微信支付 ￥6.90 收款方：拼多多 使用工商银行信用卡(0001)支付"></textarea></label>' +
          '<button class="btn-primary" id="ab-ingest" style="width:100%">识别为草稿</button>' +
          '<div id="ab-preview" class="match-line" style="display:none;margin-top:8px"></div></div>' +
        '<div class="card"><h3>待确认草稿 <span class="muted">' + drafts.length + '</span></h3>' + draftHtml + '</div>' +
        '<div class="card"><h3>最近自动入账 <span class="muted">可修改</span></h3>' + recentHtml + '</div>';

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
        // 粘贴后先显示识别结果，确认前就能看出账户/分类对不对
        var rawInput = body.querySelector('#ab-raw');
        rawInput.oninput = function () {
          var raw = rawInput.value.trim();
          var preview = body.querySelector('#ab-preview');
          if (!raw) { preview.style.display = 'none'; return; }
          var p = parse(raw);
          preview.style.display = 'block';
          preview.textContent = p.amount ? explainMatch(p) : '还没识别到金额';
        };
        body.querySelector('#ab-ingest').onclick = function () {
          var raw = rawInput.value.trim();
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
        body.querySelectorAll('[data-edit]').forEach(function (btn) {
          btn.onclick = function () {
            var id = btn.getAttribute('data-edit');
            mask.remove();
            App.pages.record.openEdit(id);
          };
        });
      });
    }
  };
})(window.App = window.App || {});
