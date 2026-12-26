// Kerzen-Sammler: EIN Sammler für den ganzen Server (alle Konten zusammen), wie der Options-Sammler.
//
// Welche Symbole: alle, die in irgendeiner Watchlist irgendeines Kontos stehen, dazu jedes, das jemand in den
// letzten SEEN_DAYS Tagen im Chart geöffnet hat (candle_data/_seen.json, höchstens SEEN_MAX) – jedes nur einmal.
// Fällt ein Symbol aus beidem heraus, wird es nicht mehr weiter gesammelt (die Dateien bleiben).
//
// Ausliefern (archiveFirst): Der Chart bekommt die Kerzen aus diesem Archiv; TradingView wird nur noch nach den
// Kerzen seit der letzten gespeicherten gefragt (plus etwas Überlappung zum Abgleich). Passt die Überlappung
// nicht (Split noch nicht umgerechnet, Lücke) oder reicht das Archiv nicht, gilt der alte Weg: alles bei
// TradingView holen, ältere Kerzen aus dem Archiv davor setzen (olderBars).
//
// Was: Kerzen in allen Zeiteinheiten des Charts (ohne Sekunden): 1, 3, 5, 15, 30, 45 Minuten, 1, 2, 3, 4 Stunden,
// Tag, Woche, Monat. Jede Zeiteinheit wird direkt bei TradingView geholt (nicht aus 1-Minuten-Kerzen
// zusammengesetzt): größere Zeiteinheiten reichen so viel weiter zurück. Beim ersten Mal so viele Kerzen, wie
// TradingView hergibt (maxBars), danach nur noch die neuen. Intraday mit der längsten Handelszeit, die das
// Symbol hat (24h > vor-/nachbörslich > normal) – daraus lässt sich jede kürzere herausfiltern. Tag/Woche/Monat
// mit normaler Handelszeit (wie der Chart). Gespeichert werden nur abgeschlossene Kerzen.
//
// Dateien (Ordner candle_data neben web/, wie opt_data):
//   <SYMBOL>/<tf>/<JJJJ-MM>.csv      Minuten/Stunden: je Monat (UTC) eine Datei, ältere Monate gzip (.csv.gz)
//   <SYMBOL>/<tf>.csv                Tag, Woche, Monat: eine Datei
//   <SYMBOL>/_meta.json              Symbol, Handelszeit, je Zeiteinheit erste/letzte Kerze, Anzahl, letzter Abruf
// Zeile: zeit(Unix-Sekunden),open,high,low,close,volume – nach Zeit sortiert, ohne Kopfzeile.
// Ordnername = Symbol mit „_“ statt „:“ (NASDAQ:AAPL -> NASDAQ_AAPL).
//
// Aktiensplits: TradingView passt die ganze Historie an. Weichen die letzten gespeicherten Kerzen um denselben
// Faktor von den neu geholten ab, werden alle gespeicherten Kerzen dieser Zeiteinheit umgerechnet.
// Lücken (Server war länger aus, als TradingView zurückreicht) lassen sich nicht füllen – sie stehen im Log.
//
// Takt: alle 5 Minuten wird geschaut, was fällig ist (1 Minute stündlich, 4 Stunden täglich …), Abrufe
// nacheinander mit Pause. Unter MIN_FREE_GB freiem Platz wird nichts mehr geschrieben.
//
//   FV_CANDLEDATA     eigener Ordner (Standard: candle_data neben web/)
//   FV_CANDLECOLLECT  "0" schaltet den Sammler ab
//   FV_CANDLE_MIN_FREE_GB  Mindestplatz auf dem Laufwerk (Standard 5)
import fs from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import * as source from './datasource/tradingview.js';
import { watchlistSymbols } from './accounts.js';
import { brief } from './log.js';

const gzip = promisify(zlib.gzip);
const gunzip = promisify(zlib.gunzip);
const ROOT = path.dirname(fileURLToPath(import.meta.url));
const DIR = process.env.FV_CANDLEDATA || path.join(ROOT, '..', 'candle_data');
const MIN_FREE = (Number(process.env.FV_CANDLE_MIN_FREE_GB) || 5) * 1024 ** 3;
const ROUND_EVERY = 5 * 60_000;
const GAP_MS = Number(process.env.FV_CANDLE_GAP_MS ?? 1500); // Pause zwischen zwei Abrufen
const H = 3600_000;

