import { createServer } from 'vite';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import process from 'node:process';

const require = createRequire(import.meta.url);
const electronPath = require('electron');

const server = await createServer({ server: { port: 5173, strictPort: true, host: '127.0.0.1' } });
await server.listen();
const url = server.resolvedUrls?.local?.[0] || 'http://127.0.0.1:5173/';
server.printUrls();

const child = spawn(electronPath, ['.'], {
  stdio: 'inherit',
  env: { ...process.env, VITE_DEV_SERVER_URL: url },
  windowsHide: false,
});

const shutdown = async (code = 0) => {
  try {
    await server.close();
  } catch {
    /* ignore */
  }
  process.exit(code);
};

child.on('close', (code) => shutdown(code ?? 0));
process.on('SIGINT', () => {
  child.kill();
  shutdown(0);
});
process.on('SIGTERM', () => {
  child.kill();
  shutdown(0);
});
