// Options-Sammler: EIN Sammler für den ganzen Server (alle Konten zusammen).
//
// Welche Symbole: alle, die in irgendeiner Watchlist irgendeines Kontos stehen – jedes nur einmal (auch wenn
// es 100 Leute in der Watchlist haben). Steht ein Symbol in keiner Watchlist mehr, wird es nicht mehr gesammelt.
// Symbole ohne Optionen (Krypto, Devisen, nicht-US-Aktien …) werden übersprungen und erst nach 24 h neu geprüft.
//
// Was: alles, was die Seite an Optionsdaten nutzt (datasource/options.js):
//   * jeder Kontrakt (alle Verfälle, alle Strikes): Bid, Ask, Letzter, Volumen, Open Interest, IV und Delta
//     von TradingView. Die eigene IV wird nicht gespeichert: sie folgt aus Bid/Ask, Kurs, Zins und
//     Dividendenrendite (alle gespeichert) und würde sich bei jeder Kursbewegung für alle Kontrakte ändern.
//   * Kennzahlen: Kurs, Zins, Dividendenrendite, IV30, HV10/20/30/60, Put/Call (OI und Volumen), Prämien
//   * je Verfall: ATM-IV, erwartete Bewegung, Straddle, Skew, Forward, Max Pain, OI/Volumen Calls und Puts
//   * einmal am Tag: Put/Call-Verlauf (alphaquery, OI und Volumen)
//   Flow, ungewöhnliche Kontrakte und Smile werden nicht extra gespeichert – sie lassen sich aus den
//   Kontrakten jederzeit neu berechnen (das wäre doppelt).
//
// Ohne Doppeltes: je Symbol und Tag eine Datei opt_data/<TICKER>/<JJJJ-MM-TT>.ndjson. Die erste Zeile des
// Tages ist ein vollständiger Stand („full“), danach kommen nur noch Änderungen („delta“): geänderte oder
// neue Kontrakte, weggefallene Kontrakte, geänderte Kennzahlen/Verfälle. Hat sich nichts geändert (z. B.
// nachts oder am Wochenende), wird gar nichts geschrieben. Ältere Tage werden mit gzip gepackt.
// readDay() setzt aus diesen Zeilen jeden gespeicherten Zeitpunkt wieder zusammen.
//
// Takt: während der US-Handelszeit alle 15 Minuten (so oft ändern sich die verzögerten Kurse), sonst stündlich.
// Abrufe nacheinander mit Pause, damit die Datenquellen nicht überlastet werden.
// Keine Verbindung (zwei Symbole nacheinander ohne Netz, z. B. DNS-Aussetzer): Runde abbrechen und nach 5 Minuten
// neu versuchen – im Log steht dann nur eine Zeile beim Ausfall und eine, wenn die Verbindung wieder da ist.
//
//   FV_OPTDATA     eigener Ordner (Standard: opt_data neben web/, wie acc_data)
//   FV_OPTARCHIVE  Spiegel der täglichen Sicherung (backup.js, Standard D:\bxai-backup\archiv\opt_data; leer = keiner).
//                  Tage, die hier fehlen, werden dort gesucht.
//   FV_OPT_MIN_FREE_GB  Platzschutz (Standard 5): wird es auf dem Laufwerk knapp (unter dem Doppelten), werden alte Tage
//                  (älter als 30 Tage), die schon unverändert im Spiegel liegen, hier gelöscht; unter dem Wert selbst
//                  wird nichts mehr gespeichert, statt die Platte vollzuschreiben.
//   FV_OPTCOLLECT  "0" schaltet den Sammler ab
//   FV_OPTCOLLECT_DELAY / FV_OPTCOLLECT_RETRY  erste Runde bzw. neuer Versuch ohne Verbindung (ms, für Tests)
import fs from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import * as options from './datasource/options.js';
import { watchlistSymbols } from './accounts.js';
import { brief } from './log.js';

