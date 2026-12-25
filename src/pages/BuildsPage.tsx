import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Boxes,
  Check,
  CircleAlert,
  Download,
  FileArchive,
  FolderOpen,
  HardDrive,
  Image,
  Info,
  Package,
  Palette,
  Play,
  Puzzle,
  RefreshCw,
  Settings,
  SlidersHorizontal,
  Sparkles,
  Terminal,
  Trash2,
  Upload,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { Modal, Toggle } from '../components/ui';
import { bridge, cleanError } from '../lib/bridge';
import { useAppStore } from '../store';
import { formatBytes, formatRelative, plural } from '../lib/format';
import type {
  BuildFile,
  BuildInfo,
  BuildKind,
  BuildPacks,
  LoaderType,
  Profile,
} from '../types';

const PACK_TABS: Array<{
  id: keyof BuildPacks;
  label: string;
  short: string;
  icon: LucideIcon;
  hint: string;
}> = [
  {
    id: 'resourcepacks',
    label: 'Ресурс-паки',
    short: 'Ресурс-паки',
    icon: Image,
    hint: 'Включённые ресурс-паки прописываются в options.txt сборки и попадают в игру.',
  },
  {
    id: 'shaderpacks',
    label: 'Шейдеры',
    short: 'Шейдеры',
    icon: Sparkles,
    hint: 'Переключение шейдеров обновляет config/iris.properties (Iris / Oculus).',
  },
  {
    id: 'mods',
    label: 'Моды',
    short: 'Моды',
    icon: Puzzle,
    hint: 'Отключённые моды переименовываются в .jar.disabled и не загружаются Fabric.',
  },
  {
    id: 'configs',
    label: 'Конфиги',
    short: 'Конфиги',
    icon: Settings,
    hint: 'Верхний уровень папки config. Отключение добавляет файлу суффикс .disabled.',
  },
];

function enabledCount(list: BuildFile[]) {
  return list.filter((file) => file.enabled).length;
}

function kindLabel(kind: BuildKind) {
  return kind === 'rp' ? 'RP-сборка' : 'Модпак';
}

function loaderLabel(loader: LoaderType, loaderVersion: string) {
  if (loader === 'fabric') return `Fabric ${loaderVersion || ''}`.trim();
  return 'Vanilla';
}

function taskCounter(taskId: string) {
  const match = /_(\d+)$/.exec(taskId);
  return match ? Number(match[1]) : 0;
}

