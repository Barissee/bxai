// Märkte-Ansicht über dem Chart: Screener, Heatmap, Research, Options, News und Kalender (Reiter).
import { $, store, fmtNum, fmtBig, escapeHtml, colorFor, debounce, priceDigits } from './util.js';
import { t, locale, lang } from './i18n.js';
import { renderResearch } from './research.js';
import { renderCalendar } from './calendar.js';
import { renderNews } from './marketnews.js';
import { renderOptions } from './optionsflow.js';
import { renderScanner } from './optscanner.js';

// ---------------------------------------------------------------- gemeinsame Hilfen
/** Sektoren und Anlageklassen kommen englisch von TradingView – auf Deutsch übersetzen. */
const NAMES_DE = {
  'Commercial Services': 'Unternehmensdienste', 'Communications': 'Kommunikation', 'Consumer Durables': 'Langlebige Konsumgüter',
  'Consumer Non-Durables': 'Verbrauchsgüter', 'Consumer Services': 'Verbraucherdienste', 'Distribution Services': 'Vertrieb',
  'Electronic Technology': 'Elektronische Technologie', 'Energy Minerals': 'Energierohstoffe', 'Finance': 'Finanzen', 'Health Services': 'Gesundheitsdienste',
  'Health Technology': 'Gesundheitstechnologie', 'Industrial Services': 'Industriedienste', 'Miscellaneous': 'Sonstiges', 'Non-Energy Minerals': 'Nicht-Energie-Rohstoffe',
  'Process Industries': 'Prozessindustrie', 'Producer Manufacturing': 'Produktionsgüter', 'Retail Trade': 'Einzelhandel', 'Technology Services': 'Technologiedienste',
  'Transportation': 'Transport', 'Utilities': 'Versorger', 'Government': 'Staat',
  'Equity': 'Aktien', 'Fixed income': 'Anleihen', 'Commodities': 'Rohstoffe', 'Currency': 'Währungen', 'Alternatives': 'Alternative Anlagen', 'Asset allocation': 'Mischfonds',
};
export const nameDe = (x) => (x == null ? '' : lang === 'de' ? NAMES_DE[x] ?? (x === 'Andere' ? x : x) : x === 'Andere' ? 'Other' : x);

export async function api(path) {
  const r = await fetch(path);
  const j = await r.json().catch(() => ({ error: r.statusText }));
  if (!r.ok) throw new Error(j.error || r.statusText);
  return j;
}
export const pct = (v, d = 2) => (v == null || !Number.isFinite(v) ? '–' : `<span class="${v > 0 ? 'up' : v < 0 ? 'down' : ''}">${v > 0 ? '+' : ''}${fmtNum(v, d)} %</span>`);
export const price = (v) => (v == null || !Number.isFinite(v) ? '–' : fmtNum(v, priceDigits(v)));
export const big = (v) => (v == null || !Number.isFinite(v) ? '–' : fmtBig(v));
export const short = (s) => String(s).split(':').pop();
export function logo(id, s, size = 20) {
  const letter = `<i class="logo" style="background:${colorFor(short(s))};width:${size}px;height:${size}px;font-size:${Math.round(size * 0.5)}px">${escapeHtml(short(s).slice(0, 1))}</i>`;
  return id
    ? `<span class="hub-logo" style="width:${size}px;height:${size}px"><img src="/logo/${encodeURI(id)}.svg" alt="" loading="lazy" data-letter="${escapeHtml(letter)}"></span>`
    : `<span class="hub-logo" style="width:${size}px;height:${size}px">${letter}</span>`;
}
/** Gesamtbewertung (−1 … +1) als Text. */
export function rating(v) {
  if (v == null) return '–';
  const [txt, cls] = v >= 0.5 ? ['Starker Kauf', 'up'] : v >= 0.1 ? ['Kaufen', 'up'] : v > -0.1 ? ['Neutral', ''] : v > -0.5 ? ['Verkaufen', 'down'] : ['Starker Verkauf', 'down'];
  return `<span class="${cls}">${escapeHtml(t(txt))}</span>`;
}
const ICON_RESEARCH = '<svg viewBox="0 0 24 24" width="16" height="16"><path d="M4 19V9M10 19V5M16 19v-7M21 19H3" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';
const ICON_ADD = '<svg viewBox="0 0 24 24" width="16" height="16"><path d="M12 5v14M5 12h14" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';

/**
 * ctx: { load(symbol), symbol(), addToWatchlist(symbol) }
 */
