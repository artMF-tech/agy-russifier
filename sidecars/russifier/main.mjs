#!/usr/bin/env node
/**
 * agy-russifier — sidecar backend.
 *
 * Подключается к DevTools-порту Antigravity, внедряет переводчик в каждую
 * страницу/iframe и следит за новыми целями. Никаких внешних запросов:
 * только localhost и локальный словарь.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SIDECAR_DIR = path.dirname(fileURLToPath(import.meta.url));
const PLUGIN_ROOT = path.resolve(SIDECAR_DIR, '..', '..');
const DICT_PATH = path.join(PLUGIN_ROOT, 'dict', 'ru.json');
const TRANSLATOR_PATH = path.join(PLUGIN_ROOT, 'translator.js');
const STYLES_PATH = path.join(PLUGIN_ROOT, 'styles.json');
const HOME = homedir();
const DATA_DIR = path.join(HOME, '.gemini', 'antigravity', 'plugin_data', 'agy-russifier');
const LOG_PATH = path.join(DATA_DIR, 'russifier.log');
const MISS_PATH = path.join(DATA_DIR, 'misses.json');
const CONFIG_PATH = path.join(DATA_DIR, 'config.json');
const STATUS_PATH = path.join(DATA_DIR, 'status.json');
const PORT_CANDIDATES = [
  path.join(HOME, '.config', 'Antigravity', 'DevToolsActivePort'),
  path.join(HOME, '.config', 'antigravity', 'DevToolsActivePort'),
];

mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });

function log(...args) {
  const line = `${new Date().toISOString()} ${args.map(String).join(' ')}\n`;
  try {
    if (existsSync(LOG_PATH) && statSync(LOG_PATH).size > 2_000_000) writeFileSync(LOG_PATH, '');
    appendFileSync(LOG_PATH, line);
  } catch {}
}

function readJson(file, fallback) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

const config = Object.assign({ enabled: true, collect: false }, readJson(CONFIG_PATH, {}));
const misses = readJson(MISS_PATH, {});
const styles = readJson(STYLES_PATH, []);
let dictVersion = Date.now();
let dictCount = 0;

function saveConfig() {
  writeFileSync(CONFIG_PATH, JSON.stringify(config, null, 2));
}

function loadDictionary() {
  if (!existsSync(DICT_PATH)) throw new Error(`нет словаря: ${DICT_PATH}`);
  return JSON.parse(readFileSync(DICT_PATH, 'utf8'));
}

let dictionary = loadDictionary();
dictCount = Object.keys(dictionary.dict || {}).length;

function buildSource() {
  const translator = readFileSync(TRANSLATOR_PATH, 'utf8');
  const payload = {
    version: dictVersion,
    enabled: config.enabled,
    collect: config.collect,
    dict: dictionary.dict,
    rules: dictionary.rules,
    styles,
  };
  return `window.__AGY_RU__ = ${JSON.stringify(payload)};\n${translator}`;
}

let source = buildSource();

/* ───────────────────────────── CDP ───────────────────────────── */

class Session {
  constructor(url) {
    this.url = url;
    this.nextId = 0;
    this.pending = new Map();
    this.dead = false;
    this.ws = new WebSocket(url);
    this.ready = new Promise((resolve, reject) => {
      this.ws.addEventListener('open', () => resolve(), { once: true });
      this.ws.addEventListener('error', (e) => {
        this.dead = true;
        reject(e);
      }, { once: true });
    });
    this.ws.addEventListener('message', (event) => this.onMessage(event.data));
    this.ws.addEventListener('close', () => {
      this.dead = true;
      for (const p of this.pending.values()) p.reject(new Error('CDP closed'));
      this.pending.clear();
    });
  }

  onMessage(raw) {
    let msg;
    try {
      msg = JSON.parse(typeof raw === 'string' ? raw : raw.toString());
    } catch {
      return;
    }
    if (msg.id && this.pending.has(msg.id)) {
      const { resolve, reject } = this.pending.get(msg.id);
      this.pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message || 'CDP error'));
      else resolve(msg.result);
      return;
    }
    if (msg.method === 'Runtime.consoleAPICalled') {
      const args = (msg.params?.args || []).map((a) => a.value ?? a.description ?? '');
      if (args[0] === '[agy-ru-miss]' && args[1]) {
        const key = String(args[1]).slice(0, 300);
        if (!misses[key]) {
          misses[key] = 0;
          if (Object.keys(misses).length <= 5000) {
            try { writeFileSync(MISS_PATH, JSON.stringify(misses, null, 1)); } catch {}
          }
        }
        misses[key] += 1;
      }
    }
  }

  send(method, params = {}) {
    if (this.dead) return Promise.reject(new Error('CDP closed'));
    const id = ++this.nextId;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
      setTimeout(() => {
        if (this.pending.delete(id)) reject(new Error(`timeout ${method}`));
      }, 10_000);
    });
  }

  close() {
    try { this.ws.close(); } catch {}
    this.dead = true;
  }
}

