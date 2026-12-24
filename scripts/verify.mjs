// 顺序运行。后台自测会短暂改写站点文案，不能和构建并行。
import { spawnSync } from 'node:child_process';

const scripts = [
  'verify-spec', 'verify-tokens', 'check-contrast', 'verify-css-layers',
  'verify-islands', 'verify-article', 'verify-pages', 'verify-links',
  'measure-dist', 'verify-admin',
];

for (const name of scripts) {
  console.log(`\n> ${name}`);
  const result = spawnSync(process.execPath, [`scripts/${name}.mjs`], {
    stdio: 'inherit',
    env: { ...process.env, ADMIN_HOST: '127.0.0.1' },
  });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}
