// 官网线上 CSS 规格提取器
//   用法: node scripts/analyze-css.mjs [输入目录] [输出文件]
//   输入: <in>/{ak,endfield}/*.css  （由 scripts/fetch-spec.mjs 产出）
//   输出: <out>，缺省 docs/SPEC-raw.md
//
// 纯频次统计，不做主观筛选；只依赖 Node 内置模块。
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(process.argv[2] || 'spec-cache');
const OUT_FILE = path.resolve(process.argv[3] || 'docs/SPEC-raw.md');
const SITES = ['ak', 'endfield'];

/** 收集 CSS 文本，并标注来源站点 */
function loadCSS() {
  const out = [];
  for (const site of SITES) {
    const dir = path.join(ROOT, site);
    if (!fs.existsSync(dir)) continue;
    for (const f of fs.readdirSync(dir)) {
      if (!f.endsWith('.css')) continue;
      out.push({ site, file: f, text: fs.readFileSync(path.join(dir, f), 'utf8') });
    }
  }
  return out;
}

const files = loadCSS();
const all = files.map((f) => f.text).join('\n');
const bySite = Object.fromEntries(
  SITES.map((s) => [s, files.filter((f) => f.site === s).map((f) => f.text).join('\n')])
);

/* ---------- 工具 ---------- */

function tally(map, key, n = 1) {
  map.set(key, (map.get(key) || 0) + n);
}
function top(map, limit = 30) {
  return [...map.entries()].sort((a, b) => b[1] - a[1]).slice(0, limit);
}
function grabAll(re, text = all, group = 1) {
  const out = [];
  for (const m of text.matchAll(re)) out.push(m[group].trim());
  return out;
}
function table(map, limit = 30, header = '| 值 | 出现次数 |') {
  const rows = top(map, limit).map(([k, v]) => `| \`${k}\` | ${v} |`);
  return [header, '|---|---|', ...rows].join('\n');
}

/* ---------- 颜色 ---------- */

