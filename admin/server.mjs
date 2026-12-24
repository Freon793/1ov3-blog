/**
 * 1OV3 博客后台
 *
 * 设计原则：
 *  - 部署时由容器端口映射限制访问，本机使用 ADMIN_HOST 指定监听地址
 *  - 内容直接读写仓库里的 Markdown 文件（没有数据库）
 *  - 「发布」= 跑一次 astro build，然后把产物同步到 Caddy 的站点目录
 *  - 零外部服务依赖
 */
import express from 'express';
import multer from 'multer';
import matter from 'gray-matter';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const CONTENT_DIR = path.join(ROOT, 'src', 'content');
const DATA_DIR = path.join(ROOT, 'src', 'data');
const UPLOAD_DIR = path.join(ROOT, 'public', 'uploads');
const SITE_OUT = process.env.SITE_OUT || '/out';
// 凭据文件路径可用 ADMIN_CONFIG 覆盖：scripts/verify-admin.mjs 靠它在临时目录里
// 起一个实例做接口测试，不会碰到服务器上真正的 .admin.json
const CONFIG_FILE = process.env.ADMIN_CONFIG || path.join(ROOT, '.admin.json');
const PORT = Number(process.env.PORT || 4000);
const HOST = process.env.ADMIN_HOST || '0.0.0.0';

/* 两个"测试接缝"，与 ADMIN_CONFIG / SITE_OUT 同一用途 —— verify-admin.mjs
   靠它们把「发布」这条链路整个跑一遍（含构建失败、产物不完整两种坏情况），
   而不必真的等一次 astro build、也不会碰到真正的 dist 与线上目录：
     · ADMIN_DIST      构建产物目录（默认 ROOT/dist）
     · ADMIN_BUILD_CMD 构建命令，**写成 JSON 数组**（默认 node node_modules/astro/astro.js build）
       用 JSON 而不是空格分隔，是为了让带空格的路径（Windows 上 node.exe 就在
       "Program Files" 里）也能正确传参 —— 空格分隔遇到这种路径会当场散架。 */
const DIST_DIR = process.env.ADMIN_DIST || path.join(ROOT, 'dist');
const BUILD_CMD = process.env.ADMIN_BUILD_CMD;

/** 构建命令 → [命令, ...参数]；不设 ADMIN_BUILD_CMD 时就是标准的 astro build */
function buildCommand() {
  if (BUILD_CMD) {
    try {
      const parsed = JSON.parse(BUILD_CMD);
      if (Array.isArray(parsed) && parsed.length) return parsed.map(String);
    } catch {
      /* 不是 JSON 就按空格拆（简单命令仍可用） */
    }
    return BUILD_CMD.split(/\s+/).filter(Boolean);
  }
  return ['node', path.join(ROOT, 'node_modules', 'astro', 'astro.js'), 'build'];
}

const COLLECTIONS = ['posts', 'solutions', 'essays', 'pages'];
// 新建模板：每个集合可选一个 admin/templates/<集合>.md
// 放在 admin/ 而不是 src/ 下，是为了让它**永远不会被当成文章构建成页面**，
// 同时又能用 code-server 直接编辑（改模板不用碰后台代码）。
const TEMPLATE_DIR = path.join(__dirname, 'templates');

/* ───────────────────── 配置与密码 ───────────────────── */

function loadConfig() {
  if (fs.existsSync(CONFIG_FILE)) {
    try {
      return JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
    } catch (e) {
      /* ignore */
    }
  }
  const initialPassword = process.env.ADMIN_PASSWORD || crypto.randomBytes(9).toString('base64url');
  const cfg = {
    passwordHash: hash(initialPassword),
    secret: crypto.randomBytes(32).toString('hex'),
    initialPassword, // 仅首次生成时保留，用于打印提示
  };
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(cfg, null, 2), { mode: 0o600 });
  return cfg;
}

function hash(s) {
  return crypto.createHash('sha256').update(String(s)).digest('hex');
}

