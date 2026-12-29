// Einstellungen der Zeichenwerkzeuge: Standard-Level, Eingaben je Werkzeug, Sichtbarkeit je Zeitrahmen
// und der Dialog dazu (Eingaben / Stil / Koordinaten / Sichtbarkeit).
import { t } from './i18n.js';
import { store } from './util.js';
import { openTabDialog } from './tabdialog.js';
import { pickArt, artHtml, wireXPost } from './drawing-edit.js';

// ---------------------------------------------------------------- Sichtbarkeit je Zeitrahmen
export const TF_GROUPS = [['min', 'Minuten'], ['hour', 'Stunden'], ['day', 'Tage'], ['week', 'Wochen'], ['month', 'Monate']];
export function tfGroup(tf) {
  if (/^\d*D$/.test(tf)) return 'day'; // auch 2D, 3W, 6M …
  if (/^\d*W$/.test(tf)) return 'week';
  if (/^\d*M$/.test(tf)) return 'month';
  if (/S$/.test(tf)) return 'min'; // Sekunden wie Minuten
  const n = parseInt(tf, 10);
  return n >= 60 ? 'hour' : 'min';
}
export const visibleOn = (d, tf) => !d.vis || d.vis[tfGroup(tf)] !== false;

// ---------------------------------------------------------------- Level
const C = {
  grey: '#787b86', red: '#f23645', orange: '#ff9800', green: '#4caf50', teal: '#089981', cyan: '#00bcd4',
  blue: '#2962ff', purple: '#9c27b0', pink: '#e91e63',
};
const L = (v, color, on = true) => ({ v, color, on });
const FIB_STD = [L(0, C.grey, false), L(0.236, C.red), L(0.382, C.orange), L(0.5, C.green), L(0.618, C.teal), L(0.786, C.cyan), L(1, C.grey)];
const SEQ_COL = [C.red, C.orange, C.green, C.teal, C.cyan, C.blue, C.purple, C.pink];
export const LEVELS = {
  fib: [...FIB_STD, L(1.618, C.blue), L(2.618, C.red, false), L(3.618, C.purple, false), L(4.236, C.pink, false)],
  fibext: [L(0, C.grey, false), L(0.382, C.orange), L(0.618, C.teal), L(1, C.grey), L(1.272, C.cyan), L(1.618, C.blue), L(2, C.purple, false), L(2.618, C.red), L(3.618, C.purple, false), L(4.236, C.pink, false)],
  fibchannel: [...FIB_STD, L(1.618, C.blue), L(2.618, C.red, false)],
  fibtime: [0, 1, 2, 3, 5, 8, 13, 21, 34, 55, 89, 144].map((v, i) => L(v, SEQ_COL[i % SEQ_COL.length])),
  fibtrendtime: [L(0, C.grey), L(0.382, C.orange), L(0.5, C.green), L(0.618, C.teal), L(1, C.grey), L(1.382, C.red), L(1.618, C.blue), L(2, C.purple), L(2.618, C.red), L(3, C.purple, false), L(3.618, C.purple), L(4.236, C.pink)],
  fibfan: [L(0, C.grey), L(0.25, C.orange), L(0.382, C.orange), L(0.5, C.green), L(0.618, C.teal), L(0.75, C.cyan), L(1, C.grey)],
  fibcircles: [L(0.236, C.red), L(0.382, C.orange), L(0.5, C.green), L(0.618, C.teal), L(0.786, C.cyan), L(1, C.grey), L(1.618, C.blue), L(2.618, C.red)],
  fibarcs: [L(0.236, C.red), L(0.382, C.orange), L(0.5, C.green), L(0.618, C.teal), L(0.786, C.cyan), L(1, C.grey)],
  fibwedge: [L(0.236, C.red), L(0.382, C.orange), L(0.5, C.green), L(0.618, C.teal), L(0.786, C.cyan), L(1, C.grey)],
  pitchfan: [L(0, C.grey), L(0.236, C.red), L(0.382, C.orange), L(0.5, C.green), L(0.618, C.teal), L(0.786, C.cyan), L(1, C.grey)],
  gannbox: [L(0, C.grey), L(0.25, C.orange), L(0.382, C.orange), L(0.5, C.green), L(0.618, C.teal), L(0.75, C.cyan), L(1, C.grey)],
  gannsquare: [L(0, C.grey), L(0.25, C.orange), L(0.382, C.orange), L(0.5, C.green), L(0.618, C.teal), L(0.75, C.cyan), L(1, C.grey)],
  gannfixed: [L(0, C.grey), L(0.25, C.orange), L(0.382, C.orange), L(0.5, C.green), L(0.618, C.teal), L(0.75, C.cyan), L(1, C.grey)],
  // Pitchforks: Abstand der Linien von der Mittellinie (1 = durch Punkt 2 und 3)
  pitchfork: [L(0.25, C.orange, false), L(0.382, C.orange, false), L(0.5, C.teal), L(0.618, C.green, false), L(0.75, C.cyan, false), L(1, C.blue), L(1.5, C.purple, false), L(1.75, C.pink, false), L(2, C.red, false)],
  // Gann-Fächer: Steigung relativ zum 1×1 (0,125 = 1×8 … 8 = 8×1)
  gannfan: [L(0.125, C.red), L(0.25, C.orange), L(1 / 3, C.green), L(0.5, C.teal), L(1, C.blue), L(2, C.cyan), L(3, C.green), L(4, C.orange), L(8, C.red)],
};
for (const k of ['schiff', 'schiffmod', 'insidefork']) LEVELS[k] = LEVELS.pitchfork;
/** Eingeschaltete Level einer Zeichnung: [{ v, color }]. */
export const levelsOf = (d) => (d.levels || LEVELS[d.type] || []).filter((l) => l.on !== false);
export const gannName = (r) => (r >= 1 ? `${+r.toFixed(2)}×1` : `1×${+(1 / r).toFixed(2)}`);

