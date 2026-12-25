// 线上校验 —— 部署后确认公网真的拿到新版本
//   用法: node scripts/verify-live.mjs [baseUrl]
//
// 为什么需要它：
//   本地构建通过 ≠ 线上正确。中间还隔着「提交是否送达服务器」「服务器构建是否成功」
//   「产物是否正确同步」「Cloudflare 边缘是否已刷新」四道关。
//   此前每次部署后我都是手工 curl 核对，那就应该固化成脚本。
//
//   注意：本脚本查的是 **Cloudflare 边缘**的响应。若访客浏览器仍显示旧页面，
//   那是 Browser Cache TTL 的问题（边缘已清、浏览器本地缓存清不掉），
//   与本脚本的结论无关。
import fs from 'node:fs';
import path from 'node:path';

const BASE = (process.argv[2] || 'https://1ov3.me').replace(/\/$/, '');

/** 本站自己那条标记：CDN 可能在 robots.txt 前面插入托管内容，靠它确认我们的规则还在 */
const MARKER = '# 1ov3.me — robots.txt';

/** 每个页面的必备标记；allowMissing 为 false 时缺任何一个即失败 */
const CONTRACT = [
  {
    path: '/',
    label: '首页',
    need: ['hero-frame-line', 'page-transition', 'chapter-rail', 'skip-link', 'cursor-ring', 'data-astro-rerun'],
  },
  {
    path: '/solutions/',
    label: '题解列表',
    need: ['class="card', 'section-title', 'data-solutions-tools', 'data-sol-platform'],
  },
  {
    path: '/solutions/p2142/',
    label: '题解详情',
    need: ['entry-title', 'entry-subtitle', 'class="toc"', 'astro-code', 'class="katex"', 'katex-display', 'data-read-progress'],
    // 公式解析失败时 rehype-katex 只会标红，构建仍然成功 —— 所以必须显式断言
    forbid: ['katex-error', '10^10086'],
  },
  {
    path: '/posts/',
    label: '影像列表',
    need: ['section-title'],
    // 公开内容里可能只有相册、没有文字文章，也可能整栏为空 —— 三者有其一即可
    any: ['album-group', 'class="card', 'data-empty'],
  },
  {
    path: '/essays/',
    label: '杂谈列表',
    need: ['section-title'],
    any: ['class="card', 'data-empty'],
  },
  {
    path: '/about/',
    label: '档案页',
    need: ['dossier-ghost', 'spec-grid', 'contact-list'],
  },
  {
    path: '/404.html',
    label: '404',
    need: ['lost-ghost', 'lost-blip'],
  },
];

async function fetchText(url) {
  const res = await fetch(url, {
    headers: { 'cache-control': 'no-cache' },
    signal: AbortSignal.timeout(30000),
  });
  const text = await res.text();
  return { status: res.status, text, headers: res.headers };
}

console.log(`线上校验：${BASE}\n`);
console.log('页面              状态   字节   结果');
console.log('─'.repeat(64));

const failures = [];

for (const page of CONTRACT) {
  const url = BASE + page.path;
  let r;
  try {
    r = await fetchText(url);
  } catch (e) {
    console.log(`${page.label.padEnd(16)}  —      —     ✗ 请求失败: ${e.message}`);
    failures.push(`${page.label} (${page.path}) 请求失败`);
    continue;
  }

  const problems = [];
  if (r.status !== 200) problems.push(`HTTP ${r.status}`);
  for (const k of page.need) {
    if (!r.text.includes(k)) problems.push(`缺少 ${k}`);
  }
  for (const k of page.forbid || []) {
    if (r.text.includes(k)) problems.push(`出现不应存在的 ${k}`);
  }
  if (page.any && !page.any.some((k) => r.text.includes(k))) {
    problems.push(`缺少任一预期标记：${page.any.join(' / ')}`);
  }

  const sizeKB = (Buffer.byteLength(r.text, 'utf8') / 1024).toFixed(1);
  console.log(
    `${page.label.padEnd(16)} ${String(r.status).padStart(4)}  ${sizeKB.padStart(6)}   ${problems.length ? '✗' : '✓'}`
  );
  if (problems.length) {
    for (const p of problems) console.log(`      → ${p}`);
    failures.push(`${page.label}: ${problems.join('、')}`);
  }
}

