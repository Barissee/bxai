// Research zu einem Symbol: Übersicht, Saisonalität, Earnings, Dividenden, Finanzen, News.
import { $, fmtNum, escapeHtml, debounce } from './util.js';
import { t, lang, locale } from './i18n.js';
import { api, pct, price, big, logo, rating, short, nameDe } from './hub.js';

const MONTHS = () => Array.from({ length: 12 }, (_, m) => new Date(Date.UTC(2001, m, 15)).toLocaleString(locale, { month: 'short', timeZone: 'UTC' }));
const dateTxt = (s) => (s ? new Date(s * 1000).toLocaleDateString(locale, { day: '2-digit', month: '2-digit', year: 'numeric' }) : '–');
const n2 = (v, d = 2) => (v == null || !Number.isFinite(v) ? '–' : fmtNum(v, d));
const pctPlain = (v, d = 2) => (v == null || !Number.isFinite(v) ? '–' : fmtNum(v, d) + ' %');
function ago(s) {
  const m = Math.round((Date.now() / 1000 - s) / 60);
  if (m < 60) return t('vor {n} Min.', { n: Math.max(1, m) });
  if (m < 1440) return t('vor {n} Std.', { n: Math.round(m / 60) });
  return dateTxt(s);
}
const SECTIONS = [['overview', 'Übersicht'], ['seasonals', 'Saisonalität'], ['earnings', 'Earnings'], ['dividends', 'Dividenden'], ['financials', 'Finanzen'], ['news', 'News']];

/**
 * Balkendiagramm in ein Canvas: series [{ label, color, values[] }], labels[] (x-Achse). Negative Werte nach unten.
 */
function barChart(canvas, labels, series, fmt = (v) => fmtBig(v)) {
  const dpr = window.devicePixelRatio || 1;
  const W = canvas.clientWidth, H = canvas.clientHeight;
  canvas.width = W * dpr;
  canvas.height = H * dpr;
  const c = canvas.getContext('2d');
  c.scale(dpr, dpr);
  const css = getComputedStyle(document.documentElement);
  const text = css.getPropertyValue('--muted').trim() || '#888', grid = css.getPropertyValue('--border').trim() || '#333';
  const all = series.flatMap((s) => s.values).filter((v) => v != null && Number.isFinite(v));
  if (!all.length) return;
  const max = Math.max(0, ...all), min = Math.min(0, ...all);
  const L = 56, R = 8, T = 8, B = 20;
  const y = (v) => T + ((max - v) / (max - min || 1)) * (H - T - B);
  c.font = '11px -apple-system, Segoe UI, sans-serif';
  c.fillStyle = text;
  c.strokeStyle = grid;
  c.textAlign = 'right';
  c.textBaseline = 'middle';
  for (let i = 0; i <= 4; i++) {
    const v = min + ((max - min) * i) / 4;
    c.beginPath();
    c.moveTo(L, y(v));
    c.lineTo(W - R, y(v));
    c.stroke();
    c.fillText(fmt(v), L - 4, y(v));
  }
  const n = labels.length, gw = (W - L - R) / n, bw = Math.max(2, (gw * 0.7) / series.length);
  c.textAlign = 'center';
  c.textBaseline = 'top';
  labels.forEach((lab, i) => {
    series.forEach((s, j) => {
      const v = s.values[i];
      if (v == null || !Number.isFinite(v)) return;
      c.fillStyle = typeof s.color === 'function' ? s.color(v) : s.color;
      const x = L + gw * i + (gw - bw * series.length) / 2 + bw * j;
      c.fillRect(x, Math.min(y(v), y(0)), bw - 1, Math.max(1, Math.abs(y(v) - y(0))));
    });
    c.fillStyle = text;
    if (n <= 14 || i % Math.ceil(n / 14) === 0) c.fillText(lab, L + gw * i + gw / 2, H - B + 4);
  });
}
const fmtBig = (v) => big(v);