const gzip = promisify(zlib.gzip);
const gunzip = promisify(zlib.gunzip);
const ROOT = path.dirname(fileURLToPath(import.meta.url));
const DIR = process.env.FV_OPTDATA || path.join(ROOT, '..', 'opt_data');
const ARCHIVE = process.env.FV_OPTARCHIVE ?? path.join(process.env.FV_BACKUP_DISK || 'D:\\bxai-backup', 'archiv', 'opt_data');
const MIN_FREE = (Number(process.env.FV_OPT_MIN_FREE_GB) || 5) * 1024 ** 3;
const KEEP_LOCAL_DAYS = 30; // so viele Tage bleiben immer hier, auch wenn es knapp wird
const OPEN_EVERY = 15 * 60_000;
const CLOSED_EVERY = 60 * 60_000;
const GAP_MS = 3000; // Pause zwischen zwei Symbolen
const NO_OPTIONS_RETRY = 24 * 3600_000;
const OFFLINE_RETRY = Math.max(60_000, Number(process.env.FV_OPTCOLLECT_RETRY) || 5 * 60_000); // keine Verbindung: dann neu versuchen
const minutes = (ms) => { const n = Math.max(1, Math.round(ms / 60_000)); return n === 1 ? '1 Minute' : `${n} Minuten`; };
const DAY_RE = /^(\d{4}-\d{2}-\d{2})\.ndjson$/;

// Nur US-Börsen (die Optionsdaten kommen von US-Börsen); Kürzel ohne Börse sind auch erlaubt (z. B. „SPX“)
const US_EXCHANGES = new Set(['NASDAQ', 'NYSE', 'AMEX', 'NYSEARCA', 'ARCA', 'BATS', 'CBOE', 'SP', 'TVC', 'NYSE_ARCA']);
const candidate = (s) => !s.includes(':') || US_EXCHANGES.has(s.split(':')[0]);
// Ticker = Ordnername: muss mit Buchstabe/Ziffer beginnen (kein „.“ oder „..“ – das wäre ein anderer Ordner); sonst ''
const tickerOf = (s) => {
  const t = s.split(':').pop().replace(/[^A-Z0-9.]/g, '');
  return /^[A-Z0-9][A-Z0-9.]{0,39}$/.test(t) ? t : '';
};

const state = new Map(); // ticker -> { day, contracts: Map(key -> json), summary: json, expiries: Map(exp -> json), saved, lines }
const noOptions = new Map(); // ticker -> Zeitpunkt der letzten Prüfung
const pcrDay = new Map(); // ticker -> Tag, an dem der Put/Call-Verlauf zuletzt geholt wurde
const stats = { running: false, startedAt: null, lastRun: null, lastDuration: null, lastError: null, offlineSince: null, symbols: 0, collected: 0, unchanged: 0, writes: 0 };
let timer = null;

// ---------------------------------------------------------------- Zeit
function nyParts(now) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hourCycle: 'h23', weekday: 'short', hour: '2-digit', minute: '2-digit', year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(new Date(now)).map((x) => [x.type, x.value]));
  return { wd: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday), mins: +p.hour * 60 + +p.minute, day: `${p.year}-${p.month}-${p.day}` };
}
/** US-Handelszeit (Mo–Fr 9:30–16:15 New York; 15 Minuten länger für die verzögerten Schlusskurse). */
export function usMarketOpen(now = Date.now()) {
  const { wd, mins } = nyParts(now);
  return wd >= 1 && wd <= 5 && mins >= 570 && mins <= 975;
}
/** Handelstag in New York (Dateiname). */
const tradeDay = (now) => nyParts(now).day;

// ---------------------------------------------------------------- Daten aus der Kette
const num = (v) => (v == null || !Number.isFinite(v) ? null : v);
const r4 = (v) => (v == null || !Number.isFinite(v) ? null : Math.round(v * 1e4) / 1e4);

