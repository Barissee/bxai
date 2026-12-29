// TPO (Time Price Opportunity) – Market Profile je Sitzung.
// Jede Sitzung (Tag, Woche …) wird in Zeitabschnitte geteilt (Standard 30 Min.); jeder Abschnitt bekommt einen
// Buchstaben (A, B, C …) und steht in jeder Preiszeile, die der Kurs in dem Abschnitt erreicht hat. Daraus:
//  - POC (Point of Control): Zeile mit den meisten TPOs (bei Gleichstand die nächste zur Mitte der Spanne),
//  - Value Area: 70 % aller TPOs um den POC, klassisch erweitert (je zwei Zeilen oben/unten vergleichen),
//  - Initial Balance: Spanne der ersten Abschnitte (Standard 2 = erste Stunde),
//  - Single Prints: Strecken mit nur einem TPO je Zeile,
//  - unberührte POCs (naked POC) früherer Sitzungen: gestrichelt nach rechts, bis der Kurs sie wieder erreicht.
// Gezeichnet als Pane-Primitive im Kursbereich, links an der ersten Kerze der Sitzung: Buchstaben, wenn genug
// Platz ist, sonst Blöcke. Sitzungsgrenzen in der Zeitzone der Börse; beginnt die Handelszeit am Vorabend
// (Futures, z. B. 17:00–16:00), zählt der Abend schon zum nächsten Tag.
import { TF_SECONDS, INTRADAY, tfLabel } from './util.js';
import { t } from './i18n.js';

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const FONT = '-apple-system, "Segoe UI", Roboto, sans-serif';
const GUTTER = 7; // Platz links im Profil für Initial Balance, Single Prints und Eröffnung (px)
const EPS = 1e-9;

const SESSIONS = [['auto', 'Automatisch'], ['D', 'Je Tag'], ['W', 'Je Woche'], ['M', 'Je Monat'], ['Y', 'Je Jahr']];
const PERIODS = [['auto', 'Automatisch'], ['5', '5 Min.'], ['10', '10 Min.'], ['15', '15 Min.'], ['30', '30 Min.'], ['60', '1 Std.'],
  ['120', '2 Std.'], ['240', '4 Std.'], ['D', '1 Tag'], ['W', '1 Woche']];
const MODES = [['auto', 'Automatisch'], ['letters', 'Buchstaben'], ['blocks', 'Blöcke']];
const PROFILE_NAME = { D: 'Tagesprofil', W: 'Wochenprofil', M: 'Monatsprofil', Y: 'Jahresprofil' };

/** Sitzung und Abschnittslänge; „auto“ richtet sich nach dem Zeitrahmen des Charts. */
function resolve(p, tf) {
  const tfSec = TF_SECONDS[tf] || 86400;
  const sess = ['D', 'W', 'M', 'Y'].includes(p.session) ? p.session
    : tfSec <= 3600 ? 'D' : tfSec < 86400 ? 'W' : tfSec < 7 * 86400 ? 'M' : 'Y';
  const per = PERIODS.some(([v]) => v === p.period) && p.period !== 'auto' ? p.period : { D: '30', W: '240', M: 'D', Y: 'W' }[sess];
  return { sess, per, tfSec };
}

/** Wofür ein Profil steht: D(ay), W, M oder Y. */
export const tpoSession = (params, tf) => resolve(params, tf).sess;

/** Handelszeit über Mitternacht („1700-1600“): so viele Sekunden nach vorn schieben, dass der Abend zum Folgetag zählt. */
function sessionShift(regular) {
  const m = /(\d{2})(\d{2})-(\d{2})(\d{2})/.exec(regular || '');
  if (!m) return 0;
  const a = +m[1] * 60 + +m[2], b = +m[3] * 60 + +m[4];
  return a > b ? (1440 - a) * 60 : 0;
}

