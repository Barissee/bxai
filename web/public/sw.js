// Service Worker – macht bxai.one als App installierbar, startet schneller und zeigt Mitteilungen an (push.js am Server).
// Zwischenspeicher nur für die App-Hülle, nie für Daten (/api, /ws, /logo bleiben immer live):
// - Startseite: zuerst vom Server (immer die neueste Fassung); antwortet er nicht binnen 4 s oder ist man offline,
//   startet die App aus der gespeicherten Fassung.
// - Dateien mit Prüfsumme (/dist/…, ?v=…) und Startbilder/Icons ändern sich nie: aus dem Speicher, sonst holen und merken.
const CACHE = 'bx-shell-v1';
const MAX_FILES = 80;
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));

async function trim(cache) {
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - MAX_FILES; i++) await cache.delete(keys[i]); // älteste zuerst
}
async function startPage(req) {
  const cache = await caches.open(CACHE);
  const net = fetch(req).then((r) => {
    if (!r.ok) throw Object.assign(new Error('HTTP ' + r.status), { res: r }); // Server nicht bereit: gespeicherte Fassung
    if (r.type === 'basic') cache.put('/', r.clone());
    return r;
  });
  const slow = new Promise((ok) => setTimeout(ok, 4000)).then(() => cache.match('/'));
  try {
    return (await Promise.race([net, slow])) || (await net);
  } catch (err) {
    return (await cache.match('/')) || err.res || Response.error();
  }
}
async function fixedFile(req) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(req);
  if (hit) return hit;
  const r = await fetch(req);
  if (r.ok && r.type === 'basic') {
    await cache.put(req, r.clone());
    trim(cache);
  }
  return r;
}
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (req.mode === 'navigate') {
    if (url.pathname === '/') e.respondWith(startPage(req));
    return;
  }
  const fixed = url.pathname.startsWith('/dist/') || url.pathname.startsWith('/splash/') || /^\/(icon-|favicon|logo-mark)/.test(url.pathname)
    || (url.searchParams.has('v') && /\.(css|js|webmanifest)$/.test(url.pathname));
  if (fixed) e.respondWith(fixedFile(req));
});

// Mitteilung vom Server (rote Termine im Wirtschaftskalender, Kursalarme). iOS verlangt zu jeder Push-Nachricht eine sichtbare
// Mitteilung, sonst wird das Gerät abgemeldet – deshalb immer showNotification, auch bei kaputtem Inhalt.
self.addEventListener('push', (e) => {
  let m = {};
  try {
    m = e.data ? e.data.json() : {};
  } catch {
    m = { body: e.data ? e.data.text() : '' };
  }
  e.waitUntil(self.registration.showNotification(m.title || 'bxai.one', {
    body: m.body || '',
    tag: m.tag || undefined,
    renotify: !!m.tag,
    icon: '/icon-192.png?v=2',
    badge: '/icon-192.png?v=2',
    data: { url: m.url || '/' },
  }).then(badge));
});

// Zahl am App-Symbol (Home-Bildschirm, iOS ab 16.4): so viele Mitteilungen liegen noch in der Mitteilungszentrale
async function badge() {
  try {
    const n = (await self.registration.getNotifications()).length;
    if (n) await self.navigator.setAppBadge?.(n);
    else await self.navigator.clearAppBadge?.();
  } catch { /* nicht unterstützt */ }
}
self.addEventListener('notificationclose', (e) => e.waitUntil(badge()));
self.addEventListener('message', (e) => {
  if (e.data?.type === 'bx:badge-clear') e.waitUntil(self.registration.getNotifications().then((l) => l.forEach((n) => n.close())).then(badge));
});

// Tipp auf die Mitteilung: offenes Fenster nach vorn holen (und den Kalender bzw. das Symbol des Alarms zeigen),
// sonst die App öffnen (mit ?symbol=… öffnet sie gleich das Symbol)
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(badge());
  const url = new URL(e.notification.data?.url || '/', self.location.origin).href;
  e.waitUntil((async () => {
    const list = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const win = list.find((c) => new URL(c.url).origin === self.location.origin);
    if (!win) return self.clients.openWindow(url);
    try { await win.focus(); } catch { /* nicht erlaubt: Nachricht trotzdem schicken */ }
    if (url.includes('#kalender')) win.postMessage({ type: 'bx:open-calendar' });
    const symbol = new URL(url).searchParams.get('symbol');
    if (symbol) win.postMessage({ type: 'bx:open-symbol', symbol });
  })());
});