const sessions = new Map();
let currentPort = null;
let lastError = '';
let lastTick = 0;
let busy = false;

function readPort() {
  for (const file of PORT_CANDIDATES) {
    try {
      const first = readFileSync(file, 'utf8').split('\n')[0].trim();
      const port = Number(first);
      if (port > 0) return port;
    } catch {}
  }
  return null;
}

async function listTargets(port) {
  const res = await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(4000) });
  if (!res.ok) throw new Error(`/json/list ${res.status}`);
  return res.json();
}

function allowedTarget(t) {
  const url = t.url || '';
  if (url.startsWith('plugin://') || url.startsWith('data:text/html') || url.startsWith('antigravity://')) return true;
  try {
    const u = new URL(url);
    if (u.hostname === '127.0.0.1' || u.hostname === 'localhost' || u.hostname === '::1') return true;
  } catch (e) {}
  return false;
}

async function attach(target) {
  const s = new Session(target.webSocketDebuggerUrl);
  await s.ready;
  try { await s.send('Runtime.enable'); } catch {}
  try { await s.send('Page.enable'); } catch {}
  try {
    await s.send('Page.addScriptToEvaluateOnNewDocument', { source });
  } catch {}
  await s.send('Runtime.evaluate', { expression: source });
  return s;
}

async function tick() {
  if (busy) return;
  busy = true;
  try {
    const port = readPort();
    if (!port) {
      if (currentPort !== null) closeAll();
      lastError = 'DevTools-порт не найден';
      return;
    }
    if (port !== currentPort) {
      closeAll();
      currentPort = port;
      log('подключение к порту', port);
    }

    const targets = await listTargets(port);
    const alive = new Set();
    for (const t of targets) {
      if (!t.webSocketDebuggerUrl) continue;
      if (t.type === 'browser' || t.type === 'service_worker') continue;
      if (!allowedTarget(t)) continue;
      alive.add(t.id);
      if (sessions.has(t.id)) {
        if (sessions.get(t.id).dead) {
          sessions.delete(t.id);
        } else {
          continue;
        }
      }
      try {
        sessions.set(t.id, await attach(t));
        log('внедрено в', t.type, (t.url || '').slice(0, 90));
      } catch (e) {
        lastError = String(e.message || e);
      }
    }
    for (const [id, s] of sessions) {
      if (!alive.has(id)) {
        s.close();
        sessions.delete(id);
      }
    }
    lastError = '';
  } catch (e) {
    lastError = String(e.message || e);
  } finally {
    lastTick = Date.now();
    busy = false;
    writeStatus();
  }
}

function closeAll() {
  for (const s of sessions.values()) s.close();
  sessions.clear();
  currentPort = null;
}

function writeStatus() {
  try {
    const state = {
      port: currentPort,
      targets: sessions.size,
      dictEntries: dictCount,
      dictVersion,
      enabled: config.enabled,
      misses: Object.keys(misses).length,
      lastError,
      lastTick,
    };
    writeFileSync(STATUS_PATH, JSON.stringify(state, null, 2));
  } catch {}
}

/* ───────────────────────────── API ───────────────────────────── */

async function enableEngine(value) {
  config.enabled = Boolean(value);
  saveConfig();
  source = buildSource();
  for (const s of sessions.values()) {
    try { await s.send('Runtime.evaluate', { expression: source }); } catch {}
  }
}

async function reloadDictionary() {
  dictionary = loadDictionary();
  dictCount = Object.keys(dictionary.dict || {}).length;
  dictVersion = Date.now();
  source = buildSource();
  for (const s of sessions.values()) {
    try {
      await s.send('Page.addScriptToEvaluateOnNewDocument', { source });
    } catch {}
    try { await s.send('Runtime.evaluate', { expression: source }); } catch {}
  }
  log('словарь перезагружен:', dictCount, 'строк');
  return { ok: true, entries: dictCount };
}

