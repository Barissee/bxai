// Märkte → Options Flow: Kennzahlen (IV30, HV, Put/Call, Prämien), Laufzeitstruktur, Smile, Open Interest je Strike,
// Put/Call-Verlauf, IV-/HV-Verlauf, Verfälle, größte Umsätze (Flow) und die Optionskette eines Verfalls.
import { $, store, css, fmtNum, escapeHtml } from './util.js';
import { t, locale } from './i18n.js';
import { api, price, big, logo, short } from './hub.js';

const QUICK = ['AMEX:SPY', 'NASDAQ:QQQ', 'SPX', 'NASDAQ:NDX', 'VIX', 'AMEX:IWM', 'NASDAQ:AAPL', 'NASDAQ:NVDA', 'NASDAQ:TSLA', 'NASDAQ:MSFT', 'NASDAQ:AMZN', 'NASDAQ:META'];
const US = /^(NASDAQ|NYSE|AMEX|ARCA|BATS|CBOE|SP|NYSEARCA):/;
const PERS = ['10-Day', '20-Day', '30-Day', '60-Day', '90-Day', '120-Day', '150-Day', '180-Day'];

const ivPct = (v, d = 1) => (v == null || !Number.isFinite(v) ? '–' : fmtNum(v * 100, d) + ' %');
const n2 = (v, d = 2) => (v == null || !Number.isFinite(v) ? '–' : fmtNum(v, d));
const int = (v) => (v == null || !Number.isFinite(v) ? '–' : Math.round(v).toLocaleString(locale));
const money = (v) => (v == null || !Number.isFinite(v) ? '–' : '$' + big(v));
const dShort = (iso) => new Date(iso + 'T12:00:00Z').toLocaleDateString(locale, { day: '2-digit', month: 'short', year: '2-digit', timeZone: 'UTC' });
const dLong = (iso) => new Date(iso + 'T12:00:00Z').toLocaleDateString(locale, { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });
const BLUE = '#2962ff', ORANGE = '#ff9800';
/** Optionspreise und Beträge: immer 2 Nachkommastellen */
const p2 = (v) => (v == null || !Number.isFinite(v) ? '–' : fmtNum(v, 2));
const pcrCls = (v) => (v == null ? '' : v > 1 ? 'down' : v < 0.7 ? 'up' : '');

// ================================================================ Squeeze-Ampel
// Aus der Kette: Dealer-Gamma (Annahme wie üblich: Händler haben die Calls verkauft und die Puts gekauft, die
// Anleger halten), Gamma-Flip, Call-/Put-Wall, Put/Call (OI, Volumen heute), Skew und ungewöhnliche Calls.
// Negatives Dealer-Gamma heißt: Händler müssen steigenden Kursen hinterherkaufen und fallenden hinterherverkaufen –
// Bewegungen werden verstärkt. Kommt das mit vielen Calls zusammen, ist ein Gamma-Squeeze nach oben möglich.
const SQRT2PI = Math.sqrt(2 * Math.PI);
/** Gamma eines Kontrakts (Black-Scholes mit Forward F), je Aktie. */
function gammaOf(F, S, K, T, iv, q) {
  if (!(iv > 0 && T > 0 && S > 0 && K > 0 && F > 0)) return 0;
  const sd = iv * Math.sqrt(T);
  const d1 = (Math.log(F / K) + 0.5 * sd * sd) / sd;
  return (Math.exp(-q * T) * Math.exp(-0.5 * d1 * d1)) / (SQRT2PI * S * sd);
}

/** Kennzahlen und Ampel. Ergebnis null, wenn die Kette zu dünn ist. */
export function squeezeOf(d) {
  const S = d?.spot?.price;
  if (!(S > 0) || !d.expiries?.length) return null;
  const q = Number.isFinite(d.q) ? d.q : 0;
  const exps = d.expiries.filter((e) => e.T > 0 && e.days <= 120 && e.rows?.length);
  if (!exps.length) return null;
  // Dollar-Gamma je 1 % Kursbewegung bei angenommenem Kurs x (alle Verfälle bis 120 Tage)
  const gex = (x) => {
    let g = 0;
    for (const e of exps) {
      const F = e.F * (x / S), fallback = e.atm || 0.3;
      for (const r of e.rows) {
        if (r.c?.oi) g += r.c.oi * gammaOf(F, x, r.k, e.T, r.c.iv || r.c.tiv || fallback, q);
        if (r.p?.oi) g -= r.p.oi * gammaOf(F, x, r.k, e.T, r.p.iv || r.p.tiv || fallback, q);
      }
    }
    return g * 100 * x * x * 0.01;
  };
  const now = gex(S);
  // Gamma-Flip: Nulldurchgang am nächsten zum Kurs (±20 %)
  let flip = null;
  const xs = Array.from({ length: 81 }, (_, i) => S * (0.8 + i * 0.005));
  const gs = xs.map(gex);
  for (let i = 1; i < xs.length; i++) {
    if (Math.sign(gs[i]) !== Math.sign(gs[i - 1]) && gs[i] !== gs[i - 1]) {
      const x = xs[i - 1] + ((xs[i] - xs[i - 1]) * -gs[i - 1]) / (gs[i] - gs[i - 1]);
      if (flip == null || Math.abs(x - S) < Math.abs(flip - S)) flip = x;
    }
  }
  // Call-Wall (größtes Call-OI über dem Kurs) und Put-Wall (größtes Put-OI darunter), Verfälle bis 45 Tage
  const calls = new Map(), puts = new Map();
  for (const e of exps) {
    if (e.days > 45) continue;
    for (const r of e.rows) {
      if (r.c?.oi && r.k >= S) calls.set(r.k, (calls.get(r.k) || 0) + r.c.oi);
      if (r.p?.oi && r.k <= S) puts.set(r.k, (puts.get(r.k) || 0) + r.p.oi);
    }
  }
  const top = (m) => [...m].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  const callWall = top(calls), putWall = top(puts);
  const front = d.expiries.find((e) => e.T >= 3 / 365 && e.skew != null);
  const unCalls = (d.unusual || []).filter((u) => u.call).length, unPuts = (d.unusual || []).filter((u) => !u.call).length;
  const pcrOi = d.totals?.pcrOi, pcrVol = d.source === 'nasdaq' ? d.totals?.pcrVol : null;
  const sig = [
    { key: 'gamma', w: 2, ok: now < 0, val: now },
    { key: 'pcrOi', w: 1, ok: pcrOi != null && pcrOi <= 0.7, val: pcrOi },
    { key: 'pcrVol', w: 1, ok: pcrVol != null && pcrVol <= 0.6, val: pcrVol, na: pcrVol == null },
    { key: 'skew', w: 1, ok: front?.skew != null && front.skew <= 0, val: front?.skew ?? null, na: front?.skew == null },
    { key: 'unusual', w: 1, ok: unCalls >= 3 && unCalls >= 2 * unPuts, val: [unCalls, unPuts] },
  ];
  const max = sig.filter((x) => !x.na).reduce((n, x) => n + x.w, 0);
  const score = sig.reduce((n, x) => n + (x.ok ? x.w : 0), 0);
  const level = score >= 4 && now < 0 ? 'green' : score >= 2 ? 'yellow' : 'red';
  return { S, gex: now, flip, callWall, putWall, sig, score, max, level };
}

