# SPEC.md — 明日方舟 / 终末地官网视觉规格（实测提取）

> 本文件是"1:1 复刻"的**客观验收基准**，不是目测描述。
> 全部数值来自线上生产 CSS 的机器化频次统计，可复现。

## 0. 方法与复现

```
样本：ak.hypergryph.com 2 个 CSS（149KB） + endfield.hypergryph.com 9 个 CSS（360KB） = 509KB 生产 CSS
管线：scripts/fetch-spec.mjs（抓取） → scripts/analyze-css.mjs（频次统计，不做主观筛选）
原始报告：docs/SPEC-raw.md
断言：scripts/verify-spec.mjs（把本文件的数字变成可执行校验）
```

复现（三步，只依赖 Node 内置模块，无第三方包）：

```bash
node scripts/fetch-spec.mjs spec-cache                        # 抓取 → spec-cache/{ak,endfield}/
node scripts/analyze-css.mjs spec-cache docs/SPEC-raw.md      # 分析 → SPEC-raw.md
node scripts/verify-spec.mjs                                  # 断言本文件核心数字，非 0 退出即基准漂移
```

`spec-cache/` 已在 `.gitignore` 中。**官网改版后 `verify-spec.mjs` 会失败——这是有意的**：
提示基准已漂移，必须先重新提取并更新本文件，再改视觉实现。

### 提取可信度验证（双重）

**其一 · 与既有人工统计一致：** `tokens.css` 注释写着「明日方舟青蓝（官网 #18d1ff 出现 42 次，第一）」，
本次机器化提取结果 **`#18d1ff` = 42 次**，完全吻合。说明本链路与既有人工口径一致。

**其二 · 管线可复现：** 用仓库内脚本重新抓取 + 重新分析，产出与已提交的 `SPEC-raw.md`
**逐字节相同**（13400 字节 / 677 个换行，`git diff` 为空）。44 项断言中 43 项通过，
唯一失败项经查为断言笔误（把 z-index 的取值 `24` 误当成出现次数，实际出现 3 次），非数据问题。

结论：抓取 → 归一化 → 计数 这条链路可信，可作为验收基准。

> 过程中另有一个测量陷阱值得记录：验证时用 PowerShell `>` 重定向核对旧版本，得到 26896 字节 /
> 679 换行，与实际的 13400 / 677 不符——**PowerShell 的 `>` 会把输出写成 UTF-16LE**，
> `Get-Content` 对含中文的文件也会给出不一致的行数。核对文本产物一律用 Node，不要用 PowerShell 计数。

---

## 1. 色板（实测频次，实色 Top 20）

| 色值 | 次数 | 角色判定 |
|---|---|---|
| `#000000` | 174 | 主背景（纯黑是底色，不是近黑） |
| `#ffffff` | 166 | 主文字 |
| **`#191919`** | **85** | **次级表面色（真实的面板底，非 `#131315`）** |
| `#fffa00` | 57 | 强调色 A：荧光黄 |
| `#18d1ff` | 42 | 强调色 B：青蓝 |
| `#d9d9d9` | 22 | 正文/次级文字 |
| `#999999` | 20 | 弱文字 |
| `#35373c` | 15 | 深色表面（偏冷灰） |
| `#1d1f20` | 14 | 深色表面 |
| `#cccccc` | 14 | 次级文字 |
| `#585858` | 13 | **按钮底（未激活态）** |
| `#e5e5e5` | 13 | 亮文字 |
| `#666666` | 12 | 禁用文字 |
| `#f2f2f2` | 12 | 亮文字 |
| `#242424` | 11 | **幽灵大数字专用色** |
| `#ababab` | 10 | 中灰 |
| `#333333` | 9 | 表面 |
| `#e6e6e6` | 9 | 亮文字 |
| `#fafafa` | 9 | 最亮文字 |
| `#424242` | 9 | 表面 |

**状态色：** `#00ffa2`(9) 正常 / `#ff1aac`(6) 错误 / `#fff000`(6)、`#fdfd1f`(6) 高亮变体 / `#19d1ff`(5) 青蓝的 hover 变体。

**透明色的用法（极重要，决定动效观感）：**

