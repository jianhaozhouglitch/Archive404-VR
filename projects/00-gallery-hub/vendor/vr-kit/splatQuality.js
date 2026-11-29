/**
 * 《第404号档案馆 VR》3D Gaussian Splatting 桌面抗畸变 + Meta Quest WebXR 立体渲染自适应画质模块
 */

export const NATURAL_VERTICAL_FOV = 55;

export function computeNaturalFov(aspect) {
  if (aspect < 1.1) {
    return Math.min(68, Math.round(55 * (1.15 / Math.max(0.6, aspect))));
  }
  return NATURAL_VERTICAL_FOV;
}

export function isStandaloneQuestBrowser() {
  const ua = navigator.userAgent || '';
  return /OculusBrowser|Quest/i.test(ua);
}

const DESKTOP_PRESETS = {
  high: {
    name: '高保真抗畸变',
    pixelBudget: 2450000,
    lodSplatCount: 1400000,
    lodSplatScale: 0.9,
    maxStdDev: 2.35,
    maxPixelRadius: 132,
    clipXY: 1.24,
    blurAmount: 0.22,
    minAlpha: 0.006
  },
  crisp: {
    name: '极致净边锐化',
    pixelBudget: 2750000,
    lodSplatCount: 1650000,
    lodSplatScale: 0.84,
    maxStdDev: 2.05,
    maxPixelRadius: 96,
    clipXY: 1.18,
    blurAmount: 0.16,
    minAlpha: 0.024
  },
  smooth: {
    name: '流畅优先',
    pixelBudget: 1650000,
    lodSplatCount: 820000,
    lodSplatScale: 0.95,
    maxStdDev: 2.45,
    maxPixelRadius: 148,
    clipXY: 1.28,
    blurAmount: 0.26,
    minAlpha: 0.014
  }
};

// Meta Quest 2 / 3 / 3S 立体双目 3DGS 自适应档位
const VR_PRESETS = {
  smooth: {
    name: 'VR 流畅',
    lodSplatCount: 340000,
    lodSplatScale: 1.04,
    maxStdDev: 2.35,
    maxPixelRadius: 96,
    clipXY: 1.22,
    blurAmount: 0.28,
    minAlpha: 0.02,
    framebufferScale: 0.72,
    foveation: 1.0
  },
  balanced: {
    name: 'VR 均衡',
    lodSplatCount: 540000,
    lodSplatScale: 0.96,
    maxStdDev: 2.35,
    maxPixelRadius: 112,
    clipXY: 1.24,
    blurAmount: 0.24,
    minAlpha: 0.014,
    framebufferScale: 0.80,
    foveation: 0.85
  },
  high: {
    name: 'VR 高清',
    lodSplatCount: 860000,
    lodSplatScale: 0.9,
    maxStdDev: 2.3,
    maxPixelRadius: 128,
    clipXY: 1.24,
    blurAmount: 0.22,
    minAlpha: 0.01,
    framebufferScale: 0.90,
    foveation: 0.65
  }
};

const DESKTOP_ORDER = ['high', 'crisp', 'smooth'];
const VR_ORDER = ['smooth', 'balanced', 'high'];

export function createCrispSparkOptions(renderer, sceneType = 'indoor') {
  const quest = isStandaloneQuestBrowser();
  const p = quest ? VR_PRESETS.balanced : DESKTOP_PRESETS.high;
  return {
    renderer,
    lodSplatCount: quest
      ? (sceneType === 'golconda' ? 460000 : p.lodSplatCount)
      : (sceneType === 'golconda' ? 1100000 : p.lodSplatCount),
    lodSplatScale: p.lodSplatScale,
    coneFoveate: quest ? 0.85 : 1.0,
    behindFoveate: quest ? 0.38 : 0.55,
    coneFov0: 105,
    coneFov: 142,
    maxStdDev: p.maxStdDev,
    maxPixelRadius: p.maxPixelRadius,
    clipXY: p.clipXY,
    blurAmount: p.blurAmount,
    preBlurAmount: 0.0,
    minAlpha: p.minAlpha,
    falloff: 1.0
  };
}

