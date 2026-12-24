/**
 * 题解的平台定义 —— **唯一来源**。
 *
 * 三处共用这一份：
 *   · content.config.ts 的 platform 枚举（构建期校验 frontmatter）
 *   · /solutions/ 列表页的平台分栏与卡片角标
 *   · 题解详情页的 kind 标签
 * 后台 admin/ui.html 是纯 JS、引不到这个模块，所以那边把同一份键值写死在
 * 平台下拉里；scripts/verify-admin.mjs 会解析两处做一致性核对（漏改就报错）。
 *
 * 平台顺序决定「按题号排序」时的分组顺序 —— 不按题号把洛谷的 P1003 和
 * 力扣的 78 混在一起排是没有意义的（两个平台的编号体系互不相干）。
 * 只有 `other` 必须是最后一个：它是 platformOf() 认不出取值时的兜底。
 */
export const PLATFORM_KEYS = ['luogu', 'leetcode', 'nowcoder', 'other'] as const;

export type PlatformKey = (typeof PLATFORM_KEYS)[number];

/** 显示名、卡片角标与题目所在的域名（**可能有多个** —— 牛客的 acm 题库与
    practice 题库分属两个子域）。用 Record<PlatformKey, …> 是为了让漏写一个平台直接编译报错。 */
const META: Record<PlatformKey, { label: string; badge: string; hosts: string[] }> = {
  luogu: { label: '洛谷', badge: 'LUOGU', hosts: ['www.luogu.com.cn'] },
  leetcode: { label: '力扣', badge: 'LEETCODE', hosts: ['leetcode.cn'] },
  // 牛客：acm 题库在 ac.nowcoder.com/acm/problem/<数字>，
  //       practice（校招/面试题库）在 www.nowcoder.com/practice/<hash>，两个都要认。
  nowcoder: { label: '牛客', badge: 'NOWCODER', hosts: ['ac.nowcoder.com', 'www.nowcoder.com'] },
  other: { label: '其他', badge: 'OTHER', hosts: [] },
};

export const PLATFORMS = PLATFORM_KEYS.map((key) => ({ key, ...META[key] }));

export const platformOf = (key: string) =>
  PLATFORMS.find((p) => p.key === key) ?? PLATFORMS[PLATFORMS.length - 1];

/** 题号 → 可比较的数字。洛谷 P1003 → 1003，力扣 78 → 78，牛客 NC226282 → 226282；
    取不到数字（如 other 平台的自定义编号）就排到该平台分组内的最后 */
export function problemNumber(problem?: string): number {
  const m = String(problem ?? '').match(/\d+/);
  return m ? Number(m[0]) : Number.MAX_SAFE_INTEGER;
}

/**
 * 原题链接 —— 题解页上那个"查看原题 ↗"按钮指向哪里。
 *
 * 三种来源，优先级从高到低：
 *   ① frontmatter 的 `link`（显式指定，永远优先 —— 有它就不用推导）
 *   ② 按平台 + 题号推导（洛谷 / 牛客的题目网址是"域名 + 数字"的固定格式）
 *   ③ 推导不出来 → undefined，页面上不显示这个按钮
 *
 * ⚠️ 力扣推导不出来：它的网址是 /problems/<英文 slug>/，光有题号 78 拼不出
 *    `subsets`。所以 content.config.ts 里对 platform=leetcode **强制要求**
 *    写 `link`，构建期就报错，而不是让页面悄悄少一个按钮。
 *
 * 洛谷/牛客的网址格式已实测确认（无头浏览器逐个打开读过标题）：
 *   https://www.luogu.com.cn/problem/P1003    → P1003 [NOIP 2011 提高组] 铺地毯
 *   https://www.luogu.com.cn/problem/UVA11572 → UVA11572 唯一的雪花 Unique Snowflakes
 *   https://ac.nowcoder.com/acm/problem/226282 → 【模板】前缀和（NC226282）
 *
 * ⚠️ 洛谷的题号**不止 P 开头**：还有 B2001（入门题库）、CF1234A、SP1234、
 *    AT_abc123、UVA11572（远程评测）等。早先这里一律拼成 `P + 数字`，
 *    于是 `problem: UVA11572` 会得到 .../problem/P11572 —— 一个根本不存在的题。
 *    现在的规则是：题号以字母开头就**原样使用**，只有纯数字（如 `1003`）才补 P 前缀。
 */
export function problemUrl(platform: string, problem?: string, link?: string): string | undefined {
  if (link) return link;

  const id = String(problem ?? '').trim();
  if (!id) return undefined;

  if (platform === 'luogu') {
    if (/^[A-Za-z]/.test(id)) return `https://www.luogu.com.cn/problem/${id}`;
    const m = id.match(/\d+/);
    return m ? `https://www.luogu.com.cn/problem/P${m[0]}` : undefined;
  }

  if (platform === 'nowcoder') {
    const m = id.match(/\d+/);
    return m ? `https://ac.nowcoder.com/acm/problem/${m[0]}` : undefined;
  }

  return undefined;
}
