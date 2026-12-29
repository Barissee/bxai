// Zeichnungen für Claude (connector-tools.js): alle Werkzeuge der Seite lesen, bauen und ändern.
// Welche Einstellungen ein Werkzeug hat, steht in connector-katalog.js (aus dem Code der Seite erzeugt); hier steht nur, was
// die Punkte bedeuten. Bilder fehlen mit Absicht: Sie brauchen eine Datei vom Gerät des Nutzers.
import katalog from './connector-katalog.js';
import { fail, num, iso, tidy, clean, isObj, listOf, toTime, oneOf, color, bool, range, settings, describe, levelsFrom, visFrom, visList, visAll, tfSec, STR, NUM, INT, BOOL, ANY, LIST, obj, VISIBLE_ON, LEVEL_LIST } from './connector-kit.js';

const BLUE = '#2962ff', GREY = '#787b86', GREEN = '#089981', RED = '#f23645', ORANGE = '#ff9800';
const CALL = '#22ab94', PUT = '#f23645';
// n = Zahl der Punkte (max: auch mehr), d = Bedeutung der Punkte, text: 'must' | 'may' = eigener Text
export const TYPES = {
  trend: { n: 2, d: 'trend line between two points' },
  ray: { n: 2, d: 'line through two points, endless to the right' },
  extended: { n: 2, d: 'line through two points, endless both ways' },
  arrow: { n: 2, d: 'arrow from the first to the second point' },
  infoline: { n: 2, d: 'line with price change, bars and angle' },
  trendangle: { n: 2, d: 'line showing its angle' },
  hline: { n: 1, d: 'horizontal line at a price (time optional)' },
  hray: { n: 1, d: 'horizontal line from a point to the right' },
  vline: { n: 1, d: 'vertical line at a time (price optional)' },
  crossline: { n: 1, d: 'horizontal and vertical line through a point' },
  channel: { n: 3, d: 'parallel channel: two points on the first line, the third on the parallel line' },
  flattop: { n: 3, d: 'channel with one flat side: two points on the sloping line, the third sets the flat price' },
  disjoint: { n: 3, d: 'channel with mirrored slope: two points on the first line, the third sets the start price of the second' },
  regression: { n: 2, d: 'regression trend over a time range' },
  rect: { n: 2, d: 'rectangle or zone: two opposite corners' },
  rotrect: { n: 3, d: 'rotated rectangle: two points on one side, the third sets the height' },
  circle: { n: 2, d: 'circle: center, then a point on its edge' },
  ellipse: { n: 2, d: 'ellipse: two opposite corners of its box' },
  triangle: { n: 3, d: 'triangle: three corners' },
  arc: { n: 3, d: 'arc: both ends, the third point sets the height' },
  curve: { n: 2, max: 3, d: 'curve: start and end, optionally a point in the middle it runs through' },
  doublecurve: { n: 2, max: 4, d: 'S-curve: start and end, optionally the points it runs through at one and two thirds' },
  sector: { n: 3, d: 'circle sector: center, point on the edge, point setting the other side' },
  path: { n: 2, max: 50, d: 'open line through 2 to 50 points, arrow at the end' },
  polyline: { n: 2, max: 200, d: 'line through 2 to 200 points; a filled area if the last point equals the first' },
  brush: { n: 2, max: 500, d: 'freehand stroke through 2 to 500 points' },
  highlighter: { n: 2, max: 500, color: ORANGE, d: 'highlighter stroke through 2 to 500 points' },
  fib: { n: 2, color: GREY, d: 'Fibonacci retracement: start of the move (level 1), then its end (level 0)' },
  fibext: { n: 3, color: GREY, d: 'Fibonacci extension: start and end of the move, then the end of the correction' },
  fibchannel: { n: 3, d: 'Fibonacci channel: two points on the base line, the third sets the width' },
  fibfan: { n: 2, d: 'Fibonacci fan: start and end of the move' },
  fibtime: { n: 2, d: 'Fibonacci time zones: start and one unit later' },
  fibtrendtime: { n: 3, d: 'trend-based Fibonacci time: start and end of the move, then where counting starts' },
  fibcircles: { n: 2, d: 'Fibonacci circles: center, point on level 1' },
  fibspiral: { n: 2, d: 'golden spiral: center, point it runs through' },
  fibarcs: { n: 2, d: 'Fibonacci arcs: center, point on level 1' },
  fibwedge: { n: 3, d: 'Fibonacci wedge: tip, then a point on each side' },
  pitchfan: { n: 3, d: 'pitchfan: handle, then the two swing points' },
  pitchfork: { n: 3, d: 'Andrews pitchfork: handle, then the two swing points' },
  schiff: { n: 3, d: 'Schiff pitchfork: same points' },
  schiffmod: { n: 3, d: 'modified Schiff pitchfork: same points' },
  insidefork: { n: 3, d: 'inside pitchfork: same points' },
  gannbox: { n: 2, d: 'Gann box: two opposite corners' },
  gannfixed: { n: 2, d: 'Gann square fixed: corner, then the width' },
  gannsquare: { n: 2, d: 'Gann square: two opposite corners' },
  gannfan: { n: 2, d: 'Gann fan: origin, then a point on the 1x1 line' },
  cyclelines: { n: 2, d: 'cyclic lines: first line, then one period later' },
  timecycles: { n: 2, d: 'time cycles: start and end of the first half circle' },
  sine: { n: 2, d: 'sine wave: a high and the next low (or the reverse)' },
  measure: { n: 2, d: 'price and time range between two points' },
  pricerange: { n: 2, d: 'price range between two points' },
  daterange: { n: 2, d: 'time range between two points' },
  long: { n: 1, d: 'long position: entry point, plus target and stop' },
  short: { n: 1, d: 'short position: entry point, plus target and stop' },
  posforecast: { n: 2, d: 'forecast: starting point and target; shows later whether the price got there' },
  barspattern: { n: 2, d: 'copies the candles between two times (price optional) and places the copy after the last candle' },
  ghostfeed: { n: 4, d: 'imagined candles along four points' },
  text: { n: 1, text: 'must', d: 'plain text' },
  note: { n: 1, text: 'must', d: 'note with a box at a point' },
  pricenote: { n: 2, text: 'may', d: 'price note: the point, then the place of the label' },
  callout: { n: 2, text: 'must', d: 'speech bubble: the point it refers to, then the place of the box' },
  comment: { n: 1, text: 'must', d: 'comment bubble at a point' },
  pin: { n: 1, text: 'may', color: RED, d: 'pin at a point' },
  signpost: { n: 2, text: 'may', d: 'signpost: foot, then the height of the sign; emoji optional' },
  pricelabel: { n: 1, d: 'label showing the price of a point' },
  flagmark: { n: 1, d: 'small flag at a point' },
  arrowmarker: { n: 2, text: 'may', d: 'big arrow from the first to the second point' },
  arrowup: { n: 1, text: 'may', color: GREEN, d: 'small arrow pointing up' },
  arrowdown: { n: 1, text: 'may', color: RED, d: 'small arrow pointing down' },
  table: { n: 1, d: 'table with cells' },
  idea: { n: 1, d: 'trade idea card: title, side, text, link' },
  xpost: { n: 1, d: 'card of a public post on X, by its link' },
  emoji: { n: 1, d: 'emoji' },
  sticker: { n: 1, d: 'sticker (art)' },
  iconmark: { n: 1, d: 'icon (art)' },
  elliott5: { n: 6, d: 'Elliott impulse: start, then the ends of waves 1, 2, 3, 4, 5' },
  elliott3: { n: 4, d: 'Elliott correction: start, then the ends of A, B, C' },
  elliottTri: { n: 6, d: 'Elliott triangle: start, then the ends of A, B, C, D, E' },
  elliottWXY: { n: 4, d: 'Elliott double combination: start, then W, X, Y' },
  elliottWXYXZ: { n: 6, d: 'Elliott triple combination: start, then W, X, Y, X, Z' },
  abcd: { n: 4, d: 'ABCD pattern: A, B, C, D' },
  xabcd: { n: 5, d: 'harmonic pattern: X, A, B, C, D' },
  cypher: { n: 5, d: 'cypher pattern: X, A, B, C, D' },
  headshoulders: { n: 7, d: 'head and shoulders: start, left shoulder, neck, head, neck, right shoulder, end' },
  tripattern: { n: 4, d: 'triangle pattern: A, B, C, D' },
  threedrives: { n: 7, d: 'three drives pattern: seven swing points' },
  avwap: { n: 1, d: 'anchored VWAP from a candle' },
  vprofile: { n: 2, d: 'volume profile of a time range' },
  avprofile: { n: 1, d: 'volume profile from a candle until now' },
  optCallWall: { n: 0, color: CALL, d: 'line at the strike with the most call open interest (US stocks, follows the data)' },
  optPutWall: { n: 0, color: PUT, d: 'line at the strike with the most put open interest' },
  optMaxPain: { n: 0, color: '#f5a623', d: 'line at max pain' },
  optProfile: { n: 0, color: CALL, d: 'options per strike as bars beside the price axis' },
};
export const FLAT = new Set(['hline', 'hray']);
const POSITION = new Set(['long', 'short']);
const cat = (type) => katalog.drawings[type] || { inputs: [], can: [] };
const styleOf = (type) => (type === 'optProfile' ? { width: 1, style: 'solid' } : type.startsWith('opt') ? { width: 2, style: 'dashed' } : { width: 2, style: 'solid' });
const count = (def) => (def.max ? `${def.n}-${def.max}` : String(def.n));
export const TYPE_HELP = Object.entries(TYPES).map(([k, v]) => `- ${k} (${count(v)}): ${v.d}`).join('\n');

