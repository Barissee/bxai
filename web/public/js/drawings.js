// Zeichenwerkzeuge. Die Zeichnungen sind Teil des Charts: er malt sie im selben Durchgang wie die Kerzen in
// dasselbe Bild (setDrawings in bxchart/api/pane-api.js), über Kerzen und Indikatoren, unter dem Fadenkreuz.
// Punkte werden als { time (UTC-Sekunden), price } gespeichert und bei jedem Bild über die
// logische Position des Charts in Pixel umgerechnet – so bleiben sie beim Zoomen/Scrollen fest.
import { Emitter, store, fmtNum } from './util.js';
import { t as tr } from './i18n.js';
import { EXTRA_TOOLS, shapes as extraShapes, paint as paintExtra, hit as hitExtra } from './fibtools.js';
import { LINE_TOOLS, lineShapes } from './linetools.js';
import { FORECAST_TOOLS, forecastShapes, initForecast, profileHandles } from './forecasttools.js';
import { visibleOn, templateFor, openDrawingSettings, levelsOf, opt, elliottLabels } from './drawing-settings.js';
import { guarded } from './bxchart/helpers/guarded.js';

/** Formfunktion der Werkzeuge aus fibtools.js / linetools.js (sonst null). */
const shapeFn = (type) => (EXTRA_TOOLS[type] ? extraShapes : LINE_TOOLS[type] ? lineShapes : FORECAST_TOOLS[type] ? forecastShapes : null);

const ICON = (d, extra = '') => `<svg viewBox="0 0 28 28" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${d}${extra}</svg>`;
const DOT = (x, y) => `<circle cx="${x}" cy="${y}" r="2" fill="currentColor"/>`;

export const TOOLS = {
  cursor: { n: 0, label: tr('Zeiger'), icon: ICON('<path d="M8 5l12 9-5.5 1 3 6-2.5 1.2-3-6L8 19z"/>') },
  trend: { n: 2, label: tr('Trendlinie'), kbd: 'Alt+T', icon: ICON('<path d="M6 21L22 7"/>', DOT(6, 21) + DOT(22, 7)) },
  ray: { n: 2, label: tr('Strahl'), icon: ICON('<path d="M6 21L25 4"/>', DOT(6, 21) + DOT(14, 14)) },
  extended: { n: 2, label: tr('Verlängerte Linie'), icon: ICON('<path d="M3 24L25 4"/>', DOT(10, 18) + DOT(18, 11)) },
  arrow: { n: 2, label: tr('Pfeil'), icon: ICON('<path d="M6 21L21 7M14 7h7v7"/>') },
  hline: { n: 1, label: tr('Horizontale Linie'), kbd: 'Alt+H', icon: ICON('<path d="M3 14h22"/>', DOT(14, 14)) },
  hray: { n: 1, label: tr('Horizontaler Strahl'), kbd: 'Alt+J', icon: ICON('<path d="M8 14h17"/>', DOT(8, 14)) },
  vline: { n: 1, label: tr('Vertikale Linie'), kbd: 'Alt+V', icon: ICON('<path d="M14 3v22"/>', DOT(14, 14)) },
  channel: { n: 3, label: tr('Paralleler Kanal'), icon: ICON('<path d="M4 17L20 5M8 23L24 11"/>') },
  fib: { n: 2, label: tr('Fibonacci-Retracement'), kbd: 'Alt+F', icon: ICON('<path d="M4 6h20M4 11h20M4 15h20M4 22h20" stroke-dasharray="0"/><path d="M6 22L22 6" stroke-dasharray="2 2"/>') },
  fibext: { n: 3, label: tr('Trendbasierte Fib-Extension'), icon: ICON('<path d="M12 6h13M12 10h13M12 15h13M12 22h13"/><path d="M3 22L8 8l4 14" stroke-dasharray="2 2"/>') },
  rect: { n: 2, label: tr('Rechteck'), icon: ICON('<rect x="5" y="7" width="18" height="14" rx="1"/>') },
  measure: { n: 2, label: tr('Preis- und Zeitbereich'), icon: ICON('<path d="M14 4v20M9 9l5-5 5 5M9 19l5 5 5-5"/>') },
  long: { n: 1, label: tr('Long-Position'), icon: ICON('<rect x="5" y="5" width="18" height="9" fill="currentColor" opacity=".25"/><rect x="5" y="14" width="18" height="6"/><path d="M5 14h18"/>') },
  short: { n: 1, label: tr('Short-Position'), icon: ICON('<rect x="5" y="8" width="18" height="6"/><rect x="5" y="14" width="18" height="9" fill="currentColor" opacity=".25"/><path d="M5 14h18"/>') },
  text: { n: 1, label: 'Text', icon: ICON('<path d="M7 7h14M14 7v15"/>') },
  elliott5: { n: 6, label: tr('Elliott-Impulswellen (1·2·3·4·5)'), labels: ['0', '1', '2', '3', '4', '5'], icon: ICON('<path d="M3 22l5-9 4 4 6-12 3 6 4-5"/>') },
  elliott3: { n: 4, label: tr('Elliott-Korrekturwellen (A·B·C)'), labels: ['0', 'A', 'B', 'C'], icon: ICON('<path d="M4 6l7 12 5-6 7 12"/>') },
  elliottTri: { n: 6, label: tr('Elliott-Dreieckswellen (A·B·C·D·E)'), labels: ['0', 'A', 'B', 'C', 'D', 'E'], icon: ICON('<path d="M3 5l5 16 4-12 4 9 4-6 4 4"/>') },
  elliottWXY: { n: 4, label: tr('Elliott-Doppelkombination (W·X·Y)'), labels: ['0', 'W', 'X', 'Y'], icon: ICON('<path d="M4 6l6 9 5-4 9 12"/>') },
};

Object.assign(TOOLS, LINE_TOOLS, EXTRA_TOOLS, FORECAST_TOOLS); // weitere Fibonacci- und Gann-Werkzeuge

export const COLORS = ['#2962ff', '#f23645', '#089981', '#ff9800', '#9c27b0', '#00bcd4', '#e91e63', '#787b86', '#000000', '#ffffff'];
// Griffe (Ziehpunkte) der Zeichnungen und Elliott-Wellen: Radius in px (früher 5 – mit Maus und Finger schwer zu treffen)
const HANDLE_R = 11;
// Trefferbereich um den Griff herum: Maus etwas, Finger deutlich größer als der sichtbare Kreis
const GRAB_MOUSE = HANDLE_R + 5, GRAB_TOUCH = HANDLE_R + 14;
// Aussehen der Griffe: dicker blauer Ring, innen schwarz – gleich bei jeder Zeichnungsfarbe, hell wie dunkel
const GRIP_RING = '#2962ff', GRIP_FILL = '#000000', GRIP_W = 4;
/** Griff mit Außenradius r zeichnen. */
function drawGrip(ctx, x, y, r) {
  ctx.beginPath();
  ctx.arc(x, y, r - GRIP_W / 2, 0, Math.PI * 2);
  ctx.fillStyle = GRIP_FILL;
  ctx.fill();
  ctx.strokeStyle = GRIP_RING;
  ctx.lineWidth = GRIP_W;
  ctx.stroke();
}
/** Zeichnungen, die sich nur an ihren Griffen bewegen lassen (nicht am Körper). */
const HANDLE_ONLY = new Set(['vprofile', 'avprofile', 'avwap']);
const HIT = 6;
/** Touch: so lange (ms) darf der Finger höchstens liegen, damit es als Antippen zählt (länger = Halten). */
const TAP_MS = 350;

let uid = Date.now();

/**
 * Grundbeschriftung einer Elliott-Zeichnung: eigene (Liste, z. B. aus der Analyse), keine (Haken
 * „Beschriftungen“ aus = false) oder die des Werkzeugs.
 */
function waveBase(d) {
  const base = TOOLS[d.type].labels;
  if (Array.isArray(d.labels)) return d.labels;
  return d.labels === false ? base.map(() => '') : base;
}

