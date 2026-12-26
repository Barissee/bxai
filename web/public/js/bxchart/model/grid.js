// bxai-Chart. Grundlage: Lightweight Charts™ 5.3.0 © TradingView, Inc. (Apache 2.0, siehe LICENSE und NOTICE), geändert für bxai.one
import { GridPaneView } from '../views/pane/grid-pane-view.js';

export class Grid {
  constructor(pane) {
    this._paneView = new GridPaneView(pane);
  }

  paneView() {
    return this._paneView;
  }
}
