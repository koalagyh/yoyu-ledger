/**
 * 验收2-3：我的页三个入口做成和上面一样的说明卡片；数据数据存储栏删掉
 */
const assert = require('assert');
const { launchPersistent, makeProfile, fileUrl } = require('./helpers/browser');

(async () => {
  const ctx = await launchPersistent(makeProfile('p23-mine'));
  try {
    const page = await ctx.newPage({ viewport: { width: 480, height: 860 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(fileUrl('index.html'));
    await page.waitForFunction(() => window.__APP_READY__ === true);
    await page.evaluate(() => App.router.go('mine'));
    await page.waitForTimeout(150);

    const view = await page.evaluate(() => {
      const text = document.getElementById('view').textContent;
      const cards = Array.prototype.map.call(document.querySelectorAll('#view .card'), c => ({
        title: c.querySelector('h3') ? c.querySelector('h3').textContent : '',
        desc: c.querySelector('.tx-sub') ? c.querySelector('.tx-sub').textContent : '',
        button: c.querySelector('button') ? c.querySelector('button').textContent : ''
      }));
      return { text, cards };
    });

    assert.ok(!view.text.includes('数据存储'), '我的页不应再显示数据存储卡片');
    assert.ok(!view.text.includes('localStorage') && !view.text.includes('IndexedDB'), '不应再显示存储技术细节');

    const titles = view.cards.map(c => c.title);
    for (const t of ['周期入账计划', '账本管理', '备份与恢复', '账单导入']) {
      assert.ok(titles.includes(t), '应有「' + t + '」卡片，实际：' + titles.join(','));
    }
    const ledgerCard = view.cards.find(c => c.title === '账本管理');
    const backupCard = view.cards.find(c => c.title === '备份与恢复');
    const billCard = view.cards.find(c => c.title === '账单导入');
    assert.ok(ledgerCard.desc.includes('只看自己'), '账本管理卡片应有当前视图说明');
    assert.ok(backupCard.desc.includes('还没有备份过') || backupCard.desc.includes('.json'), '备份卡片应有状态/格式说明');
    assert.ok(billCard.desc.includes('.csv'), '账单导入卡片应说明支持格式');
    for (const c of [ledgerCard, backupCard, billCard]) {
      assert.ok(c.button, '每张卡片都应有操作按钮：' + c.title);
    }

    // 三个按钮仍能打开对应面板
    for (const [id, keyword] of [['#ledger-btn', '账本管理'], ['#backup-btn', '备份与恢复'], ['#bill-btn', '账单导入']]) {
      await page.click(id);
      await page.waitForSelector('.sheet-head span');
      const title = await page.evaluate(() => document.querySelector('.sheet-head span').textContent);
      assert.ok(title.includes(keyword), id + ' 应打开对应面板，实际：' + title);
      await page.evaluate(() => {
        var all = document.querySelectorAll('.sheet-mask');
        if (all.length) all[all.length - 1].querySelector('.sheet-close').click();
      });
      await page.waitForTimeout(100);
    }

    assert.deepStrictEqual(errors, [], '不应有异常: ' + errors.join(','));
    await ctx.close();
    console.log('P23 我的页卡片化测试通过');
    process.exit(0);
  } catch (e) {
    try { await ctx.close(); } catch (_) { }
    console.error('P23 失败:', e.stack || e.message);
    process.exit(1);
  }
})();
