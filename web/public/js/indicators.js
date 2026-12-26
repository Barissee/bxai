import { visibleOn } from './drawing-settings.js';
// Indikatoren: Berechnung im Browser aus den geladenen Kerzen.
// Overlay-Indikatoren liegen im Kurs-Bereich, die anderen bekommen einen eigenen Bereich (Pane).

import * as BX from './bxchart/index.js';
import { t } from './i18n.js';
import { TPO_DEF } from './tpo.js';
import { SQUEEZE_DEF, COUNT_DEF, RS_DEF, MOVE_DEF } from './proind.js';
import { sma, ema, wma, rma, stdev, rsi, trueRange, highest, lowest } from './indmath.js';

const src = (bars, key) => bars.map((b) => (key === 'hl2' ? (b.high + b.low) / 2 : key === 'hlc3' ? (b.high + b.low + b.close) / 3 : b[key]));
const SOURCES = [['close', 'Schluss'], ['open', 'Eröffnung'], ['high', 'Hoch'], ['low', 'Tief'], ['hl2', '(H+T)/2'], ['hlc3', '(H+T+S)/3']];

// ------------------------------------------------------------------ Better Volume Indicator (LazyBear)
// Nachbau des Pine-Skripts „Better Volume Indicator [LazyBear]“ (BVI_LB), Formeln wörtlich übernommen –
// auch die Klammerung bei v1 für fallende Kerzen, damit die Werte zum Original passen.
// na (Division durch 0) wird als null geführt: Vergleiche damit sind falsch, highest/lowest überspringen es.
function betterVolume(bars, p) {
  const n = bars.length, L = Math.max(1, Math.round(p.length));
  const fin = (x) => (Number.isFinite(x) ? x : null);
  const tr = trueRange(bars);
  const O = bars.map((b) => b.open), C = bars.map((b) => b.close), H = bars.map((b) => b.high), Lo = bars.map((b) => b.low);
  const V = bars.map((b) => b.volume ?? 0);
  const arr = () => new Array(n).fill(null);
  const v1 = arr(), v2 = arr(), v3 = arr(), v4 = arr(), v5 = arr(), v6 = arr(), v7 = arr(), v8 = arr(), v9 = arr(), v10 = arr(), v11 = arr(), v12 = arr();
  const v13 = arr(), v14 = arr(), v15 = arr(), v16 = arr(), v17 = arr(), v18 = arr(), v19 = arr(), v20 = arr(), v21 = arr(), v22 = arr();
  const two = p.use2Bars;
  for (let i = 0; i < n; i++) {
    const r = tr[i], v = V[i], o = O[i], c = C[i];
    const a = c >= o
      ? v * (r / ((2 + (r * r) / 10) * r + (o - c)))
      : v * ((r + c - o) / (2 + (r * r) / 10) * r + (c - o));
    v1[i] = fin(a);
    v2[i] = v1[i] == null ? null : v - v1[i];
    v3[i] = v1[i] == null ? null : v1[i] + v2[i];
    if (v1[i] != null) {
      v4[i] = v1[i] * r; v5[i] = (v1[i] - v2[i]) * r; v6[i] = v2[i] * r; v7[i] = (v2[i] - v1[i]) * r;
      v8[i] = r !== 0 ? v1[i] / r : 1; v9[i] = r !== 0 ? (v1[i] - v2[i]) / r : 1;
      v10[i] = r !== 0 ? v2[i] / r : 1; v11[i] = r !== 0 ? (v2[i] - v1[i]) / r : 1; v12[i] = r !== 0 ? v3[i] / r : 1;
    }
    if (!two) { v13[i] = v14[i] = v15[i] = v16[i] = v17[i] = v18[i] = v19[i] = v20[i] = v21[i] = v22[i] = 1; continue; }
    if (i < 1 || v1[i] == null || v1[i - 1] == null) continue; // [1] fehlt -> na
    const hh = Math.max(H[i], H[i - 1]), ll = Math.min(Lo[i], Lo[i - 1]), rr = hh - ll;
    const s1 = v1[i] + v1[i - 1], s2 = v2[i] + v2[i - 1];
    v13[i] = v3[i] + v3[i - 1];
    v14[i] = s1 * rr; v15[i] = (s1 - s2) * rr; v16[i] = s2 * rr; v17[i] = (s2 - s1) * rr;
    const ok = hh !== ll;
    v18[i] = ok ? s1 / rr : 1; v19[i] = ok ? (s1 - s2) / rr : 1; v20[i] = ok ? s2 / rr : 1; v21[i] = ok ? (s2 - s1) / rr : 1; v22[i] = ok ? v13[i] / rr : 1;
  }
  // x == highest(x, L) bzw. lowest – erst ab L Kerzen (vorher na wie in Pine)
  const ext = (x, i, max) => {
    if (i < L - 1 || x[i] == null) return false;
    let m = null;
    for (let j = i - L + 1; j <= i; j++) if (x[j] != null && (m == null || (max ? x[j] > m : x[j] < m))) m = x[j];
    return x[i] === m;
  };
  const hi = (x, i) => ext(x, i, true), lo = (x, i) => ext(x, i, false);
  const vol = [], bar = [];
  for (let i = 0; i < n; i++) {
    const up = C[i] > O[i], dn = C[i] < O[i];
    const up1 = i > 0 && C[i - 1] > O[i - 1], dn1 = i > 0 && C[i - 1] < O[i - 1];
    const c1 = lo(v3, i), c2 = hi(v4, i) && up, c3 = hi(v5, i) && up, c4 = hi(v6, i) && dn, c5 = hi(v7, i) && dn;
    const c6 = lo(v8, i) && dn, c7 = lo(v9, i) && dn, c8 = lo(v10, i) && up, c9 = lo(v11, i) && up, c10 = hi(v12, i);
    const c11 = two && lo(v13, i) && up && up1, c12 = two && hi(v14, i) && up && up1, c13 = two && hi(v15, i) && up && dn1;
    const c14 = two && lo(v16, i) && dn && dn1, c15 = two && lo(v17, i) && dn && dn1, c16 = two && lo(v18, i) && dn && dn1;
    const c17 = two && lo(v19, i) && up && dn1, c18 = two && lo(v20, i) && up && up1, c19 = two && lo(v21, i) && up && up1;
    const c20 = two && lo(v22, i);
    const c0 = p.climaxUp && (c2 || c3 || c8 || c9 || c12 || c13 || c18 || c19) ? p.colClimaxUp
      : p.climaxDown && (c4 || c5 || c6 || c7 || c14 || c15 || c16 || c17) ? p.colClimaxDown
        : (p.churn && c10) || c20 ? p.colChurn : p.colDefault; // wie im Original: (churn and c10) or c20
    const col = p.climaxChurn && (c10 || c20) && (c2 || c3 || c4 || c5 || c6 || c7 || c8 || c9) ? p.colClimaxChurn
      : p.lowVol && (c1 || c11) ? p.colLowVol : c0;
    vol.push({ value: V[i], color: col });
    bar.push(col);
  }
  if (p.enableBarColors) return { vol: [], ma: [], __bars: bar };
  return { vol, ma: sma(V, L), __bars: null };
}

