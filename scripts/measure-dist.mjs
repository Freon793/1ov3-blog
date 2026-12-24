// 包体测量 —— 按"访客真实要下载多少字节"核算，而不是数产物文件大小
//   用法: node scripts/measure-dist.mjs [dist目录] [入口html]
//
// 为什么这么算：站点跑在家宽 35Mbps 上行（≈4.4MB/s），决定体验的是
// **打开一个页面需要传输多少字节**。而字体是 CSS 里 @font-face 引用的，
// 只解析 HTML 会得出"首屏字体 0 KB"的假结论 —— 本脚本顺着 CSS 解析到底。
//
// 关键区分（v2 修正）：
//   · 带 unicode-range 的字体 = 条件加载，只有页面真的用到该字符区间才下载
//   · 不带 unicode-range 的字体 = 必然下载
//   · 覆盖基本拉丁(U+0020–U+007E)的条件字体 = 本站文本一定会用到，计入必需
//   · 其他条件字体（天城文/西里尔/越南语…）= 计入"上限"但不计入必需
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const DIST = path.resolve(process.argv[2] || 'dist');
const ENTRY = path.resolve(process.argv[3] || 'dist/index.html');

/** 首屏预算（PLAN.md §3）：35Mbps 家宽下 10 并发访客不至于打满上行 */
const BUDGET = {
  totalBrotli: 1.2 * 1024 * 1024, // 首屏总传输 ≤1.2MB
  initialJsBrotli: 120 * 1024,    // 首屏 JS（含 React 岛）≤120KB
};

if (!fs.existsSync(DIST)) {
  console.error(`找不到 ${DIST}，请先构建：npm run build`);
  process.exit(1);
}

const kb = (n, d = 1) => (n / 1024).toFixed(d) + ' KB';
const rel = (p) => path.relative(DIST, p).replace(/\\/g, '/');
const toDistRel = (u, fromRel) => {
  if (u.startsWith('data:') || /^https?:/.test(u) || u.startsWith('//')) return null;
  if (u.startsWith('/')) return u.slice(1);
  return path.posix.normalize(path.posix.join(path.posix.dirname(fromRel), u));
};

function sizes(file) {
  const buf = fs.readFileSync(file);
  return {
    raw: buf.length,
    gzip: zlib.gzipSync(buf, { level: 9 }).length,
    brotli: zlib.brotliCompressSync(buf, {
      params: {
        [zlib.constants.BROTLI_PARAM_QUALITY]: 11,
        [zlib.constants.BROTLI_PARAM_SIZE_HINT]: buf.length,
      },
    }).length,
  };
}

const typeOf = (f) => {
  const e = path.extname(f).toLowerCase();
  if (e === '.js' || e === '.mjs') return 'js';
  if (e === '.css') return 'css';
  if (e === '.html') return 'html';
  if (['.woff2', '.woff', '.ttf', '.otf'].includes(e)) return 'font';
  if (['.png', '.jpg', '.jpeg', '.webp', '.avif', '.gif', '.svg'].includes(e)) return 'img';
  return 'other';
};

/* ---------- 1. 全量产物（部署体积） ---------- */

const all = [];
(function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else all.push(rel(p));
  }
})(DIST);

const byType = {};
let deployRaw = 0;
let deployTransfer = 0;
for (const f of all) {
  const t = typeOf(f);
  const s = sizes(path.join(DIST, f));
  byType[t] ??= { n: 0, raw: 0, brotli: 0 };
  byType[t].n++;
  byType[t].raw += s.raw;
  byType[t].brotli += s.brotli;
  deployRaw += s.raw;
  deployTransfer += s.brotli;
}

console.log(`产物目录: ${DIST}   文件 ${all.length} 个`);
console.log('\n── 部署体积（全量产物）──');
console.log('类型      文件数      原始      brotli');
for (const [t, v] of Object.entries(byType).sort((a, b) => b[1].raw - a[1].raw)) {
  console.log(
    `${t.padEnd(8)} ${String(v.n).padStart(5)}  ${kb(v.raw).padStart(10)} ${kb(v.brotli).padStart(11)}`
  );
}
console.log(`${'合计'.padEnd(7)} ${String(all.length).padStart(5)}  ${kb(deployRaw).padStart(10)} ${kb(deployTransfer).padStart(11)}`);

/* ---------- 2. unicode-range 解析 ---------- */

