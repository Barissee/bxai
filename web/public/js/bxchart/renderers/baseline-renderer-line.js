// bxai-Chart. Grundlage: Lightweight Charts™ 5.3.0 © TradingView, Inc. (Apache 2.0, siehe LICENSE und NOTICE), geändert für bxai.one
import { GradientStyleCache } from './gradient-style-cache.js';
import { PaneRendererLineBase } from './line-renderer-base.js';

export class PaneRendererBaselineLine extends PaneRendererLineBase {
  _strokeCache = new GradientStyleCache();

  _strokeStyle(renderingScope, item) {
    const data = this._data;

    return this._strokeCache.get(
      renderingScope,
      {
        topColor1: item.topLineColor,
        topColor2: item.topLineColor,
        bottomColor1: item.bottomLineColor,
        bottomColor2: item.bottomLineColor,
        baseLevelCoordinate: data.baseLevelCoordinate,
        topCoordinate: data.topCoordinate ?? 0,
        bottomCoordinate: data.bottomCoordinate ?? renderingScope.bitmapSize.height,
      }
    );
  }
}
