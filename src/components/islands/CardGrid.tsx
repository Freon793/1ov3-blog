/**
 * CardGrid —— 文章/项目卡片的 React 岛
 *
 * 为什么把整张网格做成一个岛，而不是每张卡一个岛：
 *   Astro 会为**每个岛实例**建一个 React root。一卡一岛 = N 个 root，
 *   运行时内存与调度开销随卡片数线性增长；一个岛包住整张网格只有 1 个 root。
 *
 * 水合门控（与 P1 的 HeroScene 同一思路：把"要不要加载"交给浏览器判断）：
 *   client:media = (any-hover: hover) and (prefers-reduced-motion: no-preference)
 *   倾斜与聚光只对**真有指针悬停**的设备有意义，触屏设备一个字节都不下载。
 *   `any-hover` 也正是 SPEC 里官网门控 hover 效果用的媒体特性（实测 78 次）。
 *
 * ⚠️ 这里刻意**不使用 Framer Motion 的 initial/animate 做入场动效**，原因是个真陷阱：
 *   Framer Motion 会把 initial 的样式写进 SSR 输出（例如 style="opacity:0"）。
 *   而本岛在触屏设备上永不水合 —— 那些设备就会永远看到透明度 0 的隐形卡片，
 *   且没有任何报错。入场揭示因此留在 motion.js + [data-reveal]（纯 CSS 过渡，
 *   全设备可用、无 JS 也能优雅降级）。Framer Motion 只负责它真正擅长且
 *   真的需要指针的部分：悬停倾斜与聚光跟随。
 *
 * SSR：Astro 会把卡片渲染成静态 HTML（SEO 与无 JS 环境可用），水合只加交互。
 */
import { useRef } from 'react';
import {
  LazyMotion,
  MotionConfig,
  domAnimation,
  m,
  useMotionValue,
  useSpring,
  useTransform,
} from 'framer-motion';

export interface CardItem {
  href: string;
  index: number;
  kind: string;
  title: string;
  summary?: string;
  /** 已在 Astro 侧格式化好，避免在这里再引日期逻辑 */
  date: string;
  meta: string[];
  /**
   * 附加到卡片外层 wrapper 上的 data-* 属性。
   * 题解页的筛选/排序由 motion.js 的 initSolutions() 直接读这些属性操作 DOM
   * （而不是把列表整块搬进 React 状态）—— 这样 SSR 出来的列表**就是**要发给
   * 无 JS 用户的完整列表，水合与否都不影响"能不能看到题解"，
   * 也不需要 React 去重排节点（避免与增量渲染打架）。
   */
  data?: Record<string, string>;
}

/** 倾斜上限：超过 8° 会让人产生"卡片在飘"的不适感 */
const MAX_TILT = 6;

function Card({ item, i }: { item: CardItem; i: number }) {
  const mx = useMotionValue(0.5);
  const my = useMotionValue(0.5);
  // 弹簧让指针离开后平滑归位，而不是硬停在倾斜角上
  const sx = useSpring(mx, { stiffness: 240, damping: 28, mass: 0.6 });
  const sy = useSpring(my, { stiffness: 240, damping: 28, mass: 0.6 });

  const rotateY = useTransform(sx, [0, 1], [-MAX_TILT, MAX_TILT]);
  const rotateX = useTransform(sy, [0, 1], [MAX_TILT, -MAX_TILT]);

  // 聚光跟随指针 —— 与 P1 的全局聚光同一语言，作用域限定在卡片内
  const spot = useTransform(
    [sx, sy],
    ([x, y]: number[]) =>
      `radial-gradient(240px circle at ${(x * 100).toFixed(1)}% ${(y * 100).toFixed(1)}%, ` +
      `color-mix(in srgb, var(--acc) 13%, transparent), transparent 68%)`
  );

  const onMove = (e: React.PointerEvent<HTMLAnchorElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    mx.set((e.clientX - r.left) / r.width);
    my.set((e.clientY - r.top) / r.height);
  };
  const onLeave = () => {
    mx.set(0.5);
    my.set(0.5);
  };

  const pad = String(item.index).padStart(2, '0');

  return (
    // 入场揭示交给 motion.js 的 IntersectionObserver（data-reveal → .is-in）
    <div data-reveal data-delay={String(Math.min(6, i + 1))} {...(item.data ?? {})}>
      <m.a
        href={item.href}
        className="card card-scan"
        style={{ rotateX, rotateY, transformPerspective: 900 }}
        onPointerMove={onMove}
        onPointerLeave={onLeave}
      >
        <m.span className="card-spot" style={{ backgroundImage: spot }} aria-hidden="true" />

        <div className="card-top">
          <span className="card-idx">
            {item.kind}/{pad}
          </span>
          <span>{item.date}</span>
        </div>

        <h3 className="card-title">{item.title}</h3>

        {item.summary ? <p className="card-desc">{item.summary}</p> : null}

        {item.meta.length > 0 ? (
          <div className="card-foot">
            {item.meta.map((mm) => (
              <span key={mm}>{mm}</span>
            ))}
          </div>
        ) : null}
      </m.a>
    </div>
  );
}

interface Props {
  items: CardItem[];
  /** 宽屏时是否两列 */
  two?: boolean;
}

export default function CardGrid({ items, two = true }: Props) {
  return (
    <MotionConfig reducedMotion="user">
      <LazyMotion features={domAnimation} strict>
        <div className={two ? 'posts two' : 'posts'}>
          {items.map((it, i) => (
            <Card key={it.href} item={it} i={i} />
          ))}
        </div>
      </LazyMotion>
    </MotionConfig>
  );
}
