// bxai-Chart. Grundlage: Lightweight Charts™ 5.3.0 © TradingView, Inc. (Apache 2.0, siehe LICENSE und NOTICE), geändert für bxai.one
import { PriceScaleMode } from '../../model/price-scale.js';

export const priceScaleOptionsDefaults = {
  autoScale: true,
  mode: PriceScaleMode.Normal,
  invertScale: false,
  alignLabels: true,
  borderVisible: true,
  borderColor: '#2B2B43',
  entireTextOnly: false,
  visible: false,
  ticksVisible: false,
  scaleMargins: {
    bottom: 0.1,
    top: 0.2,
  },
  minimumWidth: 0,
  ensureEdgeTickMarksVisible: false,
  tickMarkDensity: 2.5,
};
