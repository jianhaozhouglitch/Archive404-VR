import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

const PORTS = [8040, 8041, 8042, 8043, 8440, 8441, 8442, 8443];

export function findAdb() {
  const candidates = [
    process.env.ADB_PATH,
    path.join(process.env.LOCALAPPDATA || '', 'Android', 'Sdk', 'platform-tools', 'adb.exe'),
    'D:\\Android-Studio\\platform-tools\\adb.exe',
    'E:\\Android-Studio\\platform-tools\\adb.exe',
    'C:\\platform-tools\\adb.exe'
  ].filter(Boolean);

  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }

  try {
    const out = execFileSync(process.platform === 'win32' ? 'where.exe' : 'which', ['adb'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore']
    });
    const first = out.split(/\r?\n/).map(s => s.trim()).find(Boolean);
    if (first && fs.existsSync(first)) return first;
  } catch {}

  return null;
}

function runAdb(adbBin, args) {
  return execFileSync(adbBin, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

function main() {
  const adbBin = findAdb();
  if (!adbBin) {
    console.error('==========================================================');
    console.error('  未找到 adb.exe（Android Platform-Tools）。');
    console.error('  请先安装 Android Platform-Tools，或在环境变量中配置 ADB_PATH。');
    console.error('  快速安装命令：winget install Google.PlatformTools');
    console.error('==========================================================');
    process.exit(1);
  }

  console.log('==========================================================');
  console.log('  第404号档案馆 VR · Meta Quest USB 联调桥接工具 (ADB)');
  console.log('==========================================================');
  console.log(`ADB 路径: ${adbBin}`);

  let devicesOut = '';
  try {
    devicesOut = runAdb(adbBin, ['devices', '-l']);
  } catch (err) {
    console.error('执行 adb devices 失败:', err.message);
    process.exit(1);
  }

  const lines = devicesOut
    .split(/\r?\n/)
    .slice(1)
    .map(l => l.trim())
    .filter(Boolean);

  if (lines.length === 0) {
    console.log('\n[提示] 未检测到已连接的 Meta Quest 设备。');
    console.log('请确认：');
    console.log('  1. 已在 Meta Horizon 手机 App 中为 Quest 开启「开发者模式」；');
    console.log('  2. 使用支持数据传输的 USB-C 线连接 Quest 与电脑；');
    console.log('  3. 戴上头显，在弹窗中勾选并点击「始终允许 USB 调试」。');
    process.exit(2);
  }

  const unauthorized = lines.filter(l => /\bunauthorized\b/.test(l));
  if (unauthorized.length > 0) {
    console.log('\n[待授权] 检测到设备尚未同意 USB 调试：');
    unauthorized.forEach(l => console.log('  ', l));
    console.log('请戴上 Meta Quest 头显，点击弹出的「允许 USB 调试」后重新运行本工具。');
    process.exit(3);
  }

  const online = lines.filter(l => /\bdevice\b/.test(l));
  console.log('\n[已连接设备]');
  online.forEach(l => console.log('  ✓', l));

  console.log('\n[配置端口反向代理 adb reverse]');
  for (const port of PORTS) {
    try {
      runAdb(adbBin, ['reverse', `tcp:${port}`, `tcp:${port}`]);
      console.log(`  ✓ Quest localhost:${port}  -->  PC 127.0.0.1:${port}`);
    } catch (err) {
      console.error(`  ✗ 端口 ${port} 映射失败:`, err.message);
    }
  }

  if (process.argv.includes('--push-ca')) {
    const caFile = path.join(rootDir, 'certs', 'archive404-rootCA.crt');
    if (fs.existsSync(caFile)) {
      try {
        runAdb(adbBin, ['push', caFile, '/sdcard/Download/archive404-rootCA.crt']);
        console.log('\n[证书推送] ✓ 已将 archive404-rootCA.crt 推送至 Quest /sdcard/Download/');
      } catch (err) {
        console.error('[证书推送] 失败:', err.message);
      }
    }
  }

  console.log('\n==========================================================');
  console.log('  USB 联调已打通！（无需任何 HTTPS 证书警告）');
  console.log('  请在 Meta Quest Browser 中直接访问：');
  console.log('    http://localhost:8040/');
  console.log('  （在 Chromium/Quest 中 localhost 自动拥有 WebXR 安全上下文）');
  console.log('  如需 HTTPS 模式，也可访问：');
  console.log('    https://localhost:8440/');
  console.log('==========================================================');

  if (process.argv.includes('--open')) {
    const targetUrl = process.argv.includes('--https') ? 'https://localhost:8440/' : 'http://localhost:8040/';
    try {
      runAdb(adbBin, [
        'shell', 'am', 'start',
        '-a', 'android.intent.action.VIEW',
        '-d', targetUrl,
        'com.oculus.browser'
      ]);
      console.log(`\n[自动打开] ✓ 已向 Meta Quest Browser 发送打开指令：${targetUrl}`);
    } catch (err) {
      console.log(`\n[提示] 自动唤起 Quest 浏览器失败（可手动输入地址打开）: ${err.message}`);
    }
  }
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]).toLowerCase() === path.resolve(fileURLToPath(import.meta.url)).toLowerCase()
) {
  main();
}