export class Drawings extends Emitter {
  /**
   * @param view ChartView
   * @param area Element, das den Chart enthält (bekommt die Zeiger-Ereignisse)
   */
  constructor(view, area, textInput) {
    super();
    this.view = view;
    this.measure = document.createElement('canvas').getContext('2d'); // nur um Textbreiten zu messen
    this.area = area;
    this.textInput = textInput;
    this.items = [];
    this.waves = null; // Wellen der Engine (nicht gespeichert)
    this.autoFibs = null; // Fibonacci-Werkzeuge der laufenden Wellen (nicht gespeichert)
    this.tool = 'cursor';
    this.magnet = store.get('magnet', false);
    // Magnet-Stärke: 'strong' = mit Werkzeug immer auf O/H/T/S einrasten, 'weak' = nur in der Nähe
    this.magnetMode = store.get('magnetMode', 'strong');
    this.hidden = false;
    this.selectedId = null;
    this.hoverId = null;
    this.draft = null;
    this.drag = null;
    this.waveDrag = null; // Elliott-Wellenpunkt, der gerade verschoben wird
    this.hoverWave = null; // Wellenpunkt in Mausnähe (Griffe zeigen)
    this.grabWave = false;
    this.down = null;
    this.owning = false;
    this.undoStack = [];
    this.redoStack = [];
    this.symbol = '';
    // Objekte mit eigener Darstellung (Options-Levels, optlevels.js): { has(type), paint(ctx, d, r, emph), hit(ctx, d, r, pt) }
    this.custom = null;
    this.mouse = null;
    // Touch-Zeichnen: Fadenkreuz {x, y} (Pixel im Chart), das der Finger relativ verschiebt; Tippen setzt
    // den Punkt dort. So verdeckt der Finger nicht die Stelle, an die der Punkt kommt.
    this.aim = null;
    this.aimAt = null; // dieselbe Stelle, eingerastet wie der Punkt, der dort gesetzt würde (#syncAim)
    this.aimDrag = null; // { x, y, ax, ay }: Fingerstart und Fadenkreuz beim Aufsetzen
    // Touch: Finger {x, y} beim Ziehen eines Griffs, einer Zeichnung oder eines Wellenpunkts – dort steht dann das
    // Fadenkreuz des Charts (bei der Maus folgt es von selbst, Touch-Gesten bekommt der Chart nicht mit)
    this.touchAim = null;

    this.#bindEvents();
    // Zeichnungen des aktuellen Symbols wurden auf einem anderen Gerät geändert (boot.js): übernehmen,
    // außer während hier gerade gezeichnet/verschoben wird (dann gilt der eigene Stand)
    addEventListener('fv-store', (e) => {
      if (e.detail.key !== 'drawings2.' + this.symbol || this.drag || this.draft) return;
      this.items = store.get(e.detail.key, []);
      if (this.selectedId && !this.selected) this.select(null);
      this.changed();
    });
    // In den Chart einbauen: er malt die Zeichnungen bei jedem Bild mit (Verschieben, Zoomen, neue Kurse).
    // #redraw() malt nur sie neu, wenn sich am Chart selbst nichts geändert hat.
    this.#redraw = view.chart.panes()[0].setDrawings({
      update: () => this.#syncAim(),
      paint: (ctx) => this.#paint(ctx),
      paintTop: (ctx) => this.#paintTop(ctx),
    });
  }
  #redraw = null;

  // ================================================================ Zustand
  get selected() { return this.items.find((d) => d.id === this.selectedId) || null; }

  /** Etwas an den Zeichnungen hat sich geändert: im nächsten Bild neu malen (mehrere Aufrufe zählen einmal). */
  changed() {
    this.#syncAim();
    this.#redraw();
  }

  load(symbol) {
    this.symbol = symbol;
    let items = store.get('drawings2.' + symbol, null);
    if (!items) items = migrateOld(store.get('drawings.' + symbol, []));
    this.items = items;
    this.selectedId = null;
    this.draft = null;
    this.undoStack = [];
    this.redoStack = [];
    this.changed();
    this.emit('selection', null);
    this.emit('history');
  }

  #save() {
    store.set('drawings2.' + this.symbol, this.items);
    this.emit('saved'); // nach jeder gespeicherten Änderung (Kursalarme an Linien folgen, alerts.js)
  }

  #snapshot() {
    this.undoStack.push(JSON.stringify(this.items));
    if (this.undoStack.length > 100) this.undoStack.shift();
    this.redoStack = [];
    this.emit('history');
  }

  undo() {
    if (!this.undoStack.length) return;
    this.redoStack.push(JSON.stringify(this.items));
    this.items = JSON.parse(this.undoStack.pop());
    this.#afterHistory();
  }

  redo() {
    if (!this.redoStack.length) return;
    this.undoStack.push(JSON.stringify(this.items));
    this.items = JSON.parse(this.redoStack.pop());
    this.#afterHistory();
  }

  #afterHistory() {
    if (!this.selected) this.select(null);
    this.#save();
    this.changed();
    this.emit('history');
  }

  setTool(tool) {
    this.tool = TOOLS[tool] ? tool : 'cursor';
    this.draft = null;
    this.#hideText();
    if (this.tool !== 'cursor' && this.selectedId) this.select(null);
    this.area.classList.toggle('drawing', this.tool !== 'cursor');
    // Touch-Gerät: Fadenkreuz in der Chart-Mitte erscheinen lassen
    this.aimDrag = null;
    if (this.tool !== 'cursor' && matchMedia('(pointer: coarse)').matches) {
      const r = this.view.mainPaneRect();
      this.aim = { x: r.w / 2, y: r.h / 2 };
    } else this.aim = null;
    this.changed();
    this.emit('tool', this.tool);
  }

  setMagnet(on) {
    this.magnet = on;
    store.set('magnet', on);
    this.emit('magnet', on);
  }

  /** Magnet-Stärke 'weak' | 'strong' (schaltet den Magnet zugleich ein). */
  setMagnetMode(mode) {
    this.magnetMode = mode === 'weak' ? 'weak' : 'strong';
    store.set('magnetMode', this.magnetMode);
    this.setMagnet(true);
  }

  /** Sind alle Zeichnungen gesperrt? (keine Zeichnungen: nein) */
  get allLocked() {
    return this.items.length > 0 && this.items.every((d) => d.locked);
  }

  /** Alle Zeichnungen sperren bzw. entsperren. */
  setAllLocked(on) {
    if (!this.items.length) return;
    this.#snapshot();
    for (const d of this.items) {
      if (on) d.locked = true;
      else delete d.locked;
    }
    this.#save();
    this.changed();
    this.emit('selection', this.selected);
  }

  setHidden(on) {
    this.hidden = on;
    if (on) this.select(null);
    this.changed();
    this.emit('hidden', on);
  }

  select(id) {
    this.selectedId = id;
    this.changed();
    this.emit('selection', this.selected);
  }

  /** Auswahl sperren/entsperren (gesperrt: nicht verschieben oder ändern). */
  toggleLockSelected() {
    const d = this.selected;
    if (d) this.styleSelected({ locked: !d.locked });
  }

  /** Auswahl nach vorne (oben zeichnen) bzw. nach hinten. */
  orderSelected(front) {
    const d = this.selected;
    if (!d) return;
    this.#snapshot();
    this.items = this.items.filter((x) => x !== d);
    if (front) this.items.push(d);
    else this.items.unshift(d);
    this.#save();
    this.changed();
  }

  /** Eine Zeichnung löschen (gesperrte nicht). */
  remove(id) {
    const d = this.items.find((x) => x.id === id);
    if (!d || d.locked) return;
    this.#snapshot();
    this.items = this.items.filter((x) => x !== d);
    if (this.selectedId === id) this.select(null);
    if (this.hoverId === id) {
      this.hoverId = null;
      this.area.classList.remove('hover-drawing');
    }
    this.#save();
    this.changed();
  }

  removeSelected() {
    if (!this.selected) return;
    this.#snapshot();
    this.items = this.items.filter((d) => d.id !== this.selectedId);
    this.select(null);
    this.#save();
  }

  clearAll() {
    if (!this.items.length) return;
    this.#snapshot();
    this.items = [];
    this.select(null);
    this.#save();
  }

  /** Stil der Auswahl ändern: { color, width, style } */
  styleSelected(patch, snapshot = true) {
    const d = this.selected;
    if (!d) return;
    if (snapshot) this.#snapshot();
    Object.assign(d, patch);
    this.#save();
    this.changed();
    this.emit('selection', d);
  }

  cloneSelected() {
    const d = this.selected;
    if (!d) return;
    this.#snapshot();
    const step = this.view.barStep() * 5;
    const c = { ...JSON.parse(JSON.stringify(d)), id: ++uid };
    c.points.forEach((p) => (p.time += step));
    this.items.push(c);
    this.#save();
    this.select(c.id);
  }

  /**
   * Wellen der Engine. Entweder eine Punktliste [{ time, price, label, projected }] oder
   * mehrere Ebenen [{ points, color, width, style: 'circle'|'paren'|'plain', size }].
   */
  setWaves(input, options = {}) {
    if (!input?.length) this.waves = null;
    else if (input[0].points) this.waves = input;
    else this.waves = [{ points: input, color: options.color || '#ff9800', width: 2, style: 'circle' }];
    this.changed();
  }

  /**
   * Fibonacci-Werkzeuge der Elliott-Analyse: [{ kind: 'retr'|'ext', anchors: [{time (UTC-Sek.), price}] (2 bzw. 3),
   * to (UTC-Sek., Ende des Bereichs), color, title, levels: [{ ratio, price, strong, passed }], invalid: {price}|null }]
   */
  setAutoFibs(list) {
    this.autoFibs = list?.length ? list : null;
    this.changed();
  }

  // ================================================================ Ereignisse
  #inMainPane(pt) {
    const r = this.view.mainPaneRect();
    return pt.x >= 0 && pt.x <= r.w && pt.y >= 0 && pt.y <= r.h;
  }

  /** Mauspunkt -> Chartpunkt (mit Magnet: auf O/H/T/S der Kerze einrasten). */
  #chartPoint(pt, snapBar = true) {
    const p = this.view.fromXY(pt.x, pt.y, snapBar);
    if (!p) return null;
    if (this.magnet) {
      const bar = this.view.barAtLogical(p.logical);
      if (bar) {
        // Werkzeug in der Hand: immer einrasten (wie das Magnet-Fadenkreuz), sonst nur in der Nähe
        // schwacher Magnet: nur in der Nähe (wie beim Verschieben)
        let best = null, bestD = this.tool !== 'cursor' && this.magnetMode !== 'weak' ? Infinity : this.magnetMode === 'weak' ? 18 : 30;
        for (const v of [bar.open, bar.high, bar.low, bar.close]) {
          const y = this.view.series.priceToCoordinate(v);
          if (y != null && Math.abs(y - pt.y) < bestD) {
            bestD = Math.abs(y - pt.y);
            best = v;
          }
        }
        if (best != null) p.price = best;
      }
    }
    // span: Kerzenlänge der Zeiteinheit, auf der der Punkt gesetzt wurde (Bereiche bleiben beim Wechsel gleich)
    return { time: p.time, price: p.price, span: this.view.barStep() };
  }

  #bindEvents() {
    const area = this.area;
    // Der Chart darf nicht schwenken, wenn wir die Geste übernehmen.
    const block = (e) => {
      if (this.owning) {
        e.stopPropagation();
        if (e.cancelable) e.preventDefault();
      }
    };
    area.addEventListener('mousedown', block, true);
    area.addEventListener('touchstart', block, { capture: true, passive: false });
    area.addEventListener('touchmove', block, { capture: true, passive: false });
    area.addEventListener('pointerdown', (e) => this.#onDown(e), true);
    area.addEventListener('pointermove', (e) => this.#onMove(e), true);
    window.addEventListener('pointerup', (e) => this.#onUp(e), true);
    area.addEventListener('dblclick', (e) => this.#onDblClick(e), true);
    area.addEventListener('pointerleave', () => {
      this.mouse = null;
      if (!this.waveDrag) {
        this.hoverWave = null; // Griffe der Elliott-Wellen ausblenden
        this.grabWave = false;
        this.area.classList.remove('hover-wave');
      }
      this.changed();
    });
  }

  #fromChart(e) {
    return this.view.el.contains(e.target);
  }

  /**
   * Geste übernehmen: der Chart schwenkt nicht mit (block in #bindEvents hält mousedown/touchstart fern).
   * Bei der Maus kein preventDefault auf pointerdown – das unterdrückt bis zum Loslassen alle mousemove,
   * und das Fadenkreuz des Charts bliebe beim Ziehen eines Griffs an der Startstelle stehen.
   */
  #take(e) {
    this.owning = true;
    this.view.chart.stopScrolling(); // läuft der Chart nach einem Wisch noch nach, rutschte er unter dem Finger weg
    if (e.pointerType !== 'mouse') e.preventDefault();
  }

  #onDown(e) {
    this.touch = e.pointerType === 'touch' || e.pointerType === 'pen'; // für die Größe des Trefferbereichs der Griffe
    if (e.button !== 0 || !this.#fromChart(e)) return;
    const pt = this.view.localPoint(e);
    if (!this.#inMainPane(pt)) return;
    this.down = { ...pt, moved: false };

    if (this.tool !== 'cursor') {
      this.#take(e);
      if (e.pointerType === 'touch' || e.pointerType === 'pen') {
        // Touch: nicht hier setzen – Wischen verschiebt das Fadenkreuz, Tippen setzt (#onUp)
        if (!this.aim) {
          const r = this.view.mainPaneRect();
          this.aim = { x: r.w / 2, y: r.h / 2 };
        }
        this.aimDrag = { x: pt.x, y: pt.y, ax: this.aim.x, ay: this.aim.y };
        return;
      }
      this.aim = null; // Maus: Punkt direkt unter dem Zeiger
      this.#placePoint(pt);
      return;
    }
    // Elliott: Hauptwellenpunkt anfassen und verschieben (die Engine rechnet beim Loslassen neu)
    const wh = this.cursorStyle === 'eraser' ? null : this.#waveHit(pt);
    if (wh) {
      this.#take(e);
      this.waveDrag = { index: wh.index };
      this.hoverWave = wh.index;
      this.touchAim = e.pointerType === 'mouse' ? null : pt;
      this.area.classList.add('dragging');
      this.emit('waveDragStart', { index: wh.index });
      this.changed();
      return;
    }
    if (this.hidden) return;

    const hit = this.#hitTest(pt);
    if (hit && this.cursorStyle === 'eraser') {
      // Radierer: angeklickte Zeichnung löschen (gesperrte bleiben)
      this.#take(e);
      this.remove(hit.id);
      return;
    }
    // Finger auf einer (noch nicht ausgewählten) Zeichnung: nicht übernehmen – der Chart verschiebt sich
    // ganz normal. Ausgewählt wird nur bei kurzem Antippen ohne Bewegen (#onUp); Halten wählt nicht aus.
    if (hit && e.pointerType === 'touch' && hit.id !== this.selectedId && this.cursorStyle !== 'eraser') {
      this.down.tapId = hit.id;
      this.down.at = performance.now();
      return;
    }
    if (hit) {
      this.#take(e);
      if (hit.id !== this.selectedId) this.select(hit.id);
      const d = this.selected;
      if (d.locked) return; // gesperrt: nur auswählen
      // Volumenprofile, verankerter VWAP: Klick auf den Körper wählt nur aus – verschieben nur über die Griffe
      if (hit.handle < 0 && (HANDLE_ONLY.has(d.type) || this.custom?.has(d.type))) return; // Options-Levels: Preis kommt aus den Daten
      const at = hit.label ? this.view.toXY(d.points[hit.handle]) : null;
      this.drag = {
        id: d.id,
        handle: hit.handle,
        start: this.view.fromXY(pt.x, pt.y, false),
        orig: JSON.parse(JSON.stringify(d.points)),
        snap: false,
        // an der Zahl gegriffen: der Punkt hält seinen Abstand zum Finger/Zeiger (springt nicht unter ihn)
        label: hit.label ? hit.handle : null,
        off: at ? { x: at.x - pt.x, y: at.y - pt.y } : null,
      };
      this.touchAim = e.pointerType === 'mouse' ? null : pt;
      this.area.classList.add('dragging');
      this.changed();
    } else if (this.selectedId) {
      this.select(null);
    }
  }

  #onMove(e) {
    if (e.pointerType === 'mouse') this.touch = false;
    const pt = this.view.localPoint(e);
    this.mouse = pt;
    if (this.down && Math.hypot(pt.x - this.down.x, pt.y - this.down.y) > 4) this.down.moved = true;

    if (this.aimDrag) {
      // Fadenkreuz um die Fingerbewegung verschieben (im Chartbereich halten)
      const r = this.view.mainPaneRect();
      const a = this.aimDrag;
      this.aim = {
        x: Math.min(Math.max(a.ax + pt.x - a.x, 0), r.w - 1),
        y: Math.min(Math.max(a.ay + pt.y - a.y, 0), r.h - 1),
      };
      if (this.draft) {
        const cp = this.#chartPoint(this.aim);
        if (cp) this.draft.points[this.draft.points.length - 1] = cp;
      }
      this.changed();
      return;
    }
    if (e.pointerType === 'touch' && this.aim) return; // Touch ohne Aufsetzen im Chart: nichts
    if (this.touchAim && (this.drag || this.waveDrag)) {
      this.touchAim = pt;
      this.changed();
    }

    if (this.draft) {
      const cp = this.#chartPoint(pt);
      if (cp) this.draft.points[this.draft.points.length - 1] = cp;
      this.changed();
      return;
    }
    if (this.drag) {
      this.#dragTo(pt);
      return;
    }
    if (this.waveDrag) {
      const cp = this.view.fromXY(pt.x, pt.y, true);
      if (cp) this.emit('waveDrag', { index: this.waveDrag.index, time: cp.time, price: cp.price });
      return;
    }
    if (this.tool === 'cursor' && !e.buttons) {
      // Griffe der Hauptwellen zeigen, sobald die Maus in die Nähe eines Wellenpunkts kommt
      const near = this.#inMainPane(pt) ? this.#waveHit(pt, 40) : null;
      const grab = near && this.#waveHit(pt);
      if ((near?.index ?? null) !== (this.hoverWave ?? null) || !!grab !== !!this.grabWave) {
        this.hoverWave = near?.index ?? null;
        this.grabWave = !!grab;
        this.area.classList.toggle('hover-wave', !!grab);
        this.changed();
      }
    }
    if (this.tool === 'cursor' && !this.hidden && !e.buttons) {
      const hit = this.#inMainPane(pt) ? this.#hitTest(pt) : null;
      const id = hit?.id ?? null;
      if (id !== this.hoverId) {
        this.hoverId = id;
        this.area.classList.toggle('hover-drawing', !!id);
        this.changed();
      }
    }
    if (this.tool !== 'cursor') this.changed();
  }

  #onUp(e) {
    const down = this.down;
    this.down = null;
    // Touch: kurzes Antippen einer Zeichnung (ohne Wischen, nicht gehalten) wählt sie aus
    if (down?.tapId != null && e.type === 'pointerup' && !down.moved && performance.now() - down.at < TAP_MS) {
      if (this.items.some((d) => d.id === down.tapId)) this.select(down.tapId);
    }
    if (this.aimDrag) {
      // Tippen (ohne Wischen): Punkt am Fadenkreuz setzen
      this.aimDrag = null;
      this.owning = false;
      if (down && !down.moved && this.aim && this.tool !== 'cursor') this.#placePoint({ ...this.aim });
      return;
    }
    if (this.touchAim) {
      this.touchAim = null;
      this.changed(); // Fadenkreuz wieder ausblenden
    }
    if (this.waveDrag) {
      this.waveDrag = null;
      this.area.classList.remove('dragging');
      this.emit('waveDrop', {});
      this.changed();
    }
    if (this.drag) {
      const d = this.selected;
      if (d && JSON.stringify(d.points) !== JSON.stringify(this.drag.orig)) {
        const now = d.points;
        d.points = this.drag.orig;
        this.#snapshot();
        d.points = now;
        this.#save();
      }
      this.drag = null;
      this.area.classList.remove('dragging');
    }
    // Ziehen beim Anlegen: 2-Punkt-Werkzeug mit gedrückter Maus aufziehen
    if (this.draft && down?.moved && TOOLS[this.draft.type].n === 2 && this.draft.points.length === 2) {
      this.#commitDraft();
    }
    this.owning = false;
  }

  #onDblClick(e) {
    if (this.tool !== 'cursor' || !this.#fromChart(e)) return;
    const pt = this.view.localPoint(e);
    const hit = this.#hitTest(pt);
    const d = hit && this.items.find((x) => x.id === hit.id);
    if (d?.type === 'text') this.editText(d);
    else if (d) {
      this.select(d.id);
      this.openSettings();
    }
  }

  /** Einstellungsdialog der ausgewählten Zeichnung (Vorschau sofort, Abbrechen nimmt zurück). */
  openSettings() {
    const d = this.selected;
    if (!d) return;
    const orig = JSON.parse(JSON.stringify(d));
    this.#snapshot();
    const undoLen = this.undoStack.length;
    const apply = (patch) => {
      for (const [k, v] of Object.entries(patch)) {
        if (v === undefined) delete d[k];
        else d[k] = v;
      }
      this.changed();
    };
    openDrawingSettings(d, {
      label: TOOLS[d.type]?.label || d.type,
      current: () => d,
      preview: apply,
      commit: () => {
        this.#save();
        this.emit('selection', this.selected);
      },
      cancel: () => {
        for (const k of Object.keys(d)) delete d[k];
        Object.assign(d, orig);
        if (this.undoStack.length === undoLen) this.undoStack.pop(); // keine Änderung -> kein Rückgängig-Schritt
        this.emit('history');
        this.changed();
        this.emit('selection', this.selected);
      },
      reopen: () => this.openSettings(),
    });
  }

  // ================================================================ Anlegen
  #placePoint(pt) {
    const type = this.tool;
    const def = TOOLS[type];
    const cp = this.#chartPoint(pt);
    if (!cp) return;

    if (def.n === 1) {
      if (type === 'text') return this.#askText(pt, cp);
      const d = this.#newDrawing(type, [cp]);
      if (type === 'long' || type === 'short') this.#initPosition(d);
      this.#commit(d);
      return;
    }
    if (!this.draft) {
      this.draft = { type, points: [cp, { ...cp }] };
    } else {
      this.draft.points[this.draft.points.length - 1] = cp;
      if (this.draft.points.length >= def.n) return this.#commitDraft();
      this.draft.points.push({ ...cp });
    }
    this.changed();
  }

  #commitDraft() {
    const { type, points } = this.draft;
    this.draft = null;
    // zwei gleiche Punkte ergeben keine Linie
    if (points.length === 2 && points[0].time === points[1].time && points[0].price === points[1].price && type !== 'measure') return this.changed();
    const d = this.#newDrawing(type, points);
    initForecast(d, this.view); // z. B. Kerzenmuster: markierte Kerzen kopieren
    this.#commit(d);
  }

  /** Mehrere fertige Zeichnungen auf einmal anlegen (ein Rückgängig-Schritt), z. B. aus der Elliott-Analyse. */
  addMany(list) {
    if (!list?.length) return 0;
    this.#snapshot();
    for (const d of list) this.items.push({ ...structuredClone(d), id: ++uid });
    this.#save();
    this.select(null);
    this.changed();
    return list.length;
  }

  /** Objekt ohne Punkte direkt anlegen und auswählen (Options-Levels: { type, color, width, style, opts }). */
  addObject(obj) {
    const tpl = templateFor(obj.type);
    this.#commit({ id: ++uid, ...structuredClone(obj), ...(tpl ? structuredClone(tpl) : {}) });
  }

  #newDrawing(type, points) {
    const dark = this.view.theme.bg === '#000000';
    const color = type === 'fib' || type === 'fibext' ? '#787b86' : dark ? '#ffffff' : COLORS[0];
    const tpl = templateFor(type);
    return { id: ++uid, type, points: points.map((p) => ({ time: p.time, price: p.price, ...(p.span ? { span: p.span } : {}) })), color, width: 2, style: 'solid', ...(tpl ? structuredClone(tpl) : {}) };
  }

  #commit(d) {
    this.#snapshot();
    this.items.push(d);
    this.#save();
    if (!this.stayInTool) this.setTool('cursor');
    this.select(d.id);
  }

  #initPosition(d) {
    const p0 = d.points[0];
    const rect = this.view.mainPaneRect();
    const top = this.view.series.coordinateToPrice(0), bottom = this.view.series.coordinateToPrice(rect.h);
    const range = Math.abs(top - bottom) || p0.price * 0.05;
    const dir = d.type === 'long' ? 1 : -1;
    const l0 = this.view.timeToLogical(p0.time);
    const end = this.view.logicalToTime(l0 + 25);
    d.points = [p0, { time: end, price: p0.price + dir * range * 0.1 }, { time: p0.time, price: p0.price - dir * range * 0.05 }];
  }

  #askText(pt, cp) {
    const inp = this.textInput;
    inp.value = '';
    inp.hidden = false;
    inp.style.left = pt.x + this.view.paneLeft + 'px';
    inp.style.top = pt.y - 14 + 'px';
    inp.placeholder = tr('Text eingeben, Enter');
    setTimeout(() => inp.focus());
    this.#textDone = (ok) => {
      const text = inp.value.trim();
      this.#hideText();
      if (ok && text) {
        const d = this.#newDrawing('text', [cp]);
        d.text = text;
        this.#commit(d);
      } else this.setTool('cursor');
    };
  }

  editText(d) {
    const xy = this.view.toXY(d.points[0]);
    if (!xy) return;
    const inp = this.textInput;
    inp.value = d.text || '';
    inp.hidden = false;
    inp.style.left = xy.x + this.view.paneLeft + 'px';
    inp.style.top = xy.y - 14 + 'px';
    setTimeout(() => {
      inp.focus();
      inp.select();
    });
    this.#textDone = (ok) => {
      const text = inp.value.trim();
      this.#hideText();
      if (ok && text && text !== d.text) this.styleSelected({ text });
    };
  }

  #textDone = null;
  #hideText() {
    this.textInput.hidden = true;
    this.#textDone = null;
  }
  textKey(e) {
    if (!this.#textDone) return;
    if (e.key === 'Enter') this.#textDone(true);
    else if (e.key === 'Escape') this.#textDone(false);
  }
  textBlur() {
    this.#textDone?.(true);
  }

  cancel() {
    if (this.draft || this.tool !== 'cursor') this.setTool('cursor');
    else this.select(null);
  }

  // ================================================================ Verschieben
  #dragTo(pt) {
    const d = this.selected;
    if (!d) return;
    const g = this.drag;
    if (g.handle >= 0) {
      const cp = this.#chartPoint(g.off ? { x: pt.x + g.off.x, y: pt.y + g.off.y } : pt);
      if (!cp) return;
      const pts = g.orig.map((p) => ({ ...p }));
      if ((d.type === 'long' || d.type === 'short')) {
        if (g.handle === 0) { // Einstieg: Preis + Startzeit
          pts[0] = cp;
          pts[2].time = cp.time;
        } else if (g.handle === 1) pts[1] = cp; // Ziel + Ende
        else pts[2].price = cp.price; // Stopp
      } else if (d.type === 'hline' || d.type === 'hray') {
        pts[0] = d.type === 'hline' ? { time: pts[0].time, price: cp.price } : cp;
      } else pts[g.handle] = cp;
      d.points = pts;
    } else {
      const now = this.view.fromXY(pt.x, pt.y, false);
      if (!now || !g.start) return;
      const dl = Math.round(now.logical - g.start.logical);
      const dp = now.price - g.start.price;
      d.points = g.orig.map((p) => ({
        time: this.view.logicalToTime(this.view.timeToLogical(p.time) + dl),
        price: p.price + dp,
        ...(p.span ? { span: p.span } : {}),
      }));
    }
    this.changed();
  }

  // ================================================================ Treffer
  /** Verschiebbarer Hauptwellenpunkt der Elliott-Zählung in der Nähe (radius in px): { index } oder null. */
  #grabR() { return this.touch ? GRAB_TOUCH : GRAB_MOUSE; }

  #waveHit(pt, radius = this.#grabR()) {
    if (!this.waves) return null;
    let best = null, bestD = radius;
    for (const layer of this.waves) {
      if (!layer.editable) continue;
      for (const p of layer.points) {
        if (p.editIndex == null) continue;
        const xy = this.view.toXY(p);
        const d = xy ? Math.hypot(xy.x - pt.x, xy.y - pt.y) : Infinity;
        if (d <= bestD) {
          bestD = d;
          best = { index: p.editIndex };
        }
      }
    }
    return best;
  }

  #hitTest(pt) {
    const sel = this.selected;
    // Griffe der Auswahl haben Vorrang
    if (sel) {
      const hs = this.#handles(sel);
      // nächster Griff gewinnt (bei großem Trefferbereich können sich Griffe kleiner Zeichnungen überlappen)
      let best = -1, bestD = this.#grabR();
      for (let i = 0; i < hs.length; i++) {
        const dd = hs[i] ? Math.hypot(hs[i].x - pt.x, hs[i].y - pt.y) : Infinity;
        if (dd <= bestD) { bestD = dd; best = i; }
      }
      // Zahl der Elliott-Zeichnung: gewinnt, wenn der Zeiger näher an ihr als am Griff liegt
      const li = visibleOn(sel, this.view.tf) ? this.#elliottLabelAt(sel, pt) : -1;
      const lb = li >= 0 ? this.#elliottLabelBoxes(sel, sel.points.map((p) => this.view.toXY(p)))[li] : null;
      if (lb && (best < 0 || Math.hypot(lb.x - pt.x, lb.y - pt.y) < bestD)) return { id: sel.id, handle: li, label: true };
      if (best >= 0) return { id: sel.id, handle: best };
    }
    // Elliott: eine Wellen-Zahl anfassen wählt die Zeichnung aus und verschiebt ihren Punkt
    for (let i = this.items.length - 1; i >= 0; i--) {
      const d = this.items[i];
      if (d === sel || !visibleOn(d, this.view.tf)) continue;
      const li = this.#elliottLabelAt(d, pt);
      if (li >= 0) return { id: d.id, handle: li, label: true };
    }
    for (let i = this.items.length - 1; i >= 0; i--) {
      const d = this.items[i];
      if (!visibleOn(d, this.view.tf)) continue;
      if (this.#hitShape(d, pt)) return { id: d.id, handle: -1 };
    }
    return null;
  }

  #handles(d) {
    if (this.custom?.has(d.type)) return []; // Options-Levels: keine Griffe
    const ph = profileHandles(d, this.view); // Volumenprofile: Ecken oben links / unten rechts
    if (ph) return ph;
    const xy = d.points.map((p) => this.view.toXY(p));
    if (d.type === 'hline') {
      const r = this.view.mainPaneRect();
      return xy[0] ? [{ x: r.w / 2, y: xy[0].y }] : [];
    }
    return xy;
  }

  #hitShape(d, pt) {
    if (this.custom?.has(d.type)) return this.custom.hit(this.measure, d, this.view.mainPaneRect(), pt);
    const xy = d.points.map((p) => this.view.toXY(p));
    if (xy.some((p) => !p)) return false;
    const r = this.view.mainPaneRect();
    if (shapeFn(d.type)) return hitExtra(shapeFn(d.type)({ view: this.view, r, xy, d, digits: this.view.precision }), pt, HIT);
    const [a, b, c] = xy;
    const near = (p, q) => distSeg(pt, p, q) <= HIT;
    switch (d.type) {
      case 'trend':
        return near(...this.#trendEnds(d, a, b, r));
      case 'arrow':
        return near(a, b);
      case 'ray':
        return near(a, extendTo(a, b, r));
      case 'extended':
        return near(extendTo(b, a, r), extendTo(a, b, r));
      case 'hline':
        return Math.abs(pt.y - a.y) <= HIT;
      case 'hray':
        return Math.abs(pt.y - a.y) <= HIT && pt.x >= a.x - HIT;
      case 'vline':
        return Math.abs(pt.x - a.x) <= HIT;
      case 'channel': {
        const off = this.#channelOffset(xy);
        const a2 = { x: a.x, y: a.y + off }, b2 = { x: b.x, y: b.y + off };
        return near(a, b) || near(a2, b2) || pointInPoly(pt, [a, b, b2, a2]);
      }
      case 'rect':
      case 'measure':
        return inRect(pt, a, b, HIT);
      case 'fib':
      case 'fibext': {
        if (d.type === 'fibext' && !c) return near(a, b);
        const { x0, x1, rows } = this.#fibRows(d, xy, r);
        if (near(a, b) || (c && near(b, c))) return true;
        return pt.x >= x0 - HIT && pt.x <= x1 + HIT && rows.some((row) => Math.abs(pt.y - row.y) <= HIT);
      }
      case 'long':
      case 'short':
        return inRect(pt, { x: a.x, y: b.y }, { x: b.x, y: c.y }, 2);
      case 'text': {
        const w = this.#textWidth(d);
        return pt.x >= a.x - 4 && pt.x <= a.x + w + 4 && pt.y >= a.y - 18 && pt.y <= a.y + 6;
      }
      default:
        if (d.type.startsWith('elliott')) {
          for (let i = 1; i < xy.length; i++) if (near(xy[i - 1], xy[i])) return true;
          return this.#elliottLabelAt(d, pt, xy) >= 0; // auch die Zahlen
        }
        return false;
    }
  }

  /**
   * Level von Fib-Retracement (Punkte a→b) und trendbasierter Extension (Weg a→b ab c).
   * Beachtet die Einstellungen: eigene Level, Umkehren, nach links/rechts verlängern.
   */
  #fibRows(d, xy, r) {
    const [a, b, c] = xy;
    const [pa, pb, pc] = d.points;
    let x0, x1;
    if (d.type === 'fibext') {
      // Breite in Kerzen (wie der Weg a→b, mindestens 3), nicht in Pixeln: so bleibt die Extension
      // beim Zoomen und bei anderer Fenstergröße fest an Zeit und Kurs verankert.
      const v = this.view;
      const la = v.timeToLogical(pa.time), lb = v.timeToLogical(pb.time), lc = v.timeToLogical(pc.time);
      const xe = la == null || lb == null || lc == null ? null : v.logicalToX(lc + Math.max(Math.abs(lb - la), 3));
      x0 = c.x;
      x1 = xe ?? c.x + Math.abs(b.x - a.x);
    } else {
      x0 = Math.min(a.x, b.x);
      x1 = Math.max(a.x, b.x);
    }
    if (opt(d, 'extendLeft')) x0 = 0;
    if (opt(d, 'extendRight')) x1 = (r || this.view.mainPaneRect()).w;
    const rev = opt(d, 'reverse');
    const rows = [];
    for (const { v: lv, color: col } of levelsOf(d)) {
      let price;
      if (d.type === 'fibext') price = pc.price + (pb.price - pa.price) * (rev ? -lv : lv);
      else price = rev ? pa.price + (pb.price - pa.price) * lv : pb.price + (pa.price - pb.price) * lv;
      const y = this.view.series.priceToCoordinate(price);
      if (y != null) rows.push({ lv, col, price, y });
    }
    rows.sort((p, q) => p.lv - q.lv);
    return { x0, x1, rows };
  }

  /** Endpunkte einer Trendlinie (ggf. nach links/rechts bis zum Rand verlängert). */
  #trendEnds(d, a, b, r) {
    let [p, q] = a.x <= b.x ? [a, b] : [b, a]; // p links, q rechts
    const P = p, Q = q;
    if (opt(d, 'extendRight')) q = extendTo(P, Q, r);
    if (opt(d, 'extendLeft')) p = extendTo(Q, P, r);
    return [p, q];
  }

  #channelOffset(xy) {
    const [a, b, c] = xy;
    if (!c) return 0;
    const t = b.x === a.x ? 0 : (c.x - a.x) / (b.x - a.x);
    return c.y - (a.y + (b.y - a.y) * t);
  }

  #textWidth(d) {
    this.measure.font = `${12 + (d.width || 2) * 2}px -apple-system, Segoe UI, sans-serif`;
    return this.measure.measureText(d.text || '').width;
  }

  // ================================================================ Zeichnen
  /** Alle Zeichnungen malen (ruft der Chart auf, über Kerzen und Indikatoren). Pixel im Kursbereich. */
  #paint(ctx) {
    const view = this.view;
    this.wavesShown = null;
    if (!view.bars.length) return;
    const r = view.mainPaneRect();
    if (this.autoFibs) guarded(ctx, () => this.#drawAutoFibs(ctx, r));
    if (this.waves) guarded(ctx, () => this.#drawWaves(ctx, r));
    if (this.hidden) return;
    for (const d of this.items) {
      if (visibleOn(d, view.tf)) guarded(ctx, () => this.#draw(ctx, d, r, d.id === this.selectedId || d.id === this.hoverId));
    }
    if (this.draft) guarded(ctx, () => this.#draw(ctx, { ...this.#newDrawing(this.draft.type, this.draft.points), draft: true }, r, true));
  }

  /** Was über dem Fadenkreuz liegt: Griffe und beim Zeichnen mit dem Finger der Zielpunkt. */
  #paintTop(ctx) {
    if (!this.view.bars.length) return;
    if (this.hoverWave != null || this.waveDrag) this.#drawWaveGrips(ctx);
    const sel = this.hidden ? null : this.selected;
    if (sel) this.#drawHandles(ctx, sel);
    if (this.aim && this.tool !== 'cursor') this.#drawAim(ctx, this.view.mainPaneRect());
  }

  /**
   * Zeichnen mit dem Finger: das Fadenkreuz des Charts dorthin setzen, wo der nächste Tipp setzt (aim) bzw. wo gerade
   * gezogen wird (touchAim) – eingerastet wie ein Zeichenpunkt (Kerze, mit Magnet O/H/T/S). Bewegt sich der Chart
   * darunter, wird neu eingerastet (update in setDrawings).
   */
  #syncAim() {
    const view = this.view;
    const pt = this.aim && this.tool !== 'cursor' ? this.aim : this.drag || this.waveDrag ? this.touchAim : null;
    if (!pt || !view.bars.length) {
      this.aimAt = null;
      if (this.aimShown) {
        this.aimShown = false;
        view.chart.clearCrosshairPoint();
      }
      return;
    }
    const r = view.mainPaneRect();
    const cp = this.#chartPoint(pt);
    const xy = (cp && view.toXY(cp)) || pt;
    this.aimAt = xy;
    this.aimShown = true;
    view.chart.setCrosshairPoint(Math.min(Math.max(xy.x, 0), r.w - 1), Math.min(Math.max(xy.y, 0), r.h - 1));
  }

  /** Zielpunkt beim Zeichnen mit dem Finger (Mitte des Fadenkreuzes) und der Hinweis unten. */
  #drawAim(ctx, r) {
    const t = this.view.theme;
    const xy = this.aimAt || this.aim;
    ctx.fillStyle = t.accent || '#2962ff';
    ctx.beginPath();
    ctx.arc(xy.x, xy.y, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = t.bg || '#000';
    ctx.lineWidth = 2;
    ctx.stroke();
    this.#drawAimHint(ctx, r, t.text || '#ffffff', t);
  }

  /** Hinweis unten in der Mitte: welcher Punkt als Nächstes kommt. */
  #drawAimHint(ctx, r, col, t) {
    ctx.save();
    const n = TOOLS[this.tool]?.n || 1;
    const k = (this.draft ? this.draft.points.length : 1);
    const hint = n > 1 ? tr('Punkt {k} von {n} · Wischen bewegt, Tippen setzt', { k, n }) : tr('Wischen bewegt, Tippen setzt');
    ctx.font = '600 13px -apple-system, Segoe UI, sans-serif';
    const hw = ctx.measureText(hint).width + 20;
    const hx = Math.max(4, (r.w - hw) / 2), hy = r.h - 38; // unten: oben stehen Symbol- und Elliott-Zeile
    ctx.globalAlpha = 0.9;
    ctx.fillStyle = t.bg || '#000';
    roundRect(ctx, hx, hy, hw, 26, 13);
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.fillStyle = col;
    ctx.textBaseline = 'middle';
    ctx.fillText(hint, hx + 10, hy + 13);
    ctx.restore();
  }

  #lineStyle(ctx, d) {
    ctx.strokeStyle = d.color;
    ctx.fillStyle = d.color;
    ctx.lineWidth = d.width || 2;
    ctx.setLineDash(d.style === 'dashed' ? [8, 5] : d.style === 'dotted' ? [2, 4] : []);
  }

  #draw(ctx, d, r, emphasized) {
    if (this.custom?.has(d.type)) return this.custom.paint(ctx, d, r, emphasized);
    const xy = d.points.map((p) => this.view.toXY(p));
    if (xy.some((p) => !p)) return;
    if (shapeFn(d.type)) return paintExtra(ctx, shapeFn(d.type)({ view: this.view, r, xy, d, digits: this.view.precision }), emphasized, d);
    const [a, b, c] = xy;
    ctx.save();
    this.#lineStyle(ctx, d);
    if (emphasized) ctx.lineWidth += 0.5;
    const line = (p, q) => {
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(q.x, q.y);
      ctx.stroke();
    };
    const t = this.view.theme;
    const digits = this.view.precision;

    switch (d.type) {
      case 'trend':
        line(...this.#trendEnds(d, a, b, r));
        break;
      case 'arrow': {
        line(a, b);
        const ang = Math.atan2(b.y - a.y, b.x - a.x), L = 10 + ctx.lineWidth * 2;
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.moveTo(b.x, b.y);
        ctx.lineTo(b.x - L * Math.cos(ang - 0.45), b.y - L * Math.sin(ang - 0.45));
        ctx.lineTo(b.x - L * Math.cos(ang + 0.45), b.y - L * Math.sin(ang + 0.45));
        ctx.closePath();
        ctx.fill();
        break;
      }
      case 'ray':
        line(a, extendTo(a, b, r));
        break;
      case 'extended':
        line(extendTo(b, a, r), extendTo(a, b, r));
        break;
      case 'hline':
        line({ x: 0, y: a.y }, { x: r.w, y: a.y });
        this.#priceTag(ctx, d.points[0].price, a.y, d.color, r);
        break;
      case 'hray':
        line(a, { x: r.w, y: a.y });
        this.#priceTag(ctx, d.points[0].price, a.y, d.color, r);
        break;
      case 'vline':
        line({ x: a.x, y: 0 }, { x: a.x, y: r.h });
        break;
      case 'channel': {
        if (!c) { line(a, b); break; }
        const off = this.#channelOffset(xy);
        const a2 = { x: a.x, y: a.y + off }, b2 = { x: b.x, y: b.y + off };
        ctx.globalAlpha = 0.12;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.lineTo(b2.x, b2.y); ctx.lineTo(a2.x, a2.y);
        ctx.closePath();
        ctx.fill();
        ctx.globalAlpha = 1;
        line(a, b);
        line(a2, b2);
        ctx.setLineDash([4, 4]);
        ctx.lineWidth = 1;
        line({ x: a.x, y: (a.y + a2.y) / 2 }, { x: b.x, y: (b.y + b2.y) / 2 });
        break;
      }
      case 'rect': {
        ctx.globalAlpha = 0.15;
        ctx.fillRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y));
        ctx.globalAlpha = 1;
        ctx.strokeRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y));
        break;
      }
      case 'fib':
      case 'fibext': {
        if (d.type === 'fibext' && !c) { ctx.setLineDash([4, 4]); line(a, b); break; }
        const { x0, x1, rows } = this.#fibRows(d, xy, r);
        const fillA = d.fill === false ? 0 : 0.08 * (d.fillOpacity ?? 100) / 100;
        const labels = d.labels !== false, prices = opt(d, 'showPrices') !== false, right = opt(d, 'labelPos') === 'right';
        ctx.font = '11px -apple-system, Segoe UI, sans-serif';
        ctx.textBaseline = 'bottom';
        ctx.textAlign = right ? 'right' : 'left';
        rows.forEach((row, i) => {
          const next = rows[i + 1];
          if (next && fillA > 0) {
            ctx.globalAlpha = Math.min(1, fillA);
            ctx.fillStyle = row.col;
            ctx.fillRect(x0, Math.min(row.y, next.y), x1 - x0, Math.abs(next.y - row.y));
            ctx.globalAlpha = 1;
          }
          ctx.strokeStyle = row.col;
          ctx.lineWidth = Math.max(1, (d.width || 2) - 1);
          ctx.setLineDash(d.style === 'dashed' ? [8, 5] : d.style === 'dotted' ? [2, 4] : []);
          line({ x: x0, y: row.y }, { x: x1, y: row.y });
          if (labels) {
            ctx.fillStyle = row.col;
            ctx.fillText(prices ? `${row.lv} (${fmtNum(row.price, digits)})` : String(row.lv), right ? x1 - 4 : x0 + 4, row.y - 2);
          }
        });
        ctx.textAlign = 'left';
        ctx.strokeStyle = d.color;
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 4]);
        line(a, b);
        if (c) line(b, c);
        break;
      }
      case 'measure': {
        const p0 = d.points[0], p1 = d.points[1];
        const up = p1.price >= p0.price;
        const col = up ? '#2962ff' : t.down || '#f23645';
        ctx.fillStyle = col;
        ctx.globalAlpha = 0.15;
        ctx.fillRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y));
        ctx.globalAlpha = 1;
        ctx.strokeStyle = col;
        ctx.lineWidth = 1.5;
        ctx.setLineDash([]);
        const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
        arrowLine(ctx, { x: mx, y: a.y }, { x: mx, y: b.y });
        arrowLine(ctx, { x: a.x, y: my }, { x: b.x, y: my });
        const diff = p1.price - p0.price, pct = p0.price ? (diff / p0.price) * 100 : 0;
        const bars = Math.round(this.view.timeToLogical(p1.time) - this.view.timeToLogical(p0.time));
        const lines = [`${diff >= 0 ? '+' : ''}${fmtNum(diff, digits)} (${pct >= 0 ? '+' : ''}${pct.toFixed(2)} %)`, `${tr('{n} Kerzen', { n: bars })}, ${durationText(Math.abs(p1.time - p0.time))}`];
        this.#labelBox(ctx, lines, mx, up ? Math.min(a.y, b.y) - 8 : Math.max(a.y, b.y) + 8, col, up ? 'above' : 'below');
        break;
      }
      case 'long':
      case 'short': {
        const p = d.points;
        const left = Math.min(a.x, b.x), width = Math.abs(b.x - a.x);
        const yE = a.y, yT = b.y, yS = c.y;
        ctx.setLineDash([]);
        const up = opt(d, 'profitColor') || t.up || '#089981', down = opt(d, 'lossColor') || t.down || '#f23645';
        const fillA = d.fill === false ? 0 : Math.min(1, 0.2 * (d.fillOpacity ?? 100) / 100);
        if (fillA > 0) {
          ctx.globalAlpha = fillA;
          ctx.fillStyle = up;
          ctx.fillRect(left, Math.min(yE, yT), width, Math.abs(yT - yE));
          ctx.fillStyle = down;
          ctx.fillRect(left, Math.min(yE, yS), width, Math.abs(yS - yE));
          ctx.globalAlpha = 1;
        }
        ctx.strokeStyle = '#787b86';
        ctx.lineWidth = 1;
        line({ x: left, y: yE }, { x: left + width, y: yE });
        // Beschriftungen wie bei TradingView – nur solange die Position ausgewählt ist (oder unter der Maus)
        if (!emphasized && d !== this.draft) break;
        const entry = p[0].price, target = p[1].price, stop = p[2].price;
        const dir = d.type === 'long' ? 1 : -1;
        const rew = Math.abs(target - entry), risk = Math.abs(entry - stop);
        const rr = risk ? +(rew / risk).toFixed(2) : '–';
        // Kontogröße 1000, Risiko 25 % (TradingView-Standard) → Stückzahl aus dem Abstand zum Stopp
        const account = d.account ?? 1000, riskPct = d.risk ?? 25;
        const rawQty = risk ? (account * riskPct / 100) / risk : 0;
        const qty = rawQty >= 1 ? Math.floor(rawQty) : +rawQty.toFixed(4);
        const tick = 10 ** -digits;
        const num = (v, n) => fmtNum(v, n);
        const ticks = (diff) => num(+(Math.abs(diff) / tick).toFixed(1), Math.abs(diff) / tick % 1 ? 1 : 0);
        const pct = (diff) => (Math.abs(diff) / entry * 100).toFixed(3);
        // offener G&V: letzter Kurs gegen Einstieg, sobald die Kerzen den Einstieg erreicht haben
        const lastBar = this.view.bars.at(-1);
        const openPnl = lastBar && lastBar.time >= p[0].time ? (lastBar.close - entry) * dir * qty : 0;
        const cx = left + width / 2;
        this.#labelBox(ctx, [`${tr('Ziel')}: ${fmtNum(target, digits)} (${pct(target - entry)}%) ${ticks(target - entry)}, ${tr('Betrag')}: ${num(account + qty * rew, 2).replace(/[.,]00$/, '')}`],
          cx, yT < yE ? yT - 6 : yT + 6, up, yT < yE ? 'above' : 'below', null, '#fff');
        this.#labelBox(ctx, [`${tr('Stopp')}: ${fmtNum(stop, digits)} (${pct(stop - entry)}%) ${ticks(stop - entry)}, ${tr('Betrag')}: ${num(account - qty * risk, 2).replace(/[.,]00$/, '')}`],
          cx, yS < yE ? yS - 6 : yS + 6, down, yS < yE ? 'above' : 'below', null, '#fff');
        this.#labelBox(ctx, [`${tr('Offener G&V')}: ${num(openPnl, digits)}, ${tr('Stk.')}: ${num(qty, qty % 1 ? 4 : 0)}`, `${tr('Chance/Risiko-Verhältnis')}: ${rr}`],
          cx, yS > yE ? yE + 14 : yE - 14, openPnl < 0 ? down : up, yS > yE ? 'below' : 'above', '#fff');
        break;
      }
      case 'text': {
        ctx.font = `${12 + (d.width || 2) * 2}px -apple-system, Segoe UI, sans-serif`;
        ctx.textBaseline = 'alphabetic';
        ctx.fillText(d.text || '', a.x, a.y);
        if (emphasized) {
          ctx.setLineDash([3, 3]);
          ctx.lineWidth = 1;
          const w = this.#textWidth(d);
          ctx.strokeRect(a.x - 4, a.y - 18 - d.width, w + 8, 24 + d.width);
        }
        break;
      }
      default:
        if (d.type.startsWith('elliott')) this.#drawElliott(ctx, d, xy);
    }
    ctx.restore();
  }

  /**
   * Elliott-Zeichnung: Welle (abschaltbar, Linienstärke/-art aus dem Stil) und Beschriftung im
   * Stil des gewählten Grades (römisch/arabisch, Klammern, Kreis, Größe).
   */
  #drawElliott(ctx, d, xy) {
    const { wrap, size } = elliottLabels(d, waveBase(d));
    const color = d.color;
    if (opt(d, 'wave') !== false || d.draft) {
      ctx.strokeStyle = color;
      ctx.lineWidth = d.width || 2;
      const dash = d.style === 'dashed' ? [8, 5] : d.style === 'dotted' ? [2, 4] : [];
      // projFrom: ab diesem Punkt Prognose (gestrichelt)
      const pf = d.projFrom > 0 ? d.projFrom : xy.length;
      for (const [from, to, ds] of [[0, pf, dash], [pf - 1, xy.length, [6, 4]]]) {
        if (to - from < 2) continue;
        ctx.setLineDash(ds);
        ctx.beginPath();
        for (let i = from; i < to; i++) (i > from ? ctx.lineTo(xy[i].x, xy[i].y) : ctx.moveTo(xy[i].x, xy[i].y));
        ctx.stroke();
      }
    }
    ctx.setLineDash([]);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const L of this.#elliottLabelBoxes(d, xy)) {
      if (!L) continue;
      const hot = d.id === this.selectedId && this.drag?.label === L.i; // gerade gezogene Zahl hervorheben
      if (wrap === 'circle' || hot) {
        ctx.beginPath();
        ctx.arc(L.x, L.y, L.r, 0, Math.PI * 2);
        ctx.fillStyle = this.view.theme.bg || '#fff';
        ctx.fill();
        ctx.strokeStyle = color;
        ctx.lineWidth = hot ? 2 : 1.3;
        ctx.stroke();
      }
      ctx.font = `bold ${size}px -apple-system, Segoe UI, sans-serif`;
      ctx.fillStyle = color;
      ctx.fillText(L.txt, L.x, L.y + 0.5);
    }
  }

  /**
   * Lage der Wellen-Zahlen einer Elliott-Zeichnung (Mitte und Radius in px), je Punkt oder null.
   * Gebraucht zum Zeichnen und zum Anfassen: eine Zahl lässt sich greifen wie der Punkt selbst.
   */
  #elliottLabelBoxes(d, xy) {
    const { texts, wrap, size } = elliottLabels(d, waveBase(d));
    const ctx = this.measure;
    ctx.font = `bold ${size}px -apple-system, Segoe UI, sans-serif`;
    return xy.map((p, i) => {
      const label = texts[i];
      if (!label || !p) return null;
      const txt = wrap === 'paren' ? `(${label})` : wrap === 'dparen' ? `((${label}))` : label;
      const nb = xy[i + 1] ?? xy[i - 1];
      const top = nb ? p.y <= nb.y : true; // Hochpunkt: Beschriftung darüber, Tiefpunkt darunter
      const r = Math.max(size * 0.75, ctx.measureText(txt).width / 2 + 3);
      // labelShift: Punkt teilt sich mit einer größeren Welle (Ende der Unterwelle 5 = Ende der Welle 1 …):
      // deren Zahl steht am Punkt, diese eine Stufe weiter außen
      const off = (size * 0.75 + 6) + (d.labelShift?.[i] || 0) * (2 * r + 3);
      return { i, txt, x: p.x, y: p.y + (top ? -off : off), r };
    });
  }

  /** Welche Wellen-Zahl einer Elliott-Zeichnung liegt unter pt? Index des Punkts oder -1. */
  #elliottLabelAt(d, pt, xy = d.points.map((p) => this.view.toXY(p))) {
    if (!d.type.startsWith('elliott')) return -1;
    let best = -1, bestD = Infinity;
    for (const L of this.#elliottLabelBoxes(d, xy)) {
      if (!L) continue;
      const dd = Math.hypot(L.x - pt.x, L.y - pt.y);
      if (dd <= L.r + (this.touch ? 10 : 4) && dd < bestD) { bestD = dd; best = L.i; }
    }
    return best;
  }

  /**
   * Zickzack mit Beschriftung. style: 'circle' (Kreis), 'paren' ((1)), 'plain' (1).
   * Ab projectedFrom gestrichelt. Leere Beschriftung = kein Etikett.
   */
  #drawPolyLabels(ctx, xy, labels, color, count, projectedFrom = Infinity, style = 'circle', size = 12) {
    for (let i = 1; i < count; i++) {
      ctx.setLineDash(i >= projectedFrom ? [6, 4] : []);
      ctx.beginPath();
      ctx.moveTo(xy[i - 1].x, xy[i - 1].y);
      ctx.lineTo(xy[i].x, xy[i].y);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.font = `bold ${size}px -apple-system, Segoe UI, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const r = Math.round(size * 0.75);
    for (let i = 0; i < count; i++) {
      const label = labels[i] ?? '';
      if (!label) continue;
      const p = xy[i];
      const nb = xy[i + 1] ?? xy[i - 1];
      const top = nb ? p.y <= nb.y : true;
      const ly = p.y + (top ? -(r + 5) : r + 5);
      if (style === 'circle') {
        ctx.beginPath();
        ctx.arc(p.x, ly, r, 0, Math.PI * 2);
        ctx.fillStyle = this.view.theme.bg || '#fff';
        ctx.fill();
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
      ctx.fillStyle = color;
      ctx.fillText(style === 'paren' ? `(${label})` : label, p.x, ly + 0.5);
    }
  }

  /**
   * Wellen der Engine, aufgeräumt:
   * - Detailstufe: Unterwellen erscheinen erst, wenn ihre Beine auf dem Bildschirm groß genug sind (Hineinzoomen),
   *   ihre Etiketten noch etwas später. Herausgezoomt bleiben nur die Hauptwellen.
   * - Linien: tiefere Ebenen zuerst und blasser, die Hauptwellen obenauf.
   * - Etiketten: Hauptwellen zuerst; würde ein Etikett ein schon gesetztes überdecken, entfällt es.
   */
  #drawWaves(ctx, r) {
    const prepared = [];
    for (const layer of this.waves) {
      const xy = layer.points.map((p) => this.view.toXY(p));
      if (xy.length < 2 || xy.some((p) => !p)) continue;
      if (Math.max(...xy.map((p) => p.x)) < -20 || Math.min(...xy.map((p) => p.x)) > r.w + 20) continue; // ganz außerhalb
      const depth = layer.depth ?? 0;
      let labels = true;
      if (depth > 0) {
        const legs = [];
        for (let i = 1; i < xy.length; i++) legs.push(Math.hypot(xy[i].x - xy[i - 1].x, xy[i].y - xy[i - 1].y));
        legs.sort((x, y) => x - y);
        const med = legs[legs.length >> 1];
        const narrow = r.w < 600; // Handy: Unterwellen erst bei stärkerem Hineinzoomen
        if (med < (depth === 1 ? 16 : narrow ? 110 : 40)) continue; // zu klein: gar nicht zeichnen
        labels = med >= (depth === 1 ? 28 : narrow ? 130 : 70);
      }
      // je Punkt: kürzeres der beiden anliegenden Beine (kurze Zacken bekommen bei Unterwellen kein Etikett)
      const leg = xy.map((p, i) => Math.min(...[xy[i - 1], xy[i + 1]].filter(Boolean).map((q) => Math.hypot(q.x - p.x, q.y - p.y))));
      prepared.push({ layer, xy, depth, labels, leg, firstProj: layer.points.findIndex((p) => p.projected) });
    }
    // 1) Linien
    for (const L of [...prepared].sort((x, y) => y.depth - x.depth)) {
      const { layer, xy, depth, firstProj } = L;
      ctx.save();
      ctx.globalAlpha = depth === 0 ? 1 : depth === 1 ? 0.7 : 0.45;
      ctx.strokeStyle = layer.color;
      ctx.lineWidth = layer.width ?? 2;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      for (let i = 1; i < xy.length; i++) {
        const proj = firstProj >= 0 && i >= firstProj;
        ctx.setLineDash(proj ? [6, 5] : []);
        ctx.globalAlpha = (depth === 0 ? 1 : depth === 1 ? 0.7 : 0.45) * (proj ? 0.75 : 1);
        ctx.beginPath();
        ctx.moveTo(xy[i - 1].x, xy[i - 1].y);
        ctx.lineTo(xy[i].x, xy[i].y);
        ctx.stroke();
      }
      ctx.restore();
    }
    // 2) Etiketten
    const bg = this.view.theme.bg || '#fff';
    const boxes = [];
    const hits = (b) => boxes.filter((o) => b.x < o.x + o.w && o.x < b.x + b.w && b.y < o.y + o.h && o.y < b.y + b.h);
    for (const L of [...prepared].sort((x, y) => x.depth - y.depth)) {
      if (!L.labels) continue;
      const { layer, xy, firstProj, depth, leg } = L;
      const minLeg = depth === 0 ? 0 : depth === 1 ? 20 : 34;
      const size = layer.size ?? 12;
      const style = layer.style || 'circle';
      ctx.save();
      ctx.setLineDash([]);
      ctx.font = `${style === 'circle' ? 'bold' : 600} ${size}px -apple-system, Segoe UI, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const rad = Math.round(size * 0.75);
      layer.points.forEach((pt, i) => {
        const label = pt.label;
        if (!label || leg[i] < minLeg) return;
        const p = xy[i];
        const nb = xy[i + 1] ?? xy[i - 1];
        const top = nb ? p.y <= nb.y : true; // Hochpunkt: Etikett darüber, Tiefpunkt darunter
        const txt = style === 'paren' ? `(${label})` : label;
        const w = Math.max(rad * 2, ctx.measureText(txt).width + 6);
        const h = Math.max(rad * 2, size + 4);
        let ly = p.y + (top ? -(h / 2 + 5) : h / 2 + 5);
        let box = { x: p.x - w / 2 - 1, y: ly - h / 2 - 1, w: w + 2, h: h + 2, ax: p.x, ay: p.y };
        // Überdeckt es ein Etikett am selben Punkt (Ende der Unterwelle 5 = Ende der Welle 1 …), eine Stufe
        // weiter nach außen statt wegzulassen; überdeckt es ein fremdes Etikett, entfällt es wie bisher
        for (let k = 0; ; k++) {
          const hit = hits(box);
          if (!hit.length) break;
          if (k >= 2 || !hit.every((o) => Math.abs(o.ax - p.x) < 1 && Math.abs(o.ay - p.y) < 1)) return;
          // direkt hinter das überdeckte Etikett
          ly = top ? Math.min(...hit.map((o) => o.y)) - h / 2 - 2 : Math.max(...hit.map((o) => o.y + o.h)) + h / 2 + 2;
          box = { ...box, y: ly - h / 2 - 1 };
        }
        boxes.push(box);
        const proj = firstProj >= 0 && i >= firstProj;
        ctx.globalAlpha = proj ? 0.8 : 1;
        if (style === 'circle') {
          ctx.beginPath();
          ctx.arc(p.x, ly, rad, 0, Math.PI * 2);
          ctx.fillStyle = bg;
          ctx.fill();
          ctx.strokeStyle = layer.color;
          ctx.lineWidth = 1.5;
          ctx.stroke();
        } else {
          // Rand in Hintergrundfarbe: lesbar auch über Kerzen
          ctx.lineWidth = 3;
          ctx.lineJoin = 'round';
          ctx.strokeStyle = bg;
          ctx.strokeText(txt, p.x, ly + 0.5);
        }
        ctx.fillStyle = layer.color;
        ctx.fillText(txt, p.x, ly + 0.5);
      });
      ctx.restore();
    }
    this.wavesShown = prepared; // gerade sichtbare Ebenen (für die Griffe)
  }

  /** Griffe der verschiebbaren Hauptwellenpunkte (bei Maus in der Nähe oder beim Ziehen). */
  #drawWaveGrips(ctx) {
    for (const { layer } of this.wavesShown || []) {
      if (!layer.editable) continue;
      for (const p of layer.points) {
        const xy = p.editIndex == null ? null : this.view.toXY(p);
        if (!xy) continue;
        const active = p.editIndex === (this.waveDrag?.index ?? this.hoverWave);
        drawGrip(ctx, xy.x, xy.y, active ? HANDLE_R + 2 : HANDLE_R); // aktiver Griff etwas größer
      }
    }
  }

  #drawHandles(ctx, d) {
    ctx.save();
    ctx.setLineDash([]);
    for (const h of this.#handles(d)) {
      if (h) drawGrip(ctx, h.x, h.y, HANDLE_R);
    }
    ctx.restore();
  }

  #priceTag(ctx, price, y, color, r) {
    const text = fmtNum(price, this.view.precision);
    ctx.save();
    ctx.setLineDash([]);
    ctx.font = '11px -apple-system, Segoe UI, sans-serif';
    const w = ctx.measureText(text).width + 10;
    ctx.fillStyle = color;
    ctx.fillRect(r.w - w, y - 9, w, 18);
    ctx.fillStyle = contrast(color);
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillText(text, r.w - w + 5, y + 0.5);
    ctx.restore();
  }

  /**
   * Fibonacci-Werkzeuge der laufenden Wellen (nur im Bereich der Welle, nicht übers ganze Chart):
   * Retracement (2 Ankerpunkte) bzw. trendbasierte Extension (3 Ankerpunkte), bis zur Projektion der Engine.
   */
  #drawAutoFibs(ctx, r) {
    const view = this.view;
    const digits = view.precision;
    const font = '11px -apple-system, Segoe UI, sans-serif';
    for (const f of this.autoFibs) {
      if (f.kind === 'time') { this.#drawAutoTime(ctx, r, f, font); continue; }
      const xy = f.anchors.map((p) => view.toXY(p));
      if (xy.some((p) => !p)) continue;
      const x0 = f.kind === 'ext' ? xy[2].x : xy[0].x;
      const xe = view.toXY({ time: f.to, price: f.anchors[0].price })?.x;
      if (xe == null) continue;
      const x1 = Math.max(xe + Math.max(24, (xe - x0) * 0.15), x0 + 90);
      if (x1 < 0 || x0 > r.w) continue;
      const rows = f.levels
        .map((lv) => ({ ...lv, y: view.series.priceToCoordinate(lv.price) }))
        .filter((lv) => lv.y != null);
      if (!rows.length) continue;
      // Unterwellen: zu kleiner Bereich (herausgezoomt) wird nicht gezeichnet
      if (f.depth > 0 && Math.max(...rows.map((lv) => lv.y)) - Math.min(...rows.map((lv) => lv.y)) < 40) continue;
      ctx.save();
      ctx.font = font;
      // Bänder zwischen den Leveln
      for (let i = 0; i < rows.length - 1; i++) {
        const ya = rows[i].y, yb = rows[i + 1].y;
        ctx.globalAlpha = i % 2 ? 0.02 : 0.045;
        ctx.fillStyle = f.color;
        ctx.fillRect(x0, Math.min(ya, yb), x1 - x0, Math.abs(yb - ya));
      }
      // Level: von der Engine gewichtete kräftig, übrige dünn gestrichelt, erreichte blass.
      // Beschriftungen ohne Überlappung: wichtige Level zuerst, zu nahe weitere entfallen (die Linie bleibt).
      ctx.textBaseline = 'bottom';
      ctx.textAlign = 'left';
      const taken = [];
      for (const lv of [...rows].sort((a, b) => (b.strong - a.strong) || (a.passed - b.passed))) {
        lv.showLabel = !taken.some((y) => Math.abs(y - lv.y) < 13);
        if (lv.showLabel) taken.push(lv.y);
      }
      for (const lv of rows) {
        const y = Math.round(lv.y) + 0.5;
        ctx.globalAlpha = lv.passed ? 0.3 : lv.strong ? 0.95 : 0.45;
        ctx.strokeStyle = f.color;
        ctx.lineWidth = lv.strong ? 1.5 : 1;
        ctx.setLineDash(lv.strong ? [] : [4, 3]);
        ctx.beginPath();
        ctx.moveTo(x0, y);
        ctx.lineTo(x1, y);
        ctx.stroke();
        if (!lv.showLabel) continue;
        ctx.fillStyle = f.color;
        ctx.globalAlpha = lv.passed ? 0.45 : lv.strong ? 1 : 0.75;
        ctx.font = lv.strong ? 'bold ' + font : font;
        ctx.fillText(`${lv.ratio} (${fmtNum(lv.price, digits)})`, Math.max(x0, 0) + 4, y - 2);
      }
      ctx.font = font;
      // Ankerlinie(n), wie beim Werkzeug gestrichelt
      ctx.globalAlpha = 0.5;
      ctx.strokeStyle = f.color;
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      xy.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.stroke();
      // Ungültigkeitsgrenze im selben Bereich
      if (f.invalid) {
        const yi = view.series.priceToCoordinate(f.invalid.price);
        if (yi != null) {
          const y = Math.round(yi) + 0.5;
          ctx.globalAlpha = 0.9;
          ctx.strokeStyle = '#f23645';
          ctx.setLineDash([2, 3]);
          ctx.beginPath();
          ctx.moveTo(x0, y);
          ctx.lineTo(x1, y);
          ctx.stroke();
          ctx.fillStyle = '#f23645';
          ctx.textAlign = 'right';
          ctx.fillText(`${tr('ungültig')} (${fmtNum(f.invalid.price, digits)})`, x1 - 4, y - 2);
        }
      }
      // Titel rechts über dem Bereich (unten stehen die Zeitziele, links die Level-Beschriftungen);
      // bei Unterwellen keiner – er stünde mitten zwischen den Wellenetiketten (steht im Elliott-Menü)
      if (f.depth > 0 || r.w < 600) { ctx.restore(); continue; }
      const topY = Math.min(...rows.map((lv) => lv.y));
      ctx.globalAlpha = 0.85;
      ctx.fillStyle = f.color;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'bottom';
      ctx.font = 'bold ' + font;
      ctx.fillText(f.title, Math.min(x1, r.w) - 4, Math.round(topY) - 3);
      ctx.restore();
    }
  }

  /**
   * Fibonacci-Zeitziele einer laufenden Welle: senkrechte Linien über den Kursbereich. Zeit-Cluster (mehrere
   * Verhältnisse auf fast derselben Kerze) kräftig, übrige dünn gestrichelt, schon vergangene blass.
   * Beschriftungen unten, bei Platzmangel in bis zu 4 Reihen versetzt.
   */
  #drawAutoTime(ctx, r, f, font) {
    const view = this.view;
    const rows = f.levels
      .map((lv) => ({ ...lv, x: view.logicalToX(lv.l) }))
      .filter((lv) => lv.x != null && lv.x > -40 && lv.x < r.w + 40);
    if (!rows.length) return;
    ctx.save();
    ctx.font = font;
    // Zeitfenster: Band über die noch offenen Cluster
    const open = rows.filter((lv) => lv.strong && !lv.passed);
    if (open.length) {
      const xa = Math.min(...open.map((lv) => lv.x)) - 4, xb = Math.max(...open.map((lv) => lv.x)) + 4;
      ctx.globalAlpha = 0.04;
      ctx.fillStyle = f.color;
      ctx.fillRect(xa, 0, xb - xa, r.h);
    }
    ctx.strokeStyle = f.color;
    for (const lv of rows) {
      const x = Math.round(lv.x) + 0.5;
      ctx.globalAlpha = lv.passed ? 0.15 : lv.strong || lv.engine ? 0.6 : 0.25;
      ctx.lineWidth = lv.strong ? 1.2 : 1;
      ctx.setLineDash(lv.strong || lv.engine ? [] : [4, 3]);
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, r.h);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.textBaseline = 'bottom';
    ctx.textAlign = 'left';
    ctx.fillStyle = f.color;
    const ends = [];
    // Beschriftungen: nur die wichtigen (Cluster, Engine, noch offene), höchstens 2 Reihen
    for (const lv of rows) {
      if (lv.passed && !lv.strong) continue;
      const s = lv.engine ? tr('Engine') : `${lv.ratio} ${lv.refText}`;
      ctx.font = lv.strong ? 'bold ' + font : font;
      const w = ctx.measureText(s).width;
      const x = lv.x + 3;
      let row = ends.findIndex((e) => e < x - 4);
      if (row < 0) row = ends.length;
      if (row > 1) continue;
      ends[row] = x + w;
      ctx.globalAlpha = lv.passed ? 0.45 : 1;
      ctx.fillText(s, x, r.h - 4 - row * 14);
    }
    // Titel über den Beschriftungen, an der ersten noch offenen Linie
    const first = rows.find((lv) => !lv.passed) || rows[0];
    ctx.globalAlpha = 1;
    ctx.font = 'bold ' + font;
    const tw = ctx.measureText(f.title).width;
    ctx.fillText(f.title, Math.max(0, Math.min(first.x + 3, r.w - tw - 60)), r.h - 6 - Math.max(1, ends.length) * 14);
    ctx.restore();
  }

  #labelBox(ctx, lines, cx, y, color, where, border = null, text = null) {
    ctx.save();
    ctx.setLineDash([]);
    ctx.font = '12px -apple-system, Segoe UI, sans-serif';
    const w = Math.max(...lines.map((l) => ctx.measureText(l).width)) + 14;
    const h = lines.length * 16 + 8;
    const pane = this.view.mainPaneRect();
    cx = Math.max(w / 2 + 2, Math.min(cx, pane.w - w / 2 - 2)); // im Chart halten
    const top = where === 'above' ? y - h : where === 'below' ? y : y - h / 2;
    ctx.fillStyle = color;
    roundRect(ctx, cx - w / 2, top, w, h, 4);
    ctx.fill();
    if (border) {
      ctx.strokeStyle = border;
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    ctx.fillStyle = text || (border ? '#fff' : contrast(color));
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    lines.forEach((l, i) => ctx.fillText(l, cx, top + 5 + i * 16));
    ctx.restore();
  }
}

