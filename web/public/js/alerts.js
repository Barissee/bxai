// Kursalarme in der App: anlegen (Glocke oben, an gezeichneten Linien, an Elliott-Zielen), Liste, gestrichelte
// Linien im Chart, Meldung beim Auslösen. Geprüft werden die Alarme auf dem Server (alerts.js) – rund um die Uhr,
// auch wenn die App geschlossen ist; aufs Handy kommen sie per Push (pushnotify.js).
// Gespeichert im Konto (store-Schlüssel „alerts“), so sind sie auf allen Geräten gleich. Jeder Alarm löst einmal aus;
// „Wieder aktivieren“ legt ihn mit neuer Kennung neu an (der Server merkt sich ausgelöste Kennungen).
import { store, escapeHtml, fmtNum, priceDigits } from './util.js';
import { t, locale } from './i18n.js';
import { notify } from './boot.js';
import { alertPushState, setAlertPush, testAlertPush } from './pushnotify.js';

const MAX = 100; // wie im Server
const COLOR = '#ff9800';
const LINE_TYPES = new Set(['trend', 'ray', 'extended', 'arrow']);
const FLAT_TYPES = new Set(['hline', 'hray']);
export const BELL = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9a6 6 0 0112 0c0 6 2.5 7.5 2.5 7.5h-17S6 15 6 9z"/><path d="M10 20a2.2 2.2 0 004 0"/></svg>';

let ctx = null; // { view, symbol(), open(symbol), button }
const quotes = new Map(); // Symbol -> letzter Kurs (Watchlist-Abo)
let knownFired = new Set();
let priceLines = [], lineSeries = null;
let panel = null; // offene Liste: { el, render }

// ---------------------------------------------------------------- Daten
const all = () => {
  const v = store.get('alerts', []);
  return Array.isArray(v) ? v.filter((a) => a && typeof a === 'object' && typeof a.id === 'string') : [];
};
const newId = () => 'a' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const tick = (s) => String(s || '').split(':').pop();
const digitsOf = (a) => (Number.isInteger(a.digits) ? a.digits : priceDigits(a.level ?? a.firedPrice ?? 1));
const active = (a) => !a.fired && !a.off;

function save(list, msg) {
  // die neuesten behalten: ausgelöste zuerst weglassen, dann die ältesten
  let out = list;
  if (out.length > MAX) {
    const fired = out.filter((a) => a.fired).sort((a, b) => a.fired - b.fired);
    const drop = new Set(fired.slice(0, out.length - MAX).map((a) => a.id));
    out = out.filter((a) => !drop.has(a.id)).slice(-MAX);
  }
  store.set('alerts', out);
  refresh();
  if (msg) notify(msg, 5000);
}

/** Aktueller Kurs eines Symbols (Watchlist-Kurs, sonst letzte Kerze im Chart). */
function priceOf(symbol) {
  const q = quotes.get(symbol);
  if (Number.isFinite(q)) return q;
  if (ctx && symbol === ctx.symbol()) return ctx.view.bars.at(-1)?.close ?? null;
  return null;
}

/** Lage einer schrägen Linie an der letzten Kerze, wie im Chart. */
function lineNow(pts) {
  const v = ctx.view;
  const l0 = v.timeToLogical(pts[0].t), l1 = v.timeToLogical(pts[1].t);
  if (l0 == null || l1 == null || Math.abs(l1 - l0) < 1e-9) return null;
  return pts[0].p + ((pts[1].p - pts[0].p) * (v.bars.length - 1 - l0)) / (l1 - l0);
}

