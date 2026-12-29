// Seite „Zugriff erlauben“ (/oauth/authorize): Claude mit dem eigenen bxai-Konto verbinden. Der Server (connector.js) prüft
// die Anfrage, hier wird nur gezeigt, wer fragt und was erlaubt würde. Ohne Anmeldung kommt zuerst das Anmeldefenster.
import { t, lang } from './i18n.js';
import { escapeHtml } from './util.js';
import { passkeySupported, loginOptions, passkeyLogin } from './passkey.js';

const HDR = { 'Content-Type': 'application/json', 'X-FV': '1' };
const root = document.getElementById('connect');
const h = (text, vars) => escapeHtml(t(text, vars));
const BRAND = '<div class="brand-text auth-brand"><span class="bx-word"><b>bx</b><i>ai</i><small>.one</small></span></div>';
const ICON = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const EYE = ICON('<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>');
const PEN = ICON('<path d="M4 20l1-4L16.5 4.5l3 3L8 19z"/><path d="M14 7l3 3"/>');
const LOCK = ICON('<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 018 0v3"/>');
const FACE = ICON('<path d="M4 8V6a2 2 0 012-2h2M16 4h2a2 2 0 012 2v2M20 16v2a2 2 0 01-2 2h-2M8 20H6a2 2 0 01-2-2v-2"/><path d="M9 9v1.5M15 9v1.5M12 9v4l-1 .5M9.5 16c1.5 1 3.5 1 5 0"/>');
document.title = t('Mit Claude verbinden') + ' – bxai.one';

const show = (html) => (root.innerHTML = `<div class="auth-box">${html}</div>`);
const message = (title, text) => show(`<div class="cn">${BRAND}<h1>${h(title)}</h1><p class="cn-who">${h(text)}</p></div>`);
const LOGIN_ERRORS = {
  WRONG: 'Benutzername oder Passwort falsch',
  LIMIT: 'Zu viele Versuche – bitte in ein paar Minuten nochmal',
  BUSY: 'Server ausgelastet – bitte gleich nochmal versuchen',
  PASSKEY_UNKNOWN: 'Dieser Passkey ist hier nicht (mehr) eingerichtet – bitte mit dem Passwort anmelden.',
};

async function start() {
  let r, d;
  try {
    r = await fetch('/oauth/info' + location.search, { headers: HDR });
    d = await r.json();
  } catch {
    return message('Server nicht erreichbar', 'Bitte lade die Seite gleich noch einmal.');
  }
  if (d.back) return location.replace(d.back);
  if (!r.ok) {
    return d.code === 'CLIENT' || d.code === 'REDIRECT'
      ? message('Das geht so nicht', 'Diese Anfrage ist ungültig oder kommt nicht von Claude. Starte die Verbindung bitte noch einmal in Claude.')
      : message('Das hat nicht geklappt', 'Bitte lade die Seite gleich noch einmal.');
  }
  return d.user ? consent(d) : login(d);
}

// ---------------------------------------------------------------- Anmelden
function login(d) {
  show(`<form class="auth-card" novalidate>
      ${BRAND}
      <h1>${h('Anmelden')}</h1>
      <p class="auth-sub">${h('Melde dich an, um Claude mit deinem Konto zu verbinden. Dein Passwort sieht nur bxai.one, nicht Claude.')}</p>
      <label>${h('Benutzername')}<input name="name" autocomplete="username" autocapitalize="none" spellcheck="false" required maxlength="32"></label>
      <label>${h('Passwort')}<input name="password" type="password" autocomplete="current-password" required></label>
      <div class="auth-err" role="alert"></div>
      <button type="submit" class="auth-go">${h('Anmelden')}</button>
      ${passkeySupported() ? `<button type="button" class="auth-passkey">${FACE}<span>${h('Mit Face ID / Passkey anmelden')}</span></button>` : ''}
    </form>`);
  const form = root.querySelector('form'), err = root.querySelector('.auth-err'), go = root.querySelector('.auth-go');
  const pkBtn = root.querySelector('.auth-passkey');
  const fail = (code) => (err.textContent = t(LOGIN_ERRORS[code] || 'Das hat nicht geklappt – bitte nochmal versuchen'));
  const done = (user) => {
    clearInterval(timer);
    consent({ ...d, user });
  };
  // Safari fragt das Gerät nur direkt nach dem Tipp: Optionen vorab holen, alle 4 Minuten neu (wie boot.js)
  let pk = null, timer = 0;
  const prefetch = () => loginOptions().then((o) => { pk = { o, at: Date.now() }; }, () => { pk = null; });
  if (pkBtn) {
    prefetch();
    timer = setInterval(prefetch, 4 * 60_000);
    pkBtn.addEventListener('click', async () => {
      pkBtn.disabled = true;
      err.textContent = '';
      try {
        const o = pk && Date.now() - pk.at < 4.5 * 60_000 ? pk.o : await loginOptions();
        pk = null;
        const r = await passkeyLogin(o);
        if (r.ok) return done(r.data.user);
        fail(r.data.code);
      } catch (e) {
        if (e?.name !== 'NotAllowedError' && e?.name !== 'AbortError') fail(e?.code);
      }
      prefetch();
      pkBtn.disabled = false;
    });
  }
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = form.elements.namedItem('name').value.trim(), password = form.elements.namedItem('password').value;
    if (!name || !password) return void (err.textContent = t('Bitte alle Felder ausfüllen.'));
    err.textContent = '';
    go.disabled = true;
    try {
      const r = await fetch('/api/auth/login', { method: 'POST', headers: HDR, body: JSON.stringify({ name, password }) });
      const j = await r.json().catch(() => ({}));
      if (r.ok) return done(j.user);
      fail(j.code);
    } catch {
      err.textContent = t('Server nicht erreichbar');
    }
    go.disabled = false;
  });
  form.elements.namedItem('name').focus();
}

