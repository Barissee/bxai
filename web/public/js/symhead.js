// Handy: Kopf oben im Chart (statt der Legendenzeile „Symbol · Zeitrahmen O H T S“):
//   [Logo] Firmenname  [● | D]        <- Handelsphase | Datenart (Echtzeit/verzögert), antippbar
//   Kurs  Änderung (Änderung %)
// Antippen der Plakette öffnet ein Blatt von unten: Handelsphase mit Countdown bis zum nächsten Wechsel,
// Tagesleiste der Handelszeiten (nachts, vorbörslich, regulär, nachbörslich) mit „jetzt“-Marke, Zeitzone
// der Börse, Börse und Datenart.
import { fmtNum, priceDigits, escapeHtml as esc } from './util.js';
import { logoHtml } from './watchlist.js';
import { t, locale } from './i18n.js';
import { addDays, earlyToday, exchangeClock, plan } from './hours.js';

const ICON = {
  sun: '<svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor" aria-hidden="true"><path d="M6.5 17a5.5 5.5 0 0111 0z"/><path d="M2.5 17h19M12 4.5v3M4.6 8.6l2.1 2.1M19.4 8.6l-2.1 2.1M1.8 13.5h2.8M19.4 13.5h2.8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" fill="none"/></svg>',
  moon: '<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true"><path d="M20 14.5A8.5 8.5 0 019.5 4a8.5 8.5 0 1010.5 10.5z"/></svg>',
  dot: '<i class="sh-dot"></i>',
  live: '<svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor" aria-hidden="true"><path d="M13 2L4.5 13.5H11L10 22l8.5-11.5H12z"/></svg>',
  delayed: '<b class="sh-d">D</b>',
  other: '<b class="sh-d">≈</b>', // Kurse von einer anderen Börse als der Heimatbörse (z. B. Cboe One statt NASDAQ)
  clock: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>',
  exchange: '<svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor" aria-hidden="true"><path d="M12 3l9 5v2H3V8zM5 11h2.5v7H5zM10.75 11h2.5v7h-2.5zM16.5 11H19v7h-2.5zM3 19.5h18V21H3z"/></svg>',
};

// Handelsphase (current_session der Kurse) -> Darstellung
const PHASE = {
  market: { cls: 'open', icon: ICON.dot, label: 'Markt geöffnet' },
  pre_market: { cls: 'pre', icon: ICON.sun, label: 'Vorbörslicher Handel' },
  post_market: { cls: 'post', icon: ICON.moon, label: 'Nachbörslicher Handel' },
  out_of_session: { cls: 'closed', icon: ICON.moon, label: 'Markt geschlossen' },
  holiday: { cls: 'closed', icon: ICON.moon, label: 'Feiertag' },
  night: { cls: 'night', icon: ICON.moon, label: 'Nachthandel' },
};
// Abschnitte der Tagesleiste (Schlüssel aus /api/symbol -> times)
const SEG = { night: 'night', premarket: 'pre', regular: 'open', postmarket: 'post' };
const SEG_LABEL = { night: 'Nachthandel', pre: 'Vorbörslicher Handel', open: 'Regulärer Handel', post: 'Nachbörslicher Handel' };

const infoCache = new Map();
function symbolInfo(symbol) {
  if (!infoCache.has(symbol)) {
    infoCache.set(symbol, fetch(`/api/symbol?symbol=${encodeURIComponent(symbol)}`)
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null)
      .then((i) => { if (!i) infoCache.delete(symbol); return i; }));
  }
  return infoCache.get(symbol);
}

// ---------------------------------------------------------------- Handelszeiten
/** Handelsabschnitte ab 00:00 des Börsentags `day` in Minuten (verkürzte Tage, Feiertage, Wochenende beachtet): [{ kind, a, b }] */
const schedule = (info, day) => plan(info, Object.keys(SEG), day).map((x) => ({ ...x, kind: SEG[x.id] }));

/** Abschnitte nur dieses einen Tages, 0…1440. */
const daySegments = (info, day) => schedule(info, day)
  .filter((x) => x.b > 0 && x.a < 1440)
  .map((x) => ({ ...x, a: Math.max(0, x.a), b: Math.min(1440, x.b) }));
