// Push-Mitteilungen für rote Termine im Wirtschaftskalender (Wichtigkeit „High“ bei Forex Factory) und für
// Kursalarme (alerts.js). Je Gerät getrennt schaltbar: cal (Kalender) und alerts (Kursalarme).
// Web Push nach RFC 8030 (Versand), RFC 8291 (Verschlüsselung aes128gcm) und RFC 8292 (VAPID), ohne Zusatzpaket.
// Geht auf iPhone/iPad ab iOS 16.4 (nur als App vom Home-Bildschirm), Android, Chrome, Edge und Firefox.
//
//   GET  /api/push/key                                         <- { key, leads }  öffentlicher VAPID-Schlüssel
//   POST /api/push/state       { endpoint }                    <- { on, lead, cur, alerts }  Einstellungen dieses Geräts
//   POST /api/push/subscribe   { subscription, lead, cur, tz, lang, kind? }   kind: 'cal' (Standard) | 'alerts'
//   POST /api/push/unsubscribe { endpoint, kind? }              <- { on: false, keep }  keep: Gerät bleibt für das andere an
//   POST /api/push/test        { endpoint, kind? }              <- { ok } oder { ok: false, error }
// Schreibende Anfragen brauchen wie alle Konto-Anfragen den Kopf X-FV: 1 (Schutz gegen fremde Seiten).
//
// Jedes Gerät gehört zu der Anmeldung, unter der es zuletzt benutzt wurde (sid). Ist die beendet (abgemeldet, auch von einem
// anderen Gerät aus, oder Passwort geändert), pausieren seine Mitteilungen; meldet sich dasselbe Konto dort wieder an,
// laufen sie weiter. Wird das Konto gelöscht, werden auch seine Geräte gelöscht.
//
// Gespeichert in acc_data/push.json (Geräte, schon verschickte Mitteilungen) und acc_data/push-vapid.json
// (privater Schlüssel: wird er gelöscht, müssen alle Geräte die Mitteilungen neu einschalten).
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { economicCalendar } from './datasource/markets.js';
import { accountsReady, hasAccount, onUserData, sessionAlive } from './accounts.js';

export const LEADS = [60, 30, 15, 5, 0]; // Vorschläge in Minuten vor dem Termin, 0 = zum Termin; eigene Zeiten bis MAX_LEAD
const MAX_LEAD = 48 * 60;
const MAX_LEADS = 8;
const CURRENCIES = new Set(['USD', 'EUR', 'GBP', 'JPY', 'CNY', 'CHF', 'CAD', 'AUD', 'NZD']);
const PUSH_HOSTS = ['push.apple.com', 'fcm.googleapis.com', 'android.googleapis.com', 'push.services.mozilla.com', 'notify.windows.com'];
const MAX_PER_USER = 10;
const MAX_TOTAL = 500;
const LATE = 5 * 60; // so lange nach dem geplanten Zeitpunkt wird noch verschickt (Server war kurz weg), danach nicht mehr
const TICK_MS = 30_000;
const MAX_FAILS = 20; // so viele Fehlversuche hintereinander, dann wird das Gerät entfernt
// VAPID „sub“: Kontaktadresse des Absenders für den Push-Dienst. Apple verlangt eine https:- oder mailto:-Adresse.
const SUBJECT = process.env.FV_PUSH_SUBJECT || 'https://example.com';

let FILE = '', KEY_FILE = '';
let db = { subs: [], sent: {} };
let vapid = null; // { key: KeyObject, pubB64 }
let ready = null;
let lastErr = '';
const testAt = new Map(); // Gerät -> Zeitpunkt der letzten Testnachricht

const b64 = (x) => Buffer.from(x).toString('base64url');
const b64d = (s) => Buffer.from(String(s), 'base64url');
const idOf = (endpoint) => crypto.createHash('sha256').update(endpoint).digest('hex').slice(0, 20);
const fail = (status, error, code = 'ERROR') => Object.assign(new Error(error), { status, code });

function send(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > 16 * 1024) {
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

async function readJson(file) {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'));
  } catch (e) {
    if (e.code === 'ENOENT') return null;
    const aside = `${file}.kaputt-${Date.now()}`;
    await fs.rename(file, aside).catch(() => {});
    console.warn(`Push: ${path.basename(file)} unlesbar, beiseitegelegt (${path.basename(aside)})`);
    return null;
  }
}

