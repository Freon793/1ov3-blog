#!/usr/bin/env node
/**
 * 一键部署
 *
 *   node scripts/deploy.mjs "本次改了什么"
 *   node scripts/deploy.mjs --dry-run          # 只跑到检查为止，不上传不发布
 *   node scripts/deploy.mjs --skip-checks      # 跳过本地校验（不推荐）
 *   node scripts/deploy.mjs --force            # 忽略"服务器工作树不干净"
 *
 * ── 为什么用 git bundle 而不是打包上传源文件 ──
 * 打包上传（tar + 解包）**传播不了"删除"**：你在本地删掉一篇文章，
 * 服务器上那份仍然留着，而且 git 提交里也看不出异常 —— 属于静默的不一致。
 * git bundle 走的是提交历史，检出即完全一致，删除也会正确传播。
 *
 * ── 关于"谁是真相源" ──
 * 本脚本把**本地**当提交点：本地提交 → bundle → 服务器快进合并 → 构建 → 发布。
 * 因此它会在开始时检查服务器工作树是否干净：
 * 如果你在后台改过内容而本地没有，这次部署会覆盖那些改动 —— 脚本会拦下来让你确认。
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

// 仅维护仓库使用。无明确目标时，在行尾整理、Git 操作和 SSH 之前退出。
const localConfig = new URL('../.local/ops/deploy.json', import.meta.url);
const HOST = process.env.OV3_HOST ||
  (fs.existsSync(localConfig) && JSON.parse(fs.readFileSync(localConfig, 'utf8')).host);
if (!HOST) {
  console.error('缺少部署目标。请在维护仓库设置 OV3_HOST 或 .local/ops/deploy.json。');
  process.exit(1);
}
const REMOTE = process.env.OV3_REMOTE || '/srv/projects/blog-astro';
const SITE_DIR = process.env.OV3_SITE_DIR || '/srv/data/stacks/caddy/site';
const CONTAINER = 'blog-admin';

const SSH_OPTS = [
  '-o', 'BatchMode=yes',
  '-o', 'ConnectTimeout=20',
  '-o', 'LogLevel=ERROR',
];

const args = process.argv.slice(2);
const flags = new Set(args.filter((a) => a.startsWith('--')));
const message = args.filter((a) => !a.startsWith('--')).join(' ') || 'deploy: 本地更新';

const DRY = flags.has('--dry-run');
const FORCE = flags.has('--force');
const SKIP_CHECKS = flags.has('--skip-checks');
/*
  --publish-only：只让服务器重新构建并发布**当前**代码，不提交、不打包、不上传。

  为什么需要它：装了 code-server 之后多了一条编辑路径 ——
  直接在浏览器里改服务器上的文件（内容和代码都可能）。那种情况下：
    · 服务器工作树通常是脏的，本地也没有对应提交
    · git bundle 那条路走不通（没有新提交可打包）
  但"改完要发布"这个动作仍然必须能做。所以给出这条只做后半段的通路。
  它同样允许服务器工作树是脏的 —— 这正是它的用途。
*/
const PUBLISH_ONLY = flags.has('--publish-only');

let step = 0;
const t0 = Date.now();

function log(msg) {
  console.log(msg);
}
function head(title) {
  step++;
  console.log(`\n\x1b[36m[${step}] ${title}\x1b[0m`);
}
function ok(msg) {
  console.log(`  \x1b[32m✓\x1b[0m ${msg}`);
}
function warn(msg) {
  console.log(`  \x1b[33m!\x1b[0m ${msg}`);
}
function die(msg, hint) {
  console.error(`\n\x1b[31m✗ ${msg}\x1b[0m`);
  if (hint) console.error(`\n${hint}\n`);
  process.exit(1);
}

/* ── 命令执行 ── */

/** 本地命令；返回 stdout（去掉首尾空白）。失败时抛错。 */
function run(cmd, cmdArgs, opts = {}) {
  const r = spawnSync(cmd, cmdArgs, {
    encoding: 'utf8',
    cwd: opts.cwd,
    stdio: opts.inherit ? 'inherit' : 'pipe',
  });
  if (r.error) throw r.error;
  if (r.status !== 0) {
    const out = `${r.stdout || ''}${r.stderr || ''}`.trim();
    throw new Error(`${cmd} ${cmdArgs.join(' ')} 失败（exit ${r.status}）\n${out}`);
  }
  return (r.stdout || '').trim();
}

