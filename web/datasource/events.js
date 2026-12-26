// Ereignisse eines Symbols für die Marker unten im Chart: Earnings (E), Dividenden (D) und News (Blitz).
//
//   Earnings:   Termine aus den Pflichtmeldungen bei der US-Börsenaufsicht (SEC EDGAR: 8-K mit Punkt 2.02
//               „Results of Operations“ = Zahlen veröffentlicht), mit Uhrzeit (vor/nach Börsenschluss).
//               EPS, Schätzung und Überraschung der letzten 4 Quartale von Nasdaq, nächster Termin und
//               Schätzung von TradingView. Nicht-US-Aktien: nur letzter und nächster Termin (TradingView).
//   Dividenden: ganze Historie von Nasdaq (Ex-Tag, Betrag, Zahltag), nächster Ex-Tag von TradingView.
//   News:       Schlagzeilen von TradingView (markets.news).
//
// Rückgabe: { earnings: [...], dividends: [...], news: [...] }, jeweils mit t (Unix-Sekunden) und date
// (JJJJ-MM-TT, Tag an der Börse in New York) – die Seite ordnet Tageskerzen nach date, kürzere nach t zu.
import { research, news as newsOf } from './markets.js';

const UA = { 'User-Agent': 'bxai/1.0 (personal charting app)', Accept: 'application/json' };
const SEC_UA = { 'User-Agent': 'bxai.one charting client', Accept: 'application/json' };
const US = /^(NASDAQ|NYSE|AMEX|ARCA|BATS|NYSEARCA|CBOE):/;

const cache = new Map();
async function cached(key, ms, fn) {
  const hit = cache.get(key);
  if (hit?.value !== undefined && Date.now() - hit.at < ms) return hit.value;
  if (hit?.pending) return hit.pending;
  const pending = fn().then(
    (value) => { cache.set(key, { at: Date.now(), value }); if (cache.size > 400) cache.delete(cache.keys().next().value); return value; },
    (e) => { if (hit?.value !== undefined) cache.set(key, hit); else cache.delete(key); throw e; },
  );
  cache.set(key, { ...(hit || {}), pending });
  return pending;
}

async function getJson(url, headers = UA, timeout = 20_000) {
  const r = await fetch(url, { headers, signal: AbortSignal.timeout(timeout) });
  if (!r.ok) throw new Error(`${new URL(url).host}: HTTP ${r.status}`);
  return r.json();
}

// ---------------------------------------------------------------- Zeit
const NY = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
/** Unix-Sekunden -> { date: 'JJJJ-MM-TT', min: Minute des Tages } in New York */
function nyOf(t) {
  const p = Object.fromEntries(NY.formatToParts(new Date(t * 1000)).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, min: Number(p.hour) * 60 + Number(p.minute) };
}
/** 'MM/DD/YYYY' oder 'M/D/YYYY' -> 'JJJJ-MM-TT' */
function usDate(s) {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(String(s || '').trim());
  return m ? `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}` : null;
}
/** Tag ohne Uhrzeit -> Unix-Sekunden zur Eröffnung in New York (ca. 14:30 UTC; für Intraday-Kerzen) */
const openOf = (date) => Math.round(Date.parse(date + 'T14:30:00Z') / 1000);
const dayDiff = (a, b) => Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000;
const num = (v) => {
  if (v == null || v === '' || v === 'N/A' || v === '--') return null;
  const n = Number(String(v).replace(/[$,%\s]/g, ''));
  return Number.isFinite(n) ? n : null;
};
/** Minute des Tages -> vor Börsenbeginn / während / nach Börsenschluss */
const whenOf = (min) => (min < 9 * 60 + 30 ? 'bmo' : min >= 16 * 60 ? 'amc' : 'dmh');