/** Datei ersetzen: Hilfsdatei schreiben, dann umbenennen (unter Windows bei EBUSY/EPERM kurz wiederholen). */
async function writeAtomic(file, data) {
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  await fs.writeFile(tmp, data);
  for (let i = 0; ; i++) {
    try {
      return await fs.rename(tmp, file);
    } catch (e) {
      if (i >= 6 || !['EBUSY', 'EPERM', 'EACCES'].includes(e.code)) {
        await fs.rm(tmp, { force: true }).catch(() => {});
        throw e;
      }
      await new Promise((r) => setTimeout(r, 30 * 2 ** i));
    }
  }
}

let saving = Promise.resolve();
function save() {
  const json = JSON.stringify(db);
  saving = saving.then(() => writeAtomic(FILE, json)).catch((e) => console.warn('Push: push.json nicht gespeichert:', e.message));
  return saving;
}

/** Laden (einmal) und den Zeitgeber starten. */
export function initPush(root) {
  if (!ready) {
    ready = init(root);
    ready.catch((e) => console.error('Push: ' + e.message));
  }
  return ready;
}

async function init(root) {
  const dir = process.env.FV_USERDATA || path.join(root, '..', 'acc_data');
  FILE = path.join(dir, 'push.json');
  KEY_FILE = path.join(dir, 'push-vapid.json');
  await fs.mkdir(dir, { recursive: true });
  let jwk = await readJson(KEY_FILE);
  if (!jwk?.d || !jwk.x || !jwk.y) {
    const { privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
    jwk = privateKey.export({ format: 'jwk' });
    await writeAtomic(KEY_FILE, JSON.stringify(jwk));
    console.log('Push: neuer VAPID-Schlüssel erzeugt');
  }
  vapid = {
    key: crypto.createPrivateKey({ key: jwk, format: 'jwk' }),
    pubB64: b64(Buffer.concat([Buffer.from([4]), b64d(jwk.x), b64d(jwk.y)])),
  };
  const d = await readJson(FILE);
  if (d && Array.isArray(d.subs)) {
    db = { subs: d.subs.filter((s) => s && goodEndpoint(s.endpoint) && goodKeys(s.keys)), sent: d.sent && typeof d.sent === 'object' ? d.sent : {} };
  }
  onUserData((u, applied) => { if (applied === null) dropUser(u); }); // Konto gelöscht
  // Geräte von Konten, die es nicht mehr gibt (gelöscht, bevor sie mitgelöscht wurden)
  accountsReady()?.then(() => {
    const n = db.subs.length;
    db.subs = db.subs.filter((s) => hasAccount(s.user));
    if (db.subs.length !== n) save();
  }, () => {});
  setInterval(() => tick().catch((e) => {
    if (e.message !== lastErr) console.warn('Push: Kalender nicht geladen:', e.message);
    lastErr = e.message;
  }), TICK_MS).unref();
}

/** Ist auf dem Gerät noch jemand angemeldet? (Geräte von früher haben noch keine sid; sie kommt beim nächsten Öffnen dazu.) */
const signedIn = (s) => !s.sid || sessionAlive(s.sid);

/** Alle Geräte eines gelöschten Kontos vergessen – sonst bekämen sie die Kursalarme des nächsten Kontos mit diesem Namen. */
function dropUser(user) {
  const n = db.subs.length;
  db.subs = db.subs.filter((s) => s.user !== user);
  if (db.subs.length !== n) save();
}

// ---------------------------------------------------------------- Prüfen

/** Nur echte Push-Dienste (der Server schickt dorthin Anfragen, beliebige Adressen wären eine Lücke). */
function goodEndpoint(s) {
  if (typeof s !== 'string' || s.length > 1000) return false;
  try {
    const u = new URL(s);
    return u.protocol === 'https:' && !u.port && !u.username && !u.password && PUSH_HOSTS.some((h) => u.hostname === h || u.hostname.endsWith('.' + h));
  } catch {
    return false;
  }
}
function goodKeys(k) {
  if (!k || typeof k.p256dh !== 'string' || typeof k.auth !== 'string' || k.p256dh.length > 200 || k.auth.length > 100) return false;
  const pub = b64d(k.p256dh);
  return pub.length === 65 && pub[0] === 4 && b64d(k.auth).length === 16;
}
const cleanLead = (v) => {
  const l = Array.isArray(v) ? [...new Set(v.filter((x) => Number.isInteger(x) && x >= 0 && x <= MAX_LEAD))].sort((a, b) => b - a).slice(0, MAX_LEADS) : [];
  return l.length ? l : [15];
};
const cleanCur = (v) => (Array.isArray(v) ? [...new Set(v.filter((c) => CURRENCIES.has(c)))] : []);
function cleanTz(tz) {
  try {
    return typeof tz === 'string' && tz.length < 60 && new Intl.DateTimeFormat('en', { timeZone: tz }) ? tz : 'Europe/Berlin';
  } catch {
    return 'Europe/Berlin';
  }
}

// ---------------------------------------------------------------- Web Push

const jwtCache = new Map(); // Push-Dienst (Origin) -> { jwt, exp }
/** VAPID-Kopf: signiertes JWT (ES256) für den Push-Dienst, 12 Stunden gültig (Apple: höchstens 24 Stunden). */
function vapidAuth(endpoint) {
  const aud = new URL(endpoint).origin;
  const now = Math.floor(Date.now() / 1000);
  let hit = jwtCache.get(aud);
  if (!hit || hit.exp - now < 3600) {
    const exp = now + 12 * 3600;
    const data = `${b64(JSON.stringify({ typ: 'JWT', alg: 'ES256' }))}.${b64(JSON.stringify({ aud, exp, sub: SUBJECT }))}`;
    const sig = crypto.sign('sha256', Buffer.from(data), { key: vapid.key, dsaEncoding: 'ieee-p1363' });
    hit = { jwt: `${data}.${b64(sig)}`, exp };
    jwtCache.set(aud, hit);
  }
  return `vapid t=${hit.jwt}, k=${vapid.pubB64}`;
}

/** Inhalt für das Gerät verschlüsseln (RFC 8291, ein Datensatz, aes128gcm). */
export function encrypt(keys, payload) {
  const uaPub = b64d(keys.p256dh);
  const auth = b64d(keys.auth);
  const ecdh = crypto.createECDH('prime256v1');
  const asPub = ecdh.generateKeys();
  const shared = ecdh.computeSecret(uaPub);
  const salt = crypto.randomBytes(16);
  const ikm = Buffer.from(crypto.hkdfSync('sha256', shared, auth, Buffer.concat([Buffer.from('WebPush: info\0'), uaPub, asPub]), 32));
  const cek = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
  const nonce = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12));
  const c = crypto.createCipheriv('aes-128-gcm', cek, nonce);
  const body = Buffer.concat([c.update(Buffer.concat([Buffer.from(payload, 'utf8'), Buffer.from([2])])), c.final(), c.getAuthTag()]);
  const head = Buffer.alloc(21);
  salt.copy(head, 0);
  head.writeUInt32BE(4096, 16);
  head[20] = asPub.length;
  return Buffer.concat([head, asPub, body]);
}

