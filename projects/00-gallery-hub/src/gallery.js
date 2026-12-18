import * as THREE from 'three';
import {
  CHAPTERS,
  CHAPTER_MAP,
  getChapterPrerequisite,
  isChapterUnlocked,
  getNextPlayableChapter,
  getChapterLockReason,
  loadProjectConfig,
  bootstrapArchiveContext,
  loadState,
  saveState,
  resetState,
  markRelicPlaced,
  updateVRPrefs,
  getRestoredCount,
  isAllRestored,
  getPlacedCount,
  isAllRelicsPlaced,
  unlockAllForPreview,
  buildChapterJumpUrl,
  buildChapterModuleUrl,
  resolveChapterOrigin,
  isStaticPathHosting
} from '../vendor/vr-kit/archiveState.js?v=20261218-mobile';
import { buildGalleryEnvironment, drawPlaque, drawInscription } from './architecture.js?v=20261201-2048';
import { createPaintSwirlSystem } from './shaders.js?v=20261201-2048';
import { GalleryAudio } from './audio.js?v=20261201-2048';
import { PROLOGUE_COPY, createPrologueScene } from './prologue.js?v=20261201-2048';
import { createEndingScene } from './ending.js?v=20261201-2048';
import { bindButtonClicks } from '../vendor/vr-kit/sfx.js';
import { createXRRig } from '../vendor/vr-kit/xrRig.js';
import { createSpatialVRUI } from '../vendor/vr-kit/spatialUi.js';
import { createLookControls } from '../vendor/vr-kit/lookControls.js?v=20261218-mobile';
import { createMobileControls } from '../vendor/vr-kit/mobileControls.js?v=20261218-mobile';

const el = id => document.getElementById(id);
const clamp = THREE.MathUtils.clamp;

