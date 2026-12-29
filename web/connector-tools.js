// Was Claude in einem verbundenen Konto tun kann (connector.js): alles, was der Nutzer selbst auf der Seite kann – Zeichnungen,
// Watchlists, Kursalarme und Notizen (hier), Chart, Indikatoren, Einstellungen, Paper Trading, Märkte und Mitteilungen
// (connector-more.js). Nicht möglich, mit Absicht: Passwort, Passkeys, Anmeldungen, Konto löschen, die Verbindung selbst und
// Bilder von fremden Adressen. Jedes Werkzeug arbeitet nur mit dem Konto der Verbindung (grant.user).
//
// Geändert wird über updateUserValue(s) (accounts.js): Es erscheint sofort in allen offenen Fenstern des Kontos. Was ein Fenster
// nicht von selbst übernimmt (Symbol, Indikatoren, Farben …), bekommt dazu eine Marke (setValues, public/js/remote.js). Jede
// Änderung kommt vorher in ein kleines Protokoll (acc_data/connector/<konto>.json, die letzten 40) und lässt sich zurücknehmen –
// in Claude oder im Kontomenü. Was der Nutzer danach selbst verändert hat, bleibt dabei stehen.
//
// Beschreibungen für Claude auf Englisch; die Namen (title) sieht der Nutzer, deshalb in seiner Sprache.
import crypto from 'node:crypto';
import { userAll, windowsOf, updateUserValue, updateUserValues, readAccFile, writeAccFile, removeAccFile } from './accounts.js';
import { ToolError, fail, num, iso, tidy, markOf, clean, isObj, listOf, noSymbol, toTime, oneOf, tfSec, STR, NUM, INT, BOOL, LIST, obj, SYMBOL, SYMBOL_OPT, SYMBOLS, TIMEFRAME, SESSIONS, READ, ADD, EDIT } from './connector-kit.js';
import { TYPES, TYPE_HELP, FLAT, POINTS, LOOK, drawKey, drawingsIn, showDrawing, drawingOptions, applyLook, buildDrawing, movePoints, isPosition } from './connector-draw.js';
import { moreTools, VALUE_DEFAULTS } from './connector-more.js';

const SYMBOL_RE = /^[A-Z0-9_.!:\-/&]{1,64}$/;
const MAX_CANDLES = 2000;
const MAX_ADD = 50; // Zeichnungen je Aufruf
const MAX_DRAWINGS = 500; // je Symbol
const MAX_ALERTS = 100; // wie alerts.js
const MAX_LIST = 200; // Symbole je Watchlist
const MAX_LISTS = 30;
const LOG_MAX = 40;
const SEC = '###'; // Gruppenkopf in einer Watchlist (public/js/watchlist.js)
const DEFAULT_LIST = ['BINANCE:BTCUSDT', 'BINANCE:ETHUSDT', 'NASDAQ:AAPL', 'NASDAQ:NVDA', 'NASDAQ:TSLA', 'XETR:DAX', 'TVC:DXY', 'FX:EURUSD', 'OANDA:XAUUSD'];

// ---------------------------------------------------------------- Protokoll und Rückgängig
const logs = new Map(); // user -> Promise<[Eintrag]> (neueste zuerst)
const logFile = (u) => `connector/${u}.json`;
function logOf(u) {
  let p = logs.get(u);
  if (!p) {
    p = readAccFile(logFile(u), []).then((v) => (Array.isArray(v) ? v : []));
    p.catch(() => logs.delete(u));
    logs.set(u, p);
    if (logs.size > 300) logs.delete(logs.keys().next().value);
  }
  return p;
}
export async function dropLog(u) {
  logs.delete(u);
  await removeAccFile(logFile(u));
}
/** Änderung merken. info: für die Anzeige ({ kind, symbol | list, n }); ops: was genau geändert wurde. Liefert die Kennung. */
async function note(grant, info, ops) {
  const list = await logOf(grant.user);
  const id = crypto.randomBytes(6).toString('hex');
  list.unshift({ id, at: Date.now(), by: grant.name, ...info, ops });
  list.length = Math.min(list.length, LOG_MAX);
  while (list.length > 1 && JSON.stringify(list).length > 1_000_000) list.pop();
  await writeAccFile(logFile(grant.user), list);
  return id;
}

/** Liste mit Kennungen (Zeichnungen, Alarme) ändern: fn(liste) darf sie verändern. Liefert die Änderung fürs Protokoll. */
async function changeItems(user, key, fn, legacy = null) {
  let op = null;
  await updateUserValue(user, key, (cur) => {
    const before = Array.isArray(cur) ? cur : legacy || [];
    const next = structuredClone(before);
    const after = fn(next) || next;
    const old = new Map(before.map((x, i) => [x?.id, { x, i }]));
    const now = new Map(after.map((x) => [x?.id, x]));
    op = { key, added: [], changed: [], removed: [] };
    for (const [id, x] of now) {
      const o = old.get(id);
      if (!o) op.added.push({ id, mark: markOf(x) });
      else if (JSON.stringify(o.x) !== JSON.stringify(x)) op.changed.push({ before: o.x, mark: markOf(x) });
    }
    for (const [id, o] of old) if (!now.has(id)) op.removed.push({ i: o.i, item: o.x });
    const ids = (l) => l.map((x) => x?.id).filter((id) => old.has(id) && now.has(id));
    if (JSON.stringify(ids(before)) !== JSON.stringify(ids(after))) op.order = { before: before.map((x) => x?.id), mark: markOf(after.map((x) => x?.id)) };
    if (!op.added.length && !op.changed.length && !op.removed.length && !op.order) return (op = null), undefined;
    return after;
  }, { tell: true });
  return op;
}

// Werte, die ein offenes Fenster nicht von selbst übernimmt: Marke dazu (Aufbau und Regeln: public/js/remote.js)
const ACT = 'claude.act';
const LIVE = new Set(['symbol', 'tf', 'session', 'chartType', 'indicators', 'theme', 'lang', 'symbolSettings', 'chartEvents', 'hub.cal', 'compare', 'elliott.on', 'elliott.opts',
  'magnet', 'magnetMode', 'drawFavs', 'drawFavBar', 'wlWide', 'wlAutoGroup', 'panel', 'customTfs']);
// Jedes Gerät zeigt hier seinen eigenen Stand: gilt nur, solange der Wert im Konto noch der von Claude ist, und auch dann, wenn
// er dort schon so stand (das offene Fenster kann etwas anderes zeigen)
const OWN = new Set(['symbol', 'tf', 'session', 'chartType', 'panel']);
// shown: Es war ein Fenster offen, dort ist der Schritt zu sehen – ein später geöffnetes holt ihn nicht nach (remote.js)
function actOf(data, keys, values, cmds = [], shown = false) {
  const old = isObj(data[ACT]) ? data[ACT] : {}, n = (Number(old.n) || 0) + 1, now = Date.now(), marks = { ...old.keys };
  for (const k of keys) marks[k] = { n, ...(OWN.has(k) ? { v: values[k] } : {}) };
  return { n, keys: marks, cmds: [...listOf(old.cmds).filter((c) => now - c.at < 600_000), ...cmds.map((c) => ({ n, at: now, ...(shown ? { shown } : {}), ...c }))].slice(-10) };
}
/**
 * Werte ändern: fn(alle Daten, nur lesen) -> { Schlüssel: neuer Wert }; cmds: einmalige Schritte in offenen Fenstern
 * [{ name, args }]. Liefert die Änderungen fürs Protokoll (leer: es war schon so).
 */
