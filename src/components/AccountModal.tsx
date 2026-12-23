import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  BadgeCheck,
  CircleAlert,
  Copy,
  ExternalLink,
  Globe,
  Info,
  ShieldCheck,
  Trash2,
  UserPlus,
} from 'lucide-react';
import { Modal } from './ui';
import { SkinFace } from './Avatar';
import { bridge, cleanError, isElectron } from '../lib/bridge';
import { useAppStore } from '../store';
import type { Account, DeviceCodeResponse } from '../types';

type View = 'list' | 'offline' | 'microsoft' | 'remove';

interface MsSession extends DeviceCodeResponse {
  issuedAt: number;
}

const NICK_RE = /^[A-Za-z0-9_]{3,16}$/;

function shortUuid(uuid: string): string {
  const hex = String(uuid || '').replace(/-/g, '');
  if (hex.length < 12) return uuid || '—';
  return `${hex.slice(0, 8)}…${hex.slice(-4)}`;
}

export function AccountModal() {
  const open = useAppStore((s) => s.accountModalOpen);
  const setOpen = useAppStore((s) => s.setAccountModalOpen);
  const config = useAppStore((s) => s.config);
  const applyConfig = useAppStore((s) => s.applyConfig);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const pushToast = useAppStore((s) => s.pushToast);

  const [view, setView] = useState<View>('list');
  const [removeTarget, setRemoveTarget] = useState<Account | null>(null);
  const [removing, setRemoving] = useState(false);
  const [selectingId, setSelectingId] = useState<string | null>(null);

  // Offline form
  const [nick, setNick] = useState('');
  const [previewName, setPreviewName] = useState('Briton');
  const [offlineBusy, setOfflineBusy] = useState(false);
  const [offlineError, setOfflineError] = useState<string | null>(null);

  // Microsoft device-code flow
  const [msClientId, setMsClientId] = useState('');
  const [msSession, setMsSession] = useState<MsSession | null>(null);
  const [msBusy, setMsBusy] = useState(false);
  const [msError, setMsError] = useState<string | null>(null);
  const [tick, setTick] = useState(() => Date.now());

  const activeSessionRef = useRef<string | null>(null);
  const mountedRef = useRef(true);
  const openRef = useRef(open);

  useEffect(() => {
    openRef.current = open;
  }, [open]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      const active = activeSessionRef.current;
      if (active) {
        activeSessionRef.current = null;
        void bridge.auth.msCancel(active).catch(() => {});
      }
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    setView('list');
    setRemoveTarget(null);
    setNick('');
    setOfflineError(null);
    setOfflineBusy(false);
    setMsError(null);
    setMsSession(null);
    setMsBusy(false);
  }, [open]);

  // Debounce the nickname used for the head preview to avoid a request per keystroke.
  useEffect(() => {
    const t = window.setTimeout(() => setPreviewName(nick.trim() || 'Briton'), 450);
    return () => window.clearTimeout(t);
  }, [nick]);

  // Countdown for the device code.
  useEffect(() => {
    if (!msSession) return;
    setTick(Date.now());
    const id = window.setInterval(() => setTick(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [msSession]);

  const cancelActiveSession = () => {
    const active = activeSessionRef.current;
    activeSessionRef.current = null;
    if (active) void bridge.auth.msCancel(active).catch(() => {});
  };

  const close = () => {
    cancelActiveSession();
    setMsSession(null);
    setMsBusy(false);
    setOpen(false);
  };

  const copyText = async (text: string, title: string) => {
    try {
      await navigator.clipboard.writeText(text);
      pushToast('success', title, text);
    } catch {
      pushToast('error', 'Не удалось скопировать', 'Буфер обмена недоступен');
    }
  };

  const openLink = async (url: string) => {
    try {
      await bridge.app.openExternal(url);
    } catch (err) {
      pushToast('error', 'Не удалось открыть ссылку', cleanError(err));
    }
  };

  // ------------------------------ Accounts ------------------------------

  const selectAccount = async (account: Account) => {
    if (!config || config.selectedAccountId === account.id) return;
    setSelectingId(account.id);
    try {
      const cfg = await bridge.accounts.select(account.id);
      applyConfig(cfg);
      pushToast('success', 'Аккаунт выбран', account.name);
    } catch (err) {
      pushToast('error', 'Не удалось выбрать аккаунт', cleanError(err));
    } finally {
      setSelectingId(null);
    }
  };

  const confirmRemove = async () => {
    if (!removeTarget) return;
    setRemoving(true);
    try {
      const cfg = await bridge.accounts.remove(removeTarget.id);
      applyConfig(cfg);
      pushToast('success', 'Аккаунт удалён', removeTarget.name);
      setRemoveTarget(null);
      setView('list');
    } catch (err) {
      pushToast('error', 'Не удалось удалить аккаунт', cleanError(err));
    } finally {
      setRemoving(false);
    }
  };

  // ------------------------------ Offline ------------------------------

  const trimmedNick = nick.trim();
  const nickValid = NICK_RE.test(trimmedNick);

  const submitOffline = async () => {
    if (!nickValid) {
      setOfflineError('Никнейм должен содержать 3–16 символов: латинские буквы, цифры и «_».');
      return;
    }
    setOfflineBusy(true);
    setOfflineError(null);
    try {
      const res = await bridge.accounts.addOffline(trimmedNick);
      applyConfig(res.config);
      pushToast(
        'success',
        res.existed ? 'Аккаунт уже был — выбран' : 'Офлайн-аккаунт добавлен',
        `Играем как ${res.account.name}`,
      );
      setNick('');
      setOpen(false);
    } catch (err) {
      setOfflineError(cleanError(err));
    } finally {
      setOfflineBusy(false);
    }
  };

  // ------------------------------ Microsoft ------------------------------

  const waitMs = async (sessionId: string) => {
    try {
      const res = await bridge.auth.msWait(sessionId);
      if (activeSessionRef.current !== sessionId || !mountedRef.current) return;
      activeSessionRef.current = null;
      applyConfig(res.config);
      pushToast('success', 'Вход выполнен', `Аккаунт «${res.account.name}» добавлен и выбран`);
      setMsSession(null);
      setMsBusy(false);
      setOpen(false);
    } catch (err) {
      if (activeSessionRef.current !== sessionId || !mountedRef.current) return;
      activeSessionRef.current = null;
      setMsSession(null);
      setMsBusy(false);
      setMsError(cleanError(err));
    }
  };

  const startMs = async (clientId: string) => {
    setMsError(null);
    setMsBusy(true);
    setMsSession(null);
    try {
      const dc = await bridge.auth.msStart(clientId);
      if (!mountedRef.current || !openRef.current) {
        void bridge.auth.msCancel(dc.sessionId).catch(() => {});
        return;
      }
      activeSessionRef.current = dc.sessionId;
      setMsSession({ ...dc, issuedAt: Date.now() });
      setMsBusy(false);
      void waitMs(dc.sessionId);
    } catch (err) {
      if (!mountedRef.current) return;
      setMsBusy(false);
      setMsError(cleanError(err));
    }
  };

  const openMicrosoftView = () => {
    const saved = config?.microsoftClientId || '';
    setMsClientId(saved);
    setMsError(null);
    setMsSession(null);
    setMsBusy(false);
    setView('microsoft');
    if (saved) void startMs(saved);
  };

  const submitMicrosoft = async () => {
    const value = msClientId.trim();
    if (!value) return;
    if (value !== (config?.microsoftClientId || '')) {
      await updateSettings({ microsoftClientId: value });
    }
    await startMs(value);
  };

  const backFromMicrosoft = () => {
    cancelActiveSession();
    setMsSession(null);
    setMsBusy(false);
    setMsError(null);
    setView('list');
  };

  if (!open || !config) return null;

  const accounts = config.accounts;
  const remainingMs = msSession ? Math.max(0, msSession.issuedAt + msSession.expiresIn * 1000 - tick) : 0;
  const remainingLabel = `${String(Math.floor(remainingMs / 60000)).padStart(2, '0')}:${String(
    Math.floor((remainingMs % 60000) / 1000),
  ).padStart(2, '0')}`;

  const heading: Record<View, { title: string; subtitle?: string }> = {
    list: { title: 'Аккаунты', subtitle: 'Выберите активный аккаунт или добавьте новый' },
    offline: { title: 'Новый офлайн-аккаунт', subtitle: 'Никнейм для одиночной игры и серверов без лицензии' },
    microsoft: { title: 'Вход через Microsoft', subtitle: 'Лицензионный аккаунт Minecraft: Java Edition' },
    remove: { title: 'Удалить аккаунт?', subtitle: removeTarget?.name },
  };

  return (
    <Modal
      title={heading[view].title}
      subtitle={heading[view].subtitle}
      onClose={view === 'remove' ? () => setView('list') : close}
      footer={
        view === 'list' ? (
          <button className="btn btn-soft" onClick={close}>
            Готово
          </button>
        ) : view === 'offline' ? (
          <>
            <button
              className="btn btn-ghost"
              onClick={() => {
                setView('list');
                setOfflineError(null);
              }}
              disabled={offlineBusy}
            >
              <ArrowLeft size={15} />
              Назад
            </button>
            <button className="btn btn-primary" onClick={() => void submitOffline()} disabled={!nickValid || offlineBusy}>
              {offlineBusy ? <span className="spinner" style={{ width: 13, height: 13 }} /> : <UserPlus size={15} />}
              Добавить аккаунт
            </button>
          </>
        ) : view === 'microsoft' ? (
          <>
            <button className="btn btn-ghost" onClick={backFromMicrosoft}>
              <ArrowLeft size={15} />
              {msSession ? 'Отменить вход' : 'Назад'}
            </button>
            {!msSession && (
              <button
                className="btn btn-primary"
                onClick={() => void submitMicrosoft()}
                disabled={msBusy || !msClientId.trim()}
              >
                {msBusy ? <span className="spinner" style={{ width: 13, height: 13 }} /> : <Globe size={15} />}
                {msBusy ? 'Получаем код…' : msError ? 'Попробовать снова' : 'Получить код'}
              </button>
            )}
          </>
        ) : (
          <>
            <button className="btn btn-ghost" onClick={() => setView('list')} disabled={removing}>
              Отмена
            </button>
            <button className="btn btn-danger-solid" onClick={() => void confirmRemove()} disabled={removing}>
              {removing ? <span className="spinner" style={{ width: 14, height: 14 }} /> : <Trash2 size={15} />}
              Удалить
            </button>
          </>
        )
      }
    >
      {/* ============================== LIST ============================== */}
      {view === 'list' && (
        <>
          <div className="account-list">
            {accounts.map((acc) => {
              const selected = acc.id === config.selectedAccountId;
              return (
                <div key={acc.id} className={`account-row ${selected ? 'selected' : ''}`}>
                  <SkinFace name={acc.name} size={44} radius={13} />
                  <button
                    className="account-row-main"
                    onClick={() => void selectAccount(acc)}
                    title={selected ? 'Активный аккаунт' : 'Выбрать аккаунт'}
                    disabled={selectingId === acc.id}
                  >
                    <span className="account-row-name">
                      {acc.name}
                      {selected && <span className="chip chip-accent">Активный</span>}
                    </span>
                    <span className="account-row-sub">
                      {acc.type === 'microsoft' ? 'Microsoft · лицензия' : 'Офлайн-аккаунт'} · {shortUuid(acc.uuid)}
                    </span>
                  </button>
                  {acc.type === 'microsoft' && (
                    <span className="chip chip-blue account-row-ms">
                      <BadgeCheck size={12} />
                      MS
                    </span>
                  )}
                  <button
                    className="btn btn-icon btn-sm account-row-remove"
                    disabled={accounts.length <= 1 || selectingId === acc.id}
                    onClick={() => {
                      setRemoveTarget(acc);
                      setView('remove');
                    }}
                    title={accounts.length <= 1 ? 'Нельзя удалить единственный аккаунт' : 'Удалить аккаунт'}
                    aria-label="Удалить аккаунт"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              );
            })}
          </div>

          <div className="account-add-label">Добавить аккаунт</div>
          <div className="account-add-grid">
            <button
              className="account-add"
              onClick={() => {
                setNick('');
                setOfflineError(null);
                setView('offline');
              }}
            >
              <span className="account-add-icon">
                <UserPlus size={19} />
              </span>
              <span className="account-add-info">
                <span className="account-add-title">Офлайн-аккаунт</span>
                <span className="account-add-desc">Без пароля — для одиночной игры и серверов без лицензии</span>
              </span>
            </button>
            <button className="account-add ms" onClick={openMicrosoftView}>
              <span className="account-add-icon ms">
                <BadgeCheck size={19} />
              </span>
              <span className="account-add-info">
                <span className="account-add-title">Войти через Microsoft</span>
                <span className="account-add-desc">Лицензионный аккаунт Minecraft: Java Edition</span>
              </span>
            </button>
          </div>
        </>
      )}

      {/* ============================== OFFLINE ============================== */}
      {view === 'offline' && (
        <>
          <div className="offline-form">
            <div className="offline-preview">
              <SkinFace name={previewName} size={76} radius={20} />
            </div>
            <div className="field" style={{ flex: 1, minWidth: 0 }}>
              <span className="field-label">Никнейм</span>
              <input
                className="input"
                autoFocus
                value={nick}
                maxLength={16}
                spellCheck={false}
                placeholder="Например, Briton"
                onChange={(event) => {
                  setNick(event.target.value);
                  setOfflineError(null);
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') void submitOffline();
                }}
              />
              <span className={`field-hint ${trimmedNick && !nickValid ? 'error' : ''}`}>
                3–16 символов: латинские буквы, цифры и «_»
              </span>
            </div>
          </div>

          {offlineError && (
            <div className="install-note error" style={{ marginTop: 14 }}>
              <CircleAlert size={15} />
              <span>{offlineError}</span>
            </div>
          )}

          <div className="install-note" style={{ marginTop: 16 }}>
            <Info size={15} />
            <span>
              Офлайн-аккаунт не требует пароля и подходит для одиночной игры. На серверах с проверкой лицензии
              (online-mode) войти с ним не получится.
            </span>
          </div>
        </>
      )}

      {/* ============================== MICROSOFT ============================== */}
      {view === 'microsoft' && (
        <>
          {msError && !msSession && (
            <div className="install-note error" style={{ marginBottom: 14 }}>
              <CircleAlert size={15} />
              <span>{msError}</span>
            </div>
          )}

          {msSession ? (
            <div className="device-flow">
              <div className="device-steps">
                <div className="device-step">
                  <span className="device-step-num">1</span>
                  <div className="device-step-body">
                    <b>Откройте страницу входа</b>
                    <p>Введите код на сайте Microsoft в браузере.</p>
                    <div className="device-link-row">
                      <span className="mono selectable">{msSession.verificationUri.replace(/^https?:\/\//, '')}</span>
                      <button className="btn btn-soft btn-sm" onClick={() => void openLink(msSession.verificationUri)}>
                        <ExternalLink size={13} />
                        Открыть
                      </button>
                    </div>
                  </div>
                </div>

                <div className="device-step">
                  <span className="device-step-num">2</span>
                  <div className="device-step-body">
                    <b>Введите код с экрана</b>
                    <div className="device-code">
                      <span className="mono selectable">{msSession.userCode}</span>
                      <button
                        className="btn btn-icon btn-sm"
                        onClick={() => void copyText(msSession.userCode, 'Код скопирован')}
                        title="Скопировать код"
                        aria-label="Скопировать код"
                      >
                        <Copy size={15} />
                      </button>
                    </div>
                  </div>
                </div>

                <div className="device-step">
                  <span className="device-step-num">3</span>
                  <div className="device-step-body">
                    <b>Подтвердите вход</b>
                    <p>После подтверждения аккаунт появится в списке автоматически — окно закроется само.</p>
                  </div>
                </div>
              </div>

              <div className="device-wait">
                <span className="spinner" />
                <span>Ожидаем подтверждение…</span>
                <span className="device-timer mono">
                  {remainingMs > 0 ? `Код действует ещё ${remainingLabel}` : 'Срок действия кода истёк'}
                </span>
              </div>
            </div>
          ) : msBusy ? (
            <div className="device-starting">
              <span className="spinner" />
              Получаем код для входа…
            </div>
          ) : (
            <>
              <label className="field">
                <span className="field-label">Azure Client ID приложения</span>
                <input
                  className="input mono"
                  autoFocus
                  value={msClientId}
                  onChange={(event) => {
                    setMsClientId(event.target.value);
                    setMsError(null);
                  }}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' && msClientId.trim()) void submitMicrosoft();
                  }}
                  placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
                  spellCheck={false}
                  maxLength={64}
                />
                <span className="field-hint">
                  Client ID сохранится в настройках. Приложение Azure должно поддерживать «Allow public client flows» и
                  разрешение Xbox Live.
                </span>
              </label>
              <button
                className="btn btn-ghost btn-sm"
                style={{ marginTop: 10 }}
                onClick={() =>
                  void openLink('https://portal.azure.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade')
                }
              >
                <ExternalLink size={13} />
                Открыть Azure Portal
              </button>

              <div className="install-note" style={{ marginTop: 16 }}>
                <ShieldCheck size={15} />
                <span>
                  Пароль Microsoft вводится только на сайте Microsoft — BritonLauncher его не видит. Лаунчер получает
                  токен Xbox Live и игровой профиль Minecraft.
                </span>
              </div>
              {!isElectron && (
                <div className="install-note" style={{ marginTop: 10 }}>
                  <Info size={15} />
                  <span>Это веб-предпросмотр: вход Microsoft работает только в настольном приложении BritonLauncher.</span>
                </div>
              )}
            </>
          )}
        </>
      )}

      {/* ============================== REMOVE ============================== */}
      {view === 'remove' && removeTarget && (
        <div className="confirm-body">
          <span className="confirm-icon">
            <Trash2 size={20} />
          </span>
          <div>
            <p className="confirm-text">
              Аккаунт <b>«{removeTarget.name}»</b> будет удалён с этого компьютера. Миры, моды и настройки в папке игры
              не пострадают.
              {removeTarget.type === 'microsoft' && (
                <>
                  {' '}
                  Для повторного входа потребуется снова подтвердить код Microsoft.
                </>
              )}
            </p>
          </div>
        </div>
      )}
    </Modal>
  );
}
