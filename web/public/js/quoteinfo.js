// Inhalte unter dem Kursblatt (quotesheet.js): neueste Meldung, Schlüsseldaten, Erträge (jährlich/vierteljährlich
// als Punkte: Tatsächlich gefüllt, Schätzung als Ring), Dividenden und die Nachrichtenliste.
// Daten: /api/research (Kennzahlen, 10 min auf dem Server zwischengespeichert) und /api/news.
// Es wird nur gezeigt, was die Daten hergeben – fehlt ein Wert, entfällt die Zeile.
import { store, fmtNum, fmtBig, escapeHtml as esc } from './util.js';
import { t, locale } from './i18n.js';

const cache = new Map(); // symbol|lang -> { at, data }
const TTL = 5 * 60_000;

async function getJson(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(String(r.status));
  return r.json();
}

/** Kennzahlen und Nachrichten eines Symbols (Fehler -> leer, das Blatt bleibt benutzbar). */
export async function loadInfo(sym, lang) {
  const key = sym + '|' + lang;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL) return hit.data;
  const enc = encodeURIComponent(sym);
  const [res, news] = await Promise.all([
    getJson(`/api/research?symbol=${enc}`).then((j) => j?.data || null).catch(() => null),
    getJson(`/api/news?symbol=${enc}&lang=${lang}`)
      .then(async (l) => (Array.isArray(l) && !l.length && lang !== 'en' ? getJson(`/api/news?symbol=${enc}&lang=en`) : l))
      .catch(() => []),
  ]);
  const data = { res, news: Array.isArray(news) ? news : [] };
  cache.set(key, { at: Date.now(), data });
  return data;
}

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const short = (s) => s.split(':').pop();
const safeLink = (u) => (/^https?:\/\//i.test(u || '') ? u : null);

function when(sec, withTime = true) {
  const d = new Date(sec * 1000);
  const day = d.toLocaleDateString(locale, { day: 'numeric', month: 'short' });
  return withTime ? `${d.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })} · ${day}` : day;
}

/** Große Zahl mit Einheit klein dahinter: „17,04 Mrd. USD“. */
const big = (v, cur) => (num(v) == null ? null : `${esc(fmtBig(v))}${cur ? ` <small>${esc(cur)}</small>` : ''}`);
const row = (label, html) => (html == null ? '' : `<div class="m-qrow"><span>${esc(t(label))}</span><b>${html}</b></div>`);
const card = (title, body, more = '') => `<section class="m-qcard"><h3>${esc(t(title))}${more}</h3>${body}</section>`;

// ---------------------------------------------------------------- Übersicht
export function renderOverview(sym, info, q) {
  const v = info?.res;
  const parts = [];

  // neueste Meldung (höchstens 3 Tage alt) als hervorgehobene Karte, Tippen = Nachrichten-Reiter
  const n0 = info?.news?.[0];
  if (n0 && Date.now() / 1000 - n0.published < 3 * 86400) {
    parts.push(`<button type="button" class="m-qflash" data-qgo="news"><span class="m-qbolt">⚡</span>`
      + `<span class="m-qflt"><span>${esc(when(n0.published))} ·</span>${esc(n0.title)}</span>`
      + `<span class="m-qchev">›</span></button>`);
  }
  if (!v) {
    parts.push(`<p class="m-qnote">${esc(t('Für dieses Symbol gibt es keine Kennzahlen.'))}</p>`);
    return parts.join('');
  }
  const cur = v.fundamental_currency_code || v.currency || q.currency_code || '';

  // ---- Schlüsseldaten
  const vol = num(q.volume) ?? num(v.volume);
  const avg30 = num(v.average_volume_30d_calc), avg10 = num(v.average_volume_10d_calc);
  const eps = num(v.earnings_per_share_basic_ttm) ?? num(v.earnings_per_share_diluted_ttm);
  const ni = num(v.net_income_fy), rev = num(v.total_revenue_fy);
  const shares = num(v.total_shares_outstanding_fundamental);
  const key = [
    row('Volumen', vol == null ? null : esc(fmtBig(vol))),
    avg30 != null ? row('Durchschnittsvolumen (30T)', esc(fmtBig(avg30))) : row('Durchschnittsvolumen (10T)', avg10 == null ? null : esc(fmtBig(avg10))),
    row('Marktkapitalisierung', big(v.market_cap_basic, cur)),
    row('Kurs-Gewinn-Verhältnis (TTM)', num(v.price_earnings_ttm) == null ? null : esc(fmtNum(v.price_earnings_ttm, 2))),
    row('Gewinn je Aktie (TTM)', eps == null ? null : `${esc(fmtNum(eps, 2))} <small>${esc(cur)}</small>`),
    ni != null ? row('Reinertrag (GJ)', big(ni, cur)) : row('Reinertrag (TTM)', big(v.net_income_ttm, cur)),
    rev != null ? row('Umsatz (GJ)', big(rev, cur)) : row('Umsatz (TTM)', big(v.total_revenue_ttm, cur)),
    shares != null ? row('Aktien im Umlauf', esc(fmtBig(shares))) : row('Streubesitz', num(v.float_shares_outstanding) == null ? null : esc(fmtBig(v.float_shares_outstanding))),
    row('Beta (1J)', num(v.beta_1_year) == null ? null : esc(fmtNum(v.beta_1_year, 2))),
    // Fonds/ETF
    row('Fondsvermögen', big(v.aum, cur)),
    row('Kostenquote', num(v.expense_ratio) == null ? null : esc(fmtNum(v.expense_ratio, 2)) + ' %'),
  ].join('');
  if (key) parts.push(card('Schlüsseldaten', key));

  // ---- Erträge
  const earn = earningsCard(v, cur);
  if (earn) parts.push(earn);

  // ---- Dividenden (nur Aktien)
  if (v.type === 'stock' || v.type === 'dr') parts.push(dividendCard(sym, v, cur));
  return parts.join('');
}

function earningsCard(v, cur) {
  const mode = store.get('qsEps', 'fy') === 'fq' ? 'fq' : 'fy';
  const pts = mode === 'fy' ? annualPoints(v) : quarterPoints(v);
  const nextDate = num(v.earnings_release_next_date);
  const nextEps = num(v.earnings_per_share_forecast_next_fq);
  const nextRev = num(v.revenue_forecast_next_fq);
  if (!pts.length && nextDate == null) return '';
  const seg = `<div class="m-qseg">`
    + `<button type="button" data-eps="fy" class="${mode === 'fy' ? 'active' : ''}">${esc(t('Jährlich'))}</button>`
    + `<button type="button" data-eps="fq" class="${mode === 'fq' ? 'active' : ''}">${esc(t('Vierteljährlich'))}</button></div>`;
  // Berichtszeitraum: das Quartal nach dem zuletzt gemeldeten (Monate des Kalenders)
  let period = null;
  const pe = num(v.fiscal_period_end_fq);
  if (pe != null && nextDate != null) {
    const a = new Date(pe * 1000), from = new Date(Date.UTC(a.getUTCFullYear(), a.getUTCMonth() + 1, 1)), to = new Date(Date.UTC(a.getUTCFullYear(), a.getUTCMonth() + 3, 1));
    const m = (d) => d.toLocaleDateString(locale, { month: 'short', timeZone: 'UTC' });
    period = `${esc(m(from))}–${esc(m(to))} ${to.getUTCFullYear()}`;
  }
  const rows = [
    row('Nächster Ertragsbericht', nextDate == null ? null : esc(new Date(nextDate * 1000).toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' }))),
    row('Berichtszeitraum', period),
    row('Gewinn je Aktie (Schätzung)', nextEps == null ? null : `${esc(fmtNum(nextEps, 2))} <small>${esc(cur)}</small>`),
    row('Umsatz (Schätzung)', big(nextRev, cur)),
  ].join('');
  return card('Erträge', seg + (pts.length ? dotChart(pts) : '') + rows);
}

/** Jahre: tatsächlicher Gewinn je Aktie (verwässert) der letzten 4 Geschäftsjahre, dazu die Schätzung fürs nächste. */
function annualPoints(v) {
  const years = Array.isArray(v.fiscal_period_fy_h) ? v.fiscal_period_fy_h : [];
  const eps = Array.isArray(v.earnings_per_share_diluted_fy_h) ? v.earnings_per_share_diluted_fy_h : Array.isArray(v.earnings_per_share_basic_fy_h) ? v.earnings_per_share_basic_fy_h : [];
  const out = [];
  for (let i = Math.min(3, years.length - 1); i >= 0; i--) {
    if (num(years[i]) == null || num(eps[i]) == null) continue;
    out.push({ label: String(years[i]), actual: eps[i], est: null });
  }
  const nfy = num(v.earnings_per_share_forecast_next_fy);
  if (nfy != null && out.length) out.push({ label: String(Number(out.at(-1).label) + 1), actual: null, est: nfy });
  return out;
}

/** Quartale: die letzten 4 (das neueste mit Schätzung), dazu die Schätzung fürs nächste. Beschriftung = Monat des Quartalsendes. */
function quarterPoints(v) {
  const hist = Array.isArray(v.earnings_per_share_diluted_fq_h) ? v.earnings_per_share_diluted_fq_h : [];
  const pe = num(v.fiscal_period_end_fq);
  if (pe == null || !hist.length) return [];
  const end = new Date(pe * 1000);
  const lab = (back) => {
    const d = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() - back * 3, 15));
    return d.toLocaleDateString(locale, { month: 'short', year: '2-digit', timeZone: 'UTC' });
  };
  const out = [];
  for (let i = Math.min(3, hist.length - 1); i >= 0; i--) {
    if (num(hist[i]) == null) continue;
    // neuestes Quartal: gemeldeter Wert und Schätzung (wie sie zum Bericht verglichen werden)
    if (i === 0) out.push({ label: lab(0), actual: num(v.earnings_per_share_fq) ?? hist[0], est: num(v.earnings_per_share_forecast_fq) });
    else out.push({ label: lab(i), actual: hist[i], est: null });
  }
  const nq = num(v.earnings_per_share_forecast_next_fq);
  if (nq != null) out.push({ label: lab(-1), actual: null, est: nq });
  return out;
}

/** Punkte-Diagramm (SVG): Tatsächlich gefüllt (grün = Schätzung erreicht oder keine, rot = verfehlt), Schätzung als Ring. */
function dotChart(pts) {
  const W = 330, H = 190, plotW = 262, top = 14, bot = 150;
  const vals = pts.flatMap((p) => [p.actual, p.est]).filter((x) => x != null);
  let m = Math.max(...vals.map(Math.abs), 0.01) * 1.15;
  const neg = vals.some((x) => x < 0), pos = vals.some((x) => x > 0);
  const lo = neg ? -m : 0, hi = pos || !neg ? m : 0;
  const y = (x) => bot - ((x - lo) / (hi - lo || 1)) * (bot - top);
  const ticks = [0, 1, 2, 3, 4].map((i) => lo + ((hi - lo) * i) / 4);
  const dg = m < 0.1 ? 3 : 2;
  const step = plotW / pts.length;
  let svg = `<svg class="m-qdots" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(t('Gewinn je Aktie'))}">`;
  for (const tk of ticks) {
    svg += `<line x1="0" x2="${plotW}" y1="${y(tk)}" y2="${y(tk)}" class="grid"/><text x="${plotW + 8}" y="${y(tk) + 4}" class="ax">${esc(fmtNum(tk, dg))}</text>`;
  }
  pts.forEach((p, i) => {
    const cx = step * i + step / 2;
    if (p.est != null) svg += `<circle cx="${cx}" cy="${y(p.est)}" r="11" class="est"><title>${esc(t('Schätzung'))}: ${esc(fmtNum(p.est, 2))}</title></circle>`;
    if (p.actual != null) {
      const miss = p.est != null && p.actual < p.est;
      svg += `<circle cx="${cx}" cy="${y(p.actual)}" r="11" class="act${miss ? ' miss' : ''}"><title>${esc(t('Tatsächlich'))}: ${esc(fmtNum(p.actual, 2))}</title></circle>`;
    }
    svg += `<text x="${cx}" y="${bot + 24}" class="ax" text-anchor="middle">${esc(p.label)}</text>`;
  });
  svg += '</svg>';
  return svg + `<div class="m-qlegend"><span><i class="act"></i>${esc(t('Tatsächlich'))}</span><span><i class="est"></i>${esc(t('Schätzung'))}</span></div>`;
}

function dividendCard(sym, v, cur) {
  const y = num(v.dividends_yield_current), dps = num(v.dps_common_stock_prim_issue_fy) ?? num(v.dividends_per_share_fq);
  if (!(y > 0) && !(dps > 0)) {
    return card('Dividenden', `<p class="m-qtext">${esc(t('{s} zahlt zurzeit keine Dividende.', { s: short(sym) }))}</p>`);
  }
  const d = (s) => (num(s) == null ? null : esc(new Date(s * 1000).toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' })));
  return card('Dividenden', [
    row('Dividendenrendite', y == null ? null : esc(fmtNum(y, 2)) + ' %'),
    row('Dividende je Aktie (GJ)', dps == null ? null : `${esc(fmtNum(dps, 2))} <small>${esc(cur)}</small>`),
    row('Ausschüttungsquote', num(v.dividend_payout_ratio_ttm) == null ? null : esc(fmtNum(v.dividend_payout_ratio_ttm, 2)) + ' %'),
    row('Nächster Ex-Tag', d(v.ex_dividend_date_upcoming)),
    row('Nächste Dividende', num(v.dividend_amount_upcoming) == null ? null : `${esc(fmtNum(v.dividend_amount_upcoming, 2))} <small>${esc(cur)}</small>`),
    row('Letzter Ex-Tag', d(v.ex_dividend_date_recent)),
    row('Letzte Zahlung', d(v.dividend_payment_date_recent)),
  ].join(''));
}

// ---------------------------------------------------------------- Nachrichten
export function renderNews(sym, info) {
  const list = info?.news || [];
  if (!list.length) return `<p class="m-qnote">${esc(t('Keine Nachrichten'))}</p>`;
  return '<ul class="m-qnews">' + list.slice(0, 40).map((n) => {
    const href = safeLink(n.link);
    const inner = `<span class="m-qnmeta">${esc(when(n.published))}${n.source ? ' · ' + esc(n.source) : ''}</span><span class="m-qntitle">${esc(n.title)}</span>`;
    return `<li>${href ? `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer">${inner}</a>` : `<div>${inner}</div>`}</li>`;
  }).join('') + '</ul>';
}
