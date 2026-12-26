// Ereignis-Marker unten im Kursbereich: E = Earnings, D = Dividende, Blitz = News des Symbols.
// Alle stehen in EINER Reihe nebeneinander und überlappen sich nie (zu dicht liegende rücken zur Seite).
// Gezeichnet als Pane-Primitive (wandert beim Zoomen/Verschieben ohne Verzögerung mit). Überfahren (Maus) oder
// Antippen zeigt ein Kärtchen mit den Einzelheiten: EPS/Schätzung/Überraschung, Betrag/Zahltag, Schlagzeilen.
// News stehen alle zusammen in EINEM Blitz an der jüngsten Kerze; sein Kärtchen ist eine scrollbare Liste.
// Wirtschaftstermine der Woche (Fahne) stehen an ihrem Zeitpunkt – vergangene an ihrer Kerze, kommende rechts davon
// (gestrichelt); mehr als 4 Stunden vergangene werden nicht mehr gezeigt. Auswahl wie im Kalender › Wirtschaft
// (Wichtigkeit, Währungen, Zeitzone). Daten: /api/economic.
// Daten: /api/events (datasource/events.js); News werden alle 5 Minuten neu geholt.
import { store, fmtNum, fmtBig, escapeHtml as esc } from './util.js';
import { t, locale, lang } from './i18n.js';
import { logo } from './hub.js';
import { FLAG, IMPACTS, CAL_EVENT, calSelection } from './calendar.js';

const R = 11; // Radius eines Markers (px)
const GAP = 4; // Abstand zum unteren Rand des Kursbereichs
const REFRESH_MS = 5 * 60_000;
const ECON_KEEP = 4 * 3600; // Wirtschaftstermine so lange nach ihrem Zeitpunkt noch zeigen (Sekunden)
const COL = { beat: '#22ab94', miss: '#f23645', earn: '#22ab94', next: '#9598a1', div: '#3d7bff', news: '#b44fd1', econ: '#ff9800' };
const ORDER = { earn: 0, div: 1, news: 2, econ: 3 }; // von links nach rechts, wenn mehrere Arten auf derselben Kerze liegen
const GAPX = 4; // waagrechter Mindestabstand zwischen zwei Markern (px)
const MAX_SHIFT = 64; // so weit (px) darf ein Marker zur Seite rücken, sonst wird stärker zusammengefasst
const BADGE_FONT = '600 9px -apple-system, "Segoe UI", Roboto, sans-serif';
// News (Blitz) und Wirtschaftstermine (Fahne) standardmäßig aus – die gibt es unter Märkte › News bzw. › Kalender;
// in den Chart-Einstellungen wieder einschaltbar
export const EVENT_DEFAULTS = { earnings: true, dividends: true, news: false, economy: false };
const OPTS_VERSION = 2;
const FLAG_SVG = '<svg viewBox="0 0 16 16" width="11" height="11" aria-hidden="true"><path fill="currentColor" d="M2.5 1h1.7v14H2.5zM5 1.5h9l-2.7 3.6L14 8.7H5z"/></svg>';