/** Kurzer Text: „Kurs steigt über 150,00“ … */
export function describe(a) {
  const p = (v) => fmtNum(v, digitsOf(a));
  if (a.kind === 'pct') {
    const n = fmtNum(a.pct, a.pct % 1 ? 1 : 0);
    return a.dir > 0 ? t('Tagesbewegung ≥ +{n} %', { n }) : a.dir < 0 ? t('Tagesbewegung ≤ −{n} %', { n }) : t('Tagesbewegung ± {n} %', { n });
  }
  if (a.kind === 'line') return (a.dir > 0 ? t('Kurs steigt über die Linie') : t('Kurs fällt unter die Linie')) + ` (${a.line?.tf || ''})`;
  if (a.kind === 'elliott') {
    const what = a.sub === 'invalid' ? t('Elliott ungültig') : t('Elliott-Ziel');
    return `${what}${a.note ? ' ' + a.note : ''} · ${a.dir > 0 ? '↑' : '↓'} ${p(a.level)}`;
  }
  return a.dir > 0 ? t('Kurs steigt über {p}', { p: p(a.level) }) : t('Kurs fällt unter {p}', { p: p(a.level) });
}

function add(a, msg) {
  const list = all();
  const item = { id: newId(), created: Date.now(), ...a };
  list.push(item);
  save(list, msg ?? t('Alarm gesetzt: {s} – {d}', { s: tick(item.symbol), d: describe(item) }));
  suggestPush();
  return item;
}

function remove(id, msg) {
  save(all().filter((a) => a.id !== id), msg);
}

/** Ausgelösten Alarm wieder scharf machen: neu anlegen (neue Kennung), Richtung am aktuellen Kurs neu bestimmen. */
function rearm(id) {
  const list = all();
  const i = list.findIndex((a) => a.id === id);
  if (i < 0) return;
  const { fired, firedPrice, ...rest } = list[i];
  const price = priceOf(rest.symbol);
  // Richtung neu: am aktuellen Kurs; ohne Kurs umdrehen (er hat die Marke ja gerade gekreuzt)
  if (rest.kind === 'price' || rest.kind === 'elliott') rest.dir = Number.isFinite(price) ? (rest.level > price ? 1 : -1) : -rest.dir;
  else if (rest.kind === 'line') {
    const now = rest.symbol === ctx.symbol() && rest.line?.tf === ctx.view.tf ? lineNow(rest.line.pts) : null;
    rest.dir = Number.isFinite(now) && Number.isFinite(price) ? (now > price ? 1 : -1) : -rest.dir;
  }
  list[i] = { ...rest, id: newId(), created: Date.now() };
  save(list, t('Alarm wieder aktiv: {s} – {d}', { s: tick(rest.symbol), d: describe(list[i]) }));
}

// ---------------------------------------------------------------- Zeichnungen und Elliott

/** Kann an dieser Zeichnung ein Alarm hängen? */
export const drawingAlertable = (d) => !!d && (LINE_TYPES.has(d.type) || FLAT_TYPES.has(d.type)) && Array.isArray(d.points) && d.points.length >= 1;
export const hasDrawingAlert = (d) => !!d && all().some((a) => active(a) && a.drawing === d.id && a.symbol === ctx?.symbol());

/** Glocke an der ausgewählten Linie: Alarm anlegen bzw. wieder entfernen. Liefert, ob er jetzt an ist. */
export function toggleDrawingAlert(d) {
  const symbol = ctx.symbol();
  const list = all();
  const i = list.findIndex((a) => active(a) && a.drawing === d.id && a.symbol === symbol);
  if (i >= 0) {
    list.splice(i, 1);
    save(list, t('Alarm an der Linie entfernt'));
    return false;
  }
  const spec = drawingSpec(d);
  if (!spec) return false;
  add({ symbol, ...spec, drawing: d.id, digits: ctx.view.precision });
  return true;
}

