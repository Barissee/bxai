// bxai-Chart. Grundlage: Lightweight Charts™ 5.3.0 © TradingView, Inc. (Apache 2.0, siehe LICENSE und NOTICE), geändert für bxai.one
import { LineStyle } from '../../renderers/draw-line.js';

export const priceLineOptionsDefaults = {
  color: '#FF0000',
  price: 0,
  lineStyle: LineStyle.Dashed,
  lineWidth: 1,
  hitTestTolerance: 7,
  lineVisible: true,
  axisLabelVisible: true,
  title: '',
  axisLabelColor: '',
  axisLabelTextColor: '',
};
