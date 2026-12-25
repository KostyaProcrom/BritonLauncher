import { create } from 'zustand';
import { bridge, cleanError } from './lib/bridge';
import type {
  AppConfig,
  AppInfo,
  JavaInfo,
  LaunchState,
  LicenseInfo,
  LicenseResponse,
  LogLine,
  Paths,
  Settings,
  SkinResponse,
  TaskProgress,
  Toast,
  ToastType,
  VersionManifest,
} from './types';

export type PageId = 'home' | 'library' | 'builds' | 'packs' | 'mods' | 'settings';

interface AppStore {
  ready: boolean;
  bootError: string | null;
  config: AppConfig | null;
  license: LicenseInfo | null;
  manifest: VersionManifest | null;
  manifestError: string | null;
  javaList: JavaInfo[];
  javaError: string | null;
  launch: LaunchState;
  logs: LogLine[];
  paths: Paths | null;
  appInfo: AppInfo | null;
  progress: TaskProgress | null;
  tasks: Record<string, TaskProgress>;
  toasts: Toast[];
  logDrawerOpen: boolean;
  accountModalOpen: boolean;
  page: PageId;
  skins: Record<string, SkinResponse | undefined>;
  maximized: boolean;

  init: () => Promise<void>;
  setPage: (page: PageId) => void;
  setAccountModalOpen: (open: boolean) => void;
  applyConfig: (config: AppConfig) => void;
  refreshManifest: () => Promise<void>;
  refreshJava: () => Promise<void>;
  updateSettings: (patch: Partial<Settings> & { microsoftClientId?: string }) => Promise<void>;
  activateLicense: (key: string) => Promise<{ ok: boolean; error?: string }>;
  deactivateLicense: () => Promise<{ ok: boolean; error?: string }>;
  pushToast: (type: ToastType, title: string, message?: string) => void;
  dismissToast: (id: string) => void;
  setLogDrawerOpen: (open: boolean) => void;
  clearLogsView: () => void;
  fetchSkin: (name: string) => Promise<SkinResponse | undefined>;
  setMaximized: (value: boolean) => void;
}

let initPromise: Promise<void> | null = null;
let listenersBound = false;
let toastSeq = 0;
const skinRequests = new Map<string, Promise<SkinResponse | undefined>>();

function appInfoWithLicense(appInfo: AppInfo | null, license: LicenseInfo): AppInfo | null {
  if (!appInfo) return appInfo;
  return { ...appInfo, edition: license.active ? 'premium' : 'standard' };
}

