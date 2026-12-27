// Notizen und Bilder auf dem Chart: Notiz, Kursnotiz, Stecknadel, Tabelle, Callout, Kommentar, Preislabel, Wegweiser,
// Flagge, Bild, X-Post, Idee, Emojis, Sticker, Icons. (Der einfache Text steht in drawings.js.)
// Definition wie in shapetools.js, zusätzlich:
//   edit     'text' (Texteditor), 'form' (Einstellungen), 'pick' (Auswahl von Emoji, Sticker, Icon oder Bild)
//   ask      den Inhalt gleich nach dem Setzen eingeben; must: ohne Text verschwindet die Zeichnung wieder
//   pick     Auswahl vor dem Setzen (drawing-edit.js)
//   noColor  hat keine eigene Farbe
// Inhalte (text, cells, title, link, emoji, art, img …) liegen direkt an der Zeichnung, nicht in opts: so landen sie nie in
// „Als Standard speichern“. Bilder liegen verkleinert unter einem eigenen Schlüssel (drawimg.<Kennung>).
import { fmtNum, store } from './util.js';
import { t as tr, locale } from './i18n.js';
import { opt, sizeOf } from './drawing-settings.js';
import { ICON, DOT, dist, boxPts, boxTheme, contrast, layoutText, drawText, fontOf, roundPath, frame } from './drawkit.js';
import { paintIcon, paintSticker, paintEmoji, stickerOf } from './artlib.js';

const BLUE = '#2962ff';
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
/** Zweiter Punkt = Kasten: Griff oben in der Mitte des Kastens (in der Mitte läge er auf dem Text). */
const BOXED = {
  grips: (env) => [env.xy[0], { x: env.xy[1].x, y: env.xy[1].y - boxSize(env).h / 2 }],
  drag({ d, at, ...env }, i, cp, p) {
    if (!i) return { points: [cp, d.points[1]] };
    return { points: [d.points[0], at(p.x, p.y + boxSize({ d, ...env }).h / 2) || cp] };
  },
};
/** Griffe von Emoji, Sticker und Icon: unten rechts Größe, oben Drehung. */
const STAMP = {
  n: 1, snap: false, edit: 'pick',
  grips({ xy: [a], d }) {
    const { w, h } = stampBox(d), turn = turner(a, d);
    return [turn(w / 2 + 7, h / 2 + 7), turn(0, -h / 2 - 28)];
  },
  drag({ xy: [a], d }, i, cp, p) {
    if (i) {
      let ang = (Math.atan2(p.y - a.y, p.x - a.x) * 180) / Math.PI + 90;
      const right = Math.round(ang / 90) * 90;
      if (Math.abs(ang - right) < 4) ang = right; // gerade Lagen rasten ein
      return { opts: { ...d.opts, angle: Math.round(((ang % 360) + 360) % 360) } };
    }
    const { w, h } = stampBox(d);
    return { opts: { ...d.opts, size: Math.round(clamp((opt(d, 'size') * dist(a, p)) / Math.hypot(w / 2 + 7, h / 2 + 7), 14, 800)) } };
  },
};

