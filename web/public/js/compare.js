// Kurse überlagern: andere Symbole oder das gleiche Symbol in einer anderen Zeiteinheit auf den Chart legen.
// Jede Überlagerung wird auf die Kerzen des Charts abgebildet (gleiche Zeitachse, keine Lücken/Verzerrung):
//   feinere/gleiche Zeiteinheit  -> je Chartkerze zusammengefasst (Eröffnung, Hoch, Tief, Schluss)
//   gröbere Zeiteinheit          -> Linie: Schluss der laufenden großen Kerze; Kerzen: große Kästen über ihre Dauer
// Skalen: Prozent (alle ab erster sichtbarer Kerze), gleiche Preisachse, eigene linke Achse oder übereinander (ohne Achse).
import * as BX from './bxchart/index.js';
import { store, escapeHtml, fmtNum, tfLabel, TF_SECONDS } from './util.js';
import { t } from './i18n.js';

const PALETTE = ['#ff9800', '#2962ff', '#e040fb', '#00bcd4', '#ffeb3b', '#8bc34a', '#ff5252', '#9575cd'];
export const COMPARE_SCALES = [['free', 'Frei verschiebbar (eigener Streifen)'], ['percent', 'Prozent (%)'], ['same', 'Gleiche Preisachse'], ['left', 'Eigene Achse links'], ['overlay', 'Übereinander (ohne Achse)']];
export const COMPARE_STYLES = [['line', 'Linie'], ['candles', 'Kerzen'], ['area', 'Fläche']];

