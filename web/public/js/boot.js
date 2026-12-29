// Start: erst anmelden (oder Konto erstellen), dann die Daten des Kontos vom Server holen und die App laden.
// Jedes Konto hat seinen eigenen Bereich im localStorage („fv.u.<name>.“) – so mischen sich Daten
// verschiedener Personen auf demselben Gerät nicht. Jede Änderung (Watchlist, Zeichnungen, Einstellungen …)
// geht gebündelt an den Server, damit sie auf jedem Gerät da ist.
import { setStoreScope, storeRemote, escapeHtml, CACHE_FULL } from './util.js';
import { lang, LANGS, rememberLang, t } from './i18n.js'; // setzt die Sprache der Seite
import { passkeySupported, loginOptions, passkeyLogin } from './passkey.js';

// Kennung dieses Fensters: der Server schickt eigene Änderungen nicht an den Absender zurück
const CID = Math.random().toString(36).slice(2) + Date.now().toString(36);
const API = { 'Content-Type': 'application/json', 'X-FV': '1', 'X-FV-Client': CID };
const LAST = 'fv.lastUser';
const scopeOf = (name) => 'fv.u.' + name.toLowerCase() + '.';
const limit = (ms) => AbortSignal.timeout?.(ms); // Zeitgrenze für fetch (sehr alte Browser: ohne)

// ---------------------------------------------------------------- Kurze Meldungen
let noteEl = null, noteTimer = 0;
/** Kurze Meldung unten auf der Seite (verschwindet nach ein paar Sekunden oder per Klick). */
export function notify(text, ms = 8000) {
  if (!noteEl) {
    noteEl = document.createElement('div');
    noteEl.className = 'fv-note';
    noteEl.setAttribute('role', 'status');
    noteEl.addEventListener('click', hideNote);
    document.body.append(noteEl);
  }
  noteEl.textContent = text;
  noteEl.classList.remove('out');
  noteEl.hidden = false;
  clearTimeout(noteTimer);
  noteTimer = setTimeout(hideNote, ms);
}
/** Meldung weich ausblenden (Animation .fv-note.out in style.css), danach verstecken. */
function hideNote() {
  if (!noteEl || noteEl.hidden) return;
  clearTimeout(noteTimer);
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (calm) { noteEl.hidden = true; return; }
  noteEl.classList.add('out');
  noteTimer = setTimeout(() => { noteEl.hidden = true; noteEl.classList.remove('out'); }, 200);
}

// ---------------------------------------------------------------- Sitzung beendet
// Nach der Anmeldung: meldet der Server bei einer Anfrage „nicht angemeldet“ (401 – auf einem anderen Gerät
// abgemeldet, Passwort geändert, Sitzung abgelaufen …), lädt die Seite neu und zeigt so die Anmeldung.
// Noch nicht gesendete Änderungen bleiben im Postausgang und gehen nach dem Anmelden raus.
let leaving = false; // Seite wird ohnehin gerade verlassen (abmelden, Konto löschen): nichts mehr auslösen
function sessionGone() {
  if (leaving) return;
  leaving = true;
  try { // nicht in einer Schleife neu laden, falls der Server sich widerspricht
    if (Date.now() - Number(sessionStorage.getItem('fv.reauth') || 0) < 15_000) return;
    sessionStorage.setItem('fv.reauth', String(Date.now()));
  } catch { /* ohne sessionStorage */ }
  location.reload();
}
function watchSession() {
  const orig = window.fetch.bind(window);
  const ownApi = (input) => {
    try {
      const u = new URL(typeof input === 'string' ? input : input?.url || String(input), location.href);
      return u.origin === location.origin && u.pathname.startsWith('/api/');
    } catch {
      return false;
    }
  };
  window.fetch = async (input, init) => {
    const r = await orig(input, init);
    if (r.status === 401 && ownApi(input)) sessionGone();
    return r;
  };
}

