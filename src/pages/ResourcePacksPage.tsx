import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  CircleAlert,
  Compass,
  Download,
  FolderOpen,
  Globe,
  Heart,
  Image as ImageIcon,
  Info,
  Package,
  PackageOpen,
  Palette,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { Modal, Toggle } from '../components/ui';
import { bridge, cleanError } from '../lib/bridge';
import { useAppStore } from '../store';
import { formatBytes, formatNumber, formatRelative } from '../lib/format';
import type {
  BuildRecord,
  InstalledResourcePack,
  ModHit,
  Profile,
  ResourcePackScope,
  ResourcePackTarget,
  TaskProgress,
} from '../types';

type Tab = 'catalog' | 'installed';
type SortId = 'downloads' | 'relevance' | 'newest' | 'updated' | 'follows';

const PAGE_SIZE = 20;

const EMPTY_BUILDS: BuildRecord[] = [];
const EMPTY_PROFILES: Profile[] = [];

const SORTS: Array<{ id: SortId; label: string }> = [
  { id: 'downloads', label: 'По популярности' },
  { id: 'relevance', label: 'По релевантности' },
  { id: 'follows', label: 'По подпискам' },
  { id: 'newest', label: 'Сначала новые' },
  { id: 'updated', label: 'Недавно обновлённые' },
];

const CATEGORY_FILTERS: Array<{ id: string; label: string }> = [
  { id: '', label: 'Все категории' },
  { id: 'realistic', label: 'Реализм' },
  { id: 'simplistic', label: 'Минимализм' },
  { id: 'tweaks', label: 'Твики' },
  { id: 'vanilla-like', label: 'Ванильный стиль' },
  { id: 'themed', label: 'Тематические' },
  { id: 'decoration', label: 'Декор' },
  { id: 'gui', label: 'Интерфейс' },
  { id: 'combat', label: 'Бой' },
  { id: 'entities', label: 'Мобы' },
  { id: 'environment', label: 'Окружение' },
  { id: 'blocks', label: 'Блоки' },
  { id: 'items', label: 'Предметы' },
  { id: 'models', label: 'Модели' },
  { id: 'audio', label: 'Звук' },
];

const CATEGORY_LABELS: Record<string, string> = {
  realistic: 'Реализм',
  simplistic: 'Минимализм',
  tweaks: 'Твики',
  themed: 'Тематические',
  'vanilla-like': 'Ванильный стиль',
  utility: 'Утилиты',
  decoration: 'Декор',
  combat: 'Бой',
  entities: 'Мобы',
  environment: 'Окружение',
  blocks: 'Блоки',
  items: 'Предметы',
  gui: 'Интерфейс',
  fonts: 'Шрифты',
  audio: 'Звук',
  models: 'Модели',
  modded: 'Модовые',
  locale: 'Локализация',
  cursed: 'Курьёзные',
  equipment: 'Снаряжение',
  adventure: 'Приключения',
  worldgen: 'Генерация',
  management: 'Управление',
};

const HIDDEN_CATEGORIES = new Set(['minecraft', 'resourcepack']);

function prettyCategories(categories: string[]): string[] {
  const labels: string[] = [];
  let resolution = '';
  for (const raw of categories || []) {
    const key = String(raw).toLowerCase();
    if (HIDDEN_CATEGORIES.has(key)) continue;
    if (/^\d+x$/i.test(key)) {
      if (!resolution) resolution = key;
      continue;
    }
    const label = CATEGORY_LABELS[key] || key.replace(/-/g, ' ');
    if (!labels.includes(label)) labels.push(label);
  }
  const out = resolution ? [resolution, ...labels] : labels;
  return out.slice(0, 2);
}