// Zeiteinheit -> Länge einer Kerze (s) und wie oft neu geholt wird (ms)
const TFS = {
  1: { sec: 60, every: 1 * H },
  3: { sec: 180, every: 2 * H },
  5: { sec: 300, every: 3 * H },
  15: { sec: 900, every: 6 * H },
  30: { sec: 1800, every: 12 * H },
  45: { sec: 2700, every: 12 * H },
  60: { sec: 3600, every: 24 * H },
  120: { sec: 7200, every: 24 * H },
  180: { sec: 10800, every: 24 * H },
  240: { sec: 14400, every: 24 * H },
  D: { sec: 86400, every: 24 * H, whole: true },
  W: { sec: 7 * 86400, every: 24 * H, whole: true },
  M: { sec: 31 * 86400, every: 24 * H, whole: true },
};
export const CANDLE_TFS = Object.keys(TFS);
// Schlüssel einer gespeicherten Reihe: Zeiteinheit, bei Bedarf mit „@regular“ (eigene Reihe mit normaler Börsenzeit,
// wenn sie sich nicht aus der längeren Handelszeit herausfiltern lässt, z. B. 1-Stunden-Kerzen ab 9:30 statt 9:00)
const baseTf = (key) => String(key).split('@')[0];
const specOf = (key) => TFS[baseTf(key)];

const stats = { running: false, startedAt: null, lastRun: null, lastDuration: null, lastError: null, symbols: 0, fetches: 0, newBars: 0, splits: 0, gaps: 0, lowDisk: false };
const skipUntil = new Map(); // Symbol -> Zeitpunkt (kein Datenzugang / unbekanntes Symbol: später wieder versuchen)
const metaCache = new Map(); // Ordner -> meta
let timer = null;

// ---------------------------------------------------------------- Dateien
/** Ordnername eines Symbols ('' = ungeeignet). */
export function folderOf(symbol) {
  const f = String(symbol).toUpperCase().replace(':', '_').replace(/[^A-Z0-9_.!&-]/g, '_');
  return /^[A-Z0-9][A-Z0-9_.!&-]{0,79}$/.test(f) ? f : '';
}
const symDir = (f) => path.join(DIR, f);
const tfDir = (f, tf) => path.join(DIR, f, tf);
const wholeFile = (f, tf) => path.join(DIR, f, tf + '.csv');
const monthFile = (f, tf, month) => path.join(tfDir(f, tf), month + '.csv');
const monthOf = (t) => new Date(t * 1000).toISOString().slice(0, 7);
const MONTH_RE = /^(\d{4}-\d{2})\.csv(\.gz)?$/;

const line = (b) => `${b.time},${b.open},${b.high},${b.low},${b.close},${b.volume ?? 0}\n`;
const parse = (text) => text.split('\n').filter(Boolean).map((l) => {
  const [time, open, high, low, close, volume] = l.split(',').map(Number);
  return { time, open, high, low, close, volume: Number.isFinite(volume) ? volume : 0 };
}).filter((b) => Number.isFinite(b.time) && Number.isFinite(b.close)); // halb geschriebene Zeile (Sammler schreibt gerade)

/** Datei lesen (auch gepackt). null = gibt es nicht. */
async function readCsv(file) {
  try { return parse(await fs.readFile(file, 'utf8')); } catch { /* vielleicht gepackt */ }
  try { return parse((await gunzip(await fs.readFile(file + '.gz'))).toString('utf8')); } catch { return null; }
}
/** Kerzen in eine Datei schreiben (gepackt, wenn sie schon gepackt war oder gz verlangt ist). */
async function writeCsv(file, bars, gz = false) {
  const text = bars.map(line).join('');
  const packed = gz || await fs.access(file + '.gz').then(() => true, () => false);
  await fs.mkdir(path.dirname(file), { recursive: true });
  if (packed) {
    await fs.writeFile(file + '.gz.tmp', await gzip(text));
    await fs.rename(file + '.gz.tmp', file + '.gz');
    await fs.rm(file, { force: true });
  } else {
    await fs.writeFile(file + '.tmp', text);
    await fs.rename(file + '.tmp', file);
  }
}

