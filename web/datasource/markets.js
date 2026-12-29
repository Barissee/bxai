// Marktübersicht: Screener, Heatmap, Research (Kennzahlen, Earnings, Dividenden, Finanzen, News,
// Saisonalität), Earnings-/Dividendenkalender (TradingView-Scanner, inoffiziell) und
// Wirtschaftskalender (öffentlicher Wochen-Feed von Forex Factory / faireconomy.media; Ist-Werte aus dem
// Wirtschaftskalender von TradingView, weil der Feed keine hat).
// Spaltennamen und Märkte stammen von TradingView und können sich dort ändern.
import { getScreener as scan } from '@mathieuc/tradingview/data';
import { candles } from './tradingview.js';

/** Scanner-Abfrage mit Zeitgrenze (die Bibliothek hat keine: hinge TradingView, hinge jede Anfrage bis zu 5 Minuten). */
export async function getScreener(query) {
  try {
    return await scan(query, { signal: AbortSignal.timeout(20_000) });
  } catch (e) {
    for (let c = e, i = 0; c && i < 4; c = c.cause, i++) {
      if (c.name === 'TimeoutError') throw Object.assign(new Error('TradingView antwortet gerade nicht – bitte gleich noch einmal versuchen.', { cause: e }), { code: 'TIMEOUT' });
    }
    throw e;
  }
}

const UA = { 'User-Agent': 'bxai (local app)' };

/** Kleiner Zwischenspeicher mit Ablaufzeit; gleichzeitige Abrufe desselben Schlüssels werden gebündelt. */
const cache = new Map();
async function cached(key, ms, fn) {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ms) return hit.value;
  if (hit?.pending) return hit.pending;
  const pending = fn().then(
    (value) => {
      cache.set(key, { at: Date.now(), value });
      if (cache.size > 500) cache.delete(cache.keys().next().value);
      return value;
    },
    (e) => {
      if (hit?.value !== undefined) cache.set(key, hit); // alten Stand behalten
      else cache.delete(key);
      throw e;
    },
  );
  cache.set(key, { ...(hit || {}), pending });
  return pending;
}

// ---------------------------------------------------------------- Universen
const US_EXCHANGES = ['NASDAQ', 'NYSE', 'AMEX'];
const PERF = ['change', 'Perf.W', 'Perf.1M', 'Perf.3M', 'Perf.YTD', 'Perf.Y'];

export const MARKETS = {
  stocks: {
    market: 'america',
    base: [
      { left: 'type', operation: 'equal', right: 'stock' },
      { left: 'is_primary', operation: 'equal', right: true },
      { left: 'exchange', operation: 'in_range', right: US_EXCHANGES },
    ],
    cap: 'market_cap_basic',
    columns: ['name', 'description', 'logoid', 'close', 'change', 'volume', 'relative_volume_10d_calc', 'market_cap_basic', 'price_earnings_ttm',
      'earnings_per_share_diluted_ttm', 'dividends_yield_current', 'sector', 'industry', 'Perf.W', 'Perf.1M', 'Perf.YTD', 'Perf.Y', 'Recommend.All', 'RSI', 'currency'],
    group: 'sector',
  },
  etfs: {
    market: 'america',
    base: [{ left: 'typespecs', operation: 'has', right: ['etf'] }, { left: 'exchange', operation: 'in_range', right: US_EXCHANGES }],
    cap: 'aum',
    columns: ['name', 'description', 'logoid', 'close', 'change', 'volume', 'relative_volume_10d_calc', 'aum', 'expense_ratio', 'dividends_yield_current',
      'asset_class.tr', 'focus.tr', 'issuer', 'index_tracked', 'Perf.W', 'Perf.1M', 'Perf.YTD', 'Perf.Y', 'currency'],
    group: 'asset_class.tr',
  },
  crypto: {
    market: 'coin',
    base: [],
    cap: 'market_cap_calc',
    columns: ['name', 'description', 'base_currency_logoid', 'close', 'change', '24h_vol_cmc', 'market_cap_calc', 'circulating_supply', 'crypto_total_rank',
      'crypto_common_categories.tr', 'Perf.W', 'Perf.1M', 'Perf.YTD', 'Perf.Y'],
    group: 'crypto_common_categories.tr',
  },
};

