/**
 * P53 语音输入下线：入口、代码、隐私政策三处都要干净。
 *
 * 语音识别在不同设备上失败率太高，产品决定去掉。只删按钮不删代码，
 * 以后有人顺手把它接回来，隐私政策里「不申请麦克风」就成了假话，所以这条一起卡住。
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { launchPersistent, makeProfile, fileUrl } = require('./helpers/browser');

const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

(async () => {
  // 1) 代码里不再有语音识别调用
  const media = read('js/media.js');
  assert.ok(!/SpeechRecognition/.test(media), 'media.js 不应再引用 SpeechRecognition');
  assert.ok(!/voice\s*:/.test(media), 'media.js 不应再导出 voice');
  const record = read('js/pages/record.js');
  assert.ok(!/f-voice/.test(record), '记账页不应再有语音按钮');
  assert.ok(!/media\.voice/.test(record), '记账页不应再调用语音');

  // 2) 隐私政策与产品一致
  const privacy = read('PRIVACY.md');
  assert.ok(/语音输入（当前版本未提供）/.test(privacy), '隐私政策应说明语音已下线');
  assert.ok(/不使用麦克风/.test(privacy), '隐私政策应说明不申请麦克风');
  assert.ok(!/浏览器语音识别（仅网页版/.test(privacy), '第三方清单不应再列浏览器语音识别');

  // 3) 界面上真的没有这个按钮了
  const ctx = await launchPersistent(makeProfile('p53-voice-off'));
  try {
    const page = await ctx.newPage({ viewport: { width: 480, height: 860 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(fileUrl('index.html'));
    await page.waitForFunction(() => window.__APP_READY__ === true);

    const ui = await page.evaluate(async () => {
      App.pages.add();
      await new Promise(r => setTimeout(r, 250));
      const tools = Array.from(document.querySelectorAll('.rec-tools button')).map(b => b.textContent);
      const out = {
        tools: tools,
        hasVoice: !!document.querySelector('#f-voice'),
        hasAi: !!document.querySelector('#f-ai'),
        hasPhoto: !!document.querySelector('#f-photo'),
        mediaVoice: typeof App.media.voice,
        mediaPick: typeof App.media.pickPhoto
      };
      document.querySelector('.sheet-close').click();
      return out;
    });

    assert.strictEqual(ui.hasVoice, false, '不应有语音输入按钮');
    assert.strictEqual(ui.hasAi, true, 'AI 记账应保留');
    assert.strictEqual(ui.hasPhoto, true, '拍照 / OCR 应保留');
    assert.strictEqual(ui.mediaVoice, 'undefined', '语音能力应已移除');
    assert.strictEqual(ui.mediaPick, 'function', '拍照能力应保留');

    assert.deepStrictEqual(errors, [], '页面不应有 JS 报错：' + errors.join(' | '));
    console.log('P53 语音输入下线：通过');
  } finally {
    await ctx.close();
  }
})().catch(e => {
  console.error(e);
  process.exit(1);
});
