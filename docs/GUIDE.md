# 本地开发与写作

## 运行站点

使用 Node.js 24 和 npm，在根目录运行 `npm ci`、`npm run dev`。根目录的 `.npmrc` 和锁文件沿用项目使用的 npm 镜像。首次安装需要网络。开发服务器和预览命令使用项目已有的全接口监听参数，请在可信的开发环境中使用。如只需本机访问，运行 `npx astro dev --host 127.0.0.1`。

主页、题解筛选、相册和主题切换均可在本地查看。修改配置或内容后，用 `npm run build` 生成 `dist/`，再运行 `npm run preview`。输出是静态文件，生产环境的旧网址跳转、缓存和错误页由托管服务配置；错误页需要在 Caddy 里加 `handle_errors`，见 [404 配置](CADDY-404.md)。

## 目录与内容

| 要修改的内容 | 文件或目录 |
| --- | --- |
| 品牌、首页、导航、社交链接、动效开关 | `src/data/site.json` |
| 影像与普通手记 | `src/content/posts/` |
| 算法题解和新建模板 | `src/content/solutions/`、`admin/templates/solutions.md` |
| 杂谈、关于页 | `src/content/essays/`、`src/content/pages/about.md` |
| 字段校验与题目平台规则 | `src/content.config.ts`、`src/utils/solutions.ts` |
| 主题颜色、版式、相册样式 | `src/styles/` |
| 页面路由与内容布局 | `src/pages/`、`src/layouts/` |
| 站点交互与 React 组件 | `src/scripts/motion.js`、`src/components/islands/` |

题解文件名决定网址。例如 `src/content/solutions/p1003.md` 对应 `/solutions/p1003/`。新增题解请从模板复制一份，使用小写文件名。下例是最小草稿。

```markdown
---
title: "P1003 铺地毯"
date: "2026-10-01"
platform: luogu
problem: P1003
tags: [模拟]
draft: true
---

## 思路

按铺设顺序倒序检查覆盖关系。
```

- 平台取值为 `luogu`、`leetcode`、`nowcoder`、`other`。无法推导原题地址时填写 `link`，力扣题解必须提供完整链接。
- 相册以一次行程为单位。每一项 `photos` 至少包含 `src`、`alt` 和 `title`，可另配 `ink` 插画和 `card` 票根。图片路径相对 Markdown 文件。
- 正文公式使用 `$...$` 和 `$$...$$`。修改文章标题后检查目录锚点，修改题号后检查原题按钮。
- `draft: true` 仅控制站点构建。已经纳入 Git 的草稿、图片和旧版本仍可随仓库公开。私密内容请保存在仓库外。

## 可选的本机后台

只看网页可跳过本节。将 `.env.example` 复制为 `.env.local`，保留示例的本机监听地址与独立预览目录。随后执行 `npm run admin:local`，打开 <http://127.0.0.1:4000/>。初始密码在本机终端显示。请勿分享后台日志或配置文件。

后台直接写入本工作区。后台与命令行发布共用 `admin/sync-site.mjs`。产物通过自检并复制成功后，脚本递归移除新版本已下架的 `index.html` 和因此变空的目录。上传目录、隐藏目录、旧哈希资源和其他文件会保留。只将 `SITE_OUT` 指向专用目录，避免使用项目根目录、桌面或其他存有资料的目录。原有 `npm run admin` 供已配置网络隔离和挂载的部署环境使用。

## 检查与故障定位

| 操作 | 作用 |
| --- | --- |
| `npm run check` | Astro 和 TypeScript 诊断 |
| `npm run build` | 生成静态产物、图片与站点地图 |
| `npm run verify` | 检查现有产物、设计基准、站内链接、体积和后台 |
| `npm test` | 按上表顺序执行完整本地检查 |
| `node scripts/verify-ui.mjs http://127.0.0.1:4321` | 在已有预览服务上测试浏览器交互，端口按实际输出调整 |

后台自测启动临时进程并临时改写站点配置，测试期间请暂停后台编辑。浏览器脚本缺少 Edge 或 Chrome 时会跳过。云端工作流不访问生产站点，线上缓存和真实路由需要在发布后单独验证。

类型检查固定了检查器及语言服务版本。升级时先在新工作目录执行 `npm ci` 和 `npm test`，确认 Astro 文件能实际转换并完成诊断。视觉规范见 [SPEC](SPEC.md)，历史预算见 [PLAN 第 3 节](PLAN.md)，相册设计沿革见 [影像计划](PLAN-PHOTOS.md)。