// ---------------------------------------------------------------- Eingaben je Werkzeug
const SOURCES = [['close', 'Schluss'], ['hlc3', '(H+T+S)/3'], ['ohlc4', '(E+H+T+S)/4'], ['hl2', '(H+T)/2'], ['open', 'Eröffnung']];
// Volumenprofile: Zeilen immer als „Preisschritte je Zeile“ (keine Auswahl mehr)
const VP_VOLUME = [['updown', 'Kauf/Verkauf'], ['total', 'Gesamt'], ['delta', 'Delta']];
// Fester Bereich
const PROFILE = [
  { key: 'rowSize', label: 'Preisschritte je Zeile', type: 'number', def: 24, min: 1, max: 100000, step: 1 },
  { key: 'volume', label: 'Volumen', type: 'select', def: 'updown', options: VP_VOLUME },
  { key: 'valueArea', label: 'Value-Area-Volumen (%)', type: 'number', def: 70, min: 1, max: 100, step: 1 },
  { key: 'extendRight', label: 'POC nach rechts verlängern', type: 'bool', def: true },
  { key: 'showVA', label: 'Value Area hervorheben', type: 'bool', def: true },
];
// Verankert: eigene Liste, ohne Value Area / VAH / VAL
const AV_PROFILE = [
  { key: 'rowSize', label: 'Preisschritte je Zeile', type: 'number', def: 24, min: 1, max: 100000, step: 1 },
  { key: 'volume', label: 'Volumen', type: 'select', def: 'updown', options: VP_VOLUME },
  { key: 'extendRight', label: 'POC nach rechts verlängern', type: 'bool', def: true },
];
/** Zeile „Schalter + Farbe + Linienstärke“ (wie VAH / VAL / POC). */
const LINE_ROW = (k, label, on, color, w) => ({
  type: 'row', label, fields: [
    { key: 'show' + k, type: 'bool', def: on },
    { key: k[0].toLowerCase() + k.slice(1) + 'Color', type: 'color', def: color },
    { key: k[0].toLowerCase() + k.slice(1) + 'Width', type: 'width', def: w },
  ],
});
const PROFILE_STYLE = [
  { key: 'showProfile', label: 'Volumenprofil', type: 'bool', def: true },
  { type: 'row', label: 'Werte', fields: [{ key: 'showValues', type: 'bool', def: false }, { key: 'valuesColor', type: 'color', def: '#787b86' }] },
  { key: 'widthPct', label: 'Breite (% des Bereichs)', type: 'number', def: 40, min: 5, max: 100, step: 1 },
  { key: 'placement', label: 'Platzierung', type: 'select', def: 'left', options: [['left', 'Links'], ['right', 'Rechts']] },
  { key: 'upColor', label: 'Kaufvolumen', type: 'color', def: '#089981' },
  { key: 'downColor', label: 'Verkaufsvolumen', type: 'color', def: '#f23645' },
  { key: 'vaUpColor', label: 'Value Area Kauf', type: 'color', def: '#26a69a' },
  { key: 'vaDownColor', label: 'Value Area Verkauf', type: 'color', def: '#ef5350' },
  { key: 'opacity', label: 'Deckkraft Balken (%)', type: 'number', def: 45, min: 5, max: 100, step: 5 },
  LINE_ROW('VAH', 'VAH', true, '#ffeb3b', 1),
  LINE_ROW('VAL', 'VAL', true, '#ffeb3b', 1),
  LINE_ROW('Poc', 'POC', true, '#f23645', 2),
  LINE_ROW('DevPoc', 'Entwickelnder POC', false, '#787b86', 1),
  LINE_ROW('DevVA', 'Entwickelnde VA', false, '#00bcd4', 1),
];
// Verankertes Profil: eigene Liste (unabhängig vom festen Bereich), ohne Value Area / VAH / VAL.
// Standard: beim Anker, Balken wachsen von links nach rechts.
const AV_PROFILE_STYLE = [
  { key: 'showProfile', label: 'Volumenprofil', type: 'bool', def: true },
  { type: 'row', label: 'Werte', fields: [{ key: 'showValues', type: 'bool', def: false }, { key: 'valuesColor', type: 'color', def: '#787b86' }] },
  { key: 'widthPct', label: 'Breite (%)', type: 'number', def: 30, min: 5, max: 100, step: 1 },
  { key: 'dock', label: 'Am Chartrand kleben', type: 'select', def: 'none', options: [['none', 'Nein (beim Anker)'], ['left', 'Links'], ['right', 'Rechts']] },
  { key: 'placement', label: 'Platzierung (ohne Kleben)', type: 'select', def: 'left', options: [['left', 'Links'], ['right', 'Rechts']] },
  { key: 'upColor', label: 'Kaufvolumen', type: 'color', def: '#089981' },
  { key: 'downColor', label: 'Verkaufsvolumen', type: 'color', def: '#f23645' },
  { key: 'opacity', label: 'Deckkraft Balken (%)', type: 'number', def: 45, min: 5, max: 100, step: 5 },
  LINE_ROW('Poc', 'POC', true, '#f23645', 2),
  LINE_ROW('DevPoc', 'Entwickelnder POC', false, '#787b86', 1),
];
/** Felder einschließlich der Felder in Zeilen. */
const flat = (list) => list.flatMap((f) => (f.type === 'row' ? flat(f.fields) : [f]));
const EXTEND = [
  { key: 'extendLeft', label: 'Nach links verlängern', type: 'bool', def: false },
  { key: 'extendRight', label: 'Nach rechts verlängern', type: 'bool', def: false },
];
export const INPUTS = {
  vprofile: PROFILE,
  avprofile: AV_PROFILE,
  avwap: [
    { key: 'source', label: 'Quelle', type: 'select', def: 'hlc3', options: SOURCES },
    { key: 'band1', label: 'Band 1', type: 'bool', def: true },
    { key: 'mult1', label: 'Multiplikator Band 1', type: 'number', def: 1, min: 0.1, max: 10, step: 0.1 },
    { key: 'band2', label: 'Band 2', type: 'bool', def: false },
    { key: 'mult2', label: 'Multiplikator Band 2', type: 'number', def: 2, min: 0.1, max: 10, step: 0.1 },
    { key: 'band3', label: 'Band 3', type: 'bool', def: false },
    { key: 'mult3', label: 'Multiplikator Band 3', type: 'number', def: 3, min: 0.1, max: 10, step: 0.1 },
  ],
  regression: [
    { key: 'source', label: 'Quelle', type: 'select', def: 'close', options: SOURCES },
    { key: 'upDev', label: 'Obere Abweichung', type: 'number', def: 2, min: 0, max: 10, step: 0.1 },
    { key: 'downDev', label: 'Untere Abweichung', type: 'number', def: 2, min: 0, max: 10, step: 0.1 },
    { key: 'showUp', label: 'Obere Linie', type: 'bool', def: true },
    { key: 'showDown', label: 'Untere Linie', type: 'bool', def: true },
    { key: 'pearson', label: 'Pearson-Korrelation anzeigen', type: 'bool', def: true },
    ...EXTEND,
  ],
  fib: [
    ...EXTEND,
    { key: 'reverse', label: 'Umkehren', type: 'bool', def: false },
    { key: 'showPrices', label: 'Preise anzeigen', type: 'bool', def: true },
    { key: 'labelPos', label: 'Beschriftung', type: 'select', def: 'left', options: [['left', 'Links'], ['right', 'Rechts']] },
  ],
  trend: EXTEND,
  infoline: [
    { key: 'showPrice', label: 'Preisänderung', type: 'bool', def: true },
    { key: 'showBars', label: 'Kerzen und Dauer', type: 'bool', def: true },
    { key: 'showAngle', label: 'Winkel', type: 'bool', def: true },
  ],
  ghostfeed: [
    { key: 'noise', label: 'Unruhe (%)', type: 'number', def: 80, min: 0, max: 400, step: 10 },
    { key: 'seed', label: 'Zufallsstart', type: 'number', def: 7, min: 1, max: 99999, step: 1 },
  ],
  barspattern: [
    { key: 'mode', label: 'Darstellung', type: 'select', def: 'candles', options: [['candles', 'Kerzen'], ['bars', 'Balken (OHLC)'], ['line', 'Linie']] },
    { key: 'mirror', label: 'Gespiegelt (Preis)', type: 'bool', def: false },
    { key: 'flip', label: 'Umgedreht (Zeit)', type: 'bool', def: false },
    { key: 'opacity', label: 'Deckkraft (%)', type: 'number', def: 50, min: 5, max: 100, step: 5 },
  ],
  gannsquare: [{ key: 'arcs', label: 'Bögen', type: 'bool', def: true }, { key: 'fan', label: 'Fächer', type: 'bool', def: true }],
  gannfixed: [{ key: 'arcs', label: 'Bögen', type: 'bool', def: true }, { key: 'fan', label: 'Fächer', type: 'bool', def: true }],
};
INPUTS.fibext = INPUTS.fib;
for (const k of ['pitchfork', 'schiff', 'schiffmod', 'insidefork']) INPUTS[k] = [{ key: 'extendLines', label: 'Linien verlängern', type: 'bool', def: true }];
for (const k of ['cyclelines', 'timecycles']) INPUTS[k] = [{ key: 'both', label: 'In beide Richtungen', type: 'bool', def: false }];
INPUTS.path = [{ key: 'endArrow', label: 'Pfeil am Ende', type: 'bool', def: true }, { key: 'startArrow', label: 'Pfeil am Anfang', type: 'bool', def: false }];
INPUTS.note = [{ key: 'side', label: 'Lage', type: 'select', def: 'auto', options: [['auto', 'Automatisch'], ['up', 'Über dem Punkt'], ['down', 'Unter dem Punkt']] }];
INPUTS.table = [
  { key: 'header', label: 'Erste Zeile hervorheben', type: 'bool', def: true },
  { key: 'fixed', label: 'Am Bildschirm festhalten (wandert nicht mit dem Chart)', type: 'bool', def: false },
];
const STAMP = (size) => [{ key: 'size', label: 'Größe (px)', type: 'number', def: size, min: 14, max: 800, step: 1 }, { key: 'angle', label: 'Drehung (°)', type: 'number', def: 0, min: 0, max: 359, step: 1 }];
INPUTS.emoji = STAMP(44);
INPUTS.sticker = STAMP(110);
INPUTS.iconmark = STAMP(40);
INPUTS.image = [{ key: 'size', label: 'Breite (px)', type: 'number', def: 240, min: 24, max: 2400, step: 1 }, { key: 'opacity', label: 'Deckkraft (%)', type: 'number', def: 100, min: 5, max: 100, step: 5 }];
INPUTS.ray = INPUTS.trend;

