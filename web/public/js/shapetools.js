// Pinsel, Pfeile und geometrische Formen.
// Besonderheiten eines Werkzeugs stehen in seiner Definition (ausgewertet in drawings.js):
//   free    frei Hand zeichnen, solange gedrückt ist (mehrere Striche hintereinander)
//   multi   beliebig viele Punkte; beenden mit Doppelklick, Klick auf den letzten Punkt, Enter, Esc oder „Fertig“
//   smooth  Punkte rasten nur mit eingeschaltetem Magnet auf Kerzen ein; snap: false = nie
//   color   eigene Startfarbe
//   edit    'text': eigener Text (Stift in der Auswahl-Leiste, Doppelklick)
//   init    ergänzt nach dem letzten Klick die übrigen Punkte
//   grips   Griffe in Pixeln (sonst: die Punkte), drag: was das Ziehen an Griff i ändert
import { t as tr } from './i18n.js';
import { opt, sizeOf } from './drawing-settings.js';
import { ICON, DOT, dashOf, mid, dist, bounds, boxPts, ringPts, layoutText, drawText, frame } from './drawkit.js';

/** Höhe von c über der Strecke a–b: Länge, Normale, Höhe mit Vorzeichen (px). */
function lift(a, b, c) {
  const L = dist(a, b) || 1;
  const n = { x: -(b.y - a.y) / L, y: (b.x - a.x) / L };
  return { L, n, h: (c.x - a.x) * n.x + (c.y - a.y) * n.y };
}
const over = (a, b, n, h) => ({ x: (a.x + b.x) / 2 + n.x * h, y: (a.y + b.y) / 2 + n.y * h });
/** Drei Punkte, der dritte bestimmt nur die Höhe über 1–2: Griff in der Mitte gegenüber; beim Ziehen von 1 oder 2 bleibt die Höhe. */
const HEIGHT = {
  grips({ xy: [a, b, c] }) {
    if (!c) return [a, b];
    const { n, h } = lift(a, b, c);
    return [a, b, over(a, b, n, h)];
  },
  drag({ d, xy, at, view }, i, cp) {
    const pts = d.points.map((p) => ({ ...p }));
    pts[i] = cp;
    if (i < 2) {
      const px = xy.slice(0, 2);
      const { h } = lift(...xy);
      px[i] = view.toXY(cp) || px[i];
      const { n } = lift(px[0], px[1], px[0]);
      const top = over(px[0], px[1], n, h);
      pts[2] = at(top.x, top.y) || pts[2];
    }
    return { points: pts };
  },
};

/** Startform der Kurven: Punkte auf der Kurve bei den Anteilen ts, um k·Länge ausgelenkt (nach oben auf dem Bildschirm). */
function bend(a, b, list) {
  const L = dist(a, b) || 1;
  let n = { x: (b.y - a.y) / L, y: -(b.x - a.x) / L };
  if (n.y > 0) n = { x: -n.x, y: -n.y };
  return list.map(([t, k]) => ({ x: a.x + (b.x - a.x) * t + n.x * k * L, y: a.y + (b.y - a.y) * t + n.y * k * L }));
}
const CURVE = [[0.5, 0.22]], DOUBLE = [[1 / 3, 0.18], [2 / 3, -0.18]];
const bent = (list) => (d, view, at) => {
  const [a, b] = d.points.map((p) => view.toXY(p));
  if (a && b) d.points.push(...bend(a, b, list).map((p) => at(p.x, p.y)).filter(Boolean));
};

