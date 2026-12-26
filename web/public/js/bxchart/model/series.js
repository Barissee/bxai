// bxai-Chart. Grundlage: Lightweight Charts™ 5.3.0 © TradingView, Inc. (Apache 2.0, siehe LICENSE und NOTICE), geändert für bxai.one
import { PercentageFormatter } from '../formatters/percentage-formatter.js';
import { PriceFormatter } from '../formatters/price-formatter.js';
import { VolumeFormatter } from '../formatters/volume-formatter.js';

import { ensureNotNull } from '../helpers/assertions.js';
import { isInteger, merge } from '../helpers/strict-type-checks.js';

import { PanePriceAxisView } from '../views/pane/pane-price-axis-view.js';
import { SeriesHorizontalBaseLinePaneView } from '../views/pane/series-horizontal-base-line-pane-view.js';
import { SeriesLastPriceAnimationPaneView } from '../views/pane/series-last-price-animation-pane-view.js';
import { SeriesPriceLinePaneView } from '../views/pane/series-price-line-pane-view.js';
import { SeriesPriceAxisView } from '../views/price-axis/series-price-axis-view.js';

import { AutoscaleInfoImpl } from './autoscale-info-impl.js';
import { CONFLATION_ERROR_MESSAGES } from './conflation/constants.js';
import { CustomPriceLine } from './custom-price-line.js';
import { DataConflater } from './data-conflater.js';
import { isDefaultPriceScale } from './default-price-scale.js';
import { PlotRowValueIndex } from './plot-data.js';
import { MismatchDirection } from './plot-list.js';
import { PriceDataSource } from './price-data-source.js';
import { PriceRangeImpl } from './price-range-impl.js';
import { SeriesBarColorer } from './series-bar-colorer.js';
import { createSeriesPlotList } from './series-data.js';
import { SeriesPrimitiveWrapper } from './series-primitive-wrapper.js';

function extractPrimitivePaneViews(
  primitives,
  extractor,
  zOrder,
  destination
) {
  primitives.forEach((wrapper) => {
    extractor(wrapper).forEach((paneView) => {
      if (paneView.zOrder() !== zOrder) {
        return;
      }
      destination.push(paneView);
    });
  });
}

function primitivePaneViewsExtractor(wrapper) {
  return wrapper.paneViews();
}
function primitivePricePaneViewsExtractor(wrapper) {
  return wrapper.priceAxisPaneViews();
}
function primitiveTimePaneViewsExtractor(wrapper) {
  return wrapper.timeAxisPaneViews();
}
const lineBasedSeries = ['Area', 'Line', 'Baseline'];

/** Optionen, aus denen die Farbe einer Kerze oder eines Linienpunkts entsteht (series-bar-colorer.js). */
const STYLE_OPTIONS = [
  'color', 'upColor', 'downColor', 'borderUpColor', 'borderDownColor', 'wickUpColor', 'wickDownColor',
  'lineColor', 'topColor', 'bottomColor', 'baseValue', 'topLineColor', 'bottomLineColor',
  'topFillColor1', 'topFillColor2', 'bottomFillColor1', 'bottomFillColor2',
];

export class Series extends PriceDataSource {
  _data = createSeriesPlotList();
  _priceLineView = new SeriesPriceLinePaneView(this);
  _customPriceLines = [];
  _baseHorizontalLineView = new SeriesHorizontalBaseLinePaneView(this);
  _lastPriceAnimationPaneView = null;
  _barColorerCache = null;
  _animationTimeoutId = null;
  _primitives = [];

  _dataConflater = new DataConflater();
  _conflationByFactorCache = new Map();
  _customConflationReducer = null;

  constructor(
    model,
    seriesType,
    options,
    createPaneView,
    customPaneView
  ) {
    super(model);
    this._options = options;
    this._seriesType = seriesType;

    const priceAxisView = new SeriesPriceAxisView(this);
    this._priceAxisViews = [priceAxisView];

    this._panePriceAxisView = new PanePriceAxisView(priceAxisView, this, model);

    if (lineBasedSeries.includes(this._seriesType)) {
      this._lastPriceAnimationPaneView = new SeriesLastPriceAnimationPaneView(this);
    }

    this._recreateFormatter();

    this._paneView = createPaneView(this, this.model(), customPaneView);

    if (this._seriesType === 'Custom') {
      const paneView = this._paneView;
      if (paneView.conflationReducer) {
        this.setCustomConflationReducer(paneView.conflationReducer);
      }
    }
  }

