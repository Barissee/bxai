// Elliott-Wellen-Analyse: ruft die Engine über /api/elliott auf und zeichnet das Ergebnis
// (Hauptwellen und Unterwellen) auf die Zeichenebene. Ergebnis und Status stehen in der Legende.
import { Emitter, store, escapeHtml, fmtNum, INTRADAY } from './util.js';
import { t, locale } from './i18n.js';
import { ELLIOTT_DEGREES } from './drawing-settings.js';

// Farben je Ebene (0 = Hauptwellen). Im Hell- und Dunkelmodus gut sichtbar.
// Unterwellen nicht grün/rot (sonst wie Kerzen), dünner – die Zeichenebene macht sie zusätzlich blasser.
const LEVEL_STYLE = [
  { color: '#ff9800', width: 2, style: 'circle', size: 13 },
  { color: '#5b9cf6', width: 1.3, style: 'paren', size: 11 },
  { color: '#b388ff', width: 1, style: 'plain', size: 10 },
  { color: '#90a4ae', width: 1, style: 'plain', size: 9 },
];

const WAVE_DE = {
  IMPULSE: t('Impuls'),
  LEADING_DIAGONAL: t('Führendes Diagonal'),
  ENDING_DIAGONAL: t('Endendes Diagonal'),
  CORRECTION: t('ABC-Korrektur'),
  TRIANGLE: t('Dreieck'),
  COMBINATION: t('Doppelkombi'),
  TRIPLE_COMBO: t('Dreifachkombi'),
};

export const ELLIOTT_DEFAULTS = { levels: 2, bars: 500, patterns: 'standard', showSub: true, subForecast: true, stopLevels: true, timeLevels: true };
export let MAX_BARS = 20000; // wie im Server (mit TradingView-Login mehr, siehe setMaxBars)
export const setMaxBars = (n) => { if (n >= 1000) MAX_BARS = n; };
const BAR_PRESETS = [200, 500, 1000, 2000, 5000];

// Welche Ziele der laufenden Wellen gezeigt werden: Preis (Fibonacci-Level), Zeit (Fibonacci-Zeitziele), beides oder keins
const SHOW_MODES = [['both', 'Preis + Zeit'], ['price', 'Nur Preis'], ['time', 'Nur Zeit'], ['none', 'Keine']];
export const showMode = (o) => (o.stopLevels ? (o.timeLevels ? 'both' : 'price') : o.timeLevels ? 'time' : 'none');
export const modeOpts = (m) => ({ stopLevels: m === 'both' || m === 'price', timeLevels: m === 'both' || m === 'time' });

/** Umschalter „Ziele anzeigen“ (Preis / Zeit) für Schnellmenü und Einstellungen. */
function showControlHtml(o, id) {
  const cur = showMode(o);
  return `<div class="ep-seg" role="radiogroup" aria-labelledby="${id}">` +
    SHOW_MODES.map(([v, l]) => `<label><input type="radio" name="show" value="${v}"${v === cur ? ' checked' : ''}><span>${t(l)}</span></label>`).join('') + '</div>';
}

/** Kerzenanzahl als Zahl (bars: Zahl oder 'all'). */
export const wantBars = (bars) => (bars === 'all' ? MAX_BARS : Number(bars) || ELLIOTT_DEFAULTS.bars);

export class Elliott extends Emitter {
  constructor(view, drawings) {
    super();
    this.view = view;
    this.drawings = drawings;
    this.enabled = store.get('elliott.on', false);
    this.visible = true;
    this.opts = { ...ELLIOTT_DEFAULTS, ...store.get('elliott.opts', {}) };
    this.fibOff = new Set(store.get('elliott.fibOff', [])); // einzeln ausgeblendete Fib-Werkzeuge
    this.result = null;
    this.error = null;
    this.busy = false;
    this.seq = 0;
    this.lastKey = '';
    /** Liefert true, wenn der Chart die Kurse um Dividenden bereinigt zeigt (die Analyse nutzt dann dieselben Kurse). */
    this.adjustDiv = () => false;
    /** Wird vor jeder Analyse mit der gewünschten Kerzenzahl aufgerufen (lädt ggf. Historie nach). */
    this.beforeRun = null;
    // Hauptwellen von Hand verschieben: Vorschau beim Ziehen, Neuberechnung durch die Engine beim Loslassen
    this.drag = null;
    drawings.on('waveDragStart', (ev) => this.#dragStart(ev.index));
    drawings.on('waveDrag', (ev) => this.#dragMove(ev));
    drawings.on('waveDrop', () => this.#dragDrop());
  }

  // ---------------------------------------------------------------- Feste (von Hand verschobene) Zählung
  /** Schlüssel der festen Zählung: je Symbol, Zeitrahmen und Handelssitzung. */
  #fixedKey() {
    return [this.view.symbol, this.view.tf, this.view.session || 'regular'].join('|');
  }
  /** Feste Zählung für den aktuellen Chart („WELLE:up|down:t0,t1,…“) oder null. */
  fixedSpec() {
    // Die Analyse ist fest (nichts lässt sich verschieben): alte, von Hand verschobene Zählungen nicht mehr nutzen –
    // sie passen oft nicht mehr zu den geladenen Kerzen („Wellenpunkt liegt außerhalb …“). Immer automatisch zählen.
    return null;
  }
  #setFixed(spec) {
    const all = store.get('elliott.fixed', {});
    const k = this.#fixedKey();
    delete all[k];
    if (spec) all[k] = spec;
    const keys = Object.keys(all);
    for (const old of keys.slice(0, Math.max(0, keys.length - 50))) delete all[old];
    store.set('elliott.fixed', all);
  }
  /** Zurück zur automatischen Zählung der Engine. */
  resetFixed() {
    this.#setFixed(null);
    if (this.enabled) this.run(true);
  }

  #dragStart(index) {
    const p = this.result?.pattern;
    if (!p || this.busy) return;
    const pts = p.points;
    this.drag = {
      index,
      orig: structuredClone(pts),
      up: pts.length >= 2 ? pts[1].price > pts[0].price : !!this.result.up,
    };
    this.#draw();
  }

