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
import { createLookControls } from '../vendor/vr-kit/lookControls.js';
import { ArchiveSFX, bindButtonClicks } from '../vendor/vr-kit/sfx.js';
import { NATURAL_VERTICAL_FOV, createCrispSparkOptions, installQualityController } from '../vendor/vr-kit/splatQuality.js';
import { createSpatialVRUI } from '../vendor/vr-kit/spatialUi.js';
import { createXRRig } from '../vendor/vr-kit/xrRig.js';

const $ = id => document.getElementById(id);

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

export async function start() {
  const config = await loadProjectConfig();
  const ctx = bootstrapArchiveContext({ isHub: false, config });
  let state = ctx.state;
  const { fromVR } = ctx;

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

  // 初始化朝向第一视角目标
  {
    const dx = firstLook[0] - entrance[0];
    const dy = firstLook[1] - entrance[1];
    const dz = firstLook[2] - entrance[2];
    camera.rotation.y = Math.atan2(-dx, -dz);
    camera.rotation.x = T.MathUtils.clamp(Math.atan2(dy, Math.hypot(dx, dz)), -1.2, 1.2);
  }

  const spark = new SparkRenderer(createCrispSparkOptions(renderer, 'indoor'));
  scene.add(spark);

  const spatialUI = createSpatialVRUI({ scene, theme: 'dark' });

  const quality = installQualityController({
    spark,
    camera,
    renderer,
    initialVRQuality: state.vrPrefs?.vrQuality || 'balanced',
    onNotice: msg => caption(msg, 2.6)
  });
  window.addEventListener('resize', quality.resize);

  $('opening').textContent = '正在读取《阿尔勒的卧室》3DGS 高斯扫描…';
  const scan = new SplatMesh({ url: './assets/bedroom.ply?v=3', lod: true, nonLod: true });
  scan.matrixAutoUpdate = false;
  scan.matrix.set(...scanRows.flat());
  scene.add(scan);
  await scan.initialized;
  if (!scan.numSplats) throw Error('没有读到高斯点。');

  scene.add(new T.HemisphereLight(0xfff0ce, 0x949eaf, 2.1));
  const sun = new T.DirectionalLight(0xffedc4, 2.1);
  sun.position.set(-3.5, 4, 5.2);
  scene.add(sun);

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
  scene.add(brassKey, chest.root, bottle);

  const entries = {
    key: [brassKey, [0, 0.01, 0], 0.22],
    lock: [chest.drawer, [0, 0.65, 0.242], 0.28],
    flowers: [flowers, [0, 0.27, 0], 0.22],
    vase: [bottle, [0, 0.16, 0], 0.24]
  };

  const sfx = new ArchiveSFX('room');
  sfx.setMuted(Boolean(state.muted));
  bindButtonClicks(sfx);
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

  const down = new Set();
  const spot = new T.Vector3();
  const direction = new T.Vector3();
  const originVec = new T.Vector3();
  const delta = new T.Vector3();
  const projected = new T.Vector3();

  function syncSpatialHUD() {
    const m = aims[stage]
      ? aims[stage][0]
      : stage === 'opening'
      ? '抽屉正缓缓拉开…'
      : '窗边的向日葵已归位，记忆信物已归档！';
    spatialUI.setMission({
      title: '子项目 I · 《阿尔勒的卧室》VR',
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

  function attachBouquetForMode() {
    if (!holdingBouquet) return;
    if (xr.isPresenting()) {
      const anchor = xr.getHandAnchor('right');
      anchor.add(flowers);
      flowers.position.set(0.01, -0.04, -0.10);
      flowers.rotation.set(0.45, 0.25, -0.15);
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
      config
    });
    lookControls.reset();
    xr.navigateSafely(dest);
  }

  function inspect(customRay = null) {
    active = false;
    $('use').hidden = true;
    $('guide').hidden = true;

    if (mode !== 'play' || !entries[stage] || spatialUI.isMenuOpen()) {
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
    } else {
      xr.highlightPrimaryRay(null, false);
      spatialUI.setFocus({ guidePoint: spot.clone().add(new T.Vector3(0, 0.22, 0)) });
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

  function executeStageInteract() {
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
        attachBouquetForMode();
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
        caption('记忆信物「黄铜旧钥匙」已归档，准备跃迁返回主展厅…', 3.4);
        state = markChapterRestored('bedroom');
        completedWasVR = xr.isPresenting();
        down.clear();
        finishTime = 0;
        shatterPlayed = false;
        break;
    }
  }

  function interact(customRay = null) {
    inspect(customRay);
    if (!active) return;
    executeStageInteract();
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

  function walkDesktop(dt) {
    const turn = Number(down.has('ArrowLeft')) - Number(down.has('ArrowRight'));
    if (turn) camera.rotation.y += turn * 1.65 * dt;
    const f = Number(down.has('KeyW') || down.has('ArrowUp')) - Number(down.has('KeyS') || down.has('ArrowDown'));
    const s = Number(down.has('KeyD')) - Number(down.has('KeyA'));
    if (!f && !s) return;
    const speed = (down.has('ShiftLeft') || down.has('ShiftRight')) ? 2.8 : 1.55;
    const t = speed * dt / Math.hypot(f, s);
    const a = playerRig.rotation.y + camera.rotation.y;
    const dx = (s * Math.cos(a) - f * Math.sin(a)) * t;
    const dz = (-s * Math.sin(a) - f * Math.cos(a)) * t;
    moveRig(dx, dz);
  }

  function rebuildVRMenu() {
    const prefs = xr.getPrefs();
    spatialUI.setMenuConfig({
      title: '《阿尔勒的卧室》· VR 菜单',
      subtitle: '独立子项目 I (8441/8041) · 扳机选择',
      items: [
        { id: 'resume', label: '继续探索卧室', variant: 'primary', onClick: () => spatialUI.closeMenu() },
        { id: 'back', label: '返回第404号档案馆主展厅', onClick: () => returnToGallery(false) },
        {
          id: 'qual',
          label: `VR 3DGS 画质：${quality.getVRQualityLabel()}`,
          onClick: () => {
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
    onInteractRay: ray => {
      if (mode === 'play') interact(ray);
    },
    onMenuToggle: isOpen => {
      if (isOpen) rebuildVRMenu();
    },
    onSessionChange: presenting => {
      quality.setVRMode(presenting);
      if (presenting) {
        play(true);
        attachBouquetForMode();
        rebuildVRMenu();
        caption('已进入《阿尔勒的卧室》VR 模式 · 按 Y/B 可随时呼出菜单返回展厅', 4.2);
      } else {
        attachBouquetForMode();
        quality.resize();
      }
    },
    onProximityTouch: handPos => {
      if (mode !== 'play' || proximityLock > 0 || !entries[stage]) return;
      const [obj, offset] = entries[stage];
      spot.fromArray(offset);
      obj.localToWorld(spot);
      if (handPos.distanceTo(spot) < 0.28) {
        proximityLock = 0.75;
        executeStageInteract();
      }
    }
  });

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
        if (finishTime > 1.5) {
          $('transition').hidden = false;
          if (!shatterPlayed) {
            shatterPlayed = true;
            sfx.playRoomShatterReturn();
          }
          spatialUI.setTransition(T.MathUtils.clamp((finishTime - 1.5) / 1.7, 0, 1), '#f0c654', '#23354a');
        }
        if (finishTime > 3.3) {
          mode = 'leaving';
          returnToGallery(true);
          return;
        }
      }
    }

    camera.updateMatrixWorld();
    inspect(xrRay);
    renderer.render(scene, camera);

    if (mode === 'menu' && $('enter').disabled && spark.activeSplats > 0 && spark.orderingTexture) {
      $('opening').textContent = fromVR
        ? '午后的光已就绪 · 请点击「继续 VR 模式走进卧室」'
        : '午后的光，落在一间安静的卧室里。';
      $('enter').disabled = false;
      if ($('vrBtn')) $('vrBtn').disabled = false;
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