| 值 | 次数 | 用途 |
|---|---|---|
| `#000000 (a=0)` | 75 | **过渡起点**——用透明黑而非 `opacity`，实现"看不见但仍占位" |
| `#000000 (a=.5)` | 28 | 半透明黑遮罩 |
| `#ffffff (a=.3)` | 16 | **HUD 细线** |
| `#ffffff (a=.5)` | 14 | **主分隔线**（1px 描边里最高频） |
| `#000000 (a=.8)` / `(a=.6)` | 8 / 6 | 图片压暗 |
| `#ffffff (a=.75)` | 5 | 弱化正文 |

---

## 2. 字体（实测声明）

| 族 | 变体 | 用途 | 出场次数 |
|---|---|---|---|
| **SourceHanSans**（思源黑体） | Regular / Medium / Bold / Heavy | 中文正文与标题 | 24+11+9+2 |
| **Novecentosanswide** | Medium / DemiBold / Bold / UltraBold | 拉丁展示标题 | 16+15+11+2 |
| **Bender** | Regular / Bold | HUD 编号 / 数字 / 标签 | 20+11 |
| **Gilroy** | Light / Medium / ExtraBold | 现代拉丁正文 | 20+6+1 |
| **Oswald** | Medium / DemiBold | **幽灵大数字（7rem）** | 18+2 |
| SpaceGrotesk / ProtestStrike / Roboto | — | 局部装饰 | 3 / 1 / 3 |
| `SansMedium` 等别名族 | Medium/Regular/Bold/Black | 终末地站内别名（无 `@font-face`，运行时注入） | 38+23+8+2 |

格式：**全部 `woff2`**。`@font-face` 未声明 `font-weight`（字重由族名承载，如 `SourceHanSans-Bold` 就是 `font-weight:400` 的独立族）。

**中文回退栈（官网原文）：**
```
Segoe UI, Roboto, Helvetica Neue, Arial, PingFang SC, PingFang TC,
Microsoft YaHei, Microsoft JhengHei, Hiragino Sans GB, Hiragino Kaku Gothic Pro,
Yu Gothic UI, Meiryo, Apple SD Gothic Neo, Malgun Gothic, Leelawadee UI,
Thonburi, Noto Sans
```

---

## 3. 排版（实测）

### 字号（rem）

| 值 | 次数 | 角色 |
|---|---|---|
| `1.25rem` (20px) | 46 | **正文主字号** |
| `.875rem` (14px) | 32 | 元信息 |
| `1.125rem` (18px) | 32 | 次级正文 |
| `1.5rem` (24px) | 29 | 小标题 |
| `1.875rem` (30px) | 21 | 标题 |
| `2.5rem` (40px) | 20 | 大标题 |
| `2rem` (32px) | 19 | 标题 |
| `1rem` (16px) | 18 | 小正文 |
| `2.25rem` (36px) | 16 | 大标题 |
| `1.375rem` (22px) | 15 | 次级标题 |
| `3rem` (48px) | 14 | 特大标题 |
| `.75rem` (12px) | 12 | 最小标签 |
| `7rem` (112px) | 10 | **幽灵大数字** |

### 字距（实测结论与直觉相反）

| 值 | 次数 |
|---|---|
| `-.05em` | 11 |
| `-.02em` | 10 |
| `-.03em` | 10 |
| `0` | 4 |
| `1px` / `2px` | 3 / 3 |
| `-.04em` / `-.08em` | 2 / 2 |

**规则：展示型文字一律负字距（收紧、压迫感），只有极小的 HUD 标签用 1–2px 正字距。**
`-.05em` 专门配 `7rem` 的 Oswald 幽灵数字。

### 行高

`1`（76 次，绝对主导——**标题和单行元素全部 `line-height:1`**）、`1.6`(8)、`1.4`(6)、`1.25`(5)、`1.5`(4)、`1.8`(3)。
**正文用 1.6，标题用 1。** 没有 1.75 这种"舒适阅读"值。

---

## 4. 动效规格（本文件最重要的部分）

### 4.1 时长分布

| 时长 | 次数 | 角色 |
|---|---|---|
| **`.3s`** | **215** | **微交互标准时长**（hover、颜色、透明度） |
| `.2s` | 72 | 快速反馈 |
| **`.6s`** | **35** | 图像缩放 / 面板淡入 |
| **`1s`** | **25** | **区块与页面级转场** |
| `.4s` | 7 | — |
| `.5s` / `.8s` | 3 / 2 | — |

