// bxai-Chart. Grundlage: Lightweight Charts™ 5.3.0 © TradingView, Inc. (Apache 2.0, siehe LICENSE und NOTICE), geändert für bxai.one
export class FormatterBase {
  formatTickmarks(prices) {
    return prices.map((price) => this.format(price));
  }
}
