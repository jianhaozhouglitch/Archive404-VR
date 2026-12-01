import * as THREE from 'three';

/**
 * 《第404号档案馆》尾声全黑结束场景（VR 360° 全黑虚空）
 * - 点击妻子动态肖像下方「揭晓真相！」文字后进入
 * - 场景严格全黑 #000000，正前方清晰显示「修复完成」
 * - 语音提示「修复流程完毕，神经链接断开」播放后，下方柔和浮现可激光点击的「重新开始」按钮（也可按 Y/B 呼出 VR 菜单重置进度）
 */

export const ENDING_COPY = Object.freeze({
  title: '修复完成',
  subtitle: '致爱，于遗忘的尽头',
  voiceSubtitle: '修复流程完毕，神经链接断开',
  restartButton: '重新开始修复'
});

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function createEndingScene({ onRestart } = {}) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x000000);

  // 极柔和低亮照明：保持纯黑虚空，仅让 Quest 手柄轮廓在黑暗中隐约可见
  scene.add(new THREE.AmbientLight(0xffffff, 0.48));
  const keyLight = new THREE.DirectionalLight(0xdce6f2, 0.35);
  keyLight.position.set(1.0, 2.2, 1.5);
  scene.add(keyLight);

  const PANEL_W = 1.04;
  const PANEL_H = 0.62;
  const CANVAS_W = 1280;
  const CANVAS_H = 760;

  const canvas = document.createElement('canvas');
  canvas.width = CANVAS_W;
  canvas.height = CANVAS_H;
  const ctx = canvas.getContext('2d');

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;

  const panelMat = new THREE.MeshBasicMaterial({
    map: texture,
    transparent: true,
    toneMapped: false,
    depthTest: false,
    depthWrite: false,
    side: THREE.FrontSide
  });

  const panelGroup = new THREE.Group();
  panelGroup.name = 'vr-ending-panel';
  panelGroup.visible = false;
  scene.add(panelGroup);

  const panelMesh = new THREE.Mesh(new THREE.PlaneGeometry(PANEL_W, PANEL_H), panelMat);
  panelMesh.renderOrder = 960;
  panelMesh.frustumCulled = false;
  panelGroup.add(panelMesh);

  const hitPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(PANEL_W, PANEL_H),
    new THREE.MeshBasicMaterial({
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: THREE.DoubleSide
    })
  );
  hitPlane.position.z = 0.004;
  panelGroup.add(hitPlane);

  let buttonRect = { u0: 0.32, u1: 0.68, v0: 0.14, v1: 0.30 };
  let isHoveringButton = false;
  let showRestartBtn = false;
  let elapsed = 0;
  let initialized = false;

  const targetPos = new THREE.Vector3();
  const targetQuat = new THREE.Quaternion();
  const anchorHeadPos = new THREE.Vector3();
  const headPos = new THREE.Vector3();
  const headQuat = new THREE.Quaternion();
  const headDir = new THREE.Vector3();
  const flatDir = new THREE.Vector3();
  const toPanelFlat = new THREE.Vector3();
  const eulerY = new THREE.Euler(0, 0, 0, 'YXZ');
  const raycaster = new THREE.Raycaster();

  function computeFlatForward(cam, outDir) {
    cam.getWorldDirection(headDir);
    outDir.set(headDir.x, 0, headDir.z);
    if (outDir.lengthSq() < 0.01) {
      cam.getWorldQuaternion(headQuat);
      outDir.set(0, headDir.y > 0 ? -1 : 1, 0).applyQuaternion(headQuat);
      outDir.y = 0;
      if (outDir.lengthSq() < 0.0001) outDir.set(0, 0, -1);
    }
    return outDir.normalize();
  }

  function computeFacingEyeYawQuat(panelPos, eyePos, outQuat) {
    const yaw = Math.atan2(eyePos.x - panelPos.x, eyePos.z - panelPos.z);
    eulerY.set(0, yaw, 0, 'YXZ');
    return outQuat.setFromEuler(eulerY);
  }

  function drawPanel(hovered = false) {
    const w = CANVAS_W;
    const h = CANVAS_H;
    ctx.clearRect(0, 0, w, h);

    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    // 核心文字：「修复完成」
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 104px "Source Han Serif SC", "Noto Serif SC", "Songti SC", "Microsoft YaHei", serif';
    ctx.fillText(ENDING_COPY.title, w / 2, h * 0.34);

    // 副标题：「致爱，于遗忘的尽头」
    ctx.fillStyle = '#e8cfa0';
    ctx.font = '500 50px "Source Han Serif SC", "Noto Serif SC", "Songti SC", "Microsoft YaHei", serif';
    ctx.fillText(ENDING_COPY.subtitle, w / 2, h * 0.52);

    // 语音结束后温和显现重玩按钮，方便在 VR 中无需刷新即可重新游玩
    if (showRestartBtn) {
      const btnW = 390;
      const btnH = 88;
      const btnX = (w - btnW) / 2;
      const btnY = Math.round(h * 0.71);

      roundRect(ctx, btnX, btnY, btnW, btnH, 12);
      ctx.fillStyle = hovered ? '#f3ce82' : 'rgba(255, 255, 255, 0.09)';
      ctx.fill();
      ctx.lineWidth = hovered ? 4 : 2.5;
      ctx.strokeStyle = hovered ? '#fff8e8' : 'rgba(255, 255, 255, 0.36)';
      ctx.stroke();

      ctx.fillStyle = hovered ? '#090c10' : 'rgba(242, 245, 250, 0.9)';
      ctx.font = '700 38px "Microsoft YaHei", "PingFang SC", sans-serif';
      ctx.fillText(ENDING_COPY.restartButton, w / 2, btnY + btnH / 2 + 1);

      const padX = 28;
      const padY = 22;
      buttonRect = {
        u0: (btnX - padX) / w,
        u1: (btnX + btnW + padX) / w,
        v0: 1 - (btnY + btnH + padY) / h,
        v1: 1 - (btnY - padY) / h
      };
    }

    ctx.restore();
    texture.needsUpdate = true;
  }

  drawPanel(false);

  function placeInFrontOf(cam, immediate = false) {
    if (!cam) return;
    cam.getWorldPosition(headPos);
    computeFlatForward(cam, flatDir);

    anchorHeadPos.copy(headPos);
    targetPos.copy(headPos).addScaledVector(flatDir, 1.12);
    targetPos.y = Math.max(0.55, headPos.y - 0.02);
    computeFacingEyeYawQuat(targetPos, headPos, targetQuat);

    if (immediate || !initialized) {
      panelGroup.position.copy(targetPos);
      panelGroup.quaternion.copy(targetQuat);
      panelGroup.updateMatrixWorld(true);
      initialized = true;
    }
  }

  function evaluateRay(ray) {
    if (!panelGroup.visible || !showRestartBtn || !ray) {
      const changed = isHoveringButton;
      if (isHoveringButton) {
        isHoveringButton = false;
        drawPanel(false);
      }
      return { hitDistance: null, isHoveringButton: false, hoverChanged: changed };
    }
    panelGroup.updateMatrixWorld(true);
    raycaster.set(ray.origin, ray.direction);
    const hits = raycaster.intersectObject(hitPlane, false);
    if (!hits.length || !hits[0].uv) {
      const changed = isHoveringButton;
      if (isHoveringButton) {
        isHoveringButton = false;
        drawPanel(false);
      }
      return { hitDistance: null, isHoveringButton: false, hoverChanged: changed };
    }
    const { x: u, y: v } = hits[0].uv;
    const overBtn =
      u >= buttonRect.u0 && u <= buttonRect.u1 &&
      v >= buttonRect.v0 && v <= buttonRect.v1;
    const hoverChanged = overBtn !== isHoveringButton;
    if (hoverChanged) {
      isHoveringButton = overBtn;
      drawPanel(isHoveringButton);
    }
    return {
      hitDistance: hits[0].distance,
      isHoveringButton: overBtn,
      hoverChanged
    };
  }

  function handleRaySelect(ray) {
    const res = evaluateRay(ray);
    if (res.isHoveringButton) {
      onRestart?.();
      return true;
    }
    return false;
  }

  function activate() {
    elapsed = 0;
    showRestartBtn = false;
    isHoveringButton = false;
    initialized = false;
    drawPanel(false);
  }

  function setPanelVisible(flag) {
    const vis = Boolean(flag);
    panelGroup.visible = vis;
    if (!vis && isHoveringButton) {
      isHoveringButton = false;
      drawPanel(false);
    }
  }

  function update(dt, headCam, ray = null) {
    if (!showRestartBtn) {
      elapsed += dt;
      if (elapsed >= 3.2) {
        showRestartBtn = true;
        drawPanel(false);
      }
    }
    if (!panelGroup.visible || !headCam) {
      return { hitDistance: null, isHoveringButton: false, hoverChanged: false };
    }

    headCam.getWorldPosition(headPos);
    computeFlatForward(headCam, flatDir);

    if (!initialized) {
      placeInFrontOf(headCam, true);
    } else {
      toPanelFlat.set(panelGroup.position.x - headPos.x, 0, panelGroup.position.z - headPos.z);
      const horizDist = toPanelFlat.length();
      const dot = horizDist > 0.01 ? toPanelFlat.divideScalar(horizDist).dot(flatDir) : -1;
      const headMoved = headPos.distanceTo(anchorHeadPos);
      if (dot < 0.74 || headMoved > 0.45) {
        placeInFrontOf(headCam, false);
      }
      const alpha = 1 - Math.exp(-7.0 * dt);
      panelGroup.position.lerp(targetPos, alpha);
      computeFacingEyeYawQuat(panelGroup.position, headPos, targetQuat);
      panelGroup.quaternion.slerp(targetQuat, Math.min(1, alpha * 1.35));
    }

    return evaluateRay(ray);
  }

  return {
    scene,
    panelGroup,
    activate,
    setPanelVisible,
    evaluateRay,
    handleRaySelect,
    update
  };
}
