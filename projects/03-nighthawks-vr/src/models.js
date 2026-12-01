import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

// Dimensions are metres. All props have their contact surface at local y = 0.
const v = (x, y, z) => new T.Vector3(x, y, z);
const mat = (color, roughness = 0.65, metalness = 0, extra = {}) =>
  new T.MeshStandardMaterial({ color, roughness, metalness, ...extra });

const ceramic = mat(0xf2e4c8, 0.22);
const bottleGreen = mat(0x1b4a41, 0.28);
const nickel = mat(0xabc2bd, 0.25, 0.63);
const brass = mat(0xd8a35d, 0.31, 0.54);
const bakelite = mat(0x262522, 0.32);
const brew = mat(0x351c11, 0.14);
const glass = mat(0xb2d2c9, 0.12, 0.12, {
  transparent: true, opacity: 0.16, depthWrite: false, side: T.DoubleSide,
});
const silver = mat(0xe3d9c7, 0.23, 0.56);

function piece(parent, geometry, material, x = 0, y = 0, z = 0) {
  const mesh = new T.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}
function oval(parent, material, center, radii, segments = 20) {
  const mesh = piece(parent, new T.SphereGeometry(1, segments, 14), material, ...center);
  mesh.scale.set(...radii);
  return mesh;
}
function box(parent, material, pos, size) {
  return piece(parent, new T.BoxGeometry(...size), material, ...pos);
}
function lathe(parent, material, profile, segments = 48) {
  return piece(parent, new T.LatheGeometry(profile.map(([r, y]) => new T.Vector2(r, y)), segments), material);
}
function tube(parent, material, path, radius, sides = 8, divisions = 18) {
  const curve = new T.CatmullRomCurve3(path.map(p => v(...p)), false, 'centripetal');
  return piece(parent, new T.TubeGeometry(curve, divisions, radius, sides, false), material);
}
function torus(parent, material, size, wire, x, y, z) {
  const ring = piece(parent, new T.TorusGeometry(size, wire, 10, 48), material, x, y, z);
  ring.rotation.x = Math.PI / 2;
  return ring;
}


// Bake static parts by material to keep draw calls low beside the scan renderer.
function bake(group) {
  const batches = new Map();
  group.updateMatrixWorld(true);
  group.traverse(obj => {
    if (!obj.isMesh) return;
    const geo = obj.geometry.index ? obj.geometry.toNonIndexed() : obj.geometry.clone();
    geo.applyMatrix4(obj.matrixWorld);
    if (!geo.attributes.normal) geo.computeVertexNormals();
    if (!batches.has(obj.material)) batches.set(obj.material, {p: [], n: []});
    const batch = batches.get(obj.material);
    batch.p.push(geo.attributes.position.array);
    batch.n.push(geo.attributes.normal.array);
    geo.dispose();
    obj.geometry.dispose();
  });
  group.clear();
  for (const [material, batch] of batches) {
    const geom = new T.BufferGeometry();
    for (const [key, arrays] of [['position', batch.p], ['normal', batch.n]]) {
      const combined = new Float32Array(arrays.reduce((n, a) => n + a.length, 0));
      let offset = 0;
      for (const arr of arrays) { combined.set(arr, offset); offset += arr.length; }
      geom.setAttribute(key, new T.BufferAttribute(combined, 3));
    }
    geom.computeBoundingSphere();
    piece(group, geom, material);
  }
  return group;
}

export function makeCup() {
  const g = new T.Group();
  g.name = 'Porcelain demitasse';
  lathe(g, ceramic, [[0,.002],[.029,.002],[.04,.004],[.057,.006],[.073,.012],
    [.074,.014],[.071,.016],[.054,.012],[.037,.008],[0,.008]]);
  torus(g, bottleGreen, .068,.0012,0,.014,0);
  lathe(g, ceramic, [[0,.008],[.027,.008],[.029,.012],[.027,.016],[.033,.022],
    [.039,.037],[.043,.062],[.044,.078],[.043,.080],[.040,.080],[.039,.076],
    [.038,.061],[.034,.041],[.026,.025],[.016,.021],[0,.021]]);
  tube(g, ceramic, [[.038,.066,0],[.049,.070,0],[.061,.066,0],
    [.064,.056,0],[.060,.045,0],[.048,.038,0],[.036,.037,0]],.0045,10);
  torus(g, bottleGreen,.0433,.0014,0,.072,0);
  torus(g, bottleGreen,.0428,.0006,0,.069,0);
  bake(g);
  const liquid = piece(g, new T.CylinderGeometry(.038,.037,.002,48), brew,0,.067,0);
  liquid.visible = false;
  g.userData.liquid = liquid;
  return g;
}