// ---------------------------------------------------------------- SEC: Earnings-Termine
const secCiks = () => cached('sec:tickers', 24 * 3600_000, async () => {
  const j = await getJson('https://www.sec.gov/files/company_tickers.json', SEC_UA, 30_000);
  const m = new Map();
  for (const x of Object.values(j)) m.set(String(x.ticker).toUpperCase(), String(x.cik_str).padStart(10, '0'));
  return m;
});

async function secEarnings(ticker) {
  const ciks = await secCiks();
  const cik = ciks.get(ticker) || ciks.get(ticker.replace(/\./g, '-')); // BRK.B (TradingView) = BRK-B (SEC)
  if (!cik) return [];
  return cached('sec:' + cik, 12 * 3600_000, async () => {
    const j = await getJson(`https://data.sec.gov/submissions/CIK${cik}.json`, SEC_UA, 30_000);
    const f = j?.filings?.recent;
    if (!f?.form) return [];
    const out = [];
    for (let i = 0; i < f.form.length; i++) {
      if (f.form[i] !== '8-K' || !/(^|,)\s*2\.02/.test(f.items?.[i] || '')) continue;
      const t = Math.round(Date.parse(f.acceptanceDateTime?.[i] || f.filingDate[i]) / 1000);
      if (!t) continue;
      const ny = nyOf(t);
      // gleicher Tag doppelt (berichtigte Meldung): nur einmal
      if (out.some((e) => e.date === ny.date)) continue;
      out.push({ t, date: ny.date, when: whenOf(ny.min) });
    }
    return out;
  });
}

// ---------------------------------------------------------------- Nasdaq: EPS und Dividenden
const nasdaqSurprise = (ticker) => cached('nq:eps:' + ticker, 6 * 3600_000, async () => {
  const j = await getJson(`https://api.nasdaq.com/api/company/${encodeURIComponent(ticker)}/earnings-surprise`);
  return (j?.data?.earningsSurpriseTable?.rows || []).map((r) => ({
    date: usDate(r.dateReported), quarter: r.fiscalQtrEnd || null,
    eps: num(r.eps), epsEst: num(r.consensusForecast), surprise: num(r.percentageSurprise),
  })).filter((r) => r.date);
});

const nasdaqDividends = (ticker) => cached('nq:div:' + ticker, 6 * 3600_000, async () => {
  for (const cls of ['stocks', 'etf']) {
    let j;
    try { j = await getJson(`https://api.nasdaq.com/api/quote/${encodeURIComponent(ticker)}/dividends?assetclass=${cls}`); } catch { continue; }
    const rows = j?.data?.dividends?.rows;
    if (!rows?.length) continue;
    return rows.map((r) => ({ date: usDate(r.exOrEffDate), amount: num(r.amount), pay: usDate(r.paymentDate), type: r.type || null }))
      .filter((r) => r.date && r.amount != null);
  }
  return [];
});

