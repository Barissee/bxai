// Admin-Panel: nur für Konten mit Rolle „admin“ (accounts.js, FV_ADMINS).
// Die Seite selbst gibt es nur unter /admin (Dateien in admin-ui/, nicht in public/): Wer nicht als
// Admin angemeldet ist, bekommt dort dasselbe „Nicht gefunden“ wie bei jeder unbekannten Adresse.
// Schreibende Anfragen brauchen den Kopf X-FV: 1 wie alle Konto-Anfragen (Schutz gegen fremde Seiten).
//
//   GET    /api/admin/users                              <- { users: […], me }
//   POST   /api/admin/users              { name, password, admin? }
//   DELETE /api/admin/users/<name>                       (eigenes Konto nicht)
//   POST   /api/admin/users/<name>/password { password } (meldet das Konto überall ab)
//   POST   /api/admin/users/<name>/role     { admin }
//   POST   /api/admin/users/<name>/logout                (alle Sitzungen beenden)
//   GET    /api/admin/status                             <- Server, TradingView, Engine, Konten, letzte Meldungen
//   POST   /api/admin/engine/rebuild
//   GET    /api/admin/collector                          <- Stand, Einstellungen, Ticker
//   POST   /api/admin/collector/run
//   POST   /api/admin/collector/settings { addExtra | removeExtra | block | unblock }
//   POST   /api/admin/collector/cleanup  { keepDays, ticker? }
//   GET    /api/admin/caches
//   POST   /api/admin/caches/clear       { cache: "logos" | "elliott" }
//
// Jede ändernde Aktion steht im Server-Log mit „[admin] <name>: …“.
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { recentLog } from './log.js';
import * as engine from './engine.js';
import * as source from './datasource/tradingview.js';
import {
  accountsReady, sessionOf, isAdmin, adminUsers, adminCreateUser, adminDeleteUser, adminSetPassword, adminSetRole, adminEndSessions, accountStats,
} from './accounts.js';
import { collectorStatus, collectorSettings, updateCollectorSettings, runNow, tickerDetails, deleteOldDays } from './optcollector.js';
import { candleStatus, candleDetails, runCandlesNow } from './candlecollector.js';

const STARTED = Date.now();
const MAX_BODY = 64 * 1024;

/** Seite /admin und ihr Skript – nur für angemeldete Admins; sonst false (→ normales 404). */
async function servePage(req, res, p, root) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return false;
  await accountsReady();
  const s = sessionOf(req);
  if (!s || !isAdmin(s.user)) return false;
  const js = p.endsWith('.js');
  const data = await fs.readFile(path.join(root, 'admin-ui', js ? 'app.js' : 'index.html'));
  res.writeHead(200, {
    'Content-Type': js ? 'text/javascript; charset=utf-8' : 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Robots-Tag': 'noindex',
  });
  res.end(req.method === 'HEAD' ? undefined : data);
  return true;
}

function send(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}
const fail = (status, error, code = 'ERROR') => Object.assign(new Error(error), { status, code });

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) {
        reject(fail(413, 'Zu groß', 'TOO_BIG'));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => {
      try {
        const v = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {};
        resolve(v && typeof v === 'object' ? v : {});
      } catch {
        reject(fail(400, 'Ungültige Daten'));
      }
    });
    req.on('error', reject);
  });
}

/** Größe und Anzahl der Dateien eines Ordners (ohne Unterordner). */
async function dirSize(dir) {
  let bytes = 0, files = 0;
  for (const f of await fs.readdir(dir).catch(() => [])) {
    const st = await fs.stat(path.join(dir, f)).catch(() => null);
    if (st?.isFile()) (bytes += st.size), files++;
  }
  return { bytes, files };
}

/**
 * Bearbeitet /api/admin/*; liefert false, wenn die Adresse nicht dazugehört.
 * ctx (aus server.js): { root, wss, elliott: { size(), clear(), active(), queued() }, secondsOk() }
 */
