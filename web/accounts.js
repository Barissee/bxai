// Konten: Registrierung/Anmeldung mit Benutzername + Passwort und eigene, getrennte Daten je Konto
// (Watchlists, Zeichnungen, Einstellungen …). Alles liegt als JSON in acc_data/ neben dem web-Ordner
// (also außerhalb von web/: beim Kopieren einer neuen Version werden die Konten nicht überschrieben).
//
//   POST /api/auth/register  { name, password, data? }  <- { user }   (data: bisherige Daten des Geräts)
//   POST /api/auth/login     { name, password }         <- { user }
//   POST /api/auth/logout                                <- { ok }
//   POST /api/auth/logout-others                         <- { ok, ended }  (alle anderen Sitzungen beenden)
//   POST /api/auth/password  { old, password }           <- { ok }   (beendet auch alle anderen Sitzungen)
//   POST /api/auth/delete    { password }                <- { ok }   (Konto mit allen Daten endgültig löschen)
//   GET  /api/auth/me                                    <- { user, admin? } | 401
//   Passkeys (Face ID / Touch ID / Windows Hello, passkeys.js prüft die Daten des Geräts):
//   POST /api/auth/passkey/options                       <- Optionen zum Anmelden (ohne Konto)
//   POST /api/auth/passkey/login   { credential }        <- { user, admin? }
//   POST /api/auth/passkey/register-options { password } <- Optionen zum Einrichten (angemeldet, Passwort nötig)
//   POST /api/auth/passkey/register { credential, name } <- { ok, passkeys }
//   GET  /api/auth/passkeys                              <- { passkeys: [{ id, name, created, used }] }
//   POST /api/auth/passkey/delete  { id }                <- { ok, passkeys }
//   Admin-Funktionen (adminUsers, adminCreateUser …) nutzt admin.js für /api/admin/*.
//   Rolle „admin“: in users.json (role), beim Start für FV_ADMINS gesetzt (Standard: niemand).
//   GET  /api/userdata                                   <- { data: { key: value } }
//   PUT  /api/userdata       { changes: { key: value }, ids?: { key: Kennung der Änderung } }
//                            (Kopfzeile X-FV-Client: Kennung des Fensters; jede Änderungs-Kennung wird nur
//                            einmal übernommen – doppelt gesendete Änderungen überschreiben nichts Neueres)
//   GET  /api/userdata/events?cid=…   Live-Kanal (Server-Sent Events): Änderungen aus anderen Fenstern/Geräten
//                                      <- data: { changes: { key: value } }
//                                      <- event: logout   (Sitzung wurde beendet: neu anmelden)
//   GET|PUT|DELETE /api/userdata/wallpaper   eigenes Foto/Video als Chart-Hintergrund (eine Datei je Konto;
//                                      PUT: rohe Datei, Content-Type image/* oder video/*, X-FV-Name: Dateiname)
//                                      PUT <- { id, type, name, size }
//
// Passwörter: scrypt mit Salz. Sitzung: zufälliges Token im HttpOnly-Cookie (1 Jahr gültig); auf dem Server
// liegt nur dessen SHA-256-Wert (wer sessions.json liest, kann sich damit nicht anmelden).
// Fehlversuche werden vor der langsamen Passwortprüfung gezählt (je Adresse und je Benutzername).
// Dateien werden atomar geschrieben (Hilfsdatei auf die Platte zwingen, dann umbenennen); users.json hat
// zusätzlich eine Sicherung users.json.bak. Ist eine Datei unlesbar, wird sie nie still durch eine leere ersetzt.
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import { createWriteStream } from 'node:fs';
import path from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';
import * as passkeys from './passkeys.js';
import { createRate } from './limits.js';

const scrypt = promisify(crypto.scrypt);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const COOKIE = 'fv_sid';
const SESSION_MS = 365 * 24 * 3600 * 1000;
const NAME_RE = /^[A-Za-z0-9_.-]{3,32}$/;
// Gerätenamen unter Windows (als Dateiname unbrauchbar) und „….ids“: „max.ids“ hieße wie die Hilfsdatei von „max“ (appliedFile)
const RESERVED_RE = /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)|\.ids$/i;
const KEY_RE = /^[A-Za-z0-9_.:!&\-/]{1,160}$/;
const SYMBOL_RE = /^[A-Za-z0-9_.!:\-/&]{1,64}$/; // wie in server.js
const TOKEN_RE = /^[0-9a-f]{64}$/;
const MAX_BODY = 8 * 1024 * 1024; // je Anfrage
const SMALL_BODY = 64 * 1024; // Anmelden, Passwort, Passkeys: mehr braucht keine dieser Anfragen
const MAX_USER_BYTES = 15 * 1024 * 1024; // je Konto (jede Änderung schreibt alles neu; üblich sind 0,1–2 MB)
const MAX_MEDIA = 95 * 1024 * 1024; // Hintergrund-Datei (Cloudflare lässt höchstens 100 MB je Anfrage durch)
const MAX_MEDIA_ALL = 5 * 1024 ** 3; // alle Hintergrund-Dateien zusammen
const MIN_FREE = 5 * 1024 ** 3; // so viel muss auf der Platte frei bleiben (Konten, Kurse, Windows)
const MAX_BACKLOG = 16 * 1024 * 1024; // so viel darf ein Live-Kanal aufstauen, bevor er getrennt wird
const ID_RE = /^[A-Za-z0-9._-]{1,80}$/; // Kennung einer Änderung (boot.js: Fenster + laufende Nummer)
const APPLIED_MAX = 3000; // so viele zuletzt übernommene Änderungs-Kennungen je Konto merken
const REG_MAX = 3; // neue Konten je Adresse …
const REG_WINDOW = 3600_000; // … und Stunde
const REG_PER_DAY = Number(process.env.FV_REG_PER_DAY) || 200; // neue Konten insgesamt in 24 Stunden
const FAIL_MAX = 10; // falsche Passwörter je Adresse …
const FAIL_WINDOW = 10 * 60_000; // … in 10 Minuten
const FAIL_USER_MAX = 20; // falsche Passwörter je Benutzername (von allen Adressen zusammen) …
const FAIL_USER_WINDOW = 15 * 60_000; // … in 15 Minuten
const MAX_SESSIONS = 20; // Sitzungen je Konto (die ältesten fallen weg)
const MAX_EVENTS = 12; // offene Live-Kanäle je Konto
const HASH_PARALLEL = 2; // gleichzeitige Passwortprüfungen (je ein Hintergrund-Thread – die braucht Node auch für Dateien)
const HASH_QUEUE = 20; // so viele dürfen warten, sonst „ausgelastet“
const IDLE_MS = 30 * 60_000; // Daten eines Kontos so lange nach der letzten Nutzung im Speicher halten
const BUSY_CODES = new Set(['EPERM', 'EBUSY', 'EACCES']);

let DIR, USERS_FILE, SESS_FILE;
let loaded = false; // Konten erfolgreich geladen (vorher/sonst nichts aufräumen oder schreiben)
let users = Object.create(null); // nameLower -> { name, salt, hash, created }
let sessions = Object.create(null); // SHA-256(Token) -> { user: nameLower, exp }
const dataCache = new Map(); // nameLower -> { key: value }
const lastUse = new Map(); // nameLower -> Zeitpunkt (länger nicht genutzte Konten fallen aus dem Speicher)
const loading = new Map(); // Datei -> Promise (wird gerade gelesen)
const writeChain = new Map(); // Datei -> Promise (Schreibvorgänge je Datei nacheinander)
const writing = new Map(); // Datei -> Zahl laufender/wartender Vorgänge
const queued = new Map(); // Datei -> noch nicht begonnener Schreibvorgang (neuere Stände ersetzen ihn)
const listeners = new Map(); // nameLower -> Set<{ res, cid, sid }> (offene Live-Kanäle)
/** So viele Fenster hat ein Konto gerade offen. */
export const windowsOf = (user) => listeners.get(String(user).toLowerCase())?.size || 0;
const fails = new Map(); // Netz -> { n, until } (zu viele falsche Passwörter bremsen)
const userFails = new Map(); // nameLower -> { n, until }
const regs = new Map(); // Netz -> [Zeitpunkte der letzten Registrierungen]
let regAll = []; // Zeitpunkte aller Registrierungen der letzten 24 Stunden
const appliedIds = new Map(); // nameLower -> Map(Änderungs-Kennung -> Zeitpunkt)
const revokeHooks = new Set(); // server.js: Live-Verbindungen beendeter Sitzungen schließen
const dataHooks = new Set(); // alerts.js: geänderte Kontodaten (z. B. Kursalarme) mitbekommen
const resetHooks = new Set(); // connector.js: Passwort geändert oder Konto gelöscht -> Zugänge verbundener Programme beenden
const challenges = new Map(); // Passkey-Challenge -> { kind: 'reg'|'login', user, rpId, exp }
const CHALLENGE_MS = 5 * 60_000;
const CHALLENGE_MAX = 2000;
const CHALLENGE_PER_NET = 60; // offene Passkey-Anfragen je Adresse
const MAX_PASSKEYS = 10; // je Konto
const regRate = createRate({ burst: 20, perSec: 1 / 30 }); // Registrierungs-Versuche je Adresse (auch ungültige)
const dataRate = createRate({ burst: 120, perSec: 3 }); // Laden und Speichern der Kontodaten je Konto (die Seite bündelt auf < 1 je Sekunde)
const uploading = new Set(); // Konten, die gerade eine Hintergrund-Datei hochladen (eine zur Zeit)

