import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Box,
  Check,
  CircleAlert,
  CircleCheck,
  Info,
  Play,
  Puzzle,
  RefreshCw,
} from 'lucide-react';
import { Modal } from './ui';
import { bridge, cleanError } from '../lib/bridge';
import { useAppStore } from '../store';
import { formatDate, versionTypeLabel } from '../lib/format';
import type { FabricLoader, LoaderType, Profile, VersionSummary } from '../types';

interface InstallModalProps {
  version: VersionSummary;
  onClose: () => void;
}

const STEP_ORDER = ['metadata', 'client', 'libraries', 'assets', 'fabric', 'finalize'] as const;

export function InstallModal({ version, onClose }: InstallModalProps) {
  const tasks = useAppStore((s) => s.tasks);
  const applyConfig = useAppStore((s) => s.applyConfig);
  const pushToast = useAppStore((s) => s.pushToast);

  const [loader, setLoader] = useState<LoaderType>(version.type === 'release' ? 'fabric' : 'vanilla');
  const [loaders, setLoaders] = useState<FabricLoader[] | null>(null);
  const [loadersLoading, setLoadersLoading] = useState(false);
  const [loadersError, setLoadersError] = useState<string | null>(null);
  const [loaderVersion, setLoaderVersion] = useState('');
  const [customName, setCustomName] = useState<string | null>(null);
  const [phase, setPhase] = useState<'form' | 'installing' | 'success'>('form');
  const [error, setError] = useState<string | null>(null);
  const [installedProfile, setInstalledProfile] = useState<Profile | null>(null);

  const defaultName = loader === 'fabric' ? `Fabric ${version.id}` : `Minecraft ${version.id}`;
  const profileName = customName ?? defaultName;
  const fabricUnavailable = loaders !== null && loaders.length === 0;

  const loadFabricLoaders = useCallback(async () => {
    setLoadersLoading(true);
    setLoadersError(null);
    try {
      const list = await bridge.versions.fabricLoaders(version.id);
      setLoaders(list);
      if (list.length > 0) {
        setLoaderVersion((prev) => prev || (list.find((l) => l.stable)?.version ?? list[0].version));
      }
      return list;
    } catch (err) {
      setLoadersError(cleanError(err));
      setLoaders(null);
      return null;
    } finally {
      setLoadersLoading(false);
    }
  }, [version.id]);

  useEffect(() => {
    if (version.type === 'release' && loaders === null && !loadersLoading && !loadersError) {
      void loadFabricLoaders().then((list) => {
        if (list && list.length === 0) setLoader('vanilla');
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const pickLoader = (next: LoaderType) => {
    if (next === 'fabric') {
      if (fabricUnavailable) return;
      if (loaders === null && !loadersLoading && !loadersError) void loadFabricLoaders();
    }
    setLoader(next);
  };

  const activeTask = useMemo(() => {
    if (phase !== 'installing') return null;
    const list = Object.values(tasks)
      .filter((t) => t.kind === 'install' && !t.done && t.mcVersion === version.id)
      .sort((a, b) => Number(a.taskId.split('_').pop()) - Number(b.taskId.split('_').pop()));
    return list[list.length - 1] ?? null;
  }, [tasks, phase, version.id]);

  const percent = Math.max(2, Math.min(100, Math.round(activeTask?.progress ?? 2)));
  const message = activeTask?.message || 'Подготовка к установке…';
  const phaseId = activeTask?.phase || 'metadata';

  const steps = useMemo(
    () => [
      { id: 'metadata', label: 'Метаданные' },
      { id: 'client', label: 'Клиент' },
      { id: 'libraries', label: 'Библиотеки' },
      { id: 'assets', label: 'Ресурсы' },
      ...(loader === 'fabric' ? [{ id: 'fabric', label: 'Fabric Loader' }] : []),
      { id: 'finalize', label: 'Завершение' },
    ],
    [loader],
  );
  const currentStep = Math.max(0, STEP_ORDER.indexOf(phaseId as (typeof STEP_ORDER)[number]));

  const requestClose = () => {
    if (phase === 'installing') return;
    onClose();
  };

  const install = async () => {
    if (loader === 'fabric' && (!loaderVersion || fabricUnavailable)) return;
    setError(null);
    setPhase('installing');
    try {
      const response = await bridge.versions.install({
        mcVersion: version.id,
        loader,
        loaderVersion: loader === 'fabric' ? loaderVersion : '',
        profileName: profileName.trim() || undefined,
      });
      applyConfig(response.config);
      setInstalledProfile(response.profile);
      setPhase('success');
      pushToast('success', 'Сборка установлена', `${response.profile.name} готова к запуску`);
    } catch (err) {
      const msg = cleanError(err);
      setError(msg);
      setPhase('form');
      pushToast('error', 'Не удалось установить сборку', msg);
    }
  };

  const playNow = async () => {
    if (!installedProfile) return;
    const profileId = installedProfile.id;
    onClose();
    try {
      await bridge.launch.play(profileId);
    } catch (err) {
      if (useAppStore.getState().launch.status !== 'error') {
        pushToast('error', 'Не удалось запустить игру', cleanError(err));
      }
    }
  };

  const typeChipClass =
    version.type === 'release' ? 'chip-success' : version.type === 'snapshot' ? 'chip-warn' : 'chip';

  return (
    <Modal
      title={phase === 'success' ? 'Сборка готова' : 'Новая сборка'}
      subtitle={
        phase === 'success'
          ? 'Осталось только нажать «Играть»'
          : phase === 'installing'
            ? 'Файлы загружаются в папку игры'
            : 'Лаунчер скачает клиент, библиотеки и ресурсы'
      }
      onClose={requestClose}
      footer={
        phase === 'form' ? (
          <>
            <button className="btn btn-ghost" onClick={requestClose}>
              Отмена
            </button>
            <button
              className="btn btn-primary"
              onClick={() => void install()}
              disabled={loader === 'fabric' && (!loaderVersion || loadersLoading || fabricUnavailable)}
            >
              <Box size={16} />
              Установить
            </button>
          </>
        ) : phase === 'success' && installedProfile ? (
          <>
            <button className="btn btn-ghost" onClick={onClose}>
              Готово
            </button>
            <button className="btn btn-primary" onClick={() => void playNow()}>
              <Play size={15} fill="currentColor" strokeWidth={0} />
              Играть сейчас
            </button>
          </>
        ) : (
          <span className="field-hint" style={{ marginRight: 'auto' }}>
            Установка продолжится, даже если закрыть окно — прогресс виден в консоли.
          </span>
        )
      }
    >
      {phase === 'installing' ? (
        <div className="install-progress">
          <div className="install-progress-ring" style={{ ['--p' as string]: percent }}>
            <span>
              {percent}
              <small>%</small>
            </span>
          </div>
          <div className="install-progress-title">
            {loader === 'fabric' ? 'Fabric' : 'Minecraft'} {version.id}
          </div>
          <div className="install-progress-msg">{message}</div>
          <div className="progress">
            <div className="progress-bar" style={{ width: `${percent}%` }} />
          </div>
          <div className="install-steps">
            {steps.map((step, index) => {
              const done = currentStep > index || phaseId === 'done';
              const active = !done && currentStep === index;
              return (
                <span key={step.id} className={`install-step ${done ? 'done' : active ? 'active' : ''}`}>
                  {done ? <Check size={11} /> : active ? <span className="spinner" style={{ width: 10, height: 10 }} /> : null}
                  {step.label}
                </span>
              );
            })}
          </div>
        </div>
      ) : phase === 'success' && installedProfile ? (
        <div className="install-success">
          <div className="install-success-icon">
            <CircleCheck size={38} />
          </div>
          <h3>{installedProfile.name}</h3>
          <p>
            Minecraft {installedProfile.mcVersion}
            {installedProfile.loader === 'fabric' && installedProfile.loaderVersion
              ? ` · Fabric ${installedProfile.loaderVersion}`
              : ' · Vanilla'}{' '}
            установлена и выбрана на главной. Можно подключать моды и запускать игру.
          </p>
        </div>
      ) : (
        <>
          <div className="install-version-card">
            <span className="icon-badge">
              <Box size={21} />
            </span>
            <div>
              <div className="install-version-name">Minecraft {version.id}</div>
              <div className="install-version-meta">
                <span className={`chip ${typeChipClass}`} style={{ height: 20, fontSize: 10.5 }}>
                  {versionTypeLabel(version.type)}
                </span>
                <span>выпущена {formatDate(version.releaseTime)}</span>
              </div>
            </div>
          </div>

          <div className="field">
            <span className="field-label">Загрузчик</span>
            <div className="loader-options">
              <button
                type="button"
                className={`loader-option vanilla ${loader === 'vanilla' ? 'active' : ''}`}
                onClick={() => pickLoader('vanilla')}
              >
                <span className="loader-option-icon">
                  <Box size={18} />
                </span>
                <span>
                  <span className="loader-option-name">Vanilla</span>
                  <span className="loader-option-desc">Чистая игра без модов — как задумано Mojang</span>
                </span>
                <span className="radio-dot">
                  <Check size={10} strokeWidth={3.5} />
                </span>
              </button>
              <button
                type="button"
                className={`loader-option fabric ${loader === 'fabric' ? 'active' : ''}`}
                onClick={() => pickLoader('fabric')}
                disabled={fabricUnavailable || (loadersLoading && loaders === null)}
              >
                <span className="loader-option-icon">
                  <Puzzle size={18} />
                </span>
                <span>
                  <span className="loader-option-name">Fabric</span>
                  <span className="loader-option-desc">
                    {fabricUnavailable
                      ? 'Эта версия Fabric не поддерживается'
                      : 'Моды, шейдеры и оптимизация — рекомендуется'}
                  </span>
                </span>
                <span className="radio-dot">
                  <Check size={10} strokeWidth={3.5} />
                </span>
              </button>
            </div>
          </div>

          <div className="install-form">
            <div className="form-row-2">
              <label className="field">
                <span className="field-label">Название сборки</span>
                <input
                  className="input"
                  value={profileName}
                  maxLength={40}
                  onChange={(event) => setCustomName(event.target.value)}
                  placeholder={defaultName}
                />
              </label>
              {loader === 'fabric' ? (
                <div className="field">
                  <span className="field-label">Fabric Loader</span>
                  {loadersLoading ? (
                    <div className="select">
                      <select disabled>
                        <option>Загружаем версии…</option>
                      </select>
                    </div>
                  ) : loadersError ? (
                    <button className="btn btn-soft" onClick={() => void loadFabricLoaders()}>
                      <RefreshCw size={14} />
                      Повторить
                    </button>
                  ) : (
                    <div className="select">
                      <select value={loaderVersion} onChange={(event) => setLoaderVersion(event.target.value)}>
                        {(loaders ?? []).map((item) => (
                          <option key={item.version} value={item.version}>
                            {item.version}
                            {item.stable ? ' · стабильная' : ' · бета'}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>
              ) : (
                <div className="field">
                  <span className="field-label">Java</span>
                  <div className="input" style={{ display: 'flex', alignItems: 'center', color: 'var(--muted)', cursor: 'default' }}>
                    Подберётся автоматически
                  </div>
                </div>
              )}
            </div>

            {loadersError && loader === 'fabric' && (
              <div className="install-note error">
                <CircleAlert size={15} />
                <span>Не удалось получить список Fabric: {loadersError}</span>
              </div>
            )}
            {error && (
              <div className="install-note error">
                <CircleAlert size={15} />
                <span>{error}</span>
              </div>
            )}
            <div className="install-note">
              <Info size={15} />
              <span>
                {loader === 'fabric'
                  ? 'Сначала загрузится базовая версия Minecraft, затем подключится Fabric Loader. После установки станут доступны моды с Modrinth.'
                  : 'Клиент, библиотеки и ресурсы будут проверены по контрольным суммам. При первом запуске лаунчер сам скачает подходящую Java.'}
              </span>
            </div>
          </div>
        </>
      )}
    </Modal>
  );
}
