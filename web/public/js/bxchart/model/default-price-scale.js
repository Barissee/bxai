// bxai-Chart. Grundlage: Lightweight Charts™ 5.3.0 © TradingView, Inc. (Apache 2.0, siehe LICENSE und NOTICE), geändert für bxai.one
export const DefaultPriceScaleId = {
  Left: 'left',
  Right: 'right',
};

export function isDefaultPriceScale(priceScaleId) {
  return priceScaleId === DefaultPriceScaleId.Left || priceScaleId === DefaultPriceScaleId.Right;
}
