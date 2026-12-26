// bxai-Chart. Grundlage: Lightweight Charts™ 5.3.0 © TradingView, Inc. (Apache 2.0, siehe LICENSE und NOTICE), geändert für bxai.one
import { undefinedIfNull } from '../../helpers/strict-type-checks.js';

import { HitTestPriority } from '../../model/internal-hit-test.js';
import { hitTestSeriesRange } from '../../renderers/range-hit-test.js';

import { SeriesPaneViewBase } from './series-pane-view-base.js';

class CustomSeriesPaneRendererWrapper {
  constructor(
    sourceRenderer,
    priceScale
  ) {
    this._sourceRenderer = sourceRenderer;
    this._priceScale = priceScale;
  }

  draw(
    target,
    isHovered,
    hitTestData
  ) {
    this._sourceRenderer.draw(target, this._priceScale, isHovered, hitTestData);
  }
}

function customHitPriority(type) {
  switch (type) {
    case 'point':
      return HitTestPriority.Point;
    case 'range':
      return HitTestPriority.Range;
    case 'line':
    case 'custom':
    default:
      return HitTestPriority.Line;
  }
}

function normalizeCustomHit(
  result
) {
  return {
    distance: result.distance,
    priority: customHitPriority(result.type),
    itemType: 'custom',
    cursorStyle: result.cursorStyle,
    externalId: result.objectId,
    hitTestData: result.hitTestData,
  };
}

export class SeriesCustomPaneView extends SeriesPaneViewBase {
  constructor(
    series,
    model,
    paneView
  ) {
    super(series, model, false);
    this._paneView = paneView;
    this._sourceRenderer = this._paneView.renderer();
    this._renderer = new CustomSeriesPaneRendererWrapper(
      this._sourceRenderer,
      (price) => this._rendererPriceCoordinate(price)
    );
  }

  get conflationReducer() {
    return this._paneView.conflationReducer;
  }

  priceValueBuilder(plotRow) {
    return this._paneView.priceValueBuilder(plotRow);
  }

  isWhitespace(data) {
    return this._paneView.isWhitespace(data);
  }

  _hitTestImpl(x, y) {
    const customHit = this._sourceRenderer.hitTest?.(x, y, (price) => this._rendererPriceCoordinate(price));
    if (customHit !== null && customHit !== undefined) {
      return normalizeCustomHit(customHit);
    }

    const fallbackHit = hitTestSeriesRange(
      this._items,
      this._itemsVisibleRange,
      x,
      y,
      this._model.timeScale().barSpacing(),
      this._series.options().hitTestTolerance,
      (bar, out) => {
        const originalData = bar.originalData;
        let top = NaN;
        let bottom = NaN;

        if (originalData !== undefined && !this._paneView.isWhitespace(originalData)) {
          for (const price of this._paneView.priceValueBuilder(originalData)) {
            const coordinate = this._rendererPriceCoordinate(price);
            if (coordinate === null) {
              continue;
            }
            top = Number.isNaN(top) ? coordinate : Math.min(top, coordinate);
            bottom = Number.isNaN(bottom) ? coordinate : Math.max(bottom, coordinate);
          }
        }

        out[0] = top;
        out[1] = bottom;
      }
    );

    return fallbackHit === null ? null : {
      ...fallbackHit,
      itemType: 'custom',
    };
  }

  _fillRawPoints() {
    const colorer = this._series.barColorer();
    this._items = this._series
      .conflatedBars()
      .rows()
      .map((row) => {
        return {
          time: row.index,
          x: NaN,
          ...colorer.barStyle(row.index),
          originalData: row.data,
        };
      });
  }

  _convertToCoordinates(
    priceScale,
    timeScale
  ) {
    timeScale.indexesToCoordinates(
      this._items,
      undefinedIfNull(this._itemsVisibleRange)
    );
  }

  _prepareRendererData() {
    this._paneView.update(
      {
        bars: this._items.map(unwrapItemData),
        barSpacing: this._model.timeScale().barSpacing(),
        visibleRange: this._itemsVisibleRange,
        conflationFactor: this._model.timeScale().conflationFactor(),
      },
      this._series.options()
    );
  }

  _rendererPriceCoordinate(price) {
    const firstValue = this._series.firstValue();
    if (firstValue === null) {
      return null;
    }

    return this._series.priceScale().priceToCoordinate(price, firstValue.value);
  }
}

function unwrapItemData(
  item
) {
  return {
    x: item.x,
    time: item.time,
    originalData: item.originalData,
    barColor: item.barColor,
  };
}
