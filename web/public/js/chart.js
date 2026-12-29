// Der Chart: eigener Kern (bxchart/) mit wechselbarem Charttyp, Legenden je Bereich und
// Umrechnung Zeit <-> Position (auch rechts von der letzten Kerze) für die Zeichnungen.
import * as BX from './bxchart/index.js';
import { DinoMarker } from './dino.js';
import { css, Emitter, INTRADAY, TF_SECONDS, fmtNum, escapeHtml, tfLabel, store } from './util.js';

/** Gitternetz (gilt für alle Charts): an/aus und Farbe je Richtung, leere Farbe = Farbe des Themes. */
export const GRID_DEFAULTS = { gridVert: true, gridHorz: true, gridVertColor: '', gridHorzColor: '' };
export const gridSettings = () => ({ ...GRID_DEFAULTS, ...store.get('chartGrid', {}) });
import { Indicators, DEFS } from './indicators.js';
import { t, locale } from './i18n.js';

export const CHART_TYPES = [
  { id: 'candles', label: t('Kerzen'), icon: '<svg viewBox="0 0 24 24" width="18" height="18"><path d="M8 3v3M8 16v5M16 5v4M16 17v3" stroke="currentColor" stroke-width="1.6"/><rect x="5.5" y="6" width="5" height="10" rx="1" fill="none" stroke="currentColor" stroke-width="1.6"/><rect x="13.5" y="9" width="5" height="8" rx="1" fill="currentColor"/></svg>' },
  { id: 'hollow', label: t('Hohle Kerzen'), icon: '<svg viewBox="0 0 24 24" width="18" height="18"><path d="M8 3v3M8 16v5M16 5v4M16 17v3" stroke="currentColor" stroke-width="1.6"/><rect x="5.5" y="6" width="5" height="10" rx="1" fill="none" stroke="currentColor" stroke-width="1.6"/><rect x="13.5" y="9" width="5" height="8" rx="1" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>' },
  { id: 'heikin', label: 'Heikin Ashi', icon: '<svg viewBox="0 0 24 24" width="18" height="18"><path d="M8 4v16M16 4v16" stroke="currentColor" stroke-width="1.6"/><rect x="5.5" y="7" width="5" height="8" fill="currentColor"/><rect x="13.5" y="9" width="5" height="7" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>' },
  { id: 'bars', label: t('Balken (OHLC)'), icon: '<svg viewBox="0 0 24 24" width="18" height="18"><path d="M8 4v16M5 8h3M8 16h3M16 6v14M13 10h3M16 17h3" stroke="currentColor" stroke-width="1.6" fill="none"/></svg>' },
  { id: 'line', label: t('Linie'), icon: '<svg viewBox="0 0 24 24" width="18" height="18"><path d="M3 17l5-6 4 3 6-8 3 3" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>' },
  { id: 'area', label: t('Fläche'), icon: '<svg viewBox="0 0 24 24" width="18" height="18"><path d="M3 17l5-6 4 3 6-8 3 3v11H3z" fill="currentColor" opacity=".3"/><path d="M3 17l5-6 4 3 6-8 3 3" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>' },
  { id: 'baseline', label: t('Basislinie'), icon: '<svg viewBox="0 0 24 24" width="18" height="18"><path d="M3 12h18" stroke="currentColor" stroke-dasharray="2 2"/><path d="M3 15l5-6 4 5 5-8 4 9" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>' },
];

function heikinAshi(bars) {
  const out = [];
  let po = null, pc = null;
  for (const b of bars) {
    const c = (b.open + b.high + b.low + b.close) / 4;
    const o = po == null ? (b.open + b.close) / 2 : (po + pc) / 2;
    out.push({ time: b.time, open: o, high: Math.max(b.high, o, c), low: Math.min(b.low, o, c), close: c });
    po = o;
    pc = c;
  }
  return out;
}
/** Heikin Ashi hängt von allen vorherigen Kerzen ab; der Startfehler halbiert sich je Kerze. Mit so viel
 *  Vorlauf sind die letzten Kerzen genau so, wie bei der Berechnung über die ganze Historie. */
const HA_LEAD = 100;
/** Kerze unverändert (TradingView schickt die vorletzte Kerze bei jeder Meldung erneut mit). */
const sameBar = (a, b) => a.open === b.open && a.high === b.high && a.low === b.low && a.close === b.close && a.volume === b.volume;
/** Sekunden-Zeitrahmen (1S, 5S …): Uhrzeiten mit Sekunden. */
const isSecondsTf = (tf) => /^\d*S$/.test(String(tf));

/**
 * Stand eines Kerzen-Abrufs (ms, für mergeRecent): der Server nennt das Alter seines Zwischenspeichers
 * (Kopf X-FV-Age). Fehlt die Angabe (älterer Server), vorsichtshalber das längste mögliche Alter.
 */
export function snapOf(res, t0, tf) {
  const age = res.headers.get('X-FV-Age');
  if (age !== null && age !== '' && Number.isFinite(+age)) return Date.now() - +age;
  const m = /^(\d*)([SDWM]?)$/.exec(String(tf)) || [];
  return t0 - (m[2] === 'S' ? 2_000 : !m[2] ? (Number(m[1] || 1) <= 15 ? 10_000 : 30_000) : 120_000);
}

