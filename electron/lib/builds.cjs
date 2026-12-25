'use strict';

const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const AdmZip = require('adm-zip');
const { shell } = require('electron');
const {
  getConfig,
  getPaths,
  mutate,
  getPublicConfig,
  resolveGameDir,
  installedVersionIds,
  randomId,
} = require('./store.cjs');
const { createTask } = require('./bus.cjs');
const { downloadFile, runPool, makeAggregateProgress } = require('./network.cjs');
const { getManifest } = require('./mojang.cjs');
const installer = require('./installer.cjs');

const BUILD_EXTENSIONS = ['.mrpak', '.mrpack', '.zip'];
const PACK_CATEGORIES = ['resourcepacks', 'shaderpacks', 'mods', 'configs'];
const CATEGORY_DIR = {
  resourcepacks: 'resourcepacks',
  shaderpacks: 'shaderpacks',
  mods: 'mods',
  configs: 'config',
};
const MANAGED_DIRS = ['resourcepacks', 'shaderpacks', 'config', 'mods', 'saves', 'defaultconfigs'];
const CONTENT_ROOT_NAMES = new Set([
  'resourcepacks',
  'shaderpacks',
  'mods',
  'config',
  'saves',
  'defaultconfigs',
  'overrides',
  'client-overrides',
  'assets',
  'shaders',
  'minecraft',
  '.minecraft',
]);
const EXPORT_EXCLUDE = new Set([
  'logs',
  'crash-reports',
  'natives',
  'screenshots',
  'saves',
  'debug',
  'versions',
  'libraries',
  'assets',
]);
const JUNK_NAMES = new Set(['.ds_store', 'thumbs.db', 'desktop.ini']);

let APP_VERSION = '2.0.0';
try {
  const pkg = require(path.join(__dirname, '..', '..', 'package.json'));
  if (pkg?.version) APP_VERSION = pkg.version;
} catch {
  /* ignore */
}

let importLock = false;
const dirSizeCache = new Map();

function cleanText(value, max = 4000) {
  return String(value == null ? '' : value).replace(/\0/g, '').trim().slice(0, max);
}

function sanitizeName(value) {
  return cleanText(value, 80) || 'Сборка';
}

function stripExtension(filename) {
  return path.basename(String(filename || '')).replace(/\.(mrpak|mrpack|zip)$/i, '');
}

function folderNameFromSource(sourceName) {
  const base = stripExtension(sourceName).replace(/\s+/g, ' ').trim();
  return base || 'pack';
}

function validTimestamp(value, fallback = 0) {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) return value;
  if (typeof value === 'string' && value.trim()) {
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return fallback;
}

function emptyPacks() {
  return { resourcepacks: [], shaderpacks: [], mods: [], configs: [] };
}

function invalidPathError(raw) {
  return new Error(`Архив содержит недопустимый путь: ${String(raw || '').slice(0, 180)}`);
}

/** Validates a path from an archive and returns a forward-slash relative path. */
function normalizeArchivePath(raw) {
  const source = String(raw == null ? '' : raw);
  if (!source || source.includes('\0')) throw invalidPathError(raw);
  let p = source.replace(/\\/g, '/');
  if (/^[A-Za-z]:/.test(p) || p.startsWith('/') || p.startsWith('//')) throw invalidPathError(raw);
  while (p.startsWith('./')) p = p.slice(2);
  const rawParts = p.split('/');
  if (rawParts.some((seg) => seg === '..')) throw invalidPathError(raw);
  const parts = rawParts.filter((seg) => seg && seg !== '.');
  return parts.join('/');
}

function safeResolve(root, rel) {
  const resolvedRoot = path.resolve(root);
  const target = path.resolve(resolvedRoot, rel);
  if (target !== resolvedRoot && !target.startsWith(resolvedRoot + path.sep)) {
    throw new Error('Попытка записи за пределы папки сборки');
  }
  return target;
}

function isJunkPath(relPath) {
  const parts = relPath.split('/').filter(Boolean);
  if (parts.length === 0) return true;
  if (parts[0] === '__MACOSX' || parts[0] === '.git') return true;
  const last = parts[parts.length - 1];
  return JUNK_NAMES.has(last.toLowerCase()) || last.startsWith('._');
}

function readArchive(filePath) {
  let zip;
  try {
    zip = new AdmZip(filePath);
  } catch {
    throw new Error('Не удалось открыть архив: файл повреждён или не является ZIP-архивом');
  }
  const entries = [];
  for (const entry of zip.getEntries()) {
    const rawName = entry.entryName || '';
    if (!rawName) continue;
    const normalized = normalizeArchivePath(rawName);
    if (!normalized) continue;
    const isDirectory = Boolean(entry.isDirectory) || /[\\/]$/.test(rawName);
    if (isJunkPath(normalized)) continue;
    entries.push({ entry, path: normalized, isDirectory });
  }
  return { zip, entries, files: entries.filter((item) => !item.isDirectory) };
}

function readEntryText(fileEntry) {
  const buffer = fileEntry.entry.getData();
  return buffer.toString('utf8').replace(/^\uFEFF/, '');
}

function commonRootPrefix(files) {
  if (!Array.isArray(files) || files.length === 0) return '';
  const firstSeg = files[0].path.split('/')[0];
  if (!firstSeg || CONTENT_ROOT_NAMES.has(firstSeg.toLowerCase())) return '';
  const allUnder = files.every((file) => {
    const parts = file.path.split('/');
    return parts.length >= 2 && parts[0] === firstSeg;
  });
  return allUnder ? `${firstSeg}/` : '';
}

function findNamedFile(files, name) {
  const atRoot = files.find((file) => file.path === name);
  if (atRoot) return { file: atRoot, prefix: '' };
  const prefix = commonRootPrefix(files);
  if (prefix) {
    const inWrapper = files.find((file) => file.path === `${prefix}${name}`);
    if (inWrapper) return { file: inWrapper, prefix };
  }
  return null;
}

function inspectArchive(filePath) {
  const sourceName = path.basename(filePath);
  const archive = readArchive(filePath);

  const modrinthManifest = findNamedFile(archive.files, 'modrinth.index.json');
  if (modrinthManifest) {
    let index;
    try {
      index = JSON.parse(readEntryText(modrinthManifest.file));
    } catch {
      throw new Error('Не удалось прочитать modrinth.index.json: файл повреждён');
    }
    if (!index || typeof index !== 'object') throw new Error('Некорректный modrinth.index.json');
    return { ...archive, type: 'modrinth', sourceName, prefix: modrinthManifest.prefix, index };
  }

  const nativeManifest = findNamedFile(archive.files, 'briton.build.json');
  if (nativeManifest) {
    let manifest;
    try {
      manifest = JSON.parse(readEntryText(nativeManifest.file));
    } catch {
      throw new Error('Не удалось прочитать briton.build.json: файл повреждён');
    }
    if (!manifest || typeof manifest !== 'object') throw new Error('Некорректный briton.build.json');
    return { ...archive, type: 'native', sourceName, prefix: nativeManifest.prefix, manifest };
  }

  const mmcManifest = findNamedFile(archive.files, 'mmc-pack.json');
  if (mmcManifest) {
    let mmc = null;
    try {
      mmc = JSON.parse(readEntryText(mmcManifest.file));
    } catch {
      mmc = null;
    }
    if (mmc && Array.isArray(mmc.components)) {
      const prefix = mmcManifest.prefix || '';
      const instanceFile =
        archive.files.find((file) => file.path === `${prefix}instance.cfg`) ||
        archive.files.find((file) => file.path === 'instance.cfg');
      let instanceCfg = '';
      if (instanceFile) {
        try {
          instanceCfg = readEntryText(instanceFile);
        } catch {
          instanceCfg = '';
        }
      }
      return { ...archive, type: 'generic', subtype: 'multimc', sourceName, prefix, mmc, instanceCfg };
    }
  }

  return { ...archive, type: 'generic', subtype: 'zip', sourceName, prefix: '' };
}