/** Neue Kerzen (alle neuer als die letzte gespeicherte) anhängen; gepackte Monate werden entpackt und neu gepackt. */
async function appendBars(f, key, bars) {
  if (!bars.length) return;
  const groups = new Map();
  for (const b of bars) {
    const file = specOf(key).whole ? wholeFile(f, key) : monthFile(f, key, monthOf(b.time));
    (groups.get(file) || groups.set(file, []).get(file)).push(b);
  }
  for (const [file, list] of groups) {
    await fs.mkdir(path.dirname(file), { recursive: true });
    if (await fs.access(file + '.gz').then(() => true, () => false)) {
      const old = (await readCsv(file)) || [];
      await writeCsv(file, merge(old, list), true);
    } else {
      await fs.appendFile(file, list.map(line).join(''));
    }
  }
}

/** Zwei Kerzenlisten zusammenführen (neuere Werte gewinnen), nach Zeit sortiert. */
function merge(a, b) {
  const m = new Map(a.map((x) => [x.time, x]));
  for (const x of b) m.set(x.time, x);
  return [...m.values()].sort((x, y) => x.time - y.time);
}

/** Alle Dateien einer Zeiteinheit. */
async function tfFiles(f, key) {
  if (specOf(key).whole) return [wholeFile(f, key)];
  const names = await fs.readdir(tfDir(f, key)).catch(() => []);
  return [...new Set(names.map((n) => MONTH_RE.exec(n)?.[1]).filter(Boolean))].sort().map((m) => monthFile(f, key, m));
}

/** Split: alle gespeicherten Kerzen einer Zeiteinheit mit k umrechnen (Preise × k, Volumen ÷ k). */
async function rescale(f, tf, k) {
  for (const file of await tfFiles(f, tf)) {
    const bars = await readCsv(file);
    if (!bars) continue;
    const r = (v) => Number((v * k).toPrecision(10));
    await writeCsv(file, bars.map((b) => ({ ...b, open: r(b.open), high: r(b.high), low: r(b.low), close: r(b.close), volume: Math.round(b.volume / k) })));
  }
}

/** Vergangene Monate packen (gzip). */
async function packOld(f) {
  const now = monthOf(Date.now() / 1000);
  const dirs = (await fs.readdir(symDir(f), { withFileTypes: true }).catch(() => [])).filter((d) => d.isDirectory()).map((d) => d.name);
  for (const tf of dirs) {
    for (const n of await fs.readdir(tfDir(f, tf)).catch(() => [])) {
      const m = MONTH_RE.exec(n);
      if (!m || m[2] || m[1] >= now) continue;
      const file = path.join(tfDir(f, tf), n);
      try {
        await fs.writeFile(file + '.gz.tmp', await gzip(await fs.readFile(file)));
        await fs.rename(file + '.gz.tmp', file + '.gz');
        await fs.rm(file);
      } catch (e) { console.warn(`Kerzen-Sammler: ${file} nicht gepackt (${e.message})`); }
    }
  }
}

async function loadMeta(f) {
  if (metaCache.has(f)) return metaCache.get(f);
  let m = null;
  try { m = JSON.parse(await fs.readFile(path.join(symDir(f), '_meta.json'), 'utf8')); } catch { /* neu */ }
  m = { symbol: null, session: null, tfs: {}, ...m };
  metaCache.set(f, m);
  return m;
}
async function saveMeta(f, m) {
  await fs.mkdir(symDir(f), { recursive: true });
  const file = path.join(symDir(f), '_meta.json');
  await fs.writeFile(file + '.tmp', JSON.stringify(m, null, 1));
  await fs.rename(file + '.tmp', file);
}

async function freeBytes() {
  try {
    await fs.mkdir(DIR, { recursive: true });
    const s = await fs.statfs(DIR);
    return s.bavail * s.bsize;
  } catch { return Infinity; }
}

// ---------------------------------------------------------------- Abruf
/** Längste Handelszeit des Symbols für Minuten/Stunden (und die Symbolinfo dazu). */
async function widestSession(symbol) {
  try {
    const info = await source.symbolInfo(symbol);
    const s = info.sessions || [];
    return { session: s.includes('24h') ? '24h' : s.includes('extended') ? 'extended' : null, info };
  } catch { return { session: null, info: null }; }
}
/** Zu sammelnde Reihen: jede Zeiteinheit, dazu „@regular“, wo die normale Börsenzeit nicht herausfilterbar ist. */
function seriesKeys(session, info) {
  const keys = [...CANDLE_TFS];
  if (!session || !info) return keys;
  for (const tf of CANDLE_TFS) {
    if (!TFS[tf].whole && !sessionFilter(info, session, 'regular', TFS[tf].sec / 60)) keys.push(tf + '@regular');
  }
  return keys;
}

