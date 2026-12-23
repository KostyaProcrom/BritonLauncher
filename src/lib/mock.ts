import type {
  Account,
  AppConfig,
  BritonBridge,
  FabricLoader,
  InstalledMod,
  JavaInfo,
  LaunchState,
  LogLine,
  ModHit,
  ModSearchParams,
  Paths,
  Profile,
  Settings,
  TaskProgress,
  VersionManifest,
  VersionSummary,
} from '../types';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const now = Date.now();
const DAY = 86_400_000;

function uuidFromName(name: string): string {
  let h = 0x811c9dc5;
  for (const ch of name) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 0x01000193);
  }
  const hex = (h >>> 0).toString(16).padStart(8, '0');
  return `${hex}-brit-4onl-ine0-${hex}${hex.slice(0, 4)}`;
}

const defaultSettings: Settings = {
  ramMb: 4096,
  javaPath: '',
  gameDir: '',
  jvmArgs: '',
  accent: 'ember',
  minimizeOnLaunch: false,
};

const paths: Paths = {
  userData: 'C:\\Users\\kubik\\AppData\\Roaming\\BritonLauncher',
  defaultGameDir: 'C:\\Users\\kubik\\AppData\\Roaming\\BritonLauncher\\game',
  gameDir: 'C:\\Users\\kubik\\AppData\\Roaming\\BritonLauncher\\game',
  versionsDir: 'C:\\Users\\kubik\\AppData\\Roaming\\BritonLauncher\\game\\versions',
  librariesDir: 'C:\\Users\\kubik\\AppData\\Roaming\\BritonLauncher\\game\\libraries',
  assetsDir: 'C:\\Users\\kubik\\AppData\\Roaming\\BritonLauncher\\game\\assets',
  modsDir: 'C:\\Users\\kubik\\AppData\\Roaming\\BritonLauncher\\game\\mods',
  configFile: 'C:\\Users\\kubik\\AppData\\Roaming\\BritonLauncher\\config.json',
  runtimesDir: 'C:\\Users\\kubik\\AppData\\Roaming\\BritonLauncher\\runtimes',
  logsDir: 'C:\\Users\\kubik\\AppData\\Roaming\\BritonLauncher\\logs',
};

const javaList: JavaInfo[] = [
  {
    path: 'C:\\Users\\kubik\\AppData\\Roaming\\BritonLauncher\\runtimes\\temurin-21\\bin\\java.exe',
    version: '21.0.5',
    major: 21,
    vendor: 'Temurin',
    source: 'runtime',
  },
  {
    path: 'C:\\Program Files\\Java\\jdk-25.0.5\\bin\\java.exe',
    version: '25.0.5',
    major: 25,
    vendor: 'Oracle',
  },
  {
    path: 'C:\\Program Files\\Eclipse Adoptium\\jdk-17.0.12\\bin\\java.exe',
    version: '17.0.12',
    major: 17,
    vendor: 'Temurin',
  },
  {
    path: 'C:\\Users\\kubik\\AppData\\Roaming\\BritonLauncher\\runtimes\\temurin-8\\bin\\java.exe',
    version: '1.8.0_442',
    major: 8,
    vendor: 'Temurin',
    source: 'runtime',
  },
];

function makeVersions(): VersionSummary[] {
  const releases: Array<[string, number]> = [
    ['1.21.11', 3],
    ['1.21.10', 24],
    ['1.21.9', 41],
    ['1.21.8', 58],
    ['1.21.7', 74],
    ['1.21.6', 96],
    ['1.21.5', 121],
    ['1.21.4', 168],
    ['1.21.1', 260],
    ['1.20.6', 320],
    ['1.20.1', 430],
    ['1.16.5', 710],
    ['1.12.2', 980],
    ['1.8.9', 1320],
  ];
  const snapshots: Array<[string, number]> = [
    ['26.4-snapshot-6', 5],
    ['26.4-snapshot-5', 9],
    ['26.3', 18],
    ['26.2-snapshot-3', 28],
    ['25w46a', 36],
    ['25w45a', 44],
  ];
  const old: Array<[string, string, number]> = [
    ['b1.7.3', 'old_beta', 2100],
    ['b1.2_02', 'old_beta', 2500],
    ['a1.2.6', 'old_alpha', 2900],
  ];
  const out: VersionSummary[] = [];
  for (const [id, days] of releases) {
    out.push({ id, type: 'release', releaseTime: new Date(now - days * DAY).toISOString(), url: '' });
  }
  for (const [id, days] of snapshots) {
    out.push({ id, type: 'snapshot', releaseTime: new Date(now - days * DAY).toISOString(), url: '' });
  }
  for (const [id, type, days] of old) {
    out.push({ id, type, releaseTime: new Date(now - days * DAY).toISOString(), url: '' });
  }
  out.sort((a, b) => +new Date(b.releaseTime) - +new Date(a.releaseTime));
  return out;
}