export class ChartView extends Emitter {
  constructor(el, legendsEl) {
    super();
    this.el = el;
    this.legendsEl = legendsEl;
    this.bars = [];
    this.tf = 'D';
    this.symbol = '';
    this.type = 'candles';
    this.precision = 2;
    /** Symbol-Einstellungen (Kerzenfarben, Genauigkeit, Zeitzone …), siehe setSymbolSettings(). */
    this.sym = {};
    this.sessionBg = null; // { regular: [Startminute, Endminute], early: [[von, bis] an verkürzten Tagen], tz, pre, post } für den Hintergrund vor-/nachbörslich
    this.bgSeries = null;
    this.barColors = null; // Map time -> Farbe (barcolor() von Indikatoren)
    this.theme = {};
    this.crosshair = null; // letzter Fadenkreuz-Zustand
    this.extraRows = new Map(); // zusätzliche Legendenzeilen im Kursbereich (z. B. Elliott)

    this.chart = BX.createChart(el, {
      autoSize: true,
      layout: { panes: { separatorColor: css('--border'), enableResize: true } },
      crosshair: { mode: BX.CrosshairMode.Normal },
      timeScale: { rightOffset: 15, minBarSpacing: 0.05, timeVisible: true, secondsVisible: false, tickMarkFormatter: (t, k) => this.#tickMark(t, k) },
      rightPriceScale: { scaleMargins: { top: 0.08, bottom: 0.22 } }, // unten Platz fürs Volumen
      localization: { locale, timeFormatter: (t) => this.#crosshairTime(t) },
    });
    this.series = null;
    this.indicators = new Indicators(this);
    this.#makeSeries();
    // Dino an der ersten Kerze, wenn die ganze Historie geladen ist
    this.dino = new DinoMarker(this);
    this.chart.panes()[0].attachPrimitive(this.dino);

    this.chart.subscribeCrosshairMove((p) => {
      // Steht das Fadenkreuz (Handy: nach dem Antippen bleibt es stehen), meldet der Chart-Kern es bei jeder
      // Kursänderung für jede Serie neu: höchstens einmal pro Bild verarbeiten
      this.crosshair = p;
      this.crossRaf ||= requestAnimationFrame(() => {
        this.crossRaf = 0;
        if (this.destroyed) return;
        this.renderLegends();
        this.emit('crosshair', this.crosshair);
      });
    });
    this.on('indicators', () => this.renderLegends());
    this.resizeObs = new ResizeObserver(() => {
      this.fitSig = '';
      // Wechsel, während der Chart verdeckt oder ohne Größe war (Handy: Watchlist darüber): Startansicht
      // jetzt mit echter Größe setzen – sonst stünden Zeit- und Kursbereich noch vom vorigen Symbol da
      if (this.pendingReset && this.#hasSize()) this.resetView();
      this.renderLegends();
    });
    this.resizeObs.observe(el);
    // Doppelklick auf die Preisachse passt den Kursbereich einmal neu ein – danach wieder frei verschiebbar
    el.addEventListener('dblclick', () => this.#freezePriceScale());
    // Mausrad auf der Preis- bzw. Zeitachse: zoomen (Umschalt: verschieben)
    el.addEventListener('wheel', (e) => this.#onAxisWheel(e, el), { capture: true, passive: false });

    // Indikator-Namen in der Legende nur zeigen, solange die Maus über dem Bereich (Pane) des Indikators ist.
    // Über die Mausposition statt übers Fadenkreuz: die Legende selbst liegt über dem Chart und soll nicht flackern.
    this.hoverPane = -1;
    const paneAt = (x, y) => {
      const panes = this.chart.panes();
      for (let i = 0; i < panes.length; i++) {
        const r = panes[i].getHTMLElement()?.getBoundingClientRect();
        if (r && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return i;
      }
      return -1;
    };
    const setHover = (i) => {
      if (i === this.hoverPane) return;
      this.hoverPane = i;
      this.legendDivs?.forEach((d, k) => d.classList.toggle('pane-hover', k === i));
    };
    document.addEventListener('pointermove', (e) => setHover(paneAt(e.clientX, e.clientY)), { passive: true });
    document.documentElement.addEventListener('pointerleave', () => setHover(-1));

    // Nach links frei scrollen: keine eigene Sperre vor der ersten Kerze (der Chart lässt so weit
    // ziehen, bis nur noch die ersten Kerzen am rechten Rand stehen).

    // Preisachse nicht hin- und herspringen lassen: der Chart-Kern bemisst ihre Breite bei jedem Zeichnen neu
    // (Preise oben/unten, Preisschild, Countdown). Wechselt das um 1–2 px, rückt der ganze Chart mit jedem Kurs
    // bzw. jeder Countdown-Sekunde hin und her („Zittern“). Darum wird die Achse nur noch breiter (minimumWidth);
    // neu bestimmt wird sie bei neuem Symbol/Zeitrahmen, anderen Symbol-Einstellungen und „Ansicht zurücksetzen“.
    this.axisMin = { left: 0, right: 0 };
    this.axisTimer = setInterval(() => { if (!document.hidden) this.#holdAxisWidth(); }, 500);
  }

  #holdAxisWidth() {
    if (this.destroyed) return;
    const o = this.chart.options();
    for (const side of ['right', 'left']) {
      if (!o[side + 'PriceScale']?.visible) continue;
      let w = 0;
      try { w = this.chart.priceScale(side).width(); } catch { continue; }
      if (w > this.axisMin[side]) {
        this.axisMin[side] = w;
        this.chart.applyOptions({ [side + 'PriceScale']: { minimumWidth: w } });
      }
    }
  }
  /** Breite der Preisachsen wieder frei (passt sich einmal neu an, danach hält #holdAxisWidth sie fest). */
  #releaseAxisWidth() {
    if (!this.axisMin?.left && !this.axisMin?.right) return;
    this.axisMin = { left: 0, right: 0 };
    this.chart.applyOptions({ rightPriceScale: { minimumWidth: 0 }, leftPriceScale: { minimumWidth: 0 } });
  }

  // ---------------------------------------------------------------- Zeitformat (UTC intern)
  #fmtDate(t, opts) { return new Date(t * 1000).toLocaleString(locale, opts); }
  /** Zeitzone für Uhrzeiten (Tageskerzen bleiben UTC): 'local' = Browser, 'exchange' = Börse, sonst IANA-Name. */
  get tz() {
    const z = this.sym.timezone || 'local';
    if (z === 'local') return undefined;
    if (z === 'exchange') return this.sessionBg?.tz || this.exchangeTz || undefined;
    return z;
  }
  #crosshairTime(t) {
    return INTRADAY.has(this.tf)
      ? this.#fmtDate(t, { weekday: 'short', day: '2-digit', month: 'short', year: '2-digit', hour: '2-digit', minute: '2-digit', ...(isSecondsTf(this.tf) ? { second: '2-digit' } : {}), timeZone: this.tz })
      : this.#fmtDate(t, { weekday: 'short', day: '2-digit', month: 'short', year: '2-digit', timeZone: 'UTC' });
  }
  #tickMark(t, type) {
    const tz = INTRADAY.has(this.tf) ? this.tz : 'UTC';
    switch (type) {
      case BX.TickMarkType.Year: return this.#fmtDate(t, { year: 'numeric', timeZone: tz });
      case BX.TickMarkType.Month: return this.#fmtDate(t, { month: 'short', timeZone: tz });
      case BX.TickMarkType.DayOfMonth: return this.#fmtDate(t, { day: 'numeric', timeZone: tz });
      case BX.TickMarkType.TimeWithSeconds: return this.#fmtDate(t, { hour: '2-digit', minute: '2-digit', second: '2-digit', timeZone: this.tz });
      default: return this.#fmtDate(t, { hour: '2-digit', minute: '2-digit', timeZone: this.tz });
    }
  }

  // ---------------------------------------------------------------- Theme
  applyTheme() {
    this.theme = { up: css('--up'), down: css('--down'), text: css('--text'), bg: css('--bg'), grid: css('--grid'), border: css('--border'), accent: css('--accent'), muted: css('--muted') };
    const t = this.theme;
    this.chart.applyOptions({
      layout: { background: { type: 'solid', color: this.wallpaper ? 'rgba(0,0,0,0)' : t.bg }, textColor: t.text, panes: { separatorColor: t.border, separatorHoverColor: t.accent + '33' } },
      rightPriceScale: { borderColor: t.border },
      timeScale: { borderColor: t.border },
      crosshair: { vertLine: { labelBackgroundColor: t.muted }, horzLine: { labelBackgroundColor: t.muted } },
    });
    this.applyGrid();
    this.#styleSeries();
    this.indicators.updateAll();
    this.emit('theme');
  }

  /** Gitternetz nach den gespeicherten (oder übergebenen) Einstellungen zeichnen. */
  applyGrid(g = gridSettings()) {
    const t = this.theme;
    this.chart.applyOptions({ grid: {
      vertLines: { visible: g.gridVert !== false, color: g.gridVertColor || t.grid },
      horzLines: { visible: g.gridHorz !== false, color: g.gridHorzColor || t.grid },
    } });
  }

  /** Eigener Hintergrund (Foto/Video) hinter dem Chart: Chartfläche durchsichtig machen. */
  setWallpaper(on) {
    if (this.wallpaper === on) return;
    this.wallpaper = on;
    this.chart.applyOptions({ layout: { background: { type: 'solid', color: on ? 'rgba(0,0,0,0)' : this.theme.bg || '#000' } } });
  }

  // ---------------------------------------------------------------- Hauptserie
  #makeSeries() {
    if (this.series) this.chart.removeSeries(this.series);
    const def = { candles: BX.CandlestickSeries, hollow: BX.CandlestickSeries, heikin: BX.CandlestickSeries, bars: BX.BarSeries, line: BX.LineSeries, area: BX.AreaSeries, baseline: BX.BaselineSeries }[this.type];
    this.series = this.chart.addSeries(def, {}, 0);
    this._plc = null;
    // Der Chart-Kern nimmt die erste Serie einer Preisachse als Mitte beim Ordnen der Preisschilder und für das
    // Zahlenformat. Neu angelegt (anderer Diagrammtyp) stünde die Hauptserie hinter den Indikatoren: diese
    // einmal ab- und wieder anhängen, dann ist sie wieder die erste.
    for (const other of this.chart.panes()[0]?.getSeries() || []) {
      if (other === this.series || other === this.bgSeries) continue;
      const id = other.options().priceScaleId;
      if (id !== 'right') continue;
      other.applyOptions({ priceScaleId: 'bx-reorder' });
      other.applyOptions({ priceScaleId: id });
    }
    this.#ensureBgSeries();
    // Hauptserie zuerst im Kursbereich halten
    this.#styleSeries();
    this.#setSeriesData();
  }

  #styleSeries() {
    const t = this.theme;
    if (!this.series || !t.up) return;
    const pf = { type: 'price', precision: this.precision, minMove: 10 ** -this.precision };
    const c = this.candleColors();
    const NONE = 'rgba(0,0,0,0)';
    switch (this.type) {
      case 'candles':
      case 'heikin':
        this.series.applyOptions({
          upColor: c.body ? c.bodyUp : NONE, downColor: c.body ? c.bodyDown : NONE,
          borderVisible: c.borders, borderUpColor: c.borderUp, borderDownColor: c.borderDown,
          wickVisible: c.wick, wickUpColor: c.wickUp, wickDownColor: c.wickDown, priceFormat: pf,
        });
        break;
      case 'hollow':
        this.series.applyOptions({
          upColor: NONE, downColor: c.body ? c.bodyDown : NONE, borderVisible: true, borderUpColor: c.borderUp, borderDownColor: c.borderDown,
          wickVisible: c.wick, wickUpColor: c.wickUp, wickDownColor: c.wickDown, priceFormat: pf,
        });
        break;
      case 'bars':
        this.series.applyOptions({ upColor: c.bodyUp, downColor: c.bodyDown, thinBars: false, priceFormat: pf });
        break;
      case 'line':
        this.series.applyOptions({ color: t.accent, lineWidth: 2, priceFormat: pf });
        break;
      case 'area':
        this.series.applyOptions({ lineColor: t.accent, topColor: t.accent + '55', bottomColor: t.accent + '05', lineWidth: 2, priceFormat: pf });
        break;
      case 'baseline': {
        const base = this.bars.length ? this.bars[Math.max(0, this.bars.length - 200)].close : 0;
        this.series.applyOptions({
          baseValue: { type: 'price', price: base },
          topLineColor: t.up, topFillColor1: t.up + '44', topFillColor2: t.up + '08',
          bottomLineColor: t.down, bottomFillColor1: t.down + '08', bottomFillColor2: t.down + '44',
          priceFormat: pf,
        });
        break;
      }
    }
    this.#syncPriceLine();
  }

  #point(b, prev) {
    if (this.type === 'line' || this.type === 'area' || this.type === 'baseline') return { time: b.time, value: b.close };
    const p = { time: b.time, open: b.open, high: b.high, low: b.low, close: b.close };
    // Farbe nach dem vorherigen Schlusskurs statt nach Eröffnung/Schluss der Kerze
    if (this.sym.prevClose && prev && (this.type === 'candles' || this.type === 'bars')) {
      const c = this.candleColors();
      const up = b.close >= prev.close;
      if (this.type === 'bars') p.color = up ? c.bodyUp : c.bodyDown;
      else {
        p.color = c.body ? (up ? c.bodyUp : c.bodyDown) : 'rgba(0,0,0,0)';
        p.borderColor = up ? c.borderUp : c.borderDown;
        p.wickColor = up ? c.wickUp : c.wickDown;
      }
    }
    // barcolor() eines Indikators (z. B. Better Volume): ganze Kerze einfärben
    const bc = this.barColors?.get(b.time);
    if (bc) {
      p.color = bc;
      if (this.type !== 'bars') { p.borderColor = bc; p.wickColor = bc; }
    }
    return p;
  }

  /** Kerzenfarben von Indikatoren setzen (null = keine). */
  setBarColors(map) {
    if (!map && !this.barColors) return;
    this.barColors = map;
    if (this.series && this.bars.length) this.#setSeriesData();
  }

  #setSeriesData() {
    const src = this.type === 'heikin' ? heikinAshi(this.bars) : this.bars;
    this.series.setData(src.map((b, i) => this.#point(b, src[i - 1])));
    this.#setBgData();
    this.#syncPriceLine();
  }

  /**
   * Preislinie und Preisschild in der sichtbaren Farbe der letzten Kerze. Ohne das nimmt der Chart-Kern die
   * Körperfarbe – bei hohlen Kerzen (oder Körper aus) ist die durchsichtig, und die Linie verschwindet,
   * sobald die laufende Kerze ins Plus dreht.
   */
  #syncPriceLine() {
    if (!this.series || !this.bars.length) return;
    let col = '';
    if (this.type === 'candles' || this.type === 'hollow' || this.type === 'heikin' || this.type === 'bars') {
      const src = this.type === 'heikin' ? heikinAshi(this.bars.slice(-(HA_LEAD + 2))) : this.bars.slice(-2);
      const b = src.at(-1), p = this.#point(b, src.at(-2)), o = this.series.options();
      const up = b.close >= b.open;
      const clear = (x) => !x || /^rgba\([^)]*,\s*0\)$/.test(x) || x === 'transparent';
      col = p.color ?? (up ? o.upColor : o.downColor);
      if (clear(col) && o.borderVisible !== false) col = p.borderColor ?? (up ? o.borderUpColor : o.borderDownColor);
      if (clear(col) && o.wickVisible !== false) col = p.wickColor ?? (up ? o.wickUpColor : o.wickDownColor);
      if (clear(col)) col = up ? this.theme.up : this.theme.down;
      // Kerzenfarbe kaum vom Hintergrund zu unterscheiden (z. B. schwarze Kerzen auf Schwarz): Textfarbe (weiß/schwarz)
      const a = luminance(col), bg = luminance(this.theme.bg);
      if (a != null && bg != null && Math.abs(a - bg) < 0.12) col = bg < 0.5 ? '#ffffff' : '#000000';
    }
    if (col !== this._plc) {
      this._plc = col;
      this.series.applyOptions({ priceLineColor: col });
    }
  }

