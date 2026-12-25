'use strict';

const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { shell } = require('electron');
const { getConfig, getPaths, mutate, getPublicConfig } = require('./store.cjs');
const { createTask } = require('./bus.cjs');
const { fetchJson, downloadFile } = require('./network.cjs');
const { safeFileName } = require('./util.cjs');
const { apiHeaders, modrinthUrl, fetchProject, pickPrimaryFile } = require('./modrinth.cjs');
const builds = require('./builds.cjs');

// Modrinth resource packs use only the "minecraft" loader, so we filter
// versions by game version alone and let the API pick compatible files.
const SORTS = { downloads: 'downloads', relevance: 'relevance', newest: 'newest', updated: 'updated', follows: 'follows' };
const CATEGORY_FILTERS = new Set([
  'realistic',
  'simplistic',
  'tweaks',
  'themed',
  'vanilla-like',
  'utility',
  'decoration',
  'combat',
  'entities',
  'environment',
  'blocks',
  'items',
  'gui',
  'fonts',
  'audio',
  'models',
  'modded',
  'locale',
  'cursed',
  'management',
  'adventure',
  'worldgen',
  'equipment',
]);
const JUNK_NAMES = new Set(['.ds_store', 'thumbs.db', 'desktop.ini']);

function cleanText(value, max = 300) {
  return String(value == null ? '' : value)
    .replace(/\0/g, '')
    .trim()
    .slice(0, max);
}

function apiError(err) {
  return new Error(`Modrinth недоступен: ${err.message}`);
}

async function fetchCompatibleVersions(projectId, mcVersion) {
  const url = modrinthUrl(`/project/${encodeURIComponent(projectId)}/version`, {
    game_versions: JSON.stringify([mcVersion]),
  });
  const list = await fetchJson(url, { headers: apiHeaders(), timeout: 20000, retries: 2 });
  return (Array.isArray(list) ? list : [])
    .filter((version) => {
      if (!version || typeof version !== 'object') return false;
      return !Array.isArray(version.game_versions) || version.game_versions.includes(mcVersion);
    })
    .sort((a, b) => String(b.date_published || '').localeCompare(String(a.date_published || '')));
}

async function searchResourcePacks({ query = '', mcVersion = '', category = '', sort = 'downloads', limit = 20, offset = 0 } = {}) {
  const cleanQuery = String(query || '').trim();
  const version = cleanText(mcVersion, 40);
  const facets = [['project_type:resourcepack']];
  if (version) facets.push([`versions:${version}`]);
  const cat = String(category || '').trim().toLowerCase();
  if (cat && CATEGORY_FILTERS.has(cat)) facets.push([`categories:${cat}`]);
  const index = SORTS[sort] || 'downloads';
  const effectiveIndex = index === 'relevance' && !cleanQuery ? 'downloads' : index;
  const url = modrinthUrl('/search', {
    query: cleanQuery,
    facets: JSON.stringify(facets),
    index: effectiveIndex,
    limit: Math.min(40, Math.max(1, Number(limit) || 20)),
    offset: Math.max(0, Number(offset) || 0),
  });
  try {
    const data = await fetchJson(url, { headers: apiHeaders(), timeout: 20000, retries: 2 });
    return {
      hits: (data.hits || []).map((h) => ({
        project_id: h.project_id,
        slug: h.slug,
        title: h.title,
        description: h.description,
        icon_url: h.icon_url || '',
        downloads: h.downloads || 0,
        follows: h.follows || 0,
        author: h.author || '',
        categories: Array.isArray(h.categories) ? h.categories : [],
        versions: Array.isArray(h.versions) ? h.versions : [],
        project_type: h.project_type || 'resourcepack',
      })),
      total_hits: data.total_hits || 0,
      offset: data.offset || 0,
      limit: data.limit || limit,
    };
  } catch (err) {
    throw apiError(err);
  }
}

function sanitizePackFilename(raw) {
  let name = safeFileName(String(raw || '').trim(), 'resourcepack.zip');
  name = name.replace(/^\.+/, '').replace(/[\s.]+$/g, '');
  if (!name) name = 'resourcepack.zip';
  if (!/\.zip$/i.test(name)) name = `${name}.zip`;
  if (name.length > 150) name = `${name.slice(0, 146).replace(/[\s.]+$/g, '')}.zip`;
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i.test(name)) name = `_${name}`;
  return name;
}

