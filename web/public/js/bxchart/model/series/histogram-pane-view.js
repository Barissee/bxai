// bxai-Chart. Grundlage: Lightweight Charts™ 5.3.0 © TradingView, Inc. (Apache 2.0, siehe LICENSE und NOTICE), geändert für bxai.one
import { ensureNotNull } from '../../helpers/assertions.js';

import { PaneRendererHistogram } from '../../renderers/histogram-renderer.js';
import { hitTestSeriesRange } from '../../renderers/range-hit-test.js';

import { LinePaneViewBase } from './line-pane-view-base.js';

export class SeriesHistogramPaneView extends LinePaneViewBase {
  _renderer = new PaneRendererHistogram();

  _hitTestImpl(x, y) {
    const histogramBase = this._series.priceScale().priceToCoordinate(this._series.options().base, ensureNotNull(this._series.firstValue()).value);
    if (histogramBase === null) {
      return null;
    }

    return hitTestSeriesRange(
      this._items,
      this._itemsVisibleRange,
      x,
      y,
      this._model.timeScale().barSpacing(),
      this._series.options().hitTestTolerance,
      (item, out) => {
        out[0] = item.y;
        out[1] = histogramBase;
      }
    );
  }

  _createRawItem(time, price, colorer) {
    return {
      ...this._createRawItemBase(time, price),
      ...colorer.barStyle(time),
    };
  }

  _prepareRendererData() {
    const data = {
      items: this._items,
      barSpacing: this._model.timeScale().barSpacing(),
      visibleRange: this._itemsVisibleRange,
      histogramBase: this._series.priceScale().priceToCoordinate(this._series.options().base, ensureNotNull(this._series.firstValue()).value),
    };

    this._renderer.setData(data);
  }
}
