// Options Flow: Optionskette, eigene implizite Volatilität (Black-Scholes), Smile, Laufzeitstruktur,
// erwartete Bewegung, Skew, Put/Call-Verhältnis, Max Pain, größte Umsätze („Flow“) und Volatilitäts-Historie.
//
// Quellen (alle ohne Browser-Tarnung, mit ehrlichem User-Agent abgefragt):
//   Kette:   api.nasdaq.com (Bid/Ask/Letzter/Volumen/Open Interest, ca. 15 Min. verzögert)
//            Ersatz für Symbole, die Nasdaq nicht hat (z. B. SPX, VIX): TradingView-Options-Scanner
//            (Bid/Ask/IV) + Open Interest der OCC (theocc.com, Stand Vortag); Volumen fehlt dann.
//   Vergleich: IV von TradingView (Scanner) je Kontrakt
//   Spot:    TradingView-Kurs; Zins r: 3-Monats-T-Bill (TVC:US03MY); Dividendenrendite q: TradingView-Screener
//   HV:      Tagesschlusskurse von TradingView (2 Jahre)
//   P/C-Verlauf: alphaquery.com
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { candles, quotes } from './tradingview.js';
import { getScreener } from './markets.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const HISTORY_FILE = path.join(ROOT, '.options-cache', 'iv_history.json');
const UA = { 'User-Agent': 'bxai/1.0 (personal charting app)' };
const DAY = 86_400_000;

// ---------------------------------------------------------------- Zwischenspeicher
const cache = new Map();
// ms: Gültigkeit in ms oder Funktion (Wert) -> ms, z. B. kürzer, wenn nur der Ersatz geliefert hat
async function cached(key, ms, fn) {
  const hit = cache.get(key);
  if (hit?.value !== undefined && Date.now() - hit.at < (typeof ms === 'function' ? ms(hit.value) : ms)) return hit.value;
  if (hit?.pending) return hit.pending;
  const pending = fn().then(
    (value) => { cache.set(key, { at: Date.now(), value }); if (cache.size > 200) cache.delete(cache.keys().next().value); return value; },
    (e) => { if (hit?.value !== undefined) cache.set(key, hit); else cache.delete(key); throw e; },
  );
  cache.set(key, { ...(hit || {}), pending });
  return pending;
}
async function getJson(url, opts = {}) {
  const r = await fetch(url, { ...opts, headers: { ...UA, ...(opts.headers || {}) }, signal: AbortSignal.timeout(opts.timeout || 25_000) });
  if (!r.ok) throw Object.assign(new Error(`${new URL(url).host}: HTTP ${r.status}`), { upstream: r.status });
  return r.json();
}

// ---------------------------------------------------------------- Fehlerarten
const NET_CODES = new Set(['ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'ENETUNREACH', 'EHOSTUNREACH', 'ENETDOWN', 'EPIPE',
  'UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_SOCKET', 'UND_ERR_HEADERS_TIMEOUT', 'UND_ERR_BODY_TIMEOUT', 'CONNECTION_ERROR', 'DISCONNECTED', 'TIMEOUT']);
/** Gegenseite nicht erreichbar (DNS, Verbindung, Zeitüberschreitung) – also keine Aussage über das Symbol. */
export function isNetworkError(e) {
  for (let c = e, i = 0; c && i < 6; c = c.cause, i++) {
    if (NET_CODES.has(c.code) || c.name === 'TimeoutError' || /fetch failed|getaddrinfo|socket hang up/i.test(c.message || '')) return true;
  }
  return false;
}
/** Normale Antwort wie „Symbol hat keine Optionen“: der Server meldet sie dem Browser, schreibt sie aber nicht ins Log. */
const expected = (msg) => Object.assign(new Error(msg), { expected: true });

