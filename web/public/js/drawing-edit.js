// Bedienung rund um Notizen, Bilder und freies Zeichnen (die Zeichnungen selbst: drawings.js):
// Texteditor über dem Chart, Auswahl von Emojis, Stickern und Icons, Bild vom Gerät (verkleinert),
// Knopf „Fertig“ für Pinsel und Linienzüge, Inhalt eines X-Posts laden.
import { $, store, phoneMq, escapeHtml, haptic } from './util.js';
import { t } from './i18n.js';
import { notify } from './boot.js';
import { ICONS, STICKERS, EMOJIS, iconSvg, stickerSvg } from './artlib.js';
import { imageKey } from './notetools.js';

const fingers = () => matchMedia('(pointer: coarse)').matches;

// ---------------------------------------------------------------- Text eingeben
let note = null; // offener Editor
/**
 * Mehrzeiliges Textfeld neben einer Notiz (Handy: oben im Chart, die Tastatur verdeckt den unteren Teil).
 * place() liefert den Kasten der Zeichnung { x0, y0, x1, y1 } in Pixeln von area; onInput bekommt jeden Stand (Vorschau),
 * onDone(ok, text) kommt genau einmal: ok = false nach Esc. Liefert { close(ok) }.
 */
export function openNote({ area, chart, place, value, placeholder, onInput, onDone }) {
  note?.close(true);
  const el = document.createElement('div');
  el.className = 'note-edit';
  el.innerHTML = `<textarea rows="1" maxlength="2000" enterkeyhint="${fingers() ? 'enter' : 'done'}" placeholder="${escapeHtml(placeholder)}"></textarea>` +
    `<div class="note-foot"><span>${escapeHtml(fingers() ? '' : t('Enter: fertig · Umschalt+Enter: neue Zeile'))}</span><button type="button" class="btn primary">${escapeHtml(t('Fertig'))}</button></div>`;
  const inp = el.querySelector('textarea');
  inp.value = value;
  area.append(el);
  const fit = () => {
    inp.style.height = 'auto';
    inp.style.height = Math.min(inp.scrollHeight + 2, 168) + 'px';
    if (phoneMq.matches) return void (el.style.left = el.style.top = '');
    const b = place(), W = area.clientWidth, H = area.clientHeight, w = el.offsetWidth, h = el.offsetHeight;
    if (!b) return;
    const under = b.y1 + 14 + h < H - 30;
    el.style.left = Math.max(8, Math.min((b.x0 + b.x1 - w) / 2, W - w - 8)) + 'px';
    el.style.top = Math.max(8, Math.min(under ? b.y1 + 14 : b.y0 - 14 - h, H - h - 8)) + 'px';
  };
  const close = (ok) => {
    if (note !== me) return;
    note = null;
    document.removeEventListener('pointerdown', outside, true);
    const text = inp.value.replace(/\s+$/, '');
    el.remove();
    onDone(ok, text);
  };
  const me = { close };
  // Tipp in den Chart beendet den Editor in drawings.js (#onDown), damit dort nichts Neues entsteht
  const outside = (e) => { if (!el.contains(e.target) && !chart.contains(e.target)) close(true); };
  document.addEventListener('pointerdown', outside, true);
  inp.addEventListener('input', () => {
    onInput(inp.value);
    fit();
  });
  inp.addEventListener('keydown', (e) => {
    e.stopPropagation(); // Tasten gehören dem Text, nicht dem Chart
    if (e.isComposing) return;
    if (e.key === 'Escape' || (e.key === 'Enter' && !e.shiftKey && !fingers())) {
      e.preventDefault();
      close(e.key !== 'Escape');
    }
  });
  // nur wenn wirklich etwas anderes den Fokus bekommt – nicht beim Wechsel in ein anderes Fenster (z. B. zum Kopieren)
  inp.addEventListener('blur', () => setTimeout(() => { if (document.hasFocus() && document.activeElement !== inp && !el.contains(document.activeElement) && !fingers()) close(true); }));
  const done = el.querySelector('button');
  done.addEventListener('pointerdown', (e) => e.preventDefault()); // Fokus (und Tastatur) erst beim Schließen verlieren
  done.addEventListener('click', () => close(true));
  note = me;
  fit();
  inp.focus({ preventScroll: true });
  inp.setSelectionRange(inp.value.length, inp.value.length);
  // Der auslösende Klick kann den Fokus gleich wieder wegnehmen
  setTimeout(() => { if (note === me && document.activeElement !== inp) inp.focus({ preventScroll: true }); });
  return me;
}

