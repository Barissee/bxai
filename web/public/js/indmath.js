// Rechenfunktionen der Indikatoren (ohne Chart und Browser, damit sie sich einzeln prüfen lassen).

export function sma(v, n) {
  const out = new Array(v.length).fill(null);
  let sum = 0, cnt = 0;
  for (let i = 0; i < v.length; i++) {
    if (v[i] != null) { sum += v[i]; cnt++; }
    if (i >= n && v[i - n] != null) { sum -= v[i - n]; cnt--; }
    if (i >= n - 1 && cnt === n) out[i] = sum / n;
  }
  return out;
}

export function ema(v, n) {
  const out = new Array(v.length).fill(null);
  const k = 2 / (n + 1);
  let prev = null, seed = 0, cnt = 0;
  for (let i = 0; i < v.length; i++) {
    if (v[i] == null) continue;
    if (prev == null) {
      seed += v[i];
      if (++cnt === n) { prev = seed / n; out[i] = prev; }
    } else {
      prev = v[i] * k + prev * (1 - k);
      out[i] = prev;
    }
  }
  return out;
}

export function wma(v, n) {
  const out = new Array(v.length).fill(null);
  const den = (n * (n + 1)) / 2;
  for (let i = n - 1; i < v.length; i++) {
    let s = 0;
    for (let j = 0; j < n; j++) s += v[i - j] * (n - j);
    out[i] = s / den;
  }
  return out;
}

/** Wilder-Glättung (RMA). */
export function rma(v, n) {
  const out = new Array(v.length).fill(null);
  let prev = null, seed = 0, cnt = 0;
  for (let i = 0; i < v.length; i++) {
    if (v[i] == null) continue;
    if (prev == null) {
      seed += v[i];
      if (++cnt === n) { prev = seed / n; out[i] = prev; }
    } else {
      prev = (prev * (n - 1) + v[i]) / n;
      out[i] = prev;
    }
  }
  return out;
}

export function stdev(v, n, mean) {
  const out = new Array(v.length).fill(null);
  for (let i = n - 1; i < v.length; i++) {
    if (mean[i] == null) continue;
    let s = 0;
    for (let j = 0; j < n; j++) s += (v[i - j] - mean[i]) ** 2;
    out[i] = Math.sqrt(s / n);
  }
  return out;
}

export function rsi(close, n) {
  const gain = [null], loss = [null];
  for (let i = 1; i < close.length; i++) {
    const d = close[i] - close[i - 1];
    gain.push(Math.max(d, 0));
    loss.push(Math.max(-d, 0));
  }
  const g = rma(gain, n), l = rma(loss, n);
  return g.map((x, i) => (x == null || l[i] == null ? null : l[i] === 0 ? 100 : 100 - 100 / (1 + x / l[i])));
}

export function trueRange(bars) {
  return bars.map((b, i) => (i === 0 ? b.high - b.low : Math.max(b.high - b.low, Math.abs(b.high - bars[i - 1].close), Math.abs(b.low - bars[i - 1].close))));
}

export function highest(v, n, i) { let m = -Infinity; for (let j = Math.max(0, i - n + 1); j <= i; j++) m = Math.max(m, v[j]); return m; }
export function lowest(v, n, i) { let m = Infinity; for (let j = Math.max(0, i - n + 1); j <= i; j++) m = Math.min(m, v[j]); return m; }

/** Höchster Wert der letzten n Werte je Stelle (null zählt nicht mit); gleitend, ein Durchgang. */
export function rollingMax(v, n) {
  const out = new Array(v.length).fill(null), q = [];
  let a = 0;
  for (let i = 0; i < v.length; i++) {
    if (v[i] != null) {
      while (q.length > a && v[q.at(-1)] <= v[i]) q.pop();
      q.push(i);
    }
    while (q.length > a && q[a] <= i - n) a++;
    if (i >= n - 1 && q.length > a) out[i] = v[q[a]];
  }
  return out;
}

/** Endwert der Regressionsgeraden über die letzten n Werte (wie linreg(x, n, 0) in Pine). */
export function linreg(v, n) {
  const out = new Array(v.length).fill(null);
  if (n < 2) return v.slice();
  const sx = (n * (n - 1)) / 2, sxx = ((n - 1) * n * (2 * n - 1)) / 6, den = n * sxx - sx * sx;
  for (let i = n - 1; i < v.length; i++) {
    let sy = 0, sxy = 0, ok = true;
    for (let j = 0; j < n; j++) {
      const y = v[i - n + 1 + j];
      if (y == null) { ok = false; break; }
      sy += y;
      sxy += j * y;
    }
    if (!ok) continue;
    const slope = (n * sxy - sx * sy) / den;
    out[i] = (sy - slope * sx) / n + slope * (n - 1);
  }
  return out;
}

