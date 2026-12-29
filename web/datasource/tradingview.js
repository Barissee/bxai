// Datenquelle: TradingView (inoffiziell, über @mathieuc/tradingview).
// Nur diese Datei hängt von TradingView ab. Für eine andere Quelle (Binance, Broker …)
// eine Datei mit denselben Funktionen schreiben und in server.js austauschen.
//
// Format einer Kerze überall: { time (Unix-Sekunden, Balkenbeginn), open, high, low, close, volume }

import { getCandles, watchCandles, watchQuotes, getQuotes, getSymbolInfo } from '@mathieuc/tradingview/data';
import { TradingViewClient } from '@mathieuc/tradingview';
import { connection, maxBars, onRenew, status as accountStatus } from './tv-account.js';

// ---------------------------------------------------------------- Gemeinsame Verbindungen
// Ohne `client` öffnet die Bibliothek für JEDEN Abruf (Kerzen, Kurse, Symbolinfo, Live-Abo) eine eigene
// WebSocket-Verbindung. Mit mehreren Nutzern gleichzeitig sind das schnell Dutzende Verbindungen pro
// Sekunde – TradingView sperrt dann mit „429 Too Many Requests“. Deshalb laufen alle Abrufe über wenige
// dauerhafte Verbindungen (Sitzungen werden darüber gebündelt). Fällt eine weg, wird sie beim nächsten
// Abruf neu aufgebaut; nach einem 429 erst nach einer Wartezeit (steigend bis 2 Minuten).
//
// TradingView erlaubt je Konto nur wenige Verbindungen gleichzeitig (eigene Browser-Fenster und die App zählen mit).
// Darüber kommt „user connections limit reached“ und die Verbindung wird geschlossen. Deshalb:
//  * nur TV_POOL (Standard 2) Verbindungen – Platz für die eigene Nutzung von TradingView
//  * neuer Token (etwa stündlich): auf den offenen Verbindungen erneuern (set_auth_token) statt alle zu schließen und
//    neu zu öffnen – sonst zählt TradingView kurz alte und neue zusammen
//  * Verbindung abgelehnt: eine Weile keine neue öffnen und solange über die übrigen offenen weitermachen
//  * einmalige Abrufe (Kerzen, Symbolinfo, Kurse), denen die Verbindung wegbricht, einmal über eine andere wiederholen
const POOL_SIZE = Number(process.env.TV_POOL) || 2;
const pool = [];
let poolKey = null, rr = 0;
let coolUntil = 0, coolStep = 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const errText = (e) => `${e?.message || ''} ${e?.cause?.message || ''} ${e?.cause?.cause?.message || ''}`;
/** Verbindungslimit des Kontos erreicht? */
export const isConnLimit = (e) => /connections limit/i.test(errText(e));

function openClient(opts) {
  const c = new TradingViewClient({ ...opts });
  const born = Date.now();
  let limited = null;
  c.on('error', (e) => {
    if (/429/.test(errText(e))) limited = 'zu viele Verbindungsversuche (429)';
    else if (isConnLimit(e)) limited = 'Verbindungslimit des Kontos erreicht';
  });
  c.on('ready', () => { coolStep = 0; });
  c.on('close', () => {
    if (limited) {
      coolStep = Math.min(coolStep + 1, 6);
      coolUntil = Date.now() + Math.min(120_000, 2000 * 2 ** coolStep);
      const others = pool.filter((x) => x && x !== c && !x.isClosed).length;
      console.warn(`TradingView: ${limited} – neue Verbindung erst in ${Math.round((coolUntil - Date.now()) / 1000)} s` +
        (others ? `, bis dahin über ${others === 1 ? 'die andere' : `die ${others} anderen`}` : ''));
    } else if (Date.now() - born < 3000) coolUntil = Math.max(coolUntil, Date.now() + 2000); // sofort wieder zu: kurz warten
  });
  return c;
}

/** Konto (user_id) im TradingView-Token, sonst null. */
function tokenUser(token) {
  try {
    return JSON.parse(Buffer.from(String(token).split('.')[1], 'base64url').toString('utf8')).user_id ?? null;
  } catch {
    return null;
  }
}

