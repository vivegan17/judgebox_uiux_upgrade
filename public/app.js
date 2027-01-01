/* Judgebox — Cinematic Scrollytelling & Interactive Experience */

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function clamp(v, min = 0, max = 1) {
  return Math.max(min, Math.min(max, v));
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/* ==================== 1. HEADER & MOBILE NAV ==================== */
const header = document.getElementById('site-header');
const menuToggle = document.getElementById('menu-toggle');
const mobileNav = document.getElementById('mobile-nav');
const navLinks = Array.from(document.querySelectorAll('.primary-nav a[data-nav]'));

function updateHeaderState() {
  const scrolled = window.scrollY > 24;
  header.classList.toggle('scrolled', scrolled);
}

function setMobileMenu(open) {
  menuToggle.setAttribute('aria-expanded', String(open));
  mobileNav.classList.toggle('is-open', open);
  mobileNav.setAttribute('aria-hidden', String(!open));
  header.classList.toggle('menu-open', open);
  document.body.style.overflow = open ? 'hidden' : '';
}

menuToggle?.addEventListener('click', () => {
  const isOpen = menuToggle.getAttribute('aria-expanded') === 'true';
  setMobileMenu(!isOpen);
});

mobileNav?.querySelectorAll('a').forEach((link) => {
  link.addEventListener('click', () => setMobileMenu(false));
});

const sectionIds = ['overview', 'architecture', 'acoustics', 'specs', 'buy'];
const sectionObserver = new IntersectionObserver(
  (entries) => {
    entries.forEach((entry) => {
      if (entry.isIntersecting) {
        const id = entry.target.id;
        navLinks.forEach((link) => {
          link.classList.toggle('is-active', link.dataset.nav === id);
        });
      }
    });
  },
  { rootMargin: '-40% 0px -45% 0px', threshold: 0 }
);

sectionIds.forEach((id) => {
  const el = document.getElementById(id);
  if (el) sectionObserver.observe(el);
});

/* ==================== 2. SCROLLYTELLING CANVAS ENGINE ==================== */
const scrollStage = document.getElementById('overview');
const canvas = document.getElementById('sequence-canvas');
const ctx = canvas.getContext('2d', { alpha: false });
const loadProgressEl = document.getElementById('load-progress');
const loadProgressBar = document.getElementById('load-progress-bar');
const guideLinesEl = document.getElementById('guide-lines');
const scrollCueEl = document.getElementById('scroll-cue');
const scrimSideEl = document.getElementById('scrim-side');

const chapters = Array.from(document.querySelectorAll('.chapter'));
const railItems = Array.from(document.querySelectorAll('.rail-item'));

let explosionFrames = [];
let heroImage = null;
let finalImage = null;
let totalToLoad = 1;
let loadedCount = 0;

let targetProgress = 0;
let displayProgress = 0;
let viewportW = window.innerWidth;
let viewportH = window.innerHeight;
let dpr = Math.min(window.devicePixelRatio || 1, 2);
let needsDraw = true;
let lastRenderedKey = '';

function resizeCanvas() {
  viewportW = window.innerWidth;
  viewportH = window.innerHeight;
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(viewportW * dpr);
  canvas.height = Math.round(viewportH * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  needsDraw = true;
}

window.addEventListener('resize', resizeCanvas, { passive: true });
resizeCanvas();

function computeScrollProgress() {
  if (!scrollStage) return 0;
  const rect = scrollStage.getBoundingClientRect();
  const scrollable = Math.max(1, scrollStage.offsetHeight - window.innerHeight);
  return clamp(-rect.top / scrollable, 0, 1);
}

/**
 * Draws an image with aspect-preserving framing matched seamlessly to #050505.
 * Applies a subtle bottom-right watermark fade and edge vignette only on JPG sequence frames.
 */
function drawFittedFrame(img, alpha, options = {}) {
  if (!img || !img.complete || img.naturalWidth === 0 || alpha <= 0.002) return;

  const { isJpg = false, yOffsetRatio = 0, scaleBoost = 1 } = options;
  const iw = img.naturalWidth;
  const ih = img.naturalHeight;
  const imgRatio = iw / ih;
  const vpRatio = viewportW / viewportH;

  let dw, dh;
  if (vpRatio > imgRatio) {
    // Wide screen: fit nicely inside viewport with cinematic scale
    dh = viewportH * 0.96 * scaleBoost;
    dw = dh * imgRatio;
    if (dw > viewportW * 0.98) {
      dw = viewportW * 0.98;
      dh = dw / imgRatio;
    }
  } else {
    // Narrow/portrait screen: preserve full keyboard width cleanly
    dw = viewportW * 1.08 * scaleBoost;
    dh = dw / imgRatio;
    if (dh > viewportH * 0.88) {
      dh = viewportH * 0.88;
      dw = dh * imgRatio;
    }
  }

  const dx = (viewportW - dw) / 2;
  const dy = (viewportH - dh) / 2 + viewportH * yOffsetRatio;

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.drawImage(img, dx, dy, dw, dh);

  if (isJpg) {
    // Targeted seamless charcoal mask over the faint far bottom-right sparkle on sequence JPGs
    const mx = dx + dw * 0.928;
    const my = dy + dh * 0.855;
    const mr = Math.max(dw, dh) * 0.13;
    const markGrad = ctx.createRadialGradient(mx, my, mr * 0.12, mx, my, mr);
    markGrad.addColorStop(0, '#050505');
    markGrad.addColorStop(0.58, 'rgba(5, 5, 5, 0.96)');
    markGrad.addColorStop(1, 'rgba(5, 5, 5, 0)');
    ctx.fillStyle = markGrad;
    ctx.beginPath();
    ctx.arc(mx, my, mr, 0, Math.PI * 2);
    ctx.fill();

    // Soft side edge blend so frame boundary vanishes into #050505
    const fadeW = Math.max(40, dw * 0.14);
    const leftGrad = ctx.createLinearGradient(dx, 0, dx + fadeW, 0);
    leftGrad.addColorStop(0, '#050505');
    leftGrad.addColorStop(1, 'rgba(5, 5, 5, 0)');
    ctx.fillStyle = leftGrad;
    ctx.fillRect(dx - 2, dy - 2, fadeW + 4, dh + 4);

    const rightGrad = ctx.createLinearGradient(dx + dw, 0, dx + dw - fadeW, 0);
    rightGrad.addColorStop(0, '#050505');
    rightGrad.addColorStop(1, 'rgba(5, 5, 5, 0)');
    ctx.fillStyle = rightGrad;
    ctx.fillRect(dx + dw - fadeW - 2, dy - 2, fadeW + 4, dh + 4);

    const fadeH = Math.max(36, dh * 0.14);
    const topGrad = ctx.createLinearGradient(0, dy, 0, dy + fadeH);
    topGrad.addColorStop(0, '#050505');
    topGrad.addColorStop(1, 'rgba(5, 5, 5, 0)');
    ctx.fillStyle = topGrad;
    ctx.fillRect(dx - 2, dy - 2, dw + 4, fadeH + 4);

    const botGrad = ctx.createLinearGradient(0, dy + dh, 0, dy + dh - fadeH);
    botGrad.addColorStop(0, '#050505');
    botGrad.addColorStop(1, 'rgba(5, 5, 5, 0)');
    ctx.fillStyle = botGrad;
    ctx.fillRect(dx - 2, dy + dh - fadeH - 2, dw + 4, fadeH + 4);
  }

  ctx.restore();
}

function getNearestLoadedFrame(idx) {
  if (explosionFrames[idx] && explosionFrames[idx].complete && explosionFrames[idx].naturalWidth > 0) {
    return explosionFrames[idx];
  }
  for (let offset = 1; offset < explosionFrames.length; offset++) {
    const lo = idx - offset;
    const hi = idx + offset;
    if (lo >= 0 && explosionFrames[lo]?.complete && explosionFrames[lo]?.naturalWidth > 0) {
      return explosionFrames[lo];
    }
    if (hi < explosionFrames.length && explosionFrames[hi]?.complete && explosionFrames[hi]?.naturalWidth > 0) {
      return explosionFrames[hi];
    }
  }
  return heroImage;
}

function updateChapterOverlays(p) {
  // Subtle scroll cue fade
  if (scrollCueEl) {
    scrollCueEl.style.opacity = String(1 - smoothstep(0.01, 0.07, p));
  }

  // Crisp vertical guide lines during exploded journey (14% - 83%)
  if (guideLinesEl) {
    const fadeIn = smoothstep(0.14, 0.24, p);
    const fadeOut = 1 - smoothstep(0.76, 0.86, p);
    guideLinesEl.style.opacity = String(fadeIn * fadeOut * 0.9);
  }

  // Dynamic directional scrim for left/right editorial blocks
  if (scrimSideEl) {
    const leftStrength =
      smoothstep(0.15, 0.24, p) * (1 - smoothstep(0.36, 0.43, p)) +
      smoothstep(0.64, 0.72, p) * (1 - smoothstep(0.81, 0.87, p));
    const rightStrength = smoothstep(0.39, 0.47, p) * (1 - smoothstep(0.60, 0.67, p));

    if (rightStrength > 0.02) {
      scrimSideEl.style.background =
        'linear-gradient(to left, rgba(5,5,5,0.82) 0%, rgba(5,5,5,0.4) 36%, rgba(5,5,5,0) 64%)';
      scrimSideEl.style.opacity = String(clamp(rightStrength, 0, 1));
    } else if (leftStrength > 0.02) {
      scrimSideEl.style.background =
        'linear-gradient(to right, rgba(5,5,5,0.82) 0%, rgba(5,5,5,0.4) 36%, rgba(5,5,5,0) 64%)';
      scrimSideEl.style.opacity = String(clamp(leftStrength, 0, 1));
    } else {
      scrimSideEl.style.opacity = '0';
    }
  }

  // Timed chapter windows aligned directly to brief:
  // 0: 0–15% | 1: 15–40% | 2: 40–65% | 3: 65–85% | 4: 85–100%
  const states = [
    { opacity: 1 - smoothstep(0.11, 0.17, p), y: -22 * smoothstep(0.08, 0.17, p) },
    {
      opacity: smoothstep(0.16, 0.22, p) * (1 - smoothstep(0.35, 0.41, p)),
      y: lerp(22, 0, smoothstep(0.16, 0.24, p)) - 18 * smoothstep(0.35, 0.41, p),
    },
    {
      opacity: smoothstep(0.40, 0.46, p) * (1 - smoothstep(0.60, 0.66, p)),
      y: lerp(22, 0, smoothstep(0.40, 0.48, p)) - 18 * smoothstep(0.60, 0.66, p),
    },
    {
      opacity: smoothstep(0.65, 0.71, p) * (1 - smoothstep(0.80, 0.85, p)),
      y: lerp(22, 0, smoothstep(0.65, 0.73, p)) - 18 * smoothstep(0.80, 0.85, p),
    },
    {
      opacity: smoothstep(0.84, 0.90, p),
      y: lerp(26, 0, smoothstep(0.84, 0.91, p)),
    },
  ];

  let activeChapter = 0;
  let maxOp = -1;

  chapters.forEach((el, idx) => {
    const s = states[idx];
    el.style.opacity = s.opacity.toFixed(3);
    el.style.transform = `translate3d(0, ${s.y.toFixed(1)}px, 0)`;
    const interactive = idx === 4 && s.opacity > 0.35;
    el.style.pointerEvents = interactive ? 'auto' : 'none';
    if (s.opacity > maxOp) {
      maxOp = s.opacity;
      activeChapter = idx;
    }
  });

  railItems.forEach((btn, idx) => {
    btn.classList.toggle('is-active', idx === activeChapter);
  });
}

function renderStage(p) {
  ctx.fillStyle = '#050505';
  ctx.fillRect(0, 0, viewportW, viewportH);

  // Subtle ambient warm depth behind the keyboard
  const ambient = ctx.createRadialGradient(
    viewportW * 0.5,
    viewportH * 0.48,
    0,
    viewportW * 0.5,
    viewportH * 0.48,
    Math.max(viewportW, viewportH) * 0.52
  );
  ambient.addColorStop(0, '#12100c');
  ambient.addColorStop(0.45, '#090806');
  ambient.addColorStop(1, '#050505');
  ctx.fillStyle = ambient;
  ctx.fillRect(0, 0, viewportW, viewportH);

  const count = explosionFrames.length;
  // Map scroll 0.08 -> 0.80 across explosionFrames (057 -> 107)
  // Smoothly crossfade 0.72 -> 0.86 into the razor-sharp watermark-free final image.png
  const seqT = smoothstep(0.08, 0.80, p);
  const floatIdx = count > 1 ? seqT * (count - 1) : 0;
  const idxA = Math.floor(floatIdx);
  const idxB = Math.min(count - 1, idxA + 1);
  const blend = floatIdx - idxA;

  const finalBlend = smoothstep(0.72, 0.86, p);
  const jpgAlpha = 1 - finalBlend;

  // Lift keyboard slightly in hero & finale so centered editorial copy stays uncluttered
  const heroLift = -0.055 * (1 - smoothstep(0.08, 0.24, p));
  const finaleLift = -0.075 * smoothstep(0.76, 0.90, p);
  const yOffset = heroLift + finaleLift;

  // Gentle depth scale across journey
  const scaleSeq = lerp(1.0, 1.04, seqT);
  const scaleFinal = lerp(0.97, 0.95, smoothstep(0.84, 1.0, p));

  if (jpgAlpha > 0.004 && count > 0) {
    const imgA = getNearestLoadedFrame(idxA);
    const imgB = getNearestLoadedFrame(idxB);
    drawFittedFrame(imgA, jpgAlpha, { isJpg: true, yOffsetRatio: yOffset, scaleBoost: scaleSeq });
    if (imgB && imgB !== imgA && blend > 0.01) {
      drawFittedFrame(imgB, jpgAlpha * blend, { isJpg: true, yOffsetRatio: yOffset, scaleBoost: scaleSeq });
    }
  } else if (jpgAlpha > 0.004 && heroImage) {
    drawFittedFrame(heroImage, jpgAlpha, { isJpg: true, yOffsetRatio: yOffset, scaleBoost: 1 });
  }

  // Lock on watermark-free master exploded diagram image.png at 85–100%
  if (finalBlend > 0.004 && finalImage) {
    drawFittedFrame(finalImage, finalBlend, {
      isJpg: false,
      yOffsetRatio: finaleLift,
      scaleBoost: scaleFinal,
    });
  }

  updateChapterOverlays(p);
}

function tick() {
  targetProgress = computeScrollProgress();

  if (reducedMotion) {
    displayProgress = targetProgress;
  } else {
    displayProgress += (targetProgress - displayProgress) * 0.11;
    if (Math.abs(targetProgress - displayProgress) < 0.00025) {
      displayProgress = targetProgress;
    }
  }

  const key = `${displayProgress.toFixed(4)}_${viewportW}x${viewportH}_${loadedCount}`;
  if (needsDraw || key !== lastRenderedKey) {
    renderStage(displayProgress);
    lastRenderedKey = key;
    needsDraw = false;
  }

  requestAnimationFrame(tick);
}

function updateLoadUI() {
  const pct = Math.round((loadedCount / Math.max(1, totalToLoad)) * 100);
  if (loadProgressBar) loadProgressBar.style.width = `${pct}%`;
  if (loadedCount >= totalToLoad && loadProgressEl) {
    setTimeout(() => loadProgressEl.classList.add('is-done'), 320);
  }
}

function preloadImage(src, onReady) {
  const img = new Image();
  img.decoding = 'async';
  img.onload = () => {
    loadedCount += 1;
    needsDraw = true;
    updateLoadUI();
    if (onReady) onReady(img);
  };
  img.onerror = () => {
    loadedCount += 1;
    updateLoadUI();
  };
  img.src = src;
  return img;
}

async function initScrollytelling() {
  try {
    const res = await fetch('/frames-manifest.json');
    const manifest = await res.json();
    const urls = Array.isArray(manifest.explosionFrames) ? manifest.explosionFrames : [];
    totalToLoad = urls.length + 1;

    // Prioritize hero and final master diagram immediately
    finalImage = preloadImage(manifest.finalImage || '/assets/aistudio/image_a4d7d4af.png');
    if (urls.length > 0) {
      heroImage = preloadImage(urls[0], () => {
        needsDraw = true;
        renderStage(displayProgress);
      });
      explosionFrames = urls.map((url, idx) => (idx === 0 ? heroImage : preloadImage(url)));
    } else if (manifest.assembledHero) {
      heroImage = preloadImage(manifest.assembledHero);
      explosionFrames = [heroImage];
    }
  } catch (_err) {
    // Graceful fallback if manifest fetch fails
    totalToLoad = 2;
    heroImage = preloadImage('/assets/aistudio/ezgif-frame-057_756456db.jpg');
    finalImage = preloadImage('/assets/aistudio/image_a4d7d4af.png');
    explosionFrames = [heroImage];
  }

  targetProgress = computeScrollProgress();
  displayProgress = targetProgress;
  requestAnimationFrame(tick);
}

// Chapter rail smooth scroll jump
railItems.forEach((btn) => {
  btn.addEventListener('click', () => {
    const pct = parseFloat(btn.dataset.jump || '0');
    const scrollable = Math.max(1, scrollStage.offsetHeight - window.innerHeight);
    window.scrollTo({ top: scrollStage.offsetTop + scrollable * pct, behavior: 'smooth' });
  });
});

window.addEventListener('scroll', updateHeaderState, { passive: true });
updateHeaderState();
initScrollytelling();

/* ==================== 3. SCROLL REVEAL FOR SECTIONS ==================== */
const revealEls = document.querySelectorAll('.reveal');
const revealObserver = new IntersectionObserver(
  (entries) => {
    entries.forEach((entry) => {
      if (entry.isIntersecting) {
        entry.target.classList.add('is-visible');
        revealObserver.unobserve(entry.target);
      }
    });
  },
  { threshold: 0.12 }
);
revealEls.forEach((el) => revealObserver.observe(el));

/* ==================== 4. INTERACTIVE LAYER ANATOMY ==================== */
const anatomyRows = Array.from(document.querySelectorAll('.anatomy-row'));
const anatomyBand = document.getElementById('anatomy-band');
const anatomyBandLabel = document.getElementById('anatomy-band-label');

function selectLayer(row) {
  anatomyRows.forEach((r) => {
    const active = r === row;
    r.classList.toggle('is-active', active);
    r.setAttribute('aria-selected', String(active));
  });
  if (anatomyBand) {
    anatomyBand.style.top = `${row.dataset.top}%`;
    anatomyBand.style.height = `${row.dataset.height}%`;
  }
  if (anatomyBandLabel) {
    anatomyBandLabel.textContent = row.dataset.label || '';
  }
}

anatomyRows.forEach((row) => {
  row.addEventListener('click', () => selectLayer(row));
  row.addEventListener('mouseenter', () => selectLayer(row));
});

/* ==================== 5. ACOUSTIC SOUND TESTER (WEB AUDIO API) ==================== */
const switchTabs = Array.from(document.querySelectorAll('.switch-tab'));
const profileSummary = document.getElementById('profile-summary');
const acousticCanvas = document.getElementById('acoustic-canvas');
const actx = acousticCanvas ? acousticCanvas.getContext('2d') : null;
const keycaps = Array.from(document.querySelectorAll('.keycap'));

const switchProfiles = {
  linear: {
    summary: 'Obsidian Linear — 45g actuation, 62g bottom-out, deep resonant thock.',
    bodyFreq: 185,
    bodyDecay: 0.085,
    clickFreq: 1150,
    clickGain: 0.16,
    gain: 0.36,
    spaceShift: 0.72,
    amp: 0.92,
  },
  tactile: {
    summary: 'Brass Tactile — 50g bump, 67g bottom-out, crisp authoritative snap.',
    bodyFreq: 245,
    bodyDecay: 0.065,
    clickFreq: 2150,
    clickGain: 0.24,
    gain: 0.38,
    spaceShift: 0.76,
    amp: 1.0,
  },
  silent: {
    summary: 'Whisper Silent — 42g actuation, 55g bottom-out, studio-quiet damped feel.',
    bodyFreq: 120,
    bodyDecay: 0.055,
    clickFreq: 680,
    clickGain: 0.05,
    gain: 0.2,
    spaceShift: 0.8,
    amp: 0.45,
  },
};

let currentSwitch = 'linear';
let audioContext = null;
let waveEnergy = 0;

function ensureAudio() {
  if (!audioContext) {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (AudioCtx) audioContext = new AudioCtx();
  }
  if (audioContext && audioContext.state === 'suspended') {
    audioContext.resume().catch(() => {});
  }
  return audioContext;
}

function playKeySound(isSpace = false) {
  const prof = switchProfiles[currentSwitch];
  waveEnergy = Math.min(1.2, waveEnergy + prof.amp * (isSpace ? 1.1 : 0.85));

  const ac = ensureAudio();
  if (!ac) return;

  const now = ac.currentTime;
  const shift = (isSpace ? prof.spaceShift : 1) * (0.94 + Math.random() * 0.12);

  // Low chassis thock resonance
  const osc = ac.createOscillator();
  const oscGain = ac.createGain();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(prof.bodyFreq * shift * 1.4, now);
  osc.frequency.exponentialRampToValueAtTime(prof.bodyFreq * shift * 0.42, now + prof.bodyDecay);
  oscGain.gain.setValueAtTime(prof.gain * (isSpace ? 1.15 : 1), now);
  oscGain.gain.exponentialRampToValueAtTime(0.001, now + prof.bodyDecay + 0.02);
  osc.connect(oscGain);
  oscGain.connect(ac.destination);
  osc.start(now);
  osc.stop(now + prof.bodyDecay + 0.03);

  // Short filtered keycap impact transient
  const bufferSize = Math.floor(ac.sampleRate * 0.022);
  const buffer = ac.createBuffer(1, bufferSize, ac.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < bufferSize; i++) {
    data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufferSize * 0.28));
  }
  const noise = ac.createBufferSource();
  noise.buffer = buffer;

  const filter = ac.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.value = prof.clickFreq * shift;
  filter.Q.value = currentSwitch === 'tactile' ? 1.9 : 1.1;

  const noiseGain = ac.createGain();
  noiseGain.gain.setValueAtTime(prof.clickGain, now);
  noiseGain.gain.exponentialRampToValueAtTime(0.001, now + 0.025);

  noise.connect(filter);
  filter.connect(noiseGain);
  noiseGain.connect(ac.destination);
  noise.start(now);
}

