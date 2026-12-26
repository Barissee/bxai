// bxai-Chart. Grundlage: Lightweight Charts™ 5.3.0 © TradingView, Inc. (Apache 2.0, siehe LICENSE und NOTICE), geändert für bxai.one
import { DateFormatter } from './date-formatter.js';
import { TimeFormatter } from './time-formatter.js';

const defaultParams = {
  dateFormat: 'yyyy-MM-dd',
  timeFormat: '%h:%m:%s',
  dateTimeSeparator: ' ',
  locale: 'default',
};

export class DateTimeFormatter {
  constructor(params = {}) {
    const formatterParams = { ...defaultParams, ...params };
    this._dateFormatter = new DateFormatter(formatterParams.dateFormat, formatterParams.locale);
    this._timeFormatter = new TimeFormatter(formatterParams.timeFormat);
    this._separator = formatterParams.dateTimeSeparator;
  }

  format(dateTime) {
    return `${this._dateFormatter.format(dateTime)}${this._separator}${this._timeFormatter.format(dateTime)}`;
  }
}