// ---------------------------------------------------------------- Mathe
/** Normalverteilung (Abramowitz/Stegun 26.2.17, Fehler < 7.5e-8) */
function ncdf(x) {
  const a = Math.abs(x), t = 1 / (1 + 0.2316419 * a);
  const p = 1 - Math.exp(-a * a / 2) / Math.sqrt(2 * Math.PI) * t * (0.319381530 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return x >= 0 ? p : 1 - p;
}
/** Black-Scholes (europäisch, mit Dividendenrendite q) */
function bs(call, S, K, T, r, q, v) {
  const sq = v * Math.sqrt(T);
  const d1 = (Math.log(S / K) + (r - q + v * v / 2) * T) / sq, d2 = d1 - sq;
  return call ? S * Math.exp(-q * T) * ncdf(d1) - K * Math.exp(-r * T) * ncdf(d2) : K * Math.exp(-r * T) * ncdf(-d2) - S * Math.exp(-q * T) * ncdf(-d1);
}
/** Implizite Volatilität per Bisektion; null, wenn der Preis außerhalb der Arbitragegrenzen liegt. */
function impliedVol(call, price, S, K, T, r, q) {
  if (!(price > 0) || !(T > 0)) return null;
  const dfS = S * Math.exp(-q * T), dfK = K * Math.exp(-r * T);
  const lower = call ? Math.max(0, dfS - dfK) : Math.max(0, dfK - dfS);
  const upper = call ? dfS : dfK;
  if (price <= lower + 1e-9 || price >= upper) return null;
  let lo = 0.001, hi = 5;
  if (bs(call, S, K, T, r, q, hi) < price) return null;
  for (let i = 0; i < 80; i++) {
    const mid = (lo + hi) / 2;
    if (bs(call, S, K, T, r, q, mid) > price) hi = mid; else lo = mid;
    if (hi - lo < 1e-6) break;
  }
  return (lo + hi) / 2;
}
/** Lineare Interpolation in sortierten Punkten [{ k, iv }]; außerhalb: null */
function interp(pts, x) {
  if (!pts.length || x < pts[0].k || x > pts.at(-1).k) return null;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    if (x <= b.k) return b.k === a.k ? a.iv : a.iv + (b.iv - a.iv) * (x - a.k) / (b.k - a.k);
  }
  return pts.at(-1).iv;
}
const r4 = (v) => (v == null || !Number.isFinite(v) ? null : Math.round(v * 1e4) / 1e4);
const r2 = (v) => (v == null || !Number.isFinite(v) ? null : Math.round(v * 100) / 100);
const isoDate = (ms) => new Date(ms).toISOString().slice(0, 10);
/** Laufzeit in Jahren bis 21:00 UTC am Verfallstag */
const yearsTo = (exp, now) => (Date.parse(exp + 'T21:00:00Z') - now) / (365 * DAY);

/**
 * Zeitpunkt der Kurse: während des US-Handels jetzt, sonst der letzte Handelsschluss (16:00 New York).
 * Außerhalb der Handelszeit sind Bid/Ask vom letzten Schluss – rechnet man die Restlaufzeit ab „jetzt“,
 * fehlen z. B. am Sonntag 2 Tage und die IV kommt viel zu hoch heraus (bei 5 Tagen Laufzeit ≈ +17 %).
 * Feiertage werden nicht berücksichtigt.
 */
function quoteTime(now) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'short' })
    .formatToParts(new Date(now)).map((p) => [p.type, p.value]));
  const offset = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute) - Math.floor(now / 60_000) * 60_000; // New York − UTC
  const mins = +parts.hour * 60 + +parts.minute;
  const wd = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(parts.weekday);
  if (wd >= 1 && wd <= 5 && mins >= 570 && mins < 960) return now; // 9:30–16:00
  // letzter Werktag mit Schluss 16:00 vor jetzt
  let back = wd >= 1 && wd <= 5 && mins >= 960 ? 0 : 1;
  let d = (wd - back + 7) % 7;
  while (d === 0 || d === 6) { back++; d = (wd - back + 7) % 7; }
  const closeLocal = Date.UTC(+parts.year, +parts.month - 1, +parts.day - back, 16, 0);
  return closeLocal - offset;
}

// ---------------------------------------------------------------- Symbole
const INDEX_ALIASES = { SPX: 'SP:SPX', VIX: 'CBOE:VIX', NDX: 'NASDAQ:NDX', RUT: 'TVC:RUT', XSP: 'CBOE:XSP' };
// Für Indizes: Dividendenrendite des passenden ETFs
const INDEX_Q = { SPX: 'AMEX:SPY', XSP: 'AMEX:SPY', NDX: 'NASDAQ:QQQ', RUT: 'AMEX:IWM' };

function normalize(symbolIn) {
  let s = String(symbolIn || '').trim().toUpperCase();
  if (!s) throw expected('Symbol fehlt');
  s = s.replace(/^\^/, '');
  if (!s.includes(':')) s = INDEX_ALIASES[s] || s;
  return s;
}
const tickerOf = (s) => s.split(':').pop().replace(/[^A-Z0-9.]/g, '');