const manifest: VersionManifest = {
  latest: { release: '1.21.11', snapshot: '26.4-snapshot-6' },
  versions: makeVersions(),
};

function makeInitialConfig(): AppConfig {
  return {
    accounts: [{ id: 'acc_briton', type: 'offline', name: 'Briton', uuid: uuidFromName('Briton'), createdAt: now - 30 * DAY }],
    selectedAccountId: 'acc_briton',
    profiles: [
      {
        id: 'p_fabric',
        name: 'Fabric 1.21.11',
        mcVersion: '1.21.11',
        loader: 'fabric',
        loaderVersion: '0.20.1',
        versionId: 'fabric-loader-0.20.1-1.21.11',
        createdAt: now - 12 * DAY,
        lastPlayed: now - 2 * 3600_000,
        installed: true,
      },
      {
        id: 'p_legacy',
        name: 'Minecraft 1.8.9',
        mcVersion: '1.8.9',
        loader: 'vanilla',
        loaderVersion: '',
        versionId: '1.8.9',
        createdAt: now - 26 * DAY,
        lastPlayed: now - 8 * DAY,
        installed: true,
      },
    ],
    selectedProfileId: 'p_fabric',
    settings: { ...defaultSettings },
    microsoftClientId: '',
    modMeta: {},
  };
}

const fallbackMods: ModHit[] = [
  {
    project_id: 'AANobbMI',
    slug: 'sodium',
    title: 'Sodium',
    description: 'A modern rendering engine for Minecraft which greatly improves frame rates and micro-stutter.',
    icon_url: '',
    downloads: 412_000_000,
    follows: 18_400,
    author: 'jellysquid3',
    categories: ['fabric', 'optimization'],
    versions: ['1.21.11'],
    project_type: 'mod',
  },
  {
    project_id: 'gvQqBUqZ',
    slug: 'lithium',
    title: 'Lithium',
    description: 'No-compromises game logic and server optimization mod for Minecraft.',
    icon_url: '',
    downloads: 188_000_000,
    follows: 9_200,
    author: 'jellysquid3',
    categories: ['fabric', 'optimization'],
    versions: ['1.21.11'],
    project_type: 'mod',
  },
  {
    project_id: 'P7dR8mSH',
    slug: 'fabric-api',
    title: 'Fabric API',
    description: 'Lightweight and modular API providing common hooks and intercompatibility measures.',
    icon_url: '',
    downloads: 560_000_000,
    follows: 12_100,
    author: 'modmuss50',
    categories: ['fabric', 'library'],
    versions: ['1.21.11'],
    project_type: 'mod',
  },
  {
    project_id: 'YL57xq9U',
    slug: 'iris',
    title: 'Iris Shaders',
    description: 'A modern shaders mod intended to be compatible with existing OptiFine shader packs.',
    icon_url: '',
    downloads: 164_000_000,
    follows: 8_700,
    author: 'coderbot',
    categories: ['fabric', 'decoration'],
    versions: ['1.21.11'],
    project_type: 'mod',
  },
  {
    project_id: 'u6dRKJwZ',
    slug: 'jei',
    title: 'Just Enough Items',
    description: 'View Items and Recipes in Minecraft.',
    icon_url: '',
    downloads: 290_000_000,
    follows: 6_300,
    author: 'mezz',
    categories: ['fabric', 'utility'],
    versions: ['1.21.11'],
    project_type: 'mod',
  },
  {
    project_id: 'mOgUt4GM',
    slug: 'modmenu',
    title: 'Mod Menu',
    description: 'Adds a mod menu to view the list of mods you have installed.',
    icon_url: '',
    downloads: 210_000_000,
    follows: 7_900,
    author: 'Prospector',
    categories: ['fabric', 'utility'],
    versions: ['1.21.11'],
    project_type: 'mod',
  },
];

