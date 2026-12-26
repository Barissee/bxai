// Admin-Panel (admin.html). Server: admin.js → /api/admin/* (nur Konten mit Rolle „admin“).
// Reiter: Benutzer · Server · Options-Sammler · Kerzen-Sammler · Caches. Der gewählte Reiter steht in der Adresse (#users …).

const HDR = { 'Content-Type': 'application/json', 'X-FV': '1' };
const main = document.getElementById('main');
const dlg = document.getElementById('dlg');
const tabs = document.getElementById('tabs');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const fmtDate = (ms) => (ms ? new Date(ms).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' }) : '–');
const fmtTime = (ms) => (ms ? new Date(ms).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '–');
function fmtBytes(n) {
  if (!n) return '0 B';
  const u = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(u.length - 1, Math.floor(Math.log(n) / Math.log(1024)));
  return (n / 1024 ** i).toLocaleString('de-DE', { maximumFractionDigits: i ? 1 : 0 }) + ' ' + u[i];
}
function fmtDur(ms) {
  if (ms == null) return '–';
  const s = Math.round(ms / 1000);
  if (s < 60) return s + ' s';
  const m = Math.floor(s / 60), h = Math.floor(m / 60), d = Math.floor(h / 24);
  if (d) return `${d} T ${h % 24} h`;
  if (h) return `${h} h ${m % 60} min`;
  return `${m} min ${s % 60} s`;
}
const ago = (ms) => (ms ? fmtDur(Date.now() - ms) + ' her' : '–');
const kv = (k, v) => `<div class="kv"><div class="k">${esc(k)}</div><div class="v">${v}</div></div>`;

// Sichtbare Höhe messen (--app-h) wie in der App (mobile.js): 100dvh stimmt in Safari nicht immer,
// und die Reiterleiste unten soll nie hinter der Adressleiste liegen.
const probe = document.createElement('div');
probe.style.cssText = 'position:fixed;top:0;bottom:0;left:0;width:0;visibility:hidden;pointer-events:none';
document.documentElement.append(probe);
function fitViewport() {
  let h = Math.max(probe.getBoundingClientRect().height, innerHeight);
  if (matchMedia('(display-mode: standalone)').matches || navigator.standalone) {
    probe.style.height = '100lvh';
    probe.style.bottom = 'auto';
    h = Math.max(h, probe.getBoundingClientRect().height);
  }
  if (h > 0) document.documentElement.style.setProperty('--app-h', Math.round(h) + 'px');
}
fitViewport();
addEventListener('resize', fitViewport);
addEventListener('orientationchange', () => setTimeout(fitViewport, 300));
addEventListener('pageshow', fitViewport);

let me = '';
let tab = 'users';
let refreshTimer = null;

async function call(method, path, body) {
  const r = await fetch(path, { method, headers: HDR, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || 'Fehler ' + r.status), { status: r.status });
  return j;
}

let toastTimer;
function toast(text, ok = true) {
  const el = document.getElementById('toast');
  el.textContent = text;
  el.className = 'show ' + (ok ? 'ok' : 'err');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.className = ''), ok ? 3000 : 6000);
}

/** Aktion mit Rückmeldung; danach den Reiter neu laden. */
async function act(fn, okText) {
  try {
    const r = await fn();
    toast(typeof okText === 'function' ? okText(r) : okText, true);
  } catch (e) {
    toast(e.message, false);
  }
  await show(tab, true);
}

/** Dialog; liefert die Formularwerte oder null (abgebrochen). */
function ask({ title, text = '', fields = [], confirm, danger = false }) {
  dlg.innerHTML = `
    <form method="dialog">
      <div><h3>${esc(title)}</h3>${text ? `<p>${text}</p>` : ''}</div>
      ${fields.map((f) => `<label>${esc(f.label)}<input type="${f.type || 'text'}" name="${f.name}" autocomplete="${f.ac || 'off'}" required></label>`).join('')}
      <div class="msg"></div>
      <div class="btns"><button type="button" class="cancel">Abbrechen</button><button value="ok" class="${danger ? 'danger' : 'primary'}">${esc(confirm)}</button></div>
    </form>`;
  const form = dlg.querySelector('form');
  return new Promise((resolve) => {
    dlg.querySelector('.cancel').onclick = () => dlg.close();
    dlg.onclose = () => resolve(null);
    form.onsubmit = (e) => {
      const vals = Object.fromEntries(new FormData(form));
      const bad = fields.map((f) => f.check?.(vals[f.name], vals)).find(Boolean);
      if (bad) {
        e.preventDefault();
        form.querySelector('.msg').textContent = bad;
        return;
      }
      dlg.onclose = null;
      dlg.close();
      resolve(vals);
    };
    dlg.showModal();
    form.querySelector('input')?.focus();
  });
}