function squeezeHtml(d) {
  const z = squeezeOf(d);
  if (!z) return '';
  const pct = (x) => (x == null ? '' : ` (${x >= z.S ? '+' : ''}${fmtNum((x / z.S - 1) * 100, 1)} %)`);
  const usd = (v) => (v < 0 ? '−' : '') + '$' + big(Math.abs(v));
  const text = {
    gamma: z.gex < 0
      ? t('Dealer-Gamma negativ: {v} je 1 % – Kursbewegungen werden verstärkt', { v: usd(z.gex) })
      : t('Dealer-Gamma positiv: {v} je 1 % – Kursbewegungen werden gebremst', { v: usd(z.gex) }),
    pcrOi: t('Put/Call (OI) {v}', { v: n2(z.sig[1].val) }) + ' – ' + (z.sig[1].ok ? t('deutlich mehr Calls') : t('keine Call-Übermacht')),
    pcrVol: z.sig[2].na ? t('Put/Call (Volumen heute): keine Daten') : t('Put/Call (Volumen heute) {v}', { v: n2(z.sig[2].val) }) + ' – ' + (z.sig[2].ok ? t('Calls gefragt') : t('keine auffällige Call-Nachfrage')),
    skew: z.sig[3].na ? t('Skew: keine Daten') : z.sig[3].ok ? t('Skew: Calls so teuer wie Puts oder teurer – Nachfrage nach oben') : t('Skew: Puts teurer als Calls (normal)'),
    unusual: t('Ungewöhnliche Umsätze: {c} Calls, {p} Puts', { c: z.sig[4].val[0], p: z.sig[4].val[1] }),
  };
  const head = { green: t('Squeeze-Potenzial hoch'), yellow: t('Squeeze-Potenzial mittel'), red: t('Squeeze-Potenzial gering') }[z.level];
  const facts = [
    z.flip != null ? t('Gamma-Flip bei {p}{d} – Kurs {w}', { p: p2(z.flip), d: pct(z.flip), w: z.S < z.flip ? t('darunter (negatives Gamma)') : t('darüber (positives Gamma)') }) : t('Kein Gamma-Flip im Bereich ±20 %'),
    z.callWall != null ? t('Call-Wall {p}{d}', { p: p2(z.callWall), d: pct(z.callWall) }) : '',
    z.putWall != null ? t('Put-Wall {p}{d}', { p: p2(z.putWall), d: pct(z.putWall) }) : '',
  ].filter(Boolean);
  return `<section class="rs-card of-sq ${z.level}"><h3>${escapeHtml(t('Squeeze-Ampel'))}</h3>` +
    `<div class="of-sq-head"><span class="of-sq-light" aria-hidden="true"><i></i><i></i><i></i></span>` +
    `<div><b>${escapeHtml(head)}</b><small>${escapeHtml(t('{n} von {m} Punkten', { n: z.score, m: z.max }))}</small></div></div>` +
    `<ul class="of-sq-list">${z.sig.map((x) => `<li class="${x.na ? 'na' : x.ok ? 'ok' : 'no'}">${escapeHtml(text[x.key])}</li>`).join('')}</ul>` +
    `<p class="of-sq-facts">${facts.map(escapeHtml).join(' · ')}</p>` +
    `<p class="of-legend">${escapeHtml(t('Grundlage: Open Interest vom Vortag, eigene IV; Annahme: Händler sind Calls short und Puts long. Einschätzung, keine Anlageberatung.'))}</p></section>`;
}

