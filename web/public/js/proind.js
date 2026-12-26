// Vier Indikatoren, die es sonst nur gegen Geld gibt, hier selbst gerechnet (Rechenteil: indmath.js):
//   SQUEEZE_DEF  Squeeze in 3 Stufen mit Schwung-Balken (eigener Bereich)
//   COUNT_DEF    9-13-Zählung für Trend-Erschöpfung (Zahlen an den Kerzen)
//   RS_DEF       RS-Linie gegen einen Index und RS-Rating 1–99 gegen alle US-Aktien (eigener Bereich)
//   MOVE_DEF     Erwartete Bewegung aus Optionspreisen: Kegel und Grenzen rechts der letzten Kerze
import { TF_SECONDS, INTRADAY, parseTf, fmtNum } from './util.js';
import { t, locale } from './i18n.js';
import { squeeze, Count913, sma, rollingMax } from './indmath.js';

const FONT = '-apple-system, "Segoe UI", Roboto, sans-serif';

/** Gerüst einer selbst zeichnenden Schicht (Primitive, attachPrimitive in bxchart/api/pane-api.js): draw(ctx, { width, height }). */
class Layer {
  constructor(view, ind, zOrder = 'normal') {
    this.view = view;
    this.ind = ind;
    this.visible = true;
    this.request = null;
    this.bars = [];
    const self = this;
    this._views = [{
      zOrder: () => zOrder,
      renderer: () => ({ draw(target) { target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => { ctx.save(); self.draw(ctx, mediaSize); ctx.restore(); }); } }),
    }];
  }
  attached({ requestUpdate }) { this.request = requestUpdate; }
  detached() { this.request = null; }
  updateAllViews() {}
  paneViews() { return this.visible ? this._views : []; }
  setVisible(on) {
    if (this.visible === on) return;
    this.visible = on;
    this.request?.();
  }
}

// ==================================================================== Squeeze
const SQ_NAMES = ['aus', 'leicht', 'mittel', 'stark'];
const sqColors = (p) => [p.colOff, p.colLow, p.colMid, p.colHigh];

export const SQUEEZE_DEF = {
  name: 'Squeeze in 3 Stufen (Ruhe vor dem Ausbruch)', short: 'Squeeze', group: 'Volatilität', overlay: false, autoPrecision: true,
  params: [
    { key: 'length', label: 'Länge', def: 20, min: 2, max: 200 },
    { key: 'bbMult', label: 'Bollinger-Bänder: Std.-Abw.', def: 2, min: 0.1, max: 10, step: 0.1 },
    { key: 'kcHigh', label: 'Kanal für starken Squeeze', def: 1, min: 0.1, max: 10, step: 0.1 },
    { key: 'kcMid', label: 'Kanal für mittleren Squeeze', def: 1.5, min: 0.1, max: 10, step: 0.1 },
    { key: 'kcLow', label: 'Kanal für leichten Squeeze', def: 2, min: 0.1, max: 10, step: 0.1 },
    { key: 'colHigh', label: 'Punkt: starker Squeeze', type: 'color', def: '#ff9800' },
    { key: 'colMid', label: 'Punkt: mittlerer Squeeze', type: 'color', def: '#f23645' },
    { key: 'colLow', label: 'Punkt: leichter Squeeze', type: 'color', def: '#8f939e' },
    { key: 'colOff', label: 'Punkt: kein Squeeze', type: 'color', def: '#22ab94' },
    { key: 'colUp', label: 'Schwung aufwärts, zunehmend', type: 'color', def: '#26c6da' },
    { key: 'colUpWeak', label: 'Schwung aufwärts, nachlassend', type: 'color', def: '#2962ff' },
    { key: 'colDn', label: 'Schwung abwärts, zunehmend', type: 'color', def: '#e53935' },
    { key: 'colDnWeak', label: 'Schwung abwärts, nachlassend', type: 'color', def: '#fbc02d' },
  ],
  lines: [{ key: 'mom', label: 'Schwung', kind: 'hist' }, { key: 'sq', label: 'Squeeze-Punkte', kind: 'dots' }],
  compute(bars, p) {
    const { mom, level } = squeeze(bars, p);
    const col = sqColors(p);
    return {
      mom: mom.map((v, i) => {
        if (v == null) return null;
        const prev = mom[i - 1] ?? v;
        return { value: v, color: v >= 0 ? (v < prev ? p.colUpWeak : p.colUp) : (v > prev ? p.colDnWeak : p.colDn) };
      }),
      sq: level.map((l) => (l == null ? null : { value: 0, color: col[l] })),
    };
  },
  legendName: () => 'Squeeze',
  /** Legende: Stufe (Farbe des Punkts) und Schwung an der Kerze unter dem Fadenkreuz. */
  legend(ind, time, item) {
    const m = item('mom'), s = item('sq'), out = [];
    const l = s ? sqColors(ind.params).indexOf(s.color) : -1;
    if (l >= 0) out.push({ l: '', t: t(SQ_NAMES[l]), c: s.color });
    if (m?.value != null) out.push({ l: '', v: m.value, c: m.color });
    return out;
  },
};

