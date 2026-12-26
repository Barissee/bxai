// bxai-Chart. Grundlage: Lightweight Charts™ 5.3.0 © TradingView, Inc. (Apache 2.0, siehe LICENSE und NOTICE), geändert für bxai.one
import { PaneRendererArea } from '../../renderers/area-renderer.js';
import { PaneRendererLine } from '../../renderers/line-renderer.js';

import { FillSeriesCompositeRenderer, FillSeriesLinePaneView } from './fill-series-hovered-pane-view.js';
import { LineHitTestPaneViewBase } from './line-hit-test-pane-view-base.js';

export class SeriesAreaPaneView extends LineHitTestPaneViewBase {
  _areaRenderer = new PaneRendererArea();
  _lineRenderer = new PaneRendererLine();
  _linePaneView = new FillSeriesLinePaneView(
    this._lineRenderer,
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
      this._areaRenderer,
      this._lineRenderer,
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
    const options = this._series.options();
    if (this._itemsVisibleRange === null || this._items.length === 0) {
      return;
    }
    let topCoordinate;

    if (options.relativeGradient) {
      topCoordinate = this._items[this._itemsVisibleRange.from].y;

      for (let i = this._itemsVisibleRange.from; i < this._itemsVisibleRange.to; i++) {
        const item = this._items[i];
        if (item.y < topCoordinate) {
          topCoordinate = item.y;
        }
      }
    }
    this._areaRenderer.setData({
      lineType: options.lineType,
      items: this._items,
      lineStyle: options.lineStyle,
      lineWidth: options.lineWidth,
      baseLevelCoordinate: null,
      topCoordinate,
      invertFilledArea: options.invertFilledArea,
      visibleRange: this._itemsVisibleRange,
      barWidth: this._model.timeScale().barSpacing(),
    });

    this._lineRenderer.setData({
      lineType: options.lineVisible ? options.lineType : undefined,
      items: this._items,
      lineStyle: options.lineStyle,
      lineWidth: options.lineWidth,
      visibleRange: this._itemsVisibleRange,
      barWidth: this._model.timeScale().barSpacing(),
      pointMarkersRadius: options.pointMarkersVisible ? (options.pointMarkersRadius || options.lineWidth / 2 + 2) : undefined,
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
