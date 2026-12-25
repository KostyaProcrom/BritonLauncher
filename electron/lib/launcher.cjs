'use strict';

const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { spawn, execFile } = require('node:child_process');
const AdmZip = require('adm-zip');
const { getConfig, getPaths, resolveGameDir, mutate, getPublicConfig } = require('./store.cjs');
const { bus, createTask } = require('./bus.cjs');
const { rulesAllow, getOsContext, collectLibraries, resolveLocalVersion } = require('./mojang.cjs');
const { selectJava } = require('./java.cjs');
const { verifyProfileInstall, installForTask } = require('./installer.cjs');
const { ensureFreshMicrosoft } = require('./auth.cjs');
const { parseArgs, offlineUuid } = require('./util.cjs');

const LAUNCHER_NAME = 'BritonLauncher';
const LAUNCHER_VERSION = '2.0.0';
const MAX_LOGS = 5000;
const ANSI_RE = /\x1B\[[0-?]*[ -/]*[@-~]/g;
const LOG4J_OPEN_RE = /<log4j:Event\b/;
const LOG4J_CLOSE_RE = /<\/log4j:Event>/;

let child = null;
let launching = false;
let stopping = false;
let logs = [];
let launchState = { status: 'idle' };
let crashTimer = null;

function setState(patch) {
  launchState = { ...patch };
  bus.emit('launch-state', launchState);
}

function getLaunchState() {
  return launchState;
}

function getLogs() {
  return logs;
}

function emitLog(line, stream = 'stdout') {
  const clean = String(line).replace(ANSI_RE, '').replace(/\s+$/, '');
  if (!clean) return;
  const entry = { line: clean, stream, time: Date.now() };
  logs.push(entry);
  if (logs.length > MAX_LOGS) logs.splice(0, logs.length - MAX_LOGS);
  bus.emit('log', entry);
}

function attachLineSplitter(stream, source, handler) {
  let buffer = '';
  stream.setEncoding('utf8');
  stream.on('data', (chunk) => {
    buffer += chunk;
    const parts = buffer.split(/\r?\n/);
    buffer = parts.pop() || '';
    for (const part of parts) handler(part, source);
    // Handle carriage-return progress output on a single line.
    if (buffer.length > 8192) {
      handler(buffer, source);
      buffer = '';
    }
  });
  stream.on('end', () => {
    if (buffer.trim()) handler(buffer, source);
    buffer = '';
  });
}

const pad2 = (n) => String(n).padStart(2, '0');

function unwrapLog4jValue(raw) {
  let value = String(raw || '').trim();
  const cdata = /^<!\[CDATA\[([\s\S]*?)\]\]>$/.exec(value);
  if (cdata) {
    value = cdata[1];
  } else {
    value = value
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .replace(/&amp;/g, '&');
  }
  return value.replace(/\s+$/, '');
}

function extractLog4jTag(block, tag) {
  const re = new RegExp(`<log4j:${tag}>([\\s\\S]*?)<\\/log4j:${tag}>`);
  const match = re.exec(block);
  return match ? unwrapLog4jValue(match[1]) : '';
}

/**
 * Minecraft 1.21.2+ prints its console log as `LegacyXMLLayout` blocks
 * (`<log4j:Event ...> ... </log4j:Event>`). Turn one block into readable
 * lines: a formatted headline plus the exception chain (without stack frames).
 */
function formatLog4jEvent(block) {
  const open = /<log4j:Event\b([^>]*)>/.exec(block);
  if (!open) return null;
  const attr = (name) => {
    const m = new RegExp(`${name}="([^"]*)"`).exec(open[1]);
    return m ? m[1] : '';
  };
  const ts = Number(attr('timestamp'));
  const when = Number.isFinite(ts) && ts > 0 ? new Date(ts) : null;
  const time = when ? `${pad2(when.getHours())}:${pad2(when.getMinutes())}:${pad2(when.getSeconds())}` : '';
  const level = (attr('level') || 'INFO').toUpperCase();
  const thread = attr('thread') || 'main';
  const logger = attr('logger') || '';
  const rawMessage = extractLog4jTag(block, 'Message');
  const messageLines = rawMessage
    .split(/\r?\n/)
    .map((part) => part.replace(/\s+$/, ''))
    .filter((part) => part.trim().length > 0);
  const firstLine = messageLines.shift() || '';
  const prefix = `${time ? `[${time}] ` : ''}[${thread}/${level}]${logger ? ` ${logger}:` : ''}`;
  const lines = [`${prefix} ${firstLine}`.replace(/\s+$/, '')];
  // Multi-line messages (e.g. Fabric's mod list) keep their line structure.
  for (const extra of messageLines) lines.push(`  ${extra}`);

  const throwable = extractLog4jTag(block, 'Throwable');
  if (throwable) {
    for (const rawLine of throwable.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || /^at\s/.test(line) || /^\.\.\.\s+\d+\s+more$/.test(line)) continue;
      lines.push(`  ${line}`);
    }
  }
  return lines;
}