// ================================================================ kleines XY-Diagramm (Canvas)
/**
 * spec: { series: [{ type: 'line'|'dots'|'bars', color, pts: [[x, y]], dash, width, label, fmt }],
 *         xFmt, yFmt, vlines: [{ x, color, label }], hlines: [{ y, color, label }], yZero, xTime, barW }
 * hover: x in Pixeln oder null
 */
function plot(canvas, spec, hover = null) {
  const dpr = window.devicePixelRatio || 1;
  const W = canvas.clientWidth, H = canvas.clientHeight;
  if (!W || !H) return;
  canvas.width = W * dpr;
  canvas.height = H * dpr;
  const c = canvas.getContext('2d');
  c.scale(dpr, dpr);
  const muted = css('--muted') || '#888', grid = css('--border') || '#333', text = css('--text') || '#ddd', bg = css('--bg') || '#000';
  const pts = spec.series.flatMap((s) => s.pts).filter(([x, y]) => Number.isFinite(x) && Number.isFinite(y));
  c.font = '11px -apple-system, Segoe UI, sans-serif';
  if (!pts.length) {
    c.fillStyle = muted;
    c.textAlign = 'center';
    c.fillText(t('Keine Daten'), W / 2, H / 2);
    return;
  }
  let x0 = Math.min(...pts.map((p) => p[0])), x1 = Math.max(...pts.map((p) => p[0]));
  for (const v of spec.vlines || []) if (Number.isFinite(v.x)) { x0 = Math.min(x0, v.x); x1 = Math.max(x1, v.x); }
  let y0 = Math.min(...pts.map((p) => p[1])), y1 = Math.max(...pts.map((p) => p[1]));
  for (const h of spec.hlines || []) if (Number.isFinite(h.y)) { y0 = Math.min(y0, h.y); y1 = Math.max(y1, h.y); }
  if (spec.yZero) { y0 = Math.min(0, y0); y1 = Math.max(0, y1); }
  const pad = (y1 - y0) * 0.08 || Math.abs(y1) * 0.1 || 1;
  if (!spec.yZero || y0 < 0) y0 -= pad;
  y1 += pad;
  if (x1 === x0) { x0 -= 1; x1 += 1; }
  const L = 56, R = 10, T = 10, B = 22;
  const nice = (lo, hi, n) => {
    const raw = (hi - lo) / n, mag = 10 ** Math.floor(Math.log10(raw));
    const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((x) => x >= raw) || 10 * mag;
    const out = [];
    for (let v = Math.ceil(lo / step) * step; v <= hi + step * 1e-9; v += step) out.push(Math.abs(v) < step * 1e-9 ? 0 : v);
    return out;
  };
  const X = (v) => L + ((v - x0) / (x1 - x0)) * (W - L - R);
  const Y = (v) => T + ((y1 - v) / (y1 - y0)) * (H - T - B);
  // Raster + Achsen
  c.strokeStyle = grid;
  c.fillStyle = muted;
  c.lineWidth = 1;
  c.textAlign = 'right';
  c.textBaseline = 'middle';
  for (const v of nice(y0, y1, 4)) {
    c.beginPath(); c.moveTo(L, Math.round(Y(v)) + 0.5); c.lineTo(W - R, Math.round(Y(v)) + 0.5); c.stroke();
    c.fillText(spec.yFmt(v), L - 4, Y(v));
  }
  c.textAlign = 'center';
  c.textBaseline = 'top';
  const nx = Math.max(2, Math.min(8, Math.floor((W - L - R) / 80)));
  const xs = spec.xTime ? Array.from({ length: nx + 1 }, (_, i) => x0 + ((x1 - x0) * i) / nx) : nice(x0, x1, nx);
  for (const v of xs) c.fillText(spec.xFmt(v), X(v), H - B + 5);
  // Nulllinie
  if (y0 < 0 && y1 > 0) { c.strokeStyle = muted; c.beginPath(); c.moveTo(L, Y(0)); c.lineTo(W - R, Y(0)); c.stroke(); }
  // Reihen
  const barW = spec.barW ? Math.max(1, Math.abs(X(x0 + spec.barW) - X(x0)) * 0.8) : 3;
  for (const s of spec.series) {
    const p = s.pts.filter(([x, y]) => Number.isFinite(x) && Number.isFinite(y));
    c.strokeStyle = c.fillStyle = s.color;
    c.lineWidth = s.width || 1.6;
    c.setLineDash(s.dash || []);
    if (s.type === 'bars') {
      for (const [x, y] of p) c.fillRect(X(x) - barW / 2, Math.min(Y(y), Y(0)), barW, Math.max(1, Math.abs(Y(y) - Y(0))));
    } else if (s.type === 'dots') {
      for (const [x, y] of p) { c.beginPath(); c.arc(X(x), Y(y), s.r || 2.5, 0, 7); c.fill(); }
    } else {
      c.beginPath();
      p.forEach(([x, y], i) => (i ? c.lineTo(X(x), Y(y)) : c.moveTo(X(x), Y(y))));
      c.stroke();
      if (s.markers) for (const [x, y] of p) { c.beginPath(); c.arc(X(x), Y(y), 2.5, 0, 7); c.fill(); }
    }
  }
  c.setLineDash([]);
  // Markierungslinien
  const tag = (txt, x, y, col, align = 'left') => {
    c.font = '11px -apple-system, Segoe UI, sans-serif';
    const w = c.measureText(txt).width + 8;
    const bx = align === 'left' ? x : x - w;
    c.fillStyle = col;
    c.fillRect(bx, y, w, 16);
    c.fillStyle = '#fff';
    c.textAlign = 'left';
    c.textBaseline = 'middle';
    c.fillText(txt, bx + 4, y + 8);
  };
  (spec.vlines || []).forEach((v, i) => {
    if (!Number.isFinite(v.x)) return;
    c.strokeStyle = v.color; c.setLineDash([4, 3]); c.lineWidth = 1;
    c.beginPath(); c.moveTo(X(v.x), T); c.lineTo(X(v.x), H - B); c.stroke(); c.setLineDash([]);
    if (v.label) tag(v.label, X(v.x) + 3, T + i * 18, v.color, X(v.x) > W - 90 ? 'right' : 'left');
  });
  (spec.hlines || []).forEach((h) => {
    if (!Number.isFinite(h.y)) return;
    c.strokeStyle = h.color; c.setLineDash([5, 4]); c.lineWidth = 1.2;
    c.beginPath(); c.moveTo(L, Y(h.y)); c.lineTo(W - R, Y(h.y)); c.stroke(); c.setLineDash([]);
    if (h.label) tag(h.label, W - R, Y(h.y) - 17, h.color, 'right');
  });
  // Hover: nächster Punkt je Reihe
  if (hover != null && hover >= L && hover <= W - R) {
    const xv = x0 + ((hover - L) / (W - L - R)) * (x1 - x0);
    const lines = [];
    let snapX = null;
    for (const s of spec.series) {
      if (!s.label) continue;
      let best = null;
      for (const p of s.pts) if (Number.isFinite(p[1]) && (!best || Math.abs(p[0] - xv) < Math.abs(best[0] - xv))) best = p;
      if (!best) continue;
      snapX ??= best[0];
      lines.push([s.color, `${s.label}: ${(s.fmt || spec.yFmt)(best[1])}`]);
    }
    if (snapX != null) {
      c.strokeStyle = muted; c.lineWidth = 1;
      c.beginPath(); c.moveTo(X(snapX), T); c.lineTo(X(snapX), H - B); c.stroke();
      const head = spec.xFmt(snapX, true);
      c.font = '12px -apple-system, Segoe UI, sans-serif';
      const w = Math.max(c.measureText(head).width, ...lines.map((l) => c.measureText(l[1]).width)) + 20;
      const h = 20 + lines.length * 16;
      let bx = X(snapX) + 10;
      if (bx + w > W - R) bx = X(snapX) - 10 - w;
      c.fillStyle = bg; c.strokeStyle = grid;
      c.fillRect(bx, T + 4, w, h); c.strokeRect(bx + 0.5, T + 4.5, w, h);
      c.textAlign = 'left'; c.textBaseline = 'top';
      c.fillStyle = text; c.fillText(head, bx + 8, T + 8);
      lines.forEach(([col, s], i) => { c.fillStyle = col; c.fillRect(bx + 8, T + 29 + i * 16, 6, 6); c.fillStyle = text; c.fillText(s, bx + 18, T + 24 + i * 16); });
    }
  }
}

