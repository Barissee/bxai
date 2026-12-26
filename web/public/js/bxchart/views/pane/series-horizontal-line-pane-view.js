// bxai-Chart. Grundlage: Lightweight Charts™ 5.3.0 © TradingView, Inc. (Apache 2.0, siehe LICENSE und NOTICE), geändert für bxai.one
import { LineStyle } from '../../renderers/draw-line.js';
import { HorizontalLineRenderer } from '../../renderers/horizontal-line-renderer.js';

export class SeriesHorizontalLinePaneView {
  _lineRendererData = {
    y: 0,
    color: 'rgba(0, 0, 0, 0)',
    lineWidth: 1,
    lineStyle: LineStyle.Solid,
    visible: false,
  };

  _lineRenderer = new HorizontalLineRenderer();
  _invalidated = true;

  constructor(series) {
    this._series = series;
    this._model = series.model();
    this._lineRenderer.setData(this._lineRendererData);
  }

  update() {
    this._invalidated = true;
  }

  renderer() {
    if (!this._series.visible()) {
      return null;
    }

    if (this._invalidated) {
      this._updateImpl();
      this._invalidated = false;
    }
    return this._lineRenderer;
  }
}
