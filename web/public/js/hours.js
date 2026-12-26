// Handelszeiten eines Symbols je Handelstag – mit verkürzten Tagen (z. B. Heiligabend: US-Börsen nur bis 13:00 New York),
// Feiertagen und den Handelstagen der Woche. Grundlage ist /api/symbol:
//   timezone  Zeitzone der Börse
//   times     Zeiten an normalen Tagen: { regular: '0930-1600', premarket: …, postmarket: …, extended: …, night: … }
//   days      abweichende Tage ab heute: { '20261224': { regular: '0930-1300', … }, '20261225': null } (null = kein Handel)
//   early     verkürzte Tage, auch vergangene: [[von, bis], …] in Unix-Sekunden, vom frühen bis zum üblichen Schluss
//
// Format von TradingView: „0930-1600“, mehrere mit Komma, „2000-0400“ über Mitternacht (gehört zum Handelstag, an dem es
// endet), „2000-2000“ = 24 Stunden, „:23456“ = Handelstage (1 = So … 7 = Sa; ohne Angabe Mo–Fr), „24x7“ = immer,
// „1700F2-1200F1“ = beginnt zwei Tage und endet einen Tag vor dem Handelstag („F“ allein = ein Tag), „A|B:6“ = freitags gilt B,
// sonst A, „alt#JJJJMMTT/neu“ = ab dem Datum gilt „neu“ (die Liste reicht auch in die Zukunft, z. B. für die Sommerzeit).

const DAY_MIN = 1440;
const PART = /^(\d{2})(\d{2})(?:F(\d?))?-(\d{2})(\d{2})(?:F(\d?))?/;
const daysBack = (f) => (f == null ? 0 : +(f || 1)) * DAY_MIN;

const utc = (day, n = 0) => new Date(Date.UTC(+day.slice(0, 4), +day.slice(4, 6) - 1, +day.slice(6, 8) + n));
/** Kalendertag „JJJJMMTT“, n Tage nach `day`. */
export const addDays = (day, n) => utc(day, n).toISOString().slice(0, 10).replaceAll('-', '');

const fmts = {};
/** Kalendertag („JJJJMMTT“) und Minute des Tages an der Börse. */
export function exchangeClock(tz, ms = Date.now()) {
  const f = (fmts[tz] ??= new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }));
  const p = {};
  for (const x of f.formatToParts(new Date(ms))) p[x.type] = x.value;
  return { day: p.year + p.month + p.day, min: (+p.hour % 24) * 60 + +p.minute + +p.second / 60 };
}

/** Abschnitte der Sitzung `id` am Handelstag `day`: [[Beginn, Ende], …] in Minuten ab 00:00 (negativ = am Vorabend). */
export function sessionsOn(info, id, day) {
  const own = info?.days?.[day];
  const spec = own === null ? '' : own?.[id] ?? info?.times?.[id];
  if (!spec) return [];
  const cur = spec.split('/').map((x) => x.split('#')).find(([, until]) => !until || day < until)[0].replace(/^\d;/, '');
  if (/24x7/i.test(cur)) return [[0, DAY_MIN]];
  let alts = cur.split('|').map((x) => ({ x, on: /:(\d+)/.exec(x)?.[1] }));
  if (own?.[id] == null) {
    // Zeiten für diesen Wochentag; hat er keine eigenen, gelten Mo–Fr die allgemeinen
    const wd = String(utc(day).getUTCDay() + 1);
    const mine = alts.filter((y) => y.on?.includes(wd));
    alts = mine.length ? mine : '23456'.includes(wd) ? alts.filter((y) => !y.on) : [];
  }
  const out = [];
  for (const part of alts.flatMap((y) => y.x.split(/[,U]/))) {
    const m = PART.exec(part);
    if (!m) continue;
    let a = +m[1] * 60 + +m[2] - daysBack(m[3]);
    let b = +m[4] * 60 + +m[5] - daysBack(m[6]);
    if (!a && !b) b = DAY_MIN; // „0000-0000“: der ganze Tag
    if (a >= b) a -= DAY_MIN;
    out.push([a, b]);
  }
  return out;
}

/** Abschnitte der Sitzungen `ids` von gestern bis in zehn Tagen, Minuten ab 00:00 von `day`: [{ id, a, b }]. */
export function plan(info, ids, day) {
  const out = [];
  for (let d = -1; d <= 10; d++) {
    const trade = addDays(day, d);
    for (const id of ids) for (const [a, b] of sessionsOn(info, id, trade)) out.push({ id, a: a + d * DAY_MIN, b: b + d * DAY_MIN });
  }
  return out.sort((x, y) => x.a - y.a);
}

