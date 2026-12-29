// bxai.one – verbindet Chart, Zeichenwerkzeuge, Indikatoren, Watchlist und Live-Daten.
import { $, store, css, designLabel, viewLabel, tfLabel, escapeHtml, debounce, openMenu, setupDialog, INTRADAY, TF_SECONDS, parseTf, normTf, biggerTf, phoneMq, shareImage, serverGone } from './util.js';
import { ChartView, CHART_TYPES, snapOf, gridSettings, GRID_DEFAULTS } from './chart.js';
import { DEFS } from './indicators.js';
import { Drawings, TOOLS, COLORS } from './drawings.js';
import { Watchlist } from './watchlist.js';
import { Live } from './live.js';
import { t, locale, lang, LANGS, setLang, translateDom } from './i18n.js';
import { initExtPrice } from './extprice.js';
import { openTabDialog } from './tabdialog.js';
import { Replay } from './replay.js';
import { Paper } from './paper.js';
import { initTrading } from './trading.js';
import { initHub } from './hub.js';
import { initMobile, isDrawer } from './mobile.js';
import { openColorPicker } from './colorpicker.js';
import { ChartWallpaper, WALL_DEFAULTS } from './chartbg.js';
import { CandleCountdown } from './countdown.js';
import { isDense, lastPriceAt } from './hours.js';
import { TfJoinMarker } from './tfjoin.js';
import { ChartEvents } from './chartevents.js';
import { OptionLevels, OPT_TOOLS, newOptObject } from './optlevels.js';
import { MultiChart, LAYOUTS, LAYOUT_ORDER } from './multichart.js';
import { Compare, COMPARE_SCALES, COMPARE_STYLES } from './compare.js';
import { TF_GROUPS, sizesOf } from './drawing-settings.js';
import { initDone, cleanImages } from './drawing-edit.js';
import { linkOf } from './notetools.js';
import { currentUser, logout, notify } from './boot.js';
import { BAR, toolIcon } from './toolbaricons.js';
import { RangeTools } from './rangetools.js';
import { drawFavs } from './drawfavs.js';
import { initRemote } from './remote.js';
import { CAL_EVENT } from './calendar.js';
import { OlderBars, indicatorNeed } from './olderbars.js';
import { tpoSession } from './tpo.js';
import { accountItems, accountAction } from './account.js';
import { onOpenCalendar, claimPush } from './pushnotify.js';
import { initAlerts, openAlerts, closeAlerts, alertQuote, drawingAlertable, hasDrawingAlert, toggleDrawingAlert, syncDrawings, toggleLevelAlert, hasLevelAlert, BELL as ALERT_BELL } from './alerts.js';
import { Elliott, elliottSettingsHtml, ELLIOTT_DEFAULTS, elliottPanelHtml, wireBarsControl, readBars, wantBars, MAX_BARS, setMaxBars, modeOpts } from './elliott.js';

// ==================================================================== Beschriftungen nicht anklickbar
// Ein Klick auf den Text eines <label> löst sonst sein Feld aus (Häkchen umschalten, Farbwahl öffnen,
// Zahlenfeld fokussieren) – auch ein Klick in die Lücke zwischen mehreren Feldern einer Zeile. Nur das
// Feld selbst soll reagieren. Ausnahme: Labels, deren Feld unsichtbar ist und die selbst als Knopf dienen
// (z. B. „Datei wählen …“).
document.addEventListener('click', (e) => {
  const lab = e.target.closest?.('label');
  if (!lab) return;
  if (e.target.closest('input, select, textarea, button, a, [role="button"], .cp-btn')) return; // aufs Feld selbst geklickt
  const ctl = lab.control;
  if (!ctl) return;
  const cs = getComputedStyle(ctl);
  const visible = ctl.offsetWidth > 2 && ctl.offsetHeight > 2 && cs.visibility !== 'hidden' && Number(cs.opacity) > 0;
  if (visible) e.preventDefault();
}, true);

// ==================================================================== Sprache
translateDom(); // feste Texte der Seite (Kopfleiste, Dialoge, Spaltenköpfe …)
$('langBtn').textContent = lang.toUpperCase();
const openLangMenu = (anchor) =>
  openMenu($('langMenu'), anchor, Object.entries(LANGS).map(([id, label]) => ({ id, label, hint: id.toUpperCase(), active: id === lang })), (it) => setLang(it.id));
$('langBtn').addEventListener('click', () => openLangMenu($('langBtn')));

// ==================================================================== Konto (Anmeldung siehe boot.js)
$('userBtn').title = t('Konto') + ': ' + currentUser;
// Schmales Tablet: Sprache, Hell/Dunkel und Screenshot passen nicht in die Kopfleiste (style.css) und stehen dann hier
const hiddenTop = () => [
  ['themeBtn', t('Hell / Dunkel')],
  ['designBtn', viewLabel()],
  ['langBtn', t('Sprache / Language')],
  ['shotBtn', t('Screenshot speichern')],
].filter(([id]) => !$(id).offsetParent).map(([id, label]) => ({ id: 'top-' + id, label }));
$('userBtn').addEventListener('click', () =>
  openMenu($('userMenu'), $('userBtn'), [{ header: currentUser }, ...hiddenTop(), { id: 'style', label: designLabel() }, ...accountItems(), { id: 'logout', label: t('Abmelden') }], (it) => {
    if (it.id === 'logout') logout();
    else if (it.id === 'style') window.bxDesign?.toggle();
    else if (it.id === 'top-langBtn') setTimeout(() => openLangMenu($('userBtn')));
    else if (it.id.startsWith('top-')) $(it.id.slice(4)).click();
    else accountAction(it.id);
  }),
);

const TIMEFRAMES = ['1', '3', '5', '15', '30', '60', '120', '240', 'D', 'W', 'M'];
const COUNT = 1500;

// Link von außen (Home-Bildschirm-Widget): ?symbol=NASDAQ:NVDA öffnet dieses Symbol; die Adresse wird danach wieder sauber
const urlSymbol = (() => {
  try {
    const s = new URLSearchParams(location.search).get('symbol');
    if (s == null) return null;
    history.replaceState(null, '', location.pathname + location.hash);
    return /^[A-Za-z0-9_.!:\-/&]{1,64}$/.test(s.trim()) ? s.trim().toUpperCase() : null;
  } catch { return null; }
})();

const state = {
  symbol: urlSymbol || store.get('symbol', 'BINANCE:BTCUSDT'),
  tf: store.get('tf', 'D'),
  session: store.get('session', 'regular'), // gewünschte Handelszeiten (gilt für alle Symbole)
  active: 'regular', // tatsächlich geladene – falls das Symbol die gewünschte nicht hat
  loadId: 0,
  ext: null, // angehängte ältere Historie: { segs: [{ tf, bars }] (älteste zuerst), complete }
};

// ==================================================================== Handelszeiten
const SESSION_OPTS = [
  { id: 'regular', label: t('Normal (nur Börsenzeit)') },
  { id: 'extended', label: t('Vor- und nachbörslich') },
  { id: 'premarket', label: t('Nur vorbörslich') },
  { id: 'postmarket', label: t('Nur nachbörslich') },
  { id: '24h', label: t('24 Stunden') },
];
const symbolInfos = new Map(); // symbol -> Promise<{ timezone, sessions, times }>

function symbolInfo(symbol) {
  if (!symbolInfos.has(symbol)) {
    const p = fetch(`/api/symbol?symbol=${encodeURIComponent(symbol)}`)
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null)
      .then((info) => {
        if (!info) symbolInfos.delete(symbol); // später erneut versuchen
        return info;
      });
    symbolInfos.set(symbol, p);
  }
  return symbolInfos.get(symbol);
}

/**
 * Kommt bei einem Symbol sonst fast jede Minute ein Kurs? Dann heißt längere Stille „geschlossen“, auch wenn die Kursquelle „offen“
 * meldet. Der Countdown fragt erst, wenn im Chart keine Kurse mehr kommen. „Nein“ gilt eine Stunde, „ja“ nur für diese Pause.
 */
const rhythms = new Map(); // symbol -> { last: Zeit des letzten Kurses, at, dense: true / false / undefined (noch unbekannt) }
function dense(symbol, q) {
  const last = lastPriceAt(q), hit = rhythms.get(symbol);
  if (hit && (hit.last === last || (hit.dense === false && Date.now() - hit.at < 3600_000))) return hit.dense;
  const e = { last, at: Date.now(), dense: hit?.dense };
  rhythms.set(symbol, e);
  fetch(`/api/candles?symbol=${encodeURIComponent(symbol)}&tf=1&count=50`)
    .then(async (r) => { e.dense = r.ok ? isDense(await r.json()) : false; }) // keine Minutenkerzen: selten
    .catch(() => setTimeout(() => rhythms.delete(symbol), 60_000)); // kein Netz: später noch einmal
  return e.dense;
}

/** Welche Sitzung für dieses Symbol geladen wird (die gewünschte, wenn es sie gibt). */
async function sessionFor(symbol) {
  if (state.session === 'regular') return 'regular';
  const info = await symbolInfo(symbol);
  return info?.sessions.includes(state.session) ? state.session : 'regular';
}

const candleUrl = (symbol, tf, count, session) =>
  `/api/candles?symbol=${encodeURIComponent(symbol)}&tf=${encodeURIComponent(tf)}&count=${count}${session !== 'regular' ? '&session=' + session : ''}${symSettings.adjustDiv ? '&adjust=dividends' : ''}`;

