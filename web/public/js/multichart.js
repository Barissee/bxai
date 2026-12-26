// Multi-Chart-Layout: Hauptchart plus bis zu 3 weitere Chart-Fenster (1×2, 2×1, 1+2, 2×2).
// Der Hauptchart behält alle Funktionen (Zeichnungen, Indikatoren, Options-Levels, Replay …).
// Die weiteren Fenster zeigen Kerzen mit Live-Daten in eigenem Symbol und Zeitrahmen:
//   🔗 verknüpft = folgt dem Symbol des Hauptcharts (z. B. links Tageschart, rechts 15 Minuten desselben Werts).
//   Doppelklick (oder ⤢) übernimmt Symbol und Zeitrahmen des Fensters in den Hauptchart.
// Gespeichert unter „multiChart“ (im Konto, also auf allen Geräten gleich). Auf dem Handy immer nur ein Chart.
import { store, escapeHtml, tfLabel, openMenu, TF_SECONDS, biggerTf, serverGone } from './util.js';
import { t } from './i18n.js';
import { ChartView, snapOf } from './chart.js';
import { Live } from './live.js';
import { CandleCountdown } from './countdown.js';
import { initExtPrice } from './extprice.js';

const G = (d) => `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round">${d}</svg>`;
export const LAYOUTS = {
  1: { n: 1, label: 'Ein Chart', icon: G('<rect x="3.5" y="4.5" width="17" height="15" rx="1.5"/>') },
  '2h': { n: 2, label: '2 nebeneinander', icon: G('<rect x="3.5" y="4.5" width="17" height="15" rx="1.5"/><path d="M12 4.5v15"/>') },
  '2v': { n: 2, label: '2 untereinander', icon: G('<rect x="3.5" y="4.5" width="17" height="15" rx="1.5"/><path d="M3.5 12h17"/>') },
  3: { n: 3, label: '1 groß + 2 rechts', icon: G('<rect x="3.5" y="4.5" width="17" height="15" rx="1.5"/><path d="M12 4.5v15M12 12h8.5"/>') },
  4: { n: 4, label: '2 × 2', icon: G('<rect x="3.5" y="4.5" width="17" height="15" rx="1.5"/><path d="M12 4.5v15M3.5 12h17"/>') },
};
export const LAYOUT_ORDER = ['1', '2h', '2v', '3', '4'];
const DEFAULT_TFS = ['15', '60', 'D'];
const COUNT = 1500;
// Mehrere Charts nur auf dem Handy nicht – auf dem iPad (Handy-Ansicht, breiter Bildschirm) schon
const narrowMq = matchMedia('(max-width: 760px)');
const isPhone = () => narrowMq.matches;

class SubChart {
  constructor(host, cfg, deps) {
    this.cfg = cfg; // { symbol, tf, link }
    this.deps = deps;
    this.loadId = 0;
    this.el = document.createElement('section');
    this.el.className = 'sub-area';
    this.el.innerHTML = `<div class="chart"></div><div class="legends"></div>
      <div class="sub-head">
        <button type="button" class="sub-sym" data-act="sym"></button>
        <button type="button" class="sub-tf" data-act="tf"></button>
        <button type="button" class="sub-link" data-act="link"></button>
        <button type="button" class="sub-main" data-act="main" title="${escapeHtml(t('In den Hauptchart übernehmen (Doppelklick)'))}">⤢</button>
      </div><div class="sub-msg" hidden></div>`;
    host.append(this.el);
    this.view = new ChartView(this.el.querySelector('.chart'), this.el.querySelector('.legends'));
    this.view.applyTheme();
    // Countdown bis Kerzenschluss an der Preisachse, wie im Hauptchart
    this.countdown = new CandleCountdown(this.view, { quoteOf: () => deps.quoteOf?.(this.symbol), dense: deps.dense });
    // zweite Preismarke vor-/nachbörslich bzw. Nachthandel, wie im Hauptchart (Fenster zeigen nur die Börsenzeit)
    this.extPrice = initExtPrice({
      view: this.view, symbol: () => this.symbol, session: () => 'regular',
      quoteOf: (s) => deps.quoteOf?.(s), settings: () => deps.settings?.() || {},
    });
    this.live = new Live();
    this.live.on('bars', (bars) => {
      // erste Live-Kerze neuer als die eigene letzte: dazwischen fehlt etwas -> nachladen (wie im Hauptchart)
      const last = this.view.bars.at(-1);
      const gap = !!last && bars.length > 0 && bars[0].time > last.time;
      this.view.noteLive(bars);
      this.view.updateBars(bars);
      if (gap) this.#resync();
    });
    this.live.on('resync', () => this.#resync());
    // Laden scheiterte, weil der Server weg war: nachholen, sobald er wieder da ist
    this.live.on('open', () => { if (this.retry === this.loadId) this.load(); });
    this.live.connect();
    this.el.addEventListener('click', (e) => this.#onClick(e));
    this.el.addEventListener('dblclick', (e) => {
      if (!e.target.closest('.sub-head')) deps.toMain(this.cfg);
    });
    this.#renderHead();
  }

  get symbol() { return this.cfg.link ? this.deps.mainSymbol() : this.cfg.symbol; }

  /** Zeigt das Fenster schon Kerzen für Symbol und eingestellten Zeitrahmen (ggf. ausgewichen, siehe load)? */
  #current() {
    return !!this.view.bars.length && this.loaded?.symbol === this.symbol && this.loaded?.tf === this.cfg.tf;
  }

  #renderHead() {
    const h = this.el.querySelector('.sub-head');
    h.querySelector('.sub-sym').textContent = (this.symbol || '–').split(':').pop();
    h.querySelector('.sub-sym').title = this.cfg.link ? t('Folgt dem Hauptchart – Klick wählt ein eigenes Symbol') : t('Symbol wählen');
    // Hat das Symbol den eingestellten Zeitrahmen nicht (z. B. CPI in 15 Min.), zeigt das Fenster einen größeren –
    // die Einstellung bleibt, damit es beim nächsten Symbol wieder den eigenen Zeitrahmen nimmt
    const shown = this.#current() ? this.view.tf : this.cfg.tf;
    const tfBtn = h.querySelector('.sub-tf');
    tfBtn.textContent = tfLabel(shown);
    tfBtn.title = shown !== this.cfg.tf ? t('{s} gibt es nicht in {tf} – {to} wird angezeigt', { s: (this.symbol || '').split(':').pop(), tf: tfLabel(this.cfg.tf), to: tfLabel(shown) }) : '';
    const l = h.querySelector('.sub-link');
    l.classList.toggle('active', !!this.cfg.link);
    l.innerHTML = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><path d="M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1-1"/></svg>';
    l.title = this.cfg.link ? t('Verknüpft: folgt dem Symbol des Hauptcharts') : t('Nicht verknüpft – Klick: dem Hauptchart folgen');
  }

