// Kontomenü „Mit Claude verbinden …“: Adresse zum Eintragen in Claude, verbundene Programme (Zugriff entfernen) und die
// letzten Änderungen von Claude (rückgängig machen). Der Serverteil steht in connector.js.
import { t, locale } from './i18n.js';
import { escapeHtml } from './util.js';
import { notify } from './boot.js';

const h = (text, vars) => escapeHtml(t(text, vars));
const fmt = (ms) => new Date(ms).toLocaleString(locale, { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
/** Was wurde geändert? (Arten wie in connector-tools.js, note()) */
function what(e) {
  const v = { n: e.n, s: e.symbol || '', l: e.list || '' };
  const one = e.n === 1;
  return {
    'draw+': one ? t('Zeichnung hinzugefügt: {s}', v) : t('{n} Zeichnungen hinzugefügt: {s}', v),
    'draw~': t('Zeichnung geändert: {s}', v),
    'draw*': t('Standard für Zeichnungen geändert'),
    'draw-': one ? t('Zeichnung gelöscht: {s}', v) : t('{n} Zeichnungen gelöscht: {s}', v),
    'list+': t('Watchlist „{l}“ ergänzt', v),
    'list-': t('Symbole aus „{l}“ entfernt', v),
    'list*': t('Watchlist „{l}“ angelegt', v),
    'list~': t('Watchlist „{l}“ geändert', v),
    'list--': t('Watchlist „{l}“ gelöscht', v),
    'alert~': t('Alarm geändert: {s}', v),
    'alert+': t('Alarm gesetzt: {s}', v),
    'alert-': one ? t('Alarm gelöscht: {s}', v) : t('{n} Alarme gelöscht: {s}', v),
    note: t('Notiz geschrieben: {s}', v),
    'note-': t('Notiz gelöscht: {s}', v),
    chart: t('Chart umgestellt: {s}', v),
    ind: t('Indikatoren geändert'),
    over: t('Vergleiche im Chart geändert'),
    layout: t('Aufteilung der Charts geändert'),
    set: t('Einstellungen geändert'),
    push: t('Mitteilungen geändert'),
    paper: e.symbol ? t('Paper Trading: {s}', v) : t('Paper Trading geändert'),
  }[e.kind] || t('Änderung');
}
async function call(path, body) {
  const r = await fetch('/api/connector' + path, {
    method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', 'X-FV': '1' }, ...(body ? { body: JSON.stringify(body) } : {}),
  });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.json();
}

export function connectionsDialog() {
  const bd = document.createElement('div');
  bd.className = 'backdrop';
  bd.innerHTML = `
    <div class="dialog settings-dialog acc-dialog pk-dialog cl-dialog" role="dialog" tabindex="-1" aria-label="${h('Mit Claude verbinden')}">
      <div class="dialog-head"><span>${h('Mit Claude verbinden')}</span><button type="button" class="icon-btn small" data-x title="${h('Schließen')}">✕</button></div>
      <div class="acc-body"></div>
    </div>`;
  const body = bd.querySelector('.acc-body');
  let d = null, err = '', busy = false, all = false; // all: ganzes Protokoll statt der letzten 5
  const close = () => bd.remove();
  bd.addEventListener('pointerdown', (e) => e.target === bd && close());
  bd.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Escape') close();
  });
  const off = () => (busy ? ' disabled' : '');

  function render() {
    const top = body.scrollTop;
    const grants = d?.grants || [], log = d?.log || [];
    body.innerHTML = `<p class="acc-text">${h('Claude kann in deinem Konto lesen und auf deinen Wunsch ändern, was du hier selbst tun kannst: Chart, Zeichnungen, Watchlists, Alarme, Notizen, Einstellungen und Paper Trading. Passwort, Passkeys und Löschen des Kontos sind ausgenommen. Du meldest dich auf bxai.one an; dein Passwort bekommt Claude nicht.')}</p>`
      + (!d ? (err ? '' : `<p class="acc-text">${h('Lade …')}</p>`) : `
        ${grants.length ? `<h4>${h('Verbunden')}</h4><ul class="pk-list">${grants.map((g) => `<li><span><b>${escapeHtml(g.name)}</b><small>${escapeHtml(g.host)} · ${g.write ? h('lesen und ändern') : h('nur lesen')} · ${h('zuletzt benutzt {d}', { d: fmt(g.used) })}</small></span><button type="button" class="btn" data-remove="${escapeHtml(g.id)}"${off()}>${h('Zugriff entfernen')}</button></li>`).join('')}</ul>` : ''}
        ${log.length ? `<h4>${h('Letzte Änderungen von Claude')}</h4><ul class="pk-list">${log.slice(0, all ? log.length : 5).map((e) => `<li><span><b>${escapeHtml(what(e))}</b><small>${escapeHtml(fmt(e.at))}</small></span>${e.undone ? `<small>${h('zurückgenommen')}</small>` : `<button type="button" class="btn" data-undo="${escapeHtml(e.id)}"${off()}>${h('Rückgängig')}</button>`}</li>`).join('')}</ul>${!all && log.length > 5 ? `<button type="button" class="btn cl-all" data-all>${h('Alle anzeigen ({n})', { n: log.length })}</button>` : ''}` : ''}
        <h4>${grants.length ? h('Weiteres Gerät oder Konto verbinden') : h('So geht es')}</h4>
        <ol class="cl-steps">
          <li>${h('Öffne in Claude die Connectors:')} <a href="https://claude.ai/customize/connectors" target="_blank" rel="noopener noreferrer">claude.ai/customize/connectors</a></li>
          <li>${h('Wähle „Add“ und dann „Add custom connector“ (eigenen Connector hinzufügen).')}</li>
          <li>${h('Füge diese Adresse ein:')}
            <span class="cl-copy"><input type="text" readonly value="${escapeHtml(d.url)}" aria-label="${h('Adresse')}"><button type="button" class="btn primary" data-copy>${h('Kopieren')}</button></span></li>
          <li>${h('Tippe auf „Connect“ (Verbinden) und erlaube auf bxai.one den Zugriff.')}</li>
        </ol>
        <p class="acc-text">${h('Was Claude liest, wird an Anthropic, den Anbieter von Claude, übertragen.')}</p>`)
      + `<div class="acc-err" role="alert">${escapeHtml(err)}</div>`;
    body.scrollTop = top;
    if (!bd.contains(document.activeElement)) bd.querySelector('.dialog').focus(); // sonst käme Escape hier nicht an
  }
  /** Beim Server etwas tun und die Ansicht mit seiner Antwort neu zeichnen. */
  async function act(path, data) {
    busy = true;
    err = '';
    render();
    let r = null;
    try {
      r = d = await call(path, data);
    } catch {
      err = t('Server nicht erreichbar');
    }
    busy = false;
    render();
    return r;
  }
  bd.addEventListener('click', async (e) => {
    if (e.target.closest('[data-x]')) return close();
    const b = e.target.closest('button');
    if (!b || b.disabled) return;
    if (b.dataset.copy != null) {
      const input = body.querySelector('.cl-copy input');
      input.select();
      try {
        await navigator.clipboard.writeText(input.value);
      } catch {
        document.execCommand('copy'); // ohne Zwischenablage-Recht
      }
      b.textContent = t('Kopiert');
    } else if (b.dataset.all != null) {
      all = true;
      render();
    } else if (b.dataset.remove) {
      if (!confirm(t('Zugriff entfernen? Claude kann danach nichts mehr in deinem Konto lesen oder ändern.'))) return;
      if (await act('/remove', { id: b.dataset.remove })) notify(t('Zugriff entfernt.'));
    } else if (b.dataset.undo) {
      const r = await act('/undo', { id: b.dataset.undo });
      if (r) notify(!r.undone ? t('Nicht zurückgenommen: Du hast das inzwischen selbst geändert.') : r.kept ? t('Zurückgenommen. Was du inzwischen selbst geändert hast, bleibt.') : t('Änderung zurückgenommen.'));
    }
  });
  document.body.append(bd);
  render();
  call('').then((r) => { d = r; }, () => { err = t('Server nicht erreichbar'); }).then(render);
}