/** Eine Mitteilung an ein Gerät. Gibt 'ok' oder 'gone' zurück (Gerät abgemeldet), sonst Fehler. */
async function push(sub, msg, ttl) {
  const r = await fetch(sub.endpoint, {
    method: 'POST',
    headers: {
      TTL: String(Math.max(0, Math.round(ttl))),
      Urgency: 'high',
      'Content-Encoding': 'aes128gcm',
      'Content-Type': 'application/octet-stream',
      Authorization: vapidAuth(sub.endpoint),
    },
    body: encrypt(sub.keys, JSON.stringify(msg)),
    redirect: 'error',
    signal: AbortSignal.timeout(15_000),
  });
  if (r.status === 404 || r.status === 410) return 'gone';
  if (!r.ok) {
    const text = (await r.text().catch(() => '')).replace(/\s+/g, ' ').slice(0, 160);
    throw new Error(`Push-Dienst antwortet HTTP ${r.status}${text ? ` (${text})` : ''}`);
  }
  return 'ok';
}

/** Verschicken mit Buchführung: abgemeldete Geräte entfernen, Fehlversuche zählen. */
async function deliver(sub, msg, ttl) {
  try {
    const r = await push(sub, msg, ttl);
    if (r === 'gone') {
      db.subs = db.subs.filter((s) => s !== sub);
      console.log(`Push: Gerät von ${sub.user} abgemeldet (vom Push-Dienst entfernt)`);
      save();
      return { ok: false, error: 'Dieses Gerät ist beim Push-Dienst nicht mehr angemeldet. Bitte Mitteilungen neu einschalten.' };
    }
    if (sub.fails) (sub.fails = 0), save();
    return { ok: true };
  } catch (e) {
    sub.fails = (sub.fails || 0) + 1;
    console.warn(`Push an ${sub.user} fehlgeschlagen (${sub.fails}.):`, e.message);
    if (sub.fails >= MAX_FAILS) db.subs = db.subs.filter((s) => s !== sub);
    save();
    return { ok: false, error: e.message };
  }
}