export const STOCK_SECTORS = ['Commercial Services', 'Communications', 'Consumer Durables', 'Consumer Non-Durables', 'Consumer Services', 'Distribution Services',
  'Electronic Technology', 'Energy Minerals', 'Finance', 'Health Services', 'Health Technology', 'Industrial Services', 'Miscellaneous', 'Non-Energy Minerals',
  'Process Industries', 'Producer Manufacturing', 'Retail Trade', 'Technology Services', 'Transportation', 'Utilities'];

/** Erlaubte Filter: Name -> (Wert) => Scanner-Filter. Zahlen kommen als Text aus der URL. */
const num = (v) => (v === '' || v == null || !Number.isFinite(Number(v)) ? null : Number(v));
function filtersFor(kind, p) {
  const m = MARKETS[kind];
  const f = [...m.base];
  const range = (col, lo, hi, k = 1) => {
    if (num(lo) != null) f.push({ left: col, operation: 'egreater', right: num(lo) * k });
    if (num(hi) != null) f.push({ left: col, operation: 'eless', right: num(hi) * k });
  };
  range('close', p.priceMin, p.priceMax);
  range('change', p.chgMin, p.chgMax);
  range(m.cap, p.capMin, p.capMax, 1e9); // in Milliarden
  if (kind === 'crypto') range('24h_vol_cmc', p.volMin, null, 1e6); // in Millionen
  else range('volume', p.volMin, null, 1e6);
  if (kind === 'stocks') {
    range('price_earnings_ttm', p.peMin, p.peMax);
    range('dividends_yield_current', p.divMin, null);
    if (p.sector && STOCK_SECTORS.includes(p.sector)) f.push({ left: 'sector', operation: 'equal', right: p.sector });
  }
  if (kind === 'etfs') {
    range('expense_ratio', null, p.terMax);
    range('dividends_yield_current', p.divMin, null);
  }
  const q = String(p.q || '').trim().slice(0, 32);
  if (q) f.push({ left: 'name,description', operation: 'match', right: q });
  return f;
}

const tidy = (kind, row) => {
  const v = row.values;
  const out = { symbol: row.symbol, ...v };
  if (kind === 'crypto') {
    out.logoid = v.base_currency_logoid;
    out.name = String(v.name || '').replace(/USD$/, '');
    const cats = (v['crypto_common_categories.tr'] || []).filter((c) => c !== 'Cryptocurrencies');
    out.group = cats[0] || 'Andere';
  } else out.group = v[MARKETS[kind].group] || 'Andere';
  out.cap = v[MARKETS[kind].cap] ?? null;
  return out;
};

/** Screener-Abfrage. p: { kind, sort, order, offset, limit, …Filter } */
export async function screener(p) {
  const kind = Object.hasOwn(MARKETS, p.kind ?? '') ? p.kind : 'stocks';
  const m = MARKETS[kind];
  const sortable = new Set([...m.columns, m.cap]);
  const sortBy = sortable.has(p.sort) ? p.sort : m.cap;
  const offset = Math.max(0, Math.min(5000, parseInt(p.offset, 10) || 0));
  const limit = Math.max(1, Math.min(200, parseInt(p.limit, 10) || 100));
  const filter = filtersFor(kind, p);
  const key = JSON.stringify(['scr', kind, sortBy, p.order, offset, limit, filter]);
  return cached(key, 30_000, async () => {
    const res = await getScreener({
      market: m.market,
      columns: m.columns,
      filter,
      sort: { sortBy, sortOrder: p.order === 'asc' ? 'asc' : 'desc' },
      range: [offset, offset + limit],
    });
    return { kind, total: res.totalCount, offset, rows: res.rows.map((r) => tidy(kind, r)) };
  });
}