/** Buffers `<log4j:Event>` XML blocks and emits readable lines; plain lines pass through. */
function createLogAggregator(emit) {
  let pending = null;
  const flush = (source) => {
    if (!pending) return;
    const block = pending.join('\n');
    pending = null;
    const formatted = formatLog4jEvent(block);
    if (formatted && formatted.length > 0) {
      for (const line of formatted) emit(line, source);
    } else {
      emit(block, source);
    }
  };
  return (line, source) => {
    const trimmed = line.trim();
    if (pending) {
      if (LOG4J_OPEN_RE.test(trimmed) && !LOG4J_CLOSE_RE.test(trimmed)) {
        // A new event started before the previous one closed – flush and restart.
        flush(source);
        pending = [line];
        return;
      }
      pending.push(line);
      if (LOG4J_CLOSE_RE.test(trimmed)) {
        flush(source);
      } else if (pending.length >= 400) {
        for (const raw of pending) emit(raw, source);
        pending = null;
      }
      return;
    }
    if (LOG4J_OPEN_RE.test(trimmed)) {
      if (LOG4J_CLOSE_RE.test(trimmed)) {
        const formatted = formatLog4jEvent(trimmed);
        if (formatted) for (const out of formatted) emit(out, source);
        else emit(line, source);
      } else {
        pending = [line];
      }
      return;
    }
    emit(line, source);
  };
}

function summarizeCrash(code, logLines) {
  const tail = logLines.slice(-160).map((l) => l.line);
  const pick = [];
  const patterns = [
    /A fatal error has been detected/i,
    /Exception in thread/i,
    /Caused by:\s*(.+)/i,
    /UnsupportedClassVersionError.*/i,
    /java\.lang\.[A-Za-z0-9_$]+(?:Error|Exception):.*/,
    /Could not (?:create|find|load|launch|resolve).*/i,
    /Error:\s+.*/i,
  ];
  for (let i = tail.length - 1; i >= 0 && pick.length < 2; i--) {
    const line = tail[i].trim();
    if (!line) continue;
    if (patterns.some((re) => re.test(line)) && !pick.includes(line)) pick.unshift(line);
  }
  if (pick.length > 0) {
    const text = pick.join(' · ').replace(/\s+/g, ' ');
    return text.length > 320 ? `${text.slice(0, 317)}…` : text;
  }
  return `Игра завершилась с кодом ${code}`;
}

function guessRequiredJava(version) {
  if (version.javaVersion?.majorVersion) return version.javaVersion.majorVersion;
  const id = version.baseJson?.id || version.chain?.[version.chain.length - 1]?.id || '';
  if (/^1\.(7|8|9|10|11|12|13|14|15|16)(\.|$)/.test(id)) return 8;
  if (/^1\.17(\.|$)/.test(id)) return 16;
  if (/^1\.18(\.|$)/.test(id) || /^1\.19(\.|$)/.test(id) || /^1\.20(\.[0-5])?($|\.)/.test(id)) return 17;
  if (id.startsWith('b') || id.startsWith('a') || id.startsWith('inf-') || id.startsWith('rd-')) return 8;
  return 21;
}

function substitute(template, vars) {
  return String(template).replace(/\$\{([^}]+)\}/g, (match, key) => (key in vars ? String(vars[key]) : match));
}

function evaluateArguments(list, ctx, vars) {
  const out = [];
  for (const entry of list || []) {
    if (typeof entry === 'string') {
      out.push(substitute(entry, vars));
    } else if (entry && typeof entry === 'object') {
      if (!rulesAllow(entry.rules, ctx)) continue;
      const values = Array.isArray(entry.value) ? entry.value : [entry.value];
      for (const value of values) {
        if (typeof value === 'string') out.push(substitute(value, vars));
      }
    }
  }
  return out;
}

function hasClasspathArg(jvmArgs) {
  return jvmArgs.includes('-cp') || jvmArgs.includes('-classpath');
}

