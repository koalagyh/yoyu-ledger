(function (App) {
  'use strict';
  App.pages = App.pages || {};

  // 已导入的账单文件：按文件整份列出，删掉哪份就撤回哪份导入的流水
  function billImportList(state) {
    var ids = App.store.getVisibleLedgerIds();
    var list = (state.billImports || []).filter(function (b) {
      return ids.indexOf(b.ledgerId) >= 0;
    }).sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0); });
    if (!list.length) return '<div class="tx-sub" style="margin-top:10px">还没有导入过账单文件。</div>';
    return '<div class="bill-import-list" id="bill-imports" style="margin-top:12px">' +
      '<div class="tx-sub" style="margin-bottom:2px">已导入的账单文件</div>' +
      list.map(function (b) {
        var when = b.createdAt ? new Date(b.createdAt).toLocaleDateString('zh-CN') : '';
        var parts = [when, (b.count || 0) + ' 笔'];
        if (b.expense) parts.push('支出 ' + App.util.fmtMoney(b.expense));
        if (b.income) parts.push('收入 ' + App.util.fmtMoney(b.income));
        return '<div class="bill-file" data-import="' + b.id + '">' +
          '<div class="bill-file-main">' +
            '<div class="bill-file-name" title="' + App.util.escapeHtml(b.name) + '">' +
              App.util.escapeHtml(b.name) + '</div>' +
            '<div class="tx-sub">' + App.util.escapeHtml(parts.join(' · ')) + '</div></div>' +
          '<button class="link-btn" data-bill-del="' + b.id + '">删除</button></div>';
      }).join('') + '</div>';
  }

  App.pages.mine = function (view) {
    var rules = App.store.getState().recurringRules.filter(function (r) {
      return App.store.getVisibleLedgerIds().indexOf(r.ledgerId) >= 0;
    });
    var list = rules.length ? rules.map(function (r) {
      var tpl = r.template || {};
      return '<div class="rule-row" data-rule="' + r.id + '">' +
        '<div><div>' + App.recurring.ruleLabel(r) + ' · ' + (App.recurring.TYPE_NAMES[tpl.type] || '') + ' ' + App.util.fmtMoney(tpl.amount) + '</div>' +
        '<div class="tx-sub">下次 ' + (r.nextRunDate || '已完成') + ' · ' + (r.status === 'active' ? '进行中' : r.status === 'paused' ? '已暂停' : '已完成') +
        ' · 已生成 ' + (r.generatedCount || 0) + ' 期</div></div>' +
        '<button class="link-btn" data-toggle="' + r.id + '">' + (r.status === 'active' ? '暂停' : '恢复') + '</button>' +
        '<button class="link-btn" data-del="' + r.id + '">删除</button></div>';
    }).join('') : '<div class="empty">暂无周期计划</div>';

    var s = App.store.getState();
    var settings = s.settings || {};
    var visibleCount = App.store.getVisibleLedgerIds().length;
    var modeText = settings.viewMode === 'merged' ? '合并 ' + visibleCount + ' 本' : '只看自己';
    var lastBackup = settings.lastBackupAt
      ? new Date(settings.lastBackupAt).toLocaleString('zh-CN') : '还没有备份过';

    view.innerHTML =
      accountCard() +
      '<div class="card"><h3>周期入账计划</h3><div id="rule-list">' + list + '</div></div>' +
      '<div class="card"><h3>账本管理</h3>' +
        '<div class="tx-sub">' + s.ledgers.length + ' 本账本 · 当前' + modeText + '；勾选多本可合并查看</div>' +
        '<button class="btn-ghost" id="ledger-btn" style="width:100%;margin-top:10px">管理账本</button></div>' +
      '<div class="card"><h3>智能记账</h3>' +
        '<div class="tx-sub">一句话记一笔，或拍凭证自动识别金额；识别结果都能改。</div>' +
        '<button class="btn-ghost" id="ai-record-btn" style="width:100%;margin-top:10px">AI 文字记账</button></div>' +
      '<div class="card"><h3>预算 <span class="muted">' + App.budgets.monthLabel(App.util.dateStr()) + '</span></h3>' +
        '<div class="tx-sub">' + (App.budgets.summary().hasBudget
          ? '已用 ' + App.budgets.summary().percent + '% · ' +
            (App.budgets.summary().over ? '超支 ' : '剩余 ') + App.util.fmtMoney(Math.abs(App.budgets.summary().remaining))
          : '还没设置本月预算') + '</div>' +
        '<button class="btn-ghost" id="budget-btn" style="width:100%;margin-top:10px">设置预算</button></div>' +
      '<div class="card"><h3>自动记账 <span class="muted">' +
        (App.autobook ? App.autobook.pending().length + ' 条待确认' : '') + '</span></h3>' +
        '<div class="tx-sub">微信/支付宝通知先变成草稿，确认后入账，并标注「自动」</div>' +
        '<button class="btn-ghost" id="autobook-btn" style="width:100%;margin-top:10px">自动记账设置 / 待确认</button></div>' +
      '<div class="card"><h3>备份与恢复</h3>' +
        '<div class="tx-sub">' + App.util.escapeHtml(lastBackup) + ' · 支持 .json 备份文件</div>' +
        '<button class="btn-ghost" id="backup-btn" style="width:100%;margin-top:10px">导出 / 恢复</button></div>' +
      '<div class="card"><h3>账单导入</h3>' +
        '<div class="tx-sub">支持微信 / 支付宝导出的 .xlsx 与 .csv；按账单里的付款方式和分类自动落账户、建分类。删除某份账单会撤回它导入的全部流水。</div>' +
        '<button class="btn-ghost" id="bill-btn" style="width:100%;margin-top:10px">导入账单</button>' +
        billImportList(s) + '</div>' +
      '<div class="card legal-card"><h3>关于与条款</h3>' +
        '<div class="tx-sub">' + App.util.escapeHtml((App.legal && App.legal.appName) || '有余') +
          ' · 版本 ' + App.util.escapeHtml(App.version || '2.2.0') + ' · 条款更新 ' +
          App.util.escapeHtml((App.legal && App.legal.updatedAt) || '') + '</div>' +
        '<div class="legal-links">' +
          '<button class="link-btn" id="legal-privacy">隐私政策</button>' +
          '<button class="link-btn" id="legal-terms">用户协议</button>' +
        '</div></div>';

    // 每张卡片统一加「显示全部」：默认正文最多两行，点开再完整展示。
    // 用 DOM 包一层，accountCard 等返回整块 HTML 的地方也不用各改一遍。
    Array.prototype.forEach.call(view.children, function (card) {
      if (!card.classList || !card.classList.contains('card')) return;
      var h3 = card.querySelector('h3');
      var title = h3 ? h3.innerHTML : '';
      if (h3) h3.remove();
      var body = document.createElement('div');
      body.className = 'mine-card-body';
      while (card.firstChild) body.appendChild(card.firstChild);
      var head = document.createElement('div');
      head.className = 'mine-card-head';
      head.innerHTML = '<h3>' + title + '</h3>' +
        '<button class="mine-more" data-mine-more>显示全部</button>';
      card.classList.add('mine-card');
      card.appendChild(head);
      card.appendChild(body);
    });

    if (view.getAttribute('data-mine-fold') !== '1') {
      view.setAttribute('data-mine-fold', '1');
      view.addEventListener('click', function (e) {
        var btn = e.target.closest('[data-mine-more]');
        if (!btn) return;
        e.stopPropagation();
        var card = btn.closest('.mine-card');
        var expanded = card.classList.toggle('expanded');
        btn.textContent = expanded ? '收起' : '显示全部';
      });
    }

    view.querySelectorAll('[data-toggle]').forEach(function (b) {
      b.onclick = async function (e) {
        e.stopPropagation();
        var id = b.getAttribute('data-toggle');
        var r = App.store.getState().recurringRules.find(function (x) { return x.id === id; });
        var next = r.status === 'active' ? 'paused' : 'active';
        if (next === 'active') {
          var nextDate = App.recurring.calcNextDate(r, App.util.dateStr());
          await App.store.save('recurringRules', Object.assign({}, r, { status: next, nextRunDate: nextDate }));
        } else {
          await App.store.save('recurringRules', Object.assign({}, r, { status: next }));
        }
        App.router.go('mine');
      };
    });
    view.querySelectorAll('[data-del]').forEach(function (b) {
      b.onclick = function (e) {
        e.stopPropagation();
        var id = b.getAttribute('data-del');
        App.ui.confirmBox('删除这个周期计划？已生成的流水会保留。', async function () {
          await App.store.remove('recurringRules', id);
          App.router.go('mine');
        });
      };
    });
    var aiRecord = view.querySelector('#ai-record-btn');
    if (aiRecord) aiRecord.onclick = function () { App.pages.record.openAI(); };
    var budget = view.querySelector('#budget-btn');
    if (budget) budget.onclick = function () { App.pages.budgets && App.pages.budgets.openPanel(); };
    var autobook = view.querySelector('#autobook-btn');
    if (autobook) autobook.onclick = function () { App.pages.autobook && App.pages.autobook.openPanel(); };
    var backup = view.querySelector('#backup-btn');
    if (backup) backup.onclick = function () { App.pages.backup && App.pages.backup.openPanel(); };
    var ledger = view.querySelector('#ledger-btn');
    if (ledger) ledger.onclick = function () { App.pages.ledgers.openPanel(); };
    var bill = view.querySelector('#bill-btn');
    if (bill) bill.onclick = function () { App.pages.billimport && App.pages.billimport.openPanel(); };
    view.querySelectorAll('[data-bill-del]').forEach(function (btn) {
      btn.onclick = function (e) {
        e.stopPropagation();
        var id = btn.getAttribute('data-bill-del');
        var imp = (App.store.getState().billImports || []).find(function (x) { return x.id === id; });
        if (!imp) return;
        App.ui.confirmBox('删除「' + imp.name + '」导入的 ' + (imp.count || 0) +
          ' 笔流水？账户余额会一并还原，之后可以重新导入。', function () {
          App.billimport.removeImport(id).then(function (r) {
            var msg = '已删除 ' + r.removed + ' 笔导入流水';
            if (r.accounts.length) msg += '，回收账户 ' + r.accounts.length + ' 个';
            if (r.categories.length) msg += '，回收分类 ' + r.categories.length + ' 个';
            App.ui.toast(msg);
            App.router.go('mine');
          }).catch(function (err) {
            App.ui.toast('删除失败：' + err.message, 'error');
          });
        });
      };
    });
    var account = view.querySelector('#account-btn');
    if (account) account.onclick = function () { App.pages.account.openPanel(); };
    var privacy = view.querySelector('#legal-privacy');
    if (privacy) privacy.onclick = function () { openLegal('privacy'); };
    var terms = view.querySelector('#legal-terms');
    if (terms) terms.onclick = function () { openLegal('terms'); };
  };

  // 条款页：内容来自 js/legal.js，和提交商店的 PRIVACY.md / TERMS.md 同源
  function openLegal(kind) {
    var doc = App.legal && App.legal[kind];
    if (!doc) return App.ui.toast('条款内容未加载', 'error');
    var html = '<div class="legal-body">' +
      '<div class="tx-sub">更新日期：' + App.util.escapeHtml(App.legal.updatedAt) + '</div>' +
      '<p class="legal-summary">' + App.util.escapeHtml(doc.summary) + '</p>' +
      doc.sections.map(function (s) {
        return '<h4>' + App.util.escapeHtml(s.h) + '</h4>' +
          (s.p || []).map(function (p) { return '<p>' + App.util.escapeHtml(p) + '</p>'; }).join('') +
          (s.list && s.list.length
            ? '<ul>' + s.list.map(function (i) { return '<li>' + App.util.escapeHtml(i) + '</li>'; }).join('') + '</ul>'
            : '');
      }).join('') +
      '<div class="tx-sub" style="margin-top:12px">' + App.util.escapeHtml(App.legal.contactNote) +
        (App.legal.contactEmail ? App.util.escapeHtml(App.legal.contactEmail) : '（上线前填写）') + '</div>' +
      '</div>';
    App.ui.sheet(doc.title, html);
  }

  // 「我的」顶部的账号卡：未登录只给一个入口，登录后显示手机号与同步状态
  // 功能未开放时整块不渲染，界面上不留一个点进去发现没开通的入口
  function accountCard() {
    if (!App.cloud || !App.cloud.enabled || !App.cloud.enabled()) return '';
    var st = App.cloud.status() || { loggedIn: false };
    if (!st.loggedIn) {
      return '<div class="card"><h3>账号与同步</h3>' +
        '<div class="tx-sub">登录后换手机，用同一手机号就能把历史记录拉回来。</div>' +
        '<button class="btn-ghost" id="account-btn" style="width:100%;margin-top:10px">登录 / 注册</button></div>';
    }
    var last = st.lastSyncAt ? new Date(st.lastSyncAt).toLocaleString('zh-CN') : '还没同步过';
    return '<div class="card"><h3>账号与同步 <span class="muted">' + App.util.escapeHtml(st.maskedPhone) + '</span></h3>' +
      '<div class="row"><span class="muted">上次同步</span><span>' + App.util.escapeHtml(last) + '</span></div>' +
      '<div class="row" style="margin-top:6px"><span class="muted">待同步</span><span>' + st.pending + ' 条</span></div>' +
      '<div class="row" style="margin-top:6px"><span class="muted">云端</span><span>' + App.util.escapeHtml(st.adapterLabel) + '</span></div>' +
      (st.isRealCloud ? '' : '<div class="tx-sub" style="margin-top:6px">还没配置云环境，账号与同步目前只在本机演练，数据不会离开这台设备。</div>') +
      '<button class="btn-ghost" id="account-btn" style="width:100%;margin-top:10px">账号设置</button></div>';
  }

  // 账号弹层：登录 / 注册、立即同步、换绑手机号、退出
  App.pages.account = {
    openPanel: function () {
      if (!App.cloud.enabled || !App.cloud.enabled()) return null;
      var st = App.cloud.status();
      if (st.loggedIn) return openLoggedIn(st);
      return openAuth('login');
    }
  };

  function openAuth(mode) {
    var isRegister = mode === 'register';
    var isCode = mode === 'code';
    var needCode = isRegister || isCode;
    var title = isRegister ? '注册账号' : (isCode ? '验证码登录' : '登录账号');
    var intro = isRegister
      ? '注册后本机账本会自动上传；换手机用同一手机号登录即可拉回。'
      : isCode
        ? '手机号没注册过会自动建号，不用设密码。换手机用同一号码收码就能拉回记录。'
        : '登录后换设备用同一手机号，历史记录自动同步回来。';
    var html =
      '<div class="tx-sub" style="margin-bottom:10px">' + intro + '</div>' +
      '<label class="field"><span>手机号</span><input id="ac-phone" type="tel" inputmode="numeric" maxlength="11" placeholder="11 位手机号"></label>' +
      (needCode
        ? '<div class="field"><span>验证码</span><div class="row" style="gap:8px">' +
            '<input id="ac-code" inputmode="numeric" maxlength="6" placeholder="6 位验证码" style="flex:1">' +
            '<button class="btn-ghost" id="ac-send" style="white-space:nowrap">发送验证码</button></div></div>'
        : '') +
      (isCode ? '' : '<label class="field"><span>密码</span><input id="ac-pwd" type="password" placeholder="至少 6 位"></label>') +
      '<button class="btn-primary" id="ac-submit" style="width:100%;margin-top:10px">' + (isRegister ? '注册并登录' : '登录') + '</button>' +
      '<button class="btn-ghost" id="ac-switch" style="width:100%;margin-top:8px">' +
        (isRegister ? '已有账号？去登录' : (isCode ? '用密码登录' : '没有账号？注册一个')) + '</button>' +
      (isCode ? '' : '<button class="btn-ghost" id="ac-code-mode" style="width:100%;margin-top:8px">用验证码登录（免密码）</button>') +
      '<div class="tx-sub" id="ac-hint" style="margin-top:8px"></div>';

    App.ui.sheet(title, html, function (body, mask) {
      var hint = body.querySelector('#ac-hint');
      var btn = body.querySelector('#ac-submit');
      var sendBtn = body.querySelector('#ac-send');
      body.querySelector('#ac-switch').onclick = function () {
        mask.remove();
        openAuth(isRegister ? 'login' : 'register');
      };
      var codeModeBtn = body.querySelector('#ac-code-mode');
      if (codeModeBtn) {
        codeModeBtn.onclick = function () {
          mask.remove();
          openAuth('code');
        };
      }
      if (sendBtn) {
        sendBtn.onclick = function () {
          var phone = body.querySelector('#ac-phone').value.trim();
          sendBtn.disabled = true;
          hint.textContent = '正在发送验证码…';
          // 注册和登录用不同用途的验证码，云端分开存，互不顶掉
          App.cloud.requestCode(phone, isRegister ? 'register' : 'login').then(function (r) {
            // 演练模式没有短信通道，直接把验证码回显出来并填好
            if (r.devCode) {
              hint.textContent = '演练模式验证码：' + r.devCode;
              body.querySelector('#ac-code').value = r.devCode;
            } else {
              hint.textContent = '验证码已发送，5 分钟内有效';
            }
            sendBtn.disabled = false;
          }).catch(function (e) {
            hint.textContent = e.message;
            sendBtn.disabled = false;
          });
        };
      }
      btn.onclick = function () {
        var phone = body.querySelector('#ac-phone').value.trim();
        var pwdEl = body.querySelector('#ac-pwd');
        var pwd = pwdEl ? pwdEl.value : '';
        var codeEl = body.querySelector('#ac-code');
        var code = codeEl ? codeEl.value.trim() : '';
        btn.disabled = true;
        hint.textContent = isRegister ? '正在注册…' : '正在登录…';
        var task = isRegister
          ? App.cloud.register(phone, pwd, code)
          : (isCode ? App.cloud.loginByCode(phone, code) : App.cloud.login(phone, pwd));
        task.then(function (r) {
          hint.textContent = '正在同步…';
          return App.cloud.syncNow().then(function (sync) {
            return { sync: sync, auth: r };
          });
        }).then(function (res) {
          mask.remove();
          var sync = res.sync || {};
          var prefix = res.auth && res.auth.isNew ? '新账号已创建，' : '已登录，';
          App.ui.toast(prefix + '同步 ' + (sync.pushed || 0) + ' 条，拉回 ' + (sync.pulled || 0) + ' 条');
          App.router.go('mine');
        }).catch(function (e) {
          btn.disabled = false;
          hint.textContent = e.message;
        });
      };
    });
  }

  function openLoggedIn(st) {
    var last = st.lastSyncAt ? new Date(st.lastSyncAt).toLocaleString('zh-CN') : '还没同步过';
    var html =
      '<div class="row"><span class="muted">手机号</span><span>' + App.util.escapeHtml(st.maskedPhone) + '</span></div>' +
      '<div class="row" style="margin-top:6px"><span class="muted">上次同步</span><span>' + App.util.escapeHtml(last) + '</span></div>' +
      '<div class="row" style="margin-top:6px"><span class="muted">待同步</span><span id="ac-pending">' + st.pending + ' 条</span></div>' +
      '<div class="row" style="margin-top:6px"><span class="muted">云端</span><span>' + App.util.escapeHtml(st.adapterLabel) + '</span></div>' +
      (st.isRealCloud ? '' : '<div class="tx-sub" style="margin-top:6px">当前未配置云环境，同步只在本机演练，数据不会上传。</div>') +
      '<button class="btn-primary" id="ac-sync" style="width:100%;margin-top:12px">立即同步</button>' +
      '<button class="btn-ghost" id="ac-rebind" style="width:100%;margin-top:8px">换绑手机号</button>' +
      '<button class="btn-ghost" id="ac-logout" style="width:100%;margin-top:8px">退出登录</button>' +
      '<button class="btn-ghost" id="ac-delete" style="width:100%;margin-top:8px;color:#dc2626">注销账号</button>' +
      '<div class="tx-sub" id="ac-hint" style="margin-top:8px">退出登录不会删除本机账本，只是不再往云端同步。</div>';

    App.ui.sheet('账号与同步', html, function (body, mask) {
      var hint = body.querySelector('#ac-hint');
      var syncBtn = body.querySelector('#ac-sync');
      syncBtn.onclick = function () {
        syncBtn.disabled = true;
        hint.textContent = '正在同步…';
        App.cloud.syncNow().then(function (r) {
          syncBtn.disabled = false;
          hint.textContent = '同步完成：上传 ' + r.pushed + ' 条，拉回 ' + r.pulled + ' 条';
          body.querySelector('#ac-pending').textContent = App.cloud.status().pending + ' 条';
          App.router.go('mine');
        }).catch(function (e) {
          syncBtn.disabled = false;
          hint.textContent = '同步失败：' + e.message;
        });
      };
      body.querySelector('#ac-rebind').onclick = function () { mask.remove(); openRebind(); };
      body.querySelector('#ac-delete').onclick = function () { mask.remove(); openDeleteAccount(st); };
      body.querySelector('#ac-logout').onclick = function () {
        App.cloud.logout().then(function () {
          mask.remove();
          App.ui.toast('已退出登录，本机账本保留');
          App.router.go('mine');
        });
      };
    });
  }

  function openRebind() {
    var html =
      '<div class="tx-sub" style="margin-bottom:10px">换绑只改手机号，账号和历史记录都不动。换完后用新手机号登录。</div>' +
      '<label class="field"><span>新手机号</span><input id="rb-phone" type="tel" inputmode="numeric" maxlength="11" placeholder="11 位手机号"></label>' +
      '<button class="btn-ghost" id="rb-send" style="width:100%;margin-top:6px">发送验证码</button>' +
      '<label class="field"><span>验证码</span><input id="rb-code" inputmode="numeric" maxlength="6" placeholder="6 位验证码"></label>' +
      '<button class="btn-primary" id="rb-submit" style="width:100%;margin-top:10px">确认换绑</button>' +
      '<div class="tx-sub" id="rb-hint" style="margin-top:8px"></div>';

    App.ui.sheet('换绑手机号', html, function (body, mask) {
      var hint = body.querySelector('#rb-hint');
      body.querySelector('#rb-send').onclick = function () {
        var phone = body.querySelector('#rb-phone').value.trim();
        App.cloud.requestCode(phone, 'bind').then(function (r) {
          // 演练模式没有短信通道，直接把验证码显示出来
          hint.textContent = r.devCode ? '演练模式验证码：' + r.devCode : '验证码已发送';
          if (r.devCode) body.querySelector('#rb-code').value = r.devCode;
        }).catch(function (e) { hint.textContent = e.message; });
      };
      body.querySelector('#rb-submit').onclick = function () {
        var phone = body.querySelector('#rb-phone').value.trim();
        var code = body.querySelector('#rb-code').value.trim();
        App.cloud.bindPhone(phone, code).then(function () {
          mask.remove();
          App.ui.toast('已换绑，下次用 ' + App.cloud.maskPhone(phone) + ' 登录');
          App.router.go('mine');
        }).catch(function (e) { hint.textContent = e.message; });
      };
    });
  }

  function openDeleteAccount(st) {
    // 验证码登录建出来的账号本来没有密码，不能拿密码挡住注销
    var noPwd = !!st && st.hasPassword === false;
    var html =
      '<div class="tx-sub" style="margin-bottom:10px">注销会删除云端的账号、手机号绑定与全部账本记录，本机数据同时清空，' +
        '且无法恢复。建议先到「备份与恢复」导出一份 JSON。</div>' +
      (noPwd
        ? '<div class="tx-sub" style="margin-bottom:10px">这个账号用验证码登录，没有设置密码，确认后直接注销。</div>'
        : '<label class="field"><span>输入密码确认</span><input id="del-pwd" type="password" placeholder="登录密码"></label>') +
      '<button class="btn-primary" id="del-submit" style="width:100%;margin-top:10px;background:#dc2626;border-color:#dc2626">确认注销</button>' +
      '<div class="tx-sub" id="del-hint" style="margin-top:8px"></div>';

    App.ui.sheet('注销账号', html, function (body, mask) {
      var hint = body.querySelector('#del-hint');
      var btn = body.querySelector('#del-submit');
      btn.onclick = function () {
        var pwdEl = body.querySelector('#del-pwd');
        var pwd = pwdEl ? pwdEl.value : '';
        if (!noPwd && !pwd) { hint.textContent = '请输入密码'; return; }
        btn.disabled = true;
        hint.textContent = '正在注销…';
        App.cloud.deleteAccount(pwd).then(function () {
          mask.remove();
          App.ui.toast('账号已注销，本机数据已清空');
          App.router.go('mine');
        }).catch(function (e) {
          btn.disabled = false;
          hint.textContent = e.message;
        });
      };
    });
  }

  // 账本管理：独立模块。勾选多本 = 合并查看（金额相加、标注来源）
  App.pages.ledgers = {
    openPanel: function () {
      var state = App.store.getState();
      var settings = state.settings || {};
      var visible = App.store.getVisibleLedgerIds();
      var merged = settings.viewMode === 'merged';
      var rows = state.ledgers.map(function (l) {
        var checked = visible.indexOf(l.id) >= 0;
        var txCount = state.transactions.filter(function (t) { return t.ledgerId === l.id; }).length;
        var accCount = state.accounts.filter(function (a) { return a.ledgerId === l.id && !a.archived; }).length;
        return '<label class="ledger-row">' +
          '<input type="checkbox" data-ledger-check="' + l.id + '"' + (checked ? ' checked' : '') + '>' +
          '<div class="ledger-info"><div>' + App.util.escapeHtml(l.name) +
            (l.source === 'imported' ? ' <span class="ledger-tag">导入</span>' : '') +
            (l.id === settings.activeLedgerId ? ' <span class="ledger-tag self">当前</span>' : '') +
          '</div><div class="tx-sub">' + accCount + ' 个账户 · ' + txCount + ' 笔流水</div></div></label>';
      }).join('');

      var html =
        '<div class="tx-sub" style="margin-bottom:10px">勾选多个账本即合并查看：账户余额与收支会相加，每条记录会标注来自哪个账本。右上角按钮可随时切换「只看自己 / 合并」。</div>' +
        '<div class="card">' + (rows || '<div class="empty">还没有账本</div>') + '</div>' +
        '<div class="row" style="margin-bottom:8px"><span class="muted">当前视图</span><span id="lg-mode">' +
          (merged ? '合并 ' + visible.length + ' 本' : '只看自己') + '</span></div>' +
        '<button class="btn-ghost" id="lg-import" style="width:100%">导入他人账本（.json 备份文件）</button>';

      App.ui.sheet('账本管理', html, function (body, mask) {
        body.querySelectorAll('[data-ledger-check]').forEach(function (cb) {
          cb.onchange = async function () {
            var ids = Array.prototype.map.call(body.querySelectorAll('[data-ledger-check]:checked'), function (c) {
              return c.getAttribute('data-ledger-check');
            });
            if (!ids.length) { cb.checked = true; return App.ui.toast('至少保留一个账本', 'error'); }
            var patch = { selectedLedgerIds: ids, viewMode: ids.length > 1 ? 'merged' : 'split' };
            if (ids.length === 1) patch.activeLedgerId = ids[0];
            await App.store.saveSettings(patch);
            mask.remove();
            App.router.go('mine');
            App.pages.ledgers.openPanel();
          };
        });
        body.querySelector('#lg-import').onclick = function () {
          var inp = document.createElement('input');
          inp.type = 'file'; inp.accept = '.json,application/json';
          inp.onchange = function () {
            var f = inp.files[0]; if (!f) return;
            App.backup.readFile(f).then(function (p) { return App.backup.importLedger(p); }).then(function (l) {
              App.ui.toast('已导入账本：' + l.name);
              mask.remove();
              App.router.go('mine');
              App.pages.ledgers.openPanel();
            }).catch(function (e) { App.ui.toast('导入失败：' + e.message, 'error'); });
          };
          inp.click();
        };
      });
    }
  };
})(window.App = window.App || {});
