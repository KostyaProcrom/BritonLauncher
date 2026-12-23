export type Accent = 'ember' | 'royal' | 'tide' | 'venom';
export type LoaderType = 'vanilla' | 'fabric';
export type VersionType = 'release' | 'snapshot' | 'old_beta' | 'old_alpha' | string;

export interface Account {
  id: string;
  type: 'offline' | 'microsoft';
  name: string;
  uuid: string;
  createdAt?: number;
}

export interface Profile {
  id: string;
  name: string;
  mcVersion: string;
  loader: LoaderType;
  loaderVersion: string;
  versionId: string;
  createdAt: number;
  lastPlayed: number;
  installed: boolean;
}

export interface Settings {
  ramMb: number;
  javaPath: string;
  gameDir: string;
  jvmArgs: string;
  accent: Accent;
  minimizeOnLaunch: boolean;
}

export interface ModMeta {
  projectId: string;
  slug: string;
  title: string;
  iconUrl: string;
  versionNumber: string;
  installedAt: number;
}

export interface AppConfig {
  accounts: Account[];
  selectedAccountId: string;
  profiles: Profile[];
  selectedProfileId: string;
  settings: Settings;
  microsoftClientId: string;
  modMeta: Record<string, ModMeta>;
}

export interface VersionSummary {
  id: string;
  type: VersionType;
  releaseTime: string;
  url: string;
  sha1?: string;
}

export interface VersionManifest {
  latest: { release: string; snapshot: string };
  versions: VersionSummary[];
  fetchedAt?: number;
}

export interface JavaInfo {
  path: string;
  version: string;
  major: number;
  vendor: string;
  realPath?: string;
  raw?: string;
  source?: string;
}

export type LaunchStatus = 'idle' | 'preparing' | 'running' | 'exited' | 'error';

export interface LaunchState {
  status: LaunchStatus;
  profileId?: string;
  name?: string;
  versionId?: string;
  pid?: number;
  startedAt?: number;
  finishedAt?: number;
  exitCode?: number;
  error?: string;
  stopped?: boolean;
}

export type TaskKind = 'install' | 'launch' | 'mods' | 'java';

export interface TaskProgress {
  taskId: string;
  kind: TaskKind;
  phase: string;
  message: string;
  progress: number;
  done?: boolean;
  error?: string;
  profileId?: string;
  name?: string;
  mcVersion?: string;
  loader?: string;
  loaderVersion?: string;
  label?: string;
  projectId?: string;
  result?: InstallResult;
  installed?: InstalledMod[];
  pid?: number;
  javaPath?: string;
  major?: number;
}

export interface InstallResult {
  versionId: string;
  mcVersion: string;
  loader: LoaderType;
  loaderVersion: string;
  name: string;
}

export interface InstallResponse {
  profile: Profile;
  result: InstallResult;
  config: AppConfig;
}

export interface LogLine {
  line: string;
  stream: string;
  time: number;
}

export interface Paths {
  userData: string;
  defaultGameDir: string;
  gameDir: string;
  versionsDir: string;
  librariesDir: string;
  assetsDir: string;
  modsDir: string;
  configFile: string;
  runtimesDir: string;
  logsDir: string;
}

export interface AppInfo {
  version: string;
  platform: string;
  arch: string;
  isPackaged: boolean;
}

export interface Bootstrap {
  config: AppConfig;
  manifest: VersionManifest | null;
  manifestError: string | null;
  javaList: JavaInfo[];
  javaError: string | null;
  launchState: LaunchState;
  logs: LogLine[];
  paths: Paths;
  appInfo: AppInfo;
}

export interface FabricLoader {
  version: string;
  stable: boolean;
  mcVersion: string;
}

export interface ModHit {
  project_id: string;
  slug: string;
  title: string;
  description: string;
  icon_url: string;
  downloads: number;
  follows: number;
  author: string;
  categories: string[];
  versions: string[];
  project_type: string;
}

export interface ModSearchResponse {
  hits: ModHit[];
  total_hits: number;
  offset: number;
  limit: number;
}

export interface ModSearchParams {
  query?: string;
  loader?: string;
  mcVersion?: string;
  sort?: string;
  limit?: number;
  offset?: number;
}