// ==================================================================== Symbol-Einstellungen (Kerzen, Daten, Zeitzone)
const SYM_DEFAULTS = {
  prevClose: false, body: true, borders: true, wick: true,
  bodyUp: '', bodyDown: '', borderUp: '', borderDown: '', wickUp: '', wickDown: '', // leer = Theme-Farben
  preColor: '#ff9800', postColor: '#2962ff', bgOpacity: 10,
  adjustDiv: false, precision: 'default', timezone: 'local', countdown: true,
};
let symSettings = { ...SYM_DEFAULTS, ...store.get('symbolSettings', {}) };
const hexA = (hex, pct) => {
  const m = /^#?([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(hex || '');
  if (!m) return null;
  const n = parseInt(m[1], 16);
  const own = m[2] ? parseInt(m[2], 16) / 255 : 1; // Deckkraft aus der Palette × Deckkraft-Feld
  return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${(own * Math.max(0, Math.min(100, pct))) / 100})`;
};
/** "0930-1600" (ggf. mit Wochentagen) -> [570, 960] Minuten */
function parseSession(str) {
  const m = /(\d{2})(\d{2})-(\d{2})(\d{2})/.exec(str || '');
  if (!m) return null;
  const a = +m[1] * 60 + +m[2], b = +m[3] * 60 + +m[4];
  return b > a ? [a, b] : null;
}
async function applySessionInfo(symbol) {
  const info = await symbolInfo(symbol);
  if (symbol !== state.symbol) return;
  view.exchangeTz = info?.timezone || null;
  view.sessionTimes = info?.timezone && info.times ? { ...info, symbol, tz: info.timezone } : { symbol }; // für den Countdown
  if (info) watchlist.setInfo(symbol, info);
  const regular = parseSession(info?.times?.regular);
  view.setSessionBackground(regular && info.timezone ? {
    regular, early: info.early, tz: info.timezone, pre: hexA(symSettings.preColor, symSettings.bgOpacity), post: hexA(symSettings.postColor, symSettings.bgOpacity),
  } : null);
  if (symSettings.timezone === 'exchange') view.setSymbolSettings(symSettings);
  shortDayHint();
}

/**
 * Verkürzter Börsentag (z. B. Heiligabend, US-Börsen nur bis 13:00 New York): nach dem frühen Schluss einmal am Tag sagen,
 * warum überall schon „nachbörslich“ steht. Wartet, bis das Meldungsfeld frei und der Chart zu sehen ist.
 */
let hintTimer = 0;
function shortDayHint() {
  clearTimeout(hintTimer);
  const st = view.sessionTimes, now = Date.now() / 1000;
  const e = st?.symbol === state.symbol && st.early?.find(([from, to]) => now >= from && now < to);
  const phase = watchlist.quotes[state.symbol]?.current_session;
  if (!e || !phase || phase === 'market') return;
  const today = new Date().toDateString();
  try { if (localStorage.getItem('fv.shortDay') === today) return; } catch { return; }
  const covered = phoneMq.matches && document.querySelector('.mtabs button.active')?.dataset.tab !== 'chart';
  if ($('message').textContent || document.hidden || covered) {
    hintTimer = setTimeout(shortDayHint, 1500);
    return;
  }
  try { localStorage.setItem('fv.shortDay', today); } catch { /* voll */ }
  const a = new Date(e[0] * 1000).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
  const note = t('Heute ist ein kurzer Börsentag: Die Börse hat schon um {a} Uhr geschlossen.', { a });
  setMessage(note);
  setTimeout(() => { if ($('message').textContent === note) setMessage(''); }, 12_000);
}

const area = document.querySelector('.chart-area');
const view = new ChartView($('chart'), $('legends'));
// Eigener Hintergrund (Foto/Video) hinter dem Chart
const wallpaper = new ChartWallpaper(area, view);
// Countdown bis Kerzenschluss an der Preisachse
new CandleCountdown(view, { quoteOf: () => watchlist.quotes[view.symbol], replayActive: () => replay.active, dense });
const drawings = new Drawings(view, area);
initDone(area, drawings); // „Fertig“ für Pinsel und Linienzüge
setTimeout(cleanImages, 30_000); // Bilder gelöschter Zeichnungen
// Trennlinien zwischen angehängter Historie größerer Zeiteinheiten
const tfJoins = new TfJoinMarker(view);
view.chart.panes()[0].attachPrimitive(tfJoins);
// Marker unten im Chart: E (Earnings), D (Dividende), Blitz (News)
const chartEvents = new ChartEvents(view, area);

// Options-Levels (Call/Put Wall, Max Pain, Profil nach Strike) als Zeichnungs-Objekte: Werkzeuggruppe
// „Options“ links. Darstellung und Daten in optlevels.js, Auswahl/Einstellungen/Löschen wie bei Zeichnungen.
const optLevels = new OptionLevels(view, () => drawings.changed());
drawings.custom = optLevels;
Object.assign(TOOLS, OPT_TOOLS); // Name/Symbol für Werkzeugleiste, Auswahl-Leiste und Einstellungen
const watchlist = new Watchlist({
  list: $('watchlist'), details: $('details'), foot: $('wlFoot'), cols: $('wlCols'),
  name: $('wlName'), title: $('wlTitle'), rename: $('wlRename'), add: $('wlAdd'), wide: $('wlWide'), more: $('wlMore'),
});
const live = new Live();
// „Offen“ gilt nur, solange Kurse kommen (Watchlist.#setPhase)
watchlist.symbolInfo = symbolInfo;
watchlist.isDense = (s, q) => rhythms.get(s)?.dense === true && rhythms.get(s).last === lastPriceAt(q);
setInterval(() => { if (!document.hidden) watchlist.checkQuiet(live.steadyQuotes); }, 3000);
const elliott = new Elliott(view, drawings);
elliott.adjustDiv = () => !!symSettings.adjustDiv; // gleiche Kurse wie der Chart (Dividenden-Bereinigung)
// Kurse überlagern (andere Symbole / andere Zeiteinheiten)
const compare = new Compare(view, {
  candleUrl: (symbol, tf, count, session) => candleUrl(symbol, tf, count, session),
  maxBars: () => MAX_BARS,
  state,
  area,
  onSymbols: () => updateQuoteSubscription(),
});

// ==================================================================== Theme
function setTheme(mode) {
  if (mode) document.documentElement.dataset.theme = mode;
  else delete document.documentElement.dataset.theme;
  view.applyTheme();
  view.setSymbolSettings(symSettings);
  drawings.changed();
}
setTheme(store.get('theme', null));
wallpaper.init(); // gespeichertes Foto/Video laden
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => setTheme(store.get('theme', null)));
$('themeBtn').addEventListener('click', () => {
  const dark = css('--bg') !== '#ffffff';
  const next = dark ? 'light' : 'dark';
  store.set('theme', next);
  setTheme(next);
});
// Design Apple / Klassisch (PC und iPad, js/design.js): die Farben des Charts kommen aus dem CSS, also neu lesen
const designTitle = () => { $('designBtn').title = viewLabel(); };
designTitle();
$('designBtn').addEventListener('click', () => window.bxDesign?.toggleView()); // PC-Ansicht <-> iPad-Ansicht
addEventListener('bx:design', () => { designTitle(); setTheme(store.get('theme', null)); });

// ==================================================================== Daten laden
function setMessage(text) {
  $('message').hidden = !text;
  $('message').textContent = text || '';
}

/**
 * Symbol und Zeitrahmen laden. wanted: ursprünglich gewählter Zeitrahmen, wenn das Symbol ihn nicht hat und
 * stattdessen ein größerer geladen wird (z. B. Wirtschaftsdaten wie CPI gibt es nur ab 1 Tag) – dann kurzer Hinweis.
 */
async function load(symbol = state.symbol, tf = state.tf, wanted = null) {
  const id = ++state.loadId;
  state.symbol = symbol;
  state.tf = tf;
  state.ext = null;
  state.extDismissed = false;
  tfJoins.set([]);
  store.set('symbol', symbol);
  store.set('tf', tf);
  renderTimeframes();
  updateSymbolName();
  drawings.setTool('cursor');
  elliott.clear();
  multi?.mainChanged(symbol);
  chartEvents.setSymbol(symbol);
  optLevels.setSymbol(symbol); // vor drawings.load: Options-Objekte des neuen Symbols nicht mit alten Daten zeichnen
  drawings.load(symbol);
  watchlist.setActive(symbol);
  updateQuoteSubscription();
  setMessage(t('Lade {s} …', { s: symbol }));
  try {
    // Bar-Replay läuft: so weit zurück laden, dass der Zeitpunkt des Replays dabei ist
    const back = replay.active && replay.cutTime ? Math.ceil((Date.now() / 1000 - replay.cutTime) / (TF_SECONDS[tf] || 86400)) + COUNT : 0;
    const count = Math.max(COUNT, elliott.enabled ? wantBars(elliott.opts.bars) : 0, Math.min(back, MAX_BARS));
    const session = await sessionFor(symbol);
    if (id !== state.loadId) return;
    const res = await fetch(candleUrl(symbol, tf, count, session));
    const data = await res.json();
    if (id !== state.loadId) return;
    if (!res.ok) throw Object.assign(new Error(data.error || res.statusText), { code: data.code });
    if (!data.length) throw new Error(t('Keine Daten'));
    state.requested = count;
    state.received = data.length;
    state.archived = Number(res.headers.get('X-FV-Archive')) || 0; // davon aus dem eigenen Archiv (TradingView ergänzt nur den Live-Rand)
    state.active = session;
    if (replay.active) {
      view.symbol = symbol;
      view.tf = tf;
      view.session = session;
      replay.attach(data);
    } else view.setData(symbol, tf, data, session);
    updateBarsCount();
    if (wanted) {
      const note = t('{s} gibt es nicht in {tf} – {to} wird angezeigt', { s: symbol.split(':').pop(), tf: tfLabel(wanted), to: tfLabel(tf) });
      setMessage(note);
      setTimeout(() => id === state.loadId && $('message').textContent === note && setMessage(''), 6000);
    } else setMessage('');
    live.subscribeBars(symbol, tf, session, symSettings.adjustDiv ? 'dividends' : '');
    extPrice.update(); // zweite Preismarke für das neue Symbol / die neue Handelszeit
    applySessionInfo(symbol); // Handelszeiten: Hintergrund vor-/nachbörslich, Börsen-Zeitzone
    // Nur die Startmenge (z. B. 1.500) geliefert -> es gibt wohl mehr. Tag, Woche, Monat: gleich alle laden (wenige).
    // Minuten, Stunden, Sekunden: erst beim Scrollen, stückweise (olderbars.js) – zehntausende auf einmal machen den Chart zäh
    if (INTRADAY.has(tf)) olderBars.check();
    else if (data.length >= count && count < MAX_BARS) loadAllBars();
    updateTitle();
    elliott.run();
  } catch (e) {
    if (id !== state.loadId) return;
    // Zeitrahmen gibt es für das Symbol nicht (z. B. CPI in 1 Stunde): nächstgrößeren nehmen (wie TradingView)
    const bigger = e.code === 'UNSUPPORTED_TF' && biggerTf(tf);
    if (bigger) return load(symbol, bigger, wanted || tf);
    // Futures-Stamm wie COMEX:GC (z. B. aus älteren Listen): fortlaufenden Kontrakt COMEX:GC1! versuchen
    if (/invalid symbol/i.test(e.message) && !symbol.includes('!')) {
      const cont = symbol + '1!';
      try {
        const r = await fetch(candleUrl(cont, tf, 10, 'regular'));
        if (r.ok && id === state.loadId) {
          watchlist.replace(symbol, cont);
          return load(cont, tf);
        }
      } catch {}
    }
    state.retry = serverGone(e) ? id : 0; // Server gerade weg: neu laden, sobald er wieder da ist (live.on('open'))
    // Live-Kerzen des vorherigen Symbols abbestellen – sonst liefen sie in den leeren Chart (und ins Paper-Trading)
    live.unsubscribeBars();
    view.symbol = symbol;
    view.tf = tf;
    view.clear();
    updateBarsCount();
    setMessage(t('Fehler beim Laden von {s}: {e}', { s: symbol, e: t(e.message) }));
  }
}

var paper; // gesetzt unter „Bar-Replay + Paper-Trading“ (hier schon beim ersten Abo gebraucht)
var paperSyms;
function updateQuoteSubscription() {
  // Symbole mit offener Position oder Order immer mit abonnieren, sonst lösten Take-Profit und Stop-Loss nur aus,
  // solange das Symbol im Chart oder in der gewählten Watchlist ist (im Replay: die des Live-Kontos behalten)
  if (paper?.mode === 'live') paperSyms = [...paper.acc.positions, ...paper.acc.orders].map((x) => x.symbol);
  // das Wichtige zuerst: der Server nimmt höchstens 250 Symbole, von einer sehr langen Watchlist fällt dann das Ende weg
  live.subscribeQuotes([...new Set([state.symbol, ...(paperSyms || []), ...compare.symbols(), ...(multi?.symbols() || []), ...watchlist.symbols])]);
}

function updateSymbolName() {
  const q = watchlist.quotes[state.symbol];
  $('symbolName').textContent = state.symbol.split(':').pop();
  $('symbolBtn').title = (q?.description ? q.description + ' – ' : '') + state.symbol + ' (Symbol suchen)';
}

function updateTitle() {
  const last = view.bars.at(-1);
  if (last) document.title = `${state.symbol.split(':').pop()} ${last.close.toLocaleString(locale)} – bxai.one`;
}

// ==================================================================== Live
live.on('bars', (bars) => {
  view.noteLive(bars);
  if (replay.active) return replay.feedLive(bars); // im Replay nur merken
  const before = view.bars.length;
  // Erste Live-Kerze neuer als die eigene letzte: dazwischen fehlt etwas (z. B. kurzer Abbruch zwischen
  // Server und TradingView, den der Browser nicht bemerkt) -> nachladen
  const last = view.bars.at(-1);
  const gap = !!last && bars.length > 0 && bars[0].time > last.time;
  // Paper-Trading: erst die verpassten Kerzen nachprüfen, dann den neuen Kurs (sonst löst SL/TP zum
  // aktuellen Kurs aus statt am eigenen Preis)
  if (gap) trading.hold();
  view.updateBars(bars);
  if (view.bars.length !== before) updateBarsCount();
  updateTitle();
  trading.liveBar(view.bars.at(-1));
  if (gap) {
    resyncChart();
    trading.catchUp(last.time * 1000);
  }
});
// Tab war im Hintergrund / Verbindung weg: Live liefert nur die letzten Kerzen. Verpasste Kerzen per
// REST holen und einarbeiten – sonst entsteht eine Lücke und die damals laufende Kerze bliebe halbfertig.
let resyncBusy = false, resyncAgain = false, resyncAt = 0;
async function resyncChart() {
  // Mehrere Anlässe für dieselbe Pause (Lücke erkannt, Aufwachen, Neuverbindung) kommen kurz hintereinander:
  // ein Abruf, der eben erst begonnen hat, deckt sie mit ab
  if (Date.now() - resyncAt < 2000) return;
  if (resyncBusy) return void (resyncAgain = true); // läuft schon länger: danach noch einmal
  if (replay.active || !view.bars.length) return;
  const { symbol, tf } = state, id = state.loadId, session = state.active;
  if (view.symbol !== symbol || view.tf !== tf) return;
  resyncBusy = true;
  resyncAt = Date.now();
  try {
    const last = view.bars.at(-1);
    const step = TF_SECONDS[tf] || 86400;
    const missed = Math.ceil((Date.now() / 1000 - last.time) / step);
    const count = Math.min(Math.max(missed + 10, 20), MAX_BARS);
    const t0 = Date.now();
    const res = await fetch(candleUrl(symbol, tf, count, session));
    const snap = snapOf(res, t0, tf);
    const data = await res.json();
    if (id !== state.loadId || replay.active || !res.ok || !Array.isArray(data) || !data.length) return;
    // Lücke selbst damit nicht geschlossen (sehr lange weg): ganz neu laden
    if (data[0].time > last.time) return load(symbol, tf);
    // Kerzen, die nach dem Stand des Abrufs noch live kamen, behält mergeRecent (Server-Zwischenspeicher)
    const added = view.mergeRecent(data, snap);
    if (added) {
      state.received = (state.received || 0) + added;
      updateBarsCount();
    }
    updateTitle();
    trading.liveBar(view.bars.at(-1));
  } catch {
    // nächster Anlass versucht es erneut
  } finally {
    resyncBusy = false;
    if (resyncAgain) {
      resyncAgain = false;
      resyncChart();
    }
  }
}
// Der Chart ließ sich nicht laden, weil der Server weg war (Neustart, Funkloch, Start ohne Netz): jetzt nachholen
live.on('open', () => { if (state.retry === state.loadId) load(); });
// Pause erkannt: Live-Kurse für Paper-Trading zurückhalten, bis die verpassten Kerzen nachgeprüft sind
live.on('gap', () => trading.hold());
live.on('resync', (since) => {
  resyncChart();
  trading.catchUp(since); // Paper-Trading: verpasste Kurse für Orders, Stop-Loss, Take-Profit prüfen
});
// Zweite Preismarke: Kurs vor-/nachbörslich oder im Nachthandel, wenn der Chart diese Handelszeit nicht zeigt
const extPrice = initExtPrice({ view, symbol: () => state.symbol, session: () => state.active, quoteOf: (s) => watchlist.quotes[s], settings: () => symSettings });
live.on('quote', (symbol, data) => {
  watchlist.quote(symbol, data);
  if ('rtc' in data || 'current_session' in data || 'rchp' in data || 'lp' in data) {
    if (symbol === state.symbol) {
      extPrice.update();
      if ('current_session' in data) shortDayHint();
    }
    multi?.quote(symbol); // weitere Chartfenster (iPad, PC)
  }
  if (data.lp != null) alertQuote(symbol, data.lp);
  if (data.lp != null) trading.quote(symbol, data.lp);
  if (data.rtc != null && /^(pre|post)_market$/.test(watchlist.quotes[symbol]?.current_session)) trading.quote(symbol, data.rtc, true);
  if (data.lp != null) compare.quote(symbol, data.lp);
  if (symbol === state.symbol && data.description) updateSymbolName();
});
live.on('status', (kind, text) => {
  $('conn').className = 'conn ' + (kind === 'live' ? 'live' : kind === 'error' ? 'error' : '');
  $('conn').title = (kind === 'live' ? t('Live') : text ? t(text) : t('Verbinde …')) + (acctInfo ? '\n' + acctInfo : '');
});
const elliottSoon = debounce(() => elliott.run(), 700);
view.on('barAdded', () => {
  drawings.changed();
  if (replay.playing) elliottSoon(); // beim Abspielen gebündelt
  else elliott.run(); // neue Kerze: Analyse aktualisieren
});
live.connect();

// ==================================================================== Bar-Replay + Paper-Trading
const replay = new Replay(view);
view.replay = replay; // Indikatoren, die nur den heutigen Stand kennen, pausieren im Replay
paper = new Paper();
const trading = initTrading({
  view,
  replay,
  paper,
  drawings,
  symbol: () => state.symbol,
  session: () => state.active,
  quote: (sym) => watchlist.quotes[sym]?.lp ?? null,
  quoteData: (sym) => watchlist.quotes[sym],
  load: (sym) => load(sym, state.tf),
  message: (text) => { setMessage(text); setTimeout(() => { if ($('message').textContent === text) setMessage(''); }, 4000); },
});
replay.on('state', updateBarsCount);
paper.on('change', updateQuoteSubscription);
updateQuoteSubscription();
// Replay beendet: Live-Kerzen wurden währenddessen nur gesammelt – Lücken (Tab im Hintergrund …) schließen
replay.on('exit', () => resyncChart());

// ==================================================================== Märkte: Screener, Heatmap, Research, Kalender
const hub = initHub({
  load: (sym) => load(sym, state.tf),
  symbol: () => state.symbol,
  addToWatchlist: (sym) => watchlist.add(sym),
  watchSymbols: () => watchlist.symbols,
  live, // Heatmap: eigene Live-Kurse (zweites Abo)
});
// Tipp auf eine Mitteilung zu einem roten Termin (sw.js): Kalender öffnen
onOpenCalendar(() => hub.show('calendar'));

// ==================================================================== Kursalarme (alerts.js; geprüft auf dem Server)
const openSymbolFromOutside = (sym) => {
  if (hub.isOpen()) hub.close();
  if (sym !== state.symbol) load(sym, state.tf);
};
initAlerts({ view, symbol: () => state.symbol, open: openSymbolFromOutside, button: $('alertBtn') });
// Tipp auf eine Alarm-Mitteilung, während die App offen ist (sw.js): Symbol des Alarms zeigen
navigator.serviceWorker?.addEventListener('message', (e) => {
  if (e.data?.type !== 'bx:open-symbol') return;
  const s = String(e.data.symbol || '').trim().toUpperCase();
  if (/^[A-Z0-9_.!:\-/&]{1,64}$/.test(s)) openSymbolFromOutside(s);
});
// Linie mit Alarm verschoben: Alarm folgt; Linie gelöscht: Alarm weg
drawings.on('saved', () => syncDrawings(drawings.symbol, drawings.items));

// ==================================================================== Multi-Chart-Layout
// Hauptchart + weitere Chart-Fenster (eigenes Symbol/Zeitrahmen, Live-Daten), siehe multichart.js
const layoutMenu = document.createElement('div');
layoutMenu.className = 'menu';
layoutMenu.hidden = true;
document.body.append(layoutMenu);
var multi = new MultiChart({
  grid: $('chartGrid'),
  mainView: view,
  mainSymbol: () => state.symbol,
  candleUrl,
  timeframes: TIMEFRAMES,
  menu: layoutMenu,
  pickSymbol: (cb) => { search.onPick = cb; openSearch('pick'); },
  toMain: (cfg) => load(cfg.link ? state.symbol : cfg.symbol, cfg.tf),
  quoteOf: (s) => watchlist.quotes[s],
  symbolInfo,
  dense,
  settings: () => symSettings,
  onSymbols: () => updateQuoteSubscription(),
  onLayout: () => { $('layoutBtn').innerHTML = LAYOUTS[multi.layout].icon; },
});
$('layoutBtn').addEventListener('click', (e) => {
  e.stopPropagation();
  openMenu(layoutMenu, $('layoutBtn'), LAYOUT_ORDER.map((id) => ({ id, icon: LAYOUTS[id].icon, label: t(LAYOUTS[id].label), active: id === multi.layout })), (it) => multi.setLayout(it.id));
});
multi.apply();

// ==================================================================== Zeitrahmen
// Ein Knopf mit dem aktuellen Zeitrahmen; Klick öffnet ein Menü mit aufklappbaren Gruppen
// (Sekunden, Minuten, Stunden, Tage) und „Eigenes Intervall hinzufügen …“.
const TF_MENU_GROUPS = [
  { id: 'S', label: 'Sekunden', tfs: ['1S', '5S', '10S', '15S', '30S'] },
  { id: 'm', label: 'Minuten', tfs: ['1', '3', '5', '15', '30', '45'] },
  { id: 'h', label: 'Stunden', tfs: ['60', '120', '180', '240'] },
  { id: 'D', label: 'Tage', tfs: ['D', 'W', 'M'] },
];
/** Gruppe eines Zeitrahmens: Sekunden, Minuten (< 1 h oder kein ganzes Vielfaches), Stunden, Tage/Wochen/Monate. */
const tfGroupOf = (tf) => {
  const p = parseTf(tf);
  if (!p) return null;
  if (p.unit === 'S') return 'S';
  if (p.unit === 'm') return p.n >= 60 && p.n % 60 === 0 ? 'h' : 'm';
  return 'D';
};
// Sekunden-Kerzen nur anbieten, wenn das TradingView-Konto sie liefert (/api/account → seconds)
let secondsOk = true;
const customTfs = () => store.get('customTfs', []).filter((x) => parseTf(x) && (secondsOk || parseTf(x).unit !== 'S'));
const tfMenu = document.createElement('div');
tfMenu.className = 'menu tf-menu';
tfMenu.hidden = true;
document.body.append(tfMenu);
const CHEV = '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const PLUS = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M12 5v14M5 12h14" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';

function renderTfMenu(anchor) {
  const custom = customTfs();
  // aufgeklappt: gespeicherter Zustand, die Gruppe des aktuellen Zeitrahmens immer
  const open = { m: true, h: true, D: true, ...store.get('tfGroupsOpen', {}), [tfGroupOf(state.tf)]: true };
  // Kopf (nur Handy sichtbar): Titel und Schließen
  let html = `<div class="tf-head"><span>${escapeHtml(t('Intervall'))}</span><button type="button" class="tf-x" data-close title="${escapeHtml(t('Schließen'))}">✕</button></div>` +
    `<button type="button" class="tf-add" data-add>${PLUS}<span>${escapeHtml(t('Eigenes Intervall hinzufügen …'))}</span></button>` +
    `<form class="tf-add-form" hidden><input type="number" name="n" min="1" max="1440" step="1" value="2" aria-label="${escapeHtml(t('Anzahl'))}">` +
    `<select name="u">${[['S', 'Sekunden'], ['m', 'Minuten'], ['h', 'Stunden'], ['D', 'Tage'], ['W', 'Wochen'], ['M', 'Monate']].filter(([v]) => secondsOk || v !== 'S')
      .map(([v, l]) => `<option value="${v}"${v === 'm' ? ' selected' : ''}>${escapeHtml(t(l))}</option>`).join('')}</select>` +
    `<button type="submit" class="btn small primary">${escapeHtml(t('Hinzufügen'))}</button><div class="tf-add-err"></div></form>`;
  for (const g of TF_MENU_GROUPS) {
    if (g.id === 'S' && !secondsOk) continue;
    const own = custom.filter((x) => tfGroupOf(x) === g.id && !g.tfs.includes(x));
    const list = [...g.tfs, ...own].sort((a, b) => TF_SECONDS[a] - TF_SECONDS[b]);
    const isOpen = !!open[g.id];
    html += `<div class="tf-grp${isOpen ? ' open' : ''}"><button type="button" class="tf-grp-head" data-grp="${g.id}">` +
      `<span>${escapeHtml(t(g.label))}</span>${CHEV}</button><div class="tf-grp-items">` +
      list.map((tf) => `<div class="tf-item${tf === state.tf ? ' active' : ''}"><button type="button" data-tf="${escapeHtml(tf)}">${escapeHtml(tfLabel(tf))}</button>` +
        (own.includes(tf) ? `<button type="button" class="tf-del" data-del="${escapeHtml(tf)}" title="${escapeHtml(t('Entfernen'))}">✕</button>` : '') + '</div>').join('') +
      (g.id === 'S' ? `<div class="tf-note">${escapeHtml(t('Sekunden-Kerzen liefert TradingView nur mit passendem Abo.'))}</div>` : '') +
      '</div></div>';
  }
  tfMenu.innerHTML = html;
  const form = tfMenu.querySelector('.tf-add-form');
  form.onsubmit = (e) => {
    e.preventDefault();
    const n = Math.round(Number(form.elements.n.value));
    const u = form.elements.u.value;
    const tf = normTf(u === 'h' ? String(n * 60) : u === 'm' ? String(n) : n + u);
    if (!n || !tf) {
      form.querySelector('.tf-add-err').textContent = t('Ungültiges Intervall (Minuten bis 1440, Stunden bis 24, Tage bis 365, Wochen bis 52, Monate bis 12).');
      return;
    }
    const all = TF_MENU_GROUPS.flatMap((g) => g.tfs);
    if (!all.includes(tf) && !customTfs().includes(tf)) store.set('customTfs', [...customTfs(), tf]);
    closeTfMenu();
    if (tf !== state.tf) load(state.symbol, tf);
  };
  if (anchor) placeTfMenu(anchor);
}
function placeTfMenu(anchor) {
  const r = anchor.getBoundingClientRect();
  tfMenu.style.left = Math.max(4, Math.min(r.left, innerWidth - tfMenu.offsetWidth - 4)) + 'px';
  tfMenu.style.top = r.bottom + 4 + 'px';
  tfMenu.style.maxHeight = Math.max(160, innerHeight - r.bottom - 12) + 'px';
}
function closeTfMenu() {
  tfMenu.hidden = true;
}
tfMenu.addEventListener('click', (e) => {
  const el = e.target.closest('button');
  if (!el) return;
  if (el.dataset.close !== undefined) return closeTfMenu();
  if (el.dataset.tf) {
    closeTfMenu();
    if (el.dataset.tf !== state.tf) load(state.symbol, el.dataset.tf);
  } else if (el.dataset.grp) {
    const grp = el.closest('.tf-grp');
    const on = grp.classList.toggle('open');
    store.set('tfGroupsOpen', { ...store.get('tfGroupsOpen', {}), [el.dataset.grp]: on });
  } else if (el.dataset.del) {
    store.set('customTfs', customTfs().filter((x) => x !== el.dataset.del));
    renderTfMenu();
  } else if (el.dataset.add !== undefined) {
    const form = tfMenu.querySelector('.tf-add-form');
    form.hidden = !form.hidden;
    if (!form.hidden) form.elements.n.focus();
  }
});
document.addEventListener('pointerdown', (e) => {
  if (!tfMenu.hidden && !tfMenu.contains(e.target) && !$('timeframes').contains(e.target)) closeTfMenu();
}, true);
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !tfMenu.hidden) closeTfMenu();
}, true);

function renderTimeframes() {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'tf-btn';
  b.textContent = tfLabel(state.tf || 'D');
  b.title = t('Zeitrahmen {tf}', { tf: tfLabel(state.tf || 'D') });
  b.addEventListener('click', (e) => {
    e.stopPropagation();
    if (!tfMenu.hidden) return closeTfMenu();
    tfMenu.hidden = false;
    renderTfMenu(b);
  });
  $('timeframes').replaceChildren(b);
}

// ==================================================================== Charttyp
const chartType = store.get('chartType', 'candles');
view.setType(chartType);
function renderChartTypeBtn() {
  const ct = CHART_TYPES.find((x) => x.id === view.type);
  $('chartTypeBtn').innerHTML = ct.icon;
  $('chartTypeBtn').title = t('Charttyp') + ': ' + ct.label;
}
renderChartTypeBtn();
$('chartTypeBtn').addEventListener('click', () => {
  openMenu($('chartTypeMenu'), $('chartTypeBtn'), CHART_TYPES.map((ct) => ({ ...ct, active: ct.id === view.type })), (ct) => {
    view.setType(ct.id);
    store.set('chartType', ct.id);
    renderChartTypeBtn();
    drawings.changed();
  });
});

// ==================================================================== Indikatoren
const loadIndicators = () => { for (const saved of store.get('indicators', [{ type: 'VOL' }]) || []) view.indicators.add(saved.type, saved); };
loadIndicators();
let indsFromStore = false; // gerade aus dem Konto übernommen (Claude): nicht noch einmal speichern
view.on('indicators', () => { if (!indsFromStore) store.set('indicators', view.indicators.serialize()); });

// Zuletzt bestätigte Einstellungen je Indikator-Typ: neu hinzugefügte Indikatoren übernehmen sie
const IND_TPL = 'indicatorDefaults';
const indTemplate = (type) => store.get(IND_TPL, {})[type];
function saveIndTemplate(ind) {
  const all = store.get(IND_TPL, {});
  all[ind.type] = structuredClone({ params: ind.params, colors: ind.colors, styles: ind.styles, levels: ind.levels, vis: ind.vis });
  store.set(IND_TPL, all);
}

const indDialog = setupDialog($('indDialog'));
function renderIndList(filter = '') {
  const f = filter.trim().toLowerCase();
  const groups = {};
  for (const [type, def] of Object.entries(DEFS)) {
    if (f && !def.name.toLowerCase().includes(f) && !def.short.toLowerCase().includes(f)) continue;
    (groups[def.group] ||= []).push([type, def]);
  }
  const items = [];
  for (const [g, list] of Object.entries(groups)) {
    const h = document.createElement('li');
    h.className = 'i-group';
    h.textContent = g;
    items.push(h);
    for (const [type, def] of list) {
      const li = document.createElement('li');
      li.innerHTML = `<span>${escapeHtml(def.name)}</span><span class="i-short">${escapeHtml(def.short)}</span>`;
      li.addEventListener('click', () => {
        view.indicators.add(type, indTemplate(type));
        drawings.changed();
        indDialog.close();
      });
      items.push(li);
    }
  }
  if (!items.length) {
    const li = document.createElement('li');
    li.className = 'empty';
    li.textContent = t('Nichts gefunden');
    items.push(li);
  }
  $('indList').replaceChildren(...items);
}
// ==================================================================== Vergleichen / überlagern
const compareMenu = document.createElement('div');
compareMenu.className = 'menu';
compareMenu.hidden = true;
document.body.append(compareMenu);
$('compareBtn').addEventListener('click', (e) => {
  e.stopPropagation();
  const sym = state.symbol.split(':').pop();
  const items = [
    { header: t('Anderes Symbol drüberlegen') },
    { id: 'symbol', label: t('Symbol hinzufügen …') },
    { header: t('{s} in anderer Zeiteinheit', { s: sym }) },
    ...TIMEFRAMES.filter((tf) => tf !== state.tf).map((tf) => ({ id: 'tf:' + tf, label: tfLabel(tf), hint: TF_SECONDS[tf] > TF_SECONDS[state.tf] ? t('größer') : t('kleiner') })),
  ];
  if (compare.items.length) items.push({ header: t('Überlagert: {n}', { n: compare.items.length }) }, { id: 'clear', label: t('Alle Überlagerungen entfernen') });
  openMenu(compareMenu, $('compareBtn'), items, (it) => {
    if (it.id === 'symbol') openSearch('compare');
    else if (it.id === 'clear') compare.clear();
    else if (it.id.startsWith('tf:')) compare.add({ tf: it.id.slice(3) });
  });
});

/** Einstellungen einer Überlagerung (Vorschau sofort, Abbrechen nimmt zurück). */
function openCompareSettings(id) {
  const it = compare.items.find((x) => x.id === id);
  if (!it) return;
  const orig = structuredClone(it);
  const tfOpts = [['', t('Wie Chart')], ...TIMEFRAMES.map((tf) => [tf, tfLabel(tf)])];
  const fields = [
    { key: 'symbol', label: t('Symbol'), type: 'text', value: it.symbol || '' },
    { key: 'tf', label: t('Zeiteinheit'), type: 'select', options: tfOpts, value: it.tf || '' },
    { key: 'style', label: t('Darstellung'), type: 'select', options: COMPARE_STYLES.map(([v, l]) => [v, t(l)]), value: it.style },
    { key: 'scale', label: t('Skala'), type: 'select', options: COMPARE_SCALES.map(([v, l]) => [v, t(l)]), value: it.scale },
    { type: 'heading', label: t('Farben') },
    { type: 'row', label: t('Linie'), fields: [{ key: 'color', type: 'color', value: it.color }, { key: 'width', type: 'width', value: it.width || 2 }] },
    { type: 'row', label: t('Kerzen steigend / fallend'), fields: [{ key: 'upColor', type: 'color', value: it.upColor }, { key: 'downColor', type: 'color', value: it.downColor }] },
  ];
  const toPatch = (v) => ({
    symbol: String(v.symbol || '').trim().toUpperCase() || null,
    tf: v.tf || null, style: v.style, scale: v.scale, color: v.color, width: Number(v.width) || 2, upColor: v.upColor, downColor: v.downColor,
  });
  openTabDialog({
    title: t('Überlagerung'),
    tabs: [{ id: 'cmp', label: t('Einstellungen'), fields }],
    onChange: (v) => {
      const p = toPatch(v);
      delete p.symbol; // Symbol erst mit OK (sonst lädt jeder Tastendruck)
      compare.update(id, p);
    },
    onOk: (v) => compare.update(id, toPatch(v)),
    onCancel: () => compare.update(id, orig),
  });
}

$('indicatorsBtn').addEventListener('click', () => {
  $('indSearch').value = '';
  renderIndList();
  indDialog.open();
  setTimeout(() => $('indSearch').focus());
});
$('indSearch').addEventListener('input', () => renderIndList($('indSearch').value));

// Legenden-Knöpfe (Ein/Aus, Einstellungen, Entfernen; Zahnrad am Symbol: Handelszeiten)
$('legends').addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-act]');
  if (btn?.dataset.act === 'session') return openSymbolSettings();
  const row = e.target.closest('.legend-row.ind');
  if (!btn || !row) return;
  if (row.dataset.ext?.startsWith('cmp-')) {
    const id = Number(row.dataset.ext.slice(4));
    if (btn.dataset.act === 'toggle') compare.toggle(id);
    else if (btn.dataset.act === 'remove') compare.remove(id);
    else if (btn.dataset.act === 'settings') openCompareSettings(id);
    return;
  }
  if (row.dataset.ext === 'elliott') {
    if (btn.dataset.act === 'toggle') elliott.toggleVisible();
    else if (btn.dataset.act === 'remove') elliott.setEnabled(false);
    else if (btn.dataset.act === 'settings') openElliottSettings();
    return;
  }
  const id = Number(row.dataset.id);
  if (btn.dataset.act === 'toggle') view.indicators.toggle(id);
  else if (btn.dataset.act === 'remove') view.indicators.remove(id);
  else if (btn.dataset.act === 'settings') openIndicatorSettings(id);
  drawings.changed();
});

const settingsDialog = setupDialog($('settingsDialog'));
/** Indikator-Einstellungen mit Reitern: Eingaben, Stil (je Linie und Level), Sichtbarkeit. Vorschau sofort. */
function openIndicatorSettings(id, tab) {
  const ind = view.indicators.list.find((i) => i.id === id);
  if (!ind) return;
  const def = DEFS[ind.type];
  const orig = structuredClone({ params: ind.params, colors: ind.colors, styles: ind.styles, levels: ind.levels, vis: ind.vis });
  const inputs = def.params.filter((p) => p.type !== 'color').map((p) => (p.type === 'bool'
    ? { key: 'p_' + p.key, label: p.label, type: 'bool', value: !!ind.params[p.key] }
    : p.options
      ? { key: 'p_' + p.key, label: p.label, type: 'select', options: p.options, value: ind.params[p.key] }
      : { key: 'p_' + p.key, label: p.label, type: 'number', min: p.min, max: p.max, step: p.step ?? 1, value: ind.params[p.key] }));
  const style = [];
  // Farb-Parameter (z. B. Balkenfarben je Signal) im Stil-Reiter
  const colorParams = def.params.filter((p) => p.type === 'color');
  if (colorParams.length) {
    style.push({ type: 'heading', label: t('Farben') });
    for (const p of colorParams) style.push({ key: 'p_' + p.key, label: p.label, type: 'color', value: ind.params[p.key] });
    if (def.lines.length) style.push({ type: 'heading', label: t('Linien') });
  }
  for (const l of def.lines) {
    const st = ind.styles[l.key] || {};
    style.push({ key: 's_' + l.key + '_on', label: l.label, type: 'bool', value: st.visible !== false });
    if (l.kind === 'hist' || l.kind === 'dots') continue; // Farben stehen oben
    style.push({ type: 'row', label: '', fields: [
      { key: 'c_' + l.key, type: 'color', value: ind.colors[l.key] || '#2962ff' },
      { key: 's_' + l.key + '_w', type: 'width', value: st.width ?? l.width ?? 2 },
      { key: 's_' + l.key + '_st', type: 'linestyle', value: st.style || 'solid' },
    ] });
  }
  if (ind.levels.length || def.levels) style.push({ type: 'heading', label: t('Level') }, { key: 'levels', type: 'levels', value: ind.levels });
  const vis = TF_GROUPS.map(([k, l]) => ({ key: 'vis_' + k, label: t(l), type: 'bool', value: ind.vis?.[k] !== false }));
  const apply = (v) => {
    const params = {}, colors = {}, styles = {};
    for (const p of def.params) {
      const x = v['p_' + p.key];
      params[p.key] = p.type === 'bool' ? !!x : p.type === 'color' || p.options ? x : Number(x);
    }
    for (const l of def.lines) {
      if (v['c_' + l.key]) colors[l.key] = v['c_' + l.key];
      styles[l.key] = { visible: v['s_' + l.key + '_on'] !== false };
      if (l.kind !== 'hist' && l.kind !== 'dots') Object.assign(styles[l.key], { width: Number(v['s_' + l.key + '_w']), style: v['s_' + l.key + '_st'] });
    }
    view.indicators.configure(id, params, colors, {
      styles,
      levels: v.levels || ind.levels,
      vis: Object.fromEntries(TF_GROUPS.map(([k]) => [k, v['vis_' + k] !== false])),
    });
    drawings.changed();
  };
  openTabDialog({
    title: def.name,
    tab,
    tabs: [
      { id: 'inputs', label: t('Eingaben'), fields: inputs },
      { id: 'style', label: t('Stil'), fields: style },
      { id: 'vis', label: t('Sichtbarkeit'), fields: vis },
    ],
    onChange: (v) => {
      // nur gültige Zahlen übernehmen (während des Tippens kann ein Feld leer sein)
      if (def.params.some((p) => !p.options && !p.type && !Number.isFinite(Number(v['p_' + p.key])))) return;
      apply(v);
    },
    onOk: (v) => {
      apply(v);
      // gespeichert über das Ereignis „indicators“; zusätzlich als Vorlage für neue Indikatoren dieses Typs
      const now = view.indicators.list.find((i) => i.id === id);
      if (now) saveIndTemplate(now);
    },
    onCancel: () => {
      view.indicators.configure(id, orig.params, orig.colors, orig);
      drawings.changed();
    },
    templates: [{ id: 'reset', label: t('Werkseinstellungen') }],
    onTemplate: (tid) => {
      if (tid !== 'reset') return;
      const d = view.indicators.defaults(ind.type);
      view.indicators.configure(id, d.params, d.colors, { styles: {}, levels: (def.levels || []).map((x) => ({ v: x, color: '#888888', on: true })), vis: {} });
      drawings.changed();
      openIndicatorSettings(id);
    },
  });
}

// Zahnrad am Symbolnamen: normal / vor- und nachbörslich / nur vor- / nur nachbörslich / 24 Std.
const sessionMenu = document.createElement('div');
sessionMenu.className = 'menu session-menu';
sessionMenu.hidden = true;
document.body.append(sessionMenu);

const fmtRange = (r) => (r && /^\d{4}-\d{4}$/.test(r) ? `${r.slice(0, 2)}:${r.slice(2, 4)}–${r.slice(5, 7)}:${r.slice(7, 9)}` : '');

/** Einstellungsdialog „Symbol“: Kerzenfarben, Handelszeit, Hintergrund, Dividenden, Genauigkeit, Zeitzone. */
$('chartSettingsBtn').addEventListener('click', () => openSymbolSettings());

// Gitternetz auf allen Charts (Haupt- und Mehrfach-Charts); Änderung von einem anderen Gerät übernehmen
const applyGridAll = (g) => { view.applyGrid(g); multi?.subs?.forEach((s) => s.view.applyGrid(g)); };
addEventListener('fv-store', (e) => { if (e.detail?.key === 'chartGrid') applyGridAll(); });

async function openSymbolSettings(tab) {
  const symbol = state.symbol;
  const info = await symbolInfo(symbol);
  if (symbol !== state.symbol) return;
  const orig = { ...symSettings };
  const grid = gridSettings();
  // Farbe gleich der Theme-Farbe nicht festschreiben (Hell/Dunkel wechselt sonst nicht mit)
  const toGrid = (v) => {
    const out = {};
    for (const k of Object.keys(GRID_DEFAULTS)) out[k] = v[k] ?? grid[k];
    for (const k of ['gridVertColor', 'gridHorzColor']) if (String(out[k]).toLowerCase() === String(view.theme.grid).toLowerCase()) out[k] = '';
    return out;
  };
  const c = view.candleColors(); // aktuelle (auch Theme-)Farben als Startwerte
  const has = (id) => !info || info.sessions.includes(id);
  const zoneLabel = (z) => {
    try {
      const off = new Intl.DateTimeFormat('en-US', { timeZone: z, timeZoneName: 'shortOffset' }).formatToParts(new Date()).find((p) => p.type === 'timeZoneName')?.value || '';
      return `(${off.replace('GMT', 'UTC')}) ${z.split('/').pop().replace(/_/g, ' ')}`;
    } catch { return z; }
  };
  let zones = [];
  try { zones = Intl.supportedValuesOf('timeZone'); } catch { /* alter Browser */ }
  const exch = info?.timezone;
  const tzOptions = [
    ['local', t('Browser ({z})', { z: zoneLabel(Intl.DateTimeFormat().resolvedOptions().timeZone) })],
    ['exchange', t('Börse ({z})', { z: exch ? zoneLabel(exch) : '–' })],
    ['UTC', 'UTC'],
    ...zones.filter((z) => z !== 'UTC').map((z) => [z, zoneLabel(z) + (z.includes('/') ? ' · ' + z.split('/')[0] : '')]),
  ];
  const row = (label, k, colors) => ({ type: 'row', label: t(label), fields: [{ key: k, type: 'bool', value: symSettings[k] !== false }, ...colors] });
  const fields = [
    { type: 'heading', label: t('Kerzen') },
    { key: 'prevClose', label: t('Farbe nach vorherigem Schlusskurs'), type: 'bool', value: symSettings.prevClose },
    row('Körper', 'body', [{ key: 'bodyUp', type: 'color', value: symSettings.bodyUp || c.bodyUp }, { key: 'bodyDown', type: 'color', value: symSettings.bodyDown || c.bodyDown }]),
    row('Rahmen', 'borders', [{ key: 'borderUp', type: 'color', value: symSettings.borderUp || c.borderUp }, { key: 'borderDown', type: 'color', value: symSettings.borderDown || c.borderDown }]),
    row('Docht', 'wick', [{ key: 'wickUp', type: 'color', value: symSettings.wickUp || c.wickUp }, { key: 'wickDown', type: 'color', value: symSettings.wickDown || c.wickDown }]),
    { type: 'heading', label: t('Daten') },
    { key: 'session', label: t('Handelszeit'), type: 'select', value: state.session, options: SESSION_OPTS.filter((o) => has(o.id) || o.id === state.session).map((o) => [o.id, o.label]) },
    { type: 'row', label: t('Hintergrund vor-/nachbörslich'), fields: [{ key: 'preColor', type: 'color', value: symSettings.preColor }, { key: 'postColor', type: 'color', value: symSettings.postColor }] },
    { key: 'bgOpacity', label: t('Deckkraft Hintergrund (%)'), type: 'number', min: 0, max: 100, step: 5, value: symSettings.bgOpacity },
    { key: 'adjustDiv', label: t('Kurse um Dividenden bereinigen'), type: 'bool', value: symSettings.adjustDiv },
    { key: 'precision', label: t('Genauigkeit'), type: 'select', value: String(symSettings.precision), options: [['default', t('Standard')], ...[0, 1, 2, 3, 4, 5, 6, 7, 8].map((n) => [String(n), n ? '0.' + '0'.repeat(n - 1) + '1' : '1'])] },
    { key: 'timezone', label: t('Zeitzone'), type: 'select', value: symSettings.timezone, options: tzOptions },
    // Gitternetz (gilt für alle Symbole, eigener Speicher chartGrid)
    { type: 'heading', label: t('Gitternetz') },
    { type: 'row', label: t('Senkrechte Linien'), fields: [{ key: 'gridVert', type: 'bool', value: grid.gridVert !== false }, { key: 'gridVertColor', type: 'color', value: grid.gridVertColor || view.theme.grid }] },
    { type: 'row', label: t('Waagrechte Linien'), fields: [{ key: 'gridHorz', type: 'bool', value: grid.gridHorz !== false }, { key: 'gridHorzColor', type: 'color', value: grid.gridHorzColor || view.theme.grid }] },
    // Ereignis-Marker unten im Chart (gelten für alle Symbole, eigener Speicher chartEvents)
    { type: 'heading', label: t('Ereignisse im Chart') },
    { key: 'evEarnings', label: t('Earnings (E)'), type: 'bool', value: chartEvents.opts.earnings },
    { key: 'evDividends', label: t('Dividenden (D)'), type: 'bool', value: chartEvents.opts.dividends },
    { key: 'evNews', label: t('News (Blitz)'), type: 'bool', value: chartEvents.opts.news },
    { key: 'evEconomy', label: t('Wirtschaftstermine (Fahne)'), type: 'bool', value: chartEvents.opts.economy },
    // gilt für alle Symbole (eigener Speicher pinchSpeed, mobile.js)
    { type: 'heading', label: t('Bedienung') },
    { key: 'pinchSpeed', label: t('Zoom-Tempo mit zwei Fingern'), type: 'select', value: String(store.get('pinchSpeed', 2)), options: ['1', '1.5', '2', '3', '4', '5'].map((x) => [x, x.replace('.', ',') + '×' + (x === '1' ? ' (' + t('langsam') + ')' : x === '2' ? ' (' + t('Standard') + ')' : '')]) },
    // Grundlage des Charts (bxchart/NOTICE): die Lizenz verlangt, den Hersteller zu nennen
    { type: 'note', label: t('Chart auf Basis von Lightweight Charts™ von TradingView'), href: 'https://www.tradingview.com/' },
  ];
  // Farben, die den Theme-Farben gleichen, nicht festschreiben (Hell/Dunkel wechselt sonst nicht mit)
  const toSettings = (v) => {
    const out = { ...symSettings };
    for (const k of Object.keys(SYM_DEFAULTS)) if (v[k] !== undefined) out[k] = v[k];
    for (const k of ['bodyUp', 'bodyDown', 'borderUp', 'borderDown', 'wickUp', 'wickDown']) {
      const theme = k.endsWith('Up') ? view.theme.up : view.theme.down;
      if (String(out[k]).toLowerCase() === String(theme).toLowerCase()) out[k] = '';
    }
    out.precision = v.precision ?? out.precision;
    return out;
  };
  // ---- Reiter „Hintergrund“: Farbe, Verlauf, Foto oder Video
  const wOrig = { ...wallpaper.cfg };
  const wc = wallpaper.cfg;
  const wallFields = [
    { key: 'wallMode', label: t('Hintergrund'), type: 'select', value: wc.wallMode, options: [['none', t('Farbe des Themes')], ['color', t('Eigene Farbe')], ['gradient', t('Farbverlauf')], ['logo', t('Drehendes bxai.one-Logo')], ['file', t('Eigene Datei (Foto/Video)')], ['url', t('Link (URL)')]] },
    { type: 'row', label: t('Farbe / Verlauf'), fields: [{ key: 'wallColor', type: 'color', value: wc.wallColor }, { key: 'wallColor2', type: 'color', value: wc.wallColor2 }] },
    { key: 'wallAngle', label: t('Verlauf-Richtung (Grad)'), type: 'number', min: 0, max: 360, step: 15, value: wc.wallAngle },
    { key: 'wallLogoColor', label: t('Logo-Farbe'), type: 'color', value: wc.wallLogoColor },
    { key: 'wallLogoOpacity', label: t('Logo-Deckkraft (%)'), type: 'number', min: 2, max: 100, step: 2, value: wc.wallLogoOpacity },
    { key: 'wallLogoTurn', label: t('Logo: Sekunden je Umdrehung'), type: 'number', min: 2, max: 120, step: 1, value: wc.wallLogoTurn },
    { key: 'wallFile', label: t('Datei'), type: 'file', accept: 'image/*,video/*', value: wallpaper.file?.name || '' },
    { key: 'wallUrl', label: t('Link zu Bild oder Video'), type: 'text', value: wc.wallUrl },
    { key: 'wallFit', label: t('Darstellung'), type: 'select', value: wc.wallFit, options: [['cover', t('Ausfüllen')], ['contain', t('Einpassen')], ['fill', t('Strecken')], ['center', t('Zentriert')], ['tile', t('Kacheln (nur Bild)')]] },
    { key: 'wallDim', label: t('Abdunkeln (%)'), type: 'number', min: 0, max: 100, step: 5, value: wc.wallDim },
    { key: 'wallBlur', label: t('Unschärfe (px)'), type: 'number', min: 0, max: 40, step: 1, value: wc.wallBlur },
    { key: 'wallSpeed', label: t('Video-Geschwindigkeit'), type: 'select', value: String(wc.wallSpeed), options: ['0.25', '0.5', '0.75', '1', '1.5', '2'].map((x) => [x, x + '×']) },
  ];
  let lastColors = { c1: wc.wallColor, c2: wc.wallColor2 };
  const toWall = (v) => {
    const out = {};
    for (const k of Object.keys(WALL_DEFAULTS)) out[k] = v[k] ?? wc[k];
    out.wallSpeed = Number(out.wallSpeed) || 1;
    out.wallAngle = Number(out.wallAngle) || 0;
    out.wallLogoOpacity = Number(out.wallLogoOpacity) || 18;
    out.wallLogoTurn = Number(out.wallLogoTurn) || 14;
    // Farbe geändert, aber noch kein Farb-Hintergrund gewählt: auf „Eigene Farbe“ bzw. „Farbverlauf“ umstellen
    const pick = (mode) => {
      out.wallMode = mode;
      const sel = document.querySelector('#tabForm [name="wallMode"]');
      if (sel) sel.value = mode;
    };
    // (nur im Moment der Änderung – danach lässt sich die Art wieder frei wählen)
    if (out.wallMode !== 'color' && out.wallMode !== 'gradient') {
      if (v.wallColor2 && v.wallColor2 !== lastColors.c2) pick('gradient');
      else if (v.wallColor && v.wallColor !== lastColors.c1) pick('color');
    }
    lastColors = { c1: v.wallColor ?? lastColors.c1, c2: v.wallColor2 ?? lastColors.c2 };
    // Datei gewählt: gleich auf „Eigene Datei“ umstellen
    if (v.wallFile && out.wallMode !== 'file') {
      out.wallMode = 'file';
      const sel = document.querySelector('#tabForm [name="wallMode"]');
      if (sel) sel.value = 'file';
    }
    return out;
  };
  const previewWall = (v) => wallpaper.apply(toWall(v), v.wallFile || wallpaper.file);

  const preview = (next) => {
    symSettings = next;
    view.setSymbolSettings(symSettings);
    if (view.sessionBg) view.setSessionBackground({ ...view.sessionBg, pre: hexA(next.preColor, next.bgOpacity), post: hexA(next.postColor, next.bgOpacity) });
    extPrice.update(); // Farbe der zweiten Preismarke
    drawings.changed();
  };
  openTabDialog({
    title: t('Einstellungen'),
    tab,
    tabs: [{ id: 'symbol', label: t('Symbol'), fields }, { id: 'wall', label: t('Hintergrund'), fields: wallFields }],
    onChange: (v) => {
      preview(toSettings(v));
      previewWall(v);
      applyGridAll(toGrid(v));
    },
    onOk: (v) => {
      wallpaper.save(toWall(v), v.wallFile || undefined).catch((e) => setMessage(t(e.message)));
      store.set('chartGrid', toGrid(v));
      applyGridAll();
      if (v.pinchSpeed) store.set('pinchSpeed', Number(v.pinchSpeed));
      chartEvents.setOptions({ earnings: v.evEarnings !== false, dividends: v.evDividends !== false, news: v.evNews !== false, economy: v.evEconomy !== false });
      const next = toSettings(v);
      const reload = next.adjustDiv !== orig.adjustDiv || v.session !== state.session;
      preview(next);
      store.set('symbolSettings', symSettings);
      if (v.session !== state.session) {
        state.session = v.session;
        store.set('session', v.session);
      }
      if (reload) load(state.symbol, state.tf);
    },
    onCancel: () => {
      preview(orig);
      wallpaper.apply(wOrig);
      applyGridAll();
    },
    templates: [{ id: 'reset', label: t('Werkseinstellungen') }],
    onTemplate: (id) => {
      if (id !== 'reset') return;
      const reload = orig.adjustDiv;
      preview({ ...SYM_DEFAULTS });
      store.set('symbolSettings', symSettings);
      store.set('chartGrid', { ...GRID_DEFAULTS });
      applyGridAll();
      if (reload) load(state.symbol, state.tf);
      openSymbolSettings();
    },
  });
}

// eslint-disable-next-line no-unused-vars
async function openSessionMenu(anchor) {
  const symbol = state.symbol;
  const info = await symbolInfo(symbol);
  if (symbol !== state.symbol) return;
  const has = (id) => !info || info.sessions.includes(id);
  const city = info?.timezone?.split('/').pop().replace(/_/g, ' ');
  const items = [{ header: t('Handelszeiten') + (city && city !== 'UTC' ? ' · ' + t('Zeit') + ' ' + city : '') }];
  for (const o of SESSION_OPTS) {
    const ok = has(o.id);
    items.push({
      id: o.id,
      label: o.label,
      icon: `<span class="check">${state.active === o.id ? '✓' : ''}</span>`,
      active: state.active === o.id,
      disabled: !ok,
      hint: !ok ? t('nicht verfügbar') : o.id === '24h' ? t('durchgehend') : fmtRange(info?.times?.[o.id]),
      title: ok ? '' : t('{s} hat keine Daten für „{o}“ (z. B. Krypto handelt ohnehin rund um die Uhr)', { s: symbol, o: o.label }),
    });
  }
  if (info && info.sessions.length <= 1) items.push({ header: t('Dieses Symbol hat nur eine Handelszeit') });
  openMenu(sessionMenu, anchor, items, (it) => setSession(it.id));
}

/** Gewünschte Handelszeit setzen (gilt für alle Symbole) und den Chart damit neu laden. */
function setSession(id) {
  if (!SESSION_OPTS.some((o) => o.id === id) || (id === state.session && id === state.active)) return;
  state.session = id;
  store.set('session', id);
  load(state.symbol, state.tf);
}

// ==================================================================== Elliott-Wellen
function renderElliottBtn() {
  $('elliottBtn').classList.toggle('on', elliott.enabled);
}
$('elliottBtn').addEventListener('click', () => elliott.setEnabled(!elliott.enabled));
elliott.on('state', renderElliottBtn);
renderElliottBtn();

// TradingView-Konto des Servers (web/.env): Anzeige oben rechts und Kerzen-Obergrenze
let acctInfo = ''; // Konto-Text für den Tooltip des Statuspunkts
async function loadAccount(retry = 0) {
  let a;
  try {
    const r = await fetch('/api/account');
    if (!r.ok) throw new Error(r.status);
    a = await r.json();
  } catch {
    if (retry < 10) setTimeout(() => loadAccount(retry + 1), 5000);
    return;
  }
  setMaxBars(a.maxBars);
  secondsOk = a.seconds !== false;
  const el = $('acct');
  // Name nicht anzeigen (nur der Statuspunkt); Hinweis nur bei Problemen, Kontoinfo im Tooltip des Punkts
  el.hidden = !a.configured || a.loggedIn;
  if (!a.configured) return;
  el.className = 'acct ' + (a.loggedIn ? 'ok' : a.error ? 'error' : '');
  // Name und Abo liefert der Server nur bei Aufruf direkt am Server, sonst nur den Zustand
  el.textContent = a.loggedIn ? a.username || 'TradingView' : a.error ? t('Login-Fehler') : t('Anmelden …');
  el.title = a.loggedIn
    ? (a.username ? t('Angemeldet bei TradingView als {u}', { u: a.username }) + (a.plan ? ` (${a.plan})` : '') : t('Mit TradingView verbunden')) + ' · ' + t('bis {n} Kerzen', { n: a.maxBars.toLocaleString(locale) })
    : a.error ? t(a.error) : t('Anmeldung läuft …');
  acctInfo = a.loggedIn ? el.title : '';
  const conn = $('conn');
  conn.title = conn.title.split('\n')[0] + (acctInfo ? '\n' + acctInfo : '');
  if (!a.loggedIn && !a.error && retry < 10) setTimeout(() => loadAccount(retry + 1), 2000);
}
loadAccount();

// Braucht die Analyse mehr Kerzen, als der Chart hat, wird die Historie nachgeladen.
elliott.beforeRun = async (want) => {
  if (want <= (state.requested || 0)) return; // schon genug angefragt (mehr gibt es dann nicht)
  const { symbol, tf } = state;
  const id = state.loadId;
  setMessage(t('Lade Historie ({n} Kerzen) …', { n: want === MAX_BARS ? t('alle') : want.toLocaleString(locale) }));
  try {
    const res = await fetch(candleUrl(symbol, tf, want, state.active));
    const data = await res.json();
    if (id !== state.loadId) return;
    if (!res.ok) throw new Error(data.error || res.statusText);
    state.requested = want;
    state.received = data.length;
    state.archived = Number(res.headers.get('X-FV-Archive')) || 0;
    if (replay.active) {
      if (data.length > replay.full.length) replay.attach(data);
    } else if (data.length > view.bars.length - extCount()) {
      // mehr Historie desselben Charts: Ansicht nicht zurücksetzen (sonst springt sie, während man schon schiebt)
      view.setData(symbol, tf, data, state.active, { keepView: true });
      reapplyExt();
    }
    updateBarsCount();
  } finally {
    if (id === state.loadId) setMessage('');
  }
};

// ==================================================================== Ältere Kerzen beim Scrollen
const ownBars = () => (replay.active ? replay.full : view.bars);
/** count Kerzen vom neuesten Stand an: die, die im Chart noch fehlen, kommen links davor. Die Ansicht bleibt stehen. */
async function loadOlder(count) {
  const id = state.loadId;
  // „to“: der Server schickt nur, was älter ist als die erste Kerze im Chart
  const res = await fetch(candleUrl(state.symbol, state.tf, count, state.active) + '&to=' + ownBars()[0].time);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || res.statusText);
  await olderBars.untilIdle();
  // inzwischen anderes Symbol, oder die ganze Historie ist schon da (Klick auf den Zähler, Elliott)
  if (id !== state.loadId || state.ext || count <= state.requested) return;
  const first = ownBars()[0].time, older = data.filter((b) => b.time < first);
  const total = Number(res.headers.get('X-FV-Total')) || data.length;
  state.requested = count;
  state.received = older.length ? total : Math.min(total, count - 1); // nichts Älteres mehr: das war der Anfang
  state.archived = Number(res.headers.get('X-FV-Archive')) || 0;
  if (older.length) replay.active ? replay.prepend(older) : view.prependBars(older);
  drawings.changed();
  updateBarsCount();
}
const olderBars = new OlderBars({
  view,
  active: () => INTRADAY.has(state.tf) && view.symbol === state.symbol && view.tf === state.tf && !state.ext && state.counting !== state.loadId
    && !(state.received < state.requested), // weniger geliefert als angefragt: es gibt nichts Älteres
  have: () => ownBars()?.length || 0,
  requested: () => state.requested || 0,
  max: () => MAX_BARS,
  need: (left, first, reach) => {
    const ind = indicatorNeed(view.indicators.list, left, (p) => tpoSession(p, state.tf));
    return { bars: ind.bars, time: Math.min(ind.time, drawings.historyStart(first, first - reach)) };
  },
  load: loadOlder,
});
view.on('indicators', () => olderBars.check());
for (const ev of ['saved', 'hidden', 'open-end']) drawings.on(ev, () => olderBars.check());

// ==================================================================== Kerzen-Zähler
// Zeigt, wie viele Kerzen wirklich im Chart sind. Klick: so viele anfragen wie erlaubt und zählen,
// was TradingView tatsächlich liefert (weniger als angefragt = Grenze der Datenquelle erreicht).
const fmtDate = (sec) => new Date(sec * 1000).toLocaleString(locale, { dateStyle: 'medium', timeStyle: INTRADAY_TF(state.tf) ? 'short' : undefined });
const INTRADAY_TF = (tf) => /^\d+$/.test(tf);
function updateBarsCount() {
  const el = $('barsCount');
  const n = view.bars.length;
  el.hidden = !n;
  if (!n) return view.dino.set(false);
  const req = state.requested || 0;
  const got = state.received ?? n;
  const limit = req > 0 && got < req; // weniger geliefert als angefragt: mehr gibt es nicht
  const full = limit && req >= MAX_BARS;
  el.classList.toggle('limit', limit);
  el.textContent = state.counting === state.loadId ? t('zählt …') : t('{n} Kerzen', { n: n.toLocaleString(locale) }) + (limit ? ' · max' : '');
  el.title = [
    `${state.symbol} · ${tfLabel(state.tf)}`,
    t('Im Chart: {n} Kerzen', { n: n.toLocaleString(locale) }),
    t('Angefragt: {r} · geliefert: {g}', { r: req.toLocaleString(locale), g: got.toLocaleString(locale) }),
    t('Von {a} bis {b}', { a: fmtDate(view.bars[0].time), b: fmtDate(view.bars.at(-1).time) }),
    limit
      ? t('TradingView liefert hier nicht mehr – das ist die Grenze für dieses Symbol und diesen Zeitrahmen.')
      : INTRADAY.has(state.tf) && req < MAX_BARS ? t('Ältere Kerzen kommen beim Scrollen dazu. Klicken: alle auf einmal laden (bis {m})', { m: MAX_BARS.toLocaleString(locale) })
      : t('Klicken: alle verfügbaren Kerzen laden und zählen (bis {m})', { m: MAX_BARS.toLocaleString(locale) }),
  ].join('\n');
  el.disabled = state.counting === state.loadId || full;
  // Ganze Historie geladen (Quelle liefert weniger als angefragt): Dino an der ersten Kerze
  const ext = state.ext;
  if (ext) el.title += '\n' + t('Davor angehängt: {l}', { l: ext.segs.map((s) => `${s.bars.length.toLocaleString(locale)} × ${tfLabel(s.tf)}`).join(', ') });
  if (state.archived > 0) {
    el.title += '\n' + t('Davon {n} Kerzen aus dem eigenen Archiv (ab {d})', { n: state.archived.toLocaleString(locale), d: fmtDate(view.bars[extCount()]?.time ?? 0) });
  }
  view.dino.set((ext ? ext.complete : limit) && state.counting !== state.loadId);
  updateExtendPrompt();
}

// ==================================================================== Ältere Historie mit größerer Zeiteinheit
// Ist die ganze Historie der Zeiteinheit geladen und der Anfang im Bild, fragt der Chart, mit welcher
// größeren Zeiteinheit es weitergehen soll, und hängt deren ältere Kerzen vorn an.
const extCount = () => (state.ext ? state.ext.segs.reduce((n, s) => n + s.bars.length, 0) : 0);
/** Ältester Zeitrahmen im Chart (angehängt oder der eigene). */
const oldestTf = () => state.ext?.segs[0]?.tf || state.tf;
function joinsOf() {
  const segs = state.ext?.segs || [];
  return segs.map((s, i) => {
    const next = segs[i + 1];
    return { time: next ? next.bars[0].time : view.bars[extCount()]?.time, older: s.tf, newer: next ? next.tf : state.tf };
  });
}
/** Nach neuem setData (gleiches Symbol/Zeitrahmen): angehängte Historie wieder davor setzen. */
function reapplyExt() {
  if (!state.ext) return;
  const first = view.bars[0]?.time;
  const older = state.ext.segs.flatMap((s) => s.bars).filter((b) => first == null || b.time < first);
  view.prependBars(older);
  tfJoins.set(joinsOf());
}
const extPrompt = document.createElement('div');
extPrompt.className = 'tf-extend';
extPrompt.hidden = true;
area.append(extPrompt);
let extBusy = false;
// Beginn der gesamten Kurshistorie je Symbol/Sitzung (erste Monatskerze, Unix-Sekunden; null = unbekannt)
const firstEver = new Map();
function historyStart(symbol, session) {
  const key = symbol + '|' + session;
  if (firstEver.has(key)) return firstEver.get(key);
  firstEver.set(key, null); // wird geladen
  // Fehlgeschlagen: erst nach einer Minute neu versuchen. Vorher ging es über updateExtendPrompt() sofort wieder los –
  // eine Anfrage-Schleife (~15 je Sekunde), z. B. wenn der Server TradingView gerade nicht erreicht.
  const retryLater = () => setTimeout(() => firstEver.get(key) === null && firstEver.delete(key), 60_000);
  fetch(candleUrl(symbol, 'M', 5000, session))
    .then((r) => (r.ok ? r.json() : null))
    .then((d) => {
      if (!Array.isArray(d) || !d.length) return retryLater();
      firstEver.set(key, d[0].time);
      updateExtendPrompt();
    })
    .catch(retryLater);
  return null;
}
function updateExtendPrompt() {
  const n = view.bars.length;
  const ext = state.ext;
  const req = state.requested || 0, got = state.received ?? n;
  const complete = ext ? ext.complete : req > 0 && got < req && state.counting !== state.loadId;
  const bigger = TIMEFRAMES.filter((x) => TF_SECONDS[x] > TF_SECONDS[oldestTf()]);
  const r = n ? view.chart.timeScale().getVisibleLogicalRange() : null;
  const atStart = extBusy || (r && r.from <= 3);
  // Reicht der Chart schon bis zum Beginn der Kurshistorie (erster Handelsmonat), gibt es nichts Älteres
  let older = false;
  if (n && complete && atStart && !extBusy) {
    const start = historyStart(state.symbol, state.active);
    older = start != null && view.bars[0].time > start + TF_SECONDS.M;
  }
  const show = !!n && complete && bigger.length && !replay.active && !state.extDismissed && (extBusy || (atStart && older));
  if (!show) {
    extPrompt.hidden = true;
    return;
  }
  const key = [state.loadId, oldestTf(), extBusy].join('|');
  if (extPrompt.hidden || extPrompt.dataset.key !== key) {
    extPrompt.dataset.key = key;
    const since = fmtDate(view.bars[0].time);
    extPrompt.innerHTML = extBusy
      ? `<div class="tfe-head">${escapeHtml(t('Lade ältere Kerzen …'))}</div>`
      : `<button class="tfe-x" title="${escapeHtml(t('Schließen'))}">×</button>
         <div class="tfe-head">${escapeHtml(t('Anfang der {tf}-Historie ({d})', { tf: tfLabel(oldestTf()), d: since }))}</div>
         <div class="tfe-q">${escapeHtml(t('Mit welcher Zeiteinheit weitermachen?'))}</div>
         <div class="tfe-btns">${bigger.map((tf) => `<button data-tf="${tf}">${escapeHtml(tfLabel(tf))}</button>`).join('')}</div>`;
  }
  extPrompt.hidden = false;
}
extPrompt.addEventListener('click', (e) => {
  if (e.target.closest('.tfe-x')) {
    state.extDismissed = true;
    return updateExtendPrompt();
  }
  const tf = e.target.closest('button[data-tf]')?.dataset.tf;
  if (tf) extendHistory(tf);
});
view.chart.timeScale().subscribeVisibleLogicalRangeChange(() => updateExtendPrompt());

async function extendHistory(tf) {
  if (extBusy || !view.bars.length) return;
  const id = state.loadId;
  extBusy = true;
  updateExtendPrompt();
  try {
    const res = await fetch(candleUrl(state.symbol, tf, MAX_BARS, state.active));
    const data = await res.json();
    if (id !== state.loadId) return;
    if (!res.ok) throw new Error(data.error || res.statusText);
    const first = view.bars[0].time;
    const dur = TF_SECONDS[tf] || 86400;
    // nur Kerzen, die ganz vor der bisher ältesten liegen (keine Überschneidung)
    const older = data.filter((b) => b.time + dur <= first);
    if (!older.length) {
      setMessage(t('{tf} hat keine älteren Kerzen als {d}', { tf: tfLabel(tf), d: fmtDate(first) }));
      setTimeout(() => id === state.loadId && setMessage(''), 3500);
      return;
    }
    state.ext = { segs: [{ tf, bars: older }, ...(state.ext?.segs || [])], complete: data.length < MAX_BARS };
    view.prependBars(older);
    tfJoins.set(joinsOf());
    drawings.changed();
  } catch (e) {
    if (id === state.loadId) setMessage(t('Fehler beim Laden von {s}: {e}', { s: state.symbol, e: t(e.message) }));
  } finally {
    extBusy = false;
    if (id === state.loadId) updateBarsCount();
  }
}
$('barsCount').addEventListener('click', () => loadAllBars());
/** So viele Kerzen laden, wie die Datenquelle hergibt (wie ein Klick auf den Zähler). */
async function loadAllBars() {
  if (state.counting === state.loadId) return; // läuft schon für dieses Symbol
  const id = (state.counting = state.loadId);
  updateBarsCount();
  try {
    await elliott.beforeRun(MAX_BARS);
  } catch (e) {
    setMessage(t('Fehler beim Laden von {s}: {e}', { s: state.symbol, e: t(e.message) }));
  } finally {
    if (state.counting === id) state.counting = null;
    updateBarsCount();
  }
}

// Schnellmenü am Elliott-Knopf: Kerzenanzahl wählen / eintippen / alle
const ePanel = $('elliottPanel');
function closeElliottPanel() {
  ePanel.hidden = true;
  $('elliottMenuBtn').setAttribute('aria-expanded', 'false');
}
function openElliottPanel() {
  ePanel.innerHTML = elliottPanelHtml(elliott, view.bars.length);
  ePanel.scrollTop = 0;
  ePanel.hidden = false;
  $('elliottMenuBtn').setAttribute('aria-expanded', 'true');
  const r = $('elliottBtn').getBoundingClientRect();
  const w = ePanel.offsetWidth;
  ePanel.style.top = r.bottom + 6 + 'px';
  ePanel.style.left = Math.max(16, Math.min(r.left, innerWidth - w - 16)) + 'px';
  const form = ePanel.querySelector('form');
  wireBarsControl(form);
  form.onsubmit = (e) => {
    e.preventDefault();
    closeElliottPanel();
    elliott.analyzeNow({ bars: readBars(form) });
  };
  form.querySelector('[data-more]').onclick = () => {
    closeElliottPanel();
    openElliottSettings();
  };
  // von Hand angepasste Zählung verwerfen: wieder automatisch zählen
  const unfix = ePanel.querySelector('[data-unfix]');
  if (unfix) unfix.onclick = () => {
    closeElliottPanel();
    elliott.resetFixed();
  };
  const off = form.querySelector('[data-off]');
  if (off) off.onclick = () => {
    closeElliottPanel();
    elliott.setEnabled(false);
  };
  const toDraw = form.querySelector('[data-todraw]');
  if (toDraw) toDraw.onclick = () => {
    closeElliottPanel();
    elliottToDrawings();
  };
  markElliottBells();
  setTimeout(() => form.querySelector('input')?.focus({ preventScroll: true }));
}
/** Glocken in der Elliott-Tabelle: an, wenn es für den Preis schon einen Alarm gibt. */
function markElliottBells() {
  for (const b of ePanel.querySelectorAll('.sl-bell')) b.classList.toggle('on', hasLevelAlert(state.symbol, Number(b.dataset.price)));
}
// Glocke an einem Ziel / an der Ungültigkeitsgrenze: Alarm an oder aus
ePanel.addEventListener('click', (e) => {
  const b = e.target.closest('.sl-bell');
  if (!b) return;
  e.preventDefault();
  const level = Number(b.dataset.price);
  if (!Number.isFinite(level)) return;
  toggleLevelAlert({ symbol: state.symbol, level, sub: b.dataset.sub === 'invalid' ? 'invalid' : 'target', note: b.dataset.note || '' });
  markElliottBells();
});
$('elliottMenuBtn').addEventListener('click', (e) => {
  e.stopPropagation();
  ePanel.hidden ? openElliottPanel() : closeElliottPanel();
});

// Zwei-Kerzen-Knopf in der Symbol-Pille: kleines Menü mit Elliott (ein/aus + Einstellungen) und Märkte
{
  const btn = $('symMenuBtn'), menu = $('symMenu');
  const close = () => {
    menu.hidden = true;
    btn.setAttribute('aria-expanded', 'false');
  };
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (!menu.hidden) return close();
    menu.hidden = false;
    btn.setAttribute('aria-expanded', 'true');
    const r = btn.getBoundingClientRect();
    menu.style.top = r.bottom + 6 + 'px';
    menu.style.left = Math.max(8, Math.min(r.left, innerWidth - menu.offsetWidth - 8)) + 'px';
  });
  // nach einem Klick auf einen Eintrag schließen (dessen eigene Aktion läuft vorher)
  menu.addEventListener('click', (e) => {
    if (e.target.closest('button')) setTimeout(close);
  });
  $('elliottMenuBtn').addEventListener('click', () => setTimeout(close)); // stoppt das Bubbling selbst
  document.addEventListener('pointerdown', (e) => {
    if (!menu.hidden && !menu.contains(e.target) && !btn.contains(e.target)) close();
  });
  // Knopf hervorheben, solange Elliott an oder die Märkte offen sind
  const mark = () => btn.classList.toggle('on', $('elliottBtn').classList.contains('on') || $('marketsBtn').classList.contains('active'));
  for (const id of ['elliottBtn', 'marketsBtn']) new MutationObserver(mark).observe($(id), { attributes: true, attributeFilter: ['class'] });
  mark();
}
document.addEventListener('pointerdown', (e) => {
  if (!ePanel.hidden && !ePanel.contains(e.target) && !$('elliottMenuBtn').contains(e.target)) closeElliottPanel();
});
ePanel.addEventListener('change', (e) => {
  const key = e.target.dataset?.fib;
  if (key) elliott.toggleFib(key, e.target.checked);
  // Preis/Zeit umschalten: sofort neu zeichnen und die Tabellen im Menü anpassen (Formular bleibt erhalten)
  if (e.target.name === 'show') {
    elliott.setShow(e.target.value);
    const fc = ePanel.querySelector('.ep-form');
    const tmp = document.createElement('div');
    tmp.innerHTML = elliottPanelHtml(elliott, view.bars.length);
    for (const old of ePanel.querySelectorAll(':scope > .fc')) old.remove();
    for (const n of tmp.querySelectorAll(':scope > .fc')) ePanel.insertBefore(n, fc);
    markElliottBells();
  }
});
ePanel.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { e.stopPropagation(); closeElliottPanel(); }
});

/**
 * Die angezeigte Elliott-Zählung als eigene Zeichnungen übernehmen (verschiebbar, im Konto gespeichert) und die
 * automatische Analyse ausschalten – sonst lägen beide übereinander.
 */
function elliottToDrawings() {
  const list = elliott.toDrawings();
  if (!list.length) return notify(t('Keine Elliott-Zählung zum Übernehmen – erst analysieren.'));
  drawings.setTool('cursor');
  drawings.addMany(list);
  elliott.setEnabled(false);
  // Handy/iPad (Touch): kein Hinweis – Strg+Z gibt es dort nicht, und die Zeichnungen sieht man ja sofort.
  if (!matchMedia('(hover: none) and (pointer: coarse)').matches) {
    notify(t('{n} Elliott-Zeichnungen übernommen – frei verschiebbar, Rückgängig mit Strg+Z.', { n: list.length }));
  }
}

function openElliottSettings() {
  $('settingsTitle').textContent = t('Elliott-Wellen-Analyse');
  const form = $('settingsForm');
  form.innerHTML = elliottSettingsHtml(elliott.opts, !!(elliott.enabled && elliott.result?.pattern));
  const toDraw = form.querySelector('[data-todraw]');
  if (toDraw) toDraw.onclick = () => {
    settingsDialog.close();
    elliottToDrawings();
  };
  form.onsubmit = (e) => {
    e.preventDefault();
    elliott.setOptions({
      levels: Number(form.elements.levels.value),
      bars: readBars(form),
      patterns: form.elements.patterns.value,
      showSub: form.elements.showSub.value === 'true',
      subForecast: form.elements.subForecast.value === 'true',
      ...modeOpts(form.elements.show.value),
    });
    settingsDialog.close();
  };
  form.querySelector('[data-reset]').onclick = () => {
    elliott.setOptions({ ...ELLIOTT_DEFAULTS });
    settingsDialog.close();
  };
  wireBarsControl(form);
  settingsDialog.open();
  setTimeout(() => form.querySelector('select')?.focus());
}

// ==================================================================== Symbolsuche
const searchDialog = setupDialog($('searchDialog'));
const search = { mode: 'chart', type: '', results: [], active: -1, seq: 0 };

function openSearch(mode = 'chart', initial = '') {
  search.mode = mode;
  $('searchTitle').textContent = mode === 'pick' ? t('Symbol für das Chart-Fenster') : mode === 'watchlist' ? t('Zur Watchlist hinzufügen') : mode === 'compare' ? t('Symbol zum Vergleichen') : t('Symbolsuche');
  $('searchInput').value = initial;
  search.results = [];
  renderResults();
  searchDialog.open();
  setTimeout(() => {
    $('searchInput').focus();
    if (initial) runSearch();
  });
}

const runSearch = debounce(async () => {
  const q = $('searchInput').value.trim();
  const seq = ++search.seq;
  if (!q) {
    search.results = [];
    return renderResults();
  }
  try {
    const res = await fetch(`/api/search?q=${encodeURIComponent(q)}${search.type ? '&type=' + search.type : ''}`);
    const data = await res.json();
    if (seq !== search.seq) return;
    search.results = res.ok ? data : [];
    search.active = search.results.length ? 0 : -1;
    renderResults(res.ok ? '' : data.error);
  } catch (e) {
    if (seq === search.seq) renderResults(e.message);
  }
}, 220);

function renderResults(error) {
  const ul = $('searchResults');
  if (!search.results.length) {
    const li = document.createElement('li');
    li.className = 'empty';
    li.textContent = error ? t('Fehler') + ': ' + t(error) : $('searchInput').value.trim() ? t('Keine Treffer') : t('Symbol oder Firmennamen eintippen');
    return ul.replaceChildren(li);
  }
  ul.replaceChildren(
    ...search.results.map((r, i) => {
      const li = document.createElement('li');
      li.className = i === search.active ? 'active' : '';
      li.innerHTML = `<span class="r-sym"></span><span class="r-desc"></span><span class="r-ex"></span>`;
      li.children[0].textContent = r.symbol;
      li.children[1].textContent = r.description || '';
      li.children[2].innerHTML = `${escapeHtml(r.exchange)}<span class="r-type">${escapeHtml(r.type || '')}</span>`;
      li.addEventListener('click', () => pickResult(r.id, r.type));
      return li;
    }),
  );
  ul.children[search.active]?.scrollIntoView({ block: 'nearest' });
}

function pickResult(id, type = search.results.find((r) => r.id === id)?.type) {
  if (!id) return;
  searchDialog.close();
  if (search.mode === 'pick') {
    search.onPick?.(id);
  } else if (search.mode === 'watchlist') {
    watchlist.add(id, type);
    updateQuoteSubscription();
  } else if (search.mode === 'compare') {
    compare.add({ symbol: id });
  } else if (id !== state.symbol) load(id, state.tf);
}

$('searchInput').addEventListener('input', runSearch);
$('searchInput').addEventListener('keydown', (e) => {
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    if (!search.results.length) return;
    search.active = (search.active + (e.key === 'ArrowDown' ? 1 : -1) + search.results.length) % search.results.length;
    renderResults();
  } else if (e.key === 'Enter') {
    const typed = $('searchInput').value.trim().toUpperCase();
    pickResult(search.results[search.active]?.id || (typed.includes(':') ? typed : null));
  }
});
$('searchTypes').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  search.type = b.dataset.type;
  $('searchTypes').querySelectorAll('button').forEach((x) => x.classList.toggle('active', x === b));
  runSearch();
  $('searchInput').focus();
});
$('symbolBtn').addEventListener('click', () => openSearch('chart'));
$('wlAdd').addEventListener('click', () => openSearch('watchlist'));

// ==================================================================== Watchlist
watchlist.on('pick', (s) => s !== state.symbol && load(s, state.tf));
watchlist.on('change', updateQuoteSubscription);
watchlist.on('addRequest', () => openSearch('watchlist'));
const panelOpen = !isDrawer() && store.get('panel', !phoneMq.matches); // Tablet hochkant: Schublade startet zu (mobile.js)
$('app').classList.toggle('no-panel', !panelOpen);
$('panelBtn').classList.toggle('on', panelOpen);
$('panelBtn').addEventListener('click', () => {
  const open = $('app').classList.toggle('no-panel') === false;
  $('panelBtn').classList.toggle('on', open);
  if (!isDrawer()) store.set('panel', open);
});

// Spalt zwischen Chart und Watchlist ziehen: Watchlist schmaler/breiter, Chart entsprechend größer/kleiner.
// Breite getrennt für normale und breite Ansicht gespeichert; Doppelklick = Standardbreite.
{
  const app = $('app'), grip = $('panelResizer');
  const key = () => (app.classList.contains('wl-wide') ? 'panelWWide' : 'panelW');
  const prop = () => (app.classList.contains('wl-wide') ? '--panel-w-wide' : '--panel-w');
  const clamp = (w) => Math.round(Math.max(220, Math.min(w, innerWidth - 52 - 320, 1000)));
  const apply = () => {
    for (const [k, p] of [['panelW', '--panel-w'], ['panelWWide', '--panel-w-wide']]) {
      const w = store.get(k, null);
      if (w) app.style.setProperty(p, clamp(w) + 'px');
      else app.style.removeProperty(p);
    }
  };
  apply();
  addEventListener('resize', debounce(apply, 150));
  grip.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    grip.setPointerCapture(e.pointerId);
    grip.classList.add('dragging');
    document.body.classList.add('panel-resizing');
    const right = app.getBoundingClientRect().right;
    let w = null;
    const move = (ev) => {
      w = clamp(right - ev.clientX);
      app.style.setProperty(prop(), w + 'px');
    };
    const up = () => {
      grip.removeEventListener('pointermove', move);
      grip.classList.remove('dragging');
      document.body.classList.remove('panel-resizing');
      if (w) store.set(key(), w);
    };
    grip.addEventListener('pointermove', move);
    grip.addEventListener('pointerup', up, { once: true });
    grip.addEventListener('pointercancel', up, { once: true });
  });
  grip.addEventListener('dblclick', () => {
    store.set(key(), null);
    apply();
  });
}

// ==================================================================== Werkzeugleiste
// Zeigerarten (erste Gruppe): alle sind das Werkzeug 'cursor', nur Mauszeiger/Verhalten unterscheiden sich
const CUR_ICON = (d) => `<svg viewBox="0 0 28 28" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const CURSORS = {
  cross: { label: t('Kreuz'), icon: CUR_ICON('<path d="M14 4v20M4 14h20"/>') },
  dot: { label: t('Punkt'), icon: CUR_ICON('<circle cx="14" cy="14" r="3.2" fill="currentColor"/>') },
  pointer: { label: t('Pfeil'), icon: CUR_ICON('<path d="M8 5l12 9-5.5 1 3 6-2.5 1.2-3-6L8 19z"/>') },
  demo: { label: t('Demonstration (Klicks hervorheben)'), icon: CUR_ICON('<path d="M10 9l9 7-4.2.8 2.3 4.6-1.9.9-2.3-4.6L10 20z"/><path d="M6.5 12.5a6 6 0 016-6" opacity=".7"/><path d="M4 12a8.5 8.5 0 018-8" opacity=".4"/>') },
  eraser: { label: t('Radierer (Zeichnung anklicken = löschen)'), icon: CUR_ICON('<path d="M5 18l9.5-9.5a2 2 0 012.8 0l3.2 3.2a2 2 0 010 2.8L14 21H8z"/><path d="M10.5 12.5l5 5M8 21h15"/>') },
};
const toolMeta = (id) => CURSORS[id] || TOOLS[id];
function setCursorStyle(id) {
  const s = CURSORS[id] ? id : 'cross';
  drawings.cursorStyle = s;
  for (const k of Object.keys(CURSORS)) area.classList.toggle('cur-' + k, k === s);
}
// Demonstration: Klick im Chart mit einem Kreis hervorheben
area.addEventListener('pointerdown', (e) => {
  if (drawings.cursorStyle !== 'demo' || drawings.tool !== 'cursor' || e.button !== 0) return;
  const r = area.getBoundingClientRect();
  const dot = document.createElement('div');
  dot.className = 'demo-ripple';
  dot.style.left = e.clientX - r.left + 'px';
  dot.style.top = e.clientY - r.top + 'px';
  area.append(dot);
  dot.addEventListener('animationend', () => dot.remove());
}, true);

