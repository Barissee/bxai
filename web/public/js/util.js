// Kleine Hilfen, die alle Module brauchen.
import { t, locale } from './i18n.js';

export const $ = (id) => document.getElementById(id);

/** Browser-Speicher – nur Komfort, kann fehlen (privates Fenster). */
// Gespeicherte Einstellungen. Mit Konto (boot.js): eigener Bereich je Benutzer im localStorage
// („fv.u.<name>.“) als Zwischenspeicher, jede Änderung geht zusätzlich an den Server (onSet).
let storePrefix = 'fv.';
let storeOnSet = null;
let storeMem = null; // Map key -> value (Daten des Kontos; maßgeblich, localStorage ist nur Zwischenspeicher)
/** Steht im Bereich eines Kontos, solange sein Zwischenspeicher vollständig ist: nur dann darf boot.js damit ohne Server starten. */
export const CACHE_FULL = '~full';
/** Wert passt nicht mehr in den Browser-Speicher: der Zwischenspeicher ist ab jetzt lückenhaft. */
function cacheBroken() {
  try { localStorage.removeItem(storePrefix + CACHE_FULL); } catch { /* kein Speicher */ }
}
/** Bereich, Daten und Rückmeldung für Änderungen setzen (vor dem Laden der App, siehe boot.js). */
export function setStoreScope(prefix, onSet, data) {
  storePrefix = prefix;
  storeOnSet = onSet;
  storeMem = data ? new Map(Object.entries(data)) : null;
}
/** Änderung von einem anderen Gerät übernehmen (nicht zurück zum Server). Liefert true, wenn sich etwas
 *  geändert hat; dann bekommt die App das Ereignis „fv-store“ ({ detail: { key } }) zum Neuzeichnen. */
export function storeRemote(key, value) {
  if (!storeMem) return false;
  if (storeMem.has(key) && JSON.stringify(storeMem.get(key)) === JSON.stringify(value)) return false;
  storeMem.set(key, value);
  try {
    localStorage.setItem(storePrefix + key, JSON.stringify(value));
  } catch { cacheBroken(); /* nur Zwischenspeicher */ }
  dispatchEvent(new CustomEvent('fv-store', { detail: { key } }));
  return true;
}
export const store = {
  get(key, fallback) {
    if (storeMem) {
      const v = storeMem.get(key);
      return v == null && !storeMem.has(key) ? fallback : structuredClone(v); // Kopie: wie bei JSON.parse
    }
    try {
      const v = localStorage.getItem(storePrefix + key);
      return v == null ? fallback : JSON.parse(v);
    } catch {
      return fallback;
    }
  },
  /** auto: von selbst Aufgeräumtes (kein Wunsch des Nutzers) – hat Nachrang vor Änderungen von anderswo (boot.js). */
  set(key, value, auto = false) {
    const text = JSON.stringify(value === undefined ? null : value);
    let base = 'null';
    if (storeMem) {
      if (storeMem.has(key)) base = JSON.stringify(storeMem.get(key));
      // Steht schon genau so da (z. B. gerade von einem anderen Gerät gekommen): nicht noch einmal senden – das überschriebe,
      // was dort inzwischen als Nächstes geändert wurde
      if (storeMem.has(key) && base === text) return;
      storeMem.set(key, JSON.parse(text));
    }
    try {
      localStorage.setItem(storePrefix + key, text);
    } catch { cacheBroken(); /* Speicher voll: der Server hat die Daten trotzdem */ }
    storeOnSet?.(key, value, auto ? base : null);
  },
  /** Alle belegten Schlüssel mit diesem Anfang. */
  keys(prefix) {
    if (storeMem) return [...storeMem].filter(([k, v]) => k.startsWith(prefix) && v != null).map(([k]) => k);
    try {
      return Object.keys(localStorage).filter((k) => k.startsWith(storePrefix + prefix) && localStorage.getItem(k) !== 'null').map((k) => k.slice(storePrefix.length));
    } catch {
      return [];
    }
  },
};

/** Beschriftung des Knopfs mit der Farbpalette: was ein Klick zeigt (Umschalten: js/design.js). */
export const viewLabel = () => (window.bxDesign?.view === 'ipad' ? t('Zur PC-Ansicht wechseln') : t('Zur iPad-Ansicht wechseln'));
/** Eintrag im Konto-Menü für den Stil: „Design · Apple → Klassisch“ (js/design.js). */
export const designLabel = () => {
  const names = ['Apple', t('Klassisch')];
  if (window.bxDesign?.classic) names.reverse();
  return t('Design') + ' · ' + names.join(' → ');
};