/** Alarm-Daten zu einer Zeichnung (Richtung am aktuellen Kurs); null mit Meldung, wenn es nicht geht. */
function drawingSpec(d) {
  const price = priceOf(ctx.symbol());
  if (!Number.isFinite(price)) return notify(t('Noch kein Kurs – bitte kurz warten')), null;
  if (FLAT_TYPES.has(d.type)) {
    const level = d.points[0].price;
    return { kind: 'price', level, dir: level > price ? 1 : -1, note: '' };
  }
  if (d.points.length < 2) return null;
  const pts = d.points.slice(0, 2).map((p) => ({ t: Math.round(p.time), p: p.price }));
  if (pts[0].t === pts[1].t) return notify(t('Senkrechte Linie – dafür gibt es keinen Alarm')), null;
  const now = lineNow(pts);
  if (!Number.isFinite(now)) return notify(t('Linie lässt sich nicht berechnen')), null;
  return { kind: 'line', line: { pts, tf: ctx.view.tf, session: ctx.view.session || 'regular', type: d.type }, dir: now > price ? 1 : -1 };
}

/** Linie verschoben: Alarm folgt. Linie gelöscht: ihr Alarm wird entfernt (sonst wäre er im Chart unsichtbar). */
export function syncDrawings(symbol, items) {
  if (!ctx || !Array.isArray(items) || !symbol) return;
  let list = all();
  let changed = false;
  const gone = new Set();
  for (const a of list) {
    if (!active(a) || a.symbol !== symbol || a.drawing == null) continue;
    const d = items.find((x) => x.id === a.drawing);
    if (!d) {
      gone.add(a.id);
      continue;
    }
    if (!drawingAlertable(d)) continue;
    if (a.kind === 'price' && FLAT_TYPES.has(d.type) && d.points[0].price !== a.level) {
      a.level = d.points[0].price;
      const price = priceOf(symbol);
      if (Number.isFinite(price)) a.dir = a.level > price ? 1 : -1;
      changed = true;
    } else if (a.kind === 'line' && LINE_TYPES.has(d.type) && d.points.length >= 2) {
      const pts = d.points.slice(0, 2).map((p) => ({ t: Math.round(p.time), p: p.price }));
      if (JSON.stringify(pts) === JSON.stringify(a.line?.pts)) continue;
      if (pts[0].t === pts[1].t) continue;
      // so, wie die Linie jetzt im Chart liegt (Zeiteinheit des Charts, Lücken über Nacht/Wochenende wie dort)
      a.line = { ...a.line, pts, tf: ctx.view.tf, session: ctx.view.session || 'regular' };
      const now = lineNow(pts), price = priceOf(symbol);
      if (Number.isFinite(now) && Number.isFinite(price)) a.dir = now > price ? 1 : -1;
      changed = true;
    }
  }
  if (gone.size) list = list.filter((a) => !gone.has(a.id));
  if (changed || gone.size) save(list, gone.size ? t('Alarm der gelöschten Linie entfernt') : undefined);
}

/** Gibt es schon einen aktiven Alarm an diesem Preis (Elliott-Tabelle)? */
export const hasLevelAlert = (symbol, level) => all().some((a) => active(a) && a.symbol === symbol && (a.kind === 'elliott' || a.kind === 'price') && Math.abs(a.level - level) <= Math.abs(level) * 1e-9);

/** Glocke in der Elliott-Tabelle: Alarm für Ziel oder Ungültigkeitsgrenze an/aus. */
export function toggleLevelAlert({ symbol, level, sub = 'target', note = '' }) {
  const list = all();
  const i = list.findIndex((a) => active(a) && a.symbol === symbol && (a.kind === 'elliott' || a.kind === 'price') && Math.abs(a.level - level) <= Math.abs(level) * 1e-9);
  if (i >= 0) {
    list.splice(i, 1);
    save(list, t('Alarm entfernt'));
    return false;
  }
  const price = priceOf(symbol);
  if (!Number.isFinite(price)) return notify(t('Noch kein Kurs – bitte kurz warten')), false;
  add({ symbol, kind: 'elliott', sub, level, dir: level > price ? 1 : -1, note: String(note).slice(0, 120), digits: ctx.view.precision });
  return true;
}

// ---------------------------------------------------------------- Chart

