// bxai-Chart. Grundlage: Lightweight Charts™ 5.3.0 © TradingView, Inc. (Apache 2.0, siehe LICENSE und NOTICE), geändert für bxai.one
import { HitTestPriority } from '../model/internal-hit-test.js';

import { BitmapCoordinatesPaneRenderer } from './bitmap-coordinates-pane-renderer.js';
import { drawHorizontalLine, setLineStyle } from './draw-line.js';

const DEFAULT_HIT_TEST_TOLERANCE = 7;

export class HorizontalLineRenderer extends BitmapCoordinatesPaneRenderer {
  _data = null;

  setData(data) {
    this._data = data;
  }

  hitTest(x, y) {
    if (!this._data?.visible) {
      return null;
    }

    const { y: itemY, lineWidth, hitTestTolerance = DEFAULT_HIT_TEST_TOLERANCE, externalId } = this._data;
    // Expand the hit area by lineWidth + tolerance on each side. Baseline lines and
    // internal price lines use this renderer's fallback default rather than the
    // series hitTestTolerance option, so callers that omit the field keep the legacy grab area.
    if (y >= itemY - lineWidth - hitTestTolerance && y <= itemY + lineWidth + hitTestTolerance) {
      return {
        hitTestData: this._data,
        distance: Math.abs(y - itemY),
        priority: HitTestPriority.Point,
        itemType: 'price-line',
        externalId: externalId,
      };
    }

    return null;
  }

  _drawImpl({ context: ctx, bitmapSize, horizontalPixelRatio, verticalPixelRatio }) {
    if (this._data === null) {
      return;
    }

    if (this._data.visible === false) {
      return;
    }

    const y = Math.round(this._data.y * verticalPixelRatio);
    if (y < 0 || y > bitmapSize.height) {
      return;
    }

    ctx.lineCap = 'butt';
    ctx.strokeStyle = this._data.color;
    ctx.lineWidth = Math.floor(this._data.lineWidth * horizontalPixelRatio);
    setLineStyle(ctx, this._data.lineStyle);
    drawHorizontalLine(ctx, y, 0, bitmapSize.width);
  }
}
