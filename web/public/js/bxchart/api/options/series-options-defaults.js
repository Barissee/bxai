// bxai-Chart. Grundlage: Lightweight Charts™ 5.3.0 © TradingView, Inc. (Apache 2.0, siehe LICENSE und NOTICE), geändert für bxai.one
import { PriceLineSource } from '../../model/series-options.js';
import { LineStyle } from '../../renderers/draw-line.js';

export const customStyleDefaults = {
  color: '#2196f3',
};

export const seriesOptionsDefaults = {
  title: '',
  visible: true,
  hitTestTolerance: 3,
  lastValueVisible: true,
  priceLineVisible: true,
  priceLineSource: PriceLineSource.LastBar,
  priceLineWidth: 1,
  priceLineColor: '',
  priceLineStyle: LineStyle.Dashed,
  baseLineVisible: true,
  baseLineWidth: 1,
  baseLineColor: '#B2B5BE',
  baseLineStyle: LineStyle.Solid,
  priceFormat: {
    type: 'price',
    precision: 2,
    minMove: 0.01,
  },
};
