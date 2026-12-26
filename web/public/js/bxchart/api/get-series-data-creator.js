// bxai-Chart. Grundlage: Lightweight Charts™ 5.3.0 © TradingView, Inc. (Apache 2.0, siehe LICENSE und NOTICE), geändert für bxai.one
import { PlotRowValueIndex } from '../model/plot-data.js';

function singleValueData(plotRow) {
  const data = {
    value: plotRow.value[PlotRowValueIndex.Close],
    time: plotRow.originalTime,
  };
  if (plotRow.customValues !== undefined) {
    data.customValues = plotRow.customValues;
  }
  return data;
}

function lineData(plotRow) {
  const result = singleValueData(plotRow);

  if (plotRow.color !== undefined) {
    result.color = plotRow.color;
  }

  return result;
}

function areaData(plotRow) {
  const result = singleValueData(plotRow);

  if (plotRow.lineColor !== undefined) {
    result.lineColor = plotRow.lineColor;
  }

  if (plotRow.topColor !== undefined) {
    result.topColor = plotRow.topColor;
  }

  if (plotRow.bottomColor !== undefined) {
    result.bottomColor = plotRow.bottomColor;
  }

  return result;
}

function baselineData(plotRow) {
  const result = singleValueData(plotRow);

  if (plotRow.topLineColor !== undefined) {
    result.topLineColor = plotRow.topLineColor;
  }

  if (plotRow.bottomLineColor !== undefined) {
    result.bottomLineColor = plotRow.bottomLineColor;
  }

  if (plotRow.topFillColor1 !== undefined) {
    result.topFillColor1 = plotRow.topFillColor1;
  }

  if (plotRow.topFillColor2 !== undefined) {
    result.topFillColor2 = plotRow.topFillColor2;
  }

  if (plotRow.bottomFillColor1 !== undefined) {
    result.bottomFillColor1 = plotRow.bottomFillColor1;
  }

  if (plotRow.bottomFillColor2 !== undefined) {
    result.bottomFillColor2 = plotRow.bottomFillColor2;
  }

  return result;
}

function ohlcData(plotRow) {
  const data = {
    open: plotRow.value[PlotRowValueIndex.Open],
    high: plotRow.value[PlotRowValueIndex.High],
    low: plotRow.value[PlotRowValueIndex.Low],
    close: plotRow.value[PlotRowValueIndex.Close],
    time: plotRow.originalTime,
  };
  if (plotRow.customValues !== undefined) {
    data.customValues = plotRow.customValues;
  }
  return data;
}

function barData(plotRow) {
  const result = ohlcData(plotRow);

  if (plotRow.color !== undefined) {
    result.color = plotRow.color;
  }

  return result;
}

function candlestickData(plotRow) {
  const result = ohlcData(plotRow);
  const { color, borderColor, wickColor } = plotRow;

  if (color !== undefined) {
    result.color = color;
  }

  if (borderColor !== undefined) {
    result.borderColor = borderColor;
  }

  if (wickColor !== undefined) {
    result.wickColor = wickColor;
  }

  return result;
}

export function getSeriesDataCreator(seriesType) {
  const seriesPlotRowToDataMap = {
    Area: areaData,
    Line: lineData,
    Baseline: baselineData,
    Histogram: lineData,
    Bar: barData,
    Candlestick: candlestickData,
    Custom: customData,
  };
  return seriesPlotRowToDataMap[seriesType];
}

function customData(plotRow) {
  const time = plotRow.originalTime;
  return {
    ...plotRow.data,
    time,
  };
}
