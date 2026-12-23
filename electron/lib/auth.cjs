'use strict';

const { getConfig, getPublicConfig, mutate, randomId } = require('./store.cjs');
const { offlineUuid, isValidNickname, sleep } = require('./util.cjs');
const { fetchWithTimeout } = require('./network.cjs');

const DEVICE_CODE_URL = 'https://login.microsoftonline.com/consumers/oauth2/v2.0/devicecode';
const TOKEN_URL = 'https://login.microsoftonline.com/consumers/oauth2/v2.0/token';
const SCOPE = 'XboxLive.signin offline_access';

const sessions = new Map();

async function postForm(url, form, timeout = 25000) {
  const res = await fetchWithTimeout(
    url,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(form).toString(),
    },
    timeout,
  );
  let json = null;
  try {
    json = await res.json();
  } catch {
    json = null;
  }
  return { ok: res.ok, status: res.status, json };
}

async function postJson(url, body, headers = {}, timeout = 25000) {
  const res = await fetchWithTimeout(
    url,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...headers },
      body: JSON.stringify(body),
    },
    timeout,
  );
  let json = null;
  try {
    json = await res.json();
  } catch {
    json = null;
  }
  return { ok: res.ok, status: res.status, json };
}

function xstsErrorMessage(xerr) {
  switch (String(xerr)) {
    case '2148916233':
      return 'У аккаунта Microsoft нет профиля Xbox. Создайте его на xbox.com и повторите попытку.';
    case '2148916235':
      return 'Xbox Live недоступен в вашем регионе.';
    case '2148916236':
    case '2148916237':
      return 'Требуется подтверждение взрослого (детский аккаунт).';
    case '2148916238':
      return 'Детский аккаунт не может войти без разрешения родителя.';
    case '2148916227':
      return 'Аккаунт Xbox Live заблокирован.';
    default:
      return `Не удалось авторизоваться в Xbox Live (код ${xerr || 'неизвестен'}).`;
  }
}

/** Completes the Xbox Live -> XSTS -> Minecraft services chain. */
async function loginWithMicrosoft(msAccessToken, msRefreshToken, expiresIn, clientId) {
  const xbl = await postJson('https://user.auth.xboxlive.com/user/authenticate', {
    Properties: {
      AuthMethod: 'RPS',
      SiteName: 'user.auth.xboxlive.com',
      RpsTicket: `d=${msAccessToken}`,
    },
    RelyingParty: 'http://auth.xboxlive.com',
    TokenType: 'JWT',
  });
  if (!xbl.ok || !xbl.json?.Token) {
    throw new Error('Не удалось войти в Xbox Live. Проверьте, что у аккаунта Microsoft есть профиль Xbox.');
  }
  const xblToken = xbl.json.Token;
  const uhs = xbl.json.DisplayClaims?.xui?.[0]?.uhs;
  if (!uhs) throw new Error('Xbox Live не вернул идентификатор пользователя.');

  const xsts = await postJson('https://xsts.auth.xboxlive.com/xsts/authorize', {
    Properties: { SandboxId: 'RETAIL', UserTokens: [xblToken] },
    RelyingParty: 'rp://api.minecraftservices.com/',
    TokenType: 'JWT',
  });
  if (!xsts.ok || !xsts.json?.Token) {
    if (xsts.json?.XErr) throw new Error(xstsErrorMessage(xsts.json.XErr));
    throw new Error('Не удалось получить токен XSTS для Minecraft.');
  }
  const xstsToken = xsts.json.Token;

  const mc = await postJson('https://api.minecraftservices.com/authentication/login_with_xbox', {
    identityToken: `XBL3.0 x=${uhs};${xstsToken}`,
  });
  if (!mc.ok || !mc.json?.access_token) {
    throw new Error('Minecraft Services отклонил вход. Попробуйте ещё раз.');
  }
  const mcToken = mc.json.access_token;
  const mcExpiresIn = Number(mc.json.expires_in) || 86400;

  const profileRes = await fetchWithTimeout(
    'https://api.minecraftservices.com/minecraft/profile',
    { headers: { Authorization: `Bearer ${mcToken}`, Accept: 'application/json' } },
    20000,
  );
  if (profileRes.status === 404) {
    throw new Error('К этому аккаунту Microsoft не привязана Minecraft: Java Edition.');
  }
  const profile = await profileRes.json().catch(() => null);
  if (!profileRes.ok || !profile?.id || !profile?.name) {
    throw new Error('Не удалось получить профиль Minecraft.');
  }

  const now = Date.now();
  const accountData = {
    type: 'microsoft',
    name: profile.name,
    uuid: profile.id,
    accessToken: mcToken,
    refreshToken: msRefreshToken || '',
    expiresAt: now + mcExpiresIn * 1000,
  };

  let savedAccount = null;
  await mutate((cfg) => {
    const existing = cfg.accounts.find((a) => a.type === 'microsoft' && a.uuid === profile.id);
    if (existing) {
      Object.assign(existing, accountData);
      savedAccount = existing;
    } else {
      savedAccount = { id: randomId('acc'), createdAt: now, ...accountData };
      cfg.accounts.push(savedAccount);
    }
    cfg.selectedAccountId = savedAccount.id;
    if (clientId) cfg.microsoftClientId = clientId;
  });
  return { account: { id: savedAccount.id, type: 'microsoft', name: savedAccount.name, uuid: savedAccount.uuid }, config: getPublicConfig() };
}

