(function (App) {
  'use strict';
  App.pages = App.pages || {};

  var draft = null;
  var editingId = null;
  var currentSheet = null;
  var currentBody = null;
  var currentSync = null;
  var saving = false;
  var catDelMode = false;
  var catExpanded = false;
  var aiSuggest = null;
  var noteFocused = false;
  // 内置数字键盘（支持加减乘除），显示的是「元」字符串，存草稿时再换算成分
  var calc = { text: '0', acc: 0, op: null, waiting: false };

  var CAT_ICON = {
    '日常': '日', '餐饮': '餐', '交通': '行', '住宿': '宿', '居住': '住', '门票': '票',
    '通讯': '讯', '购物': '购', '酒水': '酒', '娱乐': '乐', '医疗': '医', '招待': '待',
    '礼品': '礼', '装修': '装', '赠予': '赠', '工资': '薪', '奖金': '奖', '投资': '投',
    '兼职': '兼', '其他': '其'
  };
  function catIcon(c, i) {
    return CAT_ICON[c.name] || (c.name || '账').slice(0, 1);
  }
  function catColor(i) { return 'var(--viz-series-' + ((i % 9) + 1) + ')'; }

  function resetCalcFromDraft() {
    calc = {
      text: draft && draft.amount ? App.util.toYuan(draft.amount).toFixed(2) : '0',
      acc: 0, op: null, waiting: false
    };
  }

  function calcResult(a, b, op) {
    if (op === '+') return a + b;
    if (op === '-') return a - b;
    if (op === '*') return a * b;
    if (op === '/') return b === 0 ? a : a / b;
    return b;
  }

  function calcApply(container, key) {
    var inp = container.querySelector('#f-amount');
    if (key === 'ac') {
      calc = { text: '0', acc: 0, op: null, waiting: false };
    } else if (key === 'back') {
      calc.text = calc.text.length > 1 ? calc.text.slice(0, -1) : '0';
      calc.waiting = false;
    } else if (key === '.') {
      if (calc.waiting) calc.text = '0.';
      else if (calc.text.indexOf('.') < 0) calc.text += '.';
      calc.waiting = false;
    } else if (/[0-9]/.test(key)) {
      if (calc.waiting || calc.text === '0') calc.text = key;
      else calc.text += key;
      calc.waiting = false;
    } else if (['+', '-', '*', '/'].indexOf(key) >= 0) {
      var cur = Number(calc.text) || 0;
      if (calc.op && !calc.waiting) calc.acc = calcResult(calc.acc, cur, calc.op);
      else if (!calc.op) calc.acc = cur;
      calc.op = key;
      calc.text = String(Math.round(calc.acc * 100) / 100);
      calc.waiting = true;
    }
    if (inp) inp.value = calc.text;
  }

  function emptyDraft() {
    return {
      type: 'expense', amount: 0, categoryId: null, subCategoryId: null,
      accountId: null, toAccountId: null, date: App.util.dateStr(), time: App.util.timeStr(),
      note: '', loanDirection: 'lend', counterparty: '', loanStatus: 'open',
      photo: null, recurring: null, fromRate: 1, toRate: 1
    };
  }

  function accounts() {
    return App.store.getState().accounts.filter(function (a) {
      // 借款账户只是借款流水的镜像，不能当资金账户记支出/收入
      return App.store.getVisibleLedgerIds().indexOf(a.ledgerId) >= 0 && !a.archived && a.type !== 'loan';
    });
  }

  function majors(kind) {
    return App.store.getState().categories.filter(function (c) {
      return c.kind === kind && !c.parentId && App.store.getVisibleLedgerIds().indexOf(c.ledgerId) >= 0;
    }).sort(function (a, b) { return a.sort - b.sort; });
  }

  function subs(parentId) {
    return App.store.getState().categories.filter(function (c) { return c.parentId === parentId; })
      .sort(function (a, b) { return a.sort - b.sort; });
  }

  // 最近用过的账户排前面，其余按 sort
  function orderedAccounts() {
    var list = accounts();
    var settings = App.store.getState().settings || {};
    var recent = settings.recentAccountIds || [];
    return list.slice().sort(function (a, b) {
      var ia = recent.indexOf(a.id), ib = recent.indexOf(b.id);
      if (ia >= 0 || ib >= 0) {
        if (ia < 0) return 1;
        if (ib < 0) return -1;
        return ia - ib;
      }
      return (a.sort || 0) - (b.sort || 0);
    });
  }

  // 账户平铺选择（手机端下拉列表太小，改成卡片网格）
  function accountTiles(label, selectedId, field) {
    var list = orderedAccounts();
    var hint = (App.store.getState().settings || {}).recentAccountIds ? ' <span class="muted">最近使用在前</span>' : '';
    return '<div class="sec-label"><span>' + label + hint + '</span></div><div class="acc-pick" data-field="' + field + '">' +
      list.map(function (a) {
        var neg = Number(a.balance) < 0;
        return '<button class="acc-tile' + (a.id === selectedId ? ' active' : '') + '" data-pick="' + a.id + '">' +
          '<span class="acc-tile-name">' + App.util.escapeHtml(a.name) + '</span>' +
          '<span class="acc-tile-bal' + (neg ? ' expense' : '') + '">' + App.util.fmtMoney(a.balance, { currency: a.currency }) + '</span>' +
          '</button>';
      }).join('') + '</div>';
  }

  function clearSheet() {
    currentSheet = null; currentBody = null; currentSync = null;
    document.body.classList.remove('rec-open');
  }

  function openSheet(editId, overrides) {
    if (currentSheet && currentSheet.parentNode) currentSheet.remove();
    clearSheet();
    saving = false;
    editingId = editId || null;
    catDelMode = false;
    catExpanded = false;
    aiSuggest = null;
    noteFocused = false;
    if (editId) {
      var t = App.store.getState().transactions.find(function (x) { return x.id === editId; });
      draft = Object.assign(emptyDraft(), {}, t);
    } else {
      draft = emptyDraft();
      // 从首页日历选中日带过来的 date 优先，否则 emptyDraft 的今天
      if (overrides && overrides.date) draft.date = overrides.date;
      // 默认账户用上一次记账用的那个（recentAccountIds 最前），没有则从常用账户里取
      var accs = orderedAccounts();
      draft.accountId = accs.length ? accs[0].id : null;
      draft.toAccountId = accs.length > 1 ? accs[1].id : null;
    }
    resetCalcFromDraft();
    currentSheet = App.ui.sheet(editId ? '编辑流水' : '记一笔', '<div id="record-body"></div>', function (body) {
      renderBody(body);
    }, function () {
      // 点 X / 点遮罩退出时，已经填好的这一笔直接保存，不用再点「保存」
      if (currentSync && currentBody) currentSync();
      if (!canAutoSave()) {
        clearSheet();
        // 从加号进来的，关掉弹层就回首页日历流水，不能留一张空白页
        if (App.router.current() === 'add') App.router.go('home');
        return;
      }
      save('auto');
    });
    if (currentSheet) currentSheet.classList.add('rec-sheet-mask');
    document.body.classList.add('rec-open');
    var sheetBody = currentSheet && currentSheet.querySelector('.sheet-body');
    if (sheetBody) sheetBody.classList.add('rec-sheet-body');
  }

  // 从加号新记一笔：回首页并定位到那天的流水。
  // 从别的页面点开已有流水编辑：留在原来的列表页，只刷新当前路由，不跳首页。
  function backAfterSave(dateStr) {
    var tab = App.router.current ? App.router.current() : 'home';
    if (tab === 'add') return App.router.go('home', dateStr ? { date: dateStr } : {});
    App.router.go(tab, App.router.currentParams ? App.router.currentParams() : {});
  }

  // 点 X 退出就该把这笔留下：只要填了金额（或选了「已结清」）就算数，
  // 没选分类/账户由保存时补默认值，不再因为「不完整」把用户填的东西丢掉
  function canAutoSave() {
    var d = draft;
    if (!d) return false;
    if (d.type === 'loan' && d.loanAction === 'settled') return true;
    return Number(d.amount) > 0;
  }

  function renderBody(body) {
    var d = draft;
    var typeTabs = ['expense', 'income', 'transfer', 'loan'].map(function (t) {
      var names = { expense: '支出', income: '收入', transfer: '转账', loan: '借款' };
      return '<button class="rec-tab' + (d.type === t ? ' active' : '') + '" data-type="' + t + '">' + names[t] + '</button>';
    }).join('');

    // 上半滚动区 + 底部固定输入区，都是 sheet-body 的直接子元素，flex 才能正确收缩
    body.innerHTML = '<div class="rec-scroll">' +
      '<div class="rec-tabs">' + typeTabs + '</div>' +
      '<div id="rec-fields-top"></div></div>' +
      '<div class="rec-entry" id="rec-fields-bottom"></div>';

    body.querySelectorAll('[data-type]').forEach(function (btn) {
      btn.onclick = function () {
        d.type = btn.getAttribute('data-type');
        d.categoryId = null; d.subCategoryId = null;
        renderBody(body);
      };
    });
    renderFields(body);
  }

  function renderFields(container) {
    var d = draft;
    var hTop = '';
    var hBottom = '';

    if (d.type === 'expense' || d.type === 'income') {
      var kind = d.type;
      var majorList = majors(kind);
      var shown = catExpanded ? majorList : majorList.slice(0, 8);
      hTop += '<div class="sec-label"><span>选择分类</span>' +
        '<button class="icon-btn' + (catDelMode ? ' active' : '') + '" id="cat-del-mode" title="删除分类">' + (catDelMode ? '完成' : '−') + '</button></div>';
      if (aiSuggest && !d.categoryId && !catDelMode) {
        var sg = App.store.categoryById(aiSuggest.categoryId);
        hTop += '<button class="rec-ai-suggest" data-ai-cat="1">AI 建议：' +
          App.util.escapeHtml((sg && sg.name) || '未分类') + ' · 点击采用</button>';
      }
      hTop += '<div class="cat-grid">' + shown.map(function (c, i) {
        return '<button class="cat-item' + (d.categoryId === c.id ? ' active' : '') + '" data-cat="' + c.id + '">' +
          '<span class="cat-icon" data-icon="' + App.util.escapeHtml(catIcon(c, i)) + '" style="background:' + catColor(i) + '"></span>' +
          '<span class="cat-label">' + App.util.escapeHtml(c.name) + '</span>' +
          (catDelMode ? '<span class="cat-x" data-delcat="' + c.id + '">×</span>' : '') + '</button>';
      }).join('') + (catDelMode ? '' : '<button class="cat-item cat-add" data-addcat="1" title="新增大分类">+</button>') + '</div>';
      if (majorList.length > 8 && !catDelMode) {
        hTop += '<button class="cat-more" id="cat-more">' + (catExpanded ? '收起分类' : '展开全部分类') + '</button>';
      }
      if (d.categoryId) {
        hTop += '<div class="sec-label">小分类</div><div class="sub-grid">' + subs(d.categoryId).map(function (s) {
          return '<button class="sub-item' + (d.subCategoryId === s.id ? ' active' : '') + '" data-sub="' + s.id + '">' +
            App.util.escapeHtml(s.name) +
            (catDelMode ? '<span class="cat-x" data-delsub="' + s.id + '">×</span>' : '') + '</button>';
        }).join('') + (catDelMode ? '' : '<button class="sub-item sub-add" data-addsubcat="1" title="新增小分类">+</button>') + '</div>';
      }
    }

    if (d.type === 'transfer') {
      var fromName = (App.store.accountById(d.accountId) || {}).name || '未选择';
      var toName = (App.store.accountById(d.toAccountId) || {}).name || '未选择';
      hBottom += '<button class="rec-account-row" data-picker="accountId">' +
        '<span>选择转出账户</span><span class="rec-account-value">' + App.util.escapeHtml(fromName) + ' ›</span></button>' +
        '<button class="rec-account-row" data-picker="toAccountId">' +
        '<span>选择转入账户</span><span class="rec-account-value">' + App.util.escapeHtml(toName) + ' ›</span></button>';
      hTop += '<label class="field"><span>转出人</span><input id="f-from-party" value="' +
        App.util.escapeHtml(d.fromParty || '') + '" placeholder="选填"></label>' +
        '<label class="field"><span>转入人</span><input id="f-to-party" value="' +
        App.util.escapeHtml(d.toParty || '') + '" placeholder="选填"></label>';
    } else if (d.type === 'loan') {
      hTop += '<div class="sec-label">方向</div><div class="seg">' +
        '<button class="' + (d.loanDirection === 'lend' ? 'active' : '') + '" data-dir="lend">借出去（别人欠我）</button>' +
        '<button class="' + (d.loanDirection === 'borrow' ? 'active' : '') + '" data-dir="borrow">借进来（我欠别人）</button></div>';
      hTop += '<label class="field"><span>对方姓名</span><input id="f-party" value="' + App.util.escapeHtml(d.counterparty) + '" placeholder="例如：哥哥"></label>';
      var loanAccs = App.loans ? App.loans.loanAccounts() : [];
      if (loanAccs.length) {
        hTop += '<div class="sec-label"><span>对方借款账户 <span class="muted">点选可带入姓名</span></span></div>' +
          '<div class="acc-pick loan-pick" data-field="loanAccountId">' + loanAccs.map(function (a) {
            var bal = Number(a.balance || 0);
            return '<button class="acc-tile' + (d.loanAccountId === a.id ? ' active' : '') + '" data-pick="' + a.id + '">' +
              '<span class="acc-tile-name">' + App.util.escapeHtml(a.name) + '</span>' +
              '<span class="acc-tile-bal' + (bal < 0 ? ' expense' : '') + '">未结清 ' + App.util.fmtMoney(Math.abs(bal)) + (bal < 0 ? '（我欠）' : '（欠我）') + '</span>' +
              '</button>';
          }).join('') + '</div>';
      }
      hTop += '<div class="tx-sub" style="margin:-2px 0 10px">填写对方姓名保存后，会自动生成「姓名借款账户」；同一个人的借款都归到这一个账户里。</div>';
      hTop += accountTiles('资金账户', d.accountId, 'accountId');
      var action = d.loanAction || (d.loanStatus === 'settled' ? 'settled' : 'open');
      hTop += '<label class="field"><span>状态</span><select id="f-loan-status">' +
        '<option value="open"' + (action === 'open' ? ' selected' : '') + '>未结清（本次借出）</option>' +
        '<option value="partial"' + (action === 'partial' ? ' selected' : '') + '>部分结算（本次还款）</option>' +
        '<option value="settled"' + (action === 'settled' ? ' selected' : '') + '>已结清（全部还款，不用填金额）</option>' +
        '</select></label>' +
        '<div class="tx-sub" style="margin:-4px 0 10px">借出＝本次借的钱；部分结算＝本次还的钱；已结清＝剩余一次还清。</div>';
    }

    if (d.type === 'expense' || d.type === 'income') {
      var accName = (App.store.accountById(d.accountId) || {}).name || '未选择';
      hBottom += '<button class="rec-account-row" data-picker="accountId">' +
        '<span>' + (d.type === 'expense' ? '支出账户' : '收入账户') + '</span>' +
        '<span class="rec-account-value">' + App.util.escapeHtml(accName) + ' ›</span></button>';
    }
    hBottom += '<div class="rec-amount-row">' +
      '<span class="rec-cur">CNY</span>' +
      '<input id="f-amount" type="text" inputmode="decimal" value="' + App.util.escapeHtml(calc.text) + '" placeholder="0.00">' +
      '<label class="rec-date-chip">今天 <input id="f-date" type="date" value="' + d.date + '"></label></div>';
    hTop += '<label class="field rec-note"><span>备注</span><input id="f-note" value="' +
      App.util.escapeHtml(d.note) + '" placeholder="选填"></label>';
    hTop += '<div class="rec-tools">' +
      '<button id="f-ai">AI 记账</button><button id="f-photo">拍照 / OCR</button>' +
      '<button id="f-recurring">' + (d.recurring ? '周期：' + App.util.escapeHtml(recurringLabel(d.recurring)) : '设置周期入账') + '</button></div>';
    if (d.photo) hTop += '<div class="photo-preview">已附加凭证图片</div>';

    var keys = [
      ['7', '7'], ['8', '8'], ['9', '9'], ['⌫', 'back'],
      ['4', '4'], ['5', '5'], ['6', '6'], ['+', '+'],
      ['1', '1'], ['2', '2'], ['3', '3'], ['−', '-'],
      ['AC', 'ac'], ['0', '0'], ['.', '.'], ['×', '*'],
      ['÷', '/'], ['完成', 'done']
    ];
    hBottom += '<div class="rec-keypad">' + keys.map(function (k) {
      return '<button class="rec-key' + (k[1] === 'done' ? ' done' : '') + '" data-key="' + k[1] + '">' + k[0] + '</button>';
    }).join('') + '</div>';
    hBottom += '<div class="rec-footer"><div class="tx-sub" style="text-align:center">点「完成」或右上角 × 退出即自动保存</div></div>';

    // container 是 sheet-body：上半滚动区与底部输入区在 renderBody 里已建好
    var top = container.querySelector('#rec-fields-top');
    var bottom = container.querySelector('#rec-fields-bottom');
    if (top) top.innerHTML = hTop;
    if (bottom) {
      bottom.className = 'rec-entry' + (noteFocused ? ' note-mode' : '');
      bottom.innerHTML = hBottom;
    }
    bindFields(container);
  }

  function recurringLabel(r) {
    if (!r) return '';
    if (r.ruleType === 'monthly-day') return '每月 ' + r.daysOfMonth.join('/') + ' 号';
    if (r.ruleType === 'weekly') return '每周';
    if (r.ruleType === 'interval') return '每 ' + r.intervalDays + ' 天';
    return '周期';
  }

  // AI 解析结果填进当前记账草稿，再渲染一次让类型/分类/账户同步
  function applyAiToSheet(p, body) {
    if (!draft || !p) return;
    draft.type = p.type;
    draft.amount = p.amount;
    draft.accountId = p.accountId || draft.accountId;
    draft.categoryId = p.categoryId || null;
    draft.subCategoryId = p.subCategoryId || null;
    draft.date = p.date || draft.date;
    draft.note = p.note || draft.note;
    resetCalcFromDraft();
    if (body) renderBody(body);
  }

  // 账户选择弹层：搜索 + 最近使用在前，选中后回填草稿
  function openAccountPicker(field, container) {
    var list = orderedAccounts();
    function rowHtml(a) {
      return '<button class="acc-pick-row' + (draft[field] === a.id ? ' active' : '') + '" data-pick-account="' + a.id + '">' +
        '<span class="acc-icon" data-icon="' + (a.type === 'bank' ? '银' : (a.type === 'ewallet' ? '包' : '¥')) + '"></span>' +
        '<span class="acc-pick-info"><span>' + App.util.escapeHtml(a.name) + '</span>' +
        '<span class="tx-sub">' + a.currency + (a.cardTail ? ' · 尾号 ' + a.cardTail : '') + '</span></span>' +
        '<span class="acc-pick-bal' + (Number(a.balance) < 0 ? ' expense' : '') + '">' +
          App.util.fmtMoney(a.balance, { currency: a.currency }) + '</span></button>';
    }
    var html = '<div class="acc-picker">' +
      '<input id="acc-search" placeholder="搜索账户名称">' +
      '<button class="acc-pick-row none" data-pick-account="">不选择账户</button>' +
      '<div class="acc-pick-list">' + list.map(rowHtml).join('') + '</div></div>';
    var mask = App.ui.sheet(field === 'toAccountId' ? '选择转入账户' : '选择账户', html, function (body, m) {
      function filter() {
        var q = body.querySelector('#acc-search').value.trim().toLowerCase();
        body.querySelectorAll('.acc-pick-row[data-pick-account]').forEach(function (row) {
          if (row.classList.contains('none')) return;
          var a = App.store.accountById(row.getAttribute('data-pick-account'));
          row.style.display = !q || (a && a.name.toLowerCase().indexOf(q) >= 0) ? '' : 'none';
        });
      }
      body.querySelector('#acc-search').oninput = filter;
      body.querySelectorAll('[data-pick-account]').forEach(function (row) {
        row.onclick = function () {
          syncDraftFrom(container);
          draft[field] = row.getAttribute('data-pick-account') || null;
          m.remove();
          renderFields(container);
        };
      });
    });
    return mask;
  }

  function syncDraftFrom(container) {
    var amountEl = container.querySelector('#f-amount');
    if (amountEl) {
      draft.amount = App.util.toCents(amountEl.value);
      calc.text = amountEl.value || '0';
    }
    var dateEl = container.querySelector('#f-date');
    if (dateEl) draft.date = dateEl.value;
    var noteEl = container.querySelector('#f-note');
    if (noteEl) draft.note = noteEl.value;
    var fromParty = container.querySelector('#f-from-party');
    if (fromParty) draft.fromParty = fromParty.value;
    var toParty = container.querySelector('#f-to-party');
    if (toParty) draft.toParty = toParty.value;
  }

  function bindFields(container) {
    var d = draft;
    currentBody = container;
    currentSync = sync;
    container.querySelectorAll('[data-cat]').forEach(function (b) {
      b.onclick = function () {
        d.categoryId = b.getAttribute('data-cat'); d.subCategoryId = null; aiSuggest = null; renderFields(container);
      };
    });
    var suggestBtn = container.querySelector('[data-ai-cat]');
    if (suggestBtn) suggestBtn.onclick = function () {
      d.categoryId = aiSuggest.categoryId;
      d.subCategoryId = aiSuggest.subCategoryId || null;
      aiSuggest = null;
      renderFields(container);
    };
    var moreBtn = container.querySelector('#cat-more');
    if (moreBtn) moreBtn.onclick = function () { catExpanded = !catExpanded; renderFields(container); };
    container.querySelectorAll('[data-picker]').forEach(function (b) {
      b.onclick = function () { openAccountPicker(b.getAttribute('data-picker'), container); };
    });
    container.querySelectorAll('[data-key]').forEach(function (b) {
      b.onclick = function () {
        var key = b.getAttribute('data-key');
        if (key === 'done') {
          // 还挂着一个运算符时，先把 7+8 这类算式算出结果再保存
          if (calc.op && !calc.waiting) {
            calc.acc = calcResult(calc.acc, Number(calc.text) || 0, calc.op);
            calc.text = String(Math.round(calc.acc * 100) / 100);
            calc.op = null;
            calc.waiting = false;
            var amountInput = container.querySelector('#f-amount');
            if (amountInput) amountInput.value = calc.text;
          }
          sync();
          if (!canAutoSave()) return App.ui.toast('请输入金额', 'error');
          save('done');
          return;
        }
        calcApply(container, key);
      };
    });
    var entry = container.querySelector('.rec-entry');
    var amountEl = container.querySelector('#f-amount');
    if (amountEl) {
      amountEl.onfocus = function () {
        noteFocused = false;
        if (entry) entry.classList.remove('note-mode');
      };
      amountEl.oninput = function () {
        calc.text = amountEl.value || '0';
        calc.acc = 0; calc.op = null; calc.waiting = false;
      };
    }
    var noteEl = container.querySelector('#f-note');
    if (noteEl) {
      noteEl.onfocus = function () {
        noteFocused = true;
        if (entry) entry.classList.add('note-mode');
      };
      noteEl.onblur = function () {
        noteFocused = false;
        if (entry) entry.classList.remove('note-mode');
      };
    }
    if (noteEl) noteEl.oninput = function () {
      d.note = noteEl.value;
      // 根据备注里的关键词，用本地 AI 词典给出分类图标建议；不擅自改分类，等用户点一下
      if (!d.categoryId && App.ai && App.ai.parseCategory) {
        var p = App.ai.parseCategory(d.note, d.type);
        var next = p && p.categoryId ? p : null;
        if (JSON.stringify(next) !== JSON.stringify(aiSuggest)) {
          aiSuggest = next;
          renderFields(container);
        }
      }
    };
    container.querySelectorAll('[data-sub]').forEach(function (b) {
      b.onclick = function () { d.subCategoryId = b.getAttribute('data-sub'); renderFields(container); };
    });
    container.querySelectorAll('[data-dir]').forEach(function (b) {
      b.onclick = function () { d.loanDirection = b.getAttribute('data-dir'); renderFields(container); };
    });
    container.querySelectorAll('[data-pick]').forEach(function (b) {
      b.onclick = function () {
        sync();
        var grid = b.closest('.acc-pick');
        var field = grid.getAttribute('data-field');
        d[field] = b.getAttribute('data-pick');
        if (field === 'loanAccountId') {
          var la = App.loans.loanAccounts().find(function (x) { return x.id === d.loanAccountId; });
          if (la) d.counterparty = la.counterparty;
        }
        renderFields(container);
      };
    });
    var delModeBtn = container.querySelector('#cat-del-mode');
    if (delModeBtn) delModeBtn.onclick = function () {
      catDelMode = !catDelMode;
      renderFields(container);
    };
    var addCat = container.querySelector('[data-addcat]');
    if (addCat) addCat.onclick = function () {
      App.ui.promptBox('新增大分类', '例如：宠物、保险', function (name) {
        App.store.save('categories', {
          id: App.util.uid(), ledgerId: App.store.getVisibleLedgerIds()[0], kind: draft.type,
          parentId: null, name: name, icon: '', sort: nextSort(draft.type, null), builtin: false
        }).then(function () { catExpanded = true; renderFields(container); });
      });
    };
    var addSub = container.querySelector('[data-addsubcat]');
    if (addSub) addSub.onclick = function () {
      if (!draft.categoryId) return App.ui.toast('先选一个大分类', 'error');
      App.ui.promptBox('新增小分类', '例如：夜宵、咖啡', function (name) {
        App.store.save('categories', {
          id: App.util.uid(), ledgerId: App.store.getVisibleLedgerIds()[0], kind: draft.type,
          parentId: draft.categoryId, name: name, icon: '', sort: nextSort(draft.type, draft.categoryId), builtin: false
        }).then(function () { renderFields(container); });
      });
    };
    container.querySelectorAll('[data-delcat]').forEach(function (x) {
      x.onclick = function (e) { e.stopPropagation(); deleteCategory(x.getAttribute('data-delcat'), container); };
    });
    container.querySelectorAll('[data-delsub]').forEach(function (x) {
      x.onclick = function (e) { e.stopPropagation(); deleteCategory(x.getAttribute('data-delsub'), container); };
    });
    function sync() {
      syncDraftFrom(container);
      var tm = container.querySelector('#f-time');
      if (tm) d.time = tm.value;
      var ls = container.querySelector('#f-loan-status');
      if (ls) {
        d.loanAction = ls.value;
        if (ls.value === 'open') d.loanStatus = 'open';
      }
      var party = container.querySelector('#f-party');
      if (party) d.counterparty = party.value;
    }

    container.querySelector('#f-ai').onclick = function () {
      sync();
      var body = container.closest('.sheet-body');
      App.ai.openSheet(function (p) { applyAiToSheet(p, body); }, d.note || '');
    };
    container.querySelector('#f-photo').onclick = function () {
      sync();
      App.media.pickPhoto(function (blob) {
        d.photo = blob;
        App.ui.toast('凭证已附加，正在识别金额…');
        renderFields(container);
        if (!App.ocr) return;
        App.ocr.recognize(blob).then(function (r) {
          if (r.amount > 0) {
            if (!d.amount) {
              d.amount = r.amount;
              resetCalcFromDraft();
              App.ui.toast('OCR 已识别金额 ' + App.util.fmtMoney(r.amount) + '，可修改');
              renderFields(container);
            } else {
              App.ui.toast('OCR 识别到 ' + App.util.fmtMoney(r.amount) + '，保留你已填的金额');
            }
          } else {
            App.ui.toast('没识别到金额，可手动填写');
          }
        }).catch(function (e) {
          App.ui.toast(e.message || 'OCR 不可用，可手动填写金额', 'error');
        });
      });
    };
    container.querySelector('#f-recurring').onclick = function () {
      sync();
      App.recurring.openRuleSheet(d.recurring, function (rule) { d.recurring = rule; renderFields(container); });
    };
  }

  function save(mode) {
    if (saving) return;
    var auto = mode === 'auto';
    var d = draft;
    var loanAction = d.type === 'loan' ? (d.loanAction || 'open') : 'open';
    // 已结清是一次还清剩余，不需要再填金额
    if (loanAction !== 'settled' && (!d.amount || d.amount <= 0)) return App.ui.toast('请输入金额', 'error');
    if (!d.accountId) {
      if (!auto) return App.ui.toast('请选择账户', 'error');
      // 自动保存：没选账户就用第一个资金账户兜底
      var fallback = accounts();
      d.accountId = fallback.length ? fallback[0].id : null;
      if (!d.accountId) return;
    }
    if ((d.type === 'expense' || d.type === 'income') && !d.categoryId && !auto) {
      return App.ui.toast('请选择分类', 'error');
    }
    if (d.type === 'transfer' && (!d.toAccountId || d.toAccountId === d.accountId)) {
      if (!auto) return App.ui.toast('转账需要两个不同账户', 'error');
      // 自动保存：只有一个账户时转不出去，按支出记更贴近事实
      d.type = 'expense';
    }

    var state = App.store.getState();
    var ledger = App.store.getVisibleLedgerIds()[0];

    // 部分结算 / 已结清：不新增借款，只对已有借款做结算
    if (d.type === 'loan' && (loanAction === 'partial' || loanAction === 'settled')) {
      var acc = d.loanAccountId ? App.store.accountById(d.loanAccountId) : App.loans.findAccount(d.counterparty, ledger);
      if (!acc) {
        // 自动保存时没有对应的借款，静默关掉，别用错误弹窗拦住用户退出
        if (auto) {
          clearSheet();
          if (App.router.current() === 'add') App.router.go('home');
          return;
        }
        return App.ui.toast('还没有这个人的借款，请先记一笔借出', 'error');
      }
      saving = true;
      var chainPay = loanAction === 'settled' ? App.loans.settleAccount(acc.id, d.date)
        : App.loans.repayAccount(acc.id, d.amount, d.date);
      chainPay.then(function (left) {
        if (Array.isArray(left)) left = 0;
        saving = false;
        if (currentSheet) currentSheet.remove();
        clearSheet();
        App.ui.toast(left > 0 ? '已结算，还有 ' + App.util.fmtMoney(left) + ' 未结清'
          : (mode === 'auto' ? '已自动结算' : (loanAction === 'settled' ? '已全部结清' : '已部分结算')));
        backAfterSave(d.date);
      }).catch(function (err) {
        saving = false;
        App.ui.toast(err.message, 'error');
      });
      return;
    }

    saving = true;
    var fromAcc = App.store.accountById(d.accountId);
    var toAcc = App.store.accountById(d.toAccountId);
    var tx = Object.assign({}, d, {
      id: editingId || App.util.uid(),
      ledgerId: ledger,
      source: d.source || 'manual',
      autoImported: !!d.autoImported,
      fromRate: fromAcc ? App.store.rateOf(fromAcc.currency) : 1,
      toRate: toAcc ? App.store.rateOf(toAcc.currency) : 1,
      createdAt: Date.now(), updatedAt: Date.now()
    });

    var chain;
    var old = editingId ? state.transactions.find(function (x) { return x.id === editingId; }) : null;
    if (old) chain = App.balance.applyDelta(old, -1);
    else chain = Promise.resolve();

    // 借款按对方姓名自动建/复用借款账户，并把账户 id 写进流水
    if (d.type === 'loan' && App.loans) {
      chain = chain.then(function () { return App.loans.ensureAccount(tx); })
        .then(function (acc) { if (acc) tx.loanAccountId = acc.id; });
    }

    chain.then(function () { return App.balance.applyDelta(tx, 1); })
      .then(function () { return App.store.save('transactions', tx); })
      .then(function () {
        return (d.type === 'loan' || (old && old.type === 'loan')) && App.loans ? App.loans.recomputeAll() : null;
      })
      .then(function () { return touchRecent(d.accountId, d.type === 'transfer' ? d.toAccountId : null); })
      .then(function () {
        if (d.recurring) return App.recurring.saveRule(d.recurring, tx);
      })
      .then(function () {
        saving = false;
        if (currentSheet) currentSheet.remove();
        clearSheet();
        App.ui.toast(mode === 'auto' ? '已自动保存' : (editingId ? '已更新' : '已记账'));
        backAfterSave(tx.date);
      })
      .catch(function (e) {
        saving = false;
        App.ui.toast('保存失败：' + e.message, 'error');
      });
  }

  // 记住最近用过的账户，下次记账排最前
  function touchRecent(accountId, toAccountId) {
    var settings = App.store.getState().settings || {};
    var recent = (settings.recentAccountIds || []).slice();
    [toAccountId, accountId].forEach(function (id) {
      if (!id) return;
      recent = recent.filter(function (x) { return x !== id; });
      recent.unshift(id);
    });
    return App.store.saveSettings({ recentAccountIds: recent.slice(0, 8) });
  }

  // 新增分类时排到同类末尾
  function nextSort(kind, parentId) {
    var list = App.store.getState().categories.filter(function (c) {
      return c.kind === kind && (c.parentId || null) === (parentId || null);
    });
    var max = 0;
    list.forEach(function (c) { if (Number(c.sort) > max) max = Number(c.sort); });
    return max + 1;
  }

  // 删除分类：已有流水的不许删，删大分类会连带删掉它的小分类
  function deleteCategory(id, container) {
    var state = App.store.getState();
    var childIds = state.categories.filter(function (c) { return c.parentId === id; }).map(function (c) { return c.id; });
    var used = state.transactions.some(function (t) {
      return t.categoryId === id || t.subCategoryId === id ||
        childIds.indexOf(t.categoryId) >= 0 || childIds.indexOf(t.subCategoryId) >= 0;
    });
    if (used) return App.ui.toast('该分类已有流水，先改掉那些流水的分类再删', 'error');

    var chain = Promise.resolve();
    childIds.forEach(function (cid) { chain = chain.then(function () { return App.store.remove('categories', cid); }); });
    chain.then(function () { return App.store.remove('categories', id); }).then(function () {
      if (draft.categoryId === id) { draft.categoryId = null; draft.subCategoryId = null; }
      if (childIds.indexOf(draft.subCategoryId) >= 0) draft.subCategoryId = null;
      if (container) renderFields(container);
    });
  }

  // 点加号：先把首页铺回底下，弹层关掉后不会留下一张空白页
  App.pages.add = function (view, params) {
    if (view && App.pages.home) App.pages.home(view, {});
    // 只有从首页日历选了日期直接过来时才带 date；其余入口默认今天
    openSheet(null, params && params.date ? { date: params.date } : null);
  };
  App.pages.record = App.pages.record || {};
  App.pages.record.openEdit = function (id) { openSheet(id); };
  App.pages.record.openAI = function () {
    openSheet();
    setTimeout(function () {
      var body = currentSheet && currentSheet.querySelector('.sheet-body');
      if (body) App.ai.openSheet(function (p) { applyAiToSheet(p, body); });
    }, 30);
  };
  App.pages.record.saveTx = save;
  App.pages.record.getDraft = function () { return draft; };
})(window.App = window.App || {});
