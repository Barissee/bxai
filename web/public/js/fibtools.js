// Weitere Fibonacci- und Gann-Werkzeuge.
// Jedes Werkzeug beschreibt seine Form einmal als Liste einfacher Teile (Strecken, Ellipsenbögen,
// Linienzüge, Flächen, Texte). Daraus werden Zeichnen und Treffertest abgeleitet.
// Dieselben Teile benutzen linetools.js, forecasttools.js, patterntools.js, shapetools.js und notetools.js.
import { fmtNum } from './util.js';
import { t as tr } from './i18n.js';
import { levelsOf, opt, gannName } from './drawing-settings.js';

const ICON = (d) => `<svg viewBox="0 0 28 28" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;

export const EXTRA_TOOLS = {
  fibchannel: { n: 3, label: tr('Fib-Kanal'), icon: ICON('<path d="M3 15L15 5M6 20L18 10M9 25L21 15" /><path d="M15 5l10 0" stroke-dasharray="2 2"/>') },
  fibtime: { n: 2, label: tr('Fib-Zeitzonen'), icon: ICON('<path d="M4 4v20M7 4v20M10 4v20M15 4v20M23 4v20"/>') },
  fibfan: { n: 2, label: tr('Fib-Speed-Resistance-Fächer'), icon: ICON('<path d="M4 24L25 4M4 24L25 11M4 24L25 17M4 24L18 4M4 24L11 4"/><path d="M4 24V4h21v20z" stroke-dasharray="2 2"/>') },
  fibtrendtime: { n: 3, label: tr('Trendbasierte Fib-Zeit'), icon: ICON('<path d="M3 20l4-10 4 8" stroke-dasharray="2 2"/><path d="M14 4v20M18 4v20M25 4v20"/>') },
  fibcircles: { n: 2, label: tr('Fib-Kreise'), icon: ICON('<circle cx="14" cy="14" r="3"/><circle cx="14" cy="14" r="6.5"/><circle cx="14" cy="14" r="11"/>') },
  fibspiral: { n: 2, label: tr('Fib-Spirale'), icon: ICON('<path d="M14 14a2 2 0 012 2 4 4 0 01-4 4 6 6 0 01-6-6 8 8 0 018-8 10 10 0 0110 10"/>') },
  fibarcs: { n: 2, label: tr('Fib-Speed-Resistance-Bögen'), icon: ICON('<path d="M6 22a4 4 0 018 0M3 22a7 7 0 0114 0M0.5 22a9.5 9.5 0 0119 0" transform="translate(4 0)"/>') },
  fibwedge: { n: 3, label: tr('Fib-Keil'), icon: ICON('<path d="M4 23L24 6M4 23h21"/><path d="M12 23a8 8 0 00-1.8-5M18 23a14 14 0 00-3-8.5"/>') },
  pitchfan: { n: 3, label: tr('Pitchfan'), icon: ICON('<path d="M4 22L25 4M4 22L25 10M4 22L25 16M4 22L22 25"/>') },
  gannbox: { n: 2, label: tr('Gann-Box'), icon: ICON('<rect x="4" y="5" width="20" height="18"/><path d="M9 5v18M14 5v18M19 5v18M4 10h20M4 14h20M4 19h20"/>') },
  gannfixed: { n: 2, label: tr('Gann-Quadrat (fest)'), icon: ICON('<rect x="4" y="4" width="20" height="20"/><path d="M4 24L24 4M4 4l20 20M4 24L24 14M4 24L14 4"/>') },
  gannsquare: { n: 2, label: tr('Gann-Quadrat'), icon: ICON('<rect x="4" y="6" width="20" height="16"/><path d="M4 22L24 6M4 6l20 16M4 22a20 16 0 0120-16"/>') },
  gannfan: { n: 2, label: tr('Gann-Fächer'), icon: ICON('<path d="M4 24L25 3M4 24L25 10M4 24L25 17M4 24L11 3M4 24L18 3M4 24h21"/>') },
};


const lvText = (lv) => String(+lv.toFixed(3));

/** Punkt am Rand des Bereichs auf dem Strahl a→b. */
function rayEnd(a, b, r) {
  const dx = b.x - a.x, dy = b.y - a.y;
  if (!dx && !dy) return b;
  let s = Infinity;
  if (dx > 0) s = Math.min(s, (r.w - a.x) / dx);
  if (dx < 0) s = Math.min(s, -a.x / dx);
  if (dy > 0) s = Math.min(s, (r.h - a.y) / dy);
  if (dy < 0) s = Math.min(s, -a.y / dy);
  if (!isFinite(s) || s < 1) s = 1;
  return { x: a.x + dx * s, y: a.y + dy * s };
}

/** Kürzerer Bogen zwischen zwei Winkeln als [von, bis] mit von < bis. */
function shortArc(a0, a1) {
  let span = a1 - a0;
  while (span > Math.PI) span -= 2 * Math.PI;
  while (span < -Math.PI) span += 2 * Math.PI;
  return span >= 0 ? [a0, a0 + span] : [a0 + span, a0];
}

/**
 * Formen eines Werkzeugs in Pixeln. Level kommen aus den Einstellungen der Zeichnung (levelsOf).
 * env: { view, r (Bereich), xy (Ankerpunkte in Pixeln), d (Zeichnung), digits }
 */
export function shapes(env) {
  const { view, r, xy, d, digits } = env;
  const [a, b, c] = xy;
  const out = [];
  const seg = (p, q, col, o = {}) => out.push({ k: 'seg', p, q, col, ...o });
  const ell = (cx, cy, rx, ry, a0, a1, col, o = {}) => out.push({ k: 'ell', c: { x: cx, y: cy }, rx: Math.abs(rx), ry: Math.abs(ry), a0, a1, col, ...o });
  const fill = (pts, col, alpha = 0.08) => out.push({ k: 'fill', pts, col, alpha });
  const text = (x, y, s, col, align = 'left', base = 'bottom') => out.push({ k: 'text', x, y, s, col, align, base });
  const anchor = (p, q) => seg(p, q, d.color, { dash: [4, 4], w: 1 });
  const priceAtY = (y) => view.series.coordinateToPrice(y);
  const LV = [...levelsOf(d)].sort((p, q) => p.v - q.v);

  switch (d.type) {
    case 'fibchannel': {
      if (!c) { anchor(a, b); break; }
      // Abstand der dritten Linie senkrecht zur Grundlinie (wie beim parallelen Kanal)
      const tt = b.x === a.x ? 0 : (c.x - a.x) / (b.x - a.x);
      const off = c.y - (a.y + (b.y - a.y) * tt);
      LV.forEach(({ v, color }, i) => {
        const p = { x: a.x, y: a.y + off * v }, q = { x: b.x, y: b.y + off * v };
        const n = LV[i + 1];
        if (n) fill([p, q, { x: b.x, y: b.y + off * n.v }, { x: a.x, y: a.y + off * n.v }], color);
        seg(p, q, color);
        text(Math.min(p.x, q.x) - 4, (p.x < q.x ? p.y : q.y) + 4, lvText(v), color, 'right', 'middle');
      });
      break;
    }
    case 'fibtime':
    case 'fibtrendtime': {
      const la = view.timeToLogical(d.points[0].time), lb = view.timeToLogical(d.points[1].time);
      if (la == null || lb == null) break;
      const unit = lb - la;
      const trend = d.type === 'fibtrendtime';
      if (trend && !c) { anchor(a, b); break; }
      const base = trend ? view.timeToLogical(d.points[2].time) : la;
      let prev = null;
      LV.forEach(({ v, color }) => {
        const x = view.logicalToX(base + unit * v);
        if (x == null) return;
        if (prev != null) fill([{ x: prev, y: 0 }, { x, y: 0 }, { x, y: r.h }, { x: prev, y: r.h }], color, 0.05);
        seg({ x, y: 0 }, { x, y: r.h }, color);
        text(x + 3, r.h - 4, lvText(v), color);
        prev = x;
      });
      if (trend) { anchor(a, b); anchor(b, c); } else anchor(a, b);
      break;
    }
    case 'fibfan':
    case 'gannbox':
    case 'gannsquare':
    case 'gannfixed': {
      let bb = b;
      // festes Quadrat: Höhe = Breite in Pixeln
      if (d.type === 'gannfixed') bb = { x: b.x, y: a.y + Math.sign(b.y - a.y || -1) * Math.abs(b.x - a.x) };
      const x0 = a.x, x1 = bb.x, y0 = a.y, y1 = bb.y;
      // Raster
      LV.forEach(({ v, color }, i) => {
        const x = x0 + (x1 - x0) * v, y = y0 + (y1 - y0) * v;
        const gridAlpha = d.type === 'fibfan' ? { dash: [2, 3], alpha: 0.6 } : {};
        seg({ x, y: y0 }, { x, y: y1 }, color, gridAlpha);
        seg({ x: x0, y }, { x: x1, y }, color, gridAlpha);
        const n = LV[i + 1];
        if (d.type === 'gannbox' && n) {
          const yn = y0 + (y1 - y0) * n.v;
          fill([{ x: x0, y }, { x: x1, y }, { x: x1, y: yn }, { x: x0, y: yn }], color, 0.06);
        }
        if (d.type !== 'gannfixed' && d.type !== 'gannsquare') {
          text(Math.min(x0, x1) - 4, y, lvText(v), color, 'right', 'middle');
          text(x, Math.max(y0, y1) + 3, lvText(v), color, 'center', 'top');
        }
        if (d.type === 'gannbox') text(Math.max(x0, x1) + 4, y, fmtNum(priceAtY(y), digits), color, 'left', 'middle');
      });
      if (d.type === 'fibfan') {
        // Strahlen vom Ursprung durch die Preis- und Zeitlevel
        for (const { v, color } of LV) {
          if (v <= 0) continue;
          seg(a, rayEnd(a, { x: x1, y: y0 + (y1 - y0) * v }, r), color, { w: 1.5 });
          if (v !== 1) seg(a, rayEnd(a, { x: x0 + (x1 - x0) * v, y: y1 }, r), color, { w: 1.5 });
        }
      }
      if (d.type === 'gannsquare' || d.type === 'gannfixed') {
        // Diagonalen, Fächer vom Ursprung, Bögen
        seg({ x: x0, y: y0 }, { x: x1, y: y1 }, d.color, { w: 1.5, alpha: 0.8 });
        seg({ x: x0, y: y1 }, { x: x1, y: y0 }, d.color, { w: 1.5, alpha: 0.8 });
        if (opt(d, 'fan') !== false) {
          for (const { v, color } of LV) {
            if (v <= 0 || v >= 1) continue;
            seg(a, { x: x1, y: y0 + (y1 - y0) * v }, color, { alpha: 0.8 });
            seg(a, { x: x0 + (x1 - x0) * v, y: y1 }, color, { alpha: 0.8 });
          }
        }
        if (opt(d, 'arcs') !== false) {
          // Viertelbögen um den Ursprung, zur Box hin geöffnet
          const sx = Math.sign(x1 - x0) || 1, sy = Math.sign(y1 - y0) || 1;
          const [from, to] = shortArc(Math.atan2(0, sx), Math.atan2(sy, 0));
          for (const { v, color } of LV) if (v > 0) ell(x0, y0, (x1 - x0) * v, (y1 - y0) * v, from, to, color);
        }
      }
      if (d.type !== 'fibfan') anchor(a, bb);
      break;
    }
    case 'fibcircles': {
      const R = Math.hypot(b.x - a.x, b.y - a.y);
      for (const { v, color } of LV) {
        ell(a.x, a.y, R * v, R * v, 0, Math.PI * 2, color);
        text(a.x + R * v + 3, a.y - 2, lvText(v), color);
      }
      anchor(a, b);
      break;
    }
    case 'fibarcs': {
      const R = Math.hypot(b.x - a.x, b.y - a.y);
      const ang = Math.atan2(b.y - a.y, b.x - a.x);
      for (const { v, color } of LV) {
        // Halbkreis um a, zu b hin geöffnet
        ell(a.x, a.y, R * v, R * v, ang - Math.PI / 2, ang + Math.PI / 2, color);
        text(a.x + Math.cos(ang) * R * v + 3, a.y + Math.sin(ang) * R * v - 2, lvText(v), color);
      }
      anchor(a, b);
      break;
    }
    case 'fibwedge': {
      if (!c) { anchor(a, b); break; }
      const R = Math.hypot(b.x - a.x, b.y - a.y);
      const a0 = Math.atan2(b.y - a.y, b.x - a.x), a1 = Math.atan2(c.y - a.y, c.x - a.x);
      const [from, to] = shortArc(a0, a1); // kürzerer Bogen zwischen den beiden Strahlen
      for (const { v, color } of LV) {
        ell(a.x, a.y, R * v, R * v, from, to, color);
        text(a.x + Math.cos(a0) * R * v + 3, a.y + Math.sin(a0) * R * v, lvText(v), color, 'left', 'middle');
      }
      seg(a, { x: a.x + Math.cos(a0) * R, y: a.y + Math.sin(a0) * R }, d.color, { w: d.width || 2 });
      seg(a, { x: a.x + Math.cos(a1) * R, y: a.y + Math.sin(a1) * R }, d.color, { w: d.width || 2 });
      break;
    }
    case 'fibspiral': {
      // goldene Spirale um a, die durch b läuft (Radius wächst je Vierteldrehung um φ)
      const R = Math.hypot(b.x - a.x, b.y - a.y);
      const base = Math.atan2(b.y - a.y, b.x - a.x);
      const phi = (1 + Math.sqrt(5)) / 2;
      const pts = [];
      for (let th = -6 * Math.PI; th <= 2.5 * Math.PI; th += Math.PI / 48) {
        const rad = R * Math.pow(phi, (2 * th) / Math.PI);
        if (rad > Math.max(r.w, r.h) * 4) break;
        pts.push({ x: a.x + Math.cos(base + th) * rad, y: a.y + Math.sin(base + th) * rad });
      }
      out.push({ k: 'poly', pts, col: d.color, w: d.width || 2, dash: dashOf(d) });
      anchor(a, b);
      break;
    }
    case 'pitchfan': {
      if (!c) { anchor(a, b); break; }
      for (const { v, color } of LV) {
        const p = { x: b.x + (c.x - b.x) * v, y: b.y + (c.y - b.y) * v };
        seg(a, rayEnd(a, p, r), v === 0.5 ? d.color : color, { w: v === 0.5 ? 1.5 : 1 });
        text(p.x + 4, p.y, lvText(v), color, 'left', 'middle');
      }
      seg(b, c, d.color, { dash: [4, 4], w: 1 });
      break;
    }
    case 'gannfan': {
      const dx = b.x - a.x, dy = b.y - a.y;
      // Gann-Winkel als Steigung relativ zum 1×1 (der durch den zweiten Punkt geht)
      for (const { v, color } of LV) {
        const p = v <= 1 ? { x: a.x + dx, y: a.y + dy * v } : { x: a.x + dx / v, y: a.y + dy };
        const one = Math.abs(v - 1) < 1e-9;
        seg(a, rayEnd(a, p, r), one ? d.color : color, { w: one ? d.width || 2 : 1 });
        const lx = a.x + (p.x - a.x) * 1.15, ly = a.y + (p.y - a.y) * 1.15;
        text(lx + 3, ly, gannName(v), one ? d.color : color, 'left', 'middle');
      }
      break;
    }
  }
  return out;
}

const dashOf = (d) => (d.style === 'dashed' ? [8, 5] : d.style === 'dotted' ? [2, 4] : []);

/**
 * Formen zeichnen. d (Zeichnung) steuert Hintergrund (fill, fillOpacity in %) und Beschriftungen (labels).
 */
export function paint(ctx, list, emphasized, d = {}) {
  ctx.save();
  ctx.font = '11px -apple-system, Segoe UI, sans-serif';
  const fillK = d.fill === false ? 0 : (d.fillOpacity ?? 100) / 100;
  const labels = d.labels !== false;
  for (const s of list) {
    if (s.k === 'hot' || s.k === 'line') continue; // nur für den Treffertest
    ctx.globalAlpha = s.alpha ?? 1;
    if (s.k === 'fn') { // eigene Malfunktion (Kästen, Etiketten, Symbole …)
      ctx.save();
      s.draw(ctx, emphasized);
      ctx.restore();
      continue;
    }
    if ((s.k === 'text' || s.k === 'box') && !labels) continue;
    if (s.k === 'fill') {
      if (!fillK) continue;
      ctx.globalAlpha = Math.min(1, s.alpha * fillK);
      ctx.fillStyle = s.col;
      ctx.beginPath();
      s.pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.closePath();
      ctx.fill();
      continue;
    }
    if (s.k === 'rect') {
      const k = s.solid ? 1 : fillK;
      if (!k && !s.stroke) continue;
      ctx.globalAlpha = Math.min(1, (s.alpha ?? 0.15) * k);
      ctx.fillStyle = s.col;
      ctx.fillRect(s.x, s.y, s.w, s.h);
      if (s.stroke) {
        ctx.globalAlpha = 0.8;
        ctx.strokeStyle = s.stroke;
        ctx.lineWidth = 1;
        ctx.setLineDash([]);
        ctx.strokeRect(s.x, s.y, s.w, s.h);
      }
      continue;
    }
    if (s.k === 'box') {
      // Infobox mit Hintergrund (z. B. Infolinie)
      ctx.font = '12px -apple-system, Segoe UI, sans-serif';
      const w = Math.max(...s.lines.map((l) => ctx.measureText(l).width)) + 14;
      const h = s.lines.length * 16 + 8;
      ctx.globalAlpha = 0.92;
      ctx.fillStyle = 'rgba(20, 22, 28, 0.92)';
      ctx.strokeStyle = s.col;
      ctx.lineWidth = 1;
      ctx.setLineDash([]);
      const bx = s.align === 'center' ? s.x - w / 2 : s.x;
      ctx.beginPath();
      ctx.roundRect ? ctx.roundRect(bx, s.y - h / 2, w, h, 4) : ctx.rect(bx, s.y - h / 2, w, h);
      ctx.fill();
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.fillStyle = '#e0e3eb';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      s.lines.forEach((l, i) => ctx.fillText(l, bx + 7, s.y - h / 2 + 5 + i * 16));
      ctx.font = '11px -apple-system, Segoe UI, sans-serif';
      continue;
    }
    if (s.k === 'text') {
      ctx.fillStyle = s.col;
      ctx.textAlign = s.align;
      ctx.textBaseline = s.base;
      if (s.size) ctx.font = `${s.size}px -apple-system, Segoe UI, sans-serif`;
      ctx.fillText(s.s, s.x, s.y);
      if (s.size) ctx.font = '11px -apple-system, Segoe UI, sans-serif';
      continue;
    }
    ctx.strokeStyle = s.col;
    ctx.lineWidth = (s.w || 1) + (emphasized ? 0.5 : 0);
    ctx.setLineDash(s.dash || []);
    ctx.beginPath();
    if (s.k === 'seg') {
      ctx.moveTo(s.p.x, s.p.y);
      ctx.lineTo(s.q.x, s.q.y);
    } else if (s.k === 'poly') {
      if (s.round) ctx.lineJoin = ctx.lineCap = 'round';
      s.pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      if (s.close) ctx.closePath();
    } else if (s.k === 'ell') {
      if (s.rx < 0.5 || s.ry < 0.5) continue;
      ctx.ellipse(s.c.x, s.c.y, s.rx, s.ry, 0, s.a0, s.a1);
    }
    ctx.stroke();
    if (s.round) {
      ctx.lineJoin = 'miter';
      ctx.lineCap = 'butt';
    }
  }
  ctx.restore();
}

/** Liegt der Punkt (Pixel) auf einer der Formen? */
export function hit(list, pt, tol) {
  for (const s of list) {
    if (s.k === 'seg' && distSeg(pt, s.p, s.q) <= tol) return true;
    if (s.k === 'rect' && pt.x >= Math.min(s.x, s.x + s.w) - tol && pt.x <= Math.max(s.x, s.x + s.w) + tol && pt.y >= Math.min(s.y, s.y + s.h) - tol && pt.y <= Math.max(s.y, s.y + s.h) + tol) return true;
    if (s.k === 'poly') for (let i = 1; i < s.pts.length; i++) if (distSeg(pt, s.pts[i - 1], s.pts[i]) <= tol) return true;
    if (s.k === 'poly' && s.close && distSeg(pt, s.pts.at(-1), s.pts[0]) <= tol) return true;
    // Fläche, die als Ganzes zählt, und Strich mit eigener Breite (beide werden nicht gemalt)
    if (s.k === 'hot' && (inside(pt, s.pts) || s.pts.some((p, i) => distSeg(pt, p, s.pts[(i + 1) % s.pts.length]) <= (s.pad ?? 0)))) return true;
    if (s.k === 'line') {
      const near = Math.max(tol, s.w / 2 + 2);
      if (s.pts.length === 1 && Math.hypot(pt.x - s.pts[0].x, pt.y - s.pts[0].y) <= near) return true;
      for (let i = 1; i < s.pts.length; i++) if (distSeg(pt, s.pts[i - 1], s.pts[i]) <= near) return true;
    }
    if (s.k === 'ell' && s.rx > 0.5 && s.ry > 0.5) {
      const dx = pt.x - s.c.x, dy = pt.y - s.c.y;
      // Abstand zur Ellipse näherungsweise über den normierten Radius
      const k = Math.hypot(dx / s.rx, dy / s.ry);
      const rad = Math.hypot(dx, dy) / (k || 1);
      if (Math.abs(Math.hypot(dx, dy) - rad) > tol) continue;
      if (s.a1 - s.a0 >= Math.PI * 2 - 1e-6) return true;
      let ang = Math.atan2(dy / s.ry, dx / s.rx);
      while (ang < s.a0) ang += 2 * Math.PI;
      if (ang <= s.a1) return true;
    }
  }
  return false;
}

/** Liegt p im Vieleck? */
function inside(p, poly) {
  let yes = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) yes = !yes;
  }
  return yes;
}

function distSeg(p, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const len = dx * dx + dy * dy;
  const t = len ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len)) : 0;
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}