// ---------------------------------------------------------------- Auswahl: Emoji, Sticker, Icon
let pick = null; // offene Auswahl: { close(value) }
const SETS = {
  emoji: () => EMOJIS,
  sticker: () => STICKERS,
  icon: () => ICONS.map(([name, set]) => [name, Object.keys(set)]),
};
const known = (kind, v) => SETS[kind]().some(([, list]) => list.includes(v));
export const artHtml = (kind, v) => (kind === 'emoji' ? `<b>${escapeHtml(v)}</b>` : kind === 'icon' ? iconSvg(v) : stickerSvg(v));
/**
 * Fenster mit allen Emojis, Stickern oder Icons (Handy: Blatt von unten). Liefert ein Promise mit der Wahl oder null.
 * none: zusätzlicher Eintrag „Kein Emoji“ (liefert '').
 */
export function pickArt(kind, { anchor = null, current = null, none = false } = {}) {
  closeArt();
  return new Promise((done) => {
    const box = document.createElement('div');
    box.className = `menu draw-art art-${kind}`;
    const recent = store.get('artRecent', {})[kind]?.filter((v) => known(kind, v)) || [];
    const groups = [...(recent.length ? [['Zuletzt benutzt', recent]] : []), ...SETS[kind]()];
    box.innerHTML = `<div class="art-tabs">${groups.map(([name], i) => `<button type="button" data-tab="${i}">${escapeHtml(t(name))}</button>`).join('')}</div>` +
      `<div class="art-body">${none ? `<button type="button" class="art-none" data-v="">${escapeHtml(t('Kein Emoji'))}</button>` : ''}` +
      groups.map(([name, list], i) => `<h4 data-group="${i}">${escapeHtml(t(name))}</h4><div class="art-grid">${list.map((v) => `<button type="button" data-v="${escapeHtml(v)}"${v === current ? ' class="active"' : ''}>${artHtml(kind, v)}</button>`).join('')}</div>`).join('') + '</div>';
    document.body.append(box);
    if (!phoneMq.matches) {
      const r = anchor?.getBoundingClientRect(), w = box.offsetWidth, h = box.offsetHeight;
      const side = anchor?.closest('.toolbar'); // aus der Werkzeugleiste: rechts daneben, sonst darunter
      const x = !r ? (innerWidth - w) / 2 : side ? r.right + 14 : r.left, y = !r ? (innerHeight - h) / 2 : side ? r.top - 40 : r.bottom + 6;
      box.style.left = Math.max(8, Math.min(x, innerWidth - w - 8)) + 'px';
      box.style.top = Math.max(8, Math.min(y, innerHeight - h - 8)) + 'px';
    }
    const close = (v) => {
      if (pick !== me) return;
      pick = null;
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('keydown', keys, true);
      box.remove();
      if (v) {
        const all = store.get('artRecent', {});
        store.set('artRecent', { ...all, [kind]: [v, ...(all[kind] || []).filter((x) => x !== v)].slice(0, 16) });
      }
      done(v);
    };
    const me = { close };
    const outside = (e) => { if (!box.contains(e.target)) close(null); };
    const keys = (e) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      close(null);
    };
    pick = me;
    const body = box.querySelector('.art-body');
    box.addEventListener('click', (e) => {
      const b = e.target.closest('[data-v], [data-tab]');
      if (!b) return;
      if (b.dataset.tab == null) {
        haptic();
        return close(b.dataset.v);
      }
      const head = body.querySelector(`[data-group="${b.dataset.tab}"]`);
      body.scrollTo({ top: head.offsetTop - body.offsetTop, behavior: 'smooth' });
    });
    const mark = () => { // Reiter der Gruppe, die gerade oben steht
      const at = [...body.querySelectorAll('h4')].filter((h) => h.offsetTop - body.offsetTop <= body.scrollTop + 12).at(-1)?.dataset.group || '0';
      for (const b of box.querySelectorAll('[data-tab]')) b.classList.toggle('active', b.dataset.tab === at);
    };
    body.addEventListener('scroll', mark, { passive: true });
    mark();
    // erst nach dem auslösenden Klick zuhören
    setTimeout(() => {
      if (pick !== me) return;
      document.addEventListener('pointerdown', outside, true);
      document.addEventListener('keydown', keys, true);
    });
  });
}
export const closeArt = () => pick?.close(null);

