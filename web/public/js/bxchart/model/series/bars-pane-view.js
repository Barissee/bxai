// bxai-Chart. Grundlage: Lightweight Charts™ 5.3.0 © TradingView, Inc. (Apache 2.0, siehe LICENSE und NOTICE), geändert für bxai.one
import { PaneRendererBars } from '../../renderers/bars-renderer.js';

import { BarsPaneViewBase } from './bars-pane-view-base.js';

export class SeriesBarsPaneView extends BarsPaneViewBase {
  _renderer = new PaneRendererBars();

  _createRawItem(time, bar, colorer) {
    return {
      ...this._createDefaultItem(time, bar, colorer),
      ...colorer.barStyle(time),
    };
  }

  _prepareRendererData() {
    const barStyleProps = this._series.options();

    this._renderer.setData({
      bars: this._items,
      barSpacing: this._model.timeScale().barSpacing(),
      openVisible: barStyleProps.openVisible,
      thinBars: barStyleProps.thinBars,
      visibleRange: this._itemsVisibleRange,
    });
  }
}