/** Eine Zeiteinheit eines Symbols holen und Neues speichern. Liefert die Zahl neuer Kerzen. */
async function collectTf(symbol, f, meta, key, session) {
  const spec = specOf(key);
  const tf = baseTf(key);
  const regularOnly = key.includes('@');
  const st = meta.tfs[key] || (meta.tfs[key] = { first: null, last: null, n: 0, tail: [], fetched: 0 });
  const now = Date.now();
  const max = source.maxBars();
  const count = st.last == null ? max : Math.min(max, Math.max(50, Math.ceil((now / 1000 - st.last) / spec.sec) + 20));
  let bars;
  try {
    bars = await source.history({ symbol, timeframe: tf, count, session: spec.whole || regularOnly ? undefined : session || undefined });
  } catch (e) {
    if (e?.code === 'UNSUPPORTED_TF') { st.unsupportedUntil = now + 7 * 24 * H; st.fetched = now; return 0; }
    throw e;
  }
  st.fetched = now;
  delete st.unsupportedUntil;
  bars = (Array.isArray(bars) ? bars : []).filter((b) => Number.isFinite(b?.time) && Number.isFinite(b.close)).sort((a, b) => a.time - b.time);
  // laufende Kerze nicht speichern (sie kommt fertig beim nächsten Abruf)
  while (bars.length && bars.at(-1).time + spec.sec > now / 1000) bars.pop();
  if (!bars.length) return 0;

  if (st.last != null) {
    // Split / Anpassung: dieselben Kerzen mit anderem Kurs? Faktor an den letzten gespeicherten Kerzen prüfen.
    const byTime = new Map(bars.map((b) => [b.time, b]));
    const ks = st.tail.map(([t, c]) => (byTime.has(t) && c ? byTime.get(t).close / c : null)).filter((k) => k != null);
    if (ks.length && Math.abs(ks[0] - 1) > 0.01 && ks.every((k) => Math.abs(k / ks[0] - 1) < 0.003)) {
      await rescale(f, key, ks[0]);
      stats.splits++;
      console.log(`Kerzen-Sammler: ${symbol} ${key} – Kurse angepasst (Faktor ${ks[0].toPrecision(6)}, z. B. Split)`);
    }
    if (bars[0].time > st.last + spec.sec * 1.5 && !spec.whole) {
      stats.gaps++;
      console.warn(`Kerzen-Sammler: ${symbol} ${key} – Lücke ${new Date(st.last * 1000).toISOString()} bis ${new Date(bars[0].time * 1000).toISOString()} (TradingView reicht nicht so weit zurück)`);
    }
  }
  // erster Abruf mit allem, was TradingView hat: das Archiv reicht so weit zurück wie TradingView selbst
  if (st.last == null && bars.length < max - 5) st.complete = true;
  const fresh = st.last == null ? bars : bars.filter((b) => b.time > st.last);
  await appendBars(f, key, fresh);
  if (fresh.length) {
    if (st.first == null) st.first = fresh[0].time;
    st.last = fresh.at(-1).time;
    st.n += fresh.length;
  }
  st.tail = bars.slice(-3).map((b) => [b.time, b.close]);
  return fresh.length;
}

