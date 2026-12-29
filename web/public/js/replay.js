// Bar-Replay: den Chart an einem Zeitpunkt in der Vergangenheit abschneiden und die folgenden Kerzen
// einzeln oder automatisch wieder einspielen. Live-Kerzen werden währenddessen nur gesammelt.
import { Emitter } from './util.js';

/** Verzögerung je Kerze beim Abspielen (ms) und Anzeige. */
export const REPLAY_SPEEDS = [[3000, '3 s'], [1000, '1 s'], [500, '0,5 s'], [300, '0,3 s'], [100, '0,1 s'], [30, '0,03 s']];

export class Replay extends Emitter {
  constructor(view) {
    super();
    this.view = view;
    this.active = false; // Replay läuft (Chart ist abgeschnitten)
    this.selecting = false; // Startpunkt wird gerade gewählt
    this.full = null; // alle echten Kerzen
    this.idx = 0; // so viele Kerzen sind sichtbar
    this.cutTime = null; // Zeit der letzten sichtbaren Kerze
    this.playing = false;
    this.delay = 1000;
    this.timer = null;
  }

  get bar() { return this.full?.[this.idx - 1] || null; }
  get atEnd() { return !!this.full && this.idx >= this.full.length; }

  /** Startpunkt-Wahl beginnen bzw. abbrechen. */
  select(on = true) {
    this.selecting = on;
    this.emit('state');
  }

  /** Replay ab der Kerze zur Zeit `time` (sie ist die letzte sichtbare). */
  startAt(time) {
    const bars = this.active ? this.full : this.view.bars;
    if (!bars?.length) return;
    this.pause();
    this.full = bars.slice();
    this.idx = this.#countUpTo(time);
    this.cutTime = this.bar.time;
    this.active = true;
    this.selecting = false;
    this.#show(false);
    this.emit('start');
    this.emit('state');
  }

  /** Neue echte Daten (anderes Symbol, anderer Zeitrahmen, mehr Historie): wieder an derselben Zeit abschneiden. */
  attach(bars) {
    this.full = bars.slice();
    this.idx = this.#countUpTo(this.cutTime);
    this.cutTime = this.bar?.time ?? this.cutTime;
    this.#show(false);
    this.emit('state');
  }

  /** Ältere Kerzen davor (beim Scrollen nachgeladen): Zeitpunkt und Ansicht bleiben, wie sie sind. */
  prepend(older) {
    this.full = older.concat(this.full);
    this.idx += older.length;
    this.view.prependBars(older);
  }

  /** Live-Kerzen während des Replays nur merken. */
  feedLive(bars) {
    if (!this.full) return;
    for (const b of bars) {
      const last = this.full.at(-1);
      if (!last || b.time > last.time) this.full.push(b);
      else if (b.time === last.time) this.full[this.full.length - 1] = b;
    }
    this.emit('state');
  }

  /** Eine Kerze vor. */
  step() {
    if (!this.active || this.atEnd) {
      this.pause();
      return false;
    }
    const b = this.full[this.idx++];
    this.cutTime = b.time;
    this.view.updateBars([b]);
    this.emit('step', b);
    if (this.atEnd) this.pause();
    this.emit('state');
    return true;
  }

  /** Eine Kerze zurück (Ansicht bleibt, wo sie ist). */
  back() {
    if (!this.active || this.idx <= 2) return;
    this.pause();
    this.idx--;
    this.cutTime = this.bar.time;
    this.#show(true);
    this.emit('state');
  }

  play() {
    if (!this.active || this.atEnd) return;
    this.playing = true;
    clearInterval(this.timer);
    this.timer = setInterval(() => this.step(), this.delay);
    this.emit('state');
  }

  pause() {
    clearInterval(this.timer);
    this.timer = null;
    if (this.playing) {
      this.playing = false;
      this.emit('state');
    }
  }

  toggle() { this.playing ? this.pause() : this.play(); }

  setDelay(ms) {
    this.delay = ms;
    if (this.playing) this.play();
    this.emit('state');
  }

  /** Zurück zur Echtzeit: alle Kerzen wieder zeigen. */
  exit() {
    if (!this.active && !this.selecting) return;
    this.pause();
    const full = this.full;
    this.active = false;
    this.selecting = false;
    this.full = null;
    this.cutTime = null;
    if (full) this.view.setData(this.view.symbol, this.view.tf, full, this.view.session);
    this.emit('exit');
    this.emit('state');
  }

  #countUpTo(time) {
    const b = this.full;
    let n = 0;
    while (n < b.length && b[n].time <= time) n++;
    return Math.max(2, Math.min(b.length, n));
  }

  #show(keepRange) {
    const ts = this.view.chart.timeScale();
    const range = keepRange ? ts.getVisibleLogicalRange() : null;
    this.view.setData(this.view.symbol, this.view.tf, this.full.slice(0, this.idx), this.view.session);
    if (range) ts.setVisibleLogicalRange(range);
  }
}