export function makePot() {
  const g = new T.Group();
  g.name = 'Diner coffee server';
  lathe(g, nickel, [[0,.001],[.066,.001],[.078,.006],[.079,.013],[.076,.017],[.070,.018]]);
  lathe(g, glass, [[.069,.012],[.081,.026],[.087,.055],[.086,.096],[.080,.124],
    [.068,.148],[.055,.168],[.052,.188],[.050,.192]], 56);
  lathe(g, brew, [[0,.013],[.068,.013],[.078,.028],[.083,.055],[.083,.090],
    [.080,.111],[.078,.113],[0,.113]], 56);
  torus(g, nickel,.085,.0023,0,.070,0);
  lathe(g, nickel, [[.052,.164],[.056,.168],[.057,.188],[.054,.192]]);
  lathe(g, bakelite, [[0,.189],[.054,.189],[.057,.194],[.054,.198],
    [.037,.205],[.012,.206],[.011,.216],[.017,.220],[.015,.225],[0,.226]]);
  tube(g, bakelite,[[-.050,.185,0],[-.078,.188,0],[-.109,.176,0],
    [-.120,.152,0],[-.119,.122,0],[-.104,.092,0],[-.082,.080,0]],.010,12,24);
  oval(g, nickel,[-.054,.178,0],[.012,.013,.018]);
  // Open tapered lip formed as a swept trough, including the inner surface.
  const spout = mat(0xb9cbc0,.30,.48,{side:T.DoubleSide});
  const verts = [], ids = [];
  const stations = [[.044,.165,.026,.020],[.061,.180,.024,.019],
    [.079,.193,.020,.013],[.095,.201,.015,.007]];
  for(let j=0;j<stations.length;j++){
    const [x,y,w,d]=stations[j];
    for(let i=0;i<=12;i++){
      const a = i / 12 * Math.PI;
      verts.push(x, y - d*Math.sin(a), w*Math.cos(a));
      const k = j*13+i;
      if (j && i) ids.push(k-14,k-13,k,k-14,k,k-1);
    }
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute('position',new T.Float32BufferAttribute(verts,3)); geo.setIndex(ids);
  geo.computeVertexNormals(); piece(g,geo,spout);
  return bake(g);
}

function makeSoftGreenGlowTexture(size = 128, coreAlpha = 0.85) {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const half = size / 2;
  const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(0.0, `rgba(215, 255, 232, ${coreAlpha})`);
  grad.addColorStop(0.28, `rgba(148, 245, 192, ${coreAlpha * 0.56})`);
  grad.addColorStop(0.62, `rgba(102, 224, 160, ${coreAlpha * 0.18})`);
  grad.addColorStop(1.0, 'rgba(84, 210, 145, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new T.CanvasTexture(canvas);
  tex.colorSpace = T.SRGBColorSpace;
  return tex;
}

export function makeRing() {
  const root = new T.Group();
  root.name = 'Silver keepsake';

  // 1) 放大至 2.6× 的银戒指本体（烘焙后独立居中，便于倾斜旋转）
  const body = new T.Group();
  const s = 2.6;
  const ringSilver = mat(0xf4eee2, 0.16, 0.42, {
    emissive: 0x3b5847,
    emissiveIntensity: 0.48
  });
  const ringStone = mat(0x9af2c8, 0.1, 0.16, {
    emissive: 0x42ad7b,
    emissiveIntensity: 0.72
  });
  torus(body, ringSilver, 0.0125 * s, 0.0022 * s, 0, 0.0025 * s, 0);
  oval(body, ringSilver, [0, 0.0045 * s, 0.012 * s], [0.0055 * s, 0.0035 * s, 0.005 * s]);
  const stone = piece(body, new T.OctahedronGeometry(0.0046 * s), ringStone, 0, 0.007 * s, 0.012 * s);
  stone.scale.set(1.04, 0.7, 1.02);
  for (const x of [-0.004 * s, 0.004 * s]) {
    oval(body, ringSilver, [x, 0.006 * s, 0.012 * s], [0.001 * s, 0.0018 * s, 0.001 * s]);
  }
  bake(body);
  // 将戒指几何中心移回局部原点，旋转时围绕中心优雅自转
  body.position.set(0, -0.011, 0);

  // 2) 倾斜悬浮与旋转结构：倾斜下沿离吧台桌面约 4.5~5.5 cm 清晰悬空（中心 y=0.082m）
  const baseHoverY = 0.082;
  const spinPivot = new T.Group();
  spinPivot.position.set(0, baseHoverY, 0);
  const tiltPivot = new T.Group();
  tiltPivot.rotation.set(0.58, 0, 0.28);
  tiltPivot.add(body);
  spinPivot.add(tiltPivot);
  root.add(spinPivot);

  // 3) 淡绿色游戏道具提示光效：柔和光晕 + 点光源 + 桌面脉冲光环 + 上升微光粒子
  const haloTex = makeSoftGreenGlowTexture(128, 0.78);
  const haloMat = new T.SpriteMaterial({
    map: haloTex,
    color: 0xb6ffd8,
    transparent: true,
    opacity: 0.56,
    blending: T.AdditiveBlending,
    depthWrite: false
  });
  const haloSprite = new T.Sprite(haloMat);
  haloSprite.scale.set(0.22, 0.22, 1);
  haloSprite.renderOrder = 2;
  spinPivot.add(haloSprite);

  const ringLight = new T.PointLight(0x96f7be, 0.62, 0.78, 1.8);
  ringLight.position.set(0, 0.005, 0);
  spinPivot.add(ringLight);

  // 桌面淡绿色基础光环 + 扩散脉冲波纹（强化 5 cm 悬浮高度感与可拾取提示）
  const innerRingMat = new T.MeshBasicMaterial({
    color: 0x9ef8c8,
    transparent: true,
    opacity: 0.44,
    blending: T.AdditiveBlending,
    depthWrite: false,
    side: T.DoubleSide
  });
  const innerRing = new T.Mesh(new T.RingGeometry(0.036, 0.044, 48), innerRingMat);
  innerRing.rotation.x = -Math.PI / 2;
  innerRing.position.y = 0.004;
  innerRing.renderOrder = 2;
  root.add(innerRing);

  const pulseRingMat = new T.MeshBasicMaterial({
    color: 0x80f2b4,
    transparent: true,
    opacity: 0.46,
    blending: T.AdditiveBlending,
    depthWrite: false,
    side: T.DoubleSide
  });
  const pulseRing = new T.Mesh(new T.RingGeometry(0.043, 0.051, 48), pulseRingMat);
  pulseRing.rotation.x = -Math.PI / 2;
  pulseRing.position.y = 0.005;
  pulseRing.renderOrder = 2;
  root.add(pulseRing);

  // 22 颗缓慢螺旋上升的淡绿色星尘光点
  const moteCount = 22;
  const motePos = new Float32Array(moteCount * 3);
  const moteCol = new Float32Array(moteCount * 3);
  const moteSeeds = new Float32Array(moteCount * 4); // phase, radius, angle, speed
  const cA = new T.Color(0xc6ffe0);
  const cB = new T.Color(0x78eca8);
  const tmpC = new T.Color();
  for (let i = 0; i < moteCount; i++) {
    moteSeeds[i * 4] = i / moteCount;
    moteSeeds[i * 4 + 1] = 0.026 + (i % 5) * 0.011;
    moteSeeds[i * 4 + 2] = i * 2.39996;
    moteSeeds[i * 4 + 3] = 0.34 + (i % 4) * 0.07;
    tmpC.copy(cA).lerp(cB, (i % 7) / 6);
    moteCol[i * 3] = tmpC.r;
    moteCol[i * 3 + 1] = tmpC.g;
    moteCol[i * 3 + 2] = tmpC.b;
  }
  const moteGeo = new T.BufferGeometry();
  moteGeo.setAttribute('position', new T.BufferAttribute(motePos, 3));
  moteGeo.setAttribute('color', new T.BufferAttribute(moteCol, 3));
  const moteTex = makeSoftGreenGlowTexture(64, 0.95);
  const moteMat = new T.PointsMaterial({
    size: 0.016,
    map: moteTex,
    vertexColors: true,
    transparent: true,
    opacity: 0.78,
    blending: T.AdditiveBlending,
    depthWrite: false,
    sizeAttenuation: true
  });
  const motes = new T.Points(moteGeo, moteMat);
  motes.frustumCulled = false;
  motes.renderOrder = 3;
  root.add(motes);

  let localTime = 0;
  function updateEffect(dt = 0.016, timeSec = null) {
    localTime = timeSec !== null ? timeSec : localTime + dt;
    const t = localTime;

    // 5 cm 悬浮微幅上下起伏 + 倾斜优雅自转
    spinPivot.position.y = baseHoverY + Math.sin(t * 2.3) * 0.006;
    spinPivot.rotation.y = t * 1.15;
    tiltPivot.rotation.x = 0.58 + Math.sin(t * 1.45) * 0.06;
    tiltPivot.rotation.z = 0.28 + Math.cos(t * 1.15) * 0.05;

    // 光晕与点光源柔和呼吸
    const breath = 0.5 + 0.5 * Math.sin(t * 2.6);
    const haloScale = 0.205 + breath * 0.036;
    haloSprite.scale.set(haloScale, haloScale, 1);
    haloMat.opacity = 0.44 + breath * 0.22;
    ringLight.intensity = 0.48 + breath * 0.28;

    // 桌面淡绿光环呼吸 + 周期扩散波纹
    innerRingMat.opacity = 0.32 + breath * 0.22;
    const innerScale = 0.96 + breath * 0.08;
    innerRing.scale.set(innerScale, innerScale, 1);

    const pulsePhase = (t * 0.54) % 1;
    const pulseScale = 0.88 + pulsePhase * 1.05;
    pulseRing.scale.set(pulseScale, pulseScale, 1);
    pulseRingMat.opacity = Math.sin(pulsePhase * Math.PI) * (1 - pulsePhase * 0.45) * 0.54;

    // 上升螺旋微光星尘粒子
    for (let i = 0; i < moteCount; i++) {
      const p = (moteSeeds[i * 4] + t * moteSeeds[i * 4 + 3]) % 1;
      const r = moteSeeds[i * 4 + 1] * (1.06 - p * 0.28);
      const ang = moteSeeds[i * 4 + 2] + t * 0.85 + p * 1.6;
      motePos[i * 3] = Math.cos(ang) * r;
      motePos[i * 3 + 1] = 0.008 + p * 0.135;
      motePos[i * 3 + 2] = Math.sin(ang) * r;
    }
    moteGeo.attributes.position.needsUpdate = true;
  }

  // 初始化第一帧姿态与粒子坐标
  updateEffect(0, 0);
  root.userData.update = updateEffect;
  root.userData.ringBody = body;
  root.userData.spinPivot = spinPivot;
  return root;
}

function makeAgedWoodPaintTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#1d2621';
  ctx.fillRect(0, 0, 256, 512);
  let seed = 4047;
  const rand = () => ((seed = (1664525 * seed + 1013904223) >>> 0) / 4294967296);
  // 油画笔触感做旧深炭墨绿木纹肌理（与原模型门柱质感一致）
  for (let i = 0; i < 900; i++) {
    const x = rand() * 256, y = rand() * 512;
    const w = 6 + rand() * 22, h = 18 + rand() * 68;
    const delta = Math.floor((rand() - 0.48) * 18);
    ctx.fillStyle = `rgba(${28 + delta}, ${38 + delta}, ${33 + delta}, 0.24)`;
    ctx.fillRect(x, y, w, h);
  }
  const tex = new T.CanvasTexture(canvas);
  tex.colorSpace = T.SRGBColorSpace;
  return tex;
}

function makeVintageGlassTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 384;
  const ctx = canvas.getContext('2d');
  // 复刻图 1 门窗那种带岁月水痕与室内微暖黄漫射的半透古典旧玻璃
  const grad = ctx.createLinearGradient(0, 0, 256, 384);
  grad.addColorStop(0, '#5e6250');
  grad.addColorStop(0.45, '#77765f');
  grad.addColorStop(1, '#4c4f42');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 384);

  let seed = 8123;
  const rand = () => ((seed = (1664525 * seed + 1013904223) >>> 0) / 4294967296);
  for (let i = 0; i < 650; i++) {
    const x = rand() * 256, y = rand() * 384;
    const r = 8 + rand() * 34;
    const v = Math.floor(82 + rand() * 55);
    ctx.fillStyle = `rgba(${v + 8}, ${v + 6}, ${v - 8}, 0.08)`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  // 边缘旧油灰暗晕
  ctx.strokeStyle = 'rgba(20, 26, 22, 0.55)';
  ctx.lineWidth = 14;
  ctx.strokeRect(0, 0, 256, 384);

  const tex = new T.CanvasTexture(canvas);
  tex.colorSpace = T.SRGBColorSpace;
  return tex;
}

