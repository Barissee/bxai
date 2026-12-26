// Mitteilungen bei roten Terminen (hohe Wichtigkeit) im Wirtschaftskalender und für Kursalarme (alerts.js).
// Server: push.js (verschickt), Service Worker: sw.js (zeigt an). Einstellungen gelten je Gerät; Kalender und
// Kursalarme lassen sich getrennt ein- und ausschalten (ein Gerät, eine Anmeldung beim Push-Dienst).
// iPhone/iPad: erst ab iOS 16.4 und nur in der App vom Home-Bildschirm (in Safari selbst gibt es kein Web Push).
import { escapeHtml } from './util.js';
import { t, lang } from './i18n.js';

const HDR = { 'Content-Type': 'application/json', 'X-FV': '1' };
const PRESETS = [60, 30, 15, 5, 0]; // Minuten vorher, 0 = zum Termin; eigene Zeiten kommen dazu
const MAX_LEAD = 48 * 60; // so weit vorher höchstens (wie push.js)
const MAX_LEADS = 8;
const BELL = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9a6 6 0 0112 0c0 6 2.5 7.5 2.5 7.5h-17S6 15 6 9z"/><path d="M10 20a2.2 2.2 0 004 0"/></svg>';
const SHARE = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="vertical-align:-2px"><path d="M12 15V3M8 7l4-4 4 4"/><path d="M6 11H5v10h14V11h-1"/></svg>';

export const bellIcon = BELL;
/** „15 Min. vorher“, „2 Std. vorher“, „1 Std. 30 Min. vorher“, „Zum Termin“ */
function leadLabel(m) {
  if (!m) return t('Zum Termin');
  const h = Math.floor(m / 60), r = m % 60;
  if (!h) return t('{m} Min. vorher', { m: r });
  return r ? t('{h} Std. {m} Min. vorher', { h, m: r }) : t('{h} Std. vorher', { h });
}
const isIos = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const standalone = () => navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Berlin';

async function post(path, body) {
  const r = await fetch(path, { method: 'POST', headers: HDR, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || r.statusText);
  return j;
}
const keyBytes = (b64) => Uint8Array.from(atob(b64.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (b64.length % 4)) % 4)), (c) => c.charCodeAt(0));
const sameKey = (buf, bytes) => {
  if (!buf) return true; // Browser verrät den Schlüssel nicht: annehmen, dass er passt
  const a = new Uint8Array(buf);
  return a.length === bytes.length && a.every((x, i) => x === bytes[i]);
};
/** Service Worker bereit (wird beim Laden der Seite angemeldet, sw-register.js); nach 8 s aufgeben. */
const swReady = () => Promise.race([
  navigator.serviceWorker.ready,
  new Promise((_, rej) => setTimeout(() => rej(new Error(t('Service Worker nicht bereit, bitte die Seite neu laden.'))), 8000)),
]);

/** Sind Mitteilungen auf diesem Gerät eingeschaltet? (für die Glocke im Kalender) */
export async function pushIsOn() {
  if (!supported() || Notification.permission !== 'granted') return false;
  try {
    const sub = await (await swReady()).pushManager.getSubscription();
    return !!sub && (await post('/api/push/state', { endpoint: sub.endpoint })).on;
  } catch {
    return false;
  }
}

/**
 * Beim Start: Gerät dieser Anmeldung zuordnen. Nach dem Abmelden pausieren die Mitteilungen auf dem Server; meldet sich
 * dasselbe Konto hier wieder an, laufen sie damit ohne neues Einschalten weiter.
 */
export async function claimPush() {
  if (!supported() || Notification.permission !== 'granted') return;
  const sub = await (await swReady()).pushManager.getSubscription();
  if (sub) await post('/api/push/state', { endpoint: sub.endpoint });
}

// ---------------------------------------------------------------- Kursalarme (alerts.js)

/** Zustand dieses Geräts für Kursalarme: { supported, ios, standalone, permission, on }. */
export async function alertPushState() {
  const base = { supported: supported(), ios: isIos(), standalone: standalone(), permission: supported() ? Notification.permission : 'default', on: false };
  if (!base.supported || base.permission !== 'granted') return base;
  const sub = await (await swReady()).pushManager.getSubscription();
  if (!sub) return base;
  return { ...base, on: !!(await post('/api/push/state', { endpoint: sub.endpoint })).alerts };
}

