# 视觉设计与性能预算（历史节选）

保留初版设计的第 3 至 6 节，便于核对源码中的章节引用。表格是当时的测量结果。当前体积请重新运行 npm run build 和 node scripts/measure-dist.mjs。参见 [使用指南](GUIDE.md)。

## 3. 性能预算（围绕 35Mbps 家宽上行设计）

`astro.config.mjs` 注释载明站点运行在**家宽 35Mbps 上行 ≈ 4.4MB/s** 上。这比 CPU/内存重要得多。

口径：**首屏 = 访客打开首页必须传输的字节**，由 `scripts/measure-dist.mjs` 测量。
该脚本顺着 HTML → CSS → `@font-face` 解析到底，并按 `unicode-range` 区分
「必然下载」与「条件加载」（本站文本用不到的子集不计入首屏）。

**JS 必须分两个阶段记录（2026-12 起）**：`measure-dist.mjs` 把入口 JS（HTML 里 `<script src>` / `modulepreload` 直接引用的 3 个文件，约 9 KB brotli）与岛屿 JS（`astro-island` 的 component-url / renderer-url 及其传递 import，桌面且允许动效时约 240 KB，含 React DOM 与 Three.js）分开报告；两者合计约 250 KB。预算只约束入口 JS，岛屿是按 `any-hover` / 屏宽 / `prefers-reduced-motion` 条件水合的，移动端与减少动效用户不下载。引用性能数字时不要只拿入口体积代表首访成本。2026-12-24 本机实测：入口 9.2 KB / 岛屿 240.4 KB / 合计 249.6 KB（brotli）。

### 3.1 实测基线（P4 完成时的真实数字）

全部 7 类页面的首屏（brotli）：

| 页面 | 首屏总传输 | 首屏 JS | 岛 |
|---|---|---|---|
| 首页 `index.html`（Hero 3D + 3 组卡片岛） | **68.0 KB** | 7.1 KB | 4 个，全部 media 门控 |
| 文章列表 `posts/index.html` | **66.9 KB** | 7.1 KB | 1 个，media 门控 |
| 文章详情 `posts/typography-showcase/` | **66.4 KB** | 7.1 KB | **0 个** |
| 档案页 `about/index.html` | **65.5 KB** | 7.1 KB | **0 个** |
| 404 `404.html` | **64.9 KB** | 7.1 KB | **0 个** |
| 项目列表 `projects/index.html` | 66.9 KB | 7.1 KB | 1 个，media 门控 |
| 杂谈列表 `essays/index.html` | 66.9 KB | 7.1 KB | 1 个，media 门控 |

预算 ≤1.2MB，**全部页面用量 6%**。

首屏 JS 从 1.5 KB 涨到 7.1 KB，全部来自 P4 的转场系统：

| 组成 | brotli |
|---|---|
| `ClientRouter.js`（客户端导航 + View Transitions 运行时） | 4.6 KB |
| `motion.js`（12 个模块：揭示/视差/刻度尺/章节/进度/转场/光标/磁吸…） | 2.5 KB |

**只有首页与三个列表页带岛**；文章详情、档案、404 全是零岛的纯静态页 ——
阅读与信息类页面不付任何 JS 框架成本，这是 §6.1 水合边界的直接结果。

构成（以首页为例）：HTML 4.9 + CSS 8.2 + JS 7.1 + 图片 0.2 + 字体 48.2 KB。
**字体占首屏的 78%** —— 因为中文走系统栈零下载，只剩两档 Rajdhani + 一档 Michroma 的 latin 子集。

条件加载字体 192.4 KB（天城文 / latin-ext 子集）由 `unicode-range` 拦下，不下载。

**文章详情页是零岛的纯静态页**：阅读路径不付任何 JS 框架成本，这是刻意的取舍
（见 §6.1 水合边界）。

### 3.2 岛的真实价格（独立 chunk 实测）