let config = loadConfig();

if (config.initialPassword) {
  console.log('══════════════════════════════════════════');
  console.log('  后台初始密码: ' + config.initialPassword);
  console.log(`  （已写入 ${CONFIG_FILE}，登录后可在设置里修改）`);
  console.log('══════════════════════════════════════════');
}

/* ───────────────────── 会话 ───────────────────── */

const sessions = new Map(); // token -> expiresAt

function newSession() {
  const token = crypto.randomBytes(24).toString('hex');
  sessions.set(token, Date.now() + 1000 * 60 * 60 * 24 * 7);
  return token;
}

function checkSession(req) {
  const raw = req.headers.cookie || '';
  const m = raw.match(/(?:^|;\s*)sid=([a-f0-9]+)/);
  if (!m) return false;
  const exp = sessions.get(m[1]);
  if (!exp || exp < Date.now()) {
    sessions.delete(m[1]);
    return false;
  }
  return true;
}

function requireAuth(req, res, next) {
  if (checkSession(req)) return next();
  res.status(401).json({ error: '未登录' });
}

/* ───────────────────── 工具 ───────────────────── */

function safeName(s) {
  return String(s || '')
    .replace(/\.\./g, '')
    .replace(/[^a-zA-Z0-9._\u4e00-\u9fa5-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 80);
}

function entryPath(collection, id) {
  if (!COLLECTIONS.includes(collection)) throw new Error('未知集合');
  const clean = safeName(id);
  if (!clean) throw new Error('无效的文件名');
  const p = path.join(CONTENT_DIR, collection, clean + '.md');
  if (!p.startsWith(path.join(CONTENT_DIR, collection))) throw new Error('路径越界');
  return p;
}

function listEntries(collection) {
  const dir = path.join(CONTENT_DIR, collection);
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.md'))
    .map((f) => {
      const id = f.replace(/\.md$/, '');
      let data = {};
      let body = '';
      try {
        const parsed = matter(fs.readFileSync(path.join(dir, f), 'utf8'));
        data = parsed.data;
        body = parsed.content;
      } catch (e) {
        data = { title: '（解析失败）' };
      }
      if (data.date instanceof Date) data.date = data.date.toISOString().slice(0, 10);
      if (data.updated instanceof Date) data.updated = data.updated.toISOString().slice(0, 10);
      return { collection, id, data, size: body.length };
    })
    .sort((a, b) => String(b.data.date || '').localeCompare(String(a.data.date || '')));
}

function fail(res, e) {
  console.error(e);
  res.status(500).json({ error: String(e.message || e) });
}

/* ───────────────────── 应用 ───────────────────── */

const app = express();
app.use(express.json({ limit: '8mb' }));

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => {
      fs.mkdirSync(UPLOAD_DIR, { recursive: true });
      cb(null, UPLOAD_DIR);
    },
    filename: (_req, file, cb) => {
      const ext = (path.extname(file.originalname) || '.bin').toLowerCase();
      const base = safeName(path.basename(file.originalname, path.extname(file.originalname))) || 'img';
      cb(null, `${Date.now()}-${base}${ext}`);
    },
  }),
  limits: { fileSize: 20 * 1024 * 1024 },
});

/* ---- 相册素材（src/assets/photos/<album>/） ----

   影像页的图片按**文件名约定**成组，后台就按这个约定读写：
     01-boat.jpg         实拍照片
     01-boat-ink.jpg     钢笔淡彩插画（详情页"显影切换"用）
     01-boat-card.webp   旅行票根卡（列表/首页卡片直接用）
   界面上只呈现三个槽（照片 / 插画 / 票根），用户往里丢文件即可，
   不需要自己想文件名 —— 这是"后台能自己改"的关键。

   放在 src/assets/ 而不是 public/uploads/：astro:assets 要对它们做
   多尺寸 + WebP/AVIF 转换，而且本地与服务器两条构建路径都要有图。 */

