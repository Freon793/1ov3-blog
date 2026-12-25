// 后台接口校验 —— 起一个临时实例，真的打一遍接口
//   用法: node scripts/verify-admin.mjs
//
// 为什么需要它：
//   后台是唯一会**写文件**的入口（内容 Markdown + site.json）。此前
//   /api/settings 是把请求体原样覆盖 site.json，导航 href 能被随手改坏：
//   构建不报错、页面都在，只有点进去才 404。这类问题的特征就是
//   "静态校验看不见"，所以必须真的发请求验证。
//
// 做法：用 ADMIN_CONFIG 指向临时凭据文件，在临时端口起 admin/server.mjs，
//   登录后逐项验证 —— 允许的文案能改、结构字段一律被拒、
//   集合列表与内容目录一致、删掉的功能确实不存在。
//   结束时杀掉进程并还原 site.json（备份就在旁边）。
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import os from 'node:os';
import net from 'node:net';
import { spawn } from 'node:child_process';

const ROOT = path.resolve(import.meta.dirname, '..');
const SITE_FILE = path.join(ROOT, 'src', 'data', 'site.json');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'ov3-admin-'));
const CONFIG = path.join(TMP, 'admin.json');
const OUT = path.join(TMP, 'out');

// 端口一律让系统分配，不要自己随机挑 4xxx 段：
// 本机的 QQ(4301/4310/4709)、WPS(wpscloudsvr) 等程序常年占着这一段，
// 撞上时后台服务绑不上端口，而"服务已就绪"的探测会打到对方的本地 HTTP 服务上
// 拿到 200 —— 于是"构建失败必须报错"的用例被误判为成功
// （历史上这个检查偶发失败的真正原因）。
const freePort = () =>
  new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const p = srv.address().port;
      srv.close(() => resolve(p));
    });
  });

const PORT = await freePort();
const PW = 'verify-admin-password';

const hash = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
fs.writeFileSync(CONFIG, JSON.stringify({ passwordHash: hash(PW), secret: 'x'.repeat(64) }), { mode: 0o600 });

const results = [];
const check = (label, ok, detail = '') => results.push({ label, ok, detail });

const siteBefore = fs.readFileSync(SITE_FILE);
let cookie = '';