export const NOTE_TOOLS = {
  note: { n: 1, color: BLUE, edit: 'text', ask: true, must: true, label: tr('Notiz'), icon: ICON('<rect x="4.500" y="4" width="19" height="13" rx="2"/><path d="M8.500 8.500h11M8.500 12.500h7M14 17v4.500"/>', DOT(14, 23.5)) },
  pricenote: { n: 2, color: BLUE, edit: 'text', label: tr('Kursnotiz'), icon: ICON('<rect x="10" y="4" width="14.500" height="9" rx="2"/><path d="M13.500 8.500h7.500M12.500 13L6 21.500"/>', DOT(5, 23)), ...BOXED },
  pin: { n: 1, color: '#f23645', edit: 'text', ask: true, label: tr('Stecknadel'), icon: ICON('<path d="M14 25c-1.200-4.500-7-7.800-7-13.500a7 7 0 0114 0C21 17.200 15.200 20.500 14 25z"/><circle cx="14" cy="11.500" r="2.500"/>') },
  table: { n: 1, snap: false, color: BLUE, edit: 'form', ask: true, label: tr('Tabelle'), icon: ICON('<rect x="4" y="5.500" width="20" height="17" rx="2"/><path d="M4 11.500h20M4 17h20M11 5.500v17M17.500 5.500v17"/>'), init: (d) => { d.cells ||= Array.from({ length: 3 }, () => ['', '', '']); } },
  callout: { n: 2, color: BLUE, edit: 'text', ask: true, must: true, label: tr('Callout'), icon: ICON('<path d="M10 4.500h12.500a2 2 0 012 2v8a2 2 0 01-2 2H15L5 24l4.500-8.500A2 2 0 018 14.500v-8a2 2 0 012-2z"/><path d="M12 8.500h8.500M12 12.500h5"/>'), ...BOXED },
  comment: { n: 1, color: BLUE, edit: 'text', ask: true, must: true, label: tr('Kommentar'), icon: ICON('<path d="M5 23V13a8.500 8.500 0 018.500-8.500h2A8 8 0 0123.500 12.500v2A8.500 8.500 0 0115 23z"/><path d="M10 12h8.500M10 16h5.500"/>') },
  pricelabel: { n: 1, color: BLUE, label: tr('Preislabel'), icon: ICON('<path d="M3.500 14l5-6.500H22.500a2 2 0 012 2v9a2 2 0 01-2 2h-14z"/><path d="M12 14h8.500"/>') },
  signpost: {
    n: 2, color: BLUE, edit: 'text', ask: true, label: tr('Wegweiser'), icon: ICON('<path d="M14 13v11M9.500 24h9"/><path d="M5 5h14.500l4 4-4 4H5z"/>'),
    init: (d) => { d.points[1].time = d.points[0].time; },
    grips: (env) => [env.xy[0], { x: env.xy[0].x, y: env.xy[1].y - boxSize(env).h / 2 }],
    drag({ d, at, ...env }, i, cp, p) { // Fuß: seitlich wandert alles mit; Schild: nur hoch und runter
      const [a, b] = d.points;
      if (!i) return { points: [cp, { ...b, time: cp.time }] };
      const y = at(p.x, p.y + boxSize({ d, ...env }).h / 2);
      return { points: [a, { ...b, time: a.time, price: y ? y.price : cp.price }] };
    },
  },
  flagmark: { n: 1, color: BLUE, label: tr('Flagge'), icon: ICON('<path d="M7 25V4.500"/><path d="M7 5.500c4-2 6.500 1.500 14.500-.5L19 10.500l2.500 5.500c-8 2-10.500-1.500-14.500.5" fill="currentColor" fill-opacity=".22"/>') },
  image: {
    n: 1, snap: false, pick: 'image', edit: 'pick', noColor: true, label: tr('Bild'), icon: ICON('<rect x="4" y="5.500" width="20" height="17" rx="2"/><circle cx="9.500" cy="11" r="1.800"/><path d="M4.500 20l6-5.500 4 3.500 4-4.500 5 5"/>'),
    grips({ xy: [a], d }) {
      const { w, h } = stampBox(d);
      return boxPts(a.x - w / 2, a.y - h / 2, w, h);
    },
    drag: ({ xy: [a], d }, i, cp, p) => ({ opts: { ...d.opts, size: Math.round(clamp(Math.max(Math.abs(p.x - a.x), Math.abs(p.y - a.y) / (d.ratio || 1)) * 2, 24, 2400)) } }),
  },
  xpost: { n: 1, edit: 'form', ask: true, noColor: true, label: tr('X-Post'), icon: ICON('<rect x="4" y="4" width="20" height="20" rx="4"/><path d="M9.500 9l9 10M18.500 9l-9 10"/>') },
  idea: { n: 1, edit: 'form', ask: true, noColor: true, label: tr('Idee'), icon: ICON('<path d="M10.500 20h7M11.500 23.500h5M10.500 17a7.500 7.500 0 117 0c-.6.500-1 1.200-1 2h-5c0-.8-.4-1.500-1-2z"/><path d="M11.500 11.500l2.500 2 2.500-2"/>') },
  emoji: { ...STAMP, pick: 'emoji', noColor: true, label: tr('Emojis'), icon: ICON('<circle cx="14" cy="14" r="10"/><path d="M9.500 16.500c2 3.300 7 3.300 9 0"/>', '<circle cx="10.500" cy="11.500" r="1.300" fill="currentColor"/><circle cx="17.500" cy="11.500" r="1.300" fill="currentColor"/>') },
  sticker: { ...STAMP, pick: 'sticker', noColor: true, label: tr('Sticker'), icon: ICON('<path d="M8 4.500h12A3.500 3.500 0 0123.500 8v8L16 23.500H8A3.500 3.500 0 014.500 20V8A3.500 3.500 0 018 4.500z"/><path d="M23.500 16H19a3 3 0 00-3 3v4.500"/>') },
  iconmark: { ...STAMP, pick: 'icon', color: BLUE, label: tr('Icons'), icon: ICON('<path d="M9 4.500l1.700 3.400 3.800.5-2.700 2.700.6 3.800L9 13.100l-3.400 1.800.6-3.800-2.700-2.700 3.800-.5z"/><path d="M21 14.500c1.700-1.200 3.500 0 3.500 1.700 0 2.200-3.500 4.300-3.500 4.300s-3.500-2.100-3.500-4.300c0-1.700 1.800-2.900 3.500-1.700zM16.500 5.500h7v5h-7zM5.500 19l3 5h-6z"/>') },
};

