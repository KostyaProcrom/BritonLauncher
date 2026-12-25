import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  Check,
  CircleAlert,
  Coffee,
  Copy,
  Crown,
  ExternalLink,
  FolderCog,
  FolderOpen,
  Info,
  KeyRound,
  Lock,
  LogOut,
  MemoryStick,
  Palette,
  RefreshCw,
  RotateCcw,
  Save,
  Send,
  ShieldCheck,
  Sparkles,
  Zap,
} from 'lucide-react';
import { Toggle } from '../components/ui';
import { bridge, cleanError, isElectron } from '../lib/bridge';
import { useAppStore } from '../store';
import { ramLabel } from '../lib/format';
import { PREMIUM_CHANNEL, PREMIUM_CONTACT, PREMIUM_PRICE } from '../lib/premium';
import type { Accent } from '../types';

const RAM_MIN = 1024;
const RAM_MAX = 16384;
const RAM_STEP = 512;
const RAM_PRESETS = [2048, 4096, 6144, 8192, 12288, 16384];

const THEMES: Array<{ id: Accent; name: string; desc: string; from: string; to: string; premium?: boolean }> = [
  { id: 'premium', name: 'Премиум', desc: 'Чёрное золото — эксклюзивная тема Premium', from: '#f0b44c', to: '#ffe08a', premium: true },
  { id: 'ember', name: 'Пламя', desc: 'Закат и тёплые угли', from: '#ff5d4a', to: '#ffa14a' },
  { id: 'royal', name: 'Аметист', desc: 'Королевский фиолет', from: '#8b7bff', to: '#c77dff' },
  { id: 'tide', name: 'Прилив', desc: 'Ледяной океан', from: '#2bb9ff', to: '#4df0cf' },
  { id: 'venom', name: 'Неон', desc: 'Кислотная свежесть', from: '#5fe36c', to: '#c8f24a' },
];

const JVM_PRESETS: Array<{ id: string; name: string; desc: string; args: string }> = [
  {
    id: 'balanced',
    name: 'Баланс',
    desc: 'G1GC · плавные паузы',
    args: '-XX:+UseG1GC -XX:MaxGCPauseMillis=50',
  },
  {
    id: 'performance',
    name: 'Производительность',
    desc: 'G1GC · расширенные флаги',
    args: '-XX:+UseG1GC -XX:+ParallelRefProcEnabled -XX:MaxGCPauseMillis=200 -XX:+UnlockExperimentalVMOptions -XX:+DisableExplicitGC -XX:G1NewSizePercent=30 -XX:G1MaxNewSizePercent=40 -XX:G1HeapRegionSize=8M -XX:G1ReservePercent=20 -XX:G1HeapWastePercent=5 -XX:G1MixedGCCountTarget=4 -XX:InitiatingHeapOccupancyPercent=15 -XX:G1MixedGCLiveThresholdPercent=90 -XX:G1RSetUpdatingPauseTimePercent=5 -XX:SurvivorRatio=32 -XX:+PerfDisableSharedMem -XX:MaxTenuringThreshold=1',
  },
  {
    id: 'latency',
    name: 'Минимум лагов',
    desc: 'G1GC · короткие паузы',
    args: '-XX:+UseG1GC -XX:MaxGCPauseMillis=20 -XX:+ParallelRefProcEnabled -XX:+UnlockExperimentalVMOptions -XX:+DisableExplicitGC',
  },
];

const GUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function clampRam(value: number) {
  return Math.max(RAM_MIN, Math.min(RAM_MAX, Math.round(value / RAM_STEP) * RAM_STEP));
}

function formatLicenseDate(ms: number) {
  if (!ms) return '—';
  try {
    return new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(ms));
  } catch {
    return new Date(ms).toLocaleDateString('ru-RU');
  }
}

function CopyPath({ value }: { value?: string }) {
  const pushToast = useAppStore((s) => s.pushToast);
  const copy = async () => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      pushToast('success', 'Путь скопирован', value);
    } catch {
      pushToast('error', 'Не удалось скопировать', 'Буфер обмена недоступен');
    }
  };
  return (
    <span className="copy-path">
      <span className="mono selectable" title={value}>
        {value || '—'}
      </span>
      <button className="copy-btn" onClick={() => void copy()} disabled={!value} title="Скопировать путь" aria-label="Скопировать путь">
        <Copy size={13} />
      </button>
    </span>
  );
}

