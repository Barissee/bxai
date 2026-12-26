// bxai-Chart. Grundlage: Lightweight Charts™ 5.3.0 © TradingView, Inc. (Apache 2.0, siehe LICENSE und NOTICE), geändert für bxai.one
import { DateFormatter } from '../../formatters/date-formatter.js';
import { DateTimeFormatter } from '../../formatters/date-time-formatter.js';

import { ensureNotNull } from '../../helpers/assertions.js';
import { merge } from '../../helpers/strict-type-checks.js';

import { markWithGreaterWeight } from '../time-scale.js';
import { defaultTickMarkFormatter } from './default-tick-mark-formatter.js';
import { fillWeightsForPoints } from './time-scale-point-weight-generator.js';
import { convertStringsToBusinessDays, convertStringToBusinessDay, convertTime, selectTimeConverter } from './time-utils.js';
import { TickMarkType, TickMarkWeight } from './types.js';

function weightToTickMarkType(weight, timeVisible, secondsVisible) {
  switch (weight) {
    case TickMarkWeight.LessThanSecond:
    case TickMarkWeight.Second:
      return timeVisible
        ? (secondsVisible ? TickMarkType.TimeWithSeconds : TickMarkType.Time)
        : TickMarkType.DayOfMonth;

    case TickMarkWeight.Minute1:
    case TickMarkWeight.Minute5:
    case TickMarkWeight.Minute30:
    case TickMarkWeight.Hour1:
    case TickMarkWeight.Hour3:
    case TickMarkWeight.Hour6:
    case TickMarkWeight.Hour12:
      return timeVisible ? TickMarkType.Time : TickMarkType.DayOfMonth;

    case TickMarkWeight.Day:
      return TickMarkType.DayOfMonth;

    case TickMarkWeight.Month:
      return TickMarkType.Month;

    case TickMarkWeight.Year:
      return TickMarkType.Year;
  }
}

export class HorzScaleBehaviorTime {
  options() {
    return this._options;
  }

  setOptions(options) {
    this._options = options;
    this.updateFormatter(options.localization);
  }

  preprocessData(data) {
    if (Array.isArray(data)) {
      convertStringsToBusinessDays(data);
    } else {
      convertStringToBusinessDay(data);
    }
  }

  createConverterToInternalObj(data) {
    return ensureNotNull(selectTimeConverter(data));
  }

  key(item) {
    if (typeof item === 'object' && 'timestamp' in item) {
      return item.timestamp;
    } else {
      return this.key(this.convertHorzItemToInternal(item));
    }
  }

  cacheKey(item) {
    const time = item;
    return time.businessDay === undefined
      ? new Date(time.timestamp * 1000).getTime()
      : new Date(Date.UTC(time.businessDay.year, time.businessDay.month - 1, time.businessDay.day)).getTime();
  }

  convertHorzItemToInternal(item) {
    return convertTime(item);
  }

  updateFormatter(options) {
    if (!this._options) {
      return;
    }
    const dateFormat = options.dateFormat;

    if (this._options.timeScale.timeVisible) {
      this._dateTimeFormatter = new DateTimeFormatter({
        dateFormat: dateFormat,
        timeFormat: this._options.timeScale.secondsVisible ? '%h:%m:%s' : '%h:%m',
        dateTimeSeparator: '   ',
        locale: options.locale,
      });
    } else {
      this._dateTimeFormatter = new DateFormatter(dateFormat, options.locale);
    }
  }

  formatHorzItem(item) {
    const tp = item;
    return this._dateTimeFormatter.format(new Date(tp.timestamp * 1000));
  }

  formatTickmark(tickMark, localizationOptions) {
    const tickMarkType = weightToTickMarkType(tickMark.weight, this._options.timeScale.timeVisible, this._options.timeScale.secondsVisible);

    const options = this._options.timeScale;

    if (options.tickMarkFormatter !== undefined) {
      const tickMarkString = options.tickMarkFormatter(
        tickMark.originalTime,
        tickMarkType,
        localizationOptions.locale
      );
      if (tickMarkString !== null) {
        return tickMarkString;
      }
    }

    return defaultTickMarkFormatter(tickMark.time, tickMarkType, localizationOptions.locale);
  }

  maxTickMarkWeight(tickMarks) {
    let maxWeight = tickMarks.reduce(markWithGreaterWeight, tickMarks[0]).weight;

    // special case: it looks strange if 15:00 is bold but 14:00 is not
    // so if maxWeight > TickMarkWeight.Hour1 and < TickMarkWeight.Day reduce it to TickMarkWeight.Hour1
    if (maxWeight > TickMarkWeight.Hour1 && maxWeight < TickMarkWeight.Day) {
      maxWeight = TickMarkWeight.Hour1;
    }
    return maxWeight;
  }

  fillWeightsForPoints(sortedTimePoints, startIndex) {
    fillWeightsForPoints(sortedTimePoints, startIndex);
  }

  static applyDefaults(options) {
    return merge({ localization: { dateFormat: 'dd MMM \'yy' } }, options ?? {});
  }
}