animation 侧：`1s`(7)、`.6s`(3)、`1.6s`(3)、`1.5s`(2)、`2s`(2)、`10s`(1，呼吸类)。

### 4.2 缓动函数

| 值 | 次数 |
|---|---|
| `ease` | 64 |
| `ease-in-out` | 15 |
| `ease-out` | 6 |
| `linear` | 3 |

**官网完全没有自定义 `cubic-bezier`。** 全部是 CSS 关键字。

### 4.3 被 transition 的属性（决定动效"高级感"的清单）

| 属性 | 次数 |
|---|---|
| `opacity` | 91 |
| `transform` | 71 |
| `color` | 51 |
| `background-color` | 49 |
| **`visibility`** | **21** |
| `width` | 9 |
| `-webkit-clip-path` / `clip-path` | 6 / 6 |
| `border-color` | 5 |
| `height` | 5 |
| `top` / `bottom` / `left` / `right` | 3 / 2 / 2 / 2 |
| `box-shadow` / `filter` | 2 / 1 |

**核心机制：`opacity` + `visibility` 成对过渡。**
隐藏元素时不是 `display:none`，而是 `opacity:0; visibility:hidden` + `transition: opacity .3s, visibility .3s`。
→ 可被 transition（`display` 不行）、保留占位（无 layout shift）、可被辅助技术忽略。**这是全站显隐的统一手法。**

### 4.4 @keyframes（仅 20 个，克制）

按功能归类的命名规律：
```
*_flashing        （__03-gameplay / __04-finalpage / __05-Gameplay / __08-AIC）闪烁强调
*_scrollTipMove   （ScrollViewer / h5-cn / h5-oversea）滚动提示
*_scrollBreathing （ScrollViewer_scrollBreathing）呼吸
*_downloadBgBreath（__09-Calendar）背景呼吸
__00-Loading_fadeIn  加载淡入
OrigQuery_rotate     旋转
RollingContent_carousel 轮播
```

`animation-play-state: paused`(3) / `running`(2) —— **动画被上下文暂停/恢复**，不是一直跑。

### 4.5 区块转场的确切写法（从线上 CSS 反解）

```css
/* 面板：从下滑入，1s，三属性同改 */
.panel {
  position: absolute; inset: 0; z-index: 7;
  transition: transform 1s, opacity 1s, visibility 1s;
  transform: translateY(100%);
  opacity: 0; visibility: hidden;
}
.panel.is-active {
  transform: translateY(0);
  opacity: 1; visibility: visible;
}
```

### 4.6 HUD 框线的"退场"效果

```css
/* 1px 线，激活时收进视口的 -0.25rem（看起来像扫出屏幕） */
.frame-line { transition: top 1s, right 1s; }
.frame-line.is-hidden  { top: -.25rem; }   /* 6 次 */
.frame-line.is-hidden2 { right: -.25rem; } /* 5 次 */
```
框线元素属性：`width:1px; height:100%` 或 `height:1px; width:100%`，颜色 `hsla(0,0%,100%,.3)`，`transition: transform 1s, left 1s, right 1s, top 1s, bottom 1s`。

---

## 5. 几何与遮罩

### 5.1 transform 函数频次

| 函数 | 次数 |
|---|---|
| `translateX` | 88 |
| `translateY` | 81 |
| **`d`**（SVG 路径动画） | **81** |
| `scale` | 55 |
| `rotate` | 50 |
| `translate` | 31 |
| `translateZ` | 12 |
| `scaleX` | 6 |
| `scaleY` | 2 |
| `rotateY` | 1 |
| **`skewX`** | **1** |

**`d`（SVG 路径）出现 81 次，与 `translateY` 同级。** 官网"科技感"有相当一部分来自**动画 SVG 路径**（线条伸缩、形状变形），而不仅是 CSS 变换。

### 5.2 border-radius（不是全直角）

| 值 | 次数 |
|---|---|
| `50%` | 27 |
| **`.25rem` (4px)** | **22** |
| `4px` | 8 |
| `2px` | 6 |
| `.75rem` / `.5rem` / `8px` | 4 / 4 / 4 |
| `0` | 4 |

**矩形元素有 4px 级别的轻微圆角**（`.25rem` + `4px` 共 30 次），`50%` 用于圆点指示器。纯直角只出现 4 次。

