'use strict';

/**
 * 由 js/legal.js 生成：
 *   PRIVACY.md / TERMS.md        提交商店、软著材料用的 Markdown
 *   docs/privacy.html / docs/terms.html   可挂到已备案域名的网页（商店要求独立可访问链接）
 *
 * 用法：
 *   node scripts/build-legal.js          生成
 *   node scripts/build-legal.js --check  只校验是否与源一致（CI / 测试用）
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const legal = require(path.join(ROOT, 'js', 'legal.js'));

const CN_NUM = ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十',
  '十一', '十二', '十三', '十四', '十五', '十六', '十七', '十八', '十九', '二十'];

function sections(doc) {
  const list = doc.sections.slice();
  list.push({
    h: '联系我们',
    p: [legal.contactNote],
    list: [legal.contactEmail
      ? '邮箱：' + legal.contactEmail
<<<<<<< HEAD
      : '邮箱：（上线前填写，见 js/legal.js 的 contactEmail）']
=======
      : '邮箱：（提审前在 js/legal.js 顶部 CONTACT_EMAIL 填写真实邮箱）']
>>>>>>> main
  });
  return list;
}

function toMarkdown(doc) {
  const out = [];
  out.push('# ' + legal.appName + ' ' + doc.title);
  out.push('');
  out.push('更新日期：' + legal.updatedAt);
  out.push('');
  out.push('生效日期：' + legal.updatedAt);
  out.push('');
  out.push(doc.summary);
  out.push('');
  sections(doc).forEach(function (s, i) {
    out.push('## ' + (CN_NUM[i] || (i + 1)) + '、' + s.h);
    out.push('');
    (s.p || []).forEach(function (p) { out.push(p); out.push(''); });
    if (s.list && s.list.length) {
      s.list.forEach(function (item) { out.push('- ' + item); });
      out.push('');
    }
  });
  out.push('---');
  out.push('');
  out.push('本文档由 js/legal.js 自动生成，请勿直接编辑；修改请改源文件后运行 `node scripts/build-legal.js`。');
  out.push('');
  return out.join('\n');
}

function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function toHtml(doc) {
  const body = [];
  body.push('<header class="top"><div class="app">' + esc(legal.appName) + '</div>' +
    '<h1>' + esc(doc.title) + '</h1>' +
    '<div class="meta">更新日期：' + esc(legal.updatedAt) + ' · 生效日期：' + esc(legal.updatedAt) + '</div></header>');
  body.push('<p class="summary">' + esc(doc.summary) + '</p>');
  sections(doc).forEach(function (s, i) {
    body.push('<section><h2><span class="no">' + esc(CN_NUM[i] || (i + 1)) + '</span>' + esc(s.h) + '</h2>');
    (s.p || []).forEach(function (p) { body.push('<p>' + esc(p) + '</p>'); });
    if (s.list && s.list.length) {
      body.push('<ul>' + s.list.map(function (item) { return '<li>' + esc(item) + '</li>'; }).join('') + '</ul>');
    }
    body.push('</section>');
  });
  body.push('<footer>本文档由应用内的条款数据自动生成。如与 App 内展示不一致，以 App 内最新版本为准。</footer>');

  return '<!DOCTYPE html>\n<html lang="zh-CN">\n<head>\n<meta charset="utf-8">\n' +
    '<meta name="viewport" content="width=device-width,initial-scale=1">\n' +
    '<title>' + esc(legal.appName) + ' · ' + esc(doc.title) + '</title>\n' +
    '<style>\n' + STYLE + '</style>\n</head>\n<body>\n<main>\n' + body.join('\n') + '\n</main>\n</body>\n</html>\n';
}

const STYLE = [
  ':root{--bg:#f6f7f9;--card:#fff;--text:#1b1d21;--muted:#6b7280;--line:#e5e7eb;--accent:#2563eb}',
  '@media (prefers-color-scheme:dark){:root{--bg:#121417;--card:#1a1d22;--text:#e8eaed;--muted:#9aa3af;--line:#2a2f37;--accent:#7aa2ff}}',
  '*{box-sizing:border-box}',
  'body{margin:0;background:var(--bg);color:var(--text);font:16px/1.75 -apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif}',
  'main{max-width:760px;margin:0 auto;padding:28px 20px 64px;background:var(--card);min-height:100vh}',
  '.top .app{color:var(--accent);font-weight:700;letter-spacing:.08em;font-size:13px}',
  'h1{font-size:26px;margin:6px 0 8px}',
  '.meta{color:var(--muted);font-size:13px}',
  '.summary{margin:20px 0 8px;padding:14px 16px;background:var(--bg);border-radius:12px;color:var(--muted)}',
  'section{margin-top:26px;padding-top:18px;border-top:1px solid var(--line)}',
  'h2{font-size:17px;margin:0 0 10px;display:flex;gap:8px;align-items:baseline}',
  'h2 .no{color:var(--accent);font-size:13px;font-weight:600}',
  'p{margin:8px 0}',
  'ul{margin:8px 0;padding-left:20px}',
  'li{margin:5px 0}',
  'footer{margin-top:34px;padding-top:16px;border-top:1px solid var(--line);color:var(--muted);font-size:12px}',
  'a{color:var(--accent)}'
].join('\n');

const targets = [
  { file: 'PRIVACY.md', content: toMarkdown(legal.privacy) },
  { file: 'TERMS.md', content: toMarkdown(legal.terms) },
  { file: 'docs/privacy.html', content: toHtml(legal.privacy) },
  { file: 'docs/terms.html', content: toHtml(legal.terms) }
];

const check = process.argv.indexOf('--check') !== -1;
let stale = 0;

targets.forEach(function (t) {
  const abs = path.join(ROOT, t.file);
  const exists = fs.existsSync(abs);
  const current = exists ? fs.readFileSync(abs, 'utf8') : '';
  const same = current.replace(/\r\n/g, '\n') === t.content;
  if (check) {
    if (!same) {
      stale += 1;
      console.error('✗ ' + t.file + (exists ? ' 与 js/legal.js 不一致' : ' 不存在'));
    } else {
      console.log('✓ ' + t.file);
    }
    return;
  }
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, t.content, 'utf8');
  console.log('写入 ' + t.file);
});

if (!legal.contactEmail) {
<<<<<<< HEAD
  console.warn('! js/legal.js 的 contactEmail 还是空的，提交商店前必须填写真实邮箱');
=======
  console.warn('! js/legal.js 顶部的 CONTACT_EMAIL 还是空的，提审前必须填真实邮箱');
>>>>>>> main
}

if (check && stale) {
  console.error('\n有 ' + stale + ' 个文件过期，请运行 node scripts/build-legal.js');
  process.exit(1);
}
