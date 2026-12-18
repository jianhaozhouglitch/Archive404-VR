// 《第404号档案馆 VR》跨独立子项目记忆档案状态管理与路由跳转 SDK
// 自动兼容两种运行模式：
// 1. 本地 4 独立端口模式（8040~8043 HTTP / 8440~8443 HTTPS，跨端口 URL 参数同步）
// 2. 在线静态托管模式（如 GitHub Pages /projects/00-gallery-hub/ ↔ /projects/01~03/，自带官方受信任 HTTPS）

export const STORAGE_KEY = 'archive404_vr_state_v2';
export const HUB_URL_KEY = 'archive404_vr_hub_url';

export const DEFAULT_PORTS = {
  hub: { http: 8040, https: 8440 },
  bedroom: { http: 8041, https: 8441 },
  golconda: { http: 8042, https: 8442 },
  nighthawks: { http: 8043, https: 8443 }
};

const MULTI_PORT_SET = new Set(['8040', '8041', '8042', '8043', '8440', '8441', '8442', '8443']);

export const CHAPTERS = [
  {
    id: 'bedroom',
    projectDir: '01-bedroom-vr',
    index: 0,
    roman: 'I',
    title: '阿尔勒的卧室',
    artist: '文森特·梵高 · 1888',
    stageLabel: '第一阶段 · 童年与青年',
    wall: 'west',
    relicId: 'key',
    relicName: '黄铜旧钥匙',
    relicDesc: '老画家记忆深处最安稳的精神庇护所。',
    paintingPath: './assets/bedroom.jpg',
    httpPort: DEFAULT_PORTS.bedroom.http,
    httpsPort: DEFAULT_PORTS.bedroom.https,
    ready: true,
    accentHex: '#e6b85c',
    swirlColors: ['#f0c654', '#396aa3', '#b84737', '#669458', '#f6e19b']
  },
  {
    id: 'golconda',
    projectDir: '02-golconda-vr',
    index: 1,
    roman: 'II',
    title: '戈尔康达',
    artist: '勒内·马格里特 · 1953',
    stageLabel: '第二阶段 · 中年迷惘期',
    wall: 'south',
    relicId: 'musicbox',
    relicName: 'Phillies 咖啡票',
    relicDesc: '无数圆顶礼帽绅士悬浮在城市上空，唯有微光指引归途。',
    paintingPath: './assets/golconda.jpg',
    httpPort: DEFAULT_PORTS.golconda.http,
    httpsPort: DEFAULT_PORTS.golconda.https,
    ready: true,
    accentHex: '#8fb4cf',
    swirlColors: ['#8bb6d6', '#252930', '#9f5243', '#dce4ec', '#c5a66c']
  },
  {
    id: 'nighthawks',
    projectDir: '03-nighthawks-vr',
    index: 2,
    roman: 'III',
    title: '夜游者',
    artist: '爱德华·霍珀 · 1942',
    stageLabel: '第三阶段 · 孤独晚年',
    wall: 'east',
    relicId: 'ring',
    relicName: '素圈银戒指',
    relicDesc: '深夜街角微弱的暖光里，遗忘也无法抹去的爱意。',
    paintingPath: './assets/nighthawks.jpg',
    httpPort: DEFAULT_PORTS.nighthawks.http,
    httpsPort: DEFAULT_PORTS.nighthawks.https,
    ready: true,
    accentHex: '#d9a462',
    swirlColors: ['#e8a855', '#173832', '#0f1c1d', '#9e3e33', '#f4d9a6']
  }
];

export const CHAPTER_MAP = Object.fromEntries(CHAPTERS.map(c => [c.id, c]));
export const CHAPTER_ORDER = ['bedroom', 'golconda', 'nighthawks'];

export function getChapterPrerequisite(chapterId) {
  const idx = CHAPTER_ORDER.indexOf(chapterId);
  if (idx <= 0) return null;
  return CHAPTER_MAP[CHAPTER_ORDER[idx - 1]] || null;
}

export function isChapterUnlocked(state, chapterId) {
  // 已通关修复的场景立即锁定防止误触，且进入暖木展厅后全部三幅均锁定
  if (state?.restored?.[chapterId]) {
    return false;
  }
  if (state?.restored?.bedroom && state?.restored?.golconda && state?.restored?.nighthawks) {
    return false;
  }
  const idx = CHAPTER_ORDER.indexOf(chapterId);
  if (idx <= 0) return true;
  for (let i = 0; i < idx; i++) {
    if (!state?.restored?.[CHAPTER_ORDER[i]]) return false;
  }
  return true;
}

