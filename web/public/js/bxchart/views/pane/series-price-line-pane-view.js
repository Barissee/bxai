// bxai-Chart. Grundlage: Lightweight Charts™ 5.3.0 © TradingView, Inc. (Apache 2.0, siehe LICENSE und NOTICE), geändert für bxai.one
import { PriceLineSource } from '../../model/series-options.js';

import { SeriesHorizontalLinePaneView } from './series-horizontal-line-pane-view.js';

export class SeriesPriceLinePaneView extends SeriesHorizontalLinePaneView {
  constructor(series) {
    super(series);
  }

  _updateImpl() {
    const data = this._lineRendererData;
    data.visible = false;

    const seriesOptions = this._series.options();
    if (!seriesOptions.priceLineVisible || !this._series.visible()) {
      return;
    }

    const lastValueData = this._series.lastValueData(seriesOptions.priceLineSource === PriceLineSource.LastBar);
    if (lastValueData.noData) {
      return;
    }

    data.visible = true;
    data.y = lastValueData.coordinate;
    data.color = this._series.priceLineColor(lastValueData.color);
    data.lineWidth = seriesOptions.priceLineWidth;
    data.lineStyle = seriesOptions.priceLineStyle;
  }
}
