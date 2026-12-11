#!/usr/bin/env node
/**
 * 提交前隐私检查：防止真实账单、截图、手机号、邮箱、身份证、卡号/订单号进仓库。
 *
 *   node scripts/check-privacy.js           检查已跟踪文件
 *   node scripts/check-privacy.js --staged  只检查本次暂存的文件（pre-commit 用）
 */
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const STAGED = process.argv.includes('--staged');

function git(args) {
  return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' });
}

function listFiles() {
  const out = STAGED
    ? git(['diff', '--cached', '--name-only', '--diff-filter=ACM', '-z'])
    : git(['ls-files', '-z']);
  return out.split('\0').filter(Boolean);
}

const TEXT_EXT = /\.(js|json|md|html|css|txt|xml|gradle|properties|sh|yml|yaml)$/i;
const BINARY_EXT = /\.(xlsx|xls|csv|pdf|png|jpe?g|webp|gif|bmp|heic|ofd|apk|zip)$/i;
// 只允许这两份明确脱敏的合成样本；新增样本要先改这里并确认内容全为占位数据
const FIXTURE_OK = /^tests\/fixtures\/(wechat-bill\.xlsx|alipay-bill\.csv)$/;
// 商店素材由 scripts/make-store-assets.js 用合成数据生成，APK 图标由同一张图缩放而来，
// 都不含真实账本截图，明确放行；新增图片默认仍被拦截
const ASSET_OK = /^(docs\/store\/(shot-0[1-5]-[a-z]+\.png|icon-512\.png)|android\/app\/src\/main\/res\/mipmap-(hdpi|mdpi|xhdpi|xxhdpi|xxxhdpi)\/ic_launcher\.png)$/;

const PHONE = /(?<!\d)1[3-9]\d{9}(?!\d)/g;
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const IDCARD = /(?<!\d)\d{17}[\dXx](?!\d)/g;
const LONGNUM = /(?<!\d)\d{16,19}(?!\d)/g;

const ALLOW_EMAIL = /@(example\.(com|invalid)|test\.(com|invalid))$/i;
const ALLOW_PHONE = new Set([
  '13800138000', '13800138001', '13800138002', '13800138003',
  '13900139000', '13900000000', '13700137000', '13600136000', '13500135000',
  '13400134000', '13300133000'
]);

function scanText(file, text) {
  const hits = [];
  text.split(/\r?\n/).forEach(function (line, i) {
    let m;
    PHONE.lastIndex = 0;
    while ((m = PHONE.exec(line))) {
      if (!ALLOW_PHONE.has(m[0])) hits.push(file + ':' + (i + 1) + ' 疑似手机号 ' + m[0]);
    }
    EMAIL.lastIndex = 0;
    while ((m = EMAIL.exec(line))) {
      if (!ALLOW_EMAIL.test(m[0])) hits.push(file + ':' + (i + 1) + ' 疑似邮箱 ' + m[0]);
    }
    IDCARD.lastIndex = 0;
    while ((m = IDCARD.exec(line))) hits.push(file + ':' + (i + 1) + ' 疑似身份证 ' + m[0]);
    LONGNUM.lastIndex = 0;
    while ((m = LONGNUM.exec(line))) hits.push(file + ':' + (i + 1) + ' 疑似卡号/订单号 ' + m[0]);
  });
  return hits;
}

function main() {
  const files = listFiles();
  const problems = [];
  files.forEach(function (file) {
    if (/^(node_modules|dist)\//.test(file)) return;
    if (file === 'package-lock.json') return;
    if (BINARY_EXT.test(file)) {
      if (!FIXTURE_OK.test(file) && !ASSET_OK.test(file)) problems.push(file + ' 是账单/图片/压缩包类文件，不能进仓库');
      return;
    }
    if (!TEXT_EXT.test(file)) return;
    let text;
    try { text = fs.readFileSync(path.join(ROOT, file), 'utf8'); }
    catch (e) { return; }
    problems.push.apply(problems, scanText(file, text));
  });

  if (problems.length) {
    console.error('发现可能泄露个人信息的文件或内容：');
    problems.forEach(function (p) { console.error('  - ' + p); });
    console.error('\n请删除或脱敏后再提交。测试账单只能放 tests/fixtures 下的合成样本。');
    process.exit(1);
  }
  console.log('隐私检查通过：' + files.length + ' 个文件，未发现手机号/邮箱/身份证/长卡号或账单文件。');
}

main();
