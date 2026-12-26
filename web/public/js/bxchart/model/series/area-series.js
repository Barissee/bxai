// bxai-Chart. Grundlage: Lightweight Charts™ 5.3.0 © TradingView, Inc. (Apache 2.0, siehe LICENSE und NOTICE), geändert für bxai.one
import { LineStyle, LineType } from '../../renderers/draw-line.js';

import { LastPriceAnimationMode } from '../series-options.js';
import { SeriesAreaPaneView } from './area-pane-view.js';

export const areaStyleDefaults = {
  topColor: 'rgba( 46, 220, 135, 0.4)',
  bottomColor: 'rgba( 40, 221, 100, 0)',
  invertFilledArea: false,
  relativeGradient: false,
  lineColor: '#33D778',
  lineStyle: LineStyle.Solid,
  lineWidth: 3,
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
const createPaneView = (series, model) => new SeriesAreaPaneView(series, model);
export const createSeries = () => {
  const definition = {
    type: 'Area',
    isBuiltIn: true,
    defaultOptions: areaStyleDefaults,
    /**
     * @internal
     */
    createPaneView: createPaneView,
  };
  return definition;
};
export const areaSeries = createSeries();
