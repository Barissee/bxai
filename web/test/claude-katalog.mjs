// Liste aller Indikatoren und Zeichenwerkzeuge mit ihren Einstellungen für Claude (connector-katalog.js), direkt aus dem
// Code der Seite (public/js/indicators.js, drawing-settings.js, drawings.js …).
// Prüfen:      node test/claude-katalog.mjs            meldet, wenn die Liste nicht mehr zum Code passt
// Neu bauen:   node test/claude-katalog.mjs --bauen    nach jeder Änderung an Indikatoren oder Zeichenwerkzeugen
import fs from 'node:fs';

// So viel Browser, wie die Dateien beim Laden brauchen
const el = () => new Proxy(function () {}, { get: (o, k) => (k === Symbol.toPrimitive ? () => 0 : k === 'width' ? 50 : el()), apply: () => el(), set: () => true });
Object.assign(globalThis, {
  window: globalThis,
  document: { documentElement: { dataset: {} }, addEventListener() {}, getElementById: () => el(), querySelector: () => null, querySelectorAll: () => [], createElement: () => el(), body: el() },
  localStorage: { getItem: (k) => (k === 'fv.lang' ? '"en"' : null), setItem() {}, removeItem() {} },
  matchMedia: () => ({ matches: false, addEventListener() {} }),
  addEventListener() {}, location: { hash: '', search: '', pathname: '/' }, Path2D: class {}, Image: class {}, devicePixelRatio: 1,
});
const { t } = await import('../public/js/i18n.js');
const { DEFS } = await import('../public/js/indicators.js');
const { TOOLS } = await import('../public/js/drawings.js');
const { OPT_TOOLS, OPT_TYPES } = await import('../public/js/optlevels.js');
const { describeTool } = await import('../public/js/drawing-settings.js');
const { ICONS, STICKERS } = await import('../public/js/artlib.js');
const { CHART_TYPES } = await import('../public/js/chart.js');

const options = (list) => list.map((o) => (Array.isArray(o) ? [o[0], t(String(o[1]))] : [o, String(o)]));
const field = (f, row = '') => ({
  key: f.key, label: [row, f.label && t(f.label)].filter(Boolean).join(' – ') || f.key,
  type: f.options ? 'select' : f.type || 'number', def: f.def,
  ...(f.options ? { options: options(f.options) } : {}), ...(f.min !== undefined ? { min: f.min } : {}), ...(f.max !== undefined ? { max: f.max } : {}),
});
const flat = (list) => list.flatMap((f) => (f.type === 'row' ? f.fields.map((x) => field(x, t(f.label))) : [field(f)]));

const indicators = Object.fromEntries(Object.entries(DEFS).map(([type, d]) => [type, {
  name: t(d.name), short: d.short, group: t(d.group), pane: d.overlay ? 'price' : 'own',
  params: (d.params || []).map((p) => field(p)),
  lines: (d.lines || []).map((l) => ({ key: l.key, label: t(l.label || l.key), ...(l.color ? { color: l.color } : {}), ...(l.width ? { width: l.width } : {}), ...(l.kind ? { kind: l.kind } : {}) })),
  ...(d.levels ? { levels: d.levels } : {}),
}]));
const drawings = {};
for (const [type, d] of Object.entries({ ...TOOLS, ...OPT_TOOLS })) {
  if (type === 'cursor' || type === 'optProfileVol') continue;
  const x = describeTool(type);
  drawings[type] = {
    name: t(d.label), n: d.multi || d.free ? 0 : d.n, ...(d.color ? { color: d.color } : {}), ...(OPT_TYPES.has(type) ? { data: true } : {}),
    inputs: flat(x.inputs), ...(x.levels ? { levels: x.levels.map((l) => ({ v: +l.v.toFixed(6), color: l.color, on: l.on !== false })) } : {}),
    can: ['color', 'line', 'fill', 'labels', 'text'].filter((k) => x[k]), ...(x.size ? { size: t(x.size) } : {}),
  };
}
const katalog = {
  indicators, drawings, chartTypes: CHART_TYPES.map((c) => [c.id, t(c.label)]),
  icons: ICONS.flatMap(([, set]) => Object.keys(set)), stickers: STICKERS.flatMap(([, list]) => list),
};
const text = `// Erzeugt von test/claude-katalog.mjs – nicht von Hand ändern (neu bauen: node test/claude-katalog.mjs --bauen).
// Alle Indikatoren und Zeichenwerkzeuge der Seite mit ihren Einstellungen, für connector-more.js und connector-tools.js.
export default ${JSON.stringify(katalog, null, 1)};
`;
const file = new URL('../connector-katalog.js', import.meta.url);
if (process.argv.includes('--bauen')) {
  fs.writeFileSync(file, text);
  console.log('connector-katalog.js gebaut:', Object.keys(indicators).length, 'Indikatoren,', Object.keys(drawings).length, 'Zeichenwerkzeuge');
} else {
  const same = fs.existsSync(file) && fs.readFileSync(file, 'utf8').replaceAll('\r\n', '\n') === text;
  console.log(same ? 'connector-katalog.js passt zum Code.' : 'connector-katalog.js ist veraltet: node test/claude-katalog.mjs --bauen');
  process.exitCode = same ? 0 : 1;
}
process.exit();