// ---------------------------------------------------------------- Erlauben
function consent(d) {
  // Ein Programm auf dem Rechner nennt sich, wie es will: deshalb steht dabei, dass es nur auf diesem Gerät läuft
  const who = d.app.local
    ? h('Die Anfrage kommt von einem Programm auf diesem Computer ({h}). Erlaube das nur, wenn du die Verbindung gerade selbst gestartet hast.', { h: d.app.host })
    : h('Danach geht es zurück zu {h}.', { h: d.app.host });
  show(`<div class="cn">
      ${BRAND}
      <h1>${d.app.local ? h('„{n}“ möchte auf dein Konto zugreifen', { n: d.app.name }) : h('Claude möchte auf dein Konto zugreifen')}</h1>
      <p class="cn-who">${h('Angemeldet als')} <b>${escapeHtml(d.user)}</b><br>${who}</p>
      <div class="cn-box">
        <div class="cn-row">${EYE}<span><b>${h('Lesen')}</b><small>${h('Alles, was du auf bxai.one siehst: Chart, Zeichnungen, Watchlists, Alarme, Notizen, Paper Trading, Einstellungen und Marktdaten')}</small></span></div>
        ${d.write ? `<label class="cn-row">${PEN}<span><b>${h('Ändern')}</b><small>${h('Zeichnungen, Indikatoren, Watchlists, Alarme, Notizen, Einstellungen und Mitteilungen ändern und im Paper Trading mit Spielgeld handeln. Die letzten {n} Änderungen kannst du im Kontomenü zurücknehmen.', { n: 40 })}</small></span><input type="checkbox" id="cnWrite" checked></label>` : ''}
        <div class="cn-row">${LOCK}<span><b>${h('Kein Zugriff')}</b><small>${h('Passwort, Passkeys, Anmeldungen und Löschen des Kontos')}</small></span></div>
      </div>
      <p class="cn-note">${h('Was Claude liest, wird an Anthropic, den Anbieter von Claude, übertragen. Den Zugriff kannst du jederzeit im Kontomenü von bxai.one entfernen.')}</p>
      <div class="auth-err" role="alert"></div>
      <div class="cn-btns">
        <button type="button" class="auth-go" data-allow="1">${h('Zugriff erlauben')}</button>
        <button type="button" class="auth-switch" data-allow="0">${h('Ablehnen')}</button>
      </div>
      <p class="cn-note" style="text-align:center">${h('Nicht dein Konto? Melde dich zuerst auf bxai.one ab und verbinde dann noch einmal.')}</p>
    </div>`);
  const err = root.querySelector('.auth-err');
  root.querySelector('.cn-btns').addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const btns = root.querySelectorAll('.cn-btns button');
    btns.forEach((x) => (x.disabled = true));
    err.textContent = '';
    try {
      const r = await fetch('/oauth/decide', {
        method: 'POST', headers: HDR,
        body: JSON.stringify({ query: location.search, allow: b.dataset.allow === '1', write: root.querySelector('#cnWrite')?.checked === true, lang }),
      });
      const j = await r.json().catch(() => ({}));
      if (r.status === 401) return login(d);
      if (j.back) return location.replace(j.back);
      err.textContent = t('Das hat nicht geklappt – bitte nochmal versuchen');
    } catch {
      err.textContent = t('Server nicht erreichbar');
    }
    btns.forEach((x) => (x.disabled = false));
  });
}

start();
