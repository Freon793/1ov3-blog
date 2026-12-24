/**
 * 包体探针 · React + Framer Motion
 *
 * 这个组件存在的唯一目的是把「引入 Framer Motion 要付多少字节」
 * 变成一个可重复测量的事实，而不是估算。
 *
 * 刻意使用 `LazyMotion` + `domAnimation` + `m`（而不是直接 import `motion`）：
 * 完整 motion 组件会把全部特性打进包，而 LazyMotion 只加载 domAnimation 特性集。
 * `strict` 会在误用 `motion.*` 时直接报错，防止后续代码无意间把体积吃回去。
 */
import { useRef } from 'react';
import { LazyMotion, domAnimation, m, useScroll, useTransform } from 'framer-motion';

export default function BundleProbe() {
  const ref = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({
    target: ref,
    offset: ['start end', 'end start'],
  });
  const y = useTransform(scrollYProgress, [0, 1], [48, -48]);
  const opacity = useTransform(scrollYProgress, [0, 0.5, 1], [0.35, 1, 0.35]);

  return (
    <LazyMotion features={domAnimation} strict>
      <div ref={ref} className="probe">
        <m.div style={{ y, opacity }} className="probe-row">
          <span className="probe-k">FRAMER MOTION</span>
          <span className="probe-v">useScroll + useTransform + LazyMotion(domAnimation)</span>
        </m.div>

        <m.div
          className="probe-bar"
          initial={{ clipPath: 'inset(0 100% 0 0)' }}
          whileInView={{ clipPath: 'inset(0 0% 0 0)' }}
          viewport={{ once: true, amount: 0.4 }}
          transition={{ duration: 1, ease: 'easeInOut' }}
        />
      </div>
    </LazyMotion>
  );
}
