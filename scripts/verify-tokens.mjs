// 设计令牌完整性校验
//   用法: node scripts/verify-tokens.mjs [src目录]
//
// 为什么需要它：
//   token 迁移最危险的失败模式是**静默失效**——把 --acc 改名或删掉，
//   别处 8 个 var(--acc) 不会报错，只会退化成"无颜色"，而肉眼看不出是哪个环节断了。
//   本脚本把这个风险变成可断言事实：
//     1) 样式表里不允许出现绕过 token 的硬编码色值（否则"一处换色全站生效"不成立）
//     2) 不允许出现自定义 cubic-bezier（SPEC 反向断言：官网零自定义贝塞尔）
//     3) 不允许硬编码数值圆角（应走 --radius）
//     4) 所有 var(--x) 引用必须能在源码里找到定义（抓改名/删除造成的失效）
//     5) 暗色与亮色主题必须定义**同一组**语义 token（否则亮色会静默继承暗色值）
import fs from 'node:fs';
import path from 'node:path';

const SRC = path.resolve(process.argv[2] || 'src');

if (!fs.existsSync(SRC)) {
  console.error(`找不到 ${SRC}`);
  process.exit(1);
}

/* ---------- 收集文件 ---------- */

const files = [];
(function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else if (/\.(css|astro|tsx|ts|js|mjs)$/.test(e.name)) files.push(p);
  }
})(SRC);

const rel = (p) => path.relative(process.cwd(), p).replace(/\\/g, '/');
const errors = [];
const ok = [];
const warns = [];

/**
 * 去掉注释但保留行结构。
 * 第一版扫描没有剥注释，于是把 tailwind.css 里"让工具类输出 var(--x)"这句
 * 说明性文字当成了真实的 token 引用 —— 注释里的示例不该触发断言。
 */