let wavePhase = 0;
function drawWaveform() {
  if (!actx || !acousticCanvas) return;
  const w = acousticCanvas.width;
  const h = acousticCanvas.height;
  actx.clearRect(0, 0, w, h);

  // Center baseline hairline
  actx.strokeStyle = 'rgba(255,255,255,0.08)';
  actx.lineWidth = 1;
  actx.beginPath();
  actx.moveTo(0, h / 2);
  actx.lineTo(w, h / 2);
  actx.stroke();

  waveEnergy *= 0.88;
  wavePhase += 0.26;

  if (waveEnergy > 0.005) {
    const grad = actx.createLinearGradient(0, 0, w, 0);
    grad.addColorStop(0, 'rgba(200,162,90,0)');
    grad.addColorStop(0.5, 'rgba(226,194,127,0.92)');
    grad.addColorStop(1, 'rgba(200,162,90,0)');

    actx.strokeStyle = grad;
    actx.lineWidth = 1.6;
    actx.beginPath();
    for (let x = 0; x <= w; x += 4) {
      const nx = x / w;
      const env = Math.sin(nx * Math.PI);
      const y =
        h / 2 +
        Math.sin(nx * 28 + wavePhase) *
          Math.cos(nx * 9 - wavePhase * 0.7) *
          (h * 0.4) *
          waveEnergy *
          env *
          env;
      if (x === 0) actx.moveTo(x, y);
      else actx.lineTo(x, y);
    }
    actx.stroke();
  }

  requestAnimationFrame(drawWaveform);
}

