// TradingView-Konto (Pflicht, siehe logincheck.js): mit Login liefert TradingView je nach Abo mehr Historie
// (und bei bezahlten Abos Echtzeitdaten über den „prodata“-Server).
//
// Zugangsdaten stehen NUR lokal in web/.env (wird nie ausgeliefert oder geloggt):
//   TV_SESSION=…        Cookie „sessionid“      ┐ empfohlen (funktioniert auch mit 2FA)
//   TV_SIGNATURE=…      Cookie „sessionid_sign“ ┘
// oder
//   TV_USERNAME=…       E-Mail oder Benutzername ┐ Anmeldung beim Start; ohne 2FA/Captcha
//   TV_PASSWORD=…                                ┘
// optional:
//   TV_SERVER=data|prodata   Websocket-Server (Standard: prodata bei bezahltem Abo, sonst data)
//   TV_MAX_BARS=40000        Obergrenze der Kerzen mit Login
//   TV_USER_AGENT=…          eigener Browser-User-Agent für die Anmeldung (Standard: installiertes Chrome)
//
// Die per Passwort erhaltenen Cookies werden in web/.tv-session.json gemerkt, damit nicht bei
// jedem Start neu angemeldet wird. Der Websocket-Token wird im Hintergrund erneuert, bevor er abläuft.

import fs from 'node:fs';
import path from 'node:path';
import { Buffer } from 'node:buffer';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';
import { getUser } from '@mathieuc/tradingview';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ENV_FILE = path.join(ROOT, '.env');
const SESSION_FILE = path.join(ROOT, '.tv-session.json');

export const ANON_MAX_BARS = 20000;
const TIMEOUT_MS = 20_000; // je Anfrage bei der Anmeldung: hängt sie, warten sonst alle Abrufe mit

// Einstellungen: Umgebungsvariablen, überschrieben von web/.env (wird bei Änderung neu gelesen).
let env = {};
let hasCookies = false;
let hasPassword = false;

function readEnv() {
  let file = {};
  if (fs.existsSync(ENV_FILE)) {
    try {
      file = parseEnv(fs.readFileSync(ENV_FILE, 'utf8'));
    } catch (e) {
      console.error('web/.env konnte nicht gelesen werden:', e.message);
    }
  }
  env = { ...process.env, ...file };
  hasCookies = !!env.TV_SESSION;
  hasPassword = !!(env.TV_USERNAME && env.TV_PASSWORD);
}
readEnv();

const state = {
  configured: hasCookies || hasPassword || !!readSessionFile(),
  credentials: hasCookies ? { session: env.TV_SESSION, signature: env.TV_SIGNATURE } : readSessionFile(),
  user: null, // { username, authToken, exp (ms), plan }
  error: null,
  refreshing: null,
};

// Wird aufgerufen, wenn ein neuer Websocket-Token da ist (laufende Live-Abos neu starten).
const renewListeners = new Set();
/** fn() bei jedem erneuerten Token aufrufen; liefert eine Funktion zum Abmelden. */
export function onRenew(fn) {
  renewListeners.add(fn);
  return () => renewListeners.delete(fn);
}

function readSessionFile() {
  try {
    const j = JSON.parse(fs.readFileSync(SESSION_FILE, 'utf8'));
    return j.session ? { session: j.session, signature: j.signature } : null;
  } catch {
    return null;
  }
}

function writeSessionFile(c) {
  try {
    fs.writeFileSync(SESSION_FILE, JSON.stringify({ session: c.session, signature: c.signature }), { mode: 0o600 });
  } catch (e) {
    console.error('TradingView-Sitzung konnte nicht gespeichert werden:', e.message);
  }
}

/** Ablaufzeit und Abo aus dem Websocket-Token (ein JWT; falls nicht, 1 h annehmen). */
function tokenInfo(token) {
  try {
    const claims = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString());
    return { exp: claims.exp ? claims.exp * 1000 : Date.now() + 3600_000, plan: typeof claims.plan === 'string' ? claims.plan : '' };
  } catch {
    return { exp: Date.now() + 3600_000, plan: '' };
  }
}

