// Märkte → Options-Scanner: mehrere US-Symbole auf einen Blick.
//   Tabelle je Symbol: IV30, IV-Rang (eigene Tageswerte), IV/HV, Skew als kleine Smile-Kurve (Puts teurer als Calls?),
//   Put/Call und Anzahl ungewöhnlicher Kontrakte.
//   Darunter „Ungewöhnliche Aktivität“: Kontrakte mit Volumen > Open Interest (heute viele neue Positionen).
// Daten: /api/options/summary?symbol= (Kette 5 min zwischengespeichert, siehe datasource/options.js).
import { $, store, fmtNum, escapeHtml } from './util.js';
import { t, locale } from './i18n.js';
import { api, price, big, logo } from './hub.js';

const POPULAR = ['AMEX:SPY', 'NASDAQ:QQQ', 'AMEX:IWM', 'NASDAQ:AAPL', 'NASDAQ:MSFT', 'NASDAQ:NVDA', 'NASDAQ:TSLA', 'NASDAQ:AMZN', 'NASDAQ:META',
  'NASDAQ:GOOGL', 'NASDAQ:AMD', 'NASDAQ:NFLX', 'NASDAQ:AVGO', 'NASDAQ:PLTR', 'NASDAQ:COIN', 'NASDAQ:MSTR', 'NYSE:JPM', 'NYSE:BA', 'NYSE:XOM', 'NYSE:UBER'];
const US = /^(NASDAQ|NYSE|AMEX|ARCA|BATS|CBOE|NYSEARCA):/;
const PARALLEL = 3;

const ivPct = (v, d = 1) => (v == null || !Number.isFinite(v) ? '–' : fmtNum(v * 100, d) + ' %');
const n2 = (v) => (v == null || !Number.isFinite(v) ? '–' : fmtNum(v, 2));
const int = (v) => (v == null || !Number.isFinite(v) ? '–' : Math.round(v).toLocaleString(locale));
const money = (v) => (v == null || !Number.isFinite(v) ? '–' : '$' + big(v));
const dShort = (iso) => new Date(iso + 'T12:00:00Z').toLocaleDateString(locale, { day: '2-digit', month: 'short', timeZone: 'UTC' });
const tick = (s) => s.split(':').pop();

/** IV-Rang 0–1 als Balken mit Zahl (hoch = Optionen teuer im Vergleich zum eigenen Verlauf). */
function rankCell(r) {
  if (r.ivRank == null) {
    // ohne Verlauf: IV/HV als Ersatz-Hinweis
    return `<span class="osc-muted" title="${escapeHtml(t('IV-Rang braucht mindestens 10 gespeicherte Handelstage – der Server speichert die IV jeden Tag, an dem das Symbol abgerufen wird'))}">${escapeHtml(t('baut sich auf'))} (${r.ivDays || 0}/10)</span>`;
  }
  const p = Math.round(r.ivRank * 100);
  const cls = p >= 70 ? 'hi' : p <= 30 ? 'lo' : '';
  return `<span class="osc-rank ${cls}" title="${escapeHtml(t('Perzentil {p} · {n} Tage', { p: fmtNum((r.ivPctl ?? 0) * 100, 0), n: r.ivDays }))}"><i style="width:${p}%"></i><b>${p}</b></span>`;
}

/** Skew: kleine Kurve (IV über Strike) + Wert; positiv = Puts teurer (Absicherung gefragt). */
function skewCell(r) {
  const v = r.skew;
  const txt = v == null ? '–' : (v > 0 ? '+' : '') + fmtNum(v * 100, 1);
  // Bei Aktien/ETFs sind Puts fast immer etwas teurer (+5 … +15 Punkte ist normal)
  const cls = v == null ? '' : v > 0.18 ? 'down' : v < 0.03 ? 'up' : '';
  const tip = v == null ? '' : v > 0.18 ? t('Puts deutlich teurer als Calls – viel Absicherung gefragt (Angst)') : v < 0.03 ? t('Calls fast so teuer wie Puts oder teurer – Gier / Kaufdruck') : t('normaler Skew (Puts etwas teurer)');
  return `<span class="osc-skew" title="${escapeHtml(tip + (r.skewExp ? ' · ' + t('Verfall') + ' ' + dShort(r.skewExp) : ''))}"><canvas data-smile="${escapeHtml(r.symbol)}" width="64" height="22"></canvas><b class="${cls}">${txt}</b></span>`;
}