const isDailyPlus = (tf) => /[DWM]$/i.test(String(tf));
const dateTxt = (d) => new Date(d + 'T12:00:00Z').toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const timeTxt = (s) => new Date(s * 1000).toLocaleString(locale, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const WHEN = { bmo: 'vor Börsenbeginn', amc: 'nach Börsenschluss', dmh: 'während der Handelszeit' };

export class ChartEvents {
  /** @param view ChartView, @param area .chart-area (für Kärtchen und Zeiger) */
  constructor(view, area) {
    this.view = view;
    this.area = area;
    const saved = store.get('chartEvents', {}) || {};
    this.opts = { ...EVENT_DEFAULTS, ...saved };
    // einmalig: News und Wirtschaftstermine aus, auch wo sie schon eingeschaltet gespeichert waren
    if (saved.v !== OPTS_VERSION) {
      this.opts = { ...this.opts, news: false, economy: false, v: OPTS_VERSION };
      store.set('chartEvents', this.opts);
    }
    this.symbol = null;
    this.data = null;
    this.loadId = 0;
    this.timer = 0;
    this.hits = []; // zuletzt gezeichnete Marker { x, y, g }
    this.hover = null; // Gruppe unter der Maus
    this.pinned = null; // per Klick/Antippen geöffnete Gruppe
    this.request = null;
    this.econ = null; // Wirtschaftstermine der Woche (für alle Symbole gleich)
    this.econTimer = 0;
    this.sel = calSelection();
    this.shown = null; // Schlüssel der Gruppe im offenen Kärtchen

    const self = this;
    this._paneView = {
      zOrder: () => 'top',
      renderer: () => ({ draw(target) { target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => self.#draw(ctx, mediaSize)); } }),
    };
    view.chart.panes()[0].attachPrimitive(this);

    this.pop = document.createElement('div');
    this.pop.className = 'ev-pop';
    this.pop.hidden = true;
    area.append(this.pop);
    this.#wire();
    this.#econRun();
    // Auswahl im Wirtschaftskalender geändert (auch in einem anderen Tab): Marker sofort anpassen
    const onSel = () => {
      this.sel = calSelection();
      if (this.shown?.startsWith('econ|')) this.#close();
      this.request?.();
    };
    addEventListener(CAL_EVENT, onSel);
    addEventListener('storage', (e) => { if (!e.key || e.key.endsWith('hub.cal')) onSel(); });
  }

  // ---------------------------------------------------------------- Primitive (Schicht im Chart)
  attached({ requestUpdate }) { this.request = requestUpdate; }
  detached() { this.request = null; }
  updateAllViews() {}
  paneViews() { return this.data || this.econ ? [this._paneView] : []; }

  // ---------------------------------------------------------------- Daten
  setSymbol(symbol) {
    if (symbol === this.symbol) return;
    this.symbol = symbol;
    this.data = null;
    this.#close();
    this.request?.();
    clearInterval(this.timer);
    if (!this.#symOn()) return;
    this.#load();
    this.timer = setInterval(() => this.#load(), REFRESH_MS);
  }

  setOptions(o) {
    this.opts = { ...this.opts, ...o };
    store.set('chartEvents', this.opts);
    this.#close();
    this.#econRun();
    if (this.#symOn() && !this.data && this.symbol) {
      const s = this.symbol;
      this.symbol = null;
      this.setSymbol(s);
    } else this.request?.();
  }

  #anyOn() { return this.#symOn() || this.opts.economy; }
  /** Etwas eingeschaltet, das vom Symbol abhängt (Earnings, Dividenden, News)? */
  #symOn() { return this.opts.earnings || this.opts.dividends || this.opts.news; }

  /** Wirtschaftstermine laden und alle 5 Minuten auffrischen, solange eingeschaltet. */
  #econRun() {
    if (!this.opts.economy) { clearInterval(this.econTimer); this.econTimer = 0; return; }
    if (this.econTimer) return;
    const load = async () => {
      try {
        const r = await fetch('/api/economic');
        if (!r.ok) return;
        const j = await r.json();
        if (Array.isArray(j)) { this.econ = j; this.request?.(); }
      } catch { /* ohne Wirtschaftstermine weiter */ }
    };
    load();
    this.econTimer = setInterval(load, REFRESH_MS);
  }

  /** Im Chart: nur Termine, die höchstens 4 Stunden vorbei sind (Liste ist zeitlich sortiert). */
  #econVisible() {
    const list = this.#econList(), cut = Date.now() / 1000 - ECON_KEEP;
    const i = list.findIndex((e) => e.time >= cut);
    return i < 0 ? [] : list.slice(i);
  }

  /** Wirtschaftstermine nach der Auswahl im Kalender, zeitlich sortiert. */
  #econList() {
    const s = this.sel, m = this.econMemo;
    if (m && m.src === this.econ && m.sel === s) return m.list;
    const day = new Intl.DateTimeFormat('en-CA', { timeZone: s.tz, year: 'numeric', month: '2-digit', day: '2-digit' });
    const list = (this.econ || []).filter((e) => s.impacts.includes(e.impact) && (!s.cur.length || s.cur.includes(e.currency)))
      .sort((a, b) => a.time - b.time)
      .map((e) => ({ ...e, t: e.time, date: day.format(new Date(e.time * 1000)) })); // Tag in der Kalender-Zeitzone
    this.econMemo = { src: this.econ, sel: s, list };
    return list;
  }

  async #load() {
    const id = ++this.loadId, sym = this.symbol;
    try {
      const r = await fetch(`/api/events?symbol=${encodeURIComponent(sym)}&lang=${lang}`);
      if (!r.ok) return;
      const j = await r.json();
      if (id !== this.loadId || sym !== this.symbol) return;
      this.data = j;
      this.request?.();
    } catch { /* ohne Marker weiter */ }
  }

  // ---------------------------------------------------------------- Zuordnung zu Kerzen
  /** Kerzen-Index (logisch) eines Ereignisses; null = vor den geladenen Daten. */
  #index(ev) {
    const v = this.view, n = v.bars.length;
    if (!n) return null;
    // Tageskerzen und länger: nach dem Kalendertag (Uhrzeit egal), kürzere nach dem genauen Zeitpunkt
    const t = isDailyPlus(v.tf) ? Math.round(Date.parse(ev.date + 'T23:59:59Z') / 1000) : ev.t;
    const l = v.timeToLogical(t);
    if (l == null || l < 0) return null;
    if (l <= n - 1) return Math.floor(l + 1e-9);
    // rechts der Daten (kommende Termine): Tageskerzen nach Handelstagen, sonst hochgerechnet
    return /^1?D$/i.test(String(v.tf)) ? this.#futureDay(ev.date) : Math.round(l);
  }

  /** Index eines Kalendertags nach der letzten Tageskerze: Handelstage zählen (Sa/So nur, wenn die Daten
   *  Wochenend-Kerzen haben wie Krypto); ein Termin am Wochenende gehört zur nächsten Kerze. */
  #futureDay(date) {
    const b = this.view.bars, n = b.length;
    const end = Date.parse(date + 'T23:59:59Z') / 1000;
    const k = Math.floor((end - b[n - 1].time) / 86_400); // Kalendertage nach der letzten Kerze
    if (k <= 0) return n - 1;
    const wkend = (sec) => { const wd = new Date(sec * 1000).getUTCDay(); return wd === 0 || wd === 6; };
    if (b.slice(-30).some((x) => wkend(x.time))) return n - 1 + k;
    let c = 0;
    for (let i = k - 1; i >= 0; i--) if (!wkend(end - i * 86_400)) c++;
    return n - 1 + c + (wkend(end) ? 1 : 0);
  }

  /** Je Art die Termine nach Kerze (mit x-Position); News alle an der jüngsten Kerze (neueste zuerst). */
  #slots() {
    const d = this.data || {}, o = this.opts, out = [];
    const kinds = [];
    if (o.earnings) kinds.push(['earn', d.earnings || []]);
    if (o.dividends) kinds.push(['div', d.dividends || []]);
    if (o.economy) kinds.push(['econ', this.#econVisible()]);
    for (const [kind, list] of kinds) {
      const byIdx = new Map();
      for (const ev of list) {
        const i = this.#index(ev);
        if (i == null) continue;
        (byIdx.get(i) || byIdx.set(i, []).get(i)).push(ev);
      }
      const slots = [];
      for (const i of [...byIdx.keys()].sort((a, b) => a - b)) {
        const x = this.view.logicalToX(i);
        if (x != null) slots.push({ idx: i, x, items: byIdx.get(i) });
      }
      out.push([kind, slots]);
    }
    const news = o.news ? (d.news || []).slice().sort((a, b) => b.t - a.t) : [];
    const n = this.view.bars.length;
    const x = n ? this.view.logicalToX(n - 1) : null;
    if (x != null && news.length) out.push(['news', [{ idx: n - 1, x, items: news }]]);
    return out;
  }

  /** Marker derselben Art, die näher als thr (px) beieinander liegen, zu einem zusammenfassen (Zahl am Marker). */
  #merge(slots, thr) {
    const out = [];
    for (const [kind, list] of slots) {
      let last = null;
      for (const s of list) {
        if (last && s.x - last.x < thr) { last.items.push(...s.items); continue; }
        last = { kind, idx: s.idx, x: s.x, items: [...s.items] };
        out.push(last);
      }
    }
    return out;
  }

  /** Alle Marker in EINER Reihe – nie übereinander, nie überlappend: zu dicht liegende werden seitlich
   *  nebeneinandergeschoben, jede so entstandene Kette bleibt um ihre Kerzen zentriert. Gibt die größte
   *  Verschiebung (px) zurück. */
  #layout(groups) {
    const RA = R + 1.5; // Platz auch für den vergrößerten Marker unter der Maus
    const right = (g) => Math.max(RA, g.bw ? RA * 0.45 + g.bw : 0); // rechts ragt die Zahl hinaus
    for (const g of groups) g.x0 = g.x;
    groups.sort((a, b) => a.x - b.x || ORDER[a.kind] - ORDER[b.kind]);
    const chains = [];
    for (const g of groups) {
      let c = { items: [g], off: [0], sum: g.x, start: g.x };
      while (chains.length) {
        const p = chains[chains.length - 1];
        const lastOff = p.off[p.off.length - 1], pRight = p.start + lastOff + right(p.items[p.items.length - 1]);
        if (c.start - RA - GAPX >= pRight) break;
        chains.pop(); // überlappt: an die vorige Kette anhängen und beide neu zentrieren
        const shift = lastOff + right(p.items[p.items.length - 1]) + GAPX + RA;
        const items = [...p.items, ...c.items], off = [...p.off, ...c.off.map((o) => o + shift)];
        const sum = p.sum + c.sum;
        c = { items, off, sum, start: (sum - off.reduce((x, y) => x + y, 0)) / items.length };
      }
      chains.push(c);
    }
    let most = 0;
    for (const c of chains) c.items.forEach((g, i) => { g.x = c.start + c.off[i]; most = Math.max(most, Math.abs(g.x - g.x0)); });
    return most;
  }

  // ---------------------------------------------------------------- Zeichnen
  #draw(ctx, size) {
    this.hits = [];
    if (!(this.data || this.econ) || !this.#anyOn()) return;
    const slots = this.#slots();
    // nebeneinander anordnen; rutschen Marker zu weit von ihrer Kerze weg (stark herausgezoomt), Marker
    // derselben Art großzügiger zusammenfassen und neu anordnen
    let groups, thr = R * 2 + GAPX;
    ctx.save();
    ctx.font = BADGE_FONT;
    for (let k = 0; ; k++) {
      groups = this.#merge(slots, thr);
      for (const g of groups) {
        g.badge = g.items.length > 1 ? (g.items.length > 99 ? '99+' : String(g.items.length)) : '';
        g.bw = g.badge ? Math.max(12, ctx.measureText(g.badge).width + 6) : 0;
      }
      if (this.#layout(groups) <= MAX_SHIFT || k >= 6) break;
      thr *= 1.6;
    }
    ctx.restore();
    const bg = this.view.theme.bg || '#131722';
    const y = size.height - GAP - R;
    for (const g of groups) {
      if (g.x < -R * 3 || g.x > size.width + R * 3) continue;
      g.key = `${g.kind}|${g.idx}`;
      this.hits.push({ x: g.x, y, g });
      this.#marker(ctx, g, g.x, y, bg, this.hover === g.key || this.pinned === g.key);
    }
  }

  #color(g) {
    if (g.kind === 'div') return COL.div;
    if (g.kind === 'news') return COL.news;
    if (g.kind === 'econ') return COL.econ;
    const e = g.items[g.items.length - 1];
    if (e.upcoming) return COL.next;
    if (e.eps != null && e.epsEst != null) return e.eps >= e.epsEst ? COL.beat : COL.miss;
    return COL.earn;
  }

  #marker(ctx, g, x, y, bg, active) {
    const col = this.#color(g);
    const r = active ? R + 1.5 : R;
    ctx.save();
    ctx.lineWidth = 2;
    ctx.strokeStyle = col;
    ctx.fillStyle = bg;
    ctx.beginPath();
    if (g.kind === 'earn') {
      // Fünfeck mit Spitze nach oben (wie ein Haus)
      const w = r * 0.92, top = y - r * 1.05, sh = y - r * 0.35, bot = y + r * 0.95;
      ctx.moveTo(x, top);
      ctx.lineTo(x + w, sh);
      ctx.lineTo(x + w, bot - 3);
      ctx.quadraticCurveTo(x + w, bot, x + w - 3, bot);
      ctx.lineTo(x - w + 3, bot);
      ctx.quadraticCurveTo(x - w, bot, x - w, bot - 3);
      ctx.lineTo(x - w, sh);
      ctx.closePath();
    } else ctx.arc(x, y, r, 0, Math.PI * 2);
    const upcoming = g.kind === 'econ' ? g.items.every((e) => e.time > Date.now() / 1000) : g.items[0]?.upcoming;
    if (upcoming) ctx.setLineDash([3, 2]);
    ctx.fill();
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = col;
    if (g.kind === 'news') {
      // Blitz
      const s = r / 11;
      ctx.beginPath();
      ctx.moveTo(x + 1.5 * s, y - 7 * s);
      ctx.lineTo(x - 4.5 * s, y + 1 * s);
      ctx.lineTo(x - 0.5 * s, y + 1 * s);
      ctx.lineTo(x - 1.5 * s, y + 7 * s);
      ctx.lineTo(x + 4.5 * s, y - 1 * s);
      ctx.lineTo(x + 0.5 * s, y - 1 * s);
      ctx.closePath();
      ctx.fill();
    } else if (g.kind === 'econ') {
      // Fahne an einer Stange
      const s = r / 11;
      ctx.fillRect(x - 5.5 * s, y - 6.5 * s, 1.8 * s, 13.5 * s);
      ctx.beginPath();
      ctx.moveTo(x - 3.2 * s, y - 6.5 * s);
      ctx.lineTo(x + 5.8 * s, y - 6.5 * s);
      ctx.lineTo(x + 3.2 * s, y - 2.8 * s);
      ctx.lineTo(x + 5.8 * s, y + 0.9 * s);
      ctx.lineTo(x - 3.2 * s, y + 0.9 * s);
      ctx.closePath();
      ctx.fill();
    } else {
      ctx.font = `600 ${Math.round(r * 1.15)}px -apple-system, "Segoe UI", Roboto, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(g.kind === 'earn' ? 'E' : 'D', x, y + (g.kind === 'earn' ? 1.5 : 0.5));
    }
    // mehrere zusammengefasst: kleine Zahl oben rechts
    if (g.badge) {
      ctx.font = BADGE_FONT;
      ctx.beginPath();
      ctx.roundRect(x + r * 0.45, y - r - 5, g.bw, 12, 6);
      ctx.fillStyle = col;
      ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(g.badge, x + r * 0.45 + g.bw / 2, y - r + 1);
    }
    ctx.restore();
  }

  // ---------------------------------------------------------------- Bedienung
  #hitAt(e) {
    const { x, y } = this.view.localPoint(e);
    let best = null, bd = R + 6;
    for (const h of this.hits) {
      const d = Math.hypot(h.x - x, h.y - y);
      if (d <= bd) { bd = d; best = h; }
    }
    return best;
  }

  #wire() {
    const area = this.area;
    let down = null;
    area.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse' || e.buttons) return;
      if (e.target.closest?.('.ev-pop')) { clearTimeout(this.hideT); return; } // im Kärtchen (scrollen): offen lassen
      const h = this.#hitAt(e);
      const key = h?.g.key ?? null;
      area.classList.toggle('ev-hover', !!h);
      if (key === this.hover) return;
      this.hover = key;
      this.request?.();
      if (h && !this.pinned) this.#show(h);
      else if (!h && !this.pinned) this.#hideSoon();
    });
    area.addEventListener('pointerleave', () => {
      if (this.hover) { this.hover = null; this.request?.(); }
      area.classList.remove('ev-hover');
      if (!this.pinned) this.#hideSoon();
    });
    // Antippen/Klick (ohne Ziehen) öffnet das Kärtchen fest; Klick daneben schließt es
    area.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY, h: this.#hitAt(e) }; }, true);
    area.addEventListener('pointerup', (e) => {
      const d = down;
      down = null;
      if (!d || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 8) return;
      if (e.target.closest?.('.ev-pop')) return;
      const h = this.#hitAt(e);
      if (h && d.h?.g.key === h.g.key) {
        if (this.pinned === h.g.key) return this.#close();
        this.pinned = h.g.key;
        this.#show(h);
        this.request?.();
      } else if (this.pinned) this.#close();
    });
    this.pop.addEventListener('pointerenter', () => clearTimeout(this.hideT));
    this.pop.addEventListener('pointerleave', () => { if (!this.pinned) this.#hideSoon(); });
    this.pop.addEventListener('click', (e) => { if (e.target.closest('[data-x]')) this.#close(); });
    // fehlende Flagge: Buchstabenkreis wie im Hub
    this.pop.addEventListener('error', (e) => {
      const img = e.target;
      if (img instanceof HTMLImageElement && img.dataset.letter) img.outerHTML = img.dataset.letter;
    }, true);
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !this.pop.hidden) this.#close(); });
    document.addEventListener('pointerdown', (e) => {
      if (this.pinned && !this.area.contains(e.target)) this.#close();
    }, true);
  }

  #hideSoon() {
    clearTimeout(this.hideT);
    this.hideT = setTimeout(() => { if (!this.pinned) this.pop.hidden = true; }, 180);
  }

  #close() {
    clearTimeout(this.hideT);
    this.pinned = null;
    this.pop.hidden = true;
    this.request?.();
  }

  #show(h) {
    clearTimeout(this.hideT);
    const g = h.g;
    const same = !this.pop.hidden && this.shown === g.key;
    this.shown = g.key;
    this.pop.innerHTML = this.#html(g);
    this.pop.classList.toggle('ev-pop-list', g.kind === 'news' || g.kind === 'econ');
    this.pop.style.setProperty('--c', this.#color(g));
    this.pop.hidden = false;
    if (!same) this.pop.scrollTop = 0;
    // über dem Marker, innerhalb des Chartbereichs; so hoch wie der Platz darüber (Rest wird gescrollt)
    const aw = this.area.clientWidth, ah = this.area.clientHeight;
    const off = this.view.el.getBoundingClientRect(), ar = this.area.getBoundingClientRect();
    const x = h.x + this.view.paneLeft + off.left - ar.left, y = h.y + off.top - ar.top;
    this.pop.style.maxHeight = Math.round(Math.max(150, Math.min(ah * 0.8, y - R - 14))) + 'px';
    const w = this.pop.offsetWidth, ph = this.pop.offsetHeight;
    this.pop.style.left = Math.max(6, Math.min(aw - w - 6, x - w / 2)) + 'px';
    this.pop.style.top = Math.max(6, Math.min(ah - ph - 6, y - R - 8 - ph)) + 'px';
    // Wirtschaftstermine: zum nächsten anstehenden Termin (mit seiner Tages-Überschrift) scrollen
    if (!same && g.kind === 'econ') {
      const nx = this.pop.querySelector('.ev-next');
      const head = this.pop.querySelector('.ev-head')?.offsetHeight || 0;
      const dayH = this.pop.querySelector('.ev-day')?.offsetHeight || 0;
      if (nx) this.pop.scrollTop = Math.max(0, nx.offsetTop - head - dayH);
    }
  }

  #html(g) {
    const x = `<button type="button" class="ev-x" data-x title="${esc(t('Schließen'))}">✕</button>`;
    const cur = this.data?.currency ? ' ' + this.data.currency : '';
    const n2 = (v, d = 2) => (v == null || !Number.isFinite(v) ? '–' : fmtNum(v, d));
    if (g.kind === 'earn') {
      const rows = g.items.slice().reverse().map((e) => {
        const sur = e.surprise != null && Number.isFinite(e.surprise) ? `<span class="${e.surprise >= 0 ? 'up' : 'down'}">${e.surprise >= 0 ? '+' : ''}${fmtNum(e.surprise, 1)} %</span>` : '';
        const head = `<b>${esc(dateTxt(e.date))}</b>${e.when ? ` <small>${esc(t(WHEN[e.when]))}</small>` : ''}${e.quarter ? ` <small>· ${esc(t('Quartal'))} ${esc(e.quarter)}</small>` : ''}`;
        const body = e.upcoming
          ? `<div class="ev-kv"><span>${esc(t('EPS-Schätzung'))}</span><b>${n2(e.epsEst)}</b></div>` + (e.revEst ? `<div class="ev-kv"><span>${esc(t('Umsatz-Schätzung'))}</span><b>${esc(fmtBig(e.revEst))}${esc(cur)}</b></div>` : '')
          : `<div class="ev-kv"><span>EPS</span><b>${n2(e.eps)}</b></div><div class="ev-kv"><span>${esc(t('Schätzung'))}</span><b>${n2(e.epsEst)}</b></div>` + (sur ? `<div class="ev-kv"><span>${esc(t('Überraschung'))}</span><b>${sur}</b></div>` : '');
        return `<div class="ev-item">${head}${body}</div>`;
      }).join('');
      const up = g.items.every((e) => e.upcoming);
      return `<div class="ev-head"><i class="ev-ic">E</i>${esc(up ? t('Nächste Earnings') : t('Earnings'))}${x}</div><div class="ev-body">${rows}</div>`;
    }
    if (g.kind === 'div') {
      const rows = g.items.slice().reverse().map((e) =>
        `<div class="ev-item"><b>${esc(t('Ex-Tag'))} ${esc(dateTxt(e.date))}</b>${e.upcoming ? ` <small>${esc(t('kommend'))}</small>` : ''}` +
        `<div class="ev-kv"><span>${esc(t('Betrag je Aktie'))}</span><b>${n2(e.amount, e.amount != null && e.amount < 1 ? 4 : 2)}${esc(cur)}</b></div>` +
        (e.pay ? `<div class="ev-kv"><span>${esc(t('Zahltag'))}</span><b>${esc(dateTxt(e.pay))}</b></div>` : '') + '</div>').join('');
      return `<div class="ev-head"><i class="ev-ic">D</i>${esc(t('Dividende'))}${x}</div><div class="ev-body">${rows}</div>`;
    }
    if (g.kind === 'econ') return this.#econHtml(g, x);
    // alle Schlagzeilen, neueste zuerst, mit Tages-Überschriften
    const day = (s) => new Date(s * 1000).toDateString();
    const today = new Date(), yest = new Date(today.getTime() - 86_400_000);
    const dayTxt = (s) => {
      const d = day(s);
      if (d === today.toDateString()) return t('Heute');
      if (d === yest.toDateString()) return t('Gestern');
      return new Date(s * 1000).toLocaleDateString(locale, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
    };
    const clock = (s) => new Date(s * 1000).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
    let prev = '';
    const list = g.items.slice().sort((a, b) => b.t - a.t).map((n) => {
      const d = day(n.t), sep = d !== prev ? `<li class="ev-day">${esc(dayTxt(n.t))}</li>` : '';
      prev = d;
      return sep + `<li><span class="ev-when">${esc(clock(n.t))}${n.source ? ' · ' + esc(n.source) : ''}</span>` +
        (/^https?:\/\//i.test(n.link || '') ? `<a href="${esc(n.link)}" target="_blank" rel="noopener noreferrer">${esc(n.title)}</a>` : `<span>${esc(n.title)}</span>`) + '</li>';
    }).join('');
    return `<div class="ev-head"><i class="ev-ic">⚡</i>${esc(t('News'))} <small>${g.items.length}</small>${x}</div><ul class="ev-news">${list}</ul>`;
  }

  /** Kärtchen der Wirtschaftstermine: Woche zeitlich sortiert, Tages-Überschriften in der Kalender-Zeitzone. */
  #econHtml(g, x) {
    const s = this.sel, now = Date.now() / 1000;
    const fmt = (o) => new Intl.DateTimeFormat(locale, { timeZone: s.tz, ...o });
    const keyFmt = new Intl.DateTimeFormat('en-CA', { timeZone: s.tz, year: 'numeric', month: '2-digit', day: '2-digit' });
    const dk = (sec) => keyFmt.format(new Date(sec * 1000));
    const today = dk(now), tomorrow = dk(now + 86_400), yesterday = dk(now - 86_400);
    const dayTxt = (sec, k) => (k === today ? t('Heute') : k === tomorrow ? t('Morgen') : k === yesterday ? t('Gestern')
      : fmt({ weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(sec * 1000)));
    const clock = fmt({ hour: '2-digit', minute: '2-digit' });
    // hervorgehoben: der nächste anstehende Termin der Woche (mehrere zur selben Uhrzeit alle)
    const nextT = this.#econList().find((e) => e.time >= now)?.time;
    let prev = '';
    const list = g.items.map((e) => {
      const k = dk(e.time), sep = k !== prev ? `<li class="ev-day">${esc(dayTxt(e.time, k))}</li>` : '';
      prev = k;
      const cls = e.time < now ? ' past' : e.time === nextT ? ' ev-next' : '';
      const imp = IMPACTS.find((i) => i[0] === e.impact);
      const vals = [['Ist', e.actual], ['Prognose', e.forecast], ['Vorher', e.previous]].filter(([, v]) => v)
        .map(([l, v]) => `<span>${esc(t(l))} <b>${esc(v)}</b></span>`).join('');
      return sep + `<li class="ev-eco${cls}"><span class="ev-when">${esc(e.allDay ? t('Ganztägig') : clock.format(new Date(e.time * 1000)))} · ` +
        `${logo(FLAG[e.currency], e.currency, 13)}${esc(e.currency)}<i class="imp ${esc(e.impact)}" title="${esc(t(imp?.[1] || e.impact))}"></i></span>` +
        `<span class="ev-ttl">${esc(e.title)}</span>${vals ? `<span class="ev-vals">${vals}</span>` : ''}</li>`;
    }).join('');
    return `<div class="ev-head"><i class="ev-ic">${FLAG_SVG}</i>${esc(t('Wirtschaftstermine'))} <small>${g.items.length}</small>${x}</div>` +
      `<ul class="ev-news">${list}</ul><p class="ev-more">${esc(t('Auswahl wie im Kalender › Wirtschaft · Quelle: Forex Factory'))}</p>`;
  }
}
