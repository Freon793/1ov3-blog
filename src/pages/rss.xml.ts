import rss from '@astrojs/rss';
import { getCollection } from 'astro:content';
import type { APIContext } from 'astro';
import site from '../data/site.json';

/**
 * RSS：合并全部公开内容（影像/文章、题解、杂谈），按日期倒序。
 *
 * 以前只读 posts，导致 46 篇题解完全不在订阅源里、杂谈也漏掉。
 * 覆盖范围与首页/列表页一致：草稿一律不进；每类内容的详情页网址不同，分别拼。
 */
export async function GET(context: APIContext) {
  const posts = (await getCollection('posts')).filter((e) => !e.data.draft);
  const solutions = (await getCollection('solutions')).filter((e) => !e.data.draft);
  const essays = (await getCollection('essays')).filter((e) => !e.data.draft);

  const items = [
    ...posts.map((e) => ({
      title: e.data.title,
      pubDate: e.data.date,
      description: e.data.summary ?? '',
      link: `/posts/${e.id}/`,
    })),
    ...solutions.map((e) => ({
      title: e.data.title,
      pubDate: e.data.date,
      description: e.data.summary ?? '',
      link: `/solutions/${e.id}/`,
    })),
    ...essays.map((e) => ({
      title: e.data.title,
      pubDate: e.data.date,
      description: e.data.summary ?? '',
      link: `/essays/${e.id}/`,
    })),
  ].sort((a, b) => b.pubDate.valueOf() - a.pubDate.valueOf());

  return rss({
    title: site.brand,
    description: site.description,
    site: context.site ?? 'https://1ov3.me',
    items,
    customData: '<language>zh-cn</language>',
  });
}
