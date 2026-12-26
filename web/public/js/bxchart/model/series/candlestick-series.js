// bxai-Chart. Grundlage: Lightweight Charts™ 5.3.0 © TradingView, Inc. (Apache 2.0, siehe LICENSE und NOTICE), geändert für bxai.one
import { SeriesCandlesticksPaneView } from './candlesticks-pane-view.js';

export const candlestickStyleDefaults = {
  upColor: '#26a69a',
  downColor: '#ef5350',
  wickVisible: true,
  borderVisible: true,
  borderColor: '#378658',
  borderUpColor: '#26a69a',
  borderDownColor: '#ef5350',
  wickColor: '#737375',
  wickUpColor: '#26a69a',
  wickDownColor: '#ef5350',
};

const createPaneView = (series, model) => new SeriesCandlesticksPaneView(series, model);

export const createSeries = () => {
  const definition = {
    type: 'Candlestick',
    isBuiltIn: true,
    defaultOptions: candlestickStyleDefaults,
    /**
     * @internal
     */
    createPaneView: createPaneView,
  };
  return definition;
};
export const candlestickSeries = createSeries();