export function makeDoor(width = .92, height = 2.05) {
  const g = new T.Group();
  g.name = 'Classical dark-green wooden diner door';

  const woodTex = makeAgedWoodPaintTexture();
  const darkWood = new T.MeshStandardMaterial({
    map: woodTex,
    color: 0xffffff,
    roughness: 0.68,
    metalness: 0.06
  });
  const moldingMat = mat(0x151c18, 0.62, 0.08);
  const kickMat = mat(0x434844, 0.58, 0.22); // 图 1 底部哑光锡石板灰防踢板
  const muntinMat = mat(0x1b221e, 0.55, 0.15);
  const agedBronze = mat(0x5b4a33, 0.42, 0.52); // 低调复古暗古铜锁具

  const stileW = 0.132;
  const topRailH = 0.135;
  const lockRailY = 0.68;
  const lockRailH = 0.105;
  const botRailH = 0.105;
  const depth = 0.046;

  // 1. 宽厚古典实木门四周边梃与中横档（严格对齐图 1 比例）
  const solid = new T.Group();
  box(solid, darkWood, [stileW / 2, height / 2, 0], [stileW, height, depth]);
  box(solid, darkWood, [width - stileW / 2, height / 2, 0], [stileW, height, depth]);

  const innerW = width - stileW * 2;
  const cx = width / 2;
  box(solid, darkWood, [cx, height - topRailH / 2, 0], [innerW, topRailH, depth]);
  box(solid, darkWood, [cx, lockRailY, 0], [innerW, lockRailH, depth]);
  box(solid, darkWood, [cx, botRailH / 2, 0], [innerW, botRailH, depth]);

  // 2. 上窗与下窗四周内凹古典压玻线脚 (Beveled Molding)
  const upBot = lockRailY + lockRailH / 2;
  const upTop = height - topRailH;
  const upH = upTop - upBot;
  const upCy = (upTop + upBot) / 2;
  const bead = 0.018, beadD = depth + 0.008;
  box(solid, moldingMat, [stileW + bead / 2, upCy, 0], [bead, upH, beadD]);
  box(solid, moldingMat, [width - stileW - bead / 2, upCy, 0], [bead, upH, beadD]);
  box(solid, moldingMat, [cx, upTop - bead / 2, 0], [innerW, bead, beadD]);
  box(solid, moldingMat, [cx, upBot + bead / 2, 0], [innerW, bead, beadD]);

  // 图 1 上窗内的纤细六格铁艺暗棂条（1竖 + 2横）
  box(solid, muntinMat, [cx, upCy, 0], [0.011, upH - bead * 2, 0.018]);
  box(solid, muntinMat, [cx, upBot + upH * 0.34, 0], [innerW - bead * 2, 0.009, 0.016]);
  box(solid, muntinMat, [cx, upBot + upH * 0.68, 0], [innerW - bead * 2, 0.009, 0.016]);

  // 3. 下段结构：上半截小玻璃格 + 中心竖棂，下半截哑光石板灰防踢板（1:1 复刻图 1）
  const lowBot = botRailH;
  const lowTop = lockRailY - lockRailH / 2;
  const kickH = 0.195;
  const subBarH = 0.028;
  const kickCy = lowBot + kickH / 2;
  box(solid, kickMat, [cx, kickCy, 0], [innerW - 0.016, kickH - 0.01, 0.026]);
  box(solid, moldingMat, [cx, lowBot + kickH + subBarH / 2, 0], [innerW, subBarH, depth * 0.92]);

  const smallGlassBot = lowBot + kickH + subBarH;
  const smallGlassH = lowTop - smallGlassBot;
  const smallGlassCy = (smallGlassBot + lowTop) / 2;
  box(solid, moldingMat, [stileW + bead / 2, smallGlassCy, 0], [bead, smallGlassH, beadD]);
  box(solid, moldingMat, [width - stileW - bead / 2, smallGlassCy, 0], [bead, smallGlassH, beadD]);
  box(solid, muntinMat, [cx, smallGlassCy, 0], [0.011, smallGlassH, 0.018]);

  // 4. 低调古朴的暗古铜门锁护板与圆球执手 + 合页（取代原先违和的亮金色大拉手）
  for (const side of [-1, 1]) {
    const z = side * (depth / 2 + 0.003);
    const kx = width - stileW * 0.48;
    box(solid, agedBronze, [kx, lockRailY + 0.04, z], [0.034, 0.145, 0.005]);
    piece(solid, new T.CylinderGeometry(0.008, 0.008, 0.032, 12), agedBronze, kx, lockRailY + 0.02, z + side * 0.016).rotation.x = Math.PI / 2;
    const knob = oval(solid, agedBronze, [kx, lockRailY + 0.02, z + side * 0.038], [0.023, 0.023, 0.018], 16);
    void knob;
  }
  for (const y of [height * 0.15, height * 0.52, height * 0.86]) {
    piece(solid, new T.CylinderGeometry(0.009, 0.009, 0.072, 10), agedBronze, 0, y, 0.020);
  }

  g.add(bake(solid));

  // 5. 半透复古油画肌理旧玻璃面板（保留 UV，温润微透）
  const vintageGlassMat = new T.MeshStandardMaterial({
    map: makeVintageGlassTexture(),
    roughness: 0.28,
    metalness: 0.08,
    transparent: true,
    opacity: 0.58,
    side: T.DoubleSide
  });
  const upperPane = new T.Mesh(new T.PlaneGeometry(innerW - bead * 1.5, upH - bead * 1.5), vintageGlassMat);
  upperPane.position.set(cx, upCy, 0);
  g.add(upperPane);

  const lowerPane = new T.Mesh(new T.PlaneGeometry(innerW - bead * 1.5, smallGlassH - 0.01), vintageGlassMat);
  lowerPane.position.set(cx, smallGlassCy, 0);
  g.add(lowerPane);

  return g;
}

