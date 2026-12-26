// bxai-Chart. Grundlage: Lightweight Charts™ 5.3.0 © TradingView, Inc. (Apache 2.0, siehe LICENSE und NOTICE), geändert für bxai.one
import { ensure } from '../../helpers/assertions.js';

import { SeriesCustomPaneView } from './custom-pane-view.js';

export const customStyleDefaults = {
  color: '#2196f3',
};
const createPaneView = (series, model, customPaneView) => {
  const paneView = ensure(customPaneView);
  return new SeriesCustomPaneView(series, model, paneView);
};

export const createCustomSeriesDefinition = (paneView) => {
  const definition = {
    type: 'Custom',
    isBuiltIn: false,
    defaultOptions: { ...customStyleDefaults, ...paneView.defaultOptions() },
    /**
     * @internal
     */
    createPaneView: createPaneView,
    customPaneView: paneView,
  };
  return definition;
};