  /** Punkt auf die Kerze unter der Maus setzen: Hoch bei Hochpunkten, Tief bei Tiefpunkten; Reihenfolge bleibt. */
  #dragMove({ time }) {
    const g = this.drag, p = this.result?.pattern;
    if (!g || !p) return;
    const bars = this.view.bars;
    if (!bars.length) return;
    const idxOf = (sec) => {
      let lo = 0, hi = bars.length - 1;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (bars[mid].time < sec) lo = mid + 1;
        else hi = mid;
      }
      return lo;
    };
    const i = g.index, o = g.orig;
    const prev = i > 0 ? idxOf(Math.round(o[i - 1].time / 1000)) + 1 : 0;
    const nextPt = o[i + 1] && !o[i + 1].projected ? o[i + 1] : null;
    const next = nextPt ? idxOf(Math.round(nextPt.time / 1000)) - 1 : bars.length - 1;
    if (next < prev) return;
    const k = Math.max(prev, Math.min(next, idxOf(time)));
    const top = (i % 2 === 1) === g.up;
    p.points[i] = { ...p.points[i], time: bars[k].time * 1000, price: top ? bars[k].high : bars[k].low };
    this.#draw(); // Fibonacci-Level und Stopp-Level sofort neu
  }

  #dragDrop() {
    const g = this.drag, p = this.result?.pattern;
    this.drag = null;
    if (!g || !p) return;
    const real = p.points.filter((x) => !x.projected);
    if (real[g.index]?.time === g.orig[g.index]?.time) return this.#draw(); // nichts verändert
    const wave = p.wave === 'COMBINATION' && real.length > 4 ? 'TRIPLE_COMBO' : p.wave;
    this.#setFixed(`${wave}:${g.up ? 'up' : 'down'}:${real.map((x) => x.time).join(',')}`);
    this.run(true); // Engine bewertet die neue Zählung, sucht Unterwellen und projiziert neu
  }

  /** Einschalten (falls nötig), analysieren und die ganze Zählung zeigen. */
  async analyzeNow(opts = {}) {
    this.opts = { ...this.opts, ...opts };
    store.set('elliott.opts', this.opts);
    if (!this.enabled) {
      this.enabled = true;
      store.set('elliott.on', true);
      this.visible = true;
      this.emit('state');
    }
    await this.run(true);
    this.fitToWaves();
  }

  setEnabled(on) {
    this.enabled = on;
    store.set('elliott.on', on);
    this.visible = true;
    if (on) this.run(true).then(() => this.fitToWaves()); // beim Einschalten ganze Zählung zeigen
    else this.clear();
    this.emit('state');
  }

  setOptions(opts) {
    this.opts = { ...this.opts, ...opts };
    store.set('elliott.opts', this.opts);
    if (this.enabled) this.run(true);
  }

  /** Nur Preis-, nur Zeit-, beide oder keine Ziele zeigen – ohne neue Analyse, nur neu zeichnen. */
  setShow(mode) {
    this.opts = { ...this.opts, ...modeOpts(mode) };
    store.set('elliott.opts', this.opts);
    if (this.result && this.enabled && this.visible) this.#drawFibs();
  }

  toggleVisible() {
    this.visible = !this.visible;
    this.#draw();
    this.#legend();
  }

  clear() {
    this.seq++;
    this.result = null;
    this.error = null;
    this.busy = false;
    this.drawings.setWaves(null);
    this.drawings.setAutoFibs(null);
    this.view.setExtraRow('elliott', null);
  }

  /** Analyse für das aktuelle Symbol/Zeitrahmen (force: auch wenn schon vorhanden). */
  async run(force = false) {
    if (!this.enabled || !this.view.symbol || !this.view.bars.length) return;
    const { symbol, tf } = this.view;
    const session = this.view.session || 'regular';
    const o = this.opts;
    const fixed = this.fixedSpec();
    const adjust = this.adjustDiv() ? 'dividends' : '';
    const key = [symbol, tf, session, adjust, o.levels, o.bars, o.patterns, fixed, this.view.bars.at(-1).time].join('|');
    if (!force && key === this.lastKey && (this.result || this.busy)) return;
    this.lastKey = key;
    const seq = ++this.seq;
    this.busy = true;
    this.error = null;
    this.#legend();
    try {
      if (this.beforeRun) {
        await this.beforeRun(wantBars(o.bars));
        if (seq !== this.seq) return;
      }
      const q = new URLSearchParams({ symbol, tf, session, bars: o.bars, levels: o.levels, patterns: o.patterns });
      if (fixed) q.set('fixed', fixed);
      if (adjust) q.set('adjust', adjust);
      const res = await fetch('/api/elliott?' + q);
      // Nicht blind res.json(): kommt eine Fehlerseite (z. B. von Cloudflare) statt JSON,
      // meldet Safari sonst nur „The string did not match the expected pattern“.
      const text = await res.text();
      let data;
      try {
        data = JSON.parse(text);
      } catch {
        throw new Error(`Server-Fehler ${res.status}` + (text && text.length < 120 ? ` (${text.trim()})` : ''));
      }
      if (seq !== this.seq) return;
      if (!res.ok) throw new Error(data.error || res.statusText);
      this.result = data;
    } catch (e) {
      if (seq !== this.seq) return;
      this.result = null;
      this.error = e.message;
    }
    this.busy = false;
    this.#draw();
    this.#legend();
    this.emit('result', this.result);
  }

  // ---------------------------------------------------------------- Zeichnen
  #draw() {
    const p = this.result?.pattern;
    if (!p || !this.visible) {
      this.drawings.setAutoFibs(null);
      return this.drawings.setWaves(null);
    }
    // Ebenen der Reihe nach (Breitensuche), damit höhere Ebenen ihre Punkte zuerst belegen.
    const byDepth = [];
    const collect = (pat, depth) => {
      if (depth > 0 && (!this.opts.showSub || this.drag)) return; // beim Ziehen passen die alten Unterwellen nicht mehr
      (byDepth[depth] ||= []).push(pat);
      for (const sub of pat.subwaves || []) collect(sub, depth + 1);
    };
    collect(p, 0);

    const keyOf = (pt) => pt.time + '|' + pt.price;
    const layers = [];
    byDepth.forEach((pats, depth) => {
      const st = LEVEL_STYLE[Math.min(depth, LEVEL_STYLE.length - 1)];
      for (const pat of pats) {
        const points = pat.points
          .map((pt, i) => ({ pt, i }))
          // Projektionen: Hauptwellen immer, Unterwellen je nach Einstellung; unmögliche Kurse (≤ 0) nie
          .filter(({ pt }) => !pt.projected || (pt.price > 0 && (depth === 0 || this.opts.subForecast)))
          .map(({ pt, i }) => ({
            editIndex: null, // Analyse ist fest: kein Punkt lässt sich verschieben (Wunsch des Nutzers)
            time: Math.round(pt.time / 1000),
            price: pt.price,
            projected: pt.projected,
            // Ursprung nur oben beschriften. Gemeinsame Punkte bekommen alle Zahlen (z. B. „5“ der Unterwelle und
            // „1“ der Hauptwelle): die Zeichenebene stapelt sie nach außen statt die tiefere wegzulassen
            label: pt.label === '0' && depth > 0 ? '' : pt.label,
            key: keyOf(pt),
          }));
        if (points.length > 1) {
          layers.push({ ...st, points, depth, editable: false });
        }
      }
    });
    layers.sort((a, b) => b.depth - a.depth); // Hauptwellen zuletzt = obenauf
    this.drawings.setWaves(layers);
    this.#drawFibs();
  }

  #drawFibs() {
    const list = [];
    if (this.opts.stopLevels) list.push(...fibTools(this).filter((f) => !this.fibOff.has(f.key)));
    if (this.opts.timeLevels) list.push(...timeTools(this).filter((f) => !this.fibOff.has(f.key)));
    this.drawings.setAutoFibs(list);
  }

  /** Fib-Werkzeug einer laufenden Welle ein- oder ausblenden (Schlüssel aus runningWaves). */
  toggleFib(key, on) {
    if (on) this.fibOff.delete(key);
    else this.fibOff.add(key);
    store.set('elliott.fibOff', [...this.fibOff].slice(-50));
    if (this.result && this.enabled && this.visible) this.#drawFibs();
  }

  /**
   * Prognose: alle projizierten Wellenpunkte der angezeigten Ebenen, zeitlich sortiert.
   * Fällt ein Punkt mehrerer Ebenen zusammen (z. B. Ende von (5) = Ende von ③), zählt die höchste Ebene;
   * die kleineren Wellen, die dort enden, stehen in `also`.
   */
  forecast() {
    const p = this.result?.pattern;
    if (!p) return [];
    const last = this.view.bars.at(-1)?.close;
    const byKey = new Map();
    const walk = (pat, depth) => {
      if (depth > 0 && (!this.opts.showSub || !this.opts.subForecast)) return;
      for (const pt of pat.points) {
        if (!pt.projected || pt.price <= 0) continue;
        const key = pt.time + '|' + pt.price;
        const hit = byKey.get(key);
        if (hit) hit.also.push({ depth, label: pt.label, degree: pat.degree });
        else byKey.set(key, { depth, label: pt.label, degree: pat.degree, wave: pat.wave, price: pt.price, time: pt.time, chg: last ? (pt.price / last - 1) * 100 : null, also: [] });
      }
      for (const sub of pat.subwaves || []) walk(sub, depth + 1);
    };
    walk(p, 0); // Breite zuerst wäre genauer, aber höhere Ebenen werden ohnehin zuerst besucht
    return [...byKey.values()].sort((a, b) => a.time - b.time || a.depth - b.depth);
  }

  /**
   * Die angezeigte Zählung als eigene Zeichnungen, wie mit den Elliott-Werkzeugen gezeichnet: je Muster jeder
   * angezeigten Ebene ein Wellenzug (Prognose gestrichelt), dazu die Fib-Werkzeuge der laufenden Wellen und
   * ihre Ungültigkeitsgrenzen. Ohne id – die vergibt die Zeichenebene. Unten liegen die Fibs, oben die Hauptwellen.
   */
  toDrawings() {
    const p = this.result?.pattern;
    if (!p) return [];
    const span = this.view.barStep();
    const byDepth = [];
    const collect = (pat, depth) => {
      if (depth > 0 && !this.opts.showSub) return;
      (byDepth[depth] ||= []).push(pat);
      for (const sub of pat.subwaves || []) collect(sub, depth + 1);
    };
    collect(p, 0);
    const keyOf = (x) => x.time + '|' + x.price;
    // gemeinsame Punkte: die Zahl der höchsten Ebene steht am Punkt, die der tieferen je eine Stufe weiter außen
    // (vorher entfielen sie – z. B. fehlte am Ende jeder Unterwelle die 5)
    const labeled = new Map(); // Punkt -> Anzahl Etiketten dort
    const waves = [];
    byDepth.forEach((pats, depth) => {
      const st = LEVEL_STYLE[Math.min(depth, LEVEL_STYLE.length - 1)];
      const mine = [];
      for (const pat of pats) {
        const pts = pat.points.filter((x) => !x.projected || (x.price > 0 && (depth === 0 || this.opts.subForecast)));
        if (pts.length < 2) continue;
        const labels = pts.map((x) => x.label || '');
        const shift = pts.map((x) => (x.label ? labeled.get(keyOf(x)) || 0 : 0));
        const proj = pts.findIndex((x) => x.projected);
        waves.push({
          depth,
          d: {
            type: WAVE_TOOL[pat.wave] || 'elliott5',
            points: pts.map((x) => ({ time: Math.round(x.time / 1000), price: x.price, span })),
            labels,
            ...(shift.some(Boolean) ? { labelShift: shift } : {}),
            ...(proj > 0 ? { projFrom: proj } : {}),
            color: st.color,
            width: Math.max(1, Math.round(st.width)),
            style: 'solid',
            opts: { degree: degreeKey(pat.degree, depth) },
          },
        });
        pts.forEach((x, i) => labels[i] && mine.push(keyOf(x)));
      }
      for (const k of mine) labeled.set(k, (labeled.get(k) || 0) + 1);
    });
    const out = [];
    if (this.opts.stopLevels) {
      for (const f of fibTools(this)) {
        if (this.fibOff.has(f.key)) continue;
        if (f.levels.length) out.push({
          type: f.kind === 'ext' ? 'fibext' : 'fib',
          points: f.anchors.map((a) => ({ ...a, span })),
          levels: f.levels.map((lv) => ({ v: lv.ratio, color: f.color, on: true })),
          color: f.color,
          width: 1,
          style: 'solid',
          ...(f.kind === 'ext' ? {} : { opts: { extendRight: true } }), // Level über die laufende Welle hinweg
        });
        // Ungültigkeitsgrenze: roter Strahl ab dem Start der laufenden Welle
        if (f.invalid) out.push({ type: 'hray', points: [{ time: f.anchors.at(-1).time, price: f.invalid.price, span }], color: '#f23645', width: 1, style: 'dashed' });
      }
    }
    if (this.opts.timeLevels) {
      // Zeitziele: je Bezugswelle eine trendbasierte Fib-Zeit (Bezugswelle Start→Ende, abgetragen ab dem Start der laufenden Welle)
      for (const f of timeTools(this)) {
        if (this.fibOff.has(f.key)) continue;
        for (const g of f.groups) out.push({
          type: 'fibtrendtime',
          points: g.anchors.map((a) => ({ ...a, span })),
          levels: [0, ...g.ratios].map((v) => ({ v, color: f.color, on: true })),
          color: f.color,
          width: 1,
          style: 'solid',
        });
      }
    }
    waves.sort((a, b) => b.depth - a.depth);
    return [...out, ...waves.map((w) => w.d)];
  }

  /** Sichtbaren Bereich so legen, dass die ganze Zählung (inkl. Projektion) zu sehen ist. */
  fitToWaves() {
    const pts = this.result?.pattern?.points;
    if (!pts?.length) return;
    const v = this.view;
    const from = v.timeToLogical(Math.round(pts[0].time / 1000));
    const lastReal = pts.filter((x) => !x.projected).at(-1) || pts.at(-1);
    const projEnd = pts.filter((x) => x.projected && x.price > 0).at(-1);
    const n = v.bars.length;
    let to = Math.max(n + 10, v.timeToLogical(Math.round(lastReal.time / 1000)) + 10);
    // Projektion höchstens ein Viertel der Zählung weit zeigen, damit die echten Kerzen sichtbar bleiben
    if (projEnd) to = Math.min(Math.max(to, v.timeToLogical(Math.round(projEnd.time / 1000)) + 5), n + 10 + (n - from) * 0.25);
    v.chart.timeScale().setVisibleLogicalRange({ from: from - Math.max(15, (to - from) * 0.06), to });
  }

  // ---------------------------------------------------------------- Legende
  #legend() {
    if (!this.enabled) return this.view.setExtraRow('elliott', null);
    const name = '<span style="color:#ff9800">Elliott</span>';
    const o = this.opts;
    let vals;
    if (this.busy) vals = t('analysiere …');
    else if (this.error) vals = `<b class="down">${escapeHtml(t(this.error))}</b>`;
    else if (!this.result?.pattern) vals = t('kein Muster gefunden');
    else {
      const p = this.result.pattern;
      const strength = p.strong ? `<b class="up">${t('stark')}</b>` : p.weak ? `<b class="down">${t('schwach')}</b>` : t('mittel');
      const subs = (p.subwaves || []).length;
      vals =
        `<b>${escapeHtml(WAVE_DE[p.wave] || p.label)}</b>${p.degree ? ' · ' + escapeHtml(p.degree) : ''}` +
        ` · ${t('Bewertung')} <b>${fmtNum(Math.max(0, p.normalized) * 100, 0)} %</b> · ${strength}` +
        (p.ruleBent ? ' · ' + t('Regel gebogen') : '') +
        (this.result.fixed ? ' · <b>' + t('von Hand angepasst') + '</b>' + (this.result.valid === false ? ' · <b class="down">' + t('Regel verletzt') + '</b>' : '') : '') +
        (subs ? ' · ' + t('{n} Unterwellen', { n: subs }) : '') +
        ' · ' + t(o.bars === 'all' ? 'alle {n} Kerzen' : '{n} Kerzen', { n: fmtNum(this.result.bars, 0) });
      // nächstes Kursziel (zeitlich als Erstes erwartet, noch nicht vorbei)
      const now = (this.view.bars.at(-1)?.time ?? 0) * 1000;
      const next = this.forecast().find((f) => f.time > now) || this.forecast()[0];
      if (next) {
        const cls = next.chg == null ? '' : next.chg >= 0 ? 'up' : 'down';
        vals += ` · ${t('Nächstes Ziel')} ${waveTag(next.depth, next.label)} <b class="${cls}">${fmtNum(next.price, this.view.precision)}${next.chg == null ? '' : ` (${next.chg >= 0 ? '+' : ''}${fmtNum(next.chg, 1)} %)`}</b> ${t('bis ca. {d}', { d: fmtWhen(next.time, this.view.tf) })}`;
      }
    }
    this.view.setExtraRow('elliott', { name, vals, visible: this.visible });
  }
}

