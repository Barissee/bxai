// bxai-Chart. Grundlage: Lightweight Charts™ 5.3.0 © TradingView, Inc. (Apache 2.0, siehe LICENSE und NOTICE), geändert für bxai.one
import { formatDate } from './format-date.js';

export class DateFormatter {
  constructor(dateFormat = 'yyyy-MM-dd', locale = 'default') {
    this._dateFormat = dateFormat;
    this._locale = locale;
  }

  format(date) {
    return formatDate(date, this._dateFormat, this._locale);
  }
}