// Knöpfe der Leiste von oben nach unten; '#…' = Überschrift im Menü des Knopfs
const GROUPS = [
  ['cross', 'dot', 'pointer', 'demo', 'eraser'],
  ['#Linien', 'trend', 'ray', 'infoline', 'extended', 'trendangle', 'arrow', 'hline', 'hray', 'vline', 'crossline', '#Kanäle', 'channel', 'regression', 'flattop', 'disjoint', '#Pitchforks', 'pitchfork', 'schiff', 'schiffmod', 'insidefork'],
  ['#Fibonacci', 'fib', 'fibext', 'fibchannel', 'fibtime', 'fibfan', 'fibtrendtime', 'fibcircles', 'fibspiral', 'fibarcs', 'fibwedge', 'pitchfan', '#Gann', 'gannbox', 'gannfixed', 'gannsquare', 'gannfan'],
  ['#Muster', 'xabcd', 'cypher', 'headshoulders', 'abcd', 'tripattern', 'threedrives', '#Elliott', 'elliott5', 'elliott3', 'elliottTri', 'elliottWXY', 'elliottWXYXZ', '#Zyklen', 'cyclelines', 'timecycles', 'sine'],
  ['#Prognose', 'long', 'short', 'posforecast', 'barspattern', 'ghostfeed', 'sector', '#Volumen', 'avwap', 'vprofile', 'avprofile', '#Messen', 'pricerange', 'daterange', 'measure'],
  ['#Options', 'optCallWall', 'optPutWall', 'optMaxPain', 'optProfile', 'optProfileVol'],
  ['#Pinsel', 'brush', 'highlighter', '#Pfeile', 'arrowmarker', 'arrowup', 'arrowdown', '#Formen', 'rect', 'rotrect', 'path', 'circle', 'ellipse', 'polyline', 'triangle', 'arc', 'curve', 'doublecurve'],
  ['#Text und Notizen', 'text', 'note', 'pricenote', 'pin', 'table', 'callout', 'comment', 'pricelabel', 'signpost', 'flagmark', '#Bilder und Beiträge', 'image', 'xpost', 'idea'],
  ['#Emojis und Symbole', 'emoji', 'sticker', 'iconmark'],
];
const GROUP_NAMES = ['Zeiger', 'Linien', 'Gann und Fibonacci', 'Muster', 'Prognosen und Messen', 'Options', 'Pinsel und Formen', 'Text und Notizen', 'Emojis und Symbole'];
// Zuletzt benutztes Werkzeug je Gruppe; ohne Wahl zeigt eine Gruppe ihr erstes Werkzeug
// (toolGroups2: seit die Gruppen neu geordnet sind; aus der alten Merkliste zählt nur noch der Mauszeiger)
const groupChoice = { 0: store.get('toolGroups', {})[0], ...store.get('toolGroups2', {}) };
drawings.toolAnchor = (tool) => (phoneMq.matches ? null : $('toolbar').children[GROUPS.findIndex((g) => g.includes(tool))]); // daneben öffnet sich die Auswahl
setCursorStyle(groupChoice[0]);
const pickTool = (gi, id) => {
  if (OPT_TOOLS[id]) {
    // Options-Levels: kein Klick in den Chart nötig – Objekt sofort anlegen und auswählen
    drawings.setTool('cursor');
    drawings.addObject(newOptObject(id));
    return;
  }
  if (gi === 0) {
    setCursorStyle(id);
    drawings.setTool('cursor');
  } else drawings.setTool(drawings.tool === id ? 'cursor' : id);
};
const toolMenu = document.createElement('div');
toolMenu.className = 'menu tool-menu';
toolMenu.hidden = true;
document.body.append(toolMenu);
// Pfeil des Werkzeugs bleibt sichtbar, solange sein Menü offen ist
new MutationObserver(() => {
  if (!toolMenu.hidden) return;
  for (const t of document.querySelectorAll('#toolbar .tool.open')) t.classList.remove('open');
  renderToolbar(); // im Menü einen Stern gesetzt: der Stern unten in der Leiste zieht nach
}).observe(toolMenu, { attributes: true, attributeFilter: ['hidden'] });