// ------------------------------------------------------------------ Volume Weighted MACD (LazyBear)
// Nachbau von „Volume Weighted MACD [LazyBear]“ (VWMACD_LB). Wie im Original heißt der Eingang „Short period“
// slow (12) und „Long period“ fast (26); d = maSlow − maFast. Farbe: über 0 grün bei steigendem, sonst orange;
// unter 0 rot bei fallendem, sonst orange.
function vwmacd(bars, p) {
  const V = bars.map((b) => b.volume ?? 0);
  const VC = bars.map((b) => (b.volume ?? 0) * b.close);
  const vwma = (n) => {
    const a = ema(VC, n), b = ema(V, n);
    return a.map((x, i) => (x == null || b[i] == null || b[i] === 0 ? null : x / b[i]));
  };
  const maFast = vwma(p.fast), maSlow = vwma(p.slow);
  const d = maSlow.map((x, i) => (x == null || maFast[i] == null ? null : x - maFast[i]));
  const sig = ema(d, p.signal);
  const dm = d.map((x, i) => (x == null || sig[i] == null ? null : x - sig[i]));
  const tint = (x, prev) => (x >= 0 ? (prev != null && x > prev ? p.colUp : p.colFlat) : (prev != null && x < prev ? p.colDown : p.colFlat));
  return {
    hist: dm.map((x, i) => (x == null ? null : { value: x, color: tint(x, dm[i - 1]) })),
    // „Easter Egg“ des Originals: d als dicke Linie, gleich eingefärbt
    d: p.easterEgg ? d.map((x, i) => (x == null ? null : { value: x, color: tint(x, d[i - 1]) })) : [],
  };
}