/* 缓存头信息（只作为提示，不算失败） */
try {
  const home = await fetchText(BASE + '/');
  const cc = home.headers.get('cache-control') || '';
  const cf = home.headers.get('cf-cache-status') || '';
  console.log(`\n缓存头：cache-control="${cc}"  cf-cache-status="${cf}"`);
  const m = cc.match(/max-age=(\d+)/);
  if (m && Number(m[1]) >= 3600) {
    console.log(
      `  ⚠ max-age=${m[1]}s —— Cloudflare 的 Browser Cache TTL 仍在覆盖源站设置。\n` +
        `    访客浏览器最长会缓存 ${(Number(m[1]) / 3600).toFixed(0)} 小时，你改完内容可能看不到。\n` +
        `    修法：CF 面板 → Caching → Configuration → Browser Cache TTL → Respect Existing Headers`
    );
  }
} catch {
  /* 忽略 */
}

/* 拒收录：三处必须同时生效（页内 meta、响应头、robots.txt）

   注意 robots.txt 由 **Cloudflare 在边缘改写**：它会在文件前面插入一大段
   托管内容（Content Signals + 几十条 AI 爬虫规则，里面本来就有 `Disallow: /`）。
   所以这里不能拿正则瞎扫"文件里有没有 Disallow: /" —— 那样必然误报
   （第一版就是这么错的）。线上只核对两件事：
     · robots.txt 能取到，而且里面还有我们自己的那一份（标记行）
     · 我们自己那份的规则对不对 —— 这属于静态属性，交给 verify-pages.mjs 解析 dist/robots.txt */
try {
  const home = await fetchText(BASE + '/');
  const xrt = (home.headers.get('x-robots-tag') || '').toLowerCase();
  const problems = [];
  if (!home.text.includes('<meta name="robots" content="noindex')) problems.push('首页缺少 noindex meta');
  if (!xrt.includes('noindex')) problems.push('响应头缺少 X-Robots-Tag: noindex（Caddy 层）');

  let robots = null;
  try {
    robots = await fetchText(BASE + '/robots.txt');
  } catch {
    /* 下面按"取不到"报错 */
  }
  if (!robots || robots.status !== 200) problems.push('robots.txt 取不到');
  else if (!robots.text.includes(MARKER)) {
    problems.push('robots.txt 里找不到本站自己的规则（被 CDN 覆盖了？）');
  }

  console.log(`\n拒收录：X-Robots-Tag="${home.headers.get('x-robots-tag') || '（无）'}"  robots.txt=${robots?.status ?? '—'}`);
  if (problems.length) {
    failures.push('拒收录：' + problems.join('、'));
    for (const p of problems) console.log(`  ✗ ${p}`);
  } else {
    console.log('  ✓ 页内 meta + 响应头 + robots.txt 三层齐备');
  }
  if (robots?.text.includes('# END Cloudflare Managed Content')) {
    const sig = (robots.text.match(/Content-Signal:([^\n]*)/) || [])[1] || '';
    console.log(`  ⚠ CDN 注入了托管 robots.txt（Content-Signal:${sig.trim()}）—— 只是声明，不影响 noindex；`);
    console.log('    想把 search 也标成 no：CF 面板 → Security → Settings → AI Crawl Control / Content Signals');
  }
} catch (e) {
  failures.push('拒收录检查失败：' + e.message);
}

/* 旧网址 301 —— 两批历史包袱必须同时成立：① luogu → solutions（整棵子树
   搬家，含 7 个详情页）② P1303 / P1480 的大写文件名（更早的一次整理）。

   为什么单独查这一条：Caddy 的 `path` 匹配**大小写不敏感**，
   写成 `redir /luogu/P1303 /luogu/p1303/` 会把新的小写网址也一起重定向，
   形成 `/luogu/p1303/ → /luogu/p1303/` 的自环（实测踩过，页面直接打不开）。
   正确写法是大小写敏感的 `path_regexp`。所以这里两头都要查：
   旧网址必须 301 过去，新网址必须仍然是 200。

   ⚠️ 顺序陷阱：/luogu/P1303/ 同时命中「大写改小写」与「luogu→solutions」两条
   规则。若前缀规则排在前，会跳到 /solutions/P1303/ —— 一个大写的新网址，
   同样不存在。所以 Caddyfile 里那两条大写规则必须写在通用前缀规则之前，
   并且直接跳到最终地址（一步到位），下面的断言就是按那个顺序核对的。 */
