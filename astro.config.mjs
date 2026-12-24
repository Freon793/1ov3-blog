// @ts-check
import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import react from '@astrojs/react';
import tailwindcss from '@tailwindcss/vite';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';

/**
 * 构建期剥掉 @font-face 里的非 woff2 源。
 *
 * 每个 @font-face 的 src 通常写成 woff2 → woff → ttf 三级回退，但浏览器
 * **只取第一个它支持的格式** —— 现代浏览器一律 woff2，后面两级永远不会被请求。
 * 而 Vite 会把 CSS 里出现的每个 url() 都当成需要产出的资源。
 *
 * 实测：KaTeX 因此带进 59 个字体文件共 1048KB，其中 woff 296KB + ttf 502KB
 * 全是死重（占 798KB）。剥掉之后 dist 更小，部署更快，
 * 测量脚本也不会把这些文件算进首屏。
 *
 * 代价：不再支持 IE/远古浏览器 —— 对本站（自建博客、访客用现代浏览器）可忽略。
 * @returns {import('vite').Plugin}
 */
function stripLegacyFontFormats() {
  return {
    name: 'strip-legacy-font-formats',
    enforce: 'pre',
    transform(code, id) {
      if (!id.endsWith('.css')) return null;
      const out = code
        .replace(/,\s*url\([^)]+\.woff\)\s*format\((["'])woff\1\)/g, '')
        .replace(/,\s*url\([^)]+\.ttf\)\s*format\((["'])truetype\1\)/g, '')
        .replace(/,\s*url\([^)]+\.otf\)\s*format\((["'])opentype\1\)/g, '');
      return out === code ? null : { code: out, map: null };
    },
  };
}

/**
 * 站点配置
 *
 * 设计原则：
 *  - output: 'static'  纯静态输出 —— 这是保障家宽 35Mbps 上行能扛住访问的关键
 *  - 所有资源走 Cloudflare 缓存，访客几乎不消耗本地上行
 *  - React 只以「岛」的形式出现在真正需要它的地方，不做全站水合；
 *    全局壳层（Lenis 平滑滚动、光标、滚动进度）保持原生实现，
 *    避免为每个页面附加一份 React 运行时开销。
 */
export default defineConfig({
  site: 'https://1ov3.me',
  output: 'static',

  build: {
    // 生成 /posts/xxx/index.html 形式，便于 Caddy 直接服务
    format: 'directory',
    inlineStylesheets: 'auto',
  },

  // 图片优化（自动压缩 + 转 WebP，直接省带宽）
  image: {
    service: { entrypoint: 'astro/assets/services/sharp' },
  },

  integrations: [
    sitemap({
      // /dev/* 是包体探针页，不进 sitemap
      filter: (page) => !page.includes('/dev/'),
    }),
    react(),
  ],

  /*
    预取策略。
    ⚠️ 实测：ClientRouter 的运行时里有一句 `ke({prefetchAll:true})` —— 也就是说
    **默认会对页面上所有链接启用 hover 预取**，且产物 HTML 里看不到任何痕迹
    （不注入 prefetch 脚本或属性），因此极易被忽略。

    本站源站是家宽上行（35Mbps）。Cloudflare 缓存未命中时预取请求会直接打到源站，
    在访客当前页面的资源还在下载时抢占上行带宽。所以关掉"预取全部"，
    改为按需：需要预取的链接单独加 data-astro-prefetch 属性。

    （prefetchAll 为 false 时 Astro 会注入设置脚本，其 ke() 调用先于 ClientRouter
     自己的调用；后者有"已初始化"标志，因此配置值生效。）
  */
  prefetch: {
    prefetchAll: false,
    defaultStrategy: 'hover',
  },

  // 代码高亮：Astro 默认用 Shiki 的 github-dark（背景 #24292e 的蓝灰），
  // 与本站「纯黑底 + 青绿强调」的调色板冲突。
  // 改用 Shiki 的 css-variables 特殊主题 —— 颜色全部来自 CSS 变量，
  // 于是代码块跟随 data-theme 切换，且颜色与其他元素同源（见 tokens.css 的 --shiki-*）。
  //
  // 数学公式：remark-math 负责解析 $...$ 与 $$...$$，rehype-katex 负责渲染成 HTML。
  // 对题解这类内容几乎是必需的 —— 不装的话 $a, b$ 会原样显示成字面量。
  markdown: {
    shikiConfig: {
      theme: 'css-variables',
    },
    remarkPlugins: [remarkMath],
    rehypePlugins: [
      // throwOnError: false —— 公式写错时只在该处标红，不让整页构建失败
      [rehypeKatex, { throwOnError: false, strict: false }],
    ],
  },

  vite: {
    plugins: [stripLegacyFontFormats(), tailwindcss()],
  },

  compressHTML: true,
});
