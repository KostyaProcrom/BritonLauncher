'use strict';

const path = require('node:path');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const { app, BrowserWindow, ipcMain, dialog, shell, Menu, clipboard } = require('electron');

// Allow isolated profiles for development/testing before anything touches userData.
if (process.env.BRITON_USER_DATA) {
  app.setPath('userData', path.resolve(process.env.BRITON_USER_DATA));
}
app.setName('BritonLauncher');

const { bus } = require('./lib/bus.cjs');
const store = require('./lib/store.cjs');
const java = require('./lib/java.cjs');
const mojang = require('./lib/mojang.cjs');
const installer = require('./lib/installer.cjs');
const auth = require('./lib/auth.cjs');
const launcher = require('./lib/launcher.cjs');
const modrinth = require('./lib/modrinth.cjs');
const builds = require('./lib/builds.cjs');
const resourcepacks = require('./lib/resourcepacks.cjs');
const { fetchWithTimeout } = require('./lib/network.cjs');
const { randomId, safeFileName } = require('./lib/util.cjs');

// package.json is the source of truth: when Electron is started with a custom
// entry script (dev/test harnesses) app.getVersion() reports Electron's version.
let APP_VERSION = app.getVersion() || '2.2.0';
try {
  const pkg = require(path.join(__dirname, '..', 'package.json'));
  if (pkg && pkg.version) APP_VERSION = pkg.version;
} catch {
  /* keep app.getVersion() */
}
let mainWindow = null;
let ipcRegistered = false;

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
}

function sendToRenderer(channel, payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, payload);
  }
}

function wireBus() {
  bus.on('progress', (data) => sendToRenderer('task:progress', data));
  bus.on('launch-state', (data) => sendToRenderer('launch:state', data));
  bus.on('log', (data) => sendToRenderer('launch:log', data));
  bus.on('launch-log-cleared', () => sendToRenderer('launch-log-cleared'));
  bus.on('config', (data) => sendToRenderer('config:updated', data));
  bus.on('license', (data) => sendToRenderer('license:updated', data));
  bus.on('minimize-window', () => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.minimize();
  });
}

function createWindow() {
  const iconPath = path.join(__dirname, '..', 'build', 'icon.png');
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 880,
    minWidth: 1120,
    minHeight: 740,
    show: false,
    frame: false,
    backgroundColor: '#08080c',
    title: 'BritonLauncher',
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: false,
      backgroundThrottling: false,
    },
  });

  mainWindow.once('ready-to-show', () => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.show();
  });

  mainWindow.on('maximize', () => sendToRenderer('window:maximized', true));
  mainWindow.on('unmaximize', () => sendToRenderer('window:maximized', false));
  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  // Never navigate away from the launcher UI; open external links in browser.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url).catch(() => {});
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (event, url) => {
    const devUrl = process.env.VITE_DEV_SERVER_URL;
    const allowed = devUrl && url.startsWith(devUrl);
    if (!allowed) event.preventDefault();
  });

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    mainWindow.loadURL(devUrl);
  } else {
    mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }
}

async function registerProfile(result, name) {
  let profile = null;
  const defaultName = result.loader === 'fabric' ? `Fabric ${result.mcVersion}` : `Minecraft ${result.mcVersion}`;
  await store.mutate((cfg) => {
    let existing = cfg.profiles.find((p) => p.versionId === result.versionId);
    if (!existing) {
      existing = {
        id: randomId('p'),
        name: (name && String(name).trim()) || defaultName,
        mcVersion: result.mcVersion,
        loader: result.loader,
        loaderVersion: result.loaderVersion || '',
        versionId: result.versionId,
        createdAt: Date.now(),
        lastPlayed: 0,
      };
      cfg.profiles.push(existing);
    } else if (name && String(name).trim()) {
      existing.name = String(name).trim();
    }
    cfg.selectedProfileId = existing.id;
    profile = existing;
  });
  return { ...profile, installed: true };
}

