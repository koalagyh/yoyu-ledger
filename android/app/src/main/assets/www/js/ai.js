(function (App) {
  'use strict';

  var WORDS = {
    '餐饮': ['餐', '饭', '午餐', '晚餐', '早餐', '外卖', '咖啡', '奶茶', '火锅', '烧烤', '瑞幸', '星巴克', '美团', '饿了么'],
    '交通': ['打车', '滴滴', '高德', '地铁', '公交', '加油', '停车', '铁路', '12306', '机票'],
    '购物': ['淘宝', '天猫', '京东', '拼多多', '超市', '便利店', '购物', '买'],
    '居住': ['房租', '物业', '水费', '电费', '燃气', '维修'],
    '娱乐': ['电影', '游戏', '视频', '旅行', '酒店', '门票', '健身'],
    '医疗': ['医院', '药', '诊所', '体检', '挂号'],
    '教育': ['学费', '课程', '书', '培训', '考试'],
    '通讯': ['话费', '流量', '宽带', '会员', '充值'],
    '人情': ['红包', '礼物', '请客', '随礼'],
    '工资': ['工资', '薪资', '月薪', '代发'],
    '奖金': ['奖金', '年终奖', '绩效'],
    '投资': ['利息', '分红', '基金', '理财'],
    '兼职': ['兼职', '稿费', '副业']
  };

  function norm(s) { return String(s == null ? '' : s).trim(); }

  function parseAmount(text) {
    var patterns = [
      /(?:¥|￥|RMB|CNY)\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/i,
      /([0-9][0-9,]*(?:\.[0-9]{1,2})?)\s*(?:元|块)/,
      /(?:金额|花了|付了|收入|支出|消费|工资|奖金|收到|赚了)\s*[:：]?\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/
    ];
    for (var i = 0; i < patterns.length; i++) {
      var m = text.match(patterns[i]);
      if (m) {
        var cents = App.util.toCents(String(m[1]).replace(/,/g, ''));
        if (cents > 0) return cents;
      }
    }
    return 0;
  }

  function parseType(text) {
    if (/收入|工资|奖金|收到|到账|报销|退款|利息|分红|卖了|赚了/.test(text)) return 'income';
    return 'expense';
  }

  function parseDate(text) {
    var today = new Date();
    if (/大前天/.test(text)) return App.util.addDays(App.util.dateStr(today), -3);
    if (/前天/.test(text)) return App.util.addDays(App.util.dateStr(today), -2);
    if (/昨天|昨日/.test(text)) return App.util.addDays(App.util.dateStr(today), -1);
    if (/今天|今日/.test(text)) return App.util.dateStr(today);
    var m = text.match(/(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
    if (m) return m[1] + '-' + App.util.pad(+m[2]) + '-' + App.util.pad(+m[3]);
    m = text.match(/(\d{1,2})\s*月\s*(\d{1,2})\s*[日号]/);
    if (m) return today.getFullYear() + '-' + App.util.pad(+m[1]) + '-' + App.util.pad(+m[2]);
    return App.util.dateStr(today);
  }

  function accounts() {
    var ids = App.store.getVisibleLedgerIds();
    return App.store.getState().accounts.filter(function (a) {
      return ids.indexOf(a.ledgerId) >= 0 && !a.archived && a.type !== 'loan';
    });
  }

  function parseAccount(text) {
    var list = accounts().slice().sort(function (a, b) { return b.name.length - a.name.length; });
    var hit = list.find(function (a) { return text.indexOf(a.name) >= 0; });
    if (hit) return hit.id;
    var ewallet = list.find(function (a) { return a.type === 'ewallet'; });
    return (ewallet || list[0] || {}).id || null;
  }

  function parseCategory(text, type) {
    var cats = App.store.getState().categories.filter(function (c) {
      return c.kind === type && !c.parentId && App.store.getVisibleLedgerIds().indexOf(c.ledgerId) >= 0;
    });
    var names = Object.keys(WORDS);
    for (var i = 0; i < names.length; i++) {
      var cat = cats.find(function (c) { return c.name === names[i]; });
      if (!cat) continue;
      if (!WORDS[names[i]].some(function (w) { return text.indexOf(w) >= 0; })) continue;
      var sub = App.store.getState().categories.find(function (c) {
        return c.parentId === cat.id && text.indexOf(c.name) >= 0;
      });
      return { categoryId: cat.id, subCategoryId: sub ? sub.id : null };
    }
    var other = cats.find(function (c) { return c.name === '其他'; });
    return { categoryId: other ? other.id : null, subCategoryId: null };
  }

  function parse(text, opts) {
    text = norm(text);
    if (!text) return { error: '请输入要记的内容' };
    var amount = parseAmount(text);
    if (!(amount > 0)) return { error: '没有识别到金额，例如「午餐 38 元」' };
    var type = parseType(text);
    var cat = parseCategory(text, type);
    return {
      raw: text, type: type, amount: amount,
      accountId: (opts && opts.accountId) || parseAccount(text),
      categoryId: cat.categoryId, subCategoryId: cat.subCategoryId,
      date: parseDate(text), note: text.slice(0, 60),
      confidence: cat.categoryId ? 0.85 : 0.65
    };
  }

  function summary(p) {
    var acc = App.store.accountById(p.accountId);
    var cat = App.store.categoryById(p.categoryId);
    return [
      p.type === 'income' ? '收入' : '支出',
      App.util.fmtMoney(p.amount),
      cat ? cat.name : '未分类',
      acc ? acc.name : '未选账户',
      p.date
    ].join(' · ');
  }

  function openSheet(cb, initialText) {
    App.ui.sheet('AI 记账',
      '<div class="tx-sub">用一句话说清楚，例如「昨天午餐 38 元 微信零钱」「工资 10000 到银行卡」。识别结果会填进记账页，仍可修改。</div>' +
      '<label class="field" style="margin-top:10px"><span>要记的内容</span>' +
        '<textarea id="ai-text" rows="3" placeholder="午餐 38 元 微信零钱">' + App.util.escapeHtml(initialText || '') + '</textarea></label>' +
      '<button class="btn-primary" id="ai-parse" style="width:100%">识别</button>' +
      '<div id="ai-preview" style="margin-top:12px"></div>',
      function (body, mask) {
        var parsed = null;
        function render() {
          if (!parsed) return;
          body.querySelector('#ai-preview').innerHTML =
            '<div class="card" style="margin:0"><div class="row"><span class="muted">识别结果</span>' +
              '<span class="' + (parsed.type === 'income' ? 'income' : 'expense') + '">' + summary(parsed) + '</span></div>' +
              '<div class="tx-sub" style="margin-top:6px">填进记账页后可以改金额、分类、账户和日期。</div>' +
              '<button class="btn-primary" id="ai-fill" style="width:100%;margin-top:10px">填入记账</button></div>';
          body.querySelector('#ai-fill').onclick = function () {
            mask.remove();
            cb(parsed);
          };
        }
        body.querySelector('#ai-parse').onclick = function () {
          var p = parse(body.querySelector('#ai-text').value);
          if (p.error) { parsed = null; body.querySelector('#ai-preview').innerHTML = ''; return App.ui.toast(p.error, 'error'); }
          parsed = p;
          render();
        };
      });
  }

  App.ai = { parse, parseAmount, parseType, parseDate, parseAccount, parseCategory, summary, openSheet };
})(window.App = window.App || {});
