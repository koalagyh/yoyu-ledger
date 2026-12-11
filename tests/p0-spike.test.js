const assert = require('assert');
const { launchPersistent, makeProfile, fileUrl } = require('./helpers/browser');

const url = fileUrl('spike.html');

(async () => {
  const profile = makeProfile('p0');
  let ctx = await launchPersistent(profile);
  const results = {};

  try {
    let page = await ctx.newPage();
    await page.goto(url);
    const env = await page.evaluate(() => window.SPIKE);
    console.log('环境探测:', env);
    assert.strictEqual(env.idbAvailable, true, 'IndexedDB 必须可用');
    assert.strictEqual(env.secureContext, true, 'file:// 应为安全上下文');
    assert.strictEqual(env.speechAvailable, true, '语音 API 应存在（可在 file:// 下调用）');
    results.env = env;

    const canvasPixel = await page.evaluate(() => window.spikeCanvas());
    assert.strictEqual(canvasPixel, 255, 'Canvas 绘图应返回红色像素');
    results.canvas = canvasPixel;

    await page.evaluate(() => window.spikeWrite('k1', '持久化测试'));
    const readBack = await page.evaluate(() => window.spikeRead('k1'));
    assert.strictEqual(readBack, '持久化测试', '写入后应能读回');

    const page2 = await ctx.newPage();
    await page2.goto(url);
    const afterNewTab = await page2.evaluate(() => window.spikeRead('k1'));
    assert.strictEqual(afterNewTab, '持久化测试', '同一浏览器新标签应读到同一数据');
    results.sameProfile = afterNewTab;

    await ctx.close();

    ctx = await launchPersistent(profile);
    page = await ctx.newPage();
    await page.goto(url);
    const afterRestart = await page.evaluate(() => window.spikeRead('k1'));
    assert.strictEqual(afterRestart, '持久化测试', '浏览器完全关闭重开后数据应还在');
    results.afterRestart = afterRestart;

    await ctx.close();
    console.log('\nP0 技术验证全部通过:', JSON.stringify(results));
    process.exit(0);
  } catch (e) {
    try { await ctx.close(); } catch (_) {}
    console.error('\nP0 技术验证失败:', e.message);
    process.exit(1);
  }
})();
