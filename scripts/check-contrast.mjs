// 对比度校验 —— 用 WCAG 2.1 相对亮度公式验证配色可读性
//   用法: node scripts/check-contrast.mjs [tokens.css]
//
// 为什么需要它：
//   主强调色从荧光黄 #FFFA00 换成青绿 #4FE3C1 时，深底上没问题，
//   但**亮底上青绿的对比度会掉到不可读**。这类问题靠眼睛估不准，
//   尤其在低亮度屏幕上。所以直接算 WCAG 对比度并设阈值门禁。
//
// 阈值：正文 4.5:1（AA）／大字与 UI 边界 3:1（AA large）
import fs from 'node:fs';
import path from 'node:path';

const FILE = path.resolve(process.argv[2] || 'src/styles/tokens.css');
if (!fs.existsSync(FILE)) {
  console.error(`找不到 ${FILE}`);
  process.exit(1);
}
const css = fs.readFileSync(FILE, 'utf8');

/* ---------- 解析 tokens.css：选择器 → {变量: 值} ---------- */

function parseBlocks(css) {
  const blocks = new Map(); // selector → {name: value}
  let i = 0;
  while (i < css.length) {
    const rest = css.slice(i);
    // 跳过注释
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
      for (const m of body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
        vars[m[1]] = m[2].trim();
      }
      if (Object.keys(vars).length) {
        blocks.set(selector, { ...(blocks.get(selector) || {}), ...vars });
      }
      i = j;
      continue;
    }
    i++;
  }
  return blocks;
}

const blocks = parseBlocks(css);
const themes = {};
for (const [selector, vars] of blocks) {
  const m = selector.match(/data-theme=['"]?(\w+)/);
  const name = m ? m[1] : selector === ':root' ? 'base' : null;
  if (!name) continue;
  themes[name] = { ...(themes[name] || {}), ...vars };
}

/* ---------- WCAG 对比度 ---------- */

function parseColor(v) {
  if (!v) return null;
  const s = v.trim().toLowerCase();
  let m = s.match(/^#([0-9a-f]{3})$/);
  if (m) return m[1].split('').map((c) => parseInt(c + c, 16));
  m = s.match(/^#([0-9a-f]{6})/);
  if (m) return [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16));
  m = s.match(/^rgba?\(([^)]+)\)/);
  if (m) {
    const p = m[1].split(/[,/]/).map((x) => parseFloat(x.trim()));
    if (p[0] <= 1 && p[1] <= 1) return p.slice(0, 3).map((x) => Math.round(x * 255));
    return p.slice(0, 3);
  }
  return null;
}

function relLum([r, g, b]) {
  const f = (c) => {
    const x = c / 255;
    return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

function ratio(fg, bg) {
  const a = parseColor(fg);
  const b = parseColor(bg);
  if (!a || !b) return null;
  const la = relLum(a);
  const lb = relLum(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/* ---------- 校验清单 ---------- */

// [前景 token, 背景 token, 最低要求, 用途]
const PAIRS = [
  ['--fg', '--bg', 4.5, '正文主文字'],
  ['--fg', '--panel', 4.5, '正文在主面板上'],
  ['--fg-dim', '--bg', 4.5, '次级文字'],
  ['--fg-mute', '--bg', 4.5, '弱化文字（次要信息）'],
  ['--fg-faint', '--bg', 3.0, '极小 HUD 标签'],
  ['--acc-text', '--bg', 4.5, '强调文字在底上'],
  ['--acc-text', '--panel', 4.5, '强调文字在面板上'],
  ['--acc', '--bg', 3.0, '强调色作 UI 描边/图形'],
  ['--acc2', '--bg', 3.0, '副强调作 UI'],
  ['--c-ok', '--bg', 3.0, '状态色·正常'],
  ['--c-err', '--bg', 3.0, '状态色·错误'],
  ['--c-warn', '--bg', 3.0, '状态色·警示'],
  ['--line', '--bg', 1.05, '描边可分辨（仅需可见）'],
];

const themeNames = Object.keys(themes).filter((t) => t !== 'base');
if (!themeNames.length) {
  console.error('未解析到任何主题块（期望 :root[data-theme="dark"] 形式）');
  process.exit(1);
}

console.log(`tokens.css: ${path.relative(process.cwd(), FILE)}`);
console.log(`解析到主题: ${themeNames.join(', ')}`);
console.log(`（base 块变量 ${Object.keys(themes.base || {}).length} 个，作为回退）\n`);

let fails = 0;
const warns = [];

for (const theme of themeNames) {
  const vars = { ...(themes.base || {}), ...themes[theme] };
  console.log(`── ${theme} ──`);
  console.log('  对比度  阈值  结果  前景            背景        用途');
  for (const [fgT, bgT, min, label] of PAIRS) {
    const fg = vars[fgT];
    const bg = vars[bgT];
    const r = ratio(fg, bg);
    if (r === null) {
      warns.push(`${theme}: ${fgT} / ${bgT} 无法解析（fg=${fg} bg=${bg}）`);
      console.log(`  ${'  n/a'.padStart(6)}  ${String(min).padStart(4)}  ??    ${fgT.padEnd(15)} ${bgT.padEnd(11)} ${label}`);
      continue;
    }
    const pass = r >= min;
    if (!pass) fails++;
    console.log(
      `  ${r.toFixed(2).padStart(6)}  ${String(min).padStart(4)}  ${pass ? '✓ ' : '✗ '}   ${fgT.padEnd(15)} ${bgT.padEnd(11)} ${label}`
    );
  }
  console.log('');
}

if (warns.length) {
  console.log('解析告警:');
  for (const w of warns) console.log(`  ! ${w}`);
  console.log('');
}

if (fails) {
  console.log(`→ ${fails} 项不达标：配色在对应主题下不可读，需调整色值`);
  process.exit(1);
}
console.log('→ 全部达标（AA：正文 4.5:1 / 大字与 UI 3:1）');
