// Gemeinsames Handwerkszeug der Claude-Werkzeuge (connector-tools.js, connector-draw.js, connector-more.js): verständliche
// Fehler, Zeiten, Texte prüfen und die Beschreibung der Eingaben (JSON Schema).
import crypto from 'node:crypto';

/** Verständlicher Fehler für Claude (kein Serverfehler). */
export class ToolError extends Error {}
export const fail = (text) => { throw new ToolError(text); };

export const num = (v) => typeof v === 'number' && Number.isFinite(v);
export const iso = (sec) => new Date(sec * 1000).toISOString().replace('.000Z', 'Z');
export const tidy = (v) => (num(v) ? Number(v.toPrecision(12)) : v);
/** Zahl für Übersichten auf wenige Stellen gekürzt (spart Platz in der Antwort). */
export const short = (v, digits = 5) => (num(v) ? Number(v.toPrecision(digits)) : v ?? undefined);
export const markOf = (v) => crypto.createHash('sha1').update(JSON.stringify(v)).digest('base64url').slice(0, 16);
/** Text ohne Steuerzeichen; Zeilenumbrüche nur, wenn erlaubt. */
export const clean = (v, max, lines = false) => String(v ?? '').replace(lines ? /[\u0000-\u0009\u000b-\u001f\u007f]/g : /[\u0000-\u001f\u007f]+/g, lines ? '' : ' ').trim().slice(0, max);
export const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
export const listOf = (v) => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : []);
export const noSymbol = (e) => e?.code === 'SYMBOL_ERROR' || /invalid symbol|no_such_symbol/i.test(e?.message || '');

export function toTime(v) {
  let sec = NaN;
  if (num(v)) sec = Math.abs(v) > 1e11 ? v / 1000 : v;
  else if (typeof v === 'string' && /^-?\d{1,14}$/.test(v.trim())) return toTime(Number(v));
  else if (typeof v === 'string') {
    const s = v.trim();
    // ohne Zeitzone gilt UTC (sonst nähme Node die Zeitzone dieses Rechners)
    if (/^\d{4}-\d\d-\d\d([T ]\d\d:\d\d(:\d\d(\.\d+)?)?)?\s*(Z|[+-]\d\d:?\d\d)?$/i.test(s)) sec = Date.parse(/(Z|[+-]\d\d:?\d\d)$/i.test(s.slice(10)) || s.length === 10 ? s.replace(' ', 'T') : s.replace(' ', 'T') + 'Z') / 1000;
  }
  if (!Number.isFinite(sec) || sec < -5e9 || sec > Date.now() / 1000 + 20 * 366 * 86400) fail(`Invalid time "${String(v).slice(0, 40)}". Use UTC like 2026-12-28T14:30:00Z.`);
  return Math.round(sec);
}

/** Einer der erlaubten Werte, sonst Fehler mit der Auswahl. */
export const oneOf = (v, list, name) => (list.includes(v) ? v : fail(`${name} must be one of: ${list.join(', ')}.`));
export const color = (v, name = 'color') => (typeof v === 'string' && /^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(v) ? v.toLowerCase() : fail(`${name} must look like #2962ff.`));
export const bool = (v, name) => (typeof v === 'boolean' ? v : fail(`${name} must be true or false.`));
export const range = (v, lo, hi, name) => (num(v) && v >= lo && v <= hi ? v : fail(`${name} must be a number from ${lo} to ${hi}.`));

/** Wert einer Einstellung prüfen. f: { key, type, options?, min?, max? } wie in connector-katalog.js. */
export function setting(f, v, name = f.key) {
  if (f.type === 'bool') return bool(v, name);
  if (f.type === 'color') return color(v, name);
  if (f.type === 'width') return [1, 2, 3, 4].includes(v) ? v : fail(`${name} must be 1, 2, 3 or 4.`);
  if (f.type === 'linestyle') return oneOf(v, ['solid', 'dashed', 'dotted'], name);
  if (f.type === 'select') {
    const hit = f.options.find((o) => String(o[0]) === String(v));
    return hit ? hit[0] : fail(`${name} must be one of: ${f.options.map((o) => o[0]).join(', ')}.`);
  }
  return range(v, f.min ?? -1e9, f.max ?? 1e9, name);
}
/** Mehrere Einstellungen auf einmal prüfen: { Schlüssel: Wert } gegen die Felder; unbekannte sind ein Fehler. */
export function settings(fields, given, what) {
  if (!isObj(given)) fail(`${what} must be an object.`);
  const out = {};
  for (const [k, v] of Object.entries(given)) {
    const f = fields.find((x) => x.key === k) || fail(`${what} has no setting "${clean(k, 30)}". ${fields.length ? 'Possible: ' + fields.map((x) => x.key).join(', ') : 'It has no settings of its own'}.`);
    out[k] = setting(f, v, `${what}.${k}`);
  }
  return out;
}
/** Ein Feld so, wie Claude es lesen soll. */
export const describe = (f) => ({
  key: f.key, ...(f.label && f.label !== f.key ? { label: f.label } : {}), type: f.type === 'select' ? 'choice' : f.type === 'width' ? 'width 1-4' : f.type,
  ...(f.def !== undefined ? { default: f.def } : {}), ...(f.options ? { choices: f.options.map((o) => (String(o[0]) === String(o[1]) ? o[0] : { value: o[0], means: o[1] })) } : {}),
  ...(f.min !== undefined ? { min: f.min } : {}), ...(f.max !== undefined ? { max: f.max } : {}),
});

