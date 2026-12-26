// App-Fenster für die exe-Fassung: bxai in Edge/Chrome im App-Modus öffnen
// (eigenes Fenster ohne Tabs/Adressleiste, eigenes Profil, damit Einstellungen erhalten bleiben).

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

function findBrowser() {
  const bases = [process.env['ProgramFiles(x86)'], process.env.ProgramFiles, process.env.LOCALAPPDATA].filter(Boolean);
  for (const rel of [['Microsoft', 'Edge', 'Application', 'msedge.exe'], ['Google', 'Chrome', 'Application', 'chrome.exe']]) {
    for (const base of bases) {
      const p = path.join(base, ...rel);
      if (fs.existsSync(p)) return p;
    }
  }
  return null;
}

function openDefaultBrowser(url) {
  spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
}

/** Öffnet url als App-Fenster; ohne Edge/Chrome im Standardbrowser. */
export function openAppWindow(url) {
  const exe = findBrowser();
  if (!exe) return openDefaultBrowser(url);
  const profile = path.join(process.env.LOCALAPPDATA || os.tmpdir(), 'bxai', 'app-window');
  fs.mkdirSync(profile, { recursive: true });
  const child = spawn(exe, [
    `--app=${url}`,
    `--user-data-dir=${profile}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-mode',
    '--window-size=1440,900',
  ], { detached: true, stdio: 'ignore' });
  child.on('error', () => openDefaultBrowser(url));
  child.unref();
}

/**
 * Beendet den Prozess, wenn kein Fenster mehr verbunden ist (die Seite hält immer einen WebSocket offen).
 * Kurze Unterbrechungen (Neu laden) werden abgewartet; vor der ersten Verbindung großzügiger warten.
 */
export function exitWhenUnused(wss, { graceMs = 15_000, firstMs = 120_000 } = {}) {
  const started = Date.now();
  let everConnected = false;
  let emptySince = Date.now();
  setInterval(() => {
    if (wss.clients.size > 0) {
      everConnected = true;
      emptySince = 0;
      return;
    }
    emptySince ||= Date.now();
    const limit = everConnected ? graceMs : firstMs;
    if (Date.now() - (everConnected ? emptySince : started) > limit) process.exit(0);
  }, 3000).unref();
}
