import * as THREE from 'three';
import { CHAPTERS, isChapterUnlocked, getChapterPrerequisite } from '../vendor/vr-kit/archiveState.js?v=20261218-mobile';
import {
  createPaintingShaderMaterial,
  createPortraitRevealMaterial,
  createLightBeamMaterial
} from './shaders.js?v=20261201-2048';

// ================= 程序化美术馆级纹理生成 =================

function createTerrazzoTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#edf0f4';
  ctx.fillRect(0, 0, 512, 512);

  // 细腻水磨石与极简石材斑点
  let seed = 404;
  const rand = () => ((seed = (1664525 * seed + 1013904223) >>> 0) / 4294967296);
  for (let i = 0; i < 1600; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const r = 0.6 + rand() * 2.2;
    const tone = Math.floor(210 + rand() * 34);
    ctx.fillStyle = `rgba(${tone},${tone + 2},${tone + 6},0.42)`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  // 极淡大尺寸美术馆地坪分隔缝
  ctx.strokeStyle = 'rgba(182, 190, 200, 0.38)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(1, 1, 510, 510);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(22, 22);
  return tex;
}

function createWarmWoodFloorTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#cfa97a';
  ctx.fillRect(0, 0, 512, 512);

  let seed = 8808;
  const rand = () => ((seed = (1664525 * seed + 1013904223) >>> 0) / 4294967296);

  const planks = 8;
  const plankW = 512 / planks;
  for (let col = 0; col < planks; col++) {
    const x0 = col * plankW;
    const baseL = 196 + Math.floor(rand() * 26);
    const baseG = Math.floor(baseL * 0.81);
    const baseB = Math.floor(baseL * 0.59);
    ctx.fillStyle = `rgb(${baseL},${baseG},${baseB})`;
    ctx.fillRect(x0, 0, plankW, 512);

    // 木纹丝理
    for (let i = 0; i < 38; i++) {
      const gx = x0 + rand() * plankW;
      ctx.strokeStyle = i % 3 === 0 ? 'rgba(130, 88, 48, 0.14)' : 'rgba(246, 222, 184, 0.16)';
      ctx.lineWidth = 0.6 + rand() * 1.4;
      ctx.beginPath();
      ctx.moveTo(gx, 0);
      ctx.bezierCurveTo(gx + rand() * 4 - 2, 170, gx + rand() * 4 - 2, 340, gx, 512);
      ctx.stroke();
    }

    // 拼接横缝
    const seamY = Math.floor(((col * 173 + 90) % 440) + 36);
    ctx.fillStyle = 'rgba(115, 78, 44, 0.34)';
    ctx.fillRect(x0, seamY, plankW, 2);
    ctx.fillRect(x0, 0, 1.5, 512);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(16, 16);
  return tex;
}

function createPlasterWallTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#f5f7fa';
  ctx.fillRect(0, 0, 512, 512);

  let seed = 109;
  const rand = () => ((seed = (1664525 * seed + 1013904223) >>> 0) / 4294967296);
  for (let i = 0; i < 3200; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const shade = Math.floor(236 + rand() * 19);
    ctx.fillStyle = `rgba(${shade},${shade},${shade + 2},0.35)`;
    ctx.fillRect(x, y, 2, 2);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 2);
  return tex;
}

function createPlaqueCanvas(chapter, restored) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 360;
  const ctx = canvas.getContext('2d');
  drawPlaque(ctx, chapter, restored, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return { canvas, ctx, tex };
}

export function drawPlaque(ctx, chapter, restored, warmth = 0, unlocked = true, prereq = null) {
  const w = 512, h = 360;
  const bg = warmth > 0.5 ? '#f5ebd8' : '#f8fafc';
  const border = warmth > 0.5 ? '#c6a575' : unlocked ? '#b8c6d4' : '#d6dde4';
  const titleColor = warmth > 0.5 ? '#2f2419' : unlocked ? '#1b242c' : '#6b7885';
  const mutedColor = warmth > 0.5 ? '#755e44' : unlocked ? '#5e6d7a' : '#8a96a3';

  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = border;
  ctx.lineWidth = 4;
  ctx.strokeRect(10, 10, w - 20, h - 20);

  // 顶部档案编号
  ctx.fillStyle = mutedColor;
  ctx.font = '600 22px "Microsoft YaHei", sans-serif';
  ctx.fillText(`ARCHIVE 404 · ${chapter.roman}`, 38, 60);

  // 细分割线
  ctx.fillStyle = restored ? '#c79744' : unlocked ? '#3d6385' : '#b4bec8';
  ctx.fillRect(38, 78, 92, 3);

  // 画名
  ctx.fillStyle = titleColor;
  ctx.font = '600 44px "Songti SC", "SimSun", serif';
  ctx.fillText(`《${chapter.title}》`, 34, 146);

  // 作者与阶段
  ctx.fillStyle = mutedColor;
  ctx.font = '400 24px "Microsoft YaHei", sans-serif';
  ctx.fillText(chapter.artist, 38, 196);
  ctx.fillText(chapter.stageLabel, 38, 234);

  // 状态胶囊
  if (restored) {
    ctx.fillStyle = 'rgba(199, 151, 68, 0.18)';
    ctx.fillRect(38, 268, 434, 52);
    ctx.fillStyle = '#9a6d22';
    ctx.font = '600 21px "Microsoft YaHei", sans-serif';
    ctx.fillText(`✓ 已修复锁定 · 信物：${chapter.relicName}`, 52, 302);
  } else if (!unlocked) {
    ctx.fillStyle = 'rgba(120, 134, 148, 0.14)';
    ctx.fillRect(38, 268, 434, 52);
    ctx.fillStyle = '#6f7d8b';
    ctx.font = '600 21px "Microsoft YaHei", sans-serif';
    const reqName = prereq?.title ? `《${prereq.title}》` : '上一幅画作';
    ctx.fillText(`🔒 未解锁 · 请先修复${reqName}`, 52, 302);
  } else {
    ctx.fillStyle = 'rgba(61, 99, 133, 0.15)';
    ctx.fillRect(38, 268, 434, 52);
    ctx.fillStyle = '#254a6b';
    ctx.font = '700 22px "Microsoft YaHei", sans-serif';
    ctx.fillText('● 当前可修复 · 点击 / 贴掌入画', 54, 302);
  }
}