function stripComments(text, ext) {
  let out = text.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '));
  if (ext !== '.css') {
    out = out.replace(/(^|[^:'"\\])\/\/[^\n]*/g, (m, p1) => p1 + ' '.repeat(m.length - p1.length));
  }
  return out;
}
const stripOf = (file) => stripComments(fs.readFileSync(file, 'utf8'), path.extname(file));

/* ---------- 读取 tokens.css 并拆分主题块 ---------- */

const tokensPath = files.find((f) => f.endsWith(path.join('styles', 'tokens.css')));
if (!tokensPath) {
  errors.push('未找到 src/styles/tokens.css');
}
const tokensCss = tokensPath ? fs.readFileSync(tokensPath, 'utf8') : '';

/** 按选择器拆块，返回 [{ selector, vars: {name: value} }] */
function parseBlocks(css) {
  const out = [];
  let i = 0;
  while (i < css.length) {
    const rest = css.slice(i);
    if (rest.startsWith('/*')) {
      const end = rest.indexOf('*/');
      i += end === -1 ? rest.length : end + 2;
      continue;
    }
    const sel = rest.match(/^([^{}@/]+)\{/);
    if (sel) {
      const selector = sel[1].trim();
      let depth = 1;
      let j = i + sel[0].length;
      const start = j;
      while (j < css.length && depth > 0) {
        if (css[j] === '{') depth++;
        else if (css[j] === '}') depth--;
        j++;
      }
      const body = css.slice(start, j - 1);
      const vars = {};
      for (const m of body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) vars[m[1]] = m[2].trim();
      if (Object.keys(vars).length) out.push({ selector, vars });
      i = j;
      continue;
    }
    i++;
  }
  return out;
}

const blocks = parseBlocks(tokensCss);
const baseVars = new Set();
const themeVars = new Map(); // theme → Set
for (const b of blocks) {
  const m = b.selector.match(/data-theme=['"]?(\w+)/);
  if (m) themeVars.set(m[1], new Set(Object.keys(b.vars)));
  else baseVars.add(...[]), Object.keys(b.vars).forEach((k) => baseVars.add(k));
}

/* ---------- 收集全部 token 定义 ---------- */
const defined = new Set();
for (const f of files) {
  for (const m of stripOf(f).matchAll(/(--[\w-]+)\s*:/g)) defined.add(m[1]);
}

/* ---------- 1. 硬编码色值（tokens.css 之外） ---------- */

const HEX_RE = /#[0-9a-fA-F]{3,8}\b/g;
const ALLOW_HEX = [
  /mask(-image)?\s*:/, // mask 里的 #000 是"完全不透明"语义，不是主题色
  /-webkit-mask/,
];
const themeColorMetas = []; // theme-color 单独校验，不走硬编码色值规则
let hardcoded = [];
for (const f of files) {
  if (f === tokensPath) continue;
  const lines = stripOf(f).split('\n');
  const rawLines = fs.readFileSync(f, 'utf8').split('\n');
  lines.forEach((line, idx) => {
    if (/name=['"]theme-color['"]/.test(rawLines[idx])) {
      const m = rawLines[idx].match(/content=['"](#[0-9a-fA-F]{3,8})['"]/);
      const media = rawLines[idx].match(/prefers-color-scheme:\s*(\w+)/);
      themeColorMetas.push({ file: rel(f), line: idx + 1, value: m ? m[1] : null, scheme: media ? media[1] : null });
      return;
    }
    if (ALLOW_HEX.some((re) => re.test(line))) return;
    const hits = line.match(HEX_RE);
    if (hits) hardcoded.push({ file: rel(f), line: idx + 1, hits, text: line.trim().slice(0, 100) });
  });
}

// theme-color 必须与 tokens.css 对应主题的 --bg 一致（否则两处漂移且无人发现）
if (themeColorMetas.length) {
  const bgOf = (theme) => {
    const b = blocks.find((x) => new RegExp(`data-theme=['"]?${theme}`).test(x.selector));
    return b ? b.vars['--bg'] : undefined;
  };
  for (const meta of themeColorMetas) {
    const expect = meta.scheme ? bgOf(meta.scheme) : undefined;
    const norm = (v) => (v || '').toLowerCase();
    if (!expect) {
      errors.push(`${meta.file}:${meta.line} theme-color 无法校验（未找到 ${meta.scheme} 主题的 --bg）`);
    } else if (norm(meta.value) !== norm(expect)) {
      errors.push(`${meta.file}:${meta.line} theme-color ${meta.value} ≠ ${meta.scheme} 主题的 --bg ${expect}`);
    }
  }
  if (!errors.some((e) => e.includes('theme-color'))) {
    ok.push(`theme-color 与 tokens.css 的 --bg 一致（${themeColorMetas.length} 处）`);
  }
}

if (hardcoded.length) {
  errors.push(`发现 ${hardcoded.length} 处绕过 token 的硬编码色值 —— "一处换色全站生效"不成立`);
  for (const h of hardcoded.slice(0, 15)) {
    console.log(`  ✗ ${h.file}:${h.line}  ${h.hits.join(' ')}  →  ${h.text}`);
  }
  console.log('');
} else {
  ok.push('样式表中无绕过 token 的硬编码色值');
}

/* ---------- 2. 自定义 cubic-bezier ---------- */

let bezier = [];
for (const f of files) {
  if (f === tokensPath) continue; // tokens.css 的注释里会提到这个词
  stripOf(f).split('\n').forEach((line, idx) => {
    if (/cubic-bezier\(/.test(line)) bezier.push({ file: rel(f), line: idx + 1, text: line.trim().slice(0, 100) });
  });
}
if (bezier.length) {
  errors.push(`发现 ${bezier.length} 处自定义 cubic-bezier（SPEC 反向断言：官网零自定义贝塞尔）`);
  for (const b of bezier) console.log(`  ✗ ${b.file}:${b.line}  ${b.text}`);
  console.log('');
} else {
  ok.push('无自定义 cubic-bezier（只用 ease / ease-in-out / linear 关键字）');
}

/* ---------- 3. 硬编码数值圆角 ---------- */

let hardRadius = [];
for (const f of files) {
  if (f === tokensPath) continue;
  if (!f.endsWith('.css') && !f.endsWith('.astro')) continue;
  const lines = fs.readFileSync(f, 'utf8').split('\n');
  lines.forEach((line, idx) => {
    const m = line.match(/border-radius\s*:\s*([^;]+);/);
    if (!m) return;
    const v = m[1].trim();
    // 允许：0、50%、var(...)
    if (/^(0|50%|9999px)$/.test(v) || /var\(/.test(v)) return;
    hardRadius.push({ file: rel(f), line: idx + 1, text: line.trim().slice(0, 100) });
  });
}
if (hardRadius.length) {
  errors.push(`发现 ${hardRadius.length} 处硬编码数值圆角（应走 --radius / --radius-sm）`);
  for (const h of hardRadius) console.log(`  ✗ ${h.file}:${h.line}  ${h.text}`);
  console.log('');
} else {
  ok.push('无硬编码数值圆角（0 / 50% / var(--radius) 之外一律不允许）');
}

/* ---------- 3b. 清理已定义但无人使用的 token ---------- */

const used = new Set();
for (const f of files) {
  for (const m of stripOf(f).matchAll(/var\(\s*(--[\w-]+)/g)) used.add(m[1]);
}
const unusedTokens = [...defined].filter(
  (n) =>
    !used.has(n) &&
    // Tailwind 的 @theme 映射是通过生成工具类（.text-acc2 等）消费的，
    // 源码里不会出现字面 var(--color-*)，故不算未使用
    !n.startsWith('--color-')
);
if (unusedTokens.length) {
  warns.push(
    `${unusedTokens.length} 个 token 已定义但源码中无人引用（多为后续阶段的骨架常量，非错误）：${unusedTokens.join(', ')}`
  );
}

/* ---------- 4. 所有 var(--x) 引用必须可解析 ---------- */

const LOCAL_PREFIX = ['--tw-', '--swiper-', '--astro-'];
const unresolved = [];   // 无 fallback：真正的静默失效
const unresolvedWithFallback = []; // 有 fallback：能跑，但属于死代码，值得清理
for (const f of files) {
  stripOf(f).split('\n').forEach((line, idx) => {
    for (const m of line.matchAll(/var\(\s*(--[\w-]+)\s*(,?)/g)) {
      const name = m[1];
      const hasFallback = m[2] === ',';
      if (LOCAL_PREFIX.some((p) => name.startsWith(p))) continue;
      if (defined.has(name)) continue;
      const entry = { file: rel(f), line: idx + 1, name, text: line.trim().slice(0, 100) };
      (hasFallback ? unresolvedWithFallback : unresolved).push(entry);
    }
  });
}
if (unresolvedWithFallback.length) {
  const names = [...new Set(unresolvedWithFallback.map((u) => u.name))];
  warns.push(
    `${unresolvedWithFallback.length} 处 var() 引用了未定义 token 但带 fallback（能运行，属死代码）：${names.join(', ')}`
  );
}
if (unresolved.length) {
  errors.push(`发现 ${unresolved.length} 处 var() 引用了未定义的 token（改名/删除造成的静默失效）`);
  for (const u of unresolved.slice(0, 15)) console.log(`  ✗ ${u.file}:${u.line}  ${u.name}`);
  console.log('');
} else {
  ok.push(`所有 var() 引用均可解析（共定义 ${defined.size} 个 token）`);
}

/* ---------- 5. 两个主题定义同一组语义 token ---------- */

if (themeVars.size >= 2) {
  const [first, ...rest] = [...themeVars.entries()];
  const report = [];
  for (const [name, set] of rest) {
    const missing = [...first[1]].filter((k) => !set.has(k));
    const extra = [...set].filter((k) => !first[1].has(k));
    if (missing.length) report.push(`${name} 缺少（会回退到 ${first[0]}）：${missing.join(', ')}`);
    if (extra.length) report.push(`${name} 多出：${extra.join(', ')}`);
  }
  if (report.length) {
    errors.push('主题间 token 集合不一致');
    for (const r of report) console.log(`  ✗ ${r}`);
    console.log('');
  } else {
    ok.push(`主题 token 集合一致（${[...themeVars.keys()].join(' / ')}，各 ${first[1].size} 个）`);
  }
} else {
  errors.push(`只解析到 ${themeVars.size} 个主题块，期望至少 2 个（dark / light）`);
}

/* ---------- 汇总 ---------- */

console.log('── 令牌完整性断言 ──');
for (const s of ok) console.log(`  ✓ ${s}`);
for (const s of errors) console.log(`  ✗ ${s}`);
if (warns.length) {
  console.log('');
  for (const w of warns) console.log(`  ! ${w}`);
}

if (errors.length) {
  console.log(`\n→ ${errors.length} 项失败`);
  process.exit(1);
}
console.log('\n→ 令牌层完整：改一处 --acc 即可全站换色');