// ================================================================ Geometrie
function distSeg(p, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const len = dx * dx + dy * dy;
  let t = len ? ((p.x - a.x) * dx + (p.y - a.y) * dy) / len : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/** Von a durch b bis zum Rand von r verlängern. */
function extendTo(a, b, r) {
  const dx = b.x - a.x, dy = b.y - a.y;
  if (!dx && !dy) return b;
  const far = Math.max(r.w, r.h) * 4;
  const len = Math.hypot(dx, dy);
  return { x: b.x + (dx / len) * far, y: b.y + (dy / len) * far };
}

function inRect(p, a, b, pad) {
  return p.x >= Math.min(a.x, b.x) - pad && p.x <= Math.max(a.x, b.x) + pad && p.y >= Math.min(a.y, b.y) - pad && p.y <= Math.max(a.y, b.y) + pad;
}

function pointInPoly(p, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

function arrowLine(ctx, a, b) {
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.stroke();
  const ang = Math.atan2(b.y - a.y, b.x - a.x);
  if (Math.hypot(b.x - a.x, b.y - a.y) < 12) return;
  ctx.beginPath();
  ctx.moveTo(b.x - 7 * Math.cos(ang - 0.5), b.y - 7 * Math.sin(ang - 0.5));
  ctx.lineTo(b.x, b.y);
  ctx.lineTo(b.x - 7 * Math.cos(ang + 0.5), b.y - 7 * Math.sin(ang + 0.5));
  ctx.stroke();
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function contrast(hex) {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(hex);
  if (!m) return '#fff';
  const [r, g, b] = m.slice(1).map((x) => parseInt(x, 16));
  return r * 0.299 + g * 0.587 + b * 0.114 > 160 ? '#131722' : '#ffffff';
}

function durationText(sec) {
  const d = Math.floor(sec / 86400), h = Math.floor((sec % 86400) / 3600), m = Math.floor((sec % 3600) / 60);
  if (d) return `${d} ${tr('T')} ${h ? h + ' h' : ''}`.trim();
  if (h) return `${h} h ${m ? m + ' min' : ''}`.trim();
  return `${m} min`;
}

/** Zeichnungen der ersten Version (trend a/b, hline price) übernehmen. */
function migrateOld(old) {
  if (!Array.isArray(old)) return [];
  return old
    .map((d) => {
      if (d.type === 'hline') return { id: ++uid, type: 'hline', points: [{ time: 0, price: d.price }], color: COLORS[0], width: 2, style: 'solid' };
      if (d.type === 'trend' && d.a && d.b) return { id: ++uid, type: 'trend', points: [d.a, d.b], color: COLORS[0], width: 2, style: 'solid' };
      return null;
    })
    .filter(Boolean);
}
