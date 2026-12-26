// bxai-Chart. Grundlage: Lightweight Charts™ 5.3.0 © TradingView, Inc. (Apache 2.0, siehe LICENSE und NOTICE), geändert für bxai.one
export function isWhitespaceData(data) {
  return data.open === undefined && data.value === undefined;
}

export function isFulfilledData(
  data
) {
  return isFulfilledBarData(data) || isFulfilledLineData(data);
}

export function isFulfilledBarData(
  data
) {
  return data.open !== undefined;
}

export function isFulfilledLineData(
  data
) {
  return data.value !== undefined;
}