// ---------------------------------------------------------------- Rahmendaten
// Schlägt der Abruf fehl (z. B. kurz kein Netz), gilt der Ersatzwert nur für diesmal – sonst bliebe er 1 bzw. 6 Stunden stehen.
const riskFree = () => cached('r', 3600_000, async () => {
  const c = await candles({ symbol: 'TVC:US03MY', timeframe: 'D', count: 5 });
  const v = c.at(-1)?.close;
  return v > 0 && v < 25 ? v / 100 : 0.04;
}).catch(() => 0.04);
const divYield = (sym) => cached('q:' + sym, 6 * 3600_000, async () => {
  const res = await getScreener({ market: 'america', columns: ['dividends_yield_current', 'dividends_yield'], symbols: [sym] });
  const x = res.rows?.[0]?.values || {};
  const v = x.dividends_yield_current ?? x.dividends_yield; // Aktien bzw. ETFs
  return v > 0 && v < 30 ? v / 100 : 0;
}).catch(() => 0);
async function spotOf(sym) {
  const r = await quotes([sym]);
  const q = r[sym] || Object.values(r)[0] || {};
  return { price: q.lp ?? q.close ?? null, type: q.type, description: q.description, logoid: q.logoid, currency: q.currency_code, ch: q.ch, chp: q.chp, delayed: q.update_mode };
}

/** Historische Volatilität (annualisiert, Stichproben-Std.-Abw. der Log-Renditen) */
function hvOf(closes, n, end = closes.length) {
  if (end - n - 1 < 0) return null;
  const rets = [];
  for (let i = end - n; i < end; i++) rets.push(Math.log(closes[i] / closes[i - 1]));
  const m = rets.reduce((a, b) => a + b, 0) / n;
  const v = rets.reduce((a, b) => a + (b - m) ** 2, 0) / (n - 1);
  return Math.sqrt(v * 252);
}
const histVol = (sym) => cached('hv:' + sym, 3600_000, async () => {
  const bars = await candles({ symbol: sym, timeframe: 'D', count: 520 });
  const closes = bars.map((b) => b.close).filter((c) => c > 0);
  const out = { hv10: r4(hvOf(closes, 10)), hv20: r4(hvOf(closes, 20)), hv30: r4(hvOf(closes, 30)), hv60: r4(hvOf(closes, 60)) };
  const from = Math.max(31, bars.length - 252);
  out.series = [];
  for (let i = from; i <= bars.length; i++) out.series.push({ t: bars[i - 1].time, v: r4(hvOf(closes, 30, i)) });
  return out;
});

// ---------------------------------------------------------------- Kette: Nasdaq
const MONTHS = { january: 1, february: 2, march: 3, april: 4, may: 5, june: 6, july: 7, august: 8, september: 9, october: 10, november: 11, december: 12 };
const num = (v) => {
  if (v == null || v === '--' || v === '') return null;
  const n = Number(String(v).replace(/[,$]/g, ''));
  return Number.isFinite(n) ? n : null;
};
// Nasdaq-Störungen (nicht „keine Optionen“) je Ticker höchstens alle 30 Minuten ins Log
const nasdaqWarned = new Map();
async function nasdaqChain(ticker) {
  for (let attempt = 0; attempt < 2; attempt++) {
    let err = null;
    const res = await nasdaqTry(ticker, (e) => { err = e; });
    if (res) return res;
    if (!err) return null; // Nasdaq erreichbar, aber ohne Kette: das Symbol hat dort keine Optionen
    if (attempt === 0) { await new Promise((r) => setTimeout(r, 1500)); continue; } // kurz gestört: noch einmal
    const last = nasdaqWarned.get(ticker) || 0;
    if (Date.now() - last > 30 * 60_000) {
      nasdaqWarned.set(ticker, Date.now());
      console.warn(`Optionen ${ticker}: Nasdaq nicht erreichbar (${err.message}) – Ersatz TradingView, ohne Volumen`);
    }
  }
  return null;
}
async function nasdaqTry(ticker, onErr) {
  for (const cls of ['stocks', 'etf', 'index']) {
    const url = `https://api.nasdaq.com/api/quote/${encodeURIComponent(ticker)}/option-chain?assetclass=${cls}&limit=20000&fromdate=all&excode=oprac&callput=callput&money=all&type=all`;
    let j;
    try { j = await getJson(url, { timeout: 30_000 }); } catch (e) { onErr(e); continue; }
    const rows = j?.data?.table?.rows;
    if (!rows?.length) continue;
    const out = [];
    let exp = null;
    for (const r of rows) {
      if (r.expirygroup) {
        const m = /([A-Za-z]+)\s+(\d{1,2}),\s*(\d{4})/.exec(r.expirygroup);
        exp = m && MONTHS[m[1].toLowerCase()] ? `${m[3]}-${String(MONTHS[m[1].toLowerCase()]).padStart(2, '0')}-${m[2].padStart(2, '0')}` : null;
      }
      const k = num(r.strike);
      if (!exp || k == null) continue;
      out.push({ exp, k, call: true, bid: num(r.c_Bid), ask: num(r.c_Ask), last: num(r.c_Last), vol: num(r.c_Volume) ?? 0, oi: num(r.c_Openinterest) });
      out.push({ exp, k, call: false, bid: num(r.p_Bid), ask: num(r.p_Ask), last: num(r.p_Last), vol: num(r.p_Volume) ?? 0, oi: num(r.p_Openinterest) });
    }
    if (out.length) return { contracts: out, source: 'nasdaq' };
  }
  return null;
}