/** Kontrakte als { "2026-12-18|250|C": [bid, ask, last, vol, oi, tvIv, delta] } */
function contractMap(d) {
  const out = new Map();
  for (const c of d.contracts || []) {
    const key = `${c.exp}|${c.k}|${c.call ? 'C' : 'P'}`;
    out.set(key, JSON.stringify([num(c.bid), num(c.ask), num(c.last), num(c.vol), num(c.oi), r4(c.tiv), r4(c.delta)]));
  }
  return out;
}
function summaryOf(d) {
  return JSON.stringify({
    source: d.source, price: d.spot?.price ?? null, chp: d.spot?.chp ?? null, r: d.r, q: d.q,
    iv30: d.iv30, hv: d.hv, totals: d.totals,
  });
}
function expiryMap(d) {
  const out = new Map();
  for (const e of d.expiries || []) {
    out.set(e.exp, JSON.stringify({
      days: e.days, F: e.F, atm: e.atm, straddle: e.straddle, straddleK: e.straddleK, em: e.em, emPct: e.emPct, skew: e.skew,
      callOi: e.callOi, putOi: e.putOi, callVol: e.callVol, putVol: e.putVol, pcrOi: e.pcrOi, pcrVol: e.pcrVol, maxPain: e.maxPain,
    }));
  }
  return out;
}
const parseMap = (m) => Object.fromEntries([...m].map(([k, v]) => [k, JSON.parse(v)]));

// ---------------------------------------------------------------- Dateien
const tickerDir = (t) => path.join(DIR, t);
const dayFile = (t, day) => path.join(tickerDir(t), day + '.ndjson');

/** Zeilen eines Tages (auch gepackt) – leer, wenn es den Tag nicht gibt. Fehlt er hier, aus dem Spiegel (ARCHIVE). */
async function readLines(t, day) {
  if (!t) return [];
  let text = null;
  try { text = await fs.readFile(dayFile(t, day), 'utf8'); } catch {
    try { text = (await gunzip(await fs.readFile(dayFile(t, day) + '.gz'))).toString('utf8'); } catch {
      // im Spiegel nur gepackte (abgeschlossene) Tage
      if (!ARCHIVE) return [];
      try { text = (await gunzip(await fs.readFile(path.join(ARCHIVE, t, day + '.ndjson.gz')))).toString('utf8'); } catch { return []; }
    }
  }
  return text.split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
}

/** Freier Platz auf dem Laufwerk der Daten (Infinity, wenn unbekannt). */
async function freeBytes() {
  try {
    const st = await fs.statfs(DIR);
    return st.bavail * st.bsize;
  } catch {
    return Infinity;
  }
}

/**
 * Platz schaffen: die ältesten Tage (älter als KEEP_LOCAL_DAYS), die schon in gleicher Größe im Spiegel liegen,
 * hier löschen – readLines liest sie danach von dort. Ungesichertes wird nie gelöscht.
 */
async function makeRoom() {
  if (!ARCHIVE) return 0;
  const today = tradeDay(Date.now());
  const cut = new Date(Date.parse(today + 'T00:00:00Z') - KEEP_LOCAL_DAYS * 86400_000).toISOString().slice(0, 10);
  const old = [];
  for (const t of await fs.readdir(DIR).catch(() => [])) {
    if (!/^[A-Z0-9][A-Z0-9.]{0,39}$/.test(t)) continue;
    for (const f of await fs.readdir(tickerDir(t)).catch(() => [])) {
      const m = /^(\d{4}-\d{2}-\d{2})\.ndjson\.gz$/.exec(f);
      if (m && m[1] < cut) old.push([m[1], t, f]);
    }
  }
  old.sort((a, b) => a[0].localeCompare(b[0]));
  let freed = 0;
  for (const [, t, f] of old) {
    if (await freeBytes() >= MIN_FREE * 2) break;
    const here = path.join(tickerDir(t), f), copy = path.join(ARCHIVE, t, f);
    const [a, b] = await Promise.all([fs.stat(here).catch(() => null), fs.stat(copy).catch(() => null)]);
    if (!a || !b || a.size !== b.size) continue; // noch nicht gesichert: behalten
    await fs.rm(here, { force: true });
    freed += a.size;
  }
  if (freed) console.log(`Options-Sammler: Platz knapp – ${Math.round(freed / 1024 ** 2)} MB alter Tage entfernt (liegen weiter in ${ARCHIVE})`);
  return freed;
}