  destroy() {
    if (this._animationTimeoutId !== null) {
      clearTimeout(this._animationTimeoutId);
    }
  }

  priceLineColor(lastBarColor) {
    return this._options.priceLineColor || lastBarColor;
  }

  lastValueData(globalLast) {
    const noDataRes = { noData: true };

    const priceScale = this.priceScale();

    if (this.model().timeScale().isEmpty() || priceScale.isEmpty() || this._data.isEmpty()) {
      return noDataRes;
    }

    const visibleBars = this.model().timeScale().visibleStrictRange();
    const firstValue = this.firstValue();
    if (visibleBars === null || firstValue === null) {
      return noDataRes;
    }

    // find range of bars inside range
    // TODO: make it more optimal
    let bar;
    let lastIndex;
    if (globalLast) {
      const lastBar = this._data.last();
      if (lastBar === null) {
        return noDataRes;
      }

      bar = lastBar;
      lastIndex = lastBar.index;
    } else {
      const endBar = this._data.search(visibleBars.right(), MismatchDirection.NearestLeft);
      if (endBar === null) {
        return noDataRes;
      }

      bar = this._data.valueAt(endBar.index);
      if (bar === null) {
        return noDataRes;
      }
      lastIndex = endBar.index;
    }

    const price = bar.value[PlotRowValueIndex.Close];
    const barColorer = this.barColorer();
    const style = barColorer.barStyle(lastIndex, { value: bar });
    const coordinate = priceScale.priceToCoordinate(price, firstValue.value);

    return {
      noData: false,
      price,
      text: priceScale.formatPrice(price, firstValue.value),
      formattedPriceAbsolute: priceScale.formatPriceAbsolute(price),
      formattedPricePercentage: priceScale.formatPricePercentage(price, firstValue.value),
      color: style.barColor,
      coordinate: coordinate,
      index: lastIndex,
    };
  }

  barColorer() {
    if (this._barColorerCache !== null) {
      return this._barColorerCache;
    }

    this._barColorerCache = new SeriesBarColorer(this);
    return this._barColorerCache;
  }

  options() {
    return this._options;
  }

  applyOptions(options) {
    const model = this.model();

    const { priceScaleId, visible, priceFormat } = options;

    if (priceScaleId !== undefined && priceScaleId !== this._options.priceScaleId) {
      // series cannot do it itself, ask model
      model.moveSeriesToScale(this, priceScaleId);
    }

    if (visible !== undefined && visible !== this._options.visible) {
      model.invalidateVisibleSeries();
    }

    // Check if conflation-related options are changing
    const conflationOptionsChanged = options.conflationThresholdFactor !== undefined;

    const styleChanged = this._seriesType === 'Custom' || STYLE_OPTIONS.some((key) => options[key] !== undefined && options[key] !== this._options[key]);

    merge(this._options, options);

    // merge() skips undefined values, so explicitly reset autoscaleInfoProvider when set to undefined
    if (Object.prototype.hasOwnProperty.call(options, 'autoscaleInfoProvider') && options.autoscaleInfoProvider === undefined) {
      this._options.autoscaleInfoProvider = undefined;
    }

    if (conflationOptionsChanged) {
      this._conflationByFactorCache.clear();

      this.model().lightUpdate();
    }

    if (priceFormat !== undefined) {
      this._recreateFormatter();

      // updated formatter might affect rendering  and as a consequence of this the width of price axis might be changed
      // thus we need to force the chart to do a full update to apply changes correctly
      // full update is quite heavy operation in terms of performance
      // but updating formatter looks like quite rare so forcing a full update here shouldn't affect the performance a lot
      model.fullUpdate();
    }

    model.updateSource(this);

    // a series might affect crosshair by some options (like crosshair markers)
    // that's why we need to update crosshair as well
    model.updateCrosshair();

    // Farben der einzelnen Kerzen nur neu bestimmen, wenn sich welche geändert haben – nicht z. B. bei der Farbe der
    // Preislinie, die bei jedem Wechsel der laufenden Kerze zwischen Plus und Minus gesetzt wird
    this._paneView.update(styleChanged ? 'options' : undefined);
  }

