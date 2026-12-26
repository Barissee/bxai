// bxai-Chart (bxai.one)
import { releaseCanvas } from './canvas-utils.js';

const KEEP_MS = 4000; // so lange ungenutzt behalten, danach Speicher freigeben (iPhone)

function copyCanvas(ctx, source) {
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalCompositeOperation = 'copy';
  ctx.drawImage(source, 0, 0);
  ctx.restore();
}

/**
 * Zwischenbild eines Bereichs: alles unter den Zeichnungen (Hintergrund, Gitter, Kerzen, Indikatoren). Ändert sich
 * nur eine Zeichnung – sie wird gezogen, gerade angelegt oder liegt unter der Maus –, holt der Bereich dieses Bild
 * zurück und malt nur die Zeichnungen neu, statt jedes Mal alle Kerzen. Es entsteht erst, wenn es gebraucht wird.
 */
export class PaneUnderlay {
  _canvas = null;
  _valid = false;
  _usedAt = 0;

  /** Der Chart wurde neu gezeichnet: das Zwischenbild passt nicht mehr. */
  invalidate() {
    this._valid = false;
    if (this._canvas !== null && performance.now() - this._usedAt > KEEP_MS) {
      this.release();
    }
  }

  /** Zwischenbild auf die Zeichenfläche legen; false = es gibt kein passendes. */
  restore(canvas, contextOptions) {
    if (!this._valid || this._canvas.width !== canvas.width || this._canvas.height !== canvas.height) {
      return false;
    }
    this._usedAt = performance.now();
    copyCanvas(canvas.getContext('2d', contextOptions), this._canvas);
    return true;
  }

  /** Frisch gezeichneten Chart (noch ohne Zeichnungen) merken. */
  capture(canvas, contextOptions) {
    this._canvas ??= canvas.ownerDocument.createElement('canvas');
    if (this._canvas.width !== canvas.width || this._canvas.height !== canvas.height) {
      this._canvas.width = canvas.width;
      this._canvas.height = canvas.height;
    }
    copyCanvas(this._canvas.getContext('2d', contextOptions), canvas);
    this._valid = true;
    this._usedAt = performance.now();
  }

  release() {
    if (this._canvas !== null) {
      releaseCanvas(this._canvas);
      this._canvas = null;
    }
    this._valid = false;
  }
}
