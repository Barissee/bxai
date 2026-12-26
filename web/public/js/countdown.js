// Countdown bis zum Schluss der aktuellen Kerze, direkt unter dem Preisschild auf der Preisachse – immer an,
// gleiche Farbe und Breite wie das Preisschild, sodass beide wie ein Kasten aussehen (Kurs oben, Zeit unten).
import { INTRADAY, TF_SECONDS } from './util.js';
import { t } from './i18n.js';
import { exchangeClock, lastPriceAt, quietLimit, quietMin, sessionNow, sessionsOn, streams } from './hours.js';

const pad = (n) => String(n).padStart(2, '0');

/** Minuten seit Mitternacht in einer Zeitzone -> UTC-Zeitpunkt (ms) am Kalendertag von `dayMs` in dieser Zone. */
function zonedTime(dayMs, minutes, tz) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(new Date(dayMs)).map((p) => [p.type, p.value]));
  const guess = Date.UTC(+parts.year, +parts.month - 1, +parts.day, Math.floor(minutes / 60), minutes % 60);
  // Versatz der Zone zu diesem Zeitpunkt herausrechnen
  const f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
  const p = Object.fromEntries(f.formatToParts(new Date(guess)).map((x) => [x.type, x.value]));
  const asZone = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute);
  return guess - (asZone - guess);
}

// Welche Phasen (Kursfeld current_session) die geladene Handelszeit des Charts enthält
const OPEN_IN = {
  regular: ['market'],
  extended: ['market', 'pre_market', 'post_market'],
  premarket: ['pre_market'],
  postmarket: ['post_market'],
  '24h': ['market', 'pre_market', 'post_market'], // Nachthandel meldet „out_of_session“: dann die Handelszeiten fragen
};
const DAY = 86_400_000;
const ASK_MIN = 4; // so viele Minuten ohne Kurs: nachsehen, wie oft bei dem Symbol sonst Kurse kommen

// Als Achsen-Label der Hauptserie (Series-Primitive): der Chart zeichnet es im selben Bild wie
// das Preisschild – gleiche Schrift, keine Verzögerung beim Zoomen/Verschieben.
//
// Lage: das Label sitzt (für den Chart-Kern) einen Hauch unter dem Kurs. Beim Ordnen der Preisschilder
// (keine Überlappung) kommt es so immer direkt nach dem Preisschild und wird genau darunter gelegt – vorher
// lag es 1,5 Zeilen tiefer, und jedes Schild dazwischen (zweite Preismarke, Indikatorwert) schob es weg.
//
// Zeit: die laufende Kerze endet an der nächsten Kerzengrenze nach „jetzt“ (nie mehr als ein Zeitrahmen
// entfernt, also im Minutenchart nie Stunden), höchstens am Ende der Sitzung.
//
// Er läuft nur, wenn wirklich gehandelt wird, bei jedem Symbol: Die Kursquelle muss „offen“ melden (current_session, sonst die
// Handelszeiten) UND es müssen Kurse kommen. Bleiben sie aus, ist er nach 5 Minuten weg, bei wenig gehandelten Symbolen nach
// 30 (hours.js, quietLimit). Mit dem nächsten Kurs ist er sofort wieder da. Prüfung: node test/timer.mjs
export class CandleCountdown {
  /**
   * @param view ChartView; quoteOf(): Kursfelder des Chart-Symbols (oder null); replayActive(): Replay läuft;
   *   dense(symbol, kurs): kommt sonst fast jede Minute ein Kurs? true / false / undefined (wird gerade nachgesehen)
   */
  constructor(view, { quoteOf = () => null, replayActive = () => false, dense = () => false } = {}) {
    this.view = view;
    this.quoteOf = quoteOf;
    this.dense = dense;
    this.replayActive = replayActive;
    this.series = null;
    this.request = null;
    this.state = { visible: false, y: 0, text: '', bg: '#000000', fg: '#ffffff' };
    const st = this.state;
    this.axisView = {
      coordinate: () => st.y,
      text: () => st.text,
      textColor: () => st.fg,
      backColor: () => st.bg,
      visible: () => st.visible,
      tickVisible: () => false,
    };
    this.attach();
    view.on('type', () => this.attach()); // Diagrammtyp gewechselt: neue Serie
    for (const ev of ['data', 'tick', 'barAdded', 'symbolSettings']) view.on(ev, () => this.request?.());
    // genau zum Sekundenwechsel, sonst springt die Anzeige mal zwei Sekunden auf einmal
    const tick = () => {
      if (this.timer === null) return; // aufgeräumt
      this.request?.();
      this.timer = setTimeout(tick, 1000 - (Date.now() % 1000) + 5);
    };
    tick();
  }

