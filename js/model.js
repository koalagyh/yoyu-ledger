(function (App) {
  'use strict';

  var ACCOUNT_TYPES = [
    { id: 'cash', name: '现金' },
    { id: 'bank', name: '银行卡' },
    { id: 'ewallet', name: '电子钱包' },
    { id: 'investment', name: '投资' },
    { id: 'liability', name: '负债' },
    { id: 'loan', name: '借款' }
  ];

  var DEFAULT_CATEGORIES = {
    expense: {
      '餐饮': ['早餐', '午餐', '晚餐', '外卖', '聚餐'],
      '交通': ['公交地铁', '打车', '加油', '停车'],
      '购物': ['日用品', '服饰', '数码', '家居'],
      '居住': ['房租', '水电', '物业', '维修'],
      '娱乐': ['电影', '游戏', '旅行', '运动'],
      '医疗': ['门诊', '药品', '体检'],
      '教育': ['学费', '书籍', '课程'],
      '通讯': ['话费', '宽带', '会员'],
      '人情': ['红包', '礼物', '请客'],
      '其他': ['杂项']
    },
    income: {
      '工资': ['月薪', '加班费', '补贴'],
      '奖金': ['年终奖', '绩效', '抽奖'],
      '投资': ['利息', '分红', '基金'],
      '兼职': ['副业', '稿费'],
      '红包': ['收红包', '发红包'],
      '其他': ['杂项']
    }
  };

  var DEFAULT_RATES = [
    { currency: 'CNY', rateToCNY: 1 },
    { currency: 'USD', rateToCNY: 7.2 },
    { currency: 'EUR', rateToCNY: 7.8 },
    { currency: 'HKD', rateToCNY: 0.92 },
    { currency: 'JPY', rateToCNY: 0.048 }
  ];

  function createDefaultLedger() {
    return { id: App.util.uid(), name: '我的账本', source: 'self', createdAt: Date.now() };
  }

  function createDefaultAccounts(ledgerId) {
    return [
      { id: App.util.uid(), ledgerId, name: '现金', type: 'cash', currency: 'CNY', balance: 0, sort: 0, archived: false, createdAt: Date.now() },
      { id: App.util.uid(), ledgerId, name: '银行卡', type: 'bank', currency: 'CNY', balance: 0, sort: 1, archived: false, createdAt: Date.now() },
      { id: App.util.uid(), ledgerId, name: '电子钱包', type: 'ewallet', currency: 'CNY', balance: 0, sort: 2, archived: false, createdAt: Date.now() }
    ];
  }

  function createDefaultCategories(ledgerId) {
    var list = [];
    var sort = 0;
    ['expense', 'income'].forEach(function (kind) {
      var groups = DEFAULT_CATEGORIES[kind];
      Object.keys(groups).forEach(function (name) {
        var parentId = App.util.uid();
        list.push({ id: parentId, ledgerId, kind, parentId: null, name, icon: '', sort: sort++, builtin: true });
        groups[name].forEach(function (sub) {
          list.push({ id: App.util.uid(), ledgerId, kind, parentId, name: sub, icon: '', sort: sort++, builtin: true });
        });
      });
    });
    return list;
  }

  function createDefaultRates() {
    return DEFAULT_RATES.map(function (r) {
      return { id: 'rate-' + r.currency, currency: r.currency, rateToCNY: r.rateToCNY, builtin: true, updatedAt: Date.now() };
    });
  }

  function createDefaultSettings(ledgerId) {
    return { id: 'settings', activeLedgerId: ledgerId, viewMode: 'split', baseCurrency: 'CNY',
      lastOpenedDate: App.util.dateStr(),
      selectedLedgerIds: [ledgerId],
      accountTypes: ACCOUNT_TYPES.map(function (t) { return { id: t.id, name: t.name }; }),
      liabilitySignV2: true,
      // 第二版：支付通知自动记账（微信/支付宝各映射一个资金账户）
      autoImportEnabled: true,
      autoImportReview: true,
      autoImportAccounts: {} };
  }

  App.model = {
    ACCOUNT_TYPES, DEFAULT_CATEGORIES,
    createDefaultLedger, createDefaultAccounts, createDefaultCategories, createDefaultRates, createDefaultSettings
  };
})(window.App = window.App || {});