  /** tailOnly: siehe DataLayer._getUpdateResponse. */
  setData(data, updateInfo, tailOnly = false) {
    this._data.setData(data);

    this._conflationByFactorCache.clear();

    const ts = this.model().timeScale();
    const tsOptions = ts.options();
    if (tsOptions.enableConflation && tsOptions.precomputeConflationOnInit) {
      this._precomputeConflationLevels(tsOptions.precomputeConflationPriority);
    }

    this.invalidatePaneViewData(tailOnly);

    if (this._lastPriceAnimationPaneView !== null) {
      if (updateInfo && updateInfo.lastBarUpdatedOrNewBarsAddedToTheRight) {
        this._lastPriceAnimationPaneView.onNewRealtimeDataReceived();
      } else if (data.length === 0) {
        this._lastPriceAnimationPaneView.onDataCleared();
      }
    }

    const sourcePane = this.model().paneForSource(this);
    this.model().recalculatePane(sourcePane);
    this.model().updateSource(this);
    this.model().updateCrosshair();
    this.model().lightUpdate();
  }

  invalidatePaneViewData(tailOnly = false) {
    this._paneView.update('data', tailOnly);
  }

  createPriceLine(options) {
    const result = new CustomPriceLine(this, options);
    this._customPriceLines.push(result);
    this.model().updateSource(this);
    return result;
  }

  removePriceLine(line) {
    const index = this._customPriceLines.indexOf(line);
    if (index !== -1) {
      this._customPriceLines.splice(index, 1);
    }
    this.model().updateSource(this);
  }

  priceLines() {
    return this._customPriceLines;
  }

  seriesType() {
    return this._seriesType;
  }

  firstValue() {
    const bar = this.firstBar();
    if (bar === null) {
      return null;
    }

    return {
      value: bar.value[PlotRowValueIndex.Close],
      timePoint: bar.time,
    };
  }

  firstBar() {
    const visibleBars = this.model().timeScale().visibleStrictRange();
    if (visibleBars === null) {
      return null;
    }

    const startTimePoint = visibleBars.left();
    return this._data.search(startTimePoint, MismatchDirection.NearestRight);
  }

  bars() {
    return this._data;
  }

  setCustomConflationReducer(reducer) {
    this._customConflationReducer = reducer;
    // reset cache to respect new reducer
    this._conflationByFactorCache.clear();
  }

  /**
   * Check if conflation is currently enabled for this series.
   */
  isConflationEnabled() {
    const timeScale = this.model().timeScale();
    if (!timeScale.options().enableConflation) {
      return false;
    }

    return this._calculateConflationFactor() > 1;
  }

  /**
   * Efficiently update conflation when only the last data point changes.
   * This avoids rebuilding all conflated chunks.
   */
  updateLastConflatedChunk(newLastRow) {
    if (!this.isConflationEnabled()) {
      return;
    }

    const conflationFactor = this._calculateConflationFactor();

    if (!this._conflationByFactorCache.has(conflationFactor)) {
      return;
    }

    const isCustomSeries = this._seriesType === 'Custom';
    const customReducer = isCustomSeries ? this._customConflationReducer || undefined : undefined;
    const priceValueBuilder = isCustomSeries && this._paneView.priceValueBuilder
      ? (item) => {
        const customPaneView = this._paneView;
        const plotRow = item;
        const result = customPaneView.priceValueBuilder(plotRow);
        return Array.isArray(result) ? result : [typeof result === 'number' ? result : 0];
      }
      : undefined;

    const updatedConflatedRows = this._dataConflater.updateLastConflatedChunk(
      this._data.rows(),
      newLastRow,
      conflationFactor,
      customReducer,
      isCustomSeries,
      priceValueBuilder
    );

    const conflatedList = createSeriesPlotList();
    conflatedList.setData(updatedConflatedRows);
    this._conflationByFactorCache.set(conflationFactor, conflatedList);
  }

  conflatedBars() {
    const timeScale = this.model().timeScale();
    const conflationEnabled = timeScale.options().enableConflation;

    if (this._seriesType === 'Custom' && this._customConflationReducer === null) {
      return this._data;
    }

    if (!conflationEnabled) {
      return this._data;
    }

    const factor = this._calculateConflationFactor();

    const cached = this._conflationByFactorCache.get(factor);
    if (cached) {
      return cached;
    }

    this._regenerateConflatedDataByFactor(factor);
    const built = this._conflationByFactorCache.get(factor);
    return built ?? this._data;
  }

