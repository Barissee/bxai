// Prognose-, Volumen- und Mess-Werkzeuge:
// Positionsprognose, Kerzenmuster, Geisterkurs, Sektor, verankerter VWAP,
// Volumenprofil (fester Bereich / verankert), Preisbereich, Zeitbereich.
// Formen wie in fibtools.js (Strecken, Linienzüge, Flächen, Rechtecke, Texte, Infoboxen).
import { fmtNum } from './util.js';
import { t as tr } from './i18n.js';
import { opt } from './drawing-settings.js';

/** Volumen kurz: 1,2 Tsd. / 3,4 Mio. */
const fmtVol = (v) => {
  const a = Math.abs(v);
  if (a >= 1e9) return fmtNum(v / 1e9, 2) + ' Mrd.';
  if (a >= 1e6) return fmtNum(v / 1e6, 2) + ' Mio.';
  if (a >= 1e3) return fmtNum(v / 1e3, 1) + ' Tsd.';
  return fmtNum(v, 0);
};

const ICON = (d, extra = '') => `<svg viewBox="0 0 28 28" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${d}${extra}</svg>`;
const DOT = (x, y) => `<circle cx="${x}" cy="${y}" r="2" fill="currentColor"/>`;

export const FORECAST_TOOLS = {
  posforecast: { n: 2, label: tr('Positionsprognose'), icon: ICON('<path d="M5 20L22 8M22 8h-5M22 8v5"/><path d="M5 23h18" stroke-dasharray="2 2"/>', DOT(5, 20)) },
  barspattern: { n: 2, label: tr('Kerzenmuster'), icon: ICON('<path d="M6 6v16M12 9v12M18 5v14M24 8v12"/><rect x="4.5" y="10" width="3" height="7"/><rect x="10.5" y="12" width="3" height="6"/><rect x="16.5" y="8" width="3" height="7"/><rect x="22.5" y="11" width="3" height="5"/>') },
  ghostfeed: { n: 4, label: tr('Geisterkurs'), icon: ICON('<path d="M4 20l6-6 5 4 9-10" stroke-dasharray="2 2"/><rect x="9" y="11" width="2" height="5"/><rect x="14" y="15" width="2" height="5"/><rect x="20" y="9" width="2" height="5"/>') },
  sector: { n: 3, label: tr('Sektor'), icon: ICON('<path d="M5 23V6a17 17 0 0117 17z"/>', DOT(5, 23)) },
  avwap: { n: 1, label: tr('Verankerter VWAP'), icon: ICON('<path d="M4 18c4-1 6-8 10-8s6 5 10 3"/><path d="M8 4v20" stroke-dasharray="2 2"/>', DOT(8, 18)) },
  vprofile: { n: 2, label: tr('Volumenprofil (fester Bereich)'), icon: ICON('<path d="M5 4v20M23 4v20"/><path d="M5 7h7M5 11h11M5 15h14M5 19h8M5 22h5"/>') },
  avprofile: { n: 1, label: tr('Verankertes Volumenprofil'), icon: ICON('<path d="M5 4v20"/><path d="M5 7h6M5 11h12M5 15h16M5 19h9M5 22h4"/>', DOT(5, 4)) },
  pricerange: { n: 2, label: tr('Preisbereich'), icon: ICON('<path d="M5 5h18M5 23h18M14 6v16M10 10l4-4 4 4"/>') },
  daterange: { n: 2, label: tr('Zeitbereich'), icon: ICON('<path d="M5 5v18M23 5v18M6 14h16M18 10l4 4-4 4"/>') },
};

function durationText(sec) {
  const d = Math.floor(sec / 86400), h = Math.floor((sec % 86400) / 3600), m = Math.floor((sec % 3600) / 60);
  if (d) return `${d} ${tr('T')} ${h ? h + ' h' : ''}`.trim();
  if (h) return `${h} h ${m ? m + ' min' : ''}`.trim();
  return `${m} min`;
}
const signed = (v, digits) => (v >= 0 ? '+' : '') + fmtNum(v, digits);
const fmtBig = (v) => (v >= 1e9 ? fmtNum(v / 1e9, 2) + ' B' : v >= 1e6 ? fmtNum(v / 1e6, 2) + ' M' : v >= 1e3 ? fmtNum(v / 1e3, 1) + ' K' : fmtNum(v, 0));

