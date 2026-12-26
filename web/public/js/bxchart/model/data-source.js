// bxai-Chart. Grundlage: Lightweight Charts™ 5.3.0 © TradingView, Inc. (Apache 2.0, siehe LICENSE und NOTICE), geändert für bxai.one
export class DataSource {
  _priceScale = null;

  _zorder = 0;

  zorder() {
    return this._zorder;
  }

  setZorder(zorder) {
    this._zorder = zorder;
  }

  priceScale() {
    return this._priceScale;
  }

  setPriceScale(priceScale) {
    this._priceScale = priceScale;
  }

  labelPaneViews(pane) {
    return [];
  }

  timeAxisViews() {
    return [];
  }

  visible() {
    return true;
  }
}