function drawPriceLines() {
  for (const l of priceLines) {
    try { lineSeries.removePriceLine(l); } catch { /* Serie neu */ }
  }
  priceLines = [];
  lineSeries = ctx.view.series;
  if (!lineSeries) return;
  const sym = ctx.symbol();
  for (const a of all()) {
    if (!active(a) || a.symbol !== sym || !(a.kind === 'price' || a.kind === 'elliott') || !Number.isFinite(a.level)) continue;
    if (a.drawing != null) continue; // die gezeichnete Linie ist schon zu sehen
    priceLines.push(lineSeries.createPriceLine({ price: a.level, color: COLOR, lineWidth: 1, lineStyle: 2, axisLabelVisible: true, title: '🔔' }));
  }
}

function badge() {
  if (!ctx?.button) return;
  const seen = store.get('alerts.seen', 0);
  const list = all();
  const n = list.filter((a) => a.fired && a.fired > seen).length;
  const on = list.some(active);
  ctx.button.classList.toggle('on', on);
  let b = ctx.button.querySelector('.al-badge');
  if (!n) return b?.remove();
  if (!b) {
    b = document.createElement('span');
    b.className = 'al-badge';
    ctx.button.append(b);
  }
  b.textContent = n > 9 ? '9+' : String(n);
}

function refresh() {
  if (!ctx) return;
  drawPriceLines();
  badge();
  panel?.render();
  ctx.onChange?.();
}

/** Neu ausgelöste Alarme (vom Server, über den Live-Kanal) kurz anzeigen. */
function checkFired() {
  const list = all();
  const fresh = list.filter((a) => a.fired && !knownFired.has(a.id));
  knownFired = new Set(list.filter((a) => a.fired).map((a) => a.id));
  if (!fresh.length) return;
  const a = fresh.at(-1);
  const at = Number.isFinite(a.firedPrice) ? ' · ' + t('bei {p}', { p: fmtNum(a.firedPrice, digitsOf(a)) }) : '';
  notify(`🔔 ${tick(a.symbol)}: ${describe(a)}${at}${fresh.length > 1 ? ' ' + t('(+{n} weitere)', { n: fresh.length - 1 }) : ''}`, 12000);
}

// ---------------------------------------------------------------- Mitteilungen vorschlagen
let suggested = false;
async function suggestPush() {
  if (suggested) return;
  suggested = true;
  const st = await alertPushState().catch(() => null);
  if (st && st.supported && st.permission !== 'denied' && !st.on) {
    setTimeout(() => notify(t('Tipp: Glocke oben → „Mitteilungen einschalten“, dann meldet sich der Alarm auch bei geschlossener App.'), 9000), 5200);
  }
}

// ---------------------------------------------------------------- Dialoge

const parseNum = (s) => {
  let v = String(s ?? '').trim().replace(/\s/g, '');
  if (!v) return NaN;
  if (v.includes(',') && v.includes('.')) v = v.lastIndexOf(',') > v.lastIndexOf('.') ? v.replace(/\./g, '').replace(',', '.') : v.replace(/,/g, '');
  else v = v.replace(',', '.');
  return Number(v);
};

function dialogShell(title, cls = '') {
  const bd = document.createElement('div');
  bd.className = 'backdrop';
  bd.innerHTML = `<div class="dialog settings-dialog al-dialog ${cls}" role="dialog" aria-label="${escapeHtml(title)}">
    <div class="dialog-head"><span>${escapeHtml(title)}</span><button type="button" class="icon-btn small" data-x title="${escapeHtml(t('Schließen'))}">✕</button></div>
    <div class="al-body"></div></div>`;
  const close = () => {
    bd.remove();
    if (panel?.el === bd) panel = null;
  };
  bd.addEventListener('pointerdown', (e) => e.target === bd && close());
  bd.addEventListener('click', (e) => e.target.closest('[data-x]') && close());
  bd.addEventListener('keydown', (e) => {
    e.stopPropagation(); // Tippen gehört dem Dialog (sonst öffnet die Symbolsuche)
    if (e.key === 'Escape') close();
  });
  document.body.append(bd);
  return { bd, body: bd.querySelector('.al-body'), close };
}