/** Kam vom Server gar keine brauchbare Antwort (kein Netz, Neustart, Fehlerseite des Tunnels statt JSON)? */
export const serverGone = (e) => e instanceof TypeError || e?.name === 'SyntaxError';

export const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

// ---------------------------------------------------------------- Zeitrahmen
// Kürzel wie bei TradingView: Minuten als Zahl („1“ … „1440“), Sekunden „5S“, Tage „D“/„2D“,
// Wochen „W“/„2W“, Monate „M“/„3M“.
const TF_MAX = { S: 3600, m: 1440, D: 365, W: 52, M: 12 };
const UNIT_SEC = { S: 1, m: 60, D: 86400, W: 604800, M: 2592000 };
/** Zeitrahmen zerlegen: { n, unit: 'S'|'m'|'D'|'W'|'M' } oder null, wenn ungültig. */
export function parseTf(tf) {
  const m = /^(\d{0,4})([SDWM]?)$/.exec(String(tf ?? ''));
  if (!m || (!m[1] && !m[2])) return null;
  const unit = m[2] || 'm';
  const n = m[1] === '' ? 1 : Number(m[1]);
  return n >= 1 && n <= TF_MAX[unit] ? { n, unit } : null;
}
/**
 * Nächstgrößere Zeiteinheit, wenn ein Symbol die gewählte nicht hat (Server-Code UNSUPPORTED_TF):
 * Sekunden -> 1 Minute, Minuten/Stunden -> Tag -> Woche -> Monat. Wirtschaftsdaten gibt es z. B. nur ab 1 Tag.
 */
export function biggerTf(tf) {
  const p = parseTf(tf);
  return (p && { S: '1', m: 'D', D: 'W', W: 'M' }[p.unit]) || null;
}
/** Einheitliche Schreibweise (1D -> D, 060 -> 60); null, wenn ungültig. */
export function normTf(tf) {
  const p = parseTf(tf);
  if (!p) return null;
  if (p.unit === 'm') return String(p.n);
  return (p.n === 1 && p.unit !== 'S' ? '' : String(p.n)) + p.unit;
}
/** Sekunden je Kerze für jeden gültigen Zeitrahmen: TF_SECONDS[tf]. */
export const TF_SECONDS = new Proxy({}, {
  get(_, k) {
    const p = typeof k === 'string' ? parseTf(k) : null;
    return p ? p.n * UNIT_SEC[p.unit] : undefined;
  },
});
/** Zeitrahmen unter einem Tag (Sekunden und Minuten): INTRADAY.has(tf). */
export const INTRADAY = { has: (tf) => ['S', 'm'].includes(parseTf(tf)?.unit) };

export function tfLabel(tf) {
  const p = parseTf(tf);
  if (!p) return String(tf);
  if (p.unit === 'S') return `${p.n}s`;
  if (p.unit === 'D') return p.n === 1 ? t('1T') : p.n + t('1T').slice(1);
  if (p.unit === 'W' || p.unit === 'M') return p.n + p.unit;
  return p.n >= 60 && p.n % 60 === 0 ? `${p.n / 60}h` : `${p.n}m`;
}

/**
 * Eingetippte Zahl: „1234.5“, „1234,5“, „1.234,5“ oder „1,234.5“. Kann ein Zeichen mit drei Ziffern dahinter
 * Tausender oder Nachkommastellen trennen („1.234“), gilt die Lesart, die näher an `near` liegt (z. B. am Kurs).
 * Keine Zahl: NaN.
 */
