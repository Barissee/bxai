// Einstellungsdialog mit Reitern (Eingaben / Stil / Koordinaten / Sichtbarkeit) für Zeichnungen und Indikatoren.
// Änderungen wirken sofort als Vorschau; „Abbrechen“ (oder ✕, Esc, Klick daneben) nimmt sie zurück, „OK“ übernimmt.
import { $, escapeHtml, setupDialog } from './util.js';
import { t } from './i18n.js';
import { openColorPicker, parseColor, formatColor, closeColorPicker } from './colorpicker.js';

/** Farbfeld: Knopf mit Farbe (öffnet die Palette) + verstecktes Feld mit dem Wert. */
const colorField = (name, v, id = '') => {
  const val = escapeHtml(normColor(v));
  return `<button type="button" class="cp-btn"${id ? ` id="${id}"` : ''} data-cp="${escapeHtml(name)}" style="--c:${val}" title="${escapeHtml(t('Farbe'))}"></button><input type="hidden" name="${escapeHtml(name)}" value="${val}">`;
};
const normColor = (v) => {
  if (!v) return '#787b86';
  const { hex, a } = parseColor(v);
  return formatColor(hex, a);
};

/**
 * Feldtypen: number, select, bool, color, text, textarea, width (1–4 px), linestyle (durchgezogen/gestrichelt/gepunktet),
 * line (Stärke + Linienart in einem Knopf mit Vorschau: key = Stärke, styleKey/style = Linienart),
 * levels ([{ v, color, on }] als Tabelle), points ([{ time (UTC-Sek.), price }]), heading (Zwischenüberschrift),
 * note (kleiner Hinweis mit Link: label, href), status (leere Zeile für eine Meldung),
 * table (Tabelle zum Ausfüllen, value = [[Text, …], …]), art (Bild zur Auswahl: show(value) -> HTML, open(Knopf, value) -> Promise),
 * row ({ label, fields: [...], check?: bool-Feld } mehrere Felder in einer Zeile; mit check steht ein Haken vor dem Namen).
 * Handy: Vollbild; Auswahlfelder öffnen eine Liste von unten, die Vorlagen ein Menü hinter „○○○“.
 */
let session = null;
const dlg = setupDialog($('tabDialog'), () => {
  // geschlossen ohne OK: Vorschau zurücknehmen
  const s = session;
  session = null;
  closeColorPicker();
  closePops();
  if (s && !s.done) s.onCancel?.();
});

const LINESTYLES = [['solid', '───'], ['dashed', '- - -'], ['dotted', '·····']];
const CHEV = '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 6l4 4 4-4"/></svg>';
const DOTS = '<svg viewBox="0 0 30 10" width="30" height="10" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true"><circle cx="5" cy="5" r="3"/><circle cx="15" cy="5" r="3"/><circle cx="25" cy="5" r="3"/></svg>';
/** Linie als kleines Bild (Stärke w px, Art st). */
const lineSvg = (w, st) => `<svg viewBox="0 0 60 12" width="60" height="12" aria-hidden="true"><line x1="3" y1="6" x2="57" y2="6" stroke="currentColor" stroke-width="${w}"` +
  `${st === 'dashed' ? ' stroke-dasharray="7 4"' : st === 'dotted' ? ` stroke-dasharray="0.1 ${Math.max(3, w * 2)}" stroke-linecap="round"` : ''}/></svg>`;
/** Auswahlfeld; am Handy statt der Systemauswahl ein Knopf, der eine Liste von unten öffnet. */
const selectHtml = (id, name, options, v) => {
  const cur = options.find(([o]) => String(o) === String(v));
  return `<span class="td-sel"><select id="${id}" name="${name}">${options.map(([o, l]) => `<option value="${escapeHtml(String(o))}"${String(v) === String(o) ? ' selected' : ''}>${escapeHtml(l)}</option>`).join('')}</select>` +
    `<button type="button" class="td-selbtn" data-sel="${name}"><span>${escapeHtml(cur ? cur[1] : '')}</span>${CHEV}</button></span>`;
};