function hexFromRGB(r, g, b) {
  return '#' + [r, g, b].map((x) => Number(x).toString(16).padStart(2, '0')).join('');
}
function normColor(raw) {
  const s = raw.trim().toLowerCase().replace(/\s+/g, '');
  let m;
  if ((m = s.match(/^#([0-9a-f]{3})$/)))
    return '#' + m[1].split('').map((c) => c + c).join('');
  if ((m = s.match(/^#([0-9a-f]{6})$/))) return '#' + m[1];
  if ((m = s.match(/^#([0-9a-f]{8})$/))) return '#' + m[1].slice(0, 6) + ' (a=' + m[1].slice(6) + ')';
  if ((m = s.match(/^rgba?\(([^)]+)\)$/))) {
    const p = m[1].split(/[,/]/).map((x) => x.trim());
    if (p.length >= 3 && /^\d+$/.test(p[0])) {
      const [r, g, b, a] = p;
      return hexFromRGB(r, g, b) + (a !== undefined && a !== '1' ? ` (a=${a})` : '');
    }
    return `rgb(${p.join(',')})`;
  }
  if ((m = s.match(/^hsla?\(([^)]+)\)$/))) {
    const p = m[1].split(/[,/]/).map((x) => x.trim());
    // 无彩度（0% 饱和）统一归一化成灰阶
    if (p[1] === '0%' || p[1] === '0') {
      const l = parseFloat(p[2]);
      const v = Math.round((l / 100) * 255).toString(16).padStart(2, '0');
      const a = p[3];
      return `#${v}${v}${v}` + (a !== undefined && a !== '1' ? ` (a=${a})` : '');
    }
    return `hsl(${p.join(',')})`;
  }
  return s;
}

const colorFreq = new Map();
for (const m of all.matchAll(/#[0-9a-fA-F]{3,8}\b|\brgba?\([^)]*\)|\bhsla?\([^)]*\)/g)) {
  tally(colorFreq, normColor(m[0]));
}
// 只看纯色（去掉带 alpha 的），用于确定实色板
const solidColors = new Map(
  [...colorFreq.entries()].filter(([k]) => !k.includes('(a=') && k.startsWith('#'))
);

/* ---------- 声明频次 ---------- */
const decl = (prop) =>
  grabAll(new RegExp(`${prop}\\s*:\\s*([^;}]+)`, 'g')).map((v) => v.trim().toLowerCase());

const fontFamilies = new Map();
for (const v of decl('font-family')) {
  for (const part of v.split(',')) {
    const f = part.trim().replace(/^["']|["']$/g, '');
    if (f) tally(fontFamilies, f);
  }
}

const fontSizes = new Map();
decl('font-size').forEach((v) => tally(fontSizes, v));
const letterSpacings = new Map();
decl('letter-spacing').forEach((v) => tally(letterSpacings, v));
const lineHeights = new Map();
decl('line-height').forEach((v) => tally(lineHeights, v));
const borderRadii = new Map();
decl('border-radius').forEach((v) => tally(borderRadii, v));
const zIndexes = new Map();
decl('z-index').forEach((v) => tally(zIndexes, v));
const widths = new Map();
decl('width').forEach((v) => { if (/rem$/.test(v)) tally(widths, v); });
const heights = new Map();
decl('height').forEach((v) => { if (/rem$/.test(v)) tally(heights, v); });
const topVals = new Map();
decl('top').forEach((v) => { if (/^-?[\d.]+rem$/.test(v)) tally(topVals, v); });
const bottomVals = new Map();
decl('bottom').forEach((v) => { if (/^-?[\d.]+rem$/.test(v)) tally(bottomVals, v); });
const leftVals = new Map();
decl('left').forEach((v) => { if (/^-?[\d.]+rem$/.test(v)) tally(leftVals, v); });
const rightVals = new Map();
decl('right').forEach((v) => { if (/^-?[\d.]+rem$/.test(v)) tally(rightVals, v); });

/* ---------- 动效 ---------- */

const durations = new Map();
const easings = new Map();
const transitionProps = new Map();
for (const v of [...decl('transition'), ...decl('transition-duration')]) {
  for (const d of v.match(/(?<![\w.])\d*\.?\d+m?s\b/g) || []) tally(durations, d);
  for (const e of v.match(/cubic-bezier\([^)]*\)|steps\([^)]*\)|\b(ease-in-out|ease-in|ease-out|ease|linear)\b/g) || [])
    tally(easings, e);
  for (const p of v.split(',')) {
    const prop = p.trim().split(/\s+/)[0];
    if (/^[a-z-]+$/.test(prop) && prop !== 'all') tally(transitionProps, prop);
  }
}
for (const v of decl('animation')) {
  for (const d of v.match(/(?<![\w.])\d*\.?\d+m?s\b/g) || []) tally(durations, d + '  (animation)');
}
for (const v of decl('animation-duration')) tally(durations, v);

const keyframeNames = grabAll(/@keyframes\s+([\w-]+)/g);
const timingFns = new Map();
decl('transition-timing-function').forEach((v) => tally(timingFns, v));
decl('animation-timing-function').forEach((v) => tally(timingFns, v));

/* ---------- 几何与效果 ---------- */

const transformFns = new Map();
for (const v of [...decl('transform'), ...decl('-webkit-transform')]) {
  for (const f of v.match(/[a-z]+[A-Z]?[a-z]*(?=\()/gi) || []) tally(transformFns, f.toLowerCase());
}
const filters = new Map();
for (const v of [...decl('filter'), ...decl('-webkit-filter')]) {
  for (const f of v.match(/[a-z-]+(?=\()/gi) || []) tally(filters, f.toLowerCase());
}
const blendModes = new Map();
decl('mix-blend-mode').forEach((v) => tally(blendModes, v));

const masks = grabAll(/(?:-webkit-)?mask(?:-image)?\s*:\s*([^;}]+)/g);
const maskKinds = new Map();
for (const v of masks) {
  if (/linear-gradient/.test(v)) tally(maskKinds, 'linear-gradient（边缘淡出）');
  else if (/radial-gradient/.test(v)) tally(maskKinds, 'radial-gradient');
  else if (/url\(/.test(v)) tally(maskKinds, 'url()（位图遮罩）');
  else tally(maskKinds, '其他');
}

const gradientKinds = new Map();
for (const v of decl('background-image')) {
  for (const g of v.match(/(repeating-)?(linear|radial|conic)-gradient/g) || []) tally(gradientKinds, g);
}

const clipPaths = new Map();
decl('clip-path').forEach((v) => tally(clipPaths, v));
const clipPathCount = clipPaths.size;

const shadows = new Map();
decl('box-shadow').forEach((v) => tally(shadows, v));
const textShadows = new Map();
decl('text-shadow').forEach((v) => tally(textShadows, v));

const borderWidths = new Map();
decl('border-width').forEach((v) => tally(borderWidths, v));
// 显式 1px 描边（方舟的 HUD 线）
const onePxBorders = (all.match(/border(?:-(?:top|right|bottom|left))?\s*:\s*1px\s+solid\s+[^;}]+/g) || []).length;
const borderColors = new Map();
for (const m of all.matchAll(/border(?:-(?:top|right|bottom|left))?\s*:\s*1px\s+solid\s+([^;}]+)/g))
  tally(borderColors, normColor(m[1]));

/* ---------- 字体与变量 ---------- */

const fontFaces = [];
for (const m of all.matchAll(/@font-face\s*\{([^}]*)\}/g)) {
  const body = m[1];
  const fam = (body.match(/font-family\s*:\s*([^;}]+)/) || [])[1];
  const wt = (body.match(/font-weight\s*:\s*([^;}]+)/) || [])[1];
  const src = (body.match(/src\s*:\s*([^;}]+)/) || [])[1] || '';
  const fmt = (src.match(/format\(["']?([\w-]+)/) || [])[1] || '?';
  if (fam) fontFaces.push({ family: fam.trim().replace(/["']/g, ''), weight: (wt || '?').trim(), format: fmt });
}

const cssVars = new Map();
for (const m of all.matchAll(/(--[\w-]+)\s*:\s*([^;}]+)/g)) tally(cssVars, `${m[1]}: ${m[2].trim()}`);

/* ---------- 媒体查询 ---------- */

const mediaQueries = new Map();
for (const m of all.matchAll(/@media([^{]+)\{/g)) tally(mediaQueries, m[1].trim().replace(/\s+/g, ' '));
const animStates = new Map();
decl('animation-play-state').forEach((v) => tally(animStates, v));

/* ---------- 站点差异：强调色确认 ---------- */
function siteAccents(text) {
  const m = new Map();
  for (const mm of text.matchAll(/#[0-9a-fA-F]{3,8}\b|\brgba?\([^)]*\)|\bhsla?\([^)]*\)/g))
    tally(m, normColor(mm[0]));
  return [...m.entries()].filter(([k]) => !k.startsWith('#') || /(ff|d1|fa|18)/i.test(k)).slice(0, 0);
}

/* ---------- 生成报告 ---------- */

const L = [];
L.push('# 官网线上 CSS 规格提取（机器化，非目测）\n');
L.push(`来源文件：${files.map((f) => `${f.site}/${f.file} (${Math.round(f.text.length / 1024)}KB)`).join('、')}`);
L.push(`总样本：${Math.round(all.length / 1024)}KB 生产 CSS\n`);

L.push('## 1. 颜色频次（归一化后，Top 40）\n');
L.push(table(colorFreq, 40));
L.push('\n### 1b. 实色板（剔除带 alpha 的）Top 30\n');
L.push(table(solidColors, 30));

L.push('\n## 2. 字体\n');
L.push('### font-family 出现频次\n');
L.push(table(fontFamilies, 40));
L.push('\n### @font-face 声明\n');
L.push('| family | weight | format |\n|---|---|---|');
L.push(fontFaces.map((f) => `| ${f.family} | ${f.weight} | ${f.format} |`).join('\n'));

L.push('\n## 3. 字号 / 字距 / 行高\n');
L.push('### font-size\n');
L.push(table(fontSizes, 35));
L.push('\n### letter-spacing\n');
L.push(table(letterSpacings, 20));
L.push('\n### line-height\n');
L.push(table(lineHeights, 20));

L.push('\n## 4. 动效\n');
L.push('### 时长分布（transition + animation）\n');
L.push(table(durations, 25));
L.push('\n### 缓动函数\n');
L.push(table(easings, 20));
L.push('\n### transition-timing-function / animation-timing-function\n');
L.push(table(timingFns, 20));
L.push('\n### 被 transition 的属性\n');
L.push(table(transitionProps, 25));
L.push(`\n### @keyframes 数量：${keyframeNames.length}\n`);
L.push([...new Set(keyframeNames)].slice(0, 40).map((n) => `- \`${n}\``).join('\n'));

L.push('\n## 5. 几何\n');
L.push('### transform 函数频次\n');
L.push(table(transformFns, 20));
L.push('\n### border-radius（决定"方舟式直角"程度）\n');
L.push(table(borderRadii, 20));
L.push(`\n### clip-path 出现次数：${clipPathCount}`);
if (clipPathCount) L.push('\n' + table(clipPaths, 15));
L.push(`\n### 1px solid 描边出现次数：${onePxBorders}`);
L.push('\n### 1px 描边的颜色\n');
L.push(table(borderColors, 20));

L.push('\n## 6. 层与效果\n');
L.push('### z-index\n');
L.push(table(zIndexes, 20));
L.push('\n### filter 函数\n');
L.push(table(filters, 20));
L.push('\n### mix-blend-mode\n');
L.push(table(blendModes, 15));
L.push('\n### mask 用法\n');
L.push(table(maskKinds, 10));
L.push('\n### 渐变类型\n');
L.push(table(gradientKinds, 10));
L.push('\n### box-shadow\n');
L.push(table(shadows, 10));
L.push('\n### text-shadow\n');
L.push(table(textShadows, 10));

L.push('\n## 7. 布局常量（rem）\n');
L.push('### width\n');
L.push(table(widths, 25));
L.push('\n### height\n');
L.push(table(heights, 25));
L.push('\n### top\n');
L.push(table(topVals, 15));
L.push('\n### bottom\n');
L.push(table(bottomVals, 15));
L.push('\n### left\n');
L.push(table(leftVals, 15));
L.push('\n### right\n');
L.push(table(rightVals, 15));

L.push('\n## 8. 媒体查询\n');
L.push(table(mediaQueries, 25));

L.push('\n## 9. CSS 自定义属性\n');
L.push(cssVars.size ? table(cssVars, 30) : '（无）');

L.push('\n## 10. animation-play-state\n');
L.push(table(animStates, 10));

const report = L.join('\n');
if (!files.length) {
  console.error(`未找到任何 CSS。请先运行: node scripts/fetch-spec.mjs ${ROOT}`);
  process.exit(1);
}
fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
fs.writeFileSync(OUT_FILE, report, 'utf8');

/* ---------- 控制台摘要（精简，避免刷屏）---------- */
console.log('样本: ' + Math.round(all.length / 1024) + 'KB');
console.log('\n-- 实色板 Top 18 --');
console.log(top(solidColors, 18).map(([k, v]) => `${k} ${v}`).join('\n'));
console.log('\n-- 字体 Top 15 --');
console.log(top(fontFamilies, 15).map(([k, v]) => `${k} ${v}`).join('\n'));
console.log('\n-- 动效时长 Top 12 --');
console.log(top(durations, 12).map(([k, v]) => `${k} ${v}`).join('\n'));
console.log('\n-- 缓动 Top 10 --');
console.log(top(easings, 10).map(([k, v]) => `${k} ${v}`).join('\n'));
console.log('\n-- transition 属性 Top 12 --');
console.log(top(transitionProps, 12).map(([k, v]) => `${k} ${v}`).join('\n'));
console.log('\n-- transform 函数 Top 10 --');
console.log(top(transformFns, 10).map(([k, v]) => `${k} ${v}`).join('\n'));
console.log('\n-- border-radius Top 8 --');
console.log(top(borderRadii, 8).map(([k, v]) => `${k} ${v}`).join('\n'));
console.log(`\nclip-path 次数 = ${clipPathCount} ; 1px solid 描边 = ${onePxBorders} ; keyframes = ${keyframeNames.length}`);
console.log('-- mask --');
console.log(top(maskKinds, 6).map(([k, v]) => `${k} ${v}`).join('\n'));
console.log('-- blend --');
console.log(top(blendModes, 6).map(([k, v]) => `${k} ${v}`).join('\n'));
console.log('-- filter --');
console.log(top(filters, 10).map(([k, v]) => `${k} ${v}`).join('\n'));
console.log('\n完整报告: ' + OUT_FILE + ` (${Math.round(report.length / 1024)}KB)`);
