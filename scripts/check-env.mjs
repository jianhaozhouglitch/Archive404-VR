import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getLocalIPv4Addresses } from './setup-certs.mjs';
import { findAdb } from './quest-adb-bridge.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

const subprojects = [
  { dir: '00-gallery-hub', name: '主展厅 · 第404号档案馆', asset: 'assets/bedroom.jpg', httpsPort: 8440, httpPort: 8040 },
  { dir: '01-bedroom-vr', name: '子项目 1 · 阿尔勒的卧室 VR', asset: 'assets/bedroom.ply', httpsPort: 8441, httpPort: 8041 },
  { dir: '02-golconda-vr', name: '子项目 2 · 戈尔康达 VR', asset: 'assets/golconda.ply', httpsPort: 8442, httpPort: 8042 },
  { dir: '03-nighthawks-vr', name: '子项目 3 · 夜游者 VR', asset: 'assets/01-splats-1(1).spz', httpsPort: 8443, httpPort: 8043 }
];

console.log('==============================================================');
console.log('  《第404号档案馆 VR》多子项目运行环境体检报告');
console.log('==============================================================');
console.log(`Node.js 版本 : ${process.version}`);

const certsOk =
  fs.existsSync(path.join(rootDir, 'certs', 'server.crt')) &&
  fs.existsSync(path.join(rootDir, 'certs', 'server.key'));
console.log(`HTTPS 证书   : ${certsOk ? '✓ 已生成 (certs/server.crt)' : '✗ 未生成（请运行 node scripts/setup-certs.mjs）'}`);

const adbBin = findAdb();
console.log(`Quest ADB    : ${adbBin ? '✓ ' + adbBin : '○ 未检测到（可选，仅 USB 直连需要）'}`);

const ips = getLocalIPv4Addresses().filter(ip => ip !== '127.0.0.1');
console.log(`局域网 IP    : ${ips.length ? ips.join(', ') : '仅本机 127.0.0.1'}`);

console.log('\n[4 个独立子项目完整性检查]');
let allGood = certsOk;
for (const sp of subprojects) {
  const base = path.join(rootDir, 'projects', sp.dir);
  const hasServer = fs.existsSync(path.join(base, 'server.mjs'));
  const hasIndex = fs.existsSync(path.join(base, 'index.html'));
  const hasCfg = fs.existsSync(path.join(base, 'project.config.json'));
  const hasAsset = fs.existsSync(path.join(base, sp.asset));
  const ok = hasServer && hasIndex && hasCfg && hasAsset;
  if (!ok) allGood = false;
  console.log(`  ${ok ? '✓' : '✗'} ${sp.dir.padEnd(18)} | HTTPS :${sp.httpsPort} / HTTP :${sp.httpPort} | ${sp.name}`);
  if (!ok) {
    console.log(`      server:${hasServer} index:${hasIndex} config:${hasCfg} asset:${hasAsset}`);
  }
}

console.log('\n总体状态:', allGood ? '✓ 全部就绪，可直接启动 Start-All-VR.cmd！' : '✗ 存在缺失项，请检查上方输出。');
if (!allGood) process.exit(1);
