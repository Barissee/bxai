// bxai-Chart. Grundlage: Lightweight Charts™ 5.3.0 © TradingView, Inc. (Apache 2.0, siehe LICENSE und NOTICE), geändert für bxai.one
import { HitTestPriority } from '../model/internal-hit-test.js';

import { LineType } from './draw-line.js';
import { distanceToSegment, hoveredSeriesHitTestResult, isWithinHorizontalSweep, lowerBoundByX, upperBoundByX } from './hit-test-common.js';
import { getControlPoints } from './walk-line.js';

const BEZIER_APPROXIMATION_STEPS = 12;

function cubicBezierPoint(
  p0,
  p1,
  p2,
  p3,
  t
) {
  const u = 1 - t;
  return u * u * u * p0
    + 3 * u * u * t * p1
    + 3 * u * t * t * p2
    + t * t * t * p3;
}

function distanceToBezierCurve(x, y, points) {
  let minDistance = Number.POSITIVE_INFINITY;
  let previousPoint = points[0];

  for (let step = 1; step <= BEZIER_APPROXIMATION_STEPS; step++) {
    const t = step / BEZIER_APPROXIMATION_STEPS;
    const currentPoint = {
      x: cubicBezierPoint(points[0].x, points[1].x, points[2].x, points[3].x, t),
      y: cubicBezierPoint(points[0].y, points[1].y, points[2].y, points[3].y, t),
    };

    minDistance = Math.min(
      minDistance,
      distanceToSegment(x, y, previousPoint.x, previousPoint.y, currentPoint.x, currentPoint.y)
    );
    previousPoint = currentPoint;
  }

  return minDistance;
}

function hitTestLineSegment(
  x,
  y,
  firstItem,
  secondItem,
  lineType,
  items,
  toItemIndex,
  radius
) {
  switch (lineType) {
    case LineType.WithSteps:
      {
        const horizontalDistance = distanceToSegment(x, y, firstItem.x, firstItem.y, secondItem.x, firstItem.y);
        const verticalDistance = distanceToSegment(x, y, secondItem.x, firstItem.y, secondItem.x, secondItem.y);
        const minDistance = Math.min(horizontalDistance, verticalDistance);
        return minDistance <= radius ? minDistance : null;
      }
    case LineType.Curved: {
      const [firstControlPoint, secondControlPoint] = getControlPoints(items, toItemIndex);
      const distance = distanceToBezierCurve(x, y, [firstItem, firstControlPoint, secondControlPoint, secondItem]);
      return distance <= radius ? distance : null;
    }
    case LineType.Simple:
    default:
      {
        const distance = distanceToSegment(x, y, firstItem.x, firstItem.y, secondItem.x, secondItem.y);
        return distance <= radius ? distance : null;
      }
  }
}

export function hitTestLineSeries(
  items,
  visibleRange,
  x,
  y,
  lineType,
  lineWidth,
  pointMarkersRadius,
  barSpacing = 0,
  hitTestTolerance = 0
) {
  if (visibleRange === null || visibleRange.from >= visibleRange.to || items.length === 0) {
    return null;
  }

  const radius = Math.max(lineWidth / 2, pointMarkersRadius ?? 0) + hitTestTolerance;
  let pointMinDistance = Number.POSITIVE_INFINITY;

  if (pointMarkersRadius !== undefined) {
    const pointRadius = pointMarkersRadius + hitTestTolerance;
    const pointCandidateFrom = lowerBoundByX(items, x - pointRadius, visibleRange.from, visibleRange.to);
    const pointCandidateTo = upperBoundByX(items, x + pointRadius, pointCandidateFrom, visibleRange.to);

    for (let itemIndex = pointCandidateFrom; itemIndex < pointCandidateTo; itemIndex++) {
      const item = items[itemIndex];
      if (!isWithinHorizontalSweep(x, item.x, item.x, pointMarkersRadius + hitTestTolerance)) {
        continue;
      }
      const distance = Math.hypot(x - item.x, y - item.y);
      if (distance <= pointMarkersRadius + hitTestTolerance) {
        pointMinDistance = Math.min(pointMinDistance, distance);
      }
    }
  }

  if (visibleRange.to - visibleRange.from < 2) {
    const item = items[visibleRange.from];
    const singlePointHalfWidth = Math.max(barSpacing / 2, radius);
    const distance = distanceToSegment(x, y, item.x - singlePointHalfWidth, item.y, item.x + singlePointHalfWidth, item.y);
    if (distance <= radius) {
      pointMinDistance = Math.min(pointMinDistance, distance);
    }
    return Number.isFinite(pointMinDistance) ? hoveredSeriesHitTestResult(pointMinDistance, HitTestPriority.Point, 'series-point') : null;
  }

  let lineMinDistance = Number.POSITIVE_INFINITY;
  const lineCandidateFrom = lowerBoundByX(items, x - radius, visibleRange.from, visibleRange.to);
  const lineCandidateTo = upperBoundByX(items, x + radius, lineCandidateFrom, visibleRange.to);
  const segmentFrom = Math.max(visibleRange.from + 1, lineCandidateFrom);
  const segmentTo = Math.min(visibleRange.to, lineCandidateTo + 1);

  for (let itemIndex = segmentFrom; itemIndex < segmentTo; itemIndex++) {
    const previousItem = items[itemIndex - 1];
    const currentItem = items[itemIndex];
    // Items are sorted by x, and every line type (including curved - its control points always
    // lie within the segment) stays within its segment horizontally, so the item xs bound the segment.
    if (!isWithinHorizontalSweep(x, previousItem.x, currentItem.x, radius)) {
      continue;
    }
    const distance = hitTestLineSegment(x, y, previousItem, currentItem, lineType, items, itemIndex, radius);
    if (distance !== null) {
      lineMinDistance = Math.min(lineMinDistance, distance);
    }
  }

  if (Number.isFinite(pointMinDistance)) {
    return hoveredSeriesHitTestResult(pointMinDistance, HitTestPriority.Point, 'series-point');
  }

  return Number.isFinite(lineMinDistance) ? hoveredSeriesHitTestResult(lineMinDistance, HitTestPriority.Line, 'series-line') : null;
}