async function addOfflineAccount(name) {
  const nick = String(name || '').trim();
  if (!isValidNickname(nick)) {
    throw new Error('Никнейм должен содержать 3–16 символов: латинские буквы, цифры и «_».');
  }
  let created = null;
  let existed = false;
  await mutate((cfg) => {
    const existing = cfg.accounts.find((a) => a.type === 'offline' && a.name.toLowerCase() === nick.toLowerCase());
    if (existing) {
      cfg.selectedAccountId = existing.id;
      created = existing;
      existed = true;
      return;
    }
    created = {
      id: randomId('acc'),
      type: 'offline',
      name: nick,
      uuid: offlineUuid(nick),
      createdAt: Date.now(),
    };
    cfg.accounts.push(created);
    cfg.selectedAccountId = created.id;
  });
  return { account: { id: created.id, type: created.type, name: created.name, uuid: created.uuid }, existed, config: getPublicConfig() };
}

async function selectAccount(accountId) {
  await mutate((cfg) => {
    if (!cfg.accounts.some((a) => a.id === accountId)) throw new Error('Аккаунт не найден');
    cfg.selectedAccountId = accountId;
  });
  return getPublicConfig();
}

async function removeAccount(accountId) {
  await mutate((cfg) => {
    if (cfg.accounts.length <= 1) throw new Error('Нельзя удалить единственный аккаунт');
    const idx = cfg.accounts.findIndex((a) => a.id === accountId);
    if (idx === -1) throw new Error('Аккаунт не найден');
    cfg.accounts.splice(idx, 1);
    if (cfg.selectedAccountId === accountId) cfg.selectedAccountId = cfg.accounts[0].id;
  });
  return getPublicConfig();
}

async function startMicrosoftDeviceLogin(clientIdInput) {
  const cfg = getConfig();
  const clientId = String(clientIdInput || cfg.microsoftClientId || '').trim();
  if (!clientId) throw new Error('Укажите Azure Client ID приложения.');
  if (cfg.microsoftClientId !== clientId) {
    await mutate((c) => {
      c.microsoftClientId = clientId;
    });
  }

  const res = await postForm(DEVICE_CODE_URL, { client_id: clientId, scope: SCOPE });
  if (!res.ok || !res.json?.device_code) {
    const desc = res.json?.error_description || res.json?.error || 'неизвестная ошибка';
    throw new Error(`Не удалось начать вход Microsoft: ${desc}`);
  }
  const sessionId = randomId('ms');
  const interval = Number(res.json.interval) || 5;
  sessions.set(sessionId, {
    clientId,
    deviceCode: res.json.device_code,
    interval,
    expiresAt: Date.now() + (Number(res.json.expires_in) || 900) * 1000,
    cancelled: false,
  });
  return {
    sessionId,
    userCode: res.json.user_code,
    verificationUri: res.json.verification_uri || 'https://www.microsoft.com/link',
    expiresIn: Number(res.json.expires_in) || 900,
    interval,
    message: res.json.message || '',
  };
}

