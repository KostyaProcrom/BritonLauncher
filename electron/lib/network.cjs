'use strict';

const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { Readable } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const { sleep } = require('./util.cjs');

const USER_AGENT = 'BritonLauncher/2.0.0 (+https://github.com/KostyaProcrom/BritonLauncher)';

class HttpError extends Error {
  constructor(status, url, statusText) {
    super(`HTTP ${status}${statusText ? ` ${statusText}` : ''}: ${url}`);
    this.status = status;
    this.url = url;
  }
}

function isRetryable(err) {
  if (!err) return false;
  if (err.status && err.status >= 400 && err.status < 500) return err.status === 408 || err.status === 429;
  return true;
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 25000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error('Превышено время ожидания')), timeoutMs);
  if (options.signal) {
    if (options.signal.aborted) controller.abort(options.signal.reason);
    else options.signal.addEventListener('abort', () => controller.abort(options.signal.reason), { once: true });
  }
  try {
    return await fetch(url, {
      ...options,
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent': USER_AGENT,
        ...(options.headers || {}),
      },
    });
  } finally {
    clearTimeout(timer);
  }
}

async function fetchJson(url, { retries = 3, timeout = 25000, headers } = {}) {
  let lastError;
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const res = await fetchWithTimeout(url, { headers: { Accept: 'application/json', ...(headers || {}) } }, timeout);
      if (!res.ok) throw new HttpError(res.status, url, res.statusText);
      return await res.json();
    } catch (err) {
      lastError = err;
      if (!isRetryable(err) || attempt === retries) break;
      await sleep(350 * attempt * attempt);
    }
  }
  throw lastError;
}

async function fetchBuffer(url, { retries = 3, timeout = 30000, headers } = {}) {
  let lastError;
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const res = await fetchWithTimeout(url, { headers }, timeout);
      if (!res.ok) throw new HttpError(res.status, url, res.statusText);
      return Buffer.from(await res.arrayBuffer());
    } catch (err) {
      lastError = err;
      if (!isRetryable(err) || attempt === retries) break;
      await sleep(350 * attempt * attempt);
    }
  }
  throw lastError;
}

async function sha1File(filePath) {
  const hash = crypto.createHash('sha1');
  await pipeline(fs.createReadStream(filePath), hash);
  return hash.digest('hex');
}

async function fileExists(filePath) {
  try {
    await fsp.access(filePath);
    return true;
  } catch {
    return false;
  }
}

async function fileMatches(filePath, { sha1, size } = {}) {
  try {
    const stat = await fsp.stat(filePath);
    if (!stat.isFile()) return false;
    if (size != null && stat.size !== size) return false;
    if (sha1) {
      const actual = await sha1File(filePath);
      return actual.toLowerCase() === String(sha1).toLowerCase();
    }
    return true;
  } catch {
    return false;
  }
}

async function downloadOnce(url, dest, { sha1, size, onProgress, timeout = 180000, signal } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error('Превышено время ожидания загрузки')), timeout);
  const onAbort = () => controller.abort(signal.reason);
  if (signal) {
    if (signal.aborted) controller.abort(signal.reason);
    else signal.addEventListener('abort', onAbort, { once: true });
  }

  const tmp = `${dest}.${process.pid}.${Date.now()}.part`;
  try {
    const res = await fetch(url, {
      redirect: 'follow',
      signal: controller.signal,
      headers: { 'User-Agent': USER_AGENT },
    });
    if (!res.ok || !res.body) throw new HttpError(res.status, url, res.statusText);

    const total = Number(res.headers.get('content-length')) || size || 0;
    let received = 0;
    const hash = sha1 ? crypto.createHash('sha1') : null;
    await fsp.mkdir(path.dirname(dest), { recursive: true });
    const nodeStream = Readable.fromWeb(res.body);
    const out = fs.createWriteStream(tmp);
    nodeStream.on('data', (chunk) => {
      received += chunk.length;
      if (hash) hash.update(chunk);
      if (onProgress) onProgress(received, total);
    });
    await pipeline(nodeStream, out);

    if (size != null && received !== size) {
      throw new Error(`Неверный размер файла (${received} вместо ${size}): ${url}`);
    }
    if (hash) {
      const actual = hash.digest('hex');
      if (actual.toLowerCase() !== String(sha1).toLowerCase()) {
        throw new Error(`Проверка SHA-1 не пройдена: ${url}`);
      }
    }
    await fsp.rename(tmp, dest);
    return { bytes: received };
  } catch (err) {
    await fsp.rm(tmp, { force: true }).catch(() => {});
    throw err;
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', onAbort);
  }
}

/**
 * Downloads a file with verification and retries. Skips the download when the
 * destination already matches the expected size / sha1.
 */
async function downloadFile(url, dest, { sha1, size, onProgress, retries = 3, timeout = 180000, signal } = {}) {
  if (!url) return { skipped: true };
  if (sha1 || size != null) {
    if (await fileMatches(dest, { sha1, size })) {
      if (onProgress) onProgress(size || 0, size || 0);
      return { skipped: true };
    }
    // If only sha1 is known, a size check is enough to avoid re-hashing large
    // files on every launch when the file exists at all with a matching hash.
    if (!sha1 && (await fileExists(dest))) {
      return { skipped: true };
    }
  } else if (await fileExists(dest)) {
    return { skipped: true };
  }

  let lastError;
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      return await downloadOnce(url, dest, { sha1, size, onProgress, timeout, signal });
    } catch (err) {
      lastError = err;
      if (!isRetryable(err) || attempt === retries) break;
      await sleep(400 * attempt * attempt);
    }
  }
  throw lastError;
}

/**
 * Runs async worker over items with bounded concurrency. Rejects with the
 * first error, preventing new work from being picked up.
 */
async function runPool(items, concurrency, worker) {
  let nextIndex = 0;
  let failedError = null;
  const workers = Array.from({ length: Math.max(1, Math.min(concurrency, items.length)) }, async () => {
    while (!failedError) {
      const i = nextIndex++;
      if (i >= items.length) return;
      try {
        await worker(items[i], i);
      } catch (err) {
        if (!failedError) failedError = err;
      }
    }
  });
  await Promise.all(workers);
  if (failedError) throw failedError;
}

/** Simple throttled progress aggregator for pooled downloads. */
function makeAggregateProgress(callback) {
  let done = 0;
  let total = 0;
  let lastEmit = 0;
  return {
    addTotal(n = 1) {
      total += n;
    },
    tick(n = 1, force = false) {
      done += n;
      const now = Date.now();
      if (callback && (force || now - lastEmit > 80 || done >= total)) {
        lastEmit = now;
        callback(done, total);
      }
    },
    get done() {
      return done;
    },
    get total() {
      return total;
    },
  };
}

module.exports = {
  USER_AGENT,
  HttpError,
  fetchWithTimeout,
  fetchJson,
  fetchBuffer,
  sha1File,
  fileExists,
  fileMatches,
  downloadFile,
  runPool,
  makeAggregateProgress,
};
