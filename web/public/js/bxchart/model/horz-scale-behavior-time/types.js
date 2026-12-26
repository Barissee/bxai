// bxai-Chart. Grundlage: Lightweight Charts™ 5.3.0 © TradingView, Inc. (Apache 2.0, siehe LICENSE und NOTICE), geändert für bxai.one
import { isNumber, isString } from '../../helpers/strict-type-checks.js';

/**
 * Check if a time value is a business day object.
 *
 * @param time - The time to check.
 * @returns `true` if `time` is a {@link BusinessDay} object, false otherwise.
 */
export function isBusinessDay(time) {
  return !isNumber(time) && !isString(time);
}

/**
 * Check if a time value is a UTC timestamp number.
 *
 * @param time - The time to check.
 * @returns `true` if `time` is a {@link UTCTimestamp} number, false otherwise.
 */
export function isUTCTimestamp(time) {
  return isNumber(time);
}

/**
 * Represents the type of a tick mark on the time axis.
 */
export const TickMarkType = {
  /**
   * The start of the year (e.g. it's the first tick mark in a year).
   */
  Year: 0,
  /**
   * The start of the month (e.g. it's the first tick mark in a month).
   */
  Month: 1,
  /**
   * A day of the month.
   */
  DayOfMonth: 2,
  /**
   * A time without seconds.
   */
  Time: 3,
  /**
   * A time with seconds.
   */
  TimeWithSeconds: 4,
};

/**
 * Describes a weight of tick mark, i.e. a part of a time that changed since previous time.
 * Note that you can use any timezone to calculate this value, it is unnecessary to use UTC.
 *
 * @example Between 2020-01-01 and 2020-01-02 there is a day of difference, i.e. for 2020-01-02 weight would be a day.
 * @example Between 2020-01-01 and 2020-02-02 there is a month of difference, i.e. for 2020-02-02 weight would be a month.
 */
export const TickMarkWeight = {
  LessThanSecond: 0,
  Second: 10,
  Minute1: 20,
  Minute5: 21,
  Minute30: 22,
  Hour1: 30,
  Hour3: 31,
  Hour6: 32,
  Hour12: 33,
  Day: 50,
  Month: 60,
  Year: 70,
};
