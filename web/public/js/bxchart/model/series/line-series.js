// bxai-Chart. Grundlage: Lightweight Charts™ 5.3.0 © TradingView, Inc. (Apache 2.0, siehe LICENSE und NOTICE), geändert für bxai.one
import { LineStyle, LineType } from '../../renderers/draw-line.js';

import { LastPriceAnimationMode } from '../series-options.js';
import { SeriesLinePaneView } from './line-pane-view.js';

export const lineStyleDefaults = {
  color: '#2196f3',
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

const createPaneView = (series, model) => new SeriesLinePaneView(series, model);

export const createLineSeries = () => {
  const definition = {
    type: 'Line',
    isBuiltIn: true,
    defaultOptions: lineStyleDefaults,
    /**
     * @internal
     */
    createPaneView: createPaneView,
  };
  return definition;
};
export const lineSeries = createLineSeries();
