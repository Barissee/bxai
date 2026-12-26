// bxai-Chart. Grundlage: Lightweight Charts™ 5.3.0 © TradingView, Inc. (Apache 2.0, siehe LICENSE und NOTICE), geändert für bxai.one
/**
 * Represents the possible line types.
 */
export const LineType = {
  /**
   * A line.
   */
  Simple: 0,
  /**
   * A stepped line.
   */
  WithSteps: 1,
  /**
   * A curved line.
   */
  Curved: 2,
};

/**
 * Represents the possible line styles.
 */
export const LineStyle = {
  /**
   * A solid line.
   */
  Solid: 0,
  /**
   * A dotted line.
   */
  Dotted: 1,
  /**
   * A dashed line.
   */
  Dashed: 2,
  /**
   * A dashed line with bigger dashes.
   */
  LargeDashed: 3,
  /**
   * A dotted line with more space between dots.
   */
  SparseDotted: 4,
};

export function getDashPattern(style, lineWidth) {
  switch (style) {
    case LineStyle.Solid: return [];
    case LineStyle.Dotted: return [lineWidth, lineWidth];
    case LineStyle.Dashed: return [2 * lineWidth, 2 * lineWidth];
    case LineStyle.LargeDashed: return [6 * lineWidth, 6 * lineWidth];
    case LineStyle.SparseDotted: return [lineWidth, 4 * lineWidth];
    default: return [];
  }
}

export function getDashPatternLength(dashPattern) {
  return dashPattern.reduce((sum, val) => sum + val, 0);
}

export function setLineStyle(ctx, style) {
  const dashPattern = getDashPattern(style, ctx.lineWidth);
  ctx.setLineDash(dashPattern);
  return dashPattern;
}

export function drawHorizontalLine(ctx, y, left, right) {
  ctx.beginPath();
  const correction = (ctx.lineWidth % 2) ? 0.5 : 0;
  ctx.moveTo(left, y + correction);
  ctx.lineTo(right, y + correction);
  ctx.stroke();
}

export function drawVerticalLine(ctx, x, top, bottom) {
  ctx.beginPath();
  const correction = (ctx.lineWidth % 2) ? 0.5 : 0;
  ctx.moveTo(x + correction, top);
  ctx.lineTo(x + correction, bottom);
  ctx.stroke();
}

export function strokeInPixel(ctx, drawFunction) {
  ctx.save();
  if (ctx.lineWidth % 2) {
    ctx.translate(0.5, 0.5);
  }
  drawFunction();
  ctx.restore();
}