// ---------------------------------------------------------------- Elliott: Grad (Wellenebene)
// Jeder Grad hat eine eigene Schreibweise (nach Frost/Prechter, wie bei TradingView von Supermillennium
// bis Minuscule): Zahlenart (arabisch / römisch groß / römisch klein), Klammern bzw. Kreis,
// Groß-/Kleinbuchstaben für A-B-C und eine Schriftgröße (größere Grade größer).
export const ELLIOTT_DEGREES = [
  ['supermillennium', 'Supermillennium', 'R', 'dparen', 'lower', 16],
  ['millennium', 'Millennium', 'R', 'paren', 'lower', 16],
  ['submillennium', 'Submillennium', 'R', 'none', 'lower', 16],
  ['grandsupercycle', 'Grand Supercycle', 'R', 'dparen', 'lower', 15],
  ['supercycle', 'Supercycle', 'R', 'paren', 'lower', 15],
  ['cycle', 'Cycle', 'R', 'none', 'lower', 15],
  ['primary', 'Primary', '1', 'circle', 'upper', 14],
  ['intermediate', 'Intermediate', '1', 'paren', 'upper', 13],
  ['minor', 'Minor', '1', 'none', 'upper', 12],
  ['minute', 'Minute', 'r', 'circle', 'lower', 12],
  ['minuette', 'Minuette', 'r', 'paren', 'lower', 11],
  ['subminuette', 'Subminuette', 'r', 'none', 'lower', 11],
  ['micro', 'Micro', '1', 'circle', 'upper', 10],
  ['submicro', 'Submicro', '1', 'paren', 'upper', 10],
  ['minuscule', 'Minuscule', '1', 'none', 'upper', 10],
];
const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V'];
/**
 * Grad „automatisch“: nach der Zeitspanne der ganzen Zeichnung (erster bis letzter Punkt) – je länger, desto
 * höher der Grad und damit Schreibweise und Schriftgröße (grob nach Frost/Prechter: Jahre = Cycle, Monate =
 * Primary, Wochen bis Monate = Intermediate, Wochen = Minor, Tage = Minute, Stunden = Minuette …).
 * [ab so vielen Tagen, Grad]
 */