function createPortraitPlaqueCanvas() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 360;
  const ctx = canvas.getContext('2d');
  const w = 512, h = 360;

  // 与前三幅画暖木展厅展签完全统一的版式与配色
  ctx.fillStyle = '#f5ebd8';
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = '#c6a575';
  ctx.lineWidth = 4;
  ctx.strokeRect(10, 10, w - 20, h - 20);

  // 顶部档案编号
  ctx.fillStyle = '#755e44';
  ctx.font = '600 22px "Microsoft YaHei", sans-serif';
  ctx.fillText('ARCHIVE 404 · IV', 38, 60);

  // 细分割线
  ctx.fillStyle = '#c79744';
  ctx.fillRect(38, 78, 92, 3);

  // 作品名称
  ctx.fillStyle = '#2f2419';
  ctx.font = '600 32px "Songti SC", "SimSun", Georgia, serif';
  ctx.fillText('作品：The Blue Veil', 36, 134);
  ctx.font = '600 30px "Songti SC", "SimSun", serif';
  ctx.fillText('（蓝色面纱）', 36, 178);

  // 作者署名
  ctx.fillStyle = '#755e44';
  ctx.font = '400 24px "Microsoft YaHei", sans-serif';
  ctx.fillText('作者：埃德蒙·查尔斯·塔贝尔', 38, 232);

  // 底部暖金状态胶囊
  ctx.fillStyle = 'rgba(199, 151, 68, 0.18)';
  ctx.fillRect(38, 268, 434, 52);
  ctx.fillStyle = '#9a6d22';
  ctx.font = '600 21px "Microsoft YaHei", sans-serif';
  ctx.fillText('✦ 核心记忆 · 终章珍藏显影', 52, 302);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return { canvas, ctx, tex };
}

export const TRUTH_INSCRIPTION_TEXT =
  '揭晓真相！这四幅画，正是画家年轻时与妻子在美术馆约会看展时共同欣赏过的作品。即便疾病抹去了他的大部分记忆，可在他的潜意识深处，构筑精神家园的蓝本，仍全部源于他们共同的艺术回忆与爱意。';

function wrapChineseLines(ctx, text, maxWidth) {
  const lines = [];
  const noLineStart = new Set(['，', '。', '！', '？', '、', '；', '：', '）', '》', '”', '’', ',', '.', '!', '?']);
  let line = '';
  for (const ch of String(text || '')) {
    const test = line + ch;
    if (ctx.measureText(test).width > maxWidth && line.length > 0) {
      if (noLineStart.has(ch)) {
        // 避头点：禁止中文标点出现在新行行首
        lines.push(line + ch);
        line = '';
      } else {
        lines.push(line);
        line = ch;
      }
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function drawRoundedPanel(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function drawInscription(ctx, hovered = false) {
  const w = 1680;
  const h = 520;
  ctx.clearRect(0, 0, w, h);

  // 温润美术馆展签底板（悬停时金色镶边轻柔点亮，提示可点击）
  ctx.save();
  drawRoundedPanel(ctx, 18, 18, w - 36, h - 36, 26);
  ctx.fillStyle = hovered ? 'rgba(255, 249, 236, 0.96)' : 'rgba(248, 240, 224, 0.92)';
  ctx.fill();
  ctx.lineWidth = hovered ? 6 : 3.5;
  ctx.strokeStyle = hovered ? '#c98e35' : 'rgba(176, 132, 68, 0.65)';
  ctx.stroke();

  // 顶部细金装饰线
  ctx.fillStyle = hovered ? '#c98e35' : 'rgba(176, 132, 68, 0.55)';
  ctx.fillRect(w / 2 - 120, 48, 240, 3);

  // 完整真相文字（逐字精确展示）
  ctx.fillStyle = '#2d2013';
  ctx.font = '600 41px "Source Han Serif SC", "Noto Serif SC", "Songti SC", "Microsoft YaHei", serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  const padX = 86;
  const lines = wrapChineseLines(ctx, TRUTH_INSCRIPTION_TEXT, w - padX * 2);
  const startY = 82;
  const lineH = 66;
  lines.forEach((line, idx) => {
    ctx.fillText(line, padX, startY + idx * lineH);
  });

  // 底部点击提示胶囊
  const btnW = 468;
  const btnH = 68;
  const btnX = (w - btnW) / 2;
  const btnY = h - btnH - 42;
  drawRoundedPanel(ctx, btnX, btnY, btnW, btnH, 34);
  ctx.fillStyle = hovered ? '#b87d2e' : 'rgba(176, 132, 68, 0.16)';
  ctx.fill();
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = hovered ? '#fff6e4' : 'rgba(166, 118, 52, 0.55)';
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = hovered ? '#fffaf0' : '#7a521f';
  ctx.font = '700 30px "Microsoft YaHei", "PingFang SC", sans-serif';
  ctx.fillText('点击此处文字 · 完成记忆修复', w / 2, btnY + btnH / 2 + 1);
  ctx.restore();
}

function createInscriptionCanvas() {
  const canvas = document.createElement('canvas');
  canvas.width = 1680;
  canvas.height = 520;
  const ctx = canvas.getContext('2d');
  drawInscription(ctx, false);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  return { canvas, ctx, tex };
}

// ================= 三件精致 3D 记忆信物模型 =================

function createRelicKey() {
  const g = new THREE.Group();
  const brass = new THREE.MeshStandardMaterial({
    color: 0xe3b95d,
    metalness: 0.72,
    roughness: 0.28,
    emissive: 0x5c3e0e,
    emissiveIntensity: 0.28
  });
  const bow = new THREE.Mesh(new THREE.TorusGeometry(0.032, 0.006, 12, 32), brass);
  bow.rotation.x = Math.PI / 2;
  bow.position.set(-0.055, 0.014, 0);
  bow.scale.y = 0.8;
  g.add(bow);

  const innerBow = new THREE.Mesh(new THREE.TorusGeometry(0.013, 0.004, 10, 24), brass);
  innerBow.rotation.x = Math.PI / 2;
  innerBow.position.set(-0.062, 0.014, 0);
  g.add(innerBow);

  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.115, 14), brass);
  shaft.rotation.z = Math.PI / 2;
  shaft.position.set(0.022, 0.014, 0);
  g.add(shaft);

  const tooth1 = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.010, 0.032), brass);
  tooth1.position.set(0.068, 0.014, 0.014);
  g.add(tooth1);

  const tooth2 = new THREE.Mesh(new THREE.BoxGeometry(0.009, 0.010, 0.022), brass);
  tooth2.position.set(0.048, 0.014, 0.010);
  g.add(tooth2);

  g.scale.setScalar(1.35);
  return g;
}