export const drawKey = (symbol) => 'drawings2.' + symbol;
/** Zeichnungen eines Symbols; solche der allerersten Fassung (nur Linien) wie migrateOld in drawings.js. */
export function drawingsIn(data, symbol) {
  const v = data[drawKey(symbol)];
  if (Array.isArray(v)) return listOf(v);
  return listOf(data['drawings.' + symbol]).flatMap((d, i) => {
    const base = { id: 1e12 + i, color: BLUE, width: 2, style: 'solid' };
    if (d.type === 'hline' && num(d.price)) return [{ ...base, type: 'hline', points: [{ time: 0, price: d.price }] }];
    return d.type === 'trend' && d.a && d.b ? [{ ...base, type: 'trend', points: [d.a, d.b] }] : [];
  });
}

/** Eine Zeichnung so, wie Claude sie lesen soll. */
export function showDrawing(d) {
  const pts = Array.isArray(d.points) ? d.points : [];
  const point = (p) => ({ ...(p.time ? { time: iso(p.time) } : {}), price: tidy(p.price) });
  const out = { id: String(d.id), type: d.type };
  if (POSITION.has(d.type)) {
    Object.assign(out, { points: pts.slice(0, 1).map(point), target: tidy(pts[1]?.price), stop: tidy(pts[2]?.price), end: pts[1]?.time ? iso(pts[1].time) : undefined });
  } else if (pts.length > 60) Object.assign(out, { points: [point(pts[0]), point(pts.at(-1))], point_count: pts.length, remark: 'freehand stroke, only first and last point shown' });
  else out.points = pts.map(point);
  for (const k of ['title', 'text', 'author', 'handle', 'when', 'side', 'link', 'emoji', 'art']) if (typeof d[k] === 'string' && d[k]) out[k] = d[k].slice(0, 2000);
  if (Array.isArray(d.cells)) out.cells = d.cells;
  if (typeof d.color === 'string') out.color = d.color;
  if (d.width && d.width !== 2) out.width = d.width;
  if (d.style && d.style !== 'solid') out.line_style = d.style;
  if (d.fill === false) out.fill = false;
  if (num(d.fillOpacity)) out.fill_opacity = d.fillOpacity;
  if (d.labels === false) out.labels = false;
  if (isObj(d.opts) && Object.keys(d.opts).length) out.options = d.opts;
  if (Array.isArray(d.levels)) out.levels = d.levels.map((l) => ({ value: l.v, color: l.color, ...(l.on === false ? { on: false } : {}) }));
  if (!visAll(d.vis)) out.visible_on = visList(d.vis);
  if (d.locked) out.locked = true;
  return out;
}