// Lineal, Lupe und „Bereich auswerten“: arbeiten direkt im Chart, ohne etwas zu speichern
const rangeTools = new RangeTools(view, area);
const pickRange = (mode) => () => {
  if (drawings.tool !== 'cursor') drawings.setTool('cursor');
  rangeTools.setMode(mode);
};

// Indikatoren alle auf einmal aus- und einblenden (Auge)
let hiddenInds = null; // was das Auge ausgeblendet hat – nur das kommt beim Einblenden wieder
const indsHidden = () => view.indicators.list.length > 0 && view.indicators.list.every((i) => !i.visible);
function hideIndicators(on) {
  let list = view.indicators.list.filter((i) => i.visible === on);
  if (!on && list.some((i) => hiddenInds?.has(i.id))) list = list.filter((i) => hiddenInds.has(i.id));
  hiddenInds = on ? new Set(list.map((i) => i.id)) : null;
  for (const i of [...list]) view.indicators.toggle(i.id);
  renderToolbar();
}

// Papierkorb: Zeichnungen, Indikatoren oder beides
function clearChart(what) {
  const nd = what !== 'inds' ? drawings.items.length : 0, ni = what !== 'draws' ? view.indicators.list.length : 0;
  if (!nd && !ni) return;
  const ask = !ni ? t('Alle {n} Zeichnungen von {s} löschen?', { n: nd, s: state.symbol })
    : !nd ? t('Alle {n} Indikatoren entfernen?', { n: ni })
      : t('Alle {n} Zeichnungen von {s} und alle {i} Indikatoren entfernen?', { n: nd, s: state.symbol, i: ni });
  if (!confirm(ask)) return;
  if (nd) drawings.clearAll();
  for (const i of ni ? [...view.indicators.list] : []) view.indicators.remove(i.id);
}