// ---------------------------------------------------------------- Bild vom Gerät
const MAX_IMAGE = 170_000; // Zeichen als Text (rund 125 KB): Bilder liegen im Konto und gehen an alle Geräte
const MAX_IMAGES = 2_000_000; // alle Bilder zusammen: sie werden bei jedem Start der Seite mitgeladen
/** Bilddatei wählen, verkleinern und speichern: { img (Kennung), ratio, opts: { size } } oder null (abgebrochen). */
export function pickImage(room = 400) {
  return new Promise((done) => {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = 'image/*';
    inp.hidden = true;
    document.body.append(inp);
    const end = (v) => {
      inp.remove();
      done(v);
    };
    inp.addEventListener('cancel', () => end(null));
    inp.addEventListener('change', async () => {
      const file = inp.files?.[0];
      if (!file) return end(null);
      try {
        const full = () => store.keys('drawimg.').reduce((n, k) => n + (store.get(k, '')?.length || 0), 0) > MAX_IMAGES;
        if (full()) cleanImages(0); // gelöschte Bilder sofort wegräumen, sonst hilft Löschen erst am nächsten Tag
        if (full()) {
          notify(t('Zu viele Bilder auf den Charts – bitte erst einige löschen.'));
          return end(null);
        }
        const { src, w, h } = await shrink(file);
        const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
        store.set(imageKey(id), src);
        end({ img: id, ratio: +(h / w).toFixed(4), opts: { size: Math.round(Math.min(w, room * 0.5, (room * 0.5 * w) / h)) } });
      } catch {
        notify(t('Das Bild lässt sich nicht öffnen.'));
        end(null);
      }
    });
    inp.click();
  });
}
/** Bild verkleinern: höchstens 1000 px und MAX_IMAGE Zeichen; durchsichtige Bilder bleiben durchsichtig. */
async function shrink(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const w0 = img.naturalWidth || 512, h0 = img.naturalHeight || 512;
    const draw = (side) => {
      const k = Math.min(1, side / Math.max(w0, h0));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(w0 * k));
      c.height = Math.max(1, Math.round(h0 * k));
      const x = c.getContext('2d');
      x.imageSmoothingQuality = 'high';
      x.drawImage(img, 0, 0, c.width, c.height);
      return c;
    };
    const probe = draw(64), px = probe.getContext('2d').getImageData(0, 0, probe.width, probe.height).data;
    let clear = false;
    for (let i = 3; i < px.length && !clear; i += 4) clear = px[i] < 250;
    for (let side = 1000, q = 0.82; ; side *= 0.8, q = Math.max(0.6, q - 0.06)) {
      const c = draw(side);
      let src = c.toDataURL('image/webp', q);
      // Safari kann kein WebP schreiben (liefert PNG): dann JPEG, mit Durchsichtigkeit PNG
      if (!src.startsWith('data:image/webp') && !clear) src = c.toDataURL('image/jpeg', q);
      if (src.length <= MAX_IMAGE || side < 120) return { src, w: c.width, h: c.height };
    }
  } finally {
    URL.revokeObjectURL(url);
  }
}
/** Bilder ohne Zeichnung entfernen, wenn sie älter als age (ms) sind – bis dahin holt „Rückgängig“ eine gelöschte Bild-Zeichnung ganz zurück. */
export function cleanImages(age = 86400_000) {
  const all = store.keys('drawimg.');
  if (!all.length) return;
  const used = new Set();
  for (const k of store.keys('drawings2.')) for (const d of store.get(k, []) || []) if (d?.img) used.add(imageKey(d.img));
  for (const k of all) {
    const at = parseInt(k.slice(8, -5), 36);
    if (!used.has(k) && !(Date.now() - at < age)) store.set(k, null);
  }
}

