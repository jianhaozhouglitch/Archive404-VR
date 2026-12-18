import * as T from 'three';
import { SparkRenderer, SplatMesh } from '@sparkjsdev/spark';
import { scanRows, entrance, firstLook } from './alignment.js';
import { key, cabinet, vase, bouquet } from './props.js';
import {
  loadProjectConfig,
  bootstrapArchiveContext,
  markChapterRestored,
  saveState,
  updateVRPrefs,
  buildHubReturnUrl
} from '../vendor/vr-kit/archiveState.js';
import { createLookControls } from '../vendor/vr-kit/lookControls.js?v=20261218-mobile';
import { createMobileControls } from '../vendor/vr-kit/mobileControls.js?v=20261218-mobile';
import { ArchiveSFX, bindButtonClicks } from '../vendor/vr-kit/sfx.js';
import { NATURAL_VERTICAL_FOV, createCrispSparkOptions, installQualityController } from '../vendor/vr-kit/splatQuality.js';
import { createSpatialVRUI } from '../vendor/vr-kit/spatialUi.js';
import { createXRRig } from '../vendor/vr-kit/xrRig.js';

const $ = id => document.getElementById(id);
const ASSET_BEDROOM_PLY = new URL('../assets/bedroom.ply?v=3', import.meta.url).href;

const aims = {
  key: ['在红床毯上找一把黄铜钥匙。', '捡起黄铜钥匙'],
  lock: ['用钥匙打开蓝门旁木柜的抽屉。', '用钥匙开锁'],
  flowers: ['从拉开的抽屉里取出向日葵花束。', '拿起向日葵花束'],
  vase: ['把花束插进窗边桌上的蓝花瓶。', '将花束插入花瓶']
};

const obstacles = [
  [-3.57, -1.59, 3.02, 4.22],
  [0.56, 2.87, 3.01, 4.31],
  [-3.54, -2.63, 5.31, 6.18],
  [-3.40, -2.95, 4.65, 5.02],
  [-1.76, -1.27, 5.85, 6.28],
  [1.93, 2.37, 5.82, 6.32],
  [-0.40, 0.40, 3.06, 3.55]
];

function insideObstacle(x, z, b) {
  const ax = T.MathUtils.clamp(x, b[0], b[1]);
  const az = T.MathUtils.clamp(z, b[2], b[3]);
  return (x - ax) ** 2 + (z - az) ** 2 < 0.139 ** 2;
}

function disposeSceneResources(scene, keepSet) {
  const toDispose = [];
  scene.traverse(obj => {
    if (keepSet.has(obj)) return;
    let p = obj.parent;
    while (p) {
      if (keepSet.has(p)) return;
      p = p.parent;
    }
    toDispose.push(obj);
  });
  for (const obj of toDispose) {
    if (obj.geometry?.dispose) obj.geometry.dispose();
    const mats = Array.isArray(obj.material) ? obj.material : obj.material ? [obj.material] : [];
    for (const m of mats) {
      for (const k of Object.keys(m)) {
        if (m[k]?.isTexture) m[k].dispose();
      }
      m.dispose?.();
    }
  }
}

/**
 * 在主展厅活跃 VR 会话内无缝热挂载本独立子项目（零退出 VR、零过渡封面页）
 */
