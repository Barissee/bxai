// Konto verwalten: Passwort ändern, Face ID / Passkeys, mit Claude verbinden (connections.js), auf anderen Geräten abmelden, Konto löschen.
// Aufgerufen aus dem Kontomenü (main.js; Handy: ⋯-Menü der Watchlist in mobile.js).
import { t, locale } from './i18n.js';
import { escapeHtml } from './util.js';
import { passkeySupported, registerOptions, passkeyRegister, passkeyList, passkeyDelete, deviceName } from './passkey.js';
import { currentUser, accountPost, leaveDeletedAccount, leavingSoon, notify } from './boot.js';
import { saveWallFile } from './chartbg.js';
import { connectionsDialog } from './connections.js';

/** Einträge fürs Kontomenü (vor „Abmelden“). Das Admin-Panel steht bewusst nicht im Menü: nur über bxai.one/admin. */
export const accountItems = () => [
  { id: 'acc-password', label: t('Passwort ändern …') },
  ...(passkeySupported() ? [{ id: 'acc-passkey', label: t('Face ID / Passkeys …') }] : []),
  { id: 'acc-claude', label: t('Mit Claude verbinden …') },
  { id: 'acc-others', label: t('Auf anderen Geräten abmelden') },
  { id: 'acc-delete', label: t('Konto löschen …') },
];

/** Menüpunkt ausführen; false, wenn er nicht hierher gehört. */
export function accountAction(id) {
  if (id === 'acc-password') passwordDialog();
  else if (id === 'acc-passkey') passkeyDialog();
  else if (id === 'acc-claude') connectionsDialog();
  else if (id === 'acc-others') logoutOthers();
  else if (id === 'acc-delete') deleteDialog();
  else return false;
  return true;
}

/** Fehlermeldung zur Antwort des Servers (accounts.js schickt einen Code mit). */
function errText(r) {
  const byCode = {
    WRONG: t('Passwort falsch'),
    PASSWORD: t('Passwort: mindestens 6 Zeichen'),
    LIMIT: t('Zu viele Versuche – bitte in ein paar Minuten nochmal'),
    BUSY: t('Server ausgelastet – bitte gleich nochmal versuchen'),
  };
  return byCode[r.data?.code] || (r.status >= 500 ? t('Serverfehler – bitte später nochmal versuchen') : t('Das hat nicht geklappt – bitte nochmal versuchen'));
}

/**
 * Kleiner Dialog mit Passwortfeldern. onSubmit(werte, zeigeFehler) -> true = fertig (Dialog schließt).
 * fields: [{ name, label, autocomplete }]
 */
function formDialog({ title, text = '', fields, submit, danger = false, onSubmit }) {
  const bd = document.createElement('div');
  bd.className = 'backdrop';
  bd.innerHTML = `
    <form class="dialog settings-dialog acc-dialog" role="dialog" aria-label="${escapeHtml(title)}" novalidate>
      <div class="dialog-head"><span>${escapeHtml(title)}</span><button type="button" class="icon-btn small" data-x title="${escapeHtml(t('Schließen'))}">✕</button></div>
      <div class="acc-body">
        ${text ? `<p class="acc-text">${escapeHtml(text)}</p>` : ''}
        <input type="text" name="username" autocomplete="username" value="${escapeHtml(currentUser || '')}" hidden>
        ${fields.map((f) => `<label>${escapeHtml(f.label)}<input type="password" name="${f.name}" autocomplete="${f.autocomplete}" maxlength="200" required></label>`).join('')}
        <div class="acc-err" role="alert"></div>
        <div class="actions">
          <button type="button" class="btn" data-x>${escapeHtml(t('Abbrechen'))}</button>
          <button type="submit" class="btn primary${danger ? ' danger' : ''}">${escapeHtml(submit)}</button>
        </div>
      </div>
    </form>`;
  const form = bd.querySelector('form');
  const err = bd.querySelector('.acc-err');
  const go = form.querySelector('[type="submit"]');
  const close = () => bd.remove();
  bd.addEventListener('pointerdown', (e) => e.target === bd && close());
  bd.addEventListener('click', (e) => e.target.closest('[data-x]') && close());
  // Tippen gehört dem Formular (sonst öffnet z. B. die Symbolsuche)
  bd.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Escape') close();
  });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const values = Object.fromEntries(fields.map((f) => [f.name, form.elements.namedItem(f.name).value]));
    err.textContent = '';
    go.disabled = true;
    try {
      if (await onSubmit(values, (m) => (err.textContent = m))) close();
    } catch {
      err.textContent = t('Server nicht erreichbar');
    } finally {
      go.disabled = false;
    }
  });
  document.body.append(bd);
  form.elements.namedItem(fields[0].name).focus();
}

