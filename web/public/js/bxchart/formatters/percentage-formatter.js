// bxai-Chart. Grundlage: Lightweight Charts™ 5.3.0 © TradingView, Inc. (Apache 2.0, siehe LICENSE und NOTICE), geändert für bxai.one
import { PriceFormatter } from './price-formatter.js';

export class PercentageFormatter extends PriceFormatter {
  constructor(priceScale = 100) {
    super(priceScale);
  }

  format(price) {
    return `${super.format(price)}%`;
  }
}
