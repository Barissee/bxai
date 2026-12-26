// bxai-Chart. Grundlage: fancy-canvas 2.1.0 (TradingView, MIT, siehe NOTICE), neu geschrieben für bxai.one
/**
 * Zeichenfläche mit zwei Maßsystemen: Bildpunkte des Geräts (bitmap) und CSS-Pixel (media). Beide Aufrufe sichern
 * den Zustand des Zeichenstifts und stellen ihn danach wieder her.
 */
export class CanvasRenderingTarget2D {
  constructor(context, mediaSize, bitmapSize) {
    if (mediaSize.width === 0 || mediaSize.height === 0) {
      throw new TypeError('Rendering target could only be created on a media with positive width and height');
    }
    if (bitmapSize.width === 0 || bitmapSize.height === 0) {
      throw new TypeError('Rendering target could only be created using a bitmap with positive integer width and height');
    }
    this._mediaSize = mediaSize;
    this._bitmapSize = bitmapSize;
    this._context = context;
  }

  useMediaCoordinateSpace(f) {
    const ctx = this._context;
    try {
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.scale(this._horizontalPixelRatio, this._verticalPixelRatio);
      return f({ context: ctx, mediaSize: this._mediaSize });
    } finally {
      ctx.restore();
    }
  }

  useBitmapCoordinateSpace(f) {
    const ctx = this._context;
    try {
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      return f({
        context: ctx,
        mediaSize: this._mediaSize,
        bitmapSize: this._bitmapSize,
        horizontalPixelRatio: this._horizontalPixelRatio,
        verticalPixelRatio: this._verticalPixelRatio,
      });
    } finally {
      ctx.restore();
    }
  }

  get _horizontalPixelRatio() {
    return this._bitmapSize.width / this._mediaSize.width;
  }

  get _verticalPixelRatio() {
    return this._bitmapSize.height / this._mediaSize.height;
  }
}

/** Zeichenfläche eines gebundenen Canvas (siehe bitmap-size.js), null solange er keine Größe hat. */
export function tryCreateCanvasRenderingTarget2D(binding, contextOptions) {
  const mediaSize = binding.canvasElementClientSize;
  if (mediaSize.width === 0 || mediaSize.height === 0) {
    return null;
  }
  const bitmapSize = binding.bitmapSize;
  if (bitmapSize.width === 0 || bitmapSize.height === 0) {
    return null;
  }
  const context = binding.canvasElement.getContext('2d', contextOptions);
  if (context === null) {
    return null;
  }
  return new CanvasRenderingTarget2D(context, mediaSize, bitmapSize);
}
