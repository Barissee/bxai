// Weitere Linien- und Kanalwerkzeuge: Infolinie, Trendwinkel, Fadenkreuzlinie,
// Regressionstrend, flaches Hoch/Tief, getrennter Kanal.
// Formen wie in fibtools.js (Strecken, Bögen, Flächen, Texte, Infoboxen).
import { fmtNum } from './util.js';
import { t as tr } from './i18n.js';
import { opt } from './drawing-settings.js';

const ICON = (d, extra = '') => `<svg viewBox="0 0 28 28" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${d}${extra}</svg>`;
const DOT = (x, y) => `<circle cx="${x}" cy="${y}" r="2" fill="currentColor"/>`;

export const LINE_TOOLS = {
  infoline: { n: 2, label: tr('Infolinie'), icon: ICON('<path d="M5 20L19 7"/><rect x="15" y="17" width="9" height="6" rx="1.5"/>', DOT(5, 20) + DOT(19, 7)) },
  trendangle: { n: 2, label: tr('Trendwinkel'), icon: ICON('<path d="M5 22L21 7M5 22h18M12 22a7 7 0 00-2-5"/>', DOT(5, 22) + DOT(21, 7)) },
  crossline: { n: 1, label: tr('Fadenkreuzlinie'), kbd: 'Alt+C', icon: ICON('<path d="M14 3v22M3 14h22"/>', DOT(14, 14)) },
  regression: { n: 2, label: tr('Regressionstrend'), icon: ICON('<path d="M4 15L24 7M4 21L24 13M4 9L24 1" /><path d="M4 21V9M24 13V1" stroke-dasharray="2 2"/>') },
  flattop: { n: 3, label: tr('Flaches Hoch/Tief'), icon: ICON('<path d="M4 8h20M4 22L24 12"/>', DOT(4, 22) + DOT(24, 12) + DOT(14, 8)) },
  disjoint: { n: 3, label: tr('Getrennter Kanal'), icon: ICON('<path d="M4 10L24 4M4 18L24 24"/>', DOT(4, 10) + DOT(24, 4) + DOT(4, 18)) },
};

const dashOf = (d) => (d.style === 'dashed' ? [8, 5] : d.style === 'dotted' ? [2, 4] : []);

function durationText(sec) {
  const d = Math.floor(sec / 86400), h = Math.floor((sec % 86400) / 3600), m = Math.floor((sec % 3600) / 60);
  if (d) return `${d} ${tr('T')} ${h ? h + ' h' : ''}`.trim();
  if (h) return `${h} h ${m ? m + ' min' : ''}`.trim();
  return `${m} min`;
}

