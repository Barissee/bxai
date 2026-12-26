// bxai-Chart. Grundlage: Lightweight Charts™ 5.3.0 © TradingView, Inc. (Apache 2.0, siehe LICENSE und NOTICE), geändert für bxai.one
import { Pane } from '../model/pane.js';
import { Series } from '../model/series.js';

function hoveredTargetSourceKind(
  source,
  itemType
) {
  if (source instanceof Pane) {
    return 'pane-primitive';
  }

  if (itemType === 'marker' || itemType === 'primitive') {
    return 'series-primitive';
  }

  return 'series';
}

function hoveredTargetObjectKind(
  itemType,
  objectId
) {
  switch (itemType) {
    case 'custom':
      return objectId !== undefined ? 'custom-object' : 'series';
    case 'price-line':
      return 'custom-price-line';
    case 'marker':
      return 'series-marker';
    case 'primitive':
      return 'primitive';
    case 'series-point':
    case 'series-line':
    case 'series-range':
    default:
      return 'series';
  }
}

export function buildHoveredEventInfo(
  hoveredSource,
  paneIndex
) {
  const hoveredSeries = hoveredSource !== null && hoveredSource.source instanceof Series
    ? hoveredSource.source
    : undefined;
  const hoveredObject = hoveredSource?.object?.externalId;
  const normalizedPaneIndex = paneIndex !== undefined && paneIndex !== -1 ? paneIndex : undefined;

  if (hoveredSource === null || hoveredSource.itemType === undefined) {
    return {
      hoveredSeries,
      hoveredObject,
    };
  }

  const hoveredInfo = {
    type: hoveredSource.itemType,
    sourceKind: hoveredTargetSourceKind(hoveredSource.source, hoveredSource.itemType),
    objectKind: hoveredTargetObjectKind(hoveredSource.itemType, hoveredObject),
    series: hoveredSeries,
    objectId: hoveredObject,
    paneIndex: normalizedPaneIndex,
  };

  return {
    hoveredSeries,
    hoveredObject,
    hoveredInfo,
  };
}