  /** Kerzenfarben aus den Symbol-Einstellungen (leer = Farben des Themes). */
  candleColors() {
    const s = this.sym, t = this.theme;
    return {
      body: s.body !== false, borders: s.borders !== false, wick: s.wick !== false,
      bodyUp: s.bodyUp || t.up, bodyDown: s.bodyDown || t.down,
      borderUp: s.borderUp || t.up, borderDown: s.borderDown || t.down,
      wickUp: s.wickUp || t.up, wickDown: s.wickDown || t.down,
    };
  }

  /** Symbol-Einstellungen übernehmen und neu zeichnen. */
  setSymbolSettings(s) {
    this.sym = { ...s };
    this.#releaseAxisWidth(); // Genauigkeit kann sich ändern
    if (this.bars.length) this.precision = this.#precisionFor(this.bars);
    this.#styleSeries();
    this.#setSeriesData();
    this.chart.applyOptions({ localization: { locale, timeFormatter: (t) => this.#crosshairTime(t) }, timeScale: { tickMarkFormatter: (t, k) => this.#tickMark(t, k) } });
    this.renderLegends();
    this.emit('symbolSettings');
  }

  #precisionFor(bars) {
    const p = this.sym.precision;
    return p === undefined || p === 'default' || p === '' ? decimalsOf(bars) : Number(p);
  }

  /** Hintergrund vor-/nachbörslich (nur Intraday mit erweiterter Handelszeit). */
  setSessionBackground(bg) {
    this.sessionBg = bg;
    this.#setBgData();
    this.indicators.sessionChanged(); // TPO teilt die Sitzungen nach Börsenzeit
  }

  #ensureBgSeries() {
    if (this.bgSeries) return;
    this.bgSeries = this.chart.addSeries(BX.HistogramSeries, {
      priceScaleId: 'sessbg', lastValueVisible: false, priceLineVisible: false, crosshairMarkerVisible: false, base: 0,
    }, 0);
    this.chart.priceScale('sessbg', 0).applyOptions({ visible: false, scaleMargins: { top: 0, bottom: 0 } });
    this.bgSeries.setSeriesOrder(0); // hinter den Kerzen
  }

  #bgColorOf(b) {
    const bg = this.sessionBg;
    if (!bg?.regular || !INTRADAY.has(this.tf) || this.session === 'regular') return null;
    this.#bgFmt ??= {};
    const f = (this.#bgFmt[bg.tz] ??= new Intl.DateTimeFormat('en-US', { timeZone: bg.tz, hourCycle: 'h23', hour: '2-digit', minute: '2-digit' }));
    const [h, m] = f.format(new Date(b.time * 1000)).split(':').map(Number);
    const min = h * 60 + m;
    // verkürzter Tag (z. B. Heiligabend bis 13:00): nach dem frühen Schluss ist schon nachbörslich
    if (bg.early?.some(([from, to]) => b.time >= from && b.time < to)) return bg.post;
    if (min < bg.regular[0]) return bg.pre;
    if (min >= bg.regular[1]) return bg.post;
    return null;
  }
  #bgFmt = null;

  #setBgData() {
    if (!this.bgSeries) return;
    const on = this.sessionBg?.regular && INTRADAY.has(this.tf) && this.session !== 'regular';
    this.bgSeries.setData(on ? this.bars.map((b) => {
      const col = this.#bgColorOf(b);
      return col ? { time: b.time, value: 1, color: col } : { time: b.time };
    }) : []);
  }

