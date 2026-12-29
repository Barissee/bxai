// Watchlist: mehrere Listen, Live-Kurse, Sortierung, Notizen, Fußleiste zum aktiven Symbol
// und Detailbereich (Doppelklick auf ein Symbol oder Knopf in der Fußleiste).
import { Emitter, store, fmtNum, fmtBig, priceDigits, escapeHtml, colorFor, openMenu, debounce, phoneMq, mouseMq, velocityTracker, IOS_EASE, haptic, shareSymbol } from './util.js';
import { contextMenu } from './ctxmenu.js';
import { t } from './i18n.js';
import { isShut, lastPriceAt, quietMin, streams } from './hours.js';

// Kurswechsel: Kurs-Zelle blitzt kurz grün/rot auf (Web Animations, ohne Layout-Neuberechnung)
const calmMotion = matchMedia('(prefers-reduced-motion: reduce)');
function flashTick(el, dir) {
  if (calmMotion.matches || document.hidden || !el.animate) return;
  const c = dir === 'down' ? 'rgb(242 54 69 / .22)' : 'rgb(8 153 129 / .24)';
  el.animate([{ backgroundColor: c }, { backgroundColor: 'transparent' }], { duration: 700, easing: 'ease-out' });
}

const DEFAULT_LIST = [
  'BINANCE:BTCUSDT', 'BINANCE:ETHUSDT', 'NASDAQ:AAPL', 'NASDAQ:NVDA', 'NASDAQ:TSLA',
  'XETR:DAX', 'TVC:DXY', 'FX:EURUSD', 'OANDA:XAUUSD',
];

const SESSION = {
  pre_market: { cls: 'pre', label: t('Vorbörslich') },
  post_market: { cls: 'post', label: t('Nachbörslich') },
  out_of_session: { cls: 'closed', label: t('Markt geschlossen') },
  holiday: { cls: 'closed', label: t('Feiertag') },
  night: { cls: 'night', label: t('Nachthandel') }, // US-Aktien 20:00–04:00 New Yorker Zeit (Overnight)
};
// Mond: Kurs im Nachthandel (lila), zwischen Nachbörse und Vorbörse
const NIGHT_ICON = '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M20 14.5A8.5 8.5 0 019.5 4a8.5 8.5 0 1010.5 10.5z"/></svg>';
const NIGHT_POLL_MS = 60_000;
const OPEN_PHASE = /^(market|pre_market|post_market)$/;
// Letzte Kurse für den schnellen Start (localStorage dieses Geräts)
const SNAP_KEY = 'bx.lastQuotes';
const SNAP_FIELDS = ['lp', 'ch', 'chp', 'description', 'short_name', 'logoid', 'base-currency-logoid', 'currency-logoid', 'currency_code', 'type', 'exchange', 'pricescale', 'minmov', 'update_mode'];
const FLUSH_MS = 100, FLUSH_MS_PHONE = 300; // Kurse in der Liste höchstens so oft neu schreiben (ms)
/** Uhrzeit (Stunde) in New York – der Nachthandel läuft dort 20:00–04:00. */
const nyHour = (sec) => Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: '2-digit', hourCycle: 'h23' }).format(new Date(sec * 1000)));

// Sonnenaufgang: Kurs vor-/nachbörslich in der Handy-Watchlist (Farbe per CSS: orange vorbörslich, blau nachbörslich)
const EXT_ICON = '<svg viewBox="0 0 24 24" width="17" height="17" fill="currentColor" aria-hidden="true"><path d="M6.5 17a5.5 5.5 0 0111 0z"/><path d="M2.5 17h19" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M12 4.5v3M4.6 8.6l2.1 2.1M19.4 8.6l-2.1 2.1M1.8 13.5h2.8M19.4 13.5h2.8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" fill="none"/></svg>';

const ICON = {
  details: '<svg viewBox="0 0 24 24" width="18" height="18"><rect x="4" y="4" width="6.5" height="6.5" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.7"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.7"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.7"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.7"/></svg>',
  note: '<svg viewBox="0 0 24 24" width="18" height="18"><path d="M12 4H6a2 2 0 00-2 2v12a2 2 0 002 2h12a2 2 0 002-2v-6" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><path d="M17.5 3.5l3 3L12 15l-4 1 1-4z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>',
  more: '<svg viewBox="0 0 24 24" width="18" height="18"><circle cx="5" cy="12" r="1.6" fill="currentColor"/><circle cx="12" cy="12" r="1.6" fill="currentColor"/><circle cx="19" cy="12" r="1.6" fill="currentColor"/></svg>',
  trash: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 7h14M10 7V4.5h4V7M7 7l1 13h8l1-13M10.5 11v5.5M13.5 11v5.5"/></svg>',
  dots: '<svg viewBox="0 0 24 24" width="22" height="22"><circle cx="5.5" cy="12" r="1.8" fill="currentColor"/><circle cx="12" cy="12" r="1.8" fill="currentColor"/><circle cx="18.5" cy="12" r="1.8" fill="currentColor"/></svg>',
};

// Handy: Zeile nach links wischen -> zwei runde Knöpfe (Löschen, Menü). Breite der aufgedeckten Fläche:
const SWIPE_W = 128;
/** Nachkommastellen: Wirtschaftsdaten wie TradingView (pricescale, z. B. 3,70 %), sonst nach Kursgröße. */
const digitsOf = (q) => (q.type === 'economic' && q.pricescale >= 1 ? Math.round(Math.log10(q.pricescale)) : priceDigits(q.lp));
const isPhone = () => phoneMq.matches;
// Umsortieren: mit dem Finger halten und ziehen (#wireHold), mit der Maus wie gewohnt ziehen – auch in der iPad-Ansicht am PC
const dragByMouse = () => !isPhone() || mouseMq.matches;

const shortOf = (s) => s.split(':').pop();
// Gruppen (Abschnitte) stehen als „###Name“ zwischen den Symbolen einer Liste (wie beim TradingView-Export).
const SEC = '###';
const isSec = (x) => typeof x === 'string' && x.startsWith(SEC);
const secName = (x) => x.slice(SEC.length);

// Automatische Gruppen nach Art des Symbols (Feld „type“ der Kursdaten bzw. der Suche).
const AUTO_GROUP = {
  crypto: 'Crypto', stock: 'Stocks', dr: 'Stocks', futures: 'Futures', forex: 'Forex', index: 'Indices',
  fund: 'ETFs', bond: 'Bonds', cfd: 'CFDs', commodity: 'Commodities', spot: 'Commodities', economic: 'Economy',
};
const CRYPTO_EX = /^(BINANCE|BINANCEUS|COINBASE|BYBIT|KRAKEN|BITSTAMP|OKX|BITGET|KUCOIN|BITFINEX|GEMINI|MEXC|HTX|HUOBI|GATEIO|CRYPTO|CRYPTOCAP|BITMEX|DERIBIT|POLONIEX|PHEMEX|UPBIT|BITHUMB)$/;
/** Gruppenname für ein Symbol; ohne bekannte Art eine Schätzung aus Börse/Kürzel (oder null). */
function autoGroupOf(symbol, type) {
  if (type && AUTO_GROUP[type]) return AUTO_GROUP[type];
  if (type) return null;
  const [ex, sym = ''] = symbol.split(':');
  if (/\d!$/.test(sym)) return 'Futures';
  if (CRYPTO_EX.test(ex)) return 'Crypto';
  return null;
}
/** Logo-IDs aus den Kursdaten: Firma/Index; bei Devisen beide Flaggen; bei Krypto die Basiswährung. */
function logoIds(q = {}) {
  if (q.logoid) return [q.logoid];
  const base = q['base-currency-logoid'], cur = q['currency-logoid'];
  if (base && cur && base.startsWith('country/') && cur.startsWith('country/')) return [base, cur];
  return base ? [base] : [];
}

const letterHtml = (s, size) =>
  `<i class="logo" style="background:${colorFor(shortOf(s))};width:${size}px;height:${size}px;font-size:${Math.round(size * 0.5)}px">${escapeHtml(shortOf(s).slice(0, 1))}</i>`;

/** Logo (vom Server zwischengespeichert, /logo/<id>.svg); ohne Logo oder bei Fehler der Buchstabenkreis. */
export function logoHtml(s, size = 18, q) {
  const ids = logoIds(q);
  const box = (inner, key) =>
    `<span class="logo-box${ids.length > 1 ? ' pair' : ''}" style="width:${size}px;height:${size}px" data-key="${escapeHtml(key)}" data-s="${escapeHtml(s)}" data-size="${size}">${inner}</span>`;
  if (!ids.length) return box(letterHtml(s, size), '');
  const img = (id, cls) => `<img class="logo-img ${cls}" src="/logo/${encodeURI(id)}.svg" alt="" loading="lazy" draggable="false">`;
  return box(ids.length > 1 ? img(ids[0], 'a') + img(ids[1], 'b') : img(ids[0], ''), ids.join(','));
}