// ---------------------------------------------------------------- Sync zum Server
// Änderungen gehen gebündelt (1,2 s Pause) an den Server. Bis der Server sie bestätigt hat, liegen sie
// zusätzlich im „Postausgang“ auf dem Gerät (localStorage). Bricht das Senden ab – Seite neu geladen,
// während die Anfrage lief, Server kurz nicht erreichbar … –, schickt der nächste Start sie zuerst nach,
// bevor er den Stand vom Server holt. Sonst würde der alte Server-Stand die Änderung überschreiben.
// Jede Änderung hat eine Kennung (Fenster + laufende Nummer); der Server übernimmt jede nur einmal. Kommt
// eine Änderung doppelt an (z. B. aus dem Postausgang, obwohl sie beim Schließen doch noch ankam),
// überschreibt sie so keine neueren Änderungen von anderen Geräten.
// base: nur von selbst Aufgeräumtes (store.set mit auto) – der Stand davor als JSON. Hat das Konto inzwischen einen anderen,
// nimmt der Server die Änderung nicht an (skipped), und das Fenster holt sich den neuen Stand.
const pending = new Map(); // key -> { v, id, n, base? } (noch nicht gesendet)
const latestN = new Map(); // key -> Nummer der letzten Änderung in diesem Fenster
let seq = 0;
let timer = 0, sending = false;
let inflight = null; // { changes, ids }: gerade von flush() gesendet (gilt bis zur Antwort als „eigene“)
const sentNow = new Map(); // key -> id: von flushNow() gesendet, Antwort steht noch aus
let outboxKey = null; // localStorage-Schlüssel des Postausgangs (je Konto)
const OUTBOX_MAX_AGE = 3 * 24 * 3600 * 1000; // ältere, nie bestätigte Änderungen verwerfen

/** Postausgang: { changes: { key: value }, ids: { key: Kennung } } */
function readOutbox() {
  try {
    const o = JSON.parse(localStorage.getItem(outboxKey) || 'null');
    if (o && Date.now() - o.ts < OUTBOX_MAX_AGE) return { changes: o.changes || {}, ids: o.ids || {} };
  } catch { /* kaputter Eintrag */ }
  return { changes: {}, ids: {} };
}
function writeOutbox(box) {
  if (!outboxKey) return;
  try {
    if (Object.keys(box.changes).length) localStorage.setItem(outboxKey, JSON.stringify({ ts: Date.now(), changes: box.changes, ids: box.ids }));
    else localStorage.removeItem(outboxKey);
  } catch { /* Speicher voll: dann nur im Arbeitsspeicher */ }
}

function queue(key, value, base = null) {
  const n = ++seq, open = pending.get(key);
  const e = { v: value === undefined ? null : value, id: CID + '.' + n.toString(36), n, base: base === null ? null : open ? open.base : base };
  pending.set(key, e);
  latestN.set(key, n);
  if (e.base === null) { // Aufgeräumtes darf verloren gehen: es entsteht beim nächsten Öffnen neu
    const box = readOutbox();
    box.changes[key] = e.v;
    box.ids[key] = e.id;
    writeOutbox(box);
  }
  clearTimeout(timer);
  timer = setTimeout(flush, 1200);
}

/** [[key, { v, id, base }], …] -> { changes, ids, base } zum Senden */
function pack(entries) {
  const changes = {}, ids = {}, base = {};
  for (const [k, e] of entries) {
    changes[k] = e.v;
    if (e.id) ids[k] = e.id;
    if (e.base != null) base[k] = e.base;
  }
  return { changes, ids, base };
}
/** Hat der Server etwas nicht angenommen, weil es dort schon Neueres gibt? Dann den Stand holen. */
async function pullSkipped(r) {
  const j = r.ok ? await r.json().catch(() => null) : null;
  if (j?.skipped?.length) await pullAll();
}

/** Änderungen senden. Liefert die HTTP-Antwort (oder wirft bei Netzwerkfehler). */
function put({ changes, ids, base = {} }, keepalive) {
  const body = JSON.stringify({ changes, ids, ...(Object.keys(base).length ? { base } : {}) });
  // keepalive: die Anfrage läuft weiter, auch wenn die Seite gerade neu lädt (nur für kleine Anfragen).
  // Zeitgrenze: hängt sie im Funkloch fest, würde sonst bis zum Neuladen nichts mehr gespeichert
  return fetch('/api/userdata', { method: 'PUT', headers: API, body, keepalive: keepalive && body.length < 60_000, signal: limit(60_000) });
}

/** Bestätigte Änderungen aus dem Postausgang nehmen – nur, wenn dort noch genau diese Änderung liegt. */
function confirmed(changes, ids) {
  const box = readOutbox();
  let hit = false;
  for (const k of Object.keys(changes)) {
    if (k in box.changes && box.ids[k] === ids[k]) {
      delete box.changes[k];
      delete box.ids[k];
      hit = true;
    }
  }
  if (hit) writeOutbox(box);
}

