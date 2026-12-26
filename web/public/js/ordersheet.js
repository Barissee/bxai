// Handy: Order-Maske als Blatt von unten (wie die TradingView-App).
// Kopf mit Logo und Symbol, Verkauf/Kauf-Feld mit Kursen, Reiter Markt/Limit/Stop, Felder für Preis
// und Menge (⇄ schaltet um: Preis ↔ Ticks, Stück ↔ % Guthaben), Tick-Wert, „Ausstiege“ mit
// Take-Profit/Stop-Loss (Schalter) und Risiko/Gewinn, unten „Verwerfen | Kauf/Verkauf“.
import { store, fmtNum, parseNum, escapeHtml as esc, swipeDown } from './util.js';
import { t, locale } from './i18n.js';
import { logoHtml } from './watchlist.js';
import { usd } from './fx.js';
import { MAX_LEVERAGE } from './paper.js';

const I = {
  swap: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9h15l-3.5-3.5M20 15H5l3.5 3.5"/></svg>',
  chev: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>',
  x: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  up: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 15l6-6 6 6"/></svg>',
  info: '<svg viewBox="0 0 24 24" width="18" height="18"><circle cx="12" cy="12" r="10" fill="currentColor" opacity=".35"/><path d="M12 10.5v6M12 7.2v.1" stroke="#fff" stroke-width="2.2" stroke-linecap="round"/></svg>',
  list: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><rect x="3.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.5"/><path d="M17 13.5v7M13.5 17h7" stroke-linecap="round"/></svg>',
};

/**
 * o: { ctx, paper, view, last() {price,time}, overview() Papierhandel öffnen,
 *      desktop: rechts angedocktes Fenster statt Blatt von unten, layout() nach Öffnen/Schließen }
 */
