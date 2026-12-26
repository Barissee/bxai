// Farbwähler: fertige Palette (Grautöne, Grundfarben, hellere und dunklere Stufen), eigene Farben (+)
// und Deckkraft. Werte: '#rrggbb' oder mit Deckkraft '#rrggbbaa'.
import { store, escapeHtml } from './util.js';
import { t } from './i18n.js';

const GREYS = ['#ffffff', '#ebebeb', '#d6d6d6', '#bfbfbf', '#a8a8a8', '#8f8f8f', '#757575', '#5c5c5c', '#434343', '#000000'];
const BASE = ['#f23645', '#ff9800', '#ffeb3b', '#4caf50', '#089981', '#00bcd4', '#2962ff', '#673ab7', '#9c27b0', '#e91e63'];

const toRgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const toHex2 = (n) => Math.round(Math.max(0, Math.min(255, n))).toString(16).padStart(2, '0');
const mix = (hex, to, k) => '#' + toRgb(hex).map((c) => toHex2(c + (to - c) * k)).join('');
// Zeilen: drei hellere Stufen, Grundfarbe ist oben, dann drei dunklere
const ROWS = [
  BASE.map((c) => mix(c, 255, 0.8)), BASE.map((c) => mix(c, 255, 0.6)), BASE.map((c) => mix(c, 255, 0.4)), BASE.map((c) => mix(c, 255, 0.2)),
  BASE.map((c) => mix(c, 0, 0.25)), BASE.map((c) => mix(c, 0, 0.45)),
];

/** Beliebige CSS-Farbe -> { hex: '#rrggbb', a: 0–100 } */
export function parseColor(v) {
  const s = String(v || '').trim();
  let m = /^#([0-9a-f]{3})$/i.exec(s);
  if (m) return { hex: '#' + [...m[1]].map((x) => x + x).join('').toLowerCase(), a: 100 };
  m = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(s);
  if (m) return { hex: '#' + m[1].toLowerCase(), a: m[2] ? Math.round((parseInt(m[2], 16) / 255) * 100) : 100 };
  m = /^rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)(?:[,\s/]+([\d.]+%?))?\s*\)$/i.exec(s);
  if (m) {
    let a = m[4] == null ? 1 : m[4].endsWith('%') ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
    return { hex: '#' + [m[1], m[2], m[3]].map((x) => toHex2(+x)).join(''), a: Math.round(a * 100) };
  }
  return { hex: '#787b86', a: 100 };
}
/** { hex, a } -> '#rrggbb' bzw. '#rrggbbaa' */
export const formatColor = (hex, a) => (a >= 100 ? hex : hex + toHex2((Math.max(0, a) / 100) * 255));

let pop = null, session = null;
function ensurePop() {
  if (pop) return pop;
  pop = document.createElement('div');
  pop.className = 'cp-pop';
  pop.hidden = true;
  document.body.append(pop);
  // nicht schließen, wenn innerhalb geklickt wird
  pop.addEventListener('pointerdown', (e) => e.stopPropagation());
  pop.addEventListener('click', (e) => {
    const sw = e.target.closest('[data-c]');
    if (sw) {
      session.hex = sw.dataset.c;
      emit(false);
      return render();
    }
    if (e.target.closest('[data-add]')) pop.querySelector('.cp-native').click();
  });
  pop.addEventListener('input', (e) => {
    if (e.target.classList.contains('cp-native')) {
      session.hex = e.target.value.toLowerCase();
      emit(false);
      render(true);
    } else if (e.target.name === 'op' || e.target.name === 'opn') {
      session.a = Math.max(0, Math.min(100, Number(e.target.value) || 0));
      const other = pop.querySelector(e.target.name === 'op' ? '[name=opn]' : '[name=op]');
      other.value = session.a;
      pop.querySelector('.cp-op').style.setProperty('--c', session.hex);
      emit(false);
    }
  });
  pop.addEventListener('change', (e) => {
    if (!e.target.classList.contains('cp-native')) return;
    // eigene Farbe merken (höchstens 10)
    const list = store.get('customColors', []).filter((c) => c !== session.hex);
    list.unshift(session.hex);
    store.set('customColors', list.slice(0, 10));
    render();
  });
  document.addEventListener('pointerdown', (e) => {
    if (!pop.hidden && !e.target.closest('.cp-pop') && e.target !== session?.anchor) close();
  }, true);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !pop.hidden) {
      e.stopImmediatePropagation();
      close();
    }
  }, true);
  window.addEventListener('resize', () => close());
  return pop;
}

function emit(final) {
  session?.onPick(formatColor(session.hex, session.a), final);
}

function render(keepNative) {
  const s = session;
  const sw = (c) => `<button type="button" class="cp-sw${c === s.hex ? ' on' : ''}" data-c="${c}" style="background:${c}" title="${c}"></button>`;
  const custom = store.get('customColors', []);
  if (keepNative) return; // natives Farbfeld offen lassen
  pop.innerHTML =
    `<div class="cp-grid">${GREYS.map(sw).join('')}</div>` +
    `<div class="cp-grid cp-base">${BASE.map(sw).join('')}</div>` +
    `<div class="cp-grid">${ROWS.flat().map(sw).join('')}</div>` +
    `<div class="cp-sep"></div>` +
    `<div class="cp-grid cp-custom">${custom.map(sw).join('')}<button type="button" class="cp-add" data-add title="${escapeHtml(t('Eigene Farbe'))}">+</button>` +
    `<input type="color" class="cp-native" value="${s.hex}" tabindex="-1"></div>` +
    (s.alpha !== false
      ? `<div class="cp-oplabel">${escapeHtml(t('Deckkraft'))}</div><div class="cp-oprow"><input type="range" class="cp-op" name="op" min="0" max="100" value="${s.a}" style="--c:${s.hex}">` +
        `<label class="cp-opn"><input type="number" name="opn" min="0" max="100" value="${s.a}">%</label></div>`
      : '');
}

/**
 * Farbwähler an einem Element öffnen.
 * onPick(wert, final): bei jeder Änderung (Vorschau); final=true beim Schließen.
 * opts.alpha=false blendet die Deckkraft aus.
 */
export function openColorPicker(anchor, value, onPick, opts = {}) {
  ensurePop();
  if (session && session.anchor === anchor && !pop.hidden) return close();
  close();
  const { hex, a } = parseColor(value);
  session = { anchor, hex, a: opts.alpha === false ? 100 : a, onPick, alpha: opts.alpha };
  render();
  pop.hidden = false;
  const r = anchor.getBoundingClientRect();
  const w = pop.offsetWidth, h = pop.offsetHeight;
  let x = r.left, y = r.bottom + 6;
  if (x + w > innerWidth - 8) x = innerWidth - w - 8;
  if (y + h > innerHeight - 8) y = Math.max(8, r.top - h - 6);
  pop.style.left = Math.max(8, x) + 'px';
  pop.style.top = y + 'px';
}

export function closeColorPicker() { close(); }
function close() {
  if (!pop || pop.hidden) return;
  pop.hidden = true;
  const s = session;
  session = null;
  if (s) s.onPick(formatColor(s.hex, s.a), true);
}

/** Hintergrund eines Farbknopfs (mit Schachbrett für Deckkraft). */
export const swatchStyle = (v) => `--c:${escapeHtml(v || '#787b86')}`;
