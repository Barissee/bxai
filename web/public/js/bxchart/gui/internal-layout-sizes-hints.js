// bxai-Chart. Grundlage: Lightweight Charts™ 5.3.0 © TradingView, Inc. (Apache 2.0, siehe LICENSE und NOTICE), geändert für bxai.one
import { size } from '../canvas/index.js';

// on Hi-DPI CSS size * Device Pixel Ratio should be integer to avoid smoothing
// For chart widget we decrease the size because we must be inside container.
// For time axis this is not important, since it just affects space for pane widgets
export function suggestChartSize(originalSize) {
  const integerWidth = Math.floor(originalSize.width);
  const integerHeight = Math.floor(originalSize.height);
  const width = integerWidth - (integerWidth % 2);
  const height = integerHeight - (integerHeight % 2);
  return size({ width, height });
}

export function suggestTimeScaleHeight(originalHeight) {
  return originalHeight + (originalHeight % 2);
}

export function suggestPriceScaleWidth(originalWidth) {
  return originalWidth + (originalWidth % 2);
}