/**
 * Zeitbereich zweier Punkte wie bei TradingView unabhängig von der Zeiteinheit: Jeder Punkt merkt sich
 * die Kerzenlänge, auf der er gesetzt wurde (span). Der spätere Punkt zählt bis zum Ende seiner Kerze –
 * ein 4h-Bereich bleibt auf 15m also volle 4h lang, statt beim Beginn der letzten 4h-Kerze aufzuhören.
 */
export function timeSpan(p, q) {
  const [a, b] = p.time <= q.time ? [p, q] : [q, p];
  return [a.time, b.time + Math.max(0, (b.span || 0) - 1)];
}
/** Kerzenindizes zu einem Zeitbereich: von der Kerze, die t0 enthält, bis zur letzten Kerze, die vor t1 beginnt. */
function barSpan(bars, t0, t1) {
  let i0 = barIndex(bars, t0);
  // Startpunkt aus einer kleineren Zeiteinheit liegt mitten in einer größeren Kerze: diese mitzählen
  if (i0 > 0 && (i0 >= bars.length || bars[i0].time > t0)) {
    const prev = bars[i0 - 1], len = i0 < bars.length ? bars[i0].time - prev.time : Infinity;
    if (t0 < prev.time + len) i0--;
  }
  let i1 = t1 === Infinity ? bars.length - 1 : barIndex(bars, t1);
  if (i1 >= bars.length || (bars[i1] && bars[i1].time > t1)) i1--;
  return [i0, i1];
}

/** Kerzenbereich eines Volumenprofils: { i0, i1, hiP, loP } oder null. */
function profileRange(d, bars) {
  const [t0, t1] = d.type === 'vprofile' ? timeSpan(d.points[0], d.points[1]) : [d.points[0].time, Infinity];
  const [i0, i1] = barSpan(bars, t0, t1);
  if (i1 < i0) return null;
  let hiP = -Infinity, loP = Infinity;
  for (let k = i0; k <= i1; k++) { hiP = Math.max(hiP, bars[k].high); loP = Math.min(loP, bars[k].low); }
  return { i0, i1, hiP, loP };
}

/**
 * Volumenprofil berechnen: { i0, i1, hiP, loP, step, base, ROWS, vUp, vDn, tot, poc, vaLo, vaHi, dev } oder null.
 * dev: entwickelnder POC / Value Area je Kerze [{ k, poc, lo, hi }] (Zeilen, nicht Pixel).
 * Je Zeichnung gemerkt und nur bei neuen Kerzen oder Einstellungen neu gerechnet – nicht bei jedem Bild:
 * in kleinen Zeiteinheiten liegen Zehntausende Kerzen im Bereich. Ändert sich nur die letzte (laufende)
 * Kerze, wird nur sie neu eingerechnet.
 */