function fallbackTitle(filename: string): string {
  return filename
    .replace(/\.zip(\.disabled)?$/i, '')
    .replace(/[-_]+/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

function initialTargetState(): { targetKey: string; mcVersion: string } {
  const state = useAppStore.getState();
  const cfg = state.config;
  const profiles = cfg?.profiles ?? [];
  const profile =
    profiles.find((p) => p.id === cfg?.selectedProfileId) ?? profiles.find((p) => p.installed) ?? profiles[0];
  const linkedId = profile?.buildId || cfg?.builds.find((b) => b.profileId === profile?.id)?.id || '';
  const linkedBuild = linkedId ? cfg?.builds.find((b) => b.id === linkedId) : undefined;
  const mcVersion = linkedBuild?.mcVersion || profile?.mcVersion || state.manifest?.latest?.release || '1.21.11';
  return { targetKey: linkedBuild ? `build:${linkedBuild.id}` : 'shared', mcVersion };
}

function PackIcon({ url, size = 24 }: { url: string; size?: number }) {
  const [failed, setFailed] = useState(false);
  if (!url || failed) return <ImageIcon size={size} />;
  return (
    <img
      src={url}
      alt=""
      loading="lazy"
      draggable={false}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
    />
  );
}

interface ConfirmRemoveState {
  pack: InstalledResourcePack;
  target: ResourcePackTarget;
  targetKey: string;
  scope: ResourcePackScope;
  targetName: string;
}

export function ResourcePacksPage() {
  const config = useAppStore((s) => s.config);
  const manifest = useAppStore((s) => s.manifest);
  const tasks = useAppStore((s) => s.tasks);
  const paths = useAppStore((s) => s.paths);
  const applyConfig = useAppStore((s) => s.applyConfig);
  const pushToast = useAppStore((s) => s.pushToast);
  const setPage = useAppStore((s) => s.setPage);

  const profiles = config?.profiles ?? EMPTY_PROFILES;
  const builds = config?.builds ?? EMPTY_BUILDS;
  const selectedProfile =
    profiles.find((p) => p.id === config?.selectedProfileId) ??
    profiles.find((p) => p.installed) ??
    profiles[0] ??
    null;

  const [initial] = useState(initialTargetState);
  const [targetKey, setTargetKey] = useState(initial.targetKey);
  const [tab, setTab] = useState<Tab>('catalog');

  // ------------------------------ Target state ------------------------------
  const buildTargets = useMemo(
    () => [...builds].sort((a, b) => (b.updatedAt || b.createdAt) - (a.updatedAt || a.createdAt)),
    [builds],
  );

  const targetBuildId = targetKey.startsWith('build:') ? targetKey.slice('build:'.length) : '';
  const targetBuild = targetBuildId ? builds.find((b) => b.id === targetBuildId) ?? null : null;
  const targetScope: ResourcePackScope = targetBuild ? 'build' : 'shared';
  const resolvedBuildId = targetBuild?.id || '';
  const targetKeyResolved = targetBuild ? `build:${targetBuild.id}` : 'shared';
  const targetName = targetBuild ? targetBuild.name : 'Общая папка resourcepacks';
  const targetMc = targetBuild?.mcVersion || '';
  const targetPathShort = targetBuild ? `builds\\${targetBuild.id}\\resourcepacks` : 'game\\resourcepacks';
  const targetPathFull = targetBuild
    ? paths?.buildsDir
      ? `${paths.buildsDir}\\${targetBuild.id}\\resourcepacks`
      : targetPathShort
    : paths?.resourcepacksDir || targetPathShort;

  const targetRef = useRef({ scope: targetScope, buildId: resolvedBuildId, key: targetKeyResolved });
  targetRef.current = { scope: targetScope, buildId: resolvedBuildId, key: targetKeyResolved };

  useEffect(() => {
    if (targetKey.startsWith('build:') && !builds.some((b) => b.id === targetKey.slice('build:'.length))) {
      setTargetKey('shared');
    }
  }, [builds, targetKey]);

  // ------------------------------ Catalog state ------------------------------
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [sort, setSort] = useState<SortId>('downloads');
  const [category, setCategory] = useState('');
  const [mcVersion, setMcVersion] = useState(initial.mcVersion);

  const [hits, setHits] = useState<ModHit[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestSeq = useRef(0);

  // ------------------------------ Installed state ------------------------------
  const [installed, setInstalled] = useState<InstalledResourcePack[]>([]);
  const [installedLoading, setInstalledLoading] = useState(true);
  const [installedError, setInstalledError] = useState<string | null>(null);
  const [busyFile, setBusyFile] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState<ConfirmRemoveState | null>(null);
  const [removing, setRemoving] = useState(false);
  const installedSeq = useRef(0);

  // Projects currently being installed into the selected target (before the first task event).
  const [pending, setPending] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    const id = window.setTimeout(() => setDebouncedQuery(query.trim()), 420);
    return () => window.clearTimeout(id);
  }, [query]);

  // Keep the version selector sensible when the catalog arrives after boot.
  useEffect(() => {
    if (mcVersion) return;
    setMcVersion(targetMc || selectedProfile?.mcVersion || manifest?.latest?.release || '');
  }, [mcVersion, targetMc, selectedProfile, manifest]);

  const fetchPage = useCallback(
    async (offset: number, append: boolean) => {
      const seq = ++requestSeq.current;
      if (append) setLoadingMore(true);
      else {
        setLoading(true);
        setError(null);
      }
      try {
        const res = await bridge.resourcepacks.search({
          query: debouncedQuery,
          mcVersion,
          category,
          sort,
          limit: PAGE_SIZE,
          offset,
        });
        if (seq !== requestSeq.current) return;
        setHits((prev) =>
          append ? [...prev, ...res.hits.filter((h) => !prev.some((p) => p.project_id === h.project_id))] : res.hits,
        );
        setTotal(res.total_hits);
        setError(null);
      } catch (err) {
        if (seq !== requestSeq.current) return;
        const message = cleanError(err);
        setError(message);
        if (!append) {
          setHits([]);
          setTotal(0);
        }
      } finally {
        if (seq === requestSeq.current) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [debouncedQuery, mcVersion, category, sort],
  );

  useEffect(() => {
    void fetchPage(0, false);
    return () => {
      requestSeq.current++;
    };
  }, [fetchPage]);

  const refreshInstalled = useCallback(async (silent = true) => {
    const seq = ++installedSeq.current;
    const current = targetRef.current;
    if (!silent) setInstalledLoading(true);
    try {
      const list = await bridge.resourcepacks.list(
        current.scope === 'build' ? { scope: 'build', buildId: current.buildId } : { scope: 'shared' },
      );
      if (seq !== installedSeq.current) return;
      setInstalled(list);
      setInstalledError(null);
    } catch (err) {
      if (seq !== installedSeq.current) return;
      setInstalledError(cleanError(err));
    } finally {
      if (seq === installedSeq.current) setInstalledLoading(false);
    }
  }, []);

  useEffect(() => {
    setInstalled([]);
    setInstalledError(null);
    void refreshInstalled(false);
  }, [targetKeyResolved, refreshInstalled]);

  useEffect(() => {
    if (tab === 'installed') void refreshInstalled(true);
  }, [tab, refreshInstalled]);

  const installedByProject = useMemo(() => {
    const map = new Map<string, InstalledResourcePack>();
    for (const pack of installed) {
      if (pack.projectId && !map.has(pack.projectId)) map.set(pack.projectId, pack);
    }
    return map;
  }, [installed]);

  const activeTasksByKey = useMemo(() => {
    const map: Record<string, TaskProgress> = {};
    for (const task of Object.values(tasks)) {
      if (task.kind !== 'resourcepacks' || task.done || !task.projectId) continue;
      const taskTargetKey = task.targetScope === 'shared' ? 'shared' : `build:${task.buildId || ''}`;
      if (taskTargetKey !== targetKeyResolved) continue;
      map[`${task.projectId}|${targetKeyResolved}`] = task;
    }
    return map;
  }, [tasks, targetKeyResolved]);

  const activePackCount = useMemo(() => installed.filter((p) => p.enabled).length, [installed]);

  const versionGroups = useMemo(() => {
    const versions = manifest?.versions ?? [];
    const releases: string[] = [];
    const snapshots: string[] = [];
    for (const v of versions) {
      if (v.type === 'release') releases.push(v.id);
      else if (v.type === 'snapshot' && snapshots.length < 48) snapshots.push(v.id);
    }
    return { releases, snapshots };
  }, [manifest]);

  const mcInList = versionGroups.releases.includes(mcVersion) || versionGroups.snapshots.includes(mcVersion);
  const versionMismatch = Boolean(targetBuild) && mcVersion !== targetBuild!.mcVersion;

  // ------------------------------ Actions ------------------------------

  const changeTarget = (nextKey: string) => {
    setTargetKey(nextKey);
    const nextBuild = nextKey.startsWith('build:')
      ? builds.find((b) => b.id === nextKey.slice('build:'.length))
      : null;
    const nextVersion = nextBuild?.mcVersion || selectedProfile?.mcVersion || manifest?.latest?.release || '';
    if (nextVersion && nextVersion !== mcVersion) setMcVersion(nextVersion);
  };

  const openPacksFolder = async () => {
    const current = targetRef.current;
    try {
      await bridge.resourcepacks.openFolder(
        current.scope === 'build' ? { scope: 'build', buildId: current.buildId } : { scope: 'shared' },
      );
    } catch (err) {
      pushToast('error', 'Не удалось открыть папку ресурс-паков', cleanError(err));
    }
  };

  const installPack = async (hit: ModHit) => {
    if (!mcVersion) {
      pushToast('error', 'Не выбрана версия Minecraft', 'Укажите версию в фильтрах каталога');
      return;
    }
    const key = `${hit.project_id}|${targetKeyResolved}`;
    const target: ResourcePackTarget =
      targetScope === 'build' ? { scope: 'build', buildId: resolvedBuildId } : { scope: 'shared' };
    setPending((prev) => new Set(prev).add(key));
    try {
      const res = await bridge.resourcepacks.install({ projectId: hit.project_id, mcVersion, target });
      applyConfig(res.config);
      await refreshInstalled(true);
      const where =
        res.installed.scope === 'build'
          ? `«${res.installed.buildName}» · включён в options.txt`
          : 'в общей папке resourcepacks';
      pushToast('success', 'Ресурс-пак установлен', `${res.installed.title} → ${where}`);
      if (res.warnings?.length) {
        pushToast('info', 'Замечания при установке', res.warnings[0]);
      }
    } catch (err) {
      pushToast('error', 'Не удалось установить ресурс-пак', cleanError(err));
    } finally {
      setPending((prev) => {
        const next = new Set(prev);
        next.delete(key);
        return next;
      });
    }
  };

  const togglePack = async (pack: InstalledResourcePack) => {
    const current = targetRef.current;
    const target: ResourcePackTarget =
      current.scope === 'build' ? { scope: 'build', buildId: current.buildId } : { scope: 'shared' };
    setBusyFile(pack.filename);
    const name = pack.title || fallbackTitle(pack.filename);
    try {
      const list = await bridge.resourcepacks.toggle(target, pack.filename, !pack.enabled);
      if (targetRef.current.key === current.key) setInstalled(list);
      else void refreshInstalled(true);
      if (current.scope === 'build') {
        pushToast(
          'success',
          pack.enabled ? 'Ресурс-пак отключён' : 'Ресурс-пак включён',
          pack.enabled ? `${name} больше не активен в options.txt` : `${name} снова активен в options.txt`,
        );
      } else {
        pushToast(
          'success',
          pack.enabled ? 'Ресурс-пак скрыт' : 'Ресурс-пак возвращён',
          pack.enabled ? `${name} переименован в .disabled` : `${name} снова доступен в игре`,
        );
      }
    } catch (err) {
      pushToast('error', 'Не удалось переключить ресурс-пак', cleanError(err));
    } finally {
      setBusyFile(null);
    }
  };

  const askRemove = (pack: InstalledResourcePack) => {
    setConfirmRemove({
      pack,
      target: targetScope === 'build' ? { scope: 'build', buildId: resolvedBuildId } : { scope: 'shared' },
      targetKey: targetKeyResolved,
      scope: targetScope,
      targetName,
    });
  };

  const removePack = async () => {
    if (!confirmRemove) return;
    setRemoving(true);
    try {
      const res = await bridge.resourcepacks.remove(confirmRemove.target, confirmRemove.pack.filename);
      applyConfig(res.config);
      await refreshInstalled(true);
      pushToast('success', 'Ресурс-пак удалён', confirmRemove.pack.title || fallbackTitle(confirmRemove.pack.filename));
      setConfirmRemove(null);
    } catch (err) {
      pushToast('error', 'Не удалось удалить ресурс-пак', cleanError(err));
    } finally {
      setRemoving(false);
    }
  };

  const installedChipLabel = (pack: InstalledResourcePack) => {
    if (targetScope === 'build') return pack.enabled ? 'Включён · управлять' : 'Отключён · управлять';
    return pack.enabled ? 'В папке · управлять' : 'Скрыт · управлять';
  };

  return (
    <div className="page">
      <div className="page-head">
        <div className="page-head-titles">
          <div className="page-eyebrow">
            <ImageIcon size={13} />
            Магазин ресурс-паков
          </div>
          <h1 className="page-title">
            Ресурс-паки <em>Modrinth</em>
          </h1>
          <p className="page-subtitle">
            Текстуры, анимации и интерфейс в один клик. BritonLauncher подберёт версию под Minecraft, скачает пак с
            проверкой SHA-1 и положит его в выбранную RP-сборку или общую папку resourcepacks.
          </p>
        </div>
        <div className="page-head-actions">
          <button className="btn btn-soft" onClick={() => void openPacksFolder()}>
            <FolderOpen size={15} />
            Папка resourcepacks
          </button>
        </div>
      </div>

      {/* ============================== TARGET ============================== */}
      <div className="pack-target-bar">
        <div className="pack-target-lead">
          <span className={`pack-target-icon ${targetBuild ? '' : 'shared'}`}>
            {targetBuild ? <Palette size={16} /> : <FolderOpen size={16} />}
          </span>
          <div className="pack-target-path-wrap">
            <span className="pack-target-caption">Папка назначения</span>
            <span className="pack-target-path mono" title={targetPathFull}>
              {targetPathShort}
            </span>
          </div>
        </div>

        <div className="select select-sm pack-target-select">
          <select
            value={targetKeyResolved}
            onChange={(event) => changeTarget(event.target.value)}
            aria-label="Куда установить ресурс-пак"
          >
            {buildTargets.length > 0 && (
              <optgroup label="RP-сборки и модпаки">
                {buildTargets.map((b) => (
                  <option key={b.id} value={`build:${b.id}`}>
                    {b.name} · {b.mcVersion}
                  </option>
                ))}
              </optgroup>
            )}
            <optgroup label="Общее">
              <option value="shared">Общая папка resourcepacks</option>
            </optgroup>
          </select>
          <ChevronDown size={15} />
        </div>

        <div className="pack-target-hint">
          {targetBuild ? (
            <>
              <Check size={13} />
              <span>
                Пак включится в <span className="mono">options.txt</span> сборки
              </span>
            </>
          ) : (
            <>
              <Info size={13} />
              <span>Активные паки выбираются в игре</span>
            </>
          )}
        </div>

        {builds.length === 0 && (
          <button className="btn btn-ghost btn-sm pack-target-create" onClick={() => setPage('builds')}>
            <Palette size={14} />
            Создать RP-сборку
          </button>
        )}
      </div>

      <div className="mods-tabs-row">
        <div className="segmented">
          <button className={tab === 'catalog' ? 'active' : ''} onClick={() => setTab('catalog')}>
            <Compass size={14} />
            Каталог Modrinth
          </button>
          <button className={tab === 'installed' ? 'active' : ''} onClick={() => setTab('installed')}>
            <Package size={14} />
            Установленные
            <span className="count">{installed.length}</span>
          </button>
        </div>
        <div className="mods-source">
          <Globe size={14} />
          Источник: <b>modrinth.com</b>
          <span>·</span>
          Цель: <b>{targetBuild ? targetBuild.name : 'общая папка'}</b>
          {targetBuild && (
            <>
              <span>·</span>
              Minecraft <b>{targetBuild.mcVersion}</b>
            </>
          )}
        </div>
      </div>

      {/* ============================== CATALOG ============================== */}
      {tab === 'catalog' && (
        <>
          <div>
            <div className="mod-toolbar">
              <div className="input-wrap has-clear">
                <Search size={15} />
                <input
                  className="input"
                  placeholder="Поиск ресурс-паков: fresh animations, faithful, pvp…"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  spellCheck={false}
                />
                {query && (
                  <button className="input-clear" onClick={() => setQuery('')} aria-label="Очистить поиск">
                    <X size={13} />
                  </button>
                )}
              </div>

              <div className="select select-sm" style={{ width: 160 }}>
                <select
                  value={mcVersion}
                  onChange={(event) => setMcVersion(event.target.value)}
                  aria-label="Версия Minecraft"
                >
                  {!mcInList && mcVersion && <option value={mcVersion}>Minecraft {mcVersion}</option>}
                  {versionGroups.releases.length > 0 && (
                    <optgroup label="Релизы">
                      {versionGroups.releases.map((v) => (
                        <option key={v} value={v}>
                          Minecraft {v}
                        </option>
                      ))}
                    </optgroup>
                  )}
                  {versionGroups.snapshots.length > 0 && (
                    <optgroup label="Снапшоты">
                      {versionGroups.snapshots.map((v) => (
                        <option key={v} value={v}>
                          {v}
                        </option>
                      ))}
                    </optgroup>
                  )}
                  {versionGroups.releases.length === 0 && versionGroups.snapshots.length === 0 && mcVersion && (
                    <option value={mcVersion}>Minecraft {mcVersion}</option>
                  )}
                </select>
                <ChevronDown size={15} />
              </div>

              <div className="select select-sm" style={{ width: 168 }}>
                <select value={category} onChange={(event) => setCategory(event.target.value)} aria-label="Категория">
                  {CATEGORY_FILTERS.map((item) => (
                    <option key={item.id || 'all'} value={item.id}>
                      {item.label}
                    </option>
                  ))}
                </select>
                <ChevronDown size={15} />
              </div>

              <div className="select select-sm" style={{ width: 176 }}>
                <select value={sort} onChange={(event) => setSort(event.target.value as SortId)} aria-label="Сортировка">
                  {SORTS.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.label}
                    </option>
                  ))}
                </select>
                <ChevronDown size={15} />
              </div>

              {!loading && !error && (
                <span className="mod-toolbar-note">
                  Найдено: <b style={{ color: 'var(--text-2)' }}>{formatNumber(total)}</b>
                </span>
              )}
            </div>

            {versionMismatch && (
              <div className="mods-compat">
                <Info size={15} />
                <span>
                  Версия в фильтре — <b>Minecraft {mcVersion}</b>, а сборка <b>{targetBuild!.name}</b> работает на{' '}
                  <b>{targetBuild!.mcVersion}</b>. Пак может не подойти или не появиться в игре.
                </span>
                <button className="btn btn-soft btn-sm" onClick={() => setMcVersion(targetBuild!.mcVersion)}>
                  Под сборку
                </button>
              </div>
            )}

            {loading ? (
              <div className="mod-grid">
                {Array.from({ length: 6 }).map((_, i) => (
                  <div key={i} className="skeleton mod-skeleton" />
                ))}
              </div>
            ) : error ? (
              <div className="glass-panel empty">
                <div className="empty-icon" style={{ color: 'var(--danger)' }}>
                  <CircleAlert size={24} />
                </div>
                <h3>Не удалось загрузить каталог</h3>
                <p>{error}</p>
                <button className="btn btn-soft" style={{ marginTop: 8 }} onClick={() => void fetchPage(0, false)}>
                  <RefreshCw size={14} />
                  Попробовать снова
                </button>
              </div>
            ) : hits.length === 0 ? (
              <div className="glass-panel empty">
                <div className="empty-icon">
                  <Search size={22} />
                </div>
                <h3>Ресурс-паки не найдены</h3>
                <p>
                  {debouncedQuery
                    ? `По запросу «${debouncedQuery}» ничего нет для Minecraft ${mcVersion}. Попробуйте изменить запрос, категорию или версию.`
                    : `Для Minecraft ${mcVersion} пока нет ресурс-паков в выбранной категории. Попробуйте другую версию или категорию.`}
                </p>
              </div>
            ) : (
              <>
                <div className="mod-grid">
                  {hits.map((hit) => {
                    const installedPack = installedByProject.get(hit.project_id);
                    const key = `${hit.project_id}|${targetKeyResolved}`;
                    const task = activeTasksByKey[key];
                    const installing = pending.has(key) || Boolean(task);
                    const percent = clamp(Math.round(task?.progress ?? 6), 4, 100);
                    const cats = prettyCategories(hit.categories);
                    return (
                      <article className="mod-card pack-card" key={hit.project_id}>
                        <div className="mod-card-top">
                          <div className="mod-icon pack-icon">
                            <PackIcon url={hit.icon_url} size={23} />
                          </div>
                          <div className="mod-head">
                            <div className="mod-title" title={hit.title}>
                              {hit.title}
                            </div>
                            <div className="mod-author">от {hit.author || 'неизвестного автора'}</div>
                          </div>
                          {installedPack && (
                            <span className={`chip ${installedPack.enabled ? 'chip-success' : ''}`}>
                              <Check size={12} />
                              {installedPack.enabled ? 'Установлен' : targetScope === 'build' ? 'Отключён' : 'Скрыт'}
                            </span>
                          )}
                        </div>

                        <p className="mod-desc" title={hit.description}>
                          {hit.description || 'Без описания'}
                        </p>

                        <div className="mod-foot">
                          <div className="mod-stats">
                            <span title="Загрузок">
                              <Download size={13} />
                              {formatNumber(hit.downloads)}
                            </span>
                            <span title="Подписчиков">
                              <Heart size={13} />
                              {formatNumber(hit.follows)}
                            </span>
                          </div>
                          {cats.length > 0 && (
                            <div className="mod-cats">
                              {cats.map((cat) => (
                                <span className="mod-cat" key={cat}>
                                  {cat}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>

                        <div className="mod-actions">
                          {installedPack ? (
                            <button
                              className="btn btn-soft btn-sm mod-install-btn installed"
                              onClick={() => setTab('installed')}
                              title="Открыть список установленных ресурс-паков"
                            >
                              {installedPack.enabled ? <Check size={14} /> : <Info size={14} />}
                              {installedChipLabel(installedPack)}
                            </button>
                          ) : installing ? (
                            <div className="mod-installing">
                              <div className="mod-installing-head">
                                <span className="spinner" style={{ width: 12, height: 12 }} />
                                <span>{task?.message || 'Поиск совместимой версии…'}</span>
                                <b>{percent}%</b>
                              </div>
                              <div className="progress">
                                <div className="progress-bar" style={{ width: `${percent}%` }} />
                              </div>
                            </div>
                          ) : (
                            <button
                              className="btn btn-accent-soft btn-sm mod-install-btn"
                              onClick={() => void installPack(hit)}
                              disabled={!mcVersion}
                              title={`Установить в «${targetName}» · Minecraft ${mcVersion}`}
                            >
                              <Download size={14} />
                              Установить
                              <span className="mod-install-target">{targetBuild ? targetBuild.name : 'общая папка'}</span>
                            </button>
                          )}
                        </div>
                      </article>
                    );
                  })}
                </div>

                <div className="mods-foot">
                  <span className="mods-count">
                    Показано {hits.length} из {formatNumber(total)}
                  </span>
                  {hits.length < total && (
                    <button
                      className="btn btn-soft"
                      onClick={() => void fetchPage(hits.length, true)}
                      disabled={loadingMore}
                    >
                      {loadingMore ? <span className="spinner" style={{ width: 14, height: 14 }} /> : null}
                      {loadingMore ? 'Загружаем…' : 'Показать ещё'}
                    </button>
                  )}
                </div>
              </>
            )}
          </div>
        </>
      )}

      {/* ============================== INSTALLED ============================== */}
      {tab === 'installed' && (
        <div>
          <div className="section-head">
            <h2 className="section-title">
              <Package size={17} />
              Установленные ресурс-паки
              <span className="count-pill">{installed.length}</span>
              {installed.length > 0 && (
                <span className="chip chip-success" style={{ height: 22 }}>
                  {targetScope === 'build' ? `Активных: ${activePackCount}` : `Доступно: ${activePackCount}`}
                </span>
              )}
            </h2>
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                className="btn btn-ghost btn-sm"
                onClick={() => void refreshInstalled(false)}
                disabled={installedLoading}
              >
                <RefreshCw size={14} className={installedLoading ? 'spin' : ''} />
                Обновить
              </button>
              <button className="btn btn-soft btn-sm" onClick={() => void openPacksFolder()}>
                <FolderOpen size={14} />
                Открыть папку
              </button>
            </div>
          </div>

          {targetScope === 'shared' && (
            <div className="mods-compat">
              <Info size={15} />
              <span>
                Общая папка <span className="mono">resourcepacks</span> доступна всем обычным версиям Minecraft.
                Активный набор выбирается в игре, а отключение здесь переименовывает файл в{' '}
                <span className="mono">.disabled</span>.
              </span>
            </div>
          )}

          {installedLoading && installed.length === 0 ? (
            <div className="installed-list">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="skeleton" style={{ height: 66, borderRadius: 17 }} />
              ))}
            </div>
          ) : installedError && installed.length === 0 ? (
            <div className="glass-panel empty">
              <div className="empty-icon" style={{ color: 'var(--danger)' }}>
                <CircleAlert size={24} />
              </div>
              <h3>Не удалось прочитать папку ресурс-паков</h3>
              <p>{installedError}</p>
              <button className="btn btn-soft" style={{ marginTop: 8 }} onClick={() => void refreshInstalled(false)}>
                <RefreshCw size={14} />
                Повторить
              </button>
            </div>
          ) : installed.length === 0 ? (
            <div className="glass-panel empty">
              <div className="empty-icon">
                <PackageOpen size={24} />
              </div>
              <h3>{targetBuild ? 'В папке сборки пока нет ресурс-паков' : 'В общей папке resourcepacks пока пусто'}</h3>
              <p>
                {targetBuild
                  ? `Выберите пак в каталоге Modrinth — BritonLauncher скачает версию для Minecraft ${
                      targetBuild.mcVersion || 'выбранной версии'
                    } и сразу включит её в options.txt сборки «${targetBuild.name}».`
                  : 'Выберите пак в каталоге Modrinth — BritonLauncher положит его в общую папку resourcepacks. Активный набор можно выбрать в игре.'}
              </p>
              <button className="btn btn-primary" style={{ marginTop: 8 }} onClick={() => setTab('catalog')}>
                <Compass size={15} />
                Открыть каталог
              </button>
            </div>
          ) : (
            <>
              <div className="installed-list">
                {installed.map((pack) => (
                  <div key={pack.filename} className={`installed-mod ${pack.enabled ? '' : 'disabled'}`}>
                    <div className="mod-icon pack-icon">
                      <PackIcon url={pack.iconUrl} size={19} />
                    </div>
                    <div className="installed-info">
                      <div className="installed-title">
                        <span className="installed-name">{pack.title || fallbackTitle(pack.filename)}</span>
                        {pack.versionNumber && <span className="chip installed-ver">{pack.versionNumber}</span>}
                        {!pack.enabled && (
                          <span className="chip chip-warn installed-ver">
                            {targetScope === 'build' ? 'Отключён' : 'Скрыт'}
                          </span>
                        )}
                        {pack.isDirectory && <span className="chip installed-ver">Папка</span>}
                      </div>
                      <div className="installed-file" title={pack.filename}>
                        {pack.filename}
                      </div>
                    </div>
                    <div className="installed-meta">
                      <span>{formatBytes(pack.size)}</span>
                      <span>{formatRelative(pack.mtimeMs)}</span>
                    </div>
                    <div className="installed-actions">
                      <Toggle
                        checked={pack.enabled}
                        onChange={() => void togglePack(pack)}
                        label={
                          targetScope === 'build'
                            ? pack.enabled
                              ? 'Отключить ресурс-пак'
                              : 'Включить ресурс-пак'
                            : pack.enabled
                              ? 'Скрыть ресурс-пак'
                              : 'Показать ресурс-пак'
                        }
                        disabled={busyFile === pack.filename}
                      />
                      <button
                        className="btn btn-icon btn-sm installed-remove"
                        onClick={() => askRemove(pack)}
                        title="Удалить ресурс-пак"
                        aria-label="Удалить ресурс-пак"
                        disabled={busyFile === pack.filename}
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
              <div className="installed-note">
                <Info size={14} />
                <span>
                  {targetBuild ? (
                    <>
                      Паки хранятся в <span className="mono">builds/{targetBuild.id}/resourcepacks</span>. Включение и
                      отключение сразу синхронизируется с <span className="mono">options.txt</span> сборки{' '}
                      <b>{targetBuild.name}</b> — эти же паки видны во вкладке «RP-сборки».
                    </>
                  ) : (
                    <>
                      Файлы лежат в <span className="mono">resourcepacks</span> игровой папки. Отключённый пак остаётся на
                      диске с суффиксом <span className="mono">.disabled</span> — его можно вернуть в любой момент.
                    </>
                  )}
                </span>
              </div>
            </>
          )}
        </div>
      )}

      {confirmRemove && (
        <Modal
          title="Удалить ресурс-пак?"
          onClose={() => {
            if (!removing) setConfirmRemove(null);
          }}
          footer={
            <>
              <button className="btn btn-ghost" onClick={() => setConfirmRemove(null)} disabled={removing}>
                Отмена
              </button>
              <button className="btn btn-danger-solid" onClick={() => void removePack()} disabled={removing}>
                {removing ? <span className="spinner" style={{ width: 14, height: 14 }} /> : <Trash2 size={15} />}
                Удалить
              </button>
            </>
          }
        >
          <div className="confirm-body">
            <span className="confirm-icon">
              <Trash2 size={20} />
            </span>
            <div>
              <p className="confirm-text">
                {confirmRemove.scope === 'build' ? (
                  <>
                    Ресурс-пак{' '}
                    <b>«{confirmRemove.pack.title || fallbackTitle(confirmRemove.pack.filename)}»</b> будет удалён из
                    папки сборки <b>«{confirmRemove.targetName}»</b> вместе с файлом{' '}
                    <span className="mono">{confirmRemove.pack.filename}</span>. Запись о нём также исчезнет из{' '}
                    <span className="mono">options.txt</span> — остальные паки и настройки не пострадают.
                  </>
                ) : (
                  <>
                    Ресурс-пак{' '}
                    <b>«{confirmRemove.pack.title || fallbackTitle(confirmRemove.pack.filename)}»</b> будет удалён из
                    общей папки <span className="mono">resourcepacks</span> вместе с файлом{' '}
                    <span className="mono">{confirmRemove.pack.filename}</span>. Обычные версии Minecraft и RP-сборки не
                    пострадают.
                  </>
                )}
              </p>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
