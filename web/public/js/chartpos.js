// Desktop: offene Paper-Position im Chart (wie TradingView).
// An der Einstiegslinie „✕ (schließen) | ⇅ (umkehren) | −1 | −0,56 USD“, darüber/darunter die Griffe
// „SL“ und „TP“. SL/TP lassen sich ziehen (ausgeschaltet: ziehen setzt sie), ✕ im Griff entfernt sie.
import { escapeHtml as esc } from './util.js';
import { t, locale } from './i18n.js';
import { Paper, levOf, liqPrice } from './paper.js';
import { usd } from './fx.js';

/**
 * o: { ctx, paper, view, last() {price,time} }
 * Rückgabe: { refresh() } – nach Änderungen an Konto/Symbol aufrufen.
 */
export function initChartPosition({ ctx, paper, view, last }) {
  const area = view.el.closest('.chart-area');
  const box = document.createElement('div');
  box.className = 'oc op';
  box.hidden = true;
  box.innerHTML = `
    <div class="oc-row oc-entry">
      <button type="button" class="op-close" data-op="close" title="${esc(t('Position schließen'))}">✕</button>
      <button type="button" class="op-rev" data-op="reverse" title="${esc(t('Position umkehren'))}"><svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 20V4L4 8M16 4v16l4-4"/></svg></button>
      <div class="op-tag"><b data-op="qty"></b><span data-op="pnl"></span></div>
    </div>
    <div class="oc-row oc-ex" data-k="tp"><div class="oc-tag" data-drag="tp" title="${esc(t('Ziehen: Take-Profit setzen'))}"><i class="oc-grip"></i><span>TP</span><em data-op="tpv"></em><button type="button" data-op="tpoff" title="${esc(t('Entfernen'))}">✕</button></div></div>
    <div class="oc-row oc-ex" data-k="sl"><div class="oc-tag" data-drag="sl" title="${esc(t('Ziehen: Stop-Loss setzen'))}"><i class="oc-grip"></i><span>SL</span><em data-op="slv"></em><button type="button" data-op="sloff" title="${esc(t('Entfernen'))}">✕</button></div></div>`;
  area.append(box);
  const rows = { entry: box.querySelector('.oc-entry'), tp: box.querySelector('[data-k="tp"]'), sl: box.querySelector('[data-k="sl"]') };

  let lines = {}, lineSeries = null, raf = 0;
  let drag = null; // { k, v } – Wert während des Ziehens (erst beim Loslassen ins Konto)

  const pos = () => paper.position(ctx.symbol());
  const tick = () => {
    const q = ctx.quoteData?.(ctx.symbol()) || {};
    return q.pricescale > 0 ? (q.minmov || 1) / q.pricescale : 10 ** -(view.precision ?? 2);
  };
  const digits = () => Math.max(0, Math.min(8, Math.round(-Math.log10(tick()) + 0.4)));
  const round = (v) => +(Math.round(v / tick()) * tick()).toFixed(digits());
  const cur = () => {
    const q = ctx.quoteData?.(ctx.symbol()) || {};
    return q.currency_code ? ' ' + q.currency_code : '';
  };
  const money = (v, plus = true) => usd(v, plus); // Konto in US-Dollar (Paper.pnl rechnet um)
  const val = (p, k) => (drag?.k === k ? drag.v : p[k]);

  function clearLines() {
    for (const l of Object.values(lines)) { try { lineSeries.removePriceLine(l); } catch { /* Serie neu */ } }
    lines = {};
  }
  function line(k, price, color, style, width = 1) {
    if (price == null || !Number.isFinite(price)) {
      if (lines[k]) { try { lineSeries.removePriceLine(lines[k]); } catch { /* */ } delete lines[k]; }
      return;
    }
    if (!lines[k]) lines[k] = lineSeries.createPriceLine({ price, color, lineWidth: width, lineStyle: style, axisLabelVisible: true, title: '' });
    else if (lines[k].options().price !== price || lines[k].options().color !== color) lines[k].applyOptions({ price, color });
  }

  /** Lage und Texte (jedes Bild, solange eine Position offen ist: Chart kann scrollen/zoomen, Kurs läuft). */
  function frame() {
    raf = 0;
    const p = pos();
    if (!p || !view.series) return hide();
    box.hidden = false;
    if (lineSeries !== view.series) { clearLines(); lineSeries = view.series; }
    const long = p.side > 0;
    box.classList.toggle('sell', !long);
    const sl = val(p, 'sl'), tp = val(p, 'tp');
    line('entry', p.entry, long ? '#2962ff' : '#f23645', 0, 1);
    line('tp', tp, '#089981', 2);
    line('sl', sl, '#f23645', 2);
    // Hebel: Liquidationspreis als orange gepunktete Linie
    line('liq', levOf(p) > 1 ? liqPrice(p) : null, '#ff9800', 1);

    // Texte
    const price = last()?.price;
    const pnl = price == null ? null : Paper.pnl(p, price);
    const set = (sel, v) => { const n = box.querySelector(sel); if (n.textContent !== v) n.textContent = v; };
    set('[data-op="qty"]', (long ? '' : '−') + p.qty.toLocaleString(locale, { maximumFractionDigits: 4 }));
    set('[data-op="pnl"]', money(pnl));
    const pe = box.querySelector('[data-op="pnl"]');
    pe.classList.toggle('up', pnl > 0);
    pe.classList.toggle('down', pnl < 0);
    for (const [k, v] of [['tp', tp], ['sl', sl]]) {
      rows[k].classList.toggle('on', v != null);
      set(`[data-op="${k}v"]`, v == null ? '' : money(Paper.pnl(p, v)));
    }

    // Lage
    let axis = 60;
    try { axis = view.chart.priceScale('right').width(); } catch { /* */ }
    const h = view.mainPaneRect().h;
    const yOf = (v) => (v == null ? null : view.series.priceToCoordinate(v));
    const right = axis + 10 + 'px';
    const put = (row, y) => {
      const vis = y != null && y > -12 && y < h + 12;
      row.style.visibility = vis ? '' : 'hidden';
      if (vis) row.style.transform = `translateY(${Math.round(y) - 11}px)`;
    };
    const ye = yOf(p.entry);
    rows.entry.style.right = right;
    put(rows.entry, ye);
    for (const [k, v] of [['tp', tp], ['sl', sl]]) {
      rows[k].style.right = right;
      const up = (k === 'tp') === long; // Long: TP oben, SL unten
      put(rows[k], v != null ? yOf(v) : ye == null ? null : ye + (up ? -26 : 26));
    }
  }
  function hide() {
    if (!box.hidden || Object.keys(lines).length) {
      box.hidden = true;
      box.classList.remove('sel');
      clearLines();
    }
  }
  const refresh = () => { if (!raf) frame(); };
  // Neu setzen nur, wenn sich etwas ändert: der Chart zeichnet neu (Kurs, Schwenken, Zoomen, Größe) oder
  // ein Griff wird gezogen. Früher lief dafür eine Schleife mit 60 Bildern pro Sekunde, solange eine
  // Position offen war (kostete auf dem Handy dauernd Akku und Rechenzeit).
  const kick = () => { if (!raf) raf = requestAnimationFrame(frame); };
  view.chart.panes()[0].attachPrimitive({ updateAllViews: kick, paneViews: () => [] });

  // ---------------------------------------------------------- Ziehen (SL/TP)
  // Knöpfe (✕, ⇅, leere SL/TP-Griffe) erst nach Antippen eines Schilds; Klick daneben blendet sie aus
  const select = (on) => box.classList.toggle('sel', on);
  document.addEventListener('pointerdown', (e) => { if (!box.contains(e.target)) select(false); }, true);
  addEventListener('keydown', (e) => { if (e.key === 'Escape') select(false); });
  box.addEventListener('pointerdown', (e) => {
    if (e.target.closest('.op-tag, .oc-tag')) select(true);
    const g = e.target.closest('[data-drag]');
    if (!g || e.button !== 0 || e.target.closest('button')) return;
    const p = pos();
    if (!p) return;
    e.preventDefault();
    e.stopPropagation();
    g.setPointerCapture(e.pointerId);
    // off: Abstand des Fingers zur Mitte des Schilds – sonst spränge der Preis beim Anfassen
    const off = e.clientY - (g.closest('.oc-row').getBoundingClientRect().top + 11);
    drag = { k: g.dataset.drag, v: p[g.dataset.drag], y0: e.clientY, off, moved: false };
  });
  box.addEventListener('pointermove', (e) => {
    if (!drag) return;
    // erst ab ein paar Pixeln ist es Ziehen: bloßes Antippen darf den Preis nicht verstellen
    if (!drag.moved && Math.abs(e.clientY - drag.y0) < (e.pointerType === 'mouse' ? 4 : 8)) return;
    drag.moved = true;
    box.classList.add('dragging');
    const p = pos();
    const y = e.clientY - drag.off - view.el.getBoundingClientRect().top;
    const raw = view.series?.coordinateToPrice(y);
    if (!p || raw == null || raw <= 0) return;
    // TP auf der Gewinn-, SL auf der Verlustseite des aktuellen Kurses halten (sonst würde sofort ausgelöst)
    const ref = last()?.price ?? p.entry;
    const dir = (drag.k === 'tp' ? 1 : -1) * p.side;
    let v = round(raw);
    if ((v - ref) * dir < tick()) v = round(ref + dir * tick());
    drag.v = v;
    kick();
  });
  const end = (e) => {
    if (!drag) return;
    const { k, v, moved } = drag;
    drag = null;
    box.classList.remove('dragging');
    const p = pos();
    // nur angetippt oder vom System abgebrochen (Anruf, Wischgeste …): nichts ändern
    if (p && v != null && moved && e.type === 'pointerup') paper.setExits(p.symbol, k === 'sl' ? v : p.sl, k === 'tp' ? v : p.tp);
    kick();
  };
  box.addEventListener('pointerup', end);
  box.addEventListener('pointercancel', end);

  box.addEventListener('click', (e) => {
    const b = e.target.closest('[data-op]');
    if (!b || b.tagName !== 'BUTTON') return;
    const p = pos();
    if (!p) return;
    const a = b.dataset.op;
    if (a === 'close') paper.close(p.symbol, last());
    else if (a === 'reverse') {
      // Gegenrichtung mit doppelter Menge: schließt und eröffnet gleich groß andersherum
      try { paper.place({ symbol: p.symbol, side: -p.side, qty: p.qty * 2, type: 'market' }, last()); } catch (err) { ctx.message?.(t(err.message)); }
    } else if (a === 'tpoff') paper.setExits(p.symbol, p.sl, null);
    else if (a === 'sloff') paper.setExits(p.symbol, null, p.tp);
  });
  for (const ev of ['mousedown', 'wheel', 'dblclick']) box.addEventListener(ev, (e) => e.stopPropagation());

  return { refresh };
}
