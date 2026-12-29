// Drei Helfer der Werkzeugleiste, die direkt im Chart arbeiten und nichts speichern:
//   ruler  Lineal: Abstand in Kurs, Prozent, Kerzen, Zeit und Volumen. Der nächste Klick räumt es weg.
//   zoom   Lupe: Ausschnitt aufziehen, der Chart zeigt ihn groß. zoomBack() geht Schritt für Schritt zurück.
//   range  Bereich auswerten: Anfang und Ende wählen, daneben erscheint eine Karte mit den Zahlen dieses Abschnitts.
// Bedienung bei allen gleich: ziehen und loslassen oder Anfang und Ende anklicken. Esc bricht ab.
// Ereignisse: 'mode' (Helfer gewählt oder fertig), 'zoom' (es gibt etwas bzw. nichts mehr zurückzugehen)
import { Emitter, fmtNum, fmtBig, escapeHtml } from './util.js';
import { t, locale } from './i18n.js';

const MIN_BARS = 5; // so viele Kerzen bleiben beim Vergrößern mindestens sichtbar
const DRAG = 5; // ab so vielen Pixeln zählt es als Ziehen, darunter als Klick

/** Dauer in Worten: „3 T 4 h“. */
function duration(sec) {
  const d = Math.floor(sec / 86400), h = Math.floor((sec % 86400) / 3600), m = Math.floor((sec % 3600) / 60);
  if (d) return `${d} ${t('T')}${h ? ` ${h} h` : ''}`;
  if (h) return `${h} h${m ? ` ${m} min` : ''}`;
  return m ? `${m} min` : `${Math.round(sec)} s`;
}
const signed = (v, digits) => (v > 0 ? '+' : '') + fmtNum(v, digits);

/** Zahlen zu den Kerzen from … to (beide mitgezählt). */
export function rangeStats(bars, from, to) {
  const part = bars.slice(from, to + 1);
  if (!part.length) return null;
  const s = { n: part.length, open: part[0].open, close: part.at(-1).close, start: part[0].time, end: part.at(-1).time, high: part[0], low: part[0], up: 0, down: 0, vol: 0, hasVol: false, drop: 0, rise: 0, span: 0 };
  let top = part[0].high, bottom = part[0].low;
  for (const b of part) {
    if (b.high > s.high.high) s.high = b;
    if (b.low < s.low.low) s.low = b;
    if (b.close > b.open) s.up++;
    else if (b.close < b.open) s.down++;
    if (b.volume > 0) { s.vol += b.volume; s.hasVol = true; }
    // größter Rückgang vom bisherigen Hoch und größter Anstieg vom bisherigen Tief
    if (top > 0) s.drop = Math.min(s.drop, (b.low - top) / top * 100);
    if (bottom > 0) s.rise = Math.max(s.rise, (b.high - bottom) / bottom * 100);
    top = Math.max(top, b.high);
    bottom = Math.min(bottom, b.low);
    if (b.low > 0) s.span += (b.high - b.low) / b.low * 100;
  }
  s.span /= s.n;
  s.diff = s.close - s.open;
  s.pct = s.open ? s.diff / s.open * 100 : 0;
  // Volumen gegenüber genauso vielen Kerzen davor (nur, wenn es die alle gibt)
  if (s.hasVol && from >= s.n) {
    const before = bars.slice(from - s.n, from).reduce((a, b) => a + (b.volume || 0), 0);
    if (before > 0) s.volPct = (s.vol - before) / before * 100;
  }
  // Richtung: wie viel der ganzen Spanne zwischen Hoch und Tief ist am Ende übrig?
  const whole = s.high.high - s.low.low;
  const kept = whole > 0 ? Math.abs(s.diff) / whole : 0;
  s.trend = kept < 0.25 ? 'side' : (s.diff > 0 ? 'up' : 'down') + (kept > 0.6 ? '2' : '');
  return s;
}
const TREND = { side: 'Seitwärts', up: 'Leicht aufwärts', up2: 'Klar aufwärts', down: 'Leicht abwärts', down2: 'Klar abwärts' };

export class RangeTools extends Emitter {
  #view; #area; #layer; #start = null; #end = null; #down = null; #result = null; #frame = 0; #last = ''; #zooms = [];
  mode = null;

