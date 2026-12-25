import { useEffect, useMemo, useState } from 'react';
import {
  Box,
  Boxes,
  Check,
  CircleAlert,
  Clock,
  Compass,
  Download,
  Layers,
  Palette,
  Pencil,
  Play,
  Puzzle,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { Modal } from '../components/ui';
import { InstallModal } from '../components/InstallModal';
import { bridge, cleanError } from '../lib/bridge';
import { useAppStore } from '../store';
import { formatDate, formatRelative, versionTypeLabel } from '../lib/format';
import type { Profile, VersionSummary } from '../types';

type TypeFilter = 'release' | 'snapshot' | 'old' | 'all';

const TYPE_TABS: Array<{ id: TypeFilter; label: string }> = [
  { id: 'release', label: 'Релизы' },
  { id: 'snapshot', label: 'Снапшоты' },
  { id: 'old', label: 'Старые' },
  { id: 'all', label: 'Все' },
];

function matchesType(type: string, filter: TypeFilter) {
  if (filter === 'all') return true;
  if (filter === 'old') return type === 'old_beta' || type === 'old_alpha';
  return type === filter;
}

function typeChipClass(type: string) {
  if (type === 'release') return 'chip-success';
  if (type === 'snapshot') return 'chip-warn';
  return '';
}

export function LibraryPage() {
  const config = useAppStore((s) => s.config);
  const manifest = useAppStore((s) => s.manifest);
  const manifestError = useAppStore((s) => s.manifestError);
  const launch = useAppStore((s) => s.launch);
  const applyConfig = useAppStore((s) => s.applyConfig);
  const pushToast = useAppStore((s) => s.pushToast);
  const refreshManifest = useAppStore((s) => s.refreshManifest);

  const [refreshing, setRefreshing] = useState(false);
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('release');
  const [query, setQuery] = useState('');
  const [visibleCount, setVisibleCount] = useState(16);

  const [installTarget, setInstallTarget] = useState<VersionSummary | null>(null);
  const [renameTarget, setRenameTarget] = useState<Profile | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<Profile | null>(null);
  const [deleteFiles, setDeleteFiles] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);

  const profiles = config?.profiles ?? [];
  const launchBusy = launch.status === 'preparing' || launch.status === 'running';

  useEffect(() => {
    setVisibleCount(16);
  }, [typeFilter, query]);

  const installedIds = useMemo(() => {
    const set = new Set<string>();
    for (const p of profiles) {
      set.add(p.versionId);
      if (p.installed) set.add(p.mcVersion);
    }
    return set;
  }, [profiles]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const versions = manifest?.versions ?? [];
    return versions.filter((v) => {
      if (!matchesType(v.type, typeFilter)) return false;
      if (!q) return true;
      return v.id.toLowerCase().includes(q) || v.type.toLowerCase().includes(q);
    });
  }, [manifest, typeFilter, query]);

  const visible = filtered.slice(0, visibleCount);

  const onRefresh = async () => {
    setRefreshing(true);
    await refreshManifest();
    setRefreshing(false);
  };

  const selectProfile = async (profile: Profile) => {
    try {
      const cfg = await bridge.profiles.select(profile.id);
      applyConfig(cfg);
    } catch (err) {
      pushToast('error', 'Не удалось выбрать сборку', cleanError(err));
    }
  };

  const launchProfile = async (profile: Profile) => {
    if (launchBusy) return;
    setBusyId(profile.id);
    try {
      if (config?.selectedProfileId !== profile.id) {
        const cfg = await bridge.profiles.select(profile.id);
        applyConfig(cfg);
      }
      await bridge.launch.play(profile.id);
    } catch (err) {
      if (useAppStore.getState().launch.status !== 'error') {
        pushToast('error', 'Не удалось запустить игру', cleanError(err));
      }
    } finally {
      setBusyId(null);
    }
  };

  const openRename = (profile: Profile) => {
    setRenameTarget(profile);
    setRenameValue(profile.name);
  };

  const submitRename = async () => {
    if (!renameTarget) return;
    const value = renameValue.trim();
    if (!value) {
      pushToast('error', 'Введите название сборки');
      return;
    }
    try {
      const cfg = await bridge.profiles.rename(renameTarget.id, value);
      applyConfig(cfg);
      setRenameTarget(null);
      pushToast('success', 'Сборка переименована', value);
    } catch (err) {
      pushToast('error', 'Не удалось переименовать', cleanError(err));
    }
  };

  const openDelete = (profile: Profile) => {
    setDeleteTarget(profile);
    setDeleteFiles(true);
  };

  const submitDelete = async () => {
    if (!deleteTarget) return;
    try {
      const res = await bridge.profiles.delete(deleteTarget.id, deleteFiles);
      applyConfig(res.config);
      pushToast(
        'success',
        'Сборка удалена',
        res.filesDeleted ? `Файлы «${deleteTarget.name}» удалены с диска` : `«${deleteTarget.name}» убрана из списка`,
      );
      setDeleteTarget(null);
    } catch (err) {
      pushToast('error', 'Не удалось удалить сборку', cleanError(err));
    }
  };

  if (!config) return null;

  const deleteBuild =
    deleteTarget && deleteTarget.buildId
      ? config.builds.find((b) => b.id === deleteTarget.buildId || b.profileId === deleteTarget.id) ?? null
      : null;

  return (
    <div className="page">
      <div className="page-head">
        <div className="page-head-titles">
          <div className="page-eyebrow">
            <Compass size={13} />
            Версии и сборки
          </div>
          <h1 className="page-title">
            Библиотека <em>версий</em>
          </h1>
          <p className="page-subtitle">
            Любая версия Minecraft и Fabric Loader — в один клик. Лаунчер сам скачает клиент, библиотеки и ресурсы,
            проверив контрольные суммы.
          </p>
        </div>
        <div className="page-head-actions">
          <button className="btn btn-soft" onClick={() => void onRefresh()} disabled={refreshing}>
            <RefreshCw size={15} className={refreshing ? 'spin' : ''} />
            Обновить каталог
          </button>
        </div>
      </div>

      {/* ------------------------------ My profiles ------------------------------ */}
      <section>
        <div className="section-head">
          <h2 className="section-title">
            <Boxes size={17} />
            Мои сборки
            <span className="count-pill">{profiles.length}</span>
          </h2>
          <span className="section-meta">Выбранная сборка запускается с главного экрана</span>
        </div>

        {profiles.length === 0 ? (
          <div className="glass-panel empty">
            <div className="empty-icon">
              <Boxes size={24} />
            </div>
            <h3>Пока нет ни одной сборки</h3>
            <p>Выберите версию в каталоге ниже — лаунчер скачает всё необходимое и добавит сборку сюда.</p>
          </div>
        ) : (
          <div className="profile-grid">
            {profiles.map((profile) => {
              const active = profile.id === config.selectedProfileId;
              const running = launch.status === 'running' && launch.profileId === profile.id;
              const isBusy = busyId === profile.id && launch.status === 'preparing';
              const build = profile.buildId
                ? config.builds.find((b) => b.id === profile.buildId || b.profileId === profile.id)
                : undefined;
              return (
                <article key={profile.id} className={`profile-card ${active ? 'active' : ''}`}>
                  <div className="profile-card-top">
                    <span
                      className={`profile-icon ${build ? 'build' : profile.loader === 'vanilla' ? 'vanilla' : ''}`}
                    >
                      {build ? (
                        build.kind === 'rp' ? (
                          <Palette size={20} />
                        ) : (
                          <Puzzle size={20} />
                        )
                      ) : profile.loader === 'fabric' ? (
                        <Puzzle size={20} />
                      ) : (
                        <Layers size={20} />
                      )}
                    </span>
                    <div className="profile-card-title">
                      <div className="profile-name" title={profile.name}>
                        {profile.name}
                      </div>
                      <div className="profile-sub">
                        Minecraft {profile.mcVersion}
                        {profile.loader === 'fabric' && profile.loaderVersion ? ` · Fabric ${profile.loaderVersion}` : ''}
                      </div>
                    </div>
                    {active && <span className="chip chip-accent">Выбрана</span>}
                  </div>

                  <div className="profile-chips">
                    <span className={`chip ${profile.loader === 'fabric' ? 'chip-purple' : 'chip-success'}`}>
                      {profile.loader === 'fabric' ? `Fabric ${profile.loaderVersion || ''}`.trim() : 'Vanilla'}
                    </span>
                    {build && (
                      <span className="chip chip-build">
                        <Palette size={11} />
                        {build.kind === 'rp' ? 'RP-сборка' : 'Модпак'} · .{build.format}
                      </span>
                    )}
                    <span className="chip">
                      <Clock size={11} />
                      {profile.lastPlayed ? formatRelative(profile.lastPlayed) : 'Ещё не запускалась'}
                    </span>
                    {!profile.installed && <span className="chip chip-warn">Файлы не найдены</span>}
                    {running && (
                      <span className="chip chip-success">
                        <span className="dot" />
                        Запущена
                      </span>
                    )}
                  </div>

                  <div className="profile-actions">
                    {active ? (
                      running ? (
                        <button
                          className="btn btn-soft btn-sm"
                          onClick={() => {
                            setInstallTarget(null);
                            useAppStore.getState().setLogDrawerOpen(true);
                          }}
                        >
                          <Play size={14} />
                          Показать консоль
                        </button>
                      ) : (
                        <button
                          className="btn btn-primary btn-sm"
                          disabled={launchBusy}
                          onClick={() => void launchProfile(profile)}
                        >
                          {isBusy ? <span className="spinner" style={{ width: 13, height: 13 }} /> : <Play size={13} fill="currentColor" strokeWidth={0} />}
                          {isBusy ? 'Запускается…' : 'Играть'}
                        </button>
                      )
                    ) : (
                      <button
                        className="btn btn-soft btn-sm"
                        disabled={launchBusy}
                        onClick={() => void (running ? selectProfile(profile) : launchProfile(profile))}
                      >
                        <Play size={13} />
                        Запустить
                      </button>
                    )}
                    <button
                      className="btn btn-icon btn-sm"
                      title="Переименовать сборку"
                      onClick={() => openRename(profile)}
                    >
                      <Pencil size={14} />
                    </button>
                    <button
                      className="btn btn-icon btn-sm danger"
                      title="Удалить сборку"
                      onClick={() => openDelete(profile)}
                      disabled={running}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* ------------------------------ Catalog ------------------------------ */}
      <section>
        <div className="section-head">
          <h2 className="section-title">
            <Compass size={17} />
            Каталог версий
            {manifest?.latest?.release && (
              <span className="chip chip-accent" style={{ height: 22 }}>
                Последний релиз · {manifest.latest.release}
              </span>
            )}
          </h2>
        </div>

        <div className="catalog-toolbar">
          <div className="segmented">
            {TYPE_TABS.map((tab) => (
              <button
                key={tab.id}
                className={typeFilter === tab.id ? 'active' : ''}
                onClick={() => setTypeFilter(tab.id)}
              >
                {tab.label}
              </button>
            ))}
          </div>
          <div className={`input-wrap has-clear`}>
            <Search size={15} />
            <input
              className="input"
              placeholder="Поиск версии, например 1.21.11"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
            {query && (
              <button className="input-clear" onClick={() => setQuery('')} aria-label="Очистить поиск">
                <X size={13} />
              </button>
            )}
          </div>
          <span className="section-meta push">Найдено: {filtered.length}</span>
        </div>

        {manifestError && !manifest ? (
          <div className="glass-panel empty">
            <div className="empty-icon" style={{ color: 'var(--danger)' }}>
              <CircleAlert size={24} />
            </div>
            <h3>Не удалось загрузить каталог</h3>
            <p>{manifestError}</p>
            <button className="btn btn-soft" style={{ marginTop: 8 }} onClick={() => void onRefresh()}>
              <RefreshCw size={14} />
              Попробовать снова
            </button>
          </div>
        ) : !manifest ? (
          <div className="version-grid">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="skeleton" style={{ height: 62, borderRadius: 16 }} />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="glass-panel empty">
            <div className="empty-icon">
              <Search size={22} />
            </div>
            <h3>Ничего не найдено</h3>
            <p>Попробуйте изменить запрос или выбрать другой тип версий.</p>
          </div>
        ) : (
          <>
            <div className="version-grid">
              {visible.map((version) => {
                const installed = installedIds.has(version.id);
                const isLatest = version.id === manifest.latest?.release;
                return (
                  <button
                    key={version.id}
                    className="version-row"
                    onClick={() => setInstallTarget(version)}
                    title={`Установить ${version.type === 'release' ? 'Minecraft' : 'версию'} ${version.id}`}
                  >
                    <span className="version-icon">
                      <Box size={18} />
                    </span>
                    <span className="version-info">
                      <span className="version-id">
                        {version.id}
                        {isLatest && <span className="tag-latest">Latest</span>}
                      </span>
                      <span className="version-meta">
                        {versionTypeLabel(version.type)} · {formatDate(version.releaseTime)}
                      </span>
                    </span>
                    {installed ? (
                      <span className="version-action installed">
                        <Check size={13} />
                        Установлена
                      </span>
                    ) : (
                      <span className="version-action">
                        <Download size={13} />
                        Установить
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
            {visible.length < filtered.length && (
              <div className="catalog-foot">
                <button className="btn btn-soft" onClick={() => setVisibleCount((c) => c + 24)}>
                  Показать ещё
                  <span className="kbd" style={{ marginLeft: 2 }}>
                    {filtered.length - visible.length}
                  </span>
                </button>
              </div>
            )}
          </>
        )}
      </section>

      {installTarget && <InstallModal version={installTarget} onClose={() => setInstallTarget(null)} />}

      {renameTarget && (
        <Modal
          title="Переименовать сборку"
          subtitle={renameTarget.name}
          onClose={() => setRenameTarget(null)}
          footer={
            <>
              <button className="btn btn-ghost" onClick={() => setRenameTarget(null)}>
                Отмена
              </button>
              <button className="btn btn-primary" onClick={() => void submitRename()} disabled={!renameValue.trim()}>
                Сохранить
              </button>
            </>
          }
        >
          <label className="field">
            <span className="field-label">Название сборки</span>
            <input
              className="input"
              autoFocus
              value={renameValue}
              maxLength={40}
              onChange={(event) => setRenameValue(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') void submitRename();
              }}
              placeholder="Например, «Выживание с друзьями»"
            />
          </label>
        </Modal>
      )}

      {deleteTarget && (
        <Modal
          title="Удалить сборку?"
          onClose={() => setDeleteTarget(null)}
          footer={
            <>
              <button className="btn btn-ghost" onClick={() => setDeleteTarget(null)}>
                Отмена
              </button>
              <button className="btn btn-danger-solid" onClick={() => void submitDelete()}>
                <Trash2 size={15} />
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
                {deleteBuild ? (
                  <>
                    RP-сборка <b>«{deleteTarget.name}»</b> будет убрана из BritonLauncher вместе со связанным профилем
                    запуска. Аккаунты, настройки и другие сборки это не затронет.
                  </>
                ) : (
                  <>
                    Сборка <b>«{deleteTarget.name}»</b> будет убрана из BritonLauncher. Аккаунты, настройки и моды это
                    не затронет.
                  </>
                )}
              </p>
              <label className="confirm-check">
                <input
                  type="checkbox"
                  checked={deleteFiles}
                  onChange={(event) => setDeleteFiles(event.target.checked)}
                />
                <span>
                  {deleteBuild ? 'Также удалить папку сборки с диска' : 'Также удалить файлы версии с диска'}
                  <span className="muted" style={{ display: 'block', fontSize: 11.5, marginTop: 2 }}>
                    {deleteBuild
                      ? `Папка builds\\${deleteBuild.id} с ресурс-паками, шейдерами, конфигами и модами`
                      : deleteTarget.loader === 'vanilla'
                        ? 'Если от неё зависят Fabric-сборки, файлы сохранятся'
                        : 'Папка versions\\' + deleteTarget.versionId + ' и распакованные библиотеки'}
                  </span>
                </span>
              </label>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
