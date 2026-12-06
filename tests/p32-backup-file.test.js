/**
 * 备份要能直接保存成一个 .json 文件；预览沙箱拦不住时，明确诊断并引导到独立窗口保存。
 */
const assert = require('assert');
const { launchPersistent, makeProfile, fileUrl } = require('./helpers/browser');

(async () => {
  const ctx = await launchPersistent(makeProfile('p32-backup-file'));
  try {
    const page = await ctx.newPage({ viewport: { width: 480, height: 860 } });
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

    // 1) 支持文件选择器时：直接写入一个 .json 文件，不是复制文本
    await page.evaluate(() => {
      window.__save = {};
      window.showSaveFilePicker = function (opts) {
        window.__save.opts = opts;
        return Promise.resolve({
          name: '我的账本.json',
          createWritable: function () {
            return Promise.resolve({
              write: function (blob) { window.__save.blob = blob; return Promise.resolve(); },
              close: function () { window.__save.closed = true; return Promise.resolve(); }
            });
          }
        });
      };
      App.backup._setPicker(true);
    });
    await openBackup();
    await page.click('#bk-export');
    await page.waitForSelector('#exp-name', { timeout: 5000 });
    const saved = await page.evaluate(async () => {
      const blob = window.__save.blob;
      return {
        suggested: window.__save.opts && window.__save.opts.suggestedName,
        accept: window.__save.opts && window.__save.opts.types[0].accept['application/json'],
        type: blob && blob.type,
        text: blob ? await blob.text() : '',
        closed: window.__save.closed,
        title: document.querySelector('.sheet-head span').textContent,
        name: document.querySelector('#exp-name').textContent,
        where: document.querySelector('#exp-where').textContent,
        stamp: App.store.getState().settings.lastBackupAt
      };
    });
    assert.ok(saved.suggested && saved.suggested.endsWith('.json'), '默认文件名应是 .json');
    assert.deepStrictEqual(saved.accept, ['.json'], '保存类型应限制为 .json');
    assert.strictEqual(saved.type, 'application/json', '写入的应是 JSON 文件');
    assert.ok(saved.text.includes('"app": "personal-ledger"'), '文件内容应是完整备份');
    assert.strictEqual(saved.closed, true, '写完后应关闭文件句柄');
    assert.strictEqual(saved.title, '导出完成');
    assert.strictEqual(saved.name, '我的账本.json', '应显示用户实际保存的文件名');
    assert.ok(saved.where.includes('你刚才选择的位置'), '应说明保存到了用户选择的位置');
    assert.ok(saved.stamp, '成功保存后应记录备份时间');

    // 2) 预览沙箱不能弹保存框：说明原因，并引导到独立窗口直接保存
    await page.evaluate(() => {
      App.backup._setPicker(false);
      window.__opened = null;
      window.open = function (url, target) { window.__opened = { url: url, target: target }; return {}; };
    });
    await openBackup();
    await page.click('#bk-export');
    await page.waitForSelector('#sv-newwin', { timeout: 5000 });
    const fallback = await page.evaluate(() => ({
      title: document.querySelector('.sheet-head span').textContent,
      text: document.querySelector('.sheet-body').textContent,
      fileName: document.querySelector('#sv-name').textContent,
      detailsOpen: document.querySelector('details').open,
      hasDownload: !!document.querySelector('#sv-download')
    }));
    assert.strictEqual(fallback.title, '保存备份');
    assert.ok(fallback.text.includes('沙箱'), '应说明是预览沙箱限制，不是数据问题');
    assert.ok(fallback.text.includes('一个 .json 文件'), '应强调备份就是一个 .json 文件');
    assert.ok(fallback.fileName.endsWith('.json'), '应显示备份文件名');
    assert.strictEqual(fallback.detailsOpen, false, '复制内容应折叠，不再把大段 JSON 摆在最前面');
    assert.ok(fallback.hasDownload, '仍应保留直接下载方式');

    const newWin = await page.evaluate(async () => {
      document.querySelector('#sv-newwin').click();
      await new Promise(r => setTimeout(r, 80));
      return { opened: window.__opened, result: document.querySelector('#sv-result').textContent };
    });
    assert.ok(newWin.opened && newWin.opened.url.indexOf('index.html') >= 0, '应在新窗口打开应用本身');
    assert.ok(newWin.result.includes('新窗口'), '应告诉用户去新窗口点导出即可直接保存');

    assert.deepStrictEqual(errors, [], '不应有异常: ' + errors.join(','));
    await ctx.close();
    console.log('P32 备份文件测试通过');
    process.exit(0);
  } catch (e) {
    try { await ctx.close(); } catch (_) { }
    console.error('P32 失败:', e.stack || e.message);
    process.exit(1);
  }
})();