/**
 * 固定在门洞上的古典深炭墨绿门套 + 图 1 同款门顶带竖棂上亮窗 (Transom Window) + 平顺青石门槛板
 */
export function makeDoorwayFrame(doorCfg, floorY = 0.10) {
  const root = new T.Group();
  root.name = 'Classical doorway jambs, transom window and threshold';
  root.position.fromArray(doorCfg.position);
  root.rotation.y = doorCfg.yaw || 0;

  const w = doorCfg.width;
  const doorH = doorCfg.height;
  const totalH = 2.74;

  const woodTex = makeAgedWoodPaintTexture();
  const frameWood = new T.MeshStandardMaterial({
    map: woodTex,
    color: 0xffffff,
    roughness: 0.70,
    metalness: 0.05
  });
  const darkTrim = mat(0x141b17, 0.65, 0.06);
  const stoneStep = mat(0x3a3d39, 0.82, 0.04);

  const solid = new T.Group();
  const jambW = 0.065;
  const jambDepth = 0.18;

  // 左右内门套立框（紧贴两边原生古典门柱内侧，遮齐点云毛边）
  box(solid, frameWood, [-jambW / 2 + 0.008, totalH / 2, 0], [jambW, totalH, jambDepth]);
  box(solid, frameWood, [w + jambW / 2 - 0.008, totalH / 2, 0], [jambW, totalH, jambDepth]);

  // 门楣中横梁 (Transom Bar, y = doorH .. doorH + 0.115) 与顶框横梁
  const barH = 0.115;
  box(solid, frameWood, [w / 2, doorH + barH / 2, 0], [w + jambW * 1.6, barH, jambDepth + 0.015]);
  box(solid, darkTrim, [w / 2, doorH + 0.012, 0], [w + jambW * 1.8, 0.022, jambDepth + 0.03]);

  const topFrameH = 0.11;
  box(solid, frameWood, [w / 2, totalH - topFrameH / 2, 0], [w + jambW * 1.6, topFrameH, jambDepth]);

  // 上亮窗内衬宽边与图 1 同款中心细竖棂
  const trBot = doorH + barH;
  const trTop = totalH - topFrameH;
  const trH = trTop - trBot;
  const trCy = (trBot + trTop) / 2;
  const insetW = 0.075;
  box(solid, darkTrim, [insetW / 2, trCy, 0], [insetW, trH, 0.065]);
  box(solid, darkTrim, [w - insetW / 2, trCy, 0], [insetW, trH, 0.065]);
  box(solid, darkTrim, [w / 2, trCy, 0], [0.014, trH, 0.024]);

  // 底部极薄暗青石压缝门槛条（与下方连续过渡的点云地面平齐贴合）
  box(solid, stoneStep, [w / 2, 0.006, 0], [w + 0.06, 0.012, 0.16]);

  root.add(bake(solid));

  // 上亮窗复古半透暖灰旧玻璃
  const transomGlass = new T.Mesh(
    new T.PlaneGeometry(w - insetW * 1.8, trH - 0.01),
    new T.MeshStandardMaterial({
      map: makeVintageGlassTexture(),
      roughness: 0.32,
      metalness: 0.06,
      transparent: true,
      opacity: 0.68,
      side: T.DoubleSide
    })
  );
  transomGlass.position.set(w / 2, trCy, 0);
  root.add(transomGlass);

  void floorY;
  return root;
}