const git = (...a) => run('git', a);

/** 在服务器上跑一段 bash（base64 传输，规避 PowerShell 管道的 CRLF/引号问题） */
function remote(script, opts = {}) {
  const clean = script.replace(/\r\n/g, '\n');
  const b64 = Buffer.from(clean, 'utf8').toString('base64');
  const r = spawnSync('ssh', [...SSH_OPTS, HOST, `echo ${b64} | base64 -d | bash`], {
    encoding: 'utf8',
    stdio: opts.inherit ? 'inherit' : 'pipe',
  });
  if (r.error) throw r.error;
  if (r.status !== 0) {
    const out = `${r.stdout || ''}${r.stderr || ''}`.trim();
    throw new Error(`远程命令失败（exit ${r.status}）\n${out}`);
  }
  return (r.stdout || '').trim();
}

function scp(localPath, remotePath) {
  const r = spawnSync('scp', [...SSH_OPTS, localPath, `${HOST}:${remotePath}`], {
    encoding: 'utf8',
  });
  if (r.error) throw r.error;
  if (r.status !== 0) {
    throw new Error(`scp 失败: ${r.stderr || r.stdout}`);
  }
}

/* ── 0. 行尾守卫 ── */
head('行尾守卫');
try {
  run('node', ['scripts/lf.mjs'], { inherit: true });
} catch (e) {
  die('行尾规范化失败', e.message);
}

/* ── 1. 连通性与前置检查 ── */
head('检查服务器状态');

let remoteHead = '';
let remoteDirty = '';
try {
  remoteHead = remote(`cd ${REMOTE} && git rev-parse HEAD`);
  remoteDirty = remote(`cd ${REMOTE} && git status --porcelain`);
} catch (e) {
  die(
    `连不上服务器或读取仓库失败`,
    `确认 Tailscale 在线，且可以 ssh ${HOST}\n${e.message}`
  );
}
ok(`服务器可达，HEAD = ${remoteHead.slice(0, 8)}`);

if (remoteDirty) {
  const lines = remoteDirty.split('\n').filter(Boolean);
  warn(`服务器工作树有 ${lines.length} 处未提交改动：`);
  for (const l of lines.slice(0, 12)) console.log(`      ${l}`);
  if (lines.length > 12) console.log(`      …… 另有 ${lines.length - 12} 处`);

  if (PUBLISH_ONLY) {
    ok('--publish-only：这些改动会被一并构建发布（这正是该模式的用途）');
  } else if (!FORCE) {
    die(
      '服务器上的改动会被这次部署覆盖',
      [
        '这些改动通常来自后台或浏览器编辑器。二选一：',
        '',
        '  A) 想保留 → 先把服务器的改动取回来合并：',
        '       git fetch origin && git merge origin/main',
        '     然后重新跑本脚本。',
        '',
        '  B) 只想把服务器当前内容构建发布（不覆盖它）→ 用：',
        '       node scripts/deploy.mjs --publish-only',
        '',
        '  C) 想丢弃它、以本地为准 → 加 --force：',
        '       node scripts/deploy.mjs --force "……"',
        '',
      ].join('\n')
    );
  } else {
    warn('--force 已指定，将以本地为准覆盖它们');
  }
} else {
  ok('服务器工作树干净');
}

/*
  ── --publish-only 短路 ──
  服务器上的代码就是最新（可能含浏览器里的编辑），直接构建发布即可。
*/
if (PUBLISH_ONLY) {
  head('仅发布（--publish-only）');
  log('  跳过：提交 / 打包 / 上传 —— 直接让服务器构建并发布当前代码');
  await publishOnServer({ skipCommit: true });
  await finalize();
  process.exit(0);
}

/* ── 2. 同步与分叉检查 ── */
head('同步本地与服务器');
try {
  git('fetch', 'origin');
} catch (e) {
  die('git fetch origin 失败', e.message);
}

