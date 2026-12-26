// WebSocket zum Server: Live-Kerzen für den Chart und Live-Kurse für die Watchlist.
// Verbindet sich nach Abbrüchen selbst neu und stellt die Abos wieder her.
import { Emitter } from './util.js';
import { t } from './i18n.js';

const PING_MS = 25_000; // Lebenszeichen an den Server (hält auch den Cloudflare-Tunnel offen)
const DEAD_MS = 70_000; // so lange keine Antwort auf Pings: Verbindung ist tot
const SILENT_MS = 45_000; // so lange gar keine Nachricht: danach könnte etwas fehlen (Seite eingefroren …)
const SILENT_HIDDEN_MS = 150_000; // im Hintergrund laufen Pings gedrosselt (etwa einmal je Minute)

export class Live extends Emitter {
  #ws = null;
  #retry = 1000;
  #bars = null; // { symbol, tf, session }
  #quotes = [];
  #xquotes = []; // zweites Kurs-Abo (Heatmap)
  #closed = false;
  #opened = false; // schon einmal verbunden (dann ist jedes weitere onopen eine Neuverbindung)
  #timer = null;
  #hiddenAt = 0;
  #lastData = 0; // letzte Nachricht vom Server (über alle Verbindungen): bis hierhin ist nichts verpasst
  #alive = 0; // letztes Lebenszeichen der aktuellen Verbindung
  #pongOk = false; // Server beantwortet Pings (dann lässt sich eine tote Verbindung sicher erkennen)
  #watching = false;
  #ac = new AbortController(); // Seiten-Listener beim Schließen entfernen
  #iv = null;
  #resyncSince = null;
  #resyncTimer = null;
  #frozenAt = 0; // Seite vom Browser eingefroren (Chrome: Ereignis „freeze“)
  #gapAt = 0; // zuletzt aufgewacht oder neu verbunden

