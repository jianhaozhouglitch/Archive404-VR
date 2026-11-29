import * as THREE from 'three';

/**
 * 《第404号档案馆 VR》Meta Quest WebXR 控制器、裸手追踪与 6DoF 移动核心引擎
 *
 * 完整支持 Meta Quest 2 / 3 / 3S / Pro（独立浏览器 + Quest Link / Air Link）：
 * - local-floor 参考空间 + 自动适配场景地板高度与初始朝向
 * - 双控制器风格化握柄 + 动态激光射线 + 命中光点 + 手掌直接触碰光球 + 裸手追踪 (XRHand)
 * - 左摇杆全向移动（按下左摇杆或握持左握键加速）
 * - 右摇杆左右分段转向 30° 或平滑转向（VR 菜单随时切换）
 * - 可选垂直飞行模式（用于《戈尔康达》：右摇杆上下 / A上升 / B下降）
 * - 触觉震动反馈（瞄准锁定微震 + 交互成功确认震动）
 * - 左手 Y/Menu 或右手 B 打开 3D 空间 VR 菜单
 * - 跨端口子项目跳转前安全结束 XR 会话，防止 Quest 浏览器 WebGL 卡顿
 */

export function isQuestBrowser() {
  return /OculusBrowser|Quest|Meta/i.test(navigator.userAgent || '');
}