/** Kursalarme auf diesem Gerät ein- oder ausschalten (Kalender-Einstellungen bleiben, wie sie sind). */
export async function setAlertPush(on) {
  if (!supported()) throw new Error(t('Dieser Browser kann keine Mitteilungen empfangen.'));
  if (on) {
    const perm = await Notification.requestPermission(); // direkt im Tipp (iOS fragt nur nach einer Berührung)
    if (perm !== 'granted') throw new Error(t('Ohne Erlaubnis keine Mitteilungen.'));
    const reg = await swReady();
    const key = keyBytes((await (await fetch('/api/push/key')).json()).key);
    let sub = await reg.pushManager.getSubscription();
    if (sub && !sameKey(sub.options?.applicationServerKey, key)) {
      await sub.unsubscribe();
      sub = null;
    }
    sub ||= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
    await post('/api/push/subscribe', { subscription: sub.toJSON(), kind: 'alerts', tz: zone(), lang });
    return;
  }
  const sub = await (await swReady()).pushManager.getSubscription();
  if (!sub) return;
  const r = await post('/api/push/unsubscribe', { endpoint: sub.endpoint, kind: 'alerts' });
  if (!r.keep) await sub.unsubscribe().catch(() => {}); // Kalender noch an: Gerät bleibt angemeldet
}

export async function testAlertPush() {
  const sub = await (await swReady()).pushManager.getSubscription();
  if (!sub) throw new Error(t('Mitteilungen sind auf diesem Gerät nicht eingeschaltet.'));
  const r = await post('/api/push/test', { endpoint: sub.endpoint, kind: 'alerts' });
  if (!r.ok) throw new Error(r.error);
}

/**
 * Tipp auf eine Mitteilung (sw.js): Kalender öffnen. Neues Fenster kommt mit #kalender, ein offenes bekommt eine Nachricht.
 */
export function onOpenCalendar(fn) {
  if (location.hash === '#kalender') {
    history.replaceState(null, '', location.pathname + location.search);
    setTimeout(fn, 0);
  }
  navigator.serviceWorker?.addEventListener('message', (e) => { if (e.data?.type === 'bx:open-calendar') fn(); });
}

/**
 * Einstellungen in el zeichnen.
 * opts: { currencies: ['USD', …], flag: (cur) => html, defaultCur: () => [] (leer = alle), onChange: (on) => void }
 */