/** Ein Durchlauf: alle fälligen Zeiteinheiten aller Watchlist-Symbole. */
async function cycle() {
  if (stats.running) return;
  stats.running = true;
  const started = Date.now();
  let fetches = 0, added = 0, fails = 0;
  try {
    const symbols = [...new Set([...(await watchlistSymbols()), ...(await seenSymbols())])].filter((s) => s.includes(':') && folderOf(s));
    stats.symbols = symbols.length;
    let n = 0;
    outer: for (const symbol of symbols) {
      if ((skipUntil.get(symbol) || 0) > Date.now()) continue;
      const f = folderOf(symbol);
      const meta = await loadMeta(f);
      const { session, info } = await widestSession(symbol);
      const due = seriesKeys(session, info).filter((key) => {
        const st = meta.tfs[key];
        if (!st) return true;
        if (st.unsupportedUntil) return st.unsupportedUntil <= Date.now();
        return Date.now() - (st.fetched || 0) >= specOf(key).every;
      });
      if (!due.length) continue;
      if (await freeBytes() < MIN_FREE) {
        if (!stats.lowDisk) console.warn(`Kerzen-Sammler: weniger als ${MIN_FREE / 1024 ** 3} GB frei – es wird nichts gespeichert`);
        stats.lowDisk = true;
        break;
      }
      stats.lowDisk = false;
      meta.symbol = symbol;
      meta.session = session;
      await packOld(f);
      for (const tf of due) {
        if (n++) await new Promise((r) => setTimeout(r, GAP_MS));
        try {
          added += await collectTf(symbol, f, meta, tf, meta.session);
          await saveMeta(f, meta); // gleich merken: nach einem Absturz nichts doppelt anhängen
          fetches++;
          fails = 0;
        } catch (e) {
          await saveMeta(f, meta);
          if (e?.code === 'NO_DATA' || e?.code === 'SYMBOL_ERROR' || /invalid symbol|no such symbol/i.test(e?.message || '')) {
            skipUntil.set(symbol, Date.now() + 24 * H);
            console.warn(`Kerzen-Sammler: ${symbol} übersprungen (${brief(e)}) – morgen wieder`);
            continue outer;
          }
          stats.lastError = `${symbol} ${tf}: ${brief(e)}`;
          console.warn('Kerzen-Sammler:', stats.lastError);
          if (++fails >= 4) { console.warn('Kerzen-Sammler: mehrere Fehler in Folge – Runde abgebrochen'); break outer; }
          if (e?.code === 'BUSY') await new Promise((r) => setTimeout(r, 30_000));
        }
      }
      await saveMeta(f, meta);
    }
  } catch (e) {
    stats.lastError = brief(e);
    console.warn('Kerzen-Sammler:', stats.lastError);
  } finally {
    stats.running = false;
    stats.lastRun = started;
    stats.lastDuration = Date.now() - started;
    stats.fetches += fetches;
    stats.newBars += added;
  }
  if (fetches) console.log(`Kerzen-Sammler: ${fetches} Abrufe, ${added.toLocaleString('de-DE')} neue Kerzen gespeichert (${Math.round((Date.now() - started) / 1000)} s)`);
}

function schedule(delay) {
  clearTimeout(timer);
  stats.nextRun = Date.now() + delay;
  timer = setTimeout(async () => {
    await cycle();
    schedule(ROUND_EVERY);
  }, delay);
  timer.unref?.();
}

/** Sammler starten (einmal je Server). */
export function startCandleCollector() {
  if (process.env.FV_CANDLECOLLECT === '0' || stats.startedAt) return;
  stats.startedAt = Date.now();
  console.log(`Kerzen-Sammler: aktiv, Daten in ${DIR}`);
  schedule(Number(process.env.FV_CANDLECOLLECT_DELAY) || 60_000); // kurz nach dem Start (nach dem Options-Sammler)
}

/** Einen Durchlauf sofort ausführen (Tests). */
export const collectCandlesNow = () => cycle();

/** Stand (ohne Kontodaten). */
export async function candleStatus() {
  const symbols = {};
  for (const [f, m] of metaCache) symbols[m.symbol || f] = Object.fromEntries(Object.entries(m.tfs).map(([tf, s]) => [tf, { first: s.first, last: s.last, n: s.n }]));
  return { ...stats, dir: DIR, symbols, free: await freeBytes(), minFree: MIN_FREE };
}

/**
 * Gespeicherte Kerzen lesen: symbol, tf, optional von/bis (Unix-Sekunden). Für spätere Auswertungen
 * und um im Chart mehr Historie zu zeigen, als TradingView liefert.
 */
export async function readBars(symbol, tf, from = -Infinity, to = Infinity) {
  const f = folderOf(symbol);
  if (!f || !TFS[tf]) return [];
  const out = new Map();
  for (const file of await tfFiles(f, tf)) {
    if (!TFS[tf].whole) {
      const m = path.basename(file, '.csv');
      if (Number.isFinite(from) && m < monthOf(from)) continue;
      if (Number.isFinite(to) && m > monthOf(to)) continue;
    }
    for (const b of (await readCsv(file)) || []) if (b.time >= from && b.time <= to) out.set(b.time, b);
  }
  return [...out.values()].sort((a, b) => a.time - b.time);
}