export function getNextPlayableChapter(state) {
  for (const id of CHAPTER_ORDER) {
    if (!state?.restored?.[id]) return CHAPTER_MAP[id] || null;
  }
  return null;
}

export function getChapterLockReason(state, chapterId) {
  const target = CHAPTER_MAP[chapterId];
  if (!target || isChapterUnlocked(state, chapterId)) return '';
  if (state?.restored?.bedroom && state?.restored?.golconda && state?.restored?.nighthawks) {
    return '已进入暖木展厅尾声，三幅画作已锁定防止误触（如需重玩请在菜单重置记忆进度）。';
  }
  if (state?.restored?.[chapterId]) {
    const next = getNextPlayableChapter(state);
    return next
      ? `《${target.title}》已修复并锁定（防误触），请走近点击下一幅《${next.title}》继续修复。`
      : `《${target.title}》已修复并锁定（防误触）。`;
  }
  const next = getNextPlayableChapter(state);
  const prereq = getChapterPrerequisite(chapterId);
  if (next && prereq && next.id !== prereq.id) {
    return `尚未解锁：请按顺序先修复《${next.title}》，再依次进入《${prereq.title}》与《${target.title}》。`;
  }
  const requiredTitle = (next || prereq)?.title || '上一幅画作';
  return `尚未解锁：请先修复《${requiredTitle}》后，再进入《${target.title}》。`;
}

let cachedProjectConfig = null;

export function isStaticPathHosting() {
  if (typeof window === 'undefined') return false;
  if (/\/projects\/[^/]+(?:\/|$)/.test(window.location.pathname)) return true;
  const port = window.location.port;
  if (port && MULTI_PORT_SET.has(port)) return false;
  if (!port || port === '443' || port === '80') return true;
  return false;
}

function getProjectsRootUrl() {
  const href = window.location.href;
  const match = window.location.pathname.match(/^(.*?\/projects)\/[^/]+(?:\/|$)/);
  if (match) {
    return `${window.location.origin}${match[1]}/`;
  }
  const base = new URL('./', href);
  return new URL('./projects/', base).toString();
}

function normalizeDirUrl(rawUrl) {
  const u = new URL(rawUrl, window.location.href);
  u.search = '';
  u.hash = '';
  if (u.pathname.endsWith('/index.html')) {
    u.pathname = u.pathname.slice(0, -'index.html'.length);
  } else if (!u.pathname.endsWith('/')) {
    u.pathname += '/';
  }
  return u.toString();
}

export async function loadProjectConfig() {
  if (cachedProjectConfig) return cachedProjectConfig;
  try {
    const res = await fetch('./project.config.json', { cache: 'no-cache' });
    if (res.ok) {
      cachedProjectConfig = await res.json();
      return cachedProjectConfig;
    }
  } catch {}
  cachedProjectConfig = {
    hub: { httpPort: DEFAULT_PORTS.hub.http, httpsPort: DEFAULT_PORTS.hub.https },
    chapters: {
      bedroom: { projectDir: '01-bedroom-vr', httpPort: DEFAULT_PORTS.bedroom.http, httpsPort: DEFAULT_PORTS.bedroom.https },
      golconda: { projectDir: '02-golconda-vr', httpPort: DEFAULT_PORTS.golconda.http, httpsPort: DEFAULT_PORTS.golconda.https },
      nighthawks: { projectDir: '03-nighthawks-vr', httpPort: DEFAULT_PORTS.nighthawks.http, httpsPort: DEFAULT_PORTS.nighthawks.https }
    }
  };
  return cachedProjectConfig;
}

export function createInitialState() {
  return {
    restored: {
      bedroom: false,
      golconda: false,
      nighthawks: false
    },
    placedRelics: {
      key: false,
      musicbox: false,
      ring: false
    },
    epilogueTriggered: false,
    epilogueCompleted: false,
    visitedGallery: false,
    muted: false,
    vrPrefs: {
      turnMode: 'snap',
      vignette: true,
      vrQuality: 'balanced'
    }
  };
}

function normalizeState(raw) {
  const base = createInitialState();
  if (!raw || typeof raw !== 'object') return base;
  return {
    ...base,
    ...raw,
    restored: { ...base.restored, ...(raw.restored || {}) },
    placedRelics: { ...base.placedRelics, ...(raw.placedRelics || {}) },
    vrPrefs: { ...base.vrPrefs, ...(raw.vrPrefs || {}) }
  };
}

export function loadState() {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return createInitialState();
    return normalizeState(JSON.parse(raw));
  } catch {
    return createInitialState();
  }
}

