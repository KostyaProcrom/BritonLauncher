'use strict';

const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { app } = require('electron');
const { fetchJson } = require('./network.cjs');

const MANIFEST_URL = 'https://piston-meta.mojang.com/mc/game/version_manifest_v2.json';
const ASSET_BASE_URL = 'https://resources.download.minecraft.net';
const MANIFEST_TTL = 10 * 60 * 1000;

let manifestCache = null;
let manifestTime = 0;
const versionCache = new Map();

function cacheDir() {
  return path.join(app.getPath('userData'), 'cache');
}

function cacheFile(name) {
  return path.join(cacheDir(), name);
}

async function readJsonFile(filePath) {
  try {
    return JSON.parse(await fsp.readFile(filePath, 'utf8'));
  } catch {
    return null;
  }
}

async function writeJsonFile(filePath, data) {
  try {
    await fsp.mkdir(path.dirname(filePath), { recursive: true });
    await fsp.writeFile(filePath, JSON.stringify(data), 'utf8');
  } catch {
    /* cache writes are best-effort */
  }
}

async function getManifest(force = false) {
  if (!force && manifestCache && Date.now() - manifestTime < MANIFEST_TTL) return manifestCache;

  const diskPath = cacheFile('version_manifest_v2.json');
  if (!force) {
    try {
      const stat = await fsp.stat(diskPath);
      if (Date.now() - stat.mtimeMs < MANIFEST_TTL) {
        const disk = await readJsonFile(diskPath);
        if (disk?.versions?.length && disk.latest) {
          manifestCache = disk;
          manifestTime = Date.now();
          return disk;
        }
      }
    } catch {
      /* no fresh disk cache */
    }
  }

  try {
    const raw = await fetchJson(MANIFEST_URL, { timeout: 20000, retries: 3 });
    const manifest = {
      latest: { release: raw.latest.release, snapshot: raw.latest.snapshot },
      versions: raw.versions.map((v) => ({
        id: v.id,
        type: v.type,
        releaseTime: v.releaseTime,
        url: v.url,
        sha1: v.sha1,
      })),
      fetchedAt: Date.now(),
    };
    await writeJsonFile(diskPath, manifest);
    manifestCache = manifest;
    manifestTime = Date.now();
    return manifest;
  } catch (err) {
    // Offline fallback: any cached manifest is better than nothing.
    const disk = manifestCache || (await readJsonFile(diskPath));
    if (disk?.versions?.length) {
      manifestCache = disk;
      manifestTime = Date.now() - MANIFEST_TTL + 30_000;
      return disk;
    }
    throw new Error(`Не удалось получить список версий Minecraft: ${err.message}`);
  }
}

async function getVersionDetails(versionId, url) {
  const diskPath = cacheFile(path.join('versions', `${versionId}.json`));
  if (!url) {
    const cached = await readJsonFile(diskPath);
    if (cached) return cached;
    const manifest = await getManifest();
    const entry = manifest.versions.find((v) => v.id === versionId);
    if (!entry) throw new Error(`Версия ${versionId} не найдена в каталоге Mojang`);
    url = entry.url;
  }
  if (versionCache.has(versionId)) return versionCache.get(versionId);
  try {
    const details = await fetchJson(url, { timeout: 25000, retries: 3 });
    versionCache.set(versionId, details);
    await writeJsonFile(diskPath, details);
    return details;
  } catch (err) {
    const cached = await readJsonFile(diskPath);
    if (cached) return cached;
    throw new Error(`Не удалось загрузить описание версии ${versionId}: ${err.message}`);
  }
}

async function getCachedVersionJson(versionId) {
  if (versionCache.has(versionId)) return versionCache.get(versionId);
  return readJsonFile(cacheFile(path.join('versions', `${versionId}.json`)));
}

function getOsContext() {
  const osName = process.platform === 'win32' ? 'windows' : process.platform === 'darwin' ? 'osx' : 'linux';
  const arch = process.arch === 'x64' ? 'x86_64' : process.arch === 'ia32' ? 'x86' : process.arch;
  return {
    osName,
    osVersion: os.release(),
    arch,
    features: {},
  };
}

