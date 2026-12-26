// Bremsen: ein einzelnes Konto (oder eine Adresse) soll den Server nicht für alle anderen ausbremsen können.
// Normale Nutzung merkt davon nichts – die Grenzen liegen weit über dem, was die Seite selbst braucht.

const busy = (text) => Object.assign(new Error(text), { status: 429, code: 'BUSY' });

/**
 * Plätze je Schlüssel: höchstens `parallel` Vorgänge gleichzeitig, weitere warten in ihrer eigenen Schlange
 * (höchstens `waiting`, danach Fehler 429). Andere Schlüssel merken davon nichts.
 *   const free = await slots.take(konto);
 *   try { … } finally { free(); }
 */
export function createSlots({ parallel, waiting = 100, text = 'Zu viele Abrufe auf einmal – bitte gleich noch einmal versuchen.' }) {
  const map = new Map(); // Schlüssel -> { active, wait: [] }
  return {
    async take(key) {
      let s = map.get(key);
      if (!s) map.set(key, (s = { active: 0, wait: [] }));
      if (s.active < parallel) s.active++;
      else {
        if (s.wait.length >= waiting) throw busy(text);
        await new Promise((r) => s.wait.push(r)); // der frei werdende Platz wird direkt übergeben
      }
      let done = false;
      return () => {
        if (done) return;
        done = true;
        const next = s.wait.shift();
        if (next) next();
        else if (--s.active === 0) map.delete(key);
      };
    },
  };
}

/** Abrufe je Schlüssel: `burst` auf einmal, danach `perSec` je Sekunde. Liefert eine Funktion (key) -> noch erlaubt? */
export function createRate({ burst, perSec }) {
  const map = new Map(); // Schlüssel -> { n: übrige Abrufe, at: Stand von }
  const refill = (b, now) => Math.min(burst, b.n + ((now - b.at) / 1000) * perSec);
  // volle Eimer vergessen (länger nicht benutzt)
  setInterval(() => {
    const now = Date.now();
    for (const [k, b] of map) if (refill(b, now) >= burst) map.delete(k);
  }, 60_000).unref();
  return (key) => {
    const now = Date.now();
    const b = map.get(key);
    const n = b ? refill(b, now) : burst;
    map.set(key, { n: n >= 1 ? n - 1 : n, at: now });
    return n >= 1;
  };
}