const dtfs = new Map();
/** Abstand der Zeitzone zu UTC in Sekunden zum Zeitpunkt t. */
function tzOffset(tz, t) {
  if (!tz || tz === 'UTC' || tz === 'Etc/UTC') return 0;
  let f = dtfs.get(tz);
  if (f === undefined) {
    try {
      f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' });
    } catch { f = null; } // unbekannte Zeitzone: UTC
    dtfs.set(tz, f);
  }
  if (!f) return 0;
  const o = {};
  for (const { type, value } of f.formatToParts(new Date(t * 1000))) o[type] = +value;
  return Date.UTC(o.year, o.month - 1, o.day, o.hour % 24, o.minute, o.second) / 1000 - t;
}

/** Tages-, Wochen-, Monats- und Jahresnummern in der Börsenzeit (Abstand zu UTC je Stunde gemerkt). */
class Clock {
  constructor(tz, shift) {
    this.tz = tz;
    this.shift = shift;
    this.offs = new Map();
  }
  day(t) {
    const h = Math.floor(t / 3600);
    let o = this.offs.get(h);
    if (o === undefined) {
      o = tzOffset(this.tz, h * 3600);
      if (this.offs.size > 50_000) this.offs.clear();
      this.offs.set(h, o);
    }
    return Math.floor((t + o + this.shift) / 86400);
  }
  week(t) { return Math.floor((this.day(t) + 3) / 7); } // Wochen ab Montag (1.1.1970 war ein Donnerstag)
  month(t) { const d = new Date(this.day(t) * 864e5); return d.getUTCFullYear() * 12 + d.getUTCMonth(); }
  year(t) { return new Date(this.day(t) * 864e5).getUTCFullYear(); }
  key(kind, t) { return kind === 'D' ? this.day(t) : kind === 'W' ? this.week(t) : kind === 'M' ? this.month(t) : this.year(t); }
}

/** „Schöne“ Zeilenhöhe (1, 2, 2,5, 5 × 10^k) möglichst nah an `x`, als Vielfaches des Ticks. */
function niceStep(x, tick) {
  if (!(x > tick)) return tick;
  const e = 10 ** Math.floor(Math.log10(x));
  let best = tick, err = Infinity;
  for (const c of [1, 2, 2.5, 5, 10]) {
    const v = Number((c * e).toPrecision(12));
    const n = Math.round(v / tick);
    if (Math.abs(n * tick - v) > tick * 1e-6) continue; // kein Vielfaches des Ticks (z. B. 0,025 bei 0,01)
    const d = Math.abs(Math.log(v / x));
    if (d < err) { err = d; best = v; }
  }
  return Math.max(tick, best);
}

