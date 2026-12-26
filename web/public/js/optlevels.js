// Options-Levels als Zeichnungs-Objekte (Werkzeuggruppe „Options“ links):
//   optCallWall / optPutWall – Strike mit dem höchsten Call- bzw. Put-Open-Interest (waagerechte Linie)
//   optMaxPain               – Max-Pain-Strike (waagerechte Linie)
//   optProfile               – Profil nach Strike: seitliche Balken (Open Interest oder Volumen)
// Die Objekte liegen wie andere Zeichnungen in drawings.js (Auswahl-Leiste, Einstellungen, Löschen,
// Sperren, Rückgängig). Ihr Preis wird nicht gespeichert, sondern laufend aus /api/options berechnet.
import { fmtNum } from './util.js';
import { t, locale } from './i18n.js';
import { INPUTS, opt } from './drawing-settings.js';

const COL = { call: '#22ab94', put: '#f23645', pain: '#f5a623' };
const REFRESH_MS = 5 * 60_000;
const HIT = 6;
const HINT_MS = 5000; // Hinweis oben rechts (z. B. „Keine Optionsdaten“) nach 5 s ausblenden

const I = (d) => `<svg viewBox="0 0 28 28" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const DASH = 'stroke-dasharray="3 2.5"';
const BARS = '<path d="M24 6h-7M24 10h-12M24 14h-16M24 18h-10M24 22h-5" stroke-width="2.2"/>';
/** Werkzeuge der Gruppe „Options“ (n: 0 = wird ohne Klick in den Chart sofort angelegt). */
export const OPT_TOOLS = {
  optCallWall: { n: 0, label: t('Call Wall (höchstes Call Open Interest)'), icon: I(`<path d="M3 8h22" ${DASH}/><path d="M14 23v-10M10.5 16.5L14 13l3.5 3.5"/>`) },
  optPutWall: { n: 0, label: t('Put Wall (höchstes Put Open Interest)'), icon: I(`<path d="M3 20h22" ${DASH}/><path d="M14 5v10M10.5 11.5L14 15l3.5-3.5"/>`) },
  optMaxPain: { n: 0, label: 'Max Pain', icon: I(`<path d="M3 14h6M19 14h6" ${DASH}/><circle cx="14" cy="14" r="4.5"/><circle cx="14" cy="14" r="1.2" fill="currentColor"/>`) },
  optProfile: { n: 0, label: t('Options-Profil · Open Interest'), icon: I(BARS) },
  optProfileVol: { n: 0, label: t('Options-Profil · Volumen heute'), icon: I(BARS + '<circle cx="6" cy="22" r="2.2"/>') },
};
/** Typen der Objekte (optProfileVol legt ein optProfile mit Volumen an). */
export const OPT_TYPES = new Set(['optCallWall', 'optPutWall', 'optMaxPain', 'optProfile']);
/** Höhe, die oben im Chart vom Symbol-Kopf (Handy, symhead.js) verdeckt wird – in Pixeln des Charts. */
function topInset(view, r) {
  const head = view.el.parentElement?.querySelector('.m-symhead');
  if (!head || !head.offsetParent) return 0; // nicht vorhanden oder ausgeblendet (Desktop)
  const top = view.el.getBoundingClientRect().top + r.y; // Oberkante des Kursbereichs auf dem Bildschirm
  return Math.max(0, Math.min(r.h / 2, head.getBoundingClientRect().bottom - top + 4));
}

/** Text in Zeilen von höchstens maxW Pixeln Breite umbrechen (an Leerzeichen). */
function wrapText(ctx, text, maxW) {
  const lines = [];
  let cur = '';
  for (const w of String(text).split(' ')) {
    const next = cur ? cur + ' ' + w : w;
    if (cur && ctx.measureText(next).width > maxW) { lines.push(cur); cur = w; } else cur = next;
  }
  if (cur) lines.push(cur);
  return lines;
}

const LINE_TYPES = { optCallWall: 'Call Wall', optPutWall: 'Put Wall', optMaxPain: 'Max Pain' };

// Eingaben im Einstellungsdialog (drawing-settings.js); die Verfälle kommen mit den Daten (#updateExpiryInputs)
const EXP = { key: 'exp', label: 'Verfall', type: 'select', def: 'front', options: [['front', 'Nächster Verfall'], ['all', 'Alle Verfälle zusammen']] };
const LINE_INPUTS = [EXP, { key: 'showPrice', label: 'Preis in der Beschriftung', type: 'bool', def: true }];
for (const k of Object.keys(LINE_TYPES)) INPUTS[k] = LINE_INPUTS;
INPUTS.optProfile = [
  EXP,
  { key: 'metric', label: 'Balken aus', type: 'select', def: 'oi', options: [['oi', 'Open Interest'], ['vol', 'Optionsvolumen (heute)']] },
  { key: 'widthPct', label: 'Breite (% des Charts)', type: 'number', def: 24, min: 5, max: 70, step: 1 },
  { key: 'callColor', label: 'Farbe Calls', type: 'color', def: COL.call },
  { key: 'putColor', label: 'Farbe Puts', type: 'color', def: COL.put },
  { key: 'opacity', label: 'Deckkraft (%)', type: 'number', def: 50, min: 5, max: 100, step: 5 },
];

/** Neues Objekt für ein Werkzeug der Gruppe (Felder wie bei anderen Zeichnungen). */
export function newOptObject(tool) {
  if (tool === 'optProfile' || tool === 'optProfileVol') {
    return { type: 'optProfile', points: [], color: COL.call, width: 1, style: 'solid', opts: { metric: tool === 'optProfileVol' ? 'vol' : 'oi' } };
  }
  const color = tool === 'optCallWall' ? COL.call : tool === 'optPutWall' ? COL.put : COL.pain;
  return { type: tool, points: [], color, width: 2, style: 'dashed', opts: {} };
}

const sumSide = (o, key) => (o && o[key] > 0 ? o[key] : 0);
const fmtExp = (d) => new Date(d + 'T12:00:00Z').toLocaleDateString(locale, { day: '2-digit', month: '2-digit', year: '2-digit' });

export class OptionLevels {
  /** @param view ChartView  @param onUpdate  wird nach neuen Daten aufgerufen (Neuzeichnen) */
  constructor(view, onUpdate) {
    this.view = view;
    this.onUpdate = onUpdate;
    this.symbol = null;
    this.data = null; // Antwort von /api/options
    this.status = ''; // Laden / Fehler
    this.loading = false;
    this.loadedAt = 0;
    this.loadId = 0;
    this.cache = new Map(); // exp -> levels (gilt für this.data)
    this.hint = null; // angezeigter Hinweis { text, since } – verschwindet nach HINT_MS
  }

  has(type) { return OPT_TYPES.has(type); }
  get expiries() { return this.data?.expiries || []; }

  /** Neues Chart-Symbol: alte Daten verwerfen (neue werden geholt, sobald ein Objekt sie braucht). */
  setSymbol(symbol) {
    if (symbol === this.symbol) return;
    this.symbol = symbol;
    this.data = null;
    this.cache.clear();
    this.status = '';
    this.hint = null;
    this.loadedAt = 0;
    this.loadId++;
    this.loading = false;
  }

  /** Daten bei Bedarf holen (beim ersten Zeichnen eines Objekts, danach alle 5 Minuten). */
  #ensure() {
    if (!this.symbol || this.loading) return;
    if (this.loadedAt && Date.now() - this.loadedAt < REFRESH_MS) return;
    this.#load();
  }

  async #load() {
    const id = ++this.loadId, sym = this.symbol;
    this.loading = true;
    if (!this.data) this.status = t('Optionsdaten werden geladen …');
    try {
      const r = await fetch('/api/options?symbol=' + encodeURIComponent(sym));
      const j = await r.json();
      if (id !== this.loadId) return;
      if (!r.ok || j.error) throw new Error(j.error || r.status);
      this.data = j;
      this.status = '';
    } catch (e) {
      if (id !== this.loadId) return;
      this.data = null;
      this.status = t('Keine Optionsdaten') + ': ' + t(String(e.message || e));
    } finally {
      if (id === this.loadId) {
        this.loading = false;
        this.loadedAt = Date.now();
        this.cache.clear();
        this.#updateExpiryInputs();
        this.onUpdate?.();
      }
    }
  }

  /** Verfälle der geladenen Kette als Auswahl im Einstellungsdialog. */
  #updateExpiryInputs() {
    EXP.options = [['front', 'Nächster Verfall'], ['all', 'Alle Verfälle zusammen'], ...this.expiries.slice(0, 16).map((e) => [e.exp, `${fmtExp(e.exp)} (${Math.round(e.days)} T)`])];
  }

  // ---------------------------------------------------------------- Auswertung
  /** Strikes mit Summen und die Levels für einen Verfall ('front', 'all' oder Datum). */
  levels(exp = 'front') {
    if (this.cache.has(exp)) return this.cache.get(exp);
    const res = this.#compute(exp);
    this.cache.set(exp, res);
    return res;
  }

  #compute(exp) {
    const ex = this.expiries;
    if (!ex.length) return null;
    let list, label, maxPain;
    if (exp === 'all') {
      list = ex;
      label = t('alle Verfälle');
    } else {
      // gewählter Verfall; sonst (oder „nächster“) der erste mit Open Interest
      const pick = ex.find((e) => e.exp === exp) || ex.find((e) => e.callOi + e.putOi > 0) || ex[0];
      list = [pick];
      label = fmtExp(pick.exp);
      maxPain = pick.maxPain;
    }
    const byK = new Map();
    for (const e of list) {
      for (const r of e.rows || []) {
        const s = byK.get(r.k) || { k: r.k, callOi: 0, putOi: 0, callVol: 0, putVol: 0 };
        s.callOi += sumSide(r.c, 'oi');
        s.putOi += sumSide(r.p, 'oi');
        s.callVol += sumSide(r.c, 'vol');
        s.putVol += sumSide(r.p, 'vol');
        byK.set(r.k, s);
      }
    }
    const strikes = [...byK.values()].sort((a, b) => a.k - b.k);
    if (!strikes.length) return null;
    let callWall = null, putWall = null;
    for (const s of strikes) {
      if (s.callOi > 0 && (!callWall || s.callOi > callWall.callOi)) callWall = s;
      if (s.putOi > 0 && (!putWall || s.putOi > putWall.putOi)) putWall = s;
    }
    if (maxPain == null && strikes.some((s) => s.callOi + s.putOi > 0)) {
      let best = Infinity;
      for (const K of strikes) {
        let pain = 0;
        for (const s of strikes) pain += s.callOi * Math.max(0, K.k - s.k) + s.putOi * Math.max(0, s.k - K.k);
        if (pain < best) { best = pain; maxPain = K.k; }
      }
    }
    return { strikes, callWall: callWall?.k ?? null, putWall: putWall?.k ?? null, maxPain, label };
  }

  /** Preis einer Linie (oder null). */
  priceOf(d) {
    const lv = this.levels(opt(d, 'exp'));
    if (!lv) return null;
    return d.type === 'optCallWall' ? lv.callWall : d.type === 'optPutWall' ? lv.putWall : d.type === 'optMaxPain' ? lv.maxPain : null;
  }

  // ---------------------------------------------------------------- Geometrie (Zeichnen und Anklicken)
  /** Linie: { y, label: { x, y, w, h, text } } bzw. Profil: { bars: [...], box } oder { status }. */
  #geom(ctx, d, r) {
    this.#ensure();
    const series = this.view.series;
    if (!series) return null;
    if (this.status || !this.data) return { status: this.status || t('Optionsdaten werden geladen …') };
    if (LINE_TYPES[d.type]) {
      const price = this.priceOf(d);
      if (price == null) return { status: t('Keine Open-Interest-Daten') };
      const y = series.priceToCoordinate(price);
      if (y == null) return null;
      const lv = this.levels(opt(d, 'exp'));
      const text = `${LINE_TYPES[d.type]}${opt(d, 'showPrice') ? '  ' + fmtNum(price, price < 10 ? 2 : price < 1000 ? 1 : 0) : ''}  ·  ${lv.label}`;
      ctx.font = '11px -apple-system, "Segoe UI", Roboto, sans-serif';
      const w = ctx.measureText(text).width + 12;
      return { y, label: { x: 8, y: y - 10, w, h: 20, text } };
    }
    // Profil
    const lv = this.levels(opt(d, 'exp'));
    if (!lv) return { status: t('Keine Open-Interest-Daten') };
    const m = opt(d, 'metric') === 'vol' ? 'Vol' : 'Oi';
    const max = Math.max(...lv.strikes.map((s) => s['call' + m] + s['put' + m]));
    if (!(max > 0)) return { status: m === 'Vol' ? t('Kein Optionsvolumen heute') : t('Keine Open-Interest-Daten') };
    const ys = lv.strikes.map((s) => series.priceToCoordinate(s.k));
    let gap = Infinity;
    for (let i = 1; i < ys.length; i++) if (ys[i] != null && ys[i - 1] != null) gap = Math.min(gap, Math.abs(ys[i] - ys[i - 1]));
    const bh = Math.max(2, Math.min(14, (gap === Infinity ? 10 : gap) * 0.78));
    const maxW = (r.w * opt(d, 'widthPct')) / 100;
    const bars = [];
    let top = Infinity, bottom = -Infinity, left = r.w;
    let allTop = Infinity; // Oberkante des ganzen Profils, auch außerhalb des Bildes (dort steht die Beschriftung)
    lv.strikes.forEach((s, i) => {
      const y = ys[i];
      if (y == null) return;
      const cw = (s['call' + m] / max) * maxW, pw = (s['put' + m] / max) * maxW;
      if (cw + pw < 0.5) return;
      allTop = Math.min(allTop, y - bh / 2);
      if (y < -bh || y > r.h + bh) return;
      bars.push({ y: y - bh / 2, h: bh, cw, pw });
      top = Math.min(top, y - bh / 2);
      bottom = Math.max(bottom, y + bh / 2);
      left = Math.min(left, r.w - cw - pw - 1);
    });
    return { bars, box: bars.length ? { x: left, y: top, w: r.w - left, h: bottom - top } : null, label: lv.label, labelY: allTop - 9, metric: m };
  }

  /** Zeichnen (wird von drawings.js für jedes Options-Objekt aufgerufen). */
  paint(ctx, d, r, emphasized) {
    const g = this.#geom(ctx, d, r);
    if (!g) return;
    ctx.save();
    ctx.font = '11px -apple-system, "Segoe UI", Roboto, sans-serif';
    ctx.textBaseline = 'middle';
    if (g.status) {
      // Jeder neue Hinweistext wird 5 s gezeigt, danach nicht mehr (bis Symbol oder Text wechseln)
      if (this.hint?.text !== g.status) {
        this.hint = { text: g.status, since: Date.now() };
        setTimeout(() => this.onUpdate?.(), HINT_MS + 50);
      }
      if (Date.now() - this.hint.since >= HINT_MS) { ctx.restore(); return; }
      // Hinweis oben rechts (alle Objekte schreiben an dieselbe Stelle), unter dem Symbol-Kopf (Handy) und
      // bei schmalem Chart umbrochen, damit er nicht über den Rand oder in den Kopf ragt
      const lines = wrapText(ctx, g.status, Math.max(80, r.w - 40));
      const tw = Math.max(...lines.map((l) => ctx.measureText(l).width));
      const top = topInset(this.view, r) + 8;
      const dark = this.view.theme.bg === '#000000';
      ctx.fillStyle = dark ? 'rgba(0,0,0,0.7)' : 'rgba(255,255,255,0.85)';
      ctx.beginPath();
      ctx.roundRect(r.w - tw - 22, top, tw + 14, 6 + lines.length * 14, 6);
      ctx.fill();
      ctx.fillStyle = dark ? '#bbb' : '#555';
      lines.forEach((l, i) => ctx.fillText(l, r.w - tw - 15, top + 10 + i * 14));
      ctx.restore();
      return;
    }
    if (g.label?.text !== undefined) {
      // Linie über die ganze Breite und beschriftetes Schild links
      const py = Math.round(g.y) + 0.5;
      ctx.strokeStyle = d.color;
      ctx.lineWidth = (d.width || 2) + (emphasized ? 0.5 : 0);
      ctx.setLineDash(d.style === 'dashed' ? [6, 4] : d.style === 'dotted' ? [2, 4] : []);
      ctx.beginPath();
      ctx.moveTo(0, py);
      ctx.lineTo(r.w, py);
      ctx.stroke();
      ctx.setLineDash([]);
      if (d.labels !== false) {
        const L = g.label;
        ctx.fillStyle = d.color;
        ctx.beginPath();
        ctx.roundRect(L.x, L.y, L.w, L.h, 5);
        ctx.fill();
        if (emphasized) {
          ctx.strokeStyle = this.view.theme.bg === '#000000' ? '#fff' : '#000';
          ctx.lineWidth = 1;
          ctx.stroke();
        }
        ctx.fillStyle = contrastText(d.color);
        ctx.fillText(L.text, L.x + 6, py);
      }
      ctx.restore();
      return;
    }
    // Profil
    const a = opt(d, 'opacity') / 100;
    const cc = opt(d, 'callColor'), pc = opt(d, 'putColor');
    ctx.globalAlpha = a;
    for (const b of g.bars) {
      if (b.cw > 0.5) {
        ctx.fillStyle = cc;
        ctx.beginPath();
        ctx.roundRect(r.w - b.cw, b.y, b.cw, b.h, [2, 0, 0, 2]);
        ctx.fill();
      }
      if (b.pw > 0.5) {
        ctx.fillStyle = pc;
        ctx.beginPath();
        ctx.roundRect(r.w - b.cw - b.pw - (b.cw > 0.5 ? 1 : 0), b.y, b.pw, b.h, [2, 0, 0, 2]);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
    if (g.box && d.labels !== false) {
      // kleine Beschriftung direkt über dem obersten Balken des Profils: Verfall und Datenart. Sie bleibt beim
      // Profil – auch wenn es nach oben aus dem Bild läuft (nicht am oberen Rand festhalten)
      const text = `${g.metric === 'Oi' ? 'Open Interest' : t('Volumen')} · ${g.label}`;
      const tw = ctx.measureText(text).width;
      ctx.fillStyle = this.view.theme.bg === '#000000' ? 'rgba(255,255,255,0.75)' : 'rgba(0,0,0,0.7)';
      ctx.fillText(text, r.w - tw - 4, g.labelY);
    }
    if (emphasized && g.box) {
      // Auswahl: Rahmen um das Profil
      ctx.strokeStyle = this.view.theme.bg === '#000000' ? 'rgba(255,255,255,0.6)' : 'rgba(0,0,0,0.5)';
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 3]);
      ctx.strokeRect(g.box.x + 0.5, g.box.y - 2.5, g.box.w - 1, g.box.h + 5);
    }
    ctx.restore();
  }

  /** Anklicken: Linie (±6 px) oder Schild; Profil: ein Balken (mit etwas Rand). */
  hit(ctx, d, r, pt) {
    const g = this.#geom(ctx, d, r);
    if (!g || g.status) return false;
    if (g.label?.text !== undefined) {
      const L = g.label;
      if (d.labels !== false && pt.x >= L.x && pt.x <= L.x + L.w && pt.y >= L.y && pt.y <= L.y + L.h) return true;
      return Math.abs(pt.y - g.y) <= HIT;
    }
    return g.bars.some((b) => pt.x >= r.w - b.cw - b.pw - 3 && pt.x <= r.w && pt.y >= b.y - 2 && pt.y <= b.y + b.h + 2);
  }
}

/** Schwarz oder Weiß, je nachdem, was auf der Farbe besser lesbar ist. */
function contrastText(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
  if (!m) return '#fff';
  const n = parseInt(m[1], 16);
  const l = (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  return l > 0.62 ? '#000' : '#fff';
}