drawWaveform();

switchTabs.forEach((tab) => {
  tab.addEventListener('click', () => {
    currentSwitch = tab.dataset.switch || 'linear';
    switchTabs.forEach((t) => {
      const active = t === tab;
      t.classList.toggle('is-active', active);
      t.setAttribute('aria-selected', String(active));
    });
    if (profileSummary) profileSummary.textContent = switchProfiles[currentSwitch].summary;
    playKeySound(false);
  });
});

keycaps.forEach((btn) => {
  const trigger = () => {
    btn.classList.add('is-pressed');
    playKeySound(btn.dataset.key === 'Space');
    setTimeout(() => btn.classList.remove('is-pressed'), 110);
  };
  btn.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    trigger();
  });
});

// Physical keyboard play when not typing inside an input
window.addEventListener('keydown', (e) => {
  if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
  const tag = document.activeElement?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA') return;

  const acousticSection = document.getElementById('acoustics');
  if (!acousticSection) return;
  const rect = acousticSection.getBoundingClientRect();
  const inView = rect.top < window.innerHeight * 0.85 && rect.bottom > window.innerHeight * 0.15;
  if (!inView) return;

  const mapped = e.code === 'Space' ? 'Space' : e.key.toUpperCase();
  const matchingCap = keycaps.find((k) => k.dataset.key === mapped);
  if (matchingCap) {
    matchingCap.classList.add('is-pressed');
    playKeySound(mapped === 'Space');
    setTimeout(() => matchingCap.classList.remove('is-pressed'), 110);
  }
});

