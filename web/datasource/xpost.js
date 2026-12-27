// Inhalt eines X-Posts (Name, Text, Datum) für die Zeichnung „X-Post“ (public/js/drawing-edit.js).
// Quelle: der öffentliche Einbettungs-Dienst von X (ohne Anmeldung). Gefragt wird nur, wenn jemand einen Link zu einem
// Post einfügt, und nur nach dieser Adresse: Nutzername und Nummer aus dem Link, sonst nichts.
const LINK = /^https?:\/\/(?:www\.|mobile\.)?(?:x|twitter)\.com\/(\w{1,15})\/status\/(\d{1,20})(?:[/?#]|$)/i;
const KEEP_MS = 6 * 3600_000, KEEP_MISS_MS = 10 * 60_000, MAX_KEPT = 500;
const kept = new Map(); // Nummer des Posts -> { until, post: Promise<Post | null> }

const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', mdash: '—', ndash: '–', hellip: '…' };
const code = (n) => (n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : '');
const plain = (html) => html
  .replace(/<br\s*\/?>/gi, '\n')
  .replace(/<[^>]*>/g, '')
  .replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|(\w{2,6}));/gi, (all, dec, hex, name) => (dec ? code(+dec) : hex ? code(parseInt(hex, 16)) : NAMED[name.toLowerCase()] ?? all));

/** Antwort des Dienstes -> { author, handle, text, date (JJJJ-MM-TT oder ''), url } */
export function readPost(j, user, url) {
  const html = String(j?.html || '');
  const text = plain(/<p\b[^>]*>([\s\S]*?)<\/p>/i.exec(html)?.[1] || '')
    .replace(/\s*\bpic\.(?:x|twitter)\.com\/\w+/gi, '') // Verweis auf ein angehängtes Bild
    .replace(/\n{3,}/g, '\n\n').trim().slice(0, 1000);
  const day = Date.parse(plain(/<a\b[^>]*>([^<]*)<\/a>\s*<\/blockquote>/i.exec(html)?.[1] || '') + ' UTC');
  return {
    author: String(j?.author_name || user).slice(0, 80),
    handle: /\/(\w{1,15})\/?$/.exec(String(j?.author_url || ''))?.[1] || user,
    text,
    date: Number.isFinite(day) ? new Date(day).toISOString().slice(0, 10) : '',
    url,
  };
}

async function load(user, id) {
  const url = `https://x.com/${user}/status/${id}`;
  const r = await fetch('https://publish.x.com/oembed?omit_script=1&dnt=true&lang=en&url=' + encodeURIComponent(url), { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(6000) });
  if (r.status === 404 || r.status === 403) return null; // gelöscht, privat oder gesperrt
  if (!r.ok) throw Object.assign(new Error('X antwortet gerade nicht'), { status: 502, code: 'HTTP_ERROR' });
  return readPost(await r.json(), user, url);
}

/** Post zu einem Link; null: kein Link zu einem Post, gelöscht oder nicht öffentlich. */
export async function xPost(link) {
  const m = LINK.exec(String(link || '').trim());
  if (!m) return null;
  const now = Date.now(), old = kept.get(m[2]);
  if (old && old.until > now) return old.post;
  const entry = { until: now + KEEP_MS, post: load(m[1], m[2]) };
  kept.set(m[2], entry);
  if (kept.size > MAX_KEPT) kept.delete(kept.keys().next().value);
  try {
    const post = await entry.post;
    if (!post) entry.until = now + KEEP_MISS_MS;
    return post;
  } catch (e) {
    kept.delete(m[2]); // nächster Versuch fragt neu
    throw e.status ? e : Object.assign(new Error('X antwortet gerade nicht'), { status: 502, code: 'HTTP_ERROR' });
  }
}