// ---------------------------------------------------------------- Face ID / Passkeys
const fmtDay = (ms) => (ms ? new Date(ms).toLocaleString(locale, { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '–');

/**
 * Passkeys des Kontos: Liste (entfernen) und neuen einrichten. Zwei Schritte: erst Passwort (Server liefert die
 * Optionen), dann ein eigener Tipp für Face ID – Safari fragt das Gerät nur direkt nach einem Tipp.
 */
function passkeyDialog() {
  const bd = document.createElement('div');
  bd.className = 'backdrop';
  bd.innerHTML = `
    <div class="dialog settings-dialog acc-dialog pk-dialog" role="dialog" aria-label="${escapeHtml(t('Face ID / Passkeys'))}">
      <div class="dialog-head"><span>${escapeHtml(t('Face ID / Passkeys'))}</span><button type="button" class="icon-btn small" data-x title="${escapeHtml(t('Schließen'))}">✕</button></div>
      <div class="acc-body"></div>
    </div>`;
  const body = bd.querySelector('.acc-body');
  const st = { list: null, step: 'list', opts: null, err: '', busy: false };
  const close = () => bd.remove();
  bd.addEventListener('pointerdown', (e) => e.target === bd && close());
  bd.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Escape') close();
  });

  function render() {
    const items = st.list == null
      ? `<p class="acc-text">${escapeHtml(t('Lade …'))}</p>`
      : st.list.length
        ? `<ul class="pk-list">${st.list.map((k) => `<li><span><b>${escapeHtml(k.name)}</b><small>${escapeHtml(t('eingerichtet {d}', { d: fmtDay(k.created) }))}${k.used ? ' · ' + escapeHtml(t('zuletzt benutzt {d}', { d: fmtDay(k.used) })) : ''}</small></span><button type="button" class="btn small" data-del="${escapeHtml(k.id)}"${st.busy ? ' disabled' : ''}>${escapeHtml(t('Entfernen'))}</button></li>`).join('')}</ul>`
        : `<p class="acc-text">${escapeHtml(t('Noch kein Passkey eingerichtet.'))}</p>`;
    const step = st.step === 'password'
      ? `<form class="pk-form" novalidate>
          <input type="text" name="username" autocomplete="username" value="${escapeHtml(currentUser || '')}" hidden>
          <label>${escapeHtml(t('Passwort zur Bestätigung'))}<input type="password" name="pw" autocomplete="current-password" maxlength="200" required></label>
          <div class="actions"><button type="button" class="btn" data-cancel>${escapeHtml(t('Abbrechen'))}</button><button type="submit" class="btn primary"${st.busy ? ' disabled' : ''}>${escapeHtml(t('Weiter'))}</button></div>
        </form>`
      : st.step === 'create'
        ? `<div class="actions pk-go"><button type="button" class="btn" data-cancel>${escapeHtml(t('Abbrechen'))}</button><button type="button" class="btn primary" data-create${st.busy ? ' disabled' : ''}>${escapeHtml(t('Jetzt mit Face ID / Gerät einrichten'))}</button></div>`
        : `<div class="actions"><button type="button" class="btn primary" data-add${st.busy || st.list == null ? ' disabled' : ''}>${escapeHtml(t('Passkey auf diesem Gerät einrichten'))}</button></div>`;
    body.innerHTML = `<p class="acc-text">${escapeHtml(t('Mit einem Passkey meldest du dich per Face ID, Touch ID oder Windows Hello an – ohne Passwort. Der Schlüssel bleibt auf deinem Gerät (bzw. im iCloud-Schlüsselbund); der Server kennt nur den öffentlichen Teil.'))}</p>`
      + items + step + `<div class="acc-err" role="alert">${escapeHtml(st.err)}</div>`;
    if (st.step === 'password') body.querySelector('[name="pw"]').focus();
  }
  async function load() {
    try {
      st.list = await passkeyList();
    } catch {
      st.list = [];
      st.err = t('Server nicht erreichbar');
    }
    render();
  }

  body.addEventListener('submit', async (e) => {
    e.preventDefault();
    const pw = e.target.elements.namedItem('pw').value;
    if (!pw) return (st.err = t('Bitte das Passwort eingeben.')), render();
    st.busy = true;
    st.err = '';
    render();
    try {
      const r = await registerOptions(pw);
      if (r.ok) Object.assign(st, { opts: r.data.publicKey, step: 'create' });
      else st.err = r.data.code === 'PASSKEY_FULL' ? r.data.error : errText(r);
    } catch {
      st.err = t('Server nicht erreichbar');
    }
    st.busy = false;
    render();
  });
  body.addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b || b.disabled) return;
    if (b.dataset.add != null) return Object.assign(st, { step: 'password', err: '' }), render();
    if (b.dataset.cancel != null) return Object.assign(st, { step: 'list', opts: null, err: '' }), render();
    if (b.dataset.create != null) {
      st.busy = true;
      st.err = '';
      render();
      try {
        const r = await passkeyRegister(st.opts, deviceName());
        if (r.ok) {
          Object.assign(st, { list: r.data.passkeys, step: 'list', opts: null });
          notify(t('Passkey eingerichtet – ab jetzt geht die Anmeldung auch mit Face ID.'));
        } else st.err = r.data.error || errText(r);
      } catch (err) {
        st.err = err?.name === 'InvalidStateError' ? t('Auf diesem Gerät gibt es schon einen Passkey für dieses Konto.')
          : err?.name === 'NotAllowedError' ? t('Abgebrochen.') : t('Einrichten nicht möglich: {e}', { e: err?.message || '' });
        if (err?.name !== 'NotAllowedError') Object.assign(st, { step: 'list', opts: null }); // Challenge verbraucht oder ungültig
      }
      st.busy = false;
      return render();
    }
    if (b.dataset.del) {
      if (!confirm(t('Diesen Passkey entfernen? Auf dem Gerät bleibt er gespeichert, meldet aber nicht mehr an.'))) return;
      st.busy = true;
      render();
      try {
        const r = await passkeyDelete(b.dataset.del);
        if (r.ok) st.list = r.data.passkeys;
        else st.err = r.data.error || errText(r);
      } catch {
        st.err = t('Server nicht erreichbar');
      }
      st.busy = false;
      render();
    }
  });
  bd.addEventListener('click', (e) => e.target.closest('[data-x]') && close());
  document.body.append(bd);
  render();
  load();
}