function fieldHtml(f, v, prefix = '') {
  const name = escapeHtml(prefix + f.key);
  const id = 'td_' + name.replace(/[^\w-]/g, '_');
  const lab = f.label ? `<label for="${id}">${escapeHtml(f.label)}</label>` : '';
  switch (f.type) {
    case 'heading':
      return `<div class="td-head">${escapeHtml(f.label)}</div>`;
    case 'note':
      return `<a class="td-note" href="${escapeHtml(f.href)}" target="_blank" rel="noopener">${escapeHtml(f.label)}</a>`;
    case 'bool':
      return `<label class="td-check"><input type="checkbox" id="${id}" name="${name}"${v ? ' checked' : ''}> ${escapeHtml(f.label)}</label>`;
    case 'select':
      return lab + selectHtml(id, name, f.options, v);
    case 'color':
      return `${lab}<span class="cp-wrap">${colorField(prefix + f.key, v, id)}</span>`;
    case 'width':
      return lab + selectHtml(id, name, [1, 2, 3, 4].map((w) => [w, w + ' px']), Number(v));
    case 'linestyle':
      return lab + selectHtml(id, name, LINESTYLES, v);
    case 'line': {
      const w = Number(v) || 2, st = f.style || 'solid', sk = escapeHtml(prefix + f.styleKey);
      return `${lab}<span class="td-linewrap"><button type="button" class="td-line" id="${id}" data-line="${name}" data-skey="${sk}" title="${escapeHtml(t('Linie'))}">${lineSvg(w, st)}</button>` +
        `<input type="hidden" name="${name}" value="${w}"><input type="hidden" name="${sk}" value="${escapeHtml(st)}"></span>`;
    }
    case 'text':
      return `${lab}<input type="text" id="${id}" name="${name}" value="${escapeHtml(v ?? '')}"${f.placeholder ? ` placeholder="${escapeHtml(f.placeholder)}"` : ''}${/link/i.test(f.key) ? ' inputmode="url" autocapitalize="off" autocorrect="off" spellcheck="false"' : ''}>`;
    case 'status':
      return '<div class="td-status" role="status"></div>';
    case 'art':
      return `${lab}<span class="td-artwrap"><button type="button" class="td-art" id="${id}" data-art="${name}">${f.show(v) || '–'}</button><input type="hidden" name="${name}" value="${escapeHtml(v ?? '')}"></span>`;
    case 'table':
      return `<div class="td-table" data-table="${name}">${tableHtml(v)}</div>`;
    case 'file':
      return `${lab}<label class="td-file"><input type="file" id="${id}" name="${name}" accept="${escapeHtml(f.accept || '')}">` +
        `<span class="btn">${escapeHtml(t('Datei wählen …'))}</span><span class="td-file-name">${escapeHtml(v || t('keine Datei'))}</span></label>`;
    case 'textarea':
      return `${lab}<textarea id="${id}" name="${name}" rows="3">${escapeHtml(v ?? '')}</textarea>`;
    case 'row': {
      // mit check: Haken vor dem Namen (z. B. „☐ Welle“), rechts die übrigen Felder
      const head = f.check
        ? `<label class="td-check td-rowcheck"><input type="checkbox" name="${escapeHtml(prefix + f.check.key)}"${f.check.value ? ' checked' : ''}> ${escapeHtml(f.label || '')}</label>`
        : `<label>${escapeHtml(f.label || '')}</label>`;
      return `${head}<div class="td-row">${f.fields.map((g) => fieldHtml({ ...g, label: '' }, g.value, prefix)).join('')}</div>`;
    }
    case 'levels':
      return `<div class="td-levels">${(v || [])
        .map((lv, i) => `<label class="td-lv"><input type="checkbox" name="${name}.${i}.on"${lv.on !== false ? ' checked' : ''}>` +
          `<input type="number" name="${name}.${i}.v" value="${lv.v}" step="any"${f.fixedValues ? ' readonly' : ''}>` +
          colorField(`${prefix + f.key}.${i}.color`, lv.color) + '</label>')
        .join('')}</div>`;
    case 'points':
      return (v || [])
        .map((p, i) => `<label>${escapeHtml(t('Punkt {n}', { n: i + 1 }))}</label><div class="td-row">` +
          `<input type="number" name="${name}.${i}.price" value="${p.price}" step="any" title="${escapeHtml(t('Preis'))}">` +
          `<input type="datetime-local" name="${name}.${i}.time" value="${toLocalInput(p.time)}" title="${escapeHtml(t('Zeit (UTC)'))}"></div>`)
        .join('');
    default:
      return `${lab}<input type="number" id="${id}" name="${name}" value="${v ?? ''}" min="${f.min ?? ''}" max="${f.max ?? ''}" step="${f.step ?? 'any'}">`;
  }
}