export async function startGallery() {
  const config = await loadProjectConfig();
  const ctx = bootstrapArchiveContext({ isHub: true, config });
  let state = ctx.state;
  let { fromChapter, justRestored } = ctx;
  const { fromVR, autoPlay } = ctx;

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

  const shouldSkipPrologue = Boolean(fromChapter || autoPlay);
  const galleryScene = new THREE.Scene();
  const prologue = createPrologueScene({
    onStartRepair: () => beginWhiteGalleryFromPrologue(true)
  });
  const ending = createEndingScene({
    onRestart: () => exitEndingToStartPage()
  });
  let activeScene = shouldSkipPrologue ? galleryScene : prologue.scene;

  const playerRig = new THREE.Group();
  activeScene.add(playerRig);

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

  el('statusLine').textContent = '正在准备白色展厅…';
  const textureLoader = new THREE.TextureLoader();
  const env = await buildGalleryEnvironment(galleryScene, textureLoader);
  const paintSwirl = createPaintSwirlSystem(galleryScene);
  const audio = new GalleryAudio();
  audio.setMuted(Boolean(state.muted), false);
  bindButtonClicks(audio);

  const mobileControls = createMobileControls({
    theme: 'light',
    enableFlight: false,
    onInteract: () => {
      audio.unlock();
      triggerInteract();
    },
    onUserActivity: () => audio.unlock()
  });

  const spatialUI = createSpatialVRUI({ scene: activeScene, theme: 'light' });
  if (!shouldSkipPrologue) {
    spatialUI.setMissionVisible(false);
    document.body.classList.add('prologue-black');
  } else {
    document.body.classList.remove('prologue-black');
  }

  // 初始化各画作修复视觉态
  function refreshAllPlaques() {
    for (const p of env.paintings) {
      const isRestored = Boolean(state.restored[p.chapter.id]);
      const unlocked = isChapterUnlocked(state, p.chapter.id);
      const prereq = getChapterPrerequisite(p.chapter.id);
      drawPlaque(p.plaqueData.ctx, p.chapter, isRestored, warmth, unlocked, prereq);
      p.plaqueData.tex.needsUpdate = true;
    }
  }

  let warmth = isAllRestored(state) && !justRestored ? 1 : 0;
  let pedestalRise = isAllRestored(state) && !justRestored ? 1 : 0;
  let portraitReveal = state.epilogueCompleted ? 1 : 0;
  let inscriptionFade = state.epilogueCompleted ? 1 : 0;

  for (const p of env.paintings) {
    const isRestored = Boolean(state.restored[p.chapter.id]);
    p.restoreVisual = isRestored && p.chapter.id !== justRestored ? 1 : 0;
    p.shaderMat.uniforms.uRestore.value = p.restoreVisual;
  }
  refreshAllPlaques();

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
  env.portraitPlaqueMat.opacity = portraitReveal;
  env.portraitPlaqueMesh.visible = portraitReveal > 0.005;
  env.inscriptionMat.opacity = inscriptionFade;
  env.portraitSpot.intensity = portraitReveal * 5.2;

  if (warmth > 0.5 && shouldSkipPrologue) {
    document.body.classList.add('warm');
  }

  function getEntryPose(chapterId = '') {
    let rigPos = [0.6, 0, 1.15];
    let lookTarget = [-5.64, 1.92, 0];

    if (chapterId === 'bedroom') {
      rigPos = [-2.55, 0, 0];
      lookTarget = [-5.64, 1.96, 0];
    } else if (chapterId === 'golconda') {
      rigPos = [0, 0, 2.55];
      lookTarget = [0, 1.96, 5.64];
    } else if (chapterId === 'nighthawks') {
      rigPos = [2.55, 0, 0];
      lookTarget = [5.64, 1.96, 0];
    } else if (isAllRestored(state)) {
      rigPos = [0, 0, 3.65];
      lookTarget = [0, 1.75, -5.64];
    }

    const dx = lookTarget[0] - rigPos[0];
    const dy = lookTarget[1] - 1.62;
    const dz = lookTarget[2] - rigPos[2];
    const yaw = Math.atan2(-dx, -dz);
    const pitch = clamp(Math.atan2(dy, Math.hypot(dx, dz)), -1.1, 1.1);
    return { rigPos, yaw, pitch };
  }

  function placePlayerForEntry(chapterId = fromChapter) {
    const { rigPos, yaw, pitch } = getEntryPose(chapterId);
    playerRig.position.set(...rigPos);
    playerRig.rotation.set(0, 0, 0);
    camera.rotation.y = yaw;
    camera.rotation.x = pitch;
  }
  if (shouldSkipPrologue) {
    placePlayerForEntry(fromChapter);
  } else {
    playerRig.position.set(0, 0, 0);
    playerRig.rotation.set(0, 0, 0);
    camera.rotation.set(0, 0, 0);
  }

  // ================= 状态变量 =================
  let mode = shouldSkipPrologue ? 'cover' : 'prologue'; // prologue | cover | play | pause | portal | loadingChapter | subproject | epilogueEnd
  let toastTimer = 0;
  let activeFocus = null;
  let portalState = null;
  let mountedChapter = null; // { chapterId, instance }
  let fadeOpenAlpha = 0;
  let fadeColorA = '#e6b85c';
  let fadeColorB = '#182430';
  let revealAnimating = false;
  let epilogueRevealTimer = null;
  let endingReadyTimer = null;
  let inscriptionHover = false;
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

  // ================= 独立子项目健康探活 =================
  async function probeSubprojects() {
    const bar = el('subprojectStatus');
    if (!bar) return;
    bar.innerHTML = '';
    const staticMode = isStaticPathHosting();
    for (const ch of CHAPTERS) {
      const baseUrl = resolveChapterOrigin(ch.id, config);
      const parsed = new URL(baseUrl);
      const tag = staticMode ? '在线场景' : `:${parsed.port}`;
      const badge = document.createElement('a');
      const unlocked = isChapterUnlocked(state, ch.id);
      badge.className = 'sp-badge checking';
      badge.href = unlocked ? buildChapterJumpUrl(ch.id, state, { vr: false, autoplay: true, config }) : '#';
      badge.textContent = `${ch.roman} · ${ch.title} (${tag}) 检测中…`;
      if (!unlocked) {
        badge.addEventListener('click', ev => {
          ev.preventDefault();
          audio.playLocked();
          el('statusLine').textContent = getChapterLockReason(state, ch.id);
        });
      }
      bar.appendChild(badge);

      const probeUrl = staticMode
        ? new URL('./project.config.json', baseUrl).toString()
        : new URL('/health', baseUrl).toString();

      fetch(probeUrl, { mode: 'cors', cache: 'no-store' })
        .then(r => (r.ok ? r.json() : Promise.reject()))
        .then(() => {
          badge.className = 'sp-badge online';
          badge.textContent = unlocked
            ? `● ${ch.roman} · ${ch.title} (${staticMode ? '已解锁' : `:${parsed.port} 在线`})`
            : `🔒 ${ch.roman} · ${ch.title} (需按顺序解锁)`;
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

  function notifyChapterLocked(chapterId) {
    audio.playLocked();
    xr.pulseHaptics('both', 0.22, 42);
    showToast(getChapterLockReason(state, chapterId), 3.8);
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
      mission = '妻子动态肖像已显影，点击照片下方文字可再次进入「修复完成」尾声。';
    } else if (allPlaced) {
      title = '尾声 · 真相显影';
      mission = '抬头欣赏第四面主墙妻子肖像，点击照片下方文字完成修复流程。';
    } else if (allRestored) {
      title = '尾声 · 温暖木质美术馆';
      mission = `三幅画作已修复锁定。走近中央木质展台，放入三件记忆信物（${placedCount}/3）。`;
    } else {
      const nextCh = getNextPlayableChapter(state);
      mission = nextCh
        ? `请按顺序修复：走近或指向《${nextCh.title}》，伸手贴掌或扣动扳机进入。`
        : '继续探索记忆画廊。';
    }

    const sub = CHAPTERS.map(c => {
      const placed = state.placedRelics[c.relicId];
      const collected = state.restored[c.id];
      const unlocked = isChapterUnlocked(state, c.id);
      return placed
        ? `✓${c.relicName}`
        : collected
        ? `◆${c.relicName}`
        : unlocked
        ? `▶${c.title}`
        : `🔒${c.title}`;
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
      el('missionText').textContent = '妻子动态肖像已显影，点击照片下方文字进入「修复完成」尾声。';
    } else if (allPlaced) {
      el('phaseTag').textContent = '尾声 · 真相显影';
      el('missionText').textContent = '抬头欣赏第四面主墙妻子肖像，点击照片下方文字完成修复流程。';
    } else if (allRestored) {
      el('phaseTag').textContent = '尾声 · 温暖木质美术馆';
      el('missionText').textContent = `三幅画作已锁定防误触。走近中央木质展台，将三件记忆信物依次放入凹槽（${placedCount}/3）。`;
    } else {
      el('phaseTag').textContent = `冷白画廊 · 已修复 ${count}/3 幅记忆`;
      const nextCh = getNextPlayableChapter(state);
      el('missionText').textContent = nextCh
        ? `请按顺序修复：点击或走近《${nextCh.title}》入画（${nextCh.roman}/III）。`
        : '继续探索记忆画廊。';
    }

    const pillsEl = el('relicPills');
    pillsEl.innerHTML = '';
    for (const ch of CHAPTERS) {
      const span = document.createElement('span');
      const collected = Boolean(state.restored[ch.id]);
      const placed = Boolean(state.placedRelics[ch.relicId]);
      const unlocked = isChapterUnlocked(state, ch.id);
      span.className = 'relic-pill' + (placed ? ' placed' : collected ? ' collected' : '');
      span.textContent = placed
        ? `✓ ${ch.relicName}（已归位）`
        : collected
        ? `◆ 信物：${ch.relicName}`
        : unlocked
        ? `▶ ${ch.roman} · ${ch.title}（可进入）`
        : `🔒 ${ch.roman} · ${ch.title}（未解锁）`;
      pillsEl.appendChild(span);
    }

    el('pauseSummary').innerHTML =
      `已修复画作：<strong>${count} / 3</strong>　·　` +
      `展台归位信物：<strong>${placedCount} / 3</strong><br>` +
      CHAPTERS.map(c => {
        const status = state.restored[c.id]
          ? '已恢复清晰'
          : isChapterUnlocked(state, c.id)
          ? '当前可进入'
          : '未解锁';
        return `${c.roman}. 《${c.title}》— ${status}`;
      }).join('　|　');

    const pauseBtnMap = [
      ['jumpBedroomBtn', 'bedroom'],
      ['jumpGolcondaBtn', 'golconda'],
      ['jumpCafeBtn', 'nighthawks']
    ];
    for (const [btnId, chapterId] of pauseBtnMap) {
      const btn = el(btnId);
      const ch = CHAPTER_MAP[chapterId];
      if (!btn || !ch) continue;
      const unlocked = isChapterUnlocked(state, chapterId);
      const restored = Boolean(state.restored[chapterId]);
      btn.classList.toggle('locked', !unlocked);
      btn.textContent = unlocked
        ? `${ch.roman} · 《${ch.title}》（当前可进入）`
        : allRestored
        ? `🔒 ${ch.roman} · 《${ch.title}》（暖木展厅已锁定）`
        : restored
        ? `🔒 ${ch.roman} · 《${ch.title}》（已修复锁定）`
        : `🔒 ${ch.roman} · 《${ch.title}》（未解锁）`;
    }

    syncSpatialMission();
  }

  function refreshCoverCopy() {
    const count = getRestoredCount(state);
    if (fromChapter && CHAPTER_MAP[fromChapter]) {
      const ch = CHAPTER_MAP[fromChapter];
      if (el('coverRole')) el('coverRole').hidden = true;
      el('coverLead').textContent = justRestored
        ? `你已从《${ch.title}》返回第404号档案馆，记忆信物「${ch.relicName}」已同步归档。`
        : `已从《${ch.title}》返回第404号档案馆。`;
      el('enterBtn').textContent = '回到记忆画廊（桌面）';
      el('statusLine').textContent = `当前修复进度：${count} / 3`;
    } else {
      if (el('coverTitle')) el('coverTitle').textContent = PROLOGUE_COPY.title;
      if (el('coverRole')) {
        el('coverRole').hidden = false;
        el('coverRole').textContent = PROLOGUE_COPY.role;
      }
      el('coverLead').textContent = PROLOGUE_COPY.story;
      el('enterBtn').textContent = PROLOGUE_COPY.button;
      if (count > 0) {
        el('statusLine').textContent = `已检测到历史修复进度：${count} / 3 幅画作已修复`;
        el('resetCoverBtn').hidden = false;
      } else {
        el('statusLine').textContent = '';
        el('resetCoverBtn').hidden = true;
      }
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

    const joy = mobileControls.getMove();
    const forward = clamp(
      Number(keys.has('KeyW') || keys.has('ArrowUp')) - Number(keys.has('KeyS') || keys.has('ArrowDown')) + joy.y,
      -1,
      1
    );
    const strafe = clamp(Number(keys.has('KeyD')) - Number(keys.has('KeyA')) + joy.x, -1, 1);
    const mag = Math.hypot(forward, strafe);
    if (mag < 0.001) return;
    const speed = (keys.has('ShiftLeft') || keys.has('ShiftRight')) ? 3.5 : 2.15;
    const scale = (speed * dt * Math.min(1, mag)) / mag;
    const yaw = camera.rotation.y;
    const dx = (Math.cos(yaw) * strafe - Math.sin(yaw) * forward) * scale;
    const dz = (-Math.sin(yaw) * strafe - Math.cos(yaw) * forward) * scale;
    movePlayer(dx, dz);
  }

  // ================= 尾声叙事字幕 =================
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

  // ================= ★ 全黑开场序幕 & VR 内无缝热挂载独立子项目 =================
  function applyPrologueXRProfile() {
    xr.setProfile({
      floorY: 0,
      desktopEyeHeight: 1.62,
      moveSpeed: 0,
      sprintSpeed: 0,
      enableFlight: false,
      allowTurn: false,
      allowMenu: false,
      onMoveDelta: null,
      onFlyDelta: null,
      onInteractRay: ray => {
        if (mode === 'prologue') {
          prologue.handleRaySelect(ray);
        }
      },
      onAdvanceDialogue: () => {
        if (mode === 'prologue') {
          beginWhiteGalleryFromPrologue(true);
        }
      },
      onMenuToggle: null,
      onProximityTouch: null
    });
  }

  function applyGalleryXRProfile() {
    xr.setProfile({
      floorY: 0,
      desktopEyeHeight: 1.62,
      moveSpeed: 2.05,
      sprintSpeed: 3.4,
      enableFlight: false,
      allowTurn: true,
      allowMenu: true,
      onMoveDelta: (dx, dz) => {
        if (mode === 'play') movePlayer(dx, dz);
      },
      onFlyDelta: null,
      onInteractRay: ray => {
        if (mode === 'play') triggerInteract(ray);
      },
      onAdvanceDialogue: () => {
        if (mode === 'play' && !el('narrativeBox').hidden) advanceNarrative();
      },
      onMenuToggle: isOpen => {
        if (isOpen) rebuildVRMenu();
      },
      onProximityTouch: handPos => {
        if (mode !== 'play' || xrProximityLock > 0 || !el('narrativeBox').hidden) return;
        for (const p of env.paintings) {
          if (handPos.distanceTo(p.centerWorld) < 0.58) {
            if (!isChapterUnlocked(state, p.chapter.id)) {
              xrProximityLock = 1.6;
              notifyChapterLocked(p.chapter.id);
              return;
            }
            xrProximityLock = 2.6;
            beginPortalToChapter(p, new THREE.Vector2(0.5, 0.5));
            return;
          }
        }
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
        if (inscriptionFade > 0.45 && handPos.distanceTo(env.inscriptionWorldCenter) < 0.72) {
          xrProximityLock = 1.6;
          enterEndingBlackScene();
          return;
        }
      }
    });
  }

  function applyEndingXRProfile() {
    xr.setProfile({
      floorY: 0,
      desktopEyeHeight: 1.62,
      moveSpeed: 0,
      sprintSpeed: 0,
      enableFlight: false,
      allowTurn: false,
      allowMenu: true,
      onMoveDelta: null,
      onFlyDelta: null,
      onInteractRay: ray => {
        if (mode === 'ending') {
          ending.handleRaySelect(ray);
        }
      },
      onAdvanceDialogue: null,
      onMenuToggle: isOpen => {
        if (isOpen) rebuildVRMenu();
      },
      onProximityTouch: null
    });
  }

  function enterEndingBlackScene() {
    if (mode === 'ending') return;
    if (epilogueRevealTimer) {
      clearTimeout(epilogueRevealTimer);
      epilogueRevealTimer = null;
    }
    if (endingReadyTimer) {
      clearTimeout(endingReadyTimer);
      endingReadyTimer = null;
    }

    state.epilogueCompleted = true;
    saveState(state);

    mode = 'ending';
    keys.clear();
    lookControls.reset();
    epilogueNarrLines = [];
    epilogueNarrDone = null;
    if (inscriptionHover) {
      inscriptionHover = false;
      drawInscription(env.inscriptionData.ctx, false);
      env.inscriptionData.tex.needsUpdate = true;
    }

    el('narrativeBox').hidden = true;
    el('pauseModal').hidden = true;
    el('epilogueEndModal').hidden = true;
    el('hud').hidden = true;
    el('interactHint').hidden = true;
    el('guideMarker').hidden = true;
    spatialUI.closeMenu();
    spatialUI.setFocus({});
    spatialUI.setDialogue({ visible: false });
    spatialUI.setMissionVisible(false);

    // 淡出暖木展厅背景钢琴声，静默切换至全黑「修复完成」场景（保留原画面不变，不播放提示音）
    paintSwirl.hide();
    audio.stopVoice();
    audio.setAmbientSilence(true);

    ending.scene.add(playerRig);
    spatialUI.attachToScene(ending.scene);
    activeScene = ending.scene;
    ending.activate();

    const inVR = xr.isPresenting();
    if (inVR) {
      ending.setPanelVisible(true);
      xr.recenterRig([0, 0, 0], 0);
      playerRig.updateMatrixWorld(true);
      renderer.xr.updateCamera?.(camera);
      camera.updateMatrixWorld(true);
      applyEndingXRProfile();
      xr.pulseHaptics('both', 0.35, 55);
      fadeColorA = '#000000';
      fadeColorB = '#000000';
      fadeOpenAlpha = 0.8;
      spatialUI.setTransition(fadeOpenAlpha, fadeColorA, fadeColorB);
      el('endingOverlay').hidden = true;
      el('endingOverlay').classList.remove('visible');
    } else {
      ending.setPanelVisible(false);
      applyEndingXRProfile();
      const overlay = el('endingOverlay');
      const actions = el('endingActions');
      actions.classList.remove('ready');
      overlay.hidden = false;
      overlay.classList.remove('visible');
      requestAnimationFrame(() => overlay.classList.add('visible'));
      endingReadyTimer = setTimeout(() => {
        endingReadyTimer = null;
        if (mode === 'ending') actions.classList.add('ready');
      }, 3200);
    }

    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) metaTheme.setAttribute('content', '#000000');

    rebuildVRMenu();
  }

  async function mountChapterInActiveVR(chapterId) {
    const ch = CHAPTER_MAP[chapterId];
    if (!ch) return;
    mode = 'loadingChapter';
    paintSwirl.hide();
    spatialUI.closeMenu();
    spatialUI.setFocus({});
    spatialUI.setDialogue({ visible: false });
    fadeColorA = ch.swirlColors[0];
    fadeColorB = ch.swirlColors[1];
    spatialUI.setTransition(1, fadeColorA, fadeColorB);
    spatialUI.setLoadingBanner({
      visible: true,
      stage: ch.stageLabel,
      title: `《${ch.title}》`,
      subtitle: '正在载入记忆画作场景，请保持佩戴头显…'
    });

    // 暂停主展厅背景音
    audio.setSuspended(true);

    // 若当前已有挂载的子项目，先彻底释放其 3DGS 显存与音频
    if (mountedChapter) {
      try { mountedChapter.instance.dispose(); } catch {}
      mountedChapter = null;
    }

    try {
      const modUrl = buildChapterModuleUrl(chapterId, config);
      const subMod = await import(modUrl);
      if (typeof subMod.mountInVRHost !== 'function') {
        throw new Error('子项目未导出 mountInVRHost 接口');
      }

      // 切换为 3DGS 原生色调配置以完全还原画质与性能
      renderer.shadowMap.enabled = false;
      renderer.toneMapping = THREE.NoToneMapping;

      const instance = await subMod.mountInVRHost({
        renderer,
        playerRig,
        camera,
        xr,
        spatialUI,
        state,
        onProgress: msg => {
          spatialUI.setLoadingBanner({
            visible: true,
            stage: ch.stageLabel,
            title: `《${ch.title}》`,
            subtitle: msg
          });
        },
        onStateUpdate: next => {
          state = next;
          saveState(state);
        },
        onReturn: opts => returnFromMountedChapter(opts)
      });

      mountedChapter = { chapterId, instance };
      activeScene = instance.scene;
      instance.activate();
      mode = 'subproject';
      spatialUI.setLoadingBanner({ visible: false });
      fadeOpenAlpha = 1;
      el('portalOverlay').hidden = true;
    } catch (err) {
      console.warn('VR 内热挂载独立子项目失败，自动回退至同源/跨端口直跳:', err);
      spatialUI.setLoadingBanner({ visible: false });
      audio.setSuspended(false);
      renderer.shadowMap.enabled = true;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      const dest = buildChapterJumpUrl(chapterId, state, { vr: true, autoplay: true, config });
      xr.navigateSafely(dest, { preserveSession: true });
    }
  }

  function returnFromMountedChapter({ fromChapter: chapterId = '', justRestored: restoredNow = false } = {}) {
    const ch = CHAPTER_MAP[chapterId];
    fadeColorA = ch?.swirlColors?.[0] || '#e6b85c';
    fadeColorB = ch?.swirlColors?.[1] || '#182430';
    spatialUI.setTransition(1, fadeColorA, fadeColorB);
    spatialUI.setLoadingBanner({ visible: false });

    // 彻底释放刚离开的画作子项目的 3DGS 显存、SparkRenderer 与音频
    if (mountedChapter) {
      try { mountedChapter.instance.dispose(); } catch {}
      mountedChapter = null;
    }

    // 恢复主展厅渲染器设置、场景、玩家 Rig 与空间 UI（同时隐藏入画彩云粒子，避免残留在展厅中）
    paintSwirl.hide();
    renderer.shadowMap.enabled = true;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.04;

    galleryScene.add(playerRig);
    spatialUI.attachToScene(galleryScene);
    spatialUI.setTheme('light');
    spatialUI.setMissionVisible(true);
    activeScene = galleryScene;

    state = loadState();
    const { rigPos, yaw, pitch } = getEntryPose(chapterId);
    xr.recenterRig(rigPos, yaw);
    if (!xr.isPresenting()) camera.rotation.x = pitch;

    applyGalleryXRProfile();
    audio.setMuted(Boolean(state.muted), false);
    audio.setSuspended(false);
    audio.unlock();

    // 刷新画作牌匾与修复动画（如果是刚通关返回，从 0 渐变到 1 让玩家在 VR 里亲眼见证噪点化开！）
    for (const p of env.paintings) {
      p.touchVisual = 0;
      p.shaderMat.uniforms.uTouch.value = 0;
      if (restoredNow && p.chapter.id === chapterId) {
        p.restoreVisual = 0;
        p.shaderMat.uniforms.uRestore.value = 0;
      }
    }
    refreshAllPlaques();

    mode = 'play';
    xrProximityLock = 2.0;
    fadeOpenAlpha = 1;
    el('portalOverlay').hidden = true;
    el('hud').hidden = xr.isPresenting();
    refreshHUD();
    rebuildVRMenu();

    if (restoredNow && ch) {
      audio.playPaintingRestored();
      const nextCh = getNextPlayableChapter(state);
      showToast(
        nextCh
          ? `《${ch.title}》已修复！信物「${ch.relicName}」已回收，下一幅《${nextCh.title}》已解锁，请走近点击进入。`
          : `记忆信物「${ch.relicName}」已回收 · 《${ch.title}》噪点正在褪去…`,
        5.0
      );
      if (isAllRestored(state) && !epilogueAwakenAnnounced) {
        epilogueAwakenAnnounced = true;
        setTimeout(() => {
          if (mode === 'play' && isAllRestored(state)) {
            showToast('全部三幅画作已修复！冷白画廊正转为暖木美术馆，中央木质展台正在升起…', 5.2);
          }
        }, 2400);
      }
    } else if (ch) {
      showToast(`已从《${ch.title}》无缝回到主展厅。`, 2.6);
    }
  }

  // ================= 入画跳转（严格顺序解锁 + VR 内无缝热挂载 / 桌面直跳子项目） =================
  function jumpToChapterDirectly(chapterId) {
    if (!isChapterUnlocked(state, chapterId)) {
      notifyChapterLocked(chapterId);
      return;
    }
    if (xr.isPresenting()) {
      mountChapterInActiveVR(chapterId);
      return;
    }
    const dest = buildChapterJumpUrl(chapterId, state, {
      vr: false,
      autoplay: true,
      config
    });
    xr.navigateSafely(dest, { preserveSession: true });
  }

  function beginPortalToChapter(paintingObj, touchUv = new THREE.Vector2(0.5, 0.5)) {
    const ch = paintingObj.chapter;
    if (!isChapterUnlocked(state, ch.id)) {
      notifyChapterLocked(ch.id);
      return;
    }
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

    el('portalStage').textContent = ch.stageLabel;
    el('portalName').textContent = `《${ch.title}》`;
    el('portalSub').textContent = jumpWasInVR
      ? '正在 VR 内无缝进入记忆画作…'
      : '手掌贴合噪点化开，正在进入记忆画作…';
    el('portalTitle').classList.remove('active');

    const palm = el('palmRing');
    palm.style.animation = 'none';
    palm.offsetHeight;
    palm.style.animation = '';
    el('portalOverlay').hidden = jumpWasInVR;

    const targetPos = paintingObj.centerWorld.clone().addScaledVector(paintingObj.normal, 0.72);
    portalState = {
      painting: paintingObj,
      chapter: ch,
      elapsed: 0,
      duration: 1.55,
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

    const slotNames = { key: '黄铜旧钥匙', musicbox: 'Phillies 咖啡票', ring: '素圈银戒指' };
    showToast(`已将「${slotNames[slot.id]}」放入中央展台凹槽（${placedNow}/3）`, 3.0);

    if (isAllRelicsPlaced(state)) {
      triggerEpilogueReveal();
    }
  }

  function triggerEpilogueReveal() {
    revealAnimating = true;
    audio.playRevealFlourish();
    showToast('三束暖光汇聚向第四面主墙，妻子肖像正在显影…', 4.6);

    if (epilogueRevealTimer) clearTimeout(epilogueRevealTimer);
    epilogueRevealTimer = setTimeout(() => {
      epilogueRevealTimer = null;
      if (mode !== 'play') return;
      refreshHUD();
      showToast('真相已揭晓！请欣赏妻子肖像，点击照片下方文字结束修复流程。', 5.8);
    }, 3200);
  }

  // ================= 瞄准与交互判定 =================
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
      const narrOpen = mode === 'play' && !el('narrativeBox').hidden && !spatialUI.isMenuOpen();
      mobileControls.setInteractState({
        active: narrOpen,
        label: narrOpen ? '继续对话' : '',
        buttonText: narrOpen ? '继续' : '交互'
      });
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

    if (hits.length > 0 && hits[0].distance <= 8.5) {
      const hit = hits[0];
      const paintingObj = env.paintings.find(p => p.canvasMesh === hit.object);
      if (paintingObj) {
        const ch = paintingObj.chapter;
        const unlocked = isChapterUnlocked(state, ch.id);
        const restored = Boolean(state.restored[ch.id]);
        if (!unlocked) {
          const allRestored = isAllRestored(state);
          const nextCh = getNextPlayableChapter(state);
          const reqTitle = (nextCh || getChapterPrerequisite(ch.id))?.title || '上一幅画作';
          activeFocus = {
            type: 'lockedPainting',
            chapter: ch,
            painting: paintingObj,
            worldPoint: hit.point.clone(),
            distance: hit.distance,
            label: allRestored
              ? `🔒 《${ch.title}》已修复锁定（暖木展厅防误触）`
              : restored
              ? `🔒 《${ch.title}》已修复锁定 · 请前往《${reqTitle}》`
              : `🔒 尚未解锁 · 请先修复《${reqTitle}》`
          };
        } else {
          paintingObj.hoverTarget = 1;
          const label = restored
            ? `点击 / 贴掌 · 重访《${ch.title}》（已修复）`
            : `点击 / 贴掌 · 进入《${ch.title}》`;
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
    }

    // 妻子动态肖像下方「揭晓真相！」文字交互判定（显影后可点击跳转全黑「修复完成」场景）
    let nextInscriptionHover = false;
    if (!activeFocus && inscriptionFade > 0.35) {
      const iHits = raycaster.intersectObject(env.inscriptionMesh, false);
      if (iHits.length > 0 && iHits[0].distance <= 8.5) {
        nextInscriptionHover = true;
        activeFocus = {
          type: 'truthInscription',
          worldPoint: iHits[0].point.clone(),
          distance: iHits[0].distance,
          label: '点击 / 扳机 · 完成记忆修复'
        };
      }
    }
    if (nextInscriptionHover !== inscriptionHover) {
      inscriptionHover = nextInscriptionHover;
      drawInscription(env.inscriptionData.ctx, inscriptionHover);
      env.inscriptionData.tex.needsUpdate = true;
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
      ? activeFocus.type === 'painting'
        ? `p:${activeFocus.painting.chapter.id}`
        : activeFocus.type === 'lockedPainting'
        ? `l:${activeFocus.chapter.id}`
        : activeFocus.type === 'truthInscription'
        ? 'truth:inscription'
        : `s:${activeFocus.slot.id}`
      : null;
    if (focusKey && focusKey !== lastFocusKey && activeFocus.type !== 'lockedPainting') {
      audio.playFocusLock();
      xr.pulseHaptics('right', 0.16, 16);
    }
    lastFocusKey = focusKey;

    const isUnlockedFocus = Boolean(activeFocus && activeFocus.type !== 'lockedPainting');
    cross.classList.toggle('active', isUnlockedFocus);
    hint.hidden = !activeFocus;

    let guideTarget = null;
    if (!activeFocus || activeFocus.type === 'lockedPainting') {
      if (isAllRelicsPlaced(state) && inscriptionFade > 0.35) {
        guideTarget = env.inscriptionWorldCenter.clone().add(new THREE.Vector3(0, 0, 0.18));
      } else if (isAllRestored(state) && !isAllRelicsPlaced(state) && pedestalRise > 0.4) {
        guideTarget = new THREE.Vector3(0, 1.25, 0);
      } else if (!isAllRestored(state)) {
        const nextCh = getNextPlayableChapter(state);
        const nextPainting = nextCh ? env.paintings.find(p => p.chapter.id === nextCh.id) : null;
        if (nextPainting) {
          guideTarget = nextPainting.centerWorld.clone().addScaledVector(nextPainting.normal, 0.28);
        }
      }
    }

    if (activeFocus) {
      el('interactLabel').textContent = activeFocus.label;
      guide.hidden = true;
      xr.highlightPrimaryRay(isUnlockedFocus ? activeFocus.distance : null, isUnlockedFocus);
      spatialUI.setFocus({ label: activeFocus.label, worldPoint: activeFocus.worldPoint });
      mobileControls.setInteractState({
        active: isUnlockedFocus,
        label: activeFocus.label,
        buttonText: activeFocus.type === 'truthInscription' ? '完成' : '交互'
      });
    } else {
      xr.highlightPrimaryRay(null, false);
      spatialUI.setFocus({ guidePoint: guideTarget });
      mobileControls.setInteractState({
        active: !el('narrativeBox').hidden,
        label: !el('narrativeBox').hidden ? '继续对话' : '',
        buttonText: !el('narrativeBox').hidden ? '继续' : '交互'
      });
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
    if (mode !== 'play') return false;
    if (!el('narrativeBox').hidden) {
      advanceNarrative();
      return true;
    }
    evaluateFocus(customRay);
    if (!activeFocus) return false;

    if (activeFocus.type === 'lockedPainting') {
      notifyChapterLocked(activeFocus.chapter.id);
      return true;
    }
    if (activeFocus.type === 'truthInscription') {
      enterEndingBlackScene();
      return true;
    }
    if (activeFocus.type === 'painting') {
      beginPortalToChapter(activeFocus.painting, activeFocus.uv);
      return true;
    }
    if (activeFocus.type === 'slot') {
      placeRelicInSlot(activeFocus.slot);
      return true;
    }
    return false;
  }

  // ================= 原地重置记忆进度（无需刷新浏览器、不退出 VR） =================
  function resetGalleryProgressInPlace() {
    if (epilogueRevealTimer) {
      clearTimeout(epilogueRevealTimer);
      epilogueRevealTimer = null;
    }
    if (endingReadyTimer) {
      clearTimeout(endingReadyTimer);
      endingReadyTimer = null;
    }

    // 保留当前 VR 偏好与静音开关，仅彻底清空修复进度、信物与尾声状态
    const prevPrefs = { ...state.vrPrefs };
    const prevMuted = Boolean(state.muted);
    state = resetState();
    state.vrPrefs = prevPrefs;
    state.muted = prevMuted;
    state.visitedGallery = true;
    state = saveState(state);
    fromChapter = '';
    justRestored = '';

    // 清除 URL 上可能残留的 ?from= / ?justRestored= / ?state= 查询参数，防后续刷新回滚
    try {
      if (window.location.search) {
        window.history.replaceState({}, '', window.location.pathname);
      }
    } catch {}

    // 清理未完成的对白、弹窗、结束全黑屏与焦点
    epilogueNarrLines = [];
    epilogueNarrDone = null;
    ending.setPanelVisible(false);
    el('endingOverlay').hidden = true;
    el('endingOverlay').classList.remove('visible');
    el('endingActions').classList.remove('ready');
    el('narrativeBox').hidden = true;
    el('pauseModal').hidden = true;
    el('epilogueEndModal').hidden = true;
    el('cover').hidden = true;
    el('cover').classList.remove('fading-out');
    spatialUI.closeMenu();
    spatialUI.setDialogue({ visible: false });
    spatialUI.setFocus({});
    spatialUI.setLoadingBanner({ visible: false });
    spatialUI.setMissionVisible(true);

    // 彻底重置展厅所有 3D 视觉状态：暖木 → 冷白、隐藏彩云、画作恢复噪点、展台降回地下、信物与肖像隐去
    paintSwirl.hide();
    warmth = 0;
    pedestalRise = 0;
    portraitReveal = 0;
    inscriptionFade = 0;
    revealAnimating = false;
    epilogueAwakenAnnounced = false;
    pedestalSoundPlayed = false;
    if (inscriptionHover) {
      inscriptionHover = false;
      drawInscription(env.inscriptionData.ctx, false);
      env.inscriptionData.tex.needsUpdate = true;
    }
    lastFocusKey = null;
    activeFocus = null;
    portalState = null;
    xrProximityLock = 1.2;

    for (const p of env.paintings) {
      p.restoreVisual = 0;
      p.hoverTarget = 0;
      p.hoverVisual = 0;
      p.touchVisual = 0;
      p.shaderMat.uniforms.uRestore.value = 0;
      p.shaderMat.uniforms.uHover.value = 0;
      p.shaderMat.uniforms.uTouch.value = 0;
    }

    env.pedestalRoot.position.y = -1.25;
    for (const slot of env.slots) {
      slot.model.visible = false;
      slot.slotLight.intensity = 0;
      slot.beamMesh.visible = false;
      slot.beamIntensity = 0;
      slot.beamMat.uniforms.uIntensity.value = 0;
      slot.ringMat.opacity = 0;
    }

    env.portraitMat.uniforms.uReveal.value = 0;
    env.portraitFrameMat.opacity = 0;
    env.portraitPlaqueMat.opacity = 0;
    env.portraitPlaqueMesh.visible = false;
    env.inscriptionMat.opacity = 0;
    env.portraitSpot.intensity = 0;

    document.body.classList.remove('prologue-black');
    document.body.classList.remove('warm');
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) metaTheme.setAttribute('content', '#eef2f6');

    env.applyWarmth(0, performance.now() * 0.001, state);
    refreshAllPlaques();

    // 切回主展厅场景与初始观察位（正对《阿尔勒的卧室》）
    galleryScene.add(playerRig);
    spatialUI.attachToScene(galleryScene);
    spatialUI.setTheme('light');
    activeScene = galleryScene;

    const { rigPos, yaw, pitch } = getEntryPose('');
    xr.recenterRig(rigPos, yaw);
    if (!xr.isPresenting()) camera.rotation.x = pitch;
    playerRig.updateMatrixWorld(true);
    if (xr.isPresenting()) renderer.xr.updateCamera?.(camera);
    camera.updateMatrixWorld(true);

    applyGalleryXRProfile();
    audio.stopVoice();
    audio.setAmbientSilence(false);
    audio.setSuspended(false);
    audio.unlock();
    audio.setProgress(0, 0);
    audio.ecgTimer = 0.25;
    audio.playUiClick();

    mode = 'play';
    el('hud').hidden = xr.isPresenting();
    if (!xr.isPresenting()) canvas.focus();

    if (xr.isPresenting()) {
      xr.pulseHaptics('both', 0.34, 48);
      fadeColorA = '#eef2f6';
      fadeColorB = '#182430';
      fadeOpenAlpha = 0.85;
      spatialUI.setTransition(fadeOpenAlpha, fadeColorA, fadeColorB);
    }

    refreshHUD();
    rebuildVRMenu();
    probeSubprojects();
    showToast('记忆进度已重置（0/3）！已回到白色展厅，请点击《阿尔勒的卧室》重新开始修复。', 4.8);
  }

  // ================= 结局全黑场景点击「退出」：重置记忆并返回《第404号档案馆》开始页面 =================
  function exitEndingToStartPage() {
    if (epilogueRevealTimer) {
      clearTimeout(epilogueRevealTimer);
      epilogueRevealTimer = null;
    }
    if (endingReadyTimer) {
      clearTimeout(endingReadyTimer);
      endingReadyTimer = null;
    }

    const prevPrefs = { ...state.vrPrefs };
    const prevMuted = Boolean(state.muted);
    try {
      window.localStorage.removeItem('archive404_vr_state_v2');
    } catch {}
    state = resetState();
    state.vrPrefs = prevPrefs;
    state.muted = prevMuted;
    state.visitedGallery = false;
    state = saveState(state);
    fromChapter = '';
    justRestored = '';

    try {
      if (window.location.search || window.location.hash) {
        window.history.replaceState({}, '', window.location.pathname);
      }
    } catch {}

    // 清理对白、弹窗、结束屏与空间 UI 状态
    keys.clear();
    lookControls.reset();
    epilogueNarrLines = [];
    epilogueNarrDone = null;
    ending.setPanelVisible(false);
    el('endingOverlay').hidden = true;
    el('endingOverlay').classList.remove('visible');
    el('endingActions').classList.remove('ready');
    el('narrativeBox').hidden = true;
    el('pauseModal').hidden = true;
    el('epilogueEndModal').hidden = true;
    el('hud').hidden = true;
    el('interactHint').hidden = true;
    el('guideMarker').hidden = true;
    el('toast').hidden = true;
    toastTimer = 0;

    spatialUI.closeMenu();
    spatialUI.setDialogue({ visible: false });
    spatialUI.setFocus({});
    spatialUI.setLoadingBanner({ visible: false });
    spatialUI.setMissionVisible(false);
    spatialUI.setTransition(0);

    // 彻底重置展厅 3D 状态，确保再次点击「开始修复」时呈现全新冷白展厅
    paintSwirl.hide();
    warmth = 0;
    pedestalRise = 0;
    portraitReveal = 0;
    inscriptionFade = 0;
    revealAnimating = false;
    epilogueAwakenAnnounced = false;
    pedestalSoundPlayed = false;
    if (inscriptionHover) {
      inscriptionHover = false;
      drawInscription(env.inscriptionData.ctx, false);
      env.inscriptionData.tex.needsUpdate = true;
    }
    lastFocusKey = null;
    activeFocus = null;
    portalState = null;
    xrProximityLock = 0;

    for (const p of env.paintings) {
      p.restoreVisual = 0;
      p.hoverTarget = 0;
      p.hoverVisual = 0;
      p.touchVisual = 0;
      p.shaderMat.uniforms.uRestore.value = 0;
      p.shaderMat.uniforms.uHover.value = 0;
      p.shaderMat.uniforms.uTouch.value = 0;
    }

    env.pedestalRoot.position.y = -1.25;
    for (const slot of env.slots) {
      slot.model.visible = false;
      slot.slotLight.intensity = 0;
      slot.beamMesh.visible = false;
      slot.beamIntensity = 0;
      slot.beamMat.uniforms.uIntensity.value = 0;
      slot.ringMat.opacity = 0;
    }

    env.portraitMat.uniforms.uReveal.value = 0;
    env.portraitFrameMat.opacity = 0;
    env.portraitPlaqueMat.opacity = 0;
    env.portraitPlaqueMesh.visible = false;
    env.inscriptionMat.opacity = 0;
    env.portraitSpot.intensity = 0;
    env.applyWarmth(0, performance.now() * 0.001, state);
    refreshAllPlaques();

    // 切回纯黑开场开始页面（《第404号档案馆》/ 开始修复 / 进入 VR 头显模式）
    mode = 'prologue';
    prologueTransitioning = false;
    prologue.scene.add(playerRig);
    spatialUI.attachToScene(prologue.scene);
    activeScene = prologue.scene;
    prologue.setPanelVisible(false);
    prologue.resetPlacement();
    applyPrologueXRProfile();

    audio.stopVoice();
    audio.setAmbientSilence(true);
    audio.setProgress(0, 0);
    audio.ecgTimer = 0.25;

    document.body.classList.remove('warm');
    document.body.classList.add('prologue-black');
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) metaTheme.setAttribute('content', '#000000');

    // 恢复开始页面按钮默认样式与文案
    const vrBtn = el('vrBtn');
    if (vrBtn) {
      vrBtn.textContent = '进入 VR 头显模式';
      vrBtn.classList.remove('primary');
      vrBtn.classList.add('ghost');
    }
    const enterBtn = el('enterBtn');
    if (enterBtn) {
      enterBtn.classList.remove('ghost');
      enterBtn.classList.add('primary');
    }

    el('cover').hidden = false;
    el('cover').classList.remove('fading-out');
    refreshCoverCopy();
    refreshHUD();
    rebuildVRMenu();
    probeSubprojects();

    // 若当前处于沉浸 VR 会话内，平稳结束 VR 会话以直接回到开始页面
    if (xr.isPresenting()) {
      xr.toggleVR();
    }
  }

  // ================= 3D 空间 VR 菜单配置 =================
  function rebuildVRMenu() {
    const prefs = xr.getPrefs();
    const formatChapterMenuLabel = ch => {
      const unlocked = isChapterUnlocked(state, ch.id);
      const restored = Boolean(state.restored[ch.id]);
      if (!unlocked) {
        return isAllRestored(state)
          ? `🔒 ${ch.roman} · 《${ch.title}》（暖木展厅已锁定）`
          : restored
          ? `🔒 ${ch.roman} · 《${ch.title}》（已修复锁定）`
          : `🔒 ${ch.roman} · 《${ch.title}》（未解锁）`;
      }
      return `进入 ${ch.roman} · 《${ch.title}》`;
    };
    spatialUI.setMenuConfig({
      title: '第404号档案馆 · VR 主控菜单',
      subtitle: `已修复 ${getRestoredCount(state)}/3 幅画作 · 按顺序修复记忆`,
      items: [
        { id: 'resume', label: '继续漫游画廊', variant: 'primary', onClick: () => spatialUI.closeMenu() },
        { id: 'ch1', label: formatChapterMenuLabel(CHAPTER_MAP.bedroom), onClick: () => jumpToChapterDirectly('bedroom') },
        { id: 'ch2', label: formatChapterMenuLabel(CHAPTER_MAP.golconda), onClick: () => jumpToChapterDirectly('golconda') },
        { id: 'ch3', label: formatChapterMenuLabel(CHAPTER_MAP.nighthawks), onClick: () => jumpToChapterDirectly('nighthawks') },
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
          label: '集齐三信物 · 立即体验尾声暖木馆',
          onClick: () => {
            if (mode === 'ending') resetGalleryProgressInPlace();
            spatialUI.closeMenu();
            state = unlockAllForPreview();
            refreshAllPlaques();
            refreshHUD();
            rebuildVRMenu();
            showToast('三件记忆信物已集齐！画廊正转变为暖木美术馆，中央展台缓缓升起…', 4.6);
          }
        },
        {
          id: 'reset',
          label: '重置记忆进度（无需刷新）',
          variant: 'warning',
          onClick: () => resetGalleryProgressInPlace()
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
    scene: activeScene,
    playerRig,
    camera,
    spatialUI,
    floorY: 0,
    desktopEyeHeight: 1.62,
    moveSpeed: 2.05,
    sprintSpeed: 3.4,
    enableFlight: false,
    framebufferScaleFactor: 0.90,
    foveation: 0.52,
    vrPrefs: state.vrPrefs,
    onSessionChange: presenting => {
      if (presenting) {
        if (mode === 'prologue') {
          prologue.scene.add(playerRig);
          spatialUI.attachToScene(prologue.scene);
          spatialUI.setMissionVisible(false);
          activeScene = prologue.scene;
          prologue.setPanelVisible(true);
          prologue.resetPlacement();
          applyPrologueXRProfile();
          el('cover').hidden = true;
          el('cover').classList.remove('fading-out');
          return;
        }
        if (mode === 'ending') {
          ending.scene.add(playerRig);
          spatialUI.attachToScene(ending.scene);
          spatialUI.setMissionVisible(false);
          activeScene = ending.scene;
          ending.setPanelVisible(true);
          applyEndingXRProfile();
          el('endingOverlay').hidden = true;
          el('endingOverlay').classList.remove('visible');
          rebuildVRMenu();
          return;
        }
        if (mode === 'cover' || mode === 'pause') {
          document.body.classList.remove('prologue-black');
          enterPlayMode(true);
        } else if (mode === 'play') {
          document.body.classList.remove('prologue-black');
          el('hud').hidden = true;
          el('cover').hidden = true;
          el('cover').classList.remove('fading-out');
        }
        rebuildVRMenu();
        showToast('已进入全程不断开 VR 模式 · 贴掌入画将无缝进入各幅记忆画作', 4.5);
      } else {
        // 如果在子项目内手动退出了 VR，安全回到主展厅桌面态
        if (mountedChapter) {
          returnFromMountedChapter({ fromChapter: mountedChapter.chapterId, justRestored: false });
        }
        if (mode === 'prologue') {
          prologue.setPanelVisible(false);
          el('cover').hidden = false;
          el('cover').classList.remove('fading-out');
          document.body.classList.add('prologue-black');
        } else if (mode === 'ending') {
          ending.setPanelVisible(false);
          el('endingOverlay').hidden = false;
          el('endingOverlay').classList.add('visible');
          el('endingActions').classList.add('ready');
        } else {
          el('hud').hidden = mode !== 'play';
        }
        resize();
      }
    }
  });
  if (mode === 'prologue') {
    applyPrologueXRProfile();
  } else {
    applyGalleryXRProfile();
  }
  xr.consumeEarlySessionGranted();

  xr.detectSupport().then(supported => {
    if (supported) {
      el('vrBtn').hidden = false;
      el('hudVrBtn').hidden = false;
      el('pauseVrBtn').hidden = false;
      if (fromVR && fromChapter) {
        el('vrBtn').textContent = '继续 VR 头显模式（推荐）';
        el('vrBtn').classList.remove('ghost');
        el('vrBtn').classList.add('primary');
        el('enterBtn').classList.remove('primary');
        el('enterBtn').classList.add('ghost');
      }
      el('xrNote').textContent = '✓ 已检测到 Meta Quest / WebXR：进入一次 VR 后，跳转全部 3 幅记忆画作与返回主展厅全程不断开 VR！';
    } else {
      el('xrNote').textContent = '桌面浏览模式（在 Meta Quest 浏览器打开即可一键进入全程无缝 VR；桌面按 V 可预览 3D VR HUD）。';
    }
  });

  refreshHUD();
  refreshCoverCopy();
  updateAudioButtonLabels();
  rebuildVRMenu();
  probeSubprojects();

  // ================= 序幕跳转白色展厅 / 游玩 / 暂停 / 按钮事件 =================
  let prologueTransitioning = false;
  function beginWhiteGalleryFromPrologue(fromXR = xr.isPresenting()) {
    if (mode !== 'prologue' || prologueTransitioning) return;
    prologueTransitioning = true;

    audio.stopVoice();
    audio.setAmbientSilence(false);
    audio.setSuspended(false);
    audio.unlock();
    audio.playUiClick();
    prologue.setPanelVisible(false);

    // 切换至纯白展厅场景并挂载玩家 Rig 与 3D 空间 UI
    galleryScene.add(playerRig);
    spatialUI.attachToScene(galleryScene);
    spatialUI.setTheme('light');
    spatialUI.setMissionVisible(true);
    activeScene = galleryScene;

    const { rigPos, yaw, pitch } = getEntryPose(fromChapter);
    xr.recenterRig(rigPos, yaw);
    if (!fromXR) camera.rotation.x = pitch;
    playerRig.updateMatrixWorld(true);
    if (fromXR) renderer.xr.updateCamera?.(camera);
    camera.updateMatrixWorld(true);

    applyGalleryXRProfile();
    if (warmth > 0.5) {
      document.body.classList.add('warm');
    }
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) metaTheme.setAttribute('content', warmth > 0.5 ? '#f2e4cc' : '#eef2f6');

    if (fromXR) {
      document.body.classList.remove('prologue-black');
      xr.pulseHaptics('both', 0.34, 52);
      fadeColorA = '#10161e';
      fadeColorB = '#000000';
      fadeOpenAlpha = 1;
      spatialUI.setTransition(1, fadeColorA, fadeColorB);
      el('cover').hidden = true;
      el('cover').classList.remove('fading-out');
      enterPlayMode(true);
      rebuildVRMenu();
    } else {
      const coverEl = el('cover');
      // 淡出期间保持纯黑样式不变，避免文字/背景跳色，实现纯黑平滑溶入纯白展厅
      coverEl.classList.add('fading-out');
      enterPlayMode(false, { keepCoverForFade: true });
      setTimeout(() => {
        if (mode !== 'prologue') {
          coverEl.hidden = true;
          coverEl.classList.remove('fading-out');
          document.body.classList.remove('prologue-black');
        }
      }, 860);
    }

    prologueTransitioning = false;
  }

  function enterPlayMode(fromXR = false, { keepCoverForFade = false } = {}) {
    const wasPaused = mode === 'pause';
    paintSwirl.hide();
    audio.setAmbientSilence(false);
    audio.setSuspended(false);
    audio.unlock();
    if (wasPaused) audio.playPause(false);
    mode = 'play';
    if (!keepCoverForFade) {
      el('cover').hidden = true;
      el('cover').classList.remove('fading-out');
    }
    el('pauseModal').hidden = true;
    el('epilogueEndModal').hidden = true;
    el('hud').hidden = fromXR;
    canvas.focus();

    if (justRestored && CHAPTER_MAP[justRestored]) {
      const ch = CHAPTER_MAP[justRestored];
      audio.playPaintingRestored();
      const nextCh = getNextPlayableChapter(state);
      showToast(
        nextCh
          ? `《${ch.title}》已修复！信物「${ch.relicName}」已回收，下一幅《${nextCh.title}》已解锁，请走近点击进入。`
          : `记忆信物「${ch.relicName}」已同步回收 · 《${ch.title}》噪点正在褪去…`,
        5.0
      );
      if (isAllRestored(state) && !epilogueAwakenAnnounced) {
        epilogueAwakenAnnounced = true;
        setTimeout(() => {
          if (mode === 'play' && isAllRestored(state)) {
            showToast('全部三幅画作已修复！冷白画廊正转为暖木美术馆，中央木质展台正在升起…', 5.2);
          }
        }, 2600);
      }
    } else if (!state.visitedGallery) {
      state.visitedGallery = true;
      saveState(state);
      const nextCh = getNextPlayableChapter(state);
      showToast(
        fromXR
          ? `请按顺序修复记忆：先指向或贴掌《${nextCh?.title || '阿尔勒的卧室'}》进入第一段记忆。`
          : mobileControls.isMobile
          ? `左下角摇杆行走，滑屏环顾，准星对准《${nextCh?.title || '阿尔勒的卧室'}》点右下角「交互」进入。`
          : `请按顺序修复记忆：点击《${nextCh?.title || '阿尔勒的卧室'}》开始修复（WASD 移动，拖拽环顾）。`,
        5.2
      );
    }
  }

  // 如果是从子项目跳转返回（非等待点击 VR 按钮的情况），自动跳过序幕与封面页直接回到展厅！
  if (shouldSkipPrologue) {
    if (xr.isPresenting()) {
      enterPlayMode(true);
    } else if (autoPlay && !fromVR) {
      enterPlayMode(false);
    }
  }

  function pauseGame() {
    if (mode !== 'play') return;
    if (xr.isPresenting()) {
      rebuildVRMenu();
      playerRig.updateMatrixWorld(true);
      renderer.xr.updateCamera?.(camera);
      camera.updateMatrixWorld(true);
      spatialUI.toggleMenu(camera);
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

  el('enterBtn').onclick = () => (mode === 'prologue' ? beginWhiteGalleryFromPrologue(false) : enterPlayMode(false));
  el('resumeBtn').onclick = () => enterPlayMode(false);
  el('muteBtn').onclick = toggleMute;
  el('pauseMuteBtn').onclick = toggleMute;
  el('vrBtn').onclick = () => xr.toggleVR();
  el('hudVrBtn').onclick = () => xr.toggleVR();
  el('pauseVrBtn').onclick = () => xr.toggleVR();
  el('simVrBtn')?.addEventListener('click', () => {
    if (mode === 'prologue') {
      beginWhiteGalleryFromPrologue(false);
    } else {
      enterPlayMode(false);
    }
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
    location.assign('./index.html?autoplay=1');
  };
  el('resetProgressBtn').onclick = () => resetGalleryProgressInPlace();
  el('resetCoverBtn').onclick = () => {
    resetState();
    location.assign('./index.html');
  };
  el('stayWarmBtn').onclick = () => enterPlayMode(false);
  el('restartAllBtn').onclick = () => resetGalleryProgressInPlace();
  el('endingRestartBtn').onclick = () => exitEndingToStartPage();

  const lookControls = createLookControls({
    canvas,
    camera,
    pitchLimit: 1.42,
    canLook: () => mode === 'play' && !xr.isPresenting(),
    onUserActivity: () => audio.unlock(),
    onClickInteract: event => {
      if (xr.isSimPreview() && spatialUI.isMenuOpen()) {
        const ray = {
          origin: camera.getWorldPosition(new THREE.Vector3()),
          direction: camera.getWorldDirection(new THREE.Vector3())
        };
        spatialUI.triggerMenuClick(ray);
        return;
      }
      // 桌面非锁屏模式下，支持直接用鼠标点击画面中的画作入口（未命中时回退至屏幕中心准星）
      if (event && document.pointerLockElement !== canvas && typeof event.clientX === 'number') {
        const rect = canvas.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          const ndc = new THREE.Vector2(
            ((event.clientX - rect.left) / rect.width) * 2 - 1,
            -((event.clientY - rect.top) / rect.height) * 2 + 1
          );
          camera.updateMatrixWorld();
          raycaster.setFromCamera(ndc, camera);
          const mouseRay = {
            origin: raycaster.ray.origin.clone(),
            direction: raycaster.ray.direction.clone()
          };
          if (triggerInteract(mouseRay)) return;
        }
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
    if (event.code === 'KeyM' && !event.repeat && mode !== 'cover' && mode !== 'prologue') {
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

  // ================= 统一主渲染循环（展厅 + VR 热挂载子项目共用同一 XRSession） =================
  let prevTime = 0;
  let fpsElapsed = 0;
  let fpsFrames = 0;

  renderer.setAnimationLoop(nowMs => {
    const rawDt = (nowMs - (prevTime || nowMs)) / 1000;
    const dt = clamp(rawDt, 0, 0.085);
    prevTime = nowMs;
    const timeSec = nowMs * 0.001;

    // 淡开 3D 沉浸转场穹顶
    if (fadeOpenAlpha > 0) {
      fadeOpenAlpha = Math.max(0, fadeOpenAlpha - dt * 1.45);
      spatialUI.setTransition(fadeOpenAlpha, fadeColorA, fadeColorB);
    }

    // 仅在手机端非 VR 正常漫游态自动显示虚拟行走摇杆与交互按钮
    mobileControls.setVisible(mode === 'play' && !xr.isPresenting() && !spatialUI.isMenuOpen());

    // 分支 0：全黑开场序幕（桌面全黑 + VR 360° 全黑空间悬浮序幕与「开始修复」按钮）
    if (mode === 'prologue') {
      const xrRay = xr.update(dt, timeSec);
      if (xr.isPresenting()) {
        const res = prologue.update(dt, camera, xrRay);
        if (res.hoverChanged && res.isHoveringButton) {
          xr.pulseHaptics('right', 0.14, 14);
        }
        xr.highlightPrimaryRay(res.isHoveringButton ? res.hitDistance : null, res.isHoveringButton);
      }
      renderer.render(activeScene, camera);
      return;
    }

    // 分支 0.5：全黑结束场景（静默显示「修复完成」与「致爱，于遗忘的尽头」，不播放提示音）
    if (mode === 'ending') {
      const xrRay = xr.update(dt, timeSec);
      if (xr.isPresenting()) {
        const res = ending.update(dt, camera, spatialUI.isMenuOpen() ? null : xrRay);
        if (res.hoverChanged && res.isHoveringButton) {
          xr.pulseHaptics('right', 0.14, 14);
        }
        if (!spatialUI.isMenuOpen()) {
          xr.highlightPrimaryRay(res.isHoveringButton ? res.hitDistance : null, res.isHoveringButton);
        }
      }
      renderer.render(activeScene, camera);
      return;
    }

    // 分支 A：正在 VR 内无缝加载远程独立子项目（维持 72fps 3D 穹顶渲染不掉帧！）
    if (mode === 'loadingChapter') {
      playerRig.updateMatrixWorld(true);
      if (xr.isPresenting()) renderer.xr.updateCamera?.(camera);
      camera.updateMatrixWorld(true);
      spatialUI.update(dt, camera, timeSec);
      renderer.render(activeScene, camera);
      return;
    }

    // 分支 B：当前已热挂载独立画作子项目（全程在活跃 XRSession 内！）
    if (mode === 'subproject' && mountedChapter) {
      const xrRay = xr.update(dt, timeSec);
      mountedChapter.instance.update(dt, timeSec, xrRay);
      renderer.render(activeScene, camera);
      return;
    }

    // 分支 C：主展厅（纯白画廊 → 暖木美术馆）
    if (mode !== 'portal' && paintSwirl.isVisible()) {
      paintSwirl.hide();
    }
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
      const frameAlpha = clamp((portraitReveal - 0.15) / 0.85, 0, 1);
      env.portraitFrameMat.opacity = frameAlpha;
      env.portraitPlaqueMat.opacity = frameAlpha;
      env.portraitPlaqueMesh.visible = frameAlpha > 0.005;
      env.portraitSpot.intensity = portraitReveal * 5.2;
      if (portraitReveal > 0.48) {
        inscriptionFade = THREE.MathUtils.damp(inscriptionFade, 1, 1.05, dt);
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

      spatialUI.setTransition(
        clamp((p - 0.22) / 0.72, 0, 1),
        portalState.chapter.swirlColors[0],
        portalState.chapter.swirlColors[1]
      );
      spatialUI.update(dt, headCam, timeSec);

      if (!jumpWasInVR) {
        if (p > 0.34) el('portalWash').classList.add('active');
        if (p > 0.45) el('portalTitle').classList.add('active');
      }

      if (p >= 1) {
        const chapterId = portalState.chapter.id;
        portalState = null;
        paintSwirl.hide();
        if (jumpWasInVR && xr.isPresenting()) {
          // ★ 不退出 VR！直接在活跃 XRSession 内热加载该记忆画作场景！
          mountChapterInActiveVR(chapterId);
          return;
        }
        const dest = buildChapterJumpUrl(chapterId, state, {
          vr: jumpWasInVR,
          autoplay: true,
          config
        });
        xr.navigateSafely(dest, { preserveSession: true });
        return;
      }
    }

    if (toastTimer > 0) {
      toastTimer -= dt;
      if (toastTimer <= 0) el('toast').hidden = true;
    }

    renderer.render(activeScene, camera);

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

  return { scene: galleryScene, renderer, camera, playerRig, xr };
}
