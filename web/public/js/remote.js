// Änderungen von Claude (connector-tools.js) in einem offenen Fenster anwenden. Symbol, Zeitrahmen, Indikatoren, Farben usw.
// folgen sonst nicht, wenn sie anderswo geändert werden: Jedes Gerät zeigt seinen eigenen Chart. Was Claude ändert, soll aber
// zu sehen sein – sofort, oder sobald man vom Handy aus wieder hierher wechselt.
//
// Dazu schreibt der Server neben den Werten eine Marke (Schlüssel „claude.act“):
//   { n, keys: { <Schlüssel>: { n, v? } }, cmds: [{ n, at, name, args }] }     n = fortlaufende Nummer der Änderung
// Angewendet wird, was eine höhere Nummer hat als die zuletzt gesehene. v (nur Symbol, Zeitrahmen …): gilt nur, solange der
// Wert im Konto noch dieser ist. cmds: einmalige Schritte (Bereich öffnen, zu einem Datum springen), höchstens 10 Minuten
// alt; von mehreren gleichen zählt der letzte. shown: war schon in einem anderen Fenster zu sehen, beim Öffnen nicht nachholen.
import { store } from './util.js';

export const ACT = 'claude.act';
const MAX_AGE = 10 * 60_000;

/** apply: { Schlüssel: fn(alle geänderten Schlüssel) }, commands: { Name: fn(args) }; who: Konto (Merker je Gerät). */
export function initRemote({ apply, commands, who }) {
  const done = 'fv.claudeDone.' + who; // zuletzt ausgeführter Schritt auf diesem Gerät (übersteht das Neuladen)
  const at = () => store.get(ACT, null);
  let seen = at()?.n || 0, timer = 0;

  function runCommands(m, from, opening = false) {
    const open = (m?.cmds || []).filter((c) => c.n > from && Math.abs(Date.now() - c.at) <= MAX_AGE && Object.hasOwn(commands, c.name));
    for (const c of open.filter((x, i) => !(opening && x.shown) && !open.some((y, k) => k > i && y.name === x.name))) {
      try { localStorage.setItem(done, String(c.n)); } catch { /* kein Speicher */ }
      try { commands[c.name](c.args || {}); } catch (e) { console.error('[claude]', c.name, e); }
    }
  }
  function run() {
    timer = 0;
    const m = at();
    if (!m || !(m.n > seen)) return;
    const from = seen;
    seen = m.n;
    const keys = new Set(Object.entries(m.keys || {}).filter(([k, e]) => e?.n > from && (e.v === undefined || JSON.stringify(store.get(k, null)) === JSON.stringify(e.v))).map(([k]) => k));
    const fns = new Set([...keys].map((k) => apply[k]).filter(Boolean)); // mehrere Schlüssel, ein Schritt: nur einmal
    for (const fn of fns) {
      try { fn(keys); } catch (e) { console.error('[claude]', e); }
    }
    runCommands(m, from);
  }
  // erst, wenn alle Werte derselben Nachricht übernommen sind (die Marke kann vor ihnen dran sein)
  addEventListener('fv-store', (e) => { if (e.detail?.key === ACT) timer ||= setTimeout(run); });
  // Beim Start sind alle Werte schon drin; offen ist höchstens ein Schritt, um den man Claude gerade erst gebeten hat
  setTimeout(() => {
    let last = 0;
    try { last = Number(localStorage.getItem(done)) || 0; } catch { /* kein Speicher */ }
    runCommands(at(), last, true);
  }, 600);
}