/** Heatmap: die 200 größten Werte (nach Börsenwert bzw. Fondsvolumen), mit Gruppe und Wertentwicklung. */
export async function heatmap(kindIn) {
  const kind = Object.hasOwn(MARKETS, kindIn ?? '') ? kindIn : 'stocks';
  const m = MARKETS[kind];
  return cached('heat|' + kind, 60_000, async () => {
    const cols = [...new Set(['name', 'description', kind === 'crypto' ? 'base_currency_logoid' : 'logoid', 'close', m.cap, m.group, ...PERF])];
    const res = await getScreener({ market: m.market, columns: cols, filter: m.base, sort: { sortBy: m.cap, sortOrder: 'desc' }, range: [0, 200] });
    // Krypto: viele kleine Kategorien – Heatmap ohne Gruppen
    return { kind, rows: res.rows.map((r) => tidy(kind, r)).filter((r) => r.cap > 0).map((r) => (kind === 'crypto' ? { ...r, group: '' } : r)) };
  });
}

// ---------------------------------------------------------------- Research
const RESEARCH_COLS = ['name', 'description', 'logoid', 'type', 'typespecs', 'exchange', 'country', 'currency', 'fundamental_currency_code', 'sector', 'industry',
  'close', 'change', 'volume', 'average_volume_10d_calc', 'market_cap_basic', 'price_52_week_high', 'price_52_week_low', 'beta_1_year', 'number_of_employees',
  'float_shares_outstanding', 'Perf.W', 'Perf.1M', 'Perf.3M', 'Perf.YTD', 'Perf.Y', 'Recommend.All',
  // Bewertung und Ertrag
  'price_earnings_ttm', 'price_book_fq', 'price_sales_current', 'earnings_per_share_diluted_ttm', 'gross_margin_ttm', 'operating_margin_ttm', 'net_margin_ttm',
  'return_on_equity_fq', 'total_revenue_ttm', 'net_income_ttm', 'free_cash_flow_ttm', 'total_debt_fq', 'total_assets_fq',
  // Earnings
  'earnings_release_date', 'earnings_release_next_date', 'earnings_release_next_time', 'earnings_per_share_fq', 'earnings_per_share_forecast_fq',
  'earnings_per_share_forecast_next_fq', 'revenue_fq', 'revenue_forecast_fq', 'revenue_forecast_next_fq',
  // Dividenden
  'dividends_yield_current', 'dividends_per_share_fq', 'dps_common_stock_prim_issue_fy', 'dividend_payout_ratio_ttm', 'dividend_ex_date_recent',
  'dividend_ex_date_upcoming', 'dividend_payment_date_recent', 'dividend_amount_upcoming',
  // Historie (neueste zuerst)
  'fiscal_period_fy_h', 'total_revenue_fy_h', 'gross_profit_fy_h', 'net_income_fy_h', 'free_cash_flow_fy_h', 'total_assets_fy_h', 'total_debt_fy_h',
  'earnings_per_share_basic_fy_h', 'dps_common_stock_prim_issue_fy_h', 'total_revenue_fq_h', 'net_income_fq_h', 'earnings_per_share_diluted_fq_h',
  // Kursblatt am Handy (Schlüsseldaten, Erträge jährlich/vierteljährlich)
  'earnings_per_share_diluted_fy_h', 'earnings_per_share_forecast_next_fy', 'fiscal_period_end_fq', 'average_volume_30d_calc',
  'total_shares_outstanding_fundamental', 'net_income_fy', 'total_revenue_fy', 'earnings_per_share_basic_ttm',
  // ETF
  'aum', 'expense_ratio', 'asset_class.tr', 'focus.tr', 'issuer', 'index_tracked', 'nav_discount_premium',
  // Krypto
  'market_cap_calc', 'circulating_supply', 'crypto_total_rank', '24h_vol_cmc', 'crypto_common_categories.tr'];

// Die Quelle hat die Ex-Tage umbenannt (Dezember 2026 bemerkt: die alten Namen liefern nichts mehr) – hier heißen sie weiter wie bisher
const EX_DAYS = { dividend_ex_date_recent: 'ex_dividend_date_recent', dividend_ex_date_upcoming: 'ex_dividend_date_upcoming' };
const exDays = (v) => v && Object.fromEntries(Object.entries(v).map(([k, x]) => [EX_DAYS[k] || k, x]));

