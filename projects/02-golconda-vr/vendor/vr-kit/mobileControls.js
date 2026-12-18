/**
 * 《第404号档案馆》移动端触控摇杆与交互按钮 SDK
 * - 自动识别手机 / 平板触屏浏览器（同时显式排除 Meta Quest / Pico 等 VR 头显浏览器，避免在 VR 内误触发）
 * - 左下角：多点触控虚拟行走摇杆（独立 pointerId 追踪，支持左手推摇杆 + 右手滑屏转视角同时操作）
 * - 右下角：大尺寸动态「交互」按钮（准星命中可交互目标或对白可推进时自动高亮并显示具体动作文案）
 * - 可选飞行上下按键（用于《戈尔康达》空中升降）与顶部紧凑「菜单」按钮（供无 Esc 键的手机端暂停/返回）
 * - 仅在激活时为 body 添加 mobile-touch-active 类，自动调整手机端任务 HUD 与提示位置，零影响桌面与 VR 布局
 */

const STYLE_ID = 'archive404-mobile-controls-style';

export function isMobileBrowser() {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get('mobile') === '1') return true;
    if (params.get('mobile') === '0') return false;
  } catch {}

  const ua = navigator.userAgent || '';
  // 排除 Meta Quest / Pico / Vive 等 VR 一体机浏览器
  if (/OculusBrowser|Quest|Mobile VR|Pico|Vive|VRBrowser/i.test(ua)) {
    return false;
  }

  const mobileUA =
    /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|HarmonyOS|MicroMessenger|MQQBrowser|UCBrowser|Mobile/i.test(
      ua
    );
  const iPadOS = navigator.platform === 'MacIntel' && (navigator.maxTouchPoints || 0) > 1;
  const coarsePointer =
    Boolean(
      window.matchMedia?.('(pointer: coarse)')?.matches ||
        window.matchMedia?.('(hover: none)')?.matches
    ) &&
    ('ontouchstart' in window || (navigator.maxTouchPoints || 0) > 0) &&
    Math.min(window.innerWidth || 9999, window.innerHeight || 9999) <= 1024;

  return Boolean(mobileUA || iPadOS || coarsePointer);
}