// ---------------------------------------------------------------- Ältere Historie für den Chart
// Minuten in der Börsen-Zeitzone für einen Zeitpunkt; Versatz je Stunde zwischengespeichert (schnell für 40.000 Kerzen)
function minutesIn(tz) {
  const fmt = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', hour: '2-digit', minute: '2-digit' });
  const offs = new Map();
  return (t) => {
    const hb = Math.floor(t / 3600);
    let off = offs.get(hb);
    if (off == null) {
      const p = fmt.formatToParts(new Date(hb * 3600_000));
      const local = +p.find((x) => x.type === 'hour').value * 60 + +p.find((x) => x.type === 'minute').value;
      off = (local - Math.floor((hb * 3600) % 86400 / 60) + 1440) % 1440;
      offs.set(hb, off);
    }
    return (Math.floor((t % 86400) / 60) + off) % 1440;
  };
}
/** "0930-1600" -> { a: Beginn in Minuten, len: Länge in Minuten } (nur ein Abschnitt, sonst null). */
function span(s) {
  const m = /^(\d{2})(\d{2})-(\d{2})(\d{2})$/.exec(String(s || ''));
  if (!m) return null;
  const a = +m[1] * 60 + +m[2], b = +m[3] * 60 + +m[4];
  return { a, len: (b - a + 1440) % 1440 || 1440 };
}
/**
 * Filter, der aus Kerzen der gespeicherten (längeren) Handelszeit have die der gewünschten want übrig lässt.
 * Nur wenn die Kerzen beider Handelszeiten gleich liegen (Beginn und Länge durch die Kerzenlänge teilbar) –
 * sonst wären es andere Kerzen (z. B. 1-Stunden-Kerzen ab 9:30 statt ab 9:00): dann null.
 */
function sessionFilter(info, have, want, tfMin) {
  const W = span(info?.times?.[want]), Hs = span(info?.times?.[have]);
  if (!W || !Hs || !info?.timezone) return null;
  if (((W.a - Hs.a + 1440) % 1440) % tfMin || W.len % tfMin) return null;
  const mins = minutesIn(info.timezone);
  // verkürzter Tag (z. B. Heiligabend bis 13:00): was danach kommt, ist schon nachbörslich
  const isEarly = (t) => info.early?.some(([from, to]) => t >= from && t < to);
  return (t) => (isEarly(t) ? want !== 'regular' && want !== 'premarket' : (mins(t) - W.a + 1440) % 1440 < W.len);
}

/**
 * Bis zu n gespeicherte Kerzen vor dem Zeitpunkt before (Unix-Sekunden), passend zur Handelszeit session
 * des Charts. Leer, wenn nichts passt (andere Handelszeit, Sekunden, nichts gespeichert).
 */
/** Welche gespeicherte Reihe zur Handelszeit des Charts passt: { f, key, st, keep } oder null. */
async function seriesFor(symbol, tf, session) {
  const spec = TFS[tf];
  const f = folderOf(symbol);
  if (!spec || !f) return null;
  const meta = await loadMeta(f);
  const want = session || 'regular';
  let key = tf, keep = null;
  if (spec.whole) {
    if (want !== 'regular') return null;
  } else {
    const have = meta.session || 'regular';
    if (want !== have) {
      if (want === 'regular' && meta.tfs[tf + '@regular']?.first) key = tf + '@regular'; // eigene Reihe mit normaler Börsenzeit
      else {
        const info = await source.symbolInfo(symbol).catch(() => null);
        keep = sessionFilter(info, have, want, spec.sec / 60);
        if (!keep) return null;
      }
    }
  }
  const st = meta.tfs[key];
  return st?.first ? { f, key, st, keep, spec } : null;
}

export async function olderBars(symbol, tf, session, before, n) {
  if (!(n > 0)) return [];
  const s = await seriesFor(symbol, tf, session);
  if (!s) return [];
  return readBefore(s, before, n);
}