/** Nicht angekommen: wieder vormerken – außer, es gibt inzwischen eine neuere Änderung desselben Schlüssels. */
function requeue(entries) {
  for (const [k, e] of entries) if (!pending.has(k) && latestN.get(k) === e.n) pending.set(k, e);
  clearTimeout(timer);
  timer = setTimeout(flush, 5000);
}

/** Der Server hat eine Änderung abgelehnt (413): sagen, warum – statt sie still zu verwerfen. */
async function reportRejected(r, key) {
  const j = await r.clone().json().catch(() => ({}));
  console.warn('Nicht gespeichert:', key || '', j.code || r.status);
  notify(j.code === 'FULL'
    ? t('Der Speicher des Kontos ist voll (15 MB) – die letzte Änderung wurde nicht gespeichert. Bitte nicht mehr benötigte Zeichnungen oder Listen löschen.')
    : t('Eine Änderung ist zu groß für den Server und wurde nicht gespeichert.'), 15_000);
}

/**
 * Ein Paket ist zu groß (Server: 413): einzeln senden, damit ein zu großer Eintrag nicht alle anderen
 * (z. B. die Watchlist) mit blockiert. Einträge, die allein zu groß sind, werden verworfen (mit Meldung).
 */
async function putEach(entries) {
  for (const entry of entries) {
    const one = pack([entry]);
    const r = await put(one, true);
    if (r.ok || r.status === 413 || r.status === 400) {
      if (r.status === 413) await reportRejected(r, entry[0]);
      else if (!r.ok) console.warn('Nicht gespeichert (ungültig):', entry[0]);
      confirmed(one.changes, one.ids);
    } else throw new Error(r.status);
  }
}

async function flush(keepalive = true) {
  clearTimeout(timer);
  if (!pending.size) return;
  if (sending) { // vorige Sendung läuft noch: gleich danach
    timer = setTimeout(flush, 1200);
    return;
  }
  const entries = [...pending];
  pending.clear();
  const p = pack(entries);
  let done = null;
  sending = true;
  inflight = p;
  try {
    const r = await put(p, keepalive);
    // abgemeldet (z. B. auf einem anderen Gerät): neu anmelden – die Änderungen liegen noch im Postausgang
    if (r.status === 401) return sessionGone();
    if (r.status === 413 && entries.length > 1) await putEach(entries);
    else if (!r.ok && r.status !== 413 && r.status !== 400) throw new Error(r.status);
    else {
      if (r.status === 413) await reportRejected(r, entries[0][0]);
      confirmed(p.changes, p.ids);
      done = r;
    }
  } catch {
    requeue(entries); // nicht angekommen: später nochmal
  } finally {
    sending = false;
    inflight = null;
  }
  if (done) pullSkipped(done).catch(() => {});
}
/** Seite wird verlassen/versteckt: alles Offene sofort senden – auch was gerade unterwegs ist (diese Anfrage
 *  bricht der Browser beim Neuladen evtl. ab). Was nicht ankommt, bleibt im Postausgang bzw. wird erneut
 *  vorgemerkt; was ankommt, gilt als erledigt (blockiert keine Änderungen anderer Geräte). */
function flushNow() {
  clearTimeout(timer);
  const entries = [...pending];
  pending.clear();
  const p = pack(entries);
  if (inflight) {
    p.base = { ...Object.fromEntries(Object.entries(inflight.base || {}).filter(([k]) => !(k in p.changes))), ...p.base };
    p.changes = { ...inflight.changes, ...p.changes };
    p.ids = { ...inflight.ids, ...p.ids };
  }
  const n = Object.keys(p.changes).length;
  if (!n) return;
  for (const [k, e] of entries) sentNow.set(k, e.id);
  put(p, true)
    .then((r) => {
      if (r.ok || r.status === 400 || (r.status === 413 && n === 1)) confirmed(p.changes, p.ids);
      else throw new Error(r.status); // auch 413 mit mehreren: flush() schickt sie dann einzeln
      setTimeout(() => pullSkipped(r).catch(() => {})); // nach finally
    })
    .catch(() => requeue(entries))
    .finally(() => {
      for (const [k, e] of entries) if (sentNow.get(k) === e.id) sentNow.delete(k);
    });
}
addEventListener('pagehide', flushNow);
document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && flushNow());

