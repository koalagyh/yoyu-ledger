/**
 * 验收 7：备份导出有明确反馈 + 标注支持格式
 * - 点导出后必须告诉用户：文件名、格式、去哪儿找
 * - 备份页要写清楚支持什么格式（.json 备份、.csv 账单）
 * - 账本管理不再混在备份页里
 */
const assert = require('assert');
const { launchPersistent, makeProfile, fileUrl } = require('./helpers/browser');

(async () => {
  const ctx = await launchPersistent(makeProfile('p18-backup'));
  try {
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(fileUrl('index.html'));
    await page.waitForFunction(() => window.__APP_READY__ === true);

    // 1) 从「我的」进备份页
    await page.evaluate(() => App.router.go('mine'));
    await page.click('#backup-btn');
    await page.waitForSelector('#bk-export');

    const panel = await page.evaluate(() => {
      const t = document.querySelector('.sheet-body').textContent;
      return {
        text: t,
        hasSplitBtn: !!document.querySelector('[data-view]'),
        hasLedgerMgmt: t.includes('账本管理'),
        hasImportLedger: !!document.querySelector('#bk-import-ledger')
      };
    });
    assert.ok(panel.text.includes('.json'), '应标注备份格式 .json');
    assert.ok(panel.text.includes('.csv'), '应标注账单导入格式 .csv');
    assert.ok(panel.text.includes('上次备份'), '应显示上次备份时间');
    assert.ok(panel.text.includes('还没有备份过'), '首次应显示未备份');
    assert.strictEqual(panel.hasSplitBtn, false, '备份页不应再有拆分/合并按钮');
    assert.strictEqual(panel.hasLedgerMgmt, false, '账本管理应移出备份页');
    assert.strictEqual(panel.hasImportLedger, false, '导入他人账本应移出备份页');

    // 2) 点导出 → 进入保存方式选择（另存为不可用时），含文件名与格式说明
    // 自动化环境无法操作「另存为」系统对话框，这里走受限环境的兜底路径
    await page.evaluate(() => App.backup._setPicker(false));
    await page.click('#bk-export');
    await page.waitForSelector('#sv-newwin', { timeout: 5000 });
    const exported = await page.evaluate(() => ({
      title: document.querySelector('.sheet-head span').textContent,
      text: document.querySelector('.sheet-body').textContent,
      json: document.querySelector('#sv-text').value
    }));
    assert.strictEqual(exported.title, '保存备份', '不能选位置时也应给出明确的保存方式');
    assert.ok(exported.text.includes('账本备份-'), '应显示文件名，实际：' + exported.text.slice(0, 120));
    assert.ok(exported.text.includes('.json'), '应说明格式为 .json');
    assert.ok(exported.json.includes('"app": "personal-ledger"'), '应给出可复制的完整备份内容');

    // 3) 备份时间被记录，重开面板能看到
    const stamp = await page.evaluate(async () => {
      document.querySelector('#sv-download').click();
      await new Promise(r => setTimeout(r, 200));
      const at = App.store.getState().settings.lastBackupAt;
      Array.prototype.slice.call(document.querySelectorAll('.sheet-mask')).forEach(m => m.remove());
      App.pages.backup.openPanel();
      await new Promise(r => setTimeout(r, 100));
      return { at, shown: document.querySelector('#last-backup').textContent };
    });
    assert.ok(stamp.at, '应记录上次备份时间');
    assert.ok(!stamp.shown.includes('还没有'), '重开面板应显示上次备份时间，实际：' + stamp.shown);

    // 4) 导出内容本身仍完整可用
    const payload = await page.evaluate(() => App.backup.exportData());
    assert.strictEqual(payload.app, 'personal-ledger');
    assert.ok(Array.isArray(payload.accounts) && payload.accounts.length > 0, '备份应包含账户');
    assert.ok(Array.isArray(payload.transactions), '备份应包含流水');

    assert.deepStrictEqual(errors, [], '不应有异常: ' + errors.join(','));
    await ctx.close();
    console.log('P18 备份导出反馈测试通过');
    process.exit(0);
  } catch (e) {
    try { await ctx.close(); } catch (_) { }
    console.error('P18 失败:', e.stack || e.message);
    process.exit(1);
  }
})();