const AUTO_DEGREES = [
  [365 * 50, 'grandsupercycle'], [365 * 15, 'supercycle'], [365 * 3, 'cycle'], [270, 'primary'], [60, 'intermediate'],
  [14, 'minor'], [3, 'minute'], [0.5, 'minuette'], [2 / 24, 'subminuette'], [0.5 / 24, 'micro'], [5 / 1440, 'submicro'], [0, 'minuscule'],
];
/** Grad, den „automatisch“ für die Zeichnung d wählt. */
export function autoDegree(d) {
  const ts = (d.points || []).map((p) => p.time).filter(Number.isFinite);
  const days = ts.length > 1 ? (Math.max(...ts) - Math.min(...ts)) / 86400 : 0;
  return AUTO_DEGREES.find(([min]) => days >= min)[1];
}
/**
 * Beschriftungen einer Elliott-Zeichnung für ihren Grad: { texts[], wrap, size }.
 * base: die Grundbeschriftung des Werkzeugs ('0','1'…'5' bzw. '0','A','B','C' …).
 * Der Startpunkt („0“) bleibt ohne Beschriftung – auch beim Platzieren.
 */
export function elliottLabels(d, base) {
  const sel = opt(d, 'degree');
  const key = sel === 'auto' ? autoDegree(d) : sel;
  const deg = ELLIOTT_DEGREES.find((x) => x[0] === key) || ELLIOTT_DEGREES[8];
  const [, , num, wrap, letters, size] = deg;
  const texts = base.map((b) => {
    if (/^\d$/.test(b)) {
      const n = Number(b);
      if (n === 0) return ''; // Startpunkt: keine „0“
      if (num === '1') return b;
      return num === 'R' ? ROMAN[n] : ROMAN[n].toLowerCase();
    }
    return letters === 'upper' ? b.toUpperCase() : b.toLowerCase();
  });
  return { texts, wrap, size };
}
const ELLIOTT_STYLE = [
  { key: 'wave', label: 'Welle', type: 'bool', def: true },
  { key: 'degree', label: 'Grad', type: 'select', def: 'auto', options: [['auto', 'Automatisch'], ...ELLIOTT_DEGREES.map(([v, l]) => [v, l])] },
];
// Long-/Short-Position: Farbe der Gewinn- (Ziel) und Verlustzone (Stopp)
const POSITION_STYLE = [
  { key: 'profitColor', label: 'Hintergrund Gewinn (Ziel)', type: 'color', def: '#089981' },
  { key: 'lossColor', label: 'Hintergrund Verlust (Stopp)', type: 'color', def: '#f23645' },
];
const STYLE_EXTRA = { vprofile: PROFILE_STYLE, avprofile: AV_PROFILE_STYLE, long: POSITION_STYLE, short: POSITION_STYLE };
for (const k of ['elliott5', 'elliott3', 'elliottTri', 'elliottWXY', 'elliottWXYXZ']) STYLE_EXTRA[k] = ELLIOTT_STYLE;