export interface InstalledMod {
  filename: string;
  enabled: boolean;
  size: number;
  mtimeMs: number;
  title: string;
  projectId: string;
  slug: string;
  iconUrl: string;
  versionNumber: string;
}

export interface ModInstallResponse {
  installed: Array<{
    projectId: string;
    slug: string;
    title: string;
    iconUrl: string;
    versionNumber: string;
    filename: string;
  }>;
  warnings: string[];
  config: AppConfig;
}

export interface DeviceCodeResponse {
  sessionId: string;
  userCode: string;
  verificationUri: string;
  expiresIn: number;
  interval: number;
  message: string;
}

export interface SkinResponse {
  dataUrl: string | null;
  brand?: boolean;
}

export type ToastType = 'success' | 'error' | 'info';

export interface Toast {
  id: string;
  type: ToastType;
  title: string;
  message?: string;
}

export interface ProfileDeleteResponse {
  config: AppConfig;
  filesDeleted: boolean;
}

export interface BritonBridge {
  app: {
    bootstrap(): Promise<Bootstrap>;
    manifest(force?: boolean): Promise<VersionManifest>;
    java(force?: boolean): Promise<JavaInfo[]>;
    paths(): Promise<Paths>;
    openPath(targetPath?: string): Promise<{ ok: boolean; path: string }>;
    pickFolder(defaultPath?: string): Promise<string | null>;
    pickFile(options?: { title?: string; filters?: Array<{ name: string; extensions: string[] }> }): Promise<string | null>;
    openExternal(url: string): Promise<{ ok: boolean }>;
  };
  window: {
    action(action: 'minimize' | 'toggle-maximize' | 'close'): Promise<{ ok: boolean; maximized?: boolean }>;
    onMaximized(callback: (maximized: boolean) => void): () => void;
  };
  config: {
    update(patch: Partial<Settings> & { microsoftClientId?: string }): Promise<AppConfig>;
  };
  accounts: {
    addOffline(name: string): Promise<{ account: Account; existed: boolean; config: AppConfig }>;
    select(id: string): Promise<AppConfig>;
    remove(id: string): Promise<AppConfig>;
  };
  auth: {
    msStart(clientId: string): Promise<DeviceCodeResponse>;
    msWait(sessionId: string): Promise<{ account: Account; config: AppConfig }>;
    msCancel(sessionId: string): Promise<{ ok: boolean }>;
  };
  versions: {
    fabricLoaders(mcVersion: string, force?: boolean): Promise<FabricLoader[]>;
    install(target: { mcVersion: string; loader: LoaderType; loaderVersion?: string; profileName?: string }): Promise<InstallResponse>;
  };
  profiles: {
    select(id: string): Promise<AppConfig>;
    rename(id: string, name: string): Promise<AppConfig>;
    delete(id: string, deleteFiles: boolean): Promise<ProfileDeleteResponse>;
  };
  launch: {
    play(profileId: string): Promise<{ pid: number; profileId: string }>;
    stop(): Promise<{ ok: boolean }>;
    logs(): Promise<LogLine[]>;
  };
  mods: {
    search(params: ModSearchParams): Promise<ModSearchResponse>;
    install(params: { projectId: string; mcVersion: string; loader: string }): Promise<ModInstallResponse>;
    list(): Promise<InstalledMod[]>;
    toggle(filename: string, enabled: boolean): Promise<InstalledMod[]>;
    remove(filename: string): Promise<InstalledMod[]>;
    openFolder(): Promise<{ ok: boolean; path: string }>;
  };
  skins: {
    fetch(nickname: string): Promise<SkinResponse>;
  };
  events: {
    onConfig(callback: (config: AppConfig) => void): () => void;
    onProgress(callback: (task: TaskProgress) => void): () => void;
    onLaunchState(callback: (state: LaunchState) => void): () => void;
    onLog(callback: (line: LogLine) => void): () => void;
    onLogCleared(callback: () => void): () => void;
  };
  isElectron: boolean;
}

declare global {
  interface Window {
    briton?: BritonBridge;
  }
}