  /** Aufräumen (Chartfenster geschlossen). */
  destroy() {
    clearTimeout(this.timer);
    this.timer = null;
    this.request = null;
    try { this.series?.detachPrimitive(this); } catch { /* Serie schon entfernt */ }
    this.series = null;
  }

  attach() {
    if (this.series === this.view.series) return;
    try { this.series?.detachPrimitive(this); } catch { /* alte Serie schon entfernt */ }
    this.series = this.view.series;
    this.series?.attachPrimitive(this);
  }

  // ---- Primitive-Schnittstelle
  attached({ requestUpdate }) { this.request = requestUpdate; }
  detached() { this.request = null; }
  // immer dieselbe Liste: der Chart-Kern merkt sich daran seine Hülle samt der beim Ordnen verschobenen Lage
  // (eine neue Liste je Bild = neue Hülle = Label wieder an der Ausgangsstelle, über dem Preisschild)
  priceAxisViews() { return (this.axisViews ??= [this.axisView]); }
  /** Vor jedem Zeichnen: Text und Position (direkt unter dem Preisschild) berechnen. */
  updateAllViews() {
    const v = this.view, st = this.state;
    st.visible = false;
    const bar = v.bars.at(-1);
    if (!bar || !this.series || this.replayActive()) return;
    const now = Date.now();
    const end = this.closeTime(bar, now);
    const left = end == null ? -1 : end - now;
    // Markt zu, unbekannt oder unplausibel weit weg: nichts zeigen
    if (!(left > 0) || left > 40 * DAY) return;
    const y = this.series.priceToCoordinate(bar.close);
    if (y == null) return;
    const fs = v.chart.options().layout.fontSize || 12;
    st.y = y + 0.01; // siehe oben: beim Ordnen direkt hinter dem Preisschild
    const s = Math.ceil(left / 1000) - 1 < 0 ? 0 : Math.ceil(left / 1000) - 1; // 59 … 0 wie eine Uhr
    const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
    const text = d ? `${d}${t('T')} ${pad(h)}:${pad(m)}` : h ? `${pad(h)}:${pad(m)}:${pad(sec)}` : `${pad(m)}:${pad(sec)}`;
    // so breit wie das Preisschild darüber: der Chart-Kern bemisst das Kästchen nach dem Text, also mit
    // Leerzeichen auf die Breite des Preistextes auffüllen (beidseitig, damit der Countdown mittig steht)
    let price = '';
    try { price = this.series.priceFormatter().format(bar.close); } catch { /* ohne Preis: nicht auffüllen */ }
    st.text = padToWidth(text, price, fs, v.chart.options().layout.fontFamily);
    // Farben wie das Preisschild: Hintergrund = Farbe der Preislinie (sonst Serienfarbe),
    // Schrift schwarz oder weiß je nach Helligkeit
    const o = this.series.options();
    const c = contrast(o.priceLineColor || o.color || o.lineColor || o.upColor || '#787b86');
    st.bg = c.bg;
    st.fg = c.fg;
    st.visible = true;
  }

  /** Handelszeiten des aktuellen Symbols; null, solange sie noch laden; ohne `times`, wenn es keine gibt. */
  sessionTimes() {
    const st = this.view.sessionTimes;
    return st && (!st.symbol || st.symbol === this.view.symbol) ? st : null;
  }