/**
 * 判断 unicode-range 是否覆盖基本拉丁 U+0020–U+007E。
 * 支持 U+XX、U+XX-YY、U+XX?? 三种写法。
 */
function coversBasicLatin(rangeText) {
  if (!rangeText) return true; // 没有 unicode-range = 一次下载全部
  const BASIC_LO = 0x20;
  const BASIC_HI = 0x7e;
  for (const raw of rangeText.split(',')) {
    const t = raw.trim();
    if (!t) continue;
    const m = t.match(/^[Uu]\+([0-9A-Fa-f?]{1,6})(?:-([0-9A-Fa-f]{1,6}))?$/);
    if (!m) continue;
    let lo;
    let hi;
    if (m[1].includes('?')) {
      lo = parseInt(m[1].replace(/\?/g, '0'), 16);
      hi = parseInt(m[1].replace(/\?/g, 'F'), 16);
    } else {
      lo = parseInt(m[1], 16);
      hi = m[2] ? parseInt(m[2], 16) : lo;
    }
    if (lo <= BASIC_HI && hi >= BASIC_LO) return true;
  }
  return false;
}

/** 解析 CSS：返回 url() 引用 + 按 @font-face 块分组的字体信息 */
function parseCss(cssRel) {
  const css = fs.readFileSync(path.join(DIST, cssRel), 'utf8');
  const urls = new Set();
  for (const m of css.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/g)) {
    const r = toDistRel(m[1].trim(), cssRel);
    if (r) urls.add(r);
  }
  // 必须按"块"分组：同一个 unicode-range 会出现在 600 和 700 两个块里，
  // 用 family|unicode-range 做键会让后一个块覆盖前一个，导致漏算字体。
  const blocks = [];
  for (const m of css.matchAll(/@font-face\s*\{([^}]*)\}/g)) {
    const body = m[1];
    const family = (body.match(/font-family\s*:\s*([^;}]+)/) || [])[1]?.trim().replace(/["']/g, '');
    const weight = (body.match(/font-weight\s*:\s*([^;}]+)/) || [])[1]?.trim();
    const src = (body.match(/src\s*:\s*([^;}]+)/) || [])[1] || '';
    const unicodeRange = (body.match(/unicode-range\s*:\s*([^;}]+)/) || [])[1]?.trim();
    const files = [];
    for (const f of src.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)\s*(?:format\(\s*["']?([\w-]+)["']?\s*\))?/g)) {
      const r = toDistRel(f[1].trim(), cssRel);
      if (r) files.push({ file: r, format: f[2] || '?' });
    }
    if (files.length) blocks.push({ family, weight, unicodeRange, files });
  }
  return { urls: [...urls], blocks };
}

/* ---------- 3. 首屏解析 ---------- */

if (!fs.existsSync(ENTRY)) {
  console.log(`\n⚠ 入口 ${ENTRY} 不存在，跳过首屏核算`);
  process.exit(0);
}
const entryRel = rel(ENTRY);

const direct = new Set();
{
  const html = fs.readFileSync(ENTRY, 'utf8');
  for (const m of html.matchAll(/<link[^>]+href="([^"]+)"/g)) {
    if (/rel="(stylesheet|preload|modulepreload|icon|apple-touch-icon)"/.test(m[0])) {
      const r = toDistRel(m[1], entryRel);
      if (r) direct.add(r);
    }
  }
  for (const m of html.matchAll(/<script[^>]+src="([^"]+)"/g)) {
    const r = toDistRel(m[1], entryRel);
    if (r) direct.add(r);
  }
  for (const m of html.matchAll(/<img[^>]+src="([^"]+)"/g)) {
    const r = toDistRel(m[1], entryRel);
    if (r) direct.add(r);
  }
}

// 顺着 CSS 再解析一层
const nested = new Set();
const blocks = [];
for (const f of direct) {
  if (typeOf(f) !== 'css') continue;
  const { urls, blocks: bb } = parseCss(f);
  for (const u of urls) nested.add(u);
  blocks.push(...bb);
}

// 文件 → 所属 @font-face 块
const blockOf = new Map();
for (const b of blocks) for (const f of b.files) blockOf.set(f.file, b);

const fontsAll = [...new Set([...nested, ...direct].filter((f) => typeOf(f) === 'font'))];