  setType(type) {
    if (type === this.type) return;
    this.type = type;
    this.#makeSeries();
    this.renderLegends();
    this.emit('type', type);
  }

  // ---------------------------------------------------------------- Daten
  /**
   * keepView: dasselbe Symbol mit mehr (älterer) Historie – die Ansicht bleibt, wo sie ist (vom rechten Rand
   * gezählt), statt wieder an den Anfang zu springen. Sonst (Symbol-/Zeitrahmenwechsel) immer die Startansicht.
   */
  setData(symbol, tf, bars, session = 'regular', { keepView = false } = {}) {
    const keep = keepView && symbol === this.symbol && tf === this.tf && this.bars.length && !this.pendingReset
      ? { r: this.#range(), n: this.bars.length } : null;
    this.symbol = symbol;
    this.tf = tf;
    this.session = session;
    this.bars = bars;
    this.precision = this.#precisionFor(bars);
    this.chart.timeScale().applyOptions({ timeVisible: INTRADAY.has(tf), secondsVisible: isSecondsTf(tf) });
    this.#styleSeries();
    this.#setSeriesData();
    this.indicators.updateAll();
    if (keep?.r) {
      const add = bars.length - keep.n;
      this.#showRange({ from: keep.r.from + add, to: keep.r.to + add });
      this.renderLegends();
    } else this.resetView();
    this.emit('data');
  }

  // Einen neuen Ausschnitt übernimmt der Chart-Kern erst mit dem nächsten Bild; bis dahin meldet er noch den alten. Kommt die
  // ganze Historie vorher an (schneller Start), bliebe sonst der alte Ausschnitt stehen statt der Startansicht.
  #rangeSoon = null;
  #showRange(r) {
    this.#rangeSoon = r;
    this.chart.timeScale().setVisibleLogicalRange(r);
    requestAnimationFrame(() => requestAnimationFrame(() => { if (this.#rangeSoon === r) this.#rangeSoon = null; }));
  }
  /** Sichtbarer Ausschnitt – der eben verlangte, solange er noch nicht gezeichnet ist. */
  #range() {
    return this.#rangeSoon ?? this.chart.timeScale().getVisibleLogicalRange();
  }

  get visibleRange() { return this.#range(); }

  /** Zu einem Zeitraum springen (von Claude verlangt, main.js); die Kursachse stellt sich dort einmal passend ein. */
  showLogical(from, to) {
    const gen = (this.freezeGen = (this.freezeGen || 0) + 1), scale = this.chart.priceScale('right', 0);
    this.#showRange({ from, to });
    scale.applyOptions({ autoScale: true });
    setTimeout(() => { if (gen === this.freezeGen) scale.applyOptions({ autoScale: false }); }, 400);
  }

  /** Hat der Kursbereich eine echte Größe (nicht verdeckt/eingeklappt)? */
  #hasSize() {
    const w = this.chart.timeScale().width(), h = this.chart.panes()[0]?.getHeight() ?? 0;
    return w > 40 && h > 40;
  }

  /** Ältere Kerzen (z. B. einer größeren Zeiteinheit) vorn anhängen – die Ansicht bleibt, wo sie ist. */
  prependBars(older) {
    if (!older.length) return;
    const r = this.#range();
    this.bars = older.concat(this.bars);
    this.#setSeriesData();
    this.indicators.updateAll();
    if (r) this.#showRange({ from: r.from + older.length, to: r.to + older.length });
    this.renderLegends();
    this.emit('data');
  }

  #liveAt = new Map(); // Kerzenzeit -> wann sie zuletzt live kam (ms)
  #liveKey = '';
  /** Live-Zeitpunkte gelten nur für dasselbe Symbol/Zeitrahmen/Sitzung (Wiedergabe-Ende behält sie). */
  #live() {
    const key = `${this.symbol}|${this.tf}|${this.session}`;
    if (key !== this.#liveKey) {
      this.#liveKey = key;
      this.#liveAt.clear();
    }
    return this.#liveAt;
  }

  /** Live-Kerzen vermerken (auch während der Wiedergabe): beim Nachladen schlagen sie einen älteren Abruf. */
  noteLive(bars) {
    const at = this.#live(), now = Date.now();
    for (const b of bars) {
      at.delete(b.time);
      at.set(b.time, now);
    }
    for (const k of at.keys()) {
      if (at.size <= 64) break;
      at.delete(k);
    }
  }

  /**
   * Frisch abgerufene letzte Kerzen einarbeiten (nach Hintergrund-Tab / Verbindungsabbruch): ersetzt
   * alle Kerzen ab der ersten gelieferten Zeit, füllt so Lücken und korrigiert halbfertige Kerzen.
   * snap: Stand des Abrufs (ms; der Server kann Kerzen kurz zwischenspeichern) – Kerzen, die danach noch
   * live kamen, sind neuer und bleiben, ebenso neuere Live-Kerzen. Liefert die Zahl neu hinzugekommener Kerzen.
   */
  mergeRecent(fresh, snap = -Infinity) {
    if (!fresh.length || !this.bars.length) return 0;
    const from = fresh[0].time, to = fresh.at(-1).time;
    let cut = this.bars.length;
    while (cut > 0 && this.bars[cut - 1].time >= from) cut--;
    const mine = this.bars.slice(cut), at = this.#live();
    const keep = new Map(mine.filter((b) => b.time <= to && at.get(b.time) > snap).map((b) => [b.time, b]));
    if (keep.size) fresh = fresh.map((b) => keep.get(b.time) || b);
    const newer = mine.filter((b) => b.time > to);
    const before = this.bars.length;
    const r = this.#range();
    const atEnd = r && r.to >= before - 1.5; // rechter Rand im Bild: mitlaufen
    this.bars = this.bars.slice(0, cut).concat(fresh, newer);
    this.#setSeriesData();
    this.indicators.updateAll();
    const added = this.bars.length - before;
    if (r && atEnd && added > 0) this.#showRange({ from: r.from + added, to: r.to + added });
    this.renderLegends();
    this.emit(added > 0 ? 'barAdded' : 'tick');
    return added;
  }

  /**
   * Normale Ansicht: zu den neuesten Kerzen springen, Standard-Zoom, alle Preisachsen wieder
   * automatisch skalieren, Volumen unten im Kursbereich, Indikator-Bereiche in Standardhöhe.
   */
  resetView() {
    // ohne Größe rechnet der Chart-Kern mit falschen Maßen: beim nächsten Sichtbarwerden wiederholen
    this.pendingReset = !this.#hasSize();
    this.#releaseAxisWidth();
    const n = this.bars.length;
    this.chart.timeScale().applyOptions({ rightOffset: 15 });
    this.#showRange({ from: n - 180, to: n + 15 });
    this.chart.priceScale('right', 0).applyOptions({ autoScale: true, scaleMargins: { top: 0.08, bottom: 0.22 } });
    for (const pane of this.chart.panes()) {
      for (const s of pane.getSeries()) s.priceScale().applyOptions({ autoScale: true });
    }
    this.indicators.resetLayout();
    this.renderLegends();
    // Die Bereichshöhen stehen erst nach dem nächsten Zeichnen fest – Legenden dann nachziehen.
    requestAnimationFrame(() => this.renderLegends());
    this.#freezePriceScale();
  }

  /**
   * Kursachse nur einmal passend einstellen, danach Auto-Skalierung aus: der Chart springt beim
   * Scrollen/bei neuen Kerzen nicht mehr und lässt sich mit der Maus frei nach oben/unten ziehen.
   */
  /**
   * Mausrad über den Achsen:
   *   Preisachse (Hauptbereich): Kursbereich um den Mauspreis strecken/stauchen; mit Umschalt nach oben/unten schieben.
   *   Zeitachse: Zeitbereich um die Mausposition zoomen; mit Umschalt (oder seitlichem Scrollen) nach links/rechts schieben.
   * Im Chart selbst gilt das normale Verhalten (Rad = Zeitachse zoomen).
   */
  #onAxisWheel(e, el) {
    if (!this.series || !this.bars.length) return;
    const box = el.getBoundingClientRect();
    const x = e.clientX - box.left, y = e.clientY - box.top;
    const priceW = this.chart.priceScale('right').width();
    const timeH = this.chart.timeScale().height();
    const leftW = this.paneLeft; // Vergleich: linke Achse
    const paneW = box.width - priceW;
    // Bereich (Hauptchart oder Indikator) unter der Maus
    const panes = this.chart.panes();
    let pane = null, paneTop = 0;
    for (const p of panes) {
      const r = p.getHTMLElement()?.getBoundingClientRect();
      if (r && e.clientY >= r.top && e.clientY < r.bottom) { pane = p; paneTop = r.top - box.top; break; }
    }
    const onPrice = x >= paneW && !!pane && y < box.height - timeH;
    const onTime = y >= box.height - timeH && x >= leftW && x < paneW;
    if (!onPrice && !onTime) return;
    e.preventDefault();
    e.stopPropagation();
    const unit = e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1; // Zeilen/Seiten -> Pixel
    const dy = e.deltaY * unit, dx = e.deltaX * unit;

    if (onPrice) {
      // Serie mit der rechten Achse dieses Bereichs (Hauptchart: die Kursserie)
      const s = pane.paneIndex() === 0 ? this.series
        : pane.getSeries().find((x) => (x.options().priceScaleId ?? 'right') === 'right') || pane.getSeries()[0];
      if (!s) return;
      const ps = s.priceScale();
      const r = ps.getVisibleRange();
      if (!r) return;
      ps.applyOptions({ autoScale: false }); // Indikatoren: ab jetzt frei (Reset-Knopf skaliert wieder automatisch)
      const span = r.to - r.from;
      const h = Math.max(1, pane.getHeight());
      if (e.shiftKey) {
        const shift = (dy / h) * span * 0.5; // Rad runter = Werte nach oben schieben
        ps.setVisibleRange({ from: r.from - shift, to: r.to - shift });
      } else {
        const p = s.coordinateToPrice(y - paneTop) ?? (r.from + r.to) / 2;
        const f = Math.exp(Math.max(-150, Math.min(150, dy)) * 0.0007); // langsam; runter = weiter weg
        if (span * f <= 0 || !Number.isFinite(span * f)) return;
        ps.setVisibleRange({ from: p - (p - r.from) * f, to: p + (r.to - p) * f });
      }
      this.renderLegends();
      return;
    }

    const ts = this.chart.timeScale();
    const r = ts.getVisibleLogicalRange();
    if (!r) return;
    const span = r.to - r.from;
    const pan = e.shiftKey ? dy || dx : dx;
    if (pan) {
      const shift = (pan / Math.max(1, paneW - leftW)) * span;
      ts.setVisibleLogicalRange({ from: r.from + shift, to: r.to + shift });
      return;
    }
    const a = ts.coordinateToLogical(x - leftW) ?? r.to;
    const f = Math.exp(Math.max(-200, Math.min(200, dy)) * 0.002);
    const next = span * f;
    if (next < 5 || next > 100000) return; // mind. 5 Kerzen sichtbar
    ts.setVisibleLogicalRange({ from: a - (a - r.from) * f, to: a + (r.to - a) * f });
  }

  /** Fadenkreuz rastet an Eröffnung/Hoch/Tief/Schluss der Kerze ein (Magnet) oder läuft frei. */
  setCrosshairMagnet(on) {
    this.chart.applyOptions({ crosshair: { mode: on ? BX.CrosshairMode.MagnetOHLC : BX.CrosshairMode.Normal } });
  }

  #freezePriceScale() {
    const gen = (this.freezeGen = (this.freezeGen || 0) + 1);
    // zwei Frames warten, bis der Chart den Bereich einmal automatisch berechnet hat
    // Erst feststellen, wenn der Bereich wirklich zu den neuen Kerzen passt: Chart hat Größe und der letzte Kurs
    // liegt im Bild. Sonst automatisch weiterrechnen lassen (sonst bliebe der Kursbereich des vorigen Symbols stehen
    // und die Kerzen lägen außerhalb – der Chart „teleportiert“).
    const fits = () => {
      if (!this.#hasSize() || this.pendingReset) return false;
      const last = this.bars.at(-1);
      if (!last) return true;
      const y = this.series.priceToCoordinate(last.close), h = this.chart.panes()[0]?.getHeight() ?? 0;
      return y != null && y >= 0 && y <= h;
    };
    const tryFreeze = (left) => {
      if (gen !== this.freezeGen) return;
      if (fits()) {
        this.chart.priceScale('right', 0).applyOptions({ autoScale: false });
        return;
      }
      // weiter versuchen (z. B. bis die Watchlist zugeht); Zoomt der Nutzer vorher am Kurs, schaltet der
      // Chart-Kern die Auto-Skalierung ohnehin selbst ab
      if (left > 0) setTimeout(() => requestAnimationFrame(() => tryFreeze(left - 1)), left > 50 ? 16 : 250);
    };
    requestAnimationFrame(() => requestAnimationFrame(() => tryFreeze(110)));
  }

  clear() {
    this.bars = [];
    this.series.setData([]);
    this.indicators.updateAll();
    this.renderLegends();
    this.emit('data');
  }

  /**
   * Live-Kerzen einarbeiten. Meist ändert sich nur die letzte Kerze. Beim Kerzenwechsel schickt TradingView
   * die Endwerte der alten und die neue Kerze in einer Meldung – dann werden beide gezeichnet (sonst bliebe
   * die alte mit ihrem letzten Zwischenstand im Chart stehen).
   */
  updateBars(bars) {
    const oldLen = this.bars.length;
    let from = Infinity; // erste geänderte Kerze (Index)
    for (const b of bars) {
      const n = this.bars.length, last = this.bars[n - 1];
      if (!last || b.time > last.time) {
        this.bars.push(b);
        from = Math.min(from, n);
        continue;
      }
      // schon vorhandene Kerze: die letzte oder (nach dem Kerzenwechsel) eine der vorigen
      let i = n - 1;
      while (i > 0 && i > n - 5 && this.bars[i].time > b.time) i--;
      if (this.bars[i].time !== b.time || sameBar(this.bars[i], b)) continue;
      this.bars[i] = b;
      from = Math.min(from, i);
    }
    if (from === Infinity) return;
    if (from < oldLen - 1) {
      // eine ältere Kerze wurde nachträglich korrigiert (selten): alles neu zeichnen
      this.#setSeriesData();
      this.indicators.updateAll();
    } else {
      // Indikatoren zuerst: ihre Kerzenfarben (barcolor) gelten dann schon beim Zeichnen der Kerzen
      this.indicators.updateLast(this.bars.length - from);
      this.#drawFrom(from);
    }
    this.renderLegends();
    this.emit(this.bars.length > oldLen ? 'barAdded' : 'tick');
  }

  /** Kerzen ab Index `from` (die letzte gezeichnete oder neue dahinter) der Reihe nach zeichnen. */
  #drawFrom(from) {
    const n = this.bars.length;
    if (this.type === 'heikin') {
      const start = Math.max(0, from - HA_LEAD);
      const ha = heikinAshi(this.bars.slice(start));
      for (let i = from; i < n; i++) this.series.update(this.#point(ha[i - start], ha[i - start - 1]));
    } else {
      for (let i = from; i < n; i++) this.series.update(this.#point(this.bars[i], this.bars[i - 1]));
    }
    this.#syncPriceLine();
    if (this.bgSeries && this.sessionBg) {
      for (let i = from; i < n; i++) {
        const b = this.bars[i], col = this.#bgColorOf(b);
        this.bgSeries.update(col ? { time: b.time, value: 1, color: col } : { time: b.time });
      }
    }
  }

  // ---------------------------------------------------------------- Zeit <-> logische Position
  barStep() {
    const b = this.bars;
    let step = Infinity;
    for (let i = Math.max(1, b.length - 30); i < b.length; i++) step = Math.min(step, b[i].time - b[i - 1].time);
    return Number.isFinite(step) && step > 0 ? step : TF_SECONDS[this.tf] || 86400;
  }

  /**
   * Sekunden je Kerze links von der ersten geladenen. Innerhalb eines Tages samt Nächten und Wochenenden gemittelt:
   * Aktien haben am Tag nur 390 Minutenkerzen, mit 60 s je Kerze lägen alte Punkte sonst viel zu weit links.
   */
  #stepBefore() {
    const b = this.bars, k = Math.min(b.length - 1, 2000);
    return INTRADAY.has(this.tf) && k > 0 ? Math.max(this.barStep(), (b[k].time - b[0].time) / k) : this.barStep();
  }

  /** Zeit (UTC-Sekunden) -> logischer Index (gebrochen; rechts/links der Daten extrapoliert). */
  /** Index der Kerze mit genau dieser Zeit (binäre Suche), -1 wenn es keine gibt. */
  indexAtTime(t) {
    const b = this.bars;
    let lo = 0, hi = b.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (b[mid].time === t) return mid;
      if (b[mid].time < t) lo = mid + 1;
      else hi = mid - 1;
    }
    return -1;
  }

