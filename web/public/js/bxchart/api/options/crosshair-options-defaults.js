// bxai-Chart. Grundlage: Lightweight Charts™ 5.3.0 © TradingView, Inc. (Apache 2.0, siehe LICENSE und NOTICE), geändert für bxai.one
import { CrosshairMode } from '../../model/crosshair.js'; import { LineStyle } from '../../renderers/draw-line.js';

export const crosshairOptionsDefaults = {
  vertLine: {
    color: '#9598A1',
    width: 1,
    style: LineStyle.LargeDashed,
    visible: true,
    labelVisible: true,
    labelBackgroundColor: '#131722',
  },
  horzLine: {
    color: '#9598A1',
    width: 1,
    style: LineStyle.LargeDashed,
    visible: true,
    labelVisible: true,
    labelBackgroundColor: '#131722',
  },
  mode: CrosshairMode.Magnet,
  doNotSnapToHiddenSeriesIndices: false,
};