function drawSmile(cv, r) {
  const pts = r.smile || [];
  const dpr = devicePixelRatio || 1;
  const W = 64, H = 22;
  cv.width = W * dpr; cv.height = H * dpr;
  cv.style.width = W + 'px'; cv.style.height = H + 'px';
  const ctx = cv.getContext('2d');
  ctx.scale(dpr, dpr);
  if (pts.length < 3) return;
  const xs = pts.map((p) => p.m), ys = pts.map((p) => p.iv);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const X = (v) => 2 + ((v - x0) / ((x1 - x0) || 1)) * (W - 4);
  const Y = (v) => H - 3 - ((v - y0) / ((y1 - y0) || 1)) * (H - 6);
  // Mitte (am Geld) als feine Linie
  if (x0 < 0 && x1 > 0) {
    ctx.strokeStyle = 'rgba(128,128,128,0.35)';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(Math.round(X(0)) + 0.5, 1); ctx.lineTo(Math.round(X(0)) + 0.5, H - 1); ctx.stroke();
  }
  // links (Puts) rot, rechts (Calls) grün
  const css = getComputedStyle(document.documentElement);
  const up = css.getPropertyValue('--up').trim() || '#089981', down = css.getPropertyValue('--down').trim() || '#f23645';
  const grad = ctx.createLinearGradient(X(x0), 0, X(x1), 0);
  const mid = Math.min(1, Math.max(0, (0 - x0) / ((x1 - x0) || 1)));
  grad.addColorStop(0, down); grad.addColorStop(mid, '#9598a1'); grad.addColorStop(1, up);
  ctx.strokeStyle = grad;
  ctx.lineWidth = 1.6;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  pts.forEach((p, i) => (i ? ctx.lineTo(X(p.m), Y(p.iv)) : ctx.moveTo(X(p.m), Y(p.iv))));
  ctx.stroke();
}

/**
 * @param nav { load(symbol), options(symbol), research(symbol) }
 * @param watchSymbols () => Symbole der Watchlist
 */
