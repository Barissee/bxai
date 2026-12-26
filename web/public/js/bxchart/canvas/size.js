// bxai-Chart. Grundlage: fancy-canvas 2.1.0 (TradingView, MIT, siehe NOTICE), neu geschrieben für bxai.one
/** Größe { width, height }; negative Maße sind ein Fehler. */
export function size({ width, height }) {
  if (width < 0) {
    throw new Error('Negative width is not allowed for Size');
  }
  if (height < 0) {
    throw new Error('Negative height is not allowed for Size');
  }
  return { width, height };
}

export function equalSizes(first, second) {
  return first.width === second.width && first.height === second.height;
}