/** Verbindungsoptionen für einen Abruf: eine der gemeinsamen Verbindungen (statt einer neuen). */
async function shared() {
  const conn = await connection();
  const opts = conn.clientOptions || {};
  const key = JSON.stringify(opts);
  if (key !== poolKey) {
    const prev = poolKey ? JSON.parse(poolKey) : {};
    const sameUser = prev.authToken && opts.authToken && prev.server === opts.server && tokenUser(prev.authToken) != null
      && tokenUser(prev.authToken) === tokenUser(opts.authToken);
    if (sameUser) {
      // nur ein frischer Token desselben Kontos: auf den offenen Verbindungen erneuern
      for (const c of pool) {
        if (!c || c.isClosed) continue;
        try { c.send('set_auth_token', [opts.authToken]); } catch { c.close(); }
      }
    } else for (const c of pool.splice(0)) c?.close(); // anderes Konto oder ohne Login: neu verbinden
    poolKey = key;
  }
  const i = rr++ % POOL_SIZE;
  if (!pool[i] || pool[i].isClosed) {
    // TradingView bremst gerade: über eine noch offene Verbindung weiter, statt zu warten
    const open = pool.find((c) => c && !c.isClosed);
    if (Date.now() < coolUntil && open) return { client: open };
    if (Date.now() < coolUntil) await sleep(coolUntil - Date.now());
    if (!pool[i] || pool[i].isClosed) pool[i] = openClient(opts);
  }
  return { client: pool[i] };
}

// Verbindung während eines einmaligen Abrufs weggebrochen (Verbindungslimit, getrennt): einmal wiederholen
const CONN_LOST = new Set(['PROTOCOL_ERROR', 'DISCONNECTED', 'CONNECTION_ERROR']);
/** fn(conn) mit einer Verbindung aus dem Pool; bricht sie weg, nach 1 s einmal mit einer anderen. */
async function viaPool(fn) {
  try {
    return await fn(await shared());
  } catch (e) {
    if (!CONN_LOST.has(e?.code) && !isConnLimit(e)) throw e;
    await sleep(1000);
    return fn(await shared());
  }
}

// Mit TradingView-Login (web/.env, siehe tv-account.js) laufen alle Abrufe über das Konto.
export { maxBars, accountStatus, onRenew };

// ---------------------------------------------------------------- Viele Nutzer gleichzeitig
// Damit 1000 Besucher nicht 1000-mal dasselbe bei TradingView abfragen:
//  * höchstens TV_PARALLEL Abrufe gleichzeitig, der Rest wartet in einer Schlange (voll -> BUSY)
//  * Kerzen werden kurz zwischengespeichert; gleiche Anfragen, die gleichzeitig kommen, teilen sich einen Abruf
//  * Live-Kerzen und Live-Kurse: EIN Abo je Symbol/Zeitrahmen bei TradingView, verteilt an alle Zuschauer
const TV_PARALLEL = Number(process.env.TV_PARALLEL) || 6;
const TV_QUEUE_MAX = Number(process.env.TV_QUEUE) || 400;
let tvActive = 0;
const tvQueue = [];
function tvNext() {
  while (tvActive < TV_PARALLEL && tvQueue.length) {
    const { fn, resolve, reject } = tvQueue.shift();
    tvActive++;
    Promise.resolve().then(fn).then(resolve, reject).finally(() => { tvActive--; tvNext(); });
  }
}
/** fn() ausführen, sobald ein Platz frei ist. */
function tvLimit(fn) {
  if (tvQueue.length >= TV_QUEUE_MAX) {
    return Promise.reject(Object.assign(new Error('Server ist gerade ausgelastet – bitte gleich noch einmal versuchen.'), { code: 'BUSY' }));
  }
  return new Promise((resolve, reject) => { tvQueue.push({ fn, resolve, reject }); tvNext(); });
}

/** Wie lange Kerzen-Historie wiederverwendet wird (die laufende Kerze kommt ohnehin live über /ws).
 *  Kürzer als eine Kerze: was beim Abruf noch lief, ist dann die vorige oder laufende Kerze, und die
 *  schickt jede Live-Meldung mit. */
function candleTtl(tf) {
  const m = /^(\d*)([SDWM]?)$/.exec(String(tf)) || [];
  if (m[2] === 'S') return Math.min(2_000, Number(m[1] || 1) * 500);
  if (!m[2]) return Number(m[1] || 1) <= 15 ? 10_000 : 30_000;
  return 120_000;
}
const CANDLE_CACHE_BARS = Number(process.env.TV_CACHE_BARS) || 1_500_000; // ~150 MB
const candleCache = new Map(); // symbol|tf|session|adjust -> { at, count, bars } und/oder { pending, pendingCount }
let cachedBars = 0;
function storeCandles(key, entry) {
  const old = candleCache.get(key);
  if (old?.bars) cachedBars -= old.bars.length;
  candleCache.delete(key); // ans Ende = zuletzt benutzt
  candleCache.set(key, entry);
  if (entry.bars) cachedBars += entry.bars.length;
  for (const [k, e] of candleCache) {
    if (cachedBars <= CANDLE_CACHE_BARS) break;
    if (e.pending || k === key) continue;
    cachedBars -= e.bars?.length || 0;
    candleCache.delete(k);
  }
}
/** Zeitpunkt des Abrufs bei TradingView (ms) unsichtbar an die Kerzenliste hängen: wer sie aus dem
 *  Zwischenspeicher bekommt, kann so erkennen, wie alt der Stand ist (Abgleich mit Live-Kerzen). */