// ==================================================================== 9-13-Zählung
export class CountLayer extends Layer {
  setData(bars) {
    this.bars = bars;
    this.calc = new Count913(this.ind.params);
    this.calc.setData(bars);
    this.request?.();
  }

  updateLast(bars, count) {
    if (bars !== this.bars) return this.setData(bars);
    this.calc.update(bars, count);
    this.request?.();
  }

  draw(ctx, { width: W, height: H }) {
    const v = this.view, P = this.ind.params, k = this.calc, bars = this.bars;
    const ts = v.chart.timeScale(), range = ts.getVisibleLogicalRange();
    if (!range || !bars.length || !v.series) return;
    const S = k.S;
    const from = Math.floor(range.from) - 1, to = Math.ceil(range.to) + 1;
    const sp = ts.options().barSpacing;
    const X = (i) => ts.logicalToCoordinate(i), Y = (p) => v.series.priceToCoordinate(p);
    const col = (d) => (d < 0 ? P.colBuy : P.colSell);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    // Linien der letzten fertigen Setups: gelten, bis eine Kerze dahinter schließt
    if (P.showLines) {
      ctx.lineWidth = 1;
      ctx.setLineDash([5, 4]);
      for (const l of S.open) {
        if (!l) continue;
        const y = Y(l.price), x = X(l.i0);
        if (y == null || x == null) continue;
        ctx.strokeStyle = col(-l.d);
        ctx.beginPath();
        ctx.moveTo(Math.max(0, x), Math.round(y) + 0.5);
        ctx.lineTo(W, Math.round(y) + 0.5);
        ctx.stroke();
      }
      ctx.setLineDash([]);
    }
    if (sp < 0.3) return; // viel zu weit herausgezoomt für Zahlen

    // Platz je Kerze und Seite: was schon dort steht, schiebt das Nächste weiter nach außen
    const used = new Map();
    // (gemerkt wird die äußere Kante in Pixeln). w = Breite: breite Schilder weichen auch den Nachbarkerzen aus
    const place = (i, d, h, w = 0) => {
      const x = X(i), r = w ? Math.min(12, Math.floor(w / 2 / sp + 0.5)) : 0;
      let edge = null;
      for (let j = Math.max(0, i - r); j <= Math.min(bars.length - 1, i + r); j++) {
        const y = used.get(j * 2 + (d > 0 ? 1 : 0)) ?? Y(d < 0 ? bars[j].low : bars[j].high) - d * 4;
        if (edge == null || (y - edge) * d < 0) edge = y;
      }
      if (x == null || edge == null || !Number.isFinite(edge)) return null;
      for (let j = i - r; j <= i + r; j++) used.set(j * 2 + (d > 0 ? 1 : 0), edge - d * h);
      const y = edge - (d * h) / 2;
      return y < -20 || y > H + 20 ? null : { x, y };
    };
    const text = (i, d, s, size, color, weight = 500) => {
      const p = place(i, d, size + 1);
      if (!p) return;
      ctx.font = `${weight} ${size}px ${FONT}`;
      ctx.fillStyle = color;
      ctx.fillText(s, p.x, p.y);
    };
    const all = P.show === 'all';
    const small = sp >= 7 && P.show !== 'key'; // Platz für alle Zahlen?
    const size = Math.max(8, Math.min(11, sp * 0.95));
    const nine = Math.min(Math.max(size, 10) + 2, 6.5 + sp * 1.4); // beim Herauszoomen kleiner

    const run = (r, live) => {
      if (r.i0 > to || r.i0 + 8 < from || (r.len < 9 && !all && !live)) return;
      if (small) for (let n = 1; n <= Math.min(8, r.len); n++) if (r.i0 + n - 1 >= from && r.i0 + n - 1 <= to) text(r.i0 + n - 1, r.d, n, size, col(r.d));
      if (r.len >= 9 && sp >= 1.2) text(r.i0 + 8, r.d, '9', nine, col(r.d), 800);
    };
    for (const r of k.runs) run(r, false);
    if (S.run) run(S.run, true);

    // perfekte 9er: Pfeil zur Kerze
    if (sp >= 3) {
      for (const p of k.perf) {
        if (p.i < from || p.i > to) continue;
        const q = place(p.i, p.d, 9);
        if (!q) continue;
        const s = p.d < 0 ? 1 : -1;
        ctx.fillStyle = col(p.d);
        ctx.beginPath();
        ctx.moveTo(q.x, q.y - 4 * s);
        ctx.lineTo(q.x - 4, q.y + 3 * s);
        ctx.lineTo(q.x + 4, q.y + 3 * s);
        ctx.fill();
      }
    }

    if (!P.showCd) return;
    const badges = []; // 13er zuletzt: außerhalb aller Zahlen
    const countdown = (c, live) => {
      if (c.end !== 'done' && !all && !live) return;
      for (const m of c.marks) {
        if (m.i < from || m.i > to) continue;
        if (m.n < 13 || m.plus) {
          if (small) text(m.i, c.d, m.plus ? '+' : m.n, size, P.colCd, 600);
          continue;
        }
        badges.push([m.i, c.d]);
      }
    };
    for (const c of k.cds) countdown(c, false);
    if (S.cd) countdown(S.cd, true);
    // Schild wird beim Herauszoomen kleiner, ganz weit draußen bleibt nur ein kleiner Punkt
    const f = Math.max(0.7, Math.min(1, 0.6 + sp * 0.1)), dot = sp < 0.6;
    ctx.font = `700 ${11 * f}px ${FONT}`;
    for (const [i, d] of badges) {
      const p = dot ? place(i, d, 5, 5) : place(i, d, 17 * f, 22 * f);
      if (!p) continue;
      ctx.fillStyle = col(d);
      ctx.beginPath();
      if (dot) ctx.arc(p.x, p.y, 2, 0, 2 * Math.PI);
      else ctx.roundRect(p.x - 10 * f, p.y - 7.5 * f, 20 * f, 15 * f, 4 * f);
      ctx.fill();
      if (dot) continue;
      ctx.fillStyle = '#fff';
      ctx.fillText('13', p.x, p.y + 0.5);
    }
  }
}

