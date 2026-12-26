// bxai-Chart. Grundlage: Lightweight Charts™ 5.3.0 © TradingView, Inc. (Apache 2.0, siehe LICENSE und NOTICE), geändert für bxai.one
import { LineStyle, LineType } from '../../renderers/draw-line.js';

import { LastPriceAnimationMode } from '../series-options.js';
import { SeriesBaselinePaneView } from './baseline-pane-view.js';

export const baselineStyleDefaults = {
  baseValue: {
    type: 'price',
    price: 0,
  },
  relativeGradient: false,
  topFillColor1: 'rgba(38, 166, 154, 0.28)',
  topFillColor2: 'rgba(38, 166, 154, 0.05)',
  topLineColor: 'rgba(38, 166, 154, 1)',

  bottomFillColor1: 'rgba(239, 83, 80, 0.05)',
  bottomFillColor2: 'rgba(239, 83, 80, 0.28)',
  bottomLineColor: 'rgba(239, 83, 80, 1)',

  lineWidth: 3,
  lineStyle: LineStyle.Solid,
  lineType: LineType.Simple,
  lineVisible: true,

  crosshairMarkerVisible: true,
  crosshairMarkerRadius: 4,
  crosshairMarkerBorderColor: '',
  crosshairMarkerBorderWidth: 2,
  crosshairMarkerBackgroundColor: '',

  lastPriceAnimation: LastPriceAnimationMode.Disabled,
  pointMarkersVisible: false,
};
const createPaneView = (series, model) => new SeriesBaselinePaneView(series, model);

export const createSeries = () => {
  const definition = {
    type: 'Baseline',
    isBuiltIn: true,
    defaultOptions: baselineStyleDefaults,
    /**
     * @internal
     */
    createPaneView: createPaneView,
  };
  return definition;
};
export const baselineSeries = createSeries();
