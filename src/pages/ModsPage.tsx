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
  Info,
  Package,
  PackageOpen,
  Puzzle,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { Modal, Toggle } from '../components/ui';
import { bridge, cleanError } from '../lib/bridge';
import { useAppStore } from '../store';
import { formatBytes, formatNumber, formatRelative, plural } from '../lib/format';
import type { InstalledMod, ModHit, TaskProgress } from '../types';

type Tab = 'catalog' | 'installed';
type SortId = 'downloads' | 'relevance' | 'newest' | 'updated' | 'follows';

const PAGE_SIZE = 20;

const SORTS: Array<{ id: SortId; label: string }> = [
  { id: 'downloads', label: 'По популярности' },
  { id: 'relevance', label: 'По релевантности' },
  { id: 'follows', label: 'По подпискам' },
  { id: 'newest', label: 'Сначала новые' },
  { id: 'updated', label: 'Недавно обновлённые' },
];

const LOADERS: Array<{ id: string; label: string }> = [
  { id: 'fabric', label: 'Fabric' },
  { id: 'quilt', label: 'Quilt' },
  { id: 'forge', label: 'Forge' },
  { id: 'neoforge', label: 'NeoForge' },
];

const CATEGORY_LABELS: Record<string, string> = {
  optimization: 'Оптимизация',
  utility: 'Утилиты',
  library: 'Библиотека',
  decoration: 'Декор',
  worldgen: 'Генерация',
  adventure: 'Приключения',
  'game-mechanics': 'Механики',
  transportation: 'Транспорт',
  equipment: 'Снаряжение',
  mobs: 'Мобы',
  management: 'Управление',
  storage: 'Хранилище',
  technology: 'Технологии',
  magic: 'Магия',
  food: 'Еда',
  'player-support': 'Интерфейс',
  'server-utility': 'Для серверов',
  social: 'Социальные',
  cursed: 'Курьёзные',
  combat: 'Бой',
  economy: 'Экономика',
  minigame: 'Мини-игры',
};

const HIDDEN_CATEGORIES = new Set(['fabric', 'forge', 'quilt', 'neoforge', 'minecraft', 'modloader']);

function prettyCategories(categories: string[]): string[] {
  const out: string[] = [];
  for (const raw of categories || []) {
    const key = String(raw).toLowerCase();
    if (HIDDEN_CATEGORIES.has(key)) continue;
    const label = CATEGORY_LABELS[key] || key.replace(/-/g, ' ');
    if (!out.includes(label)) out.push(label);
    if (out.length >= 2) break;
  }
  return out;
}