export class TpoLayer {
  constructor(view, ind) {
    this.view = view;
    this.ind = ind;
    this.visible = true;
    this.profiles = [];
    this.step = 0;
    this.res = resolve(ind.params, view.tf);
    this.request = null;
    const self = this;
    const paneView = (z, fn) => ({
      zOrder: z,
      renderer: () => ({ draw(target) { target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => fn(ctx, mediaSize)); } }),
    });
    // Buchstaben/Blöcke hinter (oder auf Wunsch vor) den Kerzen; Linien und Marken immer darüber,
    // sonst verschwindet z. B. der POC unter einer Gitterlinie auf demselben Preis
    this._views = [
      paneView(() => (self.ind.params.front ? 'normal' : 'bottom'), (ctx, size) => self.#draw(ctx, size, true)),
      paneView(() => 'normal', (ctx, size) => self.#draw(ctx, size, false)),
    ];
  }

  // ---------------------------------------------------------------- Primitive (Schicht im Chart)
  attached({ requestUpdate }) { this.request = requestUpdate; }
  detached() { this.request = null; }
  updateAllViews() {}
  paneViews() { return this.visible && this.profiles.length ? this._views : []; }

  setVisible(on) {
    if (this.visible === on) return;
    this.visible = on;
    this.request?.();
  }

  // ---------------------------------------------------------------- Berechnung
  /** Alles neu berechnen (neue Kerzen, anderer Zeitrahmen, andere Einstellungen). */
  setData(bars) {
    const v = this.view, P = this.ind.params;
    this.bars = bars;
    this.res = resolve(P, v.tf);
    const intraday = INTRADAY.has(v.tf);
    // Tageskerzen tragen 00:00 UTC; Intraday zählt der Kalender der Börse
    this.clock = new Clock(intraday ? v.sessionTimes?.tz || v.exchangeTz || 'UTC' : 'UTC', intraday ? sessionShift(v.sessionTimes?.times?.regular) : 0);
    this.profiles = [];
    if (bars.length) {
      let segs = this.#sessions(bars, 0, bars.length - 1);
      if (P.count > 0) segs = segs.slice(-P.count);
      this.step = this.#autoStep(bars, segs);
      this.profiles = segs.map(([a, b]) => this.#build(bars, a, b));
      this.#naked(bars, 0);
    }
    this.request?.();
  }

  /** Live: nur die laufende Sitzung (und ggf. eine neu begonnene) neu aufbauen; Zeilenhöhe bleibt. */
  updateLast(bars, count) {
    const n = bars.length, last = this.profiles.at(-1);
    if (!last || bars !== this.bars || n - count < last.i0 || !this.step) return this.setData(bars);
    const built = this.#sessions(bars, last.i0, n - 1).map(([a, b]) => this.#build(bars, a, b));
    this.profiles.splice(-1, 1, ...built);
    const P = this.ind.params;
    if (P.count > 0 && this.profiles.length > P.count) this.profiles.splice(0, this.profiles.length - P.count);
    this.#naked(bars, n - count);
    this.request?.();
  }

  /** Kerzen [from, to] in Sitzungen teilen: [[erster, letzter Index], …]. */
  #sessions(bars, from, to) {
    const out = [];
    const kind = this.res.sess;
    let start = from, key = this.clock.key(kind, bars[from].time);
    for (let i = from + 1; i <= to; i++) {
      const k = this.clock.key(kind, bars[i].time);
      if (k === key) continue;
      out.push([start, i - 1]);
      start = i;
      key = k;
    }
    out.push([start, to]);
    return out;
  }

  /** Zeilenhöhe: typische Spanne einer Sitzung / gewünschte Zeilenzahl, mindestens ein Tick. */
  #autoStep(bars, segs) {
    const ranges = [];
    for (const [a, b] of segs) {
      let hi = -Infinity, lo = Infinity;
      for (let i = a; i <= b; i++) { if (bars[i].high > hi) hi = bars[i].high; if (bars[i].low < lo) lo = bars[i].low; }
      if (hi > lo) ranges.push(hi - lo);
    }
    const tick = 10 ** -(this.view.precision ?? 2);
    if (!ranges.length) return tick;
    ranges.sort((x, y) => x - y);
    const med = ranges[Math.floor(ranges.length / 2)];
    return niceStep(med / Math.max(1, this.ind.params.rows), tick);
  }

