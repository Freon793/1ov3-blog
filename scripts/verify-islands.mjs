// 岛门控校验 —— 确认"按条件加载"是真的按条件，而不是形式上的
//   用法: node scripts/verify-islands.mjs [dist目录]
//
// 为什么需要它：
//   Astro 的 `client:media` 门控容易被两种东西破坏，而且都不会报错：
//     1) 构建器给岛 chunk 加了 <link rel="modulepreload">（浏览器会无视门控立即预取）
//     2) 某个页面直接 import 了重依赖，于是 three / React 进了该页首屏
//   两者都只在产物的 HTML 里看得出来，所以直接断言产物。
//
//   本脚本把"每个岛的水合条件"打印出来并做机器判定，避免靠肉眼读压缩后的 HTML。
import fs from 'node:fs';
import path from 'node:path';

const DIST = path.resolve(process.argv[2] || 'dist');

if (!fs.existsSync(DIST)) {
  console.error(`找不到 ${DIST}，请先 npm run build`);
  process.exit(1);
}

/** 体积较大的 chunk 前缀：这些绝不能出现在任何页面的首屏 */
const HEAVY = ['three.module', 'client.'];

const pages = [];
(function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else if (e.name.endsWith('.html')) pages.push({ rel: path.relative(DIST, p).replace(/\\/g, '/'), file: p });
  }
})(DIST);

if (!pages.length) {
  console.error('未找到任何 HTML 产物');
  process.exit(1);
}

const errors = [];
const summary = [];

for (const page of pages) {
  const html = fs.readFileSync(page.file, 'utf8');

  // 1. 岛及其水合条件
  const islands = [];
  for (const m of html.matchAll(/<astro-island\b([^>]*)>/g)) {
    const attrs = m[1];
    const client = (attrs.match(/\bclient="([^"]*)"/) || [])[1] || 'load';
    const componentUrl = (attrs.match(/component-url="([^"]*)"/) || [])[1] || '?';
    const optsRaw = (attrs.match(/opts="([^"]*)"/) || [])[1] || '';
    // opts 里是 HTML 实体编码的 JSON，解出 name / value
    const decoded = optsRaw.replace(/&quot;/g, '"').replace(/&amp;/g, '&');
    const name = (decoded.match(/"name":"([^"]+)"/) || [])[1] || '?';
    const value = (decoded.match(/"value":"([^"]*)"/) || [])[1] || '';
    islands.push({ client, name, componentUrl, value });
  }

  // 2. modulepreload：会让门控失效
  const preloads = [...html.matchAll(/<link[^>]*rel="modulepreload"[^>]*href="([^"]+)"/g)].map((m) => m[1]);
  const badPreloads = preloads.filter((h) => HEAVY.some((k) => h.includes(k)));

  // 3. 首屏直接引用重 chunk（排除 astro-island 的属性，那是门控后的懒加载路径）
  const withoutIslands = html.replace(/<astro-island\b[^>]*>/g, '');
  const leaked = HEAVY.filter((k) => withoutIslands.includes(k));

  const problem = [];
  if (badPreloads.length) problem.push(`modulepreload 预取了重 chunk: ${badPreloads.join(', ')}`);
  if (leaked.length) problem.push(`首屏直接引用重 chunk: ${leaked.join(', ')}`);
  for (const isl of islands) {
    if (isl.client === 'media' && !isl.value) problem.push(`岛 ${isl.name} 声明了 client:media 但没有条件值`);
  }

  if (problem.length) errors.push({ page: page.rel, problem });

  summary.push({
    rel: page.rel,
    islands,
    preloads: preloads.length,
  });
}

/* ── 输出 ── */
console.log(`产物页面: ${pages.length} 个\n`);
console.log('页面                                    岛  水合条件');
console.log('─'.repeat(96));
for (const s of summary) {
  if (!s.islands.length) {
    console.log(`${s.rel.padEnd(40)} ${String(0).padStart(2)}  （纯静态，零 JS 岛）`);
    continue;
  }
  s.islands.forEach((isl, i) => {
    const label = i === 0 ? s.rel.padEnd(40) : ' '.repeat(40);
    const cond = isl.client === 'media' ? `media: ${isl.value}` : isl.client;
    console.log(`${label} ${String(i + 1).padStart(2)}  ${isl.name}  →  ${cond}`);
  });
}

const gated = summary.flatMap((s) => s.islands).filter((i) => i.client === 'media').length;
const total = summary.flatMap((s) => s.islands).length;

/*
  预取检查。
  实测坑：ClientRouter 的运行时里有一句 `ke({prefetchAll:true})`，
  即**默认对所有链接开启 hover 预取**，而且产物 HTML 里看不到任何痕迹
  （不注入 prefetch 脚本或属性），极易被忽略。
  本站源站是家宽上行，CF 未命中时预取会直接打源站，所以必须显式收敛。
  设置生效的判据：astro.config 关了 prefetchAll，且产物里不存在
  硬编码的全量预取调用（`prefetchAll:!0`）。
*/
let blanketPrefetch = false;
{
  const astroDir = path.join(DIST, '_astro');
  if (fs.existsSync(astroDir)) {
    for (const f of fs.readdirSync(astroDir)) {
      if (!f.endsWith('.js')) continue;
      const s = fs.readFileSync(path.join(astroDir, f), 'utf8');
      // ClientRouter 自己的调用；若配置文件未生效，它会成为唯一初始化者
      if (s.includes('prefetchAll:!0')) {
        const cfg = fs.existsSync('astro.config.mjs') ? fs.readFileSync('astro.config.mjs', 'utf8') : '';
        if (!/prefetchAll:\s*false/.test(cfg)) blanketPrefetch = true;
      }
    }
  }
}

// /dev/bundle-probe 是刻意的例外：它存在的目的就是逐一测量 visible / only / load
// 各种水合模式的成本，因此那里必须保留非 media 的指令。生产页面不适用该豁免。
const prodIslands = summary.filter((s) => !s.rel.startsWith('dev/')).flatMap((s) => s.islands);
const prodGated = prodIslands.filter((i) => i.client === 'media').length;

console.log('\n── 断言 ──');
const checks = [
  ['生产页面所有岛均为条件水合（media 门控）', prodGated === prodIslands.length, `${prodGated}/${prodIslands.length}`],
  ['（/dev/bundle-probe 豁免：其存在目的就是对比各水合模式）', true, `${total - prodIslands.length} 个岛`],
  ['无 modulepreload 预取重 chunk（three / React 运行时）', errors.length === 0, ''],
  ['无页面在首屏直接引用重 chunk', errors.length === 0, ''],
  ['预取未全量开启（源站是家宽上行，见 astro.config.mjs 注释）', !blanketPrefetch, ''],
];

let failed = 0;
for (const [label, ok, note] of checks) {
  if (!ok) failed++;
  console.log(`  ${ok ? '✓' : '✗'} ${label}${note ? '  ' + note : ''}`);
}
for (const e of errors) {
  for (const p of e.problem) console.log(`      ${e.page}: ${p}`);
}

if (failed) {
  console.log(`\n→ ${failed} 项失败`);
  process.exit(1);
}
console.log('\n→ 岛门控有效：重依赖只在条件满足时才可能被请求');
