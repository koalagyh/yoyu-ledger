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

    // 2) 点导出 → 出现「导出完成」反馈，含文件名、格式、保存位置说明
    // 自动化环境无法操作「另存为」系统对话框，这里走普通下载分支（真实浏览器的兜底路径）
    await page.evaluate(() => App.backup._setPicker(false));
    await page.click('#bk-export');
    await page.waitForSelector('#exp-name', { timeout: 5000 });
    const exported = await page.evaluate(() => ({
      title: document.querySelector('.sheet-head span').textContent,
      name: document.querySelector('#exp-name').textContent,
      where: document.querySelector('#exp-where').textContent,
      body: document.querySelector('.sheet-body').textContent
    }));
    assert.strictEqual(exported.title, '导出完成', '导出后应有明确结果反馈');
    assert.ok(/^账本备份-\d{4}-\d{2}-\d{2}\.json$/.test(exported.name), '应显示具体文件名，实际：' + exported.name);
    assert.ok(exported.body.includes('.json'), '应说明格式为 .json');
    assert.ok(/下载|位置|保存/.test(exported.where), '应说明保存到哪儿，实际：' + exported.where);

    // 3) 备份时间被记录，重开面板能看到
    const stamp = await page.evaluate(async () => {
      await new Promise(r => setTimeout(r, 200));
      const at = App.store.getState().settings.lastBackupAt;
      document.querySelector('#exp-ok').click();
      await new Promise(r => setTimeout(r, 100));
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