// ---------------------------------------------------------------- Termine

function message(events, time, lead, sub) {
  const en = sub.lang === 'en';
  const clock = new Intl.DateTimeFormat(en ? 'en-GB' : 'de-DE', { timeZone: sub.tz, hour: '2-digit', minute: '2-digit' }).format(new Date(time * 1000));
  const curs = [...new Set(events.map((e) => e.currency))].join(', ');
  const h = Math.floor(lead / 60), m = lead % 60;
  const span = [h && (en ? `${h} h` : `${h} Std.`), m && (en ? `${m} min` : `${m} Min.`)].filter(Boolean).join(' ');
  const when = lead ? `in ${span}` : en ? 'now' : 'jetzt';
  const line = (e) => [e.title, e.forecast && `${en ? 'Fcst' : 'Prognose'} ${e.forecast}`, e.previous && `${en ? 'Prev' : 'vorher'} ${e.previous}`].filter(Boolean).join(' · ');
  return {
    title: `🔴 ${curs} ${clock}, ${when}`,
    body: events.map(line).join('\n').slice(0, 1500),
    tag: `econ-${time}`,
    url: '/#kalender',
  };
}

let busy = false;
/** Alle 30 s: fällige Mitteilungen (Termin minus Vorlauf erreicht, noch nicht verschickt) an die Geräte. */
async function tick() {
  const subs = db.subs.filter((s) => s.cal !== false && signedIn(s));
  if (busy || !subs.length) return;
  busy = true;
  try {
    const list = await economicCalendar();
    lastErr = '';
    const now = Math.floor(Date.now() / 1000);
    const maxLead = Math.max(0, ...subs.flatMap((s) => s.lead)) * 60;
    const groups = new Map(); // Zeitpunkt -> rote Termine (gleichzeitige Termine in eine Mitteilung)
    for (const e of list) {
      if (e.impact !== 'High' || e.allDay || !(e.time > now - LATE && e.time <= now + maxLead + LATE)) continue;
      if (!groups.has(e.time)) groups.set(e.time, []);
      groups.get(e.time).push(e);
    }
    const jobs = [];
    for (const s of subs) {
      for (const lead of s.lead) {
        for (const [time, evs] of groups) {
          const at = time - lead * 60;
          if (now < at || now >= at + LATE) continue;
          const k = `${s.id}|${time}|${lead}`;
          if (db.sent[k]) continue;
          const mine = evs.filter((e) => !s.cur.length || s.cur.includes(e.currency));
          if (!mine.length) continue;
          db.sent[k] = now;
          // Vorab-Mitteilung nach dem Termin nicht mehr zustellen; „jetzt“ höchstens 5 Minuten lang
          jobs.push({ s, msg: message(mine, time, lead, s), ttl: lead ? Math.max(60, time - now) : LATE });
        }
      }
    }
    if (!jobs.length) return;
    for (const [k, at] of Object.entries(db.sent)) if (at < now - 8 * 86400) delete db.sent[k];
    await save(); // erst merken, dann verschicken: nach einem Absturz lieber eine Mitteilung zu wenig als doppelt
    await Promise.all(jobs.map((j) => deliver(j.s, j.msg, j.ttl)));
    console.log(`Push: ${jobs.length} Mitteilung(en) zu roten Terminen verschickt`);
  } finally {
    busy = false;
  }
}

