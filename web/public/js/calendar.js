// Kalender: Wirtschaftstermine dieser Woche, Earnings und Ex-Dividenden-Tage – in der eigenen Zeitzone.
import { $, store, fmtNum, escapeHtml } from './util.js';
import { t, locale } from './i18n.js';
import { api, pct, price, big, logo } from './hub.js';
import { renderPushPanel, pushIsOn, bellIcon } from './pushnotify.js';

export const IMPACTS = [['High', 'Hoch'], ['Medium', 'Mittel'], ['Low', 'Niedrig'], ['Holiday', 'Feiertag']];
const CURRENCIES = ['USD', 'EUR', 'GBP', 'JPY', 'CNY', 'CHF', 'CAD', 'AUD', 'NZD'];
export const FLAG = { USD: 'country/US', EUR: 'country/EU', GBP: 'country/GB', JPY: 'country/JP', CNY: 'country/CN', CHF: 'country/CH', CAD: 'country/CA', AUD: 'country/AU', NZD: 'country/NZ' };
const homeTz = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
/**
 * Zeitzone für Kalender und Fahnen im Chart: Standard ist die Systemzeit des Geräts (jedes Gerät seine eigene).
 * Eine andere Zone gilt nur, wenn sie ausdrücklich gewählt wurde (tzSet) – früher wurde die Zone des ersten
 * Geräts automatisch gespeichert und galt dann auf allen Geräten; solche Werte zählen nicht mehr.
 */
const zoneOf = (s) => (s?.tzSet && s.tz) || homeTz();
/** Ereignis an window, wenn sich die Auswahl im Kalender ändert (die Marker im Chart folgen ihr). */
export const CAL_EVENT = 'bx:calendar';

/** Auswahl im Wirtschaftskalender: Wichtigkeit, Währungen (leer = alle), Zeitzone – gilt auch im Chart. */
export function calSelection() {
  const s = store.get('hub.cal', {}) || {};
  return {
    impacts: Array.isArray(s.impacts) ? s.impacts : ['High', 'Medium'],
    cur: Array.isArray(s.cur) ? s.cur : [],
    tz: zoneOf(s),
  };
}

/** Montag 00:00 bis Sonntag 24:00 der laufenden Woche in der Zeitzone tz (Unix-Sekunden). */
function weekRange(tz, offsetWeeks = 0) {
  const now = new Date();
  const dayKey = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
  const wd = new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'short' }).format(now);
  const idx = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(wd);
  // Mitternacht in tz finden: Tag als UTC-Mitternacht minus Versatz der Zone
  const offsetAt = (d) => {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(d).map((x) => [x.type, x.value]));
    return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - d.getTime();
  };
  const [y, m, d] = dayKey(now).split('-').map(Number);
  const mondayUtc = Date.UTC(y, m - 1, d - idx + offsetWeeks * 7);
  const start = mondayUtc - offsetAt(new Date(mondayUtc));
  const endUtc = mondayUtc + 7 * 86400_000;
  const end = endUtc - offsetAt(new Date(endUtc));
  return [Math.floor(start / 1000), Math.floor(end / 1000)];
}

