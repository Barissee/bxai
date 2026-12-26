// bxai-Chart. Grundlage: Lightweight Charts™ 5.3.0 © TradingView, Inc. (Apache 2.0, siehe LICENSE und NOTICE), geändert für bxai.one
import { HitTestPriority, isBetterHit } from './internal-hit-test.js';

function hoveredObjectFromCandidate(candidate) {
  return {
    externalId: candidate.externalId,
    hitTestData: candidate.hitTestData,
  };
}

// returns true if item is above reference
function comparePrimitiveZOrder(
  item,
  reference
) {
  return (
    !reference ||
    (item === 'top' && reference !== 'top') ||
    (item === 'normal' && reference === 'bottom')
  );
}

function primitiveHitCandidate(hitResult) {
  return {
    distance: hitResult.distance ?? 0,
    priority: hitResult.hitTestPriority ?? (hitResult.itemType === 'marker' ? HitTestPriority.Point : HitTestPriority.Range),
    itemType: hitResult.itemType ?? 'primitive',
    cursorStyle: hitResult.cursorStyle,
    externalId: hitResult.externalId,
  };
}

function findBestPrimitiveHitTest(
  sources,
  x,
  y
) {
  let bestPrimitiveHit;
  let bestPrimitiveCandidate;
  let bestHitSource;
  for (const source of sources) {
    const primitiveHitResults = source.primitiveHitTest?.(x, y) ?? [];
    for (const hitResult of primitiveHitResults) {
      const candidate = primitiveHitCandidate(hitResult);
      if (
        comparePrimitiveZOrder(hitResult.zOrder, bestPrimitiveHit?.zOrder) ||
        (hitResult.zOrder === bestPrimitiveHit?.zOrder && bestPrimitiveCandidate !== undefined && isBetterHit(candidate, bestPrimitiveCandidate)) ||
        (hitResult.zOrder === bestPrimitiveHit?.zOrder && bestPrimitiveCandidate === undefined)
      ) {
        bestPrimitiveHit = hitResult;
        bestPrimitiveCandidate = candidate;
        bestHitSource = source;
      }
    }
  }
  if (!bestPrimitiveHit || !bestHitSource || !bestPrimitiveCandidate) {
    return null;
  }
  return {
    candidate: bestPrimitiveCandidate,
    hit: bestPrimitiveHit,
    source: bestHitSource,
  };
}

function convertPrimitiveHitResult(
  primitiveHit
) {
  return {
    source: primitiveHit.source,
    object: hoveredObjectFromCandidate(primitiveHit.candidate),
    cursorStyle: primitiveHit.candidate.cursorStyle,
    itemType: primitiveHit.candidate.itemType ?? 'primitive',
  };
}

/**
 * Performs a hit test on a collection of pane views to determine which view and object
 * is located at a given coordinate (x, y) and returns the matching pane view and
 * hit-tested result object, or null if no match is found.
 */
function hitTestPaneView(
  paneViews,
  x,
  y,
  pane
) {
  let bestResult = null;

  for (const paneView of paneViews) {
    // Pane-view hit tests are an internal contract, so we can trust the typed
    // InternalHitTestCandidate directly instead of probing build-mangled fields.
    let candidate = paneView.hitTest?.(x, y, pane) ?? null;

    if (candidate === null) {
      const renderer = paneView.renderer(pane);
      candidate = renderer !== null && renderer.hitTest ? renderer.hitTest(x, y) : null;
    }

    if (candidate !== null) {
      const candidateResult = {
        view: paneView,
        candidate,
      };
      if (bestResult === null || isBetterHit(candidateResult.candidate, bestResult.candidate)) {
        bestResult = candidateResult;
      }
    }
  }

  return bestResult;
}

function isDataSource(source) {
  return source.paneViews !== undefined;
}

export function hitTestPane(
  pane,
  x,
  y
) {
  // Hover arbitration should use the pane's stable source order, not the temporary
  // "hovered series on top" render order, otherwise the current hovered source can
  // become sticky and keep winning equal-distance overlaps.
  const sources = [pane, ...pane.orderedSources()].reverse();
  const bestPrimitiveHit = findBestPrimitiveHitTest(sources, x, y);
  if (bestPrimitiveHit?.hit.zOrder === 'top') {
    // a primitive hit on the 'top' layer will always beat the built-in hit tests
    // (on normal layer) so we can return early here.
    return convertPrimitiveHitResult(bestPrimitiveHit);
  }

  let bestSourceHit = null;
  let bestSourceCandidate = null;

  for (const source of sources) {
    if (bestPrimitiveHit && bestPrimitiveHit.source === source && bestPrimitiveHit.hit.zOrder !== 'bottom' && !bestPrimitiveHit.hit.isBackground) {
      // A foreground primitive sits above its source's built-in views and blocks all lower sources,
      // but hits from higher sources should still keep precedence.
      return bestSourceHit ?? convertPrimitiveHitResult(bestPrimitiveHit);
    }
    if (isDataSource(source)) {
      const sourceResult = hitTestPaneView(source.paneViews(pane), x, y, pane);
      if (sourceResult !== null) {
        const candidateHit = {
          source,
          view: sourceResult.view,
          object: hoveredObjectFromCandidate(sourceResult.candidate),
          cursorStyle: sourceResult.candidate.cursorStyle,
          itemType: sourceResult.candidate.itemType ?? 'primitive',
        };
        if (bestSourceHit === null || isBetterHit(sourceResult.candidate, bestSourceCandidate)) {
          bestSourceHit = candidateHit;
          bestSourceCandidate = sourceResult.candidate;
        }
      }
    }
    if (bestPrimitiveHit && bestPrimitiveHit.source === source && bestPrimitiveHit.hit.zOrder !== 'bottom' && bestPrimitiveHit.hit.isBackground) {
      return bestSourceHit ?? convertPrimitiveHitResult(bestPrimitiveHit);
    }
  }
  if (bestSourceHit !== null) {
    return bestSourceHit;
  }
  if (bestPrimitiveHit?.hit) {
    // return primitive hits for the 'bottom' layer
    return convertPrimitiveHitResult(bestPrimitiveHit);
  }

  return null;
}
