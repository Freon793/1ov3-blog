// 页面契约校验 —— 断言每类页面都还带着它该有的结构
//   用法: node scripts/verify-pages.mjs [dist目录]
//
// 为什么需要它：
//   改版时最容易出的不是"编译失败"，而是**某个页面悄悄少了一块**：
//   幽灵数字没了、HUD 框线没了、无 JS 兜底丢了。构建照样成功，
//   页面看上去也"像个页面"，只有真的逐个打开才会发现。
//   所以把每类页面的必备结构写成契约，构建后自动核对。
import fs from 'node:fs';
import path from 'node:path';

const DIST = path.resolve(process.argv[2] || 'dist');

if (!fs.existsSync(DIST)) {
  console.error(`找不到 ${DIST}，请先 npm run build`);
  process.exit(1);
}

/* 题解平台清单：从 src/utils/solutions.ts 的 PLATFORM_KEYS 读，不在这里写死一份。
   写死的后果实测过 —— 新增「牛客」平台时，检验脚本里的旧正则
   /data-platform="(?:luogu|leetcode|other)"/ 就不再匹配新平台的卡片，
   卡片数一比对就会报"属性缺失"，而真正的原因是脚本自己过期了。 */
const SOLUTIONS_PLATFORMS = (() => {
  const f = path.resolve('src', 'utils', 'solutions.ts');
  if (!fs.existsSync(f)) return [];
  const src = fs.readFileSync(f, 'utf8');
  return [...((src.match(/PLATFORM_KEYS = \[([^\]]*)\]/) || [])[1] || '').matchAll(/'([a-z]+)'/g)].map((m) => m[1]);
})();
const solutionsPlatformRe = new RegExp(
  `data-platform="(?:${SOLUTIONS_PLATFORMS.length ? SOLUTIONS_PLATFORMS.join('|') : '[a-z]+'})"`,
);