| chunk | brotli | 说明 |
|---|---|---|
| `three.module.js` | **152.1 KB** | 全站最贵的单个依赖 |
| `client.js`（React DOM 运行时） | **56.7 KB** | **每个水合的岛都要付这一份** |
| `BundleProbe.js`（Framer Motion slim + 探针） | **27.5 KB** | 含 `useScroll`/`useTransform`/LazyMotion；纯库成本约 25KB |
| `index.js`（岛框架胶水） | 2.7 KB | |
| `ProbeScene.js` | 1.5 KB | |
| `jsx-runtime.js` | 0.4 KB | |
| **合计** | **240.9 KB** | 全部懒加载，不进任何页面的首屏 |

**关键结论：React DOM 运行时 56.7 KB 是"每上一个岛就付一次"的固定成本。**
所以水合边界不是风格问题，是预算问题（见 §6）。

### 3.3 其余指标

| 指标 | 目标 | 理由 |
|---|---|---|
| three.js chunk | ≤ 160KB（实测 152.1） | `client:only`，**仅 ≥768px 且非省流时加载** |
| Hero LCP 图 | ≤ 200KB（AVIF/WebP） | Astro 内置 sharp 管线 |
| 滚动帧率 | ≥ 55fps（中端安卓） | 只动 `transform`/`opacity` |
| CLS | < 0.05 | 字体 `size-adjust` 兜底 |
| 部署体积 | 当前 568 KB | 每次改视觉前后都跑 `measure-dist.mjs` 对比 |

**硬约束：任何新依赖进门前必须报包体。** 禁止引入 moment/lodash 全量/UI 组件库。
`scripts/measure-dist.mjs` 在超预算时以非零退出码拒绝通过。

### 3.4 已验证可行的一处瘦身（未执行）

`@fontsource` 的默认导入会把 **Rajdhani 天城文子集**打进 dist（77.5+75.3 = 152.8KB woff2）。
中文博客永远不会渲染天城文，且 `unicode-range` 也保证它不会被下载——
所以这是**部署体积**的浪费，不是运行时带宽的浪费。
如要清理：把 `BaseLayout.astro` 的导入改为显式子集 `@fontsource/rajdhani/latin-600.css` 等。

---

## 4. 视觉规格

> **本节所有数值以 `docs/SPEC.md` 的实测提取为准。** PLAN 只做取舍决策，不做数值发明。
> 凡本节与 SPEC 冲突，以 SPEC 为准（SPEC 有 44 项可执行断言，`scripts/verify-spec.mjs`）。

### 4.1 配色（主青绿）—— 已实现

单一来源：`src/styles/tokens.css`（P0-3 完成）。**改一处 `--acc` 即全站换色**，
由 `scripts/verify-tokens.mjs` 断言（不允许样式表里出现绕过 token 的硬编码色值）。