function stamp(bars, at) {
  if (Array.isArray(bars) && at != null) Object.defineProperty(bars, 'fetchedAt', { value: at, configurable: true });
  return bars;
}
/** count Kerzen aus einem größeren Abruf; hatte das Symbol weniger, alle. */
const tail = (bars, count) => (bars.length > count ? stamp(bars.slice(-count), bars.fetchedAt) : bars);

/** Gleichzeitige gleiche Abrufe (Symbolinfo, Suche …) nur einmal ausführen. */
const inflight = new Map();
function once(key, fn) {
  if (inflight.has(key)) return inflight.get(key);
  const p = fn().finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}

/**
 * Handelssitzungen, die TradingView kennt (welche ein Symbol hat, steht in symbolInfo().sessions):
 *   regular    normale Börsenzeit
 *   extended   vor- und nachbörslich (inkl. normaler Zeit)
 *   premarket  nur vorbörslich
 *   postmarket nur nachbörslich
 *   24h        rund um die Uhr (inkl. Nachthandel)
 */
export const SESSIONS = ['regular', 'extended', 'premarket', 'postmarket', '24h'];

// ---------------------------------------------------------------- Symbolsuche
// Eigene Abfrage statt searchMarkets(): die Bibliothek baut das Kürzel aus dem Anzeigenamen der Börse
// („CME:ES1!“), richtig ist aber die Quelle („CME_MINI:ES1!“) – solche Kürzel kennt TradingView nicht
// („invalid symbol“). Betrifft v. a. Futures (E-mini, Micro, CBOT_MINI, Capital.com …).
const SEARCH_URL = 'https://symbol-search.tradingview.com/symbol_search/v3/';
// So heißen die Bereiche bei TradingView: „fund“ kennt es nicht (Fehler 400), und „stock“ liefert Aktien samt Fonds
const SEARCH_TYPE = { stock: 'stocks', fund: 'funds' };
const clean = (s) => String(s ?? '').replace(/<\/?em>/g, '');
const displayExchange = (s) => String(s.exchange ?? '').split(' ')[0];

async function rawSearch(query, type) {
  const parts = query.toUpperCase().split(':');
  const u = new URL(SEARCH_URL);
  u.searchParams.set('text', parts.length === 2 ? parts[1] : query.toUpperCase());
  if (parts.length === 2) u.searchParams.set('exchange', parts[0]);
  u.searchParams.set('search_type', SEARCH_TYPE[type] || type || '');
  u.searchParams.set('start', '0');
  const r = await fetch(u, { headers: { origin: 'https://www.tradingview.com', referer: 'https://www.tradingview.com/' }, signal: AbortSignal.timeout(10_000) });
  const data = await r.json().catch(() => null);
  if (!r.ok || !Array.isArray(data?.symbols)) throw Object.assign(new Error(`Symbolsuche nicht erreichbar (HTTP ${r.status})`), { code: 'HTTP_ERROR' });
  return data.symbols;
}

/** Futures-Stamm ohne Monat/Jahr (GC) – nicht GC1!, GCZ2026 oder GCZ26. */
const isFuturesRoot = (sym) => !sym.includes('!') && !/[FGHJKMNQUVXZ]\d{2,4}$/.test(sym);

/** Ein Suchtreffer -> handelbares Kürzel. Futures-Stamm: fortlaufender Kontrakt (ES1!), sonst erster Kontrakt. */
function toResult(s) {
  const symbol = clean(s.symbol);
  const display = displayExchange(s);
  const prefix = s.prefix || s.source_id || s.source2?.id || display.toUpperCase();
  let sym = symbol, pre = prefix;
  if (s.type === 'futures' && isFuturesRoot(symbol)) {
    const cs = Array.isArray(s.contracts) ? s.contracts : [];
    const c = cs.find((x) => x.typespecs?.includes('continuous') && /1!$/.test(x.symbol))
      || cs.find((x) => x.typespecs?.includes('continuous')) || cs[0];
    if (c) { sym = clean(c.symbol); pre = c.prefix || prefix; } else sym = symbol + '1!';
  }
  // Wirtschaftsdaten: Suche nennt die Behörde (USBLS:USIRYY, DEFSO:DEHIRYY), Kurse gibt es nur unter
  // ECONOMICS:… bzw. FRED:…
  if (s.type === 'economic' && display) pre = display.toUpperCase();
  return { id: `${pre}:${sym}`, symbol: sym, description: clean(s.description), exchange: display, type: s.type, currency: s.currency_code, country: s.country };
}