function createRelicCoffeeTicket() {
  const g = new THREE.Group();

  // 绘制与《戈尔康达》一致的高清复古 Phillies 咖啡票纹理
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');

  // 温润复古纸面底色
  ctx.fillStyle = '#e7d3a5';
  ctx.fillRect(0, 0, 512, 256);

  // 细腻纸质肌理
  for (let i = 0; i < 420; i++) {
    const x = ((i * 73) % 512);
    const y = ((i * 137) % 256);
    ctx.fillStyle = i % 2 === 0 ? 'rgba(128, 86, 44, 0.08)' : 'rgba(255, 250, 236, 0.12)';
    ctx.fillRect(x, y, 3, 2);
  }

  // 外双线复古咖啡券边框
  ctx.strokeStyle = '#7f4730';
  ctx.lineWidth = 4;
  ctx.strokeRect(14, 14, 484, 228);
  ctx.lineWidth = 1.5;
  ctx.strokeRect(23, 23, 466, 210);

  // 左右装饰小半圆票口
  ctx.fillStyle = '#7f4730';
  ctx.beginPath();
  ctx.arc(14, 128, 12, -Math.PI / 2, Math.PI / 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(498, 128, 12, Math.PI / 2, Math.PI * 1.5);
  ctx.fill();

  // 主标题与咖啡券文案
  ctx.fillStyle = '#4e2c18';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'italic 700 76px Georgia, "Times New Roman", serif';
  ctx.fillText('Phillies', 256, 102);

  ctx.fillStyle = '#7f4730';
  ctx.fillRect(108, 148, 296, 2);

  ctx.fillStyle = '#5a341e';
  ctx.font = '700 24px Georgia, "Times New Roman", serif';
  ctx.fillText('ONE CUP OF COFFEE', 256, 178);

  ctx.fillStyle = 'rgba(104, 62, 34, 0.78)';
  ctx.font = '600 17px "Microsoft YaHei", sans-serif';
  ctx.fillText('ARCHIVE 404 · 记忆信物', 256, 212);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;

  const faceMat = new THREE.MeshStandardMaterial({
    map: tex,
    roughness: 0.44,
    metalness: 0.05,
    emissive: 0x4b381d,
    emissiveMap: tex,
    emissiveIntensity: 0.36
  });
  const edgeMat = new THREE.MeshStandardMaterial({
    color: 0xc9b07d,
    roughness: 0.58,
    metalness: 0.08
  });

  // 竖立微仰的双面 3D 咖啡票卡片，旋转悬浮于中央展槽正上方，任何角度清晰可见
  const card = new THREE.Mesh(
    new THREE.BoxGeometry(0.24, 0.122, 0.008),
    [edgeMat, edgeMat, edgeMat, edgeMat, faceMat, faceMat]
  );
  card.position.set(0, 0.072, 0);
  card.rotation.x = -0.2;
  g.add(card);

  // 纤细古铜底座托条（与展台暖木质感呼应）
  const standMat = new THREE.MeshStandardMaterial({
    color: 0xd9ae62,
    metalness: 0.72,
    roughness: 0.3
  });
  const clip = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.012, 0.024), standMat);
  clip.position.set(0, 0.01, 0.008);
  g.add(clip);

  return g;
}