/** Alles Einstellbare eines Werkzeugs (get_drawing_options). */
export function drawingOptions(type) {
  const c = cat(type), def = TYPES[type];
  return {
    type, name: c.name, points: count(def), points_mean: def.d,
    can_set: ['color', ...(c.can.includes('line') ? ['width', 'line_style'] : c.size ? ['width (text size)'] : []), ...(c.can.includes('fill') ? ['fill', 'fill_opacity'] : []), ...(c.can.includes('labels') ? ['labels'] : []), ...(def.text ? ['text'] : []), ...(c.levels ? ['levels'] : []), 'visible_on', 'locked'].filter((x) => x !== 'color' || c.can.includes('color')),
    options: c.inputs.map(describe),
    ...(c.levels ? { default_levels: c.levels.map((l) => ({ value: l.v, color: l.color, ...(l.on ? {} : { on: false }) })) } : {}),
    ...(type === 'iconmark' ? { art: katalog.icons } : {}), ...(type === 'sticker' ? { art: katalog.stickers } : {}),
    ...(type === 'table' ? { cells: 'rows of texts, up to 40 rows and 12 columns' } : {}),
  };
}

const LINK = (v) => {
  let u = null;
  try { u = new URL(String(v)); } catch { /* keine Adresse */ }
  return u?.protocol === 'https:' && String(v).length <= 500 ? u.href : fail('link must be an https address.');
};
/** Inhalt der Karten, Tabellen, Emojis (nur, was angegeben ist). */
function applyContent(d, a) {
  const only = (k, types) => (a[k] === undefined ? false : types.includes(d.type) || fail(`${k} is only for ${types.join(', ')}.`));
  if (only('emoji', ['emoji', 'signpost'])) {
    const s = clean(a.emoji, 16);
    if (d.type === 'signpost' && !s) d.emoji = '';
    else d.emoji = /\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20e3/u.test(s) && [...new Intl.Segmenter('en').segment(s)].length === 1 ? s : fail('emoji must be exactly one emoji.');
  }
  if (only('art', ['sticker', 'iconmark'])) d.art = oneOf(a.art, d.type === 'sticker' ? katalog.stickers : katalog.icons, 'art');
  if (only('cells', ['table'])) {
    if (!Array.isArray(a.cells) || !a.cells.length || a.cells.length > 40 || !a.cells.every((r) => Array.isArray(r) && r.length && r.length <= 12)) fail('cells must be 1 to 40 rows with 1 to 12 texts each.');
    const n = Math.max(...a.cells.map((r) => r.length));
    d.cells = a.cells.map((r) => Array.from({ length: n }, (_, i) => clean(r[i], 200)));
  }
  if (only('title', ['idea'])) d.title = clean(a.title, 120);
  if (only('side', ['idea'])) d.side = oneOf(a.side, ['long', 'short', 'neutral'], 'side');
  if (a.link !== undefined && d.type !== 'xpost') { // Post: Inhalt kommt über post, nicht von Claude
    if (d.type !== 'idea') fail('link is only for idea and xpost.');
    d.link = a.link ? LINK(a.link) : '';
  }
}