/** Symbole suchen, z. B. "apple" oder "BINANCE:BTC". type: stock, crypto, forex, futures, index … */
const searchCache = new Map(); // text|type -> { at, list }
export async function search(text, type) {
  const key = `${text.toUpperCase()}|${type || ''}`;
  const hit = searchCache.get(key);
  if (hit && Date.now() - hit.at < 10 * 60_000) return hit.list;
  const list = await once('search|' + key, async () => (await rawSearch(text, type)).slice(0, 50).map(toResult));
  searchCache.set(key, { at: Date.now(), list });
  if (searchCache.size > 2000) searchCache.delete(searchCache.keys().next().value);
  return list;
}

// ---------------------------------------------------------------- Falsche Kürzel reparieren
// Schon gespeicherte Kürzel aus der alten Suche (Watchlist, letztes Symbol, Überlagerungen) wie „CME:ES1!“
// beim ersten „invalid symbol“ über die Suche auf das richtige („CME_MINI:ES1!“) umlenken.
const fixes = new Map(); // gespeichertes Kürzel -> richtiges (oder sich selbst, wenn es nichts zu reparieren gibt)
const real = (symbol) => fixes.get(symbol) || symbol;
const FUTURES_RE = /\d!$|[FGHJKMNQUVXZ]\d{2,4}$/; // fortlaufend (ES1!) oder Kontrakt (ESZ2026)
const isSymbolError = (e) => e?.code === 'SYMBOL_ERROR' || /invalid symbol|no_such_symbol/i.test(e?.message || '');
/** Kürzel aus „Quote error (USBLS:USIRYY): no_such_symbol“ */
const badQuoteSymbol = (e) => /Quote error \((.+?)\): (?:no_such_symbol|invalid)/i.exec(e?.message || '')?.[1] || null;

async function resolve(symbol) {
  if (fixes.has(symbol)) return fixes.get(symbol) === symbol ? null : fixes.get(symbol);
  const m = /^([^:]+):(.+)$/.exec(symbol);
  let good = null;
  if (m) {
    const ex = m[1].toUpperCase(), sym = m[2].toUpperCase();
    const root = sym.replace(/\d+!$/, '').replace(/[FGHJKMNQUVXZ]\d{2,4}$/, '');
    const norm = (x) => x.toUpperCase().replace(/[^A-Z0-9]/g, '');
    for (const s of await rawSearch(root, '').catch(() => [])) {
      if (clean(s.symbol).toUpperCase() !== root) continue;
      if (s.type === 'economic' && displayExchange(s) && [s.prefix, s.source_id, s.source2?.id].some((x) => x && x.toUpperCase() === ex)) {
        good = `${displayExchange(s).toUpperCase()}:${m[2]}`;
        break;
      }
      if (norm(displayExchange(s)) !== norm(ex)) continue;
      const c = (s.contracts || []).find((x) => clean(x.symbol).toUpperCase() === sym);
      const pre = c?.prefix || s.prefix || s.source_id;
      if (pre && pre.toUpperCase() !== ex) { good = `${pre}:${c ? clean(c.symbol) : m[2]}`; break; }
    }
  }
  fixes.set(symbol, good || symbol);
  if (fixes.size > 5000) fixes.delete(fixes.keys().next().value); // älteste vergessen (Kürzel kommen von den Nutzern)
  if (good) console.log(`Kürzel ${symbol} -> ${good}`);
  return good;
}

/** fn(kürzel) ausführen; bei „invalid symbol“ einmal mit dem reparierten Kürzel wiederholen. */
async function withFix(symbol, fn) {
  try {
    return await fn(real(symbol));
  } catch (e) {
    if (!isSymbolError(e) || fixes.has(symbol)) throw e;
    const good = await resolve(symbol);
    if (!good) throw e;
    return fn(good);
  }
}

/** Historische Kerzen, älteste zuerst. maxAge: so alt (ms) darf der Zwischenspeicher sein (ältere Kerzen ändern sich nicht). */
export async function candles(q) {
  const key = [q.symbol, q.timeframe, q.session || '', q.adjustment || ''].join('|');
  const want = q.count;
  const e = candleCache.get(key);
  // läuft schon ein Abruf mit mindestens so vielen Kerzen: mitnehmen
  if (e?.pending && e.pendingCount >= want) return tail(await e.pending, want);
  // frisch genug und groß genug (oder das Symbol hat gar nicht mehr Kerzen)
  if (e?.bars && Date.now() - e.at < (q.maxAge ?? candleTtl(q.timeframe)) && (e.count >= want || e.bars.length < e.count)) return tail(e.bars, want);

  const pending = tvLimit(() => fetchCandles(q)).then((bars) => stamp(bars, Date.now()));
  const entry = { ...(e?.bars ? { at: e.at, count: e.count, bars: e.bars } : {}), pending, pendingCount: want };
  storeCandles(key, entry);
  try {
    const bars = await pending;
    if (candleCache.get(key) === entry) storeCandles(key, { at: Date.now(), count: want, bars });
    return bars;
  } catch (err) {
    if (candleCache.get(key) === entry) {
      if (e?.bars) storeCandles(key, { at: e.at, count: e.count, bars: e.bars });
      else { candleCache.delete(key); }
    }
    throw err;
  }
}