const profileCache = new WeakMap(); // Zeichnung -> { key, bars, last, pre, res }
function profileCalc(d, view) {
  const bars = view.bars;
  const isAV = d.type === 'avprofile';
  const [t0, t1] = isAV ? [d.points[0].time, Infinity] : timeSpan(d.points[0], d.points[1]);
  const [i0, i1] = barSpan(bars, t0, t1);
  if (i1 < i0) return null;
  const size = Math.max(1, Math.round(Number(opt(d, 'rowSize')) || 24));
  const vaPct = Math.min(100, Math.max(1, Number(opt(d, 'valueArea')) || 70)) / 100;
  const withDev = !!(opt(d, 'showDevPoc') || (!isAV && opt(d, 'showDevVA')));
  const lb = bars[i1];
  const key = [d.type, i0, i1, bars[i0].time, lb.time, size, vaPct, withDev, view.precision].join('|');
  const last = [lb.open, lb.high, lb.low, lb.close, lb.volume].join('|');
  const hit = profileCache.get(d);
  const same = hit && hit.key === key && hit.bars === bars;
  if (same && hit.last === last) return hit.res;

  // Zeilen immer als „Preisschritte je Zeile“: Zeilenhöhe = Größe × kleinster Preisschritt (Tick).
  // Höchstens 1000 Zeilen – sonst die Zeilenhöhe auf ein Vielfaches des Ticks vergrößern.
  let pre = same ? hit.pre : null;
  if (pre && (lb.high > pre.hiP || lb.low < pre.loP)) pre = null; // neue Spanne: andere Zeilen
  if (!pre) {
    const { hiP, loP } = profileRange(d, bars);
    const tick = Math.pow(10, -view.precision);
    let step = size * tick;
    if ((hiP - loP) / step > 1000) step = Math.ceil((hiP - loP) / (1000 * tick)) * tick;
    const base = Math.floor(loP / step + 1e-9) * step; // Zeilen am Tick-Raster ausrichten
    const ROWS = Math.min(1001, Math.max(1, Math.floor((hiP - base) / step + 1e-9) + 1));
    pre = { hiP, loP, step, base, ROWS, vUp: null, vDn: null, dev: [] };
  }
  const { hiP, loP, step, base, ROWS } = pre;
  const fresh = !pre.vUp;
  let vUp = fresh ? new Array(ROWS).fill(0) : pre.vUp.slice(), vDn = fresh ? new Array(ROWS).fill(0) : pre.vDn.slice();
  const addBar = (k) => {
    const v = k.volume > 0 ? k.volume : 1;
    const r0 = Math.max(0, Math.min(ROWS - 1, Math.floor((k.low - base) / step + 1e-9))), r1 = Math.max(0, Math.min(ROWS - 1, Math.floor((k.high - base) / step + 1e-9)));
    const share = v / (r1 - r0 + 1);
    const to = k.close >= k.open ? vUp : vDn;
    for (let q = r0; q <= r1; q++) to[q] += share;
  };
  // POC und Value Area (x % des Volumens um den POC) eines Profils
  const pocVa = () => {
    let poc = 0, sum = 0, top = -1;
    for (let q = 0; q < ROWS; q++) {
      const v = vUp[q] + vDn[q];
      sum += v;
      if (v > top) { top = v; poc = q; }
    }
    let lo = poc, hi = poc, acc = top;
    while (acc < sum * vaPct && (lo > 0 || hi < ROWS - 1)) {
      const dn = lo > 0 ? vUp[lo - 1] + vDn[lo - 1] : -1, up = hi < ROWS - 1 ? vUp[hi + 1] + vDn[hi + 1] : -1;
      if (up >= dn) { hi++; acc += up; } else { lo--; acc += dn; }
    }
    return { poc, lo, hi };
  };
  if (fresh) {
    // entwickelnde Werte: Profil Kerze für Kerze aufbauen (bei sehr vielen Kerzen in Schritten)
    const stride = withDev ? Math.max(1, Math.ceil(((i1 - i0 + 1) * ROWS) / 2e6)) : 0;
    for (let k = i0; k < i1; k++) {
      addBar(bars[k]);
      if (stride && (k - i0) % stride === 0) pre.dev.push({ k, ...pocVa() });
    }
    pre.vUp = vUp;
    pre.vDn = vDn;
    vUp = vUp.slice();
    vDn = vDn.slice();
  }
  addBar(lb);
  const { poc, lo: vaLo, hi: vaHi } = pocVa();
  const res = {
    i0, i1, hiP, loP, step, base, ROWS, vUp, vDn, tot: vUp.map((u, q) => u + vDn[q]), poc, vaLo, vaHi,
    dev: withDev ? [...pre.dev, { k: i1, poc, lo: vaLo, hi: vaHi }] : [],
  };
  profileCache.set(d, { key, bars, last, pre, res });
  return res;
}

/**
 * Griffe der Volumenprofile an den Ecken des Profils (Index = Punkt-Index, damit Ziehen den richtigen Punkt bewegt):
 * der frühere Punkt immer oben links, der spätere immer unten rechts. Verankert: ein Griff oben links am Anker.
 * Liefert null für andere Werkzeuge.
 */
export function profileHandles(d, view) {
  if (d.type !== 'vprofile' && d.type !== 'avprofile') return null;
  const pr = profileCalc(d, view);
  if (!pr) return null;
  const Y = (p) => view.series.priceToCoordinate(p);
  const xs = view.logicalToX(view.timeToLogical(view.bars[pr.i0].time) - 0.5);
  const xe = view.logicalToX(view.timeToLogical(view.bars[pr.i1].time) + 0.5);
  const yT = Y(pr.hiP), yB = Y(pr.loP);
  if (xs == null || xe == null || yT == null || yB == null) return null;
  const tl = { x: xs, y: yT }, br = { x: xe, y: yB };
  if (d.type === 'avprofile') return [tl];
  return d.points[0].time <= d.points[1].time ? [tl, br] : [br, tl];
}

