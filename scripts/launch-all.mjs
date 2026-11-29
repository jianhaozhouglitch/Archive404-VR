import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { ensureCerts, getLanIPv4List } from './setup-certs.mjs';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const projectsRoot = path.join(rootDir, 'projects');

const SUBPROJECTS = [
  { dir: '00-gallery-hub', label: '主展厅 · 第404号档案馆', httpPort: 8040, httpsPort: 8440 },
  { dir: '01-bedroom-vr', label: '子项目 I · 阿尔勒的卧室', httpPort: 8041, httpsPort: 8441 },
  { dir: '02-golconda-vr', label: '子项目 II · 戈尔康达', httpPort: 8042, httpsPort: 8442 },
  { dir: '03-nighthawks-vr', label: '子项目 III · 夜游者', httpPort: 8043, httpsPort: 8443 }
];

function waitForHealth(port, timeoutMs = 8000) {
  const start = Date.now();
  return new Promise(resolve => {
    function attempt() {
      const req = http.get(`http://127.0.0.1:${port}/health`, res => {
        res.resume();
        if (res.statusCode === 200) return resolve(true);
        retry();
      });
      req.on('error', retry);
      req.setTimeout(800, () => {
        req.destroy();
        retry();
      });
    }
    function retry() {
      if (Date.now() - start >= timeoutMs) return resolve(false);
      setTimeout(attempt, 200);
    }
    attempt();
  });
}

async function main() {
  console.log('====================================================================');
  console.log('  《第404号档案馆 VR》独立多子项目启动器（Meta Quest WebXR 就绪）');
  console.log('====================================================================');

  try {
    ensureCerts({ quiet: false });
  } catch (err) {
    console.warn('[警告] HTTPS 证书自动生成失败（将仅运行 HTTP 本地模式）:', err.message);
  }

  const extraArgs = process.argv.includes('--http-only') ? ['--http-only'] : [];
  const children = [];

  for (const sp of SUBPROJECTS) {
    const cwd = path.join(projectsRoot, sp.dir);
    const child = spawn(process.execPath, ['server.mjs', ...extraArgs], {
      cwd,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env }
    });
    child.stdout.on('data', chunk => {
      for (const line of chunk.toString().split(/\r?\n/)) {
        if (line.trim()) console.log('  ' + line);
      }
    });
    child.stderr.on('data', chunk => {
      for (const line of chunk.toString().split(/\r?\n/)) {
        if (line.trim()) console.error(`  [${sp.dir} ERR] ` + line);
      }
    });
    children.push({ sp, child });
  }

  const results = await Promise.all(SUBPROJECTS.map(sp => waitForHealth(sp.httpPort)));
  const lanList = getLanIPv4List();
  const primaryLan = lanList[0]?.address || '127.0.0.1';

  console.log('\n====================================================================');
  console.log('  4 个独立子项目运行状态汇总：');
  SUBPROJECTS.forEach((sp, idx) => {
    const ok = results[idx] ? '✓ 在线' : '✗ 启动超时';
    console.log(`    ${ok} | ${sp.label.padEnd(20)} | HTTPS :${sp.httpsPort}  /  HTTP :${sp.httpPort}`);
  });
  console.log('--------------------------------------------------------------------');
  console.log('  【方式 A · Meta Quest USB-C 直连（推荐，零证书提示）】');
  console.log('    1. 先运行 Connect-Quest-USB.cmd 建立 adb reverse 端口映射');
  console.log('    2. 在 Meta Quest Browser 打开: http://localhost:8040/');
  console.log('');
  console.log('  【方式 B · Meta Quest Wi-Fi 无线局域网直连】');
  console.log(`    ★ 主展厅入口  : https://${primaryLan}:8440/`);
  console.log(`    ★ 联调诊断页  : https://${primaryLan}:8440/quest-setup.html`);
  if (lanList.length > 1) {
    console.log('    其他网卡地址  : ' + lanList.slice(1).map(i => `https://${i.address}:8440/ (${i.name})`).join(' | '));
  }
  console.log('');
  console.log('  【方式 C · PC 桌面浏览器 / Quest Link PC VR 体验】');
  console.log('    ★ 本机直开    : http://localhost:8040/  (或 https://localhost:8440/)');
  console.log('    提示：桌面端按 V 可实时预览 3D 空间 VR HUD，按 B 打开 3D VR 菜单');
  console.log('--------------------------------------------------------------------');
  console.log('  按 Ctrl+C 或直接关闭本窗口，即可安全停止全部 4 个子项目服务。');
  console.log('====================================================================');

  if (process.argv.includes('--open') && process.platform === 'win32') {
    spawn('rundll32.exe', ['url.dll,FileProtocolHandler', 'http://localhost:8040/'], { windowsHide: true }).unref();
  }

  function killChildren() {
    for (const { child } of children) {
      try { child.kill(); } catch {}
    }
  }

  function shutdown() {
    console.log('\n正在关闭全部 4 个独立子项目服务…');
    killChildren();
    process.exit(0);
  }

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  process.on('exit', killChildren);
}

main();