// ---------------------------------------------------------------- Größe statt Linienstärke
// Werkzeuge, bei denen die Stufe 1–4 (d.width) eine Größe meint: [Name des Felds, px je Stufe]
const FONT_SIZE = ['Schriftgröße', (w) => 10 + w * 2];
const SIZES = {
  text: ['Schriftgröße', (w) => 12 + w * 2],
  brush: ['Stiftbreite', (w) => [2, 3, 6, 10][w - 1]],
  highlighter: ['Stiftbreite', (w) => 6 + w * 6],
  arrowmarker: ['Größe', (w) => 12 + w * 8],
  arrowup: ['Größe', (w) => 10 + w * 9],
  arrowdown: ['Größe', (w) => 10 + w * 9],
  flagmark: ['Größe', (w) => 22 + w * 8],
  pin: ['Größe', (w) => 18 + w * 7],
};
for (const k of ['note', 'pricenote', 'callout', 'comment', 'pricelabel', 'signpost', 'table', 'xpost', 'idea']) SIZES[k] = FONT_SIZE;
export const sizesOf = (type) => SIZES[type] || null;
/** Größe einer Zeichnung in px. */
export const sizeOf = (d) => SIZES[d.type][1](Math.max(1, Math.min(4, Math.round(Number(d.width)) || 2)));