// ---------------------------------------------------------------------------------------------
// Anmeldung wie ein echter Browser: gleiche Kopfzeilen wie das lokal installierte Chrome, erst
// die Startseite laden (Cookies wie device_t sammeln), dann das Formular wie die Webseite senden.
// (Die Bibliothek schickt sonst „TWAPI/4.0“ als User-Agent.)

/** Hauptversion des installierten Chrome (passt dann zum echten Browser), sonst 157. */
function chromeMajor() {
  for (const dir of [
    path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Google', 'Chrome', 'Application'),
    path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Google', 'Chrome', 'Application'),
    path.join(process.env.LOCALAPPDATA || '', 'Google', 'Chrome', 'Application'),
  ]) {
    try {
      const v = fs.readdirSync(dir).map((n) => /^(\d+)\.\d+\.\d+\.\d+$/.exec(n)?.[1]).filter(Boolean).map(Number);
      if (v.length) return Math.max(...v);
    } catch {}
  }
  return 157;
}

function browserHeaders() {
  const major = chromeMajor();
  const ua = env.TV_USER_AGENT || `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36`;
  return {
    'user-agent': ua,
    'accept-language': 'de-DE,de;q=0.9,en-US;q=0.8,en;q=0.7',
    'accept-encoding': 'gzip, deflate, br, zstd',
    'sec-ch-ua': `"Chromium";v="${major}", "Google Chrome";v="${major}", "Not_A Brand";v="99"`,
    'sec-ch-ua-mobile': '?0',
    'sec-ch-ua-platform': '"Windows"',
  };
}

/** Minimaler Cookie-Speicher für die beiden Anfragen. */
class CookieJar {
  map = new Map();
  take(res) {
    for (const line of res.headers.getSetCookie?.() || []) {
      const m = /^\s*([^=;\s]+)=([^;]*)/.exec(line);
      if (m) this.map.set(m[1], m[2]);
    }
  }
  header() {
    return [...this.map].map(([k, v]) => `${k}=${v}`).join('; ');
  }
}

function authError(message, details) {
  const e = new Error(message);
  e.code = 'AUTH_ERROR';
  e.details = details;
  return e;
}

async function browserLogin(username, password) {
  const base = browserHeaders();
  const jar = new CookieJar();

  // 1) Startseite wie bei einem normalen Seitenaufruf laden
  const home = await fetch('https://www.tradingview.com/', {
    signal: AbortSignal.timeout(TIMEOUT_MS),
    headers: {
      ...base,
      accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8,application/signed-exchange;v=b3;q=0.7',
      'cache-control': 'max-age=0',
      'sec-fetch-dest': 'document',
      'sec-fetch-mode': 'navigate',
      'sec-fetch-site': 'none',
      'sec-fetch-user': '?1',
      'upgrade-insecure-requests': '1',
    },
  });
  jar.take(home);
  await home.arrayBuffer();
  // kurze, menschliche Pause zwischen Seitenaufruf und Absenden
  await new Promise((r) => setTimeout(r, 1500 + Math.random() * 2000));

  // 2) Anmeldeformular wie die Webseite selbst absenden
  const form = new URLSearchParams({ username, password, remember: 'on' });
  const res = await fetch('https://www.tradingview.com/accounts/signin/', {
    method: 'POST',
    signal: AbortSignal.timeout(TIMEOUT_MS),
    headers: {
      ...base,
      accept: '*/*',
      'content-type': 'application/x-www-form-urlencoded',
      origin: 'https://www.tradingview.com',
      referer: 'https://www.tradingview.com/',
      'sec-fetch-dest': 'empty',
      'sec-fetch-mode': 'cors',
      'sec-fetch-site': 'same-origin',
      'x-requested-with': 'XMLHttpRequest',
      ...(jar.map.size ? { cookie: jar.header() } : {}),
    },
    body: form.toString(),
  });
  jar.take(res);
  const text = await res.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw authError(`Unerwartete Antwort von TradingView (HTTP ${res.status})`, { status: res.status });
  }
  if (data.error) throw authError(String(data.error), data);
  if (!data.user) throw authError('Antwort ohne Benutzer', data);
  const session = jar.map.get('sessionid');
  if (!session) throw authError('TradingView hat kein Sitzungs-Cookie gesetzt', { status: res.status });
  return {
    username: data.user.username,
    authToken: String(data.user.auth_token || ''),
    session,
    signature: jar.map.get('sessionid_sign') || '',
  };
}

