// Erster Start: fragt nach den eigenen TradingView-Zugangsdaten und schreibt sie nach .env (bleibt auf diesem Rechner,
// steht in .gitignore). Sind sie schon da, passiert nichts. Neu eingeben: .env löschen und noch einmal starten.
import fs from 'node:fs';
import readline from 'node:readline';
import { ENV_FILE, HELP, hasLogin } from './logincheck.js';

if (hasLogin()) process.exit(0);
if (!process.stdin.isTTY) {
  console.error(HELP);
  process.exit(1);
}

const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
rl.on('SIGINT', () => { console.log(); process.exit(1); });
/** Frage stellen, bis etwas eingegeben ist; hidden: Eingabe nicht anzeigen. */
async function ask(text, { hidden = false, ok = (v) => !!v } = {}) {
  for (;;) {
    const answer = await new Promise((resolve) => {
      const write = rl._writeToOutput;
      rl.question(text, (v) => {
        rl._writeToOutput = write;
        if (hidden) console.log();
        resolve(v.trim());
      });
      if (hidden) rl._writeToOutput = () => {};
    });
    if (ok(answer)) return answer;
  }
}
/** Wert so in Anführungszeichen setzen, dass .env ihn unverändert wieder liest. */
function quote(v) {
  const q = ["'", '"', '`'].find((c) => !v.includes(c));
  if (!q) throw new Error('Der Wert enthält \' und " und ` zugleich – bitte .env von Hand ausfüllen.');
  return q + v + q;
}

console.log(`
Diese Seite braucht dein eigenes TradingView-Konto. / This site needs your own TradingView account.
Die Daten bleiben auf diesem Rechner (web/.env). / They stay on this computer (web/.env).

  1  Cookies sessionid + sessionid_sign (geht auch mit 2FA / works with 2FA)
  2  Benutzername + Passwort (nur ohne 2FA / only without 2FA)
`);
const way = await ask('1 / 2: ', { ok: (v) => v === '1' || v === '2' });
if (way === '1') console.log('Browser: tradingview.com > F12 > Anwendung/Application > Cookies');
const fields = way === '1'
  ? [['TV_SESSION', 'sessionid: ', true], ['TV_SIGNATURE', 'sessionid_sign: ', true]]
  : [['TV_USERNAME', 'Benutzername / Username: ', false], ['TV_PASSWORD', 'Passwort / Password (unsichtbar / hidden): ', true]];
const lines = [];
for (const [key, text, hidden] of fields) lines.push(`${key}=${quote(await ask(text, { hidden }))}`);
rl.close();

const old = fs.existsSync(ENV_FILE) ? fs.readFileSync(ENV_FILE, 'utf8').split(/\r?\n/).filter((l) => l.trim() && !/^\s*TV_(SESSION|SIGNATURE|USERNAME|PASSWORD)\s*=/.test(l)) : [];
fs.writeFileSync(ENV_FILE, [...old, ...lines, ''].join('\n'), { mode: 0o600 });
console.log('Gespeichert. / Saved.\n');