/** Kennzahlen eines Symbols (soweit TradingView sie hat). */
export async function research(symbol) {
  return cached('res|' + symbol, 10 * 60_000, async () => {
    const market = symbol.startsWith('CRYPTO:') ? 'coin' : 'global';
    let res = await getScreener({ market, columns: RESEARCH_COLS, symbols: [symbol] });
    if (!res.rows.length && market !== 'coin') {
      // z. B. Krypto-Paare oder Devisen: im passenden Universum suchen
      for (const m of ['crypto', 'forex', 'cfd', 'futures']) {
        try {
          res = await getScreener({ market: m, columns: ['name', 'description', 'close', 'change', 'Perf.W', 'Perf.1M', 'Perf.3M', 'Perf.YTD', 'Perf.Y', 'currency'], symbols: [symbol] });
          if (res.rows.length) break;
        } catch { /* nächstes Universum */ }
      }
    }
    const v = exDays(res.rows[0]?.values) || null;
    return { symbol, data: v };
  });
}

// ---------------------------------------------------------------- RS-Rating
// Stärke 1–99 gegen alle US-Aktien (Stammaktien und ADRs an NASDAQ, NYSE, AMEX): 99 = besser als 99 % der anderen.
// Gewichtung wie üblich: letztes Quartal 40 %, die drei davor je 20 %. Mit logarithmischen Renditen braucht das nur
// zwei Werte: 0,4·r(3M) + 0,2·(r(1J) − r(3M)) = 0,2·(r(3M) + r(1J)).
const RS_COLS = ['typespecs', 'type', 'exchange', 'Perf.3M', 'Perf.6M', 'Perf.Y'];
const logRet = (pct) => (pct > -100 ? Math.log(1 + pct / 100) : -10);
/** { rs, rs3, rs6 } Vergleichswerte; null bei Aktien, die noch keine drei Monate gehandelt werden (3M = 1J). */
function rsScores(v) {
  const [q, h, y] = [v['Perf.3M'], v['Perf.6M'], v['Perf.Y']];
  if (![q, h, y].every(Number.isFinite) || q === y) return null;
  return { rs: logRet(q) + logRet(y), rs3: q, rs6: h };
}

/** Sortierte Vergleichswerte aller US-Aktien (eine Abfrage, 15 Minuten gemerkt). */
const rsTable = () => cached('rs|table', 15 * 60_000, async () => {
  const res = await getScreener({
    market: 'america',
    columns: RS_COLS,
    filter: [{ left: 'type', operation: 'in_range', right: ['stock', 'dr'] }, { left: 'exchange', operation: 'in_range', right: US_EXCHANGES }],
    sort: { sortBy: 'market_cap_basic', sortOrder: 'desc' },
    range: [0, 10_000],
  });
  const all = res.rows.filter((r) => !(r.values.typespecs || []).includes('preferred')).map((r) => rsScores(r.values)).filter(Boolean);
  if (all.length < 1000) throw new Error('RS-Rating: zu wenige Aktien (' + all.length + ')');
  return Object.fromEntries(['rs', 'rs3', 'rs6'].map((k) => [k, Float64Array.from(all, (x) => x[k]).sort()]));
});

/** Rang 1–99 von x in der sortierten Liste a (Anteil der schwächeren Aktien). */
function rank(a, x) {
  let lo = 0, hi = a.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (a[m] < x) lo = m + 1; else hi = m; }
  return Math.min(99, Math.max(1, Math.round((lo / a.length) * 100)));
}

/** RS-Rating einer US-Aktie (oder eines US-ETFs, verglichen mit den Aktien); { rs: null }, wenn es keins gibt. */
export function rsRating(symbol) {
  return cached('rs|' + symbol, 5 * 60_000, async () => {
    const res = await getScreener({ market: 'america', columns: RS_COLS, symbols: [symbol] });
    const v = res.rows[0]?.values;
    const s = v && US_EXCHANGES.includes(v.exchange) && ['stock', 'dr', 'fund'].includes(v.type) ? rsScores(v) : null;
    if (!s) return { symbol, rs: null };
    const tab = await rsTable();
    return { symbol, rs: rank(tab.rs, s.rs), rs3: rank(tab.rs3, s.rs3), rs6: rank(tab.rs6, s.rs6), n: tab.rs.length };
  });
}