export function renderCalendar(root, nav) {
  const st = { view: 'economic', impacts: ['High', 'Medium'], cur: [], week: 0, ...store.get('hub.cal', {}) };
  if (!['economic', 'earnings', 'dividends'].includes(st.view)) st.view = 'economic';
  if (!st.tzSet) st.tz = ''; // Systemzeit
  const zone = () => zoneOf(st);
  let seq = 0, data = null, timer = null, pushCleanup = null;
  const save = () => { store.set('hub.cal', st); dispatchEvent(new Event(CAL_EVENT)); };
  const tzList = (() => {
    let l = [];
    try { l = Intl.supportedValuesOf('timeZone'); } catch { /* alter Browser */ }
    return [...new Set(['UTC', 'America/New_York', 'Europe/London', 'Europe/Berlin', 'Europe/Istanbul', 'Asia/Tokyo', ...l])];
  })();
  const fmt = (o) => new Intl.DateTimeFormat(locale, { timeZone: zone(), ...o });
  const dayKey = (s) => new Intl.DateTimeFormat('en-CA', { timeZone: zone(), year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(s * 1000));
  const dayLabel = (s) => fmt({ weekday: 'long', day: '2-digit', month: 'long' }).format(new Date(s * 1000));
  const timeLabel = (s) => fmt({ hour: '2-digit', minute: '2-digit' }).format(new Date(s * 1000));

  root.innerHTML = `<div class="hub-page cal-page">
    <div class="hub-bar">
      <div class="seg" id="calView"></div>
      <span class="grow"></span>
      <button type="button" id="calPushBtn" class="cal-push-btn" title="${escapeHtml(t('Mitteilungen bei roten Terminen'))}">${bellIcon}<span>${escapeHtml(t('Mitteilungen'))}</span></button>
      <label class="cal-tz">${escapeHtml(t('Zeitzone'))} <select id="calTz"><option value=""${st.tzSet ? '' : ' selected'}>${escapeHtml(t('Systemzeit ({z})', { z: homeTz() }))}</option>` +
        `${tzList.map((z) => `<option${st.tzSet && z === st.tz ? ' selected' : ''}>${escapeHtml(z)}</option>`).join('')}</select></label>
    </div>
    <div class="cal-push" id="calPush" hidden></div>
    <div class="hub-bar" id="calFilters"></div>
    <div class="hub-meta" id="calMeta"></div>
    <div id="calBody"></div>
  </div>`;

  function renderBar() {
    $('calView').innerHTML = [['economic', 'Wirtschaft'], ['earnings', 'Earnings'], ['dividends', 'Dividenden']]
      .map(([k, l]) => `<button type="button" data-view="${k}" class="${k === st.view ? 'active' : ''}">${escapeHtml(t(l))}</button>`).join('');
    if (st.view === 'economic') {
      $('calFilters').innerHTML =
        `<div class="chips">${IMPACTS.map(([k, l]) => `<button type="button" data-impact="${k}" class="${st.impacts.includes(k) ? 'active' : ''}"><i class="imp ${k}"></i>${escapeHtml(t(l))}</button>`).join('')}</div>` +
        `<div class="chips">${CURRENCIES.map((c) => `<button type="button" data-cur="${c}" class="${!st.cur.length || st.cur.includes(c) ? 'active' : ''}">${logo(FLAG[c], c, 14)}${c}</button>`).join('')}</div>`;
    } else {
      $('calFilters').innerHTML = `<div class="seg">${[[-1, 'Letzte Woche'], [0, 'Diese Woche'], [1, 'Nächste Woche']]
        .map(([k, l]) => `<button type="button" data-week="${k}" class="${k === st.week ? 'active' : ''}">${escapeHtml(t(l))}</button>`).join('')}</div>`;
    }
  }

  async function load() {
    const id = ++seq;
    data = null;
    $('calMeta').textContent = t('Lade …');
    $('calBody').innerHTML = '';
    try {
      if (st.view === 'economic') data = await api('/api/economic');
      else {
        const [from, to] = weekRange(zone(), st.week);
        data = await api(`/api/${st.view}?from=${from}&to=${to}`);
      }
    } catch (e) {
      if (id === seq) $('calMeta').textContent = t('Fehler: {e}', { e: t(e.message) });
      return;
    }
    if (id === seq) render(true);
  }

  /** Liste nach Tagen gruppieren und zeichnen. */
  function render(scroll) {
    if (!data) return;
    const now = Date.now() / 1000;
    let items, timeOf, rowHtml;
    if (st.view === 'economic') {
      items = data.filter((e) => st.impacts.includes(e.impact) && (!st.cur.length || st.cur.includes(e.currency)));
      timeOf = (e) => e.time;
      rowHtml = (e) => `<tr class="${e.time < now ? 'past' : ''}"><td class="time">${e.allDay ? escapeHtml(t('Ganztägig')) : timeLabel(e.time)}</td>` +
        `<td class="cur">${logo(FLAG[e.currency], e.currency, 16)}${escapeHtml(e.currency)}</td><td><i class="imp ${e.impact}" title="${escapeHtml(t(IMPACTS.find((x) => x[0] === e.impact)?.[1] || e.impact))}"></i></td>` +
        `<td class="ttl">${escapeHtml(e.title)}</td><td class="num">${escapeHtml(e.actual || '–')}</td><td class="num">${escapeHtml(e.forecast || '–')}</td><td class="num">${escapeHtml(e.previous || '–')}</td></tr>`;
      $('calMeta').textContent = t('{n} Termine diese Woche · Quelle: Forex Factory', { n: items.length });
    } else if (st.view === 'earnings') {
      items = data;
      timeOf = (e) => e.date;
      const when = (x) => ({ 1: t('nach Börsenschluss'), '-1': t('vor Börsenbeginn') }[x] || '');
      const surprise = (a, est) => (a == null || !est || Math.abs(est) < 0.01 ? '' : ' ' + pct(((a - est) / Math.abs(est)) * 100, 1));
      // gemeldet: Ist-Wert (Schätzung) und Überraschung; sonst Schätzung
      const epsCell = (e) => (e.reported ? `${e.eps == null ? '–' : fmtNum(e.eps, 2)} <small>(${e.epsEst == null ? '–' : fmtNum(e.epsEst, 2)})</small>${surprise(e.eps, e.epsEst)}` : e.epsEst == null ? '–' : fmtNum(e.epsEst, 2));
      const revCell = (e) => (e.reported ? `${big(e.rev)} <small>(${big(e.revEst)})</small>${surprise(e.rev, e.revEst)}` : big(e.revEst));
      rowHtml = (e) => `<tr data-sym="${escapeHtml(e.symbol)}"><td class="sym">${logo(e.logoid, e.symbol)}<span><b>${escapeHtml(e.name)}</b><small>${escapeHtml(e.description || '')}</small></span></td>` +
        `<td>${e.reported ? `<span class="badge-ok">${escapeHtml(t('gemeldet'))}</span>` : escapeHtml(when(e.when))}</td><td class="num">${epsCell(e)}</td>` +
        `<td class="num">${revCell(e)}</td><td class="num">${big(e.market_cap_basic)}</td><td class="num">${price(e.close)}</td><td class="num">${pct(e.change)}</td>` +
        `<td class="acts"><button data-act="research" title="${escapeHtml(t('Research'))}">i</button></td></tr>`;
      $('calMeta').textContent = t('{n} Unternehmen (US, ab 1 Mrd. Börsenwert)', { n: items.length });
    } else {
      items = data;
      timeOf = (e) => e.ex_dividend_date_upcoming;
      rowHtml = (e) => `<tr data-sym="${escapeHtml(e.symbol)}"><td class="sym">${logo(e.logoid, e.symbol)}<span><b>${escapeHtml(e.name)}</b><small>${escapeHtml(e.description || '')}</small></span></td>` +
        `<td class="num">${e.dividend_amount_upcoming == null ? '–' : fmtNum(e.dividend_amount_upcoming, 3)}</td><td class="num">${e.dividends_yield_current == null ? '–' : fmtNum(e.dividends_yield_current, 2) + ' %'}</td>` +
        `<td class="num">${big(e.market_cap_basic ?? e.aum)}</td><td class="num">${price(e.close)}</td>` +
        `<td class="acts"><button data-act="research" title="${escapeHtml(t('Research'))}">i</button></td></tr>`;
      $('calMeta').textContent = t('{n} Ex-Dividenden-Termine (US, ab 1 Mrd.)', { n: items.length });
    }
    const head = {
      economic: ['Zeit', 'Währung', '', 'Termin', 'Ist', 'Prognose', 'Vorher'],
      earnings: ['Unternehmen', 'Zeitpunkt', 'EPS (Schätzung)', 'Umsatz (Schätzung)', 'Börsenwert', 'Kurs', 'Änd. %', ''],
      dividends: ['Wert', 'Dividende', 'Rendite', 'Börsenwert', 'Kurs', ''],
    }[st.view];
    const days = new Map();
    for (const e of [...items].sort((a, b) => timeOf(a) - timeOf(b))) {
      const k = dayKey(timeOf(e));
      if (!days.has(k)) days.set(k, { label: dayLabel(timeOf(e)), list: [] });
      days.get(k).list.push(e);
    }
    const today = dayKey(now);
    $('calBody').innerHTML = days.size
      ? [...days].map(([k, d]) => `<section class="cal-day${k === today ? ' today' : ''}" data-day="${k}"><h3>${escapeHtml(d.label)}${k === today ? ` <span class="badge">${escapeHtml(t('Heute'))}</span>` : ''}</h3>` +
        `<div class="hub-table-wrap"><table class="hub-table cal-table ${st.view}"><thead><tr>${head.map((h) => `<th>${escapeHtml(h ? t(h) : '')}</th>`).join('')}</tr></thead><tbody>${d.list.map(rowHtml).join('')}</tbody></table></div></section>`).join('')
      : `<div class="hub-meta">${escapeHtml(t('Keine Termine für diese Auswahl'))}</div>`;
    if (scroll) root.querySelector('.cal-day.today')?.scrollIntoView({ block: 'start' });
  }

  // Mitteilungen bei roten Terminen (pushnotify.js): Glocke zeigt, ob sie auf diesem Gerät an sind
  const markBell = (on) => $('calPushBtn')?.classList.toggle('on', on);
  pushIsOn().then(markBell);
  $('calPushBtn').addEventListener('click', () => {
    const el = $('calPush');
    el.hidden = !el.hidden;
    $('calPushBtn').classList.toggle('active', !el.hidden);
    if (!el.hidden && !pushCleanup) {
      pushCleanup = renderPushPanel(el, { currencies: CURRENCIES, flag: (c) => logo(FLAG[c], c, 14), defaultCur: () => [...st.cur], onChange: markBell });
    }
  });

  root.firstElementChild.addEventListener('click', (e) => {
    const v = e.target.closest('[data-view]');
    if (v) { st.view = v.dataset.view; save(); renderBar(); return load(); }
    const w = e.target.closest('[data-week]');
    if (w) { st.week = Number(w.dataset.week); save(); renderBar(); return load(); }
    const i = e.target.closest('[data-impact]');
    if (i) {
      const k = i.dataset.impact;
      st.impacts = st.impacts.includes(k) ? st.impacts.filter((x) => x !== k) : [...st.impacts, k];
      save(); renderBar(); return render();
    }
    const c = e.target.closest('[data-cur]');
    if (c) {
      const k = c.dataset.cur;
      // erster Klick: nur diese Währung; danach umschalten; alle aus = alle
      let cur = st.cur.length ? [...st.cur] : [];
      if (!cur.length) cur = [k];
      else cur = cur.includes(k) ? cur.filter((x) => x !== k) : [...cur, k];
      st.cur = cur.length === CURRENCIES.length ? [] : cur;
      save(); renderBar(); return render();
    }
    const tr = e.target.closest('tr[data-sym]');
    if (tr) (e.target.closest('[data-act=research]') ? nav.research : nav.load)(tr.dataset.sym);
  });
  $('calTz').addEventListener('change', (e) => {
    st.tz = e.target.value; // leer = Systemzeit
    st.tzSet = !!st.tz;
    save();
    if (st.view === 'economic') render(true);
    else load();
  });
  renderBar();
  load();
  // vergangene Termine laufend abblenden; Wirtschaft: Ist-Werte still nachladen (Server holt sie höchstens einmal pro Minute)
  async function refresh() {
    const id = seq;
    try {
      const d = await api('/api/economic');
      if (id === seq && st.view === 'economic' && data) data = d;
    } catch { /* nächster Versuch in einer Minute */ }
    if (id === seq) render(false);
  }
  timer = setInterval(() => (st.view === 'economic' && !document.hidden ? refresh() : render(false)), 60_000);
  return () => { seq++; clearInterval(timer); pushCleanup?.(); };
}
