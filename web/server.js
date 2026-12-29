// bxai.one – kleiner Server: liefert die Webseite, Kerzendaten (REST) und Live-Daten (WebSocket).
//
//   GET /api/search?q=apple[&type=stock]
//   GET /api/candles?symbol=BINANCE:BTCUSDT&tf=60&count=1500[&session=extended]   (Kopf X-FV-Age: Alter des Stands in ms)
//   GET /api/symbol?symbol=NASDAQ:AAPL               <- { timezone, sessions:[…], times:{…} }
//   GET /api/account   <- Zustand des TradingView-Kontos (Name/Abo/Fehlertext nur direkt am Server)
//   GET /api/screener?kind=stocks|etfs|crypto&sort=…&order=desc&offset=0&limit=100[&q&sector&capMin…]
//   GET /api/heatmap?kind=stocks|etfs|crypto          <- 200 größte Werte
//   GET /api/research?symbol=…  /api/news?symbol=…&lang=de[&category=stock|crypto|…]  /api/seasonals?symbol=…
//   GET /api/earnings?from=&to=  /api/dividends?from=&to=  (Unix-Sekunden)   /api/economic
//   GET /api/events?symbol=…&lang=de   <- { earnings, dividends, news } für die Marker E/D/Blitz im Chart
//   Konten (accounts.js): POST /api/auth/register|login|logout|logout-others|password|delete, GET /api/auth/me,
//                         GET|PUT /api/userdata
//   Admin-Panel (admin.js, Seite /admin aus admin-ui/): /api/admin/*  – nur Konten mit Rolle „admin“
//   Mitteilungen (push.js): GET /api/push/key, POST /api/push/state|subscribe|unsubscribe|test
//   WS  /ws
//     -> {"type":"subscribe","symbol","tf","session"}  <- {"type":"bars","symbol","tf","session","bars":[…]}
//   session: regular (Standard) | extended | premarket | postmarket | 24h
//     -> {"type":"quotes","symbols":["…", …]}         <- {"type":"quote","symbol","data":{lp,chp,…}}
//     -> {"type":"xquotes","symbols":[…]}  (zweites Abo, z. B. Heatmap)  <- {"type":"xquote",…}
//     -> {"type":"ping"}                               <- {"type":"pong"}
//
// Alle Daten (/api/…, /logo/…, /ws) nur mit Anmeldung; ohne gibt es 401 (die Seite zeigt dann die Anmeldung).
// Ausnahme direkt am Server (nicht über den Tunnel): /api/account und /api/options/collector.
// Angenommen werden nur Anfragen an die eigenen Adressen: bxai.one (auch Unteradressen), localhost, 127.0.0.1,
// [::1] und was in FV_HOSTS steht (mit Komma getrennt) – Schutz gegen DNS-Rebinding.
//
// Start: npm start  ->  http://localhost:3000

import './logincheck.js'; // ganz zuerst: ohne eigene TradingView-Daten kein Start
import { brief } from './log.js'; // zuerst: Uhrzeit vor jeder Log-Zeile
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

// Die TradingView-Bibliothek meldet ein unbekanntes Kürzel manchmal noch nach dem Aufräumen als „error“-Ereignis
// ohne Empfänger; das darf den Server nicht beenden. Alles andere beendet ihn wie bisher (start-server.bat startet neu).
process.on('uncaughtException', (e) => {
  if (e?.name === 'TradingViewError' && /QUOTE_ERROR|SYMBOL_ERROR/.test(e.code || '')) return console.warn('TradingView:', e.message);
  console.error(e);
  process.exit(1);
});
// Ein vergessenes catch an einem Promise: ins Log, aber nicht den ganzen Server (und alle Live-Verbindungen) beenden
process.on('unhandledRejection', (e) => console.error('Unbehandelter Fehler (Server läuft weiter):', e));
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { openAppWindow, exitWhenUnused } from './applaunch.js';
import * as source from './datasource/tradingview.js';
import * as engine from './engine.js';
import * as markets from './datasource/markets.js';
import * as options from './datasource/options.js';
import { events as symbolEvents } from './datasource/events.js';
import { xPost } from './datasource/xpost.js';
import { initAccounts, handleAccounts, userOf, sessionOf, sessionAlive, onRevoke, ipOf, netOf, currentWatchlist, userValue } from './accounts.js';
import { startCollector, collectorStatus, readDay, dayTimes } from './optcollector.js';
import { startCandleCollector, olderBars, archiveFirst, markComplete, noteSymbol } from './candlecollector.js';
import { handleAdmin } from './admin.js';
import { initPush, handlePush, pushDevices, changePush, testPush } from './push.js';
import { createBundler } from './bundle.js';
import { startAlerts, alertStatus, activeFor, lineLevel } from './alerts.js';
import { startBackup, backupStatus } from './backup.js';
import { createSlots, createRate } from './limits.js';
import { createConnector } from './connector.js';

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '127.0.0.1'; // nur lokal erreichbar
const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(ROOT, 'public');

// Zeitrahmen wie bei TradingView: Minuten 1–1440, Sekunden 1S–3600S, Tage/Wochen/Monate (D, 2D, W, 3M …)
const TF_MAX = { '': 1440, S: 3600, D: 365, W: 52, M: 12 };
const TIMEFRAMES = {
  has(tf) {
    const m = /^(\d{0,4})([SDWM]?)$/.exec(String(tf ?? ''));
    if (!m || (!m[1] && !m[2])) return false;
    const n = m[1] === '' ? 1 : Number(m[1]);
    return n >= 1 && n <= TF_MAX[m[2]];
  },
};
const SEARCH_TYPES = new Set(['stock', 'crypto', 'forex', 'futures', 'index', 'cfd', 'bond', 'economic', 'fund']);
const SYMBOL_RE = /^[A-Za-z0-9_.!:\-/&]{1,64}$/;
const MAX_QUOTES = 250; // Watchlist, Chart, Vergleiche und Paper-Trading zusammen
const MAX_XQUOTES = 300; // zweites Kurs-Abo (Heatmap: bis zu 200 Werte)
const FIXED_RE = /^(IMPULSE|LEADING_DIAGONAL|ENDING_DIAGONAL|CORRECTION|TRIANGLE|COMBINATION|TRIPLE_COMBO):(up|down):\d{9,14}(,\d{9,14}){0,5}$/;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
};

// Schneller Start: Skripte gebündelt, Dateien mit Versions-Anhang dauerhaft im Browser (bundle.js)
const bundler = createBundler({ publicDir: PUBLIC });

// ---------------------------------------------------------------- Eigene Adressen
const EXTRA_HOSTS = (process.env.FV_HOSTS || '').split(',').map((h) => h.trim().toLowerCase()).filter(Boolean);
/** Host-Kopf prüfen: liefert ihn (klein geschrieben, mit Port) oder null, wenn die Adresse nicht zu uns gehört. */
function goodHost(raw) {
  const host = String(raw || '').trim().toLowerCase();
  const m = /^([a-z0-9.-]{1,253}|\[[0-9a-f:.]{2,45}\])(?::\d{1,5})?$/.exec(host);
  if (!m) return null;
  const name = m[1];
  const ok = name === 'localhost' || name === '127.0.0.1' || name === '[::1]' || name === 'bxai.one' || name.endsWith('.bxai.one')
    || EXTRA_HOSTS.includes(name) || EXTRA_HOSTS.includes(host);
  return ok ? host : null;
}
/** Kommt die Anfrage von einer Seite derselben Adresse? (Origin-Kopf des Browsers) */
function sameOrigin(origin, host) {
  try {
    return new URL(origin).host.toLowerCase() === host;
  } catch {
    return false;
  }
}