/**
 * 浏览器只取一个 @font-face 里**第一个它支持的格式**（现代浏览器一律 woff2）。
 * 所以同一块里的 woff / ttf / otf 都不会被下载。
 *
 * 这里曾只排除 woff、漏了 ttf —— 于是 KaTeX 的 20 个 ttf 被误算成"必然下载"，
 * 把数学页的首屏数字抬到 612KB。数字错了，判断就跟着错。
 */
const FORMAT_RANK = { woff2: 0, woff: 1, truetype: 2, ttf: 2, opentype: 3, otf: 3 };

function preferredFile(block) {
  let best = null;
  let bestRank = Infinity;
  for (const f of block.files) {
    const r = FORMAT_RANK[f.format] ?? 9;
    if (r < bestRank) {
      bestRank = r;
      best = f.file;
    }
  }
  return best;
}

/**
 * 该字体文件是否会被浏览器真正下载：
 *  · 不是块内首选格式 → 不会被取（woff2 存在时 woff/ttf 都是死重）
 *  · 带 unicode-range 时，只有页面真的用到该区间才下载
 */
function willDownload(file) {
  const b = blockOf.get(file);
  if (!b) return true; // 非 @font-face 引用（图片等）
  if (preferredFile(b) !== file) return false;
  return coversBasicLatin(b.unicodeRange);
}

const needed = new Map();   // 首屏必然传输
const optional = new Map(); // 条件加载（本站文本用不到）
const deadFormat = new Map(); // 非首选格式：浏览器不会取，但确实被打进了 dist

function add(map, file) {
  const p = path.join(DIST, file);
  if (!fs.existsSync(p)) return;
  map.set(file, sizes(p));
}

add(needed, entryRel);
for (const f of [...direct, ...nested]) {
  if (typeOf(f) === 'font') continue;
  add(needed, f);
}
for (const f of fontsAll) {
  const b = blockOf.get(f);
  if (b && preferredFile(b) !== f) {
    add(deadFormat, f); // 单独归类，既不进必需也不算条件
    continue;
  }
  if (willDownload(f)) add(needed, f);
  else add(optional, f);
}

console.log(`\n── 首屏核算：${entryRel} ──`);
const sum = (m, field) => [...m.values()].reduce((s, v) => s + v[field], 0);

for (const [t, label] of [['html', 'HTML'], ['css', 'CSS'], ['js', 'JS'], ['img', '图片'], ['font', '字体'], ['other', '其他']]) {
  const files = [...needed.entries()].filter(([f]) => typeOf(f) === t);
  if (!files.length) continue;
  console.log(`  ${label}（${files.length}）`);
  for (const [f, v] of files) {
    console.log(`      ${kb(v.raw).padStart(10)}  原始 ${kb(v.brotli).padStart(9)}  brotli   ${f}`);
  }
}

const needTotal = sum(needed, 'brotli');
const optTotal = sum(optional, 'brotli');
const jsTotal = [...needed.entries()]
  .filter(([f]) => typeOf(f) === 'js')
  .reduce((s, [, v]) => s + v.brotli, 0);
const fontTotal = [...needed.entries()]
  .filter(([f]) => typeOf(f) === 'font')
  .reduce((s, [, v]) => s + v.brotli, 0);

/* ── 加载阶段必须分开记 ──────────────────────────────────────────
   入口 JS = HTML 里 <script src> / modulepreload 直接引用的那几块（约 9KB）。
   实际首访下载 = 入口 + 按 media 条件水合的岛（astro-island 的 component-url /
   renderer-url）以及它们传递 import 的 chunk —— 桌面、允许动效时会含 React DOM
   与 Three.js，总量约 300KB。以前只报入口体积，会让人误以为首访只有 9KB。 */
const entryJsFiles = [...needed.keys()].filter((f) => typeOf(f) === 'js');
const entryJsTotal = entryJsFiles.reduce((s, f) => s + sizes(path.join(DIST, f)).brotli, 0);