const COUNT_MODES = [['classic', 'Klassisch'], ['combo', 'Streng (ab der 1. Kerze)']];
const COUNT_SHOW = [['done', 'Fertige und laufende'], ['all', 'Alle, auch abgebrochene'], ['key', 'Nur 9 und 13']];

export const COUNT_DEF = {
  name: '9-13-Zählung (Trend-Erschöpfung)', short: '9-13', group: 'Trend', overlay: true,
  params: [
    { key: 'mode', label: 'Zählweise bis 13', def: 'classic', options: COUNT_MODES },
    { key: 'show', label: 'Zahlen anzeigen', def: 'done', options: COUNT_SHOW },
    { key: 'showCd', label: 'Zählung bis 13', type: 'bool', def: true },
    { key: 'showLines', label: 'Linien (Unterstützung / Widerstand)', type: 'bool', def: true },
    { key: 'recycle', label: 'Bei neuem Setup neu bis 13 zählen', type: 'bool', def: true },
    { key: 'colBuy', label: 'Nach Abwärtstrend (möglicher Boden)', type: 'color', def: '#22ab94' },
    { key: 'colSell', label: 'Nach Aufwärtstrend (mögliches Hoch)', type: 'color', def: '#f23645' },
    { key: 'colCd', label: 'Zählung bis 13', type: 'color', def: '#ff9800' },
  ],
  lines: [],
  primitive: (view, ind) => new CountLayer(view, ind),
  legendName: () => '9-13',
  /** Legende: Stand des laufenden Setups und der laufenden Zählung bis 13. */
  legend(ind) {
    const S = ind.prim?.calc?.S, P = ind.params, out = [];
    if (!S) return out;
    const c = (d) => (d < 0 ? P.colBuy : P.colSell), arrow = (d) => (d < 0 ? '▼' : '▲');
    if (S.run) out.push({ l: '', t: `${arrow(S.run.d)} ${Math.min(S.run.len, 9)}/9`, c: c(S.run.d) });
    const n = S.cd?.marks.filter((m) => !m.plus).length;
    if (P.showCd && n) out.push({ l: '', t: `${arrow(S.cd.d)} ${n}/13`, c: P.colCd });
    return out;
  },
};