const ASSET_DIR = path.join(ROOT, 'src', 'assets', 'photos');

/** 相册目录名：小写字母数字与短横线 */
function safeSlug(s, max = 60) {
  return String(s || '')
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, max);
}

function albumDirOf(album) {
  const a = safeSlug(album);
  if (!a) throw new Error('无效的相册名');
  const dir = path.join(ASSET_DIR, a);
  if (!dir.startsWith(ASSET_DIR + path.sep)) throw new Error('路径越界');
  return dir;
}

/** 槽位基名：<nn>-<key>[-ink|-card] */
function safeBase(name) {
  const n = safeSlug(name, 70);
  if (!n) throw new Error('无效的文件名');
  if (!/^\d{2}-[a-z0-9-]+$/.test(n)) throw new Error('文件名要形如 01-boat / 01-boat-ink / 01-boat-card');
  return n;
}

const IMAGE_EXT = ['.jpg', '.jpeg', '.png', '.webp', '.avif'];

/** sharp 是 astro 的可选依赖 —— 拿不到就退化为不给尺寸，不影响上传 */
let sharpLib = null;
try {
  sharpLib = (await import('sharp')).default;
} catch {
  sharpLib = null;
}

async function readDims(file) {
  if (!sharpLib) return null;
  try {
    const m = await sharpLib(file).metadata();
    return { width: m.width, height: m.height };
  } catch {
    return null;
  }
}

function findAlbumFile(dir, base) {
  if (!fs.existsSync(dir)) return null;
  const hit = fs
    .readdirSync(dir)
    .find((f) => IMAGE_EXT.includes(path.extname(f).toLowerCase()) && f.replace(/\.[^.]+$/, '') === base);
  return hit ? path.join(dir, hit) : null;
}

app.get('/api/assets', requireAuth, async (req, res) => {
  try {
    const album = String(req.query.album || '');
    const dir = albumDirOf(album);
    if (!fs.existsSync(dir)) return res.json({ album: safeSlug(album), files: [] });

    const files = [];
    for (const f of fs.readdirSync(dir).sort()) {
      const ext = path.extname(f).toLowerCase();
      if (!IMAGE_EXT.includes(ext)) continue;
      const full = path.join(dir, f);
      const st = fs.statSync(full);
      const base = f.replace(/\.[^.]+$/, '');
      files.push({
        name: f,
        base,
        ext: ext.slice(1),
        role: base.endsWith('-ink') ? 'ink' : base.endsWith('-card') ? 'card' : 'photo',
        key: base.replace(/^\d{2}-/, '').replace(/-(ink|card)$/, ''),
        n: (base.match(/^(\d{2})-/) || [])[1] || '',
        size: st.size,
        mtime: st.mtimeMs,
        dims: await readDims(full),
        url: `/api/asset/raw?album=${encodeURIComponent(safeSlug(album))}&file=${encodeURIComponent(f)}`,
      });
    }
    res.json({ album: safeSlug(album), files });
  } catch (e) {
    fail(res, e);
  }
});

app.get('/api/asset/raw', requireAuth, (req, res) => {
  try {
    const dir = albumDirOf(String(req.query.album || ''));
    const file = path.basename(String(req.query.file || ''));
    const full = path.join(dir, file);
    if (!full.startsWith(dir + path.sep) || !fs.existsSync(full)) return res.status(404).end();
    res.type(path.extname(full)).sendFile(full);
  } catch (e) {
    fail(res, e);
  }
});

