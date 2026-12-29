// Regeln des Paper-Tradings: Spielgeld-Konto mit Markt-, Limit- und Stop-Orders, Stop-Loss / Take-Profit, einer
// Netto-Position je Symbol und Verlauf. Ohne Browser und ohne Speicher, denn damit rechnen beide Seiten gleich: die App
// (paper.js) und der Server, wenn Claude für ein Konto handelt (connector-more.js).
import { Emitter } from './emitter.js';

export const START_BALANCE = 100000;
let uid = 0;
const newId = () => (uid = Math.max(uid + 1, Date.now()));

// Konto in US-Dollar. Kurse in anderen Währungen werden mit `fx` (Faktor Kurswährung → USD,
// beim Eröffnen gemerkt) umgerechnet. Gekauft/leerverkauft werden kann nur, solange das Geld reicht:
// verfügbar = Equity − in Positionen gebundenes Geld − für wartende Orders vorgemerktes Geld.
export const ACC_CURRENCY = 'USD';
// Hebel: eine Position bindet nur Wert ÷ Hebel als Margin. Verliert sie ihre ganze Margin, wird sie zum
// Liquidationspreis zwangsweise geschlossen (isoliert: der Verlust ist auf die Margin begrenzt).
export const MAX_LEVERAGE = 100;
export const levOf = (x) => Math.max(1, Math.min(MAX_LEVERAGE, Number(x?.lev) || 1));
/** Kurs, bei dem die Position ihre Margin verloren hat (Long bei Hebel 1: nie → null). */
export function liqPrice(p) {
  const v = p.entry * (1 - p.side / levOf(p));
  return v > 0 ? v : null;
}
/** Seit wann (ms) eine Position/Order bzw. ihre SL/TP gelten. Ältere Einträge ohne `at`: Zeit der Kerze bzw. die Kennung (ein Zeitstempel). */
export const sinceOf = (x) => x.at || Math.max((x.time || 0) * 1000, x.id > 1e12 ? x.id : 0);
export const freshAccount = (start = START_BALANCE) => ({ start, balance: start, currency: ACC_CURRENCY, positions: [], orders: [], history: [] });

/** Währungen, die wie US-Dollar zählen, und Untereinheiten (Kurse in Pence, Agorot, Cent) für die Umrechnung. */
export const USD_LIKE = new Set(['USD', 'USDT', 'USDC', 'BUSD', 'FDUSD', 'DAI', 'TUSD', 'USDP']);
export const SUB_UNITS = { GBX: ['GBP', 0.01], GBp: ['GBP', 0.01], ILA: ['ILS', 0.01], ZAC: ['ZAR', 0.01], ZAc: ['ZAR', 0.01] };

export class PaperCore extends Emitter {
  /** io: { load(mode) -> gespeichertes Konto oder null, save(mode, acc) } */
  constructor(io) {
    super();
    this.io = io;
    this.mode = 'live';
    this.acc = this.load();
    /** Faktor Kurswährung → USD für ein Symbol (null = noch unbekannt). Von außen gesetzt (fx.js). */
    this.fxOf = () => 1;
    /** Aktueller Kurs eines Symbols (für offenen G/V in „verfügbar“). Von außen gesetzt. */
    this.priceOf = () => null;
    /** Uhrzeit (ms). Von außen gesetzt: nach der Uhr des Servers, denn die des Geräts kann falsch gehen (Kerzen tragen die echte Zeit). */
    this.now = () => Date.now();
    /** Gewählte Handelszeit eines Symbols ('regular', 'extended', '24h' …). Von außen gesetzt. */
    this.sessionOf = () => 'regular';
  }