function passwordDialog() {
  formDialog({
    title: t('Passwort ändern'),
    text: t('Andere Geräte und Browser werden danach abgemeldet; dieses Gerät bleibt angemeldet.'),
    fields: [
      { name: 'old', label: t('Aktuelles Passwort'), autocomplete: 'current-password' },
      { name: 'pw', label: t('Neues Passwort'), autocomplete: 'new-password' },
      { name: 'pw2', label: t('Neues Passwort wiederholen'), autocomplete: 'new-password' },
    ],
    submit: t('Ändern'),
    async onSubmit(v, showErr) {
      if (!v.old || !v.pw) return showErr(t('Bitte alle Felder ausfüllen.')), false;
      if (v.pw.length < 6) return showErr(t('Passwort: mindestens 6 Zeichen')), false;
      if (v.pw !== v.pw2) return showErr(t('Die neuen Passwörter stimmen nicht überein.')), false;
      const r = await accountPost('password', { old: v.old, password: v.pw });
      if (!r.ok) return showErr(errText(r)), false;
      notify(t('Passwort geändert – andere Geräte wurden abgemeldet.'));
      return true;
    },
  });
}

async function logoutOthers() {
  if (!confirm(t('Alle anderen Geräte und Browser abmelden? Dieses Gerät bleibt angemeldet.'))) return;
  try {
    const r = await accountPost('logout-others');
    notify(r.ok ? t('Andere Geräte abgemeldet ({n}).', { n: r.data.ended ?? 0 }) : errText(r));
  } catch {
    notify(t('Server nicht erreichbar'));
  }
}

function deleteDialog() {
  formDialog({
    title: t('Konto „{n}“ löschen', { n: currentUser || '' }),
    text: t('Das löscht das Konto mit allen Watchlists, Zeichnungen, Einstellungen und dem Chart-Hintergrund endgültig vom Server. Das lässt sich nicht rückgängig machen.'),
    fields: [{ name: 'pw', label: t('Passwort zur Bestätigung'), autocomplete: 'current-password' }],
    submit: t('Endgültig löschen'),
    danger: true,
    async onSubmit(v, showErr) {
      if (!v.pw) return showErr(t('Bitte das Passwort eingeben.')), false;
      leavingSoon(true); // die Meldung „abgemeldet“ vom Server soll nicht vorher neu laden
      let r;
      try {
        r = await accountPost('delete', { password: v.pw });
      } catch (e) {
        leavingSoon(false);
        throw e;
      }
      if (!r.ok) {
        leavingSoon(false);
        return showErr(errText(r)), false;
      }
      await saveWallFile(null).catch(() => {}); // Hintergrund-Datei auch auf diesem Gerät entfernen
      leaveDeletedAccount();
      return true;
    },
  });
}
