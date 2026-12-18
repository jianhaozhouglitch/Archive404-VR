/**
 * 跨场景高可靠第一人称视角控制器
 * 解决 Windows 高 DPI / 嵌入式 WebView / Chromium Pointer Lock 导致的 movementX 死循环无限旋转问题：
 * 1. 默认使用基于 clientX / clientY 差值的左键/右键拖拽环顾（零 movementX 依赖，松手即停，绝不自转）。
 * 2. 短按左键（位移 < 6px）自动判定为点击交互；拖拽则只转视角不误触交互。
 * 3. 可选按 L 键（或按钮）开启 FPS 鼠标锁定模式，并内置初始跳变抑制 + 异常 warp 死循环自动熔断回退。
 */

export function createLookControls({
  canvas,
  camera,
  pitchLimit = 1.44,
  dragSensitivity = 0.0042,
  lockSensitivity = 0.0021,
  canLook = () => true,
  onClickInteract = () => {},
  onUserActivity = () => {},
  onLockStateChange = () => {},
  onFallbackNotice = () => {}
}) {
  let dragging = false;
  let activePointerId = null;
  let activePointerType = 'mouse';
  let downX = 0;
  let downY = 0;
  let lastX = 0;
  let lastY = 0;
  let movedDist = 0;
  let downButton = 0;

  // 禁止移动端浏览器在 3D 画布上触发默认滚动 / 下拉刷新 / 双指缩放
  if (canvas && canvas.style) {
    canvas.style.touchAction = 'none';
  }

  let locked = false;
  let lockStartedAt = 0;
  let anomalyScore = 0;
  let lastMoveTime = 0;
  let consecutiveLarge = 0;

  const clampPitch = v => Math.max(-pitchLimit, Math.min(pitchLimit, v));

  function stopDragging() {
    if (activePointerId !== null && canvas.hasPointerCapture?.(activePointerId)) {
      try {
        canvas.releasePointerCapture(activePointerId);
      } catch {}
    }
    dragging = false;
    activePointerId = null;
    canvas.style.cursor = locked ? 'none' : 'grab';
  }

  function exitLock() {
    if (document.pointerLockElement === canvas) {
      try {
        document.exitPointerLock();
      } catch {}
    }
    locked = false;
    onLockStateChange(false);
    canvas.style.cursor = 'grab';
  }

  function requestLock() {
    if (!canvas.requestPointerLock) {
      onFallbackNotice('当前浏览器不支持鼠标锁定，请继续使用鼠标拖拽环顾。');
      return;
    }
    try {
      const promise = canvas.requestPointerLock({ unadjustedMovement: true });
      if (promise && typeof promise.catch === 'function') {
        promise.catch(() => {
          // 回退不带 options 再试一次
          try {
            canvas.requestPointerLock()?.catch?.(() => {});
          } catch {}
        });
      }
    } catch {
      try {
        canvas.requestPointerLock();
      } catch {}
    }
  }

  function toggleLock() {
    if (locked || document.pointerLockElement === canvas) {
      exitLock();
    } else {
      requestLock();
    }
  }

  function onPointerDown(e) {
    if (!canLook()) return;
    const isTouch = e.pointerType === 'touch';
    if (!isTouch && e.button !== 0 && e.button !== 2) return;
    // 已有正在拖拽的视角手指时，忽略后续多指误触
    if (dragging && activePointerId !== null && e.pointerId !== activePointerId) return;
    onUserActivity();

    if (!isTouch && document.pointerLockElement === canvas) {
      if (e.button === 0) onClickInteract(e);
      return;
    }

    if (isTouch) e.preventDefault();
    dragging = true;
    activePointerId = e.pointerId;
    activePointerType = e.pointerType || 'mouse';
    downButton = isTouch ? 0 : e.button;
    downX = lastX = e.clientX;
    downY = lastY = e.clientY;
    movedDist = 0;
    canvas.style.cursor = 'grabbing';
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {}
  }

  function onPointerMove(e) {
    if (!dragging || e.pointerId !== activePointerId) return;
    if (!canLook()) {
      stopDragging();
      return;
    }
    if (activePointerType === 'touch') e.preventDefault();
    const dx = e.clientX - lastX;
    const dy = e.clientY - lastY;
    lastX = e.clientX;
    lastY = e.clientY;

    // 过滤偶发极端跳帧
    if (Math.abs(dx) > 160 || Math.abs(dy) > 160) return;

    movedDist += Math.hypot(dx, dy);
    const sens = activePointerType === 'touch' ? dragSensitivity * 1.32 : dragSensitivity;
    camera.rotation.y -= dx * sens;
    camera.rotation.x = clampPitch(camera.rotation.x - dy * sens);
  }

  function onPointerUp(e) {
    if (!dragging) return;
    if (activePointerId !== null && e.pointerId !== undefined && e.pointerId !== activePointerId) return;
    const tapThreshold = activePointerType === 'touch' ? 12 : 6;
    const wasClick = downButton === 0 && movedDist < tapThreshold;
    stopDragging();
    if (wasClick && canLook()) {
      onClickInteract(e);
    }
  }

  function onMouseMoveLocked(e) {
    if (!locked || document.pointerLockElement !== canvas) return;
    if (!canLook()) return;

    const now = performance.now();
    // 刚锁定后的前 180ms 丢弃初始光标居中跳变
    if (now - lockStartedAt < 180) return;

    const mx = e.movementX || 0;
    const my = e.movementY || 0;
    const mag = Math.hypot(mx, my);

    // 衰减异常分
    if (now - lastMoveTime > 250) {
      anomalyScore = Math.max(0, anomalyScore - 2);
      consecutiveLarge = 0;
    }
    lastMoveTime = now;

    // 检测 WebView / 高 DPI PointerLock warp 死循环异常
    if (Math.abs(mx) > 95 || Math.abs(my) > 95) {
      anomalyScore += 2;
      consecutiveLarge++;
      if (anomalyScore >= 5 || consecutiveLarge >= 3) {
        exitLock();
        onFallbackNotice('检测到当前窗口鼠标锁定异常，已自动切换为按住鼠标拖拽环顾。');
      }
      return;
    }

    // 某些内置浏览器 warp 会稳定每帧输出固定中等数值且光标不动
    if (mag > 45) {
      anomalyScore += 0.6;
      if (anomalyScore >= 12) {
        exitLock();
        onFallbackNotice('检测到视角异常漂移，已自动切换为按住鼠标拖拽环顾。');
        return;
      }
    } else {
      anomalyScore = Math.max(0, anomalyScore - 0.15);
      consecutiveLarge = 0;
    }

    camera.rotation.y -= mx * lockSensitivity;
    camera.rotation.x = clampPitch(camera.rotation.x - my * lockSensitivity);
  }

  function onPointerLockChange() {
    const nowLocked = document.pointerLockElement === canvas;
    locked = nowLocked;
    if (nowLocked) {
      stopDragging();
      lockStartedAt = performance.now();
      anomalyScore = 0;
      consecutiveLarge = 0;
      canvas.style.cursor = 'none';
    } else {
      canvas.style.cursor = 'grab';
    }
    onLockStateChange(nowLocked);
  }

  function onContextMenu(e) {
    if (canLook()) e.preventDefault();
  }

  canvas.style.cursor = 'grab';
  canvas.addEventListener('pointerdown', onPointerDown);
  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', onPointerUp);
  window.addEventListener('pointercancel', stopDragging);
  canvas.addEventListener('lostpointercapture', stopDragging);
  canvas.addEventListener('contextmenu', onContextMenu);
  document.addEventListener('mousemove', onMouseMoveLocked);
  document.addEventListener('pointerlockchange', onPointerLockChange);
  window.addEventListener('blur', () => {
    stopDragging();
    exitLock();
  });

  return {
    reset() {
      stopDragging();
      exitLock();
    },
    toggleLock,
    requestLock,
    exitLock,
    isLocked: () => locked
  };
}
