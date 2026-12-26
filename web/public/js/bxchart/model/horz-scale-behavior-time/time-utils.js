// bxai-Chart. Grundlage: Lightweight Charts™ 5.3.0 © TradingView, Inc. (Apache 2.0, siehe LICENSE und NOTICE), geändert für bxai.one
import { isString } from '../../helpers/strict-type-checks.js';

import { isBusinessDay, isUTCTimestamp } from './types.js';

export function businessDayConverter(time) {
  let businessDay = time;
  if (isString(time)) {
    businessDay = stringToBusinessDay(time);
  }
  if (!isBusinessDay(businessDay)) {
    throw new Error('time must be of type BusinessDay');
  }

  const date = new Date(Date.UTC(businessDay.year, businessDay.month - 1, businessDay.day, 0, 0, 0, 0));

  return {
    timestamp: Math.round(date.getTime() / 1000),
    businessDay,
  };
}

export function timestampConverter(time) {
  if (!isUTCTimestamp(time)) {
    throw new Error('time must be of type isUTCTimestamp');
  }
  return {
    timestamp: time,
  };
}

export function selectTimeConverter(data) {
  if (data.length === 0) {
    return null;
  }
  if (isBusinessDay(data[0].time) || isString(data[0].time)) {
    return businessDayConverter;
  }
  return timestampConverter;
}

const validDateRegex = /^\d\d\d\d-\d\d-\d\d$/;

export function convertTime(time) {
  if (isUTCTimestamp(time)) {
    return timestampConverter(time);
  }

  if (!isBusinessDay(time)) {
    return businessDayConverter(stringToBusinessDay(time));
  }

  return businessDayConverter(time);
}

export function stringToBusinessDay(value) {
  // the Date constructor parses only yyyy-mm-dd strings as UTC; other formats it accepts
  // (e.g. 2019-1-1, 2019/01/01) are parsed as local time, which shifts the date for timezones ahead of UTC
  // see https://bugs.chromium.org/p/chromium/issues/detail?id=968939
  if (!validDateRegex.test(value)) {
    throw new Error(`Invalid date string=${value}, expected format=yyyy-mm-dd`);
  }

  const d = new Date(value);
  if (isNaN(d.getTime())) {
    throw new Error(`Invalid date string=${value}, expected format=yyyy-mm-dd`);
  }

  return {
    day: d.getUTCDate(),
    month: d.getUTCMonth() + 1,
    year: d.getUTCFullYear(),
  };
}

export function convertStringToBusinessDay(value) {
  if (isString(value.time)) {
    value.time = stringToBusinessDay(value.time);
  }
}

export function convertStringsToBusinessDays(data) {
  return data.forEach(convertStringToBusinessDay);
}