/** Kerzen direkt bei TradingView holen, ohne Zwischenspeicher (Kerzen-Sammler). Teilt sich die Abruf-Plätze
 *  (TV_PARALLEL) mit den Besuchern, damit der Sammler sie nicht ausbremst. */
export const history = (q) => tvLimit(() => fetchCandles(q));

async function fetchCandles({ symbol, timeframe, count, session, adjustment }) {
  try {
    return await viaPool((conn) => withFix(symbol, (s) => getCandles({ symbol: s, timeframe, count, session, ...(adjustment ? { adjustment } : {}), timeoutMs: count > 20_000 ? 120_000 : 30_000, ...conn })));
  } catch (e) {
    // TradingView antwortet bei Börsen ohne Datenfreigabe (z. B. ASX24, EEX, ICE) gar nicht -> verständlich melden
    if (e?.code === 'TIMEOUT') {
      throw Object.assign(new Error(`Keine Daten für ${symbol} – TradingView liefert diese Börse ohne passendes Datenabo nicht.`), { code: 'NO_DATA' });
    }
    // Wirtschaftsdaten (CPI, Zinsen, Inflationserwartung …) gibt es nur als Tag/Woche/Monat, nicht in Minuten oder Stunden.
    // Eigener Code: die Seite wechselt dann selbst auf eine passende Zeiteinheit. Erwartet -> kein Eintrag im Server-Log.
    if (/unsupported resolution/i.test(e?.message || '')) {
      throw Object.assign(new Error('Diese Zeiteinheit gibt es für das Symbol nicht', { cause: e }), { code: 'UNSUPPORTED_TF', expected: true });
    }
    throw e;
  }
}

const infoCache = new Map(); // symbol -> { at, info }

/** Kalendertag „JJJJMMTT“ (UTC) */
const ymd = (ms) => new Date(ms).toISOString().slice(0, 10).replaceAll('-', '');
/** Ende der Handelszeit in Minuten („0930-1300“ -> 780), bei mehreren Abschnitten das letzte. */
const endOf = (spec) => {
  const m = [...String(spec || '').split('/').at(-1).matchAll(/-(\d{2})(\d{2})(?!F)/g)].at(-1);
  return m ? +m[1] * 60 + +m[2] : null;
};
/** Minute eines Kalendertags in der Zeitzone der Börse -> Unix-Sekunden */
function zonedSec(day, min, tz) {
  const guess = Date.UTC(+day.slice(0, 4), +day.slice(4, 6) - 1, +day.slice(6, 8), 0, min);
  const f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
  const p = Object.fromEntries(f.formatToParts(new Date(guess)).map((x) => [x.type, x.value]));
  return (2 * guess - Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute)) / 1000;
}

/**
 * Feiertage und verkürzte Tage (z. B. Heiligabend: US-Börsen nur bis 13:00). Ohne sie hielte die Seite so einen Tag für normal.
 *   days   ab heute: { '20261224': { regular: '0930-1300', postmarket: '1300-1700', … }, '20261225': null } (null = kein Handel)
 *   early  letzte drei Jahre und künftig: [[früher Schluss, üblicher Schluss], …] in Unix-Sekunden
 * TradingView: session_holidays = Liste der Feiertage, session-correction = "0930-1300:20261127,20261224;dayoff:20250109"
 * (gilt auch für Feiertage, an denen z. B. Futures kürzer handeln).
 */
function specialDays(i) {
  const today = ymd(Date.now() - 2 * 86_400_000), since = ymd(Date.now() - 3 * 366 * 86_400_000);
  const days = {}, early = [];
  for (const d of String(i.session_holidays || '').split(',')) if (/^\d{8}$/.test(d) && d >= today) days[d] = null;
  for (const x of i.subsessions || []) {
    if (x.id !== 'night' && !SESSIONS.includes(x.id)) continue;
    const usual = endOf(x['session-display'] || x.session);
    for (const part of String(x['session-correction'] || '').split(';')) {
      const k = part.lastIndexOf(':'), spec = part.slice(0, k), off = spec === 'dayoff';
      for (const d of part.slice(k + 1).split(',')) {
        if (k < 1 || !/^\d{8}$/.test(d) || d < since) continue;
        if (d >= today) (days[d] ||= {})[x.id] = off ? '' : spec;
        const end = endOf(spec);
        if (x.id === 'regular' && !off && end != null && end < usual) early.push([zonedSec(d, end, i.timezone), zonedSec(d, usual, i.timezone)]);
      }
    }
  }
  return { days, early: early.sort((a, b) => a[0] - b[0]) };
}