async function deleteProfile(id, deleteFiles) {
  const cfg = store.getConfig();
  const target = cfg.profiles.find((p) => p.id === id);
  if (!target) throw new Error('Сборка не найдена');
  const launchState = launcher.getLaunchState();
  if (
    (launchState.status === 'running' || launchState.status === 'preparing') &&
    launchState.profileId === id
  ) {
    throw new Error('Нельзя удалить сборку, которая сейчас запущена');
  }
  const paths = store.getPaths(cfg);
  const remaining = cfg.profiles.filter((p) => p.id !== id);
  const fabricDependsOnBase = remaining.some((p) => p.loader === 'fabric' && p.mcVersion === target.mcVersion && p.versionId !== target.versionId);
  const otherUsesVersion = remaining.some((p) => p.versionId === target.versionId);
  const linkedBuild = cfg.builds.find((b) => b.id === target.buildId || b.profileId === id) || null;
  const otherUsesBuild = linkedBuild
    ? remaining.some((p) => p.buildId === linkedBuild.id || p.id === linkedBuild.profileId)
    : false;

  await store.mutate((c) => {
    c.profiles = c.profiles.filter((p) => p.id !== id);
    if (linkedBuild) {
      const alt = c.profiles.find((p) => p.buildId === linkedBuild.id || p.id === linkedBuild.profileId);
      if (alt) {
        const build = c.builds.find((b) => b.id === linkedBuild.id);
        if (build) build.profileId = alt.id;
      } else {
        c.builds = c.builds.filter((b) => b.id !== linkedBuild.id);
      }
    }
    if (c.selectedProfileId === id) {
      const installed = store.installedVersionIds(store.resolveGameDir(c));
      const next = c.profiles.find((p) => installed.has(p.versionId)) || c.profiles[0];
      c.selectedProfileId = next ? next.id : '';
    }
    for (const [key, meta] of Object.entries(c.modMeta || {})) {
      if (meta?.profileId === id) delete c.modMeta[key];
    }
  });

  let filesDeleted = false;
  if (deleteFiles && linkedBuild && !otherUsesBuild) {
    try {
      await fsp.rm(builds.buildDirPath(linkedBuild.id, cfg), { recursive: true, force: true });
      filesDeleted = true;
    } catch {
      /* keep previous value */
    }
  }
  if (deleteFiles && !otherUsesVersion && !(target.loader === 'vanilla' && fabricDependsOnBase)) {
    try {
      await fsp.rm(path.join(paths.versionsDir, target.versionId), { recursive: true, force: true });
      await fsp.rm(path.join(paths.gameDir, 'natives', target.versionId), { recursive: true, force: true });
      filesDeleted = true;
    } catch {
      /* keep previous value */
    }
  }
  return { config: store.getPublicConfig(), filesDeleted };
}

function cleanError(err) {
  if (!err) return 'Неизвестная ошибка';
  return err.message || String(err);
}

function handle(channel, fn) {
  ipcMain.handle(channel, async (_event, ...args) => {
    try {
      return await fn(...args);
    } catch (err) {
      console.error(`[ipc:${channel}]`, err);
      throw new Error(cleanError(err));
    }
  });
}

