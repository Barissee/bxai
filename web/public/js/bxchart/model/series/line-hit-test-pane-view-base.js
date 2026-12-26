// bxai-Chart. Grundlage: Lightweight Charts™ 5.3.0 © TradingView, Inc. (Apache 2.0, siehe LICENSE und NOTICE), geändert für bxai.one
import { hitTestLineSeries } from '../../renderers/line-hit-test.js';

import { LinePaneViewBase } from './line-pane-view-base.js';

export class LineHitTestPaneViewBase extends LinePaneViewBase {
  _hitTestImpl(x, y) {
    const options = this._series.options();
    return hitTestLineSeries(
      this._items,
      this._itemsVisibleRange,
      x,
      y,
      options.lineType,
      options.lineVisible ? options.lineWidth : 1,
      options.pointMarkersVisible ? (options.pointMarkersRadius || options.lineWidth / 2 + 2) : undefined,
      this._model.timeScale().barSpacing(),
      options.hitTestTolerance
    );
  }
}