export function initHub(ctx) {
  const hub = $('hub');
  const body = $('hubBody');
  const TABS = [['screener', 'Screener'], ['heatmap', 'Heatmap'], ['research', 'Research'], ['options', 'Options Flow'], ['oscan', 'Options-Scanner'], ['news', 'News'], ['calendar', 'Kalender']];
  let tab = store.get('hub.tab', 'screener');
  let researchSymbol = null;
  let cleanup = null;

  // fehlende Logos durch Buchstabenkreis ersetzen
  hub.addEventListener('error', (e) => {
    const img = e.target;
    if (img instanceof HTMLImageElement && img.dataset.letter) img.outerHTML = img.dataset.letter;
  }, true);

  function renderTabs() {
    $('hubTabs').innerHTML = TABS.map(([id, l]) => `<button type="button" data-hub="${id}" class="${id === tab ? 'active' : ''}">${escapeHtml(t(l))}</button>`).join('');
  }
  $('hubTabs').addEventListener('click', (e) => {
    const b = e.target.closest('[data-hub]');
    if (b) show(b.dataset.hub);
  });
  $('hubClose').addEventListener('click', () => close());

  function show(id, opts = {}) {
    tab = id;
    store.set('hub.tab', id);
    hub.hidden = false;
    $('marketsBtn').classList.add('active');
    renderTabs();
    cleanup?.();
    cleanup = null;
    body.innerHTML = '';
    body.scrollTop = 0;
    const nav = {
      load: (s) => { close(); ctx.load(s); },
      research: (s) => { researchSymbol = s; show('research'); },
      add: (s) => ctx.addToWatchlist(s),
      options: (s) => show('options', { symbol: s }),
    };
    if (id === 'screener') cleanup = renderScreener(body, nav);
    else if (id === 'heatmap') cleanup = renderHeatmap(body, nav, ctx.live);
    else if (id === 'research') cleanup = renderResearch(body, opts.symbol || researchSymbol || ctx.symbol(), nav, (s) => (researchSymbol = s));
    else if (id === 'options') cleanup = renderOptions(body, opts.symbol || ctx.symbol(), nav);
    else if (id === 'oscan') cleanup = renderScanner(body, nav, () => ctx.watchSymbols?.() || []);
    else if (id === 'news') cleanup = renderNews(body, nav, ctx);
    else cleanup = renderCalendar(body, nav);
  }
  function close() {
    hub.hidden = true;
    $('marketsBtn').classList.remove('active');
    cleanup?.();
    cleanup = null;
    body.innerHTML = '';
  }
  $('marketsBtn').addEventListener('click', () => (hub.hidden ? show(tab) : close()));
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !hub.hidden && !document.querySelector('.backdrop:not([hidden])')) {
      e.stopImmediatePropagation();
      close();
    }
  }, true);
  return { show, close, isOpen: () => !hub.hidden, research: (s) => { researchSymbol = s; show('research'); } };
}

// ================================================================ Screener
const KINDS = [['stocks', 'Aktien'], ['etfs', 'ETFs'], ['crypto', 'Krypto']];
const SECTORS = ['Commercial Services', 'Communications', 'Consumer Durables', 'Consumer Non-Durables', 'Consumer Services', 'Distribution Services',
  'Electronic Technology', 'Energy Minerals', 'Finance', 'Health Services', 'Health Technology', 'Industrial Services', 'Miscellaneous', 'Non-Energy Minerals',
  'Process Industries', 'Producer Manufacturing', 'Retail Trade', 'Technology Services', 'Transportation', 'Utilities'];

const COLS = {
  stocks: [
    ['close', 'Kurs', price], ['change', 'Änd. %', pct], ['volume', 'Volumen', big], ['relative_volume_10d_calc', 'Rel. Vol.', (v) => (v == null ? '–' : fmtNum(v, 2))],
    ['market_cap_basic', 'Börsenwert', big], ['price_earnings_ttm', 'KGV', (v) => (v == null ? '–' : fmtNum(v, 1))], ['earnings_per_share_diluted_ttm', 'EPS', (v) => (v == null ? '–' : fmtNum(v, 2))],
    ['dividends_yield_current', 'Div. %', (v) => (v == null ? '–' : fmtNum(v, 2) + ' %')], ['sector', 'Sektor', (v) => escapeHtml(v ? nameDe(v) : '–')],
    ['Perf.W', '1W', pct], ['Perf.1M', '1M', pct], ['Perf.YTD', 'YTD', pct], ['Perf.Y', '1J', pct], ['Recommend.All', 'Analyse', rating],
  ],
  etfs: [
    ['close', 'Kurs', price], ['change', 'Änd. %', pct], ['volume', 'Volumen', big], ['aum', 'Fondsvolumen', big], ['expense_ratio', 'TER', (v) => (v == null ? '–' : fmtNum(v, 2) + ' %')],
    ['dividends_yield_current', 'Div. %', (v) => (v == null ? '–' : fmtNum(v, 2) + ' %')], ['asset_class.tr', 'Anlageklasse', (v) => escapeHtml(v ? nameDe(v) : '–')], ['focus.tr', 'Fokus', (v) => escapeHtml(v || '–')],
    ['Perf.W', '1W', pct], ['Perf.1M', '1M', pct], ['Perf.YTD', 'YTD', pct], ['Perf.Y', '1J', pct],
  ],
  crypto: [
    ['crypto_total_rank', '#', (v) => (v == null ? '–' : v)], ['close', 'Kurs', price], ['change', 'Änd. %', pct], ['market_cap_calc', 'Marktkapitalisierung', big], ['24h_vol_cmc', 'Volumen 24h', big],
    ['circulating_supply', 'Umlauf', big], ['Perf.W', '1W', pct], ['Perf.1M', '1M', pct], ['Perf.YTD', 'YTD', pct], ['Perf.Y', '1J', pct],
  ],
};
const PRESETS = [
  ['big', 'Größte', null, 'desc'], ['gain', 'Top-Gewinner', 'change', 'desc'], ['loss', 'Top-Verlierer', 'change', 'asc'], ['vol', 'Meistgehandelt', 'volume', 'desc'],
  ['relvol', 'Ungewöhnliches Volumen', 'relative_volume_10d_calc', 'desc'], ['ytd', 'Beste seit Jahresbeginn', 'Perf.YTD', 'desc'],
];
const CAP = { stocks: 'market_cap_basic', etfs: 'aum', crypto: 'market_cap_calc' };

