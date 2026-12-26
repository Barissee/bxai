// bxai-Chart. Grundlage: Lightweight Charts™ 5.3.0 © TradingView, Inc. (Apache 2.0, siehe LICENSE und NOTICE), geändert für bxai.one
export function fillUpDownCandlesticksColors(options) {
  if (options.borderColor !== undefined) {
    options.borderUpColor = options.borderColor;
    options.borderDownColor = options.borderColor;
  }
  if (options.wickColor !== undefined) {
    options.wickUpColor = options.wickColor;
    options.wickDownColor = options.wickColor;
  }
}

/**
 * Represents the type of the last price animation for series such as area or line.
 */
export const LastPriceAnimationMode = {
  /**
   * Animation is always disabled
   */
  Disabled: 0,
  /**
   * Animation is always enabled.
   */
  Continuous: 1,
  /**
   * Animation is active after new data.
   */
  OnDataUpdate: 2,
};

export function precisionByMinMove(minMove) {
  if (minMove >= 1) {
    return 0;
  }
  let i = 0;
  for (; i < 8; i++) {
    const intPart = Math.round(minMove);
    const fractPart = Math.abs(intPart - minMove);
    if (fractPart < 1e-8) {
      return i;
    }
    minMove = minMove * 10;
  }
  return i;
}

export const PriceAxisLastValueMode = {
  LastPriceAndPercentageValue: 0,
  LastValueAccordingToScale: 1,
};

/**
 * Represents the source of data to be used for the horizontal price line.
 */
export const PriceLineSource = {
  /**
   * Use the last bar data.
   */
  LastBar: 0,
  /**
   * Use the last visible data of the chart viewport.
   */
  LastVisible: 1,
};