/** Aussehen aus den Angaben von Claude übernehmen (nur, was angegeben ist). */
export function applyLook(d, a) {
  const def = TYPES[d.type] || {}, c = cat(d.type);
  const needs = (what, name) => { if (!c.can.includes(what)) fail(`A drawing of type ${d.type} has no ${name}.`); };
  if (a.color !== undefined) needs('color', 'color'), (d.color = color(a.color));
  if (a.width !== undefined) {
    if (!c.size && !c.can.includes('line') && !['brush', 'highlighter'].includes(d.type)) fail(`A drawing of type ${d.type} has no width.`);
    if (![1, 2, 3, 4].includes(a.width)) fail('width must be 1, 2, 3 or 4.');
    d.width = a.width;
  }
  if (a.line_style !== undefined) needs('line', 'line style'), (d.style = oneOf(a.line_style, ['solid', 'dashed', 'dotted'], 'line_style'));
  if (a.fill !== undefined) needs('fill', 'background'), (d.fill = bool(a.fill, 'fill'));
  if (a.fill_opacity !== undefined) needs('fill', 'background'), (d.fillOpacity = range(a.fill_opacity, 0, 300, 'fill_opacity'));
  if (a.labels !== undefined) {
    needs('labels', 'labels');
    if (!Array.isArray(d.labels) || !bool(a.labels, 'labels')) d.labels = bool(a.labels, 'labels'); // eigene Wellen-Namen aus der Analyse bleiben
  }
  if (a.text !== undefined) {
    if (!def.text && d.type !== 'idea') fail(`A drawing of type ${d.type} has no text. Add a separate text, note or callout.`);
    const s = clean(a.text, 2000, true);
    if (s) d.text = s;
    else if (def.text === 'must') fail('text must not be empty.');
    else delete d.text;
  }
  if (a.options !== undefined) d.opts = { ...d.opts, ...settings(c.inputs, a.options, 'options') };
  for (const [from, to] of [['extend_left', 'extendLeft'], ['extend_right', 'extendRight']]) {
    if (a[from] === undefined) continue;
    if (!c.inputs.some((f) => f.key === to)) fail(`A drawing of type ${d.type} cannot be extended.`);
    d.opts = { ...d.opts, [to]: bool(a[from], from) };
  }
  if (a.levels !== undefined) {
    if (!c.levels) fail(`A drawing of type ${d.type} has no levels.`);
    const old = d.levels || c.levels;
    const next = levelsFrom(a.levels, old, d.color || BLUE);
    if (d.type === 'gannfan' && next.some((l) => !c.levels.some((x) => Math.abs(x.v - l.v) < 1e-6))) fail('The angles of a Gann fan are fixed; only color and on can change.');
    d.levels = d.type === 'gannfan' ? c.levels.map((x) => next.find((l) => Math.abs(x.v - l.v) < 1e-6) || { ...x, on: false }) : next;
  }
  if (a.visible_on !== undefined) d.vis = visFrom(a.visible_on);
  if (a.locked !== undefined) {
    if (bool(a.locked, 'locked')) d.locked = true;
    else delete d.locked;
  }
  applyContent(d, a);
  if (d.type === 'table') { // fest am Bildschirm statt am Kurs (dockTable in public/js/notetools.js)
    if (d.opts?.fixed && !d.pos) d.pos = { x: 0.02, y: 0.02 };
    if (!d.opts?.fixed && d.pos) delete d.pos;
  }
}