export function parseNum(s, near = null) {
  const v = String(s).replace(/[\s\u00a0'’]/g, '');
  if (!/^[-+]?[\d.,]*\d[\d.,]*$/.test(v)) return NaN;
  const seps = v.match(/[.,]/g) || [];
  if (!seps.length) return Number(v);
  const last = Math.max(v.lastIndexOf('.'), v.lastIndexOf(','));
  const whole = Number(v.replace(/[.,]/g, '')); // alle Zeichen trennen Tausender
  const dec = Number(v.slice(0, last).replace(/[.,]/g, '') + '.' + v.slice(last + 1)); // das letzte ist das Komma
  const same = seps.every((c) => c === seps[0]);
  if (same && seps.length > 1) return whole; // 1.234.567
  if (!same || v.length - last - 1 !== 3 || !(near > 0)) return dec;
  const off = (x) => Math.abs(Math.log(x / near));
  return off(whole) < off(dec) ? whole : dec;
}

const numFmt = []; // Nachkommastellen -> Intl.NumberFormat (toLocaleString legt bei jedem Aufruf eins neu an: langsam)
/** Zahl im Format der gewählten Sprache mit fester Nachkommazahl. */
export function fmtNum(v, digits = 2) {
  if (v == null || !Number.isFinite(v)) return '–';
  return (numFmt[digits] ??= new Intl.NumberFormat(locale, { minimumFractionDigits: digits, maximumFractionDigits: digits })).format(v);
}

/** Große Zahlen kurz: 1,23 Mio. */
export function fmtBig(v) {
  if (v == null || !Number.isFinite(v)) return '–';
  const a = Math.abs(v);
  if (a >= 1e12) return fmtNum(v / 1e12, 2) + t(' Bio.');
  if (a >= 1e9) return fmtNum(v / 1e9, 2) + t(' Mrd.');
  if (a >= 1e6) return fmtNum(v / 1e6, 2) + t(' Mio.');
  if (a >= 1e3) return fmtNum(v / 1e3, 2) + t(' Tsd.');
  return fmtNum(v, a < 10 ? 4 : 2);
}

/** Sinnvolle Nachkommastellen für einen Preis. */
export function priceDigits(v) {
  const a = Math.abs(v);
  if (!Number.isFinite(a) || a === 0) return 2;
  if (a >= 10) return 2;
  if (a >= 1) return 4;
  if (a >= 0.01) return 5;
  return 8;
}

export function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

/** Farbe für das Kürzel-Symbol in Listen (stabil je Name). */
export function colorFor(text) {
  let h = 0;
  for (const c of String(text)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return `hsl(${h % 360} 55% 45%)`;
}

export function debounce(fn, ms) {
  let t = 0;
  return (...a) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...a), ms);
  };
}

/** Kleines Ereignissystem. */
export { Emitter } from './emitter.js';

/** Stern rechts in einer Menüzeile: { on: () => boolean, toggle: () => void, title }. Das Menü bleibt beim Anklicken offen. */
function starFor(star) {
  const el = document.createElement('span');
  el.className = 'menu-star';
  el.title = star.title || '';
  el.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M12 3.500l2.600 5.300 5.900.9-4.300 4.100 1 5.800-5.200-2.700-5.200 2.700 1-5.800-4.300-4.100 5.900-.9z" stroke="currentColor" stroke-width="1.200" stroke-linejoin="round"/></svg>';
  const show = () => el.classList.toggle('on', star.on());
  show();
  el.addEventListener('click', (e) => {
    e.stopPropagation();
    star.toggle();
    show();
  });
  return el;
}

/** Schwebendes Menü unter einem Element öffnen; schließt bei Klick daneben. */
export function openMenu(menu, anchor, items, onPick) {
  menu.replaceChildren(
    ...items.map((it) => {
      if (it.header) {
        const h = document.createElement('div');
        h.className = 'menu-head';
        h.textContent = it.header;
        return h;
      }
      const b = document.createElement('button');
      b.type = 'button';
      if (it.active) b.classList.add('active');
      if (it.disabled) b.disabled = true;
      if (it.title) b.title = it.title;
      b.innerHTML = `${it.icon || ''}<span>${escapeHtml(it.label)}</span>${it.kbd ? `<span class="kbd">${escapeHtml(it.kbd)}</span>` : ''}${it.hint ? `<span class="hint">${escapeHtml(it.hint)}</span>` : ''}`;
      b.addEventListener('click', () => {
        close();
        onPick(it);
      });
      if (it.star) b.append(starFor(it.star));
      return b;
    }),
  );
  menu.hidden = false;
  const r = anchor.getBoundingClientRect();
  const mw = menu.offsetWidth, mh = menu.offsetHeight;
  let left = r.left, top = r.bottom + 4;
  if (anchor.closest('.toolbar') && !phoneMq.matches) {
    left = r.right + 4;
    top = r.top;
  }
  menu.style.left = Math.max(4, Math.min(left, innerWidth - mw - 4)) + 'px';
  menu.style.top = Math.max(4, Math.min(top, innerHeight - mh - 4)) + 'px';
  const outside = (e) => {
    if (!menu.contains(e.target) && !anchor.contains(e.target)) close();
  };
  const esc = (e) => e.key === 'Escape' && close();
  function close() {
    menu.hidden = true;
    document.removeEventListener('pointerdown', outside, true);
    document.removeEventListener('keydown', esc, true);
  }
  setTimeout(() => {
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('keydown', esc, true);
  });
  return close;
}

