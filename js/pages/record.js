(function (App) {
  'use strict';
  App.pages = App.pages || {};

  var draft = null;
  var editingId = null;
  var currentSheet = null;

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
      return App.store.getVisibleLedgerIds().indexOf(a.ledgerId) >= 0 && !a.archived;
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

  function accountOptions(selected) {
    return accounts().map(function (a) { return { id: a.id, name: a.name + ' · ' + App.util.fmtMoney(a.balance, { currency: a.currency }) }; });
  }

  function openSheet(editId) {
    editingId = editId || null;
    if (editId) {
      var t = App.store.getState().transactions.find(function (x) { return x.id === editId; });
      draft = Object.assign(emptyDraft(), {}, t);
    } else {
      draft = emptyDraft();
      var accs = accounts();
      draft.accountId = accs.length ? accs[0].id : null;
      draft.toAccountId = accs.length > 1 ? accs[1].id : null;
    }
    currentSheet = App.ui.sheet(editId ? '编辑流水' : '记一笔', '<div id="record-body"></div>', function (body) {
      renderBody(body);
    });
  }

  function renderBody(body) {
    var d = draft;
    var typeTabs = ['expense', 'income', 'transfer', 'loan'].map(function (t) {
      var names = { expense: '支出', income: '收入', transfer: '转账', loan: '借款' };
      return '<button class="rec-tab' + (d.type === t ? ' active' : '') + '" data-type="' + t + '">' + names[t] + '</button>';
    }).join('');

    var html = '<div class="rec-tabs">' + typeTabs + '</div><div id="rec-fields"></div>';
    body.innerHTML = html;

    body.querySelectorAll('[data-type]').forEach(function (btn) {
      btn.onclick = function () {
        d.type = btn.getAttribute('data-type');
        d.categoryId = null; d.subCategoryId = null;
        renderBody(body);
      };
    });
    renderFields(body.querySelector('#rec-fields'));
  }

  function renderFields(container) {
    var d = draft;
    var h = '';

    if (d.type === 'expense' || d.type === 'income') {
      var kind = d.type;
      h += '<div class="sec-label">选择分类 <button class="link-btn" id="manage-cat">管理</button></div>';
      h += '<div class="cat-grid">' + majors(kind).map(function (c) {
        return '<button class="cat-item' + (d.categoryId === c.id ? ' active' : '') + '" data-cat="' + c.id + '">' + App.util.escapeHtml(c.name) + '</button>';
      }).join('') + '</div>';
      if (d.categoryId) {
        h += '<div class="sec-label">小分类</div><div class="sub-grid">' + subs(d.categoryId).map(function (s) {
          return '<button class="sub-item' + (d.subCategoryId === s.id ? ' active' : '') + '" data-sub="' + s.id + '">' + App.util.escapeHtml(s.name) + '</button>';
        }).join('') + '</div>';
      }
    }

    if (d.type === 'transfer') {
      h += App.ui.selectField('转出账户', 'f-account', accountOptions(), d.accountId);
      h += App.ui.selectField('转入账户', 'f-to', accountOptions(), d.toAccountId);
    } else if (d.type === 'loan') {
      h += '<div class="sec-label">方向</div><div class="seg">' +
        '<button class="' + (d.loanDirection === 'lend' ? 'active' : '') + '" data-dir="lend">借出去（别人欠我）</button>' +
        '<button class="' + (d.loanDirection === 'borrow' ? 'active' : '') + '" data-dir="borrow">借进来（我欠别人）</button></div>';
      h += '<label class="field"><span>对方姓名</span><input id="f-party" value="' + App.util.escapeHtml(d.counterparty) + '" placeholder="选填"></label>';
      h += App.ui.selectField('资金账户', 'f-account', accountOptions(), d.accountId);
      h += '<label class="field"><span>状态</span><select id="f-loan-status"><option value="open"' + (d.loanStatus === 'open' ? ' selected' : '') + '>未结清</option><option value="settled"' + (d.loanStatus === 'settled' ? ' selected' : '') + '>已结清</option></select></label>';
    } else {
      h += App.ui.selectField(d.type === 'expense' ? '支出账户' : '收入账户', 'f-account', accountOptions(), d.accountId);
    }

    h += '<label class="field"><span>金额（元）</span><input id="f-amount" type="number" step="0.01" min="0" value="' +
      (d.amount ? App.util.toYuan(d.amount).toFixed(2) : '') + '" placeholder="0.00"></label>';
    h += '<label class="field"><span>日期</span><input id="f-date" type="date" value="' + d.date + '"></label>';
    h += '<label class="field"><span>时间</span><input id="f-time" type="time" value="' + d.time + '"></label>';
    h += '<label class="field"><span>备注</span><input id="f-note" value="' + App.util.escapeHtml(d.note) + '" placeholder="选填"></label>';
    h += '<div class="rec-tools">' +
      '<button id="f-photo">拍照凭证</button><button id="f-voice">语音输入</button>' +
      '<button id="f-recurring">' + (d.recurring ? '周期：' + App.util.escapeHtml(recurringLabel(d.recurring)) : '设置周期入账') + '</button></div>';
    if (d.photo) h += '<div class="photo-preview">已附加凭证图片</div>';
    h += '<div class="rec-footer"><button class="btn-primary" id="f-save" style="width:100%">保存</button></div>';

    container.innerHTML = h;
    bindFields(container);
  }

  function recurringLabel(r) {
    if (!r) return '';
    if (r.ruleType === 'monthly-day') return '每月 ' + r.daysOfMonth.join('/') + ' 号';
    if (r.ruleType === 'weekly') return '每周';
    if (r.ruleType === 'interval') return '每 ' + r.intervalDays + ' 天';
    return '周期';
  }

  function bindFields(container) {
    var d = draft;
    container.querySelectorAll('[data-cat]').forEach(function (b) {
      b.onclick = function () { d.categoryId = b.getAttribute('data-cat'); d.subCategoryId = null; renderFields(container); };
    });
    container.querySelectorAll('[data-sub]').forEach(function (b) {
      b.onclick = function () { d.subCategoryId = b.getAttribute('data-sub'); renderFields(container); };
    });
    container.querySelectorAll('[data-dir]').forEach(function (b) {
      b.onclick = function () { d.loanDirection = b.getAttribute('data-dir'); renderFields(container); };
    });
    var mc = container.querySelector('#manage-cat');
    if (mc) mc.onclick = openCategoryManager;

    function sync() {
      d.amount = App.util.toCents(container.querySelector('#f-amount').value);
      d.date = container.querySelector('#f-date').value;
      d.time = container.querySelector('#f-time').value;
      d.note = container.querySelector('#f-note').value;
      var acc = container.querySelector('#f-account');
      if (acc) d.accountId = acc.value;
      var to = container.querySelector('#f-to');
      if (to) d.toAccountId = to.value;
      var ls = container.querySelector('#f-loan-status');
      if (ls) d.loanStatus = ls.value;
      var party = container.querySelector('#f-party');
      if (party) d.counterparty = party.value;
    }

    container.querySelector('#f-save').onclick = function () {
      sync();
      save();
    };
    container.querySelector('#f-photo').onclick = function () {
      sync();
      App.media.pickPhoto(function (blob) { d.photo = blob; App.ui.toast('凭证已附加'); renderFields(container); });
    };
    container.querySelector('#f-voice').onclick = function () {
      App.media.voice(function (text) {
        container.querySelector('#f-note').value = (container.querySelector('#f-note').value + ' ' + text).trim();
        sync();
      });
    };
    container.querySelector('#f-recurring').onclick = function () {
      sync();
      App.recurring.openRuleSheet(d.recurring, function (rule) { d.recurring = rule; renderFields(container); });
    };
  }

  function save() {
    var d = draft;
    if (!d.amount || d.amount <= 0) return App.ui.toast('请输入金额', 'error');
    if (!d.accountId) return App.ui.toast('请选择账户', 'error');
    if ((d.type === 'expense' || d.type === 'income') && !d.categoryId) return App.ui.toast('请选择分类', 'error');
    if (d.type === 'transfer' && (!d.toAccountId || d.toAccountId === d.accountId)) return App.ui.toast('转账需要两个不同账户', 'error');

    var state = App.store.getState();
    var ledger = App.store.getVisibleLedgerIds()[0];
    var fromAcc = App.store.accountById(d.accountId);
    var toAcc = App.store.accountById(d.toAccountId);
    var tx = Object.assign({}, d, {
      id: editingId || App.util.uid(),
      ledgerId: ledger,
      fromRate: fromAcc ? App.store.rateOf(fromAcc.currency) : 1,
      toRate: toAcc ? App.store.rateOf(toAcc.currency) : 1,
      createdAt: Date.now(), updatedAt: Date.now()
    });

    var chain;
    if (editingId) {
      var old = state.transactions.find(function (x) { return x.id === editingId; });
      chain = old ? App.balance.applyDelta(old, -1) : Promise.resolve();
    } else chain = Promise.resolve();

    chain.then(function () { return App.balance.applyDelta(tx, 1); })
      .then(function () { return App.store.save('transactions', tx); })
      .then(function () {
        if (d.recurring) return App.recurring.saveRule(d.recurring, tx);
      })
      .then(function () {
        if (currentSheet) { currentSheet.remove(); currentSheet = null; }
        App.ui.toast(editingId ? '已更新' : '已记账');
        App.router.go('home');
      })
      .catch(function (e) { App.ui.toast('保存失败：' + e.message, 'error'); });
  }

  function openCategoryManager() {
    var kind = draft.type === 'income' ? 'income' : 'expense';
    var body = currentSheet.querySelector('#rec-fields');
    var prev = body.innerHTML;
    var majorsHtml = majors(kind).map(function (m) {
      var subList = subs(m.id).map(function (s) {
        return '<span class="chip">' + App.util.escapeHtml(s.name) + '<button data-delsub="' + s.id + '">×</button></span>';
      }).join('');
      return '<div class="cat-manage-row"><strong>' + App.util.escapeHtml(m.name) + '</strong>' +
        '<button class="link-btn" data-delmajor="' + m.id + '">删除</button>' +
        '<div class="chips">' + subList + '<button class="link-btn" data-addsub="' + m.id + '">+ 小分类</button></div></div>';
    }).join('');
    body.innerHTML = '<div class="sec-label">管理' + (kind === 'expense' ? '支出' : '收入') + '分类</div>' + majorsHtml +
      '<label class="field"><span>新大分类</span><input id="new-major" placeholder="输入名称"></label>' +
      '<button class="btn-primary" id="add-major" style="width:100%">添加大分类</button>' +
      '<button class="btn-ghost" id="back-rec" style="width:100%;margin-top:8px">返回</button>';

    body.querySelector('#back-rec').onclick = function () { renderFields(body.parentNode); };
    body.querySelector('#add-major').onclick = async function () {
      var name = body.querySelector('#new-major').value.trim();
      if (!name) return;
      await App.store.save('categories', { id: App.util.uid(), ledgerId: App.store.getVisibleLedgerIds()[0],
        kind: kind, parentId: null, name: name, icon: '', sort: 999, builtin: false });
      openCategoryManager();
    };
    body.querySelectorAll('[data-addsub]').forEach(function (b) {
      b.onclick = async function () {
        var name = prompt('小分类名称');
        if (!name) return;
        await App.store.save('categories', { id: App.util.uid(), ledgerId: App.store.getVisibleLedgerIds()[0],
          kind: kind, parentId: b.getAttribute('data-addsub'), name: name.trim(), icon: '', sort: 999, builtin: false });
        openCategoryManager();
      };
    });
    body.querySelectorAll('[data-delmajor]').forEach(function (b) {
      b.onclick = function () {
        var id = b.getAttribute('data-delmajor');
        var used = App.store.getState().transactions.some(function (t) { return t.categoryId === id || t.subCategoryId === id; });
        if (used) return App.ui.toast('该分类已有流水，不能删除', 'error');
        App.ui.confirmBox('删除这个大分类及其小分类？', async function () {
          var subsToDel = subs(id).map(function (s) { return s.id; });
          for (var sid of subsToDel) await App.store.remove('categories', sid);
          await App.store.remove('categories', id);
          openCategoryManager();
        });
      };
    });
    body.querySelectorAll('[data-delsub]').forEach(function (b) {
      b.onclick = function () {
        var id = b.getAttribute('data-delsub');
        var used = App.store.getState().transactions.some(function (t) { return t.subCategoryId === id; });
        if (used) return App.ui.toast('该分类已有流水，不能删除', 'error');
        App.store.remove('categories', id).then(openCategoryManager);
      };
    });
  }

  App.pages.add = function () { openSheet(); };
  App.pages.record = App.pages.record || {};
  App.pages.record.openEdit = function (id) { openSheet(id); };
  App.pages.record.saveTx = save;
  App.pages.record.getDraft = function () { return draft; };
})(window.App = window.App || {});