export const SHAPE_TOOLS = {
  brush: { free: true, snap: false, label: tr('Pinsel'), icon: ICON('<path d="M22.500 4.500a2.200 2.200 0 00-3.200 0L10.500 14.500l3.400 3.400L23 8.100a2.500 2.500 0 00-.500-3.600z"/><path d="M10 15.500c-2.700 0-4 1.700-4.200 3.900-.1 1.500-.9 2.400-2.300 3 3.600 1.500 9.300.7 9.700-3.900"/>') },
  highlighter: { free: true, snap: false, color: '#ff9800', label: tr('Leuchtstift'), icon: ICON('<path d="M10 15.500L19.500 4l5 4.200-9.500 11.300z"/><path d="M10 15.500l-1.800 4.300 2.300 2 4.500-2.300M8.200 19.800L5.500 22h4z" fill="currentColor" fill-opacity=".3"/><path d="M4 25h20"/>') },
  arrowmarker: { n: 2, smooth: true, color: '#2962ff', edit: 'text', label: tr('Pfeilmarkierung'), icon: ICON('<path d="M4 24l1.800 0L17 14.500l2.800 2.800L24 5 11.700 9.200l2.800 2.800z" fill="currentColor" fill-opacity=".22"/>') },
  arrowup: { n: 1, color: '#089981', edit: 'text', label: tr('Pfeil nach oben'), icon: ICON('<path d="M14 4.500l8 9h-4.500V23h-7v-9.500H6z"/>') },
  arrowdown: { n: 1, color: '#f23645', edit: 'text', label: tr('Pfeil nach unten'), icon: ICON('<path d="M14 23.500l8-9h-4.500V5h-7v9.500H6z"/>') },
  rotrect: { n: 3, smooth: true, label: tr('Rotiertes Viereck'), icon: ICON('<path d="M3.500 16L17 4.500l7.500 8L11 24z"/>', DOT(3.5, 16) + DOT(17, 4.5) + DOT(17.8, 18.2)), ...HEIGHT },
  path: { multi: true, label: tr('Pfad'), icon: ICON('<path d="M4 22l5.500-10 7 5L23.500 6M18.500 6.500l5-.5.5 5"/>', DOT(4, 22) + DOT(9.5, 12) + DOT(16.5, 17)) },
  circle: {
    n: 2, smooth: true, label: tr('Kreis'), icon: ICON('<circle cx="14" cy="14" r="9.500"/>', DOT(14, 14) + DOT(23.5, 14)),
    drag({ d, xy: [a, b], at, view }, i, cp) { // Mitte: der ganze Kreis wandert mit
      if (i) return { points: [d.points[0], cp] };
      const q = view.toXY(cp) || a;
      return { points: [cp, at(b.x + q.x - a.x, b.y + q.y - a.y) || d.points[1]] };
    },
  },
  ellipse: {
    n: 2, smooth: true, label: tr('Ellipse'), icon: ICON('<ellipse cx="14" cy="14" rx="11" ry="7"/>', DOT(3, 14) + DOT(25, 14) + DOT(14, 7) + DOT(14, 21)),
    grips({ xy: [a, b] }) { // Enden der Achsen: links, oben, rechts, unten
      const m = mid(a, b);
      return [{ x: Math.min(a.x, b.x), y: m.y }, { x: m.x, y: Math.min(a.y, b.y) }, { x: Math.max(a.x, b.x), y: m.y }, { x: m.x, y: Math.max(a.y, b.y) }];
    },
    drag({ d, xy: [a, b] }, i, cp) {
      const pts = d.points.map((p) => ({ ...p }));
      if (i % 2 === 0) pts[(a.x <= b.x) === (i === 0) ? 0 : 1].time = cp.time;
      else pts[(a.y <= b.y) === (i === 1) ? 0 : 1].price = cp.price;
      return { points: pts };
    },
  },
  polyline: {
    multi: true, label: tr('Linienzug'), icon: ICON('<path d="M5 21L7.500 8l9 4L23 6l-2.500 15z"/>', DOT(5, 21) + DOT(7.5, 8) + DOT(16.5, 12) + DOT(23, 6) + DOT(20.5, 21)),
    grips({ xy, d }) { return isClosed(d) ? xy.slice(0, -1) : xy; },
    drag({ d }, i, cp) {
      const pts = d.points.map((p) => ({ ...p }));
      pts[i] = cp;
      if (i === 0 && isClosed(d)) pts[pts.length - 1] = { ...cp };
      return { points: pts };
    },
  },
  triangle: { n: 3, smooth: true, label: tr('Dreieck'), icon: ICON('<path d="M13 5l11.500 14L4 23z"/>', DOT(13, 5) + DOT(24.5, 19) + DOT(4, 23)) },
  arc: { n: 3, smooth: true, label: tr('Bogen'), icon: ICON('<path d="M5 22C2.500 11 13 2 23.500 7.500"/>', DOT(5, 22) + DOT(23.5, 7.5) + DOT(8.6, 9.3)), ...HEIGHT },
  curve: { n: 2, smooth: true, label: tr('Kurve'), init: bent(CURVE), icon: ICON('<path d="M4 23C7 8 16 5 24 7"/>', DOT(4, 23) + DOT(24, 7)) },
  doublecurve: { n: 2, smooth: true, label: tr('Doppelkurve'), init: bent(DOUBLE), icon: ICON('<path d="M4 22C5 4 13 7 14 14s8 10 10-8"/>', DOT(4, 22) + DOT(24, 6)) },
};