const pwFields = [
  { name: 'password', label: 'Neues Passwort', type: 'password', ac: 'new-password', check: (v) => (v.length < 6 ? 'Passwort: mindestens 6 Zeichen' : '') },
  { name: 'password2', label: 'Passwort wiederholen', type: 'password', ac: 'new-password', check: (v, all) => (v !== all.password ? 'Die Passwörter stimmen nicht überein' : '') },
];

// ==================================================================== Reiter
async function show(name, quiet = false) {
  tab = name;
  clearInterval(refreshTimer);
  main.onclick = null; // Klick-Handler des vorigen Reiters
  for (const b of tabs.querySelectorAll('button')) b.classList.toggle('on', b.dataset.tab === name);
  if (location.hash !== '#' + name) history.replaceState(null, '', '#' + name);
  if (!quiet) main.innerHTML = '<div class="center">Lädt …</div>';
  if (!quiet) main.scrollTop = 0;
  try {
    await VIEWS[name]();
  } catch (e) {
    if (e.status === 401) return (main.innerHTML = '<div class="center">Nicht mehr angemeldet. <a href="/" style="color:inherit">Zur Anmeldung</a></div>');
    main.innerHTML = `<div class="center">${esc(e.message)}</div>`;
  }
}
tabs.onclick = (e) => {
  const b = e.target.closest('button[data-tab]');
  if (b) show(b.dataset.tab);
};

