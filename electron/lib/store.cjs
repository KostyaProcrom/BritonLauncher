'use strict';

const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { app } = require('electron');
const { bus } = require('./bus.cjs');
const { randomId, offlineUuid, clamp } = require('./util.cjs');
const { normalizeKey, verifyLicenseKey } = require('./license.cjs');

const DEFAULT_RAM = 4096;
const DEFAULT_ACCENT = 'ember';
const ACCENTS = ['ember', 'royal', 'tide', 'venom', 'premium'];
const STORED_LICENSE_ERROR = 'Сохранённый ключ не прошёл проверку. Введите действующий лицензионный ключ.';

let config = null;
let configPath = '';
let defaultGameDir = '';
let writeQueue = Promise.resolve();

function createDefaultConfig() {
  const name = 'Briton';
  const uuid = offlineUuid(name);
  return {
    accounts: [{ id: 'acc_briton', type: 'offline', name, uuid, createdAt: Date.now() }],
    selectedAccountId: 'acc_briton',
    profiles: [],
    selectedProfileId: '',
    builds: [],
    settings: {
      ramMb: DEFAULT_RAM,
      javaPath: '',
      gameDir: '',
      jvmArgs: '',
      accent: DEFAULT_ACCENT,
      minimizeOnLaunch: false,
    },
    microsoftClientId: '',
    modMeta: {},
    resourcePackMeta: {},
    licenseKey: '',
  };
}

function sanitizeConfig(raw) {
  const def = createDefaultConfig();
  const cfg = raw && typeof raw === 'object' ? raw : {};
  const out = { ...def, ...cfg };

  out.accounts = Array.isArray(cfg.accounts)
    ? cfg.accounts
        .filter((a) => a && typeof a === 'object' && typeof a.name === 'string' && a.name.trim())
        .map((a) => ({
          id: typeof a.id === 'string' && a.id ? a.id : randomId('acc'),
          type: a.type === 'microsoft' ? 'microsoft' : 'offline',
          name: String(a.name).trim(),
          uuid: typeof a.uuid === 'string' && a.uuid ? a.uuid : offlineUuid(String(a.name).trim()),
          createdAt: Number(a.createdAt) || Date.now(),
          ...(a.type === 'microsoft'
            ? {
                accessToken: a.accessToken || '',
                refreshToken: a.refreshToken || '',
                expiresAt: Number(a.expiresAt) || 0,
                skinUrl: a.skinUrl || '',
              }
            : {}),
        }))
    : def.accounts;
  if (out.accounts.length === 0) out.accounts = def.accounts;

  if (!out.accounts.some((a) => a.id === out.selectedAccountId)) {
    out.selectedAccountId = out.accounts[0].id;
  }

  out.profiles = Array.isArray(cfg.profiles)
    ? cfg.profiles
        .filter((p) => p && typeof p === 'object' && p.versionId && p.mcVersion)
        .map((p) => ({
          id: typeof p.id === 'string' && p.id ? p.id : randomId('p'),
          name: String(p.name || `Minecraft ${p.mcVersion}`),
          mcVersion: String(p.mcVersion),
          loader: p.loader === 'fabric' ? 'fabric' : 'vanilla',
          loaderVersion: p.loaderVersion ? String(p.loaderVersion) : '',
          versionId: String(p.versionId),
          createdAt: Number(p.createdAt) || Date.now(),
          lastPlayed: Number(p.lastPlayed) || 0,
          buildId: typeof p.buildId === 'string' ? p.buildId : '',
        }))
    : [];

  out.builds = Array.isArray(cfg.builds)
    ? cfg.builds
        .filter((b) => b && typeof b === 'object' && typeof b.id === 'string' && b.id.trim())
        .map((b) => ({
          id: b.id.trim(),
          name: String(b.name || 'Сборка').trim().slice(0, 80) || 'Сборка',
          kind: b.kind === 'modpack' ? 'modpack' : 'rp',
          format: ['mrpak', 'mrpack', 'zip'].includes(b.format) ? b.format : 'zip',
          sourceName: typeof b.sourceName === 'string' ? b.sourceName : '',
          version: typeof b.version === 'string' ? b.version.trim().slice(0, 60) : '',
          description: typeof b.description === 'string' ? b.description.slice(0, 2000) : '',
          author: typeof b.author === 'string' ? b.author.trim().slice(0, 80) : '',
          mcVersion: typeof b.mcVersion === 'string' ? b.mcVersion.trim() : '',
          loader: b.loader === 'fabric' ? 'fabric' : 'vanilla',
          loaderVersion: typeof b.loaderVersion === 'string' ? b.loaderVersion.trim() : '',
          profileId: typeof b.profileId === 'string' ? b.profileId : '',
          createdAt: Number(b.createdAt) || Date.now(),
          updatedAt: Number(b.updatedAt) || Number(b.createdAt) || Date.now(),
        }))
    : [];

  const s = { ...def.settings, ...(cfg.settings || {}) };
  s.ramMb = clamp(Number(s.ramMb) || DEFAULT_RAM, 1024, 32768);
  s.ramMb = Math.round(s.ramMb / 512) * 512;
  s.javaPath = typeof s.javaPath === 'string' ? s.javaPath.trim() : '';
  s.gameDir = typeof s.gameDir === 'string' ? s.gameDir.trim() : '';
  s.jvmArgs = typeof s.jvmArgs === 'string' ? s.jvmArgs : '';
  s.accent = ACCENTS.includes(s.accent) ? s.accent : DEFAULT_ACCENT;
  s.minimizeOnLaunch = Boolean(s.minimizeOnLaunch);
  out.settings = s;

  out.microsoftClientId = typeof cfg.microsoftClientId === 'string' ? cfg.microsoftClientId.trim() : '';
  out.modMeta = cfg.modMeta && typeof cfg.modMeta === 'object' ? cfg.modMeta : {};
  out.resourcePackMeta =
    cfg.resourcePackMeta && typeof cfg.resourcePackMeta === 'object' && !Array.isArray(cfg.resourcePackMeta)
      ? cfg.resourcePackMeta
      : {};
  out.licenseKey = normalizeKey(cfg.licenseKey).slice(0, 512);

  // The Premium accent is derived from a verified license, never from config alone.
  if (s.accent === 'premium' && !verifyLicenseKey(out.licenseKey).valid) {
    s.accent = DEFAULT_ACCENT;
  }
  return out;
}

