// 官网 CSS 抓取器 —— 与 analyze-css.mjs 组成可复现管线
//   用法: node scripts/fetch-spec.mjs [输出目录]   缺省 spec-cache/
//
// 只依赖 Node 18+ 内置 fetch，无第三方包。
// 产物: <out>/{ak,endfield}/index.html + css_N.css
import fs from 'node:fs';
import path from 'node:path';

const OUT = path.resolve(process.argv[2] || 'spec-cache');

const SITES = {
  ak: 'https://ak.hypergryph.com/',
  endfield: 'https://endfield.hypergryph.com/',
};

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126 Safari/537.36';

async function get(url) {
  const r = await fetch(url, { headers: { 'user-agent': UA } });
  if (!r.ok) throw new Error(`HTTP ${r.status} ${url}`);
  return r.text();
}

/** 从 HTML 抽出所有 <link rel=stylesheet> / href|src 指向的 .css */
function cssUrls(html, base) {
  const out = new Set();
  for (const m of html.matchAll(/(?:href|src)="([^"]+\.css[^"]*)"/g)) {
    out.add(new URL(m[1], base).href);
  }
  return [...out];
}

fs.mkdirSync(OUT, { recursive: true });
const summary = [];

for (const [site, base] of Object.entries(SITES)) {
  const dir = path.join(OUT, site);
  fs.mkdirSync(dir, { recursive: true });
  let html;
  try {
    html = await get(base);
  } catch (e) {
    summary.push(`${site}: HTML 抓取失败 — ${e.message}`);
    continue;
  }
  fs.writeFileSync(path.join(dir, 'index.html'), html, 'utf8');

  const urls = cssUrls(html, base);
  let i = 0;
  let bytes = 0;
  for (const u of urls) {
    try {
      const css = await get(u);
      fs.writeFileSync(path.join(dir, `css_${i}.css`), css, 'utf8');
      bytes += Buffer.byteLength(css);
      i++;
    } catch (e) {
      summary.push(`${site}: 下载失败 ${u} — ${e.message}`);
    }
  }
  summary.push(`${site}: ${i} 个 CSS，${Math.round(bytes / 1024)}KB`);
}

console.log(summary.join('\n'));
console.log(`输出目录: ${OUT}`);
