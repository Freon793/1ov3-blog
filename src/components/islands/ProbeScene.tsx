/**
 * 包体探针 · Three.js
 *
 * 目的：验证 three 能否只被真正需要它的页面按需加载，
 * 并量化一个「零贴图、零模型、程序化生成」的最小场景究竟有多大。
 *
 * 三条纪律（对应 PLAN.md 的 3D 预算）：
 *  1. 动态 import —— three 必须落在独立 chunk，不进任何页面的首屏
 *  2. dpr 上限 1.5、关闭 antialias —— 靠 CSS 缩放掩盖锯齿，省 GPU
 *  3. prefers-reduced-motion / 触屏窄屏下直接不建场景，降级为 CSS 网格
 */
import { useEffect, useRef } from 'react';

export default function ProbeScene() {
  const host = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = host.current;
    if (!el) return;

    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce) {
      el.dataset.degraded = 'reduced-motion';
      return;
    }

    let cancelled = false;
    let raf = 0;
    let cleanup = () => {};

    (async () => {
      const THREE = await import('three');
      if (cancelled || !el) return;

      const renderer = new THREE.WebGLRenderer({ antialias: false, alpha: true });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
      el.appendChild(renderer.domElement);

      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(48, 1, 0.1, 100);
      camera.position.set(0, 1.6, 6);
      camera.lookAt(0, 0, 0);

      // 线框网格：手写 BufferGeometry，避免引入 GridHelper 之外的额外依赖
      const SIZE = 12;
      const DIV = 16;
      const pts: number[] = [];
      for (let i = 0; i <= DIV; i++) {
        const t = -SIZE / 2 + (SIZE / DIV) * i;
        pts.push(-SIZE / 2, 0, t, SIZE / 2, 0, t);
        pts.push(t, 0, -SIZE / 2, t, 0, SIZE / 2);
      }
      const gridGeo = new THREE.BufferGeometry();
      gridGeo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
      const grid = new THREE.LineSegments(
        gridGeo,
        new THREE.LineBasicMaterial({ color: 0x4fe3c1, transparent: true, opacity: 0.22 })
      );
      scene.add(grid);

      // 程序化粒子：位置在顶点着色器之外生成，不占下载体积
      const COUNT = 1200;
      const pos = new Float32Array(COUNT * 3);
      for (let i = 0; i < COUNT; i++) {
        pos[i * 3] = (Math.random() - 0.5) * SIZE;
        pos[i * 3 + 1] = Math.random() * 4;
        pos[i * 3 + 2] = (Math.random() - 0.5) * SIZE;
      }
      const pGeo = new THREE.BufferGeometry();
      pGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      const points = new THREE.Points(
        pGeo,
        new THREE.PointsMaterial({ color: 0x18d1ff, size: 0.035, transparent: true, opacity: 0.8 })
      );
      scene.add(points);

      const resize = () => {
        const w = el.clientWidth || 1;
        const h = el.clientHeight || 1;
        renderer.setSize(w, h, false);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
      };
      resize();
      const ro = new ResizeObserver(resize);
      ro.observe(el);

      const onPointer = (e: PointerEvent) => {
        const r = el.getBoundingClientRect();
        pointer.x = ((e.clientX - r.left) / r.width) * 2 - 1;
        pointer.y = ((e.clientY - r.top) / r.height) * 2 - 1;
      };
      const pointer = { x: 0, y: 0 };
      window.addEventListener('pointermove', onPointer, { passive: true });

      const clock = new THREE.Clock();
      let visible = true;
      const io = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; }, { threshold: 0 });
      io.observe(el);

      const tick = () => {
        raf = requestAnimationFrame(tick);
        if (!visible || document.hidden) return; // 离屏或切后台即停
        const t = clock.getElapsedTime();
        grid.position.y = Math.sin(t * 0.5) * 0.15;
        points.rotation.y = t * 0.04;
        camera.position.x += (pointer.x * 0.6 - camera.position.x) * 0.04;
        camera.position.y += (1.6 + pointer.y * -0.3 - camera.position.y) * 0.04;
        camera.lookAt(0, 0.4, 0);
        renderer.render(scene, camera);
      };
      tick();

      cleanup = () => {
        cancelAnimationFrame(raf);
        io.disconnect();
        ro.disconnect();
        window.removeEventListener('pointermove', onPointer);
        gridGeo.dispose();
        pGeo.dispose();
        (grid.material as InstanceType<typeof THREE.Material>).dispose?.();
        (points.material as InstanceType<typeof THREE.Material>).dispose?.();
        renderer.dispose();
        renderer.domElement.remove();
      };
    })();

    return () => {
      cancelled = true;
      cleanup();
    };
  }, []);

  return <div ref={host} className="probe3d" aria-hidden="true" />;
}