// ---------------------------------------------------------------- Kursalarme (alerts.js)

/**
 * Mitteilung an alle Geräte eines Kontos, die Kursalarme bekommen (alerts nicht ausgeschaltet).
 * make(sub) liefert die Mitteilung je Gerät (Sprache). Ergebnis: Anzahl erreichter Geräte.
 */
export async function pushToUser(user, make, ttl = 6 * 3600) {
  await ready;
  const subs = db.subs.filter((s) => s.user === user && s.alerts !== false && signedIn(s));
  const r = await Promise.all(subs.map((s) => deliver(s, make(s), ttl)));
  return r.filter((x) => x.ok).length;
}

// ---------------------------------------------------------------- Für Claude (connector-more.js)
// Nur die Einstellungen schon angemeldeter Geräte; Adresse und Schlüssel eines Geräts verlassen den Server nicht.

const SERVICES = [['push.apple.com', 'iPhone, iPad or Mac (Apple)'], ['googleapis.com', 'Chrome, Edge or Android (Google)'], ['push.services.mozilla.com', 'Firefox'], ['notify.windows.com', 'Windows']];
const shown = (s) => ({ cal: s.cal !== false, alerts: s.alerts !== false, lead: s.lead, cur: s.cur });
export async function pushDevices(user) {
  await ready;
  return db.subs.filter((s) => s.user === user).map((s) => ({ id: s.id, service: SERVICES.find(([h]) => new URL(s.endpoint).hostname.endsWith(h))?.[1] || 'other', since: s.created || 0, paused: !signedIn(s), ...shown(s) }));
}
/** ch: { cal?, alerts?, lead?, cur? } -> { before, after } oder null (kein solches Gerät dieses Kontos). */
export async function changePush(user, id, ch) {
  await ready;
  const s = db.subs.find((x) => x.id === id && x.user === user);
  if (!s) return null;
  const before = structuredClone(shown(s));
  if (typeof ch.cal === 'boolean') s.cal = ch.cal;
  if (typeof ch.alerts === 'boolean') s.alerts = ch.alerts;
  if (ch.lead) s.lead = cleanLead(ch.lead);
  if (ch.cur) s.cur = cleanCur(ch.cur);
  await save();
  return { before, after: structuredClone(shown(s)) };
}
/** Testnachricht an ein Gerät; { sent, error? }. */
export async function testPush(user, id) {
  await ready;
  const s = db.subs.find((x) => x.id === id && x.user === user);
  if (!s) return { sent: false, error: 'unknown device' };
  if (Date.now() - (testAt.get(id) || 0) < 10_000) return { sent: false, error: 'wait 10 seconds between tests' };
  testAt.set(id, Date.now());
  const r = await deliver(s, { title: '🔔 bxai.one', body: s.lang === 'en' ? 'Test message, requested through Claude.' : 'Testnachricht, über Claude angefordert.', tag: 'test', url: '/' }, 300);
  return { sent: r.ok, ...(r.ok ? {} : { error: 'the push service refused the message' }) };
}

// ---------------------------------------------------------------- Schnittstelle

