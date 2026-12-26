// bxai-Chart. Grundlage: Lightweight Charts™ 5.3.0 © TradingView, Inc. (Apache 2.0, siehe LICENSE und NOTICE), geändert für bxai.one
import { SeriesBarsPaneView } from './bars-pane-view.js';

export const barStyleDefaults = {
  upColor: '#26a69a',
  downColor: '#ef5350',
  openVisible: true,
  thinBars: true,
};
const createPaneView = (series, model) => new SeriesBarsPaneView(series, model);

export const createSeries = () => {
  const definition = {
    type: 'Bar',
    isBuiltIn: true,
    defaultOptions: barStyleDefaults,
    /**
     * @internal
     */
    createPaneView: createPaneView,
  };

  return definition;
};
export const barSeries = createSeries();
