import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const kitDir = path.join(rootDir, 'packages', 'vr-kit');
const projectsRoot = path.join(rootDir, 'projects');

const KIT_FILES = [
  'archiveState.js',
  'lookControls.js',
  'mobileControls.js',
  'sfx.js',
  'spatialUi.js',
  'splatQuality.js',
  'xrRig.js'
];

const PROJECT_DIRS = [
  '00-gallery-hub',
  '01-bedroom-vr',
  '02-golconda-vr',
  '03-nighthawks-vr'
];

for (const dir of PROJECT_DIRS) {
  const projPath = path.join(projectsRoot, dir);
  const vendorKit = path.join(projPath, 'vendor', 'vr-kit');
  fs.mkdirSync(vendorKit, { recursive: true });
  for (const file of KIT_FILES) {
    const src = path.join(kitDir, file);
    if (fs.existsSync(src)) {
      fs.copyFileSync(src, path.join(vendorKit, file));
    }
  }
  fs.copyFileSync(path.join(kitDir, 'subprojectServer.mjs'), path.join(projPath, 'server.mjs'));
  console.log(`[sync-vr-kit] ✓ 已同步独立 VR SDK 与 server.mjs -> projects/${dir}`);
}