// ------------------------------------------------------------------ Squeeze in 3 Stufen
/**
 * Bollinger-Bänder innerhalb der Keltner-Kanäle = der Markt ist zusammengedrückt. Drei Kanalbreiten ergeben drei
 * Stufen. Beide haben denselben Mittelwert, „innerhalb“ heißt also: bbMult·Std.-Abw. < Faktor·durchschnittliche Spanne.
 * mom:   Schwung = Regressionswert des Abstands zur Mitte aus Hoch/Tief-Mitte und Durchschnitt
 * level: 0 = kein Squeeze, 1 = leicht, 2 = mittel, 3 = stark (null = zu wenig Kerzen)
 */
export function squeeze(bars, { length = 20, bbMult = 2, kcHigh = 1, kcMid = 1.5, kcLow = 2 } = {}) {
  const n = Math.max(2, Math.round(length));
  const C = bars.map((b) => b.close), H = bars.map((b) => b.high), L = bars.map((b) => b.low);
  const mean = sma(C, n), sd = stdev(C, n, mean), rng = sma(trueRange(bars), n);
  const level = C.map((_, i) => {
    if (sd[i] == null || rng[i] == null) return null;
    const bb = bbMult * sd[i];
    return bb < kcHigh * rng[i] ? 3 : bb < kcMid * rng[i] ? 2 : bb < kcLow * rng[i] ? 1 : 0;
  });
  const dist = C.map((c, i) => (mean[i] == null ? null : c - ((highest(H, n, i) + lowest(L, n, i)) / 2 + mean[i]) / 2));
  return { mom: linreg(dist, n), level };
}

// ------------------------------------------------------------------ 9-13-Zählung
/**
 * Trend-Erschöpfung nach den bekannten 9-13-Zählregeln. dir -1 = Zählung nach unten (möglicher Boden, steht unter
 * den Kerzen), dir +1 = nach oben (mögliches Hoch, über den Kerzen). Für dir -1, für +1 alles gespiegelt:
 *  - Setup: 9 Schlusskurse in Folge unter dem Schluss von 4 Kerzen vorher; davor muss es umgekehrt gewesen sein.
 *    „Perfekt“, wenn das Tief der 8. oder 9. Kerze (oder einer späteren) die Tiefs der 6. und 7. erreicht.
 *  - Linie: höchstes Hoch des fertigen Setups = Widerstand; gilt, bis eine Kerze dahinter schließt.
 *  - Countdown ab der 9: Kerzen mit Schluss auf oder unter dem Tief von 2 Kerzen vorher, nicht unbedingt in Folge,
 *    bis 13. Die 13. zählt nur, wenn ihr Tief den Schluss der 8. erreicht (sonst „+“ und weiter warten).
 *    Streng (combo): Zählung schon ab der 1. Setup-Kerze, dazu Tief unter Vortief, Schluss unter Vortagesschluss
 *    und unter dem Schluss der letzten gezählten Kerze.
 *  - Abbruch: Setup in Gegenrichtung oder Kurs komplett jenseits der Linie. Neustart (recycle): neues Setup derselben
 *    Richtung mit mindestens gleicher und höchstens 1,618-facher Spanne, oder das Setup läuft bis 18 durch.
 *
 * Die laufende Kerze ändert sich ständig: gespeichert wird der Stand davor, gerechnet nur ab dort (update).
 */
export class Count913 {
  constructor({ mode = 'classic', recycle = true } = {}) {
    this.combo = mode === 'combo';
    this.recycle = recycle;
    this.reset();
  }

  reset() {
    this.runs = []; // abgeschlossene Setup-Läufe { d, i0, len }
    this.cds = []; // beendete Countdowns { d, marks: [{ i, n, plus }], end: 'done' | 'cancel' | 'restart' }
    this.perf = []; // perfekte 9er { i, d }
    this.S = { i: 0, run: null, cd: null, pend: null, open: [null, null] };
    this.snap = null;
  }

  /** Alles neu. */
  setData(bars) {
    this.reset();
    this.#to(bars, bars.length - 1);
    this.#save();
    this.#to(bars, bars.length);
  }

  /** Die letzten `count` Kerzen haben sich geändert. */
  update(bars, count) {
    if (!this.snap || this.snap.S.i > bars.length - count) return this.setData(bars);
    this.#restore();
    this.#to(bars, bars.length - 1);
    this.#save();
    this.#to(bars, bars.length);
  }

