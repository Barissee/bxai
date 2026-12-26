// Ohne eigene TradingView-Zugangsdaten startet der Server nicht (server.js lädt diese Datei zuerst).
// Eintragen: npm start fragt danach (setup.js), oder .env.example nach .env kopieren und ausfüllen.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';

export const ENV_FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), '.env');

/** Stehen eigene Zugangsdaten in .env (oder in den Umgebungsvariablen)? */
export function hasLogin() {
  let file = {};
  try {
    file = parseEnv(fs.readFileSync(ENV_FILE, 'utf8'));
  } catch { /* noch keine .env */ }
  const env = { ...process.env, ...file };
  const set = (k) => !!String(env[k] || '').trim();
  return (set('TV_SESSION') && set('TV_SIGNATURE')) || (set('TV_USERNAME') && set('TV_PASSWORD'));
}

export const HELP = `Es fehlen deine eigenen TradingView-Zugangsdaten. / Your own TradingView login is missing.
  - "npm start" im Ordner web fragt danach / asks for it, oder / or
  - .env.example nach .env kopieren und ausfüllen / copy .env.example to .env and fill it in.`;

if (path.basename(process.argv[1] || '') !== 'setup.js' && !hasLogin()) {
  console.error(HELP);
  process.exit(1);
}