function extractNatives(nativeJars, librariesDir, nativesDir) {
  fs.mkdirSync(nativesDir, { recursive: true });
  for (const item of nativeJars) {
    const jarPath = path.join(librariesDir, item.relativePath);
    if (!fs.existsSync(jarPath)) continue;
    let zip;
    try {
      zip = new AdmZip(jarPath);
    } catch {
      continue;
    }
    const entries = zip.getEntries();
    for (const entry of entries) {
      if (entry.isDirectory) continue;
      const name = entry.entryName.replace(/\\/g, '/');
      if (name.startsWith('META-INF/') || name.endsWith('/')) continue;
      if (Array.isArray(item.exclude) && item.exclude.some((prefix) => name.startsWith(prefix))) continue;
      // Flatten Maven-style native paths? LWJGL 2 jars put DLLs at jar root;
      // keep relative paths but guard against zip-slip.
      const dest = path.resolve(nativesDir, name);
      const root = path.resolve(nativesDir) + path.sep;
      if (!dest.startsWith(root)) continue;
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.writeFileSync(dest, entry.getData());
    }
  }
}

function getSelectedAccount(cfg) {
  return cfg.accounts.find((a) => a.id === cfg.selectedAccountId) || cfg.accounts[0];
}

async function saveLogFile(paths, profile, code) {
  try {
    await fsp.mkdir(paths.logsDir, { recursive: true });
    const text = logs.map((l) => `[${new Date(l.time).toISOString()}] [${l.stream}] ${l.line}`).join('\n');
    await fsp.writeFile(path.join(paths.logsDir, 'latest.log'), `# ${profile?.name || 'Minecraft'} (exit code ${code})\n${text}\n`, 'utf8');
  } catch {
    /* best-effort */
  }
}

