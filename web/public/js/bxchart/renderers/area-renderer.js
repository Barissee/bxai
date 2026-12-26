// bxai-Chart. Grundlage: Lightweight Charts™ 5.3.0 © TradingView, Inc. (Apache 2.0, siehe LICENSE und NOTICE), geändert für bxai.one
import { PaneRendererAreaBase } from './area-renderer-base.js';
import { GradientStyleCache } from './gradient-style-cache.js';

export class PaneRendererArea extends PaneRendererAreaBase {
  _fillCache = new GradientStyleCache();

  _fillStyle(renderingScope, item) {
    return this._fillCache.get(
      renderingScope,
      {
        topColor1: item.topColor,
        topColor2: '',
        bottomColor1: '',
        bottomColor2: item.bottomColor,
        topCoordinate: this._data?.topCoordinate ?? 0,
        bottomCoordinate: renderingScope.bitmapSize.height,
      }
    );
  }
}