```css
:root {
  /* 品牌 —— --acc-brand 是不可变的品牌青绿，供 3D 场景/内联 SVG 使用；
     主题相关的 --acc 在亮色主题下会压深，不可当品牌常量用 */
  --acc-brand: #4FE3C1;
  --acc-ink:   #000000;   /* 落在强调色填充之上的文字色 */

  /* 动效与排版令牌（SPEC 实测） */
  --t: .3s; --t-fast: .2s; --t-slow: .6s; --t-page: 1s;
  --ease: ease;  --ease-io: ease-in-out;      /* 零自定义贝塞尔 */
  --tr-show:  opacity var(--t) var(--ease), visibility var(--t) var(--ease);
  --tr-panel: transform var(--t-page) var(--ease), …;   /* SPEC §4.5 区块转场 */
  --ls-display: -.03em;  --lh-tight: 1;  --lh-body: 1.6;

  /* HUD 骨架常量（SPEC §6） */
  --hud-top: 9.375rem; --hud-bottom: 11.25rem; --hud-right: 5.75rem;
  --cta-w: 17.25rem;   --cta-h: 3.75rem;
  --ghost-size: 7rem;  --ghost-color: #242424;

  --radius: 4px;   /* 修正：官网矩形实测 4px 轻微圆角，非全直角 */
}

/* 暗色：纯黑底 + 品牌青绿 */
:root[data-theme='dark'] {
  --bg: #000000; --bg-alt: #191919; --panel: #191919; --panel-2: #1d1f20;
  --line: #35373c; --fg: #ffffff; --fg-dim: #d9d9d9; --fg-mute: #999999; --fg-faint: #585858;
  --acc: #4FE3C1; --acc2: #18D1FF;
  --c-ok: #00FFA2; --c-warn: #FFFA00; --c-err: #FF1AAC;
}

/* 亮色：语义色整体压深。
   原版亮色主题有 7 项对比度不达标，其中 --acc（荧光黄）在亮底上仅 1.01 —— 等于隐形。
   P0-3 一并修正，现 24 项全部达标（对比度由 scripts/check-contrast.mjs 门禁）。 */
:root[data-theme='light'] {
  --bg: #F2F2F2; --panel: #FFFFFF; --line: #D9D9D9;
  --fg: #191919; --fg-mute: #858585;   /* 原 #8D8D8D 仅 2.96，不达标 */
  --acc: #0E7C62; --acc2: #0B6E8A;      /* 同色相压深，对比度 1.6 → 4.6 */
  --c-ok: #0B7A4B; --c-warn: #7A6400; --c-err: #C40A79;
}
```

**使用纪律：强调色全站面积 ≤ 5%**，只出现在细线、编号、hover 态、进度条、标签。
大面积永远是纯黑 + 近白。这是方舟视觉不土的分界线。

**换色时唯一需要动的地方**：`tokens.css` 里两个主题块的 `--acc*` 一组值，
外加 `--acc-brand`（品牌常量）。改完必须重跑 `check-contrast.mjs` 与 `verify-tokens.mjs`。

### 4.2 字体（沿用现有方案，方向与实测一致）

```
--font-display: 'Rajdhani', 'Oswald'     拉丁展示  ← 对应官网 Novecentosanswide
--font-hud:     'Michroma', 'Rajdhani'   HUD 编号  ← 对应官网 Bender
--font-body:    系统栈（PingFang SC / Microsoft YaHei）  中文零下载
--font-mono:    ui-monospace, 'JetBrains Mono'
```

SPEC 实测官网拉丁族为 Novecentosanswide / Bender / Gilroy / Oswald，**现有 Rajdhani / Michroma / Oswald 的对应关系成立**，属合理的免费替代，方向不变。
中文走系统栈不引 Web 字体——在 35Mbps 约束下正确，不要改。

**排版规则（按实测修正，原表述是错的）：**
- 字号主序：正文 `1.25rem`、元信息 `.875rem`、小标题 `1.5rem`、大标题 `2.5rem`、幽灵数字 `7rem`
- **展示型文字一律负字距**：`-.05em` / `-.02em` / `-.03em`；正字距只用于 1–2px 的极小 HUD 标签（**不是** `.14em`）
- 行高：标题 `1`，正文 `1.6`（**不是** 1.75）
- 中文字号 = 西文字号 × 0.88；正文最大宽度 68ch（博客可读性需要，官网是宣传页不必照搬）

### 4.3 图片（零美术资源的生产线）

方舟图片的本质是「高对比 + 单色化 + 网点 + **边缘淡出**」，全部可脚本化：

1. 去饱和 → 青绿 duotone 映射
2. 半调网点叠加（`feTurbulence` + pattern，`mix-blend-mode: overlay`，8–15%）
   —— SPEC 实测官网确实用 `overlay` 混合（6 次）+ 位图遮罩，方向已验证
