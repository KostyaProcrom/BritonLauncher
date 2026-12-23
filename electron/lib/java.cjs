'use strict';

const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { execFile } = require('node:child_process');
const extract = require('extract-zip');
const { app } = require('electron');
const { getConfig, getPaths } = require('./store.cjs');
const { createTask } = require('./bus.cjs');
const { fetchJson, downloadFile } = require('./network.cjs');
const { normalizePathForCompare, safeFileName } = require('./util.cjs');

const JAVA_EXE = process.platform === 'win32' ? 'java.exe' : 'java';
let cache = null;
let cacheTime = 0;
const CACHE_TTL = 45_000;

function runJavaVersion(javaPath) {
  return new Promise((resolve) => {
    execFile(javaPath, ['-version'], { windowsHide: true, timeout: 7000, maxBuffer: 1024 * 1024 }, (error, stdout, stderr) => {
      const output = `${stdout || ''}\n${stderr || ''}`;
      const m = /version "([^"]+)"/.exec(output);
      if (!m) {
        resolve(null);
        return;
      }
      const rawVersion = m[1];
      let major = 0;
      if (rawVersion.startsWith('1.')) major = parseInt(rawVersion.split('.')[1], 10);
      else major = parseInt(rawVersion.split(/[._+-]/)[0], 10);
      if (!Number.isFinite(major)) major = 0;

      let vendor = 'OpenJDK';
      if (/Temurin|Adoptium|Eclipse/i.test(output)) vendor = 'Temurin';
      else if (/Microsoft/i.test(output)) vendor = 'Microsoft';
      else if (/Zulu|Azul/i.test(output)) vendor = 'Zulu';
      else if (/Corretto|Amazon/i.test(output)) vendor = 'Corretto';
      else if (/GraalVM/i.test(output)) vendor = 'GraalVM';
      else if (/Semeru|IBM|OpenJ9/i.test(output)) vendor = 'Semeru';
      else if (/Oracle|HotSpot/i.test(output)) vendor = 'Oracle';

      resolve({ path: javaPath, version: rawVersion, major, vendor, error: null, raw: output.trim().split(/\r?\n/)[0] || '' });
    });
  });
}

function listDirs(dir) {
  try {
    return fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((e) => e.isDirectory() || e.isSymbolicLink())
      .map((e) => path.join(dir, e.name));
  } catch {
    return [];
  }
}

/** Finds java executables nested up to `depth` levels below root. */
function findJavaBinaries(root, depth = 3, out = []) {
  if (depth < 0) return out;
  const direct = path.join(root, 'bin', JAVA_EXE);
  try {
    if (fs.statSync(direct).isFile()) {
      out.push(direct);
      return out;
    }
  } catch {
    /* keep looking */
  }
  let entries = [];
  try {
    entries = fs.readdirSync(root, { withFileTypes: true }).filter((e) => e.isDirectory());
  } catch {
    return out;
  }
  for (const entry of entries) {
    if (out.length > 80) break;
    findJavaBinaries(path.join(root, entry.name), depth - 1, out);
  }
  return out;
}

function whereJava() {
  return new Promise((resolve) => {
    const cmd = process.platform === 'win32' ? 'where' : 'which';
    execFile(cmd, ['java'], { windowsHide: true, timeout: 4000 }, (error, stdout) => {
      if (error) return resolve([]);
      resolve(
        String(stdout || '')
          .split(/\r?\n/)
          .map((s) => s.trim())
          .filter((s) => s && /java(\.exe)?$/i.test(s)),
      );
    });
  });
}