function registerIpc() {
  if (ipcRegistered) return;
  ipcRegistered = true;

  // Bootstrap & app info.
  handle('app:bootstrap', async () => {
    let manifest = null;
    let manifestError = null;
    try {
      manifest = await mojang.getManifest();
    } catch (err) {
      manifestError = err.message;
    }
    let javaList = [];
    let javaError = null;
    try {
      javaList = await java.detectJava();
    } catch (err) {
      javaError = err.message;
    }
    const license = store.getLicenseInfo();
    return {
      config: store.getPublicConfig(),
      license,
      manifest,
      manifestError,
      javaList,
      javaError,
      launchState: launcher.getLaunchState(),
      logs: launcher.getLogs(),
      paths: store.getPaths(),
      appInfo: {
        version: APP_VERSION,
        platform: process.platform,
        arch: process.arch,
        isPackaged: app.isPackaged,
        edition: license.active ? 'premium' : 'standard',
      },
    };
  });

  handle('app:manifest', (force = false) => mojang.getManifest(Boolean(force)));
  handle('app:java', (force = false) => java.detectJava(Boolean(force)));
  handle('app:paths', () => store.getPaths());

  handle('app:open-path', async (targetPath) => {
    const target = targetPath ? path.resolve(String(targetPath)) : store.getPaths().gameDir;
    const error = await shell.openPath(target);
    if (error) throw new Error(error);
    return { ok: true, path: target };
  });

  handle('app:pick-folder', async (defaultPath) => {
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Выберите папку',
      defaultPath: defaultPath && fs.existsSync(defaultPath) ? defaultPath : store.getPaths().gameDir,
      properties: ['openDirectory', 'createDirectory'],
    });
    if (result.canceled || result.filePaths.length === 0) return null;
    return result.filePaths[0];
  });

  handle('app:pick-file', async (options = {}) => {
    const result = await dialog.showOpenDialog(mainWindow, {
      title: options.title || 'Выберите файл',
      properties: ['openFile'],
      filters: Array.isArray(options.filters) ? options.filters : undefined,
    });
    if (result.canceled || result.filePaths.length === 0) return null;
    return result.filePaths[0];
  });

  handle('app:copy-text', async (text) => {
    const value = typeof text === 'string' ? text : '';
    if (!value || value.length > 4096) throw new Error('Некорректный текст для копирования');
    await clipboard.writeText(value);
    return { ok: true };
  });

  handle('app:open-external', async (url) => {
    const target = String(url || '').trim();
    if (/[\r\n]/.test(target) || !/^https?:\/\//i.test(target)) throw new Error('Недопустимая ссылка');
    await shell.openExternal(target);
    return { ok: true };
  });

  handle('window:action', (action) => {
    if (!mainWindow || mainWindow.isDestroyed()) return { ok: false };
    if (action === 'minimize') mainWindow.minimize();
    else if (action === 'toggle-maximize') {
      if (mainWindow.isMaximized()) mainWindow.unmaximize();
      else mainWindow.maximize();
    } else if (action === 'close') mainWindow.close();
    return { ok: true, maximized: mainWindow.isMaximized() };
  });

  // Config, licensing & accounts.
  handle('config:update', (patch) => store.updateSettings(patch || {}));
  handle('license:status', () => store.getLicenseInfo());
  handle('license:activate', (key) => store.activateLicense(key));
  handle('license:deactivate', () => store.deactivateLicense());

  handle('accounts:add-offline', (name) => auth.addOfflineAccount(name));
  handle('accounts:select', (id) => auth.selectAccount(id));
  handle('accounts:remove', (id) => auth.removeAccount(id));
  handle('auth:ms-start', (clientId) => auth.startMicrosoftDeviceLogin(clientId));
  handle('auth:ms-wait', (sessionId) => auth.waitMicrosoftLogin(sessionId));
  handle('auth:ms-cancel', (sessionId) => auth.cancelMicrosoftLogin(sessionId));

  // Versions & profiles.
  handle('versions:fabric-loaders', (mcVersion, force = false) => installer.getFabricLoaders(String(mcVersion), Boolean(force)));
  handle('versions:install', async (target = {}) => {
    const result = await installer.installVersion({
      mcVersion: String(target.mcVersion || ''),
      loader: target.loader === 'fabric' ? 'fabric' : 'vanilla',
      loaderVersion: target.loaderVersion ? String(target.loaderVersion) : '',
    });
    const profile = await registerProfile(result, target.profileName);
    return { profile, result, config: store.getPublicConfig() };
  });

  handle('profiles:select', async (id) => {
    await store.mutate((cfg) => {
      if (!cfg.profiles.some((p) => p.id === id)) throw new Error('Сборка не найдена');
      cfg.selectedProfileId = id;
    });
    return store.getPublicConfig();
  });

  handle('profiles:rename', async (id, name) => {
    const trimmed = String(name || '').trim().slice(0, 40);
    if (!trimmed) throw new Error('Введите название сборки');
    await store.mutate((cfg) => {
      const profile = cfg.profiles.find((p) => p.id === id);
      if (!profile) throw new Error('Сборка не найдена');
      profile.name = trimmed;
      const linked = profile.buildId ? cfg.builds.find((b) => b.id === profile.buildId || b.profileId === id) : null;
      if (linked) {
        linked.name = trimmed;
        linked.updatedAt = Date.now();
      }
    });
    return store.getPublicConfig();
  });

  handle('profiles:delete', (id, deleteFiles = false) => deleteProfile(id, Boolean(deleteFiles)));

  // RP builds & archives (.mrpak / .mrpack / .zip).
  handle('builds:list', () => builds.listBuilds());
  handle('builds:import', (filePath, options) => builds.importBuild(filePath, options && typeof options === 'object' ? options : {}));
  handle('builds:export', async (buildId, formatArg) => {
    const cfg = store.getConfig();
    const record = cfg.builds.find((b) => b.id === buildId);
    if (!record) throw new Error('Сборка не найдена');
    const format = formatArg === 'zip' ? 'zip' : 'mrpak';
    const baseName = safeFileName(
      `${record.name}${record.version ? ` ${record.version}` : ''}`.trim() || 'build',
      'build',
    );
    let defaultDir = app.getPath('downloads');
    try {
      if (!fs.existsSync(defaultDir)) defaultDir = app.getPath('documents');
    } catch {
      /* ignore */
    }
    const result = await dialog.showSaveDialog(mainWindow, {
      title: format === 'mrpak' ? 'Экспорт сборки BritonLauncher (.mrpak)' : 'Экспорт сборки в ZIP',
      defaultPath: path.join(defaultDir, `${baseName}.${format}`),
      filters:
        format === 'mrpak'
          ? [{ name: 'Сборка BritonLauncher (*.mrpak)', extensions: ['mrpak'] }]
          : [{ name: 'ZIP-архив (*.zip)', extensions: ['zip'] }],
    });
    if (result.canceled || !result.filePath) return { canceled: true };
    let dest = result.filePath;
    if (format === 'mrpak' && !/\.mrpak$/i.test(dest)) dest += '.mrpak';
    if (format === 'zip' && !/\.zip$/i.test(dest)) dest += '.zip';
    const exported = await builds.exportBuild(buildId, format, dest);
    return { canceled: false, ...exported };
  });
  handle('builds:toggle', (buildId, category, filename, enabled) =>
    builds.toggleBuildFile(buildId, category, filename, Boolean(enabled)),
  );
  handle('builds:update', async (buildId, patch) => {
    const cfg = store.getConfig();
    const record = cfg.builds.find((b) => b.id === buildId);
    if (!record) throw new Error('Сборка не найдена');
    const linkedProfile = cfg.profiles.find((p) => p.buildId === buildId || p.id === record.profileId);
    const state = launcher.getLaunchState();
    const baseChanging = Boolean(
      patch && (patch.mcVersion !== undefined || patch.loader !== undefined || patch.loaderVersion !== undefined),
    );
    if (
      baseChanging &&
      linkedProfile &&
      (state.status === 'running' || state.status === 'preparing') &&
      state.profileId === linkedProfile.id
    ) {
      throw new Error('Нельзя менять версию или загрузчик запущенной сборки');
    }
    return builds.updateBuild(buildId, patch || {});
  });
  handle('builds:remove', async (buildId) => {
    const cfg = store.getConfig();
    const record = cfg.builds.find((b) => b.id === buildId);
    if (!record) throw new Error('Сборка не найдена');
    const linkedProfile = cfg.profiles.find((p) => p.buildId === buildId || p.id === record.profileId);
    const state = launcher.getLaunchState();
    if (
      linkedProfile &&
      (state.status === 'running' || state.status === 'preparing') &&
      state.profileId === linkedProfile.id
    ) {
      throw new Error('Нельзя удалить сборку, которая сейчас запущена');
    }
    return builds.removeBuild(buildId);
  });
  handle('builds:open-folder', (buildId) => builds.openBuildFolder(buildId));

  // Launch.
  handle('launch:play', async (profileId) => {
    const cfg = store.getConfig();
    const profile = cfg.profiles.find((p) => p.id === profileId);
    if (!profile) throw new Error('Сборка не найдена');
    return launcher.playProfile(profile);
  });
  handle('launch:stop', () => launcher.stopLaunch());
  handle('launch:logs', () => launcher.getLogs());

  // Mods.
  handle('mods:search', (params) => modrinth.searchMods(params || {}));
  handle('mods:install', (params) => modrinth.installMod(params || {}));
  handle('mods:list', () => modrinth.listInstalledMods());
  handle('mods:toggle', (filename, enabled) => modrinth.toggleMod(filename, Boolean(enabled)));
  handle('mods:remove', (filename) => modrinth.removeMod(filename));
  handle('mods:open-folder', () => modrinth.openModsFolder());

  // Resource packs (Modrinth catalog + installed management per build / shared folder).
  handle('resourcepacks:search', (params) => resourcepacks.searchResourcePacks(params || {}));
  handle('resourcepacks:install', (params) => resourcepacks.installResourcePack(params || {}));
  handle('resourcepacks:list', (target) => resourcepacks.listInstalledResourcePacks(target || {}));
  handle('resourcepacks:toggle', (target, filename, enabled) =>
    resourcepacks.toggleResourcePack(target || {}, filename, Boolean(enabled)),
  );
  handle('resourcepacks:remove', (target, filename) => resourcepacks.removeResourcePack(target || {}, filename));
  handle('resourcepacks:open-folder', (target) => resourcepacks.openResourcePacksFolder(target || {}));

  // Skins.
  const skinCache = new Map();
  handle('skins:fetch', async (nickname) => {
    const name = String(nickname || '').trim();
    if (!/^[A-Za-z0-9_]{1,16}$/.test(name)) return { dataUrl: null };
    // The default brand account uses the hand-drawn Briton mascot skin in the renderer.
    if (name.toLowerCase() === 'briton') return { dataUrl: null, brand: true };
    const key = name.toLowerCase();
    if (skinCache.has(key) && Date.now() - skinCache.get(key).at < 10 * 60_000) {
      return { dataUrl: skinCache.get(key).dataUrl };
    }
    const urls = [`https://mc-heads.net/skin/${encodeURIComponent(name)}`, `https://minotar.net/skin/${encodeURIComponent(name)}`];
    for (const url of urls) {
      try {
        const res = await fetchWithTimeout(url, { headers: { Accept: 'image/png' } }, 7000);
        if (!res.ok) continue;
        const type = res.headers.get('content-type') || '';
        if (!/image\//i.test(type) && !/octet-stream/i.test(type)) continue;
        const buf = Buffer.from(await res.arrayBuffer());
        if (buf.length < 100 || buf.length > 1_500_000) continue;
        // Validate PNG signature.
        if (!(buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47)) continue;
        const dataUrl = `data:image/png;base64,${buf.toString('base64')}`;
        skinCache.set(key, { at: Date.now(), dataUrl });
        return { dataUrl };
      } catch {
        /* try next provider */
      }
    }
    skinCache.set(key, { at: Date.now(), dataUrl: null });
    return { dataUrl: null };
  });
}

if (gotLock) {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    Menu.setApplicationMenu(null);
    if (process.platform === 'win32') app.setAppUserModelId('ru.briton.launcher');
    try {
      await store.initStore();
    } catch (err) {
      console.error('Store init failed:', err);
    }
    wireBus();
    registerIpc();
    createWindow();
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
}