async function setValues(user, fn, cmds = []) {
  let ops = [];
  await updateUserValues(user, (data) => {
    const next = fn(data) || {}, out = {};
    ops = [];
    for (const [key, v] of Object.entries(next)) {
      const cur = data[key] === undefined ? VALUE_DEFAULTS[key] ?? null : data[key];
      if (JSON.stringify(cur) === JSON.stringify(v)) continue;
      ops.push({ key, before: structuredClone(cur), mark: markOf(v) });
      out[key] = v;
    }
    const live = Object.keys(next).filter((k) => LIVE.has(k) && (k in out || OWN.has(k)));
    if (live.length || cmds.length) out[ACT] = actOf(data, live, next, cmds, windowsOf(user) > 0);
    return out;
  }, { tell: true });
  return ops;
}
/** Solche Werte zurücknehmen – zusammen, damit ein offenes Fenster nur einmal neu lädt. */
async function undoValues(user, ops) {
  const r = { done: 0, kept: 0 };
  if (!ops.length) return r;
  await updateUserValues(user, (data) => {
    const out = {}, live = [];
    r.done = r.kept = 0;
    for (const op of ops) {
      const cur = op.key in out ? out[op.key] : data[op.key] ?? null;
      if (markOf(op.lists ? cur?.lists ?? null : cur) !== op.mark) { r.kept++; continue; }
      if (op.lists) { // Watchlists: offen bleibt die Liste, die es gerade ist – außer Claude hatte eine andere geöffnet
        const open = cur.lists[cur.current || 0]?.name, i = op.before.lists.findIndex((l) => l.name === open);
        out[op.key] = { ...cur, lists: op.before.lists, current: op.open || i < 0 ? op.before.current : i };
        if (op.open) live.push(op.key);
      } else if (op.paper) out[op.key] = { ...op.before, history: listOf(cur.history).slice(op.paper.added) }; // Paper-Konto: Verlauf nur um die neuen Einträge kürzen
      else out[op.key] = op.before;
      if (LIVE.has(op.key)) live.push(op.key);
      r.done++;
    }
    if (live.length) out[ACT] = actOf(data, live, out);
    return out;
  }, { tell: true });
  return r;
}

/** Eine Änderung zurücknehmen. Liefert { done, kept }: zurückgenommen / geblieben, weil der Nutzer es inzwischen selbst geändert hat. */
async function undoOp(user, op) {
  const r = { done: 0, kept: 0 };
  if (op.added) {
    await updateUserValue(user, op.key, (cur) => {
      let list = Array.isArray(cur) ? [...cur] : [];
      if (op.order && markOf(list.map((x) => x?.id)) === op.order.mark) { // nur die Reihenfolge war anders
        const at = (x) => { const i = op.order.before.indexOf(x?.id); return i < 0 ? 1e9 : i; };
        list.sort((a, b) => at(a) - at(b));
        r.done++;
      }
      for (const a of op.added) {
        const x = list.find((y) => y?.id === a.id);
        if (!x) continue; // schon weg
        if (markOf(x) !== a.mark) { r.kept++; continue; }
        list = list.filter((y) => y !== x);
        r.done++;
      }
      for (const c of op.changed) {
        const i = list.findIndex((y) => y?.id === c.before.id);
        if (i < 0 || markOf(list[i]) !== c.mark) { r.kept++; continue; }
        list[i] = c.before;
        r.done++;
      }
      for (const x of op.removed) {
        if (list.some((y) => y?.id === x.item.id)) continue;
        list.splice(Math.min(x.i, list.length), 0, x.item);
        r.done++;
      }
      return r.done ? list : undefined;
    }, { tell: true });
  } else if (op.key === 'notes') {
    await updateUserValue(user, 'notes', (cur) => {
      const notes = { ...(cur || {}) };
      if ((notes[op.symbol] || '') !== op.after) return void r.kept++;
      if (op.before) notes[op.symbol] = op.before;
      else delete notes[op.symbol];
      r.done++;
      return notes;
    }, { tell: true });
  } else if (op.key === 'watchlists') {
    await updateUserValue(user, 'watchlists', (cur) => {
      const lists = structuredClone(cur?.lists || []);
      const i = lists.findIndex((l) => l.name === op.name);
      if (i < 0 || JSON.stringify(lists[i].symbols) !== JSON.stringify(op.after)) return void r.kept++;
      r.done++;
      if (op.before) lists[i].symbols = op.before;
      else if (lists.length > 1) lists.splice(i, 1);
      else return r.done--, r.kept++, undefined;
      const open = cur.lists[cur.current || 0]?.name;
      return { ...cur, lists, current: Math.max(0, lists.findIndex((l) => l.name === open)) };
    }, { tell: true });
  }
  return r;
}
async function undo(user, id, undoPush) {
  const list = await logOf(user);
  const e = id ? list.find((x) => x.id === id) : list.find((x) => !x.undone);
  if (!e || e.undone) return { entry: null, done: 0, kept: 0 };
  e.undone = Date.now(); // sofort, damit ein doppelter Klick nichts doppelt zurücknimmt
  const sum = { entry: e, done: 0, kept: 0 };
  try {
    const add = (r) => { sum.done += r.done; sum.kept += r.kept; }, ops = [...e.ops].reverse();
    for (const op of ops) if (!('mark' in op) && !op.push) add(await undoOp(user, op));
    add(await undoValues(user, ops.filter((op) => 'mark' in op)));
    for (const op of ops) if (op.push) add(await undoPush(user, op));
  } catch (err) {
    delete e.undone;
    throw err;
  }
  await writeAccFile(logFile(user), list);
  return sum;
}

// ---------------------------------------------------------------- Watchlists
const isSec = (x) => typeof x === 'string' && x.startsWith(SEC);
/** Gespeicherte Listen; hat das Konto noch keine, die Standardliste der Seite. */
function listsOf(v, data) {
  const lists = listOf(v?.lists).filter((l) => Array.isArray(l.symbols));
  if (lists.length) return { ...v, lists, current: Math.min(Math.max(Number(v.current) || 0, 0), lists.length - 1) };
  return { lists: [{ name: 'Watchlist', symbols: Array.isArray(data.watchlist) ? [...data.watchlist] : [...DEFAULT_LIST], sort: null }], current: 0 };
}
function groupsOf(symbols) {
  const out = [{ group: null, symbols: [] }];
  for (const x of symbols) isSec(x) ? out.push({ group: x.slice(3), symbols: [] }) : out.at(-1).symbols.push(x);
  return out.filter((g) => g.group !== null || g.symbols.length);
}
function pickList(w, name) {
  if (name === undefined || name === null || name === '') return w.lists[w.current];
  const n = String(name).trim().toLowerCase();
  return w.lists.find((l) => String(l.name).toLowerCase() === n) || fail(`There is no watchlist "${clean(name, 40)}". Existing: ${w.lists.map((l) => l.name).join(', ')}.`);
}