/** Zeilen nacheinander anwenden: liefert jeden gespeicherten Stand { t, summary, expiries, contracts }. */
export function replay(lines) {
  const out = [];
  let cur = null;
  for (const l of lines) {
    if (l.type === 'full' || !cur) {
      cur = { summary: l.summary || {}, expiries: { ...(l.expiries || {}) }, contracts: { ...(l.contracts || {}) } };
    } else {
      if (l.summary) cur.summary = l.summary;
      for (const [k, v] of Object.entries(l.expiries || {})) cur.expiries[k] = v;
      for (const k of l.expiriesRemoved || []) delete cur.expiries[k];
      for (const [k, v] of Object.entries(l.contracts || {})) cur.contracts[k] = v;
      for (const k of l.removed || []) delete cur.contracts[k];
    }
    out.push({ t: l.t, summary: cur.summary, expiries: { ...cur.expiries }, contracts: { ...cur.contracts } });
  }
  return out;
}

/**
 * Gespeicherte Stände eines Tages. Kontrakte als { key: { bid, ask, last, vol, oi, tiv, delta } }.
 * at: nur den Stand zu diesem Zeitpunkt (ms, letzter Stand davor); sonst alle Stände.
 */
export async function readDay(symbol, day, at = null) {
  const t = tickerOf(String(symbol).toUpperCase());
  const snaps = replay(await readLines(t, day));
  const expand = (s) => ({
    t: s.t, summary: s.summary, expiries: s.expiries,
    contracts: Object.fromEntries(Object.entries(s.contracts).map(([k, a]) => [k, { bid: a[0], ask: a[1], last: a[2], vol: a[3], oi: a[4], tiv: a[5], delta: a[6] }])),
  });
  if (at != null) {
    const s = snaps.filter((x) => x.t <= at).at(-1);
    return s ? expand(s) : null;
  }
  return snaps.map(expand);
}

/** Letzten Stand eines Tages aus der Datei laden (nach einem Neustart: sonst würde alles nochmal geschrieben). */
async function restore(t, day) {
  const snaps = replay(await readLines(t, day));
  const last = snaps.at(-1);
  if (!last) return null;
  return {
    day,
    contracts: new Map(Object.entries(last.contracts).map(([k, v]) => [k, JSON.stringify(v)])),
    summary: JSON.stringify(last.summary),
    expiries: new Map(Object.entries(last.expiries).map(([k, v]) => [k, JSON.stringify(v)])),
    saved: last.t,
    lines: snaps.length,
  };
}

/** Vergangene Tage packen (gzip), Original danach löschen. */
async function packOld(t, today) {
  let names = [];
  try { names = await fs.readdir(tickerDir(t)); } catch { return; }
  for (const n of names) {
    const m = DAY_RE.exec(n);
    if (!m || m[1] >= today) continue;
    const f = path.join(tickerDir(t), n);
    try {
      await fs.writeFile(f + '.gz', await gzip(await fs.readFile(f)));
      await fs.rm(f);
    } catch (e) { console.warn(`Options-Sammler: ${f} nicht gepackt (${e.message})`); }
  }
}

/** '\n', wenn die Datei nicht leer ist und nicht mit einem Zeilenumbruch endet; sonst ''. */
async function missingNewline(file) {
  let fh;
  try {
    fh = await fs.open(file, 'r');
    const { size } = await fh.stat();
    if (!size) return '';
    const { buffer } = await fh.read(Buffer.alloc(1), 0, 1, size - 1);
    return buffer[0] === 0x0a ? '' : '\n';
  } catch {
    return ''; // gibt es noch nicht
  } finally {
    await fh?.close().catch(() => {});
  }
}

