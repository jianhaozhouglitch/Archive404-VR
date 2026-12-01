import * as THREE from 'three';

/**
 * 《第404号档案馆 VR》3D 空间 VR HUD / 对话框 / 交互菜单 / 舒适度晕影 / 转场穹顶
 * 在 WebXR immersive-vr 立体头显模式下，普通 2D HTML 无法显示在头显中，
 * 本模块将所有任务提示、人物对话、交互标签、暂停菜单、返回主展厅按钮与转场融入 3D 空间。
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

function makeCanvasPlane(widthPx, heightPx, widthM, heightM, renderOrder = 950) {
  const canvas = document.createElement('canvas');
  canvas.width = widthPx;
  canvas.height = heightPx;
  const ctx = canvas.getContext('2d');
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  const material = new THREE.MeshBasicMaterial({
    map: texture,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    side: THREE.DoubleSide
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

  // ================= 1. 头部柔和跟随容器（任务栏 + 对话框 + Toast） =================
  const hudAnchor = new THREE.Group();
  hudAnchor.name = 'vr-hud-anchor';
  root.add(hudAnchor);

  const missionCard = makeCanvasPlane(1024, 210, 0.86, 0.176, 950);
  missionCard.mesh.position.set(0, 0.44, -1.58);
  missionCard.mesh.rotation.x = 0.12;
  hudAnchor.add(missionCard.mesh);

  const toastCard = makeCanvasPlane(920, 124, 0.78, 0.105, 955);
  toastCard.mesh.position.set(0, 0.25, -1.56);
  toastCard.mesh.visible = false;
  hudAnchor.add(toastCard.mesh);

  const dialogueCard = makeCanvasPlane(1080, 360, 0.96, 0.32, 965);
  dialogueCard.mesh.position.set(0, -0.22, -1.42);
  dialogueCard.mesh.rotation.x = -0.10;
  dialogueCard.mesh.visible = false;
  hudAnchor.add(dialogueCard.mesh);

  // 3D 沉浸切场景加载卡片（在转场穹顶之上渲染，VR 内无缝跃迁时不退出头显！）
  const loadingCard = makeCanvasPlane(1024, 280, 0.96, 0.26, 998);
  loadingCard.mesh.position.set(0, 0.02, -1.45);
  loadingCard.mesh.visible = false;
  hudAnchor.add(loadingCard.mesh);

  // ================= 2. 世界空间目标聚焦标签与指引光点 =================
  const focusTag = makeCanvasPlane(720, 128, 0.56, 0.10, 970);
  focusTag.mesh.visible = false;
  root.add(focusTag.mesh);

  const focusRing = new THREE.Mesh(
    new THREE.RingGeometry(0.036, 0.052, 28),
    new THREE.MeshBasicMaterial({
      color: 0xffdf99,
      transparent: true,
      opacity: 0.9,
      depthTest: false,
      depthWrite: false,
      side: THREE.DoubleSide
    })
  );
  focusRing.renderOrder = 968;
  focusRing.visible = false;
  root.add(focusRing);

  const guideDiamond = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.055, 0),
    new THREE.MeshBasicMaterial({
      color: 0xf4c871,
      transparent: true,
      opacity: 0.82,
      wireframe: true,
      depthTest: false,
      depthWrite: false
    })
  );
  guideDiamond.renderOrder = 960;
  guideDiamond.visible = false;
  root.add(guideDiamond);

  // ================= 3. 3D 空间交互菜单（按键 Y / B 打开，射线扳机点击） =================
  const menuGroup = new THREE.Group();
  menuGroup.name = 'vr-spatial-menu';
  menuGroup.visible = false;
  root.add(menuGroup);

  const MENU_W = 1.04;
  const MENU_H = 1.18;
  const menuBg = makeCanvasPlane(1024, 1160, MENU_W, MENU_H, 980);
  menuGroup.add(menuBg.mesh);

  const menuHitPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(MENU_W, MENU_H),
    new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false })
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
  let hudInitialized = false;
  let missionState = { title: '第404号档案馆 · VR', mission: '', sub: '', hint: '左手摇杆移动 · 右手转向 · 扳机交互 · Y/B 菜单' };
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

  let vignetteTarget = 0;
  let vignetteCurrent = 0;
  let transitionAlpha = 0;

  const headPos = new THREE.Vector3();
  const headQuat = new THREE.Quaternion();
  const headDir = new THREE.Vector3();
  const flatDir = new THREE.Vector3();
  const targetHudPos = new THREE.Vector3();
  const targetHudQuat = new THREE.Quaternion();
  const lookMat = new THREE.Matrix4();
  const upVec = new THREE.Vector3(0, 1, 0);
  const raycaster = new THREE.Raycaster();

  function drawMission() {
    missionDirty = false;
    const { ctx, canvas, texture } = missionCard;
    const w = canvas.width, h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    roundRect(ctx, 10, 10, w - 20, h - 20, 28);
    ctx.fillStyle = isLight ? 'rgba(248, 250, 252, 0.86)' : 'rgba(13, 18, 24, 0.82)';
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = isLight ? 'rgba(92, 118, 146, 0.38)' : 'rgba(232, 194, 126, 0.42)';
    ctx.stroke();

    // 顶部标签
    ctx.fillStyle = isLight ? '#4f6d8a' : '#e6be78';
    ctx.font = '600 24px "Microsoft YaHei", "PingFang SC", sans-serif';
    ctx.textBaseline = 'top';
    ctx.fillText(missionState.title, 42, 28);

    // 右上角快捷键说明
    if (missionState.hint) {
      ctx.save();
      ctx.textAlign = 'right';
      ctx.fillStyle = isLight ? 'rgba(54, 72, 92, 0.72)' : 'rgba(218, 224, 232, 0.68)';
      ctx.font = '400 20px "Microsoft YaHei", "PingFang SC", sans-serif';
      ctx.fillText(missionState.hint, w - 42, 30);
      ctx.restore();
    }

    // 主任务文本
    ctx.fillStyle = isLight ? '#182430' : '#f7f3eb';
    ctx.font = '700 34px "Microsoft YaHei", "PingFang SC", sans-serif';
    const mLines = wrapChineseText(ctx, missionState.mission || '自由探索场景', w - 84);
    ctx.fillText(mLines[0] || '', 42, 74);

    // 副信息（随身信物 / 计数）
    if (missionState.sub || mLines[1]) {
      ctx.fillStyle = isLight ? '#385168' : '#d5c7a8';
      ctx.font = '500 24px "Microsoft YaHei", "PingFang SC", sans-serif';
      ctx.fillText(missionState.sub || mLines[1], 42, 134);
    }

    texture.needsUpdate = true;
  }

  function drawToast(msg) {
    const { ctx, canvas, texture } = toastCard;
    const w = canvas.width, h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    if (!msg) return;
    roundRect(ctx, 12, 12, w - 24, h - 24, 22);
    ctx.fillStyle = 'rgba(22, 30, 38, 0.88)';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(238, 200, 128, 0.56)';
    ctx.stroke();

    ctx.fillStyle = '#fff5e0';
    ctx.font = '600 27px "Microsoft YaHei", "PingFang SC", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(msg.slice(0, 36), w / 2, h / 2);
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

    roundRect(ctx, 12, 12, w - 24, h - 24, 30);
    ctx.fillStyle = 'rgba(11, 16, 22, 0.90)';
    ctx.fill();
    ctx.lineWidth = 2.6;
    ctx.strokeStyle = 'rgba(236, 198, 124, 0.62)';
    ctx.stroke();

    ctx.fillStyle = '#f0c87a';
    ctx.font = '700 28px "Microsoft YaHei", "PingFang SC", sans-serif';
    ctx.textBaseline = 'top';
    ctx.fillText(dialogueState.speaker || '档案记录', 46, 36);

    ctx.fillStyle = '#f8f5ef';
    ctx.font = '500 34px "Microsoft YaHei", "PingFang SC", sans-serif';
    const lines = wrapChineseText(ctx, dialogueState.text, w - 92).slice(0, 4);
    lines.forEach((line, idx) => {
      ctx.fillText(line, 46, 92 + idx * 50);
    });

    ctx.save();
    ctx.textAlign = 'right';
    ctx.fillStyle = 'rgba(240, 208, 144, 0.9)';
    ctx.font = '600 24px "Microsoft YaHei", "PingFang SC", sans-serif';
    ctx.fillText(dialogueState.tip || '扣动扳机键继续', w - 46, h - 56);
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

    roundRect(ctx, 10, 10, w - 20, h - 20, 44);
    ctx.fillStyle = 'rgba(14, 20, 27, 0.88)';
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(246, 206, 126, 0.82)';
    ctx.stroke();

    ctx.fillStyle = '#fff8ea';
    ctx.font = '700 32px "Microsoft YaHei", "PingFang SC", sans-serif';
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

    roundRect(ctx, 16, 16, w - 32, h - 32, 40);
    ctx.fillStyle = 'rgba(12, 18, 25, 0.93)';
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(232, 194, 124, 0.52)';
    ctx.stroke();

    // 标题
    ctx.fillStyle = '#f2cc84';
    ctx.font = '700 40px "Microsoft YaHei", "PingFang SC", sans-serif';
    ctx.textBaseline = 'top';
    ctx.textAlign = 'center';
    ctx.fillText(menuTitle, w / 2, 54);

    ctx.fillStyle = 'rgba(220, 228, 238, 0.78)';
    ctx.font = '400 25px "Microsoft YaHei", "PingFang SC", sans-serif';
    ctx.fillText(menuSubtitle, w / 2, 114);

    const startY = 176;
    const gap = 18;
    const padX = 64;
    const btnW = w - padX * 2;
    const count = Math.max(1, menuItems.length);
    const availH = h - startY - 64;
    const btnH = Math.min(92, Math.floor((availH - gap * (count - 1)) / count));

    menuItems.forEach((item, i) => {
      const y = startY + i * (btnH + gap);
      const isHover = hoveredButtonId === item.id;
      const isAccent = item.variant === 'primary';
      const isDanger = item.variant === 'danger';

      roundRect(ctx, padX, y, btnW, btnH, 20);
      if (isHover) {
        ctx.fillStyle = isDanger ? 'rgba(196, 68, 60, 0.92)' : 'rgba(235, 188, 102, 0.94)';
      } else if (isAccent) {
        ctx.fillStyle = 'rgba(66, 98, 128, 0.72)';
      } else if (isDanger) {
        ctx.fillStyle = 'rgba(110, 40, 42, 0.56)';
      } else {
        ctx.fillStyle = 'rgba(34, 46, 58, 0.84)';
      }
      ctx.fill();
      ctx.lineWidth = isHover ? 3.5 : 2;
      ctx.strokeStyle = isHover ? '#fff6e2' : 'rgba(230, 200, 140, 0.35)';
      ctx.stroke();

      ctx.fillStyle = isHover && !isDanger ? '#14191f' : '#f8f5ee';
      ctx.font = '600 30px "Microsoft YaHei", "PingFang SC", sans-serif';
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'center';
      ctx.fillText(item.label, w / 2, y + btnH / 2);

      // 存储归一化 UV 命中框（Three.js Plane UV: u 左->右 0..1, v 下->上 0..1）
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
      menuGroup.visible = false;
      focusTag.mesh.visible = false;
      focusRing.visible = false;
      guideDiamond.visible = false;
      vignetteDome.visible = false;
      transitionDome.visible = false;
      hudInitialized = false;
    } else {
      missionDirty = true;
      dialogueDirty = true;
      menuDirty = true;
    }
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
      focusRing.position.copy(worldPoint);
      focusTag.mesh.position.copy(worldPoint);
      focusTag.mesh.position.y += 0.17;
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

  function openMenu(xrCamera) {
    menuOpen = true;
    menuGroup.visible = true;
    hoveredButtonId = null;
    menuDirty = true;
    if (xrCamera) {
      xrCamera.getWorldPosition(headPos);
      xrCamera.getWorldDirection(headDir);
      flatDir.set(headDir.x, 0, headDir.z);
      if (flatDir.lengthSq() < 0.0001) flatDir.set(0, 0, -1);
      flatDir.normalize();
      menuGroup.position.copy(headPos).addScaledVector(flatDir, 1.38);
      menuGroup.position.y = Math.max(0.8, headPos.y - 0.06);
      menuGroup.lookAt(headPos.x, menuGroup.position.y, headPos.z);
    }
  }

  function closeMenu() {
    menuOpen = false;
    menuGroup.visible = false;
    hoveredButtonId = null;
  }

  function toggleMenu(xrCamera) {
    if (menuOpen) closeMenu();
    else openMenu(xrCamera);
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

    roundRect(ctx, 14, 14, w - 28, h - 28, 32);
    ctx.fillStyle = 'rgba(10, 15, 22, 0.86)';
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(244, 206, 132, 0.72)';
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    if (stage) {
      ctx.fillStyle = '#f0c87c';
      ctx.font = '600 26px "Microsoft YaHei", "PingFang SC", sans-serif';
      ctx.fillText(stage, w / 2, 38);
    }
    ctx.fillStyle = '#fff9ee';
    ctx.font = '700 44px "Microsoft YaHei", "PingFang SC", sans-serif';
    ctx.fillText(title || '正在跃迁场景…', w / 2, 86);

    ctx.fillStyle = 'rgba(222, 232, 242, 0.88)';
    ctx.font = '500 26px "Microsoft YaHei", "PingFang SC", sans-serif';
    ctx.fillText(subtitle || '请保持佩戴头显，即将无缝进入下一场景…', w / 2, 168);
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

  function update(dt, xrCamera, timeSec = 0) {
    if (!enabled || !xrCamera) return;
    if (missionDirty) drawMission();
    if (dialogueDirty) drawDialogue();
    if (menuDirty && menuOpen) drawMenu();

    if (toastState.timer > 0) {
      toastState.timer -= dt;
      if (toastState.timer <= 0) {
        toastCard.mesh.visible = false;
      }
    }

    xrCamera.getWorldPosition(headPos);
    xrCamera.getWorldQuaternion(headQuat);
    xrCamera.getWorldDirection(headDir);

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

    // 头部柔和跟随 HUD（保持水平防歪斜，温和滞后不眩晕）
    flatDir.set(headDir.x, 0, headDir.z);
    if (flatDir.lengthSq() < 0.0001) flatDir.set(0, 0, -1);
    flatDir.normalize();
    targetHudPos.copy(headPos);
    lookMat.lookAt(headPos, headPos.clone().add(flatDir), upVec);
    targetHudQuat.setFromRotationMatrix(lookMat);

    if (!hudInitialized) {
      hudAnchor.position.copy(targetHudPos);
      hudAnchor.quaternion.copy(targetHudQuat);
      hudInitialized = true;
    } else {
      const alpha = 1 - Math.exp(-5.5 * dt);
      hudAnchor.position.lerp(targetHudPos, Math.min(1, alpha * 1.4));
      hudAnchor.quaternion.slerp(targetHudQuat, alpha);
    }

    // 聚焦标签始终朝向玩家眼睛，并随距离微调尺寸保证清晰易读
    if (focusTag.mesh.visible) {
      focusTag.mesh.lookAt(headPos);
      const dist = focusTag.mesh.position.distanceTo(headPos);
      const scale = THREE.MathUtils.clamp(dist * 0.56, 0.55, 1.45);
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