/** Bearbeitet /api/push/*; liefert false, wenn die Adresse nicht dazugehört. session: { sid, user } der Anfrage (accounts.js). */
export async function handlePush(req, res, url, session) {
  const p = url.pathname;
  if (!p.startsWith('/api/push/')) return false;
  if (!session) return send(res, 401, { error: 'Nicht angemeldet', code: 'AUTH' }), true;
  const { sid, user } = session;
  await ready;
  if (p === '/api/push/key' && req.method === 'GET') return send(res, 200, { key: vapid.pubB64, leads: LEADS }), true;
  if (req.method !== 'POST') return send(res, 405, { error: 'Nicht erlaubt' }), true;
  if (req.headers['x-fv'] !== '1') return send(res, 403, { error: 'Verboten' }), true;
  const b = await readBody(req);
  const endpoint = p === '/api/push/subscribe' ? b.subscription?.endpoint : b.endpoint;
  if (!goodEndpoint(endpoint)) throw fail(400, 'Ungültiges Gerät für Mitteilungen');
  const id = idOf(endpoint);
  let sub = db.subs.find((s) => s.id === id);

  const kind = b.kind === 'alerts' ? 'alerts' : 'cal';
  if (p === '/api/push/state') {
    // gehört das Gerät noch einem anderen Konto (vorher hier angemeldet), ist es für dieses Konto aus
    if (sub?.user !== user) return send(res, 200, { on: false, alerts: false }), true;
    if (sub.sid !== sid) { // (wieder) angemeldet: Mitteilungen gehören ab jetzt zu dieser Anmeldung
      sub.sid = sid;
      save();
    }
    return send(res, 200, { on: sub.cal !== false, lead: sub.lead, cur: sub.cur, alerts: sub.alerts !== false }), true;
  }
  if (p === '/api/push/subscribe') {
    const keys = b.subscription.keys;
    if (!goodKeys(keys)) throw fail(400, 'Ungültiges Gerät für Mitteilungen');
    const isNew = !sub;
    if (!sub) {
      const mine = db.subs.filter((s) => s.user === user);
      if (mine.length >= MAX_PER_USER) { // abgemeldetes, sonst ältestes Gerät dieses Kontos
        const old = mine.find((s) => !signedIn(s)) || mine[0];
        db.subs = db.subs.filter((s) => s !== old);
      }
      if (db.subs.length >= MAX_TOTAL) db.subs = db.subs.filter(signedIn);
      if (db.subs.length >= MAX_TOTAL) throw fail(429, 'Zu viele Geräte angemeldet');
      sub = { id, endpoint, created: Date.now() };
      db.subs.push(sub);
      console.log(`Push: Gerät von ${user} angemeldet (${new URL(endpoint).hostname})`);
    }
    // Gerät eines anderen Kontos (Abmelden/Anmelden auf demselben Gerät): Einstellungen nicht übernehmen
    const fresh = isNew || sub.user !== user;
    Object.assign(sub, {
      keys: { p256dh: keys.p256dh, auth: keys.auth },
      user,
      sid,
      tz: cleanTz(b.tz),
      lang: b.lang === 'en' ? 'en' : 'de',
      fails: 0,
    });
    if (kind === 'cal') Object.assign(sub, { cal: true, lead: cleanLead(b.lead), cur: cleanCur(b.cur), ...(fresh ? { alerts: true } : {}) });
    else Object.assign(sub, { alerts: true, ...(fresh ? { cal: false, lead: cleanLead(null), cur: [] } : {}) });
    await save();
    return send(res, 200, { on: sub.cal !== false, lead: sub.lead, cur: sub.cur, alerts: sub.alerts !== false }), true;
  }
  if (p === '/api/push/unsubscribe') {
    let keep = false;
    if (sub) {
      // nur eine Art ausschalten; ist die andere noch an, bleibt das Gerät angemeldet
      const other = kind === 'cal' ? sub.alerts !== false : sub.cal !== false;
      if (other && sub.user === user && b.kind !== 'all') {
        sub[kind] = false;
        keep = true;
      } else db.subs = db.subs.filter((s) => s !== sub);
      await save();
    }
    return send(res, 200, { on: false, keep }), true;
  }
  if (p === '/api/push/test') {
    if (sub?.user !== user) return send(res, 200, { ok: false, error: 'Mitteilungen sind auf diesem Gerät nicht eingeschaltet.' }), true;
    if (Date.now() - (testAt.get(id) || 0) < 10_000) throw fail(429, 'Bitte kurz warten');
    testAt.set(id, Date.now());
    const en = sub.lang === 'en';
    const r = await deliver(sub, kind === 'alerts' ? {
      title: '🔔 bxai.one',
      body: en ? 'Price alerts are on for this device. You will be notified as soon as one of your alerts triggers.'
        : 'Kursalarme sind auf diesem Gerät eingeschaltet. Du bekommst Bescheid, sobald einer deiner Alarme auslöst.',
      tag: 'test',
      url: '/',
    } : {
      title: '🔔 bxai.one',
      body: en ? 'Notifications are on. You will be alerted before every red event in the economic calendar.'
        : 'Mitteilungen sind eingeschaltet. Du bekommst vor jedem roten Termin im Wirtschaftskalender Bescheid.',
      tag: 'test',
      url: '/#kalender',
    }, 300);
    return send(res, 200, r), true;
  }
  return send(res, 404, { error: 'Nicht gefunden' }), true;
}
