// bxai-Chart. Grundlage: Lightweight Charts™ 5.3.0 © TradingView, Inc. (Apache 2.0, siehe LICENSE und NOTICE), geändert für bxai.one
import { PaneRendererAreaBase } from './area-renderer-base.js';
import { GradientStyleCache } from './gradient-style-cache.js';

export class PaneRendererBaselineArea extends PaneRendererAreaBase {
  _fillCache = new GradientStyleCache();

  _fillStyle(renderingScope, item) {
    const data = this._data;

    return this._fillCache.get(
      renderingScope,
      {
        topColor1: item.topFillColor1,
        topColor2: item.topFillColor2,
        bottomColor1: item.bottomFillColor1,
        bottomColor2: item.bottomFillColor2,
        baseLevelCoordinate: data.baseLevelCoordinate,
        topCoordinate: data.topCoordinate ?? 0,
        bottomCoordinate: data.bottomCoordinate ?? renderingScope.bitmapSize.height,
      }
    );
  }
}
