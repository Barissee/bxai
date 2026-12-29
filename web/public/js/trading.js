// Oberfläche für Bar-Replay (Leiste im Chart, Startpunkt wählen) und Paper-Trading (Panel unter dem Chart,
// Linien für Position, SL/TP und Orders im Chart).
import * as BX from './bxchart/index.js';
import { $, store, fmtNum, parseNum, escapeHtml, swipeDown, phoneMq } from './util.js';
import { t, locale } from './i18n.js';
import { REPLAY_SPEEDS } from './replay.js';
import { Paper, levOf, liqPrice, sinceOf } from './paper.js';
import { notify } from './boot.js';
import { logoHtml } from './watchlist.js';
import { initOrderSheet } from './ordersheet.js';
import { initChartPosition } from './chartpos.js';
import { rate as fxRate, onFxChange, usd } from './fx.js';

const mq = phoneMq;

const ICO = {
  pick: '<svg viewBox="0 0 24 24" width="18" height="18"><path d="M12 3v18" stroke="currentColor" stroke-width="1.8" stroke-dasharray="2 2.5"/><path d="M5 9l-3 3 3 3M19 9l3 3-3 3" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  back: '<svg viewBox="0 0 24 24" width="18" height="18"><path d="M6 5v14" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M19 5L9 12l10 7z" fill="currentColor"/></svg>',
  play: '<svg viewBox="0 0 24 24" width="18" height="18"><path d="M7 4l13 8-13 8z" fill="currentColor"/></svg>',
  pause: '<svg viewBox="0 0 24 24" width="18" height="18"><rect x="6" y="4" width="4" height="16" rx="1" fill="currentColor"/><rect x="14" y="4" width="4" height="16" rx="1" fill="currentColor"/></svg>',
  fwd: '<svg viewBox="0 0 24 24" width="18" height="18"><path d="M18 5v14" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M5 5l10 7-10 7z" fill="currentColor"/></svg>',
  live: '<svg viewBox="0 0 24 24" width="18" height="18"><path d="M4 5l7 7-7 7M12 5l7 7-7 7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
};

/**
 * ctx: { view, replay, paper, drawings, symbol() aktuelles Symbol, session() Handelszeit des Charts, quote(symbol) letzter Live-Kurs, load(symbol) }
 */