async function playProfile(profileInput) {
  if (child || launching) throw new Error('Minecraft уже запущен или запускается');
  launching = true;
  stopping = false;
  logs = [];
  let profile = { ...profileInput };
  let task = null;
  let paths = null;

  task = createTask('launch', { profileId: profile.id, name: profile.name });
  setState({ status: 'preparing', profileId: profile.id, name: profile.name, versionId: profile.versionId, startedAt: Date.now() });
  bus.emit('launch-log-cleared');

  try {
    const cfg = getConfig();
    paths = getPaths(cfg);
    let account = getSelectedAccount(cfg);
    if (account?.type === 'microsoft') {
      task.update('Проверка сессии Microsoft…', 1.5, 'auth');
      account = await ensureFreshMicrosoft(account);
    }

    task.update('Проверка файлов игры…', 2, 'prepare');
    const verified = await verifyProfileInstall(profile);
    if (!verified) {
      task.update('Подготовка файлов игры…', 3, 'install');
      const installed = await installForTask(
        {
          mcVersion: profile.mcVersion,
          loader: profile.loader,
          loaderVersion: profile.loaderVersion || '',
        },
        task,
        [3, 55],
      );
      if (installed.versionId !== profile.versionId || installed.loaderVersion !== profile.loaderVersion) {
        profile = {
          ...profile,
          versionId: installed.versionId,
          loaderVersion: installed.loaderVersion || profile.loaderVersion,
          mcVersion: installed.mcVersion,
        };
        await mutate((c) => {
          const existing = c.profiles.find((p) => p.id === profile.id);
          if (existing) {
            existing.versionId = profile.versionId;
            existing.loaderVersion = profile.loaderVersion;
            const linked = existing.buildId ? c.builds.find((b) => b.id === existing.buildId) : null;
            if (linked) {
              linked.loaderVersion = profile.loaderVersion;
              linked.mcVersion = profile.mcVersion || linked.mcVersion;
              linked.updatedAt = Date.now();
            }
          }
        }).catch(() => {});
      }
      bus.emit('launch-log-cleared');
    }

    // Re-read paths/config in case the config mutated.
    const freshCfg = getConfig();
    paths = getPaths(freshCfg);
    const gameDir = paths.gameDir;
    const linkedBuild = profile.buildId ? freshCfg.builds.find((b) => b.id === profile.buildId) : null;
    const cwd = linkedBuild ? path.join(paths.buildsDir, linkedBuild.id) : gameDir;
    await fsp.mkdir(gameDir, { recursive: true });
    await fsp.mkdir(cwd, { recursive: true });

    task.update('Чтение параметров версии…', 57, 'prepare');
    const version = await resolveLocalVersion(profile.versionId, gameDir);
    if (!version.mainClass) throw new Error('В описании версии отсутствует главный класс (mainClass)');

    task.update('Проверка Java…', 60, 'java');
    const requiredJava = guessRequiredJava(version);
    const java = await selectJava(requiredJava);

    // Library files & natives.
    task.update('Подготовка библиотек…', 63, 'libraries');
    const ctx = getOsContext();
    const collected = collectLibraries(version.libraries, ctx);
    const missingLibs = collected.downloads.filter((d) => d.url && !fs.existsSync(path.join(paths.librariesDir, d.relativePath)));
    if (missingLibs.length > 0) {
      // Some files vanished after verification – repair quickly.
      for (const d of missingLibs) {
        const dest = path.join(paths.librariesDir, d.relativePath);
        const { downloadFile } = require('./network.cjs');
        await downloadFile(d.url, dest, { sha1: d.sha1 || undefined, size: d.size, timeout: 120000 });
      }
    }

    const nativesDir = path.join(gameDir, 'natives', profile.versionId);
    task.update('Распаковка нативных библиотек…', 70, 'natives');
    await fsp.rm(nativesDir, { recursive: true, force: true }).catch(() => {});
    fs.mkdirSync(nativesDir, { recursive: true });
    extractNatives(collected.nativeJars, paths.librariesDir, nativesDir);

    const clientVersionId = version.clientDownload?.versionId || version.baseJson?.id || profile.mcVersion;
    const clientJar = path.join(paths.versionsDir, clientVersionId, `${clientVersionId}.jar`);
    const classpathEntries = collected.classpath.map((rel) => path.join(paths.librariesDir, rel));
    if (fs.existsSync(clientJar)) classpathEntries.push(clientJar);
    const classpath = classpathEntries.join(path.delimiter);

    const isMicrosoft = account.type === 'microsoft';
    const uuid = isMicrosoft ? String(account.uuid || '').replace(/-/g, '') : offlineUuid(account.name);
    const accessToken = isMicrosoft ? account.accessToken || '0' : '0';
    const assetIndexId = version.assetIndex?.id || version.assets || 'legacy';
    const virtualAssetsDir = path.join(paths.assetsDir, 'virtual', assetIndexId);
    const gameAssetsDir = fs.existsSync(virtualAssetsDir) ? virtualAssetsDir : paths.assetsDir;

    const vars = {
      auth_player_name: account.name,
      version_name: profile.versionId,
      game_directory: cwd,
      assets_root: paths.assetsDir,
      game_assets: gameAssetsDir,
      assets_index_name: assetIndexId,
      auth_uuid: uuid,
      auth_access_token: accessToken,
      auth_session: `token:${accessToken}:${uuid}`,
      clientid: '',
      auth_xuid: '0',
      user_type: isMicrosoft ? 'msa' : 'legacy',
      user_properties: '{}',
      version_type: version.type || 'release',
      natives_directory: nativesDir,
      launcher_name: LAUNCHER_NAME,
      launcher_version: LAUNCHER_VERSION,
      classpath,
      classpath_separator: path.delimiter,
      library_directory: paths.librariesDir,
    };

    // Logging configuration argument.
    const logArgTemplate = version.logging?.client?.argument;
    const logFileId = version.logging?.client?.file?.id;
    let logArg = null;
    if (logArgTemplate && logFileId) {
      const logConfigPath = path.join(paths.assetsDir, 'log_configs', logFileId);
      if (fs.existsSync(logConfigPath)) {
        logArg = substitute(logArgTemplate, { ...vars, path: logConfigPath });
      }
    }

    // Game arguments.
    let gameArgs = [];
    if (version.legacyArguments) {
      gameArgs = evaluateArguments(parseArgs(version.legacyArguments), ctx, vars);
    } else {
      gameArgs = evaluateArguments(version.gameArguments, ctx, vars);
    }

    // JVM arguments.
    const cfgNow = getConfig();
    const ramMb = Math.max(1024, Number(cfgNow.settings.ramMb) || 4096);
    const customJvm = parseArgs(cfgNow.settings.jvmArgs || '');
    const baseJvm = [
      `-Xms${Math.min(1024, ramMb)}M`,
      `-Xmx${ramMb}M`,
      '-XX:+UseG1GC',
      '-XX:MaxGCPauseMillis=50',
      `-Djava.library.path=${nativesDir}`,
      `-Dminecraft.launcher.brand=${LAUNCHER_NAME}`,
      `-Dminecraft.launcher.version=${LAUNCHER_VERSION}`,
      '-Dlog4j2.formatMsgNoLookups=true',
      ...customJvm,
    ];
    if (logArg) baseJvm.push(logArg);

    let versionJvm = evaluateArguments(version.jvmArguments, ctx, vars);
    if (!hasClasspathArg(versionJvm)) {
      versionJvm = [...versionJvm, '-cp', classpath];
    }

    const finalArgs = [...baseJvm, ...versionJvm, version.mainClass, ...gameArgs];

    task.update('Запуск Minecraft…', 92, 'spawn');
    emitLog(
      `[BritonLauncher] Запуск ${profile.name} (${profile.versionId})${linkedBuild ? ` · RP-сборка «${linkedBuild.name}»` : ''} · Java ${java.major} (${java.vendor})`,
      'launcher',
    );
    emitLog(`[BritonLauncher] Java: ${java.path}`, 'launcher');
    emitLog(`[BritonLauncher] RAM: ${ramMb} МБ · Директория: ${cwd}`, 'launcher');

    const proc = spawn(java.path, finalArgs, {
      cwd,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    child = proc;
    let closed = false;

    if (proc.stdout) attachLineSplitter(proc.stdout, 'stdout', createLogAggregator(emitLog));
    if (proc.stderr) attachLineSplitter(proc.stderr, 'stderr', createLogAggregator(emitLog));

    proc.on('error', (err) => {
      emitLog(`[BritonLauncher] Ошибка процесса: ${err.message}`, 'launcher');
      if (child === proc) child = null;
      if (!closed) {
        closed = true;
        launching = false;
        const message = `Не удалось запустить Java: ${err.message}`;
        if (task && !task.finished) task.fail(message);
        setState({ status: 'error', error: message, profileId: profile.id, name: profile.name });
      }
    });

    proc.on('close', (code, signal) => {
      if (closed) return;
      closed = true;
      if (child === proc) child = null;
      launching = false;
      const wasStopped = stopping;
      stopping = false;
      const finalCode = typeof code === 'number' ? code : wasStopped ? 0 : 1;
      emitLog(`[BritonLauncher] Процесс завершён (код ${finalCode}${signal ? `, сигнал ${signal}` : ''})`, 'launcher');
      if (wasStopped) {
        setState({
          status: 'exited',
          exitCode: 0,
          stopped: true,
          profileId: profile.id,
          name: profile.name,
          finishedAt: Date.now(),
        });
      } else if (finalCode === 0) {
        setState({
          status: 'exited',
          exitCode: 0,
          profileId: profile.id,
          name: profile.name,
          finishedAt: Date.now(),
        });
      } else {
        const error = summarizeCrash(finalCode, logs);
        setState({
          status: 'error',
          exitCode: finalCode,
          error,
          profileId: profile.id,
          name: profile.name,
          finishedAt: Date.now(),
        });
      }
      saveLogFile(getPaths(), profile, finalCode);
    });

    // Wait until the process has actually spawned (or failed).
    await new Promise((resolve, reject) => {
      let settled = false;
      proc.once('spawn', () => {
        if (settled) return;
        settled = true;
        resolve();
      });
      proc.once('error', (err) => {
        if (settled) return;
        settled = true;
        reject(err);
      });
    });

    setState({
      status: 'running',
      profileId: profile.id,
      name: profile.name,
      versionId: profile.versionId,
      pid: proc.pid,
      startedAt: Date.now(),
    });
    task.finish('Minecraft запущена', { pid: proc.pid });
    launching = false;

    // Remember selection and lastPlayed; minimize window if requested.
    await mutate((c) => {
      const p = c.profiles.find((x) => x.id === profile.id);
      if (p) p.lastPlayed = Date.now();
      c.selectedProfileId = profile.id;
    }).catch(() => {});
    if (getConfig().settings.minimizeOnLaunch) {
      bus.emit('minimize-window');
    }
    return { pid: proc.pid, profileId: profile.id };
  } catch (err) {
    launching = false;
    if (crashTimer) clearTimeout(crashTimer);
    if (child) {
      try {
        child.kill();
      } catch {
        /* ignore */
      }
      child = null;
    }
    const message = err?.message || String(err);
    emitLog(`[BritonLauncher] Ошибка запуска: ${message}`, 'launcher');
    if (task && !task.finished) task.fail(`Ошибка запуска: ${message}`);
    setState({ status: 'error', error: message, profileId: profile.id, name: profile.name, finishedAt: Date.now() });
    throw err;
  }
}

async function stopLaunch() {
  if (!child) return { ok: false, error: 'Minecraft не запущен' };
  stopping = true;
  const pid = child.pid;
  emitLog('[BritonLauncher] Остановка игры…', 'launcher');
  await new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      resolve();
    };
    try {
      if (process.platform === 'win32' && pid) {
        execFile('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true }, () => finish());
        setTimeout(finish, 2500);
      } else {
        child.kill('SIGTERM');
        finish();
      }
    } catch {
      try {
        child.kill();
      } catch {
        /* ignore */
      }
      finish();
    }
  });
  return { ok: true };
}

module.exports = {
  getLaunchState,
  getLogs,
  playProfile,
  stopLaunch,
};