export function BuildsPage() {
  const config = useAppStore((s) => s.config);
  const launch = useAppStore((s) => s.launch);
  const tasks = useAppStore((s) => s.tasks);
  const applyConfig = useAppStore((s) => s.applyConfig);
  const pushToast = useAppStore((s) => s.pushToast);

  const [builds, setBuilds] = useState<BuildInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [detailId, setDetailId] = useState<string | null>(null);
  const [detailTab, setDetailTab] = useState<'packs' | 'settings'>('packs');
  const [packTab, setPackTab] = useState<keyof BuildPacks>('resourcepacks');
  const [togglingKey, setTogglingKey] = useState<string | null>(null);

  const [exportTarget, setExportTarget] = useState<BuildInfo | null>(null);
  const [exportFormat, setExportFormat] = useState<'mrpak' | 'zip'>('mrpak');
  const [exporting, setExporting] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<BuildInfo | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [editName, setEditName] = useState('');
  const [editVersion, setEditVersion] = useState('');
  const [editAuthor, setEditAuthor] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editKind, setEditKind] = useState<BuildKind>('rp');
  const [editMc, setEditMc] = useState('');
  const [editLoader, setEditLoader] = useState<LoaderType>('vanilla');
  const [editLoaderVersion, setEditLoaderVersion] = useState('');
  const [saving, setSaving] = useState(false);

  const profiles = config?.profiles ?? [];
  const launchBusy = launch.status === 'preparing' || launch.status === 'running';
  const detailBuild = builds.find((item) => item.id === detailId) ?? null;
  const buildsSignature = (config?.builds ?? [])
    .map((b) => `${b.id}:${b.updatedAt}:${b.name}:${b.profileId}`)
    .join('|');

  const refresh = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const items = await bridge.builds.list();
      setBuilds(items);
      setLoadError(null);
    } catch (err) {
      if (!silent) setLoadError(cleanError(err));
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // Keep the build cards in sync when builds are created, renamed or removed
  // from another page or IPC call (profile delete/rename, import, etc.).
  const buildsSignatureRef = useRef<string | null>(null);
  useEffect(() => {
    if (buildsSignatureRef.current === null) {
      buildsSignatureRef.current = buildsSignature;
      return;
    }
    if (buildsSignatureRef.current === buildsSignature) return;
    buildsSignatureRef.current = buildsSignature;
    void refresh(true);
  }, [buildsSignature, refresh]);

  const activeImport = useMemo(() => {
    const list = Object.values(tasks)
      .filter((task) => task.kind === 'builds' && !task.done)
      .sort((a, b) => taskCounter(a.taskId) - taskCounter(b.taskId));
    return list[list.length - 1] ?? null;
  }, [tasks]);

  const importPercent = Math.max(2, Math.min(100, Math.round(activeImport?.progress ?? (importing ? 2 : 0))));

  const profileFor = useCallback(
    (build: BuildInfo): Profile | undefined =>
      profiles.find((p) => p.buildId === build.id || p.id === build.profileId),
    [profiles],
  );

  const importBuild = async () => {
    if (importing) return;
    let filePath: string | null = null;
    try {
      filePath = await bridge.app.pickFile({
        title: 'Выберите сборку (.mrpak, .mrpack или .zip)',
        filters: [
          { name: 'Сборки BritonLauncher, Modrinth и ZIP-архивы', extensions: ['mrpak', 'mrpack', 'zip'] },
        ],
      });
    } catch (err) {
      pushToast('error', 'Не удалось открыть выбор файла', cleanError(err));
      return;
    }
    if (!filePath) return;
    setImporting(true);
    try {
      const res = await bridge.builds.import(filePath);
      applyConfig(res.config);
      await refresh(true);
      for (const warning of res.warnings ?? []) {
        pushToast('info', 'Импорт завершён с замечанием', warning);
      }
      pushToast(
        'success',
        'Сборка импортирована',
        `${res.build.name} · ${kindLabel(res.build.kind)} · Minecraft ${res.build.mcVersion}${
          res.build.loader === 'fabric' ? ` · Fabric ${res.build.loaderVersion || 'авто'}` : ''
        }`,
      );
    } catch (err) {
      pushToast('error', 'Не удалось импортировать сборку', cleanError(err));
    } finally {
      setImporting(false);
    }
  };

  const launchBuild = async (build: BuildInfo) => {
    if (launchBusy) return;
    const profile = profileFor(build);
    if (!profile) {
      pushToast('error', 'Связанная сборка не найдена', 'Удалите RP-сборку и импортируйте её заново');
      return;
    }
    setBusyId(build.id);
    try {
      if (config?.selectedProfileId !== profile.id) {
        const cfg = await bridge.profiles.select(profile.id);
        applyConfig(cfg);
      }
      await bridge.launch.play(profile.id);
    } catch (err) {
      if (useAppStore.getState().launch.status !== 'error') {
        pushToast('error', 'Не удалось запустить сборку', cleanError(err));
      }
    } finally {
      setBusyId(null);
    }
  };

  const openDetail = (build: BuildInfo) => {
    setDetailId(build.id);
    setDetailTab('packs');
    setPackTab(
      build.packs.resourcepacks.length > 0
        ? 'resourcepacks'
        : build.packs.shaderpacks.length > 0
          ? 'shaderpacks'
          : build.packs.mods.length > 0
            ? 'mods'
            : build.packs.configs.length > 0
              ? 'configs'
              : 'resourcepacks',
    );
    setEditName(build.name);
    setEditVersion(build.version);
    setEditAuthor(build.author);
    setEditDescription(build.description);
    setEditKind(build.kind);
    setEditMc(build.mcVersion);
    setEditLoader(build.loader);
    setEditLoaderVersion(build.loaderVersion);
  };

  const toggleFile = async (build: BuildInfo, category: keyof BuildPacks, file: BuildFile) => {
    const key = `${build.id}:${category}:${file.filename}`;
    if (togglingKey) return;
    setTogglingKey(key);
    try {
      const updated = await bridge.builds.toggle(build.id, category, file.filename, !file.enabled);
      setBuilds((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
    } catch (err) {
      pushToast('error', 'Не удалось переключить файл', cleanError(err));
    } finally {
      setTogglingKey(null);
    }
  };

  const openFolder = async (build: BuildInfo) => {
    try {
      await bridge.builds.openFolder(build.id);
    } catch (err) {
      pushToast('error', 'Не удалось открыть папку сборки', cleanError(err));
    }
  };

  const openExport = (build: BuildInfo) => {
    setExportTarget(build);
    setExportFormat('mrpak');
  };

  const submitExport = async () => {
    if (!exportTarget || exporting) return;
    setExporting(true);
    try {
      const res = await bridge.builds.export(exportTarget.id, exportFormat);
      setExportTarget(null);
      if (res.canceled) return;
      pushToast('success', 'Сборка экспортирована', `${res.path} · ${formatBytes(res.bytes)}`);
    } catch (err) {
      pushToast('error', 'Не удалось экспортировать сборку', cleanError(err));
    } finally {
      setExporting(false);
    }
  };

  const submitDelete = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      const res = await bridge.builds.remove(deleteTarget.id);
      applyConfig(res.config);
      setBuilds((prev) => prev.filter((item) => item.id !== deleteTarget.id));
      if (detailId === deleteTarget.id) setDetailId(null);
      pushToast(
        'success',
        'RP-сборка удалена',
        res.removedFiles
          ? `«${deleteTarget.name}» и её файлы удалены с диска`
          : `«${deleteTarget.name}» убрана из списка`,
      );
      setDeleteTarget(null);
    } catch (err) {
      pushToast('error', 'Не удалось удалить сборку', cleanError(err));
    } finally {
      setDeleting(false);
    }
  };

  const saveSettings = async () => {
    if (!detailBuild || saving) return;
    if (!editName.trim()) {
      pushToast('error', 'Введите название сборки');
      return;
    }
    if (!editMc.trim()) {
      pushToast('error', 'Укажите версию Minecraft');
      return;
    }
    setSaving(true);
    try {
      const res = await bridge.builds.update(detailBuild.id, {
        name: editName.trim(),
        version: editVersion.trim(),
        author: editAuthor.trim(),
        description: editDescription.trim(),
        kind: editKind,
        mcVersion: editMc.trim(),
        loader: editLoader,
        loaderVersion: editLoader === 'fabric' ? editLoaderVersion.trim() : '',
      });
      applyConfig(res.config);
      setBuilds((prev) => prev.map((item) => (item.id === res.build.id ? res.build : item)));
      const baseChanged =
        res.build.mcVersion !== detailBuild.mcVersion ||
        res.build.loader !== detailBuild.loader ||
        res.build.loaderVersion !== detailBuild.loaderVersion;
      pushToast(
        'success',
        'Настройки сборки сохранены',
        baseChanged
          ? 'Версия или загрузчик изменены — файлы игры установятся при следующем запуске'
          : res.build.name,
      );
      setDetailTab('packs');
    } catch (err) {
      pushToast('error', 'Не удалось сохранить настройки', cleanError(err));
    } finally {
      setSaving(false);
    }
  };

  if (!config) return null;

  const runningProfileId = launch.status === 'running' || launch.status === 'preparing' ? launch.profileId : undefined;
  const currentPackMeta = PACK_TABS.find((tab) => tab.id === packTab) ?? PACK_TABS[0];
  const CurrentPackIcon = currentPackMeta.icon;

  return (
    <div className="page builds-page">
      <div className="page-head">
        <div className="page-head-titles">
          <div className="page-eyebrow">
            <Palette size={13} />
            Ресурс-паки, шейдеры и моды
          </div>
          <h1 className="page-title">
            RP-<em>сборки</em>
          </h1>
          <p className="page-subtitle">
            Импортируйте готовые наборы ресурс-паков, шейдеров, конфигов и модов в форматах .mrpak, .mrpack и .zip.
            Лаунчер распакует файлы, подключит паки в options.txt и подготовит Fabric для запуска.
          </p>
        </div>
        <div className="page-head-actions">
          <button className="btn btn-ghost" onClick={() => void refresh()} disabled={loading}>
            <RefreshCw size={15} className={loading ? 'spin' : ''} />
            Обновить
          </button>
          <button className="btn btn-primary" onClick={() => void importBuild()} disabled={importing}>
            {importing ? <span className="spinner" style={{ width: 14, height: 14 }} /> : <Upload size={16} />}
            {importing ? 'Импортируем…' : 'Импортировать сборку'}
          </button>
        </div>
      </div>

      <div className="builds-hint">
        <div className="builds-hint-item">
          <span className="builds-hint-badge">.mrpak</span>
          <span>
            <b>Формат BritonLauncher</b>
            <small>Манифест сборки, версия и загрузчик внутри архива</small>
          </span>
        </div>
        <div className="builds-hint-item">
          <span className="builds-hint-badge">.mrpack</span>
          <span>
            <b>Сборки Modrinth</b>
            <small>Скачивание файлов по ссылкам и проверка SHA-1</small>
          </span>
        </div>
        <div className="builds-hint-item">
          <span className="builds-hint-badge">.zip</span>
          <span>
            <b>Любой архив</b>
            <small>resourcepacks, shaderpacks, mods, config или один пак</small>
          </span>
        </div>
        <div className="builds-hint-item">
          <span className="builds-hint-badge accent">
            <Sparkles size={13} />
          </span>
          <span>
            <b>Автонастройка</b>
            <small>options.txt и iris.properties создаются и синхронизируются сами</small>
          </span>
        </div>
      </div>

      {(importing || activeImport) && (
        <div className="glass-panel build-import-panel">
          <div className="build-import-ring" style={{ ['--p' as string]: importPercent }}>
            <span>
              {importPercent}
              <small>%</small>
            </span>
          </div>
          <div className="build-import-info">
            <div className="build-import-title">
              <span className="spinner" style={{ width: 12, height: 12 }} />
              Импорт сборки
              {activeImport?.fileName || activeImport?.label ? ` · ${activeImport.fileName || activeImport.label}` : ''}
            </div>
            <div className="build-import-msg">
              {activeImport?.message || 'Подготовка к импорту…'}
            </div>
            <div className="progress">
              <div className="progress-bar" style={{ width: `${importPercent}%` }} />
            </div>
            <div className="build-import-foot">
              Сборка появится в списке после распаковки. Не закрывайте лаунчер во время импорта.
            </div>
          </div>
        </div>
      )}

      <section>
        <div className="section-head">
          <h2 className="section-title">
            <Boxes size={17} />
            Импортированные сборки
            <span className="count-pill">{builds.length}</span>
          </h2>
          <span className="section-meta">Каждая RP-сборка запускается в собственной папке builds\&lt;id&gt;</span>
        </div>

        {loading ? (
          <div className="build-grid">
            {Array.from({ length: 3 }).map((_, i) => (
              <div key={i} className="skeleton" style={{ height: 252, borderRadius: 22 }} />
            ))}
          </div>
        ) : loadError ? (
          <div className="glass-panel empty">
            <div className="empty-icon" style={{ color: 'var(--danger)' }}>
              <CircleAlert size={24} />
            </div>
            <h3>Не удалось загрузить список сборок</h3>
            <p>{loadError}</p>
            <button className="btn btn-soft" style={{ marginTop: 8 }} onClick={() => void refresh()}>
              <RefreshCw size={14} />
              Попробовать снова
            </button>
          </div>
        ) : builds.length === 0 ? (
          <div className="glass-panel empty build-empty">
            <div className="empty-icon">
              <Palette size={24} />
            </div>
            <h3>Пока нет RP-сборок</h3>
            <p>
              Импортируйте .mrpak, .mrpack или .zip с ресурс-паками, шейдерами, конфигами и модами — лаунчер сам
              распакует файлы, настроит подключение паков и подготовит Fabric.
            </p>
            <button className="btn btn-primary" style={{ marginTop: 8 }} onClick={() => void importBuild()} disabled={importing}>
              <Upload size={15} />
              Импортировать сборку
            </button>
          </div>
        ) : (
          <div className="build-grid">
            {builds.map((build) => {
              const profile = profileFor(build);
              const active = Boolean(profile && profile.id === config.selectedProfileId);
              const running = Boolean(profile && runningProfileId === profile.id);
              const isBusy = busyId === build.id && launch.status === 'preparing';
              const totalPacks =
                build.packs.resourcepacks.length +
                build.packs.shaderpacks.length +
                build.packs.mods.length +
                build.packs.configs.length;
              return (
                <article key={build.id} className={`build-card ${active ? 'active' : ''}`}>
                  <div className="build-card-top">
                    <span className={`build-icon ${build.kind === 'rp' ? 'rp' : 'modpack'}`}>
                      {build.kind === 'rp' ? <Palette size={22} /> : <Boxes size={22} />}
                    </span>
                    <div className="build-card-title">
                      <div className="build-name" title={build.name}>
                        {build.name}
                      </div>
                      <div className="build-sub" title={build.sourceName || build.gameDir}>
                        {build.sourceName || build.gameDir}
                      </div>
                    </div>
                    {active && <span className="chip chip-accent">Выбрана</span>}
                  </div>

                  {build.description && <p className="build-desc">{build.description}</p>}

                  <div className="build-chips">
                    <span className={`chip ${build.kind === 'rp' ? 'chip-purple' : 'chip-blue'}`}>
                      {kindLabel(build.kind)}
                    </span>
                    <span className="chip">.{build.format}</span>
                    <span className={`chip ${build.loader === 'fabric' ? 'chip-purple' : 'chip-success'}`}>
                      {loaderLabel(build.loader, build.loaderVersion)}
                    </span>
                    <span className="chip">MC {build.mcVersion}</span>
                    {build.version && <span className="chip">v{build.version}</span>}
                    <span className="chip">
                      <HardDrive size={11} />
                      {formatBytes(build.sizeBytes)}
                    </span>
                    {build.installed ? (
                      <span className="chip chip-success">
                        <Check size={11} />
                        Файлы готовы
                      </span>
                    ) : (
                      <span className="chip chip-warn">Установится при запуске</span>
                    )}
                    {!build.exists && <span className="chip chip-danger">Папка не найдена</span>}
                    {running && (
                      <span className="chip chip-success">
                        <span className="dot" />
                        Запущена
                      </span>
                    )}
                  </div>

                  <div className="build-stats">
                    {PACK_TABS.map((tab) => {
                      const Icon = tab.icon;
                      const list = build.packs[tab.id];
                      return (
                        <div key={tab.id} className={`build-stat ${list.length === 0 ? 'is-empty' : ''}`}>
                          <Icon size={15} />
                          <span className="build-stat-value">
                            <b>{enabledCount(list)}</b>
                            <em>/{list.length}</em>
                          </span>
                          <span className="build-stat-label">{tab.short}</span>
                        </div>
                      );
                    })}
                  </div>

                  <div className="build-card-foot">
                    {running ? (
                      <button
                        className="btn btn-soft btn-sm"
                        title="Открыть консоль"
                        onClick={() => useAppStore.getState().setLogDrawerOpen(true)}
                      >
                        <Terminal size={13} />
                        Консоль
                      </button>
                    ) : (
                      <button
                        className="btn btn-primary btn-sm"
                        disabled={launchBusy || !build.exists}
                        onClick={() => void launchBuild(build)}
                        title={!build.exists ? 'Папка сборки не найдена на диске' : 'Запустить сборку'}
                      >
                        {isBusy ? (
                          <span className="spinner" style={{ width: 13, height: 13 }} />
                        ) : (
                          <Play size={13} fill="currentColor" strokeWidth={0} />
                        )}
                        {isBusy ? 'Запускается…' : 'Играть'}
                      </button>
                    )}
                    <button className="btn btn-soft btn-sm" onClick={() => openDetail(build)}>
                      <SlidersHorizontal size={13} />
                      Настроить
                      {totalPacks > 0 && <span className="kbd">{totalPacks}</span>}
                    </button>
                    <button
                      className="btn btn-icon btn-sm"
                      title="Открыть папку сборки"
                      onClick={() => void openFolder(build)}
                    >
                      <FolderOpen size={14} />
                    </button>
                    <button
                      className="btn btn-icon btn-sm"
                      title="Экспортировать сборку"
                      onClick={() => openExport(build)}
                    >
                      <Download size={14} />
                    </button>
                    <button
                      className="btn btn-icon btn-sm danger"
                      title="Удалить сборку"
                      disabled={running}
                      onClick={() => setDeleteTarget(build)}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>

                  <div className="build-card-meta">
                    <span>
                      {profile?.lastPlayed
                        ? `Запускали ${formatRelative(profile.lastPlayed).toLowerCase()}`
                        : 'Ещё не запускалась'}
                    </span>
                    <span>
                      {totalPacks} {plural(totalPacks, 'файл', 'файла', 'файлов')} в сборке
                    </span>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* --------------------------- Details modal --------------------------- */}
      {detailBuild && (
        <Modal
          wide
          title={detailBuild.name}
          subtitle={`${kindLabel(detailBuild.kind)} · .${detailBuild.format}${
            detailBuild.sourceName ? ` · ${detailBuild.sourceName}` : ''
          } · ${formatBytes(detailBuild.sizeBytes)}`}
          onClose={() => setDetailId(null)}
          footer={
            detailTab === 'packs' ? (
              <>
                <button className="btn btn-ghost" onClick={() => void openFolder(detailBuild)}>
                  <FolderOpen size={15} />
                  Открыть папку
                </button>
                <span className="push" />
                <button className="btn btn-soft" onClick={() => openExport(detailBuild)}>
                  <Download size={15} />
                  Экспортировать
                </button>
                <button className="btn btn-primary" onClick={() => setDetailId(null)}>
                  Готово
                </button>
              </>
            ) : (
              <>
                <button className="btn btn-ghost" onClick={() => setDetailTab('packs')} disabled={saving}>
                  Отмена
                </button>
                <button className="btn btn-primary" onClick={() => void saveSettings()} disabled={saving}>
                  {saving ? <span className="spinner" style={{ width: 13, height: 13 }} /> : null}
                  Сохранить настройки
                </button>
              </>
            )
          }
        >
          <div className="build-detail-tabs">
            <div className="segmented">
              <button className={detailTab === 'packs' ? 'active' : ''} onClick={() => setDetailTab('packs')}>
                <Package size={14} />
                Содержимое
              </button>
              <button className={detailTab === 'settings' ? 'active' : ''} onClick={() => setDetailTab('settings')}>
                <SlidersHorizontal size={14} />
                Настройки сборки
              </button>
            </div>
            <div className="build-detail-chips">
              <span className="chip">
                MC {detailBuild.mcVersion}
              </span>
              <span className={`chip ${detailBuild.loader === 'fabric' ? 'chip-purple' : 'chip-success'}`}>
                {loaderLabel(detailBuild.loader, detailBuild.loaderVersion)}
              </span>
              {detailBuild.installed ? (
                <span className="chip chip-success">
                  <Check size={11} />
                  Файлы игры готовы
                </span>
              ) : (
                <span className="chip chip-warn">Установится при первом запуске</span>
              )}
            </div>
          </div>

          {detailTab === 'packs' ? (
            <>
              <div className="build-pack-tabs">
                {PACK_TABS.map((tab) => {
                  const Icon = tab.icon;
                  const list = detailBuild.packs[tab.id];
                  return (
                    <button
                      key={tab.id}
                      className={`build-pack-tab ${packTab === tab.id ? 'active' : ''}`}
                      onClick={() => setPackTab(tab.id)}
                    >
                      <Icon size={15} />
                      <span>{tab.label}</span>
                      <i>
                        {enabledCount(list)}/{list.length}
                      </i>
                    </button>
                  );
                })}
              </div>

              <div className="install-note build-pack-hint">
                <Info size={15} />
                <span>{currentPackMeta.hint}</span>
              </div>

              {detailBuild.packs[packTab].length === 0 ? (
                <div className="build-files-empty">
                  <CurrentPackIcon size={22} />
                  <span>В этой категории пока нет файлов</span>
                </div>
              ) : (
                <div className="build-file-list">
                  {detailBuild.packs[packTab].map((file) => {
                    const key = `${detailBuild.id}:${packTab}:${file.filename}`;
                    const busy = togglingKey === key;
                    return (
                      <div key={file.filename} className={`build-file ${file.enabled ? '' : 'is-off'}`}>
                        <span className="build-file-icon">
                          <CurrentPackIcon size={16} />
                        </span>
                        <span className="build-file-info">
                          <span className="build-file-name" title={file.filename}>
                            {file.filename}
                          </span>
                          <span className="build-file-meta">
                            {formatBytes(file.size)} · {file.enabled ? 'включён' : 'отключён'}
                          </span>
                        </span>
                        {busy && <span className="spinner" style={{ width: 13, height: 13 }} />}
                        <Toggle
                          checked={file.enabled}
                          disabled={Boolean(togglingKey)}
                          label={`${file.enabled ? 'Отключить' : 'Включить'} ${file.filename}`}
                          onChange={() => void toggleFile(detailBuild, packTab, file)}
                        />
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          ) : (
            <div className="build-settings-form">
              <div className="form-row-2">
                <label className="field">
                  <span className="field-label">Название сборки</span>
                  <input
                    className="input"
                    value={editName}
                    maxLength={80}
                    onChange={(event) => setEditName(event.target.value)}
                    placeholder="Например, «FreshVanilla HMI»"
                  />
                </label>
                <label className="field">
                  <span className="field-label">Версия сборки</span>
                  <input
                    className="input"
                    value={editVersion}
                    maxLength={60}
                    onChange={(event) => setEditVersion(event.target.value)}
                    placeholder="1.0.0"
                  />
                </label>
              </div>

              <div className="form-row-2">
                <label className="field">
                  <span className="field-label">Автор</span>
                  <input
                    className="input"
                    value={editAuthor}
                    maxLength={80}
                    onChange={(event) => setEditAuthor(event.target.value)}
                    placeholder="Необязательно"
                  />
                </label>
                <div className="field">
                  <span className="field-label">Тип сборки</span>
                  <div className="segmented build-segmented">
                    <button
                      type="button"
                      className={editKind === 'rp' ? 'active' : ''}
                      onClick={() => setEditKind('rp')}
                    >
                      <Palette size={13} />
                      RP-сборка
                    </button>
                    <button
                      type="button"
                      className={editKind === 'modpack' ? 'active' : ''}
                      onClick={() => setEditKind('modpack')}
                    >
                      <Boxes size={13} />
                      Модпак
                    </button>
                  </div>
                </div>
              </div>

              <div className="form-row-2">
                <label className="field">
                  <span className="field-label">Версия Minecraft</span>
                  <input
                    className="input"
                    value={editMc}
                    maxLength={40}
                    onChange={(event) => setEditMc(event.target.value)}
                    placeholder="1.21.11"
                  />
                </label>
                <div className="field">
                  <span className="field-label">Загрузчик</span>
                  <div className="segmented build-segmented">
                    <button
                      type="button"
                      className={editLoader === 'vanilla' ? 'active' : ''}
                      onClick={() => setEditLoader('vanilla')}
                    >
                      Vanilla
                    </button>
                    <button
                      type="button"
                      className={editLoader === 'fabric' ? 'active' : ''}
                      onClick={() => setEditLoader('fabric')}
                    >
                      Fabric
                    </button>
                  </div>
                </div>
              </div>

              {editLoader === 'fabric' && (
                <label className="field">
                  <span className="field-label">Fabric Loader</span>
                  <input
                    className="input"
                    value={editLoaderVersion}
                    maxLength={60}
                    onChange={(event) => setEditLoaderVersion(event.target.value)}
                    placeholder="Например, 0.18.4 — можно оставить пустым для автоподбора"
                  />
                  <span className="field-hint">
                    Если оставить поле пустым, стабильная версия Fabric Loader подберётся автоматически при запуске.
                  </span>
                </label>
              )}

              <label className="field">
                <span className="field-label">Описание</span>
                <textarea
                  className="textarea"
                  rows={3}
                  value={editDescription}
                  maxLength={2000}
                  onChange={(event) => setEditDescription(event.target.value)}
                  placeholder="Краткое описание сборки"
                />
              </label>

              <div className="install-note">
                <Info size={15} />
                <span>
                  Смена версии Minecraft или загрузчика сбрасывает готовность базовых файлов — при следующем запуске
                  лаунчер скачает нужную версию и Fabric заново. Содержимое сборки при этом сохраняется.
                </span>
              </div>
            </div>
          )}
        </Modal>
      )}

      {/* --------------------------- Export modal --------------------------- */}
      {exportTarget && (
        <Modal
          title="Экспортировать сборку"
          subtitle={exportTarget.name}
          onClose={() => {
            if (!exporting) setExportTarget(null);
          }}
          footer={
            <>
              <button className="btn btn-ghost" onClick={() => setExportTarget(null)} disabled={exporting}>
                Отмена
              </button>
              <button className="btn btn-primary" onClick={() => void submitExport()} disabled={exporting}>
                {exporting ? <span className="spinner" style={{ width: 13, height: 13 }} /> : <Download size={15} />}
                {exporting ? 'Сохраняем…' : `Экспортировать .${exportFormat}`}
              </button>
            </>
          }
        >
          <div className="export-options">
            <button
              type="button"
              className={`export-option ${exportFormat === 'mrpak' ? 'active' : ''}`}
              onClick={() => setExportFormat('mrpak')}
            >
              <span className="export-option-icon">
                <FileArchive size={20} />
              </span>
              <span className="export-option-info">
                <span className="export-option-name">.mrpak — формат BritonLauncher</span>
                <span className="export-option-desc">
                  Родной формат с манифестом briton.build.json: название, версия, автор, Minecraft, загрузчик и все
                  файлы сборки. Импортируется обратно в один клик.
                </span>
              </span>
              <span className="radio-dot">
                <Check size={10} strokeWidth={3.5} />
              </span>
            </button>
            <button
              type="button"
              className={`export-option ${exportFormat === 'zip' ? 'active' : ''}`}
              onClick={() => setExportFormat('zip')}
            >
              <span className="export-option-icon">
                <Package size={20} />
              </span>
              <span className="export-option-info">
                <span className="export-option-name">.zip — обычный архив</span>
                <span className="export-option-desc">
                  Только содержимое сборки: resourcepacks, shaderpacks, config, mods и options.txt. Удобно для обмена
                  или ручной установки.
                </span>
              </span>
              <span className="radio-dot">
                <Check size={10} strokeWidth={3.5} />
              </span>
            </button>
          </div>
          <div className="install-note" style={{ marginTop: 14 }}>
            <Info size={15} />
            <span>
              В экспорт не попадают логи, скриншоты, сохранения мира, библиотеки и файлы версий. Отключённые файлы
              сохраняют суффикс .disabled.
            </span>
          </div>
        </Modal>
      )}

      {/* --------------------------- Delete modal --------------------------- */}
      {deleteTarget && (
        <Modal
          title="Удалить RP-сборку?"
          onClose={() => {
            if (!deleting) setDeleteTarget(null);
          }}
          footer={
            <>
              <button className="btn btn-ghost" onClick={() => setDeleteTarget(null)} disabled={deleting}>
                Отмена
              </button>
              <button className="btn btn-danger-solid" onClick={() => void submitDelete()} disabled={deleting}>
                {deleting ? <span className="spinner" style={{ width: 13, height: 13 }} /> : <Trash2 size={15} />}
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
                Сборка <b>«{deleteTarget.name}»</b>, связанный профиль запуска и папка{' '}
                <b>
                  builds\{deleteTarget.id}
                </b>{' '}
                с ресурс-паками, шейдерами, конфигами и модами будут удалены без возможности восстановления.
              </p>
              <p className="confirm-text" style={{ marginTop: 8, color: 'var(--muted)', fontSize: 12.5 }}>
                Общие файлы Minecraft и другие сборки останутся на месте. Если нужна копия — сначала экспортируйте
                сборку в .mrpak.
              </p>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