/** Zeitzone und verfügbare Handelssitzungen eines Symbols (1 h zwischengespeichert). */
export async function symbolInfo(symbol) {
  const hit = infoCache.get(symbol);
  if (hit && Date.now() - hit.at < 3600_000) return hit.info;
  return once('info|' + symbol, () => loadSymbolInfo(symbol));
}

async function loadSymbolInfo(symbol) {
  const i = await tvLimit(() => viaPool((conn) => withFix(symbol, (s) => getSymbolInfo({ symbol: s, session: 'extended', timeoutMs: 20_000, ...conn }))));
  const ids = new Set((i.subsessions || []).map((x) => x.id));
  ids.add('regular');
  // Kurswährung (Paper Trading rechnet in USD um) – steht nur in den Kursdaten
  let currency = i.currency_code || null;
  if (!currency) {
    try {
      const q = await quotes([symbol]);
      const v = q[symbol] || Object.values(q)[0];
      currency = (v?.v || v)?.currency_code || null;
    } catch { /* ohne Währung */ }
  }
  const info = {
    symbol,
    timezone: i.timezone,
    currency,
    sessions: SESSIONS.filter((s) => ids.has(s)),
    times: Object.fromEntries((i.subsessions || []).map((x) => [x.id, x['session-display'] || x.session])),
    ...specialDays(i),
  };
  infoCache.set(symbol, { at: Date.now(), info });
  if (infoCache.size > 500) infoCache.delete(infoCache.keys().next().value);
  return info;
}

// ---------------------------------------------------------------- Live-Abos, von allen Nutzern geteilt
// Schaut jemand ein Symbol an, das schon ein anderer anschaut, hängt er sich an dessen Abo an (und bekommt
// sofort den letzten Stand). Geht der letzte Zuschauer, bleibt das Abo noch LINGER_MS offen – wer kurz
// das Symbol wechselt und zurückkommt, muss nicht neu laden.
const LINGER_MS = 30_000;

/** Fehler an alle Zuschauer melden (jede Rückmeldung einzeln abgesichert). */
function tell(listeners, fn) {
  for (const l of [...listeners]) {
    try { fn(l); } catch (e) { console.error('Live-Abo:', e?.message || e); }
  }
}

const barHubs = new Map(); // symbol|tf|session|adjust -> hub
const quoteSyms = new Map(); // richtiges Kürzel -> { listeners, batch, last }

// Neuer TradingView-Token: bestehende Abos nicht mehr an neue Zuschauer vergeben. server.js startet die
// Abos aller Zuschauer ohnehin neu; die alten Abos schließen sich, sobald niemand mehr daran hängt.
onRenew(() => {
  barHubs.clear();
  quoteSyms.clear();
});

function openBarHub(key, { symbol, timeframe, session, adjustment }) {
  const hub = { key, listeners: new Set(), last: null, watcher: null, isReady: false, dead: false, idle: null };
  const die = (e) => {
    if (hub.dead) return;
    hub.dead = true;
    if (barHubs.get(key) === hub) barHubs.delete(key);
    const ls = [...hub.listeners];
    hub.listeners.clear();
    tell(ls, (l) => l.onError(e));
  };
  hub.ready = (async () => {
    const conn = await shared();
    return tvLimit(() => withFix(symbol, (s) => watchCandles(
      { symbol: s, timeframe, session, ...(adjustment ? { adjustment } : {}), count: 2, ...conn },
      {
        onData: (bars) => {
          hub.last = bars;
          tell(hub.listeners, (l) => l.onBars(bars));
        },
        onError: (e) => {
          if (!hub.watcher || !hub.watcher.isActive) die(e); // Abo ist zu
          else tell(hub.listeners, (l) => l.onError(e)); // nur eine Warnung
        },
      },
    )));
  })();
  hub.ready.then(
    (w) => {
      hub.watcher = w;
      hub.isReady = true;
      if (hub.dead) w.stop().catch(() => {});
    },
    () => {
      hub.dead = true;
      if (barHubs.get(key) === hub) barHubs.delete(key);
    },
  );
  barHubs.set(key, hub);
  return hub;
}

function closeBarHub(hub) {
  if (hub.listeners.size) return;
  hub.dead = true;
  if (barHubs.get(hub.key) === hub) barHubs.delete(hub.key);
  hub.watcher?.stop().catch(() => {});
}