app.post('/api/asset', requireAuth, upload.single('file'), async (req, res) => {
  try {
    const album = safeSlug(String(req.body?.album || ''));
    const base = safeBase(String(req.body?.name || ''));
    if (!req.file) return res.status(400).json({ error: '没有收到文件' });

    const dir = albumDirOf(album);
    fs.mkdirSync(dir, { recursive: true });

    let ext = path.extname(req.file.originalname || '').toLowerCase();
    if (!IMAGE_EXT.includes(ext)) ext = req.file.mimetype === 'image/png' ? '.png' : '.jpg';

    // 同名不同扩展的旧文件先删掉，保证一个槽只有一个文件
    const old = findAlbumFile(dir, base);
    if (old) fs.rmSync(old, { force: true });

    const target = path.join(dir, base + ext);
    fs.renameSync(req.file.path, target);
    const dims = await readDims(target);

    res.json({
      ok: true,
      album,
      name: path.basename(target),
      rel: path.relative(ROOT, target).split(path.sep).join('/'),
      size: fs.statSync(target).size,
      dims,
      url: `/api/asset/raw?album=${encodeURIComponent(album)}&file=${encodeURIComponent(path.basename(target))}`,
    });
  } catch (e) {
    if (req.file?.path) fs.rmSync(req.file.path, { force: true });
    fail(res, e);
  }
});

app.delete('/api/asset', requireAuth, (req, res) => {
  try {
    const dir = albumDirOf(String(req.query.album || ''));
    const file = path.basename(String(req.query.file || ''));
    const full = path.join(dir, file);
    if (!full.startsWith(dir + path.sep)) return res.status(400).json({ error: '路径越界' });
    if (fs.existsSync(full)) fs.rmSync(full, { force: true });
    res.json({ ok: true });
  } catch (e) {
    fail(res, e);
  }
});

/* ---- 认证 ---- */

app.post('/api/login', (req, res) => {
  const pw = String(req.body?.password || '');
  if (hash(pw) !== config.passwordHash) {
    return res.status(401).json({ error: '密码错误' });
  }
  const token = newSession();
  res.setHeader('Set-Cookie', `sid=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=604800`);
  res.json({ ok: true });
});

app.post('/api/logout', (req, res) => {
  res.setHeader('Set-Cookie', 'sid=; Path=/; HttpOnly; Max-Age=0');
  res.json({ ok: true });
});

app.get('/api/session', (req, res) => res.json({ authed: checkSession(req) }));

app.post('/api/password', requireAuth, (req, res) => {
  const pw = String(req.body?.password || '');
  if (pw.length < 6) return res.status(400).json({ error: '密码至少 6 位' });
  config.passwordHash = hash(pw);
  delete config.initialPassword;
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(config, null, 2), { mode: 0o600 });
  res.json({ ok: true });
});

/* ---- 内容 ---- */

app.get('/api/entries', requireAuth, (req, res) => {
  try {
    const out = {};
    for (const c of COLLECTIONS) out[c] = listEntries(c);
    res.json(out);
  } catch (e) {
    fail(res, e);
  }
});

app.get('/api/entry', requireAuth, (req, res) => {
  try {
    const { c, id } = req.query;
    const p = entryPath(String(c), String(id));
    if (!fs.existsSync(p)) return res.status(404).json({ error: '文件不存在' });
    const parsed = matter(fs.readFileSync(p, 'utf8'));
    const data = { ...parsed.data };
    if (data.date instanceof Date) data.date = data.date.toISOString().slice(0, 10);
    if (data.updated instanceof Date) data.updated = data.updated.toISOString().slice(0, 10);
    res.json({ id, data, body: parsed.content });
  } catch (e) {
    fail(res, e);
  }
});

app.post('/api/entry', requireAuth, (req, res) => {
  try {
    const { c, id, data, body } = req.body || {};
    if (!id) return res.status(400).json({ error: '缺少文件名' });
    const p = entryPath(String(c), String(id));
    fs.mkdirSync(path.dirname(p), { recursive: true });
    const clean = {};
    for (const [k, v] of Object.entries(data || {})) {
      if (v === '' || v === null || v === undefined) continue;
      if (Array.isArray(v) && v.length === 0) continue;
      clean[k] = v;
    }
    fs.writeFileSync(p, matter.stringify(String(body || ''), clean), 'utf8');
    res.json({ ok: true, path: path.relative(ROOT, p) });
  } catch (e) {
    fail(res, e);
  }
});

