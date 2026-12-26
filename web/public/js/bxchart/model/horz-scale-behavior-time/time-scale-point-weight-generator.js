// bxai-Chart. Grundlage: Lightweight Charts™ 5.3.0 © TradingView, Inc. (Apache 2.0, siehe LICENSE und NOTICE), geändert für bxai.one
import { TickMarkWeight } from './types.js';

function hours(count) {
  return count * 60 * 60 * 1000;
}

function minutes(count) {
  return count * 60 * 1000;
}

function seconds(count) {
  return count * 1000;
}

const intradayWeightDivisors = [
  { divisor: seconds(1), weight: TickMarkWeight.Second },
  { divisor: minutes(1), weight: TickMarkWeight.Minute1 },
  { divisor: minutes(5), weight: TickMarkWeight.Minute5 },
  { divisor: minutes(30), weight: TickMarkWeight.Minute30 },
  { divisor: hours(1), weight: TickMarkWeight.Hour1 },
  { divisor: hours(3), weight: TickMarkWeight.Hour3 },
  { divisor: hours(6), weight: TickMarkWeight.Hour6 },
  { divisor: hours(12), weight: TickMarkWeight.Hour12 },
];

function weightByTime(currentDate, prevDate) {
  if (currentDate.getUTCFullYear() !== prevDate.getUTCFullYear()) {
    return TickMarkWeight.Year;
  } else if (currentDate.getUTCMonth() !== prevDate.getUTCMonth()) {
    return TickMarkWeight.Month;
  } else if (currentDate.getUTCDate() !== prevDate.getUTCDate()) {
    return TickMarkWeight.Day;
  }

  for (let i = intradayWeightDivisors.length - 1; i >= 0; --i) {
    if (Math.floor(prevDate.getTime() / intradayWeightDivisors[i].divisor) !== Math.floor(currentDate.getTime() / intradayWeightDivisors[i].divisor)) {
      return intradayWeightDivisors[i].weight;
    }
  }

  return TickMarkWeight.LessThanSecond;
}

function cast(t) {
  return t;
}

export function fillWeightsForPoints(sortedTimePoints, startIndex = 0) {
  if (sortedTimePoints.length === 0) {
    return;
  }

  let prevTime = startIndex === 0 ? null : cast(sortedTimePoints[startIndex - 1].time).timestamp;
  let prevDate = prevTime !== null ? new Date(prevTime * 1000) : null;

  let totalTimeDiff = 0;

  for (let index = startIndex; index < sortedTimePoints.length; ++index) {
    const currentPoint = sortedTimePoints[index];
    const currentDate = new Date(cast(currentPoint.time).timestamp * 1000);

    if (prevDate !== null) {
      currentPoint.timeWeight = weightByTime(currentDate, prevDate);
    }

    totalTimeDiff += cast(currentPoint.time).timestamp - (prevTime || cast(currentPoint.time).timestamp);

    prevTime = cast(currentPoint.time).timestamp;
    prevDate = currentDate;
  }

  if (startIndex === 0 && sortedTimePoints.length > 1) {
    // let's guess a weight for the first point
    // let's say the previous point was average time back in the history
    const averageTimeDiff = Math.ceil(totalTimeDiff / (sortedTimePoints.length - 1));
    const approxPrevDate = new Date((cast(sortedTimePoints[0].time).timestamp - averageTimeDiff) * 1000);
    sortedTimePoints[0].timeWeight = weightByTime(new Date(cast(sortedTimePoints[0].time).timestamp * 1000), approxPrevDate);
  }
}
