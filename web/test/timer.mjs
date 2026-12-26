// Prüfung des Chart-Timers (public/js/countdown.js) und der Anzeige „Markt geschlossen“ (public/js/hours.js).
// Start: node test/timer.mjs      Vor jeder Änderung an Countdown, Handelszeiten oder Watchlist laufen lassen, danach noch einmal.
//
// Die Regel, die nie wieder brechen darf: Ohne Kurs kein Timer. Egal, was die Kursquelle über die Börse meldet, spätestens
// 30 Minuten nach dem letzten Kurs ist er weg (5 Minuten, wenn sonst laufend Kurse kommen).
//   1./2. Echte Kurse von einem Feiertag (feiertag.json) – nicht im Repository, weil es fremde Kursdaten sind; fehlt sie,
//         werden diese zwei Teile übersprungen
//   3. Einzelfälle mit genauer Uhrzeit: normaler Tag, Pause am Abend, Feiertag, kurzer Tag, Laden der Seite …
//   4. Anzeige „Markt geschlossen“ (Punkt, Kopf, Blatt)
import fs from 'node:fs';

// So viel Browser, wie die Dateien beim Laden brauchen
Object.assign(globalThis, {
  window: globalThis,
  document: { documentElement: {}, addEventListener() {}, getElementById: () => null },
  localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  matchMedia: () => ({ matches: false, addEventListener() {} }),
  addEventListener() {},
});
const { CandleCountdown } = await import('../public/js/countdown.js');
const { TF_SECONDS, INTRADAY } = await import('../public/js/util.js');
const { isDense, isShut, lastPriceAt, quietMin, sessionNow, streams } = await import('../public/js/hours.js');

let wrong = 0, count = 0;
const check = (ok, text) => { count++; if (!ok) { wrong++; console.log('  FEHLER ' + text); } };
const T = (x) => Date.parse(x);

/** Schluss der laufenden Kerze (ms) oder null = kein Timer. `bar`: Beginn der letzten Kerze (ms). */
function timer({ symbol, tf, session = 'regular', info, quote, dense, bar, now }) {
  const m = /^(\d{2})(\d{2})-(\d{2})(\d{2})$/.exec(info?.times?.regular || '');
  const regular = m && [+m[1] * 60 + +m[2], +m[3] * 60 + +m[4]];
  const view = {
    on() {}, series: null, symbol, tf, session, bars: [{ time: bar / 1000 }],
    sessionTimes: info === null ? null : info?.times ? { ...info, symbol, tz: info.timezone } : { symbol },
    sessionBg: regular && regular[1] > regular[0] ? { regular, tz: info.timezone } : null,
  };
  const c = new CandleCountdown(view, { quoteOf: () => quote, dense: () => dense });
  clearTimeout(c.timer);
  c.timer = null;
  return c.closeTime(view.bars[0], now);
}
/** Beginn der Kerze, in die der letzte Kurs fiel. */
const barOf = (tf, last) => (INTRADAY.has(tf) ? Math.floor(last / (TF_SECONDS[tf] * 1000)) * TF_SECONDS[tf] * 1000 : last - (last % 86_400_000));

// ---------------------------------------------------------------- 1 und 2: echte Daten vom Feiertag
const file = new URL('feiertag.json', import.meta.url);
const holiday = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
const seen = { open: 0, shut: 0 };
for (const [symbol, { at: now, info, quote, dense }] of Object.entries(holiday || {})) {
  const last = lastPriceAt(quote) * 1000;
  if (!last || !info) continue;
  const quiet = quietMin(quote, now), broker = streams(quote) && !Object.keys(info.days).length;
  for (const lie of [false, true]) {
    const q = lie ? { ...quote, current_session: 'market' } : quote;
    for (const session of info.sessions.filter((s) => ['regular', 'extended', '24h'].includes(s))) {
      for (const tf of ['1', '5', '60', '240', 'D', 'W', 'M']) {
        const end = timer({ symbol, tf, session, info, quote: q, dense, bar: barOf(tf, last), now });
        const what = `${symbol} ${tf} ${session}${lie ? ' (Quelle behauptet „offen“)' : ''}: letzter Kurs vor ${quiet.toFixed(1)} min, `;
        if (quote.type === 'economic') check(end == null, what + 'Wirtschaftsdaten haben keinen Timer');
        else if (quiet > (dense !== false || broker ? 5 : 30)) check(end == null, what + 'aber der Timer läuft');
        else if (q.current_session === 'market') {
          // offen und frischer Kurs: der Timer ist da und endet innerhalb der Kerze
          const max = INTRADAY.has(tf) ? TF_SECONDS[tf] * 1000 : { D: 2, W: 8, M: 32 }[tf] * 86_400_000;
          if (tf !== 'D' || lie === false) check(end > now && end - now <= max, what + `aber kein Timer (${end && new Date(end).toISOString()})`);
        }
        if (!lie && tf === '5' && session === 'regular') seen[end ? 'open' : 'shut']++;
      }
    }
  }
}
if (holiday) {
  console.log(`Feiertag 2026: ${seen.shut} Symbole ohne Timer, ${seen.open} mit (heute wirklich gehandelt)`);
  check(seen.shut > 200 && seen.open > 40, 'zu wenige Symbole in feiertag.json');
} else console.log('Feiertag 2026: übersprungen (feiertag.json fehlt)');