function renderScreener(root, nav) {
  const st = { kind: 'stocks', sort: null, order: 'desc', f: {}, ...store.get('hub.screener', {}) };
  st.kind = COLS[st.kind] ? st.kind : 'stocks';
  let rows = [], total = 0, seq = 0;
  const save = () => store.set('hub.screener', { kind: st.kind, sort: st.sort, order: st.order, f: st.f });

  root.innerHTML = `<div class="hub-page">
    <div class="hub-bar"><div class="seg" id="scrKind"></div><div class="chips" id="scrPresets"></div></div>
    <form class="hub-filters" id="scrFilters" autocomplete="off"></form>
    <div class="hub-meta" id="scrMeta"></div>
    <div class="hub-table-wrap"><table class="hub-table" id="scrTable"></table></div>
    <div class="hub-more"><button class="btn" id="scrMore" hidden>${escapeHtml(t('Mehr laden'))}</button></div>
  </div>`;

  function renderKind() {
    $('scrKind').innerHTML = KINDS.map(([k, l]) => `<button type="button" data-kind="${k}" class="${k === st.kind ? 'active' : ''}">${escapeHtml(t(l))}</button>`).join('');
    $('scrPresets').innerHTML = PRESETS.filter(([, , col]) => !(col === 'relative_volume_10d_calc' && st.kind === 'crypto'))
      .map(([id, l]) => `<button type="button" data-preset="${id}">${escapeHtml(t(l))}</button>`).join('');
    const F = (name, label, ph = '') => `<label>${escapeHtml(t(label))}<span class="rng"><input name="${name}Min" type="number" step="any" placeholder="${escapeHtml(t('von'))}" value="${st.f[name + 'Min'] ?? ''}"><input name="${name}Max" type="number" step="any" placeholder="${escapeHtml(t('bis'))}${ph}" value="${st.f[name + 'Max'] ?? ''}"></span></label>`;
    const one = (name, label) => `<label>${escapeHtml(t(label))}<input name="${name}" type="number" step="any" value="${st.f[name] ?? ''}"></label>`;
    $('scrFilters').innerHTML =
      `<label class="grow">${escapeHtml(t('Suche'))}<input name="q" type="search" placeholder="${escapeHtml(t('Name oder Kürzel'))}" value="${escapeHtml(st.f.q || '')}"></label>` +
      (st.kind === 'stocks' ? `<label>${escapeHtml(t('Sektor'))}<select name="sector"><option value="">${escapeHtml(t('Alle'))}</option>${SECTORS.map((s) => `<option value="${escapeHtml(s)}"${st.f.sector === s ? ' selected' : ''}>${escapeHtml(nameDe(s))}</option>`).join('')}</select></label>` : '') +
      F('price', 'Kurs') + F('chg', 'Änd. %') +
      F('cap', st.kind === 'etfs' ? 'Fondsvolumen (Mrd.)' : 'Börsenwert (Mrd.)') +
      one('volMin', 'Volumen ab (Mio.)') +
      (st.kind === 'stocks' ? F('pe', 'KGV') + one('divMin', 'Div. ab %') : '') +
      (st.kind === 'etfs' ? one('terMax', 'TER bis %') + one('divMin', 'Div. ab %') : '') +
      `<button type="button" class="btn small" id="scrReset">${escapeHtml(t('Filter zurücksetzen'))}</button>`;
  }

  function renderHead() {
    const cols = COLS[st.kind];
    const sort = st.sort || CAP[st.kind];
    const th = (k, l) => `<th data-sort="${k}" class="${k === sort ? 'sorted ' + st.order : ''}">${escapeHtml(t(l))}</th>`;
    return `<thead><tr>${th('name', 'Symbol')}${cols.map(([k, l]) => th(k, l)).join('')}<th></th></tr></thead>`;
  }
  function rowHtml(r) {
    return `<tr data-sym="${escapeHtml(r.symbol)}"><td class="sym">${logo(r.logoid, r.symbol)}<span><b>${escapeHtml(r.name)}</b><small>${escapeHtml(r.description || '')}</small></span></td>` +
      COLS[st.kind].map(([k, , f]) => `<td>${f(r[k])}</td>`).join('') +
      `<td class="acts"><button data-act="research" title="${escapeHtml(t('Research'))}">${ICON_RESEARCH}</button><button data-act="add" title="${escapeHtml(t('Zur Watchlist'))}">${ICON_ADD}</button></td></tr>`;
  }
  function renderTable() {
    $('scrTable').innerHTML = renderHead() + `<tbody>${rows.map(rowHtml).join('')}</tbody>`;
    $('scrMeta').textContent = t('{n} Treffer', { n: total.toLocaleString(locale) }) + (rows.length < total ? ' · ' + t('{n} angezeigt', { n: rows.length }) : '');
    $('scrMore').hidden = rows.length >= total;
  }

  let closed = false; // Reiter gewechselt oder Märkte geschlossen: wartende Eingaben (reload) laden nichts mehr
  async function fetchPage(append) {
    if (closed) return;
    const id = ++seq;
    const p = new URLSearchParams({ kind: st.kind, order: st.order, offset: append ? rows.length : 0, limit: 100 });
    if (st.sort) p.set('sort', st.sort);
    for (const [k, v] of Object.entries(st.f)) if (v !== '' && v != null) p.set(k, v);
    $('scrMeta').textContent = t('Lade …');
    try {
      const res = await api('/api/screener?' + p);
      if (id !== seq) return;
      total = res.total;
      rows = append ? rows.concat(res.rows) : res.rows;
      renderTable();
    } catch (e) {
      if (id !== seq) return;
      $('scrMeta').textContent = t('Fehler: {e}', { e: t(e.message) });
    }
  }
  const reload = debounce(() => { save(); fetchPage(false); }, 350);

  root.firstElementChild.addEventListener('click', (e) => {
    const k = e.target.closest('[data-kind]');
    if (k) {
      st.kind = k.dataset.kind;
      st.sort = null;
      st.order = 'desc';
      st.f = {};
      renderKind();
      return reload();
    }
    const pr = e.target.closest('[data-preset]');
    if (pr) {
      const [, , col, order] = PRESETS.find((x) => x[0] === pr.dataset.preset);
      st.sort = col === 'volume' && st.kind === 'crypto' ? '24h_vol_cmc' : col;
      st.order = order;
      return reload();
    }
    if (e.target.id === 'scrReset') {
      st.f = {};
      renderKind();
      return reload();
    }
    if (e.target.id === 'scrMore') return fetchPage(true);
    const th = e.target.closest('th[data-sort]');
    if (th) {
      const k = th.dataset.sort;
      const cur = st.sort || CAP[st.kind];
      if (k === cur) st.order = st.order === 'desc' ? 'asc' : 'desc';
      else { st.sort = k; st.order = k === 'name' ? 'asc' : 'desc'; }
      return reload();
    }
    const tr = e.target.closest('tr[data-sym]');
    if (!tr) return;
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'research') nav.research(tr.dataset.sym);
    else if (act === 'add') { nav.add(tr.dataset.sym); e.target.closest('button').classList.add('done'); }
    else nav.load(tr.dataset.sym);
  });
  $('scrFilters').addEventListener('input', (e) => {
    const el = e.target;
    if (!el.name) return;
    st.f[el.name] = el.value;
    reload();
  });
  $('scrFilters').addEventListener('submit', (e) => e.preventDefault());
  renderKind();
  fetchPage(false);
  return () => { closed = true; seq++; };
}

