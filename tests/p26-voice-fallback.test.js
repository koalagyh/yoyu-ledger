/**
 * 验收2-6：语音识别被拒（not-allowed）时给手动输入兜底
 */
const assert = require('assert');
const { launchPersistent, makeProfile, fileUrl } = require('./helpers/browser');

(async () => {
  const ctx = await launchPersistent(makeProfile('p26-voice'));
  try {
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(fileUrl('index.html'));
    await page.waitForFunction(() => window.__APP_READY__ === true);

    // 1) 模拟浏览器拒绝麦克风
    await page.evaluate(() => {
      window.SpeechRecognition = function () {
        this.start = function () {
          var self = this;
          setTimeout(function () { self.onerror({ error: 'not-allowed' }); }, 20);
        };
      };
      App.pages.add();
    });
    await page.waitForSelector('#f-voice');
    await page.click('#f-voice');
    await page.waitForSelector('#voice-manual', { timeout: 5000 });
    const fallback = await page.evaluate(() => {
      var heads = document.querySelectorAll('.sheet-head span');
      var bodies = document.querySelectorAll('.sheet-body');
      return {
        title: heads[heads.length - 1].textContent,
        text: bodies[bodies.length - 1].textContent
      };
    });
    assert.ok(fallback.title.includes('手动输入'), '被拒应弹手动输入，实际：' + fallback.title);
    assert.ok(fallback.text.includes('not-allowed'), '应说明具体原因');
    assert.ok(fallback.text.includes('Chrome / Edge'), '应告诉用户怎么启用语音');

    await page.fill('#voice-manual', '午餐 38 元');
    await page.click('#voice-ok');
    await page.waitForTimeout(200);
    const note = await page.inputValue('#f-note');
    assert.strictEqual(note, '午餐 38 元', '手动输入内容应填进备注，实际：' + note);

    // 2) 不支持语音 API 时也走手动输入
    await page.evaluate(() => {
      window.SpeechRecognition = null;
      window.webkitSpeechRecognition = null;
      document.querySelector('#f-voice').click();
    });
    await page.waitForSelector('#voice-manual', { timeout: 5000 });
    const unsupportedText = await page.evaluate(() => {
      var bodies = document.querySelectorAll('.sheet-body');
      return bodies[bodies.length - 1].textContent;
    });
    assert.ok(unsupportedText.includes('浏览器不支持'), '不支持时应说明不支持，实际：' + unsupportedText.slice(0, 120));

    // 3) 正常识别仍直接填入备注，不弹手动输入
    const ok = await page.evaluate(async () => {
      var manual = document.querySelector('#voice-manual');
      if (manual) manual.closest('.sheet-mask').remove();
      var noteInput = document.querySelector('#f-note');
      noteInput.value = '';
      window.SpeechRecognition = function () {
        this.start = function () {
          var self = this;
          setTimeout(function () {
            self.onresult({ results: [[{ transcript: '打车 25 元' }]] });
          }, 20);
        };
      };
      document.querySelector('#f-voice').click();
      await new Promise(r => setTimeout(r, 250));
      return {
        note: noteInput.value,
        manualOpen: !!document.querySelector('#voice-manual')
      };
    });
    assert.strictEqual(ok.note, '打车 25 元', '正常识别应写进备注，实际：' + ok.note);
    assert.strictEqual(ok.manualOpen, false, '识别成功不应弹手动输入');

    assert.deepStrictEqual(errors, [], '不应有异常: ' + errors.join(','));
    await ctx.close();
    console.log('P26 语音降级测试通过');
    process.exit(0);
  } catch (e) {
    try { await ctx.close(); } catch (_) { }
    console.error('P26 失败:', e.stack || e.message);
    process.exit(1);
  }
})();
