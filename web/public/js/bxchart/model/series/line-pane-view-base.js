// bxai-Chart. Grundlage: Lightweight Charts™ 5.3.0 © TradingView, Inc. (Apache 2.0, siehe LICENSE und NOTICE), geändert für bxai.one
import { undefinedIfNull } from '../../helpers/strict-type-checks.js';

import { PlotRowValueIndex } from '../plot-data.js';
import { SeriesPaneViewBase } from './series-pane-view-base.js';

export class LinePaneViewBase extends SeriesPaneViewBase {
  constructor(series, model) {
    super(series, model, true);
  }

  _convertToCoordinates(priceScale, timeScale, firstValue) {
    timeScale.indexesToCoordinates(this._items, undefinedIfNull(this._itemsVisibleRange));
    priceScale.pointsArrayToCoordinates(this._items, firstValue, undefinedIfNull(this._itemsVisibleRange));
  }

  _createRawItemBase(time, price) {
    return {
      time: time,
      price: price,
      x: NaN,
      y: NaN,
    };
  }

  _fillRawPoints() {
    const colorer = this._series.barColorer();
    this._items = this._itemsFromRows(this._series.conflatedBars().rows(), (row) => {
      const isConflated = (row.originalDataCount ?? 1) > 1;
      let value;

      if (isConflated) {
        const high = row.value[PlotRowValueIndex.High];
        const low = row.value[PlotRowValueIndex.Low];
        const close = row.value[PlotRowValueIndex.Close];

        const highMove = Math.abs(high - close);
        const lowMove = Math.abs(low - close);

        // in case of conflation we want to show more extreme price to represent the range
        // and we choose the one which is further from the close price
        value = (highMove > lowMove) ? high : low;
      } else {
        value = row.value[PlotRowValueIndex.Close];
      }

      return this._createRawItem(row.index, value, colorer);
    });
  }
}