function fallbackTitle(filename: string): string {
  return filename
    .replace(/\.jar(\.disabled)?$/i, '')
    .replace(/[-_]+/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

function ModIcon({ url, size = 24 }: { url: string; size?: number }) {
  const [failed, setFailed] = useState(false);
  if (!url || failed) return <Puzzle size={size} />;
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

export function ModsPage() {
  const config = useAppStore((s) => s.config);
  const manifest = useAppStore((s) => s.manifest);
  const tasks = useAppStore((s) => s.tasks);
  const applyConfig = useAppStore((s) => s.applyConfig);
  const pushToast = useAppStore((s) => s.pushToast);
  const setPage = useAppStore((s) => s.setPage);

  const profiles = config?.profiles ?? [];
  const selectedProfile =
    profiles.find((p) => p.id === config?.selectedProfileId) ?? profiles.find((p) => p.installed) ?? profiles[0] ?? null;

  const [tab, setTab] = useState<Tab>('catalog');

  // ------------------------------ Catalog state ------------------------------
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [sort, setSort] = useState<SortId>('downloads');
  const [loader, setLoader] = useState('fabric');
  const [mcVersion, setMcVersion] = useState<string>(() => {
    const state = useAppStore.getState();
    const cfg = state.config;
    const profile = cfg?.profiles.find((p) => p.id === cfg?.selectedProfileId) ?? cfg?.profiles[0];
    return profile?.mcVersion || state.manifest?.latest?.release || '1.21.11';
  });

  const [hits, setHits] = useState<ModHit[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestSeq = useRef(0);

  // ------------------------------ Installed state ------------------------------
  const [installed, setInstalled] = useState<InstalledMod[]>([]);
  const [installedLoading, setInstalledLoading] = useState(true);
  const [installedError, setInstalledError] = useState<string | null>(null);
  const [busyFile, setBusyFile] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState<InstalledMod | null>(null);
  const [removing, setRemoving] = useState(false);

  // Projects currently being installed (covers the gap before the first task event).
  const [pending, setPending] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    const id = window.setTimeout(() => setDebouncedQuery(query.trim()), 420);
    return () => window.clearTimeout(id);
  }, [query]);

  // Keep the version selector sensible when the catalog arrives after boot.
  useEffect(() => {
    if (mcVersion) return;
    setMcVersion(selectedProfile?.mcVersion || manifest?.latest?.release || '');
  }, [mcVersion, selectedProfile, manifest]);

  const fetchPage = useCallback(
    async (offset: number, append: boolean) => {
      const seq = ++requestSeq.current;
      if (append) setLoadingMore(true);
      else {
        setLoading(true);
        setError(null);
      }
      try {
        const res = await bridge.mods.search({
          query: debouncedQuery,
          loader,
          mcVersion,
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
    [debouncedQuery, loader, mcVersion, sort],
  );

  useEffect(() => {
    void fetchPage(0, false);
    return () => {
      requestSeq.current++;
    };
  }, [fetchPage]);

  const refreshInstalled = useCallback(async (silent = true) => {
    if (!silent) setInstalledLoading(true);
    try {
      const list = await bridge.mods.list();
      setInstalled(list);
      setInstalledError(null);
    } catch (err) {
      setInstalledError(cleanError(err));
    } finally {
      if (!silent) setInstalledLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshInstalled(false);
  }, [refreshInstalled]);

  useEffect(() => {
    if (tab === 'installed') void refreshInstalled(true);
  }, [tab, refreshInstalled]);

  const installedByProject = useMemo(() => {
    const map = new Map<string, InstalledMod>();
    for (const mod of installed) {
      if (mod.projectId && !map.has(mod.projectId)) map.set(mod.projectId, mod);
    }
    return map;
  }, [installed]);

  const activeTasksByProject = useMemo(() => {
    const map: Record<string, TaskProgress> = {};
    for (const task of Object.values(tasks)) {
      if (task.kind !== 'mods' || task.done || !task.projectId) continue;
      map[task.projectId] = task;
    }
    return map;
  }, [tasks]);

  const activeModCount = useMemo(() => installed.filter((m) => m.enabled).length, [installed]);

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

  const profileMismatch =
    Boolean(selectedProfile) &&
    selectedProfile!.loader === 'fabric' &&
    (selectedProfile!.mcVersion !== mcVersion || loader !== 'fabric');

  const profileIsVanilla = Boolean(selectedProfile) && selectedProfile!.loader !== 'fabric';

  // ------------------------------ Actions ------------------------------

  const openModsFolder = async () => {
    try {
      await bridge.mods.openFolder();
    } catch (err) {
      pushToast('error', 'Не удалось открыть папку модов', cleanError(err));
    }
  };

  const installMod = async (hit: ModHit) => {
    if (!mcVersion) {
      pushToast('error', 'Не выбрана версия Minecraft', 'Укажите версию в фильтрах каталога');
      return;
    }
    setPending((prev) => new Set(prev).add(hit.project_id));
    try {
      const res = await bridge.mods.install({ projectId: hit.project_id, mcVersion, loader });
      applyConfig(res.config);
      const list = await bridge.mods.list();
      setInstalled(list);
      const first = res.installed[0];
      const deps = Math.max(0, res.installed.length - 1);
      const suffix = deps > 0 ? ` + ${deps} ${plural(deps, 'зависимость', 'зависимости', 'зависимостей')}` : '';
      pushToast('success', 'Мод установлен', `${first?.title || hit.title}${suffix}`);
      if (res.warnings?.length) {
        pushToast('info', 'Замечания при установке', res.warnings[0]);
      }
    } catch (err) {
      pushToast('error', 'Не удалось установить мод', cleanError(err));
    } finally {
      setPending((prev) => {
        const next = new Set(prev);
        next.delete(hit.project_id);
        return next;
      });
    }
  };

  const toggleMod = async (mod: InstalledMod) => {
    setBusyFile(mod.filename);
    try {
      const list = await bridge.mods.toggle(mod.filename, !mod.enabled);
      setInstalled(list);
      pushToast(
        'success',
        mod.enabled ? 'Мод отключён' : 'Мод включён',
        `${mod.title || fallbackTitle(mod.filename)}${mod.enabled ? ' не будет загружаться игрой' : ' снова активен'}`,
      );
    } catch (err) {
      pushToast('error', 'Не удалось переключить мод', cleanError(err));
    } finally {
      setBusyFile(null);
    }
  };

  const removeMod = async () => {
    if (!confirmRemove) return;
    setRemoving(true);
    try {
      const list = await bridge.mods.remove(confirmRemove.filename);
      setInstalled(list);
      pushToast('success', 'Мод удалён', confirmRemove.title || fallbackTitle(confirmRemove.filename));
      setConfirmRemove(null);
    } catch (err) {
      pushToast('error', 'Не удалось удалить мод', cleanError(err));
    } finally {
      setRemoving(false);
    }
  };

  const applyProfileFilters = () => {
    if (!selectedProfile) return;
    setMcVersion(selectedProfile.mcVersion);
    setLoader('fabric');
  };

  const useCatalogTab = (next: Tab) => setTab(next);

  return (
    <div className="page">
      <div className="page-head">
        <div className="page-head-titles">
          <div className="page-eyebrow">
            <Puzzle size={13} />
            Магазин модов
          </div>
          <h1 className="page-title">
            Моды <em>Modrinth</em>
          </h1>
          <p className="page-subtitle">
            Тысячи модов и библиотек в один клик. BritonLauncher сам подберёт совместимую версию, скачает зависимости и
            положит файлы в папку сборки.
          </p>
        </div>
        <div className="page-head-actions">
          <button className="btn btn-soft" onClick={() => void openModsFolder()}>
            <FolderOpen size={15} />
            Папка mods
          </button>
        </div>
      </div>

      <div className="mods-tabs-row">
        <div className="segmented">
          <button className={tab === 'catalog' ? 'active' : ''} onClick={() => useCatalogTab('catalog')}>
            <Compass size={14} />
            Каталог Modrinth
          </button>
          <button className={tab === 'installed' ? 'active' : ''} onClick={() => useCatalogTab('installed')}>
            <Package size={14} />
            Установленные
            <span className="count">{installed.length}</span>
          </button>
        </div>
        <div className="mods-source">
          <Globe size={14} />
          Источник: <b>modrinth.com</b>
          {selectedProfile && (
            <>
              <span>·</span>
              Сборка: <b>{selectedProfile.name}</b>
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
                  placeholder="Поиск модов: sodium, iris, minimap…"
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

              <div className="select select-sm" style={{ width: 150 }}>
                <select value={mcVersion} onChange={(event) => setMcVersion(event.target.value)} aria-label="Версия Minecraft">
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

              <div className="select select-sm" style={{ width: 128 }}>
                <select value={loader} onChange={(event) => setLoader(event.target.value)} aria-label="Загрузчик">
                  {LOADERS.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.label}
                    </option>
                  ))}
                </select>
                <ChevronDown size={15} />
              </div>

              <div className="select select-sm" style={{ width: 180 }}>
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

            {profileIsVanilla && (
              <div className="mods-compat warn">
                <Info size={15} />
                <span>
                  Сейчас выбрана сборка <b>{selectedProfile!.name}</b> без Fabric — она не загрузит моды. Установите
                  Fabric-сборку в библиотеке, чтобы играть с модами.
                </span>
                <button className="btn btn-soft btn-sm" onClick={() => setPage('library')}>
                  В библиотеку
                </button>
              </div>
            )}
            {!profileIsVanilla && profileMismatch && (
              <div className="mods-compat">
                <Info size={15} />
                <span>
                  Фильтры не совпадают с выбранной сборкой <b>{selectedProfile!.name}</b> — моды могут не подойти к ней.
                </span>
                <button className="btn btn-soft btn-sm" onClick={applyProfileFilters}>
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
                <h3>Моды не найдены</h3>
                <p>
                  {debouncedQuery
                    ? `По запросу «${debouncedQuery}» ничего нет для ${loader} · Minecraft ${mcVersion}. Попробуйте изменить запрос или версию.`
                    : `Для ${loader} · Minecraft ${mcVersion} пока нет модов. Попробуйте другую версию или загрузчик.`}
                </p>
              </div>
            ) : (
              <>
                <div className="mod-grid">
                  {hits.map((hit) => {
                    const installedMod = installedByProject.get(hit.project_id);
                    const task = activeTasksByProject[hit.project_id];
                    const installing = pending.has(hit.project_id) || Boolean(task);
                    const percent = clamp(Math.round(task?.progress ?? 6), 4, 100);
                    const cats = prettyCategories(hit.categories);
                    return (
                      <article className="mod-card" key={hit.project_id}>
                        <div className="mod-card-top">
                          <div className="mod-icon">
                            <ModIcon url={hit.icon_url} size={23} />
                          </div>
                          <div className="mod-head">
                            <div className="mod-title" title={hit.title}>
                              {hit.title}
                            </div>
                            <div className="mod-author">от {hit.author || 'неизвестного автора'}</div>
                          </div>
                          {installedMod && (
                            <span className={`chip ${installedMod.enabled ? 'chip-success' : ''}`}>
                              <Check size={12} />
                              {installedMod.enabled ? 'Установлен' : 'Отключён'}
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
                          {installedMod ? (
                            <button
                              className="btn btn-soft btn-sm mod-install-btn installed"
                              onClick={() => setTab('installed')}
                              title="Открыть список установленных модов"
                            >
                              {installedMod.enabled ? <Check size={14} /> : <Info size={14} />}
                              {installedMod.enabled ? 'В папке mods · управлять' : 'Отключён · управлять'}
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
                              onClick={() => void installMod(hit)}
                              disabled={!mcVersion}
                              title={`Установить для ${loader} · Minecraft ${mcVersion}`}
                            >
                              <Download size={14} />
                              Установить
                              <span className="mod-install-target">
                                {loader} · {mcVersion}
                              </span>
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
              Установленные моды
              <span className="count-pill">{installed.length}</span>
              {installed.length > 0 && (
                <span className="chip chip-success" style={{ height: 22 }}>
                  Активных: {activeModCount}
                </span>
              )}
            </h2>
            <div style={{ display: 'flex', gap: 8 }}>
              <button className="btn btn-ghost btn-sm" onClick={() => void refreshInstalled(false)} disabled={installedLoading}>
                <RefreshCw size={14} className={installedLoading ? 'spin' : ''} />
                Обновить
              </button>
              <button className="btn btn-soft btn-sm" onClick={() => void openModsFolder()}>
                <FolderOpen size={14} />
                Открыть папку
              </button>
            </div>
          </div>

          {profileIsVanilla && (
            <div className="mods-compat warn">
              <Info size={15} />
              <span>
                Выбрана сборка <b>{selectedProfile!.name}</b> без Fabric — моды из этой папки сейчас не загрузятся. Моды
                работают в Fabric-сборках.
              </span>
              <button className="btn btn-soft btn-sm" onClick={() => setPage('library')}>
                В библиотеку
              </button>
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
              <h3>Не удалось прочитать папку модов</h3>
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
              <h3>В папке mods пока пусто</h3>
              <p>Выберите мод в каталоге Modrinth — BritonLauncher скачает его и все зависимости автоматически.</p>
              <button className="btn btn-primary" style={{ marginTop: 8 }} onClick={() => setTab('catalog')}>
                <Compass size={15} />
                Открыть каталог
              </button>
            </div>
          ) : (
            <>
              <div className="installed-list">
                {installed.map((mod) => (
                  <div key={mod.filename} className={`installed-mod ${mod.enabled ? '' : 'disabled'}`}>
                    <div className="mod-icon">
                      <ModIcon url={mod.iconUrl} size={19} />
                    </div>
                    <div className="installed-info">
                      <div className="installed-title">
                        <span className="installed-name">{mod.title || fallbackTitle(mod.filename)}</span>
                        {mod.versionNumber && <span className="chip installed-ver">{mod.versionNumber}</span>}
                        {!mod.enabled && <span className="chip chip-warn installed-ver">Отключён</span>}
                      </div>
                      <div className="installed-file" title={mod.filename}>
                        {mod.filename}
                      </div>
                    </div>
                    <div className="installed-meta">
                      <span>{formatBytes(mod.size)}</span>
                      <span>{formatRelative(mod.mtimeMs)}</span>
                    </div>
                    <div className="installed-actions">
                      <Toggle
                        checked={mod.enabled}
                        onChange={() => void toggleMod(mod)}
                        label={mod.enabled ? 'Отключить мод' : 'Включить мод'}
                        disabled={busyFile === mod.filename}
                      />
                      <button
                        className="btn btn-icon btn-sm installed-remove"
                        onClick={() => setConfirmRemove(mod)}
                        title="Удалить мод"
                        aria-label="Удалить мод"
                        disabled={busyFile === mod.filename}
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
                  Моды хранятся в общей папке <span className="mono">mods</span> и подхватываются всеми Fabric-сборками.
                  Отключённый мод остаётся на диске с расширением <span className="mono">.jar.disabled</span> — его можно
                  вернуть в любой момент.
                </span>
              </div>
            </>
          )}
        </div>
      )}

      {confirmRemove && (
        <Modal
          title="Удалить мод?"
          onClose={() => {
            if (!removing) setConfirmRemove(null);
          }}
          footer={
            <>
              <button className="btn btn-ghost" onClick={() => setConfirmRemove(null)} disabled={removing}>
                Отмена
              </button>
              <button className="btn btn-danger-solid" onClick={() => void removeMod()} disabled={removing}>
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
                Мод <b>«{confirmRemove.title || fallbackTitle(confirmRemove.filename)}»</b> будет удалён из папки{' '}
                <span className="mono">mods</span> вместе с файлом{' '}
                <span className="mono">{confirmRemove.filename}</span>. Миры и настройки Minecraft не пострадают.
              </p>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
