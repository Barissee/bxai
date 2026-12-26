// bxai-Chart. Grundlage: Lightweight Charts™ 5.3.0 © TradingView, Inc. (Apache 2.0, siehe LICENSE und NOTICE), geändert für bxai.one
import { SeriesHistogramPaneView } from './histogram-pane-view.js';

export const histogramStyleDefaults = {
  color: '#26a69a',
  base: 0,
};
const createPaneView = (series, model) => new SeriesHistogramPaneView(series, model);

export const createSeries = () => {
  const definition = {
    type: 'Histogram',
    isBuiltIn: true,
    defaultOptions: histogramStyleDefaults,
    /**
     * @internal
     */
    createPaneView: createPaneView,
  };
  return definition;
};
export const histogramSeries = createSeries();