// ---------------------------------------------------------------- Live: Änderungen von anderen Geräten
/** Eigene Änderung, die der Server noch nicht sicher hat? */
const unsettled = (k) => pending.has(k) || !!(inflight && k in inflight.changes) || sentNow.has(k);
/**
 * Werte vom Server übernehmen; noch nicht bestätigte eigene Änderungen haben Vorrang.
 * Vollständiger Stand (Abfrage): `since` = Änderungsnummer beim Absenden der Abfrage, `open` = damals noch
 * unbestätigte Schlüssel – deren Server-Wert kann älter sein als der eigene.
 */
function applyRemote(changes, since = Infinity, open = null) {
  for (const [k, v] of Object.entries(changes || {})) {
    const own = pending.get(k);
    if (own && own.base != null && !open && !(inflight && k in inflight.changes) && !sentNow.has(k)) pending.delete(k); // nur Aufgeräumtes: verfällt
    if (unsettled(k) || open?.has(k) || (latestN.get(k) || 0) > since) continue;
    storeRemote(k, v);
  }
}
/** Ganzen Stand vom Server holen und übernehmen (nach Unterbrechungen). Wirft, wenn er nicht ankommt. */
async function pullAll() {
  const since = seq;
  const open = new Set([...pending.keys(), ...(inflight ? Object.keys(inflight.changes) : []), ...sentNow.keys()]);
  applyRemote(await fetchData(), since, open); // 401 (abgemeldet): watchSession lädt die Seite neu
}

/** Live-Kanal zum Server. Nach einer Unterbrechung (Funkloch, Handy im Standby) wird der volle Stand
 *  nachgeladen, damit nichts verpasst wird. */
function startLive() {
  if (typeof EventSource === 'undefined') return;
  let first = true;
  const open = () => {
    const es = new EventSource('/api/userdata/events?cid=' + encodeURIComponent(CID));
    es.onmessage = (e) => {
      try {
        applyRemote(JSON.parse(e.data).changes);
      } catch { /* kaputte Nachricht */ }
    };
    es.onopen = () => {
      if (first) return (first = false);
      pullAll().catch(() => {}); // nächster Versuch beim nächsten Verbinden
    };
    // Sitzung beendet (anderswo abgemeldet, Passwort geändert, Konto gelöscht): neu anmelden
    es.addEventListener('logout', () => {
      es.close();
      sessionGone();
    });
    es.onerror = () => {
      if (es.readyState !== EventSource.CLOSED) return; // der Browser verbindet selbst neu
      // abgewiesen (abgemeldet, zu viele Fenster …): Anmeldung prüfen (401 lädt neu), später nochmal versuchen
      fetch('/api/auth/me', { headers: { 'X-FV': '1' } }).catch(() => {});
      if (!leaving) setTimeout(open, 60_000);
    };
  };
  open();
  // zurück in die App (Handy aus dem Standby): Stand abgleichen, falls die Verbindung still weg war
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') pullAll().catch(() => {});
  });
}

/**
 * Mit dem Stand auf dem Gerät gestartet (Server war weg): sobald er wieder antwortet, noch nicht angekommene Änderungen
 * senden, den Stand abgleichen und den Live-Kanal öffnen. Ohne das liefe die Seite bis zum Neuladen mit alten Daten weiter.
 */
function syncWhenBack() {
  let busy = false, done = false;
  const attempt = async () => {
    if (busy || done || leaving) return;
    busy = true;
    try {
      const me = await whoAmI();
      if (!me) return sessionGone();
      if (me.user.toLowerCase() !== currentUser.toLowerCase()) return location.reload(); // inzwischen ein anderes Konto
      isAdmin = !!me.admin;
      await sendOutbox();
      await pullAll();
      done = true;
      clearInterval(iv);
      startLive();
    } catch { /* noch weg: nächster Versuch */ } finally {
      busy = false;
    }
  };
  const iv = setInterval(attempt, 8000);
  addEventListener('online', attempt);
  attempt();
}

const logoutHooks = new Set();
/** fn() beim Abmelden ausführen, wenn alles auf dem Server ist (z. B. Dateien des Kontos von diesem Gerät entfernen). */
export const onLogout = (fn) => { logoutHooks.add(fn); };

