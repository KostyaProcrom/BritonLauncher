import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  BadgeCheck,
  CalendarDays,
  Check,
  ChevronDown,
  Clock,
  Coffee,
  Crown,
  Download,
  FolderOpen,
  LayoutGrid,
  Lock,
  MemoryStick,
  Palette,
  Play,
  Plus,
  Puzzle,
  Rotate3d,
  Sparkles,
  Square,
  Terminal,
  User,
} from 'lucide-react';
import { bridge, cleanError } from '../lib/bridge';
import { useAppStore, selectHomeTask } from '../store';
import {
  formatClock,
  formatRelative,
  loaderLabel,
  plural,
  ramLabel,
} from '../lib/format';
import { VoxelScene } from '../components/VoxelScene';
import { SkinModel } from '../components/SkinModel';
import type { Profile } from '../types';

function greeting() {
  const h = new Date().getHours();
  if (h < 5) return 'Доброй ночи';
  if (h < 12) return 'Доброе утро';
  if (h < 18) return 'Добрый день';
  return 'Добрый вечер';
}

function prettyUuid(uuid: string) {
  const hex = String(uuid || '').replace(/-/g, '');
  if (hex.length !== 32) return uuid;
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function loaderName(loader: string) {
  return loader === 'fabric' ? 'Fabric' : loader === 'vanilla' ? 'Vanilla' : loaderLabel(loader);
}

export function HomePage() {
  const config = useAppStore((s) => s.config);
  const launch = useAppStore((s) => s.launch);
  const manifest = useAppStore((s) => s.manifest);
  const javaList = useAppStore((s) => s.javaList);
  const paths = useAppStore((s) => s.paths);
  const licensed = useAppStore((s) => s.license?.active === true);
  const setPage = useAppStore((s) => s.setPage);
  const applyConfig = useAppStore((s) => s.applyConfig);
  const setLogDrawerOpen = useAppStore((s) => s.setLogDrawerOpen);
  const setAccountModalOpen = useAppStore((s) => s.setAccountModalOpen);
  const pushToast = useAppStore((s) => s.pushToast);
  const task = useAppStore(selectHomeTask);

  const [menuOpen, setMenuOpen] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const cardRef = useRef<HTMLDivElement>(null);

  const profiles = config?.profiles ?? [];
  const builds = config?.builds ?? [];
  const linkedBuild = (profile: Profile) =>
    builds.find((b) => b.id === profile.buildId || b.profileId === profile.id);
  const selectedProfile =
    profiles.find((p) => p.id === config?.selectedProfileId) ??
    profiles.find((p) => p.installed) ??
    profiles[0] ??
    null;
  const selectedBuild = selectedProfile ? linkedBuild(selectedProfile) : undefined;
  const account = config?.accounts.find((a) => a.id === config?.selectedAccountId) ?? config?.accounts[0];
  const installedCount = profiles.filter((p) => p.installed).length;

  const isPreparing = launch.status === 'preparing' || (Boolean(task) && launch.status !== 'running');
  const isRunning = launch.status === 'running';
  const percent = Math.max(0, Math.min(100, Math.round(task?.progress ?? 0)));

  useEffect(() => {
    if (!isRunning) return;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [isRunning, launch.startedAt]);

  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (event: PointerEvent) => {
      if (cardRef.current && !cardRef.current.contains(event.target as Node)) setMenuOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  const bestJava = useMemo(() => {
    return javaList.find((j) => j.major === 21) ?? javaList.find((j) => j.major >= 21) ?? javaList[0] ?? null;
  }, [javaList]);

  const latestRelease = manifest?.latest?.release;
  const dateLabel = useMemo(
    () => new Intl.DateTimeFormat('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date()),
    [],
  );

  const play = async () => {
    if (!selectedProfile) {
      setPage('library');
      return;
    }
    if (isRunning || isPreparing) return;
    setMenuOpen(false);
    try {
      await bridge.launch.play(selectedProfile.id);
    } catch (err) {
      if (useAppStore.getState().launch.status !== 'error') {
        pushToast('error', 'Не удалось запустить игру', cleanError(err));
      }
    }
  };

  const stop = async () => {
    try {
      await bridge.launch.stop();
    } catch (err) {
      pushToast('error', 'Не удалось остановить игру', cleanError(err));
    }
  };

  const selectProfile = async (profile: Profile) => {
    setMenuOpen(false);
    try {
      const cfg = await bridge.profiles.select(profile.id);
      applyConfig(cfg);
    } catch (err) {
      pushToast('error', 'Не удалось выбрать сборку', cleanError(err));
    }
  };

  const openGameFolder = async () => {
    try {
      await bridge.app.openPath(paths?.gameDir);
    } catch (err) {
      pushToast('error', 'Не удалось открыть папку', cleanError(err));
    }
  };

  if (!config) return null;

  const elapsed = formatClock(now - (launch.startedAt ?? now));
  const progressTitle =
    task?.kind === 'java' ? 'Подготовка Java' : task?.kind === 'install' ? 'Установка сборки' : 'Подготовка к запуску';
  const errorText = launch.status === 'error' ? launch.error : null;

  return (
    <div className="page home">
      <div className="home-bg">
        <VoxelScene />
        <div className="home-fade" />
      </div>

      <div className="home-content">
        <div className="home-top">
          <div className="home-hello">
            <span className="pulse" />
            {greeting()}, <strong>{account?.name || 'игрок'}</strong>
          </div>
          <div className="home-date">
            <CalendarDays size={13} />
            {dateLabel}
          </div>
        </div>

        <section className="home-hero">
          <div className="home-left">
            <div className="hero-badges">
              <div className="hero-pill">
                <Sparkles size={13} />
                Minecraft Java Edition
                <span className="sep">·</span>
                {latestRelease ? (
                  <>
                    релиз <b>{latestRelease}</b>
                  </>
                ) : (
                  'каталог версий'
                )}
              </div>
              {licensed ? (
                <span className="premium-pill">
                  <Crown size={12} />
                  Premium
                </span>
              ) : (
                <button
                  type="button"
                  className="premium-pill upsell"
                  onClick={() => setPage('settings')}
                  title="BritonLauncher Premium — 299 ₽ разово. Подробнее в настройках"
                >
                  <Lock size={11} />
                  Premium · 299 ₽
                </button>
              )}
            </div>

            <h1 className="hero-title">
              Твой мир.
              <br />
              <em>Твои правила.</em>
            </h1>
            <p className="hero-sub">
              BritonLauncher сам скачает нужную версию, подберёт Java и установит моды. Тебе остаётся только играть.
            </p>

            <div
              ref={cardRef}
              className={`play-card ${isRunning ? 'is-running' : ''} ${isPreparing ? 'is-busy' : ''}`}
            >
              {menuOpen && (
                <div className="profile-menu" role="menu">
                  <div className="profile-menu-label">Выберите сборку</div>
                  {profiles.map((p) => {
                    const active = selectedProfile?.id === p.id;
                    const build = linkedBuild(p);
                    return (
                      <button key={p.id} className="profile-option" role="menuitem" onClick={() => void selectProfile(p)}>
                        <span
                          className={`profile-option-icon ${build ? 'build' : p.loader === 'vanilla' ? 'vanilla' : ''}`}
                        >
                          {build ? (
                            build.kind === 'rp' ? (
                              <Palette size={17} />
                            ) : (
                              <Puzzle size={17} />
                            )
                          ) : p.loader === 'fabric' ? (
                            <Puzzle size={17} />
                          ) : (
                            <LayoutGrid size={17} />
                          )}
                        </span>
                        <span className="profile-option-info">
                          <span className="profile-option-name">{p.name}</span>
                          <span className="profile-option-sub">
                            {loaderName(p.loader)}
                            {p.loader === 'fabric' && p.loaderVersion ? ` ${p.loaderVersion}` : ''} · MC {p.mcVersion}
                            {build ? ` · ${build.kind === 'rp' ? 'RP-сборка' : 'Модпак'}` : ''}
                            {p.installed ? '' : ' · не установлена'}
                          </span>
                        </span>
                        {active && <Check size={17} className="check" />}
                      </button>
                    );
                  })}
                  <div className="profile-menu-sep" />
                  <button
                    className="profile-option add"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false);
                      setPage('library');
                    }}
                  >
                    <span className="profile-option-icon">
                      <Plus size={17} />
                    </span>
                    <span className="profile-option-info">
                      <span className="profile-option-name">Добавить сборку</span>
                      <span className="profile-option-sub">Перейти в библиотеку версий</span>
                    </span>
                  </button>
                </div>
              )}

              {isPreparing ? (
                <div className="play-main">
                  <div className="play-ring" style={{ ['--p' as string]: percent }}>
                    <span>
                      {percent}
                      <small>%</small>
                    </span>
                  </div>
                  <div className="play-info" style={{ cursor: 'default' }}>
                    <div className="play-eyebrow">
                      <span className="spinner" style={{ width: 11, height: 11 }} />
                      {progressTitle}
                    </div>
                    <div className="play-name">{selectedProfile?.name || launch.name || 'Minecraft'}</div>
                    <div className="play-chips">
                      <span className="chip chip-accent">{task?.message || 'Проверяем файлы…'}</span>
                    </div>
                  </div>
                </div>
              ) : isRunning ? (
                <div className="play-main">
                  <button className="play-circle is-stop" onClick={() => void stop()} title="Остановить игру" aria-label="Остановить игру">
                    <Square size={24} fill="currentColor" strokeWidth={0} />
                  </button>
                  <div className="play-info" style={{ cursor: 'default' }}>
                    <div className="play-eyebrow">
                      <span className="dot" style={{ color: 'var(--success)' }} />
                      Сейчас в игре
                    </div>
                    <div className="play-name">{launch.name || selectedProfile?.name || 'Minecraft'}</div>
                    <div className="play-chips">
                      <span className="chip chip-success">
                        <span className="dot" />
                        {elapsed}
                      </span>
                      {selectedProfile && <span className="chip">MC {selectedProfile.mcVersion}</span>}
                      {launch.pid && <span className="chip">PID {launch.pid}</span>}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="play-main">
                  <button
                    className="play-circle"
                    onClick={() => void play()}
                    title={selectedProfile ? 'Запустить игру' : 'Выбрать сборку'}
                    aria-label="Играть"
                  >
                    {selectedProfile ? <Play size={30} fill="currentColor" strokeWidth={0} /> : <Download size={26} />}
                  </button>
                  <button
                    className="play-info"
                    onClick={() => (profiles.length > 0 ? setMenuOpen((v) => !v) : setPage('library'))}
                    title="Выбрать сборку"
                  >
                    <div className="play-eyebrow">
                      {selectedProfile ? (
                        <>
                          <Clock size={11} />
                          {selectedProfile.lastPlayed ? `Играли ${formatRelative(selectedProfile.lastPlayed).toLowerCase()}` : 'Выбранная сборка'}
                        </>
                      ) : (
                        'Сборка не выбрана'
                      )}
                    </div>
                    <div className="play-name">
                      {selectedProfile ? selectedProfile.name : 'Добавьте первую сборку'}
                    </div>
                    <div className="play-chips">
                      {selectedProfile ? (
                        <>
                          <span className={`chip ${selectedProfile.loader === 'fabric' ? 'chip-purple' : 'chip-success'}`}>
                            {loaderName(selectedProfile.loader)}
                            {selectedProfile.loader === 'fabric' && selectedProfile.loaderVersion
                              ? ` ${selectedProfile.loaderVersion}`
                              : ''}
                          </span>
                          <span className="chip">Minecraft {selectedProfile.mcVersion}</span>
                          {selectedBuild && (
                            <span className="chip chip-build">
                              <Palette size={11} />
                              {selectedBuild.kind === 'rp' ? 'RP-сборка' : 'Модпак'} · .{selectedBuild.format}
                            </span>
                          )}
                          {!selectedProfile.installed && <span className="chip chip-warn">Будет установлена</span>}
                        </>
                      ) : (
                        <span className="chip chip-accent">Открыть библиотеку</span>
                      )}
                    </div>
                  </button>
                  <button
                    className={`play-more ${menuOpen ? 'open' : ''}`}
                    onClick={() => (profiles.length > 0 ? setMenuOpen((v) => !v) : setPage('library'))}
                    aria-label="Список сборок"
                    title="Список сборок"
                  >
                    <ChevronDown size={18} />
                  </button>
                </div>
              )}

              {isPreparing && (
                <>
                  <div className="progress play-progress">
                    <div className="progress-bar" style={{ width: `${Math.max(3, percent)}%` }} />
                  </div>
                  <div className="play-progress-meta">
                    <span>
                      {task?.kind === 'launch' && selectedProfile && !selectedProfile.installed
                        ? 'Файлы игры загружаются автоматически'
                        : 'Пожалуйста, не закрывайте лаунчер'}
                    </span>
                    <span className="pct">{percent}%</span>
                  </div>
                </>
              )}

              <div className="play-foot">
                {isRunning ? (
                  <>
                    <span className="play-live">
                      <span className="dot dot-pulse" />
                      Minecraft работает
                    </span>
                    <span className="play-foot-item">
                      <Clock size={13} /> {elapsed}
                    </span>
                    <span className="push" />
                    <button className="btn btn-soft btn-sm" onClick={() => setLogDrawerOpen(true)}>
                      <Terminal size={13} />
                      Консоль
                    </button>
                  </>
                ) : (
                  <>
                    <span className="play-foot-item" title={bestJava ? `${bestJava.vendor} ${bestJava.version} · ${bestJava.path}` : 'Java не найдена'}>
                      <Coffee size={13} />
                      {bestJava ? (
                        <>
                          Java <b>{bestJava.major}</b> · {bestJava.vendor}
                        </>
                      ) : (
                        'Java не найдена'
                      )}
                    </span>
                    <span className="play-foot-item">
                      <MemoryStick size={13} />
                      <b>{ramLabel(config.settings.ramMb)}</b>
                    </span>
                    {errorText && (
                      <span className="play-foot-item play-error" title={errorText}>
                        {errorText}
                      </span>
                    )}
                    <span className="push" />
                    <button className="btn btn-ghost btn-sm" onClick={() => setLogDrawerOpen(true)}>
                      <Terminal size={13} />
                      Консоль
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="home-right">
            {account && (
              <div className="account-card">
                <div className="account-card-head">
                  <span className="account-card-label">Аккаунт</span>
                  {account.type === 'microsoft' ? (
                    <span className="chip chip-blue">
                      <BadgeCheck size={12} />
                      Microsoft
                    </span>
                  ) : (
                    <span className="chip">Офлайн</span>
                  )}
                </div>
                <div className="account-stage">
                  <SkinModel name={account.name} interactive zoom={0.82} fov={34} yaw={-0.38} />
                  <div className="account-stage-hint">
                    <Rotate3d size={11} />
                    Потяни, чтобы повернуть
                  </div>
                </div>
                <div className="account-name">
                  {account.name}
                  {account.type === 'microsoft' && (
                    <span className="verified" title="Лицензионный аккаунт Microsoft">
                      <BadgeCheck size={17} />
                    </span>
                  )}
                </div>
                <div className="account-uuid">{prettyUuid(account.uuid)}</div>
                <button className="btn btn-soft" onClick={() => setAccountModalOpen(true)}>
                  <User size={15} />
                  Сменить аккаунт
                </button>
              </div>
            )}
          </div>
        </section>

        <section className="home-quick">
          <button className="quick-tile" onClick={() => setPage('library')}>
            <span className="icon-badge">
              <LayoutGrid size={19} />
            </span>
            <span className="quick-tile-info">
              <span className="quick-tile-title">Библиотека версий</span>
              <span className="quick-tile-sub">
                {installedCount > 0
                  ? `${installedCount} ${plural(installedCount, 'сборка', 'сборки', 'сборок')} установлено`
                  : 'Minecraft, Fabric и другие версии'}
              </span>
            </span>
            <ArrowUpRight size={17} />
          </button>
          <button className="quick-tile" onClick={() => setPage('builds')}>
            <span className="icon-badge">
              <Palette size={19} />
            </span>
            <span className="quick-tile-info">
              <span className="quick-tile-title">RP-сборки</span>
              <span className="quick-tile-sub">
                {builds.length > 0
                  ? `${builds.length} ${plural(builds.length, 'сборка', 'сборки', 'сборок')} · .mrpak, .mrpack, .zip`
                  : 'Ресурс-паки, шейдеры и .mrpak'}
              </span>
            </span>
            <ArrowUpRight size={17} />
          </button>
          <button className="quick-tile" onClick={() => setPage('mods')}>
            <span className="icon-badge">
              <Puzzle size={19} />
            </span>
            <span className="quick-tile-info">
              <span className="quick-tile-title">Моды Modrinth</span>
              <span className="quick-tile-sub">Тысячи модов · установка в один клик</span>
            </span>
            <ArrowUpRight size={17} />
          </button>
          <button className="quick-tile" onClick={() => void openGameFolder()}>
            <span className="icon-badge">
              <FolderOpen size={19} />
            </span>
            <span className="quick-tile-info">
              <span className="quick-tile-title">Папка игры</span>
              <span className="quick-tile-sub">
                {paths?.gameDir ? `Открыть · …\\${paths.gameDir.split(/[\\/]/).slice(-2).join('\\')}` : 'Открыть директорию сборок'}
              </span>
            </span>
            <ArrowUpRight size={17} />
          </button>
        </section>
      </div>
    </div>
  );
}
