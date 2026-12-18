import * as THREE from 'three';
import { SparkRenderer, SplatMesh } from '@sparkjsdev/spark';
import { CAL, installDoorOpening } from './calibration.js';
import { loadPatron, makePot, makeCup, makeRing, makeDoor, makeDoorwayFrame } from './models.js?v=20261201-2048';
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

const el = id => document.getElementById(id);
const clamp = THREE.MathUtils.clamp;
const up = new THREE.Vector3(0, 1, 0);
const keys = new Set();
const scanFile = new URL('../assets/01-splats-1(1).spz?v=21', import.meta.url).href;

const instructions = {
  door: '沿右侧人行道绕过街角，推开酒馆侧门。',
  enter: '跨过门槛，走进酒馆。',
  greet: '走到吧台前，和里面的女士说话。',
  pot: '在吧台上找到并拿起咖啡壶。',
  cup: '把热咖啡倒进她面前的白瓷杯。',
  pouring: '正在为她倒一杯热咖啡…',
  company: '回到杯子前，隔着吧台陪她一会儿。',
  hands: '轻轻握住她的左手与右手（可直接伸出双控制器覆上她掌心）。',
  ring: '收下她留在吧台上的素圈银戒指。',
  end: '素圈银戒指已归档，正在返回第404号档案馆…'
};

function insidePolygon(x, z, polygon) {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [ax, az] = polygon[i], [bx, bz] = polygon[j];
    if ((az > z) !== (bz > z) && x < (bx - ax) * (z - az) / (bz - az) + ax) inside = !inside;
  }
  return inside;
}

