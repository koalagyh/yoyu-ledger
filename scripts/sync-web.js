#!/usr/bin/env node
/**
 * 把网页版前端同步进 APK 工程（android/app/src/main/assets/www）。
 * 网页版和 APK 共用同一份 index.html / css / js，改完网页跑一次这个脚本即可。
 *
 *   node scripts/sync-web.js          复制并覆盖
 *   node scripts/sync-web.js --check  只检查是否已同步（不一致时退出码 1）
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..');
const DEST = path.join(ROOT, 'android', 'app', 'src', 'main', 'assets', 'www');
const FILES = ['index.html'];
const DIRS = ['css', 'js'];
const CHECK = process.argv.includes('--check');

function walk(dir, base, out) {
  if (!fs.existsSync(dir)) return out;
  for (const name of fs.readdirSync(dir).sort()) {
    const full = path.join(dir, name);
    const rel = base ? base + '/' + name : name;
    const st = fs.statSync(full);
    if (st.isDirectory()) walk(full, rel, out);
    else out.push({ rel, full });
  }
  return out;
}

function collect() {
  const list = [];
  for (const f of FILES) {
    const full = path.join(ROOT, f);
    if (fs.existsSync(full)) list.push({ rel: f, full });
  }
  for (const d of DIRS) walk(path.join(ROOT, d), d, list);
  return list;
}

function hashFile(p) {
  return crypto.createHash('sha1').update(fs.readFileSync(p)).digest('hex');
}

function main() {
  const files = collect();
  if (!files.length) {
    console.error('没有找到前端文件');
    process.exit(1);
  }

  if (CHECK) {
    const missing = [];
    const stale = [];
    for (const f of files) {
      const target = path.join(DEST, f.rel);
      if (!fs.existsSync(target)) missing.push(f.rel);
      else if (hashFile(target) !== hashFile(f.full)) stale.push(f.rel);
    }
    // 反向检查：APK 里有网页版已经不存在的文件
    const extra = walk(DEST, '', []).filter(function (x) {
      return !files.some(function (f) { return f.rel === x.rel; });
    }).map(function (x) { return x.rel; });

    if (missing.length || stale.length || extra.length) {
      console.error('APK 资源与网页版不一致');
      if (missing.length) console.error('  缺少: ' + missing.join(', '));
      if (stale.length) console.error('  过期: ' + stale.join(', '));
      if (extra.length) console.error('  多余: ' + extra.join(', '));
      console.error('请运行 node scripts/sync-web.js');
      process.exit(1);
    }
    console.log('APK 资源已同步（' + files.length + ' 个文件）');
    return;
  }

  fs.rmSync(DEST, { recursive: true, force: true });
  for (const f of files) {
    const target = path.join(DEST, f.rel);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(f.full, target);
  }
  console.log('已同步 ' + files.length + ' 个文件到 ' + path.relative(ROOT, DEST));
}

main();