/** Abmelden: offene Änderungen senden, Sitzung beenden, neu laden (zeigt die Anmeldung). */
export async function logout() {
  for (let i = 0; i < 50 && sending; i++) await new Promise((r) => setTimeout(r, 100)); // laufende Sendung abwarten
  await flush();
  leaving = true;
  const r = await fetch('/api/auth/logout', { method: 'POST', headers: API }).catch(() => null);
  // Auf dem Gerät bleibt nichts vom Konto zurück (gemeinsam benutzter Rechner) – außer, es ist noch nicht alles angekommen
  if (r?.ok && !pending.size && !Object.keys(readOutbox().changes).length) {
    clearCache(currentUser);
    for (const fn of logoutHooks) await fn().catch(() => {});
  }
  localStorage.removeItem(LAST);
  location.reload();
}
export let currentUser = null;
export let isAdmin = false; // Rolle „admin“ (Server); das Admin-Panel selbst gibt es nur unter /admin

// ---------------------------------------------------------------- Konto verwalten (account.js)
/** POST an /api/auth/… -> { ok, status, data } (wirft nur, wenn der Server nicht erreichbar ist). */
export async function accountPost(path, body = {}) {
  const r = await fetch('/api/auth/' + path, { method: 'POST', headers: API, body: JSON.stringify(body) });
  return { ok: r.ok, status: r.status, data: await r.json().catch(() => ({})) };
}
/** Konto gelöscht: Daten dieses Kontos vom Gerät entfernen und neu laden (zeigt die Anmeldung). */
export function leaveDeletedAccount() {
  leaving = true;
  clearTimeout(timer);
  pending.clear();
  if (currentUser) clearCache(currentUser);
  localStorage.removeItem(outboxKey);
  localStorage.removeItem(LAST);
  location.reload();
}
/** Gleich wird gelöscht: Meldungen „abgemeldet“ vom Server lösen dann kein Neuladen aus (das macht leaveDeletedAccount). */
export const leavingSoon = (on) => { leaving = on; };

/**
 * Alle Schlüssel im localStorage als feste Liste. Zum Löschen immer erst die Liste holen: Chrome ändert beim
 * Löschen die Reihenfolge, eine Schleife über localStorage.key(i) überspringt dann Einträge.
 */
function storageKeys() {
  const keys = [];
  for (let i = 0; i < localStorage.length; i++) keys.push(localStorage.key(i));
  return keys.filter((k) => k != null);
}

// ---------------------------------------------------------------- Zwischenspeicher des Kontos auf diesem Gerät
// Die Marke CACHE_FULL steht nur dabei, wenn alles hineingepasst hat. Mit einem lückenhaften Stand darf die App nicht
// starten: Sie legt fehlende Listen mit Standardwerten neu an, speichert sie – und überschriebe so die echten auf dem Server.
function clearCache(user) {
  const prefix = scopeOf(user);
  for (const k of storageKeys()) if (k.startsWith(prefix)) localStorage.removeItem(k);
}
function writeCache(user, data) {
  const prefix = scopeOf(user);
  try {
    clearCache(user);
    for (const [k, v] of Object.entries(data)) localStorage.setItem(prefix + k, JSON.stringify(v));
    localStorage.setItem(prefix + CACHE_FULL, '1');
  } catch { /* Speicher voll oder gesperrt: nur der Zwischenspeicher fehlt, nicht die App */ }
}
/** Vollständiger Stand des Kontos auf diesem Gerät oder null. */
function readCache(user) {
  const prefix = scopeOf(user);
  try {
    if (localStorage.getItem(prefix + CACHE_FULL) == null) return null;
    const data = {};
    for (const k of storageKeys()) if (k.startsWith(prefix) && k !== prefix + CACHE_FULL) data[k.slice(prefix.length)] = JSON.parse(localStorage.getItem(k));
    return data;
  } catch {
    return null; // kaputter Eintrag: lieber auf den Server warten
  }
}

// ---------------------------------------------------------------- Daten des Geräts ohne Konto
const GLOBAL = new Set(['fv.lang', LAST]);
function guestData() {
  const out = {};
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (!k?.startsWith('fv.') || k.startsWith('fv.u.') || GLOBAL.has(k)) continue;
    try {
      out[k.slice(3)] = JSON.parse(localStorage.getItem(k));
    } catch { /* kaputter Eintrag */ }
  }
  return out;
}