function ruleMatches(rule, ctx) {
  if (rule.os) {
    if (rule.os.name && rule.os.name !== ctx.osName) return false;
    if (rule.os.arch && rule.os.arch !== ctx.arch) return false;
    if (rule.os.version) {
      try {
        if (!new RegExp(rule.os.version).test(ctx.osVersion)) return false;
      } catch {
        return false;
      }
    }
  }
  if (rule.features) {
    for (const [key, expected] of Object.entries(rule.features)) {
      const actual = Boolean(ctx.features[key]);
      if (actual !== Boolean(expected)) return false;
    }
  }
  return true;
}

function rulesAllow(rules, ctx) {
  if (!Array.isArray(rules) || rules.length === 0) return true;
  let allowed = false;
  for (const rule of rules) {
    if (ruleMatches(rule, ctx)) allowed = rule.action === 'allow';
  }
  return allowed;
}

/** Converts Maven coordinate to a relative repository path. */
function mavenPath(name) {
  const [coordinate, rawExt] = String(name).split('@');
  const ext = rawExt || 'jar';
  const parts = coordinate.split(':');
  if (parts.length < 3) return `${coordinate.replace(/[:]/g, '_')}.${ext}`;
  const [group, artifact, version, classifier] = parts;
  return `${group.replace(/\./g, '/')}/${artifact}/${version}/${artifact}-${version}${classifier ? `-${classifier}` : ''}.${ext}`;
}

function mavenUrl(base, name) {
  if (!base) return '';
  return `${base.replace(/\/+$/, '')}/${mavenPath(name)}`;
}

/** Collects everything needed to download and launch from a merged library list. */
function collectLibraries(libraries, ctx = getOsContext()) {
  const downloads = [];
  const seenDownloads = new Set();
  const classpath = [];
  const seenClasspath = new Set();
  const nativeJars = [];
  const seenNatives = new Set();

  const addDownload = (entry) => {
    if (!entry || !entry.relativePath) return;
    const key = entry.relativePath;
    if (seenDownloads.has(key)) return;
    seenDownloads.add(key);
    downloads.push(entry);
  };

  for (const lib of libraries || []) {
    if (!lib || !lib.name) continue;
    if (!rulesAllow(lib.rules, ctx)) continue;

    const downloadBase = { relativePath: '', url: '', sha1: lib.sha1 || '', size: lib.size };

    // Main artifact (or Maven-only library as used by Fabric).
    let artifact = lib.downloads?.artifact;
    if (!artifact) {
      const rel = mavenPath(lib.name);
      const url = lib.url ? mavenUrl(lib.url, lib.name) : '';
      if (url) artifact = { ...downloadBase, path: rel, url };
    }
    if (artifact && (artifact.path || artifact.url)) {
      const relativePath = artifact.path || mavenPath(lib.name);
      addDownload({
        relativePath,
        url: artifact.url || '',
        sha1: artifact.sha1 || '',
        size: artifact.size || undefined,
      });
      if (!seenClasspath.has(relativePath)) {
        seenClasspath.add(relativePath);
        classpath.push(relativePath);
      }
    }

    // Modern native classifier libraries (e.g. lwjgl:3.3.3:natives-windows).
    if (/:natives-(windows|linux|osx|macos)/i.test(lib.name)) {
      const rel = artifact?.path || mavenPath(lib.name);
      if (!seenNatives.has(rel)) {
        seenNatives.add(rel);
        nativeJars.push({ relativePath: rel, exclude: lib.extract?.exclude || [] });
      }
    }

    // Legacy natives mapping (Minecraft 1.7 – 1.12 era).
    if (lib.natives && lib.natives[ctx.osName]) {
      const archBits = process.arch === 'ia32' ? '32' : '64';
      const classifier = String(lib.natives[ctx.osName]).replace(/\$\{arch\}/g, archBits);
      const nativeArtifact = lib.downloads?.classifiers?.[classifier];
      let relativePath;
      let entry;
      if (nativeArtifact) {
        relativePath = nativeArtifact.path || mavenPath(`${lib.name}:${classifier}`);
        entry = {
          relativePath,
          url: nativeArtifact.url || '',
          sha1: nativeArtifact.sha1 || '',
          size: nativeArtifact.size || undefined,
        };
      } else {
        relativePath = mavenPath(`${lib.name}:${classifier}`);
        const url = lib.url ? mavenUrl(lib.url, `${lib.name}:${classifier}`) : '';
        entry = { relativePath, url, sha1: '', size: undefined };
      }
      if (entry.url || entry.sha1) addDownload(entry);
      if (!seenNatives.has(relativePath)) {
        seenNatives.add(relativePath);
        nativeJars.push({ relativePath, exclude: lib.extract?.exclude || ['META-INF/'] });
      }
    }
  }

  return { downloads, classpath, nativeJars };
}

