// 行尾规范化守卫 —— 部署前把待上传文件统一成 LF
//   用法: node scripts/lf.mjs [文件...]     缺省 = 全部受控文本文件（git ls-files）
//
// 为什么必须有这个脚本：
//   本机的系统级 gitconfig（C:/Program Files/Git/etc/gitconfig）里 core.autocrlf=true，
//   git 检出会把仓库里的 LF 文件在工作树上变成 CRLF。而服务器是 Linux、真相源全是 LF。
//   直接把本地工作树文件 scp 到服务器，就会把 \r 带进 .astro / .mjs / .css，
//   在容器里表现为莫名的解析报错或字符串尾部多余字符。
//
//   所以：**任何 scp 之前先跑这个脚本**。它只做 CRLF→LF，不碰二进制、不碰内容。
import fs from 'node:fs';
import { execSync } from 'node:child_process';

const args = process.argv.slice(2);
const files = args.length
  ? args
  : execSync('git ls-files', { encoding: 'utf8' }).trim().split('\n').filter(Boolean);

let fixed = 0;
let clean = 0;
let skipped = 0;
const fixedList = [];

for (const f of files) {
  let buf;
  try {
    buf = fs.readFileSync(f);
  } catch {
    skipped++;
    continue;
  }
  if (buf.includes(0)) {
    skipped++; // 二进制
    continue;
  }
  const s = buf.toString('utf8');
  if (!s.includes('\r\n')) {
    clean++;
    continue;
  }
  fs.writeFileSync(f, s.replace(/\r\n/g, '\n'), 'utf8');
  fixed++;
  fixedList.push(f);
}

console.log(`行尾规范化：改写 ${fixed} / 已干净 ${clean} / 跳过 ${skipped}`);
if (fixedList.length) {
  const show = fixedList.slice(0, 8).join(', ');
  console.log(`  改写文件：${show}${fixedList.length > 8 ? ` …（共 ${fixedList.length} 个）` : ''}`);
}
