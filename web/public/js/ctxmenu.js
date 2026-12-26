// Kontextmenü wie in iOS (langes Drücken): Hintergrund unscharf, die gedrückte Zeile hebt sich als Vorschau ab,
// darunter (oder darüber, wenn unten kein Platz ist) ein Menü. Antippen daneben schließt.
// items: wie bei openMenu ({ id, label, header, disabled, active, danger, icon }); onPick(item).
import { escapeHtml as esc } from './util.js';

let open = null; // { close }

const CHECK = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';

export function contextMenu(row, items, onPick) {
  open?.close(true);
  const r = row.getBoundingClientRect();
  const root = document.createElement('div');
  root.className = 'm-ctx';
  // Vorschau: Kopie der Zeile an derselben Stelle, leicht angehoben – in einer Kopie ihrer Liste (gleiche Stile)
  const li = row.cloneNode(true);
  li.removeAttribute('id');
  li.classList.remove('active', 'sw-open', 'wl-lift');
  li.classList.add('m-ctx-row');
  li.style.transform = '';
  li.style.transition = '';
  const parent = row.parentElement;
  const pv = document.createElement(parent?.tagName || 'div');
  pv.className = (parent?.className || '').replace(/wl-holding/, '') + ' m-ctx-wrap';
  pv.append(li);
  pv.style.cssText = `left:${r.left}px;top:${r.top}px;width:${r.width}px`;
  const list = document.createElement('div');
  list.className = 'm-ctx-menu';
  list.innerHTML = items.map((it, i) => {
    // Abschnitt: dicker Trenner, mit Titel (klein, grau) wenn einer da ist
    if (it.header) return i ? `<div class="m-ctx-sep"></div>${it.header.trim() ? `<div class="m-ctx-head">${esc(it.header)}</div>` : ''}` : '';
    return `<button type="button" data-i="${i}" class="${it.danger ? 'danger' : ''}"${it.disabled ? ' disabled' : ''}>`
      + `<span>${esc(it.label)}</span>${it.active ? CHECK : it.icon || ''}</button>`;
  }).join('');
  root.append(pv, list);
  document.body.append(root);

  // Menü unter die Zeile; reicht der Platz nicht, darüber; zur Not die Zeile mitsamt Menü hochschieben
  const mh = list.offsetHeight, gap = 10, vh = innerHeight, pad = 12;
  let top = r.bottom + gap, shift = 0, origin = 'top';
  if (top + mh > vh - pad) {
    if (r.top - gap - mh >= pad + 40) { top = r.top - gap - mh; origin = 'bottom'; }
    else { shift = Math.min(r.top - pad - 40, top + mh - (vh - pad)); top -= shift; }
  }
  if (shift) pv.style.top = `${r.top - shift}px`;
  const left = Math.max(pad, Math.min(r.left + 8, innerWidth - list.offsetWidth - pad));
  list.style.left = `${left}px`;
  list.style.top = `${Math.max(pad, top)}px`;
  list.style.transformOrigin = `${origin === 'top' ? 'top' : 'bottom'} left`;
  requestAnimationFrame(() => root.classList.add('in'));

  function close(now = false) {
    if (open?.close !== close) return;
    open = null;
    root.classList.remove('in');
    root.classList.add('out');
    setTimeout(() => root.remove(), now ? 0 : 260);
  }
  root.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-i]');
    if (b && !b.disabled) {
      close();
      onPick(items[Number(b.dataset.i)]);
    } else if (!e.target.closest('.m-ctx-menu')) close();
  });
  open = { close };
  return { close, el: root };
}

/** Ist gerade ein Kontextmenü offen? */
export const contextMenuOpen = () => !!open;