// ==================================================================== RS-Linie und RS-Rating
/** Vergleichswerte; true = ETF an US-Börsen (hat dieselben Handelszeiten zur Auswahl wie US-Aktien). */
const BENCH = [
  ['AMEX:SPY', 'S&P 500', true], ['NASDAQ:QQQ', 'Nasdaq 100', true], ['AMEX:DIA', 'Dow Jones', true], ['AMEX:IWM', 'Russell 2000', true],
  ['NASDAQ:SOXX', 'Halbleiter', true], ['XETR:DAX', 'DAX', false], ['BINANCE:BTCUSDT', 'Bitcoin', false],
];
const RATING_MS = 15 * 60_000;
const ratings = new Map(); // Symbol -> { at, p }
/** RS-Rating vom Server ({ rs, rs3, rs6 }) oder null; je Symbol 15 Minuten gemerkt. */
function rating(symbol) {
  const hit = ratings.get(symbol);
  if (hit && Date.now() - hit.at < RATING_MS) return hit.p;
  const p = fetch('/api/rs?symbol=' + encodeURIComponent(symbol)).then((r) => (r.ok ? r.json() : null)).then((j) => (j?.rs ? j : null)).catch(() => null);
  ratings.set(symbol, { at: Date.now(), p });
  return p;
}

/** Holt die Kerzen des Vergleichswerts passend zum Chart und das Rating; ruft ready() auf, wenn etwas Neues da ist. */
class RsSource {
  constructor(view, ind, ready) {
    this.view = view;
    this.ind = ind;
    this.ready = ready;
    this.key = '';
    this.bars = [];
    this.rating = null;
    this.base = null;
    this.timer = setInterval(() => { if (!document.hidden && this.ind.visible) this.#tail(); }, 60_000);
  }
  destroy() {
    clearInterval(this.timer);
    this.dead = true;
  }

  /** Chart hat andere Kerzen: Vergleichswert nachladen, wenn Symbol, Zeiteinheit, Handelszeit oder Zeitraum nicht passen. */
  sync() {
    const v = this.view, bars = v.bars;
    if (!bars.length) return;
    const bench = this.ind.params.bench, us = BENCH.find((b) => b[0] === bench)?.[2];
    const key = [bench, v.tf, us ? v.session || 'regular' : 'regular'].join('|');
    if (key !== this.key) Object.assign(this, { key, bars: [], base: null, start: Infinity, loading: null, error: false });
    if (v.symbol !== this.symbol) {
      this.symbol = v.symbol;
      this.rating = null;
      this.#rate();
    }
    if (bars[0].time < this.start && this.loading !== bars[0].time) this.#load(key, bars[0].time);
  }

  async #rate() {
    const s = this.symbol, r = await rating(s);
    if (this.dead || this.symbol !== s || !r || r === this.rating) return;
    this.rating = r;
    this.ready();
  }

  async #get(key, count) {
    const [sym, tf, session] = key.split('|');
    const url = (s) => `/api/candles?symbol=${encodeURIComponent(sym)}&tf=${encodeURIComponent(tf)}&count=${count}${s !== 'regular' ? '&session=' + s : ''}`;
    let r = await fetch(url(session));
    if (!r.ok && session !== 'regular') r = await fetch(url('regular')); // Handelszeit gibt es für den Vergleichswert nicht
    const j = await r.json();
    if (!r.ok || !Array.isArray(j)) throw new Error(j?.error || r.status);
    return j;
  }

  async #load(key, start) {
    this.loading = start;
    const count = Math.max(300, Math.ceil((Date.now() / 1000 - start) / (TF_SECONDS[this.view.tf] || 86400)) + 50);
    let data = null;
    try { data = await this.#get(key, count); } catch { /* z. B. Zeiteinheit gibt es dort nicht */ }
    if (this.dead || this.key !== key || this.loading !== start) return; // überholt
    this.loading = null;
    this.start = start; // so weit zurück ist gefragt worden (mehr gibt es nicht)
    this.error = !data;
    if (data) this.bars = data;
    this.ready();
  }