  /**
   * Live schickt nur die letzten Kerzen. Nach Hintergrund-Tab, Standby oder Neuverbindung meldet
   * 'resync' (mit dem Zeitpunkt der letzten Daten davor, ms): die verpassten Kerzen muss der Chart
   * selbst nachladen. Mehrere Anlässe kurz hintereinander ergeben nur eine Meldung.
   */
  #requestResync(since) {
    if (!since) return; // noch nie Daten bekommen: nichts verpasst
    this.#gapAt = Date.now();
    // sofort melden (vor den ersten neuen Kursen): Paper-Trading hält Live-Kurse zurück, bis nachgeprüft ist
    this.emit('gap', since);
    this.#resyncSince = this.#resyncSince == null ? since : Math.min(this.#resyncSince, since);
    clearTimeout(this.#resyncTimer);
    this.#resyncTimer = setTimeout(() => {
      const s = this.#resyncSince;
      this.#resyncSince = null;
      if (!this.#closed) this.emit('resync', s);
    }, 800);
  }

  /** Verbindung tot (kein Lebenszeichen)? Ohne Ping-Antworten des Servers nur nach langer Abwesenheit vermuten. */
  #seemsDead(away) {
    const silent = Date.now() - this.#alive;
    return this.#pongOk ? silent > DEAD_MS : silent > 60_000 && away > 60_000;
  }

  /** Alte Verbindung fallen lassen und sofort neu verbinden (nicht auf den Browser warten: ein Schließen
   *  einer toten Verbindung kann bis zu einer Minute dauern). */
  #reconnectNow() {
    clearTimeout(this.#timer);
    const old = this.#ws;
    if (old) {
      old.onopen = old.onmessage = old.onclose = null;
      try { old.close(); } catch { /* schon zu */ }
    }
    this.#retry = 1000;
    this.emit('status', 'connecting');
    this.connect();
  }

  #watchPage() {
    if (this.#watching) return;
    this.#watching = true;
    const wake = (force) => {
      if (this.#closed) return;
      const away = this.#hiddenAt ? Date.now() - this.#hiddenAt : 0;
      this.#hiddenAt = 0;
      const ws = this.#ws;
      if (!ws || ws.readyState === WebSocket.CLOSED || ws.readyState === WebSocket.CLOSING || (ws.readyState === WebSocket.OPEN && this.#seemsDead(away))) {
        this.#reconnectNow();
        return; // onopen meldet resync
      }
      if (force || away > 2000) this.#requestResync(this.#lastData);
    };
    const signal = this.#ac.signal;
    if (document.hidden) this.#hiddenAt = Date.now();
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.#hiddenAt = Date.now();
      else wake(false);
    }, { signal });
    window.addEventListener('pageshow', (e) => e.persisted && wake(true), { signal }); // aus dem Back-Forward-Cache
    window.addEventListener('online', () => wake(true), { signal });
    // Chrome friert Hintergrund-Tabs ein: ab dem Einfrieren fehlt alles (nachgestellte Nachrichten zählen nicht)
    document.addEventListener('freeze', () => { this.#frozenAt = Date.now(); }, { signal });
    document.addEventListener('resume', () => {
      if (this.#frozenAt) this.#requestResync(this.#frozenAt);
      this.#frozenAt = 0;
    }, { signal });
    // Ping: der Server antwortet mit „pong“. Bleibt jedes Lebenszeichen aus (Standby, Funkloch), ist die
    // Verbindung tot, auch wenn der Browser sie noch für offen hält.
    this.#iv = setInterval(() => {
      const ws = this.#ws;
      if (this.#closed || ws?.readyState !== WebSocket.OPEN) return;
      if (!document.hidden && this.#seemsDead(0)) return this.#reconnectNow();
      ws.send('{"type":"ping"}');
    }, PING_MS);
  }

  connect() {
    this.#watchPage();
    if (this.#closed) return;
    const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
    this.#ws = ws;
    let opened = false;
    ws.onopen = () => {
      opened = true;
      this.#retry = 1000;
      this.#alive = Date.now();
      const again = this.#opened;
      this.#opened = true;
      this.emit('status', 'connecting');
      if (this.#bars) this.#send({ type: 'subscribe', ...this.#bars });
      if (this.#quotes.length) this.#send({ type: 'quotes', symbols: this.#quotes });
      if (this.#xquotes.length) this.#send({ type: 'xquotes', symbols: this.#xquotes });
      if (again) this.#requestResync(this.#lastData); // während der Trennung verpasste Kerzen nachladen
      this.emit('open'); // Server ist (wieder) da
    };
    ws.onmessage = (ev) => {
      const now = Date.now();
      const since = this.#lastData;
      this.#alive = this.#lastData = now;
      // lange gar nichts gekommen (Seite war eingefroren, Rechner im Standby …): dazwischen fehlt evtl. etwas
      if (since && now - since > (document.hidden ? SILENT_HIDDEN_MS : SILENT_MS)) this.#requestResync(since);
      let msg;
      try {
        msg = JSON.parse(ev.data);
      } catch {
        return;
      }
      if (msg.type === 'pong') {
        this.#pongOk = true;
        return;
      }
      if (msg.type === 'bars') {
        if (this.#bars && msg.symbol === this.#bars.symbol && msg.tf === this.#bars.tf && (msg.session || 'regular') === this.#bars.session) {
          this.emit('bars', msg.bars);
          this.emit('status', 'live');
        }
      } else if (msg.type === 'quote') {
        this.emit('quote', msg.symbol, msg.data);
      } else if (msg.type === 'xquote') {
        this.emit('xquote', msg.symbol, msg.data);
      } else if (msg.type === 'error') {
        this.emit('status', 'error', msg.error);
      } else if (msg.type === 'quoteError') {
        this.emit('quoteError', msg.error);
      }
    };
    ws.onclose = (ev) => {
      if (this.#closed || ws !== this.#ws) return;
      // abgewiesen oder vom Server wegen Abmeldung geschlossen (4001): Anmeldung prüfen – gilt sie nicht mehr,
      // lädt boot.js die Seite neu und zeigt die Anmeldung
      if (!opened || ev.code === 4001) fetch('/api/auth/me', { headers: { 'X-FV': '1' } }).catch(() => {});
      this.emit('status', 'error', t('Getrennt – verbinde neu …'));
      clearTimeout(this.#timer);
      // etwas zufällig gestreut: nach einem Server-Neustart verbinden sich nicht alle Fenster im selben Moment
      this.#timer = setTimeout(() => this.connect(), Math.round(this.#retry * (0.75 + Math.random() * 0.5)));
      this.#retry = Math.min(this.#retry * 2, 30000);
    };
  }

  /** Verbindung endgültig schließen (z. B. Chart-Fenster entfernt). */
  close() {
    this.#closed = true;
    this.#ac.abort();
    clearInterval(this.#iv);
    clearTimeout(this.#timer);
    clearTimeout(this.#resyncTimer);
    this.#ws?.close();
  }

  #send(msg) {
    if (this.#ws?.readyState === WebSocket.OPEN) this.#ws.send(JSON.stringify(msg));
  }

  subscribeBars(symbol, tf, session = 'regular', adjust = '') {
    this.#bars = { symbol, tf, session, adjust };
    this.emit('status', 'connecting');
    this.#send({ type: 'subscribe', symbol, tf, session, adjust });
  }

  /**
   * Kerzen-Abo beenden: z. B. wenn ein neues Symbol nicht geladen werden konnte – sonst liefen die Live-Kerzen
   * des vorherigen Symbols weiter in den (leeren) Chart des neuen.
   */
  unsubscribeBars() {
    if (!this.#bars) return;
    this.#bars = null;
    this.#send({ type: 'unsubscribe' });
  }

  /** Zweites Kurs-Abo neben der Watchlist (Heatmap); [] beendet es. Meldungen als 'xquote'. */
  subscribeExtraQuotes(symbols) {
    const next = [...new Set(symbols)];
    if (next.join('|') === this.#xquotes.join('|')) return;
    this.#xquotes = next;
    this.#send({ type: 'xquotes', symbols: next });
  }

  /** Symbole, deren Kurse verlässlich ankommen: [] ohne Verbindung und kurz nach dem Aufwachen (dann sind die Kurse noch alt). */
  get steadyQuotes() {
    return this.#ws?.readyState === WebSocket.OPEN && Date.now() - this.#gapAt > 10_000 ? this.#quotes : [];
  }

  /** Kurse neu anfordern (Ziehen zum Aktualisieren): der Server startet die Kursliste neu und schickt alle Felder. */
  refreshQuotes() {
    if (this.#quotes.length) this.#send({ type: 'quotes', symbols: this.#quotes });
  }

  subscribeQuotes(symbols) {
    const next = [...new Set(symbols)];
    if (next.join('|') === this.#quotes.join('|')) return;
    this.#quotes = next;
    this.#send({ type: 'quotes', symbols: next });
  }
}