/** Saisonalität: kumulierte Monatsrenditen je Jahr als Linien (aktuelles Jahr hervorgehoben). */
function seasonChart(canvas, years, show) {
  const dpr = window.devicePixelRatio || 1;
  const W = canvas.clientWidth, H = canvas.clientHeight;
  canvas.width = W * dpr;
  canvas.height = H * dpr;
  const c = canvas.getContext('2d');
  c.scale(dpr, dpr);
  const css = getComputedStyle(document.documentElement);
  const text = css.getPropertyValue('--muted').trim() || '#888', grid = css.getPropertyValue('--border').trim() || '#333';
  const lines = show.map((y) => {
    let acc = 0;
    const pts = [0];
    for (const r of years[y]) {
      if (r == null) { pts.push(null); continue; }
      acc = (1 + acc / 100) * (1 + r / 100) * 100 - 100;
      pts.push(acc);
    }
    return { y, pts };
  });
  const vals = lines.flatMap((l) => l.pts).filter((v) => v != null);
  if (!vals.length) return;
  const max = Math.max(5, ...vals), min = Math.min(-5, ...vals);
  const L = 44, R = 56, T = 10, B = 22;
  const X = (i) => L + (i / 12) * (W - L - R);
  const Y = (v) => T + ((max - v) / (max - min)) * (H - T - B);
  c.font = '11px -apple-system, Segoe UI, sans-serif';
  c.strokeStyle = grid;
  c.fillStyle = text;
  c.textAlign = 'right';
  c.textBaseline = 'middle';
  const step = Math.pow(10, Math.floor(Math.log10((max - min) / 4)));
  const st = [1, 2, 5, 10].map((k) => k * step).find((s) => (max - min) / s <= 6) || step * 10;
  for (let v = Math.ceil(min / st) * st; v <= max; v += st) {
    c.globalAlpha = v === 0 ? 1 : 0.5;
    c.beginPath();
    c.moveTo(L, Y(v));
    c.lineTo(W - R, Y(v));
    c.stroke();
    c.globalAlpha = 1;
    c.fillText(`${v > 0 ? '+' : ''}${fmtNum(v, 0)}%`, L - 4, Y(v));
  }
  c.textAlign = 'center';
  c.textBaseline = 'top';
  MONTHS().forEach((m, i) => c.fillText(m, (X(i) + X(i + 1)) / 2, H - B + 5));
  const PAL = ['#2962ff', '#ff9800', '#089981', '#9c27b0', '#e91e63', '#00bcd4', '#8bc34a', '#795548', '#607d8b', '#ffc107', '#3f51b5', '#f44336', '#4caf50', '#673ab7', '#009688'];
  const cur = new Date().getUTCFullYear();
  lines.forEach((l, k) => {
    const col = Number(l.y) === cur ? '#f23645' : PAL[k % PAL.length];
    c.strokeStyle = col;
    c.lineWidth = Number(l.y) === cur ? 2.5 : 1.2;
    c.globalAlpha = Number(l.y) === cur ? 1 : 0.75;
    c.beginPath();
    let on = false, lastI = 0;
    l.pts.forEach((v, i) => {
      if (v == null) { on = false; return; }
      if (on) c.lineTo(X(i), Y(v));
      else c.moveTo(X(i), Y(v));
      on = true;
      lastI = i;
    });
    c.stroke();
    c.globalAlpha = 1;
    c.fillStyle = col;
    c.textAlign = 'left';
    c.textBaseline = 'middle';
    if (l.pts[lastI] != null) c.fillText(l.y, X(lastI) + 4, Y(l.pts[lastI]));
  });
}