// Regelmäßig aufräumen: abgelaufene Bremsen, länger nicht genutzte Kontodaten, abgelaufene Sitzungen
setInterval(() => {
  const now = Date.now();
  for (const [k, f] of fails) if (f.until < now) fails.delete(k);
  for (const [k, f] of userFails) if (f.until < now) userFails.delete(k);
  for (const [k, list] of regs) if (!list.some((t) => now - t < REG_WINDOW)) regs.delete(k);
  regAll = regAll.filter((t) => now - t < 24 * 3600_000);
  for (const [k, c] of challenges) if (c.exp < now) challenges.delete(k);
  if (!loaded) return;
  for (const [u, t] of lastUse) {
    // nicht, solange ein Fenster offen ist oder noch geschrieben wird
    if (now - t < IDLE_MS || listeners.has(u) || writing.has(dataFile(u)) || writing.has(appliedFile(u))) continue;
    dataCache.delete(u);
    appliedIds.delete(u);
    lastUse.delete(u);
  }
  if (pruneSessions()) saveSessions().catch((e) => console.warn('Konten: sessions.json nicht gespeichert:', e.message));
  closeDeadListeners();
}, 10 * 60_000).unref();

let ready = null;
/** Konten laden (einmal). Schlägt das fehl, nimmt der Server keine Anmeldungen an (Antwort 503), statt mit einer leeren Kontenliste weiterzumachen. */
export function initAccounts(root) {
  if (!ready) {
    ready = init(root);
    ready.catch((e) => console.error('Konten: ' + (e.detail || e.message)));
  }
  return ready;
}

/**
 * Früher lagen die Konten in web/.userdata. Gibt es acc_data noch nicht, wird der alte Ordner einmalig
 * dorthin kopiert und danach in .userdata-migriert umbenannt (bleibt als Sicherung, wird nie gelöscht).
 */
async function migrateOld(oldDir, newDir) {
  const exists = (p) => fs.access(p).then(() => true, () => false);
  if (await exists(newDir) || !(await exists(oldDir))) return;
  await fs.cp(oldDir, newDir, { recursive: true, errorOnExist: true, force: false });
  await fs.rename(oldDir, oldDir + '-migriert').catch((e) => console.warn(`Konten: ${oldDir} konnte nicht umbenannt werden (${e.message}) – Daten liegen jetzt in ${newDir}`));
  console.log(`Konten: von ${oldDir} nach ${newDir} übernommen`);
}

async function init(root) {
  // FV_USERDATA: eigener Ordner (z. B. für Tests)
  DIR = process.env.FV_USERDATA || path.join(root, '..', 'acc_data');
  if (!process.env.FV_USERDATA) await migrateOld(path.join(root, '.userdata'), DIR);
  USERS_FILE = path.join(DIR, 'users.json');
  SESS_FILE = path.join(DIR, 'sessions.json');
  await fs.mkdir(path.join(DIR, 'data'), { recursive: true });
  await fs.mkdir(path.join(DIR, 'media'), { recursive: true });
  await dropLeftovers();
  users = Object.assign(Object.create(null), await loadUsers());
  // Admins: FV_ADMINS (Komma-Liste, Standard: niemand) bekommen beim Start die Rolle „admin“;
  // weitere vergibt das Admin-Panel. Entzogen wird dabei nichts.
  let roleChanged = false;
  for (const a of String(process.env.FV_ADMINS ?? '').toLowerCase().split(',').map((s) => s.trim()).filter(Boolean)) {
    if (Object.hasOwn(users, a) && users[a].role !== 'admin') (users[a].role = 'admin'), (roleChanged = true);
  }
  if (roleChanged) await saveUsers();

  // Sitzungen: kaputt oder unlesbar -> beiseitelegen, alle melden sich neu an (es gehen keine Daten verloren)
  let raw = null;
  try {
    raw = await readJson(SESS_FILE, null);
  } catch {
    const aside = `${SESS_FILE}.kaputt-${Date.now()}`;
    await fs.rename(SESS_FILE, aside).catch(() => {});
    console.warn(`Konten: sessions.json unlesbar – beiseitegelegt (${path.basename(aside)}), alle müssen sich neu anmelden`);
  }
  sessions = Object.create(null);
  let changed = false;
  if (raw?.v === 2 && raw.s && typeof raw.s === 'object') Object.assign(sessions, raw.s);
  else if (raw && typeof raw === 'object') {
    // ältere Fassung: Token im Klartext -> ab jetzt nur noch den SHA-256-Wert speichern (Anmeldungen bleiben gültig)
    for (const [token, s] of Object.entries(raw)) sessions[sidOf(token)] = s;
    changed = Object.keys(raw).length > 0;
  }
  loaded = true;
  if (pruneSessions() || changed) await saveSessions().catch((e) => console.warn('Konten: sessions.json nicht gespeichert:', e.message));
}

/**
 * Halbfertige Hilfsdateien (tmpName) entfernen, die ein Absturz oder Stromausfall übrig gelassen hat. Nur ältere:
 * eine frische könnte ein zweiter, versehentlich gestarteter Server gerade schreiben.
 */
async function dropLeftovers() {
  for (const d of [DIR, path.join(DIR, 'data'), path.join(DIR, 'media')]) {
    for (const n of await fs.readdir(d).catch(() => [])) {
      if (!/\.\d+\.[0-9a-f]{8}\.tmp$/.test(n)) continue;
      const f = path.join(d, n);
      const st = await fs.stat(f).catch(() => null);
      if (st && Date.now() - st.mtimeMs > 30 * 60_000) await fs.rm(f, { force: true }).catch(() => {});
    }
  }
}

/**
 * users.json lesen; ist sie beschädigt oder fehlt sie, die Sicherung users.json.bak. Sind beide unlesbar: Fehler
 * (der Server nimmt dann keine Anmeldungen an, statt mit leerer Kontenliste weiterzumachen und sie zu überschreiben).
 */
async function loadUsers() {
  let failed = null;
  for (const file of [USERS_FILE, USERS_FILE + '.bak']) {
    try {
      const u = await readJson(file, null);
      if (u === null) continue; // gibt es nicht
      if (typeof u !== 'object' || Array.isArray(u)) throw unreadable(file, new Error('unerwartetes Format'));
      if (file !== USERS_FILE) console.warn(`Konten: users.json fehlt oder ist beschädigt – Sicherung ${path.basename(file)} geladen`);
      return u;
    } catch (e) {
      failed = e;
    }
  }
  const refuse = (detail) => Object.assign(new Error('Konten sind gerade nicht verfügbar – bitte später noch einmal versuchen'), { status: 503, code: 'SERVER', detail });
  if (failed) throw refuse('users.json und users.json.bak sind unlesbar – keine Anmeldungen, bis eine der Dateien repariert ist');
  // keine Kontenliste, aber Kontodaten da: eher ein Kopierfehler als eine neue Installation – nicht leer weitermachen
  const names = await fs.readdir(path.join(DIR, 'data')).catch(() => []);
  if (names.some((n) => n.endsWith('.json'))) throw refuse(`users.json fehlt, aber ${path.join(DIR, 'data')} enthält Kontodaten – keine Anmeldungen, bis users.json (oder users.json.bak) wieder da ist`);
  return {}; // neu: noch keine Konten
}

// ---------------------------------------------------------------- Dateien
const reported = new Set(); // Dateien, deren Lesefehler schon im Log steht
/** Unlesbare Datei: einmal ins Log, nach außen nur „gerade nicht lesbar“ (503). */
function unreadable(file, e) {
  if (!reported.has(file)) {
    reported.add(file);
    console.error(`Konten: ${file} nicht lesbar – ${e.message}`);
  }
  return Object.assign(new Error('Daten des Kontos sind gerade nicht lesbar – bitte später noch einmal versuchen'), { status: 503, code: 'SERVER' });
}

/** JSON lesen. Nur eine fehlende Datei ergibt `fallback`; kaputt oder unlesbar ist ein Fehler (nie still leer). */
async function readJson(file, fallback) {
  let text;
  try {
    text = await fs.readFile(file, 'utf8');
  } catch (e) {
    if (e.code === 'ENOENT') return fallback;
    throw unreadable(file, e);
  }
  try {
    const v = JSON.parse(text);
    reported.delete(file);
    return v;
  } catch (e) {
    throw unreadable(file, e);
  }
}

