// bxai-Chart. Grundlage: Lightweight Charts™ 5.3.0 © TradingView, Inc. (Apache 2.0, siehe LICENSE und NOTICE), geändert für bxai.one
import { PriceScaleMode } from '../../model/price-scale.js';

import { SeriesHorizontalLinePaneView } from './series-horizontal-line-pane-view.js';

export class SeriesHorizontalBaseLinePaneView extends SeriesHorizontalLinePaneView {
  constructor(series) {
    super(series);
  }

  _updateImpl() {
    this._lineRendererData.visible = false;

    const priceScale = this._series.priceScale();
    const mode = priceScale.mode().mode;
    if (mode !== PriceScaleMode.Percentage && mode !== PriceScaleMode.IndexedTo100) {
      return;
    }

    const seriesOptions = this._series.options();

    if (!seriesOptions.baseLineVisible || !this._series.visible()) {
      return;
    }

    const firstValue = this._series.firstValue();
    if (firstValue === null) {
      return;
    }

    this._lineRendererData.visible = true;
    this._lineRendererData.y = priceScale.priceToCoordinate(firstValue.value, firstValue.value);
    this._lineRendererData.color = seriesOptions.baseLineColor;
    this._lineRendererData.lineWidth = seriesOptions.baseLineWidth;
    this._lineRendererData.lineStyle = seriesOptions.baseLineStyle;
  }
}
