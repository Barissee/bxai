// Pitchforks, Chartmuster und Zyklen.
// Pitchforks: Andrews, Schiff, modifizierte Schiff, Inside. Muster: XABCD, Cypher, ABCD, Dreieck, Three Drives,
// Kopf und Schultern. Zyklen: zyklische Linien, Zeitzyklen, Sinuslinie. (Elliott-Wellen: drawings.js)
// Formen wie in fibtools.js; Verhältnisse werden aus den Preisen der Punkte gerechnet.
import { t as tr } from './i18n.js';
import { levelsOf, opt } from './drawing-settings.js';
import { ICON, DOT, dashOf, mid, far, crossing, tag } from './drawkit.js';

const SOFT = ' fill="currentColor" fill-opacity=".22"';
export const PATTERN_TOOLS = {
  pitchfork: { n: 3, label: tr('Pitchfork'), icon: ICON('<path d="M5 21L22 4M8 9l6-6M17 18l8-8M8 9l9 9"/>', DOT(5, 21) + DOT(8, 9) + DOT(17, 18)) },
  schiff: { n: 3, label: tr('Schiff-Pitchfork'), icon: ICON('<path d="M4 15.5l21-4.4M9 8l15-3.2M18 19l7-1.5M9 8l9 11"/><path d="M4 23v-7.5" stroke-dasharray="2 2.5"/>', DOT(4, 23) + DOT(9, 8) + DOT(18, 19)) },
  schiffmod: { n: 3, label: tr('Modifizierte Schiff-Pitchfork'), icon: ICON('<path d="M6.5 15.5L25 10.2M9 8l15-4.3M18 19l7-2M9 8l9 11"/><path d="M4 23L9 8" stroke-dasharray="2 2.5"/>', DOT(4, 23) + DOT(9, 8) + DOT(18, 19)) },
  insidefork: { n: 3, label: tr('Inside-Pitchfork'), icon: ICON('<path d="M9 16L25 3.7M16.5 15.5L25 9M14 23l11-8.5M19 8l-5 15"/><path d="M4 9l10 14" stroke-dasharray="2 2.5"/>', DOT(4, 9) + DOT(14, 23) + DOT(19, 8)) },
  xabcd: { n: 5, label: tr('XABCD-Muster'), icon: ICON(`<path d="M3 21L8 6l5 10z"${SOFT}/><path d="M13 16l6-9 6 15z"${SOFT}/>`) },
  cypher: { n: 5, label: tr('Cypher-Muster'), icon: ICON(`<path d="M3 23l5-12 5 7z"${SOFT}/><path d="M13 18l7-14 5 13z"${SOFT}/>`) },
  headshoulders: { n: 7, label: tr('Kopf und Schultern'), icon: ICON('<path d="M2 22l4-9 4 7 4-15 4 15 4-7 4 9"/><path d="M5 20h18" stroke-dasharray="2 2.5"/>') },
  abcd: { n: 4, label: tr('ABCD-Muster'), icon: ICON('<path d="M4 23l6-13 6 7 8-13"/>', DOT(4, 23) + DOT(10, 10) + DOT(16, 17) + DOT(24, 4)) },
  tripattern: { n: 4, label: tr('Dreiecksmuster'), icon: ICON(`<path d="M4 4l21 10L4 24z"${SOFT} stroke="none"/><path d="M4 4l21 10L4 24"/><path d="M6 5.5l5 14L15 10l3 6.5"/>`) },
  threedrives: { n: 7, label: tr('Three-Drives-Muster'), icon: ICON('<path d="M2 24l5-9 3 5 5-9 3 5 5-10 3 6"/>', DOT(7, 15) + DOT(15, 11) + DOT(23, 6)) },
  cyclelines: { n: 2, label: tr('Zyklische Linien'), icon: ICON('<path d="M4 4v20M10.5 4v20M17 4v20M23.5 4v20"/><path d="M4 14h6.5" stroke-dasharray="2 2"/>', DOT(4, 14) + DOT(10.5, 14)) },
  timecycles: { n: 2, label: tr('Zeitzyklen'), icon: ICON('<path d="M3 19a3.7 3.7 0 017.4 0 3.7 3.7 0 017.4 0 3.7 3.7 0 017.4 0"/><path d="M3 19h22" stroke-dasharray="2 2.5"/>', DOT(3, 19) + DOT(10.4, 19)) },
  sine: { n: 2, label: tr('Sinuslinie'), icon: ICON('<path d="M2 14C4.500 3 7.500 3 10 14s5.500 11 8 0 5.500-11 8 0"/>', DOT(6, 5.8) + DOT(14, 22.2)) },
};

const ratioText = (v) => String(+v.toFixed(3));