app.delete('/api/entry', requireAuth, (req, res) => {
  try {
    const { c, id } = req.query;
    const p = entryPath(String(c), String(id));
    if (fs.existsSync(p)) fs.unlinkSync(p);
    res.json({ ok: true });
  } catch (e) {
    fail(res, e);
  }
});

/* ---- 新建模板 ----

   题解这类文章结构固定（题意 / 思路 / 复杂度 / 参考代码 / 易错点），
   每次从零敲一遍骨架没有意义。模板就是一个普通 Markdown 文件：
     admin/templates/solutions.md
   新建题解时后台把它填进编辑器，frontmatter 里的默认值也一并带过去
   （所以模板里写 draft: true，新建的题解默认就是草稿）。

   想调整模板：直接改那个文件即可，不需要动后台代码。 */

app.get('/api/template', requireAuth, (req, res) => {
  try {
    const c = String(req.query.c || '');
    if (!COLLECTIONS.includes(c)) return res.status(400).json({ error: '未知集合' });
    const p = path.join(TEMPLATE_DIR, c + '.md');
    if (!fs.existsSync(p)) return res.json({ exists: false, data: {}, body: '' });
    const parsed = matter(fs.readFileSync(p, 'utf8'));
    const data = { ...parsed.data };
    if (data.date instanceof Date) data.date = data.date.toISOString().slice(0, 10);
    res.json({ exists: true, path: path.relative(ROOT, p), data, body: parsed.content });
  } catch (e) {
    fail(res, e);
  }
});

/* ---- 站点设置（白名单写入） ----

   原来的实现是「把请求体原样覆盖 site.json」：导航 href、页脚链接、分类集合
   都能被随手改坏 —— 构建不会报错，但点进去就是 404，或者首页多出一个
   根本没内容的分类。现在只放行两类字段：

     · 纯文案   —— 品牌名、描述、首屏标题、各分类的区块文案、页脚说明…
     · 动效开关 —— effects.* 的布尔值（改不坏结构，且属于"常用"）

   导航（nav）、页脚链接（footer.links）、社交链接（social）、分类集合本身
   一律锁死：这些要改就改源码，然后跑 scripts/deploy.mjs。 */

const SITE_FILE = () => path.join(DATA_DIR, 'site.json');

/** [路径正则, 期望类型] —— 不在这个表里的路径一律拒绝 */
const SETTINGS_ALLOW = [
  [/^(brand|brandSub|description|uptimeFrom)$/, 'text'],
  [/^hero\.(eyebrow|titleTop|titleHighlight|lede)$/, 'text'],
  [/^hero\.btn(Primary|Ghost)\.text$/, 'text'],
  [/^sections\.[a-zA-Z]+\.(homeTitle|homeSub|listTitle|listSub|lede|empty|moreLink|cardKind)$/, 'text'],
  [/^stats\.[a-zA-Z]+\.(label|unit)$/, 'text'],
  [/^entry\.(updatedPrefix|statusLabel|tagsLabel|backHome|visit|source|itemSuffix)$/, 'text'],
  [/^notFound\.(eyebrow|titlePrefix|titleHighlight|titleSuffix|lede|btnHome|btnPosts)$/, 'text'],
  [/^about\.(title|sub|hudLabel|stackTitle|styleTitle|styleNote|contactTitle)$/, 'text'],
  [/^footer\.(note|builtWith)$/, 'text'],
  [/^effects\.[a-zA-Z]+$/, 'bool'],
];

/** 每次写入前必须逐字节不变的字段 —— 写回后立即断言 */
const LOCKED_PATHS = [
  ['nav'],
  ['social'],
  ['footer', 'links'],
];

const MAX_TEXT = 240;

function readSite() {
  return JSON.parse(fs.readFileSync(SITE_FILE(), 'utf8'));
}

