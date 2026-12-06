(function (App) {
  'use strict';
  App.pages = App.pages || {};

  function typeName(id) {
    var t = App.model.ACCOUNT_TYPES.find(function (x) { return x.id === id; });
    return t ? t.name : '其他';
  }

  function render() {
    var state = App.store.getState();
    var totals = App.balance.totals();
    var ids = App.store.getVisibleLedgerIds();
    var accs = state.accounts.filter(function (a) { return ids.indexOf(a.ledgerId) >= 0 && !a.archived; });
    var groups = {};
    accs.forEach(function (a) { (groups[a.type] = groups[a.type] || []).push(a); });

    var html = '<div class="card totals">' +
      '<div class="tot-item"><span class="muted">总资产</span><div class="big">' + App.util.fmtMoney(totals.asset) + '</div></div>' +
      '<div class="tot-item"><span class="muted">总负债</span><div class="big">' + App.util.fmtMoney(totals.liability) + '</div></div>' +
      '<div class="tot-item"><span class="muted">净资产</span><div class="big ' + (totals.net >= 0 ? 'income' : 'expense') + '">' + App.util.fmtMoney(totals.net) + '</div></div>' +
      '</div>' +
      '<div class="row" style="margin-bottom:10px"><h3>账户</h3><button class="link-btn" id="add-account">+ 新增账户</button></div>';

    App.model.ACCOUNT_TYPES.forEach(function (t) {
      var list = groups[t.id];
      if (!list || !list.length) return;
      html += '<div class="card"><div class="group-title">' + t.name + ' <span class="muted">' + list.length + '</span></div>';
      list.forEach(function (a) {
        html += '<div class="acc-row" data-acc="' + a.id + '"><div><div>' + App.util.escapeHtml(a.name) + '</div>' +
          '<div class="tx-sub">' + a.currency + (a.currency !== 'CNY' ? ' ≈ ' + App.util.fmtMoney(a.balance * App.store.rateOf(a.currency)) : '') + '</div></div>' +
          '<div class="acc-balance">' + App.util.fmtMoney(a.balance, { currency: a.currency }) + '</div></div>';
      });
      html += '</div>';
    });

    html += '<div class="card"><button class="btn-ghost" id="manage-rates" style="width:100%">汇率管理</button></div>';
    return html;
  }

  App.pages.accounts = function (view) {
    view.innerHTML = render();
    // 注意：不能直接把 openAccountSheet 当 onclick，否则会把点击事件当成账户对象传进去
    view.querySelector('#add-account').onclick = function () { openAccountSheet(); };
    view.querySelector('#manage-rates').onclick = openRates;
    view.querySelectorAll('[data-acc]').forEach(function (row) {
      row.onclick = function () {
        var a = App.store.accountById(row.getAttribute('data-acc'));
        if (a) openAccountSheet(a);
      };
    });
  };

  // 点账户直接进编辑表单，余额可随手核对修改
  function openAccountSheet(account) {
    var isEdit = !!account;
    var opts = App.model.ACCOUNT_TYPES.map(function (t) {
      return '<option value="' + t.id + '"' + (account && account.type === t.id ? ' selected' : '') + '>' + t.name + '</option>';
    }).join('');
    App.ui.sheet(isEdit ? '编辑账户' : '新增账户',
      '<label class="field"><span>账户名称</span><input id="a-name" value="' + (account ? App.util.escapeHtml(account.name) : '') + '"></label>' +
      '<label class="field"><span>类型</span><select id="a-type">' + opts + '</select></label>' +
      '<label class="field"><span>币种</span><select id="a-cur">' +
        ['CNY', 'USD', 'EUR', 'HKD', 'JPY'].map(function (c) { return '<option' + (account && account.currency === c ? ' selected' : '') + '>' + c + '</option>'; }).join('') +
      '</select></label>' +
      '<label class="field"><span>当前余额（元）</span><input id="a-bal" type="number" step="0.01" value="' + (account ? App.util.toYuan(account.balance) : 0) + '"></label>' +
      '<button class="btn-primary" id="a-save" style="width:100%">保存</button>' +
      (isEdit ? '<button class="btn-ghost" id="a-txs" style="width:100%;margin-top:8px">查看该账户流水</button>' +
        '<button class="btn-ghost" id="a-del" style="width:100%;margin-top:8px;color:var(--expense)">删除账户</button>' : ''),
      function (body, mask) {
        body.querySelector('#a-save').onclick = async function () {
          var name = body.querySelector('#a-name').value.trim();
          if (!name) return App.ui.toast('请输入账户名', 'error');
          var data = {
            id: account ? account.id : App.util.uid(),
            ledgerId: account ? account.ledgerId : App.store.getVisibleLedgerIds()[0],
            name: name,
            type: body.querySelector('#a-type').value,
            currency: body.querySelector('#a-cur').value,
            balance: App.util.toCents(body.querySelector('#a-bal').value),
            sort: account ? account.sort : 99,
            archived: false,
            createdAt: account ? account.createdAt : Date.now()
          };
          if (account && account.balance !== data.balance) {
            await App.store.save('adjustments', { id: App.util.uid(), ledgerId: data.ledgerId,
              accountId: data.id, from: account.balance, to: data.balance, at: Date.now() });
          }
          await App.store.save('accounts', data);
          mask.remove();
          App.router.go('accounts');
          App.ui.toast('已保存');
        };
        if (!isEdit) return;
        body.querySelector('#a-txs').onclick = function () { mask.remove(); openAccountDetail(account.id); };
        body.querySelector('#a-del').onclick = function () {
          var used = App.store.getState().transactions.some(function (t) { return t.accountId === account.id || t.toAccountId === account.id; });
          if (used) return App.ui.toast('该账户已有流水，不能删除', 'error');
          App.ui.confirmBox('删除账户「' + account.name + '」？', async function () {
            await App.store.remove('accounts', account.id);
            mask.remove(); App.router.go('accounts');
          });
        };
      });
  }

  function openAccountDetail(id) {
    var a = App.store.accountById(id);
    if (!a) return;
    var txs = App.balance.visibleTransactions().filter(function (t) { return t.accountId === id || t.toAccountId === id; })
      .sort(function (x, y) { return (y.date + y.time).localeCompare(x.date + x.time); });
    var list = txs.length ? txs.map(function (t) {
      var sign = t.type === 'expense' ? '-' : (t.type === 'income' ? '+' : '');
      var amt = t.accountId === id ? t.amount : t.amount;
      return '<div class="tx-row"><div><div>' + App.util.escapeHtml(t.note || t.type) + '</div><div class="tx-sub">' + t.date + '</div></div>' +
        '<div>' + sign + App.util.fmtMoney(amt) + '</div></div>';
    }).join('') : '<div class="empty">该账户暂无流水</div>';

    App.ui.sheet(a.name,
      '<div class="card"><div class="row"><span>当前余额</span><strong>' + App.util.fmtMoney(a.balance, { currency: a.currency }) + '</strong></div>' +
      (a.currency !== 'CNY' ? '<div class="row tx-sub"><span>折合 CNY</span><span>' + App.util.fmtMoney(a.balance * App.store.rateOf(a.currency)) + '</span></div>' : '') +
      '</div><div class="row" style="margin-bottom:8px"><h3>流水</h3><button class="link-btn" id="back-edit">编辑账户</button></div>' + list,
      function (body, mask) {
        body.querySelector('#back-edit').onclick = function () { mask.remove(); openAccountSheet(a); };
      });
  }

  function openRates() {
    var rates = App.store.getState().exchangeRates;
    var html = '<div class="muted" style="font-size:12px;margin-bottom:10px">汇率表示 1 单位外币 = 多少 CNY</div>';
    rates.forEach(function (r) {
      html += '<label class="field"><span>' + r.currency + '</span><input type="number" step="0.0001" data-rate="' + r.currency + '" value="' + r.rateToCNY + '"></label>';
    });
    html += '<button class="btn-primary" id="save-rates" style="width:100%">保存汇率</button>' +
      '<button class="btn-ghost" id="update-rates" style="width:100%;margin-top:8px">一键联网更新汇率</button>';
    App.ui.sheet('汇率管理', html, function (body) {
      body.querySelector('#save-rates').onclick = async function () {
        for (var inp of body.querySelectorAll('[data-rate]')) {
          var cur = inp.getAttribute('data-rate');
          var val = Number(inp.value);
          if (!(val > 0)) continue;
          var r = App.store.getState().exchangeRates.find(function (x) { return x.currency === cur; });
          if (r) await App.store.save('exchangeRates', Object.assign({}, r, { rateToCNY: val, updatedAt: Date.now() }));
          else await App.store.save('exchangeRates', { id: 'rate-' + cur, currency: cur, rateToCNY: val, updatedAt: Date.now() });
        }
        App.ui.toast('汇率已保存');
        App.router.go('accounts');
      };
      body.querySelector('#update-rates').onclick = function () {
        App.ui.toast('正在获取汇率…');
        App.balance.updateRatesOnline().then(function (n) {
          App.ui.toast('已更新 ' + n + ' 个汇率');
          App.router.go('accounts');
        }).catch(function (e) { App.ui.toast('更新失败：' + e.message, 'error'); });
      };
    });
  }

  App.pages.accounts.openAccountSheet = openAccountSheet;
})(window.App = window.App || {});