const mockInstalledMods: InstalledMod[] = [
  {
    filename: 'fabric-api-0.135.0+1.21.11.jar',
    enabled: true,
    size: 2_150_000,
    mtimeMs: now - 5 * DAY,
    title: 'Fabric API',
    projectId: 'P7dR8mSH',
    slug: 'fabric-api',
    iconUrl: '',
    versionNumber: '0.135.0+1.21.11',
  },
  {
    filename: 'sodium-fabric-0.7.2+mc1.21.11.jar',
    enabled: true,
    size: 1_040_000,
    mtimeMs: now - 4 * DAY,
    title: 'Sodium',
    projectId: 'AANobbMI',
    slug: 'sodium',
    iconUrl: '',
    versionNumber: '0.7.2+mc1.21.11',
  },
  {
    filename: 'lithium-fabric-0.15.3+mc1.21.11.jar',
    enabled: true,
    size: 680_000,
    mtimeMs: now - 3 * DAY,
    title: 'Lithium',
    projectId: 'gvQqBUqZ',
    slug: 'lithium',
    iconUrl: '',
    versionNumber: '0.15.3+mc1.21.11',
  },
  {
    filename: 'iris-fabric-1.10.4+mc1.21.11.jar.disabled',
    enabled: false,
    size: 1_870_000,
    mtimeMs: now - 2 * DAY,
    title: 'Iris Shaders',
    projectId: 'YL57xq9U',
    slug: 'iris',
    iconUrl: '',
    versionNumber: '1.10.4+mc1.21.11',
  },
];

