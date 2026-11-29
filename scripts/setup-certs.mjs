import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const certsDir = path.join(rootDir, 'certs');
const caKeyPath = path.join(certsDir, 'archive404-rootCA.key');
const caCrtPath = path.join(certsDir, 'archive404-rootCA.crt');
const srvKeyPath = path.join(certsDir, 'server.key');
const srvCsrPath = path.join(certsDir, 'server.csr');
const srvCrtPath = path.join(certsDir, 'server.crt');
const metaPath = path.join(certsDir, 'meta.json');

const force = process.argv.includes('--force');

export function getLanIPv4List() {
  const ips = [];
  const ifaces = os.networkInterfaces();
  for (const [name, list] of Object.entries(ifaces)) {
    for (const addr of list || []) {
      if (addr.family === 'IPv4' && !addr.internal && !addr.address.startsWith('169.254.')) {
        ips.push({ name, address: addr.address });
      }
    }
  }
  // 优先排序常见局域网网段（192.168 / 10. / 172.16-31）
  ips.sort((a, b) => {
    const score = ip => {
      if (ip.startsWith('192.168.')) return 0;
      if (ip.startsWith('10.')) return 1;
      if (/^172\.(1[6-9]|2\d|3[01])\./.test(ip)) return 2;
      if (ip.startsWith('100.')) return 3;
      return 4;
    };
    return score(a.address) - score(b.address);
  });
  return ips;
}

