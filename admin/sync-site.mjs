import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// 两条发布路径共用同一套自检。先完整复制，成功后才处理下架页面。
function checkDist(dist) {
  const required = ['index.html', '404.html', 'solutions/index.html', 'posts/index.html',
    'essays/index.html', 'sitemap-index.xml'];
  const missing = required.filter((file) =>
    !fs.statSync(path.join(dist, file), { throwIfNoEntry: false })?.isFile());
  const count = fs.existsSync(dist)
    ? fs.readdirSync(dist, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).length
    : 0;
  return { ok: !missing.length && count >= 150, missing, count };
}

export function syncToSite(dist, site) {
  const result = checkDist(dist);
  if (!result.ok) {
    throw new Error('产物不完整：' + [
      result.missing.length && '缺少 ' + result.missing.join('、'),
      result.count < 150 && `只有 ${result.count} 个文件（少于 150）`,
    ].filter(Boolean).join('，'));
  }
  fs.mkdirSync(site, { recursive: true });
  const from = fs.realpathSync(dist);
  const to = fs.realpathSync(site);
  if (to === path.parse(to).root || from === to ||
      from.startsWith(to + path.sep) || to.startsWith(from + path.sep)) {
    throw new Error('站点目录必须是独立的发布目录');
  }
  fs.cpSync(from, to, { recursive: true, force: true });

  // Astro 使用目录路由。只删除新版没有的路由入口，保留上传目录、
  // 仍被旧缓存引用的哈希资源、隐藏目录及同目录内的其他文件。
  const stale = [];
  function prune(dir) {
    const before = stale.length;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith('.') || entry.name === 'uploads' || entry.name === '_astro') continue;
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        prune(file);
      } else if (entry.isFile() && entry.name === 'index.html') {
        const rel = path.relative(to, file);
        if (!fs.existsSync(path.join(from, rel))) {
          fs.unlinkSync(file);
          stale.push(rel);
        }
      }
    }
    if (dir !== to && stale.length > before && !fs.readdirSync(dir).length) fs.rmdirSync(dir);
  }
  prune(to);
  return { count: result.count, stale };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { count, stale } = syncToSite(process.argv[2], process.argv[3]);
  console.log(`产物完整（${count} 个文件），已同步，清理 ${stale.length} 个下架页面`);
  for (const file of stale) console.log('  - ' + file);
}