export function renderPushPanel(el, opts) {
  const st = { sub: null, on: false, lead: [15], cur: opts.defaultCur(), key: null, busy: false, dirty: false, msg: '', err: false, ready: false, draft: '', unit: 60 };
  let alive = true;
  const chip = (attr, val, label, active, extra = '') => `<button type="button" ${attr}="${val}" class="${active ? 'active' : ''}">${extra}${escapeHtml(label)}</button>`;

  function view() {
    if (!alive) return;
    const head = `<h4>${BELL}${escapeHtml(t('Mitteilungen bei roten Terminen'))}</h4>`;
    if (!supported()) {
      el.innerHTML = head + (isIos() && !standalone()
        ? `<p>${escapeHtml(t('Auf dem iPhone gehen Mitteilungen nur in der App vom Home-Bildschirm (ab iOS 16.4):'))}</p>
          <ol><li>${t('In Safari unten auf {i} <b>Teilen</b> tippen', { i: SHARE })}</li><li>${t('<b>Zum Home-Bildschirm</b> wählen')}</li>
          <li>${escapeHtml(t('bxai.one vom Home-Bildschirm öffnen, anmelden und hier einschalten'))}</li></ol>`
        : `<p>${escapeHtml(t('Dieser Browser kann keine Mitteilungen empfangen.'))}</p>`);
      return;
    }
    if (Notification.permission === 'denied') {
      el.innerHTML = head + `<p>${escapeHtml(isIos()
        ? t('Mitteilungen sind für bxai.one blockiert. Erlaube sie unter Einstellungen → Mitteilungen → bxai.one.')
        : t('Mitteilungen sind für bxai.one im Browser blockiert. Erlaube sie in den Website-Einstellungen.'))}</p>`;
      return;
    }
    const state = !st.ready ? t('Lade …') : st.on ? t('Eingeschaltet auf diesem Gerät') : t('Aus');
    el.innerHTML = head
      + `<p>${escapeHtml(t('Eine Mitteilung vor jedem roten Termin (hohe Wichtigkeit) im Wirtschaftskalender, auch wenn die App geschlossen ist.'))}</p>`
      + `<div class="pn-row"><button type="button" class="pn-main${st.on ? ' off' : ''}" data-pn="toggle"${st.busy || !st.ready ? ' disabled' : ''}>${escapeHtml(st.on ? t('Ausschalten') : t('Einschalten'))}</button>`
      + `<span class="pn-state${st.on ? ' on' : ''}">${escapeHtml(state)}</span>`
      + (st.on ? `<button type="button" class="pn-test" data-pn="test"${st.busy ? ' disabled' : ''}>${escapeHtml(t('Test senden'))}</button>` : '') + '</div>'
      + `<div class="pn-row"><span class="pn-lbl">${escapeHtml(t('Wann'))}</span><div class="chips">${PRESETS.map((m) => chip('data-lead', m, leadLabel(m), st.lead.includes(m))).join('')}`
      // eigene Zeiten: immer gewählt, Tippen entfernt sie
      + `${st.lead.filter((m) => !PRESETS.includes(m)).sort((a, b) => b - a).map((m) => `<button type="button" data-lead="${m}" class="active custom" title="${escapeHtml(t('Entfernen'))}">${escapeHtml(leadLabel(m))}<span aria-hidden="true">✕</span></button>`).join('')}</div></div>`
      + `<div class="pn-row"><span class="pn-lbl">${escapeHtml(t('Eigene Zeit'))}</span><div class="pn-add">`
      + `<input class="pn-num" type="text" inputmode="decimal" maxlength="5" placeholder="${escapeHtml(t('z. B. 2'))}" value="${escapeHtml(st.draft)}" aria-label="${escapeHtml(t('Eigene Zeit'))}">`
      + `<select class="pn-unit" aria-label="${escapeHtml(t('Einheit'))}">${[[1, 'Minuten'], [60, 'Stunden']].map(([v, l]) => `<option value="${v}"${v === st.unit ? ' selected' : ''}>${escapeHtml(t(l))}</option>`).join('')}</select>`
      + `<span class="pn-before">${escapeHtml(t('vorher'))}</span><button type="button" data-pn="add">${escapeHtml(t('Hinzufügen'))}</button></div></div>`
      + `<div class="pn-row"><span class="pn-lbl">${escapeHtml(t('Währungen'))}</span><div class="chips">${chip('data-pcur', '', t('Alle'), !st.cur.length)}`
      + `${opts.currencies.map((c) => chip('data-pcur', c, c, st.cur.includes(c), opts.flag(c))).join('')}</div></div>`
      + (st.msg ? `<p class="pn-msg${st.err ? ' err' : ''}">${escapeHtml(st.msg)}</p>` : '');
  }

  const note = (msg, err = false) => { st.msg = msg; st.err = err; };
  // Auswahl bleibt wie getippt (keine Antwort des Servers überschreibt sie, sonst gingen schnelle Tipps verloren)
  async function saveSettings() {
    await post('/api/push/subscribe', { subscription: st.sub.toJSON(), lead: st.lead, cur: st.cur, tz: zone(), lang });
    st.on = true;
  }
  /** Eingeschaltet: Änderungen speichern; was während des Speicherns dazukommt, gleich hinterher. */
  async function saveLoop() {
    while (st.dirty) {
      st.dirty = false;
      await saveSettings();
    }
  }
  function changed() {
    st.dirty = true;
    if (st.on && !st.busy) run(saveLoop);
    else view();
  }
  function addCustom() {
    const n = Number(String(st.draft).trim().replace(',', '.'));
    const m = Math.round(n * st.unit);
    if (!String(st.draft).trim() || !Number.isFinite(n) || m < 1 || m > MAX_LEAD) {
      note(t('Bitte eine Zeit zwischen 1 Minute und 48 Stunden eingeben.'), true);
      return view();
    }
    if (!st.lead.includes(m)) {
      if (st.lead.length >= MAX_LEADS) {
        note(t('Höchstens {n} Zeitpunkte.', { n: MAX_LEADS }), true);
        return view();
      }
      st.lead = [...st.lead, m];
    }
    st.draft = '';
    note('');
    changed();
  }

  async function enable() {
    // Erlaubnis zuerst und direkt im Tipp (iOS fragt nur nach einer Berührung)
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') return note(t('Ohne Erlaubnis keine Mitteilungen.'), true);
    const reg = await swReady();
    if (!st.key) st.key = (await (await fetch('/api/push/key')).json()).key;
    const bytes = keyBytes(st.key);
    let sub = await reg.pushManager.getSubscription();
    if (sub && !sameKey(sub.options?.applicationServerKey, bytes)) {
      await sub.unsubscribe(); // mit altem Server-Schlüssel angemeldet
      sub = null;
    }
    st.sub = sub || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes });
    await saveSettings();
    note(t('Eingeschaltet. Tippe auf „Test senden“, um es auszuprobieren.'));
  }
  async function disable() {
    const sub = st.sub;
    const r = await post('/api/push/unsubscribe', { endpoint: sub.endpoint, kind: 'cal' });
    if (!r.keep) await sub.unsubscribe().catch(() => {}); // Kursalarme noch an: Gerät bleibt angemeldet
    Object.assign(st, { sub: null, on: false });
    note(t('Ausgeschaltet.'));
  }
  async function run(fn) {
    if (st.busy) return;
    st.busy = true;
    note('');
    view();
    try {
      await fn();
    } catch (e) {
      note(t('Fehler: {e}', { e: t(e.message) }), true);
    }
    st.busy = false;
    view();
    opts.onChange?.(st.on);
  }

  el.addEventListener('input', (e) => { if (e.target.matches('.pn-num')) st.draft = e.target.value; });
  el.addEventListener('change', (e) => { if (e.target.matches('.pn-unit')) st.unit = Number(e.target.value) === 1 ? 1 : 60; });
  el.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.matches('.pn-num')) {
      e.preventDefault();
      addCustom();
    }
  });
  el.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b || b.disabled) return;
    if (b.dataset.pn === 'toggle') return run(st.on ? disable : enable);
    if (b.dataset.pn === 'add') return addCustom();
    if (b.dataset.pn === 'test') {
      return run(async () => {
        const r = await post('/api/push/test', { endpoint: st.sub.endpoint });
        if (!r.ok) throw new Error(r.error);
        note(t('Testnachricht verschickt, sie sollte gleich erscheinen.'));
      });
    }
    if (b.dataset.lead != null) {
      const m = Number(b.dataset.lead);
      const lead = st.lead.includes(m) ? st.lead.filter((x) => x !== m) : [...st.lead, m];
      if (!lead.length) {
        note(t('Mindestens ein Zeitpunkt muss gewählt bleiben.'), true);
        return view();
      }
      if (lead.length > MAX_LEADS) {
        note(t('Höchstens {n} Zeitpunkte.', { n: MAX_LEADS }), true);
        return view();
      }
      st.lead = lead;
      note('');
    } else if (b.dataset.pcur != null) {
      const c = b.dataset.pcur;
      if (!c) st.cur = [];
      else {
        const cur = st.cur.includes(c) ? st.cur.filter((x) => x !== c) : [...st.cur, c];
        st.cur = cur.length === opts.currencies.length ? [] : cur;
      }
    } else return;
    changed(); // eingeschaltet: Änderung gleich am Server speichern
  });

  (async () => {
    if (!supported() || Notification.permission === 'denied') return view();
    view();
    try {
      st.key = (await (await fetch('/api/push/key')).json()).key;
      st.sub = await (await swReady()).pushManager.getSubscription();
      if (st.sub && Notification.permission === 'granted') {
        const s = await post('/api/push/state', { endpoint: st.sub.endpoint });
        if (s.on) Object.assign(st, { on: true, lead: s.lead, cur: s.cur });
      }
    } catch (e) {
      note(t('Fehler: {e}', { e: t(e.message) }), true);
    }
    st.ready = true;
    view();
    opts.onChange?.(st.on);
  })();
  return () => { alive = false; };
}
