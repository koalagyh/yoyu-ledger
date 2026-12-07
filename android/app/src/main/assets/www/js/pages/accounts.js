(function (App) {
  'use strict';
  App.pages = App.pages || {};

  function types() { return App.store.accountTypes(); }

  var privacyHidden = false;
  var collapsedGroups = {};
  var TYPE_ICON = { cash: '¥', bank: '银', ewallet: '包', liability: '欠', loan: '借', investment: '投' };

  function typeName(id) {
    var t = types().find(function (x) { return x.id === id; });
    return t ? t.name : '其他';
  }

  function typeIcon(id) { return TYPE_ICON[id] || '账'; }

  function shownMoney(cents, opts) {
    return privacyHidden ? '••••' : App.util.fmtMoney(cents, opts);
  }

  var EYE_SVG = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8">' +
    '<path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z"/>' +
    '<circle cx="12" cy="12" r="2.8"/></svg>';

  function accountRows(group) {
    return group.map(function (a) {
      var sub = a.currency + (a.currency !== 'CNY' ? ' ≈ ' + shownMoney(a.balance * App.store.rateOf(a.currency)) : '');
      if (a.type === 'liability') sub = '欠款 · ' + sub;
      if (a.cardTail) sub = sub + ' · 尾号 ' + a.cardTail;
      var tag = '';
      if (App.store.getVisibleLedgerIds().length > 1) {
        var lg = App.store.getState().ledgers.find(function (x) { return x.id === a.ledgerId; });
        if (lg) tag = ' <span class="ledger-tag">' + App.util.escapeHtml(lg.name) + '</span>';
      }
      return '<div class="acc-row" data-acc="' + a.id + '">' +
        '<span class="acc-icon">' + typeIcon(a.type) + '</span>' +
        '<div class="acc-info"><div class="acc-name">' +
          (privacyHidden ? '已隐藏' : App.util.escapeHtml(a.name)) + '</div>' +
          '<div class="tx-sub">' + (privacyHidden ? '••••' : App.util.escapeHtml(sub)) + tag + '</div></div>' +
        '<div class="acc-balance' + (Number(a.balance) < 0 ? ' expense' : '') + '">' +
          shownMoney(a.balance, { currency: a.currency }) + '</div></div>';
    }).join('');
  }

  function groupCard(id, name, group) {
    var open = !collapsedGroups[id];
    return '<div class="card acc-group"><button class="acc-group-head group-title" data-group-toggle="' + id + '">' +
      '<span class="acc-group-icon">' + typeIcon(id) + '</span>' +
      '<span class="acc-group-name">' + App.util.escapeHtml(name) + '</span>' +
      '<span class="muted">' + (privacyHidden ? '•' : group.length) + '</span>' +
      '<span class="acc-chevron">' + (open ? '▾' : '▸') + '</span></button>' +
      (open ? '<div class="acc-group-body">' + accountRows(group) + '</div>' : '') + '</div>';
  }

  function render() {
    var state = App.store.getState();
    var totals = App.balance.totals();
    var ids = App.store.getVisibleLedgerIds();
    var accs = state.accounts.filter(function (a) { return ids.indexOf(a.ledgerId) >= 0 && !a.archived; });
    var groups = {};
    accs.forEach(function (a) { (groups[a.type] = groups[a.type] || []).push(a); });

    var netCls = totals.net >= 0 ? 'income' : 'expense';
    var html = '<div class="card net-card">' +
      '<div class="net-head"><span class="muted">净资产</span>' +
        '<button class="privacy-eye' + (privacyHidden ? ' hidden' : '') + '" data-privacy-eye aria-label="' +
          (privacyHidden ? '显示资产' : '隐藏资产') + '">' + EYE_SVG + '</button></div>' +
      '<div class="net-value ' + netCls + '">' + shownMoney(totals.net) +
        '<span class="net-currency">CNY</span></div>' +
      '<div class="net-sub"><span>总资产 <b>' + shownMoney(totals.asset) + '</b></span>' +
        '<span>总负债 <b>' + shownMoney(totals.liability) + '</b></span></div>' +
      '<div class="loan-line" title="借出：别人欠我；借入：我欠别人。借款不计入总资产">借款 ' +
        (privacyHidden ? '••••' : (totals.loanNet >= 0 ? '+' : '') + App.util.fmtMoney(totals.loanNet)) +
        ' · 借 ' + (privacyHidden ? '••••' : App.util.fmtMoney(totals.lendTotal)) +
        ' / 贷 ' + (privacyHidden ? '••••' : App.util.fmtMoney(totals.borrowTotal)) + '</div>' +
      '</div>' +
      '<div class="row" style="margin-bottom:10px"><h3>账户</h3><button class="link-btn" id="add-account">+ 新增账户</button></div>' +
      '<div class="tx-sub" style="margin:-6px 0 10px">点账户或余额可直接修改，用于人工核对</div>';

    var list = types();
    list.forEach(function (t) {
      var group = groups[t.id];
      if (group && group.length) html += groupCard(t.id, t.name, group);
    });
    // 类型被删掉但账户还在的，兜底归到「其他」
    var orphan = Object.keys(groups).filter(function (k) { return !list.some(function (t) { return t.id === k; }); });
    orphan.forEach(function (k) { html += groupCard(k, '其他', groups[k]); });

    html += '<div class="card"><button class="btn-ghost" id="manage-rates" style="width:100%">汇率管理</button>' +
      '<button class="btn-ghost" id="manage-types" style="width:100%;margin-top:8px">账户类型管理</button></div>';
    return html;
  }

  App.pages.accounts = function (view) {
    view.innerHTML = render();
    // 小眼睛和分组折叠只在 view 上绑一次；router 只清空 innerHTML，view 本身会复用
    if (view.getAttribute('data-acc-ui') !== '1') {
      view.setAttribute('data-acc-ui', '1');
      view.addEventListener('click', function (e) {
        var eye = e.target.closest('[data-privacy-eye]');
        if (eye) {
          privacyHidden = !privacyHidden;
          App.router.go('accounts');
          return;
        }
        var group = e.target.closest('[data-group-toggle]');
        if (group) {
          var id = group.getAttribute('data-group-toggle');
          collapsedGroups[id] = !collapsedGroups[id];
          App.router.go('accounts');
        }
      });
    }
    // 注意：不能直接把 openAccountSheet 当 onclick，否则会把点击事件当成账户对象传进去
    view.querySelector('#add-account').onclick = function () { openAccountSheet(); };
    view.querySelector('#manage-rates').onclick = openRates;
    var mt = view.querySelector('#manage-types');
    if (mt) mt.onclick = function () { openTypeManager(); };
    view.querySelectorAll('[data-acc]').forEach(function (row) {
      function open() {
        var a = App.store.accountById(row.getAttribute('data-acc'));
        if (!a) return;
        // 借款账户点开先看这个人的借款流水，可在里面结清
        if (a.type === 'loan') return openAccountDetail(a.id);
        openAccountSheet(a);
      }
      row.onclick = open;
      // 直接点余额数字也进编辑（核对余额时最常点这里）
      var bal = row.querySelector('.acc-balance');
      if (bal) bal.onclick = function (e) { e.stopPropagation(); open(); };
    });
  };

  // 点账户直接进编辑表单，余额可随手核对修改
  function openAccountSheet(account) {
    var isEdit = !!account;
    var curType = account ? account.type : (types()[0] || {}).id;
    var opts = types().map(function (t) {
      return '<option value="' + t.id + '"' + (curType === t.id ? ' selected' : '') + '>' + App.util.escapeHtml(t.name) + '</option>';
    }).join('');
    // 类型被删掉后，仍保留账户原来的类型值，不让编辑时悄悄改掉
    if (account && account.type && !types().some(function (t) { return t.id === account.type; })) {
      opts = '<option value="' + App.util.escapeHtml(account.type) + '">原类型：' +
        App.util.escapeHtml(typeName(account.type)) + '</option>' + opts;
    }
    // 负债账户按「欠款」录正数（存负数）；其他账户照实显示，负数就显示负数
    var isLoan = !!(account && account.type === 'loan');
    var balValue = 0;
    if (account) balValue = account.type === 'liability' ? Math.abs(App.util.toYuan(account.balance)) : App.util.toYuan(account.balance);
    App.ui.sheet(isEdit ? '编辑账户' : '新增账户',
      '<label class="field"><span>账户名称</span><input id="a-name" value="' + (account ? App.util.escapeHtml(account.name) : '') + '"></label>' +
      '<div class="field"><span>类型 <button class="link-btn" id="a-types" type="button">管理类型</button></span><select id="a-type">' + opts + '</select></div>' +
      '<label class="field"><span>币种（在汇率管理里可添加更多）</span><select id="a-cur">' +
        App.store.getState().exchangeRates.map(function (r) {
          return '<option' + (account && account.currency === r.currency ? ' selected' : '') + '>' + App.util.escapeHtml(r.currency) + '</option>';
        }).join('') +
      '</select></label>' +
      '<label class="field"><span>卡号后四位（可选，自动记账用来认卡）</span>' +
        '<input id="a-tail" maxlength="4" inputmode="numeric" placeholder="例如 0001" value="' +
        (account && account.cardTail ? App.util.escapeHtml(String(account.cardTail)) : '') + '"></label>' +
      '<label class="field"><span id="a-bal-label">' + (isLoan ? '未结清借款（由流水自动计算）' : (curType === 'liability' ? '当前欠款（元，填正数）' : '当前余额（元）')) + '</span>' +
        '<input id="a-bal" type="number" step="0.01" value="' + balValue + '"' +
        (isLoan ? ' readonly title="借款账户余额由未结清借款流水自动计算"' : '') + '></label>' +
      '<button class="btn-primary" id="a-save" style="width:100%">保存</button>' +
      (isEdit ? '<button class="btn-ghost" id="a-txs" style="width:100%;margin-top:8px">查看该账户流水</button>' +
        '<button class="btn-ghost" id="a-del" style="width:100%;margin-top:8px;color:var(--expense)">删除账户</button>' : ''),
      function (body, mask) {
        var typeSel = body.querySelector('#a-type');
        var balInput = body.querySelector('#a-bal');
        typeSel.onchange = function () {
          var isLiab = typeSel.value === 'liability';
          body.querySelector('#a-bal-label').textContent = isLiab ? '当前欠款（元，填正数）' : '当前余额（元）';
          // 切到负债时统一成欠款正数，切回来时还原符号
          var v = Math.abs(Number(balInput.value) || 0);
          balInput.value = isLiab ? v : (curType === 'liability' ? -v : Number(balInput.value) || 0);
          curType = typeSel.value;
        };
        body.querySelector('#a-types').onclick = function (e) {
          e.preventDefault();
          mask.remove();
          openTypeManager(account);
        };
        body.querySelector('#a-save').onclick = async function () {
          var name = body.querySelector('#a-name').value.trim();
          if (!name) return App.ui.toast('请输入账户名', 'error');
          var type = typeSel.value;
          // 借款账户余额是未结清流水的镜像，不让手工改坏
          var cents = isLoan ? account.balance : App.util.toCents(body.querySelector('#a-bal').value);
          if (type === 'liability') cents = -Math.abs(cents);
          var tail = (body.querySelector('#a-tail').value || '').replace(/\D/g, '').slice(-4);
          var data = {
            id: account ? account.id : App.util.uid(),
            ledgerId: account ? account.ledgerId : App.store.getVisibleLedgerIds()[0],
            name: name,
            type: type,
            currency: body.querySelector('#a-cur').value,
            balance: cents,
            cardTail: tail || null,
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
          App.ui.confirmBox('确定要删除账户「' + account.name + '」吗？' +
            (used ? '\n该账户已有流水，删除后流水仍会保留但不再关联账户。' : ''), async function () {
            await App.store.remove('accounts', account.id);
            mask.remove(); App.router.go('accounts');
          });
        };
      });
  }

  // 账户类型管理：任何类型都能删（包括在用的）；账户本身不会被删，归到「其他」
  function openTypeManager(backTo) {
    Array.prototype.slice.call(document.querySelectorAll('.sheet-mask')).forEach(function (m) {
      var head = m.querySelector('.sheet-head span');
      if (head && head.textContent === '账户类型') m.remove();
    });
    function listHtml() {
      return types().map(function (t) {
        var used = App.store.getState().accounts.filter(function (a) { return a.type === t.id; }).length;
        return '<div class="rule-row"><span>' + App.util.escapeHtml(t.name) +
          (used ? ' <span class="muted">（' + used + ' 个账户在用）</span>' : '') + '</span>' +
          '<button class="link-btn" data-deltype="' + t.id + '">删除</button></div>';
      }).join('');
    }
    var mask = App.ui.sheet('账户类型', '<div id="type-list">' + listHtml() + '</div>' +
      '<label class="field" style="margin-top:12px"><span>新增类型</span><input id="new-type" placeholder="例如：公积金、股票账户"></label>' +
      '<button class="btn-primary" id="add-type" style="width:100%">添加类型</button>',
      function (body, m) {
        function rebind() {
          body.querySelector('#type-list').innerHTML = listHtml();
          body.querySelectorAll('[data-deltype]').forEach(function (b) {
            b.onclick = function () {
              var id = b.getAttribute('data-deltype');
              var t = types().find(function (x) { return x.id === id; });
              var count = App.store.getState().accounts.filter(function (a) { return a.type === id; }).length;
              App.ui.confirmBox('确定要删除类型「' + (t ? t.name : '') + '」吗？' +
                (count ? '\n还有 ' + count + ' 个账户用这个类型，账户会保留并归到「其他」。' : ''), function () {
                var next = types().filter(function (x) { return x.id !== id; });
                App.store.saveAccountTypes(next).then(function () {
                  rebind();
                  App.ui.toast('已删除类型');
                });
              });
            };
          });
        }
        rebind();
        body.querySelector('#add-type').onclick = function () {
          var input = body.querySelector('#new-type');
          var name = input.value.trim();
          if (!name) return input.focus();
          var next = types().concat([{ id: 't-' + App.util.uid(), name: name }]);
          App.store.saveAccountTypes(next).then(function () {
            input.value = '';
            rebind();
            App.ui.toast('已添加类型');
          });
        };
        m.addEventListener('click', function (e) {
          if (e.target === m) { m.remove(); if (backTo !== undefined) App.router.go('accounts'); }
        });
      });
    return mask;
  }

  function openAccountDetail(id) {
    var a = App.store.accountById(id);
    if (!a) return;
    if (a.type === 'loan') return openLoanAccountDetail(a);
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

  // 借款账户：三种动作——借出（未结清）/ 部分结算 / 已结清（全部还款）
  function openLoanAccountDetail(a) {
    var txs = App.loans.relatedTxs(a).slice().sort(function (x, y) {
      return String(y.date + (y.time || '')).localeCompare(String(x.date + (x.time || '')));
    });
    var list = txs.length ? txs.map(function (t) {
      var settled = t.loanStatus === 'settled';
      var lend = t.loanDirection === 'lend';
      var left = App.loans.outstanding(t);
      var paid = App.loans.sumRepaid(t);
      var label = (lend ? '借出' : '借入') + ' · ' + (t.counterparty || '') + (t.note ? ' · ' + t.note : '');
      var sub = App.util.escapeHtml(t.date) + (paid ? ' · 已还 ' + App.util.fmtMoney(paid) : '') +
        (settled ? ' · 全部结清' : ' · 未结清 ' + App.util.fmtMoney(left));
      return '<div class="tx-row loan-row' + (settled ? ' settled' : '') + '" data-loan-tx="' + t.id + '">' +
        '<div class="tx-main"><div class="tx-cat"><span class="loan-status' + (settled ? '' : ' open') + '">' +
        (settled ? '已结清' : '未结清') + '</span> ' + App.util.escapeHtml(label) + '</div>' +
        '<div class="tx-sub">' + sub + '</div></div>' +
        '<div class="loan-ops"><select class="loan-action" data-loan-action="' + t.id + '" aria-label="结算方式">' +
        '<option value="open"' + (settled ? '' : ' selected') + '>借出</option>' +
        '<option value="partial">部分结算</option>' +
        '<option value="settled"' + (settled ? ' selected' : '') + '>已结清</option>' +
        '</select><div class="tx-amt ' + (lend ? 'income' : 'expense') + '">' +
        (lend ? '+' : '-') + App.util.fmtMoney(t.amount) + '</div></div></div>';
    }).join('') : '<div class="empty">暂无借款流水</div>';

    App.ui.sheet(a.name,
      '<div class="card"><div class="row"><span>未结清借款</span><strong>' + App.util.fmtMoney(a.balance, { currency: a.currency }) + '</strong></div>' +
      '<div class="tx-sub" style="margin-top:6px">借出＝别人欠我（正数），借入＝我欠别人（负数）。每行下拉可选「借出 / 部分结算 / 已结清」；部分结算只减对应金额，已结清一次还清剩余，结清后变灰。</div></div>' +
      '<div class="row" style="margin-bottom:8px"><h3>借款流水</h3><button class="link-btn" id="back-edit">编辑账户</button></div>' + list,
      function (body, mask) {
        function refresh() {
          mask.remove();
          App.router.go('accounts');
          openAccountDetail(a.id);
        }
        body.querySelector('#back-edit').onclick = function () { mask.remove(); openAccountSheet(a); };
        body.querySelectorAll('.loan-action').forEach(function (sel) {
          sel.onclick = function (e) { e.stopPropagation(); };
          sel.onchange = function (e) {
            e.stopPropagation();
            var id = sel.getAttribute('data-loan-action');
            var tx = App.store.getState().transactions.find(function (x) { return x.id === id; });
            if (!tx) return;
            if (sel.value === 'open') {
              if (tx.loanStatus !== 'settled') return;
              App.ui.confirmBox('把「' + (tx.note || tx.counterparty || '这笔借款') + '」恢复为未结清？', async function () {
                await App.loans.reopen(id);
                refresh();
              });
              return;
            }
            if (sel.value === 'partial') {
              var left = App.loans.outstanding(tx);
              App.ui.promptBox('本次结算金额（未结清 ' + App.util.fmtMoney(left) + '）', '例如：500', async function (text) {
                var cents = App.util.toCents(text);
                try {
                  await App.loans.partialRepay(id, cents);
                  App.ui.toast('已部分结算 ' + App.util.fmtMoney(cents));
                  refresh();
                } catch (err) { App.ui.toast(err.message, 'error'); }
              });
              return;
            }
            App.ui.confirmBox('把剩余 ' + App.util.fmtMoney(App.loans.outstanding(tx)) + ' 一次还清并标记已结清？', async function () {
              await App.loans.fullRepay(id);
              refresh();
            });
          };
        });
        // 点整行仍可快速切换结清（带确认），兼容原来的操作习惯
        body.querySelectorAll('[data-loan-tx]').forEach(function (row) {
          row.onclick = function () {
            var id = row.getAttribute('data-loan-tx');
            var tx = App.store.getState().transactions.find(function (x) { return x.id === id; });
            if (!tx) return;
            var willSettle = tx.loanStatus !== 'settled';
            App.ui.confirmBox('把「' + (tx.note || tx.counterparty || '这笔借款') + '」标记为' +
              (willSettle ? '已结清' : '未结清') + '？', async function () {
              await App.loans.toggleStatus(id);
              refresh();
            });
          };
        });
      });
  }

  function openRates() {
    // 重开时先关掉旧的汇率弹窗，避免叠两层
    Array.prototype.slice.call(document.querySelectorAll('.sheet-mask')).forEach(function (m) {
      var head = m.querySelector('.sheet-head span');
      if (head && head.textContent === '汇率管理') m.remove();
    });
    var rates = App.store.getState().exchangeRates;
    var html = '<div class="muted" style="font-size:12px;margin-bottom:10px">汇率表示 1 单位外币 = 多少 CNY。可添加任意币种，不用固定那几种。</div>';
    rates.forEach(function (r) {
      html += '<div class="rate-row"><label class="field" style="flex:1;margin-bottom:6px"><span>' + App.util.escapeHtml(r.currency) +
        (r.currency === 'CNY' ? '（本位币）' : '') + '</span><input type="number" step="0.0001" data-rate="' + App.util.escapeHtml(r.currency) + '" value="' + r.rateToCNY + '"></label>' +
        (r.currency === 'CNY' ? '' : '<button class="link-btn" data-delrate="' + App.util.escapeHtml(r.currency) + '">删除</button>') + '</div>';
    });
    html += '<button class="btn-ghost" id="add-cur" style="width:100%;margin-top:8px">+ 新增币种</button>' +
      '<button class="btn-primary" id="save-rates" style="width:100%;margin-top:12px">保存汇率</button>' +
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
      body.querySelector('#add-cur').onclick = function () {
        App.ui.sheet('新增币种',
          '<label class="field"><span>币种代码（3 位大写字母，如 AUD、GBP）</span><input id="cur-code" maxlength="3" placeholder="AUD"></label>' +
          '<label class="field"><span>1 单位该币种 = 多少 CNY</span><input id="cur-rate" type="number" step="0.0001" placeholder="例如 4.7"></label>' +
          '<button class="btn-primary" id="cur-save" style="width:100%">添加</button>',
          function (form, mask) {
            form.querySelector('#cur-save').onclick = async function () {
              var code = form.querySelector('#cur-code').value.trim().toUpperCase();
              var rate = Number(form.querySelector('#cur-rate').value);
              if (!/^[A-Z]{3}$/.test(code)) return App.ui.toast('币种代码应为 3 位字母', 'error');
              if (App.store.getState().exchangeRates.some(function (r) { return r.currency === code; })) {
                return App.ui.toast('这个币种已经存在', 'error');
              }
              if (!(rate > 0)) return App.ui.toast('请输入有效汇率', 'error');
              await App.store.save('exchangeRates', { id: 'rate-' + code, currency: code, rateToCNY: rate, builtin: false, updatedAt: Date.now() });
              mask.remove();
              openRates();
              App.ui.toast('已添加 ' + code);
            };
          });
      };
      body.querySelectorAll('[data-delrate]').forEach(function (b) {
        b.onclick = function () {
          var code = b.getAttribute('data-delrate');
          var used = App.store.getState().accounts.some(function (a) { return a.currency === code; });
          if (used) return App.ui.toast('已有账户用这个币种，先改掉那些账户', 'error');
          App.ui.confirmBox('删除币种 ' + code + '？', async function () {
            var r = App.store.getState().exchangeRates.find(function (x) { return x.currency === code; });
            if (r) await App.store.remove('exchangeRates', r.id);
            Array.prototype.slice.call(document.querySelectorAll('.sheet-mask')).forEach(function (m) { m.remove(); });
            openRates();
          });
        };
      });
    });
  }

  App.pages.accounts.openAccountSheet = openAccountSheet;
})(window.App = window.App || {});