function getConfig() {
  if (!config) throw new Error('Config is not initialized');
  return config;
}

function resolveGameDir(cfg = getConfig()) {
  const dir = cfg?.settings?.gameDir;
  return dir ? path.resolve(dir) : defaultGameDir;
}

function getPaths(cfg = getConfig()) {
  const gameDir = resolveGameDir(cfg);
  return {
    userData: app.getPath('userData'),
    defaultGameDir,
    gameDir,
    versionsDir: path.join(gameDir, 'versions'),
    librariesDir: path.join(gameDir, 'libraries'),
    assetsDir: path.join(gameDir, 'assets'),
    modsDir: path.join(gameDir, 'mods'),
    resourcepacksDir: path.join(gameDir, 'resourcepacks'),
    buildsDir: path.join(gameDir, 'builds'),
    configFile: configPath,
    runtimesDir: path.join(app.getPath('userData'), 'runtimes'),
    logsDir: path.join(app.getPath('userData'), 'logs'),
  };
}

function stripAccountSecrets(account) {
  if (account.type !== 'microsoft') return { ...account };
  const { accessToken, refreshToken, expiresAt, ...rest } = account;
  return rest;
}

function installedVersionIds(gameDir = resolveGameDir()) {
  const ids = new Set();
  try {
    const versionsDir = path.join(gameDir, 'versions');
    for (const entry of fs.readdirSync(versionsDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      if (fs.existsSync(path.join(versionsDir, entry.name, `${entry.name}.json`))) {
        ids.add(entry.name);
      }
    }
  } catch {
    /* ignore */
  }
  return ids;
}

function profilesWithInstalled(cfg = getConfig()) {
  const ids = installedVersionIds(resolveGameDir(cfg));
  return cfg.profiles.map((p) => ({ ...p, installed: ids.has(p.versionId) }));
}

function getPublicConfig() {
  const cfg = getConfig();
  return {
    accounts: cfg.accounts.map(stripAccountSecrets),
    selectedAccountId: cfg.selectedAccountId,
    profiles: profilesWithInstalled(cfg),
    selectedProfileId: cfg.selectedProfileId,
    builds: cfg.builds.map((b) => ({ ...b })),
    settings: { ...cfg.settings },
    microsoftClientId: cfg.microsoftClientId,
    modMeta: { ...cfg.modMeta },
    resourcePackMeta: { ...cfg.resourcePackMeta },
  };
}

/**
 * Public licensing state derived from the stored key. The raw key never leaves
 * the main process.
 * @returns {{ active: boolean, keyId: string, issuedAt: number, error: string | null }}
 */
function getLicenseInfo() {
  const cfg = getConfig();
  const key = typeof cfg.licenseKey === 'string' ? cfg.licenseKey : '';
  if (!key) return { active: false, keyId: '', issuedAt: 0, error: null };
  const result = verifyLicenseKey(key);
  if (!result.valid) {
    return { active: false, keyId: '', issuedAt: 0, error: STORED_LICENSE_ERROR };
  }
  return { active: true, keyId: result.keyId, issuedAt: result.issuedAt, error: null };
}

async function broadcastLicenseAndConfig() {
  const license = getLicenseInfo();
  bus.emit('license', license);
  bus.emit('config', getPublicConfig());
  return { config: getPublicConfig(), license };
}

/** Verifies and stores a Premium license key; unlocks the Premium accent by default. */
async function activateLicense(rawKey) {
  const key = normalizeKey(typeof rawKey === 'string' ? rawKey : '');
  const result = verifyLicenseKey(key);
  if (!result.valid) {
    throw new Error(result.error || 'Ключ недействителен.');
  }
  await mutate(
    (cfg) => {
      cfg.licenseKey = key;
      if (cfg.settings.accent === DEFAULT_ACCENT) cfg.settings.accent = 'premium';
    },
    { broadcast: false },
  );
  return broadcastLicenseAndConfig();
}

/** Removes the stored license and falls back to the free default accent. */
async function deactivateLicense() {
  await mutate(
    (cfg) => {
      cfg.licenseKey = '';
      if (cfg.settings.accent === 'premium') cfg.settings.accent = DEFAULT_ACCENT;
    },
    { broadcast: false },
  );
  return broadcastLicenseAndConfig();
}

async function persist() {
  const snapshot = JSON.stringify(config, null, 2);
  const target = configPath || path.join(app.getPath('userData'), 'config.json');
  writeQueue = writeQueue
    .then(async () => {
      await fsp.mkdir(path.dirname(target), { recursive: true });
      const tmp = `${target}.tmp`;
      try {
        await fsp.writeFile(tmp, snapshot, 'utf8');
        await fsp.rename(tmp, target);
      } catch {
        await fsp.writeFile(target, snapshot, 'utf8');
        await fsp.rm(tmp, { force: true }).catch(() => {});
      }
    })
    .catch((err) => {
      console.error('[store] Failed to save config:', err);
    });
  return writeQueue;
}

async function commit({ broadcast = true } = {}) {
  config = sanitizeConfig(config);
  await persist();
  if (broadcast) bus.emit('config', getPublicConfig());
  return getPublicConfig();
}

/** Imports version folders found on disk that are not yet in the profiles list. */
async function scanInstalledVersions({ broadcast = true } = {}) {
  const cfg = getConfig();
  const paths = getPaths(cfg);
  const versionsDir = paths.versionsDir;
  let entries = [];
  try {
    entries = await fsp.readdir(versionsDir, { withFileTypes: true });
  } catch {
    entries = [];
  }

  const existing = new Set(cfg.profiles.map((p) => p.versionId));
  let added = 0;

  for (const entry of entries) {
    if (!entry.isDirectory() || existing.has(entry.name)) continue;
    const jsonPath = path.join(versionsDir, entry.name, `${entry.name}.json`);
    let json;
    let stat;
    try {
      [json, stat] = await Promise.all([fsp.readFile(jsonPath, 'utf8').then(JSON.parse), fsp.stat(jsonPath)]);
    } catch {
      continue;
    }
    if (!json || typeof json !== 'object') continue;

    const isFabric = /fabric/i.test(json.id || entry.name) || /fabric/i.test(json.mainClass || '');
    const mcVersion = json.inheritsFrom || json.id || entry.name;
    if (!mcVersion) continue;
    let loaderVersion = '';
    if (isFabric) {
      const m = /fabric-loader-([^-]+)-/.exec(json.id || entry.name);
      if (m) loaderVersion = m[1];
    }

    cfg.profiles.push({
      id: randomId('p'),
      name: isFabric ? `Fabric ${mcVersion}` : `Minecraft ${mcVersion}`,
      mcVersion,
      loader: isFabric ? 'fabric' : 'vanilla',
      loaderVersion,
      versionId: entry.name,
      createdAt: Number(stat.birthtimeMs) || Number(stat.mtimeMs) || Date.now(),
      lastPlayed: 0,
    });
    existing.add(entry.name);
    added++;
  }

  if (cfg.profiles.length > 0) {
    const ids = installedVersionIds(paths.gameDir);
    if (!cfg.profiles.some((p) => p.id === cfg.selectedProfileId && ids.has(p.versionId))) {
      const installedProfiles = cfg.profiles.filter((p) => ids.has(p.versionId));
      if (installedProfiles.length > 0) {
        // Prefer the most recently played installed profile, then newest.
        installedProfiles.sort((a, b) => (b.lastPlayed || b.createdAt) - (a.lastPlayed || a.createdAt));
        cfg.selectedProfileId = installedProfiles[0].id;
      }
    }
  }

  await fsp.mkdir(paths.gameDir, { recursive: true }).catch(() => {});
  await commit({ broadcast });
  return { added, profiles: profilesWithInstalled(cfg) };
}

async function initStore() {
  defaultGameDir = path.join(app.getPath('userData'), 'game');
  configPath = path.join(app.getPath('userData'), 'config.json');
  let raw = null;
  try {
    raw = JSON.parse(await fsp.readFile(configPath, 'utf8'));
  } catch {
    raw = null;
  }
  config = sanitizeConfig(raw || createDefaultConfig());
  await fsp.mkdir(defaultGameDir, { recursive: true }).catch(() => {});
  await fsp.mkdir(path.join(app.getPath('userData'), 'runtimes'), { recursive: true }).catch(() => {});
  await persist();
  await scanInstalledVersions({ broadcast: false });
  return config;
}

/** Mutates config via callback and persists + broadcasts. */
async function mutate(fn, { broadcast = true } = {}) {
  await fn(getConfig());
  return commit({ broadcast });
}

async function updateSettings(patch = {}) {
  if (patch && patch.accent === 'premium' && !getLicenseInfo().active) {
    throw new Error('Тема «Чёрное золото» доступна только в BritonLauncher Premium. Активируйте лицензионный ключ в настройках.');
  }
  const allowed = ['ramMb', 'javaPath', 'gameDir', 'jvmArgs', 'accent', 'minimizeOnLaunch'];
  let gameDirChanged = false;
  await mutate((cfg) => {
    const prevDir = resolveGameDir(cfg);
    for (const key of allowed) {
      if (patch[key] !== undefined) cfg.settings[key] = patch[key];
    }
    if (patch.microsoftClientId !== undefined) cfg.microsoftClientId = String(patch.microsoftClientId).trim();
    if (patch.gameDir !== undefined) {
      gameDirChanged = path.resolve(resolveGameDir(sanitizeConfig(cfg))) !== prevDir;
    }
  }, { broadcast: !gameDirChanged });
  if (gameDirChanged) {
    await scanInstalledVersions({ broadcast: true });
  }
  return getPublicConfig();
}

module.exports = {
  initStore,
  getConfig,
  getPaths,
  getPublicConfig,
  getLicenseInfo,
  activateLicense,
  deactivateLicense,
  resolveGameDir,
  profilesWithInstalled,
  scanInstalledVersions,
  installedVersionIds,
  updateSettings,
  mutate,
  commit,
  persist,
  randomId: (p) => randomId(p),
};