/* ==================== 6. CONFIGURATOR & PREVIEW SWITCH ==================== */
const BASE_PRICE = 389;
const selectedConfig = {
  switch: { value: 'Obsidian Linear', price: 0 },
  plate: { value: 'FR4 Matte Black', price: 0 },
  layout: { value: 'ANSI 75%', price: 0 },
  cable: { value: 'Graphite Braided', price: 0 },
};

const totalPriceEl = document.getElementById('total-price');
const buyPreviewImg = document.getElementById('buy-preview-img');
const buyPreviewMask = document.getElementById('buy-preview-mask');
const viewToggles = Array.from(document.querySelectorAll('.view-toggle'));

function getTotalPrice() {
  return (
    BASE_PRICE +
    selectedConfig.switch.price +
    selectedConfig.plate.price +
    selectedConfig.layout.price +
    selectedConfig.cable.price
  );
}

function getConfigSummary() {
  return `${selectedConfig.switch.value} · ${selectedConfig.plate.value} · ${selectedConfig.layout.value} · ${selectedConfig.cable.value}`;
}

function refreshPricing() {
  const total = `$${getTotalPrice()}`;
  if (totalPriceEl) totalPriceEl.textContent = total;
}

document.querySelectorAll('.config-options').forEach((groupEl) => {
  const groupName = groupEl.dataset.group;
  const options = Array.from(groupEl.querySelectorAll('.config-option'));
  options.forEach((opt) => {
    opt.addEventListener('click', () => {
      options.forEach((o) => o.classList.remove('is-active'));
      opt.classList.add('is-active');
      if (groupName && selectedConfig[groupName]) {
        selectedConfig[groupName] = {
          value: opt.dataset.value || '',
          price: Number(opt.dataset.price || 0),
        };
        refreshPricing();
      }
    });
  });
});