const WEEKDAY = '20260107'; // irgendein normaler Mittwoch: so sieht ein üblicher Handelstag aus

const SESSION_OF_KIND = { open: 'market', pre: 'pre_market', post: 'post_market', night: 'night' };
/** Handelsphase laut Plan (Schlüssel wie current_session). */
function plannedPhase(info, ms = Date.now()) {
  const { day, min } = exchangeClock(info.timezone, ms);
  const cur = schedule(info, day).find((s) => s.a <= min && min < s.b);
  return cur ? SESSION_OF_KIND[cur.kind] : 'out_of_session';
}
/** Handel offen, obwohl der Plan „zu“ sagt, oder umgekehrt – auch 20 Minuten vor und nach jetzt (also kein normaler Wechsel)? */
const planIsWrong = (info, phase) => !!phase && [-20, 0, 20].every((m) => (plannedPhase(info, Date.now() + m * 60_000) === 'market') !== (phase === 'market'));

/** Text „1 Stunde und 4 Minuten“. */
function durationText(min) {
  min = Math.max(1, Math.round(min));
  const d = Math.floor(min / 1440), h = Math.floor((min % 1440) / 60), m = min % 60;
  const part = (n, one, many) => `${n} ${t(n === 1 ? one : many)}`;
  const parts = [];
  if (d) parts.push(part(d, 'Tag', 'Tagen'));
  if (h) parts.push(part(h, 'Stunde', 'Stunden'));
  if (m && !d) parts.push(part(m, 'Minute', 'Minuten'));
  return parts.length > 1 ? parts.slice(0, -1).join(', ') + ' ' + t('und') + ' ' + parts.at(-1) : parts[0];
}

/** Satz zur nächsten Änderung der Handelsphase (oder '' wenn der Plan nicht zur echten Phase passt). */
function nextChangeText(phase, info) {
  if (!info?.times || !info.timezone) return '';
  if (/24x7/.test(info.times.regular || '')) return t('Hier wird rund um die Uhr gehandelt.');
  const { day, min } = exchangeClock(info.timezone);
  const sch = schedule(info, day);
  const cur = sch.find((s) => s.a <= min && min < s.b);
  const curPhase = cur ? SESSION_OF_KIND[cur.kind] : 'out_of_session';
  // Plan und echte Phase widersprechen sich (z. B. Handel ausgesetzt): lieber nichts sagen
  if (curPhase !== (phase === 'holiday' ? 'out_of_session' : phase)) return '';
  if (!cur) {
    const next = sch.find((s) => s.a > min);
    if (!next) return '';
    const what = next.kind === 'open' ? 'Die Börse öffnet in {d}.' : next.kind === 'pre' ? 'Der vorbörsliche Handel beginnt in {d}.' : 'Der Handel beginnt in {d}.';
    return t(what, { d: durationText(next.a - min) });
  }
  // nahtlos anschließender Abschnitt?
  const after = sch.find((s) => s.a === cur.b && s !== cur);
  const d = durationText(cur.b - min);
  if (cur.kind === 'open') {
    if (after?.kind === 'post') return t('Sie wird in {d} in den nachbörslichen Handel versetzt.', { d });
    return t('Sie schließt in {d}.', { d });
  }
  if (cur.kind === 'pre') return t('Die Börse öffnet in {d}.', { d });
  if (cur.kind === 'night' && after?.kind === 'pre') return t('Der vorbörsliche Handel beginnt in {d}.', { d });
  return t('Der Handel endet in {d}.', { d });
}

/** Satz zu einem verkürzten Börsentag (z. B. Heiligabend), sonst ''. */
function shortDayText(info) {
  const e = earlyToday(info);
  if (!e) return '';
  const at = (sec, timeZone) => new Date(sec * 1000).toLocaleTimeString(locale, { timeZone, hour: '2-digit', minute: '2-digit' });
  const a = at(e[0], info.timezone), b = at(e[1], info.timezone), c = at(e[0]);
  return a === c ? t('Heute ist ein kurzer Börsentag: Schluss ist um {a} statt {b} Uhr.', { a, b })
    : t('Heute ist ein kurzer Börsentag: Schluss ist um {a} statt {b} Uhr, bei dir um {c} Uhr.', { a, b, c });
}