  dataAt(time) {
    const prices = this._data.valueAt(time);
    if (prices === null) {
      return null;
    }
    if (this._seriesType === 'Bar' || this._seriesType === 'Candlestick' || this._seriesType === 'Custom') {
      return {
        open: prices.value[PlotRowValueIndex.Open],
        high: prices.value[PlotRowValueIndex.High],
        low: prices.value[PlotRowValueIndex.Low],
        close: prices.value[PlotRowValueIndex.Close],
      };
    } else {
      return prices.value[PlotRowValueIndex.Close];
    }
  }

  topPaneViews(pane) {
    const res = [];
    extractPrimitivePaneViews(this._primitives, primitivePaneViewsExtractor, 'top', res);
    const animationPaneView = this._lastPriceAnimationPaneView;
    if (animationPaneView === null || !animationPaneView.visible()) {
      return res;
    }

    if (this._animationTimeoutId === null && animationPaneView.animationActive()) {
      this._animationTimeoutId = setTimeout(
        () => {
          this._animationTimeoutId = null;
          this.model().cursorUpdate();
        },
        0
      );
    }

    animationPaneView.invalidateStage();
    res.unshift(animationPaneView);
    return res;
  }

  paneViews() {
    const res = [];

    if (!this._isOverlay()) {
      res.push(this._baseHorizontalLineView);
    }

    res.push(
      this._paneView,
      this._priceLineView
    );

    const priceLineViews = this._customPriceLines.map((line) => line.paneView());
    res.push(...priceLineViews);
    extractPrimitivePaneViews(this._primitives, primitivePaneViewsExtractor, 'normal', res);

    return res;
  }

  paneViewsForHoveredSourceOnTop() {
    const main = this._paneView.paneViewsForHoveredSourceOnTop?.() ?? null;
    if (main === null) {
      return null;
    }

    const isOverlay = this._isOverlay();
    const normalPaneViews = [];
    if (!isOverlay) {
      normalPaneViews.push(this._baseHorizontalLineView);
    }
    normalPaneViews.push(...main.normalPaneViews);
    extractPrimitivePaneViews(this._primitives, primitivePaneViewsExtractor, 'normal', normalPaneViews);

    const topPaneViews = [];
    topPaneViews.push(...main.topPaneViews, this._priceLineView);
    const priceLineViews = this._customPriceLines.map((line) => line.paneView());
    topPaneViews.push(...priceLineViews);

    return {
      normalPaneViews,
      topPaneViews,
    };
  }

  bottomPaneViews() {
    return this._extractPaneViews(primitivePaneViewsExtractor, 'bottom');
  }

  pricePaneViews(zOrder) {
    return this._extractPaneViews(primitivePricePaneViewsExtractor, zOrder);
  }

  timePaneViews(zOrder) {
    return this._extractPaneViews(primitiveTimePaneViewsExtractor, zOrder);
  }

  primitiveHitTest(x, y) {
    return this._primitives
      .map((primitive) => primitive.hitTest(x, y))
      .filter(
        (result) =>
          result !== null
      );
  }

  labelPaneViews() {
    return [
      this._panePriceAxisView,
      ...this._customPriceLines.map((line) => line.labelPaneView()),
    ];
  }

  priceAxisViews(pane, priceScale) {
    if (priceScale !== this._priceScale && !this._isOverlay()) {
      return [];
    }
    const result = [...this._priceAxisViews];
    for (const customPriceLine of this._customPriceLines) {
      result.push(customPriceLine.priceAxisView());
    }
    this._primitives.forEach((wrapper) => {
      result.push(...wrapper.priceAxisViews());
    });
    return result;
  }

  timeAxisViews() {
    const res = [];
    this._primitives.forEach((wrapper) => {
      res.push(...wrapper.timeAxisViews());
    });
    return res;
  }

  autoscaleInfo(startTimePoint, endTimePoint) {
    if (this._options.autoscaleInfoProvider != null) {
      const autoscaleInfo = this._options.autoscaleInfoProvider(() => {
        const res = this._autoscaleInfoImpl(startTimePoint, endTimePoint);
        return (res === null) ? null : res.toRaw();
      });

      return AutoscaleInfoImpl.fromRaw(autoscaleInfo);
    }
    return this._autoscaleInfoImpl(startTimePoint, endTimePoint);
  }

  base() {
    const priceFormat = this._options.priceFormat;
    return priceFormat.base ?? (1 / priceFormat.minMove);
  }

  formatter() {
    return this._formatter;
  }

