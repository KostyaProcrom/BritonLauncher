'use strict';

const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { getPaths, getConfig } = require('./store.cjs');
const { createTask } = require('./bus.cjs');
const {
  fetchJson,
  downloadFile,
  runPool,
} = require('./network.cjs');
const {
  getManifest,
  getVersionDetails,
  getOsContext,
  collectLibraries,
} = require('./mojang.cjs');

const FABRIC_META = 'https://meta.fabricmc.net/v2';
const ASSET_BASE_URL = 'https://resources.download.minecraft.net';

let installLock = false;
let fabricLoaderCache = new Map();

async function getFabricLoaders(mcVersion, force = false) {
  if (!force && fabricLoaderCache.has(mcVersion) && Date.now() - fabricLoaderCache.get(mcVersion).at < 5 * 60_000) {
    return fabricLoaderCache.get(mcVersion).list;
  }
  const raw = await fetchJson(`${FABRIC_META}/versions/loader/${encodeURIComponent(mcVersion)}`, { timeout: 20000 });
  const seen = new Set();
  const list = [];
  for (const item of Array.isArray(raw) ? raw : []) {
    const version = item?.loader?.version;
    if (!version || seen.has(version)) continue;
    seen.add(version);
    list.push({ version, stable: Boolean(item.loader.stable), mcVersion });
  }
  fabricLoaderCache.set(mcVersion, { at: Date.now(), list });
  return list;
}

async function getFabricProfile(mcVersion, loaderVersion) {
  return fetchJson(
    `${FABRIC_META}/versions/loader/${encodeURIComponent(mcVersion)}/${encodeURIComponent(loaderVersion)}/profile/json`,
    { timeout: 25000 },
  );
}

function markerPath(versionId, paths) {
  return path.join(paths.versionsDir, versionId, '.briton-installed');
}

function writeMarker(versionId, data, paths) {
  return fsp.writeFile(markerPath(versionId, paths), JSON.stringify({ ...data, installedAt: Date.now() }, null, 2), 'utf8');
}

