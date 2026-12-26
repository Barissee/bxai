// bxai-Chart. Grundlage: Lightweight Charts™ 5.3.0 © TradingView, Inc. (Apache 2.0, siehe LICENSE und NOTICE), geändert für bxai.one
import { RangeImpl } from './range-impl.js';

export class TimeScaleVisibleRange {
  constructor(logicalRange) {
    this._logicalRange = logicalRange;
  }

  strictRange() {
    if (this._logicalRange === null) {
      return null;
    }

    return new RangeImpl(
      Math.floor(this._logicalRange.left()),
      Math.ceil(this._logicalRange.right())
    );
  }

  logicalRange() {
    return this._logicalRange;
  }

  static invalid() {
    return new TimeScaleVisibleRange(null);
  }
}