// ---------------------------------------------------------------- Werkzeuge
/** data: Kurse, Märkte, Optionen, Elliott, Mitteilungen aus server.js (siehe createConnector dort) */
export function createTools(data) {
  /** Symbol prüfen; ohne Börse: Vorschläge statt Raten. */
  async function symbolArg(v, acc = null) {
    const given = v === undefined || v === null || v === '' ? acc?.symbol : v;
    const s = String(given ?? '').trim().toUpperCase();
    if (!s) fail('Please name a symbol, for example BINANCE:BTCUSDT.');
    if (!SYMBOL_RE.test(s)) fail(`"${clean(s, 40)}" is not a valid symbol. Use EXCHANGE:SYMBOL.`);
    if (s.includes(':')) return s;
    const hits = await data.search(s).catch(() => []);
    fail(`"${s}" needs its exchange. ${hits.length ? 'Matches: ' + hits.slice(0, 8).map((h) => `${h.id} (${h.description})`).join('; ') : 'Use search_symbols to find it.'}`);
  }
  /** Gibt es das Symbol wirklich? (Vor dem Schreiben, damit nichts unter einem falschen Kürzel verschwindet.) */
  async function realSymbol(s) {
    try {
      await data.symbolInfo(s);
    } catch (e) {
      if (noSymbol(e)) fail(`The symbol ${s} does not exist. Use search_symbols to find the right one.`);
      // Kursquelle gerade nicht erreichbar: Schreiben trotzdem erlauben
    }
    return s;
  }
  async function priceNow(s) {
    const q = await data.quotes([s]).catch(() => ({}));
    const v = q[s]?.v || q[s] || {};
    if (num(v.lp)) return v.lp;
    const bars = await data.loadBars({ symbol: s, tf: 'D', count: 10 }).catch(() => []);
    return bars.at(-1)?.close ?? null;
  }
  const account = async (grant) => (await userAll(grant.user)) || fail('This account no longer exists.');
  const findDrawing = (list, id) => list.find((d) => String(d.id) === String(id));

  const TOOLS = {
    get_overview: {
      title: ['Überblick lesen', 'Read overview'], hints: READ,
      description: 'Overview of the connected account: what is open in the chart, watchlists, how many drawings exist per symbol, alerts, notes, indicators and the paper trading account. Good first call.',
      input: obj({}),
      async run(a, grant) {
        const d = await account(grant), w = listsOf(d.watchlists, d), alerts = listOf(d.alerts);
        return {
          open_symbol: d.symbol || VALUE_DEFAULTS.symbol, open_timeframe: d.tf || 'D', trading_hours: d.session || 'regular', chart_type: d.chartType || 'candles',
          language: d.lang || null, layout: d.multiChart?.layout || '1', overlays: listOf(d.compare).length, elliott_analysis: !!d['elliott.on'],
          watchlists: w.lists.map((l, i) => ({ name: l.name, symbols: l.symbols.filter((x) => !isSec(x)).length, ...(i === w.current ? { open: true } : {}) })),
          drawings: Object.keys(d).filter((k) => k.startsWith('drawings2.') && listOf(d[k]).length).slice(0, 300).map((k) => ({ symbol: k.slice(10), count: d[k].length })),
          alerts: { active: alerts.filter((x) => !x.fired && !x.off).length, triggered: alerts.filter((x) => x.fired).length },
          notes: Object.keys(d.notes || {}).slice(0, 300),
          indicators: listOf(d.indicators ?? VALUE_DEFAULTS.indicators).map((i) => ({ type: i.type, ...(i.params ? { params: i.params } : {}), ...(i.visible === false ? { hidden: true } : {}) })),
          paper_trading: isObj(d['paper.live']) ? { balance_usd: tidy(d['paper.live'].balance), positions: listOf(d['paper.live'].positions).length, waiting_orders: listOf(d['paper.live'].orders).length } : { balance_usd: 100000, positions: 0, waiting_orders: 0 },
          can_change: grant.write,
        };
      },
    },
    search_symbols: {
      title: ['Symbole suchen', 'Search symbols'], hints: READ,
      description: 'Find the exact EXCHANGE:SYMBOL for a company, coin, index, currency pair or future.',
      input: obj({ query: STR('Name or ticker, for example "apple" or "BTCUSDT"'), type: STR('Limit to one kind', { enum: ['stock', 'crypto', 'forex', 'futures', 'index', 'cfd', 'bond', 'economic', 'fund'] }) }, ['query']),
      async run(a) {
        const q = clean(a.query, 64);
        if (!q) fail('query must not be empty.');
        const hits = await data.search(q, ['stock', 'crypto', 'forex', 'futures', 'index', 'cfd', 'bond', 'economic', 'fund'].includes(a.type) ? a.type : undefined);
        return { matches: hits.slice(0, 20).map((h) => ({ symbol: h.id, name: h.description, type: h.type, exchange: h.exchange, currency: h.currency })) };
      },
    },
    get_candles: {
      title: ['Kerzen lesen', 'Read candles'], hints: READ,
      description: `Candles (open, high, low, close, volume) of a symbol, oldest first, up to ${MAX_CANDLES} per call. The last candle may still be forming. Use before to page further back.`,
      input: obj({
        symbol: SYMBOL_OPT,
        timeframe: STR(TIMEFRAME + '. Default: the timeframe open in the user\'s chart'),
        count: INT('How many candles. Default 200', { minimum: 1, maximum: MAX_CANDLES }),
        before: STR('Only candles before this UTC time'),
        session: STR('Trading hours for stocks. Default regular', { enum: SESSIONS }),
      }),
      async run(a, grant) {
        const acc = await account(grant), symbol = await symbolArg(a.symbol, acc);
        const tf = String(a.timeframe ?? acc.tf ?? 'D').trim().toUpperCase().replace(/^1([DWM])$/, '$1');
        const session = a.session || 'regular';
        const bad = data.checkQuery(symbol, tf, session);
        if (bad) fail(`${bad} (symbol ${symbol}, timeframe ${tf}, session ${session}).`);
        const count = Math.min(Math.max(Math.round(Number(a.count)) || 200, 1), MAX_CANDLES);
        const before = a.before === undefined ? 0 : toTime(a.before);
        let bars = [], more = true;
        if (!before) {
          const got = await data.loadBars({ symbol, tf, session, count: Math.max(count + 1, 10) });
          more = got.length > count;
          bars = got.slice(-count);
        } else {
          // Kerzen zählen von heute zurück: Stufe für Stufe weiter, bis genug vor dieser Zeit liegen
          for (const n of [1500, 5000, 10_000, 20_000, 40_000]) {
            const got = await data.loadBars({ symbol, tf, session, count: n, older: true });
            const old = got.filter((b) => b.time < before);
            bars = old.slice(-count);
            more = old.length > count || got.length >= n;
            if (old.length > count || got.length < n) break;
          }
        }
        const info = await data.symbolInfo(symbol).catch(() => null);
        return {
          symbol, timeframe: tf, session, exchange_timezone: info?.timezone, currency: info?.currency || undefined,
          columns: ['time', 'open', 'high', 'low', 'close', 'volume'],
          candles: bars.map((b) => [iso(b.time), tidy(b.open), tidy(b.high), tidy(b.low), tidy(b.close), tidy(b.volume ?? null)]),
          older_candles_exist: more,
        };
      },
    },
    list_drawings: {
      title: ['Zeichnungen lesen', 'Read drawings'], hints: READ,
      description: 'All chart drawings of the user on one symbol: lines, zones, Fibonacci tools, Elliott waves, texts and more, with their points (UTC time, price), look and id. In a fib retracement level 1 is at the first point and level 0 at the second.',
      input: obj({ symbol: SYMBOL_OPT }),
      async run(a, grant) {
        const acc = await account(grant), symbol = await symbolArg(a.symbol, acc);
        const list = drawingsIn(acc, symbol);
        return { symbol, count: list.length, drawings: list.slice(0, 300).map(showDrawing) };
      },
    },
    get_drawing_options: {
      title: ['Zeichen-Optionen lesen', 'Read drawing options'], hints: READ,
      description: 'Everything that can be set for one kind of drawing: options with their allowed values, default levels, sticker and icon ids, and the user\'s own default for new drawings of this kind.',
      input: obj({ type: STR('Kind of drawing', { enum: Object.keys(TYPES) }) }, ['type']),
      async run(a, grant) {
        const type = oneOf(a.type, Object.keys(TYPES), 'type'), own = (await account(grant)).drawingDefaults?.[type];
        return { ...drawingOptions(type), ...(isObj(own) ? { user_default: showDrawing({ id: 0, type, points: [], ...own }) } : {}) };
      },
    },
    add_drawings: {
      write: true, title: ['Zeichnungen hinzufügen', 'Add drawings'], hints: ADD,
      description: `Add drawings to the user's chart of one symbol (up to ${MAX_ADD} at once). Take times and prices from get_candles. More settings per type: get_drawing_options. Types, number of points and their meaning:\n${TYPE_HELP}`,
      input: obj({
        symbol: SYMBOL,
        drawings: { type: 'array', minItems: 1, maxItems: MAX_ADD, items: obj({ type: STR('Kind of drawing', { enum: Object.keys(TYPES) }), points: POINTS, ...LOOK }, ['type']) },
      }, ['symbol', 'drawings']),
      async run(a, grant) {
        const acc = await account(grant), symbol = await realSymbol(await symbolArg(a.symbol));
        if (!Array.isArray(a.drawings) || !a.drawings.length || a.drawings.length > MAX_ADD) fail(`drawings must contain 1 to ${MAX_ADD} entries.`);
        const old = drawingsIn(acc, symbol);
        const fresh = [];
        for (const [i, x] of a.drawings.entries()) {
          try {
            fresh.push(buildDrawing(x, acc, await extras(x, symbol, acc)));
          } catch (e) {
            throw e instanceof ToolError ? new ToolError(`Drawing ${i + 1}: ${e.message} Nothing was added.`) : e;
          }
        }
        const op = await changeItems(grant.user, drawKey(symbol), (list) => {
          if (list.length + fresh.length > MAX_DRAWINGS) fail(`There are already ${list.length} drawings on ${symbol} (limit ${MAX_DRAWINGS}).`);
          let id = Math.max(Date.now(), ...list.map((d) => Number(d.id) || 0));
          for (const d of fresh) list.push(Object.assign(d, { id: ++id }));
        }, old);
        return { symbol, added: fresh.map((d) => ({ id: String(d.id), type: d.type })), change_id: await note(grant, { kind: 'draw+', symbol, n: fresh.length }, [op]) };
      },
    },
    update_drawing: {
      write: true, title: ['Zeichnung ändern', 'Change a drawing'], hints: EDIT,
      description: 'Change one existing drawing: move its points, change its text, look, options or levels, lock or unlock it, or bring it to the front or back. Only the given fields change. Get ids from list_drawings.',
      input: obj({ symbol: SYMBOL, id: STR('Id of the drawing'), points: POINTS, ...LOOK, order: STR('Draw above or below the others', { enum: ['front', 'back'] }) }, ['symbol', 'id']),
      async run(a, grant) {
        const acc = await account(grant), symbol = await symbolArg(a.symbol);
        const missing = () => fail(`There is no drawing ${clean(a.id, 30)} on ${symbol}.`);
        const old = findDrawing(drawingsIn(acc, symbol), a.id) || missing();
        const moves = a.points !== undefined || (isPosition(old) && ['target', 'stop', 'end'].some((k) => a[k] !== undefined));
        if (a.points !== undefined && (!Array.isArray(a.points) || !a.points.length)) fail('points must be a list of points.');
        if (a.order !== undefined) oneOf(a.order, ['front', 'back'], 'order');
        const points = moves ? movePoints(old, a, acc.tf) : null;
        // Alarme an der Linie wandern mit (wie syncDrawings in public/js/alerts.js)
        const alerts = new Map();
        if (moves) {
          const price = await priceNow(symbol);
          for (const x of listOf(acc.alerts)) {
            if (x.symbol !== symbol || x.drawing !== old.id || x.fired) continue;
            const spec = await lineSpec({ ...old, points }, symbol, x.line?.tf || acc.tf, x.line?.session || acc.session, price);
            alerts.set(x.id, spec);
          }
        }
        const op = await changeItems(grant.user, drawKey(symbol), (list) => {
          const d = findDrawing(list, a.id) || missing();
          if (d.locked && a.locked !== false) fail('This drawing is locked by the user. Unlock it with locked: false only if the user wants that.');
          if (points) d.points = points;
          applyLook(d, a);
          if (a.order) {
            list.splice(list.indexOf(d), 1);
            if (a.order === 'front') list.push(d);
            else list.unshift(d);
          }
        }, drawingsIn(acc, symbol));
        if (!op) return { symbol, changed: false, remark: 'Nothing was different.' };
        const ops = [op];
        if (alerts.size) ops.push(await changeItems(grant.user, 'alerts', (list) => {
          for (const x of list) if (alerts.has(x.id)) Object.assign(x, alerts.get(x.id));
        }));
        return { symbol, changed: true, change_id: await note(grant, { kind: 'draw~', symbol, n: 1 }, ops.filter(Boolean)) };
      },
    },
    delete_drawings: {
      write: true, title: ['Zeichnungen löschen', 'Delete drawings'], hints: EDIT,
      description: 'Delete drawings by id, or all drawings of a symbol. Only delete what the user asked for. Locked drawings stay unless include_locked is true. Price alerts attached to a deleted line are removed too.',
      input: obj({ symbol: SYMBOL, ids: LIST({ type: 'string' }, 'Ids from list_drawings', { maxItems: 500 }), all: BOOL('Delete every drawing of this symbol'), include_locked: BOOL('Also delete locked drawings') }, ['symbol']),
      async run(a, grant) {
        const acc = await account(grant), symbol = await symbolArg(a.symbol);
        const ids = new Set((Array.isArray(a.ids) ? a.ids : []).map(String)), all = a.all === true;
        if (!ids.size === !all) fail('Give either ids or all: true.');
        const locked = [], gone = new Set();
        const op = await changeItems(grant.user, drawKey(symbol), (list) => list.filter((d) => {
          if (!all && !ids.has(String(d.id))) return true;
          if (d.locked && a.include_locked !== true) return locked.push(String(d.id)), true;
          return gone.add(d.id), false;
        }), drawingsIn(acc, symbol));
        const missing = [...ids].filter((id) => !locked.includes(id) && ![...gone].some((g) => String(g) === id));
        const rest = { ...(locked.length ? { locked_not_deleted: locked } : {}), ...(missing.length ? { not_found: missing } : {}) };
        if (!op) return { symbol, deleted: 0, ...rest };
        const alerts = await changeItems(grant.user, 'alerts', (list) => list.filter((x) => x.fired || x.symbol !== symbol || x.drawing == null || !gone.has(x.drawing)));
        return { symbol, deleted: gone.size, ...rest, change_id: await note(grant, { kind: 'draw-', symbol, n: gone.size }, [op, alerts].filter(Boolean)) };
      },
    },
    set_drawing_default: {
      write: true, title: ['Standard fürs Zeichnen ändern', 'Change a drawing default'], hints: EDIT,
      description: 'Set how new drawings of one kind look from now on (color, width, options, levels …). Only the given fields change. reset: true brings back the original look. Existing drawings stay as they are.',
      input: obj({ type: STR('Kind of drawing', { enum: Object.keys(TYPES) }), ...Object.fromEntries(['color', 'width', 'line_style', 'fill', 'fill_opacity', 'labels', 'options', 'levels', 'visible_on'].map((k) => [k, LOOK[k]])), reset: BOOL('Back to the original look') }, ['type']),
      async run(a, grant) {
        const type = oneOf(a.type, Object.keys(TYPES), 'type');
        const ops = await setValues(grant.user, (data) => {
          const all = { ...(isObj(data.drawingDefaults) ? data.drawingDefaults : {}) };
          if (a.reset === true) delete all[type];
          else {
            const d = { color: TYPES[type].color || '#2962ff', width: 2, style: 'solid', ...structuredClone(all[type] || {}), type };
            const { emoji, art, cells, title, side, link, text, locked, ...look } = a;
            applyLook(d, look);
            const { type: _, pos, ...keep } = d;
            all[type] = keep;
          }
          return { drawingDefaults: all };
        });
        return changed(grant, { kind: 'draw*', n: 1 }, ops, { type });
      },
    },
    get_watchlists: {
      title: ['Watchlists lesen', 'Read watchlists'], hints: READ,
      description: 'The user\'s watchlists with their groups and symbols.',
      input: obj({}),
      async run(a, grant) {
        const d = await account(grant), w = listsOf(d.watchlists, d);
        return { watchlists: w.lists.map((l, i) => ({ name: l.name, ...(i === w.current ? { open: true } : {}), groups: groupsOf(l.symbols) })) };
      },
    },
    add_to_watchlist: {
      write: true, title: ['Zur Watchlist hinzufügen', 'Add to watchlist'], hints: ADD,
      description: 'Add symbols to a watchlist, optionally into a group (created if missing). A symbol that is already in the list moves to the given group.',
      input: obj({ symbols: SYMBOLS, list: STR('Name of the watchlist. Default: the open one'), group: STR('Name of the group') }, ['symbols']),
      async run(a, grant) {
        const symbols = await many(a.symbols), acc = await account(grant), group = clean(a.group, 40).replace(/^#+\s*/, '');
        return changeList(grant, acc, a.list, (l) => {
          const items = l.symbols;
          for (const s of symbols) {
            const at = items.indexOf(s);
            if (at >= 0 && !group) continue;
            if (at >= 0) items.splice(at, 1);
            let head = group ? items.findIndex((x) => isSec(x) && x.slice(3).toLowerCase() === group.toLowerCase()) : -1;
            if (group && head < 0) head = items.push(SEC + group) - 1;
            let end = group ? head + 1 : items.findIndex(isSec);
            if (end < 0) end = items.length;
            if (group) while (end < items.length && !isSec(items[end])) end++;
            items.splice(end, 0, s);
          }
          if (items.filter((x) => !isSec(x)).length > MAX_LIST) fail(`A watchlist can hold ${MAX_LIST} symbols.`);
        }, symbols.length, 'list+');
      },
    },
    remove_from_watchlist: {
      write: true, title: ['Aus der Watchlist entfernen', 'Remove from watchlist'], hints: EDIT,
      description: 'Remove symbols from a watchlist. Drawings, notes and alerts of the symbols stay.',
      input: obj({ symbols: SYMBOLS, list: STR('Name of the watchlist. Default: the open one') }, ['symbols']),
      async run(a, grant) {
        const symbols = new Set((Array.isArray(a.symbols) ? a.symbols : []).map((s) => String(s).trim().toUpperCase()));
        let n = 0;
        const r = await changeList(grant, await account(grant), a.list, (l) => {
          const keep = l.symbols.filter((s) => !symbols.has(String(s).toUpperCase()));
          n = l.symbols.length - keep.length;
          l.symbols = keep;
        }, () => n, 'list-');
        return { ...r, removed: n };
      },
    },
    create_watchlist: {
      write: true, title: ['Watchlist anlegen', 'Create watchlist'], hints: ADD,
      description: 'Create a new watchlist, optionally with symbols.',
      input: obj({ name: STR('Name, up to 40 characters'), symbols: { ...SYMBOLS, minItems: 0 } }, ['name']),
      async run(a, grant) {
        const name = clean(a.name, 40), symbols = a.symbols?.length ? await many(a.symbols) : [];
        if (!name) fail('name must not be empty.');
        const acc = await account(grant);
        await updateUserValue(grant.user, 'watchlists', (cur) => {
          const w = listsOf(cur, acc);
          if (w.lists.some((l) => String(l.name).toLowerCase() === name.toLowerCase())) fail(`There is already a watchlist "${name}".`);
          if (w.lists.length >= MAX_LISTS) fail(`There are already ${MAX_LISTS} watchlists.`);
          return { ...w, lists: [...w.lists, { name, symbols, sort: null }] };
        }, { tell: true });
        return { created: name, symbols: symbols.length, change_id: await note(grant, { kind: 'list*', list: name, n: symbols.length }, [{ key: 'watchlists', name, before: null, after: symbols }]) };
      },
    },
    edit_watchlist: {
      write: true, title: ['Watchlist bearbeiten', 'Edit watchlist'], hints: EDIT,
      description: 'Rename, sort, open or completely rearrange a watchlist. groups replaces the whole content in the given order, so read it first with get_watchlists.',
      input: obj({
        list: STR('Name of the watchlist. Default: the open one'), name: STR('New name, up to 40 characters'), open: BOOL('Show this watchlist in the app'),
        sort: STR('manual = own order', { enum: ['manual', 'symbol', 'price', 'change'] }), descending: BOOL('Sort from high to low. Default: true for price and change'),
        groups: LIST(obj({ group: STR('Name of the group; leave out for symbols without a group (only first)'), symbols: LIST({ type: 'string' }, 'Symbols in order', { maxItems: MAX_LIST }) }, ['symbols']), 'The whole content', { maxItems: 60 }),
        position: INT('New place among the watchlists, 1 = first', { minimum: 1, maximum: MAX_LISTS }),
      }),
      async run(a, grant) {
        const acc = await account(grant), name = a.name === undefined ? null : clean(a.name, 40) || fail('name must not be empty.');
        if (a.sort !== undefined) oneOf(a.sort, ['manual', 'symbol', 'price', 'change'], 'sort');
        let symbols = null;
        if (a.groups !== undefined) {
          if (!Array.isArray(a.groups) || !a.groups.every((g) => isObj(g) && Array.isArray(g.symbols))) fail('groups must be a list of { group, symbols }.');
          const known = new Set(listsOf(acc.watchlists, acc).lists.flatMap((l) => l.symbols));
          symbols = [];
          for (const [i, g] of a.groups.entries()) {
            const head = clean(g.group, 40).replace(/^#+\s*/, '');
            if (head) symbols.push(SEC + head);
            else if (i) fail('Only the first entry of groups may have no group name.');
            for (const x of g.symbols) {
              const y = await symbolArg(x);
              if (!symbols.includes(y)) symbols.push(y);
            }
          }
          const fresh = symbols.filter((x) => !isSec(x) && !known.has(x));
          for (let i = 0; i < fresh.length; i += 100) await many(fresh.slice(i, i + 100));
          if (symbols.filter((x) => !isSec(x)).length > MAX_LIST) fail(`A watchlist can hold ${MAX_LIST} symbols.`);
        }
        return changeLists(grant, acc, 'list~', (w) => {
          const l = pickList(w, a.list);
          if (name && w.lists.some((x) => x !== l && String(x.name).toLowerCase() === name.toLowerCase())) fail(`There is already a watchlist "${name}".`);
          if (name) l.name = name;
          if (symbols) {
            l.symbols = symbols;
            const first = symbols.findIndex(isSec); // ohne Gruppe gewünscht: die Seite sortiert sie nicht von selbst ein
            l.keepUngrouped = first < 0 ? [...symbols] : symbols.slice(0, first);
          }
          if (a.sort !== undefined) l.sort = a.sort === 'manual' ? null : { key: { symbol: 'sym', price: 'lp', change: 'chp' }[a.sort], dir: (a.descending ?? a.sort !== 'symbol') ? -1 : 1 };
          if (num(a.position)) {
            const open = w.lists[w.current];
            w.lists.splice(w.lists.indexOf(l), 1);
            w.lists.splice(Math.max(0, Math.round(a.position) - 1), 0, l);
            w.current = w.lists.indexOf(open);
          }
          if (a.open === true) w.current = w.lists.indexOf(l);
          return l.name;
        }, a.open === true);
      },
    },
    delete_watchlist: {
      write: true, title: ['Watchlist löschen', 'Delete watchlist'], hints: EDIT,
      description: 'Delete a whole watchlist. Drawings, notes and alerts of its symbols stay. The last watchlist cannot be deleted.',
      input: obj({ list: STR('Name of the watchlist') }, ['list']),
      async run(a, grant) {
        const acc = await account(grant);
        if (!clean(a.list, 40)) fail('list must not be empty.');
        return changeLists(grant, acc, 'list--', (w) => {
          const l = pickList(w, a.list), open = w.lists[w.current];
          if (w.lists.length < 2) fail('This is the only watchlist, it cannot be deleted.');
          w.lists.splice(w.lists.indexOf(l), 1);
          w.current = Math.max(0, w.lists.indexOf(open));
          return l.name;
        });
      },
    },
    list_alerts: {
      title: ['Kursalarme lesen', 'Read price alerts'], hints: READ,
      description: 'The user\'s price alerts, active and already triggered.',
      input: obj({}),
      async run(a, grant) {
        const kinds = { price: 'price', elliott: 'elliott level', pct: 'daily change', line: 'drawn line' };
        return {
          alerts: listOf((await account(grant)).alerts).map((x) => ({
            id: x.id, symbol: x.symbol, kind: kinds[x.kind] || x.kind,
            ...(num(x.level) ? { price: tidy(x.level) } : {}), ...(num(x.pct) ? { percent: x.pct } : {}), ...(x.line ? { timeframe: x.line.tf } : {}),
            direction: x.dir > 0 ? 'rises above' : x.dir < 0 ? 'falls below' : 'either way',
            ...(x.note ? { note: x.note } : {}), ...(x.drawing != null ? { drawing_id: String(x.drawing) } : {}),
            status: x.fired ? 'triggered' : x.off ? 'paused' : 'active', ...(x.fired ? { triggered_at: iso(Math.round(x.fired / 1000)), triggered_price: tidy(x.firedPrice) } : {}),
          })),
        };
      },
    },
    add_alert: {
      write: true, title: ['Kursalarm setzen', 'Set price alert'], hints: ADD,
      description: 'Set a price alert that triggers once: at a price (price), at a daily change in percent (percent), or when the price crosses a drawn line (drawing_id, for trend, ray, extended, arrow, hline, hray; it follows the line). The direction of price and line alerts follows from the current price. The user gets a notification if notifications are switched on in bxai.one.',
      input: obj({
        symbol: SYMBOL, price: NUM('Price to watch'), percent: NUM('Daily change in percent, for example 5', { exclusiveMinimum: 0, maximum: 1000 }),
        drawing_id: STR('Id of a line from list_drawings'), direction: STR('Only with percent. Default both', { enum: ['up', 'down', 'both'] }), note: STR('Short note shown with the alert'),
      }, ['symbol']),
      async run(a, grant) {
        const acc = await account(grant), symbol = await realSymbol(await symbolArg(a.symbol)), text = clean(a.note, 120);
        if ([num(a.price), num(a.percent), a.drawing_id !== undefined].filter(Boolean).length !== 1) fail('Give exactly one of price, percent or drawing_id.');
        const item = { id: alertId(), created: Date.now(), symbol };
        let now = null;
        if (a.drawing_id !== undefined) {
          const d = findDrawing(drawingsIn(acc, symbol), a.drawing_id) || fail(`There is no drawing ${clean(a.drawing_id, 30)} on ${symbol}.`);
          if (listOf(acc.alerts).some((x) => x.drawing === d.id && x.symbol === symbol && !x.fired && !x.off)) fail('This line already has an alert.');
          now = await priceNow(symbol);
          Object.assign(item, await lineSpec(d, symbol, acc.tf, acc.session, now), { drawing: d.id, note: text });
        } else if (num(a.price)) {
          now = await priceNow(symbol);
          Object.assign(item, { kind: 'price', level: a.price, dir: dirOf(a.price, now), note: text });
        } else {
          if (a.percent <= 0 || a.percent > 1000) fail('percent must be between 0 and 1000.');
          Object.assign(item, { kind: 'pct', pct: a.percent, dir: { up: 1, down: -1 }[a.direction] ?? 0, note: text });
        }
        const op = await changeItems(grant.user, 'alerts', (list) => {
          if (list.length >= MAX_ALERTS) fail(`There are already ${MAX_ALERTS} alerts. Delete old ones first.`);
          list.push(item);
        });
        const side = item.dir > 0 ? 'rises above ' : 'falls below ';
        return { id: item.id, symbol, ...(num(now) ? { current_price: tidy(now) } : {}), triggers_when: item.kind === 'pct' ? `daily change reaches ${a.percent} % (${a.direction || 'both'})` : `price ${side}${item.kind === 'line' ? 'the drawn line' : tidy(item.level)}`, change_id: await note(grant, { kind: 'alert+', symbol, n: 1 }, [op]) };
      },
    },
    change_alert: {
      write: true, title: ['Kursalarm ändern', 'Change a price alert'], hints: EDIT,
      description: 'Change a price alert: its price, percent, direction or note, pause it (active: false), or arm a paused or already triggered one again (active: true).',
      input: obj({ id: STR('Id from list_alerts'), price: NUM('New price'), percent: NUM('New daily change in percent', { exclusiveMinimum: 0, maximum: 1000 }), direction: STR('Only for percent alerts', { enum: ['up', 'down', 'both'] }), note: STR('New note'), active: BOOL('false = pause, true = arm (again)') }, ['id']),
      async run(a, grant) {
        const acc = await account(grant), old = listOf(acc.alerts).find((x) => x.id === String(a.id)) || fail('There is no such alert. Use list_alerts.');
        const price = num(a.price) || a.active === true ? await priceNow(old.symbol) : null;
        if (a.price !== undefined && (!num(a.price) || !num(old.level))) fail('price must be a number and is only for price alerts.');
        if ((a.percent !== undefined || a.direction !== undefined) && old.kind !== 'pct') fail('percent and direction are only for alerts on the daily change.');
        if (a.percent !== undefined && !(num(a.percent) && a.percent > 0 && a.percent <= 1000)) fail('percent must be between 0 and 1000.');
        const line = a.active === true && old.line ? await lineSpec({ type: old.line.type || 'trend', points: old.line.pts.map((p) => ({ time: p.t, price: p.p })) }, old.symbol, old.line.tf, old.line.session, price) : null;
        let id = old.id;
        const op = await changeItems(grant.user, 'alerts', (list) => {
          const i = list.findIndex((y) => y?.id === old.id);
          if (i < 0) fail('This alert no longer exists.');
          const x = list[i];
          if (num(a.price)) Object.assign(x, { level: a.price, dir: dirOf(a.price, price) }), delete x.drawing; // löst sich von der Linie
          if (a.percent !== undefined) x.pct = a.percent;
          if (a.direction !== undefined) x.dir = { up: 1, down: -1, both: 0 }[a.direction] ?? 0;
          if (a.note !== undefined) x.note = clean(a.note, 120);
          if (a.active === false) x.off = true;
          if (a.active === true) {
            if (num(x.level)) x.dir = dirOf(x.level, price);
            if (line) x.dir = line.dir;
            delete x.off;
          }
          if (x.fired && (a.active === true || num(a.price))) { // schon ausgelöst: nur mit neuer Kennung wieder scharf (alerts.js merkt sich alte)
            const { fired, firedPrice, ...rest } = x;
            list[i] = { ...rest, id: (id = alertId()), created: Date.now() };
          }
        });
        if (!op) return { id, changed: false };
        return { id, changed: true, change_id: await note(grant, { kind: 'alert~', symbol: old.symbol, n: 1 }, [op]) };
      },
    },
    delete_alerts: {
      write: true, title: ['Kursalarme löschen', 'Delete price alerts'], hints: EDIT,
      description: 'Delete price alerts by id.',
      input: obj({ ids: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 100, description: 'Ids from list_alerts' } }, ['ids']),
      async run(a, grant) {
        const ids = new Set((Array.isArray(a.ids) ? a.ids : []).map(String));
        const op = await changeItems(grant.user, 'alerts', (list) => list.filter((x) => !ids.has(x.id)));
        if (!op) return { deleted: 0 };
        return { deleted: op.removed.length, change_id: await note(grant, { kind: 'alert-', symbol: [...new Set(op.removed.map((r) => r.item.symbol))].slice(0, 3).join(', '), n: op.removed.length }, [op]) };
      },
    },
    get_notes: {
      title: ['Notizen lesen', 'Read notes'], hints: READ,
      description: 'The user\'s own notes per symbol.',
      input: obj({ symbol: STR('Only this symbol. Default: all') }),
      async run(a, grant) {
        const notes = (await account(grant)).notes || {};
        const only = a.symbol ? await symbolArg(a.symbol) : null;
        return { notes: Object.entries(notes).filter(([s, t]) => typeof t === 'string' && (!only || s.toUpperCase() === only)).slice(0, 300).map(([symbol, text]) => ({ symbol, text: text.slice(0, only ? 20_000 : 400), ...(!only && text.length > 400 ? { shortened: true } : {}) })) };
      },
    },
    set_note: {
      write: true, title: ['Notiz schreiben', 'Write note'], hints: EDIT,
      description: 'Write the note of a symbol. This replaces the existing note, so read it first with get_notes and keep what the user wants to keep. Empty text deletes the note.',
      input: obj({ symbol: SYMBOL, text: STR('The whole note') }, ['symbol', 'text']),
      async run(a, grant) {
        const symbol = await realSymbol(await symbolArg(a.symbol)), after = clean(a.text, 10_000, true);
        let before = '';
        await updateUserValue(grant.user, 'notes', (cur) => {
          const notes = { ...(cur || {}) };
          before = typeof notes[symbol] === 'string' ? notes[symbol] : '';
          if (before === after) return undefined;
          if (after) notes[symbol] = after;
          else delete notes[symbol];
          return notes;
        }, { tell: true });
        if (before === after) return { symbol, changed: false };
        return { symbol, changed: true, change_id: await note(grant, { kind: after ? 'note' : 'note-', symbol, n: 1 }, [{ key: 'notes', symbol, before, after }]) };
      },
    },
    list_changes: {
      title: ['Letzte Änderungen lesen', 'Read latest changes'], hints: READ,
      description: 'The latest changes made through this connection, newest first, with the ids for undo_last_change.',
      input: obj({}),
      async run(a, grant) {
        return { changes: (await logOf(grant.user)).map((e) => ({ change_id: e.id, at: iso(Math.round(e.at / 1000)), what: e.kind, on: e.symbol || e.list, count: e.n, ...(e.undone ? { undone: true } : {}) })) };
      },
    },
    undo_last_change: {
      write: true, title: ['Änderung zurücknehmen', 'Undo a change'], hints: EDIT,
      description: 'Take back a change made through this connection: the latest one, or the one with the given change_id. Parts the user has edited since then stay as they are.',
      input: obj({ change_id: STR('Id returned by the change. Default: the latest') }),
      async run(a, grant) {
        const r = await undo(grant.user, a.change_id ? String(a.change_id) : '', more.undoPush);
        if (!r.entry) return { undone: false, remark: 'There is nothing to take back.' };
        return { undone: r.done > 0, change: { what: r.entry.kind, on: r.entry.symbol || r.entry.list, at: iso(Math.round(r.entry.at / 1000)) }, items_restored: r.done, ...(r.kept ? { kept_because_edited_since: r.kept } : {}) };
      },
    },
  };

  const more = moreTools({ data, windowsOf, account, symbolArg, realSymbol, priceNow, many, setValues, changed });
  Object.assign(TOOLS, more.tools);

  /** Antwort nach setValues: ins Protokoll, falls sich etwas geändert hat. */
  async function changed(grant, info, ops, out = {}) {
    if (!ops.length) return { ...out, changed: false, remark: 'It already was like that.' };
    return { ...out, changed: true, change_id: await note(grant, info, ops) };
  }
  const alertId = () => 'a' + Date.now().toString(36) + crypto.randomBytes(4).toString('hex').slice(0, 6);
  /** Richtung eines Alarms am aktuellen Kurs: 1 = steigt über, -1 = fällt unter. */
  function dirOf(level, now) {
    if (!num(now)) fail('There is no current price for this symbol. Please try again later.');
    if (now === level) fail('The price is exactly there right now. Choose a price above or below it.');
    return level > now ? 1 : -1;
  }
  /** Alarm-Daten zu einer Linie (wie drawingSpec in public/js/alerts.js). */
  async function lineSpec(d, symbol, tf, session, now) {
    if (FLAT.has(d.type)) return { kind: 'price', level: d.points[0].price, dir: dirOf(d.points[0].price, now) };
    if (!['trend', 'ray', 'extended', 'arrow'].includes(d.type)) fail('Alerts work on trend, ray, extended, arrow, hline and hray.');
    const pts = d.points.slice(0, 2).map((p) => ({ t: Math.round(p.time), p: p.price }));
    if (pts[0].t === pts[1].t) fail('A vertical line cannot have an alert.');
    const line = { pts, tf: tf || 'D', session: session || 'regular', type: d.type };
    return { kind: 'line', line, dir: dirOf(await data.lineLevel({ symbol, line }), now) };
  }
  /** Was eine Zeichnung vorab braucht: Inhalt eines X-Posts, kopierte Kerzen (wie initForecast in public/js/forecasttools.js). */
  async function extras(x, symbol, acc) {
    if (x?.type === 'xpost' && x.link) {
      const post = await data.xPost(String(x.link)).catch(() => null);
      return { post: post || fail('This post could not be loaded. link must look like https://x.com/name/status/123 and the post must be public.') };
    }
    if (x?.type !== 'barspattern' || !Array.isArray(x.points) || x.points.length !== 2) return {};
    const [from, to] = x.points.map((p) => toTime(p?.time)).sort((p, q) => p - q), tf = acc.tf || 'D', step = tfSec(tf);
    const bars = await data.loadBars({ symbol, tf, session: 'regular', count: Math.min(20_000, Math.max(100, Math.ceil((Date.now() / 1000 - from) / step) + 50)), older: true });
    const src = bars.filter((b) => b.time >= from && b.time <= to);
    if (!src.length || src.length > 500) fail(`Between these times there are ${src.length} candles in the open timeframe (${tf}); 1 to 500 are possible.`);
    const base = src[0].open, last = bars.at(-1);
    return {
      bars: src.map((b) => [b.open - base, b.high - base, b.low - base, b.close - base]),
      points: [{ time: last.time + step, price: last.close }, { time: last.time + step * Math.max(src.length, 2), price: last.close + (src.at(-1).close - base) }],
    };
  }
  /** Aufbau der Watchlists ändern: fn(w) verändert die Listen und liefert den Namen der betroffenen. */
  async function changeLists(grant, acc, kind, fn, open = false) {
    let op = null, shown = '';
    await updateUserValues(grant.user, (d) => {
      const before = listsOf(d.watchlists, acc), w = structuredClone(before);
      op = null;
      shown = fn(w);
      if (JSON.stringify(before) === JSON.stringify(w) && !open) return undefined;
      op = { key: 'watchlists', lists: true, before: { lists: structuredClone(before.lists), current: before.current }, mark: markOf(w.lists), ...(open ? { open: true } : {}) };
      return { watchlists: w, ...(open ? { [ACT]: actOf(d, ['watchlists'], {}) } : {}) };
    }, { tell: true });
    if (!op) return { list: shown, changed: false };
    return { list: shown, changed: true, change_id: await note(grant, { kind, list: shown, n: 1 }, [op]) };
  }
  async function many(v) {
    if (!Array.isArray(v) || !v.length || v.length > 100) fail('symbols must contain 1 to 100 entries.');
    const out = [];
    for (const x of v) {
      const s = await symbolArg(x);
      if (!out.includes(s)) out.push(s);
    }
    // alle auf einmal prüfen: unbekannte lässt die Kursquelle aus der Antwort weg
    const q = await data.quotes(out).catch((e) => (noSymbol(e) ? {} : null));
    const wrong = q ? out.filter((s) => !q[s]) : [];
    if (wrong.length) fail(`Unknown symbol(s): ${wrong.join(', ')}. Use search_symbols to find the right ones. Nothing was changed.`);
    return out;
  }
  async function changeList(grant, acc, name, fn, n, kind) {
    let op = null, shown = '';
    await updateUserValue(grant.user, 'watchlists', (cur) => {
      const w = structuredClone(listsOf(cur, acc)), l = pickList(w, name);
      const before = [...l.symbols];
      fn(l);
      shown = l.name;
      if (JSON.stringify(before) === JSON.stringify(l.symbols)) return undefined;
      op = { key: 'watchlists', name: l.name, before, after: l.symbols };
      return w;
    }, { tell: true });
    if (!op) return { list: shown, changed: false };
    return { list: shown, changed: true, change_id: await note(grant, { kind, list: shown, n: typeof n === 'function' ? n() : n }, [op]) };
  }

  return {
    has: (name) => typeof name === 'string' && Object.hasOwn(TOOLS, name),
    writes: (name) => typeof name === 'string' && Object.hasOwn(TOOLS, name) && !!TOOLS[name].write,
    /** Werkzeugliste für Claude; eine Nur-Lesen-Verbindung sieht nur die lesenden. */
    list: (grant) => Object.entries(TOOLS).filter(([, t]) => grant.write || !t.write).map(([name, t]) => {
      const title = t.title[grant.lang === 'en' ? 1 : 0];
      return { name, title, description: t.description, inputSchema: t.input, annotations: { title, ...t.hints } };
    }),
    async call(name, args, grant) {
      const text = (v, isError = false) => ({ content: [{ type: 'text', text: typeof v === 'string' ? v : JSON.stringify(v) }], ...(isError ? { isError } : {}) });
      const t = TOOLS[name];
      if (t.write && !grant.write) return text('This connection may only read. The user can reconnect and allow changes.', true);
      try {
        return text(await t.run(args, grant));
      } catch (e) {
        if (e instanceof ToolError) return text(e.message, true);
        if (noSymbol(e)) return text('This symbol does not exist. Use search_symbols to find the right one.', true);
        if (e?.code === 'FULL') return text('The storage of this account is full. Nothing was changed.', true);
        const m = data.errorText(e);
        if (!e?.expected && !e?.status) console.error(`[Connector ${name}]`, e?.message || e);
        return text(m, true);
      }
    },
    /** Für das Kontomenü: letzte Änderungen ohne ihren Inhalt. */
    log: async (user) => (await logOf(user)).map(({ ops, ...e }) => e),
    undo: (user, id) => undo(user, id, more.undoPush),
  };
}
