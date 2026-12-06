(function (App) {
  'use strict';

  // 账号会话只存 token 与手机号，密码不落地
  var SESSION_KEY = 'ledger-app:session';
  var PHONE_RE = /^1[3-9]\d{9}$/;

  var session = null;
  var adapter = null;
  var syncing = null;

  /* ---------------- 会话 ---------------- */

  function loadSession() {
    if (session) return session;
    try {
      var raw = localStorage.getItem(SESSION_KEY);
      session = raw ? JSON.parse(raw) : null;
    } catch (e) { session = null; }
    return session;
  }

  function saveSession(s) {
    session = s;
    try {
      if (s) localStorage.setItem(SESSION_KEY, JSON.stringify(s));
      else localStorage.removeItem(SESSION_KEY);
    } catch (e) { }
    return session;
  }

  function maskPhone(phone) {
    if (!phone || phone.length < 7) return phone || '';
    return phone.slice(0, 3) + '****' + phone.slice(-4);
  }

  /* ---------------- 功能开关 ---------------- */
  // 账号与多设备同步暂时不对外开放：代码与测试都保留，只是「我的」里不再给入口，
  // 避免用户注册后发现云端没开通。要重新启用，在 index.html 里加一行：
  //   <script>window.LEDGER_CLOUD_ENABLED = true;</script>
  var FEATURE_DEFAULT = false;

  function featureEnabled() {
    if (typeof window.LEDGER_CLOUD_ENABLED === 'boolean') return window.LEDGER_CLOUD_ENABLED;
    return FEATURE_DEFAULT;
  }

  /* ---------------- 本机演练适配器 ---------------- */
  // 没有配置真实云环境时使用：接口和云端一致，数据只存在本机，
  // 用来把「注册/登录/换绑/同步」整条链路跑通，不会假装已经上传。

  function mockAdapter() {
    var MEM = {};
    var PREFIX = 'ledger-app:mock-cloud:';

    function read(k) {
      try {
        var raw = localStorage.getItem(PREFIX + k);
        if (raw) return JSON.parse(raw);
      } catch (e) { }
      return MEM[k] || null;
    }
    function write(k, v) {
      MEM[k] = v;
      try { localStorage.setItem(PREFIX + k, JSON.stringify(v)); } catch (e) { }
    }

    function accounts() { return read('accounts') || {}; }
    function dataOf(id) {
      return read('data:' + id) || { records: {}, seq: 0 };
    }

    return {
      name: 'local-mock',
      label: '本机演练（未上云）',

      register: function (phone, password, code) {
        var list = accounts();
        if (list[phone]) return Promise.reject(new Error('这个手机号已经注册过了，直接登录即可'));
        // 与真实云端保持一致：注册必须证明手机号是自己的
        var codes = read('codes') || {};
        var rec = codes[phone];
        if (!rec || rec.purpose !== 'register') return Promise.reject(new Error('请先获取验证码'));
        if (rec.code !== String(code || '')) return Promise.reject(new Error('验证码不对'));
        delete codes[phone];
        write('codes', codes);
        var id = 'acc_' + App.util.uid();
        // 演练模式：密码只存在本机 localStorage；真实云端只存 scrypt 哈希
        list[phone] = { id: id, phone: phone, password: password, createdAt: Date.now() };
        write('accounts', list);
        write('data:' + id, { records: {}, seq: 0 });
        return Promise.resolve({ accountId: id, token: id, phone: phone });
      },

      login: function (phone, password) {
        var acc = accounts()[phone];
        if (!acc || acc.password !== password) return Promise.reject(new Error('手机号或密码不对'));
        return Promise.resolve({ accountId: acc.id, token: acc.id, phone: acc.phone });
      },

      // 验证码直登：和云端一致，手机号没注册过就当场建号（没有密码）
      loginByCode: function (phone, code) {
        var codes = read('codes') || {};
        var rec = codes[phone];
        if (!rec || rec.purpose !== 'login') return Promise.reject(new Error('请先获取验证码'));
        if (rec.code !== String(code || '')) return Promise.reject(new Error('验证码不对'));
        delete codes[phone];
        write('codes', codes);
        var list = accounts();
        var acc = list[phone];
        var isNew = false;
        if (!acc) {
          acc = { id: 'acc_' + App.util.uid(), phone: phone, password: null, createdAt: Date.now() };
          list[phone] = acc;
          write('accounts', list);
          write('data:' + acc.id, { records: {}, seq: 0 });
          isNew = true;
        }
        return Promise.resolve({ accountId: acc.id, token: acc.id, phone: acc.phone, isNew: isNew });
      },

      requestCode: function (phone, purpose) {
        var code = String(Math.floor(100000 + Math.random() * 900000));
        var codes = read('codes') || {};
        codes[phone] = { code: code, purpose: purpose || 'bind', at: Date.now() };
        write('codes', codes);
        // 演练模式没有短信通道，直接把码回给界面显示
        return Promise.resolve({ ok: true, devCode: code });
      },

      bindPhone: function (token, newPhone, code) {
        var list = accounts();
        var codes = read('codes') || {};
        var rec = codes[newPhone];
        if (!rec || rec.purpose !== 'bind') return Promise.reject(new Error('请先获取验证码'));
        if (rec.code !== String(code)) return Promise.reject(new Error('验证码不对'));
        var owner = list[newPhone];
        if (owner && owner.id !== token) return Promise.reject(new Error('这个手机号已经绑了别的账号'));
        var oldPhone = null;
        Object.keys(list).forEach(function (p) { if (list[p].id === token) oldPhone = p; });
        if (!oldPhone) return Promise.reject(new Error('账号不存在'));
        var acc = list[oldPhone];
        delete list[oldPhone];
        acc.phone = newPhone;
        list[newPhone] = acc;
        write('accounts', list);
        // 关键：换绑只改手机号，accountId 不变，历史数据自然跟着账号走
        return Promise.resolve({ ok: true, accountId: acc.id, phone: newPhone });
      },

      deleteAccount: function (token, password) {
        var list = accounts();
        var phone = null;
        Object.keys(list).forEach(function (p) { if (list[p].id === token) phone = p; });
        if (!phone) return Promise.reject(new Error('账号不存在'));
        // 验证码直登建出来的号本来就没有密码，不该拿密码卡住注销
        if (list[phone].password && list[phone].password !== password) {
          return Promise.reject(new Error('密码不对，无法注销'));
        }
        delete list[phone];
        write('accounts', list);
        write('data:' + token, { records: {}, seq: 0 });
        return Promise.resolve({ ok: true });
      },

      push: function (token, changes) {
        var d = dataOf(token);
        var assigned = [];
        (changes || []).forEach(function (c) {
          d.seq += 1;
          var rec = { store: c.store, recordId: c.recordId, op: c.op, data: c.data || null, at: c.at || Date.now(), seq: d.seq };
          d.records[c.store + '|' + c.recordId] = rec;
          assigned.push({ store: c.store, recordId: c.recordId, seq: d.seq });
        });
        write('data:' + token, d);
        return Promise.resolve({ seq: d.seq, assigned: assigned });
      },

      pull: function (token, since) {
        var d = dataOf(token);
        var list = Object.keys(d.records).map(function (k) { return d.records[k]; })
          .filter(function (r) { return r.seq > (since || 0); })
          .sort(function (a, b) { return a.seq - b.seq; });
        return Promise.resolve({ changes: list, seq: d.seq, hasMore: false });
      },

      _reset: function () {
        try {
          Object.keys(localStorage).forEach(function (k) {
            if (k.indexOf(PREFIX) === 0) localStorage.removeItem(k);
          });
        } catch (e) { }
        MEM = {};
      }
    };
  }

  /* ---------------- 真实云端适配器（CloudBase 云函数） ----------------
   * 配置 window.LEDGER_CLOUD = { endpoint: 'https://xxx.service.tcloudbase.com/ledger' }
   * 后启用。云函数负责短信验证码、密码校验、增量存取，前端只带 token。
   */

  function cloudbaseAdapter(cfg) {
    function call(action, payload) {
      return fetch(cfg.endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(Object.assign({ action: action }, payload || {}))
      }).then(function (r) {
        return r.json().then(function (body) {
          if (!r.ok || (body && body.error)) throw new Error((body && body.error) || ('云端返回 ' + r.status));
          return body;
        });
      });
    }
    return {
      name: 'cloudbase',
      label: cfg.label || '腾讯云开发',
      register: function (phone, password, code) { return call('register', { phone: phone, password: password, code: code }); },
      login: function (phone, password) { return call('login', { phone: phone, password: password }); },
      loginByCode: function (phone, code) { return call('loginByCode', { phone: phone, code: code }); },
      requestCode: function (phone, purpose) { return call('requestCode', { phone: phone, purpose: purpose }); },
      bindPhone: function (token, newPhone, code) { return call('bindPhone', { token: token, phone: newPhone, code: code }); },
      deleteAccount: function (token, password) { return call('deleteAccount', { token: token, password: password }); },
      push: function (token, changes) { return call('push', { token: token, changes: changes }); },
      pull: function (token, since) { return call('pull', { token: token, since: since }); }
    };
  }

  function currentAdapter() {
    if (adapter) return adapter;
    var cfg = window.LEDGER_CLOUD;
    adapter = (cfg && cfg.endpoint) ? cloudbaseAdapter(cfg) : mockAdapter();
    return adapter;
  }

  function useAdapter(a) { adapter = a; return adapter; }

  /* ---------------- 账号 ---------------- */

  function checkPhone(phone) {
    if (!PHONE_RE.test(String(phone || ''))) throw new Error('请输入 11 位手机号');
  }

  function checkPassword(pwd) {
    if (!pwd || String(pwd).length < 6) throw new Error('密码至少 6 位');
  }

  function register(phone, password, code) {
    return Promise.resolve().then(function () {
      checkPhone(phone); checkPassword(password);
      if (!code) throw new Error('请先获取并填写验证码');
      return currentAdapter().register(String(phone), String(password), String(code));
    }).then(function (r) {
      saveSession({ accountId: r.accountId, token: r.token, phone: r.phone, hasPassword: true, lastSeq: 0, lastSyncAt: 0, createdAt: Date.now() });
      return session;
    });
  }

  function login(phone, password) {
    return Promise.resolve().then(function () {
      checkPhone(phone);
      return currentAdapter().login(String(phone), String(password));
    }).then(function (r) {
      saveSession({ accountId: r.accountId, token: r.token, phone: r.phone, hasPassword: true, lastSeq: 0, lastSyncAt: 0, createdAt: Date.now() });
      return session;
    });
  }

  // 验证码直登：不设密码，换设备只要手机还能收码就能进
  function loginByCode(phone, code) {
    return Promise.resolve().then(function () {
      checkPhone(phone);
      if (!code) throw new Error('请输入验证码');
      return currentAdapter().loginByCode(String(phone), String(code));
    }).then(function (r) {
      var s = { accountId: r.accountId, token: r.token, phone: r.phone, hasPassword: false, lastSeq: 0, lastSyncAt: 0, createdAt: Date.now() };
      saveSession(s);
      return Object.assign({}, s, { isNew: !!r.isNew });
    });
  }

  function logout() {
    saveSession(null);
    return Promise.resolve(null);
  }

  function requestCode(phone, purpose) {
    return Promise.resolve().then(function () {
      checkPhone(phone);
      return currentAdapter().requestCode(String(phone), purpose || 'bind');
    });
  }

  function bindPhone(newPhone, code) {
    return Promise.resolve().then(function () {
      var s = loadSession();
      if (!s) throw new Error('请先登录');
      checkPhone(newPhone);
      return currentAdapter().bindPhone(s.token, String(newPhone), String(code || ''));
    }).then(function (r) {
      saveSession(Object.assign({}, session, { phone: r.phone || newPhone }));
      return session;
    });
  }

  // 注销：云端删账号，本机也清空，不给「以为删了其实还在」留余地
  function deleteAccount(password) {
    return Promise.resolve().then(function () {
      var s = loadSession();
      if (!s) throw new Error('请先登录');
      // 验证码账号没有密码，注销时不该被「请输入密码」挡住
      if (!password && s.hasPassword !== false) throw new Error('请输入密码确认注销');
      return currentAdapter().deleteAccount(s.token, String(password));
    }).then(function () {
      return App.db.clearAll();
    }).then(function () {
      saveSession(null);
      return App.store.load();
    }).then(function () {
      return { ok: true };
    });
  }

  /* ---------------- 同步 ---------------- */

  // 首次登录时把本地全部数据当作一次「全量推送」，不用重写备份格式
  function snapshotChanges() {
    var state = App.store.getState();
    var now = Date.now();
    var list = [];
    if (state.settings) {
      list.push({ store: 'settings', recordId: 'settings', op: 'put', data: state.settings, at: state.settings.updatedAt || now });
    }
    App.db.STORES.forEach(function (store) {
      if (store === 'settings') return;
      (state[store] || []).forEach(function (rec) {
        if (!rec || !rec.id) return;
        list.push({ store: store, recordId: rec.id, op: 'put', data: rec, at: rec.updatedAt || rec.createdAt || now });
      });
    });
    return list;
  }

  function status() {
    var s = loadSession();
    var a = currentAdapter();
    return {
      loggedIn: !!s,
      phone: s ? s.phone : '',
      maskedPhone: s ? maskPhone(s.phone) : '',
      accountId: s ? s.accountId : '',
      hasPassword: s ? s.hasPassword !== false : true,
      lastSeq: s ? (s.lastSeq || 0) : 0,
      lastSyncAt: s ? (s.lastSyncAt || 0) : 0,
      adapter: a.name,
      adapterLabel: a.label,
      isRealCloud: a.name !== 'local-mock',
      pending: s ? App.store.pendingChanges().length : 0
    };
  }

  // 新设备首次打开会 seed 一本默认账本；用户没记过账、也没加过账户/分类时，
  // 登录后先把这本空壳清掉，否则云端数据回来会变成两本账本。
  function isFreshSeed() {
    var st = App.store.getState();
    if ((st.transactions || []).length) return false;
    if ((st.ledgers || []).length !== 1) return false;
    if ((st.budgets || []).length) return false;
    if ((st.recurringRules || []).length) return false;
    if ((st.adjustments || []).length) return false;
    var lid = st.ledgers[0].id;
    var accs = (st.accounts || []).filter(function (a) { return a.ledgerId === lid; });
    var cats = (st.categories || []).filter(function (c) { return c.ledgerId === lid; });
    // 账户或分类比默认的多，说明用户动过，不能清
    if (accs.length > App.model.createDefaultAccounts(lid).length) return false;
    if (cats.length > App.model.createDefaultCategories(lid).length) return false;
    return true;
  }

  // 云函数单次最多收 1000 条，这里按 200 一批，账本很大时也不会一次传爆
  var PUSH_BATCH = 200;
  var PULL_PAGE_MAX = 50;

  function chunk(list, size) {
    var out = [];
    for (var i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
    return out;
  }

  // 凭证图片是 Blob，JSON 序列化会变成 {}，而且图片本来就不走同步主链路：
  // 上传前把 photo 去掉，避免另一端收到一条「有凭证但打不开」的脏数据
  function forCloud(change) {
    if (!change || !change.data) return change;
    var photo = change.data.photo;
    if (!photo || typeof photo === 'string') return change;
    var data = Object.assign({}, change.data);
    delete data.photo;
    return Object.assign({}, change, { data: data });
  }

  function pushAll(a, token, changes) {
    var assigned = [];
    return chunk(changes.map(forCloud), PUSH_BATCH).reduce(function (p, part) {
      return p.then(function () { return a.push(token, part); }).then(function (r) {
        assigned = assigned.concat((r && r.assigned) || []);
      });
    }, Promise.resolve()).then(function () { return assigned; });
  }

  // 一页最多 500 条，hasMore 为真就继续拉，直到追平云端
  function pullAll(a, token, since) {
    var all = [];
    var cursor = since || 0;
    var pages = 0;
    function step() {
      return a.pull(token, cursor).then(function (r) {
        all = all.concat(r.changes || []);
        cursor = r.seq || cursor;
        pages += 1;
        if (r.hasMore && pages < PULL_PAGE_MAX) return step();
        return { changes: all, seq: cursor };
      });
    }
    return step();
  }

  function syncNow() {
    var s = loadSession();
    if (!s) return Promise.reject(new Error('请先登录'));
    if (syncing) return syncing;
    var a = currentAdapter();
    var first = !s.lastSeq;
    var localChanges = [];
    var ownSeq = {};
    var cursor = s.lastSeq || 0;
    var pushed = 0;
    var pulled = 0;

    syncing = Promise.resolve()
      // 首次登录先拉云端已有的数据，换设备登录才能把历史记录带回来
      .then(function () {
        if (!first) return null;
        var fresh = isFreshSeed();
        // 空壳设备：本地只有 seed 的默认账本，直接清掉再拉，避免和云端数据并存成两本
        localChanges = fresh ? [] : snapshotChanges();
        var prep = fresh ? App.db.clearAll() : Promise.resolve();
        return prep.then(function () { return pullAll(a, s.token, 0); }).then(function (r) {
          cursor = r.seq;
          pulled += r.changes.length;
          return App.store.applyRemote(r.changes, { force: fresh });
        });
      })
      .then(function () {
        if (!first) localChanges = App.store.pendingChanges();
        if (!localChanges.length) return null;
        return pushAll(a, s.token, localChanges).then(function (assigned) {
          assigned.forEach(function (x) { ownSeq[x.store + '|' + x.recordId] = x.seq; });
          pushed = localChanges.length;
          return first ? App.store.clearAllChanges() : App.store.clearPushed(localChanges);
        });
      })
      .then(function () { return pullAll(a, s.token, cursor); })
      .then(function (r) {
        // 自己刚推上去的不再回灌；别人后改的（seq 更大）保留
        var others = r.changes.filter(function (c) {
          var mine = ownSeq[c.store + '|' + c.recordId];
          return !(mine && c.seq <= mine);
        });
        pulled += others.length;
        return App.store.applyRemote(others).then(function () {
          saveSession(Object.assign({}, session, { lastSeq: r.seq || 0, lastSyncAt: Date.now() }));
          return { pushed: pushed, pulled: pulled, seq: r.seq || 0 };
        });
      })
      .then(function (res) { syncing = null; return res; })
      .catch(function (e) { syncing = null; throw e; });

    return syncing;
  }

  // 退出登录时不清本地数据：账本仍然属于这台设备，只是不再往云端推
  App.cloud = {
    enabled: featureEnabled,
    loadSession, status, maskPhone,
    register, login, loginByCode, logout, requestCode, bindPhone, deleteAccount,
    syncNow, snapshotChanges,
    useAdapter, adapter: currentAdapter,
    _reset: function () { saveSession(null); if (adapter && adapter._reset) adapter._reset(); adapter = null; }
  };
})(window.App = window.App || {});