// ---------------------------------------------------------------- Eigener Inhalt (liegt direkt an der Zeichnung)
/** Werkzeuge mit eigenem Text (Feld „Text“ im Reiter „Stil“). */
const HAS_TEXT = new Set(['text', 'note', 'pricenote', 'pin', 'callout', 'comment', 'signpost', 'arrowmarker', 'arrowup', 'arrowdown']);
const ART = (kind, key, label, none = false) => ({ key, label, type: 'art', show: (v) => (v ? artHtml(kind, v) : ''), open: (anchor, v) => pickArt(kind, { anchor, current: v, none }) });
const CONTENT = {
  signpost: [{ ...ART('emoji', 'emoji', 'Emoji', true), def: '📍' }],
  emoji: [ART('emoji', 'emoji', 'Emoji')],
  sticker: [ART('sticker', 'art', 'Sticker')],
  iconmark: [ART('icon', 'art', 'Icon')],
  table: [{ key: 'cells', type: 'table' }],
  xpost: [
    { key: 'link', label: 'Link zum Post', type: 'text', placeholder: 'https://x.com/…' },
    { type: 'status' },
    { key: 'author', label: 'Name', type: 'text' },
    { key: 'handle', label: 'Benutzername', type: 'text' },
    { key: 'text', label: 'Text', type: 'textarea' },
    { key: 'when', label: 'Datum', type: 'text' },
  ],
  idea: [
    { key: 'title', label: 'Titel', type: 'text' },
    { key: 'side', label: 'Richtung', type: 'select', def: 'long', options: [['long', 'Long'], ['short', 'Short'], ['neutral', 'Neutral']] },
    { key: 'text', label: 'Text', type: 'textarea' },
    { key: 'link', label: 'Link', type: 'text', placeholder: 'https://…' },
  ],
};

/** Wert einer Eingabe (gespeichert oder Standard). */
const defCache = new Map(); // Werkzeug -> Map(Schlüssel -> Standardwert); wird beim Zeichnen sehr oft gebraucht
export function opt(d, key) {
  const v = d.opts?.[key];
  if (v !== undefined) return v;
  let defs = defCache.get(d.type);
  if (!defs) {
    defs = new Map();
    for (const f of [...flat(INPUTS[d.type] || []), ...flat(STYLE_EXTRA[d.type] || [])]) if (!defs.has(f.key)) defs.set(f.key, f.def);
    defCache.set(d.type, defs);
  }
  return defs.get(key);
}

// Werkzeuge mit Flächen bzw. Beschriftungen (für Stil-Schalter)
const NO_FILL = new Set(['vprofile', 'avprofile', 'trend', 'ray', 'extended', 'arrow', 'hline', 'hray', 'vline', 'crossline', 'text', 'trendangle', 'infoline', 'gannfan', 'fibspiral', 'elliott5', 'elliott3', 'elliottTri', 'elliottWXY', 'elliottWXYXZ', 'barspattern', 'ghostfeed', 'optCallWall', 'optPutWall', 'optMaxPain', 'optProfile',
  'abcd', 'threedrives', 'cyclelines', 'sine', 'path', 'curve', 'doublecurve', 'image', 'emoji', 'sticker', 'iconmark', ...Object.keys(SIZES)]);
const NO_LABELS = new Set(['trend', 'ray', 'extended', 'arrow', 'vline', 'crossline', 'rect', 'channel', 'flattop', 'disjoint', 'sector', 'fibspiral', 'text', 'ghostfeed',
  'pitchfork', 'schiff', 'schiffmod', 'insidefork', 'cyclelines', 'timecycles', 'sine', 'rotrect', 'path', 'circle', 'ellipse', 'polyline', 'triangle', 'arc', 'curve', 'doublecurve',
  'image', 'emoji', 'sticker', 'iconmark', ...Object.keys(SIZES)]);