/** Bis zu n gespeicherte Kerzen einer Reihe vor before (neueste zuerst gelesen, Ergebnis aufsteigend). */
async function readBefore({ f, key, st, keep, spec }, before, n) {
  if (!st?.first || st.first >= before) return [];
  const out = [];
  const lastMonth = Number.isFinite(before) ? monthOf(before) : '9999-99';
  for (const file of (await tfFiles(f, key)).reverse()) {
    if (!spec.whole && path.basename(file, '.csv') > lastMonth) continue;
    const bars = (await readCached(file)) || [];
    for (let i = bars.length - 1; i >= 0 && out.length < n; i--) {
      const b = bars[i];
      if (b.time >= before || (out.length && b.time >= out.at(-1).time)) continue;
      if (keep && !keep(b.time)) continue;
      out.push(b);
    }
    if (out.length >= n) break;
  }
  return out.reverse();
}

// ---------------------------------------------------------------- Ausliefern: Archiv zuerst
// Gelesene Dateien merken (Charts fragen dieselben Monate immer wieder): gültig, solange Größe und Zeitstempel gleich
const fileCache = new Map(); // Pfad -> { stamp, bars }
async function readCached(file) {
  let st = await fs.stat(file).catch(() => null), p = file;
  if (!st) { p = file + '.gz'; st = await fs.stat(p).catch(() => null); }
  if (!st) return null;
  const stamp = `${p}|${st.size}|${st.mtimeMs}`;
  const hit = fileCache.get(file);
  if (hit?.stamp === stamp) { fileCache.delete(file); fileCache.set(file, hit); return hit.bars; }
  const bars = await readCsv(file);
  if (bars) {
    fileCache.set(file, { stamp, bars });
    if (fileCache.size > 300) fileCache.delete(fileCache.keys().next().value);
  }
  return bars;
}

const FRESH_MAX = 5000; // mehr fehlende Kerzen: Archiv zu alt (Sammler stand) -> alles bei TradingView

/**
 * Kerzen für den Chart aus dem Archiv; fetchTv(n) holt nur die letzten n Kerzen bei TradingView (Live-Rand,
 * noch nicht gespeichert). Ergebnis: Kerzen-Array mit .archived (Zahl aus dem Archiv) und .fetchedAt –
 * oder null, wenn es so nicht geht (dann wie bisher alles bei TradingView).
 */
export async function archiveFirst({ symbol, tf, session, count }, fetchTv) {
  if (!(count > 0)) return null;
  const s = await seriesFor(symbol, tf, session);
  if (!s?.st.last) return null;
  const now = Date.now() / 1000;
  // fehlende Kerzen seit der letzten gespeicherten (obere Schätzung: Pausen der Börse mitgezählt) + Überlappung
  const need = Math.ceil((now - s.st.last) / s.spec.sec) + 10;
  if (need >= count || need > FRESH_MAX) return null; // TradingView allein ist so billiger / Archiv veraltet
  const [stored, tv] = await Promise.all([readBefore(s, Infinity, count), fetchTv(Math.max(need, 30))]);
  if (!stored.length || !tv?.length) return null;
  // Abgleich in der Überlappung: dieselben Kerzen, dieselben Kurse (sonst Split/Anpassung noch nicht im Archiv)
  if (tv[0].time > stored.at(-1).time) return null; // Lücke
  const byTime = new Map(stored.map((b) => [b.time, b]));
  let same = 0;
  for (const b of tv) {
    const old = byTime.get(b.time);
    if (!old) continue;
    if (!old.close || Math.abs(b.close / old.close - 1) > 0.005) return null;
    same++;
  }
  if (!same) return null;
  const older = stored.filter((b) => b.time < tv[0].time);
  const out = older.concat(tv).slice(-count);
  // reicht das Archiv nicht für count: nur, wenn es so weit zurückgeht wie TradingView (sonst fehlte etwas)
  if (out.length < count && !s.st.complete) return null;
  out.archived = Math.max(0, out.length - tv.length);
  out.fetchedAt = tv.fetchedAt;
  return out;
}

/**
 * Alter Weg hat gezeigt: TradingView hat nicht mehr als das Archiv (liefert weniger als verlangt und beginnt
 * nicht vor der ersten gespeicherten Kerze) -> Archiv als vollständig merken; ab dann reicht es allein.
 */