const ARROW = '<svg viewBox="0 0 8 12" width="6" height="10" aria-hidden="true"><path d="M2 2l4 4-4 4" fill="none" stroke="currentColor" stroke-width="1.200" stroke-linecap="round" stroke-linejoin="round"/></svg>';
let lockShown = ''; // Stand des Schlosses in der Leiste (syncLock)
const lockState = () => `${drawings.items.length > 0}${drawings.allLocked}`;

function renderToolbar() {
  const nodes = [];
  /** Knopf: run = Klick, menu = [Einträge, Auswahl] (Pfeil rechts am Rand oder Rechtsklick). */
  const add = ({ icon, title, on = false, run, menu, cls = '' }) => {
    const wrap = document.createElement('div');
    wrap.className = `tool ${cls}`.trim();
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.innerHTML = icon;
    btn.title = title;
    btn.classList.toggle('active', on);
    wrap.append(btn);
    const show = menu && ((e) => {
      e?.preventDefault();
      e?.stopPropagation();
      wrap.classList.add('open');
      openMenu(toolMenu, wrap, ...menu());
    });
    btn.addEventListener('click', run || show);
    if (show) {
      const more = document.createElement('button');
      more.type = 'button';
      more.className = 'more';
      more.title = t('Weitere Werkzeuge');
      more.innerHTML = ARROW;
      more.addEventListener('click', show);
      btn.addEventListener('contextmenu', show);
      wrap.append(more);
    }
    nodes.push(wrap);
  };
  const line = () => nodes.push(document.createElement('hr'));

  // ---- Zeichenwerkzeuge: der Knopf zeigt das zuletzt benutzte Werkzeug seiner Gruppe
  GROUPS.forEach((g, gi) => {
    const tools = g.filter((x) => !x.startsWith('#'));
    const current = tools.includes(groupChoice[gi]) ? groupChoice[gi] : tools[0];
    const m = toolMeta(current);
    // Options-Levels hält man nicht in der Hand, sie erscheinen sofort im Chart: der Knopf öffnet nur das Menü
    const instant = !!OPT_TOOLS[current];
    add({
      icon: instant ? BAR.options : toolIcon(current, m.icon),
      title: instant ? t(GROUP_NAMES[gi]) : m.label + (m.kbd ? ` (${m.kbd})` : ''),
      on: gi === 0 ? drawings.tool === 'cursor' && !rangeTools.mode : drawings.tool === current,
      run: instant ? null : () => { rangeTools.cancel(); pickTool(gi, current); },
      menu: () => [g.map((x) => (x.startsWith('#') ? { header: t(x.slice(1)) } : {
        id: x, label: toolMeta(x).label, icon: toolIcon(x, toolMeta(x).icon), kbd: toolMeta(x).kbd, active: !instant && x === current,
        star: { on: () => drawFavs.has(x), toggle: () => drawFavs.toggle(x), title: t('Favorit') },
      })), (it) => {
        rangeTools.cancel();
        groupChoice[gi] = it.id;
        store.set('toolGroups2', groupChoice);
        if (gi === 0) renderToolbar();
        pickTool(gi, it.id);
      }],
    });
  });
  line();

  // ---- Auswerten, messen, vergrößern
  add({ icon: BAR.range, title: t('Bereich auswerten: Anfang und Ende im Chart wählen'), on: rangeTools.mode === 'range', run: pickRange('range') });
  add({ icon: BAR.ruler, title: t('Lineal: Abstand im Chart messen'), on: rangeTools.mode === 'ruler', run: pickRange('ruler') });
  add({ icon: BAR.zoomIn, title: t('Vergrößern: Ausschnitt im Chart aufziehen'), on: rangeTools.mode === 'zoom', run: pickRange('zoom') });
  if (rangeTools.canZoomBack) add({ icon: BAR.zoomOut, title: t('Verkleinern: zurück zum vorigen Ausschnitt'), run: () => rangeTools.zoomBack() });
  line();

  // ---- Helfer beim Zeichnen
  const weak = drawings.magnetMode === 'weak';
  add({
    icon: weak || !drawings.magnet ? BAR.magnet : BAR.magnetStrong,
    title: t('Magnet: Zeichnungen rasten an Eröffnung, Hoch, Tief oder Schluss ein'),
    on: drawings.magnet,
    run: () => drawings.setMagnet(!drawings.magnet),
    menu: () => [[
      { id: 'weak', label: t('Schwacher Magnet'), icon: BAR.magnet, active: drawings.magnet && weak, title: t('Schwacher Magnet: rastet nur in der Nähe von Eröffnung, Hoch, Tief oder Schluss ein') },
      { id: 'strong', label: t('Starker Magnet'), icon: BAR.magnetStrong, active: drawings.magnet && !weak, title: t('Starker Magnet: rastet immer an Eröffnung, Hoch, Tief oder Schluss ein') },
    ], (it) => (it.active ? drawings.setMagnet(false) : drawings.setMagnetMode(it.id))],
  });
  add({
    icon: drawings.stayInTool ? BAR.stayOn : BAR.stay,
    title: t('Zeichenmodus beibehalten (mehrere Zeichnungen hintereinander)'),
    on: !!drawings.stayInTool,
    run: () => {
      drawings.stayInTool = !drawings.stayInTool;
      renderToolbar();
    },
  });
  lockShown = lockState();
  add({
    icon: drawings.allLocked ? BAR.locked : BAR.unlocked,
    title: drawings.allLocked ? t('Alle Zeichnungen entsperren') : t('Alle Zeichnungen sperren'),
    on: drawings.allLocked,
    run: () => (drawings.items.length ? drawings.setAllLocked(!drawings.allLocked) : notify(t('Noch keine Zeichnungen auf diesem Symbol.'))),
  });
  const noDraws = drawings.hidden, noInds = indsHidden();
  add({
    icon: noDraws || noInds ? BAR.eyeOff : BAR.eye,
    title: noDraws || noInds ? t('Alles wieder einblenden') : t('Zeichnungen ausblenden'),
    on: noDraws || noInds,
    run: () => {
      if (noInds) hideIndicators(false);
      drawings.setHidden(!noDraws && !noInds);
    },
    menu: () => [[
      { id: 'draws', label: noDraws ? t('Zeichnungen einblenden') : t('Zeichnungen ausblenden'), active: noDraws },
      { id: 'inds', label: noInds ? t('Indikatoren einblenden') : t('Indikatoren ausblenden'), active: noInds, disabled: !view.indicators.list.length },
      { id: 'all', label: noDraws && noInds ? t('Alles wieder einblenden') : t('Beides ausblenden'), active: noDraws && noInds, disabled: !view.indicators.list.length },
    ], (it) => {
      const all = noDraws && noInds;
      if (it.id !== 'draws' && (it.id === 'inds' || noInds === all)) hideIndicators(!noInds);
      if (it.id !== 'inds' && (it.id === 'draws' || noDraws === all)) drawings.setHidden(!noDraws);
    }],
  });
  line();

  add({
    icon: BAR.trash,
    title: t('Alle Zeichnungen dieses Symbols löschen'),
    run: () => (drawings.items.length ? clearChart('draws') : notify(t('Noch keine Zeichnungen auf diesem Symbol.'))),
    menu: () => {
      const nd = drawings.items.length, ni = view.indicators.list.length;
      return [[
        { id: 'draws', label: t('Zeichnungen entfernen ({n})', { n: nd }), disabled: !nd },
        { id: 'inds', label: t('Indikatoren entfernen ({n})', { n: ni }), disabled: !ni },
        { id: 'all', label: t('Zeichnungen und Indikatoren entfernen'), disabled: !nd || !ni },
      ], (it) => clearChart(it.id)];
    },
  });

  // ---- ganz unten: Leiste mit den Lieblingswerkzeugen
  const favOn = drawFavs.bar && drawFavs.list.length > 0;
  add({
    icon: favOn ? BAR.starOn : BAR.star,
    title: favOn ? t('Leiste mit Lieblingswerkzeugen ausblenden') : t('Leiste mit Lieblingswerkzeugen einblenden'),
    on: favOn,
    cls: 'fav',
    run: () => {
      drawFavs.bar = !favOn;
      if (!favOn && !drawFavs.list.length) notify(t('Noch keine Favoriten: Öffne das Menü eines Werkzeugs (kleiner Pfeil rechts am Knopf) und klicke dort auf den Stern.'));
    },
  });
  const bar = $('toolbar'), top = bar.scrollTop;
  bar.replaceChildren(...nodes);
  bar.scrollTop = top;
}
/** Schloss und Papierkorb nachziehen, wenn Zeichnungen dazukommen, verschwinden oder einzeln gesperrt werden. */
const syncLock = () => { if (lockState() !== lockShown) renderToolbar(); };
drawings.on('saved', syncLock);
drawings.on('selection', syncLock);
rangeTools.on('mode', () => renderToolbar());
rangeTools.on('zoom', () => renderToolbar());
view.on('indicators', () => { if (toolMenu.hidden) renderToolbar(); });
drawFavs.on('change', () => { if (toolMenu.hidden) renderToolbar(); });