/** Bilder und Karten haben keine eigene Farbe. */
const NO_COLOR = new Set(['vprofile', 'optProfile', 'image', 'xpost', 'idea', 'emoji', 'sticker']);
/** Weder Linienstärke noch Linienart. */
const NO_LINE = new Set(['vprofile', 'avprofile', 'optProfile', 'image', 'emoji', 'sticker', 'iconmark', ...Object.keys(SIZES)]);

/** Alles Einstellbare eines Werkzeugs – daraus baut test/claude-katalog.mjs die Liste für Claude (connector-katalog.js). */
export const describeTool = (type) => ({
  inputs: [...(INPUTS[type] || []), ...(STYLE_EXTRA[type] || [])], levels: LEVELS[type] || null, size: SIZES[type]?.[0] || null,
  text: HAS_TEXT.has(type), fill: !NO_FILL.has(type), labels: !NO_LABELS.has(type), color: !NO_COLOR.has(type), line: !NO_LINE.has(type),
});

// ---------------------------------------------------------------- Vorlagen (Standard je Werkzeug)
const tplKey = 'drawingDefaults';
/** Gespeicherter Standard eines Werkzeugs (Farbe, Linie, Eingaben, Level …) für neue Zeichnungen. */
export const templateFor = (type) => {
  const tpl = store.get(tplKey, {})[type];
  if (!tpl) return null;
  // früher gespeicherte Wellen-Beschriftung nicht übernehmen (siehe saveTemplate)
  if (Array.isArray(tpl.labels)) { const { labels, ...rest } = tpl; return rest; }
  return tpl;
};
const STYLE_KEYS = ['color', 'width', 'style', 'fill', 'fillOpacity', 'labels', 'opts', 'levels', 'vis'];
function saveTemplate(d) {
  const all = store.get(tplKey, {});
  // Elliott: eigene Wellen-Beschriftung (z. B. aus der Analyse, dort fehlt an geteilten Punkten die Zahl) gehört
  // zu dieser einen Zeichnung, nicht in den Standard – sonst fehlte sie in jeder neuen Welle
  const own = (k) => !(k === 'labels' && Array.isArray(d[k]));
  all[d.type] = Object.fromEntries(STYLE_KEYS.filter((k) => d[k] !== undefined && own(k)).map((k) => [k, structuredClone(d[k])]));
  store.set(tplKey, all);
}
function dropTemplate(type) {
  const all = store.get(tplKey, {});
  delete all[type];
  store.set(tplKey, all);
}

// ---------------------------------------------------------------- Dialog
/**
 * Einstellungen der ausgewählten Zeichnung.
 * api: { label, preview(patch), commit(), cancel() } von drawings.js
 */
