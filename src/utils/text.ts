import site from '../data/site.json';

/**
 * 文案变量替换
 * 支持 {{year}} / {{buildTime}} / {{uptime}} / {{brand}}
 */
export function t(s: string | undefined | null): string {
  if (!s) return '';
  const now = new Date();
  const days = daysSinceBeijing(site.uptimeFrom, now.valueOf());

  return s
    .replace(/\{\{year\}\}/g, String(now.getFullYear()))
    .replace(/\{\{buildTime\}\}/g, now.toISOString().slice(0, 16).replace('T', ' '))
    .replace(/\{\{uptime\}\}/g, String(days))
    .replace(/\{\{brand\}\}/g, site.brand);
}

/**
 * 服务器运行天数 —— 按北京时间的「日历日」相减。
 *
 * 为什么不用 Date.now() - boot：那算的是 24 小时周期，跨零点后不会立刻 +1；
 * 而页面上写的是「第 N 天」，用户看的是日期差（9 月 26 日到 12 月 24 日 = 89 天）。
 * 构建只在发布时发生，所以这个值还需要在客户端按当前日期刷新（见 motion.js 的 initCount）。
 */
export function daysSinceBeijing(from: string, now = Date.now()): number {
  const boot = new Date(from + 'T00:00:00+08:00').valueOf();
  // 把「现在」映射到北京时间当天 00:00 的时间戳
  const today = Math.floor((now + 8 * 3600000) / 86400000) * 86400000 - 8 * 3600000;
  return Math.max(1, Math.round((today - boot) / 86400000));
}

/** 服务器运行天数（构建时初始值；客户端会按北京时间刷新） */
export function uptimeDays(): number {
  return daysSinceBeijing(site.uptimeFrom);
}

/**
 * 阅读时长估算（分钟）—— 按正文实际长度，而不是「标题数 × 系数」。
 *
 * 规则：中文 350 字/分钟、英文与数字单词 200 词/分钟、代码行 30 行/分钟。
 * 代码单独算，因为逐行读代码比读同字符数的散文慢得多。
 * 没有正文时退回 1 分钟；调用方没有传 body 时由 EntryLayout 用标题数兜底。
 */
export function readingMinutes(markdown: string | undefined): number {
  const src = String(markdown || '');
  let codeLines = 0;
  const prose = src.replace(/```[^\n]*\n([\s\S]*?)```/g, (_m, code: string) => {
    const lines = code.split('\n').filter((l) => l.trim().length > 0);
    codeLines += lines.length;
    return '\n';
  });
  // 去掉 Markdown 标记与链接地址，只留下真正读到的文字
  const plain = prose
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[#>*_`~|-]/g, ' ');
  const cjk = (plain.match(/[\u3400-\u9fff]/g) || []).length;
  const words = (plain.match(/[A-Za-z0-9][A-Za-z0-9'._-]*/g) || []).length;
  const minutes = cjk / 350 + words / 200 + codeLines / 30;
  return Math.max(1, Math.round(minutes));
}