// Logo nicht ladbar -> Buchstabenkreis (Ereignis „error“ steigt nicht auf, daher in der Capture-Phase)
document.addEventListener(
  'error',
  (e) => {
    const box = e.target instanceof HTMLImageElement && e.target.closest('.logo-box');
    if (box) box.innerHTML = letterHtml(box.dataset.s, Number(box.dataset.size));
  },
  true,
);

export class Watchlist extends Emitter {
  constructor(els) {
    super();
    this.el = els; // { list, details, foot, cols, name, title, rename, add, wide, more }
    this.listEl = els.list;
    this.detailsEl = els.details;

    // Listen laden (alte einzelne Liste wird übernommen)
    const saved = store.get('watchlists', null);
    if (saved?.lists?.length) this.lists = saved.lists;
    else this.lists = [{ name: 'Watchlist', symbols: store.get('watchlist', DEFAULT_LIST), sort: null }];
    this.current = Math.min(saved?.current ?? 0, this.lists.length - 1);
    this.notes = store.get('notes', {});
    this.autoGroup = store.get('wlAutoGroup', true);

    this.quotes = {}; // symbol -> zusammengeführte Felder
    // Schneller Start: die zuletzt gesehenen Kurse (nur dieses Gerät, nicht im Konto) stehen sofort da,
    // bis die Live-Kurse kommen. Die Handelsphase wird nicht übernommen – die muss frisch sein.
    try {
      const snap = JSON.parse(localStorage.getItem(SNAP_KEY) || 'null');
      if (snap && Date.now() - snap.at < 7 * 86400_000) this.quotes = snap.q || {};
    } catch { /* kaputt oder kein Speicher */ }
    const saveSnap = () => {
      try {
        const q = {};
        for (const s of this.symbols) {
          const v = this.quotes[s];
          if (v?.lp == null) continue;
          q[s] = Object.fromEntries(SNAP_FIELDS.filter((k) => v[k] != null).map((k) => [k, v[k]]));
        }
        localStorage.setItem(SNAP_KEY, JSON.stringify({ at: Date.now(), q }));
      } catch { /* Speicher voll: ohne */ }
    };
    setInterval(saveSnap, 20_000);
    addEventListener('pagehide', saveSnap);
    document.addEventListener('visibilitychange', () => { if (document.hidden) saveSnap(); });
    // Nachthandel: TradingView schickt den Kurs nicht mit den Kursen, er steht nur in den Kerzen der Handelszeit
    // „24 Stunden“. Deshalb je Symbol (Handy-Watchlist, Phase „night“) einmal pro Minute die letzte Minutenkerze holen.
    this.night = {}; // symbol -> { price, time, at }
    this.nightBusy = false;
    this.nightTimer = 0;
    setInterval(() => this.#pollNight(), NIGHT_POLL_MS);
    this.symbolInfo = null; // (symbol) => Promise mit den Handelszeiten (main.js)
    this.isDense = null; // (symbol, kurs) => kommt sonst fast jede Minute ein Kurs? Nur, wenn schon bekannt (main.js)
    this.infos = new Map(); // symbol -> Handelszeiten, nur wo #setPhase sie braucht (null: werden geholt)
    this.lastText = {}; // symbol -> zuletzt angezeigter Kurs (für farbige Endziffern)
    this.tickDir = {}; // symbol -> 'up' | 'down'
    this.active = null;
    this.detailsSymbol = null;
    this.rows = new Map();
    this.dragFrom = null;
    this.menu = document.createElement('div');
    this.menu.className = 'menu wl-menu';
    this.menu.hidden = true;
    document.body.append(this.menu);
    // Bei laufenden Kursen höchstens alle 0,7 s umsortieren (Debounce käme bei Dauerticks nie dran)
    this.resortTimer = 0;
    this.resort = () => {
      this.resortTimer ||= setTimeout(() => {
        this.resortTimer = 0;
        this.#arrange();
      }, 700);
    };
    this.saveNote = debounce((s, text) => {
      if (text.trim()) this.notes[s] = text;
      else delete this.notes[s];
      store.set('notes', this.notes);
      this.renderFoot();
      for (const [sym, li] of this.rows) li.classList.toggle('has-note', !!this.notes[sym]);
    }, 300);

    this.#wire();
    this.#wireSwipe();
    this.#wireHold();
    addEventListener('fv-store', (e) => this.#remote(e.detail.key)); // Änderung von einem anderen Gerät (boot.js)
    phoneMq.addEventListener('change', () => this.render()); // andere Ansicht (design.js): Zeilen für Maus bzw. Finger neu aufbauen
    this.render();
    this.#autoPlace(); // schätzbare Symbole (Krypto-Börsen, Futures …) sofort, der Rest sobald Kurse kommen
    this.renderDetails();
    this.renderFoot();
  }

  get list() { return this.lists[this.current]; }
  /** Alle Einträge der Liste inkl. Gruppenköpfe („###Name“). */
  get items() { return this.list.symbols; }
  /** Nur die Symbole (ohne Gruppenköpfe). */
  get symbols() { return this.list.symbols.filter((x) => !isSec(x)); }
  /** Namen der Gruppen in der aktuellen Liste. */
  get groups() { return this.items.filter(isSec).map(secName); }

  /** Abschnitte: [{ name|null, syms: [...] }]; Symbole vor der ersten Gruppe haben name null. */
  #sections() {
    const out = [{ name: null, syms: [] }];
    for (const x of this.items) isSec(x) ? out.push({ name: secName(x), syms: [] }) : out.at(-1).syms.push(x);
    if (!out[0].syms.length && out.length > 1) out.shift();
    return out;
  }

  #isCollapsed(name) { return !!this.list.collapsed?.includes(name); }
  #expand(name) {
    if (this.#isCollapsed(name)) this.list.collapsed = this.list.collapsed.filter((x) => x !== name);
  }

  toggleGroup(name) {
    if (this.#isCollapsed(name)) this.#expand(name);
    else (this.list.collapsed ||= []).push(name);
    this.#save();
    this.render();
  }

  #uniqueGroup(name) {
    const base = name.trim().slice(0, 40);
    let n = base, k = 2;
    while (this.groups.includes(n)) n = `${base} ${k++}`;
    return n;
  }

  /** Neue Gruppe am Ende anlegen; optional gleich ein Symbol hineinlegen. Liefert den Namen. */
  addGroup(name, symbol) {
    if (!name?.trim()) return null;
    const n = this.#ensureGroup(name.trim().slice(0, 40)); // gleichnamige Gruppe wird wiederverwendet
    if (symbol) this.moveToGroup(symbol, n);
    else {
      this.#save();
      this.render();
    }
    return n;
  }

  renameGroup(oldName, name) {
    if (!name?.trim() || name.trim() === oldName) return;
    const i = this.items.indexOf(SEC + oldName);
    if (i < 0) return;
    const n = this.#uniqueGroup(name);
    this.items[i] = SEC + n;
    const c = this.list.collapsed;
    if (c?.includes(oldName)) c[c.indexOf(oldName)] = n;
    this.#save();
    this.render();
  }

  /** Gruppe auflösen (withSymbols: ihre Symbole mit löschen, sonst rutschen sie in die Gruppe darüber). */
  deleteGroup(name, withSymbols = false) {
    const i = this.items.indexOf(SEC + name);
    if (i < 0) return;
    let end = i + 1;
    while (end < this.items.length && !isSec(this.items[end])) end++;
    this.items.splice(i, withSymbols ? end - i : 1);
    this.#expand(name);
    this.#save();
    this.render();
  }

  /** Symbol ans Ende einer Gruppe verschieben (name null = ohne Gruppe, ganz oben). */
  moveToGroup(symbol, name) {
    const items = this.items;
    const from = items.indexOf(symbol);
    if (from >= 0) items.splice(from, 1);
    let at;
    if (name == null) {
      at = items.findIndex(isSec);
      if (at < 0) at = items.length;
    } else {
      const h = items.indexOf(SEC + name);
      if (h < 0) {
        if (from >= 0) items.splice(from, 0, symbol);
        return;
      }
      at = h + 1;
      while (at < items.length && !isSec(items[at])) at++;
      this.#expand(name);
    }
    items.splice(at, 0, symbol);
    this.#save();
    this.render();
  }

  #groupOf(symbol) {
    let g = null;
    for (const x of this.items) {
      if (isSec(x)) g = secName(x);
      else if (x === symbol) return g;
    }
    return null;
  }