const MAX_ROWS = 40, MAX_COLS = 12;
function tableHtml(v) {
  const rows = v?.length ? v : [['']];
  const btn = (act, label, off) => `<button type="button" class="btn" data-cells="${act}"${off ? ' disabled' : ''}>${escapeHtml(label)}</button>`;
  return `<div class="td-tscroll"><table>${rows.map((row, r) => `<tr>${row.map((c, i) => `<td><input type="text" data-r="${r}" data-c="${i}" value="${escapeHtml(c)}"></td>`).join('')}</tr>`).join('')}</table></div>` +
    `<div class="td-tbtns">${btn('row+', t('+ Zeile'), rows.length >= MAX_ROWS)}${btn('row-', t('− Zeile'), rows.length < 2)}${btn('col+', t('+ Spalte'), rows[0].length >= MAX_COLS)}${btn('col-', t('− Spalte'), rows[0].length < 2)}</div>`;
}
const readTable = (el) => {
  const out = [];
  for (const i of el.querySelectorAll('input[data-r]')) (out[i.dataset.r] ||= [])[i.dataset.c] = i.value;
  return out;
};
/** Tabelle neu aufbauen (Zeile/Spalte dazu oder weg, eingefügte Zellen) und die Vorschau anstoßen. */
function setTable(el, cells) {
  const n = Math.min(MAX_COLS, Math.max(...cells.map((r) => r.length)));
  el.innerHTML = tableHtml(cells.slice(0, MAX_ROWS).map((r) => Array.from({ length: n }, (_, i) => r[i] ?? '')));
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

/**
 * Zahl in den erlaubten Bereich bringen (bei ganzen Schritten auf eine ganze Zahl). Das macht die Seite selbst statt der
 * Browser: der sperrt sonst bei „21“ und Schritt 5 den OK-Knopf, bei einem Feld in einem anderen Reiter ohne jeden Hinweis.
 */
const inRange = (f, n) => Math.min(f.max ?? Infinity, Math.max(f.min ?? -Infinity, Number.isInteger(f.step) ? Math.round(n) : n));

/** Alle Felder eines Reiters lesen. */
function readFields(form, fields, out) {
  for (const f of fields) {
    if (f.type === 'heading' || f.type === 'note' || f.type === 'status') continue;
    if (f.type === 'table') {
      const el = form.querySelector(`[data-table="${f.key}"]`);
      if (el) out[f.key] = readTable(el);
      continue;
    }
    if (f.type === 'row') {
      if (f.check) readFields(form, [{ ...f.check, type: 'bool' }], out);
      readFields(form, f.fields, out);
      continue;
    }
    if (f.type === 'line') {
      out[f.key] = Number(form.elements[f.key]?.value) || f.value;
      out[f.styleKey] = form.elements[f.styleKey]?.value || f.style;
      continue;
    }
    const el = form.elements[f.key];
    if (f.type === 'levels') {
      out[f.key] = (f.value || []).map((lv, i) => ({
        ...lv,
        on: form.elements[`${f.key}.${i}.on`].checked,
        v: Number(form.elements[`${f.key}.${i}.v`].value),
        color: form.elements[`${f.key}.${i}.color`].value,
      }));
    } else if (f.type === 'points') {
      out[f.key] = (f.value || []).map((p, i) => {
        const price = Number(form.elements[`${f.key}.${i}.price`].value);
        const shown = form.elements[`${f.key}.${i}.time`].value; // zeigt nur ganze Minuten – ungeändert bleibt die genaue Zeit
        const time = shown === toLocalInput(p.time) ? p.time : fromLocalInput(shown);
        return { ...p, time: Number.isFinite(time) ? time : p.time, price: Number.isFinite(price) ? price : p.price };
      });
    } else if (!el) continue;
    else if (f.type === 'bool') out[f.key] = el.checked;
    else if (f.type === 'file') out[f.key] = el.files?.[0] || null;
    else if (f.type === 'number' || f.type === 'width' || f.type === undefined) out[f.key] = el.value === '' ? f.value : inRange(f, Number(el.value));
    else out[f.key] = el.value;
  }
  return out;
}

/**
 * Dialog öffnen.
 * opts: { title, tabs: [{ id, label, fields }], onChange(values), onOk(values), onCancel(), templates: [{ id, label }], onTemplate(id) }
 * Jedes Feld trägt seinen Startwert in `value`.
 */
export function openTabDialog(opts) {
  if (session) {
    const s = session;
    session = null;
    if (!s.done) s.onCancel?.();
  }
  session = { ...opts, done: false };
  $('tabTitle').textContent = opts.title;
  const form = $('tabForm');
  form.noValidate = true; // siehe inRange
  const tabs = opts.tabs.filter((tb) => tb.fields.length);
  const cur = tabs.find((tb) => tb.id === opts.tab) || tabs[0];
  form.innerHTML =
    `<div class="td-tabs" role="tablist">${tabs.map((tb) => `<button type="button" role="tab" data-tab="${tb.id}" class="${tb === cur ? 'active' : ''}">${escapeHtml(tb.label)}</button>`).join('')}</div>` +
    tabs.map((tb) => `<div class="td-panel" data-panel="${tb.id}"${tb === cur ? '' : ' hidden'}>${tb.fields.map((f) => fieldHtml(f, f.value)).join('')}</div>`).join('') +
    `<div class="td-foot">${opts.templates?.length ? `<button type="button" class="btn td-more" title="${escapeHtml(t('Vorlage'))}"><span class="td-more-dots">${DOTS}</span><span class="td-more-txt">${escapeHtml(t('Vorlage'))}</span>${CHEV}</button>` : '<span></span>'}` +
    `<span class="grow"></span><button type="button" class="btn" data-cancel>${escapeHtml(t('Abbrechen'))}</button><button type="submit" class="btn primary">OK</button></div>`;
  const read = () => {
    const out = {};
    for (const tb of tabs) readFields(form, tb.fields, out);
    return out;
  };
  form.querySelector('.td-tabs').onclick = (e) => {
    const b = e.target.closest('[data-tab]');
    if (!b) return;
    for (const x of form.querySelectorAll('[data-tab]')) x.classList.toggle('active', x === b);
    for (const p of form.querySelectorAll('[data-panel]')) p.hidden = p.dataset.panel !== b.dataset.tab;
  };
  const live = () => session?.onChange?.(read());
  form.oninput = live;
  /** Vorlage anwenden (baut den Dialog neu auf). */
  const useTemplate = (id) => {
    const s = session;
    if (!s || !id) return;
    s.done = true;
    s.onTemplate?.(id, read());
    if (session === s) {
      session = null;
      dlg.close();
    }
  };
  form.onchange = (e) => {
    if (e.target.tagName === 'SELECT') {
      // Knopf der Handy-Auswahl mitführen
      const txt = form.querySelector(`.td-selbtn[data-sel="${CSS.escape(e.target.name)}"] span`);
      if (txt) txt.textContent = e.target.selectedOptions[0]?.textContent || '';
    }
    if (e.target.type === 'file') {
      const nameEl = e.target.closest('.td-file')?.querySelector('.td-file-name');
      if (nameEl && e.target.files?.[0]) nameEl.textContent = e.target.files[0].name;
    }
    live();
  };
  form.querySelector('[data-cancel]').onclick = () => dlg.close();
  // Farbknöpfe: Palette öffnen, Wert ins versteckte Feld, Vorschau über das input-Ereignis
  form.onclick = (e) => {
    const more = e.target.closest('.td-more');
    if (more) return openPop(more, opts.templates.map((x) => `<button type="button" class="td-pop-item" data-tpl="${escapeHtml(x.id)}">${escapeHtml(x.label)}</button>`).join(''), 'td-pop-menu', (pop) => {
      pop.onclick = (ev) => {
        const it = ev.target.closest('[data-tpl]');
        if (!it) return;
        closePops();
        useTemplate(it.dataset.tpl);
      };
    }, true);
    const sel = e.target.closest('.td-selbtn');
    if (sel) return openSheet(form.elements[sel.dataset.sel]);
    const ln = e.target.closest('.td-line');
    if (ln) return openLinePop(ln, form);
    const cell = e.target.closest('[data-cells]');
    if (cell) { // Tabelle: Zeile oder Spalte dazu bzw. weg
      const el = cell.closest('.td-table'), v = readTable(el), act = cell.dataset.cells;
      if (act === 'row+') v.push(v[0].map(() => ''));
      else if (act === 'row-') v.pop();
      else for (const row of v) if (act === 'col+') row.push(''); else row.pop();
      return setTable(el, v);
    }
    const art = e.target.closest('.td-art');
    if (art) {
      const input = form.elements[art.dataset.art], f = tabs.flatMap((tb) => tb.fields).find((x) => x.key === art.dataset.art);
      return f.open(art, input.value).then((v) => {
        if (v == null || !input.isConnected) return;
        input.value = v;
        art.innerHTML = f.show(v) || '–';
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
    }
    const b = e.target.closest('.cp-btn');
    if (!b) return;
    const input = form.elements[b.dataset.cp];
    openColorPicker(b, input.value, (v) => {
      if (input.value === v) return;
      input.value = v;
      b.style.setProperty('--c', v);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
  };
  // Aus einer Tabellenkalkulation kopierte Zellen (Tabs, Zeilen) auf die Tabelle verteilen
  form.onpaste = (e) => {
    const at = e.target.closest('input[data-r]');
    const text = at && e.clipboardData?.getData('text/plain');
    if (!text || !/[\t\n]/.test(text.trimEnd())) return;
    e.preventDefault();
    const el = at.closest('.td-table'), v = readTable(el), r0 = Number(at.dataset.r), c0 = Number(at.dataset.c);
    text.trimEnd().split(/\r?\n/).forEach((l, r) => l.split('\t').forEach((s, c) => { ((v[r0 + r] ||= [])[c0 + c] = s.trim()); }));
    setTable(el, v.map((row) => Array.from(row, (s) => s ?? '')));
  };
  // Enter in einer Zelle geht eine Zeile tiefer, statt den Dialog zu schließen
  form.onkeydown = (e) => {
    const at = e.key === 'Enter' && e.target.closest('input[data-r]');
    if (!at) return;
    e.preventDefault();
    form.querySelector(`input[data-r="${Number(at.dataset.r) + 1}"][data-c="${at.dataset.c}"]`)?.focus();
  };
  form.onsubmit = (e) => {
    e.preventDefault();
    const s = session;
    s.done = true;
    s.onOk?.(read());
    dlg.close();
  };
  dlg.open();
  // erstes Feld fokussieren – nur mit Maus (am Handy ginge sonst gleich die Tastatur auf)
  if (matchMedia('(pointer: fine)').matches) setTimeout(() => form.querySelector('.td-panel:not([hidden]) input:not([type="hidden"]), .td-panel:not([hidden]) select')?.focus({ preventScroll: true }));
}

export const tabDialogOpen = () => !!session;

// ---------------------------------------------------------------- Kleine Fenster im Dialog
/** Menü/Auswahl neben einem Knopf (above: darüber, z. B. für den Knopf unten links). */
function openPop(anchor, html, cls, wire, above = false) {
  closePops();
  const pop = document.createElement('div');
  pop.className = 'td-pop ' + cls;
  pop.innerHTML = html;
  $('tabDialog').append(pop);
  const r = anchor.getBoundingClientRect(), pw = pop.offsetWidth, ph = pop.offsetHeight;
  pop.style.left = Math.max(8, Math.min(r.left, innerWidth - pw - 8)) + 'px';
  pop.style.top = Math.max(8, above ? r.top - ph - 6 : Math.min(r.bottom + 6, innerHeight - ph - 8)) + 'px';
  wire?.(pop);
  return pop;
}
/** Linie: Stärke (1–4 px) und Art wählen; wirkt sofort (Vorschau), Fenster bleibt offen bis daneben getippt wird. */
function openLinePop(btn, form) {
  const wIn = form.elements[btn.dataset.line], sIn = form.elements[btn.dataset.skey];
  const html = () => `<div class="td-pop-row">${[1, 2, 3, 4].map((w) => `<button type="button" data-w="${w}" class="${Number(wIn.value) === w ? 'active' : ''}" title="${w} px">${lineSvg(w, 'solid')}</button>`).join('')}</div>` +
    `<div class="td-pop-row">${LINESTYLES.map(([s]) => `<button type="button" data-s="${s}" class="${sIn.value === s ? 'active' : ''}">${lineSvg(Math.max(2, Number(wIn.value)), s)}</button>`).join('')}</div>`;
  openPop(btn, html(), 'td-pop-line', (pop) => {
    pop.onclick = (e) => {
      const b = e.target.closest('[data-w], [data-s]');
      if (!b) return;
      if (b.dataset.w) wIn.value = b.dataset.w;
      if (b.dataset.s) sIn.value = b.dataset.s;
      btn.innerHTML = lineSvg(Number(wIn.value), sIn.value);
      pop.innerHTML = html();
      wIn.dispatchEvent(new Event('input', { bubbles: true }));
    };
  });
}
/** Handy: Auswahlliste von unten (aktueller Eintrag hervorgehoben); Antippen wählt und schließt. */
function openSheet(select) {
  if (!select) return;
  closePops();
  const bg = document.createElement('div');
  bg.className = 'td-pop td-sheet-bg';
  const sheet = document.createElement('div');
  sheet.className = 'td-pop td-sheet';
  sheet.innerHTML = [...select.options].map((o) => `<button type="button" data-v="${escapeHtml(o.value)}" class="${o.value === select.value ? 'active' : ''}">${escapeHtml(o.textContent)}</button>`).join('');
  $('tabDialog').append(bg, sheet);
  sheet.querySelector('.active')?.scrollIntoView({ block: 'center' });
  bg.onclick = closePops;
  sheet.onclick = (e) => {
    const b = e.target.closest('[data-v]');
    if (!b) return;
    closePops();
    if (select.value === b.dataset.v) return;
    select.value = b.dataset.v;
    select.dispatchEvent(new Event('change', { bubbles: true }));
  };
}
function closePops() {
  for (const p of document.querySelectorAll('#tabDialog .td-pop')) p.remove();
}
// daneben tippen schließt Menü/Linienwahl; Esc schließt erst sie, dann den Dialog
document.addEventListener('pointerdown', (e) => {
  if (e.target.closest?.('.td-pop, .td-more, .td-line')) return;
  for (const p of document.querySelectorAll('#tabDialog .td-pop:not(.td-sheet):not(.td-sheet-bg)')) p.remove();
}, true);
$('tabDialog').addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || !document.querySelector('#tabDialog .td-pop')) return;
  e.stopPropagation();
  closePops();
}, true);

// ---------------------------------------------------------------- Hilfen
function toHex(c) {
  if (!c) return '#787b86';
  if (/^#[0-9a-f]{6}$/i.test(c)) return c;
  if (/^#[0-9a-f]{3}$/i.test(c)) return '#' + [...c.slice(1)].map((x) => x + x).join('');
  if (/^#[0-9a-f]{8}$/i.test(c)) return c.slice(0, 7);
  const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(c);
  return m ? '#' + [m[1], m[2], m[3]].map((x) => Number(x).toString(16).padStart(2, '0')).join('') : '#787b86';
}
const toLocalInput = (sec) => new Date(sec * 1000).toISOString().slice(0, 16); // als UTC angezeigt
const fromLocalInput = (s) => (s ? Math.round(Date.parse(s + 'Z') / 1000) : NaN);