// ---------------------------------------------------------------- Sammeln
/** Ein Symbol: Kette holen, nur Neues anhängen. true = etwas geschrieben. */
async function collectOne(symbol, now) {
  const t = tickerOf(symbol);
  const d = await options.chain(symbol);
  const day = tradeDay(now);
  let st = state.get(t);
  if (!st || st.day !== day) {
    await packOld(t, day);
    st = (await restore(t, day)) || { day, contracts: null, summary: null, expiries: null, saved: null, lines: 0 };
    state.set(t, st);
  }
  const contracts = contractMap(d), summary = summaryOf(d), expiries = expiryMap(d);
  let line;
  if (!st.contracts) {
    line = { t: now, type: 'full', summary: JSON.parse(summary), expiries: parseMap(expiries), contracts: parseMap(contracts) };
  } else {
    const changed = {}, removed = [], exChanged = {}, exRemoved = [];
    for (const [k, v] of contracts) if (st.contracts.get(k) !== v) changed[k] = JSON.parse(v);
    for (const k of st.contracts.keys()) if (!contracts.has(k)) removed.push(k);
    for (const [k, v] of expiries) if (st.expiries.get(k) !== v) exChanged[k] = JSON.parse(v);
    for (const k of st.expiries.keys()) if (!expiries.has(k)) exRemoved.push(k);
    const sumChanged = summary !== st.summary;
    if (!sumChanged && !Object.keys(changed).length && !removed.length && !Object.keys(exChanged).length && !exRemoved.length) {
      stats.unchanged++;
      return false; // nichts Neues: nichts schreiben
    }
    line = { t: now, type: 'delta' };
    if (sumChanged) line.summary = JSON.parse(summary);
    if (Object.keys(exChanged).length) line.expiries = exChanged;
    if (exRemoved.length) line.expiriesRemoved = exRemoved;
    if (Object.keys(changed).length) line.contracts = changed;
    if (removed.length) line.removed = removed;
  }
  await fs.mkdir(tickerDir(t), { recursive: true });
  // Erstes Anhängen an diese Datei seit dem Start: endet sie mitten in einer Zeile (Absturz beim Schreiben),
  // erst einen Zeilenumbruch – sonst klebte die neue Zeile an der halben und beide wären verloren.
  const file = dayFile(t, day);
  const pre = st.checked === file ? '' : await missingNewline(file);
  st.checked = file;
  await fs.appendFile(file, pre + JSON.stringify(line) + '\n');
  Object.assign(st, { contracts, summary, expiries, saved: now, lines: st.lines + 1 });
  stats.writes++;
  return true;
}

/** Put/Call-Verlauf (alphaquery) einmal am Tag holen und Tag für Tag zusammenführen (jedes Datum nur einmal). */
async function collectPcr(symbol, now) {
  const t = tickerOf(symbol);
  const day = tradeDay(now);
  if (pcrDay.get(t) === day) return;
  const file = path.join(tickerDir(t), 'pcr.json');
  let all = { oi: {}, volume: {} };
  try { all = { ...all, ...JSON.parse(await fs.readFile(file, 'utf8')) }; } catch { /* neu */ }
  let added = 0;
  for (const kind of ['oi', 'volume']) {
    const series = await options.putCallHistory(symbol, '180-Day', kind).catch(() => []);
    for (const p of series) {
      if (p.date && p.value != null && all[kind][p.date] !== p.value) { all[kind][p.date] = p.value; added++; }
    }
  }
  if (added) {
    await fs.mkdir(tickerDir(t), { recursive: true });
    await fs.writeFile(file + '.tmp', JSON.stringify(all));
    await fs.rename(file + '.tmp', file);
  }
  pcrDay.set(t, day);
}

const NO_OPT_RE = /Keine Optionsdaten|nur für US|Kein Kurs|Symbol fehlt|invalid symbol|NO_DATA/i;

