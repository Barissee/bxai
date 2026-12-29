// Kursalarme – laufen auf dem Server, auch wenn keine App offen ist, und melden sich per Push (push.js).
//
// Die Alarme liegen in den Kontodaten (Schlüssel „alerts“, wie Watchlists und Zeichnungen; so sind sie auf allen
// Geräten gleich). Arten:
//   price    Kurs steigt über / fällt unter einen Preis (dir 1 / -1, wird beim Anlegen am aktuellen Kurs bestimmt)
//   elliott  wie price, für Ziel oder Ungültigkeitsgrenze einer laufenden Elliott-Welle (sub: 'target' | 'invalid')
//   pct      Tagesveränderung erreicht +x % (dir 1), -x % (dir -1) oder ±x % (dir 0)
//   line     Kurs kreuzt eine gezeichnete schräge Linie: Lage der Linie an der aktuellen Kerze wie im Chart
//            (zwei Punkte, Zeitrahmen, Handelszeiten; Kerzen zählen, nicht Kalenderzeit – wie chart.js timeToLogical)
// Jeder Alarm löst genau einmal aus. „Wieder aktivieren“ in der App legt ihn mit neuer Kennung neu an.
// Ausgelöste Kennungen merkt sich der Server zusätzlich in acc_data/alerts-fired.json: Überschreibt ein Gerät die
// Liste mit einem älteren Stand, wird „ausgelöst“ wieder eingetragen statt ein zweites Mal zu melden.
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { userValues, updateUserValue, onUserData } from './accounts.js';
import { pushToUser } from './push.js';
import * as source from './datasource/tradingview.js';

const SYMBOL_RE = /^[A-Za-z0-9_.!:\-/&]{1,64}$/;
const ID_RE = /^[A-Za-z0-9_-]{6,40}$/;
const SESSIONS = new Set(source.SESSIONS);
const MAX_PER_USER = 100; // so viele Einträge je Konto werden beachtet (aktive und ausgelöste)
const MAX_LINES = 30; // Linien-Alarme je Konto (brauchen Kerzen)
const MAX_SYMBOLS = 2000; // Symbole aller Alarme zusammen (ältere Konten zuerst)
const RETRY_CODES = new Set(['DISCONNECTED', 'CONNECTION_ERROR', 'TIMEOUT', 'AUTH_ERROR', 'PROTOCOL_ERROR']);
const LINE_TICK = 60_000;
const FRESH = 5 * 60_000; // so alt darf ein Kurs sein, um eine neu berechnete Linie gleich zu prüfen

let FILE = '';
let fired = Object.create(null); // user -> { id: { at, price } }
const active = new Map(); // user -> [Alarm]
let bySymbol = new Map(); // Symbol -> [[user, Alarm]]
const last = new Map(); // Symbol -> letzte Kursfelder (zusammengeführt) + at
const lines = new Map(); // Schlüssel der Linie -> { level, at, err }
const watch = { key: '', stop: null, gen: 0, fails: 0, timer: null };
let rebuildTimer = null;
const stats = { startedAt: null, fired: 0, pushed: 0, lastFire: null, error: '' };

const num = (v) => typeof v === 'number' && Number.isFinite(v);

/** Zeitrahmen in Sekunden ('15', '1S', 'D', '2W', 'M' …), 0 = ungültig. */
function tfSeconds(tf) {
  const m = /^(\d{0,4})([SDWM]?)$/.exec(String(tf ?? ''));
  if (!m || (!m[1] && !m[2])) return 0;
  const n = m[1] === '' ? 1 : Number(m[1]);
  return n >= 1 ? n * { '': 60, S: 1, D: 86400, W: 604800, M: 2629800 }[m[2]] : 0;
}