// ================================================================ Heatmap
const PERIODS = [['change', '1T', 3], ['Perf.W', '1W', 6], ['Perf.1M', '1M', 10], ['Perf.3M', '3M', 15], ['Perf.YTD', 'YTD', 25], ['Perf.Y', '1J', 30]];

/** Farbe von Rot über Grau nach Grün, gesättigt bei ±lim %. */
function heatColor(v, lim) {
  if (v == null || !Number.isFinite(v)) return '#555a66';
  const k = Math.max(-1, Math.min(1, v / lim));
  const mid = [66, 70, 80], up = [8, 153, 129], dn = [242, 54, 69];
  const to = k >= 0 ? up : dn, a = Math.pow(Math.abs(k), 0.75);
  return `rgb(${mid.map((m, i) => Math.round(m + (to[i] - m) * a)).join(',')})`;
}

/** Squarified-Treemap: Werte (absteigend) auf ein Rechteck verteilen. */
function squarify(items, x, y, w, h) {
  const out = [];
  const total = items.reduce((s, it) => s + it.v, 0);
  if (!total || w <= 0 || h <= 0) return out;
  const scale = (w * h) / total;
  let rest = items.map((it) => ({ it, a: it.v * scale }));
  const worst = (row, side) => {
    const s = row.reduce((p, r) => p + r.a, 0);
    let mx = 0, mn = Infinity;
    for (const r of row) { mx = Math.max(mx, r.a); mn = Math.min(mn, r.a); }
    return Math.max((side * side * mx) / (s * s), (s * s) / (side * side * mn));
  };
  while (rest.length) {
    const side = Math.min(w, h);
    const row = [rest[0]];
    let i = 1;
    while (i < rest.length && worst([...row, rest[i]], side) <= worst(row, side)) row.push(rest[i++]);
    rest = rest.slice(i);
    const s = row.reduce((p, r) => p + r.a, 0);
    if (w >= h) {
      // Spalte links
      const cw = s / h;
      let yy = y;
      for (const r of row) { const rh = r.a / cw; out.push({ ...r.it, x, y: yy, w: cw, h: rh }); yy += rh; }
      x += cw; w -= cw;
    } else {
      const rh = s / w;
      let xx = x;
      for (const r of row) { const cw = r.a / rh; out.push({ ...r.it, x: xx, y, w: cw, h: rh }); xx += cw; }
      y += rh; h -= rh;
    }
  }
  return out;
}

