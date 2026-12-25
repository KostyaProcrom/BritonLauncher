'use strict';

/*
 * Offline license verification for BritonLauncher Premium.
 *
 * Supported keys:
 *  1. BRITON-<payloadBase64Url>.<signatureBase64Url> — Ed25519-signed keys
 *     issued by tools/issue-license.cjs. Payload: v1.<keyId>.<issuedAtUnixMs>,
 *     signature over the UTF-8 payload bytes.
 *  2. owned-…-kosmosbot — fixed seller keys (purchase in ruscord via
 *     @kosmosstudio_bot), checked against a SHA-256 hash allowlist so the
 *     plaintext keys are not stored in the source or bundle.
 *
 * Only the PUBLIC signing key and the key hashes live in the app. The matching
 * private key is kept outside git (.license/private.pem).
 */
const crypto = require('node:crypto');

const PREMIUM_CHANNEL = 'ruscord';
const PREMIUM_CONTACT = '@kosmosstudio_bot';
const PREMIUM_PRICE_RUB = 299;
const KEY_PREFIX = 'BRITON-';
const KEY_VERSION = 'v1';

// SHA-256 hashes (hex) of the fixed owned-…-kosmosbot keys sold via ruscord.
const OWNED_KEY_HASHES = [
  '88eef0c72cb60e1e73575dbb45e99c26af05b50c730890edcebc0eb5f39779b0',
  '8282994fa4be9c78f3902bf5f42e64b06e761657c8bd783ab2076b91af7326f3',
  '21e3951c790c1251b4a545f60499d88281dea5ba57aaebdfe1a34715ca12dde6',
  '227253ec522abf3a6e3a724694ff43228164b85eac33da307bcccb9f2fbb243e',
];

// Replace only by running tools/keygen-license.cjs and embedding the new public key.
const PUBLIC_KEY_PEM = [
  '-----BEGIN PUBLIC KEY-----',
  'MCowBQYDK2VwAyEAjwYVd15nI8DueiABVEoJzFFEwv0Hbo9JfLk0M7OkI6g=',
  '-----END PUBLIC KEY-----',
  '',
].join('\n');

const PUBLIC_KEY = crypto.createPublicKey(PUBLIC_KEY_PEM);
const KEY_RE = /^BRITON-([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)$/;
const KEY_ID_RE = /^[A-Za-z0-9]{6,32}$/;
const OWNED_KEY_RE = /^owned-.{6,64}-kosmosbot$/;
const MIN_ISSUED_AT = 1577836800000; // 2020-01-01T00:00:00Z
const MAX_FUTURE_SKEW_MS = 24 * 60 * 60 * 1000;

function invalid(error) {
  return { valid: false, keyId: '', issuedAt: 0, error };
}

/** Removes whitespace, normalises the BRITON- prefix and the owned/suffix markers. */
function normalizeKey(raw) {
  if (typeof raw !== 'string') return '';
  const key = raw.replace(/\s+/g, '');
  if (/^owned-/i.test(key) || /-kosmosbot$/i.test(key)) {
    return key.replace(/^owned-/i, 'owned-').replace(/-kosmosbot$/i, '-kosmosbot');
  }
  return key.replace(/^briton-/i, KEY_PREFIX);
}

/** Checks a normalised owned-…-kosmosbot key against the hash allowlist. */
function verifyOwnedKey(key) {
  if (!OWNED_KEY_RE.test(key)) return null;
  const digest = crypto.createHash('sha256').update(key, 'utf8').digest();
  for (const hashHex of OWNED_KEY_HASHES) {
    const expected = Buffer.from(hashHex, 'hex');
    if (expected.length === digest.length && crypto.timingSafeEqual(expected, digest)) {
      return {
        valid: true,
        keyId: `OWNED-${hashHex.slice(0, 6).toUpperCase()}`,
        issuedAt: 0,
        error: null,
      };
    }
  }
  return null;
}

/**
 * Verifies a license key offline.
 * @returns {{ valid: boolean, keyId: string, issuedAt: number, error: string | null }}
 */
function verifyLicenseKey(raw) {
  const key = normalizeKey(raw);
  if (!key) return invalid('Введите лицензионный ключ.');

  if (/^owned-/i.test(key) || /-kosmosbot$/i.test(key)) {
    if (!OWNED_KEY_RE.test(key)) {
      return invalid('Неверный формат ключа. Ключ должен быть формата BRITON-… или owned-…-kosmosbot.');
    }
    const owned = verifyOwnedKey(key);
    if (owned) return owned;
    return invalid('Ключ недействителен: такой ключ не найден среди выданных. Проверьте, что он скопирован полностью.');
  }

  const match = KEY_RE.exec(key);
  if (!match) {
    return invalid('Неверный формат ключа. Ключ должен быть формата BRITON-… или owned-…-kosmosbot.');
  }

  let payloadBytes;
  let signatureBytes;
  try {
    payloadBytes = Buffer.from(match[1], 'base64url');
    signatureBytes = Buffer.from(match[2], 'base64url');
  } catch {
    return invalid('Не удалось декодировать ключ. Проверьте, что он скопирован полностью.');
  }

  if (payloadBytes.length === 0 || payloadBytes.length > 256) {
    return invalid('Повреждённые данные ключа.');
  }
  if (signatureBytes.length !== 64) {
    return invalid('Неверная подпись ключа. Проверьте, что ключ скопирован полностью.');
  }

  let valid = false;
  try {
    valid = crypto.verify(null, payloadBytes, PUBLIC_KEY, signatureBytes);
  } catch {
    valid = false;
  }
  if (!valid) {
    return invalid('Ключ недействителен: цифровая подпись не совпадает. Проверьте, что ключ скопирован полностью.');
  }

  const payload = payloadBytes.toString('utf8');
  const parts = payload.split('.');
  if (parts.length !== 3 || parts[0] !== KEY_VERSION) {
    return invalid('Неподдерживаемая версия или формат ключа.');
  }
  const keyId = parts[1];
  if (!KEY_ID_RE.test(keyId)) {
    return invalid('Повреждённый идентификатор ключа.');
  }
  if (!/^\d{10,16}$/.test(parts[2])) {
    return invalid('Повреждённая дата выдачи ключа.');
  }
  const issuedAt = Number(parts[2]);
  if (!Number.isSafeInteger(issuedAt) || issuedAt < MIN_ISSUED_AT || issuedAt > Date.now() + MAX_FUTURE_SKEW_MS) {
    return invalid('Некорректная дата выдачи ключа.');
  }

  return { valid: true, keyId: keyId.toUpperCase(), issuedAt, error: null };
}

module.exports = {
  PREMIUM_CHANNEL,
  PREMIUM_CONTACT,
  PREMIUM_PRICE_RUB,
  KEY_PREFIX,
  KEY_VERSION,
  PUBLIC_KEY_PEM,
  normalizeKey,
  verifyLicenseKey,
};