  /** Neueste Kerzen des Vergleichswerts und Rating (jede Minute; das Rating kommt meist aus dem Zwischenspeicher). */
  async #tail() {
    const key = this.key;
    if (!this.bars.length || this.loading != null) return;
    this.#rate();
    let data;
    try { data = await this.#get(key, 10); } catch { return; }
    if (this.dead || this.key !== key || data.length < 2 || this.loading != null) return;
    let cut = this.bars.length;
    while (cut > 0 && this.bars[cut - 1].time >= data[0].time) cut--;
    if (cut === this.bars.length) { this.start = Infinity; return this.sync(); } // Lücke (Gerät war aus): neu laden
    const added = data.length - (this.bars.length - cut);
    this.bars = this.bars.slice(0, cut).concat(data);
    // meist ändert sich nur der Vergleichswert der letzten beiden Kerzen; nach einer Pause alles neu
    const main = this.view.bars, t0 = data.at(-2).time;
    let n = 0;
    while (n < main.length && n < 100 && main[main.length - 1 - n].time >= t0) n++;
    this.ready(added <= 1 && n < 100 ? Math.max(1, n) : 0);
  }

  /** Verhältnis Kurs / Vergleichswert je Kerze: der jeweils letzte bekannte Schluss des Vergleichswerts. */
  ratio(bars) {
    const b = this.bars, out = new Array(bars.length).fill(null);
    if (!b.length || !bars.length) return out;
    // Wochen/Monate beginnen je nach Börse nicht am selben Tag: halbe Kerze Spielraum
    const slack = INTRADAY.has(this.view.tf) ? 0 : (TF_SECONDS[this.view.tf] || 86400) / 2;
    let lo = 0, hi = b.length; // erste Kerze des Vergleichswerts nach bars[0]
    while (lo < hi) { const m = (lo + hi) >> 1; if (b[m].time <= bars[0].time + slack) lo = m + 1; else hi = m; }
    for (let i = 0, j = lo; i < bars.length; i++) {
      while (j < b.length && b[j].time <= bars[i].time + slack) j++;
      if (j > 0 && b[j - 1].close > 0) out[i] = bars[i].close / b[j - 1].close;
    }
    return out;
  }
}

/** Schild mit dem Rating oben rechts im Bereich der RS-Linie. */
class RsBadge extends Layer {
  draw(ctx, { width: W }) {
    const r = this.ind.src?.rating;
    if (!r) return;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.font = `700 13px ${FONT}`;
    const main = `RS ${r.rs}`, w = ctx.measureText(main).width + 14, x = W - w - 8;
    ctx.fillStyle = r.rs >= 80 ? '#1f9d87' : r.rs >= 50 ? '#2962ff' : r.rs >= 30 ? '#d97b00' : '#e0303e';
    ctx.beginPath();
    ctx.roundRect(x, 7, w, 20, 6);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.fillText(main, x + 7, 17.5);
    const sub = `${t('3 Mon.')} ${r.rs3} · ${t('6 Mon.')} ${r.rs6}`;
    ctx.font = `500 11px ${FONT}`;
    ctx.textAlign = 'right';
    ctx.fillStyle = this.view.theme.muted || '#888';
    if (W > 420) ctx.fillText(sub, x - 8, 17.5);
  }
}

export const RS_DEF = {
  name: 'RS-Rating 1–99 und RS-Linie (Stärke gegen den Markt)', short: 'RS', group: 'Trend', overlay: false, levels: [100],
  params: [
    { key: 'bench', label: 'Vergleichen mit', def: BENCH[0][0], options: BENCH.map(([v, l]) => [v, l]) },
    { key: 'ma', label: 'Gleitender Durchschnitt', def: 50, min: 2, max: 300 },
    { key: 'hi', label: 'Neues Hoch der Linie (Kerzen)', def: 250, min: 10, max: 500 },
    { key: 'colLead', label: 'Neues Hoch vor dem Kurs', type: 'color', def: '#e040fb' },
    { key: 'colBoth', label: 'Neues Hoch zusammen mit dem Kurs', type: 'color', def: '#22ab94' },
  ],
  lines: [
    { key: 'rs', label: 'RS-Linie', color: '#2962ff' }, { key: 'ma', label: 'Durchschnitt', color: '#ff9800', width: 1 },
    { key: 'hi', label: 'Neue Hochs', kind: 'dots', minR: 1.5 },
  ],
  source: (view, ind, ready) => new RsSource(view, ind, ready),
  paneLayer: (view, ind) => new RsBadge(view, ind),
  compute(bars, p, theme, ind) {
    const src = ind.src, q = src.ratio(bars);
    // 100 = Stand vor `hi` Kerzen (bei 250 Tageskerzen: vor einem Jahr); bei neuen Live-Kerzen bleibt der Bezug stehen
    if (bars === src.view.bars || src.base == null) src.base = q.slice(Math.max(0, q.length - 1 - p.hi)).find((x) => x != null) ?? null;
    if (!src.base || src.view.symbol === p.bench) return { rs: [], ma: [], hi: [] }; // mit sich selbst verglichen: immer 100
    const rs = q.map((x) => (x == null ? null : (x / src.base) * 100));
    // neues Hoch: über allen `hi` Kerzen davor
    const top = rollingMax(rs, p.hi), high = rollingMax(bars.map((b) => b.high), p.hi);
    return {
      rs, ma: sma(rs, p.ma),
      hi: rs.map((x, i) => (x == null || !(x > (top[i - 1] ?? Infinity)) ? null : { value: x, color: bars[i].high >= high[i] ? p.colBoth : p.colLead })),
    };
  },
  legendName: (ind) => 'RS · ' + t(BENCH.find((b) => b[0] === ind.params.bench)?.[1] || ''),
  legend(ind, time, item) {
    const out = [], v = item('rs')?.value;
    if (ind.src?.rating) out.push({ l: 'Rating', t: String(ind.src.rating.rs), c: ind.colors.rs });
    if (v != null) out.push({ l: t('Linie'), t: fmtNum(v, 1), c: ind.colors.rs });
    else if (ind.src?.symbol === ind.params.bench) out.push({ l: '', t: t('gleiches Symbol'), c: '#ff9800' });
    else if (ind.src?.error) out.push({ l: '', t: t('Vergleichswert nicht verfügbar'), c: '#ff9800' });
    return out;
  },
};