/** Index der ersten Kerze mit time >= t (binäre Suche). */
function barIndex(bars, t) {
  let lo = 0, hi = bars.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (bars[mid].time < t) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Pfeilspitze bei q (Richtung p→q) als zwei Strecken. */
function arrowHead(p, q, col, out, size = 8) {
  const ang = Math.atan2(q.y - p.y, q.x - p.x);
  for (const s of [-0.45, 0.45]) out.push({ k: 'seg', p: q, q: { x: q.x - size * Math.cos(ang + s), y: q.y - size * Math.sin(ang + s) }, col, w: 1.5 });
}

/**
 * Beim Anlegen: Kerzenmuster kopiert die markierten Kerzen und setzt die Kopie hinter die letzte Kerze
 * (als würde sich das Muster ab jetzt wiederholen). Die Kopie lässt sich danach frei verschieben.
 */
export function initForecast(d, view) {
  if (d.type !== 'barspattern' || d.draft || d.bars) return;
  const bars = view.bars;
  let [t0, t1] = [d.points[0].time, d.points[1].time];
  if (t0 > t1) [t0, t1] = [t1, t0];
  const i0 = barIndex(bars, t0), i1 = Math.min(bars.length - 1, barIndex(bars, t1));
  if (i1 < i0) return;
  const src = bars.slice(i0, i1 + 1);
  const base = src[0].open;
  d.bars = src.map((b) => [b.open - base, b.high - base, b.low - base, b.close - base]);
  // Kopie beginnt hinter der letzten echten Kerze auf Höhe des aktuellen Kurses (Muster wiederholt sich ab jetzt)
  const last = bars.at(-1);
  const lEnd = view.timeToLogical(last.time);
  const start = { time: view.logicalToTime(lEnd + 1), price: last.close };
  d.points = [start, { time: view.logicalToTime(lEnd + src.length), price: last.close + (src.at(-1).close - base) }];
}

/** Formen in Pixeln. env: { view, r, xy, d, digits } */
export function forecastShapes(env) {
  const { view, r, xy, d, digits } = env;
  const [a, b, c] = xy;
  const th = view.theme;
  const up = th.up || '#089981', down = th.down || '#f23645';
  const out = [];
  const seg = (p, q, col = d.color, o = {}) => out.push({ k: 'seg', p, q, col, w: 1, ...o });
  const fill = (pts, col = d.color, alpha = 0.1) => out.push({ k: 'fill', pts, col, alpha });
  const rect = (x, y, w, h, col, alpha = 0.15, stroke, solid = false) => out.push({ k: 'rect', x, y, w, h, col, alpha, stroke, solid });
  // size: Schriftgröße in px (ohne Angabe 11 px)
  const text = (x, y, s, col = d.color, align = 'left', base = 'bottom', size) => out.push({ k: 'text', x, y, s, col, align, base, size });
  const box = (x, y, lines, col = d.color, align = 'left') => out.push({ k: 'box', x, y, lines, col, align });
  const bars = view.bars;
  const X = (l) => view.logicalToX(l);
  const Y = (p) => view.series.priceToCoordinate(p);
  // Kerzen zeichnen: [{ l (logisch), o, h, lo, c }]
  const candles = (list, alpha = 0.55, mode = 'candles') => {
    const w = Math.max(1, Math.abs((X(1) ?? 0) - (X(0) ?? 0)) * 0.6);
    if (mode === 'line') {
      const pts = list.map((k) => ({ x: X(k.l), y: Y(k.c) })).filter((p) => p.x != null && p.y != null);
      out.push({ k: 'poly', pts, col: d.color, w: d.width || 2, alpha: Math.min(1, alpha * 1.6) });
      return;
    }
    for (const k of list) {
      const x = X(k.l);
      const yo = Y(k.o), yc = Y(k.c), yh = Y(k.h), yl = Y(k.lo);
      if (x == null || yo == null || yc == null || yh == null || yl == null) continue;
      const col = k.c >= k.o ? up : down;
      seg({ x, y: yh }, { x, y: yl }, col, { alpha });
      if (mode === 'bars') {
        seg({ x: x - w / 2, y: yo }, { x, y: yo }, col, { alpha });
        seg({ x, y: yc }, { x: x + w / 2, y: yc }, col, { alpha });
      } else rect(x - w / 2, Math.min(yo, yc), w, Math.max(1, Math.abs(yc - yo)), col, alpha, undefined, true);
    }
  };

  switch (d.type) {
    case 'posforecast': {
      // Prognose von a (Einstieg) nach b (Ziel); danach wird geprüft, ob der Kurs das Ziel erreicht hat
      const [p0, p1] = d.points;
      const diff = p1.price - p0.price;
      const upMove = diff >= 0;
      let status = tr('offen'), col = d.color;
      if (!d.draft) {
        const i0 = barIndex(bars, p0.time);
        let hit = null;
        for (let i = i0 + 1; i < bars.length && bars[i].time <= p1.time; i++) {
          if (upMove ? bars[i].high >= p1.price : bars[i].low <= p1.price) { hit = bars[i].time; break; }
        }
        if (hit) { status = tr('Ziel erreicht'); col = up; }
        else if (bars.length && bars.at(-1).time > p1.time) { status = tr('verfehlt'); col = down; }
      }
      fill([a, b, { x: b.x, y: a.y }], col, 0.08);
      seg({ x: a.x, y: a.y }, { x: b.x, y: a.y }, col, { dash: [4, 4] });
      seg(a, b, col, { w: 2 });
      arrowHead(a, b, col, out, 10);
      box(b.x + 8, b.y, [
        `${signed(diff, digits)} (${signed(p0.price ? (diff / p0.price) * 100 : 0, 2)} %)`,
        durationText(Math.abs(p1.time - p0.time)),
        status,
      ], col);
      break;
    }
    case 'barspattern': {
      if (d.draft || !d.bars) {
        // Auswahl der zu kopierenden Kerzen
        rect(Math.min(a.x, b.x), 0, Math.abs(b.x - a.x), r.h, d.color, 0.08);
        seg({ x: a.x, y: 0 }, { x: a.x, y: r.h }, d.color, { dash: [4, 4] });
        seg({ x: b.x, y: 0 }, { x: b.x, y: r.h }, d.color, { dash: [4, 4] });
        break;
      }
      const l0 = view.timeToLogical(d.points[0].time);
      if (l0 == null) break;
      const base = d.points[0].price;
      const m = opt(d, 'mirror') ? -1 : 1;
      let src = d.bars.map(([o, h, lo, cl]) => (m > 0 ? [o, h, lo, cl] : [-o, -lo, -h, -cl]));
      if (opt(d, 'flip')) src = src.reverse().map(([o, h, lo, cl]) => [cl, h, lo, o]);
      const list = src.map(([o, h, lo, cl], i) => ({ l: l0 + i, o: base + o, h: base + h, lo: base + lo, c: base + cl }));
      candles(list, opt(d, 'opacity') / 100, opt(d, 'mode'));
      // Rahmen um die Kopie
      let hi = -Infinity, lo = Infinity;
      for (const k of list) { hi = Math.max(hi, k.h); lo = Math.min(lo, k.lo); }
      const x0 = X(l0 - 0.5), x1 = X(l0 + d.bars.length - 0.5), y0 = Y(hi), y1 = Y(lo);
      if ([x0, x1, y0, y1].every((v) => v != null)) {
        rect(x0, y0, x1 - x0, y1 - y0, d.color, 0.04, d.color);
        text(x0, y0 - 3, tr('{n} Kerzen', { n: d.bars.length }), d.color);
      }
      break;
    }
    case 'ghostfeed': {
      // gedachter Kursverlauf entlang der Klickpunkte als Kerzen (leicht unruhig, aber immer gleich)
      const ls = d.points.map((p) => view.timeToLogical(p.time));
      if (ls.some((l) => l == null)) break;
      const list = [];
      let seed = Math.max(1, Math.round(opt(d, 'seed')));
      const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) - 0.5;
      for (let s = 1; s < d.points.length; s++) {
        const la = Math.round(ls[s - 1]), lb = Math.round(ls[s]);
        const pa = d.points[s - 1].price, pb = d.points[s].price;
        const n = Math.max(1, Math.abs(lb - la));
        const step = (pb - pa) / n;
        const noise = (Math.abs(pb - pa) / n || Math.abs(pa) * 0.0025) * (opt(d, 'noise') / 100);
        let prev = pa;
        for (let i = 1; i <= n; i++) {
          const target = pa + step * i;
          const cl = i === n ? pb : target + rnd() * noise;
          const o = prev;
          list.push({ l: la + Math.sign(lb - la || 1) * i, o, c: cl, h: Math.max(o, cl) + Math.abs(rnd()) * noise, lo: Math.min(o, cl) - Math.abs(rnd()) * noise });
          prev = cl;
        }
      }
      candles(list, 0.45);
      for (let i = 1; i < xy.length; i++) seg(xy[i - 1], xy[i], d.color, { dash: [3, 4], alpha: 0.7 });
      break;
    }
    case 'sector': {
      if (!c) { seg(a, b, d.color, { w: 2 }); break; }
      const R = Math.hypot(b.x - a.x, b.y - a.y);
      const a0 = Math.atan2(b.y - a.y, b.x - a.x);
      let span = Math.atan2(c.y - a.y, c.x - a.x) - a0;
      while (span > Math.PI) span -= 2 * Math.PI;
      while (span < -Math.PI) span += 2 * Math.PI;
      const pts = [a];
      for (let i = 0; i <= 48; i++) {
        const t = a0 + (span * i) / 48;
        pts.push({ x: a.x + Math.cos(t) * R, y: a.y + Math.sin(t) * R });
      }
      fill(pts, d.color, 0.15);
      out.push({ k: 'poly', pts: [...pts, a], col: d.color, w: d.width || 2 });
      // Preis an Radius-Endpunkten und Winkel
      const deg = Math.abs((span * 180) / Math.PI);
      text(a.x + 6, a.y - 4, `${fmtNum(deg, 1)}°`);
      break;
    }
    case 'avwap': {
      // verankerter VWAP ab der gewählten Kerze bis zur letzten, mit bis zu drei Standardabweichungs-Bändern
      const i0 = barIndex(bars, d.points[0].time);
      if (i0 >= bars.length) break;
      const l0 = view.timeToLogical(bars[i0].time);
      const srcOf = { close: (k) => k.close, open: (k) => k.open, hl2: (k) => (k.high + k.low) / 2, hlc3: (k) => (k.high + k.low + k.close) / 3, ohlc4: (k) => (k.open + k.high + k.low + k.close) / 4 }[opt(d, 'source')] || ((k) => (k.high + k.low + k.close) / 3);
      const bands = [1, 2, 3].filter((n) => opt(d, 'band' + n)).map((n) => ({ m: Number(opt(d, 'mult' + n)) || n, hi: [], lo: [] }));
      const mid = [];
      let pv = 0, vv = 0, p2v = 0;
      // Pixel nur für die sichtbaren Kerzen (und zwei daneben), gerechnet wird ab dem Anker
      const vis = view.chart.timeScale().getVisibleLogicalRange();
      for (let i = i0; i < bars.length; i++) {
        const k = bars[i];
        const tp = srcOf(k);
        const v = k.volume > 0 ? k.volume : 1; // ohne Volumen (z. B. Devisen): gleich gewichten
        pv += tp * v; vv += v; p2v += tp * tp * v;
        const l = l0 + (i - i0);
        if (vis && (l < vis.from - 2 || l > vis.to + 2)) continue;
        const vw = pv / vv;
        const sd = Math.sqrt(Math.max(0, p2v / vv - vw * vw));
        const x = X(l);
        const ym = Y(vw);
        if (x == null || ym == null) continue;
        mid.push({ x, y: ym });
        for (const bd of bands) {
          const yh = Y(vw + bd.m * sd), yl = Y(vw - bd.m * sd);
          if (yh != null && yl != null) { bd.hi.push({ x, y: yh }); bd.lo.push({ x, y: yl }); }
        }
      }
      for (const bd of bands) {
        if (bd.hi.length < 2) continue;
        fill([...bd.hi, ...[...bd.lo].reverse()], d.color, 0.05);
        out.push({ k: 'poly', pts: bd.hi, col: d.color, w: 1, alpha: 0.6 });
        out.push({ k: 'poly', pts: bd.lo, col: d.color, w: 1, alpha: 0.6 });
      }
      out.push({ k: 'poly', pts: mid, col: d.color, w: d.width || 2, dash: d.style === 'dashed' ? [8, 5] : d.style === 'dotted' ? [2, 4] : [] });
      if (mid.length) text(mid.at(-1).x + 4, mid.at(-1).y, 'VWAP', d.color, 'left', 'middle');
      break;
    }
    case 'vprofile':
    case 'avprofile': {
      // Volumen nach Preisstufen: Volumen jeder Kerze gleichmäßig über ihre Spanne verteilt
      const pr = profileCalc(d, view);
      if (!pr) break;
      const { i0, i1, step, base, ROWS, vUp, vDn, tot, poc, vaLo, vaHi } = pr;
      const isAV = d.type === 'avprofile';
      const devPoc = opt(d, 'showDevPoc'), devVA = !isAV && opt(d, 'showDevVA');
      const dev = { poc: [], vah: [], val: [] };
      // nur den sichtbaren Teil (und je einen Punkt links und rechts daneben)
      const seen = view.chart.timeScale().getVisibleLogicalRange();
      for (let n = 0; n < pr.dev.length; n++) {
        const e = pr.dev[n];
        if (seen && (pr.dev[n + 1]?.k < seen.from - 1 || pr.dev[n - 1]?.k > seen.to + 1)) continue;
        const x = X(view.timeToLogical(bars[e.k].time));
        if (x == null) continue;
        const yOf = (row) => Y(base + step * row);
        dev.poc.push({ x, y: yOf(e.poc + 0.5) });
        dev.vah.push({ x, y: yOf(e.hi + 1) });
        dev.val.push({ x, y: yOf(e.lo) });
      }
      const mode = opt(d, 'volume');
      const shown = mode === 'delta' ? vUp.map((u, q) => Math.abs(u - vDn[q])) : tot;
      const max = Math.max(...shown) || 1;
      const xs = X(view.timeToLogical(bars[i0].time) - 0.5);
      const xe = X(view.timeToLogical(bars[i1].time) + 0.5);
      if (xs == null || xe == null) break;
      // Verankertes Profil kann am linken/rechten Chartrand kleben (wandert beim Scrollen mit)
      const dock = isAV ? opt(d, 'dock') : 'none';
      const docked = dock === 'left' || dock === 'right';
      // Balkenlänge immer als Anteil des Bereichs (bzw. der Chartbreite): wird der Chart kleiner oder
      // herausgezoomt, werden die Balken mit dem Bereich kürzer (früher mindestens 40 px – dann ragten sie heraus)
      const width = Math.max(1, docked
        ? (r.w * (Number(opt(d, 'widthPct')) || 30)) / 100
        : (xe - xs) * (Number(opt(d, 'widthPct')) || 40) / 100);
      const right = docked ? dock === 'right' : opt(d, 'placement') === 'right';
      const bx0 = docked ? (right ? r.w - width : 0) : xs; // Bereich des Histogramms
      const bx1 = docked ? (right ? r.w : width) : xe;
      const op = (Number(opt(d, 'opacity')) || 45) / 100;
      const showVA = !isAV && opt(d, 'showVA') !== false; // verankert: keine Value Area
      const yRow = (row) => Y(base + step * row);
      if (isAV) seg({ x: xs, y: 0 }, { x: xs, y: r.h }, d.color, { dash: [4, 4], alpha: 0.6 });
      if (opt(d, 'showProfile') !== false) {
        const valCol = opt(d, 'valuesColor'), showVals = opt(d, 'showValues');
        for (let q = 0; q < ROWS; q++) {
          const yTop = yRow(q + 1), yBot = yRow(q);
          if (yTop == null || yBot == null) continue;
          const h = Math.max(1, Math.abs(yBot - yTop) - 1);
          const y = Math.min(yTop, yBot) + 0.5;
          if (y > r.h || y + h < 0) continue; // außerhalb des Bildes
          const inVA = showVA && q >= vaLo && q <= vaHi;
          const upC = opt(d, inVA ? 'vaUpColor' : 'upColor'), dnC = opt(d, inVA ? 'vaDownColor' : 'downColor');
          const alpha = !showVA || inVA ? op : op * 0.55;
          const parts = mode === 'total' ? [[tot[q], upC]] : mode === 'delta' ? [[shown[q], vUp[q] >= vDn[q] ? upC : dnC]] : [[vUp[q], upC], [vDn[q], dnC]];
          let off = 0;
          for (const [v, col] of parts) {
            const w = (v / max) * width;
            rect(right ? bx1 - off - w : bx0 + off, y, w, h, col, alpha, undefined, true);
            off += w;
          }
          // Werte mit der Zeilenhöhe skalieren (höchstens 11 px), damit sie bei kleinem Chart nicht überlappen;
          // unter 6 px nicht mehr lesbar – dann weglassen
          const fs = Math.min(11, Math.floor(h * 0.9));
          if (showVals && fs >= 6) text(right ? bx1 - off - 3 : bx0 + off + 3, y + h / 2, fmtVol(mode === 'delta' ? vUp[q] - vDn[q] : tot[q]), valCol, right ? 'right' : 'left', 'middle', fs);
        }
      }
      // waagrechte Linien: VAH, VAL, POC (POC auf Wunsch bis zum rechten Rand)
      const hLine = (key, price, label) => {
        if (!opt(d, 'show' + key)) return;
        const y = Y(price);
        if (y == null) return;
        const k = key[0].toLowerCase() + key.slice(1);
        const col = opt(d, k + 'Color');
        const fromX = Math.min(xs, bx0);
        const toX = key === 'Poc' && opt(d, 'extendRight') ? r.w : Math.max(xe, bx1);
        seg({ x: fromX, y }, { x: toX, y }, col, { w: Number(opt(d, k + 'Width')) || 1 });
        text(right ? bx1 - 2 : bx0 + 2, y - 2, `${label} ${fmtNum(price, digits)}`, col, right ? 'right' : 'left');
      };
      if (!isAV) {
        hLine('VAH', base + step * (vaHi + 1), 'VAH');
        hLine('VAL', base + step * vaLo, 'VAL');
      }
      hLine('Poc', base + step * (poc + 0.5), 'POC');
      // entwickelnder POC / Value Area als Stufenlinie
      const stepLine = (pts, col, w) => {
        const p = pts.filter((pt) => pt.y != null);
        if (p.length < 2) return;
        const st = [p[0]];
        for (let q = 1; q < p.length; q++) st.push({ x: p[q].x, y: p[q - 1].y }, p[q]);
        out.push({ k: 'poly', pts: st, col, w });
      };
      if (devPoc) stepLine(dev.poc, opt(d, 'devPocColor'), Number(opt(d, 'devPocWidth')) || 1);
      if (devVA) {
        stepLine(dev.vah, opt(d, 'devVAColor'), Number(opt(d, 'devVAWidth')) || 1);
        stepLine(dev.val, opt(d, 'devVAColor'), Number(opt(d, 'devVAWidth')) || 1);
      }
      break;
    }
    case 'pricerange': {
      const [p0, p1] = d.points;
      const diff = p1.price - p0.price;
      const col = diff >= 0 ? '#2962ff' : down;
      rect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y), col, 0.12);
      seg({ x: Math.min(a.x, b.x), y: a.y }, { x: Math.max(a.x, b.x), y: a.y }, col);
      seg({ x: Math.min(a.x, b.x), y: b.y }, { x: Math.max(a.x, b.x), y: b.y }, col);
      const mx = (a.x + b.x) / 2;
      seg({ x: mx, y: a.y }, { x: mx, y: b.y }, col, { w: 1.5 });
      arrowHead({ x: mx, y: a.y }, { x: mx, y: b.y }, col, out);
      box(mx, diff >= 0 ? b.y - 30 : b.y + 30, [`${signed(diff, digits)} (${signed(p0.price ? (diff / p0.price) * 100 : 0, 2)} %)`], col, 'center');
      break;
    }
    case 'daterange': {
      const [p0, p1] = d.points;
      const la = view.timeToLogical(p0.time), lb = view.timeToLogical(p1.time);
      const n = la != null && lb != null ? Math.round(lb - la) : 0;
      const col = '#2962ff';
      rect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y), col, 0.12);
      seg({ x: a.x, y: Math.min(a.y, b.y) }, { x: a.x, y: Math.max(a.y, b.y) }, col);
      seg({ x: b.x, y: Math.min(a.y, b.y) }, { x: b.x, y: Math.max(a.y, b.y) }, col);
      const my = (a.y + b.y) / 2;
      seg({ x: a.x, y: my }, { x: b.x, y: my }, col, { w: 1.5 });
      arrowHead({ x: a.x, y: my }, { x: b.x, y: my }, col, out);
      // Volumen im Zeitraum
      const [t0, t1] = timeSpan(p0, p1);
      let vol = 0;
      const [j0, j1] = barSpan(bars, t0, t1);
      for (let i = j0; i <= j1; i++) vol += bars[i].volume || 0;
      box((a.x + b.x) / 2, Math.max(a.y, b.y) + 26, [`${tr('{n} Kerzen', { n })}, ${durationText(Math.abs(p1.time - p0.time))}`, ...(vol ? [`Vol ${fmtBig(vol)}`] : [])], col, 'center');
      break;
    }
  }
  return out;
}