/** Formen in Pixeln. env: { view, r, xy, d, digits } */
export function patternShapes(env) {
  const { view, r, xy, d } = env;
  const out = [];
  const main = { w: d.width || 2, dash: dashOf(d) };
  const seg = (p, q, col = d.color, o = main) => out.push({ k: 'seg', p, q, col, ...o });
  const thin = (p, q) => seg(p, q, d.color, { w: 1, dash: [4, 4] });
  const fill = (pts, col = d.color, alpha = 0.12) => out.push({ k: 'fill', pts, col, alpha });
  /** Fläche, in der auch das Anklicken zählt (nur mit eingeschaltetem Hintergrund). */
  const area = (pts) => {
    fill(pts);
    if (d.fill !== false) out.push({ k: 'hot', pts });
  };
  const labels = d.labels !== false;
  const zigzag = () => {
    for (let i = 1; i < xy.length; i++) seg(xy[i - 1], xy[i]);
  };
  /** Etikett an einem Punkt: über einem Hoch, unter einem Tief. */
  const name = (i, s, off = 17) => {
    if (!labels || !xy[i]) return;
    const nb = xy[i + 1] ?? xy[i - 1];
    const top = nb ? xy[i].y <= nb.y : true;
    out.push(tag(xy[i].x, xy[i].y + (top ? -off : off), s, d.color));
  };
  const leg = (i, j) => Math.abs(d.points[j].price - d.points[i].price);
  /** Hilfslinie zwischen zwei Punkten mit dem Verhältnis zweier Strecken ([von, bis] geteilt durch [von, bis]). */
  const ratio = (i, j, num, den) => {
    if (!xy[i] || !xy[j]) return;
    thin(xy[i], xy[j]);
    if (!labels || !num) return;
    const base = leg(...den);
    if (!base) return;
    const m = mid(xy[i], xy[j]);
    out.push(tag(m.x, m.y, ratioText(leg(...num) / base), d.color, { size: 11, solid: false, bg: view.theme.bg || '#000' }));
  };

  switch (d.type) {
    case 'pitchfork':
    case 'schiff':
    case 'schiffmod':
    case 'insidefork': {
      const [a, b, c] = xy;
      if (!c) { thin(a, b); break; }
      const m = mid(b, c), ab = mid(a, b);
      // Startpunkt: Punkt 1 – bei Schiff auf halber Höhe zu Punkt 2, modifiziert und Inside in der Mitte von 1–2
      const start = d.type === 'pitchfork' ? a : d.type === 'schiff' ? { x: a.x, y: ab.y } : ab;
      // Richtung: durch die Mitte von 2–3; Inside: durch Punkt 3
      const inside = d.type === 'insidefork';
      const to = inside ? c : m;
      const dir = { x: to.x - start.x, y: to.y - start.y };
      if (Math.hypot(dir.x, dir.y) < 0.5) { thin(a, b); seg(b, c); break; }
      const long = opt(d, 'extendLines') !== false;
      const end = (p) => (long ? far(p, dir, r) : { x: p.x + dir.x, y: p.y + dir.y });
      const at = (v) => ({ x: m.x + (c.x - m.x) * v, y: m.y + (c.y - m.y) * v }); // ±1 = durch Punkt 3 bzw. 2
      const lv = levelsOf(d).filter((l) => l.v > 0).sort((p, q) => p.v - q.v);
      let inner = 0;
      for (const { v, color } of lv) {
        const bands = inner ? [[inner, v], [-inner, -v]] : [[-v, v]];
        for (const [from, till] of bands) {
          const p = at(from), q = at(till);
          fill([p, end(p), end(q), q], color, 0.08);
        }
        inner = v;
      }
      for (const { v, color } of lv) for (const s of [1, -1]) seg(at(v * s), end(at(v * s)), color, { ...main, w: Math.max(1, main.w - 0.5) });
      if (d.type !== 'pitchfork') thin(a, b);
      const edge = Math.max(1, inner);
      seg(at(-edge), at(edge), d.color, { w: 1 });
      if (inside) {
        seg(start, c, d.color, { w: 1 });
        seg(m, end(m));
      } else {
        if (d.type === 'schiff') thin(a, start);
        seg(start, end(m));
      }
      break;
    }

    case 'xabcd':
    case 'cypher': {
      if (xy[2]) area([xy[0], xy[1], xy[2]]);
      if (xy[4]) area([xy[2], xy[3], xy[4]]);
      zigzag();
      if (d.type === 'xabcd') {
        ratio(0, 2, [1, 2], [0, 1]); // AB/XA
        ratio(1, 3, [2, 3], [1, 2]); // BC/AB
        ratio(2, 4, [3, 4], [2, 3]); // CD/BC
        ratio(0, 4, [1, 4], [0, 1]); // AD/XA
      } else {
        ratio(0, 2, [1, 2], [0, 1]); // AB/XA
        ratio(1, 3, [0, 3], [0, 1]); // XC/XA
        ratio(0, 4, [3, 4], [0, 3]); // CD/XC
        ratio(2, 4);
      }
      ['X', 'A', 'B', 'C', 'D'].forEach((s, i) => name(i, s));
      break;
    }

    case 'abcd':
      zigzag();
      ratio(0, 2, [1, 2], [0, 1]);
      ratio(1, 3, [2, 3], [1, 2]);
      ['A', 'B', 'C', 'D'].forEach((s, i) => name(i, s));
      break;

    case 'threedrives':
      zigzag();
      // Korrekturen (Verhältnis zur Bewegung davor) und Bewegungen (Verhältnis zur Korrektur davor)
      for (let i = 0; i < 4; i++) ratio(i, i + 2, [i + 1, i + 2], [i, i + 1]);
      ['1', '2', '3'].forEach((s, k) => name(1 + 2 * k, s));
      break;

    case 'headshoulders': {
      const [p0, p1, p2, p3, p4, p5, p6] = xy;
      if (p4) {
        // Nackenlinie durch die beiden Zwischentiefs, bis zu den äußeren Schenkeln
        const at = (x) => ({ x, y: p2.y + ((p4.y - p2.y) * (x - p2.x)) / (p4.x - p2.x || 1) });
        const within = (q, s, e) => q && q.x >= Math.min(s.x, e.x) - 0.5 && q.x <= Math.max(s.x, e.x) + 0.5;
        const hitL = crossing(p2, p4, p0, p1), hitR = p6 && crossing(p2, p4, p5, p6);
        const left = within(hitL, p0, p1) ? hitL : at(p0.x);
        const right = p6 ? (within(hitR, p5, p6) ? hitR : at(p6.x)) : p5 ? at(p5.x) : p4;
        area([left, p1, p2]);
        area([p2, p3, p4]);
        if (p6) area([p4, p5, right]);
        thin(left, right);
      }
      zigzag();
      name(1, tr('Linke Schulter'));
      name(3, tr('Kopf'));
      name(5, tr('Rechte Schulter'));
      break;
    }

    case 'tripattern': {
      const [a, b, c, e] = xy;
      if (e) {
        // Seiten durch 1–3 und 2–4 bis zu ihrem Treffpunkt (laufen sie auseinander: bis zum letzten Punkt)
        const last = Math.max(c.x, e.x), wide = last - Math.min(a.x, b.x);
        const on = (p, q, x) => ({ x, y: p.y + ((q.y - p.y) * (x - p.x)) / (q.x - p.x || 1) });
        const tip = crossing(a, c, b, e);
        const meets = tip && tip.x >= last - 0.5 && tip.x < last + wide * 6;
        const ea = meets ? tip : on(a, c, last), eb = meets ? tip : on(b, e, last);
        area([a, ea, eb, b]);
        seg(a, ea);
        seg(b, eb);
        for (const [p, q] of [[a, b], [b, c], [c, e]]) seg(p, q, d.color, { ...main, w: Math.max(1, main.w - 1) });
      } else zigzag();
      ['A', 'B', 'C', 'D'].forEach((s, i) => name(i, s));
      break;
    }

    case 'cyclelines':
    case 'timecycles': {
      const [a, b] = xy;
      const dx = b.x - a.x;
      const both = opt(d, 'both') === true;
      const lines = d.type === 'cyclelines';
      if (lines) seg({ x: a.x, y: 0 }, { x: a.x, y: r.h });
      if (Math.abs(dx) < 2) { thin(a, b); break; } // zu weit herausgezoomt: die Linien lägen aufeinander
      // nur der sichtbare Teil: k-te Wiederholung zwischen linkem und rechtem Rand
      const ks = [(0 - a.x) / dx, (r.w - a.x) / dx].sort((p, q) => p - q);
      const from = Math.max(both ? -Infinity : 0, Math.floor(ks[0]) - 1), till = Math.ceil(ks[1]) + 1;
      for (let k = from; k <= till; k++) {
        const x = a.x + dx * k;
        if (lines) {
          if (k && x >= -2 && x <= r.w + 2) seg({ x, y: 0 }, { x, y: r.h });
          continue;
        }
        const R = Math.abs(dx) / 2, cx = x + dx / 2;
        if (cx + R < 0 || cx - R > r.w) continue;
        const arc = Array.from({ length: 33 }, (_, i) => ({ x: cx - R * Math.cos((i / 32) * Math.PI), y: a.y - R * Math.sin((i / 32) * Math.PI) }));
        fill(arc, d.color, 0.08);
        out.push({ k: 'ell', c: { x: cx, y: a.y }, rx: R, ry: R, a0: Math.PI, a1: Math.PI * 2, col: d.color, ...main });
      }
      if (!lines) {
        const right = dx > 0 || both, left = dx < 0 || both;
        seg({ x: left ? 0 : Math.max(0, a.x), y: a.y }, { x: right ? r.w : Math.min(r.w, a.x), y: a.y }, d.color, { w: 1, alpha: 0.6 });
      } else thin(a, { x: b.x, y: a.y });
      break;
    }

    case 'sine': {
      const [a, b] = xy; // benachbartes Hoch und Tief: halbe Schwingung
      const half = b.x - a.x, m = (a.y + b.y) / 2, amp = (a.y - b.y) / 2;
      if (Math.abs(half) < 2) { seg(a, b); break; }
      const step = Math.max(1, Math.min(6, Math.abs(half) / 14));
      const pts = [];
      for (let x = -step; x <= r.w + step; x += step) pts.push({ x, y: m + amp * Math.cos((Math.PI * (x - a.x)) / half) });
      out.push({ k: 'poly', pts, col: d.color, round: true, ...main });
      break;
    }
  }
  return out;
}
