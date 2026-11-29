import * as THREE from 'three';
import {
  CHAPTERS,
  CHAPTER_MAP,
  loadProjectConfig,
  bootstrapArchiveContext,
  saveState,
  resetState,
  markChapterRestored,
  markRelicPlaced,
  updateVRPrefs,
  getRestoredCount,
  isAllRestored,
  getPlacedCount,
  isAllRelicsPlaced,
  unlockAllForPreview,
  buildChapterJumpUrl,
  resolveChapterOrigin,
  isStaticPathHosting
} from '../vendor/vr-kit/archiveState.js';
import { buildGalleryEnvironment, drawPlaque } from './architecture.js';
import { createPaintSwirlSystem } from './shaders.js';
import { GalleryAudio } from './audio.js';
import { bindButtonClicks } from '../vendor/vr-kit/sfx.js';
import { createXRRig } from '../vendor/vr-kit/xrRig.js';
import { createSpatialVRUI } from '../vendor/vr-kit/spatialUi.js';
import { createLookControls } from '../vendor/vr-kit/lookControls.js';

const el = id => document.getElementById(id);
const clamp = THREE.MathUtils.clamp;

export async function startGallery() {
  const config = await loadProjectConfig();
  const ctx = bootstrapArchiveContext({ isHub: true, config });
  let state = ctx.state;
  const { fromChapter, justRestored, fromVR } = ctx;

  const canvas = el('view');
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: 'high-performance'
  });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.04;

  const scene = new THREE.Scene();
  const playerRig = new THREE.Group();
  scene.add(playerRig);

  const camera = new THREE.PerspectiveCamera(64, window.innerWidth / window.innerHeight, 0.05, 120);
  camera.rotation.order = 'YXZ';
  camera.position.set(0, 1.62, 0);
  playerRig.add(camera);

  function resize() {
    if (renderer.xr.isPresenting) return;
    const w = window.innerWidth;
    const h = window.innerHeight;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(w, h, false);
  }
  resize();
  window.addEventListener('resize', resize);

  el('statusLine').textContent = '正在加载四幅记忆油画与 VR 美术馆空间…';
  const textureLoader = new THREE.TextureLoader();
  const env = await buildGalleryEnvironment(scene, textureLoader);
  const paintSwirl = createPaintSwirlSystem(scene);
  const audio = new GalleryAudio();
  audio.setMuted(Boolean(state.muted), false);
  bindButtonClicks(audio);

  const spatialUI = createSpatialVRUI({ scene, theme: 'light' });

  // 初始化各画作修复视觉态
  for (const p of env.paintings) {
    const isRestored = Boolean(state.restored[p.chapter.id]);
    p.restoreVisual = isRestored && p.chapter.id !== justRestored ? 1 : 0;
    p.shaderMat.uniforms.uRestore.value = p.restoreVisual;
    drawPlaque(p.plaqueData.ctx, p.chapter, isRestored, 0);
    p.plaqueData.tex.needsUpdate = true;
  }

  let warmth = isAllRestored(state) && !justRestored ? 1 : 0;
  let pedestalRise = isAllRestored(state) && !justRestored ? 1 : 0;
  let portraitReveal = state.epilogueCompleted ? 1 : 0;
  let inscriptionFade = state.epilogueCompleted ? 1 : 0;

  for (const slot of env.slots) {
    const placed = Boolean(state.placedRelics[slot.id]);
    slot.model.visible = placed;
    if (placed) {
      slot.slotLight.intensity = 1.6;
      slot.beamMesh.visible = true;
      slot.beamIntensity = isAllRelicsPlaced(state) ? 1 : 0.36;
    }
  }
  env.pedestalRoot.position.y = THREE.MathUtils.lerp(-1.25, 0, pedestalRise);
  env.portraitMat.uniforms.uReveal.value = portraitReveal;
  env.portraitFrameMat.opacity = portraitReveal;
  env.inscriptionMat.opacity = inscriptionFade;
  env.portraitSpot.intensity = portraitReveal * 5.2;

  if (warmth > 0.5) {
    document.body.classList.add('warm');
  }

  function placePlayerForEntry() {
    let rigPos = [0.6, 0, 1.15];
    let lookTarget = [-5.64, 1.92, 0];

    if (fromChapter === 'bedroom') {
      rigPos = [-2.55, 0, 0];
      lookTarget = [-5.64, 1.96, 0];
    } else if (fromChapter === 'golconda') {
      rigPos = [0, 0, 2.55];
      lookTarget = [0, 1.96, 5.64];
    } else if (fromChapter === 'nighthawks') {
      rigPos = [2.55, 0, 0];
      lookTarget = [5.64, 1.96, 0];
    } else if (isAllRestored(state)) {
      rigPos = [0, 0, 3.65];
      lookTarget = [0, 1.75, -5.64];
    }

    playerRig.position.set(...rigPos);
    const dx = lookTarget[0] - rigPos[0];
    const dy = lookTarget[1] - 1.62;
    const dz = lookTarget[2] - rigPos[2];
    camera.rotation.y = Math.atan2(-dx, -dz);
    camera.rotation.x = clamp(Math.atan2(dy, Math.hypot(dx, dz)), -1.1, 1.1);
  }
  placePlayerForEntry();

  // ================= 状态变量 =================
  let mode = 'cover'; // cover | play | pause | portal | epilogueEnd
  let toastTimer = 0;
  let activeFocus = null;
  let portalState = null;
  let revealAnimating = false;
  let epilogueNarrLines = [];
  let epilogueNarrDone = null;
  let epilogueAwakenAnnounced = isAllRestored(state) && !justRestored;
  let pedestalSoundPlayed = isAllRestored(state) && !justRestored;
  let lastFocusKey = null;
  let xrProximityLock = 0;
  let jumpWasInVR = false;

  const keys = new Set();
  const raycaster = new THREE.Raycaster();
  const eyeWorld = new THREE.Vector3();
  const dirWorld = new THREE.Vector3();
  const tmpVec = new THREE.Vector3();
  const projVec = new THREE.Vector3();

  // ================= 独立子项目健康探活（兼容本地多端口 + GitHub Pages 在线静态托管） =================
  async function probeSubprojects() {
    const bar = el('subprojectStatus');
    if (!bar) return;
    bar.innerHTML = '';
    const staticMode = isStaticPathHosting();
    for (const ch of CHAPTERS) {
      const baseUrl = resolveChapterOrigin(ch.id, config);
      const parsed = new URL(baseUrl);
      const tag = staticMode ? '在线子项目' : `:${parsed.port}`;
      const badge = document.createElement('a');
      badge.className = 'sp-badge checking';
      badge.href = buildChapterJumpUrl(ch.id, state, { vr: false, config });
      badge.textContent = `${ch.roman} · ${ch.title} (${tag}) 检测中…`;
      bar.appendChild(badge);

      const probeUrl = staticMode
        ? new URL('./project.config.json', baseUrl).toString()
        : new URL('/health', baseUrl).toString();

      fetch(probeUrl, { mode: 'cors', cache: 'no-store' })
        .then(r => (r.ok ? r.json() : Promise.reject()))
        .then(() => {
          badge.className = 'sp-badge online';
          badge.textContent = `● ${ch.roman} · ${ch.title} (${staticMode ? '点击直达' : `:${parsed.port} 在线`})`;
        })
        .catch(() => {
          badge.className = 'sp-badge offline';
          badge.textContent = `○ ${ch.roman} · ${ch.title} (${staticMode ? '部署中' : `:${parsed.port} 未启动/需先信任证书`})`;
        });
    }
  }

  // ================= UI 刷新 =================
  function showToast(msg, seconds = 3.2) {
    el('toast').textContent = msg;
    el('toast').hidden = false;
    toastTimer = seconds;
    spatialUI.showToast(msg, seconds);
  }

  function updateAudioButtonLabels() {
    const label = audio.muted ? '音效：关' : '音效：开';
    el('muteBtn').textContent = label;
    el('pauseMuteBtn').textContent = label;
  }

  function syncSpatialMission() {
    const count = getRestoredCount(state);
    const allRestored = isAllRestored(state);
    const placedCount = getPlacedCount(state);
    const allPlaced = isAllRelicsPlaced(state);

    let title = `冷白画廊 · 已修复 ${count}/3 幅记忆`;
    let mission = '';
    if (allPlaced && state.epilogueCompleted) {
      title = '暖木美术馆 · 记忆修复完毕';
      mission = '《致爱，于遗忘的尽头》已显影，可自由漫游欣赏。';
    } else if (allPlaced) {
      title = '尾声 · 真相显影中';
      mission = '抬头望向正前方第四面主墙，三束暖光正在汇聚。';
    } else if (allRestored) {
      title = '尾声 · 温暖木质美术馆';
      mission = `走近中央木质展台，伸手或按扳机放入三件记忆信物（${placedCount}/3）。`;
    } else {
      const nextCh = CHAPTERS.find(c => !state.restored[c.id]);
      mission = nextCh
        ? `走近《${nextCh.title}》伸手贴掌或激光扳机入画，跳转至独立子项目修复记忆。`
        : '继续探索记忆画廊。';
    }

    const sub = CHAPTERS.map(c => {
      const placed = state.placedRelics[c.relicId];
      const collected = state.restored[c.id];
      return placed ? `✓${c.relicName}` : collected ? `◆${c.relicName}` : `○${c.title}`;
    }).join('  ·  ');

    spatialUI.setMission({
      title,
      mission,
      sub,
      hint: '左摇杆移动 · 右转向 · 扳机/伸手交互 · Y/B 菜单'
    });
  }

  function refreshHUD() {
    const count = getRestoredCount(state);
    const allRestored = isAllRestored(state);
    const placedCount = getPlacedCount(state);
    const allPlaced = isAllRelicsPlaced(state);

    if (allPlaced && state.epilogueCompleted) {
      el('phaseTag').textContent = '暖木美术馆 · 记忆修复完毕';
      el('missionText').textContent = '《致爱，于遗忘的尽头》已显影。可自由漫游欣赏四幅画作。';
    } else if (allPlaced) {
      el('phaseTag').textContent = '尾声 · 真相显影中';
      el('missionText').textContent = '抬头望向正前方第四面主墙，三束暖光正在汇聚。';
    } else if (allRestored) {
      el('phaseTag').textContent = '尾声 · 温暖木质美术馆';
      el('missionText').textContent = `走近中央升起的木质展台，将收集到的三件记忆信物依次放入凹槽（${placedCount}/3）。`;
    } else {
      el('phaseTag').textContent = `冷白画廊 · 已修复 ${count}/3 幅记忆`;
      const nextCh = CHAPTERS.find(c => !state.restored[c.id]);
      el('missionText').textContent = nextCh
        ? `走近《${nextCh.title}》等画作前，伸手贴掌或按 E / 扳机入画（独立子项目跳转）。`
        : '继续探索记忆画廊。';
    }

    const pillsEl = el('relicPills');
    pillsEl.innerHTML = '';
    for (const ch of CHAPTERS) {
      const span = document.createElement('span');
      const collected = Boolean(state.restored[ch.id]);
      const placed = Boolean(state.placedRelics[ch.relicId]);
      span.className = 'relic-pill' + (placed ? ' placed' : collected ? ' collected' : '');
      span.textContent = placed
        ? `✓ ${ch.relicName}（已归位）`
        : collected
        ? `◆ 信物：${ch.relicName}`
        : `○ ${ch.roman} · ${ch.title}`;
      pillsEl.appendChild(span);
    }

    el('pauseSummary').innerHTML =
      `已修复画作：<strong>${count} / 3</strong>　·　` +
      `展台归位信物：<strong>${placedCount} / 3</strong><br>` +
      CHAPTERS.map(c => `${c.roman}. 《${c.title}》— ${state.restored[c.id] ? '已恢复清晰' : '噪点侵蚀中'}`).join('　|　');

    syncSpatialMission();
  }

  function refreshCoverCopy() {
    const count = getRestoredCount(state);
    if (fromChapter && CHAPTER_MAP[fromChapter]) {
      const ch = CHAPTER_MAP[fromChapter];
      el('coverLead').textContent = justRestored
        ? `你已从独立子项目《${ch.title}》弹回第404号档案馆，记忆信物「${ch.relicName}」已同步归档。回到展厅见证画作恢复吧。`
        : `已从独立子项目《${ch.title}》返回第404号档案馆。点击下方按钮继续在记忆画廊中漫游。`;
      el('enterBtn').textContent = '回到记忆画廊（桌面）';
      el('statusLine').textContent = `当前修复进度：${count} / 3` + (fromVR ? ' · 检测到您刚从 VR 模式返回，请直接点「继续 VR 头显模式」' : '');
    } else if (count > 0) {
      el('enterBtn').textContent = isAllRestored(state) ? '步入暖木美术馆' : '继续修复记忆';
      el('statusLine').textContent = `已检测到跨项目同步进度：${count} / 3 幅画作已修复`;
      el('resetCoverBtn').hidden = false;
    } else {
      el('enterBtn').textContent = '进入记忆画廊（桌面）';
      el('statusLine').textContent = '心电监护信号稳定 · 4 独立子项目架构已就绪';
    }
    el('enterBtn').disabled = false;
  }

  // ================= 碰撞与漫游 =================
  function canStand(x, z) {
    if (x < -4.85 || x > 4.85 || z < -4.85 || z > 4.85) return false;
    if (pedestalRise > 0.15) {
      if (x > -1.08 && x < 1.08 && z > -0.58 && z < 0.58) return false;
    }
    return true;
  }

  function movePlayer(dx, dz) {
    const startX = playerRig.position.x;
    const startZ = playerRig.position.z;
    const steps = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.06));
    for (let i = 0; i < steps; i++) {
      const nx = playerRig.position.x + dx / steps;
      const nz = playerRig.position.z + dz / steps;
      if (canStand(nx, playerRig.position.z)) playerRig.position.x = nx;
      if (canStand(playerRig.position.x, nz)) playerRig.position.z = nz;
    }
    const moved = Math.hypot(playerRig.position.x - startX, playerRig.position.z - startZ);
    if (moved > 0.0001) {
      audio.accumulateStep(moved, warmth > 0.5 ? 'wood' : 'stone');
    }
  }

  function walkDesktop(dt) {
    const turn = Number(keys.has('ArrowLeft')) - Number(keys.has('ArrowRight'));
    if (turn) camera.rotation.y += turn * 1.65 * dt;

    const forward = Number(keys.has('KeyW') || keys.has('ArrowUp')) - Number(keys.has('KeyS') || keys.has('ArrowDown'));
    const strafe = Number(keys.has('KeyD')) - Number(keys.has('KeyA'));
    if (!forward && !strafe) return;
    const speed = (keys.has('ShiftLeft') || keys.has('ShiftRight')) ? 3.5 : 2.15;
    const scale = (speed * dt) / Math.hypot(forward, strafe);
    const yaw = camera.rotation.y;
    const dx = (Math.cos(yaw) * strafe - Math.sin(yaw) * forward) * scale;
    const dz = (-Math.sin(yaw) * strafe - Math.cos(yaw) * forward) * scale;
    movePlayer(dx, dz);
  }

  // ================= 尾声叙事字幕（桌面 + 3D 空间 VR 同步） =================
  function startNarrative(lines, onDone) {
    epilogueNarrLines = [...lines];
    epilogueNarrDone = onDone || null;
    advanceNarrative();
  }

  function advanceNarrative(playSound = true) {
    if (!epilogueNarrLines.length) {
      el('narrativeBox').hidden = true;
      spatialUI.setDialogue({ visible: false });
      const done = epilogueNarrDone;
      epilogueNarrDone = null;
      done?.();
      return;
    }
    if (playSound) audio.playDialogueAdvance();
    const [speaker, text] = epilogueNarrLines.shift();
    el('narrSpeaker').textContent = speaker;
    el('narrText').textContent = text;
    el('narrativeBox').hidden = false;
    spatialUI.setDialogue({ visible: true, speaker, text, tip: '扣动扳机键 / 按 A 继续' });
  }

  // ================= 跨独立子项目入画跳转 =================
  function jumpToChapterDirectly(chapterId) {
    const dest = buildChapterJumpUrl(chapterId, state, {
      vr: xr.isPresenting(),
      config
    });
    xr.navigateSafely(dest);
  }

  function beginPortalToChapter(paintingObj, touchUv = new THREE.Vector2(0.5, 0.5)) {
    const ch = paintingObj.chapter;
    mode = 'portal';
    jumpWasInVR = xr.isPresenting();
    keys.clear();
    lookControls.reset();
    spatialUI.closeMenu();
    spatialUI.setFocus({});
    el('hud').hidden = true;

    paintingObj.shaderMat.uniforms.uTouchCenter.value.copy(touchUv);
    audio.playPortalTransition();
    xr.pulseHaptics('both', 0.65, 95);
    paintSwirl.activate(paintingObj.centerWorld, paintingObj.normal, ch.swirlColors);

    const wash = el('portalWash');
    const c0 = ch.swirlColors[0];
    const c1 = ch.swirlColors[1];
    wash.style.background = `radial-gradient(circle at 50% 50%, ${c0}cc 0%, ${c1}f4 68%, #0d1419 100%)`;
    wash.classList.remove('active');

    el('portalStage').textContent = `${ch.stageLabel} · 独立子项目`;
    el('portalName').textContent = `《${ch.title}》`;
    el('portalSub').textContent = state.restored[ch.id]
      ? '记忆画作正重新敞开，正在跳转至独立子项目重返此段往事…'
      : '手掌贴合噪点化开，正在跃迁至独立画作子项目…';
    el('portalTitle').classList.remove('active');

    const palm = el('palmRing');
    palm.style.animation = 'none';
    palm.offsetHeight;
    palm.style.animation = '';
    el('portalOverlay').hidden = false;

    const targetPos = paintingObj.centerWorld.clone().addScaledVector(paintingObj.normal, 0.72);
    portalState = {
      painting: paintingObj,
      chapter: ch,
      elapsed: 0,
      duration: 1.85,
      startRig: playerRig.position.clone(),
      targetRig: new THREE.Vector3(targetPos.x, 0, targetPos.z),
      startYaw: camera.rotation.y,
      startPitch: camera.rotation.x,
      targetYaw: Math.atan2(-(paintingObj.centerWorld.x - targetPos.x), -(paintingObj.centerWorld.z - targetPos.z))
    };
  }

  // ================= 信物放置与尾声真相显影 =================
  function placeRelicInSlot(slot) {
    if (state.placedRelics[slot.id]) return;
    state = markRelicPlaced(slot.id);
    slot.model.visible = true;
    slot.slotLight.intensity = 1.65;
    slot.beamMesh.visible = true;
    slot.beamIntensity = 0.42;

    const placedNow = getPlacedCount(state);
    audio.playRelicChime(placedNow - 1, slot.id);
    xr.pulseHaptics('both', 0.55, 70);
    refreshHUD();

    const slotNames = { key: '黄铜旧钥匙', musicbox: '卡带式八音盒机芯', ring: '素圈银戒指' };
    showToast(`已将「${slotNames[slot.id]}」放入中央展台凹槽（${placedNow}/3）`, 3.0);

    if (isAllRelicsPlaced(state)) {
      triggerEpilogueReveal();
    }
  }

  function triggerEpilogueReveal() {
    revealAnimating = true;
    audio.playRevealFlourish();
    showToast('三件记忆信物化作三束暖光，汇聚投射向正前方第四面主墙…', 4.5);

    setTimeout(() => {
      if (mode !== 'play') return;
      startNarrative(
        [
          ['第404号档案馆 · 真相显影', '三束暖光在原本空白的主墙上汇聚，老画家亲手绘制的妻子肖像缓缓浮现——阳光草地下的温柔侧影，题字写着：「致爱，于遗忘的尽头」。'],
          ['第404号档案馆 · 记忆闭环', '前三幅画——《阿尔勒的卧室》《戈尔康达》《夜游者》，正是老画家年轻时与妻子在美术馆约会看展时，曾并肩欣赏过的作品。'],
          ['第404号档案馆 · 记忆闭环', '即便疾病抹去了他的姓名、时间与绝大部分记忆，在他潜意识最深处构筑精神家园的蓝本，仍全部源于他们共同的艺术回忆与爱意。'],
          ['系统提示', '修复流程完毕，神经连接断开。可继续在暖木美术馆中自由欣赏。']
        ],
        () => {
          state.epilogueCompleted = true;
          saveState(state);
          refreshHUD();
          audio.playDisconnect();
          if (xr.isPresenting()) {
            showToast('尾声已达成！按 Y/B 键打开 VR 菜单可随时重置或重访任意画作。', 5.0);
          } else {
            mode = 'epilogueEnd';
            keys.clear();
            lookControls.reset();
            el('hud').hidden = true;
            el('epilogueEndModal').hidden = false;
            el('stayWarmBtn').focus();
          }
        }
      );
    }, 3400);
  }

  // ================= 瞄准与交互判定（桌面 + Meta Quest VR 统一） =================
  function evaluateFocus(customRay = null) {
    activeFocus = null;
    const hint = el('interactHint');
    const cross = el('crosshair');
    const guide = el('guideMarker');

    if (mode !== 'play' || !el('narrativeBox').hidden || spatialUI.isMenuOpen()) {
      hint.hidden = true;
      guide.hidden = true;
      cross.classList.remove('active');
      spatialUI.setFocus({});
      xr.highlightPrimaryRay(null, false);
      return;
    }

    if (customRay) {
      eyeWorld.copy(customRay.origin);
      dirWorld.copy(customRay.direction).normalize();
    } else {
      camera.getWorldPosition(eyeWorld);
      camera.getWorldDirection(dirWorld);
    }
    raycaster.set(eyeWorld, dirWorld);

    const paintingMeshes = env.paintings.map(p => p.canvasMesh);
    const hits = raycaster.intersectObjects(paintingMeshes, false);
    for (const p of env.paintings) p.hoverTarget = 0;

    if (hits.length > 0 && hits[0].distance <= 3.8) {
      const hit = hits[0];
      const paintingObj = env.paintings.find(p => p.canvasMesh === hit.object);
      if (paintingObj) {
        paintingObj.hoverTarget = 1;
        const ch = paintingObj.chapter;
        const restored = Boolean(state.restored[ch.id]);
        const label = restored
          ? `贴掌 / 扳机 · 重访子项目《${ch.title}》`
          : `贴掌 / 扳机 · 进入子项目《${ch.title}》`;
        activeFocus = {
          type: 'painting',
          painting: paintingObj,
          uv: hit.uv ? hit.uv.clone() : new THREE.Vector2(0.5, 0.5),
          worldPoint: hit.point.clone(),
          distance: hit.distance,
          label
        };
      }
    }

    if (!activeFocus && pedestalRise > 0.75 && isAllRestored(state) && !isAllRelicsPlaced(state)) {
      let bestSlot = null;
      let bestMiss = Infinity;
      let bestDist = Infinity;
      let bestPos = null;
      for (const slot of env.slots) {
        if (state.placedRelics[slot.id]) continue;
        slot.group.getWorldPosition(tmpVec);
        tmpVec.y += 0.05;
        const toSlot = tmpVec.clone().sub(eyeWorld);
        const dist = toSlot.length();
        const along = toSlot.dot(dirWorld);
        if (along <= 0 || dist > 3.0) continue;
        const miss = Math.sqrt(Math.max(0, dist * dist - along * along));
        if (miss < 0.40 && miss < bestMiss) {
          bestMiss = miss;
          bestDist = dist;
          bestSlot = slot;
          bestPos = tmpVec.clone();
        }
      }
      if (!bestSlot) {
        tmpVec.set(0, 1.04, 0);
        const toPed = tmpVec.clone().sub(eyeWorld);
        const dist = toPed.length();
        const along = toPed.dot(dirWorld);
        if (along > 0 && dist < 2.65) {
          const miss = Math.sqrt(Math.max(0, dist * dist - along * along));
          if (miss < 0.72) {
            bestSlot = env.slots.find(s => !state.placedRelics[s.id]) || null;
            bestDist = dist;
            bestPos = tmpVec.clone();
          }
        }
      }
      if (bestSlot) {
        activeFocus = {
          type: 'slot',
          slot: bestSlot,
          worldPoint: bestPos,
          distance: bestDist,
          label: bestSlot.label
        };
      }
    }

    const focusKey = activeFocus
      ? (activeFocus.type === 'painting' ? `p:${activeFocus.painting.chapter.id}` : `s:${activeFocus.slot.id}`)
      : null;
    if (focusKey && focusKey !== lastFocusKey) {
      audio.playFocusLock();
      xr.pulseHaptics('right', 0.16, 16);
    }
    lastFocusKey = focusKey;

    cross.classList.toggle('active', Boolean(activeFocus));
    hint.hidden = !activeFocus;

    let guideTarget = null;
    if (!activeFocus) {
      if (isAllRestored(state) && !isAllRelicsPlaced(state) && pedestalRise > 0.4) {
        guideTarget = new THREE.Vector3(0, 1.25, 0);
      } else if (!isAllRestored(state)) {
        const nextPainting = env.paintings.find(p => !state.restored[p.chapter.id]);
        if (nextPainting) {
          guideTarget = nextPainting.centerWorld.clone().addScaledVector(nextPainting.normal, 0.28);
        }
      }
    }

    if (activeFocus) {
      el('interactLabel').textContent = activeFocus.label;
      guide.hidden = true;
      xr.highlightPrimaryRay(activeFocus.distance, true);
      spatialUI.setFocus({ label: activeFocus.label, worldPoint: activeFocus.worldPoint });
    } else {
      xr.highlightPrimaryRay(null, false);
      spatialUI.setFocus({ guidePoint: guideTarget });
      if (guideTarget && !xr.isPresenting()) {
        projVec.copy(guideTarget).project(camera);
        const inView = projVec.z < 1 && Math.abs(projVec.x) < 0.94 && Math.abs(projVec.y) < 0.9;
        guide.hidden = !inView;
        if (inView) {
          guide.style.left = `${(projVec.x + 1) * 50}%`;
          guide.style.top = `${(1 - projVec.y) * 50}%`;
        }
      } else {
        guide.hidden = true;
      }
    }
  }

  function triggerInteract(customRay = null) {
    if (mode !== 'play') return;
    if (!el('narrativeBox').hidden) {
      advanceNarrative();
      return;
    }
    evaluateFocus(customRay);
    if (!activeFocus) return;

    if (activeFocus.type === 'painting') {
      beginPortalToChapter(activeFocus.painting, activeFocus.uv);
    } else if (activeFocus.type === 'slot') {
      placeRelicInSlot(activeFocus.slot);
    }
  }

  // ================= 3D 空间 VR 菜单配置 =================
  function rebuildVRMenu() {
    const prefs = xr.getPrefs();
    spatialUI.setMenuConfig({
      title: '第404号档案馆 · VR 主控菜单',
      subtitle: `已修复 ${getRestoredCount(state)}/3 幅画作 · 射线指向后扣扳机确认`,
      items: [
        { id: 'resume', label: '继续漫游画廊', variant: 'primary', onClick: () => spatialUI.closeMenu() },
        { id: 'ch1', label: '直达子项目 I · 《阿尔勒的卧室》', onClick: () => jumpToChapterDirectly('bedroom') },
        { id: 'ch2', label: '直达子项目 II · 《戈尔康达》', onClick: () => jumpToChapterDirectly('golconda') },
        { id: 'ch3', label: '直达子项目 III · 《夜游者》', onClick: () => jumpToChapterDirectly('nighthawks') },
        {
          id: 'turn',
          label: `转向模式：${prefs.turnMode === 'smooth' ? '平滑转向' : '分段 30°（防晕推荐）'}`,
          onClick: () => {
            const next = prefs.turnMode === 'smooth' ? 'snap' : 'smooth';
            xr.setTurnMode(next);
            state = updateVRPrefs({ turnMode: next });
            rebuildVRMenu();
          }
        },
        {
          id: 'vignette',
          label: `移动防晕护盾：${prefs.vignette ? '已开启' : '已关闭'}`,
          onClick: () => {
            const next = !prefs.vignette;
            xr.setVignetteEnabled(next);
            state = updateVRPrefs({ vignette: next });
            rebuildVRMenu();
          }
        },
        {
          id: 'mute',
          label: `展厅音效：${audio.muted ? '已静音' : '开启中'}`,
          onClick: () => {
            toggleMute();
            rebuildVRMenu();
          }
        },
        {
          id: 'epilogue',
          label: '集齐三信物 · 预览尾声暖木馆',
          onClick: () => {
            unlockAllForPreview();
            const reloadUrl = new URL('./index.html', window.location.href);
            if (xr.isPresenting()) reloadUrl.searchParams.set('vr', '1');
            xr.navigateSafely(reloadUrl.toString());
          }
        },
        {
          id: 'exitvr',
          label: xr.isPresenting() ? '退出 VR 头显模式' : '关闭 3D VR 界面预览',
          variant: 'danger',
          onClick: () => {
            spatialUI.closeMenu();
            if (xr.isPresenting()) xr.toggleVR();
            else xr.setSimPreview(false);
          }
        }
      ]
    });
  }

  // ================= WebXR 挂载 =================
  const xr = createXRRig({
    renderer,
    scene,
    playerRig,
    camera,
    spatialUI,
    floorY: 0,
    desktopEyeHeight: 1.62,
    moveSpeed: 2.05,
    sprintSpeed: 3.4,
    enableFlight: false,
    framebufferScaleFactor: 0.92,
    foveation: 0.75,
    vrPrefs: state.vrPrefs,
    onMoveDelta: (dx, dz) => movePlayer(dx, dz),
    onInteractRay: ray => triggerInteract(ray),
    onAdvanceDialogue: () => {
      if (!el('narrativeBox').hidden) advanceNarrative();
    },
    onMenuToggle: isOpen => {
      if (isOpen) rebuildVRMenu();
    },
    onSessionChange: presenting => {
      if (presenting) {
        enterPlayMode(true);
        rebuildVRMenu();
        showToast('已进入 Meta Quest VR 模式 · 按左手 Y 或右手 B 打开 3D 菜单', 4.5);
      } else {
        resize();
      }
    },
    onProximityTouch: handPos => {
      if (mode !== 'play' || xrProximityLock > 0 || !el('narrativeBox').hidden) return;
      // 1. 伸手直接贴合三幅画作入画
      for (const p of env.paintings) {
        if (handPos.distanceTo(p.centerWorld) < 0.58) {
          xrProximityLock = 2.6;
          beginPortalToChapter(p, new THREE.Vector2(0.5, 0.5));
          return;
        }
      }
      // 2. 尾声直接伸手放信物入展台凹槽
      if (pedestalRise > 0.75 && isAllRestored(state) && !isAllRelicsPlaced(state)) {
        for (const slot of env.slots) {
          if (state.placedRelics[slot.id]) continue;
          slot.group.getWorldPosition(tmpVec);
          if (handPos.distanceTo(tmpVec) < 0.34) {
            xrProximityLock = 0.8;
            placeRelicInSlot(slot);
            return;
          }
        }
      }
    }
  });

  xr.detectSupport().then(supported => {
    if (supported) {
      el('vrBtn').hidden = false;
      el('hudVrBtn').hidden = false;
      el('pauseVrBtn').hidden = false;
      if (fromVR) {
        el('vrBtn').textContent = '继续 VR 头显模式（推荐）';
        el('vrBtn').classList.remove('ghost');
        el('vrBtn').classList.add('primary');
        el('enterBtn').classList.remove('primary');
        el('enterBtn').classList.add('ghost');
      }
      el('xrNote').textContent = '✓ 已检测到 Meta Quest / WebXR 头显环境，点击「进入 VR 头显模式」即可启用双控制器与伸手贴掌入画。';
    } else {
      el('xrNote').textContent = '桌面浏览模式（在 Meta Quest 浏览器打开本地址即可自动解锁 VR 按钮；桌面端可按 V 键预览 3D 空间 VR HUD 与菜单）。';
    }
  });

  refreshHUD();
  refreshCoverCopy();
  updateAudioButtonLabels();
  rebuildVRMenu();
  probeSubprojects();

  // ================= 游玩 / 暂停 / 按钮事件 =================
  function enterPlayMode(fromXR = false) {
    const wasPaused = mode === 'pause';
    audio.unlock();
    if (wasPaused) audio.playPause(false);
    mode = 'play';
    el('cover').hidden = true;
    el('pauseModal').hidden = true;
    el('epilogueEndModal').hidden = true;
    el('hud').hidden = fromXR;
    canvas.focus();

    if (justRestored && CHAPTER_MAP[justRestored]) {
      const ch = CHAPTER_MAP[justRestored];
      audio.playPaintingRestored();
      showToast(`记忆信物「${ch.relicName}」已同步回收 · 《${ch.title}》噪点正在褪去…`, 4.2);
      if (isAllRestored(state) && !epilogueAwakenAnnounced) {
        epilogueAwakenAnnounced = true;
        setTimeout(() => {
          showToast('全部三幅画作已修复！冷白画廊正转为暖木美术馆，中央木质展台正在升起…', 5.2);
        }, 2600);
      }
    } else if (!state.visitedGallery) {
      state.visitedGallery = true;
      saveState(state);
      showToast(
        fromXR
          ? '左手摇杆漫游，右手摇杆转向，伸手贴合画作或激光扳机入画。'
          : 'WASD 移动，按住鼠标拖动环顾，走近画作按 E 入画；按 V 可预览 3D 空间 VR HUD。',
        5.0
      );
    }
  }

  function pauseGame() {
    if (mode !== 'play') return;
    if (xr.isPresenting()) {
      rebuildVRMenu();
      spatialUI.toggleMenu(renderer.xr.getCamera(camera));
      return;
    }
    audio.playPause(true);
    mode = 'pause';
    keys.clear();
    lookControls.reset();
    el('hud').hidden = true;
    el('pauseModal').hidden = false;
    refreshHUD();
    el('resumeBtn').focus();
  }

  function toggleMute() {
    audio.toggleMute();
    state.muted = audio.muted;
    saveState(state);
    updateAudioButtonLabels();
  }

  el('enterBtn').onclick = () => enterPlayMode(false);
  el('resumeBtn').onclick = () => enterPlayMode(false);
  el('muteBtn').onclick = toggleMute;
  el('pauseMuteBtn').onclick = toggleMute;
  el('vrBtn').onclick = () => xr.toggleVR();
  el('hudVrBtn').onclick = () => xr.toggleVR();
  el('pauseVrBtn').onclick = () => xr.toggleVR();
  el('simVrBtn')?.addEventListener('click', () => {
    enterPlayMode(false);
    const active = xr.toggleSimPreview();
    if (active) {
      rebuildVRMenu();
      showToast('已开启 3D 空间 VR HUD 预览（按 B 打开 3D VR 菜单，再次按 V 关闭）', 4.0);
    }
  });
  el('narrativeBox').onclick = () => advanceNarrative();

  el('jumpBedroomBtn').onclick = () => jumpToChapterDirectly('bedroom');
  el('jumpGolcondaBtn').onclick = () => jumpToChapterDirectly('golconda');
  el('jumpCafeBtn').onclick = () => jumpToChapterDirectly('nighthawks');
  el('previewEpilogueBtn').onclick = () => {
    unlockAllForPreview();
    location.assign('./index.html');
  };
  el('resetProgressBtn').onclick = () => {
    resetState();
    location.assign('./index.html');
  };
  el('resetCoverBtn').onclick = () => {
    resetState();
    location.assign('./index.html');
  };
  el('stayWarmBtn').onclick = () => enterPlayMode(false);
  el('restartAllBtn').onclick = () => {
    resetState();
    location.assign('./index.html');
  };

  const lookControls = createLookControls({
    canvas,
    camera,
    pitchLimit: 1.42,
    canLook: () => mode === 'play' && !xr.isPresenting(),
    onUserActivity: () => audio.unlock(),
    onClickInteract: () => {
      if (xr.isSimPreview() && spatialUI.isMenuOpen()) {
        const ray = {
          origin: camera.getWorldPosition(new THREE.Vector3()),
          direction: camera.getWorldDirection(new THREE.Vector3())
        };
        spatialUI.triggerMenuClick(ray);
        return;
      }
      triggerInteract();
    },
    onLockStateChange: isLocked => {
      const btn = el('lockModeBtn');
      if (btn) btn.textContent = isLocked ? '视角：锁定 (L)' : '视角：拖拽 (L)';
    },
    onFallbackNotice: msg => showToast(msg, 4.2)
  });

  el('lockModeBtn')?.addEventListener('click', () => {
    if (mode === 'play') lookControls.toggleLock();
  });

  document.addEventListener('keydown', event => {
    if (event.code === 'F2' && !event.repeat) {
      event.preventDefault();
      el('stats').hidden = !el('stats').hidden;
      return;
    }
    if (event.code === 'KeyM' && !event.repeat && mode !== 'cover') {
      toggleMute();
      return;
    }
    if (mode !== 'play') return;
    audio.unlock();
    keys.add(event.code);
    if (event.code.startsWith('Arrow')) event.preventDefault();
    if (event.repeat) return;
    if (event.code === 'KeyV') {
      const active = xr.toggleSimPreview();
      if (active) rebuildVRMenu();
      showToast(active ? '3D 空间 VR HUD 预览：开（按 B 打开 3D VR 菜单）' : '3D 空间 VR HUD 预览：关', 2.8);
      return;
    }
    if (event.code === 'KeyB' && xr.isSimPreview()) {
      rebuildVRMenu();
      spatialUI.toggleMenu(camera);
      return;
    }
    if (event.code === 'KeyL') {
      audio.playUiClick();
      lookControls.toggleLock();
      return;
    }
    if (event.code === 'Escape') pauseGame();
    if (event.code === 'KeyE') {
      if (xr.isSimPreview() && spatialUI.isMenuOpen()) {
        spatialUI.triggerMenuClick({
          origin: camera.getWorldPosition(new THREE.Vector3()),
          direction: camera.getWorldDirection(new THREE.Vector3())
        });
      } else {
        triggerInteract();
      }
    }
  });

  document.addEventListener('keyup', event => keys.delete(event.code));
  window.addEventListener('blur', () => { keys.clear(); lookControls.reset(); });

  // ================= 主渲染循环 =================
  let prevTime = 0;
  let fpsElapsed = 0;
  let fpsFrames = 0;

  renderer.setAnimationLoop(nowMs => {
    const rawDt = (nowMs - (prevTime || nowMs)) / 1000;
    const dt = clamp(rawDt, 0, 0.085);
    prevTime = nowMs;
    const timeSec = nowMs * 0.001;

    if (xrProximityLock > 0) xrProximityLock -= dt;

    for (const p of env.paintings) {
      const restored = Boolean(state.restored[p.chapter.id]);
      const targetRestore = restored ? 1 : 0;
      p.restoreVisual = THREE.MathUtils.damp(p.restoreVisual, targetRestore, 1.15, dt);
      p.hoverVisual = THREE.MathUtils.damp(p.hoverVisual, p.hoverTarget || 0, 6.0, dt);
      if (mode !== 'portal') {
        p.touchVisual = THREE.MathUtils.damp(p.touchVisual, 0, 3.2, dt);
      }
      p.shaderMat.uniforms.uTime.value = timeSec;
      p.shaderMat.uniforms.uRestore.value = p.restoreVisual;
      p.shaderMat.uniforms.uHover.value = p.hoverVisual;
      p.shaderMat.uniforms.uTouch.value = p.touchVisual;
    }

    const targetWarmth = isAllRestored(state) ? 1 : 0;
    warmth = THREE.MathUtils.damp(warmth, targetWarmth, 0.52, dt);
    env.applyWarmth(warmth, timeSec, state);

    if (warmth > 0.45 && !document.body.classList.contains('warm')) {
      document.body.classList.add('warm');
      const metaTheme = document.querySelector('meta[name="theme-color"]');
      if (metaTheme) metaTheme.setAttribute('content', '#f2e4cc');
    } else if (warmth < 0.2 && document.body.classList.contains('warm')) {
      document.body.classList.remove('warm');
    }

    const targetPedestal = isAllRestored(state) ? 1 : 0;
    if (targetPedestal === 1 && !pedestalSoundPlayed && mode === 'play') {
      pedestalSoundPlayed = true;
      audio.playPedestalRise();
    }
    pedestalRise = THREE.MathUtils.damp(pedestalRise, targetPedestal, 0.72, dt);
    env.pedestalRoot.position.y = THREE.MathUtils.lerp(-1.25, 0, pedestalRise);

    const allPlaced = isAllRelicsPlaced(state);
    for (let i = 0; i < env.slots.length; i++) {
      const slot = env.slots[i];
      const placed = Boolean(state.placedRelics[slot.id]);
      slot.ringMat.opacity = placed
        ? 0.92
        : (0.28 + 0.35 * Math.sin(timeSec * 3.2 + i * 1.1)) * pedestalRise;

      if (placed) {
        slot.model.rotation.y = timeSec * 0.65 + i * 1.2;
        slot.model.position.y = 0.042 + Math.sin(timeSec * 2.2 + i) * 0.008;
        const targetBeam = allPlaced ? 1.0 : 0.35;
        slot.beamIntensity = THREE.MathUtils.damp(slot.beamIntensity, targetBeam, 1.35, dt);
        slot.beamMat.uniforms.uIntensity.value = slot.beamIntensity;
        slot.beamMat.uniforms.uTime.value = timeSec;
      }
    }

    if (allPlaced || revealAnimating || state.epilogueCompleted) {
      portraitReveal = THREE.MathUtils.damp(portraitReveal, 1, 0.55, dt);
      env.portraitMat.uniforms.uReveal.value = portraitReveal;
      env.portraitMat.uniforms.uTime.value = timeSec;
      env.portraitFrameMat.opacity = clamp((portraitReveal - 0.15) / 0.85, 0, 1);
      env.portraitSpot.intensity = portraitReveal * 5.2;
      if (portraitReveal > 0.62) {
        inscriptionFade = THREE.MathUtils.damp(inscriptionFade, 1, 0.95, dt);
        env.inscriptionMat.opacity = inscriptionFade;
      }
    }

    let staticProx = 0;
    if (mode === 'play') {
      const headCam = xr.isPresenting() ? renderer.xr.getCamera(camera) : camera;
      headCam.getWorldPosition(eyeWorld);
      for (const p of env.paintings) {
        const corruption = 1 - p.restoreVisual;
        if (corruption <= 0.05) continue;
        const dist = eyeWorld.distanceTo(p.centerWorld);
        if (dist < 3.6) {
          staticProx = Math.max(staticProx, (1 - dist / 3.6) * corruption);
        }
      }
    }
    audio.setStaticProximity(staticProx);
    audio.setProgress(getRestoredCount(state), warmth);
    audio.update(dt);

    if (mode === 'play') {
      const xrRay = xr.update(dt, timeSec);
      if (!xr.isPresenting() && el('narrativeBox').hidden && !spatialUI.isMenuOpen()) {
        walkDesktop(dt);
      }
      camera.updateMatrixWorld();
      evaluateFocus(xrRay);
    } else if (mode === 'portal' && portalState) {
      portalState.elapsed += dt;
      const p = clamp(portalState.elapsed / portalState.duration, 0, 1);
      const eased = p * p * (3 - 2 * p);

      portalState.painting.touchVisual = clamp(p * 1.45, 0, 1);
      portalState.painting.shaderMat.uniforms.uTouch.value = portalState.painting.touchVisual;

      if (!xr.isPresenting()) {
        playerRig.position.lerpVectors(portalState.startRig, portalState.targetRig, eased * 0.65);
        let dyaw = portalState.targetYaw - portalState.startYaw;
        while (dyaw > Math.PI) dyaw -= Math.PI * 2;
        while (dyaw < -Math.PI) dyaw += Math.PI * 2;
        camera.rotation.y = portalState.startYaw + dyaw * Math.min(1, eased * 1.6);
        camera.rotation.x = THREE.MathUtils.lerp(portalState.startPitch, 0.04, Math.min(1, eased * 1.5));
      }

      const headCam = xr.isPresenting() ? renderer.xr.getCamera(camera) : camera;
      headCam.getWorldPosition(eyeWorld);
      paintSwirl.update(p, eyeWorld);

      // 3D VR 转场穹顶渐显，防止头显硬切
      spatialUI.setTransition(
        clamp((p - 0.25) / 0.7, 0, 1),
        portalState.chapter.swirlColors[0],
        portalState.chapter.swirlColors[1]
      );
      spatialUI.update(dt, headCam, timeSec);

      if (p > 0.34) el('portalWash').classList.add('active');
      if (p > 0.45) el('portalTitle').classList.add('active');

      if (p >= 1) {
        const dest = buildChapterJumpUrl(portalState.chapter.id, state, {
          vr: jumpWasInVR,
          config
        });
        portalState = null;
        xr.navigateSafely(dest);
        return;
      }
    }

    if (toastTimer > 0) {
      toastTimer -= dt;
      if (toastTimer <= 0) el('toast').hidden = true;
    }

    renderer.render(scene, camera);

    fpsElapsed += rawDt;
    fpsFrames++;
    if (fpsElapsed >= 0.8) {
      if (!el('stats').hidden) {
        const fps = Math.round(fpsFrames / fpsElapsed);
        el('stats').textContent =
          `FPS ${fps} · Warmth ${(warmth * 100).toFixed(0)}% · ${xr.isPresenting() ? 'VR' : 'Desktop'}\n` +
          `Pos ${playerRig.position.x.toFixed(2)}, ${playerRig.position.z.toFixed(2)}`;
      }
      fpsElapsed = 0;
      fpsFrames = 0;
    }
  });

  return { scene, renderer, camera, playerRig, xr };
}