export const useAppStore = create<AppStore>((set, get) => ({
  ready: false,
  bootError: null,
  config: null,
  license: null,
  manifest: null,
  manifestError: null,
  javaList: [],
  javaError: null,
  launch: { status: 'idle' },
  logs: [],
  paths: null,
  appInfo: null,
  progress: null,
  tasks: {},
  toasts: [],
  logDrawerOpen: false,
  accountModalOpen: false,
  page: 'home',
  skins: {},
  maximized: false,

  async init() {
    if (initPromise) return initPromise;
    initPromise = (async () => {
      set({ bootError: null });
      if (!listenersBound) {
        listenersBound = true;
        bridge.events.onConfig((config) => set({ config }));
        bridge.events.onLicense((license) => {
          set((state) => ({ license, appInfo: appInfoWithLicense(state.appInfo, license) }));
        });
        bridge.events.onProgress((task) => {
          set((state) => {
            const tasks = { ...state.tasks };
            if (!task.done) {
              for (const [id, item] of Object.entries(tasks)) {
                if (item.done) delete tasks[id];
              }
            }
            tasks[task.taskId] = task;
            return { tasks, progress: task };
          });
          if (task.done && !task.error) {
            window.setTimeout(() => {
              set((state) => (state.progress?.taskId === task.taskId && state.progress.done ? { progress: null } : {}));
            }, 1400);
          }
        });
        bridge.events.onLaunchState((launch) => {
          const prev = get().launch;
          set({ launch });
          if (launch.status === 'error' && prev.status !== 'error') {
            get().pushToast('error', 'Игра завершилась с ошибкой', launch.error || 'Подробности — в консоли');
            set({ logDrawerOpen: true });
          } else if (launch.status === 'exited' && prev.status === 'running') {
            if (launch.stopped) get().pushToast('info', 'Игра остановлена', 'Minecraft был закрыт лаунчером');
            else get().pushToast('info', 'Minecraft закрыт', 'До следующей встречи в Британии!');
          }
        });
        bridge.events.onLogCleared(() => set({ logs: [] }));
        bridge.events.onLog((line) => {
          set((state) => ({ logs: [...state.logs.slice(-2500), line] }));
        });
      }

      try {
        const boot = await bridge.app.bootstrap();
        set({
          ready: true,
          bootError: null,
          config: boot.config,
          license: boot.license,
          manifest: boot.manifest,
          manifestError: boot.manifestError,
          javaList: boot.javaList,
          javaError: boot.javaError,
          launch: boot.launchState,
          logs: boot.logs,
          paths: boot.paths,
          appInfo: boot.appInfo,
        });
      } catch (err) {
        set({ bootError: cleanError(err) });
        throw err;
      }
    })();
    try {
      await initPromise;
    } catch {
      initPromise = null;
    }
  },

  setPage(page) {
    set({ page });
  },

  setAccountModalOpen(open) {
    set({ accountModalOpen: open });
  },

  applyConfig(config) {
    set({ config });
  },

  async refreshManifest() {
    try {
      const manifest = await bridge.app.manifest(true);
      set({ manifest, manifestError: null });
    } catch (err) {
      const message = cleanError(err);
      set({ manifestError: message });
      get().pushToast('error', 'Не удалось обновить каталог', message);
    }
  },

  async refreshJava() {
    try {
      const javaList = await bridge.app.java(true);
      set({ javaList, javaError: null });
    } catch (err) {
      const message = cleanError(err);
      set({ javaError: message });
      get().pushToast('error', 'Не удалось проверить Java', message);
    }
  },

  async updateSettings(patch) {
    const current = get().config;
    if (!current) return;
    // Optimistic update for snappy controls.
    set({
      config: {
        ...current,
        microsoftClientId: patch.microsoftClientId ?? current.microsoftClientId,
        settings: { ...current.settings, ...patch },
      },
    });
    try {
      const config = await bridge.config.update(patch);
      set({ config });
      const newPaths = await bridge.app.paths();
      set({ paths: newPaths });
    } catch (err) {
      set({ config: current });
      get().pushToast('error', 'Не удалось сохранить настройки', cleanError(err));
    }
  },

  async activateLicense(key) {
    try {
      const result: LicenseResponse = await bridge.license.activate(key);
      set((state) => ({
        config: result.config,
        license: result.license,
        appInfo: appInfoWithLicense(state.appInfo, result.license),
      }));
      return { ok: true };
    } catch (err) {
      return { ok: false, error: cleanError(err) };
    }
  },

  async deactivateLicense() {
    try {
      const result: LicenseResponse = await bridge.license.deactivate();
      set((state) => ({
        config: result.config,
        license: result.license,
        appInfo: appInfoWithLicense(state.appInfo, result.license),
      }));
      return { ok: true };
    } catch (err) {
      return { ok: false, error: cleanError(err) };
    }
  },

  pushToast(type, title, message) {
    const id = `toast_${++toastSeq}`;
    const toast: Toast = { id, type, title, message };
    set((state) => ({ toasts: [...state.toasts.slice(-3), toast] }));
    window.setTimeout(() => get().dismissToast(id), type === 'error' ? 7000 : 4200);
  },

  dismissToast(id) {
    set((state) => ({ toasts: state.toasts.filter((t) => t.id !== id) }));
  },

  setLogDrawerOpen(open) {
    set({ logDrawerOpen: open });
  },

  clearLogsView() {
    set({ logs: [] });
  },

  async fetchSkin(name) {
    const key = name.trim().toLowerCase();
    if (!key) return { dataUrl: null };
    const cached = get().skins[key];
    if (cached !== undefined) return cached;
    if (skinRequests.has(key)) return skinRequests.get(key);
    const request = bridge.skins
      .fetch(name.trim())
      .catch((): SkinResponse => ({ dataUrl: null }))
      .then((result) => {
        set((state) => ({ skins: { ...state.skins, [key]: result } }));
        skinRequests.delete(key);
        return result;
      });
    skinRequests.set(key, request);
    return request;
  },

  setMaximized(value) {
    set({ maximized: value });
  },
}));

/** Finds the most relevant active progress task for a launch/install flow. */
export function selectHomeTask(state: AppStore): TaskProgress | null {
  const { progress, tasks, launch } = state;
  const active = Object.values(tasks)
    .filter((t) => !t.done && (t.kind === 'install' || t.kind === 'launch' || t.kind === 'java'))
    .sort((a, b) => {
      const order = { java: 3, install: 2, launch: 1 } as Record<string, number>;
      return (order[b.kind] || 0) - (order[a.kind] || 0);
    });
  if (
    progress &&
    !progress.done &&
    progress.kind !== 'builds' &&
    progress.kind !== 'mods' &&
    progress.kind !== 'resourcepacks'
  )
    return progress;
  if (launch.status === 'preparing') {
    if (active.length > 0) return active[0];
  }
  return null;
}
