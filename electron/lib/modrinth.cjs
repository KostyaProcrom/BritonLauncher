'use strict';

const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { shell } = require('electron');
const { getConfig, getPaths, mutate, getPublicConfig } = require('./store.cjs');
const { createTask } = require('./bus.cjs');
const { fetchJson, downloadFile } = require('./network.cjs');
const { safeFileName } = require('./util.cjs');

const API = 'https://api.modrinth.com/v2';
const LOADERS = ['fabric', 'forge', 'neoforge', 'quilt'];
const SORTS = { downloads: 'downloads', relevance: 'relevance', newest: 'newest', updated: 'updated', follows: 'follows' };

function apiHeaders() {
  return {
    Accept: 'application/json',
    'User-Agent': 'BritonLauncher/2.0.0 (Minecraft launcher; github.com/KostyaProcrom/BritonLauncher)',
  };
}

function modrinthUrl(pathname, params) {
  const url = new URL(`${API}${pathname}`);
  for (const [key, value] of Object.entries(params || {})) {
    if (value !== undefined && value !== null) url.searchParams.set(key, String(value));
  }
  return url.toString();
}

async function searchMods({ query = '', loader = 'fabric', mcVersion = '', sort = 'downloads', limit = 24, offset = 0 } = {}) {
  if (!LOADERS.includes(loader)) throw new Error('Неизвестный загрузчик модов');
  const facets = [['project_type:mod'], [`categories:${loader}`]];
  if (mcVersion) facets.push([`versions:${mcVersion}`]);
  const index = SORTS[sort] || 'downloads';
  const effectiveIndex = index === 'relevance' && !String(query).trim() ? 'downloads' : index;
  const url = modrinthUrl('/search', {
    query: String(query || '').trim(),
    facets: JSON.stringify(facets),
    index: effectiveIndex,
    limit: Math.min(40, Math.max(1, Number(limit) || 24)),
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
        project_type: h.project_type || 'mod',
      })),
      total_hits: data.total_hits || 0,
      offset: data.offset || 0,
      limit: data.limit || limit,
    };
  } catch (err) {
    throw new Error(`Modrinth недоступен: ${err.message}`);
  }
}

async function fetchProject(projectId) {
  return fetchJson(`${API}/project/${encodeURIComponent(projectId)}`, { headers: apiHeaders(), timeout: 20000, retries: 2 });
}

async function fetchCompatibleVersions(projectId, mcVersion, loader) {
  const url = modrinthUrl(`/project/${encodeURIComponent(projectId)}/version`, {
    loaders: JSON.stringify([loader]),
    game_versions: JSON.stringify([mcVersion]),
  });
  const list = await fetchJson(url, { headers: apiHeaders(), timeout: 20000, retries: 2 });
  return Array.isArray(list) ? list : [];
}

async function fetchVersionById(versionId) {
  return fetchJson(`${API}/version/${encodeURIComponent(versionId)}`, { headers: apiHeaders(), timeout: 20000, retries: 2 });
}

function pickPrimaryFile(version) {
  if (!version || !Array.isArray(version.files) || version.files.length === 0) return null;
  const primary = version.files.find((f) => f.primary) || version.files[0];
  if (!primary?.url) return null;
  return primary;
}

function normalizeMeta(project, version, primaryFile) {
  return {
    projectId: project.id,
    slug: project.slug || '',
    title: project.title || project.slug || 'Mod',
    iconUrl: project.icon_url || '',
    versionNumber: version.version_number || version.name || '',
    filename: safeFileName(primaryFile.filename || `${project.slug || project.id}.jar`),
  };
}

async function installDependencyTree(projectId, ctx, results, visited, depth, task, warnings) {
  if (visited.has(projectId) || depth > 4) return;
  visited.add(projectId);
  let project;
  try {
    project = await fetchProject(projectId);
  } catch (err) {
    warnings.push(`Не удалось получить информацию о зависимости: ${err.message}`);
    return;
  }
  let versions = [];
  try {
    versions = await fetchCompatibleVersions(projectId, ctx.mcVersion, ctx.loader);
  } catch (err) {
    warnings.push(`Не удалось проверить зависимость ${project.title || projectId}`);
    return;
  }
  const version = versions[0];
  const primary = pickPrimaryFile(version);
  if (!version || !primary) {
    warnings.push(`Зависимость «${project.title || projectId}» не найдена для ${ctx.loader} ${ctx.mcVersion}`);
    return;
  }
  const meta = normalizeMeta(project, version, primary);
  const dest = path.join(ctx.modsDir, meta.filename);
  task.update(`Загрузка мода «${project.title}»…`, ctx.progressBase + Math.min(50, results.length * 8), 'download');
  await downloadFile(primary.url, dest, { sha1: primary.hashes?.sha1 || undefined, size: primary.size || undefined, timeout: 180000 });
  results.push({ ...meta, file: primary });

  for (const dep of version.dependencies || []) {
    if (dep?.dependency_type === 'required' && dep.project_id) {
      await installDependencyTree(dep.project_id, ctx, results, visited, depth + 1, task, warnings);
    }
  }
}

