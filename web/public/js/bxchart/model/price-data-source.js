// bxai-Chart. Grundlage: Lightweight Charts™ 5.3.0 © TradingView, Inc. (Apache 2.0, siehe LICENSE und NOTICE), geändert für bxai.one
import { DataSource } from './data-source.js';

export class PriceDataSource extends DataSource {
  constructor(model) {
    super();
    this._model = model;
  }

  model() {
    return this._model;
  }
}