/** Bereiche des allgemeinen Newsfeeds (Märkte › News). */
export const NEWS_CATEGORIES = ['base', 'stock', 'etf', 'crypto', 'forex', 'index', 'futures', 'bond', 'economic'];
/** Schlagzeilen (TradingView-Newsfeed); ohne Symbol allgemeine Marktnachrichten des Bereichs `category`. */
export async function news(symbol, lang = 'en', category = 'base') {
  const l = /^[a-z]{2}$/.test(lang) ? lang : 'en';
  const cat = NEWS_CATEGORIES.includes(category) ? category : 'base';
  return cached(`news|${symbol || ''}|${l}|${symbol ? '' : cat}`, 5 * 60_000, async () => {
    const u = new URL('https://news-headlines.tradingview.com/v2/headlines');
    u.searchParams.set('client', 'web');
    u.searchParams.set('lang', l);
    if (symbol) u.searchParams.set('symbol', symbol);
    else u.searchParams.set('category', cat);
    const r = await fetch(u, { headers: UA, signal: AbortSignal.timeout(15_000) });
    if (!r.ok) throw new Error(`Nachrichten nicht erreichbar (HTTP ${r.status})`);
    const j = await r.json();
    return (j.items || []).slice(0, symbol ? 60 : 120).map((n) => ({
      id: n.id,
      title: n.title,
      source: n.source || n.provider,
      published: n.published,
      urgency: n.urgency,
      link: n.link || (n.storyPath ? 'https://www.tradingview.com' + n.storyPath : null),
      symbols: (n.relatedSymbols || []).map((s) => s.symbol).slice(0, 6),
    }));
  });
}

/** Saisonalität: Monatsrenditen je Jahr aus Monatskerzen, dazu Mittelwert, Median und Anteil positiver Jahre. */
export async function seasonals(symbol) {
  return cached('season|' + symbol, 6 * 3600_000, async () => {
    const bars = await candles({ symbol, timeframe: 'M', count: 360 });
    const years = {};
    for (let i = 1; i < bars.length; i++) {
      const prev = bars[i - 1].close, b = bars[i];
      if (!(prev > 0)) continue;
      const d = new Date(b.time * 1000);
      const y = d.getUTCFullYear(), m = d.getUTCMonth();
      (years[y] ||= new Array(12).fill(null))[m] = ((b.close - prev) / prev) * 100;
    }
    const stats = Array.from({ length: 12 }, (_, m) => {
      const vals = Object.values(years).map((r) => r[m]).filter((x) => x != null);
      if (!vals.length) return { avg: null, median: null, pos: null, n: 0 };
      const s = [...vals].sort((a, b) => a - b);
      const median = s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
      return { avg: vals.reduce((a, b) => a + b, 0) / vals.length, median, pos: (vals.filter((x) => x > 0).length / vals.length) * 100, n: vals.length };
    });
    return { symbol, years, stats };
  });
}

