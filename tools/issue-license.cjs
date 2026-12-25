#!/usr/bin/env node
'use strict';

/*
 * Issues a BritonLauncher Premium license key signed with the Ed25519 private
 * key from .license/private.pem (or BRITON_LICENSE_PRIVATE_KEY_FILE / env PEM).
 *
 * Usage:
 *   node tools/issue-license.cjs
 *   node tools/issue-license.cjs --id ABC12345
 *   node tools/issue-license.cjs --issued-at 1767225600000
 *
 * The key is printed to stdout as a single line — send it to the buyer.
 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const ID_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const root = path.join(__dirname, '..');

function readArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') out.help = true;
    else if (arg === '--id' || arg === '--key' || arg === '--issued-at') {
      const value = argv[++i];
      if (value === undefined) throw new Error(`Не указано значение для ${arg}`);
      out[arg.slice(2)] = value;
    } else {
      throw new Error(`Неизвестный аргумент: ${arg}`);
    }
  }
  return out;
}

function generateKeyId() {
  let id = '';
  for (let i = 0; i < 8; i++) id += ID_ALPHABET[crypto.randomInt(0, ID_ALPHABET.length)];
  return id;
}

function loadPrivateKey(args) {
  if (process.env.BRITON_LICENSE_PRIVATE_KEY) {
    return crypto.createPrivateKey(process.env.BRITON_LICENSE_PRIVATE_KEY.replace(/\\n/g, '\n'));
  }
  const file = args.key
    ? path.resolve(args.key)
    : process.env.BRITON_LICENSE_PRIVATE_KEY_FILE
      ? path.resolve(process.env.BRITON_LICENSE_PRIVATE_KEY_FILE)
      : path.join(root, '.license', 'private.pem');
  if (!fs.existsSync(file)) {
    throw new Error(
      `Не найден приватный ключ: ${file}\nСоздайте его командой «node tools/keygen-license.cjs» или укажите путь через --key.`,
    );
  }
  return crypto.createPrivateKey(fs.readFileSync(file, 'utf8'));
}

function issueLicense(privateKey, { id, issuedAt } = {}) {
  const keyId = String(id || generateKeyId()).trim().toUpperCase();
  if (!/^[A-Z0-9]{6,32}$/.test(keyId)) {
    throw new Error('ID ключа должен состоять из 6–32 латинских букв и цифр.');
  }
  const stamp = issuedAt === undefined ? Date.now() : Number(issuedAt);
  if (!Number.isSafeInteger(stamp) || stamp <= 0) {
    throw new Error('Дата выдачи (--issued-at) должна быть положительным целым числом миллисекунд Unix.');
  }
  const payload = `v1.${keyId}.${stamp}`;
  const payloadBytes = Buffer.from(payload, 'utf8');
  const signature = crypto.sign(null, payloadBytes, privateKey);
  const payloadPart = payloadBytes.toString('base64url');
  const signaturePart = signature.toString('base64url');
  return `BRITON-${payloadPart}.${signaturePart}`;
}

try {
  const args = readArgs(process.argv.slice(2));
  if (args.help) {
    console.log('Usage: node tools/issue-license.cjs [--id <6-32 alnum>] [--key <private.pem>] [--issued-at <unix ms>]');
    console.log('Prints a signed BritonLauncher Premium license key to stdout.');
    process.exit(0);
  }
  const privateKey = loadPrivateKey(args);
  console.log(issueLicense(privateKey, { id: args.id, issuedAt: args['issued-at'] }));
} catch (err) {
  console.error(err.message || String(err));
  process.exit(1);
}