export function findOpenSSL() {
  const candidates = [
    process.env.OPENSSL_BIN,
    'C:\\Program Files\\Git\\mingw64\\bin\\openssl.exe',
    'C:\\Program Files\\OpenSSL-Win64\\bin\\openssl.exe',
    'C:\\Program Files\\OpenSSL\\bin\\openssl.exe',
    'C:\\Program Files\\Git\\usr\\bin\\openssl.exe',
    'openssl'
  ].filter(Boolean);

  for (const bin of candidates) {
    if (bin !== 'openssl' && !fs.existsSync(bin)) continue;
    try {
      const out = execFileSync(bin, ['version'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
      return { bin, version: out };
    } catch {
      // try next candidate
    }
  }
  return null;
}

export function ensureCerts({ forceRegen = false, quiet = false } = {}) {
  fs.mkdirSync(certsDir, { recursive: true });
  const lanList = getLanIPv4List();
  const lanIps = [...new Set(lanList.map(i => i.address))];
  const hostname = os.hostname();

  let needsRegen = forceRegen || !fs.existsSync(srvCrtPath) || !fs.existsSync(srvKeyPath) || !fs.existsSync(caCrtPath);
  if (!needsRegen && fs.existsSync(metaPath)) {
    try {
      const prev = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
      const prevIps = new Set(prev.ips || []);
      for (const ip of lanIps) {
        if (!prevIps.has(ip)) {
          needsRegen = true;
          break;
        }
      }
    } catch {
      needsRegen = true;
    }
  }

  if (!needsRegen) {
    if (!quiet) {
      console.log('[Certs] 已存在有效的本地 HTTPS 证书（覆盖当前所有局域网 IP）。');
    }
    return { caCrtPath, srvCrtPath, srvKeyPath, ips: lanIps, regenerated: false };
  }

  const openssl = findOpenSSL();
  if (!openssl) {
    throw new Error('未找到可用的 OpenSSL。请安装 Git for Windows 或 OpenSSL，或设置 OPENSSL_BIN 环境变量。');
  }

  if (!quiet) {
    console.log(`[Certs] 使用 ${openssl.version} (${openssl.bin}) 生成本地 Root CA 与多 IP SAN 证书…`);
  }

  const caConfPath = path.join(certsDir, '.ca.cnf');
  const srvConfPath = path.join(certsDir, '.server.cnf');

  const caConf = [
    '[req]',
    'distinguished_name = dn',
    'x509_extensions = v3_ca',
    'prompt = no',
    '',
    '[dn]',
    'C = CN',
    'O = Archive404 VR Lab',
    'CN = Archive404 VR Local Dev Root CA',
    '',
    '[v3_ca]',
    'subjectKeyIdentifier = hash',
    'authorityKeyIdentifier = keyid:always,issuer',
    'basicConstraints = critical, CA:true',
    'keyUsage = critical, digitalSignature, cRLSign, keyCertSign',
    ''
  ].join('\n');

  const dnsEntries = ['localhost', '*.local'];
  if (/^[a-zA-Z0-9.-]+$/.test(hostname) && hostname.toLowerCase() !== 'localhost') {
    dnsEntries.push(hostname, `${hostname}.local`);
  }
  const ipEntries = ['127.0.0.1', '::1', ...lanIps];

  const altNames = [
    ...dnsEntries.map((d, i) => `DNS.${i + 1} = ${d}`),
    ...ipEntries.map((ip, i) => `IP.${i + 1} = ${ip}`)
  ];

  const srvConf = [
    '[req]',
    'distinguished_name = dn',
    'req_extensions = v3_req',
    'prompt = no',
    '',
    '[dn]',
    'C = CN',
    'O = Archive404 VR Lab',
    `CN = ${lanIps[0] || 'localhost'}`,
    '',
    '[v3_req]',
    'basicConstraints = CA:FALSE',
    'keyUsage = critical, digitalSignature, keyEncipherment',
    'extendedKeyUsage = serverAuth',
    'subjectAltName = @alt_names',
    '',
    '[alt_names]',
    ...altNames,
    ''
  ].join('\n');

  fs.writeFileSync(caConfPath, caConf, 'utf8');
  fs.writeFileSync(srvConfPath, srvConf, 'utf8');

  // 1. 若尚无 Root CA 或强制重建，则生成 Root CA（3650 天）
  if (forceRegen || !fs.existsSync(caKeyPath) || !fs.existsSync(caCrtPath)) {
    execFileSync(openssl.bin, ['genrsa', '-out', caKeyPath, '2048'], { stdio: 'pipe' });
    execFileSync(
      openssl.bin,
      ['req', '-x509', '-new', '-nodes', '-key', caKeyPath, '-sha256', '-days', '3650', '-out', caCrtPath, '-config', caConfPath],
      { stdio: 'pipe' }
    );
  }

  // 2. 生成多 IP SAN 服务器密钥与签名证书（825 天，符合现代浏览器/Quest 有效期上限）
  execFileSync(openssl.bin, ['genrsa', '-out', srvKeyPath, '2048'], { stdio: 'pipe' });
  execFileSync(
    openssl.bin,
    ['req', '-new', '-key', srvKeyPath, '-out', srvCsrPath, '-config', srvConfPath],
    { stdio: 'pipe' }
  );
  execFileSync(
    openssl.bin,
    [
      'x509', '-req',
      '-in', srvCsrPath,
      '-CA', caCrtPath,
      '-CAkey', caKeyPath,
      '-CAcreateserial',
      '-out', srvCrtPath,
      '-days', '825',
      '-sha256',
      '-extfile', srvConfPath,
      '-extensions', 'v3_req'
    ],
    { stdio: 'pipe' }
  );

  // 清理临时文件
  for (const tmp of [caConfPath, srvConfPath, srvCsrPath]) {
    try { fs.unlinkSync(tmp); } catch {}
  }

  const meta = {
    generatedAt: new Date().toISOString(),
    openssl: openssl.version,
    dns: dnsEntries,
    ips: lanIps,
    files: {
      rootCA: 'archive404-rootCA.crt',
      cert: 'server.crt',
      key: 'server.key'
    }
  };
  fs.writeFileSync(metaPath, JSON.stringify(meta, null, 2), 'utf8');

  if (!quiet) {
    console.log('[Certs] 生成完成:');
    console.log('  - Root CA :', caCrtPath);
    console.log('  - Server  :', srvCrtPath);
    console.log('  - SAN IPs :', ipEntries.join(', '));
  }

  return { caCrtPath, srvCrtPath, srvKeyPath, ips: lanIps, regenerated: true };
}

export function getLocalIPv4Addresses() {
  return ['127.0.0.1', ...new Set(getLanIPv4List().map(i => i.address))];
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]).toLowerCase() === path.resolve(fileURLToPath(import.meta.url)).toLowerCase()
) {
  try {
    ensureCerts({ forceRegen: force });
  } catch (err) {
    console.error('[Certs] 生成失败:', err.message);
    process.exit(1);
  }
}