  #onClick(e) {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (!act) return;
    if (act === 'sym') {
      this.deps.pickSymbol((id) => { this.cfg.symbol = id; this.cfg.link = false; this.deps.save(); this.load(); });
    } else if (act === 'tf') {
      openMenu(this.deps.menu, e.target, this.deps.timeframes.map((tf) => ({ id: tf, label: tfLabel(tf), active: tf === this.cfg.tf })), (it) => {
        this.cfg.tf = it.id; this.deps.save(); this.load();
      });
    } else if (act === 'link') {
      this.cfg.link = !this.cfg.link;
      if (!this.cfg.link) this.cfg.symbol = this.deps.mainSymbol();
      this.deps.save();
      this.load();
    } else if (act === 'main') this.deps.toMain(this.cfg);
  }

  #msg(text) {
    const m = this.el.querySelector('.sub-msg');
    m.hidden = !text;
    m.textContent = text || '';
  }

  /** Nach Hintergrund-Tab / Neuverbindung verpasste Kerzen nachladen (siehe main.js). */
  async #resync() {
    const v = this.view, last = v.bars.at(-1);
    if (Date.now() - (this.resyncAt || 0) < 2000) return; // eben erst begonnen: deckt denselben Anlass ab
    if (this.resyncing) return void (this.resyncAgain = true); // läuft schon länger: danach noch einmal
    if (!last || !this.#current()) return;
    this.resyncing = true;
    this.resyncAt = Date.now();
    const id = this.loadId;
    try {
      const missed = Math.ceil((Date.now() / 1000 - last.time) / (TF_SECONDS[v.tf] || 86400));
      const t0 = Date.now();
      const res = await fetch(this.deps.candleUrl(v.symbol, v.tf, Math.min(Math.max(missed + 10, 20), 5000), 'regular'));
      const snap = snapOf(res, t0, v.tf);
      const data = await res.json();
      if (id !== this.loadId || !res.ok || !Array.isArray(data) || !data.length) return;
      if (data[0].time > last.time) { // zu lange weg: ganz neu laden
        v.bars = [];
        this.loaded = null;
        return this.load();
      }
      v.mergeRecent(data, snap); // neuere Live-Kerzen bleiben
    } catch {
      // beim nächsten Anlass erneut
    } finally {
      this.resyncing = false;
      if (this.resyncAgain) {
        this.resyncAgain = false;
        this.#resync();
      }
    }
  }

  async load() {
    this.#renderHead();
    const symbol = this.symbol, want = this.cfg.tf, id = ++this.loadId;
    if (!symbol) return;
    if (this.#current()) return;
    this.#msg(t('Lade {s} …', { s: symbol.split(':').pop() }));
    let tf = want;
    for (;;) {
      try {
        const res = await fetch(this.deps.candleUrl(symbol, tf, COUNT, 'regular'));
        const data = await res.json();
        if (id !== this.loadId) return;
        if (!res.ok) throw Object.assign(new Error(data.error || res.statusText), { code: data.code });
        if (!data.length) throw new Error(t('Keine Daten'));
        this.view.setData(symbol, tf, data, 'regular');
        this.loaded = { symbol, tf: want };
        this.extPrice.update();
        this.deps.onSymbols?.(); // Kurse auch für dieses Symbol abonnieren
        // Handelszeiten (für den Countdown, wenn es keinen Live-Kurs des Symbols gibt)
        this.deps.symbolInfo?.(symbol).then((info) => {
          if (id !== this.loadId) return;
          this.view.sessionTimes = info?.timezone && info.times ? { ...info, symbol, tz: info.timezone } : { symbol };
        }).catch(() => {});
        this.live.subscribeBars(symbol, tf, 'regular');
        this.#msg('');
        this.#renderHead();
        return;
      } catch (e) {
        if (id !== this.loadId) return;
        // Zeitrahmen gibt es für das Symbol nicht (Wirtschaftsdaten nur ab 1 Tag): nächstgrößeren zeigen
        const bigger = e.code === 'UNSUPPORTED_TF' && biggerTf(tf);
        if (bigger) { tf = bigger; continue; }
        this.retry = serverGone(e) ? id : 0;
        this.live.unsubscribeBars(); // sonst liefen die Live-Kerzen des vorherigen Symbols in den leeren Chart
        this.loaded = null;
        this.view.symbol = symbol;
        this.view.tf = tf;
        this.view.clear();
        this.#msg(t('Fehler beim Laden von {s}: {e}', { s: symbol, e: t(e.message) }));
        this.#renderHead();
        return;
      }
    }
  }

  applyTheme() { this.view.applyTheme(); }

  destroy() {
    this.loadId++;
    this.countdown.destroy();
    this.extPrice.destroy();
    this.live.close?.();
    this.view.destroy();
    this.el.remove();
  }
}