// ---------------------------------------------------------------- Kerzen-Auswahl
/** Auswahl der Kerzenanzahl: Schnellwahl, eigene Zahl, „Alle“. */
export function barsControlHtml(bars, id = 'e_bars') {
  const all = bars === 'all';
  const chip = (v, label) =>
    `<button type="button" data-bars="${v}" class="${String(bars) === String(v) ? 'active' : ''}">${label}</button>`;
  return `
    <div class="bars-ctl">
      <div class="bars-chips">${BAR_PRESETS.map((n) => chip(n, fmtNum(n, 0))).join('')}${chip('all', t('Alle'))}</div>
      <div class="bars-input">
        <input id="${id}" name="bars" type="number" inputmode="numeric" min="50" max="${MAX_BARS}" step="50"
          value="${all ? '' : escapeHtml(String(bars))}" placeholder="${all ? t('alle verfügbaren') : t('Anzahl')}" data-all="${all}">
        <span>${t('{n} Kerzen', { n: '' }).trim()}</span>
      </div>
      <div class="bars-hint">${t('50 bis {max} eintippen oder „Alle“ für die ganze Historie', { max: fmtNum(MAX_BARS, 0) })}</div>
    </div>`;
}

/** Verknüpft Schnellwahl und Eingabefeld innerhalb von root. */
export function wireBarsControl(root) {
  const input = root.querySelector('.bars-ctl input');
  const chips = [...root.querySelectorAll('.bars-chips button')];
  const mark = () => {
    const v = input.dataset.all === 'true' ? 'all' : input.value;
    for (const c of chips) c.classList.toggle('active', c.dataset.bars === v);
  };
  for (const c of chips)
    c.addEventListener('click', () => {
      const all = c.dataset.bars === 'all';
      input.dataset.all = String(all);
      input.value = all ? '' : c.dataset.bars;
      input.placeholder = all ? t('alle verfügbaren') : t('Anzahl');
      mark();
    });
  input.addEventListener('focus', () => input.select()); // Tippen ersetzt die alte Zahl
  input.addEventListener('input', () => {
    input.dataset.all = 'false';
    input.placeholder = t('Anzahl');
    mark();
  });
  mark();
}