async function signIn() {
  if (!hasPassword) throw new Error('Keine gültige Sitzung und kein Passwort hinterlegt');
  const u = await browserLogin(env.TV_USERNAME, env.TV_PASSWORD);
  state.credentials = { session: u.session, signature: u.signature };
  writeSessionFile(state.credentials);
  return u;
}

async function refresh() {
  let u;
  try {
    if (!state.credentials) state.credentials = readSessionFile(); // evtl. inzwischen von Hand abgelegt
    if (!state.credentials) u = await signIn();
    else {
      try {
        u = await getUser(state.credentials, { signal: AbortSignal.timeout(TIMEOUT_MS) });
      } catch (e) {
        // Sitzung abgelaufen: mit Passwort neu anmelden (bei reinen Cookies geht das nicht; bei Netzproblemen hilft es nicht)
        if (!hasPassword || !isAuthError(e)) throw e;
        state.credentials = null;
        u = await signIn();
      }
    }
    const info = tokenInfo(u.authToken);
    const first = !state.user;
    const changed = state.user?.authToken !== u.authToken;
    state.user = { username: u.username, authToken: u.authToken, ...info };
    state.error = null;
    if (changed) for (const fn of renewListeners) setTimeout(fn, 0);
    if (first) console.log(`TradingView: angemeldet als ${u.username}${info.plan ? ` (Abo: ${info.plan})` : ''}`);
  } catch (e) {
    const code = e?.details?.code;
    // Nur das Netz hat geklemmt und der bisherige Token gilt noch: damit weiter (sonst fielen alle Live-Kurse auf den
    // Stand ohne Login zurück und die Verbindungen würden neu aufgebaut), Erneuern gleich noch einmal versuchen
    if (!isAuthError(e) && tokenValid()) {
      state.retryMs = 30_000;
      state.error = null;
      state.failedAt = Date.now();
      console.warn('TradingView: Token nicht erneuert –', e?.message || e);
      return;
    }
    state.user = null;
    // TradingView bremst Anmeldungen von Programmen: dann deutlich länger warten, sonst wird es schlimmer
    state.retryMs = code === 'rate_limit' ? 30 * 60_000 : 5 * 60_000;
    state.error =
      code === 'rate_limit' ? 'TradingView blockiert die Anmeldung vorübergehend (zu viele Versuche) – nächster Versuch in 30 Min.'
      : /captcha|robot/i.test(e?.details?.error || e?.message || '') ? 'TradingView verlangt ein Captcha – bitte Cookies (TV_SESSION/TV_SIGNATURE) nutzen'
      : /2fa|two.factor/i.test(code || '') ? 'Konto hat 2FA – bitte Cookies (TV_SESSION/TV_SIGNATURE) nutzen'
      : e?.code === 'AUTH_ERROR' ? 'Anmeldung abgelehnt: ' + (e?.details?.error || 'Daten falsch oder Sitzung abgelaufen')
      : e?.message || String(e);
    console.error('TradingView-Anmeldung fehlgeschlagen:', state.error, '– es geht ohne Login weiter.');
  }
}