export function toPoint(p, i) {
  if (!isObj(p)) fail(`Point ${i + 1} must be an object with time and price.`);
  if (!num(p.price)) fail(`Point ${i + 1} needs a numeric price.`);
  return { time: toTime(p.time), price: p.price };
}
/** Punkte einer Long-/Short-Position: Einstieg, Ziel (mit Ende), Stopp. */
function positionPoints(type, a, entry, tf, old = null) {
  const target = a.target ?? old?.[1]?.price, stop = a.stop ?? old?.[2]?.price;
  if (!num(target) || !num(stop)) fail(`A ${type} position needs target and stop prices.`);
  const dir = type === 'long' ? 1 : -1;
  if ((target - entry.price) * dir <= 0 || (entry.price - stop) * dir <= 0) fail(type === 'long' ? 'For a long position: stop < entry < target.' : 'For a short position: target < entry < stop.');
  const end = a.end !== undefined ? toTime(a.end) : old ? entry.time + (old[1].time - old[0].time) : entry.time + 25 * tfSec(tf);
  if (end <= entry.time) fail('end must be later than the entry.');
  return [entry, { time: end, price: target }, { time: entry.time, price: stop }];
}
const NO_VERTICAL = new Set(['trend', 'ray', 'extended', 'channel', 'regression', 'vprofile', 'flattop', 'disjoint', 'fibtime', 'cyclelines', 'timecycles', 'sine', 'gannfixed', 'barspattern', 'posforecast']);

