// 文章页校验 —— 把"目录锚点能点得动""代码块跟随主题"变成可断言事实
//   用法: node scripts/verify-article.mjs [dist目录]
//
// 为什么需要它：
//   P2 给文章页加了目录（TOC）。TOC 的 href="#slug" 与正文标题的 id
//   必须完全一致 —— 不一致时页面不会报错，只是点击目录没反应，
//   而这类问题在构建日志里完全看不见。所以直接断言。
//
//   同时校验代码块使用了 Shiki 的 css-variables 主题（--astro-code-*），
//   而不是把颜色写死 —— 写死就意味着代码块不会跟随明暗主题切换。
import fs from 'node:fs';
import path from 'node:path';
import matter from 'gray-matter';

const DIST = path.resolve(process.argv[2] || 'dist');

if (!fs.existsSync(DIST)) {
  console.error(`找不到 ${DIST}，请先 npm run build`);
  process.exit(1);
}

/* 平台角标 → 题目所在域名。这张表从 src/utils/solutions.ts 的 META 里读出来，
   不在这里手写一份 —— 加平台时脚本自动跟上（写死的名单加牛客时就过期过一次）。 */
const BADGE_HOST = (() => {
  const f = path.resolve('src', 'utils', 'solutions.ts');
  if (!fs.existsSync(f)) return {};
  const src = fs.readFileSync(f, 'utf8');
  const out = {};
  for (const m of src.matchAll(/badge:\s*'([A-Z]+)',\s*hosts:\s*\[([^\]]*)\]/g)) {
    out[m[1]] = [...m[2].matchAll(/'([^']*)'/g)].map((x) => x[1]).filter(Boolean);
  }
  return out;
})();

/** 收集所有文章页（dist/posts/<slug>/index.html） */
const pages = [];
(function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else if (e.name === 'index.html') {
      const rel = path.relative(DIST, p).replace(/\\/g, '/');
      /*
        文章详情页 = <集合>/<slug>/index.html。
        这里必须覆盖**全部**内容集合 —— 原先只写了 posts，
        于是 essays / solutions 的详情页从未被检查过
        （题解上线时就是如此：TOC、代码块、公式一条都没验证）。
      */
      if (/^(posts|essays|solutions)\/[^/]+\/index\.html$/.test(rel)) {
        pages.push({ rel, file: p });
      }
    }
  }
})(DIST);

if (!pages.length) {
  console.error('未找到任何文章页（dist/<集合>/<slug>/index.html）');
  process.exit(1);
}

console.log(`文章页: ${pages.length} 个\n`);

/** 解码 HTML 属性里的实体，用于把 meta description 与 frontmatter 的 summary 逐字比对 */
function decodeAttr(s) {
  return String(s).replace(/&(#x[0-9a-f]+|#\d+|quot|amp|lt|gt|apos);/gi, (_, k) => {
    const key = k.toLowerCase();
    if (key === 'quot') return '"';
    if (key === 'amp') return '&';
    if (key === 'lt') return '<';
    if (key === 'gt') return '>';
    if (key === 'apos') return "'";
    if (key.startsWith('#x')) return String.fromCodePoint(parseInt(key.slice(2), 16));
    return String.fromCodePoint(parseInt(key.slice(1), 10));
  });
}

let errors = 0;
let tocTotal = 0;
let headingTotal = 0;
let codeBlocks = 0;
let katexTotal = 0;

