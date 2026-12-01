import * as THREE from 'three';

/**
 * 《第404号档案馆 VR》Meta Quest WebXR 控制器、裸手追踪与 6DoF 移动核心引擎
 *
 * 支持两种无缝体验模式：
 * 1. VR 内不退出头显直接热挂载独立子项目（setProfile 动态切换场景回调，XRSession 全程不断开！）
 * 2. 跨页跳转兜底：保留同源 WebXR Navigation (sessiongranted) + 抢先接管早期 sessiongranted 事件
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

  // 可在不断开 XRSession 的前提下动态热切换场景配置与交互回调
  const profile = {
    floorY,
    desktopEyeHeight,
    moveSpeed,
    sprintSpeed,
    enableFlight,
    flightSpeed,
    allowTurn: true,
    allowMenu: true,
    onMoveDelta,
    onFlyDelta,
    onInteractRay,
    onProximityTouch,
    onMenuToggle,
    onAdvanceDialogue
  };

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
  let primaryHandIndex = 1;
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

    const hitDot = new THREE.Mesh(
      new THREE.SphereGeometry(0.016, 12, 10),
      new THREE.MeshBasicMaterial({ color: 0xffdf99, transparent: true, opacity: 0.92 })
    );
    hitDot.visible = false;
    controller.add(hitDot);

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
    // 顶部朝前上方 (-Z, +Y)，底部朝后下方 (+Z, -Y)，贴合 Meta Quest Touch 真实握把倾角
    bodyMesh.rotation.x = -Math.PI * 0.18;
    bodyMesh.position.set(0, -0.032, 0.018);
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
      profile.onInteractRay?.(ray, state);
    });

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

  function clearHeldObjects() {
    for (const c of controllers) {
      while (c.holdAnchor.children.length > 0) {
        c.holdAnchor.remove(c.holdAnchor.children[0]);
      }
    }
  }

  function setProfile(patch = {}) {
    Object.assign(profile, patch);
    prevButtons.clear();
    prevMenuPressed = false;
    turnCooldown = 0;
  }

  function recenterRig(pos, yawRad = 0) {
    if (Array.isArray(pos)) {
      playerRig.position.set(pos[0], pos[1], pos[2]);
    } else if (pos) {
      playerRig.position.copy(pos);
    }
    if (renderer.xr.isPresenting) {
      playerRig.rotation.set(0, yawRad, 0);
      camera.position.set(0, 0, 0);
      camera.rotation.set(0, 0, 0);
    } else {
      playerRig.rotation.set(0, 0, 0);
      camera.position.set(0, profile.desktopEyeHeight, 0);
      camera.rotation.y = yawRad;
    }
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

  async function bindSession(session) {
    currentSession = session;
    session.addEventListener('end', () => {
      currentSession = null;
      playerRig.position.y = profile.floorY;
      camera.position.set(0, profile.desktopEyeHeight, 0);
      spatialUI?.setEnabled(simPreview);
      onSessionChange?.(false);
    });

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

  async function startSession(grantedSession = null) {
    if (!navigator.xr) return false;
    if (currentSession) return true;
    if (grantedSession) {
      return bindSession(grantedSession);
    }
    if (!supported) {
      await detectSupport();
      if (!supported) return false;
    }
    const session = await navigator.xr.requestSession('immersive-vr', {
      optionalFeatures: ['local-floor', 'bounded-floor', 'hand-tracking']
    });
    return bindSession(session);
  }

  async function endSessionSafely() {
    if (!currentSession) return;
    const s = currentSession;
    currentSession = null;
    try {
      await Promise.race([
        s.end(),
        new Promise(resolve => setTimeout(resolve, 350))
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

  function handleSessionGranted(evt) {
    if (currentSession) return;
    startSession(evt?.session || null).catch(() => {});
  }

  if ('xr' in navigator && navigator.xr?.addEventListener) {
    navigator.xr.addEventListener('sessiongranted', handleSessionGranted);
  }

  // 如果页面加载早期（下载 3DGS 期间）浏览器已派发 sessiongranted，立即接管！
  function consumeEarlySessionGranted() {
    if (window.__archive404SessionGranted && !currentSession) {
      const evt = window.__archive404SessionGranted;
      window.__archive404SessionGranted = null;
      handleSessionGranted(evt);
      return true;
    }
    return false;
  }

  async function navigateSafely(url, { preserveSession = true } = {}) {
    let sameOrigin = false;
    try {
      sameOrigin = new URL(url, window.location.href).origin === window.location.origin;
    } catch {}
    // 同源跳转时严禁先 endSession，保留活跃 XRSession 以触发 Meta Quest 浏览器的 sessiongranted 无缝交接！
    if (preserveSession && sameOrigin && currentSession) {
      window.location.assign(url);
      return;
    }
    renderer.setAnimationLoop(null);
    await endSessionSafely();
    window.location.assign(url);
  }

  function update(dt, timeSec = 0) {
    const presenting = renderer.xr.isPresenting;

    if (!presenting) {
      if (simPreview && spatialUI) {
        playerRig.updateMatrixWorld(true);
        camera.updateMatrixWorld(true);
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

    // 同步当前帧最新的 playerRig 矩阵与 HMD 相机姿态，杜绝分段转向或刚切场景时读取旧朝向！
    playerRig.updateMatrixWorld(true);
    if (typeof renderer.xr.updateCamera === 'function') {
      renderer.xr.updateCamera(camera);
    }
    camera.updateMatrixWorld(true);

    if (turnCooldown > 0) turnCooldown -= dt;
    if (menuBtnCooldown > 0) menuBtnCooldown -= dt;

    let forwardInput = 0;
    let strafeInput = 0;
    let verticalInput = 0;
    let sprinting = false;
    let menuBtnNow = false;
    let advancePressed = false;
    let movingIntensity = 0;
    const menuCurrentlyOpen = Boolean(spatialUI?.isMenuOpen());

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
      const bPrimary = Boolean(btns[4]?.pressed);
      const bSecondary = Boolean(btns[5]?.pressed);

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
        if (bSecondary) menuBtnNow = true;
        if (profile.enableFlight && bPrimary) verticalInput += 1;
      } else if (side === 'right') {
        // 菜单打开或序幕期间锁定右摇杆转向，防止误转导致菜单/序幕偏到侧面或背面！
        if (!menuCurrentlyOpen && profile.allowTurn !== false) {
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
        }

        if (profile.enableFlight) {
          if (Math.abs(ay) > 0.22) verticalInput -= ay;
          if (bPrimary) verticalInput += 0.9;
          if (bSecondary) verticalInput -= 0.9;
        } else {
          if (bSecondary) menuBtnNow = true;
        }
      }
    }

    // 若本帧发生了分段/平滑转向，先立即同步矩阵后再计算移动与菜单朝向！
    playerRig.updateMatrixWorld(true);
    camera.updateMatrixWorld(true);

    if (profile.allowMenu !== false && menuBtnNow && !prevMenuPressed && menuBtnCooldown <= 0) {
      menuBtnCooldown = 0.35;
      const isOpen = spatialUI?.toggleMenu(camera);
      pulseHaptics('both', 0.25, 22);
      profile.onMenuToggle?.(isOpen);
    }
    prevMenuPressed = menuBtnNow;

    if (advancePressed && !spatialUI?.isMenuOpen()) {
      profile.onAdvanceDialogue?.();
    }

    if (!spatialUI?.isMenuOpen()) {
      if (forwardInput !== 0 || strafeInput !== 0) {
        camera.getWorldDirection(headDir);
        headDir.y = 0;
        if (headDir.lengthSq() > 0.0001) headDir.normalize();
        headRight.crossVectors(headDir, upVec).normalize();

        const spd = (sprinting ? profile.sprintSpeed : profile.moveSpeed) * dt;
        const mag = Math.max(1, Math.hypot(forwardInput, strafeInput));
        const dx = ((headDir.x * forwardInput + headRight.x * strafeInput) / mag) * spd;
        const dz = ((headDir.z * forwardInput + headRight.z * strafeInput) / mag) * spd;
        profile.onMoveDelta?.(dx, dz);
        movingIntensity = Math.max(movingIntensity, Math.min(1, Math.hypot(forwardInput, strafeInput)));
      }

      if (profile.enableFlight && Math.abs(verticalInput) > 0.05) {
        const dy = THREE.MathUtils.clamp(verticalInput, -1, 1) * profile.flightSpeed * dt;
        profile.onFlyDelta?.(dy);
        movingIntensity = Math.max(movingIntensity, Math.min(1, Math.abs(verticalInput)));
      }
    }

    playerRig.updateMatrixWorld(true);
    camera.updateMatrixWorld(true);
    spatialUI?.setVignette(prefs.vignette ? movingIntensity * 0.85 : 0);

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
        profile.onProximityTouch?.(handWorld, c);
      }
      if (!activeRay) {
        activeRay = getControllerRay(c.controller);
      }
    }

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

    spatialUI?.update(dt, camera, timeSec);
    return activeRay;
  }

  function highlightPrimaryRay(hitDistance, locked = false) {
    const c = controllers[primaryHandIndex];
    if (!c || !c.connected || spatialUI?.isMenuOpen()) return;
    if (locked && hitDistance !== null) {
      c.rayLine.scale.z = Math.max(0.2, Math.min(7.5, hitDistance));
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
    consumeEarlySessionGranted,
    endSessionSafely,
    toggleVR,
    setProfile,
    recenterRig,
    clearHeldObjects,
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