  timeToLogical(t) {
    const b = this.bars, n = b.length;
    if (!n) return null;
    if (t >= b[n - 1].time) return n - 1 + (t - b[n - 1].time) / this.barStep();
    if (t <= b[0].time) return (t - b[0].time) / this.#stepBefore();
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (b[mid].time <= t) lo = mid;
      else hi = mid;
    }
    return lo + (t - b[lo].time) / (b[hi].time - b[lo].time);
  }

  logicalToTime(l) {
    const b = this.bars, n = b.length;
    if (!n) return null;
    if (l >= n - 1) return Math.round(b[n - 1].time + (l - (n - 1)) * this.barStep());
    if (l <= 0) return Math.round(b[0].time + l * this.#stepBefore());
    const i = Math.floor(l), f = l - i;
    return Math.round(b[i].time + f * (b[i + 1].time - b[i].time));
  }

  /** Logischer Index (auch gebrochen, auch links/rechts der Kerzen) -> x-Pixel. */
  logicalToX(l) {
    return this.chart.timeScale().logicalToCoordinate(l);
  }

  /** Punkt {time, price} -> Pixel im Kursbereich. */
  toXY(p) {
    const l = this.timeToLogical(p.time);
    if (l == null) return null;
    const x = this.logicalToX(l);
    const y = this.series.priceToCoordinate(p.price);
    return x == null || y == null ? null : { x, y };
  }

  /** Pixel -> Punkt {time, price}; snapToBar rundet auf ganze Kerzen. */
  fromXY(x, y, snapToBar = true) {
    let l = this.chart.timeScale().coordinateToLogical(x);
    const price = this.series.coordinateToPrice(y);
    if (l == null || price == null) return null;
    if (snapToBar) l = Math.round(l);
    return { time: this.logicalToTime(l), price, logical: l };
  }

  barAtLogical(l) {
    const i = Math.round(l);
    return i >= 0 && i < this.bars.length ? this.bars[i] : null;
  }

  /** Breite der linken Preisachse (nur bei einer Überlagerung mit eigener Achse links), sonst 0. */
  get paneLeft() { return this.chart.priceScale('left').width(); }

  /** Lage und Größe des Kursbereichs im Chart. Pixel im Kursbereich (toXY, fromXY) zählen ab seiner linken oberen Ecke. */
  mainPaneRect() {
    const w = this.chart.timeScale().width();
    const h = this.chart.panes()[0]?.getHeight() ?? this.el.clientHeight;
    return { x: this.paneLeft, y: 0, w, h };
  }

  /** Zeiger (Maus, Finger) -> Pixel im Kursbereich. */
  localPoint(e) {
    const r = this.el.getBoundingClientRect();
    return { x: e.clientX - r.left - this.paneLeft, y: e.clientY - r.top };
  }

  // ---------------------------------------------------------------- Legenden
  /** Zusätzliche Legendenzeile setzen ({ name, vals (HTML), visible }) oder mit null entfernen. */
  setExtraRow(key, row) {
    if (row) this.extraRows.set(key, row);
    else this.extraRows.delete(key);
    this.renderLegends();
  }

  /** Element, das in der Legende direkt unter der Hauptzeile steht (null = keins). */
  setLegendWidget(el) {
    if (this.legendWidget && this.legendWidget !== el) this.legendWidget.remove();
    this.legendWidget = el;
    this.renderLegends();
  }

  /** Chart abbauen (Multichart-Fenster schließen): danach keine Legenden-Aufrufe mehr auf den entfernten Chart. */
  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    clearInterval(this.axisTimer);
    this.resizeObs.disconnect();
    this.chart.remove();
  }

  /**
   * Zu lange Legendenzeilen kürzen, statt über den Chart zu laufen: erst die Einstellungen hinter dem
   * Namen weg, dann die Werte. Der Name bleibt stehen (reicht selbst er nicht, endet er mit …).
   * Gemessen wird immer die volle Zeile – so springt nichts hin und her. Ein Layout-Durchgang für alle.
   */
  #fitLegendRows(rows) {
    // Messen zwingt den Browser zu einer Layout-Berechnung. Bei jedem Kurs-Tick und jeder Mausbewegung ändern
    // sich nur die Zahlen, selten ihre Länge: neu messen nur, wenn sich Namen, Länge der Werte, Sichtbarkeit
    // oder die Größe (ResizeObserver setzt fitSig zurück) geändert haben.
    const sig = rows.map((r) => (r.parentElement?.className || '') + (r.parentElement?.style.display || '') + (r.hidden ? 'h' : '') + r.children[0].textContent + ':' + (r.children[1]?.textContent.length ?? 0)).join('|');
    if (sig === this.fitSig) return;
    this.fitSig = sig;
    rows = rows.filter((r) => r.offsetParent); // eingeklappte Zeilen behalten ihren Stand
    if (!rows.length) return;
    // Breite der Legende (max-width: 100 % − 90 px), Polster der Zeile und Platz für die Knöpfe beim Darüberfahren
    const avail = this.legendsEl.clientWidth - 90 - 8 - 76;
    for (const r of rows) r.classList.remove('no-prm', 'no-vals');
    const ws = rows.map((r) => {
      const [n, v] = r.children;
      const prm = n.querySelector('.prm');
      return { n: n.scrollWidth, p: prm ? prm.offsetWidth : 0, v: v.textContent.trim() ? v.scrollWidth + 6 : 0 };
    });
    rows.forEach((r, i) => {
      const w = ws[i];
      const noPrm = w.p > 0 && w.n + w.v > avail;
      const noVals = w.v > 0 && w.n - (noPrm ? w.p : 0) + w.v > avail;
      if (noPrm) r.classList.add('no-prm');
      if (noVals) r.classList.add('no-vals');
      const n = r.children[0], title = noPrm || noVals ? n.textContent.trim() : '';
      if (n.title !== title) n.title = title; // voller Name beim Darüberfahren
    });
  }

  renderLegends() {
    if (this.destroyed) return; // z. B. noch ausstehendes requestAnimationFrame nach destroy()
    const panes = this.chart.panes();
    const host = this.legendsEl;
    const p = this.crosshair;
    const hovered = p && p.time != null;
    const fmt = (v) => fmtNum(v, this.precision);
    // Datenpunkt unter dem Fadenkreuz, sonst der letzte; nicht über s.data(): das kopiert jedes Mal alle Kerzen
    const itemOf = (s) => (hovered && p.seriesData.get(s)) || s.dataByIndex(this.bars.length + 1, BX.MismatchDirection.NearestLeft);
    const valOf = (s) => {
      const d = itemOf(s);
      return d?.value ?? d?.close ?? null;
    };

    // Kursbereich: OHLC
    let at = hovered ? this.indexAtTime(p.time) : -1;
    if (at < 0) at = this.bars.length - 1;
    const bar = this.bars[at];
    let mainVals = '';
    if (bar) {
      const prev = at > 0 ? this.bars[at - 1].close : bar.open;
      const ch = bar.close - prev, chp = prev ? (ch / prev) * 100 : 0;
      const cls = ch >= 0 ? 'up' : 'down';
      const [O, H, L, C] = t('O H T S').split(' ');
      mainVals = `${O} <b class="${cls}">${fmt(bar.open)}</b> ${H} <b class="${cls}">${fmt(bar.high)}</b> ${L} <b class="${cls}">${fmt(bar.low)}</b> ${C} <b class="${cls}">${fmt(bar.close)}</b> <b class="${cls}">${ch >= 0 ? '+' : ''}${fmt(ch)} (${ch >= 0 ? '+' : ''}${chp.toFixed(2)} %)</b>`;
    }

    // Gewünschte Zeilen je Bereich: { key, name, vals, ind }
    const rows = panes.map(() => []);
    const sess = SESSION_SHORT[this.session];
    rows[0].push({ key: 'main', name: `${escapeHtml(this.symbol)} · ${escapeHtml(tfLabelShort(this.tf))}${sess ? ` · <span class="sess">${sess}</span>` : ''}`, vals: mainVals });
    if (this.legendWidget) rows[0].push({ key: 'widget', el: this.legendWidget });
    for (const [key, r] of this.extraRows) rows[0].push({ key: 'ext-' + key, name: r.name, vals: r.vals, ext: { key, visible: r.visible !== false } });
    for (const ind of this.indicators.list) {
      const def = DEFS[ind.type];
      const first = Object.values(ind.series)[0];
      let paneIdx = 0;
      try { paneIdx = first.getPane().paneIndex(); } catch { /* */ }
      const params = def.params.filter((x) => !x.options && !x.type).map((x) => ind.params[x.key]).join(' ');
      // Kurzname, dahinter die Einstellungen (eigener Teil: fällt bei zu langen Zeilen weg)
      const full = def.legendName ? def.legendName(ind) : `${def.short} ${params}`.trim();
      const rest = full.startsWith(def.short) ? full.slice(def.short.length) : '';
      const nameHtml = rest.trim() ? `${escapeHtml(def.short)}<span class="prm">${escapeHtml(rest)}</span>` : escapeHtml(full);
      const vals = def.legend // eigene Werte (z. B. TPO: POC, VAH, VAL)
        ? def.legend(ind, hovered ? p.time : null, (key) => itemOf(ind.series[key])).map((x) => `${escapeHtml(x.l)} <b style="color:${escapeHtml(x.c)}">${x.t != null ? escapeHtml(x.t) : fmt(x.v)}</b>`).join(' ')
        : def.lines
        .map((l) => {
          const v = valOf(ind.series[l.key]);
          const color = l.kind === 'hist' ? this.theme.muted : ind.colors[l.key];
          return v == null ? '' : `<b style="color:${color}">${def.ownScale || def.volumeFormat ? fmtBigShort(v) : fmtNum(v, Math.abs(v) < 10 && !def.overlay ? 2 : this.precision)}</b>`;
        })
        .join(' ');
      rows[paneIdx]?.push({ key: 'ind' + ind.id, name: nameHtml, vals, ind });
    }

    // Bestehende Elemente nur aktualisieren – ein Neuaufbau würde den Hover-Zustand
    // zurücksetzen und die Knöpfe (Ein/Aus, Einstellungen, Entfernen) verschwinden lassen.
    this.legendRows ??= new Map();
    this.legendDivs ??= [];
    while (this.legendDivs.length < panes.length) {
      const div = document.createElement('div');
      div.className = 'legend';
      host.append(div);
      this.legendDivs.push(div);
    }
    while (this.legendDivs.length > panes.length) this.legendDivs.pop().remove();

    const used = new Set();
    const fitRows = []; // Zeilen mit Knöpfen: auf die Breite der Legende kürzen
    panes.forEach((pane, i) => {
      const div = this.legendDivs[i];
      const top = pane.getTop() + 6 + 'px';
      if (div.style.top !== top) div.style.top = top;
      div.classList.toggle('pane-hover', i === this.hoverPane);
      rows[i].forEach((r, pos) => {
        used.add(r.key);
        if (r.el) { // eigenes Element (z. B. Kauf/Verkauf-Knöpfe) unter der Hauptzeile
          if (div.children[pos] !== r.el) div.insertBefore(r.el, div.children[pos] || null);
          return;
        }
        let row = this.legendRows.get(r.key);
        const item = r.ind || r.ext; // Zeile mit Knöpfen
        if (!row) {
          row = document.createElement('div');
          row.className = item ? 'legend-row ind' : 'legend-row main';
          // Hauptzeile: Zahnrad direkt hinter dem Symbolnamen (Handelszeiten wählen)
          row.innerHTML = item
            ? `<span class="name"></span><span class="vals"></span><span class="acts"><button data-act="toggle"></button><button data-act="settings" title="${t('Einstellungen')}">${GEAR}</button><button data-act="remove" title="${t('Entfernen')}">✕</button></span>`
            : `<span class="name"></span><span class="acts"><button data-act="session" title="${t('Symbol-Einstellungen: Kerzen, Handelszeit, Zeitzone …')}">${GEAR}</button></span><span class="vals"></span>`;
          if (r.ind) row.dataset.id = r.ind.id;
          if (r.ext) row.dataset.ext = r.ext.key;
          this.legendRows.set(r.key, row);
        }
        // nur an die richtige Stelle verschieben, wenn nötig (Verschieben setzt Hover zurück)
        if (div.children[pos] !== row) div.insertBefore(row, div.children[pos] || null);
        const nameEl = row.querySelector('.name'), valsEl = row.querySelector('.vals');
        if (nameEl.innerHTML !== r.name) nameEl.innerHTML = r.name;
        if (valsEl.innerHTML !== r.vals) valsEl.innerHTML = r.vals;
        if (item) {
          fitRows.push(row);
          row.classList.toggle('hidden-ind', !item.visible);
          const tg = row.querySelector('[data-act="toggle"]');
          const want = item.visible ? 'on' : 'off';
          if (tg.dataset.state !== want) {
            tg.dataset.state = want;
            tg.innerHTML = item.visible ? EYE : EYE_OFF;
            tg.title = item.visible ? t('Ausblenden') : t('Einblenden');
          }
        }
      });
    });
    this.#fitLegendRows(fitRows);
    for (const [key, row] of this.legendRows) {
      if (!used.has(key)) {
        row.remove();
        this.legendRows.delete(key);
      }
    }
  }
}