// ---------------------------------------------------------------- Anmeldebildschirm
// Anmelden und Konto erstellen sind immer auf Englisch (unabhängig von der Spracheinstellung).
// Fehlermeldungen des Servers (accounts.js) kommen auf Deutsch und werden über ihren Code übersetzt.
const AUTH_ERRORS = {
  NAME: 'Username: 3–32 characters, letters, digits, _ . - only',
  NAME_RESERVED: 'This username is not allowed – please choose another one',
  PASSWORD: 'Password: at least 6 characters',
  TAKEN: 'This username is already taken',
  LIMIT: 'Too many attempts – please try again in a few minutes',
  REG_LIMIT: 'Too many new accounts from this network – please try again later',
  REG_FULL: 'No new accounts are accepted today – please try again tomorrow',
  BUSY: 'The server is busy – please try again in a moment',
  WRONG: 'Wrong username or password',
  PASSKEY_UNKNOWN: 'This passkey is not set up here (anymore) – please sign in with your password',
  PASSKEY: 'Passkey sign-in failed – please try again or use your password',
};
function loginScreen() {
  return new Promise((resolve) => {
    const guest = guestData();
    const hasGuest = Object.keys(guest).length > 0;
    const el = document.createElement('div');
    el.className = 'auth';
    el.lang = 'en';
    // Im Hintergrund dreht sich das 3D-ASCII-Logo (splash.js); das Formular wird in .auth-box neu gezeichnet
    el.innerHTML = '<pre class="auth-bg" aria-hidden="true"></pre><div class="auth-box"></div>';
    const box = el.querySelector('.auth-box');
    document.body.append(el);
    const stopLogo = window.bxLogo?.spin(el.querySelector('.auth-bg')) || (() => {});
    let mode = 'login';
    const render = (err = '') => {
      const reg = mode === 'register';
      const keepName = el.querySelector('[name="name"]')?.value || ''; // eingegebenen Namen beim Neuzeichnen behalten
      box.innerHTML = `
        <form class="auth-card" novalidate>
          <div class="brand-text auth-brand"><span class="bx-word"><b>bx</b><i>ai</i><small>.one</small></span></div>
          <h1>${reg ? 'Create account' : 'Sign in'}</h1>
          <p class="auth-sub">${reg ? 'Your watchlists, drawings and settings are saved to your account.' : 'Sign in to load your data.'}</p>
          <label>Username<input name="name" autocomplete="username" autocapitalize="none" spellcheck="false" required maxlength="32"></label>
          <label>Password<input name="password" type="password" autocomplete="${reg ? 'new-password' : 'current-password'}" required></label>
          ${reg ? `<label>Repeat password<input name="password2" type="password" autocomplete="new-password" required></label>` : ''}
          ${reg && hasGuest ? `<label class="auth-check"><input type="checkbox" name="takeOver" checked><span>Keep the existing data from this device (watchlists, drawings …)</span></label>` : ''}
          <div class="auth-err" role="alert">${escapeHtml(err)}</div>
          <button type="submit" class="auth-go">${reg ? 'Create account' : 'Sign in'}</button>
          ${!reg && passkeySupported() ? `<button type="button" class="auth-passkey"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><path d="M4 8V6a2 2 0 012-2h2M16 4h2a2 2 0 012 2v2M20 16v2a2 2 0 01-2 2h-2M8 20H6a2 2 0 01-2-2v-2"/><path d="M9 9v1.5M15 9v1.5M12 9v4l-1 .5M9.5 16c1.5 1 3.5 1 5 0"/></svg><span>Sign in with Face ID / passkey</span></button>` : ''}
          <button type="button" class="auth-switch">${reg ? 'I already have an account' : 'Create a new account'}</button>
        </form>`;
      const nameIn = el.querySelector('[name="name"]');
      nameIn.value = keepName;
      (keepName ? el.querySelector('[name="password"]') : nameIn).focus();
    };
    render();
    el.addEventListener('keydown', (e) => e.stopPropagation()); // Tippen öffnet sonst evtl. die Symbolsuche
    const done = (j) => {
      clearInterval(pkTimer);
      stopLogo();
      el.remove();
      isAdmin = !!j.admin;
      resolve(j.user);
    };
    // Passkey (Face ID …): Optionen vorab holen – Safari fragt das Gerät nur direkt nach dem Tipp, nicht nach einer
    // Wartezeit auf den Server. Eine Challenge gilt 5 Minuten, daher alle 4 Minuten eine neue.
    let pk = null, pkTimer = 0, pkBusy = false;
    const prefetch = () => loginOptions().then((o) => { pk = { o, at: Date.now() }; }, () => { pk = null; });
    if (passkeySupported()) {
      prefetch();
      pkTimer = setInterval(prefetch, 4 * 60_000);
    }
    el.addEventListener('click', async (e) => {
      if (e.target.closest('.auth-passkey')) {
        if (pkBusy) return;
        pkBusy = true;
        const btn = e.target.closest('.auth-passkey');
        btn.disabled = true;
        try {
          const o = pk && Date.now() - pk.at < 4.5 * 60_000 ? pk.o : await loginOptions();
          pk = null;
          const r = await passkeyLogin(o);
          if (r.ok) return done(r.data);
          prefetch();
          render(AUTH_ERRORS[r.data.code] || AUTH_ERRORS.PASSKEY);
        } catch (err) {
          prefetch();
          // abgebrochen oder Zeit abgelaufen: kein Fehler, nur zurück zum Formular
          if (err?.name === 'NotAllowedError' || err?.name === 'AbortError') render('');
          else render(AUTH_ERRORS[err?.code] || AUTH_ERRORS.PASSKEY);
        } finally {
          pkBusy = false;
        }
        return;
      }
      if (!e.target.closest('.auth-switch')) return;
      mode = mode === 'login' ? 'register' : 'login';
      render();
    });
    el.addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = e.target;
      const field = (n) => f.elements.namedItem(n); // nicht f.name: das ist der Name des Formulars selbst
      const name = field('name').value.trim(), password = field('password').value;
      if (!name || !password) return render('Please enter username and password.');
      if (mode === 'register' && password !== field('password2').value) return render('The passwords do not match.');
      const go = f.querySelector('.auth-go');
      go.disabled = true;
      go.textContent = 'One moment …';
      const body = { name, password };
      if (mode === 'register' && field('takeOver')?.checked) body.data = guest;
      try {
        const r = await fetch('/api/auth/' + mode, { method: 'POST', headers: API, body: JSON.stringify(body) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) {
          return render(AUTH_ERRORS[j.code] || (r.status >= 500 ? 'Server error – please try again' : 'Something went wrong'));
        }
        done(j);
      } catch {
        render('Server not reachable.');
      }
    });
  });
}