3. 扫描线 + 5% 噪点
4. **边缘淡出用 `mask: linear-gradient(...)`**（SPEC 实测 58 次，是官网真正的裁切机制），
   配 1px 描边（`hsla(0,0%,100%,.5)` 为主）+ L 形角标。
   **不要用 `clip-path` 做切角**——官网 `clip-path` 仅 8 次且多为动画端点
5. 构建期出 AVIF + WebP，三档宽度

素材来源：作者照片（走管线）、**自制蓝图线稿 SVG**（零成本、方舟感最强）、抽象工业实拍、剪影 + 网格组合替代立绘。

---

## 5. 交互动效

> 全部时长 / 缓动 / 属性清单按 `docs/SPEC.md` §4 执行，不要另起一套。

### 5.1 鼠标
自定义准星光标（滞后外环）、磁吸按钮、卡片 3D 倾斜 + 高光跟随、卡片扫描光（`cardScan`）、全局聚光（CSS 变量驱动）、点击方角涟漪。

**纪律：只改 CSS 变量 + `transform`/`opacity`；hover 效果一律用 `@media (any-hover: hover)` 门控**（SPEC 实测官网用了 78 次，防止触屏粘滞 hover）。

### 5.2 滚动
Lenis 平滑滚动、章节编号导航 + 滚动标尺（`scrollRuler`）、四层视差、ScrollTrigger `pin` 横向推进 2–3 处、警示条纹跑马灯速度随滚动速度变化、数字 countUp、滚动进度条。

**入场机制（按实测修正）：**
- 位移揭示：`translateY(100%) → 0`，配 `opacity` + `visibility` 成对过渡，`1s`
- 线条生长：`width` / `height` 过渡（官网 9 次 / 5 次）
- **SVG 路径动画**：官网 `d` 属性动画出现 **81 次**，与 `translateY` 同级，是"科技感"的一级来源。
  本项目保留"线条伸缩 / 形状变形"这一类，配合自制蓝图线稿 SVG 使用。
- ~~斜切揭示 `clip-path`~~ —— **取消**。SPEC 实测 `skewX` 仅 1 次，官网并无斜切语言。

### 5.3 转场
区块/页面转场照 SPEC §4.5 的确切写法：
```css
transition: transform 1s, opacity 1s, visibility 1s;
transform: translateY(100%); opacity: 0; visibility: hidden;   /* 初始 */
transform: translateY(0);    opacity: 1; visibility: visible;  /* 激活 */
```
叠加 HUD 文本 `LOADING 02 / 04` + 新页面元素按编号 `stagger .06s` 入场；首屏额外一层开机加载（`splash`，仅首次）。
**缓动用 `ease` / `ease-in-out` 关键字**——SPEC 反向断言确认官网零自定义 `cubic-bezier`，不要发明曲线。
~~切角遮罩 `skewX(-12deg)`~~ —— **取消**，理由同上。

### 5.4 库的边界（**必须定死，否则动效互相打架**）

| 库 | 职责 | 禁区 |
|---|---|---|
| ~~GSAP + ScrollTrigger~~ | ~~**仅**滚动驱动的时间轴 + pin~~ | **已随「项目」分类一起删除**（2026-09）：它当时只服务 projects 页的横向轨道，删掉分类后没有任何使用者，40KB 依赖一并移除。要恢复见 §6.3 |
| Framer Motion | **仅**岛内 mount/unmount/手势/layout | 不碰 scroll 时间轴 |
| `motion.js`（现有） | CSS class 揭示 + IntersectionObserver | 不做时间轴 |
| Lenis | 平滑滚动单例 | — |

**同一元素同一属性只允许一个库操作。**

---

## 6. 技术栈与水合边界

```
Astro 5 (output: 'static')
├─ @astrojs/react            岛
├─ Tailwind CSS v4           @tailwindcss/vite，与现有 tokens.css 共存
├─ framer-motion             岛内，走 LazyMotion + domAnimation + m 的瘦路径
├─ katex + remark/rehype-math 题解里的 LaTeX 渲染（仅文章页加载 CSS）
├─ lenis                     平滑滚动（原生壳层，非岛）
├─ three                     裸 three，仅 Hero
└─ sharp                     构建期图片（已有）
```