  // ---------------------------------------------------------------- Bedienelemente
  #wire() {
    const e = this.el;
    e.name.addEventListener('click', () => this.#listMenu());
    e.more.addEventListener('click', () => this.#moreMenu());
    e.wide.addEventListener('click', () => this.setWide(!this.wide));
    this.setWide(store.get('wlWide', false));
    e.cols.addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-sort]');
      if (!b) return;
      // Klick: aufsteigend -> absteigend -> manuell
      const s = this.list.sort;
      const key = b.dataset.sort;
      this.list.sort = s?.key !== key ? { key, dir: key === 'sym' ? 1 : -1 } : s.dir === (key === 'sym' ? 1 : -1) ? { key, dir: -s.dir } : null;
      this.#save();
      this.render();
    });
    e.rename.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') e.rename.blur();
      if (ev.key === 'Escape') {
        e.rename.value = this.list.name;
        e.rename.blur();
      }
      ev.stopPropagation();
    });
    e.rename.addEventListener('blur', () => {
      const v = e.rename.value.trim();
      if (v) this.list.name = v;
      e.rename.hidden = true;
      e.name.hidden = false;
      this.#save();
      this.#renderHead();
    });
    this.detailsEl.addEventListener('click', (ev) => {
      if (ev.target.closest('[data-close]')) this.showDetails(null);
    });
    this.detailsEl.addEventListener('input', (ev) => {
      if (ev.target.matches('.d-note')) this.saveNote(this.detailsSymbol, ev.target.value);
    });
    this.detailsEl.addEventListener('keydown', (ev) => ev.stopPropagation()); // Tippen öffnet sonst die Suche
    this.el.foot.addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-act]');
      const s = this.active;
      if (!s) return;
      if (!b || b.dataset.act === 'details') return this.showDetails(s);
      if (b.dataset.act === 'note') return this.showDetails(s, { force: true, focusNote: true });
      if (b.dataset.act === 'more') this.#symbolMenu(s, b);
    });
  }

  /** Wischen nach links (nur Handy): Zeile gleitet zur Seite, dahinter Mülleimer und ⋯-Menü. */
  #wireSwipe() {
    const L = this.listEl;
    let st = null; // { li, x, y, base, dx, horiz }
    let swRaf = 0, swX = null;
    const swVel = velocityTracker();
    this.swOpen = null;
    this.swIgnoreUntil = 0; // Klick direkt nach einer Wischgeste nicht als Antippen werten
    const setX = (li, x, anim) => {
      li.style.transition = anim ? `transform .4s ${IOS_EASE}, background .15s` : 'none'; // iOS-Feder beim Einrasten
      li.style.transform = x ? `translateX(${x}px)` : '';
    };
    this.closeSwipe = () => {
      const li = this.swOpen;
      if (!li) return;
      this.swOpen = null;
      li.classList.remove('sw-open');
      setX(li, 0, true);
    };
    L.addEventListener('touchstart', (e) => {
      st = null;
      if (!isPhone() || e.touches.length > 1 || L.closest('.m-wledit')) return;
      const li = e.target.closest('li[data-symbol]');
      if (this.swOpen && this.swOpen !== li) {
        // andere Stelle berührt: offene Zeile nur schließen, nichts auswählen
        this.closeSwipe();
        this.swIgnoreUntil = Date.now() + 600;
        return;
      }
      if (!li || e.target.closest('.sw-acts')) return;
      const p = e.touches[0];
      st = { li, x: p.clientX, y: p.clientY, base: li === this.swOpen ? -SWIPE_W : 0, dx: 0, horiz: null };
      swVel.reset();
      swVel.add(p.clientX);
    }, { passive: true });
    L.addEventListener('touchmove', (e) => {
      if (!st || this.holding) return (st = this.holding ? null : st);
      const p = e.touches[0];
      const dx = p.clientX - st.x, dy = p.clientY - st.y;
      if (st.horiz == null) {
        if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
        st.horiz = Math.abs(dx) > Math.abs(dy) * 1.2;
        if (!st.horiz) return (st = null); // senkrecht: normal scrollen
      }
      e.preventDefault();
      st.dx = dx;
      swVel.add(p.clientX);
      let x = Math.min(0, st.base + dx);
      if (x < -SWIPE_W) x = -SWIPE_W + (x + SWIPE_W) * 0.3; // über das Ende hinaus: gedämpft
      // einmal pro Bild zeichnen, nicht bei jedem Touch-Ereignis
      swX = { li: st.li, x };
      swRaf ||= requestAnimationFrame(() => { swRaf = 0; if (swX) setX(swX.li, swX.x, false); });
    }, { passive: false });
    const end = () => {
      if (!st?.horiz) return (st = null);
      const { li, base, dx } = st;
      st = null;
      cancelAnimationFrame(swRaf);
      swRaf = 0;
      swX = null;
      this.swIgnoreUntil = Date.now() + 400;
      // Schnippen zählt: schnell nach links = öffnen, schnell nach rechts = schließen
      const v = swVel.get();
      const open = v < -0.35 ? true : v > 0.35 ? false : base + dx < -SWIPE_W / 2;
      if (open !== base < 0) haptic(); // Aktionen rasten spürbar ein bzw. aus
      setX(li, open ? -SWIPE_W : 0, true);
      li.classList.toggle('sw-open', open);
      this.swOpen = open ? li : null;
    };
    L.addEventListener('touchend', end);
    L.addEventListener('touchcancel', end);
  }

  /** Handy: Zeile gedrückt halten, dann ziehen = Reihenfolge ändern (Symbole und ganze Gruppen).
   *  Halten und loslassen ohne zu ziehen öffnet das Menü. Bei sortierter Liste wird danach von Hand sortiert. */
  #wireHold() {
    const L = this.listEl;
    const HOLD_MS = 380;
    let h = null; // { li, key, x, y, timer, on, fy0, top0, lastY, scroller, raf, moved, hidden }
    this.holding = false;
    const keyOf = (li) => li.dataset.symbol || li.dataset.key;
    const rows = () => [...L.children].filter((r) => r.dataset.symbol || r.dataset.key);
    const listTop = () => L.getBoundingClientRect().top;
    const scrollerOf = (el) => {
      for (let n = el.parentElement; n && n !== document.body; n = n.parentElement) {
        const o = getComputedStyle(n).overflowY;
        if ((o === 'auto' || o === 'scroll') && n.scrollHeight > n.clientHeight) return n;
      }
      return null;
    };
    const cancel = () => {
      if (!h) return;
      clearTimeout(h.timer);
      cancelAnimationFrame(h.raf);
      h = null;
    };
    const follow = () => {
      // gehaltene Zeile folgt dem Finger
      // Fingerweg minus Strecke, die die Zeile beim Umsortieren selbst gewandert ist
      const fy = h.lastY - listTop();
      h.li.style.transform = `translateY(${fy - h.fy0 - (h.li.offsetTop - h.top0)}px)`;
    };
    const place = () => {
      follow();
      // Bildschirmkoordinaten: Mitte der angehobenen Zeile gegen die Mitten der anderen Zeilen
      const lr = h.li.getBoundingClientRect();
      const cy = lr.top + lr.height / 2;
      const others = rows().filter((r) => r !== h.li && !r.hidden);
      // Gruppe: nur zwischen Gruppen ablegen (vor einen anderen Gruppenkopf oder ans Ende)
      const cands = h.sec ? others.filter((r) => r.dataset.key) : others;
      // Platz wechselt, sobald die Zeile ihren Nachbarn zur Hälfte überdeckt (Abstand höchstens eine halbe Zeile)
      const slotH = h.li.offsetHeight;
      const below = new Set();
      for (let n = h.li.nextElementSibling; n; n = n.nextElementSibling) below.add(n);
      let before = null;
      for (const r of cands) {
        const rr = r.getBoundingClientRect();
        const mid = rr.top + rr.height / 2 + (below.has(r) ? -slotH / 2 : slotH / 2);
        if (cy < mid) { before = r; break; }
      }
      const cur = h.li.nextElementSibling;
      const target = before || L.querySelector('li.empty') || null;
      if (cur !== target && !(target === null && !cur)) {
        L.insertBefore(h.li, target);
        h.moved = true;
        navigator.vibrate?.(3);
        follow(); // Zeile bleibt unter dem Finger, obwohl sie im Layout gewandert ist
      }
    };
    const autoScroll = () => {
      if (!h?.on) return;
      const sc = h.scroller;
      if (sc) {
        const r = sc.getBoundingClientRect(), edge = 56;
        let v = 0;
        if (h.lastY < r.top + edge) v = -Math.ceil((r.top + edge - h.lastY) / 4);
        else if (h.lastY > r.bottom - edge) v = Math.ceil((h.lastY - (r.bottom - edge)) / 4);
        if (v) {
          const before = sc.scrollTop;
          sc.scrollTop += Math.max(-24, Math.min(24, v));
          if (sc.scrollTop !== before) place();
        }
      }
      h.raf = requestAnimationFrame(autoScroll);
    };
    const start = () => {
      if (!h) return;
      h.on = true;
      this.holding = true;
      this.closeSwipe?.();
      navigator.vibrate?.(12);
      h.fy0 = h.y - listTop();
      h.top0 = h.li.offsetTop;
      h.scroller = scrollerOf(L);
      // Gruppe ziehen: ihre Symbole während des Ziehens ausblenden
      if (h.sec) {
        h.hidden = [];
        for (let n = h.li.nextElementSibling; n && n.dataset.symbol; n = n.nextElementSibling) { n.hidden = true; h.hidden.push(n); }
      }
      L.classList.add('wl-holding');
      h.li.classList.add('wl-lift');
      follow();
      h.raf = requestAnimationFrame(autoScroll);
      // Handy, Symbolzeile: Kontextmenü schon beim Halten; wird der Finger bewegt, verschwindet es und die Zeile wandert
      if (h.li.dataset.symbol) h.ctx = this.#symbolContext(h.key, h.li);
    };
    const finish = () => {
      const st = h;
      cancel();
      this.holding = false;
      L.classList.remove('wl-holding');
      st.li.classList.remove('wl-lift');
      st.li.style.transform = '';
      this.swIgnoreUntil = Date.now() + 500; // Loslassen ist kein Antippen
      if (!st.moved) {
        for (const n of st.hidden || []) n.hidden = false;
        if (st.ctx) return; // Kontextmenü steht schon
        // nur gehalten: Menü wie mit Rechtsklick
        return st.li.dataset.symbol ? this.#symbolMenu(st.key, st.li) : this.#groupMenu(secName(st.key), st.li);
      }
      this.#applyDomOrder(st.key);
    };
    L.addEventListener('touchstart', (e) => {
      cancel();
      if (!isPhone() || e.touches.length > 1) return;
      const li = e.target.closest('li[data-symbol], li[data-key]');
      if (!li || e.target.closest('.sw-acts, .rm') || li.classList.contains('sw-open')) return;
      const p = e.touches[0];
      h = { li, key: keyOf(li), sec: !li.dataset.symbol, x: p.clientX, y: p.clientY, lastY: p.clientY, on: false, moved: false };
      h.timer = setTimeout(start, HOLD_MS);
    }, { passive: true });
    L.addEventListener('touchmove', (e) => {
      if (!h) return;
      const p = e.touches[0];
      if (!h.on) {
        if (Math.hypot(p.clientX - h.x, p.clientY - h.y) > 8) cancel(); // vorher bewegt: Scrollen/Wischen
        return;
      }
      e.preventDefault(); // nicht scrollen, solange eine Zeile gezogen wird
      if (h.ctx) {
        if (Math.hypot(p.clientX - h.x, p.clientY - h.y) < 12) return; // kleines Zittern: Menü bleibt
        h.ctx.close(true);
        h.ctx = null;
      }
      h.lastY = p.clientY;
      place();
    }, { passive: false });
    L.addEventListener('touchend', () => { if (h?.on) finish(); else cancel(); });
    L.addEventListener('touchcancel', () => { if (h?.on) { h.moved = false; finish(); } else cancel(); });
    // Langes Drücken öffnet sonst das Kontextmenü (Android) bzw. die Textauswahl
    // (nicht beim Rechtsklick mit der Maus: iPad-Ansicht am PC)
    L.addEventListener('contextmenu', (e) => {
      if (!isPhone() || (e.pointerType ? e.pointerType === 'mouse' : mouseMq.matches)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
    }, true);
  }

  /** Neue Reihenfolge aus den Zeilen übernehmen (nach Halten und Ziehen). Eingeklappte Gruppen behalten
   *  ihre ausgeblendeten Symbole; ein Symbol, das in eine eingeklappte Gruppe fällt, klappt sie auf. */
  #applyDomOrder(movedKey) {
    const secs = this.#sections();
    const membersOf = (name) => this.#sortSyms(secs.find((x) => x.name === name)?.syms || []);
    const out = [];
    let curGroup = null;
    for (const li of this.listEl.children) {
      const key = li.dataset.symbol || li.dataset.key;
      if (!key) continue;
      if (isSec(key)) {
        const name = secName(key);
        curGroup = name;
        out.push(key);
        // Symbole, die nicht als Zeile da sind (eingeklappt) oder mit der Gruppe gezogen wurden
        if (this.#isCollapsed(name) || key === movedKey) out.push(...membersOf(name));
      } else if (!out.includes(key)) {
        if (key === movedKey && curGroup) this.#expand(curGroup);
        out.push(key);
      }
    }
    // Sicherheit: nichts verlieren
    for (const x of this.items) if (!out.includes(x)) out.push(x);
    this.list.symbols = out;
    this.list.sort = null; // von Hand angeordnet
    if (!isSec(movedKey) && this.#groupOf(movedKey) == null && !(this.list.keepUngrouped ||= []).includes(movedKey)) this.list.keepUngrouped.push(movedKey);
    this.#save();
    this.render();
  }

  /** Live-Abgleich: Listen/Notizen wurden auf einem anderen Gerät geändert. Die gerade gezeigte Liste
   *  bleibt die dieses Geräts. */
  #remote(key) {
    if (key === 'watchlists') {
      const saved = store.get('watchlists', null);
      if (!saved?.lists?.length) return;
      this.lists = saved.lists;
      this.current = Math.min(this.current, this.lists.length - 1);
      this.render();
      this.emit('change', this.symbols); // Kurs-Abos und Listen-Chips (Handy) anpassen
      clearTimeout(this.placeTimer);
      this.placeTimer = setTimeout(() => this.#autoPlace(), 2500); // Neues in seine Gruppe – erst, wenn Ruhe ist
    } else if (key === 'notes') {
      this.notes = store.get('notes', {});
      for (const [sym, li] of this.rows) li.classList.toggle('has-note', !!this.notes[sym]);
      this.renderFoot();
      // offene Notiz nicht überschreiben, während hier getippt wird
      if (this.detailsSymbol && document.activeElement !== this.detailsEl.querySelector('.d-note')) this.renderDetails(true);
    } else if (key === 'wlAutoGroup') {
      this.autoGroup = store.get('wlAutoGroup', true);
    }
  }

  setWide(on) {
    this.wide = on;
    store.set('wlWide', on);
    document.getElementById('app')?.classList.toggle('wl-wide', on);
    this.el.wide.classList.toggle('on', on);
    this.el.wide.title = on ? t('Normale Breite') : t('Breite Ansicht');
    window.dispatchEvent(new Event('resize'));
  }

  #save(auto = false) {
    store.set('watchlists', { lists: this.lists, current: this.current }, auto);
    this.emit('change', this.symbols);
  }

  #renderHead() {
    this.el.title.textContent = this.list.name;
    const s = this.list.sort;
    for (const b of this.el.cols.querySelectorAll('[data-sort]')) {
      const on = s?.key === b.dataset.sort;
      b.classList.toggle('sorted', on);
      b.dataset.dir = on ? (s.dir > 0 ? '▲' : '▼') : '';
      b.title = t('Sortieren nach {c}', { c: b.textContent }) + (on ? ' ' + t('(nochmal klicken: umkehren / manuell)') : '');
    }
  }

  // ---------------------------------------------------------------- Menüs
  #listMenu() {
    const items = [
      { header: t('Listen') },
      ...this.lists.map((l, i) => ({ id: 'list:' + i, label: l.name, hint: String(l.symbols.filter((x) => !isSec(x)).length), active: i === this.current })),
      { header: t('Bearbeiten') },
      { id: 'new', label: t('Neue Liste anlegen') },
      { id: 'rename', label: t('Umbenennen') },
      { id: 'copy', label: t('Kopie anlegen') },
      { id: 'delete', label: t('Liste löschen'), disabled: this.lists.length < 2 },
    ];
    openMenu(this.menu, this.el.name, items, (it) => {
      if (it.id.startsWith('list:')) return this.switchList(Number(it.id.slice(5)));
      if (it.id === 'new') {
        this.lists.push({ name: `${t('Liste')} ${this.lists.length + 1}`, symbols: [], sort: null });
        this.switchList(this.lists.length - 1);
        return this.startRename();
      }
      if (it.id === 'copy') {
        this.lists.push({ ...structuredClone(this.list), name: this.list.name + ' (' + t('Kopie') + ')' });
        this.switchList(this.lists.length - 1);
        return this.startRename();
      }
      if (it.id === 'rename') return this.startRename();
      if (it.id === 'delete' && this.lists.length > 1 && confirm(t('Liste „{n}“ löschen?', { n: this.list.name }))) {
        this.lists.splice(this.current, 1);
        this.switchList(Math.max(0, this.current - 1));
      }
    });
  }

  #moreMenu() {
    const s = this.list.sort;
    const items = [
      { header: t('Sortieren') },
      { id: 'sort:', label: t('Manuell (ziehen)'), active: !s },
      { id: 'sort:sym', label: t('Symbol A–Z'), active: s?.key === 'sym' },
      { id: 'sort:chp', label: t('Änderung % (größte zuerst)'), active: s?.key === 'chp' && s.dir < 0 },
      { id: 'sort:chp+', label: t('Änderung % (kleinste zuerst)'), active: s?.key === 'chp' && s.dir > 0 },
      { id: 'sort:lp', label: t('Letzter Kurs'), active: s?.key === 'lp' },
      { header: t('Liste') },
      { id: 'add', label: t('Symbol hinzufügen') },
      { id: 'group', label: t('Gruppe hinzufügen') },
      { id: 'autoGroup', label: t('Automatisch gruppieren (Crypto, Stocks, Futures …)'), active: this.autoGroup },
      { id: 'copyText', label: t('Symbole kopieren'), hint: t('Text') },
      { id: 'clear', label: t('Alle Symbole entfernen'), disabled: !this.symbols.length },
    ];
    openMenu(this.menu, this.el.more, items, (it) => {
      if (it.id.startsWith('sort:')) {
        const k = it.id.slice(5);
        this.list.sort = !k ? null : k === 'chp+' ? { key: 'chp', dir: 1 } : { key: k, dir: k === 'sym' ? 1 : -1 };
        this.#save();
        return this.render();
      }
      if (it.id === 'add') return this.emit('addRequest');
      if (it.id === 'autoGroup') return this.setAutoGroup(!this.autoGroup);
      if (it.id === 'group') return this.addGroup(prompt(t('Name der Gruppe (z. B. Crypto, Stocks, Futures)'), ''));
      if (it.id === 'copyText') return navigator.clipboard?.writeText(this.symbols.join('\n')).catch(() => {});
      if (it.id === 'clear' && confirm(t('Alle {n} Symbole aus „{l}“ entfernen?', { n: this.symbols.length, l: this.list.name }))) {
        this.list.symbols = [];
        this.list.collapsed = [];
        this.#save();
        this.render();
      }
    });
  }

  #groupMenu(name, anchor) {
    const n = this.#sections().find((x) => x.name === name)?.syms.length || 0;
    const items = [
      { header: name },
      { id: 'toggle', label: this.#isCollapsed(name) ? t('Aufklappen') : t('Zuklappen') },
      { id: 'rename', label: t('Umbenennen') },
      { id: 'new', label: t('Gruppe hinzufügen') },
      { id: 'del', label: t('Gruppe auflösen (Symbole behalten)') },
      { id: 'delAll', label: t('Gruppe mit {n} Symbolen löschen', { n }), disabled: !n },
    ];
    openMenu(this.menu, anchor, items, (it) => {
      if (it.id === 'toggle') this.toggleGroup(name);
      else if (it.id === 'rename') this.renameGroup(name, prompt(t('Name der Gruppe'), name));
      else if (it.id === 'new') this.addGroup(prompt(t('Name der Gruppe (z. B. Crypto, Stocks, Futures)'), ''));
      else if (it.id === 'del') this.deleteGroup(name);
      else if (it.id === 'delAll' && confirm(t('Gruppe „{g}“ mit {n} Symbolen löschen?', { g: name, n }))) this.deleteGroup(name, true);
    });
  }

  #symbolMenu(s, anchor) {
    const items = this.#symbolItems(s);
    openMenu(this.menu, anchor, items, (it) => this.#symbolPick(s, it));
  }

  /** Handy: Kontextmenü wie in iOS (langes Drücken) – zuerst Chart und Teilen, Entfernen rot am Ende. */
  #symbolContext(s, li) {
    const base = this.#symbolItems(s);
    const rm = base.find((it) => it.id === 'remove');
    const items = [
      { id: 'chart', label: t('Chart öffnen') },
      ...(navigator.share ? [{ id: 'share', label: t('Teilen') }] : []),
      // Details/Notiz öffnen die Seitenleiste, die es am Handy nicht gibt
      ...base.filter((it) => it !== rm && it.id !== 'details' && it.id !== 'note' && !(it.header && it.header === shortOf(s))),
      ...(rm ? [{ header: ' ' }, { ...rm, danger: true }] : []),
    ];
    haptic();
    return contextMenu(li, items, (it) => {
      if (it.id === 'chart') return this.emit('openChart', s);
      if (it.id === 'share') return shareSymbol(s, this.quotes[s]);
      this.#symbolPick(s, it);
    });
  }

  #symbolItems(s) {
    const inList = this.symbols.includes(s);
    const others = this.lists.map((l, i) => ({ l, i })).filter((x) => x.i !== this.current);
    const items = [
      { header: shortOf(s) },
      inList ? { id: 'remove', label: t('Aus dieser Liste entfernen') } : { id: 'add', label: t('Zu „{l}“ hinzufügen', { l: this.list.name }) },
      ...others.map(({ l, i }) => ({ id: 'to:' + i, label: t('Zu „{l}“ hinzufügen', { l: l.name }), disabled: l.symbols.includes(s) })),
      { id: 'details', label: this.detailsSymbol === s ? t('Details schließen') : t('Details anzeigen') },
      { id: 'note', label: this.notes[s] ? t('Notiz bearbeiten') : t('Notiz schreiben') },
      { id: 'copy', label: t('Symbol kopieren'), hint: s },
      ...(inList
        ? [
            { header: t('In Gruppe verschieben') },
            ...(this.groups.length ? [{ id: 'grp:', label: t('Ohne Gruppe'), active: this.#groupOf(s) == null }] : []),
            ...this.groups.map((g) => ({ id: 'grp:' + SEC + g, label: g, active: this.#groupOf(s) === g })),
            { id: 'grpNew', label: t('Neue Gruppe …') },
          ]
        : []),
    ];
    return items;
  }

  #symbolPick(s, it) {
    {
      if (it.id.startsWith('grp:')) {
        const g = it.id.slice(4);
        this.moveToGroup(s, g ? secName(g) : null);
        if (!g) (this.list.keepUngrouped ||= []).includes(s) || (this.list.keepUngrouped.push(s), this.#save());
      } else if (it.id === 'grpNew') this.addGroup(prompt(t('Name der Gruppe (z. B. Crypto, Stocks, Futures)'), ''), s);
      else if (it.id === 'remove') this.remove(s);
      else if (it.id === 'add') this.add(s);
      else if (it.id.startsWith('to:')) {
        this.lists[Number(it.id.slice(3))].symbols.push(s);
        this.#save();
      } else if (it.id === 'details') this.showDetails(s);
      else if (it.id === 'note') this.showDetails(s, { force: true, focusNote: true });
      else if (it.id === 'copy') navigator.clipboard?.writeText(s).catch(() => {});
    }
  }

  // ---------------------------------------------------------------- für die Handy-Ansicht (mobile.js)
  /** Sortierung setzen: null = manuell, sonst { key: 'sym' | 'chp' | 'lp', dir: 1 | -1 }. */
  setSort(sort) {
    this.list.sort = sort;
    this.#save();
    this.render();
  }
  createList(name) {
    this.lists.push({ name: name?.trim() || `${t('Liste')} ${this.lists.length + 1}`, symbols: [], sort: null });
    this.switchList(this.lists.length - 1);
  }
  renameList(name) {
    if (!name?.trim()) return;
    this.list.name = name.trim();
    this.#save();
    this.#renderHead();
  }
  deleteList() {
    if (this.lists.length < 2) return;
    this.lists.splice(this.current, 1);
    this.switchList(Math.max(0, this.current - 1));
  }

  startRename() {
    const { rename, name } = this.el;
    rename.value = this.list.name;
    name.hidden = true;
    rename.hidden = false;
    rename.focus();
    rename.select();
  }

  switchList(i) {
    this.current = i;
    this.#save();
    this.render();
    this.#autoPlace();
    if (this.detailsSymbol && !this.symbols.includes(this.detailsSymbol) && this.detailsSymbol !== this.active) this.showDetails(null);
  }

  // ---------------------------------------------------------------- Liste
  /** Details für ein Symbol öffnen/schließen (gleiches Symbol erneut = schließen). */
  showDetails(symbol, { force = false, focusNote = false } = {}) {
    this.detailsSymbol = symbol && (force || symbol !== this.detailsSymbol) ? symbol : null;
    this.renderDetails(true);
    if (focusNote) this.detailsEl.querySelector('.d-note')?.focus();
  }

  /** Symbol hinzufügen; mit automatischer Gruppierung gleich in die passende Gruppe (type z. B. aus der Suche). */
  add(symbol, type) {
    if (this.items.includes(symbol)) return;
    if (type) this.quotes[symbol] = { ...this.quotes[symbol], type };
    const g = this.autoGroup && autoGroupOf(symbol, this.quotes[symbol]?.type);
    if (g) return this.moveToGroup(symbol, this.#ensureGroup(g));
    // Art noch unbekannt: vorerst oben ohne Gruppe, einsortiert wird, sobald die Kursdaten kommen
    const first = this.autoGroup ? this.items.findIndex(isSec) : -1;
    this.items.splice(first < 0 ? this.items.length : first, 0, symbol);
    this.#save();
    this.render();
  }

  /** Automatisches Gruppieren an/aus; beim Einschalten werden alle Symbole ohne Gruppe einsortiert. */
  setAutoGroup(on) {
    this.autoGroup = on;
    store.set('wlAutoGroup', on);
    if (on) {
      for (const l of this.lists) l.keepUngrouped = [];
      this.#autoPlace();
    }
  }

  /** Gruppe mit diesem Namen (Groß-/Kleinschreibung egal) suchen oder am Ende anlegen. */
  #ensureGroup(name) {
    const hit = this.groups.find((g) => g.toLowerCase() === name.toLowerCase());
    if (hit) return hit;
    this.items.push(SEC + name);
    return name;
  }

  /** Symbole ohne Gruppe, deren Art bekannt ist, in ihre Gruppe verschieben (aktuelle Liste). */
  #autoPlace(only) {
    if (!this.autoGroup) return;
    const keep = this.list.keepUngrouped || [];
    const loose = (this.#sections()[0]?.name == null ? this.#sections()[0].syms : []).filter((s) => !keep.includes(s) && (!only || s === only));
    let moved = false;
    for (const s of loose) {
      const g = autoGroupOf(s, this.quotes[s]?.type);
      if (!g) continue;
      const items = this.items;
      items.splice(items.indexOf(s), 1);
      const name = this.#ensureGroup(g);
      let at = items.indexOf(SEC + name) + 1;
      while (at < items.length && !isSec(items[at])) at++;
      items.splice(at, 0, s);
      moved = true;
    }
    if (moved) {
      this.#save(true);
      this.render();
    }
  }

  /** Symbol in allen Listen ersetzen (gleiche Position), z. B. COMEX:GC -> COMEX:GC1!. */
  replace(from, to) {
    let hit = false;
    for (const l of this.lists) {
      const i = l.symbols.indexOf(from);
      if (i < 0) continue;
      hit = true;
      if (l.symbols.includes(to)) l.symbols.splice(i, 1);
      else l.symbols[i] = to;
    }
    if (hit) {
      this.#save();
      this.render();
    }
  }

  remove(symbol) {
    this.list.symbols = this.items.filter((s) => s !== symbol);
    this.#save();
    this.render();
    if (symbol === this.detailsSymbol && symbol !== this.active) this.showDetails(null);
  }

  setActive(symbol) {
    this.active = symbol;
    for (const [s, li] of this.rows) li.classList.toggle('active', s === symbol);
    this.renderFoot();
  }

  /** Neue Kursfelder einarbeiten (es kommen nur geänderte Felder). */
  quote(symbol, data) {
    const old = this.quotes[symbol] || {};
    const q = (this.quotes[symbol] = { ...old, ...data });
    if (data.current_session) q._phase = data.current_session;
    this.#setPhase(symbol, q);
    // Nachthandel hat begonnen (oder erster Kurs in der Nacht): Kurs bald holen
    if (data.current_session === 'night' && !this.night[symbol]) this.nightTimer ||= setTimeout(() => { this.nightTimer = 0; this.#pollNight(); }, 1500);
    if (data.type && data.type !== old.type && this.autoGroup && this.rows.has(symbol)) this.#autoPlace(symbol);
    // Anzeige gebündelt: Kurse kommen bei vielen Symbolen dutzendfach pro Sekunde. Die Zeilen werden höchstens
    // alle FLUSH_MS (Handy) bzw. einmal pro Bild neu geschrieben, im Hintergrund-Tab gar nicht (rAF ruht).
    (this.dirty ||= new Set()).add(symbol);
    if (!this.flushT) {
      const wait = Math.max(0, (this.lastFlush || 0) + (isPhone() ? FLUSH_MS_PHONE : FLUSH_MS) - performance.now());
      this.flushT = setTimeout(() => requestAnimationFrame(() => this.#flushQuotes()), wait);
    }
  }

  /**
   * Handelsphase richtigstellen: Die Kursquelle meldet oft „offen“, obwohl nicht gehandelt wird (Broker-Kurse wie Gold und Devisen an
   * Feiertagen und in der Pause am Abend, verkürzte Tage, Ausfälle). Kommt länger kein Kurs, gilt „geschlossen“, bis wieder einer
   * kommt (hours.js, isShut).
   * current_session = für alle Anzeigen, _phase = wie gemeldet, _closedAt = Zeit des letzten Kurses, wenn richtiggestellt.
   */
  #setPhase(symbol, q) {
    if (!q._phase) return;
    const closed = this.#isShut(symbol, q);
    q._closedAt = closed ? lastPriceAt(q) : 0;
    q.current_session = closed ? 'out_of_session' : q._phase;
  }

  #isShut(symbol, q) {
    return OPEN_PHASE.test(q._phase) && isShut(q, q._phase, this.infos.get(symbol), !!this.isDense?.(symbol, q));
  }

  /** Handelszeiten eines Symbols für #setPhase; null = ließen sich nicht laden (in 10 Minuten noch einmal). */
  setInfo(symbol, info) {
    this.infos.set(symbol, info);
    if (!info) setTimeout(() => this.infos.delete(symbol), 600_000);
    else if (this.quotes[symbol]) this.quote(symbol, {});
  }

  /** Alle paar Sekunden (main.js): Ist eines der abonnierten Symbole still geworden? Handelszeiten nur holen, wo nötig. */
  checkQuiet(symbols) {
    let fetches = 5; // höchstens so viele Abrufe auf einmal
    for (const s of symbols) {
      const q = this.quotes[s];
      if (!OPEN_PHASE.test(q?._phase) || q._closedAt || !(quietMin(q) > 10)) continue;
      if (this.#isShut(s, q)) this.quote(s, {});
      else if (this.infos.get(s) === undefined && (streams(q) || quietMin(q) > 60 || this.isDense?.(s, q)) && fetches-- > 0) {
        this.infos.set(s, null);
        this.symbolInfo?.(s).then((i) => this.setInfo(s, i));
      }
    }
  }

  #flushQuotes() {
    this.flushT = 0;
    this.lastFlush = performance.now();
    const syms = [...this.dirty];
    this.dirty.clear();
    let moved = false;
    for (const symbol of syms) {
      const li = this.rows.get(symbol);
      if (li) { this.#fillRow(li, symbol); moved = true; }
      if (symbol === this.detailsSymbol) this.renderDetails();
      if (symbol === this.active) this.renderFoot();
    }
    if (moved && this.list.sort && this.list.sort.key !== 'sym') this.resort();
  }

  /** Kurse im Nachthandel holen (nur Handy-Ansicht, sichtbare Seite, Symbole der Liste in der Phase „night“). */
  async #pollNight() {
    if (this.nightBusy || document.hidden || !isPhone()) return;
    const due = [...this.rows.keys()].filter((s) => this.quotes[s]?.current_session === 'night' && !(Date.now() - (this.night[s]?.at || 0) < NIGHT_POLL_MS - 5000));
    if (!due.length) return;
    this.nightBusy = true;
    try {
      const one = async (s) => {
        try {
          const r = await fetch(`/api/candles?symbol=${encodeURIComponent(s)}&tf=1&count=10&session=24h`);
          const bars = r.ok ? await r.json() : null;
          const b = Array.isArray(bars) ? bars.at(-1) : null;
          // nur eine Kerze aus der laufenden Nacht zählt (20:00–04:00 New York, höchstens 9 h alt)
          const h = b ? nyHour(b.time) : -1;
          const ok = b && (h >= 20 || h < 4) && Date.now() / 1000 - b.time < 9 * 3600;
          this.night[s] = ok ? { price: b.close, time: b.time, at: Date.now() } : { price: null, at: Date.now() };
        } catch {
          this.night[s] = { price: null, at: Date.now() };
        }
        const li = this.rows.get(s);
        if (li) this.#fillRow(li, s);
      };
      // höchstens 3 Abrufe gleichzeitig
      const queue = [...due];
      await Promise.all(Array.from({ length: Math.min(3, queue.length) }, async () => {
        while (queue.length) await one(queue.shift());
      }));
    } finally {
      this.nightBusy = false;
    }
  }

  /** Reihenfolge der Zeilen: Gruppenköpfe und darunter die (je Gruppe sortierten) Symbole. */
  #sorted() {
    return this.#sections().flatMap((sec) => {
      const syms = this.#sortSyms(sec.syms);
      if (sec.name == null) return syms;
      return [SEC + sec.name, ...(this.#isCollapsed(sec.name) ? [] : syms)];
    });
  }

  #sortSyms(list) {
    const s = this.list.sort;
    if (!s) return list;
    const val = (sym) => (s.key === 'sym' ? shortOf(sym) : this.quotes[sym]?.[s.key]);
    return [...list].sort((a, b) => {
      const va = val(a), vb = val(b);
      if (va == null && vb == null) return 0;
      if (va == null) return 1; // ohne Kurs immer unten
      if (vb == null) return -1;
      return (typeof va === 'string' ? va.localeCompare(vb) : va - vb) * s.dir;
    });
  }

  /** Zeilen in die (sortierte) Reihenfolge bringen, ohne sie neu zu erzeugen. */
  #arrange() {
    const order = this.#sorted();
    order.forEach((s, i) => {
      const li = this.rows.get(s);
      if (li && this.listEl.children[i] !== li) this.listEl.insertBefore(li, this.listEl.children[i] || null);
    });
  }

  render() {
    this.#renderHead();
    this.rows.clear();
    this.swOpen = null; // Zeilen werden neu erzeugt
    const manual = !this.list.sort;
    this.listEl.classList.toggle('sorted', !manual);
    this.listEl.replaceChildren(
      ...this.#sorted().map((s) => {
        if (isSec(s)) return this.#secRow(s, manual);
        const li = document.createElement('li');
        li.draggable = manual && dragByMouse();
        li.dataset.symbol = s;
        li.innerHTML = '<span class="sym">' + logoHtml(s, 18, this.quotes[s]) + '<span class="t"></span><sup class="dl"></sup><i class="sess"></i><span class="desc"></span></span><span class="lp"></span><span class="ch"></span><span class="chp"></span><span class="ext" hidden></span><button class="rm" title="' + t('Entfernen') + '">✕</button>'
          + '<div class="sw-acts"><button type="button" class="sw-del" title="' + t('Entfernen') + '">' + ICON.trash + '</button>'
          + '<button type="button" class="sw-more" title="' + t('Weitere Funktionen') + '">' + ICON.dots + '</button></div>';
        li.classList.toggle('active', s === this.active);
        li.classList.toggle('details-open', s === this.detailsSymbol);
        li.classList.toggle('has-note', !!this.notes[s]);
        li.addEventListener('click', (e) => {
          if (e.target.closest('.rm, .sw-del')) return this.remove(s);
          if (e.target.closest('.sw-more')) {
            this.closeSwipe();
            return this.#symbolMenu(s, li);
          }
          if (Date.now() < this.swIgnoreUntil) return;
          if (this.swOpen) return this.closeSwipe(); // offene Zeile antippen = zurückschieben
          this.emit('pick', s);
        });
        li.addEventListener('dblclick', (e) => {
          if (e.target.closest('.rm, .sw-acts')) return;
          window.getSelection()?.removeAllRanges(); // Doppelklick markiert sonst Text
          this.showDetails(s);
        });
        li.addEventListener('contextmenu', (e) => {
          e.preventDefault();
          this.#symbolMenu(s, li);
        });
        if (manual) {
          li.addEventListener('dragstart', () => (this.dragFrom = s));
          li.addEventListener('dragover', (e) => {
            e.preventDefault();
            li.classList.add('dragover');
          });
          li.addEventListener('dragleave', () => li.classList.remove('dragover'));
          li.addEventListener('drop', (e) => {
            e.preventDefault();
            li.classList.remove('dragover');
            this.#dropOn(s);
          });
        }
        this.rows.set(s, li);
        this.#fillRow(li, s);
        return li;
      }),
    );
    if (!this.items.length) {
      const li = document.createElement('li');
      li.className = 'empty';
      li.textContent = t('Leer – mit + Symbole hinzufügen.');
      this.listEl.append(li);
    }
  }

  /** Gezogenen Eintrag vor das Ziel legen (Symbol auf Gruppenkopf: an den Anfang dieser Gruppe). */
  #dropOn(target) {
    const items = this.items;
    const from = items.indexOf(this.dragFrom);
    this.dragFrom = null;
    if (from < 0 || items[from] === target) return;
    const [m] = items.splice(from, 1);
    let to = items.indexOf(target);
    if (isSec(target) && !isSec(m)) {
      to++;
      this.#expand(secName(target));
    }
    items.splice(to, 0, m);
    // Symbol von Hand nach oben (ohne Gruppe) gezogen -> nicht wieder automatisch einsortieren
    if (!isSec(m) && this.#groupOf(m) == null && !(this.list.keepUngrouped ||= []).includes(m)) this.list.keepUngrouped.push(m);
    this.#save();
    this.render();
  }

  #secRow(key, manual) {
    const name = secName(key);
    const n = this.#sections().find((x) => x.name === name)?.syms.length || 0;
    const li = document.createElement('li');
    li.className = 'wl-sec' + (this.#isCollapsed(name) ? ' collapsed' : '');
    li.dataset.group = name;
    li.dataset.key = key;
    li.draggable = manual && dragByMouse();
    li.title = t('Klick: auf-/zuklappen · Doppelklick: umbenennen · Rechtsklick: Menü');
    li.innerHTML = `<span class="sec-name"><svg viewBox="0 0 24 24" width="14" height="14"><path d="M7 10l5 5 5-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg><span>${escapeHtml(name)}</span><em>${n}</em></span><button class="rm" title="${t('Gruppe auflösen (Symbole behalten)')}">✕</button>`;
    let clickTimer = 0; // Einfachklick verzögert, damit ein Doppelklick nicht erst auf-/zuklappt
    li.addEventListener('click', (e) => {
      if (e.target.closest('.rm')) return this.deleteGroup(name);
      clearTimeout(clickTimer);
      clickTimer = setTimeout(() => this.toggleGroup(name), 220);
    });
    li.addEventListener('dblclick', (e) => {
      if (e.target.closest('.rm')) return;
      clearTimeout(clickTimer);
      window.getSelection()?.removeAllRanges();
      this.renameGroup(name, prompt(t('Name der Gruppe'), name));
    });
    li.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      this.#groupMenu(name, li);
    });
    if (manual) li.addEventListener('dragstart', () => (this.dragFrom = key));
    li.addEventListener('dragover', (e) => {
      e.preventDefault();
      li.classList.add('dragover');
    });
    li.addEventListener('dragleave', () => li.classList.remove('dragover'));
    li.addEventListener('drop', (e) => {
      e.preventDefault();
      li.classList.remove('dragover');
      this.#dropOn(key);
    });
    this.rows.set(key, li);
    return li;
  }

  #fillRow(li, s) {
    const q = this.quotes[s] || {};
    li.querySelector('.t').textContent = shortOf(s);
    li.querySelector('.desc').textContent = q.description || ''; // Name (nur in der Handy-Ansicht sichtbar)
    const box = li.querySelector('.logo-box');
    if (box && box.dataset.key !== logoIds(q).join(',')) box.outerHTML = logoHtml(s, 18, q); // Logo kam mit den Kursdaten
    li.title = (q.description ? `${q.description} (${s})` : s) + (this.notes[s] ? '\n' + t('Notiz') + ': ' + this.notes[s] : '');

    // Marker: verzögerte Kurse („D“) und Handelsphase (Punkt)
    const dl = li.querySelector('.dl');
    const delayed = typeof q.update_mode === 'string' && q.update_mode.startsWith('delayed');
    dl.textContent = delayed ? 'D' : '';
    dl.title = delayed ? t('Verzögert ({n} Min.)', { n: Math.round((parseInt(q.update_mode.split('_').pop(), 10) || 900) / 60) }) : '';
    const ses = SESSION[q.current_session];
    const dot = li.querySelector('.sess');
    dot.className = 'sess' + (ses ? ' ' + ses.cls : '');
    dot.title = ses?.label || '';

    // Kurs: geänderte Endziffern farbig (grün = gestiegen, rot = gefallen)
    const d = digitsOf(q);
    const text = fmtNum(q.lp, d);
    const prev = this.lastText[s];
    let ticked = false;
    if (prev != null && q.lp != null && text !== prev) {
      ticked = true;
      const prevNum = this.quotes[s]._prevLp;
      this.tickDir[s] = prevNum != null && q.lp < prevNum ? 'down' : 'up';
      let i = 0;
      while (i < text.length && text[i] === prev[i]) i++;
      this.tickFrom = this.tickFrom || {};
      this.tickFrom[s] = i;
    }
    if (q.lp != null) {
      this.quotes[s]._prevLp = q.lp;
      this.lastText[s] = text;
    }
    const lp = li.querySelector('.lp');
    const from = this.tickFrom?.[s];
    lp.innerHTML = from == null || q.lp == null
      ? escapeHtml(text)
      : escapeHtml(text.slice(0, from)) + `<span class="${this.tickDir[s]}">${escapeHtml(text.slice(from))}</span>`;
    if (ticked) flashTick(lp, this.tickDir[s]);

    const cls = q.ch == null ? '' : q.ch >= 0 ? 'up' : 'down';
    const ch = li.querySelector('.ch');
    ch.textContent = q.ch == null ? '–' : fmtNum(q.ch, d);
    ch.className = 'ch ' + cls;
    const chp = li.querySelector('.chp');
    chp.textContent = q.chp == null ? '–' : fmtNum(q.chp, 2) + '%';
    chp.className = 'chp ' + cls;

    // Vor-/nachbörslich (nur in der Handy-Ansicht sichtbar): ☀ Kurs  Änderung  Änderung %
    const ext = li.querySelector('.ext');
    const pre = q.current_session === 'pre_market', post = q.current_session === 'post_market';
    const nt = q.current_session === 'night' ? this.night[s] : null;
    if (nt?.price != null && q.lp != null) {
      // Nachthandel: ☾ Kurs  Änderung  Änderung % (zum Schluss der regulären Sitzung, wie vor-/nachbörslich)
      const nch = nt.price - q.lp, nchp = q.lp ? (nch / q.lp) * 100 : 0;
      const ec = nch >= 0 ? 'up' : 'down';
      const sign = nch > 0 ? '+' : '';
      ext.className = 'ext night';
      ext.title = t('Nachthandel');
      const html = NIGHT_ICON + `<span class="ext-lp">${escapeHtml(fmtNum(nt.price, Math.max(d, priceDigits(nt.price))))}</span>`
        + `<span class="${ec}">${sign}${escapeHtml(fmtNum(nch, d))}</span><span class="${ec}">${sign}${escapeHtml(fmtNum(nchp, 2))}%</span>`;
      if (ext.innerHTML !== html) ext.innerHTML = html;
      ext.hidden = false;
    } else if ((pre || post) && q.rtc != null) {
      const ec = q.rch == null ? '' : q.rch >= 0 ? 'up' : 'down';
      const sign = q.rch > 0 ? '+' : '';
      ext.className = 'ext ' + (pre ? 'pre' : 'post');
      ext.title = pre ? t('Vorbörslich') : t('Nachbörslich');
      ext.innerHTML = EXT_ICON + `<span class="ext-lp">${escapeHtml(fmtNum(q.rtc, priceDigits(q.rtc)))}</span>`
        + (q.rch == null ? '' : `<span class="${ec}">${sign}${escapeHtml(fmtNum(q.rch, d))}</span><span class="${ec}">${sign}${escapeHtml(fmtNum(q.rchp, 2))}%</span>`);
      ext.hidden = false;
    } else if (!ext.hidden) {
      ext.hidden = true;
      ext.textContent = '';
    }
  }

  // ---------------------------------------------------------------- Fußleiste
  renderFoot() {
    const s = this.active;
    const foot = this.el.foot;
    if (!s) {
      foot.innerHTML = '';
      return;
    }
    const q = this.quotes[s] || {};
    const key = s + '|' + (this.detailsSymbol === s) + '|' + !!this.notes[s] + '|' + (q.description || '') + '|' + logoIds(q).join(',');
    if (foot.dataset.key === key) return; // nur bei Änderungen neu aufbauen (Hover bleibt erhalten)
    foot.dataset.key = key;
    foot.innerHTML = `
      <button class="wl-foot-sym" data-act="details" title="${escapeHtml(q.description || s)} – ${t('Details')}">${logoHtml(s, 22, q)}<span>${escapeHtml(shortOf(s))}</span></button>
      <span class="wl-foot-acts">
        <button class="icon-btn small${this.detailsSymbol === s ? ' on' : ''}" data-act="details" title="${t('Details ein/aus')}">${ICON.details}</button>
        <button class="icon-btn small${this.notes[s] ? ' on' : ''}" data-act="note" title="${this.notes[s] ? t('Notiz bearbeiten') : t('Notiz schreiben')}">${ICON.note}</button>
        <button class="icon-btn small" data-act="more" title="${t('Weitere Funktionen')}">${ICON.more}</button>
      </span>`;
  }

  // ---------------------------------------------------------------- Details
  /** full: Gerüst neu aufbauen (Symbolwechsel); sonst nur die Kurswerte aktualisieren. */
  renderDetails(full = false) {
    const s = this.detailsSymbol;
    for (const [sym, li] of this.rows) li.classList.toggle('details-open', sym === s);
    this.renderFoot();
    this.detailsEl.hidden = !s;
    if (!s) {
      this.detailsEl.innerHTML = '';
      this.detailsEl.dataset.symbol = '';
      return;
    }
    if (full || this.detailsEl.dataset.symbol !== s) {
      this.detailsEl.dataset.symbol = s;
      this.detailsEl.innerHTML = `
        <button class="icon-btn small d-close" data-close title="${t('Details schließen')}">✕</button>
        <div class="d-live"></div>
        <label class="d-note-lbl" for="dNote">${t('Notiz')}</label>
        <textarea class="d-note" id="dNote" rows="2" placeholder="${t('Eigene Notiz zu {s} …', { s: escapeHtml(shortOf(s)) })}">${escapeHtml(this.notes[s] || '')}</textarea>`;
    }
    const q = this.quotes[s] || {};
    const short = shortOf(s);
    const d = digitsOf(q);
    const up = (q.ch ?? 0) >= 0;
    const cls = q.ch == null ? '' : up ? 'up' : 'down';
    const lo = q.low_price, hi = q.high_price;
    const pos = lo != null && hi != null && hi > lo && q.lp != null ? Math.min(100, Math.max(0, ((q.lp - lo) / (hi - lo)) * 100)) : null;
    const ses = SESSION[q.current_session];
    this.detailsEl.querySelector('.d-live').innerHTML = `
      <div class="d-sym">${logoHtml(s, 22, q)}${escapeHtml(short)}</div>
      <div class="d-desc">${escapeHtml(q.description || '')} · ${escapeHtml(s.split(':')[0])}${q.type ? ' · ' + escapeHtml(q.type) : ''}</div>
      <div><span class="d-price">${fmtNum(q.lp, d)}</span><span class="d-cur">${escapeHtml(q.currency_code || '')}</span>
      <span class="d-ch ${cls}">${q.ch == null ? '' : (up ? '+' : '') + fmtNum(q.ch, d) + ' (' + (up ? '+' : '') + fmtNum(q.chp, 2) + ' %)'}</span></div>
      <div class="d-state">${ses ? `<i class="sess ${ses.cls}"></i>${ses.label}` : q.current_session === 'market' ? '<i class="sess open"></i>' + t('Markt geöffnet') : ''}${typeof q.update_mode === 'string' && q.update_mode.startsWith('delayed') ? ' · <span class="dl">D</span> ' + t('verzögerte Kurse') : ''}</div>
      ${pos == null ? '' : `<div class="d-range"><div class="d-range-lbl"><span>${t('Tagesspanne')}</span></div><div class="d-range-bar"><i style="left:calc(${pos}% - 1px)"></i></div><div class="d-range-lbl"><span>${fmtNum(lo, d)}</span><span>${fmtNum(hi, d)}</span></div></div>`}
      <dl>
        <dt>${t('Eröffnung')}</dt><dd>${fmtNum(q.open_price, d)}</dd>
        <dt>${t('Vortag')}</dt><dd>${fmtNum(q.prev_close_price, d)}</dd>
        <dt>${t('Hoch')}</dt><dd>${fmtNum(hi, d)}</dd>
        <dt>${t('Tief')}</dt><dd>${fmtNum(lo, d)}</dd>
        <dt>${t('Volumen')}</dt><dd>${q.volume != null && q.volume < 1e90 ? fmtBig(q.volume) : '–'}</dd>
      </dl>`;
  }
}
