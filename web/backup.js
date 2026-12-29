// Tägliche Sicherung (freiwillig, FV_BACKUP=1): jeden Morgen ab 3 Uhr, sonst gleich nach dem Start:
//   * Konten (acc_data) und Programmcode (web/ ohne node_modules, Caches und Zugangsdaten) als datierte Kopie
//       - FV_BACKUP_DISK   Ordner auf einer zweiten Festplatte (30 Tage; unveränderte Dateien als harte Verknüpfung)
//       - FV_BACKUP_CLOUD  Ordner, den ein Cloud-Dienst abgleicht (14 Tage, ohne Chart-Hintergründe)
//   * Optionsdaten und Kerzen-Archiv (opt_data, candle_data): Spiegel in FV_BACKUP_DISK/archiv, dort wird nie gelöscht.
// Zugangsdaten (.env…, .tv-session.json) und aktive Anmeldungen (sessions.json, connector.json) werden bewusst NICHT gesichert – eine
// zurückgespielte alte Kopie würde sonst abgemeldete Geräte wieder anmelden. Fehlt ein Ziel, wird es übersprungen.
import fs from 'node:fs/promises';
import path from 'node:path';

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const CODE_SKIP = new Set(['node_modules', '.logo-cache', '.options-cache', '.engine-build', '.exe-build', '.userdata', '.userdata-migriert', '.env', '.tv-session.json', 'server.log', 'server.log.1', 'target', 'build', 'out']);
const status = { last: null, ok: null, text: '', error: '' };

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const exists = (p) => fs.access(p).then(() => true, () => false);

/** Ordner rekursiv kopieren; skip(name) überspringt; prev: gleicher Ordner der letzten Kopie (harte Verknüpfungen). */
async function copyTree(src, dst, { skip = () => false, prev = null } = {}) {
  let files = 0, bytes = 0, linked = 0;
  await fs.mkdir(dst, { recursive: true });
  for (const e of await fs.readdir(src, { withFileTypes: true })) {
    if (skip(e.name) || e.name.endsWith('.tmp') || e.isSymbolicLink()) continue;
    const s = path.join(src, e.name), d = path.join(dst, e.name);
    if (e.isDirectory()) {
      const r = await copyTree(s, d, { skip, prev: prev && path.join(prev, e.name) });
      files += r.files; bytes += r.bytes; linked += r.linked;
      continue;
    }
    if (!e.isFile()) continue;
    const st = await fs.stat(s).catch(() => null);
    if (!st) continue; // gerade ersetzt
    if (prev) {
      const p = path.join(prev, e.name);
      const ps = await fs.stat(p).catch(() => null);
      if (ps && ps.size === st.size && Math.abs(ps.mtimeMs - st.mtimeMs) < 2) {
        try { await fs.link(p, d); linked++; files++; continue; } catch { /* anderes Laufwerk o. Ä.: normal kopieren */ }
      }
    }
    await fs.copyFile(s, d);
    await fs.utimes(d, st.atime, st.mtime).catch(() => {});
    files++;
    bytes += st.size;
  }
  return { files, bytes, linked };
}

/**
 * Spiegel: neue und geänderte Dateien nach dst kopieren, nie etwas löschen. skip(name, stat): auslassen
 * (Optionsdaten: Tagesdateien, in die gerade noch geschrieben wird – sie kommen gepackt, wenn der Tag vorbei ist).
 */
async function mirror(src, dst, skip = () => false) {
  let copied = 0, bytes = 0;
  if (!(await exists(src))) return { copied, bytes };
  await fs.mkdir(dst, { recursive: true });
  for (const e of await fs.readdir(src, { withFileTypes: true })) {
    if (e.name.endsWith('.tmp')) continue;
    const s = path.join(src, e.name), d = path.join(dst, e.name);
    if (e.isDirectory()) {
      const r = await mirror(s, d, skip);
      copied += r.copied; bytes += r.bytes;
    } else if (e.isFile()) {
      const [a, b] = await Promise.all([fs.stat(s).catch(() => null), fs.stat(d).catch(() => null)]);
      if (!a || skip(e.name, a) || (b && b.size === a.size && Math.abs(b.mtimeMs - a.mtimeMs) < 2)) continue;
      await fs.copyFile(s, d);
      await fs.utimes(d, a.atime, a.mtime).catch(() => {});
      copied++;
      bytes += a.size;
    }
  }
  return { copied, bytes };
}

/** Datierte Ordner über keep Tage hinaus entfernen (nur JJJJ-MM-TT, nie etwas anderes). */
async function prune(dir, keep) {
  const days = (await fs.readdir(dir).catch(() => [])).filter((n) => DAY_RE.test(n)).sort();
  for (const n of days.slice(0, Math.max(0, days.length - keep))) await fs.rm(path.join(dir, n), { recursive: true, force: true });
}

const mb = (b) => (b / 1024 / 1024).toFixed(b < 10 * 1024 * 1024 ? 1 : 0) + ' MB';