function injectStyles() {
  if (typeof document === 'undefined' || document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = /* css */ `
    body.mobile-touch-active {
      overscroll-behavior: none;
      -webkit-user-select: none;
      user-select: none;
      -webkit-touch-callout: none;
    }

    /* 手机端自动将原左下角任务 HUD 移至左上角，为左下角虚拟摇杆让出完整操作区 */
    body.mobile-touch-active .mission-card,
    body.mobile-touch-active .objective,
    body.mobile-touch-active .mission {
      top: max(12px, env(safe-area-inset-top, 12px)) !important;
      bottom: auto !important;
      left: max(12px, env(safe-area-inset-left, 12px)) !important;
      max-width: min(62vw, 240px) !important;
      padding: 0.45rem 0.68rem !important;
      font-size: 0.78rem !important;
      line-height: 1.42 !important;
    }

    body.mobile-touch-active .mission-card strong,
    body.mobile-touch-active .objective strong {
      font-size: 0.82rem !important;
      line-height: 1.38 !important;
    }

    body.mobile-touch-active .relic-pills {
      margin-top: 0.32rem !important;
      gap: 0.28rem !important;
    }

    body.mobile-touch-active .relic-pill {
      font-size: 0.68rem !important;
      padding: 0.12rem 0.4rem !important;
    }

    body.mobile-touch-active #lockModeBtn {
      display: none !important;
    }

    body.mobile-touch-active .hud-right {
      top: max(12px, env(safe-area-inset-top, 12px)) !important;
      right: max(12px, env(safe-area-inset-right, 12px)) !important;
      gap: 0.35rem !important;
    }

    body.mobile-touch-active .sfx-pill {
      top: max(12px, env(safe-area-inset-top, 12px)) !important;
      right: max(12px, env(safe-area-inset-right, 12px)) !important;
      padding: 0.38rem 0.68rem !important;
      font-size: 0.76rem !important;
    }

    body.mobile-touch-active #toast,
    body.mobile-touch-active #caption {
      left: 50% !important;
      right: auto !important;
      transform: translateX(-50%) !important;
      bottom: calc(max(24px, env(safe-area-inset-bottom, 24px)) + 142px) !important;
      max-width: min(88vw, 380px) !important;
      text-align: center !important;
      font-size: 0.82rem !important;
    }

    body.mobile-touch-active #interactHint,
    body.mobile-touch-active #use,
    body.mobile-touch-active #hint {
      bottom: calc(max(24px, env(safe-area-inset-bottom, 24px)) + 118px) !important;
      font-size: 0.78rem !important;
      padding: 0.42rem 0.78rem !important;
    }

    body.mobile-touch-active #narrativeBox,
    body.mobile-touch-active #subtitle {
      bottom: calc(max(24px, env(safe-area-inset-bottom, 24px)) + 132px) !important;
      width: min(92vw, 460px) !important;
      padding: 0.85rem 1.05rem !important;
    }

    .a404-touch-layer {
      position: fixed;
      inset: 0;
      z-index: 26;
      pointer-events: none;
      touch-action: none;
      -webkit-user-select: none;
      user-select: none;
      font-family: "Source Sans 3", "PingFang SC", "Microsoft YaHei", sans-serif;
    }

    .a404-touch-layer[hidden] {
      display: none !important;
    }

    /* 主题变量：默认深色沉浸（卧室 / 戈尔康达 / 夜游者） */
    .a404-touch-layer {
      --mc-bg: rgba(14, 22, 26, 0.56);
      --mc-border: rgba(242, 212, 152, 0.48);
      --mc-ink: #fff6e2;
      --mc-knob: rgba(247, 226, 181, 0.86);
      --mc-knob-border: rgba(255, 250, 236, 0.92);
      --mc-accent: #e8b85f;
      --mc-accent-ink: #172026;
      --mc-shadow: rgba(0, 0, 0, 0.36);
    }

    /* 浅色主题（白色展厅冷白态） */
    .a404-touch-layer.theme-light {
      --mc-bg: rgba(244, 248, 252, 0.72);
      --mc-border: rgba(46, 76, 106, 0.42);
      --mc-ink: #1b2836;
      --mc-knob: rgba(34, 62, 90, 0.84);
      --mc-knob-border: rgba(255, 255, 255, 0.92);
      --mc-accent: #2d5a82;
      --mc-accent-ink: #ffffff;
      --mc-shadow: rgba(22, 36, 52, 0.18);
    }

    /* 白色展厅转为暖木展厅时自动同步暖金配色 */
    body.warm .a404-touch-layer.theme-light {
      --mc-bg: rgba(248, 238, 220, 0.76);
      --mc-border: rgba(164, 114, 52, 0.52);
      --mc-ink: #382514;
      --mc-knob: rgba(168, 112, 46, 0.88);
      --mc-knob-border: rgba(255, 248, 232, 0.94);
      --mc-accent: #b87a2a;
      --mc-accent-ink: #fffaf0;
      --mc-shadow: rgba(58, 36, 16, 0.2);
    }

    /* 左下角虚拟行走摇杆 */
    .a404-joy-zone {
      position: absolute;
      left: max(18px, env(safe-area-inset-left, 18px));
      bottom: max(22px, env(safe-area-inset-bottom, 22px));
      width: 126px;
      height: 126px;
      border-radius: 50%;
      pointer-events: auto;
      touch-action: none;
      display: flex;
      align-items: center;
      justify-content: center;
      background: var(--mc-bg);
      border: 2px solid var(--mc-border);
      box-shadow: 0 8px 24px var(--mc-shadow), inset 0 0 18px rgba(255, 255, 255, 0.08);
      backdrop-filter: blur(8px);
      -webkit-backdrop-filter: blur(8px);
    }

    .a404-joy-ring {
      position: absolute;
      inset: 14px;
      border-radius: 50%;
      border: 1px dashed var(--mc-border);
      opacity: 0.65;
      pointer-events: none;
    }

    .a404-joy-arrows {
      position: absolute;
      inset: 6px;
      pointer-events: none;
      color: var(--mc-ink);
      opacity: 0.45;
      font-size: 10px;
      font-weight: 700;
    }

    .a404-joy-arrows span {
      position: absolute;
      line-height: 1;
    }
    .a404-joy-arrows .up { top: 2px; left: 50%; transform: translateX(-50%); }
    .a404-joy-arrows .down { bottom: 2px; left: 50%; transform: translateX(-50%); }
    .a404-joy-arrows .left { left: 4px; top: 50%; transform: translateY(-50%); }
    .a404-joy-arrows .right { right: 4px; top: 50%; transform: translateY(-50%); }

    .a404-joy-knob {
      width: 52px;
      height: 52px;
      border-radius: 50%;
      background: var(--mc-knob);
      border: 2px solid var(--mc-knob-border);
      box-shadow: 0 4px 14px var(--mc-shadow);
      transform: translate3d(0, 0, 0);
      transition: transform 0.08s ease-out;
      pointer-events: none;
    }

    .a404-joy-zone.active .a404-joy-knob {
      transition: none;
    }

    .a404-joy-label {
      position: absolute;
      bottom: -20px;
      left: 50%;
      transform: translateX(-50%);
      font-size: 11px;
      letter-spacing: 0.12em;
      color: var(--mc-ink);
      opacity: 0.72;
      white-space: nowrap;
      pointer-events: none;
      text-shadow: 0 1px 4px var(--mc-shadow);
    }

    /* 右下角交互与飞行控制区 */
    .a404-right-pad {
      position: absolute;
      right: max(18px, env(safe-area-inset-right, 18px));
      bottom: max(24px, env(safe-area-inset-bottom, 24px));
      display: flex;
      flex-direction: column;
      align-items: flex-end;
      gap: 12px;
      pointer-events: none;
    }

    .a404-flight-col {
      display: flex;
      flex-direction: column;
      gap: 8px;
      pointer-events: none;
    }

    .a404-flight-btn {
      pointer-events: auto;
      touch-action: none;
      min-width: 68px;
      height: 44px;
      padding: 0 14px;
      border-radius: 999px;
      background: var(--mc-bg);
      border: 1.5px solid var(--mc-border);
      color: var(--mc-ink);
      font-size: 13px;
      font-weight: 600;
      letter-spacing: 0.06em;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 4px;
      box-shadow: 0 6px 18px var(--mc-shadow);
      backdrop-filter: blur(8px);
      -webkit-backdrop-filter: blur(8px);
      cursor: pointer;
    }

    .a404-flight-btn.pressed {
      background: var(--mc-accent);
      color: var(--mc-accent-ink);
      border-color: var(--mc-knob-border);
      transform: scale(0.95);
    }

    .a404-interact-wrap {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 6px;
      pointer-events: none;
    }

    .a404-interact-tip {
      font-size: 12px;
      font-weight: 600;
      color: var(--mc-ink);
      background: var(--mc-bg);
      border: 1px solid var(--mc-border);
      border-radius: 999px;
      padding: 3px 10px;
      max-width: 170px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      box-shadow: 0 4px 12px var(--mc-shadow);
      backdrop-filter: blur(8px);
      -webkit-backdrop-filter: blur(8px);
      opacity: 0;
      transform: translateY(4px);
      transition: opacity 0.16s ease, transform 0.16s ease;
    }

    .a404-interact-tip.visible {
      opacity: 1;
      transform: translateY(0);
    }

    .a404-interact-btn {
      pointer-events: auto;
      touch-action: none;
      width: 82px;
      height: 82px;
      border-radius: 50%;
      background: var(--mc-bg);
      border: 2px solid var(--mc-border);
      color: var(--mc-ink);
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 3px;
      padding: 0;
      min-height: 0;
      box-shadow: 0 8px 24px var(--mc-shadow);
      backdrop-filter: blur(8px);
      -webkit-backdrop-filter: blur(8px);
      transition: transform 0.12s ease, background 0.18s ease, border-color 0.18s ease, box-shadow 0.18s ease;
      cursor: pointer;
    }

    .a404-interact-btn svg {
      width: 24px;
      height: 24px;
      stroke: currentColor;
      fill: none;
      stroke-width: 2;
      stroke-linecap: round;
      stroke-linejoin: round;
      pointer-events: none;
    }

    .a404-interact-btn span {
      font-size: 13px;
      font-weight: 700;
      letter-spacing: 0.08em;
      line-height: 1;
      pointer-events: none;
    }

    .a404-interact-btn.ready {
      background: var(--mc-accent);
      color: var(--mc-accent-ink);
      border-color: var(--mc-knob-border);
      box-shadow: 0 0 0 5px rgba(232, 184, 95, 0.26), 0 10px 26px var(--mc-shadow);
      animation: a404InteractPulse 1.6s infinite ease-in-out;
    }

    .a404-interact-btn.pressed {
      transform: scale(0.92) !important;
      animation: none !important;
    }

    @keyframes a404InteractPulse {
      0%, 100% { box-shadow: 0 0 0 3px rgba(232, 184, 95, 0.22), 0 8px 22px var(--mc-shadow); }
      50% { box-shadow: 0 0 0 9px rgba(232, 184, 95, 0.36), 0 10px 28px var(--mc-shadow); }
    }

    /* 手机端章节内右上角紧凑暂停菜单按钮（紧邻音效按钮下方） */
    .a404-mobile-pause {
      position: absolute;
      top: calc(max(12px, env(safe-area-inset-top, 12px)) + 40px);
      right: max(12px, env(safe-area-inset-right, 12px));
      pointer-events: auto;
      touch-action: none;
      min-height: 0;
      padding: 0.38rem 0.72rem;
      border-radius: 4px;
      background: var(--mc-bg);
      border: 1px solid var(--mc-border);
      color: var(--mc-ink);
      font-size: 0.76rem;
      font-weight: 600;
      letter-spacing: 0.06em;
      backdrop-filter: blur(8px);
      -webkit-backdrop-filter: blur(8px);
      cursor: pointer;
    }

    /* 横屏小高度手机自适应缩放，防止遮挡画面 */
    @media (max-height: 460px) {
      .a404-joy-zone {
        width: 108px;
        height: 108px;
        bottom: max(14px, env(safe-area-inset-bottom, 14px));
      }
      .a404-joy-knob {
        width: 44px;
        height: 44px;
      }
      .a404-joy-label {
        display: none;
      }
      .a404-right-pad {
        bottom: max(14px, env(safe-area-inset-bottom, 14px));
        gap: 8px;
      }
      .a404-interact-btn {
        width: 72px;
        height: 72px;
      }
      .a404-flight-btn {
        height: 36px;
        font-size: 12px;
      }
    }
  `;
  document.head.appendChild(style);
}

export function createMobileControls({
  theme = 'dark',
  enableFlight = false,
  onInteract = () => {},
  onPause = null,
  onUserActivity = () => {}
} = {}) {
  const enabled = isMobileBrowser();
  const move = { x: 0, y: 0 };
  let flyDir = 0;
  let visible = false;

  if (!enabled || typeof document === 'undefined') {
    return {
      isMobile: false,
      getMove: () => move,
      getFly: () => 0,
      setVisible: () => {},
      setInteractState: () => {},
      setFlightVisible: () => {},
      reset: () => {},
      dispose: () => {}
    };
  }

  injectStyles();
  document.body.classList.add('mobile-touch-active');

  const layer = document.createElement('div');
  layer.className = `a404-touch-layer ${theme === 'light' ? 'theme-light' : 'theme-dark'}`;
  layer.hidden = true;
  layer.setAttribute('aria-label', '移动端虚拟摇杆与交互按钮');

  // 1) 左下角虚拟行走摇杆
  const joyZone = document.createElement('div');
  joyZone.className = 'a404-joy-zone';
  joyZone.innerHTML = `
    <div class="a404-joy-ring"></div>
    <div class="a404-joy-arrows" aria-hidden="true">
      <span class="up">▲</span>
      <span class="down">▼</span>
      <span class="left">◀</span>
      <span class="right">▶</span>
    </div>
    <div class="a404-joy-knob"></div>
    <div class="a404-joy-label">${enableFlight ? '移动' : '行走'}</div>
  `;
  const joyKnob = joyZone.querySelector('.a404-joy-knob');
  layer.appendChild(joyZone);

  // 2) 右下角交互区（含可选飞行升降按钮）
  const rightPad = document.createElement('div');
  rightPad.className = 'a404-right-pad';

  let flightCol = null;
  let upBtn = null;
  let downBtn = null;
  let upPointerId = null;
  let downPointerId = null;

  if (enableFlight) {
    flightCol = document.createElement('div');
    flightCol.className = 'a404-flight-col';

    upBtn = document.createElement('button');
    upBtn.type = 'button';
    upBtn.className = 'a404-flight-btn';
    upBtn.textContent = '▲ 上升';

    downBtn = document.createElement('button');
    downBtn.type = 'button';
    downBtn.className = 'a404-flight-btn';
    downBtn.textContent = '▼ 下降';

    flightCol.appendChild(upBtn);
    flightCol.appendChild(downBtn);
    rightPad.appendChild(flightCol);
  }

  const interactWrap = document.createElement('div');
  interactWrap.className = 'a404-interact-wrap';

  const interactTip = document.createElement('div');
  interactTip.className = 'a404-interact-tip';
  interactWrap.appendChild(interactTip);

  const interactBtn = document.createElement('button');
  interactBtn.type = 'button';
  interactBtn.className = 'a404-interact-btn';
  interactBtn.innerHTML = `
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 3v3m0 12v3M3 12h3m12 0h3"/>
      <circle cx="12" cy="12" r="4"/>
    </svg>
    <span>交互</span>
  `;
  const interactBtnText = interactBtn.querySelector('span');
  interactWrap.appendChild(interactBtn);
  rightPad.appendChild(interactWrap);
  layer.appendChild(rightPad);

  // 3) 可选顶部紧凑菜单按钮（用于无内置菜单按钮的 3 个子关卡）
  let pauseBtn = null;
  if (typeof onPause === 'function') {
    pauseBtn = document.createElement('button');
    pauseBtn.type = 'button';
    pauseBtn.className = 'a404-mobile-pause';
    pauseBtn.textContent = '菜单';
    pauseBtn.addEventListener('pointerdown', e => {
      e.preventDefault();
      e.stopPropagation();
      onUserActivity();
      reset();
      onPause();
    });
    layer.appendChild(pauseBtn);
  }

  document.body.appendChild(layer);

  // ================= 虚拟摇杆多点触控状态 =================
  let joyPointerId = null;
  let joyCenterX = 0;
  let joyCenterY = 0;
  let joyMaxRadius = 42;

  function updateJoyFromClient(clientX, clientY) {
    const dx = clientX - joyCenterX;
    const dy = clientY - joyCenterY;
    const dist = Math.hypot(dx, dy);
    const clamped = Math.min(dist, joyMaxRadius);
    const angle = Math.atan2(dy, dx);
    const kx = clamped * Math.cos(angle);
    const ky = clamped * Math.sin(angle);
    joyKnob.style.transform = `translate3d(${kx.toFixed(1)}px, ${ky.toFixed(1)}px, 0)`;

    const norm = clamped / Math.max(1, joyMaxRadius);
    if (norm < 0.12) {
      move.x = 0;
      move.y = 0;
    } else {
      const scaled = (norm - 0.12) / 0.88;
      move.x = Math.cos(angle) * scaled;
      // 向上推屏幕 dy < 0，对应前进 forward > 0
      move.y = -Math.sin(angle) * scaled;
    }
  }

  function releaseJoy() {
    if (joyPointerId !== null && joyZone.hasPointerCapture?.(joyPointerId)) {
      try {
        joyZone.releasePointerCapture(joyPointerId);
      } catch {}
    }
    joyPointerId = null;
    joyZone.classList.remove('active');
    joyKnob.style.transform = 'translate3d(0, 0, 0)';
    move.x = 0;
    move.y = 0;
  }

  joyZone.addEventListener('pointerdown', e => {
    if (joyPointerId !== null) return;
    e.preventDefault();
    e.stopPropagation();
    onUserActivity();
    const rect = joyZone.getBoundingClientRect();
    joyCenterX = rect.left + rect.width / 2;
    joyCenterY = rect.top + rect.height / 2;
    joyMaxRadius = Math.max(28, rect.width * 0.34);
    joyPointerId = e.pointerId;
    joyZone.classList.add('active');
    try {
      joyZone.setPointerCapture(e.pointerId);
    } catch {}
    updateJoyFromClient(e.clientX, e.clientY);
  });

  joyZone.addEventListener('pointermove', e => {
    if (e.pointerId !== joyPointerId) return;
    e.preventDefault();
    e.stopPropagation();
    updateJoyFromClient(e.clientX, e.clientY);
  });

  joyZone.addEventListener('pointerup', e => {
    if (e.pointerId !== joyPointerId) return;
    e.preventDefault();
    e.stopPropagation();
    releaseJoy();
  });

  joyZone.addEventListener('pointercancel', e => {
    if (e.pointerId !== joyPointerId) return;
    releaseJoy();
  });

  // ================= 飞行上升 / 下降按键 =================
  function recomputeFly() {
    flyDir = (upPointerId !== null ? 1 : 0) - (downPointerId !== null ? 1 : 0);
  }

  function bindHoldButton(btn, isUp) {
    if (!btn) return;
    btn.addEventListener('pointerdown', e => {
      e.preventDefault();
      e.stopPropagation();
      onUserActivity();
      if (isUp) upPointerId = e.pointerId;
      else downPointerId = e.pointerId;
      btn.classList.add('pressed');
      try {
        btn.setPointerCapture(e.pointerId);
      } catch {}
      recomputeFly();
    });
    const endHold = e => {
      const targetId = isUp ? upPointerId : downPointerId;
      if (e.pointerId !== targetId) return;
      if (btn.hasPointerCapture?.(e.pointerId)) {
        try {
          btn.releasePointerCapture(e.pointerId);
        } catch {}
      }
      if (isUp) upPointerId = null;
      else downPointerId = null;
      btn.classList.remove('pressed');
      recomputeFly();
    };
    btn.addEventListener('pointerup', endHold);
    btn.addEventListener('pointercancel', endHold);
  }

  bindHoldButton(upBtn, true);
  bindHoldButton(downBtn, false);

  // ================= 交互主按钮 =================
  let interactPressTimer = null;
  interactBtn.addEventListener('pointerdown', e => {
    e.preventDefault();
    e.stopPropagation();
    onUserActivity();
    interactBtn.classList.add('pressed');
    if (interactPressTimer) clearTimeout(interactPressTimer);
    interactPressTimer = setTimeout(() => {
      interactBtn.classList.remove('pressed');
    }, 150);
    try {
      navigator.vibrate?.(12);
    } catch {}
    onInteract();
  });

  interactBtn.addEventListener('pointerup', e => {
    e.preventDefault();
    e.stopPropagation();
    interactBtn.classList.remove('pressed');
  });

  function reset() {
    releaseJoy();
    upPointerId = null;
    downPointerId = null;
    flyDir = 0;
    upBtn?.classList.remove('pressed');
    downBtn?.classList.remove('pressed');
    interactBtn.classList.remove('pressed');
  }

  function setVisible(flag) {
    const next = Boolean(flag);
    if (visible === next) return;
    visible = next;
    layer.hidden = !next;
    if (!next) reset();
  }

  let lastInteractActive = false;
  let lastInteractTip = '';
  let lastBtnText = '交互';

  function setInteractState({ active = false, label = '', buttonText = '交互' } = {}) {
    const isActive = Boolean(active);
    const tipStr = isActive && label ? String(label).replace(/^点击\s*\/\s*贴掌\s*·\s*/, '').replace(/^点击\s*\/\s*扳机\s*·\s*/, '') : '';
    const btnStr = String(buttonText || '交互');

    if (isActive !== lastInteractActive) {
      lastInteractActive = isActive;
      interactBtn.classList.toggle('ready', isActive);
    }
    if (btnStr !== lastBtnText) {
      lastBtnText = btnStr;
      interactBtnText.textContent = btnStr;
    }
    if (tipStr !== lastInteractTip) {
      lastInteractTip = tipStr;
      interactTip.textContent = tipStr;
      interactTip.classList.toggle('visible', Boolean(tipStr));
    }
  }

  function setFlightVisible(flag) {
    if (!flightCol) return;
    const show = Boolean(flag);
    flightCol.hidden = !show;
    if (!show) {
      upPointerId = null;
      downPointerId = null;
      flyDir = 0;
      upBtn?.classList.remove('pressed');
      downBtn?.classList.remove('pressed');
    }
  }

  const onBlur = () => reset();
  const onVisChange = () => {
    if (document.hidden) reset();
  };
  window.addEventListener('blur', onBlur);
  document.addEventListener('visibilitychange', onVisChange);

  function dispose() {
    reset();
    window.removeEventListener('blur', onBlur);
    document.removeEventListener('visibilitychange', onVisChange);
    layer.remove();
  }

  return {
    isMobile: true,
    getMove: () => move,
    getFly: () => flyDir,
    setVisible,
    setInteractState,
    setFlightVisible,
    reset,
    dispose
  };
}
