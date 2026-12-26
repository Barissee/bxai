// bxai-Chart. Grundlage: Lightweight Charts™ 5.3.0 © TradingView, Inc. (Apache 2.0, siehe LICENSE und NOTICE), geändert für bxai.one
import { GridRenderer } from '../../renderers/grid-renderer.js';

export class GridPaneView {
  _renderer = new GridRenderer();
  _invalidated = true;

  constructor(pane) {
    this._pane = pane;
  }

  update() {
    this._invalidated = true;
  }

  renderer() {
    if (this._invalidated) {
      const gridOptions = this._pane.model().options().grid;

      const data = {
        horzLinesVisible: gridOptions.horzLines.visible,
        vertLinesVisible: gridOptions.vertLines.visible,
        horzLinesColor: gridOptions.horzLines.color,
        vertLinesColor: gridOptions.vertLines.color,
        horzLineStyle: gridOptions.horzLines.style,
        vertLineStyle: gridOptions.vertLines.style,
        priceMarks: this._pane.defaultPriceScale().marks(),
        // need this conversiom because TimeMark is a part of external interface
        // and fields inside TimeMark are not minified
        timeMarks: (this._pane.model().timeScale().marks() || []).map((tm) => {
          return { coord: tm.coord };
        }),
      };

      this._renderer.setData(data);
      this._invalidated = false;
    }

    return this._renderer;
  }
}