/** Dialog öffnen/schließen (Backdrop-Klick, ✕ und Esc schließen). */
export function setupDialog(el, onClose) {
  const close = () => {
    el.hidden = true;
    onClose?.();
  };
  el.addEventListener('pointerdown', (e) => {
    if (e.target === el) close();
  });
  el.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', close));
  el.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      close();
    }
  });
  return { open: () => (el.hidden = false), close, get isOpen() { return !el.hidden; } };
}

/** iOS-Kurve für Blätter und Zurückfedern (wie UISheetPresentationController). */
export const IOS_EASE = 'cubic-bezier(.32, .72, 0, 1)';

/**
 * Geschwindigkeit einer Geste in px/ms aus den letzten ~100 ms (nicht über die ganze Geste gemittelt –
 * so zählt ein kurzes Schnippen am Ende, wie bei nativen Apps).
 */
export function velocityTracker() {
  let pts = [];
  return {
    add(v, t = performance.now()) {
      pts.push({ v, t });
      while (pts.length > 2 && t - pts[0].t > 100) pts.shift();
    },
    get() {
      if (pts.length < 2) return 0;
      const a = pts[0], b = pts.at(-1);
      // Finger zuletzt angehalten: keine Wucht mehr
      if (performance.now() - b.t > 80) return 0;
      return (b.v - a.v) / Math.max(1, b.t - a.t);
    },
    reset() { pts = []; },
  };
}

/** Blatt nach unten hinausgleiten lassen, dann close() (Stil danach zurücksetzen). */
export function slideOut(sheet, close, ms = 260) {
  sheet.style.transition = `transform ${ms}ms ${IOS_EASE}`;
  sheet.style.transform = `translateY(${sheet.offsetHeight + 20}px)`;
  setTimeout(() => {
    close();
    sheet.style.transition = 'none';
    sheet.style.transform = '';
    sheet.classList.remove('m-dragging');
    requestAnimationFrame(() => { sheet.style.transition = ''; });
  }, ms - 20);
}

/**
 * Handy: Blatt von überall nach unten wegwischen (nicht auf Knöpfen/Eingabefeldern).
 * Ist ein Bereich darin nach unten gescrollt, scrollt die Geste erst ihn; erst ganz oben zieht sie das Blatt.
 * Weit genug oder schnell nach unten geschnippt → hinausgleiten und close(), sonst federt das Blatt zurück.
 * Bewegt wird nur per transform, gebündelt einmal pro Bild (requestAnimationFrame).
 */
export function swipeDown(sheet, close) {
  const SKIP = 'button, a, input, select, textarea, label, [contenteditable], [data-drag], .m-grip, .os-grip, .no-swipe';
  let s = null, raf = 0;
  const vel = velocityTracker();
  const scroller = (n) => {
    for (; n && n !== sheet; n = n.parentElement) {
      if (n.scrollHeight > n.clientHeight + 1 && /(auto|scroll)/.test(getComputedStyle(n).overflowY)) return n;
    }
    return null;
  };
  const paint = () => {
    raf = 0;
    if (s?.on) sheet.style.transform = `translateY(${s.dy}px)`;
  };
  sheet.addEventListener('touchstart', (e) => {
    s = null;
    if (e.touches.length !== 1 || e.target.closest(SKIP)) return;
    const t0 = e.touches[0];
    s = { x: t0.clientX, y: t0.clientY, sc: scroller(e.target), on: false, dy: 0 };
  }, { passive: true });
  sheet.addEventListener('touchmove', (e) => {
    if (!s) return;
    const t0 = e.touches[0];
    const dx = t0.clientX - s.x, dy = t0.clientY - s.y;
    if (!s.on) {
      if (Math.abs(dy) < 8 && Math.abs(dx) < 8) return;
      // nur senkrecht nach unten, und nur wenn der Inhalt ganz oben steht
      if (dy <= 0 || Math.abs(dx) > Math.abs(dy) || (s.sc && s.sc.scrollTop > 0)) { s = null; return; }
      s.on = true;
      s.y = t0.clientY; // ab hier ohne Sprung
      sheet.style.transition = 'none';
      sheet.classList.add('m-dragging');
      vel.reset();
    }
    s.dy = Math.max(0, t0.clientY - s.y);
    vel.add(t0.clientY);
    raf ||= requestAnimationFrame(paint);
    if (e.cancelable) e.preventDefault();
  }, { passive: false });
  const end = () => {
    if (!s?.on) { s = null; return; }
    const { dy } = s;
    s = null;
    cancelAnimationFrame(raf);
    raf = 0;
    const v = vel.get(); // px/ms, positiv = nach unten
    if (v > 0.45 || (dy > Math.min(140, sheet.offsetHeight * 0.3) && v > -0.2)) return slideOut(sheet, close);
    // zurückfedern; die Wucht nach oben verkürzt den Weg (wirkt lebendiger)
    sheet.style.transition = `transform ${v < -0.3 ? 280 : 380}ms ${IOS_EASE}`;
    sheet.style.transform = '';
    sheet.classList.remove('m-dragging');
    setTimeout(() => { if (!s) sheet.style.transition = ''; }, 400);
  };
  sheet.addEventListener('touchend', end);
  sheet.addEventListener('touchcancel', end);
}