/** Earnings der Woche (US-Aktien ab 1 Mrd. Börsenwert), nach Börsenwert sortiert. */
export async function earningsCalendar(from, to) {
  return cached(`earn|${from}|${to}`, 15 * 60_000, async () => {
    const base = ['name', 'description', 'logoid', 'close', 'change', 'market_cap_basic', 'sector'];
    const cap = { left: 'market_cap_basic', operation: 'egreater', right: 1e9 };
    const q = (cols, field) => getScreener({
      market: 'america',
      columns: [...base, ...cols],
      filter: [...MARKETS.stocks.base, { left: field, operation: 'in_range', right: [from, to] }, cap],
      sort: { sortBy: 'market_cap_basic', sortOrder: 'desc' },
      range: [0, 300],
    });
    // kommende Termine und – für vergangene Tage im Zeitraum – bereits gemeldete Zahlen
    const [next, done] = await Promise.all([
      q(['earnings_release_next_date', 'earnings_release_next_time', 'earnings_per_share_forecast_next_fq', 'revenue_forecast_next_fq'], 'earnings_release_next_date'),
      q(['earnings_release_date', 'earnings_per_share_fq', 'earnings_per_share_forecast_fq', 'revenue_fq', 'revenue_forecast_fq'], 'earnings_release_date'),
    ]);
    const out = next.rows.map((r) => {
      const v = r.values;
      return { symbol: r.symbol, ...v, date: v.earnings_release_next_date, when: v.earnings_release_next_time, epsEst: v.earnings_per_share_forecast_next_fq, revEst: v.revenue_forecast_next_fq };
    });
    const seen = new Set(out.map((r) => r.symbol));
    for (const r of done.rows) {
      if (seen.has(r.symbol)) continue;
      const v = r.values;
      out.push({ symbol: r.symbol, ...v, date: v.earnings_release_date, reported: true, eps: v.earnings_per_share_fq, epsEst: v.earnings_per_share_forecast_fq, rev: v.revenue_fq, revEst: v.revenue_forecast_fq });
    }
    return out.sort((a, b) => (b.market_cap_basic || 0) - (a.market_cap_basic || 0));
  });
}

/** Ex-Dividenden-Termine im Zeitraum (US-Aktien und ETFs ab 1 Mrd.). */
export async function dividendCalendar(from, to) {
  return cached(`div|${from}|${to}`, 30 * 60_000, async () => {
    const res = await getScreener({
      market: 'america',
      columns: ['name', 'description', 'logoid', 'close', 'market_cap_basic', 'aum', 'dividend_ex_date_upcoming', 'dividend_amount_upcoming', 'dividends_yield_current', 'type'],
      filter: [{ left: 'exchange', operation: 'in_range', right: US_EXCHANGES }, { left: 'dividend_ex_date_upcoming', operation: 'in_range', right: [from, to] }],
      sort: { sortBy: 'market_cap_basic', sortOrder: 'desc' },
      range: [0, 300],
    });
    // Vorzugsaktien u. ä. (BAC/PN) auslassen
    return res.rows.map((r) => ({ symbol: r.symbol, ...exDays(r.values) })).filter((r) => (r.market_cap_basic || r.aum || 0) >= 1e9 && !String(r.name).includes('/'));
  });
}

/** Letzter guter Stand gilt weiter, wenn die Quelle kurz nicht antwortet oder bremst (HTTP 429). */
let econOld = null;
const keepEcon = (load) => load().then((list) => (econOld = list), (e) => {
  if (!econOld) throw e;
  console.warn(e.message, '– letzter Stand gilt weiter');
  return econOld;
});
/**
 * Wirtschaftskalender dieser Woche (Forex Factory). Der Feed wird höchstens alle 30 Minuten abgefragt.
 * Zeiten kommen als ISO mit Offset; die Webseite rechnet sie in die eigene Zeitzone um.
 * Der Feed hat keine Ist-Werte: mit { actuals: true } kommen sie aus dem TradingView-Kalender dazu (für die Seite;
 * die Mitteilungen in push.js brauchen sie nicht und fragen TradingView deshalb nicht an).
 */
export async function economicCalendar({ actuals = false } = {}) {
  const list = await cached('econ', 30 * 60_000, () => keepEcon(async () => {
    const r = await fetch('https://nfs.faireconomy.media/ff_calendar_thisweek.json', { headers: UA, signal: AbortSignal.timeout(15_000) });
    if (!r.ok) throw new Error(`Wirtschaftskalender nicht erreichbar (HTTP ${r.status})`);
    const list = await r.json();
    return list.map((e) => ({
      title: e.title,
      currency: e.country,
      time: Math.round(Date.parse(e.date) / 1000),
      allDay: /T00:00:00/.test(e.date) && /all day|tentative/i.test(e.time || '') ? true : undefined,
      impact: e.impact, // High | Medium | Low | Holiday
      forecast: e.forecast || '',
      previous: e.previous || '',
      actual: e.actual || '',
    }));
  }));
  if (!actuals) return list;
  const now = Date.now() / 1000;
  const due = list.filter((e) => !e.allDay && !e.actual && e.time <= now + 60);
  if (!due.length) return list;
  let tv;
  try {
    const day = 86400;
    tv = await tvCalendar(Math.floor(Math.min(...due.map((e) => e.time)) / day) * day - day, Math.ceil(now / day) * day + day);
    tvCalErr = '';
  } catch (e) {
    if (e.message !== tvCalErr) console.warn('Wirtschaftskalender: Ist-Werte von TradingView nicht geladen:', e.message);
    tvCalErr = e.message;
    return list; // ohne Ist-Werte, wie bisher
  }
  return mergeActuals(list, tv);
}

