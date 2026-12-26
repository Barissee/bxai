// Service Worker anmelden (macht bxai.one als App installierbar, siehe sw.js).
// Eigene Datei statt Skript in index.html: die Sicherheitsregel der Seite erlaubt nur Skripte aus Dateien.
if ('serviceWorker' in navigator) addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));

// Zahl am App-Symbol (setzt sw.js bei Mitteilungen): beim Öffnen der App wieder löschen – gesehen ist gesehen
const clearBadge = () => { if (document.visibilityState === 'visible') navigator.clearAppBadge?.().catch(() => {}); };
addEventListener('load', clearBadge);
document.addEventListener('visibilitychange', clearBadge);