// ---------------------------------------------------------------- Start
const httpError = (r) => Object.assign(new Error('HTTP ' + r.status), { status: r.status });
/** Wer ist angemeldet? { user, admin } oder null (niemand). Wirft, wenn der Server nicht richtig antwortet (z. B. 502 beim Neustart). */
async function whoAmI() {
  const r = await fetch('/api/auth/me', { headers: { 'X-FV': '1' }, signal: limit(12_000) });
  if (r.status === 401) return null;
  const j = r.ok ? await r.json() : null;
  if (!j?.user) throw httpError(r);
  return j;
}
/** Alle Daten des Kontos vom Server. Wirft, wenn sie nicht vollständig ankommen. */
async function fetchData() {
  const r = await fetch('/api/userdata', { headers: { 'X-FV': '1' }, signal: limit(60_000) });
  const j = r.ok ? await r.json() : null;
  if (!j?.data || typeof j.data !== 'object') throw httpError(r);
  return j.data;
}
/** Nicht bestätigte Änderungen vom letzten Mal nachsenden (mit Kennung: schon angekommene übernimmt der Server nicht noch einmal). */
async function sendOutbox() {
  const box = readOutbox();
  const keys = Object.keys(box.changes);
  if (!keys.length) return;
  try {
    const r = await put(box, false);
    if (r.status === 413 && keys.length > 1) await putEach(keys.map((k) => [k, { v: box.changes[k], id: box.ids[k] }]));
    else if (r.ok || r.status === 413 || r.status === 400) {
      if (r.status === 413) await reportRejected(r, keys[0]);
      confirmed(box.changes, box.ids);
    }
  } catch { /* bleibt im Postausgang, nächster Versuch beim nächsten Start */ }
}
/** Hinweis zeigen und fn alle paar Sekunden neu versuchen, bis der Server antwortet. 401 (nicht mehr angemeldet) wirft gleich. */
async function untilServer(fn) {
  const el = document.createElement('div');
  el.className = 'auth';
  el.setAttribute('role', 'status');
  el.innerHTML = `<div class="auth-box"><div class="auth-card">
    <div class="brand-text auth-brand"><span class="bx-word"><b>bx</b><i>ai</i><small>.one</small></span></div>
    <h1>${escapeHtml(t('Server nicht erreichbar'))}</h1>
    <p class="auth-sub">${escapeHtml(t('Es wird gleich noch einmal versucht. Deine Daten sind sicher gespeichert.'))}</p>
  </div></div>`;
  document.body.append(el);
  for (let i = 0; ; i++) {
    await new Promise((r) => {
      const go = () => { clearTimeout(timer2); removeEventListener('online', go); r(); };
      const timer2 = setTimeout(go, i < 5 ? 2000 : 5000);
      addEventListener('online', go);
    });
    try {
      const v = await fn();
      el.remove();
      return v;
    } catch (e) {
      if (e?.status === 401) throw e;
    }
  }
}

