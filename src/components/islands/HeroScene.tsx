/**
 * HeroScene —— 首页 3D 场景（React 岛）
 *
 * 成本（P0-2 实测）：React DOM 运行时 56.7KB + three 152.1KB ≈ 209KB brotli。
 * 这是全站最贵的一笔支出，所以加载条件被压到最严：
 *
 *   client:media="(min-width: 768px) and (prefers-reduced-motion: no-preference)"
 *
 * 把「要不要加载」交给浏览器的媒体查询引擎判断，而不是用 JS 事后判断。
 * 窄屏用户与开了减少动效的用户**一个字节都不会下载**，而不是下载完再降级。
 *
 * 场景纪律（对应 PLAN §3 的 3D 预算）：
 *   · 零贴图、零模型 —— 全部程序化生成，下载体积只有 three 本体
 *   · dpr 上限 1.5、关闭 antialias —— 靠 CSS 缩放掩盖锯齿
 *   · 无任何后处理 —— 假辉光交给 CSS
 *   · 离屏或切后台立即停 rAF
 */
import { useEffect, useRef } from 'react';

export default function HeroScene() {
  const host = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = host.current;
    if (!el) return;

    let cancelled = false;
    let raf = 0;
    let cleanup = () => {};

    (async () => {
      let THREE: typeof import('three');
      try {
        THREE = await import('three');
      } catch {
        return;
      }
      if (cancelled || !el) return;

      let renderer: import('three').WebGLRenderer;
      try {
        renderer = new THREE.WebGLRenderer({ antialias: false, alpha: true, powerPreference: 'low-power' });
      } catch {
        el.dataset.degraded = 'no-webgl';
        return;
      }

      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
      renderer.setClearAlpha(0);
      el.appendChild(renderer.domElement);

      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(46, 1, 0.1, 120);
      camera.position.set(0, 2.4, 9);
      camera.lookAt(0, 0.6, 0);

      /* ── 地面网格：手写 BufferGeometry，比 GridHelper 更省也更可控 ── */
      const SIZE = 40;
      const DIV = 26;
      const grid: number[] = [];
      for (let i = 0; i <= DIV; i++) {
        const t = -SIZE / 2 + (SIZE / DIV) * i;
        grid.push(-SIZE / 2, 0, t, SIZE / 2, 0, t);
        grid.push(t, 0, -SIZE / 2, t, 0, SIZE / 2);
      }
      const gridGeo = new THREE.BufferGeometry();
      gridGeo.setAttribute('position', new THREE.Float32BufferAttribute(grid, 3));
      const gridMat = new THREE.LineBasicMaterial({
        color: new THREE.Color(0x4fe3c1),
        transparent: true,
        opacity: 0.18,
      });
      const gridMesh = new THREE.LineSegments(gridGeo, gridMat);
      gridMesh.position.y = -1.2;
      scene.add(gridMesh);

      /* ── 竖直光柱：几条细线，用极低成本做出"信号塔"感 ── */
      const beams: number[] = [];
      for (let i = 0; i < 7; i++) {
        const x = (Math.random() - 0.5) * 26;
        const z = (Math.random() - 0.5) * 26;
        const h = 3 + Math.random() * 6;
        beams.push(x, -1.2, z, x, -1.2 + h, z);
      }
      const beamGeo = new THREE.BufferGeometry();
      beamGeo.setAttribute('position', new THREE.Float32BufferAttribute(beams, 3));
      const beamMat = new THREE.LineBasicMaterial({
        color: new THREE.Color(0x18d1ff),
        transparent: true,
        opacity: 0.28,
      });
      const beamMesh = new THREE.LineSegments(beamGeo, beamMat);
      scene.add(beamMesh);

      /* ── 粒子：位置全部程序化生成，不占下载体积 ── */
      const COUNT = 900;
      const pos = new Float32Array(COUNT * 3);
      for (let i = 0; i < COUNT; i++) {
        pos[i * 3] = (Math.random() - 0.5) * SIZE * 0.8;
        pos[i * 3 + 1] = Math.random() * 7 - 1;
        pos[i * 3 + 2] = (Math.random() - 0.5) * SIZE * 0.8;
      }
      const pGeo = new THREE.BufferGeometry();
      pGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      const pMat = new THREE.PointsMaterial({
        color: new THREE.Color(0x4fe3c1),
        size: 0.045,
        transparent: true,
        opacity: 0.55,
        sizeAttenuation: true,
      });
      const points = new THREE.Points(pGeo, pMat);
      scene.add(points);

      /* ── 尺寸 ── */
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

      /* ── 指针视差：只读，不做事件穿透 ── */
      const pointer = { x: 0, y: 0 };
      const onPointer = (e: PointerEvent) => {
        pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
        pointer.y = (e.clientY / window.innerHeight) * 2 - 1;
      };
      window.addEventListener('pointermove', onPointer, { passive: true });

      /* ── 离屏 / 切后台即停 ── */
      let visible = true;
      const io = new IntersectionObserver(([entry]) => {
        visible = entry.isIntersecting;
      }, { threshold: 0 });
      io.observe(el);

      const heroEl = el.closest('.hero');
      const clock = new THREE.Clock();

      const tick = () => {
        raf = requestAnimationFrame(tick);
        if (!visible || document.hidden) return;

        const t = clock.getElapsedTime();

        // 滚动进度：驱动相机后退与整体淡出，与 CSS 视差同源
        let p = 0;
        if (heroEl) {
          const rect = heroEl.getBoundingClientRect();
          p = Math.min(1, Math.max(0, -rect.top / Math.max(1, rect.height)));
        }

        camera.position.x += (pointer.x * 1.1 - camera.position.x) * 0.035;
        camera.position.y += (2.4 - pointer.y * 0.5 + p * 1.6 - camera.position.y) * 0.035;
        camera.position.z += (9 + p * 5 - camera.position.z) * 0.04;
        camera.lookAt(0, 0.6 - p * 0.8, 0);

        gridMesh.position.z = (t * 0.35) % (SIZE / DIV);
        points.rotation.y = t * 0.02;
        beamMat.opacity = 0.2 + Math.sin(t * 0.8) * 0.08;
        gridMat.opacity = 0.18 * (1 - p * 0.7);

        renderer.render(scene, camera);
      };
      tick();

      cleanup = () => {
        cancelAnimationFrame(raf);
        io.disconnect();
        ro.disconnect();
        window.removeEventListener('pointermove', onPointer);
        gridGeo.dispose();
        beamGeo.dispose();
        pGeo.dispose();
        gridMat.dispose();
        beamMat.dispose();
        pMat.dispose();
        renderer.dispose();
        renderer.domElement.remove();
      };

      el.dataset.ready = '1';
    })();

    return () => {
      cancelled = true;
      cleanup();
    };
  }, []);

  return <div ref={host} className="hero-scene-host" />;
}