export async function markComplete(symbol, tf, session, tvFirst) {
  const s = await seriesFor(symbol, tf, session).catch(() => null);
  if (!s || s.st.complete || !(tvFirst >= s.st.first)) return;
  s.st.complete = true;
  await saveMeta(s.f, await loadMeta(s.f)).catch(() => {});
}

// ---------------------------------------------------------------- Im Chart geöffnete Symbole
const SEEN_DAYS = 30, SEEN_MAX = 300;
const SEEN_FILE = path.join(DIR, '_seen.json');
let seen = null, seenTimer = null;
async function loadSeen() {
  if (!seen) {
    seen = new Map();
    try { for (const [k, v] of Object.entries(JSON.parse(await fs.readFile(SEEN_FILE, 'utf8')))) seen.set(k, v); } catch { /* neu */ }
  }
  return seen;
}
/** Symbol wurde im Chart geöffnet (nur nach erfolgreichem Abruf aufrufen: keine Fantasie-Symbole sammeln). */
export async function noteSymbol(symbol) {
  const sym = String(symbol || '').toUpperCase();
  if (!sym.includes(':') || !folderOf(sym)) return;
  const m = await loadSeen();
  const had = m.has(sym);
  m.set(sym, Date.now());
  if (had && seenTimer) return;
  clearTimeout(seenTimer);
  seenTimer = setTimeout(async () => {
    seenTimer = null;
    const cut = Date.now() - SEEN_DAYS * 24 * H;
    const keep = [...m].filter(([, t]) => t >= cut).sort((a, b) => b[1] - a[1]).slice(0, SEEN_MAX);
    seen = new Map(keep);
    try {
      await fs.mkdir(DIR, { recursive: true });
      await fs.writeFile(SEEN_FILE + '.tmp', JSON.stringify(Object.fromEntries(keep), null, 1));
      await fs.rename(SEEN_FILE + '.tmp', SEEN_FILE);
    } catch (e) { console.warn('Kerzen-Sammler: _seen.json nicht gespeichert', e.message); }
  }, 60_000);
  seenTimer.unref?.();
}
async function seenSymbols() {
  const cut = Date.now() - SEEN_DAYS * 24 * H;
  return [...(await loadSeen())].filter(([, t]) => t >= cut).sort((a, b) => b[1] - a[1]).slice(0, SEEN_MAX).map(([s]) => s);
}

// ---------------------------------------------------------------- Admin-Panel
/** Gesammeltes je Symbol (aus den _meta.json auf der Platte) mit Größe. */
export async function candleDetails() {
  const watched = new Set([...(await watchlistSymbols())].map(folderOf));
  const out = [];
  for (const f of await fs.readdir(DIR).catch(() => [])) {
    if (f.startsWith('_') || !folderOf(f)) continue;
    let m;
    try { m = JSON.parse(await fs.readFile(path.join(DIR, f, '_meta.json'), 'utf8')); } catch { continue; }
    let bytes = 0;
    const walk = async (d) => {
      for (const e of await fs.readdir(d, { withFileTypes: true }).catch(() => [])) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) await walk(p);
        else bytes += (await fs.stat(p).catch(() => ({ size: 0 }))).size;
      }
    };
    await walk(path.join(DIR, f));
    const order = (k) => CANDLE_TFS.indexOf(baseTf(k)) * 2 + (k.includes('@') ? 1 : 0);
    const keys = [...new Set([...CANDLE_TFS, ...Object.keys(m.tfs || {})])].filter((k) => specOf(k)).sort((a, b) => order(a) - order(b));
    const tfs = keys.map((tf) => {
      const s = m.tfs?.[tf];
      return { tf, n: s?.n || 0, first: s?.first || null, last: s?.last || null, fetched: s?.fetched || null, unsupported: !!s?.unsupportedUntil };
    });
    out.push({
      symbol: m.symbol || f, session: m.session || 'regular', watched: watched.has(f), bytes,
      bars: tfs.reduce((a, x) => a + x.n, 0), fetched: Math.max(0, ...tfs.map((x) => x.fetched || 0)) || null, tfs,
    });
  }
  return out.sort((a, b) => a.symbol.localeCompare(b.symbol));
}

/** Runde sofort starten (Admin). */
export function runCandlesNow() {
  if (!stats.startedAt || stats.running) return false;
  schedule(0);
  return true;
}