/**
 * deps: { grid, mainView, mainSymbol(), mainTf(), candleUrl(), pickSymbol(cb), toMain({symbol, tf}), timeframes, menu,
 *         quoteOf(symbol), symbolInfo(symbol), dense(symbol, kurs) } – die letzten drei für den Countdown
 */
export class MultiChart {
  constructor(deps) {
    this.deps = deps;
    this.grid = deps.grid;
    this.subs = [];
    const saved = store.get('multiChart', null);
    this.cfg = { layout: '1', panels: [], ...(saved || {}) };
    this.cfg.layout = String(this.cfg.layout);
    if (!LAYOUTS[this.cfg.layout]) this.cfg.layout = '1';
    deps.mainView.on('theme', () => this.subs.forEach((s) => s.applyTheme()));
    narrowMq.addEventListener('change', () => this.apply());
    addEventListener('fv-store', (e) => {
      // Layout auf einem anderen Gerät geändert
      if (e.detail?.key !== 'multiChart') return;
      const next = store.get('multiChart', null);
      if (next && JSON.stringify(next) !== JSON.stringify(this.cfg)) {
        this.cfg = { layout: '1', panels: [], ...next };
        this.cfg.layout = String(this.cfg.layout);
        this.subs.forEach((s) => s.destroy());
        this.subs = [];
        this.apply();
      }
    });
  }

  get layout() { return this.cfg.layout; }

  save() { store.set('multiChart', this.cfg); }

  setLayout(id) {
    if (!LAYOUTS[id]) return;
    this.cfg.layout = String(id);
    this.save();
    this.apply();
  }

  /** Fenster passend zum Layout anlegen bzw. entfernen. */
  apply() {
    const want = isPhone() ? 0 : LAYOUTS[this.cfg.layout].n - 1;
    this.grid.dataset.layout = isPhone() ? '1' : this.cfg.layout;
    while (this.cfg.panels.length < want) {
      const i = this.cfg.panels.length;
      this.cfg.panels.push({ symbol: this.deps.mainSymbol(), tf: DEFAULT_TFS[i] || 'D', link: true });
    }
    while (this.subs.length > want) this.subs.pop().destroy();
    const subDeps = {
      mainSymbol: this.deps.mainSymbol,
      candleUrl: this.deps.candleUrl,
      pickSymbol: this.deps.pickSymbol,
      toMain: this.deps.toMain,
      timeframes: this.deps.timeframes,
      menu: this.deps.menu,
      save: () => this.save(),
      quoteOf: this.deps.quoteOf,
      symbolInfo: this.deps.symbolInfo,
      dense: this.deps.dense,
      settings: this.deps.settings,
      onSymbols: this.deps.onSymbols,
    };
    while (this.subs.length < want) {
      const sub = new SubChart(this.grid, this.cfg.panels[this.subs.length], subDeps);
      this.subs.push(sub);
      sub.load();
    }
    this.deps.onLayout?.();
  }

  /** Symbole der weiteren Fenster (für das Kurs-Abo). */
  symbols() { return this.subs.map((s) => s.symbol).filter(Boolean); }

  /** Neue Kursfelder für ein Symbol: Zusatzmarke der betroffenen Fenster nachziehen. */
  quote(symbol) {
    for (const s of this.subs) if (s.symbol === symbol) s.extPrice.update();
  }

  /** Hauptchart hat ein neues Symbol: verknüpfte Fenster nachziehen. */
  mainChanged() {
    for (const s of this.subs) if (s.cfg.link) s.load();
  }
}