export function createXRRig({
  renderer,
  scene,
  playerRig,
  camera,
  spatialUI,
  floorY = 0,
  desktopEyeHeight = 1.62,
  moveSpeed = 2.0,
  sprintSpeed = 3.4,
  enableFlight = false,
  flightSpeed = 3.8,
  framebufferScaleFactor = 0.8,
  foveation = 0.85,
  vrPrefs = { turnMode: 'snap', vignette: true },
  onMoveDelta,
  onFlyDelta,
  onInteractRay,
  onProximityTouch,
  onSessionChange,
  onMenuToggle,
  onAdvanceDialogue
}) {
  renderer.xr.enabled = true;
  renderer.xr.setReferenceSpaceType('local-floor');
  try {
    renderer.xr.setFramebufferScaleFactor?.(framebufferScaleFactor);
  } catch {}

  const controllers = [];
  const handTrackers = [];
  const tempMatrix = new THREE.Matrix4();
  const rayOrigin = new THREE.Vector3();
  const rayDir = new THREE.Vector3();
  const handWorld = new THREE.Vector3();
  const headDir = new THREE.Vector3();
  const headRight = new THREE.Vector3();
  const upVec = new THREE.Vector3(0, 1, 0);

  let currentSession = null;
  let supported = false;
  let simPreview = false;
  let turnCooldown = 0;
  let menuBtnCooldown = 0;
  let prevMenuPressed = false;
  let primaryHandIndex = 1; // 默认右手为主射线
  const prevButtons = new Map();

  const prefs = {
    turnMode: vrPrefs.turnMode || 'snap',
    vignette: vrPrefs.vignette !== false
  };

  function pulseHaptics(handedness = 'right', intensity = 0.35, durationMs = 30) {
    const session = renderer.xr.getSession();
    if (!session) return;
    for (const source of session.inputSources) {
      if (handedness !== 'both' && source.handedness && source.handedness !== handedness) continue;
      const act = source.gamepad?.hapticActuators?.[0];
      if (act && typeof act.pulse === 'function') {
        try {
          act.pulse(intensity, durationMs);
        } catch {}
      }
    }
  }

  function createControllerVisual(index) {
    const controller = renderer.xr.getController(index);
    const grip = renderer.xr.getControllerGrip(index);

    // 动态激光射线（长度随命中距离实时更新）
    const rayGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0, 0, -1)
    ]);
    const rayMat = new THREE.LineBasicMaterial({
      color: 0xd6e4f2,
      transparent: true,
      opacity: 0.72
    });
    const rayLine = new THREE.Line(rayGeo, rayMat);
    rayLine.scale.z = 4.5;
    rayLine.name = 'xr-laser';
    controller.add(rayLine);

    // 射线末端命中光点
    const hitDot = new THREE.Mesh(
      new THREE.SphereGeometry(0.016, 12, 10),
      new THREE.MeshBasicMaterial({ color: 0xffdf99, transparent: true, opacity: 0.92 })
    );
    hitDot.visible = false;
    controller.add(hitDot);

    // 手柄极简艺术化造型（低多边形半透握柄 + 感应指环 + 手掌光球）
    const visualGroup = new THREE.Group();
    const handleMat = new THREE.MeshStandardMaterial({
      color: 0x26313d,
      roughness: 0.45,
      metalness: 0.25
    });
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xeed29c,
      transparent: true,
      opacity: 0.78
    });
    const bodyMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.021, 0.11, 12), handleMat);
    bodyMesh.rotation.x = Math.PI * 0.36;
    bodyMesh.position.set(0, -0.028, 0.032);
    visualGroup.add(bodyMesh);

    const haloRing = new THREE.Mesh(new THREE.TorusGeometry(0.034, 0.003, 8, 24), ringMat);
    haloRing.position.set(0, 0.008, -0.018);
    haloRing.rotation.x = Math.PI * 0.15;
    visualGroup.add(haloRing);

    const palmOrb = new THREE.Mesh(
      new THREE.SphereGeometry(0.022, 14, 10),
      new THREE.MeshBasicMaterial({ color: 0xfff3dc, transparent: true, opacity: 0.65 })
    );
    palmOrb.position.set(0, 0.006, -0.022);
    visualGroup.add(palmOrb);

    // 手持物品挂载锚点（花束 / 咖啡壶直接握在手中！）
    const holdAnchor = new THREE.Group();
    holdAnchor.name = `xr-hold-anchor-${index}`;
    holdAnchor.position.set(0, 0.02, -0.05);
    grip.add(holdAnchor);
    grip.add(visualGroup);

    const state = {
      index,
      controller,
      grip,
      rayLine,
      rayMat,
      hitDot,
      palmOrb,
      holdAnchor,
      handedness: index === 0 ? 'left' : 'right',
      connected: false
    };

    controller.addEventListener('connected', event => {
      state.connected = true;
      state.handedness = event.data?.handedness || (index === 0 ? 'left' : 'right');
      if (state.handedness === 'right') primaryHandIndex = index;
    });

    controller.addEventListener('disconnected', () => {
      state.connected = false;
    });

    controller.addEventListener('selectstart', () => {
      primaryHandIndex = index;
      const ray = getControllerRay(controller);
      pulseHaptics(state.handedness, 0.38, 28);
      if (spatialUI?.isMenuOpen()) {
        spatialUI.triggerMenuClick(ray);
        return;
      }
      onInteractRay?.(ray, state);
    });

    // 裸手追踪（Quest Hand Tracking）
    const hand = renderer.xr.getHand(index);
    const handOrb = new THREE.Mesh(
      new THREE.SphereGeometry(0.025, 14, 10),
      new THREE.MeshBasicMaterial({ color: 0xffe9be, transparent: true, opacity: 0.6 })
    );
    hand.add(handOrb);
    handTrackers.push({ index, hand, handOrb });

    playerRig.add(controller);
    playerRig.add(grip);
    playerRig.add(hand);
    controllers.push(state);
  }

  createControllerVisual(0);
  createControllerVisual(1);

  function getControllerRay(controller) {
    tempMatrix.identity().extractRotation(controller.matrixWorld);
    rayOrigin.setFromMatrixPosition(controller.matrixWorld);
    rayDir.set(0, 0, -1).applyMatrix4(tempMatrix).normalize();
    return { origin: rayOrigin.clone(), direction: rayDir.clone() };
  }

  function getHandAnchor(handedness = 'right') {
    const found = controllers.find(c => c.handedness === handedness && c.connected) ||
      controllers.find(c => c.handedness === handedness) ||
      controllers[1] || controllers[0];
    return found?.holdAnchor || camera;
  }

  function getHandWorldPositions() {
    const result = [];
    for (const c of controllers) {
      if (!c.connected) continue;
      handWorld.setFromMatrixPosition(c.grip.matrixWorld);
      if (handWorld.lengthSq() > 0.0001) {
        result.push({ handedness: c.handedness, position: handWorld.clone(), state: c });
      }
    }
    return result;
  }

  async function detectSupport() {
    if (!('xr' in navigator) || !navigator.xr) {
      supported = false;
      return false;
    }
    try {
      supported = await navigator.xr.isSessionSupported('immersive-vr');
    } catch {
      supported = false;
    }
    return supported;
  }

  async function startSession() {
    if (!supported || !navigator.xr) return false;
    if (currentSession) return true;
    const session = await navigator.xr.requestSession('immersive-vr', {
      optionalFeatures: ['local-floor', 'bounded-floor', 'hand-tracking']
    });
    currentSession = session;
    session.addEventListener('end', () => {
      currentSession = null;
      playerRig.position.y = floorY;
      camera.position.set(0, desktopEyeHeight, 0);
      spatialUI?.setEnabled(simPreview);
      onSessionChange?.(false);
    });

    // 进入 VR：将桌面相机偏移清零，把偏航角移交 playerRig，由 Quest local-floor 接管真实身高
    playerRig.rotation.y += camera.rotation.y;
    camera.position.set(0, 0, 0);
    camera.rotation.set(0, 0, 0);

    await renderer.xr.setSession(session);
    try {
      renderer.xr.setFoveation?.(foveation);
    } catch {}

    spatialUI?.setEnabled(true);
    onSessionChange?.(true);
    return true;
  }

  async function endSessionSafely() {
    if (!currentSession) return;
    const s = currentSession;
    currentSession = null;
    try {
      await Promise.race([
        s.end(),
        new Promise(resolve => setTimeout(resolve, 380))
      ]);
    } catch {}
  }

  async function toggleVR() {
    if (!supported || !navigator.xr) return false;
    if (currentSession) {
      await endSessionSafely();
      return false;
    }
    return startSession();
  }

  function setSimPreview(flag) {
    simPreview = Boolean(flag);
    if (!renderer.xr.isPresenting) {
      spatialUI?.setEnabled(simPreview);
    }
    return simPreview;
  }

  function toggleSimPreview() {
    return setSimPreview(!simPreview);
  }

  // 支持支持 WebXR Navigation 的浏览器在同源或授权跳转时自动续接 VR 会话
  if ('xr' in navigator && navigator.xr?.addEventListener) {
    navigator.xr.addEventListener('sessiongranted', () => {
      if (!currentSession) {
        startSession().catch(() => {});
      }
    });
  }

  async function navigateSafely(url) {
    renderer.setAnimationLoop(null);
    await endSessionSafely();
    window.location.assign(url);
  }

  function update(dt, timeSec = 0) {
    const presenting = renderer.xr.isPresenting;
    const xrCamera = presenting ? renderer.xr.getCamera(camera) : camera;

    if (!presenting) {
      if (simPreview && spatialUI) {
        const desktopRay = {
          origin: camera.getWorldPosition(new THREE.Vector3()),
          direction: camera.getWorldDirection(new THREE.Vector3())
        };
        if (spatialUI.isMenuOpen()) {
          spatialUI.raycastMenu(desktopRay);
        }
        spatialUI.update(dt, camera, timeSec);
      }
      return null;
    }

    const session = renderer.xr.getSession();
    if (!session) return null;

    if (turnCooldown > 0) turnCooldown -= dt;
    if (menuBtnCooldown > 0) menuBtnCooldown -= dt;

    let forwardInput = 0;
    let strafeInput = 0;
    let verticalInput = 0;
    let sprinting = false;
    let menuBtnNow = false;
    let advancePressed = false;
    let movingIntensity = 0;

    for (const source of session.inputSources) {
      const gp = source.gamepad;
      if (!gp) continue;
      const side = source.handedness || 'unknown';
      const axes = gp.axes || [];
      const btns = gp.buttons || [];
      const ax = axes.length >= 4 ? (axes[2] || 0) : (axes[0] || 0);
      const ay = axes.length >= 4 ? (axes[3] || 0) : (axes[1] || 0);

      const bGrip = Boolean(btns[1]?.pressed);
      const bStick = Boolean(btns[3]?.pressed);
      const bPrimary = Boolean(btns[4]?.pressed); // Quest: Right A / Left X
      const bSecondary = Boolean(btns[5]?.pressed); // Quest: Right B / Left Y

      const prevKey = `${side}:primary`;
      const prevPrimary = prevButtons.get(prevKey) || false;
      if (bPrimary && !prevPrimary) {
        advancePressed = true;
      }
      prevButtons.set(prevKey, bPrimary);

      if (side === 'left') {
        if (Math.abs(ax) > 0.16) strafeInput += ax;
        if (Math.abs(ay) > 0.16) forwardInput -= ay;
        if (bStick || bGrip) sprinting = true;
        if (bSecondary) menuBtnNow = true; // Left Y 键打开 VR 菜单
        if (enableFlight) {
          if (bPrimary) verticalInput += 1; // Left X 上升
        }
      } else if (side === 'right') {
        if (prefs.turnMode === 'smooth') {
          if (Math.abs(ax) > 0.18) {
            playerRig.rotation.y -= ax * 1.65 * dt;
            movingIntensity = Math.max(movingIntensity, Math.abs(ax) * 0.7);
          }
        } else if (turnCooldown <= 0 && Math.abs(ax) > 0.65) {
          playerRig.rotation.y -= Math.sign(ax) * (Math.PI / 6);
          turnCooldown = 0.28;
          pulseHaptics('right', 0.15, 16);
        }

        if (enableFlight) {
          if (Math.abs(ay) > 0.22) verticalInput -= ay;
          if (bPrimary) verticalInput += 0.9; // Right A 上升
          if (bSecondary) verticalInput -= 0.9; // Right B 下降
        } else {
          if (bSecondary) menuBtnNow = true; // 非飞行场景下，Right B 也可开 VR 菜单
        }
      }
    }

    // 菜单开关边沿触发
    if (menuBtnNow && !prevMenuPressed && menuBtnCooldown <= 0) {
      menuBtnCooldown = 0.35;
      const isOpen = spatialUI?.toggleMenu(xrCamera);
      pulseHaptics('both', 0.25, 22);
      onMenuToggle?.(isOpen);
    }
    prevMenuPressed = menuBtnNow;

    if (advancePressed && !spatialUI?.isMenuOpen()) {
      onAdvanceDialogue?.();
    }

    // 移动与飞行（菜单打开时暂停移动防误触）
    if (!spatialUI?.isMenuOpen()) {
      if (forwardInput !== 0 || strafeInput !== 0) {
        xrCamera.getWorldDirection(headDir);
        headDir.y = 0;
        if (headDir.lengthSq() > 0.0001) headDir.normalize();
        headRight.crossVectors(headDir, upVec).normalize();

        const spd = (sprinting ? sprintSpeed : moveSpeed) * dt;
        const mag = Math.max(1, Math.hypot(forwardInput, strafeInput));
        const dx = ((headDir.x * forwardInput + headRight.x * strafeInput) / mag) * spd;
        const dz = ((headDir.z * forwardInput + headRight.z * strafeInput) / mag) * spd;
        onMoveDelta?.(dx, dz);
        movingIntensity = Math.max(movingIntensity, Math.min(1, Math.hypot(forwardInput, strafeInput)));
      }

      if (enableFlight && Math.abs(verticalInput) > 0.05) {
        const dy = THREE.MathUtils.clamp(verticalInput, -1, 1) * flightSpeed * dt;
        onFlyDelta?.(dy);
        movingIntensity = Math.max(movingIntensity, Math.min(1, Math.abs(verticalInput)));
      }
    }

    // 舒适度晕影随移动/飞行强度平滑激活
    spatialUI?.setVignette(prefs.vignette ? movingIntensity * 0.85 : 0);

    // 确定主交互射线并更新射线可视化 + 双手物理触碰检测
    let activeRay = null;
    const ordered = [controllers[primaryHandIndex], ...controllers.filter((_, i) => i !== primaryHandIndex)].filter(Boolean);

    for (const c of ordered) {
      if (!c.connected) {
        c.rayLine.visible = false;
        c.hitDot.visible = false;
        continue;
      }
      c.rayLine.visible = true;
      handWorld.setFromMatrixPosition(c.grip.matrixWorld);
      if (handWorld.lengthSq() > 0.0001 && !spatialUI?.isMenuOpen()) {
        onProximityTouch?.(handWorld, c);
      }
      if (!activeRay) {
        activeRay = getControllerRay(c.controller);
      }
    }

    // 菜单打开时，用主射线高亮菜单按钮并缩短激光至菜单表面
    let menuHitDist = null;
    if (spatialUI?.isMenuOpen() && activeRay) {
      const mRes = spatialUI.raycastMenu(activeRay);
      if (mRes?.hit) {
        menuHitDist = mRes.hit.distance;
      }
    }

    for (const c of controllers) {
      if (!c.connected) continue;
      const isPrimary = c.index === primaryHandIndex;
      const len = isPrimary && menuHitDist !== null ? menuHitDist : 4.2;
      c.rayLine.scale.z = len;
      c.rayMat.color.setHex(isPrimary && menuHitDist !== null ? 0xffd785 : 0xd6e4f2);
      c.rayMat.opacity = isPrimary ? 0.84 : 0.38;
      if (isPrimary && menuHitDist !== null) {
        c.hitDot.visible = true;
        c.hitDot.position.set(0, 0, -menuHitDist);
      } else {
        c.hitDot.visible = false;
      }
    }

    spatialUI?.update(dt, xrCamera, timeSec);
    return activeRay;
  }

  function highlightPrimaryRay(hitDistance, locked = false) {
    const c = controllers[primaryHandIndex];
    if (!c || !c.connected || spatialUI?.isMenuOpen()) return;
    if (locked && hitDistance !== null) {
      c.rayLine.scale.z = Math.max(0.2, Math.min(4.8, hitDistance));
      c.rayMat.color.setHex(0xffdf96);
      c.hitDot.visible = true;
      c.hitDot.position.set(0, 0, -c.rayLine.scale.z);
    } else {
      c.rayLine.scale.z = 4.2;
      c.rayMat.color.setHex(0xd6e4f2);
      c.hitDot.visible = false;
    }
  }

  return {
    detectSupport,
    startSession,
    endSessionSafely,
    toggleVR,
    update,
    pulseHaptics,
    highlightPrimaryRay,
    getHandAnchor,
    getHandWorldPositions,
    navigateSafely,
    setSimPreview,
    toggleSimPreview,
    isSimPreview: () => simPreview,
    isPresenting: () => renderer.xr.isPresenting,
    isSupported: () => supported,
    getPrefs: () => ({ ...prefs }),
    setTurnMode: mode => { prefs.turnMode = mode === 'smooth' ? 'smooth' : 'snap'; },
    setVignetteEnabled: flag => { prefs.vignette = Boolean(flag); if (!prefs.vignette) spatialUI?.setVignette(0); }
  };
}