function getByPath(obj, parts) {
  return parts.reduce((o, k) => (o == null ? o : o[k]), obj);
}

function setByPath(obj, parts, value) {
  let o = obj;
  for (let i = 0; i < parts.length - 1; i++) {
    if (o[parts[i]] === undefined) o[parts[i]] = {};
    o = o[parts[i]];
  }
  o[parts[parts.length - 1]] = value;
}

function settingsFieldError(path, value) {
  const rule = SETTINGS_ALLOW.find(([re]) => re.test(path));
  if (!rule) return '不在白名单内（结构性字段只能改源码）';
  if (rule[1] === 'bool') return typeof value === 'boolean' ? null : '必须是 true / false';
  if (typeof value !== 'string') return '必须是文本';
  if (value.length > MAX_TEXT) return `文本超过 ${MAX_TEXT} 字`;
  return null;
}

app.get('/api/settings', requireAuth, (_req, res) => {
  try {
    res.json(readSite());
  } catch (e) {
    fail(res, e);
  }
});

app.post('/api/settings', requireAuth, (req, res) => {
  try {
    const patch = req.body && typeof req.body === 'object' ? req.body : {};
    const current = readSite();
    const next = JSON.parse(JSON.stringify(current));
    const problems = [];
    const changed = [];

    for (const [fieldPath, value] of Object.entries(patch)) {
      const err = settingsFieldError(fieldPath, value);
      if (err) {
        problems.push(`${fieldPath}：${err}`);
        continue;
      }
      const parts = fieldPath.split('.');
      // 分类 / 统计 / 动效的键必须已经存在 —— 不许后台凭空造分类
      if (['sections', 'stats', 'effects'].includes(parts[0]) && !(parts[1] in (current[parts[0]] || {}))) {
        problems.push(`${fieldPath}：${parts[0]}.${parts[1]} 不存在`);
        continue;
      }
      if (getByPath(current, parts) !== value) changed.push(fieldPath);
      setByPath(next, parts, value);
    }

    if (problems.length) return res.status(400).json({ error: '有字段不能修改', problems });

    // 结构不变量：锁定字段必须逐字节不变（防御"哪天白名单写漏了"）
    for (const p of LOCKED_PATHS) {
      const a = JSON.stringify(getByPath(current, p));
      const b = JSON.stringify(getByPath(next, p));
      if (a !== b) return res.status(500).json({ error: `锁定字段被改动了：${p.join('.')}` });
    }
    if (Object.keys(current.sections).join() !== Object.keys(next.sections).join()) {
      return res.status(500).json({ error: '分类集合被改动了' });
    }

    // 备份上一版，再写入；写完立刻回读解析，坏文件当场发现并回滚
    const backup = SITE_FILE() + '.bak';
    fs.copyFileSync(SITE_FILE(), backup);
    fs.writeFileSync(SITE_FILE(), JSON.stringify(next, null, 2) + '\n', 'utf8');
    try {
      const reread = JSON.parse(fs.readFileSync(SITE_FILE(), 'utf8'));
      if (!reread.nav || !reread.sections) throw new Error('结构缺失');
    } catch (e) {
      fs.copyFileSync(backup, SITE_FILE());
      return res.status(500).json({ error: '写入后的文件不合法，已回滚：' + e.message });
    }

    res.json({ ok: true, changed, backup: path.relative(ROOT, backup) });
  } catch (e) {
    fail(res, e);
  }
});

/* ---- 发布配置（只读） ----

   Cloudflare 的 Zone ID / API Token 曾经能在后台直接填改：粘贴出错或权限不对，
   清缓存会静默失效（线上照样"发布成功"），而访客却要看几小时旧页面。
   现在这两个值只从服务器的 .admin.json 读，后台只显示「是否已配置」，
   如需修改，直接编辑 ADMIN_CONFIG 指定的配置文件。 */

app.get('/api/deploy-status', requireAuth, (_req, res) => {
  res.json({
    purgeReady: !!(config.cfToken && config.cfZoneId),
    domain: config.domain || '1ov3.me',
    siteOut: SITE_OUT,
  });
});