/** Handy-Ansicht (Tab-Leiste, Blätter): schmale Fenster bis 760 px und Tablets (iPad & Co.), die nur mit dem
 *  Finger bedient werden. Muss zu den @media-Regeln in style.css passen. Handys quer (unter 500 px hoch) bleiben
 *  bei der breiten Ansicht. */
export const PHONE_MQ = '(max-width: 760px), (hover: none) and (pointer: coarse) and (min-height: 500px)';
// Am PC und iPad lässt sich die Ansicht umschalten (design.js): dann gilt die gewählte statt der, die zum Gerät passt
export const phoneMq = window.bxDesign?.layoutMq(PHONE_MQ) ?? matchMedia(PHONE_MQ);
/** Gibt es eine Maus (oder ein Trackpad)? Fragt das Gerät selbst, unabhängig von der gewählten Ansicht. */
export const mouseMq = matchMedia('(hover: hover) and (pointer: fine)');

/**
 * Kurzer Haptik-Tick auf dem iPhone. Safari erlaubt Web-Apps keine Vibration – ein unsichtbarer iOS-Schalter
 * (<input type="checkbox" switch>, ab iOS 18) gibt beim Umschalten aber den System-Tick. Wirkt nur direkt
 * nach einer Berührung (Tippen, Loslassen); anderswo (Android) navigator.vibrate.
 */
let hapticEl = null;
export function haptic() {
  try {
    if (!/iP(hone|ad|od)|Macintosh/.test(navigator.userAgent) || !('ontouchend' in document)) return void navigator.vibrate?.(8);
    if (!hapticEl) {
      hapticEl = document.createElement('label');
      hapticEl.setAttribute('aria-hidden', 'true');
      hapticEl.style.cssText = 'position:fixed;left:-99px;top:0;width:1px;height:1px;overflow:hidden;opacity:0;pointer-events:none';
      const i = document.createElement('input');
      i.type = 'checkbox';
      i.setAttribute('switch', '');
      i.tabIndex = -1;
      hapticEl.append(i);
      document.body.append(hapticEl);
    }
    hapticEl.click();
  } catch { /* ohne Tick */ }
}

const PTR_SPIN = '<svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true">'
  + Array.from({ length: 8 }, (_, i) => `<rect x="11" y="2" width="2" height="6" rx="1" fill="currentColor" opacity="${(0.25 + (i / 8) * 0.75).toFixed(2)}" transform="rotate(${i * 45} 12 12)"/>`).join('')
  + '</svg>';

/**
 * Ziehen zum Aktualisieren (wie in iOS-Listen): ganz oben nach unten ziehen, Kreisel erscheint, ab der Schwelle
 * loslassen = refresh() (Promise). Die Liste folgt gedämpft dem Finger (nur transform, einmal pro Bild).
 * skip(): true = Geste gehört jemand anderem (z. B. Zeile wird gerade umsortiert).
 */