  updateAllViews() {
    this._paneView.update();

    for (const priceAxisView of this._priceAxisViews) {
      priceAxisView.update();
    }

    for (const customPriceLine of this._customPriceLines) {
      customPriceLine.update();
    }

    this._priceLineView.update();
    this._baseHorizontalLineView.update();
    this._lastPriceAnimationPaneView?.update();

    this._primitives.forEach((wrapper) => wrapper.updateAllViews());
  }

  priceScale() {
    return ensureNotNull(super.priceScale());
  }

  markerDataAtIndex(index) {
    const getValue = (this._seriesType === 'Line' || this._seriesType === 'Area' || this._seriesType === 'Baseline') &&
      this._options.crosshairMarkerVisible;

    if (!getValue) {
      return null;
    }
    const bar = this._data.valueAt(index);
    if (bar === null) {
      return null;
    }
    const price = bar.value[PlotRowValueIndex.Close];
    const radius = this._markerRadius();
    const borderColor = this._markerBorderColor();
    const borderWidth = this._markerBorderWidth();
    const backgroundColor = this._markerBackgroundColor(index);
    return { price, radius, borderColor, borderWidth, backgroundColor };
  }

  title() {
    return this._options.title;
  }

  visible() {
    return this._options.visible;
  }

  attachPrimitive(primitive) {
    this._primitives.push(new SeriesPrimitiveWrapper(primitive, this));
  }

  detachPrimitive(source) {
    this._primitives = this._primitives.filter((wrapper) => wrapper.primitive() !== source);
  }

  customSeriesPlotValuesBuilder() {
    if (this._seriesType !== 'Custom') {
      return undefined;
    }
    return (data) => {
      return this._paneView.priceValueBuilder(data);
    };
  }

  customSeriesWhitespaceCheck() {
    if (this._seriesType !== 'Custom') {
      return undefined;
    }
    return (data) => {
      return this._paneView.isWhitespace(data);
    };
  }

  fulfilledIndices() {
    return this._data.indices();
  }

  _isOverlay() {
    const priceScale = this.priceScale();
    return !isDefaultPriceScale(priceScale.id());
  }

  _autoscaleInfoImpl(startTimePoint, endTimePoint) {
    if (!isInteger(startTimePoint) || !isInteger(endTimePoint) || this._data.isEmpty()) {
      return null;
    }

    // TODO: refactor this
    // series data is strongly hardcoded to keep bars
    const plots = this._seriesType === 'Line' || this._seriesType === 'Area' || this._seriesType === 'Baseline' || this._seriesType === 'Histogram'
      ? [PlotRowValueIndex.Close]
      : [PlotRowValueIndex.Low, PlotRowValueIndex.High];

    const barsMinMax = this._data.minMaxOnRangeCached(startTimePoint, endTimePoint, plots);

    let range = barsMinMax !== null ? new PriceRangeImpl(barsMinMax.min, barsMinMax.max) : null;
    let margins = null;
    if (this.seriesType() === 'Histogram') {
      const base = this._options.base;
      const rangeWithBase = new PriceRangeImpl(base, base);
      range = range !== null ? range.merge(rangeWithBase) : rangeWithBase;
    }

    this._primitives.forEach((primitive) => {
      const primitiveAutoscale = primitive.autoscaleInfo(
        startTimePoint,
        endTimePoint
      );

      if (primitiveAutoscale?.priceRange) {
        const primitiveRange = new PriceRangeImpl(
          primitiveAutoscale.priceRange.minValue,
          primitiveAutoscale.priceRange.maxValue
        );
        range = range !== null ? range.merge(primitiveRange) : primitiveRange;
      }
      if (primitiveAutoscale?.margins) {
        margins = primitiveAutoscale.margins;
      }
    });

    return new AutoscaleInfoImpl(range, margins);
  }

  _markerRadius() {
    switch (this._seriesType) {
      case 'Line':
      case 'Area':
      case 'Baseline':
        return this._options.crosshairMarkerRadius;
    }

    return 0;
  }

  _markerBorderColor() {
    switch (this._seriesType) {
      case 'Line':
      case 'Area':
      case 'Baseline': {
        const crosshairMarkerBorderColor = this._options.crosshairMarkerBorderColor;
        if (crosshairMarkerBorderColor.length !== 0) {
          return crosshairMarkerBorderColor;
        }
      }
    }

    return null;
  }

  _markerBorderWidth() {
    switch (this._seriesType) {
      case 'Line':
      case 'Area':
      case 'Baseline':
        return this._options.crosshairMarkerBorderWidth;
    }

    return 0;
  }