/** Unter Windows hält ein Virenscanner/Indexer eine Datei manchmal kurz fest: dann kurz warten und nochmal. */
async function retryBusy(fn) {
  for (let i = 0; ; i++) {
    try {
      return await fn();
    } catch (e) {
      if (i >= 7 || !BUSY_CODES.has(e?.code)) throw e;
      await sleep(30 * 2 ** i); // zusammen knapp 4 s
    }
  }
}

const tmpName = (file) => `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;

/** Datei atomar ersetzen: Hilfsdatei schreiben, auf die Platte zwingen (fsync), dann umbenennen. */
async function writeFileAtomic(file, data) {
  const tmp = tmpName(file);
  try {
    const fh = await fs.open(tmp, 'w');
    try {
      await fh.writeFile(data);
      await fh.sync();
    } finally {
      await fh.close();
    }
    await retryBusy(() => fs.rename(tmp, file));
  } catch (e) {
    await fs.rm(tmp, { force: true }).catch(() => {});
    throw e;
  }
}

/** Vorgänge an einer Datei nacheinander ausführen (Schreiben, Ersetzen, Löschen). */
function serial(file, fn) {
  const prev = writeChain.get(file) || Promise.resolve();
  writing.set(file, (writing.get(file) || 0) + 1);
  const next = prev.catch(() => {}).then(fn).finally(() => {
    const n = writing.get(file) - 1;
    if (n > 0) writing.set(file, n);
    else writing.delete(file);
    if (writeChain.get(file) === next) writeChain.delete(file);
  });
  writeChain.set(file, next);
  return next;
}

/** JSON atomar schreiben. Wartet schon ein Schreibvorgang dieser Datei, übernimmt er einfach den neueren Stand. */
function writeJson(file, value, json = null) {
  const q = queued.get(file);
  if (q) {
    Object.assign(q, { value, json });
    return q.promise;
  }
  const entry = { value, json };
  entry.promise = serial(file, () => {
    queued.delete(file);
    return writeFileAtomic(file, entry.json ?? JSON.stringify(entry.value));
  });
  queued.set(file, entry);
  return entry.promise;
}

/** Kontenliste speichern, danach die Sicherung users.json.bak (beide aus dem geprüften Stand im Speicher). */
function saveUsers() {
  return serial(USERS_FILE, async () => {
    const json = JSON.stringify(users);
    await writeFileAtomic(USERS_FILE, json);
    await writeFileAtomic(USERS_FILE + '.bak', json).catch((e) => console.warn('Konten: users.json.bak nicht geschrieben:', e.message));
  });
}
const saveSessions = () => writeJson(SESS_FILE, { v: 2, s: sessions });

const dataFile = (u) => path.join(DIR, 'data', u + '.json');
const appliedFile = (u) => path.join(DIR, 'data', u + '.ids.json');
const mediaFile = (u) => path.join(DIR, 'media', u + '.wallpaper');
const mediaMeta = (u) => path.join(DIR, 'media', u + '.wallpaper.json');

/** Datei einmal lesen, auch wenn mehrere Anfragen gleichzeitig danach fragen. */
function readOnce(file, fallback) {
  let p = loading.get(file);
  if (!p) {
    p = readJson(file, fallback).finally(() => loading.delete(file));
    loading.set(file, p);
  }
  return p;
}

async function loadData(u) {
  lastUse.set(u, Date.now());
  if (dataCache.has(u)) return dataCache.get(u);
  const d = await readOnce(dataFile(u), {});
  // gleichzeitig von einer anderen Anfrage geladen (und evtl. schon geändert): deren Stand gilt
  if (!dataCache.has(u)) dataCache.set(u, d);
  return dataCache.get(u);
}

async function loadApplied(u) {
  if (appliedIds.has(u)) return appliedIds.get(u);
  const d = await readOnce(appliedFile(u), {});
  if (!appliedIds.has(u)) appliedIds.set(u, new Map(Object.entries(d)));
  return appliedIds.get(u);
}

// ---------------------------------------------------------------- Hintergrund-Datei
/** Hochgeladene Datei direkt in eine Hilfsdatei schreiben (nicht im Speicher sammeln), höchstens `max` Bytes. */
async function receiveFile(req, file, max) {
  let size = 0;
  const limit = new Transform({
    transform(chunk, enc, cb) {
      size += chunk.length;
      if (size > max) cb(Object.assign(new Error('Datei zu groß (höchstens 95 MB)'), { status: 413, code: 'TOO_BIG' }));
      else cb(null, chunk);
    },
  });
  try {
    await pipeline(req, limit, createWriteStream(file));
  } catch (e) {
    await retryBusy(() => fs.rm(file, { force: true })).catch(() => {});
    throw e;
  }
  return size;
}

/** Passen `bytes` noch auf die Platte (genug frei, Grenze für alle Hintergrund-Dateien zusammen)? */
async function roomFor(bytes) {
  const dir = path.join(DIR, 'media');
  const free = await fs.statfs(dir).then((s) => s.bavail * s.bsize, () => Infinity);
  if (free - bytes < MIN_FREE) return false;
  let used = 0;
  for (const n of await fs.readdir(dir).catch(() => [])) used += await fs.stat(path.join(dir, n)).then((st) => st.size, () => 0);
  return used + bytes <= MAX_MEDIA_ALL;
}

/** Hintergrund-Datei des Kontos: lesen, ersetzen, löschen. */
async function handleWallpaper(req, res, u) {
  if (req.method === 'GET') {
    const meta = await readJson(mediaMeta(u), null);
    if (!meta) return send(res, 404, { error: 'Keine Datei' });
    if (req.headers['if-none-match'] === `"${meta.id}"`) {
      res.writeHead(304);
      return res.end();
    }
    // gestreamt statt ganz in den Speicher (bis zu 95 MB je Abruf)
    let fh;
    try {
      fh = await fs.open(mediaFile(u), 'r');
    } catch {
      return send(res, 404, { error: 'Keine Datei' });
    }
    try {
      const { size } = await fh.stat();
      res.writeHead(200, {
        'Content-Type': meta.type, 'Content-Length': size, 'Cache-Control': 'private, no-cache', ETag: `"${meta.id}"`, 'X-FV-Id': meta.id,
        // hochgeladene Datei (z. B. SVG mit Skript): direkt geöffnet nichts ausführen, Typ nicht erraten
        'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; img-src data:",
        'X-Content-Type-Options': 'nosniff',
      });
      await pipeline(fh.createReadStream({ autoClose: false }), res);
    } catch {
      res.destroy(); // Abruf abgebrochen
    } finally {
      await fh.close().catch(() => {});
    }
    return;
  }
  if (req.method === 'PUT') {
    const type = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
    if (!/^(image|video)\/[\w.+-]+$/.test(type)) return send(res, 400, { error: 'Nur Bilder oder Videos' });
    if (Number(req.headers['content-length']) > MAX_MEDIA) return send(res, 413, { error: 'Datei zu groß (höchstens 95 MB)', code: 'TOO_BIG' });
    if (uploading.has(u)) return send(res, 429, { error: 'Es wird schon eine Datei hochgeladen – bitte kurz warten', code: 'BUSY' });
    uploading.add(u);
    const tmp = tmpName(mediaFile(u));
    let size;
    try {
      if (!(await roomFor(Number(req.headers['content-length']) || MAX_MEDIA))) {
        console.warn('Konten: Hintergrund-Datei abgelehnt – zu wenig Speicherplatz');
        return send(res, 507, { error: 'Auf dem Server ist gerade kein Platz für Hintergrund-Dateien', code: 'NO_SPACE' });
      }
      size = await receiveFile(req, tmp, MAX_MEDIA);
    } finally {
      uploading.delete(u);
    }
    if (!size) {
      await fs.rm(tmp, { force: true }).catch(() => {});
      return send(res, 400, { error: 'Leere Datei' });
    }
    let name = '';
    try { name = decodeURIComponent(String(req.headers['x-fv-name'] || '')).slice(0, 200); } catch { /* ohne Namen */ }
    const meta = { id: crypto.randomBytes(8).toString('hex'), type, name, size };
    const ok = await serial(mediaFile(u), async () => {
      if (!Object.hasOwn(users, u)) return false; // Konto inzwischen gelöscht
      await retryBusy(() => fs.rename(tmp, mediaFile(u)));
      return true;
    }).finally(() => fs.rm(tmp, { force: true }).catch(() => {}));
    if (!ok) return send(res, 401, { error: 'Nicht angemeldet', code: 'AUTH' });
    await writeJson(mediaMeta(u), meta);
    return send(res, 200, meta);
  }
  if (req.method === 'DELETE') {
    await serial(mediaFile(u), () => retryBusy(() => fs.rm(mediaFile(u), { force: true })));
    await serial(mediaMeta(u), () => retryBusy(() => fs.rm(mediaMeta(u), { force: true })));
    return send(res, 200, { ok: true });
  }
  send(res, 405, { error: 'Methode nicht erlaubt' });
}

const COLLECT_PER_USER = 300, COLLECT_TOTAL = 1500; // Symbole für die Sammler (watchlistSymbols)
/**
 * Alle Symbole aus den Watchlists aller Konten (ohne Abschnitts-Überschriften „###…“), jedes nur einmal.
 * Für den Options-Sammler (optcollector.js) – gibt keine Kontonamen heraus. Liest die Dateien direkt, ohne
 * sie im Speicher zu behalten (sonst lägen die Daten aller Konten dauerhaft im Arbeitsspeicher).
 * Begrenzt je Konto und insgesamt (ältere Konten zuerst): Registrieren kann sich jeder, und eine Liste mit
 * Zehntausenden Symbolen würde die Sammler tagelang beschäftigen und die Platte füllen.
 */
export async function watchlistSymbols() {
  await ready;
  const out = new Set();
  for (const u of Object.keys(users)) {
    if (out.size >= COLLECT_TOTAL) break;
    let left = COLLECT_PER_USER;
    const d = dataCache.get(u) || await readJson(dataFile(u), {}).catch(() => ({}));
    const lists = Array.isArray(d.watchlists?.lists) ? d.watchlists.lists : Array.isArray(d.watchlist) ? [{ symbols: d.watchlist }] : [];
    for (const l of lists) {
      for (const s of Array.isArray(l?.symbols) ? l.symbols : []) {
        if (typeof s !== 'string' || !s || s.startsWith('###')) continue;
        const sym = s.trim().toUpperCase();
        if (!SYMBOL_RE.test(sym) || out.has(sym)) continue;
        if (left-- <= 0 || out.size >= COLLECT_TOTAL) break;
        out.add(sym);
      }
    }
  }
  return out;
}

/**
 * Für das Home-Bildschirm-Widget (server.js /api/widget/<konto>): Name und Symbole der gerade gewählten
 * Watchlist eines Kontos, ohne Abschnitts-Überschriften „###…“, höchstens max Stück. null = kein solches Konto.
 */
export async function currentWatchlist(name, max = 12) {
  await ready;
  const u = String(name || '').toLowerCase();
  if (!Object.hasOwn(users, u)) return null;
  const d = dataCache.get(u) || await readJson(dataFile(u), {}).catch(() => ({}));
  const lists = Array.isArray(d.watchlists?.lists) ? d.watchlists.lists : Array.isArray(d.watchlist) ? [{ name: 'Watchlist', symbols: d.watchlist }] : [];
  const cur = Number.isInteger(d.watchlists?.current) && lists[d.watchlists.current] ? d.watchlists.current : 0;
  const list = lists[cur] || { name: 'Watchlist', symbols: [] };
  const symbols = [];
  for (const s of Array.isArray(list.symbols) ? list.symbols : []) {
    if (typeof s !== 'string' || !s || s.startsWith('###')) continue;
    const sym = s.trim().toUpperCase();
    if (SYMBOL_RE.test(sym) && !symbols.includes(sym)) symbols.push(sym);
    if (symbols.length >= max) break;
  }
  return { name: typeof list.name === 'string' ? list.name.slice(0, 40) : 'Watchlist', symbols };
}

/** Ein Wert aus den Daten eines Kontos (für das Widget), null wenn es ihn oder das Konto nicht gibt. */
export async function userValue(name, key) {
  await ready;
  const u = String(name || '').toLowerCase();
  if (!Object.hasOwn(users, u)) return null;
  const d = dataCache.get(u) || await readJson(dataFile(u), {}).catch(() => ({}));
  return d[key] ?? null;
}

/** fn(user, geänderte Werte | null) nach jeder Änderung von Kontodaten (null: Konto gelöscht). */
export function onUserData(fn) {
  dataHooks.add(fn);
}
function tellData(u, applied) {
  if (applied && !Object.keys(applied).length) return;
  for (const fn of dataHooks) {
    try {
      fn(u, applied);
    } catch (e) {
      console.warn('Konten: Empfänger der Änderung fehlgeschlagen:', e.message);
    }
  }
}

/** Wert eines Schlüssels aus allen Konten: [[nameLower, Wert], …] (ohne die Daten im Speicher zu behalten). */
export async function userValues(key) {
  await ready;
  const out = [];
  for (const u of Object.keys(users)) {
    const d = dataCache.get(u) || await readJson(dataFile(u), {}).catch(() => ({}));
    if (d[key] != null) out.push([u, d[key]]);
  }
  return out;
}

/**
 * Wert eines Kontos vom Server aus ändern (z. B. Alarm ausgelöst): next = fn(aktueller Wert | null);
 * undefined = nichts ändern. Geht sofort an alle offenen Fenster/Geräte des Kontos.
 * tell: auch den Empfängern auf dem Server melden (alerts.js übernimmt geänderte Alarme)
 */
export async function updateUserValue(name, key, fn, opts) {
  const done = await updateUserValues(name, (data) => {
    const next = fn(data[key] === undefined ? null : structuredClone(data[key]));
    return next === undefined ? undefined : { [key]: next };
  }, opts);
  return done?.[key];
}
/** Wie updateUserValue, aber mehrere Werte zusammen: fn(alle Daten, nur lesen) -> { Schlüssel: neuer Wert } oder undefined. */
export async function updateUserValues(name, fn, { tell = false } = {}) {
  await ready;
  const u = String(name || '').toLowerCase();
  if (!Object.hasOwn(users, u)) return undefined;
  await loadData(u);
  // ab hier ohne await bis dataCache.set (sonst gingen gleichzeitige Änderungen des Kontos verloren)
  const data = dataCache.get(u);
  if (!data || !Object.hasOwn(users, u)) return undefined;
  const next = fn(data);
  if (!next || !Object.keys(next).length || !Object.keys(next).every((k) => KEY_RE.test(k) && k !== '__proto__')) return undefined;
  const nd = { ...data, ...next };
  const json = JSON.stringify(nd);
  if (Buffer.byteLength(json) > MAX_USER_BYTES) throw Object.assign(new Error('Speicher des Kontos voll'), { status: 413, code: 'FULL' });
  dataCache.set(u, nd);
  lastUse.set(u, Date.now());
  broadcast(u, next, null);
  if (tell) tellData(u, next);
  await writeJson(dataFile(u), nd, json);
  return next;
}

/** Alle Daten eines Kontos (nur lesen, nicht verändern), null = kein solches Konto. */
export async function userAll(name) {
  await ready;
  const u = String(name || '').toLowerCase();
  return Object.hasOwn(users, u) ? loadData(u) : null;
}
/** Benutzername, wie er beim Anlegen geschrieben wurde. */
export const displayName = (u) => (Object.hasOwn(users, u) ? users[u].name : null);

/** Eigene Datei neben den Konten (connector.js): lesen (fehlt sie: fallback; unlesbar: Fehler), atomar schreiben, löschen. */
export async function readAccFile(name, fallback) {
  await ready;
  return readJson(path.join(DIR, name), fallback);
}
export async function writeAccFile(name, value) {
  await ready;
  await fs.mkdir(path.dirname(path.join(DIR, name)), { recursive: true });
  return writeJson(path.join(DIR, name), value);
}
export async function removeAccFile(name) {
  await ready;
  const file = path.join(DIR, name);
  return serial(file, () => retryBusy(() => fs.rm(file, { force: true })));
}

/** fn(nameLower) nach Passwortwechsel und beim Löschen eines Kontos. */
export function onAccountReset(fn) {
  resetHooks.add(fn);
}
async function accountReset(u) {
  for (const fn of resetHooks) {
    try {
      await fn(u);
    } catch (e) {
      console.warn('Konten: verbundene Programme nicht abgemeldet:', e.message);
    }
  }
}

// ---------------------------------------------------------------- Passwörter
let hashing = 0;
const hashWait = [];
/** Passwort-Hash (scrypt im Hintergrund-Thread; scryptSync hielte den ganzen Server an). Höchstens HASH_PARALLEL gleichzeitig. */
async function hashPw(password, salt) {
  if (hashing < HASH_PARALLEL) hashing++;
  else {
    if (hashWait.length >= HASH_QUEUE) throw Object.assign(new Error('Server ist gerade ausgelastet – bitte gleich noch einmal versuchen'), { status: 429, code: 'BUSY' });
    await new Promise((r) => hashWait.push(r)); // der frei werdende Platz wird direkt übergeben
  }
  try {
    return (await scrypt(password, salt, 64, { N: 16384, r: 8, p: 1 })).toString('hex');
  } finally {
    const next = hashWait.shift();
    if (next) next();
    else hashing--;
  }
}

const DUMMY = { salt: crypto.randomBytes(16).toString('hex'), hash: '0'.repeat(128) };
/** Passwort prüfen. Für unbekannte Namen wird genauso lange gerechnet – sonst verriete die Antwortzeit, welche Namen es gibt. */
async function checkPassword(u, pw) {
  if (!NAME_RE.test(u) || pw.length > 200) return false;
  const rec = Object.hasOwn(users, u) ? users[u] : DUMMY;
  const h = Buffer.from(await hashPw(pw, rec.salt), 'hex');
  const ok = crypto.timingSafeEqual(h, Buffer.from(rec.hash, 'hex'));
  return ok && rec !== DUMMY && users[u] === rec; // inzwischen gelöscht oder Passwort geändert: gilt nicht mehr
}

// ---------------------------------------------------------------- Sitzungen
const sidOf = (token) => crypto.createHash('sha256').update(String(token)).digest('hex');

function cookies(req) {
  const out = {};
  for (const part of (req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i <= 0) continue;
    try {
      out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
    } catch { /* kaputter Wert: überspringen */ }
  }
  return out;
}

/** Sitzung der Anfrage: { sid, user } oder null. */
export function sessionOf(req) {
  const t = cookies(req)[COOKIE];
  if (!t || !TOKEN_RE.test(t)) return null;
  const sid = sidOf(t);
  return sessionAlive(sid) ? { sid, user: sessions[sid].user } : null;
}
/** Angemeldeter Benutzer (nameLower) oder null. */
export const userOf = (req) => sessionOf(req)?.user ?? null;
/** Gilt die Sitzung noch (nicht abgemeldet, nicht abgelaufen, Konto noch da)? */
export function sessionAlive(sid) {
  const s = sid ? sessions[sid] : null;
  return !!s && s.exp > Date.now() && Object.hasOwn(users, s.user);
}
/** fn() wird aufgerufen, wenn Sitzungen beendet wurden (server.js schließt dann deren Live-Verbindungen). */
export function onRevoke(fn) {
  revokeHooks.add(fn);
}

const isHttps = (req) => req.socket.encrypted || req.headers['x-forwarded-proto'] === 'https';
function setCookie(req, res, token, maxAgeSec) {
  res.setHeader('Set-Cookie', `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}${isHttps(req) ? '; Secure' : ''}`);
}

async function newSession(req, res, u) {
  const token = crypto.randomBytes(32).toString('hex');
  sessions[sidOf(token)] = { user: u, exp: Date.now() + SESSION_MS };
  // höchstens MAX_SESSIONS je Konto: die ältesten fallen weg
  const mine = Object.entries(sessions).filter(([, s]) => s.user === u).sort((a, b) => a[1].exp - b[1].exp);
  for (const [sid] of mine.slice(0, Math.max(0, mine.length - MAX_SESSIONS))) delete sessions[sid];
  if (mine.length > MAX_SESSIONS) afterRevoke();
  await saveSessions();
  setCookie(req, res, token, SESSION_MS / 1000);
}

/** Sitzungen eines Kontos beenden: alle außer `keep` (oder nur `only`). Liefert die Anzahl. */
function endSessions(u, { keep = null, only = null } = {}) {
  let n = 0;
  for (const [sid, s] of Object.entries(sessions)) {
    if (s.user !== u || sid === keep || (only && sid !== only)) continue;
    delete sessions[sid];
    n++;
  }
  if (n) afterRevoke();
  return n;
}

/** Abgelaufene Sitzungen und solche gelöschter Konten entfernen. true = etwas entfernt. */
function pruneSessions() {
  const now = Date.now();
  let n = 0;
  for (const [sid, s] of Object.entries(sessions)) {
    if (s && s.exp > now && Object.hasOwn(users, s.user)) continue;
    delete sessions[sid];
    n++;
  }
  return n > 0;
}

/** Nach dem Beenden von Sitzungen: deren offene Live-Kanäle schließen (die Seite meldet sich dann neu an). */
function afterRevoke() {
  closeDeadListeners();
  for (const fn of revokeHooks) {
    try { fn(); } catch (e) { console.warn('Konten:', e.message); }
  }
}
function closeDeadListeners() {
  for (const set of [...listeners.values()]) {
    for (const l of [...set]) if (!sessionAlive(l.sid)) l.end();
  }
}

// ---------------------------------------------------------------- Anfragen
function send(res, status, body) {
  const h = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' };
  if (status === 429) h['Retry-After'] = '5';
  res.writeHead(status, h);
  res.end(JSON.stringify(body));
}

function readBody(req, max = MAX_BODY) {
  return new Promise((resolve, reject) => {
    const tooBig = () => Object.assign(new Error('Zu groß'), { status: 413, code: 'TOO_BIG' });
    // angekündigte Größe schon zu groß: gleich ablehnen (Node verwirft den Rest der Anfrage, die Antwort kommt an)
    if (Number(req.headers['content-length']) > max) return reject(tooBig());
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > max) {
        reject(tooBig());
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => {
      try {
        const v = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {};
        resolve(v && typeof v === 'object' ? v : {});
      } catch {
        reject(Object.assign(new Error('Ungültige Daten'), { status: 400 }));
      }
    });
    req.on('error', reject);
  });
}

/**
 * Werte übernehmen; nur gültige Schlüssel, Größe je Konto begrenzt. `ids` (optional): Kennung je Änderung –
 * eine schon übernommene Kennung wird übersprungen (doppelt gesendet), damit sie nichts Neueres überschreibt.
 * `base` (optional): { key: JSON des Stands davor } – gilt nur, solange dieser Stand noch da ist (die Seite räumt von
 * selbst auf und soll dabei nichts überschreiben, was gleichzeitig anderswo geändert wurde).
 */
async function applyChanges(u, changes, ids = null, base = null) {
  if (!changes || typeof changes !== 'object' || Array.isArray(changes)) return {};
  const withIds = !!ids && typeof ids === 'object';
  const seenLoaded = withIds ? await loadApplied(u) : null;
  const loadedData = await loadData(u);
  // ab hier ohne await bis dataCache.set: gleichzeitige Anfragen desselben Kontos verlieren sonst Änderungen
  if (!Object.hasOwn(users, u)) throw Object.assign(new Error('Nicht angemeldet'), { status: 401, code: 'AUTH' }); // Konto gelöscht
  const seen = withIds ? appliedIds.get(u) || seenLoaded : null;
  const next = { ...(dataCache.get(u) || loadedData) };
  const applied = {};
  const newIds = [];
  for (const [k, v] of Object.entries(changes)) {
    if (!KEY_RE.test(k) || k === '__proto__') continue;
    const id = seen && typeof ids[k] === 'string' && ID_RE.test(ids[k]) ? ids[k] : null;
    if (id && seen.has(id)) continue; // schon übernommen
    if (base && Object.hasOwn(base, k) && base[k] !== JSON.stringify(next[k] ?? null)) continue; // inzwischen anders
    applied[k] = v;
    next[k] = v; // auch null (manche Einstellungen setzen bewusst „null“ = Standard)
    if (id) newIds.push(id);
  }
  if (!Object.keys(applied).length) return applied;
  const json = JSON.stringify(next);
  if (Buffer.byteLength(json) > MAX_USER_BYTES) throw Object.assign(new Error('Speicher des Kontos voll'), { status: 413, code: 'FULL' });
  dataCache.set(u, next);
  lastUse.set(u, Date.now());
  if (newIds.length) {
    if (!appliedIds.has(u)) appliedIds.set(u, seen);
    const now = Date.now();
    for (const id of newIds) seen.set(id, now);
    for (const id of seen.keys()) { // älteste vergessen
      if (seen.size <= APPLIED_MAX) break;
      seen.delete(id);
    }
  }
  await writeJson(dataFile(u), next, json);
  if (newIds.length) await writeJson(appliedFile(u), Object.fromEntries(seen));
  return applied;
}

/** Live-Kanal öffnen: bleibt offen, alle 25 s ein Lebenszeichen (sonst trennen Proxys/Handys die Verbindung). */
function openEvents(req, res, u, sid, cid) {
  if ((listeners.get(u)?.size || 0) >= MAX_EVENTS) return send(res, 429, { error: 'Zu viele offene Fenster', code: 'LIMIT' });
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-store',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.on('error', () => {}); // Schreiben in eine abgerissene Verbindung darf den Server nicht beenden
  res.write('retry: 3000\n\n');
  const write = (s) => {
    if (res.writableEnded || res.destroyed) return;
    // das Gerät nimmt nichts mehr ab: trennen statt im Speicher stapeln (es verbindet sich neu und holt den ganzen Stand)
    if (res.writableLength > MAX_BACKLOG) return void res.destroy();
    res.write(s);
  };
  const ping = setInterval(() => write(': ping\n\n'), 25_000);
  const drop = () => {
    clearInterval(ping);
    const set = listeners.get(u);
    set?.delete(entry);
    if (set && !set.size) listeners.delete(u);
  };
  const entry = {
    cid, sid, write,
    // Sitzung beendet: „logout“ schicken (die Seite zeigt dann die Anmeldung) und schließen
    end() {
      drop();
      write('event: logout\ndata: {}\n\n');
      if (!res.writableEnded) res.end();
    },
  };
  if (!listeners.has(u)) listeners.set(u, new Set());
  listeners.get(u).add(entry);
  req.on('close', drop);
  res.on('close', drop);
}

/** Änderungen an alle anderen offenen Fenster/Geräte desselben Kontos schicken (nicht an den Absender). */
function broadcast(u, changes, fromCid) {
  const set = listeners.get(u);
  if (!set || !Object.keys(changes).length) return;
  const msg = 'data: ' + JSON.stringify({ changes }) + '\n\n';
  for (const l of set) if (!fromCid || l.cid !== fromCid) l.write(msg);
}

// Hinter einem Proxy auf demselben Rechner (Cloudflare Tunnel, Caddy …) kommt jede Anfrage von 127.0.0.1;
// dann zählt die echte Adresse aus dem Kopf des Proxys. Von außen gesetzte Köpfe werden ignoriert.
export const ipOf = (req) => {
  const ip = req.socket.remoteAddress || '';
  if (!/^(127\.|::1$|::ffff:127\.)/.test(ip)) return ip;
  return String(req.headers['cf-connecting-ip'] || req.headers['x-forwarded-for'] || ip).split(',')[0].trim();
};
/** Schlüssel für die Bremsen: IPv4-Adresse, bei IPv6 das /64-Netz (ein Anschluss hat dort Milliarden Adressen). */
export function netOf(ip) {
  ip = String(ip).replace(/%.*$/, '');
  const v4 = /^(?:::ffff:)?(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
  if (v4) return v4[1];
  if (!ip.includes(':')) return ip;
  const [head, tail] = ip.split('::');
  const h = head ? head.split(':') : [];
  const t = tail ? tail.split(':') : [];
  const full = tail === undefined ? h : [...h, ...Array(Math.max(0, 8 - h.length - t.length)).fill('0'), ...t];
  return full.slice(0, 4).map((x) => (parseInt(x, 16) || 0).toString(16)).join(':') + '::/64';
}

/** Zu viele neue Konten von dieser Adresse in der letzten Stunde? */
function regLimited(req) {
  const k = netOf(ipOf(req)), now = Date.now();
  const list = (regs.get(k) || []).filter((t) => now - t < REG_WINDOW);
  if (list.length) regs.set(k, list);
  else regs.delete(k);
  return list.length >= REG_MAX;
}
function noteReg(req) {
  const k = netOf(ipOf(req)), now = Date.now();
  regs.set(k, [...(regs.get(k) || []), now]);
  regAll.push(now);
}
const limited = (map, key, max) => {
  const f = map.get(key);
  return !!f && f.n >= max && f.until > Date.now();
};
/** Versuch zählen – vor der langsamen Passwortprüfung, sonst kämen viele gleichzeitige Versuche alle durch. */
function count(map, key, windowMs) {
  const now = Date.now();
  const f = map.get(key);
  map.set(key, { n: !f || f.until < now ? 1 : f.n + 1, until: now + windowMs });
}
const tooMany = (res) => send(res, 429, { error: 'Zu viele Versuche – bitte in ein paar Minuten nochmal', code: 'LIMIT' });

async function register(req, res) {
  if (!regRate(netOf(ipOf(req)))) return tooMany(res);
  const limitReached = () => {
    if (regLimited(req)) return send(res, 429, { error: 'Zu viele neue Konten von dieser Adresse – bitte später nochmal', code: 'REG_LIMIT' }), true;
    regAll = regAll.filter((t) => Date.now() - t < 24 * 3600_000);
    if (regAll.length >= REG_PER_DAY) return send(res, 429, { error: 'Heute werden keine neuen Konten mehr angenommen – bitte morgen nochmal', code: 'REG_FULL' }), true;
    return false;
  };
  if (limitReached()) return; // früh und billig
  const b = await readBody(req);
  const name = String(b.name || '').trim(), pw = String(b.password || '');
  if (!NAME_RE.test(name)) return send(res, 400, { error: 'Benutzername: 3–32 Zeichen, nur Buchstaben, Ziffern, _ . -', code: 'NAME' });
  if (RESERVED_RE.test(name)) return send(res, 400, { error: 'Dieser Benutzername ist nicht erlaubt', code: 'NAME_RESERVED' });
  if (pw.length < 6 || pw.length > 200) return send(res, 400, { error: 'Passwort: mindestens 6 Zeichen', code: 'PASSWORD' });
  const u = name.toLowerCase();
  if (Object.hasOwn(users, u)) return send(res, 409, { error: 'Diesen Benutzernamen gibt es schon', code: 'TAKEN' });
  // nochmal prüfen und sofort zählen – ohne await dazwischen, sonst kämen gleichzeitige Anfragen alle durch
  if (limitReached()) return;
  noteReg(req);
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = await hashPw(pw, salt);
  if (Object.hasOwn(users, u)) return send(res, 409, { error: 'Diesen Benutzernamen gibt es schon', code: 'TAKEN' }); // gleichzeitig vergeben
  users[u] = { name, salt, hash, created: Date.now() };
  try {
    await saveUsers();
  } catch (e) {
    delete users[u];
    throw e;
  }
  dataCache.set(u, {});
  lastUse.set(u, Date.now());
  if (b.data) tellData(u, await applyChanges(u, b.data).catch(() => ({})));
  await newSession(req, res, u);
  send(res, 200, { user: name });
}

async function login(req, res) {
  const ip = netOf(ipOf(req));
  if (limited(fails, ip, FAIL_MAX)) return tooMany(res); // früh und billig
  const b = await readBody(req, SMALL_BODY);
  const u = String(b.name || '').trim().toLowerCase(), pw = String(b.password || '');
  const plausible = NAME_RE.test(u);
  // prüfen und sofort als Fehlversuch zählen – ohne await dazwischen (gleichzeitige Versuche kämen sonst alle durch)
  if (limited(fails, ip, FAIL_MAX) || (plausible && limited(userFails, u, FAIL_USER_MAX))) return tooMany(res);
  count(fails, ip, FAIL_WINDOW);
  if (plausible) count(userFails, u, FAIL_USER_WINDOW);
  if (!(await checkPassword(u, pw))) return send(res, 401, { error: 'Benutzername oder Passwort falsch', code: 'WRONG' });
  fails.delete(ip);
  userFails.delete(u);
  const { name } = users[u];
  await newSession(req, res, u);
  send(res, 200, { user: name, ...(isAdmin(u) ? { admin: true } : {}) });
}

/** Passwort eines angemeldeten Kontos bestätigen (Passwort ändern, Konto löschen). Antwortet selbst, wenn es nicht passt. */
async function confirmPassword(req, res, u, pw) {
  const ip = netOf(ipOf(req));
  if (limited(fails, ip, FAIL_MAX) || limited(userFails, u, FAIL_USER_MAX)) return tooMany(res), false;
  count(fails, ip, FAIL_WINDOW);
  count(userFails, u, FAIL_USER_WINDOW);
  // 403 statt 401: die Seite soll sich nicht abmelden, nur weil das Passwort falsch eingegeben wurde
  if (!(await checkPassword(u, pw))) return send(res, 403, { error: 'Passwort falsch', code: 'WRONG' }), false;
  fails.delete(ip);
  userFails.delete(u);
  return true;
}

async function changePassword(req, res, s) {
  const b = await readBody(req, SMALL_BODY);
  const pw = String(b.password || '');
  if (pw.length < 6 || pw.length > 200) return send(res, 400, { error: 'Passwort: mindestens 6 Zeichen', code: 'PASSWORD' });
  if (!(await confirmPassword(req, res, s.user, String(b.old || '')))) return;
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = await hashPw(pw, salt);
  const old = users[s.user];
  if (!old) return send(res, 401, { error: 'Nicht angemeldet', code: 'AUTH' });
  users[s.user] = { ...old, salt, hash, changed: Date.now() };
  try {
    await saveUsers();
  } catch (e) {
    users[s.user] = old;
    throw e;
  }
  // wer das alte Passwort kannte, ist danach überall sonst abgemeldet
  if (endSessions(s.user, { keep: s.sid })) await saveSessions();
  await accountReset(s.user);
  send(res, 200, { ok: true });
}

/** Konto mit allen Dateien löschen: erst aus der Kontenliste (gespeichert), dann die Dateien. */
async function deleteAccount(u) {
  const rec = users[u];
  delete users[u];
  try {
    await saveUsers();
  } catch (e) {
    users[u] = rec;
    throw e;
  }
  endSessions(u);
  await accountReset(u);
  await saveSessions().catch((e) => console.warn('Konten: sessions.json nicht gespeichert:', e.message));
  dataCache.delete(u);
  appliedIds.delete(u);
  lastUse.delete(u);
  // laufende Schreibvorgänge dieser Dateien abwarten, dann löschen
  const files = [dataFile(u), appliedFile(u), mediaFile(u), mediaMeta(u)];
  const left = [];
  await Promise.all(files.map((f) => serial(f, () => retryBusy(() => fs.rm(f, { force: true }))).catch(() => left.push(f))));
  if (left.length) console.warn('Konten: nach dem Löschen eines Kontos übrig (bitte von Hand löschen):', left.join(', '));
  tellData(u, null);
}

// ---------------------------------------------------------------- Passkeys (Face ID / Touch ID / Windows Hello)
// Seite = Domain der Anfrage (bxai.one; zum Testen localhost). server.js lässt nur die eigenen Adressen durch.
const rpIdOf = (req) => String(req.headers.host || '').toLowerCase().replace(/:\d+$/, '');
function challengeFor(kind, user, req) {
  const now = Date.now(), net = netOf(ipOf(req));
  let mine = 0;
  for (const [k, c] of challenges) {
    if (c.exp < now) challenges.delete(k);
    else if (c.net === net) mine++;
  }
  // je Adresse begrenzt, und wird es insgesamt zu viel, fallen die ältesten weg: so kann niemand mit Massen-Anfragen
  // die Anmeldung per Face ID für alle anderen blockieren
  if (mine >= CHALLENGE_PER_NET) throw Object.assign(new Error('Server ist gerade ausgelastet – bitte gleich noch einmal versuchen'), { status: 429, code: 'BUSY' });
  while (challenges.size >= CHALLENGE_MAX) challenges.delete(challenges.keys().next().value);
  const challenge = passkeys.newChallenge();
  challenges.set(challenge, { kind, user, net, rpId: rpIdOf(req), exp: now + CHALLENGE_MS });
  return challenge;
}
/** Challenge aus den Daten des Browsers holen und verbrauchen (gilt genau einmal). */
function takeChallenge(body, kind, user = null) {
  let c = null, key = null;
  try {
    const cd = JSON.parse(Buffer.from(String(body?.response?.clientDataJSON || ''), 'base64url').toString('utf8'));
    key = typeof cd?.challenge === 'string' ? cd.challenge : null;
    c = key ? challenges.get(key) : null;
  } catch { /* unten: abgelaufen */ }
  if (key) challenges.delete(key);
  if (!c || c.kind !== kind || c.exp < Date.now() || (user && c.user !== user)) {
    throw Object.assign(new Error('Anfrage abgelaufen – bitte noch einmal versuchen'), { status: 400, code: 'PASSKEY' });
  }
  return { challenge: key, rpId: c.rpId };
}
const passkeyList = (u) => (users[u]?.passkeys || []).map((k) => ({ id: k.id.slice(0, 16), name: k.name, created: k.created, used: k.used || null }));

async function passkeyRegisterOptions(req, res, s) {
  const b = await readBody(req, SMALL_BODY);
  if (!(await confirmPassword(req, res, s.user, String(b.password || '')))) return;
  const rec = users[s.user];
  if ((rec.passkeys?.length || 0) >= MAX_PASSKEYS) return send(res, 400, { error: `Höchstens ${MAX_PASSKEYS} Passkeys je Konto – bitte erst einen entfernen`, code: 'PASSKEY_FULL' });
  if (!rec.uh) {
    // Kennung des Kontos für die Geräte: zufällig (nicht der Name), bleibt für alle Passkeys gleich
    users[s.user] = { ...rec, uh: crypto.randomBytes(16).toString('base64url') };
    await saveUsers();
  }
  const r = users[s.user];
  send(res, 200, {
    publicKey: {
      challenge: challengeFor('reg', s.user, req),
      rp: { name: 'bxai.one', id: rpIdOf(req) },
      user: { id: r.uh, name: r.name, displayName: r.name },
      pubKeyCredParams: passkeys.ALG_PARAMS,
      timeout: 120_000,
      attestation: 'none',
      authenticatorSelection: { residentKey: 'required', requireResidentKey: true, userVerification: 'required' },
      excludeCredentials: (r.passkeys || []).map((k) => ({ type: 'public-key', id: k.id, ...(k.transports?.length ? { transports: k.transports } : {}) })),
    },
  });
}

async function passkeyRegister(req, res, s) {
  const b = await readBody(req, SMALL_BODY);
  const ch = takeChallenge(b.credential, 'reg', s.user);
  const k = passkeys.registration(b.credential, ch);
  for (const rec of Object.values(users)) {
    if ((rec.passkeys || []).some((p) => p.id === k.id)) return send(res, 409, { error: 'Dieser Passkey ist schon eingerichtet', code: 'PASSKEY_TAKEN' });
  }
  const old = users[s.user];
  if (!old) return send(res, 401, { error: 'Nicht angemeldet', code: 'AUTH' });
  if ((old.passkeys?.length || 0) >= MAX_PASSKEYS) return send(res, 400, { error: `Höchstens ${MAX_PASSKEYS} Passkeys je Konto`, code: 'PASSKEY_FULL' });
  const name = String(b.name || '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 40) || 'Passkey';
  users[s.user] = { ...old, passkeys: [...(old.passkeys || []), { ...k, name, created: Date.now() }] };
  try {
    await saveUsers();
  } catch (e) {
    users[s.user] = old;
    throw e;
  }
  console.log(`Konten: Passkey für ${old.name} eingerichtet`);
  send(res, 200, { ok: true, passkeys: passkeyList(s.user) });
}

async function passkeyLogin(req, res) {
  const ip = netOf(ipOf(req));
  if (limited(fails, ip, FAIL_MAX)) return tooMany(res);
  const b = await readBody(req, SMALL_BODY);
  const ch = takeChallenge(b.credential, 'login');
  const id = passkeys.credentialId(b.credential);
  count(fails, ip, FAIL_WINDOW);
  let u = null, cred = null;
  for (const [name, rec] of Object.entries(users)) {
    const hit = id && (rec.passkeys || []).find((p) => p.id === id);
    if (hit) { u = name; cred = hit; break; }
  }
  if (!cred) return send(res, 401, { error: 'Dieser Passkey ist hier nicht (mehr) eingerichtet – bitte mit Passwort anmelden', code: 'PASSKEY_UNKNOWN' });
  const n = passkeys.assertion(b.credential, cred, ch);
  fails.delete(ip);
  const rec = users[u];
  if (!rec) return send(res, 401, { error: 'Nicht angemeldet', code: 'AUTH' });
  users[u] = { ...rec, passkeys: rec.passkeys.map((p) => (p.id === cred.id ? { ...p, count: n, used: Date.now() } : p)) };
  await saveUsers().catch((e) => console.warn('Konten: users.json nicht gespeichert:', e.message));
  await newSession(req, res, u);
  send(res, 200, { user: rec.name, ...(isAdmin(u) ? { admin: true } : {}) });
}

async function passkeyDelete(req, res, s) {
  const b = await readBody(req, SMALL_BODY);
  const short = String(b.id || '');
  const old = users[s.user];
  if (!old || !short) return send(res, 400, { error: 'Passkey fehlt' });
  const left = (old.passkeys || []).filter((p) => p.id.slice(0, 16) !== short);
  if (left.length === (old.passkeys || []).length) return send(res, 404, { error: 'Passkey nicht gefunden' });
  users[s.user] = { ...old, passkeys: left };
  try {
    await saveUsers();
  } catch (e) {
    users[s.user] = old;
    throw e;
  }
  send(res, 200, { ok: true, passkeys: passkeyList(s.user) });
}

// ---------------------------------------------------------------- Admin (admin.js / admin.html)
export const accountsReady = () => ready;
/** Gibt es das Konto (noch)? */
export const hasAccount = (u) => Object.hasOwn(users, u);
/** Hat das Konto die Rolle „admin“? */
export const isAdmin = (u) => !!u && Object.hasOwn(users, u) && users[u].role === 'admin';
const adminErr = (status, error, code) => Object.assign(new Error(error), { status, code });
function needUser(name) {
  const u = String(name || '').toLowerCase();
  if (!Object.hasOwn(users, u)) throw adminErr(404, 'Konto nicht gefunden', 'NOT_FOUND');
  return u;
}

/** Alle Konten mit Rolle, Sitzungen und belegtem Speicher. */
export async function adminUsers() {
  const now = Date.now();
  const sess = new Map();
  for (const s of Object.values(sessions)) if (s.exp > now) sess.set(s.user, (sess.get(s.user) || 0) + 1);
  const size = (f) => fs.stat(f).then((st) => st.size, () => 0);
  const list = await Promise.all(Object.entries(users).map(async ([u, r]) => ({
    name: r.name,
    created: r.created || null,
    changed: r.changed || null,
    admin: r.role === 'admin',
    passkeys: Array.isArray(r.passkeys) ? r.passkeys.length : 0,
    sessions: sess.get(u) || 0,
    online: listeners.get(u)?.size || 0, // offene Fenster gerade
    dataBytes: (await size(dataFile(u))) + (await size(appliedFile(u))),
    mediaBytes: await size(mediaFile(u)),
  })));
  return list.sort((a, b) => a.name.localeCompare(b.name));
}

/** Konto anlegen (ohne Registrierungs-Bremse). */
export async function adminCreateUser(name, pw, admin = false) {
  name = String(name || '').trim();
  pw = String(pw || '');
  if (!NAME_RE.test(name)) throw adminErr(400, 'Benutzername: 3–32 Zeichen, nur Buchstaben, Ziffern, _ . -', 'NAME');
  if (RESERVED_RE.test(name)) throw adminErr(400, 'Dieser Benutzername ist nicht erlaubt', 'NAME_RESERVED');
  if (pw.length < 6 || pw.length > 200) throw adminErr(400, 'Passwort: mindestens 6 Zeichen', 'PASSWORD');
  const u = name.toLowerCase();
  if (Object.hasOwn(users, u)) throw adminErr(409, 'Diesen Benutzernamen gibt es schon', 'TAKEN');
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = await hashPw(pw, salt);
  if (Object.hasOwn(users, u)) throw adminErr(409, 'Diesen Benutzernamen gibt es schon', 'TAKEN');
  users[u] = { name, salt, hash, created: Date.now(), ...(admin ? { role: 'admin' } : {}) };
  try {
    await saveUsers();
  } catch (e) {
    delete users[u];
    throw e;
  }
  return name;
}

/** Konto mit allen Daten löschen (nicht das eigene). */
export async function adminDeleteUser(me, name) {
  const u = needUser(name);
  if (u === me) throw adminErr(400, 'Das eigene Konto kann hier nicht gelöscht werden', 'SELF');
  const shown = users[u].name;
  await deleteAccount(u);
  return shown;
}

/** Passwort setzen; das Konto wird überall abgemeldet (beim eigenen bleibt die aktuelle Sitzung). */
export async function adminSetPassword(me, mySid, name, pw) {
  const u = needUser(name);
  pw = String(pw || '');
  if (pw.length < 6 || pw.length > 200) throw adminErr(400, 'Passwort: mindestens 6 Zeichen', 'PASSWORD');
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = await hashPw(pw, salt);
  const old = users[u];
  if (!old) throw adminErr(404, 'Konto nicht gefunden', 'NOT_FOUND');
  users[u] = { ...old, salt, hash, changed: Date.now() };
  try {
    await saveUsers();
  } catch (e) {
    users[u] = old;
    throw e;
  }
  userFails.delete(u); // gesperrt wegen Fehlversuchen? Mit neuem Passwort gleich wieder anmelden können
  if (endSessions(u, u === me ? { keep: mySid } : {})) await saveSessions();
  await accountReset(u);
  return old.name;
}

/** Admin-Rolle geben oder nehmen (sich selbst nicht nehmen). */
export async function adminSetRole(me, name, admin) {
  const u = needUser(name);
  if (u === me && !admin) throw adminErr(400, 'Die eigenen Admin-Rechte können nicht entzogen werden', 'SELF');
  const old = users[u];
  const next = { ...old };
  if (admin) next.role = 'admin';
  else delete next.role;
  users[u] = next;
  try {
    await saveUsers();
  } catch (e) {
    users[u] = old;
    throw e;
  }
  return old.name;
}

/** Alle Sitzungen eines Kontos beenden (beim eigenen bleibt die aktuelle). Liefert die Anzahl. */
export async function adminEndSessions(me, mySid, name) {
  const u = needUser(name);
  const n = endSessions(u, u === me ? { keep: mySid } : {});
  if (n) await saveSessions();
  return n;
}

/** Zahlen für die Übersicht. */
export function accountStats() {
  const now = Date.now();
  let open = 0;
  for (const set of listeners.values()) open += set.size;
  return {
    users: Object.keys(users).length,
    sessions: Object.values(sessions).filter((s) => s.exp > now).length,
    openWindows: open,
    cachedAccounts: dataCache.size,
    registrations24h: regAll.filter((t) => now - t < 24 * 3600_000).length,
    dir: DIR,
  };
}

/** Bearbeitet /api/auth/* und /api/userdata…; liefert false, wenn die Adresse nicht dazugehört. */
export async function handleAccounts(req, res, url) {
  const p = url.pathname;
  if (!p.startsWith('/api/auth/') && p !== '/api/userdata' && p !== '/api/userdata/events' && p !== '/api/userdata/wallpaper') return false;
  try {
    await ready;
    // Nur Anfragen von der eigenen Seite (Schutz gegen fremde Seiten, die im Namen des Nutzers schreiben)
    if (req.method !== 'GET' && req.headers['x-fv'] !== '1') return send(res, 403, { error: 'Verboten' }), true;
    const post = req.method === 'POST';

    if (p === '/api/auth/me') {
      const u = userOf(req);
      return send(res, u ? 200 : 401, u ? { user: users[u].name, ...(isAdmin(u) ? { admin: true } : {}) } : { error: 'Nicht angemeldet', code: 'AUTH' }), true;
    }
    if (p === '/api/auth/register' && post) return await register(req, res), true;
    if (p === '/api/auth/login' && post) return await login(req, res), true;
    if (p === '/api/auth/passkey/options' && post) {
      return send(res, 200, { publicKey: { challenge: challengeFor('login', null, req), rpId: rpIdOf(req), timeout: 120_000, userVerification: 'required', allowCredentials: [] } }), true;
    }
    if (p === '/api/auth/passkey/login' && post) return await passkeyLogin(req, res), true;
    if (p === '/api/auth/logout' && post) {
      const s = sessionOf(req);
      if (s && endSessions(s.user, { only: s.sid })) await saveSessions();
      setCookie(req, res, '', 0);
      return send(res, 200, { ok: true }), true;
    }

    // ab hier nur angemeldet
    const s = sessionOf(req);
    if (!s) return send(res, 401, { error: 'Nicht angemeldet', code: 'AUTH' }), true;
    const u = s.user;
    if (p === '/api/auth/logout-others' && post) {
      const ended = endSessions(u, { keep: s.sid });
      if (ended) await saveSessions();
      return send(res, 200, { ok: true, ended }), true;
    }
    if (p === '/api/auth/password' && post) return await changePassword(req, res, s), true;
    if (p === '/api/auth/passkeys' && req.method === 'GET') return send(res, 200, { passkeys: passkeyList(u) }), true;
    if (p === '/api/auth/passkey/register-options' && post) return await passkeyRegisterOptions(req, res, s), true;
    if (p === '/api/auth/passkey/register' && post) return await passkeyRegister(req, res, s), true;
    if (p === '/api/auth/passkey/delete' && post) return await passkeyDelete(req, res, s), true;
    if (p === '/api/auth/delete' && post) {
      const b = await readBody(req, SMALL_BODY);
      if (!(await confirmPassword(req, res, u, String(b.password || '')))) return true;
      await deleteAccount(u);
      setCookie(req, res, '', 0);
      return send(res, 200, { ok: true }), true;
    }
    if (p === '/api/userdata/events') {
      openEvents(req, res, u, s.sid, String(url.searchParams.get('cid') || '').slice(0, 64));
      return true;
    }
    if (p === '/api/userdata/wallpaper') {
      await handleWallpaper(req, res, u);
      return true;
    }
    if (p === '/api/userdata') {
      // zu schnell hintereinander: die Seite versucht es von selbst gleich noch einmal
      if (!dataRate(u)) return send(res, 429, { error: 'Zu viele Anfragen – bitte kurz warten', code: 'BUSY' }), true;
      if (req.method === 'GET') return send(res, 200, { data: await loadData(u) }), true;
      if (req.method === 'PUT') {
        const b = await readBody(req);
        const base = b.base && typeof b.base === 'object' ? b.base : null;
        const applied = await applyChanges(u, b.changes, b.ids, base);
        broadcast(u, applied, String(req.headers['x-fv-client'] || ''));
        tellData(u, applied);
        const skipped = Object.keys(base || {}).filter((k) => !Object.hasOwn(applied, k)); // die Seite holt sich dann den neuen Stand
        return send(res, 200, { ok: true, ...(skipped.length ? { skipped } : {}) }), true;
      }
    }
    send(res, 405, { error: 'Methode nicht erlaubt' });
  } catch (e) {
    if (res.headersSent) {
      res.destroy();
      return true;
    }
    // eigene Fehler mit Status: Meldung weitergeben; alles andere (Dateisystem …) nur ins Log
    if (e?.status) return send(res, e.status, { error: e.message, ...(e.code ? { code: e.code } : {}) }), true;
    console.error(`[${p}]`, e?.message || e);
    send(res, 503, { error: 'Serverfehler – bitte gleich noch einmal versuchen', code: 'SERVER' });
  }
  return true;
}