function jsClosure(seeds) {
  const seen = new Set();
  const queue = [...seeds];
  while (queue.length) {
    const f = queue.pop();
    if (seen.has(f)) continue;
    const p = path.join(DIST, f);
    if (!fs.existsSync(p)) continue;
    seen.add(f);
    if (typeOf(f) !== 'js') continue;
    const src = fs.readFileSync(p, 'utf8');
    const refs = [];
    for (const m of src.matchAll(/\bfrom\s*["']([^"']+\.js)["']/g)) refs.push(m[1]);
    for (const m of src.matchAll(/\bimport\s*["']([^"']+\.js)["']/g)) refs.push(m[1]);
    for (const m of src.matchAll(/\bimport\s*\(\s*["']([^"']+\.js)["']\s*\)/g)) refs.push(m[1]);
    for (const ref of refs) {
      if (/^(https?:)?\/\//.test(ref)) continue;
      const resolved = ref.startsWith('.')
        ? path.posix.normalize(path.posix.join(path.posix.dirname(f), ref))
        : ref.replace(/^\//, '');
      if (resolved.startsWith('..')) continue;
      queue.push(resolved);
    }
  }
  return seen;
}

const islandSeeds = [];
{
  const html = fs.readFileSync(ENTRY, 'utf8');
  for (const m of html.matchAll(/<astro-island\b[^>]*>/g)) {
    for (const a of m[0].matchAll(/(?:component-url|renderer-url)="([^"]+)"/g)) {
      const r = toDistRel(a[1], entryRel);
      if (r) islandSeeds.push(r);
    }
  }
}
const islandJsFiles = [...jsClosure(islandSeeds)].filter(
  (f) => typeOf(f) === 'js' && !needed.has(f),
);
const islandJsTotal = islandJsFiles.reduce((s, f) => s + sizes(path.join(DIST, f)).brotli, 0);

console.log(`\n  首屏必需（brotli）      : ${kb(needTotal)}`);
console.log(`    入口 JS（HTML 直接引用）: ${kb(entryJsTotal)}（${entryJsFiles.length} 个）`);
if (islandJsTotal > 0) {
  console.log(
    `    岛屿 JS（条件水合，桌面首访估算）: ${kb(islandJsTotal)}（${islandJsFiles.length} 个）`
  );
  console.log(`    首访 JS 合计（入口 + 岛屿）: ${kb(entryJsTotal + islandJsTotal)}`);
  console.log('      ↑ 预算只约束「入口 JS」；岛按 any-hover / 屏宽 / 动效偏好门控，移动端与减少动效用户不下载');
}
console.log(`    其中字体（会用到）     : ${kb(fontTotal)}`);
if (optTotal > 0) {
  console.log(`  条件加载字体（本站文本用不到）: ${kb(optTotal)}  ← ${optional.size} 个文件`);
  console.log(`  首屏上限（必需+条件）   : ${kb(needTotal + optTotal)}`);
}
if (deadFormat.size > 0) {
  const deadTotal = [...deadFormat.values()].reduce((s, v) => s + v.raw, 0);
  console.log(
    `\n  ⚠ 非首选格式字体（浏览器不会取，但确实打进了 dist）: ${kb(deadTotal)}  ← ${deadFormat.size} 个文件`
  );
  console.log('    属部署体积浪费；KaTeX/高版本 @fontsource 都可能带进来');
  const exts = new Map();
  for (const f of deadFormat.keys()) {
    const e = path.extname(f);
    exts.set(e, (exts.get(e) || 0) + 1);
  }
  console.log(`    构成: ${[...exts].map(([e, n]) => `${e} × ${n}`).join('  ')}`);
}

/* ---------- 4. 预算判定 ---------- */

console.log('\n── 预算判定（PLAN.md §3）──');
const checks = [
  ['首屏总传输 ≤ 1.2MB', needTotal, BUDGET.totalBrotli],
  // 预算只约束 HTML 直接引用的入口 JS；按条件水合的岛屿另作信息报告，不混进这个阈值
  ['入口 JS ≤ 120KB', jsTotal, BUDGET.initialJsBrotli],
];
let fail = 0;
for (const [label, val, limit] of checks) {
  const ok = val <= limit;
  if (!ok) fail++;
  console.log(
    `  ${ok ? '✓' : '✗'} ${label.padEnd(22)} 实测 ${kb(val).padStart(10)}  用量 ${((val / limit) * 100).toFixed(0).padStart(4)}%`
  );
}

const lazyJs = [...needed.keys()].length
  ? all.filter((f) => typeOf(f) === 'js' && !needed.has(f) && !f.startsWith('admin/'))
  : [];
if (lazyJs.length) {
  const tot = lazyJs.reduce((s, f) => s + sizes(path.join(DIST, f)).brotli, 0);
  console.log(`\n  懒加载 / 未在入口引用的 JS: ${lazyJs.length} 个，合计 ${kb(tot)}`);
  for (const f of lazyJs) console.log(`    ${kb(sizes(path.join(DIST, f)).brotli).padStart(10)}  ${f}`);
}

process.exit(fail ? 1 : 0);
