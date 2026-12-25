// 运行时 UI 校验（真实浏览器）
//   用法: node scripts/verify-ui.mjs [baseUrl]
//
// 为什么需要它 —— 这是现有校验体系里唯一补不上的那块：
//   其余脚本全是**静态**检查（读构建产物），能证明"产物里有某个元素"，
//   但证明不了"点下去之后它在浏览器里真的变了"。实测踩过两次：
//     ① getImage 漏 await → <img> 连 src 都没有，构建全绿；
//     ② 大图 190–548KB、跨境链路约 100KB/s，切图要等 3–7 秒 ——
//        正文瞬间更新而旧图还在，看起来就是"点了没反应、主图不变"。
//   这两类问题静态检查都看不见，所以这里真的开一个无头浏览器、真的点一次。
//
// 覆盖五块：
//   ① 相册详情页：切图、显影切换
//   ② 首页票根带：自动缓慢滚动
//   ③ 题解列表页：平台分栏 / 搜索 / 排序 —— 筛选是纯 JS 行为，
//      静态检查最多只能证明"data-* 属性在 HTML 里"，证明不了
//      "点下去卡片真的变少了、顺序真的换了"
//   ④ 题解详情页：「查看原题 ↗」必须真的能点（可见、有面积、命中点就是它自己）
//   ⑤ 长目录：滚轮只滚动目录，桌面和手机点击后标题避开吸顶导航
//
// 用法与降级：找不到 Edge/Chrome 时**跳过并退出 0**（不阻塞部署），
// 找到就跑断言，失败退出 1。
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const BASE = (process.argv[2] || 'https://1ov3.me').replace(/\/$/, '');
const ALBUM = process.env.ALBUM_PATH || '/posts/daming-lake/';
const SOLUTIONS = process.env.SOLUTIONS_PATH || '/solutions/';
/** 抽查两个"链接来源不同"的题解页：洛谷是推导出来的，力扣是 frontmatter 里填的 */
const PROBLEM_PAGES = (process.env.PROBLEM_PAGES || '/solutions/p10449/,/solutions/lc78/').split(',');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const CANDIDATES = [
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/usr/bin/microsoft-edge',
];
const browser = CANDIDATES.find((p) => {
  try {
    return fs.existsSync(p);
  } catch {
    return false;
  }
});

if (!browser) {
  console.log('相册运行时校验：**跳过**（本机没找到 Edge/Chrome）');
  console.log('  想跑起来就装一个 Chromium 系浏览器；这是唯一能验证"点下去真的有反应"的检查。');
  process.exit(0);
}

const results = [];
const check = (label, ok, detail = '') => results.push({ label, ok, detail });

const PORT = 9500 + Math.floor(Math.random() * 300);
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'ov3-ui-'));
const child = spawn(
  browser,
  [
    '--headless=new',
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${TMP}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    '--disable-gpu',
    // 无头运行时页面可能被浏览器当成后台标签页：View Transition 会以
    // "Transition was aborted because of invalid state. Document hidden" 中止。
    // 这是浏览器对隐藏文档的正常行为，不是站点故障；关掉后台节流让标签保持可见。
    '--disable-background-timer-throttling',
    '--disable-backgrounding-occluded-windows',
    '--disable-renderer-backgrounding',
    '--window-size=1440,1000',
    'about:blank',
  ],
  { stdio: 'ignore' },
);