// Ersatz, wenn Nasdaq keine Historie hat (z. B. ETFs wie SPY): Yahoo-Kursdaten mit Dividenden-Ereignissen
const YAHOO_UA = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36', Accept: 'application/json' };
const yahooDividends = (ticker) => cached('yh:div:' + ticker, 6 * 3600_000, async () => {
  const j = await getJson(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ticker.replace(/\./g, '-'))}?range=max&interval=3mo&events=div`, YAHOO_UA);
  const ev = j?.chart?.result?.[0]?.events?.dividends || {};
  return Object.values(ev).filter((x) => x.date > 0 && x.amount > 0).map((x) => ({ date: nyOf(x.date).date, amount: x.amount }));
});

// ---------------------------------------------------------------- Zusammenstellen
const tvDate = (s) => (s > 0 ? nyOf(s).date : null);

async function buildEarnings(sym, ticker, d) {
  const us = US.test(sym);
  const [sec, nq] = await Promise.all([
    us ? secEarnings(ticker).catch(() => []) : [],
    us ? nasdaqSurprise(ticker).catch(() => []) : [],
  ]);
  const list = sec.map((e) => ({ ...e }));
  // EPS der letzten Quartale an den passenden Termin hängen (bis 3 Tage Abstand); ohne SEC-Termin als eigener Eintrag
  for (const r of nq) {
    const e = list.find((x) => dayDiff(x.date, r.date) <= 3);
    if (e) Object.assign(e, { eps: r.eps, epsEst: r.epsEst, surprise: r.surprise, quarter: r.quarter });
    else list.push({ t: openOf(r.date), date: r.date, eps: r.eps, epsEst: r.epsEst, surprise: r.surprise, quarter: r.quarter });
  }
  if (d) {
    // letzter Termin von TradingView (z. B. Nicht-US-Aktien ohne SEC/Nasdaq)
    const last = tvDate(d.earnings_release_date);
    if (last && !list.some((x) => dayDiff(x.date, last) <= 3)) {
      const eps = d.earnings_per_share_fq, est = d.earnings_per_share_forecast_fq;
      list.push({ t: d.earnings_release_date, date: last, eps, epsEst: est, surprise: eps != null && est ? ((eps - est) / Math.abs(est)) * 100 : null });
    }
    // nächster Termin mit Schätzung
    const next = tvDate(d.earnings_release_next_date);
    if (next && !list.some((x) => dayDiff(x.date, next) <= 3)) {
      list.push({
        t: d.earnings_release_next_date, date: next, upcoming: true,
        when: { 1: 'amc', '-1': 'bmo' }[d.earnings_release_next_time] || null,
        epsEst: d.earnings_per_share_forecast_next_fq ?? null, revEst: d.revenue_forecast_next_fq ?? null,
      });
    }
  }
  const today = nyOf(Date.now() / 1000).date;
  for (const e of list) if (e.date > today) e.upcoming = true;
  return list.sort((a, b) => a.t - b.t);
}

async function buildDividends(sym, ticker, d) {
  let rows = US.test(sym) ? await nasdaqDividends(ticker).catch(() => []) : [];
  if (US.test(sym) && !rows.length) rows = await yahooDividends(ticker).catch(() => []);
  const list = rows.map((r) => ({ ...r, t: openOf(r.date) }));
  if (d) {
    const add = (s, amount) => {
      const date = tvDate(s);
      if (date && !list.some((x) => dayDiff(x.date, date) <= 3)) list.push({ t: openOf(date), date, amount: amount ?? null });
    };
    add(d.ex_dividend_date_recent, d.dividends_per_share_fq);
    add(d.ex_dividend_date_upcoming, d.dividend_amount_upcoming);
  }
  const today = nyOf(Date.now() / 1000).date;
  for (const e of list) if (e.date > today) e.upcoming = true;
  return list.sort((a, b) => a.t - b.t);
}

/** Ereignisse eines Symbols (Earnings/Dividenden 1 Stunde, News 5 Minuten zwischengespeichert). */
export async function events(sym, lang = 'en') {
  const ticker = sym.split(':').pop().toUpperCase();
  const isCrypto = /^(CRYPTO|BINANCE|COINBASE|BITSTAMP|KRAKEN|BYBIT|OKX|BITFINEX|GEMINI|KUCOIN|MEXC|BITGET):/.test(sym);
  const [corp, news] = await Promise.all([
    isCrypto ? { earnings: [], dividends: [] } : cached('ev:' + sym, 3600_000, async () => {
      const d = (await research(sym).catch(() => null))?.data || null;
      const [earnings, dividends] = await Promise.all([buildEarnings(sym, ticker, d), buildDividends(sym, ticker, d)]);
      return { earnings, dividends, currency: d?.currency || null };
    }),
    (async () => {
      let list = await newsOf(sym, lang).catch(() => []);
      if (!list.length && lang !== 'en') list = await newsOf(sym, 'en').catch(() => []);
      return list.filter((n) => n.published > 0).map((n) => ({ t: n.published, date: nyOf(n.published).date, title: n.title, source: n.source || '', link: n.link || null }));
    })(),
  ]);
  return { symbol: sym, ...corp, news };
}