// Fadenkreuz als Magnet: nur wenn der Magnet an ist UND ein Zeichenwerkzeug in der Hand ist
const syncCrosshairMagnet = () => view.setCrosshairMagnet(drawings.magnet && drawings.magnetMode !== 'weak' && drawings.tool !== 'cursor');
drawings.on('tool', syncCrosshairMagnet);
drawings.on('magnet', syncCrosshairMagnet);
syncCrosshairMagnet();
drawings.on('tool', (tool) => {
  if (tool !== 'cursor') rangeTools.cancel();
  // per Tastenkürzel gewähltes Werkzeug wird zum sichtbaren Werkzeug seiner Gruppe
  const gi = GROUPS.findIndex((g) => g.includes(tool));
  if (gi > 0 && groupChoice[gi] !== tool) {
    groupChoice[gi] = tool;
    store.set('toolGroups2', groupChoice);
  }
  renderToolbar();
});
drawings.on('magnet', renderToolbar);
drawings.on('hidden', renderToolbar);
renderToolbar();

// ==================================================================== Auswahl-Leiste
// Schwebende Leiste über einer ausgewählten Zeichnung: Griff, Klonen, Einstellungen, Sperren, Löschen, Mehr.
// Erscheint beim Anklicken einer Zeichnung und verschwindet beim Klick ins leere Chart.
const SEL_ICO = {
  "grip": "<svg viewBox=\"0 0 12 18\" width=\"10\" height=\"16\"><g fill=\"currentColor\"><circle cx=\"3\" cy=\"4\" r=\"1.3\"/><circle cx=\"9\" cy=\"4\" r=\"1.3\"/><circle cx=\"3\" cy=\"9\" r=\"1.3\"/><circle cx=\"9\" cy=\"9\" r=\"1.3\"/><circle cx=\"3\" cy=\"14\" r=\"1.3\"/><circle cx=\"9\" cy=\"14\" r=\"1.3\"/></g></svg>",
  "clone": "<svg viewBox=\"0 0 28 28\" width=\"22\" height=\"22\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.5\"><rect x=\"5\" y=\"5\" width=\"7\" height=\"7\" rx=\"1.5\"/><rect x=\"16\" y=\"5\" width=\"7\" height=\"7\" rx=\"1.5\"/><rect x=\"5\" y=\"16\" width=\"7\" height=\"7\" rx=\"1.5\"/><path d=\"M19.5 15.5v8M15.5 19.5h8\" stroke-linecap=\"round\"/></svg>",
  "pen": "<svg viewBox=\"0 0 28 28\" width=\"22\" height=\"22\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.5\" stroke-linejoin=\"round\"><path d=\"M17.5 5.5l5 5L11 22H6v-5z\"/><path d=\"M15 8l5 5\"/><path d=\"M5 25.5h18\" stroke=\"var(--c)\" stroke-width=\"3\"/></svg>",
  "gear": "<svg viewBox=\"0 0 24 24\" width=\"20\" height=\"20\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.5\" stroke-linejoin=\"round\"><path d=\"M19.27 9.79L21.77 9.86L21.77 14.14L19.27 14.21A7.6 7.6 0 0 1 18.70 15.58L20.42 17.39L17.39 20.42L15.58 18.70A7.6 7.6 0 0 1 14.21 19.27L14.14 21.77L9.86 21.77L9.79 19.27A7.6 7.6 0 0 1 8.42 18.70L6.61 20.42L3.58 17.39L5.30 15.58A7.6 7.6 0 0 1 4.73 14.21L2.23 14.14L2.23 9.86L4.73 9.79A7.6 7.6 0 0 1 5.30 8.42L3.58 6.61L6.61 3.58L8.42 5.30A7.6 7.6 0 0 1 9.79 4.73L9.86 2.23L14.14 2.23L14.21 4.73A7.6 7.6 0 0 1 15.58 5.30L17.39 3.58L20.42 6.61L18.70 8.42A7.6 7.6 0 0 1 19.27 9.79Z\"/><circle cx=\"12\" cy=\"12\" r=\"3.2\"/></svg>",
  "edit": "<svg viewBox=\"0 0 28 28\" width=\"22\" height=\"22\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.5\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M5 9V6.500h13V9M11.500 6.500V21M9 21h5\"/><path d=\"M17 21.500l6.500-6.500\"/><path d=\"M16.500 23.500l.500-2 5.700-5.700 1.500 1.500-5.700 5.700z\"/></svg>",
  "link": "<svg viewBox=\"0 0 28 28\" width=\"22\" height=\"22\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.5\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M12 7H7.500A1.500 1.500 0 006 8.500v12A1.500 1.500 0 007.500 22h12a1.500 1.500 0 001.500-1.500V16M15.500 6H22v6.500M22 6l-9 9\"/></svg>",
  "lock": "<svg viewBox=\"0 0 28 28\" width=\"22\" height=\"22\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.5\"><rect x=\"7\" y=\"12\" width=\"14\" height=\"11\" rx=\"2\"/><path d=\"M10 12V9a4 4 0 018 0v3\"/></svg>",
  "unlock": "<svg viewBox=\"0 0 28 28\" width=\"22\" height=\"22\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.5\"><rect x=\"7\" y=\"12\" width=\"14\" height=\"11\" rx=\"2\"/><path d=\"M10 12V9a4 4 0 017.6-1.7\"/></svg>",
  "trash": "<svg viewBox=\"0 0 28 28\" width=\"22\" height=\"22\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.5\"><path d=\"M6 8h16M11 8V5h6v3M8 8l1 15h10l1-15\"/></svg>",
  "more": "<svg viewBox=\"0 0 28 28\" width=\"22\" height=\"22\" fill=\"currentColor\"><circle cx=\"7\" cy=\"14\" r=\"1.8\"/><circle cx=\"14\" cy=\"14\" r=\"1.8\"/><circle cx=\"21\" cy=\"14\" r=\"1.8\"/></svg>"
};
const selPop = document.createElement('div'); // Einstellungen (Farbe, Linie)
selPop.className = 'sel-pop';
selPop.hidden = true;
$('selBar').after(selPop);
const selMenu = document.createElement('div');
selMenu.className = 'menu';
selMenu.hidden = true;
document.body.append(selMenu);