/** Liest die Auswahl: 'all' oder eine Zahl in den Grenzen. */
export function readBars(root) {
  const input = root.querySelector('.bars-ctl input');
  if (input.dataset.all === 'true') return 'all';
  const n = parseInt(input.value, 10);
  if (!Number.isFinite(n)) return ELLIOTT_DEFAULTS.bars;
  return Math.min(Math.max(n, 50), MAX_BARS);
}

/** Inhalt des Schnellmenüs am Elliott-Knopf. */
export function elliottPanelHtml(e, loaded) {
  const r = e.result;
  const fc = r?.pattern ? e.forecast() : [];
  const now = (e.view.bars.at(-1)?.time ?? 0) * 1000;
  const rows = fc
    .map((f) => {
      const cls = f.chg == null ? '' : f.chg >= 0 ? 'up' : 'down';
      const also = f.also.length ? `<span class="fc-also" title="${escapeHtml(t('Endet zugleich: {w}', { w: f.also.map((a) => a.label + ' ' + (a.degree || '')).join(', ') }))}">+${f.also.length}</span>` : '';
      return `<tr class="${f.time <= now ? 'due' : ''}"><td>${waveTag(f.depth, f.label)}${also}</td><td class="fc-deg">${escapeHtml(f.degree || '')}</td>` +
        `<td class="num">${fmtNum(f.price, e.view.precision)}</td><td class="num ${cls}">${f.chg == null ? '–' : (f.chg >= 0 ? '+' : '') + fmtNum(f.chg, 1) + ' %'}</td>` +
        `<td class="num">${f.time <= now ? t('fällig') : fmtWhen(f.time, e.view.tf)}</td></tr>`;
    })
    .join('');
  const table = !r?.pattern
    ? ''
    : fc.length
      ? `<div class="fc"><div class="fc-title">${t('Prognose')}</div><table class="fc-table"><thead><tr><th>${t('Welle')}</th><th>${t('Grad')}</th><th class="num">${t('Ziel')}</th><th class="num">${t('Abstand')}</th><th class="num">${t('bis ca.')}</th></tr></thead><tbody>${rows}</tbody></table>` +
        `<div class="fc-note">${t('Projektion der Engine aus den bisherigen Wellen – keine Garantie.')}</div></div>`
      : `<div class="fc"><div class="fc-note">${t('Keine Prognose: das gefundene Muster ist bereits abgeschlossen.')}</div></div>`;
  const last = r ? t('Letzte Analyse: {n} Kerzen in {s} s', { n: fmtNum(r.bars, 0), s: fmtNum((r.ms ?? 0) / 1000, 1) }) : t('Noch keine Analyse');
  return `
    <div class="ep-title">${t('Elliott-Wellen-Analyse')}</div>
    ${e.fixedSpec() ? `<div class="ep-fixed">${t('Zählung von Hand angepasst')}${r?.valid === false ? ` – <b class="down">${t('Regel verletzt')}</b>` : ''}<button type="button" class="btn small" data-unfix>${t('Automatisch zählen')}</button></div>` : ''}
    ${table}
    ${r?.pattern && (e.opts.stopLevels || e.opts.timeLevels) ? stopLevelsHtml(e) : ''}
    <form class="ep-form">
      <label for="ep_bars">${t('Wie viele Kerzen analysieren?')}</label>
      ${barsControlHtml(e.opts.bars, 'ep_bars')}
      <label id="ep_show">${t('Ziele anzeigen')}</label>
      ${showControlHtml(e.opts, 'ep_show')}
      <div class="ep-info">${t('Im Chart geladen: {n} Kerzen', { n: fmtNum(loaded, 0) })} · ${last}</div>
      <div class="actions">
        <button type="button" class="btn" data-more>${t('Weitere Einstellungen')}</button>
        ${e.enabled ? `<button type="button" class="btn" data-off>${t('Ausschalten')}</button>` : ''}
        ${r?.pattern ? `<button type="button" class="btn" data-todraw title="${escapeHtml(t('Alle Wellen, Fibonacci-Level und Grenzen als eigene Zeichnungen in den Chart legen – frei verschiebbar und im Konto gespeichert'))}">${t('Als Zeichnungen übernehmen')}</button>` : ''}
        <button type="submit" class="btn primary">${t('Analysieren')}</button>
      </div>
    </form>`;
}