/** Eine Runde über alle Symbole. Ergebnis true: abgebrochen, weil keine Verbindung (dann bald neu versuchen). */
async function cycle() {
  const started = Date.now();
  // Platzschutz: knapp -> gesicherte alte Tage entfernen; zu knapp -> diese Runde nichts schreiben
  let free = await freeBytes();
  if (free < MIN_FREE * 2) {
    await makeRoom().catch((e) => console.warn('Options-Sammler: Platz schaffen fehlgeschlagen:', e.message));
    free = await freeBytes();
  }
  if (free < MIN_FREE) {
    if (!stats.lowDisk) console.warn(`Options-Sammler: weniger als ${MIN_FREE / 1024 ** 3} GB frei auf dem Laufwerk von ${DIR} – es wird nichts gespeichert, bis wieder Platz ist`);
    stats.lowDisk = true;
    stats.lastRun = started;
    return false;
  }
  if (stats.lowDisk) console.log('Options-Sammler: wieder genug Platz – es wird wieder gespeichert');
  stats.lowDisk = false;
  stats.running = true;
  stats.lastError = null;
  let netFails = 0, lastNet = null, ok = 0;
  try {
    // Symbole aller Watchlists, je Ticker nur einmal (NASDAQ:AAPL und AAPL sind dasselbe)
    // dazu die im Admin-Panel zusätzlich eingetragenen; gesperrte nie
    const byTicker = new Map();
    const cfg = await loadSettings();
    const blocked = new Set(cfg.blocked);
    for (const s of [...(await watchlistSymbols()), ...cfg.extra]) {
      if (!candidate(s)) continue;
      const t = tickerOf(s);
      if (!t || blocked.has(t)) continue;
      if (!byTicker.has(t) || s.includes(':')) byTicker.set(t, s);
    }
    stats.symbols = byTicker.size;
    // Nicht mehr beobachtete Ticker vergessen (Zustand im Speicher; die Dateien bleiben)
    for (const t of state.keys()) if (!byTicker.has(t)) state.delete(t);
    let n = 0;
    for (const [t, symbol] of byTicker) {
      const checked = noOptions.get(t);
      if (checked && started - checked < NO_OPTIONS_RETRY) continue;
      if (n++) await new Promise((r) => setTimeout(r, GAP_MS));
      try {
        await collectOne(symbol, Date.now());
        netFails = 0;
        ok++;
        noOptions.delete(t);
        stats.collected++;
        await collectPcr(symbol, Date.now());
      } catch (e) {
        if (options.isNetworkError(e)) {
          // Netz weg (nicht das Symbol): beim zweiten Symbol in Folge lohnt der Rest der Runde nicht
          lastNet = `${t}: ${brief(e)}`;
          if (++netFails >= 2) break;
          if (!stats.offlineSince) console.warn('Options-Sammler:', lastNet);
          continue;
        }
        netFails = 0;
        if (NO_OPT_RE.test(e?.message || '') || e?.code === 'SYMBOL_ERROR') noOptions.set(t, started); // keine Optionen: morgen wieder prüfen
        else { stats.lastError = `${t}: ${brief(e)}`; console.warn('Options-Sammler:', stats.lastError); }
      }
    }
  } catch (e) {
    stats.lastError = brief(e);
    console.warn('Options-Sammler:', stats.lastError);
  } finally {
    stats.running = false;
    stats.lastRun = started;
    stats.lastDuration = Date.now() - started;
  }
  if (netFails >= 2) {
    stats.lastError = lastNet;
    if (!stats.offlineSince) { // nur einmal je Ausfall ins Log
      stats.offlineSince = started;
      console.warn(`Options-Sammler: keine Verbindung (${lastNet}) – neuer Versuch nach ${minutes(OFFLINE_RETRY)}`);
    }
    return true;
  }
  if (stats.offlineSince && ok) {
    console.log(`Options-Sammler: Verbindung wieder da (nach ${minutes(Date.now() - stats.offlineSince)})`);
    stats.offlineSince = null;
  }
  return false;
}

