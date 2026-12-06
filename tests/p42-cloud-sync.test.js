/**
 * 云端账号与同步：注册、增量推送、换设备拉回历史、换绑手机号、删除墓碑。
 * 未配置真实云环境时走「本机演练」适配器，接口与云端一致。
 */
const assert = require('assert');
const { launchPersistent, makeProfile, fileUrl } = require('./helpers/browser');

(async () => {
  const ctx = await launchPersistent(makeProfile('p42-cloud-sync'));
  try {
    const page = await ctx.newPage({ viewport: { width: 480, height: 860 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(fileUrl('index.html'));
    await page.waitForFunction(() => window.__APP_READY__ === true);

    // 0) 干净起点
    await page.evaluate(async () => {
      App.cloud._reset();
      await App.cloud.logout();
      await App.db.clearAll();
      await App.store.load();
    });

    // 1) 注册 + 记一笔 + 首次同步
    const first = await page.evaluate(async () => {
      const c = await App.cloud.requestCode('13800138000', 'register');
      const s = await App.cloud.register('13800138000', 'abc123', c.devCode);
      const st = App.store.getState();
      const accountId = st.accounts[0].id;
      await App.store.save('transactions', {
        id: 'tx_cloud_1', ledgerId: App.store.getVisibleLedgerIds()[0], type: 'expense',
        amount: 1234, categoryId: null, accountId: accountId, date: App.util.dateStr(),
        note: '云端同步测试', createdAt: Date.now(), updatedAt: Date.now()
      });
      const pendingBefore = App.store.pendingChanges().length;
      const res = await App.cloud.syncNow();
      return {
        accountId: s.accountId,
        pendingBefore,
        pendingAfter: App.store.pendingChanges().length,
        pushed: res.pushed,
        status: App.cloud.status()
      };
    });
    assert.ok(first.accountId, '注册后应拿到 accountId');
    assert.ok(first.pendingBefore >= 1, '记账后应产生待同步变更');
    assert.ok(first.pushed >= 1, '首次同步应推送本地数据');
    assert.strictEqual(first.pendingAfter, 0, '同步成功后待推送队列应清空');
    assert.strictEqual(first.status.loggedIn, true, '登录状态应为真');
    assert.strictEqual(first.status.maskedPhone, '138****8000', '手机号应脱敏显示');
    assert.strictEqual(first.status.isRealCloud, false, '未配置云环境时应如实标注为本机演练');

    // 2) 换设备：清空本地 + 清会话，用同一手机号登录，历史记录应自动拉回
    const second = await page.evaluate(async () => {
      await App.cloud.logout();
      await App.db.clearAll();
      await App.store.load();
      const blank = App.store.getState().transactions.length;
      await App.cloud.login('13800138000', 'abc123');
      const res = await App.cloud.syncNow();
      const tx = App.store.getState().transactions.find(t => t.id === 'tx_cloud_1');
      return {
        blank,
        pulled: res.pulled,
        restored: !!tx,
        amount: tx && tx.amount,
        ledgers: App.store.getState().ledgers.length,
        accounts: App.store.getState().accounts.length
      };
    });
    assert.strictEqual(second.blank, 0, '换设备前本地应是空的');
    assert.strictEqual(second.restored, true, '换设备登录后历史流水应拉回');
    assert.strictEqual(second.amount, 1234, '拉回的金额应一致');
    assert.ok(second.ledgers >= 1, '账本应随账号恢复');
    assert.ok(second.accounts >= 1, '账户应随账号恢复');
    assert.strictEqual(second.ledgers, 1, '空白设备登录后不应多出一本默认账本');

    // 3) 换绑手机号：accountId 不变，数据跟着账号走
    const rebind = await page.evaluate(async () => {
      const before = App.cloud.status();
      const r = await App.cloud.requestCode('13900139000', 'bind');
      await App.cloud.bindPhone('13900139000', r.devCode);
      const after = App.cloud.status();
      await App.cloud.syncNow();
      return { beforeId: before.accountId, afterId: after.accountId, phone: after.phone,
        stillHasTx: !!App.store.getState().transactions.find(t => t.id === 'tx_cloud_1') };
    });
    assert.strictEqual(rebind.afterId, rebind.beforeId, '换绑手机号不应改变账号 id');
    assert.strictEqual(rebind.phone, '13900139000', '换绑后手机号应更新');
    assert.strictEqual(rebind.stillHasTx, true, '换绑后历史数据应保留');

    // 4) 删除墓碑：一端删掉，另一端同步后也不该再出现
    const tomb = await page.evaluate(async () => {
      await App.store.remove('transactions', 'tx_cloud_1');
      const pendingDel = App.store.pendingChanges().some(c => c.op === 'del');
      await App.cloud.syncNow();
      // 再模拟另一台设备
      await App.cloud.logout();
      await App.db.clearAll();
      await App.store.load();
      await App.cloud.login('13900139000', 'abc123');
      await App.cloud.syncNow();
      return { pendingDel, stillThere: !!App.store.getState().transactions.find(t => t.id === 'tx_cloud_1') };
    });
    assert.strictEqual(tomb.pendingDel, true, '删除应进入待同步队列');
    assert.strictEqual(tomb.stillThere, false, '删除应同步到另一端，不能复活');

    // 5) 密码错误要被拒绝
    const bad = await page.evaluate(async () => {
      try { await App.cloud.login('13900139000', 'wrong'); return 'no-error'; }
      catch (e) { return e.message; }
    });
    assert.ok(bad.includes('不对'), '密码错误应被拒绝');

    // 6) 手机号格式校验 / 注册必须带验证码
    const badPhone = await page.evaluate(async () => {
      try { await App.cloud.register('123', 'abc123', '123456'); return 'no-error'; }
      catch (e) { return e.message; }
    });
    assert.ok(badPhone.includes('11 位手机号'), '手机号格式应校验');
    const noCode = await page.evaluate(async () => {
      try { await App.cloud.register('13500135000', 'abc123'); return 'no-error'; }
      catch (e) { return e.message; }
    });
    assert.ok(noCode.includes('验证码'), '注册不带验证码应被拒绝：' + noCode);

    assert.deepStrictEqual(errors, [], '不应有异常: ' + errors.join(','));
    await ctx.close();
    console.log('P42 云端账号与同步测试通过');
    process.exit(0);
  } catch (e) {
    try { await ctx.close(); } catch (_) { }
    console.error('P42 失败:', e.stack || e.message);
    process.exit(1);
  }
})();