/** Eintrag aus den Kontodaten prüfen; null = ungültig, pausiert oder schon ausgelöst. */
function clean(a) {
  if (!a || typeof a !== 'object' || typeof a.id !== 'string' || !ID_RE.test(a.id) || a.off || a.fired) return null;
  const symbol = typeof a.symbol === 'string' ? a.symbol.trim().toUpperCase() : '';
  if (!SYMBOL_RE.test(symbol)) return null;
  const base = {
    id: a.id,
    symbol,
    kind: a.kind,
    note: typeof a.note === 'string' ? a.note.slice(0, 160) : '',
    digits: Number.isInteger(a.digits) && a.digits >= 0 && a.digits <= 10 ? a.digits : null,
  };
  if (a.kind === 'price' || a.kind === 'elliott') {
    if (!num(a.level) || (a.dir !== 1 && a.dir !== -1)) return null;
    return { ...base, level: a.level, dir: a.dir, sub: a.sub === 'invalid' ? 'invalid' : 'target' };
  }
  if (a.kind === 'pct') {
    if (!num(a.pct) || a.pct <= 0 || a.pct > 1000 || ![1, -1, 0].includes(a.dir)) return null;
    return { ...base, pct: a.pct, dir: a.dir };
  }
  if (a.kind === 'line') {
    const l = a.line;
    if (!l || !Array.isArray(l.pts) || l.pts.length !== 2 || (a.dir !== 1 && a.dir !== -1)) return null;
    const pts = l.pts.map((p) => ({ t: Number(p?.t), p: Number(p?.p) }));
    if (pts.some((p) => !Number.isInteger(p.t) || p.t <= 0 || !Number.isFinite(p.p)) || pts[0].t === pts[1].t) return null;
    const tf = String(l.tf || 'D');
    if (!tfSeconds(tf)) return null;
    return { ...base, dir: a.dir, line: { pts, tf, session: SESSIONS.has(l.session) ? l.session : 'regular' } };
  }
  return null;
}

const lineKey = (u, a) => `${u}|${a.id}|${a.line.tf}|${a.line.session}|${a.line.pts.map((p) => p.t + ':' + p.p).join(',')}`;

function indexSymbols() {
  const m = new Map();
  for (const [u, list] of active) for (const a of list) {
    if (!m.has(a.symbol)) m.set(a.symbol, []);
    m.get(a.symbol).push([u, a]);
  }
  bySymbol = m;
}

/** Alarme eines Kontos übernehmen (beim Start und nach jeder Änderung aus der App). */
function setUser(u, list) {
  const arr = Array.isArray(list) ? list.slice(0, MAX_PER_USER) : [];
  const reg = fired[u];
  let regChanged = false;
  if (reg) {
    const ids = new Set(arr.map((x) => x?.id));
    for (const id of Object.keys(reg)) if (!ids.has(id)) (delete reg[id]), (regChanged = true); // in der App gelöscht
    if (!Object.keys(reg).length) delete fired[u];
  }
  const act = [], repair = [];
  let lineN = 0;
  for (const raw of arr) {
    if (reg?.[raw?.id] && !raw.fired) { repair.push(raw.id); continue; } // schon ausgelöst: nicht noch einmal
    const a = clean(raw);
    if (!a || (a.kind === 'line' && ++lineN > MAX_LINES)) continue;
    act.push(a);
  }
  if (act.length) active.set(u, act);
  else active.delete(u);
  const keep = new Set(act.filter((a) => a.kind === 'line').map((a) => lineKey(u, a)));
  for (const k of lines.keys()) if (k.startsWith(u + '|') && !keep.has(k)) lines.delete(k);
  indexSymbols();
  if (regChanged) saveFired();
  if (repair.length) markFired(u).catch((e) => console.warn('Kursalarme: nicht gespeichert:', e.message));
  scheduleRebuild();
}

/** „ausgelöst“ (Zeit, Kurs) aus dem Verzeichnis in die Kontodaten eintragen; geht gleich an alle Geräte. */
function markFired(u) {
  return updateUserValue(u, 'alerts', (list) => {
    if (!Array.isArray(list)) return undefined;
    let changed = false;
    const next = list.map((x) => {
      const r = fired[u]?.[x?.id];
      if (!r || x.fired) return x;
      changed = true;
      return { ...x, fired: r.at, firedPrice: r.price };
    });
    return changed ? next : undefined;
  });
}