export function openDrawingSettings(d, api) {
  const own = (CONTENT[d.type] || []).map((f) => ({ ...f, label: f.label && t(f.label), options: f.options?.map(([v, l]) => [v, t(l)]), value: d[f.key] ?? f.def ?? '' }));
  const size = SIZES[d.type];
  const inputs = (INPUTS[d.type] || []).map((f) => ({ ...f, label: t(f.label), options: f.options?.map(([v, l]) => [v, t(l)]), value: opt(d, f.key) }));
  const withVal = (f) => (f.type === 'row'
    ? { ...f, label: t(f.label), fields: f.fields.map(withVal) }
    : { ...f, label: f.label && t(f.label), options: f.options?.map(([v, l]) => [v, t(l)]), value: opt(d, f.key) });
  const extra = (STYLE_EXTRA[d.type] || []).map(withVal);
  const lv = d.levels || LEVELS[d.type];
  // Elliott (wie TradingView): Farbe, „Welle“ (an/aus + Stärke + Linienart), Grad
  const ell = d.type.startsWith('elliott');
  const ex = (k) => extra.find((f) => f.key === k);
  const style = ell ? [
    { key: 'color', label: t('Farbe'), type: 'color', value: d.color },
    // „☐ Welle [Linie]“: Haken vor dem Namen, daneben ein Knopf für Stärke und Linienart
    { type: 'row', label: t('Welle'), check: ex('wave'), fields: [{ key: 'width', styleKey: 'style', type: 'line', value: d.width || 2, style: d.style || 'solid' }] },
    // Gradnamen nicht übersetzen (Fachbegriffe); „Automatisch“ nennt den Grad, den es gerade wählt
    { ...ex('degree'), options: [['auto', `${t('Automatisch')} (${ELLIOTT_DEGREES.find((x) => x[0] === autoDegree(d))[1]})`], ...ELLIOTT_DEGREES.map(([v, l]) => [v, l])] },
  ] : [
    ...(NO_COLOR.has(d.type) ? [] : [{ key: 'color', label: t('Farbe'), type: 'color', value: d.color }]),
    ...(NO_LINE.has(d.type) ? [] : [{ key: 'width', label: t('Linienstärke'), type: 'width', value: d.width || 2 }, { key: 'style', label: t('Linienart'), type: 'linestyle', value: d.style || 'solid' }]),
    ...(HAS_TEXT.has(d.type) ? [{ key: 'text', label: 'Text', type: 'textarea', value: d.text || '' }] : []),
    ...(size ? [{ key: 'width', label: t(size[0]), type: 'select', options: [1, 2, 3, 4].map((w) => [w, size[1](w) + ' px']), value: d.width || 2 }] : []),
    ...(NO_FILL.has(d.type) ? [] : [{ key: 'fill', label: t('Hintergrund'), type: 'bool', value: d.fill !== false }, { key: 'fillOpacity', label: t('Deckkraft Hintergrund (%)'), type: 'number', min: 0, max: 300, step: 10, value: d.fillOpacity ?? 100 }]),
    ...(NO_LABELS.has(d.type) ? [] : [{ key: 'labels', label: t('Beschriftungen'), type: 'bool', value: d.labels !== false }]),
    ...extra,
    ...(lv ? [{ type: 'heading', label: d.type === 'gannfan' ? t('Winkel') : t('Level') }, { key: 'levels', type: 'levels', value: structuredClone(lv), fixedValues: d.type === 'gannfan' }] : []),
  ];
  const vis = TF_GROUPS.map(([k, l]) => ({ key: 'vis_' + k, label: t(l), type: 'bool', value: d.vis?.[k] !== false }));
  const toPatch = (v) => {
    const p = {};
    for (const k of ['color', 'width', 'style', 'fill', 'fillOpacity', 'labels', 'levels', 'text']) if (v[k] !== undefined) p[k] = v[k];
    if (p.width !== undefined) p.width = Number(p.width);
    const o = {};
    for (const f of flat([...inputs, ...extra])) if (f.key && v[f.key] !== undefined) o[f.key] = v[f.key];
    if (Object.keys(o).length) p.opts = { ...(d.opts || {}), ...o };
    for (const f of own) if (f.key && v[f.key] !== undefined) p[f.key] = v[f.key];
    if (v.points) p.points = v.points;
    p.vis = Object.fromEntries(TF_GROUPS.map(([k]) => [k, v['vis_' + k] !== false]));
    return p;
  };
  // Freihand-Striche und feste Tabellen: keine Koordinaten zum Eintippen
  const coords = d.points?.length && d.points.length <= 30 && !d.pos && d.type !== 'brush' && d.type !== 'highlighter';
  openTabDialog({
    title: api.label,
    tabs: [
      { id: 'inputs', label: t('Eingaben'), fields: [...own, ...inputs] },
      { id: 'style', label: t('Stil'), fields: style },
      { id: 'coords', label: t('Koordinaten'), fields: coords ? [{ key: 'points', type: 'points', value: structuredClone(d.points) }] : [] },
      { id: 'vis', label: t('Sichtbarkeit'), fields: vis },
    ],
    onChange: (v) => api.preview(toPatch(v)),
    onOk: (v) => {
      api.preview(toPatch(v));
      api.commit();
    },
    onCancel: () => api.cancel(),
    templates: [
      { id: 'save', label: t('Als Standard speichern') },
      { id: 'apply', label: t('Standard anwenden') },
      { id: 'reset', label: t('Werkseinstellungen') },
    ],
    onTemplate: (id, v) => {
      if (id === 'save') {
        api.preview(toPatch(v));
        saveTemplate(api.current());
        api.commit();
        return;
      }
      if (id === 'apply') {
        const tpl = templateFor(d.type);
        api.preview(tpl ? structuredClone(tpl) : {});
        api.commit();
      } else if (id === 'reset') {
        dropTemplate(d.type);
        api.preview({ opts: undefined, levels: undefined, fill: undefined, fillOpacity: undefined, labels: undefined, vis: undefined, width: 2, style: 'solid' });
        api.commit();
      }
      // Dialog mit den neuen Werten neu öffnen
      api.reopen();
    },
  });
  if (d.type === 'xpost') wireXPost();
}
