// Märkte › News: Schlagzeilen (TradingView-Newsfeed) nach Bereich, aus der Watchlist oder zum aktuellen Symbol.
// Uhrzeiten in der Systemzeit des Geräts. Die Bereiche (Aktien, Krypto …) kennt der Server erst ab der Fassung mit
// Kopfzeile X-FV-News – vorher gibt es nur „Alle“, Watchlist und Symbol.
import { store, escapeHtml } from './util.js';
import { t, locale, lang } from './i18n.js';
import { short } from './hub.js';

const CATS = [['base', 'Alle'], ['stock', 'Aktien'], ['crypto', 'Krypto'], ['forex', 'Forex'], ['economic', 'Wirtschaft'],
  ['index', 'Indizes'], ['futures', 'Futures'], ['bond', 'Anleihen'], ['etf', 'ETFs']];
const WATCH_MAX = 15; // so viele Watchlist-Symbole abfragen
const REFRESH_MS = 2 * 60_000;
let catsKnown = null; // Server kennt Bereiche? (null = noch nicht gefragt)

/** Nur echte Webadressen als Link (kein „javascript:“ o. Ä. aus fremden Nachrichtendaten). */
const linkOk = (u) => /^https?:\/\//i.test(u || '');

async function getNews(params) {
  const q = new URLSearchParams({ lang, ...params });
  const r = await fetch('/api/news?' + q);
  const j = await r.json().catch(() => ({ error: r.statusText }));
  if (!r.ok) throw new Error(j.error || r.statusText);
  if (catsKnown === null) catsKnown = r.headers.get('X-FV-News') === 'categories';
  // nichts in der eigenen Sprache: englische Schlagzeilen
  if (!j.length && lang !== 'en') return getNews({ ...params, lang: 'en' });
  return j;
}

/** Einige Abrufe gleichzeitig (höchstens n). */
async function pool(items, n, fn) {
  const out = [];
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) {
      const k = i++;
      out[k] = await fn(items[k]).catch(() => []);
    }
  }));
  return out;
}