// ---------------------------------------------------------------- Bilder
const images = new Map(); // Kennung -> { img, ok }
let imageReady = () => {};
/** fn wird aufgerufen, sobald ein Bild geladen ist (neu zeichnen). */
export const onImageReady = (fn) => { imageReady = fn; };
export const imageKey = (id) => 'drawimg.' + id;
function imageOf(id) {
  const known = images.get(id);
  if (known) return known.ok ? known.img : null;
  const src = store.get(imageKey(id), null);
  if (typeof src !== 'string' || !/^data:image\/(png|jpeg|webp|gif);base64,/.test(src)) return null; // (noch) nicht da
  const e = { img: new Image(), ok: false };
  images.set(id, e);
  e.img.onload = () => {
    e.ok = true;
    imageReady();
  };
  e.img.src = src;
  return null;
}

// ---------------------------------------------------------------- Größen
/** Emoji, Sticker, Icon, Bild: Kasten in px (ungedreht). */
function stampBox(d) {
  const s = opt(d, 'size');
  if (d.type === 'image') return { w: s, h: s * (d.ratio || 0.66) };
  if (d.type === 'sticker') {
    const k = stickerOf(d.art);
    return { w: s, h: k ? (s * k.h) / k.w : s };
  }
  return d.type === 'emoji' ? { w: s * 1.24, h: s * 1.24 } : { w: s, h: s };
}
/** Punkt neben der Mitte a, mitgedreht. */
const turner = (a, d) => {
  const t = ((opt(d, 'angle') || 0) * Math.PI) / 180, c = Math.cos(t), s = Math.sin(t);
  return (x, y) => ({ x: a.x + x * c - y * s, y: a.y + x * s + y * c });
};
const PAD = 10;
const words = (d) => d.text || tr('Text');
/** Emoji auf dem Wegweiser ('' = keins). */
const faceOf = (d) => d.emoji ?? '📍';
/** Kasten von Callout, Kursnotiz und Wegweiser. */
function boxSize({ d, digits }) {
  const size = sizeOf(d);
  if (d.type === 'pricenote') {
    const price = layoutText(fmtNum(d.points[0].price, digits), size, { bold: true });
    const own = d.text ? layoutText(d.text, size) : null;
    return { size, price, own, w: Math.max(price.w, own?.w || 0) + PAD * 2, h: price.h + (own ? own.h + 2 : 0) + 10 };
  }
  if (d.type === 'signpost') {
    const lay = d.text ? layoutText(d.text, size, { bold: true }) : null, face = faceOf(d) ? size * 1.5 : 0;
    if (!lay) return { size, lay, face, w: size * 2.4, h: size * 2.4 };
    return { size, lay, face, w: lay.w + PAD * 2 + (face ? face + 4 : 0), h: Math.max(lay.h, face) + 10 };
  }
  const lay = layoutText(words(d), size);
  return { size, lay, w: Math.max(lay.w, 18) + PAD * 2, h: lay.h + 12 };
}

