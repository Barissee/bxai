// Server-Log (server.log): Uhrzeit vor jeder Zeile, damit man sieht, wann etwas passiert ist.
// Fehler der TradingView-Bibliothek kommen als eine Zeile statt als Block über 40 Zeilen, und dieselbe Meldung
// höchstens alle 10 Minuten (sonst füllt z. B. ein Netzwerk-Aussetzer das Log mit immer gleichen Zeilen).
// Wird als Erstes in server.js geladen, damit auch Meldungen beim Start schon eine Uhrzeit haben.

const pad = (n) => String(n).padStart(2, '0');

/** Ortszeit als „2026-12-04 21:15:03“. */
export function stamp(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

/** Fehler in einer Zeile: „CODE Meldung (Ursache)“ – die Ursache nur, wenn sie nicht schon in der Meldung steht. */
export function brief(e) {
  if (!(e instanceof Error)) return String(e);
  let s = e.message || e.name;
  for (let c = e.cause, i = 0; c instanceof Error && i < 4; c = c.cause, i++) {
    if (c.message && !s.includes(c.message)) s += ` (${c.message})`;
  }
  return typeof e.code === 'string' && e.code && !s.startsWith(e.code) ? `${e.code} ${s}` : s;
}

// Die letzten Warnungen/Fehler im Speicher (Admin-Panel → Server → Letzte Meldungen)
const RECENT_MAX = 200;
const recent = [];
/** Letzte Warnungen und Fehler, neueste zuerst: [{ t, level, text }]. */
export const recentLog = () => recent.slice().reverse();
function remember(level, args) {
  if (level !== 'warn' && level !== 'error') return;
  const text = args.map((a) => (a instanceof Error ? brief(a) : typeof a === 'string' ? a : (() => { try { return JSON.stringify(a); } catch { return String(a); } })())).join(' ');
  recent.push({ t: Date.now(), level, text: text.slice(0, 1000) });
  if (recent.length > RECENT_MAX) recent.shift();
}

const REPEAT_MS = 10 * 60_000;
const seen = new Map(); // Text einer TradingView-Meldung -> zuletzt geschrieben

for (const level of ['log', 'info', 'warn', 'error']) {
  const write = console[level].bind(console);
  console[level] = (...args) => {
    if (args[0] === '[tradingview]') {
      args = args.map((a) => (a instanceof Error ? brief(a) : a));
      const text = args.map(String).join(' ');
      const now = Date.now();
      if (now - (seen.get(text) || 0) < REPEAT_MS) return;
      seen.delete(text); // ans Ende rücken: verdrängt wird die am längsten nicht mehr gesehene Meldung
      seen.set(text, now);
      if (seen.size > 200) seen.delete(seen.keys().next().value);
    }
    remember(level, args);
    if (typeof args[0] === 'string') args[0] = `${stamp()} ${args[0]}`;
    else args.unshift(stamp());
    write(...args);
  };
}