/** ctx: { symbol(), watchSymbols() }, nav: { load(symbol) } */
export function renderNews(root, nav, ctx) {
  const st = { feed: 'base', q: '', ...store.get('hub.news', {}) };
  const save = () => store.set('hub.news', { feed: st.feed });
  let seq = 0, list = null, loadedAt = 0, timer = null;

  root.innerHTML = `<div class="hub-page nw-page">
    <div class="hub-bar"><div class="chips" id="nwFeeds"></div></div>
    <div class="hub-bar"><input type="search" id="nwFilter" class="nw-filter" placeholder="${escapeHtml(t('Schlagzeilen filtern …'))}" autocomplete="off">
      <span class="grow"></span><button type="button" class="btn" id="nwReload">${escapeHtml(t('Aktualisieren'))}</button></div>
    <div class="hub-meta" id="nwMeta"></div>
    <div id="nwBody"></div>
  </div>`;
  const $ = (id) => root.querySelector('#' + id);
  $('nwFilter').value = st.q;

  const symNow = () => ctx.symbol?.() || '';
  const watch = () => [...new Set((ctx.watchSymbols?.() || []).filter((s) => typeof s === 'string' && s && !s.startsWith('###')).map((s) => s.toUpperCase()))];

  function renderFeeds() {
    const cats = catsKnown === false ? CATS.slice(0, 1) : CATS;
    const sym = symNow();
    const feeds = [...cats, ['watch', 'Watchlist'], ...(sym ? [['sym', short(sym)]] : [])];
    if (!feeds.some(([k]) => k === st.feed)) st.feed = 'base';
    $('nwFeeds').innerHTML = feeds.map(([k, l]) =>
      `<button type="button" data-feed="${k}" class="${k === st.feed ? 'active' : ''}">${escapeHtml(k === 'sym' ? l : t(l))}</button>`).join('');
  }

  async function load(quiet = false) {
    const id = ++seq;
    if (!quiet) {
      list = null;
      $('nwMeta').textContent = t('Lade …');
      $('nwBody').innerHTML = '';
    }
    let items;
    try {
      if (st.feed === 'watch') {
        const syms = watch().slice(0, WATCH_MAX);
        if (!syms.length) items = [];
        else {
          const seen = new Map();
          for (const l of await pool(syms, 5, (s) => getNews({ symbol: s }))) {
            for (const n of l) if (!seen.has(n.id || n.title)) seen.set(n.id || n.title, n);
          }
          items = [...seen.values()];
        }
      } else if (st.feed === 'sym') items = await getNews({ symbol: symNow() });
      else items = await getNews(st.feed === 'base' ? {} : { category: st.feed });
    } catch (e) {
      if (id === seq && !quiet) $('nwMeta').textContent = t('Fehler: {e}', { e: t(e.message) });
      return;
    }
    if (id !== seq) return;
    list = items.filter((n) => n.published > 0).sort((a, b) => b.published - a.published);
    loadedAt = Date.now();
    renderFeeds(); // erst jetzt bekannt, ob der Server Bereiche kennt
    render();
  }

  function render() {
    if (!list) return;
    const q = st.q.trim().toLowerCase();
    const shown = q ? list.filter((n) => `${n.title} ${n.source || ''} ${(n.symbols || []).join(' ')}`.toLowerCase().includes(q)) : list;
    const clock = (s) => new Date(s * 1000).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
    $('nwMeta').textContent = [
      t('{n} Schlagzeilen', { n: shown.length }),
      st.feed === 'watch' ? t('aus {n} Watchlist-Symbolen', { n: Math.min(WATCH_MAX, watch().length) }) : '',
      t('aktualisiert {t}', { t: clock(loadedAt / 1000) }),
      t('Quelle: TradingView'),
    ].filter(Boolean).join(' · ');
    if (!shown.length) {
      $('nwBody').innerHTML = `<div class="hub-meta">${escapeHtml(st.feed === 'watch' && !watch().length ? t('Die Watchlist ist leer') : t('Keine Nachrichten'))}</div>`;
      return;
    }
    // Tages-Überschriften in der Systemzeit
    const today = new Date().toDateString(), yest = new Date(Date.now() - 86_400_000).toDateString();
    const dayTxt = (d, s) => (d === today ? t('Heute') : d === yest ? t('Gestern')
      : new Date(s * 1000).toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }));
    const mine = st.feed === 'watch' ? new Set(watch()) : st.feed === 'sym' ? new Set([symNow().toUpperCase()]) : new Set();
    let prev = '';
    const html = [];
    for (const n of shown) {
      const d = new Date(n.published * 1000).toDateString();
      if (d !== prev) {
        if (prev) html.push('</ul>');
        html.push(`<h3 class="nw-day">${escapeHtml(dayTxt(d, n.published))}</h3><ul class="rs-news nw-list">`);
        prev = d;
      }
      // Watchlist/Symbol: die eigenen Symbole zuerst
      const syms = (n.symbols || []).slice().sort((a, b) => mine.has(b) - mine.has(a)).slice(0, 5);
      html.push(`<li><span class="when">${escapeHtml(clock(n.published))}</span><span class="src">${escapeHtml(n.source || '')}</span>` +
        (linkOk(n.link) ? `<a href="${escapeHtml(n.link)}" target="_blank" rel="noopener noreferrer">${escapeHtml(n.title)}</a>` : `<span class="ttl">${escapeHtml(n.title)}</span>`) +
        (syms.length ? `<span class="rel">${syms.map((s) => `<button type="button" data-rsym="${escapeHtml(s)}" class="${mine.has(s) ? 'mine' : ''}" title="${escapeHtml(t('Im Chart öffnen'))}">${escapeHtml(short(s))}</button>`).join('')}</span>` : '') +
        '</li>');
    }
    html.push('</ul>');
    $('nwBody').innerHTML = html.join('');
  }

  root.firstElementChild.addEventListener('click', (e) => {
    const f = e.target.closest('[data-feed]');
    if (f) {
      if (f.dataset.feed === st.feed) return;
      st.feed = f.dataset.feed;
      save();
      renderFeeds();
      return load();
    }
    const s = e.target.closest('[data-rsym]');
    if (s) return nav.load(s.dataset.rsym);
    if (e.target.closest('#nwReload')) load();
  });
  $('nwFilter').addEventListener('input', (e) => {
    st.q = e.target.value;
    render();
  });

  renderFeeds();
  load();
  timer = setInterval(() => { if (!document.hidden) load(true); }, REFRESH_MS);
  return () => { seq++; clearInterval(timer); };
}