const isAuthError = (e) => e?.code === 'AUTH_ERROR' || !!e?.details?.code;
/** Gilt der Token noch (mit etwas Vorsprung)? */
const tokenValid = () => !!state.user && state.user.exp - Date.now() > 20_000;

/**
 * Token holen bzw. erneuern, wenn er in weniger als 5 Minuten abläuft (gleichzeitige Aufrufe gebündelt).
 * Solange der bisherige noch gilt, wartet niemand auf das Erneuern.
 */
async function ensureToken() {
  if (!state.configured) return null;
  const fresh = state.user && state.user.exp - Date.now() > 5 * 60_000;
  if (!fresh) {
    // nach einem Fehlschlag erst nach einer Pause neu versuchen (state.retryMs)
    if (state.failedAt && Date.now() - state.failedAt < (state.retryMs || 5 * 60_000)) return tokenValid() ? state.user : null;
    if (!state.refreshing) {
      state.failedAt = 0;
      state.refreshing = refresh().finally(() => {
        state.refreshing = null;
        if (!state.user) state.failedAt = Date.now();
      });
    }
    if (!tokenValid()) await state.refreshing;
  }
  return state.user;
}

const paid = (plan) => !!plan && !/^(free|basic)$/i.test(plan);

/**
 * Verbindungsoptionen für die Datenfunktionen: { clientOptions: { authToken, server } } mit Login,
 * sonst {} (anonym).
 */
export async function connection() {
  const u = await ensureToken();
  if (!u) return {};
  const server = env.TV_SERVER === 'data' || env.TV_SERVER === 'prodata' ? env.TV_SERVER : paid(u.plan) ? 'prodata' : 'data';
  return { clientOptions: { authToken: u.authToken, server } };
}

/** Höchstzahl Kerzen je Abruf. */
export function maxBars() {
  if (!state.user) return ANON_MAX_BARS;
  const n = parseInt(env.TV_MAX_BARS, 10);
  return n >= 1000 && n <= 200_000 ? n : 40_000;
}

/** Status für die Oberfläche – ohne Cookies oder Token. */
export function status() {
  return {
    configured: state.configured,
    loggedIn: !!state.user,
    username: state.user?.username || null,
    plan: state.user?.plan || null,
    maxBars: maxBars(),
    error: state.error,
  };
}

// Beim Start anmelden und den Token danach im Hintergrund frisch halten.
if (state.configured) ensureToken();
setInterval(() => ensureToken(), 60_000).unref();

// Neue Cookies/Daten in web/.env übernehmen, ohne den Server neu zu starten.
const envSignature = () => [env.TV_SESSION, env.TV_SIGNATURE, env.TV_USERNAME, env.TV_PASSWORD].join('|');
let envSig = envSignature();
fs.watchFile(ENV_FILE, { interval: 3000 }, () => {
  readEnv();
  const sig = envSignature();
  if (sig === envSig) return; // nur Optionen geändert
  envSig = sig;
  state.configured = hasCookies || hasPassword || !!readSessionFile();
  state.credentials = hasCookies ? { session: env.TV_SESSION, signature: env.TV_SIGNATURE } : readSessionFile();
  state.user = null;
  state.error = null;
  state.failedAt = 0;
  console.log('web/.env geändert – melde neu an …');
  if (state.configured) ensureToken();
  else for (const fn of renewListeners) setTimeout(fn, 0); // zurück zu anonym
}).unref?.();

// Sitzung in web/.tv-session.json (von Hand oder per Anmeldung abgelegt) übernehmen, wenn sie sich ändert.
fs.watchFile(SESSION_FILE, { interval: 3000 }, () => {
  if (hasCookies) return; // Cookies in .env haben Vorrang
  const c = readSessionFile();
  if (!c || (c.session === state.credentials?.session && state.user)) return;
  state.credentials = c;
  state.configured = true;
  state.user = null;
  state.error = null;
  state.failedAt = 0;
  console.log('web/.tv-session.json geändert – melde mit der Sitzung an …');
  ensureToken();
}).unref?.();
