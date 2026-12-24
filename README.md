# 1OV3 Blog

[![Blog checks](https://github.com/Freon793/1ov3-blog/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/Freon793/1ov3-blog/actions/workflows/ci.yml)

Freon 的个人博客，记录算法题解、旅行影像和随笔。页面由 Astro 生成静态文件，文章使用 Markdown 编写，日常维护可选择本地编辑或配套后台。

[访问博客](https://1ov3.me/)　[源码仓库](https://github.com/Freon793/1ov3-blog)　[开发与写作](docs/GUIDE.md)　[参与贡献](CONTRIBUTING.md)　[内容与授权](NOTICE.md)

![深色主题下的 1OV3 博客首页，青绿网格背景与题解入口](docs/assets/home.png)

## 从哪里开始

- **读题解**　按平台、题号、标题和标签检索。详情页支持数学公式、代码高亮、目录与原题链接。
- **看影像**　从票根进入相册，可在实拍和插画之间切换。照片与说明由同一份 Markdown 维护。
- **改界面**　主题颜色集中在 `src/styles/tokens.css`。首页场景和卡片交互按设备条件加载，正文静态生成。

## 本地运行

推荐 Node.js 24，仓库包含 npm 锁文件。在项目根目录执行以下命令，无需 Debian、数据库或云端账号。

```sh
npm ci
npm run dev
```

打开终端打印的本地地址，默认是 <http://localhost:4321/>。开发服务默认监听所有网卡。只需本机预览时可改用 `npx astro dev --host 127.0.0.1`。

```sh
npm test
npm run preview
```

`npm test` 包含类型检查、静态构建和十项项目检查。构建产物在 `dist/`。预览服务读取最近一次构建结果。可选后台的配置见[本机后台说明](docs/GUIDE.md#可选的本机后台)。

## 项目结构

| 目录 | 用途 |
| --- | --- |
| `src/content/`、`src/assets/` | 题解、文章、杂谈、关于页及相册素材 |
| `src/pages/`、`src/layouts/` | 页面路由、布局、RSS |
| `src/components/`、`src/scripts/`、`src/styles/` | 组件、交互、主题与动效 |
| `admin/` | 可选的 Express 文件编辑后台 |
| `public/` | 网站图标、爬虫规则等静态资源 |
| `scripts/` | 构建检查、浏览器验证和体积测量 |
| `docs/` | 写作指南、设计依据和历史方案 |

## 项目状态

这是个人站点的源码快照。2026-12 体检中的问题已修复：窄屏正文越界、筛选后返回列表异常、相册首次放大空白、真实 404 的空白正文（Caddy `handle_errors` 已配置，见 [404 配置](docs/CADDY-404.md)）、首页数字失真、公开样稿与 RSS 漏收题解。

公开内容目前是 46 篇题解与济南相册；剩余的两篇手记、两篇杂谈是 `draft: true` 的排版样稿，不会进入构建。文章详情的版式测试改用 `tests/fixtures/typography-showcase.md` 与 `/dev/entry-fixture/` 这组独立夹具，不再依赖公开样稿。后续功能清单见 [路线图](docs/ROADMAP.md)。

站点使用拒收录设置，公开源码会让仓库中的内容和原始素材可见。仓库未授予通用开源许可，具体范围见 [NOTICE](NOTICE.md)。报告问题前请阅读[反馈说明](SECURITY.md)。