/** 调用 Cloudflare API 清除全部缓存 */
async function purgeCloudflare() {
  if (!config.cfToken || !config.cfZoneId) {
    return { done: false, msg: '（未配置 Cloudflare Token / Zone ID，跳过清缓存）' };
  }
  try {
    const r = await fetch(
      `https://api.cloudflare.com/client/v4/zones/${config.cfZoneId}/purge_cache`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${config.cfToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ purge_everything: true }),
      },
    );
    const j = await r.json();
    if (j.success) return { done: true, msg: 'Cloudflare 缓存已清除' };
    return { done: false, msg: '清除失败：' + JSON.stringify(j.errors) };
  } catch (e) {
    return { done: false, msg: '清除异常：' + e.message };
  }
}

/* ---- 图片上传 ----

   没有独立的「图片」页了：上传入口收进写文章的地方（编辑器里粘贴/拖拽图片
   即自动上传并插入 Markdown）。这里只保留上传这一个接口 ——
   列表/删除属于"用不到但要维护"的功能，一并去掉。
   上传文件落在 public/uploads/（已 gitignore，不会被部署的脏树检查拦下）。 */

app.post('/api/upload', requireAuth, upload.single('file'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: '没有收到文件' });
  res.json({
    ok: true,
    url: '/uploads/' + req.file.filename,
    name: req.file.filename,
    size: req.file.size,
  });
});

/* ---- 发布 ---- */

function run(cmd, args, cwd) {
  return new Promise((resolve) => {
    const p = spawn(cmd, args, { cwd, shell: false, env: { ...process.env, HOME: '/tmp' } });
    let out = '';
    p.stdout.on('data', (d) => (out += d));
    p.stderr.on('data', (d) => (out += d));
    p.on('close', (code) => resolve({ code, out }));
    p.on('error', (e) => resolve({ code: -1, out: String(e) }));
  });
}

/* ---- 发布 ----

   这条链路是**唯一会让线上站点整个消失**的地方，所以每一步都要能拦住后面：

   ① 构建：把 stdout/stderr 全收下来，**看退出码** —— 2026-10-10 的教训是
      `cmd | tail` 会吞掉退出码（管道取最后一个命令的状态），于是构建失败也照样
      往下走，把一份只有 public 文件、没有一个 HTML 的产物同步上线，全站 404。
      这里用的是 spawn + close 事件拿到的真实 code，不存在这个问题。
   ② 产物自检：**构建"成功"不等于产物是对的**。同步之前先确认关键文件都在、
      文件数不离谱，不通过就中止并附上构建日志 —— 宁可这次不发。
   ③ 同步：先覆盖再清理（copy → prune），不做 `rm -rf` 式的清空。
      清空再拷贝的话，中途任何失败都会留下一个空站点；反过来最多留下几个旧文件。
   ④ 同步后确认 /out/index.html 真的在。 */

/** 产物自检：返回 { ok, missing, count } */
function checkDist() {
  const need = ['index.html', '404.html', 'solutions/index.html', 'posts/index.html', 'essays/index.html', 'sitemap-index.xml'];
  const missing = need.filter((f) => !fs.existsSync(path.join(DIST_DIR, f)));
  let count = 0;
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.isDirectory()) walk(path.join(dir, e.name));
      else count++;
    }
  };
  if (fs.existsSync(DIST_DIR)) walk(DIST_DIR);
  // 静态站正常在 200 个文件左右；只剩几十个说明构建没跑完
  return { ok: missing.length === 0 && count >= 150, missing, count };
}

