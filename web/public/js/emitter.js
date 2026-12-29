// Ereignisse: on(name, fn) liefert eine Funktion zum Abmelden, emit(name, …) ruft alle Empfänger. Läuft auch auf dem Server.
export class Emitter {
  #h = new Map();
  on(ev, fn) {
    if (!this.#h.has(ev)) this.#h.set(ev, new Set());
    this.#h.get(ev).add(fn);
    return () => this.#h.get(ev).delete(fn);
  }
  emit(ev, ...a) {
    for (const fn of this.#h.get(ev) || []) fn(...a);
  }
}