// ---------------------------------------------------------------- 3: Einzelfälle
const NY = { timezone: 'America/New_York', sessions: ['regular', 'extended', '24h'], times: { regular: '0930-1600', premarket: '0400-0930', postmarket: '1600-2000', extended: '0400-2000', night: '2000-0400', '24h': '2000-2000' },
  days: { 20261224: { regular: '0930-1300', postmarket: '1300-1700', extended: '0400-1700', '24h': '2000-1700' }, 20261225: null, 20270101: null } };
const GOLD = { timezone: 'America/New_York', sessions: ['regular'], times: { regular: '1700-1700' }, days: {} };
const DAX = { timezone: 'Europe/Berlin', sessions: ['regular'], times: { regular: '0900-1730' }, days: { 20261224: null, 20261225: null } };
const HK = { timezone: 'Asia/Hong_Kong', sessions: ['regular'], times: { regular: '0930-1200,1300-1600' }, days: { 20261225: null } }; // 24.12. war um 12 Uhr Schluss: weiß die Kursquelle nicht
const COIN = { timezone: 'Etc/UTC', sessions: ['regular'], times: { regular: '24x7' }, days: {} };
const Q = (type, last, more) => ({ type, current_session: 'market', update_mode: 'streaming', lp_time: T(last) / 1000, ...more });
const late = { update_mode: 'delayed_streaming_900' };
const NONE = 'kein Timer';
const cases = [
  // [Fall, Symboldaten, Zeiteinheit, Beginn der letzten Kerze, jetzt, Kurs, kommt sonst jede Minute ein Kurs?, erwarteter Schluss (UTC)]
  ['Gold, Kurs frisch', GOLD, '5', '2026-12-28T17:00Z', '2026-12-28T17:02:00Z', Q('commodity', '2026-12-28T17:01:58Z'), true, '2026-12-28T17:05:00Z'],
  ['Gold, Pause am Abend seit 3 Minuten', GOLD, '5', '2026-12-28T21:55Z', '2026-12-28T22:03:00Z', Q('commodity', '2026-12-28T21:59:59Z'), true, '2026-12-28T22:05:00Z'],
  ['Gold, Pause am Abend seit 6 Minuten', GOLD, '5', '2026-12-28T21:55Z', '2026-12-28T22:06:00Z', Q('commodity', '2026-12-28T21:59:59Z'), true, NONE],
  ['Gold, erster Kurs nach der Pause', GOLD, '5', '2026-12-28T23:00Z', '2026-12-28T23:00:06Z', Q('commodity', '2026-12-28T23:00:05Z'), true, '2026-12-28T23:05:00Z'],
  ['Gold, Weihnachten, Stunde', GOLD, '60', '2026-12-24T18:00Z', '2026-12-25T10:30:00Z', Q('commodity', '2026-12-24T18:44:05Z'), true, NONE],
  ['Gold, Weihnachten, Tag', GOLD, 'D', '2026-12-23T22:00Z', '2026-12-25T10:30:00Z', Q('commodity', '2026-12-24T18:44:05Z'), true, NONE],
  ['Gold, Weihnachten, Woche', GOLD, 'W', '2026-12-20T22:00Z', '2026-12-25T10:30:00Z', Q('commodity', '2026-12-24T18:44:05Z'), true, NONE],
  ['Gold, Weihnachten, noch keine Handelszeiten', null, '5', '2026-12-24T18:40Z', '2026-12-25T10:30:00Z', Q('commodity', '2026-12-24T18:44:05Z'), undefined, NONE],
  ['Gold, Weihnachten, noch kein Kurs', GOLD, '5', '2026-12-24T18:40Z', '2026-12-25T10:30:00Z', undefined, undefined, NONE],
  ['Gold, Weihnachten, Tag, noch kein Kurs', GOLD, 'D', '2026-12-23T22:00Z', '2026-12-25T10:30:00Z', undefined, undefined, NONE],
  ['Gold, normaler Tag, noch kein Kurs, Kerze läuft', GOLD, '5', '2026-12-28T17:00Z', '2026-12-28T17:02:00Z', undefined, undefined, '2026-12-28T17:05:00Z'],
  ['Gold, normaler Tag, Handelszeiten nicht ladbar', undefined, '5', '2026-12-28T16:55Z', '2026-12-28T17:02:00Z', Q('commodity', '2026-12-28T17:01:58Z'), true, '2026-12-28T17:05:00Z'],
  ['Devisen, Broker mit Angabe „immer offen“, Feiertag', COIN, '5', '2026-12-25T00:00Z', '2026-12-25T13:00:00Z', Q('forex', '2026-12-25T00:04:00Z'), true, NONE],
  ['Apple, normaler Tag', NY, '5', '2026-12-28T17:00Z', '2026-12-28T17:02:00Z', Q('stock', '2026-12-28T17:01:59Z'), true, '2026-12-28T17:05:00Z'],
  ['Apple, normaler Tag, Stunde vor Schluss', NY, '60', '2026-12-28T20:30Z', '2026-12-28T20:40:00Z', Q('stock', '2026-12-28T20:39:59Z'), true, '2026-12-28T21:00:00Z'],
  ['Apple, normaler Tag, Tag', NY, 'D', '2026-12-28T14:30Z', '2026-12-28T17:02:00Z', Q('stock', '2026-12-28T17:01:59Z'), true, '2026-12-28T21:00:00Z'],
  ['Apple, Heiligabend, Tag (Schluss 13 Uhr New York)', NY, 'D', '2026-12-24T14:30Z', '2026-12-24T17:02:00Z', Q('stock', '2026-12-24T17:01:59Z'), true, '2026-12-24T18:00:00Z'],
  ['Apple, Feiertag', NY, '5', '2026-12-24T17:55Z', '2026-12-25T15:02:00Z', Q('stock', '2026-12-24T17:59:59Z', { current_session: 'holiday' }), true, NONE],
  ['Apple, nachbörslich, Chart nur Börsenzeit', NY, '5', '2026-12-28T20:55Z', '2026-12-28T21:12:00Z', Q('stock', '2026-12-28T21:00:00Z', { current_session: 'post_market', rtc_time: T('2026-12-28T21:11:58Z') / 1000 }), true, NONE],
  ['Apple, noch kein Kurs, Kerze läuft', NY, '5', '2026-12-28T17:00Z', '2026-12-28T17:02:00Z', undefined, undefined, '2026-12-28T17:05:00Z'],
  ['Aktie im Handel ausgesetzt, seit 6 Minuten kein Kurs', NY, '5', '2026-12-28T16:55Z', '2026-12-28T17:02:00Z', Q('stock', '2026-12-28T16:55:58Z'), true, NONE],
  ['Seltene Aktie, seit 20 Minuten kein Handel', NY, '5', '2026-12-28T16:40Z', '2026-12-28T17:02:00Z', Q('stock', '2026-12-28T16:42:00Z'), false, '2026-12-28T17:05:00Z'],
  ['Seltene Aktie, seit 31 Minuten kein Handel', NY, '5', '2026-12-28T16:30Z', '2026-12-28T17:02:00Z', Q('stock', '2026-12-28T16:31:00Z'), false, NONE],
  ['Kürzerer Tag, den die Kursquelle nicht kennt (Hongkong, 24.12.)', HK, '5', '2026-12-24T03:55Z', '2026-12-24T06:02:00Z', Q('stock', '2026-12-24T04:08:00Z', late), true, NONE],
  ['Dax verzögert, letzte Kerze 15 Minuten alt', DAX, '5', '2026-12-28T10:45Z', '2026-12-28T11:02:00Z', Q('index', '2026-12-28T10:46:50Z', late), true, '2026-12-28T11:05:00Z'],
  ['Dax verzögert, Feiertag, Quelle sagt „offen“', DAX, 'D', '2026-12-23T08:00Z', '2026-12-25T11:02:00Z', Q('index', '2026-12-23T16:30:00Z', late), true, NONE],
  ['Bitcoin', COIN, '60', '2026-12-25T13:00Z', '2026-12-25T13:20:00Z', Q('spot', '2026-12-25T13:19:59Z'), true, '2026-12-25T14:00:00Z'],
  ['Bitcoin, Tag', COIN, 'D', '2026-12-25T00:00Z', '2026-12-25T13:20:00Z', Q('spot', '2026-12-25T13:19:59Z'), true, '2026-12-26T00:00:00Z'],
  ['Bitcoin, Börse ausgefallen seit 10 Minuten', COIN, '60', '2026-12-25T13:00Z', '2026-12-25T13:30:00Z', Q('spot', '2026-12-25T13:20:00Z'), true, NONE],
  ['Eingestelltes Krypto-Paar, letzter Kurs vor Monaten', COIN, 'D', '2026-03-03T00:00Z', '2026-12-25T13:30:00Z', Q('spot', '2026-03-03T13:20:00Z'), false, NONE],
  ['Kurs ohne Uhrzeit, Kerze läuft', COIN, '5', '2026-12-25T13:15Z', '2026-12-25T13:18:00Z', { type: 'spot', current_session: 'market' }, false, '2026-12-25T13:20:00Z'],
  ['Kurs ohne Uhrzeit, Kerze von gestern', COIN, '5', '2026-12-24T13:15Z', '2026-12-25T13:18:00Z', { type: 'spot', current_session: 'market' }, false, NONE],
  ['Inflation (Wirtschaftsdaten)', COIN, 'M', '2026-12-01T00:00Z', '2026-12-28T17:02:00Z', { type: 'economic' }, false, NONE],
  ['Nachthandel, letzte Kerze 10 Minuten alt', { ...NY, session: '24h' }, '5', '2026-12-29T02:45Z', '2026-12-29T03:02:00Z', Q('stock', '2026-12-28T21:00:00Z', { current_session: 'out_of_session' }), false, '2026-12-29T03:05:00Z'],
  ['Nachthandel, seit einer Stunde keine Kerze', { ...NY, session: '24h' }, '5', '2026-12-29T01:45Z', '2026-12-29T03:02:00Z', Q('stock', '2026-12-28T21:00:00Z', { current_session: 'out_of_session' }), false, NONE],
];
for (const [name, info, tf, bar, now, quote, dense, want] of cases) {
  const end = timer({ symbol: 'X:Y', tf, session: info?.session, info, quote, dense, bar: T(bar), now: T(now) });
  check(want === NONE ? end == null : end === T(want), `${name}: ${end ? new Date(end).toISOString() : NONE}, erwartet ${want}`);
}

