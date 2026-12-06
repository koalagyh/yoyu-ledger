const assert = require('assert');
const { launchPersistent, makeProfile, fileUrl } = require('./helpers/browser');

(async () => {
  const profile = makeProfile('p9');
  let ctx = await launchPersistent(profile);
  try {
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(fileUrl('index.html'));
    await page.waitForFunction(() => window.__APP_READY__ === true);
    assert.deepStrictEqual(errors, [], '不应有异常: ' + errors.join(','));

    const r = await page.evaluate(async () => {
      const canvas = document.createElement('canvas');
      canvas.width = 3000; canvas.height = 2000;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = 'red'; ctx.fillRect(0, 0, 3000, 2000);
      const dataUrl = canvas.toDataURL('image/jpeg', 0.9);
      const bin = atob(dataUrl.split(',')[1]);
      const arr = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
      const file = new File([arr], 'test.jpg', { type: 'image/jpeg' });
      const compressed = await App.media.compress(file);

      const s = App.store.getState();
      const acc = s.accounts[0], cat = s.categories.find(c => c.kind === 'expense' && c.name === '餐饮');
      App.pages.add();
      const d = App.pages.record.getDraft();
      Object.assign(d, { type: 'expense', amount: 5000, accountId: acc.id, categoryId: cat.id, note: '带凭证' });
      d.photo = compressed;
      await new Promise(res => { App.pages.record.saveTx(); setTimeout(res, 300); });
      const tx = App.store.getState().transactions.find(t => t.note === '带凭证');
      return { photoSize: compressed.size, hasPhoto: !!tx.photo, photoType: tx.photo && tx.photo.type,
        voiceType: typeof App.media.voice };
    });

    assert.ok(r.photoSize > 0, '压缩后图片应非空');
    assert.ok(r.photoSize < 500000, '3000x2000 图压缩后应小于 500KB，实际=' + r.photoSize);
    assert.strictEqual(r.hasPhoto, true, '凭证应随流水保存');
    assert.strictEqual(r.photoType, 'image/jpeg', '凭证应为 JPEG');
    assert.strictEqual(r.voiceType, 'function', '语音函数应存在');

    const badge = await page.evaluate(() => document.querySelector('.photo-badge') ? true : false);
    assert.strictEqual(badge, true, '有凭证的流水应显示凭证标记');

    await ctx.close();
    console.log('P9 拍照与语音测试通过');
    process.exit(0);
  } catch (e) {
    try { await ctx.close(); } catch (_) {}
    console.error('P9 测试失败:', e.stack || e.message);
    process.exit(1);
  }
})();