viewToggles.forEach((btn) => {
  btn.addEventListener('click', () => {
    viewToggles.forEach((b) => b.classList.toggle('is-active', b === btn));
    const isExploded = btn.dataset.view === 'exploded';
    if (buyPreviewImg) {
      buyPreviewImg.src = isExploded
        ? '/assets/aistudio/image_a4d7d4af.png'
        : '/assets/aistudio/ezgif-frame-057_756456db.jpg';
      buyPreviewImg.alt = isExploded
        ? 'Judgebox exploded mechanical keyboard diagram'
        : 'Judgebox Obsidian Black assembled 75% mechanical keyboard';
    }
    if (buyPreviewMask) {
      buyPreviewMask.classList.toggle('is-hidden', isExploded);
    }
  });
});

/* ==================== 7. RESERVATION MODAL ==================== */
const reserveModal = document.getElementById('reserve-modal');
const openReserveBtn = document.getElementById('open-reserve');
const closeReserveBtn = document.getElementById('close-reserve');
const doneReserveBtn = document.getElementById('done-reserve');
const reserveForm = document.getElementById('reserve-form');
const reserveEmail = document.getElementById('reserve-email');
const reserveError = document.getElementById('reserve-error');
const modalConfigSummary = document.getElementById('modal-config-summary');
const modalTotalPrice = document.getElementById('modal-total-price');
const reserveFormState = document.getElementById('reserve-form-state');
const reserveSuccessState = document.getElementById('reserve-success-state');
const successMessage = document.getElementById('success-message');
const receiptId = document.getElementById('receipt-id');
const receiptBuild = document.getElementById('receipt-build');
const receiptTotal = document.getElementById('receipt-total');