/** Formular für die Einstellungen (wird im gemeinsamen Einstellungsdialog angezeigt). */
export function elliottSettingsHtml(o, canDraw = false) {
  const opt = (v, l, cur) => `<option value="${v}"${String(cur) === String(v) ? ' selected' : ''}>${l}</option>`;
  return `
    ${canDraw ? `<div class="ep-todraw"><button type="button" class="btn primary" data-todraw>${t('Als Zeichnungen übernehmen')}</button>` +
      `<div class="ep-info">${t('Legt alle Wellen (mit Unterwellen und Prognose), Fibonacci-Level und Grenzen als eigene Zeichnungen in den Chart. Du kannst sie verschieben und ändern; sie werden in deinem Konto gespeichert. Die automatische Analyse wird dabei ausgeschaltet.')}</div></div>` : ''}
    <label for="e_levels">${t('Ebenen (Unterwellen-Tiefe)')}</label>
    <select id="e_levels" name="levels">${[1, 2, 3, 4].map((n) => opt(n, String(n), o.levels)).join('')}${opt(18, t('alle'), o.levels)}</select>
    <label for="e_bars">${t('Kerzen für die Analyse')}</label>
    ${barsControlHtml(o.bars, 'e_bars')}
    <label for="e_patterns">${t('Gesuchte Muster')}</label>
    <select id="e_patterns" name="patterns">${opt('standard', t('Impuls + ABC'), o.patterns)}${opt('alle', t('Alle Muster'), o.patterns)}${opt('impuls', t('Nur Impulse'), o.patterns)}${opt('korrektur', t('Nur Korrekturen'), o.patterns)}</select>
    <label for="e_sub">${t('Unterwellen zeigen')}</label>
    <select id="e_sub" name="showSub">${opt('true', t('Ja'), o.showSub)}${opt('false', t('Nein'), o.showSub)}</select>
    <label for="e_subfc">${t('Prognose auch für Unterwellen')}</label>
    <select id="e_subfc" name="subForecast">${opt('true', t('Ja'), o.subForecast)}${opt('false', t('Nein'), o.subForecast)}</select>
    <label id="e_show">${t('Ziele der laufenden Wellen anzeigen (Fibonacci)')}</label>
    ${showControlHtml(o, 'e_show')}
    <div class="actions"><button type="button" class="btn" data-reset>${t('Standard')}</button><button type="submit" class="btn primary">OK</button></div>`;
}

// ---------------------------------------------------------------- Als Zeichnungen übernehmen
// Muster der Engine -> Elliott-Werkzeug (die Beschriftungen kommen aus der Zählung selbst)
const WAVE_TOOL = {
  IMPULSE: 'elliott5', LEADING_DIAGONAL: 'elliott5', ENDING_DIAGONAL: 'elliott5',
  CORRECTION: 'elliott3', TRIANGLE: 'elliottTri', COMBINATION: 'elliottWXY', TRIPLE_COMBO: 'elliottWXYXZ',
};
// ohne bekannten Grad: Schreibweise wie in der Analyse (Kreis, Klammer, schlicht …)
const DEPTH_DEGREE = ['primary', 'intermediate', 'minor', 'minuette'];
const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z]/g, '');
function degreeKey(degree, depth) {
  const hit = ELLIOTT_DEGREES.find(([k, l]) => norm(k) === norm(degree) || norm(l) === norm(degree));
  return hit ? hit[0] : DEPTH_DEGREE[Math.min(depth, DEPTH_DEGREE.length - 1)];
}

// ---------------------------------------------------------------- Hilfen für die Prognose
const LEVEL_COLORS = LEVEL_STYLE.map((s) => s.color);

/** Wellen-Etikett wie im Chart: Hauptwelle im Kreis, darunter (x), dann schlicht – in der Ebenenfarbe. */
function waveTag(depth, label) {
  const color = LEVEL_COLORS[Math.min(depth, LEVEL_COLORS.length - 1)];
  const text = depth === 1 ? `(${label})` : label;
  return `<span class="wave-tag${depth === 0 ? ' circle' : ''}" style="--c:${color}">${escapeHtml(text)}</span>`;
}