try {
  const legacy = [
    // ② 大写 → 直接跳到最终的 /solutions/ 小写地址（一步到位，不做二连跳）
    ['/luogu/P1303', '/solutions/p1303/'],
    ['/luogu/P1303/', '/solutions/p1303/'],
    ['/luogu/P1480/', '/solutions/p1480/'],
    // ① luogu → solutions（整棵子树搬家，路径原样带过去）
    ['/luogu/', '/solutions/'],
    ['/luogu', '/solutions/'],
    ['/luogu/p1003/', '/solutions/p1003/'],
    ['/luogu/p2142/', '/solutions/p2142/'],
    ['/luogu/p5731/', '/solutions/p5731/'],
  ];
  const problems = [];
  for (const [from, to] of legacy) {
    const r = await fetch(BASE + from, { headers: { 'cache-control': 'no-cache' }, redirect: 'manual' });
    const loc = r.headers.get('location') || '';
    if (r.status !== 301 || !loc.endsWith(to)) problems.push(`${from} → ${r.status} ${loc || '(无 Location)'}`);
  }
  /* 大写旧网址的终点必须是**小写的新网址**：只查"301 了"会漏掉
     /luogu/P1303/ → /solutions/P1303/ 这种"跳到另一个不存在的地址"的错法 */
  for (const from of ['/luogu/P1303/', '/luogu/P1480/']) {
    let r = await fetch(BASE + from, { headers: { 'cache-control': 'no-cache' }, redirect: 'manual' });
    const chain = [];
    for (let i = 0; i < 3 && r.status >= 300 && r.status < 400; i++) {
      const loc = r.headers.get('location') || '';
      chain.push(loc.replace(BASE, ''));
      r = await fetch(loc.startsWith('http') ? loc : BASE + loc, {
        headers: { 'cache-control': 'no-cache' },
        redirect: 'manual',
      });
    }
    if (r.status !== 200) problems.push(`${from} 的跳转链 ${chain.join(' → ')} 终点是 HTTP ${r.status}`);
  }
  for (const u of ['/solutions/p1303/', '/solutions/p1480/']) {
    const r = await fetch(BASE + u, { headers: { 'cache-control': 'no-cache' }, redirect: 'manual' });
    if (r.status !== 200) problems.push(`${u} → ${r.status}（新网址被重定向规则误伤，自环？）`);
  }
  console.log(`\n旧网址 301：${problems.length ? '✗' : '✓'}`);
  if (problems.length) {
    failures.push('旧网址 301：' + problems.join('、'));
    for (const p of problems) console.log(`  ✗ ${p}`);
  } else {
    console.log('  ✓ /luogu/* 301 到 /solutions/*（含大写历史网址），新网址仍是 200');
  }
} catch (e) {
  failures.push('旧网址 301 检查失败：' + e.message);
}

/* 真实 404：请求一个不存在的路径，必须同时拿到 404 状态、自定义页面正文与回首页链接。
   2026-12 体检时 Caddy 源站与公网都返回 404，但正文是 0 字节（只直接打开了 /404.html 才有页面）。
   Caddyfile 需要用 handle_errors 把错误响应重写到 /404.html；这里把三条一起断言。 */
try {
  const missing = await fetchText(BASE + '/__not-found-check-' + Date.now() + '/');
  const problems = [];
  if (missing.status !== 404) problems.push(`状态是 HTTP ${missing.status}，期望 404`);
  if (!missing.text.includes('lost-ghost')) problems.push('404 响应里没有自定义错误页正文');
  if (!/href="\/"[^>]*>/.test(missing.text) && !missing.text.includes('href="/"')) {
    problems.push('404 页面缺少回首页链接');
  }
  console.log(`\n真实 404：HTTP ${missing.status}  ${(Buffer.byteLength(missing.text, 'utf8') / 1024).toFixed(1)} KB`);
  if (problems.length) {
    failures.push('真实 404：' + problems.join('、'));
    for (const p of problems) console.log(`  ✗ ${p}`);
  } else {
    console.log('  ✓ 状态码 404 + 自定义正文 + 回首页链接');
  }
} catch (e) {
  failures.push('真实 404 检查失败：' + e.message);
}

// 全新路径的 404 不能证明旧页面已经下架，必须检查曾经公开过的原网址。
const retired = [
  '/posts/placeholder-02/', '/posts/placeholder-03/', '/posts/typography-showcase/',
  '/essays/placeholder-01/', '/essays/placeholder-02/',
];
const retiredResults = await Promise.allSettled(retired.map((url) => fetchText(BASE + url)));
let removed = 0;
for (const [i, result] of retiredResults.entries()) {
  if (result.status === 'fulfilled' && result.value.status === 404 && result.value.text.includes('lost-ghost')) {
    removed++;
  } else {
    const reason = result.status === 'rejected' ? result.reason.message : 'HTTP ' + result.value.status;
    failures.push(`旧样稿 ${retired[i]} 未返回自定义 404（${reason}）`);
  }
}
console.log(`旧样稿下架：${removed}/${retired.length}`);

console.log('');
if (failures.length) {
  console.log(`→ ${failures.length} 项失败`);
  for (const f of failures) console.log(`  ✗ ${f}`);
  process.exit(1);
}
console.log('→ 线上全部页面与标记正确');
