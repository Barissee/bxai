// bxai-Chart. Grundlage: Lightweight Charts™ 5.3.0 © TradingView, Inc. (Apache 2.0, siehe LICENSE und NOTICE), geändert für bxai.one
import { PriceRangeImpl } from './price-range-impl.js';

export class AutoscaleInfoImpl {
  constructor(priceRange, margins) {
    this._priceRange = priceRange;
    this._margins = margins || null;
  }

  priceRange() {
    return this._priceRange;
  }

  margins() {
    return this._margins;
  }

  toRaw() {
    return {
      priceRange: this._priceRange === null ? null : this._priceRange.toRaw(),
      margins: this._margins || undefined,
    };
  }

  static fromRaw(raw) {
    return (raw === null) ? null : new AutoscaleInfoImpl(PriceRangeImpl.fromRaw(raw.priceRange), raw.margins);
  }
}