/**
 * 程序化生成酒馆夜景金属反射环境贴图 (PMREM)，让金属窗框、咖啡壶、门五金呈现真实的冷银/暖金金属光泽与锐利棱边高光
 */
export function createDinerEnvMap(renderer) {
  const pmrem = new T.PMREMGenerator(renderer);
  const envScene = new T.Scene();
  envScene.background = new T.Color(0x182220);

  // 顶部模拟两组酒馆暖琥珀大顶灯反射面板
  const warmLamp = new T.MeshBasicMaterial({ color: 0xffdfaa });
  const p1 = new T.Mesh(new T.PlaneGeometry(5.5, 3.2), warmLamp);
  p1.position.set(1.2, 4.2, -1.0);
  p1.rotation.x = Math.PI / 2;
  envScene.add(p1);

  const p2 = new T.Mesh(new T.PlaneGeometry(4.5, 2.4), new T.MeshBasicMaterial({ color: 0xffefc9 }));
  p2.position.set(-2.5, 4.2, -2.2);
  p2.rotation.x = Math.PI / 2;
  envScene.add(p2);

  // 室外方向模拟冷青色城市路灯与街面微弱反光带
  const coolStreet = new T.MeshBasicMaterial({ color: 0x62807a });
  const s1 = new T.Mesh(new T.PlaneGeometry(12, 3.5), coolStreet);
  s1.position.set(6.5, 1.5, 0);
  s1.rotation.y = -Math.PI / 2;
  envScene.add(s1);

  const s2 = new T.Mesh(new T.PlaneGeometry(12, 3.5), new T.MeshBasicMaterial({ color: 0x526b68 }));
  s2.position.set(0, 1.5, 6.5);
  s2.rotation.y = Math.PI;
  envScene.add(s2);

  // 内部红木吧台暖褐漫射反射墙
  const warmWall = new T.Mesh(new T.PlaneGeometry(10, 4), new T.MeshBasicMaterial({ color: 0x6b4328 }));
  warmWall.position.set(-5.5, 1.0, -2.0);
  warmWall.rotation.y = Math.PI / 2;
  envScene.add(warmWall);

  const rt = pmrem.fromScene(envScene, 0.03);
  pmrem.dispose();
  return rt.texture;
}

function makeBrushedSteelTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  // 参照参考图：做旧拉丝浅钢灰 / 镀锌银灰金属底色（带轻微岁月氧化斑驳与垂直拉丝纹理）
  ctx.fillStyle = '#9aa39a';
  ctx.fillRect(0, 0, 256, 512);

  let seed = 19428;
  const rand = () => ((seed = (1664525 * seed + 1013904223) >>> 0) / 4294967296);

  // 纵向细腻拉丝金属划痕
  for (let i = 0; i < 1400; i++) {
    const x = rand() * 256;
    const y = rand() * 512;
    const h = 24 + rand() * 110;
    const bright = rand() > 0.45;
    ctx.fillStyle = bright ? 'rgba(222, 230, 222, 0.14)' : 'rgba(54, 62, 58, 0.16)';
    ctx.fillRect(x, y, 1 + rand() * 1.5, h);
  }
  // 轻微复古工业做旧氧化暗斑（让金属既锐利有棱角，又与复古油画酒馆自然融合）
  for (let i = 0; i < 160; i++) {
    const x = rand() * 256, y = rand() * 512, r = 6 + rand() * 24;
    ctx.fillStyle = rand() > 0.5 ? 'rgba(62, 70, 64, 0.10)' : 'rgba(182, 186, 174, 0.08)';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new T.CanvasTexture(canvas);
  tex.colorSpace = T.SRGBColorSpace;
  tex.wrapS = tex.wrapT = T.RepeatWrapping;
  tex.repeat.set(1, 2);
  return tex;
}

/**
 * 参照参考图构建有棱有角的做旧拉丝金属落地窗框架（含工字加强筋立柱、90° 弧形转角阶梯横梁、窗台金属压板与角码接头）
 */