### 5.3 遮罩与裁切

| 机制 | 次数 |
|---|---|
| `mask` + `linear-gradient`（边缘淡出） | **58** |
| `mask` + `url()`（位图遮罩） | 2 |
| `clip-path` | 8 |
| `repeating-linear-gradient` | 5 |

**`clip-path` 只有 8 次，且最高频的值是平凡的全矩形 `polygon(0 0,100% 0,100% 100%,0 100%)`(10) ——它被当作动画的两端状态用。**
**真正的"裁切/淡出"机制是 `mask: linear-gradient(...)`（58 次）**，典型写法：
```css
mask: linear-gradient(-90deg, transparent, #000 2rem);   /* 左边缘淡出 */
```

`clip-path` 里唯一有设计意图的形状：
```
polygon(0 20%, 100% 50%, 0 80%, 0 80%)          ← 右指箭头
polygon(0 0, 25% 0, 25% 100%, 0 100%)            ← 左侧竖条
polygon(0 0, 8.125rem 0, 8.125rem 100%, 0 100%)  ← 左侧 130px 竖条
polygon(0 0,100% 0,100% calc(100% + 3rem),0 calc(100% + 3rem))  ← 向下出血 48px
```

### 5.4 描边与效果

- **`1px solid` 描边 35 次**，颜色频次：`hsla(0,0%,100%,.5)`(5) > `#565656`(3) = `#e7e7e7`(3) = `#d9d9d9`(3) > `hsla(0,0%,100%,.3)`(2)
- `mix-blend-mode`：`overlay`(6) > `difference`(1) = `multiply`(1)
- `filter`：`drop-shadow`(21) > `blur`(8) > `brightness`(7) > `invert`(4) > `grayscale`(2) = `contrast`(2)
- `background-image`：`linear-gradient`(75) + `repeating-linear-gradient`(5)，**无 radial / conic**
- `box-shadow`：`0 0 .625rem rgba(2,2,2,.3)`(4)、`0 0 10px #fff000`(2，黄色辉光)、`0 0 1rem hsla(0,0%,100%,.8)`(2)
- `text-shadow`：`0 0 .5rem #000`(3) 为主——**图片上的文字统一加黑色软阴影保证可读**
- `z-index`：`1`(24) / `2`(14) / `4`(7) / `10`(5) / `50`(4)，加载层 `24`(3)，弹层 `100/1000/2000`

---

## 6. HUD 布局骨架（实测高频常量，this is the layout）

| 常量 | 值 | 次数 | 角色 |
|---|---|---|---|
| 顶部框线 | `top: 9.375rem` (150px) | 18 | 页面上边界线 |
| 底部框线 | `bottom: 11.25rem` (180px) | 17 | 页面下边界线 |
| 右侧留白 | `right: 5.75rem` (92px) | 24 | 右侧栏基准 |
| 右内侧栏 | `right: 14.75rem` (236px) | 8 | 右内框 |
| 左基准 | `left: 9rem` (144px) | 11 | 主内容左起 |
| 左次基准 | `left: 4.25rem` (68px) | 7 | 幽灵数字左起 |
| **CTA 按钮** | `width: 17.25rem` × `height: 3.75rem` (276×60px) | 7 / 23 | 主按钮尺寸 |
| 幽灵数字 | `font-size: 7rem; letter-spacing: -.05em; color: #242424` | 10 | 背景大数字 |
| 大幽灵数字 | `font-size: 18rem; color: #272727; opacity: .5` | — | 巨型背景数字 |

**由此得出可复用的骨架：** 页面在 `top 150px` 与 `bottom 180px` 之间有一条明确的横向内容带，右侧留 92px 竖栏，主内容从左侧 144px 起。这种"框住内容带"的做法就是方舟版式感的来源。

---

## 7. 响应式策略（重大发现）

| 媒体查询 | 次数 |
|---|---|
| `(orientation: portrait)` | **684** |
| `(orientation: landscape)` | 112 |
| `(any-hover: hover)` | 78 |

**官网主线是 `orientation`（横竖屏），不是宽度断点。** 684 : 112 —— 竖屏分支写了两倍多的规则。
hover 效果统一用 `@media (any-hover: hover)` 包裹（78 次），避免触屏出现粘滞 hover。