/** App laden. Kommt die Datei nicht an (Netz kurz weg, Seite noch aus einer alten Fassung): neu laden, statt leer stehen zu bleiben. */
async function loadApp() {
  try {
    await import('./main.js');
  } catch (e) {
    let last = Infinity;
    try {
      last = Number(sessionStorage.getItem('fv.reload') || 0);
      sessionStorage.setItem('fv.reload', String(Date.now()));
    } catch { /* ohne sessionStorage: nicht neu laden */ }
    if (Date.now() - last < 30_000 || last === Infinity) throw e; // eben erst neu geladen: nicht in einer Schleife
    location.reload();
    await new Promise(() => {}); // bis dahin nichts weiter tun
  }
}

async function start() {
  let me = null;
  let offline = false; // Server nicht erreichbar: mit dem Stand auf dem Gerät weiter
  try {
    me = await whoAmI();
  } catch {
    let last = null;
    try { last = localStorage.getItem(LAST); } catch { /* kein Speicher */ }
    if (last && readCache(last)) (me = { user: last }), (offline = true);
    else me = await untilServer(whoAmI); // nichts auf dem Gerät: warten, statt leer oder mit der Anmeldung zu starten
  }
  isAdmin = !!me?.admin;
  const user = me?.user ?? await loginScreen();

  const prefix = scopeOf(user);
  outboxKey = 'fv.outbox.' + user.toLowerCase();
  let data = null;
  if (!offline) {
    // erst nicht bestätigte Änderungen vom letzten Mal nachsenden, dann den Stand holen
    await sendOutbox();
    try {
      for (let i = 0; !data; i++) {
        try {
          data = await fetchData();
        } catch (e) {
          if (e?.status === 401 || i >= 2) throw e;
          await new Promise((r) => setTimeout(r, 600 * (i + 1))); // kurzer Aussetzer: gleich noch einmal
        }
      }
    } catch (e) {
      // Ohne die echten Daten nie leer starten (siehe writeCache): Stand auf dem Gerät nehmen oder warten
      if (e?.status === 401) return location.reload();
      if (readCache(user)) offline = true;
      else {
        try {
          data = await untilServer(fetchData);
        } catch {
          return location.reload(); // inzwischen abgemeldet
        }
      }
    }
    if (data) writeCache(user, data); // Server = maßgeblich
  }
  data ??= readCache(user);
  if (!data) return location.reload(); // kann nur passieren, wenn der Speicher eben geleert wurde: nie leer starten
  try { localStorage.setItem(LAST, user); } catch { /* Speicher voll: nur der Start ohne Server geht dann nicht */ }
  currentUser = user;
  watchSession();
  setStoreScope(prefix, queue, data);
  // Sprache des Kontos: hat Vorrang vor der des Browsers (einmal neu laden, wenn sie abweicht);
  // hat das Konto noch keine, die aktuelle übernehmen
  if (data.lang in LANGS) {
    if (data.lang !== lang && rememberLang(data.lang)) return location.reload();
  } else queue('lang', lang);
  // Sprache auf einem anderen Gerät geändert: fürs nächste Öffnen merken (nicht mitten in der Arbeit neu laden)
  addEventListener('fv-store', (e) => {
    if (e.detail.key !== 'lang') return;
    try {
      const l = JSON.parse(localStorage.getItem(prefix + 'lang'));
      if (l in LANGS) rememberLang(l);
    } catch { /* ignorieren */ }
  });
  await loadApp();
  if (!offline) return startLive();
  notify(t('Server gerade nicht erreichbar – gezeigt wird der letzte Stand auf diesem Gerät.'));
  syncWhenBack();
}

start();