async function collectCandidates() {
  const candidates = new Set();
  const add = (p) => {
    if (p && typeof p === 'string') candidates.add(path.resolve(p));
  };

  try {
    const cfg = getConfig();
    if (cfg.settings.javaPath) add(cfg.settings.javaPath);
  } catch {
    /* config not ready yet */
  }

  // Runtimes downloaded by BritonLauncher.
  try {
    for (const dir of listDirs(getPaths().runtimesDir)) {
      findJavaBinaries(dir, 2).forEach(add);
    }
  } catch {
    /* ignore */
  }

  // Mojang's official launcher runtimes and legacy BritonLauncher runtimes.
  const appData = app.getPath('appData');
  for (const runtimeRoot of [path.join(appData, '.minecraft', 'runtime'), path.join(appData, '.britonlauncher', 'runtime')]) {
    for (const dir of listDirs(runtimeRoot)) {
      findJavaBinaries(dir, 2).forEach(add);
    }
  }

  if (process.env.JAVA_HOME) {
    add(path.join(process.env.JAVA_HOME, 'bin', JAVA_EXE));
  }

  const roots = [];
  if (process.platform === 'win32') {
    const pf = process.env.ProgramFiles || 'C:\\Program Files';
    const pf86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
    const local = process.env.LOCALAPPDATA || '';
    roots.push(
      path.join(pf, 'Java'),
      path.join(pf, 'Eclipse Adoptium'),
      path.join(pf, 'Eclipse Foundation'),
      path.join(pf, 'Microsoft'),
      path.join(pf, 'Zulu'),
      path.join(pf, 'Amazon Corretto'),
      path.join(pf, 'BellSoft'),
      path.join(pf, 'OpenJDK'),
      path.join(pf, 'Semeru'),
      path.join(pf86, 'Java'),
      local ? path.join(local, 'Programs', 'Eclipse Adoptium') : '',
    );
    for (const root of roots.filter(Boolean)) {
      for (const dir of listDirs(root)) {
        if (/jdk|jre|java|zulu|corretto|temurin|graal|semeru|liberica/i.test(path.basename(dir))) {
          findJavaBinaries(dir, 2).forEach(add);
        }
      }
    }
  } else if (process.platform === 'darwin') {
    for (const dir of listDirs('/Library/Java/JavaVirtualMachines')) {
      findJavaBinaries(path.join(dir, 'Contents', 'Home'), 1).forEach(add);
    }
  } else {
    for (const root of ['/usr/lib/jvm', '/usr/java', path.join(os.homedir(), '.sdkman', 'candidates', 'java')]) {
      for (const dir of listDirs(root)) findJavaBinaries(dir, 2).forEach(add);
    }
    add('/usr/bin/java');
  }

  for (const p of await whereJava()) add(p);
  return [...candidates].filter((p) => {
    try {
      return fs.statSync(p).isFile();
    } catch {
      return false;
    }
  });
}

async function detectJava(force = false) {
  if (!force && cache && Date.now() - cacheTime < CACHE_TTL) return cache;
  const candidates = await collectCandidates();

  const seenReal = new Set();
  const results = [];
  for (const candidate of candidates) {
    let real = candidate;
    try {
      real = await fsp.realpath(candidate);
    } catch {
      real = candidate;
    }
    const key = normalizePathForCompare(real);
    if (seenReal.has(key)) continue;
    seenReal.add(key);
    const info = await runJavaVersion(candidate);
    if (info && info.major > 0) {
      info.realPath = real;
      results.push(info);
    }
  }

  // Deduplicate identical version/vendor installations (e.g. Oracle shim + JDK folder).
  const seenVersion = new Set();
  const list = [];
  results.sort((a, b) => b.major - a.major || a.path.localeCompare(b.path));
  for (const info of results) {
    const vKey = `${info.major}|${info.vendor}|${info.version}`;
    if (seenVersion.has(vKey)) continue;
    seenVersion.add(vKey);
    list.push(info);
  }

  cache = list;
  cacheTime = Date.now();
  return list;
}

async function getJavaInfo(javaPath) {
  if (!javaPath) return null;
  try {
    if (!fs.statSync(javaPath).isFile()) return null;
  } catch {
    return null;
  }
  return runJavaVersion(javaPath);
}

function adoptiumArch() {
  if (process.arch === 'x64') return 'x64';
  if (process.arch === 'arm64') return 'aarch64';
  if (process.arch === 'ia32') return 'x86';
  return 'x64';
}

function adoptiumOs() {
  if (process.platform === 'win32') return 'windows';
  if (process.platform === 'darwin') return 'mac';
  return 'linux';
}

async function copyDir(src, dest) {
  await fsp.mkdir(dest, { recursive: true });
  const entries = await fsp.readdir(src, { withFileTypes: true });
  for (const entry of entries) {
    const from = path.join(src, entry.name);
    const to = path.join(dest, entry.name);
    if (entry.isDirectory()) await copyDir(from, to);
    else await fsp.copyFile(from, to);
  }
}

let ensureLock = null;

/**
 * Downloads and unpacks an Eclipse Temurin JRE for the given major version
 * into <userData>/runtimes/temurin-<major>.
 */