  /** Wird in der geladenen Handelszeit gerade gehandelt? true / false / null (noch kein Live-Kurs: unbekannt). */
  isOpen(now, bar = this.view.bars.at(-1)) {
    const session = this.view.session || 'regular', st = this.sessionTimes(), q = this.quoteOf?.(), cs = q?.current_session;
    if (q?.type === 'economic') return false; // Wirtschaftsdaten: kein Handel, neue Werte kommen nur ab und zu
    // Letzter Kurs laut Kerzen: läuft die letzte noch, gerade eben, sonst an ihrem Ende
    const start = bar?.time || 0, byBar = Math.min(now / 1000, start + (TF_SECONDS[this.view.tf] || 0));
    if (cs && (OPEN_IN[session] || OPEN_IN.regular).includes(cs)) {
      const at = lastPriceAt(q), quiet = quietMin(q, now, at ? Math.max(at, start) : byBar);
      if (quiet <= ASK_MIN) return true;
      // vor- und nachbörslich sind lange Pausen bei Aktien normal
      return quiet <= quietLimit(q, st, () => (cs === 'market' || streams(q) ? this.dense(this.view.symbol, q) : false));
    }
    if (cs && session !== '24h') return false;
    if (!st?.times) return null;
    if (this.sessionAt(now) == null) return false;
    return cs ? quietMin(q, now, byBar) <= 30 : null; // Nachthandel: seine Kurse stehen nur in den Kerzen
  }

  /** Zeitpunkt (ms), an dem die laufende Kerze schließt; null = nichts zeigen. */
  closeTime(bar, now = Date.now()) {
    const v = this.view, tf = v.tf, start = bar.time * 1000;
    const open = this.isOpen(now, bar);
    if (INTRADAY.has(tf)) {
      const step = TF_SECONDS[tf] * 1000;
      if (!(step > 0)) return null;
      // Unbekannt, ob gehandelt wird: nur zählen, solange die letzte Kerze selbst noch läuft
      if (open === false || (open == null && !(now >= start && now < start + step))) return null;
      // nächste Kerzengrenze nach jetzt (auch wenn seit der letzten Kerze nichts gehandelt wurde); stammt die
      // letzte Kerze aus einer früheren Sitzung, zählen die Kerzen ab Beginn der laufenden
      const s = this.sessionAt(now);
      const base = s && start < s.start ? s.start : start;
      let end = base + (Math.floor((now - base) / step) + 1) * step;
      // letzte Kerze der Sitzung ist kürzer: z. B. 1h ab 15:30 schließt um 16:00
      if (s && end > s.end && s.end > now) end = s.end;
      return end;
    }
    if (open === false) return null;
    const bg = v.sessionBg;
    // Tages-/Wochen-/Monatskerzen von Börsen: Schluss = Ende der regulären Handelszeit (an verkürzten Tagen früher)
    const st = this.sessionTimes();
    const regularOn = (dayMs) => (st && bg?.regular && bg.tz ? sessionsOn(st, 'regular', exchangeClock(bg.tz, dayMs).day).at(-1) : null);
    const sessionEnd = (dayMs) => (bg?.regular && bg.tz ? zonedTime(dayMs, regularOn(dayMs)?.[1] ?? bg.regular[1], bg.tz) : null);
    let end = null;
    if (tf === 'D') {
      end = sessionEnd(now) ?? start + (Math.floor((now - start) / DAY) + 1) * DAY;
      if (end <= now && open) end = start + (Math.floor((now - start) / DAY) + 1) * DAY; // z. B. Nachthandel
    } else if (tf === 'W') {
      const wEnd = start + (Math.floor((now - start) / (7 * DAY)) + 1) * 7 * DAY;
      // Freitag – oder der letzte Handelstag davor, wenn Freitag Feiertag ist
      const last = [2.5, 3.5, 4.5, 5.5].find((n) => regularOn(wEnd - n * DAY)) ?? 2.5;
      end = bg?.regular ? sessionEnd(wEnd - last * DAY) ?? wEnd : wEnd;
    } else if (tf === 'M') {
      const d = new Date(now);
      end = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1);
    }
    if (end == null || end <= now) return null;
    // ohne Live-Kurs und Handelszeiten nur, wenn die letzte Kerze die laufende ist
    if (open == null && end - start > (tf === 'M' ? 32 : tf === 'W' ? 8 : 1.5) * DAY) return null;
    return end;
  }

  /** Beginn der Sitzung, in der `ms` liegt (ms), oder null. */
  openSince(ms) { return this.sessionAt(ms)?.start ?? null; }

  /**
   * Sitzung, in der `ms` liegt: { start, end } (ms) oder null (geschlossen oder Handelszeiten unbekannt).
   * Das Format der Handelszeiten und die Sonderfälle (verkürzte Tage, Feiertage) stehen in hours.js.
   */
  sessionAt(ms) {
    const st = this.sessionTimes();
    const id = this.view.session || 'regular';
    if (!st?.times?.[id]) return null;
    // Das Ergebnis ist innerhalb einer Minute gleich; bei jedem Kurs neu zu rechnen (Zeitzone) kostet am Handy viel
    const minute = Math.floor(ms / 60_000), memo = this.sessionMemo;
    if (memo?.minute === minute && memo.st === st && memo.id === id) return memo.value;
    const value = sessionNow(st, id, ms);
    this.sessionMemo = { minute, st, id, value };
    return value;
  }
}

