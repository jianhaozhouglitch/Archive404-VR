import * as THREE from 'three';

/**
 * 《第404号档案馆》全黑开场序幕场景（供 Meta Quest VR 内 360° 全黑空间与桌面黑幕共用）
 * - 场景背景严格为纯黑 #000000
 * - VR 内在眼前 1.12m 处清晰悬浮标题、身份、故事背景与可激光点击的「开始修复」按钮
 * - 面板始终使用精确纯 Y 轴朝向正对玩家双眼，转头或走动时自动平滑跟回
 */

export const PROLOGUE_COPY = Object.freeze({
  title: '《第404号档案馆》',
  role: '你是：档案馆记忆修复员',
  story:
    '故事背景：一位76岁的老画家确诊阿尔茨海默症晚期。在意识彻底消散前，他委托“第404号档案馆”将自己一生中最珍贵的记忆封存进潜意识中。但随着生命体征的衰弱，他的记忆殿堂出现了裂痕。你的任务是潜入他逐渐坍塌的潜意识记忆画廊，在系统彻底格式化前，抢救出那段即将被永久抹除的核心记忆。',
  button: '开始修复'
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

function wrapChineseText(ctx, text, maxWidth) {
  const lines = [];
  for (const para of String(text || '').split('\n')) {
    let line = '';
    for (const ch of para) {
      const test = line + ch;
      if (ctx.measureText(test).width > maxWidth && line.length > 0) {
        lines.push(line);
        line = ch;
      } else {
        line = test;
      }
    }
    if (line) lines.push(line);
  }
  return lines;
}

export function createPrologueScene({ onStartRepair } = {}) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x000000);

  // 柔和低亮照明：保持纯黑虚空不变，同时让 Quest 手柄握把轮廓在黑暗中隐约可见
  scene.add(new THREE.AmbientLight(0xffffff, 0.55));
  const keyLight = new THREE.DirectionalLight(0xdce6f2, 0.42);
  keyLight.position.set(1.2, 2.4, 1.8);
  scene.add(keyLight);

  const PANEL_W = 1.14;
  const PANEL_H = 0.79;
  const CANVAS_W = 1440;
  const CANVAS_H = 1000;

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
  panelGroup.name = 'vr-prologue-panel';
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

  let buttonRect = { u0: 0.33, u1: 0.67, v0: 0.14, v1: 0.28 };
  let isHoveringButton = false;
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

    // 标题：《第404号档案馆》
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 72px "Source Han Serif SC", "Noto Serif SC", "Songti SC", "Microsoft YaHei", serif';
    ctx.fillText(PROLOGUE_COPY.title, w / 2, 76);

    // 身份：你是：档案馆记忆修复员
    ctx.fillStyle = '#e6cb96';
    ctx.font = '600 42px "Microsoft YaHei", "PingFang SC", sans-serif';
    ctx.fillText(PROLOGUE_COPY.role, w / 2, 184);

    // 细微分隔线
    ctx.fillStyle = 'rgba(230, 203, 150, 0.38)';
    ctx.fillRect(w / 2 - 76, 256, 152, 2);

    // 故事背景正文（清晰易读换行排版）
    ctx.textAlign = 'left';
    ctx.fillStyle = '#eef2f8';
    ctx.font = '500 38px "Microsoft YaHei", "PingFang SC", sans-serif';
    const textPadX = 112;
    const maxLineW = w - textPadX * 2;
    const lines = wrapChineseText(ctx, PROLOGUE_COPY.story, maxLineW);
    const storyStartY = 296;
    const lineHeight = 64;
    lines.forEach((line, idx) => {
      ctx.fillText(line, textPadX, storyStartY + idx * lineHeight);
    });

    // 按钮：「开始修复」
    const storyBottomY = storyStartY + lines.length * lineHeight;
    const btnW = 436;
    const btnH = 104;
    const btnX = (w - btnW) / 2;
    const btnY = Math.min(h - btnH - 64, Math.max(668, storyBottomY + 58));

    ctx.save();
    roundRect(ctx, btnX, btnY, btnW, btnH, 12);
    ctx.shadowColor = hovered ? 'rgba(243, 206, 130, 0.65)' : 'rgba(255, 255, 255, 0.22)';
    ctx.shadowBlur = hovered ? 32 : 18;
    ctx.fillStyle = hovered ? '#f3ce82' : '#f5f7fa';
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.lineWidth = hovered ? 5 : 3;
    ctx.strokeStyle = hovered ? '#fff8e8' : '#ffffff';
    ctx.stroke();
    ctx.restore();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#090c10';
    ctx.font = '700 44px "Microsoft YaHei", "PingFang SC", sans-serif';
    ctx.fillText(PROLOGUE_COPY.button, w / 2, btnY + btnH / 2 + 1);
    ctx.restore();

    // 适当放宽点击判定边界，让 VR 射线指向更顺手
    const padX = 28;
    const padY = 24;
    buttonRect = {
      u0: (btnX - padX) / w,
      u1: (btnX + btnW + padX) / w,
      v0: 1 - (btnY + btnH + padY) / h,
      v1: 1 - (btnY - padY) / h
    };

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
    if (!panelGroup.visible || !ray) {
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
      onStartRepair?.();
      return true;
    }
    return false;
  }

  function setPanelVisible(flag) {
    const vis = Boolean(flag);
    panelGroup.visible = vis;
    if (!vis && isHoveringButton) {
      isHoveringButton = false;
      drawPanel(false);
    }
  }

  function resetPlacement() {
    initialized = false;
    if (isHoveringButton) {
      isHoveringButton = false;
      drawPanel(false);
    }
  }

  function update(dt, headCam, ray = null) {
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
    setPanelVisible,
    resetPlacement,
    placeInFrontOf,
    evaluateRay,
    handleRaySelect,
    update
  };
}
