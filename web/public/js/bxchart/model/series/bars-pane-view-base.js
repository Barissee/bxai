// bxai-Chart. Grundlage: Lightweight Charts™ 5.3.0 © TradingView, Inc. (Apache 2.0, siehe LICENSE und NOTICE), geändert für bxai.one
import { undefinedIfNull } from '../../helpers/strict-type-checks.js';

import { PlotRowValueIndex } from '../../model/plot-data.js';
import { hitTestSeriesRange } from '../../renderers/range-hit-test.js';

import { SeriesPaneViewBase } from './series-pane-view-base.js';

export class BarsPaneViewBase extends SeriesPaneViewBase {
  constructor(series, model) {
    super(series, model, false);
  }

  _hitTestImpl(x, y) {
    return hitTestSeriesRange(
      this._items,
      this._itemsVisibleRange,
      x,
      y,
      this._model.timeScale().barSpacing(),
      this._series.options().hitTestTolerance,
      (bar, out) => {
        out[0] = bar.highY;
        out[1] = bar.lowY;
      }
    );
  }

  _convertToCoordinates(priceScale, timeScale, firstValue) {
    timeScale.indexesToCoordinates(this._items, undefinedIfNull(this._itemsVisibleRange));
    priceScale.barPricesToCoordinates(this._items, firstValue, undefinedIfNull(this._itemsVisibleRange));
  }

  _createDefaultItem(time, bar, colorer) {
    return {
      time: time,
      open: bar.value[PlotRowValueIndex.Open],
      high: bar.value[PlotRowValueIndex.High],
      low: bar.value[PlotRowValueIndex.Low],
      close: bar.value[PlotRowValueIndex.Close],
      x: NaN,
      openY: NaN,
      highY: NaN,
      lowY: NaN,
      closeY: NaN,
    };
  }

  _fillRawPoints() {
    const colorer = this._series.barColorer();

    this._items = this._itemsFromRows(this._series.conflatedBars().rows(), (row) => this._createRawItem(row.index, row, colorer));
  }
}