/**
 * Live-Kerzen beobachten. onBars bekommt die letzten Kerzen (die letzte ist die laufende).
 * Liefert eine Funktion zum Beenden.
 */
export async function watch(q, onBars, onError) {
  const key = [q.symbol, q.timeframe, q.session || '', q.adjustment || ''].join('|');
  let hub = barHubs.get(key);
  if (!hub || hub.dead) hub = openBarHub(key, q);
  const l = { onBars, onError };
  const late = hub.isReady; // läuft schon: letzten Stand gleich schicken
  hub.listeners.add(l);
  clearTimeout(hub.idle);
  try {
    await hub.ready;
  } catch (e) {
    hub.listeners.delete(l);
    throw e;
  }
  if (late && hub.last) onBars(hub.last);
  const h = hub;
  return async () => {
    if (!h.listeners.delete(l) || h.listeners.size) return;
    clearTimeout(h.idle);
    h.idle = setTimeout(() => closeBarHub(h), LINGER_MS);
  };
}

const QUOTE_FIELDS = [
  'lp', 'ch', 'chp', 'description', 'short_name', 'exchange', 'type', 'currency_code',
  'volume', 'high_price', 'low_price', 'open_price', 'prev_close_price', 'lp_time',
  'logoid', 'base-currency-logoid', 'currency-logoid', // Logos (Firma/Index bzw. Basis- und Kurswährung)
  'update_mode', 'current_session', // verzögert („D“) und Handelsphase (vor-/nachbörslich, geschlossen)
  'rtc', 'rch', 'rchp', 'rtc_time', // Kurs vor-/nachbörslich und Änderung zum Schluss der regulären Sitzung
  'bid', 'ask', 'pricescale', 'minmov', // Geld-/Briefkurs und Tick-Größe (Order-Maske)
];

/**
 * Kurse laufen in „Paketen“: Symbole, die noch niemand abonniert hat, kommen zusammen in ein neues
 * TradingView-Kurs-Abo. Ein Paket schließt sich, wenn keines seiner Symbole mehr Zuschauer hat.
 */
function openQuoteBatch(symbols) {
  const batch = { states: [], watcher: null, isReady: false, dead: false, idle: null };
  const listenersOf = () => new Set(batch.states.flatMap((st) => [...st.listeners]));
  const detach = () => {
    for (const st of batch.states) if (quoteSyms.get(st.symbol) === st) quoteSyms.delete(st.symbol);
  };
  for (const symbol of symbols) {
    const st = { symbol, listeners: new Set(), batch, last: null };
    quoteSyms.set(symbol, st);
    batch.states.push(st);
  }
  const bySymbol = new Map(batch.states.map((st) => [st.symbol, st]));
  batch.ready = (async () => {
    const conn = await shared();
    return tvLimit(() => watchQuotes(
      { symbols, ...conn },
      {
        onData(symbol, quote) {
          const st = bySymbol.get(symbol);
          if (!st) return;
          const out = {};
          for (const k of QUOTE_FIELDS) if (quote[k] !== undefined) out[k] = quote[k];
          if (out.chp == null && quote.chp == null && quote.lp != null && quote.ch != null && quote.lp - quote.ch !== 0) {
            out.chp = Math.round((quote.ch / Math.abs(quote.lp - quote.ch)) * 10000) / 100;
          }
          if (!Object.keys(out).length) return;
          st.last = out;
          tell(st.listeners, (l) => l.onQuote(symbol, out));
        },
        onError(e) {
          // Einzelnes unbekanntes Kürzel: nur Warnung, die anderen Symbole des Pakets laufen weiter
          const bad = badQuoteSymbol(e);
          if (bad) {
            const st = bySymbol.get(bad);
            if (st) st.bad = e; // für Zuschauer, die erst jetzt dazukommen
            return tell(listenersOf(), (l) => l.onError(e));
          }
          if (!batch.watcher || !batch.watcher.isActive) { // Paket ist zu
            if (batch.dead) return;
            batch.dead = true;
            detach();
            tell(listenersOf(), (l) => l.onError(e));
          } else tell(listenersOf(), (l) => l.onError(e));
        },
      },
    ));
  })();
  batch.ready.then(
    (w) => {
      batch.watcher = w;
      batch.isReady = true;
      if (batch.dead) w.stop().catch(() => {});
    },
    () => {
      batch.dead = true;
      detach();
    },
  );
  return batch;
}

function maybeCloseBatch(batch) {
  if (batch.states.some((st) => st.listeners.size)) return;
  clearTimeout(batch.idle);
  batch.idle = setTimeout(() => {
    if (batch.dead || batch.states.some((st) => st.listeners.size)) return;
    batch.dead = true;
    for (const st of batch.states) if (quoteSyms.get(st.symbol) === st) quoteSyms.delete(st.symbol);
    batch.watcher?.stop().catch(() => {});
  }, LINGER_MS);
}