function fileExistsSync(p) {
  try {
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
}

function dirExistsSync(p) {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
}

/** Checks that a profile has all critical files on disk (fast check). */
async function verifyProfileInstall(profile) {
  const cfg = getConfig();
  const paths = getPaths(cfg);
  if (!profile?.versionId) return false;
  if (!fs.existsSync(markerPath(profile.versionId, paths))) return false;

  const versionDir = path.join(paths.versionsDir, profile.versionId);
  const jsonPath = path.join(versionDir, `${profile.versionId}.json`);
  if (!fs.existsSync(jsonPath)) return false;

  let json;
  try {
    json = JSON.parse(await fsp.readFile(jsonPath, 'utf8'));
  } catch {
    return false;
  }

  const baseId = json.inheritsFrom || profile.mcVersion || profile.versionId;
  const clientJar = path.join(paths.versionsDir, baseId, `${baseId}.jar`);
  if (!fs.existsSync(clientJar)) return false;

  // Asset index & client json of the base version.
  const baseJsonPath = path.join(paths.versionsDir, baseId, `${baseId}.json`);
  let baseJson;
  try {
    baseJson = JSON.parse(await fsp.readFile(baseJsonPath, 'utf8'));
  } catch {
    return false;
  }
  const assetIndexId = baseJson.assetIndex?.id;
  if (assetIndexId && !fs.existsSync(path.join(paths.assetsDir, 'indexes', `${assetIndexId}.json`))) return false;

  // All libraries and native jars must already be local.
  const libs = [
    ...(Array.isArray(json.libraries) ? json.libraries : []),
    ...(Array.isArray(baseJson.libraries) ? baseJson.libraries : []),
  ];
  const collected = collectLibraries(libs, getOsContext());
  for (const item of [...collected.classpath, ...collected.nativeJars.map((n) => n.relativePath)]) {
    if (!fileExistsSync(path.join(paths.librariesDir, item))) return false;
  }
  for (const d of collected.downloads) {
    if (d.url && !fileExistsSync(path.join(paths.librariesDir, d.relativePath))) return false;
  }
  return true;
}

/** Installs the vanilla base version files. Reports 0..100 progress to `report`. */
async function installVanillaBase(mcVersion, report) {
  const paths = getPaths();
  const manifest = await getManifest();
  const entry = manifest.versions.find((v) => v.id === mcVersion);
  if (!entry) throw new Error(`Версия ${mcVersion} не найдена в каталоге Mojang`);

  report('Получение данных версии…', 2, 'metadata');
  const details = await getVersionDetails(mcVersion, entry.url);

  const versionDir = path.join(paths.versionsDir, mcVersion);
  await fsp.mkdir(versionDir, { recursive: true });
  await fsp.writeFile(path.join(versionDir, `${mcVersion}.json`), JSON.stringify(details, null, 2), 'utf8');

  const client = details.downloads?.client;
  if (client?.url) {
    report('Загрузка клиента Minecraft…', 5, 'client');
    await downloadFile(client.url, path.join(versionDir, `${mcVersion}.jar`), {
      sha1: client.sha1,
      size: client.size,
      timeout: 300000,
    });
  } else {
    // Very old versions (alpha/beta) have no client download entry.
    report('Клиент версии не требует загрузки', 6, 'client');
  }

  // Libraries.
  const ctx = getOsContext();
  const collected = collectLibraries(details.libraries || [], ctx);
  const libDownloads = collected.downloads.filter((d) => d.url);
  let libDone = 0;
  report(`Проверка библиотек · 0/${libDownloads.length}`, 8, 'libraries');
  await runPool(libDownloads, 12, async (item) => {
    const dest = path.join(paths.librariesDir, item.relativePath);
    await downloadFile(item.url, dest, {
      sha1: item.sha1 || undefined,
      size: item.size,
      timeout: 180000,
    });
    libDone++;
    if (libDone === libDownloads.length || libDone % 4 === 0) {
      report(
        `Загрузка библиотек · ${libDone}/${libDownloads.length}`,
        8 + (libDone / Math.max(1, libDownloads.length)) * 28,
        'libraries',
      );
    }
  });

  // Asset index.
  report('Загрузка индекса ресурсов…', 37, 'assets');
  const assetIndex = details.assetIndex;
  let indexJson = null;
  if (assetIndex?.url) {
    const indexPath = path.join(paths.assetsDir, 'indexes', `${assetIndex.id}.json`);
    await downloadFile(assetIndex.url, indexPath, {
      sha1: assetIndex.sha1,
      size: assetIndex.size,
      timeout: 120000,
    });
    indexJson = JSON.parse(await fsp.readFile(indexPath, 'utf8'));
  }

  // Logging config (log4j).
  const logFile = details.logging?.client?.file;
  if (logFile?.url) {
    const logPath = path.join(paths.assetsDir, 'log_configs', logFile.id);
    await downloadFile(logFile.url, logPath, {
      sha1: logFile.sha1,
      size: logFile.size,
      timeout: 60000,
    });
  }

  // Asset objects.
  if (indexJson?.objects) {
    const objects = Object.entries(indexJson.objects);
    const unique = new Map();
    for (const [name, obj] of objects) {
      if (!obj?.hash) continue;
      if (!unique.has(obj.hash)) unique.set(obj.hash, { hash: obj.hash, size: obj.size || 0 });
    }
    const all = [...unique.values()];
    const pending = [];
    for (const obj of all) {
      const rel = path.join(obj.hash.slice(0, 2), obj.hash);
      const dest = path.join(paths.assetsDir, 'objects', rel);
      if (fileExistsSync(dest)) {
        try {
          const st = fs.statSync(dest);
          if (!obj.size || st.size === obj.size) continue;
        } catch {
          /* redownload */
        }
      }
      pending.push({ ...obj, rel });
    }

    report(
      pending.length > 0 ? `Загрузка ресурсов · 0/${pending.length}` : 'Ресурсы уже загружены',
      pending.length > 0 ? 40 : 94,
      'assets',
    );

    const totalAssets = pending.length;
    let doneAssets = 0;
    let lastReport = 0;
    await runPool(pending, 24, async (obj) => {
      const dest = path.join(paths.assetsDir, 'objects', obj.rel);
      await downloadFile(`${ASSET_BASE_URL}/${obj.rel.replace(/\\/g, '/')}`, dest, {
        sha1: obj.hash,
        size: obj.size || undefined,
        timeout: 120000,
      });
      doneAssets++;
      const now = Date.now();
      if (doneAssets === totalAssets || now - lastReport > 140) {
        lastReport = now;
        report(
          `Загрузка ресурсов · ${doneAssets}/${totalAssets}`,
          40 + (doneAssets / Math.max(1, totalAssets)) * 54,
          'assets',
        );
      }
    });

    // Legacy virtual assets (old beta versions).
    if (indexJson.virtual) {
      report('Подготовка виртуальных ресурсов…', 94, 'assets');
      const virtualRoot = path.join(paths.assetsDir, 'virtual', assetIndex.id);
      await fsp.mkdir(virtualRoot, { recursive: true });
      await runPool(objects, 12, async ([name, obj]) => {
        const src = path.join(paths.assetsDir, 'objects', obj.hash.slice(0, 2), obj.hash);
        const dest = path.resolve(virtualRoot, name);
        if (!dest.startsWith(path.resolve(virtualRoot))) return;
        if (fs.existsSync(dest)) return;
        await fsp.mkdir(path.dirname(dest), { recursive: true }).catch(() => {});
        await fsp.copyFile(src, dest).catch(() => {});
      });
    }
  }

  report('Завершение установки…', 98, 'finalize');
  await writeMarker(mcVersion, { versionId: mcVersion, mcVersion, loader: 'vanilla' }, paths);
  report('Minecraft готов', 100, 'done');

  return { versionId: mcVersion, mcVersion, loader: 'vanilla', loaderVersion: '', name: `Minecraft ${mcVersion}` };
}

/**
 * Installs files for a target {mcVersion, loader, loaderVersion}.
 * Reports normalized 0..100 progress through `report`.
 */
async function installInto(target, report) {
  const paths = getPaths();
  const { mcVersion, loader = 'vanilla' } = target;
  if (!mcVersion) throw new Error('Не указана версия Minecraft');

  if (loader === 'vanilla') {
    return installVanillaBase(mcVersion, report);
  }

  if (loader === 'fabric') {
    report('Подготовка Fabric…', 1, 'metadata');
    let loaderVersion = target.loaderVersion;
    if (!loaderVersion) {
      const loaders = await getFabricLoaders(mcVersion);
      const stable = loaders.find((l) => l.stable) || loaders[0];
      if (!stable) throw new Error(`Fabric пока не поддерживает Minecraft ${mcVersion}`);
      loaderVersion = stable.version;
    }

    // Fabric requires the vanilla version under the hood.
    const base = await installVanillaBase(mcVersion, (message, progress, phase) => {
      report(message, 3 + (progress / 100) * 77, phase);
    });

    report('Установка Fabric Loader…', 84, 'fabric');
    let profile;
    try {
      profile = await getFabricProfile(mcVersion, loaderVersion);
    } catch (err) {
      throw new Error(`Не удалось получить профиль Fabric ${loaderVersion}: ${err.message}`);
    }
    if (!profile?.id) throw new Error('Fabric вернул некорректный профиль');
    const versionId = profile.id;
    const versionDir = path.join(paths.versionsDir, versionId);
    await fsp.mkdir(versionDir, { recursive: true });
    await fsp.writeFile(path.join(versionDir, `${versionId}.json`), JSON.stringify(profile, null, 2), 'utf8');
    report('Регистрация Fabric…', 96, 'finalize');
    await writeMarker(versionId, { versionId, mcVersion, loader: 'fabric', loaderVersion }, paths);
    report('Fabric готов', 100, 'done');

    return {
      ...base,
      versionId,
      mcVersion,
      loader: 'fabric',
      loaderVersion,
      name: `Fabric ${mcVersion}`,
    };
  }

  throw new Error(`Неизвестный загрузчик: ${loader}`);
}

/**
 * Public installation entry point. Creates an "install" progress task and
 * serializes installs so two operations cannot race in the same directory.
 */
async function installVersion(target) {
  if (installLock) throw new Error('Установка уже выполняется. Дождитесь её завершения.');
  installLock = true;
  const task = createTask('install', {
    mcVersion: target.mcVersion,
    loader: target.loader || 'vanilla',
    loaderVersion: target.loaderVersion || '',
  });
  try {
    const result = await installInto(target, (message, progress, phase) => {
      task.update(message, progress, phase);
    });
    task.finish(`${result.name} установлена`, { result });
    return result;
  } catch (err) {
    task.fail(`Ошибка установки: ${err.message}`);
    throw err;
  } finally {
    installLock = false;
  }
}

/** Installs with an external task (used by the launch pipeline). */
async function installForTask(target, task, range = [0, 100]) {
  const [start, end] = range;
  const result = await installInto(target, (message, progress, phase) => {
    task.update(message, start + (progress / 100) * (end - start), phase);
  });
  return result;
}

module.exports = {
  getFabricLoaders,
  getFabricProfile,
  verifyProfileInstall,
  installVersion,
  installInto,
  installForTask,
  markerPath,
};