export async function handleAdmin(req, res, url, ctx) {
  const p = url.pathname;
  if (p === '/admin' || p === '/admin/' || p === '/admin/app.js') return servePage(req, res, p, ctx.root);
  if (!p.startsWith('/api/admin/')) return false;
  try {
    await accountsReady();
    if (req.method !== 'GET' && req.headers['x-fv'] !== '1') return send(res, 403, { error: 'Verboten' }), true;
    const s = sessionOf(req);
    if (!s) return send(res, 401, { error: 'Nicht angemeldet', code: 'AUTH' }), true;
    if (!isAdmin(s.user)) return send(res, 403, { error: 'Nur für Admins', code: 'FORBIDDEN' }), true;
    const me = s.user;
    const log = (text) => console.log(`[admin] ${me}: ${text}`);
    const post = req.method === 'POST';

    // ------------------------------------------------ Benutzer
    if (p === '/api/admin/users' && req.method === 'GET') return send(res, 200, { users: await adminUsers(), me }), true;
    if (p === '/api/admin/users' && post) {
      const b = await readBody(req);
      const name = await adminCreateUser(b.name, b.password, !!b.admin);
      log(`Konto „${name}“ angelegt${b.admin ? ' (Admin)' : ''}`);
      return send(res, 200, { ok: true }), true;
    }
    const m = /^\/api\/admin\/users\/([^/]+)(?:\/(password|role|logout))?$/.exec(p);
    if (m) {
      let name;
      try { name = decodeURIComponent(m[1]); } catch { throw fail(400, 'Ungültiger Name'); }
      if (!m[2] && req.method === 'DELETE') {
        log(`Konto „${await adminDeleteUser(me, name)}“ gelöscht`);
        return send(res, 200, { ok: true }), true;
      }
      if (m[2] === 'password' && post) {
        const b = await readBody(req);
        log(`Passwort von „${await adminSetPassword(me, s.sid, name, b.password)}“ zurückgesetzt`);
        return send(res, 200, { ok: true }), true;
      }
      if (m[2] === 'role' && post) {
        const admin = !!(await readBody(req)).admin;
        log(`„${await adminSetRole(me, name, admin)}“ ist ${admin ? 'jetzt' : 'nicht mehr'} Admin`);
        return send(res, 200, { ok: true }), true;
      }
      if (m[2] === 'logout' && post) {
        const ended = await adminEndSessions(me, s.sid, name);
        log(`${ended} Sitzung(en) von „${name}“ beendet`);
        return send(res, 200, { ok: true, ended }), true;
      }
    }

    // ------------------------------------------------ Server-Status
    if (p === '/api/admin/status' && req.method === 'GET') {
      const mem = process.memoryUsage();
      return send(res, 200, {
        server: {
          started: STARTED, uptime: Date.now() - STARTED, node: process.version, pid: process.pid,
          platform: `${os.type()} ${os.release()}`, host: os.hostname(), cpus: os.cpus().length,
          rss: mem.rss, heap: mem.heapUsed, sysFree: os.freemem(), sysTotal: os.totalmem(),
          websockets: ctx.wss.clients.size,
        },
        tradingview: { ...source.accountStatus(), seconds: ctx.secondsOk() },
        engine: { ...(await engine.engineStatus()), active: ctx.elliott.active(), queued: ctx.elliott.queued() },
        accounts: accountStats(),
        alerts: ctx.alerts?.() ?? null,
        backup: ctx.backup?.() ?? null,
        log: recentLog(),
      }), true;
    }
    if (p === '/api/admin/engine/rebuild' && post) {
      log('Elliott-Engine wird neu gebaut');
      const t0 = Date.now();
      await engine.rebuild();
      ctx.elliott.clear(); // alte Ergebnisse stammen von der alten Engine
      return send(res, 200, { ok: true, ms: Date.now() - t0 }), true;
    }

    // ------------------------------------------------ Options-Sammler
    if (p === '/api/admin/collector' && req.method === 'GET') {
      const st = await collectorStatus();
      delete st.tickers; // steht ausführlicher in tickers unten
      return send(res, 200, { status: st, settings: await collectorSettings(), tickers: await tickerDetails() }), true;
    }
    if (p === '/api/admin/collector/run' && post) {
      runNow();
      log('Options-Sammler von Hand gestartet');
      return send(res, 200, { ok: true }), true;
    }
    if (p === '/api/admin/collector/settings' && post) {
      const b = await readBody(req);
      const ch = {};
      for (const k of ['addExtra', 'removeExtra', 'block', 'unblock']) if (b[k]) ch[k] = String(b[k]);
      if (!Object.keys(ch).length) throw fail(400, 'Keine Änderung');
      const settings = await updateCollectorSettings(ch);
      log(`Options-Sammler: ${Object.entries(ch).map(([k, v]) => `${k} ${v}`).join(', ')}`);
      return send(res, 200, { ok: true, settings }), true;
    }
    if (p === '/api/admin/collector/cleanup' && post) {
      const b = await readBody(req);
      const keep = Number(b.keepDays);
      if (!(keep >= 1 && keep <= 3650)) throw fail(400, 'Tage: 1 bis 3650');
      const r = await deleteOldDays(keep, b.ticker || null);
      log(`Optionsdaten vor ${r.before} gelöscht${b.ticker ? ` (${b.ticker})` : ''}: ${r.files} Dateien`);
      return send(res, 200, { ok: true, ...r }), true;
    }

    // ------------------------------------------------ Caches
    const logoDir = path.join(ctx.root, '.logo-cache');
    // ------------------------------------------------ Kerzen-Sammler
    if (p === '/api/admin/candles' && req.method === 'GET') {
      const st = await candleStatus();
      delete st.symbols; // steht ausführlicher in symbols unten
      return send(res, 200, { status: st, symbols: await candleDetails() }), true;
    }
    if (p === '/api/admin/candles/run' && post) {
      if (!runCandlesNow()) throw fail(409, 'Der Kerzen-Sammler läuft gerade oder ist abgeschaltet');
      log('Kerzen-Sammler von Hand gestartet');
      return send(res, 200, { ok: true }), true;
    }

    if (p === '/api/admin/caches' && req.method === 'GET') {
      return send(res, 200, {
        logos: await dirSize(logoDir),
        elliott: { entries: ctx.elliott.size() },
        ivHistory: await dirSize(path.join(ctx.root, '.options-cache')),
      }), true;
    }
    if (p === '/api/admin/caches/clear' && post) {
      const { cache } = await readBody(req);
      if (cache === 'logos') {
        const before = await dirSize(logoDir);
        for (const f of await fs.readdir(logoDir).catch(() => [])) if (f.endsWith('.svg')) await fs.rm(path.join(logoDir, f), { force: true });
        log(`Logo-Cache geleert (${before.files} Dateien)`);
        return send(res, 200, { ok: true, files: before.files }), true;
      }
      if (cache === 'elliott') {
        const n = ctx.elliott.size();
        ctx.elliott.clear();
        log(`Elliott-Ergebnisse im Speicher geleert (${n})`);
        return send(res, 200, { ok: true, entries: n }), true;
      }
      throw fail(400, 'Unbekannter Cache');
    }

    send(res, 404, { error: 'Unbekannter Pfad' });
  } catch (e) {
    if (res.headersSent) return res.destroy(), true;
    if (e?.status) return send(res, e.status, { error: e.message, code: e.code || 'ERROR' }), true;
    if (e?.expected) return send(res, 422, { error: e.message, code: 'ERROR' }), true;
    console.error(`[${p}]`, e?.message || e);
    send(res, 500, { error: e?.message?.slice(0, 300) || 'Serverfehler', code: 'ERROR' });
  }
  return true;
}