const originMain = git('rev-parse', 'origin/main');
try {
  git('merge-base', '--is-ancestor', originMain, 'HEAD');
} catch {
  warn('本地 HEAD 不包含 origin/main —— 两边已分叉');
  die(
    '本地与服务器历史分叉，无法快进',
    [
      '先处理分叉再部署，二选一：',
      '',
      '  git merge origin/main      # 保留双方改动',
      '  git reset --hard origin/main   # 丢弃本地，以服务器为准',
      '',
    ].join('\n')
  );
}
ok('本地包含服务器的最新提交（可快进）');

/* ── 3. 本地提交 ── */
head('提交本地改动');

const status = git('status', '--porcelain');
if (!status) {
  const ahead = git('rev-list', '--count', `${originMain}..HEAD`);
  if (ahead === '0') {
    die(
      '没有需要部署的改动',
      '本地工作树干净，且没有领先服务器的提交。\n如果你改的是服务器上的文件，那不需要部署。'
    );
  }
  ok(`工作树干净，有 ${ahead} 个待部署提交`);
} else {
  const n = status.split('\n').filter(Boolean).length;
  log(`  工作树有 ${n} 处改动，准备提交`);
  git('add', '-A');
  git('commit', '-q', '-m', message);
  ok(`已提交：${message}`);
}

const localHead = git('rev-parse', 'HEAD');
const aheadCount = git('rev-list', '--count', `${originMain}..HEAD`);
if (aheadCount === '0') die('当前 HEAD 与服务器一致，没有新提交可部署');
ok(`待部署提交数：${aheadCount}（${originMain.slice(0, 8)} → ${localHead.slice(0, 8)}）`);

/* ── 4. 构建与全量校验 ── */
if (SKIP_CHECKS) {
  head('构建与校验（已跳过）');
  warn('--skip-checks：不做本地校验，风险自负');
} else {
  head('本地构建与校验');
  try {
    // 直接调 astro 的入口，而不是走 npm ——
    // Windows 上 npm 是 .cmd shim，Node 20+ 不经 shell 触发 .cmd 会抛 EINVAL；
    // 而且服务器上的 admin 也是这么调的，两边保持一致。
    run('node', [path.join('node_modules', 'astro', 'astro.js'), 'build'], { inherit: true });
  } catch (e) {
    die('本地构建失败', e.message);
  }

  const checks = [
    'verify-spec',
    'verify-tokens',
    'check-contrast',
    'verify-css-layers',
    'verify-islands',
    'verify-article',
    'verify-pages',
    'verify-links',
    'verify-admin',
  ];
  for (const c of checks) {
    let out = '';
    try {
      out = run('node', [`scripts/${c}.mjs`]);
    } catch (e) {
      // 校验脚本的失败信息在 stdout 里，单独打印
      console.log((e.message || '').split('\n').slice(1).join('\n'));
      die(`校验未通过：${c}`, '修掉之后重新部署。确认无误可用 --skip-checks 跳过（不推荐）。');
    }
    const last = out.split('\n').filter(Boolean).pop() || '';
    ok(`${c.padEnd(20)} ${last.replace(/^\s+/, '')}`);
  }

  // 首屏预算（非零退出即超预算）
  try {
    const out = run('node', ['scripts/measure-dist.mjs', 'dist', 'dist/index.html']);
    const line = out.split('\n').find((l) => l.includes('首屏总传输')) || '';
    ok(`首屏预算            ${line.replace(/^\s+/, '')}`);
  } catch (e) {
    console.log((e.message || '').split('\n').slice(1).join('\n'));
    die('首屏包体超出预算', '检查是否有新依赖漏进了首屏。');
  }
}

if (DRY) {
  head('完成（--dry-run）');
  log('  未上传、未构建于服务器、未发布。');
  log(`  将要部署：${aheadCount} 个提交`);
  process.exit(0);
}

/* ── 5. 打包提交历史 ── */
head('打包提交历史');
const bundle = path.join(process.env.TEMP || '/tmp', `ov3-deploy-${Date.now()}.bundle`);

/*
  必须用**分支名**而不是 HEAD 来创建 bundle：
  用 `origin/main..HEAD` 时 git 会把引用名记成 `HEAD`，
  服务器上 `git fetch <bundle> main` 就会报"无法找到远程引用 main"（实测踩到，exit 128）。
  写成 `origin/main..main` 才会记录 `refs/heads/main`。
*/
const branch = git('rev-parse', '--abbrev-ref', 'HEAD');
try {
  git('bundle', 'create', bundle, `${originMain}..${branch}`);
} catch (e) {
  die('git bundle 失败', e.message);
}
const bundleKB = (fs.statSync(bundle).size / 1024).toFixed(1);
ok(`已打包 ${bundleKB} KB（分支 ${branch}，只含新提交，不含全量历史）`);