// Was die Seite laden darf: nur eigene Skripte (kein eingeschleustes Skript, keine fremden Quellen); Bilder und
// Videos auch von außen (Chart-Hintergrund als Link); Verbindungen nur zum eigenen Server.
const csp = (host) => [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https: http:",
  "media-src 'self' data: blob: https: http:",
  "font-src 'self'",
  `connect-src 'self' ws://${host} wss://${host}`,
  "worker-src 'self'",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors 'self'",
  "form-action 'self'",
].join('; ');

// Ergebnis je (Symbol, Zeitrahmen, Optionen) – gilt, solange keine neue Kerze dazukommt.
const elliottCache = new Map();
// Bremsen je Konto (limits.js): die Warteschlangen für TradingView und die Analyse teilen sich alle Besucher. Ein Konto darf
// darin nur wenige Plätze gleichzeitig belegen, der Rest seiner Abrufe wartet in der eigenen Schlange.
const apiSlots = createSlots({ parallel: 24, waiting: 200 });
const elliottSlots = createSlots({ parallel: 3, waiting: 20, text: 'Analyse-Server ist gerade ausgelastet – bitte gleich noch einmal versuchen.' });
const apiRate = createRate({ burst: 600, perSec: 20 });
const logoSlots = createSlots({ parallel: 12, waiting: 2000 }); // Logos, die erst geladen werden müssen (alle Besucher zusammen)
const elliottRuns = new Map(); // laufende Analysen (gleiche Anfrage gleichzeitig -> ein Rechenlauf)

// Jede Analyse ist ein eigener Rechenlauf. Höchstens ELLIOTT_PARALLEL gleichzeitig (Standard: halb so
// viele wie CPU-Kerne), der Rest wartet; ist die Schlange voll, kommt „ausgelastet“ statt eines Absturzes.
const ELLIOTT_PARALLEL = Number(process.env.ELLIOTT_PARALLEL) || Math.max(1, Math.floor(os.availableParallelism() / 2));
const ELLIOTT_QUEUE_MAX = 50;
let elliottActive = 0;
const elliottQueue = [];
function elliottLimit(fn) {
  if (elliottQueue.length >= ELLIOTT_QUEUE_MAX) {
    return Promise.reject(Object.assign(new Error('Analyse-Server ist gerade ausgelastet – bitte gleich noch einmal versuchen.'), { code: 'BUSY' }));
  }
  return new Promise((resolve, reject) => {
    elliottQueue.push({ fn, resolve, reject });
    (function next() {
      while (elliottActive < ELLIOTT_PARALLEL && elliottQueue.length) {
        const job = elliottQueue.shift();
        elliottActive++;
        job.fn().then(job.resolve, job.reject).finally(() => { elliottActive--; next(); });
      }
    })();
  });
}

/**
 * Kerzen für Chart und Analyse. Zuerst aus dem eigenen Archiv (candle_data/): TradingView liefert dann nur die
 * neuesten, noch nicht gespeicherten Kerzen. Geht das nicht (kein/zu altes Archiv, Dividenden-Anpassung, Kurse
 * passen nicht), wie bisher alles bei TradingView; fehlt dort der Anfang, ältere Kerzen aus dem Archiv davor.
 * Ergebnis: Kerzen-Array mit .archived (davon aus dem Archiv) und .fetchedAt.
 */
// Nachladen beim Scrollen: gleich eine größere Stufe holen und einige Minuten behalten, dann kommt das nächste Stück ohne neuen Abruf
const OLDER_STEPS = [5000, 10_000, 20_000, 40_000];
const OLDER_AGE = 5 * 60_000;
async function loadBars({ symbol, tf, count, session = 'regular', adjustment, older = false }) {
  const q = { symbol, timeframe: tf, session: sessionArg(session), ...(adjustment ? { adjustment } : {}) };
  if (!adjustment && !/S$/.test(tf)) {
    const hit = await archiveFirst({ symbol, tf, session, count }, (n) => source.candles({ ...q, count: n })).catch((e) => {
      console.warn(`Kerzen-Archiv ${symbol} ${tf}: ${brief(e)}`);
      return null;
    });
    if (hit) return hit;
  }
  const ask = older ? Math.max(count, Math.min(source.maxBars(), OLDER_STEPS.find((n) => n >= count) || count)) : count;
  const got = await source.candles({ ...q, count: ask, ...(older ? { maxAge: OLDER_AGE } : {}) });
  const bars = got.length > count ? Object.assign(got.slice(-count), { fetchedAt: got.fetchedAt }) : got;
  // TradingView liefert weniger als verlangt (Anfang seiner Historie): ältere Kerzen aus dem Archiv davor.
  // Nicht bei Dividenden-Anpassung (Archiv: nur Splits).
  if (bars.length && bars.length < count && !adjustment) {
    markComplete(symbol, tf, session, bars[0].time).catch(() => {});
    const older = await olderBars(symbol, tf, session, bars[0].time, count - bars.length).catch((e) => {
      console.warn(`Kerzen-Archiv ${symbol} ${tf}: ${brief(e)}`);
      return [];
    });
    if (older.length) return Object.assign(older.concat(bars), { archived: older.length, fetchedAt: bars.fetchedAt });
  }
  return Object.assign(bars.slice(), { archived: 0, fetchedAt: bars.fetchedAt });
}

/** Elliott-Analyse mit Zwischenspeicher: { result, bars }. Gilt, solange keine neue Kerze dazukommt. */
async function elliottFor({ symbol, tf, session = 'regular', count, levels = 2, patterns = 'standard', fixed = null, adjustment }) {
  const key = [symbol, tf, session, count, levels, patterns, fixed, adjustment || ''].join('|');
  const bars = await loadBars({ symbol, tf, count, session, adjustment });
  const last = bars.at(-1)?.time;
  const hit = elliottCache.get(key);
  if (hit && hit.last === last) return { result: hit.result, bars };

  // gleiche Analyse läuft schon (anderer Nutzer): Ergebnis mitnehmen statt zweimal zu rechnen
  const runKey = key + '|' + last;
  let run = elliottRuns.get(runKey);
  if (!run) {
    run = elliottLimit(async () => {
      const started = Date.now();
      const result = await engine.analyze(bars, { levels, patterns, fixed });
      result.ms = Date.now() - started;
      result.symbol = symbol;
      result.tf = tf;
      result.session = session;
      elliottCache.set(key, { last, result });
      if (elliottCache.size > 500) elliottCache.delete(elliottCache.keys().next().value);
      return result;
    }).finally(() => elliottRuns.delete(runKey));
    elliottRuns.set(runKey, run);
  }
  return { result: await run, bars };
}