// ---------------------------------------------------------------- Kette: TradingView-Scanner (+ OCC)
async function tvChain(sym, S) {
  const today = Number(isoDate(Date.now()).replace(/-/g, ''));
  const body = {
    columns: ['bid', 'ask', 'iv', 'strike', 'expiration', 'option-type', 'delta'],
    index_filters: [{ name: 'underlying_symbol', values: [sym] }],
    filter: [
      { left: 'strike', operation: 'in_range', right: [S * 0.5, S * 1.6] },
      { left: 'expiration', operation: 'egreater', right: today },
    ],
    range: [0, 25_000],
  };
  const j = await getJson('https://scanner.tradingview.com/options/scan', { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' }, timeout: 40_000 });
  return (j.data || []).map(({ d }) => {
    const e = String(d[4]);
    return { exp: `${e.slice(0, 4)}-${e.slice(4, 6)}-${e.slice(6, 8)}`, k: d[3], call: d[5] === 'call', bid: d[0], ask: d[1], tiv: d[2], delta: d[6] };
  });
}
async function occOpenInterest(ticker) {
  const r = await fetch(`https://marketdata.theocc.com/series-search?symbolType=U&symbol=${encodeURIComponent(ticker)}`, { headers: UA, signal: AbortSignal.timeout(25_000) });
  if (!r.ok) throw new Error('OCC: HTTP ' + r.status);
  const map = new Map();
  for (const line of (await r.text()).split(/\r?\n/)) {
    const f = line.split(/\t+/).map((x) => x.trim());
    if (f.length < 9 || !/^\d{4}$/.test(f[1])) continue;
    const exp = `${f[1]}-${f[2].padStart(2, '0')}-${f[3].padStart(2, '0')}`;
    const k = Number(f[4]) + Number(f[5]) / 1000;
    const key = exp + '|' + k;
    const cur = map.get(key) || { c: 0, p: 0 };
    cur.c += Number(f[7]) || 0;
    cur.p += Number(f[8]) || 0;
    map.set(key, cur); // SPX + SPXW usw. zusammenzählen
  }
  return map;
}

// ---------------------------------------------------------------- Forward aus der Put-Call-Parität
const PARITY = new Set(['VIX', 'VIXW']);
/** F = K + e^(rT)·(C − P) am Strike mit der kleinsten Differenz zwischen Call und Put */
function parityForward(list, T, r) {
  let best = null;
  for (const c of list) {
    if (!c.call || !(c.price > 0)) continue;
    const p = list.find((x) => !x.call && x.k === c.k && x.price > 0);
    if (!p) continue;
    const d = Math.abs(c.price - p.price);
    if (!best || d < best.d) best = { d, F: c.k + Math.exp(r * T) * (c.price - p.price) };
  }
  return best && best.F > 0 ? best.F : null;
}

// ---------------------------------------------------------------- Verfälle auswählen
function pickExpiries(exps, now) {
  const list = [...new Set(exps)].filter((e) => yearsTo(e, now) > 0).sort();
  const out = [], weeks = new Map();
  for (const e of list) {
    const days = (Date.parse(e + 'T21:00:00Z') - now) / DAY;
    if (days <= 10) { out.push(e); continue; }
    // höchstens einer pro Woche: den letzten der Woche (meist Freitag)
    const d = new Date(e + 'T00:00:00Z');
    const monday = isoDate(d.getTime() - ((d.getUTCDay() + 6) % 7) * DAY);
    weeks.set(monday, e);
  }
  for (const e of weeks.values()) out.push(e);
  return [...new Set(out)].sort().slice(0, 30);
}

// ---------------------------------------------------------------- Hauptabfrage
export function chain(symbolIn) {
  const sym = normalize(symbolIn);
  // Kette ohne Nasdaq (Ersatz TradingView, ohne Volumen) nur 1 Minute merken: war Nasdaq nur kurz gestört,
  // ist das Volumen beim nächsten Abruf wieder da (statt 5 Minuten „keine Volumendaten“)
  return cached('chain:' + sym, (v) => (v?.source === 'nasdaq' ? 5 * 60_000 : 60_000), () => buildChain(sym));
}

async function buildChain(sym) {
  const ticker = tickerOf(sym);
  const now = Date.now();
  const [spot, r, hv] = await Promise.all([spotOf(sym), riskFree(), histVol(sym).catch(() => null)]);
  const qSym = INDEX_Q[ticker] || (spot.type === 'index' ? null : sym);
  const q = qSym ? await divYield(qSym) : 0;
  const S = spot.price;
  if (!(S > 0)) throw expected('Kein Kurs für ' + sym);
  // Kette kommt von US-Börsen: Kurs muss in USD sein (sonst z. B. XETR:SAP mit Optionen der US-Aktie SAP)
  if (spot.currency && spot.currency !== 'USD') throw expected('Optionsdaten gibt es nur für US-Aktien, -ETFs und -Indizes (in USD).');

  // Kette holen: Nasdaq, sonst TradingView + OCC
  let contracts, source, notes = [];
  const nas = await nasdaqChain(ticker).catch(() => null);
  let tvErr = null;
  const tvP = tvChain(sym, S).catch((e) => { tvErr = e; return []; });
  if (nas) {
    contracts = nas.contracts;
    source = 'nasdaq';
    // IV von TradingView zum Vergleich anhängen
    const tv = await tvP;
    const tmap = new Map(tv.map((c) => [`${c.exp}|${c.k}|${c.call}`, c]));
    for (const c of contracts) {
      const x = tmap.get(`${c.exp}|${c.k}|${c.call}`);
      if (x) { c.tiv = x.tiv; c.delta = x.delta; }
    }
  } else {
    const tv = await tvP;
    if (!tv.length) {
      // TradingView nicht erreichbar heißt nicht „keine Optionen“ (der Sammler würde das Symbol sonst einen Tag lang auslassen)
      if (tvErr && (isNetworkError(tvErr) || tvErr.upstream >= 500 || tvErr.upstream === 429)) throw tvErr;
      throw expected('Keine Optionsdaten für ' + sym);
    }
    let oi = new Map();
    try { oi = await occOpenInterest(ticker); } catch (e) { notes.push('Open Interest nicht verfügbar (' + e.message + ')'); }
    contracts = tv.map((c) => {
      const o = oi.get(c.exp + '|' + c.k);
      return { ...c, last: null, vol: null, oi: o ? (c.call ? o.c : o.p) : null };
    });
    source = 'tradingview+occ';
    notes.push('Volumen ist für dieses Symbol nicht verfügbar.');
  }

  // Kurs je Kontrakt und eigene IV
  for (const c of contracts) {
    c.price = c.bid > 0 && c.ask > 0 && c.ask >= c.bid ? (c.bid + c.ask) / 2 : c.last > 0 ? c.last : null;
  }

  // Summen über alle Verfälle (für das Put/Call-Verhältnis und den Flow)
  const tot = { callOi: 0, putOi: 0, callVol: 0, putVol: 0, callPrem: 0, putPrem: 0 };
  for (const c of contracts) {
    if (c.call) { tot.callOi += c.oi || 0; tot.callVol += c.vol || 0; } else { tot.putOi += c.oi || 0; tot.putVol += c.vol || 0; }
    if (c.vol > 0 && c.price > 0) tot[c.call ? 'callPrem' : 'putPrem'] += c.vol * c.price * 100;
  }

  const exps = pickExpiries(contracts.map((c) => c.exp), now);
  const qt = quoteTime(now); // Restlaufzeit ab dem Zeitpunkt der Kurse
  const byExp = new Map(exps.map((e) => [e, []]));
  for (const c of contracts) byExp.get(c.exp)?.push(c);

  const expiries = [];
  const flow = [];
  const unusual = []; // Volumen > Open Interest: heute viele neue Positionen
  for (const exp of exps) {
    const T = yearsTo(exp, qt);
    const list = byExp.get(exp);
    const inRange = list.filter((c) => c.k >= S * 0.5 && c.k <= S * 1.6);
    // VIX-Optionen beziehen sich auf den VIX-Future des Verfalls: Forward aus der Put-Call-Parität,
    // IV nach Black-76 (= Black-Scholes mit S = F und q = r). Sonst F = S·e^((r−q)T).
    let F = S * Math.exp((r - q) * T), uS = S, uq = q;
    if (PARITY.has(ticker)) {
      const Fp = parityForward(inRange, T, r);
      if (Fp) { F = Fp; uS = Fp; uq = r; }
    }
    for (const c of inRange) c.iv = c.price ? impliedVol(c.call, c.price, uS, c.k, T, r, uq) : null;
    // Smile aus OTM-Optionen: Puts unter F, Calls darüber; nur mit echtem Bid und Ask (nicht aus alten „Last“-Kursen)
    const otm = (c) => (c.call ? c.k >= F : c.k < F);
    const smile = inRange.filter((c) => c.iv != null && otm(c) && c.bid > 0 && c.ask > 0).map((c) => ({ k: c.k, iv: c.iv })).sort((a, b) => a.k - b.k);
    // IV von TradingView zum Vergleich, ebenfalls über alle Strikes
    const tsmile = inRange.filter((c) => c.tiv > 0 && otm(c)).map((c) => ({ k: c.k, iv: r4(c.tiv) })).sort((a, b) => a.k - b.k);
    let atm = interp(smile, F);
    if (atm == null && smile.length) atm = smile.reduce((a, b) => (Math.abs(b.k - F) < Math.abs(a.k - F) ? b : a)).iv;
    // Straddle am Strike, der dem Spot am nächsten liegt
    const strikes = [...new Set(inRange.map((c) => c.k))].sort((a, b) => a - b);
    const pair = (k) => [inRange.find((c) => c.k === k && c.call), inRange.find((c) => c.k === k && !c.call)];
    let straddle = null, straddleK = null;
    for (const k of [...strikes].sort((a, b) => Math.abs(a - S) - Math.abs(b - S))) {
      const [c, p] = pair(k);
      if (c?.price && p?.price) { straddle = c.price + p.price; straddleK = k; break; }
    }
    const iv90 = interp(smile, 0.9 * F), iv110 = interp(smile, 1.1 * F);
    // Summen und Max Pain (alle Strikes des Verfalls)
    let callOi = 0, putOi = 0, callVol = 0, putVol = 0;
    for (const c of list) {
      if (c.call) { callOi += c.oi || 0; callVol += c.vol || 0; } else { putOi += c.oi || 0; putVol += c.vol || 0; }
    }
    let maxPain = null;
    if (callOi + putOi > 0) {
      const ks = [...new Set(list.map((c) => c.k))].sort((a, b) => a - b);
      let best = Infinity;
      for (const K of ks) {
        let pain = 0;
        for (const c of list) if (c.oi) pain += c.oi * (c.call ? Math.max(0, K - c.k) : Math.max(0, c.k - K));
        if (pain < best) { best = pain; maxPain = K; }
      }
    }
    // Strikes im Bereich ±4 Standardabweichungen
    const sd = (atm || 0.5) * Math.sqrt(T);
    const lo = F * Math.exp(-4 * sd), hi = F * Math.exp(4 * sd);
    const rows = strikes.filter((k) => k >= lo && k <= hi).map((k) => {
      const [c, p] = pair(k);
      const side = (o) => o && { bid: r2(o.bid), ask: r2(o.ask), last: r2(o.last), vol: o.vol, oi: o.oi, iv: r4(o.iv), tiv: r4(o.tiv), delta: r4(o.delta) };
      return { k, c: side(c), p: side(p) };
    });
    for (const c of inRange) {
      if (c.vol >= 100 && c.oi != null && c.vol > c.oi) {
        unusual.push({ exp, days: r2(T * 365), k: c.k, call: c.call, vol: c.vol, oi: c.oi, ratio: r2(c.oi > 0 ? c.vol / c.oi : c.vol), price: r2(c.price), iv: r4(c.iv), prem: c.price > 0 ? Math.round(c.vol * c.price * 100) : null, m: r4(c.k / S - 1) });
      }
      if (c.vol > 0 && c.price > 0) flow.push({ exp, k: c.k, call: c.call, vol: c.vol, oi: c.oi, price: r2(c.price), iv: r4(c.iv), prem: Math.round(c.vol * c.price * 100), m: r4(c.k / S - 1) });
    }
    expiries.push({
      exp, days: r2(T * 365), T: r4(T), F: r2(F), atm: r4(atm), straddle: r2(straddle), straddleK,
      em: r2(atm != null ? uS * atm * Math.sqrt(T) : null), emPct: r4(atm != null ? atm * Math.sqrt(T) : null),
      skew: r4(iv90 != null && iv110 != null ? iv90 - iv110 : null),
      callOi, putOi, callVol, putVol, pcrOi: r4(callOi ? putOi / callOi : null), pcrVol: r4(callVol ? putVol / callVol : null), maxPain,
      smile: smile.map((p) => ({ k: p.k, iv: r4(p.iv) })), tsmile, rows,
    });
  }

  // IV30: in der Gesamtvarianz (IV²·T) auf 30 Tage interpoliert, Verfälle unter 3 Tagen nicht benutzen
  const pts = expiries.filter((e) => e.atm != null && e.T >= 3 / 365).map((e) => ({ T: e.T, w: e.atm ** 2 * e.T, iv: e.atm }));
  const T30 = 30 / 365;
  let iv30 = null;
  if (pts.length) {
    const after = pts.findIndex((p) => p.T >= T30);
    if (after === 0) iv30 = pts[0].iv;
    else if (after === -1) iv30 = pts.at(-1).iv;
    else {
      const a = pts[after - 1], b = pts[after];
      iv30 = Math.sqrt((a.w + (b.w - a.w) * (T30 - a.T) / (b.T - a.T)) / T30);
    }
  }
  const front = expiries.find((e) => e.atm != null && e.T >= 3 / 365);
  const pcrOi = tot.callOi ? tot.putOi / tot.callOi : null;
  const pcrVol = tot.callVol ? tot.putVol / tot.callVol : null;

  flow.sort((a, b) => b.prem - a.prem);
  // stärkste zuerst: Verhältnis Volumen/OI, bei Gleichstand das Volumen
  unusual.sort((a, b) => b.ratio - a.ratio || b.vol - a.vol);
  const history = await saveSnapshot(ticker, { iv30: r4(iv30), atm: front?.atm ?? null, hv30: hv?.hv30 ?? null, price: r2(S), pcrOi: r4(pcrOi), pcrVol: r4(pcrVol) });

  const result = {
    symbol: sym, ticker, source, notes, at: now,
    spot: { ...spot, price: S }, r: r4(r), q: r4(q),
    iv30: r4(iv30), hv: hv ? { hv10: hv.hv10, hv20: hv.hv20, hv30: hv.hv30, hv60: hv.hv60 } : null, hvSeries: hv?.series || [],
    totals: { ...tot, callPrem: Math.round(tot.callPrem), putPrem: Math.round(tot.putPrem), pcrOi: r4(pcrOi), pcrVol: r4(pcrVol) },
    expiries, flow: flow.slice(0, 60), unusual: unusual.slice(0, 40), unusualCount: unusual.length, history,
  };
  // Alle Kontrakte (alle Verfälle und Strikes) für den Options-Sammler (optcollector.js). Nicht aufzählbar:
  // geht nicht mit in die Antwort von /api/options.
  Object.defineProperty(result, 'contracts', { value: contracts, enumerable: false });
  return result;
}

// ---------------------------------------------------------------- Kurzfassung für den Options-Scanner
/**
 * IV-Kennzahlen, Skew, Put/Call und ungewöhnliche Kontrakte eines Symbols (aus der zwischengespeicherten Kette).
 * IV-Rang/-Perzentil aus den eigenen Tageswerten (ab 10 Tagen), IV/HV als Ersatz solange die Historie fehlt.
 */
export async function summary(symbolIn) {
  const d = await chain(symbolIn);
  const ivs = (d.history || []).map((h) => h.iv30).filter((v) => v != null);
  const iv = d.iv30;
  const rank = ivs.length >= 10 && iv != null ? (iv - Math.min(...ivs)) / ((Math.max(...ivs) - Math.min(...ivs)) || 1) : null;
  const pctl = ivs.length >= 10 && iv != null ? ivs.filter((v) => v <= iv).length / ivs.length : null;
  const front = d.expiries.find((e) => e.atm != null && e.T >= 3 / 365 && e.smile?.length >= 3);
  // Smile des vorderen Verfalls als Kurve über der Moneyness (Strike/Forward − 1), ±25 %
  const smile = front ? front.smile.map((p) => ({ m: r4(p.k / front.F - 1), iv: p.iv })).filter((p) => Math.abs(p.m) <= 0.25) : [];
  return {
    symbol: d.symbol, ticker: d.ticker, source: d.source, at: d.at,
    price: d.spot.price, chp: d.spot.chp ?? null, description: d.spot.description || null, logoid: d.spot.logoid || null,
    iv30: iv, hv30: d.hv?.hv30 ?? null, ivHv: r2(iv != null && d.hv?.hv30 ? iv / d.hv.hv30 : null),
    ivRank: r4(rank), ivPctl: r4(pctl), ivDays: ivs.length,
    skew: front?.skew ?? null, skewExp: front?.exp ?? null, smile,
    pcrOi: d.totals.pcrOi, pcrVol: d.totals.pcrVol, callVol: d.totals.callVol, putVol: d.totals.putVol,
    hasVolume: d.source === 'nasdaq',
    unusual: d.unusual.slice(0, 25), unusualCount: d.unusualCount,
  };
}

/** Nur die erwartete Bewegung je Verfall (Indikator im Chart): 1–2 KB statt der ganzen Kette (bis 2 MB). */
export async function moves(symbolIn) {
  const d = await chain(symbolIn);
  return {
    symbol: d.symbol, at: d.at, price: d.spot.price,
    expiries: d.expiries.filter((e) => e.em > 0 || e.straddle > 0).map(({ exp, days, em, straddle }) => ({ exp, days, em, straddle })),
  };
}

// ---------------------------------------------------------------- IV-Historie (ein Eintrag je Handelstag)
// Einmal in den Speicher laden; Schreiben nacheinander und atomar (Hilfsdatei, dann umbenennen) – zwei Symbole
// gleichzeitig überschreiben sich so nicht gegenseitig. Ist die Datei kaputt, wird sie beiseitegelegt
// (iv_history.json.kaputt-<Zeit>) statt überschrieben.
let history = null; // Promise<{ ticker: [{ date, iv30, … }] }>
let histWrite = Promise.resolve();
let histDirty = false;
function loadHistory() {
  if (history) return history;
  history = (async () => {
    let text;
    try {
      text = await fs.readFile(HISTORY_FILE, 'utf8');
    } catch (e) {
      if (e.code === 'ENOENT') return Object.create(null); // noch keine Datei
      throw e;
    }
    try {
      const all = JSON.parse(text);
      if (!all || typeof all !== 'object' || Array.isArray(all)) throw new Error('unerwartetes Format');
      return Object.assign(Object.create(null), all);
    } catch (e) {
      const aside = `${HISTORY_FILE}.kaputt-${Date.now()}`;
      await fs.rename(HISTORY_FILE, aside).catch(() => {});
      console.warn(`IV-Historie: ${HISTORY_FILE} war beschädigt (${e.message}) – beiseitegelegt als ${path.basename(aside)}, beginne neu`);
      return Object.create(null);
    }
  })();
  const mine = history;
  mine.catch(() => { if (history === mine) history = null; }); // Lesefehler (Datei gesperrt …): beim nächsten Mal neu versuchen
  return mine;
}
function writeHistory() {
  if (histDirty) return; // ein Schreibvorgang wartet schon und nimmt den neuesten Stand mit
  histDirty = true;
  histWrite = histWrite.then(async () => {
    histDirty = false;
    const all = await history;
    if (!all) return;
    const json = JSON.stringify(all);
    await fs.mkdir(path.dirname(HISTORY_FILE), { recursive: true });
    const tmp = `${HISTORY_FILE}.${process.pid}.tmp`;
    await fs.writeFile(tmp, json);
    await fs.rename(tmp, HISTORY_FILE);
  }).catch((e) => console.warn('IV-Historie nicht gespeichert:', e.message));
}
async function saveSnapshot(ticker, snap) {
  let all;
  try {
    all = await loadHistory();
  } catch (e) {
    console.warn('IV-Historie nicht lesbar:', e.message);
    return [];
  }
  const d = new Date();
  if (d.getUTCDay() !== 0 && d.getUTCDay() !== 6 && snap.iv30 != null) {
    const list = all[ticker] || [];
    const day = isoDate(d.getTime());
    const i = list.findIndex((x) => x.date === day);
    const row = { date: day, ...snap };
    if (i >= 0) list[i] = row; else list.push(row);
    list.sort((a, b) => (a.date < b.date ? -1 : 1));
    all[ticker] = list.slice(-1500);
    writeHistory();
  }
  return (all[ticker] || []).slice(); // Kopie: die Antwort ändert sich nicht mehr nachträglich
}

// ---------------------------------------------------------------- Put/Call-Verlauf (alphaquery)
const PER_TYPES = ['10-Day', '20-Day', '30-Day', '60-Day', '90-Day', '120-Day', '150-Day', '180-Day'];
export function putCallHistory(symbolIn, per = '60-Day', kind = 'oi') {
  const ticker = tickerOf(normalize(symbolIn));
  const perType = PER_TYPES.includes(per) ? per : '60-Day';
  const identifier = kind === 'volume' ? 'put-call-ratio-volume' : 'put-call-ratio-oi';
  return cached(`pcr:${ticker}:${perType}:${identifier}`, 10 * 60_000, async () => {
    const url = `https://www.alphaquery.com/data/option-statistic-chart?ticker=${encodeURIComponent(ticker)}&perType=${perType}&identifier=${identifier}`;
    const j = await getJson(url);
    return (Array.isArray(j) ? j : []).filter((p) => p && p.value != null && p.x).map((p) => ({ date: String(p.x).slice(0, 10), value: r4(Number(p.value)) }));
  });
}
