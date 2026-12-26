// bxai-Chart. Grundlage: Lightweight Charts™ 5.3.0 © TradingView, Inc. (Apache 2.0, siehe LICENSE und NOTICE), geändert für bxai.one
import { PaneRendererBaselineArea } from '../../renderers/baseline-renderer-area.js';
import { PaneRendererBaselineLine } from '../../renderers/baseline-renderer-line.js';

import { FillSeriesCompositeRenderer, FillSeriesLinePaneView } from './fill-series-hovered-pane-view.js';
import { LineHitTestPaneViewBase } from './line-hit-test-pane-view-base.js';

export class SeriesBaselinePaneView extends LineHitTestPaneViewBase {
  _baselineAreaRenderer = new PaneRendererBaselineArea();
  _baselineLineRenderer = new PaneRendererBaselineLine();
  _linePaneView = new FillSeriesLinePaneView(
    this._baselineLineRenderer,
    () => this._shouldDrawLine()
  );
  _normalPaneViews = [this];
  _topPaneViews = [this._linePaneView];
  _hoveredSourcePaneViews = {
    normalPaneViews: this._normalPaneViews,
    topPaneViews: this._topPaneViews,
  };

  constructor(series, model) {
    super(series, model);
    this._renderer = new FillSeriesCompositeRenderer(
      this._baselineAreaRenderer,
      this._baselineLineRenderer,
      () => this._shouldDrawLine(),
      () => this._model.options().hoveredSeriesOnTop
    );
  }

  paneViewsForHoveredSourceOnTop() {
    return this._hoveredSourcePaneViews;
  }

  _createRawItem(time, price, colorer) {
    return {
      ...this._createRawItemBase(time, price),
      ...colorer.barStyle(time),
    };
  }

  _prepareRendererData() {
    const firstValue = this._series.firstValue();
    if (firstValue === null) {
      return;
    }

    const options = this._series.options();
    const baseLevelCoordinate = this._series.priceScale().priceToCoordinate(options.baseValue.price, firstValue.value);
    const barWidth = this._model.timeScale().barSpacing();

    if (this._itemsVisibleRange === null || this._items.length === 0) {
      return;
    }
    let topCoordinate;
    let bottomCoordinate;

    if (options.relativeGradient) {
      topCoordinate = this._items[this._itemsVisibleRange.from].y;
      bottomCoordinate = this._items[this._itemsVisibleRange.from].y;

      for (let i = this._itemsVisibleRange.from; i < this._itemsVisibleRange.to; i++) {
        const item = this._items[i];
        if (item.y < topCoordinate) {
          topCoordinate = item.y;
        }
        if (item.y > bottomCoordinate) {
          bottomCoordinate = item.y;
        }
      }
    }

    this._baselineAreaRenderer.setData({
      items: this._items,
      lineWidth: options.lineWidth,
      lineStyle: options.lineStyle,
      lineType: options.lineType,
      baseLevelCoordinate,
      topCoordinate,
      bottomCoordinate,
      invertFilledArea: false,
      visibleRange: this._itemsVisibleRange,
      barWidth,
    });

    this._baselineLineRenderer.setData({
      items: this._items,
      lineWidth: options.lineWidth,
      lineStyle: options.lineStyle,
      lineType: options.lineVisible ? options.lineType : undefined,
      pointMarkersRadius: options.pointMarkersVisible ? (options.pointMarkersRadius || options.lineWidth / 2 + 2) : undefined,
      baseLevelCoordinate,
      topCoordinate,
      bottomCoordinate,
      visibleRange: this._itemsVisibleRange,
      barWidth,
    });
  }

  _shouldDrawLine() {
    return this._series.visible() &&
      this._itemsVisibleRange !== null &&
      this._hasVisibleLineLikeContent();
  }

  _hasVisibleLineLikeContent() {
    const options = this._series.options();
    return options.lineVisible || options.pointMarkersVisible;
  }
}
