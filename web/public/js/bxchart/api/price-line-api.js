// bxai-Chart. Grundlage: Lightweight Charts™ 5.3.0 © TradingView, Inc. (Apache 2.0, siehe LICENSE und NOTICE), geändert für bxai.one
export class PriceLine {
  constructor(priceLine) {
    this._priceLine = priceLine;
  }

  applyOptions(options) {
    this._priceLine.applyOptions(options);
  }
  options() {
    return this._priceLine.options();
  }

  priceLine() {
    return this._priceLine;
  }
}
