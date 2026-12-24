// SPEC 基准断言 —— 把 docs/SPEC.md 里的实测数字变成可执行校验
//   用法: node scripts/verify-spec.mjs [SPEC-raw.md]
//   退出码: 0 = 全部通过 ; 1 = 有断言失败（官网可能已改版，SPEC 需要重新提取）
//
// 设计意图：SPEC.md 是"1:1 复刻"的验收基准。基准一旦漂移而无人察觉，
// 后续所有视觉决策都会建立在不存在的依据上。所以把关键数字固化成断言。
import fs from 'node:fs';
import path from 'node:path';

const FILE = path.resolve(process.argv[2] || 'docs/SPEC-raw.md');

if (!fs.existsSync(FILE)) {
  console.error(`找不到 ${FILE}。\n请先运行: node scripts/fetch-spec.mjs && node scripts/analyze-css.mjs`);
  process.exit(1);
}
const raw = fs.readFileSync(FILE, 'utf8');

/** 表格行断言：| `值` | 次数 | */
const row = (v) => new RegExp('\\| `' + v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '` \\| (\\d+) \\|');
/** 正文断言：某个中文句子里的数字 */
const sent = (s) => new RegExp(s + '：(\\d+)');

const cases = [
  // —— 色板 ——
  ['主背景 #000000', 174, row('#000000')],
  ['主文字 #ffffff', 166, row('#ffffff')],
  ['次级表面 #191919', 85, row('#191919')],
  ['强调色 A #fffa00', 57, row('#fffa00')],
  ['强调色 B #18d1ff（= tokens.css 手工统计）', 42, row('#18d1ff')],
  ['状态色 #00ffa2', 9, row('#00ffa2')],
  ['状态色 #ff1aac', 6, row('#ff1aac')],

  // —— 字体 ——
  ['终端地别名族 SansMedium', 38, row('sansmedium')],
  ['中文 SourceHanSans-Bold', 24, row('sourcehansans-bold')],
  ['HUD Bender-Bold', 20, row('bender-bold')],
  ['幽灵数字 Oswald-Medium', 18, row('oswald-medium')],
  ['展示 Novecentosanswide-Bold', 16, row('novecentosanswide-bold')],

  // —— 排版 ——
  ['正文主字号 1.25rem', 46, row('1.25rem')],
  ['幽灵数字 7rem', 10, row('7rem')],
  ['字距 -.05em（展示型负字距）', 11, row('-.05em')],
  ['行高 1（标题主导）', 76, row('1')],

  // —— 动效 ——
  ['微交互时长 .3s', 215, row('.3s')],
  ['.2s', 72, row('.2s')],
  ['图像缩放 .6s', 35, row('.6s')],
  ['区块转场 1s', 25, row('1s')],
  ['缓动 ease', 64, row('ease')],
  ['缓动 ease-in-out', 15, row('ease-in-out')],
  ['transition opacity', 91, row('opacity')],
  ['transition transform', 71, row('transform')],
  ['transition visibility（显隐成对机制）', 21, row('visibility')],
  ['transition clip-path', 6, row('clip-path')],

  // —— 几何 ——
  ['translateX', 88, row('translatex')],
  ['translateY', 81, row('translatey')],
  ['SVG 路径 d（一级机制）', 81, row('d')],
  ['scale', 55, row('scale')],
  ['rotate', 50, row('rotate')],
  ['skewX（证明"斜切"假设不成立）', 1, row('skewx')],
  ['圆角 50%（圆点）', 27, row('50%')],
  ['圆角 .25rem（轻微圆角）', 22, row('.25rem')],
  ['mask 边缘淡出（核心裁切机制）', 58, row('linear-gradient（边缘淡出）')],
  ['渐变 linear-gradient', 75, row('linear-gradient')],
  ['mix-blend-mode overlay', 6, row('overlay')],

  // —— 结构 ——
  ['媒体查询 orientation:portrait（主线）', 684, row('(orientation:portrait)')],
  ['媒体查询 orientation:landscape', 112, row('(orientation:landscape)')],
  ['媒体查询 any-hover（hover 门控）', 78, row('(any-hover:hover)')],
  ['z-index 取值 24（加载层）出现次数', 3, row('24')],

  // —— 正文断言 ——
  ['clip-path 总次数（非核心机制）', 8, sent('### clip-path 出现次数')],
  ['1px solid 描边次数', 35, sent('### 1px solid 描边出现次数')],
  ['@keyframes 数量（克制）', 20, sent('### @keyframes 数量')],
];

let pass = 0;
const fails = [];
for (const [label, expected, re] of cases) {
  const m = raw.match(re);
  if (m && Number(m[1]) === expected) {
    pass++;
  } else {
    fails.push({ label, expected, got: m ? Number(m[1]) : '未匹配' });
  }
}

// 反向断言：官网不含自定义贝塞尔曲线，SPEC 据此要求"不要发明曲线"
const hasBezier = /cubic-bezier/.test(raw);
const bezierOK = !hasBezier || /cubic-bezier[^\n]*\| 0 \|/.test(raw);

console.log(`SPEC 基准断言：${pass}/${cases.length} 通过`);
if (fails.length) {
  console.log('\n失败项：');
  for (const f of fails) console.log(`  ✗ ${f.label}：期望 ${f.expected}，实得 ${f.got}`);
}
console.log(`反向断言（官网零自定义 cubic-bezier）：${bezierOK ? '通过' : '失败'}`);

if (fails.length || !bezierOK) {
  console.log('\n→ 基准已漂移。请重新提取并更新 docs/SPEC.md，再改视觉实现。');
  process.exit(1);
}
console.log('→ 基准一致，docs/SPEC.md 可作为验收依据。');
