// CSS 层叠架构断言
//   用法: node scripts/verify-css-layers.mjs [dist目录]
//
// 为什么需要这个脚本：
//   Tailwind 与站内手写 CSS 混用时最常见的问题是「写了工具类却不生效」。
//   根因是 CSS 层叠里 **未分层样式的优先级高于任何 @layer**——
//   若把 global.css 留在层外，它会盖住全部 Tailwind 工具类，且肉眼看不出原因。
//   本脚本把"层顺序正确、自有样式在层内、工具类在 utilities 层且晚于 components"
//   变成可断言的事实。
//
// 实测到的两个坑（本脚本已适配）：
//   1) 压缩器会删掉 `@layer a,b,c;` 顺序声明 —— 所以不能依赖该语句，
//      必须按各层块在产物中的**字节偏移**判定先后（偏移大者优先）。
//   2) Astro 的 `inlineStylesheets: 'auto'` 会把小样式表内联进页面 HTML，
//      且 `<style>` 里的选择器会被加上 data-astro-cid-* 作用域属性 ——
//      所以匹配选择器必须用前缀匹配，且要同时扫描外部 CSS 与 HTML 内联样式。
import fs from 'node:fs';
import path from 'node:path';

const DIST = path.resolve(process.argv[2] || 'dist');
/** 用于比对 token 定义数（见断言 2b） */
const SRC = path.resolve('src');

if (!fs.existsSync(DIST)) {
  console.error(`找不到 ${DIST}，请先 npm run build`);
  process.exit(1);
}

/* ---------- 收集 CSS（外部文件 + HTML 内联） ---------- */

const parts = []; // { src, css, external }
(function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else if (e.name.endsWith('.css')) {
      parts.push({ src: path.relative(DIST, p).replace(/\\/g, '/'), css: fs.readFileSync(p, 'utf8'), external: true });
    } else if (e.name.endsWith('.html')) {
      const html = fs.readFileSync(p, 'utf8');
      const src = path.relative(DIST, p).replace(/\\/g, '/');
      let n = 0;
      for (const m of html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)) {
        parts.push({ src: `${src}#style${++n}`, css: m[1], external: false });
      }
    }
  }
})(DIST);

if (!parts.length) {
  console.error(`未找到任何 CSS（外部或内联），请先 npm run build`);
  process.exit(1);
}

/* ---------- 按 @layer 块切分，记录选择器与层偏移 ---------- */