/** Laufende Sitzung `id`: { start, end } (ms) oder null (geschlossen oder Handelszeiten unbekannt). */
export function sessionNow(info, id, ms = Date.now()) {
  if (!info?.times?.[id] || !info.timezone) return null;
  const c = exchangeClock(info.timezone, ms), min = Math.floor(c.min);
  const cur = plan(info, [id], c.day).find((x) => x.a <= min && min < x.b);
  if (!cur) return null;
  const start = (Math.floor(ms / 60_000) - (min - cur.a)) * 60_000;
  return { start, end: start + (cur.b - cur.a) * 60_000 };
}

// ---------------------------------------------------------------- Wird wirklich gehandelt?
// Was die Kursquelle über die Börse meldet, reicht nicht: An Feiertagen, in Pausen, an verkürzten Tagen, bei Ausfällen und bei
// eingestellten Symbolen sagt sie oft weiter „offen“. Beweis ist deshalb immer der letzte Kurs.

/** Zeit des letzten Kurses (Unix-Sekunden, auch vor-/nachbörslich) oder 0. */
export const lastPriceAt = (q) => Math.max(q?.lp_time || 0, q?.rtc_time || 0);
/** So viele Minuten kam kein Kurs (Verzögerung der Kursquelle abgezogen); NaN, wenn die Zeit des letzten Kurses unbekannt ist. */
export function quietMin(q, now = Date.now(), last = lastPriceAt(q)) {
  const delay = /^delayed/.test(q?.update_mode) ? parseInt(q.update_mode.split('_').pop(), 10) || 900 : 0;
  return last ? (now / 1000 - last - delay) / 60 : NaN;
}
/** Kennt die Kursquelle die Feiertage? Bei Börsen ja (`days` ist dann nie leer), bei Kursen von Brokern und Krypto nein. */
const hasCalendar = (info) => Object.keys(info?.days || {}).length > 0;
const WEEKEND = ['20260103', '20260104']; // irgendein Samstag und Sonntag
/** Arten, bei denen in einem offenen Markt laufend Kurse kommen. */
export const streams = (q) => /^(forex|commodity|index|cfd)$/.test(q?.type);
/** Kommt bei dem Symbol sonst fast jede Minute ein Kurs? `bars`: seine letzten 50 Minutenkerzen. */
export function isDense(bars) {
  const b = bars.slice(-50);
  return b.length === 50 && b.filter((x, i) => i && x.time - b[i - 1].time <= 60).length >= 45;
}
/**
 * So viele Minuten darf der letzte Kurs alt sein, damit der Countdown läuft: 5, wenn sonst laufend Kurse kommen (Broker-Kurse wie
 * Gold, Devisen, Index-CFDs; sonst sagt es `dense()`: true, false oder undefined = noch nicht bekannt), 30 bei wenig gehandelten.
 */
export const quietLimit = (q, info, dense) => ((streams(q) && !hasCalendar(info)) || dense() !== false ? 5 : 30);
/** Geschlossen, obwohl die Kursquelle `phase` „offen“ meldet? Für Punkt, Kopf und Blatt: erst, wenn es sicher ist. */
export function isShut(q, phase, info, dense, now = Date.now()) {
  const quiet = quietMin(q, now);
  if (!(quiet > 10) || !info?.days) return false;
  if (dense && (phase === 'market' || streams(q))) {
    // Stille zählt ab Beginn der Sitzung: Verzögerte Kurse kommen am Morgen erst nach 15 Minuten, die Börse ist trotzdem offen
    const start = (sessionNow(info, 'regular', now)?.start || 0) / 1000;
    if (quietMin(q, now, Math.max(lastPriceAt(q), start)) > 10) return true;
  }
  if (hasCalendar(info)) return false;
  return streams(q) || quiet > (WEEKEND.every((d) => sessionsOn(info, 'regular', d).length) ? 1440 : 60);
}

/** Verkürzter Tag, dessen früher Schluss heute ist oder war: [früher, üblicher Schluss] (Unix-Sekunden) oder null. */
export function earlyToday(info, ms = Date.now()) {
  if (!info?.early?.length || !info.timezone) return null;
  const { day } = exchangeClock(info.timezone, ms);
  return info.early.find(([from]) => Math.abs(from * 1000 - ms) < 86_400_000 && exchangeClock(info.timezone, from * 1000).day === day) || null;
}