for (const page of pages) {
  const html = fs.readFileSync(page.file, 'utf8');

  // ── 1. 正文标题是否有 id ──
  const headings = [];
  for (const m of html.matchAll(/<h([2-4])([^>]*)>([\s\S]*?)<\/h\1>/g)) {
    const id = (m[2].match(/id="([^"]+)"/) || [])[1] || null;
    const text = m[3].replace(/<[^>]+>/g, '').trim();
    headings.push({ level: Number(m[1]), id, text });
  }
  headingTotal += headings.length;

  // ── 2. TOC 锚点能否解析 ──
  const nav = html.match(/<nav[^>]*class="toc"[^>]*>([\s\S]*?)<\/nav>/);
  const anchors = nav ? [...nav[1].matchAll(/href="#([^"]+)"/g)].map((m) => m[1]) : [];
  tocTotal += anchors.length;

  const ids = new Set(headings.map((h) => h.id).filter(Boolean));
  const broken = anchors.filter((a) => !ids.has(a));

  // ── 3. 代码块是否用 CSS 变量 ──
  const codes = [...html.matchAll(/<pre class="astro-code[^"]*" style="([^"]*)"/g)];
  codeBlocks += codes.length;
  const hardcoded = codes.filter((c) => !/var\(--astro-code-/.test(c[1]));

  // ── 4. 数学公式（KaTeX） ──
  // 公式写错时 rehype-katex 配了 throwOnError:false —— 好处是不会让整页构建失败，
  // 代价是**构建永远成功**，错的公式只会在页面上以红字呈现。
  // 所以这里断言产物里不能出现 katex-error；并统计渲染出的公式数量作为信息。
  const katexErrors = (html.match(/class="katex-error"/g) || []).length;
  const katexInline = (html.match(/<span class="katex"/g) || []).length;
  const katexDisplay = (html.match(/class="katex-display"/g) || []).length;
  katexTotal += katexInline + katexDisplay;

  // ── 5. 正文里不能有 h1 ──
  // 页面标题由 frontmatter 的 title 渲染成 h1（.entry-title / .album-title）；
  // 正文里再写一个 `# ...` 就会在页面上叠出两个几乎一样的大标题
  // （实测 p2142 / p1303 都踩过：正文开头抄了 `# xxx题解`）。
  //
  // 判定范围**只在正文容器内**（.prose）—— 否则相册页那种版式自带的
  // 大标题（.album-title）会被误判成"正文多了一个 h1"。
  const proseBlocks = [...html.matchAll(/<div[^>]*class="[^"]*\bprose\b[^"]*"[^>]*>([\s\S]*?)(?=<div[^>]*class="[^"]*dossier-contact|<\/article|<\/main)/g)].map((m) => m[1]);
  const proseHtml = proseBlocks.length ? proseBlocks.join('\n') : html;
  const bodyH1 = [...proseHtml.matchAll(/<h1([^>]*)>([\s\S]*?)<\/h1>/g)].map((m) => m[2].replace(/<[^>]+>/g, '').trim());

  const problems = [];
  if (bodyH1.length) {
    problems.push(`正文里多了 ${bodyH1.length} 个一级标题（“${bodyH1[0].slice(0, 24)}”）—— 标题由 frontmatter 生成，正文请从 ## 起`);
  }

  // ── 5b. 分享摘要：meta description / og:description 必须来自 frontmatter 的 summary ──
  // 2026-12 体检：EntryLayout 没把 summary 传给 BaseLayout，46 篇题解的分享摘要
  // 全是站点级占位文案。现在逐页与源文件比对，避免哪天又退回默认描述。
  {
    const metaDesc = decodeAttr((html.match(/<meta name="description" content="([^"]*)"/) || [])[1] || '');
    const [collection, slug] = page.rel.split('/');
    const srcFile = path.join('src', 'content', collection, `${slug}.md`);
    if (fs.existsSync(srcFile)) {
      const fm = matter(fs.readFileSync(srcFile, 'utf8')).data;
      const want = String(fm.summary ?? '').trim();
      if (want && metaDesc.trim() !== want) {
        problems.push(`分享摘要不是 frontmatter 的 summary（meta="${metaDesc.slice(0, 30)}…"）`);
      }
    }
  }

  // ── 6. 相册页：大图必须真的有 src，载荷必须完整 ──
  // 这条是被真实故障逼出来的：AlbumLayout 里漏了 await（getImage 是 async），
  // 于是 <img data-photo> 连 src 属性都没有、JSON 载荷里的 big/ink 被
  // JSON.stringify 丢掉（undefined 会被丢弃），而构建**完全成功**、当时的校验全绿 ——
  // 线上表现就是"详情页的图不显示、点胶片条也换不出来"。
  // 静态产物能查的东西：src 在不在、载荷条数对不对、引用的文件在不在 dist 里。
  if (/data-album/.test(html)) {
    const viewerTag = html.match(/<img[^>]*data-photo[^>]*>/);
    const viewerSrc = viewerTag ? (viewerTag[0].match(/\bsrc="([^"]+)"/) || [])[1] : null;
    if (!viewerTag) problems.push('相册页缺少大图 <img data-photo>');
    else if (!viewerSrc) problems.push('相册大图没有 src —— 多半是 getImage() 漏了 await（它是 async 的）');

    const payloadTag = html.match(/<script[^>]*id="album-data"[^>]*>([\s\S]*?)<\/script>/);
    if (!payloadTag) {
      problems.push('缺少 album-data 场景载荷');
    } else {
      let scenes = null;
      try {
        scenes = JSON.parse(payloadTag[1]);
      } catch {
        problems.push('album-data 不是合法 JSON');
      }
      const gotos = (html.match(/data-goto="/g) || []).length;
      if (scenes) {
        if (scenes.length !== gotos) problems.push(`载荷 ${scenes.length} 条 ≠ 胶片条 ${gotos} 张`);
        const noBig = scenes.filter((s) => !s.big).length;
        if (noBig) problems.push(`${noBig} 条场景缺少大图 URL（big 为空 → 换图会变空白）`);
        const urls = scenes.flatMap((s) => [s.big, s.ink]).filter((u) => typeof u === 'string' && u.startsWith('/'));
        const missing = urls.filter((u) => !fs.existsSync(path.join(DIST, u.replace(/^\//, ''))));
        if (missing.length) problems.push(`${missing.length} 个场景图片文件在 dist 里不存在（例：${missing[0]}）`);
      }
    }
  }
  // ── 7. 题解页：必须有"查看原题"的外链，而且指向对的平台 ──
  // 链接是推导出来的（platform + problem）或 frontmatter 显式给的 ——
  // 两种情况都可能出错：题号写漏了数字、力扣忘了填 link、平台填错。
  // schema 只保证"推不出来时必须写 link"，推出来的**对不对**得在这里核对：
  // 页面上的平台角标（LUOGU / LEETCODE / NOWCODER）与链接域名必须匹配。
  if (/^solutions\//.test(page.rel)) {
    const linkTag = (html.match(/<a[^>]*data-problem-link[^>]*>/) || [])[0];
    if (!linkTag) {
      problems.push('题解页没有「查看原题」链接（data-problem-link 不存在）—— 检查 platform/problem，力扣还要检查 link');
    } else {
      const href = (linkTag.match(/href="([^"]+)"/) || [])[1] || '';
      const badge = (html.match(/<div class="hud entry-meta"[^>]*>\s*([A-Z]+)\s*\//) || [])[1] || '';
      const known = Object.prototype.hasOwnProperty.call(BADGE_HOST, badge);
      // other 平台没有固定域名（hosts 为空数组）：只要求是 https 外链，不比对域名
      const wantHosts = known ? BADGE_HOST[badge] : null;
      let host = '';
      try {
        host = new URL(href).host;
      } catch {
        /* 非法 URL，下面报 */
      }
      if (!/^https:\/\//.test(href)) {
        problems.push(`原题链接不是 https 外链：${href || '(空)'}`);
      } else if (wantHosts === null) {
        problems.push(`认不出平台角标「${badge}」，无法核对链接域名`);
      } else if (wantHosts.length && !wantHosts.includes(host)) {
        problems.push(`原题链接域名不对：角标是 ${badge}（应为 ${wantHosts.join(' 或 ')}），链接是 ${href}`);
      }
      if (!/target="_blank"/.test(linkTag) || !/rel="[^"]*noopener/.test(linkTag)) {
        problems.push('原题链接缺少 target="_blank" / rel="noopener"');
      }
    }
  }

  if (headings.length && ids.size < headings.length) {
    problems.push(`有 ${headings.length - ids.size} 个标题缺 id`);
  }
  if (broken.length) problems.push(`TOC 锚点失效: ${broken.join(', ')}`);
  if (hardcoded.length) problems.push(`${hardcoded.length} 个代码块颜色写死（未用 --astro-code-*）`);
  if (katexErrors) problems.push(`${katexErrors} 处公式解析失败（页面上是红字）—— 检查 $ 配对与语法`);

  const mark = problems.length ? '✗' : '✓';
  const mathNote = katexInline + katexDisplay > 0 ? `  公式 ${katexInline + katexDisplay}` : '';
  console.log(
    `  ${mark} ${page.rel.padEnd(40)} 标题 ${String(headings.length).padStart(2)}  目录项 ${String(anchors.length).padStart(2)}  代码块 ${codes.length}${mathNote}`
  );
  for (const p of problems) console.log(`      → ${p}`);
  errors += problems.length;
}

/* ── 4. 无 JS 兜底是否存在 ── */
const home = path.join(DIST, 'index.html');
const homeHtml = fs.existsSync(home) ? fs.readFileSync(home, 'utf8') : '';
const hasNoscript =
  /<noscript>[\s\S]*?\[data-reveal\][\s\S]*?opacity:\s*1[\s\S]*?<\/noscript>/.test(homeHtml);

/* ── 5. 源码层面的公式记号检查（LaTeX 的 \( \) \[ \] 本站不认） ──

   为什么必须单独查这个：
   remark-math 只认 `$...$` 与 `$$...$$`。有人（也包括我自己）习惯写 LaTeX 的
   `\(...\)` / `\[...\]`，而 `\(` 在 Markdown 里属于"反斜杠转义 ASCII 标点" ——
   反斜杠会被**静默吃掉**，页面上剩下光秃秃的括号：
       \(n \leq 2 \times 10^3\)   →   页面上显示为   (n \leq 2 \times 10^3)
   既不是公式，也不报错，构建全绿、上面那几项断言也全绿（因为确实没有 katex-error）。
   实测踩过一次：一篇题解 43 处行内公式 + 7 个行间公式全部废掉。
   所以这里直接回到**源 Markdown**去扫，跳过代码围栏与行内代码再找这四种记号。 */
const LATEX_MARK = /\\[([\]]/;
const mdFiles = [];
(function walkSrc(dir) {
  if (!fs.existsSync(dir)) return;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walkSrc(p);
    else if (e.name.endsWith('.md')) mdFiles.push(p);
  }
})(path.resolve('src', 'content'));

const latexProblems = [];
for (const f of mdFiles) {
  const raw = fs.readFileSync(f, 'utf8');
  // 去掉代码围栏（``` 与 ~~~）与行内代码，避免把代码里的反斜杠算进来
  const stripped = raw
    .replace(/```[\s\S]*?```/g, '')
    .replace(/~~~[\s\S]*?~~~/g, '')
    .replace(/`[^`\n]*`/g, '');
  const lines = stripped.split('\n');
  lines.forEach((line, i) => {
    if (LATEX_MARK.test(line)) {
      latexProblems.push(`${path.relative('.', f).replace(/\\/g, '/')}:${i + 1} 出现 LaTeX 记号 ${line.match(LATEX_MARK)[0]}`);
    }
  });
}

console.log('\n── 汇总与断言 ──');
console.log(`  文章页 ${pages.length} 个 / 标题 ${headingTotal} 个 / 目录项 ${tocTotal} 个 / 代码块 ${codeBlocks} 个`);
console.log(`  源 Markdown ${mdFiles.length} 个（已检查公式记号）`);

const checks = [];
if (tocTotal === 0 && headingTotal > 0) {
  checks.push(['目录（TOC）是否生成', false, `正文有 ${headingTotal} 个标题但没有目录`]);
} else {
  checks.push(['目录锚点全部可解析', errors === 0, '']);
}
checks.push(['无 JS 兜底存在（[data-reveal] 不会永久隐形）', hasNoscript, '']);
checks.push([
  '正文没写 LaTeX 的 \\( \\) \\[ \\]（本站只认 $ 与 $$）',
  latexProblems.length === 0,
  latexProblems.length ? `${latexProblems.length} 处，例如 ${latexProblems[0]}` : '',
]);

let failed = 0;
for (const [label, ok, note] of checks) {
  if (!ok) failed++;
  console.log(`  ${ok ? '✓' : '✗'} ${label}${note ? '  —— ' + note : ''}`);
}
if (latexProblems.length > 1) {
  for (const p of latexProblems.slice(1, 6)) console.log(`      → ${p}`);
}

if (failed || errors) {
  console.log(`\n→ ${failed + errors} 项问题`);
  process.exit(1);
}
console.log('\n→ 文章页结构正确：锚点可解析、代码块跟随主题、公式记号正确、无 JS 有兜底');