function schedule(delay) {
  clearTimeout(timer);
  stats.nextRun = Date.now() + delay;
  timer = setTimeout(async () => {
    const t0 = Date.now();
    const offline = await cycle();
    const every = offline ? OFFLINE_RETRY : usMarketOpen() ? OPEN_EVERY : CLOSED_EVERY;
    schedule(Math.max(60_000, every - (Date.now() - t0)));
  }, delay);
  timer.unref?.();
}

/** Sammler starten (einmal je Server). */
export function startCollector() {
  if (process.env.FV_OPTCOLLECT === '0' || stats.startedAt) return;
  stats.startedAt = Date.now();
  console.log(`Options-Sammler: aktiv, Daten in ${DIR}`);
  schedule(Number(process.env.FV_OPTCOLLECT_DELAY) || 30_000); // kurz nach dem Start
}

/** Zeitpunkte der gespeicherten Stände eines Tages (ms). */
export async function dayTimes(symbol, day) {
  return (await readLines(tickerOf(String(symbol).toUpperCase()), day)).map((l) => l.t);
}

/** Stand für die Übersicht (ohne Kontodaten). */
export async function collectorStatus() {
  const tickers = {};
  for (const [t, st] of state) tickers[t] = { day: st.day, saved: st.saved, lines: st.lines, contracts: st.contracts?.size ?? 0 };
  let bytes = 0;
  try {
    for (const t of await fs.readdir(DIR)) {
      for (const f of await fs.readdir(path.join(DIR, t)).catch(() => [])) bytes += (await fs.stat(path.join(DIR, t, f)).catch(() => ({ size: 0 }))).size;
    }
  } catch { /* noch nichts gesammelt */ }
  return {
    ...stats, dir: DIR, marketOpen: usMarketOpen(), bytes, tickers,
    free: await freeBytes(), minFree: MIN_FREE, archive: ARCHIVE || null,
    noOptions: [...noOptions.keys()].sort(),
  };
}

/** Einen Durchlauf sofort ausführen (Tests, manuell). */
export const collectNow = () => cycle();

// ---------------------------------------------------------------- Admin-Panel
// Einstellungen in <DIR>/_settings.json (Ordnernamen von Tickern beginnen nie mit „_“):
//   extra:   zusätzlich sammeln, auch wenn es in keiner Watchlist steht (z. B. "NASDAQ:NVDA")
//   blocked: nie sammeln (Ticker, z. B. "GOLD")
const SETTINGS_FILE = path.join(DIR, '_settings.json');
const SETTING_SYMBOL_RE = /^[A-Z0-9_.!:\-/&]{1,64}$/;
async function loadSettings() {
  try {
    const s = JSON.parse(await fs.readFile(SETTINGS_FILE, 'utf8'));
    return { extra: Array.isArray(s.extra) ? s.extra : [], blocked: Array.isArray(s.blocked) ? s.blocked : [] };
  } catch {
    return { extra: [], blocked: [] };
  }
}
export const collectorSettings = loadSettings;

/** Einstellungen ändern: { addExtra, removeExtra, block, unblock } (je ein Symbol bzw. Ticker). */
export async function updateCollectorSettings(ch) {
  const s = await loadSettings();
  const sym = (v) => {
    const x = String(v || '').trim().toUpperCase();
    if (!SETTING_SYMBOL_RE.test(x) || !tickerOf(x)) throw Object.assign(new Error('Ungültiges Symbol'), { expected: true });
    return x;
  };
  if (ch.addExtra) {
    const x = sym(ch.addExtra);
    if (!candidate(x)) throw Object.assign(new Error('Nur US-Symbole haben Optionen (z. B. NASDAQ:NVDA oder SPY)'), { expected: true });
    if (!s.extra.includes(x)) s.extra.push(x);
    s.blocked = s.blocked.filter((t) => t !== tickerOf(x));
  }
  if (ch.removeExtra) s.extra = s.extra.filter((x) => x !== String(ch.removeExtra).toUpperCase());
  if (ch.block) {
    const t = tickerOf(sym(ch.block));
    if (!s.blocked.includes(t)) s.blocked.push(t);
    s.extra = s.extra.filter((x) => tickerOf(x) !== t);
  }
  if (ch.unblock) s.blocked = s.blocked.filter((t) => t !== String(ch.unblock).toUpperCase());
  s.extra.sort();
  s.blocked.sort();
  await fs.mkdir(DIR, { recursive: true });
  await fs.writeFile(SETTINGS_FILE + '.tmp', JSON.stringify(s, null, 1));
  await fs.rename(SETTINGS_FILE + '.tmp', SETTINGS_FILE);
  return s;
}