// ---------------------------------------------------------------- 4: Anzeige „Markt geschlossen“
const shut = [
  // [Fall, Symboldaten, jetzt, Kurs, kommt sonst jede Minute ein Kurs?, erwartet]
  ['Gold, Weihnachten', GOLD, '2026-12-25T10:30Z', Q('commodity', '2026-12-24T18:44Z'), false, true],
  ['Gold, seit 9 Minuten kein Kurs', GOLD, '2026-12-28T22:09Z', Q('commodity', '2026-12-28T22:00Z'), false, false],
  ['Gold, Handelszeiten noch unbekannt', undefined, '2026-12-25T10:30Z', Q('commodity', '2026-12-24T18:44Z'), false, false],
  ['Devisen, Broker mit Angabe „immer offen“', COIN, '2026-12-25T10:30Z', Q('forex', '2026-12-25T00:04Z'), false, true],
  ['Nasdaq 100, kurzer Tag, den die Quelle nicht kennt', NY, '2026-12-28T19:15Z', Q('index', '2026-12-28T18:00Z'), true, true],
  ['Seltene Aktie, seit 3 Stunden kein Handel', NY, '2026-12-28T19:15Z', Q('stock', '2026-12-28T16:00Z'), false, false],
  ['Dax verzögert, 9:10 Uhr, erster Kurs kommt erst 9:15', DAX, '2026-12-28T08:10Z', Q('index', '2026-12-23T16:30Z', late), true, false],
  ['Dax verzögert, 9:40 Uhr und immer noch kein Kurs', DAX, '2026-12-28T08:40Z', Q('index', '2026-12-23T16:30Z', late), true, true],
  ['Kleine Kryptowährung, seit 5 Stunden kein Handel', COIN, '2026-12-25T10:30Z', Q('spot', '2026-12-25T05:30Z'), false, false],
  ['Eingestelltes Krypto-Paar', COIN, '2026-12-25T10:30Z', Q('spot', '2026-03-03T05:30Z'), false, true],
];
for (const [name, info, now, quote, dense, want] of shut) check(isShut(quote, 'market', info, dense, T(now)) === want, `Anzeige: ${name}: erwartet ${want ? 'geschlossen' : 'offen'}`);

const bars = (gaps) => { let t = 1e9; return [{ time: t }, ...gaps.map((g) => ({ time: (t += g * 60) }))]; };
check(isDense(bars(Array(49).fill(1))), 'jede Minute ein Kurs: dicht');
check(isDense(bars([...Array(30).fill(1), 1050, ...Array(18).fill(1)])), 'eine Nacht dazwischen: trotzdem dicht');
check(!isDense(bars(Array(49).fill(1).map((x, i) => (i % 6 ? 1 : 4)))), 'viele Lücken: nicht dicht');
check(!isDense(bars(Array(20).fill(1))), 'zu wenige Kerzen: nicht dicht');
const s = sessionNow(NY, 'regular', T('2026-12-24T17:00Z'));
check(s?.start === T('2026-12-24T14:30Z') && s.end === T('2026-12-24T18:00Z'), 'laufende Sitzung an Heiligabend');

console.log(wrong ? `${wrong} von ${count} Prüfungen falsch` : `alles gut (${count} Prüfungen)`);
process.exit(wrong ? 1 : 0);