export function pullToRefresh(scroller, refresh, { skip = () => false } = {}) {
  const TH = 64;
  const ind = document.createElement('div');
  ind.className = 'm-ptr';
  ind.innerHTML = PTR_SPIN;
  scroller.before(ind);
  let s = null, raf = 0, busy = false;
  const paint = () => {
    raf = 0;
    if (!s?.on) return;
    scroller.style.transform = `translateY(${s.d}px)`;
    ind.style.transform = `translateY(${Math.min(s.d, TH) - 34}px) rotate(${s.d * 3}deg)`;
    ind.style.opacity = String(Math.min(1, s.d / TH));
  };
  const reset = (ms = 380) => {
    scroller.style.transition = ind.style.transition = `transform ${ms}ms ${IOS_EASE}, opacity ${ms}ms`;
    scroller.style.transform = '';
    ind.style.transform = 'translateY(-34px)';
    ind.style.opacity = '0';
    setTimeout(() => { scroller.style.transition = ind.style.transition = ''; ind.classList.remove('spin', 'ready'); }, ms);
  };
  scroller.addEventListener('touchstart', (e) => {
    s = null;
    if (busy || e.touches.length !== 1 || scroller.scrollTop > 0 || skip()) return;
    s = { x: e.touches[0].clientX, y: e.touches[0].clientY, on: false, d: 0 };
    ind.style.top = scroller.offsetTop + 'px'; // Kreisel sitzt oben an der Liste
  }, { passive: true });
  scroller.addEventListener('touchmove', (e) => {
    if (!s) return;
    const p = e.touches[0];
    const dy = p.clientY - s.y, dx = p.clientX - s.x;
    if (!s.on) {
      if (Math.abs(dy) < 6 && Math.abs(dx) < 6) return;
      if (dy <= 0 || Math.abs(dx) > Math.abs(dy) || scroller.scrollTop > 0 || skip()) { s = null; return; }
      s.on = true;
      s.y = p.clientY;
      scroller.style.transition = ind.style.transition = 'none';
    }
    if (skip()) { s = null; return reset(); }
    const raw = Math.max(0, p.clientY - s.y);
    s.d = TH * 1.9 * (1 - Math.exp(-raw / (TH * 2.2))); // Gummiband: wird zäher, je weiter
    ind.classList.toggle('ready', s.d >= TH);
    raf ||= requestAnimationFrame(paint);
    if (e.cancelable) e.preventDefault();
  }, { passive: false });
  const end = async () => {
    if (!s?.on) { s = null; return; }
    const go = s.d >= TH;
    s = null;
    cancelAnimationFrame(raf);
    raf = 0;
    if (!go) return reset();
    busy = true;
    haptic();
    scroller.style.transition = ind.style.transition = `transform 300ms ${IOS_EASE}`;
    scroller.style.transform = `translateY(${TH * 0.75}px)`;
    ind.style.transform = `translateY(${TH * 0.75 - 34}px)`;
    ind.classList.add('spin');
    const t0 = Date.now();
    try { await refresh(); } catch { /* Fehler zeigt die Liste selbst */ }
    await new Promise((ok) => setTimeout(ok, Math.max(0, 700 - (Date.now() - t0)))); // Kreisel kurz sichtbar lassen
    busy = false;
    reset();
  };
  scroller.addEventListener('touchend', end);
  scroller.addEventListener('touchcancel', end);
}

/** Symbol über das iOS-Teilen-Blatt schicken (Kurs und Änderung im Text, Link öffnet das Symbol in bxai.one). */
export function shareSymbol(sym, q = {}) {
  if (!navigator.share) return Promise.resolve();
  const short = sym.split(':').pop();
  const text = q.lp == null ? short
    : `${short} ${fmtNum(q.lp, priceDigits(q.lp))}${q.chp == null ? '' : ` (${q.chp >= 0 ? '+' : ''}${fmtNum(q.chp, 2)} %)`}`;
  return navigator.share({ title: `${short} · bxai.one`, text, url: `${location.origin}/?symbol=${encodeURIComponent(sym)}` }).catch(() => {});
}

/** Bild (Data-URL) über das Teilen-Blatt schicken; true = geteilt oder abgebrochen, false = geht hier nicht. */
export function shareImage(dataUrl, name, title) {
  try {
    const bin = atob(dataUrl.split(',')[1]);
    const buf = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
    const file = new File([buf], name, { type: 'image/png' });
    if (!navigator.canShare?.({ files: [file] })) return false;
    navigator.share({ files: [file], title }).catch(() => {});
    return true;
  } catch {
    return false;
  }
}