export function renderResearch(root, symbol, nav, remember) {
  let seq = 0, closed = false;
  let season = null, seasonYears = 10;
  const charts = []; // [canvas, draw]
  root.innerHTML = `<div class="hub-page rs-page">
    <form class="hub-bar rs-search" id="rsForm" autocomplete="off">
      <input id="rsInput" type="search" placeholder="${escapeHtml(t('Symbol, z. B. NASDAQ:AAPL oder Apple'))}" value="${escapeHtml(symbol || '')}">
      <button class="btn small" type="submit">${escapeHtml(t('Anzeigen'))}</button>
      <div class="chips rs-nav">${SECTIONS.map(([id, l]) => `<button type="button" data-goto="${id}">${escapeHtml(t(l))}</button>`).join('')}</div>
    </form>
    <div id="rsBody"></div>
  </div>`;
  const out = $('rsBody');

  async function open(sym) {
    if (closed) return;
    const id = ++seq;
    symbol = sym;
    remember(sym);
    $('rsInput').value = sym;
    charts.length = 0;
    out.innerHTML = `<div class="hub-meta">${escapeHtml(t('Lade …'))}</div>`;
    let res;
    try {
      res = await api('/api/research?symbol=' + encodeURIComponent(sym));
    } catch (e) {
      if (id === seq) out.innerHTML = `<div class="hub-meta">${escapeHtml(t('Fehler: {e}', { e: t(e.message) }))}</div>`;
      return;
    }
    if (id !== seq) return;
    const d = res.data || {};
    const isStock = d.type === 'stock' || d.type === 'dr';
    const isEtf = (d.typespecs || []).includes('etf') || d.aum != null;
    const isCrypto = (d.typespecs || []).includes('crypto') || sym.startsWith('CRYPTO:');
    out.innerHTML =
      `<section class="rs-head">${logo(d.logoid, sym, 40)}<div><h2>${escapeHtml(d.description || short(sym))}</h2>` +
      `<p>${escapeHtml(sym)}${d.sector ? ' · ' + escapeHtml(nameDe(d.sector)) : ''}${d.industry ? ' · ' + escapeHtml(d.industry) : ''}${d.country ? ' · ' + escapeHtml(d.country) : ''}</p></div>` +
      `<div class="rs-price"><b>${price(d.close)}</b> <small>${escapeHtml(d.currency || '')}</small><br>${pct(d.change)}</div>` +
      `<div class="rs-acts"><button class="btn small" data-act="chart">${escapeHtml(t('Im Chart öffnen'))}</button><button class="btn small" data-act="add">${escapeHtml(t('Zur Watchlist'))}</button></div></section>` +
      overview(d, isStock, isEtf, isCrypto) +
      `<section class="rs-card" id="rs-seasonals"><h3>${escapeHtml(t('Saisonalität'))}<span class="seg rs-years">${[5, 10, 15, 0].map((n) => `<button type="button" data-years="${n}" class="${n === seasonYears ? 'active' : ''}">${n ? t('{n} Jahre', { n }) : t('Alle')}</button>`).join('')}</span></h3><div id="rsSeason"><div class="hub-meta">${escapeHtml(t('Lade …'))}</div></div></section>` +
      (isStock ? earnings(d) + dividends(d) + financials(d) : `<section class="rs-card" id="rs-earnings"><h3>${escapeHtml(t('Earnings, Dividenden und Finanzen'))}</h3><p class="hub-meta">${escapeHtml(t('Für dieses Symbol gibt es keine Unternehmenszahlen.'))}</p></section>`) +
      `<section class="rs-card" id="rs-news"><h3>${escapeHtml(t('News'))}</h3><div id="rsNews"><div class="hub-meta">${escapeHtml(t('Lade …'))}</div></div></section>`;
    // Diagramme
    for (const cv of out.querySelectorAll('canvas[data-chart]')) charts.push([cv, chartFor(cv.dataset.chart, d)]);
    drawCharts();
    loadSeason(sym, id);
    loadNews(sym, id);
  }

  function overview(d, isStock, isEtf, isCrypto) {
    const rows = [];
    const add = (l, v) => rows.push(`<dt>${escapeHtml(t(l))}</dt><dd>${v}</dd>`);
    if (isStock) {
      add('Börsenwert', big(d.market_cap_basic));
      add('KGV', n2(d.price_earnings_ttm, 1));
      add('KBV', n2(d.price_book_fq, 1));
      add('KUV', n2(d.price_sales_current, 1));
      add('EPS (12 M.)', n2(d.earnings_per_share_diluted_ttm));
      add('Div.-Rendite', pctPlain(d.dividends_yield_current));
      add('Beta (1 J.)', n2(d.beta_1_year));
      add('Mitarbeiter', d.number_of_employees ? d.number_of_employees.toLocaleString(locale) : '–');
      add('Streubesitz (Aktien)', big(d.float_shares_outstanding));
    }
    if (isEtf) {
      add('Fondsvolumen', big(d.aum));
      add('TER', pctPlain(d.expense_ratio));
      add('Anlageklasse', escapeHtml(d['asset_class.tr'] ? nameDe(d['asset_class.tr']) : '–'));
      add('Fokus', escapeHtml(d['focus.tr'] || '–'));
      add('Emittent', escapeHtml(d.issuer || '–'));
      add('Index', escapeHtml(d.index_tracked || '–'));
      add('Aufschlag zum NAV', pctPlain(d.nav_discount_premium));
    }
    if (isCrypto) {
      add('Rang', d.crypto_total_rank ?? '–');
      add('Marktkapitalisierung', big(d.market_cap_calc));
      add('Umlauf', big(d.circulating_supply));
      add('Volumen 24h', big(d['24h_vol_cmc'] ?? d.volume));
      if (d['crypto_common_categories.tr']) add('Kategorien', escapeHtml(d['crypto_common_categories.tr'].join(', ')));
    }
    add('52-Wochen-Hoch', price(d.price_52_week_high));
    add('52-Wochen-Tief', price(d.price_52_week_low));
    add('Volumen', big(d.volume));
    add('Ø Volumen (10 T.)', big(d.average_volume_10d_calc));
    if (d['Recommend.All'] != null) add('Technische Analyse', rating(d['Recommend.All']));
    const perf = [['Perf.W', '1 Woche'], ['Perf.1M', '1 Monat'], ['Perf.3M', '3 Monate'], ['Perf.YTD', 'Seit Jahresbeginn'], ['Perf.Y', '1 Jahr']]
      .map(([k, l]) => `<div><small>${escapeHtml(t(l))}</small>${pct(d[k])}</div>`).join('');
    return `<section class="rs-card" id="rs-overview"><h3>${escapeHtml(t('Übersicht'))}</h3><div class="rs-perf">${perf}</div><dl class="rs-dl">${rows.join('')}</dl></section>`;
  }

  function earnings(d) {
    const when = { 1: 'nach Börsenschluss', '-1': 'vor Börsenbeginn' }[d.earnings_release_next_time] || '';
    const surprise = d.earnings_per_share_fq != null && d.earnings_per_share_forecast_fq ? ((d.earnings_per_share_fq - d.earnings_per_share_forecast_fq) / Math.abs(d.earnings_per_share_forecast_fq)) * 100 : null;
    const revSurprise = d.revenue_fq != null && d.revenue_forecast_fq ? ((d.revenue_fq - d.revenue_forecast_fq) / Math.abs(d.revenue_forecast_fq)) * 100 : null;
    return `<section class="rs-card" id="rs-earnings"><h3>${escapeHtml(t('Earnings'))}</h3>
      <div class="rs-cols">
        <dl class="rs-dl">
          <dt>${escapeHtml(t('Nächster Termin'))}</dt><dd><b>${dateTxt(d.earnings_release_next_date)}</b> ${when ? `<small>${escapeHtml(t(when))}</small>` : ''}</dd>
          <dt>${escapeHtml(t('EPS-Schätzung (nächstes Q.)'))}</dt><dd>${n2(d.earnings_per_share_forecast_next_fq)}</dd>
          <dt>${escapeHtml(t('Umsatz-Schätzung (nächstes Q.)'))}</dt><dd>${big(d.revenue_forecast_next_fq)}</dd>
          <dt>${escapeHtml(t('Letzter Termin'))}</dt><dd>${dateTxt(d.earnings_release_date)}</dd>
          <dt>${escapeHtml(t('EPS (letztes Q.)'))}</dt><dd>${n2(d.earnings_per_share_fq)} <small>${escapeHtml(t('Schätzung'))} ${n2(d.earnings_per_share_forecast_fq)}</small> ${surprise != null ? pct(surprise, 1) : ''}</dd>
          <dt>${escapeHtml(t('Umsatz (letztes Q.)'))}</dt><dd>${big(d.revenue_fq)} <small>${escapeHtml(t('Schätzung'))} ${big(d.revenue_forecast_fq)}</small> ${revSurprise != null ? pct(revSurprise, 1) : ''}</dd>
        </dl>
        <div><h4>${escapeHtml(t('EPS je Quartal'))}</h4><canvas data-chart="epsq"></canvas><h4>${escapeHtml(t('Umsatz und Gewinn je Quartal'))}</h4><canvas data-chart="revq"></canvas></div>
      </div></section>`;
  }

  function dividends(d) {
    return `<section class="rs-card" id="rs-dividends"><h3>${escapeHtml(t('Dividenden'))}</h3>
      <div class="rs-cols">
        <dl class="rs-dl">
          <dt>${escapeHtml(t('Rendite'))}</dt><dd>${pctPlain(d.dividends_yield_current)}</dd>
          <dt>${escapeHtml(t('Dividende je Aktie (Geschäftsjahr)'))}</dt><dd>${n2(d.dps_common_stock_prim_issue_fy, 3)}</dd>
          <dt>${escapeHtml(t('Letzte Zahlung je Aktie'))}</dt><dd>${n2(d.dividends_per_share_fq, 3)}</dd>
          <dt>${escapeHtml(t('Ausschüttungsquote'))}</dt><dd>${pctPlain(d.dividend_payout_ratio_ttm, 1)}</dd>
          <dt>${escapeHtml(t('Letzter Ex-Tag'))}</dt><dd>${dateTxt(d.ex_dividend_date_recent)}</dd>
          <dt>${escapeHtml(t('Letzter Zahltag'))}</dt><dd>${dateTxt(d.dividend_payment_date_recent)}</dd>
          <dt>${escapeHtml(t('Nächster Ex-Tag'))}</dt><dd>${dateTxt(d.ex_dividend_date_upcoming)}${d.dividend_amount_upcoming ? ' · ' + n2(d.dividend_amount_upcoming, 3) : ''}</dd>
        </dl>
        <div><h4>${escapeHtml(t('Dividende je Aktie pro Jahr'))}</h4><canvas data-chart="dps"></canvas></div>
      </div></section>`;
  }

  function financials(d) {
    const yrs = d.fiscal_period_fy_h || [];
    const cols = [['total_revenue_fy_h', 'Umsatz'], ['gross_profit_fy_h', 'Bruttogewinn'], ['net_income_fy_h', 'Nettogewinn'], ['free_cash_flow_fy_h', 'Free Cashflow'],
      ['total_assets_fy_h', 'Gesamtvermögen'], ['total_debt_fy_h', 'Schulden'], ['earnings_per_share_basic_fy_h', 'EPS']];
    const n = Math.min(10, yrs.length);
    const table = n
      ? `<div class="hub-table-wrap"><table class="hub-table rs-fin"><thead><tr><th>${escapeHtml(t('Geschäftsjahr'))}</th>${yrs.slice(0, n).map((y) => `<th>${y}</th>`).join('')}</tr></thead><tbody>${cols
        .map(([k, l]) => `<tr><td>${escapeHtml(t(l))}</td>${yrs.slice(0, n).map((_, i) => `<td>${k.startsWith('earnings') ? n2(d[k]?.[i]) : big(d[k]?.[i])}</td>`).join('')}</tr>`)
        .join('')}</tbody></table></div>`
      : `<p class="hub-meta">${escapeHtml(t('Keine Jahreszahlen verfügbar.'))}</p>`;
    return `<section class="rs-card" id="rs-financials"><h3>${escapeHtml(t('Finanzen'))}</h3>
      <div class="rs-perf">
        <div><small>${escapeHtml(t('Umsatz (12 M.)'))}</small>${big(d.total_revenue_ttm)}</div>
        <div><small>${escapeHtml(t('Nettogewinn (12 M.)'))}</small>${big(d.net_income_ttm)}</div>
        <div><small>${escapeHtml(t('Bruttomarge'))}</small>${pctPlain(d.gross_margin_ttm, 1)}</div>
        <div><small>${escapeHtml(t('Operative Marge'))}</small>${pctPlain(d.operating_margin_ttm, 1)}</div>
        <div><small>${escapeHtml(t('Nettomarge'))}</small>${pctPlain(d.net_margin_ttm, 1)}</div>
        <div><small>${escapeHtml(t('Eigenkapitalrendite'))}</small>${pctPlain(d.return_on_equity_fq, 1)}</div>
        <div><small>${escapeHtml(t('Free Cashflow (12 M.)'))}</small>${big(d.free_cash_flow_ttm)}</div>
        <div><small>${escapeHtml(t('Schulden'))}</small>${big(d.total_debt_fq)}</div>
      </div>
      ${n ? `<h4>${escapeHtml(t('Umsatz und Nettogewinn pro Jahr'))}</h4><canvas data-chart="fin"></canvas>` : ''}
      ${table}</section>`;
  }

  /** Zeichenfunktion je Diagramm (Historie kommt neueste zuerst). */
  function chartFor(kind, d) {
    const rev = (a, n) => (a || []).slice(0, n).reverse();
    const q = (n) => Array.from({ length: n }, (_, i) => `Q-${n - 1 - i}`).map((x) => (x === 'Q-0' ? t('letztes') : x));
    const sign = (v) => (v >= 0 ? '#089981' : '#f23645');
    if (kind === 'epsq') {
      const v = rev(d.earnings_per_share_diluted_fq_h, 12);
      return (cv) => barChart(cv, q(v.length), [{ values: v, color: sign }], (x) => n2(x));
    }
    if (kind === 'revq') {
      const r = rev(d.total_revenue_fq_h, 12), ni = rev(d.net_income_fq_h, 12);
      return (cv) => barChart(cv, q(r.length), [{ values: r, color: '#2962ff' }, { values: ni, color: sign }]);
    }
    if (kind === 'dps') {
      const y = rev(d.fiscal_period_fy_h, 15), v = rev(d.dps_common_stock_prim_issue_fy_h, 15);
      return (cv) => barChart(cv, y.map(String), [{ values: v, color: '#2962ff' }], (x) => n2(x));
    }
    if (kind === 'fin') {
      const y = rev(d.fiscal_period_fy_h, 10);
      return (cv) => barChart(cv, y.map(String), [{ values: rev(d.total_revenue_fy_h, 10), color: '#2962ff' }, { values: rev(d.net_income_fy_h, 10), color: sign }]);
    }
    return () => {};
  }
  function drawCharts() {
    for (const [cv, draw] of charts) if (cv.isConnected) draw(cv);
  }

  async function loadSeason(sym, id) {
    try {
      season = await api('/api/seasonals?symbol=' + encodeURIComponent(sym));
    } catch (e) {
      if (id === seq) $('rsSeason').innerHTML = `<div class="hub-meta">${escapeHtml(t('Fehler: {e}', { e: t(e.message) }))}</div>`;
      return;
    }
    if (id === seq) renderSeason();
  }
  function renderSeason() {
    const el = $('rsSeason');
    if (!el || !season) return;
    const all = Object.keys(season.years).sort((a, b) => b - a);
    if (!all.length) { el.innerHTML = `<div class="hub-meta">${escapeHtml(t('Keine Daten'))}</div>`; return; }
    const show = seasonYears ? all.slice(0, seasonYears) : all;
    const M = MONTHS();
    // Statistik nur über die gewählten Jahre
    const stats = M.map((_, m) => {
      const v = show.map((y) => season.years[y][m]).filter((x) => x != null);
      return v.length ? { avg: v.reduce((a, b) => a + b, 0) / v.length, pos: (v.filter((x) => x > 0).length / v.length) * 100 } : { avg: null, pos: null };
    });
    const cell = (v) => {
      if (v == null) return '<td></td>';
      const a = Math.min(1, Math.abs(v) / 12);
      return `<td style="background:${v >= 0 ? `rgba(8,153,129,${0.15 + a * 0.6})` : `rgba(242,54,69,${0.15 + a * 0.6})`}">${fmtNum(v, 1)}</td>`;
    };
    el.innerHTML = `<canvas class="rs-season" id="rsSeasonCv"></canvas>
      <div class="hub-table-wrap"><table class="hub-table rs-stab"><thead><tr><th></th>${M.map((m) => `<th>${escapeHtml(m)}</th>`).join('')}</tr></thead><tbody>
      <tr class="avg"><td>${escapeHtml(t('Ø Rendite %'))}</td>${stats.map((s) => cell(s.avg)).join('')}</tr>
      <tr class="avg"><td>${escapeHtml(t('Positiv %'))}</td>${stats.map((s) => `<td>${s.pos == null ? '' : fmtNum(s.pos, 0)}</td>`).join('')}</tr>
      ${(seasonYears ? show : show.slice(0, 30)).map((y) => `<tr><td>${y}</td>${season.years[y].map(cell).join('')}</tr>`).join('')}
      </tbody></table></div>`;
    const cv = $('rsSeasonCv');
    const draw = (c) => seasonChart(c, season.years, show.slice(0, 15));
    charts.push([cv, draw]);
    draw(cv);
  }

  async function loadNews(sym, id) {
    let list;
    try {
      list = await api(`/api/news?symbol=${encodeURIComponent(sym)}&lang=${lang}`);
      if (!list.length && lang !== 'en') list = await api(`/api/news?symbol=${encodeURIComponent(sym)}&lang=en`);
    } catch (e) {
      if (id === seq) $('rsNews').innerHTML = `<div class="hub-meta">${escapeHtml(t('Fehler: {e}', { e: t(e.message) }))}</div>`;
      return;
    }
    if (id !== seq) return;
    $('rsNews').innerHTML = list.length
      ? `<ul class="rs-news">${list.map((n) => `<li><span class="when">${escapeHtml(ago(n.published))}</span><span class="src">${escapeHtml(n.source || '')}</span>` +
        // nur echte Webadressen als Link (kein „javascript:“ o. Ä. aus fremden Nachrichtendaten)
        (/^https?:\/\//i.test(n.link || '') ? `<a href="${escapeHtml(n.link)}" target="_blank" rel="noopener noreferrer">${escapeHtml(n.title)}</a>` : `<span>${escapeHtml(n.title)}</span>`) +
        `<span class="rel">${n.symbols.filter((s) => s !== sym).slice(0, 4).map((s) => `<button type="button" data-rsym="${escapeHtml(s)}">${escapeHtml(short(s))}</button>`).join('')}</span></li>`).join('')}</ul>`
      : `<div class="hub-meta">${escapeHtml(t('Keine Nachrichten'))}</div>`;
  }

  // ---------------------------------------------------------------- Ereignisse
  $('rsForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const q = $('rsInput').value.trim();
    if (!q) return;
    if (q.includes(':')) return open(q.toUpperCase());
    try {
      const hits = await api('/api/search?q=' + encodeURIComponent(q));
      if (hits[0]) open(hits[0].id || `${hits[0].exchange}:${hits[0].symbol}`);
      else out.innerHTML = `<div class="hub-meta">${escapeHtml(t('Nichts gefunden'))}</div>`;
    } catch (err) {
      out.innerHTML = `<div class="hub-meta">${escapeHtml(t('Fehler: {e}', { e: t(err.message) }))}</div>`;
    }
  });
  root.firstElementChild.addEventListener('click', (e) => {
    const g = e.target.closest('[data-goto]');
    if (g) return $('rs-' + g.dataset.goto)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    const y = e.target.closest('[data-years]');
    if (y) {
      seasonYears = Number(y.dataset.years);
      for (const b of root.querySelectorAll('[data-years]')) b.classList.toggle('active', b === y);
      charts.splice(0, charts.length, ...charts.filter(([cv]) => cv.id !== 'rsSeasonCv'));
      return renderSeason();
    }
    const a = e.target.closest('[data-act]');
    if (a?.dataset.act === 'chart') return nav.load(symbol);
    if (a?.dataset.act === 'add') { nav.add(symbol); a.textContent = t('In der Watchlist'); return; }
    const r = e.target.closest('[data-rsym]');
    if (r) open(r.dataset.rsym);
  });
  const ro = new ResizeObserver(debounce(drawCharts, 100));
  ro.observe(root);
  if (symbol) open(symbol);
  return () => { closed = true; seq++; ro.disconnect(); };
}