/** Name des Knopfs, der den Inhalt einer Zeichnung ändert (null: hat keinen eigenen Inhalt). */
const EDIT_LABEL = (d) => {
  const def = TOOLS[d.type];
  return !def?.edit ? null : def.edit === 'text' ? t('Text bearbeiten') : d.type === 'image' ? t('Bild austauschen') : def.pick ? t('Austauschen') : t('Inhalt bearbeiten');
};

function renderSelBar(d) {
  const bar = $('selBar');
  if (!d) {
    bar.hidden = true;
    selPop.hidden = true;
    selMenu.hidden = true;
    return;
  }
  bar.hidden = false;
  bar.innerHTML = [
    `<span class="grip" data-act="grip" title="${t('Leiste verschieben')}">${SEL_ICO.grip}</span>`,
    TOOLS[d.type]?.noColor ? '' : `<button data-act="color" class="sel-color" style="--c:${escapeHtml(d.color || '#787b86')}" title="${t('Farbe')}">${SEL_ICO.pen}</button>`,
    EDIT_LABEL(d) ? `<button data-act="edit" title="${EDIT_LABEL(d)}">${d.type === 'image' ? TOOLS.image.icon : TOOLS[d.type].pick ? TOOLS.emoji.icon : SEL_ICO.edit}</button>` : '',
    linkOf(d) ? `<button data-act="link" title="${t('Link öffnen')}">${SEL_ICO.link}</button>` : '',
    `<button data-act="clone" title="${t('Duplizieren')}">${SEL_ICO.clone}</button>`,
    `<button data-act="settings" class="${selPop.hidden ? '' : 'on'}" title="${t('Einstellungen')}">${SEL_ICO.gear}</button>`,
    `<button data-act="lock" class="${d.locked ? 'on' : ''}" title="${d.locked ? t('Entsperren') : t('Sperren')}">${d.locked ? SEL_ICO.lock : SEL_ICO.unlock}</button>`,
    // Kursalarm an Linien (alerts.js): Glocke an = Alarm aktiv
    drawingAlertable(d) ? `<button data-act="alert" class="sel-alert${hasDrawingAlert(d) ? ' on' : ''}" title="${hasDrawingAlert(d) ? t('Alarm an dieser Linie entfernen') : t('Alarm, wenn der Kurs diese Linie kreuzt')}">${ALERT_BELL}</button>` : '',
    `<button data-act="delete" title="${t('Löschen (Entf)')}">${SEL_ICO.trash}</button>`,
    `<button data-act="more" title="${t('Mehr')}">${SEL_ICO.more}</button>`,
  ].join('');
  placeSelBar();
  if (!selPop.hidden) renderSelPop(d);
}