/** 把 dist 同步到线上目录：先覆盖/新增，再删掉产物里已经没有的旧条目 */
function syncToSite() {
  fs.mkdirSync(SITE_OUT, { recursive: true });
  fs.cpSync(DIST_DIR, SITE_OUT, { recursive: true, force: true });
  const stale = [];
  for (const e of fs.readdirSync(SITE_OUT)) {
    if (!fs.existsSync(path.join(DIST_DIR, e))) {
      fs.rmSync(path.join(SITE_OUT, e), { recursive: true, force: true });
      stale.push(e);
    }
  }
  return stale;
}

app.post('/api/publish', requireAuth, async (_req, res) => {
  try {
    const t0 = Date.now();
    const [cmd, ...args] = buildCommand();
    let log = `[1/5] 构建站点…（${cmd} ${args.join(' ')}）\n`;
    const build = await run(cmd, args, ROOT);
    log += build.out.trimEnd() + '\n';

    if (build.code !== 0) {
      log += `  ✗ 构建失败（退出码 ${build.code}），线上产物未改动。\n`;
      return res.status(500).json({ ok: false, log, error: '构建失败' });
    }
    log += '  ✓ 构建完成\n';

    log += '[2/5] 产物自检…\n';
    const dist = checkDist();
    if (!dist.ok) {
      log +=
        `  ✗ 产物不完整：${dist.missing.length ? '缺少 ' + dist.missing.join('、') : ''}` +
        `${dist.missing.length && dist.count < 150 ? '；' : ''}${dist.count < 150 ? `只有 ${dist.count} 个文件（少于 150）` : ''}\n` +
        '    线上产物未改动 —— 这次不发，先把构建问题查清楚。\n';
      return res.status(500).json({ ok: false, log, error: '产物不完整，已中止发布' });
    }
    log += `  ✓ dist 完整（${dist.count} 个文件）\n`;

    log += '[3/5] 同步到站点目录…\n';
    const stale = syncToSite();
    if (!fs.existsSync(path.join(SITE_OUT, 'index.html'))) {
      log += '  ✗ 同步后 ' + SITE_OUT + '/index.html 不存在，线上可能已异常！\n';
      return res.status(500).json({ ok: false, log, error: '同步结果异常：站点目录缺少 index.html' });
    }
    log += '  已同步到 ' + SITE_OUT + '（先覆盖再清理）\n';
    if (stale.length) log += '  顺带删掉了产物里已不存在的旧条目：' + stale.join('、') + '\n';

    log += '[4/5] 清除 CDN 缓存…\n';
    const purge = await purgeCloudflare();
    log += '  ' + purge.msg + '\n';

    log += '[5/5] 完成，用时 ' + ((Date.now() - t0) / 1000).toFixed(1) + ' 秒\n';
    res.json({ ok: true, log, ms: Date.now() - t0, purged: purge.done, files: dist.count });
  } catch (e) {
    fail(res, e);
  }
});

/* ---- 静态资源 ---- */

app.get('/vendor/marked.js', (_req, res) => {
  const p = path.join(ROOT, 'node_modules', 'marked', 'lib', 'marked.umd.js');
  if (fs.existsSync(p)) return res.type('application/javascript').sendFile(p);
  const p2 = path.join(ROOT, 'node_modules', 'marked', 'marked.min.js');
  if (fs.existsSync(p2)) return res.type('application/javascript').sendFile(p2);
  res.status(404).send('// marked not found');
});

app.use('/uploads', express.static(UPLOAD_DIR));

// 未知的 /api/* 必须 404 —— 否则会掉进下面的 catch-all，把后台页面 HTML
// 当成接口返回（200 + HTML），调用方极难排查。
app.use('/api', (req, res) => res.status(404).json({ error: `未知接口：${req.method} ${req.originalUrl}` }));

app.get('/', (_req, res) => res.sendFile(path.join(__dirname, 'ui.html')));
app.use((_req, res) => res.sendFile(path.join(__dirname, 'ui.html')));

app.listen(PORT, HOST, () => {
  console.log(`后台已启动: http://${HOST}:${PORT}`);
  console.log(`项目根目录: ${ROOT}`);
  console.log(`发布目标:   ${SITE_OUT}`);
});