/** Reads the local version JSON chain (child -> ... -> base). */
async function readLocalVersionChain(versionId, gameDir) {
  const versionsDir = path.join(gameDir, 'versions');
  const chain = [];
  const seen = new Set();
  let currentId = versionId;
  while (currentId) {
    if (seen.has(currentId)) throw new Error(`Циклическое наследование версий: ${currentId}`);
    seen.add(currentId);
    const jsonPath = path.join(versionsDir, currentId, `${currentId}.json`);
    let json;
    try {
      json = JSON.parse(await fsp.readFile(jsonPath, 'utf8'));
    } catch {
      if (chain.length === 0) {
        const err = new Error(`Версия ${currentId} не установлена`);
        err.code = 'VERSION_NOT_FOUND';
        throw err;
      }
      throw new Error(`Не найдена родительская версия ${currentId} для ${versionId}`);
    }
    chain.push({ id: currentId, json, jsonPath, dir: path.join(versionsDir, currentId) });
    currentId = json.inheritsFrom || null;
  }
  return chain;
}

/**
 * Merges a version chain into the data required for installation and launch.
 * Child values take priority; libraries/arguments are concatenated child-first.
 */
function mergeVersionChain(versionId, chain) {
  const firstOf = (selector) => {
    for (const item of chain) {
      const value = selector(item.json, item.id);
      if (value !== undefined && value !== null) return value;
    }
    return undefined;
  };

  const libraries = [];
  const gameArguments = [];
  const jvmArguments = [];
  for (const item of chain) {
    if (Array.isArray(item.json.libraries)) libraries.push(...item.json.libraries);
    if (Array.isArray(item.json.arguments?.game)) gameArguments.push(...item.json.arguments.game);
    if (Array.isArray(item.json.arguments?.jvm)) jvmArguments.push(...item.json.arguments.jvm);
  }

  const clientDownload = firstOf((json) => {
    const client = json.downloads?.client;
    return client ? { ...client, versionId: json.id } : undefined;
  });

  return {
    id: versionId,
    type: firstOf((json) => json.type) || 'release',
    mainClass: firstOf((json) => json.mainClass),
    assets: firstOf((json) => json.assets),
    assetIndex: firstOf((json) => json.assetIndex),
    clientDownload,
    javaVersion: firstOf((json) => json.javaVersion),
    logging: firstOf((json) => json.logging),
    libraries,
    gameArguments,
    jvmArguments,
    legacyArguments: firstOf((json) => json.minecraftArguments),
    minimumLauncherVersion: firstOf((json) => json.minimumLauncherVersion),
    chain,
    baseJson: chain[chain.length - 1].json,
  };
}

async function resolveLocalVersion(versionId, gameDir) {
  const chain = await readLocalVersionChain(versionId, gameDir);
  return mergeVersionChain(versionId, chain);
}

module.exports = {
  MANIFEST_URL,
  ASSET_BASE_URL,
  getManifest,
  getVersionDetails,
  getCachedVersionJson,
  getOsContext,
  rulesAllow,
  mavenPath,
  mavenUrl,
  collectLibraries,
  readLocalVersionChain,
  mergeVersionChain,
  resolveLocalVersion,
};