/** Fertig gemalte Sticker als Bild behalten: Schatten und Ränder bei jedem Bild neu zu rechnen wäre zu langsam. */
const bitmaps = new Map();
function stickerBitmap(ctx, id, w) {
  const k = stickerOf(id);
  if (!k) return null;
  const px = Math.max(48, Math.ceil((w * ctx.getTransform().a) / 48) * 48); // Breite im Bild, in Stufen
  const key = id + '|' + px;
  let c = bitmaps.get(key);
  if (!c) {
    if (bitmaps.size > 80) bitmaps.clear();
    const turn = (Math.abs(k.turn || 0) * Math.PI) / 180, rim = 28 * (px / k.w);
    const h = (px * k.h) / k.w;
    c = document.createElement('canvas');
    c.width = Math.ceil(px * Math.cos(turn) + h * Math.sin(turn) + rim);
    c.height = Math.ceil(px * Math.sin(turn) + h * Math.cos(turn) + rim);
    const x = c.getContext('2d');
    x.translate(c.width / 2, c.height / 2);
    paintSticker(x, id, px);
    bitmaps.set(key, c);
  }
  return { c, k: w / px };
}

const dateText = (s) => (/^\d{4}-\d\d-\d\d$/.test(s || '') ? new Date(s + 'T12:00:00').toLocaleDateString(locale, { day: 'numeric', month: 'long', year: 'numeric' }) : s || '');
/** Adresse einer Karte, wenn es eine normale Webadresse ist. */
export const linkOf = (d) => (/^https?:\/\/[^\s]+$/i.test(d?.link || '') ? d.link : '');

