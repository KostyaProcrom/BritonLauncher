#!/usr/bin/env node
'use strict';

/*
 * Generates a fresh Ed25519 key pair for BritonLauncher Premium licenses.
 * The private key is written to .license/private.pem (gitignored) and must
 * never be committed or shared. The public key is printed so it can be
 * embedded in electron/lib/license.cjs.
 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const root = path.join(__dirname, '..');
const dir = path.join(root, '.license');
const privatePath = path.join(dir, 'private.pem');
const publicPath = path.join(dir, 'public.pem');

const args = new Set(process.argv.slice(2));
if (args.has('--help') || args.has('-h')) {
  console.log('Usage: node tools/keygen-license.cjs [--force]');
  console.log('Creates .license/private.pem and .license/public.pem (Ed25519).');
  process.exit(0);
}

if (fs.existsSync(privatePath) && !args.has('--force')) {
  console.error('Private key already exists: .license/private.pem');
  console.error('Refusing to overwrite it — existing license keys depend on it.');
  console.error('Pass --force only if you really want to rotate the key pair.');
  process.exit(1);
}

fs.mkdirSync(dir, { recursive: true });
const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
const privatePem = privateKey.export({ type: 'pkcs8', format: 'pem' });
const publicPem = publicKey.export({ type: 'spki', format: 'pem' });

fs.writeFileSync(privatePath, privatePem, { encoding: 'utf8', mode: 0o600 });
fs.writeFileSync(publicPath, publicPem, 'utf8');

console.log('Private key saved to .license/private.pem (gitignored — back it up and keep it secret).');
console.log('Public key saved to .license/public.pem. Embed this in electron/lib/license.cjs:');
console.log('');
console.log(publicPem.trim());