export async function mountInVRHost({
  renderer,
  playerRig,
  camera,
  xr,
  spatialUI,
  state: initialState,
  onReturn,
  onStateUpdate,
  onProgress
}) {
  let state = initialState;
  const subScene = new T.Scene();
  subScene.background = new T.Color(0x586574);

  onProgress?.('正在加载《阿尔勒的卧室》3DGS 记忆场景…');
  const spark = new SparkRenderer(createCrispSparkOptions(renderer, 'indoor'));
  subScene.add(spark);

  const quality = installQualityController({
    spark,
    camera,
    renderer,
    initialVRQuality: state.vrPrefs?.vrQuality || 'balanced',
    onNotice: msg => spatialUI.showToast(msg, 2.6)
  });
  quality.setVRMode(xr.isPresenting());

  const scan = new SplatMesh({ url: ASSET_BEDROOM_PLY, lod: true, nonLod: true });
  scan.matrixAutoUpdate = false;
  scan.matrix.set(...scanRows.flat());
  subScene.add(scan);
  await scan.initialized;
  if (!scan.numSplats) throw new Error('没有读到高斯点。');

  subScene.add(new T.HemisphereLight(0xfff0ce, 0x949eaf, 2.1));
  const sun = new T.DirectionalLight(0xffedc4, 2.1);
  sun.position.set(-3.5, 4, 5.2);
  subScene.add(sun);

  const brassKey = key();
  const chest = cabinet();
  const bottle = vase();
  const flowers = bouquet();
  brassKey.position.set(-2.10, 0.700, 3.78);
  chest.root.position.set(0, 0.038, 3.335);
  bottle.position.set(-3.04, 0.758, 5.55);
  flowers.position.set(-0.226, 0.597, 0.084);
  flowers.rotation.set(-1.13, 0, -Math.PI / 2 + 0.06);
  chest.drawer.add(flowers);
  subScene.add(brassKey, chest.root, bottle);

  const entries = {
    key: [brassKey, [0, 0.01, 0], 0.22],
    lock: [chest.drawer, [0, 0.65, 0.242], 0.28],
    flowers: [flowers, [0, 0.27, 0], 0.22],
    vase: [bottle, [0, 0.16, 0], 0.24]
  };

  const sfx = new ArchiveSFX('room');
  sfx.setMuted(Boolean(state.muted));

  let stage = 'key';
  let drawerTime = 0;
  let finishTime = 0;
  let active = false;
  let wasActive = false;
  let shatterPlayed = false;
  let holdingBouquet = false;
  let pocketText = '';
  let proximityLock = 0;
  let leaving = false;
  let disposed = false;

  const spot = new T.Vector3();
  const direction = new T.Vector3();
  const originVec = new T.Vector3();
  const delta = new T.Vector3();

  function syncSpatialHUD() {
    const m = aims[stage]
      ? aims[stage][0]
      : stage === 'opening'
      ? '抽屉正缓缓拉开…'
      : '窗边的向日葵已归位，正在无缝返回主展厅…';
    spatialUI.setMission({
      title: '《阿尔勒的卧室》VR',
      mission: m,
      sub: pocketText ? `随身携带：${pocketText}` : '左摇杆行走 · 右转向 · 扳机或伸手交互',
      hint: 'Y / B 键打开 VR 菜单'
    });
  }

  function change(next) {
    stage = next;
    active = false;
    wasActive = false;
    syncSpatialHUD();
  }

  function stand(x, z) {
    if (x < -3.29 || x > 3.29 || z < 3.30 || z > 6.06 || obstacles.some(b => insideObstacle(x, z, b))) return false;
    return !insideObstacle(x, z, [-0.343, 0.343, 3.45, 3.55 + chest.drawer.position.z]);
  }

  function moveRig(dx, dz) {
    const p = playerRig.position;
    const dist = Math.hypot(dx, dz);
    if (dist < 1e-6) return;
    const n = Math.max(1, Math.ceil(dist / 0.045));
    const sx = p.x, sz = p.z;
    for (let i = 0; i < n; i++) {
      if (stand(p.x + dx / n, p.z)) p.x += dx / n;
      if (stand(p.x, p.z + dz / n)) p.z += dz / n;
    }
    sfx.accumulateStep(Math.hypot(p.x - sx, p.z - sz), 'wood');
  }

  function inspect(customRay) {
    active = false;
    if (leaving || !entries[stage] || spatialUI.isMenuOpen()) {
      wasActive = false;
      spatialUI.setFocus({});
      xr.highlightPrimaryRay(null, false);
      return;
    }
    const [obj, offset, radius] = entries[stage];
    spot.fromArray(offset);
    obj.localToWorld(spot);

    if (customRay) {
      originVec.copy(customRay.origin);
      direction.copy(customRay.direction).normalize();
    } else {
      camera.getWorldPosition(originVec);
      camera.getWorldDirection(direction);
    }

    delta.copy(spot).sub(originVec);
    const d = delta.length();
    const along = delta.dot(direction);
    const maxRange = xr.isPresenting() ? 2.6 : 1.95;
    const hitTol = xr.isPresenting() ? radius + d * 0.055 : radius + d * 0.035;
    if (along > 0) {
      active = d <= maxRange && delta.lengthSq() - along * along < hitTol ** 2;
    }
    if (active && !wasActive) {
      sfx.playFocusLock();
      xr.pulseHaptics('right', 0.16, 16);
    }
    wasActive = active;

    if (active) {
      xr.highlightPrimaryRay(d, true);
      spatialUI.setFocus({ label: `扳机 / 伸手 · ${aims[stage][1]}`, worldPoint: spot.clone() });
    } else {
      xr.highlightPrimaryRay(null, false);
      spatialUI.setFocus({ guidePoint: spot.clone().add(new T.Vector3(0, 0.22, 0)) });
    }
  }

  function executeStageInteract(handSide = 'right') {
    xr.pulseHaptics('both', 0.52, 60);
    switch (stage) {
      case 'key':
        sfx.playBrassKeyPickup();
        brassKey.visible = false;
        pocketText = '黄铜钥匙';
        change('lock');
        break;
      case 'lock':
        sfx.playDrawerUnlockAndSlide();
        pocketText = '';
        change('opening');
        drawerTime = 0;
        break;
      case 'flowers': {
        sfx.playBouquetPickup();
        holdingBouquet = true;
        const anchor = xr.isPresenting() ? xr.getHandAnchor(handSide) : camera;
        anchor.add(flowers);
        if (xr.isPresenting()) {
          // 蝴蝶结握持点 (y=0.109) 贴合手掌中心，花茎底部朝下后方，向日葵花头自然朝前上方 (-Z, +Y)
          flowers.position.set(0, -0.10, 0.09);
          flowers.rotation.set(-0.62, 0, 0);
        } else {
          flowers.position.set(0.235, -0.31, -0.40);
          flowers.rotation.set(-0.24, -0.38, -0.45);
        }
        pocketText = '一束向日葵';
        change('vase');
        break;
      }
      case 'vase':
        sfx.playFlowersInVase();
        holdingBouquet = false;
        bottle.add(flowers);
        flowers.position.set(0, 0.126, 0);
        flowers.rotation.set(0, 1.93, -0.03);
        pocketText = '记忆信物 · 黄铜旧钥匙';
        change('finished');
        spatialUI.showToast('记忆信物「黄铜旧钥匙」已归档，正在无缝返回主展厅…', 3.0);
        state = markChapterRestored('bedroom');
        onStateUpdate?.(state);
        finishTime = 0;
        shatterPlayed = false;
        break;
    }
  }

  function rebuildVRMenu() {
    const prefs = xr.getPrefs();
    spatialUI.setMenuConfig({
      title: '《阿尔勒的卧室》· VR 菜单',
      subtitle: '第一幅记忆画作 · 扳机选择',
      items: [
        { id: 'resume', label: '继续探索卧室', variant: 'primary', onClick: () => spatialUI.closeMenu() },
        { id: 'back', label: '无缝返回主展厅（不退出 VR）', onClick: () => { spatialUI.closeMenu(); leaving = true; onReturn?.({ fromChapter: 'bedroom', justRestored: false }); } },
        {
          id: 'qual',
          label: `VR 3DGS 画质：${quality.getVRQualityLabel()}`,
          onClick: () => {
            const next = quality.cycleVRQuality();
            state = updateVRPrefs({ vrQuality: next });
            onStateUpdate?.(state);
            rebuildVRMenu();
          }
        },
        {
          id: 'turn',
          label: `转向模式：${prefs.turnMode === 'smooth' ? '平滑转向' : '分段 30°（防晕推荐）'}`,
          onClick: () => {
            const next = prefs.turnMode === 'smooth' ? 'snap' : 'smooth';
            xr.setTurnMode(next);
            state = updateVRPrefs({ turnMode: next });
            onStateUpdate?.(state);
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
            onStateUpdate?.(state);
            rebuildVRMenu();
          }
        },
        {
          id: 'mute',
          label: `音效：${sfx.muted ? '已静音' : '开启中'}`,
          onClick: () => {
            sfx.toggleMute();
            state.muted = sfx.muted;
            saveState(state);
            onStateUpdate?.(state);
            rebuildVRMenu();
          }
        },
        {
          id: 'exitvr',
          label: '退出 VR 头显模式',
          variant: 'danger',
          onClick: () => { spatialUI.closeMenu(); xr.toggleVR(); }
        }
      ]
    });
  }

  function activate() {
    subScene.add(playerRig);
    spatialUI.attachToScene(subScene);
    spatialUI.setTheme('dark');
    const dx = firstLook[0] - entrance[0];
    const dz = firstLook[2] - entrance[2];
    const yaw = Math.atan2(-dx, -dz);
    xr.recenterRig([entrance[0], 0, entrance[2]], yaw);
    xr.setProfile({
      floorY: 0,
      desktopEyeHeight: entrance[1],
      moveSpeed: 1.65,
      sprintSpeed: 2.65,
      enableFlight: false,
      onMoveDelta: (mx, mz) => { if (stage !== 'finished') moveRig(mx, mz); },
      onFlyDelta: null,
      onInteractRay: (ray, ctrl) => { inspect(ray); if (active) executeStageInteract(ctrl?.handedness || 'right'); },
      onAdvanceDialogue: null,
      onMenuToggle: open => { if (open) rebuildVRMenu(); },
      onProximityTouch: (handPos, ctrl) => {
        if (leaving || proximityLock > 0 || !entries[stage]) return;
        const [obj, offset] = entries[stage];
        spot.fromArray(offset);
        obj.localToWorld(spot);
        if (handPos.distanceTo(spot) < 0.28) {
          proximityLock = 0.75;
          executeStageInteract(ctrl?.handedness || 'right');
        }
      }
    });
    sfx.unlock();
    syncSpatialHUD();
    rebuildVRMenu();
  }

  function update(dt, timeSec, xrRay) {
    if (disposed) return;
    if (proximityLock > 0) proximityLock -= dt;
    if (stage === 'opening') {
      drawerTime = Math.min(1, drawerTime + dt * 1.35);
      const shift = 0.34 * (0.5 - 0.5 * Math.cos(drawerTime * Math.PI));
      const p = playerRig.position;
      if (insideObstacle(p.x, p.z, [-0.343, 0.343, 3.45, 3.55 + shift])) p.z = 3.55 + shift + 0.142;
      chest.drawer.position.z = shift;
      if (drawerTime >= 1) change('flowers');
    } else if (stage === 'finished' && !leaving) {
      finishTime += dt;
      if (finishTime > 1.2) {
        if (!shatterPlayed) {
          shatterPlayed = true;
          sfx.playRoomShatterReturn();
        }
        spatialUI.setTransition(T.MathUtils.clamp((finishTime - 1.2) / 1.4, 0, 1), '#f0c654', '#23354a');
      }
      if (finishTime > 2.65) {
        leaving = true;
        onReturn?.({ fromChapter: 'bedroom', justRestored: true });
        return;
      }
    }
    camera.updateMatrixWorld();
    inspect(xrRay);
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    xr.clearHeldObjects();
    if (holdingBouquet) camera.remove(flowers);
    sfx.dispose();
    try { scan.dispose(); } catch {}
    try { spark.dispose(); } catch {}
    subScene.remove(playerRig);
    disposeSceneResources(subScene, new Set([playerRig, spatialUI.root]));
  }

  return { scene: subScene, activate, update, dispose, moveRig, onClickInteract: () => { inspect(null); if (active) executeStageInteract(); } };
}

