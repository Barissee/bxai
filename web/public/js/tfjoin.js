// Trennlinien zwischen angehängter älterer Historie (größere Zeiteinheit) und der nächstkleineren.
// Als Pane-Primitive gezeichnet: gestrichelte senkrechte Linie mit Beschriftung „1h | 1m“.
import { tfLabel } from './util.js';

export class TfJoinMarker {
  /** @param view ChartView */
  constructor(view) {
    this.view = view;
    this.joins = []; // [{ time (erste Kerze des neueren Teils), older, newer }]
    this.request = null;
    const self = this;
    this._paneView = {
      zOrder: () => 'top',
      renderer: () => ({
        draw(target) {
          target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => self.#draw(ctx, mediaSize.height));
        },
      }),
    };
  }

  attached({ requestUpdate }) { this.request = requestUpdate; }
  detached() { this.request = null; }
  updateAllViews() {}
  paneViews() { return this.joins.length ? [this._paneView] : []; }

  set(joins) {
    this.joins = joins || [];
    this.request?.();
  }

  #draw(ctx, h) {
    const v = this.view, ts = v.chart.timeScale();
    const dark = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim() !== '#ffffff';
    const col = dark ? 'rgba(255,255,255,0.55)' : 'rgba(0,0,0,0.5)';
    ctx.save();
    ctx.font = '11px -apple-system, "Segoe UI", sans-serif';
    ctx.textBaseline = 'top';
    for (const j of this.joins) {
      const c = ts.timeToCoordinate(j.time);
      if (c == null) continue;
      const x = c - ts.options().barSpacing / 2; // zwischen letzter älterer und erster neuerer Kerze
      ctx.strokeStyle = col;
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(Math.round(x) + 0.5, 0);
      ctx.lineTo(Math.round(x) + 0.5, h);
      ctx.stroke();
      ctx.setLineDash([]);
      const text = `${tfLabel(j.older)}  |  ${tfLabel(j.newer)}`;
      const w = ctx.measureText(text).width + 12;
      const y = h - 26;
      ctx.fillStyle = dark ? 'rgba(0,0,0,0.75)' : 'rgba(255,255,255,0.85)';
      ctx.strokeStyle = col;
      ctx.beginPath();
      ctx.roundRect(x - w / 2, y, w, 18, 4);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = dark ? '#fff' : '#000';
      ctx.fillText(text, x - w / 2 + 6, y + 3);
    }
    ctx.restore();
  }
}