export function SettingsPage() {
  const config = useAppStore((s) => s.config);
  const license = useAppStore((s) => s.license);
  const javaList = useAppStore((s) => s.javaList);
  const javaError = useAppStore((s) => s.javaError);
  const paths = useAppStore((s) => s.paths);
  const appInfo = useAppStore((s) => s.appInfo);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const activateLicense = useAppStore((s) => s.activateLicense);
  const deactivateLicense = useAppStore((s) => s.deactivateLicense);
  const refreshJava = useAppStore((s) => s.refreshJava);
  const pushToast = useAppStore((s) => s.pushToast);

  const settings = config?.settings;
  const isPremium = license?.active === true;

  // ------------------------------ License ------------------------------
  const [licenseInput, setLicenseInput] = useState('');
  const [licenseError, setLicenseError] = useState<string | null>(null);
  const [licenseNotice, setLicenseNotice] = useState<string | null>(null);
  const [activating, setActivating] = useState(false);
  const [deactivating, setDeactivating] = useState(false);
  const [confirmDeactivate, setConfirmDeactivate] = useState(false);
  const licenseInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isPremium) {
      setLicenseError(null);
      setLicenseInput('');
    } else {
      setConfirmDeactivate(false);
    }
  }, [isPremium]);

  const promptActivation = (message: string) => {
    setLicenseError(null);
    setLicenseNotice(message);
    if (isPremium) return;
    window.requestAnimationFrame(() => {
      const input = licenseInputRef.current;
      if (!input) return;
      input.scrollIntoView({ behavior: 'smooth', block: 'center' });
      input.focus({ preventScroll: true });
    });
  };

  const copyBuyerContact = async () => {
    try {
      if (isElectron) await bridge.app.copyText(PREMIUM_CONTACT);
      else await navigator.clipboard.writeText(PREMIUM_CONTACT);
      pushToast('success', 'Контакт для покупки скопирован', `${PREMIUM_CONTACT} · ${PREMIUM_CHANNEL} · Premium ${PREMIUM_PRICE} разово`);
    } catch {
      pushToast('info', `Напишите в ${PREMIUM_CHANNEL}`, `${PREMIUM_CONTACT} · Premium ${PREMIUM_PRICE} разово`);
    }
  };

  const submitLicense = async (event?: FormEvent<HTMLFormElement>) => {
    event?.preventDefault();
    if (activating) return;
    const value = licenseInput.trim();
    if (!value) {
      setLicenseError('Введите лицензионный ключ.');
      licenseInputRef.current?.focus();
      return;
    }
    setActivating(true);
    setLicenseError(null);
    setLicenseNotice(null);
    const result = await activateLicense(value);
    setActivating(false);
    if (!result.ok) {
      setLicenseError(result.error || 'Не удалось активировать ключ.');
      licenseInputRef.current?.focus();
      return;
    }
    setLicenseInput('');
    pushToast('success', 'BritonLauncher Premium активирован', 'Тема «Чёрное золото», JVM-пресеты и Premium-бейджи открыты.');
  };

  const doDeactivate = async () => {
    if (deactivating) return;
    setDeactivating(true);
    const result = await deactivateLicense();
    setDeactivating(false);
    setConfirmDeactivate(false);
    setLicenseNotice(null);
    setLicenseError(null);
    if (!result.ok) {
      pushToast('error', 'Не удалось деактивировать ключ', result.error || 'Попробуйте ещё раз');
      return;
    }
    pushToast('info', 'Ключ деактивирован', 'Premium-тема и JVM-пресеты снова закрыты. Ключ можно активировать повторно.');
  };

  const selectTheme = (theme: (typeof THEMES)[number]) => {
    if (theme.premium && !isPremium) {
      promptActivation('Тема «Чёрное золото» доступна в Premium. Активируйте лицензионный ключ, чтобы включить её.');
      return;
    }
    void updateSettings({ accent: theme.id });
  };

  // ------------------------------ RAM ------------------------------
  const [ram, setRam] = useState(settings?.ramMb ?? 4096);
  const ramRef = useRef(ram);
  const ramTimer = useRef<number | null>(null);

  useEffect(() => {
    if (!settings) return;
    setRam(settings.ramMb);
    ramRef.current = settings.ramMb;
  }, [settings?.ramMb]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(
    () => () => {
      if (ramTimer.current) {
        window.clearTimeout(ramTimer.current);
        ramTimer.current = null;
        const store = useAppStore.getState();
        if (store.config && ramRef.current !== store.config.settings.ramMb) {
          void store.updateSettings({ ramMb: ramRef.current });
        }
      }
    },
    [],
  );

  const changeRam = (value: number) => {
    const next = clampRam(value);
    setRam(next);
    ramRef.current = next;
    if (ramTimer.current) window.clearTimeout(ramTimer.current);
    ramTimer.current = window.setTimeout(() => {
      ramTimer.current = null;
      const store = useAppStore.getState();
      if (store.config && ramRef.current !== store.config.settings.ramMb) {
        void store.updateSettings({ ramMb: ramRef.current });
      }
    }, 420);
  };

  // ------------------------------ JVM args ------------------------------
  const [jvmArgs, setJvmArgs] = useState(settings?.jvmArgs ?? '');
  useEffect(() => {
    if (settings) setJvmArgs(settings.jvmArgs);
  }, [settings?.jvmArgs]); // eslint-disable-line react-hooks/exhaustive-deps
  const jvmDirty = Boolean(settings) && jvmArgs !== settings!.jvmArgs;

  const saveJvmArgs = async () => {
    await updateSettings({ jvmArgs });
    pushToast('success', 'Аргументы JVM сохранены');
  };

  const applyJvmPreset = async (preset: (typeof JVM_PRESETS)[number]) => {
    if (!isPremium) {
      promptActivation(`Пресет «${preset.name}» доступен в Premium. Активируйте лицензионный ключ или введите флаги вручную.`);
      return;
    }
    setJvmArgs(preset.args);
    await updateSettings({ jvmArgs: preset.args });
    pushToast('success', `Пресет «${preset.name}» применён`, 'Аргументы JVM сохранены');
  };

  // ------------------------------ Java ------------------------------
  const [javaBusy, setJavaBusy] = useState(false);

  const javaOptions = useMemo(() => {
    const list = [...javaList];
    const current = settings?.javaPath || '';
    if (current && !list.some((j) => j.path.toLowerCase() === current.toLowerCase())) {
      list.unshift({ path: current, version: '—', major: 0, vendor: 'Вручную', source: 'custom' });
    }
    return list;
  }, [javaList, settings?.javaPath]);

  const onRefreshJava = async () => {
    setJavaBusy(true);
    await refreshJava();
    setJavaBusy(false);
  };

  const pickJava = async () => {
    try {
      const picked = await bridge.app.pickFile({
        title: 'Выберите java.exe',
        filters: [
          { name: 'Java', extensions: ['exe'] },
          { name: 'Все файлы', extensions: ['*'] },
        ],
      });
      if (!picked) return;
      await updateSettings({ javaPath: picked });
      await refreshJava();
      pushToast('success', 'Java указана вручную', picked);
    } catch (err) {
      pushToast('error', 'Не удалось выбрать Java', cleanError(err));
    }
  };

  // ------------------------------ Game folder ------------------------------
  const isCustomGameDir = Boolean(settings?.gameDir) && Boolean(paths) && paths!.gameDir !== paths!.defaultGameDir;

  const openPathSafe = async (target?: string) => {
    try {
      await bridge.app.openPath(target);
    } catch (err) {
      pushToast('error', 'Не удалось открыть папку', cleanError(err));
    }
  };

  const changeGameDir = async () => {
    try {
      const picked = await bridge.app.pickFolder(paths?.gameDir);
      if (!picked) return;
      await updateSettings({ gameDir: picked });
      pushToast('success', 'Папка игры изменена', 'Список сборок обновлён по файлам в новой папке');
    } catch (err) {
      pushToast('error', 'Не удалось изменить папку игры', cleanError(err));
    }
  };

  const resetGameDir = async () => {
    await updateSettings({ gameDir: '' });
    pushToast('success', 'Папка игры сброшена', 'Снова используется папка лаунчера по умолчанию');
  };

  // ------------------------------ Microsoft Client ID ------------------------------
  const [clientId, setClientId] = useState(config?.microsoftClientId ?? '');
  useEffect(() => {
    if (config) setClientId(config.microsoftClientId);
  }, [config?.microsoftClientId]); // eslint-disable-line react-hooks/exhaustive-deps

  const trimmedClient = clientId.trim();
  const clientDirty = Boolean(config) && trimmedClient !== (config?.microsoftClientId ?? '');
  const clientInvalid = trimmedClient.length > 0 && !GUID_RE.test(trimmedClient);

  const saveClientId = async () => {
    if (clientInvalid) return;
    await updateSettings({ microsoftClientId: trimmedClient });
    pushToast(
      'success',
      trimmedClient ? 'Client ID сохранён' : 'Client ID очищен',
      trimmedClient ? 'Теперь можно войти через Microsoft в окне аккаунтов' : 'Вход через Microsoft отключён',
    );
  };

  const openExternal = async (url: string) => {
    try {
      await bridge.app.openExternal(url);
    } catch (err) {
      pushToast('error', 'Не удалось открыть ссылку', cleanError(err));
    }
  };

  if (!config || !settings) return null;

  const ramPercent = ((Math.min(RAM_MAX, Math.max(RAM_MIN, ram)) - RAM_MIN) / (RAM_MAX - RAM_MIN)) * 100;
  const ramIsPreset = RAM_PRESETS.includes(ram);
  const licenseErrorMessage = licenseError || (!isPremium ? license?.error : null);
  const licenseHintMessage = licenseErrorMessage ? null : licenseNotice;

  return (
    <div className="page">
      <div className="page-head">
        <div className="page-head-titles">
          <div className="page-eyebrow">
            <ShieldCheck size={13} />
            Настройки лаунчера
          </div>
          <h1 className="page-title">
            Настрой <em>под себя</em>
          </h1>
          <p className="page-subtitle">
            Память, Java, игровая папка и оформление — всё в одном месте. Изменения применяются сразу и сохраняются
            автоматически.
          </p>
        </div>
      </div>

      <div className="settings-grid">
        {/* ============================ Premium ============================ */}
        <section className={`premium-banner span-2 ${isPremium ? 'is-active' : 'is-free'}`}>
          <div className="premium-banner-head">
            <span className="premium-banner-icon">
              <Crown size={24} />
            </span>
            <div className="premium-banner-text">
              <div className="premium-banner-eyebrow">BritonLauncher Premium</div>
              <h2 className="premium-banner-title">
                {isPremium ? 'Premium активирован' : 'Откройте «Чёрное золото»'}
              </h2>
              <p className="premium-banner-sub">
                {isPremium
                  ? 'Тема «Чёрное золото», 3 JVM-пресета и Premium-бейджи открыты. Лицензия сохранена на этом компьютере.'
                  : 'Разовая покупка за 299 ₽: эксклюзивная тема, 3 JVM-пресета и Premium-бейджи. RP-сборки, ресурс-паки, моды и запуск игры остаются бесплатными.'}
              </p>
            </div>
            <div className="premium-banner-side">
              {isPremium ? (
                <span className="premium-active-pill">
                  <Check size={12} strokeWidth={3} />
                  Premium активен
                </span>
              ) : (
                <div className="premium-price-badge" aria-label={`Цена Premium — ${PREMIUM_PRICE} разово`}>
                  <b>{PREMIUM_PRICE}</b>{' '}
                  <span>разово</span>
                </div>
              )}
            </div>
          </div>

          {isPremium ? (
            <div className="license-active-panel">
              <div className="license-facts">
                <div className="license-fact">
                  <span>Лицензионный ключ</span>
                  <b className="mono">{license?.keyId || '—'}</b>
                </div>
                <div className="license-fact">
                  <span>Выдан</span>
                  <b>{formatLicenseDate(license?.issuedAt || 0)}</b>
                </div>
                <div className="license-fact">
                  <span>Срок действия</span>
                  <b>Бессрочно · офлайн</b>
                </div>
              </div>
              <div className="license-active-actions">
                {settings.accent !== 'premium' && (
                  <button className="btn btn-premium btn-sm" onClick={() => void updateSettings({ accent: 'premium' })}>
                    <Crown size={13} />
                    Включить тему «Чёрное золото»
                  </button>
                )}
                {confirmDeactivate ? (
                  <div className="license-confirm">
                    <span>Закрыть Premium на этом компьютере?</span>
                    <button
                      className="btn btn-danger-soft btn-sm"
                      onClick={() => void doDeactivate()}
                      disabled={deactivating}
                    >
                      {deactivating ? <RefreshCw size={13} className="spin" /> : <LogOut size={13} />}
                      {deactivating ? 'Деактивация…' : 'Да, деактивировать'}
                    </button>
                    <button
                      className="btn btn-ghost btn-sm"
                      onClick={() => setConfirmDeactivate(false)}
                      disabled={deactivating}
                    >
                      Отмена
                    </button>
                  </div>
                ) : (
                  <button className="btn btn-ghost btn-sm license-deactivate-btn" onClick={() => setConfirmDeactivate(true)}>
                    <LogOut size={13} />
                    Деактивировать ключ
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="premium-buy-row">
              <div className="premium-buy">
                <div className="premium-buy-title">Как купить ключ</div>
                <p className="premium-buy-text">
                  Покупка в <b>{PREMIUM_CHANNEL}</b> у <b>{PREMIUM_CONTACT}</b> — напишите продавцу, согласуйте оплату и
                  получите лицензионный ключ. Цена Premium — <b>{PREMIUM_PRICE}</b> разово, без подписки.
                </p>
                <div className="premium-buy-actions">
                  <button
                    className="btn btn-premium btn-sm"
                    onClick={() => void copyBuyerContact()}
                    title={`Скопировать ${PREMIUM_CONTACT} для покупки в ${PREMIUM_CHANNEL}`}
                  >
                    <Send size={14} />
                    Купить Premium · {PREMIUM_PRICE}
                  </button>
                  <button className="btn btn-ghost btn-sm" onClick={() => void copyBuyerContact()}>
                    <Copy size={13} />
                    Скопировать {PREMIUM_CONTACT}
                  </button>
                </div>
              </div>

              <form className="premium-activate" onSubmit={(event) => void submitLicense(event)} noValidate>
                <label className="premium-activate-label" htmlFor="premium-license-input">
                  Лицензионный ключ
                </label>
                <div className="license-input-row">
                  <input
                    id="premium-license-input"
                    ref={licenseInputRef}
                    className={`input mono license-input ${licenseErrorMessage ? 'invalid' : ''}`}
                    value={licenseInput}
                    onChange={(event) => {
                      setLicenseInput(event.target.value);
                      if (licenseError) setLicenseError(null);
                      if (licenseNotice) setLicenseNotice(null);
                    }}
                    placeholder="BRITON-… или owned-…"
                    spellCheck={false}
                    autoComplete="off"
                    autoCapitalize="off"
                    autoCorrect="off"
                    maxLength={512}
                    aria-invalid={Boolean(licenseErrorMessage)}
                    aria-describedby="premium-license-hint"
                  />
                  <button
                    type="submit"
                    className="btn btn-premium-outline btn-sm"
                    disabled={activating || !licenseInput.trim()}
                  >
                    {activating ? <RefreshCw size={14} className="spin" /> : <KeyRound size={14} />}
                    {activating ? 'Проверка…' : 'Активировать'}
                  </button>
                </div>
                {licenseErrorMessage ? (
                  <div className="license-message error" role="alert">
                    <CircleAlert size={14} />
                    <span>{licenseErrorMessage}</span>
                  </div>
                ) : licenseHintMessage ? (
                  <div className="license-message notice" role="status">
                    <Info size={14} />
                    <span>{licenseHintMessage}</span>
                  </div>
                ) : null}
                <span className="field-hint" id="premium-license-hint">
                  Ключ проверяется офлайн и сохраняется локально. После активации тема «Чёрное золото», JVM-пресеты и
                  Premium-бейджи включаются сразу.
                </span>
              </form>
            </div>
          )}
        </section>

        {/* ============================ Performance ============================ */}
        <section className="settings-card">
          <div className="settings-card-head">
            <span className="settings-icon">
              <MemoryStick size={19} />
            </span>
            <div>
              <h2 className="settings-title">Производительность</h2>
              <p className="settings-sub">Оперативная память и аргументы виртуальной машины Java</p>
            </div>
          </div>
          <div className="settings-body">
            <div className="ram-head">
              <div>
                <div className="field-label">Выделенная память</div>
                <div className="ram-value">
                  {ramLabel(ram)} <span>{ram} МБ</span>
                </div>
              </div>
              {ram > 8192 ? (
                <span className="chip chip-warn">Много памяти</span>
              ) : (
                <span className="chip chip-accent">Оптимально</span>
              )}
            </div>

            <input
              type="range"
              className="range"
              min={RAM_MIN}
              max={RAM_MAX}
              step={RAM_STEP}
              value={Math.min(RAM_MAX, Math.max(RAM_MIN, ram))}
              onChange={(event) => changeRam(Number(event.target.value))}
              style={{ ['--fill' as string]: `${ramPercent}%` }}
              aria-label="Выделенная память"
            />
            <div className="range-scale">
              <span>1 ГБ</span>
              <span>8 ГБ</span>
              <span>16 ГБ</span>
            </div>

            <div className="ram-presets">
              {RAM_PRESETS.map((value) => (
                <button
                  key={value}
                  className={`ram-preset ${ram === value ? 'active' : ''}`}
                  onClick={() => changeRam(value)}
                >
                  {ramLabel(value)}
                </button>
              ))}
            </div>

            <p className="field-hint">
              Для сборок с модами и шейдерами обычно достаточно 4–8 ГБ. Слишком большое значение не ускорит игру: Java
              может тратить время на сборку мусора.
            </p>

            <hr className="divider" />

            <div className="field">
              <span className="field-label">Аргументы JVM</span>
              <textarea
                className="textarea"
                rows={2}
                spellCheck={false}
                value={jvmArgs}
                onChange={(event) => setJvmArgs(event.target.value)}
                placeholder="-XX:+UseG1GC -XX:MaxGCPauseMillis=50"
              />
              <div className="jvm-foot">
                <span className="field-hint">
                  Необязательно. Флаги через пробел — они будут добавлены к команде запуска.
                </span>
                {jvmDirty && (
                  <button className="btn btn-primary btn-sm" onClick={() => void saveJvmArgs()}>
                    <Save size={13} />
                    Сохранить
                  </button>
                )}
              </div>
            </div>

            <div className={`jvm-presets ${isPremium ? '' : 'is-locked'}`}>
              <div className="jvm-presets-head">
                <Crown size={13} />
                <span>Премиум-пресеты JVM</span>
                <span className="premium-mini-tag">Premium</span>
              </div>
              <div className="jvm-preset-grid">
                {JVM_PRESETS.map((preset) => {
                  const active = isPremium && jvmArgs.trim() === preset.args;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      className={`jvm-preset ${active ? 'active' : ''} ${isPremium ? '' : 'locked'}`}
                      onClick={() => void applyJvmPreset(preset)}
                      title={
                        isPremium
                          ? preset.args
                          : 'Доступно в BritonLauncher Premium — нажмите, чтобы активировать ключ'
                      }
                      aria-pressed={active}
                      data-locked={isPremium ? undefined : 'true'}
                    >
                      <span className="jvm-preset-top">
                        {isPremium ? <Zap size={12} /> : <Lock size={12} />}
                        <b>{preset.name}</b>
                        {active && <Check size={12} strokeWidth={3} className="jvm-preset-check" />}
                      </span>
                      <small>{preset.desc}</small>
                    </button>
                  );
                })}
              </div>
              <p className="field-hint">
                {isPremium
                  ? 'Пресеты подставляют проверенные флаги G1GC и сразу сохраняются — их можно отредактировать вручную.'
                  : 'Пресеты открываются с лицензионным ключом Premium. Аргументы JVM выше можно вводить и сохранять вручную бесплатно.'}
              </p>
            </div>
          </div>
        </section>

        {/* ============================ Appearance ============================ */}
        <section className="settings-card">
          <div className="settings-card-head">
            <span className="settings-icon accent">
              <Palette size={19} />
            </span>
            <div>
              <h2 className="settings-title">Оформление</h2>
              <p className="settings-sub">Акцентная тема интерфейса и поведение окна</p>
            </div>
          </div>
          <div className="settings-body">
            <div className="theme-grid">
              {THEMES.map((theme) => {
                const locked = Boolean(theme.premium && !isPremium);
                const active = settings.accent === theme.id && !locked;
                return (
                  <button
                    key={theme.id}
                    type="button"
                    className={`theme-swatch ${theme.premium ? 'premium' : ''} ${locked ? 'locked' : ''} ${active ? 'active' : ''}`}
                    onClick={() => selectTheme(theme)}
                    style={{ ['--sw-from' as string]: theme.from, ['--sw-to' as string]: theme.to }}
                    aria-pressed={active}
                    data-locked={locked ? 'true' : undefined}
                    title={
                      locked
                        ? 'Тема «Чёрное золото» доступна в BritonLauncher Premium — нажмите, чтобы активировать ключ'
                        : undefined
                    }
                  >
                    <span className="theme-orb" />
                    <span className="theme-info">
                      <span className="theme-name">
                        {theme.name}
                        {theme.premium && (
                          <span className="theme-premium-tag">
                            <Crown size={9} />
                            Premium
                          </span>
                        )}
                      </span>
                      <span className="theme-desc">{theme.desc}</span>
                    </span>
                    {active ? (
                      <span className="theme-check">
                        <Check size={11} strokeWidth={3.5} />
                      </span>
                    ) : locked ? (
                      <span className="theme-lock">
                        <Lock size={11} />
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>

            <hr className="divider" />

            <div className="settings-row">
              <div className="settings-row-text">
                <div className="row-title">Сворачивать лаунчер при запуске игры</div>
                <div className="row-desc">Окно BritonLauncher свернётся, как только Minecraft начнёт загружаться</div>
              </div>
              <Toggle
                checked={settings.minimizeOnLaunch}
                onChange={(value) => void updateSettings({ minimizeOnLaunch: value })}
                label="Сворачивать лаунчер при запуске игры"
              />
            </div>
          </div>
        </section>

        {/* ============================ Java ============================ */}
        <section className="settings-card span-2">
          <div className="settings-card-head">
            <span className="settings-icon java">
              <Coffee size={19} />
            </span>
            <div className="settings-card-head-text">
              <h2 className="settings-title">Java</h2>
              <p className="settings-sub">
                Среда выполнения для Minecraft. В автоматическом режиме лаунчер сам подберёт нужную версию и скачает
                Temurin JRE, если её нет на компьютере.
              </p>
            </div>
            <button className="btn btn-soft btn-sm" onClick={() => void onRefreshJava()} disabled={javaBusy}>
              <RefreshCw size={14} className={javaBusy ? 'spin' : ''} />
              Проверить снова
            </button>
          </div>
          <div className="settings-body">
            {javaError && (
              <div className="install-note error" style={{ marginBottom: 12 }}>
                <CircleAlert size={15} />
                <span>{javaError}</span>
              </div>
            )}

            <div className="radio-list" role="radiogroup" aria-label="Java">
              <button
                type="button"
                role="radio"
                aria-checked={settings.javaPath === ''}
                className={`radio-card ${settings.javaPath === '' ? 'active' : ''}`}
                onClick={() => void updateSettings({ javaPath: '' })}
              >
                <span className="radio-mark">
                  <Check size={11} strokeWidth={3.5} />
                </span>
                <span className="icon-badge radio-icon">
                  <Sparkles size={18} />
                </span>
                <span className="radio-body">
                  <span className="radio-title">
                    Автоматически
                    <span className="chip chip-accent">Рекомендуется</span>
                  </span>
                  <span className="radio-desc">
                    Для каждой версии Minecraft выбирается подходящая Java. Если её нет — лаунчер скачает Temurin JRE.
                  </span>
                </span>
              </button>

              {javaOptions.map((option) => {
                const active = settings.javaPath.toLowerCase() === option.path.toLowerCase();
                return (
                  <button
                    type="button"
                    role="radio"
                    aria-checked={active}
                    key={option.path}
                    className={`radio-card ${active ? 'active' : ''}`}
                    onClick={() => void updateSettings({ javaPath: option.path })}
                  >
                    <span className="radio-mark">
                      <Check size={11} strokeWidth={3.5} />
                    </span>
                    <span className="icon-badge radio-icon java">
                      <Coffee size={18} />
                    </span>
                    <span className="radio-body">
                      <span className="radio-title">
                        {option.major > 0 ? `Java ${option.major}` : 'Java'}
                        <span className="radio-vendor">{option.vendor}</span>
                        {option.source === 'runtime' && <span className="chip chip-accent">Runtime лаунчера</span>}
                        {option.source === 'custom' && <span className="chip chip-warn">Указана вручную</span>}
                      </span>
                      <span className="radio-sub">
                        {option.version !== '—' ? `Версия ${option.version}` : 'Проверьте, что путь указывает на java.exe'}
                      </span>
                      <span className="radio-path mono" title={option.path}>
                        {option.path}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>

            {javaOptions.length === 0 && !javaError && (
              <div className="empty" style={{ padding: '20px 16px' }}>
                <p>
                  Java на компьютере не найдена — это не проблема. Лаунчер скачает Temurin JRE автоматически при первом
                  запуске игры.
                </p>
              </div>
            )}

            <div className="java-foot">
              <span className="field-hint">
                Знаете точный путь? Укажите <span className="mono">java.exe</span> вручную — лаунчер проверит его версию.
              </span>
              <button className="btn btn-soft btn-sm" onClick={() => void pickJava()}>
                <FolderOpen size={14} />
                Указать путь к java.exe…
              </button>
            </div>
          </div>
        </section>

        {/* ============================ Game folder ============================ */}
        <section className="settings-card">
          <div className="settings-card-head">
            <span className="settings-icon folder">
              <FolderCog size={19} />
            </span>
            <div>
              <h2 className="settings-title">Игровая папка</h2>
              <p className="settings-sub">Где хранятся сборки, моды, библиотеки и ресурсы</p>
            </div>
            {isCustomGameDir && (
              <span className="chip chip-accent" style={{ marginLeft: 'auto' }}>
                Своя папка
              </span>
            )}
          </div>
          <div className="settings-body">
            <div className="path-box">
              <span className="mono selectable" title={paths?.gameDir}>
                {paths?.gameDir || '…'}
              </span>
            </div>
            <div className="path-actions">
              <button className="btn btn-soft btn-sm" onClick={() => void openPathSafe(paths?.gameDir)}>
                <FolderOpen size={14} />
                Открыть
              </button>
              <button className="btn btn-soft btn-sm" onClick={() => void changeGameDir()}>
                <FolderCog size={14} />
                Изменить…
              </button>
              {isCustomGameDir && (
                <button className="btn btn-ghost btn-sm" onClick={() => void resetGameDir()}>
                  <RotateCcw size={14} />
                  По умолчанию
                </button>
              )}
            </div>
            <p className="field-hint" style={{ marginTop: 12 }}>
              Можно указать существующую папку <span className="mono">.minecraft</span> — лаунчер найдёт установленные
              версии и добавит их в библиотеку. Аккаунты и настройки при этом останутся на месте.
            </p>
            <div className="mini-paths">
              <div className="mini-path">
                <span>Моды</span>
                <span className="mono" title={paths?.modsDir}>
                  {paths?.modsDir || '—'}
                </span>
              </div>
              <div className="mini-path">
                <span>Версии</span>
                <span className="mono" title={paths?.versionsDir}>
                  {paths?.versionsDir || '—'}
                </span>
              </div>
              <div className="mini-path">
                <span>Ресурс-паки</span>
                <span className="mono" title={paths?.resourcepacksDir}>
                  {paths?.resourcepacksDir || '—'}
                </span>
              </div>
            </div>
          </div>
        </section>

        {/* ============================ Microsoft ============================ */}
        <section className="settings-card">
          <div className="settings-card-head">
            <span className="settings-icon ms">
              <KeyRound size={19} />
            </span>
            <div>
              <h2 className="settings-title">Вход через Microsoft</h2>
              <p className="settings-sub">Azure Client ID для лицензионных аккаунтов</p>
            </div>
            <span className={`chip ${config.microsoftClientId ? 'chip-success' : ''}`} style={{ marginLeft: 'auto' }}>
              {config.microsoftClientId ? 'Настроено' : 'Не настроено'}
            </span>
          </div>
          <div className="settings-body">
            <label className="field">
              <span className="field-label">Client ID приложения Azure</span>
              <input
                className={`input mono ${clientInvalid ? 'invalid' : ''}`}
                value={clientId}
                onChange={(event) => setClientId(event.target.value)}
                placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
                spellCheck={false}
                maxLength={64}
              />
              {clientInvalid ? (
                <span className="field-hint error">
                  Client ID — это UUID из 36 символов, например <span className="mono">3f2a1c4e-…</span>
                </span>
              ) : (
                <span className="field-hint">
                  Создайте приложение в Azure Portal, включите «Allow public client flows» и разрешение Xbox Live.
                </span>
              )}
            </label>
            <div className="path-actions" style={{ marginTop: 12 }}>
              <button
                className="btn btn-primary btn-sm"
                onClick={() => void saveClientId()}
                disabled={!clientDirty || clientInvalid}
              >
                <Save size={14} />
                Сохранить
              </button>
              <button
                className="btn btn-soft btn-sm"
                onClick={() =>
                  void openExternal('https://portal.azure.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade')
                }
              >
                <ExternalLink size={14} />
                Azure Portal
              </button>
            </div>
            <div className="installed-note">
              <Info size={14} />
              <span>
                Без Client ID работают офлайн-аккаунты. С ним в окне «Аккаунты» появится вход по коду Microsoft: он
                добавит лицензионный аккаунт вместе с игровым профилем и скином.
              </span>
            </div>
          </div>
        </section>

        {/* ============================ About ============================ */}
        <section className="settings-card span-2">
          <div className="settings-card-head">
            <span className="settings-icon about">
              <Info size={19} />
            </span>
            <div className="settings-card-head-text">
              <h2 className="settings-title">О программе</h2>
              <p className="settings-sub">BritonLauncher — быстрый и красивый лаунчер Minecraft: Java Edition</p>
            </div>
            {isPremium ? (
              <span className="chip chip-premium" style={{ marginLeft: 'auto' }}>
                <Crown size={11} />
                Premium · v{appInfo?.version || '2.2.0'}
              </span>
            ) : (
              <span className="chip" style={{ marginLeft: 'auto' }}>
                Free · v{appInfo?.version || '2.2.0'}
              </span>
            )}
          </div>
          <div className="settings-body">
            <div className="about-grid">
              <div className="about-item">
                <span className="about-label">Редакция</span>
                <span className="about-value">
                  {isPremium
                    ? `Premium — активна лицензия ${license?.keyId || '—'}. Открыты тема «Чёрное золото», JVM-пресеты и Premium-бейджи.`
                    : `Free — RP-сборки, ресурс-паки, моды, версии и запуск игры бесплатны. Premium открывает тему «Чёрное золото», JVM-пресеты и бейджи за ${PREMIUM_PRICE}.`}
                </span>
              </div>
              <div className="about-item">
                <span className="about-label">Сборка</span>
                <span className="about-value">
                  {appInfo
                    ? `${appInfo.platform === 'win32' ? 'Windows' : appInfo.platform} · ${appInfo.arch} · ${
                        isElectron ? 'Electron' : 'веб-превью'
                      }`
                    : '—'}
                </span>
              </div>
              <div className="about-item">
                <span className="about-label">Данные лаунчера</span>
                <CopyPath value={paths?.userData} />
              </div>
              <div className="about-item">
                <span className="about-label">Файл конфигурации</span>
                <CopyPath value={paths?.configFile} />
              </div>
              <div className="about-item">
                <span className="about-label">Java-рантаймы</span>
                <CopyPath value={paths?.runtimesDir} />
              </div>
            </div>
            <p className="field-hint" style={{ marginTop: 14 }}>
              BritonLauncher — независимый проект. Не связан с Mojang Studios, Microsoft и Modrinth. Minecraft является
              торговой маркой Mojang Studios.
            </p>
          </div>
        </section>
      </div>
    </div>
  );
}