export function makeMetalWindowFrame(floorY = 0.10) {
  const root = new T.Group();
  root.name = 'Brushed steel architectural diner window frame';

  const steelTex = makeBrushedSteelTexture();
  // 主金属型材：高金属度做旧拉丝钢/暗铝（带细腻拉丝贴图，迎光面泛冷银暖金锐利高光）
  const steelMat = new T.MeshStandardMaterial({
    map: steelTex,
    color: 0xd8dfd5,
    metalness: 0.78,
    roughness: 0.30
  });
  // 阶梯凹槽/压玻嵌条：深枪灰烤漆金属（与主型材形成清晰明暗折线，强化“有棱有角”的工业轮廓！）
  const darkChannelMat = new T.MeshStandardMaterial({
    color: 0x3b4440,
    metalness: 0.72,
    roughness: 0.36
  });
  // 边缘亮银倒角压条：更高反光抛光镀镍金属边（在灯光下勾勒锋利金属棱线）
  const edgeTrimMat = new T.MeshStandardMaterial({
    color: 0xcbd4cd,
    metalness: 0.88,
    roughness: 0.20
  });

  // 辅助：在两个水平点 (x0,z0) -> (x1,z1) 之间放置一段精确对齐方向、有棱有角的 Box 型材
  function addSegBox(material, x0, z0, x1, z1, yCenter, height, thick, inwardOffset = 0) {
    const dx = x1 - x0, dz = z1 - z0;
    const len = Math.hypot(dx, dz);
    if (len < 1e-4) return;
    // 沿轨迹向右（朝外）法向为 (dz/len, -dx/len)？先验算：
    // 侧段 (3.90, -4.11) -> (3.90, 0.05): dx=0, dz=+4.16 -> 外法向(+X) = (dz/len, -dx/len) = (1, 0)!
    // 前段 (3.24, 0.71) -> (-2.68, 0.71): dx=-5.92, dz=0 -> 外法向(+Z) = (dz/len, -dx/len) = (0, 1)!
    const nx = dz / len, nz = -dx / len;
    const mx = (x0 + x1) * 0.5 - nx * inwardOffset;
    const mz = (z0 + z1) * 0.5 - nz * inwardOffset;
    const mesh = new T.Mesh(new T.BoxGeometry(len + 0.008, height, thick), material);
    mesh.position.set(mx, yCenter, mz);
    mesh.rotation.y = -Math.atan2(dz, dx);
    root.add(mesh);
  }

  // 构建整圈弧形落地窗折线采样点（侧窗直线段 -> 12段精密圆弧转角 -> 前窗直线段）
  const poly = [];
  poly.push([3.86, -4.11]);
  poly.push([3.90, -3.55]);
  poly.push([3.90, 0.05]);
  const arcSteps = 12;
  const acx = 3.24, acz = 0.05, aR = 0.66;
  for (let i = 1; i <= arcSteps; i++) {
    const phi = (i / arcSteps) * (Math.PI / 2);
    poly.push([acx + aR * Math.cos(phi), acz + aR * Math.sin(phi)]);
  }
  poly.push([-2.68, 0.71]);

  // 1. 沿整圈轨迹构建三道“有棱有角”的阶梯复合金属横梁 + 窗下踢脚护条
  for (let i = 0; i < poly.length - 1; i++) {
    const [x0, z0] = poly[i];
    const [x1, z1] = poly[i + 1];

    // (a) 窗台宽金属压顶盖板 (y ~ 0.67m)：阶梯双层方钢 + 内外亮银金属棱边
    addSegBox(steelMat, x0, z0, x1, z1, 0.675, 0.036, 0.145, 0.012);
    addSegBox(darkChannelMat, x0, z0, x1, z1, 0.646, 0.024, 0.122, 0.015);
    addSegBox(edgeTrimMat, x0, z0, x1, z1, 0.695, 0.012, 0.022, 0.068); // 内侧锋利亮银压边
    addSegBox(edgeTrimMat, x0, z0, x1, z1, 0.695, 0.012, 0.022, -0.044); // 外侧锋利亮银压边

    // (b) 主落地窗上沿重型方钢中横梁 (y ~ 2.33m，复刻参考图顶部醒目金属横框！)
    addSegBox(steelMat, x0, z0, x1, z1, 2.345, 0.082, 0.088, 0.0);
    addSegBox(darkChannelMat, x0, z0, x1, z1, 2.295, 0.022, 0.062, 0.0); // 下压玻凹槽
    addSegBox(darkChannelMat, x0, z0, x1, z1, 2.394, 0.020, 0.062, 0.0); // 上压玻凹槽
    addSegBox(edgeTrimMat, x0, z0, x1, z1, 2.345, 0.018, 0.014, 0.044);  // 面向室内的凸起亮银金属棱线

    // (c) 顶檐收口方钢横梁 (y ~ 2.96m，与吊顶棱角分明咬合)
    addSegBox(steelMat, x0, z0, x1, z1, 2.97, 0.072, 0.11, 0.01);
    addSegBox(darkChannelMat, x0, z0, x1, z1, 2.926, 0.020, 0.072, 0.0);

    // (d) 矮墙裙底部深枪灰金属防踢脚护条 (y ~ 0.125m)
    addSegBox(darkChannelMat, x0, z0, x1, z1, floorY + 0.026, 0.052, 0.036, 0.052);
  }

  // 2. 构建有棱有角的工字/方钢复合垂直金属立柱（主立柱 + 上层高窗分格立柱）
  function addSteelMullion(x, z, rotY, y0, y1, mainW = 0.064, mainD = 0.092, withFlange = true) {
    const h = y1 - y0;
    const cy = (y0 + y1) * 0.5;
    const mGroup = new T.Group();
    mGroup.position.set(x, cy, z);
    mGroup.rotation.y = rotY;

    // 核心锐利方钢管柱
    const core = new T.Mesh(new T.BoxGeometry(mainW, h, mainD), steelMat);
    mGroup.add(core);

    // 左右深枪灰压玻凹槽侧条（形成工字钢般的明暗折角层次）
    const slotW = 0.014, slotD = mainD * 0.58;
    const sL = new T.Mesh(new T.BoxGeometry(slotW, h, slotD), darkChannelMat);
    sL.position.x = -(mainW / 2 + slotW / 2 - 0.002);
    const sR = sL.clone();
    sR.position.x = mainW / 2 + slotW / 2 - 0.002;
    mGroup.add(sL, sR);

    // 迎室内/室外两面凸起的亮银金属加强棱条（让立柱每一边都闪烁锋利金属高光！）
    const ribW = mainW * 0.42, ribD = 0.012;
    const ribIn = new T.Mesh(new T.BoxGeometry(ribW, h, ribD), edgeTrimMat);
    ribIn.position.z = -(mainD / 2 + ribD / 2 - 0.002);
    const ribOut = ribIn.clone();
    ribOut.position.z = mainD / 2 + ribD / 2 - 0.002;
    mGroup.add(ribIn, ribOut);

    // 底部与中横梁交接处的方形金属法兰盘/角码接头
    if (withFlange) {
      const baseFlange = new T.Mesh(new T.BoxGeometry(mainW + 0.036, 0.026, mainD + 0.036), darkChannelMat);
      baseFlange.position.y = -h / 2 + 0.013;
      mGroup.add(baseFlange);

      if (y0 < 2.30 && y1 > 2.40) {
        const collar = new T.Mesh(new T.BoxGeometry(mainW + 0.028, 0.115, mainD + 0.024), darkChannelMat);
        collar.position.y = 2.345 - cy;
        mGroup.add(collar);
      }
    }

    root.add(mGroup);
  }

  // 主落地窗金属立柱（rotY 使局部 +Z 朝向室外法向）
  // 侧窗法向 (+X) -> rotY = Math.PI / 2；前窗法向 (+Z) -> rotY = 0
  addSteelMullion(3.86, -4.11, Math.PI / 2, floorY, 2.98, 0.068, 0.098, true);
  addSteelMullion(3.90, -2.04, Math.PI / 2, 0.69, 2.98, 0.062, 0.090, true);
  addSteelMullion(3.90, 0.05, Math.PI / 2, 0.69, 2.98, 0.066, 0.094, true);
  // 街角圆弧中段 45° 加强斜柱（让弧形窗金属骨架更挺括有建筑力感）
  addSteelMullion(3.24 + 0.66 * Math.SQRT1_2, 0.05 + 0.66 * Math.SQRT1_2, Math.PI / 4, 0.69, 2.98, 0.050, 0.078, true);
  addSteelMullion(3.24, 0.71, 0, 0.69, 2.98, 0.066, 0.094, true);
  addSteelMullion(1.25, 0.71, 0, 0.69, 2.98, 0.062, 0.090, true);
  addSteelMullion(-1.20, 0.71, 0, 0.69, 2.98, 0.062, 0.090, true);
  addSteelMullion(-2.68, 0.71, 0, floorY, 2.98, 0.070, 0.098, true);

  // 上层扁格高窗纤细方钢分格竖梃 (y: 2.38 -> 2.94m)
  addSteelMullion(3.90, -3.08, Math.PI / 2, 2.38, 2.94, 0.036, 0.056, false);
  addSteelMullion(3.90, -1.00, Math.PI / 2, 2.38, 2.94, 0.036, 0.056, false);
  addSteelMullion(2.24, 0.71, 0, 2.38, 2.94, 0.036, 0.056, false);
  addSteelMullion(0.02, 0.71, 0, 2.38, 2.94, 0.036, 0.056, false);
  addSteelMullion(-1.94, 0.71, 0, 2.38, 2.94, 0.036, 0.056, false);

  return root;
}

export async function loadPatron() {
  const {scene: patron} = await new GLTFLoader().loadAsync(new URL('../assets/he-xixi.glb', import.meta.url).href);
  const body = patron.getObjectByName('He_Xixi') || patron.children[0];
  patron.name = '何熙熙';
  patron.userData.hands = {};
  for (const [side, coordinates] of Object.entries(body.userData.palms)) {
    const hand = new T.Object3D();
    hand.name = side + 'Palm';
    hand.position.fromArray(coordinates);
    hand.userData.rest = hand.position.clone();
    hand.userData.lift = new T.Vector3().fromArray(body.userData.palmLift[side]);
    body.add(hand);
    patron.userData.hands[side] = hand;
  }
  patron.userData.pose = (dt, bow, lift) => {
    const weights = body.morphTargetInfluences;
    weights[0] = T.MathUtils.damp(weights[0], bow, 3.2, dt);
    weights[1] = T.MathUtils.damp(weights[1], lift, 2.5, dt);
    for (const hand of Object.values(patron.userData.hands)) {
      hand.position.copy(hand.userData.rest).addScaledVector(hand.userData.lift, weights[1]);
    }
  };
  return patron;
}