// ---------------------------------------------------------------- Farben wie das Preisschild
let colorCtx = null;
const contrastCache = new Map();
/** Wie generateContrastColors() in bxchart/model/colors.js: Hintergrund ohne Transparenz, Schrift schwarz/weiß. */
function contrast(color) {
  let c = contrastCache.get(color);
  if (c) return c;
  colorCtx ??= document.createElement('canvas').getContext('2d');
  colorCtx.fillStyle = '#000';
  colorCtx.fillStyle = color;
  const s = colorCtx.fillStyle; // „#rrggbb“ oder „rgba(r, g, b, a)“
  const [r, g, b] = s.startsWith('#') ? [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16)) : s.match(/[\d.]+/g).map(Number);
  c = { bg: `rgb(${r}, ${g}, ${b})`, fg: 0.199 * r + 0.687 * g + 0.114 * b > 160 ? 'black' : 'white' };
  contrastCache.set(color, c);
  if (contrastCache.size > 50) contrastCache.delete(contrastCache.keys().next().value);
  return c;
}

// ---------------------------------------------------------------- Breite angleichen
const FIG = ' ', HAIR = ' '; // Ziffernbreite / sehr schmales Leerzeichen
let measureCtx = null;
const padCache = new Map();
/** `text` mit Leerzeichen links und rechts auffüllen, bis es in der Achsenschrift so breit ist wie `target`. */
function padToWidth(text, target, size, family) {
  if (!target) return text;
  const key = text.replace(/\d/g, '0') + '|' + target.replace(/\d/g, '0') + '|' + size + '|' + family;
  let fill = padCache.get(key);
  if (!fill) {
    measureCtx ??= document.createElement('canvas').getContext('2d');
    measureCtx.font = `${size}px ${family}`;
    const w = (x) => measureCtx.measureText(x).width;
    const goal = Math.ceil(w(target)); // der Chart-Kern rundet die Textbreite auf ganze Pixel
    let l = '', r = '';
    for (const ch of [FIG, HAIR]) {
      for (let i = 0; i < 40; i++) {
        const nl = i % 2 ? l : l + ch, nr = i % 2 ? r + ch : r;
        if (Math.ceil(w(nl + text + nr)) > goal) break; // nie breiter als das Preisschild
        l = nl;
        r = nr;
      }
    }
    padCache.set(key, (fill = [l, r]));
    if (padCache.size > 200) padCache.delete(padCache.keys().next().value);
  }
  return fill[0] + text + fill[1];
}