// ================================================================ Ansicht
export function renderOptions(root, symbolIn, nav, remember) {
  const st = { per: '60-Day', kind: 'oi', strikeKind: 'oi', flowSide: 'all', ...store.get('hub.options', {}) };
  const save = () => store.set('hub.options', { per: st.per, kind: st.kind, strikeKind: st.strikeKind, flowSide: st.flowSide });
  let symbol = symbolIn && US.test(symbolIn) ? symbolIn : store.get('hub.options.symbol', 'AMEX:SPY');
  let data = null, sel = null, pcr = null, seq = 0, timer = null;
  const charts = new Map(); // id -> spec-Funktion

  root.innerHTML = `<div class="hub-page of-page">
    <form class="hub-bar rs-search" id="ofForm" autocomplete="off">
      <input id="ofInput" type="search" placeholder="${escapeHtml(t('US-Aktie, ETF oder Index, z. B. AAPL, SPY, SPX'))}" value="${escapeHtml(symbol)}">
      <button class="btn small" type="submit">${escapeHtml(t('Anzeigen'))}</button>
      <div class="chips">${QUICK.map((s) => `<button type="button" data-sym="${s}">${escapeHtml(short(s))}</button>`).join('')}</div>
    </form>
    <div id="ofBody"></div>
  </div>`;
  const page = root.firstElementChild;
  const out = $('ofBody');

  async function open(sym, quiet = false) {
    const id = ++seq;
    symbol = sym.trim().toUpperCase();
    store.set('hub.options.symbol', symbol);
    remember?.(symbol);
    $('ofInput').value = symbol;
    if (!quiet) out.innerHTML = `<div class="hub-meta">${escapeHtml(t('Lade Optionskette …'))}</div>`;
    let d;
    try {
      d = await api('/api/options?symbol=' + encodeURIComponent(symbol));
    } catch (e) {
      if (id === seq && !quiet) out.innerHTML = `<div class="hub-meta">${escapeHtml(t('Fehler: {e}', { e: t(e.message) }))}</div>`;
      return;
    }
    if (id !== seq) return;
    const keep = quiet && sel && d.expiries.find((e) => e.exp === sel.exp);
    data = d;
    // Standard: erster Verfall mit mind. 7 Tagen
    sel = keep || d.expiries.find((e) => e.days >= 7) || d.expiries[0] || null;
    render();
    loadPcr(id);
  }

  async function loadPcr(id) {
    pcr = null;
    try {
      const p = await api(`/api/options/pcr?symbol=${encodeURIComponent(symbol)}&per=${st.per}&kind=${st.kind}`);
      if (id !== seq) return;
      pcr = p;
    } catch { if (id === seq) pcr = []; }
    draw('pcr');
  }

  function kpi(label, value, sub = '', cls = '') {
    return `<div class="of-kpi"><small>${escapeHtml(t(label))}</small><b class="${cls}">${value}</b>${sub ? `<span>${sub}</span>` : ''}</div>`;
  }

  function render() {
    const d = data, s = d.spot, tot = d.totals;
    const front = d.expiries.find((e) => e.T >= 3 / 365 && e.em != null) || d.expiries[0];
    const hist = d.history || [];
    // IV-Rang aus den gespeicherten Tageswerten
    const ivs = hist.map((h) => h.iv30).filter((v) => v != null);
    const rank = ivs.length >= 10 && d.iv30 != null ? (d.iv30 - Math.min(...ivs)) / ((Math.max(...ivs) - Math.min(...ivs)) || 1) : null;
    const pctl = ivs.length >= 10 && d.iv30 != null ? ivs.filter((v) => v < d.iv30).length / ivs.length : null;
    const src = d.source === 'nasdaq' ? t('Kette: Nasdaq (ca. 15 Min. verzögert)') : t('Kette: TradingView-Scanner · Open Interest: OCC (Vortag)');
    const hasVol = d.source === 'nasdaq';
    const ivhv = d.iv30 != null && d.hv?.hv30 ? d.iv30 / d.hv.hv30 : null;
    out.innerHTML =
      `<section class="rs-head">${logo(s.logoid, d.symbol, 40)}<div><h2>${escapeHtml(s.description || d.ticker)} <small class="of-tag">${escapeHtml(t('Optionen'))}</small></h2>` +
      `<p>${escapeHtml(d.symbol)} · ${escapeHtml(src)} · ${escapeHtml(t('Stand {z}', { z: new Date(d.at).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' }) }))}</p></div>` +
      `<div class="rs-price"><b>${price(s.price)}</b> <small>${escapeHtml(s.currency || 'USD')}</small><br>${s.chp != null ? `<span class="${s.chp > 0 ? 'up' : s.chp < 0 ? 'down' : ''}">${s.chp > 0 ? '+' : ''}${n2(s.chp)} %</span>` : ''}</div>` +
      `<div class="rs-acts"><button class="btn small" data-act="chart">${escapeHtml(t('Im Chart öffnen'))}</button><button class="btn small" data-act="reload">${escapeHtml(t('Aktualisieren'))}</button></div></section>` +
      (d.notes?.length ? `<p class="hub-meta of-note">${d.notes.map((n) => escapeHtml(t(n))).join(' · ')}</p>` : '') +
      `<section class="of-kpis">` +
      kpi('IV30', ivPct(d.iv30), ivhv != null ? t('IV/HV {v}', { v: n2(ivhv) }) : '') +
      kpi('HV30', ivPct(d.hv?.hv30), `HV10 ${ivPct(d.hv?.hv10)} · HV60 ${ivPct(d.hv?.hv60)}`) +
      kpi('IV-Rang', rank != null ? fmtNum(rank * 100, 0) : '–', rank != null ? t('Perzentil {p} · {n} Tage gespeichert', { p: fmtNum(pctl * 100, 0), n: ivs.length }) : t('baut sich auf ({n} Tage)', { n: ivs.length })) +
      kpi('Put/Call (OI)', n2(tot.pcrOi), `${int(tot.putOi)} / ${int(tot.callOi)}`, pcrCls(tot.pcrOi)) +
      kpi('Put/Call (Volumen)', n2(tot.pcrVol), tot.callVol ? `${int(tot.putVol)} / ${int(tot.callVol)}` : '', pcrCls(tot.pcrVol)) +
      kpi('Call-Prämie heute', hasVol ? money(tot.callPrem) : '–', '', 'up') +
      kpi('Put-Prämie heute', hasVol ? money(tot.putPrem) : '–', '', 'down') +
      (front ? kpi('Erwartete Bewegung', '±' + p2(front.em), `${ivPct(front.emPct)} ${t('bis')} ${dShort(front.exp)}`) : '') +
      (front ? kpi('Max Pain', p2(front.maxPain), dShort(front.exp)) : '') +
      kpi('Zins / Div.', `${ivPct(d.r, 2)} / ${ivPct(d.q, 2)}`, t('3M T-Bill / Rendite')) +
      `</section>` +
      squeezeHtml(d) +
      `<div class="of-grid">
        <section class="rs-card"><h3>${escapeHtml(t('Laufzeitstruktur (ATM-IV)'))}</h3><canvas class="of-chart" data-chart="term"></canvas></section>
        <section class="rs-card"><h3>${escapeHtml(t('Smile'))}<select class="of-exp" data-exp>${expOptions()}</select></h3><canvas class="of-chart" data-chart="smile"></canvas><p class="of-legend"><i style="--c:#2962ff"></i>${escapeHtml(t('eigene IV (OTM)'))} <i style="--c:var(--muted)"></i>${escapeHtml(t('IV TradingView'))}</p></section>
        <section class="rs-card"><h3>${escapeHtml(t('Strikes'))}<span class="seg">${[['oi', 'Open Interest'], ['vol', 'Volumen']].map(([k, l]) => `<button type="button" data-skind="${k}" class="${st.strikeKind === k ? 'active' : ''}">${escapeHtml(t(l))}</button>`).join('')}</span><select class="of-exp" data-exp>${expOptions()}</select></h3><canvas class="of-chart" data-chart="strikes"></canvas><p class="of-legend"><i style="--c:var(--up)"></i>Calls <i style="--c:var(--down)"></i>Puts</p></section>
        <section class="rs-card"><h3>${escapeHtml(t('Put/Call-Verhältnis'))}<span class="seg">${[['oi', 'OI'], ['volume', 'Volumen']].map(([k, l]) => `<button type="button" data-pkind="${k}" class="${st.kind === k ? 'active' : ''}">${escapeHtml(t(l))}</button>`).join('')}</span><select data-per>${PERS.map((p) => `<option value="${p}"${p === st.per ? ' selected' : ''}>${escapeHtml(t('{n} Tage', { n: parseInt(p, 10) }))}</option>`).join('')}</select></h3><canvas class="of-chart" data-chart="pcr"></canvas><p class="of-legend">${escapeHtml(t('Quelle: alphaquery.com'))}</p></section>
        <section class="rs-card of-wide"><h3>${escapeHtml(t('Implizite und historische Volatilität'))}</h3><canvas class="of-chart" data-chart="vol"></canvas><p class="of-legend"><i style="--c:var(--muted)"></i>HV30 <i style="--c:#2962ff"></i>${escapeHtml(t('IV30 (eigene Tageswerte)'))} <i style="--c:#ff9800"></i>${escapeHtml(t('ATM-IV vorderer Verfall'))}</p></section>
      </div>` +
      `<section class="rs-card"><h3>${escapeHtml(t('Verfälle'))}</h3><div class="of-scroll">${expTable()}</div></section>` +
      `<section class="rs-card"><h3>${escapeHtml(t('Options Flow – größte Umsätze nach Prämie'))}<span class="seg">${[['all', 'Alle'], ['call', 'Calls'], ['put', 'Puts'], ['unusual', 'Ungewöhnlich']].map(([k, l]) => `<button type="button" data-flow="${k}" class="${st.flowSide === k ? 'active' : ''}">${escapeHtml(t(l))}</button>`).join('')}</span></h3><div class="of-scroll" id="ofFlow">${flowTable()}</div></section>` +
      `<section class="rs-card"><h3>${escapeHtml(t('Optionskette'))}<select class="of-exp" data-exp>${expOptions()}</select></h3><div class="of-scroll" id="ofChain">${chainTable()}</div></section>`;
    charts.clear();
    charts.set('term', termSpec);
    charts.set('smile', smileSpec);
    charts.set('strikes', strikeSpec);
    charts.set('pcr', pcrSpec);
    charts.set('vol', volSpec);
    for (const id of charts.keys()) draw(id);
  }

  const expOptions = () => data.expiries.map((e) => `<option value="${e.exp}"${e === sel ? ' selected' : ''}>${escapeHtml(dLong(e.exp))} (${fmtNum(e.days, e.days < 2 ? 1 : 0)} ${escapeHtml(t('T.'))})</option>`).join('');

  function expTable() {
    const head = ['Verfall', 'Tage', 'ATM-IV', 'Straddle', 'Erw. Bewegung', 'Skew 90/110', 'Call-OI', 'Put-OI', 'P/C OI', 'Call-Vol.', 'Put-Vol.', 'P/C Vol.', 'Max Pain'];
    return `<table class="hub-table of-table"><thead><tr>${head.map((h) => `<th>${escapeHtml(t(h))}</th>`).join('')}</tr></thead><tbody>${data.expiries.map((e) =>
      `<tr data-exp="${e.exp}" class="${e === sel ? 'sel' : ''}"><td>${escapeHtml(dLong(e.exp))}</td><td>${n2(e.days, 1)}</td><td>${ivPct(e.atm)}</td>` +
      `<td>${p2(e.straddle)}${e.straddleK ? ` <small>@${p2(e.straddleK)}</small>` : ''}</td><td>±${p2(e.em)} <small>${ivPct(e.emPct)}</small></td>` +
      `<td>${e.skew == null ? '–' : (e.skew > 0 ? '+' : '') + fmtNum(e.skew * 100, 1)}</td><td>${int(e.callOi)}</td><td>${int(e.putOi)}</td><td class="${pcrCls(e.pcrOi)}">${n2(e.pcrOi)}</td>` +
      `<td>${int(e.callVol)}</td><td>${int(e.putVol)}</td><td class="${pcrCls(e.pcrVol)}">${n2(e.pcrVol)}</td><td>${p2(e.maxPain)}</td></tr>`).join('')}</tbody></table>`;
  }

  function flowTable() {
    let rows = data.flow;
    if (st.flowSide === 'call') rows = rows.filter((f) => f.call);
    else if (st.flowSide === 'put') rows = rows.filter((f) => !f.call);
    else if (st.flowSide === 'unusual') rows = rows.filter((f) => f.oi != null && f.vol > f.oi && f.vol >= 100);
    if (!rows.length) return `<p class="hub-meta">${escapeHtml(t(data.source === 'nasdaq' ? 'Keine Umsätze in dieser Auswahl.' : 'Für dieses Symbol gibt es keine Volumendaten.'))}</p>`;
    const head = ['Kontrakt', 'Verfall', 'Strike', 'Typ', 'Abstand', 'Volumen', 'Open Int.', 'Vol./OI', 'Preis', 'IV', 'Prämie'];
    return `<table class="hub-table of-table"><thead><tr>${head.map((h) => `<th>${escapeHtml(t(h))}</th>`).join('')}</tr></thead><tbody>${rows.slice(0, 40).map((f) => {
      const ratio = f.oi ? f.vol / f.oi : null;
      const unusual = f.oi != null && f.vol > f.oi && f.vol >= 100;
      return `<tr data-exp="${f.exp}"><td>${escapeHtml(data.ticker)} ${p2(f.k)} ${f.call ? 'C' : 'P'}${unusual ? ` <span class="badge of-hot" title="${escapeHtml(t('Volumen größer als Open Interest: neue Positionen wahrscheinlich'))}">${escapeHtml(t('neu'))}</span>` : ''}</td>` +
        `<td>${escapeHtml(dShort(f.exp))}</td><td>${p2(f.k)}</td><td class="${f.call ? 'up' : 'down'}">${f.call ? 'Call' : 'Put'}</td>` +
        `<td>${f.m == null ? '–' : (f.m > 0 ? '+' : '') + fmtNum(f.m * 100, 1) + ' %'}</td><td>${int(f.vol)}</td><td>${int(f.oi)}</td><td>${ratio == null ? '–' : n2(ratio)}</td>` +
        `<td>${p2(f.price)}</td><td>${ivPct(f.iv)}</td><td><b class="${f.call ? 'up' : 'down'}">${money(f.prem)}</b></td></tr>`;
    }).join('')}</tbody></table>`;
  }

  function chainTable() {
    if (!sel) return '';
    const S = data.spot.price;
    const side = (o, itm) => !o ? '<td colspan="7">–</td>' :
      ['bid', 'ask', 'last', 'vol', 'oi'].map((k) => `<td class="${itm ? 'itm' : ''}">${k === 'vol' || k === 'oi' ? int(o[k]) : p2(o[k])}</td>`).join('') +
      `<td class="${itm ? 'itm' : ''}">${ivPct(o.iv)}</td><td class="${itm ? 'itm' : ''}">${o.delta == null ? '–' : n2(o.delta)}</td>`;
    const cols = ['Bid', 'Ask', 'Letzter', 'Vol.', 'OI', 'IV', 'Delta'];
    let spotDone = false;
    const body = sel.rows.map((r) => {
      let line = '';
      if (!spotDone && r.k >= S) { spotDone = true; line = `<tr class="of-spot"><td colspan="15">${escapeHtml(t('Kurs {p}', { p: p2(S) }))}</td></tr>`; }
      return line + `<tr>${side(r.c, r.k < S)}<td class="of-k">${p2(r.k)}</td>${side(r.p, r.k > S)}</tr>`;
    }).join('');
    return `<table class="hub-table of-table of-chain"><thead><tr><th colspan="7" class="up">Calls</th><th></th><th colspan="7" class="down">Puts</th></tr>` +
      `<tr>${cols.map((c) => `<th>${escapeHtml(t(c))}</th>`).join('')}<th>${escapeHtml(t('Strike'))}</th>${cols.map((c) => `<th>${escapeHtml(t(c))}</th>`).join('')}</tr></thead><tbody>${body}</tbody></table>`;
  }

  // ---------------------------------------------------------------- Diagramme
  const ivFmt = (v) => fmtNum(v * 100, 0) + ' %';
  const termSpec = () => {
    const e = data.expiries.filter((x) => x.atm != null);
    return {
      series: [{ type: 'line', markers: true, color: BLUE, pts: e.map((x) => [x.days, x.atm]), label: 'ATM-IV', fmt: (v) => ivPct(v) }],
      hlines: [{ y: data.hv?.hv30, color: '#888', label: 'HV30' }, { y: data.iv30, color: ORANGE, label: 'IV30' }],
      xFmt: (v, full) => (full ? t('{n} Tage', { n: fmtNum(v, 1) }) : fmtNum(v, 0) + ' ' + t('T.')), yFmt: ivFmt,
    };
  };
  const smileSpec = () => {
    if (!sel) return { series: [], xFmt: String, yFmt: ivFmt };
    // ganzer Smile (alle Strikes mit Kursen), nicht nur das Fenster der Optionskette
    const tv = (sel.tsmile || []).map((p) => [p.k, p.iv]);
    return {
      series: [
        { type: 'dots', color: css('--muted'), pts: tv, r: 2, label: 'IV TradingView', fmt: (v) => ivPct(v) },
        { type: 'line', color: BLUE, pts: sel.smile.map((p) => [p.k, p.iv]), label: 'IV', fmt: (v) => ivPct(v) },
      ],
      vlines: [{ x: data.spot.price, color: BLUE, label: t('Kurs') }, { x: sel.F, color: ORANGE, label: 'Forward' }],
      xFmt: (v, full) => (full ? 'Strike ' + p2(v) : fmtNum(v, v % 1 ? 1 : 0)), yFmt: ivFmt,
    };
  };
  const strikeSpec = () => {
    if (!sel) return { series: [], xFmt: String, yFmt: String };
    const key = st.strikeKind;
    const ks = sel.rows.map((r) => r.k);
    const step = ks.length > 1 ? Math.min(...ks.slice(1).map((k, i) => k - ks[i]).filter((x) => x > 0)) : 1;
    return {
      series: [
        { type: 'bars', color: css('--up'), pts: sel.rows.map((r) => [r.k, r.c?.[key] ?? 0]), label: 'Calls', fmt: int },
        { type: 'bars', color: css('--down'), pts: sel.rows.map((r) => [r.k, -(r.p?.[key] ?? 0)]), label: 'Puts', fmt: (v) => int(-v) },
      ],
      barW: step, yZero: true,
      vlines: [{ x: data.spot.price, color: BLUE, label: t('Kurs') }, ...(sel.maxPain ? [{ x: sel.maxPain, color: ORANGE, label: 'Max Pain' }] : [])],
      xFmt: (v, full) => (full ? 'Strike ' + p2(v) : fmtNum(v, v % 1 ? 1 : 0)), yFmt: (v) => { const x = Math.abs(v); return x >= 1e6 ? fmtNum(x / 1e6, 1) + ' Mio.' : x >= 1e3 ? fmtNum(x / 1e3, x >= 1e4 ? 0 : 1) + ' Tsd.' : int(x); },
    };
  };
  const tsDate = (ms, full) => new Date(ms).toLocaleDateString(locale, full ? { day: '2-digit', month: 'short', year: 'numeric' } : { month: 'short', year: '2-digit' });
  const pcrSpec = () => {
    const p = (pcr || []).map((x) => [Date.parse(x.date), x.value]);
    return {
      series: [{ type: 'line', color: BLUE, pts: p, label: 'P/C', fmt: (v) => n2(v) }],
      hlines: [{ y: 1, color: '#888' }],
      xTime: true, xFmt: tsDate, yFmt: (v) => n2(v),
    };
  };
  const volSpec = () => {
    const hv = data.hvSeries.map((x) => [x.t * 1000, x.v]);
    const iv = (data.history || []).map((h) => [Date.parse(h.date), h.iv30]);
    const atm = (data.history || []).map((h) => [Date.parse(h.date), h.atm]);
    return {
      series: [
        { type: 'line', color: css('--muted'), pts: hv, label: 'HV30', fmt: (v) => ivPct(v) },
        { type: iv.length > 1 ? 'line' : 'dots', markers: true, color: BLUE, pts: iv, label: 'IV30', fmt: (v) => ivPct(v), r: 4 },
        { type: 'dots', color: ORANGE, pts: atm, label: 'ATM', fmt: (v) => ivPct(v), r: 3 },
      ],
      xTime: true, xFmt: tsDate, yFmt: ivFmt,
    };
  };
  function draw(id, hover = null) {
    const cv = page.querySelector(`canvas[data-chart="${id}"]`);
    const fn = charts.get(id);
    if (cv && fn && data) plot(cv, fn(), hover);
  }
  const redrawAll = () => { for (const id of charts.keys()) draw(id); };

  function select(exp) {
    sel = data.expiries.find((e) => e.exp === exp) || sel;
    for (const s of page.querySelectorAll('select[data-exp]')) s.value = sel.exp;
    for (const tr of page.querySelectorAll('tr[data-exp]')) tr.classList.toggle('sel', tr.dataset.exp === sel.exp && !!tr.closest('.of-scroll:not(#ofFlow)'));
    $('ofChain').innerHTML = chainTable();
    draw('smile');
    draw('strikes');
  }

  // ---------------------------------------------------------------- Ereignisse
  $('ofForm').onsubmit = (e) => {
    e.preventDefault();
    const v = $('ofInput').value.trim();
    if (v) open(v);
  };
  page.addEventListener('click', (e) => {
    const q = e.target.closest('[data-sym]');
    if (q) return open(q.dataset.sym);
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'chart') return nav.load(data.symbol);
    if (act === 'reload') return open(symbol);
    const sk = e.target.closest('[data-skind]');
    if (sk) { st.strikeKind = sk.dataset.skind; save(); sk.parentElement.querySelectorAll('button').forEach((b) => b.classList.toggle('active', b === sk)); return draw('strikes'); }
    const pk = e.target.closest('[data-pkind]');
    if (pk) { st.kind = pk.dataset.pkind; save(); pk.parentElement.querySelectorAll('button').forEach((b) => b.classList.toggle('active', b === pk)); return loadPcr(seq); }
    const fl = e.target.closest('[data-flow]');
    if (fl) { st.flowSide = fl.dataset.flow; save(); fl.parentElement.querySelectorAll('button').forEach((b) => b.classList.toggle('active', b === fl)); $('ofFlow').innerHTML = flowTable(); return; }
    const tr = e.target.closest('tr[data-exp]');
    if (tr) select(tr.dataset.exp);
  });
  page.addEventListener('change', (e) => {
    if (e.target.matches('select[data-exp]')) select(e.target.value);
    else if (e.target.matches('select[data-per]')) { st.per = e.target.value; save(); loadPcr(seq); }
  });
  page.addEventListener('mousemove', (e) => {
    const cv = e.target.closest?.('canvas[data-chart]');
    if (!cv) return;
    draw(cv.dataset.chart, e.clientX - cv.getBoundingClientRect().left);
  });
  page.addEventListener('mouseout', (e) => {
    const cv = e.target.closest?.('canvas[data-chart]');
    if (cv) draw(cv.dataset.chart);
  });
  const ro = new ResizeObserver(() => redrawAll());
  ro.observe(page);
  // alle 5 Minuten still aktualisieren (Server hält 5 Min. vor)
  timer = setInterval(() => { if (!document.hidden && data) open(symbol, true); }, 5 * 60_000);

  open(symbol);
  return () => { clearInterval(timer); ro.disconnect(); seq++; };
}
