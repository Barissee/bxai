// Wechselkurse in US-Dollar für Paper Trading (Konto in USD).
import { locale } from './i18n.js';
// Währung eines Symbols kommt aus /api/symbol (Kursdaten), der Kurs aus FX_IDC:<CUR>USD (Tageskerze).
// rate(symbol) liefert sofort den bekannten Faktor (Preis × Faktor = USD) oder null und lädt im Hintergrund.

const USD_LIKE = new Set(['USD', 'USDT', 'USDC', 'BUSD', 'FDUSD', 'DAI', 'TUSD', 'USDP']);
// Untereinheiten: Kurse in Pence/Agorot/Cent
const SUB = { GBX: ['GBP', 0.01], GBp: ['GBP', 0.01], ILA: ['ILS', 0.01], ZAC: ['ZAR', 0.01], ZAc: ['ZAR', 0.01] };

const symCur = new Map(); // symbol -> Währung | '' (unbekannt = wie USD) | Promise
const curRate = new Map(); // Währung -> { v, at } | Promise
let onChange = () => {};

export function onFxChange(fn) { onChange = fn; }

function loadCur(symbol) {
  const p = fetch(`/api/symbol?symbol=${encodeURIComponent(symbol)}`)
    .then((r) => (r.ok ? r.json() : null))
    .then((i) => { symCur.set(symbol, i ? i.currency || '' : ''); onChange(); })
    .catch(() => { symCur.delete(symbol); });
  symCur.set(symbol, p);
}

function loadRate(cur) {
  const p = fetch(`/api/candles?symbol=${encodeURIComponent('FX_IDC:' + cur + 'USD')}&tf=D&count=10`)
    .then((r) => (r.ok ? r.json() : null))
    .then((bars) => {
      const v = Array.isArray(bars) && bars.length ? bars.at(-1).close : null;
      if (v > 0) curRate.set(cur, { v, at: Date.now() });
      else curRate.set(cur, { v: 1, at: Date.now(), guess: true }); // unbekannt: 1:1
      onChange();
    })
    .catch(() => { curRate.delete(cur); });
  curRate.set(cur, p);
}

/** Währung des Symbols (oder null, solange unbekannt). quoteCur: Währung aus den Live-Kursen, falls schon da. */
export function currencyOf(symbol, quoteCur) {
  if (quoteCur) return quoteCur;
  const c = symCur.get(symbol);
  if (c === undefined) loadCur(symbol);
  return typeof c === 'string' ? c : null;
}

/** Faktor Kurswährung → USD, oder null solange er geladen wird. */
export function rate(symbol, quoteCur) {
  let cur = currencyOf(symbol, quoteCur);
  if (cur == null) return null;
  if (!cur || USD_LIKE.has(cur)) return 1;
  let mul = 1;
  if (SUB[cur]) [cur, mul] = SUB[cur];
  if (USD_LIKE.has(cur)) return mul;
  const r = curRate.get(cur);
  if (!r || (r.at && Date.now() - r.at > 3600_000 && !(r instanceof Promise))) { if (!(r instanceof Promise)) loadRate(cur); }
  return r && !(r instanceof Promise) ? r.v * mul : null;
}

/** Betrag in US-Dollar (z. B. „1.234,56 $“ bzw. „$1,234.56“); signed: mit + bei Gewinn. */
export function usd(v, signed = false) {
  if (v == null || !Number.isFinite(v)) return '–';
  return v.toLocaleString(locale, { style: 'currency', currency: 'USD', signDisplay: signed ? 'exceptZero' : 'auto' });
}