/**
 * Live-Kurse mehrerer Symbole (Watchlist). onQuote(symbol, felder) bekommt nur gesetzte Felder.
 * Liefert eine Funktion zum Beenden.
 */
export async function watchQuoteList(symbols, onQuote, onError) {
  // Futures-Kürzel vorab prüfen (alte, falsche Kürzel aus der Watchlist), Ergebnis wird gemerkt
  await Promise.all(symbols.filter((s) => !fixes.has(s) && FUTURES_RE.test(s)).map((s) => once('fix|' + s, () => resolve(s)).catch(() => null)));
  const back = new Map(); // richtiges Kürzel -> Kürzel des Aufrufers
  for (const s of symbols) back.set(real(s), [...(back.get(real(s)) || []), s]);
  const repaired = []; // Abos für reparierte Kürzel (werden mit beendet)
  let stopped = false;
  const l = {
    onQuote: (symbol, out) => { for (const s of back.get(symbol) || [symbol]) onQuote(s, out); },
    onError: (e) => {
      const bad = badQuoteSymbol(e);
      if (!bad || !back.has(bad)) return onError(e);
      // z. B. USBLS:USIRYY aus einer alten Suche -> ECONOMICS:USIRYY
      once('fix|' + bad, () => resolve(bad)).catch(() => null).then(async (good) => {
        if (!good || stopped) return good ? null : onError(e);
        const orig = back.get(bad);
        try {
          const stopFix = await watchQuoteList([good], (_s, out) => { for (const s of orig) onQuote(s, out); }, onError);
          if (stopped) stopFix(); else repaired.push(stopFix);
        } catch (err) { onError(err); }
      });
    },
  };

  const fresh = [...back.keys()].filter((r) => !quoteSyms.get(r) || quoteSyms.get(r).batch.dead);
  if (fresh.length) openQuoteBatch(fresh);
  const mine = [...back.keys()].map((r) => quoteSyms.get(r));
  for (const st of mine) {
    st.listeners.add(l);
    clearTimeout(st.batch.idle);
  }
  // Schon bekannte Kurse sofort schicken – auch aus einem Paket, das noch lädt: was dort vor uns ankam, kommt
  // kein zweites Mal (schneller Wechsel zwischen Watchlists: sonst blieben diese Zeilen leer)
  for (const st of mine) if (st.last) tell([l], (x) => x.onQuote(st.symbol, st.last));
  // Falsches Kürzel, das gerade noch repariert wird: die Meldung kam schon vor uns, also hier auch reparieren
  for (const st of mine) if (st.bad && !fixes.has(st.symbol)) tell([l], (x) => x.onError(st.bad));
  const stop = async () => {
    stopped = true;
    for (const f of repaired.splice(0)) f();
    for (const st of mine) {
      if (st.listeners.delete(l) && !st.listeners.size) maybeCloseBatch(st.batch);
    }
  };

  const batches = [...new Set(mine.map((st) => st.batch))];
  const results = await Promise.allSettled(batches.map((b) => b.ready));
  const failed = results.filter((r) => r.status === 'rejected').map((r) => r.reason);
  if (failed.length === results.length) {
    await stop();
    throw failed[0];
  }
  for (const e of failed) l.onError(e);
  return stop;
}

/**
 * Einmalige Kurse mehrerer Symbole: { symbol: felder }. TradingView lehnt die ganze Abfrage ab, wenn ein einziges Kürzel
 * nicht stimmt. Falsche aus alten Listen („USBLS:USIRYY“) werden deshalb repariert, unbekannte ausgelassen. Ein Fehler
 * kommt nur, wenn es keines der Symbole gibt.
 */
export async function quotes(symbols) {
  let list = [...symbols], q = {};
  for (;;) {
    try {
      const r = await tvLimit(() => viaPool((conn) => getQuotes({ symbols: [...new Set(list.map(real))], timeoutMs: 15_000, ...conn })));
      q = r?.quotes || r || {};
      break;
    } catch (e) {
      const bad = badQuoteSymbol(e);
      const left = bad ? list.filter((s) => real(s) !== bad) : list;
      if (left.length === list.length) throw e; // anderer Fehler (Verbindung …)
      const good = fixes.has(bad) ? null : await once('fix|' + bad, () => resolve(bad)).catch(() => null);
      if (good) continue; // repariert: real() liefert ab jetzt das richtige Kürzel
      if (!left.length) throw e;
      list = left;
    }
  }
  for (const s of symbols) if (real(s) !== s && q[real(s)] && !q[s]) q[s] = q[real(s)];
  return q;
}