let saving = Promise.resolve();
function saveFired() {
  const json = JSON.stringify(fired);
  saving = saving.then(async () => {
    const tmp = `${FILE}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    await fs.writeFile(tmp, json);
    await fs.rename(tmp, FILE).catch(async (e) => {
      await fs.rm(tmp, { force: true }).catch(() => {});
      throw e;
    });
  }).catch((e) => console.warn('Kursalarme: alerts-fired.json nicht gespeichert:', e.message));
  return saving;
}

// ---------------------------------------------------------------- Prüfen

function onQuote(symbol, d) {
  const q = { ...last.get(symbol), ...d, at: Date.now() };
  last.set(symbol, q);
  for (const [u, a] of bySymbol.get(symbol) || []) check(u, a, q);
}

function check(u, a, q) {
  if (a.kind === 'pct') {
    const c = q.chp;
    if (!num(c)) return;
    if (a.dir > 0 ? c >= a.pct : a.dir < 0 ? c <= -a.pct : Math.abs(c) >= a.pct) fire(u, a, q, null);
    return;
  }
  if (!num(q.lp)) return;
  const level = a.kind === 'line' ? lines.get(lineKey(u, a))?.level : a.level;
  if (!num(level)) return; // Linie noch nicht berechnet
  if (a.dir > 0 ? q.lp >= level : q.lp <= level) fire(u, a, q, level);
}

function fire(u, a, q, level) {
  const reg = (fired[u] ??= Object.create(null));
  if (reg[a.id]) return;
  const at = Date.now();
  reg[a.id] = { at, price: num(q.lp) ? q.lp : null };
  const rest = (active.get(u) || []).filter((x) => x.id !== a.id);
  if (rest.length) active.set(u, rest);
  else active.delete(u);
  indexSymbols();
  scheduleRebuild();
  stats.fired++;
  stats.lastFire = at;
  saveFired(); // erst merken, dann melden: nach einem Absturz lieber eine Mitteilung zu wenig als doppelt
  markFired(u).catch((e) => console.warn('Kursalarme: nicht gespeichert:', e.message));
  pushToUser(u, (sub) => message(a, q, level, sub.lang))
    .then((n) => {
      stats.pushed += n;
      console.log(`Kursalarm ${a.symbol} (${a.kind}) für ${u} ausgelöst – ${n} Gerät(e) benachrichtigt`);
    })
    .catch((e) => console.warn('Kursalarme: Push fehlgeschlagen:', e.message));
}

/** Text der Mitteilung in der Sprache des Geräts. */
function message(a, q, level, lang) {
  const en = lang === 'en';
  const loc = en ? 'en-US' : 'de-DE';
  const lp = num(q.lp) ? q.lp : null;
  const abs = Math.abs(lp ?? level ?? 0);
  const d = a.digits ?? (abs === 0 || abs >= 10 ? 2 : abs >= 1 ? 4 : abs >= 0.01 ? 5 : 8);
  const f = (v) => new Intl.NumberFormat(loc, { minimumFractionDigits: d, maximumFractionDigits: d }).format(v);
  const pct = (v) => `${v >= 0 ? '+' : '−'}${new Intl.NumberFormat(loc, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Math.abs(v))} %`;
  const tick = a.symbol.split(':').pop();
  const now = lp == null ? '–' : f(lp);
  const day = num(q.chp) ? ` (${pct(q.chp)} ${en ? 'today' : 'heute'})` : '';
  const price = `${en ? 'Price' : 'Kurs'} ${now}${day}`;
  let title, body;
  if (a.kind === 'pct') {
    title = `${q.chp >= 0 ? '📈' : '📉'} ${tick} ${pct(q.chp)} ${en ? 'today' : 'heute'}`;
    body = `${en ? 'Price' : 'Kurs'} ${now} · ${en ? 'Alert: daily move' : 'Alarm: Tagesbewegung'} ${a.dir > 0 ? '≥ +' : a.dir < 0 ? '≤ −' : '± '}${a.pct} %`;
  } else if (a.kind === 'line') {
    title = `📐 ${tick} ${a.dir > 0 ? (en ? 'broke above the trendline' : 'über die Trendlinie gestiegen') : (en ? 'broke below the trendline' : 'unter die Trendlinie gefallen')}`;
    body = `${price} · ${en ? 'line at' : 'Linie bei'} ${f(level)} (${a.line.tf})`;
  } else if (a.kind === 'elliott') {
    title = a.sub === 'invalid'
      ? `⚠️ ${tick}: ${en ? 'Elliott count invalidated' : 'Elliott-Zählung ungültig'}`
      : `🎯 ${tick}: ${en ? 'Elliott target reached' : 'Elliott-Ziel erreicht'}`;
    body = `${a.note ? a.note + ' · ' : ''}${en ? 'level' : 'Marke'} ${f(a.level)} · ${price}`;
  } else {
    title = `🔔 ${tick} ${a.dir > 0 ? (en ? 'above' : 'über') : (en ? 'below' : 'unter')} ${f(a.level)}`;
    body = price;
  }
  if (a.note && a.kind !== 'elliott') body += ` · ${a.note}`;
  return { title: title.slice(0, 120), body: body.slice(0, 500), tag: 'alert-' + a.id, url: '/?symbol=' + encodeURIComponent(a.symbol) };
}

// ---------------------------------------------------------------- Linien

/** Zeit (s) -> logischer Index wie im Chart (chart.js timeToLogical): innerhalb der Kerzen nach Kerzen, außerhalb linear. */
function logical(bars, t) {
  const n = bars.length;
  let step = Infinity;
  for (let i = Math.max(1, n - 30); i < n; i++) step = Math.min(step, bars[i].time - bars[i - 1].time);
  if (!(step > 0 && Number.isFinite(step))) step = 86400;
  if (t >= bars[n - 1].time) return n - 1 + (t - bars[n - 1].time) / step;
  if (t <= bars[0].time) return (t - bars[0].time) / step;
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (bars[mid].time <= t) lo = mid;
    else hi = mid;
  }
  return lo + (t - bars[lo].time) / (bars[hi].time - bars[lo].time);
}

/** Lage der Linie an der aktuellen (letzten) Kerze. */
export async function lineLevel(a) {
  const { pts, tf, session } = a.line;
  const step = tfSeconds(tf);
  const t0 = Math.min(pts[0].t, pts[1].t);
  const want = Math.min(source.maxBars(), Math.max(100, Math.ceil((Date.now() / 1000 - t0) / step) + 50));
  const bars = await source.candles({ symbol: a.symbol, timeframe: tf, count: want, ...(session !== 'regular' ? { session } : {}) });
  if (!bars?.length) throw new Error('keine Kerzen');
  const l0 = logical(bars, pts[0].t), l1 = logical(bars, pts[1].t);
  if (!(Math.abs(l1 - l0) > 1e-9)) throw new Error('senkrechte Linie');
  return pts[0].p + ((pts[1].p - pts[0].p) * (bars.length - 1 - l0)) / (l1 - l0);
}

let lineBusy = false;
/** Lage aller Linien neu berechnen, wenn fällig (1-Min-Chart jede Minute, ab 1 Stunde alle 15 Minuten). */
async function refreshLines() {
  if (lineBusy) return;
  lineBusy = true;
  try {
    for (const [u, list] of [...active]) {
      for (const a of list) {
        if (a.kind !== 'line') continue;
        const k = lineKey(u, a), hit = lines.get(k);
        const ttl = Math.min(15 * 60_000, Math.max(60_000, (tfSeconds(a.line.tf) * 1000) / 4));
        if (hit && Date.now() - hit.at < ttl) continue;
        try {
          lines.set(k, { level: await lineLevel(a), at: Date.now() });
        } catch (e) {
          if (hit?.err !== e.message) console.warn(`Kursalarme: Linie ${a.symbol} ${a.line.tf} – ${e.message}`);
          lines.set(k, { level: hit?.level ?? null, at: Date.now(), err: e.message });
        }
        const q = last.get(a.symbol);
        if (q && Date.now() - q.at < FRESH && active.get(u)?.includes(a)) check(u, a, q);
      }
    }
  } finally {
    lineBusy = false;
  }
}

// ---------------------------------------------------------------- Kurs-Abo

function scheduleRebuild() {
  clearTimeout(rebuildTimer);
  rebuildTimer = setTimeout(() => rebuild().catch((e) => console.warn('Kursalarme:', e.message)), 300);
}

/** Ein Kurs-Abo für alle Symbole mit aktiven Alarmen (geteilt mit den Watchlists der Besucher). */
async function rebuild() {
  refreshLines().catch((e) => console.warn('Kursalarme: Linien –', e.message));
  const syms = [...bySymbol.keys()].slice(0, MAX_SYMBOLS).sort();
  const key = syms.join(',');
  if (key === watch.key) return;
  watch.key = key;
  const gen = ++watch.gen;
  clearTimeout(watch.timer);
  const old = watch.stop;
  watch.stop = null;
  if (old) await old().catch(() => {});
  if (!syms.length) return;
  try {
    const stop = await source.watchQuoteList(syms, (s, d) => gen === watch.gen && onQuote(s, d), (e) => gen === watch.gen && onError(e, gen, false));
    if (gen !== watch.gen) return void stop().catch(() => {});
    watch.stop = stop;
    watch.fails = 0;
    stats.error = '';
  } catch (e) {
    if (gen === watch.gen) onError(e, gen, true);
  }
}

function onError(e, gen, whole) {
  const msg = String(e?.message || e).slice(0, 200);
  if (msg !== stats.error) console.warn('Kursalarme: Kurse –', msg);
  stats.error = msg;
  if (!whole && !RETRY_CODES.has(e?.code)) return; // einzelnes unbekanntes Symbol: die anderen laufen weiter
  clearTimeout(watch.timer);
  watch.timer = setTimeout(() => {
    if (gen !== watch.gen) return;
    watch.key = '';
    rebuild().catch(() => {});
  }, Math.min(5 * 60_000, 5000 * 2 ** watch.fails++));
  watch.timer.unref?.();
}

// ---------------------------------------------------------------- Start / Stand

export async function startAlerts(root) {
  if (process.env.FV_ALERTS === '0' || stats.startedAt) return;
  stats.startedAt = Date.now();
  FILE = path.join(process.env.FV_USERDATA || path.join(root, '..', 'acc_data'), 'alerts-fired.json');
  try {
    const d = JSON.parse(await fs.readFile(FILE, 'utf8'));
    if (d && typeof d === 'object' && !Array.isArray(d)) fired = Object.assign(Object.create(null), d);
  } catch (e) {
    if (e.code !== 'ENOENT') console.warn('Kursalarme: alerts-fired.json unlesbar –', e.message);
  }
  for (const [u, list] of await userValues('alerts')) setUser(u, list);
  onUserData((u, applied) => {
    if (applied === null) { // Konto gelöscht
      active.delete(u);
      if (fired[u]) (delete fired[u]), saveFired();
      indexSymbols();
      return scheduleRebuild();
    }
    if (Object.hasOwn(applied, 'alerts')) setUser(u, applied.alerts);
  });
  // neuer TradingView-Token: Abo mit frischem Token neu öffnen
  source.onRenew(() => { watch.key = ''; scheduleRebuild(); });
  setInterval(() => refreshLines().catch((e) => console.warn('Kursalarme: Linien –', e.message)), LINE_TICK).unref();
  let n = 0;
  for (const list of active.values()) n += list.length;
  console.log(`Kursalarme: ${n} aktiv${n ? ` (${bySymbol.size} Symbole)` : ''}`);
}

/** Für das Admin-Panel (ohne Kontodaten). */
export function alertStatus() {
  let n = 0;
  for (const list of active.values()) n += list.length;
  return { active: n, accounts: active.size, symbols: bySymbol.size, fired: stats.fired, pushed: stats.pushed, lastFire: stats.lastFire, error: stats.error || null };
}

/** Aktive Alarme eines Kontos für ein Symbol (Widget). */
export const activeFor = (u, symbol) => (active.get(u) || []).filter((a) => a.symbol === symbol);