const alpha = (hex, a) => {
  const m = /^#([0-9a-f]{6})/i.exec(hex || '');
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`;
};

export class Compare {
  /**
   * @param view ChartView
   * @param env { candleUrl(symbol, tf, count, session), maxBars(), state: { symbol, tf, active }, onSymbols() }
   */
  constructor(view, env) {
    this.view = view;
    this.env = env;
    this.items = store.get('compare', []).filter((x) => x && x.id);
    // ältere Einträge: gleiches Symbol auf gleicher Preisachse -> frei verschiebbarer Streifen (einmalig)
    for (const it of this.items) {
      if (!it.pos) {
        it.pos = { top: 0.03, height: 0.36 };
        if (!it.symbol && it.scale === 'same') it.scale = 'free';
      }
    }
    this.nextId = Math.max(0, ...this.items.map((x) => x.id)) + 1;
    this.live = new Map(); // id -> { series, prim, key, raw, count, complete, loading, mapped, htf }
    this.prevMode = null;
    // Fehler einer Überlagerung dürfen den Hauptchart nie stören
    const safe = (fn) => (...a) => { try { fn(...a); } catch (e) { console.error('[compare]', e); } };
    view.on('data', safe(() => this.sync()));
    view.on('barAdded', safe(() => this.refreshTails()));
    view.on('crosshair', safe(() => this.#legend()));
    view.on('theme', safe(() => this.#applyAll()));
    new ResizeObserver(safe(() => this.freeLayer.request?.())).observe(view.el);
    // „frei“: Inhalt und Rahmen selbst zeichnen, verankert an Preis-Höhen des Charts (wandert mit wie eine Zeichnung)
    const self = this;
    this.freeLayer = {
      request: null,
      attached({ requestUpdate }) { this.request = requestUpdate; },
      detached() { this.request = null; },
      updateAllViews() {},
      paneViews: () => (this.items.some((x) => x.scale === 'free') ? [this.freeView] : []),
    };
    this.freeView = {
      zOrder: () => 'bottom',
      renderer: () => ({
        draw(target) {
          target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
            try { self.#drawFree(ctx, mediaSize.width, mediaSize.height); } catch (e) { console.error('[compare]', e); }
          });
        },
      }),
    };
    view.chart.panes()[0].attachPrimitive(this.freeLayer);
    setInterval(() => this.refreshTails(), 60_000);
  }

  // ---------------------------------------------------------------- Verwaltung
  /** Symbol einer Überlagerung (null = Chartsymbol) und Zeiteinheit (null = wie Chart). */
  symOf(it) { return it.symbol || this.env.state.symbol; }
  tfOf(it) { return it.tf || this.env.state.tf; }
  /** Symbole für das Kurs-Abo (Live-Werte). */
  symbols() { return [...new Set(this.items.filter((x) => x.symbol).map((x) => x.symbol))]; }

  add(patch) {
    const sameSym = !patch.symbol;
    const it = {
      id: this.nextId++,
      symbol: patch.symbol || null,
      tf: patch.tf || null,
      style: patch.style || (sameSym ? 'candles' : 'line'),
      // „frei“: bleibt fest an seiner Stelle, bewegt sich nur durch Ziehen (Prozent u. a. skalieren beim Scrollen mit)
      scale: patch.scale || 'free',
      pos: { top: 0.03, height: 0.36 }, // Streifen bei „frei“: Anteil der Kurs-Bereichshöhe
      color: patch.color || PALETTE[this.items.length % PALETTE.length],
      width: 2,
      upColor: '#26a69a',
      downColor: '#ef5350',
      visible: true,
    };
    this.items.push(it);
    this.#save();
    this.sync();
    this.env.onSymbols?.();
    return it;
  }
  update(id, patch) {
    const it = this.items.find((x) => x.id === id);
    if (!it) return;
    Object.assign(it, patch);
    this.#save();
    this.sync();
    this.env.onSymbols?.();
  }
  remove(id) {
    this.items = this.items.filter((x) => x.id !== id);
    this.#drop(id);
    this.#save();
    this.#scales();
    this.#legend();
    this.pendingRects?.delete(id);
    this.#bands();
    this.freeLayer.request?.();
    this.env.onSymbols?.();
  }
  clear() {
    for (const it of [...this.items]) this.remove(it.id);
  }
  /** Gespeicherten Stand neu übernehmen (von Claude geändert, remote.js). */
  reload() {
    this.items = store.get('compare', []).filter((x) => x && x.id && x.pos);
    this.nextId = Math.max(this.nextId, ...this.items.map((x) => x.id + 1));
    this.sync();
    this.#bands();
    this.freeLayer.request?.();
    this.env.onSymbols?.();
  }
  toggle(id) {
    const it = this.items.find((x) => x.id === id);
    if (it) this.update(id, { visible: !it.visible });
  }
  #save() { store.set('compare', this.items); }

  #drop(id) {
    const L = this.live.get(id);
    if (!L) return;
    if (L.series) {
      if (L.prim) L.series.detachPrimitive(L.prim);
      try { this.view.chart.removeSeries(L.series); } catch { /* schon weg */ }
    }
    this.live.delete(id);
    this.view.extraRows.delete('cmp-' + id);
  }

  // ---------------------------------------------------------------- Daten
  /** Nach neuen Chartdaten oder Änderungen: fehlende Daten laden, alles neu abbilden. */
  sync() {
    for (const id of [...this.live.keys()]) if (!this.items.some((x) => x.id === id)) this.#drop(id);
    for (const it of this.items) this.#syncItem(it);
    this.#scales();
    this.#legend();
  }

  /** Wie viele Kerzen der Überlagerung nötig sind, um den Chart abzudecken. */
  #needed(it) {
    const b = this.view.bars;
    if (!b.length) return 0;
    const sec = TF_SECONDS[this.tfOf(it)] || 86400;
    const span = Date.now() / 1000 - b[0].time;
    return Math.max(300, Math.min(this.env.maxBars(), Math.ceil(span / sec) + 50));
  }

  async #syncItem(it) {
    let L = this.live.get(it.id);
    if (!L) this.live.set(it.id, (L = {}));
    const sym = this.symOf(it), tf = this.tfOf(it);
    const session = it.symbol ? 'regular' : this.env.state.active || 'regular';
    const key = `${sym}|${tf}|${session}`;
    this.#ensureSeries(it, L);
    if (!this.view.bars.length || !it.visible) {
      L.series.setData([]);
      return;
    }
    const need = this.#needed(it);
    const enough = L.key === key && L.raw && (L.complete || L.count >= need);
    if (enough) return this.#map(it, L);
    if (L.loading === key + need) return;
    L.loading = key + need;
    try {
      const res = await fetch(this.env.candleUrl(sym, tf, need, session));
      const data = await res.json();
      if (L.loading !== key + need) return; // überholt
      if (!res.ok) throw new Error(data.error || res.statusText);
      Object.assign(L, { key, raw: data, count: need, complete: data.length < need, error: null });
    } catch (e) {
      Object.assign(L, { key, raw: [], count: need, complete: true, error: e.message });
    } finally {
      if (L.loading === key + need) L.loading = null;
    }
    if (this.items.includes(it)) {
      this.#map(it, L);
      this.#legend();
    }
  }

  /** Neueste Kerzen nachladen (neue Kerze im Chart, regelmäßig). */
  async refreshTails() {
    for (const it of this.items) {
      const L = this.live.get(it.id);
      if (!L?.raw?.length || !it.visible || L.loading) continue;
      const [sym, tf, session] = L.key.split('|');
      try {
        const res = await fetch(this.env.candleUrl(sym, tf, 5, session));
        const data = await res.json();
        if (!res.ok || !Array.isArray(data) || !this.live.has(it.id) || L.key !== `${sym}|${tf}|${session}`) continue;
        for (const b of data) {
          const last = L.raw.at(-1);
          if (!last || b.time > last.time) L.raw.push(b);
          else if (b.time === last.time) L.raw[L.raw.length - 1] = b;
        }
        this.#map(it, L);
      } catch { /* nächstes Mal */ }
    }
    this.#legend();
  }

  /** Live-Kurs (Watchlist-Abo): letzte Kerze der Überlagerung fortschreiben. */
  quote(symbol, lp) {
    try {
      this.#quote(symbol, lp);
    } catch (e) {
      console.error('[compare]', e);
    }
  }
  #quote(symbol, lp) {
    if (lp == null) return;
    let any = false;
    for (const it of this.items) {
      if (it.symbol !== symbol && !(it.symbol == null && symbol === this.env.state.symbol)) continue;
      const L = this.live.get(it.id);
      const last = L?.raw?.at(-1);
      if (!last || !it.visible) continue;
      L.raw[L.raw.length - 1] = { ...last, close: lp, high: Math.max(last.high, lp), low: Math.min(last.low, lp) };
      this.#map(it, L, true);
      any = true;
    }
    if (any) this.#legend();
  }

  // ---------------------------------------------------------------- Abbilden auf die Chartkerzen
  #map(it, L, lastOnly = false) {
    const main = this.view.bars, raw = L.raw || [];
    if (!L.series) return;
    if (!main.length || !raw.length || !it.visible) {
      L.series.setData([]);
      L.mapped = [];
      L.htf = [];
      L.prim?.request?.();
      return;
    }
    const mainSec = TF_SECONDS[this.env.state.tf] || 86400, ovSec = TF_SECONDS[this.tfOf(it)] || 86400;
    const coarser = ovSec > mainSec;
    const n = main.length;
    const endOf = (i) => (i + 1 < n ? main[i + 1].time : main[i].time + mainSec);
    // volle Kerze plus value: Linien nehmen value, Kerzen OHLC; „frei“ zeichnet selbst aus OHLC
    const pt = (i, o) => ({ time: main[i].time, open: o.open, high: o.high, low: o.low, close: o.close, value: o.close });
    if (lastOnly && L.mapped?.length !== n) lastOnly = false; // Chart hat neue Kerzen: alles neu
    const from = lastOnly ? n - 1 : 0;
    const out = [];
    let j = 0;
    // erste Überlagerungskerze, die für main[from] in Frage kommt
    if (from > 0) {
      let lo = 0, hi = raw.length;
      const t0 = coarser ? main[from].time - ovSec : main[from].time;
      while (lo < hi) { const m = (lo + hi) >> 1; if (raw[m].time < t0) lo = m + 1; else hi = m; }
      j = Math.max(0, lo - 1);
    }
    for (let i = from; i < n; i++) {
      const t0 = main[i].time, t1 = endOf(i);
      if (coarser) {
        // laufende große Kerze: letzte mit Beginn <= t0, solange t0 noch in ihr liegt
        while (j + 1 < raw.length && raw[j + 1].time <= t0) j++;
        const o = raw[j];
        if (o && o.time <= t0 && t0 < o.time + ovSec * 1.5) out.push(pt(i, o));
        else out.push({ time: t0 });
      } else {
        while (j < raw.length && raw[j].time < t0) j++;
        let k = j, agg = null;
        while (k < raw.length && raw[k].time < t1) {
          const o = raw[k];
          agg = agg ? { open: agg.open, high: Math.max(agg.high, o.high), low: Math.min(agg.low, o.low), close: o.close } : { open: o.open, high: o.high, low: o.low, close: o.close };
          k++;
        }
        // keine eigene Kerze in diesem Zeitraum (z. B. Börse zu): letzten Schluss halten
        if (!agg && j > 0 && raw[j - 1].time < t0) agg = { open: raw[j - 1].close, high: raw[j - 1].close, low: raw[j - 1].close, close: raw[j - 1].close };
        out.push(agg ? pt(i, agg) : { time: t0 });
        j = k;
      }
    }
    if (lastOnly) {
      L.mapped[n - 1] = out[0];
      if (out[0].value != null || out[0].close != null) L.series.update(out[0]);
    } else {
      L.mapped = out;
      L.series.setData(out);
    }
    // große Kästen (gröbere Zeiteinheit als Kerzen)
    if (it.style === 'candles' && coarser) {
      const boxes = [];
      let i = 0;
      for (const o of raw) {
        const end = o.time + ovSec;
        while (i < n && main[i].time < o.time) i++;
        let k = i;
        while (k < n && main[k].time < end) k++;
        if (k > i) boxes.push({ i0: i, i1: k - 1, o });
      }
      L.htf = boxes;
    } else L.htf = [];
    L.prim?.request?.();
    this.freeLayer?.request?.();
  }

  // ---------------------------------------------------------------- Darstellung
  /** Kerzen in gröberer Zeiteinheit als der Chart? (dann große Kästen) */
  #coarser(it) { return (TF_SECONDS[this.tfOf(it)] || 0) > (TF_SECONDS[this.env.state.tf] || 0); }

  #ensureSeries(it, L) {
    // htf: unsichtbare Schlusslinie (Skala, Legende) + Kästen als Primitive
    const kind = it.scale === 'free' ? 'free' : it.style === 'candles' ? (this.#coarser(it) ? 'htf' : 'candles') : it.style === 'area' ? 'area' : 'line';
    if (L.series && L.kind === kind) return this.#apply(it, L);
    if (L.series) {
      if (L.prim) L.series.detachPrimitive(L.prim);
      this.view.chart.removeSeries(L.series);
    }
    const def = kind === 'candles' ? BX.CandlestickSeries : kind === 'area' ? BX.AreaSeries : BX.LineSeries;
    L.series = this.view.chart.addSeries(def, {}, 0);
    L.kind = kind;
    L.prim = new HtfBoxes(this.view, L, it);
    L.series.attachPrimitive(L.prim);
    L.mapped = [];
    this.#apply(it, L);
  }

  #applyAll() {
    for (const it of this.items) {
      const L = this.live.get(it.id);
      if (L?.series) this.#apply(it, L);
    }
  }

  #apply(it, L) {
    L.prim.it = it;
    const scaleId = it.scale === 'left' ? 'left' : it.scale === 'overlay' || it.scale === 'free' ? 'cmp-' + it.id : 'right';
    const prec = this.#precision(it, L);
    const base = {
      priceScaleId: scaleId, visible: it.visible !== false, lastValueVisible: true, priceLineVisible: false,
      priceFormat: { type: 'price', precision: prec, minMove: 10 ** -prec },
    };
    if (L.kind === 'free') {
      L.series.applyOptions({ ...base, color: 'rgba(0,0,0,0)', lineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false });
    } else if (L.kind === 'candles') {
      L.series.applyOptions({
        ...base, upColor: alpha(it.upColor, 0.55), downColor: alpha(it.downColor, 0.55),
        borderUpColor: it.upColor, borderDownColor: it.downColor, wickUpColor: it.upColor, wickDownColor: it.downColor,
      });
    } else if (L.kind === 'htf') {
      // Skala über Hoch/Tief der sichtbaren großen Kerzen (sonst ragen die Kästen aus dem Streifen)
      const ts = this.view.chart.timeScale();
      const autoscaleInfoProvider = () => {
        const r = ts.getVisibleLogicalRange();
        if (!r || !L.htf?.length) return null;
        let lo = Infinity, hi = -Infinity;
        for (const b of L.htf) {
          if (b.i1 < r.from || b.i0 > r.to) continue;
          lo = Math.min(lo, b.o.low);
          hi = Math.max(hi, b.o.high);
        }
        return Number.isFinite(lo) ? { priceRange: { minValue: lo, maxValue: hi } } : null;
      };
      L.series.applyOptions({ ...base, color: 'rgba(0,0,0,0)', lineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false, autoscaleInfoProvider });
    } else if (L.kind === 'area') {
      L.series.applyOptions({ ...base, lineColor: it.color, topColor: alpha(it.color, 0.3), bottomColor: alpha(it.color, 0.02), lineWidth: it.width || 2 });
    } else {
      L.series.applyOptions({ ...base, color: it.color, lineWidth: it.width || 2, lineType: this.#coarser(it) ? 1 : 0 });
    }
    if (it.scale === 'overlay') L.series.priceScale().applyOptions({ scaleMargins: { top: 0.08, bottom: 0.22 } });
    this.freeLayer?.request?.();
  }

  // ---------------------------------------------------------------- Frei verschiebbarer Streifen
  // Lage je Chartsymbol als Preis-Höhen { hi, lo } der Hauptserie: der Streifen bleibt an „seiner“ Stelle im Chart,
  // auch wenn die Preisachse gezogen/gescrollt oder der Chart verschoben wird.
  #pos(it) {
    const p = it.pos || {};
    const height = Math.min(1, Math.max(0.06, Number(p.height) || 0.36));
    const top = Math.min(1 - height, Math.max(0, Number(p.top) || 0));
    return { top, height };
  }

  /** Streifen in Pixeln { yT, yB } (oben/unten) im Kursbereich. */
  #bandRect(it, H) {
    const main = this.view.series;
    if (!main) return null;
    const sym = this.view.symbol; // Symbol der Daten, die gerade im Chart sind
    if (!sym || !this.view.bars.length) return null;
    let a = it.anchors?.[sym];
    if (!a) {
      // noch keine Lage für dieses Symbol: aus der Bildschirm-Lage (Anteil der Höhe) ableiten
      const p = this.#pos(it);
      const hi = main.coordinateToPrice(p.top * H), lo = main.coordinateToPrice((p.top + p.height) * H);
      if (hi == null || lo == null || !Number.isFinite(hi) || !Number.isFinite(lo) || hi === lo) return { yT: p.top * H, yB: (p.top + p.height) * H };
      a = { hi, lo };
      (it.anchors ??= {})[sym] = a;
      this.#saveSoon();
    }
    const yT = main.priceToCoordinate(a.hi), yB = main.priceToCoordinate(a.lo);
    if (yT == null || yB == null) return null;
    return { yT: Math.min(yT, yB), yB: Math.max(yT, yB), a };
  }

  #saveSoon() {
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.#save(), 300);
  }

  /** Inhalt aller „frei“-Überlagerungen in ihren Streifen zeichnen, Rahmen (DOM) mitführen. */
  #drawFree(ctx, W, H) {
    const ts = this.view.chart.timeScale();
    const r = ts.getVisibleLogicalRange();
    const sp = ts.options().barSpacing;
    const X = (i) => ts.logicalToCoordinate(i);
    const rects = new Map();
    for (const it of this.items) {
      if (it.scale !== 'free' || it.visible === false) continue;
      const L = this.live.get(it.id);
      const rc = this.#bandRect(it, H);
      if (!rc || !r || !L?.mapped?.length) continue;
      rects.set(it.id, rc);
      const { yT, yB } = rc;
      if (yB < 0 || yT > H || yB - yT < 4) continue;
      const i0 = Math.max(0, Math.floor(r.from) - 1), i1 = Math.min(L.mapped.length - 1, Math.ceil(r.to) + 1);
      const boxes = it.style === 'candles' && L.htf?.length ? L.htf : null;
      // Wertebereich der Überlagerung: einmal aus dem sichtbaren Inhalt bestimmt und dann eingefroren,
      // damit nichts beim Scrollen/Zoomen/Live-Kurs springt. Ändert sich nur durch Ziehen (oder Doppelklick = neu einpassen).
      const a = rc.a, vsym = this.symOf(it);
      let lo, hi;
      if (a && a.vsym === vsym && Number.isFinite(a.vlo) && Number.isFinite(a.vhi) && a.vhi > a.vlo) {
        lo = a.vlo; hi = a.vhi;
      } else {
        lo = Infinity; hi = -Infinity;
        if (boxes) {
          for (const b of boxes) if (b.i1 >= i0 && b.i0 <= i1) { lo = Math.min(lo, b.o.low); hi = Math.max(hi, b.o.high); }
        } else {
          for (let i = i0; i <= i1; i++) {
            const m = L.mapped[i];
            const l = m.low ?? m.value, h = m.high ?? m.value;
            if (l != null) { lo = Math.min(lo, l); hi = Math.max(hi, h); }
          }
        }
        if (!Number.isFinite(lo)) continue;
        if (hi === lo) { hi += 1; lo -= 1; }
        const pad = (hi - lo) * 0.04;
        lo -= pad; hi += pad;
        if (a) {
          Object.assign(a, { vlo: lo, vhi: hi, vsym });
          this.#saveSoon();
        }
      }
      const Y = (p) => yB - ((p - lo) / (hi - lo)) * (yB - yT);
      ctx.save();
      ctx.lineWidth = 1;
      if (boxes) {
        for (const b of boxes) {
          if (b.i1 < i0 || b.i0 > i1) continue;
          const x0 = X(b.i0), x1 = X(b.i1);
          if (x0 == null || x1 == null) continue;
          this.#candle(ctx, x0 - sp / 2 + 1, x1 + sp / 2 - 1, b.o, Y, it, 0.16);
        }
      } else if (it.style === 'candles') {
        const w = Math.max(1, sp * 0.7);
        for (let i = i0; i <= i1; i++) {
          const m = L.mapped[i], x = X(i);
          if (m.close == null || x == null) continue;
          this.#candle(ctx, x - w / 2, x + w / 2, m, Y, it, 0.55);
        }
      } else {
        const pts = [];
        for (let i = i0; i <= i1; i++) {
          const m = L.mapped[i], x = X(i);
          const v = m.value ?? m.close;
          if (v != null && x != null) pts.push([x, Y(v)]);
        }
        if (pts.length > 1) {
          if (it.style === 'area') {
            ctx.beginPath();
            ctx.moveTo(pts[0][0], yB);
            for (const [x, y] of pts) ctx.lineTo(x, y);
            ctx.lineTo(pts.at(-1)[0], yB);
            ctx.closePath();
            ctx.fillStyle = alpha(it.color, 0.2);
            ctx.fill();
          }
          ctx.beginPath();
          pts.forEach(([x, y], k) => (k ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
          ctx.strokeStyle = it.color;
          ctx.lineWidth = it.width || 2;
          ctx.stroke();
        }
      }
      ctx.restore();
    }
    // Rahmen erst nach dem Zeichnen verschieben (kein Layout im Zeichenvorgang)
    this.pendingRects = rects;
    if (!this.rafBands) this.rafBands = requestAnimationFrame(() => { this.rafBands = 0; this.#bands(); });
  }

  #candle(ctx, left, right, o, Y, it, fillA) {
    const col = o.close >= o.open ? it.upColor : it.downColor;
    const yo = Y(o.open), yc = Y(o.close), top = Math.min(yo, yc), h = Math.max(1, Math.abs(yc - yo));
    ctx.fillStyle = alpha(col, fillA);
    ctx.fillRect(left, top, right - left, h);
    ctx.strokeStyle = alpha(col, 0.9);
    if (right - left >= 3) ctx.strokeRect(Math.round(left) + 0.5, Math.round(top) + 0.5, Math.max(1, Math.round(right - left) - 1), Math.round(h));
    const xm = Math.round((left + right) / 2) + 0.5;
    ctx.beginPath();
    ctx.moveTo(xm, Y(o.high));
    ctx.lineTo(xm, top);
    ctx.moveTo(xm, top + h);
    ctx.lineTo(xm, Y(o.low));
    ctx.stroke();
  }

  /** Rahmen mit Griffen (verschieben, oben/unten Höhe) für jede „frei“-Überlagerung. */
  #bands() {
    const area = this.env.area;
    if (!area) return;
    this.bandEls ??= new Map();
    const r = this.view.mainPaneRect();
    const rects = this.pendingRects || new Map();
    const want = this.items.filter((x) => x.scale === 'free' && x.visible !== false && this.view.bars.length && rects.has(x.id));
    for (const [id, el] of this.bandEls) {
      if (!want.some((x) => x.id === id)) {
        el.remove();
        this.bandEls.delete(id);
      }
    }
    for (const it of want) {
      let el = this.bandEls.get(it.id);
      if (!el) {
        el = document.createElement('div');
        el.className = 'cmp-band';
        el.innerHTML = `<div class="cmp-resize top" title="${escapeHtml(t('Oben ziehen: Höhe ändern'))}"></div><div class="cmp-grip" title="${escapeHtml(t('Ziehen: verschieben · Doppelklick: neu einpassen'))}"><span class="cmp-dots">⠿</span><span class="cmp-label"></span></div><div class="cmp-resize bottom" title="${escapeHtml(t('Unten ziehen: Höhe ändern'))}"></div>`;
        area.append(el);
        this.bandEls.set(it.id, el);
        this.#wireBand(it.id, el);
      }
      const { yT, yB } = rects.get(it.id);
      const top = r.y + yT + 'px', height = Math.max(0, yB - yT) + 'px';
      if (el.style.top !== top) el.style.top = top;
      if (el.style.height !== height) el.style.height = height;
      el.style.left = r.x + 'px';
      el.style.width = r.w + 'px';
      el.style.setProperty('--c', it.color);
      const label = `${this.symOf(it).split(':').pop()} · ${tfLabel(this.tfOf(it))}`;
      const lab = el.querySelector('.cmp-label');
      if (lab.textContent !== label) lab.textContent = label;
    }
  }

  #wireBand(id, el) {
    const MINPX = 24;
    const drag = (mode, handle) => (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      const it = this.items.find((x) => x.id === id);
      const main = this.view.series;
      const H = this.view.mainPaneRect().h || 1;
      const rc = it && this.#bandRect(it, H);
      if (!it || !main || !rc) return;
      const y0 = e.clientY;
      // Zeiger festhalten: alle Bewegungen/das Loslassen kommen sicher hier an
      try { handle.setPointerCapture(e.pointerId); } catch { /* */ }
      el.classList.add('dragging');
      let done = false;
      const end = () => {
        if (done) return;
        done = true;
        handle.removeEventListener('pointermove', move);
        for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) handle.removeEventListener(ev, end);
        removeEventListener('blur', end);
        try { handle.releasePointerCapture(e.pointerId); } catch { /* */ }
        el.classList.remove('dragging');
        this.#save();
      };
      const move = (ev) => {
        if (!ev.buttons) return end(); // Taste schon los (Loslassen verpasst): nicht weiter mitwandern
        const d = ev.clientY - y0;
        let yT = rc.yT, yB = rc.yB;
        if (mode === 'move') { yT += d; yB += d; }
        else if (mode === 'top') yT = Math.min(yB - MINPX, yT + d);
        else yB = Math.max(yT + MINPX, yB + d);
        const hi = main.coordinateToPrice(yT), lo = main.coordinateToPrice(yB);
        if (hi == null || lo == null) return;
        // Wertebereich (vlo/vhi) behalten: Verschieben bewegt, Höhe ziehen streckt – sonst ändert sich nichts
        const { vlo, vhi, vsym } = rc.a || {};
        (it.anchors ??= {})[this.view.symbol] = { hi, lo, vlo, vhi, vsym };
        it.pos = { top: Math.max(0, yT / H), height: Math.min(1, (yB - yT) / H) }; // Rückfall für neue Symbole
        this.freeLayer.request?.();
      };
      handle.addEventListener('pointermove', move);
      for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) handle.addEventListener(ev, end);
      addEventListener('blur', end);
    };
    const grip = el.querySelector('.cmp-grip'), top = el.querySelector('.cmp-resize.top'), bot = el.querySelector('.cmp-resize.bottom');
    grip.addEventListener('pointerdown', drag('move', grip));
    // Doppelklick: Inhalt neu in den Streifen einpassen (an den gerade sichtbaren Bereich)
    grip.addEventListener('dblclick', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const a = this.items.find((x) => x.id === id)?.anchors?.[this.view.symbol];
      if (!a) return;
      delete a.vlo;
      delete a.vhi;
      this.#save();
      this.freeLayer.request?.();
    });
    top.addEventListener('pointerdown', drag('top', top));
    bot.addEventListener('pointerdown', drag('bottom', bot));
  }

  #precision(it, L) {
    if (!it.symbol) return this.view.precision;
    const c = L.raw?.at(-1)?.close;
    if (c == null) return 2;
    const a = Math.abs(c);
    return a >= 1000 ? 2 : a >= 10 ? 2 : a >= 1 ? 4 : 6;
  }

  /** Prozent-Skala, wenn eine sichtbare Überlagerung sie will; linke Achse, wenn eine dort liegt. */
  #scales() {
    const vis = this.items.filter((x) => x.visible !== false);
    const pct = vis.some((x) => x.scale === 'percent');
    const mode = pct ? BX.PriceScaleMode.Percentage : BX.PriceScaleMode.Normal;
    if (mode !== this.prevMode) {
      this.view.chart.priceScale('right', 0).applyOptions({ mode });
      this.prevMode = mode;
    }
    const left = vis.some((x) => x.scale === 'left');
    this.view.chart.applyOptions({ leftPriceScale: { visible: left, borderVisible: false } });
  }

  // ---------------------------------------------------------------- Legende
  #legend() {
    const v = this.view;
    // nichts überlagert (und nichts mehr zu entfernen): keine Arbeit bei jedem Fadenkreuz
    if (!this.items.length && ![...v.extraRows.keys()].some((k) => k.startsWith('cmp-'))) return;
    const p = v.crosshair;
    for (const it of this.items) {
      const L = this.live.get(it.id);
      const key = 'cmp-' + it.id;
      let val = null;
      if (L?.series && it.visible) {
        const d = p?.time != null ? p.seriesData?.get(L.series) : null;
        if (d) val = d.value ?? d.close;
        else {
          const m = L.mapped || [];
          for (let i = m.length - 1; i >= 0 && i > m.length - 4; i--) {
            const x = m[i].value ?? m[i].close;
            if (x != null) { val = x; break; }
          }
        }
      }
      const sym = this.symOf(it).split(':').pop();
      const tfTxt = tfLabel(this.tfOf(it)) + (it.tf ? '' : ' ' + t('(wie Chart)'));
      const name = `<span style="color:${escapeHtml(it.color)}">●</span> ${escapeHtml(it.symbol ? sym : t('{s} (gleiches Symbol)', { s: sym }))} · ${escapeHtml(tfTxt)}`;
      const vals = L?.error
        ? `<b class="down">${escapeHtml(t(L.error))}</b>`
        : L?.loading ? `<b>${escapeHtml(t('lädt …'))}</b>` : val == null ? '' : `<b style="color:${escapeHtml(it.color)}">${fmtNum(val, this.#precision(it, L || {}))}</b>`;
      v.extraRows.set(key, { name, vals, visible: it.visible !== false });
    }
    for (const k of [...v.extraRows.keys()]) if (k.startsWith('cmp-') && !this.items.some((x) => 'cmp-' + x.id === k)) v.extraRows.delete(k);
    v.renderLegends();
  }
}