/** 所有页面都必须满足的契约 */
const GLOBAL = [
  ['样式表引用', /<link[^>]+rel="stylesheet"/],
  ['canonical', /<link[^>]+rel="canonical"/],
  ['theme-color（双值，随系统主题）', /name="theme-color"[^>]*prefers-color-scheme/],
  ['动效开关 JSON', /id="site-effects"/],
  ['无 JS 兜底', /<noscript>[\s\S]*?data-reveal/],
  ['导航', /class="nav"/],
  ['页脚', /class="footer"/],
  ['动效脚本', /_astro\/.*\.js|IntersectionObserver/],

  // 全站拒收录（策略见 BaseLayout 的注释与 public/robots.txt）。
  // 少了这一行站点就重新变得可被搜索引擎收录 —— 属于"没人会注意到"的回归，
  // 所以纳入契约。响应头那一半由 verify-live.mjs 在线上核对。
  ['拒收录 noindex', /<meta name="robots" content="noindex/],

  // ── P4 新增：转场与可访问性结构 ──
  ['页面转场遮罩', /id="page-transition"/],
  ['遮罩持久化（transition:persist，否则出场动画会被 DOM 交换打断）',
    /page-transition[\s\S]{0,200}?data-astro-transition-persist|data-astro-transition-persist[\s\S]{0,200}?page-transition/],
  ['转场路由文本', /data-pt-from/],
  ['自定义光标元素', /cursor-ring[\s\S]{0,200}?cursor-dot/],
  ['跳到主内容链接', /skip-link/],
  ['主内容锚点', /<main[^>]*id="main"/],

  // ClientRouter 换页会移除 <html> 上的所有非白名单属性，而 data-theme 是运行时
  // 写入的（构建产物里没有）—— 缺了 data-astro-rerun，导航一次后
  // :root[data-theme=…] 全部不匹配、所有语义色 token 失效、页面退化成无样式。
  ['主题脚本在导航后重跑', /data-astro-rerun/],
];

/** 单页契约：路径 → 该页必备结构（need 是"至少出现 N 次"，custom 用于需要相互比对的断言） */
const PAGES = [
  {
    file: 'index.html',
    label: '首页',
    need: [
      ['HUD 框线 ×3', /hero-frame-line/g, 3],
      ['幽灵章节数字', /hero-ghost/],
      ['视差根', /data-parallax/],
      ['3D 场景容器', /hero-scene/],
      ['章节导航', /chapter-rail/],
      ['滚动刻度尺', /scroll-ruler/],
      ['信息条', /ticker/],
    ],
  },
  {
    file: 'posts/index.html',
    label: '影像列表',
    /* 公开内容里只有相册（文字文章已转为草稿）。栏目为空时页面应给出空态说明，
       不能再要求「至少 3 张卡片」——那是样稿还在时的旧契约。 */
    need: [
      ['区块标题', /section-title/],
      ['相册 / 文字卡片 / 空态三者之一', /album-group|class="card[^"]*"|data-empty/],
    ],
  },
  {
    // 排版样稿移到了 tests/fixtures，经 dev 页渲染 —— 文章详情页的契约检查跟着它走
    file: 'dev/entry-fixture/index.html',
    label: '文章详情（测试夹具）',
    need: [
      ['阅读进度', /data-read-progress/],
      ['目录', /class="toc"/],
      ['目录项', /class="toc-h[23]"/g, 3],
      ['正文容器', /class="prose"/],
      ['正文标题带 id', /<h2[^>]*id="/],
      ['代码高亮用 CSS 变量', /var\(--astro-code-/],
    ],
  },
  {
    file: 'about/index.html',
    label: '档案页',
    need: [
      ['幽灵编号', /dossier-ghost/],
      ['HUD 标签', /dossier-label/],
      ['1px 数据网格', /spec-grid/],
      ['规格格', /class="spec"/g, 4],
      ['联系列表', /contact-list/],
      ['彩虹条', /rainbow/],
    ],
  },
  {
    file: '404.html',
    label: '404',
    need: [
      ['幽灵 404', /lost-ghost/],
      ['闪烁指示', /lost-blip/],
      ['彩虹条', /rainbow/],
    ],
  },
  {
    file: 'essays/index.html',
    label: '杂谈列表',
    /* 杂谈目前为空：空栏目也必须给出说明，而不是一片空白 */
    need: [
      ['区块标题', /section-title/],
      ['卡片或空态', /class="card[^"]*"|data-empty/],
    ],
  },
  {
    // 这个页面此前**从未存在**，而导航与首页主按钮都指向它 —— 点进去 404。
    // 补上集合与页面后纳入契约，防止将来再被误删。
    // 2026-10：集合由 luogu 改名为 solutions、网址搬到 /solutions/。
    file: 'solutions/index.html',
    label: '题解列表',
    need: [
      ['卡片网格', /class="posts two"/],
      ['卡片', /class="card[^"]*"/g, 1],
      // 筛选栏是纯静态外壳：SSR 就必须输出，不能等 JS 才长出来，
      // 否则无 JS 环境与爬虫看到的是一个没有任何入口的裸列表
      ['平台分栏', /data-sol-platform="all"/],
      ['平台分栏带计数', /data-sol-platform="all"[\s\S]{0,120}?<em>\d\d<\/em>/],
      ['搜索框', /id="sol-q"/],
      ['排序选择', /id="sol-sort"/],
      ['排序含四种', /value="date-desc"[\s\S]*?(?=<\/select>)/],
      ['计数 HUD', /data-solutions-count/],
      ['空结果提示', /data-solutions-empty/],
      // 无 JS 时工具栏必须整块消失（否则留下一排按下去没反应的按钮）
      ['无 JS 时隐藏筛选栏', /<noscript>[\s\S]*?\[data-solutions-tools\][\s\S]*?<\/noscript>/],
    ],
    /* 筛选/排序靠这些 data-* 属性工作，缺一个整页筛选就失效。
       ⚠️ 这里**不能**用「至少出现 1 次」的写法：只断言"页面上存在
       data-platform"的话，一张卡片带属性、其余卡片丢了也会通过
       （反向测试实测过：这条最弱的断言确实放跑过一次）。
       所以逐类清点，要求「每张卡片都有」——数量必须与卡片数相等。 */
    custom: (html) => {
      const problems = [];
      const cards = countOf(html, /<a href="\/solutions\/[^"]*" class="card/);
      const plat = countOf(html, solutionsPlatformRe);
      const text = countOf(html, /data-text="/);
      const ts = countOf(html, /data-ts="/);
      const num = countOf(html, /data-num="/);
      if (cards < 1) problems.push('题解页一张卡片都没有（筛选栏还在，但没东西可筛）');
      if (!(plat === cards && text === cards && ts === cards && num === cards)) {
        problems.push(
          `每张卡片都要带全套筛选/排序属性：卡片 ${cards} 张，` +
            `platform ${plat} / text ${text} / ts ${ts} / num ${num}`,
        );
      }
      /* 平台分栏必须覆盖页面上真实出现过的所有平台，否则会出现
         "有卡片却不属于任何分栏"（点「全部」能看到、切到平台就消失）。
         平台清单从 src/utils/solutions.ts 的 PLATFORM_KEYS 读 —— 加一个平台
         只改那一处，这里自动跟上（写死清单就会漏掉新平台，实测正是这样漏的）。 */
      const tabs = new Set([...html.matchAll(/data-sol-platform="([a-z]+)"/g)].map((m) => m[1]));
      for (const p of SOLUTIONS_PLATFORMS) {
        if (plat > 0 && html.includes(`data-platform="${p}"`) && !tabs.has(p)) {
          problems.push(`页面上有 ${p} 的题解，但分栏里没有 ${p} 这一项`);
        }
      }
      return problems;
    },
  },
];

function countOf(html, re) {
  return (html.match(new RegExp(re.source, 'g')) || []).length;
}

let failed = 0;
let pageFailed = 0;
const rows = [];

for (const page of PAGES) {
  const file = path.join(DIST, page.file);
  if (!fs.existsSync(file)) {
    rows.push({ label: page.label, ok: false, problems: [`产物不存在: ${page.file}`] });
    failed++;
    continue;
  }
  const html = fs.readFileSync(file, 'utf8');
  const problems = [];

  for (const [label, re] of GLOBAL) {
    if (!re.test(html)) problems.push(`缺少全局结构: ${label}`);
  }

  for (const [label, re, min] of page.need) {
    if (min === undefined) {
      if (!re.test(html)) problems.push(`缺少: ${label}`);
    } else if (countOf(html, re) < min) {
      problems.push(`缺少: ${label}（需 ≥${min}，实得 ${countOf(html, re)}）`);
    }
  }

  if (page.custom) problems.push(...page.custom(html));

  if (problems.length) {
    failed++;
    pageFailed++;
  }
  rows.push({ label: page.label, file: page.file, ok: problems.length === 0, problems });
}

/* ═══════════ 分类一致性：导航 / 首页区块 / 章节栏 / 编号 四处必须同源 ═══════════

   实测踩到过的问题：导航里有 LUOGU 而首页没有洛谷这一屏、首页有 PROJECTS 而导航里没有、
   三处编号各说各话（首页 01/02/03、关于 04、洛谷 05）。
   这类问题构建不会报错、页面也都"像个页面"，只有肉眼比对才发现 —— 所以显式核对。

   判定依据不写死分类名，而是从 src/content/ 下的目录推出「分类集合」，
   再要求导航、首页区块、章节栏、编号四者与它一致。加一个分类只需建目录 +
   加导航项，这里会自动把它纳入契约；漏掉任何一处都会被拦下。 */
const consistProblems = [];

{
  const contentDir = path.resolve('src', 'content');
  const collections = fs.existsSync(contentDir)
    ? fs
        .readdirSync(contentDir, { withFileTypes: true })
        .filter((e) => e.isDirectory() && e.name !== 'pages')
        .map((e) => e.name)
    : [];

  const home = fs.readFileSync(path.join(DIST, 'index.html'), 'utf8');

  // 产物里 <li> 与 <a> 之间有换行与 astro-cid 属性，正则必须容忍
  const nav = [...home.matchAll(/<li[^>]*>\s*<a href="([^"]+)" title="([^"]*)"[^>]*>\s*([^<]*)/g)].map((m) => ({
    href: m[1],
    title: m[2],
    label: m[3].trim(),
  }));

  /** 规则：导航里「slug 是内容集合」的项 = 内容分类，首页给它一屏；
      「slug 不是集合」的项 = 独立页面（如 /about/），只在导航里出现、不占首页区块。 */
  const slugOf = (href) => href.replace(/^\/|\/$/g, '');
  const categories = nav.filter((n) => n.href !== '/' && collections.includes(slugOf(n.href))).map((n) => slugOf(n.href));
  const standalone = nav.filter((n) => n.href !== '/' && !collections.includes(slugOf(n.href))).map((n) => slugOf(n.href));

  /** 编号取自**导航位置**（首页 = 01），不取自分类自身的先后 —— 挪动导航顺序编号自动跟着走 */
  const numOf = (href) => String(nav.findIndex((n) => n.href === href) + 1).padStart(2, '0');

  const heroId = (home.match(/<section class="hero" id="([^"]+)"/) || [])[1];
  const sections = [...home.matchAll(/<section class="shell section" id="([^"]+)"/g)].map((m) => m[1]);
  const rail = [...home.matchAll(/data-chapter="([^"]+)"/g)].map((m) => m[1]);
  const railLabels = [...home.matchAll(/data-chapter="[^"]+"[^>]*>\s*<span>\d+<\/span>\s*([^<]+)/g)].map((m) =>
    m[1].trim(),
  );
  const railNums = [...home.matchAll(/data-chapter="[^"]+"[^>]*>\s*<span>(\d\d)<\/span>/g)].map((m) => m[1]);
  const homeNums = [...home.matchAll(/<small>(\d\d) \/ /g)].map((m) => m[1]);

  // ① 每个内容集合都要有导航入口
  for (const c of collections) {
    if (!categories.includes(c)) consistProblems.push(`集合 ${c}/ 存在，但导航里没有 /${c}/ 入口`);
  }
  // ② 导航里的分类项不能指向不存在的集合
  for (const c of categories) {
    if (!collections.includes(c)) consistProblems.push(`导航指向 /${c}/，但 src/content/${c}/ 不存在`);
  }
  // ③ 独立页面不能误占首页区块（首页只列内容分类）
  for (const s of standalone) {
    if (sections.includes(s)) consistProblems.push(`独立页面 /${s}/ 不该出现在首页区块里`);
    if (!fs.existsSync(path.join(DIST, s, 'index.html'))) {
      consistProblems.push(`导航指向独立页面 /${s}/，但产物里没有这个页面`);
    }
  }

  // ④ 首页区块 = 导航分类（顺序一致）；章节栏 = hero + 这些区块
  if (sections.join('|') !== categories.join('|')) {
    consistProblems.push(`首页区块 [${sections.join(', ')}] ≠ 导航分类 [${categories.join(', ')}]`);
  }
  const expectRail = [heroId || 'index', ...categories];
  if (rail.join('|') !== expectRail.join('|')) {
    consistProblems.push(`章节栏 [${rail.join(', ')}] ≠ 首页实际锚点 [${expectRail.join(', ')}]`);
  }
  if (railNums[0] !== '01') consistProblems.push(`章节栏首项编号是 ${railNums[0] ?? '（缺失）'}，期望 01`);

  // ⑤ 编号：首页区块与对应列表页必须用同一个号，且等于导航位置
  const expectNums = categories.map((c) => numOf(`/${c}/`));
  if (homeNums.join('|') !== expectNums.join('|')) {
    consistProblems.push(`首页区块编号 [${homeNums.join(', ')}] ≠ 期望 [${expectNums.join(', ')}]`);
  }
  categories.forEach((c, i) => {
    const listFile = path.join(DIST, c, 'index.html');
    if (!fs.existsSync(listFile)) {
      consistProblems.push(`列表页 ${c}/index.html 不存在`);
      return;
    }
    const got = (fs.readFileSync(listFile, 'utf8').match(/<small>(\d\d) \/ /) || [])[1];
    if (got !== expectNums[i]) consistProblems.push(`${c}/ 列表页编号是 ${got ?? '（缺失）'}，期望 ${expectNums[i]}`);
  });

  // ⑥ 章节栏标签 = INDEX + **导航里的标签**
  //    以导航标签为准，而不是目录名大写：目录名是实现细节
  //    （src/content/posts/ 的显示名是 PHOTOS），而章节栏存在的意义就是镜像导航，
  //    所以两者必须字面一致 —— 这也正是"导航与实际页面对不上"最容易漏的一处。
  const expectLabels = [
    'INDEX',
    ...categories.map((c) => {
      const entry = nav.find((n) => n.href === `/${c}/`);
      return entry && entry.label ? entry.label : c.toUpperCase();
    }),
  ];
  if (railLabels.join('|') !== expectLabels.join('|')) {
    consistProblems.push(`章节栏标签 [${railLabels.join(', ')}] ≠ 导航标签 [${expectLabels.join(', ')}]`);
  }
}

/* ═══════════ robots.txt：拒收录策略的静态核对 ═══════════

   为什么在这里解析而不是拿正则扫：
     robots.txt 是"按 User-agent 分组"的语法，同一份文件里
     `User-agent: GPTBot → Disallow: /` 与 `User-agent: * → Allow: /` 是完全不同的意思。
     拿正则找"文件里有没有 Disallow: /"必然误报 —— 第一版线上检查就是这么错的，
     而且线上那份还被 CDN 在前面插了几十行托管规则，更没法用正则判断。
     所以：先按组解析，再看**通配组**（User-agent: *）里有没有 Disallow: /。

   为什么这条重要：对通配组写 Disallow: / 会让爬虫根本取不到页面，
   页面上的 noindex 也就无从生效 —— 想"不被收录"反而会留下无摘要的裸链接。 */
function parseRobots(text) {
  const groups = [];
  let cur = null;
  for (const raw of text.split('\n')) {
    const line = raw.replace(/#.*$/, '').trim();
    if (!line) continue;
    const m = line.match(/^([A-Za-z-]+):\s*(.*)$/);
    if (!m) continue;
    const key = m[1].toLowerCase();
    const val = m[2].trim();
    if (key === 'user-agent') {
      // 连续的 User-agent 行属于同一组；一旦开始写规则，下一行 User-agent 开新组
      if (!cur || cur.rules.length) groups.push((cur = { agents: [], rules: [] }));
      cur.agents.push(val);
    } else if (cur && (key === 'disallow' || key === 'allow' || key === 'content-signal')) {
      cur.rules.push({ key, val });
    }
  }
  return groups;
}

{
  const robotsFile = path.join(DIST, 'robots.txt');
  if (!fs.existsSync(robotsFile)) {
    consistProblems.push('产物里没有 robots.txt（public/robots.txt 缺失？）');
  } else {
    const groups = parseRobots(fs.readFileSync(robotsFile, 'utf8'));
    const wildcard = groups.filter((g) => g.agents.includes('*'));
    if (!wildcard.length) consistProblems.push('robots.txt 没有通配组（User-agent: *）');
    const blocksAll = wildcard.flatMap((g) => g.rules).some((r) => r.key === 'disallow' && r.val === '/');
    if (blocksAll) {
      consistProblems.push('robots.txt 对通配组写了 Disallow: / —— 爬虫就看不到 noindex 了，拒收录会失效');
    }
  }
}

// 上面两块（分类一致性 + robots.txt）共用同一份问题清单，
// 计数放在**两块的后面**：放在前面那块的末尾会漏掉 robots.txt 的问题
// —— 实测就是这个顺序让反向测试假通过（信息打印了，但退出码是 0）。
if (consistProblems.length) failed++;

console.log('页面契约校验\n');
console.log('页面            文件                                        结果');
console.log('─'.repeat(86));
for (const r of rows) {
  console.log(
    `${r.label.padEnd(14)}  ${(r.file || '—').padEnd(42)}  ${r.ok ? '✓' : '✗'}` +
      (r.ok ? '' : `\n${r.problems.map((p) => '                  → ' + p).join('\n')}`)
  );
}

console.log('\n── 分类一致性（导航 / 首页区块 / 章节栏 / 编号） ──');
if (consistProblems.length) {
  console.log('  ✗ 四处口径不一致：');
  for (const p of consistProblems) console.log('      → ' + p);
} else {
  console.log('  ✓ 导航、首页区块、章节栏、编号四者同源');
}

console.log('\n── 汇总 ──');
console.log(`  ${rows.length - pageFailed}/${rows.length} 个页面满足契约（含 ${GLOBAL.length} 项全局结构）`);

if (failed) {
  console.log(`\n→ ${failed} 项契约未满足`);
  process.exit(1);
}
console.log('\n→ 所有页面结构完整');