  _markerBackgroundColor(index) {
    switch (this._seriesType) {
      case 'Line':
      case 'Area':
      case 'Baseline': {
        const crosshairMarkerBackgroundColor = this._options.crosshairMarkerBackgroundColor;
        if (crosshairMarkerBackgroundColor.length !== 0) {
          return crosshairMarkerBackgroundColor;
        }
      }
    }

    return this.barColorer().barStyle(index).barColor;
  }

  _recreateFormatter() {
    switch (this._options.priceFormat.type) {
      case 'custom': {
        const formatter = this._options.priceFormat.formatter;
        this._formatter = {
          format: formatter,
          formatTickmarks: this._options.priceFormat.tickmarksFormatter ?? ((prices) => prices.map(formatter)),
        };
        break;
      }
      case 'volume': {
        this._formatter = new VolumeFormatter(this._options.priceFormat.precision);
        break;
      }
      case 'percent': {
        this._formatter = new PercentageFormatter(Math.pow(10, this._options.priceFormat.precision));
        break;
      }
      default: {
        const priceScale = Math.pow(10, this._options.priceFormat.precision);
        this._formatter = new PriceFormatter(
          priceScale,
          this._options.priceFormat.minMove * priceScale
        );
      }
    }

    if (this._priceScale !== null) {
      this._priceScale.updateFormatter();
    }
  }

  _extractPaneViews(extractor, zOrder) {
    const res = [];
    extractPrimitivePaneViews(this._primitives, extractor, zOrder, res);
    return res;
  }

  _calculateConflationFactor() {
    const { barSpacing, devicePixelRatio, effectiveSmoothing } = this._getConflationParams();
    return this._dataConflater.calculateConflationLevelWithSmoothing(
      barSpacing,
      devicePixelRatio,
      effectiveSmoothing
    );
  }

  _getConflationParams() {
    const timeScale = this.model().timeScale();
    const barSpacing = timeScale.barSpacing();
    const devicePixelRatio = window.devicePixelRatio || 1;
    const globalSmoothing = timeScale.options().conflationThresholdFactor;
    const seriesSmoothing = this._options.conflationThresholdFactor;
    const effectiveSmoothing = seriesSmoothing ?? globalSmoothing ?? 1.0;

    return { barSpacing, devicePixelRatio, effectiveSmoothing };
  }

  _buildConflatedListByFactor(factor) {
    const originalRows = this._data.rows();
    let conflatedRows;
    if (this._seriesType === 'Custom' && this._customConflationReducer !== null) {
      const priceValueBuilder = this.customSeriesPlotValuesBuilder();
      if (!priceValueBuilder) {
        throw new Error(CONFLATION_ERROR_MESSAGES.missingPriceValueBuilder);
      }
      conflatedRows = this._dataConflater.conflateByFactor(
        originalRows,
        factor,
        this._customConflationReducer,
        true,
        (item) => priceValueBuilder(item)
      );
    } else {
      conflatedRows = this._dataConflater.conflateByFactor(originalRows, factor);
    }
    const list = createSeriesPlotList();
    list.setData(conflatedRows);
    return list;
  }

  _regenerateConflatedDataByFactor(factor) {
    const list = this._buildConflatedListByFactor(factor);
    this._conflationByFactorCache.set(factor, list);
  }

  _precomputeConflationLevels(priority) {
    if (
      this._seriesType === 'Custom' &&
      (this._customConflationReducer === null ||
        !this.customSeriesPlotValuesBuilder())
    ) {
      return;
    }

    // Clear precomputed cache when data changes
    this._conflationByFactorCache.clear();
    const conflateFactors = this.model().timeScale().possibleConflationFactors();
    for (const lvl of conflateFactors) {
      const task = () => {
        this._precomputeConflationLevel(lvl);
      };
      // Use Prioritized Task Scheduling API if available
      const globalObj = (typeof window === 'object' && window) || (typeof self === 'object' && self) || undefined;

      if (globalObj?.scheduler?.postTask) {
        void globalObj.scheduler.postTask(() => { task(); }, { priority });
      } else {
        void Promise.resolve().then(() => task());
      }
    }
  }

  _precomputeConflationLevel(factor) {
    // Check if already cached
    if (this._conflationByFactorCache.has(factor)) {
      return;
    }

    const originalRows = this._data.rows();
    if (originalRows.length === 0) {
      return;
    }

    const list = this._buildConflatedListByFactor(factor);
    this._conflationByFactorCache.set(factor, list);
  }
}