async function req(method, p, body) {
  const res = await fetch(`http://127.0.0.1:${PORT}${p}`, {
    method,
    headers: {
      ...(body ? { 'content-type': 'application/json' } : {}),
      ...(cookie ? { cookie } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const ct = res.headers.get('content-type') || '';
  const payload = ct.includes('json') ? await res.json() : await res.text();
  return { status: res.status, payload, contentType: ct };
}

/* ── 起服务 ── */
const child = spawn(process.execPath, [path.join('admin', 'server.mjs')], {
  cwd: ROOT,
  env: { ...process.env, PORT: String(PORT), ADMIN_CONFIG: CONFIG, SITE_OUT: OUT, LANG: 'C' },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let serverLog = '';
child.stdout.on('data', (d) => (serverLog += d));
child.stderr.on('data', (d) => (serverLog += d));

function cleanup() {
  try {
    child.kill();
  } catch {
    /* 忽略 */
  }
  fs.writeFileSync(SITE_FILE, siteBefore); // 还原 site.json（无论测试是否通过）
  const bak = SITE_FILE + '.bak';
  if (!fs.existsSync(bak) || fs.readFileSync(bak).equals(siteBefore)) fs.rmSync(bak, { force: true });
  // 相册素材测试用的临时目录
  fs.rmSync(path.join(ROOT, 'src', 'assets', 'photos', 'verify-tmp'), { recursive: true, force: true });
  fs.rmSync(TMP, { recursive: true, force: true });
}

const waitForPort = async () => {
  for (let i = 0; i < 100; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${PORT}/api/session`);
      // 除了 200，还要求确实是 JSON 接口：万一端口被别的本地服务占了，
      // 对方多半回一个 HTML 页面，不能把它当成"后台已就绪"
      const ct = r.headers.get('content-type') || '';
      if (r.status === 200 && ct.includes('json')) return true;
    } catch {
      /* 还没起来 */
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  return false;
};

try {
  if (!(await waitForPort())) throw new Error('后台服务未能在 10 秒内启动\n' + serverLog);

  /* ── 登录 ── */
  const bad = await req('POST', '/api/login', { password: 'wrong-password' });
  check('错误密码被拒绝', bad.status === 401, `HTTP ${bad.status}`);

  const login = await fetch(`http://127.0.0.1:${PORT}/api/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ password: PW }),
  });
  cookie = (login.headers.get('set-cookie') || '').split(';')[0];
  check('正确密码可登录', login.status === 200 && cookie.startsWith('sid='), `HTTP ${login.status}`);

  const noAuth = await fetch(`http://127.0.0.1:${PORT}/api/entries`);
  check('未登录读内容被拒', noAuth.status === 401, `HTTP ${noAuth.status}`);

  /* ── 集合列表必须与 src/content/ 下的目录一致 ── */
  const collections = fs
    .readdirSync(path.join(ROOT, 'src', 'content'), { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => e.name);
  const entries = await req('GET', '/api/entries');
  const keys = Object.keys(entries.payload || {});
  check(
    '后台集合 = 内容目录',
    keys.slice().sort().join() === collections.slice().sort().join(),
    `后台 [${keys.join(', ')}] / 目录 [${collections.join(', ')}]`,
  );
  check('题解能在后台读到', Array.isArray(entries.payload?.solutions) && entries.payload.solutions.length > 0,
    `solutions ${entries.payload?.solutions?.length ?? 0} 条`);
  check('已删除的 projects 不再出现', !keys.includes('projects') && !keys.includes('images'));

  /* ── 结构性字段必须被拒绝 ── */
  const lockedCases = [
    ['改导航', { nav: [{ href: '/nope/', label: 'NOPE', title: '不存在' }] }],
    ['改页脚链接', { 'footer.links': [{ text: 'X', href: '/nope/' }] }],
    ['改社交链接', { social: [{ name: 'X', url: 'https://example.com' }] }],
    ['凭空造分类', { 'sections.projects.homeTitle': '项目' }],
    ['动效开关塞字符串', { 'effects.splash': 'yes' }],
    ['超长文本', { 'hero.lede': 'x'.repeat(500) }],
  ];
  for (const [label, patch] of lockedCases) {
    const r = await req('POST', '/api/settings', patch);
    check(`拒绝：${label}`, r.status === 400, `HTTP ${r.status}`);
  }

  const stillSame = fs.readFileSync(SITE_FILE).equals(siteBefore);
  check('被拒绝的请求没有写盘', stillSame);

  /* ── 白名单字段应当能改，且只改这一处 ── */
  const before = JSON.parse(siteBefore.toString('utf8'));
  const r1 = await req('POST', '/api/settings', {
    'hero.lede': '【校验用】这一句应能被后台改掉',
    'effects.splash': !before.effects.splash,
  });
  check('允许的文案可以保存', r1.status === 200, `HTTP ${r1.status} ${JSON.stringify(r1.payload)}`);
  const after = JSON.parse(fs.readFileSync(SITE_FILE, 'utf8'));
  check('文案确实写入了', after.hero.lede === '【校验用】这一句应能被后台改掉');
  check('动效开关确实写入了（布尔）', after.effects.splash === !before.effects.splash);
  check('导航未被殃及', JSON.stringify(after.nav) === JSON.stringify(before.nav));
  check('页脚链接未被殃及', JSON.stringify(after.footer.links) === JSON.stringify(before.footer.links));
  check('分类集合未被殃及', Object.keys(after.sections).join() === Object.keys(before.sections).join());
  check('保存时留了旧版备份', fs.existsSync(SITE_FILE + '.bak'));

  /* ── 内容读写往返（solutions） ── */
  const tmpId = '__verify-tmp';
  const written = await req('POST', '/api/entry', {
    c: 'solutions',
    id: tmpId,
    data: {
      title: '校验用题解',
      date: '2026-01-01',
      tags: ['校验'],
      platform: 'leetcode',
      problem: '0000',
      difficulty: '入门',
      link: 'https://leetcode.cn/problems/verify-tmp/',
    },
    body: '## 校验\n\n正文 $a+b$。\n',
  });
  check('能写入题解 markdown', written.status === 200, `HTTP ${written.status}`);
  const readBack = await req('GET', `/api/entry?c=solutions&id=${tmpId}`);
  check(
    '题解 frontmatter 往返正确（含 platform / link）',
    readBack.payload?.data?.platform === 'leetcode' &&
      readBack.payload?.data?.link === 'https://leetcode.cn/problems/verify-tmp/' &&
      readBack.payload?.data?.problem === '0000' &&
      readBack.payload?.data?.difficulty === '入门',
    JSON.stringify(readBack.payload?.data),
  );
  const del = await req('DELETE', `/api/entry?c=solutions&id=${tmpId}`);
  check('能删除题解', del.status === 200 && !fs.existsSync(path.join(ROOT, 'src', 'content', 'solutions', tmpId + '.md')));

  /* ── 路径穿越 ── */
  const escape = await req('GET', '/api/entry?c=solutions&id=' + encodeURIComponent('../../admin/server'));
  check('阻止路径穿越', escape.status !== 200 || !String(escape.payload).includes('express'), `HTTP ${escape.status}`);

  /* ── 已删除的功能与只读配置 ── */
  const images = await req('GET', '/api/images');
  check('图片列表接口已移除', images.status === 404 && images.contentType.includes('json'), `HTTP ${images.status} ${images.contentType}`);
  const deployCfg = await req('GET', '/api/deploy-config');
  check('后台不再提供改 Cloudflare 配置的接口', deployCfg.status === 404, `HTTP ${deployCfg.status}`);
  const status = await req('GET', '/api/deploy-status');
  const statusText = JSON.stringify(status.payload);
  check(
    '发布状态只读且不含 Token',
    status.status === 200 && !/cfToken|cfZoneId|cfut_/.test(statusText),
    statusText.slice(0, 120),
  );
  const unknown = await req('GET', '/api/nope');
  check('未知接口返回 JSON 404（不再回落到后台页面）', unknown.status === 404 && unknown.contentType.includes('json'));

  /* ── 相册素材：上传 / 列举 / 读取 / 删除 ──
     这是"用户能自己在后台改照片"的核心链路，必须真跑一遍。 */
  const albumName = 'verify-tmp'; // 注意：相册名会被 slug 化，下划线会被去掉
  const albumDir = path.join(ROOT, 'src', 'assets', 'photos', albumName);

  const emptyList = await req('GET', `/api/assets?album=${albumName}`);
  check('空相册返回空列表而不是报错', emptyList.status === 200 && Array.isArray(emptyList.payload?.files) && emptyList.payload.files.length === 0);

  // 假图片字节：服务端不校验 magic bytes（只看扩展名），尺寸读不到会退化为 null
  const fake = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex').toString('binary');
  const form = new FormData();
  form.append('album', albumName);
  form.append('name', '01-verify');
  form.append('file', new Blob([fake], { type: 'image/png' }), 'shot.png');
  const up = await fetch(`http://127.0.0.1:${PORT}/api/asset`, { method: 'POST', headers: { cookie }, body: form });
  const upBody = await up.json();
  check('能上传照片到相册目录', up.status === 200 && fs.existsSync(path.join(albumDir, '01-verify.png')), JSON.stringify(upBody).slice(0, 120));

  const list2 = await req('GET', `/api/assets?album=${albumName}`);
  const f0 = list2.payload?.files?.[0];
  check('列举结果带角色与场景键', f0?.role === 'photo' && f0?.key === 'verify' && f0?.n === '01', JSON.stringify(f0));
  check('列举结果带访问 URL', typeof f0?.url === 'string' && f0.url.startsWith('/api/asset/raw'), String(f0?.url));

  const raw = await fetch(`http://127.0.0.1:${PORT}${f0.url}`, { headers: { cookie } });
  check('能读回图片字节', raw.status === 200 && (raw.headers.get('content-type') || '').includes('png'), `HTTP ${raw.status}`);

  // 同名不同扩展：再传一次 .webp，旧文件必须被替换掉（一个槽只留一个文件）
  const form2 = new FormData();
  form2.append('album', albumName);
  form2.append('name', '01-verify');
  form2.append('file', new Blob([fake], { type: 'image/webp' }), 'shot.webp');
  await fetch(`http://127.0.0.1:${PORT}/api/asset`, { method: 'POST', headers: { cookie }, body: form2 });
  const afterSwap = fs.readdirSync(albumDir);
  check('同槽换图会替换旧文件', afterSwap.length === 1 && afterSwap[0] === '01-verify.webp', afterSwap.join(', '));

  const badBase = new FormData();
  badBase.append('album', albumName);
  badBase.append('name', 'nope'); // 不符合 <nn>-<key>
  badBase.append('file', new Blob([fake], { type: 'image/png' }), 'x.png');
  const badRes = await fetch(`http://127.0.0.1:${PORT}/api/asset`, { method: 'POST', headers: { cookie }, body: badBase });
  check('拒绝不符合约定的文件名', badRes.status === 500, `HTTP ${badRes.status}`);

  const escapeAlbum = await req('GET', '/api/assets?album=' + encodeURIComponent('../../etc'));
  check('相册名不能越界（slug 化后落在 assets 目录内）', escapeAlbum.status === 200 && !String(escapeAlbum.payload?.album || '').includes('..'), String(escapeAlbum.payload?.album));

  const noAuthAsset = await fetch(`http://127.0.0.1:${PORT}/api/assets?album=${albumName}`);
  check('素材接口需要登录', noAuthAsset.status === 401, `HTTP ${noAuthAsset.status}`);

  const delAsset = await req('DELETE', `/api/asset?album=${albumName}&file=01-verify.webp`);
  check('能删除相册里的图', delAsset.status === 200 && !fs.existsSync(path.join(albumDir, '01-verify.webp')));

  /* ── 已上线的相册素材可读（真实数据） ── */
  const realAlbum = await req('GET', '/api/assets?album=daming-lake');
  const realFiles = realAlbum.payload?.files || [];
  const roles = new Set(realFiles.map((f) => f.role));
  check(
    '已导入的相册能被后台识别（照片/插画/票根三类都在）',
    realFiles.length === 24 && roles.has('photo') && roles.has('ink') && roles.has('card'),
    `${realFiles.length} 个文件，角色 = ${[...roles].join('/')}`,
  );
  check('每张图都读出了真实尺寸', realFiles.filter((f) => f.dims?.width > 0).length === realFiles.length, `${realFiles.filter((f) => f.dims).length}/${realFiles.length}`);

  /* ── 新建模板（写题解时自动套用的骨架） ── */
  const tpl = await req('GET', '/api/template?c=solutions');
  check('题解模板可读取', tpl.status === 200 && tpl.payload?.exists === true, `HTTP ${tpl.status}`);
  check(
    '模板含解题骨架（题意 / 思路 / 复杂度 / 参考代码 / 易错点）',
    ['## 题意', '## 思路', '## 复杂度', '## 参考代码', '## 易错点'].every((h) =>
      String(tpl.payload?.body || '').includes(h),
    ),
  );
  check('模板默认是草稿（draft: true）', tpl.payload?.data?.draft === true, `draft=${tpl.payload?.data?.draft}`);
  /* 模板里的 platform 必须是合法枚举值 —— 少了它新建的题解构建就会失败 */
  check(
    '模板带合法的 platform 默认值',
    /^(luogu|leetcode|other)$/.test(String(tpl.payload?.data?.platform || '')),
    `platform=${JSON.stringify(tpl.payload?.data?.platform)}`,
  );
  const tplPath = String(tpl.payload?.path || '').replace(/\\/g, '/'); // Windows 上 path.relative 用反斜杠
  check(
    '模板放在 admin/ 下（不会被构建成页面）',
    tplPath.startsWith('admin/') && !fs.existsSync(path.join(ROOT, 'src', 'content', 'solutions', 'solutions.md')),
    tplPath,
  );
  const noTpl = await req('GET', '/api/template?c=posts');
  check('没有模板的集合返回 exists:false 而不是报错', noTpl.status === 200 && noTpl.payload?.exists === false);
  const badTpl = await req('GET', '/api/template?c=' + encodeURIComponent('../../etc'));
  check('模板接口拒绝未知集合', badTpl.status === 400, `HTTP ${badTpl.status}`);
  const tplNoAuth = await fetch(`http://127.0.0.1:${PORT}/api/template?c=solutions`);
  check('模板接口需要登录', tplNoAuth.status === 401, `HTTP ${tplNoAuth.status}`);

  /* ── UI 与后端集合必须一致 ── */
  const ui = fs.readFileSync(path.join(ROOT, 'admin', 'ui.html'), 'utf8');
  const uiColl = (ui.match(/const COLL = \{([^}]*)\}/) || [])[1] || '';
  const uiKeys = [...uiColl.matchAll(/(\w+):/g)].map((m) => m[1]).sort();
  check('后台侧栏与集合一致', uiKeys.join() === collections.slice().sort().join(), `UI [${uiKeys.join(', ')}]`);
  check('后台界面没有残留「图片」「项目」入口', !/data-v="images"/.test(ui) && !/data-v="projects"/.test(ui));

  /* ── 平台枚举必须两处同源 ──
     src/utils/solutions.ts 的 PLATFORM_KEYS 是唯一来源；后台是纯 JS、引不到它，
     只能在 SOL_PLATFORMS 里抄一份（编辑器用它渲染平台下拉）。
     抄漏一个平台的后果很隐蔽：后台里选不到那个平台 → 保存时字段被丢掉 →
     构建才报错；或者更糟——字段还在，但列表页的分栏里没有这一项。
     所以这里把两处解析出来直接比对。
     注意不能去解析 <option> 标签：下拉是模板字符串按 SOL_PLATFORMS 渲染的，
     源码里根本没有字面量 option，那样写会得到空数组（第一版就是这么错的）。 */
  const srcTs = fs.readFileSync(path.join(ROOT, 'src', 'utils', 'solutions.ts'), 'utf8');
  const srcKeys = [...((srcTs.match(/PLATFORM_KEYS = \[([^\]]*)\]/) || [])[1] || '').matchAll(/'([a-z]+)'/g)].map(
    (m) => m[1],
  );
  const uiPlatforms = [...((ui.match(/SOL_PLATFORMS = \[([\s\S]*?)\];/) || [])[1] || '').matchAll(/\['([a-z]+)'/g)].map(
    (m) => m[1],
  );
  check(
    '平台枚举：后台 = 内容 schema',
    srcKeys.length > 0 && uiPlatforms.join() === srcKeys.join(),
    `schema [${srcKeys.join(', ')}] / UI [${uiPlatforms.join(', ')}]`,
  );
  check('编辑器确实渲染了平台下拉（而不是只留了常量）', /id="f_platform"/.test(ui));
  /* 原题链接字段：题解页那个「查看原题 ↗」按钮的数据源。
     少了这个输入框，后台就永远改不了链接（力扣题解更是没法新建）。 */
  check('编辑器能编辑原题链接', /id="f_link"/.test(ui) && /data\.link = val\('#f_link'\)/.test(ui));
  /* 力扣/其他平台缺 link 时应当**保存前**就拦住，而不是等到发布时构建报错 */
  check('保存前会拦住"必填 link 却空着"的题解', /力扣题解必须填「原题链接」/.test(ui));
  /* 新题解模板里要有 link 字段，否则力扣题解新建时看不到这一栏 */
  const tplFile = path.join(ROOT, 'admin', 'templates', 'solutions.md');
  check(
    '题解模板含 link 字段',
    fs.existsSync(tplFile) && /^link:/m.test(fs.readFileSync(tplFile, 'utf8')),
    fs.existsSync(tplFile) ? '缺少 link 行' : '模板文件不存在',
  );

  /* ── 发布链路：真的跑一遍 ──
     这是整个后台里**唯一会让线上站点整个消失**的操作（2026-10-10 就因为构建失败
     被静默放过，把半成品同步上线导致全站 404）。所以用三个临时实例演三种情况，
     每种都只看一件事：**线上目录有没有被不该动的东西动过**。
       ① 构建成功 + 产物完整 → 同步成功，且产物里已不存在的旧条目被清掉
       ② 构建失败（退出码非 0，且 dist 里留有半成品） → 中止，线上目录一个字节不动
       ③ 构建"成功"但产物不完整（没有 HTML、文件数很少） → 中止，线上目录不动
     用 ADMIN_BUILD_CMD + ADMIN_DIST 把它接到一个假构建脚本上，所以不必真等
     一次 astro build，也绝不会碰到真正的 dist 与线上目录。 */

  /** 假构建脚本：按模式产出 dist（写进临时目录，与真产物无关） */
  const fakeBuild = (mode) => `
import fs from 'node:fs';
import path from 'node:path';
const DIST = process.env.ADMIN_DIST;
fs.rmSync(DIST, { recursive: true, force: true });
fs.mkdirSync(DIST, { recursive: true });
const partial = () => {
  fs.writeFileSync(path.join(DIST, 'robots.txt'), 'x');
  fs.mkdirSync(path.join(DIST, '_astro'), { recursive: true });
  for (let i = 0; i < 20; i++) fs.writeFileSync(path.join(DIST, '_astro', 'a' + i + '.js'), 'x');
};
if ('${mode}' === 'fail') { partial(); console.log('假构建：写了一半，然后失败'); process.exit(3); }
if ('${mode}' === 'partial') { partial(); console.log('假构建：半成品（21 个文件，没有 HTML）'); }
if ('${mode}' === 'complete') {
  for (const f of ['index.html','404.html','solutions/index.html','posts/index.html','essays/index.html','sitemap-index.xml']) {
    fs.mkdirSync(path.dirname(path.join(DIST, f)), { recursive: true });
    fs.writeFileSync(path.join(DIST, f), 'NEW ' + f);
  }
  for (let i = 0; i < 160; i++) {
    fs.mkdirSync(path.join(DIST, 'p' + i), { recursive: true });
    fs.writeFileSync(path.join(DIST, 'p' + i, 'index.html'), 'x');
  }
  console.log('假构建：完整产物');
}
`;

  /** 起一个临时实例、登录、发一次发布请求，返回 { status, payload, site, dist } */
  async function publishCase(mode) {
    const dir = fs.mkdtempSync(path.join(TMP, 'pub-' + mode + '-'));
    const dist = path.join(dir, 'dist');
    const site = path.join(dir, 'site');
    // 线上目录先摆一份"上一版的好内容"，外加一个产物里已不存在的旧条目（用来验清理）
    fs.mkdirSync(path.join(site, 'old-page'), { recursive: true });
    fs.writeFileSync(path.join(site, 'index.html'), 'OLD INDEX');
    fs.writeFileSync(path.join(site, 'old-page', 'index.html'), 'OLD PAGE');
    for (const rel of ['posts/removed/index.html', 'essays/2026/draft/index.html',
      'solutions/removed/index.html', 'solutions/removed/note.txt', 'uploads/album/index.html',
      '_astro/previous.js']) {
      const file = path.join(site, rel);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, 'OLD');
    }

    const fake = path.join(dir, 'fake-build.mjs');
    fs.writeFileSync(fake, fakeBuild(mode), 'utf8');

    const port = await freePort();
    const child = spawn(process.execPath, [path.join('admin', 'server.mjs')], {
      cwd: ROOT,
      env: {
        ...process.env,
        PORT: String(port),
        ADMIN_CONFIG: CONFIG,
        SITE_OUT: site,
        ADMIN_DIST: dist,
        ADMIN_BUILD_CMD: JSON.stringify([process.execPath, fake]),
        LANG: 'C',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let logged = '';
    child.stdout.on('data', (d) => (logged += d));
    child.stderr.on('data', (d) => (logged += d));
    try {
      let up = false;
      for (let i = 0; i < 100; i++) {
        try {
          const r = await fetch(`http://127.0.0.1:${port}/api/session`);
          const ct = r.headers.get('content-type') || '';
          if (r.status === 200 && ct.includes('json')) { up = true; break; }
        } catch { /* 还没起来 */ }
        await new Promise((r) => setTimeout(r, 100));
      }
      if (!up) throw new Error('发布测试的临时实例没起来\n' + logged);
      const login = await fetch(`http://127.0.0.1:${port}/api/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ password: PW }),
      });
      const ck = (login.headers.get('set-cookie') || '').split(';')[0];
      const r = await fetch(`http://127.0.0.1:${port}/api/publish`, { method: 'POST', headers: { cookie: ck } });
      const payload = await r.json();
      const read = (p) => (fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : null);
      return {
        status: r.status,
        payload,
        siteIndex: read(path.join(site, 'index.html')),
        stalePage: read(path.join(site, 'old-page', 'index.html')),
        nested: ['posts/removed/index.html', 'essays/2026/draft/index.html', 'solutions/removed/index.html']
          .map((rel) => read(path.join(site, rel))),
        removedDir: fs.existsSync(path.join(site, 'posts', 'removed')),
        retained: ['solutions/removed/note.txt', 'uploads/album/index.html', '_astro/previous.js']
          .map((rel) => read(path.join(site, rel))),
        siteFiles: countFiles(site),
      };
    } finally {
      try { child.kill(); } catch { /* 忽略 */ }
    }
  }

  function countFiles(dir) {
    let n = 0;
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.isDirectory()) n += countFiles(path.join(dir, e.name));
      else n++;
    }
    return n;
  }

  const okCase = await publishCase('complete');
  check('发布①：构建成功 + 产物完整 → 返回成功', okCase.status === 200 && okCase.payload.ok === true, `HTTP ${okCase.status} ${okCase.payload.error || ''}`);
  check('发布①：线上产物真的换了新内容', okCase.siteIndex === 'NEW index.html', `site/index.html = ${JSON.stringify(okCase.siteIndex)}`);
  check('发布①：产物里已不存在的旧页面被清掉', okCase.stalePage === null, okCase.stalePage === null ? 'old-page/ 已删除' : '旧页面还在');
  check('发布①：保留栏目时也清理下架页及空目录', okCase.nested.every((v) => v === null) && !okCase.removedDir);
  check('发布①：保留上传文件、旧资源和同目录内的非页面文件', okCase.retained.every((v) => v === 'OLD'));
  check('发布①：日志里有产物自检与文件数', /产物自检/.test(okCase.payload.log) && /完整/.test(okCase.payload.log) && /已同步到/.test(okCase.payload.log), (okCase.payload.log || '').split('\n').slice(0, 3).join(' / '));
  check('发布①：构建输出原样回传（前端才显示得出来）', /假构建：完整产物/.test(okCase.payload.log));

  const failCase = await publishCase('fail');
  check('发布②：构建失败 → 返回失败而不是成功', failCase.status === 500 && failCase.payload.ok === false, `HTTP ${failCase.status}`);
  check('发布②：失败原因说得清楚（含退出码）', /构建失败/.test(failCase.payload.error || '') && /退出码 3/.test(failCase.payload.log || ''), failCase.payload.error || '(无)');
  check('发布②：线上产物**一个字节都没动**', failCase.siteIndex === 'OLD INDEX' && failCase.stalePage === 'OLD PAGE', `site/index.html = ${JSON.stringify(failCase.siteIndex)}`);
  check('发布②：失败时也把构建日志带回来（前端能显示）', /假构建：写了一半/.test(failCase.payload.log || ''));

  const partCase = await publishCase('partial');
  check('失败或产物不完整时不清理旧页面', [failCase, partCase].every((r) => r.nested.every((v) => v === 'OLD')));
  check('发布③：产物不完整 → 中止而不是照发', partCase.status === 500 && partCase.payload.ok === false, `HTTP ${partCase.status}`);
  check('发布③：指明是产物不完整', /产物不完整/.test(partCase.payload.error || ''), partCase.payload.error || '(无)');
  check('发布③：线上产物仍然没被动过', partCase.siteIndex === 'OLD INDEX' && partCase.stalePage === 'OLD PAGE', `site/index.html = ${JSON.stringify(partCase.siteIndex)}`);
  check('发布③：日志里点出缺什么/文件数偏少', /缺少|少于 150/.test(partCase.payload.log || ''), (partCase.payload.log || '').split('\n').filter((l) => l.includes('✗')).join(' / '));
} catch (e) {
  check('测试执行完成', false, e.message);
} finally {
  cleanup();
}

/* ── 报告 ── */
console.log('后台接口校验（临时实例，不碰线上凭据）\n');
for (const r of results) {
  console.log(`  ${r.ok ? '✓' : '✗'} ${r.label}${r.ok || !r.detail ? '' : '   → ' + r.detail}`);
}
const failed = results.filter((r) => !r.ok);
console.log(`\n── ${results.length - failed.length}/${results.length} 项通过 ──`);
if (failed.length) {
  console.log(`\n→ ${failed.length} 项后台接口契约未满足`);
  process.exit(1);
}
console.log('\n→ 后台只能改文案与内容，改不坏站点的结构');