/** Neuer Alarm für das Symbol im Chart: Preis oder Tagesbewegung. */
export function openNewAlert(prefill = {}) {
  const symbol = ctx.symbol();
  const price = priceOf(symbol);
  const digits = ctx.view.precision ?? priceDigits(price ?? 1);
  const { body, close } = dialogShell(t('Neuer Alarm · {s}', { s: tick(symbol) }));
  const start = Number.isFinite(prefill.level) ? prefill.level : price;
  body.innerHTML = `<form class="al-form" novalidate>
      <div class="ep-seg al-kind" role="radiogroup">
        <label><input type="radio" name="kind" value="price" checked><span>${escapeHtml(t('Preis'))}</span></label>
        <label><input type="radio" name="kind" value="pct"><span>${escapeHtml(t('Tagesbewegung'))}</span></label>
      </div>
      <div class="al-row" data-for="price">
        <label>${escapeHtml(t('Preis'))}<input name="level" inputmode="decimal" autocomplete="off" value="${Number.isFinite(start) ? escapeHtml(start.toFixed(digits)) : ''}"></label>
        <p class="al-hint" data-hint></p>
      </div>
      <div class="al-row" data-for="pct" hidden>
        <label>${escapeHtml(t('Bewegung in %'))}<input name="pct" inputmode="decimal" autocomplete="off" value="5"></label>
        <div class="ep-seg al-dir" role="radiogroup">
          <label><input type="radio" name="pdir" value="1"><span>${escapeHtml(t('steigt'))}</span></label>
          <label><input type="radio" name="pdir" value="-1"><span>${escapeHtml(t('fällt'))}</span></label>
          <label><input type="radio" name="pdir" value="0" checked><span>${escapeHtml(t('beides'))}</span></label>
        </div>
        <p class="al-hint">${escapeHtml(t('Veränderung zum Vortag, wie in der Watchlist.'))}</p>
      </div>
      <label>${escapeHtml(t('Notiz (optional)'))}<input name="note" maxlength="80" autocomplete="off" value="${escapeHtml(prefill.note || '')}"></label>
      <div class="acc-err" role="alert"></div>
      <div class="actions">
        <button type="button" class="btn" data-x>${escapeHtml(t('Abbrechen'))}</button>
        <button type="submit" class="btn primary">${escapeHtml(t('Alarm anlegen'))}</button>
      </div>
    </form>`;
  const form = body.querySelector('form');
  const err = body.querySelector('.acc-err');
  const hint = body.querySelector('[data-hint]');
  const kind = () => form.elements.kind.value;
  const showHint = () => {
    const v = parseNum(form.elements.level.value);
    const now = priceOf(symbol);
    hint.textContent = !Number.isFinite(v) || !Number.isFinite(now)
      ? (Number.isFinite(now) ? t('Aktuell {p}', { p: fmtNum(now, digits) }) : '')
      : `${t('Aktuell {p}', { p: fmtNum(now, digits) })} → ${v > now ? t('Kurs steigt über {p}', { p: fmtNum(v, digits) }) : t('Kurs fällt unter {p}', { p: fmtNum(v, digits) })}`;
  };
  form.addEventListener('input', showHint);
  form.addEventListener('change', () => {
    for (const r of form.querySelectorAll('[data-for]')) r.hidden = r.dataset.for !== kind();
  });
  showHint();
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    err.textContent = '';
    const note = form.elements.note.value.trim().slice(0, 80);
    if (kind() === 'pct') {
      const pct = parseNum(form.elements.pct.value);
      if (!(pct > 0 && pct <= 1000)) return (err.textContent = t('Bitte eine Bewegung über 0 % eingeben.'));
      add({ symbol, kind: 'pct', pct, dir: Number(form.elements.pdir.value), note, digits });
    } else {
      const level = parseNum(form.elements.level.value);
      if (!Number.isFinite(level)) return (err.textContent = t('Bitte einen Preis eingeben.'));
      const now = priceOf(symbol);
      if (!Number.isFinite(now)) return (err.textContent = t('Noch kein Kurs – bitte kurz warten'));
      if (level === now) return (err.textContent = t('Der Kurs steht schon dort – bitte einen anderen Preis wählen.'));
      add({ symbol, kind: 'price', level, dir: level > now ? 1 : -1, note, digits });
    }
    close();
  });
  setTimeout(() => form.elements.level.select?.(), 30);
}