export function installQualityController({ spark, camera, renderer, initialVRQuality = 'balanced', onNotice }) {
  let presetIndex = 0;
  let vrQualityKey = VR_PRESETS[initialVRQuality] ? initialVRQuality : 'balanced';
  let pixelBudget = DESKTOP_PRESETS.high.pixelBudget;
  let inVR = false;

  function applyResize() {
    // WebXR 渲染时禁止调用 setSize / setPixelRatio，避免破坏 XR 立体帧缓冲
    if (renderer.xr?.isPresenting) return;
    const w = window.innerWidth;
    const h = window.innerHeight;
    const aspect = w / Math.max(1, h);
    camera.aspect = aspect;
    camera.fov = computeNaturalFov(aspect);
    camera.updateProjectionMatrix();
    const dpr = Math.min(window.devicePixelRatio || 1, Math.sqrt(pixelBudget / Math.max(1, w * h)));
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h, false);
  }

  function applySparkParams(p, isVRMode) {
    if (!spark) return;
    spark.lodSplatCount = p.lodSplatCount;
    spark.lodSplatScale = p.lodSplatScale;
    spark.coneFoveate = isVRMode ? 0.82 : 1.0;
    spark.behindFoveate = isVRMode ? 0.35 : 0.55;
    spark.maxStdDev = p.maxStdDev;
    spark.maxPixelRadius = p.maxPixelRadius;
    spark.clipXY = p.clipXY;
    spark.blurAmount = p.blurAmount;
    spark.minAlpha = p.minAlpha;
    spark.dirty = true;
  }

  function applyPreset(key, notify = false) {
    const p = DESKTOP_PRESETS[key] || DESKTOP_PRESETS.high;
    pixelBudget = p.pixelBudget;
    if (!inVR) {
      applySparkParams(p, false);
      applyResize();
    }
    if (notify && onNotice) {
      onNotice(`高斯渲染画质：${p.name} (F3 切换)`);
    }
  }

  function applyVRQuality(key, notify = false) {
    const next = VR_PRESETS[key] ? key : 'balanced';
    vrQualityKey = next;
    const p = VR_PRESETS[next];
    if (renderer.xr) {
      try {
        if (!renderer.xr.isPresenting && typeof renderer.xr.setFramebufferScaleFactor === 'function') {
          renderer.xr.setFramebufferScaleFactor(p.framebufferScale);
        }
        if (typeof renderer.xr.setFoveation === 'function') {
          renderer.xr.setFoveation(p.foveation);
        }
      } catch {}
    }
    if (inVR) {
      applySparkParams(p, true);
    }
    if (notify && onNotice) {
      onNotice(`VR 画质档位：${p.name}`);
    }
    return next;
  }

  function setVRMode(active) {
    inVR = Boolean(active);
    if (inVR) {
      applyVRQuality(vrQualityKey, false);
    } else {
      applyPreset(DESKTOP_ORDER[presetIndex], false);
    }
  }

  function cyclePreset() {
    if (inVR) {
      const idx = (VR_ORDER.indexOf(vrQualityKey) + 1) % VR_ORDER.length;
      return applyVRQuality(VR_ORDER[idx], true);
    }
    presetIndex = (presetIndex + 1) % DESKTOP_ORDER.length;
    applyPreset(DESKTOP_ORDER[presetIndex], true);
    return DESKTOP_ORDER[presetIndex];
  }

  function cycleVRQuality() {
    const idx = (VR_ORDER.indexOf(vrQualityKey) + 1) % VR_ORDER.length;
    return applyVRQuality(VR_ORDER[idx], true);
  }

  function gentleFpsGuard(fps) {
    if (!spark) return false;
    if (inVR && fps < 42) {
      spark.lodSplatCount = Math.max(260000, Math.round(spark.lodSplatCount * 0.86));
      spark.dirty = true;
      return true;
    }
    if (!inVR && fps < 15) {
      spark.lodSplatCount = Math.max(780000, Math.round(spark.lodSplatCount * 0.88));
      pixelBudget = Math.max(1150000, Math.round(pixelBudget * 0.88));
      applyResize();
      return true;
    }
    return false;
  }

  window.addEventListener('keydown', e => {
    if (e.code === 'F3' && !e.repeat) {
      e.preventDefault();
      cyclePreset();
    }
  });

  applyPreset('high', false);
  applyVRQuality(vrQualityKey, false);

  return {
    resize: applyResize,
    applyPreset,
    applyVRQuality,
    cyclePreset,
    cycleVRQuality,
    setVRMode,
    gentleFpsGuard,
    getVRQuality: () => vrQualityKey,
    getVRQualityLabel: () => VR_PRESETS[vrQualityKey]?.name || 'VR 均衡',
    getPixelBudget: () => pixelBudget
  };
}