/* ── 6. 上传 ── */
head('上传到服务器');
try {
  scp(bundle, '/tmp/ov3-deploy.bundle');
  fs.unlinkSync(bundle);
} catch (e) {
  die('上传失败', e.message);
}
ok('已上传');

/* ── 7. 服务器应用 + 构建 + 发布 ── */
head('服务器应用更新并发布');

/**
 * 服务器侧发布。
 * skipCommit=true 时不碰 git（用于 --publish-only：服务器上的代码就是最新，
 * 可能还带着浏览器编辑器里的未提交改动，构建发布它们即可）。
 */
function publishOnServer({ skipCommit = false } = {}) {
  const gitPart = skipCommit
    ? `
echo '  · 跳过 git 操作（--publish-only）'
echo "    工作树改动 $(git status --porcelain | wc -l) 处，将一并构建"
`
    : `
echo '  · 快进合并'
# 不隐藏错误：曾经把 stderr 重定向掉，失败时只看到 "exit 128" 而无线索
git fetch /tmp/ov3-deploy.bundle ${branch}
git merge --ff-only FETCH_HEAD
rm -f /tmp/ov3-deploy.bundle
echo "    HEAD = $(git rev-parse --short HEAD)"
`;

  const script = `
set -eu
cd ${REMOTE}
${gitPart}
echo '  · 备份当前线上产物'
TS=$(date +%Y%m%d-%H%M%S)
BK=/srv/data/backups/site-$TS.tgz
tar czf "$BK" -C ${SITE_DIR} .
echo "    $BK"

# 依赖同步必须在构建之前。
# 这一步曾经缺失 —— 脚本做完「合并 → 构建」就完事，于是当 package.json 新增依赖时
# （例如加 KaTeX 那次），服务器 node_modules 还是旧的，构建直接报 Cannot find module。
# 无改动时 npm install 只要 1–2 秒，所以无条件执行。
echo '  · 同步依赖'
docker exec -u 1000:1000 -w /app ${CONTAINER} sh -c 'npm install --no-fund --no-audit 2>&1 | tail -2'

# ⚠️ 构建这一步有两个坑，都在 2026-10-10 真出过事：
#   ① 'cmd | tail -2' 的退出码是 **tail 的**（恒为 0），构建失败会被完全吞掉；
#      实测那一次 Astro 中途失败、dist 里只有 public 文件与 SSR 脚手架、
#      **一个 HTML 都没有**，脚本照样往下走，把空壳同步上线 → 全站 404。
#   ② 只印最后 2 行，出错时上下文不够定位。
# 所以现在：先把完整输出写进容器内的日志文件，再打印尾部 30 行并**原样返回退出码**。
echo '  · 构建'
docker exec -u 1000:1000 -w /app ${CONTAINER} sh -c '
  node node_modules/astro/astro.js build > /tmp/build.log 2>&1
  rc=$?
  echo "    ---- 构建输出（末 30 行）----"
  tail -30 /tmp/build.log | sed "s/^/    /"
  exit $rc
'

# 产物自检：构建"成功"不等于产物是对的。这里在**碰线上产物之前**先确认
# 关键文件真的存在，缺任何一个就中止 —— 宁可这次不发，也不要发一个 404 站。
echo '  · 产物自检'
docker exec -u 1000:1000 -w /app ${CONTAINER} sh -c '
  missing=""
  for f in index.html 404.html solutions/index.html posts/index.html sitemap-index.xml; do
    [ -f "/app/dist/$f" ] || missing="$missing $f"
  done
  n=$(find /app/dist -type f | wc -l)
  # 静态站点至少两百个文件；只有几十个说明构建没跑完（2026-10-10 那次是 103 个、且没有 HTML）
  if [ -n "$missing" ] || [ "$n" -lt 150 ]; then
    echo "    ✗ 产物不完整：缺$missing（共 $n 个文件）"
    echo "    ---- 构建日志末 20 行 ----"
    tail -20 /tmp/build.log 2>/dev/null | sed "s/^/    /"
    exit 1
  fi
  echo "    ✓ dist 完整（$n 个文件，index.html / 列表页 / sitemap 都在）"
'

echo '  · 同步到站点目录'
# 先覆盖再清理，**不做 rm -rf 式的清空**：
#   清空再拷贝的话，中途任何失败（磁盘满、进程被杀）都会留下一个空站点 ——
#   2026-10-10 那次全站 404 就是这样来的。反过来最多留下几个旧文件，
#   而且旧文件在清理步骤里马上会被删掉。容器里没有 rsync，所以用 shell 循环收尾。
docker exec -u 1000:1000 -w /app ${CONTAINER} sh -c '
  cp -r /app/dist/. /out/
  cd /out
  removed=0
  for e in * .[!.]*; do
    [ -e "$e" ] || continue
    if [ ! -e "/app/dist/$e" ]; then rm -rf "$e"; removed=$((removed+1)); fi
  done
  echo "    清理了 $removed 个产物里已不存在的旧条目"
'
echo "    $(find ${SITE_DIR} -type f | wc -l) 个文件"
# 同步之后再确认一次：写进去的和自检的是同一份（cp 出错、磁盘满之类）
test -f ${SITE_DIR}/index.html || { echo '    ✗ 同步后 /out 里没有 index.html'; exit 1; }

echo '  · 清除 Cloudflare 缓存'
ZONE=$(python3 -c "import json;print(json.load(open('${REMOTE}/.admin.json')).get('cfZoneId',''))")
TOK=$(python3 -c "import json;print(json.load(open('${REMOTE}/.admin.json')).get('cfToken',''))")
curl -s -m 25 -X POST "https://api.cloudflare.com/client/v4/zones/$ZONE/purge_cache" \\
  -H "Authorization: Bearer $TOK" -H "Content-Type: application/json" \\
  --data '{"purge_everything":true}' \\
  | python3 -c "import sys,json;r=json.load(sys.stdin);print('    purge success =',r.get('success'))"
`;
  try {
    remote(script, { inherit: true });
  } catch (e) {
    die('服务器发布失败', e.message);
  }
}