/** Zeitrahmen-Gruppen für „sichtbar auf“ (TF_GROUPS in public/js/drawing-settings.js). */
const GROUPS = { minutes: 'min', hours: 'hour', days: 'day', weeks: 'week', months: 'month' };
export function visFrom(list) {
  if (!Array.isArray(list) || !list.length) fail('visible_on must name at least one of: minutes, hours, days, weeks, months.');
  for (const x of list) oneOf(x, Object.keys(GROUPS), 'visible_on');
  return Object.fromEntries(Object.entries(GROUPS).map(([name, k]) => [k, list.includes(name)]));
}
export const visList = (vis) => Object.entries(GROUPS).filter(([, k]) => vis?.[k] !== false).map(([name]) => name);
export const visAll = (vis) => !vis || Object.values(GROUPS).every((k) => vis[k] !== false);
/** Level: [{ value, color?, on? }] -> gespeicherte Form; fehlt die Farbe, die des gleichen Levels von vorher. */
export function levelsFrom(list, old, fallback) {
  if (!Array.isArray(list) || list.length > 40) fail('levels must be a list of up to 40 entries.');
  return list.map((l, i) => {
    if (!isObj(l) || !num(l.value)) fail(`levels[${i}] needs a numeric value.`);
    const was = old.find((x) => Math.abs(x.v - l.value) < 1e-6);
    return { v: l.value, color: l.color === undefined ? was?.color || fallback : color(l.color, `levels[${i}].color`), on: l.on === undefined ? true : bool(l.on, `levels[${i}].on`) };
  });
}

// ---------------------------------------------------------------- Beschreibung der Eingaben
export const STR = (description, more = {}) => ({ type: 'string', description, ...more });
export const NUM = (description, more = {}) => ({ type: 'number', description, ...more });
export const INT = (description, more = {}) => ({ type: 'integer', description, ...more });
export const BOOL = (description) => ({ type: 'boolean', description });
export const LIST = (items, description, more = {}) => ({ type: 'array', items, description, ...more });
export const ANY = (description) => ({ type: 'object', description, additionalProperties: true });
export const obj = (properties, required = [], description) => ({ type: 'object', ...(description ? { description } : {}), properties, required, additionalProperties: false });
export const VISIBLE_ON = LIST({ type: 'string', enum: Object.keys(GROUPS) }, 'Show only on charts with these timeframes. Default: all');
export const LEVEL_LIST = LIST(obj({ value: NUM('Level value'), color: STR('Color like #2962ff'), on: BOOL('Shown or not') }, ['value']), 'All levels; replaces the current ones', { maxItems: 40 });

export const SYMBOL = STR('Symbol as EXCHANGE:SYMBOL, for example BINANCE:BTCUSDT or NASDAQ:AAPL');
export const SYMBOL_OPT = STR('Symbol as EXCHANGE:SYMBOL. Default: the symbol open in the user\'s chart');
export const SYMBOLS = LIST({ type: 'string' }, 'Symbols as EXCHANGE:SYMBOL', { minItems: 1, maxItems: 100 });
export const TIMEFRAME = 'Minutes as a number ("1", "5", "15", "60", "240"), seconds ("10S") or "D", "W", "M" (also "2D", "3M")';
export const SESSIONS = ['regular', 'extended', 'premarket', 'postmarket', '24h'];

// Hinweise für Claude: liest nur / fügt hinzu / ändert oder löscht; WEB: Inhalte Dritter (Nachrichten, Posts)
export const READ = { readOnlyHint: true, destructiveHint: false, openWorldHint: false };
export const WEB = { readOnlyHint: true, destructiveHint: false, openWorldHint: true };
export const ADD = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false };
export const EDIT = { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false };

/** Dauer einer Kerze in Sekunden. */
export const tfSec = (tf) => {
  const m = /^(\d*)([SDWM]?)$/.exec(String(tf || 'D'));
  return m ? (Number(m[1]) || 1) * { '': 60, S: 1, D: 86400, W: 604800, M: 2629800 }[m[2]] : 86400;
};
