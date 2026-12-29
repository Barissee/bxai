// Paper-Trading in der App: Regeln aus papercore.js, gespeichert im Konto (store). Zwei getrennte Konten: „live“
// (Echtzeitkurse) und „replay“ (Kurse aus dem Bar-Replay).
import { store } from './util.js';
import { PaperCore } from './papercore.js';

export { START_BALANCE, ACC_CURRENCY, MAX_LEVERAGE, levOf, liqPrice, sinceOf } from './papercore.js';

const key = (mode) => 'paper.' + mode;

export class Paper extends PaperCore {
  constructor() {
    super({ load: (mode) => store.get(key(mode), null), save: (mode, acc) => store.set(key(mode), acc) });
    // Neuer Stand von einem anderen Gerät oder Fenster oder von Claude (boot.js meldet „fv-store“), z. B. dort zurückgesetzt:
    // übernehmen. Sonst bliebe hier der alte Stand im Speicher, und das nächste Speichern (Order, SL/TP …)
    // schriebe ihn samt altem Handelsverlauf zurück – auch auf das Gerät, auf dem zurückgesetzt wurde.
    globalThis.addEventListener?.('fv-store', (e) => {
      if (e.detail?.key !== key(this.mode)) return;
      this.acc = this.load();
      this.emit('change');
    });
  }
}