function normalizeMeta(project, version, primaryFile) {
  const slug = cleanText(project.slug || project.id || 'resourcepack', 80) || 'resourcepack';
  const versionNumber = cleanText(version.version_number || version.name || '', 80);
  const fallbackName = `${slug}-${cleanText(version.version_number || version.id || 'pack', 60) || 'pack'}`;
  return {
    projectId: cleanText(project.id || '', 80),
    slug,
    title: cleanText(project.title || project.slug || 'Ресурс-пак', 120) || 'Ресурс-пак',
    iconUrl: cleanText(project.icon_url || '', 500),
    versionNumber,
    filename: sanitizePackFilename(primaryFile.filename || `${fallbackName}.zip`),
  };
}

function normalizeTarget(rawTarget) {
  const raw = rawTarget && typeof rawTarget === 'object' ? rawTarget : {};
  if (raw.scope === 'shared') return { scope: 'shared', buildId: '' };
  return { scope: 'build', buildId: cleanText(raw.buildId, 80) };
}

function resolveTarget(cfg, rawTarget) {
  const target = normalizeTarget(rawTarget);
  if (target.scope === 'shared') {
    const paths = getPaths(cfg);
    return {
      scope: 'shared',
      buildId: '',
      buildName: 'Общая папка resourcepacks',
      mcVersion: '',
      dir: paths.resourcepacksDir,
      instanceDir: '',
    };
  }
  if (!target.buildId) throw new Error('Не выбрана RP-сборка для установки');
  const record = cfg.builds.find((item) => item.id === target.buildId);
  if (!record) throw new Error('Сборка не найдена');
  const instanceDir = builds.buildDirPath(record.id, cfg);
  let isDir = false;
  try {
    isDir = fs.statSync(instanceDir).isDirectory();
  } catch {
    isDir = false;
  }
  if (!isDir) throw new Error('Папка сборки не найдена на диске');
  return {
    scope: 'build',
    buildId: record.id,
    buildName: record.name,
    mcVersion: record.mcVersion || '',
    dir: path.join(instanceDir, 'resourcepacks'),
    instanceDir,
  };
}

function packMetaKey(resolved, filename) {
  return resolved.scope === 'build' ? `build:${resolved.buildId}:${filename}` : `shared:${filename}`;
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
    throw new Error('Некорректное имя файла ресурс-пака');
  }
  return name;
}

