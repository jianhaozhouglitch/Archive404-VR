import * as T from 'three';
import { SparkRenderer, SplatMesh } from '@sparkjsdev/spark';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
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
import { createBowlerFlock, flockHeading } from './bowlerFlock.js';

const $ = id => document.getElementById(id);
const clamp = T.MathUtils.clamp;

const ASSET_GOLCONDA_PLY = new URL('../assets/golconda.ply?v=9', import.meta.url).href;
const ASSET_SURVEY_JSON = new URL('./survey.json?v=4', import.meta.url).href;
const ASSET_BOWLER_GLB = new URL('../assets/bowler.glb', import.meta.url).href;
const ASSET_KNIGHT_WEBP = new URL('../assets/knight.webp', import.meta.url).href;
const ASSET_PAVING_WEBP = new URL('../assets/courtyard-paving.webp', import.meta.url).href;

function makeTicket() {
  const paper = document.createElement('canvas');
  paper.width = 512;
  paper.height = 252;
  const g = paper.getContext('2d');
  g.fillStyle = '#dfcba2';
  g.fillRect(0, 0, 512, 252);
  g.strokeStyle = '#7f4730';
  g.lineWidth = 3;
  g.strokeRect(12, 12, 488, 228);
  g.fillStyle = '#59351f';
  g.textAlign = 'center';
  g.font = 'italic 78px Georgia';
  g.fillText('Phillies', 256, 120);
  g.font = '23px Georgia';
  g.fillText('ONE CUP OF COFFEE', 256, 180);
  const map = new T.CanvasTexture(paper);
  map.colorSpace = T.SRGBColorSpace;
  const mesh = new T.Mesh(new T.BoxGeometry(0.55, 0.27, 0.015), new T.MeshBasicMaterial({ map, color: 0xfff4d3 }));
  mesh.name = 'coffee-ticket';
  return mesh;
}

/**
 * 浮空礼帽绅士被扳机或点击选中时，同步生成消散碎粒和鸟群。
 */
