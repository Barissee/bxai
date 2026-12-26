// bxai-Chart. Grundlage: Lightweight Charts™ 5.3.0 © TradingView, Inc. (Apache 2.0, siehe LICENSE und NOTICE), geändert für bxai.one
import { PaneRendererLineBase } from './line-renderer-base.js';

export class PaneRendererLine extends PaneRendererLineBase {
  _strokeStyle(renderingScope, item) {
    return item.lineColor;
  }
}