// ------------------------------------------------------------------ Definitionen
// lines: [{ key, label, color, kind: 'line'|'hist'|'dots', width }] (dots: nur Punkte, Farbe je Wert; minR = kleinster Radius)
// compute(bars, p, theme, ind) -> { [key]: number[] | {value,color}[] }
// optional: primitive (zeichnet selbst im Kursbereich), paneLayer (zeichnet zusätzlich im eigenen Bereich),
// source (weitere Daten vom Server: sync() vor jedem Neuberechnen, destroy()), autoPrecision (Nachkommastellen wie der Kurs)
export const DEFS = {
  VOL: {
    name: 'Volumen', short: 'Vol', group: 'Allgemein', overlay: true, ownScale: true,
    params: [{ key: 'ma', label: 'Gleitender Durchschnitt', def: 20, min: 0, max: 500 }],
    lines: [{ key: 'vol', label: 'Vol', kind: 'hist' }, { key: 'ma', label: 'MA', color: '#9e9e9e', width: 1 }],
    compute(bars, p, theme) {
      const vol = bars.map((b) => ({ value: b.volume ?? 0, color: (b.close >= b.open ? theme.up : theme.down) + '66' }));
      return { vol, ma: p.ma > 0 ? sma(bars.map((b) => b.volume ?? 0), p.ma) : [] };
    },
  },
  SMA: {
    name: 'Gleitender Durchschnitt (SMA)', short: 'SMA', group: 'Trend', overlay: true,
    params: [{ key: 'length', label: 'Länge', def: 20, min: 1, max: 1000 }, { key: 'source', label: 'Quelle', def: 'close', options: SOURCES }],
    lines: [{ key: 'v', label: 'SMA', color: '#2962ff' }],
    compute: (bars, p) => ({ v: sma(src(bars, p.source), p.length) }),
  },
  EMA: {
    name: 'Exponentieller Durchschnitt (EMA)', short: 'EMA', group: 'Trend', overlay: true,
    params: [{ key: 'length', label: 'Länge', def: 50, min: 1, max: 1000 }, { key: 'source', label: 'Quelle', def: 'close', options: SOURCES }],
    lines: [{ key: 'v', label: 'EMA', color: '#ff9800' }],
    compute: (bars, p) => ({ v: ema(src(bars, p.source), p.length) }),
  },
  WMA: {
    name: 'Gewichteter Durchschnitt (WMA)', short: 'WMA', group: 'Trend', overlay: true,
    params: [{ key: 'length', label: 'Länge', def: 20, min: 1, max: 1000 }, { key: 'source', label: 'Quelle', def: 'close', options: SOURCES }],
    lines: [{ key: 'v', label: 'WMA', color: '#9c27b0' }],
    compute: (bars, p) => ({ v: wma(src(bars, p.source), p.length) }),
  },
  BB: {
    name: 'Bollinger-Bänder', short: 'BB', group: 'Volatilität', overlay: true,
    params: [{ key: 'length', label: 'Länge', def: 20, min: 2, max: 500 }, { key: 'mult', label: 'Std.-Abw.', def: 2, min: 0.1, max: 10, step: 0.1 }],
    lines: [{ key: 'mid', label: 'Basis', color: '#2962ff' }, { key: 'up', label: 'Oben', color: '#f23645', width: 1 }, { key: 'lo', label: 'Unten', color: '#089981', width: 1 }],
    compute(bars, p) {
      const c = src(bars, 'close');
      const mid = sma(c, p.length), sd = stdev(c, p.length, mid);
      return { mid, up: mid.map((m, i) => (m == null ? null : m + p.mult * sd[i])), lo: mid.map((m, i) => (m == null ? null : m - p.mult * sd[i])) };
    },
  },
  DC: {
    name: 'Donchian-Kanal', short: 'DC', group: 'Volatilität', overlay: true,
    params: [{ key: 'length', label: 'Länge', def: 20, min: 1, max: 500 }],
    lines: [{ key: 'up', label: 'Oben', color: '#2962ff', width: 1 }, { key: 'mid', label: 'Mitte', color: '#ff6d00', width: 1 }, { key: 'lo', label: 'Unten', color: '#2962ff', width: 1 }],
    compute(bars, p) {
      const h = src(bars, 'high'), l = src(bars, 'low');
      const up = [], lo = [], mid = [];
      for (let i = 0; i < bars.length; i++) {
        if (i < p.length - 1) { up.push(null); lo.push(null); mid.push(null); continue; }
        const a = highest(h, p.length, i), b = lowest(l, p.length, i);
        up.push(a); lo.push(b); mid.push((a + b) / 2);
      }
      return { up, mid, lo };
    },
  },
  VWAP: {
    name: 'VWAP (je Tag)', short: 'VWAP', group: 'Volumen', overlay: true,
    params: [],
    lines: [{ key: 'v', label: 'VWAP', color: '#e91e63' }],
    compute(bars) {
      const out = [];
      let day = null, pv = 0, vv = 0;
      for (const b of bars) {
        const d = Math.floor(b.time / 86400);
        if (d !== day) { day = d; pv = 0; vv = 0; }
        const tp = (b.high + b.low + b.close) / 3, v = b.volume || 0;
        pv += tp * v; vv += v;
        out.push(vv ? pv / vv : tp);
      }
      return { v: out };
    },
  },
  RSI: {
    name: 'Relative Stärke (RSI)', short: 'RSI', group: 'Oszillatoren', overlay: false, levels: [70, 30], range: [0, 100],
    params: [{ key: 'length', label: 'Länge', def: 14, min: 1, max: 500 }, { key: 'source', label: 'Quelle', def: 'close', options: SOURCES }],
    lines: [{ key: 'v', label: 'RSI', color: '#7e57c2' }],
    compute: (bars, p) => ({ v: rsi(src(bars, p.source), p.length) }),
  },
  MACD: {
    name: 'MACD', short: 'MACD', group: 'Oszillatoren', overlay: false, levels: [0],
    params: [{ key: 'fast', label: 'Schnell', def: 12, min: 1, max: 500 }, { key: 'slow', label: 'Langsam', def: 26, min: 1, max: 500 }, { key: 'signal', label: 'Signal', def: 9, min: 1, max: 500 }],
    lines: [{ key: 'hist', label: 'Histogramm', kind: 'hist' }, { key: 'macd', label: 'MACD', color: '#2962ff' }, { key: 'sig', label: 'Signal', color: '#ff6d00' }],
    compute(bars, p, theme) {
      const c = src(bars, 'close');
      const f = ema(c, p.fast), s = ema(c, p.slow);
      const macd = f.map((x, i) => (x == null || s[i] == null ? null : x - s[i]));
      const sig = ema(macd, p.signal);
      const hist = macd.map((m, i) => {
        if (m == null || sig[i] == null) return null;
        const h = m - sig[i], prev = i > 0 && macd[i - 1] != null && sig[i - 1] != null ? macd[i - 1] - sig[i - 1] : h;
        const col = h >= 0 ? (h >= prev ? theme.up : theme.up + '88') : (h <= prev ? theme.down : theme.down + '88');
        return { value: h, color: col };
      });
      return { hist, macd, sig };
    },
  },
  STOCH: {
    name: 'Stochastik', short: 'Stoch', group: 'Oszillatoren', overlay: false, levels: [80, 20], range: [0, 100],
    params: [{ key: 'k', label: '%K Länge', def: 14, min: 1, max: 500 }, { key: 'smooth', label: '%K Glättung', def: 3, min: 1, max: 100 }, { key: 'd', label: '%D Glättung', def: 3, min: 1, max: 100 }],
    lines: [{ key: 'k', label: '%K', color: '#2962ff' }, { key: 'd', label: '%D', color: '#ff6d00' }],
    compute(bars, p) {
      const h = src(bars, 'high'), l = src(bars, 'low');
      const raw = bars.map((b, i) => {
        if (i < p.k - 1) return null;
        const hh = highest(h, p.k, i), ll = lowest(l, p.k, i);
        return hh === ll ? 50 : ((b.close - ll) / (hh - ll)) * 100;
      });
      const k = sma(raw, p.smooth);
      return { k, d: sma(k, p.d) };
    },
  },
  ATR: {
    name: 'Average True Range (ATR)', short: 'ATR', group: 'Volatilität', overlay: false,
    params: [{ key: 'length', label: 'Länge', def: 14, min: 1, max: 500 }],
    lines: [{ key: 'v', label: 'ATR', color: '#f23645' }],
    compute: (bars, p) => ({ v: rma(trueRange(bars), p.length) }),
  },
  BVI: {
    name: 'Better Volume Indicator (LazyBear)', short: 'BVI', group: 'Volumen', overlay: false, volumeFormat: true, barColors: true,
    params: [
      { key: 'length', label: 'Rückblick', def: 8, min: 1, max: 500 },
      { key: 'enableBarColors', label: 'Kerzen einfärben (statt Histogramm)', type: 'bool', def: false },
      { key: 'use2Bars', label: '2-Kerzen-Muster einbeziehen', type: 'bool', def: true },
      { key: 'lowVol', label: 'Niedriges Volumen', type: 'bool', def: true },
      { key: 'climaxUp', label: 'Climax aufwärts', type: 'bool', def: true },
      { key: 'climaxDown', label: 'Climax abwärts', type: 'bool', def: true },
      { key: 'churn', label: 'Churn (hohes Volumen, wenig Bewegung)', type: 'bool', def: true },
      { key: 'climaxChurn', label: 'Climax + Churn', type: 'bool', def: true },
      { key: 'colLowVol', label: 'Niedriges Volumen', type: 'color', def: '#ffeb3b' },
      { key: 'colClimaxUp', label: 'Climax aufwärts', type: 'color', def: '#ff5252' },
      { key: 'colClimaxDown', label: 'Climax abwärts', type: 'color', def: '#ffffff' },
      { key: 'colChurn', label: 'Churn', type: 'color', def: '#4caf50' },
      { key: 'colClimaxChurn', label: 'Climax + Churn', type: 'color', def: '#8b008b' },
      { key: 'colDefault', label: 'Normal', type: 'color', def: '#00ffff' },
    ],
    lines: [{ key: 'vol', label: 'Volumen', kind: 'hist' }, { key: 'ma', label: 'MA', color: '#ff9800', width: 2 }],
    compute: (bars, p) => betterVolume(bars, p),
  },
  VWMACD: {
    name: 'Volume Weighted MACD (LazyBear)', short: 'VWMACD', group: 'Volumen', overlay: false, levels: [0],
    params: [
      { key: 'slow', label: 'Kurze Periode', def: 12, min: 1, max: 500 },
      { key: 'fast', label: 'Lange Periode', def: 26, min: 1, max: 500 },
      { key: 'signal', label: 'Glättung', def: 9, min: 1, max: 500 },
      { key: 'easterEgg', label: 'Easter Egg: MACD-Linie zeigen', type: 'bool', def: false },
      { key: 'colUp', label: 'Steigend', type: 'color', def: '#4caf50' },
      { key: 'colFlat', label: 'Abschwächend', type: 'color', def: '#ff9800' },
      { key: 'colDown', label: 'Fallend', type: 'color', def: '#ff5252' },
    ],
    lines: [{ key: 'hist', label: 'Histogramm', kind: 'hist' }, { key: 'd', label: 'MACD', width: 4 }],
    compute: (bars, p) => vwmacd(bars, p),
  },
  TPO: TPO_DEF,
  COUNT913: COUNT_DEF,
  RSR: RS_DEF,
  SQUEEZE3: SQUEEZE_DEF,
  EXPMOVE: MOVE_DEF,
  CCI: {
    name: 'Commodity Channel Index (CCI)', short: 'CCI', group: 'Oszillatoren', overlay: false, levels: [100, -100],
    params: [{ key: 'length', label: 'Länge', def: 20, min: 1, max: 500 }],
    lines: [{ key: 'v', label: 'CCI', color: '#00897b' }],
    compute(bars, p) {
      const tp = src(bars, 'hlc3'), m = sma(tp, p.length);
      return {
        v: tp.map((x, i) => {
          if (m[i] == null) return null;
          let md = 0;
          for (let j = 0; j < p.length; j++) md += Math.abs(tp[i - j] - m[i]);
          md /= p.length;
          return md === 0 ? 0 : (x - m[i]) / (0.015 * md);
        }),
      };
    },
  },
};