function createBowlerParticleSystem(scene) {
  const spriteCanvas = document.createElement('canvas');
  spriteCanvas.width = 64;
  spriteCanvas.height = 64;
  const g = spriteCanvas.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 3, 32, 32, 30);
  grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
  grad.addColorStop(0.45, 'rgba(255, 255, 255, 0.82)');
  grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);

  const spriteTex = new T.CanvasTexture(spriteCanvas);
  spriteTex.colorSpace = T.SRGBColorSpace;

  const flock = createBowlerFlock(scene);
  const bursts = [];
  const cDarkCoat = new T.Color('#232a33');
  const cSlate = new T.Color('#4c5d70');
  const cSkyDust = new T.Color('#95b7d2');
  const cIvory = new T.Color('#e6dfd0');
  const cGoldBright = new T.Color('#ffe494');
  const cGoldDeep = new T.Color('#e8a542');
  const tmpColor = new T.Color();

  function burst(figure, isReal = false) {
    if (!figure) return;
    figure.visible = false;

    const count = isReal ? 240 : 165;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const velocities = new Float32Array(count * 3);

    const cx = figure.position.x;
    const cy = figure.position.y + 0.96;
    const cz = figure.position.z;
    flock.spawn(cx, cy, cz);

    for (let i = 0; i < count; i++) {
      // 按礼帽绅士竖向身形轮廓分布初始粒子
      const u = Math.random();
      let ly;
      let radialW;
      if (u < 0.18) {
        // 圆顶礼帽
        ly = 0.68 + Math.random() * 0.28;
        radialW = 0.22;
        tmpColor.copy(isReal && Math.random() < 0.5 ? cGoldBright : cDarkCoat);
      } else if (u < 0.30) {
        // 脸庞与白领口
        ly = 0.48 + Math.random() * 0.20;
        radialW = 0.17;
        tmpColor.copy(isReal ? cGoldBright : cIvory);
      } else if (u < 0.74) {
        // 深色大衣躯干
        ly = -0.18 + Math.random() * 0.66;
        radialW = 0.29;
        const r = Math.random();
        if (isReal && r < 0.65) tmpColor.copy(r < 0.35 ? cGoldBright : cGoldDeep);
        else tmpColor.copy(r < 0.55 ? cDarkCoat : r < 0.85 ? cSlate : cSkyDust);
      } else {
        // 下摆与双腿
        ly = -0.88 + Math.random() * 0.70;
        radialW = 0.20;
        tmpColor.copy(isReal && Math.random() < 0.45 ? cGoldDeep : cSlate);
      }

      const ang = Math.random() * Math.PI * 2;
      const rad = Math.sqrt(Math.random()) * radialW;
      const ox = Math.cos(ang) * rad;
      const oz = Math.sin(ang) * rad;

      positions[i * 3] = cx + ox;
      positions[i * 3 + 1] = cy + ly;
      positions[i * 3 + 2] = cz + oz;

      // 轻微明暗随机，呈现油画微尘层次
      const shade = 0.86 + Math.random() * 0.28;
      colors[i * 3] = Math.min(1, tmpColor.r * shade);
      colors[i * 3 + 1] = Math.min(1, tmpColor.g * shade);
      colors[i * 3 + 2] = Math.min(1, tmpColor.b * shade);

      // 碎粒先从身形向外散开，并带有随鸟群飞行方向的偏移。
      const theta = Math.random() * Math.PI * 2;
      const elev = (Math.random() - 0.35) * Math.PI * 0.78;
      const speed = (isReal ? 1.8 : 1.45) + Math.random() * (isReal ? 2.8 : 2.35);
      const horiz = Math.cos(elev) * speed;
      const drift = 0.55 + Math.random() * 1.15;
      velocities[i * 3] = Math.cos(theta) * horiz + flockHeading.x * drift;
      velocities[i * 3 + 1] = Math.sin(elev) * speed + 0.42 + flockHeading.y * drift;
      velocities[i * 3 + 2] = Math.sin(theta) * horiz + flockHeading.z * drift;
    }

    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.BufferAttribute(positions, 3));
    geo.setAttribute('color', new T.BufferAttribute(colors, 3));

    const baseSize = isReal ? 0.165 : 0.135;
    const mat = new T.PointsMaterial({
      size: baseSize,
      map: spriteTex,
      vertexColors: true,
      transparent: true,
      opacity: 0.96,
      depthWrite: false,
      sizeAttenuation: true,
      blending: isReal ? T.AdditiveBlending : T.NormalBlending
    });

    const points = new T.Points(geo, mat);
    points.frustumCulled = false;
    scene.add(points);

    bursts.push({
      points,
      geo,
      mat,
      positions,
      velocities,
      count,
      age: 0,
      duration: isReal ? 2.0 : 1.55,
      baseSize
    });
  }

  function update(dt) {
    flock.update(dt);
    if (!bursts.length) return;
    const drag = Math.exp(-1.55 * dt);
    for (let bIdx = bursts.length - 1; bIdx >= 0; bIdx--) {
      const b = bursts[bIdx];
      b.age += dt;
      const p = clamp(b.age / b.duration, 0, 1);
      if (p >= 1) {
        scene.remove(b.points);
        b.geo.dispose();
        b.mat.dispose();
        bursts.splice(bIdx, 1);
        continue;
      }

      const pos = b.positions;
      const vel = b.velocities;
      for (let i = 0; i < b.count; i++) {
        const k = i * 3;
        vel[k] *= drag;
        vel[k + 1] = vel[k + 1] * drag + 0.12 * dt;
        vel[k + 2] *= drag;
        pos[k] += vel[k] * dt;
        pos[k + 1] += vel[k + 1] * dt;
        pos[k + 2] += vel[k + 2] * dt;
      }
      b.geo.attributes.position.needsUpdate = true;
      b.mat.opacity = Math.pow(1 - p, 1.55) * 0.96;
      b.mat.size = b.baseSize * (1 - p * 0.42);
    }
  }

  function dispose() {
    flock.dispose();
    for (const b of bursts) {
      scene.remove(b.points);
      b.geo.dispose();
      b.mat.dispose();
    }
    bursts.length = 0;
    spriteTex.dispose();
  }

  return { burst, update, dispose };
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
 * 在主展厅活跃 VR 会话内无缝热挂载《戈尔康达》子项目（零退出 VR、零过渡封面页）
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
  subScene.background = new T.Color(0xb5c7d5);

  onProgress?.('正在加载《戈尔康达》3DGS 记忆场景与浮空人物…');
  const spark = new SparkRenderer(createCrispSparkOptions(renderer, 'golconda'));
  subScene.add(spark);

  const quality = installQualityController({
    spark,
    camera,
    renderer,
    initialVRQuality: state.vrPrefs?.vrQuality || 'balanced',
    onNotice: msg => spatialUI.showToast(msg, 2.8)
  });
  quality.setVRMode(xr.isPresenting());

  const scan = new SplatMesh({ url: ASSET_GOLCONDA_PLY, lod: true, nonLod: true });
  subScene.add(scan);

  const [fit, model, atlas, paving] = await Promise.all([
    fetch(ASSET_SURVEY_JSON).then(r => r.json()),
    new GLTFLoader().loadAsync(ASSET_BOWLER_GLB),
    new T.TextureLoader().loadAsync(ASSET_KNIGHT_WEBP),
    new T.TextureLoader().loadAsync(ASSET_PAVING_WEBP),
    scan.initialized
  ]);

  scan.matrixAutoUpdate = false;
  scan.matrix.set(...fit.matrix);
  scan.matrixWorldNeedsUpdate = true;

  paving.colorSpace = T.SRGBColorSpace;
  paving.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const ground = new T.Mesh(new T.PlaneGeometry(38, 35.4), new T.MeshBasicMaterial({ map: paving }));
  ground.rotation.set(-Math.PI / 2, 0, Math.PI);
  ground.position.set(-0.12, 0, 0.26);
  subScene.add(ground);

  const sky = new T.Mesh(
    new T.SphereGeometry(170, 32, 16),
    new T.ShaderMaterial({
      side: T.BackSide,
      depthWrite: false,
      uniforms: { low: { value: new T.Color(0xd0d1cb) }, high: { value: new T.Color(0x789db9) } },
      vertexShader: 'varying vec3 dir;void main(){dir=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader:
        'varying vec3 dir;uniform vec3 low,high;void main(){gl_FragColor=vec4(mix(low,high,smoothstep(-.12,.87,normalize(dir).y)),1.);\n#include <colorspace_fragment>\n}'
    })
  );
  sky.renderOrder = -100;
  subScene.add(sky);

  subScene.add(new T.HemisphereLight(0xfff8eb, 0xa29b90, 1.9));
  const sun = new T.DirectionalLight(0xffe7c4, 1.55);
  sun.position.set(-9, 20, 11);
  subScene.add(sun);

  atlas.colorSpace = T.SRGBColorSpace;
  atlas.generateMipmaps = false;
  atlas.minFilter = T.LinearFilter;
  atlas.repeat.set(1 / 6, 1 / 5);
  const knight = new T.Mesh(
    new T.PlaneGeometry(0.92, 2.07),
    new T.MeshBasicMaterial({ map: atlas, alphaTest: 0.42, side: T.DoubleSide })
  );
  knight.position.fromArray(fit.guide);
  knight.position.y = 1.02;
  subScene.add(knight);

  const flyers = [];
  const real = Math.floor(Math.random() * 25);
  for (let i = 0; i < 25; i++) {
    const figure = model.scene.clone(true);
    const col = i % 5;
    const row = Math.floor(i / 5);
    figure.name = 'bowler-' + i;
    figure.position.set(
      (col - 2) * 5.1 + Math.sin(i * 11.2),
      4.1 + ((row * 3 + col * 2) % 5) * 2.15 + Math.sin(i * 0.9) * 0.65,
      (row - 2) * 4.7 + Math.cos(i * 2.6)
    );
    figure.rotation.y = (i * 2.39) % (2 * Math.PI);
    figure.traverse(o => { if (o.isMesh) o.material = o.material.clone(); });
    subScene.add(figure);
    flyers.push({ figure, base: figure.position.clone(), fade: 0, gone: false });
  }

  const ticket = makeTicket();
  subScene.add(ticket);
  ticket.visible = false;

  const particles = createBowlerParticleSystem(subScene);

  const glint = new T.Mesh(new T.SphereGeometry(0.044, 12, 8), new T.MeshBasicMaterial({ color: 0xffda86 }));
  glint.position.set(0.216, 0.89, 0.04);
  flyers[real].figure.add(glint);

  const sfx = new ArchiveSFX('golconda');
  sfx.setMuted(Boolean(state.muted));

  const ray = new T.Raycaster();
  const entry = new T.Vector3(fit.gate[0], 0, fit.gate[2]);
  const threshold = new T.Vector3(fit.threshold[0], 0, fit.threshold[2]);
  const headWorld = new T.Vector3();
  const headQuat = new T.Quaternion();

  let phase = 'entry';
  let clock = 0;
  let entryTime = 0;
  let endTime = 0;
  let removed = 0;
  let lastFocusKey = null;
  let leaving = false;
  let disposed = false;
  let frameDt = 0.016;

  function syncSpatialHUD() {
    let m = '穿过门洞，步入红屋顶庭院';
    let sub = '左摇杆平移 · 右摇杆上下 / A上升 / B下降';
    if (phase === 'intro') {
      m = '聆听贺波先生的指引';
      sub = '扣动扳机键或按 A 开始浮空寻找';
    } else if (phase === 'hunt') {
      m = '在浮空人群中找出带着金光咖啡券的礼帽绅士';
      sub = `已辨认消散 ${removed} 位 · 左摇杆平移 · 右摇杆上下/A/B 升降`;
    } else if (phase === 'ticket') {
      m = '点选或伸手收下悬浮的 Phillies 咖啡券';
      sub = '激光瞄准扣扳机，或直接飞近伸手触碰';
    } else if (phase === 'leaving') {
      m = '记忆信物已归档，正在无缝返回主展厅…';
      sub = '保持佩戴头显';
    }
    spatialUI.setMission({
      title: '《戈尔康达》VR 浮空',
      mission: m,
      sub,
      hint: '左手 Y 打开 VR 菜单'
    });
  }

  function intro() {
    phase = 'intro';
    sfx.playDialogueAdvance();
    spatialUI.setDialogue({
      visible: true,
      speaker: '贺波先生',
      text: '在这里，你可以飞。左摇杆平移，右摇杆上下（或 A 上升 / B 下降）。戴礼帽的人里，只有一位带着咖啡券，留意那一点金光。',
      tip: '扣动扳机键 / 按 A 开始飞行寻找'
    });
    syncSpatialHUD();
  }

  function hunt() {
    phase = 'hunt';
    sfx.playGolcondaTakeoff();
    xr.pulseHaptics('both', 0.45, 55);
    spatialUI.setDialogue({ visible: false });
    syncSpatialHUD();
  }

  function hitWorldRay(customRay) {
    if (!customRay) return null;
    ray.set(customRay.origin, customRay.direction);
    if (phase === 'ticket') {
      const hits = ray.intersectObject(ticket);
      return hits.length ? { target: 'ticket', point: hits[0].point.clone(), distance: hits[0].distance } : null;
    }
    if (phase !== 'hunt') return null;
    let best = null, distance = Infinity, bestPoint = null;
    for (const f of flyers) {
      if (f.gone) continue;
      const center = f.figure.position.clone();
      center.y += 0.90;
      if (ray.ray.distanceSqToPoint(center) > 1.55) continue;
      const result = ray.intersectObject(f.figure, true)[0];
      if (result && result.distance < distance) {
        best = f;
        distance = result.distance;
        bestPoint = result.point.clone();
      }
    }
    return best ? { target: best, point: bestPoint, distance } : null;
  }

  function collectTicket() {
    if (phase !== 'ticket') return;
    phase = 'leaving';
    endTime = 0;
    sfx.playTicketCollect();
    xr.pulseHaptics('both', 0.65, 90);
    state = markChapterRestored('golconda');
    onStateUpdate?.(state);
    spatialUI.showToast('已收下 Phillies 咖啡券 · 正在无缝返回主展厅…', 3.0);
    syncSpatialHUD();
  }

  function pickResult(res) {
    if (leaving) return;
    if (phase === 'intro') { hunt(); return; }
    if (!res) return;
    const target = res.target;
    if (target === 'ticket') { collectTicket(); return; }
    target.gone = true;
    target.fade = 0;
    const isTrueFind = target === flyers[real];
    particles.burst(target.figure, isTrueFind);
    xr.pulseHaptics('both', 0.5, 50);
    if (isTrueFind) {
      sfx.setGolcondaMusicBoxClear(true);
      sfx.playGolcondaTrueFind();
      phase = 'ticket';
      ticket.position.copy(target.figure.position);
      ticket.position.y += 1.18;
      ticket.visible = true;
      spatialUI.showToast('找到了！八音盒旋律变得清晰，请收下 Phillies 咖啡票！', 4.2);
      syncSpatialHUD();
    } else {
      sfx.playBowlerVanish();
      removed++;
      syncSpatialHUD();
    }
  }

  function applyFlightMove(dx, dz, dy, dt) {
    const p = playerRig.position;
    const oldX = p.x, oldY = p.y, oldZ = p.z;
    p.x = clamp(p.x + dx, fit.west, fit.east);
    p.z = clamp(p.z + dz, fit.far, fit.near);
    p.y = clamp(p.y + dy, 0, 14.5);
    const horizDist = Math.hypot(p.x - oldX, p.z - oldZ);
    const totalSpeed = Math.hypot(p.x - oldX, p.y - oldY, p.z - oldZ) / Math.max(dt, 0.001);
    const altRatio = clamp(p.y / 12, 0, 1);
    sfx.setGolcondaFlight(altRatio, clamp(totalSpeed / 8, 0, 1));
    if (p.y <= 0.16 && horizDist > 0.0001) {
      sfx.accumulateStep(horizDist, 'pavement');
    }
  }

  function rebuildVRMenu() {
    const prefs = xr.getPrefs();
    spatialUI.setMenuConfig({
      title: '《戈尔康达》· VR 飞行菜单',
      subtitle: '第二幅记忆画作 · 扳机选择',
      items: [
        { id: 'resume', label: '继续空中探索', variant: 'primary', onClick: () => spatialUI.closeMenu() },
        { id: 'back', label: '无缝返回主展厅（不退出 VR）', onClick: () => { spatialUI.closeMenu(); leaving = true; onReturn?.({ fromChapter: 'golconda', justRestored: false }); } },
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
          label: `飞行防晕护盾：${prefs.vignette ? '已开启（推荐）' : '已关闭'}`,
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
    const dx = knight.position.x - entry.x;
    const dz = knight.position.z - entry.z;
    const yaw = Math.atan2(-dx, -dz);
    xr.recenterRig(entry, yaw);
    xr.setProfile({
      floorY: 0,
      desktopEyeHeight: 1.62,
      moveSpeed: 3.9,
      sprintSpeed: 6.8,
      enableFlight: true,
      flightSpeed: 3.4,
      onMoveDelta: (mx, mz) => { if (phase === 'hunt' || phase === 'ticket') applyFlightMove(mx, mz, 0, frameDt); },
      onFlyDelta: dy => { if (phase === 'hunt' || phase === 'ticket') applyFlightMove(0, 0, dy, frameDt); },
      onInteractRay: customRay => {
        if (phase === 'intro') { hunt(); return; }
        pickResult(hitWorldRay(customRay));
      },
      onAdvanceDialogue: () => { if (phase === 'intro') hunt(); },
      onMenuToggle: open => { if (open) rebuildVRMenu(); },
      onProximityTouch: handPos => {
        if (phase === 'ticket' && ticket.visible && handPos.distanceTo(ticket.position) < 0.52) {
          collectTicket();
        }
      }
    });
    sfx.unlock();
    sfx.playGolcondaGateEnter();
    syncSpatialHUD();
    rebuildVRMenu();
  }

  function update(dt, timeSec, xrRay) {
    if (disposed) return;
    frameDt = dt;
    clock += dt;

    if (phase === 'entry') {
      const oldX = playerRig.position.x, oldZ = playerRig.position.z;
      entryTime = Math.min(1, entryTime + dt * 0.62);
      playerRig.position.lerpVectors(entry, threshold, T.MathUtils.smoothstep(entryTime, 0, 1));
      sfx.accumulateStep(Math.hypot(playerRig.position.x - oldX, playerRig.position.z - oldZ), 'pavement');
      if (entryTime === 1) intro();
    } else if (phase === 'leaving' && !leaving) {
      endTime += dt;
      if (endTime > 0.9) {
        spatialUI.setTransition(clamp((endTime - 0.9) / 1.5, 0, 1), '#8bb6d6', '#1e2730');
      }
      if (endTime > 2.5) {
        leaving = true;
        onReturn?.({ fromChapter: 'golconda', justRestored: true });
        return;
      }
    }

    for (let i = 0; i < flyers.length; i++) {
      const f = flyers[i];
      if (!f.figure.visible) continue;
      f.figure.position.y = f.base.y + 0.21 * Math.sin(clock * 0.48 + i);
      f.figure.position.x = f.base.x + 0.22 * Math.sin(clock * 0.26 + i * 1.7);
    }
    particles.update(dt);

    const headCam = xr.isPresenting() ? renderer.xr.getCamera(camera) : camera;
    headCam.getWorldPosition(headWorld);
    headCam.getWorldQuaternion(headQuat);

    if (ticket.visible) ticket.quaternion.copy(headQuat);
    const angle = Math.atan2(headWorld.x - knight.position.x, headWorld.z - knight.position.z);
    knight.rotation.y = angle;
    const frame = (Math.round((angle + 0.36) * 30 / (2 * Math.PI)) % 30 + 30) % 30;
    atlas.offset.set((frame % 6) / 6, (4 - Math.floor(frame / 6)) / 5);

    subScene.updateMatrixWorld();
    camera.updateMatrixWorld();

    const activeRay = xrRay || {
      origin: camera.getWorldPosition(new T.Vector3()),
      direction: camera.getWorldDirection(new T.Vector3())
    };
    const focusRes = !spatialUI.isMenuOpen() ? hitWorldRay(activeRay) : null;
    const focus = focusRes?.target || null;
    const focusKey = focus === 'ticket' ? 'ticket' : focus ? focus.figure.name : null;
    if (focusKey && focusKey !== lastFocusKey) {
      sfx.playFocusLock();
      xr.pulseHaptics('right', 0.14, 15);
    }
    lastFocusKey = focusKey;

    if (focusRes) {
      xr.highlightPrimaryRay(focusRes.distance, true);
      spatialUI.setFocus({
        label: focus === 'ticket' ? '扳机 / 伸手 · 收下 Phillies 咖啡券' : '扳机 · 辨认礼帽绅士',
        worldPoint: focusRes.point
      });
    } else {
      xr.highlightPrimaryRay(null, false);
      spatialUI.setFocus({
        guidePoint: phase === 'ticket' && ticket.visible ? ticket.position.clone().add(new T.Vector3(0, 0.35, 0)) : null
      });
    }
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    xr.clearHeldObjects();
    particles.dispose();
    sfx.dispose();
    try { scan.dispose(); } catch {}
    try { spark.dispose(); } catch {}
    subScene.remove(playerRig);
    disposeSceneResources(subScene, new Set([playerRig, spatialUI.root]));
  }

  return {
    scene: subScene,
    activate,
    update,
    dispose,
    moveRig: (dx, dz, dy = 0) => applyFlightMove(dx, dz, dy, frameDt),
    onClickInteract: () => {
      const r = { origin: camera.getWorldPosition(new T.Vector3()), direction: camera.getWorldDirection(new T.Vector3()) };
      pickResult(hitWorldRay(r));
    }
  };
}

export async function start() {
  const config = await loadProjectConfig();
  const ctx = bootstrapArchiveContext({ isHub: false, config });
  let state = ctx.state;
  const { fromVR, autoPlay } = ctx;

  const canvas = $('view');
  const renderer = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  const scene = new T.Scene();
  scene.background = new T.Color(0xb5c7d5);

  const playerRig = new T.Group();
  scene.add(playerRig);

  const camera = new T.PerspectiveCamera(NATURAL_VERTICAL_FOV, 1, 0.06, 210);
  camera.rotation.order = 'YXZ';
  camera.position.set(0, 1.62, 0);
  playerRig.add(camera);

  const spatialUI = createSpatialVRUI({ scene, theme: 'dark' });

  let phase = 'entry';
  let mode = 'menu';
  let clock = 0;
  let entryTime = 0;
  let endTime = 0;
  let removed = 0;
  let gateSoundPlayed = false;
  let lastFocusKey = null;
  let completedWasVR = false;
  let autoEntered = false;
  let sceneReady = false;
  let frameDt = 0.016;

  let fit = null, knight = null, ticket = null, atlas = null, flyers = [], real = 0, quality = null, particles = null;
  const ray = new T.Raycaster();
  const ndc = new T.Vector2();
  const keys = new Set();
  const entry = new T.Vector3();
  const threshold = new T.Vector3();
  const headWorld = new T.Vector3();
  const headQuat = new T.Quaternion();

  const sfx = new ArchiveSFX('golconda');
  sfx.setMuted(Boolean(state.muted));
  bindButtonClicks(sfx);
  const mobileControls = createMobileControls({
    theme: 'dark',
    enableFlight: true,
    onInteract: () => {
      sfx.unlock();
      if (mode !== 'play') return;
      if (phase === 'intro') {
        hunt();
        return;
      }
      pickResult(hitDesktop(ndc));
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

  function text(message) {
    $('caption').textContent = message;
  }

  function syncSpatialHUD() {
    let m = '穿过门洞，步入红屋顶庭院';
    let sub = '左摇杆平移 · 右摇杆上下 / A上升 / B下降';
    if (phase === 'intro') {
      m = '聆听贺波先生的指引';
      sub = '扣动扳机键或按 A 开始浮空寻找';
    } else if (phase === 'hunt') {
      m = '在浮空人群中找出带着金光咖啡券的礼帽绅士';
      sub = `已辨认消散 ${removed} 位 · 左摇杆平移 · 右摇杆上下/A/B 升降`;
    } else if (phase === 'ticket') {
      m = '点选或伸手收下悬浮的 Phillies 咖啡券';
      sub = '激光瞄准扣扳机，或直接飞近伸手触碰';
    } else if (phase === 'leaving') {
      m = '记忆信物已归档，准备返回主展厅…';
      sub = '正在同步进度';
    }
    spatialUI.setMission({
      title: '《戈尔康达》VR 浮空',
      mission: m,
      sub,
      hint: '左手 Y 打开 VR 菜单'
    });
  }

  function returnToGallery(justRestored = false) {
    const dest = buildHubReturnUrl({
      fromChapter: 'golconda',
      justRestored: justRestored ? 'golconda' : '',
      state,
      vr: justRestored ? (completedWasVR || xr.isPresenting()) : xr.isPresenting(),
      autoplay: true,
      config
    });
    lookControls.reset();
    xr.navigateSafely(dest, { preserveSession: true });
  }

  function setMode(next, fromXR = false) {
    const prevMode = mode;
    mode = next;
    keys.clear();
    spatialUI.setLoadingBanner({ visible: false });
    spatialUI.setTransition(0);
    $('cover').hidden = next !== 'menu';
    $('pause').hidden = next !== 'pause';
    $('hud').hidden = next !== 'play' || fromXR;
    if (next === 'play') {
      sfx.unlock();
      if (prevMode === 'pause') sfx.playPause(false);
      if (phase === 'entry' && !gateSoundPlayed) {
        gateSoundPlayed = true;
        sfx.playGolcondaGateEnter();
      }
      canvas.focus();
      syncSpatialHUD();
    } else {
      if (next === 'pause' && prevMode === 'play') sfx.playPause(true);
      lookControls.reset();
    }
  }

  function pause() {
    if (mode !== 'play' || phase === 'leaving') return;
    if (xr.isPresenting()) {
      rebuildVRMenu();
      spatialUI.toggleMenu(renderer.xr.getCamera(camera));
      return;
    }
    setMode('pause');
  }

  function intro() {
    phase = 'intro';
    sfx.playDialogueAdvance();
    $('mission').textContent = '听贺波先生说话';
    text(
      xr.isPresenting()
        ? '「在这里，你可以飞。左摇杆平移，右摇杆上下（或 A 上升 / B 下降）。戴礼帽的人里，只有一位带着咖啡券，留意那一点金光。」'
        : mobileControls.isMobile
        ? '贺波先生　「在这里，你可以飞。左下角摇杆移动，右侧按键上升/下降，滑屏环顾。\n戴礼帽的人里，只有一位带着咖啡票，留意那一点金光。」'
        : '贺波先生　「在这里，你可以飞。按住 E 上升，Q 下降。\n戴礼帽的人里，只有一位带着咖啡券。留意那一点金光。」'
    );
    spatialUI.setDialogue({
      visible: true,
      speaker: '贺波先生',
      text: '在这里，你可以飞。左摇杆平移，右摇杆上下（或 A 上升 / B 下降）。戴礼帽的人里，只有一位带着咖啡券，留意那一点金光。',
      tip: '扣动扳机键 / 按 A 开始飞行寻找'
    });
    syncSpatialHUD();
  }

  function hunt() {
    phase = 'hunt';
    sfx.playGolcondaTakeoff();
    xr.pulseHaptics('both', 0.45, 55);
    text('');
    spatialUI.setDialogue({ visible: false });
    $('mission').textContent = '在人群中找到带着咖啡券的人';
    $('count').textContent = mobileControls.isMobile
      ? '左下摇杆平移 · 右侧上升/下降 · 滑屏环顾 · 对准后点「交互」'
      : 'E 上升 · Q 下降 · WASD 移动 · 按住鼠标拖动环顾 · 左键点选';
    syncSpatialHUD();
  }

  function hitWithRaycaster() {
    if (!sceneReady) return null;
    if (phase === 'ticket') {
      const hits = ray.intersectObject(ticket);
      return hits.length ? { target: 'ticket', point: hits[0].point.clone(), distance: hits[0].distance } : null;
    }
    if (phase !== 'hunt') return null;
    let best = null, distance = Infinity, bestPoint = null;
    for (const f of flyers) {
      if (f.gone) continue;
      const center = f.figure.position.clone();
      center.y += 0.90;
      if (ray.ray.distanceSqToPoint(center) > 1.55) continue;
      const result = ray.intersectObject(f.figure, true)[0];
      if (result && result.distance < distance) {
        best = f;
        distance = result.distance;
        bestPoint = result.point.clone();
      }
    }
    return best ? { target: best, point: bestPoint, distance } : null;
  }

  function hitDesktop(point) {
    ray.setFromCamera(point, camera);
    return hitWithRaycaster();
  }

  function hitWorldRay(customRay) {
    ray.set(customRay.origin, customRay.direction);
    return hitWithRaycaster();
  }

  function collectTicket() {
    if (phase !== 'ticket') return;
    phase = 'leaving';
    keys.clear();
    sfx.playTicketCollect();
    xr.pulseHaptics('both', 0.65, 90);
    state = markChapterRestored('golconda');
    completedWasVR = xr.isPresenting();
    text('已收下 Phillies 咖啡券 · 记忆信物已归档');
    spatialUI.showToast('已收下 Phillies 咖啡券 · 准备返回主展厅…', 3.0);
    $('use').hidden = true;
    $('mission').textContent = '信物已归档，准备返回主展厅…';
    syncSpatialHUD();
  }

  function pickResult(res) {
    if (mode !== 'play') return;
    if (phase === 'intro') { hunt(); return; }
    if (!res) return;
    const target = res.target;
    if (target === 'ticket') { collectTicket(); return; }
    target.gone = true;
    target.fade = 0;
    const isTrueFind = target === flyers[real];
    particles?.burst(target.figure, isTrueFind);
    xr.pulseHaptics('both', 0.5, 50);
    if (isTrueFind) {
      sfx.setGolcondaMusicBoxClear(true);
      sfx.playGolcondaTrueFind();
      phase = 'ticket';
      ticket.position.copy(target.figure.position);
      ticket.position.y += 1.18;
      ticket.visible = true;
      $('mission').textContent = '点选或伸手收下 Phillies 咖啡票，完成本关';
      $('count').textContent = '';
      text('他的身影化作金光散开，八音盒旋律变得清晰，留下一张印着 Phillies 的咖啡票。');
      spatialUI.showToast('找到了！八音盒旋律变得清晰，请收下 Phillies 咖啡票！', 4.2);
      syncSpatialHUD();
    } else {
      sfx.playBowlerVanish();
      removed++;
      $('count').textContent = '已消散 ' + removed + ' 位 · E 上升 / Q 下降';
      syncSpatialHUD();
    }
  }

  function applyFlightMove(dx, dz, dy, dt) {
    if (!fit) return;
    const p = playerRig.position;
    const oldX = p.x, oldY = p.y, oldZ = p.z;
    p.x = clamp(p.x + dx, fit.west, fit.east);
    p.z = clamp(p.z + dz, fit.far, fit.near);
    p.y = clamp(p.y + dy, 0, 14.5);

    const horizDist = Math.hypot(p.x - oldX, p.z - oldZ);
    const totalSpeed = Math.hypot(p.x - oldX, p.y - oldY, p.z - oldZ) / Math.max(dt, 0.001);
    const altRatio = clamp(p.y / 12, 0, 1);
    sfx.setGolcondaFlight(altRatio, clamp(totalSpeed / 8, 0, 1));
    if (p.y <= 0.16 && horizDist > 0.0001) {
      sfx.accumulateStep(horizDist, 'pavement');
    }
  }

  function flyDesktop(dt) {
    const turn = +keys.has('ArrowLeft') - +keys.has('ArrowRight');
    if (turn) camera.rotation.y += turn * 1.65 * dt;
    const joy = mobileControls.getMove();
    const fw = clamp((+keys.has('KeyW') || +keys.has('ArrowUp')) - (+keys.has('KeyS') || +keys.has('ArrowDown')) + joy.y, -1, 1);
    const side = clamp(+keys.has('KeyD') - +keys.has('KeyA') + joy.x, -1, 1);
    const vertical = clamp(+keys.has('KeyE') - +keys.has('KeyQ') + mobileControls.getFly(), -1, 1);
    const speedVal = keys.has('ShiftLeft') || keys.has('ShiftRight') ? 8 : 4.3;
    let dx = 0, dz = 0, dy = 0;
    const mag = Math.hypot(fw, side, vertical);
    if (mag > 0.001) {
      const step = (speedVal * dt * Math.min(1, mag)) / mag;
      const a = playerRig.rotation.y + camera.rotation.y;
      dx = (side * Math.cos(a) - fw * Math.sin(a)) * step;
      dz = (-side * Math.sin(a) - fw * Math.cos(a)) * step;
      dy = vertical * step;
    }
    applyFlightMove(dx, dz, dy, dt);
  }

  function rebuildVRMenu() {
    const prefs = xr.getPrefs();
    spatialUI.setMenuConfig({
      title: '《戈尔康达》· VR 飞行菜单',
      subtitle: '第二幅记忆画作 · 扳机选择',
      items: [
        { id: 'resume', label: '继续空中探索', variant: 'primary', onClick: () => spatialUI.closeMenu() },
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
          label: `飞行防晕护盾：${prefs.vignette ? '已开启（推荐）' : '已关闭'}`,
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
    desktopEyeHeight: 1.62,
    moveSpeed: 3.9,
    sprintSpeed: 6.8,
    enableFlight: true,
    flightSpeed: 3.4,
    framebufferScaleFactor: 0.78,
    foveation: 0.85,
    vrPrefs: state.vrPrefs,
    onMoveDelta: (dx, dz) => {
      if (phase === 'hunt' || phase === 'ticket') applyFlightMove(dx, dz, 0, frameDt);
    },
    onFlyDelta: dy => {
      if (phase === 'hunt' || phase === 'ticket') applyFlightMove(0, 0, dy, frameDt);
    },
    onInteractRay: customRay => {
      if (mode !== 'play') return;
      if (phase === 'intro') { hunt(); return; }
      pickResult(hitWorldRay(customRay));
    },
    onAdvanceDialogue: () => {
      if (mode === 'play' && phase === 'intro') hunt();
    },
    onMenuToggle: isOpen => {
      if (isOpen) rebuildVRMenu();
    },
    onSessionChange: presenting => {
      quality?.setVRMode(presenting);
      if (presenting) {
        if (sceneReady) setMode('play', true);
        else {
          spatialUI.setTransition(1, '#8bb6d6', '#1e2730');
          spatialUI.setLoadingBanner({ visible: true, stage: '第二阶段 · 中年迷惘期', title: '《戈尔康达》', subtitle: '正在加载红屋顶庭院，请稍候…' });
        }
        rebuildVRMenu();
      } else {
        quality?.resize();
      }
    },
    onProximityTouch: handPos => {
      if (sceneReady && mode === 'play' && phase === 'ticket' && ticket.visible) {
        if (handPos.distanceTo(ticket.position) < 0.52) collectTicket();
      }
    }
  });

  xr.consumeEarlySessionGranted();

  const spark = new SparkRenderer(createCrispSparkOptions(renderer, 'golconda'));
  scene.add(spark);
  quality = installQualityController({
    spark,
    camera,
    renderer,
    initialVRQuality: state.vrPrefs?.vrQuality || 'balanced',
    onNotice: msg => {
      $('caption').textContent = msg;
      spatialUI.showToast(msg, 2.8);
    }
  });
  quality.setVRMode(xr.isPresenting());
  addEventListener('resize', quality.resize);

  const scan = new SplatMesh({ url: ASSET_GOLCONDA_PLY, lod: true, nonLod: true });
  scene.add(scan);

  renderer.setAnimationLoop(time => {
    if (xr.isPresenting()) xr.update(0.016, time * 0.001);
    renderer.render(scene, camera);
  });

  const [fitRes, model, atlasRes, paving] = await Promise.all([
    fetch(ASSET_SURVEY_JSON).then(r => r.json()),
    new GLTFLoader().loadAsync(ASSET_BOWLER_GLB),
    new T.TextureLoader().loadAsync(ASSET_KNIGHT_WEBP),
    new T.TextureLoader().loadAsync(ASSET_PAVING_WEBP),
    scan.initialized
  ]);
  fit = fitRes;
  atlas = atlasRes;

  scan.matrixAutoUpdate = false;
  scan.matrix.set(...fit.matrix);
  scan.matrixWorldNeedsUpdate = true;

  paving.colorSpace = T.SRGBColorSpace;
  paving.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const ground = new T.Mesh(new T.PlaneGeometry(38, 35.4), new T.MeshBasicMaterial({ map: paving }));
  ground.rotation.set(-Math.PI / 2, 0, Math.PI);
  ground.position.set(-0.12, 0, 0.26);
  scene.add(ground);

  const sky = new T.Mesh(
    new T.SphereGeometry(170, 32, 16),
    new T.ShaderMaterial({
      side: T.BackSide,
      depthWrite: false,
      uniforms: { low: { value: new T.Color(0xd0d1cb) }, high: { value: new T.Color(0x789db9) } },
      vertexShader: 'varying vec3 dir;void main(){dir=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader:
        'varying vec3 dir;uniform vec3 low,high;void main(){gl_FragColor=vec4(mix(low,high,smoothstep(-.12,.87,normalize(dir).y)),1.);\n#include <colorspace_fragment>\n}'
    })
  );
  sky.renderOrder = -100;
  scene.add(sky);

  scene.add(new T.HemisphereLight(0xfff8eb, 0xa29b90, 1.9));
  const sun = new T.DirectionalLight(0xffe7c4, 1.55);
  sun.position.set(-9, 20, 11);
  scene.add(sun);

  atlas.colorSpace = T.SRGBColorSpace;
  atlas.generateMipmaps = false;
  atlas.minFilter = T.LinearFilter;
  atlas.repeat.set(1 / 6, 1 / 5);
  knight = new T.Mesh(
    new T.PlaneGeometry(0.92, 2.07),
    new T.MeshBasicMaterial({ map: atlas, alphaTest: 0.42, side: T.DoubleSide })
  );
  knight.position.fromArray(fit.guide);
  knight.position.y = 1.02;
  scene.add(knight);

  flyers = [];
  real = Math.floor(Math.random() * 25);
  for (let i = 0; i < 25; i++) {
    const figure = model.scene.clone(true);
    const col = i % 5;
    const row = Math.floor(i / 5);
    figure.name = 'bowler-' + i;
    figure.position.set(
      (col - 2) * 5.1 + Math.sin(i * 11.2),
      4.1 + ((row * 3 + col * 2) % 5) * 2.15 + Math.sin(i * 0.9) * 0.65,
      (row - 2) * 4.7 + Math.cos(i * 2.6)
    );
    figure.rotation.y = (i * 2.39) % (2 * Math.PI);
    figure.traverse(o => { if (o.isMesh) o.material = o.material.clone(); });
    scene.add(figure);
    flyers.push({ figure, base: figure.position.clone(), fade: 0, gone: false });
  }

  ticket = makeTicket();
  scene.add(ticket);
  ticket.visible = false;
  particles = createBowlerParticleSystem(scene);

  const glint = new T.Mesh(new T.SphereGeometry(0.044, 12, 8), new T.MeshBasicMaterial({ color: 0xffda86 }));
  glint.position.set(0.216, 0.89, 0.04);
  flyers[real].figure.add(glint);

  entry.set(fit.gate[0], 0, fit.gate[2]);
  threshold.set(fit.threshold[0], 0, fit.threshold[2]);
  const dx0 = knight.position.x - entry.x;
  const dz0 = knight.position.z - entry.z;
  const yaw0 = Math.atan2(-dx0, -dz0);
  xr.recenterRig(entry, yaw0);
  if (!xr.isPresenting()) {
    camera.rotation.x = clamp(Math.atan2(1.42 - 1.62, Math.hypot(dx0, dz0)), -1.1, 1.1);
  }
  sceneReady = true;

  xr.detectSupport().then(supported => {
    if (supported) {
      $('vrBtn').hidden = false;
      $('pauseVrBtn').hidden = false;
      if (fromVR) $('vrBtn').textContent = '继续 VR 模式穿过门洞（推荐）';
    }
  });

  const lookControls = createLookControls({
    canvas,
    camera,
    pitchLimit: 1.52,
    canLook: () => mode === 'play' && phase !== 'entry' && phase !== 'leaving' && !xr.isPresenting(),
    onUserActivity: () => sfx.unlock(),
    onClickInteract: e => {
      if (mode !== 'play') return;
      if (xr.isSimPreview() && spatialUI.isMenuOpen()) {
        spatialUI.triggerMenuClick({
          origin: camera.getWorldPosition(new T.Vector3()),
          direction: camera.getWorldDirection(new T.Vector3())
        });
        return;
      }
      if (phase === 'intro') { hunt(); return; }
      if (lookControls.isLocked() || !e) {
        pickResult(hitDesktop(new T.Vector2(0, 0)));
      } else {
        pickResult(hitDesktop(new T.Vector2((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2)));
      }
    },
    onFallbackNotice: msg => text(msg)
  });

  $('enter').onclick = () => setMode('play', false);
  $('resume').onclick = () => setMode('play', false);
  $('vrBtn')?.addEventListener('click', () => xr.toggleVR());
  $('pauseVrBtn')?.addEventListener('click', () => xr.toggleVR());
  $('coverBack')?.addEventListener('click', () => returnToGallery(false));
  $('backGallery')?.addEventListener('click', () => returnToGallery(false));
  $('returnNow')?.addEventListener('click', () => returnToGallery(true));

  document.addEventListener('keydown', e => {
    if (e.code === 'KeyM' && !e.repeat && mode !== 'menu') {
      sfx.toggleMute();
      state.muted = sfx.muted;
      saveState(state);
      updateSfxBtn();
      return;
    }
    if (mode !== 'play') return;
    sfx.unlock();
    if (e.code === 'Escape') { pause(); return; }
    if (e.code === 'KeyV' && !e.repeat) {
      const on = xr.toggleSimPreview();
      if (on) rebuildVRMenu();
      spatialUI.showToast(on ? '3D 空间 VR HUD 预览：开（按 B 打开 VR 菜单）' : '3D 空间 VR HUD 预览：关', 2.6);
      return;
    }
    if (e.code === 'KeyB' && !e.repeat && xr.isSimPreview()) {
      rebuildVRMenu();
      spatialUI.toggleMenu(camera);
      return;
    }
    if (e.code === 'KeyL' && !e.repeat) {
      sfx.playUiClick();
      lookControls.toggleLock();
      return;
    }
    if (e.code.startsWith('Arrow')) e.preventDefault();
    keys.add(e.code);
    if (e.code === 'Enter' && phase === 'intro') hunt();
  });
  document.addEventListener('keyup', e => keys.delete(e.code));
  addEventListener('blur', () => { keys.clear(); lookControls.reset(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden && !xr.isPresenting()) pause(); });

  rebuildVRMenu();
  syncSpatialHUD();

  let last = 0, slowTime = 0;
  renderer.setAnimationLoop(time => {
    const raw = (time - (last || time)) / 1000;
    const dt = Math.min(0.09, raw);
    frameDt = dt;
    last = time;
    const timeSec = time * 0.001;

    let xrRay = null;
    mobileControls.setVisible(mode === 'play' && phase !== 'entry' && phase !== 'leaving' && !xr.isPresenting() && !spatialUI.isMenuOpen());
    mobileControls.setFlightVisible(phase === 'hunt' || phase === 'ticket');
    if (mode === 'play') {
      clock += dt;
      xrRay = xr.update(dt, timeSec);

      if (phase === 'entry') {
        const oldX = playerRig.position.x, oldZ = playerRig.position.z;
        entryTime = Math.min(1, entryTime + dt * 0.62);
        playerRig.position.lerpVectors(entry, threshold, T.MathUtils.smoothstep(entryTime, 0, 1));
        if (!xr.isPresenting()) {
          const dx = knight.position.x - playerRig.position.x;
          const dy = 1.49 - 1.62;
          const dz = knight.position.z - playerRig.position.z;
          camera.rotation.y = Math.atan2(-dx, -dz);
          camera.rotation.x = clamp(Math.atan2(dy, Math.hypot(dx, dz)), -1.1, 1.1);
        }
        sfx.accumulateStep(Math.hypot(playerRig.position.x - oldX, playerRig.position.z - oldZ), 'pavement');
        if (entryTime === 1) intro();
      } else if (phase === 'hunt' || phase === 'ticket') {
        if (!xr.isPresenting() && !spatialUI.isMenuOpen()) flyDesktop(dt);
      } else if (phase === 'leaving') {
        endTime += dt;
        if (endTime > 0.9) {
          $('transition').hidden = false;
          spatialUI.setTransition(clamp((endTime - 0.9) / 1.7, 0, 1), '#8bb6d6', '#1e2730');
        }
        if (endTime > 2.7) {
          mode = 'complete';
          returnToGallery(true);
          return;
        }
      }
    } else if (xr.isPresenting()) {
      xr.update(dt, timeSec);
    }

    for (let i = 0; i < flyers.length; i++) {
      const f = flyers[i];
      if (!f.figure.visible) continue;
      f.figure.position.y = f.base.y + 0.21 * Math.sin(clock * 0.48 + i);
      f.figure.position.x = f.base.x + 0.22 * Math.sin(clock * 0.26 + i * 1.7);
    }
    particles?.update(dt);

    const headCam = xr.isPresenting() ? renderer.xr.getCamera(camera) : camera;
    headCam.getWorldPosition(headWorld);
    headCam.getWorldQuaternion(headQuat);

    if (ticket.visible) ticket.quaternion.copy(headQuat);
    const angle = Math.atan2(headWorld.x - knight.position.x, headWorld.z - knight.position.z);
    knight.rotation.y = angle;
    const frame = (Math.round((angle + 0.36) * 30 / (2 * Math.PI)) % 30 + 30) % 30;
    atlas.offset.set((frame % 6) / 6, (4 - Math.floor(frame / 6)) / 5);

    scene.updateMatrixWorld();
    camera.updateMatrixWorld();

    const focusRes = mode === 'play' && !spatialUI.isMenuOpen()
      ? (xrRay ? hitWorldRay(xrRay) : hitDesktop(ndc))
      : null;
    const focus = focusRes?.target || null;
    const focusKey = focus === 'ticket' ? 'ticket' : focus ? focus.figure.name : null;
    if (focusKey && focusKey !== lastFocusKey) {
      sfx.playFocusLock();
      xr.pulseHaptics('right', 0.14, 15);
    }
    lastFocusKey = focusKey;

    $('cross').classList.toggle('active', !!focus);
    const hint = phase === 'intro'
      ? '左键或回车 · 开始寻找'
      : focus === 'ticket'
      ? '左键 / 扳机 · 收下咖啡券'
      : focus
      ? '左键 / 扳机 · 辨认身影'
      : '';
    $('use').hidden = !hint;
    $('use').textContent = hint;
    mobileControls.setInteractState(
      phase === 'intro'
        ? { active: true, label: '开始飞行寻找', buttonText: '开始' }
        : focus === 'ticket'
        ? { active: true, label: '收下 Phillies 咖啡票', buttonText: '拾取' }
        : focus
        ? { active: true, label: '辨认礼帽绅士', buttonText: '交互' }
        : { active: false, label: '', buttonText: '交互' }
    );

    if (focusRes) {
      xr.highlightPrimaryRay(focusRes.distance, true);
      spatialUI.setFocus({
        label: focus === 'ticket' ? '扳机 / 伸手 · 收下 Phillies 咖啡券' : '扳机 · 辨认礼帽绅士',
        worldPoint: focusRes.point
      });
    } else {
      xr.highlightPrimaryRay(null, false);
      spatialUI.setFocus({
        guidePoint: phase === 'ticket' && ticket.visible ? ticket.position.clone().add(new T.Vector3(0, 0.35, 0)) : null
      });
    }

    renderer.render(scene, camera);

    if (mode === 'menu' && spark.activeSplats > 0 && $('enter').disabled) {
      $('enter').disabled = false;
      if ($('vrBtn')) $('vrBtn').disabled = false;
      if (xr.isPresenting()) {
        setMode('play', true);
      } else if (autoPlay && !autoEntered) {
        autoEntered = true;
        if (!fromVR || !xr.isSupported()) {
          setMode('play', false);
        } else {
          $('opening').textContent = '红屋顶庭院已就绪 · 点击上方按钮直接续接 VR 模式';
        }
      } else {
        $('opening').textContent = '红屋顶之间，戴礼帽的人悬在半空。';
      }
    }

    if (raw > 0.068) slowTime += dt;
    else slowTime = Math.max(0, slowTime - dt);
    if (slowTime > 3.5) {
      slowTime = 0;
      quality.gentleFpsGuard(1 / Math.max(raw, 0.01));
    }
  });

  window.dispatchEvent(new CustomEvent('archive404:ready', { detail: { scene, camera, renderer, playerRig, xr } }));
}