async function installMod({ projectId, mcVersion, loader = 'fabric' }) {
  if (!projectId) throw new Error('Не указан мод');
  if (!mcVersion) throw new Error('Не указана версия Minecraft');
  if (!LOADERS.includes(loader)) throw new Error('Неизвестный загрузчик модов');

  const paths = getPaths();
  await fsp.mkdir(paths.modsDir, { recursive: true });
  const task = createTask('mods', { projectId, mcVersion, loader });
  const ctx = { mcVersion, loader, modsDir: paths.modsDir, progressBase: 5 };
  const results = [];
  const warnings = [];

  try {
    task.update('Поиск совместимой версии…', 3, 'resolve');
    const rootProject = await fetchProject(projectId);
    const versions = await fetchCompatibleVersions(projectId, mcVersion, loader);
    const version = versions[0];
    const primary = pickPrimaryFile(version);
    if (!version || !primary) {
      throw new Error(`Мод «${rootProject.title}» не имеет версии для ${loader} · Minecraft ${mcVersion}`);
    }

    const visited = new Set();
    await installDependencyTree(projectId, ctx, results, visited, 0, task, warnings);

    // Store metadata so the installed list can show pretty titles & icons.
    await mutate((cfg) => {
      for (const item of results) {
        cfg.modMeta[item.filename] = {
          projectId: item.projectId,
          slug: item.slug,
          title: item.title,
          iconUrl: item.iconUrl,
          versionNumber: item.versionNumber,
          installedAt: Date.now(),
        };
      }
    });

    task.finish(`Установлено: ${results.map((r) => r.title).join(', ')}`, { installed: results.map(({ file, ...meta }) => meta) });
    return {
      installed: results.map(({ file, ...meta }) => meta),
      warnings,
      config: getPublicConfig(),
    };
  } catch (err) {
    task.fail(`Не удалось установить мод: ${err.message}`);
    throw err;
  }
}

async function listInstalledMods() {
  const cfg = getConfig();
  const paths = getPaths(cfg);
  let entries = [];
  try {
    entries = await fsp.readdir(paths.modsDir, { withFileTypes: true });
  } catch {
    entries = [];
  }
  const items = [];
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const name = entry.name;
    const isDisabled = name.endsWith('.jar.disabled');
    const isEnabled = !isDisabled && name.toLowerCase().endsWith('.jar');
    if (!isDisabled && !isEnabled) continue;
    const filename = isDisabled ? name.slice(0, -'.disabled'.length) : name;
    const filePath = path.join(paths.modsDir, name);
    let stat;
    try {
      stat = await fsp.stat(filePath);
    } catch {
      continue;
    }
    const meta = cfg.modMeta[filename] || {};
    items.push({
      filename,
      enabled: isEnabled,
      size: stat.size,
      mtimeMs: stat.mtimeMs,
      title: meta.title || '',
      projectId: meta.projectId || '',
      slug: meta.slug || '',
      iconUrl: meta.iconUrl || '',
      versionNumber: meta.versionNumber || '',
    });
  }
  items.sort((a, b) => b.mtimeMs - a.mtimeMs);
  return items;
}

function assertSafeBaseName(filename) {
  const base = path.basename(String(filename || ''));
  if (!base || base !== filename || base.includes('..')) throw new Error('Некорректное имя файла мода');
  return base;
}

async function toggleMod(filename, enabled) {
  const base = assertSafeBaseName(filename);
  const paths = getPaths();
  const active = path.join(paths.modsDir, base);
  const disabled = `${active}.disabled`;
  if (enabled) {
    if (fs.existsSync(disabled) && !fs.existsSync(active)) await fsp.rename(disabled, active);
    else if (!fs.existsSync(active)) throw new Error('Файл мода не найден');
  } else {
    if (fs.existsSync(active)) await fsp.rename(active, disabled);
    else if (!fs.existsSync(disabled)) throw new Error('Файл мода не найден');
  }
  return listInstalledMods();
}

async function removeMod(filename) {
  const base = assertSafeBaseName(filename);
  const paths = getPaths();
  const active = path.join(paths.modsDir, base);
  const disabled = `${active}.disabled`;
  let removed = false;
  for (const target of [active, disabled]) {
    try {
      await fsp.rm(target, { force: true });
      removed = true;
    } catch {
      /* ignore */
    }
  }
  if (!removed) throw new Error('Файл мода не найден');
  await mutate((cfg) => {
    delete cfg.modMeta[base];
  });
  return listInstalledMods();
}

async function openModsFolder() {
  const paths = getPaths();
  await fsp.mkdir(paths.modsDir, { recursive: true });
  const err = await shell.openPath(paths.modsDir);
  if (err) throw new Error(err);
  return { ok: true, path: paths.modsDir };
}

module.exports = {
  searchMods,
  installMod,
  listInstalledMods,
  toggleMod,
  removeMod,
  openModsFolder,
  apiHeaders,
  modrinthUrl,
  fetchProject,
  pickPrimaryFile,
};