async function ensureRuntime(major) {
  if (ensureLock) {
    try {
      await ensureLock;
    } catch {
      /* ignore previous failure */
    }
  }
  const run = (async () => {
    const paths = getPaths();
    const runtimesDir = paths.runtimesDir;
    const targetDir = path.join(runtimesDir, `temurin-${major}`);
    const existing = findJavaBinaries(targetDir, 2);
    if (existing.length > 0) {
      const info = await getJavaInfo(existing[0]);
      if (info) return { ...info, source: 'runtime' };
    }

    const task = createTask('java', { label: `Java ${major}` });
    task.update(`Поиск Java ${major}…`, 1, 'prepare');
    try {
      const url = `https://api.adoptium.net/v3/assets/latest/${major}/hotspot?architecture=${adoptiumArch()}&image_type=jre&os=${adoptiumOs()}&vendor=eclipse`;
      const assets = await fetchJson(url, { timeout: 25000 });
      const binary = Array.isArray(assets) ? assets[0]?.binary?.package : null;
      if (!binary?.link) throw new Error(`Не удалось найти JRE ${major} для вашей системы`);

      await fsp.mkdir(runtimesDir, { recursive: true });
      const zipName = `${safeFileName(binary.name || `temurin-${major}.zip`)}`;
      const zipPath = path.join(runtimesDir, zipName);

      let lastPct = -1;
      await downloadFile(binary.link, zipPath, {
        size: binary.size || undefined,
        timeout: 600_000,
        retries: 3,
        onProgress: (received, total) => {
          const frac = total > 0 ? Math.min(1, received / total) : 0;
          const pct = Math.round(frac * 85);
          if (pct !== lastPct) {
            lastPct = pct;
            task.update(`Скачивание Java ${major} · ${pct}%`, 5 + frac * 82, 'download');
          }
        },
      });

      task.update(`Распаковка Java ${major}…`, 90, 'extract');
      const tmpDir = path.join(runtimesDir, `.tmp-java-${major}-${Date.now()}`);
      await fsp.rm(tmpDir, { recursive: true, force: true });
      await fsp.mkdir(tmpDir, { recursive: true });
      await extract(zipPath, { dir: tmpDir });

      const found = findJavaBinaries(tmpDir, 4);
      if (found.length === 0) throw new Error('В архиве Java не найден исполняемый файл');
      // bin/java.exe -> java home is two levels up.
      const javaHome = path.dirname(path.dirname(found[0]));
      await fsp.rm(targetDir, { recursive: true, force: true });
      try {
        await fsp.rename(javaHome, targetDir);
      } catch {
        await copyDir(javaHome, targetDir);
      }
      await fsp.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
      await fsp.rm(zipPath, { force: true }).catch(() => {});

      const newJava = path.join(targetDir, 'bin', JAVA_EXE);
      const info = await getJavaInfo(newJava);
      if (!info) throw new Error('Скачанная Java не запускается');
      cache = null;
      task.finish(`Java ${major} готова`, { javaPath: newJava, major });
      return { ...info, source: 'runtime' };
    } catch (err) {
      task.fail(`Не удалось установить Java ${major}: ${err.message}`);
      throw err;
    }
  })();

  ensureLock = run;
  try {
    return await run;
  } finally {
    if (ensureLock === run) ensureLock = null;
  }
}

/**
 * Picks a Java runtime for a Minecraft version. Honors a custom path from
 * settings, otherwise uses an exact major match or provisions Temurin.
 */
async function selectJava(requiredMajor) {
  const required = Number(requiredMajor) || 21;
  const cfg = getConfig();
  const list = await detectJava(true);

  if (cfg.settings.javaPath) {
    const wanted = normalizePathForCompare(cfg.settings.javaPath);
    let chosen = list.find((j) => normalizePathForCompare(j.path) === wanted || normalizePathForCompare(j.realPath) === wanted);
    if (!chosen) chosen = await getJavaInfo(cfg.settings.javaPath);
    if (!chosen) throw new Error(`Java не найдена по пути: ${cfg.settings.javaPath}. Проверьте настройки Java.`);
    if (chosen.major < required) {
      throw new Error(`Выбранная Java ${chosen.major} не подходит: для этой версии нужна Java ${required} или новее.`);
    }
    return { ...chosen, source: 'custom' };
  }

  const exact = list.find((j) => j.major === required);
  if (exact) return { ...exact, source: exact.source || 'detected' };

  try {
    return await ensureRuntime(required);
  } catch (err) {
    const fallback = list
      .filter((j) => j.major >= required)
      .sort((a, b) => a.major - b.major)[0];
    if (fallback) return { ...fallback, source: 'detected' };
    throw err;
  }
}

module.exports = {
  detectJava,
  getJavaInfo,
  ensureRuntime,
  selectJava,
};