export function startBackup({ root, accDir, optDir, candleDir }) {
  if (process.env.FV_BACKUP !== '1') return;
  const base = path.resolve(root, '..');
  const disk = process.env.FV_BACKUP_DISK ?? '';
  const cloud = process.env.FV_BACKUP_CLOUD ?? '';
  const targets = [
    disk && { name: 'Festplatte', dir: disk, keep: 30, media: true, link: true, archive: true },
    cloud && { name: 'Cloud-Ordner', dir: cloud, keep: 14, media: false, link: false, archive: false },
  ].filter(Boolean);
  let running = false;
  let warned = { text: '', at: 0 }; // gleiche Warnung höchstens alle 6 Stunden ins Log (geprüft wird alle 20 Minuten)

  async function run() {
    if (running) return;
    running = true;
    const day = today();
    const done = [], fails = [], already = [];
    try {
      for (const t of targets) {
        // Ziel vorhanden? (Wurzel der Platte bzw. des Cloud-Ordners muss da sein)
        if (!(await exists(path.parse(t.dir).root)) || (t.name === 'Cloud-Ordner' && !(await exists(path.dirname(t.dir))))) {
          fails.push(`${t.name} nicht erreichbar`);
          continue;
        }
        const daily = path.join(t.dir, 'taeglich');
        const dest = path.join(daily, day);
        if (await exists(path.join(dest, 'FERTIG.txt'))) { // heute schon gesichert
          already.push(t.name);
          continue;
        }
        try {
          await fs.rm(dest, { recursive: true, force: true }); // halbe Kopie von vorhin (abgebrochen)
          const prevDay = t.link ? (await fs.readdir(daily).catch(() => [])).filter((n) => DAY_RE.test(n) && n < day).sort().at(-1) : null;
          const prev = prevDay ? path.join(daily, prevDay) : null;
          const r1 = await copyTree(accDir, path.join(dest, 'acc_data'), { skip: (n) => n === 'sessions.json' || n === 'connector.json' || (!t.media && n === 'media'), prev: prev && path.join(prev, 'acc_data') });
          const r2 = await copyTree(root, path.join(dest, 'web'), { skip: (n) => CODE_SKIP.has(n) || n.startsWith('.env'), prev: prev && path.join(prev, 'web') });
          const eng = path.join(base, 'elliott');
          const r3 = (await exists(eng)) ? await copyTree(eng, path.join(dest, 'elliott'), { skip: (n) => CODE_SKIP.has(n), prev: prev && path.join(prev, 'elliott') }) : { files: 0, bytes: 0 };
          await fs.writeFile(path.join(dest, 'FERTIG.txt'), `Sicherung vom ${new Date().toLocaleString('de-DE')}\r\nacc_data = Konten, web = Programm, elliott = Engine.\r\nZurückspielen: Server beenden, Ordner an ihren Platz kopieren, Server starten.\r\n`);
          await prune(daily, t.keep);
          done.push(`${t.name} ${mb(r1.bytes + r2.bytes + r3.bytes)} neu`);
        } catch (e) {
          fails.push(`${t.name}: ${e.message}`);
        }
        if (t.archive) {
          try {
            // ungepackte Tagesdateien erst, wenn 36 Stunden nichts mehr dazukam (sonst stünde jeder Tag doppelt im Spiegel)
            const open = (name, st) => /^\d{4}-\d{2}-\d{2}\.ndjson$/.test(name) && Date.now() - st.mtimeMs < 36 * 3600_000;
            const a = await mirror(optDir, path.join(t.dir, 'archiv', 'opt_data'), open);
            const b = await mirror(candleDir, path.join(t.dir, 'archiv', 'candle_data'));
            done.push(`Archiv ${a.copied + b.copied} Dateien (${mb(a.bytes + b.bytes)})`);
          } catch (e) {
            fails.push(`Archiv: ${e.message}`);
          }
        }
      }
      if (done.length) console.log(`Sicherung ${day}: ${done.join(', ')}`);
      const warn = fails.join('; ');
      if (warn && (warn !== warned.text || Date.now() - warned.at > 6 * 3600_000)) {
        console.warn(`Sicherung ${day} unvollständig: ${warn}`);
        warned = { text: warn, at: Date.now() };
      }
      // Stand fürs Admin-Panel: nur bei echter Arbeit oder Fehlern (eine Prüfung ohne Arbeit löscht ihn nicht)
      if (done.length || fails.length) Object.assign(status, { last: Date.now(), ok: !fails.length, text: done.join(', '), error: warn });
      else if (already.length && !status.last) Object.assign(status, { last: Date.now(), ok: true, text: `heute schon gesichert (${already.join(', ')})`, error: '' });
    } finally {
      running = false;
    }
  }

  // alle 20 Minuten nachsehen: heute noch nicht gesichert und schon nach 3 Uhr -> sichern
  const check = () => { if (new Date().getHours() >= 3) run().catch((e) => console.warn('Sicherung:', e.message)); };
  setTimeout(check, 3 * 60_000).unref(); // nicht gleich beim Start (dann ist viel zu tun)
  setInterval(check, 20 * 60_000).unref();
}

/** Stand für das Admin-Panel. */
export const backupStatus = () => ({ ...status });