/** Angaben von Claude → Zeichnung. more: vorher Geholtes ({ post } für xpost, { bars, points } für barspattern). */
export function buildDrawing(a, data, more = {}) {
  if (!isObj(a)) fail('Each drawing must be an object.');
  const def = Object.hasOwn(TYPES, String(a.type)) ? TYPES[a.type] : fail(`Unknown drawing type "${clean(a.type, 30)}". Possible: ${Object.keys(TYPES).join(', ')}.`);
  let raw = Array.isArray(a.points) ? a.points : [];
  if (a.type === 'hline' && raw.length === 1 && raw[0]?.time === undefined) raw = [{ ...raw[0], time: Math.floor(Date.now() / 1000) }];
  if (['vline', 'barspattern'].includes(a.type)) raw = raw.map((p) => (isObj(p) && p.price === undefined ? { ...p, price: 0 } : p));
  if (raw.length < def.n || raw.length > (def.max || def.n) || (a.type === 'doublecurve' && raw.length === 3)) fail(`${a.type} needs ${count(def)} point(s): ${def.d}. Got ${raw.length}.`);
  let points = more.points || raw.map(toPoint);
  if (POSITION.has(a.type)) points = positionPoints(a.type, a, points[0], data.tf);
  if (a.type === 'signpost') points[1].time = points[0].time;
  if (NO_VERTICAL.has(a.type) && points[0].time === points[1].time) fail(`${a.type}: the first two points need different times (use vline for a vertical line).`);
  if (def.text === 'must' && !clean(a.text, 10, true)) fail(`${a.type} needs text.`);
  for (const [type, k] of [['emoji', 'emoji'], ['sticker', 'art'], ['iconmark', 'art'], ['table', 'cells'], ['idea', 'title'], ['xpost', 'link']]) if (a.type === type && !a[k]) fail(`${type} needs ${k}.`);
  // wie eine von Hand gesetzte Zeichnung: eigener Standard des Nutzers für dieses Werkzeug, darüber die Angaben von Claude
  const tpl = data.drawingDefaults?.[a.type];
  const d = { id: 0, type: a.type, points, color: def.color || BLUE, ...styleOf(a.type), ...(isObj(tpl) ? structuredClone(tpl) : {}) };
  if (Array.isArray(d.labels)) delete d.labels;
  if (a.type === 'signpost') d.emoji = '📍';
  if (a.type === 'idea') d.side = 'long';
  if (a.type.startsWith('opt')) d.opts = { ...(a.type === 'optProfile' ? { metric: 'oi' } : {}), ...d.opts };
  if (more.bars) d.bars = more.bars;
  if (more.post) Object.assign(d, { link: more.post.url, author: more.post.author, handle: more.post.handle, text: more.post.text, when: more.post.date });
  applyLook(d, a);
  return d;
}

/** Punkte einer vorhandenen Zeichnung ändern. */
export function movePoints(d, a, tf) {
  if (POSITION.has(d.type)) return positionPoints(d.type, a, Array.isArray(a.points) ? toPoint(a.points[0], 0) : d.points[0], tf, d.points);
  const def = TYPES[d.type] || { n: d.points?.length ?? 0 }, pts = a.points.map(toPoint);
  if (def.max ? pts.length < def.n || pts.length > def.max : pts.length !== d.points?.length) fail(`This drawing needs ${def.max ? count(def) : d.points?.length ?? 0} points, got ${pts.length}.`);
  if (d.type === 'signpost') pts[1].time = pts[0].time;
  return pts;
}
export const isPosition = (d) => POSITION.has(d.type);

export const POINTS = LIST(obj({ time: STR('UTC time, for example 2026-12-28T14:30:00Z. Use the time of a real candle from get_candles'), price: NUM('Price') }), 'Points in the order given for the type', { maxItems: 500 });
export const LOOK = {
  color: STR('Color like #2962ff'),
  width: INT('Line width or text size, 1 to 4', { minimum: 1, maximum: 4 }),
  line_style: STR('Line style', { enum: ['solid', 'dashed', 'dotted'] }),
  fill: BOOL('Colored background on or off'),
  fill_opacity: NUM('Strength of the background in percent, 100 = normal', { minimum: 0, maximum: 300 }),
  labels: BOOL('Labels on or off'),
  extend_left: BOOL('Extend to the left (trend, ray, fib, fibext, regression)'),
  extend_right: BOOL('Extend to the right (same types)'),
  text: STR('Text (text, note, pricenote, callout, comment, pin, signpost, arrows, idea)'),
  target: NUM('Target price (long, short)'),
  stop: NUM('Stop price (long, short)'),
  end: STR('End time of the position box (long, short), UTC'),
  options: ANY('Further settings of the type as { key: value }; get_drawing_options lists them'),
  levels: LEVEL_LIST,
  visible_on: VISIBLE_ON,
  locked: BOOL('Locked against changes'),
  emoji: STR('One emoji (emoji, signpost)'),
  art: STR('Id of the sticker or icon; get_drawing_options lists them'),
  cells: LIST(LIST({ type: 'string' }, 'Texts of one row'), 'Rows of a table', { maxItems: 40 }),
  title: STR('Title (idea)'),
  side: STR('Direction (idea)', { enum: ['long', 'short', 'neutral'] }),
  link: STR('https link (idea), or link to a post like https://x.com/name/status/123 (xpost)'),
};