export function createMockBridge(): BritonBridge {
  let config = makeInitialConfig();
  let launchState: LaunchState = { status: 'idle' };
  let logs: LogLine[] = [];
  let installedMods = [...mockInstalledMods];
  let fabricLoaderCache: Record<string, FabricLoader[]> = {};
  const timers: number[] = [];

  const listeners = {
    config: new Set<(c: AppConfig) => void>(),
    progress: new Set<(t: TaskProgress) => void>(),
    launch: new Set<(s: LaunchState) => void>(),
    log: new Set<(l: LogLine) => void>(),
    logCleared: new Set<() => void>(),
  };

  const emitConfig = () => listeners.config.forEach((cb) => cb(structuredClone(config)));
  const emitLaunch = (state: LaunchState) => {
    launchState = state;
    listeners.launch.forEach((cb) => cb({ ...state }));
  };
  const emitLog = (line: string, stream = 'stdout') => {
    const entry: LogLine = { line, stream, time: Date.now() };
    logs = [...logs.slice(-500), entry];
    listeners.log.forEach((cb) => cb(entry));
  };
  const emitProgress = (task: TaskProgress) => listeners.progress.forEach((cb) => cb(task));

  async function simulateProgress(
    kind: TaskProgress['kind'],
    steps: Array<[string, number]>,
    extra: Partial<TaskProgress> = {},
    onStep?: (step: [string, number]) => void,
  ) {
    const taskId = `${kind}_${Date.now()}`;
    for (const step of steps) {
      const [message, progress] = step;
      emitProgress({ taskId, kind, phase: 'working', message, progress, ...extra });
      onStep?.(step);
      await sleep(140 + Math.random() * 90);
    }
    const last = steps[steps.length - 1];
    emitProgress({
      taskId,
      kind,
      phase: 'done',
      message: last[0],
      progress: 100,
      done: true,
      ...extra,
    });
  }

  function makeProfileId() {
    return `p_${Math.random().toString(36).slice(2, 9)}`;
  }

  const bridge: BritonBridge = {
    app: {
      async bootstrap() {
        await sleep(350);
        return {
          config: structuredClone(config),
          manifest,
          manifestError: null,
          javaList,
          javaError: null,
          launchState: { ...launchState },
          logs: [...logs],
          paths,
          appInfo: { version: '2.0.0', platform: 'win32', arch: 'x64', isPackaged: false },
        };
      },
      async manifest() {
        return manifest;
      },
      async java() {
        return javaList;
      },
      async paths() {
        return paths;
      },
      async openPath(targetPath) {
        return { ok: true, path: targetPath || paths.gameDir };
      },
      async pickFolder() {
        return null;
      },
      async pickFile() {
        return null;
      },
      async openExternal() {
        return { ok: true };
      },
    },
    window: {
      async action() {
        return { ok: true };
      },
      onMaximized() {
        return () => {};
      },
    },
    config: {
      async update(patch) {
        const prevGameDir = config.settings.gameDir;
        config = {
          ...config,
          microsoftClientId: patch.microsoftClientId !== undefined ? patch.microsoftClientId : config.microsoftClientId,
          settings: {
            ...config.settings,
            ...patch,
            ramMb: patch.ramMb !== undefined ? Math.max(1024, Math.min(16384, Math.round(patch.ramMb / 512) * 512)) : config.settings.ramMb,
          },
        };
        if (patch.gameDir !== undefined && patch.gameDir !== prevGameDir) {
          // Web preview: keep the mocked profiles visible.
          config.settings.gameDir = patch.gameDir;
        }
        emitConfig();
        return structuredClone(config);
      },
    },
    accounts: {
      async addOffline(name) {
        const nick = name.trim();
        if (!/^[A-Za-z0-9_]{3,16}$/.test(nick)) {
          throw new Error('Никнейм должен содержать 3–16 символов: латинские буквы, цифры и «_».');
        }
        let account = config.accounts.find((a) => a.type === 'offline' && a.name.toLowerCase() === nick.toLowerCase());
        let existed = Boolean(account);
        if (!account) {
          account = { id: `acc_${Math.random().toString(36).slice(2, 8)}`, type: 'offline', name: nick, uuid: uuidFromName(nick), createdAt: Date.now() };
          config.accounts = [...config.accounts, account];
        }
        config.selectedAccountId = account.id;
        emitConfig();
        return { account: { ...account }, existed, config: structuredClone(config) };
      },
      async select(id) {
        if (!config.accounts.some((a) => a.id === id)) throw new Error('Аккаунт не найден');
        config.selectedAccountId = id;
        emitConfig();
        return structuredClone(config);
      },
      async remove(id) {
        if (config.accounts.length <= 1) throw new Error('Нельзя удалить единственный аккаунт');
        config.accounts = config.accounts.filter((a) => a.id !== id);
        if (config.selectedAccountId === id) config.selectedAccountId = config.accounts[0].id;
        emitConfig();
        return structuredClone(config);
      },
    },
    auth: {
      async msStart() {
        await sleep(300);
        return {
          sessionId: 'mock_session',
          userCode: 'BRTN-2026',
          verificationUri: 'https://www.microsoft.com/link',
          expiresIn: 900,
          interval: 5,
          message: 'Введите код на сайте Microsoft.',
        };
      },
      async msWait() {
        await sleep(1800);
        throw new Error('В веб-предпросмотре вход Microsoft недоступен. Запустите приложение BritonLauncher.');
      },
      async msCancel() {
        return { ok: true };
      },
    },
    versions: {
      async fabricLoaders(mcVersion) {
        await sleep(250);
        if (!fabricLoaderCache[mcVersion]) {
          fabricLoaderCache[mcVersion] = [
            { version: '0.20.1', stable: true, mcVersion },
            { version: '0.19.2', stable: true, mcVersion },
            { version: '0.18.4', stable: true, mcVersion },
            { version: '0.17.3-beta.2', stable: false, mcVersion },
          ];
        }
        return fabricLoaderCache[mcVersion];
      },
      async install(target) {
        const loaderVersion = target.loader === 'fabric' ? target.loaderVersion || '0.20.1' : '';
        const versionId = target.loader === 'fabric' ? `fabric-loader-${loaderVersion}-${target.mcVersion}` : target.mcVersion;
        await simulateProgress('install', [
          ['Получение данных версии…', 4],
          ['Загрузка клиента Minecraft…', 12],
          ['Загрузка библиотек…', 38],
          ['Загрузка ресурсов…', 72],
          ['Завершение установки…', 100],
        ], { mcVersion: target.mcVersion, loader: target.loader, loaderVersion });
        let profile = config.profiles.find((p) => p.versionId === versionId);
        if (!profile) {
          profile = {
            id: makeProfileId(),
            name: target.profileName?.trim() || (target.loader === 'fabric' ? `Fabric ${target.mcVersion}` : `Minecraft ${target.mcVersion}`),
            mcVersion: target.mcVersion,
            loader: target.loader,
            loaderVersion,
            versionId,
            createdAt: Date.now(),
            lastPlayed: 0,
            installed: true,
          };
          config.profiles = [...config.profiles, profile];
        } else if (target.profileName?.trim()) {
          profile.name = target.profileName.trim();
        }
        profile.installed = true;
        config.selectedProfileId = profile.id;
        emitConfig();
        return {
          profile: { ...profile, installed: true },
          result: { versionId, mcVersion: target.mcVersion, loader: target.loader, loaderVersion, name: profile.name },
          config: structuredClone(config),
        };
      },
    },
    profiles: {
      async select(id) {
        if (!config.profiles.some((p) => p.id === id)) throw new Error('Сборка не найдена');
        config.selectedProfileId = id;
        emitConfig();
        return structuredClone(config);
      },
      async rename(id, name) {
        const p = config.profiles.find((x) => x.id === id);
        if (!p) throw new Error('Сборка не найдена');
        p.name = name.trim().slice(0, 40) || p.name;
        emitConfig();
        return structuredClone(config);
      },
      async delete(id, deleteFiles) {
        const target = config.profiles.find((p) => p.id === id);
        config.profiles = config.profiles.filter((p) => p.id !== id);
        if (config.selectedProfileId === id) config.selectedProfileId = config.profiles[0]?.id || '';
        emitConfig();
        return { config: structuredClone(config), filesDeleted: Boolean(deleteFiles && target && target.loader === 'fabric') };
      },
    },
    launch: {
      async play(profileId) {
        if (launchState.status === 'running' || launchState.status === 'preparing') throw new Error('Minecraft уже запущен или запускается');
        const profile = config.profiles.find((p) => p.id === profileId);
        if (!profile) throw new Error('Сборка не найдена');
        logs = [];
        listeners.logCleared.forEach((cb) => cb());
        emitLaunch({ status: 'preparing', profileId, name: profile.name, startedAt: Date.now(), versionId: profile.versionId });
        emitLog(`[BritonLauncher] Запуск ${profile.name} (${profile.versionId})`, 'launcher');
        emitLog(`[BritonLauncher] Java 21 · Temurin · RAM ${config.settings.ramMb} МБ`, 'launcher');
        await simulateProgress('launch', [
          ['Проверка файлов игры…', 12],
          ['Проверка Java…', 34],
          ['Подготовка библиотек…', 58],
          ['Распаковка нативных библиотек…', 78],
          ['Запуск Minecraft…', 100],
        ], { profileId, name: profile.name });
        const pid = 4200 + Math.floor(Math.random() * 4000);
        emitLaunch({ status: 'running', profileId, name: profile.name, pid, startedAt: Date.now(), versionId: profile.versionId });
        profile.lastPlayed = Date.now();
        config.selectedProfileId = profileId;
        emitConfig();
        const lines = [
          '[main/INFO] Loading Fabric Loader 0.20.1',
          '[main/INFO] Java: OpenJDK 64-Bit Server VM 21.0.5+11, Temurin',
          '[Render thread/INFO] Setting user: Briton',
          '[Render thread/INFO] Backend library: LWJGL version 3.3.3',
          '[Render thread/INFO] Reloading ResourceManager: vanilla, fabric, BritonMenu',
          '[Render thread/INFO] Created: 1024x512x4 minecraft:textures/atlas/blocks.png',
          '[Render thread/INFO] Narrator library for x64 successfully loaded',
          '[Render thread/INFO] Sound engine started',
          '[Render thread/INFO] OpenAL initialized',
        ];
        for (const line of lines) {
          await sleep(160);
          emitLog(line, line.includes('WARN') ? 'stderr' : 'stdout');
        }
        return { pid, profileId };
      },
      async stop() {
        if (launchState.status !== 'running') return { ok: false };
        const prev = launchState;
        emitLog('[BritonLauncher] Остановка игры…', 'launcher');
        await sleep(350);
        emitLog('[BritonLauncher] Процесс завершён (код 0)', 'launcher');
        emitLaunch({ status: 'exited', exitCode: 0, stopped: true, profileId: prev.profileId, name: prev.name, finishedAt: Date.now() });
        return { ok: true };
      },
      async logs() {
        return [...logs];
      },
    },
    mods: {
      async search(params: ModSearchParams) {
        const loader = params.loader || 'fabric';
        const mcVersion = params.mcVersion || '1.21.11';
        const index = params.sort || 'downloads';
        const facets = [['project_type:mod'], [`categories:${loader}`], [`versions:${mcVersion}`]];
        const url = new URL('https://api.modrinth.com/v2/search');
        url.searchParams.set('query', (params.query || '').trim());
        url.searchParams.set('facets', JSON.stringify(facets));
        url.searchParams.set('index', index === 'relevance' && !params.query ? 'downloads' : index);
        url.searchParams.set('limit', String(params.limit || 24));
        url.searchParams.set('offset', String(params.offset || 0));
        try {
          const res = await fetch(url.toString());
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const data = await res.json();
          return {
            hits: (data.hits || []).map((h: Record<string, unknown>) => ({
              project_id: h.project_id,
              slug: h.slug,
              title: h.title,
              description: h.description,
              icon_url: h.icon_url || '',
              downloads: h.downloads || 0,
              follows: h.follows || 0,
              author: h.author || '',
              categories: h.categories || [],
              versions: h.versions || [],
              project_type: h.project_type || 'mod',
            })),
            total_hits: data.total_hits || 0,
            offset: data.offset || 0,
            limit: data.limit || 24,
          };
        } catch {
          const q = (params.query || '').toLowerCase().trim();
          const hits = fallbackMods.filter((m) => !q || m.title.toLowerCase().includes(q) || m.description.toLowerCase().includes(q) || m.slug.includes(q));
          return { hits, total_hits: hits.length, offset: 0, limit: 24 };
        }
      },
      async install({ projectId }) {
        const taskId = `mods_${Date.now()}`;
        emitProgress({ taskId, kind: 'mods', phase: 'resolve', message: 'Поиск совместимой версии…', progress: 25, projectId });
        await sleep(450);
        emitProgress({ taskId, kind: 'mods', phase: 'download', message: 'Загрузка мода…', progress: 75, projectId });
        await sleep(750);
        const found = fallbackMods.find((m) => m.project_id === projectId);
        const title = found?.title || 'Minecraft Mod';
        const slug = found?.slug || 'mod';
        const filename = `${slug}-fabric-1.0.0+mc1.21.11.jar`;
        const meta = {
          projectId,
          slug,
          title,
          iconUrl: found?.icon_url || '',
          versionNumber: '1.0.0+mc1.21.11',
        };
        config.modMeta[filename] = { ...meta, installedAt: Date.now() };
        installedMods = [
          { filename, enabled: true, size: 900_000 + Math.floor(Math.random() * 500_000), mtimeMs: Date.now(), ...meta },
          ...installedMods.filter((m) => m.filename !== filename),
        ];
        emitProgress({ taskId, kind: 'mods', phase: 'done', message: `Установлено: ${title}`, progress: 100, done: true, projectId });
        emitConfig();
        return {
          installed: [{ ...meta, filename }],
          warnings: [],
          config: structuredClone(config),
        };
      },
      async list() {
        return [...installedMods];
      },
      async toggle(filename, enabled) {
        installedMods = installedMods.map((m) => (m.filename === filename ? { ...m, enabled } : m));
        return [...installedMods];
      },
      async remove(filename) {
        installedMods = installedMods.filter((m) => m.filename !== filename);
        delete config.modMeta[filename];
        return [...installedMods];
      },
      async openFolder() {
        return { ok: true, path: paths.modsDir };
      },
    },
    skins: {
      async fetch(nickname) {
        return { dataUrl: null, brand: nickname.toLowerCase() === 'briton' };
      },
    },
    events: {
      onConfig(cb) {
        listeners.config.add(cb);
        return () => listeners.config.delete(cb);
      },
      onProgress(cb) {
        listeners.progress.add(cb);
        return () => listeners.progress.delete(cb);
      },
      onLaunchState(cb) {
        listeners.launch.add(cb);
        return () => listeners.launch.delete(cb);
      },
      onLog(cb) {
        listeners.log.add(cb);
        return () => listeners.log.delete(cb);
      },
      onLogCleared(cb) {
        listeners.logCleared.add(cb);
        return () => listeners.logCleared.delete(cb);
      },
    },
    isElectron: false,
  };

  // Keep references alive for dev HMR cleanup if needed.
  void timers;
  void (null as unknown as Account);
  void (null as unknown as Profile);

  return bridge;
}