  #save() {
    this.snap = { S: structuredClone(this.S), n: [this.runs.length, this.cds.length, this.perf.length] };
  }
  #restore() {
    const { S, n } = this.snap;
    this.S = structuredClone(S);
    [this.runs, this.cds, this.perf].forEach((a, k) => { a.length = Math.min(a.length, n[k]); });
  }
  #to(bars, end) { while (this.S.i < end) this.#step(bars, this.S.i++); }

  #endCd(how) {
    const cd = this.S.cd;
    if (cd?.marks.length) this.cds.push({ d: cd.d, marks: cd.marks, end: how });
    this.S.cd = null;
  }

  #step(bars, i) {
    const S = this.S;
    if (i < 4) return;
    const b = bars[i], c = b.close;
    // Richtung dieser Kerze gegen den Schluss von 4 Kerzen vorher
    const cmp = Math.sign(c - bars[i - 4].close);
    if (S.run && cmp === S.run.d) S.run.len++;
    else {
      const prev = i >= 5 ? Math.sign(bars[i - 1].close - bars[i - 5].close) : 0;
      if (S.run) { this.runs.push(S.run); S.run = null; }
      if (cmp && prev === -cmp) S.run = { d: cmp, i0: i, len: 1 };
    }

    // Linien: ein Schluss dahinter beendet sie
    for (const k of [0, 1]) {
      const l = S.open[k];
      if (l && (l.d < 0 ? c > l.price : c < l.price)) S.open[k] = null;
    }

    // laufender Countdown: Abbruch, wenn die Kerze ganz jenseits der Linie liegt
    const pc = bars[i - 1].close;
    if (S.cd && (S.cd.d < 0 ? Math.min(b.low, pc) > S.cd.line : Math.max(b.high, pc) < S.cd.line)) this.#endCd('cancel');

    let fresh = false;
    if (S.run && (S.run.len === 9 || (S.run.len === 18 && this.recycle))) fresh = this.#setupDone(bars, i);
    if (S.cd && !fresh) this.#count(bars, i);
    if (S.pend) this.#perfect(bars, i);
  }

  /** Setup fertig (9) bzw. bis 18 weitergelaufen. Liefert true, wenn der neue Countdown diese Kerze schon gezählt hat. */
  #setupDone(bars, i) {
    const S = this.S, d = S.run.d;
    let hi = -Infinity, lo = Infinity;
    for (let j = i - 8; j <= i; j++) {
      const pc = j > 0 ? bars[j - 1].close : bars[j].close;
      hi = Math.max(hi, bars[j].high, pc);
      lo = Math.min(lo, bars[j].low, pc);
    }
    const line = d < 0 ? hi : lo, range = hi - lo, k = d < 0 ? 0 : 1;
    if (S.run.len === 9) {
      S.open[k] = { d, price: line, i0: i - 8 };
      const [a6, a7] = [bars[i - 3], bars[i - 2]];
      S.pend = { d, lim: d < 0 ? Math.min(a6.low, a7.low) : Math.max(a6.high, a7.high), from: i };
    }
    if (S.cd && S.cd.d === d) {
      const again = this.recycle && (S.run.len === 18 || (range >= S.cd.range && range <= 1.618 * S.cd.range));
      if (!again) return false; // alter Countdown läuft weiter
      this.#endCd('restart');
    } else if (S.cd) this.#endCd('cancel');
    S.cd = { d, line, range, marks: [], c8: null, last: null };
    for (let j = this.combo ? Math.max(2, i - 8) : i; j <= i && S.cd; j++) this.#count(bars, j);
    return true;
  }

  #count(bars, i) {
    const cd = this.S.cd, d = cd.d, b = bars[i], b1 = bars[i - 1], b2 = bars[i - 2];
    const dn = d < 0;
    if (!(dn ? b.close <= b2.low : b.close >= b2.high)) return;
    const n = cd.marks.reduce((m, x) => (x.plus ? m : m + 1), 0) + 1;
    if (this.combo) {
      if (!(dn ? b.low <= b1.low && b.close < b1.close : b.high >= b1.high && b.close > b1.close)) return;
      if (cd.last != null && !(dn ? b.close < cd.last : b.close > cd.last)) return;
    } else if (n === 13 && !(dn ? b.low <= cd.c8 : b.high >= cd.c8)) {
      cd.marks.push({ i, n, plus: true });
      return;
    }
    cd.marks.push({ i, n });
    cd.last = b.close;
    if (n === 8) cd.c8 = b.close;
    if (n === 13) this.#endCd('done');
  }

  /** Perfektes Setup: gilt auch, wenn die nötige Marke erst später erreicht wird (bis zum nächsten Setup). */
  #perfect(bars, i) {
    const S = this.S, p = S.pend;
    const reach = (b) => (p.d < 0 ? b.low <= p.lim : b.high >= p.lim);
    if (reach(bars[i]) || (i === p.from && reach(bars[i - 1]))) {
      this.perf.push({ i, d: p.d });
      S.pend = null;
    }
  }
}