const VIEWS = {
  // ---------------------------------------------------------------- Benutzer
  async users() {
    const { users } = await call('GET', '/api/admin/users');
    main.innerHTML = `
      <section class="card">
        <h2>Benutzer anlegen</h2>
        <form class="row" id="createForm" autocomplete="off">
          <label>Benutzername<input type="text" name="name" maxlength="32" required autocapitalize="none" spellcheck="false"></label>
          <label>Passwort<input type="password" name="password" autocomplete="new-password" required></label>
          <label class="check"><input type="checkbox" name="admin"> Admin</label>
          <button class="primary">Anlegen</button>
        </form>
      </section>
      <section class="card">
        <h2>Benutzer <span class="muted">(${users.length})</span></h2>
        <div class="tbl cards"><table>
          <thead><tr><th>Name</th><th class="hide-sm">Erstellt</th><th class="num">Sitzungen</th><th class="num hide-sm">Speicher</th><th></th></tr></thead>
          <tbody>${users.map(userRow).join('')}</tbody>
        </table></div>
      </section>`;

    const form = document.getElementById('createForm');
    form.onsubmit = (e) => {
      e.preventDefault();
      const f = Object.fromEntries(new FormData(form));
      const name = f.name.trim();
      act(() => call('POST', '/api/admin/users', { name, password: f.password, admin: !!f.admin }), `Konto „${name}“ angelegt`);
    };

    main.querySelector('tbody').onclick = async (e) => {
      const btn = e.target.closest('button[data-act]');
      if (!btn) return;
      const name = btn.closest('tr').dataset.name;
      const path = '/api/admin/users/' + encodeURIComponent(name);
      const a = btn.dataset.act;
      if (a === 'pw') {
        const v = await ask({ title: `Passwort zurücksetzen: ${name}`, text: 'Das Konto wird danach auf allen Geräten abgemeldet.', fields: pwFields, confirm: 'Passwort setzen' });
        if (v) act(() => call('POST', path + '/password', { password: v.password }), `Neues Passwort für „${name}“ gesetzt`);
      } else if (a === 'logout') {
        act(() => call('POST', path + '/logout'), (r) => `${r.ended} Sitzung(en) von „${name}“ beendet`);
      } else if (a === 'role') {
        const admin = btn.dataset.admin !== '1';
        act(() => call('POST', path + '/role', { admin }), admin ? `„${name}“ ist jetzt Admin` : `„${name}“ ist kein Admin mehr`);
      } else if (a === 'del') {
        const v = await ask({
          title: `Konto „${name}“ löschen?`,
          text: 'Alle Watchlists, Zeichnungen, Einstellungen und der Chart-Hintergrund dieses Kontos werden endgültig gelöscht. Das lässt sich nicht rückgängig machen.<br><br>Zur Bestätigung den Benutzernamen eintippen:',
          fields: [{ name: 'confirm', label: 'Benutzername', check: (x) => (x.trim().toLowerCase() !== name.toLowerCase() ? 'Name stimmt nicht' : '') }],
          confirm: 'Endgültig löschen',
          danger: true,
        });
        if (v) act(() => call('DELETE', path), `Konto „${name}“ gelöscht`);
      }
    };
  },

  // ---------------------------------------------------------------- Server
  async status() {
    const s = await call('GET', '/api/admin/status');
    const tv = s.tradingview, en = s.engine, sv = s.server, ac = s.accounts;
    const tvState = tv.loggedIn ? '<span class="ok-text">angemeldet</span>' : tv.configured ? '<span class="bad-text">nicht angemeldet</span>' : '<span class="warn-text">ohne Konto</span>';
    main.innerHTML = `
      <section class="card">
        <h2>Server <span class="sp"></span><button class="small" id="reload">Aktualisieren</button></h2>
        <div class="grid">
          ${kv('Läuft seit', `${fmtDur(sv.uptime)} <span class="muted">(${fmtDate(sv.started)})</span>`)}
          ${kv('Arbeitsspeicher', `${fmtBytes(sv.rss)} <span class="muted">(Heap ${fmtBytes(sv.heap)})</span>`)}
          ${kv('Rechner frei', `${fmtBytes(sv.sysFree)} von ${fmtBytes(sv.sysTotal)}`)}
          ${kv('Live-Verbindungen', sv.websockets)}
          ${kv('Node.js', esc(sv.node))}
          ${kv('System', `${esc(sv.platform)} · ${sv.cpus} Kerne`)}
        </div>
      </section>
      <section class="card">
        <h2>TradingView</h2>
        <div class="grid">
          ${kv('Status', tvState)}
          ${kv('Konto', esc(tv.username || '–'))}
          ${kv('Abo', esc(tv.plan || '–'))}
          ${kv('Max. Kerzen', tv.maxBars?.toLocaleString('de-DE') ?? '–')}
          ${kv('Sekunden-Kerzen', tv.seconds == null ? '<span class="muted">unbekannt</span>' : tv.seconds ? 'ja' : 'nein')}
        </div>
        ${tv.error ? `<p class="bad-text" style="margin:14px 0 0">${esc(tv.error)}</p>` : ''}
      </section>
      <section class="card">
        <h2>Elliott-Engine <span class="sp"></span><button class="small" id="rebuild"${en.hasSource ? '' : ' disabled title="Keine Erkennung eingebaut"'}>Neu laden</button></h2>
        <div class="grid">
          ${kv('Status', en.built ? '<span class="ok-text">geladen</span>' : '<span class="muted">nicht eingebaut</span>')}
          ${kv('Geladen', fmtDate(en.builtAt))}
          ${kv('Analysen gerade', `${en.active} laufend · ${en.queued} wartend`)}
          ${kv('Modul', esc(en.java))}
        </div>
      </section>
      <section class="card">
        <h2>Konten</h2>
        <div class="grid">
          ${kv('Benutzer', ac.users)}
          ${kv('Aktive Sitzungen', ac.sessions)}
          ${kv('Offene Fenster', ac.openWindows)}
          ${kv('Neue Konten (24 h)', ac.registrations24h)}
        </div>
      </section>
      ${s.alerts ? `<section class="card">
        <h2>Kursalarme</h2>
        <div class="grid">
          ${kv('Aktiv', `${s.alerts.active} <span class="muted">(${s.alerts.accounts} Konten, ${s.alerts.symbols} Symbole)</span>`)}
          ${kv('Seit dem Start ausgelöst', `${s.alerts.fired} <span class="muted">(${s.alerts.pushed} Mitteilungen)</span>`)}
          ${kv('Zuletzt', fmtDate(s.alerts.lastFire))}
          ${kv('Kurse', s.alerts.error ? `<span class="bad-text">${esc(s.alerts.error)}</span>` : '<span class="ok-text">in Ordnung</span>')}
        </div>
      </section>` : ''}
      ${s.backup ? `<section class="card">
        <h2>Tägliche Sicherung</h2>
        <div class="grid">
          ${kv('Zuletzt', s.backup.last ? `${fmtDate(s.backup.last)} ${s.backup.ok ? '<span class="ok-text">ok</span>' : '<span class="bad-text">unvollständig</span>'}` : '<span class="muted">heute noch nicht</span>')}
          ${kv('Ergebnis', esc(s.backup.text || '–'))}
        </div>
        ${s.backup.error ? `<p class="bad-text" style="margin:14px 0 0">${esc(s.backup.error)}</p>` : ''}
      </section>` : ''}
      <section class="card">
        <h2>Letzte Warnungen und Fehler <span class="muted">(${s.log.length})</span></h2>
        ${s.log.length ? `<div class="log">${s.log.map((l) => `<div class="${l.level}"><span class="t">${fmtTime(l.t)}</span><span class="lv">${l.level === 'error' ? 'Fehler' : 'Warnung'}</span> ${esc(l.text)}</div>`).join('')}</div>` : '<p class="muted" style="margin:0">Keine seit dem Start.</p>'}
      </section>`;
    document.getElementById('reload').onclick = () => show('status', true);
    document.getElementById('rebuild').onclick = (e) => {
      e.target.disabled = true;
      e.target.textContent = 'Baut …';
      act(() => call('POST', '/api/admin/engine/rebuild'), (r) => `Engine neu gebaut (${(r.ms / 1000).toFixed(1)} s)`);
    };
    refreshTimer = setInterval(() => document.visibilityState === 'visible' && !dlg.open && show('status', true), 30_000);
  },

  // ---------------------------------------------------------------- Options-Sammler
  async collector() {
    const { status: st, settings, tickers } = await call('GET', '/api/admin/collector');
    const off = !st.startedAt;
    const state = off ? '<span class="warn-text">abgeschaltet</span>'
      : st.running ? '<span class="ok-text">sammelt gerade …</span>'
        : st.offlineSince ? `<span class="bad-text">keine Verbindung seit ${fmtDur(Date.now() - st.offlineSince)}</span>`
          : '<span class="ok-text">bereit</span>';
    const pcr = (x) => (x?.oi ? `${x.oi.value.toLocaleString('de-DE', { maximumFractionDigits: 2 })}` : '–');
    const fresh = (t) => {
      if (!t.saved) return t.noOptions ? '<span class="tag">keine Optionen</span>' : t.active ? '' : '<span class="tag">nicht mehr beobachtet</span>';
      const old = Date.now() - t.saved > (st.marketOpen ? 3 : 26) * 3600_000;
      return `<span class="${old ? 'warn-text' : ''}">${ago(t.saved)}</span>`;
    };
    main.innerHTML = `
      <section class="card">
        <h2>Options-Sammler <span class="sp"></span>
          <button class="small" id="reload">Aktualisieren</button>
          <button class="small primary" id="runNow"${off || st.running ? ' disabled' : ''}>Jetzt sammeln</button></h2>
        <div class="grid">
          ${kv('Status', state)}
          ${kv('US-Markt', st.marketOpen ? 'offen (alle 15 min)' : 'geschlossen (stündlich)')}
          ${kv('Letzte Runde', st.lastRun ? `${ago(st.lastRun)} <span class="muted">(${fmtDur(st.lastDuration)})</span>` : '–')}
          ${kv('Nächste Runde', st.nextRun && !off ? (st.nextRun > Date.now() ? 'in ' + fmtDur(st.nextRun - Date.now()) : 'jetzt') : '–')}
          ${kv('Symbole', st.symbols)}
          ${kv('Gespeichert', fmtBytes(st.bytes))}
          ${kv('Abrufe seit Start', `${st.collected} <span class="muted">(${st.unchanged} unverändert)</span>`)}
        </div>
        ${st.lastError ? `<p class="bad-text" style="margin:14px 0 0">Letzter Fehler: ${esc(st.lastError)}</p>` : ''}
        <p class="muted" style="margin:14px 0 0;font-size:12px">Ordner: ${esc(st.dir)}</p>
      </section>
      <section class="card">
        <h2>Symbole</h2>
        <p class="muted" style="margin:0 0 12px">Gesammelt wird alles aus den Watchlists aller Konten. Hier kannst du zusätzlich Symbole eintragen oder welche sperren.</p>
        <form class="row" id="extraForm">
          <label>Zusätzlich sammeln<input type="text" name="sym" placeholder="z. B. NASDAQ:NVDA" spellcheck="false" autocapitalize="characters"></label>
          <button>Hinzufügen</button>
        </form>
        <div class="chips">${settings.extra.map((x) => `<span class="chip">${esc(x)}<button data-rm-extra="${esc(x)}" title="Entfernen">×</button></span>`).join('') || '<span class="muted">keine</span>'}</div>
        <div style="margin-top:16px" class="k muted">Gesperrt (wird nie gesammelt)</div>
        <div class="chips">${settings.blocked.map((x) => `<span class="chip">${esc(x)}<button data-unblock="${esc(x)}" title="Sperre aufheben">×</button></span>`).join('') || '<span class="muted">keine</span>'}</div>
      </section>
      <section class="card">
        <h2>Daten aufräumen</h2>
        <form class="row" id="cleanForm">
          <label>Tage behalten<input type="number" name="keep" min="1" max="3650" value="90" required></label>
          <button class="danger">Ältere Tage löschen (alle Ticker)</button>
        </form>
        <p class="muted" style="margin:10px 0 0;font-size:12px">Der heutige Tag bleibt immer. Gelöschte Tage sind weg.</p>
      </section>
      <section class="card">
        <h2>Ticker <span class="muted">(${tickers.length})</span></h2>
        <div class="tbl cards"><table>
          <thead><tr><th>Ticker</th><th>Zuletzt gespeichert</th><th class="num">Tage</th><th class="num hide-sm">Kontrakte</th><th class="num hide-sm">Put/Call (OI)</th><th class="num">Größe</th><th></th></tr></thead>
          <tbody>${tickers.map((t) => `<tr data-t="${esc(t.ticker)}">
            <td class="title">${esc(t.ticker)}${settings.blocked.includes(t.ticker) ? '<span class="tag bad">gesperrt</span>' : ''}</td>
            <td data-l="Zuletzt gespeichert">${fresh(t)}</td>
            <td class="num" data-l="Tage" title="${esc(t.first || '')} – ${esc(t.last || '')}">${t.days}</td>
            <td class="num hide-sm" data-l="Kontrakte">${t.contracts?.toLocaleString('de-DE') ?? '–'}</td>
            <td class="num hide-sm" data-l="Put/Call (OI)" title="${esc(t.pcr?.oi?.date || '')}">${pcr(t.pcr)}</td>
            <td class="num" data-l="Größe">${fmtBytes(t.bytes)}</td>
            <td class="actions">${settings.blocked.includes(t.ticker) ? '' : '<button class="small" data-block>Sperren</button>'}<button class="small danger" data-clean>Aufräumen</button></td>
          </tr>`).join('')}</tbody>
        </table></div>
      </section>`;

    document.getElementById('reload').onclick = () => show('collector', true);
    document.getElementById('runNow').onclick = () => act(() => call('POST', '/api/admin/collector/run'), 'Runde gestartet – läuft im Hintergrund');
    const ef = document.getElementById('extraForm');
    ef.onsubmit = (e) => {
      e.preventDefault();
      const sym = ef.sym.value.trim().toUpperCase();
      if (sym) act(() => call('POST', '/api/admin/collector/settings', { addExtra: sym }), `${sym} wird ab der nächsten Runde gesammelt`);
    };
    main.onclick = async (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.rmExtra) return act(() => call('POST', '/api/admin/collector/settings', { removeExtra: b.dataset.rmExtra }), `${b.dataset.rmExtra} entfernt`);
      if (b.dataset.unblock) return act(() => call('POST', '/api/admin/collector/settings', { unblock: b.dataset.unblock }), `Sperre für ${b.dataset.unblock} aufgehoben`);
      const t = b.closest('tr')?.dataset.t;
      if (t && b.hasAttribute('data-block')) return act(() => call('POST', '/api/admin/collector/settings', { block: t }), `${t} gesperrt – wird nicht mehr gesammelt (Daten bleiben)`);
      if (t && b.hasAttribute('data-clean')) {
        const v = await ask({ title: `${t} aufräumen`, text: 'Tagesdateien löschen, die älter sind als:', fields: [{ name: 'keep', label: 'Tage behalten', type: 'number', check: (x) => (!(Number(x) >= 1) ? 'Mindestens 1 Tag' : '') }], confirm: 'Löschen', danger: true });
        if (v) act(() => call('POST', '/api/admin/collector/cleanup', { keepDays: Number(v.keep), ticker: t }), (r) => `${r.files} Datei(en) gelöscht (${fmtBytes(r.bytes)})`);
      }
    };
    document.getElementById('cleanForm').onsubmit = async (e) => {
      e.preventDefault();
      const keep = Number(e.target.keep.value);
      const v = await ask({ title: 'Alte Optionsdaten löschen?', text: `Bei allen Tickern werden alle Tage gelöscht, die älter als ${keep} Tage sind. Das lässt sich nicht rückgängig machen.`, confirm: 'Endgültig löschen', danger: true });
      if (v) act(() => call('POST', '/api/admin/collector/cleanup', { keepDays: keep }), (r) => `${r.files} Datei(en) gelöscht (${fmtBytes(r.bytes)})`);
    };
    refreshTimer = setInterval(() => document.visibilityState === 'visible' && !dlg.open && show('collector', true), 30_000);
  },

  // ---------------------------------------------------------------- Kerzen-Sammler
  async candles() {
    const { status: st, symbols } = await call('GET', '/api/admin/candles');
    const off = !st.startedAt;
    const state = off ? '<span class="warn-text">abgeschaltet</span>'
      : st.lowDisk ? '<span class="bad-text">zu wenig Speicherplatz – speichert nichts</span>'
        : st.running ? '<span class="ok-text">sammelt gerade …</span>'
          : '<span class="ok-text">bereit</span>';
    const total = symbols.reduce((a, s) => a + s.bytes, 0);
    const bars = symbols.reduce((a, s) => a + s.bars, 0);
    const num = (n) => (n || 0).toLocaleString('de-DE');
    const day = (sec, time = false) => (sec ? new Date(sec * 1000).toLocaleString('de-DE', time ? { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' } : { day: '2-digit', month: '2-digit', year: 'numeric' }) : '–');
    const TFL = { 1: '1 Min', 3: '3 Min', 5: '5 Min', 15: '15 Min', 30: '30 Min', 45: '45 Min', 60: '1 Std', 120: '2 Std', 180: '3 Std', 240: '4 Std', D: 'Tag', W: 'Woche', M: 'Monat' };
    const SES = { regular: 'normal', extended: 'vor-/nachbörslich', '24h': '24 h' };
    const since = (s, tf) => day(s.tfs.find((x) => x.tf === tf)?.first);
    const detail = (s) => `<tr class="cd-detail" hidden><td colspan="8"><div class="tbl"><table>
      <thead><tr><th>Zeiteinheit</th><th class="num">Kerzen</th><th>von</th><th>bis</th><th>zuletzt geholt</th></tr></thead>
      <tbody>${s.tfs.map((x) => `<tr><td>${TFL[x.tf.split("@")[0]] || esc(x.tf)}${x.tf.includes("@") ? ' <span class="muted">normale Börsenzeit</span>' : ""}</td><td class="num">${x.unsupported ? '<span class="tag">gibt es nicht</span>' : num(x.n)}</td>` +
        `<td data-to="${day(x.last, !/^[DWM]$/.test(x.tf))}">${day(x.first, !/^[DWM]$/.test(x.tf))}</td><td>${day(x.last, !/^[DWM]$/.test(x.tf))}</td><td>${x.fetched ? ago(x.fetched) : '–'}</td></tr>`).join('')}</tbody>
    </table></div></td></tr>`;
    main.innerHTML = `
      <section class="card">
        <h2>Kerzen-Sammler <span class="sp"></span>
          <button class="small" id="reload">Aktualisieren</button>
          <button class="small primary" id="runNow"${off || st.running ? ' disabled' : ''}>Jetzt sammeln</button></h2>
        <div class="grid">
          ${kv('Status', state)}
          ${kv('Letzte Runde', st.lastRun ? `${ago(st.lastRun)} <span class="muted">(${fmtDur(st.lastDuration)})</span>` : '–')}
          ${kv('Nächste Runde', st.nextRun && !off ? (st.running ? 'läuft' : st.nextRun > Date.now() ? 'in ' + fmtDur(st.nextRun - Date.now()) : 'jetzt') : '–')}
          ${kv('Symbole', `${symbols.filter((s) => s.watched).length} beobachtet <span class="muted">(${symbols.length} gespeichert)</span>`)}
          ${kv('Kerzen gespeichert', num(bars))}
          ${kv('Gespeichert', fmtBytes(total))}
          ${kv('Freier Platz', `<span class="${st.free < st.minFree * 2 ? 'warn-text' : ''}">${fmtBytes(st.free)}</span> <span class="muted">(Stopp unter ${fmtBytes(st.minFree)})</span>`)}
          ${kv('Seit Start', `${num(st.fetches)} Abrufe · ${num(st.newBars)} neue Kerzen` + (st.splits ? ` · ${st.splits} Splits` : '') + (st.gaps ? ` · <span class="warn-text">${st.gaps} ${st.gaps === 1 ? "Lücke" : "Lücken"}</span>` : ''))}
        </div>
        ${st.lastError ? `<p class="bad-text" style="margin:14px 0 0">Letzter Fehler: ${esc(st.lastError)}</p>` : ''}
        <p class="muted" style="margin:14px 0 0;font-size:12px">Alle Zeiteinheiten (1 Min bis Monat) aller Watchlist-Symbole. Der Chart zeigt diese Kerzen automatisch, wo TradingView nicht weiter zurückreicht. Ordner: ${esc(st.dir)}</p>
      </section>
      <section class="card">
        <h2>Symbole <span class="muted">(${symbols.length})</span></h2>
        <p class="muted" style="margin:0 0 12px">Zeile anklicken: alle Zeiteinheiten.</p>
        <div class="tbl cards"><table>
          <thead><tr><th>Symbol</th><th class="hide-sm">Handelszeit</th><th class="num">Kerzen</th><th>1 Min ab</th><th class="hide-sm">1 Std ab</th><th class="hide-sm">Tag ab</th><th>Zuletzt geholt</th><th class="num">Größe</th></tr></thead>
          <tbody>${symbols.map((s) => `<tr class="cd-row" style="cursor:pointer">
            <td class="title">${esc(s.symbol)}${s.watched ? '' : '<span class="tag">nicht mehr beobachtet</span>'}<span class="chev">›</span></td>
            <td class="hide-sm" data-l="Handelszeit">${esc(SES[s.session] || s.session)}</td>
            <td class="num" data-l="Kerzen">${num(s.bars)}</td>
            <td data-l="1 Min ab">${since(s, '1')}</td>
            <td class="hide-sm" data-l="1 Std ab">${since(s, '60')}</td>
            <td class="hide-sm" data-l="Tag ab">${since(s, 'D')}</td>
            <td data-l="Zuletzt geholt">${s.fetched ? ago(s.fetched) : '–'}</td>
            <td class="num" data-l="Größe">${fmtBytes(s.bytes)}</td>
          </tr>${detail(s)}`).join('')}</tbody>
        </table></div>
      </section>`;
    document.getElementById('reload').onclick = () => show('candles', true);
    document.getElementById('runNow').onclick = () => act(() => call('POST', '/api/admin/candles/run'), 'Runde gestartet – läuft im Hintergrund');
    const open = new Set();
    main.onclick = (e) => {
      const row = e.target.closest('tr.cd-row');
      if (!row) return;
      const d = row.nextElementSibling;
      d.hidden = !d.hidden;
      row.classList.toggle('open', !d.hidden);
      const sym = row.cells[0].firstChild.textContent;
      d.hidden ? open.delete(sym) : open.add(sym);
    };
    // automatisch aktualisieren, aber nicht, solange Einzelheiten aufgeklappt sind
    refreshTimer = setInterval(() => document.visibilityState === 'visible' && !dlg.open && !open.size && show('candles', true), 30_000);
  },

  // ---------------------------------------------------------------- Caches
  async caches() {
    const c = await call('GET', '/api/admin/caches');
    main.innerHTML = `
      <section class="card">
        <h2>Caches</h2>
        <div class="tbl cards"><table>
          <thead><tr><th>Cache</th><th class="num">Inhalt</th><th></th></tr></thead>
          <tbody>
            <tr><td class="title">Firmen-Logos<div class="muted" style="font-size:12px">werden beim nächsten Aufruf neu von TradingView geladen</div></td>
              <td class="num" data-l="Inhalt">${c.logos.files} Dateien · ${fmtBytes(c.logos.bytes)}</td>
              <td class="actions"><button class="small" data-clear="logos">Leeren</button></td></tr>
            <tr><td class="title">Elliott-Ergebnisse (Arbeitsspeicher)<div class="muted" style="font-size:12px">fertige Analysen; werden bei Bedarf neu berechnet</div></td>
              <td class="num" data-l="Inhalt">${c.elliott.entries} Einträge</td>
              <td class="actions"><button class="small" data-clear="elliott">Leeren</button></td></tr>
            <tr><td class="title">IV-Historie<div class="muted" style="font-size:12px">kein Cache: gesammelte Werte für den IV-Rang – wird nicht gelöscht</div></td>
              <td class="num" data-l="Inhalt">${c.ivHistory.files} Dateien · ${fmtBytes(c.ivHistory.bytes)}</td>
              <td></td></tr>
          </tbody>
        </table></div>
      </section>`;
    main.onclick = (e) => {
      const b = e.target.closest('button[data-clear]');
      if (b) act(() => call('POST', '/api/admin/caches/clear', { cache: b.dataset.clear }), 'Cache geleert');
    };
  },
};

// ==================================================================== Start
(async () => {
  try {
    const r = await fetch('/api/auth/me', { headers: { 'X-FV': '1' } });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return (main.innerHTML = '<div class="center">Nicht angemeldet. <a href="/" style="color:inherit">Zur Anmeldung</a></div>');
    if (!j.admin) return (main.innerHTML = '<div class="center">Kein Zugriff – dieses Konto ist kein Admin.</div>');
    me = j.user;
  } catch {
    return (main.innerHTML = '<div class="center">Server nicht erreichbar.</div>');
  }
  document.getElementById('me').textContent = 'Angemeldet als ' + me;
  tabs.hidden = false;
  const want = location.hash.slice(1);
  show(VIEWS[want] ? want : 'users');
  // Zurück/Vor im Browser oder Adresse mit anderem #Reiter
  addEventListener('hashchange', () => {
    const h = location.hash.slice(1);
    if (VIEWS[h] && h !== tab) show(h);
  });
})();

function userRow(u) {
  const self = u.name.toLowerCase() === me.toLowerCase();
  const disSelf = (why) => (self ? ` disabled title="${why}"` : '');
  return `<tr data-name="${esc(u.name)}">
    <td class="title">${esc(u.name)}${u.admin ? '<span class="tag ok">Admin</span>' : ''}${self ? '<span class="tag">du</span>' : ''}${u.online ? `<span class="tag ok" title="${u.online} Fenster offen">online</span>` : ''}${u.passkeys ? `<span class="tag" title="Anmeldung mit Face ID / Passkey eingerichtet (${u.passkeys})">Passkey${u.passkeys > 1 ? ' ×' + u.passkeys : ''}</span>` : ''}</td>
    <td class="hide-sm muted" data-l="Erstellt">${fmtDate(u.created)}</td>
    <td class="num" data-l="Sitzungen">${u.sessions}</td>
    <td class="num hide-sm" data-l="Speicher" title="Daten ${fmtBytes(u.dataBytes)} · Hintergrund ${fmtBytes(u.mediaBytes)}">${fmtBytes(u.dataBytes + u.mediaBytes)}</td>
    <td class="actions">
      <button class="small" data-act="pw">Passwort</button>
      <button class="small" data-act="logout"${u.sessions ? '' : ' disabled'} title="${self ? 'Alle anderen Sitzungen beenden' : 'Überall abmelden'}">Abmelden</button>
      <button class="small" data-act="role" data-admin="${u.admin ? 1 : 0}"${disSelf('Eigene Rechte nicht änderbar')}>${u.admin ? 'Admin entziehen' : 'Zum Admin'}</button>
      <button class="small danger" data-act="del"${disSelf('Eigenes Konto nicht löschbar')}>Löschen</button>
    </td>
  </tr>`;
}