  /** Abschnitt (Buchstabe) je Kerze der Sitzung: fortlaufend, Lücken (Nacht, Wochenende) kosten keinen Buchstaben. */
  #ords(bars, a, b) {
    const { per, tfSec } = this.res;
    const ords = new Int32Array(b - a + 1);
    const sec = per === 'D' || per === 'W' ? 0 : (TF_SECONDS[per] || 1800);
    const t0 = bars[a].time;
    const keyOf = per === 'D' || per === 'W' ? (tm) => this.clock.key(per, tm)
      : sec <= tfSec ? (tm, i) => i // Abschnitt nicht länger als eine Kerze: jede Kerze ein Buchstabe
        : (tm) => Math.floor((tm - t0) / sec);
    let ord = 0, prev = keyOf(t0, a);
    for (let i = a + 1; i <= b; i++) {
      const k = keyOf(bars[i].time, i);
      if (k !== prev) { ord++; prev = k; }
      ords[i - a] = ord;
    }
    return ords;
  }

  #build(bars, a, b) {
    const step = this.step, P = this.ind.params;
    const ords = this.#ords(bars, a, b);
    let hi = -Infinity, lo = Infinity;
    for (let i = a; i <= b; i++) { if (bars[i].high > hi) hi = bars[i].high; if (bars[i].low < lo) lo = bars[i].low; }
    const kMin0 = Math.floor(lo / step - EPS), kMax0 = Math.ceil(hi / step + EPS);
    const lets = Array.from({ length: kMax0 - kMin0 + 1 }, () => []);
    // Zeilen = Preisstufen k·step; ein Abschnitt zählt in jeder Stufe zwischen seinem Tief und Hoch
    const flush = (ord, pl, ph) => {
      let ka = Math.ceil(pl / step - EPS), kb = Math.floor(ph / step + EPS);
      if (ka > kb) ka = kb = Math.round((pl + ph) / 2 / step); // Spanne kleiner als eine Zeile
      for (let k = ka; k <= kb; k++) lets[k - kMin0].push(ord);
    };
    const ibN = Math.max(0, Math.round(P.ib));
    let ibHi = -Infinity, ibLo = Infinity;
    let cur = 0, ph = -Infinity, pl = Infinity;
    for (let i = a; i <= b; i++) {
      const o = ords[i - a], bar = bars[i];
      if (o !== cur) { flush(cur, pl, ph); cur = o; ph = -Infinity; pl = Infinity; }
      if (bar.high > ph) ph = bar.high;
      if (bar.low < pl) pl = bar.low;
      if (o < ibN) { if (bar.high > ibHi) ibHi = bar.high; if (bar.low < ibLo) ibLo = bar.low; }
    }
    flush(cur, pl, ph);
    // leere Zeilen an den Rändern weg
    let s = 0, e = lets.length - 1;
    while (s < e && !lets[s].length) s++;
    while (e > s && !lets[e].length) e--;
    const rows = lets.slice(s, e + 1), kMin = kMin0 + s, kMax = kMin0 + e;
    const cnt = (k) => rows[k - kMin].length;

    // POC: meiste TPOs, bei Gleichstand am nächsten zur Mitte
    const mid = (kMin + kMax) / 2;
    let poc = kMin, total = 0;
    for (let k = kMin; k <= kMax; k++) {
      total += cnt(k);
      if (cnt(k) > cnt(poc) || (cnt(k) === cnt(poc) && Math.abs(k - mid) < Math.abs(poc - mid))) poc = k;
    }
    // Value Area: vom POC aus je zwei Zeilen oben/unten vergleichen, die größere Seite kommt dazu
    const target = total * Math.min(100, Math.max(1, P.va)) / 100;
    let acc = cnt(poc), vah = poc, val = poc;
    while (acc < target) {
      const up = vah + 1, dn = val - 1;
      const su = up <= kMax ? cnt(up) + (up + 1 <= kMax ? cnt(up + 1) : 0) : -1;
      const sd = dn >= kMin ? cnt(dn) + (dn - 1 >= kMin ? cnt(dn - 1) : 0) : -1;
      if (su < 0 && sd < 0) break;
      if (su >= sd) {
        acc += cnt(up); vah = up;
        if (acc < target && up + 1 <= kMax) { acc += cnt(up + 1); vah = up + 1; }
      } else {
        acc += cnt(dn); val = dn;
        if (acc < target && dn - 1 >= kMin) { acc += cnt(dn - 1); val = dn - 1; }
      }
    }
    // Single Prints: mindestens zwei Zeilen am Stück mit nur einem TPO (erst ab drei Abschnitten sinnvoll)
    const periods = ords[ords.length - 1] + 1;
    const singles = [];
    if (periods >= 3) {
      for (let k = kMin; k <= kMax; k++) {
        if (cnt(k) !== 1) continue;
        let j = k;
        while (j + 1 <= kMax && cnt(j + 1) === 1) j++;
        if (j > k) singles.push([k, j]);
        k = j;
      }
    }
    return {
      i0: a, i1: b, kMin, rows, poc, vah, val, periods, singles,
      ibHi: ibN && ibHi > -Infinity ? ibHi : null, ibLo: ibN && ibLo < Infinity ? ibLo : null,
      open: bars[a].open, close: bars[b].close, touch: null, scanned: b,
    };
  }

  /** Unberührte POCs: ab dem Ende der Sitzung nach der ersten Kerze suchen, die den POC erreicht (nur neue Kerzen). */
  #naked(bars, from) {
    const n = bars.length;
    for (let j = 0; j < this.profiles.length - 1; j++) {
      const p = this.profiles[j];
      if (p.touch != null && p.touch >= 0) continue;
      const price = p.poc * this.step;
      let i = p.touch == null ? p.i1 + 1 : Math.max(p.i1 + 1, Math.min(p.scanned + 1, from));
      p.touch = -1;
      for (; i < n; i++) if (bars[i].low <= price && bars[i].high >= price) { p.touch = i; break; }
      p.scanned = n - 1;
    }
  }

  /** Profil unter dem Fadenkreuz (Zeit) oder das letzte. */
  profileAt(time) {
    const ps = this.profiles, bars = this.bars;
    if (!ps.length || !bars?.length) return null;
    if (time == null) return ps.at(-1);
    for (let j = ps.length - 1; j >= 0; j--) {
      const p = ps[j];
      if (bars[p.i0] && bars[p.i0].time <= time) return bars[p.i1] && time <= bars[p.i1].time ? p : null;
    }
    return null;
  }

  // ---------------------------------------------------------------- Zeichnen
  /**
   * Lage eines Profils auf dem Bildschirm. Liegt der Beginn der Sitzung links außerhalb, wandert das Profil
   * innerhalb seiner Sitzung mit an den linken Rand (so bleibt die laufende Sitzung beim Hineinzoomen sichtbar).
   */
  #layout(p, X, Y, sp, W, H) {
    const step = this.step, P = this.ind.params;
    const xa = X(p.i0), xb = X(p.i1);
    if (xa == null || xb == null) return null;
    const x0 = xa - sp / 2, x1 = xb + sp / 2, sw = x1 - x0;
    if (sw < 3 || x1 < 0 || x0 > W) return null;
    const nRows = p.rows.length;
    const yA = Y((p.kMin - 0.5) * step), yB = Y((p.kMin + nRows - 0.5) * step);
    if (yA == null || yB == null || Math.max(yA, yB) < 0 || Math.min(yA, yB) > H) return null;
    const rowPx = Math.abs(yA - yB) / nRows;
    const gut = sw >= 40 ? GUTTER : 0;
    const perW = (sw - gut) / Math.max(1, p.periods);
    const cellW = Math.max(0.5, Math.min(perW, Math.max(rowPx, 4) * 1.15, 22));
    const letters = P.mode === 'letters' ? rowPx >= 5 && cellW >= 4 : P.mode === 'blocks' ? false : rowPx >= 9 && cellW >= 7;
    let maxLen = 0;
    for (const L of p.rows) if (L.length > maxLen) maxLen = L.length;
    const need = gut + maxLen * cellW + 10;
    const left = x0 < 0 ? Math.max(x0, Math.min(0, x1 - need)) : x0;
    return { x0, x1, left, xs: left + gut, gut, rowPx, cellW, letters };
  }

  #draw(ctx, size, body) {
    const v = this.view, s = v.series, P = this.ind.params;
    if (!s || !this.profiles.length || !this.step) return;
    const ts = v.chart.timeScale();
    const range = ts.getVisibleLogicalRange();
    if (!range) return;
    const sp = ts.options().barSpacing;
    const W = size.width, H = size.height, step = this.step;
    const Y = (price) => s.priceToCoordinate(price);
    const X = (i) => ts.logicalToCoordinate(i);
    const last = this.profiles.length - 1;
    ctx.save();
    if (!body && P.showPOC && P.nakedPOC) this.#drawNaked(ctx, X, Y, sp, W, range);
    for (let j = 0; j <= last; j++) {
      const p = this.profiles[j];
      if (p.i1 < range.from - 1 || p.i0 > range.to + 1) continue;
      const g = this.#layout(p, X, Y, sp, W, H);
      if (!g) continue;
      if (body) this.#drawRows(ctx, p, g, Y, H);
      else this.#drawMarks(ctx, p, g, Y);
    }
    ctx.restore();
  }

  /** Unberührte POCs früherer Sitzungen: gestrichelt bis zur Kerze, die sie erreicht (auch wenn das Profil links außerhalb liegt). */
  #drawNaked(ctx, X, Y, sp, W, range) {
    const P = this.ind.params, step = this.step;
    ctx.strokeStyle = P.colPOC;
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    for (let j = 0; j < this.profiles.length - 1; j++) {
      const p = this.profiles[j];
      if (p.touch == null || p.i1 > range.to + 1) continue;
      if (p.touch >= 0 && p.touch < range.from - 1) continue;
      const xa = X(p.i1), xb = p.touch >= 0 ? X(p.touch) : W;
      const y = Y(p.poc * step);
      if (xa == null || xb == null || y == null) continue;
      const x0 = Math.max(0, xa + sp / 2), x1 = Math.min(W, xb);
      if (x1 <= x0) continue;
      const yy = Math.round(y) + 0.5;
      ctx.moveTo(x0, yy);
      ctx.lineTo(x1, yy);
    }
    ctx.stroke();
    ctx.setLineDash([]);
  }

  /** TPOs einer Sitzung: Buchstaben in Zeitfolge je Zeile, sonst Blöcke (POC / Value Area / außerhalb eingefärbt). */
  #drawRows(ctx, p, g, Y, H) {
    const P = this.ind.params, step = this.step;
    const { xs, rowPx, cellW, letters } = g;
    if (letters) {
      const fs = Math.max(6, Math.min(rowPx * 0.92, cellW * 1.25, 15));
      ctx.font = `600 ${fs.toFixed(1)}px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.globalAlpha = 1;
    } else ctx.globalAlpha = Math.min(100, Math.max(5, P.opacity)) / 100;
    const h = Math.max(1, rowPx - (rowPx >= 4 ? 1 : 0));
    for (let r = 0; r < p.rows.length; r++) {
      const L = p.rows[r];
      if (!L.length) continue;
      const k = p.kMin + r, yc = Y(k * step);
      if (yc == null || yc < -rowPx || yc > H + rowPx) continue;
      ctx.fillStyle = k === p.poc ? P.colPOC : k >= p.val && k <= p.vah ? P.colVA : P.colOut;
      if (letters) {
        for (let c = 0; c < L.length; c++) ctx.fillText(LETTERS[L[c] % LETTERS.length], xs + (c + 0.5) * cellW, yc);
      } else if (cellW >= 4) {
        for (let c = 0; c < L.length; c++) ctx.fillRect(xs + c * cellW, yc - h / 2, cellW - 1, h);
      } else ctx.fillRect(xs, yc - h / 2, L.length * cellW, h);
    }
    ctx.globalAlpha = 1;
  }

  /** POC, Grenzen der Value Area, Initial Balance, Single Prints, Eröffnung und Schluss. */
  #drawMarks(ctx, p, g, Y) {
    const P = this.ind.params, step = this.step;
    const { x0, x1, left, xs, gut, cellW } = g;
    const hline = (y, col, dash) => {
      if (y == null) return;
      ctx.strokeStyle = col;
      ctx.setLineDash(dash);
      ctx.beginPath();
      ctx.moveTo(x0, Math.round(y) + 0.5);
      ctx.lineTo(x1, Math.round(y) + 0.5);
      ctx.stroke();
    };
    ctx.lineWidth = 1;
    if (P.showVA) {
      hline(Y((p.vah + 0.5) * step), P.colVA, [2, 2]);
      hline(Y((p.val - 0.5) * step), P.colVA, [2, 2]);
    }
    if (P.showPOC) hline(Y(p.poc * step), P.colPOC, []);
    ctx.setLineDash([]);
    if (!gut) return;
    // Initial Balance: senkrechter Balken ganz links
    if (P.showIB && p.ibHi != null) {
      const ya = Y(p.ibHi), yb = Y(p.ibLo);
      if (ya != null && yb != null) {
        ctx.fillStyle = P.colIB;
        ctx.fillRect(left + 1, Math.min(ya, yb), 2, Math.max(1, Math.abs(yb - ya)));
      }
    }
    // Single Prints: zweiter Balken daneben
    if (P.showSingle && p.singles.length) {
      ctx.fillStyle = P.colSingle;
      for (const [ka, kb] of p.singles) {
        const ya = Y((kb + 0.5) * step), yb = Y((ka - 0.5) * step);
        if (ya != null && yb != null) ctx.fillRect(left + 4, Math.min(ya, yb), 2, Math.max(1, Math.abs(yb - ya)));
      }
    }
    // Eröffnung: kurzer Strich links; Schluss: Dreieck hinter der Zeile des Schlusskurses
    if (P.showOC) {
      const yo = Y(p.open);
      if (yo != null) {
        ctx.fillStyle = P.colOpen;
        ctx.fillRect(left, Math.round(yo) - 1, gut, 2);
      }
      const yc = Y(p.close);
      const kc = Math.min(p.kMin + p.rows.length - 1, Math.max(p.kMin, Math.round(p.close / step)));
      if (yc != null) {
        const xe = xs + p.rows[kc - p.kMin].length * cellW + 2;
        ctx.fillStyle = P.colClose;
        ctx.beginPath();
        ctx.moveTo(xe, yc);
        ctx.lineTo(xe + 6, yc - 4);
        ctx.lineTo(xe + 6, yc + 4);
        ctx.closePath();
        ctx.fill();
      }
    }
  }
}

// ------------------------------------------------------------------ Definition (für indicators.js)
export const TPO_DEF = {
  name: 'Time Price Opportunity (TPO, Market Profile)', short: 'TPO', group: 'Marktprofil', overlay: true,
  params: [
    { key: 'session', label: 'Profil', def: 'auto', options: SESSIONS },
    { key: 'period', label: 'TPO-Länge (ein Buchstabe)', def: 'auto', options: PERIODS },
    { key: 'rows', label: 'Zeilen je Profil (ca.)', def: 30, min: 5, max: 300 },
    { key: 'va', label: 'Value Area (%)', def: 70, min: 10, max: 100 },
    { key: 'ib', label: 'Initial Balance (Abschnitte)', def: 2, min: 0, max: 20 },
    { key: 'count', label: 'Anzahl Profile (0 = alle)', def: 0, min: 0, max: 1000 },
    { key: 'mode', label: 'Darstellung', def: 'auto', options: MODES },
    { key: 'opacity', label: 'Deckkraft der Blöcke (%)', def: 50, min: 5, max: 100 },
    { key: 'front', label: 'Vor den Kerzen zeichnen', type: 'bool', def: false },
    { key: 'showPOC', label: 'Point of Control (POC)', type: 'bool', def: true },
    { key: 'nakedPOC', label: 'Unberührte POCs verlängern', type: 'bool', def: true },
    { key: 'showVA', label: 'Value Area', type: 'bool', def: true },
    { key: 'showIB', label: 'Initial Balance', type: 'bool', def: true },
    { key: 'showSingle', label: 'Single Prints', type: 'bool', def: true },
    { key: 'showOC', label: 'Eröffnung und Schluss markieren', type: 'bool', def: true },
    { key: 'colVA', label: 'Value Area', type: 'color', def: '#2962ff' },
    { key: 'colOut', label: 'Außerhalb der Value Area', type: 'color', def: '#787b86' },
    { key: 'colPOC', label: 'Point of Control (POC)', type: 'color', def: '#ff9800' },
    { key: 'colIB', label: 'Initial Balance', type: 'color', def: '#00bcd4' },
    { key: 'colSingle', label: 'Single Prints', type: 'color', def: '#e040fb' },
    { key: 'colOpen', label: 'Eröffnung', type: 'color', def: '#ffeb3b' },
    { key: 'colClose', label: 'Schluss', type: 'color', def: '#f23645' },
  ],
  lines: [],
  primitive: (view, ind) => new TpoLayer(view, ind),
  /** Legende: „TPO 30m · Tagesprofil“ */
  legendName(ind) {
    const r = ind.prim?.res || resolve(ind.params, ind.prim?.view.tf);
    const per = r.per === 'D' ? tfLabel('D') : r.per === 'W' ? '1W' : tfLabel(r.per);
    return `TPO ${per} · ${t(PROFILE_NAME[r.sess])}`;
  },
  /** Legende: POC, VAH, VAL des Profils unter dem Fadenkreuz (sonst des letzten). */
  legend(ind, time) {
    const prim = ind.prim, p = prim?.profileAt(time);
    if (!p) return [];
    const P = ind.params, s = prim.step;
    return [{ l: 'POC', v: p.poc * s, c: P.colPOC }, { l: 'VAH', v: p.vah * s, c: P.colVA }, { l: 'VAL', v: p.val * s, c: P.colVA }];
  },
};