/** Formen in Pixeln. env: { view, r, xy, d, digits } */
export function lineShapes(env) {
  const { view, r, xy, d, digits } = env;
  const [a, b, c] = xy;
  const out = [];
  const main = { w: d.width || 2, dash: dashOf(d) };
  const seg = (p, q, col = d.color, o = main) => out.push({ k: 'seg', p, q, col, ...o });
  const fill = (pts, alpha = 0.1) => out.push({ k: 'fill', pts, col: d.color, alpha });

  switch (d.type) {
    case 'infoline': {
      seg(a, b);
      const [p0, p1] = d.points;
      const diff = p1.price - p0.price;
      const pct = p0.price ? (diff / p0.price) * 100 : 0;
      const l0 = view.timeToLogical(p0.time), l1 = view.timeToLogical(p1.time);
      const bars = l0 != null && l1 != null ? Math.round(l1 - l0) : 0;
      const ang = (Math.atan2(a.y - b.y, b.x - a.x) * 180) / Math.PI;
      out.push({
        k: 'box',
        x: b.x + 10,
        y: b.y,
        col: d.color,
        lines: [
          opt(d, 'showPrice') !== false && `${diff >= 0 ? '+' : ''}${fmtNum(diff, digits)} (${pct >= 0 ? '+' : ''}${fmtNum(pct, 2)} %)`,
          opt(d, 'showBars') !== false && `${tr('{n} Kerzen', { n: bars })}, ${durationText(Math.abs(p1.time - p0.time))}`,
          opt(d, 'showAngle') !== false && `∠ ${fmtNum(ang, 1)}°`,
        ].filter(Boolean),
      });
      break;
    }
    case 'trendangle': {
      seg(a, b);
      const len = Math.max(30, Math.hypot(b.x - a.x, b.y - a.y));
      const dirX = b.x >= a.x ? 1 : -1;
      seg(a, { x: a.x + dirX * len, y: a.y }, d.color, { w: 1, dash: [4, 4] });
      const ang = Math.atan2(b.y - a.y, b.x - a.x);
      const ref = dirX > 0 ? 0 : Math.PI;
      const R = Math.min(40, len * 0.5);
      let from = Math.min(ang, ref), to = Math.max(ang, ref);
      if (to - from > Math.PI) [from, to] = [to, from + 2 * Math.PI];
      out.push({ k: 'ell', c: a, rx: R, ry: R, a0: from, a1: to, col: d.color, w: 1 });
      const deg = (Math.atan2(a.y - b.y, Math.abs(b.x - a.x)) * 180) / Math.PI;
      out.push({ k: 'text', x: a.x + dirX * (R + 6), y: a.y + (b.y < a.y ? -4 : 12), s: `${fmtNum(deg, 1)}°`, col: d.color, align: dirX > 0 ? 'left' : 'right', base: 'bottom' });
      break;
    }
    case 'crossline':
      seg({ x: 0, y: a.y }, { x: r.w, y: a.y });
      seg({ x: a.x, y: 0 }, { x: a.x, y: r.h });
      break;
    case 'regression': {
      // lineare Regression der Schlusskurse zwischen den beiden Zeitpunkten, Kanal ±2 Standardabweichungen
      const bars = view.bars;
      let i0 = view.timeToLogical(d.points[0].time), i1 = view.timeToLogical(d.points[1].time);
      if (i0 == null || i1 == null) { seg(a, b); break; }
      if (i0 > i1) [i0, i1] = [i1, i0];
      i0 = Math.max(0, Math.round(i0));
      i1 = Math.min(bars.length - 1, Math.round(i1));
      const n = i1 - i0 + 1;
      if (n < 2) { seg(a, b); break; }
      const srcOf = { close: (k) => k.close, open: (k) => k.open, hl2: (k) => (k.high + k.low) / 2, hlc3: (k) => (k.high + k.low + k.close) / 3, ohlc4: (k) => (k.open + k.high + k.low + k.close) / 4 }[opt(d, 'source')] || ((k) => k.close);
      let sx = 0, sy = 0, sxx = 0, sxy = 0;
      for (let i = i0; i <= i1; i++) {
        const x = i - i0, y = srcOf(bars[i]);
        sx += x; sy += y; sxx += x * x; sxy += x * y;
      }
      const slope = (n * sxy - sx * sy) / (n * sxx - sx * sx || 1);
      const icpt = (sy - slope * sx) / n;
      let ss = 0;
      for (let i = i0; i <= i1; i++) ss += (srcOf(bars[i]) - (icpt + slope * (i - i0))) ** 2;
      const sd = Math.sqrt(ss / n);
      const P = (i, off) => ({ x: view.logicalToX(i), y: view.series.priceToCoordinate(icpt + slope * (i - i0) + off) });
      // Verlängerung nach links/rechts in Kerzen bis zum Rand
      const lFirst = opt(d, 'extendLeft') ? view.chart.timeScale().getVisibleLogicalRange()?.from ?? i0 : i0;
      const lLast = opt(d, 'extendRight') ? view.chart.timeScale().getVisibleLogicalRange()?.to ?? i1 : i1;
      const up = Number(opt(d, 'upDev')), dn = Number(opt(d, 'downDev'));
      const lines = [P(lFirst, up * sd), P(lLast, up * sd), P(lFirst, 0), P(lLast, 0), P(lFirst, -dn * sd), P(lLast, -dn * sd)];
      if (lines.some((p) => p.x == null || p.y == null)) break;
      const [u0, u1, m0, m1, l0, l1] = lines;
      const showUp = opt(d, 'showUp') !== false, showDn = opt(d, 'showDown') !== false;
      if (showUp) fill([u0, u1, m1, m0], 0.08);
      if (showDn) fill([m0, m1, l1, l0], 0.08);
      if (showUp) seg(u0, u1, d.color, { w: 1, dash: dashOf(d) });
      seg(m0, m1, d.color, { w: d.width || 2, dash: [6, 4] });
      if (showDn) seg(l0, l1, d.color, { w: 1, dash: dashOf(d) });
      // Pearson-Korrelation als kleine Angabe
      let sdx = 0, sdy = 0, cov = 0;
      const mx = sx / n, my = sy / n;
      for (let i = i0; i <= i1; i++) {
        const dx = i - i0 - mx, dy = bars[i].close - my;
        sdx += dx * dx; sdy += dy * dy; cov += dx * dy;
      }
      const rho = cov / Math.sqrt(sdx * sdy || 1);
      if (opt(d, 'pearson') !== false) out.push({ k: 'text', x: m1.x + 4, y: m1.y, s: `r = ${fmtNum(rho, 3)}`, col: d.color, align: 'left', base: 'middle' });
      break;
    }
    case 'flattop': {
      if (!c) { seg(a, b); break; }
      const p = { x: a.x, y: c.y }, q = { x: b.x, y: c.y };
      fill([a, b, q, p]);
      seg(a, b);
      seg(p, q);
      break;
    }
    case 'disjoint': {
      if (!c) { seg(a, b); break; }
      // zweite Linie ab dem dritten Punkt mit gespiegelter Steigung
      const p = { x: a.x, y: c.y }, q = { x: b.x, y: c.y - (b.y - a.y) };
      fill([a, b, q, p]);
      seg(a, b);
      seg(p, q);
      break;
    }
  }
  return out;
}
