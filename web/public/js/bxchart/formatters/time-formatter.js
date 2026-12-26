// bxai-Chart. Grundlage: Lightweight Charts™ 5.3.0 © TradingView, Inc. (Apache 2.0, siehe LICENSE und NOTICE), geändert für bxai.one
import { numberToStringWithLeadingZero } from './price-formatter.js';

export class TimeFormatter {
  constructor(format) {
    this._formatStr = format || '%h:%m:%s';
  }

  format(date) {
    return this._formatStr.replace('%h', numberToStringWithLeadingZero(date.getUTCHours(), 2)).
      replace('%m', numberToStringWithLeadingZero(date.getUTCMinutes(), 2)).
      replace('%s', numberToStringWithLeadingZero(date.getUTCSeconds(), 2));
  }
}