### 6.3 分类集合是「三处同源」的（2026-09 定的规矩）

`src/content/` 下的**每个目录** = 站点的一个一级分类，必须同时出现在：

1. `src/data/site.json` 的 `nav`（顶部导航）
2. `src/pages/index.astro` 的 `blocks` + `chapters`（首页区块与左侧章节栏）
3. `admin/server.mjs` 的 `COLLECTIONS` / `admin/ui.html` 的 `COLL`（后台页签）

编号取自**导航位置**（首页 01、其后 02/03/04…），首页区块与对应列表页必须用同一个号。

`scripts/verify-pages.mjs` 的「分类一致性」段会自动核对这四处；
`scripts/verify-admin.mjs` 核对后台集合与内容目录一致。漏改任何一处都会让部署中止。

**反面教材**：`projects` 当初只加进了第 2 处 —— 导航里没有它，
后台却有页签，首页也多出一屏"项目"，三处口径全不一致，肉眼很难发现。

### 6.1 水合边界（依据 §3.2 实测成本决定，不是风格偏好）

| 内容 | 实现方式 | 成本 |
|---|---|---|
| **全局壳层**：Lenis 平滑滚动、自定义光标、滚动进度、强调色 | **原生 JS，不是 React** | ~10KB，零 React 税 |
| `<HeroScene>` | `client:only="react"` | +56.7(client) +152.1(three) +1.5 |
| `<TiltCard>` / 卡片动效 | `client:visible` | +56.7(client) +岛代码 |
| 入场揭示、章节切换、线条生长 | 纯 CSS + IntersectionObserver（`motion.js`） | 0 |

**决策：全局壳层保持原生实现。**
理由：React DOM 客户端运行时 56.7 KB 是每个水合岛的固定成本，而壳层的三件事
（Lenis、光标、进度）都是命令式 DOM 操作，用 React 只会白付 56.7 KB × 每个页面。
实测证据：接入 React + Tailwind 后，首页首屏仍是 **57.6 KB / JS 0 KB**（对比基线 56.5 KB）。

**这不违反目标**——要求是"React 岛承载 Framer Motion/GSAP/Three.js 动效"，
而这三个库确实都在岛内；壳层不属于它们。

### 6.2 ⚠️ Tailwind 层叠约定（实测踩到，必须遵守）

CSS 层叠里**未分层样式的优先级高于任何 `@layer`**。因此：

> **任何 `.astro` 的 `<style>` 块都必须把规则包进 `@layer components { ... }`。**

不这样做的话，页面/组件的 scoped 样式会盖住全部 Tailwind 工具类——
表现为"写了 `flex` 却没生效，且看不出任何原因"。已实测：包层后正常，不包层则失效。
该约定由 `scripts/verify-css-layers.mjs` 断言（6 项断言，含"utilities 层偏移晚于 components 层"）。

另一个实测细节：**压缩器会删掉 `@layer a,b,c;` 顺序声明**，
所以判定层先后不能依赖该语句，必须按各层块在产物中的字节偏移。
当前产物顺序：`properties → theme → base → components → utilities`。

### 6.3 Tailwind 接入方式

- **不引 preflight**：现有 `global.css` 已有自己的 reset，双层 reset 会互相打架
- 只取 `tailwindcss/theme.css` 与 `tailwindcss/utilities.css` 两层
- `tokens.css` 进 `base` 层、`global.css`/`motion.css` 进 `components` 层
- 用 `@theme inline` 把站内 token 映射为工具类（`--color-acc2` → `text-acc2`），
  `inline` 让工具类直接输出 `var(--acc2)`，主题切换时自动跟随

---