publishOnServer();

/* ── 8. 线上校验 + 收尾 ── */
async function finalize() {
  head('线上校验');
  const r = spawnSync('node', ['scripts/verify-live.mjs'], { encoding: 'utf8' });
  const out = `${r.stdout || ''}${r.stderr || ''}`;
  // 只打印结果表与结论，缓存头提示单独原样保留
  const lines = out.split('\n').filter((l) => l.trim());
  const keep = lines.filter(
    (l) => !/^线上校验：/.test(l) && !/^页面\s+状态/.test(l) && !/^─+$/.test(l)
  );
  for (const l of keep) console.log(l.startsWith('  ') ? l : `  ${l}`);
  if (r.status !== 0) {
    warn('线上校验未通过 —— 产物已发布，但上面列出的标记不对，请检查');
  }

  /* 运行时校验：真的开一个无头浏览器点一次相册胶片条、看首页票根带有没有在滚、
     切一次题解的平台分栏。静态检查（读构建产物）看不见"点下去有没有反应"，
     这是唯一能覆盖那块的办法。本机没有 Edge/Chrome 时脚本自己会跳过并退出 0。 */
  head('运行时校验（真实浏览器）');
  const rui = spawnSync('node', ['scripts/verify-ui.mjs'], { encoding: 'utf8' });
  const outUi = `${rui.stdout || ''}${rui.stderr || ''}`;
  for (const l of outUi.split('\n').filter((l) => l.trim())) {
    console.log(l.startsWith('  ') ? l : `  ${l}`);
  }
  if (rui.status !== 0) {
    warn('运行时校验未通过 —— 产物已发布，但上面列出的交互行为不对，请检查');
  }

  head('收尾');
  git('fetch', 'origin');
  ok(`本地已同步（origin/main = ${git('rev-parse', '--short', 'origin/main')}）`);

  const secs = ((Date.now() - t0) / 1000).toFixed(1);
  console.log(`\n\x1b[32m部署完成\x1b[0m  用时 ${secs}s`);
}

await finalize();
