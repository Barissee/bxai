// Dinosaurier an der ersten Kerze: zeigt an, dass die ganze verfügbare Kurshistorie geladen ist.
// Als Pane-Primitive gezeichnet, damit er beim Zoomen/Verschieben mitwandert.

export class DinoMarker {
  /** @param view ChartView (liefert bars, series, type) */
  constructor(view) {
    this.view = view;
    this.on = false;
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
  paneViews() { return this.on ? [this._paneView] : []; }

  set(on) {
    if (this.on === on) return;
    this.on = on;
    this.request?.();
  }

  /**
   * Position in Pixeln: x = erste Kerze, y = Preis 0 (Füße stehen auf der 0-Linie).
   * Liegt die 0 unterhalb des sichtbaren Bereichs, steht er am unteren Rand.
   */
  position(paneH = Infinity) {
    const v = this.view, b = v.bars[0];
    if (!this.on || !b || !v.series) return null;
    const x = v.chart.timeScale().timeToCoordinate(b.time);
    const y0 = v.series.priceToCoordinate(0);
    if (x == null || y0 == null) return null;
    return { x, y: Math.min(y0, paneH - 2) };
  }

  /** Weiße Silhouette des Emojis (einmal erzeugt, gespiegelt: schaut nach rechts in die Kursgeschichte). */
  #sprite(size) {
    if (this._sprite?.size === size) return this._sprite.canvas;
    const dpr = window.devicePixelRatio || 1;
    const c = document.createElement('canvas');
    c.width = c.height = Math.ceil(size * 1.3 * dpr);
    const g = c.getContext('2d');
    g.scale(dpr, dpr);
    g.font = `${size}px "Segoe UI Emoji","Apple Color Emoji","Noto Color Emoji",sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'bottom';
    g.translate(size * 0.65, size * 1.25);
    g.scale(-1, 1);
    g.fillText('🦖', 0, 0);
    // alles, was gezeichnet ist, weiß färben
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalCompositeOperation = 'source-in';
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, c.width, c.height);
    this._sprite = { size, canvas: c };
    return c;
  }

  #draw(ctx, paneH) {
    const p = this.position(paneH);
    if (!p) return;
    const size = 26, box = size * 1.3;
    // Füße (unterer Rand der Grafik) auf der 0-Linie
    ctx.drawImage(this.#sprite(size), p.x - box / 2, p.y - box + size * 0.05 * 1, box, box);
  }
}
