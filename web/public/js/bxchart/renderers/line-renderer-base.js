// bxai-Chart. Grundlage: Lightweight Charts™ 5.3.0 © TradingView, Inc. (Apache 2.0, siehe LICENSE und NOTICE), geändert für bxai.one
import { BitmapCoordinatesPaneRenderer } from './bitmap-coordinates-pane-renderer.js';
import { getDashPatternLength, setLineStyle } from './draw-line.js';
import { drawSeriesPointMarkers } from './draw-series-point-markers.js';
import { walkLine } from './walk-line.js';

function finishStyledArea(scope, style) {
  const ctx = scope.context;
  ctx.strokeStyle = style;
  ctx.stroke();
}

export class PaneRendererLineBase extends BitmapCoordinatesPaneRenderer {
  _data = null;

  setData(data) {
    this._data = data;
  }

  _drawImpl(renderingScope) {
    if (this._data === null) {
      return;
    }

    const { items, visibleRange, barWidth, lineType, lineWidth, lineStyle, pointMarkersRadius } = this._data;

    if (visibleRange === null) {
      return;
    }

    const ctx = renderingScope.context;

    ctx.lineCap = 'butt';
    ctx.lineWidth = lineWidth * renderingScope.verticalPixelRatio;

    const dashPattern = setLineStyle(ctx, lineStyle);

    ctx.lineJoin = 'round';

    const styleGetter = this._strokeStyle.bind(this);

    const dashPatternLength = getDashPatternLength(dashPattern);

    if (lineType !== undefined) {
      walkLine(renderingScope, items, lineType, visibleRange, barWidth, styleGetter, finishStyledArea, dashPatternLength);
    }

    if (pointMarkersRadius) {
      drawSeriesPointMarkers(renderingScope, items, pointMarkersRadius, visibleRange, styleGetter);
    }
  }
}
