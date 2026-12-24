import { defineCollection, z, type ImageFunction } from 'astro:content';
import { glob } from 'astro/loaders';

import { PLATFORM_KEYS, problemUrl } from './utils/solutions';

/**
 * 内容集合定义
 *
 * 集合 = 站点的一级分类，**必须与顶部导航、首页区块三处一致**：
 *   posts     —— 文章 / 影像（技术笔记、记录）  02
 *   solutions —— 题解（洛谷 / 力扣 / 其他）      03
 *   essays    —— 杂谈（随笔、想法）             04
 *   pages     —— 独立页面（关于等）             05
 *
 * 曾经的 projects（项目）集合已删除：它不在导航里，却出现在首页区块与后台入口中，
 * 三处口径不一致。要恢复就把这里、导航、首页区块、后台集合列表一起加回来。
 */

const baseSchema = z.object({
  title: z.string(),
  date: z.coerce.date(),
  updated: z.coerce.date().optional(),
  summary: z.string().optional(),
  tags: z.array(z.string()).default([]),
  draft: z.boolean().default(false),
  pinned: z.boolean().default(false),
  /** 序号，用于卡片左上角的编号显示 */
  order: z.number().optional(),
});

/**
 * 一张照片 = 一个场景，可能有两/三个版本：
 *   src   实拍照片（必有）
 *   ink   钢笔淡彩插画（可选；详情页的"显影切换"用它）
 *   card  旅行票根卡（可选；列表与首页的卡片直接用它）
 *
 * image() 由 Astro 在调用 schema 时注入（content layer 的写法：schema 是个函数，
 * 参数里才有 image —— 不是从 astro:content 直接 import 的，实测那一版没有这个导出）。
 * 它会在构建期校验文件真的存在、且类型可处理 —— 路径写错立刻报错，
 * 而不是等到线上出现空白图。
 */
const photoSchema = (image: ImageFunction) =>
  z.object({
    src: image(),
    ink: image().optional(),
    card: image().optional(),
    /** 无障碍描述，必填 */
    alt: z.string(),
    /** 场景名（卡片与计数器上显示） */
    title: z.string(),
    /** 一句说明（详情页图下） */
    caption: z.string().optional(),
  });

/**
 * 文章
 *
 * 同一个集合承载两种内容，按 photos 是否为空分支渲染：
 *   · 有 photos → 「一次行程」的相册（detail 用 AlbumLayout）
 *   · 无 photos → 普通文字文章（detail 用 EntryLayout）
 * 这样不用新增分类，导航/首页/后台三处口径也不变。
 */
const posts = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/posts' }),
  schema: ({ image }) =>
    baseSchema.extend({
      /** 拍摄地点，如「济南 · 大明湖」 */
      location: z.string().optional(),
      /** 相册的门票头图（通常是其中一张票根卡） */
      ticket: image().optional(),
      photos: z.array(photoSchema(image)).default([]),
    }),
});

/** 杂谈 */
const essays = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/essays' }),
  schema: baseSchema,
});

/**
 * 题解（洛谷 / 力扣 / 牛客 / 其他）
 *
 * 这个集合原来叫 luogu、只收洛谷题，网址是 /luogu/。2026-10 改成题解聚合：
 *   集合 solutions/  导航 SOLUTIONS  网址 /solutions/  旧网址在 Caddy 上 301。
 * platform 是**必填**的枚举 —— 列表页要靠它分平台筛选与排序；
 * 缺省会静默把力扣的题算成洛谷的，所以宁可让构建报错。
 *
 * 原题链接：洛谷与牛客的题目网址是"域名 + 数字"的固定格式，由 problemUrl()
 * 从 platform + problem 推出来，不必每篇都填；**力扣推不出来**（它的网址是
 * /problems/<英文 slug>/，光有题号拼不出 slug），所以下面用 superRefine
 * 强制力扣题解必须写 `link` —— 构建期报错，好过页面上悄悄少一个按钮。
 */
const solutions = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/solutions' }),
  schema: baseSchema
    .extend({
      /** 平台：luogu 洛谷 / leetcode 力扣 / nowcoder 牛客 / other 其他 */
      platform: z.enum(PLATFORM_KEYS),
      /** 题号，如 P1003 / 78 / NC226282 */
      problem: z.string().optional(),
      /** 难度，如 普及- / 提高+ / 中等 */
      difficulty: z.string().optional(),
      /** 原题链接。留空则按平台推导（力扣必须显式填，见下） */
      link: z.string().url().optional(),
    })
    .superRefine((data, ctx) => {
      if (!data.link && !problemUrl(data.platform, data.problem)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['link'],
          message:
            data.platform === 'leetcode'
              ? '力扣题解必须填 link（如 https://leetcode.cn/problems/subsets/）—— 力扣网址含英文 slug，无法从题号推导'
              : `${data.platform} 平台的题解无法自动推导原题链接，请填 link 或补上 problem（数字题号）`,
        });
      }
    }),
});

/**
 * 独立页面（关于页等）
 * 长文正文用 Markdown 写，结构化数据（规格表）放 frontmatter，
 * 这样后台可以用同一套编辑器处理，不用改代码。
 */
const pages = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/pages' }),
  schema: z.object({
    title: z.string(),
    sub: z.string().optional(),
    hudLabel: z.string().optional(),
    lede: z.string().optional(),
    specs: z
      .array(
        z.object({
          k: z.string(),
          v: z.string(),
          s: z.string().optional(),
        }),
      )
      .default([]),
    updated: z.coerce.date().optional(),
  }),
});

/**
 * 测试夹具（排版样稿）—— 不属于任何公开内容集合。
 * 只由 /dev/entry-fixture/ 渲染，供 verify-pages 核对文章详情页契约；
 * 放在 tests/fixtures 而不是 src/content，清理公开样稿时就不会把测试数据一起删掉。
 */
const fixtures = defineCollection({
  loader: glob({ pattern: '*.md', base: './tests/fixtures' }),
  schema: baseSchema,
});

export const collections = { posts, essays, solutions, pages, fixtures };