  /** view: ChartView, area: Element um den Chart */
  constructor(view, area) {
    super();
    this.#view = view;
    this.#area = area;
    this.#layer = document.createElement('div');
    this.#layer.className = 'rt-layer';
    this.#layer.hidden = true;
    area.append(this.#layer);
    // Vor allen anderen (Zeichnungen, Chart): deshalb am Fenster und in der Fang-Phase
    addEventListener('pointerdown', (e) => this.#onDown(e), true);
    addEventListener('pointermove', (e) => this.#onMove(e), true);
    addEventListener('pointerup', (e) => this.#onUp(e), true);
    addEventListener('pointercancel', () => { if (this.#down) this.cancel(); }, true);
    const block = (e) => { if (this.mode && this.#inPane(e.touches?.[0] ?? e)) { e.stopPropagation(); if (e.cancelable) e.preventDefault(); } };
    for (const ev of ['mousedown', 'touchstart', 'touchmove', 'dblclick']) addEventListener(ev, block, { capture: true, passive: false });
    addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || (!this.mode && !this.#result)) return;
      e.stopPropagation();
      if (this.mode) this.cancel();
      else this.clear();
    }, true);
    // anderes Symbol oder andere Zeiteinheit: Ergebnis und gemerkte Ausschnitte passen nicht mehr
    let key = '', first = 0;
    view.on('data', () => {
      const now = `${view.symbol}|${view.tf}`, was = first;
      first = view.bars[0]?.time ?? 0;
      if (now === key) {
        // ältere Kerzen davor geladen: Anfang und Ende zählen ab der ersten Kerze und rücken mit
        const add = was > first ? view.indexAtTime(was) : 0;
        if (add > 0) for (const p of new Set([this.#start, this.#end])) if (p) p.l += add;
        return;
      }
      key = now;
      this.#zooms = [];
      this.cancel();
      this.clear();
      this.emit('zoom');
    });
  }

  get canZoomBack() { return this.#zooms.length > 0; }

  /** Helfer wählen; derselbe noch einmal (oder null) legt ihn weg. */
  setMode(mode) {
    const next = mode === this.mode ? null : mode;
    this.clear();
    this.#start = this.#end = this.#down = null;
    this.mode = next;
    this.#area.classList.toggle('rt-mode', !!next);
    this.#area.classList.toggle('rt-zoom', next === 'zoom');
    this.emit('mode', next);
  }

  /** Angefangenes verwerfen und den Helfer weglegen. */
  cancel() {
    if (this.mode) this.setMode(null);
  }

  /** Ergebnis (Lineal, Bereich) entfernen. */
  clear() {
    this.#result = null;
    cancelAnimationFrame(this.#frame);
    this.#frame = 0;
    this.#last = '';
    this.#layer.replaceChildren();
    this.#layer.classList.remove('down');
    this.#layer.hidden = true;
  }

  // ------------------------------------------------------------------ Maus und Finger
  #inPane(e) {
    if (!e || !(e.target instanceof Element) || !e.target.closest('.chart') || !this.#area.contains(e.target)) return false;
    const p = this.#view.localPoint(e), r = this.#view.mainPaneRect();
    return p.x >= 0 && p.y >= 0 && p.x <= r.w && p.y <= r.h;
  }

  /** Zeiger -> { l: Kerze (gerundet, außer bei der Lupe), price }, am Rand des Kursbereichs festgehalten. */
  #point(e) {
    const p = this.#view.localPoint(e), r = this.#view.mainPaneRect();
    const x = Math.max(0, Math.min(r.w, p.x)), y = Math.max(0, Math.min(r.h, p.y));
    const q = this.#view.fromXY(x, y, this.mode !== 'zoom');
    return q && { l: q.logical, price: q.price };
  }

  #onDown(e) {
    if (!this.mode) {
      // der nächste Klick in den Chart räumt das Lineal weg (und wirkt dort ganz normal)
      if (this.#result === 'ruler' && this.#area.contains(e.target)) this.clear();
      return;
    }
    if (e.button || !this.#inPane(e)) return;
    e.stopPropagation();
    e.preventDefault();
    const p = this.#point(e);
    if (!p) return;
    this.#down = { id: e.pointerId, x: e.clientX, y: e.clientY, second: !!this.#start };
    if (!this.#start) this.#start = p;
    this.#end = p;
    this.#show();
  }

  #onMove(e) {
    if (!this.mode || !this.#start || (this.#down && this.#down.id !== e.pointerId)) return;
    const p = this.#point(e);
    if (!p) return;
    if (this.#down) e.stopPropagation();
    this.#end = p;
    this.#show();
  }

  #onUp(e) {
    if (!this.mode || !this.#down || this.#down.id !== e.pointerId) return;
    e.stopPropagation();
    const { x, y, second } = this.#down;
    this.#down = null;
    // nur angeklickt: das war der Anfang, das Ende kommt mit dem zweiten Klick
    if (!second && Math.hypot(e.clientX - x, e.clientY - y) < DRAG) return;
    this.#finish();
  }

  #finish() {
    const mode = this.mode, a = this.#start, b = this.#end;
    if (mode === 'zoom') {
      this.setMode(null);
      this.#zoomTo(a, b);
      return;
    }
    // Ergebnis stehen lassen, der Helfer selbst ist fertig
    this.mode = null;
    this.#area.classList.remove('rt-mode', 'rt-zoom');
    this.#result = mode;
    this.#show();
    if (mode === 'range') this.#card();
    this.emit('mode', null);
  }

  // ------------------------------------------------------------------ Lupe
  #zoomTo(a, b) {
    const view = this.#view, ts = view.chart.timeScale(), ps = view.series.priceScale();
    const now = ts.getVisibleLogicalRange();
    let from = Math.min(a.l, b.l), to = Math.max(a.l, b.l);
    if (!now || to - from < 0.5) return;
    if (to - from < MIN_BARS) {
      const mid = (from + to) / 2;
      from = mid - MIN_BARS / 2;
      to = mid + MIN_BARS / 2;
    }
    this.#zooms.push({ from: now.from, to: now.to, n: view.bars.length, price: ps.getVisibleRange(), auto: ps.options().autoScale });
    ts.setVisibleLogicalRange({ from, to });
    const lo = Math.min(a.price, b.price), hi = Math.max(a.price, b.price);
    if (hi > lo) {
      ps.applyOptions({ autoScale: false });
      ps.setVisibleRange({ from: lo, to: hi });
    }
    view.renderLegends();
    this.emit('zoom');
  }

  /** Letzten Schritt der Lupe zurücknehmen. */
  zoomBack() {
    const z = this.#zooms.pop();
    if (!z) return;
    const view = this.#view, ps = view.series.priceScale(), add = view.bars.length - z.n; // inzwischen ältere Kerzen davor geladen
    view.chart.timeScale().setVisibleLogicalRange({ from: z.from + add, to: z.to + add });
    if (z.price) ps.setVisibleRange(z.price);
    ps.applyOptions({ autoScale: z.auto });
    view.renderLegends();
    this.emit('zoom');
  }

  // ------------------------------------------------------------------ Anzeige
  /** Kasten zeichnen und bei jedem Bild nachführen (Chart verschoben, gezoomt, neue Kerze). */
  #show() {
    const mode = this.mode ?? this.#result;
    if (!mode || !this.#start || !this.#end) return;
    if (this.#layer.hidden || this.#layer.dataset.mode !== mode) {
      this.#layer.dataset.mode = mode;
      this.#layer.innerHTML = `<div class="rt-pane"><div class="rt-box">${mode === 'ruler' ? '<i class="rt-v"></i><i class="rt-h"></i>' : ''}</div>${mode === 'ruler' ? '<div class="rt-label"></div>' : ''}</div>`;
      this.#layer.hidden = false;
      this.#last = '';
    }
    if (!this.#frame) this.#follow();
  }

  #follow = () => {
    this.#frame = 0;
    if (this.#layer.hidden || !(this.mode ?? this.#result)) return;
    this.#place();
    this.#frame = requestAnimationFrame(this.#follow);
  };

  #place() {
    const view = this.#view, mode = this.mode ?? this.#result, a = this.#start, b = this.#end;
    const r = view.mainPaneRect();
    let x0 = view.logicalToX(a.l), x1 = view.logicalToX(b.l), y0 = view.series.priceToCoordinate(a.price), y1 = view.series.priceToCoordinate(b.price);
    if ([x0, x1, y0, y1].some((v) => v == null)) return;
    const own = view.el.getBoundingClientRect(), host = this.#area.getBoundingClientRect();
    const now = [r.x + own.left - host.left, own.top - host.top, r.w, r.h, x0, x1, y0, y1].map((v) => Math.round(v * 2) / 2).join();
    if (now === this.#last) return;
    this.#last = now;
    const pane = this.#layer.firstElementChild, box = pane.firstElementChild;
    pane.style.cssText = `left:${r.x + own.left - host.left}px;top:${own.top - host.top}px;width:${r.w}px;height:${r.h}px`;
    if (mode === 'range') { y0 = 0; y1 = r.h; }
    const left = Math.min(x0, x1), top = Math.min(y0, y1), w = Math.abs(x1 - x0), h = Math.abs(y1 - y0);
    box.style.cssText = `left:${left}px;top:${top}px;width:${w}px;height:${h}px`;
    if (mode !== 'ruler') return;
    const up = b.price >= a.price;
    this.#layer.classList.toggle('down', !up);
    box.classList.toggle('left', x1 < x0);
    const label = pane.lastElementChild;
    label.innerHTML = this.#rulerText(a, b);
    // über bzw. unter dem Kasten; ist dort kein Platz, auf der anderen Seite
    const lw = label.offsetWidth, lh = label.offsetHeight;
    let ly = up ? top - lh - 8 : top + h + 8;
    if (ly < 4) ly = Math.min(top + h + 8, r.h - lh - 4);
    if (ly + lh > r.h - 4) ly = Math.max(4, top - lh - 8);
    label.style.left = Math.max(4, Math.min(left + w / 2 - lw / 2, r.w - lw - 4)) + 'px';
    label.style.top = ly + 'px';
  }

  #rulerText(a, b) {
    const view = this.#view, digits = view.precision;
    const diff = b.price - a.price, pct = a.price ? diff / a.price * 100 : 0, n = Math.round(b.l - a.l);
    const sec = Math.abs((view.logicalToTime(b.l) ?? 0) - (view.logicalToTime(a.l) ?? 0));
    const s = rangeStats(view.bars, Math.max(0, Math.min(a.l, b.l)), Math.min(view.bars.length - 1, Math.max(a.l, b.l)));
    return `<b>${signed(diff, digits)} (${signed(pct, 2)} %)</b><span>${escapeHtml(t('{n} Kerzen', { n }))}, ${duration(sec)}</span>`
      + (s?.hasVol ? `<span>${escapeHtml(t('Volumen'))} ${fmtBig(s.vol)}</span>` : '');
  }

  /** Karte mit den Zahlen des gewählten Bereichs. */
  #card() {
    const view = this.#view, digits = view.precision, last = view.bars.length - 1;
    const from = Math.max(0, Math.min(this.#start.l, this.#end.l)), to = Math.min(last, Math.max(this.#start.l, this.#end.l));
    const s = from <= to ? rangeStats(view.bars, from, to) : null;
    const card = document.createElement('div');
    card.className = 'rt-card';
    const day = /^\d*[DWM]$/.test(String(view.tf));
    const date = (sec) => new Date(sec * 1000).toLocaleString(locale, { day: '2-digit', month: '2-digit', year: '2-digit', ...(day ? { timeZone: 'UTC' } : { hour: '2-digit', minute: '2-digit', timeZone: view.tz || undefined }) });
    const row = (name, value, note = '', cls = '') => `<div><dt>${escapeHtml(t(name))}</dt><dd class="${cls}">${value}${note ? `<small>${note}</small>` : ''}</dd></div>`;
    const cls = !s || !s.diff ? '' : s.diff > 0 ? 'up' : 'down';
    card.innerHTML = `<header><b>${escapeHtml(t('Bereich auswerten'))}</b><button type="button" title="${escapeHtml(t('Schließen'))}">✕</button></header>`
      + (s ? `<p class="${cls}"><b>${signed(s.pct, 2)} %</b> ${escapeHtml(t(TREND[s.trend]))}</p><dl>`
        + row('Zeitraum', `${date(s.start)} – ${date(s.end)}`)
        + row('Kerzen', String(s.n), `${s.up} ${escapeHtml(t('steigend'))}, ${s.down} ${escapeHtml(t('fallend'))}`)
        + row('Veränderung', signed(s.diff, digits), '', cls)
        + row('Hoch', fmtNum(s.high.high, digits), date(s.high.time))
        + row('Tief', fmtNum(s.low.low, digits), date(s.low.time))
        + row('Größter Anstieg', signed(s.rise, 2) + ' %')
        + row('Größter Rückgang', signed(s.drop, 2) + ' %')
        + row('Ø Spanne je Kerze', fmtNum(s.span, 2) + ' %')
        + (s.hasVol ? row('Volumen', fmtBig(s.vol), s.volPct == null ? '' : escapeHtml(t('{p} % zum Abschnitt davor', { p: signed(s.volPct, 0) }))) : '')
        + '</dl>' : `<p>${escapeHtml(t('In diesem Bereich sind keine Kerzen.'))}</p>`);
    card.querySelector('button').addEventListener('click', () => this.clear());
    this.#layer.append(card);
    // rechts neben den Bereich, sonst links davon, sonst an den rechten Rand
    const pane = this.#layer.firstElementChild, box = pane.firstElementChild;
    const x = pane.offsetLeft + box.offsetLeft, right = pane.offsetLeft + pane.offsetWidth;
    let left = x + box.offsetWidth + 10;
    if (left + card.offsetWidth > right - 6) left = x - card.offsetWidth - 10;
    if (left < pane.offsetLeft + 6) left = right - card.offsetWidth - 6;
    card.style.left = left + 'px';
    card.style.top = pane.offsetTop + Math.max(6, Math.min(64, pane.offsetHeight - card.offsetHeight - 6)) + 'px';
  }
}