function openModal() {
  if (modalConfigSummary) modalConfigSummary.textContent = getConfigSummary();
  if (modalTotalPrice) modalTotalPrice.textContent = `$${getTotalPrice()}`;
  if (reserveFormState) reserveFormState.hidden = false;
  if (reserveSuccessState) reserveSuccessState.hidden = true;
  if (reserveError) reserveError.textContent = '';
  reserveModal.classList.add('is-open');
  reserveModal.setAttribute('aria-hidden', 'false');
  document.body.style.overflow = 'hidden';
  setTimeout(() => reserveEmail?.focus(), 120);
}

function closeModal() {
  reserveModal.classList.remove('is-open');
  reserveModal.setAttribute('aria-hidden', 'true');
  document.body.style.overflow = '';
}

openReserveBtn?.addEventListener('click', openModal);
closeReserveBtn?.addEventListener('click', closeModal);
doneReserveBtn?.addEventListener('click', closeModal);

reserveModal?.addEventListener('click', (e) => {
  if (e.target === reserveModal) closeModal();
});

window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && reserveModal.classList.contains('is-open')) {
    closeModal();
  }
});

reserveForm?.addEventListener('submit', (e) => {
  e.preventDefault();
  const email = (reserveEmail.value || '').trim();
  const valid = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
  if (!valid) {
    reserveError.textContent = 'Please enter a valid email address.';
    reserveEmail.focus();
    return;
  }

  reserveError.textContent = '';
  const code = `JB-04-${Math.floor(1000 + Math.random() * 9000)}`;
  if (receiptId) receiptId.textContent = code;
  if (receiptBuild) receiptBuild.textContent = `${selectedConfig.switch.value} · ${selectedConfig.plate.value} · ${selectedConfig.layout.value}`;
  if (receiptTotal) receiptTotal.textContent = `$${getTotalPrice()}`;
  if (successMessage) {
    successMessage.textContent = `A confirmation holding your Batch 04 slot has been prepared for ${email}.`;
  }
  reserveFormState.hidden = true;
  reserveSuccessState.hidden = false;
});