function state() {
  return {
    port: currentPort,
    targets: sessions.size,
    dictEntries: dictCount,
    dictVersion,
    enabled: config.enabled,
    collect: config.collect,
    misses: Object.keys(misses).length,
    lastError,
    lastTick,
    logPath: LOG_PATH,
  };
}

/* ───────────────────────────── UI ───────────────────────────── */

const INDEX_HTML = `<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Русификатор</title>
<style>
  :root { color-scheme: dark; }
  body { margin: 0; padding: 14px; font: 13px/1.45 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
         background: #17181c; color: #e6e6ea; }
  h1 { font-size: 15px; margin: 0 0 10px; font-weight: 600; }
  .row { display: flex; justify-content: space-between; gap: 8px; padding: 5px 0; border-bottom: 1px solid #26272e; }
  .row:last-child { border-bottom: 0; }
  .k { color: #9a9aa6; }
  .v { font-variant-numeric: tabular-nums; }
  .ok { color: #67d38a; }
  .bad { color: #e07070; }
  button { margin-top: 12px; width: 100%; padding: 8px; border-radius: 8px; border: 1px solid #3a3b45;
           background: #24252d; color: #e6e6ea; cursor: pointer; font-size: 13px; }
  button:hover { background: #2d2e38; }
  .hint { margin-top: 10px; color: #8a8a96; font-size: 12px; }
  code { background: #23242b; padding: 1px 4px; border-radius: 4px; }
</style>
</head>
<body>
  <h1>Русификатор</h1>
  <div class="row"><span class="k">Статус</span><span class="v" id="status">…</span></div>
  <div class="row"><span class="k">DevTools-порт</span><span class="v" id="port">—</span></div>
  <div class="row"><span class="k">Окна / iframe</span><span class="v" id="targets">0</span></div>
  <div class="row"><span class="k">Строк в словаре</span><span class="v" id="dict">0</span></div>
  <div class="row"><span class="k">Не переведено</span><span class="v" id="misses">0</span></div>
  <div class="row"><span class="k">Ошибка</span><span class="v" id="error">—</span></div>
  <button id="toggle">Выключить перевод</button>
  <div class="hint">Нужен запуск Antigravity с <code>--remote-debugging-port=0</code>. Ярлык «Antigravity (RU)» уже делает это.</div>
<script>
  let state = null;
  async function refresh() {
    try {
      state = await (await fetch('/state')).json();
    } catch { return; }
    const on = state.enabled;
    document.getElementById('status').textContent = on ? 'переводит' : 'выключен';
    document.getElementById('status').className = 'v ' + (on ? 'ok' : 'bad');
    document.getElementById('port').textContent = state.port || 'не найден';
    document.getElementById('targets').textContent = state.targets;
    document.getElementById('dict').textContent = state.dictEntries;
    document.getElementById('misses').textContent = state.misses;
    document.getElementById('error').textContent = state.lastError || '—';
    document.getElementById('toggle').textContent = on ? 'Выключить перевод' : 'Включить перевод';
  }
  document.getElementById('toggle').addEventListener('click', async () => {
    if (!state) return;
    await fetch('/toggle?enabled=' + (state.enabled ? '0' : '1'));
    refresh();
  });
  refresh();
  setInterval(refresh, 2000);
</script>
</body>
</html>`;

/* ───────────────────────────── boot ───────────────────────────── */

async function main() {
  let SidecarApp;
  try {
    ({ SidecarApp } = await import('sidecar_sdk'));
  } catch (e) {
    log('sidecar_sdk недоступен:', e.message);
  }

  if (SidecarApp) {
    const app = new SidecarApp();
    app.page('/', () => INDEX_HTML);
    app.api('/state', () => state(), 'GET');
    app.api('/toggle', async (q) => {
      await enableEngine(q.enabled === '1' || q.enabled === 'true');
      return state();
    }, 'GET');
    app.api('/reload', async () => reloadDictionary(), 'GET');
    await app.run();
    log('sidecar запущен');
  } else {
    log('работаю без sidecar_sdk (standalone)');
  }

  setInterval(tick, 2000);
  tick();

  setInterval(() => {
    try {
      const m = statSync(DICT_PATH).mtimeMs;
      if (m > (globalThis.__dictMtime || 0)) {
        if (globalThis.__dictMtime) reloadDictionary();
        globalThis.__dictMtime = m;
      }
    } catch {}
  }, 5000);
}

main().catch((e) => log('fatal:', e.stack || e.message));