export function renderScanner(root, nav, watchSymbols) {
  const st = { src: 'popular', sort: 'unusual', order: 'desc', side: 'all', minRatio: 1, ...store.get('hub.oscan', {}) };
  const save = () => store.set('hub.oscan', { src: st.src, sort: st.sort, order: st.order, side: st.side, minRatio: st.minRatio });
  let rows = new Map(); // symbol -> summary | { symbol, error }
  let seq = 0, dead = false;

  root.innerHTML = `<div class="hub-page osc">
    <div class="hub-bar">
      <div class="seg" id="oscSrc"></div>
      <span class="grow"></span>
      <span class="hub-meta" id="oscMeta"></span>
      <button class="btn small" id="oscReload">${escapeHtml(t('Aktualisieren'))}</button>
    </div>
    <p class="osc-help">${escapeHtml(t('IV-Rang: wo die heutige IV im eigenen Verlauf liegt (0 = Tief, 100 = Hoch). Skew: IV 10 % unter minus 10 % über dem Kurs (vorderer Verfall) – positiv heißt, Puts sind teurer; rot = deutlich erhöht (Angst-Barometer). Ungewöhnlich: Kontrakte mit Volumen > Open Interest.'))}</p>
    <div class="hub-table-wrap"><table class="hub-table osc-table" id="oscTable"></table></div>
    <h3 class="osc-h">${escapeHtml(t('Ungewöhnliche Aktivität – Volumen größer als Open Interest'))}
      <span class="seg" id="oscSide"></span>
      <select id="oscRatio">${[1, 2, 5, 10].map((v) => `<option value="${v}"${v === st.minRatio ? ' selected' : ''}>${escapeHtml(t('Vol/OI ab {n}×', { n: v }))}</option>`).join('')}</select>
    </h3>
    <div class="hub-table-wrap"><table class="hub-table osc-table" id="oscUnusual"></table></div>
  </div>`;

  const symbols = () => {
    if (st.src === 'watch') return [...new Set(watchSymbols().filter((s) => US.test(s)))];
    return POPULAR;
  };

  function renderSrc() {
    $('oscSrc').innerHTML = [['popular', 'Beliebte US-Werte'], ['watch', 'Meine Watchlist']].map(([k, l]) => `<button type="button" data-src="${k}" class="${k === st.src ? 'active' : ''}">${escapeHtml(t(l))}</button>`).join('');
    $('oscSide').innerHTML = [['all', 'Alle'], ['call', 'Calls'], ['put', 'Puts']].map(([k, l]) => `<button type="button" data-side="${k}" class="${k === st.side ? 'active' : ''}">${escapeHtml(t(l))}</button>`).join('');
  }

  const COLS = [
    ['symbol', 'Symbol'], ['price', 'Kurs'], ['chp', 'Änd. %'], ['iv30', 'IV30'], ['ivRank', 'IV-Rang'], ['ivHv', 'IV/HV'],
    ['skew', 'Skew'], ['pcrOi', 'P/C (OI)'], ['pcrVol', 'P/C (Vol.)'], ['unusual', 'Ungewöhnlich'],
  ];
  const sortVal = (r, k) => (k === 'unusual' ? r.unusualCount ?? -1 : k === 'symbol' ? tick(r.symbol) : r[k]);

  function renderTable() {
    const list = [...rows.values()].filter((r) => !r.error);
    const dir = st.order === 'asc' ? 1 : -1;
    list.sort((a, b) => {
      const x = sortVal(a, st.sort), y = sortVal(b, st.sort);
      if (x == null && y == null) return 0;
      if (x == null) return 1;
      if (y == null) return -1;
      return (x < y ? -1 : x > y ? 1 : 0) * dir;
    });
    const head = `<thead><tr>${COLS.map(([k, l]) => `<th data-sort="${k}" class="${k === st.sort ? 'sorted ' + st.order : ''}">${escapeHtml(t(l))}</th>`).join('')}<th></th></tr></thead>`;
    const pending = symbols().filter((s) => !rows.has(s)).length;
    const body = list.map((r) => {
      const chp = r.chp == null ? '–' : `<span class="${r.chp >= 0 ? 'up' : 'down'}">${r.chp >= 0 ? '+' : ''}${fmtNum(r.chp, 2)} %</span>`;
      const ivHv = r.ivHv == null ? '–' : `<span class="${r.ivHv > 1.3 ? 'down' : r.ivHv < 0.8 ? 'up' : ''}">${n2(r.ivHv)}</span>`;
      const pc = (v) => (v == null ? '–' : `<span class="${v > 1 ? 'down' : v < 0.7 ? 'up' : ''}">${n2(v)}</span>`);
      const unusual = !r.hasVolume ? `<span class="osc-muted">${escapeHtml(t('kein Volumen'))}</span>` : r.unusualCount ? `<b>${r.unusualCount}</b>` : '0';
      return `<tr data-sym="${escapeHtml(r.symbol)}"><td class="sym">${logo(r.logoid, r.symbol)}<span><b>${escapeHtml(tick(r.symbol))}</b><small>${escapeHtml(r.description || '')}</small></span></td>` +
        `<td>${price(r.price)}</td><td>${chp}</td><td>${ivPct(r.iv30)}</td><td>${rankCell(r)}</td><td>${ivHv}</td><td>${skewCell(r)}</td><td>${pc(r.pcrOi)}</td><td>${pc(r.pcrVol)}</td><td>${unusual}</td>` +
        `<td class="acts"><button data-act="chart" title="${escapeHtml(t('Im Chart öffnen'))}">${escapeHtml(t('Chart'))}</button><button data-act="flow" title="${escapeHtml(t('Options Flow öffnen'))}">${escapeHtml(t('Flow'))}</button></td></tr>`;
    }).join('');
    const loading = pending ? `<tr class="osc-loading"><td colspan="${COLS.length + 1}">${escapeHtml(t('Lade {n} weitere …', { n: pending }))}</td></tr>` : '';
    const failed = [...rows.values()].filter((r) => r.error);
    let emptyText = st.src === 'watch' && !symbols().length ? t('Keine US-Aktien/ETFs in der Watchlist (Optionsdaten gibt es nur für US-Werte)') : t('Keine Daten');
    if (failed.length) {
      const e = failed[0].error;
      emptyText = /Unbekannter Pfad/.test(e) ? t('Der Server ist noch die alte Version – bitte den Server neu starten (npm start)') : t('Keine Optionsdaten') + ': ' + t(e);
    }
    const empty = !list.length && !pending ? `<tr><td colspan="${COLS.length + 1}" class="osc-muted">${escapeHtml(emptyText)}</td></tr>` : '';
    $('oscTable').innerHTML = head + `<tbody>${body}${loading}${empty}</tbody>`;
    for (const cv of $('oscTable').querySelectorAll('canvas[data-smile]')) drawSmile(cv, rows.get(cv.dataset.smile));
    const errs = [...rows.values()].filter((r) => r.error).length;
    $('oscMeta').textContent = t('{n} Symbole', { n: list.length }) + (errs ? ' · ' + t('{n} ohne Optionsdaten', { n: errs }) : '');
    renderUnusual();
  }

  function renderUnusual() {
    let all = [];
    for (const r of rows.values()) for (const u of r.unusual || []) all.push({ ...u, symbol: r.symbol });
    if (st.side !== 'all') all = all.filter((u) => (st.side === 'call') === u.call);
    all = all.filter((u) => u.ratio >= st.minRatio).sort((a, b) => (b.prem ?? 0) - (a.prem ?? 0)).slice(0, 80);
    const head = `<thead><tr>${['Symbol', 'Typ', 'Strike', 'Verfall', 'Volumen', 'Open Interest', 'Vol/OI', 'Prämie', 'Preis', 'IV', 'Abstand'].map((l) => `<th>${escapeHtml(t(l))}</th>`).join('')}</tr></thead>`;
    const body = all.map((u) => `<tr data-sym="${escapeHtml(u.symbol)}"><td><b>${escapeHtml(tick(u.symbol))}</b></td>` +
      `<td><span class="osc-type ${u.call ? 'up' : 'down'}">${u.call ? 'Call' : 'Put'}</span></td><td>${fmtNum(u.k, u.k < 10 ? 2 : u.k % 1 ? 1 : 0)}</td>` +
      `<td>${dShort(u.exp)} <small class="osc-muted">${Math.round(u.days)} T</small></td><td>${int(u.vol)}</td><td>${int(u.oi)}</td>` +
      `<td><b class="${u.ratio >= 5 ? 'osc-hot' : ''}">${fmtNum(u.ratio, 1)}×</b></td><td>${money(u.prem)}</td><td>${n2(u.price)}</td><td>${ivPct(u.iv)}</td>` +
      `<td class="${u.m >= 0 ? 'up' : 'down'}">${u.m >= 0 ? '+' : ''}${fmtNum(u.m * 100, 1)} %</td></tr>`).join('');
    $('oscUnusual').innerHTML = head + `<tbody>${body || `<tr><td colspan="11" class="osc-muted">${escapeHtml(t('Keine Kontrakte mit Volumen über dem Open Interest (Volumen gibt es nur während/nach dem US-Handel)'))}</td></tr>`}</tbody>`;
  }

  async function loadAll(force = false) {
    const id = ++seq;
    if (force) rows = new Map();
    const todo = symbols().filter((s) => !rows.has(s));
    for (const s of [...rows.keys()]) if (!symbols().includes(s)) rows.delete(s);
    renderTable();
    let i = 0;
    const worker = async () => {
      while (i < todo.length) {
        const s = todo[i++];
        try {
          const r = await api('/api/options/summary?symbol=' + encodeURIComponent(s));
          if (id !== seq || dead) return;
          rows.set(s, { ...r, symbol: s });
        } catch (e) {
          if (id !== seq || dead) return;
          rows.set(s, { symbol: s, error: String(e.message || e) });
        }
        renderTable();
      }
    };
    await Promise.all(Array.from({ length: PARALLEL }, worker));
  }

  const page = root.firstElementChild; // nicht root: der Rahmen bleibt beim Wechsel zu einer anderen Märkte-Seite bestehen
  page.addEventListener('click', (e) => {
    const src = e.target.closest('[data-src]');
    if (src) { st.src = src.dataset.src; save(); renderSrc(); return loadAll(); }
    const side = e.target.closest('[data-side]');
    if (side) { st.side = side.dataset.side; save(); renderSrc(); return renderUnusual(); }
    const th = e.target.closest('#oscTable th[data-sort]');
    if (th) {
      const k = th.dataset.sort;
      st.order = st.sort === k ? (st.order === 'desc' ? 'asc' : 'desc') : k === 'symbol' ? 'asc' : 'desc';
      st.sort = k; save();
      return renderTable();
    }
    if (e.target.closest('#oscReload')) return loadAll(true);
    const tr = e.target.closest('tr[data-sym]');
    if (!tr) return;
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'chart') return nav.load(tr.dataset.sym);
    nav.options(tr.dataset.sym); // Klick auf die Zeile: Options Flow des Symbols
  });
  page.addEventListener('change', (e) => {
    if (e.target.id === 'oscRatio') { st.minRatio = Number(e.target.value); save(); renderUnusual(); }
  });

  renderSrc();
  loadAll();
  return () => { dead = true; seq++; };
}