export function initTrading(ctx) {
  const { view, replay, paper } = ctx;
  const area = document.querySelector('.chart-area');
  const bar = $('replayBar');
  const cut = $('replayCut');
  const panel = $('tradePanel');
  const app = $('app');

  const digits = () => view.precision ?? 2;
  const fmtP = (v) => (v == null || !Number.isFinite(v) ? '–' : fmtNum(v, digits()));
  const fmtMoney = (v) => usd(v); // Konto in US-Dollar
  const sign = (v) => (v > 0 ? 'up' : v < 0 ? 'down' : '');
  /** Grund des Ausstiegs; bei Stop-Loss/Take-Profit mit dem eingestellten Preis (ältere Trades haben ihn nicht). */
  const reasonTxt = (h) => {
    const lvl = h.reason === 'Take-Profit' ? h.tp : h.reason === 'Stop-Loss' ? h.sl : null;
    return escapeHtml(t(h.reason)) + (lvl != null ? ` <small>(${fmtP(lvl)})</small>` : '');
  };
  const fmtTime = (s) => (s ? new Date(s * 1000).toLocaleString(locale, { dateStyle: 'short', timeStyle: 'short', timeZone: 'UTC' }) : '–');
  const priceOf = (symbol) => {
    if (symbol === ctx.symbol() && view.bars.length) return view.bars.at(-1).close;
    return paper.mode === 'live' ? ctx.quote(symbol) ?? null : null;
  };
  const last = () => {
    const b = view.bars.at(-1);
    return b ? { price: b.close, time: b.time } : null;
  };
  // Konto in USD: Wechselkurs je Symbol, Kurse für den offenen G/V (verfügbares Geld)
  paper.fxOf = (s) => fxRate(s, ctx.quoteData?.(s)?.currency_code);
  paper.priceOf = priceOf;
  paper.sessionOf = (s) => (paper.mode === 'live' && s === ctx.symbol() ? ctx.session?.() : null) || 'regular';
  // Uhr des Geräts: geht sie falsch, passten die Zeiten der Orders nicht zu denen der Kerzen
  let skew = 0;
  paper.now = () => Date.now() + skew;
  const noteClock = (r, t0) => {
    const d = Date.parse(r.headers.get('date') || '');
    if (!d) return;
    const s = d + 500 - (t0 + Date.now()) / 2;
    skew = Math.abs(s) > 3000 ? Math.round(s) : 0;
  };
  // Stop-Loss, Take-Profit oder Liquidation ausgelöst: kurz melden
  paper.on('exit', (h) => paper.mode === 'live' && notify(`${t(h.reason)}: ${h.symbol.split(':').pop()} ${usd(h.pnl, true)}`));
  onFxChange(() => soon());
  paper.on('rejected', ({ order: o, reason }) => ctx.message?.(`${t(reason)}: ${o.side > 0 ? t('Kauf') : t('Verkauf')} ${o.type === 'limit' ? 'Limit' : 'Stop'} ${o.qty} ${o.symbol.split(':').pop()} ${t('verworfen')}`));

  // Handy: Order-Maske (Trading-Knopf in der Tab-Leiste, „Verkaufen | Kaufen“ im Papierhandel)
  const order = initOrderSheet({ ctx, paper, view, last, overview: () => setPanel(true) });
  $('mTabs')?.addEventListener('click', (e) => {
    const b = e.target.closest('[data-tab]');
    if (!b) return;
    if (b.dataset.tab !== 'trade') return order.close();
    if (order.isOpen) return order.close();
    if (!panel.hidden) setPanel(false);
    order.open(1);
  });

  // Desktop: „Verkauf | Kauf“ unter der Legende öffnet das Order-Fenster rechts neben dem Chart
  const layout = () => requestAnimationFrame(() => { ctx.drawings.changed(); renderBox(); });
  const deskOrder = initOrderSheet({ ctx, paper, view, last, overview: () => setPanel(true), desktop: true, layout });
  // Desktop: offene Position im Chart (schließen, umkehren, SL/TP ziehen)
  const chartPos = initChartPosition({ ctx, paper, view, last });
  const quick = document.createElement('div');
  quick.className = 'quick-trade';
  quick.innerHTML =
    `<div class="qt-btns"><div class="qt-inner">` +
    `<button type="button" class="qt-sell" data-side="-1"><b data-q="bid">–</b><span>${escapeHtml(t('Verkauf').toUpperCase())}</span></button>` +
    `<em data-q="spread"></em>` +
    `<button type="button" class="qt-buy" data-side="1"><b data-q="ask">–</b><span>${escapeHtml(t('Kauf').toUpperCase())}</span></button>` +
    `</div></div>` +
    // Handy: Pfeil darunter fährt die Knöpfe und die Indikator-Namen der Legende ein/aus
    `<button type="button" class="qt-fold" title="${escapeHtml(t('Kauf/Verkauf und Indikatoren ein-/ausblenden'))}"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 15l6-6 6 6"/></svg></button>`;
  // eingeklappt: auch die Indikator-Zeilen der Legende (alle Bereiche) aus – siehe .inds-folded in style.css (nur Handy)
  const setFolded = (on) => {
    quick.classList.toggle('folded', on);
    view.legendsEl?.classList.toggle('inds-folded', on);
  };
  setFolded(store.get('quickFolded', false));
  quick.addEventListener('click', (e) => {
    if (e.target.closest('.qt-fold')) {
      const on = !quick.classList.contains('folded');
      setFolded(on);
      store.set('quickFolded', on);
      return;
    }
    const b = e.target.closest('[data-side]');
    if (!b) return;
    const side = Number(b.dataset.side);
    // Handy: Order-Maske von unten
    if (mq.matches) {
      if (!panel.hidden) setPanel(false);
      return order.isOpen ? order.setSide(side) : order.open(side);
    }
    if (deskOrder.isOpen) deskOrder.setSide(side);
    else deskOrder.open(side);
  });
  for (const ev of ['mousedown', 'pointerdown', 'wheel']) quick.addEventListener(ev, (e) => e.stopPropagation());
  view.setLegendWidget(quick);
  const renderQuick = () => {
    const p = deskOrder.prices();
    for (const k of ['bid', 'ask', 'spread']) {
      const n = quick.querySelector(`[data-q="${k}"]`);
      if (n.textContent !== p[k]) n.textContent = p[k];
    }
  };
  addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && deskOrder.isOpen && !e.target.closest?.('input, select, textarea')) deskOrder.close();
  });

  // ================================================================ Replay-Leiste
  function renderBar() {
    const on = replay.active || replay.selecting;
    bar.hidden = !on;
    $('replayBtn').classList.toggle('active', on);
    area.classList.toggle('replay', replay.active);
    area.classList.toggle('replay-pick', replay.selecting);
    if (!replay.selecting) cut.hidden = true;
    if (!on) return;
    if (replay.selecting && !replay.active) {
      bar.innerHTML = `<span class="rp-hint">${escapeHtml(t('Klicke in den Chart, um den Startpunkt zu wählen'))}</span>` +
        `<button data-rp="cancel" class="rp-txt">${escapeHtml(t('Abbrechen'))}</button>`;
      return;
    }
    const b = replay.bar;
    bar.innerHTML =
      `<button data-rp="pick" class="${replay.selecting ? 'on' : ''}" title="${escapeHtml(t('Startpunkt wählen'))}">${ICO.pick}</button>` +
      `<span class="rp-sep"></span>` +
      `<button data-rp="back" title="${escapeHtml(t('Eine Kerze zurück'))}">${ICO.back}</button>` +
      `<button data-rp="play" title="${escapeHtml(replay.playing ? t('Pause (Umschalt+↓)') : t('Abspielen (Umschalt+↓)'))}"${replay.atEnd ? ' disabled' : ''}>${replay.playing ? ICO.pause : ICO.play}</button>` +
      `<button data-rp="fwd" title="${escapeHtml(t('Eine Kerze vor (Umschalt+→)'))}"${replay.atEnd ? ' disabled' : ''}>${ICO.fwd}</button>` +
      `<select data-rp="speed" title="${escapeHtml(t('Geschwindigkeit (Zeit je Kerze)'))}">${REPLAY_SPEEDS.map(([ms, l]) => `<option value="${ms}"${ms === replay.delay ? ' selected' : ''}>${l}</option>`).join('')}</select>` +
      `<span class="rp-sep"></span>` +
      `<span class="rp-date">${escapeHtml(fmtTime(b?.time))}</span>` +
      `<span class="rp-left">${escapeHtml(t('{n} Kerzen übrig', { n: Math.max(0, replay.full.length - replay.idx).toLocaleString(locale) }))}</span>` +
      `<button data-rp="exit" class="rp-txt" title="${escapeHtml(t('Replay beenden und zur Echtzeit springen'))}">${ICO.live}<span>${escapeHtml(t('Zur Echtzeit'))}</span></button>`;
  }
  bar.addEventListener('click', (e) => {
    const b = e.target.closest('[data-rp]');
    if (!b || b.tagName === 'SELECT') return;
    const a = b.dataset.rp;
    if (a === 'cancel') replay.exit();
    else if (a === 'pick') replay.select(!replay.selecting);
    else if (a === 'back') replay.back();
    else if (a === 'play') replay.toggle();
    else if (a === 'fwd') { replay.pause(); replay.step(); }
    else if (a === 'exit') replay.exit();
  });
  bar.addEventListener('change', (e) => {
    if (e.target.dataset.rp === 'speed') replay.setDelay(Number(e.target.value));
  });
  $('replayBtn').addEventListener('click', () => {
    if (replay.active || replay.selecting) replay.exit();
    else {
      ctx.drawings.setTool('cursor');
      replay.select(true);
    }
  });

  // Startpunkt wählen: senkrechte Linie folgt der Maus, rechts davon abgedunkelt
  area.addEventListener('mousemove', (e) => {
    if (!replay.selecting) return;
    const r = area.getBoundingClientRect();
    const x = e.clientX - r.left;
    cut.hidden = false;
    cut.style.left = x + 'px';
    const p = view.mainPaneRect();
    cut.style.width = Math.max(0, p.x + p.w - x) + 'px';
  });
  area.addEventListener('mouseleave', () => (cut.hidden = true));
  view.chart.subscribeClick((p) => {
    if (!replay.selecting || p?.logical == null || !view.bars.length) return;
    const l = Math.max(1, Math.min(view.bars.length - 1, Math.round(p.logical)));
    replay.startAt(view.bars[l].time);
  });

  // ================================================================ Linien im Chart
  let lines = [], lineSeries = null;
  function drawLines() {
    for (const l of lines) {
      try { lineSeries.removePriceLine(l); } catch { /* Serie neu */ }
    }
    lines = [];
    lineSeries = view.series;
    if (!lineSeries || panel.hidden && !paper.acc.positions.length && !paper.acc.orders.length) return;
    const sym = ctx.symbol();
    const add = (price, color, title, style = 0, width = 1) => lines.push(lineSeries.createPriceLine({ price, color, title, lineStyle: style, lineWidth: width, axisLabelVisible: true }));
    // Die offene Position zeichnet chartpos.js (Desktop und Handy)
    for (const o of paper.acc.orders) {
      if (o.symbol !== sym) continue;
      add(o.price, '#ff9800', `${o.side > 0 ? t('Kauf') : t('Verkauf')} ${o.type === 'limit' ? 'Limit' : 'Stop'} ${o.qty}`, 1);
    }
  }

  // ================================================================ Panel
  let tab = store.get('paperTab', 'positions');
  let shellMobile = null; // Layout, mit dem das Panel zuletzt aufgebaut wurde
  const ticketHtml = () => `
        <form class="tp-ticket" id="tpTicket" autocomplete="off">
          <div class="tp-sides">
            <button type="button" class="tp-sell" data-side="-1"><span>${escapeHtml(t('Verkaufen'))}</span><b id="tpBid">–</b></button>
            <button type="button" class="tp-buy" data-side="1"><span>${escapeHtml(t('Kaufen'))}</span><b id="tpAsk">–</b></button>
          </div>
          <div class="tp-grid">
            <label>${escapeHtml(t('Ordertyp'))}</label>
            <select name="type"><option value="market">${escapeHtml(t('Markt'))}</option><option value="limit">Limit</option><option value="stop">Stop</option></select>
            <label>${escapeHtml(t('Menge'))}</label>
            <input name="qty" type="number" min="0" step="any" value="${store.get('paperQty', 1)}">
            <label class="tp-px">${escapeHtml(t('Preis'))}</label>
            <input class="tp-px" name="price" type="number" step="any">
            <label class="td-check"><input type="checkbox" name="useSl"> ${escapeHtml(t('Stop-Loss'))}</label>
            <input name="sl" type="number" step="any" disabled>
            <label class="td-check"><input type="checkbox" name="useTp"> ${escapeHtml(t('Take-Profit'))}</label>
            <input name="tp" type="number" step="any" disabled>
          </div>
          <div class="tp-info" id="tpInfo"></div>
          <div class="tp-err" id="tpErr"></div>
        </form>`;
  function renderPanelShell() {
    const mobile = (shellMobile = mq.matches);
    panel.classList.toggle('mp-on', mobile);
    panel.classList.toggle('dp-on', !mobile);
    if (eqChart) { eqChart.remove(); eqChart = eqSeries = eqStartLine = null; }
    panel.innerHTML = mobile ? mobileShellHtml(ticketHtml()) : deskShellHtml();
    if (!mobile) return wireDesk();
    const f = $('tpTicket');
    const typeChanged = () => {
      const market = f.elements.type.value === 'market';
      for (const el of f.querySelectorAll('.tp-px')) el.hidden = market;
      if (!market && !f.elements.price.value) f.elements.price.value = fmtRaw(last()?.price);
      info();
    };
    f.elements.type.onchange = typeChanged;
    const exitToggle = (box, input, dir) => {
      input.disabled = !box.checked;
      if (box.checked && !input.value) {
        const px = Number(f.elements.price.value) || last()?.price;
        if (px) input.value = fmtRaw(px * (1 + dir * 0.01)); // Vorschlag: 1 % Abstand
      }
      info();
    };
    f.elements.useSl.onchange = () => exitToggle(f.elements.useSl, f.elements.sl, -1);
    f.elements.useTp.onchange = () => exitToggle(f.elements.useTp, f.elements.tp, 1);
    f.oninput = () => info();
    f.onsubmit = (e) => e.preventDefault();
    f.querySelector('.tp-sides').onclick = (e) => {
      const b = e.target.closest('[data-side]');
      if (!b) return;
      const side = Number(b.dataset.side);
      const el = f.elements;
      let sl = el.useSl.checked ? Number(el.sl.value) : null;
      let tp = el.useTp.checked ? Number(el.tp.value) : null;
      // SL/TP-Vorschläge gelten für Long; bei Short auf die andere Seite spiegeln
      const ref = el.type.value === 'market' ? last()?.price : Number(el.price.value);
      if (ref && side < 0) {
        if (sl && sl < ref) sl = ref + (ref - sl);
        if (tp && tp > ref) tp = ref - (tp - ref);
      }
      if (ref && side > 0) {
        if (sl && sl > ref) sl = ref - (sl - ref);
        if (tp && tp < ref) tp = ref + (ref - tp);
      }
      try {
        paper.place({ symbol: ctx.symbol(), side, qty: el.qty.value, type: el.type.value, price: el.price.value, sl, tp }, last());
        store.set('paperQty', Number(el.qty.value));
        $('tpErr').textContent = '';
        if (mobile) showTicket(false);
      } catch (err) {
        $('tpErr').textContent = t(err.message);
      }
    };
    panel.querySelector('[data-tp=hide]').onclick = () => setPanel(false);
    typeChanged();
    wireMobile();
  }
  function askReset() {
    const v = prompt(t('Startkapital für das {m}-Konto:', { m: paper.mode === 'replay' ? 'Replay' : 'Live' }), String(paper.acc.start));
    if (v != null) paper.reset(parseAmount(v));
  }
  /** Betrag wie eingetippt: „100.000“, „100,000“, „100000“, „50.000,50“ oder „1234.5“. Ein Trennzeichen mit genau
   *  drei Ziffern dahinter trennt Tausender, sonst ist das letzte Trennzeichen das Komma. */
  function parseAmount(s) {
    const v = String(s).replace(/[^\d.,]/g, '');
    const last = Math.max(v.lastIndexOf('.'), v.lastIndexOf(','));
    if (last < 0) return Number(v);
    const dec = v.slice(last + 1);
    if (dec.length === 3) return Number(v.replace(/[.,]/g, ''));
    return Number(v.slice(0, last).replace(/[.,]/g, '') + '.' + dec);
  }
  const fmtRaw = (v) => (v == null ? '' : String(+v.toFixed(digits())));

  function info() {
    const f = $('tpTicket');
    if (!f) return;
    const px = f.elements.type.value === 'market' ? last()?.price : Number(f.elements.price.value);
    const qty = Number(f.elements.qty.value) || 0;
    const parts = [`${t('Wert')}: ${fmtMoney(px * qty || 0)}`];
    if (f.elements.useSl.checked && px) parts.push(`${t('Risiko')}: ${fmtMoney(Math.abs(px - Number(f.elements.sl.value)) * qty)}`);
    if (f.elements.useTp.checked && px) parts.push(`${t('Chance')}: ${fmtMoney(Math.abs(Number(f.elements.tp.value) - px) * qty)}`);
    if (f.elements.useSl.checked && f.elements.useTp.checked && px) {
      const r = Math.abs(Number(f.elements.tp.value) - px) / (Math.abs(px - Number(f.elements.sl.value)) || NaN);
      if (Number.isFinite(r)) parts.push(`R/R ${fmtNum(r, 2)}`);
    }
    $('tpInfo').textContent = parts.join(' · ');
  }

  function renderTables() {
    tablesStale = false;
    if (shellMobile) return renderMobile();
    renderDesk();
  }

  /** Kurse, G/V und Kennzahlen aktualisieren (ohne die Tabellen neu aufzubauen). */
  function tick() {
    order.update();
    deskOrder.update();
    renderQuick();
    chartPos.refresh();
    renderBox();
    if (panel.hidden || shellMobile == null) return;
    if (!shellMobile) return tickMobile(); // Desktop: gleiche Kennzahlen und laufende Werte wie am Handy
    const px = last()?.price;
    $('tpBid').textContent = fmtP(px);
    $('tpAsk').textContent = fmtP(px);
    tickMobile();
    info();
  }

  // ================================================================ Handy: Papierhandel wie in der TradingView-App
  // Vollbild: Titel „Papierhandel“, Konto-Knopf (Name, Kontostand, ▾ = Kontenauswahl, Auge = Beträge
  // verbergen), Kennzahlen als wischbares Raster, Reiter als Chips (Positionen, Orders, Handelsverlauf,
  // Analysen), Positionen/Orders/Trades als Karten. Unten „Verkaufen | Kaufen“ öffnet die Order-Maske.
  const DESK_TABS = ['positions', 'orders', 'balance', 'history', 'analysis'];
  let mobTab = DESK_TABS.includes(tab) ? tab : 'positions';
  let hideAmounts = store.get('paperHide', false);
  let eqChart = null, eqSeries = null, eqStartLine = null;
  const qd = (s) => ctx.quoteData?.(s) || {};
  const money = (v, signed = false) => {
    if (v == null || !Number.isFinite(v)) return '–';
    if (hideAmounts) return '••••';
    return usd(v, signed);
  };
  const pct = (v) => (v == null || !Number.isFinite(v) ? '–' : (v > 0 ? '+' : v < 0 ? '−' : '') + fmtNum(Math.abs(v), 2) + '%');
  const accName = (m) => (m === 'replay' ? t('Replay-Konto') : t('Live-Konto'));
  const MI = {
    chev: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>',
    eye: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>',
    eyeOff: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M2 12s4-7 10-7c2 0 3.8.7 5.3 1.7M22 12s-4 7-10 7c-2 0-3.8-.7-5.3-1.7"/><path d="M9.9 14.1a3 3 0 014.2-4.2M4 20L20 4"/></svg>',
    trophy: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><path d="M7 4h10v5a5 5 0 01-10 0zM7 6H4v1.5A3.5 3.5 0 007.5 11M17 6h3v1.5a3.5 3.5 0 01-3.5 3.5M12 14v4M8.5 20.5h7l-1-2.5h-5z"/></svg>',
    x: '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M5 5l14 14M19 5L5 19"/></svg>',
    gear: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><path d="M8 3.5h8l4 8.5-4 8.5H8L4 12z"/><circle cx="12" cy="12" r="3"/></svg>',
    download: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v11M7.5 10.5L12 15l4.5-4.5M5 19h14"/></svg>',
    plus: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M12 4v16M4 12h16"/></svg>',
  };

  function mobileShellHtml(ticket) {
    return `
      <div class="mp-top">
        <button type="button" class="mp-title" data-mp="accounts">${escapeHtml(t('Papierhandel'))}${MI.chev}</button>
        <button type="button" class="mp-x" data-tp="hide" title="${escapeHtml(t('Schließen'))}">${MI.x}</button>
      </div>
      <div class="mp-scroll">
        <div class="mp-accrow">
          <div class="mp-acc">
            <button type="button" class="mp-accbtn" data-mp="accounts"><span class="mp-accname" data-mc="accname"></span><b data-mc="accbal"></b>${MI.chev}</button>
            <button type="button" class="mp-eye" data-mp="eye" title="${escapeHtml(t('Beträge verbergen'))}"></button>
          </div>
          <button type="button" class="mp-round" data-mp="analysis" title="${escapeHtml(t('Analysen'))}">${MI.trophy}</button>
        </div>
        <div class="mp-stats" data-mc="stats"></div>
        <div class="mp-tabs" data-mc="tabs"></div>
        <div class="mp-body" data-mc="body"></div>
      </div>
      <div class="mp-trade">
        <button type="button" class="mp-sell" data-mp="ticket"><span>${escapeHtml(t('Verkaufen'))}</span></button>
        <button type="button" class="mp-buy" data-mp="ticket"><span>${escapeHtml(t('Kaufen'))}</span></button>
      </div>
      <div class="mp-ticketwrap" hidden>
        <div class="mp-ticket">
          <div class="mp-sheethead"><b data-mc="ticketsym"></b><button type="button" class="mp-x" data-mp="ticketclose">${MI.x}</button></div>
          ${ticket}
        </div>
      </div>
      <div class="mp-accsheet" hidden><div class="mp-accpanel"></div></div>`;
  }

  const showTicket = (on) => {
    const w = panel.querySelector('.mp-ticketwrap');
    if (!w) return;
    w.hidden = !on;
    if (on) {
      panel.querySelector('[data-mc="ticketsym"]').textContent = ctx.symbol();
      $('tpErr').textContent = '';
      tick();
    }
  };

  function renderAccSheet() {
    const box = panel.querySelector('.mp-accpanel');
    const accOf = (m) => (m === paper.mode ? paper.acc : store.get('paper.' + m, null));
    const row = (m) => {
      const a = accOf(m);
      const bal = a ? a.balance : null;
      return `<button type="button" class="mp-accitem${m === paper.mode ? ' active' : ''}" data-mp="pick" data-mode="${m}">` +
        `<span>${escapeHtml(accName(m))} <small>${bal == null ? '' : money(bal)}</small></span>` +
        (m === paper.mode ? `<i data-mp="reset" title="${escapeHtml(t('Konto zurücksetzen'))}">${MI.gear}</i>` : '') + '</button>';
    };
    box.innerHTML = `<div class="mp-acchead">${escapeHtml(t('Papierhandelskonten'))}</div>${row('live')}${row('replay')}` +
      `<button type="button" class="mp-accitem mp-accnew" data-mp="reset">${MI.gear}<span>${escapeHtml(t('Konto zurücksetzen …'))}</span></button>`;
  }
  const showAccSheet = (on) => {
    const s = panel.querySelector('.mp-accsheet');
    s.hidden = !on;
    if (on) renderAccSheet();
  };

  panel.addEventListener('click', (e) => onMobileClick(e)); // einmal; wirkt nur im Handy-Layout
  function wireMobile() {
    swipeDown(panel.querySelector('.mp-accpanel'), () => showAccSheet(false));
    panel.querySelector('[data-mc="body"]').addEventListener('change', (e) => {
      const el = e.target.closest('[data-exit]');
      if (!el) return;
      const p = paper.position(el.dataset.sym);
      if (!p) return;
      const k = el.dataset.exit, s = el.value.trim(), px = priceOf(p.symbol);
      const v = s === '' ? null : parseNum(s, px ?? p.entry); // leer = entfernen
      const err = v == null ? null : !(v > 0) ? 'Ungültiger Preis' : Paper.exitError(p.side, px, k === 'sl' ? v : null, k === 'tp' ? v : null);
      if (err) {
        el.value = p[k] ?? '';
        return notify(t(err));
      }
      paper.setExits(p.symbol, k === 'sl' ? v : p.sl, k === 'tp' ? v : p.tp);
    });
    // während des Tippens nicht neu aufbauen (sonst ginge die Eingabe verloren): danach nachholen
    panel.querySelector('[data-mc="body"]').addEventListener('focusout', () => setTimeout(() => {
      if (tablesStale && !panel.hidden && !editingExit()) renderTables();
    }, 250));
  }
  let tablesStale = false;
  /** Wird gerade ein SL/TP-Feld einer Position bearbeitet? */
  const editingExit = () => { const a = document.activeElement; return a?.dataset?.exit && panel.contains(a) ? a : null; };
  /** Angefangene Eingabe übernehmen. Auf dem iPhone behält ein Feld den Fokus, wenn man auf einen Knopf tippt – sie ginge sonst verloren. */
  const commitExit = (e) => { const a = editingExit(); if (a && a !== e?.target) a.blur(); };
  function onMobileClick(e) {
    commitExit(e);
    if (shellMobile == null) return; // Handy und Desktop: gleiche Aktionen (data-mp)
    if (!shellMobile) {
      const b = e.target.closest('[data-mp]');
      if (b?.dataset.mp === 'export') return exportCsv();
      if (b?.dataset.mp === 'accounts') return showAccSheet(panel.querySelector('.mp-accsheet').hidden);
    }
    // Kontenauswahl: Antippen außerhalb schließt
    const accSheet = panel.querySelector('.mp-accsheet');
    if (!accSheet.hidden && !e.target.closest('.mp-accpanel')) return showAccSheet(false);
    const wrap = panel.querySelector('.mp-ticketwrap');
    if (wrap && !wrap.hidden && e.target === wrap) return showTicket(false);
    const b = e.target.closest('[data-mp]');
    if (!b) return;
    const a = b.dataset.mp;
    if (a === 'accounts') showAccSheet(true);
    else if (a === 'eye') {
      hideAmounts = !hideAmounts;
      store.set('paperHide', hideAmounts);
      renderMobile();
    } else if (a === 'analysis') setMobTab('analysis');
    else if (a === 'tab') setMobTab(b.dataset.tab);
    else if (a === 'ticket') order.open(b.classList.contains('mp-sell') ? -1 : 1);
    else if (a === 'ticketclose') showTicket(false);
    else if (a === 'pick') {
      showAccSheet(false);
      if (b.dataset.mode !== paper.mode && !replay.active) paper.setMode(b.dataset.mode);
    } else if (a === 'reset') {
      e.stopPropagation();
      showAccSheet(false);
      askReset();
    } else if (a === 'close') {
      const sym = b.dataset.sym, px = priceOf(sym);
      if (px == null) return;
      paper.close(sym, { price: px, time: sym === ctx.symbol() ? last()?.time : Math.floor(Date.now() / 1000) });
    } else if (a === 'cancel') paper.cancel(Number(b.dataset.id));
    else if (a === 'goto') {
      const sym = b.dataset.sym;
      if (sym !== ctx.symbol()) ctx.load(sym);
      if (shellMobile) setPanel(false); // Desktop: Panel bleibt offen, der Chart wechselt darüber
    }
  }
  function setMobTab(id) {
    mobTab = id;
    tab = id;
    store.set('paperTab', id);
    renderTables();
    panel.querySelector(`[data-mc="tabs"] [data-tab="${id}"]`)?.scrollIntoView({ inline: 'nearest', block: 'nearest' });
  }

  // ================================================================ Desktop: Papierhandel wie am Handy, als Leiste unter dem Chart
  // Oben: Konto-Knopf (Name, Kontostand, ▾ = Kontenauswahl/Zurücksetzen), Kennzahlen nebeneinander, G/V im
  // Chart, Auge (Beträge verbergen), Schließen. Darunter Reiter als Chips und CSV-Export, dann Tabellen.
  function deskShellHtml() {
    return `
      <div class="tp-resizer" id="tpResizer" title="${escapeHtml(t('Ziehen: Höhe ändern · Doppelklick: Standardhöhe'))}"></div>
      <div class="dp-bar">
        <div class="dp-acc">
          <button type="button" class="dp-accbtn" data-mp="accounts" title="${escapeHtml(t('Papierhandelskonten'))}"><span data-mc="accname"></span><b data-mc="accbal"></b><small>USD</small>${MI.chev}</button>
          <div class="mp-accsheet dp-accmenu" hidden><div class="mp-accpanel"></div></div>
        </div>
        <div class="dp-stats" data-mc="stats"></div>
        <label class="dp-onchart" title="${escapeHtml(t('G/V im Chart'))}"><input type="checkbox" id="tpOnChart"${showBox ? ' checked' : ''}> ${escapeHtml(t('G/V im Chart'))}</label>
        <button type="button" class="dp-ico mp-eye" data-mp="eye" title="${escapeHtml(t('Beträge verbergen'))}"></button>
        <button type="button" class="dp-ico" data-tp="hide" title="${escapeHtml(t('Schließen'))}">${MI.x}</button>
      </div>
      <div class="dp-tabsrow">
        <div class="dp-tabs" data-mc="tabs"></div>
        <button type="button" class="dp-ico dp-export" data-mp="export" title="${escapeHtml(t('Als CSV exportieren'))}">${MI.download}</button>
      </div>
      <div class="dp-body" data-mc="body"></div>`;
  }

  function wireDesk() {
    panel.querySelector('[data-tp=hide]').onclick = () => setPanel(false);
    $('tpOnChart').onchange = (e) => setBox(e.target.checked);
    initResizer();
    wireMobile(); // SL/TP-Felder in den Positionen
  }
  // Kontenauswahl: Klick daneben schließt
  document.addEventListener('pointerdown', (e) => {
    if (shellMobile !== false) return;
    const s = panel.querySelector('.mp-accsheet');
    if (s && !s.hidden && !e.target.closest('.dp-acc')) showAccSheet(false);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || shellMobile !== false) return;
    const s = panel.querySelector('.mp-accsheet');
    if (s && !s.hidden) showAccSheet(false);
  });

  /** Kontostand nach jedem abgeschlossenen Trade (neueste zuerst). */
  function balanceRows() {
    const a = paper.acc;
    const hist = a.history.filter((h) => h.timeOut).slice().sort((x, y) => x.timeOut - y.timeOut);
    let bal = a.start;
    const rows = hist.map((h) => ({ time: h.timeOut, change: h.pnl, balance: (bal += h.pnl), h }));
    return rows.reverse();
  }

  function renderDesk() {
    if (shellMobile !== false || panel.hidden) return;
    const a = paper.acc;
    if (!DESK_TABS.includes(mobTab)) mobTab = 'positions';
    const tabs = [['positions', t('Positionen'), a.positions.length], ['orders', t('Orders'), a.orders.length], ['balance', t('Kontostandsverlauf'), null], ['history', t('Handelsverlauf'), null], ['analysis', t('Analysen'), null]];
    panel.querySelector('[data-mc="tabs"]').innerHTML = tabs.map(([id, l, n]) =>
      `<button type="button" data-mp="tab" data-tab="${id}" class="${id === mobTab ? 'active' : ''}">${escapeHtml(l)}${n ? ` <small>${n}</small>` : ''}</button>`).join('');
    panel.querySelector('.mp-eye').innerHTML = hideAmounts ? MI.eye : MI.eyeOff;
    panel.querySelector('.dp-export').hidden = mobTab === 'analysis';
    const body = panel.querySelector('[data-mc="body"]');
    const sym = (s) => {
      const q = qd(s);
      const delayed = typeof q.update_mode === 'string' && q.update_mode.startsWith('delayed');
      return `<td class="dp-sym"><button type="button" data-mp="goto" data-sym="${escapeHtml(s)}" title="${escapeHtml(q.description || s)}">${logoHtml(s, 20, q)}<b>${escapeHtml(s.split(':').pop())}</b>${delayed ? `<i class="mp-dl" title="${escapeHtml(t('Verzögerte Daten'))}">D</i>` : ''}</button></td>`;
    };
    const sideTd = (s) => `<td><span class="${s > 0 ? 'mp-long' : 'mp-short'}">${s > 0 ? 'Long' : 'Short'}</span></td>`;
    const exitIn = (p, k) => `<td><input type="text" inputmode="decimal" autocomplete="off" data-exit="${k}" data-sym="${escapeHtml(p.symbol)}" value="${p[k] ?? ''}" placeholder="–"></td>`;
    const th = (...cols) => `<thead><tr>${cols.map((c) => `<th${c.startsWith('>') ? ' class="r"' : ''}>${escapeHtml(c.replace(/^>/, ''))}</th>`).join('')}</tr></thead>`;
    const td = (v, cls = '', cell = '') => `<td class="r ${cls}"${cell ? ` data-c="${cell}"` : ''}>${v}</td>`;
    const btn = (act, label, attrs) => `<td class="r"><button type="button" class="dp-btn" data-mp="${act}" ${attrs}>${escapeHtml(label)}</button></td>`;
    const empty = `<p class="dp-empty">${escapeHtml(t('Noch nichts zu sehen. Deine Kontoaktivität erscheint hier.'))}</p>`;
    let html = '';
    if (mobTab === 'positions') {
      html = a.positions.length ? `<table>${th(t('Symbol'), t('Seite'), '>' + t('Menge'), '>' + t('Durchschn. Ausführungspreis'), '>' + t('Letzter Preis'), '>' + t('Unrealisierter G&V'), '>' + t('Unrealisierter G&V %'), t('Stop Loss'), t('Take Profit'), '>' + t('Hebel'), '>' + t('Margin'), '>' + t('Liquidationspreis'), '>' + t('Handelswert'), '>' + t('Marktwert'), '>' + t('Eröffnet'), '')}<tbody>` +
        a.positions.map((p) => `<tr data-pos="${escapeHtml(p.symbol)}">${sym(p.symbol)}${sideTd(p.side)}${td(escapeHtml(String(p.qty)))}${td(fmtP(p.entry))}${td('', '', 'px')}${td('', '', 'pnl')}${td('', '', 'pnlp')}` +
          `${exitIn(p, 'sl')}${exitIn(p, 'tp')}${td(fmtNum(levOf(p), levOf(p) % 1 ? 2 : 0) + 'x')}${td(money(Paper.margin(p)))}${td(fmtP(liqPrice(p)))}${td(money(p.entry * p.qty * (p.fx ?? 1)))}${td('', '', 'mv')}${td(escapeHtml(fmtTime(p.time)))}` +
          `${btn('close', t('Schließen'), `data-sym="${escapeHtml(p.symbol)}"`)}</tr>`).join('') + '</tbody></table>' : empty;
    } else if (mobTab === 'orders') {
      html = a.orders.length ? `<table>${th(t('Symbol'), t('Seite'), t('Typ'), '>' + t('Menge'), '>' + t('Preis'), '>' + t('Stop Loss'), '>' + t('Take Profit'), '>' + t('Erstellt'), '')}<tbody>` +
        a.orders.map((o) => `<tr>${sym(o.symbol)}${sideTd(o.side)}<td>${o.type === 'limit' ? 'Limit' : 'Stop'}</td>${td(escapeHtml(String(o.qty)))}${td(fmtP(o.price))}${td(fmtP(o.sl))}${td(fmtP(o.tp))}${td(escapeHtml(fmtTime(o.time)))}` +
          `${btn('cancel', t('Stornieren'), `data-id="${o.id}"`)}</tr>`).join('') + '</tbody></table>' : empty;
    } else if (mobTab === 'balance') {
      const rows = balanceRows();
      html = rows.length ? `<table>${th(t('Zeit'), '>' + t('Kontostand'), '>' + t('Realisierter G&V'), t('Symbol'), t('Seite'), t('Grund'))}<tbody>` +
        rows.map((r) => `<tr><td>${escapeHtml(fmtTime(r.time))}</td>${td(money(r.balance))}${td(money(r.change, true), sign(r.change))}${sym(r.h.symbol)}${sideTd(r.h.side)}<td>${escapeHtml(t(r.h.reason))}</td></tr>`).join('') +
        `<tr class="dp-start"><td>–</td>${td(money(a.start))}<td class="r">–</td><td colspan="3">${escapeHtml(t('Startkapital'))}</td></tr></tbody></table>` : empty;
    } else if (mobTab === 'history') {
      html = a.history.length ? `<table>${th(t('Symbol'), t('Seite'), '>' + t('Menge'), '>' + t('Einstieg'), '>' + t('Ausstieg'), '>' + t('Realisierter G&V'), t('Grund'), '>' + t('Eröffnet'), '>' + t('Geschlossen'))}<tbody>` +
        a.history.map((h) => `<tr>${sym(h.symbol)}${sideTd(h.side)}${td(escapeHtml(String(h.qty)))}${td(fmtP(h.entry))}${td(fmtP(h.exit))}${td(money(h.pnl, true), sign(h.pnl))}` +
          `<td>${reasonTxt(h)}</td>${td(escapeHtml(fmtTime(h.timeIn)))}${td(escapeHtml(fmtTime(h.timeOut)))}</tr>`).join('') + '</tbody></table>' : empty;
    } else {
      html = `<div class="dp-ana">
          <div class="mp-ana">
            <div><span>${escapeHtml(t('Gewinnbringende Trades'))}</span><b data-c="winrate"></b></div>
            <div><span>${escapeHtml(t('Profitfaktor'))}</span><b data-c="pf"></b></div>
          </div>
          <div class="mp-eq"><div class="mp-eqlegend">${escapeHtml(t('Kontowert'))} <b data-c="eqlast"></b></div></div>
        </div>`;
    }
    if (mobTab !== 'analysis' && eqChart) { eqChart.remove(); eqChart = eqSeries = eqStartLine = null; }
    body.innerHTML = html;
    if (mobTab === 'analysis') buildEquityChart(body.querySelector('.mp-eq'));
    tickMobile();
  }

  /** Aktuelle Tabelle als CSV herunterladen (Beträge immer sichtbar, auch wenn sie verborgen sind). */
  function exportCsv() {
    const wasHidden = hideAmounts;
    if (wasHidden) { hideAmounts = false; renderDesk(); }
    const table = panel.querySelector('[data-mc="body"] table');
    const rows = table ? [...table.rows].map((tr) => [...tr.cells].map((c) => {
      const inp = c.querySelector('input');
      if (inp) return inp.value;
      if (c.querySelector('button.dp-btn')) return '';
      return c.textContent.trim();
    })) : [];
    if (wasHidden) { hideAmounts = true; renderDesk(); }
    if (!rows.length) return;
    const csv = rows.map((r) => r.map((v) => (/[",;\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)).join(';')).join('\r\n');
    const url = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }));
    const el = Object.assign(document.createElement('a'), { href: url, download: `paper-${paper.mode}-${mobTab}-${new Date().toISOString().slice(0, 10)}.csv` });
    document.body.append(el);
    el.click();
    el.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  /** Kennzahlen des Kontos (auch für Analysen). */
  function mobileStats() {
    const a = paper.acc, s = paper.stats(priceOf);
    const days = new Set(a.history.map((h) => (h.timeOut ? Math.floor(h.timeOut / 86400) : null)).filter((x) => x != null)).size;
    const wins = a.history.filter((h) => h.pnl > 0), losses = a.history.filter((h) => h.pnl < 0);
    const gp = wins.reduce((x, h) => x + h.pnl, 0), gl = -losses.reduce((x, h) => x + h.pnl, 0);
    let mv = 0;
    for (const p of a.positions) mv += (priceOf(p.symbol) ?? p.entry) * p.qty * (p.fx ?? 1);
    return { ...s, days, wins: wins.length, pf: gl > 0 ? gp / gl : gp > 0 ? Infinity : 0, mv };
  }

  function renderMobile() {
    if (!shellMobile || panel.hidden) return;
    if (mobTab === 'balance') mobTab = 'history'; // Kontostandsverlauf gibt es nur am Desktop
    const a = paper.acc;
    const tabs = [['positions', t('Positionen'), a.positions.length], ['orders', t('Orders'), a.orders.length], ['history', t('Handelsverlauf'), null], ['analysis', t('Analysen'), null]];
    panel.querySelector('[data-mc="tabs"]').innerHTML = tabs.map(([id, l, n]) =>
      `<button type="button" data-mp="tab" data-tab="${id}" class="${id === mobTab ? 'active' : ''}">${escapeHtml(l)}${n != null ? ` <small>${n}</small>` : ''}</button>`).join('');
    panel.querySelector('.mp-eye').innerHTML = hideAmounts ? MI.eye : MI.eyeOff;
    const body = panel.querySelector('[data-mc="body"]');
    const row = (label, val, cls = '', cell = '') => `<div class="mp-kv"><span>${escapeHtml(label)}</span><b class="${cls}"${cell ? ` data-c="${cell}"` : ''}>${val}</b></div>`;
    const head = (sym, extra = '') => {
      const q = qd(sym);
      const delayed = typeof q.update_mode === 'string' && q.update_mode.startsWith('delayed');
      return `<div class="mp-chead"><button type="button" class="mp-clogo" data-mp="goto" data-sym="${escapeHtml(sym)}">${logoHtml(sym, 40, q)}</button>` +
        `<button type="button" class="mp-cname" data-mp="goto" data-sym="${escapeHtml(sym)}"><span class="mp-ctag">${escapeHtml(sym)}</span><small>${escapeHtml((q.description || '').toUpperCase())}</small></button>` +
        `${delayed ? '<i class="mp-dl" title="' + escapeHtml(t('Verzögerte Daten')) + '">D</i>' : ''}${extra}</div>`;
    };
    const sideTxt = (s) => `<span class="${s > 0 ? 'mp-long' : 'mp-short'}">${s > 0 ? 'Long' : 'Short'}</span>`;
    const exitIn = (p, k) => `<input type="text" inputmode="decimal" autocomplete="off" data-exit="${k}" data-sym="${escapeHtml(p.symbol)}" value="${p[k] ?? ''}" placeholder="–">`;
    let html = '';
    if (mobTab === 'positions') {
      html = a.positions.length ? a.positions.map((p) => {
        const k = escapeHtml(p.symbol);
        return `<article class="mp-card" data-pos="${k}">${head(p.symbol, `<button type="button" class="mp-cbtn" data-mp="close" data-sym="${k}">${escapeHtml(t('Schließen'))}</button>`)}` +
          row(t('Seite'), sideTxt(p.side)) +
          row(t('Menge'), escapeHtml(String(p.qty))) +
          row(t('Durchschn. Ausführungspreis'), fmtP(p.entry)) +
          `<div class="mp-kv"><span>${escapeHtml(t('Stop Loss'))}</span><b>${exitIn(p, 'sl')}</b></div>` +
          `<div class="mp-kv"><span>${escapeHtml(t('Take Profit'))}</span><b>${exitIn(p, 'tp')}</b></div>` +
          row(t('Letzter Preis'), '', '', 'px') +
          row(t('Unrealisierter G&V'), '', '', 'pnl') +
          row(t('Unrealisierter G&V %'), '', '', 'pnlp') +
          row(t('Hebel'), fmtNum(levOf(p), levOf(p) % 1 ? 2 : 0) + 'x') +
          row(t('Margin'), money(Paper.margin(p))) +
          row(t('Liquidationspreis'), fmtP(liqPrice(p)), liqPrice(p) == null ? '' : 'down') +
          row(t('Handelswert'), money(p.entry * p.qty * (p.fx ?? 1))) +
          row(t('Marktwert'), '', '', 'mv') +
          row(t('Eröffnet'), escapeHtml(fmtTime(p.time))) + '</article>';
      }).join('') : `<p class="mp-empty">${escapeHtml(t('Keine offenen Positionen'))}</p>`;
    } else if (mobTab === 'orders') {
      html = a.orders.length ? a.orders.map((o) => `<article class="mp-card">${head(o.symbol, `<button type="button" class="mp-cbtn" data-mp="cancel" data-id="${o.id}">${escapeHtml(t('Stornieren'))}</button>`)}` +
        row(t('Seite'), sideTxt(o.side)) +
        row(t('Typ'), o.type === 'limit' ? 'Limit' : 'Stop') +
        row(t('Menge'), escapeHtml(String(o.qty))) +
        row(t('Preis'), fmtP(o.price)) +
        row(t('Stop Loss'), fmtP(o.sl)) +
        row(t('Take Profit'), fmtP(o.tp)) +
        row(t('Erstellt'), escapeHtml(fmtTime(o.time))) + '</article>').join('') : `<p class="mp-empty">${escapeHtml(t('Keine wartenden Orders'))}</p>`;
    } else if (mobTab === 'history') {
      html = a.history.length ? a.history.map((h) => `<article class="mp-card">${head(h.symbol)}` +
        row(t('Seite'), sideTxt(h.side)) +
        row(t('Menge'), escapeHtml(String(h.qty))) +
        row(t('Einstieg'), fmtP(h.entry)) +
        row(t('Ausstieg'), fmtP(h.exit)) +
        row(t('Realisierter G&V'), money(h.pnl, true), sign(h.pnl)) +
        row(t('Grund'), reasonTxt(h)) +
        row(t('Geschlossen'), escapeHtml(fmtTime(h.timeOut))) + '</article>').join('') : `<p class="mp-empty">${escapeHtml(t('Noch keine abgeschlossenen Trades'))}</p>`;
    } else {
      html = `<div class="mp-ana">
          <div><span>${escapeHtml(t('Gewinnbringende Trades'))}</span><b data-c="winrate"></b></div>
          <div><span>${escapeHtml(t('Profitfaktor'))}</span><b data-c="pf"></b></div>
        </div>
        <div class="mp-eqhead"><b>${escapeHtml(t('Kontowert'))}</b></div>
        <div class="mp-eq"><div class="mp-eqlegend">${escapeHtml(t('Kontowert'))} <b data-c="eqlast"></b></div></div>`;
    }
    if (mobTab !== 'analysis' && eqChart) { eqChart.remove(); eqChart = eqSeries = eqStartLine = null; }
    body.innerHTML = html;
    if (mobTab === 'analysis') buildEquityChart(body.querySelector('.mp-eq'));
    tickMobile();
  }

  /** Kontowert-Verlauf: Startkapital, nach jedem abgeschlossenen Trade, zuletzt der aktuelle Wert. */
  function equityPoints() {
    const a = paper.acc;
    const hist = a.history.filter((h) => h.timeOut).slice().sort((x, y) => x.timeOut - y.timeOut);
    const pts = [];
    let v = a.start;
    const push = (time, value) => {
      const tm = pts.length && time <= pts.at(-1).time ? pts.at(-1).time + 1 : time;
      pts.push({ time: tm, value });
    };
    const t0 = Math.min(hist[0]?.timeIn ?? Infinity, hist[0]?.timeOut ?? Infinity, ...a.positions.map((p) => p.time ?? Infinity));
    if (Number.isFinite(t0)) push(t0 - 1, v);
    for (const h of hist) { v += h.pnl; push(h.timeOut, v); }
    const nowT = last()?.time ?? Math.floor(Date.now() / 1000);
    push(Math.max(nowT, pts.at(-1)?.time ?? 0), paper.stats(priceOf).equity);
    return pts;
  }
  function buildEquityChart(el) {
    if (eqChart) eqChart.remove();
    eqChart = BX.createChart(el, {
      autoSize: true,
      layout: { background: { type: 'solid', color: 'rgba(0,0,0,0)' }, textColor: view.theme.muted || '#888', fontSize: 13 },
      grid: { vertLines: { visible: false }, horzLines: { color: view.theme.grid || '#222', style: BX.LineStyle.Dotted } },
      rightPriceScale: { borderVisible: false, scaleMargins: { top: 0.12, bottom: 0.08 } },
      timeScale: { borderVisible: false, fixLeftEdge: true, fixRightEdge: true },
      handleScroll: false, handleScale: false,
      crosshair: { horzLine: { visible: false, labelVisible: false } },
      localization: { locale, priceFormatter: (p) => (hideAmounts ? '••••' : p.toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })) },
    });
    eqSeries = eqChart.addSeries(BX.AreaSeries, { lineWidth: 2, priceLineVisible: false, lastValueVisible: true, crosshairMarkerVisible: true });
    eqStartLine = null;
    updateEquityChart(true);
  }
  function updateEquityChart(fit = false) {
    if (!eqSeries) return;
    const pts = equityPoints();
    const up = (pts.at(-1)?.value ?? paper.acc.start) >= paper.acc.start;
    const hex = (c, d) => (/^#[0-9a-f]{6}$/i.test(c || '') ? c : d);
    const col = up ? hex(view.theme.up, '#089981') : hex(view.theme.down, '#f23645');
    eqSeries.applyOptions({ lineColor: col, topColor: col + '40', bottomColor: col + '05' });
    eqSeries.setData(pts);
    if (eqStartLine) eqSeries.removePriceLine(eqStartLine);
    eqStartLine = eqSeries.createPriceLine({ price: paper.acc.start, color: view.theme.muted || '#787b86', lineWidth: 1, lineStyle: 0, axisLabelVisible: false });
    if (fit) eqChart.timeScale().fitContent();
    const l = panel.querySelector('[data-c="eqlast"]');
    if (l) { l.textContent = money(pts.at(-1)?.value); l.className = up ? 'up' : 'down'; }
  }

  /** Laufende Werte (Kurse, G&V, Kennzahlen) ohne Neuaufbau aktualisieren. */
  function tickMobile() {
    if (shellMobile == null || panel.hidden) return;
    const s = mobileStats();
    const set = (sel, html, cls) => {
      const el = typeof sel === 'string' ? panel.querySelector(sel) : sel;
      if (!el) return;
      if (el.innerHTML !== html) el.innerHTML = html;
      if (cls != null) el.className = cls;
    };
    set('[data-mc="accname"]', escapeHtml(accName(paper.mode)));
    set('[data-mc="accbal"]', money(s.balance));
    const stat = (label, val, cls = '') => `<div><span>${escapeHtml(label)}</span><b class="${cls}">${val}</b></div>`;
    const days = stat(t('Handelstage'), String(s.days));
    set('[data-mc="stats"]',
      (shellMobile ? days : '') +
      stat(t('Unrealisierter G&V'), money(s.open, true), sign(s.open)) +
      stat(t('Realisierter G&V'), money(s.realized, true), sign(s.realized)) +
      stat(t('Kapital'), money(s.equity)) +
      stat(t('Margin'), money(s.used)) +
      stat(t('Kontostand'), money(s.balance)) +
      stat(t('Verfügbar'), money(s.available)) +
      stat(t('Marktwert'), money(s.mv)) +
      stat(t('Trefferquote'), s.winRate == null ? '–' : fmtNum(s.winRate, 0) + '%') +
      stat(t('Trades'), String(s.trades)) +
      (shellMobile ? '' : days)); // Desktop: wie TradingView zuerst G&V und Kapital
    for (const card of panel.querySelectorAll('[data-pos]')) {
      const p = paper.position(card.dataset.pos);
      if (!p) continue;
      const cur = priceOf(p.symbol);
      const pnl = cur == null ? null : Paper.pnl(p, cur);
      const pp = pnl == null || !p.entry ? null : (pnl / Paper.margin(p)) * 100; // G&V % auf die eingesetzte Margin
      set(card.querySelector('[data-c="px"]'), fmtP(cur));
      const cc = (c) => (shellMobile ? c : 'r ' + c); // Desktop: Tabellenzelle bleibt rechtsbündig
      set(card.querySelector('[data-c="pnl"]'), pnl == null ? '–' : money(pnl, true), cc(sign(pnl)));
      set(card.querySelector('[data-c="pnlp"]'), pct(pp), cc(sign(pp)));
      set(card.querySelector('[data-c="mv"]'), cur == null ? '–' : money(cur * p.qty * (p.fx ?? 1)));
    }
    if (mobTab === 'analysis') {
      set('[data-c="winrate"]', `${fmtNum(s.trades ? (s.wins / s.trades) * 100 : 0, 2)}% <small>${s.wins}/${s.trades}</small>`);
      set('[data-c="pf"]', s.pf === Infinity ? '∞' : fmtNum(s.pf, 2));
      updateEquityChart();
    }
  }

  // ================================================================ Höhe des Panels (Ziehgriff am oberen Rand)
  const applyHeight = () => {
    const h = store.get('paperH', null);
    const max = Math.max(140, innerHeight - 46 - 160); // Chart behält mind. ~160 px
    if (h) panel.style.height = Math.round(Math.max(120, Math.min(h, max))) + 'px';
    else panel.style.removeProperty('height');
  };
  applyHeight();
  addEventListener('resize', applyHeight);
  function initResizer() {
    const grip = $('tpResizer');
    grip.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      grip.setPointerCapture(e.pointerId);
      grip.classList.add('dragging');
      document.body.classList.add('row-resizing');
      const bottom = panel.getBoundingClientRect().bottom;
      let h = null;
      const move = (ev) => {
        h = Math.round(Math.max(120, Math.min(bottom - ev.clientY, innerHeight - 46 - 160)));
        panel.style.height = h + 'px';
        ctx.drawings.changed();
      };
      const up = () => {
        grip.removeEventListener('pointermove', move);
        grip.classList.remove('dragging');
        document.body.classList.remove('row-resizing');
        if (h) store.set('paperH', h);
        requestAnimationFrame(() => ctx.drawings.changed());
      };
      grip.addEventListener('pointermove', move);
      grip.addEventListener('pointerup', up, { once: true });
      grip.addEventListener('pointercancel', up, { once: true });
    });
    grip.addEventListener('dblclick', () => {
      store.set('paperH', null);
      applyHeight();
      requestAnimationFrame(() => ctx.drawings.changed());
    });
  }

  // ================================================================ G/V-Box im Chart
  let showBox = store.get('paperBox', false);
  const box = document.createElement('div');
  box.className = 'pnl-box';
  box.hidden = true;
  area.appendChild(box);
  // Box frei verschiebbar: Position (links/oben im Chart) wird gespeichert; Doppelklick = zurück nach rechts oben
  let boxPos = store.get('paperBoxPos', null);
  /** Grundstellung: rechts oben, links neben der Preisachse. */
  const dockBox = () => {
    box.style.left = box.style.top = '';
    try { box.style.right = (view.chart.priceScale('right').width() + 8) + 'px'; } catch { /* Chart noch nicht bereit */ }
  };
  const placeBox = () => {
    if (!boxPos) return dockBox();
    const maxX = Math.max(0, area.clientWidth - box.offsetWidth), maxY = Math.max(0, area.clientHeight - box.offsetHeight);
    box.style.right = 'auto';
    box.style.left = Math.max(0, Math.min(boxPos.x, maxX)) + 'px';
    box.style.top = Math.max(0, Math.min(boxPos.y, maxY)) + 'px';
  };
  box.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    box.setPointerCapture(e.pointerId);
    box.classList.add('dragging');
    const a = area.getBoundingClientRect(), b = box.getBoundingClientRect();
    const dx = e.clientX - b.left, dy = e.clientY - b.top;
    const move = (ev) => {
      boxPos = { x: ev.clientX - a.left - dx, y: ev.clientY - a.top - dy };
      placeBox();
    };
    const up = () => {
      box.removeEventListener('pointermove', move);
      box.classList.remove('dragging');
      if (boxPos) store.set('paperBoxPos', boxPos);
    };
    box.addEventListener('pointermove', move);
    box.addEventListener('pointerup', up, { once: true });
    box.addEventListener('pointercancel', up, { once: true });
  });
  box.addEventListener('dblclick', (e) => {
    e.stopPropagation();
    boxPos = null;
    store.set('paperBoxPos', null);
    placeBox();
  });
  for (const ev of ['mousedown', 'wheel', 'click']) box.addEventListener(ev, (e) => e.stopPropagation());
  addEventListener('resize', () => showBox && placeBox());
  function setBox(on) {
    showBox = on;
    store.set('paperBox', on);
    renderBox();
  }
  function renderBox() {
    box.hidden = !showBox;
    if (!showBox) return;
    if (!boxPos) dockBox();
    const s = paper.stats(priceOf);
    const p = paper.position(ctx.symbol());
    const row = (label, val, cls = '') => `<div><span>${escapeHtml(label)}</span><b class="${cls}">${val}</b></div>`;
    let html = `<div class="pnl-title">${escapeHtml(t('Paper Trading'))} <small>${paper.mode === 'replay' ? 'Replay' : 'Live'}</small></div>`;
    if (p) {
      const cur = priceOf(p.symbol);
      const pnl = cur == null ? null : Paper.pnl(p, cur);
      const pct = pnl == null || !p.entry ? null : (pnl / Paper.margin(p)) * 100;
      html += `<div class="pnl-pos ${p.side > 0 ? 'up' : 'down'}">${p.side > 0 ? 'Long' : 'Short'} ${escapeHtml(String(p.qty))} @ ${fmtP(p.entry)}</div>`;
      html += row(t('G/V'), pnl == null ? '–' : fmtMoney(pnl) + (pct == null ? '' : ` (${pct >= 0 ? '+' : ''}${fmtNum(pct, 2)} %)`), sign(pnl));
      if (p.sl != null) (html += row('SL', fmtP(p.sl) + (cur != null ? ` (${fmtMoney(Paper.pnl(p, p.sl))})` : ''), 'down'));
      if (p.tp != null) html += row('TP', fmtP(p.tp) + (cur != null ? ` (${fmtMoney(Paper.pnl(p, p.tp))})` : ''), 'up');
    } else {
      html += `<div class="pnl-none">${escapeHtml(t('Keine Position in diesem Symbol'))}</div>`;
    }
    html += '<hr>' +
      row(t('Offener G/V'), fmtMoney(s.open), sign(s.open)) +
      row(t('Realisiert'), fmtMoney(s.realized), sign(s.realized)) +
      row(t('Equity'), fmtMoney(s.equity));
    box.innerHTML = html;
    if (boxPos) placeBox();
  }

  function setPanel(on) {
    if (!on) commitExit();
    panel.hidden = !on;
    store.set('paperOpen', on);
    $('tradeBtn').classList.toggle('active', on);
    if (on) {
      if (shellMobile !== mq.matches) renderPanelShell(); // noch nicht gebaut (null) oder Layout gewechselt
      renderTables();
    }
    drawLines();
    // Chart passt sich der neuen Höhe an
    requestAnimationFrame(() => ctx.drawings.changed());
  }
  $('tradeBtn').addEventListener('click', () => setPanel(panel.hidden));
  // Handy <-> Desktop: Panel im passenden Layout neu aufbauen
  mq.addEventListener('change', () => {
    if (panel.hidden) return;
    renderPanelShell();
    renderTables();
  });

  // ================================================================ Ereignisse
  let raf = 0;
  const soon = () => {
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      tick();
    });
  };
  paper.on('change', () => {
    if (panel.hidden) renderBox();
    else if (editingExit()) tablesStale = true;
    else renderTables();
    deskOrder.update();
    chartPos.refresh();
    drawLines();
  });
  replay.on('state', () => {
    renderBar();
    soon();
  });
  // Während des Replays ruht das Live-Konto: danach die verpassten Kurse nachprüfen
  let pausedAt = 0;
  replay.on('start', () => {
    pausedAt ||= Date.now();
    paper.setMode('replay');
  });
  replay.on('exit', () => {
    paper.setMode('live');
    const since = pausedAt;
    pausedAt = 0;
    if (since) catchUp(since);
  });
  replay.on('step', (b) => paper.onBar(ctx.symbol(), b));
  view.on('data', () => {
    order.symbolChanged();
    deskOrder.symbolChanged();
    drawLines();
    soon();
  });
  view.on('type', drawLines);
  view.on('tick', soon);
  view.on('barAdded', soon);

  // Tastatur: Umschalt+→ eine Kerze vor, Umschalt+← zurück, Umschalt+↓ abspielen/anhalten, Esc beendet die Wahl
  document.addEventListener('keydown', (e) => {
    if (e.target.closest?.('input, select, textarea')) return;
    if (e.key === 'Escape' && replay.selecting) {
      e.preventDefault();
      return replay.active ? replay.select(false) : replay.exit();
    }
    if (!replay.active || !e.shiftKey || e.ctrlKey || e.altKey || e.metaKey) return;
    if (e.key === 'ArrowRight') { e.preventDefault(); replay.pause(); replay.step(); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); replay.back(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); replay.toggle(); }
  });

  // ---- Verpasste Kurse nachprüfen (Hintergrund-Tab, Standby, Verbindungsabbruch, Replay)
  // Orders, Stop-Loss und Take-Profit werden mit den Live-Kursen geprüft – nur solange diese ankommen.
  // Fehlt eine Zeitspanne, werden die Kerzen dieser Zeit für alle Symbole mit Position oder Order nachgeprüft.
  const CATCH_TFS = [[1, '1'], [5, '5'], [15, '15'], [60, '60'], [240, '240']]; // [Minuten, Zeitrahmen]
  let catching = false, catchAgain = 0;
  let holding = false, holdTimer = 0; // Lücke erkannt, Nachprüfung steht noch aus
  let caught = { since: Infinity, at: 0 }; // letzte Nachprüfung: ab wann, gestartet wann
  const checked = new Map(); // Symbol -> bis hierhin (ms) sind die Kerzen lückenlos geprüft
  /** Positionen und Orders, die auf einen Kurs warten. */
  const waiting = () => [...paper.acc.positions.filter((p) => p.sl != null || p.tp != null || levOf(p) > 1), ...paper.acc.orders];
  const held = new Map(); // Symbol -> Live-Kurse, die während des Nachprüfens kamen (danach prüfen)
  /** Live-Kurs prüfen – oder, solange nachgeprüft wird, zurückhalten (Reihenfolge der Kurse bleibt richtig). */
  const check = (symbol, bar) => {
    if (!catching && !holding) return paper.onBar(symbol, bar);
    const h = held.get(symbol);
    held.set(symbol, h ? { ...bar, open: h.open, high: Math.max(h.high, bar.high), low: Math.min(h.low, bar.low) } : bar);
  };
  /**
   * Pause erkannt (Hintergrund, Standby, Neuverbindung): Live-Kurse ab sofort zurückhalten, bis die verpassten
   * Kerzen nachgeprüft sind. Sonst käme der erste Kurs nach der Pause zuerst an und löste Orders, Stop-Loss und
   * Take-Profit zum dann aktuellen Kurs aus – weit jenseits des eingestellten Preises.
   */
  function hold() {
    if (paper.mode !== 'live') return;
    holding = true;
    clearTimeout(holdTimer);
    holdTimer = setTimeout(release, 20_000); // Sicherheitsnetz, falls die Nachprüfung ausbleibt
  }
  /** Zurückgehaltene Live-Kurse prüfen (nach der Nachprüfung, sonst sofort). */
  function release() {
    clearTimeout(holdTimer);
    holding = false;
    if (catching) return; // läuft noch: gibt am Ende selbst frei
    if (paper.mode === 'live') for (const [sym, b] of held) paper.onBar(sym, b);
    held.clear();
    soon();
  }

  /**
   * Kurse seit `since` (ms) nachprüfen: 1-Minuten-Kerzen (bei langen Pausen gröbere). Je Symbol mindestens ab dort,
   * wo die letzte Nachprüfung aufhörte – beim ersten Mal ab dem Eröffnen der Position bzw. Order. So zählt auch,
   * was geschah, während die App geschlossen war oder ein Abruf fehlschlug.
   */
  async function catchUp(since) {
    if (paper.mode !== 'live') return release();
    // dieselbe Pause schon (oder gerade) nachgeprüft: mehrere Anlässe kommen kurz hintereinander
    if (since >= caught.since && Date.now() - caught.at < 5000) return release();
    if (catching) return void (catchAgain = catchAgain ? Math.min(catchAgain, since) : since);
    const syms = [...new Set(waiting().map((x) => x.symbol))];
    if (!syms.length) return release();
    catching = true;
    caught = { since, at: Date.now() };
    try {
      for (const sym of syms) {
        if (paper.mode !== 'live') break;
        const mine = waiting().filter((x) => x.symbol === sym);
        if (!mine.length) continue;
        const now = paper.now();
        // zwei Minuten Überlappung: die Kerze, die bei der letzten Prüfung noch lief, zählt noch einmal ganz
        const from = Math.max(Math.min(since, since + skew, checked.has(sym) ? checked.get(sym) - 120_000 : 0), Math.min(...mine.map(sinceOf)));
        const mins = Math.max(1, Math.ceil((now - from) / 60_000) + 1);
        const [tfMin, tf] = CATCH_TFS.find(([m]) => mins / m <= 3000) || CATCH_TFS.at(-1);
        const count = Math.min(5000, Math.ceil(mins / tfMin) + 2);
        // in der Handelszeit, in der gehandelt wurde (vor-/nachbörslich eröffnet: dort zählen auch diese Kurse)
        const ses = mine.map((x) => x.ses).find(Boolean);
        const url = `/api/candles?symbol=${encodeURIComponent(sym)}&tf=${tf}&count=${count}`;
        const get = (u) => fetch(u, { signal: AbortSignal.timeout(15_000) });
        let bars = null;
        try {
          const t0 = Date.now();
          let r = await get(url + (ses ? '&session=' + ses : ''));
          if (!r.ok && ses) r = await get(url);
          noteClock(r, t0);
          if (r.ok) bars = await r.json();
        } catch { /* nächstes Symbol; beim nächsten Mal wieder ab derselben Stelle */ }
        if (!Array.isArray(bars) || paper.mode !== 'live') continue;
        // Kerzen von vor dem Eröffnen (oder vor der letzten Änderung von SL/TP) lässt onBar aus
        for (const b of bars) if (b.time * 1000 >= from) paper.onBar(sym, b, true);
        checked.set(sym, now);
      }
    } finally {
      catching = false;
      if (catchAgain) {
        // noch eine (frühere) Pause: erst nachprüfen, die zurückgehaltenen Kurse danach
        const again = catchAgain;
        catchAgain = 0;
        catchUp(again);
      } else release();
    }
  }

  renderBar();
  setPanel(store.get('paperOpen', false));
  // Beim Start: Was ist passiert, während die App geschlossen war? Danach jede Minute zur Sicherheit noch einmal
  // mit den fertigen Kerzen (sie enthalten jeden Kurs, auch wenn eine Live-Meldung ausblieb).
  const recheck = () => { if (paper.mode === 'live' && waiting().length) catchUp(paper.now()); };
  recheck();
  setInterval(recheck, 60_000);
  // Uhr einmal vergleichen, bevor die erste Order aufgegeben wird
  { const t0 = Date.now(); fetch('/api/auth/me', { headers: { 'X-FV': '1' }, cache: 'no-store' }).then((r) => noteClock(r, t0)).catch(() => {}); }

  let seen = null; // laufende Kerze des Charts bei der letzten Prüfung: { key, time, high, low, at }
  return {
    /**
     * Live-Kurs eines Symbols: wartende Orders und SL/TP im Live-Konto prüfen. ext: Kurs vor-/nachbörslich – zählt
     * nur für Positionen und Orders, die in dieser Handelszeit aufgegeben wurden. Das Chart-Symbol prüft liveBar.
     */
    quote(symbol, price, ext = false) {
      if (paper.mode !== 'live' || price == null) return;
      if (symbol === ctx.symbol() && (!ext || (ctx.session?.() || 'regular') !== 'regular')) return;
      const hit = (x) => x.symbol === symbol && (!ext || x.ses);
      if (paper.acc.positions.some(hit) || paper.acc.orders.some(hit)) {
        check(symbol, { time: Math.floor(Date.now() / 1000), open: price, high: price, low: price, close: price });
      }
      soon();
    },
    /**
     * Live-Kerze des Chart-Symbols. Neben dem Schluss zählt auch ein neues Hoch oder Tief seit der letzten Meldung:
     * Dochte, die zwischen zwei Meldungen entstanden sind, lösen Take-Profit und Stop-Loss ebenfalls aus.
     */
    liveBar(b) {
      if (paper.mode !== 'live' || !b) return;
      const sym = ctx.symbol(), key = [sym, view.tf, ctx.session?.()].join('|');
      let high = b.close, low = b.close;
      // Order oder SL/TP erst nach der letzten Meldung aufgegeben: das neue Hoch/Tief kann älter sein
      const old = seen?.key === key && !waiting().some((x) => x.symbol === sym && sinceOf(x) > seen.at) ? seen : null;
      const grow = (x) => {
        if (x.high > old.high) high = Math.max(high, x.high);
        if (x.low < old.low) low = Math.min(low, x.low);
      };
      if (old && b.time === old.time) grow(b);
      else if (old && b.time > old.time) {
        const prev = view.bars.at(-2);
        if (prev?.time === old.time) grow(prev); // Rest der vorigen Kerze
        high = Math.max(high, b.high);
        low = Math.min(low, b.low);
      }
      seen = { key, time: b.time, high: b.high, low: b.low, at: paper.now() };
      check(sym, { time: b.time, open: b.close, high, low, close: b.close });
    },
    /** Nach einer Pause verpasste Kurse nachprüfen (since: letzte Live-Daten davor, ms). */
    catchUp,
    /** Pause erkannt: Live-Kurse bis zur Nachprüfung zurückhalten. */
    hold,
    drawLines,
    /** Übersicht des Paper-Tradings zeigen. */
    open: () => setPanel(true),
    /** Handy/iPad: Die Übersicht liegt über allem – schließen, wenn etwas anderes gezeigt werden soll. */
    giveWay() { if (mq.matches && !panel.hidden) setPanel(false); },
  };
}