export function saveState(state) {
  const clean = normalizeState(state);
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(clean));
  } catch (err) {
    console.warn('Archive404 VR state save skipped:', err);
  }
  return clean;
}

export function resetState() {
  const fresh = createInitialState();
  saveState(fresh);
  return fresh;
}

export function encodeStateParam(state) {
  const s = normalizeState(state);
  const compact = {
    r: (s.restored.bedroom ? 1 : 0) | (s.restored.golconda ? 2 : 0) | (s.restored.nighthawks ? 4 : 0),
    p: (s.placedRelics.key ? 1 : 0) | (s.placedRelics.musicbox ? 2 : 0) | (s.placedRelics.ring ? 4 : 0),
    e: s.epilogueCompleted ? 1 : 0,
    v: s.visitedGallery ? 1 : 0,
    m: s.muted ? 1 : 0,
    t: s.vrPrefs.turnMode === 'smooth' ? 1 : 0,
    g: s.vrPrefs.vignette ? 1 : 0,
    q: s.vrPrefs.vrQuality === 'smooth' ? 0 : s.vrPrefs.vrQuality === 'high' ? 2 : 1
  };
  const json = JSON.stringify(compact);
  return btoa(json).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function decodeStateParam(token) {
  if (!token) return null;
  try {
    const padded = token.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((token.length + 3) % 4);
    const c = JSON.parse(atob(padded));
    const qMap = ['smooth', 'balanced', 'high'];
    return normalizeState({
      restored: {
        bedroom: Boolean(c.r & 1),
        golconda: Boolean(c.r & 2),
        nighthawks: Boolean(c.r & 4)
      },
      placedRelics: {
        key: Boolean(c.p & 1),
        musicbox: Boolean(c.p & 2),
        ring: Boolean(c.p & 4)
      },
      epilogueCompleted: Boolean(c.e),
      visitedGallery: Boolean(c.v),
      muted: Boolean(c.m),
      vrPrefs: {
        turnMode: c.t ? 'smooth' : 'snap',
        vignette: c.g !== 0,
        vrQuality: qMap[c.q] || 'balanced'
      }
    });
  } catch {
    return null;
  }
}

export function getRememberedHubOrigin(config = null) {
  try {
    const saved = window.sessionStorage.getItem(HUB_URL_KEY);
    if (saved) return saved;
  } catch {}
  const cfgHub = config?.hub || {};
  if (cfgHub.url) return normalizeDirUrl(cfgHub.url);
  if (isStaticPathHosting()) {
    return `${getProjectsRootUrl()}00-gallery-hub/`;
  }
  const isHttps = window.location.protocol === 'https:';
  const port = isHttps ? (cfgHub.httpsPort || DEFAULT_PORTS.hub.https) : (cfgHub.httpPort || DEFAULT_PORTS.hub.http);
  return `${window.location.protocol}//${window.location.hostname}:${port}/`;
}

export function rememberHubOrigin(hubUrl) {
  if (!hubUrl) return;
  try {
    window.sessionStorage.setItem(HUB_URL_KEY, normalizeDirUrl(hubUrl));
  } catch {}
}

export function bootstrapArchiveContext({ isHub = false, config = null } = {}) {
  const params = new URLSearchParams(window.location.search);
  const fromChapter = params.get('from') || '';
  const justRestored = params.get('justRestored') || '';
  const fromVR = params.get('vr') === '1';
  const autoPlay = params.get('autoplay') === '1' || fromVR || Boolean(fromChapter) || Boolean(params.get('hub'));
  const hubParam = params.get('hub');
  const incoming = decodeStateParam(params.get('state'));

  const currentHubUrl = normalizeDirUrl(window.location.href);
  if (isHub) {
    rememberHubOrigin(currentHubUrl);
  } else if (hubParam) {
    rememberHubOrigin(hubParam);
  }

  let state = loadState();
  if (incoming) {
    if (!isHub) {
      state = incoming;
    } else {
      state = normalizeState({
        ...state,
        restored: {
          bedroom: Boolean(state.restored.bedroom || incoming.restored.bedroom),
          golconda: Boolean(state.restored.golconda || incoming.restored.golconda),
          nighthawks: Boolean(state.restored.nighthawks || incoming.restored.nighthawks)
        },
        placedRelics: {
          key: Boolean(state.placedRelics.key || incoming.placedRelics.key),
          musicbox: Boolean(state.placedRelics.musicbox || incoming.placedRelics.musicbox),
          ring: Boolean(state.placedRelics.ring || incoming.placedRelics.ring)
        },
        epilogueCompleted: Boolean(state.epilogueCompleted || incoming.epilogueCompleted),
        visitedGallery: Boolean(state.visitedGallery || incoming.visitedGallery),
        muted: incoming.muted,
        vrPrefs: incoming.vrPrefs
      });
    }
  }

  if (justRestored && justRestored in state.restored) {
    state.restored[justRestored] = true;
  }

  state = saveState(state);

  return {
    state,
    fromChapter,
    justRestored,
    fromVR,
    autoPlay,
    hubOrigin: isHub ? currentHubUrl : getRememberedHubOrigin(config)
  };
}

export const CHAPTER_MODULE_PATHS = {
  bedroom: 'src/room.js',
  golconda: 'src/game.js',
  nighthawks: 'src/game.js'
};

export const CHAPTER_MODULE_VERSION = '20261218-mobile';

export function buildChapterModuleUrl(chapterId, config = null) {
  const base = resolveChapterOrigin(chapterId, config);
  const rel = CHAPTER_MODULE_PATHS[chapterId];
  if (!rel) throw new Error(`Unknown chapter module: ${chapterId}`);
  const u = new URL(rel, base);
  u.searchParams.set('v', CHAPTER_MODULE_VERSION);
  return u.toString();
}

export function resolveChapterOrigin(chapterId, config = null) {
  const ch = CHAPTER_MAP[chapterId];
  const cfgEntry = config?.chapters?.[chapterId] || {};
  if (cfgEntry.url) return normalizeDirUrl(cfgEntry.url);
  if (isStaticPathHosting()) {
    const dir = cfgEntry.projectDir || ch?.projectDir || '';
    return `${getProjectsRootUrl()}${dir}/`;
  }
  const isHttps = window.location.protocol === 'https:';
  const port = isHttps
    ? (cfgEntry.httpsPort || ch?.httpsPort || DEFAULT_PORTS[chapterId]?.https)
    : (cfgEntry.httpPort || ch?.httpPort || DEFAULT_PORTS[chapterId]?.http);
  return `${window.location.protocol}//${window.location.hostname}:${port}/`;
}

export function buildChapterJumpUrl(chapterId, state, { vr = false, autoplay = true, config = null } = {}) {
  const base = resolveChapterOrigin(chapterId, config);
  const url = new URL(base);
  url.searchParams.set('hub', normalizeDirUrl(window.location.href));
  url.searchParams.set('state', encodeStateParam(state));
  if (autoplay) url.searchParams.set('autoplay', '1');
  if (vr) url.searchParams.set('vr', '1');
  return url.toString();
}

export function buildHubReturnUrl({ fromChapter, justRestored = '', state = null, vr = false, autoplay = true, config = null } = {}) {
  const currentState = state || loadState();
  const hubBase = getRememberedHubOrigin(config);
  const url = new URL(hubBase);
  if (fromChapter) url.searchParams.set('from', fromChapter);
  if (justRestored) url.searchParams.set('justRestored', justRestored);
  url.searchParams.set('state', encodeStateParam(currentState));
  if (autoplay) url.searchParams.set('autoplay', '1');
  if (vr) url.searchParams.set('vr', '1');
  return url.toString();
}

export function markChapterRestored(chapterId) {
  const state = loadState();
  if (chapterId in state.restored) {
    state.restored[chapterId] = true;
    saveState(state);
  }
  return state;
}

export function markRelicPlaced(relicId) {
  const state = loadState();
  if (relicId in state.placedRelics) {
    state.placedRelics[relicId] = true;
    saveState(state);
  }
  return state;
}

export function updateVRPrefs(patch) {
  const state = loadState();
  state.vrPrefs = { ...state.vrPrefs, ...patch };
  return saveState(state);
}

export function getRestoredCount(state) {
  return CHAPTERS.reduce((acc, ch) => acc + (state.restored[ch.id] ? 1 : 0), 0);
}

export function isAllRestored(state) {
  return CHAPTERS.every(ch => Boolean(state.restored[ch.id]));
}

export function getPlacedCount(state) {
  return Object.values(state.placedRelics).filter(Boolean).length;
}

export function isAllRelicsPlaced(state) {
  return Boolean(state.placedRelics.key && state.placedRelics.musicbox && state.placedRelics.ring);
}

export function unlockAllForPreview() {
  const state = loadState();
  state.restored = { bedroom: true, golconda: true, nighthawks: true };
  state.placedRelics = { key: false, musicbox: false, ring: false };
  state.epilogueCompleted = false;
  saveState(state);
  return state;
}
