// 链接完整性校验
//   用法: node scripts/verify-links.mjs [dist目录]
//
// 为什么需要它：
//   站点的导航链接来自 src/data/site.json（可在后台改），而页面是 src/pages 下的独立文件。
//   两者没有任何机制保证一致 —— 实测就出现过：导航与首页主按钮都指向题解列表页，
//   而这个页面**从未被创建过**，点进去是 404，构建与其它校验全都不报错。
//   页面契约（verify-pages）只检查"页面该有的结构"，从不检查"链接指向的页面是否存在"。
//
//   所以本脚本把产物里所有内部链接解析一遍，逐个确认目标文件真的存在。
import fs from 'node:fs';
import path from 'node:path';

const DIST = path.resolve(process.argv[2] || 'dist');

if (!fs.existsSync(DIST)) {
  console.error(`找不到 ${DIST}，请先 npm run build`);
  process.exit(1);
}

/** 所有产物文件（相对 dist 的 posix 路径） */
const files = new Set();
/** 所有页面（相对路径） */
const pages = [];
(function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else {
      const rel = path.relative(DIST, p).replace(/\\/g, '/');
      files.add(rel);
      if (rel.endsWith('.html')) pages.push(rel);
    }
  }
})(DIST);

/** 把站内链接解析为产物文件路径；返回 null 表示无需检查 */
function resolve(target, fromPage) {
  let t = target.trim();
  if (!t) return null;
  // 外链、协议、锚点、data URI
  if (/^(https?:)?\/\//.test(t) || /^(mailto|tel|javascript|data):/.test(t)) return null;
  if (t.startsWith('#')) return null;

  // 去掉查询串与锚点
  t = t.split('#')[0].split('?')[0];
  if (!t) return null;

  // 相对路径：相对当前页面目录解析
  let abs;
  if (t.startsWith('/')) abs = t.slice(1);
  else abs = path.posix.normalize(path.posix.join(path.posix.dirname(fromPage), t));

  if (abs === '' || abs === '.') return 'index.html';

  // 目录形式 → index.html
  if (abs.endsWith('/')) return abs + 'index.html';

  // 无扩展名 → 先试同名目录的 index.html，再试原样
  if (!path.posix.extname(abs)) {
    if (files.has(abs + '/index.html')) return abs + '/index.html';
    if (files.has(abs)) return abs;
    return abs + '/index.html'; // 交给存在性检查报错
  }
  return abs;
}

const broken = [];
let checked = 0;

for (const page of pages) {
  const html = fs.readFileSync(path.join(DIST, page), 'utf8');
  const seen = new Set();

  for (const m of html.matchAll(/<a\b[^>]*\shref="([^"]*)"/g)) {
    const target = m[1];
    const resolved = resolve(target, page);
    if (!resolved) continue;
    const key = target + ' → ' + resolved;
    if (seen.has(key)) continue;
    seen.add(key);
    checked++;
    if (!files.has(resolved)) broken.push({ page, target, resolved });
  }
}

console.log(`产物页面: ${pages.length} 个 / 文件 ${files.size} 个`);
console.log(`检查了 ${checked} 条站内链接\n`);

if (broken.length) {
  console.log('── 失效链接 ──');
  for (const b of broken) {
    console.log(`  ✗ ${b.page}`);
    console.log(`      href="${b.target}"  →  期望产物 ${b.resolved}（不存在）`);
  }
  console.log(`\n→ ${broken.length} 条链接指向不存在的页面`);
  console.log('\n常见原因：');
  console.log('  · src/data/site.json 的 nav / hero 按钮里写了一个还没创建的页面');
  console.log('  · 页面在 src/pages 下被删掉或改名，但导航没同步');
  process.exit(1);
}

console.log('→ 所有站内链接均指向存在的页面');