function sendJson(res, status, body) {
  res.writeHead(status, { 'Content-Type': MIME['.json'], 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

// Fehlermeldungen nach außen: eigene Meldungen (verständlicher Text) ja; interne Fehler (Dateipfade, Programmfehler,
// Systemmeldungen) nur ins Log, nach außen „Serverfehler“.
const PUBLIC_CODES = new Set(['BUSY', 'NO_DATA', 'UNSUPPORTED_TF', 'HTTP_ERROR']);
const PATH_RE = /[A-Za-z]:[\\/]|\\\\|[\\/](?:node_modules|Users|home)[\\/]/;
function errorBody(e) {
  const code = typeof e?.code === 'string' && /^[A-Z0-9_]{2,40}$/.test(e.code) ? e.code : 'ERROR';
  if (code === 'AUTH_ERROR') return { error: 'TradingView-Anmeldung fehlgeschlagen – bitte später noch einmal versuchen.', code };
  const msg = typeof e?.message === 'string' ? e.message : '';
  const own = !!msg && !PATH_RE.test(msg) && (e.expected || PUBLIC_CODES.has(code)
    || ((e.name === 'Error' || e.name === 'TradingViewError') && e.syscall === undefined && e.errno === undefined));
  return own ? { error: msg.slice(0, 400), code } : { error: 'Serverfehler – bitte später noch einmal versuchen.', code: 'ERROR' };
}

const SESSIONS = new Set(source.SESSIONS);

function checkQuery(symbol, tf, session = 'regular') {
  if (typeof symbol !== 'string' || !SYMBOL_RE.test(symbol)) return 'Ungültiges Symbol';
  if (!TIMEFRAMES.has(tf)) return 'Ungültiger Zeitrahmen';
  if (!SESSIONS.has(session)) return 'Ungültige Handelssitzung';
  return null;
}

/** Kursanpassung: nur Dividenden (Standard der Quelle: Splits). */
const adjustArg = (a) => (a === 'dividends' ? 'dividends' : undefined);

/** "regular" wird nicht mitgeschickt – dann gilt die Voreinstellung der Datenquelle. */
const sessionArg = (session) => (session && session !== 'regular' ? session : undefined);

// Darf das Konto Sekunden-Kerzen abrufen? null = noch unbekannt. Wird einmal geprüft und bei jedem
// Sekunden-Abruf nachgeführt, damit die Oberfläche nur Zeitrahmen anbietet, die es wirklich gibt.
let secondsOk = null;
const notEntitled = (e) => /seconds_not_entitled/.test(e?.message || '');
async function probeSeconds() {
  if (secondsOk !== null || !source.accountStatus().loggedIn) return;
  try {
    await source.candles({ symbol: 'BINANCE:BTCUSDT', timeframe: '1S', count: 10 });
    secondsOk = true;
  } catch (e) {
    if (notEntitled(e)) secondsOk = false;
  }
}

/** Anfrage direkt am Server? (Der Cloudflare-Tunnel kommt auch von 127.0.0.1, schickt aber immer cf-connecting-ip.) */
const isLocalReq = (req) => /^(::1|127\.0\.0\.1|::ffff:127\.0\.0\.1)$/.test(req.socket.remoteAddress || '') && !req.headers['cf-connecting-ip'];

// ---------------------------------------------------------------- Home-Bildschirm-Widget
// GET /api/widget/<konto>: die ersten 16 Kurse der gerade gewählten Watchlist – ohne Anmeldung (ein iPhone-Widget
// kann sich nicht anmelden). Nur für Konten in FV_WIDGET_USERS (Komma-Liste, Standard: niemand); alle anderen
// bekommen dieselbe 404 wie ein unbekanntes Konto. Antwort 30 s zwischengespeichert, damit Abrufe TradingView nicht belasten.
const WIDGET_USERS = new Set(String(process.env.FV_WIDGET_USERS ?? '').toLowerCase().split(',').map((s) => s.trim()).filter(Boolean));
const WIDGET_TTL = 30_000;
const widgetCache = new Map(); // konto -> { at, body } oder { p } (Abruf läuft)
const widgetDigits = (v) => { const a = Math.abs(v); return !Number.isFinite(a) || a === 0 || a >= 10 ? 2 : a >= 1 ? 4 : a >= 0.01 ? 5 : 8; };
async function widgetBody(user) {
  const wl = await currentWatchlist(user, 16);
  if (!wl) return null;
  const q = wl.symbols.length ? await source.quotes(wl.symbols) : {};
  const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  return {
    list: wl.name,
    at: Date.now(),
    items: wl.symbols.map((s) => {
      const v = q[s]?.v || q[s] || {};
      const lp = num(v.lp);
      return {
        symbol: s,
        ticker: (v.short_name || s.split(':').pop()).slice(0, 24),
        name: typeof v.description === 'string' ? v.description.slice(0, 60) : '',
        lp, ch: num(v.ch), chp: num(v.chp),
        digits: v.type === 'economic' && v.pricescale >= 1 ? Math.round(Math.log10(v.pricescale)) : widgetDigits(lp),
        session: typeof v.current_session === 'string' ? v.current_session : null,
        time: num(v.lp_time) != null ? Math.round(v.lp_time * 1000) : null, // Zeit des letzten Kurses (ms)
        delayed: typeof v.update_mode === 'string' && v.update_mode.startsWith('delayed'),
      };
    }),
  };
}
// GET /api/widget/<konto>/symbol/<n>: ein Symbol der Watchlist (n = 0–15) oder „current“ (gerade in der App offen)
// mit Kursverlauf (90 Tage) und Stand der Elliott-Zählung im Tageschart (Einstellungen des Kontos: Ebenen,
// Kerzen, Muster). Nur Symbole der Watchlist bzw. das offene – das Widget ist kein freier Kursdienst.
const ELLIOTT_WAVES = new Set(['IMPULSE', 'LEADING_DIAGONAL', 'ENDING_DIAGONAL', 'CORRECTION', 'TRIANGLE', 'COMBINATION', 'TRIPLE_COMBO']);
const widgetSymCache = new Map(); // konto|symbol -> { at, body } oder { p }
const WIDGET_SYM_TTL = 60_000;

/** Stand der Elliott-Zählung: laufende Welle der obersten Ebene mit Ziel und Ungültigkeitsgrenze (wie runningWaves in elliott.js). */
function elliottState(result) {
  const p = result?.pattern;
  if (!p || !Array.isArray(p.points)) return null;
  const pts = p.points;
  const base = { wave: ELLIOTT_WAVES.has(p.wave) ? p.wave : 'OTHER', degree: typeof p.degree === 'string' ? p.degree.slice(0, 24) : '', score: Number.isFinite(p.normalized) ? Math.round(Math.max(0, p.normalized) * 100) : null };
  const k = pts.findIndex((x) => x.projected);
  if (k < 1 || pts[k - 1].projected) return { ...base, done: true, label: String(pts.at(-1)?.label ?? '') };
  const start = pts[k - 1], end = pts[k];
  const prevDir = k >= 2 ? Math.sign(start.price - pts[k - 2].price) : 0;
  const dir = Math.sign(end.price - start.price) || -prevDir || 1;
  let invalid = null;
  if (p.wave === 'IMPULSE' || String(p.wave).endsWith('DIAGONAL')) {
    if (end.label === '2') invalid = { price: pts[0].price, rule: 'w2' };
    if (end.label === '4' && p.wave === 'IMPULSE') invalid = { price: pts[1].price, rule: 'w4' };
  }
  return {
    ...base,
    done: false,
    label: String(end.label),
    dir,
    from: start.price,
    fromTime: start.time,
    target: end.price > 0 ? end.price : null,
    targetTime: end.time,
    invalid,
    count: pts.filter((x) => !x.projected).map((x) => String(x.label)).filter(Boolean).slice(-6),
  };
}

async function widgetSymbolBody(user, which) {
  const wl = await currentWatchlist(user, 16);
  if (!wl) return null;
  let symbol = null, index = -1;
  if (which === 'current') {
    const cur = String((await userValue(user, 'symbol')) || '').trim().toUpperCase();
    symbol = SYMBOL_RE.test(cur) ? cur : wl.symbols[0];
    index = wl.symbols.indexOf(symbol);
  } else {
    if (!wl.symbols.length) return { list: wl.name, count: 0, at: Date.now() };
    index = ((Number(which) % wl.symbols.length) + wl.symbols.length) % wl.symbols.length;
    symbol = wl.symbols[index];
  }
  if (!symbol) return { list: wl.name, count: 0, at: Date.now() };
  const opts = { levels: 2, bars: 500, patterns: 'standard', ...((await userValue(user, 'elliott.opts')) || {}) };
  const levels = Math.min(Math.max(parseInt(opts.levels, 10) || 2, 1), 18);
  const patterns = engine.PATTERN_SETS.includes(opts.patterns) ? opts.patterns : 'standard';
  const count = opts.bars === 'all' ? Math.min(source.maxBars(), 5000) : Math.min(Math.max(parseInt(opts.bars, 10) || 500, 50), 5000);
  const [q, ell] = await Promise.all([
    source.quotes([symbol]).catch(() => ({})),
    elliottFor({ symbol, tf: 'D', count, levels, patterns }).catch((e) => ({ error: e })),
  ]);
  const v = q[symbol]?.v || q[symbol] || {};
  const num = (x) => (typeof x === 'number' && Number.isFinite(x) ? x : null);
  let bars = ell.bars;
  if (!bars) bars = await source.candles({ symbol, timeframe: 'D', count: 90 }).catch(() => []);
  const tail = bars.slice(-90);
  const lp = num(v.lp) ?? tail.at(-1)?.close ?? null;
  return {
    list: wl.name,
    count: wl.symbols.length,
    index,
    symbol,
    ticker: (v.short_name || symbol.split(':').pop()).slice(0, 24),
    name: typeof v.description === 'string' ? v.description.slice(0, 60) : '',
    lp, ch: num(v.ch), chp: num(v.chp),
    digits: v.type === 'economic' && v.pricescale >= 1 ? Math.round(Math.log10(v.pricescale)) : widgetDigits(lp),
    session: typeof v.current_session === 'string' ? v.current_session : null,
    time: num(v.lp_time) != null ? Math.round(v.lp_time * 1000) : null,
    delayed: typeof v.update_mode === 'string' && v.update_mode.startsWith('delayed'),
    tf: 'D',
    closes: tail.map((b) => b.close),
    first: tail.length ? tail[0].time * 1000 : null,
    elliott: ell.result ? elliottState(ell.result) : null,
    elliottError: ell.error ? 'Analyse nicht möglich' : null,
    alerts: activeFor(user, symbol).length,
    at: Date.now(),
  };
}

async function handleWidgetSymbol(user, which, res) {
  if (!WIDGET_USERS.has(user)) return sendJson(res, 404, { error: 'Unbekannt' });
  const key = user + '|' + which;
  const c = widgetSymCache.get(key);
  if (c?.body && Date.now() - c.at < WIDGET_SYM_TTL) return sendJson(res, 200, c.body);
  let p = c?.p;
  if (!p) {
    p = widgetSymbolBody(user, which).finally(() => { if (widgetSymCache.get(key)?.p === p) widgetSymCache.delete(key); });
    widgetSymCache.set(key, { p, body: c?.body, at: c?.at });
    if (widgetSymCache.size > 200) widgetSymCache.delete(widgetSymCache.keys().next().value);
  }
  const body = await p;
  if (!body) return sendJson(res, 404, { error: 'Unbekannt' });
  widgetSymCache.set(key, { at: Date.now(), body });
  sendJson(res, 200, body);
}

async function handleWidget(user, res) {
  if (!WIDGET_USERS.has(user)) return sendJson(res, 404, { error: 'Unbekannt' });
  const c = widgetCache.get(user);
  if (c?.body && Date.now() - c.at < WIDGET_TTL) return sendJson(res, 200, c.body);
  let p = c?.p;
  if (!p) {
    p = widgetBody(user).finally(() => { if (widgetCache.get(user)?.p === p) widgetCache.delete(user); });
    widgetCache.set(user, { p, body: c?.body, at: c?.at });
  }
  const body = await p;
  if (!body) return sendJson(res, 404, { error: 'Unbekannt' });
  widgetCache.set(user, { at: Date.now(), body });
  sendJson(res, 200, body);
}

async function handleApi(url, res, req) {
  // Mitteilungen bei roten Terminen im Wirtschaftskalender (push.js)
  if (await handlePush(req, res, url, sessionOf(req))) return;
  if (url.pathname === '/api/account') {
    await probeSeconds();
    const a = source.accountStatus();
    if (isLocalReq(req)) return sendJson(res, 200, { ...a, seconds: secondsOk });
    // Besucher: nur der Zustand – Name, Abo und Fehlertext des TradingView-Kontos gehen niemanden etwas an
    return sendJson(res, 200, {
      configured: a.configured,
      loggedIn: a.loggedIn,
      maxBars: a.maxBars,
      seconds: secondsOk,
      error: a.error ? 'TradingView-Anmeldung fehlgeschlagen' : null,
    });
  }
  if (url.pathname === '/api/search') {
    const q = (url.searchParams.get('q') || '').trim();
    const type = url.searchParams.get('type') || '';
    if (!q || q.length > 64) return sendJson(res, 400, { error: 'Suchtext fehlt' });
    if (type && !SEARCH_TYPES.has(type)) return sendJson(res, 400, { error: 'Ungültiger Typ' });
    return sendJson(res, 200, await source.search(q, type || undefined));
  }
  if (url.pathname === '/api/xpost') { // Inhalt eines X-Posts für die gleichnamige Zeichnung
    const post = await xPost(url.searchParams.get('url'));
    return post ? sendJson(res, 200, post) : sendJson(res, 404, { error: 'Post nicht gefunden' });
  }
  if (url.pathname === '/api/candles') {
    const symbol = url.searchParams.get('symbol');
    const tf = url.searchParams.get('tf') || 'D';
    const count = Math.min(Math.max(parseInt(url.searchParams.get('count') || '1500', 10) || 1500, 10), source.maxBars());
    const session = url.searchParams.get('session') || 'regular';
    const to = parseInt(url.searchParams.get('to') || '', 10) || 0; // nur Kerzen vor dieser Zeit schicken (der Chart hat den Rest schon)
    const bad = checkQuery(symbol, tf, session);
    if (bad) return sendJson(res, 400, { error: bad });
    try {
      const bars = await loadBars({ symbol, tf, count, session, adjustment: adjustArg(url.searchParams.get('adjust')), older: to > 0 });
      if (/S$/.test(tf)) secondsOk = true;
      if (bars.length && count > 50) noteSymbol(symbol).catch(() => {}); // im Chart geöffnet: ab jetzt mitsammeln
      // Alter des Stands (ms; Zwischenspeicher): beim Nachladen behält der Browser neuere Live-Kerzen
      if (bars.fetchedAt) res.setHeader('X-FV-Age', String(Math.max(0, Date.now() - bars.fetchedAt)));
      if (bars.archived) res.setHeader('X-FV-Archive', String(bars.archived)); // davon aus dem eigenen Archiv
      if (to > 0) {
        res.setHeader('X-FV-Total', String(bars.length)); // so viele sind es insgesamt (weniger als count: Anfang der Historie)
        let end = bars.length;
        while (end > 0 && bars[end - 1].time >= to) end--;
        return sendJson(res, 200, bars.slice(0, end));
      }
      return sendJson(res, 200, bars);
    } catch (e) {
      if (notEntitled(e)) secondsOk = false;
      throw e;
    }
  }
  if (url.pathname === '/api/symbol') {
    const symbol = url.searchParams.get('symbol');
    if (!symbol || !SYMBOL_RE.test(symbol)) return sendJson(res, 400, { error: 'Ungültiges Symbol' });
    return sendJson(res, 200, await source.symbolInfo(symbol));
  }
  if (url.pathname === '/api/elliott') {
    const symbol = url.searchParams.get('symbol');
    const tf = url.searchParams.get('tf') || 'D';
    const session = url.searchParams.get('session') || 'regular';
    const bad = checkQuery(symbol, tf, session);
    if (bad) return sendJson(res, 400, { error: bad });
    // bars=all -> ganze verfügbare Historie (Obergrenze source.maxBars())
    const rawBars = url.searchParams.get('bars') || '500';
    const count = rawBars === 'all' ? source.maxBars() : Math.min(Math.max(parseInt(rawBars, 10) || 500, 50), source.maxBars());
    const levels = Math.min(Math.max(parseInt(url.searchParams.get('levels') || '2', 10) || 2, 1), 18);
    const patterns = url.searchParams.get('patterns') || 'standard';
    if (!engine.PATTERN_SETS.includes(patterns)) return sendJson(res, 400, { error: 'Ungültige Musterauswahl' });

    // von Hand verschobene Zählung: Mustertyp, Richtung, Startpunkt + abgeschlossene Wellenenden (ms)
    const fixed = url.searchParams.get('fixed') || null;
    if (fixed && !FIXED_RE.test(fixed)) return sendJson(res, 400, { error: 'Ungültige feste Zählung' });

    // Kurse wie im Chart: um Dividenden bereinigt, wenn der Chart das zeigt (sonst stehen die Wellen neben den Kerzen)
    const adjustment = adjustArg(url.searchParams.get('adjust'));
    const free = await elliottSlots.take(userOf(req));
    try {
      if (res.destroyed) return; // inzwischen weggeklickt: nicht mehr rechnen
      return sendJson(res, 200, (await elliottFor({ symbol, tf, session, count, levels, patterns, fixed, adjustment })).result);
    } finally {
      free();
    }
  }
  if (url.pathname === '/api/screener') {
    const p = Object.fromEntries(url.searchParams);
    return sendJson(res, 200, await markets.screener(p));
  }
  if (url.pathname === '/api/heatmap') return sendJson(res, 200, await markets.heatmap(url.searchParams.get('kind')));
  if (url.pathname === '/api/research' || url.pathname === '/api/seasonals') {
    const symbol = url.searchParams.get('symbol');
    if (!symbol || !SYMBOL_RE.test(symbol)) return sendJson(res, 400, { error: 'Ungültiges Symbol' });
    return sendJson(res, 200, await (url.pathname === '/api/research' ? markets.research(symbol) : markets.seasonals(symbol)));
  }
  if (url.pathname === '/api/rs') {
    const symbol = (url.searchParams.get('symbol') || '').toUpperCase();
    if (!SYMBOL_RE.test(symbol)) return sendJson(res, 400, { error: 'Ungültiges Symbol' });
    return sendJson(res, 200, await markets.rsRating(symbol));
  }
  if (url.pathname === '/api/news') {
    const symbol = url.searchParams.get('symbol') || '';
    if (symbol && !SYMBOL_RE.test(symbol)) return sendJson(res, 400, { error: 'Ungültiges Symbol' });
    res.setHeader('X-FV-News', 'categories'); // die Seite zeigt die Bereiche (Aktien, Krypto …) nur, wenn der Server sie kennt
    return sendJson(res, 200, await markets.news(symbol, url.searchParams.get('lang') || 'en', url.searchParams.get('category') || 'base'));
  }
  if (url.pathname === '/api/earnings' || url.pathname === '/api/dividends') {
    const now = Math.floor(Date.now() / 1000);
    const from = parseInt(url.searchParams.get('from'), 10) || now - 86400;
    const to = parseInt(url.searchParams.get('to'), 10) || now + 7 * 86400;
    if (to <= from || to - from > 31 * 86400) return sendJson(res, 400, { error: 'Ungültiger Zeitraum' });
    return sendJson(res, 200, await (url.pathname === '/api/earnings' ? markets.earningsCalendar(from, to) : markets.dividendCalendar(from, to)));
  }
  if (url.pathname === '/api/economic') return sendJson(res, 200, await markets.economicCalendar({ actuals: true })); // mit Ist-Werten
  // Ereignisse eines Symbols für die Marker im Chart: Earnings, Dividenden, News (datasource/events.js)
  if (url.pathname === '/api/events') {
    const symbol = url.searchParams.get('symbol') || '';
    if (!SYMBOL_RE.test(symbol)) return sendJson(res, 400, { error: 'Ungültiges Symbol' });
    return sendJson(res, 200, await symbolEvents(symbol.toUpperCase(), url.searchParams.get('lang') || 'en'));
  }
  // Options Flow: Kette mit eigener IV, Laufzeitstruktur, Flow; Put/Call-Verlauf (alphaquery)
  if (url.pathname === '/api/options') return sendJson(res, 200, await options.chain(url.searchParams.get('symbol')));
  if (url.pathname === '/api/options/move') return sendJson(res, 200, await options.moves(url.searchParams.get('symbol')));
  if (url.pathname === '/api/options/summary') return sendJson(res, 200, await options.summary(url.searchParams.get('symbol')));
  // Gesammelte Optionsdaten (optcollector.js): ohne at die Zeitpunkte eines Tages, mit at (ms) den Stand dazu
  if (url.pathname === '/api/options/history') {
    const symbol = url.searchParams.get('symbol') || '';
    const day = url.searchParams.get('day') || '';
    if (!SYMBOL_RE.test(symbol) || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return sendJson(res, 400, { error: 'symbol und day (JJJJ-MM-TT) angeben' });
    const at = Number(url.searchParams.get('at'));
    if (!at) return sendJson(res, 200, { symbol, day, times: await dayTimes(symbol, day) });
    return sendJson(res, 200, (await readDay(symbol, day, at)) || { error: 'Kein Stand' });
  }
  if (url.pathname === '/api/options/pcr') {
    return sendJson(res, 200, await options.putCallHistory(url.searchParams.get('symbol'), url.searchParams.get('per') || '60-Day', url.searchParams.get('kind') || 'oi'));
  }
  return sendJson(res, 404, { error: 'Unbekannter Pfad' });
}

// ---------------------------------------------------------------- Logos
// /logo/<logoid>.svg – beim ersten Abruf von TradingView geladen und in .logo-cache/ gespeichert.
const LOGO_DIR = path.join(ROOT, '.logo-cache');
const LOGO_RE = /^\/logo\/([A-Za-z0-9_-]{1,60}(?:\/[A-Za-z0-9_-]{1,60})?)\.svg$/;
const LOGO_MISSING = new Map(); // logoid -> Zeitpunkt des Fehlschlags (nicht ständig neu anfragen)
const LOGO_MISSING_MAX = 5000;
const logoLoads = new Map(); // gleichzeitige Abrufe desselben Logos bündeln

async function loadLogo(id) {
  const file = path.join(LOGO_DIR, id.replace('/', '__') + '.svg');
  try {
    return await fs.readFile(file);
  } catch { /* noch nicht im Cache */ }
  const failed = LOGO_MISSING.get(id);
  if (failed && Date.now() - failed < 6 * 3600_000) return null;
  if (!logoLoads.has(id)) {
    logoLoads.set(id, (async () => {
      const free = await logoSlots.take('alle').catch(() => null);
      try {
        if (!free) throw new Error('zu viele auf einmal');
        const r = await fetch(`https://s3-symbol-logo.tradingview.com/${id}.svg`, { signal: AbortSignal.timeout(10_000) });
        const type = r.headers.get('content-type') || '';
        if (!r.ok || !type.includes('svg')) throw new Error(String(r.status));
        const data = Buffer.from(await r.arrayBuffer());
        if (data.length > 200_000) throw new Error('zu groß');
        await fs.mkdir(LOGO_DIR, { recursive: true });
        // erst Hilfsdatei, dann umbenennen: ein abgebrochenes Schreiben hinterlässt kein halbes Logo
        const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
        await fs.writeFile(tmp, data);
        await fs.rename(tmp, file).catch((e) => fs.rm(tmp, { force: true }).finally(() => { throw e; }));
        return data;
      } catch {
        LOGO_MISSING.delete(id);
        LOGO_MISSING.set(id, Date.now());
        if (LOGO_MISSING.size > LOGO_MISSING_MAX) LOGO_MISSING.delete(LOGO_MISSING.keys().next().value); // älteste vergessen
        return null;
      } finally {
        free?.();
        logoLoads.delete(id);
      }
    })());
  }
  return logoLoads.get(id);
}

async function handleLogo(id, res) {
  const data = await loadLogo(id);
  if (!data) {
    res.writeHead(404, { 'Cache-Control': 'max-age=3600' });
    return res.end();
  }
  res.writeHead(200, {
    'Content-Type': 'image/svg+xml',
    'Cache-Control': 'private, max-age=604800',
    // fremdes SVG: keine Skripte, falls es direkt geöffnet wird
    'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'",
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(data);
}

// ---------------------------------------------------------------- Seite
/** Dateien der Seite. Mit ETag: der Browser fragt nur nach, ob sich etwas geändert hat (304 statt der ganzen Datei). */
async function handleStatic(url, req, res) {
  if (bundler.serve(url.pathname, req, res)) return; // gebündelte Skripte (/dist/…)
  let rel;
  try {
    rel = url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname).replace(/^\/+/, '');
  } catch {
    res.writeHead(400); // kaputte %-Kodierung
    return res.end();
  }
  const file = path.resolve(PUBLIC, rel);
  if (!file.startsWith(PUBLIC + path.sep)) {
    res.writeHead(403);
    return res.end();
  }
  try {
    let data = null, etag;
    if (file === path.join(PUBLIC, 'index.html')) {
      // Startseite: gebündelte Skripte und Versions-Anhänge eintragen (bundle.js)
      data = Buffer.from(await bundler.page(await fs.readFile(file, 'utf8'), url));
      etag = `"p-${crypto.createHash('sha1').update(data).digest('base64url').slice(0, 20)}"`;
    } else {
      const st = await fs.stat(file);
      if (!st.isFile()) throw new Error('keine Datei');
      etag = `W/"${st.size.toString(36)}-${Math.floor(st.mtimeMs).toString(36)}"`;
    }
    // mit passendem Versions-Anhang (?v=…, von bundle.js in index.html eingetragen): dauerhaft behalten, nicht nachfragen
    const keep = url.searchParams.has('v') && await bundler.immutable(url.pathname, url.searchParams.get('v'));
    const headers = { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': keep ? 'public, max-age=31536000, immutable' : 'no-cache', ETag: etag };
    if (String(req.headers['if-none-match'] || '').split(',').some((t) => t.trim() === etag)) {
      res.writeHead(304, headers);
      return res.end();
    }
    data ??= await fs.readFile(file);
    res.writeHead(200, headers);
    res.end(data);
  } catch {
    res.writeHead(404);
    res.end('Nicht gefunden');
  }
}

const accountsReady = initAccounts(ROOT); // lädt Konten im Hintergrund; Anfragen warten darauf
initPush(ROOT); // Geräte für Mitteilungen laden, Zeitgeber für rote Kalendertermine starten

// Was das Admin-Panel (admin.js) vom Server sehen und leeren darf
const adminCtx = {
  root: ROOT,
  get wss() { return wss; },
  secondsOk: () => secondsOk,
  elliott: { size: () => elliottCache.size, clear: () => elliottCache.clear(), active: () => elliottActive, queued: () => elliottQueue.length },
  alerts: alertStatus,
  backup: backupStatus,
};

// Claude mit einem Konto verbinden: Anmeldung (/oauth/…), Schnittstelle (/mcp) und Kontomenü (/api/connector)
const handleConnector = createConnector({
  loadBars, checkQuery, publicDir: PUBLIC,
  search: source.search, quotes: source.quotes, symbolInfo: source.symbolInfo, maxBars: source.maxBars,
  markets, options, symbolEvents, xPost, elliottFor, elliottSlots, lineLevel,
  push: { devices: pushDevices, change: changePush, test: testPush },
  errorText: (e) => errorBody(e).error,
});

const server = http.createServer(async (req, res) => {
  // Schutz-Header für alle Antworten: nicht in fremde Seiten einbetten (unsichtbare Klick-Fallen),
  // Dateitypen nicht erraten, an fremde Seiten nur die Domain als Herkunft weitergeben
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()'); // braucht die Seite nicht
  // nur Anfragen an die eigenen Adressen (eine fremde Seite, deren Name auf 127.0.0.1 zeigt, kommt nicht durch)
  const host = goodHost(req.headers.host);
  if (!host) {
    res.writeHead(421, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Unbekannte Adresse');
  }
  res.setHeader('Content-Security-Policy', csp(host));
  let url;
  try {
    url = new URL(req.url, `http://${host}`);
  } catch {
    res.writeHead(400);
    return res.end();
  }
  try {
    if (await handleAccounts(req, res, url)) return; // Konten: /api/auth/*, /api/userdata
    if (await handleAdmin(req, res, url, adminCtx)) return; // Admin-Panel: /api/admin/* (nur Rolle „admin“)
    if (await handleConnector(req, res, url)) return; // Claude verbinden: /mcp, /oauth/*, /api/connector
    if (url.pathname === '/api/options/collector') {
      // Stand des Options-Sammlers – nur direkt am Server (nicht über den Cloudflare-Tunnel)
      if (!isLocalReq(req)) return sendJson(res, 403, { error: 'Nur lokal' });
      return sendJson(res, 200, await collectorStatus());
    }
    const wid = /^\/api\/widget\/([a-z0-9._-]{1,40})$/i.exec(url.pathname);
    if (wid && req.method === 'GET') { await accountsReady; return await handleWidget(wid[1].toLowerCase(), res); } // ohne Anmeldung, s. handleWidget
    const wsym = /^\/api\/widget\/([a-z0-9._-]{1,40})\/symbol\/(current|[0-9]{1,2})$/i.exec(url.pathname);
    if (wsym && req.method === 'GET') { await accountsReady; return await handleWidgetSymbol(wsym[1].toLowerCase(), wsym[2].toLowerCase(), res); }
    const logo = LOGO_RE.exec(url.pathname);
    if (logo || url.pathname.startsWith('/api/')) {
      // Daten nur für angemeldete Konten (Ausnahme: Zustand des TradingView-Kontos direkt am Server)
      await accountsReady;
      const user = userOf(req);
      if (!user && !(url.pathname === '/api/account' && isLocalReq(req))) return sendJson(res, 401, { error: 'Nicht angemeldet', code: 'AUTH' });
      if (logo) return await handleLogo(logo[1], res);
      if (!apiRate(user)) throw Object.assign(new Error('Zu viele Abrufe – bitte kurz warten.'), { status: 429, code: 'BUSY' });
      const free = await apiSlots.take(user);
      try {
        if (!res.destroyed) await handleApi(url, res, req); // sonst inzwischen weggeklickt
      } finally {
        free();
      }
      return;
    }
    await handleStatic(url, req, res);
  } catch (e) {
    // Erwartete Antwort (z. B. Symbol ohne Optionen, Zeiteinheit gibt es für das Symbol nicht): kein Server-Fehler, nicht ins Log
    if (e?.expected) {
      if (!res.headersSent) sendJson(res, 422, errorBody(e));
      else res.end();
      return;
    }
    // Konten gerade nicht verfügbar (steht schon im Log)
    if (e?.status && !res.headersSent) {
      if (e.status === 429) res.setHeader('Retry-After', '3');
      return sendJson(res, e.status, { error: e.message, code: e.code || 'ERROR' });
    }
    console.error(`[${url.pathname}]`, brief(e));
    if (!res.headersSent && e?.code === 'BUSY') { res.setHeader('Retry-After', '3'); sendJson(res, 429, errorBody(e)); }
    else if (!res.headersSent) sendJson(res, 500, errorBody(e)); // nicht 502: Cloudflare ersetzt 502-Antworten durch eine eigene Textseite
    else res.end();
  }
});

// Der Cloudflare-Tunnel benutzt offene Verbindungen bis zu 90 s lang weiter. Schließt Node sie früher (Standard: 5 s), trifft
// eine Anfrage manchmal genau auf den Moment des Schließens und kommt nie an (502, z. B. beim Speichern).
server.keepAliveTimeout = 120_000;
server.headersTimeout = 125_000;

// ---------------------------------------------------------------- Live-Daten

/** Ein austauschbares Abo: start() ersetzt das vorherige, auch wenn es noch startet. */
function slot() {
  let stop = null;
  let generation = 0;
  return {
    async stop() {
      generation++;
      const s = stop;
      stop = null;
      if (s) await s().catch(() => {});
    },
    async start(open) {
      await this.stop();
      const mine = generation;
      const isCurrent = () => mine === generation;
      const s = await open(isCurrent);
      if (!isCurrent()) await s().catch(() => {});
      else stop = s;
    },
  };
}

// Nachrichten des Browsers sind klein (höchstens 300 Kürzel); größere sind kein Browser und werden abgewiesen
const WS_MAX_PAYLOAD = 64 * 1024;
// offene Live-Verbindungen je Adresse (bei IPv6 je /64-Netz); direkt am Server (Lasttest) ohne Grenze
const WS_PER_NET = Number(process.env.FV_WS_PER_IP) || 100;
// Abo-Wechsel (Kerzen, Kurse) je Verbindung: SUB_BURST sofort, danach einer je SUB_EVERY ms. Was dazwischen kommt,
// wird zusammengefasst (je Art zählt nur der neueste Wunsch) – schnelles Durchklicken bleibt flüssig, aber kein
// Fenster kann TradingView mit ständig neuen Abos überfluten (das träfe alle Nutzer).
const SUB_BURST = 20;
const SUB_EVERY = 500;
const SUB_KIND = new Map([['subscribe', 'bars'], ['unsubscribe', 'bars'], ['quotes', 'quotes'], ['xquotes', 'xquotes']]);

// Lebenszeichen: alle 30 s ein Ping, den der Browser von selbst beantwortet. Kommt 150 s lang gar nichts (Handy ohne Netz,
// Rechner aus), ist die Verbindung tot und wird geschlossen – sonst liefen ihre Abos und der Speicher weiter.
const WS_PING = 30_000;
const WS_DEAD = 150_000;
// Nimmt ein Gerät nichts mehr ab, stapeln sich die Kurse im Speicher: ab dieser Menge trennen (es verbindet sich neu)
const WS_BACKLOG = 4 * 1024 * 1024;
const WS_MESSAGES = 300; // so viele Nachrichten je 10 s sind normal nie nötig (der Browser schickt alle 25 s ein Ping)

const wss = new WebSocketServer({ noServer: true, maxPayload: WS_MAX_PAYLOAD });
setInterval(() => {
  const now = Date.now();
  for (const ws of wss.clients) {
    if (now - (ws.fvSeen || 0) > WS_DEAD) ws.terminate();
    else if (ws.readyState === ws.OPEN) ws.ping();
  }
}, WS_PING).unref();
const wsPerNet = new Map(); // Netz -> Zahl offener Verbindungen

/** Verbindungswunsch ablehnen (vor dem WebSocket-Handshake). */
function rejectUpgrade(socket, status, text) {
  if (socket.writable) socket.end(`HTTP/1.1 ${status} ${text}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
  else socket.destroy();
}

server.on('upgrade', async (req, socket, head) => {
  socket.on('error', () => {}); // abgerissene Verbindung: kein Absturz
  try {
    const host = goodHost(req.headers.host);
    if (!host) return rejectUpgrade(socket, 421, 'Misdirected Request');
    let pathname;
    try {
      pathname = new URL(req.url, `http://${host}`).pathname;
    } catch {
      return rejectUpgrade(socket, 400, 'Bad Request');
    }
    if (pathname !== '/ws') return rejectUpgrade(socket, 404, 'Not Found');
    // nur von der eigenen Seite: eine fremde Seite könnte sonst mit dem Cookie des Besuchers Live-Daten abrufen
    if (req.headers.origin && !sameOrigin(req.headers.origin, host)) return rejectUpgrade(socket, 403, 'Forbidden');
    await accountsReady;
    const s = sessionOf(req);
    if (!s) return rejectUpgrade(socket, 401, 'Unauthorized');
    const local = isLocalReq(req);
    const net = netOf(ipOf(req));
    if (!local && (wsPerNet.get(net) || 0) >= WS_PER_NET) return rejectUpgrade(socket, 429, 'Too Many Requests');
    wss.handleUpgrade(req, socket, head, (ws) => {
      ws.fvSid = s.sid;
      if (!local) {
        wsPerNet.set(net, (wsPerNet.get(net) || 0) + 1);
        ws.once('close', () => {
          const n = (wsPerNet.get(net) || 1) - 1;
          if (n > 0) wsPerNet.set(net, n);
          else wsPerNet.delete(net);
        });
      }
      wss.emit('connection', ws, req);
    });
  } catch {
    rejectUpgrade(socket, 503, 'Service Unavailable');
  }
});

// Abgemeldet, Passwort geändert, Konto gelöscht: Live-Verbindungen dieser Sitzungen schließen
onRevoke(() => {
  for (const ws of wss.clients) if (!sessionAlive(ws.fvSid)) ws.close(4001, 'Abgemeldet');
});

// Fehler, nach denen ein Live-Abo von selbst neu gestartet wird (Verbindung weg, Token abgelaufen …)
const RETRY_CODES = new Set(['DISCONNECTED', 'CONNECTION_ERROR', 'TIMEOUT', 'AUTH_ERROR', 'PROTOCOL_ERROR']);
const retryDelay = (n) => Math.min(60_000, 3000 * 2 ** n);

wss.on('connection', (ws) => {
  // kaputte Rahmen, zu große Nachricht, abgerissene Verbindung: ws schließt die Verbindung selbst – nur nicht abstürzen
  ws.on('error', () => {});
  ws.fvSeen = Date.now(); // letztes Lebenszeichen (siehe WS_DEAD)
  ws.on('pong', () => { ws.fvSeen = Date.now(); });
  const bars = slot();
  const quotes = slot();
  const xquotes = slot(); // zweites Kurs-Abo neben der Watchlist (Heatmap), eigene Nachrichten „xquote“
  const send = (msg) => {
    if (ws.readyState !== ws.OPEN) return;
    if (ws.bufferedAmount > WS_BACKLOG) return ws.terminate();
    ws.send(JSON.stringify(msg));
  };
  let openBars = null; // aktuelles Kerzen-Abo (zum Neustarten)
  let openQuotes = null; // aktuelles Kurs-Abo
  let openXQuotes = null;
  const retry = (cur, again, e, n) => {
    if (!cur() || ws.readyState !== ws.OPEN || !RETRY_CODES.has(e?.code)) return false;
    setTimeout(() => cur() && again(n + 1), retryDelay(n));
    return true;
  };
  // Neuer TradingView-Token: laufende Abos mit dem frischen Token neu öffnen
  const offRenew = source.onRenew(() => {
    openBars?.(0);
    openQuotes?.(0);
    openXQuotes?.(0);
  });

  async function handle(msg) {
    if (msg.type === 'subscribe') {
      const session = msg.session || 'regular';
      const bad = checkQuery(msg.symbol, msg.tf, session);
      if (bad) return send({ type: 'error', error: bad });
      const { symbol, tf } = msg;
      const adjustment = adjustArg(msg.adjust);
      openBars = async (n = 0) => {
        let current = () => false;
        try {
          await bars.start((cur) => {
            current = cur;
            return source.watch(
              { symbol, timeframe: tf, session: sessionArg(session), adjustment },
              (b) => cur() && send({ type: 'bars', symbol, tf, session, bars: b }),
              (e) => cur() && !retry(cur, openBars, e, n) && send({ type: 'error', ...errorBody(e) }),
            );
          });
        } catch (e) {
          if (!retry(current, openBars, e, n)) send({ type: 'error', ...errorBody(e) });
        }
      };
      await openBars();
    } else if (msg.type === 'unsubscribe') {
      openBars = null;
      await bars.stop();
    } else if (msg.type === 'xquotes') {
      const symbols = Array.isArray(msg.symbols) ? [...new Set(msg.symbols.filter((s) => typeof s === 'string' && SYMBOL_RE.test(s)))].slice(0, MAX_XQUOTES) : [];
      if (!symbols.length) {
        openXQuotes = null;
        return xquotes.stop();
      }
      openXQuotes = async (n = 0) => {
        let current = () => false;
        try {
          await xquotes.start((cur) => {
            current = cur;
            return source.watchQuoteList(
              symbols,
              (symbol, data) => cur() && send({ type: 'xquote', symbol, data }),
              (e) => cur() && !retry(cur, openXQuotes, e, n) && send({ type: 'quoteError', ...errorBody(e) }),
            );
          });
        } catch (e) {
          if (!retry(current, openXQuotes, e, n)) send({ type: 'quoteError', ...errorBody(e) });
        }
      };
      await openXQuotes();
    } else if (msg.type === 'quotes') {
      const symbols = Array.isArray(msg.symbols) ? [...new Set(msg.symbols.filter((s) => typeof s === 'string' && SYMBOL_RE.test(s)))].slice(0, MAX_QUOTES) : [];
      if (!symbols.length) {
        openQuotes = null;
        return quotes.stop();
      }
      openQuotes = async (n = 0) => {
        let current = () => false;
        try {
          await quotes.start((cur) => {
            current = cur;
            return source.watchQuoteList(
              symbols,
              (symbol, data) => cur() && send({ type: 'quote', symbol, data }),
              (e) => cur() && !retry(cur, openQuotes, e, n) && send({ type: 'quoteError', ...errorBody(e) }),
            );
          });
        } catch (e) {
          if (!retry(current, openQuotes, e, n)) send({ type: 'quoteError', ...errorBody(e) });
        }
      };
      await openQuotes();
    }
  }
  const run = (msg) => handle(msg).catch((e) => {
    console.error('[ws]', brief(e));
    send({ type: 'error', ...errorBody(e) });
  });

  // Bremse für Abo-Wechsel (siehe SUB_BURST)
  let tokens = SUB_BURST, refilled = Date.now(), drainTimer = null;
  const waiting = new Map(); // Art -> neueste noch nicht ausgeführte Nachricht
  const take = () => {
    const now = Date.now();
    tokens = Math.min(SUB_BURST, tokens + (now - refilled) / SUB_EVERY);
    refilled = now;
    if (tokens < 1) return false;
    tokens--;
    return true;
  };
  const drain = () => {
    drainTimer = null;
    for (const [kind, msg] of waiting) {
      if (!take()) break;
      waiting.delete(kind);
      run(msg);
    }
    if (waiting.size) drainTimer = setTimeout(drain, SUB_EVERY);
  };

  let msgs = 0, msgsSince = Date.now(); // Nachrichten im laufenden 10-Sekunden-Fenster
  /** Zählt mit und trennt bei Überflutung. */
  const flooded = () => {
    const now = Date.now();
    ws.fvSeen = now;
    if (now - msgsSince > 10_000) (msgs = 0), (msgsSince = now);
    if (++msgs <= WS_MESSAGES) return false;
    ws.terminate();
    return true;
  };
  ws.on('ping', flooded);
  ws.on('message', (raw, isBinary) => {
    if (flooded() || isBinary) return;
    let msg;
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }
    if (!msg || typeof msg !== 'object') return;
    // Sitzung inzwischen beendet (abgemeldet, Passwort geändert …): Verbindung schließen
    if (!sessionAlive(ws.fvSid)) return ws.close(4001, 'Abgemeldet');

    // Lebenszeichen des Browsers: so erkennt er eine tote Verbindung (und der Tunnel bleibt offen)
    if (msg.type === 'ping') return send({ type: 'pong' });

    const kind = SUB_KIND.get(msg.type);
    if (!kind) return;
    if (!waiting.has(kind) && take()) return run(msg);
    waiting.set(kind, msg); // gebremst: später, und nur der neueste Wunsch dieser Art
    drainTimer ??= setTimeout(drain, SUB_EVERY);
  });

  ws.on('close', () => {
    clearTimeout(drainTimer);
    waiting.clear();
    offRenew();
    openBars = openQuotes = openXQuotes = null;
    bars.stop();
    quotes.stop();
    xquotes.stop();
  });
});

// exe schon gestartet (Port belegt): nur ein weiteres App-Fenster öffnen und gehen
server.on('error', (e) => {
  if (e.code === 'EADDRINUSE' && process.env.FV_OPEN_BROWSER) {
    openAppWindow(`http://localhost:${PORT}`);
    setTimeout(() => process.exit(0), 2000);
  } else {
    console.error(e);
    process.exit(1);
  }
});

server.listen(PORT, HOST, () => {
  console.log(`bxai.one läuft: http://localhost:${PORT}`);
  // Als exe gestartet: als App-Fenster öffnen; ist kein Fenster mehr offen, beendet sich der Server selbst
  if (process.env.FV_OPEN_BROWSER) {
    openAppWindow(`http://localhost:${PORT}`);
    exitWhenUnused(wss);
  }
  bundler.warm(); // Skripte gleich bündeln, die erste Seite muss dann nicht warten
  startCollector(); // Optionsdaten aller Watchlists sammeln (ein Sammler für alle Konten)
  startCandleCollector(); // Kerzen aller Zeiteinheiten der Watchlist-Symbole speichern (candle_data/)
  accountsReady.then(() => startAlerts(ROOT)).catch((e) => console.warn('Kursalarme:', e.message)); // Kursalarme prüfen (alerts.js)
  // tägliche Sicherung von Konten, Programm und Optionsdaten (backup.js)
  startBackup({
    root: ROOT,
    accDir: process.env.FV_USERDATA || path.join(ROOT, '..', 'acc_data'),
    optDir: process.env.FV_OPTDATA || path.join(ROOT, '..', 'opt_data'),
    candleDir: process.env.FV_CANDLEDATA || path.join(ROOT, '..', 'candle_data'),
  });
  // Engine schon beim Start bauen, damit die erste Analyse nicht warten muss
  engine.ensureBuilt().catch((e) => console.warn('Elliott-Engine:', e.message));
});