async function entrySize(fullPath, stat, isDirectory, limit = 60000) {
  if (!isDirectory) return stat?.size || 0;
  let total = 0;
  let visited = 0;
  const stack = [fullPath];
  while (stack.length > 0 && visited < limit) {
    const current = stack.pop();
    let currentStat;
    if (current === fullPath) {
      currentStat = stat;
    } else {
      try {
        currentStat = await fsp.lstat(current);
      } catch {
        continue;
      }
    }
    if (currentStat.isSymbolicLink()) continue;
    visited++;
    if (currentStat.isFile()) {
      total += currentStat.size;
      continue;
    }
    if (currentStat.isDirectory()) {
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

async function installResourcePack({ projectId, mcVersion, target: rawTarget } = {}) {
  const projectKey = cleanText(projectId, 120);
  if (!projectKey) throw new Error('Не указан ресурс-пак');
  const versionTarget = cleanText(mcVersion, 40);
  if (!versionTarget) throw new Error('Не указана версия Minecraft');

  const cfg = getConfig();
  const resolved = resolveTarget(cfg, rawTarget);
  await fsp.mkdir(resolved.dir, { recursive: true });

  const task = createTask('resourcepacks', {
    projectId: projectKey,
    mcVersion: versionTarget,
    targetScope: resolved.scope,
    buildId: resolved.scope === 'build' ? resolved.buildId : '',
    buildName: resolved.scope === 'build' ? resolved.buildName : '',
  });

  try {
    task.update('Поиск совместимой версии…', 4, 'resolve');
    let project;
    try {
      project = await fetchProject(projectKey);
    } catch (err) {
      throw apiError(err);
    }
    let versions;
    try {
      versions = await fetchCompatibleVersions(projectKey, versionTarget);
    } catch (err) {
      throw apiError(err);
    }
    const candidate = versions.find((item) => pickPrimaryFile(item));
    const primary = pickPrimaryFile(candidate);
    if (!candidate || !primary) {
      throw new Error(
        `Ресурс-пак «${project.title || project.slug || 'без названия'}» не имеет версии для Minecraft ${versionTarget}`,
      );
    }

    const meta = normalizeMeta(project, candidate, primary);
    const dest = path.join(resolved.dir, meta.filename);

    task.update(`Загрузка «${meta.title}»…`, 18, 'download');
    let lastEmit = 0;
    await downloadFile(primary.url, dest, {
      sha1: primary.hashes?.sha1 || undefined,
      size: primary.size || undefined,
      timeout: 300000,
      onProgress: (received, total) => {
        const now = Date.now();
        if (now - lastEmit < 120 && received < total) return;
        lastEmit = now;
        const frac = total > 0 ? Math.min(1, received / total) : 0;
        const suffix = total > 0 ? ` · ${Math.round(frac * 100)}%` : '';
        task.update(`Загрузка «${meta.title}»${suffix}`, 18 + Math.round(frac * 72), 'download');
      },
    });

    let enabled = resolved.scope === 'shared';
    if (resolved.scope === 'build') {
      task.update('Включение пака в options.txt…', 93, 'finalize');
      try {
        await builds.updateOptionsResourcePack(resolved.instanceDir, meta.filename, true);
        enabled = true;
      } catch (err) {
        throw new Error(`Файл скачан, но не удалось обновить options.txt: ${err.message}`);
      }
      // A stale disabled copy with the same filename would break the toggle later.
      await fsp.rm(`${dest}.disabled`, { force: true, recursive: true }).catch(() => {});
    }

    const metaKey = packMetaKey(resolved, meta.filename);
    const now = Date.now();
    await mutate((c) => {
      c.resourcePackMeta[metaKey] = {
        projectId: meta.projectId,
        slug: meta.slug,
        title: meta.title,
        iconUrl: meta.iconUrl,
        versionNumber: meta.versionNumber,
        installedAt: now,
      };
      if (resolved.scope === 'build') {
        const record = c.builds.find((b) => b.id === resolved.buildId);
        if (record) record.updatedAt = now;
      }
    });

    const installed = {
      ...meta,
      enabled,
      scope: resolved.scope,
      buildId: resolved.scope === 'build' ? resolved.buildId : '',
      buildName: resolved.scope === 'build' ? resolved.buildName : '',
    };
    task.finish(`Установлено: ${meta.title}`, { fileName: meta.filename });
    return { installed, warnings: [], config: getPublicConfig() };
  } catch (err) {
    task.fail(`Не удалось установить ресурс-пак: ${err.message}`);
    throw err;
  }
}

async function listInstalledResourcePacks(rawTarget) {
  const cfg = getConfig();
  const resolved = resolveTarget(cfg, rawTarget);
  let entries = [];
  try {
    entries = await fsp.readdir(resolved.dir, { withFileTypes: true });
  } catch {
    entries = [];
  }
  const jobs = entries.map(async (entry) => {
    const rawName = entry.name;
    if (!rawName || rawName.startsWith('.') || rawName.startsWith('__MACOSX')) return null;
    if (JUNK_NAMES.has(rawName.toLowerCase())) return null;
    const isDisabled = rawName.endsWith('.disabled');
    const filename = isDisabled ? rawName.slice(0, -'.disabled'.length) : rawName;
    if (!filename) return null;
    if (!entry.isDirectory() && !entry.isFile()) return null;
    // Resource packs are folders or .zip archives; ignore stray files (e.g. configs).
    if (!entry.isDirectory() && !/\.zip$/i.test(filename)) return null;
    const fullPath = path.join(resolved.dir, rawName);
    let stat;
    try {
      stat = await fsp.lstat(fullPath);
    } catch {
      return null;
    }
    if (stat.isSymbolicLink()) return null;
    const size = await entrySize(fullPath, stat, entry.isDirectory());
    const meta = cfg.resourcePackMeta[packMetaKey(resolved, filename)] || {};
    return {
      filename,
      enabled: !isDisabled,
      size,
      mtimeMs: stat.mtimeMs || 0,
      isDirectory: entry.isDirectory(),
      title: typeof meta.title === 'string' ? meta.title : '',
      projectId: typeof meta.projectId === 'string' ? meta.projectId : '',
      slug: typeof meta.slug === 'string' ? meta.slug : '',
      iconUrl: typeof meta.iconUrl === 'string' ? meta.iconUrl : '',
      versionNumber: typeof meta.versionNumber === 'string' ? meta.versionNumber : '',
    };
  });
  const items = (await Promise.all(jobs)).filter(Boolean);
  items.sort(
    (a, b) =>
      (b.mtimeMs || 0) - (a.mtimeMs || 0) ||
      a.filename.localeCompare(b.filename, 'ru', { numeric: true, sensitivity: 'base' }) ||
      a.filename.localeCompare(b.filename),
  );
  return items;
}

async function toggleResourcePack(rawTarget, filename, enabled) {
  const base = assertBaseName(filename);
  const wantEnabled = Boolean(enabled);
  const cfg = getConfig();
  const resolved = resolveTarget(cfg, rawTarget);
  await fsp.mkdir(resolved.dir, { recursive: true });
  const active = path.join(resolved.dir, base);
  const disabled = `${active}.disabled`;
  const hasActive = fs.existsSync(active);
  const hasDisabled = fs.existsSync(disabled);

  let renamed = false;
  let direction = '';
  if (wantEnabled) {
    if (!hasActive && hasDisabled) {
      await fsp.rename(disabled, active);
      renamed = true;
      direction = 'enable';
    } else if (!hasActive) {
      throw new Error('Ресурс-пак не найден');
    }
  } else if (hasActive) {
    await fsp.rename(active, disabled);
    renamed = true;
    direction = 'disable';
  } else if (!hasDisabled) {
    throw new Error('Ресурс-пак не найден');
  }

  if (resolved.scope === 'build') {
    try {
      await builds.updateOptionsResourcePack(resolved.instanceDir, base, wantEnabled);
    } catch (err) {
      if (renamed && direction === 'enable' && fs.existsSync(active) && !fs.existsSync(disabled)) {
        await fsp.rename(active, disabled).catch(() => {});
      } else if (renamed && direction === 'disable' && fs.existsSync(disabled) && !fs.existsSync(active)) {
        await fsp.rename(disabled, active).catch(() => {});
      }
      throw new Error(`Не удалось обновить options.txt сборки: ${err.message}`);
    }
  }
  return listInstalledResourcePacks(rawTarget);
}

async function removeResourcePack(rawTarget, filename) {
  const base = assertBaseName(filename);
  const cfg = getConfig();
  const resolved = resolveTarget(cfg, rawTarget);
  const active = path.join(resolved.dir, base);
  const disabled = `${active}.disabled`;
  let removed = false;
  for (const targetPath of [active, disabled]) {
    if (!fs.existsSync(targetPath)) continue;
    await fsp.rm(targetPath, { recursive: true, force: true });
    removed = true;
  }
  if (!removed) throw new Error('Ресурс-пак не найден');

  if (resolved.scope === 'build') {
    await builds.updateOptionsResourcePack(resolved.instanceDir, base, false).catch((err) => {
      console.warn('[resourcepacks] Не удалось обновить options.txt:', err.message);
    });
  }

  const metaKey = packMetaKey(resolved, base);
  const now = Date.now();
  await mutate((c) => {
    delete c.resourcePackMeta[metaKey];
    if (resolved.scope === 'build') {
      const record = c.builds.find((b) => b.id === resolved.buildId);
      if (record) record.updatedAt = now;
    }
  });
  const items = await listInstalledResourcePacks(rawTarget);
  return { items, config: getPublicConfig() };
}

async function openResourcePacksFolder(rawTarget) {
  const cfg = getConfig();
  const resolved = resolveTarget(cfg, rawTarget);
  await fsp.mkdir(resolved.dir, { recursive: true });
  const err = await shell.openPath(resolved.dir);
  if (err) throw new Error(err);
  return { ok: true, path: resolved.dir };
}

module.exports = {
  searchResourcePacks,
  installResourcePack,
  listInstalledResourcePacks,
  toggleResourcePack,
  removeResourcePack,
  openResourcePacksFolder,
};