// ==================================================================== Erwartete Bewegung
const OPT_MS = 5 * 60_000;
const optCache = new Map(); // Symbol -> { at, p }
/** Spannen je Verfall vom Server ({ price, expiries: [{ exp, days, em, straddle }] }), je Symbol 5 Minuten gemerkt. Fehler: { error }. */
function optData(symbol) {
  const hit = optCache.get(symbol);
  if (hit && Date.now() - hit.at < OPT_MS) return hit.p;
  const p = fetch('/api/options/move?symbol=' + encodeURIComponent(symbol)).then(async (r) => {
    const j = await r.json().catch(() => ({}));
    return r.ok && !j.error && j.expiries?.length ? j : { error: j.error || String(r.status) };
  }).catch((e) => ({ error: e.message }));
  optCache.set(symbol, { at: Date.now(), p });
  return p;
}

const DAY = 86400;
const dayOf = (iso) => Date.parse(iso + 'T00:00:00Z') / 1000 / DAY;
const weekday = (d) => (d + 4) % 7; // 0 = Sonntag (1.1.1970 war ein Donnerstag)
/** Werktage in (a, b] (Tagesnummern). */
export function weekdays(a, b) {
  let n = 0;
  for (let d = a + 1; d <= b; d++) if (weekday(d) % 6) n++;
  return n;
}
/**
 * Verfall für die Grenzen: der nächste, der Wochenverfall (Freitag) oder der Monatsverfall (3. Freitag).
 * Ist der Freitag ein Feiertag, verfallen die Optionen am Donnerstag davor.
 */
export function pickExpiry(list, kind) {
  if (!list.length || kind === 'none') return null;
  if (kind === 'front') return list[0];
  const days = new Set(list.map((e) => dayOf(e.exp)));
  const friday = (e) => { const d = dayOf(e.exp), w = weekday(d); return w === 5 ? d : w === 4 && !days.has(d + 1) ? d + 1 : null; };
  const rest = list.filter((e) => e.days >= 1);
  const hit = rest.find((e) => {
    const f = friday(e);
    if (f == null || kind !== 'month') return f != null;
    const m = new Date(f * DAY * 1000).getUTCDate();
    return m >= 15 && m <= 21;
  });
  return hit || (kind === 'month' ? rest.at(-1) : rest[0]) || list[0];
}

export class MoveLayer extends Layer {
  constructor(view, ind) {
    super(view, ind, 'bottom');
    this.data = null;
    this.status = '';
  }

  setData(bars) {
    this.bars = bars;
    this.perDay = null;
    this.#ensure();
    this.request?.();
  }
  updateLast(bars) {
    this.bars = bars;
    this.#ensure();
  }