/** Linienzug, dessen letzter Punkt wieder der erste ist: gefüllte Fläche. */
function isClosed(d) {
  const p = d.points, a = p[0], b = p[p.length - 1];
  return p.length > 3 && a.time === b.time && a.price === b.price;
}

/** Freihand-Strich glatt durch seine Punkte ziehen; scharfe Ecken bleiben Ecken. */
function smoothPath(ctx, pts) {
  const n = pts.length;
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  const dir = pts.map((p, i) => {
    const a = pts[i - 1], b = pts[i + 1];
    if (!a || !b) return null;
    const l1 = dist(a, p) || 1, l2 = dist(p, b) || 1;
    const ux = (p.x - a.x) / l1, uy = (p.y - a.y) / l1, vx = (b.x - p.x) / l2, vy = (b.y - p.y) / l2;
    if (ux * vx + uy * vy < 0.4) return null;
    const l = Math.hypot(ux + vx, uy + vy) || 1;
    return { x: (ux + vx) / l, y: (uy + vy) / l };
  });
  for (let i = 1; i < n; i++) {
    const p = pts[i - 1], q = pts[i], k = dist(p, q) / 3, s = dir[i - 1], e = dir[i];
    if (!s && !e) ctx.lineTo(q.x, q.y);
    else ctx.bezierCurveTo(p.x + (s ? s.x * k : 0), p.y + (s ? s.y * k : 0), q.x - (e ? e.x * k : 0), q.y - (e ? e.y * k : 0), q.x, q.y);
  }
}

/**
 * Zittern ausgleichen (die Maus meldet nur ganze Pixel): jeder Punkt wird zum Mittel seiner nahen Nachbarn.
 * Enden und scharfe Ecken bleiben, wo sie sind.
 */
function calm(px) {
  const n = px.length;
  return px.map((p, i) => {
    if (!i || i === n - 1) return p;
    let a = i, b = i, x = p.x, y = p.y, w = 1;
    for (const s of [-1, 1]) {
      for (let j = i + s; j >= 0 && j < n; j += s) {
        const q = px[j], d = dist(p, q);
        if (d > 11) break;
        const g = Math.exp(-((d / 5) ** 2));
        x += q.x * g;
        y += q.y * g;
        w += g;
        if (d < 7) s < 0 ? (a = j) : (b = j);
      }
    }
    const A = px[a === i ? i - 1 : a], B = px[b === i ? i + 1 : b];
    const turn = ((p.x - A.x) * (B.x - p.x) + (p.y - A.y) * (B.y - p.y)) / (dist(A, p) * dist(p, B) || 1);
    return turn < 0.5 ? p : { x: x / w, y: y / w };
  });
}

/**
 * Freihand-Strich glätten und ausdünnen (Ramer-Douglas-Peucker). px = Punkte in Pixeln.
 * Abweichung etwa ein halber Pixel; bei sehr langen Strichen etwas mehr, bis höchstens max Punkte übrig sind.
 */
export function tidyStroke(raw, max = 200) {
  const px = calm(raw);
  for (let eps = 0.5; ; eps *= 1.5) {
    const keep = new Uint8Array(px.length);
    keep[0] = keep[px.length - 1] = 1;
    const todo = [[0, px.length - 1]];
    while (todo.length) {
      const [i, j] = todo.pop();
      let far = 0, at = -1;
      for (let k = i + 1; k < j; k++) {
        const a = px[i], b = px[j], p = px[k];
        const dx = b.x - a.x, dy = b.y - a.y, len = dx * dx + dy * dy;
        const t = len ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len)) : 0;
        const off = Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
        if (off > far) { far = off; at = k; }
      }
      if (far > eps) {
        keep[at] = 1;
        todo.push([i, at], [at, j]);
      }
    }
    const out = px.filter((_, i) => keep[i]);
    if (out.length <= max) return out;
  }
}

