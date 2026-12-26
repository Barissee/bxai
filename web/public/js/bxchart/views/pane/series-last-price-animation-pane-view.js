// bxai-Chart. Grundlage: Lightweight Charts™ 5.3.0 © TradingView, Inc. (Apache 2.0, siehe LICENSE und NOTICE), geändert für bxai.one
import { assert } from '../../helpers/assertions.js';

import { LastPriceAnimationMode } from '../../model/series-options.js';
import { SeriesLastPriceAnimationRenderer } from '../../renderers/series-last-price-animation-renderer.js';

const Constants = {
  AnimationPeriod: 2600,

  Stage1Period: 0.25,
  Stage2Period: 0.275,
  Stage3Period: 0.475,

  Stage1StartCircleRadius: 4,
  Stage1EndCircleRadius: 10,
  Stage1StartFillAlpha: 0.25,
  Stage1EndFillAlpha: 0,
  Stage1StartStrokeAlpha: 0.4,
  Stage1EndStrokeAlpha: 0.8,

  Stage2StartCircleRadius: 10,
  Stage2EndCircleRadius: 14,
  Stage2StartFillAlpha: 0,
  Stage2EndFillAlpha: 0,
  Stage2StartStrokeAlpha: 0.8,
  Stage2EndStrokeAlpha: 0,

  Stage3StartCircleRadius: 14,
  Stage3EndCircleRadius: 14,
  Stage3StartFillAlpha: 0,
  Stage3EndFillAlpha: 0,
  Stage3StartStrokeAlpha: 0,
  Stage3EndStrokeAlpha: 0,
};

const animationStagesData = [
  {
    start: 0,
    end: Constants.Stage1Period,
    startRadius: Constants.Stage1StartCircleRadius,
    endRadius: Constants.Stage1EndCircleRadius,
    startFillAlpha: Constants.Stage1StartFillAlpha,
    endFillAlpha: Constants.Stage1EndFillAlpha,
    startStrokeAlpha: Constants.Stage1StartStrokeAlpha,
    endStrokeAlpha: Constants.Stage1EndStrokeAlpha,
  },
  {
    start: Constants.Stage1Period,
    end: Constants.Stage1Period + Constants.Stage2Period,
    startRadius: Constants.Stage2StartCircleRadius,
    endRadius: Constants.Stage2EndCircleRadius,
    startFillAlpha: Constants.Stage2StartFillAlpha,
    endFillAlpha: Constants.Stage2EndFillAlpha,
    startStrokeAlpha: Constants.Stage2StartStrokeAlpha,
    endStrokeAlpha: Constants.Stage2EndStrokeAlpha,
  },
  {
    start: Constants.Stage1Period + Constants.Stage2Period,
    end: Constants.Stage1Period + Constants.Stage2Period + Constants.Stage3Period,
    startRadius: Constants.Stage3StartCircleRadius,
    endRadius: Constants.Stage3EndCircleRadius,
    startFillAlpha: Constants.Stage3StartFillAlpha,
    endFillAlpha: Constants.Stage3EndFillAlpha,
    startStrokeAlpha: Constants.Stage3StartStrokeAlpha,
    endStrokeAlpha: Constants.Stage3EndStrokeAlpha,
  },
];

function radius(stage, startRadius, endRadius) {
  return startRadius + (endRadius - startRadius) * stage;
}

export class SeriesLastPriceAnimationPaneView {
  _renderer = new SeriesLastPriceAnimationRenderer();
  _invalidated = true;
  _stageInvalidated = true;

  _startTime = performance.now();
  _endTime = this._startTime - 1;

  constructor(series) {
    this._series = series;
  }

  onDataCleared() {
    this._endTime = this._startTime - 1;
    this.update();
  }