  /** In Positionen gebundenes Geld (Einstandswert in USD). */
  used() { return this.acc.positions.reduce((s, p) => s + PaperCore.margin(p), 0); }
  /** Margin einer Position: Einstandswert ÷ Hebel. */
  static margin(p) { return (p.entry * p.qty * (p.fx ?? 1)) / levOf(p); }
  /** Für wartende Orders vorgemerktes Geld (nur der Teil, der eine Position vergrößert). */
  reserved(except = null) {
    return this.acc.orders.reduce((s, o) => (o === except ? s : s + (this.#extraQty(o.symbol, o.side, o.qty) * o.price * (o.fx ?? 1)) / levOf(o)), 0);
  }
  /** Für neue Käufe/Leerverkäufe verfügbares Geld in USD. */
  available(except = null) {
    let open = 0;
    for (const p of this.acc.positions) {
      const px = this.priceOf(p.symbol);
      if (px != null) open += PaperCore.pnl(p, px);
    }
    return this.acc.balance + open - this.used() - this.reserved(except);
  }
  /** Menge, die eine Position neu eröffnet oder vergrößert (Gegenrichtung schließt erst). */
  #extraQty(symbol, side, qty) {
    const p = this.position(symbol);
    return p && p.side !== side ? Math.max(0, qty - p.qty) : qty;
  }
  /** Größte Menge, die man bei `price` noch kaufen/verkaufen kann (inkl. Schließen der Gegenposition). */
  maxQty(symbol, side, price, fx = this.fxOf(symbol) ?? 1, lev = 1) {
    if (!(price > 0)) return 0;
    const p = this.position(symbol);
    const close = p && p.side !== side ? p.qty : 0;
    return close + (Math.max(0, this.available()) * levOf({ lev })) / (price * fx);
  }

  load() {
    const a = this.io.load(this.mode);
    return a && Array.isArray(a.positions) ? a : freshAccount();
  }
  #save() {
    this.io.save(this.mode, this.acc);
    this.emit('change');
  }

  /** Konto wechseln ('live' | 'replay'). */
  setMode(mode) {
    if (mode === this.mode) return;
    this.mode = mode;
    this.acc = this.load();
    this.emit('change');
  }

  reset(start = this.acc.start) {
    this.acc = freshAccount(Math.max(1, Number(start) || START_BALANCE));
    this.#save();
  }

  position(symbol) { return this.acc.positions.find((p) => p.symbol === symbol) || null; }

  /** Nicht realisierter Gewinn/Verlust einer Position beim Kurs `price`. */
  static pnl(p, price) { return price == null ? 0 : (price - p.entry) * p.side * p.qty * (p.fx ?? 1); }

  /**
   * Passen SL/TP zum Kurs `price`? Der Take-Profit muss auf der Gewinn-, der Stop-Loss auf der Verlustseite liegen,
   * sonst würde er sofort auslösen. Liefert den Fehlertext oder null.
   */
  static exitError(side, price, sl, tp) {
    if (!(price > 0)) return null;
    if (tp != null && (tp - price) * side <= 0) return side > 0 ? 'Der Take-Profit muss über dem Kurs liegen' : 'Der Take-Profit muss unter dem Kurs liegen';
    if (sl != null && (price - sl) * side <= 0) return side > 0 ? 'Der Stop-Loss muss unter dem Kurs liegen' : 'Der Stop-Loss muss über dem Kurs liegen';
    return null;
  }

  /**
   * Order aufgeben. o: { symbol, side (1 kaufen / -1 verkaufen), qty, type ('market'|'limit'|'stop'), price, sl, tp, lev (Hebel, 1–100) }
   * `last`: aktueller Kurs und Zeit { price, time } für Marktorders.
   */
  place(o, last) {
    const qty = Number(o.qty);
    if (!(qty > 0)) throw new Error('Ungültige Menge');
    const sl = Number(o.sl) || null, tp = Number(o.tp) || null;
    const fx = this.fxOf(o.symbol);
    if (fx == null) throw new Error('Wechselkurs wird geladen – bitte gleich noch einmal');
    const price = o.type === 'market' ? last?.price : Number(o.price);
    if (o.type === 'market' && price == null) throw new Error('Kein Kurs');
    if (!(price > 0)) throw new Error('Ungültiger Preis');
    const lev = levOf(o);
    const extra = this.#extraQty(o.symbol, o.side, qty);
    const bad = extra > 0 ? PaperCore.exitError(o.side, price, sl, tp) : null;
    if (bad) throw new Error(bad);
    const ses = this.sessionOf(o.symbol) || 'regular';
    // Reicht das Geld? (nur der Teil, der eine Position eröffnet oder vergrößert, braucht Margin)
    const need = (extra * price * fx) / lev;
    if (need > this.available() + 1e-6) throw new Error('Nicht genug Guthaben');
    if (o.type === 'market') {
      this.#fill(o.symbol, o.side, qty, price, last.time, sl, tp, 'Markt', fx, lev, this.now(), ses);
    } else {
      this.acc.orders.push({ id: newId(), symbol: o.symbol, side: o.side, qty, type: o.type, price, sl, tp, fx, lev, time: last?.time ?? null, at: this.now(), ...(ses !== 'regular' ? { ses } : {}) });
    }
    this.#save();
  }

  cancel(id) {
    this.acc.orders = this.acc.orders.filter((o) => o.id !== id);
    this.#save();
  }

  /** Position (ganz) zum Kurs schließen. */
  close(symbol, last, reason = 'Geschlossen') {
    const p = this.position(symbol);
    if (!p || last?.price == null) return;
    this.#fill(symbol, -p.side, p.qty, last.price, last.time, null, null, reason);
    this.#save();
  }

  /** SL/TP einer Position ändern (null = entfernen). */
  setExits(symbol, sl, tp) {
    const p = this.position(symbol);
    if (!p) return;
    p.sl = Number(sl) || null;
    p.tp = Number(tp) || null;
    p.at = this.now(); // beim Nachprüfen verpasster Kurse zählen erst spätere Kerzen
    this.#save();
  }

  /**
   * Neuer Kurs bzw. neue Kerze eines Symbols: wartende Orders und SL/TP prüfen.
   * bar: { time, open, high, low, close } (bei reinen Kursen alle gleich).
   * past: Kerze aus der Vergangenheit (verpasste Kurse nachprüfen) – dann zählen nur Orders und SL/TP, die
   * es schon vor Beginn der Kerze gab (frühere Kurse dieser Kerze hätten sie sonst fälschlich ausgelöst).
   */
  onBar(symbol, bar, past = false) {
    let changed = false, exited = null;
    const t0 = bar.time * 1000;
    const at = past ? t0 + 1 : this.now(); // Zeitpunkt einer Ausführung: diese Kerze zählt beim nächsten Nachprüfen nicht noch einmal
    let filled = false; // in dieser Kerze eröffnet oder aufgestockt
    // wartende Orders
    for (const o of [...this.acc.orders]) {
      if (o.symbol !== symbol) continue;
      if (past && sinceOf(o) > t0) continue;
      let px = null;
      if (o.type === 'limit') {
        if (o.side > 0 && bar.low <= o.price) px = Math.min(o.price, bar.open);
        if (o.side < 0 && bar.high >= o.price) px = Math.max(o.price, bar.open);
      } else if (o.type === 'stop') {
        if (o.side > 0 && bar.high >= o.price) px = Math.max(o.price, bar.open);
        if (o.side < 0 && bar.low <= o.price) px = Math.min(o.price, bar.open);
      }
      if (px == null) continue;
      this.acc.orders = this.acc.orders.filter((x) => x !== o);
      changed = true;
      // Beim Ausführen nochmals prüfen, ob das Geld reicht (Kurs/Konto können sich geändert haben)
      const fx = o.fx ?? this.fxOf(symbol) ?? 1;
      if ((this.#extraQty(symbol, o.side, o.qty) * px * fx) / levOf(o) > this.available() + 1e-6) {
        this.emit('rejected', { order: o, reason: 'Nicht genug Guthaben' });
        continue;
      }
      this.#fill(symbol, o.side, o.qty, px, bar.time, o.sl, o.tp, o.type === 'limit' ? 'Limit' : 'Stop', fx, levOf(o), at, o.ses);
      filled = true;
    }
    // Liquidation, Stop-Loss, Take-Profit (berührt die Kerze mehrere, zählt das Ungünstigste)
    const p = this.position(symbol);
    if (p && (filled || !(past && sinceOf(p) > t0))) {
      // eben erst ausgeführt: das Hoch/Tief der Kerze kann davor gelegen haben, für den Gewinn zählt nur ihr Schluss
      const hi = filled ? bar.close : bar.high, lo = filled ? bar.close : bar.low;
      let px = null, why = null;
      const liq = liqPrice(p);
      // Liquidation vor einem Stop-Loss, der jenseits des Liquidationspreises liegt
      const slFirst = p.sl != null && (liq == null || (p.sl - liq) * p.side > 0);
      if (liq != null && !slFirst && (p.side > 0 ? bar.low <= liq : bar.high >= liq)) { px = liq; why = 'Liquidation'; }
      else if (p.side > 0) {
        if (p.sl != null && bar.low <= p.sl) { px = Math.min(p.sl, bar.open); why = 'Stop-Loss'; }
        else if (p.tp != null && hi >= p.tp) { px = filled ? p.tp : Math.max(p.tp, bar.open); why = 'Take-Profit'; }
      } else {
        if (p.sl != null && bar.high >= p.sl) { px = Math.max(p.sl, bar.open); why = 'Stop-Loss'; }
        else if (p.tp != null && lo <= p.tp) { px = filled ? p.tp : Math.min(p.tp, bar.open); why = 'Take-Profit'; }
      }
      if (px != null) {
        this.#fill(symbol, -p.side, p.qty, px, bar.time, null, null, why, null, 1, at);
        changed = true;
        exited = this.acc.history[0];
      }
    }
    if (changed) this.#save();
    if (exited) this.emit('exit', exited);
    return changed;
  }

  /** Ausführung gegen die Netto-Position (aufstocken, verringern, schließen oder drehen). */
  #fill(symbol, side, qty, price, time, sl, tp, reason, fx = null, lev = 1, at = this.now(), ses = null) {
    const a = this.acc;
    let p = this.position(symbol);
    at = Math.max(at, (time || 0) * 1000); // die laufende Kerze hat schon begonnen: früher kann es nicht sein
    fx ??= p?.fx ?? this.fxOf(symbol) ?? 1;
    if (p && p.side !== side) {
      const n = Math.min(qty, p.qty);
      const pnl = (price - p.entry) * p.side * n * (p.fx ?? 1);
      a.balance += pnl;
      // eingestellte SL/TP mitspeichern (zeigt der Handelsverlauf; so lässt sich ein Ausstieg nachvollziehen)
      a.history.unshift({ id: newId(), symbol, side: p.side, qty: n, entry: p.entry, exit: price, pnl, lev: levOf(p), timeIn: p.time, timeOut: time, reason,
        ...(p.sl != null ? { sl: p.sl } : {}), ...(p.tp != null ? { tp: p.tp } : {}) });
      if (a.history.length > 500) a.history.length = 500;
      p.qty -= n;
      qty -= n;
      if (p.qty <= 1e-12) {
        a.positions = a.positions.filter((x) => x !== p);
        p = null;
      }
      if (qty <= 1e-12) return;
    }
    if (p) {
      // gleiche Richtung: Durchschnittspreis; Hebel so, dass die Margin beider Teile zusammen erhalten bleibt
      const margin = PaperCore.margin(p) + (price * qty * (p.fx ?? 1)) / levOf({ lev });
      p.entry = (p.entry * p.qty + price * qty) / (p.qty + qty);
      p.qty += qty;
      p.lev = +((p.entry * p.qty * (p.fx ?? 1)) / margin).toFixed(4);
      if (sl) p.sl = sl;
      if (tp) p.tp = tp;
      if (ses && ses !== 'regular') p.ses = ses;
      p.at = Math.max(p.at || 0, at); // Liquidationspreis bzw. SL/TP gelten erst ab jetzt
    } else {
      a.positions.push({ id: newId(), symbol, side, qty, entry: price, time, sl, tp, fx, lev: levOf({ lev }), at, ...(ses && ses !== 'regular' ? { ses } : {}) });
    }
  }

  /** Kennzahlen: Kontostand, offener G/V (soweit Kurse bekannt), Equity, Trefferquote. */
  stats(priceOf) {
    const a = this.acc;
    let open = 0;
    for (const p of a.positions) open += PaperCore.pnl(p, priceOf(p.symbol));
    const wins = a.history.filter((h) => h.pnl > 0).length;
    return {
      currency: ACC_CURRENCY,
      available: this.available(),
      used: this.used(),
      balance: a.balance,
      open,
      equity: a.balance + open,
      realized: a.balance - a.start,
      trades: a.history.length,
      winRate: a.history.length ? (wins / a.history.length) * 100 : null,
    };
  }
}