const fmtWhen = (ms) => new Date(ms).toLocaleString(locale, { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

/** Offene Alarm-Liste schließen (Claude soll gerade etwas anderes zeigen). */
export function closeAlerts() {
  panel?.el.remove();
  panel = null;
}
/** Liste aller Alarme mit Mitteilungs-Schalter dieses Geräts. */
export function openAlerts() {
  if (panel) return;
  store.set('alerts.seen', Date.now());
  badge();
  const { bd, body } = dialogShell(t('Kursalarme'), 'al-list-dialog');
  const push = { st: null, busy: false, msg: '', err: false };
  const row = (a) => {
    const fired = !!a.fired;
    const sym = `<button type="button" class="al-sym" data-open="${escapeHtml(a.symbol)}" title="${escapeHtml(t('Im Chart öffnen'))}">${escapeHtml(tick(a.symbol))}</button>`;
    const sub = fired
      ? `<span class="al-sub">${escapeHtml(t('ausgelöst {w}', { w: fmtWhen(a.fired) }))}${Number.isFinite(a.firedPrice) ? ' · ' + escapeHtml(t('bei {p}', { p: fmtNum(a.firedPrice, digitsOf(a)) })) : ''}</span>`
      : a.note && a.kind !== 'elliott' ? `<span class="al-sub">${escapeHtml(a.note)}</span>` : '';
    return `<li class="al-item${fired ? ' fired' : ''}">${sym}<span class="al-what">${escapeHtml(describe(a))}${sub}</span>`
      + (fired ? `<button type="button" class="icon-btn small" data-rearm="${escapeHtml(a.id)}" title="${escapeHtml(t('Wieder aktivieren'))}">↻</button>` : '')
      + `<button type="button" class="icon-btn small" data-del="${escapeHtml(a.id)}" title="${escapeHtml(t('Löschen'))}">✕</button></li>`;
  };
  const pushHtml = () => {
    const st = push.st;
    if (!st) return `<div class="al-push"><span class="pn-state">${escapeHtml(t('Lade …'))}</span></div>`;
    if (!st.supported) {
      return `<div class="al-push"><span class="al-sub">${escapeHtml(st.ios && !st.standalone
        ? t('Mitteilungen gibt es auf dem iPhone nur in der App vom Home-Bildschirm (Teilen → Zum Home-Bildschirm). Alarme werden trotzdem geprüft und hier angezeigt.')
        : t('Dieser Browser kann keine Mitteilungen empfangen. Alarme werden trotzdem geprüft und hier angezeigt.'))}</span></div>`;
    }
    if (st.permission === 'denied') return `<div class="al-push"><span class="al-sub">${escapeHtml(t('Mitteilungen sind für bxai.one blockiert – in den Einstellungen des Geräts erlauben.'))}</span></div>`;
    return `<div class="al-push"><span class="pn-state${st.on ? ' on' : ''}">${escapeHtml(st.on ? t('Mitteilungen auf diesem Gerät: an') : t('Mitteilungen auf diesem Gerät: aus'))}</span>`
      + `<button type="button" class="btn small${st.on ? '' : ' primary'}" data-push="${st.on ? 'off' : 'on'}"${push.busy ? ' disabled' : ''}>${escapeHtml(st.on ? t('Ausschalten') : t('Mitteilungen einschalten'))}</button>`
      + (st.on ? `<button type="button" class="btn small" data-push="test"${push.busy ? ' disabled' : ''}>${escapeHtml(t('Test'))}</button>` : '')
      + (push.msg ? `<span class="pn-msg${push.err ? ' err' : ''}">${escapeHtml(push.msg)}</span>` : '') + '</div>';
  };
  const render = () => {
    const list = all();
    const cur = ctx.symbol();
    const act = list.filter(active).sort((a, b) => (b.symbol === cur) - (a.symbol === cur) || a.symbol.localeCompare(b.symbol) || a.created - b.created);
    const fired = list.filter((a) => a.fired).sort((a, b) => b.fired - a.fired);
    body.innerHTML = `<div class="al-top"><button type="button" class="btn primary" data-new>${BELL}<span>${escapeHtml(t('Neuer Alarm für {s}', { s: tick(cur) }))}</span></button></div>`
      + pushHtml()
      + `<div class="al-sec">${escapeHtml(t('Aktiv'))} <span class="muted">${act.length}</span></div>`
      + (act.length ? `<ul class="al-ul">${act.map(row).join('')}</ul>` : `<p class="al-empty">${escapeHtml(t('Noch keine Alarme. Tipp: Linie zeichnen und an der Leiste auf die Glocke tippen – oder in der Elliott-Tabelle auf eine Glocke.'))}</p>`)
      + (fired.length ? `<div class="al-sec">${escapeHtml(t('Ausgelöst'))} <span class="muted">${fired.length}</span><button type="button" class="btn small" data-clear>${escapeHtml(t('Alle löschen'))}</button></div><ul class="al-ul">${fired.map(row).join('')}</ul>` : '')
      + `<p class="al-foot">${escapeHtml(t('Der Server prüft die Alarme rund um die Uhr – auch wenn die App geschlossen ist. Jeder Alarm meldet sich einmal.'))}</p>`;
  };
  const runPush = async (fn) => {
    push.busy = true;
    push.msg = '';
    render();
    try {
      await fn();
    } catch (e) {
      push.msg = t('Fehler: {e}', { e: t(e.message) });
      push.err = true;
    }
    push.busy = false;
    push.st = await alertPushState().catch(() => push.st);
    render();
  };
  body.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b || b.disabled) return;
    if (b.dataset.new != null) {
      bd.remove();
      panel = null;
      return openNewAlert();
    }
    if (b.dataset.open) {
      bd.remove();
      panel = null;
      return ctx.open(b.dataset.open);
    }
    if (b.dataset.del) return remove(b.dataset.del);
    if (b.dataset.rearm) return rearm(b.dataset.rearm);
    if (b.dataset.clear != null) return save(all().filter((a) => !a.fired), t('Ausgelöste Alarme gelöscht'));
    if (b.dataset.push === 'on') return runPush(async () => { await setAlertPush(true); push.msg = t('Eingeschaltet.'); push.err = false; });
    if (b.dataset.push === 'off') return runPush(async () => { await setAlertPush(false); push.msg = ''; });
    if (b.dataset.push === 'test') return runPush(async () => { await testAlertPush(); push.msg = t('Testnachricht verschickt, sie sollte gleich erscheinen.'); push.err = false; });
  });
  panel = { el: bd, render };
  render();
  alertPushState().then((st) => { push.st = st; if (panel?.el === bd) render(); }).catch(() => {});
}

// ---------------------------------------------------------------- Start

/**
 * c: { view, symbol: () => aktuelles Symbol, open: (symbol) => im Chart öffnen, button: Glocke oben, onChange? }
 */
export function initAlerts(c) {
  ctx = c;
  knownFired = new Set(all().filter((a) => a.fired).map((a) => a.id));
  c.view.on('data', drawPriceLines);
  c.view.on('type', drawPriceLines);
  addEventListener('fv-store', (e) => {
    if (e.detail?.key === 'alerts') { refresh(); checkFired(); }
    if (e.detail?.key === 'alerts.seen') badge();
  });
  c.button?.addEventListener('click', () => openAlerts());
  refresh();
}

/** Kurse aus dem Watchlist-Abo (für die Richtung neuer Alarme). */
export function alertQuote(symbol, lp) {
  if (Number.isFinite(lp)) quotes.set(symbol, lp);
}
