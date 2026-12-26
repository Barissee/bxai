// Kursblatt (Handy): Antippen eines Symbols in der Watchlist öffnet ein Blatt von unten mit Name, Börse,
// Handelsphase, großem Kurs, Änderung heute und im gewählten Zeitraum, Kurs vor-/nachbörslich, einem kleinen
// Chart (1T … Alle) und „Traden“. Den Chart antippen und ziehen zeigt den Kurs an dieser Stelle.
// Darunter Reiter „Übersicht“ (neueste Meldung, Schlüsseldaten, Erträge, Dividenden) und „Nachrichten“.
// Beim Hochscrollen zeigt der Kopf statt des Namens den Kurs. Der gewählte Zeitraum wird im Konto gespeichert.
import * as BX from './bxchart/index.js';
import { store, fmtNum, priceDigits, escapeHtml as esc, css, shareSymbol, haptic } from './util.js';
import { logoHtml } from './watchlist.js';
import { t, locale, lang } from './i18n.js';
import { renderOverview, renderNews, loadInfo } from './quoteinfo.js';

const RANGES = [
  // id, Beschriftung, Zeiteinheit, Anzahl Kerzen, Text zur Änderung, Auswahl der Kerzen
  { id: '1D', label: '1T', tf: '5', count: 400, text: null, pick: (b) => lastDays(b, 1) },
  { id: '5D', label: '5T', tf: '30', count: 400, text: 'letzte 5 Tage', pick: (b) => lastDays(b, 5) },
  { id: '1M', label: '1M', tf: '240', count: 400, text: 'letzter Monat', pick: (b) => since(b, monthsAgo(1)) },
  { id: '3M', label: '3M', tf: 'D', count: 400, text: 'letzte 3 Monate', pick: (b) => since(b, monthsAgo(3)) },
  { id: 'YTD', label: 'YTD', tf: 'D', count: 400, text: 'seit Jahresbeginn', pick: (b) => since(b, Date.UTC(new Date().getUTCFullYear(), 0, 1) / 1000) },
  { id: '1Y', label: '1J', tf: 'D', count: 400, text: 'letztes Jahr', pick: (b) => since(b, monthsAgo(12)) },
  { id: '5Y', label: '5J', tf: 'W', count: 400, text: 'letzte 5 Jahre', pick: (b) => since(b, monthsAgo(60)) },
  { id: 'ALL', label: 'Alle', tf: 'M', count: 2000, text: 'gesamt', pick: (b) => b },
];
const monthsAgo = (n) => {
  const d = new Date();
  d.setUTCMonth(d.getUTCMonth() - n);
  return d.getTime() / 1000;
};
const since = (bars, sec) => bars.filter((b) => b.time >= sec);
/** Kerzen der letzten n Handelstage (nach Kalendertag in UTC). */
function lastDays(bars, n) {
  const days = [];
  for (let i = bars.length - 1; i >= 0; i--) {
    const d = Math.floor(bars[i].time / 86400);
    if (days.at(-1) !== d) {
      if (days.length === n) return bars.slice(i + 1);
      days.push(d);
    }
  }
  return bars;
}

const SESS = {
  market: { cls: 'open', label: 'Markt geöffnet' },
  pre_market: { cls: 'pre', label: 'Vorbörslich' },
  post_market: { cls: 'post', label: 'Nachbörslich' },
  out_of_session: { cls: 'closed', label: 'Markt geschlossen' },
  holiday: { cls: 'closed', label: 'Feiertag' },
};
const SUN = '<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><path d="M6.5 17a5.5 5.5 0 0111 0z"/><path d="M2.5 17h19M12 4.5v3M4.6 8.6l2.1 2.1M19.4 8.6l-2.1 2.1M1.8 13.5h2.8M19.4 13.5h2.8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" fill="none"/></svg>';
const SHARE = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 15V3.5M8 7.5l4-4 4 4"/><path d="M8.5 10.5H6.5a1.5 1.5 0 00-1.5 1.5v7.5A1.5 1.5 0 006.5 21h11a1.5 1.5 0 001.5-1.5V12a1.5 1.5 0 00-1.5-1.5h-2"/></svg>';
const EXPAND = '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9V5.5A1.5 1.5 0 015.5 4H9M15 4h3.5A1.5 1.5 0 0120 5.5V9M20 15v3.5a1.5 1.5 0 01-1.5 1.5H15M9 20H5.5A1.5 1.5 0 014 18.5V15"/></svg>';

