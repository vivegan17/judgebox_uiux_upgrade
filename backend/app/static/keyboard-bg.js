/* JudgeBox Background — Scroll-linked 75% mechanical keyboard sequence */
(function initKeyboardBackground() {
  const canvas = document.getElementById('kb-canvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) return;

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  let frames = [];
  let heroImage = null;
  let finalImage = null;
  let loadedCount = 0;

  let targetProgress = 0;
  let displayProgress = 0;
  let viewportW = window.innerWidth;
  let viewportH = window.innerHeight;
  let dpr = Math.min(window.devicePixelRatio || 1, 2);
  let needsDraw = true;
  let lastKey = '';

  function clamp(v, min = 0, max = 1) {
    return Math.max(min, Math.min(max, v));
  }

  function smoothstep(edge0, edge1, x) {
    const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
    return t * t * (3 - 2 * t);
  }

  function resize() {
    viewportW = window.innerWidth;
    viewportH = window.innerHeight;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(viewportW * dpr);
    canvas.height = Math.round(viewportH * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    needsDraw = true;
  }

  function computeScrollProgress() {
    const scrollable = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
    if (scrollable <= 16) return 0;
    return clamp(window.scrollY / scrollable, 0, 1);
  }

  function drawFitted(img, alpha, isJpg) {
    if (!img || !img.complete || img.naturalWidth === 0 || alpha <= 0.002) return;
    const iw = img.naturalWidth;
    const ih = img.naturalHeight;
    const imgRatio = iw / ih;
    const vpRatio = viewportW / viewportH;

    let dw, dh;
    // Cover viewport gracefully so keyboard fills the background cleanly
    if (vpRatio > imgRatio) {
      dw = viewportW * 1.02;
      dh = dw / imgRatio;
    } else {
      dh = viewportH * 1.02;
      dw = dh * imgRatio;
    }

    const dx = (viewportW - dw) / 2;
    const dy = (viewportH - dh) / 2;

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.drawImage(img, dx, dy, dw, dh);

    if (isJpg) {
      // Mask far bottom-right sparkle on sequence JPGs seamlessly into #050505
      const mx = dx + dw * 0.928;
      const my = dy + dh * 0.855;
      const mr = Math.max(dw, dh) * 0.13;
      const markGrad = ctx.createRadialGradient(mx, my, mr * 0.12, mx, my, mr);
      markGrad.addColorStop(0, '#050505');
      markGrad.addColorStop(0.6, 'rgba(5, 5, 5, 0.96)');
      markGrad.addColorStop(1, 'rgba(5, 5, 5, 0)');
      ctx.fillStyle = markGrad;
      ctx.beginPath();
      ctx.arc(mx, my, mr, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  function getNearestLoaded(idx) {
    if (frames[idx]?.complete && frames[idx]?.naturalWidth > 0) return frames[idx];
    for (let offset = 1; offset < frames.length; offset++) {
      const lo = idx - offset;
      const hi = idx + offset;
      if (lo >= 0 && frames[lo]?.complete && frames[lo]?.naturalWidth > 0) return frames[lo];
      if (hi < frames.length && frames[hi]?.complete && frames[hi]?.naturalWidth > 0) return frames[hi];
    }
    return heroImage;
  }

  function render(p) {
    ctx.fillStyle = '#050505';
    ctx.fillRect(0, 0, viewportW, viewportH);

    // Subtle warm radial glow behind the keyboard matching hardware tones
    const glow = ctx.createRadialGradient(
      viewportW * 0.5,
      viewportH * 0.5,
      0,
      viewportW * 0.5,
      viewportH * 0.5,
      Math.max(viewportW, viewportH) * 0.58
    );
    glow.addColorStop(0, '#12100c');
    glow.addColorStop(0.55, '#080706');
    glow.addColorStop(1, '#050505');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, viewportW, viewportH);

    const count = frames.length;
    const seqT = smoothstep(0.0, 0.85, p);
    const floatIdx = count > 1 ? seqT * (count - 1) : 0;
    const idxA = Math.floor(floatIdx);
    const idxB = Math.min(count - 1, idxA + 1);
    const blend = floatIdx - idxA;

    // Crossfade cleanly into the razor-sharp exploded master image.png near the bottom
    const finalBlend = smoothstep(0.74, 0.94, p);
    const jpgAlpha = 1 - finalBlend;

    if (jpgAlpha > 0.004 && count > 0) {
      const imgA = getNearestLoaded(idxA);
      const imgB = getNearestLoaded(idxB);
      drawFitted(imgA, jpgAlpha, true);
      if (imgB && imgB !== imgA && blend > 0.01) {
        drawFitted(imgB, jpgAlpha * blend, true);
      }
    } else if (jpgAlpha > 0.004 && heroImage) {
      drawFitted(heroImage, jpgAlpha, true);
    }

    if (finalBlend > 0.004 && finalImage) {
      drawFitted(finalImage, finalBlend, false);
    }
  }

  function tick() {
    targetProgress = computeScrollProgress();
    if (reducedMotion) {
      displayProgress = targetProgress;
    } else {
      displayProgress += (targetProgress - displayProgress) * 0.1;
      if (Math.abs(targetProgress - displayProgress) < 0.0003) {
        displayProgress = targetProgress;
      }
    }

    const key = `${displayProgress.toFixed(4)}_${viewportW}x${viewportH}_${loadedCount}`;
    if (needsDraw || key !== lastKey) {
      render(displayProgress);
      lastKey = key;
      needsDraw = false;
    }

    requestAnimationFrame(tick);
  }

  function preload(src) {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      loadedCount += 1;
      needsDraw = true;
    };
    img.src = src;
    return img;
  }

  async function start() {
    resize();
    window.addEventListener('resize', resize, { passive: true });
    window.addEventListener('hashchange', () => { needsDraw = true; });

    try {
      const res = await fetch('/frames-manifest.json');
      const manifest = await res.json();
      const urls = Array.isArray(manifest.explosionFrames) ? manifest.explosionFrames : [];
      finalImage = preload(manifest.finalImage || '/assets/aistudio/image_a4d7d4af.png');
      if (urls.length > 0) {
        heroImage = preload(urls[0]);
        frames = urls.map((url, idx) => (idx === 0 ? heroImage : preload(url)));
      }
    } catch {
      heroImage = preload('/assets/aistudio/ezgif-frame-057_756456db.jpg');
      finalImage = preload('/assets/aistudio/image_a4d7d4af.png');
      frames = [heroImage];
    }

    targetProgress = computeScrollProgress();
    displayProgress = targetProgress;
    requestAnimationFrame(tick);
  }

  start();
})();