/** Kerzen einer gröberen Zeiteinheit als halbdurchsichtige Kästen über ihre ganze Dauer. */
class HtfBoxes {
  constructor(view, L, it) {
    this.view = view;
    this.L = L;
    this.it = it;
    this.request = null;
    const self = this;
    this._pv = {
      zOrder: () => 'bottom',
      renderer: () => ({
        draw(target) {
          target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => self.#draw(ctx, mediaSize.width));
        },
      }),
    };
  }
  attached({ series, requestUpdate }) { this.series = series; this.request = requestUpdate; }
  detached() { this.series = null; this.request = null; }
  updateAllViews() {}
  paneViews() { return this.L.htf?.length && this.it.visible !== false && this.it.scale !== 'free' ? [this._pv] : []; }

  #draw(ctx, W) {
    const ts = this.view.chart.timeScale(), s = this.series;
    const r = ts.getVisibleLogicalRange();
    if (!r || !s) return;
    const sp = ts.options().barSpacing;
    const X = (i) => ts.logicalToCoordinate(i);
    const it = this.it;
    for (const b of this.L.htf) {
      if (b.i1 < r.from - 1 || b.i0 > r.to + 1) continue;
      const x0 = X(b.i0), x1 = X(b.i1);
      if (x0 == null || x1 == null) continue;
      const left = x0 - sp / 2 + 1, right = x1 + sp / 2 - 1;
      if (right < -5 || left > W + 5) continue;
      const o = b.o;
      // Preis -> y über die eigene (unsichtbare) Serie: funktioniert auch in Prozent- und Überlagerungs-Skalen
      const yo = s.priceToCoordinate(o.open), yc = s.priceToCoordinate(o.close), yh = s.priceToCoordinate(o.high), yl = s.priceToCoordinate(o.low);
      if ([yo, yc, yh, yl].some((y) => y == null)) continue;
      const col = o.close >= o.open ? it.upColor : it.downColor;
      const top = Math.min(yo, yc), h = Math.max(1, Math.abs(yc - yo));
      ctx.fillStyle = alpha(col, 0.16);
      ctx.fillRect(left, top, right - left, h);
      ctx.strokeStyle = alpha(col, 0.85);
      ctx.lineWidth = 1;
      ctx.strokeRect(Math.round(left) + 0.5, Math.round(top) + 0.5, Math.round(right - left), Math.round(h));
      const xm = Math.round((left + right) / 2) + 0.5;
      ctx.beginPath();
      ctx.moveTo(xm, yh);
      ctx.lineTo(xm, top);
      ctx.moveTo(xm, top + h);
      ctx.lineTo(xm, yl);
      ctx.stroke();
    }
  }
}
