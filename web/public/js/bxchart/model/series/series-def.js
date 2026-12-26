// bxai-Chart. Grundlage: Lightweight Charts™ 5.3.0 © TradingView, Inc. (Apache 2.0, siehe LICENSE und NOTICE), geändert für bxai.one
export const isSeriesDefinition = (value) => {
  return value.createPaneView !== undefined;
};
