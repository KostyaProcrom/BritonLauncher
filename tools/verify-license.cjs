#!/usr/bin/env node
'use strict';

/*
 * Checks a BritonLauncher Premium license key offline using the public key and
 * owned-key hash allowlist embedded in electron/lib/license.cjs.
 *
 * Usage:
 *   node tools/verify-license.cjs BRITON-...
 *   node tools/verify-license.cjs owned-...-kosmosbot
 */
const { normalizeKey, verifyLicenseKey } = require('../electron/lib/license.cjs');

const args = process.argv.slice(2);
if (args.length === 0 || args.includes('--help') || args.includes('-h')) {
  console.log('Usage: node tools/verify-license.cjs <license-key>');
  process.exit(args.length === 0 ? 1 : 0);
}

const key = normalizeKey(args.join(' '));
const result = verifyLicenseKey(key);
if (!result.valid) {
  console.error(`Ключ недействителен: ${result.error}`);
  process.exit(1);
}

const issued = result.issuedAt > 0 ? new Date(result.issuedAt).toLocaleString('ru-RU') : '— (бессрочный ключ продавца)';
console.log(`Ключ действителен. ID: ${result.keyId}. Выдан: ${issued}.`);