function detectNestedZipKind(entry) {
  let nested;
  try {
    nested = new AdmZip(entry.getData());
  } catch {
    return null;
  }
  const names = nested
    .getEntries()
    .map((item) => String(item.entryName || '').replace(/\\/g, '/'))
    .filter(Boolean);
  const hasPackMeta = names.some((name) => name === 'pack.mcmeta' || /^[^/]+\/pack\.mcmeta$/.test(name));
  const hasAssets = names.some((name) => name.startsWith('assets/') || /^[^/]+\/assets\//.test(name));
  const hasShaders = names.some((name) => name.startsWith('shaders/') || /^[^/]+\/shaders\//.test(name));
  if (hasShaders && !hasAssets) return 'shaderpack';
  if (hasPackMeta && hasAssets) return 'resourcepack';
  return null;
}

function readTextIfExists(filePath) {
  return fsp.readFile(filePath, 'utf8').catch(() => null);
}

function parseTextFile(text) {
  const source = String(text == null ? '' : text);
  const eol = source.includes('\r\n') ? '\r\n' : '\n';
  const trailing = /\r?\n$/.test(source);
  const lines = source ? source.split(/\r?\n/) : [];
  if (trailing && lines.length > 0) lines.pop();
  return { lines, eol, trailing };
}

function stringifyTextFile(parsed) {
  const body = parsed.lines.join(parsed.eol);
  if (!body) return '';
  return parsed.trailing ? `${body}${parsed.eol}` : body;
}

function parseOptionsArray(raw) {
  try {
    const parsed = JSON.parse(String(raw || '').trim());
    return Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function getProperty(parsed, key) {
  for (const line of parsed.lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith('!')) continue;
    const idx = trimmed.indexOf('=');
    if (idx === -1) continue;
    if (trimmed.slice(0, idx).trim() === key) return trimmed.slice(idx + 1).trim();
  }
  return null;
}

function setProperty(parsed, key, value) {
  for (let i = 0; i < parsed.lines.length; i++) {
    const line = parsed.lines[i];
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith('!')) continue;
    const idx = trimmed.indexOf('=');
    if (idx === -1) continue;
    if (trimmed.slice(0, idx).trim() === key) {
      parsed.lines[i] = `${key}=${value}`;
      return;
    }
  }
  parsed.lines.push(`${key}=${value}`);
}

function formatResourcePackEntry(filename) {
  return `file/${filename}`;
}

async function updateOptionsResourcePack(instanceDir, filename, enabled) {
  const optionsPath = path.join(instanceDir, 'options.txt');
  const entryName = formatResourcePackEntry(filename);
  const raw = await readTextIfExists(optionsPath);

  if (!enabled && raw === null) return;
  const parsed = parseTextFile(raw || '');
  let lineIndex = parsed.lines.findIndex((line) => /^resourcePacks:/.test(line));
  let list = [];
  if (lineIndex >= 0) {
    const existing = parseOptionsArray(parsed.lines[lineIndex].slice('resourcePacks:'.length));
    list = existing || [];
  }
  let changed = false;
  if (enabled) {
    const next = list.filter((item) => item !== entryName);
    next.push(entryName);
    if (!next.includes('vanilla')) next.unshift('vanilla');
    const nextLine = `resourcePacks:${JSON.stringify(next)}`;
    if (lineIndex >= 0) {
      if (parsed.lines[lineIndex] !== nextLine) changed = true;
      parsed.lines[lineIndex] = nextLine;
    } else {
      parsed.lines.push(nextLine);
      changed = true;
    }
  } else if (lineIndex >= 0) {
    const next = list.filter((item) => item !== entryName);
    const nextLine = `resourcePacks:${JSON.stringify(next)}`;
    if (parsed.lines[lineIndex] !== nextLine) changed = true;
    parsed.lines[lineIndex] = nextLine;
  }

  const incIndex = parsed.lines.findIndex((line) => /^incompatibleResourcePacks:/.test(line));
  if (incIndex >= 0) {
    const arr = parseOptionsArray(parsed.lines[incIndex].slice('incompatibleResourcePacks:'.length));
    if (Array.isArray(arr)) {
      const next = arr.filter((item) => item !== entryName && item !== filename);
      if (next.length !== arr.length) {
        parsed.lines[incIndex] = `incompatibleResourcePacks:${JSON.stringify(next)}`;
        changed = true;
      }
    }
  }

  if (!changed && raw !== null) return;
  parsed.trailing = raw === null ? true : parsed.trailing;
  await fsp.mkdir(instanceDir, { recursive: true });
  await fsp.writeFile(optionsPath, stringifyTextFile(parsed), 'utf8');
}

async function updateIrisProperties(instanceDir, filename, enabled) {
  const irisPath = path.join(instanceDir, 'config', 'iris.properties');
  const raw = await readTextIfExists(irisPath);
  if (!enabled) {
    if (raw === null) return;
    const parsed = parseTextFile(raw);
    const current = getProperty(parsed, 'shaderPack');
    const normalized = current != null ? current.replace(/^"|"$/g, '') : null;
    if (normalized !== filename) return;
    setProperty(parsed, 'enableShaders', 'false');
    setProperty(parsed, 'shaderPack', '');
    parsed.trailing = true;
    await fsp.writeFile(irisPath, stringifyTextFile(parsed), 'utf8');
    return;
  }
  const parsed = parseTextFile(raw === null ? '#This file stores configuration options for Iris\n' : raw);
  setProperty(parsed, 'enableShaders', 'true');
  setProperty(parsed, 'shaderPack', filename);
  parsed.trailing = true;
  await fsp.mkdir(path.dirname(irisPath), { recursive: true });
  await fsp.writeFile(irisPath, stringifyTextFile(parsed), 'utf8');
}

async function applyImportDefaults(instanceDir) {
  const resourcepacks = (await readCategoryEntries(instanceDir, 'resourcepacks', 'resourcepacks')).filter((item) => item.enabled);
  const optionsPath = path.join(instanceDir, 'options.txt');
  const rawOptions = await readTextIfExists(optionsPath);
  if (resourcepacks.length > 0) {
    const fileEntries = resourcepacks.map((item) => formatResourcePackEntry(item.filename));
    if (rawOptions === null) {
      await fsp.writeFile(optionsPath, `resourcePacks:${JSON.stringify(['vanilla', ...fileEntries])}\n`, 'utf8');
    } else {
      const parsed = parseTextFile(rawOptions);
      if (!parsed.lines.some((line) => /^resourcePacks:/.test(line))) {
        parsed.lines.push(`resourcePacks:${JSON.stringify(['vanilla', ...fileEntries])}`);
        await fsp.writeFile(optionsPath, stringifyTextFile(parsed), 'utf8');
      }
    }
  }

  const irisPath = path.join(instanceDir, 'config', 'iris.properties');
  if (!fs.existsSync(irisPath)) {
    const shaders = (await readCategoryEntries(instanceDir, 'shaderpacks', 'shaderpacks')).filter((item) => item.enabled);
    if (shaders.length > 0) {
      const content = `#This file stores configuration options for Iris\nenableShaders=true\nshaderPack=${shaders[0].filename}\n`;
      await fsp.mkdir(path.dirname(irisPath), { recursive: true });
      await fsp.writeFile(irisPath, content, 'utf8');
    }
  }
}

async function entrySize(fullPath, limit = 60000) {
  let total = 0;
  let visited = 0;
  const stack = [fullPath];
  while (stack.length > 0 && visited < limit) {
    const current = stack.pop();
    let stat;
    try {
      stat = await fsp.lstat(current);
    } catch {
      continue;
    }
    if (stat.isSymbolicLink()) continue;
    visited++;
    if (stat.isFile()) {
      total += stat.size;
      continue;
    }
    if (stat.isDirectory()) {
      let children;
      try {
        children = await fsp.readdir(current);
      } catch {
        continue;
      }
      for (const child of children) stack.push(path.join(current, child));
    }
  }
  return total;
}

async function readCategoryEntries(instanceDir, dirName, category) {
  let entries;
  try {
    entries = await fsp.readdir(path.join(instanceDir, dirName), { withFileTypes: true });
  } catch {
    return [];
  }
  const jobs = [];
  for (const entry of entries) {
    const rawName = entry.name;
    if (!rawName || JUNK_NAMES.has(rawName.toLowerCase()) || rawName.startsWith('__MACOSX')) continue;
    const isDisabled = rawName.endsWith('.disabled');
    const name = isDisabled ? rawName.slice(0, -'.disabled'.length) : rawName;
    if (!name) continue;
    if (category === 'resourcepacks' && /\.rpo$/i.test(name)) continue;
    if (category === 'shaderpacks' && (/\.txt$/i.test(name) || /\.rpo$/i.test(name))) continue;
    if (category === 'mods' && !/\.jar$/i.test(name)) continue;
    const fullPath = path.join(instanceDir, dirName, rawName);
    jobs.push(
      entrySize(fullPath)
        .then((size) => ({ filename: name, enabled: !isDisabled, size }))
        .catch(() => ({ filename: name, enabled: !isDisabled, size: 0 })),
    );
  }
  const list = await Promise.all(jobs);
  list.sort((a, b) => a.filename.localeCompare(b.filename, 'ru', { numeric: true, sensitivity: 'base' }) || a.filename.localeCompare(b.filename));
  return list;
}

async function scanPacks(instanceDir) {
  const [resourcepacks, shaderpacks, mods, configs] = await Promise.all([
    readCategoryEntries(instanceDir, 'resourcepacks', 'resourcepacks'),
    readCategoryEntries(instanceDir, 'shaderpacks', 'shaderpacks'),
    readCategoryEntries(instanceDir, 'mods', 'mods'),
    readCategoryEntries(instanceDir, 'config', 'configs'),
  ]);
  return { resourcepacks, shaderpacks, mods, configs };
}

async function getTotalBuildSize(buildId, instanceDir, exists) {
  if (!exists) return 0;
  const cached = dirSizeCache.get(buildId);
  if (cached && Date.now() - cached.at < 15000) return cached.size;
  const size = await entrySize(instanceDir, 120000);
  dirSizeCache.set(buildId, { at: Date.now(), size });
  return size;
}

function buildDirPath(buildId, cfg = getConfig()) {
  return path.join(getPaths(cfg).buildsDir, buildId);
}

async function describeBuild(record, cfg = getConfig()) {
  const dir = buildDirPath(record.id, cfg);
  let exists = false;
  try {
    exists = (await fsp.stat(dir)).isDirectory();
  } catch {
    exists = false;
  }
  const profile = cfg.profiles.find((p) => p.buildId === record.id || p.id === record.profileId);
  const installedIds = installedVersionIds(resolveGameDir(cfg));
  const installed = Boolean(exists && profile && installedIds.has(profile.versionId));
  let hasOptions = false;
  try {
    await fsp.access(path.join(dir, 'options.txt'));
    hasOptions = true;
  } catch {
    hasOptions = false;
  }
  const packs = exists ? await scanPacks(dir) : emptyPacks();
  const sizeBytes = await getTotalBuildSize(record.id, dir, exists);
  return {
    ...record,
    gameDir: dir,
    exists,
    installed,
    sizeBytes,
    hasOptions,
    packs,
  };
}

async function listBuilds() {
  const cfg = getConfig();
  const items = await Promise.all(cfg.builds.map((record) => describeBuild(record, cfg)));
  items.sort((a, b) => (b.updatedAt || b.createdAt) - (a.updatedAt || a.createdAt));
  return items;
}

function parseModrinthIndex(index) {
  const game = cleanText(index.game, 40).toLowerCase();
  if (game && game !== 'minecraft') {
    throw new Error('Архив не является сборкой Minecraft (поле game в modrinth.index.json)');
  }
  if (index.formatVersion != null && Number(index.formatVersion) > 2) {
    throw new Error('Версия формата modrinth.index.json не поддерживается этой версией лаунчера');
  }
  const deps = index.dependencies && typeof index.dependencies === 'object' ? index.dependencies : {};
  const unsupported = [
    ['forge', 'Forge'],
    ['neoforge', 'NeoForge'],
    ['quilt-loader', 'Quilt'],
    ['quilt', 'Quilt'],
  ];
  for (const [key, label] of unsupported) {
    if (deps[key] != null && deps[key] !== '') {
      throw new Error(`Загрузчик ${label} пока не поддерживается. Доступны Vanilla и Fabric.`);
    }
  }
  const mcVersion = typeof deps.minecraft === 'string' ? deps.minecraft.trim() : '';
  if (!mcVersion) throw new Error('В modrinth.index.json не указана версия Minecraft');
  let loader = 'vanilla';
  let loaderVersion = '';
  if (deps['fabric-loader'] != null && deps['fabric-loader'] !== '') {
    loader = 'fabric';
    loaderVersion = String(deps['fabric-loader']).trim();
  }
  const files = [];
  for (const raw of Array.isArray(index.files) ? index.files : []) {
    if (!raw || typeof raw !== 'object') continue;
    if (raw.env && raw.env.client === 'unsupported') continue;
    const rel = normalizeArchivePath(raw.path);
    if (!rel) throw invalidPathError(raw.path);
    if (!Array.isArray(raw.downloads) || raw.downloads.length === 0) {
      throw new Error(`Не указана ссылка для скачивания файла ${rel}`);
    }
    const url = String(raw.downloads.find((item) => /^https?:\/\//i.test(String(item || ''))) || '');
    if (!url) throw new Error(`Недопустимая ссылка для файла ${rel}`);
    files.push({
      path: rel,
      url,
      sha1: raw.hashes?.sha1 ? String(raw.hashes.sha1) : '',
      size: Number(raw.fileSize || raw.size) || undefined,
    });
  }
  return {
    name: cleanText(index.name, 80),
    version: cleanText(index.versionId, 60),
    description: cleanText(index.summary, 2000),
    mcVersion,
    loader,
    loaderVersion: loader === 'fabric' ? loaderVersion : '',
    files,
  };
}

function parseNativeManifest(manifest) {
  const format = cleanText(manifest.format, 60);
  if (format && !/mrpak/i.test(format)) {
    throw new Error('Манифест briton.build.json не является форматом .mrpak');
  }
  if (manifest.formatVersion != null && Number(manifest.formatVersion) > 1) {
    throw new Error('Версия формата .mrpak не поддерживается этой версией лаунчера');
  }
  const rawLoader = manifest.loader != null ? cleanText(manifest.loader, 30).toLowerCase() : '';
  let loader = '';
  if (rawLoader) {
    if (rawLoader === 'fabric') loader = 'fabric';
    else if (rawLoader === 'vanilla' || rawLoader === 'minecraft') loader = 'vanilla';
    else throw new Error(`Загрузчик ${manifest.loader} пока не поддерживается. Доступны Vanilla и Fabric.`);
  }
  return {
    name: cleanText(manifest.name, 80),
    version: cleanText(manifest.version, 60),
    description: cleanText(manifest.description, 2000),
    author: cleanText(manifest.author, 80),
    kind: manifest.kind === 'modpack' ? 'modpack' : manifest.kind === 'rp' ? 'rp' : '',
    mcVersion: cleanText(manifest.minecraft || manifest.mcVersion, 40),
    loader,
    loaderVersion: loader === 'fabric' ? cleanText(manifest.loaderVersion, 60) : '',
    createdAt: validTimestamp(manifest.createdAt, 0),
  };
}

function parseInstanceName(text) {
  if (!text) return '';
  const match = /^name\s*=\s*(.+)$/m.exec(String(text));
  return match ? cleanText(match[1], 80) : '';
}

function predictedVersionId(mcVersion, loader, loaderVersion) {
  if (loader === 'fabric') {
    return loaderVersion ? `fabric-loader-${loaderVersion}-${mcVersion}` : `fabric-loader-${mcVersion}`;
  }
  return mcVersion;
}

function pickReferenceProfile(cfg) {
  const selected = cfg.profiles.find((p) => p.id === cfg.selectedProfileId);
  if (selected) return selected;
  const installedIds = installedVersionIds(resolveGameDir(cfg));
  return cfg.profiles.find((p) => installedIds.has(p.versionId)) || cfg.profiles[0] || null;
}

function withTimeout(promise, ms) {
  let timer = null;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('превышено время ожидания')), ms);
    if (timer && typeof timer.unref === 'function') timer.unref();
  });
  return Promise.race([promise, timeout]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

async function resolveLatestReleaseSafe() {
  try {
    const manifest = await withTimeout(getManifest(), 10000);
    if (manifest?.latest?.release) return manifest.latest.release;
    const release = (manifest?.versions || []).find((item) => item.type === 'release');
    return release?.id || '';
  } catch {
    return '';
  }
}

async function resolveBaseMeta({ cfg, explicit = {}, fixed = {}, hasMods = false, hasResourcepacks = false, hasShaders = false, task = null }) {
  const warnings = [];
  const reference = pickReferenceProfile(cfg);
  let mcVersion = cleanText(explicit.mcVersion, 40) || cleanText(fixed.mcVersion, 40) || cleanText(reference?.mcVersion, 40);

  if (!mcVersion) {
    if (task) task.update('Определение версии Minecraft…', 3, 'resolve');
    mcVersion = await resolveLatestReleaseSafe();
  }
  if (!mcVersion) {
    throw new Error('Не удалось определить версию Minecraft для сборки. Установите версию в библиотеке или обновите каталог.');
  }

  const explicitLoader = explicit.loader === 'fabric' || explicit.loader === 'vanilla' ? explicit.loader : '';
  const fixedLoader = fixed.loader === 'fabric' || fixed.loader === 'vanilla' ? fixed.loader : '';
  let loader = '';
  let loaderVersion = '';

  if (explicitLoader) {
    loader = explicitLoader;
    loaderVersion = cleanText(explicit.loaderVersion, 60);
    if (!loaderVersion && fixedLoader === loader) loaderVersion = cleanText(fixed.loaderVersion, 60);
  } else if (fixedLoader) {
    loader = fixedLoader;
    loaderVersion = cleanText(fixed.loaderVersion, 60);
  } else {
    const refMatches = Boolean(reference && reference.mcVersion === mcVersion);
    const needsFabric = hasMods || (hasShaders && !hasResourcepacks);
    if (needsFabric) {
      loader = 'fabric';
      loaderVersion = refMatches && reference.loader === 'fabric' ? reference.loaderVersion || '' : '';
    } else if (reference) {
      loader = reference.loader === 'fabric' ? 'fabric' : 'vanilla';
      loaderVersion = loader === 'fabric' && refMatches ? reference.loaderVersion || '' : '';
    } else {
      loader = 'vanilla';
      loaderVersion = '';
    }
  }

  if (loader === 'fabric' && !loaderVersion) {
    try {
      const loaders = await withTimeout(installer.getFabricLoaders(mcVersion), 8000);
      const stable = loaders.find((item) => item.stable) || loaders[0];
      if (stable?.version) loaderVersion = stable.version;
    } catch (err) {
      warnings.push(`Не удалось автоматически подобрать Fabric Loader: ${err.message}`);
    }
  }
  if (loader === 'vanilla') loaderVersion = '';

  return { mcVersion, loader, loaderVersion, warnings };
}

function tallyMappedPath(tally, dest) {
  if (dest.startsWith('resourcepacks/')) tally.resourcepacks = true;
  if (dest.startsWith('shaderpacks/')) tally.shaderpacks = true;
  if (dest.startsWith('mods/')) tally.mods = true;
}

function prepareModrinth(archive) {
  const index = parseModrinthIndex(archive.index);
  const prefix = archive.prefix || '';
  const overrideEntries = [];
  for (const folder of ['overrides', 'client-overrides']) {
    const base = `${prefix}${folder}/`;
    for (const file of archive.files) {
      if (!file.path.startsWith(base)) continue;
      const dest = normalizeArchivePath(file.path.slice(base.length));
      if (!dest) continue;
      overrideEntries.push({ entry: file.entry, dest });
    }
  }
  const tally = { resourcepacks: false, shaderpacks: false, mods: false };
  for (const file of index.files) tallyMappedPath(tally, file.path);
  for (const item of overrideEntries) tallyMappedPath(tally, item.dest);
  return {
    type: 'modrinth',
    format: 'mrpack',
    kind: 'modpack',
    meta: {
      name: index.name,
      version: index.version,
      description: index.description,
      author: '',
      createdAt: 0,
    },
    fixedBase: {
      mcVersion: index.mcVersion,
      loader: index.loader,
      loaderVersion: index.loaderVersion,
    },
    files: index.files,
    overrideEntries,
    hasMods: tally.mods,
    hasResourcepacks: tally.resourcepacks,
    hasShaders: tally.shaderpacks,
  };
}

function prepareNative(archive) {
  const manifest = parseNativeManifest(archive.manifest);
  const prefix = archive.prefix || '';
  const entries = [];
  const tally = { resourcepacks: false, shaderpacks: false, mods: false };
  for (const file of archive.files) {
    if (!file.path.startsWith(prefix)) continue;
    const rel = file.path.slice(prefix.length);
    if (!rel || rel === 'briton.build.json') continue;
    const dest = normalizeArchivePath(rel);
    if (!dest) continue;
    entries.push({ entry: file.entry, dest });
    tallyMappedPath(tally, dest);
  }
  let kind = manifest.kind;
  if (!kind) kind = tally.mods && !tally.resourcepacks && !tally.shaderpacks ? 'modpack' : 'rp';
  return {
    type: 'native',
    format: 'mrpak',
    kind,
    meta: {
      name: manifest.name,
      version: manifest.version,
      description: manifest.description,
      author: manifest.author,
      createdAt: manifest.createdAt,
    },
    fixedBase: {
      mcVersion: manifest.mcVersion,
      loader: manifest.loader,
      loaderVersion: manifest.loaderVersion,
    },
    entries,
    hasMods: tally.mods,
    hasResourcepacks: tally.resourcepacks,
    hasShaders: tally.shaderpacks,
  };
}

function prepareGeneric(archive, filePath, sourceName) {
  const files = archive.files;
  const mapped = [];
  const tally = { resourcepacks: false, shaderpacks: false, mods: false };
  let singlePack = null;
  let fixedBase = {};
  let meta = { name: '', version: '', description: '', author: '', createdAt: 0 };

  if (archive.subtype === 'multimc') {
    const prefix = archive.prefix || '';
    const components = Array.isArray(archive.mmc?.components) ? archive.mmc.components : [];
    const unsupported = [
      ['net.minecraftforge', 'Forge'],
      ['net.neoforged', 'NeoForge'],
      ['org.quiltmc.quilt-loader', 'Quilt'],
    ];
    for (const [uid, label] of unsupported) {
      if (components.some((item) => String(item?.uid || '').toLowerCase() === uid)) {
        throw new Error(`Загрузчик ${label} пока не поддерживается. Доступны Vanilla и Fabric.`);
      }
    }
    const mcComponent = components.find((item) => String(item?.uid || '').toLowerCase() === 'net.minecraft');
    const fabricComponent = components.find(
      (item) => String(item?.uid || '').toLowerCase() === 'net.fabricmc.fabric-loader',
    );
    const mcVersion = mcComponent?.version ? cleanText(mcComponent.version, 40) : '';
    const fabricVersion = fabricComponent?.version ? cleanText(fabricComponent.version, 60) : '';
    if (fabricComponent) fixedBase = { mcVersion, loader: 'fabric', loaderVersion: fabricVersion };
    else if (mcComponent) fixedBase = { mcVersion, loader: 'vanilla', loaderVersion: '' };

    meta = {
      ...meta,
      name: parseInstanceName(archive.instanceCfg),
      version: fabricVersion ? '' : '',
    };

    const candidates = [`${prefix}minecraft/`, `${prefix}.minecraft/`, prefix];
    const contentRoot =
      candidates.find((candidate) => files.some((file) => file.path.startsWith(candidate) && file.path.length > candidate.length)) ||
      prefix || '';
    for (const file of files) {
      if (!file.path.startsWith(contentRoot)) continue;
      const rel = file.path.slice(contentRoot.length);
      if (!rel) continue;
      if (rel === 'mmc-pack.json' || rel === 'instance.cfg') continue;
      const dest = normalizeArchivePath(rel);
      if (!dest) continue;
      mapped.push({ entry: file.entry, dest });
      tallyMappedPath(tally, dest);
    }
    if (mapped.length === 0) {
      throw new Error('В архиве MultiMC/Prism не найдены файлы сборки Minecraft.');
    }
  } else {
    const wrapperPrefix = commonRootPrefix(files);
    const relFiles = files.map((file) => ({
      entry: file.entry,
      rel: wrapperPrefix && file.path.startsWith(wrapperPrefix) ? file.path.slice(wrapperPrefix.length) : file.path,
    }));
    const hasManagedTop = relFiles.some((file) =>
      MANAGED_DIRS.some((dir) => file.rel.startsWith(`${dir}/`)),
    );
    const hasOptionsRoot = relFiles.some(
      (file) =>
        !file.rel.includes('/') && (/^options[^/]*\.txt$/i.test(file.rel) || /^servers\.dat$/i.test(file.rel)),
    );
    const hasOverrides = relFiles.some(
      (file) => file.rel.startsWith('overrides/') || file.rel.startsWith('client-overrides/'),
    );
    const hasLooseJar = relFiles.some((file) => !file.rel.includes('/') && /\.jar$/i.test(file.rel));
    const hasPackMeta = relFiles.some((file) => file.rel === 'pack.mcmeta');
    const hasAssets = relFiles.some((file) => file.rel.startsWith('assets/'));
    const hasShaders = relFiles.some((file) => file.rel.startsWith('shaders/'));

    const singleResource =
      hasPackMeta && hasAssets && !hasManagedTop && !hasOptionsRoot && !hasOverrides && !hasLooseJar;
    const singleShader =
      !singleResource && hasShaders && !hasAssets && !hasManagedTop && !hasOptionsRoot && !hasOverrides && !hasLooseJar;

    if (singleResource || singleShader) {
      const packName = `${folderNameFromSource(sourceName)}.zip`;
      singlePack = {
        category: singleResource ? 'resourcepacks' : 'shaderpacks',
        filename: packName,
      };
      if (singleResource) tally.resourcepacks = true;
      else tally.shaderpacks = true;
    } else {
      for (const file of relFiles) {
        let rel = file.rel;
        let fromOverride = false;
        if (rel.startsWith('overrides/')) {
          rel = rel.slice('overrides/'.length);
          fromOverride = true;
        } else if (rel.startsWith('client-overrides/')) {
          rel = rel.slice('client-overrides/'.length);
          fromOverride = true;
        }
        if (!rel) continue;
        const slash = rel.indexOf('/');
        const top = slash === -1 ? rel : rel.slice(0, slash);
        let dest = null;
        if (slash !== -1 && MANAGED_DIRS.includes(top)) {
          dest = rel;
        } else if (slash === -1 && /^options[^/]*\.txt$/i.test(rel)) {
          dest = rel;
        } else if (rel === 'servers.dat') {
          dest = rel;
        } else if (slash === -1 && /\.jar$/i.test(rel)) {
          dest = `mods/${rel}`;
        } else if (slash === -1 && /\.zip$/i.test(rel)) {
          const nestedKind = detectNestedZipKind(file.entry);
          dest = nestedKind === 'shaderpack' ? `shaderpacks/${rel}` : `resourcepacks/${rel}`;
        } else if (fromOverride) {
          dest = rel;
        }
        if (!dest) continue;
        dest = normalizeArchivePath(dest);
        if (!dest) continue;
        mapped.push({ entry: file.entry, dest });
        tallyMappedPath(tally, dest);
      }
      if (mapped.length === 0) {
        throw new Error('В архиве не найдены ресурс-паки, шейдеры, моды, конфиги или файлы Minecraft.');
      }
    }
  }

  const hasPacks = tally.resourcepacks || tally.shaderpacks;
  const kind = tally.mods && !hasPacks ? 'modpack' : 'rp';
  return {
    type: 'generic',
    format: 'zip',
    kind,
    meta,
    fixedBase,
    entries: mapped,
    singlePack,
    hasMods: tally.mods,
    hasResourcepacks: tally.resourcepacks,
    hasShaders: tally.shaderpacks,
  };
}

async function extractEntries(items, instanceDir, onProgress) {
  const total = items.length;
  if (total === 0) return;
  const createdDirs = new Set([path.resolve(instanceDir)]);
  for (let i = 0; i < total; i++) {
    const item = items[i];
    const target = safeResolve(instanceDir, item.dest);
    const dir = path.dirname(target);
    if (!createdDirs.has(dir)) {
      await fsp.mkdir(dir, { recursive: true });
      createdDirs.add(dir);
    }
    await fsp.writeFile(target, item.entry.getData());
    if (onProgress && (i === total - 1 || i % 25 === 24)) onProgress(i + 1, total);
  }
}

async function executeModrinth(plan, instanceDir, task) {
  const total = plan.files.length;
  if (total > 0) {
    const aggregate = makeAggregateProgress((done, count) => {
      task.update(
        `Загрузка файлов сборки · ${done}/${count}`,
        6 + (done / Math.max(1, count)) * 74,
        'download',
      );
    });
    aggregate.addTotal(total);
    task.update(`Загрузка файлов сборки · 0/${total}`, 6, 'download');
    await runPool(plan.files, 6, async (file) => {
      const dest = safeResolve(instanceDir, file.path);
      await fsp.mkdir(path.dirname(dest), { recursive: true });
      try {
        await downloadFile(file.url, dest, {
          sha1: file.sha1 || undefined,
          size: file.size,
          timeout: 300000,
        });
      } catch (err) {
        throw new Error(`Не удалось скачать «${path.posix.basename(file.path)}»: ${err.message}`);
      }
      aggregate.tick(1);
    });
  } else {
    task.update('Файлы для загрузки отсутствуют', 20, 'download');
  }

  if (plan.overrideEntries.length > 0) {
    task.update('Распаковка overrides…', 82, 'extract');
    let lastUpdate = 0;
    await extractEntries(plan.overrideEntries, instanceDir, (done, count) => {
      const now = Date.now();
      if (done === count || now - lastUpdate > 120) {
        lastUpdate = now;
        task.update(
          `Распаковка overrides · ${done}/${count}`,
          82 + (done / Math.max(1, count)) * 11,
          'extract',
        );
      }
    });
  } else {
    task.update('Дополнительные файлы не требуются', 90, 'extract');
  }
}

async function executeNative(plan, instanceDir, task) {
  const total = plan.entries.length;
  task.update('Распаковка файлов сборки…', 5, 'extract');
  let lastUpdate = 0;
  await extractEntries(plan.entries, instanceDir, (done, count) => {
    const now = Date.now();
    if (done === count || now - lastUpdate > 120) {
      lastUpdate = now;
      task.update(
        `Распаковка файлов · ${done}/${count}`,
        5 + (done / Math.max(1, count)) * 86,
        'extract',
      );
    }
  });
  if (total === 0) task.update('Сборка не содержит файлов', 70, 'extract');
}

async function executeGeneric(plan, filePath, instanceDir, task) {
  if (plan.singlePack) {
    const { category, filename } = plan.singlePack;
    const dest = safeResolve(instanceDir, `${category}/${filename}`);
    await fsp.mkdir(path.dirname(dest), { recursive: true });
    await fsp.copyFile(filePath, dest);
    task.update(category === 'shaderpacks' ? 'Шейдеры добавлены в сборку' : 'Ресурс-пак добавлен в сборку', 88, 'extract');
    return;
  }
  const total = plan.entries.length;
  task.update('Распаковка файлов сборки…', 5, 'extract');
  let lastUpdate = 0;
  await extractEntries(plan.entries, instanceDir, (done, count) => {
    const now = Date.now();
    if (done === count || now - lastUpdate > 120) {
      lastUpdate = now;
      task.update(
        `Распаковка файлов · ${done}/${count}`,
        5 + (done / Math.max(1, count)) * 86,
        'extract',
      );
    }
  });
  if (total === 0) task.update('Сборка не содержит файлов', 70, 'extract');
}

async function importBuild(filePath, options = {}) {
  if (importLock) throw new Error('Импорт сборки уже выполняется. Дождитесь его завершения.');
  importLock = true;
  let task = null;
  let instanceDir = '';
  let committed = false;
  try {
    const absPath = filePath ? path.resolve(String(filePath)) : '';
    if (!absPath) throw new Error('Не указан файл сборки');
    const extension = path.extname(absPath).toLowerCase();
    if (!BUILD_EXTENSIONS.includes(extension)) {
      throw new Error('Поддерживаются только файлы .mrpak, .mrpack и .zip');
    }
    let stat;
    try {
      stat = await fsp.stat(absPath);
    } catch {
      throw new Error('Файл сборки не найден');
    }
    if (!stat.isFile()) throw new Error('Выбранный путь не является файлом');

    const sourceName = path.basename(absPath);
    task = createTask('builds', { fileName: sourceName, label: sourceName, format: extension.slice(1) });
    task.update('Чтение архива…', 1, 'inspect');

    const archive = await inspectArchive(absPath);
    let plan;
    if (archive.type === 'modrinth') plan = prepareModrinth(archive);
    else if (archive.type === 'native') plan = prepareNative(archive);
    else plan = prepareGeneric(archive, absPath, sourceName);

    if (options && (options.kind === 'rp' || options.kind === 'modpack') && plan.type !== 'modrinth') {
      plan.kind = options.kind;
    }

    task.update('Определение версии и загрузчика…', 4, 'resolve');
    const cfg = getConfig();
    const base = await resolveBaseMeta({
      cfg,
      explicit: options && typeof options === 'object' ? options : {},
      fixed: plan.fixedBase || {},
      hasMods: plan.hasMods,
      hasResourcepacks: plan.hasResourcepacks,
      hasShaders: plan.hasShaders,
      task,
    });

    const buildId = randomId('b');
    const profileId = randomId('p');
    instanceDir = buildDirPath(buildId, cfg);
    await fsp.mkdir(instanceDir, { recursive: true });

    if (plan.type === 'modrinth') await executeModrinth(plan, instanceDir, task);
    else if (plan.type === 'native') await executeNative(plan, instanceDir, task);
    else await executeGeneric(plan, absPath, instanceDir, task);

    task.update('Настройка ресурс-паков и шейдеров…', 94, 'finalize');
    await applyImportDefaults(instanceDir);

    task.update('Сохранение сборки…', 97, 'finalize');
    const now = Date.now();
    const name = sanitizeName(
      (options && cleanText(options.name, 80)) || plan.meta.name || folderNameFromSource(sourceName),
    );
    const record = {
      id: buildId,
      name,
      kind: plan.kind,
      format: plan.format,
      sourceName,
      version: cleanText(plan.meta.version, 60),
      description: cleanText(plan.meta.description, 2000),
      author: cleanText(plan.meta.author, 80),
      mcVersion: base.mcVersion,
      loader: base.loader,
      loaderVersion: base.loaderVersion,
      profileId,
      createdAt: validTimestamp(plan.meta.createdAt, now) || now,
      updatedAt: now,
    };
    const profile = {
      id: profileId,
      name,
      mcVersion: record.mcVersion,
      loader: record.loader,
      loaderVersion: record.loaderVersion,
      versionId: predictedVersionId(record.mcVersion, record.loader, record.loaderVersion),
      createdAt: now,
      lastPlayed: 0,
      buildId: record.id,
    };
    let savedRecord = null;
    let savedProfile = null;
    await mutate((c) => {
      c.builds.push({ ...record });
      c.profiles.push({ ...profile });
      c.selectedProfileId = profile.id;
      savedRecord = { ...record };
      savedProfile = { ...profile };
    });
    committed = true;
    dirSizeCache.delete(buildId);
    const info = await describeBuild(savedRecord, getConfig());
    task.finish(`Сборка «${info.name}» импортирована`, { buildId: info.id, buildName: info.name });
    return {
      build: info,
      profile: { ...savedProfile, installed: false },
      config: getPublicConfig(),
      warnings: base.warnings || [],
    };
  } catch (err) {
    if (!committed && instanceDir) {
      await fsp.rm(instanceDir, { recursive: true, force: true }).catch(() => {});
    }
    if (task && !task.finished) task.fail(`Не удалось импортировать сборку: ${err.message}`);
    throw err;
  } finally {
    importLock = false;
  }
}

function assertCategory(category) {
  if (!PACK_CATEGORIES.includes(category)) throw new Error('Неизвестный раздел сборки');
}

function assertBaseName(filename) {
  const name = String(filename == null ? '' : filename);
  if (
    !name ||
    name === '.' ||
    name === '..' ||
    name.endsWith('.disabled') ||
    name.includes('\0') ||
    /[\\/]/.test(name) ||
    path.basename(name) !== name
  ) {
    throw new Error('Некорректное имя файла сборки');
  }
  return name;
}

async function toggleBuildFile(buildId, category, filename, enabled) {
  assertCategory(category);
  const base = assertBaseName(filename);
  const wantEnabled = Boolean(enabled);
  const cfg = getConfig();
  const record = cfg.builds.find((item) => item.id === buildId);
  if (!record) throw new Error('Сборка не найдена');
  const instanceDir = buildDirPath(record.id, cfg);
  if (!fs.existsSync(instanceDir)) throw new Error('Папка сборки не найдена на диске');
  const targetDir = path.join(instanceDir, CATEGORY_DIR[category]);
  await fsp.mkdir(targetDir, { recursive: true });
  const active = path.join(targetDir, base);
  const disabled = `${active}.disabled`;
  const hasActive = fs.existsSync(active);
  const hasDisabled = fs.existsSync(disabled);

  let renamed = false;
  let movedDirection = '';
  if (wantEnabled) {
    if (!hasActive && hasDisabled) {
      await fsp.rename(disabled, active);
      renamed = true;
      movedDirection = 'enable';
    } else if (!hasActive) {
      throw new Error('Файл сборки не найден');
    }
  } else if (hasActive) {
    await fsp.rename(active, disabled);
    renamed = true;
    movedDirection = 'disable';
  } else if (!hasDisabled) {
    throw new Error('Файл сборки не найден');
  }

  try {
    if (category === 'resourcepacks') {
      await updateOptionsResourcePack(instanceDir, base, wantEnabled);
    } else if (category === 'shaderpacks') {
      await updateIrisProperties(instanceDir, base, wantEnabled).catch((err) => {
        console.warn('[builds] Не удалось обновить iris.properties:', err.message);
      });
    }
  } catch (err) {
    if (renamed && movedDirection === 'enable' && fs.existsSync(active) && !fs.existsSync(disabled)) {
      await fsp.rename(active, disabled).catch(() => {});
    } else if (renamed && movedDirection === 'disable' && fs.existsSync(disabled) && !fs.existsSync(active)) {
      await fsp.rename(disabled, active).catch(() => {});
    }
    throw new Error(`Не удалось обновить настройки сборки: ${err.message}`);
  }

  dirSizeCache.delete(record.id);
  return describeBuild(record, getConfig());
}

async function updateBuild(buildId, patch = {}) {
  const input = patch && typeof patch === 'object' ? patch : {};
  const nameVal = input.name !== undefined ? cleanText(input.name, 80) : undefined;
  if (input.name !== undefined && !nameVal) throw new Error('Введите название сборки');
  const mcVersionVal = input.mcVersion !== undefined ? cleanText(input.mcVersion, 40) : undefined;
  if (input.mcVersion !== undefined && !mcVersionVal) throw new Error('Укажите версию Minecraft');
  let loaderVal;
  if (input.loader !== undefined) {
    if (input.loader !== 'fabric' && input.loader !== 'vanilla') throw new Error('Неизвестный загрузчик');
    loaderVal = input.loader;
  }
  const before = getConfig();
  if (!before.builds.some((item) => item.id === buildId)) throw new Error('Сборка не найдена');

  const now = Date.now();
  let updatedRecord = null;
  await mutate((cfg) => {
    const record = cfg.builds.find((item) => item.id === buildId);
    if (!record) throw new Error('Сборка не найдена');
    if (nameVal !== undefined) record.name = nameVal;
    if (input.description !== undefined) record.description = cleanText(input.description, 2000);
    if (input.author !== undefined) record.author = cleanText(input.author, 80);
    if (input.version !== undefined) record.version = cleanText(input.version, 60);
    if (input.kind === 'rp' || input.kind === 'modpack') record.kind = input.kind;

    let baseChanged = false;
    if (mcVersionVal !== undefined && mcVersionVal !== record.mcVersion) {
      record.mcVersion = mcVersionVal;
      baseChanged = true;
    }
    if (loaderVal !== undefined && loaderVal !== record.loader) {
      record.loader = loaderVal;
      if (loaderVal === 'vanilla') record.loaderVersion = '';
      baseChanged = true;
    }
    if (input.loaderVersion !== undefined) {
      const nextLoaderVersion = cleanText(input.loaderVersion, 60);
      if (nextLoaderVersion !== record.loaderVersion) {
        record.loaderVersion = nextLoaderVersion;
        baseChanged = true;
      }
    }
    if (record.loader === 'vanilla') record.loaderVersion = '';
    record.updatedAt = now;

    const profile = cfg.profiles.find((item) => item.buildId === record.id || item.id === record.profileId);
    if (profile) {
      if (nameVal !== undefined) profile.name = record.name;
      if (baseChanged) {
        profile.mcVersion = record.mcVersion;
        profile.loader = record.loader;
        profile.loaderVersion = record.loaderVersion;
        profile.versionId = predictedVersionId(record.mcVersion, record.loader, record.loaderVersion);
      }
      profile.buildId = record.id;
      record.profileId = profile.id;
    }
    updatedRecord = { ...record };
  });

  dirSizeCache.delete(buildId);
  const build = await describeBuild(updatedRecord, getConfig());
  return { build, config: getPublicConfig() };
}

async function removeBuild(buildId) {
  const cfg = getConfig();
  const record = cfg.builds.find((item) => item.id === buildId);
  if (!record) throw new Error('Сборка не найдена');
  const dir = buildDirPath(buildId, cfg);
  const dirExisted = fs.existsSync(dir);
  await mutate((c) => {
    const target = c.builds.find((item) => item.id === buildId);
    if (!target) throw new Error('Сборка не найдена');
    const removedIds = new Set(
      c.profiles.filter((p) => p.buildId === buildId || p.id === target.profileId).map((p) => p.id),
    );
    c.profiles = c.profiles.filter((p) => !removedIds.has(p.id));
    c.builds = c.builds.filter((item) => item.id !== buildId);
    if (removedIds.has(c.selectedProfileId)) {
      const installed = installedVersionIds(resolveGameDir(c));
      const next = c.profiles.find((p) => installed.has(p.versionId)) || c.profiles[0];
      c.selectedProfileId = next ? next.id : '';
    }
    for (const [key, meta] of Object.entries(c.modMeta || {})) {
      if (meta && removedIds.has(meta.profileId)) delete c.modMeta[key];
    }
  });

  let removedFiles = false;
  if (dirExisted) {
    try {
      await fsp.rm(dir, { recursive: true, force: true });
      removedFiles = true;
    } catch {
      removedFiles = false;
    }
  }
  dirSizeCache.delete(buildId);
  return { config: getPublicConfig(), removedFiles, buildId };
}

async function openBuildFolder(buildId) {
  const cfg = getConfig();
  const record = cfg.builds.find((item) => item.id === buildId);
  if (!record) throw new Error('Сборка не найдена');
  const dir = buildDirPath(record.id, cfg);
  await fsp.mkdir(dir, { recursive: true });
  const error = await shell.openPath(dir);
  if (error) throw new Error(error);
  return { ok: true, path: dir };
}

async function collectExportFiles(root) {
  const files = [];
  async function walk(dir, relBase) {
    let entries;
    try {
      entries = await fsp.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const rel = relBase ? `${relBase}/${entry.name}` : entry.name;
      if (!relBase && EXPORT_EXCLUDE.has(entry.name.toLowerCase())) continue;
      if (entry.name.startsWith('.briton-')) continue;
      const full = path.join(dir, entry.name);
      let stat;
      try {
        stat = await fsp.lstat(full);
      } catch {
        continue;
      }
      if (stat.isSymbolicLink()) continue;
      if (stat.isDirectory()) await walk(full, rel);
      else if (stat.isFile()) files.push({ full, rel, size: stat.size });
    }
  }
  await walk(root, '');
  files.sort((a, b) => a.rel.localeCompare(b.rel));
  return files;
}

function buildExportManifest(record) {
  const createdAt = validTimestamp(record.createdAt, Date.now());
  return {
    format: 'briton.mrpak',
    formatVersion: 1,
    name: record.name,
    version: record.version || '',
    description: record.description || '',
    author: record.author || '',
    kind: record.kind,
    minecraft: record.mcVersion,
    loader: record.loader,
    loaderVersion: record.loader === 'fabric' ? record.loaderVersion || '' : '',
    createdAt: new Date(createdAt).toISOString(),
    exportedAt: new Date().toISOString(),
    generator: `BritonLauncher ${APP_VERSION}`,
  };
}

async function exportBuild(buildId, format, destPath) {
  if (format !== 'mrpak' && format !== 'zip') throw new Error('Неизвестный формат экспорта');
  if (!destPath) throw new Error('Не указан путь для сохранения архива');
  const cfg = getConfig();
  const record = cfg.builds.find((item) => item.id === buildId);
  if (!record) throw new Error('Сборка не найдена');
  const root = buildDirPath(record.id, cfg);
  if (!fs.existsSync(root)) throw new Error('Папка сборки не найдена на диске');
  const files = await collectExportFiles(root);
  if (format === 'zip' && files.length === 0) {
    throw new Error('В папке сборки нет файлов для экспорта');
  }

  const target = path.resolve(String(destPath));
  await fsp.mkdir(path.dirname(target), { recursive: true });
  const zip = new AdmZip();
  if (format === 'mrpak') {
    zip.addFile('briton.build.json', Buffer.from(JSON.stringify(buildExportManifest(record), null, 2), 'utf8'));
  }
  for (const file of files) {
    const idx = file.rel.lastIndexOf('/');
    const dirPart = idx >= 0 ? file.rel.slice(0, idx) : '';
    const fileName = idx >= 0 ? file.rel.slice(idx + 1) : file.rel;
    zip.addLocalFile(file.full, dirPart, fileName);
  }
  const tmp = `${target}.${process.pid}.${Date.now()}.tmp`;
  try {
    await zip.writeZipPromise(tmp, { overwrite: true });
    await fsp.rm(target, { force: true }).catch(() => {});
    await fsp.rename(tmp, target);
  } catch (err) {
    await fsp.rm(tmp, { force: true }).catch(() => {});
    throw new Error(`Не удалось сохранить архив: ${err.message}`);
  }
  const stat = await fsp.stat(target);
  return { path: target, bytes: stat.size, format };
}

module.exports = {
  listBuilds,
  importBuild,
  exportBuild,
  toggleBuildFile,
  updateBuild,
  removeBuild,
  openBuildFolder,
  describeBuild,
  buildDirPath,
  updateOptionsResourcePack,
};
