import type {
  Account,
  AppConfig,
  BritonBridge,
  BuildExportResponse,
  BuildFile,
  BuildImportOptions,
  BuildInfo,
  BuildKind,
  BuildPacks,
  BuildRecord,
  BuildUpdatePatch,
  FabricLoader,
  InstalledMod,
  InstalledResourcePack,
  JavaInfo,
  LaunchState,
  LicenseInfo,
  LogLine,
  ModHit,
  ModSearchParams,
  Paths,
  Profile,
  ResourcePackScope,
  ResourcePackSearchParams,
  ResourcePackTarget,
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
  resourcepacksDir: 'C:\\Users\\kubik\\AppData\\Roaming\\BritonLauncher\\game\\resourcepacks',
  buildsDir: 'C:\\Users\\kubik\\AppData\\Roaming\\BritonLauncher\\game\\builds',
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

const mockBuilds: BuildRecord[] = [
  {
    id: 'b_hmi',
    name: 'FreshVanilla HMIEdition',
    kind: 'modpack',
    format: 'mrpack',
    sourceName: 'FreshVanilla HMIEdition 3.0.0.mrpack',
    version: '3.0.0',
    description: 'Атмосферная RP-сборка: ресурс-паки, шейдеры и оптимизация для Fabric.',
    author: 'FreshVanilla',
    mcVersion: '1.21.11',
    loader: 'fabric',
    loaderVersion: '0.18.4',
    profileId: 'p_hmi',
    createdAt: now - 9 * DAY,
    updatedAt: now - 9 * DAY,
  },
  {
    id: 'b_pvp',
    name: 'Crystal PvP RP',
    kind: 'rp',
    format: 'mrpak',
    sourceName: 'Crystal PvP RP.mrpak',
    version: '1.2.0',
    description: 'Ресурс-пак для PvP: чистый прицел, низкая трава и яркие кристаллы.',
    author: 'Briton',
    mcVersion: '1.21.11',
    loader: 'vanilla',
    loaderVersion: '',
    profileId: 'p_pvp',
    createdAt: now - 3 * DAY,
    updatedAt: now - 3 * DAY,
  },
  {
    id: 'b_opt',
    name: 'Fabric Optimization',
    kind: 'modpack',
    format: 'zip',
    sourceName: 'Fabric Optimization.zip',
    version: '1.0',
    description: 'Модпак оптимизации и шейдеров для слабых ПК.',
    author: '',
    mcVersion: '1.21.11',
    loader: 'fabric',
    loaderVersion: '0.18.4',
    profileId: 'p_opt',
    createdAt: now - 5 * DAY,
    updatedAt: now - 5 * DAY,
  },
];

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
      {
        id: 'p_hmi',
        name: 'FreshVanilla HMIEdition',
        mcVersion: '1.21.11',
        loader: 'fabric',
        loaderVersion: '0.18.4',
        versionId: 'fabric-loader-0.18.4-1.21.11',
        createdAt: now - 9 * DAY,
        lastPlayed: now - 5 * 3600_000,
        installed: true,
        buildId: 'b_hmi',
      },
      {
        id: 'p_pvp',
        name: 'Crystal PvP RP',
        mcVersion: '1.21.11',
        loader: 'vanilla',
        loaderVersion: '',
        versionId: '1.21.11',
        createdAt: now - 3 * DAY,
        lastPlayed: 0,
        installed: true,
        buildId: 'b_pvp',
      },
      {
        id: 'p_opt',
        name: 'Fabric Optimization',
        mcVersion: '1.21.11',
        loader: 'fabric',
        loaderVersion: '0.18.4',
        versionId: 'fabric-loader-0.18.4-1.21.11',
        createdAt: now - 5 * DAY,
        lastPlayed: 0,
        installed: false,
        buildId: 'b_opt',
      },
    ],
    selectedProfileId: 'p_fabric',
    builds: mockBuilds.map((b) => ({ ...b })),
    settings: { ...defaultSettings },
    microsoftClientId: '',
    modMeta: {},
    resourcePackMeta: {},
  };
}

