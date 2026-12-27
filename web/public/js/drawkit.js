// Gemeinsame Bausteine der Zeichenwerkzeuge in patterntools.js, shapetools.js und notetools.js:
// Symbole, Geometrie, Textumbruch und Etiketten. Gezeichnet und getroffen wird in fibtools.js (paint, hit).

export const ICON = (d, extra = '') => `<svg viewBox="0 0 28 28" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${d}${extra}</svg>`;
export const DOT = (x, y) => `<circle cx="${x}" cy="${y}" r="2" fill="currentColor"/>`;
export const FONT = '-apple-system, Segoe UI, sans-serif';
export const EMOJI_FONT = '"Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';

export const dashOf = (d) => (d.style === 'dashed' ? [8, 5] : d.style === 'dotted' ? [2, 4] : []);

// ---------------------------------------------------------------- Geometrie (Pixel)
export const lerp = (p, q, t) => ({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t });
export const mid = (p, q) => lerp(p, q, 0.5);
export const dist = (p, q) => Math.hypot(q.x - p.x, q.y - p.y);
/** Von p in Richtung dir bis sicher über den Rand des Bereichs r hinaus. */
export function far(p, dir, r) {
  const len = Math.hypot(dir.x, dir.y) || 1;
  const reach = Math.abs(p.x) + Math.abs(p.y) + 2 * (r.w + r.h);
  return { x: p.x + (dir.x / len) * reach, y: p.y + (dir.y / len) * reach };
}
/** Schnittpunkt der Geraden a–b und c–d (null: parallel). */
export function crossing(a, b, c, d) {
  const x1 = b.x - a.x, y1 = b.y - a.y, x2 = d.x - c.x, y2 = d.y - c.y;
  const den = x1 * y2 - y1 * x2;
  if (Math.abs(den) < 1e-9) return null;
  const t = ((c.x - a.x) * y2 - (c.y - a.y) * x2) / den;
  return { x: a.x + x1 * t, y: a.y + y1 * t };
}
export function bounds(pts) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of pts) {
    if (p.x < x0) x0 = p.x;
    if (p.x > x1) x1 = p.x;
    if (p.y < y0) y0 = p.y;
    if (p.y > y1) y1 = p.y;
  }
  return { x0, y0, x1, y1 };
}
export const boxPts = (x, y, w, h) => [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }];
/** Ellipse als Linienzug. */
export const ringPts = (cx, cy, rx, ry, n = 72) => Array.from({ length: n }, (_, i) => {
  const t = (i / n) * Math.PI * 2;
  return { x: cx + rx * Math.cos(t), y: cy + ry * Math.sin(t) };
});

// ---------------------------------------------------------------- Farben
const RGB = (c) => {
  const s = String(c || '');
  let m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(s);
  if (m) return m.slice(1, 4).map((x) => parseInt(x, 16));
  m = /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i.exec(s);
  return m ? m.slice(1, 4).map(Number) : null;
};
/** Gut lesbare Schriftfarbe auf der Farbe c. */
export function contrast(c) {
  const v = RGB(c);
  return v && v[0] * 0.299 + v[1] * 0.587 + v[2] * 0.114 > 160 ? '#131722' : '#ffffff';
}
/** Flächen und Schrift für Kästen, passend zum hellen oder dunklen Chart. */
export const boxTheme = (view) => {
  const dark = view.theme.bg === '#000000';
  return { dark, panel: dark ? '#1c1c1e' : '#ffffff', text: dark ? '#ececec' : '#131722', muted: dark ? '#9a9aa0' : '#787b86', line: dark ? '#3a3a3c' : '#d5d8e0' };
};

// ---------------------------------------------------------------- Text
const M = document.createElement('canvas').getContext('2d'); // nur zum Messen
const layouts = new Map();
/** Text auf höchstens max px Breite umbrechen: { lines, w, h, lh }. rows: höchstens so viele Zeilen (Rest „…“). */
export function layoutText(text, size, { max = 260, bold = false, rows = Infinity } = {}) {
  const key = `${size}|${max}|${bold}|${rows}|${text}`;
  const known = layouts.get(key);
  if (known) return known;
  M.font = fontOf(size, bold);
  const wide = (s) => M.measureText(s).width;
  let lines = [];
  for (const para of String(text ?? '').split('\n')) {
    let line = '';
    for (let word of para.match(/\S+\s*|\s+/g) || ['']) {
      if (line && wide((line + word).trimEnd()) > max) {
        lines.push(line.trimEnd());
        line = '';
      }
      // einzelnes Wort länger als eine Zeile (z. B. eine Adresse): mitten im Wort trennen
      while (wide(word.trimEnd()) > max && word.length > 1) {
        let n = word.length - 1;
        while (n > 1 && wide(word.slice(0, n)) > max) n--;
        lines.push(word.slice(0, n));
        word = word.slice(n);
      }
      line += word;
    }
    lines.push(line.trimEnd());
  }
  if (lines.length > rows) {
    lines = lines.slice(0, rows);
    let last = lines[rows - 1];
    while (last && wide(last + ' …') > max) last = last.slice(0, -1);
    lines[rows - 1] = last.trimEnd() + ' …';
  }
  const lh = Math.round(size * 1.35);
  const out = { lines, w: Math.ceil(Math.max(0, ...lines.map(wide))), h: lines.length * lh, lh };
  if (layouts.size > 400) layouts.clear();
  layouts.set(key, out);
  return out;
}
export const fontOf = (size, bold = false) => `${bold ? '600 ' : ''}${size}px ${FONT}`;
/** Umbrochenen Text malen; x = linker Rand, Mitte oder rechter Rand (align), y = Oberkante. */
export function drawText(ctx, lay, x, y, size, col, { bold = false, align = 'left' } = {}) {
  ctx.font = fontOf(size, bold);
  ctx.fillStyle = col;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  lay.lines.forEach((l, i) => ctx.fillText(l, x, y + (i + 0.5) * lay.lh + 0.5));
}
/** Abgerundetes Rechteck als Pfad; r = Radius oder [oben links, oben rechts, unten rechts, unten links]. */
export function roundPath(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

// ---------------------------------------------------------------- Fertige Teile für die Formenlisten
/** Kleines Etikett um (x, y): Buchstabe eines Musters (solid) oder Verhältnis (Rand, Grund in bg). */
export function tag(x, y, s, col, { size = 12, solid = true, bg = '#000' } = {}) {
  return {
    k: 'fn',
    draw(ctx) {
      ctx.font = fontOf(size, true);
      const w = Math.max(ctx.measureText(s).width + 10, size + 8), h = size + 7;
      roundPath(ctx, x - w / 2, y - h / 2, w, h, 5);
      ctx.fillStyle = solid ? col : bg;
      ctx.fill();
      if (!solid) {
        ctx.strokeStyle = col;
        ctx.lineWidth = 1;
        ctx.stroke();
      }
      ctx.fillStyle = solid ? contrast(col) : col;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(s, x, y + 0.5);
    },
  };
}
/** Gestrichelter Rahmen um eine ausgewählte Zeichnung ohne eigene Punkte (Pinselstrich, Emoji …). */
export const frame = (pts, col) => ({
  k: 'fn',
  draw(ctx) {
    ctx.strokeStyle = col;
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.closePath();
    ctx.stroke();
  },
});