let ws = null;
try {
  let wsUrl = null;
  for (let i = 0; i < 80; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      const page = list.find((t) => t.type === 'page' && t.url === 'about:blank' && t.webSocketDebuggerUrl);
      if (page) {
        wsUrl = page.webSocketDebuggerUrl;
        break;
      }
    } catch {
      /* 还没起来 */
    }
    await sleep(300);
  }
  if (!wsUrl) throw new Error('拿不到 CDP 调试目标（浏览器启动失败？）');

  ws = new WebSocket(wsUrl);
  await new Promise((r) => ws.addEventListener('open', r));

  let seq = 0;
  const pending = new Map();
  const errors = [];
  ws.addEventListener('message', (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) {
      pending.get(m.id)(m);
      pending.delete(m.id);
    }
    if (m.method === 'Runtime.exceptionThrown') {
      const text = String(m.params?.exceptionDetails?.exception?.description || '异常');
      /* 隐藏文档触发的 View Transition 中止属于浏览器层行为（见上方启动参数）；
         只忽略这一条，其它异常仍然计入「页面无 JS 报错」。 */
      if (/Transition was aborted because of invalid state\.\s*Document hidden/.test(text)) return;
      errors.push(text.slice(0, 160));
    }
  });
  const send = (method, params = {}) =>
    new Promise((resolve) => {
      const id = ++seq;
      pending.set(id, resolve);
      ws.send(JSON.stringify({ id, method, params }));
    });
  const evalJs = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r.result?.exceptionDetails) throw new Error(String(r.result.exceptionDetails.exception?.description || '求值异常').slice(0, 200));
    return r.result?.result?.value;
  };
  const goto = async (url) => {
    const loaded = new Promise((resolve) => {
      const h = (ev) => {
        const m = JSON.parse(ev.data);
        if (m.method === 'Page.loadEventFired') {
          ws.removeEventListener('message', h);
          resolve();
        }
      };
      ws.addEventListener('message', h);
    });
    await send('Page.navigate', { url });
    await Promise.race([loaded, sleep(20000)]);
    await sleep(2500); // 等脚本初始化
  };

  await send('Runtime.enable');
  await send('Page.enable');

  /* ── ① 相册页：切图必须真的换图，而且要在可接受的时间内加载完 ── */
  await goto(BASE + ALBUM);
  const snap = `(() => {
    const p = document.querySelector('[data-photo]');
    const i = document.querySelector('[data-ink]');
    const st = document.querySelector('.viewer-stage');
    const op = (el) => el ? getComputedStyle(el).opacity : null;
    return {
      src: p ? p.getAttribute('src') : null,
      loaded: !!(p && p.naturalWidth),
      w: p ? p.naturalWidth : 0,
      title: document.querySelector('[data-scene-title]')?.textContent || '',
      index: document.querySelector('[data-index]')?.textContent || '',
      mode: st?.dataset.mode || '',
      photoOpacity: p ? op(p) : '',
      inkOpacity: i ? op(i) : '',
      inkSrc: i ? (i.getAttribute('src') || '') : '',
      strip: document.querySelectorAll('[data-goto]').length,
      boxW: p ? Math.round(p.getBoundingClientRect().width) : 0,
      boxH: p ? Math.round(p.getBoundingClientRect().height) : 0,
      natural: p ? p.naturalWidth + 'x' + p.naturalHeight : '',
    };
  })()`;

  const first = await evalJs(snap);
  check('相册页存在主图', !!first.src, String(first.src || '').slice(0, 60));
  check('首图已加载完成（naturalWidth > 0）', first.loaded, `naturalWidth=${first.w}`);
  check('胶片条张数 ≥ 2', first.strip >= 2, `${first.strip} 张`);
  check(
    '主图盒子贴合图片比例（不再被塞进横盒子留黑边）',
    (() => {
      const [nw, nh] = String(first.natural).split('x').map(Number);
      if (!nw || !nh || !first.boxW) return false;
      return Math.abs(first.boxW / first.boxH - nw / nh) < 0.05;
    })(),
    `盒子 ${first.boxW}×${first.boxH} / 图 ${first.natural}`,
  );

  // 点第 3 张，计时直到新图真的解码完成
  const t0 = Date.now();
  await evalJs(`document.querySelectorAll('[data-goto]')[2].click(); 'ok'`);
  let second = null;
  for (let i = 0; i < 40; i++) {
    await sleep(250);
    const s = await evalJs(snap);
    if (s.src !== first.src && s.loaded) {
      second = s;
      break;
    }
    if (!second) second = s;
  }
  const ms = Date.now() - t0;
  check('点胶片条后主图 src 变了', !!second && second.src !== first.src, `→ ${String(second?.src || '').slice(0, 60)}`);
  check('新图在 8 秒内加载完成', !!(second && second.src !== first.src && second.loaded), `实际 ${(ms / 1000).toFixed(1)}s`);
  check('切换后场景名跟着变', !!second && second.title !== first.title, `${first.title} → ${second?.title}`);
  check('切换后序号跟着变', !!second && second.index !== first.index, `${first.index} → ${second?.index}`);

  // 显影：照片淡出、插画淡入（同一时刻只有一层可见）
  await evalJs(`document.querySelector('[data-toggle]')?.click(); 'ok'`);
  await sleep(900);
  const ink = await evalJs(snap);
  check('按下显影后插画层可见', ink.mode === 'ink' && Number(ink.inkOpacity) > 0.5, `mode=${ink.mode} ink=${ink.inkOpacity}`);
  check('按下显影后照片层隐藏', Number(ink.photoOpacity) < 0.5, `photo=${ink.photoOpacity}`);

  /* 相册放大：首次打开必须是当前图/标题/编号；换图后地址栏片段同步；关掉再开仍一致。
     2026-12 体检：第一次打开弹窗时 img 没有 src、标题与序号为空（paint 只在 box.open 时写弹窗，
     而打开前它一直是关的），按下一张才显示第 4 张。这里盯住的就是这个回归。 */
  const lbSnap = `(() => {
    const d = document.querySelector('[data-lightbox]');
    const img = d ? d.querySelector('[data-lightbox-img]') : null;
    return d ? {
      open: d.open,
      src: img ? (img.getAttribute('src') || '') : '',
      title: (d.querySelector('[data-lightbox-title]')?.textContent || '').trim(),
      count: (d.querySelector('[data-lightbox-count]')?.textContent || '').trim(),
      hash: location.hash,
    } : null;
  })()`;
  await evalJs(`document.querySelector('[data-zoom]').click(); 'ok'`);
  await sleep(500);
  const lb1 = await evalJs(lbSnap);
  check('首次点放大：弹窗打开且有图', !!(lb1 && lb1.open && lb1.src), JSON.stringify(lb1));
  check('首次点放大：标题与编号已填充', !!(lb1 && lb1.title && /^\d\d \/ \d\d$/.test(lb1.count)), JSON.stringify(lb1));
  check('插画模式下放大显示的是插画', !!(lb1 && ink.inkSrc && lb1.src === ink.inkSrc), `lightbox=${String(lb1?.src).slice(-40)} ink=${String(ink.inkSrc).slice(-40)}`);
  await evalJs(`document.querySelector('[data-next]').click(); 'ok'`);
  await sleep(700);
  const lb2 = await evalJs(lbSnap);
  check('弹窗内换下一张：图片变化', !!(lb1 && lb2 && lb1.src !== lb2.src), `${String(lb1?.src).slice(-30)} → ${String(lb2?.src).slice(-30)}`);
  check('弹窗内换下一张：网址片段跟着改', !!(lb2 && /^#\d\d$/.test(lb2.hash) && lb2.count.startsWith(lb2.hash.slice(1))), `${lb2?.hash} / ${lb2?.count}`);
  await evalJs(`document.querySelector('[data-lightbox] [data-close]').click(); 'ok'`);
  await sleep(300);
  await evalJs(`document.querySelector('[data-zoom]').click(); 'ok'`);
  await sleep(400);
  const lb3 = await evalJs(lbSnap);
  check('关闭后再打开：仍是当前图与编号', !!(lb3 && lb3.open && lb3.src === lb2.src && lb3.count === lb2.count && lb3.title === lb2.title), JSON.stringify(lb3));
  await evalJs(`document.querySelector('[data-lightbox] [data-close]').click(); 'ok'`);
  await sleep(200);

  /* ── ② 首页票根带：自动滚动必须真的在滚 ── */
  await goto(BASE + '/');
  const rail = await evalJs(`(() => {
    const v = document.querySelector('[data-rail-viewport]');
    const items = document.querySelectorAll('.rail-item');
    return v ? { left: Math.round(v.scrollLeft), items: items.length, w: Math.round(v.scrollWidth), vw: Math.round(v.clientWidth), auto: document.querySelector('[data-rail]')?.dataset.railAuto } : null;
  })()`);
  check('首页票根带存在', !!rail, rail ? `${rail.items} 张` : '没找到');
  if (rail) {
    check('票根带里有内容（≥2 张）', rail.items >= 2, `${rail.items} 张`);
    check('票根带可横向滚动（内容宽 > 视口宽）', rail.w > rail.vw, `内容 ${rail.w} / 视口 ${rail.vw}`);
    await sleep(3000);
    const after = await evalJs(`Math.round(document.querySelector('[data-rail-viewport]').scrollLeft)`);
    check('空闲时会自动缓慢滚动', after > rail.left, `scrollLeft ${rail.left} → ${after}（3 秒）`);
  }

  /* ── ③ 题解列表页：平台分栏 / 搜索 / 排序必须真的改变列表 ──
     这一段的价值在于它验证的是"数据属性与 JS 对得上"：
     SSR 输出的 data-* 只要写错一个前缀（实测踩过：写成 platform 而不是
     data-platform，DOM 上就是一个裸属性），静态检查可能仍然全绿，
     而这里的数字会立刻对不上 —— 卡片一张都不会被筛掉。 */
  await goto(BASE + SOLUTIONS);

  /* ⚠️ 顺序必须看**真实排版位置**，不能看 querySelectorAll 的先后：
     排序是用 grid 的 `order` 做的，不移动 DOM 节点 —— DOM 顺序始终不变，
     拿 DOM 顺序判断会得出"排序没生效"的假结论（第一版就是这么写的，
     两条断言全红）。这里按 getBoundingClientRect 的 (top, left) 排出真实的
     视觉顺序，顺便也验证了 order 真的被浏览器应用到了布局上。 */
  const listSnap = `(() => {
    const wrap = document.querySelector('[data-solutions]');
    const cards = wrap ? [...wrap.querySelectorAll('.card')] : [];
    const boxes = [];
    for (const c of cards) {
      const host = c.closest('div[data-reveal]') || c;
      if (host.hidden || getComputedStyle(host).display === 'none') continue;
      const r = host.getBoundingClientRect();
      boxes.push({ href: c.getAttribute('href'), top: Math.round(r.top), left: Math.round(r.left) });
    }
    boxes.sort((a, b) => a.top - b.top || a.left - b.left);
    return {
      total: cards.length,
      visible: boxes.length,
      firstHref: boxes[0] ? boxes[0].href : null,
      visual: boxes.map((b) => String(b.href).replace('/solutions/', '')).join(' '),
      /* 逻辑顺序：按 grid order 排。视觉 rect 会被 [data-reveal] 的 translateY(20px)
         影响（未进入视口的卡片还没 is-in），不适合用来比较历史恢复前后的顺序。 */
      ordered: (() => {
        if (!wrap) return '';
        return [...wrap.querySelectorAll('.card')]
          .map((c) => {
            const host = c.closest('div[data-reveal]') || c;
            return { href: c.getAttribute('href'), hidden: host.hidden || getComputedStyle(host).display === 'none', order: Number(host.style.order || 0) };
          })
          .filter((x) => !x.hidden)
          .sort((a, b) => a.order - b.order)
          .map((x) => String(x.href).replace('/solutions/', ''))
          .join(' ');
      })(),
      count: document.querySelector('[data-solutions-count]')?.textContent || '',
      emptyShown: !document.querySelector('[data-solutions-empty]')?.hidden,
      tabs: [...document.querySelectorAll('[data-sol-platform]')].map((b) => b.getAttribute('data-sol-platform')),
      url: location.search,
    };
  })()`;

  const base = await evalJs(listSnap);
  check('题解列表有卡片', base.total >= 2, `${base.total} 张`);
  check('默认全部显示', base.visible === base.total, `${base.visible}/${base.total}`);
  check('平台分栏含「全部」与各平台', base.tabs.includes('all') && base.tabs.length >= 2, base.tabs.join('/'));
  check('计数 HUD 与卡片数一致', base.count === String(base.total).padStart(2, '0'), `HUD「${base.count}」/ 卡片 ${base.total}`);

  if (base.total >= 2) {
    /* 切到「力扣」：可见数必须等于该平台真实条数 —— 不能只断言"变少了"，
       那样少筛掉一张也会通过。这里用分栏上的计数当期望值。 */
    const leet = await evalJs(`(() => {
      const btn = [...document.querySelectorAll('[data-sol-platform]')].find((b) => b.dataset.solPlatform === 'leetcode');
      if (!btn) return null;
      const want = Number((btn.querySelector('em')?.textContent || '').trim());
      btn.click();
      return { want };
    })()`);
    if (!leet) {
      check('存在力扣分栏（用于验证筛选真的生效）', false, '页面里没有 data-sol-platform=leetcode 的按钮');
    } else {
      await sleep(600);
      const after = await evalJs(listSnap);
      check(
        '点「力扣」后只剩力扣的题解',
        after.visible === leet.want && after.visible < base.total,
        `可见 ${after.visible} / 分栏计数 ${leet.want}（全部 ${base.total}）`,
      );
      check('筛选状态写进了地址栏', /p=leetcode/.test(after.url), after.url || '（空）');
      check('切换平台后卡片仍可见（不是藏在 opacity:0 里）', after.visible > 0, `${after.visible} 张`);
      // 复位
      await evalJs(`[...document.querySelectorAll('[data-sol-platform]')].find((b) => b.dataset.solPlatform === 'all').click(); 'ok'`);
      await sleep(500);
      const back = await evalJs(listSnap);
      check('点回「全部」后恢复完整列表', back.visible === base.total, `${back.visible}/${base.total}`);
    }

    /* 搜索：用一个只有个别题解才会命中的词，断言可见数下降且确实命中 */
    const q = await evalJs(`(() => {
      const el = document.getElementById('sol-q');
      if (!el) return null;
      el.value = '高精度';
      el.dispatchEvent(new Event('input', { bubbles: true }));
      return 'ok';
    })()`);
    if (!q) {
      check('存在搜索框（用于验证搜索真的生效）', false, '页面里没有 #sol-q');
    } else {
      await sleep(600);
      const searched = await evalJs(listSnap);
      check(
        '搜索「高精度」后只剩命中的题解',
        searched.visible > 0 && searched.visible < base.total,
        `可见 ${searched.visible} / 全部 ${base.total}`,
      );
      check('搜索状态写进了地址栏', /q=/.test(searched.url), searched.url || '（空）');

      // 搜一个一定命中不到的词：必须显示空状态提示，而不是留一片空白
      await evalJs(`(() => { const el = document.getElementById('sol-q'); el.value = 'zzzz-no-such-problem'; el.dispatchEvent(new Event('input', { bubbles: true })); return 'ok'; })()`);
      await sleep(600);
      const none = await evalJs(listSnap);
      check('搜不到时显示空状态提示', none.visible === 0 && none.emptyShown, `可见 ${none.visible} / 提示 ${none.emptyShown}`);
      check('搜不到时计数归零', none.count === '00', `HUD「${none.count}」`);
      await evalJs(`(() => { const el = document.getElementById('sol-q'); el.value = ''; el.dispatchEvent(new Event('input', { bubbles: true })); return 'ok'; })()`);
      await sleep(500);
    }

    /* 排序：题号排序必须换掉首张卡片 —— 判据是**排版上的第一张**换人了
       （看 DOM 顺序永远不变，因为排序只写 order、不移动节点） */
    const sortRes = await evalJs(`(async () => {
      const sel = document.getElementById('sol-sort');
      if (!sel) return null;
      const pick = () => {
        const wrap = document.querySelector('[data-solutions]');
        const boxes = [];
        for (const c of wrap.querySelectorAll('.card')) {
          const host = c.closest('div[data-reveal]') || c;
          if (host.hidden || getComputedStyle(host).display === 'none') continue;
          const r = host.getBoundingClientRect();
          boxes.push({ href: c.getAttribute('href'), top: Math.round(r.top), left: Math.round(r.left) });
        }
        boxes.sort((a, b) => a.top - b.top || a.left - b.left);
        return boxes.map((b) => b.href);
      };
      const before = pick();
      sel.value = 'num-asc';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 400));
      const after = pick();
      return { before: before[0], after: after[0], order: after.map((h) => String(h).replace('/solutions/', '')).join(' '), url: location.search };
    })()`);
    if (!sortRes) {
      check('存在排序选择（用于验证排序真的生效）', false, '页面里没有 #sol-sort');
    } else {
      check(
        '切到「题号 ↑」后第一张卡片换人',
        !!sortRes.after && sortRes.after !== sortRes.before,
        `${String(sortRes.before).replace('/solutions/', '')} → ${String(sortRes.after).replace('/solutions/', '')}`,
      );
      check('排序状态写进了地址栏', /sort=num-asc/.test(sortRes.url), sortRes.url || '（空）');
      /* 题号排序必须**先按平台分组**：排完之后首张应该是洛谷（P 开头的题号最小），
         而不是把力扣的 78 混在洛谷的 P1003 前面 */
      check(
        '题号排序按平台分组（首张是洛谷而不是力扣）',
        !/^\/solutions\/lc/.test(String(sortRes.after)),
        `首张 ${String(sortRes.after)}；整页顺序 ${sortRes.order}`,
      );
      check(
        '题号 ↑ 的第一张是最小题号 P1003',
        /\/solutions\/p1003\/$/.test(String(sortRes.after)),
        String(sortRes.after),
      );

      /* 题号 ↓：没有编号的题解（牛客《矩阵的最小路径和》min-path-sum）必须排在
         牛客分组末尾，而不是因为 MAX_SAFE_INTEGER 冒到最前（2026-12 体检抓到）。 */
      await evalJs(`(() => { const s = document.getElementById('sol-sort'); s.value = 'num-desc'; s.dispatchEvent(new Event('change', { bubbles: true })); return 'ok'; })()`);
      await sleep(400);
      const desc = await evalJs(`(() => {
        const wrap = document.querySelector('[data-solutions]');
        if (!wrap) return null;
        const arr = [...wrap.querySelectorAll('.card')]
          .map((c) => {
            const host = c.closest('div[data-reveal]') || c;
            return { href: c.getAttribute('href'), platform: host.dataset.platform, hidden: host.hidden || getComputedStyle(host).display === 'none', order: Number(host.style.order || 0) };
          })
          .filter((x) => !x.hidden)
          .sort((a, b) => a.order - b.order);
        const nc = arr.filter((x) => x.platform === 'nowcoder').map((x) => x.href);
        return { nc };
      })()`);
      check(
        '题号 ↓ 时无编号题解排在牛客分组末尾',
        !!(desc && desc.nc.length >= 2 && /min-path-sum\/$/.test(desc.nc[desc.nc.length - 1]) && !/min-path-sum\/$/.test(desc.nc[0])),
        desc ? `牛客组首张 ${desc.nc[0]} / 末张 ${desc.nc[desc.nc.length - 1]}` : '取不到列表',
      );
    }
  }

  /* 带筛选参数直接打开：必须在**首次渲染后立刻**就是筛好的状态
     （刷新页面后筛选丢失/闪一下全量列表，是最常见的实现漏项） */
  await goto(BASE + SOLUTIONS + '?p=leetcode');
  const deep = await evalJs(listSnap);
  check(
    '带 ?p= 打开时直接呈现筛选结果',
    deep.visible > 0 && deep.visible < deep.total && /p=leetcode/.test(deep.url),
    `可见 ${deep.visible} / 全部 ${deep.total}`,
  );
  const active = await evalJs(
    `[...document.querySelectorAll('[data-sol-platform]')].filter((b) => b.getAttribute('aria-pressed') === 'true').map((b) => b.dataset.solPlatform).join(',')`,
  );
  check('带 ?p= 打开时对应分栏是选中态', active === 'leetcode', `aria-pressed=true: ${active || '（无）'}`);

  /* 筛选 + 浏览器历史：搜索 / 切平台 / 排序之后点进详情，再后退必须回到同一个筛选结果。
     2026-12 体检复现：motion.js 的 syncUrl 用 replaceState(null, …) 把 Astro 的
     history.state 覆盖成 null，后退时地址栏回到列表、正文却仍停在文章页。 */
  await goto(BASE + SOLUTIONS);
  const historyCases = [
    {
      name: '搜索',
      marker: 'q=p1774',
      apply: `(() => { const el = document.getElementById('sol-q'); el.value = 'P1774'; el.dispatchEvent(new Event('input', { bubbles: true })); return 'ok'; })()`,
    },
    {
      name: '切平台',
      marker: 'p=leetcode',
      apply: `(() => { document.querySelector('[data-sol-platform="leetcode"]').click(); return 'ok'; })()`,
    },
    {
      name: '排序',
      marker: 'sort=num-asc',
      apply: `(() => { const s = document.getElementById('sol-sort'); s.value = 'num-asc'; s.dispatchEvent(new Event('change', { bubbles: true })); return 'ok'; })()`,
    },
  ];
  for (const hc of historyCases) {
    // 每个场景都从干净的列表开始，避免上一个场景的筛选残留
    await goto(BASE + SOLUTIONS);
    await evalJs(hc.apply);
    await sleep(500);
    const before = await evalJs(listSnap);
    const href = await evalJs(`(() => {
      const wrap = document.querySelector('[data-solutions]');
      if (!wrap) return null;
      for (const c of wrap.querySelectorAll('.card')) {
        const host = c.closest('div[data-reveal]') || c;
        if (host.hidden || getComputedStyle(host).display === 'none') continue;
        return c.getAttribute('href');
      }
      return null;
    })()`);
    if (!href || !/^\/solutions\/[^/]+\/$/.test(href)) {
      check(`${hc.name}后进入详情再后退：找到可点的卡片`, false, String(href));
      continue;
    }
    await evalJs(`document.querySelector('[data-solutions] .card[href="${href}"]').click(); 'ok'`);
    let detailPath = '';
    for (let i = 0; i < 40; i++) {
      await sleep(250);
      detailPath = await evalJs('location.pathname');
      if (detailPath === href) break;
    }
    check(`${hc.name}后进入详情再后退：${hc.name}结果里能进详情`, detailPath === href, `${detailPath} / 期望 ${href}`);
    await evalJs(`history.back(); 'ok'`);
    let restored = false;
    for (let i = 0; i < 60; i++) {
      await sleep(250);
      const state = await evalJs(`({ path: location.pathname, hasList: !!document.querySelector('[data-solutions]') })`);
      if (state.path === '/solutions/' && state.hasList) { restored = true; break; }
    }
    await sleep(600);
    const after = await evalJs(listSnap);
    check(`${hc.name}后后退：回到列表页`, restored, `path=${await evalJs('location.pathname')}`);
    check(
      `${hc.name}后后退：筛选状态与结果都恢复`,
      restored && after.visible === before.visible && after.ordered === before.ordered && after.url.includes(hc.marker),
      `前 ${before.visible} 张 / 后 ${after.visible} 张；URL「${after.url}」；顺序前「${before.ordered.slice(0, 70)}」后「${after.ordered.slice(0, 70)}」`,
    );
  }

  /* ── ④ 题解详情页：「查看原题 ↗」必须真的能点 ──
     静态检查能证明"HTML 里有这个链接、域名对"，但证明不了**它看得见、点得到**：
     被别的元素盖住、宽度塌成 0、滚出可视区、被 CSS 隐藏 —— 这些在产物里都看不出来。
     这里量它的盒子面积，再用 elementFromPoint 在它中心点做一次命中测试
     （命中的必须是它自己或它的子元素，否则就是"看得见但点不到"）。 */
  for (const p of PROBLEM_PAGES) {
    await goto(BASE + p);
    const info = await evalJs(`(() => {
      const a = document.querySelector('[data-problem-link]');
      if (!a) return { missing: true };
      const r = a.getBoundingClientRect();
      const cs = getComputedStyle(a);
      const cx = Math.round(r.left + r.width / 2);
      const cy = Math.round(r.top + r.height / 2);
      const hit = document.elementFromPoint(cx, cy);
      return {
        href: a.getAttribute('href') || '',
        target: a.getAttribute('target') || '',
        rel: a.getAttribute('rel') || '',
        text: (a.textContent || '').trim(),
        w: Math.round(r.width),
        h: Math.round(r.height),
        display: cs.display,
        visibility: cs.visibility,
        opacity: cs.opacity,
        top: Math.round(r.top),
        hitSelf: !!hit && (hit === a || a.contains(hit)),
        hitTag: hit ? hit.tagName + (hit.className ? '.' + String(hit.className).split(' ')[0] : '') : '(无)',
      };
    })()`);
    const label = p.replace('/solutions/', '').replace(/\//g, '');
    if (info.missing) {
      check(`${label}：题解页有「查看原题」链接`, false, '页面上没有 [data-problem-link]');
      continue;
    }
    check(`${label}：原题链接可见且有面积`, info.w > 40 && info.h >= 12 && info.display !== 'none' && info.visibility !== 'hidden' && Number(info.opacity) > 0.5, `${info.w}×${info.h} display=${info.display}`);
    check(`${label}：原题链接在视口内`, info.top >= 0 && info.top < 1000, `top=${info.top}`);
    check(`${label}：中心点命中的就是链接本身（没有被盖住）`, info.hitSelf, `命中 ${info.hitTag}`);
    check(`${label}：链接是 https 外链且新窗口打开`, /^https:\/\//.test(info.href) && info.target === '_blank' && /noopener/.test(info.rel), `${info.href} target=${info.target}`);
  }

  // LC34 的目录足够长。向真实坐标发送滚轮，才能检出 Lenis 接管了目录滚动。
  for (const width of [1366, 390]) {
    await send('Emulation.setDeviceMetricsOverride', {
      width, height: 800, deviceScaleFactor: 1, mobile: width === 390,
    });
    await goto(BASE + '/solutions/lc34/?toc=' + width);
    // 扩展或首次启动页可能抢走焦点，后台标签无法可靠地接收滚轮。
    await send('Page.bringToFront');
    await evalJs('document.fonts.ready.then(() => true)');
    if (width === 1366) {
      await evalJs('window.scrollTo({ top: 950, behavior: "instant" })');
      await sleep(400);
      const before = await evalJs(`(() => {
        const toc = document.querySelector('.toc');
        const r = toc.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + 120, page: scrollY, top: toc.scrollTop };
      })()`);
      const point = { x: before.x, y: before.y };
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...point });
      await send('Input.dispatchMouseEvent', { type: 'mouseWheel', ...point, deltaX: 0, deltaY: 240 });
      await sleep(800);
      const after = await evalJs("({ page: scrollY, top: document.querySelector('.toc').scrollTop })");
      check('长目录独立滚动，正文保持原位',
        after.top > before.top && Math.abs(after.page - before.page) < 2,
        JSON.stringify({ before, after }));
    }
    await evalJs(`document.querySelector('.toc a[href="#思路"]').click()`);
    await sleep(1800);
    const pos = await evalJs(`(() => {
      const r = document.getElementById('思路').getBoundingClientRect();
      return { hash: decodeURIComponent(location.hash), top: r.top, bottom: r.bottom,
        nav: document.querySelector('.nav').getBoundingClientRect().bottom };
    })()`);
    check(`${width}px 目录跳转后标题完整可见`,
      pos.hash === '#思路' && pos.top >= pos.nav && pos.bottom <= 800, JSON.stringify(pos));
  }
  check('页面无 JS 报错', errors.length === 0, errors.join(' | '));
} catch (e) {
  check('运行时校验执行完成', false, e.message);
} finally {
  try {
    ws?.close();
  } catch {
    /* 忽略 */
  }
  child.kill();
  await sleep(400);
  fs.rmSync(TMP, { recursive: true, force: true });
}

console.log(`运行时 UI 校验（${path.basename(browser)}，真实浏览器）\n`);
for (const r of results) console.log(`  ${r.ok ? '✓' : '✗'} ${r.label}${r.ok || !r.detail ? '' : '   → ' + r.detail}`);
const failed = results.filter((r) => !r.ok);
console.log(`\n── ${results.length - failed.length}/${results.length} 项通过 ──`);
if (failed.length) {
  console.log(`\n→ ${failed.length} 项运行时契约未满足`);
  process.exit(1);
}
console.log('\n→ 相册切图、首页票根带、题解筛选、原题链接和目录交互通过浏览器验证');