// Namen, Gruppen und Beschriftungen in die gewählte Sprache bringen
for (const d of Object.values(DEFS)) {
  d.name = t(d.name);
  d.group = t(d.group);
  for (const p of d.params) {
    p.label = t(p.label);
    if (p.options) p.options = p.options.map(([v, l]) => [v, t(l)]);
  }
  for (const l of d.lines) l.label = t(l.label);
}

// ------------------------------------------------------------------ Verwaltung
let nextId = 1;

export class Indicators {
  /** @param view ChartView */
  constructor(view) {
    this.view = view;
    this.list = []; // { id, type, params, colors, visible, series: {key: ISeriesApi}, priceLines: [] }
    this.chart.timeScale().subscribeVisibleLogicalRangeChange(() => this.#sizeDots());
  }

  get chart() { return this.view.chart; }

  defaults(type) {
    const def = DEFS[type];
    const params = {};
    for (const p of def.params) params[p.key] = p.def;
    const colors = {};
    for (const l of def.lines) if (l.color) colors[l.key] = l.color;
    return { params, colors };
  }

  add(type, saved) {
    const def = DEFS[type];
    if (!def) return null;
    const d = this.defaults(type);
    const ind = {
      id: nextId++,
      type,
      params: { ...d.params, ...(saved?.params || {}) },
      colors: { ...d.colors, ...(saved?.colors || {}) },
      visible: saved?.visible ?? true,
      styles: structuredClone(saved?.styles || {}), // je Linie { visible, width, style }
      levels: saved?.levels ? structuredClone(saved.levels) : (def.levels || []).map((v) => ({ v, color: '#888888', on: true })),
      vis: { ...(saved?.vis || {}) }, // Sichtbarkeit je Zeitrahmen-Gruppe
      series: {},
      priceLines: [],
    };
    this.#create(ind);
    this.list.push(ind);
    this.update(ind);
    this.view.emit('indicators');
    return ind;
  }

  /** Radius der Punkte: höchstens 2,5 px, beim Herauszoomen kleiner, damit sie nicht zu einem dicken Band verkleben. */
  #dotRadius(l) {
    const r = this.chart.timeScale().options().barSpacing * 0.4;
    return Math.round(Math.max(l.minR ?? 1, Math.min(2.5, r)) * 4) / 4;
  }
  #sizeDots() {
    for (const ind of this.list) {
      for (const l of DEFS[ind.type].lines) {
        const s = l.kind === 'dots' && ind.series[l.key];
        if (!s) continue;
        const r = this.#dotRadius(l);
        if (s.options().pointMarkersRadius !== r) s.applyOptions({ pointMarkersRadius: r });
      }
    }
  }

  #create(ind) {
    const def = DEFS[ind.type];
    const pane = def.overlay ? 0 : this.chart.panes().length;
    const scaleId = def.ownScale ? 'ind-' + ind.id : undefined;
    let first = null;
    for (const l of def.lines) {
      const opts = {
        lastValueVisible: !def.ownScale,
        priceLineVisible: false,
        visible: ind.visible,
        ...(scaleId ? { priceScaleId: scaleId } : {}),
      };
      let s;
      if (l.kind === 'hist') {
        s = this.chart.addSeries(BX.HistogramSeries, { ...opts, priceFormat: def.ownScale || def.volumeFormat ? { type: 'volume' } : undefined }, pane);
      } else if (l.kind === 'dots') {
        s = this.chart.addSeries(BX.LineSeries, { ...opts, lastValueVisible: false, lineVisible: false, pointMarkersVisible: true, pointMarkersRadius: this.#dotRadius(l), crosshairMarkerVisible: false }, pane);
      } else {
        s = this.chart.addSeries(BX.LineSeries, { ...opts, color: ind.colors[l.key], lineWidth: l.width ?? 2, crosshairMarkerVisible: false, ...(def.volumeFormat ? { priceFormat: { type: 'volume' } } : {}) }, pane);
      }
      ind.series[l.key] = s;
      first ??= s;
    }
    // Indikator ohne Linien, der selbst zeichnet (z. B. TPO): als Primitive im Kursbereich
    if (def.primitive) {
      ind.prim = def.primitive(this.view, ind);
      this.chart.panes()[0].attachPrimitive(ind.prim);
    }
    if (def.paneLayer) first.attachPrimitive((ind.layer = def.paneLayer(this.view, ind)));
    if (def.source) {
      // count: nur die letzten `count` Kerzen haben neue Werte (ohne Angabe: alles neu)
      ind.src = def.source(this.view, ind, (count) => {
        if (count) this.updateLast(count, ind);
        else this.update(ind);
        this.view.renderLegends();
      });
    }
    ind.scaleId = scaleId;
    if (scaleId) this.chart.priceScale(scaleId, 0).applyOptions({ autoScale: true, scaleMargins: { top: 0.82, bottom: 0 } });
    if (!def.overlay) this.#layoutPanes();
    ind.first = first;
    this.#applyStyle(ind);
  }

  /** Linienbreite/-art, Sichtbarkeit (auch je Zeitrahmen) und Level-Linien anwenden. */
  #applyStyle(ind) {
    const def = DEFS[ind.type];
    const shown = ind.visible && visibleOn(ind, this.view.tf);
    const LS = { solid: BX.LineStyle.Solid, dashed: BX.LineStyle.Dashed, dotted: BX.LineStyle.Dotted };
    ind.prim?.setVisible(shown);
    ind.layer?.setVisible(shown);
    for (const l of def.lines) {
      const st = ind.styles?.[l.key] || {};
      const s = ind.series[l.key];
      if (!s) continue;
      const o = { visible: shown && st.visible !== false };
      if (l.kind !== 'hist' && l.kind !== 'dots') {
        o.lineWidth = st.width ?? l.width ?? 2;
        o.lineStyle = LS[st.style] ?? BX.LineStyle.Solid;
        if (ind.colors[l.key]) o.color = ind.colors[l.key];
      }
      s.applyOptions(o);
    }
    for (const pl of ind.priceLines) {
      try { ind.first.removePriceLine(pl); } catch { /* weg */ }
    }
    ind.priceLines = [];
    for (const lv of ind.levels || []) {
      if (lv.on === false || !Number.isFinite(lv.v)) continue;
      if (ind.first) ind.priceLines.push(ind.first.createPriceLine({ price: lv.v, color: lv.color || '#888', lineWidth: 1, lineStyle: BX.LineStyle.Dashed, axisLabelVisible: false }));
    }
  }

  #destroy(ind) {
    ind.src?.destroy();
    for (const s of Object.values(ind.series)) {
      try { this.chart.removeSeries(s); } catch { /* weg */ }
    }
    ind.series = {};
    ind.priceLines = [];
    if (ind.prim) {
      try { this.chart.panes()[0].detachPrimitive(ind.prim); } catch { /* weg */ }
      ind.prim = null;
    }
    // leere Bereiche (außer dem Kursbereich) entfernen
    const panes = this.chart.panes();
    for (let i = panes.length - 1; i > 0; i--) if (!panes[i].getSeries().length) this.chart.removePane(i);
    this.#layoutPanes();
  }

  /** Standard-Lage: Volumen unten im Kursbereich, Indikator-Bereiche in Standardhöhe. */
  resetLayout() {
    for (const ind of this.list) {
      if (ind.scaleId) this.chart.priceScale(ind.scaleId, 0).applyOptions({ autoScale: true, scaleMargins: { top: 0.82, bottom: 0 } });
    }
    this.#layoutPanes();
  }

  /**
   * Bereichshöhen über Verhältnisse festlegen: jeder Indikator-Bereich ~18 % der Höhe, der
   * Kursbereich den Rest (mindestens 45 %). setHeight() allein schiebt Höhe zum Nachbarn.
   */
  #layoutPanes() {
    const panes = this.chart.panes();
    const k = panes.length - 1;
    if (!k) return;
    const sub = 0.18;
    const main = Math.max(0.45, 1 - k * sub);
    panes[0].setStretchFactor(main / sub);
    for (let i = 1; i < panes.length; i++) panes[i].setStretchFactor(1);
  }

  remove(id) {
    const ind = this.list.find((i) => i.id === id);
    if (!ind) return;
    this.#destroy(ind);
    this.list = this.list.filter((i) => i !== ind);
    if (ind.barColors) this.syncBarColors();
    this.view.emit('indicators');
  }

  toggle(id) {
    const ind = this.list.find((i) => i.id === id);
    if (!ind) return;
    ind.visible = !ind.visible;
    this.#applyStyle(ind);
    if (ind.barColors) this.syncBarColors();
    this.view.emit('indicators');
  }

  /** Neue Einstellungen: Serien neu aufbauen (Linienbreite, Bereich …). */
  configure(id, params, colors, extra = {}) {
    const ind = this.list.find((i) => i.id === id);
    if (!ind) return;
    ind.params = { ...ind.params, ...params };
    ind.colors = { ...ind.colors, ...colors };
    if (extra.styles) ind.styles = structuredClone(extra.styles);
    if (extra.levels) ind.levels = structuredClone(extra.levels);
    if (extra.vis) ind.vis = { ...extra.vis };
    this.#applyStyle(ind);
    this.update(ind);
    this.view.emit('indicators');
  }

  update(ind) {
    const bars = this.view.bars;
    const def = DEFS[ind.type];
    if (def.primitive) return ind.prim?.setData(bars);
    ind.src?.sync();
    if (def.autoPrecision && ind.prec !== this.view.precision) {
      ind.prec = this.view.precision;
      for (const s of Object.values(ind.series)) s.applyOptions({ priceFormat: { type: 'price', precision: ind.prec, minMove: 10 ** -ind.prec } });
    }
    const out = def.compute(bars, ind.params, this.view.theme, ind);
    for (const l of def.lines) {
      const vals = out[l.key] || [];
      const data = bars.map((b, i) => {
        const v = vals[i];
        if (v == null) return { time: b.time };
        return typeof v === 'object' ? { time: b.time, value: v.value, color: v.color } : { time: b.time, value: v };
      });
      ind.series[l.key].setData(vals.length ? data : []);
    }
    if (def.barColors) {
      ind.barColors = out.__bars || null;
      this.syncBarColors();
    }
  }

  /** barcolor(): Kerzenfarben aller sichtbaren Indikatoren an den Chart geben (spätere gewinnen). */
  syncBarColors() {
    const bars = this.view.bars;
    let map = null;
    for (const ind of this.list) {
      if (!ind.barColors || !ind.visible || !visibleOn(ind, this.view.tf)) continue;
      map ??= new Map();
      ind.barColors.forEach((c, i) => { if (c && bars[i]) map.set(bars[i].time, c); });
    }
    this.view.setBarColors(map);
  }

  /** Börsen-Zeitzone/Handelszeit bekannt geworden: Indikatoren mit Sitzungen (TPO) neu berechnen. */
  sessionChanged() {
    for (const ind of this.list) if (DEFS[ind.type].primitive) this.update(ind);
  }

  updateAll() {
    for (const ind of this.list) {
      this.#applyStyle(ind); // Zeitrahmen kann gewechselt haben
      this.update(ind);
    }
  }

  /**
   * Die letzten `count` Kerzen haben sich geändert (meist 1, beim Kerzenwechsel 2): nur deren Werte neu
   * setzen (schnell genug für Live). Kerzenfarben (barcolor) landen in view.barColors – der Chart zeichnet
   * die Kerzen erst danach.
   * only: nur dieser Indikator, weil seine Zusatzdaten neu sind (die Kerzen selbst stehen schon in den Serien).
   */
  updateLast(count = 1, only = null) {
    const bars = this.view.bars;
    if (!bars.length) return;
    const tail = bars.slice(-Math.max(600, count));
    const first = tail.length - Math.min(count, tail.length);
    for (const ind of only ? [only] : this.list) {
      const def = DEFS[ind.type];
      if (def.primitive) { ind.prim?.updateLast(bars, count); continue; }
      const out = def.compute(tail, ind.params, this.view.theme, ind);
      if (def.barColors && out.__bars && ind.visible && this.view.barColors) {
        for (let i = first; i < tail.length; i++) this.view.barColors.set(tail[i].time, out.__bars[i]);
      }
      for (const l of def.lines) {
        const vals = out[l.key];
        if (!vals) continue;
        for (let i = first; i < tail.length; i++) {
          const v = vals[i], b = tail[i];
          if (v == null && l.kind !== 'dots') continue; // Punkte können live wieder verschwinden
          ind.series[l.key].update(v == null ? { time: b.time } : typeof v === 'object' ? { time: b.time, value: v.value, color: v.color } : { time: b.time, value: v }, !!only && i < tail.length - 1);
        }
      }
    }
  }

  serialize() {
    return this.list.map((i) => ({ type: i.type, params: i.params, colors: i.colors, visible: i.visible, styles: i.styles, levels: i.levels, vis: i.vis }));
  }

  clear() {
    for (const ind of [...this.list]) this.#destroy(ind);
    this.list = [];
    this.syncBarColors();
  }
}
