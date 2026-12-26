// bxai-Chart. Grundlage: Lightweight Charts™ 5.3.0 © TradingView, Inc. (Apache 2.0, siehe LICENSE und NOTICE), geändert für bxai.one
import { PaneRendererCandlesticks } from '../../renderers/candlesticks-renderer.js';

import { BarsPaneViewBase } from './bars-pane-view-base.js';

export class SeriesCandlesticksPaneView extends BarsPaneViewBase {
  _renderer = new PaneRendererCandlesticks();

  _createRawItem(time, bar, colorer) {
    return {
      ...this._createDefaultItem(time, bar, colorer),
      ...colorer.barStyle(time),
    };
  }

  _prepareRendererData() {
    const candlestickStyleProps = this._series.options();

    this._renderer.setData({
      bars: this._items,
      barSpacing: this._model.timeScale().barSpacing(),
      wickVisible: candlestickStyleProps.wickVisible,
      borderVisible: candlestickStyleProps.borderVisible,
      visibleRange: this._itemsVisibleRange,
    });
  }
}