  onNewRealtimeDataReceived() {
    this.update();
    if (this._series.options().lastPriceAnimation === LastPriceAnimationMode.OnDataUpdate) {
      const now = performance.now();
      const timeToAnimationEnd = this._endTime - now;
      if (timeToAnimationEnd > 0) {
        if (timeToAnimationEnd < Constants.AnimationPeriod / 4) {
          this._endTime += Constants.AnimationPeriod;
        }
        return;
      }
      this._startTime = now;
      this._endTime = now + Constants.AnimationPeriod;
    }
  }

  update() {
    this._invalidated = true;
  }

  invalidateStage() {
    this._stageInvalidated = true;
  }

  visible() {
    // center point is always visible if lastPriceAnimation is not LastPriceAnimationMode.Disabled
    return this._series.options().lastPriceAnimation !== LastPriceAnimationMode.Disabled;
  }

  animationActive() {
    switch (this._series.options().lastPriceAnimation) {
      case LastPriceAnimationMode.Disabled:
        return false;
      case LastPriceAnimationMode.Continuous:
        return true;
      case LastPriceAnimationMode.OnDataUpdate:
        return performance.now() <= this._endTime;
    }
  }

  renderer() {
    if (this._invalidated) {
      this._updateImpl();
      this._invalidated = false;
      this._stageInvalidated = false;
    } else if (this._stageInvalidated) {
      this._updateRendererDataStage();
      this._stageInvalidated = false;
    }

    return this._renderer;
  }

  _updateImpl() {
    this._renderer.setData(null);

    const timeScale = this._series.model().timeScale();
    const visibleRange = timeScale.visibleStrictRange();
    const firstValue = this._series.firstValue();
    if (visibleRange === null || firstValue === null) {
      return;
    }

    const lastValue = this._series.lastValueData(true);
    if (lastValue.noData || !visibleRange.contains(lastValue.index)) {
      return;
    }

    const lastValuePoint = {
      x: timeScale.indexToCoordinate(lastValue.index),
      y: this._series.priceScale().priceToCoordinate(lastValue.price, firstValue.value),
    };

    const seriesLineColor = lastValue.color;
    const seriesLineWidth = this._series.options().lineWidth;

    const data = this._animationData(this._duration(), seriesLineColor);

    this._renderer.setData({
      seriesLineColor,
      seriesLineWidth,
      fillColor: data.fillColor,
      strokeColor: data.strokeColor,
      radius: data.radius,
      center: lastValuePoint,
    });
  }

  _updateRendererDataStage() {
    const rendererData = this._renderer.data();
    if (rendererData !== null) {
      const data = this._animationData(this._duration(), rendererData.seriesLineColor);
      rendererData.fillColor = data.fillColor;
      rendererData.strokeColor = data.strokeColor;
      rendererData.radius = data.radius;
    }
  }

  _duration() {
    return this.animationActive() ? performance.now() - this._startTime : Constants.AnimationPeriod - 1;
  }

  _color(seriesLineColor, stage, startAlpha, endAlpha) {
    const alpha = startAlpha + (endAlpha - startAlpha) * stage;
    return this._series
      .model()
      .colorParser()
      .applyAlpha(seriesLineColor, alpha);
  }

  _animationData(durationSinceStart, lineColor) {
    const globalStage = (durationSinceStart % Constants.AnimationPeriod) / Constants.AnimationPeriod;

    let currentStageData;

    for (const stageData of animationStagesData) {
      if (globalStage >= stageData.start && globalStage <= stageData.end) {
        currentStageData = stageData;
        break;
      }
    }

    assert(currentStageData !== undefined, 'Last price animation internal logic error');

    const subStage = (globalStage - currentStageData.start) / (currentStageData.end - currentStageData.start);
    return {
      fillColor: this._color(lineColor, subStage, currentStageData.startFillAlpha, currentStageData.endFillAlpha),
      strokeColor: this._color(lineColor, subStage, currentStageData.startStrokeAlpha, currentStageData.endStrokeAlpha),
      radius: radius(subStage, currentStageData.startRadius, currentStageData.endRadius),
    };
  }
}
