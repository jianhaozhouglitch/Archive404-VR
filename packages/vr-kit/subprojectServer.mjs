import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import { open, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';

const root = path.dirname(fileURLToPath(import.meta.url));
const configPath = path.join(root, 'project.config.json');
const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.spz': 'application/octet-stream',
  '.ply': 'application/octet-stream',
  '.glb': 'model/gltf-binary',
  '.wasm': 'application/wasm',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.crt': 'application/x-x509-ca-cert'
};

function findCertDir() {
  const candidates = [
    process.env.ARCHIVE404_CERT_DIR,
    path.join(root, 'certs'),
    path.resolve(root, '..', '..', 'certs')
  ].filter(Boolean);
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'server.crt')) && fs.existsSync(path.join(dir, 'server.key'))) {
      return dir;
    }
  }
  return null;
}

function getLanIPs() {
  const ips = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list || []) {
      if (a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.')) {
        ips.push(a.address);
      }
    }
  }
  ips.sort((a, b) => (a.startsWith('192.168.') ? 0 : 1) - (b.startsWith('192.168.') ? 0 : 1));
  return [...new Set(ips)];
}

const certDir = findCertDir();
const httpPort = Number(process.env.HTTP_PORT || config.httpPort || 8040);
const httpsPort = Number(process.env.HTTPS_PORT || config.httpsPort || 8440);
const explicitHost = process.env.HOST || '';

function listenDualStack(server, port, onListening) {
  const opts = explicitHost ? { port, host: explicitHost } : { port, host: '::', ipv6Only: false };
  server.once('error', err => {
    if (!explicitHost && (err.code === 'EAFNOSUPPORT' || err.code === 'EADDRNOTAVAIL')) {
      server.listen(port, '0.0.0.0', onListening);
    } else {
      console.error(`[${config.id}] 监听端口 ${port} 失败:`, err.message);
      process.exit(1);
    }
  });
  server.listen(opts, onListening);
}

async function resolveFile(pathname) {
  const rel = pathname === '/' ? '/index.html' : pathname;
  let candidate = path.resolve(root, '.' + rel);
  if (!candidate.startsWith(root + path.sep) && candidate !== root) {
    return { status: 403 };
  }
  try {
    let info = await stat(candidate);
    if (info.isDirectory()) {
      candidate = path.join(candidate, 'index.html');
      info = await stat(candidate);
    }
    if (!info.isFile()) return { status: 404 };
    return { status: 200, file: candidate, info };
  } catch {
    return { status: 404 };
  }
}

async function handleRequest(req, res, protocol) {
  try {
    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
        'Access-Control-Allow-Headers': '*'
      }).end();
      return;
    }
    if (!['GET', 'HEAD'].includes(req.method)) {
      res.writeHead(405).end();
      return;
    }

    const url = new URL(req.url, `${protocol}://localhost`);
    const pathname = decodeURIComponent(url.pathname);

    // 跨端口在线状态健康检查（供主展厅 Quest 诊断页与启动器探测）
    if (pathname === '/health') {
      const payload = JSON.stringify({
        ok: true,
        id: config.id,
        name: config.name,
        role: config.role || 'subproject',
        protocol,
        httpPort,
        httpsPort: certDir ? httpsPort : null,
        lanIPs: getLanIPs(),
        timestamp: Date.now()
      });
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Length': Buffer.byteLength(payload),
        'Access-Control-Allow-Origin': '*',
        'Cross-Origin-Resource-Policy': 'cross-origin',
        'Cache-Control': 'no-store'
      });
      res.end(req.method === 'HEAD' ? undefined : payload);
      return;
    }

    // 便捷下载本地 Root CA 证书（Meta Quest Wi-Fi 浏览器一键下载信任）
    if (pathname === '/ca.crt' && certDir) {
      const caPath = path.join(certDir, 'archive404-rootCA.crt');
      if (fs.existsSync(caPath)) {
        const info = await stat(caPath);
        res.writeHead(200, {
          'Content-Type': 'application/x-x509-ca-cert',
          'Content-Disposition': 'attachment; filename="archive404-rootCA.crt"',
          'Content-Length': info.size,
          'Access-Control-Allow-Origin': '*',
          'Cache-Control': 'no-cache'
        });
        if (req.method === 'HEAD') { res.end(); return; }
        (await open(caPath)).createReadStream().on('error', () => res.destroy()).pipe(res);
        return;
      }
    }

    const resolved = await resolveFile(pathname);
    if (resolved.status !== 200) {
      res.writeHead(resolved.status).end();
      return;
    }

    const { file, info } = resolved;
    const ext = path.extname(file).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Content-Length': info.size,
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'require-corp',
      'Cross-Origin-Resource-Policy': 'cross-origin',
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': ext === '.ply' || ext === '.spz' || ext === '.glb' ? 'public, max-age=3600' : 'no-cache'
    });
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    (await open(file)).createReadStream().on('error', () => res.destroy()).pipe(res);
  } catch {
    if (!res.headersSent) res.writeHead(500);
    res.end();
  }
}

const httpServer = http.createServer((req, res) => handleRequest(req, res, 'http'));
let httpsServer = null;

listenDualStack(httpServer, httpPort, () => {
  const lan = getLanIPs()[0] || '127.0.0.1';
  console.log(`[${config.id}] HTTP  就绪 -> http://localhost:${httpPort}/  (Quest USB adb reverse 零证书直连)`);
  if (!certDir) {
    console.log(`[${config.id}] 提示：未找到 certs/server.crt，当前仅开启 HTTP。运行根目录 npm run certs 可自动启用 HTTPS。`);
  }
  if (process.argv.includes('--open') && process.platform === 'win32') {
    const openUrl = `http://localhost:${httpPort}/`;
    spawn('rundll32.exe', ['url.dll,FileProtocolHandler', openUrl], { windowsHide: true }).unref();
  }
  void lan;
});

if (certDir && !process.argv.includes('--http-only')) {
  const tlsOptions = {
    key: fs.readFileSync(path.join(certDir, 'server.key')),
    cert: fs.readFileSync(path.join(certDir, 'server.crt'))
  };
  httpsServer = https.createServer(tlsOptions, (req, res) => handleRequest(req, res, 'https'));
  listenDualStack(httpsServer, httpsPort, () => {
    const lan = getLanIPs()[0] || '127.0.0.1';
    console.log(`[${config.id}] HTTPS 就绪 -> https://${lan}:${httpsPort}/  (Meta Quest Wi-Fi 无线访问)`);
  });
}

function shutdown() {
  httpServer.close();
  httpsServer?.close();
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