/** Formen in Pixeln. env: { view, r, xy, d, digits, sel } */
export function figureShapes(env) {
  const { r, xy, d } = env;
  const [a, b, c] = xy;
  const out = [];
  const w = d.width || 2, dash = dashOf(d);
  const main = { col: d.color, w, dash, round: true };
  const poly = (pts, o = {}) => out.push({ k: 'poly', pts, ...main, ...o });
  /** Fläche: gefüllt und als Ganzes anklickbar (nur mit eingeschaltetem Hintergrund). */
  const area = (pts, alpha = 0.15) => {
    out.push({ k: 'fill', pts, col: d.color, alpha });
    if (d.fill !== false) out.push({ k: 'hot', pts });
  };
  /** Offene Pfeilspitze bei q, aus Richtung p kommend. */
  const head = (p, q) => {
    if (dist(p, q) < 1) return;
    const ang = Math.atan2(q.y - p.y, q.x - p.x), L = 8 + w * 2.5;
    poly([-0.5, 0, 0.5].map((s) => (s ? { x: q.x - L * Math.cos(ang + s), y: q.y - L * Math.sin(ang + s) } : q)), { dash: [] });
  };

  switch (d.type) {
    case 'brush':
    case 'highlighter': {
      const size = sizeOf(d), box = bounds(xy);
      if (box.x1 < -size || box.x0 > r.w + size || box.y1 < -size || box.y0 > r.h + size) break; // nicht im Bild
      const marker = d.type === 'highlighter';
      out.push({
        k: 'fn',
        draw(ctx, hot) {
          ctx.globalAlpha = marker ? 0.38 : 1;
          ctx.lineCap = marker && xy.length > 1 ? 'butt' : 'round';
          ctx.lineJoin = 'round';
          ctx.lineWidth = size + (hot && !marker ? 0.5 : 0);
          ctx.strokeStyle = ctx.fillStyle = d.color;
          if (!marker) ctx.setLineDash(dash);
          if (xy.length < 2) { // nur getippt: ein Punkt
            ctx.beginPath();
            ctx.arc(a.x, a.y, size / 2 + 0.5, 0, Math.PI * 2);
            return ctx.fill();
          }
          smoothPath(ctx, d.draft ? calm(xy) : xy);
          ctx.stroke();
        },
      });
      out.push({ k: 'line', pts: xy, w: size });
      if (env.sel) out.push(frame(boxPts(box.x0 - size / 2 - 6, box.y0 - size / 2 - 6, box.x1 - box.x0 + size + 12, box.y1 - box.y0 + size + 12), '#2962ff'));
      break;
    }

    case 'arrowmarker': {
      const L = dist(a, b);
      if (L < 2) break;
      const ux = (b.x - a.x) / L, uy = (b.y - a.y) / L;
      const at = (s, side) => ({ x: a.x + ux * s - uy * side, y: a.y + uy * s + ux * side });
      const hl = Math.min(L * 0.55, 12 + w * 8), hw = hl * 0.62, neck = hw * 0.42, tail = neck * 0.4;
      const pts = [at(0, tail), at(L - hl, neck), at(L - hl, hw), b, at(L - hl, -hw), at(L - hl, -neck), at(0, -tail)];
      out.push({ k: 'fn', draw(ctx) { solid(ctx, pts, d.color); } }, { k: 'hot', pts, pad: 6 });
      if (d.text) {
        const size = 14, lay = layoutText(d.text, size, { bold: true });
        // hinter dem Ende des Pfeils
        const cx = a.x - ux * (lay.w / 2 + 8), cy = a.y - uy * (lay.h / 2 + 8);
        out.push({ k: 'fn', draw(ctx) { drawText(ctx, lay, cx, cy - lay.h / 2, size, d.color, { bold: true, align: 'center' }); } });
        out.push({ k: 'hot', pts: boxPts(cx - lay.w / 2, cy - lay.h / 2, lay.w, lay.h), pad: 4 });
      }
      break;
    }

    case 'arrowup':
    case 'arrowdown': {
      const s = sizeOf(d), k = d.type === 'arrowup' ? 1 : -1; // Spitze am Punkt, der Schaft liegt darunter bzw. darüber
      const pts = [[0, 0], [0.42, 0.46], [0.18, 0.46], [0.18, 1], [-0.18, 1], [-0.18, 0.46], [-0.42, 0.46]].map(([x, y]) => ({ x: a.x + x * s, y: a.y + k * y * s }));
      out.push({ k: 'fn', draw(ctx) { solid(ctx, pts, d.color); } });
      let box = boxPts(a.x - s * 0.42, k > 0 ? a.y : a.y - s, s * 0.84, s);
      out.push({ k: 'hot', pts: box, pad: 4 });
      if (d.text) {
        const size = 13, lay = layoutText(d.text, size, { bold: true, max: 200 });
        const y = k > 0 ? a.y + s + 4 : a.y - s - 4 - lay.h;
        out.push({ k: 'fn', draw(ctx) { drawText(ctx, lay, a.x, y, size, d.color, { bold: true, align: 'center' }); } });
        const tb = boxPts(a.x - lay.w / 2, y, lay.w, lay.h);
        out.push({ k: 'hot', pts: tb, pad: 4 });
        const all = bounds([...box, ...tb]);
        box = boxPts(all.x0, all.y0, all.x1 - all.x0, all.y1 - all.y0);
      }
      if (env.sel) out.push(frame(boxPts(box[0].x - 5, box[0].y - 5, box[1].x - box[0].x + 10, box[2].y - box[1].y + 10), '#2962ff'));
      break;
    }

    case 'path':
      poly(xy);
      if (xy.length > 1) {
        if (opt(d, 'endArrow') !== false) head(xy.at(-2), xy.at(-1));
        if (opt(d, 'startArrow')) head(b, a);
      }
      break;

    case 'polyline':
      if (isClosed(d)) {
        const pts = xy.slice(0, -1);
        area(pts);
        poly(pts, { close: true });
      } else poly(xy);
      break;

    case 'triangle':
      if (!c) { poly([a, b]); break; }
      area(xy);
      poly(xy, { close: true });
      break;

    case 'rotrect': {
      if (!c) { poly([a, b]); break; }
      const { n, h } = lift(a, b, c);
      const pts = [a, b, { x: b.x + n.x * h, y: b.y + n.y * h }, { x: a.x + n.x * h, y: a.y + n.y * h }];
      area(pts);
      poly(pts, { close: true });
      break;
    }

    case 'circle': {
      const R = dist(a, b);
      area(ringPts(a.x, a.y, R, R));
      out.push({ k: 'ell', c: a, rx: R, ry: R, a0: 0, a1: Math.PI * 2, ...main });
      break;
    }

    case 'ellipse': {
      const m = mid(a, b), rx = Math.abs(b.x - a.x) / 2, ry = Math.abs(b.y - a.y) / 2;
      area(ringPts(m.x, m.y, rx, ry));
      if (rx < 0.5 || ry < 0.5) poly([a, b]);
      else out.push({ k: 'ell', c: m, rx, ry, a0: 0, a1: Math.PI * 2, ...main });
      break;
    }

    case 'arc': { // halbe Ellipse über der Sehne 1–2, der dritte Punkt bestimmt die Höhe
      if (!c) { poly([a, b]); break; }
      const { L, n, h } = lift(a, b, c), m = mid(a, b);
      const ux = (b.x - a.x) / L, uy = (b.y - a.y) / L;
      const pts = Array.from({ length: 49 }, (_, i) => {
        const t = (i / 48) * Math.PI, along = (-L / 2) * Math.cos(t), up = h * Math.sin(t);
        return { x: m.x + ux * along + n.x * up, y: m.y + uy * along + n.y * up };
      });
      area(pts);
      poly(pts);
      break;
    }

    case 'curve': { // quadratische Kurve durch den Griff in der Mitte
      const q = c || bend(a, b, CURVE)[0];
      const kx = 2 * q.x - (a.x + b.x) / 2, ky = 2 * q.y - (a.y + b.y) / 2;
      poly(Array.from({ length: 41 }, (_, i) => {
        const t = i / 40, s = 1 - t;
        return { x: s * s * a.x + 2 * s * t * kx + t * t * b.x, y: s * s * a.y + 2 * s * t * ky + t * t * b.y };
      }));
      break;
    }

    case 'doublecurve': { // kubische Kurve durch beide Griffe (bei einem und zwei Dritteln)
      const [q1, q2] = xy[3] ? [xy[2], xy[3]] : bend(a, b, DOUBLE);
      const ctl = (k) => [(-5 * a[k] + 18 * q1[k] - 9 * q2[k] + 2 * b[k]) / 6, (2 * a[k] - 9 * q1[k] + 18 * q2[k] - 5 * b[k]) / 6];
      const [x1, x2] = ctl('x'), [y1, y2] = ctl('y');
      poly(Array.from({ length: 61 }, (_, i) => {
        const t = i / 60, s = 1 - t, k0 = s * s * s, k1 = 3 * s * s * t, k2 = 3 * s * t * t, k3 = t * t * t;
        return { x: k0 * a.x + k1 * x1 + k2 * x2 + k3 * b.x, y: k0 * a.y + k1 * y1 + k2 * y2 + k3 * b.y };
      }));
      break;
    }
  }
  return out;
}

function solid(ctx, pts, col) {
  ctx.beginPath();
  pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
  ctx.closePath();
  ctx.fillStyle = ctx.strokeStyle = col;
  ctx.lineWidth = 1.5;
  ctx.lineJoin = 'round';
  ctx.fill();
  ctx.stroke();
}