const EYE = '<svg viewBox="0 0 24 24" width="15" height="15"><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z" fill="none" stroke="currentColor" stroke-width="1.6"/><circle cx="12" cy="12" r="3" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>';
const EYE_OFF = '<svg viewBox="0 0 24 24" width="15" height="15"><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M4 4l16 16" stroke="currentColor" stroke-width="1.6"/></svg>';
// Zahnrad (8 Zähne, Loch in der Mitte)
const GEAR = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><path d="M19.27 9.79L21.77 9.86L21.77 14.14L19.27 14.21A7.6 7.6 0 0 1 18.70 15.58L20.42 17.39L17.39 20.42L15.58 18.70A7.6 7.6 0 0 1 14.21 19.27L14.14 21.77L9.86 21.77L9.79 19.27A7.6 7.6 0 0 1 8.42 18.70L6.61 20.42L3.58 17.39L5.30 15.58A7.6 7.6 0 0 1 4.73 14.21L2.23 14.14L2.23 9.86L4.73 9.79A7.6 7.6 0 0 1 5.30 8.42L3.58 6.61L6.61 3.58L8.42 5.30A7.6 7.6 0 0 1 9.79 4.73L9.86 2.23L14.14 2.23L14.21 4.73A7.6 7.6 0 0 1 15.58 5.30L17.39 3.58L20.42 6.61L18.70 8.42A7.6 7.6 0 0 1 19.27 9.79Z"/><circle cx="12" cy="12" r="3.2"/></svg>';

