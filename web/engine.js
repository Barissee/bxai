// Steckplatz für eine Elliott-Wellen-Erkennung. In diesem Repository ist KEINE Erkennung enthalten:
// Der Knopf „Elliott“ meldet dann, dass keine eingebaut ist. Alles andere läuft ohne sie.
//
// Eigene Erkennung einbauen: ein ES-Modul schreiben und seinen Pfad in FV_ELLIOTT_ENGINE eintragen. Es exportiert
//   export async function analyze(bars, { levels, patterns, fixed }) { return { pattern } }
// bars: [{ time (Unix-Sekunden), open, high, low, close }]; das Ergebnis beschreibt README.md („Elliott wave engine“).
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const FILE = process.env.FV_ELLIOTT_ENGINE ? path.resolve(process.env.FV_ELLIOTT_ENGINE) : '';
const missing = () => Object.assign(new Error('Keine Elliott-Erkennung eingebaut (siehe README)'), { expected: true });
const TIMEOUT = 60_000;

/** Erlaubte Werte für `patterns` in /api/elliott. */
export const PATTERN_SETS = ['standard', 'alle', 'impuls', 'korrektur'];

let loading = null, loadedAt = null;

/** Erkennung laden (einmal). Ohne eingetragenes Modul: null. */
export function ensureBuilt() {
  if (!FILE) return Promise.resolve(null);
  loading ??= import(pathToFileURL(FILE).href).then((m) => {
    if (typeof m.analyze !== 'function') throw new Error('Das Modul exportiert keine Funktion analyze()');
    loadedAt = Date.now();
    return m;
  }).catch((e) => {
    loading = null;
    throw e;
  });
  return loading;
}

/** Kerzen untersuchen lassen. */
export async function analyze(bars, opts = {}) {
  const engine = await ensureBuilt();
  if (!engine) throw missing();
  let timer;
  const late = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('Analyse dauert zu lange (über 60 s) – weniger Kerzen oder Ebenen wählen.')), TIMEOUT);
  });
  try {
    return await Promise.race([engine.analyze(bars, opts), late]);
  } finally {
    clearTimeout(timer);
  }
}

/** Zustand für das Admin-Panel. */
export async function engineStatus() {
  return { built: !!loadedAt, builtAt: loadedAt, hasSource: !!FILE, java: FILE ? path.basename(FILE) : 'keine' };
}

/** Neu laden (Admin-Panel). Geänderten Code liest Node erst nach einem Neustart. */
export async function rebuild() {
  if (!FILE) throw missing();
  return ensureBuilt();
}
