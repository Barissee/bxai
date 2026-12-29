// Ältere Kerzen erst laden, wenn man sie braucht. Kleine Zeiteinheiten (1 Minute …) haben zehntausende Kerzen; alle auf
// einmal zu holen, zu rechnen und zu zeichnen macht den Chart zäh. Deshalb kommt beim Öffnen nur ein Vorrat, und hier
// wird nachgesehen, ob links vom Bild noch genug davon übrig ist: beim Schieben, beim Herauszoomen, und wenn ein
// Indikator oder eine Zeichnung weiter zurückreicht. Nachgeladen wird stückweise, immer kurz bevor der Rand kommt.

const RESERVE = 300; // so viele Kerzen bleiben links vom Bild mindestens in Reserve
const CHUNK = 3000; // so viele kommen auf einmal dazu (bei langer Historie die Hälfte des Bestands)
const WARMUP_MAX = 5000;
const RETRY_MS = 5000; // nach einem Fehler nicht sofort wieder fragen

const DAY = 86400;
const PROFILE_DAYS = { D: 5, W: 21, M: 93, Y: 366 }; // Marktprofil: laufendes Profil und einige davor (unberührte POCs)

/**
 * Wie weit zurück die sichtbaren Indikatoren Kerzen brauchen: { bars, time } – so viele Kerzen vor der ersten
 * sichtbaren zum Einschwingen (EMA …) und die Zeit, ab der gerechnet wird (Tages-VWAP, Marktprofil).
 */
export function indicatorNeed(list, leftTime, tpoSession) {
  let bars = 0, time = Infinity;
  for (const ind of list) {
    if (!ind.visible) continue;
    if (ind.type === 'VWAP') time = Math.min(time, Math.floor(leftTime / DAY) * DAY);
    else if (ind.type === 'TPO') time = Math.min(time, leftTime - PROFILE_DAYS[tpoSession(ind.params)] * DAY);
    else for (const v of Object.values(ind.params)) if (typeof v === 'number' && Number.isFinite(v)) bars = Math.max(bars, v * 5);
  }
  return { bars: Math.min(bars, WARMUP_MAX), time };
}

export class OlderBars {
  #o; #busy = false; #timer = 0; #at = 0; #pointers = new Set(); #idle = [];

  /**
   * o: { view, active(), have(), requested(), max(), need(leftTime, firstTime, reach) -> { bars, time }, load(count) }
   * load(count) holt so viele Kerzen vom neuesten Stand an gezählt und setzt die älteren davor.
   */
  constructor(o) {
    this.#o = o;
    const up = (e) => {
      this.#pointers.delete(e.pointerId);
      if (!this.#pointers.size) for (const go of this.#idle.splice(0)) go();
    };
    addEventListener('pointerdown', (e) => this.#pointers.add(e.pointerId), true);
    addEventListener('pointerup', up, true);
    addEventListener('pointercancel', up, true);
    addEventListener('blur', () => { this.#pointers.clear(); for (const go of this.#idle.splice(0)) go(); });
    o.view.chart.timeScale().subscribeVisibleLogicalRangeChange(() => this.check());
  }

  /**
   * Warten, bis weder Maus noch Finger drückt: Kerzen, die mitten im Schieben oder Zoomen davorkommen, ließen das Bild
   * springen. Weil immer mindestens eine Bildschirmbreite in Reserve ist, fällt das nicht auf. Höchstens 4 Sekunden.
   */
  untilIdle() {
    if (!this.#pointers.size) return Promise.resolve();
    return new Promise((done) => {
      this.#idle.push(done);
      setTimeout(done, 4000);
    });
  }

  /** Nachsehen, ob Kerzen fehlen (gebündelt, höchstens alle 80 ms). */
  check() {
    if (this.#timer) return;
    this.#timer = setTimeout(() => {
      this.#timer = 0;
      this.#run();
    }, 80);
  }

  /** So viele Kerzen (vom neuesten Stand an gezählt) sollten geladen sein; 0 = es reicht. */
  wanted() {
    const o = this.#o, bars = o.view.bars, n = bars.length;
    if (n < 2 || !o.active()) return 0;
    const r = o.view.visibleRange;
    if (!r) return 0;
    const have = o.have(), max = o.max();
    if (have >= max || o.requested() >= max) return 0;
    const first = bars[0].time, per = Math.max(1, (bars[n - 1].time - first) / (n - 1)); // Sekunden je Kerze samt Handelspausen
    const left = bars[Math.max(0, Math.min(n - 1, Math.floor(r.from)))].time;
    const need = o.need(left, first, (max - have) * per);
    let miss = Math.max(RESERVE, r.to - r.from, need.bars) - r.from;
    if (need.time < first) miss = Math.max(miss, ((first - need.time) / per) * 1.1 + 20);
    if (miss <= 0) return 0;
    return Math.min(max, Math.ceil(have + Math.max(CHUNK, have / 2, miss)));
  }

  async #run() {
    if (this.#busy) return;
    const wait = this.#at - Date.now();
    if (wait > 0) return void setTimeout(() => this.check(), wait);
    const count = this.wanted();
    if (!count || count <= this.#o.requested()) return;
    this.#busy = true;
    try {
      await this.#o.load(count);
    } catch {
      this.#at = Date.now() + RETRY_MS; // z. B. Funkloch: in Ruhe noch einmal
    } finally {
      this.#busy = false;
    }
    this.check(); // reicht es jetzt?
  }
}