// Heatmap: zoombar (Mausrad, Ziehen, Zwei-Finger-Zoom, Doppelklick = Sektor heranzoomen, Knöpfe) und live
// (Kurse über ein eigenes WebSocket-Abo; Farben, Prozent und Kurs ändern sich mit jedem Tick).
function renderHeatmap(root, nav, live) {
  const st = { kind: 'stocks', period: 'change', size: 'cap', ...store.get('hub.heat', {}) };
  let data = null, seq = 0;
  let base = null; // Aufteilung bei Zoom 1: { W, H, groups: [{ g, x, y, w, h, head }], tiles: [{ r, x, y, w, h }] }
  const vw = { z: 1, x: 0, y: 0 }; // Ausschnitt: Bildschirm = (Basis − x/y) · z
  const MAXZ = 16;
  const bySym = new Map(); // Symbol -> Zeile
  let els = new Map(); // Symbol -> Kachel-Element (nur sichtbare)
  let lastTick = 0, hoverSym = null;
  root.innerHTML = `<div class="hub-page heat-page">
    <div class="hub-bar"><div class="seg" id="hmKind"></div><div class="seg" id="hmPeriod"></div><div class="seg" id="hmSize"></div>
      <div class="hm-zoom"><button type="button" data-zoom="out" title="${escapeHtml(t('Herauszoomen'))}">−</button><b id="hmZoomVal">100 %</b><button type="button" data-zoom="in" title="${escapeHtml(t('Hineinzoomen'))}">+</button><button type="button" data-zoom="reset" title="${escapeHtml(t('Ganze Heatmap'))}">⤢</button></div>
      <span class="hm-live" id="hmLive" hidden><i></i>Live</span>
      <span class="grow"></span><div class="hm-legend" id="hmLegend"></div></div>
    <div class="hm-box" id="hmBox"><div class="hub-meta">${escapeHtml(t('Lade …'))}</div></div>
    <div class="hm-hint">${escapeHtml(t('Mausrad / zwei Finger: zoomen · Ziehen: verschieben · Doppelklick: Sektor heranzoomen'))}</div>
    <div class="hm-tip" id="hmTip" hidden></div>
  </div>`;
  const box = $('hmBox'), tip = $('hmTip');
  const save = () => store.set('hub.heat', st);
  const lim = () => PERIODS.find((p) => p[0] === st.period)[2];
  function renderBar() {
    $('hmKind').innerHTML = KINDS.map(([k, l]) => `<button type="button" data-kind="${k}" class="${k === st.kind ? 'active' : ''}">${escapeHtml(t(l))}</button>`).join('');
    $('hmPeriod').innerHTML = PERIODS.map(([k, l]) => `<button type="button" data-period="${k}" class="${k === st.period ? 'active' : ''}">${escapeHtml(t(l))}</button>`).join('');
    $('hmSize').innerHTML = [['cap', 'Nach Größe'], ['equal', 'Gleich groß']].map(([k, l]) => `<button type="button" data-size="${k}" class="${k === st.size ? 'active' : ''}">${escapeHtml(t(l))}</button>`).join('');
    const L = lim();
    $('hmLegend').innerHTML = [-L, -L / 2, 0, L / 2, L].map((v) => `<span style="background:${heatColor(v, L)}">${v > 0 ? '+' : ''}${fmtNum(v, Math.abs(v) < 2 ? 1 : 0)}%</span>`).join('');
  }

  // ---------------------------------------------------------------- Aufteilung (nur bei neuen Daten/Größe)
  function layout() {
    if (!data) return;
    const W = box.clientWidth, H = box.clientHeight;
    if (W < 50 || H < 50) return;
    const val = (r) => (st.size === 'equal' ? 1 : r.cap);
    const groups = new Map();
    for (const r of data.rows) {
      if (!groups.has(r.group)) groups.set(r.group, []);
      groups.get(r.group).push(r);
    }
    const gl = [...groups].map(([g, list]) => ({ g, list: list.sort((a, b) => val(b) - val(a)), v: list.reduce((s, r) => s + val(r), 0) })).sort((a, b) => b.v - a.v);
    const out = { W, H, groups: [], tiles: [] };
    for (const G of squarify(gl, 0, 0, W, H)) {
      const head = G.g && G.w > 60 && G.h > 40 ? 16 : 0;
      out.groups.push({ g: G.g, x: G.x, y: G.y, w: G.w, h: G.h, head });
      for (const T of squarify(G.list.map((r) => ({ r, v: val(r) })), G.x + 1, G.y + head + 1, G.w - 2, G.h - head - 2)) out.tiles.push({ r: T.r, x: T.x, y: T.y, w: T.w, h: T.h, G: out.groups.at(-1) });
    }
    // Größe geändert: Ausschnitt mitskalieren
    if (base && (base.W !== W || base.H !== H)) { vw.x *= W / base.W; vw.y *= H / base.H; }
    base = out;
    clampView();
    draw();
  }

  // ---------------------------------------------------------------- Zeichnen (bei jedem Zoom/Verschieben)
  const tileVal = (r) => r[st.period];
  const valTxt = (v) => (v == null ? '–' : (v > 0 ? '+' : '') + fmtNum(v, 2) + ' %');
  function draw() {
    if (!base) return;
    const { W, H } = base, z = vw.z;
    const S = (b) => ({ x: (b.x - vw.x) * z, y: (b.y - vw.y) * z, w: b.w * z, h: b.h * z });
    const vis = (s) => s.x < W && s.y < H && s.x + s.w > 0 && s.y + s.h > 0;
    const L = lim();
    const html = [];
    for (const G of base.groups) {
      if (!G.g) continue;
      const s = S(G);
      if (!vis(s)) continue;
      const fs = Math.min(18, 11 * Math.sqrt(z));
      html.push(`<div class="hm-group" style="left:${s.x}px;top:${s.y}px;width:${s.w}px;height:${s.h}px">${G.head ? `<span style="font-size:${fs}px">${escapeHtml(nameDe(G.g))}</span>` : ''}</div>`);
    }
    // Kacheln auf den sichtbaren Teil zuschneiden: Name und Prozent stehen dann mittig im sichtbaren Stück
    const clip = (s) => { const x = Math.max(0, s.x), y = Math.max(0, s.y); return { x, y, w: Math.min(W, s.x + s.w) - x, h: Math.min(H, s.y + s.h) - y }; };
    for (const T of base.tiles) {
      const full = S(T);
      if (!vis(full)) continue;
      const s = clip(full);
      const r = T.r, v = tileVal(r);
      const fs = Math.max(8, Math.min(z > 1 ? 44 : 28, Math.sqrt(s.w * s.h) / 5));
      const showName = s.w > 26 && s.h > 16, showVal = s.w > 34 && s.h > fs * 2.3;
      const showPrice = s.w > 80 && s.h > fs * 3.6, showDesc = s.w > 110 && s.h > fs * 4.6;
      html.push(`<div class="hm-tile" data-sym="${escapeHtml(r.symbol)}" style="left:${s.x}px;top:${s.y}px;width:${Math.max(0, s.w - 1)}px;height:${Math.max(0, s.h - 1)}px;background:${heatColor(v, L)};font-size:${fs}px">` +
        (showName ? `<b>${escapeHtml(r.name)}</b>` : '') + (showVal ? `<span data-v>${valTxt(v)}</span>` : '') +
        (showPrice ? `<em data-p>${price(r.close)}</em>` : '') + (showDesc ? `<small>${escapeHtml(r.description || '')}</small>` : '') + '</div>');
    }
    box.innerHTML = html.join('');
    els = new Map([...box.querySelectorAll('.hm-tile')].map((el) => [el.dataset.sym, el]));
    $('hmZoomVal').textContent = Math.round(z * 100) + ' %';
    box.classList.toggle('zoomed', z > 1.001);
  }
  let raf = 0;
  const drawSoon = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; draw(); }); };

  // ---------------------------------------------------------------- Zoomen und Verschieben
  function clampView() {
    if (!base) return;
    vw.z = Math.max(1, Math.min(MAXZ, vw.z));
    vw.x = Math.max(0, Math.min(base.W - base.W / vw.z, vw.x));
    vw.y = Math.max(0, Math.min(base.H - base.H / vw.z, vw.y));
  }
  /** Um den Bildschirmpunkt (px, py) zoomen. */
  function zoomAt(px, py, f) {
    if (!base) return;
    const bx = vw.x + px / vw.z, by = vw.y + py / vw.z;
    vw.z = Math.max(1, Math.min(MAXZ, vw.z * f));
    vw.x = bx - px / vw.z;
    vw.y = by - py / vw.z;
    clampView();
    drawSoon();
  }
  /** Ausschnitt auf ein Rechteck der Basis (Sektor) setzen; ist er schon so, ganz herauszoomen. */
  function zoomTo(rect) {
    const z = Math.min(MAXZ, Math.min(base.W / rect.w, base.H / rect.h) * 0.98);
    if (Math.abs(vw.z - z) / z < 0.05 && Math.abs(vw.x - (rect.x - (base.W / z - rect.w) / 2)) < 2) return reset();
    vw.z = z;
    vw.x = rect.x - (base.W / z - rect.w) / 2;
    vw.y = rect.y - (base.H / z - rect.h) / 2;
    clampView();
    drawSoon();
  }
  function reset() { vw.z = 1; vw.x = vw.y = 0; drawSoon(); }
  const local = (e) => { const b = box.getBoundingClientRect(); return { x: e.clientX - b.left, y: e.clientY - b.top }; };

  box.addEventListener('wheel', (e) => {
    if (!base) return;
    e.preventDefault();
    const p = local(e);
    zoomAt(p.x, p.y, Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0018)));
  }, { passive: false });

  const ptrs = new Map();
  let drag = null, moved = false;
  box.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    ptrs.set(e.pointerId, local(e));
    box.setPointerCapture(e.pointerId);
    if (ptrs.size === 1) { drag = { ...local(e) }; moved = false; }
    else drag = null;
  });
  box.addEventListener('pointermove', (e) => {
    if (!ptrs.has(e.pointerId)) return;
    const prev = ptrs.get(e.pointerId), cur = local(e);
    if (ptrs.size === 2) {
      // Zwei Finger: Abstand ändert den Zoom, Mitte verschiebt
      const [a, b] = [...ptrs.values()];
      const other = a === prev ? b : a;
      const d0 = Math.hypot(prev.x - other.x, prev.y - other.y), d1 = Math.hypot(cur.x - other.x, cur.y - other.y);
      const c0 = { x: (prev.x + other.x) / 2, y: (prev.y + other.y) / 2 }, c1 = { x: (cur.x + other.x) / 2, y: (cur.y + other.y) / 2 };
      if (d0 > 0) zoomAt(c1.x, c1.y, d1 / d0);
      vw.x -= (c1.x - c0.x) / vw.z; vw.y -= (c1.y - c0.y) / vw.z;
      clampView();
      moved = true;
    } else if (drag) {
      if (!moved && Math.hypot(cur.x - drag.x, cur.y - drag.y) < 5) { ptrs.set(e.pointerId, cur); return; }
      moved = true;
      tip.hidden = true;
      box.classList.add('dragging');
      vw.x -= (cur.x - prev.x) / vw.z;
      vw.y -= (cur.y - prev.y) / vw.z;
      clampView();
      drawSoon();
    }
    ptrs.set(e.pointerId, cur);
  });
  const up = (e) => {
    ptrs.delete(e.pointerId);
    if (!ptrs.size) { drag = null; box.classList.remove('dragging'); }
  };
  box.addEventListener('pointerup', up);
  box.addEventListener('pointercancel', up);
  box.addEventListener('dblclick', (e) => {
    if (!base) return;
    const p = local(e);
    const bx = vw.x + p.x / vw.z, by = vw.y + p.y / vw.z;
    const G = base.groups.find((g) => bx >= g.x && bx < g.x + g.w && by >= g.y && by < g.y + g.h);
    // Ohne Gruppen (Krypto): um den Punkt 2,5-fach heranzoomen
    // Sektor füllt schon fast alles (z. B. Technologie über die ganze Höhe): um den Punkt heranzoomen
    const fit = G ? Math.min(base.W / G.w, base.H / G.h) : 0;
    if (G && G.g && (fit >= 1.5 || vw.z > 1.05 && fit > vw.z * 1.2)) zoomTo(G);
    else zoomAt(p.x, p.y, vw.z >= MAXZ * 0.9 ? 1 / vw.z : 2.5);
  });

  // ---------------------------------------------------------------- Live-Kurse
  const offQuote = live?.on('xquote', (sym, q) => {
    const r = bySym.get(sym);
    if (!r) return;
    let changed = false;
    if (q.lp != null && r.close > 0 && q.lp !== r.close) {
      // Wertentwicklung über Woche/Monat/… mit dem neuen Kurs fortschreiben
      const f = q.lp / r.close;
      for (const [k] of PERIODS) if (k !== 'change' && r[k] != null) r[k] = ((1 + r[k] / 100) * f - 1) * 100;
      r.close = q.lp;
      changed = true;
    }
    if (q.chp != null && q.chp !== r.change) { r.change = q.chp; changed = true; }
    if (!changed) return;
    lastTick = Date.now();
    pendingSyms.add(sym);
    if (!liveRaf) liveRaf = requestAnimationFrame(flushLive);
  });
  const pendingSyms = new Set();
  let liveRaf = 0;
  function flushLive() {
    liveRaf = 0;
    const L = lim();
    for (const sym of pendingSyms) {
      const el = els.get(sym), r = bySym.get(sym);
      if (!el || !r) continue;
      const v = tileVal(r);
      el.style.background = heatColor(v, L);
      const vEl = el.querySelector('[data-v]'), pEl = el.querySelector('[data-p]');
      if (vEl) vEl.textContent = valTxt(v);
      if (pEl) pEl.textContent = price(r.close);
      el.classList.remove('tick');
      void el.offsetWidth; // Aufblitzen neu starten
      el.classList.add('tick');
      if (hoverSym === sym && !tip.hidden) renderTip(r);
    }
    pendingSyms.clear();
    $('hmLive').hidden = false;
  }
  const liveTimer = setInterval(() => { $('hmLive').classList.toggle('stale', Date.now() - lastTick > 60_000); }, 5000);

  async function load() {
    const id = ++seq;
    box.innerHTML = `<div class="hub-meta">${escapeHtml(t('Lade …'))}</div>`;
    try {
      const d = await api('/api/heatmap?kind=' + st.kind);
      if (id !== seq) return;
      data = d;
      bySym.clear();
      for (const r of d.rows) bySym.set(r.symbol, r);
      vw.z = 1; vw.x = vw.y = 0;
      base = null;
      layout();
      live?.subscribeExtraQuotes(d.rows.map((r) => r.symbol));
    } catch (e) {
      if (id === seq) box.innerHTML = `<div class="hub-meta">${escapeHtml(t('Fehler: {e}', { e: t(e.message) }))}</div>`;
    }
  }
  root.firstElementChild.addEventListener('click', (e) => {
    const k = e.target.closest('[data-kind]'), p = e.target.closest('[data-period]'), s = e.target.closest('[data-size]'), zb = e.target.closest('[data-zoom]');
    if (k) { st.kind = k.dataset.kind; save(); renderBar(); return load(); }
    if (p) { st.period = p.dataset.period; save(); renderBar(); return draw(); }
    if (s) { st.size = s.dataset.size; save(); renderBar(); base = null; vw.z = 1; vw.x = vw.y = 0; return layout(); }
    if (zb) {
      const W = box.clientWidth, H = box.clientHeight;
      if (zb.dataset.zoom === 'reset') return reset();
      return zoomAt(W / 2, H / 2, zb.dataset.zoom === 'in' ? 1.6 : 1 / 1.6);
    }
    if (moved) { moved = false; return; } // war ein Ziehen, kein Klick
    const tile = e.target.closest('.hm-tile');
    if (tile && e.detail < 2) {
      // kurz warten: ein Doppelklick zoomt statt den Chart zu öffnen (nur mit Maus)
      const sym = tile.dataset.sym, ctrl = e.ctrlKey || e.metaKey;
      const go = () => (ctrl ? nav.research : nav.load)(sym);
      if (e.pointerType === 'mouse' || (!e.pointerType && matchMedia('(hover: hover)').matches)) { clickTimer = setTimeout(go, 260); } else go();
    }
  });
  let clickTimer = 0;
  box.addEventListener('dblclick', () => clearTimeout(clickTimer), true);
  function renderTip(r) {
    tip.innerHTML = `<div class="sym">${logo(r.logoid, r.symbol, 22)}<span><b>${escapeHtml(r.name)}</b><small>${escapeHtml(r.description || '')}</small></span></div>` +
      `<dl><dt>${escapeHtml(t('Kurs'))}</dt><dd>${price(r.close)}</dd>` +
      PERIODS.map(([k, l]) => `<dt>${escapeHtml(t(l))}</dt><dd>${pct(r[k])}</dd>`).join('') +
      `<dt>${escapeHtml(t(st.kind === 'etfs' ? 'Fondsvolumen' : 'Börsenwert'))}</dt><dd>${big(r.cap)}</dd>` +
      (r.group ? `<dt>${escapeHtml(t(st.kind === 'stocks' ? 'Sektor' : 'Anlageklasse'))}</dt><dd>${escapeHtml(nameDe(r.group))}</dd>` : '') + '</dl>' +
      `<p class="hint">${escapeHtml(t('Klick: Chart · Strg+Klick: Research'))}</p>`;
  }
  box.addEventListener('mousemove', (e) => {
    const tile = e.target.closest('.hm-tile');
    if (!tile || !data || drag && moved) { tip.hidden = true; hoverSym = null; return; }
    const r = bySym.get(tile.dataset.sym);
    if (!r) return;
    if (hoverSym !== r.symbol || tip.hidden) { hoverSym = r.symbol; renderTip(r); }
    tip.hidden = false;
    const pr = root.getBoundingClientRect();
    let x = e.clientX - pr.left + 14, y = e.clientY - pr.top + 14;
    if (x + 260 > pr.width) x -= 280;
    if (y + tip.offsetHeight > pr.height) y = Math.max(0, pr.height - tip.offsetHeight - 4);
    tip.style.left = x + 'px';
    tip.style.top = y + 'px';
  });
  box.addEventListener('mouseleave', () => { tip.hidden = true; hoverSym = null; });
  const ro = new ResizeObserver(debounce(layout, 80));
  ro.observe(box);
  renderBar();
  load();
  return () => {
    seq++;
    ro.disconnect();
    offQuote?.();
    clearInterval(liveTimer);
    clearTimeout(clickTimer);
    cancelAnimationFrame(raf);
    cancelAnimationFrame(liveRaf);
    live?.subscribeExtraQuotes([]); // Heatmap zu: Live-Kurse abbestellen
  };
}
