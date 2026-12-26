// bxai-Chart. Grundlage: Lightweight Charts™ 5.3.0 © TradingView, Inc. (Apache 2.0, siehe LICENSE und NOTICE), geändert für bxai.one
import { lowerBound, upperBound } from '../helpers/algorithms.js';

function lowerBoundByCoordinate(item, value) {
  return item.x < value;
}

function upperBoundByCoordinate(item, value) {
  return value < item.x;
}

export function lowerBoundByX(items, value, from, to) {
  return lowerBound(items, value, lowerBoundByCoordinate, from, to);
}

export function upperBoundByX(items, value, from, to) {
  return upperBound(items, value, upperBoundByCoordinate, from, to);
}

export function hoveredSeriesHitTestResult(
  distance,
  priority,
  itemType
) {
  return { distance, priority, itemType };
}

export function isWithinHorizontalSweep(x, left, right, radius) {
  return x >= left - radius && x <= right + radius;
}

export function distanceToSegment(
  x,
  y,
  x1,
  y1,
  x2,
  y2
) {
  const deltaX = x2 - x1;
  const deltaY = y2 - y1;

  if (deltaX === 0 && deltaY === 0) {
    return Math.hypot(x - x1, y - y1);
  }

  const projection = ((x - x1) * deltaX + (y - y1) * deltaY) / (deltaX * deltaX + deltaY * deltaY);
  const clampedProjection = Math.max(0, Math.min(1, projection));
  const closestX = x1 + deltaX * clampedProjection;
  const closestY = y1 + deltaY * clampedProjection;

  return Math.hypot(x - closestX, y - closestY);
}

export const rangePair = [0, 0];