---

## 8. ⚠️ 对既有假设的修正（五条错误结论）

本方案 v1/v2 以及现有 `tokens.css` 中存在以下与实测不符的假设，予以更正：

| # | 原假设 | 实测结论 | 影响 |
|---|---|---|---|
| 1 | "斜切（`skewX(-12deg)`）是方舟最标志性的动作" | **`skewX` 仅 1 次**。标志动作是 `translateX/Y`(88/81) + **SVG `d` 动画(81)** + `scale`(55) + `rotate`(50) | 版式不要做斜切块；改用位移 + SVG 线条动画 |
| 2 | "用自定义 `cubic-bezier` 缓动曲线抄它的动效手感" | **官网零自定义贝塞尔**，只有 `ease`(64)/`ease-in-out`(15)/`ease-out`(6)/`linear`(3) | 直接用关键字，别发明曲线 |
| 3 | `--radius: 0px`（全直角） | 矩形有 **`.25rem`/`4px` 轻微圆角（30 次）**；`50%` 用于圆点 | 给卡片/按钮 4px 圆角 |
| 4 | "`clip-path` 是切角硬边的核心机制" | **`clip-path` 仅 8 次且多为动画端点**；核心是 **`mask: linear-gradient` 58 次** | 边缘淡出用 mask，不用 clip-path |
| 5 | "HUD 标签拉开到 `.14em` 正字距" | **展示型文字一律负字距**（`-.05/-.02/-.03em`），正字距只用于 1–2px 的极小标签 | 标题收紧，标签微松 |

另有两条**已验证为正确**：
- ✅ `mask` + `mix-blend-mode: overlay` 的纹理叠加语言（58 + 6 次）
- ✅ 青藍 `#18d1ff` 是官网第一强调色（42 次，与既有统计一致）

---

## 9. 本项目映射决策（青绿主色）

用户确定主强调色 **`#4FE3C1`**。实测支持这一方向：
终末地 CSS 中存在 `border: 1px solid #00d9c5`（青绿系）——**青绿在官网家族里有先例**，不是凭空选的。

映射表：

| 规格项 | 官网值 | 本项目采用 |
|---|---|---|
| 主背景 | `#000000` | `#000000`（保留纯黑） |
| 次级表面 | `#191919` | **`#191919`**（替换现有 `#131315`） |
| 主强调 | `#fffa00` | **`#4FE3C1`**（用户选定） |
| 警示色 | — | `#fffa00`（降级保留，方舟的警示黄不可缺） |
| 副强调 | `#18d1ff` | `#18d1ff`（保留） |
| 状态色 | `#00ffa2` / `#ff1aac` | 沿用 |
| HUD 细线 | `hsla(0,0%,100%,.3)` / `.5` | 沿用 |
| 幽灵数字 | `7rem / -.05em / #242424` | 沿用 |
| 骨架 | `top 9.375rem` / `bottom 11.25rem` / `right 5.75rem` | 沿用 |
| 圆角 | 4px 轻微 | 沿用（修正现有 `--radius: 0px`） |
| 微交互时长 | `.3s` | `.3s` |
| 图像缩放 | `.6s` | `.6s` |
| 区块转场 | `1s` + translateY + visibility | `1s`，并按 §4.5 写法 |
| 缓动 | `ease` / `ease-in-out` | 照搬关键字，不用贝塞尔 |
| 显隐机制 | `opacity + visibility` 成对 | 全站统一 |
| 响应式 | `orientation` 优先 + `any-hover` 门控 | 照搬 |

---

## 10. 明确不作为验收项

以下是官网特征，但**本项目不复制**，理由记在此处避免后续反复：

- **位图遮罩**（`mask: url(common_mask.png)`）：需要专用美术资源，且会引入额外下载
- **20 个 keyframes 的闪烁/呼吸类动画**：游戏宣传语义，博客里属于噪音
- **`d`（SVG 路径）81 次的全量复刻**：保留"线条伸缩"这一类，不做全站路径动画（性能与工期）
- **竖屏 684 条规则**：按 `orientation` 分叉保留结构，但博客以横屏阅读为主，竖屏只保证不塌
- **`SansMedium` 等站内别名族**：无法获取字体文件，用系统栈 + 现有 `@fontsource` 替代