/** Runde jetzt starten (läuft im Hintergrund; danach geht der normale Takt weiter). */
export function runNow() {
  if (stats.running) throw Object.assign(new Error('Der Sammler läuft gerade schon'), { expected: true });
  if (!stats.startedAt) throw Object.assign(new Error('Der Sammler ist abgeschaltet (FV_OPTCOLLECT=0)'), { expected: true });
  schedule(0);
}

/** Je Ticker-Ordner: Tage, Größe, neuester Tag, letzter Put/Call-Wert. */
export async function tickerDetails() {
  const out = [];
  let names = [];
  try { names = await fs.readdir(DIR, { withFileTypes: true }); } catch { return out; }
  for (const d of names) {
    if (!d.isDirectory() || !/^[A-Z0-9][A-Z0-9.]{0,39}$/.test(d.name)) continue;
    const t = d.name;
    let bytes = 0, days = 0, first = null, last = null, pcr = null;
    for (const f of await fs.readdir(tickerDir(t)).catch(() => [])) {
      const st = await fs.stat(path.join(tickerDir(t), f)).catch(() => null);
      if (!st) continue;
      bytes += st.size;
      const m = /^(\d{4}-\d{2}-\d{2})\.ndjson(\.gz)?$/.exec(f);
      if (m) {
        days++;
        if (!first || m[1] < first) first = m[1];
        if (!last || m[1] > last) last = m[1];
      }
      if (f === 'pcr.json') {
        try {
          const all = JSON.parse(await fs.readFile(path.join(tickerDir(t), f), 'utf8'));
          const lastOf = (o) => { const k = Object.keys(o || {}).sort().at(-1); return k ? { date: k, value: o[k] } : null; };
          pcr = { oi: lastOf(all.oi), volume: lastOf(all.volume) };
        } catch { /* kaputt: ohne */ }
      }
    }
    const st = state.get(t);
    out.push({ ticker: t, bytes, days, first, last, pcr, saved: st?.saved ?? null, lines: st?.lines ?? null, contracts: st?.contracts?.size ?? null, active: state.has(t), noOptions: noOptions.has(t) });
  }
  return out.sort((a, b) => a.ticker.localeCompare(b.ticker));
}

/** Tagesdateien löschen, die älter als `keepDays` Tage sind (alle Ticker oder nur `ticker`). Der laufende Tag bleibt immer. */
export async function deleteOldDays(keepDays, ticker = null) {
  keepDays = Math.max(1, Math.floor(Number(keepDays) || 0));
  const today = tradeDay(Date.now());
  const cut = new Date(Date.parse(today + 'T00:00:00Z') - (keepDays - 1) * 86400_000).toISOString().slice(0, 10);
  let files = 0, bytes = 0;
  const list = ticker ? [String(ticker).toUpperCase()] : (await tickerDetails()).map((x) => x.ticker);
  for (const t of list) {
    if (!/^[A-Z0-9][A-Z0-9.]{0,39}$/.test(t)) continue;
    for (const f of await fs.readdir(tickerDir(t)).catch(() => [])) {
      const m = /^(\d{4}-\d{2}-\d{2})\.ndjson(\.gz)?$/.exec(f);
      if (!m || m[1] >= cut || m[1] >= today) continue;
      const p = path.join(tickerDir(t), f);
      const st = await fs.stat(p).catch(() => null);
      await fs.rm(p, { force: true });
      files++;
      bytes += st?.size || 0;
    }
  }
  return { files, bytes, before: cut };
}
