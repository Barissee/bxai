// Lieblingswerkzeuge zum Zeichnen: am Handy und iPad im Blatt „Zeichnungen“, am PC im Menü jedes Werkzeugs (Stern).
// Auf Wunsch schweben sie als kleine Leiste über dem Chart. Gespeichert im Konto, gilt also auf allen Geräten.
import { Emitter, store } from './util.js';

class DrawFavs extends Emitter {
  get list() { return store.get('drawFavs', []); }
  has(id) { return this.list.includes(id); }
  toggle(id) {
    const list = this.list;
    store.set('drawFavs', list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
    this.emit('change');
  }
  /** Leiste über dem Chart eingeschaltet? */
  get bar() { return store.get('drawFavBar', false); }
  set bar(on) {
    store.set('drawFavBar', !!on);
    this.emit('change');
  }
}
export const drawFavs = new DrawFavs();