export function initOrderSheet(o) {
  const { ctx, paper, view } = o;
  const desk = !!o.desktop;
  const app = document.getElementById('app');
  const el = document.createElement('div');
  el.className = desk ? 'd-osheet' : 'm-osheet';
  el.hidden = true;
  app.append(el);

  const quote = () => ctx.quoteData?.(ctx.symbol()) || {};
  // Tick-Größe aus dem Kurs (minmov/pricescale), sonst aus der Genauigkeit des Charts
  const tick = () => { const q = quote(); return q.pricescale > 0 ? (q.minmov || 1) / q.pricescale : 10 ** -(view.precision ?? 2); };
  const digits = () => Math.max(0, Math.min(8, Math.round(-Math.log10(tick()) + 0.4)));
  const fmtP = (v) => (v == null || !Number.isFinite(v) ? '–' : fmtNum(v, digits()));
  const raw = (v) => (v == null || !Number.isFinite(v) ? '' : v.toFixed(digits()));
  const round = (v) => +(Math.round(v / tick()) * tick()).toFixed(digits());
  const px = () => o.last()?.price ?? null;
  // Geld-/Briefkurs (nur live und wenn der Kurs zum Chart passt), sonst der letzte Kurs
  const bidAsk = () => {
    const p = px(), q = quote();
    const ok = paper.mode === 'live' && q.bid > 0 && q.ask >= q.bid && p != null && Math.abs(q.bid - p) / p < 0.01;
    return ok ? { bid: q.bid, ask: q.ask } : { bid: p, ask: p };
  };
  // Spanne in Ticks (wie „24.0“ zwischen Geld- und Briefkurs)
  const spreadTxt = (ba) => (ba.bid == null ? '–' : fmtNum(Math.max(0, (ba.ask - ba.bid) / tick()), 1));

  // Zustand der Maske (Preise sind die Grundwerte, Ticks und % werden daraus berechnet)
  let st = null;
  const alt = { price: false, qty: false, tp: false, sl: false }; // ⇄: Eingabe in Ticks bzw. %
  const ref = () => (st.type === 'market' ? px() : st.price);
  const ticksOf = (p, base) => (p == null || base == null ? null : Math.round((p - base) / tick()));
  // Kontowährung USD: Kurs × fx = USD
  const fx = () => paper.fxOf(ctx.symbol()) ?? 1;
  // Menge in % des verfügbaren Geldes (bei Gegenposition zählt nur der Teil über ihre Größe)
  const avail = () => Math.max(0, paper.available());
  // Hebel: Margin = Wert ÷ Hebel. % Guthaben bezieht sich auf die Margin (das gebundene Geld).
  const lev = () => st?.lev || 1;
  const LEV_PRESETS = [1, 2, 5, 10, 25, 50, 100].filter((x) => x <= MAX_LEVERAGE);
  const levStore = () => store.get('paperLev', {}) || {};
  const pctOf = (q) => { const p = ref(); const a = avail(); return p && a ? (q * p * fx() / lev() / a) * 100 : null; };
  // Menge auch als Geldbetrag/Risiko angeben (Auswahl am Mengenfeld, ⇄ = in dieser Einheit eintippen).
  // Ohne Hebel ist die Margin der volle Wert der Position. Risiko = Verlust bis zum Stop-Loss (nur mit SL).
  const QTY_MODES = {
    usd: { label: 'USD Margin', of: (q) => { const p = ref(); return p ? q * p * fx() / lev() : null; }, qty: (v) => { const p = ref(); return p ? v * lev() / (p * fx()) : null; } },
    pct: { label: '% Guthaben', of: (q) => pctOf(q), qty: (v) => { const p = ref(), a = avail(); return p && a ? (v / 100) * a * lev() / (p * fx()) : null; } },
    risk: { label: 'Risiko USD', help: 'Verlust in USD, wenn der Stop-Loss erreicht wird. Braucht einen Stop-Loss.', of: (q) => { const d = slDist(); return d ? q * d * fx() : null; }, qty: (v) => { const d = slDist(); return d ? v / (d * fx()) : null; } },
    riskPct: { label: 'Risiko, % Guthaben', help: 'Verlust bis zum Stop-Loss in % des verfügbaren Guthabens. Braucht einen Stop-Loss.', of: (q) => { const d = slDist(), a = avail(); return d && a ? (q * d * fx() / a) * 100 : null; }, qty: (v) => { const d = slDist(), a = avail(); return d && a ? (v / 100) * a / (d * fx()) : null; } },
  };
  const slDist = () => { const r = ref(); return st.slOn && st.sl != null && r != null && Math.abs(r - st.sl) > 0 ? Math.abs(r - st.sl) : null; };
  let qtyMode = QTY_MODES[store.get('paperQtyMode')] ? store.get('paperQtyMode') : 'pct';
  const modeVal = (m, q = st.qty || 0) => { const v = QTY_MODES[m].of(q); return v == null || !Number.isFinite(v) ? null : v; };
  const modeTxt = (m, v) => (v == null ? '∅' : fmtNum(v, 2));
  const maxQty = () => { const p = ref(); return p ? paper.maxQty(ctx.symbol(), st.side, p, fx(), lev()) : null; };

  /** Vorschlag, wenn man Take-Profit bzw. Stop-Loss einschaltet: 2 % bzw. 1 % Abstand zum Einstieg. */
  const suggest = (k) => { const r = ref(); return r == null ? null : round(r * (1 + (k === 'tp' ? 0.02 : -0.01) * st.side)); };
  /** Take-Profit/Stop-Loss ein- oder ausschalten. */
  function setExit(k, on) {
    st[k + 'On'] = on;
    if (on && !st[k + 'Set']) st[k] = suggest(k);
  }

  let open = function (side = 1) {
    const p = px();
    const s = store.get('paperSheet', {});
    st = {
      side, type: s.type || 'market', qty: Number(store.get('paperQty', 1)) || 1,
      lev: Math.max(1, Math.min(MAX_LEVERAGE, Number(levStore()[ctx.symbol()]) || 1)),
      // Take-Profit und Stop-Loss sind bei jeder neuen Order aus; tpSet/slSet: Preis selbst eingestellt
      price: p, tpOn: false, slOn: false, tpSet: false, slSet: false, exits: s.exits ?? true, tp: null, sl: null,
    };
    if (p != null) st.price = round(p);
    if (qtyMode.startsWith('risk')) alt.qty = false; // Menge nach Risiko braucht einen Stop-Loss
    render();
    // Über dem Papierhandel (Vollbild ohne Tab-Leiste) bis ganz nach unten
    if (!desk) el.classList.toggle('os-low', !document.getElementById('tradePanel').hidden);
    el.hidden = false;
    sync();
  };
  function close() {
    if (el.hidden) return;
    el.hidden = true;
    sync();
  }
  const sync = () => {
    if (!desk) return document.querySelector('#mTabs [data-tab="trade"]')?.classList.toggle('active', !el.hidden);
    const on = !el.hidden;
    oc?.show(on);
    if (app.classList.contains('order-open') === on) return;
    app.classList.toggle('order-open', on);
    o.layout?.();
  };
  const save = () => store.set('paperSheet', { type: st.type, exits: st.exits });

  function setSide(side) {
    if (side === st.side) return;
    const r = ref();
    // Ausstiege auf die andere Seite spiegeln (gleicher Abstand)
    if (r != null) {
      if (st.tp != null) st.tp = round(r - (st.tp - r));
      if (st.sl != null) st.sl = round(r - (st.sl - r));
    }
    st.side = side;
    // Limit/Stop hängt von Seite und Lage zum Kurs ab (Kauf unter Kurs = Limit, Verkauf unter Kurs = Stop)
    if (desk && st.type !== 'market' && st.price != null) {
      const ba = bidAsk(), cur = side > 0 ? ba.ask : ba.bid;
      if (cur != null && st.price !== cur) st.type = (st.price - cur) * side < 0 ? 'limit' : 'stop';
    }
    render();
  }

  const field = (k, val, right, dim = false) =>
    `<div class="os-field${dim ? ' dim' : ''}" data-f="${k}"><input inputmode="decimal" data-in="${k}" value="${esc(val)}"${dim ? ' disabled' : ''}>` +
    `<button type="button" class="os-swap" data-swap="${k}" title="${esc(t('Umschalten'))}"${dim ? ' disabled' : ''}>${I.swap}</button>` +
    `<span class="os-right" data-r="${k}">${right}</span></div>`;

  function render() {
    const sym = ctx.symbol();
    const q = ctx.quoteData?.(sym) || {};
    const short = sym.split(':').pop();
    const delayed = typeof q.update_mode === 'string' && q.update_mode.startsWith('delayed');
    const ex = sym.includes(':') ? sym.split(':')[0] : '';
    const other = !delayed && q.exchange && ex && q.exchange.toUpperCase() !== ex.toUpperCase();
    const badge = delayed ? '<i class="os-badge d">D</i>' : other ? '<i class="os-badge o">≈</i>' : '';
    const stock = ['stock', 'fund', 'dr'].includes(q.type);
    const buy = st.side > 0;
    const exitRow = (k, label) => {
      const on = st[k + 'On'];
      return `<div class="os-exhead"><span>${esc(t(label))}</span>` +
        `<label class="os-switch"><input type="checkbox" data-on="${k}"${on ? ' checked' : ''}><i></i></label></div>` +
        field(k, '', '', !on);
    };
    el.innerHTML = `
      ${desk ? '' : '<div class="os-grip"></div>'}
      <div class="os-scroll">
        <div class="os-head">
          <span class="os-logo">${logoHtml(sym, desk ? 24 : 36, q)}</span><b>${esc(short)}</b>${badge}
          <span class="grow"></span>
          <button type="button" class="os-icon" data-act="overview" title="${esc(t('Papierhandel'))}">${I.list}</button>
          ${desk ? `<button type="button" class="os-icon" data-act="discard" title="${esc(t('Schließen'))}">${I.x}</button>` : ''}
        </div>
        <div class="os-sides ${buy ? 'buy' : 'sell'}">
          <button type="button" data-side="-1"><span>${esc(t('Verkauf'))}</span><b data-v="bid"></b></button>
          <button type="button" data-side="1"><span>${esc(t('Kauf'))}</span><b data-v="ask"></b></button>
          <em data-v="spread"></em>
        </div>
        <div class="os-types">
          ${[['market', t('Markt')], ['limit', 'Limit'], ['stop', 'Stop']].map(([id, l]) => `<button type="button" data-type="${id}" class="${st.type === id ? 'active' : ''}">${esc(l)}</button>`).join('')}
          <i style="--i:${['market', 'limit', 'stop'].indexOf(st.type)}"></i>
        </div>
        ${st.type !== 'market' ? `<div class="os-label">${esc(t('Preis'))}</div>${field('price', '', '')}` : ''}
        <div class="os-label">${esc(stock ? t('Aktien') : t('Menge'))}</div>
        ${field('qty', '', '')}
        <div class="os-info${desk ? '' : ' m'}">
          <div><span data-v="tradelabel"></span><b data-v="tradeval"></b></div>
          <div><span>${esc(t('Margin'))}</span><b data-v="margin"></b></div>
          <div><span>${esc(t('Verfügbares Guthaben'))}</span><b data-v="avail"></b></div>
          <div><span>${esc(t('Max. Menge'))}</span><b data-v="maxqty"></b></div>
          <div><span>${esc(t('Liquidationspreis'))}</span><b data-v="liq"></b></div>
          <div><span>${esc(t('Tick Wert'))}</span><b data-v="tickval"></b></div>
        </div>
        <div class="os-lev">
          <div class="os-levhead"><span>${esc(t('Hebel'))}</span>
            <div class="os-levval"><button type="button" data-levstep="-1" aria-label="−">−</button><input data-lev inputmode="numeric" value="${st.lev}"><i>x</i><button type="button" data-levstep="1" aria-label="+">+</button></div>
          </div>
          <input type="range" class="os-levrange" data-levrange min="1" max="${MAX_LEVERAGE}" step="1" value="${st.lev}">
          <div class="os-levpre">${LEV_PRESETS.map((x) => `<button type="button" data-levset="${x}">${x}x</button>`).join('')}</div>
        </div>
        <button type="button" class="os-sec${st.exits ? ' open' : ''}" data-act="exits"><span>${esc(t('Ausstiege'))}</span>${I.chev}</button>
        ${st.exits ? `<div class="os-exits">${exitRow('tp', 'Take Profit Preis')}${exitRow('sl', 'Stop-Loss Preis')}
          <div class="os-box" data-v="rrbox"${st.tpOn && st.slOn ? '' : ' hidden'}><span>${esc(t('Risiko / Gewinn'))}</span><b data-v="rr"></b></div></div>` : ''}
        <div class="os-err" data-v="err"></div>
      </div>
      <div class="os-foot">
        ${desk
          ? `<button type="button" class="os-go ${buy ? 'buy' : 'sell'}" data-act="go"><b>${esc(buy ? t('Kauf') : t('Verkauf'))}</b><small data-v="gosub"></small></button>`
          : `<button type="button" class="os-discard" data-act="discard">${esc(t('Verwerfen'))}</button>
        <button type="button" class="os-go ${buy ? 'buy' : 'sell'}" data-act="go">${esc(buy ? t('Kauf') : t('Verkauf'))}</button>`}
      </div>
      <div class="os-qpick" hidden><div class="os-qlist"></div></div>`;
    update(true);
  }

  /** Werte und berechnete Texte setzen; fill = auch die Eingabefelder (sonst nur das gerade nicht fokussierte). */
  function update(fill = false) {
    if (!st || el.hidden && !fill) return;
    const p = px();
    const cur = (q) => (q?.currency_code ? ` <small>${esc(q.currency_code)}</small>` : '');
    const q = ctx.quoteData?.(ctx.symbol()) || {};
    const set = (sel, html) => { const n = el.querySelector(sel); if (n && n.innerHTML !== html) n.innerHTML = html; };
    const ba = bidAsk();
    set('[data-v="bid"]', fmtP(ba.bid));
    set('[data-v="ask"]', fmtP(ba.ask));
    set('[data-v="spread"]', spreadTxt(ba));
    set('[data-v="tickval"]', fmtNum(tick() * (st.qty || 0), Math.max(2, digits())) + cur(q));
    const r = ref();
    // Kaufkraft: verfügbares Geld, größte mögliche Menge; zu viel → Knopf gesperrt mit Hinweis
    set('[data-v="avail"]', usd(paper.available()));
    const mx = maxQty();
    set('[data-v="maxqty"]', mx == null ? '–' : (Math.floor(mx * 1e4) / 1e4).toLocaleString(locale, { maximumFractionDigits: 4 }));
    const over = mx != null && (st.qty || 0) > mx + 1e-9;
    const goBtn = el.querySelector('.os-go');
    if (goBtn) goBtn.disabled = over;
    const errEl = el.querySelector('[data-v="err"]');
    if (errEl && (over || errEl.dataset.over)) {
      errEl.textContent = over ? t('Nicht genug Guthaben – höchstens {n}', { n: (Math.floor(mx * 1e4) / 1e4).toLocaleString(locale, { maximumFractionDigits: 4 }) }) : '';
      errEl.dataset.over = over ? '1' : '';
    }
    const val = r == null ? null : r * (st.qty || 0) * fx();
    set('[data-v="tradelabel"]', esc(t('Handelswert')) + (lev() > 1 ? ` (${lev()}x)` : ''));
    set('[data-v="tradeval"]', usd(val));
    set('[data-v="margin"]', usd(val == null ? null : val / lev()));
    // Liquidation: Verlust = ganze Margin (Long mit Hebel 1 nie)
    const liq = r == null ? null : r * (1 - st.side / lev());
    set('[data-v="liq"]', liq != null && liq > 0 ? fmtP(round(liq)) : '–');
    // Hebel-Regler, Feld und Schnellwahl
    const lin = el.querySelector('[data-lev]'), rng = el.querySelector('[data-levrange]');
    if (lin && document.activeElement !== lin) lin.value = String(lev());
    if (rng) { rng.value = String(lev()); rng.style.setProperty('--p', ((lev() - 1) / (MAX_LEVERAGE - 1)) * 100 + '%'); }
    for (const b of el.querySelectorAll('[data-levset]')) b.classList.toggle('active', Number(b.dataset.levset) === lev());
    if (desk) {
      const short = esc(ctx.symbol().split(':').pop());
      const typ = st.type === 'market' ? t('Markt') : st.type === 'limit' ? 'Limit' : 'Stop';
      set('[data-v="gosub"]', `${(st.qty || 0).toLocaleString(locale, { maximumFractionDigits: 4 })} ${short} ${st.type === 'market' ? '' : '@ ' + fmtP(st.price) + ' '}${esc(typ.toUpperCase())}${lev() > 1 ? ' · ' + lev() + 'x' : ''}`);
    }
    const sideTxt = st.side > 0 ? 'Ask' : 'Bid';
    const sgn = (n) => (n == null ? '–' : (n < 0 ? '− ' : '+ ') + Math.abs(n));
    const vals = {
      price: () => { const b = st.side > 0 ? ba.ask : ba.bid; const n = ticksOf(st.price, b); return [raw(st.price), `${sideTxt} ${sgn(n)}`, String(n ?? ''), fmtP(st.price)]; },
      qty: () => {
        const v = modeVal(qtyMode);
        const chip = (txt) => `<button type="button" class="os-qmode" data-act="qmode" title="${esc(t('Einheit wählen'))}"><b>${txt}</b>${I.up}</button>`;
        return [String(st.qty ?? ''), chip(`${modeTxt(qtyMode, v)} <small>${esc(t(QTY_MODES[qtyMode].label))}</small>`),
          v == null ? '' : String(+v.toFixed(2)), chip(`${fmtNum(st.qty || 0, 4)} <small>${esc(t('Stück'))}</small>`)];
      },
      tp: () => { const n = ticksOf(st.tp, r); return [raw(st.tp), `${n == null ? '–' : Math.abs(n)} Ticks`, n == null ? '' : String(Math.abs(n)), fmtP(st.tp)]; },
      sl: () => { const n = ticksOf(st.sl, r); return [raw(st.sl), `${n == null ? '–' : Math.abs(n)} Ticks`, n == null ? '' : String(Math.abs(n)), fmtP(st.sl)]; },
    };
    for (const k of Object.keys(vals)) {
      const inp = el.querySelector(`[data-in="${k}"]`);
      if (!inp) continue;
      const [main, right, altMain, altRight] = vals[k]();
      if (fill || document.activeElement !== inp) inp.value = alt[k] ? altMain : main;
      set(`[data-r="${k}"]`, alt[k] ? altRight : right);
    }
    if (st.tpOn && st.slOn && r != null && st.tp != null && st.sl != null) {
      const rr = Math.abs(st.tp - r) / (Math.abs(r - st.sl) || NaN);
      set('[data-v="rr"]', Number.isFinite(rr) ? fmtNum(rr, rr % 1 ? 2 : 0) : '–');
    }
    renderPick();
    oc?.text();
  }

  // ---------------------------------------------------------------- Auswahl der Mengen-Einheit
  const pickEl = () => el.querySelector('.os-qpick');
  function renderPick() {
    const pk = pickEl();
    if (!pk || pk.hidden) return;
    const a = avail();
    const html = Object.entries(QTY_MODES).map(([m, d]) => {
      const v = modeVal(m);
      // Ring: Anteil der Margin am verfügbaren Guthaben
      const ring = m === 'usd' ? `<i class="os-ring" style="--p:${v != null && a ? Math.min(100, (v / a) * 100) : 0}"></i>` : '';
      return `<button type="button" class="os-qitem${m === qtyMode ? ' active' : ''}" data-qmode="${m}">` +
        `<span>${esc(t(d.label))}${d.help ? `<i class="os-qhelp" data-help="${m}">${I.info}</i>` : ''}</span>` +
        `<b>${ring}${modeTxt(m, v)}</b>` +
        (d.help ? `<small class="os-qhelptxt">${esc(t(d.help))}</small>` : '') + '</button>';
    }).join('');
    const list = pk.querySelector('.os-qlist');
    if (list.innerHTML !== html) {
      const open = [...list.querySelectorAll('.os-qitem.help')].map((b) => b.dataset.qmode);
      list.innerHTML = html;
      for (const m of open) list.querySelector(`[data-qmode="${m}"]`)?.classList.add('help');
    }
  }
  function showPick(on) {
    const pk = pickEl();
    if (!pk) return;
    pk.hidden = !on;
    if (!on) return;
    renderPick();
    if (desk) { // Desktop: Liste unter dem Knopf
      const chip = el.querySelector('.os-qmode');
      const r = chip?.getBoundingClientRect(), base = el.getBoundingClientRect();
      if (r) { pk.style.top = r.bottom - base.top + 4 + 'px'; pk.style.right = base.right - r.right + 'px'; }
    }
  }
  function pickMode(m) {
    qtyMode = m;
    store.set('paperQtyMode', m);
    showPick(false);
    // Risiko braucht einen Stop-Loss: einschalten, wenn er aus ist
    if ((m === 'risk' || m === 'riskPct') && !st.slOn) { setExit('sl', true); st.exits = true; save(); render(); }
    else update(true);
  }

  /** Eingabe übernehmen (in Ticks bzw. % umgerechnet, wenn ⇄ aktiv ist). */
  function input(k, s) {
    const r = ref();
    const v = parseNum(s, k === 'qty' || alt[k] ? null : r ?? px()); // Preise: Schreibweise am Kurs erkennen
    if (!Number.isFinite(v)) return;
    if (k === 'qty') {
      const q = alt.qty ? QTY_MODES[qtyMode].qty(v) : v;
      if (q != null && Number.isFinite(q)) st.qty = alt.qty ? +q.toFixed(6) : q; // 6 Stellen: eingetippter Betrag bleibt genau
    } else if (k === 'price') {
      const ba = bidAsk(), b = st.side > 0 ? ba.ask : ba.bid;
      st.price = alt.price ? (b == null ? st.price : round(b + v * tick())) : v;
    } else {
      // Ticks: Take-Profit in Gewinnrichtung, Stop-Loss in Verlustrichtung
      const dir = (k === 'tp' ? 1 : -1) * st.side;
      st[k] = alt[k] ? (r == null ? st[k] : round(r + dir * Math.abs(v) * tick())) : v;
      st[k + 'Set'] = true;
    }
    update();
  }

  function go() {
    const err = el.querySelector('[data-v="err"]');
    try {
      for (const k of ['tp', 'sl']) if (st[k + 'On'] && !(st[k] > 0)) throw new Error('Ungültiger Preis');
      paper.place({
        symbol: ctx.symbol(), side: st.side, qty: st.qty, type: st.type,
        price: st.type === 'market' ? null : st.price,
        sl: st.slOn ? st.sl : null, tp: st.tpOn ? st.tp : null, lev: lev(),
      }, o.last());
      store.set('paperQty', st.qty);
      if (!desk) return close();
      // Desktop: Fenster bleibt offen, kurze Bestätigung auf dem Knopf. TP/SL gehören zur eben aufgegebenen Order:
      // wieder aus, sonst überschriebe ein Nachkauf die inzwischen geänderten Werte der Position
      Object.assign(st, { tpOn: false, slOn: false, tpSet: false, slSet: false });
      render();
      const b = el.querySelector('.os-go');
      b.classList.add('done');
      setTimeout(() => b.classList.remove('done'), 700);
    } catch (e) {
      err.textContent = t(e.message);
    }
  }

  el.addEventListener('click', (e) => {
    const pk = pickEl();
    const help = e.target.closest('[data-help]');
    if (help) return help.closest('.os-qitem').classList.toggle('help'); // ⓘ: Erklärung ein-/ausblenden
    const b = e.target.closest('button');
    if (pk && !pk.hidden && !e.target.closest('.os-qlist') && b?.dataset.act !== 'qmode') { showPick(false); if (!b) return; }
    if (!b || b.disabled) return;
    if (b.dataset.qmode) return pickMode(b.dataset.qmode);
    if (b.dataset.levset) return setLev(b.dataset.levset);
    if (b.dataset.levstep) return setLev(lev() + Number(b.dataset.levstep));
    if (b.dataset.act === 'qmode') return showPick(pk.hidden);
    if (b.dataset.side) setSide(Number(b.dataset.side));
    else if (b.dataset.type) { st.type = b.dataset.type; if (st.price == null) st.price = px(); save(); render(); }
    else if (b.dataset.swap) { alt[b.dataset.swap] = !alt[b.dataset.swap]; update(true); }
    else if (b.dataset.act === 'exits') { st.exits = !st.exits; save(); render(); }
    else if (b.dataset.act === 'discard') close();
    else if (b.dataset.act === 'go') go();
    else if (b.dataset.act === 'overview') { if (!desk) close(); o.overview(); }
  });
  el.addEventListener('input', (e) => {
    const k = e.target.dataset.in;
    if (k) input(k, e.target.value);
    else if (e.target.dataset.levrange != null) setLev(e.target.value);
    else if (e.target.dataset.lev != null && e.target.value !== '') setLev(e.target.value);
  });
  /** Hebel setzen (1–MAX, ganze Zahlen) und je Symbol merken. */
  function setLev(v) {
    const n = Math.max(1, Math.min(MAX_LEVERAGE, Math.round(Number(String(v).replace(',', '.')) || 1)));
    // Margin (Einsatz) bleibt gleich, der Hebel vergrößert die Position: so ändern sich mit dem Hebel auch
    // Gewinn an TP und Verlust an SL. Bei Menge nach Risiko bestimmt der Stop-Loss die Menge – dort bleibt sie.
    if (!(alt.qty && (qtyMode === 'risk' || qtyMode === 'riskPct')) && st.qty > 0 && n !== lev()) {
      st.qty = +(st.qty * n / lev()).toFixed(6);
    }
    st.lev = n;
    const m = levStore();
    m[ctx.symbol()] = n;
    store.set('paperLev', m);
    update(true);
  }
  el.addEventListener('change', (e) => {
    const k = e.target.dataset.on;
    if (!k) return;
    setExit(k, e.target.checked);
    save();
    render();
  });
  el.addEventListener('focusout', (e) => { if (e.target.dataset.in || e.target.dataset.lev != null) update(true); });
  // Einheiten-Auswahl: Klick außerhalb der Maske oder Esc schließt
  document.addEventListener('pointerdown', (e) => { if (!el.contains(e.target) && pickEl() && !pickEl().hidden) showPick(false); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && pickEl() && !pickEl().hidden) showPick(false); });

  // Handy: von überall (außer Knöpfen/Feldern) nach unten wischen schließt
  if (!desk) swipeDown(el, close);
  // Griff: nach unten wischen schließt
  let y0 = null;
  el.addEventListener('pointerdown', (e) => {
    if (!e.target.closest('.os-grip')) return;
    y0 = e.clientY;
    e.target.setPointerCapture(e.pointerId);
  });
  el.addEventListener('pointermove', (e) => {
    if (y0 == null) return;
    el.style.transform = `translateY(${Math.max(0, e.clientY - y0)}px)`;
  });
  const end = (e) => {
    if (y0 == null) return;
    const dy = e.clientY - y0;
    y0 = null;
    el.style.transform = '';
    if (dy > 70) close();
  };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);

  // ================================================================ Desktop: Order im Chart
  // Wie bei TradingView: an der Einstiegslinie „⊖ | Kauf | ⠿ 1 | Markt“, darüber/darunter die Griffe
  // „TP“ und „SL“. Alles lässt sich senkrecht ziehen; die Preise gehen sofort ins Order-Fenster.
  // Einstieg ziehen macht aus der Markt- eine Limit- bzw. Stop-Order, TP/SL ziehen schaltet sie ein.
  const oc = desk ? chartOrder() : null;
  function chartOrder() {
    const area = view.el.closest('.chart-area');
    const box = document.createElement('div');
    box.className = 'oc';
    box.hidden = true;
    box.innerHTML = `
      <div class="oc-row oc-entry">
        <button type="button" class="oc-x" data-oc="cancel" title="${esc(t('Verwerfen'))}"><i></i></button>
        <button type="button" class="oc-pill" data-oc="go"></button>
        <div class="oc-tag" data-drag="price" title="${esc(t('Ziehen: Einstiegspreis ändern'))}"><i class="oc-grip"></i><b data-oc="qty"></b><span data-oc="type"></span></div>
      </div>
      <div class="oc-row oc-ex" data-k="tp"><div class="oc-tag" data-drag="tp" title="${esc(t('Ziehen: Take-Profit setzen'))}"><i class="oc-grip"></i><span>TP</span><em data-oc="tpv"></em><button type="button" data-oc="tpoff" title="${esc(t('Entfernen'))}">✕</button></div></div>
      <div class="oc-row oc-ex" data-k="sl"><div class="oc-tag" data-drag="sl" title="${esc(t('Ziehen: Stop-Loss setzen'))}"><i class="oc-grip"></i><span>SL</span><em data-oc="slv"></em><button type="button" data-oc="sloff" title="${esc(t('Entfernen'))}">✕</button></div></div>`;
    area.append(box);
    const rows = { price: box.querySelector('.oc-entry'), tp: box.querySelector('[data-k="tp"]'), sl: box.querySelector('[data-k="sl"]') };
    let lines = {}, lineSeries = null, raf = 0, drag = null;

    const money = (v) => (v == null || !Number.isFinite(v) ? '' : usd(v * fx(), true));
    const entry = () => (st.type === 'market' ? (st.side > 0 ? bidAsk().ask : bidAsk().bid) : st.price);

    function clearLines() {
      for (const l of Object.values(lines)) { try { lineSeries.removePriceLine(l); } catch { /* Serie neu */ } }
      lines = {};
    }
    // Preislinien (mit Beschriftung an der Preisachse) anlegen bzw. verschieben
    function line(k, price, color, style) {
      if (price == null || !Number.isFinite(price)) {
        if (lines[k]) { try { lineSeries.removePriceLine(lines[k]); } catch { /* */ } delete lines[k]; }
        return;
      }
      if (!lines[k]) lines[k] = lineSeries.createPriceLine({ price, color, lineWidth: 1, lineStyle: style, axisLabelVisible: true, title: '' });
      else if (lines[k].options().price !== price || lines[k].options().color !== color) lines[k].applyOptions({ price, color });
    }

    /** Lage aller Teile aus den Preisen berechnen (jedes Bild, solange offen: Chart kann scrollen/zoomen). */
    function place() {
      raf = box.hidden ? 0 : requestAnimationFrame(place);
      if (!st || !view.series) return;
      if (lineSeries !== view.series) { clearLines(); lineSeries = view.series; }
      const buy = st.side > 0;
      const e = entry();
      line('price', e, buy ? '#2962ff' : '#f23645', 1);
      line('tp', st.tpOn ? st.tp : null, '#089981', 2);
      line('sl', st.slOn ? st.sl : null, '#f23645', 2);
      let axis = 60;
      try { axis = view.chart.priceScale('right').width(); } catch { /* */ }
      const h = view.mainPaneRect().h;
      const yOf = (p) => (p == null ? null : view.series.priceToCoordinate(p));
      const ye = yOf(e);
      const right = axis + 10 + 'px';
      const put = (row, y) => {
        const vis = y != null && y > -12 && y < h + 12;
        row.style.visibility = vis ? '' : 'hidden';
        if (vis) row.style.transform = `translateY(${Math.round(y) - 11}px)`;
      };
      rows.price.style.right = right;
      put(rows.price, ye);
      // TP/SL rechtsbündig mit dem Einstieg (nicht in die Preisachse); ausgeschaltet knapp über/unter dem Einstieg
      for (const k of ['tp', 'sl']) {
        const row = rows[k];
        row.style.right = right;
        const up = (k === 'tp') === buy; // Kauf: TP oben, SL unten
        put(row, st[k + 'On'] ? yOf(st[k]) : ye == null ? null : ye + (up ? -26 : 26));
      }
    }

    /** Beschriftungen (Seite, Menge, Typ, G/V an TP/SL). */
    function text() {
      if (box.hidden || !st) return;
      const buy = st.side > 0;
      box.classList.toggle('sell', !buy);
      const set = (sel, v) => { const n = box.querySelector(sel); if (n.textContent !== v) n.textContent = v; };
      set('[data-oc="go"]', buy ? t('Kauf') : t('Verkauf'));
      set('[data-oc="qty"]', (st.qty || 0).toLocaleString(locale, { maximumFractionDigits: 4 }));
      set('[data-oc="type"]', st.type === 'market' ? t('Markt') : st.type === 'limit' ? 'Limit' : 'Stop');
      const e = entry();
      for (const k of ['tp', 'sl']) {
        const on = !!st[k + 'On'];
        rows[k].classList.toggle('on', on);
        const v = on && e != null && st[k] != null ? (st[k] - e) * st.side * (st.qty || 0) : null;
        // dazu % auf die Margin (mit Hebel: Kursbewegung × Hebel)
        const roe = v == null || !e ? null : ((st[k] - e) * st.side / e) * lev() * 100;
        set(`[data-oc="${k}v"]`, v == null ? '' : money(v) + (roe == null || !Number.isFinite(roe) ? '' : ` (${roe >= 0 ? '+' : '−'}${fmtNum(Math.abs(roe), 2)} %)`));
      }
    }

    function show(on) {
      box.hidden = !on;
      if (!on) {
        cancelAnimationFrame(raf);
        raf = 0;
        clearLines();
        return;
      }
      text();
      if (!raf) raf = requestAnimationFrame(place);
    }

    // ---------------------------------------------------------- Ziehen
    const priceAt = (clientY) => {
      const y = clientY - view.el.getBoundingClientRect().top;
      const p = view.series?.coordinateToPrice(y);
      return p == null ? null : round(p);
    };
    box.addEventListener('pointerdown', (e) => {
      const g = e.target.closest('[data-drag]');
      if (!g || e.button !== 0 || e.target.closest('button')) return;
      e.preventDefault();
      e.stopPropagation();
      g.setPointerCapture(e.pointerId);
      const off = e.clientY - (g.closest('.oc-row').getBoundingClientRect().top + 11);
      drag = { k: g.dataset.drag, structure: false, e0: entry(), y0: e.clientY, off, moved: false };
    });
    box.addEventListener('pointermove', (e) => {
      if (!drag) return;
      if (!drag.moved && Math.abs(e.clientY - drag.y0) < 4) return; // nur angetippt
      drag.moved = true;
      box.classList.add('dragging');
      const p = priceAt(e.clientY - drag.off);
      if (p == null || p <= 0) return;
      const tk = tick();
      if (drag.k === 'price') {
        // Einstieg: Kauf unter dem Kurs = Limit, darüber = Stop (Verkauf umgekehrt); TP/SL wandern mit
        const ba = bidAsk(), cur = st.side > 0 ? ba.ask : ba.bid;
        const old = entry();
        const type = cur == null ? 'limit' : (p - cur) * st.side < 0 ? 'limit' : 'stop';
        if (type !== st.type) drag.structure = true;
        st.type = type;
        st.price = p;
        if (old != null) {
          const d = p - old;
          if (st.tp != null) st.tp = round(st.tp + d);
          if (st.sl != null) st.sl = round(st.sl + d);
        }
      } else {
        // TP auf der Gewinn-, SL auf der Verlustseite des Einstiegs halten
        const e0 = entry();
        const dir = (drag.k === 'tp' ? 1 : -1) * st.side;
        let v = p;
        if (e0 != null && (v - e0) * dir < tk) v = round(e0 + dir * tk);
        if (!st[drag.k + 'On']) { st[drag.k + 'On'] = true; drag.structure = true; }
        st[drag.k] = v;
        st[drag.k + 'Set'] = true;
      }
      if (drag.structure) { drag.structure = false; render(); } else update(true);
    });
    const end = () => {
      if (!drag) return;
      drag = null;
      box.classList.remove('dragging');
      save();
    };
    box.addEventListener('pointerup', end);
    box.addEventListener('pointercancel', end);
    box.addEventListener('click', (e) => {
      const b = e.target.closest('[data-oc]');
      if (!b || b.tagName !== 'BUTTON') return;
      const a = b.dataset.oc;
      if (a === 'cancel') close();
      else if (a === 'go') go();
      else if (a === 'tpoff' || a === 'sloff') { st[a.slice(0, 2) + 'On'] = false; save(); render(); }
    });
    // Chart soll unter den Griffen nicht schwenken/zoomen
    for (const ev of ['mousedown', 'wheel', 'dblclick']) box.addEventListener(ev, (e) => e.stopPropagation());

    return { show, text };
  }

  let shownSym = null;
  const _open = open;
  open = (side) => { shownSym = ctx.symbol(); _open(side); };
  return {
    open: (side) => open(side), close, update: () => update(),
    /** Geld-/Briefkurs und Spanne als Text (für die Kauf/Verkauf-Knöpfe im Chart). */
    prices() { const ba = bidAsk(); return { bid: fmtP(ba.bid), ask: fmtP(ba.ask), spread: spreadTxt(ba) }; },
    setSide: (s) => st && setSide(s),
    /** Anderes Symbol geladen: Maske mit neuen Kursen neu aufbauen. */
    symbolChanged() { if (!el.hidden && shownSym !== ctx.symbol()) open(st.side); },
    get isOpen() { return !el.hidden; },
  };
}