/** 返回 { entries: [{sel, layer}], layerFirstOffset: Map<layer, offset> } */
function analyze(css) {
  const entries = [];
  const layerFirstOffset = new Map();
  const stack = [];
  let i = 0;

  while (i < css.length) {
    const rest = css.slice(i);
    const open = rest.match(/^@layer\s+([\w-]+)\s*\{/);
    if (open) {
      const name = open[1];
      if (!layerFirstOffset.has(name)) layerFirstOffset.set(name, i);
      stack.push(name);
      i += open[0].length;
      continue;
    }
    if (rest[0] === '}') {
      stack.pop();
      i++;
      continue;
    }
    const sel = rest.match(/^([^{}@]+)\{/);
    if (sel) {
      const selectorText = sel[1].trim();
      const layer = stack[stack.length - 1] || '(未分层)';
      for (const s of selectorText.split(',')) {
        const key = s.trim();
        if (key) entries.push({ sel: key, layer });
      }
      // 跳过规则体（带大括号配对）
      let depth = 1;
      let j = i + sel[0].length;
      while (j < css.length && depth > 0) {
        if (css[j] === '{') depth++;
        else if (css[j] === '}') depth--;
        j++;
      }
      i = j;
      continue;
    }
    i++;
  }
  return { entries, layerFirstOffset };
}

const allEntries = [];
const externalLayerOffset = new Map(); // 仅外部 CSS 用于跨层优先级判定

for (const part of parts) {
  const { entries, layerFirstOffset } = analyze(part.css);
  for (const e of entries) allEntries.push({ ...e, src: part.src, external: part.external });
  if (part.external) {
    for (const [l, o] of layerFirstOffset) {
      if (!externalLayerOffset.has(l)) externalLayerOffset.set(l, o);
    }
  }
}

/** 前缀匹配查找（Astro 会往选择器加 data-astro-cid-* 作用域属性） */
function find(prefix, opts = {}) {
  const list = allEntries.filter(
    (e) => e.sel.startsWith(prefix) && (opts.external === undefined || e.external === opts.external)
  );
  return list;
}

/* ---------- 报告 ---------- */

const externalCss = parts.filter((p) => p.external);
const totalBytes = parts.reduce((s, p) => s + p.css.length, 0);
console.log(`CSS 来源: ${parts.length} 处（外部 ${externalCss.length} / 内联 ${parts.length - externalCss.length}），合计 ${(totalBytes / 1024).toFixed(1)} KB`);
console.log(`外部 CSS: ${externalCss.map((p) => p.src).join(', ') || '（无）'}`);

const layerOrder = [...externalLayerOffset.entries()].sort((a, b) => a[1] - b[1]).map(([l]) => l);
console.log(`\n层顺序（按块字节偏移，后者优先）: ${layerOrder.length ? layerOrder.join(' → ') : '（无 @layer）'}`);
for (const [l, o] of [...externalLayerOffset.entries()].sort((a, b) => a[1] - b[1])) {
  const n = allEntries.filter((e) => e.external && e.layer === l).length;
  console.log(`  ${l.padEnd(12)} offset ${String(o).padStart(7)}  规则 ${String(n).padStart(5)} 条`);
}

/* ---------- 断言 ---------- */

const ok = [];
const errors = [];

// 1. 四个必需层都存在
const required = ['theme', 'base', 'components', 'utilities'];
for (const r of required) {
  if (!externalLayerOffset.has(r)) errors.push(`缺少 @layer ${r}`);
}
if (required.every((r) => externalLayerOffset.has(r))) {
  ok.push(`四个层齐备：${required.join(', ')}`);
}

// 2. utilities 必须晚于 components（否则工具类永远不会生效）
const ci = externalLayerOffset.get('components');
const ui = externalLayerOffset.get('utilities');
if (ci !== undefined && ui !== undefined) {
  if (ui > ci) ok.push(`utilities(offset ${ui}) 晚于 components(offset ${ci}) → 工具类优先 ✓`);
  else errors.push(`utilities(offset ${ui}) 早于 components(offset ${ci}) —— 工具类会被自有样式盖住`);
}

/*
  2b. token 不得被重复定义。
  踩过的坑：global.css 里 `@import './tokens.css'`，而 tailwind.css 也
  `@import './tokens.css' layer(base)` —— 于是 tokens 同时落在 base 与 components
  两层里，产物中每个 token 被定义两次（实测浪费约 8KB），而且
  components 层的定义会覆盖 base 层：两处值一旦不同，就会出现
  「改了 base 里的值却不生效」的隐蔽问题。

  判据：对 tokens.css 里定义的每个 token，它在产物 CSS 中的定义次数
  必须与源文件一致（主题相关的 token 会在暗/亮各定义一次，这是正确的）。
*/
{
  // 期望值取自**全部源 CSS**，而不是只取 tokens.css ——
  // 因为合法的重定义确实存在：主题块（暗/亮各一次）与
  // global.css 里的小屏响应式覆盖（`:root { --s7: 32px }`）。
  // 只看 tokens.css 会把这类合法重定义误报为重复。
  const srcDir = path.join(SRC, 'styles');
  if (fs.existsSync(srcDir)) {
    const srcDefs = new Map();
    for (const f of fs.readdirSync(srcDir)) {
      if (!f.endsWith('.css')) continue;
      const srcCss = fs.readFileSync(path.join(srcDir, f), 'utf8');
      for (const m of srcCss.matchAll(/(--[\w-]+)\s*:/g)) {
        srcDefs.set(m[1], (srcDefs.get(m[1]) || 0) + 1);
      }
    }
    /*
      判据：按「名:值」逐条比对，而不是只数名字。
      只数名字会误报两类**合法**情况：
        · Tailwind 默认主题自带同名 token（--radius-sm / --font-mono），
          我的值靠层序覆盖它 —— 名字相同但值不同，属正常
        · Lightning CSS 为 color-mix 生成降级对（先回退值、再现代值）——
          同一个 token 两条声明，同样是正常的
      真正可疑的是**完全相同的一条声明出现多次**，那才是重复 @import 的特征。
    */
    const dupes = [];
    const shippedCss = externalCss.map((p) => p.css).join('\n');
    for (const f of fs.readdirSync(srcDir)) {
      if (!f.endsWith('.css')) continue;
      const srcCss = fs.readFileSync(path.join(srcDir, f), 'utf8');
      for (const m of srcCss.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
        const decl = `${m[1]}:${m[2].trim()}`;
        const escaped = decl.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const n = (shippedCss.match(new RegExp(escaped, 'g')) || []).length;
        if (n > 1) dupes.push(`${decl.slice(0, 70)} —— 出现 ${n} 次`);
      }
    }
    if (dupes.length) {
      errors.push(`产物 CSS 中存在可疑的 token 重复定义（${dupes.length} 个）—— 检查是否有多余的 @import`);
      for (const d of dupes.slice(0, 8)) console.log(`  ✗ ${d}`);
      console.log('');
    } else {
      ok.push(`token 定义无重复（比对源 CSS 的 ${srcDefs.size} 个 token）`);
    }
  }
}

/*
  2c. 自引用检查。
  踩过的坑：`@theme inline { --font-display: var(--font-display) }` ——
  Tailwind 的 `--font-*` 命名空间与站内 token 同名，写映射就成了自引用。
  自定义属性自引用形成循环 → 该 token 在 computed-value 阶段失效
  （使用时变成 guaranteed-invalid，字体静默退回浏览器默认）。
  当时靠 `base` 层覆盖 `theme` 层侥幸正常，产物里看不出任何异常。
*/
{
  const selfRefs = new Set();
  for (const part of parts) {
    for (const m of part.css.matchAll(/(--[\w-]+)\s*:\s*var\(\s*(--[\w-]+)\s*\)/g)) {
      if (m[1] === m[2]) selfRefs.add(m[1]);
    }
  }
  if (selfRefs.size) {
    errors.push(`产物 CSS 存在自引用 token（循环引用 → computed-value 阶段失效）：${[...selfRefs].join(', ')}`);
  } else {
    ok.push('无自引用 token（--x: var(--x)）');
  }
}

// 3. 自有样式必须在层内（未分层会盖住工具类）
const ownSelectors = ['.btn', '.hero-title', '.stat', '.splash', '.ticker', '.nav'];
const unlayered = [];
const placed = [];
for (const s of ownSelectors) {
  const hits = find(s);
  if (!hits.length) continue;
  if (hits.every((h) => h.layer === '(未分层)')) unlayered.push(s);
  else placed.push(`${s}→${[...new Set(hits.map((h) => h.layer))].join('/')}`);
}
if (unlayered.length) errors.push(`自有样式未分层（会盖住工具类）：${unlayered.join(', ')}`);
if (placed.length) ok.push(`自有样式在层内：${placed.join(', ')}`);

// 4. Tailwind 工具类必须落在 utilities 层
const utils = ['.mt-8', '.grid', '.gap-2', '.border', '.p-4', '.text-2xl', '.text-acc2', '.tracking-tight'];
const utilFound = utils.filter((s) => find(s, { external: true }).some((e) => e.layer === 'utilities'));
const utilMissing = utils.filter((s) => !utilFound.includes(s));
if (utilFound.length >= 5) ok.push(`工具类位于 utilities 层（${utilFound.length}/${utils.length}）：${utilFound.join(', ')}`);
if (utilFound.length < 5) {
  errors.push(
    `utilities 层工具类过少（命中 ${utilFound.length}/${utils.length}）—— ` +
      `检查 src/styles/tailwind.css 是否被引入、@theme 映射是否存在。缺失：${utilMissing.join(', ')}`
  );
}

// 5. @theme 映射已输出
if (/--color-acc2\s*:/.test(parts.map((p) => p.css).join('\n')) || /var\(--acc2\)/.test(allEntries.map((e) => e.sel).join(''))) {
  ok.push('@theme 映射已输出（--acc2 可用于工具类）');
} else if (/text-acc2|\.text-acc2/.test(parts.map((p) => p.css).join('\n'))) {
  ok.push('@theme 映射已输出（.text-acc2 已生成）');
} else {
  errors.push('未找到 --acc2 的 theme 映射');
}

// 6. 内联样式里的自有类也要在层内（Astro scoped style）
const inlineOwn = allEntries.filter((e) => !e.external && /probe-k|probe-row|probe-bar/.test(e.sel));
if (inlineOwn.length) {
  const layers = [...new Set(inlineOwn.map((e) => e.layer))];
  if (layers.every((l) => l !== '(未分层)')) ok.push(`内联自有样式也在层内（${layers.join('/')}）：${inlineOwn.length} 条`);
  else errors.push('内联自有样式存在未分层规则');
}

console.log('\n── 断言 ──');
for (const s of ok) console.log(`  ✓ ${s}`);
for (const s of errors) console.log(`  ✗ ${s}`);

if (errors.length) {
  console.log(`\n→ ${errors.length} 项失败`);
  process.exit(1);
}
console.log('\n→ 层叠架构按预期工作：工具类优先，自有样式可被工具类覆盖');
