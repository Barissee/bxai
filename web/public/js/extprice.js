// Zweite Preismarke an der Preisachse: der aktuelle Kurs vor-/nachbörslich oder im Nachthandel – aber nur, wenn
// der Chart diese Handelszeit nicht selbst zeigt (z. B. Handelszeit „Normal“ und gerade ist nachbörslich).
// Vor-/nachbörslich kommt aus den Kursfeldern (rtc, rchp), der Nachthandel aus der letzten Minutenkerze der
// 24-Stunden-Sitzung (einmal pro Minute geholt, wie in der Handy-Watchlist).
import { t } from './i18n.js';
// (Prozent steht nicht mehr im Schild)

const PHASE = {
  pre_market: { key: 'pre', label: 'Vorbörslich' },
  post_market: { key: 'post', label: 'Nachbörslich' },
  night: { key: 'night', label: 'Nachthandel' },
};
// Welche Phasen der geladene Chart schon selbst enthält (dann braucht es keine zweite Marke)
const COVERS = { regular: [], extended: ['pre', 'post'], premarket: ['pre'], postmarket: ['post'], '24h': ['pre', 'post', 'night'] };
const NIGHT_COLOR = '#ab47bc';
/**
 * Farbe ohne Durchsichtigkeit: die Farben kommen aus „Hintergrund vor-/nachbörslich“ und sind dort oft
 * halb durchsichtig (#RRGGBBAA, rgba). Das Schild macht der Chart-Kern selbst deckend, die Linie nicht –
 * sie war dann (fast) unsichtbar.
 */
const solid = (c) => {
  const s = String(c || '').trim();
  if (/^#[0-9a-f]{8}$/i.test(s)) return s.slice(0, 7);
  if (/^#[0-9a-f]{4}$/i.test(s)) return s.slice(0, 4);
  const m = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i.exec(s);
  return m ? `rgb(${m[1]}, ${m[2]}, ${m[3]})` : s;
};
const NIGHT_MS = 60_000;
const nyHour = (sec) => Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: '2-digit', hourCycle: 'h23' }).format(new Date(sec * 1000)));

/**
 * view: ChartView; symbol(): Chart-Symbol; session(): geladene Handelszeit; quoteOf(sym): Kursfelder;
 * settings(): Symbol-Einstellungen (Farben vor-/nachbörslich).
 */
export function initExtPrice({ view, symbol, session, quoteOf, settings }) {
  let line = null, onSeries = null, shown = '', busy = false;
  const night = new Map(); // symbol -> { price, at }

  const clear = () => {
    if (line && onSeries) {
      try { onSeries.removePriceLine(line); } catch { /* Serie gibt es nicht mehr */ }
    }
    line = null;
    onSeries = null;
    shown = '';
  };

  async function pollNight(sym) {
    if (busy || document.hidden) return;
    busy = true;
    try {
      const r = await fetch(`/api/candles?symbol=${encodeURIComponent(sym)}&tf=1&count=10&session=24h`);
      const bars = r.ok ? await r.json() : null;
      const b = Array.isArray(bars) ? bars.at(-1) : null;
      // nur eine Kerze aus der laufenden Nacht zählt (20:00–04:00 New York, höchstens 9 h alt)
      const h = b ? nyHour(b.time) : -1;
      const ok = b && Number.isFinite(b.close) && (h >= 20 || h < 4) && Date.now() / 1000 - b.time < 9 * 3600;
      night.set(sym, { price: ok ? b.close : null, at: Date.now() });
    } catch {
      night.set(sym, { price: null, at: Date.now() });
    } finally {
      busy = false;
    }
    update();
  }

  /** Was gezeigt werden soll: { color, price, title } oder null. */
  function wanted() {
    const sym = symbol(), q = quoteOf(sym) || {};
    const ph = PHASE[q.current_session];
    if (!ph || (COVERS[session()] || []).includes(ph.key)) return null;
    let price = null, pct = null;
    if (ph.key === 'night') {
      const n = night.get(sym);
      if (!n || Date.now() - n.at > NIGHT_MS - 5000) pollNight(sym);
      if (n && Date.now() - n.at < 3 * NIGHT_MS) price = n.price;
      if (Number.isFinite(price) && Number.isFinite(q.lp) && q.lp) pct = ((price - q.lp) / q.lp) * 100;
    } else {
      price = q.rtc;
      pct = Number.isFinite(q.rchp) ? q.rchp : null;
    }
    if (!Number.isFinite(price)) return null;
    const s = settings() || {};
    const color = solid(ph.key === 'pre' ? s.preColor || '#ff9800' : ph.key === 'post' ? s.postColor || '#2962ff' : NIGHT_COLOR);
    // wie TradingView: nur der Name der Phase im Schild, der Kurs daneben auf der Achse
    return { color, price, title: t(ph.label), pct };
  }

  /** Marke setzen, ändern oder entfernen (nach neuen Kursen, Symbol- oder Sitzungswechsel). */
  function update() {
    try {
      const w = wanted();
      const s = view.series;
      if (!w || !s) return clear();
      const key = `${w.price}|${w.color}|${w.title}`;
      if (line && onSeries === s && key === shown) return;
      // gestrichelte Linie wie die des Kurses (gepunktet = 1 Bildpunkt, auf dem iPhone kaum zu sehen),
      // Schild in der Phasenfarbe mit weißer Schrift
      const opts = { price: w.price, color: w.color, lineWidth: 1, lineStyle: 2, axisLabelVisible: true, title: w.title,
        axisLabelColor: w.color, axisLabelTextColor: '#ffffff' };
      if (line && onSeries === s) line.applyOptions(opts);
      else {
        clear();
        line = s.createPriceLine(opts);
        onSeries = s;
      }
      shown = key;
    } catch {
      /* die Zusatzmarke darf den Chart nie stören */
    }
  }

  // Nachthandel kommt nicht über die Kursfelder: regelmäßig prüfen (holt bei Bedarf die letzte Minutenkerze)
  const timer = setInterval(update, NIGHT_MS);
  const onVis = () => { if (!document.hidden) update(); };
  document.addEventListener('visibilitychange', onVis);
  // destroy: für Chartfenster, die geschlossen werden (Mehrfach-Charts)
  const destroy = () => {
    clearInterval(timer);
    document.removeEventListener('visibilitychange', onVis);
    clear();
  };
  return { update, destroy };
}