  /** Daten holen: bei neuem Symbol sofort, sonst alle 5 Minuten (beim nächsten Kurs). */
  #ensure() {
    const s = this.view.symbol;
    if (s !== this.symbol) Object.assign(this, { symbol: s, data: null, at: 0, status: '' });
    if (!s || !this.bars.length || !this.visible || Date.now() - this.at < OPT_MS) return;
    this.at = Date.now();
    if (!this.data) this.status = 'load';
    optData(s).then((d) => {
      if (this.symbol !== s) return;
      if (d.error) this.status = this.data ? '' : 'none';
      else Object.assign(this, { data: d, status: '' });
      this.request?.();
      this.view.renderLegends();
    });
  }
  setVisible(on) {
    super.setVisible(on);
    if (on) this.#ensure();
  }
  detached() {
    super.detached();
    this.symbol = null; // noch laufender Abruf gilt nicht mehr
  }

  /** Spanne (± in Kurspunkten) eines Verfalls. */
  size(e) {
    return this.ind.params.method === 'straddle' ? (e.straddle > 0 ? e.straddle * 0.85 : null) : e.em;
  }
  /** Verfall für die Grenzen, mit Mitte (Kurs der Optionsdaten) und Spanne. */
  target() {
    const e = pickExpiry((this.data?.expiries || []).filter((x) => this.size(x) > 0), this.ind.params.exp);
    return e && { e, mid: this.data.price, em: this.size(e) };
  }

  /** So viele Kerzen liegen zwischen der letzten Kerze und dem Verfall (nur Handelstage). */
  #barsTo(exp) {
    const { tf } = this.view, d0 = Math.floor(this.bars.at(-1).time / DAY), d1 = dayOf(exp);
    if (!INTRADAY.has(tf)) return parseTf(tf).unit === 'D' ? weekdays(d0, d1) / parseTf(tf).n : ((d1 - d0) * DAY) / TF_SECONDS[tf];
    // Intraday: übliche Zahl Kerzen je Tag aus den letzten Tagen
    if (!this.perDay) {
      const cnt = new Map();
      for (const b of this.bars.slice(-20_000)) { const d = Math.floor(b.time / DAY); cnt.set(d, (cnt.get(d) || 0) + 1); }
      const v = [...cnt.values()].slice(-12, -1).sort((a, b) => a - b);
      this.perDay = v[v.length >> 1] || Math.max(1, Math.round(23_400 / TF_SECONDS[tf]));
    }
    return Math.max(1, weekdays(d0, d1) * this.perDay);
  }

  draw(ctx, { width: W, height: H }) {
    const v = this.view, P = this.ind.params, n = this.bars.length;
    if (!this.data || n < 2 || !v.series || v.replay?.active) return; // im Replay passt der heutige Stand nicht
    const S = this.data.price, today = Math.floor(this.bars[n - 1].time / DAY);
    const Y = (p) => v.series.priceToCoordinate(p), X = (l) => v.logicalToX(n - 1 + l);
    const x0 = X(0);
    if (x0 == null || Y(S) == null || x0 > W) return;

    if (P.cone) {
      const pts = [{ l: 0, em: 0 }];
      for (const e of this.data.expiries) {
        const em = this.size(e);
        if (!(em > 0) || dayOf(e.exp) <= today || e.days > P.days) continue;
        const l = this.#barsTo(e.exp);
        if (l > pts.at(-1).l) pts.push({ l, em });
      }
      // dazwischen wächst das Quadrat der Spanne gleichmäßig mit der Zeit
      const curve = [[x0, 0]];
      for (let i = 1; i < pts.length && curve.at(-1)[0] < W; i++) {
        const a = pts[i - 1], b = pts[i], steps = Math.max(4, Math.min(24, Math.ceil(b.l - a.l)));
        for (let k = 1; k <= steps; k++) {
          const f = k / steps;
          curve.push([X(a.l + (b.l - a.l) * f), Math.sqrt(a.em ** 2 + (b.em ** 2 - a.em ** 2) * f)]);
        }
      }
      if (curve.length > 1) {
        ctx.fillStyle = ctx.strokeStyle = P.colCone;
        ctx.lineWidth = 1;
        for (const m of P.sigma2 ? [2, 1] : [1]) {
          ctx.beginPath();
          curve.forEach(([x, em], i) => (i ? ctx.lineTo(x, Y(S + m * em)) : ctx.moveTo(x, Y(S))));
          for (let i = curve.length - 1; i > 0; i--) ctx.lineTo(curve[i][0], Y(Math.max(S * 0.01, S - m * curve[i][1])));
          ctx.closePath();
          ctx.globalAlpha = P.opacity / 100;
          ctx.fill();
          ctx.globalAlpha = m === 1 ? 0.7 : 0.35;
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
      }
    }

    const g = this.target();
    if (!g || dayOf(g.e.exp) < today) return;
    // herausgezoomt: kurze, dünne Linien und nur so viel Text, wie rechts der Kerzen Platz hat
    const sp = v.chart.timeScale().options().barSpacing, far = sp < 4, lw = far ? 1 : 2;
    const x1 = Math.min(W, Math.max(X(this.#barsTo(g.e.exp)), x0 + Math.min(24, 6 + sp * 3)));
    const date = new Date(g.e.exp + 'T12:00:00Z').toLocaleDateString(locale, { day: 'numeric', month: 'short', timeZone: 'UTC' });
    ctx.font = `600 ${far ? 10 : 11}px ${FONT}`;
    ctx.textBaseline = 'middle';
    ctx.lineWidth = lw;
    const pct = (s) => `${s > 0 ? '+' : '−'}${fmtNum((g.em / g.mid) * 100, 1)} %`, price = (s) => `${fmtNum(g.mid + s * g.em, v.precision)}  ${pct(s)}`;
    const texts = [(s) => price(s) + (s > 0 ? `  ${t('bis {d}', { d: date })}` : ''), price, pct];
    const fits = (f) => x1 + 6 + Math.max(ctx.measureText(f(1)).width, ctx.measureText(f(-1)).width) <= W;
    const beside = far ? texts.find(fits) : fits(texts[0]) && texts[0]; // Platz hinter den Linien? Nah dran sonst darüber und darunter
    const label = beside || (far ? null : texts[0]);
    const mid = Y(g.mid);
    for (const s of [1, -1]) {
      const y = Y(g.mid + s * g.em);
      if (y == null) continue;
      ctx.strokeStyle = ctx.fillStyle = s > 0 ? P.colUp : P.colDn;
      ctx.beginPath();
      ctx.moveTo(x0, Math.round(y));
      ctx.lineTo(x1, Math.round(y));
      ctx.stroke();
      if (!P.labels || !label || y < -20 || y > H + 20) continue;
      ctx.textAlign = beside ? 'left' : 'right';
      const at = [label(s), beside ? x1 + 6 : W - 6, beside ? Math.round(s > 0 ? Math.min(y, mid - 6) : Math.max(y, mid + 6)) : y - s * 10];
      ctx.strokeStyle = v.theme.bg || '#000'; // Rand in Hintergrundfarbe: über Kerzen lesbar
      ctx.lineWidth = 3;
      ctx.strokeText(...at);
      ctx.lineWidth = lw;
      ctx.fillText(...at);
    }
  }
}

const MOVE_EXP = [['week', 'Wochenverfall (Freitag)'], ['front', 'Nächster Verfall'], ['month', 'Monatsverfall (3. Freitag)'], ['none', 'Keine']];
const MOVE_METHOD = [['iv', 'Implizite Volatilität (68 %)'], ['straddle', 'Preis des Straddles × 0,85']];

export const MOVE_DEF = {
  name: 'Erwartete Bewegung (aus Optionspreisen)', short: 'Erw. Bewegung', group: 'Volatilität', overlay: true,
  params: [
    { key: 'exp', label: 'Grenzen für', def: 'week', options: MOVE_EXP },
    { key: 'method', label: 'Berechnung', def: 'iv', options: MOVE_METHOD },
    { key: 'cone', label: 'Kegel über alle Verfälle', type: 'bool', def: true },
    { key: 'days', label: 'Kegel bis (Tage)', def: 45, min: 1, max: 800 },
    { key: 'sigma2', label: 'Doppelte Spanne (95 %)', type: 'bool', def: false },
    { key: 'labels', label: 'Beschriftung', type: 'bool', def: true },
    { key: 'opacity', label: 'Deckkraft (%)', def: 10, min: 0, max: 100 },
    { key: 'colUp', label: 'Obere Grenze', type: 'color', def: '#22ab94' },
    { key: 'colDn', label: 'Untere Grenze', type: 'color', def: '#f23645' },
    { key: 'colCone', label: 'Kegel', type: 'color', def: '#2962ff' },
  ],
  lines: [],
  primitive: (view, ind) => new MoveLayer(view, ind),
  legendName: () => t('Erw. Bewegung'),
  legend(ind) {
    const prim = ind.prim, c = ind.params.colCone;
    if (prim?.status) return [{ l: '', t: t(prim.status === 'load' ? 'lädt …' : 'Keine Optionsdaten'), c }];
    const g = prim?.target();
    return g ? [{ l: '', t: `±${fmtNum((g.em / g.mid) * 100, 1)} %`, c }] : [];
  },
};