export async function start() {
  const config = await loadProjectConfig();
  const ctx = bootstrapArchiveContext({ isHub: false, config });
  let state = ctx.state;
  const { fromVR, autoPlay } = ctx;

  const canvas = $('view');
  const renderer = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  const scene = new T.Scene();
  scene.background = new T.Color(0x586574);

  const playerRig = new T.Group();
  playerRig.position.set(entrance[0], 0, entrance[2]);
  scene.add(playerRig);

  const camera = new T.PerspectiveCamera(NATURAL_VERTICAL_FOV, 1, 0.05, 90);
  camera.rotation.order = 'YXZ';
  camera.position.set(0, entrance[1], 0);
  playerRig.add(camera);

  {
    const dx = firstLook[0] - entrance[0];
    const dy = firstLook[1] - entrance[1];
    const dz = firstLook[2] - entrance[2];
    camera.rotation.y = Math.atan2(-dx, -dz);
    camera.rotation.x = T.MathUtils.clamp(Math.atan2(dy, Math.hypot(dx, dz)), -1.2, 1.2);
  }

  const spatialUI = createSpatialVRUI({ scene, theme: 'dark' });

  // 尽早挂载 xrRig，以便在下载 112 MB 点云前就接管浏览器的 sessiongranted！
  let stage = 'key';
  let mode = 'menu';
  let drawerTime = 0;
  let captionTime = 0;
  let finishTime = 0;
  let active = false;
  let wasActive = false;
  let shatterPlayed = false;
  let holdingBouquet = false;
  let pocketText = '';
  let proximityLock = 0;
  let completedWasVR = false;
  let autoEntered = false;
  let sceneReady = false;

  const down = new Set();
  const spot = new T.Vector3();
  const direction = new T.Vector3();
  const originVec = new T.Vector3();
  const delta = new T.Vector3();
  const projected = new T.Vector3();

  let brassKey, chest, bottle, flowers, entries = {};
  const sfx = new ArchiveSFX('room');
  sfx.setMuted(Boolean(state.muted));
  bindButtonClicks(sfx);
  const mobileControls = createMobileControls({
    theme: 'dark',
    enableFlight: false,
    onInteract: () => {
      sfx.unlock();
      interact();
    },
    onPause: () => pause(),
    onUserActivity: () => sfx.unlock()
  });
  const updateSfxBtn = () => {
    const b = $('sfxBtn');
    if (b) b.textContent = sfx.muted ? '音效：关' : '音效：开';
  };
  updateSfxBtn();
  $('sfxBtn')?.addEventListener('click', () => {
    sfx.toggleMute();
    state.muted = sfx.muted;
    saveState(state);
    updateSfxBtn();
  });

  function syncSpatialHUD() {
    const m = aims[stage]
      ? aims[stage][0]
      : stage === 'opening'
      ? '抽屉正缓缓拉开…'
      : '窗边的向日葵已归位，记忆信物已归档！';
    spatialUI.setMission({
      title: '《阿尔勒的卧室》VR',
      mission: m,
      sub: pocketText ? `随身携带：${pocketText}` : '左摇杆行走 · 右摇杆转向 · 扳机或伸手交互',
      hint: 'Y / B 键打开 VR 菜单'
    });
  }

  function change(next) {
    stage = next;
    active = false;
    wasActive = false;
    $('use').hidden = true;
    $('guide').hidden = true;
    if (aims[next]) $('mission').textContent = aims[next][0];
    syncSpatialHUD();
  }

  function caption(msg, seconds = 2.4) {
    $('caption').textContent = msg;
    captionTime = seconds;
    if (msg) spatialUI.showToast(msg, seconds);
  }

  function pocket(item) {
    pocketText = item || '';
    $('pocket').textContent = item ? '随身 · ' + item : '';
    $('pocket').hidden = !item;
    syncSpatialHUD();
  }

  let bouquetHandSide = 'right';
  function attachBouquetForMode(handSide = bouquetHandSide) {
    bouquetHandSide = handSide || 'right';
    if (!holdingBouquet || !flowers) return;
    if (xr.isPresenting()) {
      const anchor = xr.getHandAnchor(bouquetHandSide);
      anchor.add(flowers);
      // 蝴蝶结握持点 (y=0.109) 贴合手掌中心，花茎底部朝下后方，向日葵花头自然朝前上方 (-Z, +Y)
      flowers.position.set(0, -0.10, 0.09);
      flowers.rotation.set(-0.62, 0, 0);
    } else {
      camera.add(flowers);
      flowers.position.set(0.235, -0.31, -0.40);
      flowers.rotation.set(-0.24, -0.38, -0.45);
    }
  }

  function returnToGallery(justRestored = false) {
    const dest = buildHubReturnUrl({
      fromChapter: 'bedroom',
      justRestored: justRestored ? 'bedroom' : '',
      state,
      vr: justRestored ? (completedWasVR || xr.isPresenting()) : xr.isPresenting(),
      autoplay: true,
      config
    });
    lookControls.reset();
    xr.navigateSafely(dest, { preserveSession: true });
  }

  function inspect(customRay = null) {
    active = false;
    $('use').hidden = true;
    $('guide').hidden = true;

    if (!sceneReady || mode !== 'play' || !entries[stage] || spatialUI.isMenuOpen()) {
      wasActive = false;
      spatialUI.setFocus({});
      xr.highlightPrimaryRay(null, false);
      mobileControls.setInteractState({ active: false, label: '' });
      return;
    }

    const [obj, offset, radius] = entries[stage];
    spot.fromArray(offset);
    obj.localToWorld(spot);

    if (customRay) {
      originVec.copy(customRay.origin);
      direction.copy(customRay.direction).normalize();
    } else {
      camera.getWorldPosition(originVec);
      camera.getWorldDirection(direction);
    }

    delta.copy(spot).sub(originVec);
    const d = delta.length();
    const along = delta.dot(direction);
    const maxRange = xr.isPresenting() ? 2.55 : 1.92;
    const hitTol = xr.isPresenting() ? radius + d * 0.055 : radius + d * 0.035;

    if (along > 0) {
      active = d <= maxRange && delta.lengthSq() - along * along < hitTol ** 2;
    }

    if (active && !wasActive) {
      sfx.playFocusLock();
      xr.pulseHaptics('right', 0.16, 16);
    }
    wasActive = active;

    if (active) {
      $('use').hidden = false;
      $('use').lastElementChild.textContent = aims[stage][1];
      xr.highlightPrimaryRay(d, true);
      spatialUI.setFocus({ label: `扳机 / 伸手 · ${aims[stage][1]}`, worldPoint: spot.clone() });
      mobileControls.setInteractState({ active: true, label: aims[stage][1] });
    } else {
      xr.highlightPrimaryRay(null, false);
      spatialUI.setFocus({ guidePoint: spot.clone().add(new T.Vector3(0, 0.22, 0)) });
      mobileControls.setInteractState({ active: false, label: '' });
      if (!xr.isPresenting() && d < 4.5 && along > 0) {
        projected.copy(spot).project(camera);
        if (Math.abs(projected.x) < 0.98 && Math.abs(projected.y) < 0.94) {
          $('guide').hidden = false;
          $('guide').style.left = (50 + 50 * projected.x) + '%';
          $('guide').style.top = (50 - 50 * projected.y) + '%';
        }
      }
    }
  }

  function executeStageInteract(handSide = 'right') {
    xr.pulseHaptics('both', 0.52, 60);
    switch (stage) {
      case 'key':
        sfx.playBrassKeyPickup();
        brassKey.visible = false;
        pocket('黄铜钥匙');
        change('lock');
        break;
      case 'lock':
        sfx.playDrawerUnlockAndSlide();
        pocket('');
        change('opening');
        $('mission').textContent = '抽屉正缓缓拉开。';
        drawerTime = 0;
        break;
      case 'flowers':
        sfx.playBouquetPickup();
        holdingBouquet = true;
        attachBouquetForMode(handSide);
        pocket('一束向日葵');
        change('vase');
        break;
      case 'vase':
        sfx.playFlowersInVase();
        holdingBouquet = false;
        bottle.add(flowers);
        flowers.position.set(0, 0.126, 0);
        flowers.rotation.set(0, 1.93, -0.03);
        pocket('记忆信物 · 黄铜旧钥匙');
        change('finished');
        $('mission').textContent = '窗边的花已归位，记忆碎片稳定。';
        caption('记忆信物「黄铜旧钥匙」已归档，准备返回主展厅…', 3.0);
        state = markChapterRestored('bedroom');
        completedWasVR = xr.isPresenting();
        down.clear();
        finishTime = 0;
        shatterPlayed = false;
        break;
    }
  }

  function interact(customRay = null, handSide = 'right') {
    inspect(customRay);
    if (!active) return;
    executeStageInteract(handSide);
  }

  function stand(x, z) {
    if (x < -3.29 || x > 3.29 || z < 3.30 || z > 6.06 || obstacles.some(b => insideObstacle(x, z, b))) return false;
    return !insideObstacle(x, z, [-0.343, 0.343, 3.45, 3.55 + (chest?.drawer?.position?.z || 0)]);
  }

  function moveRig(dx, dz) {
    const p = playerRig.position;
    const dist = Math.hypot(dx, dz);
    if (dist < 1e-6) return;
    const n = Math.max(1, Math.ceil(dist / 0.045));
    const sx = p.x, sz = p.z;
    for (let i = 0; i < n; i++) {
      if (stand(p.x + dx / n, p.z)) p.x += dx / n;
      if (stand(p.x, p.z + dz / n)) p.z += dz / n;
    }
    sfx.accumulateStep(Math.hypot(p.x - sx, p.z - sz), 'wood');
  }

  function walkDesktop(dt) {
    const turn = Number(down.has('ArrowLeft')) - Number(down.has('ArrowRight'));
    if (turn) camera.rotation.y += turn * 1.65 * dt;
    const joy = mobileControls.getMove();
    const f = T.MathUtils.clamp(
      Number(down.has('KeyW') || down.has('ArrowUp')) - Number(down.has('KeyS') || down.has('ArrowDown')) + joy.y,
      -1,
      1
    );
    const s = T.MathUtils.clamp(Number(down.has('KeyD')) - Number(down.has('KeyA')) + joy.x, -1, 1);
    const mag = Math.hypot(f, s);
    if (mag < 0.001) return;
    const speed = (down.has('ShiftLeft') || down.has('ShiftRight')) ? 2.8 : 1.55;
    const t = (speed * dt * Math.min(1, mag)) / mag;
    const a = playerRig.rotation.y + camera.rotation.y;
    const dx = (s * Math.cos(a) - f * Math.sin(a)) * t;
    const dz = (-s * Math.sin(a) - f * Math.cos(a)) * t;
    moveRig(dx, dz);
  }

  let quality = null;

  function rebuildVRMenu() {
    const prefs = xr.getPrefs();
    spatialUI.setMenuConfig({
      title: '《阿尔勒的卧室》· VR 菜单',
      subtitle: '第一幅记忆画作 · 扳机选择',
      items: [
        { id: 'resume', label: '继续探索卧室', variant: 'primary', onClick: () => spatialUI.closeMenu() },
        { id: 'back', label: '返回第404号档案馆主展厅', onClick: () => returnToGallery(false) },
        {
          id: 'qual',
          label: `VR 3DGS 画质：${quality ? quality.getVRQualityLabel() : 'VR 均衡'}`,
          onClick: () => {
            if (!quality) return;
            const next = quality.cycleVRQuality();
            state = updateVRPrefs({ vrQuality: next });
            rebuildVRMenu();
          }
        },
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
          label: `音效：${sfx.muted ? '已静音' : '开启中'}`,
          onClick: () => {
            sfx.toggleMute();
            state.muted = sfx.muted;
            saveState(state);
            updateSfxBtn();
            rebuildVRMenu();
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

  const xr = createXRRig({
    renderer,
    scene,
    playerRig,
    camera,
    spatialUI,
    floorY: 0,
    desktopEyeHeight: entrance[1],
    moveSpeed: 1.65,
    sprintSpeed: 2.65,
    enableFlight: false,
    framebufferScaleFactor: 0.80,
    foveation: 0.85,
    vrPrefs: state.vrPrefs,
    onMoveDelta: (dx, dz) => {
      if (stage !== 'finished') moveRig(dx, dz);
    },
    onInteractRay: (ray, ctrl) => {
      if (mode === 'play') interact(ray, ctrl?.handedness || 'right');
    },
    onMenuToggle: isOpen => {
      if (isOpen) rebuildVRMenu();
    },
    onSessionChange: presenting => {
      quality?.setVRMode(presenting);
      if (presenting) {
        if (sceneReady) {
          play(true);
        } else {
          spatialUI.setTransition(1, '#f0c654', '#23354a');
          spatialUI.setLoadingBanner({ visible: true, stage: '第一阶段 · 童年与青年', title: '《阿尔勒的卧室》', subtitle: '正在加载记忆场景，请稍候…' });
        }
        attachBouquetForMode();
        rebuildVRMenu();
      } else {
        attachBouquetForMode();
        quality?.resize();
      }
    },
    onProximityTouch: (handPos, ctrl) => {
      if (!sceneReady || mode !== 'play' || proximityLock > 0 || !entries[stage]) return;
      const [obj, offset] = entries[stage];
      spot.fromArray(offset);
      obj.localToWorld(spot);
      if (handPos.distanceTo(spot) < 0.28) {
        proximityLock = 0.75;
        executeStageInteract(ctrl?.handedness || 'right');
      }
    }
  });

  // 立即消费早期 sessiongranted（避免加载期间丢失 VR 会话！）
  xr.consumeEarlySessionGranted();

  const spark = new SparkRenderer(createCrispSparkOptions(renderer, 'indoor'));
  scene.add(spark);
  quality = installQualityController({
    spark,
    camera,
    renderer,
    initialVRQuality: state.vrPrefs?.vrQuality || 'balanced',
    onNotice: msg => caption(msg, 2.6)
  });
  quality.setVRMode(xr.isPresenting());
  window.addEventListener('resize', quality.resize);

  $('opening').textContent = '正在读取《阿尔勒的卧室》3DGS 高斯扫描…';
  const scan = new SplatMesh({ url: ASSET_BEDROOM_PLY, lod: true, nonLod: true });
  scan.matrixAutoUpdate = false;
  scan.matrix.set(...scanRows.flat());
  scene.add(scan);

  // 启动先导渲染循环，保证即便下载大文件期间 VR 头显画面也稳定刷新
  renderer.setAnimationLoop(time => {
    const dt = 0.016;
    if (xr.isPresenting()) {
      xr.update(dt, time * 0.001);
    }
    renderer.render(scene, camera);
  });

  await scan.initialized;
  if (!scan.numSplats) throw Error('没有读到高斯点。');

  scene.add(new T.HemisphereLight(0xfff0ce, 0x949eaf, 2.1));
  const sun = new T.DirectionalLight(0xffedc4, 2.1);
  sun.position.set(-3.5, 4, 5.2);
  scene.add(sun);

  brassKey = key();
  chest = cabinet();
  bottle = vase();
  flowers = bouquet();
  brassKey.position.set(-2.10, 0.700, 3.78);
  chest.root.position.set(0, 0.038, 3.335);
  bottle.position.set(-3.04, 0.758, 5.55);
  flowers.position.set(-0.226, 0.597, 0.084);
  flowers.rotation.set(-1.13, 0, -Math.PI / 2 + 0.06);
  chest.drawer.add(flowers);
  scene.add(brassKey, chest.root, bottle);

  entries = {
    key: [brassKey, [0, 0.01, 0], 0.22],
    lock: [chest.drawer, [0, 0.65, 0.242], 0.28],
    flowers: [flowers, [0, 0.27, 0], 0.22],
    vase: [bottle, [0, 0.16, 0], 0.24]
  };
  sceneReady = true;

  xr.detectSupport().then(supported => {
    if (supported) {
      $('vrBtn').hidden = false;
      $('pauseVrBtn').hidden = false;
      if (fromVR) {
        $('vrBtn').textContent = '继续 VR 模式走进卧室（推荐）';
        $('vrBtn').classList.add('primary-vr');
      }
    }
  });

  const lookControls = createLookControls({
    canvas,
    camera,
    pitchLimit: 1.48,
    canLook: () => mode === 'play' && stage !== 'finished' && !xr.isPresenting(),
    onUserActivity: () => sfx.unlock(),
    onClickInteract: () => {
      if (xr.isSimPreview() && spatialUI.isMenuOpen()) {
        spatialUI.triggerMenuClick({
          origin: camera.getWorldPosition(new T.Vector3()),
          direction: camera.getWorldDirection(new T.Vector3())
        });
        return;
      }
      interact();
    },
    onFallbackNotice: msg => caption(msg, 3.6)
  });

  function pause() {
    if (mode !== 'play' || stage === 'finished') return;
    if (xr.isPresenting()) {
      rebuildVRMenu();
      spatialUI.toggleMenu(renderer.xr.getCamera(camera));
      return;
    }
    sfx.playPause(true);
    mode = 'pause';
    down.clear();
    lookControls.reset();
    $('pause').hidden = false;
    $('hud').hidden = true;
    $('resume').focus();
  }

  function play(fromXR = false) {
    const wasPaused = mode === 'pause';
    sfx.unlock();
    if (wasPaused) sfx.playPause(false);
    mode = 'play';
    spatialUI.setLoadingBanner({ visible: false });
    spatialUI.setTransition(0);
    $('cover').hidden = true;
    $('pause').hidden = true;
    $('hud').hidden = fromXR;
    canvas.focus();
  }

  $('enter').onclick = () => play(false);
  $('resume').onclick = () => play(false);
  $('vrBtn')?.addEventListener('click', () => xr.toggleVR());
  $('pauseVrBtn')?.addEventListener('click', () => xr.toggleVR());
  $('coverBack')?.addEventListener('click', () => returnToGallery(false));
  $('backGallery')?.addEventListener('click', () => returnToGallery(false));

  document.addEventListener('keydown', e => {
    if (e.code === 'F2' && !e.repeat) {
      e.preventDefault();
      $('stats').hidden = !$('stats').hidden;
    }
    if (e.code === 'KeyM' && !e.repeat && mode !== 'menu') {
      sfx.toggleMute();
      state.muted = sfx.muted;
      saveState(state);
      updateSfxBtn();
      return;
    }
    if (mode !== 'play') return;
    sfx.unlock();
    down.add(e.code);
    if (e.code.startsWith('Arrow')) e.preventDefault();
    if (e.repeat) return;
    if (e.code === 'KeyV') {
      const on = xr.toggleSimPreview();
      if (on) rebuildVRMenu();
      caption(on ? '3D 空间 VR HUD 预览：开（按 B 打开 VR 菜单）' : '3D 空间 VR HUD 预览：关', 2.4);
      return;
    }
    if (e.code === 'KeyB' && xr.isSimPreview()) {
      rebuildVRMenu();
      spatialUI.toggleMenu(camera);
      return;
    }
    if (e.code === 'KeyL') {
      sfx.playUiClick();
      lookControls.toggleLock();
      return;
    }
    if (e.code === 'KeyE') interact();
    if (e.code === 'Escape') pause();
  });
  document.addEventListener('keyup', e => down.delete(e.code));
  window.addEventListener('blur', () => { down.clear(); lookControls.reset(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden && !xr.isPresenting()) pause(); });

  let prev = 0, frames = 0, elapsed = 0, slow = 0;
  change('key');
  rebuildVRMenu();
  $('opening').textContent = '正在显现卧室的光线…';

  renderer.setAnimationLoop(time => {
    const raw = (time - (prev || time)) / 1000;
    const dt = Math.min(0.09, raw);
    prev = time;
    const timeSec = time * 0.001;

    if (proximityLock > 0) proximityLock -= dt;

    let xrRay = null;
    mobileControls.setVisible(mode === 'play' && stage !== 'finished' && !xr.isPresenting() && !spatialUI.isMenuOpen());
    if (mode === 'play') {
      xrRay = xr.update(dt, timeSec);
      if (!xr.isPresenting() && stage !== 'finished' && !spatialUI.isMenuOpen()) {
        walkDesktop(dt);
      }
      if (stage === 'opening') {
        drawerTime = Math.min(1, drawerTime + dt * 1.35);
        const shift = 0.34 * (0.5 - 0.5 * Math.cos(drawerTime * Math.PI));
        const p = playerRig.position;
        if (insideObstacle(p.x, p.z, [-0.343, 0.343, 3.45, 3.55 + shift])) p.z = 3.55 + shift + 0.142;
        chest.drawer.position.z = shift;
        if (drawerTime >= 1) change('flowers');
      }
      if (captionTime > 0 && (captionTime -= dt) <= 0) $('caption').textContent = '';
      if (stage === 'finished') {
        finishTime += dt;
        if (finishTime > 1.3) {
          $('transition').hidden = false;
          if (!shatterPlayed) {
            shatterPlayed = true;
            sfx.playRoomShatterReturn();
          }
          spatialUI.setTransition(T.MathUtils.clamp((finishTime - 1.3) / 1.5, 0, 1), '#f0c654', '#23354a');
        }
        if (finishTime > 2.9) {
          mode = 'leaving';
          returnToGallery(true);
          return;
        }
      }
    } else if (xr.isPresenting()) {
      xr.update(dt, timeSec);
    }

    camera.updateMatrixWorld();
    inspect(xrRay);
    renderer.render(scene, camera);

    if (mode === 'menu' && $('enter').disabled && spark.activeSplats > 0 && spark.orderingTexture) {
      $('enter').disabled = false;
      if ($('vrBtn')) $('vrBtn').disabled = false;
      if (xr.isPresenting()) {
        play(true);
      } else if (autoPlay && !autoEntered) {
        // 自动跳过场景间过渡封面页（若为 VR 跳转但浏览器未自动交接则仍保留直入 VR 按钮）
        autoEntered = true;
        if (!fromVR || !xr.isSupported()) {
          play(false);
        } else {
          $('opening').textContent = '卧室已就绪 · 点击上方按钮直接续接 VR 模式';
        }
      } else {
        $('opening').textContent = '午后的光，落在一间安静的卧室里。';
      }
    }

    frames++;
    elapsed += raw;
    if (elapsed > 1) {
      const fps = frames / elapsed;
      if (mode === 'play' && fps < (xr.isPresenting() ? 40 : 15)) slow++;
      else slow = 0;
      if (slow >= 3) {
        quality.gentleFpsGuard(fps);
        slow = 0;
      }
      if (!$('stats').hidden) {
        $('stats').textContent = `FPS ${Math.round(fps)} · ${scan.numSplats.toLocaleString()} splats · ${xr.isPresenting() ? 'VR' : 'Desktop'}`;
      }
      frames = 0;
      elapsed = 0;
    }
  });

  return { camera, scene, playerRig, xr };
}