/** Kurzname der Handelssitzung in der Legende (normale Börsenzeit ohne Zusatz). */
const SESSION_SHORT = { extended: t('Vor+Nach'), premarket: t('Vorbörslich'), postmarket: t('Nachbörslich'), '24h': t('24 Std.') };

const tfLabelShort = (tf) => tfLabel(tf); // auch eigene Intervalle (7m, 5s, 2T …)

function fmtBigShort(v) {
  const a = Math.abs(v);
  if (a >= 1e9) return fmtNum(v / 1e9, 2) + t(' Mrd.');
  if (a >= 1e6) return fmtNum(v / 1e6, 2) + t(' Mio.');
  if (a >= 1e3) return fmtNum(v / 1e3, 2) + t(' Tsd.');
  return fmtNum(v, 2);
}

/** Nachkommastellen, die 95 % der Kurse brauchen (einzelne Rundungsreste zählen nicht). */
function decimalsOf(bars) {
  const counts = new Array(10).fill(0);
  let n = 0;
  for (const b of bars.slice(-200)) {
    for (const v of [b.open, b.high, b.low, b.close]) {
      const s = String(v);
      const i = s.indexOf('.');
      counts[Math.min(9, i < 0 ? 0 : s.length - i - 1)]++;
      n++;
    }
  }
  let acc = 0;
  for (let d = 0; d < counts.length; d++) {
    acc += counts[d];
    if (acc >= n * 0.95) return Math.min(Math.max(d, 2), 8);
  }
  return 2;
}

/** Relative Helligkeit 0 (schwarz) … 1 (weiß) einer CSS-Farbe (#rgb, #rrggbb, rgb(a)); null wenn unbekannt. */
function luminance(c) {
  if (!c) return null;
  let r, g, b;
  const s = c.trim();
  let m = s.match(/^#([0-9a-f]{3,8})$/i);
  if (m) {
    const h = m[1].length < 6 ? [...m[1].slice(0, 3)].map((x) => x + x).join('') : m[1].slice(0, 6);
    [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  } else if ((m = s.match(/^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i))) {
    [r, g, b] = m.slice(1, 4).map(Number);
  } else return null;
  const lin = (v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}
