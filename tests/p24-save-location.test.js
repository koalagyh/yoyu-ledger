/**
 * 验收2-4：导出必须能选保存位置；受限环境给可真正保存的替代方式
 */
const assert = require('assert');
const { launchPersistent, makeProfile, fileUrl } = require('./helpers/browser');

(async () => {
  const ctx = await launchPersistent(makeProfile('p24-save'));
  try {
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(fileUrl('index.html'));
    await page.waitForFunction(() => window.__APP_READY__ === true);

    async function openBackup() {
      await page.evaluate(() => {
        Array.prototype.slice.call(document.querySelectorAll('.sheet-mask')).forEach(m => m.remove());
        App.router.go('mine');
        App.pages.backup.openPanel();
      });
      await page.waitForSelector('#bk-export');
    }

    // 1) 无另存为能力 → 明确给出「复制内容 / 下载」两种方式，不再谎称已保存
    await page.evaluate(() => App.backup._setPicker(false));
    await openBackup();
    await page.click('#bk-export');
    await page.waitForSelector('#sv-copy');
    const fallback = await page.evaluate(() => ({
      title: document.querySelector('.sheet-head span').textContent,
      text: document.querySelector('.sheet-body').textContent,
      json: document.querySelector('#sv-text').value,
      hasDownload: !!document.querySelector('#sv-download')
    }));
    assert.strictEqual(fallback.title, '保存备份', '应进入保存方式选择');
    assert.ok(fallback.text.includes('复制备份内容'), '应提供复制方式');
    assert.ok(fallback.hasDownload, '应提供下载方式');
    assert.ok(fallback.json.includes('"app": "personal-ledger"'), '文本框应有完整备份内容');
    assert.ok(fallback.text.includes('沙箱') || fallback.text.includes('当前环境'), '应说明为何不能选位置');
    assert.ok(!fallback.text.includes('已保存到'), '不能在没保存成功时声称已保存');

    await page.click('#sv-download');
    await page.waitForTimeout(250);
    const dl = await page.evaluate(() => ({
      result: document.querySelector('#sv-result').textContent,
      stamp: App.store.getState().settings.lastBackupAt
    }));
    assert.ok(dl.result.includes('已发起下载'), '点击下载应给出实际反馈');
    assert.ok(dl.stamp, '应记录备份时间');

    // 2) 另存为被环境拒绝 → 同样降级到保存方式选择
    await page.evaluate(() => {
      window.showSaveFilePicker = function () {
        var e = new Error('denied'); e.name = 'NotAllowedError'; return Promise.reject(e);
      };
      App.backup._setPicker(true);
    });
    await openBackup();
    await page.click('#bk-export');
    await page.waitForSelector('#sv-copy', { timeout: 5000 });
    assert.strictEqual(await page.evaluate(() => document.querySelector('.sheet-head span').textContent), '保存备份');

    // 3) 另存为可用 → 用用户选择的文件名，显示确切保存结果
    await page.evaluate(() => {
      window.showSaveFilePicker = function () {
        return Promise.resolve({
          name: '我的账本-自定义位置.json',
          createWritable: function () {
            return Promise.resolve({
              write: function () { return Promise.resolve(); },
              close: function () { return Promise.resolve(); }
            });
          }
        });
      };
    });
    await openBackup();
    await page.click('#bk-export');
    await page.waitForSelector('#exp-name', { timeout: 5000 });
    const saved = await page.evaluate(() => ({
      title: document.querySelector('.sheet-head span').textContent,
      name: document.querySelector('#exp-name').textContent,
      where: document.querySelector('#exp-where').textContent
    }));
    assert.strictEqual(saved.title, '导出完成');
    assert.strictEqual(saved.name, '我的账本-自定义位置.json', '应按用户选择的文件名显示');
    assert.ok(saved.where.includes('你刚才选择的位置'), '应说明按所选位置保存');

    // 4) 用户取消另存为 → 不弹结果与降级
    await page.evaluate(() => {
      window.showSaveFilePicker = function () {
        var e = new Error('cancel'); e.name = 'AbortError'; return Promise.reject(e);
      };
    });
    await openBackup();
    await page.click('#bk-export');
    await page.waitForTimeout(400);
    const cancelled = await page.evaluate(() => ({
      heads: Array.prototype.map.call(document.querySelectorAll('.sheet-head span'), s => s.textContent)
    }));
    assert.deepStrictEqual(cancelled.heads, ['备份与恢复'], '取消另存为不应弹结果或降级框，实际：' + cancelled.heads.join(','));

    assert.deepStrictEqual(errors, [], '不应有异常: ' + errors.join(','));
    await ctx.close();
    console.log('P24 导出保存位置测试通过');
    process.exit(0);
  } catch (e) {
    try { await ctx.close(); } catch (_) { }
    console.error('P24 失败:', e.stack || e.message);
    process.exit(1);
  }
})();