// ---------------------------------------------------------------- Knopf „Fertig“
/** Pinsel und Linienzüge haben kein festes Ende: Hinweis und Knopf unten im Chart, solange gezeichnet wird. */
export function initDone(area, drawings) {
  const el = document.createElement('div');
  el.className = 'draw-done';
  el.hidden = true;
  el.innerHTML = `<span></span><button type="button" class="btn primary">${escapeHtml(t('Fertig'))}</button>`;
  area.append(el);
  el.querySelector('button').addEventListener('click', () => drawings.finish());
  const show = () => {
    const s = drawings.openEnd; // null | { hint }
    el.hidden = !s;
    if (!s) return;
    el.firstChild.textContent = s.hint;
    // über dem unteren Rand des Kursbereichs, über dem Hinweis fürs Zeichnen mit dem Finger und der Favoriten-Leiste
    const bar = area.querySelector('.m-favbar'), r = drawings.view.mainPaneRect();
    const base = area.clientHeight - r.h + (drawings.aim ? 48 : 12);
    el.style.bottom = Math.max(base, bar && bar.offsetHeight ? area.clientHeight - bar.offsetTop + 8 : 0) + 'px';
  };
  drawings.on('open-end', show);
  addEventListener('resize', show);
}

// ---------------------------------------------------------------- X-Post
export const X_LINK = /^https?:\/\/(?:www\.|mobile\.)?(?:x|twitter)\.com\/(\w{1,15})\/status\/(\d{1,20})/i;
/**
 * Einstellungen eines X-Posts: Sobald im Feld „Link“ ein Post steht, holt der Server Name, Text und Datum
 * (/api/xpost). Klappt das nicht, lassen sich die Felder von Hand ausfüllen.
 */
export function wireXPost() {
  const form = $('tabForm'), link = form.elements.link, status = form.querySelector('.td-status');
  if (!link || !status) return;
  let last = link.value.trim();
  const load = async () => {
    const url = link.value.trim();
    if (url === last) return;
    last = url;
    const m = X_LINK.exec(url);
    status.textContent = '';
    if (!m) return;
    status.textContent = t('Post wird geladen …');
    let post = null;
    try {
      const r = await fetch('/api/xpost?url=' + encodeURIComponent(url));
      if (r.ok) post = await r.json();
    } catch { /* kein Netz */ }
    if (!link.isConnected || link.value.trim() !== url) return; // inzwischen geschlossen oder anderer Link
    status.textContent = post?.text != null ? '' : t('Der Post lässt sich gerade nicht laden – bitte Name und Text selbst eintragen.');
    const put = (k, v) => { if (v) form.elements[k].value = v; };
    put('handle', post?.handle || m[1]);
    if (post) {
      put('author', post.author);
      put('text', post.text);
      put('when', post.date);
    }
    link.dispatchEvent(new Event('input', { bubbles: true })); // Vorschau
  };
  link.addEventListener('input', load);
}