/** Zeitpunkt (ms) kurz: Datum; bei Intraday-Zeitrahmen mit Uhrzeit. */
function fmtWhen(ms, tf) {
  const d = new Date(ms);
  return INTRADAY.has(tf)
    ? d.toLocaleString(locale, { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
    : d.toLocaleDateString(locale, { day: '2-digit', month: '2-digit', year: '2-digit', timeZone: 'UTC' });
}

// ---------------------------------------------------------------- Mögliche Stopp-Level
// Übliche Fibonacci-Ziele je Welle (Elliott-Lehrbücher): [Bezugswelle, Verhältnisse]. Bezugswelle = Länge der Welle,
// die am Punkt mit diesem Etikett endet; '1+3' = Summe beider. Das Ziel liegt vom Start der laufenden Welle aus
// Verhältnis × Bezugslänge entfernt.
const targets = (...list) => list.flatMap(([ref, ratios]) => ratios.map((r) => [ref, r, ratioWeight(r)]));
/** Wie wichtig ein Verhältnis gezeichnet wird: Goldener Schnitt vor Gleichheit vor den übrigen. */
function ratioWeight(r) {
  if (r === 0.618 || r === 1.618) return 3;
  return r === 1 ? 2.5 : r === 0.382 || r === 0.5 || r === 2.618 ? 2 : 1.5;
}
const MOTIVE_RULES = {
  2: targets(['1', [0.382, 0.5, 0.618, 0.786]]),
  3: targets(['1', [1, 1.618, 2.618]]),
  4: targets(['3', [0.236, 0.382, 0.5]]),
  5: targets(['1', [0.618, 1, 1.618]], ['1+3', [0.382, 0.618, 1]]),
};
const DIAGONAL_RULES = { ...MOTIVE_RULES, 2: targets(['1', [0.618, 0.786]]), 4: targets(['3', [0.618, 0.786]]) };
const CORRECTIVE_RULES = { B: targets(['A', [0.382, 0.5, 0.618, 0.786]]), C: targets(['A', [0.618, 1, 1.618]]) };
const TRIANGLE_RULES = Object.fromEntries([['B', 'A'], ['C', 'B'], ['D', 'C'], ['E', 'D']].map(([w, ref]) => [w, targets([ref, [0.618, 0.786]])]));
const COMBO_RULES = { X: targets(['W', [0.382, 0.5, 0.618]]), Y: targets(['W', [0.618, 1, 1.618]]), Z: targets(['Y', [0.618, 1, 1.618]]) };

function rulesFor(wave) {
  if (wave === 'IMPULSE') return MOTIVE_RULES;
  if (wave === 'LEADING_DIAGONAL' || wave === 'ENDING_DIAGONAL') return DIAGONAL_RULES;
  if (wave === 'CORRECTION') return CORRECTIVE_RULES;
  if (wave === 'TRIANGLE') return TRIANGLE_RULES;
  return COMBO_RULES;
}

const CIRCLED = { 1: '①', 2: '②', 3: '③', 4: '④', 5: '⑤', A: 'Ⓐ', B: 'Ⓑ', C: 'Ⓒ', D: 'Ⓓ', E: 'Ⓔ', W: 'Ⓦ', X: 'Ⓧ', Y: 'Ⓨ', Z: 'Ⓩ' };
/** Wellen-Etikett als Text (für die Zeichenebene): ③ / (3) / 3 je Ebene. */
const waveText = (depth, label) => (depth === 0 ? CIRCLED[label] || label : depth === 1 ? `(${label})` : label);

/**
 * Für jede laufende Welle (jede Ebene mit Projektion) alle Fibonacci-Ziele, an denen sie enden könnte,
 * dazu das Ziel der Engine und die Ungültigkeitsgrenze.
 * Ergebnis: [{ depth, degree, label, wave, from (ms), dir, start, invalid, items: [{ price, ratio, ref, weight, engine, passed }] }]
 */
export function runningWaves(e) {
  const p = e.result?.pattern;
  if (!p) return [];
  const bars = e.view.bars;
  const out = [];
  const walk = (pat, depth) => {
    if (depth > 0 && (!e.opts.showSub || !e.opts.subForecast)) return;
    const pts = pat.points;
    const k = pts.findIndex((x) => x.projected);
    if (k >= 1 && !pts[k - 1].projected) {
      const label = pts[k].label;
      const start = pts[k - 1];
      const prevDir = k >= 2 ? Math.sign(start.price - pts[k - 2].price) : 0;
      const dir = Math.sign(pts[k].price - start.price) || -prevDir || 1;
      // Länge der Welle, die am Punkt mit Etikett L endet (nur abgeschlossene Wellen)
      const leg = (L) => {
        const i = pts.findIndex((x) => x.label === L);
        return i >= 1 && i < k ? Math.abs(pts[i].price - pts[i - 1].price) : null;
      };
      // Ungültig: Welle 2 jenseits des Starts von 1, Welle 4 im Gebiet von Welle 1 (nicht bei Diagonalen)
      let invalid = null;
      if (pat.wave === 'IMPULSE' || pat.wave.endsWith('DIAGONAL')) {
        if (label === '2') invalid = { price: pts[0].price, text: t('Welle 2 darf nicht über den Start von Welle 1 hinaus') };
        if (label === '4' && pat.wave === 'IMPULSE') invalid = { price: pts[1].price, text: t('Welle 4 darf nicht ins Gebiet von Welle 1') };
      }
      const beyond = (price) => invalid && (dir > 0 ? price >= invalid.price : price <= invalid.price);
      // höchster/tiefster Kurs seit Beginn der Welle: Ziele bis dahin sind schon erreicht
      const fromSec = Math.round(start.time / 1000);
      let ext = start.price;
      for (let i = bars.length - 1; i >= 0 && bars[i].time >= fromSec; i--) ext = dir > 0 ? Math.max(ext, bars[i].high) : Math.min(ext, bars[i].low);
      const reached = (price) => (dir > 0 ? ext >= price : ext <= price);
      const items = [];
      for (const [ref, ratio, weight] of rulesFor(pat.wave)[label] || []) {
        const len = ref === '1+3' ? (leg('1') ?? NaN) + (leg('3') ?? NaN) : leg(ref);
        if (!len) continue;
        const price = start.price + dir * ratio * len;
        if (!(price > 0) || beyond(price)) continue;
        items.push({ price, ratio, ref, weight, passed: reached(price) });
      }
      if (pts[k].price > 0 && !beyond(pts[k].price)) items.push({ price: pts[k].price, engine: true, weight: 3, passed: reached(pts[k].price) });
      // Zeitziele: Dauer der laufenden Welle als Fibonacci-Verhältnis der Dauer früherer Wellen, gemessen in Kerzen
      // (logischer Index – Wochenenden und Nachtpausen zählen nicht mit). '..L' = vom Start des Musters bis zum Ende von L.
      const lg = (pt) => e.view.timeToLogical(Math.round(pt.time / 1000));
      const lStart = lg(start), lNow = bars.length - 1;
      const span = (ref) => {
        const whole = ref.startsWith('..');
        const i = pts.findIndex((x) => x.label === (whole ? ref.slice(2) : ref));
        if (!(i >= 1 && i < k)) return null;
        const i0 = whole ? 0 : i - 1;
        return { i0, i1: i, len: lg(pts[i]) - lg(pts[i0]), text: whole ? `W${pts[1].label}–${pts[i].label}` : `W${ref}` };
      };
      const times = [];
      if (lStart != null) {
        for (const [ref, ratio] of timeRulesFor(pat.wave)[label] || []) {
          const s = span(ref);
          if (!s || !(s.len >= 1)) continue;
          const l = Math.round(lStart + ratio * s.len); // auf ganze Kerzen
          times.push({ l, ratio, ref, refText: s.text, i0: s.i0, i1: s.i1, time: e.view.logicalToTime(l) * 1000, passed: l <= lNow });
        }
        const lEng = lg(pts[k]);
        if (lEng != null && lEng > lStart) times.push({ l: lEng, engine: true, time: pts[k].time, passed: lEng <= lNow });
        // Zeit-Cluster: treffen sich zwei Verhältnisse (oder Verhältnis und Engine) fast auf derselben Kerze, ist der Zeitpunkt stärker
        const far = Math.max(lNow, ...times.map((x) => x.l)) - lStart;
        const tol = Math.max(1, far * 0.03);
        for (const a of times) a.strong = times.some((b) => b !== a && Math.abs(b.l - a.l) <= tol);
        times.sort((a, b) => a.l - b.l);
      }
      if (items.length || invalid || times.length) out.push({ key: `${depth}|${label}|${start.time}`, depth, degree: pat.degree, label, wave: pat.wave, from: start.time, dir, start: start.price, invalid, items, times, lStart, lNow, pts, k, reached, beyond });
    }
    for (const sub of pat.subwaves || []) walk(sub, depth + 1);
  };
  walk(p, 0);
  return out;
}

// Fibonacci-Zeitverhältnisse je Welle (Frost/Prechter, Neely): [Bezugswelle, Verhältnis]. Die laufende Welle dauert
// oft so lange wie Verhältnis × Dauer der Bezugswelle. Welle 4 dauert wegen der Alternation meist länger als Welle 2.
const TIME_MOTIVE = {
  2: [['1', 0.382], ['1', 0.618], ['1', 1], ['1', 1.618]],
  3: [['1', 1], ['1', 1.618], ['1', 2.618]],
  4: [['2', 1], ['2', 1.618], ['2', 2.618], ['3', 0.382], ['3', 0.618]],
  5: [['1', 0.618], ['1', 1], ['1', 1.618], ['3', 0.618], ['3', 1], ['..3', 0.382], ['..3', 0.618]],
};
const TIME_CORRECTIVE = {
  B: [['A', 0.618], ['A', 1], ['A', 1.618], ['A', 2.618]],
  C: [['A', 0.618], ['A', 1], ['A', 1.618], ['B', 0.618], ['B', 1], ['..B', 0.618], ['..B', 1]],
};
const TIME_TRIANGLE = {
  B: [['A', 0.618], ['A', 1], ['A', 1.618]], C: [['B', 0.618], ['B', 1]], D: [['C', 0.618], ['C', 1]], E: [['D', 0.618], ['D', 1]],
};
const TIME_COMBO = {
  X: [['W', 0.382], ['W', 0.618], ['W', 1]], Y: [['W', 0.618], ['W', 1], ['W', 1.618]], Z: [['Y', 0.618], ['Y', 1]],
};
function timeRulesFor(wave) {
  if (wave === 'IMPULSE' || wave === 'LEADING_DIAGONAL' || wave === 'ENDING_DIAGONAL') return TIME_MOTIVE;
  if (wave === 'CORRECTION') return TIME_CORRECTIVE;
  if (wave === 'TRIANGLE') return TIME_TRIANGLE;
  return TIME_COMBO;
}

/**
 * Fibonacci-Zeitziele für die Zeichenebene, je laufender Welle eins: senkrechte Linien, an denen die Welle
 * zeitlich enden könnte. groups: je Bezugswelle die Ankerpunkte (für „Als Zeichnungen übernehmen“).
 */
export function timeTools(e) {
  const out = [];
  for (const r of runningWaves(e)) {
    if (!r.times.length || r.depth > 0) continue; // nur für die Hauptwelle: senkrechte Linien der Unterwellen machen das Bild unruhig
    const groups = new Map();
    for (const it of r.times) {
      if (it.engine) continue;
      let g = groups.get(it.ref);
      if (!g) {
        const a = r.pts[it.i0], b = r.pts[it.i1], c = r.pts[r.k - 1];
        g = { anchors: [a, b, c].map((p) => ({ time: Math.round(p.time / 1000), price: p.price })), ratios: [] };
        groups.set(it.ref, g);
      }
      g.ratios.push(it.ratio);
    }
    const st = LEVEL_STYLE[Math.min(r.depth, LEVEL_STYLE.length - 1)];
    out.push({
      key: 't|' + r.key,
      kind: 'time',
      from: r.lStart,
      levels: r.times,
      color: st.color,
      title: t('{w} Fib-Zeitziele', { w: waveText(r.depth, r.label) }),
      groups: [...groups.values()],
    });
  }
  return out;
}

/** Text eines Zeitziels, z. B. „61,8 % Dauer W1“ oder „Engine-Zeit“. */
const timeText = (it) => (it.engine ? t('Engine-Zeit') : `${fmtNum(it.ratio * 100, (it.ratio * 1000) % 10 ? 1 : 0)} % ${t('Dauer')} ${it.refText}`);

/** Text eines Ziels, z. B. „161,8 % W1“ oder „Engine-Ziel“. */
const itemText = (it) => (it.engine ? t('Engine-Ziel') : `${fmtNum(it.ratio * 100, (it.ratio * 1000) % 10 ? 1 : 0)} % W${it.ref}`);

// Trendbasierte Extension: Bezugswelle (Start→Ende) je laufender Welle, vom Start der laufenden Welle aus abgetragen.
const EXT_REF = { 3: '1', 5: '1', C: 'A', Y: 'W', Z: 'Y' };
const RETR_RATIOS = [0.236, 0.382, 0.5, 0.618, 0.786, 1];
const EXT_RATIOS = [0.382, 0.618, 1, 1.272, 1.618, 2, 2.618];
const EXT_RATIOS_3 = [...EXT_RATIOS, 3.618, 4.236]; // Welle 3 läuft oft weiter

/**
 * Fibonacci-Werkzeuge für die Zeichenebene, je laufender Welle eins:
 * Korrekturwellen (2, 4, B, X, Dreiecksbeine) bekommen ein Fib-Retracement auf die vorige Welle,
 * Antriebswellen (3, 5, C, Y, Z) eine trendbasierte Fib-Extension (3 Punkte).
 * Gezeichnet nur von den Ankerpunkten bis zur Projektion der Engine. Level, die die Engine
 * bei der Bewertung nutzt, werden hervorgehoben.
 */
export function fibTools(e) {
  const out = [];
  for (const r of runningWaves(e)) {
    const { pts, k, label } = r;
    const triangle = r.wave === 'TRIANGLE';
    const refLabel = triangle ? null : EXT_REF[label];
    const iRef = refLabel ? pts.findIndex((x) => x.label === refLabel) : -1;
    const ext = iRef >= 1 && iRef < k;
    let anchors, refName, ratios;
    if (ext) {
      anchors = [pts[iRef - 1], pts[iRef], pts[k - 1]];
      refName = refLabel;
      ratios = label === '3' ? EXT_RATIOS_3 : EXT_RATIOS;
    } else if (k >= 2) {
      anchors = [pts[k - 2], pts[k - 1]];
      refName = pts[k - 1].label;
      ratios = label === 'B' && r.wave === 'CORRECTION' ? [...RETR_RATIOS, 1.382] : RETR_RATIOS;
    } else continue;
    const [a, b] = anchors;
    const c = anchors[2];
    const rules = (rulesFor(r.wave)[label] || []).filter(([ref]) => ref === refName);
    const levels = [];
    for (const ratio of ratios) {
      const price = ext ? c.price + (b.price - a.price) * ratio : b.price + (a.price - b.price) * ratio;
      if (!(price > 0) || r.beyond(price)) continue;
      levels.push({ ratio, price, strong: rules.some(([, x]) => Math.abs(x - ratio) < 0.002), passed: r.reached(price) });
    }
    const st = LEVEL_STYLE[Math.min(r.depth, LEVEL_STYLE.length - 1)];
    out.push({
      key: r.key,
      depth: r.depth,
      kind: ext ? 'ext' : 'retr',
      anchors: anchors.map((p) => ({ time: Math.round(p.time / 1000), price: p.price })),
      to: Math.round(pts[k].time / 1000),
      color: st.color,
      title: t(ext ? '{w} Trendbasierte Fib-Extension aus {r}' : '{w} Fib-Retracement von {r}', { w: waveText(r.depth, label), r: waveText(r.depth, refName) }),
      levels,
      invalid: r.invalid,
    });
  }
  return out;
}

/** Tabelle der Stopp-Level je laufender Welle (für das Elliott-Menü). */
// Glocke je Ziel: Kursalarm an/aus (main.js -> alerts.js), nur für Ziele, die noch nicht erreicht sind
const BELL_SM = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9a6 6 0 0112 0c0 6 2.5 7.5 2.5 7.5h-17S6 15 6 9z"/><path d="M10 20a2.2 2.2 0 004 0"/></svg>';
const bellBtn = (price, sub, note) => `<button type="button" class="sl-bell" data-price="${price}" data-sub="${sub}" data-note="${escapeHtml(note)}" title="${escapeHtml(sub === 'invalid' ? t('Alarm, wenn die Zählung ungültig wird') : t('Alarm, wenn der Kurs dieses Ziel erreicht'))}">${BELL_SM}</button>`;

function stopLevelsHtml(e) {
  const runs = runningWaves(e);
  if (!runs.length) return '';
  const prec = e.view.precision;
  const last = e.view.bars.at(-1)?.close;
  const dots = (w) => '●'.repeat(Math.max(1, Math.min(3, Math.round(w / 1.2))));
  const showPrice = e.opts.stopLevels, showTime = e.opts.timeLevels;
  const blocks = runs.map((r) => {
    const items = [...r.items].sort((a, b) => (r.dir > 0 ? a.price - b.price : b.price - a.price));
    const rows = items
      .map((it) => {
        const chg = last ? (it.price / last - 1) * 100 : null;
        const cls = chg == null ? '' : chg >= 0 ? 'up' : 'down';
        return `<tr class="${it.passed ? 'due' : ''}${it.engine ? ' eng' : ''}"><td class="num">${fmtNum(it.price, prec)}</td><td>${escapeHtml(itemText(it))}</td>` +
          `<td class="num ${cls}">${chg == null ? '–' : (chg >= 0 ? '+' : '') + fmtNum(chg, 1) + ' %'}</td>` +
          `<td class="sl-w" title="${escapeHtml(t('Gewicht in der Engine'))}: ${fmtNum(it.weight, 1)}">${dots(it.weight)}</td>` +
          `<td class="num">${it.passed ? t('erreicht') : ''}</td>` +
          `<td class="sl-al">${it.passed ? '' : bellBtn(it.price, 'target', `${waveText(r.depth, r.label)} ${itemText(it)}`)}</td></tr>`;
      })
      .join('');
    const inv = r.invalid ? `<tr class="inv"><td class="num">${fmtNum(r.invalid.price, prec)}</td><td colspan="4">${escapeHtml(r.invalid.text)}</td><td class="sl-al">${bellBtn(r.invalid.price, 'invalid', `${waveText(r.depth, r.label)}: ${r.invalid.text}`)}</td></tr>` : '';
    const since = Math.max(0, Math.round(r.lNow - r.lStart));
    const trows = r.times
      .map((it) => {
        const left = Math.round(it.l - r.lNow);
        return `<tr class="${it.passed ? 'due' : ''}${it.engine ? ' eng' : ''}"><td class="num">${fmtWhen(it.time, e.view.tf)}</td><td>${escapeHtml(timeText(it))}</td>` +
          `<td class="num">${it.passed ? t('vorbei') : t('in {n} K.', { n: fmtNum(Math.max(1, left), 0) })}</td>` +
          `<td class="sl-w" title="${escapeHtml(t('Zeit-Cluster: mehrere Verhältnisse treffen sich hier'))}">${it.strong ? '●●' : ''}</td></tr>`;
      })
      .join('');
    const tog = (key, label, title) => `<label class="sl-tog" title="${escapeHtml(title)}"><input type="checkbox" data-fib="${escapeHtml(key)}"${e.fibOff.has(key) ? '' : ' checked'}> ${label}</label>`;
    return `<div class="sl-head">${waveTag(r.depth, r.label)} <span>${escapeHtml(r.degree || '')}</span> <span class="fc-deg">${r.dir > 0 ? '▲' : '▼'} ${t('ab')} ${fmtNum(r.start, prec)}</span>` +
      `<span class="sl-togs">${showPrice ? tog(r.key, 'Fib', t('Fibonacci-Werkzeug dieser Welle im Chart zeigen')) : ''}` +
      `${showTime && r.times.length && r.depth === 0 ? tog('t|' + r.key, t('Zeit'), t('Fibonacci-Zeitziele dieser Welle im Chart zeigen')) : ''}</span></div>` +
      (showPrice && (rows || inv) ? `<table class="fc-table sl-table"><tbody>${rows}${inv}</tbody></table>` : '') +
      (showTime && trows ? `<div class="sl-sub">${t('Zeitziele – läuft seit {n} Kerzen', { n: fmtNum(since, 0) })}</div><table class="fc-table sl-table"><tbody>${trows}</tbody></table>` : '');
  });
  const title = showPrice && showTime ? t('Preis- und Zeitziele der laufenden Wellen') : showTime ? t('Zeitziele der laufenden Wellen') : t('Mögliche Stopp-Level der laufenden Wellen');
  return `<div class="fc"><div class="fc-title">${title}</div>${blocks.join('')}</div>`;
}
