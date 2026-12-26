// bxai-Chart. Grundlage: Lightweight Charts™ 5.3.0 © TradingView, Inc. (Apache 2.0, siehe LICENSE und NOTICE), geändert für bxai.one
import { ensureNotNull } from '../helpers/assertions.js';

import { isDefaultPriceScale } from '../model/default-price-scale.js';
import { PriceRangeImpl } from '../model/price-range-impl.js';
import { createPriceScaleOptions } from '../model/price-scale.js';
import { convertPriceRangeFromLog } from '../model/price-scale-conversions.js';
import { precisionByMinMove } from '../model/series-options.js';

export class PriceScaleApi {
  constructor(chartWidget, priceScaleId, paneIndex) {
    this._chartWidget = chartWidget;
    this._priceScaleId = priceScaleId;
    this._paneIndex = paneIndex ?? 0;
  }

  applyOptions(options) {
    this._chartWidget.model().applyPriceScaleOptions(this._priceScaleId, options, this._paneIndex);
  }

  options() {
    const model = this._chartWidget.model();
    const scale = model.findPriceScale(this._priceScaleId, this._paneIndex);
    if (scale == null) {
      return createPriceScaleOptions(model.options().overlayPriceScales);
    }

    return scale.priceScale.options();
  }

  width() {
    if (!isDefaultPriceScale(this._priceScaleId)) {
      return 0;
    }

    return this._chartWidget.getPriceAxisWidth(this._priceScaleId);
  }

  setVisibleRange(range) {
    this.setAutoScale(false);
    this._priceScale().setCustomPriceRange(new PriceRangeImpl(range.from, range.to));
  }

  getVisibleRange() {
    let range = this._priceScale().priceRange();

    if (range === null) {
      return null;
    }

    let from;
    let to;

    if (this._priceScale().isLog()) {
      const minMove = this._priceScale().minMove();
      const minMovePrecision = precisionByMinMove(minMove);

      range = convertPriceRangeFromLog(range, this._priceScale().getLogFormula());

      from = Number((Math.round(range.minValue() / minMove) * minMove).toFixed(minMovePrecision));
      to = Number((Math.round(range.maxValue() / minMove) * minMove).toFixed(minMovePrecision));
    } else {
      from = range.minValue();
      to = range.maxValue();
    }

    return {
      from,
      to,
    };
  }

  setAutoScale(on) {
    this.applyOptions({ autoScale: on });
  }

  _priceScale() {
    return ensureNotNull(this._chartWidget.model().findPriceScale(this._priceScaleId, this._paneIndex)).priceScale;
  }
}
