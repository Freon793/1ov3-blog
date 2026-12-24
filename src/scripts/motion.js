/**
 * 动效引擎 —— 原生 JS，无依赖
 *
 * 为什么这一层不用 React：
 *   P0-2 实测 React DOM 运行时 = 56.7KB brotli，且**每个水合的岛都要付一次**。
 *   本文件做的全是命令式 DOM 操作（写 CSS 变量、加 class、IntersectionObserver），
 *   React 在这里只提供语法糖，却会让每一个页面首屏白付 56.7KB。
 *   需要 Framer Motion / three 的交互另有 React 岛承载。
 *
 * ⚠️ 重入性（P4 引入客户端导航后的关键约束）：
 *   BaseLayout 用了 Astro 的 ClientRouter，导航时 DOM 会被整体替换。
 *   若本文件只在 DOMContentLoaded 初始化一次，**导航一次之后所有交互都会静默失效**
 *   —— 旧 observer 盯着已被移除的节点，新页面没有任何绑定，且不报错。
 *   所以每个模块都登记清理函数，每次 astro:page-load 先 teardown 再重新初始化。
 *
 * 所有效果都可以在后台「站点设置 → 动效开关」里单独关闭。
 */
(function () {
  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var hoverable =
    window.matchMedia('(any-hover: hover)').matches &&
    window.matchMedia('(pointer: fine)').matches;

  /* 读取后台配置的动效开关 */
  var fx = {};
  try {
    var node = document.getElementById('site-effects');
    if (node) fx = JSON.parse(node.textContent || '{}');
  } catch (e) {}
  function on(name) { return fx[name] !== false; }

  /* ── 清理登记：每次重新初始化前先跑一遍，避免监听器与 observer 累积 ── */
  var cleanups = [];
  function cleanup(fn) { cleanups.push(fn); }
  function teardown() {
    for (var i = cleanups.length - 1; i >= 0; i--) {
      try { cleanups[i](); } catch (e) {}
    }
    cleanups.length = 0;
  }

  /** 1. 滚动进入视口 */
  function initReveal() {
    if (!on('reveal')) return;
    var els = document.querySelectorAll('[data-reveal]');
    if (!els.length) return;
    if (reduce || !('IntersectionObserver' in window)) {
      els.forEach(function (el) { el.classList.add('is-in'); });
      return;
    }
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (e.isIntersecting) { e.target.classList.add('is-in'); io.unobserve(e.target); }
      });
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.06 });
    els.forEach(function (el) { io.observe(el); });
    cleanup(function () { io.disconnect(); });
  }

  /** 2. 数字滚动计数 + 运行天数按北京时间刷新 */
  function initCount() {
    var els = document.querySelectorAll('[data-count]');
    if (!els.length) return;

    /* 运行天数按北京时间的日历日算 —— 与构建期的 uptimeDays 同一口径。
       页面是静态构建的，构建一次就冻结；不刷新的话首页会停在发布那天的天数。 */
    function beijingDaysSince(from) {
      var boot = Date.parse(from + 'T00:00:00+08:00');
      if (isNaN(boot)) return 0;
      var today = Math.floor((Date.now() + 8 * 3600000) / 86400000) * 86400000 - 8 * 3600000;
      return Math.max(1, Math.round((today - boot) / 86400000));
    }

    function targetOf(el) {
      if (el.hasAttribute('data-uptime')) {
        var v = beijingDaysSince(el.getAttribute('data-uptime-from') || '');
        if (v > 0) return v;
      }
      return parseInt(el.getAttribute('data-count'), 10) || 0;
    }

    /* 先校正运行天数（即使动画关闭也要校正），并写回 data-count 供动画使用 */
    els.forEach(function (el) {
      if (!el.hasAttribute('data-uptime')) return;
      var v = targetOf(el);
      el.setAttribute('data-count', String(v));
      el.textContent = String(v);
    });

    /* 动画关闭或系统要求减少动效：数字直接就是最终值 */
    if (!on('countUp') || reduce) {
      els.forEach(function (el) { el.textContent = String(targetOf(el)); });
      return;
    }
    if (!('IntersectionObserver' in window)) {
      els.forEach(function (el) { el.textContent = String(targetOf(el)); });
      return;
    }

    function run(el) {
      var target = targetOf(el);
      var t0 = performance.now(), dur = 900;
      (function tick(now) {
        var p = Math.min(1, (now - t0) / dur);
        el.textContent = String(Math.round(target * (1 - Math.pow(1 - p, 3))));
        if (p < 1) requestAnimationFrame(tick);
      })(t0);
    }

    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (e.isIntersecting) { run(e.target); io.unobserve(e.target); }
      });
    }, { threshold: 0.4 });
    els.forEach(function (el) { io.observe(el); });
    cleanup(function () { io.disconnect(); });
  }

  /** 3. 打字机 */
  function initType() {
    if (!on('typewriter')) return;
    var el = document.querySelector('[data-type]');
    if (!el) return;
    var text = el.getAttribute('data-type') || '';
    if (reduce) { el.textContent = text; return; }
    el.textContent = '';
    el.classList.add('type-cursor');
    var stopped = false;
    var i = 0;
    var timer = 0;
    (function step() {
      if (stopped) return;
      if (i <= text.length) {
        el.textContent = text.slice(0, i++);
        timer = setTimeout(step, 40 + Math.random() * 60);
      } else {
        el.classList.add('is-done');
      }
    })();
    cleanup(function () { stopped = true; clearTimeout(timer); });
  }

  /** 4. 右侧垂直刻度尺（滚动驱动） */
  function initRuler() {
    if (!on('scrollRuler') || reduce) return;
    var ruler = document.querySelector('.scroll-ruler');
    if (!ruler) return;
    var fill = ruler.querySelector('.scroll-ruler-fill');
    var head = ruler.querySelector('.scroll-ruler-head');
    var pct = ruler.querySelector('.scroll-ruler-pct');

    function update() {
      var h = document.documentElement.scrollHeight - window.innerHeight;
      var r = h > 0 ? Math.min(1, Math.max(0, window.scrollY / h)) : 0;
      if (fill) fill.style.height = (r * 100) + '%';
      if (head) head.style.bottom = (r * 100) + '%';
      if (pct) pct.textContent = ('00' + Math.round(r * 100)).slice(-3) + '%';
    }

    window.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update, { passive: true });
    update();
    requestAnimationFrame(function () { ruler.classList.add('is-ready'); });
    cleanup(function () {
      window.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
    });
  }

  /** 5. 启动动画（每个会话只播一次） */
  function initSplash() {
    var s = document.querySelector('.splash');
    if (!s) return;
    if (!on('splash') || reduce) { s.remove(); return; }

    var seen = false;
    try { seen = sessionStorage.getItem('splash') === '1'; } catch (e) {}
    if (seen) { s.remove(); return; }

    var line = s.querySelector('.splash-line');
    var pct = s.querySelector('.splash-pct');
    var bar = s.querySelector('.splash-bar-inner');
    var steps = ['INITIALIZING', 'LOADING ASSETS', 'BUILDING LAYOUT', 'SYSTEM READY'];
    var p = 0, si = -1;

    var timer = setInterval(function () {
      p = Math.min(100, p + 5 + Math.random() * 15);
      if (bar) bar.style.width = p + '%';
      if (pct) pct.textContent = ('00' + Math.floor(p)).slice(-3) + '%';
      var idx = Math.min(steps.length - 1, Math.floor((p / 100) * steps.length));
      if (idx !== si && line) { si = idx; line.textContent = '> ' + steps[idx]; }
      if (p >= 100) {
        clearInterval(timer);
        setTimeout(function () {
          s.classList.add('is-done');
          try { sessionStorage.setItem('splash', '1'); } catch (e) {}
          setTimeout(function () { s.remove(); }, 620);
        }, 240);
      }
    }, 85);
    cleanup(function () { clearInterval(timer); });
  }

  /** 6. HERO 分层视差
      把滚动进度写成 --pl（0..1），CSS 各层用 calc 乘自己的速度系数。
      只写一个 CSS 变量，不逐层操作 DOM —— 各层 transform 由合成器处理。 */
  function initParallax() {
    var hero = document.querySelector('[data-parallax]');
    if (!hero || reduce) return;

    var ticking = false;
    var active = true;

    function update() {
      ticking = false;
      if (!active) return;
      var rect = hero.getBoundingClientRect();
      var p = Math.min(1, Math.max(0, -rect.top / Math.max(1, rect.height)));
      hero.style.setProperty('--pl', p.toFixed(4));
    }

    function request() {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(update);
    }

    var io = null;
    if ('IntersectionObserver' in window) {
      io = new IntersectionObserver(function (entries) {
        active = entries[0].isIntersecting;
        if (active) request();
      }, { threshold: 0 });
      io.observe(hero);
    }

    window.addEventListener('scroll', request, { passive: true });
    window.addEventListener('resize', request, { passive: true });
    update();

    cleanup(function () {
      if (io) io.disconnect();
      window.removeEventListener('scroll', request);
      window.removeEventListener('resize', request);
    });
  }

  /** 7. HUD 框线退场 + 标题下划条入场
      SPEC §4.6：1px 框线在状态切换时收进视口 -.25rem。 */
  function initHeroFrame() {
    var hero = document.querySelector('.hero');
    if (!hero) return;

    requestAnimationFrame(function () { hero.classList.add('is-live'); });

    if (reduce || !('IntersectionObserver' in window)) return;
    var io = new IntersectionObserver(function (entries) {
      hero.classList.toggle('is-retracted', !entries[0].isIntersecting);
    }, { threshold: 0 });
    io.observe(hero);
    cleanup(function () { io.disconnect(); });
  }

  /** 8. 章节导航激活态
      用一条很窄的视口横带做判定（rootMargin 把上下各切掉），
      而不是监听 scroll —— 浏览器只在穿越边界时回调。 */
  function initChapterRail() {
    var rail = document.querySelector('.chapter-rail');
    if (!rail || !('IntersectionObserver' in window)) return;

    var links = {};
    rail.querySelectorAll('[data-chapter]').forEach(function (a) {
      links[a.getAttribute('data-chapter')] = a;
    });

    var targets = [];
    Object.keys(links).forEach(function (id) {
      var el = document.getElementById(id);
      if (el) targets.push(el);
    });
    if (!targets.length) return;

    var live = new Set();

    function paint() {
      var active = null;
      for (var i = 0; i < targets.length; i++) {
        if (live.has(targets[i])) { active = targets[i].id; break; }
      }
      Object.keys(links).forEach(function (id) {
        if (id === active) links[id].setAttribute('aria-current', 'true');
        else links[id].removeAttribute('aria-current');
      });
    }

    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (e.isIntersecting) live.add(e.target);
        else live.delete(e.target);
      });
      paint();
    }, { rootMargin: '-38% 0px -62% 0px', threshold: 0 });

    targets.forEach(function (el) { io.observe(el); });
    requestAnimationFrame(function () { rail.classList.add('is-ready'); });
    cleanup(function () { io.disconnect(); });
  }

  /** 9. 阅读进度（仅文章页有对应元素）
      进度以**正文块**为准，而不是整页滚动 —— 文章底部还有标签和返回按钮，
      按整页高度算会让进度条在读完正文时还差一截。 */
  function initReadProgress() {
    var bar = document.querySelector('[data-read-progress] span');
    if (!bar) return;
    var body = document.querySelector('.entry-body') || document.querySelector('.entry');
    if (!body) return;

    var ticking = false;

    function update() {
      ticking = false;
      var rect = body.getBoundingClientRect();
      var total = rect.height - window.innerHeight;
      var p = total > 0 ? Math.min(1, Math.max(0, -rect.top / total)) : 1;
      bar.style.width = (p * 100).toFixed(2) + '%';
    }

    function request() {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(update);
    }

    window.addEventListener('scroll', request, { passive: true });
    window.addEventListener('resize', request, { passive: true });
    update();
    cleanup(function () {
      window.removeEventListener('scroll', request);
      window.removeEventListener('resize', request);
    });
  }

  /** 10. 页面转场遮罩
      替换 ClientRouter 的默认 loader：让「抓取新页面」与「遮罩入场」并行，
      两者都完成才继续导航 —— 人工延迟 = max(抓取, 遮罩) 而不是两者之和。 */
  function initPageTransition() {
    var el = document.getElementById('page-transition');
    if (!el || reduce) return;

    var fromEl = el.querySelector('[data-pt-from]');
    var toEl = el.querySelector('[data-pt-to]');

    /** 等 transform 过渡结束；transitionend 在后台标签页可能不触发，故有超时兜底 */
    function afterTransform(ms) {
      return new Promise(function (resolve) {
        var done = false;
        function fin() {
          if (done) return;
          done = true;
          el.removeEventListener('transitionend', onEnd);
          resolve();
        }
        function onEnd(e) { if (e.propertyName === 'transform') fin(); }
        el.addEventListener('transitionend', onEnd);
        setTimeout(fin, ms + 140);
      });
    }

    function show(toUrl) {
      if (fromEl) fromEl.textContent = location.pathname;
      if (toEl) toEl.textContent = toUrl.pathname;
      el.classList.remove('no-anim', 'is-out');
      void el.offsetHeight; // 强制回流，确保从 translateY(100%) 起表
      el.classList.add('is-in');
      return afterTransform(420);
    }

    function hide() {
      el.classList.remove('is-in');
      el.classList.add('is-out');
      return afterTransform(500).then(function () {
        // 无过渡地复位到初始位置，供下一次使用
        el.classList.add('no-anim');
        el.classList.remove('is-out');
        void el.offsetHeight;
        el.classList.remove('no-anim');
      });
    }

    function onBeforePreparation(e) {
      var to = e.to;
      // 同页锚点跳转不该走全屏转场
      if (to.pathname === location.pathname && to.hash) return;

      var original = e.loader;
      e.loader = function () {
        return Promise.all([original(), show(to)]).then(
          function () {},
          function () { el.classList.remove('is-in', 'is-out'); }
        );
      };
    }

    function onAfterSwap() {
      if (el.classList.contains('is-in')) hide();
    }

    document.addEventListener('astro:before-preparation', onBeforePreparation);
    document.addEventListener('astro:after-swap', onAfterSwap);

    cleanup(function () {
      document.removeEventListener('astro:before-preparation', onBeforePreparation);
      document.removeEventListener('astro:after-swap', onAfterSwap);
    });
  }

  /** 11. 自定义光标
      只在真有指针悬停的设备上启用；原生光标由 JS 加上 .has-cursor 后才隐藏 ——
      脚本失败时原生光标仍在，不会出现"页面上没有光标"的灾难。 */
  function initCursor() {
    if (!hoverable || reduce) return;
    var dot = document.querySelector('.cursor-dot');
    var ring = document.querySelector('.cursor-ring');
    if (!dot || !ring) return;

    var root = document.documentElement;
    root.classList.add('has-cursor');

    var mx = window.innerWidth / 2, my = window.innerHeight / 2;
    var rx = mx, ry = my;
    var raf = 0;

    function onMove(e) {
      mx = e.clientX;
      my = e.clientY;
    }

    function loop() {
      raf = requestAnimationFrame(loop);
      if (document.hidden) return;
      // 外环滞后跟随：系数越小越"重"
      rx += (mx - rx) * 0.16;
      ry += (my - ry) * 0.16;
      dot.style.transform = 'translate3d(' + mx + 'px,' + my + 'px,0)';
      ring.style.transform = 'translate3d(' + rx + 'px,' + ry + 'px,0)';
    }

    // 事件委托：可交互元素上放大外环
    function onOver(e) {
      var t = e.target && e.target.closest
        ? e.target.closest('a, button, [data-cursor], summary, label')
        : null;
      root.classList.toggle('cursor-hover', !!t);
    }
    function onLeave() { root.classList.remove('cursor-hover'); }

    window.addEventListener('pointermove', onMove, { passive: true });
    document.addEventListener('pointerover', onOver, { passive: true });
    document.addEventListener('pointerleave', onLeave);
    loop();

    cleanup(function () {
      cancelAnimationFrame(raf);
      window.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerover', onOver);
      document.removeEventListener('pointerleave', onLeave);
      root.classList.remove('has-cursor', 'cursor-hover');
    });
  }

  /** 12. 磁吸元素
      只作用于按钮类小元素。位移取指针相对中心偏移的 22%，上限 6px ——
      幅度再大就会让人怀疑"按钮在躲我"。 */
  function initMagnetic() {
    if (!hoverable || reduce) return;
    var els = document.querySelectorAll('.btn, .nav-links a');
    if (!els.length) return;

    var bound = [];
    var MAX = 6;

    els.forEach(function (el) {
      var rafId = 0;
      var tx = 0, ty = 0;

      function apply() {
        rafId = 0;
        el.style.transform = 'translate3d(' + tx.toFixed(2) + 'px,' + ty.toFixed(2) + 'px,0)';
      }
      function onMove(e) {
        var r = el.getBoundingClientRect();
        tx = Math.max(-MAX, Math.min(MAX, (e.clientX - (r.left + r.width / 2)) * 0.22));
        ty = Math.max(-MAX, Math.min(MAX, (e.clientY - (r.top + r.height / 2)) * 0.22));
        if (!rafId) rafId = requestAnimationFrame(apply);
      }
      function onOut() {
        tx = 0; ty = 0;
        if (!rafId) rafId = requestAnimationFrame(apply);
      }

      el.addEventListener('pointermove', onMove, { passive: true });
      el.addEventListener('pointerleave', onOut, { passive: true });
      bound.push({ el: el, onMove: onMove, onOut: onOut });
    });

    cleanup(function () {
      bound.forEach(function (b) {
        b.el.removeEventListener('pointermove', b.onMove);
        b.el.removeEventListener('pointerleave', b.onOut);
        b.el.style.transform = '';
      });
    });
  }

  /** 13. 平滑滚动（Lenis，仅桌面端）
      三个刻意的限制：
        · 只在真有指针悬停的桌面端启用 —— 触屏的原生惯性滚动本来就更跟手，
          接管它只会变差
        · 减少动效偏好下不启用
        · 动态 import（Lenis 约 8KB brotli），不需要它的设备一个字节都不下载

      为什么它能和我已有的代码共存：Lenis 做的是**真实滚动**
      （在 rAF 里调用 scrollTo），不是用 transform 伪造位移。
      所以 scroll 事件照常触发、getBoundingClientRect 照常准确 ——
      视差、刻度尺、阅读进度、ScrollTrigger 全都不需要改。 */
  function initSmoothScroll() {
    if (!hoverable || reduce) return;

    import('lenis')
      .then(function (mod) {
        var Lenis = mod.default || mod.Lenis;
        if (!Lenis) return;

        var lenis = new Lenis({
          // anchors: 让站内锚点（章节导航）也走平滑滚动，
          // 避免与原生 scroll-behavior 打架
          anchors: true,
        });

        var raf = 0;
        function loop(time) {
          raf = requestAnimationFrame(loop);
          if (document.hidden) return;
          lenis.raf(time);
        }
        raf = requestAnimationFrame(loop);

        cleanup(function () {
          cancelAnimationFrame(raf);
          lenis.destroy();
        });
      })
      .catch(function () {
        // 加载失败就退回原生滚动，不做任何提示
      });
  }

  /** 14. 主题
      为什么这件事要放在这里而不是放在组件里：
      ClientRouter 换页时会移除 <html> 上的所有属性，只保留它自己的白名单
      （data-astro-transition / data-astro-transition-fallback）——
      data-theme 不在白名单里，而它又是运行时写上去的、构建产物里没有。
      于是导航一次之后主题属性被抹掉，:root[data-theme=…] 全部不匹配，
      所有语义色 token（--bg/--fg/--acc…）失效，页面退化成无样式。

      三层防线：
        1) BaseLayout <head> 里的内联脚本带 data-astro-rerun（每次导航后重跑）
        2) applyTheme 挂在 astro:after-swap —— 绘制前同步执行，不会闪一帧
        3) initThemeToggle 随 boot 重建监听器 —— 换页后 DOM 是新的，
           组件里的内联脚本不会重跑，不重建就等于按钮失效 */
  function applyTheme() {
    var t = null;
    try { t = localStorage.getItem('theme'); } catch (e) {}
    if (!t) t = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    document.documentElement.dataset.theme = t;
    return t;
  }

  function initThemeToggle() {
    var root = document.documentElement;
    var btns = document.querySelectorAll('[data-theme-set]');
    if (!btns.length) return;

    function sync() {
      for (var i = 0; i < btns.length; i++) {
        btns[i].setAttribute('data-active', String(btns[i].dataset.themeSet === root.dataset.theme));
      }
    }

    var handlers = [];
    for (var i = 0; i < btns.length; i++) {
      (function (btn) {
        function onClick() {
          root.dataset.theme = btn.dataset.themeSet;
          try { localStorage.setItem('theme', btn.dataset.themeSet); } catch (e) {}
          sync();
        }
        btn.addEventListener('click', onClick);
        handlers.push({ btn: btn, onClick: onClick });
      })(btns[i]);
    }

    sync();

    cleanup(function () {
      handlers.forEach(function (h) { h.btn.removeEventListener('click', h.onClick); });
    });
  }

  // 换页后立刻把主题写回（同步执行，先于绘制）
  document.addEventListener('astro:after-swap', applyTheme);

  /** 15. 相册：显影切换 / 胶片条 / 全屏查看

      为什么放在这里而不是组件内联 <script>：
      内联脚本在 ClientRouter 换页后**不会重新执行** —— 本项目已经因为这个
      出过一次「导航后主题按钮失灵」。本文件每次 astro:page-load 都会重跑，
      并且 teardown 会摘掉上一轮的监听。

      大图的 src 由这里按需写入（页面里只有一个 <img> 占位），
      所以首屏只付 1 张 1400px 大图的钱，其余 7 张换到时才下载。 */
  function initAlbum() {
    var root = document.querySelector('[data-album]');
    var dataEl = document.getElementById('album-data');
    if (!root || !dataEl) return;

    var scenes = [];
    try { scenes = JSON.parse(dataEl.textContent || '[]'); } catch (e) { return; }
    if (!scenes.length) return;

    var stage = root.querySelector('.viewer-stage');
    var photoEl = root.querySelector('[data-photo]');
    var inkEl = root.querySelector('[data-ink]');
    var indexEl = root.querySelector('[data-index]');
    var titleEl = root.querySelector('[data-scene-title]');
    var capEl = root.querySelector('[data-caption]');
    var toggle = root.querySelector('[data-toggle]');
    var toggleLabel = root.querySelector('[data-toggle-label]');
    var zoom = root.querySelector('[data-zoom]');
    var strip = [].slice.call(root.querySelectorAll('[data-goto]'));

    // lightbox 在 </body> 前，不在 root 内
    var box = document.querySelector('[data-lightbox]');
    var boxImg = box ? box.querySelector('[data-lightbox-img]') : null;
    var boxTitle = box ? box.querySelector('[data-lightbox-title]') : null;
    var boxCount = box ? box.querySelector('[data-lightbox-count]') : null;

    var current = -1;
    var mode = 'photo';
    var pad = function (n) { return String(n).padStart(2, '0'); };
    /* 放大查看时显示当前模式的图：插画模式下放大的应该是插画，不是实拍 */
    var imageOf = function (s) { return mode === 'ink' && s.ink ? s.ink : s.big; };

    /* 加载提示 + 相邻图预加载
       为什么必须有（实测）：线上单张大图 60–160KB，走跨境链路约 100KB/s，
       切图时正文瞬间更新、新图还在下载，旧图继续留在屏幕上 ——
       用户看到的就是"点了没反应、主图不变"。所以：
         ① 换图时亮起右上角的 LOADING，新图加载完再熄；
         ② 同时预取前后各一张（浏览照片几乎总是顺着看），
            这样下一次点击多半已经命中缓存。 */
    var loadingEl = root.querySelector('[data-loading]');
    var token = 0;
    var preloaded = {};

    function preload(i) {
      var s = scenes[(i % scenes.length + scenes.length) % scenes.length];
      if (!s) return;
      var urls = [s.big];
      if (mode === 'ink' && s.ink) urls.push(s.ink);
      for (var k = 0; k < urls.length; k++) {
        if (!urls[k] || preloaded[urls[k]]) continue;
        preloaded[urls[k]] = true;
        var im = new Image();
        im.decoding = 'async';
        im.src = urls[k];
      }
    }

    function paint(i) {
      current = (i % scenes.length + scenes.length) % scenes.length;
      var s = scenes[current];

      if (photoEl) {
        var my = ++token;
        if (loadingEl) loadingEl.hidden = false;
        // onload/onerror 都收：图坏了也别让 LOADING 一直闪
        photoEl.onload = photoEl.onerror = function () {
          if (my === token && loadingEl) loadingEl.hidden = true;
        };
        photoEl.src = s.big;
        photoEl.alt = s.alt;
        // 连同真实宽高一起换：竖图↔横图切换时不会跳一下
        if (s.bigW) { photoEl.width = s.bigW; photoEl.height = s.bigH; }
        if (photoEl.complete && photoEl.naturalWidth) {
          if (loadingEl) loadingEl.hidden = true;
        }
      }
      if (inkEl) {
        if (s.ink) {
          if (inkEl.getAttribute('src') !== s.ink) inkEl.src = s.ink;
          if (s.inkW) { inkEl.width = s.inkW; inkEl.height = s.inkH; }
        } else if (inkEl.getAttribute('src')) {
          inkEl.removeAttribute('src');
        }
      }
      if (indexEl) indexEl.textContent = s.n;
      if (titleEl) titleEl.textContent = s.title;
      if (capEl) capEl.textContent = s.caption || '';

      preload(current + 1);
      preload(current - 1);

      for (var j = 0; j < strip.length; j++) {
        if (j === current) strip[j].setAttribute('aria-current', 'true');
        else strip[j].removeAttribute('aria-current');
      }

      if (box && box.open) {
        if (boxImg) { boxImg.src = imageOf(s); boxImg.alt = s.alt; }
        if (boxTitle) boxTitle.textContent = s.title;
        if (boxCount) boxCount.textContent = s.n + ' / ' + pad(scenes.length);
      }

      /* 地址栏片段跟着当前图走 —— 刷新/复制链接都回到同一张（保留 history.state） */
      if (window.history && history.replaceState) {
        history.replaceState(history.state, '', location.pathname + location.search + '#' + s.n);
      }
    }

    function setMode(m) {
      mode = m;
      if (stage) stage.setAttribute('data-mode', m);
      if (toggle) toggle.setAttribute('aria-pressed', m === 'ink' ? 'true' : 'false');
      if (toggleLabel) toggleLabel.textContent = m === 'ink' ? '显影 · 看照片' : '显影 · 看插画';
    }

    function step(d) { paint(current + d); }

    /* 没有任何插画版时，不要留一个按不动的按钮 */
    var anyInk = scenes.some(function (s) { return !!s.ink; });
    if (toggle && !anyInk) toggle.hidden = true;

    strip.forEach(function (b) {
      b.addEventListener('click', function () { paint(Number(b.getAttribute('data-goto'))); });
    });

    if (toggle && anyInk) {
      toggle.addEventListener('click', function () { setMode(mode === 'ink' ? 'photo' : 'ink'); });
    }

    var onKey = function (e) {
      if (e.target && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
      if (e.key === 'ArrowLeft') step(-1);
      else if (e.key === 'ArrowRight') step(1);
    };
    document.addEventListener('keydown', onKey);
    cleanup(function () { document.removeEventListener('keydown', onKey); });

    if (box && typeof box.showModal === 'function') {
      var openBox = function () {
        /* 打开时主动填充当前图/标题/编号：paint() 只在 box.open 为真时写弹窗，
           而第一次打开前它一直是关的 —— 全部留空，用户看到的就是黑屏（2026-12 体检）。 */
        var s = scenes[current];
        if (s) {
          if (boxImg) { boxImg.src = imageOf(s); boxImg.alt = s.alt; }
          if (boxTitle) boxTitle.textContent = s.title;
          if (boxCount) boxCount.textContent = s.n + ' / ' + pad(scenes.length);
        }
        if (!box.open) box.showModal();
      };
      if (zoom) zoom.addEventListener('click', openBox);
      if (photoEl) photoEl.addEventListener('click', openBox);
      var closeBtn = box.querySelector('[data-close]');
      if (closeBtn) closeBtn.addEventListener('click', function () { box.close(); });
      var prevBtn = box.querySelector('[data-prev]');
      if (prevBtn) prevBtn.addEventListener('click', function () { step(-1); });
      var nextBtn = box.querySelector('[data-next]');
      if (nextBtn) nextBtn.addEventListener('click', function () { step(1); });
      // 点到图片以外的区域也关闭
      box.addEventListener('click', function (e) { if (e.target === box) box.close(); });
    } else if (zoom) {
      zoom.hidden = true;
    }

    /* 从列表页带 #03 这样的锚点进来时直接定位到那一张 */
    var hash = (location.hash || '').replace('#', '');
    var start = 0;
    for (var k = 0; k < scenes.length; k++) if (scenes[k].n === hash) start = k;

    setMode('photo');
    paint(start);
  }

  /** 16. 首页票根带

      一条缓慢自动滚动的票根带子，三种操作方式：
        · 空闲时匀速缓移（悬停 / 聚焦 / 按下即暂停，reduced-motion 根本不启动）
        · 鼠标按住拖拽
        · 桌面左右箭头
      触屏上箭头隐藏（`.rail-nav` 在 any-hover:none 下 display:none），
      原生横向滑动照常可用，所以没有 JS 时这条带子依然能看能滑。 */
  function initTicketRail() {
    var rail = document.querySelector('[data-rail]');
    if (!rail) return;
    var viewport = rail.querySelector('[data-rail-viewport]');
    var track = rail.querySelector('[data-rail-track]');
    if (!viewport || !track) return;

    var items = [].slice.call(track.children);
    if (items.length < 2) return;

    var auto = rail.getAttribute('data-rail-auto') !== 'false' && !reduce;

    /* 一次挪一张卡片的宽度（含间距） */
    function stepWidth() {
      if (items.length < 2) return viewport.clientWidth;
      return items[1].offsetLeft - items[0].offsetLeft;
    }
    function maxScroll() {
      return Math.max(0, viewport.scrollWidth - viewport.clientWidth);
    }
    function goTo(left) {
      viewport.scrollTo({ left: left, behavior: 'smooth' });
    }

    var prev = rail.querySelector('[data-rail-prev]');
    var next = rail.querySelector('[data-rail-next]');
    if (prev) prev.addEventListener('click', function () { goTo(viewport.scrollLeft - stepWidth()); });
    if (next) next.addEventListener('click', function () { goTo(viewport.scrollLeft + stepWidth()); });

    /* 暂停条件：指针在带子上、聚焦到里面、或页面不可见 */
    var paused = false;
    function pause() { paused = true; }
    function resume() { paused = false; syncPos(); }
    ['pointerenter', 'pointerdown', 'focusin', 'touchstart'].forEach(function (ev) {
      rail.addEventListener(ev, pause, { passive: true });
    });
    ['pointerleave', 'pointerup', 'focusout', 'touchend', 'touchcancel'].forEach(function (ev) {
      rail.addEventListener(ev, resume, { passive: true });
    });

    /* 自动缓移。
       ⚠️ 坑：**不能写 `el.scrollLeft = el.scrollLeft + 0.35`** ——
       scrollLeft 会被截断成整数（实测：设 0.35 读回 0、设 1.35 读回 1、
       连加 200 次 0.35 之后仍然是 0），每帧的位移会被完全吃掉、永远不动。
       正确做法：在 JS 变量里累加浮点位置，再把**累积值**赋给 scrollLeft。
       这个 bug 是被 scripts/verify-ui.mjs 抓出来的（静态检查看不见）。

       速度 0.6px/帧 ≈ 36px/s；到头原路返回（ping-pong），避免"跳回开头"的突兀。 */
    var SPEED = 0.6;
    var pos = 0;
    var dir = 1;
    var raf = 0;
    var dragging = false;
    var dragStartX = 0;
    var dragStartLeft = 0;

    function syncPos() { pos = viewport.scrollLeft; }

    function tick() {
      raf = requestAnimationFrame(tick);
      if (!auto || paused || dragging || document.hidden) return;
      var max = maxScroll();
      if (max <= 0) return;
      pos += SPEED * dir;
      if (pos >= max) { pos = max; dir = -1; }
      else if (pos <= 0) { pos = 0; dir = 1; }
      viewport.scrollLeft = pos;
    }
    if (auto) raf = requestAnimationFrame(tick);

    /* 拖拽（触屏不接管，交给原生滚动） */
    viewport.addEventListener('pointerdown', function (e) {
      if (e.pointerType !== 'mouse') return;
      dragging = true;
      dragStartX = e.clientX;
      dragStartLeft = viewport.scrollLeft;
      viewport.setPointerCapture(e.pointerId);
    });
    viewport.addEventListener('pointermove', function (e) {
      if (!dragging) return;
      var left = dragStartLeft - (e.clientX - dragStartX);
      viewport.scrollLeft = left;
      pos = viewport.scrollLeft; // 跟着用户走，松手后从这里继续
    });
    ['pointerup', 'pointercancel'].forEach(function (ev) {
      viewport.addEventListener(ev, function () { dragging = false; syncPos(); });
    });

    cleanup(function () {
      if (raf) cancelAnimationFrame(raf);
    });
  }

  /** 17. 题解页：平台筛选 / 搜索 / 排序
      设计取舍（为什么不是"把列表搬进 React 状态"）：
        · SSR 出来的 HTML **就是**无 JS 用户看到的列表（全部平台 · 时间倒序），
          水合只加交互 —— 这和全站其它岛的原则一致；
        · 若把列表做成 React 岛，触屏设备不水合 CardGrid 就永远看不到题解，
          而为了筛选再水合一次就等于让所有设备都下载 React；
        · 排序不移动 DOM 节点，只写 grid 的 `order`。移动节点会与岛的
          增量渲染打架（那些节点是 React SSR 出来的），order 不碰节点归属。

      可用取值全部从 DOM 里读（按钮的 data-sol-platform、select 的 option），
      不在 JS 里再抄一份平台/排序清单 —— 加平台只改 src/utils/solutions.ts。 */
  function initSolutions() {
    var root = document.querySelector('[data-solutions]');
    if (!root) return;
    var grid = root.querySelector('.posts');
    var tools = document.querySelector('[data-solutions-tools]');
    if (!grid || !tools) return;

    var nodes = [].slice.call(grid.children);
    if (!nodes.length) return;

    var tabs = [].slice.call(tools.querySelectorAll('[data-sol-platform]'));
    var qEl = document.getElementById('sol-q');
    var sortEl = document.getElementById('sol-sort');
    var countEl = document.querySelector('[data-solutions-count]');
    var emptyEl = document.querySelector('[data-solutions-empty]');

    /* 每条题解预先解析好排序/筛选用到的键，循环里不再 Number()/toLowerCase()。
       dataset 会去掉 `data-` 前缀并把 `-x` 转成驼峰，所以 data-platform 读 d.platform。 */
    var items = nodes.map(function (el, i) {
      var d = el.dataset || {};
      return {
        el: el,
        i: i,
        platform: d.platform || 'other',
        rank: Number(d.rank || 99),
        /* 没有题号的题解（如力扣 practice 的自拟题）在数字排序里没有位置。
           以前用 Number(缺失) -> NaN / MAX_SAFE_INTEGER 会让它在降序时排到最前；
           现在显式记为 null，比较时统一排到该平台分组的末尾。 */
        num: d.num === '' || d.num == null || isNaN(Number(d.num)) ? null : Number(d.num),
        ts: Number(d.ts || 0),
        text: d.text || '',
        /* [data-reveal] 的初始状态是 opacity:0，靠 IntersectionObserver 加 .is-in。
           而 display:none 的元素永远不会"进入视口" —— 带筛选参数打开页面时
           被藏起来的那几条，之后再显示出来就会停在 opacity:0 上（看起来像
           卡片丢了）。所以记住它上次是不是被藏起来，重新显示时补一次 .is-in。 */
        hidden: false,
      };
    });

    var state = { platform: 'all', q: '', sort: 'date-desc' };

    var SORTS = sortEl
      ? [].slice.call(sortEl.options).map(function (o) { return o.value; })
      : [];
    var PLATFORMS = tabs.map(function (b) { return b.getAttribute('data-sol-platform'); });

    function byDate(a, b) { return state.sort === 'date-asc' ? a.ts - b.ts : b.ts - a.ts; }
    /* 题号排序先按平台分组：洛谷的 P1003 与力扣的 78 之间没有可比性。
       无题号的题解无论升序还是降序都排在分组末尾（先处理无编号项，再比有效编号）。 */
    function byNum(a, b) {
      if (a.rank !== b.rank) return a.rank - b.rank;
      if (a.num == null && b.num == null) return b.ts - a.ts || a.i - b.i;
      if (a.num == null) return 1;
      if (b.num == null) return -1;
      return state.sort === 'num-asc' ? a.num - b.num : b.num - a.num;
    }

    function apply() {
      var list = items.slice();
      list.sort(state.sort === 'date-desc' || state.sort === 'date-asc' ? byDate : byNum);

      var visible = 0;
      var q = state.q;
      for (var k = 0; k < list.length; k++) {
        var it = list[k];
        var hit = (state.platform === 'all' || it.platform === state.platform) &&
                  (!q || it.text.indexOf(q) >= 0);
        /* hidden 属性管无障碍树与"无样式时的语义"，inline display 保证
           任何 .card 的 display 规则都盖不掉它 */
        it.el.hidden = !hit;
        it.el.style.display = hit ? '' : 'none';
        it.el.style.order = String(k);
        if (hit && it.hidden) it.el.classList.add('is-in');
        it.hidden = !hit;
        if (hit) visible++;
      }

      if (countEl) countEl.textContent = (visible < 10 ? '0' : '') + visible;
      if (emptyEl) emptyEl.hidden = visible > 0;
    }

    /* 筛选状态写进地址栏 —— 这样"把筛选结果发给别人"是可用的，
       用 replaceState 而不是 pushState：连点四个平台不该在后退栈里留四条记录 */
    function syncUrl() {
      if (!window.history || !window.history.replaceState) return;
      var p = [];
      if (state.platform !== 'all') p.push('p=' + encodeURIComponent(state.platform));
      if (state.q) p.push('q=' + encodeURIComponent(state.q));
      if (state.sort !== 'date-desc') p.push('sort=' + encodeURIComponent(state.sort));
      /* 必须保留 history.state：Astro 的 ClientRouter 把导航索引/滚动位置
         存在里面，覆盖成 null 后从详情页后退时路由会认不出这条历史记录，
         结果是地址栏回到列表、页面却仍停在文章（2026-12 体检复现）。
         用 history.state 原样带回即可。 */
      history.replaceState(history.state, '', location.pathname + (p.length ? '?' + p.join('&') : ''));
    }

    function setPlatform(key, push) {
      state.platform = key;
      tabs.forEach(function (b) {
        var on = b.getAttribute('data-sol-platform') === key;
        b.classList.toggle('is-on', on);
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
      apply();
      if (push) syncUrl();
    }

    /* 初始状态从地址栏恢复（刷新/分享链接后仍停留在同一筛选） */
    var params = new URLSearchParams(location.search);
    var wantP = params.get('p');
    if (wantP && PLATFORMS.indexOf(wantP) >= 0) state.platform = wantP;
    var wantQ = params.get('q');
    if (wantQ) state.q = wantQ.trim().toLowerCase();
    var wantSort = params.get('sort');
    if (wantSort && SORTS.indexOf(wantSort) >= 0) state.sort = wantSort;
    if (qEl && state.q) qEl.value = params.get('q');
    if (sortEl) sortEl.value = state.sort;
    setPlatform(state.platform, false);

    tabs.forEach(function (b) {
      b.addEventListener('click', function () { setPlatform(b.getAttribute('data-sol-platform'), true); });
    });
    if (qEl) {
      qEl.addEventListener('input', function () {
        state.q = qEl.value.trim().toLowerCase();
        apply();
        syncUrl();
      });
    }
    if (sortEl) {
      sortEl.addEventListener('change', function () {
        state.sort = sortEl.value;
        apply();
        syncUrl();
      });
    }
  }

  function boot() {
    teardown();
    applyTheme();
    initThemeToggle();
    initSplash();
    initReveal();
    initCount();
    initType();
    initRuler();
    initParallax();
    initHeroFrame();
    initChapterRail();
    initReadProgress();
    initPageTransition();
    initAlbum();
    initTicketRail();
    initSolutions();
    initCursor();
    initMagnetic();
    initSmoothScroll();
  }

  /*
    初始化时机。
    有 ClientRouter 时 astro:page-load 在首次加载与每次导航后都会触发；
    没有它（或浏览器不支持 View Transitions）时退回 DOMContentLoaded。
    用 needBoot 去重，避免首次加载被初始化两次（会导致 observer 重复绑定）。
  */
  var needBoot = true;
  function tryBoot() {
    if (!needBoot) return;
    needBoot = false;
    boot();
  }

  document.addEventListener('astro:before-swap', function () { needBoot = true; });
  document.addEventListener('astro:page-load', tryBoot);
  document.addEventListener('DOMContentLoaded', tryBoot);
  if (document.readyState !== 'loading') tryBoot();
})();