async function waitMicrosoftLogin(sessionId) {
  const session = sessions.get(sessionId);
  if (!session) throw new Error('Сессия входа не найдена. Начните вход заново.');
  const pendingErrors = new Set(['authorization_pending']);
  try {
    while (Date.now() < session.expiresAt) {
      if (session.cancelled) throw new Error('Вход отменён');
      await sleep(session.interval * 1000);
      if (session.cancelled) throw new Error('Вход отменён');
      const res = await postForm(TOKEN_URL, {
        grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
        client_id: session.clientId,
        device_code: session.deviceCode,
      });
      const body = res.json || {};
      if (body.error === 'authorization_pending' || pendingErrors.has(body.error)) continue;
      if (body.error === 'slow_down') {
        session.interval += 5;
        continue;
      }
      if (body.error === 'expired_token') throw new Error('Срок действия кода истёк. Получите новый код.');
      if (body.error === 'authorization_declined' || body.error === 'access_denied') {
        throw new Error('Вход был отклонён в браузере.');
      }
      if (body.error) throw new Error(body.error_description || `Ошибка входа: ${body.error}`);
      if (!body.access_token) throw new Error('Сервер Microsoft не вернул токен доступа.');
      const result = await loginWithMicrosoft(body.access_token, body.refresh_token, body.expires_in, session.clientId);
      return result;
    }
    throw new Error('Срок действия кода истёк. Получите новый код.');
  } finally {
    sessions.delete(sessionId);
  }
}

function cancelMicrosoftLogin(sessionId) {
  const session = sessions.get(sessionId);
  if (session) session.cancelled = true;
  return { ok: true };
}

/** Refreshes an expired Microsoft/Minecraft session before launching. */
async function ensureFreshMicrosoft(account) {
  if (!account || account.type !== 'microsoft') return account;
  const cfg = getConfig();
  if (account.accessToken && account.expiresAt > Date.now() + 60_000) return account;
  if (!account.refreshToken) return account;
  if (!cfg.microsoftClientId) {
    if (account.expiresAt && account.expiresAt <= Date.now()) {
      throw new Error('Сессия Microsoft истекла. Войдите в аккаунт заново или укажите Azure Client ID в настройках.');
    }
    return account;
  }
  let refreshed = null;
  try {
    const res = await postForm(TOKEN_URL, {
      client_id: cfg.microsoftClientId,
      grant_type: 'refresh_token',
      refresh_token: account.refreshToken,
      scope: SCOPE,
    });
    if (!res.ok || !res.json?.access_token) {
      throw new Error(res.json?.error_description || 'не удалось обновить токен');
    }
    refreshed = res.json;
  } catch (err) {
    throw new Error(`Не удалось обновить сессию Microsoft: ${err.message}. Войдите в аккаунт заново.`);
  }
  const result = await loginWithMicrosoft(
    refreshed.access_token,
    refreshed.refresh_token || account.refreshToken,
    refreshed.expires_in,
    cfg.microsoftClientId,
  );
  const updated = getConfig().accounts.find((a) => a.id === result.account.id);
  return updated ? { ...updated } : account;
}

module.exports = {
  addOfflineAccount,
  selectAccount,
  removeAccount,
  startMicrosoftDeviceLogin,
  waitMicrosoftLogin,
  cancelMicrosoftLogin,
  ensureFreshMicrosoft,
};