/** Formen in Pixeln. env: { view, r, xy, d, digits, sel (ausgewählt), hot (ausgewählt oder unter der Maus) } */
export function noteShapes(env) {
  const { view, r, xy, d, digits } = env;
  const [a, b] = xy;
  const out = [];
  const th = boxTheme(view), col = d.color, on = contrast(col);
  const add = (draw) => out.push({ k: 'fn', draw });
  const hot = (pts, pad = 4) => out.push({ k: 'hot', pts, pad });
  const seen = a.x > -4 && a.x < r.w + 4;
  /** Kasten im sichtbaren Bereich halten, solange der Punkt selbst zu sehen ist. */
  const keep = (x, w) => (seen ? clamp(x, 4, Math.max(4, r.w - w - 4)) : x);
  const dot = (ctx, p, rad = 3.5) => {
    ctx.beginPath();
    ctx.arc(p.x, p.y, rad, 0, Math.PI * 2);
    ctx.fillStyle = col;
    ctx.fill();
  };
  const line = (ctx, p, q, w = 1.5, c = col) => {
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(q.x, q.y);
    ctx.lineWidth = w;
    ctx.strokeStyle = c;
    ctx.stroke();
  };
  const box = (ctx, x, y, w, h, fill, border, rad = 8) => {
    roundPath(ctx, x, y, w, h, rad);
    ctx.fillStyle = fill;
    ctx.fill();
    if (border) {
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = border;
      ctx.stroke();
    }
  };
  /** Kasten über (true) oder unter dem Punkt? Automatisch: unter die Kerze, wenn der Punkt an ihrem Tief sitzt. */
  const above = () => {
    const side = opt(d, 'side');
    if (side === 'up' || side === 'down') return side === 'up';
    const l = view.timeToLogical(d.points[0].time), bar = l == null ? null : view.barAtLogical(l);
    return !(bar && d.points[0].price <= bar.low + (bar.high - bar.low) * 0.25);
  };

  switch (d.type) {
    case 'note': {
      const { size, lay, w, h } = boxSize(env);
      const up = above(), stem = 20, x = keep(a.x - w / 2, w), y = up ? a.y - stem - h : a.y + stem;
      const foot = { x: clamp(a.x, x + 12, x + w - 12), y: up ? y + h : y };
      add((ctx) => {
        line(ctx, a, foot);
        dot(ctx, a);
        box(ctx, x, y, w, h, th.panel, col);
        drawText(ctx, lay, x + PAD, y + 6, size, d.text ? th.text : th.muted);
      });
      hot(boxPts(x, y, w, h));
      hot(boxPts(a.x - 5, Math.min(a.y, foot.y), 10, stem));
      break;
    }

    case 'comment': {
      const { size, lay, w, h } = boxSize(env);
      const left = a.x + w > r.w - 4 && a.x - w > 0; // rechts kein Platz: Kasten nach links
      const x = left ? a.x - w : a.x, y = a.y - h, R = Math.min(12, h / 2);
      add((ctx) => {
        box(ctx, x, y, w, h, col, null, left ? [R, R, 0, R] : [R, R, R, 0]);
        ctx.globalAlpha = d.text ? 1 : 0.6;
        drawText(ctx, lay, x + PAD, y + 6, size, on);
      });
      hot(boxPts(x, y, w, h));
      break;
    }

    case 'callout': {
      const { size, lay, w, h } = boxSize(env);
      const x = b.x - w / 2, y = b.y - h / 2, L = dist(a, b);
      const outside = a.x < x || a.x > x + w || a.y < y || a.y > y + h;
      const n = Math.min(11, h * 0.42, w * 0.3);
      const tail = outside && L > 1 ? [{ x: b.x - ((b.y - a.y) / L) * n, y: b.y + ((b.x - a.x) / L) * n }, a, { x: b.x + ((b.y - a.y) / L) * n, y: b.y - ((b.x - a.x) / L) * n }] : null;
      add((ctx) => {
        if (tail) {
          ctx.beginPath();
          tail.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
          ctx.closePath();
          ctx.fillStyle = col;
          ctx.fill();
        }
        box(ctx, x, y, w, h, col);
        ctx.globalAlpha = d.text ? 1 : 0.6;
        drawText(ctx, lay, x + PAD, y + 6, size, on);
      });
      hot(boxPts(x, y, w, h));
      if (tail) hot(tail);
      break;
    }

    case 'pricenote': {
      const { size, price, own, w, h } = boxSize(env);
      const x = b.x - w / 2, y = b.y - h / 2;
      add((ctx) => {
        line(ctx, a, b);
        dot(ctx, a);
        box(ctx, x, y, w, h, col);
        drawText(ctx, price, b.x, y + 5, size, on, { bold: true, align: 'center' });
        if (own) drawText(ctx, own, own.lines.length > 1 ? x + PAD : b.x, y + 7 + price.h, size, on, { align: own.lines.length > 1 ? 'left' : 'center' });
      });
      out.push({ k: 'line', pts: [a, b], w: 2 });
      hot(boxPts(x, y, w, h));
      break;
    }

    case 'pricelabel': {
      const size = sizeOf(d), lay = layoutText(fmtNum(d.points[0].price, digits), size, { bold: true });
      const w = lay.w + 16, h = lay.h + 8, tip = 9, left = a.x + tip + w > r.w && a.x - tip - w > 0, k = left ? -1 : 1;
      const x = left ? a.x - tip - w : a.x + tip;
      add((ctx) => {
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(a.x + k * (tip + 3), a.y - h * 0.36);
        ctx.lineTo(a.x + k * (tip + 3), a.y + h * 0.36);
        ctx.closePath();
        ctx.fillStyle = col;
        ctx.fill();
        box(ctx, x, a.y - h / 2, w, h, col, null, 5);
        drawText(ctx, lay, x + 8, a.y - h / 2 + 4, size, on, { bold: true });
      });
      hot(boxPts(Math.min(a.x, x), a.y - h / 2, w + tip, h));
      break;
    }

    case 'signpost': {
      const { size, lay, face, w, h } = boxSize(env);
      const x = a.x - w / 2, y = b.y - h / 2;
      add((ctx) => {
        line(ctx, a, { x: a.x, y: b.y }, 2);
        dot(ctx, a);
        if (!lay) {
          ctx.beginPath();
          ctx.arc(a.x, b.y, w / 2, 0, Math.PI * 2);
          ctx.fillStyle = th.panel;
          ctx.fill();
          ctx.lineWidth = 2;
          ctx.strokeStyle = col;
          ctx.stroke();
          ctx.translate(a.x, b.y);
          if (face) paintEmoji(ctx, faceOf(d), size * 1.35);
          return;
        }
        box(ctx, x, y, w, h, col, null, Math.min(10, h / 2));
        drawText(ctx, lay, x + PAD + (face ? face + 4 : 0), y + (h - lay.h) / 2, size, on, { bold: true });
        if (face) {
          ctx.translate(x + PAD + face / 2 - 2, b.y);
          paintEmoji(ctx, faceOf(d), size * 1.2);
        }
      });
      out.push({ k: 'line', pts: [a, { x: a.x, y: b.y }], w: 2 });
      hot(boxPts(x, y, w, h));
      break;
    }

    case 'flagmark': {
      const H = sizeOf(d), fw = H * 0.72, fh = H * 0.46, x = a.x, y = a.y - H;
      add((ctx) => {
        line(ctx, a, { x, y: y - 1 }, 2);
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.bezierCurveTo(x + fw * 0.35, y - fh * 0.28, x + fw * 0.6, y + fh * 0.28, x + fw, y);
        ctx.lineTo(x + fw * 0.86, y + fh * 0.5);
        ctx.lineTo(x + fw, y + fh);
        ctx.bezierCurveTo(x + fw * 0.6, y + fh * 1.28, x + fw * 0.35, y + fh * 0.72, x, y + fh);
        ctx.closePath();
        ctx.fillStyle = col;
        ctx.fill();
      });
      hot(boxPts(x - 4, y - 4, fw + 6, H + 4));
      if (env.sel) out.push(frame(boxPts(x - 6, y - 8, fw + 12, H + 14), BLUE));
      break;
    }

    case 'pin': {
      const H = sizeOf(d), R = H * 0.36, cy = a.y - H + R;
      add((ctx) => {
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.bezierCurveTo(a.x - H * 0.08, a.y - H * 0.24, a.x - R, cy + R * 0.95, a.x - R, cy);
        ctx.arc(a.x, cy, R, Math.PI, 0);
        ctx.bezierCurveTo(a.x + R, cy + R * 0.95, a.x + H * 0.08, a.y - H * 0.24, a.x, a.y);
        ctx.closePath();
        ctx.fillStyle = col;
        ctx.fill();
        ctx.lineWidth = 1;
        ctx.strokeStyle = th.dark ? 'rgba(255,255,255,.55)' : 'rgba(0,0,0,.25)';
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(a.x, cy, R * 0.4, 0, Math.PI * 2);
        ctx.fillStyle = '#fff';
        ctx.fill();
      });
      hot(boxPts(a.x - R, a.y - H, R * 2, H));
      if (d.text && (env.hot || d.draft)) { // Text nur, solange die Nadel ausgewählt oder die Maus darüber ist
        const size = 13, lay = layoutText(d.text, size), w = lay.w + PAD * 2, h = lay.h + 12;
        const x = keep(a.x - w / 2, w), top = a.y - H - 8 - h, y = top < 4 ? a.y + 8 : top;
        add((ctx) => {
          box(ctx, x, y, w, h, th.panel, col);
          drawText(ctx, lay, x + PAD, y + 6, size, th.text);
        });
      }
      break;
    }

    case 'table': {
      const T = tableLayout(d), { x, y } = tableAt(d, a, r);
      const head = opt(d, 'header') !== false;
      add((ctx) => {
        box(ctx, x, y, T.w, T.h, th.panel, null, 6);
        ctx.save();
        roundPath(ctx, x, y, T.w, T.h, 6);
        ctx.clip();
        if (head) {
          ctx.fillStyle = col;
          ctx.fillRect(x, y, T.w, T.rows[0]);
        }
        let cy = y;
        T.cells.forEach((row, ri) => {
          let cx = x;
          row.forEach((lay, ci) => {
            if (lay) drawText(ctx, lay, cx + 8, cy + (T.rows[ri] - lay.h) / 2, T.size, head && !ri ? on : th.text, { bold: head && !ri });
            cx += T.cols[ci];
          });
          cy += T.rows[ri];
        });
        ctx.restore();
        ctx.lineWidth = 1;
        ctx.strokeStyle = th.line;
        ctx.beginPath();
        let gx = x, gy = y;
        for (const w of T.cols.slice(0, -1)) { gx += w; ctx.moveTo(Math.round(gx) + 0.5, y); ctx.lineTo(Math.round(gx) + 0.5, y + T.h); }
        for (const h of T.rows.slice(0, -1)) { gy += h; ctx.moveTo(x, Math.round(gy) + 0.5); ctx.lineTo(x + T.w, Math.round(gy) + 0.5); }
        ctx.stroke();
        roundPath(ctx, x, y, T.w, T.h, 6);
        ctx.strokeStyle = head ? col : th.muted;
        ctx.stroke();
      });
      hot(boxPts(x, y, T.w, T.h));
      if (env.sel) out.push(frame(boxPts(x - 5, y - 5, T.w + 10, T.h + 10), BLUE));
      break;
    }

    case 'xpost':
    case 'idea': {
      const W = Math.min(300, Math.max(200, r.w - 24)), size = sizeOf(d), inner = W - 28, post = d.type === 'xpost';
      const title = post ? null : layoutText(d.title || tr('Titel der Idee'), size + 2, { max: inner, bold: true, rows: 3 });
      const empty = post ? tr('Link zu einem Post auf X einfügen (Zahnrad in der Leiste).') : '';
      const body = d.text || empty ? layoutText(d.text || empty, size, { max: inner, rows: 12 }) : null;
      const small = Math.max(11, size - 2);
      const side = { long: ['▲ Long', '#089981'], short: ['▼ Short', '#f23645'], neutral: [tr('Neutral'), '#787b86'] }[d.side || 'long'];
      const foot = post ? dateText(d.when) : linkOf(d).replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '');
      const head = post ? 40 : title.h + 26;
      const h = 14 + head + (body ? body.h + 8 : 0) + (foot ? small + 10 : 0) + 6;
      const left = a.x + 14 + W > r.w - 4 && a.x - 14 - W > 0, below = a.y - 14 - h < 0 && a.y + 14 + h < r.h;
      const x = left ? a.x - 14 - W : a.x + 14, y = below ? a.y + 14 : a.y - 14 - h;
      add((ctx) => {
        line(ctx, a, { x: left ? x + W - 8 : x + 8, y: below ? y + 8 : y + h - 8 }, 1.5, th.muted);
        ctx.beginPath();
        ctx.arc(a.x, a.y, 3.5, 0, Math.PI * 2);
        ctx.fillStyle = th.muted;
        ctx.fill();
        box(ctx, x, y, W, h, th.panel, th.line, 12);
        let cy = y + 14;
        if (post) {
          const name = d.author || 'X';
          ctx.beginPath();
          ctx.arc(x + 14 + 16, cy + 16, 16, 0, Math.PI * 2);
          ctx.fillStyle = hue(d.handle || name);
          ctx.fill();
          ctx.font = fontOf(15, true);
          ctx.fillStyle = '#fff';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText([...name][0].toUpperCase(), x + 30, cy + 16.5);
          drawText(ctx, layoutText(name, 14, { max: inner - 70, bold: true, rows: 1 }), x + 54, cy - 2, 14, th.text, { bold: true });
          if (d.handle) drawText(ctx, layoutText('@' + d.handle, 12, { max: inner - 70, rows: 1 }), x + 54, cy + 17, 12, th.muted);
          line(ctx, { x: x + W - 27, y: cy + 3 }, { x: x + W - 15, y: cy + 17 }, 2, th.text);
          line(ctx, { x: x + W - 15, y: cy + 3 }, { x: x + W - 27, y: cy + 17 }, 2, th.text);
        } else {
          ctx.font = fontOf(12, true);
          const bw = ctx.measureText(side[0]).width + 14;
          box(ctx, x + 14, cy, bw, 19, side[1], null, 5);
          drawText(ctx, layoutText(side[0], 12, { bold: true }), x + 21, cy + 1.5, 12, '#fff', { bold: true });
          drawText(ctx, title, x + 14, cy + 24, size + 2, th.text, { bold: true });
        }
        cy += head + 2;
        if (body) {
          drawText(ctx, body, x + 14, cy, size, d.text ? th.text : th.muted);
          cy += body.h + 8;
        }
        if (foot) drawText(ctx, layoutText(foot, small, { max: inner, rows: 1 }), x + 14, cy, small, th.muted);
      });
      hot(boxPts(x, y, W, h));
      if (env.sel) out.push(frame(boxPts(x - 5, y - 5, W + 10, h + 10), BLUE));
      break;
    }

    case 'image':
    case 'emoji':
    case 'sticker':
    case 'iconmark': {
      const { w, h } = stampBox(d), turn = turner(a, d), ang = ((opt(d, 'angle') || 0) * Math.PI) / 180;
      const reach = Math.hypot(w, h) / 2 + 20;
      if (a.x < -reach || a.x > r.w + reach || a.y < -reach || a.y > r.h + reach) break;
      const img = d.type === 'image' ? imageOf(d.img) : null;
      add((ctx) => {
        if (d.draft) ctx.globalAlpha = 0.6; // schwebt noch unter dem Zeiger
        ctx.translate(a.x, a.y);
        ctx.rotate(ang);
        if (d.type === 'emoji') paintEmoji(ctx, d.emoji, opt(d, 'size'));
        else if (d.type === 'iconmark') paintIcon(ctx, d.art, w, col);
        else if (d.type === 'sticker') {
          const s = stickerBitmap(ctx, d.art, w);
          if (s) ctx.drawImage(s.c, (-s.c.width * s.k) / 2, (-s.c.height * s.k) / 2, s.c.width * s.k, s.c.height * s.k);
        } else if (img) {
          ctx.globalAlpha *= clamp(opt(d, 'opacity') / 100, 0.05, 1);
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(img, -w / 2, -h / 2, w, h);
        } else { // Bild (noch) nicht da
          box(ctx, -w / 2, -h / 2, w, h, th.panel, th.line);
          drawText(ctx, layoutText(tr('Bild'), 13), 0, -9, 13, th.muted, { align: 'center' });
        }
      });
      const pts = [turn(-w / 2, -h / 2), turn(w / 2, -h / 2), turn(w / 2, h / 2), turn(-w / 2, h / 2)];
      hot(pts, 3);
      if (env.sel) {
        const g = d.type === 'image' ? 0 : 7;
        out.push(frame([turn(-w / 2 - g, -h / 2 - g), turn(w / 2 + g, -h / 2 - g), turn(w / 2 + g, h / 2 + g), turn(-w / 2 - g, h / 2 + g)], BLUE));
        if (d.type !== 'image') add((ctx) => line(ctx, turn(0, -h / 2 - g), turn(0, -h / 2 - 28), 1, BLUE));
      }
      break;
    }
  }
  return out;
}