function pointSegmentDistance(x, z, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az;
  const t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1), 0, 1);
  return Math.hypot(x - ax - t * dx, z - az - t * dz);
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
 * 在主展厅活跃 VR 会话内无缝热挂载《夜游者》子项目（零退出 VR、零过渡封面页）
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
  const subScene = new THREE.Scene();
  subScene.background = new THREE.Color(0x111816);

  subScene.add(new THREE.HemisphereLight(0xffead3, 0x89725c, 1.75));
  const keyLight = new THREE.DirectionalLight(0xffe7c3, 2.0);
  keyLight.position.set(-3, 7, 4);
  subScene.add(keyLight);

  onProgress?.('正在加载《夜游者》深夜街角 3DGS 与吧台女士…');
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

  const scan = new SplatMesh({ url: scanFile, lod: true, nonLod: true, enableLod: true });
  scan.matrixAutoUpdate = false;
  scan.matrix.fromArray(CAL.scanMatrix);
  scan.matrixWorldNeedsUpdate = true;
  subScene.add(scan);

  const [, patron] = await Promise.all([scan.initialized, loadPatron()]);
  if (!scan.numSplats) throw new Error('未读取到高斯点。');
  installDoorOpening(scan, subScene);

  const place = (object, anchor) => {
    object.position.fromArray(anchor.position);
    object.rotation.y = anchor.yaw || 0;
    subScene.add(object);
    return object;
  };
  const door = place(makeDoor(CAL.door.width, CAL.door.height), CAL.door);
  subScene.add(makeDoorwayFrame(CAL.door, CAL.floorY));
  const woman = place(patron, CAL.woman);
  const pot = place(makePot(), CAL.pot);
  const cup = place(makeCup(), CAL.cup);
  const ring = place(makeRing(), CAL.ring);
  ring.visible = false;

  const stream = new THREE.Mesh(
    new THREE.CylinderGeometry(0.009, 0.012, 1, 12),
    new THREE.MeshStandardMaterial({ color: 0x4e230e, roughness: 0.32 })
  );
  stream.visible = false;
  subScene.add(stream);

  const lamp = new THREE.PointLight(0xffbc72, 0, 6, 1.5);
  lamp.position.copy(cup.position).add(new THREE.Vector3(0.12, 1.4, 0.25));
  subScene.add(lamp);

  const hands = woman.userData.hands;
  const sfx = new ArchiveSFX('cafe');
  sfx.setMuted(Boolean(state.muted));

  let offeringHands = false;
  let indoor = false;
  let lastFocusId = null;
  let step = 'door';
  let dialogue = [];
  let dialogueDone = null;
  let dialogueActive = false;
  let doorProgress = 0;
  let pourTime = 0;
  let open = false;
  let left = false;
  let right = false;
  let holdingPot = false;
  let proximityLock = 0;
  let endTimer = 0;
  let finished = false;
  let leaving = false;
  let disposed = false;

  const vector = new THREE.Vector3();
  const facing = new THREE.Vector3();
  const originVec = new THREE.Vector3();
  const endVec = new THREE.Vector3();
  const playerRadius = 0.17;
  const doorYaw = CAL.door.yaw || 0;
  const doorTurn = CAL.door.openAngle ?? -Math.PI * 0.5;
  const [hx, , hz] = CAL.door.position;
  const width = CAL.door.width;

  const panelDepth = (x, z) => Math.sin(doorYaw) * (x - hx) + Math.cos(doorYaw) * (z - hz);
  const panelAlong = (x, z) => Math.cos(doorYaw) * (x - hx) - Math.sin(doorYaw) * (z - hz);
  const footprint = [[0, 0], [playerRadius, 0], [-playerRadius, 0], [0, playerRadius], [0, -playerRadius]];

  function canStand(x, z) {
    if (!CAL.walkable.some(p => insidePolygon(x, z, p))) return false;
    for (const [dx, dz] of footprint) {
      const sx = x + dx, sz = z + dz;
      if (CAL.obstacles.some(p => insidePolygon(sx, sz, p))) return false;
    }
    const a = door.rotation.y;
    return pointSegmentDistance(x, z, hx, hz, hx + width * Math.cos(a), hz - width * Math.sin(a)) > playerRadius + 0.018;
  }

  function syncSpatialHUD() {
    let sub = holdingPot ? '手持：热咖啡壶（走到白瓷杯前倒咖啡）' : '左摇杆行走 · 右转向 · 扳机或伸手交互';
    if (step === 'hands') {
      sub = left ? '已握住左手 · 请再轻握她的右手' : right ? '已握住右手 · 请再轻握她的左手' : '伸出双手轻触她的掌心，或分别用射线点选';
    }
    spatialUI.setMission({
      title: '《夜游者》VR',
      mission: instructions[step] || '',
      sub,
      hint: 'Y / B 键打开 VR 菜单'
    });
  }

  function setStep(next) {
    step = next;
    syncSpatialHUD();
  }

  function moveRig(dx, dz) {
    const p = playerRig.position;
    const oldX = p.x, oldZ = p.z;
    const increments = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.06));
    for (let i = 0; i < increments; i++) {
      const nx = p.x + dx / increments;
      const nz = p.z + dz / increments;
      if (canStand(nx, p.z)) p.x = nx;
      if (canStand(p.x, nz)) p.z = nz;
      if (step === 'enter') {
        const before = panelDepth(oldX, oldZ), after = panelDepth(p.x, p.z);
        if (before * after <= 0 && Math.abs(before - after) > 0.000001) {
          const t = before / (before - after);
          const along = panelAlong(oldX + (p.x - oldX) * t, oldZ + (p.z - oldZ) * t);
          if (along >= -0.12 && along <= width + 0.12) {
            indoor = true;
            sfx.setCafeIndoor(true);
            setStep('greet');
          }
        }
      }
    }
    sfx.accumulateStep(Math.hypot(p.x - oldX, p.z - oldZ), indoor ? 'wood' : 'pavement');
  }

  function nextLine() {
    if (!dialogue.length) {
      dialogueActive = false;
      spatialUI.setDialogue({ visible: false });
      const done = dialogueDone;
      dialogueDone = null;
      done?.();
      return;
    }
    dialogueActive = true;
    sfx.playDialogueAdvance();
    const [speaker, text] = dialogue.shift();
    spatialUI.setDialogue({ visible: true, speaker, text, tip: '扣动扳机键 / 按 A 继续' });
  }

  function say(lines, done) {
    dialogue = [...lines];
    dialogueDone = done;
    nextLine();
  }

  function finish() {
    state = markChapterRestored('nighthawks');
    onStateUpdate?.(state);
    sfx.playInkTideFade();
    xr.pulseHaptics('both', 0.65, 110);
    finished = true;
    endTimer = 0;
    spatialUI.showToast('素圈银戒指已归档！墨色正在退去，正在无缝返回主展厅…', 3.0);
  }

  function restore() {
    sfx.playWarmthRestore();
    xr.pulseHaptics('both', 0.72, 120);
    lamp.intensity = 3;
    ring.visible = true;
    setStep('ring');
    say([
      ['档案记录', '你的手轻轻覆在她的手背上。'],
      ['档案记录', '暖黄色的灯光重新亮起。她终于抬起头，对你露出微笑。']
    ]);
  }

  function use(id) {
    xr.pulseHaptics('both', 0.45, 50);
    switch (id) {
      case 'door':
        sfx.playCafeDoorOpen();
        open = true;
        setStep('enter');
        break;
      case 'greet':
        say(
          [
            ['档案记录', '她低着头，像是没有听见你进来。'],
            ['吧台旁的女士', '你还记得，我喝咖啡从来不加糖吗？']
          ],
          () => setStep('pot')
        );
        break;
      case 'pot': {
        sfx.playCoffeePotPickup();
        holdingPot = true;
        const anchor = xr.isPresenting() ? xr.getHandAnchor('right') : camera;
        anchor.add(pot);
        if (xr.isPresenting()) {
          // 咖啡壶手柄贴合掌心，壶嘴朝正前方 (-Z) 便于倾倒
          pot.position.set(0, -0.15, -0.07);
          pot.rotation.set(-0.14, Math.PI * 0.5, 0);
        } else {
          pot.position.set(0.23, -0.22, -0.48);
          pot.rotation.set(0, -0.55, -0.12);
        }
        setStep('cup');
        break;
      }
      case 'cup':
        sfx.playCoffeePour();
        holdingPot = false;
        subScene.add(pot);
        pot.rotation.set(0, 0, 0);
        pourTime = 0;
        setStep('pouring');
        break;
      case 'company':
        offeringHands = true;
        say(
          [
            ['档案记录', '她隔着吧台，缓缓向你伸出双手。'],
            ['吧台旁的女士', '可以再陪我一会儿吗？']
          ],
          () => setStep('hands')
        );
        break;
      case 'left':
      case 'right':
        if (id === 'left') left = true;
        else right = true;
        if (left && right) {
          restore();
        } else {
          sfx.playHoldOneHand();
          spatialUI.showToast(left ? '再轻轻握住她的右手。' : '再轻轻握住她的左手。', 2.8);
          syncSpatialHUD();
        }
        break;
      case 'ring':
        sfx.playSilverRingPickup();
        ring.visible = false;
        setStep('end');
        say(
          [
            ['吧台旁的女士', '没关系的，忘了我也没关系。'],
            ['档案记录', '你低头看见吧台上留下的银戒指。'],
            ['档案记录', '有些爱，即使记忆消失，也仍然存在。']
          ],
          finish
        );
        break;
    }
  }

  const spot = (id, object, offset, label, zone = 0.24, range = 2.6) => ({
    id,
    object,
    offset: new THREE.Vector3(...offset),
    label,
    zone,
    range,
    point: new THREE.Vector3()
  });

  const targets = {
    door: spot('door', door, [width * 0.72, CAL.door.height * 0.5, 0], '推开酒馆的门', width * 0.55, 3.1),
    greet: spot('greet', woman, [0, 1.44, 0], '和她说话', 0.52, 2.8),
    pot: spot('pot', pot, [0, 0.13, 0], '拿起咖啡壶', 0.26, 2.6),
    cup: spot('cup', cup, [0, 0.06, 0], '倒一杯热咖啡', 0.26, 2.6),
    company: spot('company', woman, [0, 1.44, 0], '陪她一会儿', 0.52, 2.8),
    left: spot('left', hands.left, [0, 0, 0], '握住她的左手', 0.22, 2.4),
    right: spot('right', hands.right, [0, 0, 0], '握住她的右手', 0.22, 2.4),
    ring: spot('ring', ring, [0, 0.082, 0], '收起素圈银戒指', 0.26, 2.5)
  };

  let focus = null;
  function updateTargets(customRay) {
    focus = null;
    if (finished || leaving || dialogueActive || spatialUI.isMenuOpen()) {
      spatialUI.setFocus({});
      xr.highlightPrimaryRay(null, false);
      return;
    }
    let best = Infinity, bestDist = Infinity, guide = null, guideDistance = Infinity;
    if (customRay) {
      originVec.copy(customRay.origin);
      facing.copy(customRay.direction).normalize();
    } else {
      camera.getWorldPosition(originVec);
      camera.getWorldDirection(facing);
    }

    for (const target of Object.values(targets)) {
      if (step === 'hands' ? !((target.id === 'left' && !left) || (target.id === 'right' && !right)) : target.id !== step) continue;
      target.point.copy(target.offset);
      target.object.localToWorld(target.point);
      vector.copy(target.point).sub(originVec);
      const distance = vector.length();
      const along = vector.dot(facing);
      if (along > 0) {
        const miss = Math.sqrt(Math.max(0, distance * distance - along * along));
        const tol = target.zone + distance * 0.055;
        if (distance < target.range && miss < tol && miss < best) {
          focus = target;
          best = miss;
          bestDist = distance;
        }
      }
      if (distance < 7.5 && distance < guideDistance) {
        guide = target;
        guideDistance = distance;
      }
    }

    const focusId = focus ? focus.id : null;
    if (focusId && focusId !== lastFocusId) {
      sfx.playFocusLock();
      xr.pulseHaptics('right', 0.16, 16);
    }
    lastFocusId = focusId;

    if (focus) {
      xr.highlightPrimaryRay(bestDist, true);
      spatialUI.setFocus({ label: `扳机 / 伸手 · ${focus.label}`, worldPoint: focus.point.clone() });
    } else {
      xr.highlightPrimaryRay(null, false);
      spatialUI.setFocus({ guidePoint: guide ? guide.point.clone().add(new THREE.Vector3(0, 0.22, 0)) : null });
    }
  }

  function pour(dt) {
    pourTime += dt;
    const tilt = Math.sin(Math.min(1, pourTime / 1.65) * Math.PI) * 0.98;
    pot.rotation.set(0, 0, -tilt);
    pot.position.copy(cup.position).add(vector.set(-0.22, 0.18 + 0.04 * tilt, 0));
    const spout = pot.localToWorld(vector.set(0.095, 0.2, 0));
    endVec.copy(cup.position);
    endVec.y += 0.075;
    stream.position.copy(spout).add(endVec).multiplyScalar(0.5);
    stream.scale.y = spout.distanceTo(endVec);
    stream.quaternion.setFromUnitVectors(up, spout.sub(endVec).normalize());
    stream.visible = tilt > 0.4;
    if (pourTime > 0.8) cup.userData.liquid.visible = true;
    if (pourTime >= 1.65) {
      stream.visible = false;
      pot.position.fromArray(CAL.pot.position);
      pot.rotation.set(0, CAL.pot.yaw || 0, 0);
      setStep('company');
      say([['档案记录', '热咖啡的香气在空气中散开。她的肩膀轻轻动了一下。']]);
    }
  }

  function rebuildVRMenu() {
    const prefs = xr.getPrefs();
    spatialUI.setMenuConfig({
      title: '《夜游者》· VR 菜单',
      subtitle: '第三幅记忆画作 · 扳机选择',
      items: [
        { id: 'resume', label: '继续酒馆体验', variant: 'primary', onClick: () => spatialUI.closeMenu() },
        { id: 'back', label: '无缝返回主展厅（不退出 VR）', onClick: () => { spatialUI.closeMenu(); leaving = true; onReturn?.({ fromChapter: 'nighthawks', justRestored: false }); } },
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

  function interact(customRay) {
    if (finished || leaving) return;
    if (dialogueActive) { nextLine(); return; }
    updateTargets(customRay);
    if (focus) use(focus.id);
  }

  function activate() {
    subScene.add(playerRig);
    spatialUI.attachToScene(subScene);
    spatialUI.setTheme('dark');
    const dx = CAL.lookAt[0] - CAL.spawn[0];
    const dz = CAL.lookAt[2] - CAL.spawn[2];
    const yaw = Math.atan2(-dx, -dz);
    xr.recenterRig([CAL.spawn[0], CAL.floorY, CAL.spawn[2]], yaw);
    xr.setProfile({
      floorY: CAL.floorY,
      desktopEyeHeight: CAL.spawn[1] - CAL.floorY,
      moveSpeed: 1.9,
      sprintSpeed: 3.1,
      enableFlight: false,
      onMoveDelta: (mx, mz) => { if (!dialogueActive && step !== 'pouring' && !finished) moveRig(mx, mz); },
      onFlyDelta: null,
      onInteractRay: customRay => interact(customRay),
      onAdvanceDialogue: () => { if (dialogueActive) nextLine(); },
      onMenuToggle: isOpen => { if (isOpen) rebuildVRMenu(); },
      onProximityTouch: handPos => {
        if (finished || leaving || dialogueActive || proximityLock > 0) return;
        const touchables = step === 'hands'
          ? [(!left ? targets.left : null), (!right ? targets.right : null)].filter(Boolean)
          : (step === 'door' || step === 'pot' || step === 'cup' || step === 'ring')
          ? [targets[step]]
          : [];
        for (const t of touchables) {
          t.point.copy(t.offset);
          t.object.localToWorld(t.point);
          const radius = t.id === 'door' ? 0.55 : t.id === 'cup' ? 0.34 : 0.28;
          if (handPos.distanceTo(t.point) < radius) {
            proximityLock = 0.65;
            use(t.id);
            return;
          }
        }
      }
    });
    sfx.unlock();
    setStep('door');
    rebuildVRMenu();
  }

  function update(dt, timeSec, xrRay) {
    if (disposed) return;
    if (proximityLock > 0) proximityLock -= dt;

    if (!finished) {
      const bow = step === 'greet' || step === 'pouring' || step === 'company' || step === 'hands';
      const lift = offeringHands && (step === 'company' || step === 'hands');
      woman.userData.pose(dt, Number(bow), Number(lift));
      if (open && doorProgress < 1) {
        doorProgress = Math.min(1, doorProgress + dt * 1.5);
        door.rotation.y = doorYaw + doorTurn * (1 - Math.cos(doorProgress * Math.PI)) / 2;
      }
      if (step === 'pouring') pour(dt);
      if (ring.visible) ring.userData.update?.(dt, timeSec);
    } else if (!leaving) {
      endTimer += dt;
      spatialUI.setTransition(clamp((endTimer - 0.9) / 1.6, 0, 1), '#e8a855', '#173832');
      if (endTimer >= 2.6) {
        leaving = true;
        onReturn?.({ fromChapter: 'nighthawks', justRestored: true });
        return;
      }
    }

    camera.updateMatrixWorld();
    updateTargets(xrRay);
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    xr.clearHeldObjects();
    if (holdingPot) camera.remove(pot);
    sfx.dispose();
    try { scan.dispose(); } catch {}
    try { spark.dispose(); } catch {}
    subScene.remove(playerRig);
    disposeSceneResources(subScene, new Set([playerRig, spatialUI.root]));
  }

  return { scene: subScene, activate, update, dispose, moveRig, onClickInteract: () => interact(null) };
}

export async function startGame() {
  const config = await loadProjectConfig();
  const ctx = bootstrapArchiveContext({ isHub: false, config });
  let state = ctx.state;
  const { fromVR, autoPlay } = ctx;

  const canvas = el('view');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x111816);

  const desktopEyeHeight = CAL.spawn[1] - CAL.floorY;
  const playerRig = new THREE.Group();
  playerRig.position.set(CAL.spawn[0], CAL.floorY, CAL.spawn[2]);
  scene.add(playerRig);

  const camera = new THREE.PerspectiveCamera(NATURAL_VERTICAL_FOV, 1, 0.05, 450);
  camera.rotation.order = 'YXZ';
  camera.position.set(0, desktopEyeHeight, 0);
  playerRig.add(camera);

  {
    const dx = CAL.lookAt[0] - CAL.spawn[0];
    const dy = CAL.lookAt[1] - CAL.spawn[1];
    const dz = CAL.lookAt[2] - CAL.spawn[2];
    camera.rotation.y = Math.atan2(-dx, -dz);
    camera.rotation.x = clamp(Math.atan2(dy, Math.hypot(dx, dz)), -1.1, 1.1);
  }

  scene.add(new THREE.HemisphereLight(0xffead3, 0x89725c, 1.75));
  const keyLight = new THREE.DirectionalLight(0xffe7c3, 2.0);
  keyLight.position.set(-3, 7, 4);
  scene.add(keyLight);

  const spatialUI = createSpatialVRUI({ scene, theme: 'dark' });

  let offeringHands = false;
  let indoor = false;
  let lastFocusId = null;
  let mode = 'menu';
  let step = 'door';
  let dialogue = [];
  let dialogueDone = null;
  let doorProgress = 0;
  let pourTime = 0;
  let open = false;
  let left = false;
  let right = false;
  let holdingPot = false;
  let proximityLock = 0;
  let last = 0;
  let fps = 0;
  let endTimer = 0;
  let completedWasVR = false;
  let sceneReady = false;
  let quality = null;

  let door, woman, pot, cup, ring, stream, lamp, hands, targets = {}, scan;
  const vector = new THREE.Vector3();
  const facing = new THREE.Vector3();
  const originVec = new THREE.Vector3();
  const screenPoint = new THREE.Vector3();
  const playerRadius = 0.17;
  const doorYaw = CAL.door.yaw || 0;
  const doorTurn = CAL.door.openAngle ?? -Math.PI * 0.5;
  const [hx, , hz] = CAL.door.position;
  const width = CAL.door.width;

  const panelDepth = (x, z) => Math.sin(doorYaw) * (x - hx) + Math.cos(doorYaw) * (z - hz);
  const panelAlong = (x, z) => Math.cos(doorYaw) * (x - hx) - Math.sin(doorYaw) * (z - hz);
  const footprint = [[0, 0], [playerRadius, 0], [-playerRadius, 0], [0, playerRadius], [0, -playerRadius]];

  const sfx = new ArchiveSFX('cafe');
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
    const b = el('sfxBtn');
    if (b) b.textContent = sfx.muted ? '音效：关' : '音效：开';
  };
  updateSfxBtn();
  el('sfxBtn')?.addEventListener('click', () => {
    sfx.toggleMute();
    state.muted = sfx.muted;
    saveState(state);
    updateSfxBtn();
  });

  function canStand(x, z) {
    if (!CAL.walkable.some(p => insidePolygon(x, z, p))) return false;
    for (const [dx, dz] of footprint) {
      const sx = x + dx, sz = z + dz;
      if (CAL.obstacles.some(p => insidePolygon(sx, sz, p))) return false;
    }
    const a = door ? door.rotation.y : doorYaw;
    return pointSegmentDistance(x, z, hx, hz, hx + width * Math.cos(a), hz - width * Math.sin(a)) > playerRadius + 0.018;
  }

  function syncSpatialHUD() {
    let sub = holdingPot ? '手持：热咖啡壶（走到白瓷杯前倒咖啡）' : '左摇杆行走 · 右摇杆转向 · 扳机或伸手交互';
    if (step === 'hands') {
      sub = left ? '已握住左手 · 请再轻握她的右手' : right ? '已握住右手 · 请再轻握她的左手' : '伸出双手轻触她的掌心，或分别用射线点选';
    }
    spatialUI.setMission({
      title: '《夜游者》VR',
      mission: instructions[step] || '',
      sub,
      hint: 'Y / B 键打开 VR 菜单'
    });
  }

  function setStep(next) {
    step = next;
    el('mission').textContent = instructions[step];
    syncSpatialHUD();
  }

  function attachPotForMode() {
    if (!holdingPot || !pot) return;
    if (xr.isPresenting()) {
      const anchor = xr.getHandAnchor('right');
      anchor.add(pot);
      // 咖啡壶手柄贴合掌心，壶嘴朝正前方 (-Z) 便于倾倒
      pot.position.set(0, -0.15, -0.07);
      pot.rotation.set(-0.14, Math.PI * 0.5, 0);
    } else {
      camera.add(pot);
      pot.position.set(0.23, -0.22, -0.48);
      pot.rotation.set(0, -0.55, -0.12);
    }
  }

  function returnToGallery(justRestored = false) {
    const dest = buildHubReturnUrl({
      fromChapter: 'nighthawks',
      justRestored: justRestored ? 'nighthawks' : '',
      state,
      vr: justRestored ? (completedWasVR || xr.isPresenting()) : xr.isPresenting(),
      autoplay: true,
      config
    });
    lookControls.reset();
    xr.navigateSafely(dest, { preserveSession: true });
  }

  function moveRig(dx, dz) {
    const p = playerRig.position;
    const oldX = p.x, oldZ = p.z;
    const increments = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.06));
    for (let i = 0; i < increments; i++) {
      const nx = p.x + dx / increments;
      const nz = p.z + dz / increments;
      if (canStand(nx, p.z)) p.x = nx;
      if (canStand(p.x, nz)) p.z = nz;
      if (step === 'enter') {
        const before = panelDepth(oldX, oldZ), after = panelDepth(p.x, p.z);
        if (before * after <= 0 && Math.abs(before - after) > 0.000001) {
          const t = before / (before - after);
          const along = panelAlong(oldX + (p.x - oldX) * t, oldZ + (p.z - oldZ) * t);
          if (along >= -0.12 && along <= width + 0.12) {
            indoor = true;
            sfx.setCafeIndoor(true);
            setStep('greet');
          }
        }
      }
    }
    sfx.accumulateStep(Math.hypot(p.x - oldX, p.z - oldZ), indoor ? 'wood' : 'pavement');
  }

  function walkDesktop(dt) {
    const turn = Number(keys.has('ArrowLeft')) - Number(keys.has('ArrowRight'));
    if (turn) camera.rotation.y += turn * 1.65 * dt;
    const joy = mobileControls.getMove();
    const ahead = clamp(
      Number(keys.has('KeyW') || keys.has('ArrowUp')) - Number(keys.has('KeyS') || keys.has('ArrowDown')) + joy.y,
      -1,
      1
    );
    const strafe = clamp(Number(keys.has('KeyD')) - Number(keys.has('KeyA')) + joy.x, -1, 1);
    const mag = Math.hypot(ahead, strafe);
    if (mag < 0.001) return;
    const speed = (keys.has('ShiftLeft') || keys.has('ShiftRight')) ? 3.6 : 2;
    const yaw = playerRig.rotation.y + camera.rotation.y;
    const scale = (speed * dt * Math.min(1, mag)) / mag;
    const dx = (Math.cos(yaw) * strafe - Math.sin(yaw) * ahead) * scale;
    const dz = (-Math.sin(yaw) * strafe - Math.cos(yaw) * ahead) * scale;
    moveRig(dx, dz);
  }

  function nextLine() {
    if (!dialogue.length) {
      el('subtitle').hidden = true;
      spatialUI.setDialogue({ visible: false });
      const done = dialogueDone;
      dialogueDone = null;
      done?.();
      return;
    }
    sfx.playDialogueAdvance();
    const [speaker, text] = dialogue.shift();
    el('speaker').textContent = speaker;
    el('line').textContent = text;
    el('subtitle').hidden = false;
    spatialUI.setDialogue({ visible: true, speaker, text, tip: '扣动扳机键 / 按 A 继续' });
  }

  function say(lines, done) {
    dialogue = [...lines];
    dialogueDone = done;
    nextLine();
  }

  function finish() {
    state = markChapterRestored('nighthawks');
    completedWasVR = xr.isPresenting();
    sfx.playInkTideFade();
    xr.pulseHaptics('both', 0.65, 110);
    mode = 'end';
    endTimer = 0;
    keys.clear();
    lookControls.reset();
    el('hud').hidden = true;
    spatialUI.showToast('素圈银戒指已归档！正在返回第404号档案馆…', 3.0);
    if (!xr.isPresenting()) {
      el('end').hidden = false;
      (el('returnGallery') || el('restart')).focus();
    }
  }

  function restore() {
    sfx.playWarmthRestore();
    xr.pulseHaptics('both', 0.72, 120);
    lamp.intensity = 3;
    el('warmth').style.opacity = '1';
    ring.visible = true;
    setStep('ring');
    say([
      ['档案记录', '你的手轻轻覆在她的手背上。'],
      ['档案记录', '暖黄色的灯光重新亮起。她终于抬起头，对你露出微笑。']
    ]);
  }

  function use(id) {
    xr.pulseHaptics('both', 0.45, 50);
    switch (id) {
      case 'door':
        sfx.playCafeDoorOpen();
        open = true;
        setStep('enter');
        break;
      case 'greet':
        say(
          [
            ['档案记录', '她低着头，像是没有听见你进来。'],
            ['吧台旁的女士', '你还记得，我喝咖啡从来不加糖吗？']
          ],
          () => setStep('pot')
        );
        break;
      case 'pot':
        sfx.playCoffeePotPickup();
        holdingPot = true;
        attachPotForMode();
        setStep('cup');
        break;
      case 'cup':
        sfx.playCoffeePour();
        holdingPot = false;
        scene.add(pot);
        pot.rotation.set(0, 0, 0);
        pourTime = 0;
        setStep('pouring');
        break;
      case 'company':
        offeringHands = true;
        say(
          [
            ['档案记录', '她隔着吧台，缓缓向你伸出双手。'],
            ['吧台旁的女士', '可以再陪我一会儿吗？']
          ],
          () => setStep('hands')
        );
        break;
      case 'left':
      case 'right':
        if (id === 'left') left = true;
        else right = true;
        if (left && right) {
          restore();
        } else {
          sfx.playHoldOneHand();
          const msg = left ? '再轻轻握住她的右手。' : '再轻轻握住她的左手。';
          el('mission').textContent = msg;
          spatialUI.showToast(msg, 2.8);
          syncSpatialHUD();
        }
        break;
      case 'ring':
        sfx.playSilverRingPickup();
        ring.visible = false;
        setStep('end');
        say(
          [
            ['吧台旁的女士', '没关系的，忘了我也没关系。'],
            ['档案记录', '你低头看见吧台上留下的银戒指。'],
            ['档案记录', '有些爱，即使记忆消失，也仍然存在。']
          ],
          finish
        );
        break;
    }
  }

  let focus = null;
  function updateTargets(customRay = null) {
    focus = null;
    const marker = el('marker'), hint = el('hint');
    if (!sceneReady || mode !== 'play' || !el('subtitle').hidden || spatialUI.isMenuOpen()) {
      marker.hidden = true;
      hint.hidden = true;
      spatialUI.setFocus({});
      xr.highlightPrimaryRay(null, false);
      const subOpen = sceneReady && mode === 'play' && !el('subtitle').hidden && !spatialUI.isMenuOpen();
      mobileControls.setInteractState({
        active: subOpen,
        label: subOpen ? '继续对话' : '',
        buttonText: subOpen ? '继续' : '交互'
      });
      return;
    }

    let best = Infinity, bestDist = Infinity, guide = null, guideDistance = Infinity;
    if (customRay) {
      originVec.copy(customRay.origin);
      facing.copy(customRay.direction).normalize();
    } else {
      camera.getWorldPosition(originVec);
      camera.getWorldDirection(facing);
    }

    for (const target of Object.values(targets)) {
      if (step === 'hands' ? !((target.id === 'left' && !left) || (target.id === 'right' && !right)) : target.id !== step) continue;
      target.point.copy(target.offset);
      target.object.localToWorld(target.point);
      vector.copy(target.point).sub(originVec);
      const distance = vector.length();
      const along = vector.dot(facing);
      if (along > 0) {
        const miss = Math.sqrt(Math.max(0, distance * distance - along * along));
        const tol = target.zone + distance * (xr.isPresenting() ? 0.055 : 0.035);
        if (distance < target.range && miss < tol && miss < best) {
          focus = target;
          best = miss;
          bestDist = distance;
        }
      }
      if (distance < 7.5 && distance < guideDistance) {
        guide = target;
        guideDistance = distance;
      }
    }

    const focusId = focus ? focus.id : null;
    if (focusId && focusId !== lastFocusId) {
      sfx.playFocusLock();
      xr.pulseHaptics('right', 0.16, 16);
    }
    lastFocusId = focusId;

    if (focus) {
      hint.hidden = false;
      hint.lastElementChild.textContent = focus.label;
      marker.hidden = true;
      xr.highlightPrimaryRay(bestDist, true);
      spatialUI.setFocus({ label: `扳机 / 伸手 · ${focus.label}`, worldPoint: focus.point.clone() });
      mobileControls.setInteractState({ active: true, label: focus.label, buttonText: '交互' });
    } else {
      hint.hidden = true;
      xr.highlightPrimaryRay(null, false);
      mobileControls.setInteractState({ active: false, label: '', buttonText: '交互' });
      const gPos = guide ? guide.point.clone().add(new THREE.Vector3(0, 0.22, 0)) : null;
      spatialUI.setFocus({ guidePoint: gPos });
      if (guide && !xr.isPresenting()) {
        screenPoint.copy(guide.point).project(camera);
        marker.hidden = Math.abs(screenPoint.x) > 0.98 || Math.abs(screenPoint.y) > 0.95 || screenPoint.z > 1;
        marker.style.left = ((screenPoint.x + 1) * 50) + '%';
        marker.style.top = ((1 - screenPoint.y) * 50) + '%';
      } else {
        marker.hidden = true;
      }
    }
  }

  function interact(customRay = null) {
    if (mode !== 'play') return;
    if (!el('subtitle').hidden) { nextLine(); return; }
    updateTargets(customRay);
    if (focus) use(focus.id);
  }

  function rebuildVRMenu() {
    const prefs = xr.getPrefs();
    spatialUI.setMenuConfig({
      title: '《夜游者》· VR 菜单',
      subtitle: '第三幅记忆画作 · 扳机选择',
      items: [
        { id: 'resume', label: '继续酒馆体验', variant: 'primary', onClick: () => spatialUI.closeMenu() },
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
    floorY: CAL.floorY,
    desktopEyeHeight,
    moveSpeed: 1.9,
    sprintSpeed: 3.1,
    enableFlight: false,
    framebufferScaleFactor: 0.80,
    foveation: 0.85,
    vrPrefs: state.vrPrefs,
    onMoveDelta: (dx, dz) => {
      if (mode === 'play' && el('subtitle').hidden && step !== 'pouring') moveRig(dx, dz);
    },
    onInteractRay: customRay => interact(customRay),
    onAdvanceDialogue: () => {
      if (mode === 'play' && !el('subtitle').hidden) nextLine();
    },
    onMenuToggle: isOpen => {
      if (isOpen) rebuildVRMenu();
    },
    onSessionChange: presenting => {
      quality?.setVRMode(presenting);
      if (presenting) {
        if (sceneReady) play(true);
        else {
          spatialUI.setTransition(1, '#e8a855', '#173832');
          spatialUI.setLoadingBanner({ visible: true, stage: '第三阶段 · 孤独晚年', title: '《夜游者》', subtitle: '正在加载深夜街角，请稍候…' });
        }
        attachPotForMode();
        rebuildVRMenu();
      } else {
        attachPotForMode();
        quality?.resize();
      }
    },
    onProximityTouch: handPos => {
      if (!sceneReady || mode !== 'play' || !el('subtitle').hidden || proximityLock > 0) return;
      const touchables = step === 'hands'
        ? [(!left ? targets.left : null), (!right ? targets.right : null)].filter(Boolean)
        : (step === 'door' || step === 'pot' || step === 'cup' || step === 'ring')
        ? [targets[step]]
        : [];
      for (const t of touchables) {
        t.point.copy(t.offset);
        t.object.localToWorld(t.point);
        const radius = t.id === 'door' ? 0.55 : t.id === 'cup' ? 0.34 : 0.28;
        if (handPos.distanceTo(t.point) < radius) {
          proximityLock = 0.65;
          use(t.id);
          return;
        }
      }
    }
  });

  xr.consumeEarlySessionGranted();

  const spark = new SparkRenderer(createCrispSparkOptions(renderer, 'indoor'));
  scene.add(spark);
  quality = installQualityController({
    spark,
    camera,
    renderer,
    initialVRQuality: state.vrPrefs?.vrQuality || 'balanced',
    onNotice: msg => spatialUI.showToast(msg, 2.6)
  });
  quality.setVRMode(xr.isPresenting());
  window.addEventListener('resize', quality.resize);

  el('status').textContent = '正在读取《夜游者》街角 3DGS 扫描并生成远近细节…';
  scan = new SplatMesh({ url: scanFile, lod: true, nonLod: true, enableLod: false });
  scan.matrixAutoUpdate = false;
  scan.matrix.fromArray(CAL.scanMatrix);
  scan.matrixWorldNeedsUpdate = true;
  scene.add(scan);

  renderer.setAnimationLoop(time => {
    if (xr.isPresenting()) xr.update(0.016, time * 0.001);
    renderer.render(scene, camera);
  });

  const [, patron] = await Promise.all([scan.initialized, loadPatron()]);
  if (!scan.numSplats) throw new Error('未读取到高斯点。');
  installDoorOpening(scan, scene);

  const place = (object, anchor) => {
    object.position.fromArray(anchor.position);
    object.rotation.y = anchor.yaw || 0;
    scene.add(object);
    return object;
  };
  door = place(makeDoor(CAL.door.width, CAL.door.height), CAL.door);
  scene.add(makeDoorwayFrame(CAL.door, CAL.floorY));
  woman = place(patron, CAL.woman);
  pot = place(makePot(), CAL.pot);
  cup = place(makeCup(), CAL.cup);
  ring = place(makeRing(), CAL.ring);
  ring.visible = false;

  stream = new THREE.Mesh(
    new THREE.CylinderGeometry(0.009, 0.012, 1, 12),
    new THREE.MeshStandardMaterial({ color: 0x4e230e, roughness: 0.32 })
  );
  stream.visible = false;
  scene.add(stream);

  lamp = new THREE.PointLight(0xffbc72, 0, 6, 1.5);
  lamp.position.copy(cup.position).add(new THREE.Vector3(0.12, 1.4, 0.25));
  scene.add(lamp);

  hands = woman.userData.hands;

  const spot = (id, object, offset, label, zone = 0.24, range = 2.55) => ({
    id,
    object,
    offset: new THREE.Vector3(...offset),
    label,
    zone,
    range,
    point: new THREE.Vector3()
  });

  targets = {
    door: spot('door', door, [width * 0.72, CAL.door.height * 0.5, 0], '推开酒馆的门', width * 0.55, 3.1),
    greet: spot('greet', woman, [0, 1.44, 0], '和她说话', 0.52, 2.8),
    pot: spot('pot', pot, [0, 0.13, 0], '拿起咖啡壶', 0.26, 2.6),
    cup: spot('cup', cup, [0, 0.06, 0], '倒一杯热咖啡', 0.26, 2.6),
    company: spot('company', woman, [0, 1.44, 0], '陪她一会儿', 0.52, 2.8),
    left: spot('left', hands.left, [0, 0, 0], '握住她的左手', 0.22, 2.4),
    right: spot('right', hands.right, [0, 0, 0], '握住她的右手', 0.22, 2.4),
    ring: spot('ring', ring, [0, 0.082, 0], '收起素圈银戒指', 0.26, 2.5)
  };
  sceneReady = true;

  xr.detectSupport().then(supported => {
    if (supported) {
      el('vrBtn').hidden = false;
      el('pauseVrBtn').hidden = false;
      if (fromVR) el('vrBtn').textContent = '继续 VR 模式走进酒馆（推荐）';
    }
  });

  const lookControls = createLookControls({
    canvas,
    camera,
    pitchLimit: 1.47,
    canLook: () => mode === 'play' && !xr.isPresenting(),
    onUserActivity: () => sfx.unlock(),
    onClickInteract: () => {
      if (xr.isSimPreview() && spatialUI.isMenuOpen()) {
        spatialUI.triggerMenuClick({
          origin: camera.getWorldPosition(new THREE.Vector3()),
          direction: camera.getWorldDirection(new THREE.Vector3())
        });
        return;
      }
      interact();
    }
  });

  function pause() {
    if (mode !== 'play') return;
    if (xr.isPresenting()) {
      rebuildVRMenu();
      spatialUI.toggleMenu(renderer.xr.getCamera(camera));
      return;
    }
    sfx.playPause(true);
    mode = 'pause';
    keys.clear();
    lookControls.reset();
    el('pause').hidden = false;
    el('hud').hidden = true;
    el('resume').focus();
  }

  async function play(fromXR = false) {
    const wasPaused = mode === 'pause';
    sfx.unlock();
    if (wasPaused) sfx.playPause(false);
    scan.enableLod = true;
    mode = 'play';
    spatialUI.setLoadingBanner({ visible: false });
    spatialUI.setTransition(0);
    el('hud').hidden = fromXR;
    el('menu').hidden = true;
    el('pause').hidden = true;
    canvas.focus();
    syncSpatialHUD();
  }

  el('enter').onclick = () => play(false);
  el('resume').onclick = () => play(false);
  el('vrBtn')?.addEventListener('click', () => xr.toggleVR());
  el('pauseVrBtn')?.addEventListener('click', () => xr.toggleVR());
  el('restart').onclick = () => location.reload();
  el('coverBack')?.addEventListener('click', () => returnToGallery(false));
  el('backGallery')?.addEventListener('click', () => returnToGallery(false));
  el('returnGallery')?.addEventListener('click', () => returnToGallery(true));
  el('subtitle').onclick = () => interact();

  window.addEventListener('blur', () => { keys.clear(); lookControls.reset(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden && !xr.isPresenting()) pause(); });
  document.addEventListener('keydown', event => {
    if (event.code === 'F2' && !event.repeat) {
      event.preventDefault();
      el('stats').hidden = !el('stats').hidden;
    }
    if (event.code === 'KeyM' && !event.repeat && mode !== 'menu') {
      sfx.toggleMute();
      state.muted = sfx.muted;
      saveState(state);
      updateSfxBtn();
      return;
    }
    if (mode !== 'play') return;
    sfx.unlock();
    keys.add(event.code);
    if (event.code.startsWith('Arrow')) event.preventDefault();
    if (event.repeat) return;
    if (event.code === 'KeyV') {
      const on = xr.toggleSimPreview();
      if (on) rebuildVRMenu();
      spatialUI.showToast(on ? '3D 空间 VR HUD 预览：开（按 B 打开 VR 菜单）' : '3D 空间 VR HUD 预览：关', 2.4);
      return;
    }
    if (event.code === 'KeyB' && xr.isSimPreview()) {
      rebuildVRMenu();
      spatialUI.toggleMenu(camera);
      return;
    }
    if (event.code === 'KeyL') {
      sfx.playUiClick();
      lookControls.toggleLock();
      return;
    }
    if (event.code === 'Escape') pause();
    if (event.code === 'KeyE') interact();
  });
  document.addEventListener('keyup', event => keys.delete(event.code));

  function pour(dt) {
    pourTime += dt;
    const tilt = Math.sin(Math.min(1, pourTime / 1.65) * Math.PI) * 0.98;
    pot.rotation.set(0, 0, -tilt);
    pot.position.copy(cup.position).add(vector.set(-0.22, 0.18 + 0.04 * tilt, 0));
    const spout = pot.localToWorld(vector.set(0.095, 0.2, 0));
    const end = screenPoint.copy(cup.position);
    end.y += 0.075;
    stream.position.copy(spout).add(end).multiplyScalar(0.5);
    stream.scale.y = spout.distanceTo(end);
    stream.quaternion.setFromUnitVectors(up, spout.sub(end).normalize());
    stream.visible = tilt > 0.4;
    if (pourTime > 0.8) cup.userData.liquid.visible = true;
    if (pourTime >= 1.65) {
      stream.visible = false;
      pot.position.fromArray(CAL.pot.position);
      pot.rotation.set(0, CAL.pot.yaw || 0, 0);
      setStep('company');
      say([['档案记录', '热咖啡的香气在空气中散开。她的肩膀轻轻动了一下。']]);
    }
  }

  let elapsed = 0, frames = 0, slowWindows = 0;
  setStep('door');
  rebuildVRMenu();

  renderer.setAnimationLoop(time => {
    const raw = (time - (last || time)) / 1000;
    const dt = clamp(raw, 0, 0.085);
    last = time;
    const timeSec = time * 0.001;

    if (proximityLock > 0) proximityLock -= dt;

    let xrRay = null;
    mobileControls.setVisible(mode === 'play' && !xr.isPresenting() && !spatialUI.isMenuOpen());
    if (mode === 'play') {
      xrRay = xr.update(dt, timeSec);
      const bow = step === 'greet' || step === 'pouring' || step === 'company' || step === 'hands';
      const lift = offeringHands && (step === 'company' || step === 'hands');
      woman.userData.pose(dt, Number(bow), Number(lift));
      if (!xr.isPresenting() && el('subtitle').hidden && step !== 'pouring' && !spatialUI.isMenuOpen()) {
        walkDesktop(dt);
      }
      if (open && doorProgress < 1) {
        doorProgress = Math.min(1, doorProgress + dt * 1.5);
        door.rotation.y = doorYaw + doorTurn * (1 - Math.cos(doorProgress * Math.PI)) / 2;
      }
      if (step === 'pouring') pour(dt);
      if (ring?.visible) ring.userData.update?.(dt, timeSec);
    } else if (mode === 'end') {
      endTimer += dt;
      if (xr.isPresenting()) {
        xr.update(dt, timeSec);
        spatialUI.setTransition(clamp((endTimer - 0.9) / 1.6, 0, 1), '#e8a855', '#173832');
      }
      if (endTimer >= 2.7) {
        mode = 'leaving';
        returnToGallery(true);
        return;
      }
    } else if (xr.isPresenting()) {
      xr.update(dt, timeSec);
    }

    camera.updateMatrixWorld();
    updateTargets(xrRay);
    renderer.render(scene, camera);

    elapsed += raw;
    frames++;
    if (elapsed >= 1) {
      fps = frames / elapsed;
      frames = 0;
      elapsed = 0;
      if (mode === 'play' && fps < (xr.isPresenting() ? 40 : 15)) slowWindows++;
      else slowWindows = 0;
      if (slowWindows >= 3) {
        quality.gentleFpsGuard(fps);
        slowWindows = 0;
      }
      if (!el('stats').hidden) {
        el('stats').textContent =
          `FPS ${fps.toFixed(0)} · ${scan.numSplats.toLocaleString()} splats · ${xr.isPresenting() ? 'VR' : 'Desktop'}\n` +
          `Pos ${playerRig.position.toArray().map(n => n.toFixed(2)).join('  ')}`;
      }
    }
  });

  el('enter').disabled = false;
  if (el('vrBtn')) el('vrBtn').disabled = false;
  if (xr.isPresenting()) {
    play(true);
  } else if (autoPlay && (!fromVR || !xr.isSupported())) {
    play(false);
  } else {
    el('status').textContent = fromVR
      ? '街角还亮着灯 · 点击上方按钮直接续接 VR 模式'
      : '街角还亮着灯。';
  }

  return { scene, renderer, camera, playerRig, xr, actions: { interact, pause } };
}