/**
 * @param o.wl         Watchlist (Kurse in wl.quotes)
 * @param o.grip       Ziehgriff für Blätter (aus mobile.js)
 * @param o.openChart  (symbol) => Symbol im großen Chart öffnen
 * @param o.openTrade  (symbol) => Symbol laden und Paper Trading öffnen
 */
export function initQuoteSheet({ wl, grip, openChart, openTrade }) {
  const sheet = document.createElement('section');
  sheet.className = 'm-qsheet';
  sheet.hidden = true;
  sheet.innerHTML = `
    <div class="m-qhead">
      <span class="m-qlogo"></span>
      <div class="m-qname"><b></b><span class="m-qsub"></span></div>
      ${navigator.share ? `<button type="button" class="m-qx m-qshare" data-q="share" title="${esc(t('Teilen'))}">${SHARE}</button>` : ''}
      <button type="button" class="m-qx" data-q="close" title="${esc(t('Schließen'))}">✕</button>
    </div>
    <div class="m-qscroll">
      <div class="m-qprice"><b></b><small></small></div>
      <div class="m-qchg"></div>
      <div class="m-qrange"></div>
      <div class="m-qext" hidden></div>
      <div class="m-qchart"><p class="m-qmsg"></p></div>
      <div class="m-qranges">${RANGES.map((r) => `<button type="button" data-range="${r.id}">${esc(t(r.label))}</button>`).join('')}
        <button type="button" class="m-qexp" data-q="chart" title="${esc(t('Im Chart öffnen'))}">${EXPAND}</button></div>
      <div class="m-qbtns">
        <button type="button" class="m-qbtn" data-q="chart">${esc(t('Chart öffnen'))}</button>
        <button type="button" class="m-qbtn m-qmain" data-q="trade">${esc(t('Traden'))}</button>
      </div>
      <div class="m-qtabs" role="tablist">
        <button type="button" data-qtab="over" class="active">${esc(t('Übersicht'))}</button>
        <button type="button" data-qtab="news">${esc(t('Nachrichten'))}</button>
      </div>
      <div class="m-qpane" data-pane="over"></div>
      <div class="m-qpane" data-pane="news" hidden></div>
    </div>`;
  document.body.append(sheet);
  grip(sheet, () => close());
  const $q = (sel) => sheet.querySelector(sel);
  const chartEl = $q('.m-qchart'), msg = $q('.m-qmsg'), scroller = $q('.m-qscroll');
  const paneOver = $q('[data-pane="over"]'), paneNews = $q('[data-pane="news"]');
  let tab = 'over', info = null, infoId = 0, compact = false;

  // Kopf: großer Kurs aus dem Bild gescrollt -> Kurs und Änderung statt des Namens zeigen
  new IntersectionObserver(([e]) => {
    const c = !e.isIntersecting && sheet.hidden === false;
    if (c !== compact) { compact = c; renderHead(); }
  }, { root: scroller, threshold: 0 }).observe($q('.m-qprice'));

  // Wie bei Apple Karten: im halben Blatt nach oben scrollen macht erst das Blatt groß
  scroller.addEventListener('scroll', () => {
    if (scroller.scrollTop > 12 && !sheet.classList.contains('m-full') && !sheet.classList.contains('m-drag')) sheet.classList.add('m-full');
  }, { passive: true });

  /** Zum großen Chart: mit View Transition (Logo wandert in die Symbolzeile), wo es das gibt. */
  function goChart() {
    const s = sym;
    const from = $q('.m-qlogo');
    if (!document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) { close(); return openChart(s); }
    let to = null;
    from.style.viewTransitionName = 'bx-sym';
    const vt = document.startViewTransition(() => {
      from.style.viewTransitionName = '';
      sheet.style.transition = 'none'; // ohne eigenes Hinausgleiten, das übernimmt der Übergang
      close();
      openChart(s);
      to = document.querySelector('.sh-logo'); // Logo im Kopf des Charts (symhead.js)
      if (to) to.style.viewTransitionName = 'bx-sym';
    });
    vt.finished.finally(() => {
      if (to) to.style.viewTransitionName = '';
      sheet.style.transition = '';
    });
  }

  async function loadDetails() {
    const id = ++infoId;
    info = null;
    paneOver.innerHTML = `<p class="m-qnote">${esc(t('Lade …'))}</p>`;
    paneNews.innerHTML = '';
    info = await loadInfo(sym, lang);
    if (id !== infoId) return;
    renderPanes();
  }
  function renderPanes() {
    if (!info) return;
    paneOver.innerHTML = renderOverview(sym, info, wl.quotes[sym] || {});
    paneNews.innerHTML = renderNews(sym, info);
  }

  let sym = null, range = store.get('qsRange', '1M');
  if (!RANGES.some((r) => r.id === range)) range = '1M';
  let bars = [], hover = null, loadId = 0, timer = 0;

  // ---- kleiner Chart (nur ansehen: kein Scrollen/Zoomen; Finger zeigt den Kurs an der Stelle)
  let chart = null, series = null;
  function ensureChart() {
    if (chart) return;
    chart = BX.createChart(chartEl, {
      autoSize: true,
      layout: { background: { type: 'solid', color: 'rgba(0,0,0,0)' }, textColor: css('--muted'), fontSize: 12 },
      grid: { vertLines: { visible: false }, horzLines: { visible: false } },
      rightPriceScale: { borderVisible: false, scaleMargins: { top: 0.08, bottom: 0.06 } },
      timeScale: { borderVisible: false, fixLeftEdge: true, fixRightEdge: true, lockVisibleTimeRangeOnResize: true },
      handleScroll: false, handleScale: false,
      crosshair: { mode: BX.CrosshairMode.Magnet, horzLine: { visible: false, labelVisible: false }, vertLine: { labelBackgroundColor: css('--muted') } },
      localization: { locale },
    });
    series = chart.addSeries(BX.CandlestickSeries, {
      upColor: css('--up'), downColor: css('--down'), borderVisible: false, wickUpColor: css('--up'), wickDownColor: css('--down'),
      lastValueVisible: false, priceLineVisible: true, priceLineStyle: BX.LineStyle.Dashed, priceLineWidth: 1,
    });
    chart.subscribeCrosshairMove((p) => {
      const b = p?.time != null ? bars.find((x) => x.time === p.time) : null;
      hover = b || null;
      renderHead();
    });
  }

  async function loadRange() {
    const r = RANGES.find((x) => x.id === range);
    for (const b of sheet.querySelectorAll('[data-range]')) b.classList.toggle('active', b.dataset.range === range);
    const id = ++loadId;
    msg.textContent = t('Lade …');
    msg.hidden = false;
    try {
      const res = await fetch(`/api/candles?symbol=${encodeURIComponent(sym)}&tf=${encodeURIComponent(r.tf)}&count=${r.count}`);
      const data = await res.json();
      if (id !== loadId) return;
      if (!res.ok) throw new Error(data.error || res.statusText);
      bars = r.pick(data);
      if (!bars.length) bars = data.slice(-60);
      ensureChart();
      const d = priceDigits(bars.at(-1)?.close);
      series.applyOptions({ priceFormat: { type: 'price', precision: d, minMove: 10 ** -d } });
      chart.applyOptions({ timeScale: { timeVisible: /^\d+$/.test(r.tf), secondsVisible: false } });
      series.setData(bars);
      chart.timeScale().fitContent();
      msg.hidden = true;
    } catch (e) {
      if (id !== loadId) return;
      bars = [];
      series?.setData([]);
      msg.textContent = t('Keine Daten') + (e.message ? ` (${t(e.message)})` : '');
    }
    renderHead();
  }

  // ---- Kopf: Name, Kurs, Änderungen (läuft live mit den Kursen der Watchlist)
  const signed = (v, d) => (v > 0 ? '+' : '') + fmtNum(v, d);
  const cls = (v) => (v == null ? '' : v >= 0 ? 'up' : 'down');
  function renderHead() {
    if (!sym) return;
    const q = wl.quotes[sym] || {};
    const short = sym.split(':').pop(), ex = sym.includes(':') ? sym.split(':')[0] : q.exchange || ''; // Börse aus dem Kürzel (der Kurs kommt teils von einer anderen)
    const logo = $q('.m-qlogo');
    const key = sym + '|' + (q.logoid || '') + (q['base-currency-logoid'] || '');
    if (logo.dataset.key !== key) {
      logo.dataset.key = key;
      logo.innerHTML = logoHtml(sym, 40, q);
    }
    const nameEl = $q('.m-qname b');
    if (compact) {
      const p = q.lp, cv = q.chp;
      nameEl.innerHTML = `${esc(p == null ? '–' : fmtNum(p, priceDigits(p)))}`
        + (cv == null ? '' : ` <span class="${cls(cv)}">${esc(signed(cv, 2))}%</span>`);
    } else nameEl.textContent = q.description || short;
    nameEl.classList.toggle('m-qcompact', compact);
    const s = SESS[q.current_session];
    const delayed = typeof q.update_mode === 'string' && q.update_mode.startsWith('delayed');
    $q('.m-qsub').innerHTML = `${esc(short)} · ${esc(ex)}`
      + (s ? ` <span class="m-qsess ${s.cls}" title="${esc(t(s.label))}"><i></i>${esc(t(s.label))}</span>` : '')
      + (delayed ? ` <span class="m-qdl" title="${esc(t('verzögerte Kurse'))}">D</span>` : '');

    // großer Kurs: aktueller Kurs – oder beim Ziehen im Chart der Schluss der Kerze unter dem Finger
    const last = bars.at(-1), first = bars[0];
    const price = hover ? hover.close : q.lp ?? last?.close;
    const d = priceDigits(price);
    $q('.m-qprice b').textContent = price == null ? '–' : fmtNum(price, d);
    $q('.m-qprice small').textContent = q.currency_code || '';

    const chg = $q('.m-qchg'), rng = $q('.m-qrange');
    const r = RANGES.find((x) => x.id === range);
    if (hover) {
      // Änderung vom Beginn des Zeitraums bis zur Kerze unter dem Finger, dazu Datum/Uhrzeit
      const base = first?.open;
      const v = base ? hover.close - base : null;
      chg.className = 'm-qchg ' + cls(v);
      chg.innerHTML = v == null ? '' : `${esc(signed(v, d))} ${esc(signed((v / base) * 100, 2))}%`;
      const intra = /^\d+$/.test(r.tf);
      rng.className = 'm-qrange muted';
      rng.textContent = new Date(hover.time * 1000).toLocaleString(locale, intra ? { dateStyle: 'medium', timeStyle: 'short' } : { dateStyle: 'medium', timeZone: 'UTC' });
    } else {
      chg.className = 'm-qchg ' + cls(q.ch);
      // außerhalb der Börsenzeit ist die Änderung die des letzten Handelstags
      const closed = q.current_session && q.current_session !== 'market';
      chg.innerHTML = q.ch == null ? '' : `${esc(signed(q.ch, d))} ${esc(signed(q.chp, 2))}% <span>${esc(t(closed ? 'bei Börsenschluss' : 'heute'))}</span>`;
      // Zeitraum: vom Eröffnungskurs der ersten Kerze bis jetzt
      const now = q.lp ?? last?.close;
      if (r.text && first && now != null) {
        const v = now - first.open;
        rng.className = 'm-qrange ' + cls(v);
        rng.innerHTML = `${esc(signed(v, d))} ${esc(signed((v / first.open) * 100, 2))}% <span>${esc(t(r.text))}</span>`;
      } else {
        rng.className = 'm-qrange';
        rng.textContent = '';
      }
    }

    // vor-/nachbörslich
    const ext = $q('.m-qext');
    const pre = q.current_session === 'pre_market', post = q.current_session === 'post_market';
    if ((pre || post) && q.rtc != null) {
      ext.className = 'm-qext ' + (pre ? 'pre' : 'post');
      ext.innerHTML = `${SUN}<span>${esc(fmtNum(q.rtc, priceDigits(q.rtc)))}</span>`
        + (q.rch == null ? '' : `<span class="${cls(q.rch)}">${esc(signed(q.rch, d))} ${esc(signed(q.rchp, 2))}%</span>`)
        + `<em>${esc(t(pre ? 'Vorbörslich' : 'Nachbörslich'))}</em>`;
      ext.hidden = false;
    } else ext.hidden = true;

    // letzte Kerze im kleinen Chart mit dem Live-Kurs nachziehen
    if (series && last && q.lp != null && !hover && last.close !== q.lp && (q.current_session === 'market' || !q.current_session)) {
      last.close = q.lp;
      last.high = Math.max(last.high, q.lp);
      last.low = Math.min(last.low, q.lp);
      series.update(last);
    }
  }

  function open(s) {
    const changed = s !== sym;
    sym = s;
    hover = null;
    sheet.hidden = false;
    sheet.classList.remove('m-full');
    if (changed) {
      bars = [];
      series?.setData([]);
      setTab('over');
      scroller.scrollTop = 0;
      compact = false;
    }
    renderHead();
    loadRange();
    if (changed || !info) loadDetails();
    clearInterval(timer);
    timer = setInterval(renderHead, 1000); // Kurse kommen über die Watchlist herein
  }
  function close() {
    sheet.hidden = true;
    clearInterval(timer);
    loadId++;
  }
  function setTab(id) {
    tab = id;
    for (const b of sheet.querySelectorAll('[data-qtab]')) b.classList.toggle('active', b.dataset.qtab === id);
    paneOver.hidden = id !== 'over';
    paneNews.hidden = id !== 'news';
  }

  sheet.addEventListener('click', (e) => {
    const r = e.target.closest('[data-range]');
    if (r) {
      range = r.dataset.range;
      store.set('qsRange', range);
      haptic();
      hover = null;
      return loadRange();
    }
    const tb = e.target.closest('[data-qtab]');
    if (tb) {
      setTab(tb.dataset.qtab);
      // Reiter oben halten (wie beim Wechsel in Börsen-Apps)
      const top = $q('.m-qtabs').offsetTop;
      if (scroller.scrollTop > top) scroller.scrollTop = top;
      return;
    }
    const per = e.target.closest('[data-eps]');
    if (per) {
      store.set('qsEps', per.dataset.eps);
      return renderPanes();
    }
    if (e.target.closest('[data-qgo="news"]')) {
      setTab('news');
      scroller.scrollTop = $q('.m-qtabs').offsetTop;
      return;
    }
    const a = e.target.closest('[data-q]')?.dataset.q;
    if (a === 'close') close();
    else if (a === 'chart') goChart();
    else if (a === 'share') shareSymbol(sym, wl.quotes[sym]);
    else if (a === 'trade') { close(); openTrade(sym); }
  });
  // Finger vom Chart genommen: wieder den aktuellen Kurs zeigen
  chartEl.addEventListener('touchend', () => { hover = null; chart?.clearCrosshairPosition(); renderHead(); });
  chartEl.addEventListener('pointerleave', () => { hover = null; renderHead(); });

  return { open, close, get open_() { return !sheet.hidden; } };
}