/** Ruhige Farbe für das Kürzel eines Kontos (immer dieselbe). */
const hue = (s) => ['#2962ff', '#089981', '#9c27b0', '#ff9800', '#e91e63', '#00838f'][[...s].reduce((n, c) => (n * 31 + c.codePointAt(0)) >>> 0, 7) % 6];

// ---------------------------------------------------------------- Tabelle
function tableLayout(d) {
  const size = sizeOf(d) - 1, head = opt(d, 'header') !== false;
  const src = d.cells?.length ? d.cells : [['']];
  const n = Math.max(...src.map((row) => row.length), 1);
  const cells = src.map((row, ri) => Array.from({ length: n }, (_, ci) => (row[ci] ? layoutText(row[ci], size, { max: 200, bold: head && !ri }) : null)));
  const cols = Array.from({ length: n }, (_, ci) => Math.max(54, ...cells.map((row) => (row[ci]?.w || 0) + 16)));
  const rows = cells.map((row) => Math.max(size * 1.35 + 10, ...row.map((c) => (c?.h || 0) + 10)));
  return { size, cells, cols, rows, w: cols.reduce((s, v) => s + v, 0), h: rows.reduce((s, v) => s + v, 0) };
}
/** Linke obere Ecke: am Punkt im Chart oder fest am Bildschirm (d.pos = Anteil der freien Fläche). */
function tableAt(d, a, r) {
  if (!opt(d, 'fixed') || !d.pos) return { x: a.x, y: a.y };
  const { w, h } = tableLayout(d);
  return { x: d.pos.x * Math.max(0, r.w - w), y: d.pos.y * Math.max(0, r.h - h) };
}
/** „Am Bildschirm festhalten“ umgeschaltet: die Tabelle bleibt, wo sie gerade ist. */
export function dockTable(d, view) {
  if (d.type !== 'table') return;
  const fixed = !!opt(d, 'fixed');
  if (fixed === !!d.pos) return;
  const r = view.mainPaneRect(), { w, h } = tableLayout(d);
  if (fixed) {
    const a = view.toXY(d.points[0]);
    if (a) d.pos = { x: clamp(a.x / Math.max(1, r.w - w), 0, 1), y: clamp(a.y / Math.max(1, r.h - h), 0, 1) };
  } else {
    const p = view.fromXY(d.pos.x * Math.max(0, r.w - w), d.pos.y * Math.max(0, r.h - h), false);
    delete d.pos;
    if (p) d.points = [{ time: p.time, price: p.price }];
  }
}
/** Feste Tabelle um dx/dy Pixel verschieben: neue Lage. */
export function moveTable(d, view, pos, dx, dy) {
  const r = view.mainPaneRect(), { w, h } = tableLayout(d);
  return { x: clamp(pos.x + dx / Math.max(1, r.w - w), 0, 1), y: clamp(pos.y + dy / Math.max(1, r.h - h), 0, 1) };
}