function createRelicRing() {
  const g = new THREE.Group();
  const silver = new THREE.MeshStandardMaterial({
    color: 0xeef1f5,
    metalness: 0.88,
    roughness: 0.16,
    emissive: 0x4b473e,
    emissiveIntensity: 0.28
  });
  const band = new THREE.Mesh(new THREE.TorusGeometry(0.036, 0.0075, 20, 48), silver);
  band.rotation.x = Math.PI * 0.36;
  band.position.y = 0.038;
  g.add(band);

  // 极细内环高光
  const inner = new THREE.Mesh(new THREE.TorusGeometry(0.031, 0.002, 12, 36), silver);
  inner.rotation.x = Math.PI * 0.36;
  inner.position.y = 0.038;
  g.add(inner);

  g.scale.setScalar(1.3);
  return g;
}

// ================= 主展厅建筑构建 =================

export async function buildGalleryEnvironment(scene, textureLoader) {
  const coldBg = new THREE.Color(0xeef2f6);
  const warmBg = new THREE.Color(0xf2e4cc);
  scene.background = coldBg.clone();
  scene.fog = new THREE.FogExp2(0xeef2f6, 0.034);

  // 主照明系统（冷白 ↔ 暖木平滑插值）
  const hemiLight = new THREE.HemisphereLight(0xf6f9ff, 0xd8dfe8, 1.38);
  scene.add(hemiLight);

  const keyDir = new THREE.DirectionalLight(0xf4f8ff, 0.92);
  keyDir.position.set(4.5, 9.5, 3.8);
  keyDir.castShadow = true;
  keyDir.shadow.mapSize.set(2048, 2048);
  keyDir.shadow.camera.near = 1;
  keyDir.shadow.camera.far = 26;
  keyDir.shadow.camera.left = -8.5;
  keyDir.shadow.camera.right = 8.5;
  keyDir.shadow.camera.top = 8.5;
  keyDir.shadow.camera.bottom = -8.5;
  keyDir.shadow.bias = -0.0005;
  scene.add(keyDir);

  const warmFill = new THREE.PointLight(0xffcb84, 0, 18, 1.3);
  warmFill.position.set(0, 3.6, 0);
  scene.add(warmFill);

  // 地面双层：冷白水磨石 + 暖米黄木地板（尾声柔和淡入）
  const terrazzoMat = new THREE.MeshStandardMaterial({
    map: createTerrazzoTexture(),
    color: 0xffffff,
    roughness: 0.42,
    metalness: 0.04
  });
  const coldFloor = new THREE.Mesh(new THREE.PlaneGeometry(110, 110), terrazzoMat);
  coldFloor.rotation.x = -Math.PI / 2;
  coldFloor.receiveShadow = true;
  scene.add(coldFloor);

  const woodFloorMat = new THREE.MeshStandardMaterial({
    map: createWarmWoodFloorTexture(),
    color: 0xf4dec0,
    roughness: 0.56,
    metalness: 0.04,
    transparent: true,
    opacity: 0
  });
  const warmFloor = new THREE.Mesh(new THREE.PlaneGeometry(110, 110), woodFloorMat);
  warmFloor.rotation.x = -Math.PI / 2;
  warmFloor.position.y = 0.003;
  warmFloor.receiveShadow = true;
  scene.add(warmFloor);

  // 中心建筑黄铜细地环
  const floorRingMat = new THREE.MeshStandardMaterial({
    color: 0xc5cdd6,
    roughness: 0.35,
    metalness: 0.55
  });
  const centerRing = new THREE.Mesh(new THREE.RingGeometry(0.95, 1.0, 64), floorRingMat);
  centerRing.rotation.x = -Math.PI / 2;
  centerRing.position.y = 0.006;
  scene.add(centerRing);

  // 四面独立悬浮极简展墙（冷白石膏 ↔ 暖米黄墙面）
  const plasterTex = createPlasterWallTexture();
  const wallMat = new THREE.MeshStandardMaterial({
    map: plasterTex,
    color: 0xf6f8fb,
    roughness: 0.86,
    metalness: 0.02
  });
  const trimWoodMat = new THREE.MeshStandardMaterial({
    color: 0xdce2e8,
    roughness: 0.65,
    metalness: 0.08
  });
  const coveGlowMat = new THREE.MeshBasicMaterial({
    color: 0xe3edf7
  });

  const wallConfigs = [
    { id: 'north', pos: [0, 2.22, -5.8], rotY: 0, width: 7.4 },
    { id: 'south', pos: [0, 2.22, 5.8], rotY: Math.PI, width: 7.0 },
    { id: 'west', pos: [-5.8, 2.22, 0], rotY: Math.PI / 2, width: 7.0 },
    { id: 'east', pos: [5.8, 2.22, 0], rotY: -Math.PI / 2, width: 7.0 }
  ];

  const wallMeshes = [];
  for (const wc of wallConfigs) {
    const group = new THREE.Group();
    group.position.set(...wc.pos);
    group.rotation.y = wc.rotY;

    const mainWall = new THREE.Mesh(new THREE.BoxGeometry(wc.width, 4.3, 0.28), wallMat);
    mainWall.castShadow = true;
    mainWall.receiveShadow = true;
    group.add(mainWall);

    // 底部悬空暗槽踢脚线 + 微光灯带
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(wc.width - 0.16, 0.07, 0.16), trimWoodMat);
    plinth.position.y = -2.185;
    group.add(plinth);

    const glowStrip = new THREE.Mesh(new THREE.BoxGeometry(wc.width - 0.24, 0.018, 0.02), coveGlowMat);
    glowStrip.position.set(0, -2.14, 0.135);
    group.add(glowStrip);

    // 顶部极简收边线（尾声呈现温润木线条）
    const crown = new THREE.Mesh(new THREE.BoxGeometry(wc.width + 0.04, 0.055, 0.31), trimWoodMat);
    crown.position.y = 2.16;
    group.add(crown);

    scene.add(group);
    wallMeshes.push(group);
  }

  // 外围“无边界极简虚拟美术馆”远景渐隐纯白建筑片墙与立柱
  const distantWallMat = new THREE.MeshStandardMaterial({
    color: 0xf2f5f9,
    roughness: 0.9,
    metalness: 0
  });
  const monoliths = [
    [-11.5, 3.6, -11.5, 0.45, 7.2, 5.2],
    [11.5, 3.6, -11.5, 0.45, 7.2, 5.2],
    [-11.5, 3.6, 11.5, 5.2, 7.2, 0.45],
    [11.5, 3.6, 11.5, 5.2, 7.2, 0.45],
    [-16.5, 4.2, -3.5, 0.5, 8.4, 4.2],
    [16.5, 4.2, 3.5, 0.5, 8.4, 4.2],
    [-3.8, 4.2, -16.5, 4.2, 8.4, 0.5],
    [3.8, 4.2, 16.5, 4.2, 8.4, 0.5]
  ];
  for (const [x, y, z, sx, sy, sz] of monoliths) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), distantWallMat);
    m.position.set(x, y, z);
    scene.add(m);
  }

  // 顶部悬浮天窗格栅与采光灯箱
  const skylightGroup = new THREE.Group();
  skylightGroup.position.y = 4.9;
  const frameBeamMat = new THREE.MeshStandardMaterial({ color: 0xe6ebf0, roughness: 0.6, metalness: 0.1 });
  const lightPanelMat = new THREE.MeshBasicMaterial({ color: 0xf9fbff });

  const outerSpan = 11.2;
  const beamThickness = 0.22;
  for (const s of [-1, 1]) {
    const bx = new THREE.Mesh(new THREE.BoxGeometry(outerSpan, 0.18, beamThickness), frameBeamMat);
    bx.position.z = s * (outerSpan / 2);
    skylightGroup.add(bx);
    const bz = new THREE.Mesh(new THREE.BoxGeometry(beamThickness, 0.18, outerSpan), frameBeamMat);
    bz.position.x = s * (outerSpan / 2);
    skylightGroup.add(bz);
  }
  // 内部两条发光灯带
  for (const offset of [-2.4, 2.4]) {
    const strip = new THREE.Mesh(new THREE.PlaneGeometry(8.8, 0.55), lightPanelMat);
    strip.rotation.x = Math.PI / 2;
    strip.position.set(0, -0.02, offset);
    skylightGroup.add(strip);
  }
  scene.add(skylightGroup);

  // ================= 载入四幅高清油画 =================
  const loadTex = url =>
    new Promise((resolve, reject) => {
      textureLoader.load(
        url,
        tex => {
          tex.colorSpace = THREE.SRGBColorSpace;
          tex.anisotropy = 8;
          resolve(tex);
        },
        undefined,
        reject
      );
    });

  const [bedroomTex, golcondaTex, nighthawksTex, portraitTex] = await Promise.all([
    loadTex('./assets/bedroom.jpg'),
    loadTex('./assets/golconda.jpg'),
    loadTex('./assets/nighthawks.jpg?v=20261201-2048'),
    loadTex('./assets/wife-blue-veil.jpg')
  ]);

  const paintingTexMap = {
    bedroom: bedroomTex,
    golconda: golcondaTex,
    nighthawks: nighthawksTex
  };

  // 通用画框材质（冷白期深钛灰 → 尾声温润胡桃木）
  const frameOuterMat = new THREE.MeshStandardMaterial({
    color: 0x262c34,
    roughness: 0.45,
    metalness: 0.28
  });
  const frameInnerMat = new THREE.MeshStandardMaterial({
    color: 0xf4f5f6,
    roughness: 0.82
  });
  const lampMetalMat = new THREE.MeshStandardMaterial({
    color: 0x2b3138,
    roughness: 0.35,
    metalness: 0.65
  });

  // 三幅画作锚点定义（挂在西、南、东三面展墙内侧）
  const wallPlacements = {
    west: { pos: new THREE.Vector3(-5.64, 2.02, 0), rotY: Math.PI / 2, normal: new THREE.Vector3(1, 0, 0) },
    south: { pos: new THREE.Vector3(0, 2.02, 5.64), rotY: Math.PI, normal: new THREE.Vector3(0, 0, -1) },
    east: { pos: new THREE.Vector3(5.64, 2.02, 0), rotY: -Math.PI / 2, normal: new THREE.Vector3(-1, 0, 0) }
  };

  const paintings = [];

  for (const ch of CHAPTERS) {
    const place = wallPlacements[ch.wall];
    const group = new THREE.Group();
    group.position.copy(place.pos);
    group.rotation.y = place.rotY;

    // 严格贴合《夜游者》原作 1024×676 宽画幅比例，避免画面横向压缩
    const pw = ch.id === 'nighthawks' ? 2.68 : 2.48;
    const ph = ch.id === 'nighthawks' ? 1.77 : 1.86;
    const shaderMat = createPaintingShaderMaterial(paintingTexMap[ch.id], ch.accentHex);
    const canvasMesh = new THREE.Mesh(new THREE.PlaneGeometry(pw, ph), shaderMat);
    canvasMesh.position.z = 0.045;
    canvasMesh.name = `painting-${ch.id}`;
    group.add(canvasMesh);

    // 美术馆深框背板 + 四边框条
    const backing = new THREE.Mesh(new THREE.BoxGeometry(pw + 0.24, ph + 0.24, 0.06), frameInnerMat);
    backing.position.z = 0.01;
    backing.castShadow = true;
    group.add(backing);

    const barDepth = 0.095, barThick = 0.065;
    const topBar = new THREE.Mesh(new THREE.BoxGeometry(pw + 0.28, barThick, barDepth), frameOuterMat);
    topBar.position.set(0, ph / 2 + 0.11, 0.03);
    const botBar = topBar.clone();
    botBar.position.y = -(ph / 2 + 0.11);
    const leftBar = new THREE.Mesh(new THREE.BoxGeometry(barThick, ph + 0.28, barDepth), frameOuterMat);
    leftBar.position.set(-(pw / 2 + 0.11), 0, 0.03);
    const rightBar = leftBar.clone();
    rightBar.position.x = pw / 2 + 0.11;
    group.add(topBar, botBar, leftBar, rightBar);

    // 顶部展灯支架 + 柔和 SpotLight
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.025, 0.56), lampMetalMat);
    arm.position.set(0, ph / 2 + 0.72, 0.28);
    group.add(arm);
    const head = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.062, 0.15, 16), lampMetalMat);
    head.rotation.x = Math.PI * 0.34;
    head.position.set(0, ph / 2 + 0.67, 0.56);
    group.add(head);

    const spot = new THREE.SpotLight(0xf2f7ff, 3.2, 8.5, Math.PI * 0.29, 0.65, 1.3);
    spot.position.set(0, ph / 2 + 0.64, 0.62);
    const spotTarget = new THREE.Object3D();
    spotTarget.position.set(0, 0, 0.04);
    group.add(spotTarget);
    spot.target = spotTarget;
    group.add(spot);

    // 展签铭牌（画框右侧）
    const plaqueData = createPlaqueCanvas(ch, false);
    const plaqueMat = new THREE.MeshStandardMaterial({
      map: plaqueData.tex,
      roughness: 0.45,
      metalness: 0.04
    });
    const plaqueMesh = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.32, 0.015), plaqueMat);
    plaqueMesh.position.set(pw / 2 + 0.48, -0.52, 0.018);
    group.add(plaqueMesh);

    scene.add(group);

    paintings.push({
      chapter: ch,
      group,
      canvasMesh,
      shaderMat,
      spot,
      plaqueData,
      normal: place.normal.clone(),
      centerWorld: place.pos.clone().addScaledVector(place.normal, 0.05),
      restoreVisual: 0,
      touchVisual: 0,
      hoverVisual: 0
    });
  }

  // ================= 第四面主墙（正北）：妻子动态肖像《微风中的蓝纱》与可点击真相文字 =================
  const northGroup = new THREE.Group();
  northGroup.position.set(0, 2.72, -5.64);

  // 严格匹配《微风中的蓝纱》原图 1284×1616 竖幅比例，无拉伸变形
  const portraitH = 2.08;
  const portraitW = portraitH * (1284 / 1616);
  const portraitMat = createPortraitRevealMaterial(portraitTex);
  const portraitMesh = new THREE.Mesh(new THREE.PlaneGeometry(portraitW, portraitH), portraitMat);
  portraitMesh.position.z = 0.032;
  northGroup.add(portraitMesh);

  // 妻子肖像画温润木框（随显影渐显）
  const portraitFrameMat = new THREE.MeshStandardMaterial({
    color: 0x6b4b2f,
    roughness: 0.42,
    metalness: 0.18,
    transparent: true,
    opacity: 0
  });
  const pfGroup = new THREE.Group();
  const pfTop = new THREE.Mesh(new THREE.BoxGeometry(portraitW + 0.16, 0.055, 0.065), portraitFrameMat);
  pfTop.position.set(0, portraitH / 2 + 0.035, 0.02);
  const pfBot = pfTop.clone();
  pfBot.position.y = -(portraitH / 2 + 0.035);
  const pfLeft = new THREE.Mesh(new THREE.BoxGeometry(0.055, portraitH + 0.14, 0.065), portraitFrameMat);
  pfLeft.position.set(-(portraitW / 2 + 0.035), 0, 0.02);
  const pfRight = pfLeft.clone();
  pfRight.position.x = portraitW / 2 + 0.035;
  pfGroup.add(pfTop, pfBot, pfLeft, pfRight);
  northGroup.add(pfGroup);

  // 与前三幅画完全一致的美术馆展签铭牌（挂于肖像画框右侧，随显影渐显）
  const portraitPlaqueData = createPortraitPlaqueCanvas();
  const portraitPlaqueMat = new THREE.MeshStandardMaterial({
    map: portraitPlaqueData.tex,
    roughness: 0.45,
    metalness: 0.04,
    transparent: true,
    opacity: 0
  });
  const portraitPlaqueMesh = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.32, 0.015), portraitPlaqueMat);
  portraitPlaqueMesh.name = 'portrait-plaque';
  portraitPlaqueMesh.position.set(portraitW / 2 + 0.44, -0.84, 0.018);
  portraitPlaqueMesh.visible = false;
  northGroup.add(portraitPlaqueMesh);

  // 画作下方可点击「揭晓真相！」说明牌（点击进入全黑“修复完成”场景）
  const inscriptionData = createInscriptionCanvas();
  const inscriptionMat = new THREE.MeshBasicMaterial({
    map: inscriptionData.tex,
    transparent: true,
    opacity: 0,
    toneMapped: false,
    depthWrite: false
  });
  const inscriptionMesh = new THREE.Mesh(new THREE.PlaneGeometry(3.26, 1.01), inscriptionMat);
  inscriptionMesh.name = 'epilogue-truth-inscription';
  inscriptionMesh.position.set(0, -(portraitH / 2 + 0.62), 0.042);
  northGroup.add(inscriptionMesh);

  const inscriptionWorldCenter = new THREE.Vector3(0, 2.72 - (portraitH / 2 + 0.62), -5.64 + 0.042);

  // 第四面主墙聚光暖灯
  const portraitSpot = new THREE.SpotLight(0xffdca6, 0, 10, Math.PI * 0.36, 0.72, 1.2);
  portraitSpot.position.set(0, 1.65, 1.35);
  const pTarget = new THREE.Object3D();
  pTarget.position.set(0, -0.1, 0.02);
  northGroup.add(pTarget);
  portraitSpot.target = pTarget;
  northGroup.add(portraitSpot);

  scene.add(northGroup);

  // ================= 中央可升降木质信物展台 =================
  const pedestalRoot = new THREE.Group();
  pedestalRoot.position.set(0, -1.25, 0); // 初始沉于地面之下

  const walnutMat = new THREE.MeshStandardMaterial({
    color: 0x6f4f33,
    roughness: 0.48,
    metalness: 0.08
  });
  const pedestalTopMat = new THREE.MeshStandardMaterial({
    color: 0x8b6745,
    roughness: 0.38,
    metalness: 0.1
  });
  const brassTrimMat = new THREE.MeshStandardMaterial({
    color: 0xdab26b,
    roughness: 0.28,
    metalness: 0.72
  });

  // 展台主体
  const pedBody = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.96, 0.56), walnutMat);
  pedBody.position.y = 0.48;
  pedBody.castShadow = true;
  pedBody.receiveShadow = true;
  pedestalRoot.add(pedBody);

  const pedTop = new THREE.Mesh(new THREE.BoxGeometry(1.66, 0.06, 0.66), pedestalTopMat);
  pedTop.position.y = 0.99;
  pedTop.castShadow = true;
  pedTop.receiveShadow = true;
  pedestalRoot.add(pedTop);

  const pedTrim = new THREE.Mesh(new THREE.BoxGeometry(1.68, 0.014, 0.68), brassTrimMat);
  pedTrim.position.y = 0.955;
  pedestalRoot.add(pedTrim);

  // 三个信物凹槽（左：黄铜旧钥匙，中：Phillies 咖啡票，右：素圈银戒指）
  const slotDefs = [
    { id: 'key', label: '放入黄铜旧钥匙', x: -0.48, model: createRelicKey(), color: '#ffd984' },
    { id: 'musicbox', label: '放入 Phillies 咖啡票', x: 0, model: createRelicCoffeeTicket(), color: '#ffe5b0' },
    { id: 'ring', label: '放入素圈银戒指', x: 0.48, model: createRelicRing(), color: '#fff0d4' }
  ];

  const slots = [];
  const wallCenterWorld = new THREE.Vector3(0, 2.72, -5.60);

  for (const sd of slotDefs) {
    const slotGroup = new THREE.Group();
    slotGroup.position.set(sd.x, 1.022, 0);

    // 凹槽暗金底盘
    const recess = new THREE.Mesh(
      new THREE.CylinderGeometry(0.145, 0.155, 0.012, 32),
      new THREE.MeshStandardMaterial({ color: 0x3b2919, roughness: 0.7 })
    );
    slotGroup.add(recess);

    // 凹槽发光导引环
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xffd78c,
      transparent: true,
      opacity: 0.45
    });
    const glowRing = new THREE.Mesh(new THREE.RingGeometry(0.132, 0.154, 36), ringMat);
    glowRing.rotation.x = -Math.PI / 2;
    glowRing.position.y = 0.008;
    slotGroup.add(glowRing);

    // 信物模型（放置后显现并柔和悬浮微转）
    sd.model.position.set(0, 0.032, 0);
    sd.model.visible = false;
    slotGroup.add(sd.model);

    // 槽位局部暖光
    const slotLight = new THREE.PointLight(0xffcf82, 0, 2.2, 1.8);
    slotLight.position.set(0, 0.25, 0);
    slotGroup.add(slotLight);

    pedestalRoot.add(slotGroup);

    // 体积暖光束（从槽位指向第四面主墙中心）
    const startWorld = new THREE.Vector3(sd.x, 1.12, 0);
    const beamVec = new THREE.Vector3().subVectors(wallCenterWorld, startWorld);
    const beamLen = beamVec.length();
    const beamGeo = new THREE.CylinderGeometry(0.46, 0.055, beamLen, 24, 1, true);
    const beamMat = createLightBeamMaterial(sd.color);
    const beamMesh = new THREE.Mesh(beamGeo, beamMat);
    beamMesh.position.copy(startWorld).addScaledVector(beamVec, 0.5);
    beamMesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), beamVec.clone().normalize());
    beamMesh.visible = false;
    scene.add(beamMesh);

    slots.push({
      id: sd.id,
      label: sd.label,
      group: slotGroup,
      ringMat,
      model: sd.model,
      slotLight,
      beamMesh,
      beamMat,
      beamIntensity: 0
    });
  }

  scene.add(pedestalRoot);

  // 漂浮尘埃/金色微光粒子（冷白时几不可见，尾声暖木美术馆中如阳光浮尘般温柔漂浮）
  const dustCount = 180;
  const dustPos = new Float32Array(dustCount * 3);
  for (let i = 0; i < dustCount; i++) {
    dustPos[i * 3] = (Math.random() - 0.5) * 12;
    dustPos[i * 3 + 1] = 0.4 + Math.random() * 4.2;
    dustPos[i * 3 + 2] = (Math.random() - 0.5) * 12;
  }
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
  const dustMat = new THREE.PointsMaterial({
    color: 0xffdf9e,
    size: 0.032,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  });
  const dustPoints = new THREE.Points(dustGeo, dustMat);
  scene.add(dustPoints);

  // ================= 冷白 ↔ 暖木平滑插值更新器 =================
  const cWallCold = new THREE.Color(0xf6f8fb);
  const cWallWarm = new THREE.Color(0xf3e5ce);
  const cTrimCold = new THREE.Color(0xdce2e8);
  const cTrimWarm = new THREE.Color(0x9d774e);
  const cCoveCold = new THREE.Color(0xe3edf7);
  const cCoveWarm = new THREE.Color(0xffdfa6);
  const cFrameCold = new THREE.Color(0x262c34);
  const cFrameWarm = new THREE.Color(0x5b3e24);
  const cHemiSkyCold = new THREE.Color(0xf6f9ff);
  const cHemiSkyWarm = new THREE.Color(0xfff1d6);
  const cHemiGndCold = new THREE.Color(0xd8dfe8);
  const cHemiGndWarm = new THREE.Color(0xcfa87a);
  const cDirCold = new THREE.Color(0xf4f8ff);
  const cDirWarm = new THREE.Color(0xffdfa8);
  const cSpotCold = new THREE.Color(0xf2f7ff);
  const cSpotWarm = new THREE.Color(0xffe1b0);
  const cSkylightCold = new THREE.Color(0xf9fbff);
  const cSkylightWarm = new THREE.Color(0xfff2d4);
  const cDistCold = new THREE.Color(0xf2f5f9);
  const cDistWarm = new THREE.Color(0xeadac1);

  let lastPlaqueWarm = false;

  function applyWarmth(w, time, state) {
    const t = THREE.MathUtils.clamp(w, 0, 1);

    scene.background.copy(coldBg).lerp(warmBg, t);
    scene.fog.color.copy(scene.background);
    scene.fog.density = THREE.MathUtils.lerp(0.034, 0.025, t);

    wallMat.color.copy(cWallCold).lerp(cWallWarm, t);
    trimWoodMat.color.copy(cTrimCold).lerp(cTrimWarm, t);
    coveGlowMat.color.copy(cCoveCold).lerp(cCoveWarm, t);
    frameOuterMat.color.copy(cFrameCold).lerp(cFrameWarm, t);
    distantWallMat.color.copy(cDistCold).lerp(cDistWarm, t);
    lightPanelMat.color.copy(cSkylightCold).lerp(cSkylightWarm, t);
    frameBeamMat.color.copy(cTrimCold).lerp(cTrimWarm, t * 0.75);
    floorRingMat.color.copy(cTrimCold).lerp(new THREE.Color(0xdab26b), t);

    woodFloorMat.opacity = t;
    hemiLight.color.copy(cHemiSkyCold).lerp(cHemiSkyWarm, t);
    hemiLight.groundColor.copy(cHemiGndCold).lerp(cHemiGndWarm, t);
    hemiLight.intensity = THREE.MathUtils.lerp(1.38, 1.55, t);

    keyDir.color.copy(cDirCold).lerp(cDirWarm, t);
    keyDir.intensity = THREE.MathUtils.lerp(0.92, 1.18, t);
    warmFill.intensity = t * 2.2;

    dustMat.opacity = t * 0.55;
    dustPoints.rotation.y = time * 0.015;

    for (const p of paintings) {
      const restored = Boolean(state?.restored?.[p.chapter.id]);
      const unlocked = state ? isChapterUnlocked(state, p.chapter.id) : true;
      p.shaderMat.uniforms.uWarmth.value = t;
      p.spot.color.copy(cSpotCold).lerp(cSpotWarm, Math.max(t, p.restoreVisual * 0.65));
      if (!unlocked && !restored) {
        p.spot.intensity = 1.25;
      } else if (!restored) {
        p.spot.intensity = 3.85 + 0.28 * Math.sin(time * 2.2);
      } else {
        p.spot.intensity = THREE.MathUtils.lerp(3.4, 4.4, Math.max(t, p.restoreVisual * 0.5));
      }
    }

    const isWarmPlaque = t > 0.5;
    if (isWarmPlaque !== lastPlaqueWarm && state) {
      lastPlaqueWarm = isWarmPlaque;
      for (const p of paintings) {
        drawPlaque(
          p.plaqueData.ctx,
          p.chapter,
          Boolean(state.restored[p.chapter.id]),
          t,
          isChapterUnlocked(state, p.chapter.id),
          getChapterPrerequisite(p.chapter.id)
        );
        p.plaqueData.tex.needsUpdate = true;
      }
    }
  }

  return {
    paintings,
    pedestalRoot,
    slots,
    portraitMat,
    portraitFrameMat,
    portraitPlaqueMat,
    portraitPlaqueMesh,
    inscriptionMat,
    inscriptionMesh,
    inscriptionData,
    inscriptionWorldCenter,
    portraitSpot,
    applyWarmth
  };
}