// ---------------------------------------------------------------- Ist-Werte (TradingView-Kalender)

let tvCalErr = '';
/** Veröffentlichte Werte im Zeitraum (Unix-Sekunden, auf Tage gerundet: gleicher Schlüssel für alle). Höchstens einmal pro Minute. */
function tvCalendar(from, to) {
  return cached(`tvcal:${from}:${to}`, 60_000, async () => {
    const u = new URL('https://economic-calendar.tradingview.com/events');
    u.searchParams.set('from', new Date(from * 1000).toISOString());
    u.searchParams.set('to', new Date(to * 1000).toISOString());
    u.searchParams.set('countries', 'US,EU,DE,FR,IT,ES,GB,JP,CN,CH,CA,AU,NZ');
    // ohne Origin antwortet der Kalender mit 403
    const r = await fetch(u, { headers: { ...UA, Origin: 'https://www.tradingview.com' }, signal: AbortSignal.timeout(15_000) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const j = await r.json();
    return (Array.isArray(j.result) ? j.result : [])
      .filter((e) => typeof e.actual === 'number' && Number.isFinite(e.actual))
      .map((e) => ({
        title: String(e.title || ''), currency: e.currency, time: Date.parse(e.date) / 1000, unit: e.unit, scale: e.scale, actual: e.actual,
        actualAbs: tvAbs(e.actual, e.actualRaw, e.scale), previousAbs: tvAbs(e.previous, e.previousRaw, e.scale), forecastAbs: tvAbs(e.forecast, e.forecastRaw, e.scale),
      }));
  });
}

const MULT = { '': 1, '%': 1, K: 1e3, M: 1e6, B: 1e9, T: 1e12 };
/**
 * Forex-Factory-Wert („-0.1%“, „227K“, „1.82T“) -> { abs (absolute Zahl), suffix, decs, step (Rundungsschritt, absolut) }
 * oder null (leer, „5.02|2.5“ …).
 */
function ffVal(s) {
  const m = /^\s*<?\s*([-+]?\d+(?:\.(\d+))?)\s*([%KMBT]?)\s*$/i.exec(String(s ?? '').replace(/,/g, ''));
  if (!m) return null;
  const suffix = m[3].toUpperCase(), decs = (m[2] || '').length;
  return { abs: Number(m[1]) * MULT[suffix], suffix, decs, step: 10 ** -decs * MULT[suffix] };
}
/** TradingView-Wert absolut (…Raw; sonst Wert mal Größenordnung). */
const tvAbs = (v, raw, scale) => (typeof raw === 'number' ? raw : typeof v === 'number' ? v * (MULT[scale] || 1) : null);
const near = (f, b) => !!f && b != null && Math.abs(f.abs - b) <= 0.51 * f.step + 0.005 * Math.abs(b);
// deutlich anders (nicht nur gerundet oder leicht revidiert): wohl ein anderer Wert
const apart = (f, b) => !!f && b != null && Math.abs(f.abs - b) > f.step + 0.25 * Math.max(Math.abs(f.abs), Math.abs(b));
const decsOf = (v) => Math.min(3, (String(v).split('.')[1] || '').length);

// Gleiche Bedeutung, andere Namen bei Forex Factory und TradingView
const TITLE_SYN = [
  [/\bm\/m\b/g, ' mom '], [/\by\/y\b/g, ' yoy '], [/\bq\/q\b/g, ' qoq '],
  [/\bcpi\b/g, ' inflation rate '],
  [/\b(?:federal funds|official cash|cash|overnight|policy|main refinancing|bank|benchmark|refinancing) rate\b/g, ' interest rate '],
  [/\bnon-farm employment change\b/g, ' non farm payrolls '],
  [/\bunemployment claims\b/g, ' initial jobless claims '],
  [/\btrade balance\b/g, ' balance of trade '],
  [/\blabour\b/g, ' labor '],
  [/\b(?:german|french|italian|spanish|flash|prelim|final|revised|decision)\b/g, ' '],
];
const TITLE_STOP = new Set(['the', 'of', 'and', 's']);
function titleTokens(title) {
  let x = ` ${title.toLowerCase()} `;
  for (const [re, r] of TITLE_SYN) x = x.replace(re, r);
  return new Set(x.split(/[^a-z0-9]+/).filter((w) => w && !TITLE_STOP.has(w)));
}
const PERIODS = ['mom', 'yoy', 'qoq'];

/** Wie gut passt ein TradingView-Termin zu einem von Forex Factory (gleiche Währung vorausgesetzt)? */
function matchScore(ff, tv) {
  const a = titleTokens(ff.title), b = titleTokens(tv.title);
  const common = [...a].filter((w) => b.has(w)).length;
  let score = (4 * common) / (a.size + b.size - common || 1);
  const prev = ffVal(ff.previous), fc = ffVal(ff.forecast);
  if (near(prev, tv.previousAbs)) score += 3;
  else if (apart(prev, tv.previousAbs)) score -= 2; // anderer Vorwert: wohl eine andere Zahl
  if (near(fc, tv.forecastAbs)) score += 2;
  const pa = PERIODS.find((p) => a.has(p)), pb = PERIODS.find((p) => b.has(p));
  if (pa && pb && pa !== pb) score -= 5; // m/m ist nicht y/y
  if (a.has('core') !== b.has('core')) score -= 3; // Kernrate ist nicht Gesamtrate
  const dt = Math.abs(tv.time - ff.time);
  if (dt > 300) score -= 1 + (2 * dt) / 3600; // andere Uhrzeit (kommt vor, z. B. China): nur mit passenden Werten
  return score;
}

/** Ist-Wert in der Schreibweise von Forex Factory (Größenordnung K/M/B/T, Nachkommastellen, %), sonst wie bei TradingView. */
function fmtActual(tv, ff) {
  const ref = ffVal(ff.previous) || ffVal(ff.forecast);
  if (ref && /^[KMBT]$/.test(ref.suffix)) return (tv.actualAbs / MULT[ref.suffix]).toFixed(ref.decs) + ref.suffix;
  if (ref) return tv.actual.toFixed(Math.max(ref.decs, decsOf(tv.actual))) + ref.suffix;
  return tv.actual.toFixed(decsOf(tv.actual)) + (tv.unit === '%' ? '%' : '') + (/^[KMBT]$/.test(tv.scale || '') ? tv.scale : '');
}

/** Ist-Werte zuordnen: je Währung, bis 1 Stunde Abstand; das am besten passende Paar zuerst, jeder Wert nur einmal. */
function mergeActuals(list, tv) {
  const out = list.map((e) => ({ ...e }));
  const pairs = [];
  out.forEach((ff, i) => {
    if (ff.allDay || ff.actual) return;
    tv.forEach((x, j) => {
      if (x.currency !== ff.currency || Math.abs(x.time - ff.time) > 3600) return;
      const score = matchScore(ff, x);
      if (score >= 3) pairs.push({ i, j, score });
    });
  });
  pairs.sort((a, b) => b.score - a.score);
  const usedFf = new Set(), usedTv = new Set();
  for (const p of pairs) {
    if (usedFf.has(p.i) || usedTv.has(p.j)) continue;
    usedFf.add(p.i);
    usedTv.add(p.j);
    out[p.i].actual = fmtActual(tv[p.j], out[p.i]);
  }
  return out;
}
