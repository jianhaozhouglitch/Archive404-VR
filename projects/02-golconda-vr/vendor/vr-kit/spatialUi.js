import * as THREE from 'three';

/**
 * 《第404号档案馆 VR》3D 空间 VR HUD / 对话框 / 交互菜单 / 舒适度晕影 / 转场穹顶
 * 针对 Meta Quest 2 / 3 / 3S 光学清晰区优化：
 * - 所有 HUD 提示器拉近至 0.92m ~ 0.96m 黄金舒适阅读距离，放大高 DPI 中文粗体字号
 * - VR 菜单永远基于最新帧 HMD 世界朝向精确正对视线中心，防倒置/防背面镜像，转头偏离时自动平滑跟回
 */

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

function makeCanvasPlane(widthPx, heightPx, widthM, heightM, renderOrder = 950, doubleSided = false) {
  const canvas = document.createElement('canvas');
  canvas.width = widthPx;
  canvas.height = heightPx;
  const ctx = canvas.getContext('2d');
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;
  const material = new THREE.MeshBasicMaterial({
    map: texture,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    side: doubleSided ? THREE.DoubleSide : THREE.FrontSide
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(widthM, heightM), material);
  mesh.renderOrder = renderOrder;
  mesh.frustumCulled = false;
  return { canvas, ctx, texture, material, mesh };
}

export function createSpatialVRUI({ scene, theme = 'dark' }) {
  let isLight = theme === 'light';
  let currentScene = scene;
  const root = new THREE.Group();
  root.name = 'vr-spatial-ui-root';
  root.visible = false;
  scene.add(root);

  // ================= 1. 头部柔和跟随容器（左下角任务栏与 Toast，不遮挡中央游玩视角） =================
  const hudAnchor = new THREE.Group();
  hudAnchor.name = 'vr-hud-anchor';
  root.add(hudAnchor);

  // 让左下角/底部 HUD 面板精确面向眼部原点 (0,0,0)，消除透视畸变
  function orientHudCardToEye(mesh) {
    const { x, y, z } = mesh.position;
    mesh.rotation.order = 'YXZ';
    mesh.rotation.y = Math.atan2(-x, -z);
    mesh.rotation.x = Math.atan2(y, Math.hypot(x, z));
    mesh.rotation.z = 0;
  }

  // 主任务提示卡：置于视角左下角（水平 -34.5° ~ -6.7°，垂直 -20° ~ -11.5°），完全避开中央游玩视野
  const missionCard = makeCanvasPlane(1280, 372, 0.50, 0.146, 950);
  missionCard.mesh.position.set(-0.355, -0.265, -0.94);
  orientHudCardToEye(missionCard.mesh);
  hudAnchor.add(missionCard.mesh);

  // 临时提示 Toast：紧贴任务卡正上方，同样保持在左下角区域，绝不遮挡画面正中
  const toastCard = makeCanvasPlane(1152, 192, 0.50, 0.084, 955);
  toastCard.mesh.position.set(-0.355, -0.135, -0.94);
  orientHudCardToEye(toastCard.mesh);
  toastCard.mesh.visible = false;
  hudAnchor.add(toastCard.mesh);

  // 剧情对白字幕卡（仅对话时显示，置于下方视野不遮挡人物与画作中心）
  const dialogueCard = makeCanvasPlane(1280, 506, 0.80, 0.315, 965);
  dialogueCard.mesh.position.set(0, -0.285, -0.96);
  orientHudCardToEye(dialogueCard.mesh);
  dialogueCard.mesh.visible = false;
  hudAnchor.add(dialogueCard.mesh);

  const loadingCard = makeCanvasPlane(1280, 416, 0.86, 0.28, 998);
  loadingCard.mesh.position.set(0, 0.0, -0.95);
  loadingCard.mesh.visible = false;
  hudAnchor.add(loadingCard.mesh);

  // ================= 2. 世界空间目标聚焦标签与指引光点 =================
  const focusTag = makeCanvasPlane(960, 200, 0.66, 0.138, 970, true);
  focusTag.mesh.visible = false;
  root.add(focusTag.mesh);

  const focusRing = new THREE.Mesh(
    new THREE.RingGeometry(0.036, 0.054, 28),
    new THREE.MeshBasicMaterial({
      color: 0xffdf99,
      transparent: true,
      opacity: 0.92,
      depthTest: false,
      depthWrite: false,
      side: THREE.DoubleSide
    })
  );
  focusRing.renderOrder = 968;
  focusRing.visible = false;
  root.add(focusRing);

  const guideDiamond = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.058, 0),
    new THREE.MeshBasicMaterial({
      color: 0xf4c871,
      transparent: true,
      opacity: 0.85,
      wireframe: true,
      depthTest: false,
      depthWrite: false
    })
  );
  guideDiamond.renderOrder = 960;
  guideDiamond.visible = false;
  root.add(guideDiamond);

  // ================= 3. 3D 空间交互菜单（按键 Y / B 打开，近距 1.05m 永远正对玩家视线） =================
  const menuGroup = new THREE.Group();
  menuGroup.name = 'vr-spatial-menu';
  menuGroup.visible = false;
  root.add(menuGroup);

  const MENU_W = 0.94;
  const MENU_H = 1.06;
  const menuBg = makeCanvasPlane(1024, 1160, MENU_W, MENU_H, 980, false);
  menuGroup.add(menuBg.mesh);

  const menuHitPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(MENU_W, MENU_H),
    new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide })
  );
  menuHitPlane.position.z = 0.004;
  menuGroup.add(menuHitPlane);

  // ================= 4. 移动/飞行舒适度晕影穹顶 + 3D 沉浸转场穹顶 =================
  const vignetteMat = new THREE.ShaderMaterial({
    transparent: true,
    depthTest: false,
    depthWrite: false,
    side: THREE.BackSide,
    uniforms: {
      uStrength: { value: 0 },
      uColor: { value: new THREE.Color(0x090d12) }
    },
    vertexShader: `
      varying vec3 vLocalDir;
      void main() {
        vLocalDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying vec3 vLocalDir;
      uniform float uStrength;
      uniform vec3 uColor;
      void main() {
        float forward = clamp(-vLocalDir.z, 0.0, 1.0);
        float edge = smoothstep(0.92, 0.56, forward);
        float alpha = edge * uStrength * 0.86;
        if (alpha < 0.004) discard;
        gl_FragColor = vec4(uColor, alpha);
      }
    `
  });
  const vignetteDome = new THREE.Mesh(new THREE.SphereGeometry(0.42, 24, 16), vignetteMat);
  vignetteDome.renderOrder = 990;
  vignetteDome.frustumCulled = false;
  vignetteDome.visible = false;
  root.add(vignetteDome);

  const transitionMat = new THREE.ShaderMaterial({
    transparent: true,
    depthTest: false,
    depthWrite: false,
    side: THREE.BackSide,
    uniforms: {
      uAlpha: { value: 0 },
      uTime: { value: 0 },
      uColorA: { value: new THREE.Color(0xe6b85c) },
      uColorB: { value: new THREE.Color(0x162430) }
    },
    vertexShader: `
      varying vec3 vPos;
      void main() {
        vPos = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying vec3 vPos;
      uniform float uAlpha;
      uniform float uTime;
      uniform vec3 uColorA;
      uniform vec3 uColorB;
      void main() {
        float swirl = 0.5 + 0.5 * sin(vPos.x * 7.0 + vPos.y * 5.0 + uTime * 3.2);
        vec3 col = mix(uColorB, uColorA, swirl * 0.65);
        gl_FragColor = vec4(col, uAlpha);
      }
    `
  });
  const transitionDome = new THREE.Mesh(new THREE.SphereGeometry(0.55, 24, 16), transitionMat);
  transitionDome.renderOrder = 995;
  transitionDome.frustumCulled = false;
  transitionDome.visible = false;
  root.add(transitionDome);

  // ================= 内部状态与脏检查 =================
  let enabled = false;
  let missionVisible = true;
  let hudInitialized = false;
  let missionState = { title: '第404号档案馆 · VR', mission: '', sub: '', hint: 'Y / B 键菜单' };
  let missionDirty = true;
  let dialogueState = { visible: false, speaker: '', text: '', tip: '扣动扳机键 / 按 A 继续' };
  let dialogueDirty = false;
  let toastState = { text: '', timer: 0 };
  let lastFocusText = '';

  let menuTitle = '第404号档案馆 · VR 菜单';
  let menuSubtitle = '指向按钮并扣动扳机选择';
  let menuItems = [];
  let hoveredButtonId = null;
  let menuButtonRects = [];
  let menuOpen = false;
  let menuDirty = true;
  let menuTargetPos = new THREE.Vector3();
  let menuTargetQuat = new THREE.Quaternion();
  let menuInitialized = false;
  let menuAnchorHeadPos = new THREE.Vector3();

  let vignetteTarget = 0;
  let vignetteCurrent = 0;
  let transitionAlpha = 0;

  const headPos = new THREE.Vector3();
  const headQuat = new THREE.Quaternion();
  const headDir = new THREE.Vector3();
  const flatDir = new THREE.Vector3();
  const toMenuFlat = new THREE.Vector3();
  const targetHudPos = new THREE.Vector3();
  const targetHudQuat = new THREE.Quaternion();
  const focusAnchorWorld = new THREE.Vector3();
  const toEyeDir = new THREE.Vector3();
  const upVec = new THREE.Vector3(0, 1, 0);
  const eulerY = new THREE.Euler(0, 0, 0, 'YXZ');
  const raycaster = new THREE.Raycaster();

  // 稳定计算水平正前方向量（即使玩家抬头/低头接近垂直也能准确投影）
  function computeFlatForward(cam, outDir) {
    cam.getWorldDirection(headDir);
    outDir.set(headDir.x, 0, headDir.z);
    if (outDir.lengthSq() < 0.01) {
      // 垂直低头/抬头时回退使用头显局部 -Y/+Y 在水平面的投影
      cam.getWorldQuaternion(headQuat);
      outDir.set(0, headDir.y > 0 ? -1 : 1, 0).applyQuaternion(headQuat);
      outDir.y = 0;
      if (outDir.lengthSq() < 0.0001) outDir.set(0, 0, -1);
    }
    return outDir.normalize();
  }

  // 计算仅绕 Y 轴的精确朝向（+Z 面向玩家眼睛，绝对水平无歪斜、无背面翻转）
  function computeFacingEyeYawQuat(panelPos, eyePos, outQuat) {
    const yaw = Math.atan2(eyePos.x - panelPos.x, eyePos.z - panelPos.z);
    eulerY.set(0, yaw, 0, 'YXZ');
    return outQuat.setFromEuler(eulerY);
  }

  function placeMenuInFrontOf(cam, immediate = false) {
    if (!cam) return;
    cam.getWorldPosition(headPos);
    computeFlatForward(cam, flatDir);

    menuAnchorHeadPos.copy(headPos);
    menuTargetPos.copy(headPos).addScaledVector(flatDir, 1.05);
    menuTargetPos.y = Math.max(0.45, headPos.y - 0.04);
    computeFacingEyeYawQuat(menuTargetPos, headPos, menuTargetQuat);

    if (immediate || !menuInitialized) {
      menuGroup.position.copy(menuTargetPos);
      menuGroup.quaternion.copy(menuTargetQuat);
      menuGroup.updateMatrixWorld(true);
      menuInitialized = true;
    }
  }

  function drawMission() {
    missionDirty = false;
    const { ctx, canvas, texture } = missionCard;
    const w = canvas.width, h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    // 高对比度深色毛玻璃底板（即使在纯白展厅也能保证文字锐利清晰）
    roundRect(ctx, 12, 12, w - 24, h - 24, 34);
    ctx.fillStyle = isLight ? 'rgba(18, 28, 40, 0.90)' : 'rgba(10, 15, 22, 0.90)';
    ctx.fill();
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = isLight ? 'rgba(235, 200, 130, 0.65)' : 'rgba(242, 204, 130, 0.58)';
    ctx.stroke();

    // 顶部章节标题
    ctx.fillStyle = '#f3cc7e';
    ctx.font = '700 36px "Microsoft YaHei", "PingFang SC", sans-serif';
    ctx.textBaseline = 'top';
    ctx.fillText(missionState.title, 44, 30);

    // 右上角简明提示
    if (missionState.hint) {
      ctx.save();
      ctx.textAlign = 'right';
      ctx.fillStyle = 'rgba(226, 234, 244, 0.85)';
      ctx.font = '600 28px "Microsoft YaHei", "PingFang SC", sans-serif';
      ctx.fillText(missionState.hint, w - 44, 34);
      ctx.restore();
    }

    // 主任务大号加粗文本（自动换行支持 2 行，绝不截断）
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 54px "Microsoft YaHei", "PingFang SC", sans-serif';
    const mLines = wrapChineseText(ctx, missionState.mission || '自由探索场景', w - 88);
    ctx.fillText(mLines[0] || '', 44, 96);

    if (mLines[1]) {
      ctx.fillStyle = '#f5efe2';
      ctx.font = '700 46px "Microsoft YaHei", "PingFang SC", sans-serif';
      ctx.fillText(mLines[1], 44, 168);
    }

    // 底部随身信物 / 状态栏
    const subY = mLines[1] ? 250 : 206;
    if (missionState.sub) {
      ctx.fillStyle = '#e7d2a4';
      ctx.font = '600 38px "Microsoft YaHei", "PingFang SC", sans-serif';
      const subLines = wrapChineseText(ctx, missionState.sub, w - 88);
      ctx.fillText(subLines[0] || '', 44, subY);
    }

    texture.needsUpdate = true;
  }

  function drawToast(msg) {
    const { ctx, canvas, texture } = toastCard;
    const w = canvas.width, h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    if (!msg) return;
    roundRect(ctx, 14, 14, w - 28, h - 28, 30);
    ctx.fillStyle = 'rgba(14, 21, 30, 0.93)';
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(245, 206, 128, 0.78)';
    ctx.stroke();

    ctx.fillStyle = '#fff9ec';
    ctx.font = '700 44px "Microsoft YaHei", "PingFang SC", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const lines = wrapChineseText(ctx, msg, w - 84).slice(0, 2);
    if (lines.length === 1) {
      ctx.fillText(lines[0], w / 2, h / 2);
    } else {
      ctx.fillText(lines[0], w / 2, h / 2 - 28);
      ctx.fillText(lines[1], w / 2, h / 2 + 28);
    }
    ctx.textAlign = 'left';
    texture.needsUpdate = true;
  }

  function drawDialogue() {
    dialogueDirty = false;
    const { ctx, canvas, texture } = dialogueCard;
    const w = canvas.width, h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    dialogueCard.mesh.visible = dialogueState.visible;
    if (!dialogueState.visible) return;

    roundRect(ctx, 14, 14, w - 28, h - 28, 36);
    ctx.fillStyle = 'rgba(9, 14, 21, 0.94)';
    ctx.fill();
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = 'rgba(242, 204, 128, 0.78)';
    ctx.stroke();

    ctx.fillStyle = '#f5ce80';
    ctx.font = '700 40px "Microsoft YaHei", "PingFang SC", sans-serif';
    ctx.textBaseline = 'top';
    ctx.fillText(dialogueState.speaker || '档案记录', 52, 40);

    ctx.fillStyle = '#ffffff';
    ctx.font = '600 46px "Microsoft YaHei", "PingFang SC", sans-serif';
    const lines = wrapChineseText(ctx, dialogueState.text, w - 104).slice(0, 4);
    lines.forEach((line, idx) => {
      ctx.fillText(line, 52, 110 + idx * 68);
    });

    ctx.save();
    ctx.textAlign = 'right';
    ctx.fillStyle = '#f7d894';
    ctx.font = '700 34px "Microsoft YaHei", "PingFang SC", sans-serif';
    ctx.fillText(dialogueState.tip || '扣动扳机键 / 按 A 继续', w - 52, h - 72);
    ctx.restore();

    texture.needsUpdate = true;
  }

  function drawFocusLabel(label) {
    if (label === lastFocusText) return;
    lastFocusText = label;
    const { ctx, canvas, texture } = focusTag;
    const w = canvas.width, h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    if (!label) return;

    roundRect(ctx, 14, 14, w - 28, h - 28, 56);
    ctx.fillStyle = 'rgba(10, 16, 24, 0.94)';
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(248, 210, 128, 0.90)';
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.font = '700 48px "Microsoft YaHei", "PingFang SC", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, w / 2, h / 2);
    ctx.textAlign = 'left';
    texture.needsUpdate = true;
  }

  function drawMenu() {
    menuDirty = false;
    const { ctx, canvas, texture } = menuBg;
    const w = canvas.width, h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    menuButtonRects = [];

    roundRect(ctx, 16, 16, w - 32, h - 32, 42);
    ctx.fillStyle = 'rgba(10, 16, 24, 0.95)';
    ctx.fill();
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = 'rgba(240, 202, 128, 0.65)';
    ctx.stroke();

    ctx.fillStyle = '#f5d084';
    ctx.font = '700 46px "Microsoft YaHei", "PingFang SC", sans-serif';
    ctx.textBaseline = 'top';
    ctx.textAlign = 'center';
    ctx.fillText(menuTitle, w / 2, 48);

    ctx.fillStyle = 'rgba(226, 234, 244, 0.85)';
    ctx.font = '500 28px "Microsoft YaHei", "PingFang SC", sans-serif';
    ctx.fillText(menuSubtitle, w / 2, 114);

    const startY = 172;
    const gap = 16;
    const padX = 56;
    const btnW = w - padX * 2;
    const count = Math.max(1, menuItems.length);
    const availH = h - startY - 56;
    const btnH = Math.min(96, Math.floor((availH - gap * (count - 1)) / count));

    menuItems.forEach((item, i) => {
      const y = startY + i * (btnH + gap);
      const isHover = hoveredButtonId === item.id;
      const isAccent = item.variant === 'primary';
      const isWarning = item.variant === 'warning';
      const isDanger = item.variant === 'danger';

      roundRect(ctx, padX, y, btnW, btnH, 22);
      if (isHover) {
        ctx.fillStyle = isDanger ? 'rgba(206, 68, 60, 0.95)' : 'rgba(240, 194, 108, 0.96)';
      } else if (isAccent) {
        ctx.fillStyle = 'rgba(62, 98, 132, 0.82)';
      } else if (isWarning) {
        ctx.fillStyle = 'rgba(138, 92, 34, 0.76)';
      } else if (isDanger) {
        ctx.fillStyle = 'rgba(124, 42, 44, 0.68)';
      } else {
        ctx.fillStyle = 'rgba(32, 44, 58, 0.88)';
      }
      ctx.fill();
      ctx.lineWidth = isHover ? 4 : 2.2;
      ctx.strokeStyle = isHover ? '#fff8e8' : 'rgba(235, 202, 138, 0.42)';
      ctx.stroke();

      ctx.fillStyle = isHover && !isDanger ? '#121820' : '#ffffff';
      ctx.font = '700 35px "Microsoft YaHei", "PingFang SC", sans-serif';
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'center';
      ctx.fillText(item.label, w / 2, y + btnH / 2);

      menuButtonRects.push({
        item,
        u0: padX / w,
        u1: (padX + btnW) / w,
        v0: 1 - (y + btnH) / h,
        v1: 1 - y / h
      });
    });

    ctx.textAlign = 'left';
    texture.needsUpdate = true;
  }

  function setEnabled(flag) {
    enabled = Boolean(flag);
    root.visible = enabled;
    if (!enabled) {
      menuOpen = false;
      menuInitialized = false;
      menuGroup.visible = false;
      focusTag.mesh.visible = false;
      focusRing.visible = false;
      guideDiamond.visible = false;
      vignetteDome.visible = false;
      transitionDome.visible = false;
      hudInitialized = false;
    } else {
      missionCard.mesh.visible = missionVisible;
      missionDirty = true;
      dialogueDirty = true;
      menuDirty = true;
    }
  }

  function setMissionVisible(flag) {
    missionVisible = Boolean(flag);
    missionCard.mesh.visible = missionVisible;
  }

  function setMission({ title, mission, sub, hint } = {}) {
    if (title !== undefined) missionState.title = title;
    if (mission !== undefined) missionState.mission = mission;
    if (sub !== undefined) missionState.sub = sub;
    if (hint !== undefined) missionState.hint = hint;
    missionDirty = true;
  }

  function setDialogue({ visible, speaker = '', text = '', tip = '扣动扳机键 / 按 A 继续' }) {
    dialogueState = { visible: Boolean(visible), speaker, text, tip };
    dialogueDirty = true;
  }

  function showToast(msg, seconds = 3.2) {
    toastState.text = msg;
    toastState.timer = seconds;
    drawToast(msg);
    toastCard.mesh.visible = Boolean(msg);
  }

  function setFocus({ label = '', worldPoint = null, guidePoint = null } = {}) {
    if (!enabled || menuOpen) {
      focusTag.mesh.visible = false;
      focusRing.visible = false;
      guideDiamond.visible = false;
      return;
    }
    if (label && worldPoint) {
      drawFocusLabel(label);
      focusTag.mesh.visible = true;
      focusRing.visible = true;
      focusAnchorWorld.copy(worldPoint);
      focusRing.position.copy(worldPoint);
      focusTag.mesh.position.copy(worldPoint);
      focusTag.mesh.position.y += 0.19;
      guideDiamond.visible = false;
    } else {
      focusTag.mesh.visible = false;
      focusRing.visible = false;
      if (guidePoint) {
        guideDiamond.visible = true;
        guideDiamond.position.copy(guidePoint);
      } else {
        guideDiamond.visible = false;
      }
    }
  }

  function setMenuConfig({ title, subtitle, items }) {
    if (title) menuTitle = title;
    if (subtitle) menuSubtitle = subtitle;
    if (items) menuItems = items;
    menuDirty = true;
  }

  function openMenu(headCam) {
    menuOpen = true;
    menuGroup.visible = true;
    hoveredButtonId = null;
    menuDirty = true;
    menuInitialized = false;
    if (headCam) {
      placeMenuInFrontOf(headCam, true);
    }
  }

  function closeMenu() {
    menuOpen = false;
    menuInitialized = false;
    menuGroup.visible = false;
    hoveredButtonId = null;
  }

  function toggleMenu(headCam) {
    if (menuOpen) closeMenu();
    else openMenu(headCam);
    return menuOpen;
  }

  function raycastMenu(ray) {
    if (!enabled || !menuOpen || !ray) {
      if (hoveredButtonId !== null) {
        hoveredButtonId = null;
        menuDirty = true;
      }
      return null;
    }
    menuGroup.updateMatrixWorld(true);
    raycaster.set(ray.origin, ray.direction);
    const hits = raycaster.intersectObject(menuHitPlane, false);
    if (!hits.length || !hits[0].uv) {
      if (hoveredButtonId !== null) {
        hoveredButtonId = null;
        menuDirty = true;
      }
      return null;
    }
    const { x: u, y: v } = hits[0].uv;
    let found = null;
    for (const b of menuButtonRects) {
      if (u >= b.u0 && u <= b.u1 && v >= b.v0 && v <= b.v1) {
        found = b.item;
        break;
      }
    }
    const nextId = found ? found.id : null;
    if (nextId !== hoveredButtonId) {
      hoveredButtonId = nextId;
      menuDirty = true;
    }
    return { hit: hits[0], item: found };
  }

  function triggerMenuClick(ray) {
    const res = raycastMenu(ray);
    if (res?.item?.onClick) {
      res.item.onClick();
      menuDirty = true;
      return true;
    }
    return Boolean(res?.hit);
  }

  function setVignette(strength) {
    vignetteTarget = THREE.MathUtils.clamp(strength, 0, 1);
  }

  function setTransition(alpha, colorA, colorB) {
    transitionAlpha = THREE.MathUtils.clamp(alpha, 0, 1);
    if (colorA) transitionMat.uniforms.uColorA.value.set(colorA);
    if (colorB) transitionMat.uniforms.uColorB.value.set(colorB);
    transitionMat.uniforms.uAlpha.value = transitionAlpha;
    transitionDome.visible = enabled && transitionAlpha > 0.005;
  }

  function setLoadingBanner({ visible = false, stage = '', title = '', subtitle = '' } = {}) {
    loadingCard.mesh.visible = Boolean(visible && enabled);
    if (!visible) return;
    const { ctx, canvas, texture } = loadingCard;
    const w = canvas.width, h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    roundRect(ctx, 16, 16, w - 32, h - 32, 38);
    ctx.fillStyle = 'rgba(10, 15, 22, 0.92)';
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(246, 208, 132, 0.82)';
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    if (stage) {
      ctx.fillStyle = '#f3cc7e';
      ctx.font = '700 34px "Microsoft YaHei", "PingFang SC", sans-serif';
      ctx.fillText(stage, w / 2, 48);
    }
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 58px "Microsoft YaHei", "PingFang SC", sans-serif';
    ctx.fillText(title || '正在跃迁场景…', w / 2, 114);

    ctx.fillStyle = '#e8eff7';
    ctx.font = '600 36px "Microsoft YaHei", "PingFang SC", sans-serif';
    const lines = wrapChineseText(ctx, subtitle || '请保持佩戴头显，即将无缝进入下一场景…', w - 96).slice(0, 2);
    lines.forEach((line, idx) => {
      ctx.fillText(line, w / 2, 222 + idx * 54);
    });
    ctx.textAlign = 'left';
    texture.needsUpdate = true;
  }

  function setTheme(nextTheme) {
    isLight = nextTheme === 'light';
    missionDirty = true;
  }

  function attachToScene(targetScene) {
    if (!targetScene || targetScene === currentScene) return;
    currentScene?.remove(root);
    targetScene.add(root);
    currentScene = targetScene;
    hudInitialized = false;
    closeMenu();
    setFocus({});
    setDialogue({ visible: false });
  }

  function update(dt, headCam, timeSec = 0) {
    if (!enabled || !headCam) return;
    if (missionDirty) drawMission();
    if (dialogueDirty) drawDialogue();
    if (menuDirty && menuOpen) drawMenu();

    if (toastState.timer > 0) {
      toastState.timer -= dt;
      if (toastState.timer <= 0) {
        toastCard.mesh.visible = false;
      }
    }

    headCam.getWorldPosition(headPos);
    headCam.getWorldQuaternion(headQuat);
    computeFlatForward(headCam, flatDir);

    // 舒适度晕影与转场穹顶紧随头部中心
    vignetteCurrent = THREE.MathUtils.damp(vignetteCurrent, vignetteTarget, 9.0, dt);
    vignetteMat.uniforms.uStrength.value = vignetteCurrent;
    vignetteDome.visible = vignetteCurrent > 0.01;
    if (vignetteDome.visible) {
      vignetteDome.position.copy(headPos);
      vignetteDome.quaternion.copy(headQuat);
    }
    if (transitionDome.visible) {
      transitionDome.position.copy(headPos);
      transitionMat.uniforms.uTime.value = timeSec;
    }

    // 头部柔和跟随 HUD（精确纯 Y 轴偏航，hudAnchor 的 -Z 指向 flatDir，绝对水平不歪斜）
    targetHudPos.copy(headPos);
    const hudYaw = Math.atan2(-flatDir.x, -flatDir.z);
    eulerY.set(0, hudYaw, 0, 'YXZ');
    targetHudQuat.setFromEuler(eulerY);

    if (!hudInitialized) {
      hudAnchor.position.copy(targetHudPos);
      hudAnchor.quaternion.copy(targetHudQuat);
      hudInitialized = true;
    } else {
      const alpha = 1 - Math.exp(-6.5 * dt);
      hudAnchor.position.lerp(targetHudPos, Math.min(1, alpha * 1.45));
      hudAnchor.quaternion.slerp(targetHudQuat, alpha);
    }

    // VR 菜单自动校正：永远确保面向玩家眼睛；若玩家物理转身 > 48° 或走离 > 0.55m 则自动跟回眼前
    if (menuOpen) {
      if (!menuInitialized) {
        placeMenuInFrontOf(headCam, true);
      } else {
        toMenuFlat.set(menuGroup.position.x - headPos.x, 0, menuGroup.position.z - headPos.z);
        const horizDist = toMenuFlat.length();
        const dot = horizDist > 0.01 ? toMenuFlat.divideScalar(horizDist).dot(flatDir) : -1;
        const headMoved = headPos.distanceTo(menuAnchorHeadPos);
        if (dot < 0.67 || headMoved > 0.55) {
          placeMenuInFrontOf(headCam, false);
        }
        const mAlpha = 1 - Math.exp(-7.5 * dt);
        menuGroup.position.lerp(menuTargetPos, mAlpha);
        // 实时保证菜单面板的 +Z 始终正面朝向玩家眼睛
        computeFacingEyeYawQuat(menuGroup.position, headPos, menuTargetQuat);
        menuGroup.quaternion.slerp(menuTargetQuat, Math.min(1, mAlpha * 1.35));
      }
    }

    // 聚焦标签始终正面朝向玩家眼睛，略微向玩家方向前移 0.14m 防穿墙，且放大到清晰易读尺寸
    if (focusTag.mesh.visible) {
      toEyeDir.copy(headPos).sub(focusAnchorWorld);
      const dist = toEyeDir.length();
      if (dist > 0.001) toEyeDir.divideScalar(dist);
      focusTag.mesh.position.copy(focusAnchorWorld).addScaledVector(toEyeDir, Math.min(0.18, dist * 0.15));
      focusTag.mesh.position.y += 0.21;
      focusTag.mesh.lookAt(headPos);
      const effDist = focusTag.mesh.position.distanceTo(headPos);
      const scale = THREE.MathUtils.clamp(effDist * 0.72, 0.66, 1.85);
      focusTag.mesh.scale.setScalar(scale);
    }
    if (focusRing.visible) {
      focusRing.lookAt(headPos);
      const pulse = 1 + 0.12 * Math.sin(timeSec * 6.0);
      focusRing.scale.setScalar(pulse);
    }
    if (guideDiamond.visible) {
      guideDiamond.rotation.y = timeSec * 1.8;
      guideDiamond.rotation.x = timeSec * 0.9;
    }
  }

  return {
    root,
    setEnabled,
    isEnabled: () => enabled,
    setMissionVisible,
    setMission,
    setDialogue,
    showToast,
    setFocus,
    setMenuConfig,
    openMenu,
    closeMenu,
    toggleMenu,
    isMenuOpen: () => menuOpen,
    raycastMenu,
    triggerMenuClick,
    setVignette,
    setTransition,
    setLoadingBanner,
    setTheme,
    attachToScene,
    update
  };
}
