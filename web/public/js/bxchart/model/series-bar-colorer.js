// bxai-Chart. Grundlage: Lightweight Charts™ 5.3.0 © TradingView, Inc. (Apache 2.0, siehe LICENSE und NOTICE), geändert für bxai.one
import { ensure, ensureNotNull } from '../helpers/assertions.js';

import { PlotRowValueIndex } from './plot-data.js';

const barStyleFnMap = {
  Bar: (findBar, barStyle, barIndex, precomputedBars) => {
    const upColor = barStyle.upColor;
    const downColor = barStyle.downColor;

    const currentBar = ensureNotNull(findBar(barIndex, precomputedBars));
    const isUp = ensure(currentBar.value[PlotRowValueIndex.Open]) <= ensure(currentBar.value[PlotRowValueIndex.Close]);

    return {
      barColor: currentBar.color ?? (isUp ? upColor : downColor),
    };
  },
  Candlestick: (findBar, candlestickStyle, barIndex, precomputedBars) => {
    const upColor = candlestickStyle.upColor;
    const downColor = candlestickStyle.downColor;
    const borderUpColor = candlestickStyle.borderUpColor;
    const borderDownColor = candlestickStyle.borderDownColor;

    const wickUpColor = candlestickStyle.wickUpColor;
    const wickDownColor = candlestickStyle.wickDownColor;

    const currentBar = ensureNotNull(findBar(barIndex, precomputedBars));
    const isUp = ensure(currentBar.value[PlotRowValueIndex.Open]) <= ensure(currentBar.value[PlotRowValueIndex.Close]);

    return {
      barColor: currentBar.color ?? (isUp ? upColor : downColor),
      barBorderColor: currentBar.borderColor ?? (isUp ? borderUpColor : borderDownColor),
      barWickColor: currentBar.wickColor ?? (isUp ? wickUpColor : wickDownColor),
    };
  },
  Custom: (findBar, customStyle, barIndex, precomputedBars) => {
    const currentBar = ensureNotNull(findBar(barIndex, precomputedBars));

    return {
      barColor: currentBar.color ?? customStyle.color,
    };
  },
  Area: (findBar, areaStyle, barIndex, precomputedBars) => {
    const currentBar = ensureNotNull(findBar(barIndex, precomputedBars));
    return {
      barColor: currentBar.lineColor ?? areaStyle.lineColor,
      lineColor: currentBar.lineColor ?? areaStyle.lineColor,
      topColor: currentBar.topColor ?? areaStyle.topColor,
      bottomColor: currentBar.bottomColor ?? areaStyle.bottomColor,
    };
  },
  Baseline: (findBar, baselineStyle, barIndex, precomputedBars) => {
    const currentBar = ensureNotNull(findBar(barIndex, precomputedBars));
    const isAboveBaseline = currentBar.value[PlotRowValueIndex.Close] >= baselineStyle.baseValue.price;

    return {
      barColor: isAboveBaseline ? baselineStyle.topLineColor : baselineStyle.bottomLineColor,
      topLineColor: currentBar.topLineColor ?? baselineStyle.topLineColor,
      bottomLineColor: currentBar.bottomLineColor ?? baselineStyle.bottomLineColor,
      topFillColor1: currentBar.topFillColor1 ?? baselineStyle.topFillColor1,
      topFillColor2: currentBar.topFillColor2 ?? baselineStyle.topFillColor2,
      bottomFillColor1: currentBar.bottomFillColor1 ?? baselineStyle.bottomFillColor1,
      bottomFillColor2: currentBar.bottomFillColor2 ?? baselineStyle.bottomFillColor2,
    };
  },
  Line: (findBar, lineStyle, barIndex, precomputedBars) => {
    const currentBar = ensureNotNull(findBar(barIndex, precomputedBars));

    return {
      barColor: currentBar.color ?? lineStyle.color,
      lineColor: currentBar.color ?? lineStyle.color,
    };
  },
  Histogram: (findBar, histogramStyle, barIndex, precomputedBars) => {
    const currentBar = ensureNotNull(findBar(barIndex, precomputedBars));
    return {
      barColor: currentBar.color ?? histogramStyle.color,
    };
  },
};

export class SeriesBarColorer {
  constructor(series) {
    this._series = series;
    this._styleGetter = barStyleFnMap[series.seriesType()];
  }

  barStyle(barIndex, precomputedBars) {
    // precomputedBars: {value: [Array BarValues], previousValue: [Array BarValues] | undefined}
    // Used to avoid binary search if bars are already known
    return this._styleGetter(this._findBar, this._series.options(), barIndex, precomputedBars);
  }

  _findBar = (barIndex, precomputedBars) => {
    if (precomputedBars !== undefined) {
      return precomputedBars.value;
    }

    return this._series.bars().valueAt(barIndex);
  };
}