function makeMockPacks(seed: string): BuildPacks {
  const rps: BuildFile[] = [
    { filename: 'FreshAnimations_v1.10.4.zip', enabled: true, size: 8_400_000 },
    { filename: 'Recolourful Containers DARK 3.1.zip', enabled: true, size: 2_100_000 },
    { filename: 'Crystal Water.zip', enabled: seed !== 'b_pvp', size: 1_350_000 },
  ];
  const shaders: BuildFile[] = [
    { filename: 'Tricked Shader.zip', enabled: true, size: 12_700_000 },
    { filename: 'ComplementaryReimagined.zip.disabled', enabled: false, size: 9_800_000 },
  ];
  const mods: BuildFile[] =
    seed === 'b_opt' || seed === 'b_hmi'
      ? [
          { filename: 'sodium-fabric-0.7.2+mc1.21.11.jar', enabled: true, size: 1_040_000 },
          { filename: 'iris-fabric-1.10.4+mc1.21.11.jar', enabled: true, size: 1_870_000 },
          { filename: 'lithium-fabric-0.15.3+mc1.21.11.jar', enabled: true, size: 680_000 },
          { filename: 'fabric-api-0.135.0+1.21.11.jar', enabled: true, size: 2_150_000 },
        ]
      : [];
  const configs: BuildFile[] = [
    { filename: 'iris.properties', enabled: true, size: 620 },
    { filename: 'sodium-options.json', enabled: true, size: 1_240 },
  ];
  return { resourcepacks: rps, shaderpacks: shaders, mods, configs };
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

const fallbackResourcePacks: ModHit[] = [
  {
    project_id: '50dA9Sha',
    slug: 'fresh-animations',
    title: 'Fresh Animations',
    description:
      'Живые анимации мобов в ванильном стиле: моргание, повороты головы, плавные движения и детализированные модели.',
    icon_url: '',
    downloads: 42_800_000,
    follows: 21_400,
    author: 'FreshLX',
    categories: ['16x', 'entities', 'models', 'realistic', 'tweaks', 'vanilla-like'],
    versions: ['1.21.11', '1.21.10', '1.21.9', '1.21.8', '1.21.4', '1.20.6', '1.20.1', '1.19.4'],
    project_type: 'resourcepack',
  },
  {
    project_id: 'BareBones',
    slug: 'bare-bones',
    title: 'Bare Bones',
    description:
      'Чистые ванильные текстуры без лишних деталей — минималистичный стиль для PvP и слабых ПК.',
    icon_url: '',
    downloads: 18_600_000,
    follows: 9_100,
    author: 'Bare Bones Team',
    categories: ['16x', 'blocks', 'items', 'simplistic', 'vanilla-like'],
    versions: ['1.21.11', '1.21.10', '1.21.8', '1.21.4', '1.20.6', '1.20.1', '1.19.4', '1.16.5', '1.8.9'],
    project_type: 'resourcepack',
  },
  {
    project_id: 'Faithful32',
    slug: 'faithful-32x',
    title: 'Faithful 32x',
    description:
      'Классические текстуры Minecraft в двойном разрешении 32×32 с сохранением ванильного стиля.',
    icon_url: '',
    downloads: 96_000_000,
    follows: 31_200,
    author: 'Faithful Team',
    categories: ['32x', 'blocks', 'environment', 'items', 'realistic', 'vanilla-like'],
    versions: ['1.21.11', '1.21.10', '1.21.9', '1.21.8', '1.21.4', '1.20.6', '1.20.1', '1.19.4', '1.16.5', '1.8.9'],
    project_type: 'resourcepack',
  },
  {
    project_id: 'StayTrue1',
    slug: 'stay-true',
    title: 'Stay True',
    description:
      'Ванильные текстуры с мягкими деталями и тёплой палитрой — ретро-атмосфера без потери узнаваемости.',
    icon_url: '',
    downloads: 14_200_000,
    follows: 7_400,
    author: 'Stay True Team',
    categories: ['16x', 'blocks', 'environment', 'realistic', 'vanilla-like'],
    versions: ['1.21.11', '1.21.8', '1.21.4', '1.20.6', '1.20.1', '1.19.4'],
    project_type: 'resourcepack',
  },
  {
    project_id: 'LowOnFire',
    slug: 'low-on-fire',
    title: 'Low On Fire',
    description:
      'Делает пламя и огонь ниже, чтобы они не закрывали обзор в бою и при добыче ресурсов.',
    icon_url: '',
    downloads: 22_400_000,
    follows: 12_800,
    author: 'LowOnFire',
    categories: ['16x', 'combat', 'tweaks', 'utility'],
    versions: ['1.21.11', '1.21.10', '1.21.8', '1.21.4', '1.20.6', '1.20.1', '1.8.9'],
    project_type: 'resourcepack',
  },
  {
    project_id: 'BetterLeave',
    slug: 'better-leaves',
    title: "Motschen's Better Leaves",
    description:
      'Пышная и объёмная листва для деревьев с аккуратными дополнительными слоями без потери FPS.',
    icon_url: '',
    downloads: 15_800_000,
    follows: 8_900,
    author: 'Motschen',
    categories: ['16x', 'environment', 'realistic', 'tweaks', 'vanilla-like'],
    versions: ['1.21.11', '1.21.10', '1.21.8', '1.21.4', '1.20.6', '1.20.1', '1.19.4'],
    project_type: 'resourcepack',
  },
  {
    project_id: 'GuiRevision',
    slug: 'gui-revision',
    title: 'GUI Revision',
    description: 'Современный тёмный интерфейс: переработанные меню, инвентарь, HUD и экран паузы.',
    icon_url: '',
    downloads: 6_200_000,
    follows: 3_400,
    author: 'xK0RE',
    categories: ['16x', 'gui', 'themed'],
    versions: ['1.21.11', '1.21.8', '1.21.4', '1.20.6', '1.20.1'],
    project_type: 'resourcepack',
  },
  {
    project_id: 'RoundHotbar',
    slug: 'rounded-hotbar',
    title: 'Rounded Hotbar',
    description: 'Скруглённая панель быстрого доступа, аккуратные полоски здоровья и более чистый HUD.',
    icon_url: '',
    downloads: 2_800_000,
    follows: 2_100,
    author: 'Vexel',
    categories: ['16x', 'gui', 'tweaks', 'utility'],
    versions: ['1.21.11', '1.21.10', '1.21.8', '1.21.4', '1.20.6', '1.20.1'],
    project_type: 'resourcepack',
  },
  {
    project_id: 'CCpack01',
    slug: 'colorful-containers',
    title: 'Colorful Containers',
    description:
      'Яркие и легко различимые сундуки, бочки, печки и шалкеры — порядок в хранилище становится проще.',
    icon_url: '',
    downloads: 3_900_000,
    follows: 2_600,
    author: 'Colorful Team',
    categories: ['16x', 'blocks', 'decoration', 'gui'],
    versions: ['1.21.11', '1.21.8', '1.21.4', '1.20.6', '1.20.1'],
    project_type: 'resourcepack',
  },
  {
    project_id: 'FreshAnim2',
    slug: 'fresh-animations-extensions',
    title: 'Fresh Animations: Extensions',
    description:
      'Дополнительные анимации и детали для мобов, которые раскрывают Fresh Animations ещё сильнее.',
    icon_url: '',
    downloads: 7_800_000,
    follows: 5_200,
    author: 'FreshLX',
    categories: ['16x', 'entities', 'models', 'themed', 'tweaks', 'vanilla-like'],
    versions: ['1.21.11', '1.21.10', '1.21.8', '1.21.4', '1.20.6', '1.20.1'],
    project_type: 'resourcepack',
  },
  {
    project_id: 'BetterEnch',
    slug: 'even-better-enchants',
    title: 'Even Better Enchants',
    description:
      'Уникальные текстуры и блики для зачарованных предметов: проще понять, какой меч или броня у соперника.',
    icon_url: '',
    downloads: 5_100_000,
    follows: 4_000,
    author: 'PvP Studio',
    categories: ['16x', 'items', 'models', 'themed', 'tweaks'],
    versions: ['1.21.11', '1.21.8', '1.21.4', '1.20.6', '1.20.1'],
    project_type: 'resourcepack',
  },
  {
    project_id: 'MandalaGui',
    slug: 'mandalas-gui-dark',
    title: "Mandala's GUI – Dark Mode",
    description:
      'Минималистичный тёмный интерфейс с мягкими акцентами и переработанными окнами инвентаря.',
    icon_url: '',
    downloads: 4_200_000,
    follows: 3_100,
    author: 'Mandala',
    categories: ['16x', 'gui', 'themed'],
    versions: ['1.21.11', '1.21.10', '1.21.8', '1.21.4', '1.20.6', '1.20.1'],
    project_type: 'resourcepack',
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

function packBaseName(filename: string): string {
  return filename.replace(/\.disabled$/i, '');
}

function inferMockPackMeta(filename: string): {
  projectId: string;
  slug: string;
  title: string;
  iconUrl: string;
  versionNumber: string;
} {
  const base = packBaseName(filename).toLowerCase();
  if (base.includes('freshanimations')) {
    return {
      projectId: '50dA9Sha',
      slug: 'fresh-animations',
      title: 'Fresh Animations',
      iconUrl: '',
      versionNumber: /v([\d.]+)/i.exec(base)?.[1] || '1.10.4',
    };
  }
  if (base.includes('recolourful') || base.includes('colorful containers')) {
    return {
      projectId: 'CCpack01',
      slug: 'colorful-containers',
      title: 'Colorful Containers',
      iconUrl: '',
      versionNumber: '3.1',
    };
  }
  if (base.includes('barebones')) {
    return {
      projectId: 'BareBones',
      slug: 'bare-bones',
      title: 'Bare Bones',
      iconUrl: '',
      versionNumber: '1.14',
    };
  }
  return { projectId: '', slug: '', title: '', iconUrl: '', versionNumber: '' };
}

const mockSharedPacks: InstalledResourcePack[] = [
  {
    filename: 'FreshAnimations_v1.10.4.zip',
    enabled: true,
    size: 8_400_000,
    mtimeMs: now - 6 * DAY,
    isDirectory: false,
    ...inferMockPackMeta('FreshAnimations_v1.10.4.zip'),
  },
  {
    filename: 'BareBones_v1.14.zip',
    enabled: true,
    size: 3_200_000,
    mtimeMs: now - 4 * DAY,
    isDirectory: false,
    ...inferMockPackMeta('BareBones_v1.14.zip'),
  },
  {
    filename: 'OldPvP_Pack.zip',
    enabled: false,
    size: 1_250_000,
    mtimeMs: now - 9 * DAY,
    isDirectory: false,
    projectId: '',
    slug: '',
    title: 'Old PvP Pack',
    iconUrl: '',
    versionNumber: '1.0',
  },
];

function sortMockPacks(a: InstalledResourcePack, b: InstalledResourcePack): number {
  return (
    (b.mtimeMs || 0) - (a.mtimeMs || 0) ||
    a.filename.localeCompare(b.filename, 'ru', { numeric: true, sensitivity: 'base' }) ||
    a.filename.localeCompare(b.filename)
  );
}

export function createMockBridge(): BritonBridge {
  let config = makeInitialConfig();
  let licenseInfo: LicenseInfo = { active: false, keyId: '', issuedAt: 0, error: null };
  let sharedPacks: InstalledResourcePack[] = mockSharedPacks.map((pack) => ({ ...pack }));
  let launchState: LaunchState = { status: 'idle' };
  let logs: LogLine[] = [];
  let installedMods = [...mockInstalledMods];
  let fabricLoaderCache: Record<string, FabricLoader[]> = {};
  const timers: number[] = [];
  const buildState: Record<string, { packs: BuildPacks; sizeBytes: number; hasOptions: boolean; exists: boolean }> = {
    b_hmi: { packs: makeMockPacks('b_hmi'), sizeBytes: 1_580_000_000, hasOptions: true, exists: true },
    b_pvp: { packs: makeMockPacks('b_pvp'), sizeBytes: 18_400_000, hasOptions: true, exists: true },
    b_opt: { packs: makeMockPacks('b_opt'), sizeBytes: 42_800_000, hasOptions: false, exists: true },
  };

  // Seed pack metadata for build folders and the shared resourcepacks folder.
  for (const [buildId, state] of Object.entries(buildState)) {
    const record = config.builds.find((b) => b.id === buildId);
    for (const file of state.packs.resourcepacks) {
      const base = packBaseName(file.filename);
      const meta = inferMockPackMeta(base);
      if (!meta.projectId) continue;
      config.resourcePackMeta[`build:${buildId}:${base}`] = {
        ...meta,
        installedAt: (record?.updatedAt || now) - 2 * DAY,
      };
    }
  }
  for (const pack of sharedPacks) {
    config.resourcePackMeta[`shared:${pack.filename}`] = {
      projectId: pack.projectId,
      slug: pack.slug,
      title: pack.title,
      iconUrl: pack.iconUrl,
      versionNumber: pack.versionNumber,
      installedAt: pack.mtimeMs,
    };
  }

  function buildInfo(record: BuildRecord): BuildInfo {
    const state =
      buildState[record.id] ?? {
        packs: { resourcepacks: [], shaderpacks: [], mods: [], configs: [] },
        sizeBytes: 0,
        hasOptions: false,
        exists: false,
      };
    const profile = config.profiles.find((p) => p.buildId === record.id || p.id === record.profileId);
    return {
      ...record,
      gameDir: `${paths.buildsDir}\\${record.id}`,
      exists: state.exists,
      installed: Boolean(state.exists && profile?.installed),
      sizeBytes: state.sizeBytes,
      hasOptions: state.hasOptions,
      packs: structuredClone(state.packs),
    };
  }

  function predictedVersionId(mcVersion: string, loader: string, loaderVersion: string) {
    return loader === 'fabric'
      ? `fabric-loader-${loaderVersion || mcVersion}-${mcVersion}`
      : mcVersion;
  }

  const listeners = {
    config: new Set<(c: AppConfig) => void>(),
    license: new Set<(l: LicenseInfo) => void>(),
    progress: new Set<(t: TaskProgress) => void>(),
    launch: new Set<(s: LaunchState) => void>(),
    log: new Set<(l: LogLine) => void>(),
    logCleared: new Set<() => void>(),
  };

  const emitConfig = () => listeners.config.forEach((cb) => cb(structuredClone(config)));
  const emitLicense = () => listeners.license.forEach((cb) => cb({ ...licenseInfo }));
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

  function resolveMockTarget(rawTarget?: ResourcePackTarget) {
    const target =
      rawTarget && rawTarget.scope === 'shared'
        ? { scope: 'shared' as ResourcePackScope, buildId: '' }
        : { scope: 'build' as ResourcePackScope, buildId: rawTarget?.buildId || '' };
    if (target.scope === 'shared') {
      return {
        scope: 'shared' as ResourcePackScope,
        buildId: '',
        buildName: 'Общая папка resourcepacks',
        dirPath: paths.resourcepacksDir,
      };
    }
    if (!target.buildId) throw new Error('Не выбрана RP-сборка для установки');
    const record = config.builds.find((b) => b.id === target.buildId);
    if (!record) throw new Error('Сборка не найдена');
    const state = buildState[record.id];
    if (!state || !state.exists) throw new Error('Папка сборки не найдена на диске');
    return {
      scope: 'build' as ResourcePackScope,
      buildId: record.id,
      buildName: record.name,
      dirPath: `${paths.buildsDir}\\${record.id}\\resourcepacks`,
    };
  }

  function listMockPacks(rawTarget?: ResourcePackTarget): InstalledResourcePack[] {
    const resolved = resolveMockTarget(rawTarget);
    if (resolved.scope === 'shared') {
      return sharedPacks.map((pack) => ({ ...pack })).sort(sortMockPacks);
    }
    const record = config.builds.find((b) => b.id === resolved.buildId);
    const state = buildState[resolved.buildId];
    if (!record || !state) return [];
    const items = state.packs.resourcepacks.map((file, index) => {
      const base = packBaseName(file.filename);
      const meta = config.resourcePackMeta[`build:${resolved.buildId}:${base}`] || {};
      const inferred = inferMockPackMeta(base);
      const pick = (key: string, fallback: string) =>
        typeof meta[key as keyof typeof meta] === 'string' && String(meta[key as keyof typeof meta]) ? String(meta[key as keyof typeof meta]) : fallback;
      return {
        filename: base,
        enabled: file.enabled,
        size: file.size || 0,
        mtimeMs: (record.updatedAt || record.createdAt || now) - index * 1000,
        isDirectory: false,
        title: pick('title', inferred.title),
        projectId: pick('projectId', inferred.projectId),
        slug: pick('slug', inferred.slug),
        iconUrl: pick('iconUrl', ''),
        versionNumber: pick('versionNumber', inferred.versionNumber),
      };
    });
    return items.sort(sortMockPacks);
  }

  function mockPackFilename(found: ModHit | undefined, projectId: string): string {
    if (projectId === '50dA9Sha') return 'FreshAnimations_v1.11.2_1.20+.zip';
    const stem = found?.title || found?.slug || projectId;
    const clean = stem.replace(/[^A-Za-z0-9]+/g, '').slice(0, 48) || 'resourcepack';
    return `${clean}-v1.0.0.zip`;
  }

  const bridge: BritonBridge = {
    app: {
      async bootstrap() {
        await sleep(350);
        return {
          config: structuredClone(config),
          license: { ...licenseInfo },
          manifest,
          manifestError: null,
          javaList,
          javaError: null,
          launchState: { ...launchState },
          logs: [...logs],
          paths,
          appInfo: {
            version: '2.2.0',
            platform: 'win32',
            arch: 'x64',
            isPackaged: false,
            edition: licenseInfo.active ? 'premium' : 'standard',
          },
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
      async pickFile(options) {
        const exts = (options?.filters ?? []).flatMap((f) => f.extensions.map((e) => e.toLowerCase()));
        if (exts.includes('mrpak') || exts.includes('mrpack') || exts.includes('zip')) {
          return 'C:\\Users\\kubik\\Downloads\\FreshVanilla HMIEdition 3.0.0.mrpack';
        }
        return null;
      },
      async copyText(text) {
        if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(text);
          return { ok: true };
        }
        throw new Error('Буфер обмена недоступен');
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
        if (patch.accent === 'premium' && !licenseInfo.active) {
          throw new Error(
            'Тема «Чёрное золото» доступна только в BritonLauncher Premium. Активируйте лицензионный ключ в настройках.',
          );
        }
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
    license: {
      async status() {
        return { ...licenseInfo };
      },
      async activate(rawKey) {
        let key = String(rawKey || '').replace(/\s+/g, '');
        if (!key) throw new Error('Введите лицензионный ключ.');
        const ownedCandidate = /^owned-/i.test(key) || /-kosmosbot$/i.test(key);
        if (ownedCandidate) {
          key = key.replace(/^owned-/i, 'owned-').replace(/-kosmosbot$/i, '-kosmosbot');
        } else {
          key = key.replace(/^briton-/i, 'BRITON-');
        }
        const isBriton = /^BRITON-[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(key);
        const isOwned = /^owned-.{6,64}-kosmosbot$/.test(key);
        if (!ownedCandidate && !isBriton) {
          throw new Error('Неверный формат ключа. Ключ должен быть формата BRITON-… или owned-…-kosmosbot.');
        }
        if (ownedCandidate && !isOwned) {
          throw new Error('Неверный формат ключа. Ключ должен быть формата BRITON-… или owned-…-kosmosbot.');
        }
        await sleep(260);
        // Web preview only: the real Electron build verifies the Ed25519 signature
        // and checks owned-…-kosmosbot keys against the hash allowlist.
        licenseInfo = isOwned
          ? { active: true, keyId: 'OWNED-DEMO', issuedAt: 0, error: null }
          : { active: true, keyId: 'DEMO2026', issuedAt: Date.now(), error: null };
        if (config.settings.accent === 'ember') config.settings.accent = 'premium';
        emitLicense();
        emitConfig();
        return { config: structuredClone(config), license: { ...licenseInfo } };
      },
      async deactivate() {
        await sleep(200);
        licenseInfo = { active: false, keyId: '', issuedAt: 0, error: null };
        if (config.settings.accent === 'premium') config.settings.accent = 'ember';
        emitLicense();
        emitConfig();
        return { config: structuredClone(config), license: { ...licenseInfo } };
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
        const linked = p.buildId ? config.builds.find((b) => b.id === p.buildId || b.profileId === id) : null;
        if (linked) {
          linked.name = p.name;
          linked.updatedAt = Date.now();
        }
        emitConfig();
        return structuredClone(config);
      },
      async delete(id, deleteFiles) {
        const target = config.profiles.find((p) => p.id === id);
        const linked = target?.buildId ? config.builds.find((b) => b.id === target.buildId || b.profileId === id) : null;
        config.profiles = config.profiles.filter((p) => p.id !== id);
        if (linked) {
          config.builds = config.builds.filter((b) => b.id !== linked.id);
          if (deleteFiles) delete buildState[linked.id];
        }
        if (config.selectedProfileId === id) config.selectedProfileId = config.profiles[0]?.id || '';
        emitConfig();
        return {
          config: structuredClone(config),
          filesDeleted: Boolean(deleteFiles && (linked || (target && target.loader === 'fabric'))),
        };
      },
    },
    builds: {
      async list() {
        return config.builds
          .map((record) => buildInfo(record))
          .sort((a, b) => (b.updatedAt || b.createdAt) - (a.updatedAt || a.createdAt));
      },
      async import(filePath: string, options?: BuildImportOptions) {
        const fileName = filePath.split(/[\\/]/).pop() || 'build.zip';
        const extMatch = /\.(mrpak|mrpack|zip)$/i.exec(fileName);
        const format: BuildRecord['format'] = (extMatch?.[1]?.toLowerCase() as BuildRecord['format']) || 'zip';
        const stem = fileName.replace(/\.(mrpak|mrpack|zip)$/i, '').replace(/\s+\d+(?:\.\d+)*$/, '').trim() || 'Сборка';
        const name = (options?.name || stem).trim().slice(0, 80);
        const kind: BuildKind =
          format === 'mrpack'
            ? 'modpack'
            : options?.kind || (format === 'zip' && /optimi|мод/i.test(name) ? 'modpack' : 'rp');
        const loader = options?.loader || (kind === 'modpack' ? 'fabric' : 'vanilla');
        const loaderVersion = loader === 'fabric' ? options?.loaderVersion || '0.20.1' : '';
        const mcVersion = options?.mcVersion || '1.21.11';
        const taskId = `builds_${Date.now()}`;
        const extra = { fileName, label: fileName, format };
        emitProgress({ taskId, kind: 'builds', phase: 'inspect', message: 'Чтение архива…', progress: 4, ...extra });
        await sleep(450);
        emitProgress({ taskId, kind: 'builds', phase: 'resolve', message: 'Определение версии и загрузчика…', progress: 12, ...extra });
        await sleep(450);
        emitProgress({ taskId, kind: 'builds', phase: 'extract', message: 'Распаковка файлов сборки…', progress: 55, ...extra });
        await sleep(750);
        emitProgress({ taskId, kind: 'builds', phase: 'finalize', message: 'Настройка ресурс-паков и шейдеров…', progress: 90, ...extra });
        await sleep(350);
        const buildId = `b_${Math.random().toString(36).slice(2, 8)}`;
        const profileId = `p_${Math.random().toString(36).slice(2, 8)}`;
        const stamp = Date.now();
        const record: BuildRecord = {
          id: buildId,
          name,
          kind,
          format,
          sourceName: fileName,
          version: format === 'mrpack' ? '1.0.0' : '',
          description: kind === 'modpack' ? 'Импортированная сборка модов и ресурсов.' : 'Импортированная RP-сборка.',
          author: '',
          mcVersion,
          loader,
          loaderVersion,
          profileId,
          createdAt: stamp,
          updatedAt: stamp,
        };
        const profile: Profile = {
          id: profileId,
          name,
          mcVersion,
          loader,
          loaderVersion,
          versionId: predictedVersionId(mcVersion, loader, loaderVersion),
          createdAt: stamp,
          lastPlayed: 0,
          installed: false,
          buildId,
        };
        const packs = makeMockPacks(buildId);
        buildState[buildId] = {
          packs,
          sizeBytes: 68_000_000,
          hasOptions: true,
          exists: true,
        };
        config.builds = [...config.builds, record];
        config.profiles = [...config.profiles, profile];
        config.selectedProfileId = profileId;
        emitProgress({ taskId, kind: 'builds', phase: 'done', message: `Сборка «${name}» импортирована`, progress: 100, done: true, ...extra, buildId, buildName: name });
        emitConfig();
        const info = buildInfo(record);
        return {
          build: info,
          profile: { ...profile },
          config: structuredClone(config),
          warnings: [],
        };
      },
      async export(buildId, format): Promise<BuildExportResponse> {
        const record = config.builds.find((b) => b.id === buildId);
        if (!record) throw new Error('Сборка не найдена');
        const size = buildState[buildId]?.sizeBytes ?? 0;
        return {
          canceled: false,
          path: `C:\\Users\\kubik\\Downloads\\${record.name}.${format}`,
          bytes: Math.round(size * (format === 'mrpak' ? 0.72 : 0.7)),
          format,
        };
      },
      async toggle(buildId, category, filename, enabled) {
        const record = config.builds.find((b) => b.id === buildId);
        if (!record) throw new Error('Сборка не найдена');
        const state = buildState[buildId];
        if (!state) throw new Error('Файл сборки не найден');
        let found = false;
        state.packs[category] = state.packs[category].map((file) => {
          if (file.filename !== filename) return file;
          found = true;
          return { ...file, enabled };
        });
        if (!found) throw new Error('Файл сборки не найден');
        return buildInfo(record);
      },
      async update(buildId, patch: BuildUpdatePatch) {
        const record = config.builds.find((b) => b.id === buildId);
        if (!record) throw new Error('Сборка не найдена');
        const nextName = patch.name !== undefined ? patch.name.trim().slice(0, 80) : undefined;
        if (patch.name !== undefined && !nextName) throw new Error('Введите название сборки');
        if (nextName !== undefined) record.name = nextName;
        if (patch.description !== undefined) record.description = patch.description;
        if (patch.author !== undefined) record.author = patch.author;
        if (patch.version !== undefined) record.version = patch.version;
        if (patch.kind === 'rp' || patch.kind === 'modpack') record.kind = patch.kind;
        let baseChanged = false;
        if (patch.mcVersion !== undefined && patch.mcVersion.trim() && patch.mcVersion.trim() !== record.mcVersion) {
          record.mcVersion = patch.mcVersion.trim();
          baseChanged = true;
        }
        if (patch.loader !== undefined && patch.loader !== record.loader) {
          record.loader = patch.loader;
          if (patch.loader === 'vanilla') record.loaderVersion = '';
          baseChanged = true;
        }
        if (patch.loaderVersion !== undefined && record.loader === 'fabric' && patch.loaderVersion.trim() !== record.loaderVersion) {
          record.loaderVersion = patch.loaderVersion.trim();
          baseChanged = true;
        }
        if (record.loader === 'vanilla') record.loaderVersion = '';
        record.updatedAt = Date.now();
        const profile = config.profiles.find((p) => p.buildId === record.id || p.id === record.profileId);
        if (profile) {
          if (nextName !== undefined) profile.name = record.name;
          if (baseChanged) {
            profile.mcVersion = record.mcVersion;
            profile.loader = record.loader;
            profile.loaderVersion = record.loaderVersion;
            profile.versionId = predictedVersionId(record.mcVersion, record.loader, record.loaderVersion);
            profile.installed = false;
          }
          profile.buildId = record.id;
          record.profileId = profile.id;
        }
        emitConfig();
        return { build: buildInfo(record), config: structuredClone(config) };
      },
      async remove(buildId) {
        const record = config.builds.find((b) => b.id === buildId);
        if (!record) throw new Error('Сборка не найдена');
        const linkedIds = new Set(
          config.profiles.filter((p) => p.buildId === buildId || p.id === record.profileId).map((p) => p.id),
        );
        config.profiles = config.profiles.filter((p) => !linkedIds.has(p.id));
        config.builds = config.builds.filter((b) => b.id !== buildId);
        if (linkedIds.has(config.selectedProfileId)) config.selectedProfileId = config.profiles[0]?.id || '';
        delete buildState[buildId];
        emitConfig();
        return { config: structuredClone(config), removedFiles: true, buildId };
      },
      async openFolder(buildId) {
        const record = config.builds.find((b) => b.id === buildId);
        if (!record) throw new Error('Сборка не найдена');
        return { ok: true, path: `${paths.buildsDir}\\${buildId}` };
      },
    },
    launch: {
      async play(profileId) {
        if (launchState.status === 'running' || launchState.status === 'preparing') throw new Error('Minecraft уже запущен или запускается');
        const profile = config.profiles.find((p) => p.id === profileId);
        if (!profile) throw new Error('Сборка не найдена');
        logs = [];
        listeners.logCleared.forEach((cb) => cb());
        const linkedBuild = profile.buildId ? config.builds.find((b) => b.id === profile.buildId) : null;
        const cwd = linkedBuild ? `${paths.buildsDir}\\${linkedBuild.id}` : paths.gameDir;
        emitLaunch({ status: 'preparing', profileId, name: profile.name, startedAt: Date.now(), versionId: profile.versionId });
        emitLog(
          `[BritonLauncher] Запуск ${profile.name} (${profile.versionId})${linkedBuild ? ` · RP-сборка «${linkedBuild.name}»` : ''}`,
          'launcher',
        );
        emitLog(`[BritonLauncher] Java 21 · Temurin · RAM ${config.settings.ramMb} МБ · Директория: ${cwd}`, 'launcher');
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
        const activePacks = linkedBuild
          ? (buildState[linkedBuild.id]?.packs.resourcepacks ?? []).filter((f) => f.enabled).map((f) => `file/${f.filename}`)
          : [];
        const activeMods = linkedBuild
          ? (buildState[linkedBuild.id]?.packs.mods ?? []).filter((f) => f.enabled)
          : [];
        const lines = [
          ...(profile.loader === 'fabric' ? [`[main/INFO] Loading Fabric Loader ${profile.loaderVersion || '0.20.1'}`] : []),
          ...(activeMods.length > 0
            ? [`[main/INFO] Loading ${activeMods.length} mods:`, ...activeMods.map((m) => `\t- ${m.filename.replace(/\.jar$/i, '')}`)]
            : []),
          '[main/INFO] Java: OpenJDK 64-Bit Server VM 21.0.5+11, Temurin',
          '[Render thread/INFO] Setting user: Briton',
          '[Render thread/INFO] Backend library: LWJGL version 3.3.3',
          `[Render thread/INFO] Reloading ResourceManager: vanilla${profile.loader === 'fabric' ? ', fabric' : ''}${activePacks.length ? `, ${activePacks.join(', ')}` : ', BritonMenu'}`,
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
    resourcepacks: {
      async search(params: ResourcePackSearchParams) {
        const query = (params.query || '').trim();
        const mcVersion = (params.mcVersion || '').trim();
        const category = (params.category || '').trim().toLowerCase();
        const sort = params.sort || 'downloads';
        const limit = Math.max(1, Math.min(40, Number(params.limit) || 20));
        const offset = Math.max(0, Number(params.offset) || 0);
        const facets: string[][] = [['project_type:resourcepack']];
        if (mcVersion) facets.push([`versions:${mcVersion}`]);
        if (category) facets.push([`categories:${category}`]);
        try {
          const url = new URL('https://api.modrinth.com/v2/search');
          url.searchParams.set('query', query);
          url.searchParams.set('facets', JSON.stringify(facets));
          url.searchParams.set('index', sort === 'relevance' && !query ? 'downloads' : sort);
          url.searchParams.set('limit', String(limit));
          url.searchParams.set('offset', String(offset));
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
              project_type: h.project_type || 'resourcepack',
            })),
            total_hits: data.total_hits || 0,
            offset: data.offset || 0,
            limit: data.limit || limit,
          };
        } catch {
          const q = query.toLowerCase();
          let list = fallbackResourcePacks.filter((pack) => {
            if (q && !`${pack.title} ${pack.description} ${pack.slug} ${pack.author}`.toLowerCase().includes(q)) {
              return false;
            }
            if (mcVersion && !pack.versions.includes(mcVersion)) return false;
            if (category && !pack.categories.includes(category)) return false;
            return true;
          });
          if (sort === 'downloads') list = [...list].sort((a, b) => b.downloads - a.downloads);
          else if (sort === 'follows') list = [...list].sort((a, b) => b.follows - a.follows);
          else if (sort === 'newest' || sort === 'updated') list = [...list].reverse();
          return {
            hits: list.slice(offset, offset + limit),
            total_hits: list.length,
            offset,
            limit,
          };
        }
      },
      async install({
        projectId,
        mcVersion,
        target,
      }: {
        projectId: string;
        mcVersion: string;
        target: ResourcePackTarget;
      }) {
        const projectKey = String(projectId || '').trim();
        if (!projectKey) throw new Error('Не указан ресурс-пак');
        const versionTarget = String(mcVersion || '').trim();
        if (!versionTarget) throw new Error('Не указана версия Minecraft');
        const resolved = resolveMockTarget(target);
        const found = fallbackResourcePacks.find((pack) => pack.project_id === projectKey);
        if (found && !found.versions.includes(versionTarget)) {
          throw new Error(`Ресурс-пак «${found.title}» не имеет версии для Minecraft ${versionTarget}`);
        }
        const title = found?.title || projectKey;
        const slug = found?.slug || projectKey.toLowerCase();
        const filename = mockPackFilename(found, projectKey);
        const versionNumber = projectKey === '50dA9Sha' ? '1.11.2' : '1.0.0';
        const taskId = `resourcepacks_${Date.now()}`;
        const taskExtra: Partial<TaskProgress> = {
          projectId: projectKey,
          mcVersion: versionTarget,
          targetScope: resolved.scope,
          buildId: resolved.scope === 'build' ? resolved.buildId : '',
          buildName: resolved.scope === 'build' ? resolved.buildName : '',
        };
        emitProgress({
          taskId,
          kind: 'resourcepacks',
          phase: 'resolve',
          message: 'Поиск совместимой версии…',
          progress: 8,
          ...taskExtra,
        });
        await sleep(320);
        emitProgress({
          taskId,
          kind: 'resourcepacks',
          phase: 'download',
          message: `Загрузка «${title}» · 46%`,
          progress: 46,
          ...taskExtra,
        });
        await sleep(420);
        emitProgress({
          taskId,
          kind: 'resourcepacks',
          phase: 'download',
          message: `Загрузка «${title}» · 88%`,
          progress: 88,
          ...taskExtra,
        });
        await sleep(320);
        if (resolved.scope === 'build') {
          emitProgress({
            taskId,
            kind: 'resourcepacks',
            phase: 'finalize',
            message: 'Включение пака в options.txt…',
            progress: 96,
            ...taskExtra,
          });
          await sleep(220);
        }
        const meta = {
          projectId: projectKey,
          slug,
          title,
          iconUrl: found?.icon_url || '',
          versionNumber,
        };
        const stamp = Date.now();
        const size = projectKey === '50dA9Sha' ? 742_790 : 900_000 + Math.floor(Math.random() * 4_000_000);
        if (resolved.scope === 'shared') {
          sharedPacks = [
            { filename, enabled: true, size, mtimeMs: stamp, isDirectory: false, ...meta },
            ...sharedPacks.filter((pack) => pack.filename !== filename),
          ];
          config.resourcePackMeta[`shared:${filename}`] = { ...meta, installedAt: stamp };
        } else {
          const state = buildState[resolved.buildId];
          const record = config.builds.find((b) => b.id === resolved.buildId);
          if (!state || !record) throw new Error('Сборка не найдена');
          state.packs.resourcepacks = [
            { filename, enabled: true, size },
            ...state.packs.resourcepacks.filter((file) => packBaseName(file.filename) !== filename),
          ];
          state.hasOptions = true;
          record.updatedAt = stamp;
          config.resourcePackMeta[`build:${resolved.buildId}:${filename}`] = { ...meta, installedAt: stamp };
        }
        emitConfig();
        emitProgress({
          taskId,
          kind: 'resourcepacks',
          phase: 'done',
          message: `Установлено: ${title}`,
          progress: 100,
          done: true,
          ...taskExtra,
        });
        return {
          installed: {
            ...meta,
            filename,
            enabled: true,
            scope: resolved.scope,
            buildId: resolved.scope === 'build' ? resolved.buildId : '',
            buildName: resolved.scope === 'build' ? resolved.buildName : '',
          },
          warnings: [],
          config: structuredClone(config),
        };
      },
      async list(target: ResourcePackTarget) {
        return listMockPacks(target);
      },
      async toggle(target: ResourcePackTarget, filename: string, enabled: boolean) {
        const base = packBaseName(filename);
        const resolved = resolveMockTarget(target);
        if (resolved.scope === 'shared') {
          let found = false;
          sharedPacks = sharedPacks.map((pack) => {
            if (pack.filename !== base) return pack;
            found = true;
            return { ...pack, enabled };
          });
          if (!found) throw new Error('Ресурс-пак не найден');
          return listMockPacks(target);
        }
        const state = buildState[resolved.buildId];
        if (!state) throw new Error('Ресурс-пак не найден');
        let found = false;
        state.packs.resourcepacks = state.packs.resourcepacks.map((file) => {
          if (packBaseName(file.filename) !== base) return file;
          found = true;
          return { ...file, filename: enabled ? base : `${base}.disabled`, enabled };
        });
        if (!found) throw new Error('Ресурс-пак не найден');
        return listMockPacks(target);
      },
      async remove(target: ResourcePackTarget, filename: string) {
        const base = packBaseName(filename);
        const resolved = resolveMockTarget(target);
        const metaKey = resolved.scope === 'shared' ? `shared:${base}` : `build:${resolved.buildId}:${base}`;
        if (resolved.scope === 'shared') {
          const before = sharedPacks.length;
          sharedPacks = sharedPacks.filter((pack) => pack.filename !== base);
          if (sharedPacks.length === before) throw new Error('Ресурс-пак не найден');
        } else {
          const state = buildState[resolved.buildId];
          if (!state) throw new Error('Ресурс-пак не найден');
          const before = state.packs.resourcepacks.length;
          state.packs.resourcepacks = state.packs.resourcepacks.filter(
            (file) => packBaseName(file.filename) !== base,
          );
          if (state.packs.resourcepacks.length === before) throw new Error('Ресурс-пак не найден');
          const record = config.builds.find((b) => b.id === resolved.buildId);
          if (record) record.updatedAt = Date.now();
        }
        delete config.resourcePackMeta[metaKey];
        emitConfig();
        return { items: listMockPacks(target), config: structuredClone(config) };
      },
      async openFolder(target: ResourcePackTarget) {
        const resolved = resolveMockTarget(target);
        return { ok: true, path: resolved.dirPath };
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
      onLicense(cb) {
        listeners.license.add(cb);
        return () => listeners.license.delete(cb);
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
  void (null as unknown as BuildImportOptions);

  return bridge;
}