/** Geschlossen, ohne dass es im Plan steht (Broker-Symbole an Feiertagen, siehe Watchlist): sagen, wann der letzte Kurs kam. */
function lastPriceText(sec) {
  const at = new Date(sec * 1000);
  return t('Der letzte Kurs kam am {d} um {a} Uhr.', { d: at.toLocaleDateString(locale, { day: '2-digit', month: '2-digit' }), a: at.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' }) });
}

/** „0400-0930“ -> „04:00–09:30“ (Uhrzeit der Börse) */
const fmtRange = (r) => (r && /^\d{4}-\d{4}$/.test(r) ? `${r.slice(0, 2)}:${r.slice(2, 4)}–${r.slice(5, 7)}:${r.slice(7, 9)}` : '');

const hhmm = (m) => `${String(Math.floor((m % 1440) / 60)).padStart(2, '0')}:${String(Math.round(m % 60)).padStart(2, '0')}`;

/** „New York (UTC-5), 14:55“ */
function tzText(tz) {
  const city = tz === 'Etc/UTC' || tz === 'UTC' ? 'UTC' : tz.split('/').pop().replace(/_/g, ' ');
  let off = '';
  try {
    off = new Intl.DateTimeFormat('en-US', { timeZone: tz, timeZoneName: 'shortOffset' }).formatToParts(new Date()).find((p) => p.type === 'timeZoneName')?.value || '';
  } catch { /* alter Browser */ }
  off = off.replace('GMT', 'UTC');
  if (off === 'UTC') off = 'UTC±0';
  const time = new Date().toLocaleTimeString(locale, { timeZone: tz, hour: '2-digit', minute: '2-digit' });
  return `${city}${off && city !== 'UTC' ? ` (${off})` : ''}, ${time}`;
}

/**
 * @param o.wl    Watchlist (Kurse in wl.quotes, wl.active = Chart-Symbol)
 * @param o.view  ChartView
 * @param o.grip  Ziehgriff für Blätter (aus mobile.js)
 * @param o.mq    MediaQueryList der Handy-Ansicht
 * @param o.session  Handelszeit im Chart: { options, wanted(), active(), set(id) } (aus main.js)
 */
export function initSymbolHead({ wl, view, grip, mq, session }) {
  // ---- Kopf im Chart
  const head = document.createElement('header');
  head.className = 'm-symhead';
  head.innerHTML = `<div class="sh-row"><span class="sh-logo"></span><span class="sh-name"></span>
      <button type="button" class="sh-pill" title="${esc(t('Handelszeiten und Daten'))}"><span class="sh-ph"></span><span class="sh-src"></span></button></div>
    <div class="sh-price"></div>`;
  view.legendsEl.prepend(head);
  const $h = (s) => head.querySelector(s);

  const sym = () => wl.active || view.symbol;
  const quote = () => wl.quotes[sym()] || {};
  /** Andere Börse als im Kürzel, von der die Kurse kommen (z. B. „Cboe One“), sonst ''. */
  const feedOf = (s, q) => {
    const ex = s.includes(':') ? s.split(':')[0] : '';
    return q.exchange && ex && q.exchange.toUpperCase() !== ex.toUpperCase() ? q.exchange : '';
  };
  const delayedMin = (q) => (typeof q.update_mode === 'string' && q.update_mode.startsWith('delayed') ? Math.round((parseInt(q.update_mode.split('_').pop(), 10) || 900) / 60) : 0);

  function renderHead() {
    if (!mq.matches) return;
    const s = sym();
    if (!s) return;
    const q = quote();
    const key = s + '|' + (q.logoid || '') + (q['base-currency-logoid'] || '');
    const logo = $h('.sh-logo');
    if (logo.dataset.key !== key) {
      logo.dataset.key = key;
      logo.innerHTML = logoHtml(s, 22, q);
    }
    const name = q.description || s.split(':').pop();
    if ($h('.sh-name').textContent !== name) $h('.sh-name').textContent = name;
    const ph = PHASE[q.current_session];
    const phEl = $h('.sh-ph');
    phEl.className = 'sh-ph ' + (ph?.cls || 'unknown');
    if (phEl.dataset.k !== (q.current_session || '')) {
      phEl.dataset.k = q.current_session || '';
      phEl.innerHTML = ph ? ph.icon : ICON.dot;
    }
    const dl = delayedMin(q), feed = feedOf(s, q);
    const kind = dl ? 'delayed' : feed ? 'other' : 'live';
    const src = $h('.sh-src');
    src.className = 'sh-src ' + kind;
    if (src.dataset.k !== kind) {
      src.dataset.k = kind;
      src.innerHTML = ICON[kind];
    }

    // Kurs: Fadenkreuz auf einer Kerze -> deren Schluss und Änderung zur Kerze davor; sonst Kurs und Änderung heute
    const cp = view.crosshair;
    let price, ch, chp;
    const bars = view.bars;
    const i = cp?.time != null ? view.indexAtTime(cp.time) : -1;
    // Bezugskurs der Tagesänderung (Vortagesschluss bzw. 24h bei Krypto) aus dem Kurs: lp − ch
    const base = q.lp != null && q.ch != null ? q.lp - q.ch : q.prev_close_price ?? null;
    const live = bars.at(-1);
    if (i >= 0) {
      const prev = i > 0 ? bars[i - 1].close : bars[i].open;
      price = bars[i].close;
      ch = price - prev;
      chp = prev ? (ch / prev) * 100 : 0;
    } else if (live && base > 0 && view.symbol === s && !window.fakeView?.replay?.active) {
      // Live: Kurs der laufenden Kerze (kommt mit jedem Tick), Änderung gegen den Bezugskurs –
      // so bewegen sich Kurs, Änderung und Prozent mit jedem Tick, nicht erst mit der nächsten Kursmeldung
      price = live.close;
      ch = price - base;
      chp = (ch / base) * 100;
    } else if (q.lp != null) {
      price = q.lp; ch = q.ch; chp = q.chp;
    } else if (bars.length) {
      const b = bars.at(-1), prev = bars.at(-2)?.close ?? b.open;
      price = b.close; ch = price - prev; chp = prev ? (ch / prev) * 100 : 0;
    }
    const pe = $h('.sh-price');
    if (price == null) { pe.textContent = ''; return; }
    const d = Math.max(view.precision ?? 2, 0) || priceDigits(price);
    const cls = ch == null ? '' : ch >= 0 ? 'up' : 'down';
    const sign = (v) => (v > 0 ? '+' : '');
    const html = `<b>${esc(fmtNum(price, d))}</b>` + (ch == null ? '' : ` <span class="${cls}">${sign(ch)}${esc(fmtNum(ch, d))} (${sign(chp)}${esc(fmtNum(chp ?? 0, 2))}%)</span>`);
    if (pe.innerHTML !== html) pe.innerHTML = html;
  }

  // ---- Blatt „Handelszeiten und Daten“
  const sheet = document.createElement('section');
  sheet.className = 'm-qsheet m-msheet';
  sheet.hidden = true;
  sheet.innerHTML = `<div class="ms-top"><b class="ms-title"></b><button type="button" class="m-qx" data-m="close" title="${esc(t('Schließen'))}">✕</button></div>
    <div class="m-qscroll ms-body"><div class="ms-part"></div><div class="ms-part"></div><div class="ms-part"></div></div>`;
  document.body.append(sheet);
  // drei Teile, jeder wird nur bei Änderung neu geschrieben: der Countdown oben ändert sich jede Sekunde,
  // die Knöpfe der Handelszeit darunter sollen dabei nicht ersetzt werden (sonst gehen Antipper verloren)
  const partEls = [...sheet.querySelectorAll('.ms-part')];
  const partHtml = ['', '', ''];
  const setPart = (i, html) => {
    if (partHtml[i] === html) return;
    partHtml[i] = html;
    partEls[i].innerHTML = html;
  };
  grip(sheet, () => close());
  let timer = 0, info = null, infoFor = null;

  async function renderSheet() {
    if (sheet.hidden) return;
    const s = sym(), q = quote();
    if (infoFor !== s) {
      infoFor = s;
      info = null;
      symbolInfo(s).then((i) => { if (infoFor === s) { info = i; renderSheet(); } });
    }
    sheet.querySelector('.ms-title').textContent = s.split(':').pop();
    const ph = PHASE[q.current_session];
    const tz = info?.timezone;
    const parts = [];

    // 1) Handelsphase
    const lead = {
      market: 'Alles gut – die Börse ist geöffnet.',
      pre_market: 'Die Börse ist im vorbörslichen Handel.',
      post_market: 'Die Börse ist im nachbörslichen Handel.',
      out_of_session: 'Die Börse ist gerade geschlossen.',
      holiday: 'Heute ist Feiertag – die Börse bleibt geschlossen.',
      night: 'Die Aktie wird gerade im Nachthandel gehandelt.',
    }[q.current_session];
    const next = nextChangeText(q.current_session, info);
    let bar = '', note = '';
    if (info?.times && tz) {
      const { day, min } = exchangeClock(tz);
      note = q._closedAt ? lastPriceText(q._closedAt) : shortDayText(info);
      // Handelspause, die nicht im Plan steht: dann keine Leiste zeigen, die das Gegenteil behauptet
      const wrong = !!q._closedAt || planIsWrong(info, q.current_session);
      if (wrong) note ||= t('Heute gelten andere Handelszeiten als sonst.');
      let segs = daySegments(info, day);
      // Wochenende oder Feiertag: der übliche Tag, blass
      const closed = q.current_session === 'holiday' || !segs.some((x) => x.kind === 'open');
      if (closed) segs = daySegments({ times: info.times }, WEEKDAY);
      const dayName = new Date().toLocaleDateString(locale, { timeZone: tz, weekday: 'short' }).replace('.', '').toUpperCase();
      const reg = segs.filter((x) => x.kind === 'open');
      // Beschriftung: Beginn/Ende des regulären Handels (nicht bei rund um die Uhr)
      const marks = reg.reduce((n, x) => n + x.b - x.a, 0) < 1440
        ? [Math.min(...reg.map((x) => x.a).filter((m) => m > 0)), Math.max(...reg.map((x) => x.b).filter((m) => m < 1440))].filter(Number.isFinite) : [];
      if (!wrong) bar = `<div class="ms-day"><span class="ms-dname">${esc(dayName)}</span><div class="ms-track${closed ? ' weekend' : ''}">` +
        segs.map((x) => `<i class="ms-seg ${x.kind}" style="left:${(x.a / 1440) * 100}%;width:${((x.b - x.a) / 1440) * 100}%" title="${esc(t(SEG_LABEL[x.kind]))} ${hhmm(x.a)}–${hhmm(x.b)}"></i>`).join('') +
        `<i class="ms-now" style="left:${(min / 1440) * 100}%"></i>` +
        marks.map((m) => `<span class="ms-mark" style="left:${(m / 1440) * 100}%">${hhmm(m)}</span>`).join('') +
        `</div></div>` +
        `<div class="ms-legend">${[...new Set(segs.map((x) => x.kind))].map((k) => `<span><i class="ms-seg ${k}"></i>${esc(t(SEG_LABEL[k]))}</span>`).join('')}</div>`;
      if (!reg.length) bar = bar.replace('ms-day', 'ms-day noreg');
      bar += `<p class="ms-tz">${esc(t('Zeitzone der Börse: {z}', { z: tzText(tz) }))}</p>`;
    }
    setPart(0, `<section class="ms-sec"><h3 class="${ph?.cls || 'closed'}"><span class="ms-ic">${ph ? ph.icon : ICON.dot}</span>${esc(t(ph?.label || 'Handelsphase unbekannt'))}</h3>` +
      `<p>${esc(t(lead || 'Für dieses Symbol liegt noch keine Handelsphase vor.'))}${next ? `<br><b>${esc(next)}</b>` : ''}</p>${note ? `<p class="ms-note">${esc(note)}</p>` : ''}${bar}</section>`);

    // 1b) Handelszeit im Chart wählen (gilt für alle Symbole; nicht vorhandene sind ausgegraut)
    setPart(1, session ? sessionHtml() : '');

    // 2) Börse
    const ex = s.includes(':') ? s.split(':')[0] : q.exchange || '';
    const feed = feedOf(s, q), short = s.split(':').pop();
    if (ex) {
      parts.push(`<section class="ms-sec"><h3 class="exch"><span class="ms-ic">${ICON.exchange}</span>${esc(ex)}</h3>` +
        `<p>${esc(t('{s} wird an der Börse {e} gehandelt.', { s: short, e: ex }))}${q.currency_code ? ' ' + esc(t('Währung: {c}.', { c: q.currency_code })) : ''}</p></section>`);
    }

    // 3) Daten
    const dl = delayedMin(q);
    let dTitle, dText, dKind;
    if (dl) {
      dKind = 'delayed';
      dTitle = t('Verzögerte Daten');
      dText = t('Die Kurse für {s} kommen um {n} Minuten verzögert.', { s: short, n: dl });
    } else if (feed) {
      dKind = 'other';
      dTitle = t('{e} von {f}', { e: ex, f: feed });
      dText = t('Die Echtzeitdaten für {s} werden von der Börse {f} bereitgestellt. Es sind Echtzeitdaten, sie können aber leicht von den Daten der {e} abweichen.', { s: short, f: feed, e: ex });
    } else {
      dKind = 'live';
      dTitle = t('Echtzeitdaten');
      dText = t('Die Kurse für {s} kommen in Echtzeit.', { s: short });
    }
    parts.push(`<section class="ms-sec"><h3 class="${dKind}"><span class="ms-ic">${ICON[dKind]}</span>${esc(dTitle)}</h3><p>${esc(dText)}</p></section>`);

    setPart(2, parts.join(''));
  }

  /** Abschnitt „Handelszeit im Chart“: Knöpfe je Handelszeit, mit Uhrzeiten der Börse. */
  function sessionHtml() {
    const avail = info?.sessions; // noch unbekannt: alle anbieten
    const has = (id) => !avail || avail.includes(id);
    // die gewünschte, wenn das Symbol sie hat (sonst lädt der Chart die normale) – sofort nach dem Antippen
    const want = session.wanted();
    const cur = avail ? (has(want) ? want : 'regular') : session.active() || want;
    const btns = session.options.map((o) => {
      const ok = has(o.id);
      const hint = !ok ? t('nicht verfügbar') : o.id === '24h' ? t('durchgehend') : fmtRange(info?.times?.[o.id]);
      return `<button type="button" class="ms-sopt${o.id === cur ? ' active' : ''}" data-sess="${o.id}"${ok ? '' : ' disabled'}>` +
        `<span>${esc(o.label)}</span><small>${esc(hint)}</small></button>`;
    }).join('');
    const one = avail && avail.length <= 1 ? `<p class="ms-snote">${esc(t('Dieses Symbol hat nur eine Handelszeit'))}</p>` : '';
    return `<section class="ms-sec"><h3 class="ms-shead"><span class="ms-ic">${ICON.clock}</span>${esc(t('Handelszeit im Chart'))}</h3>` +
      `<div class="ms-sopts">${btns}</div>${one}</section>`;
  }

  function open() {
    sheet.hidden = false;
    sheet.classList.remove('m-full');
    renderSheet();
    clearInterval(timer);
    timer = setInterval(renderSheet, 1000); // Countdown und Uhrzeit
  }
  function close() {
    sheet.hidden = true;
    clearInterval(timer);
  }
  $h('.sh-pill').addEventListener('click', (e) => {
    e.stopPropagation();
    if (sheet.hidden) open();
    else close();
  });
  sheet.addEventListener('click', (e) => {
    if (e.target.closest('[data-m="close"]')) return close();
    const b = e.target.closest('[data-sess]');
    if (b && !b.disabled && session) {
      session.set(b.dataset.sess);
      renderSheet();
    }
  });

  // ---- Aktualisieren: neue Kurse/Symbolwechsel (renderFoot der Watchlist), Kerzen, Fadenkreuz
  const origFoot = wl.renderFoot.bind(wl);
  wl.renderFoot = () => {
    origFoot();
    renderHead();
    if (!sheet.hidden) renderSheet();
  };
  for (const ev of ['crosshair', 'data', 'tick', 'barAdded', 'symbolSettings']) view.on(ev, renderHead);
  mq.addEventListener('change', () => { renderHead(); if (!mq.matches) close(); });
  renderHead();
}