/** Leiste an der gemerkten Stelle (oder oben in der Mitte) halten, innerhalb des Charts. */
function placeSelBar() {
  const bar = $('selBar');
  const host = bar.parentElement.getBoundingClientRect();
  const pos = store.get('selBarPos', null);
  const w = bar.offsetWidth, h = bar.offsetHeight;
  const x = pos ? pos.x : (host.width - w) / 2;
  const y = pos ? pos.y : 10;
  bar.style.left = Math.max(4, Math.min(x, host.width - w - 4)) + 'px';
  bar.style.top = Math.max(4, Math.min(y, host.height - h - 4)) + 'px';
  selPop.style.left = bar.style.left;
  selPop.style.top = parseFloat(bar.style.top) + h + 6 + 'px';
}

function renderSelPop(d) {
  const parts = COLORS.map((c) => `<button class="swatch${d.color === c ? ' active' : ''}" data-color="${c}" style="background:${c}" title="${t('Farbe')}"></button>`);
  parts.push('<span class="sep"></span>');
  const size = sizesOf(d.type);
  parts.push(`<select data-k="width" title="${t(size ? size[0] : 'Linienstärke')}">${[1, 2, 3, 4].map((w) => `<option value="${w}"${d.width === w ? ' selected' : ''}>${size ? size[1](w) : w} px</option>`).join('')}</select>`);
  if (!size) parts.push(`<select data-k="style" title="${t('Linienart')}"><option value="solid"${d.style === 'solid' ? ' selected' : ''}>───</option><option value="dashed"${d.style === 'dashed' ? ' selected' : ''}>- - -</option><option value="dotted"${d.style === 'dotted' ? ' selected' : ''}>·····</option></select>`);
  parts.push('<span class="sep"></span>');
  if (EDIT_LABEL(d)) parts.push(`<button class="icon-btn small" data-act="edit" title="${EDIT_LABEL(d)}">✎</button>`);
  selPop.innerHTML = parts.join('');
}
drawings.on('selection', renderSelBar);
$('selBar').addEventListener('click', (e) => {
  const btn = e.target.closest('[data-act]');
  const act = btn?.dataset.act;
  const d = drawings.selected;
  if (!d) return;
  if (act === 'delete') drawings.removeSelected();
  else if (act === 'alert') {
    toggleDrawingAlert(d);
    renderSelBar(drawings.selected);
  } else if (act === 'clone') drawings.cloneSelected();
  else if (act === 'lock') drawings.toggleLockSelected();
  else if (act === 'edit') drawings.edit(d, { anchor: btn });
  else if (act === 'link') window.open(linkOf(d), '_blank', 'noopener,noreferrer');
  else if (act === 'color') {
    // Palette: erste Änderung legt einen Rückgängig-Schritt an, weitere nicht
    let first = true;
    openColorPicker(btn, d.color, (v) => {
      if (v === drawings.selected?.color) return;
      drawings.styleSelected({ color: v }, first);
      first = false;
    });
  } else if (act === 'settings') {
    selPop.hidden = true;
    drawings.openSettings();
  } else if (act === 'more') {
    openMenu(selMenu, btn, [
      { id: 'settings', label: t('Einstellungen …') },
      { id: 'clone', label: t('Duplizieren') },
      { id: 'front', label: t('In den Vordergrund') },
      { id: 'back', label: t('In den Hintergrund') },
      { id: 'lock', label: d.locked ? t('Entsperren') : t('Sperren') },
      ...(drawingAlertable(d) ? [{ id: 'alert', label: hasDrawingAlert(d) ? t('Alarm an dieser Linie entfernen') : t('Alarm, wenn der Kurs diese Linie kreuzt') }] : []),
      ...(EDIT_LABEL(d) ? [{ id: 'edit', label: EDIT_LABEL(d) }] : []),
      { id: 'delete', label: t('Löschen (Entf)') },
    ], (it) => {
      if (it.id === 'settings') drawings.openSettings();
      else if (it.id === 'clone') drawings.cloneSelected();
      else if (it.id === 'front') drawings.orderSelected(true);
      else if (it.id === 'back') drawings.orderSelected(false);
      else if (it.id === 'lock') drawings.toggleLockSelected();
      else if (it.id === 'alert') { toggleDrawingAlert(d); renderSelBar(drawings.selected); }
      else if (it.id === 'edit') drawings.edit(drawings.selected, { anchor: btn });
      else if (it.id === 'delete') drawings.removeSelected();
    });
  }
});
selPop.addEventListener('click', (e) => {
  const sw = e.target.closest('[data-color]');
  if (sw) return drawings.styleSelected({ color: sw.dataset.color });
  if (e.target.closest('[data-act]')?.dataset.act === 'edit') drawings.edit();
});
selPop.addEventListener('change', (e) => {
  const k = e.target.dataset.k;
  if (k) drawings.styleSelected({ [k]: k === 'width' ? Number(e.target.value) : e.target.value });
});
// Leiste am Griff verschieben (Position wird gemerkt)
$('selBar').addEventListener('pointerdown', (e) => {
  if (!e.target.closest('[data-act="grip"]')) return;
  e.preventDefault();
  const bar = $('selBar');
  const host = bar.parentElement.getBoundingClientRect();
  const off = { x: e.clientX - bar.offsetLeft, y: e.clientY - bar.offsetTop };
  bar.setPointerCapture(e.pointerId);
  const move = (ev) => {
    store.set('selBarPos', { x: ev.clientX - off.x, y: ev.clientY - off.y });
    placeSelBar();
  };
  const up = () => {
    bar.removeEventListener('pointermove', move);
    bar.removeEventListener('pointerup', up);
  };
  bar.addEventListener('pointermove', move);
  bar.addEventListener('pointerup', up);
  void host;
});

// ==================================================================== Rückgängig
function renderHistory() {
  $('undoBtn').disabled = !drawings.undoStack.length;
  $('redoBtn').disabled = !drawings.redoStack.length;
}
drawings.on('history', renderHistory);
$('undoBtn').addEventListener('click', () => drawings.undo());
$('redoBtn').addEventListener('click', () => drawings.redo());

// ==================================================================== Screenshot / Vollbild
$('shotBtn').addEventListener('click', () => {
  const url = view.chart.takeScreenshot(true).toDataURL('image/png');
  const name = `${state.symbol.replace(':', '_')}_${tfLabel(state.tf)}_${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.png`;
  // Handy/Tablet: über das Teilen-Blatt (Fotos sichern, WhatsApp, AirDrop …); sonst wie bisher herunterladen
  if (phoneMq.matches && shareImage(url, name, `${state.symbol.split(':').pop()} · ${tfLabel(state.tf)}`)) return;
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
});
$('fullBtn').addEventListener('click', () => {
  // zweimal schnell getippt oder vom Browser abgelehnt: kein Fehler
  const p = document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.();
  p?.catch?.(() => {});
});

// ==================================================================== Tastatur
document.addEventListener('keydown', (e) => {
  const typing = e.target.closest('input, select, textarea') || !$('searchDialog').hidden || !$('indDialog').hidden || !$('settingsDialog').hidden || !$('tabDialog').hidden || !$('hub').hidden || !ePanel.hidden;
  if (typing) return;
  const ctrl = e.ctrlKey || e.metaKey;
  if (ctrl && e.key.toLowerCase() === 'z') {
    e.preventDefault();
    return e.shiftKey ? drawings.redo() : drawings.undo();
  }
  if (ctrl && e.key.toLowerCase() === 'y') {
    e.preventDefault();
    return drawings.redo();
  }
  if (e.altKey && !ctrl && e.key.toLowerCase() === 'r') {
    e.preventDefault();
    view.resetView();
    return drawings.changed();
  }
  if (e.altKey && !ctrl) {
    const map = { t: 'trend', h: 'hline', j: 'hray', v: 'vline', c: 'crossline', f: 'fib' };
    const tool = map[e.key.toLowerCase()];
    if (tool) {
      e.preventDefault();
      return drawings.setTool(tool);
    }
  }
  if (e.key === 'Escape') return replay.selecting ? undefined : drawings.cancel();
  if (e.key === 'Enter' && drawings.openEnd) { // Linienzug, Pinsel: fertig
    e.preventDefault();
    return drawings.finish();
  }
  if (e.key === 'Delete' || e.key === 'Backspace') {
    if (drawings.selected) {
      e.preventDefault();
      drawings.removeSelected();
    }
    return;
  }
  // Einfach lostippen öffnet die Symbolsuche
  if (!ctrl && !e.altKey && e.key.length === 1 && /[a-z0-9]/i.test(e.key)) {
    e.preventDefault();
    openSearch('chart', e.key);
  }
});

// ==================================================================== Schnittstelle für die Elliott-Engine
window.fakeView = {
  compare,
  /** points: [{ time (UTC-Sekunden), price, label, projected }] */
  drawWaves: (points, options) => drawings.setWaves(points, options),
  clearWaves: () => drawings.setWaves(null),
  get bars() { return view.bars.slice(); },
  get symbol() { return state.symbol; },
  get timeframe() { return state.tf; },
  get session() { return state.active; },
  load,
  elliott,
  replay,
  paper,
  hub,
  view,
};

renderTimeframes();
initMobile({
  watchlist,
  // Ziehen zum Aktualisieren in der Handy-Watchlist: Kurse neu holen (wartet kurz auf die ersten neuen Kurse)
  refreshQuotes: () => new Promise((ok) => {
    const t0 = setTimeout(() => { off(); ok(); }, 2500);
    const off = live.on('quote', () => { clearTimeout(t0); off(); setTimeout(ok, 150); });
    live.refreshQuotes();
  }),
  // Zeit-Knopf unten: hoch/runter wischen dreht durch die Zeiteinheiten (dieselben wie im Menü)
  timeframes: {
    list: () => [...new Set([...TF_MENU_GROUPS.filter((g) => g.id !== 'S' || secondsOk).flatMap((g) => g.tfs), ...customTfs(), state.tf])]
      .sort((a, b) => TF_SECONDS[a] - TF_SECONDS[b]),
    current: () => state.tf,
    label: tfLabel,
    pick: (tf) => load(state.symbol, tf),
    closeMenu: closeTfMenu,
  },
  // Handy: Handelszeit direkt im Blatt „Handelszeiten und Daten“ (Kopf im Chart) wechseln
  session: { options: SESSION_OPTS, wanted: () => state.session, active: () => state.active, set: setSession },
  // Zeichenwerkzeuge für das Handy-Blatt: Gruppen, Name/Symbol, wählen, aktueller Zeiger
  tools: {
    groups: GROUPS,
    meta: toolMeta,
    icon: (id) => toolIcon(id, toolMeta(id).icon),
    drawings,
    cursor: () => groupChoice[0] || GROUPS[0][0],
    pick(id) {
      const gi = GROUPS.findIndex((g) => g.includes(id));
      if (gi < 0) return;
      if (gi === 0) {
        groupChoice[0] = id;
        store.set('toolGroups2', groupChoice);
        renderToolbar();
      }
      pickTool(gi, id);
    },
    clearAll() {
      if (drawings.items.length && confirm(t('Alle {n} Zeichnungen von {s} löschen?', { n: drawings.items.length, s: state.symbol }))) drawings.clearAll();
    },
    toggleStay() {
      drawings.stayInTool = !drawings.stayInTool;
      renderToolbar();
    },
  },
});
renderHistory();
load().finally(() => dispatchEvent(new Event("fv-ready"))); // Startbildschirm ausblenden
setTimeout(() => claimPush().catch(() => {}), 5000); // Mitteilungen dieses Geräts gehören zu dieser Anmeldung

// ==================================================================== Änderungen von Claude (remote.js)
/** Handy: der Chart liegt unter Watchlist und Märkten – nach vorn holen. */
function showChart() {
  trading.giveWay();
  if (hub.isOpen()) hub.close();
  const tab = phoneMq.matches && document.querySelector('#mTabs [data-tab="chart"]');
  if (tab && !tab.classList.contains('active')) tab.click();
}
/** Warten, bis das gewählte Symbol geladen ist (höchstens 20 Sekunden). */
async function chartReady() {
  for (let i = 0; i < 80; i++) {
    if (view.bars.length && view.symbol === state.symbol && view.tf === state.tf && !$('message').textContent) return true;
    await new Promise((ok) => setTimeout(ok, 250));
  }
  return false;
}
/** Zu einem Zeitpunkt springen; reicht der Chart nicht so weit zurück, werden ältere Kerzen geholt. */
async function goToTime(sec) {
  if (!(await chartReady())) return;
  for (let i = 0; i < 4 && sec < ownBars()[0].time; i++) {
    const b = ownBars(), per = Math.max(1, (b.at(-1).time - b[0].time) / (b.length - 1));
    const count = Math.min(MAX_BARS, Math.ceil(b.length + ((b[0].time - sec) / per) * 1.1 + 300));
    if (state.ext || count <= (state.requested || 0)) break;
    await loadOlder(count).catch(() => {});
  }
  const l = view.timeToLogical(sec), r = view.visibleRange, span = Math.max(40, Math.min(400, r ? r.to - r.from : 180));
  view.showLogical(l - span / 2, l + span / 2);
}
const applyChart = (keys) => {
  const session = keys.has('session') ? store.get('session', 'regular') : state.session, other = session !== state.session;
  state.session = session;
  showChart();
  const symbol = keys.has('symbol') ? store.get('symbol', state.symbol) : state.symbol, tf = keys.has('tf') ? store.get('tf', state.tf) : state.tf;
  if (symbol !== state.symbol || tf !== state.tf || other || !view.bars.length) load(symbol, tf); // sonst ist es schon zu sehen
};
let replayWish = 0;
const applyElliott = () => {
  const on = !!store.get('elliott.on', false);
  elliott.opts = { ...ELLIOTT_DEFAULTS, ...store.get('elliott.opts', {}) };
  if (on !== elliott.enabled) elliott.setEnabled(on);
  else if (on) elliott.run(true);
};
const applyMagnet = () => {
  drawings.magnet = !!store.get('magnet', false);
  drawings.magnetMode = store.get('magnetMode', 'strong');
  drawings.emit('magnet', drawings.magnet);
};
initRemote({
  who: currentUser,
  apply: {
    symbol: applyChart, tf: applyChart, session: applyChart,
    customTfs: () => renderTimeframes(),
    chartType() {
      if (view.type === store.get('chartType', 'candles')) return;
      view.setType(store.get('chartType', 'candles'));
      renderChartTypeBtn();
      drawings.changed();
    },
    indicators() {
      indsFromStore = true;
      try {
        view.indicators.clear();
        loadIndicators();
        view.emit('indicators'); // auch wenn jetzt keiner mehr da ist
      } finally { indsFromStore = false; }
      view.renderLegends();
      drawings.changed();
    },
    theme: () => setTheme(store.get('theme', null)),
    lang: () => setLang(store.get('lang', lang)), // lädt die Seite in der neuen Sprache
    symbolSettings(keys) {
      const old = symSettings;
      symSettings = { ...SYM_DEFAULTS, ...store.get('symbolSettings', {}) };
      view.setSymbolSettings(symSettings);
      if (view.sessionBg) view.setSessionBackground({ ...view.sessionBg, pre: hexA(symSettings.preColor, symSettings.bgOpacity), post: hexA(symSettings.postColor, symSettings.bgOpacity) });
      extPrice.update();
      drawings.changed();
      if (old.adjustDiv !== symSettings.adjustDiv && !['symbol', 'tf', 'session'].some((k) => keys.has(k))) load(state.symbol, state.tf);
    },
    chartEvents: () => chartEvents.setOptions(store.get('chartEvents', {})),
    'hub.cal'() {
      dispatchEvent(new Event(CAL_EVENT));
      if (hub.isOpen() && store.get('hub.tab') === 'calendar') hub.show('calendar');
    },
    compare: () => compare.reload(),
    'elliott.on': applyElliott, 'elliott.opts': applyElliott,
    magnet: applyMagnet, magnetMode: applyMagnet,
    drawFavs: () => drawFavs.emit('change'), drawFavBar: () => drawFavs.emit('change'),
    wlWide: () => watchlist.setWide(!!store.get('wlWide', false)),
    wlAutoGroup: () => watchlist.setAutoGroup(!!store.get('wlAutoGroup', true)),
    panel() {
      const open = !!store.get('panel', true);
      if (!isDrawer() && !phoneMq.matches && open === $('app').classList.contains('no-panel')) $('panelBtn').click();
    },
    watchlists() { // andere Liste geöffnet (der Inhalt der Listen kommt von selbst an)
      const i = store.get('watchlists', null)?.current;
      if (Number.isInteger(i) && i !== watchlist.current && watchlist.lists[i]) watchlist.switchList(i);
    },
  },
  commands: {
    goto(a) { closeAlerts(); showChart(); goToTime(Number(a.time)); },
    show(a) {
      if (a.section === 'alerts') return openAlerts();
      closeAlerts(); // läge sonst davor
      if (a.section === 'chart') return showChart();
      if (a.section === 'paper') { showChart(); return trading.open(); }
      trading.giveWay();
      hub.show(a.section, a.symbol ? { symbol: a.symbol } : {});
    },
    async replay(a) {
      const nr = ++replayWish; // inzwischen etwas Neueres verlangt (z. B. beenden): das gilt
      showChart();
      if (a.stop) return void ((replay.active || replay.selecting) && replay.exit());
      if (!(await chartReady()) || nr !== replayWish) return;
      if (replay.active) replay.exit();
      await goToTime(Number(a.time));
      if (nr !== replayWish) return;
      drawings.setTool('cursor');
      replay.startAt(Number(a.time));
    },
  },
});
