// bxai-Chart. Grundlage: Lightweight Charts™ 5.3.0 © TradingView, Inc. (Apache 2.0, siehe LICENSE und NOTICE), geändert für bxai.one
import { equalSizes, size, tryCreateCanvasRenderingTarget2D } from '../canvas/index.js';

import { ensureNotNull } from '../helpers/assertions.js';
import { clearRect, clearRectWithGradient } from '../helpers/canvas-helpers.js';
import { Delegate } from '../helpers/delegate.js';
import { guarded, reportDrawingError } from '../helpers/guarded.js';

import { TrackingModeExitMode } from '../model/chart-model.js';
import { InvalidationLevel } from '../model/invalidate-mask.js';
import { KineticAnimation } from '../model/kinetic-animation.js';
import { hitTestPane } from '../model/pane-hit-test.js';

import { createBoundCanvas, releaseCanvas } from './canvas-utils.js';
import { drawBackground, drawForeground, drawPaneViews, drawSourceViews } from './draw-functions.js';
import { MouseEventHandler } from './mouse-event-handler.js';
import { PaneUnderlay } from './pane-underlay.js';
import { PriceAxisWidget } from './price-axis-widget.js';

const KineticScrollConstants = {
  MinScrollSpeed: 0.2,
  MaxScrollSpeed: 7,
  DumpingCoeff: 0.997,
  ScrollMinMove: 15,
};

function sourceBottomPaneViews(source, pane) {
  return source.bottomPaneViews?.(pane) ?? [];
}
function sourcePaneViews(source, pane) {
  return source.paneViews?.(pane) ?? [];
}
function sourceLabelPaneViews(source, pane) {
  return source.labelPaneViews?.(pane) ?? [];
}
function sourceTopPaneViews(source, pane) {
  return source.topPaneViews?.(pane) ?? [];
}

export class PaneWidget {
  _size = size({ width: 0, height: 0 });
  _leftPriceAxisWidget = null;
  _rightPriceAxisWidget = null;
  _startScrollingPos = null;
  _isScrolling = false;
  _clicked = new Delegate();
  _dblClicked = new Delegate();
  _prevPinchScale = 0;
  _longTap = false;
  _startTrackPoint = null;
  _exitTrackingModeOnNextTry = false;
  _initCrosshairPosition = null;

  _scrollXAnimation = null;

  _isSettingSize = false;
  _underlay = new PaneUnderlay();

  constructor(chart, state) {
    this._chart = chart;

    this._state = state;
    this._state.onDestroyed().subscribe(this._onStateDestroyed.bind(this), this, true);

    this._paneCell = document.createElement('td');
    this._paneCell.style.padding = '0';
    this._paneCell.style.position = 'relative';

    const paneWrapper = document.createElement('div');
    paneWrapper.style.width = '100%';
    paneWrapper.style.height = '100%';
    paneWrapper.style.position = 'relative';
    paneWrapper.style.overflow = 'hidden';

    this._leftAxisCell = document.createElement('td');
    this._leftAxisCell.style.padding = '0';

    this._rightAxisCell = document.createElement('td');
    this._rightAxisCell.style.padding = '0';

    this._paneCell.appendChild(paneWrapper);

    this._canvasBinding = createBoundCanvas(paneWrapper, size({ width: 16, height: 16 }));
    this._canvasBinding.subscribeSuggestedBitmapSizeChanged(this._canvasSuggestedBitmapSizeChangedHandler);
    const canvas = this._canvasBinding.canvasElement;
    canvas.style.position = 'absolute';
    canvas.style.zIndex = '1';
    canvas.style.left = '0';
    canvas.style.top = '0';

    this._topCanvasBinding = createBoundCanvas(paneWrapper, size({ width: 16, height: 16 }));
    this._topCanvasBinding.subscribeSuggestedBitmapSizeChanged(this._topCanvasSuggestedBitmapSizeChangedHandler);
    const topCanvas = this._topCanvasBinding.canvasElement;
    topCanvas.style.position = 'absolute';
    topCanvas.style.zIndex = '2';
    topCanvas.style.left = '0';
    topCanvas.style.top = '0';

    this._rowElement = document.createElement('tr');
    this._rowElement.appendChild(this._leftAxisCell);
    this._rowElement.appendChild(this._paneCell);
    this._rowElement.appendChild(this._rightAxisCell);
    this.updatePriceAxisWidgetsStates();

    this._mouseEventHandler = new MouseEventHandler(
      this._topCanvasBinding.canvasElement,
      this,
      {
        treatVertTouchDragAsPageScroll: () => this._startTrackPoint === null && !this._chart.options()['handleScroll'].vertTouchDrag,
        treatHorzTouchDragAsPageScroll: () => this._startTrackPoint === null && !this._chart.options()['handleScroll'].horzTouchDrag,
      }
    );
  }

  destroy() {
    if (this._leftPriceAxisWidget !== null) {
      this._leftPriceAxisWidget.destroy();
    }
    if (this._rightPriceAxisWidget !== null) {
      this._rightPriceAxisWidget.destroy();
    }

    this._underlay.release();

    this._topCanvasBinding.unsubscribeSuggestedBitmapSizeChanged(this._topCanvasSuggestedBitmapSizeChangedHandler);
    releaseCanvas(this._topCanvasBinding.canvasElement);
    this._topCanvasBinding.dispose();

    this._canvasBinding.unsubscribeSuggestedBitmapSizeChanged(this._canvasSuggestedBitmapSizeChangedHandler);
    releaseCanvas(this._canvasBinding.canvasElement);
    this._canvasBinding.dispose();

    if (this._state !== null) {
      this._state.onDestroyed().unsubscribeAll(this);
      this._state.destroy();
    }

    this._mouseEventHandler.destroy();
  }

  state() {
    return ensureNotNull(this._state);
  }

  setState(pane) {
    if (this._state !== null) {
      this._state.onDestroyed().unsubscribeAll(this);
    }

    this._state = pane;

    if (this._state !== null) {
      this._state.onDestroyed().subscribe(PaneWidget.prototype._onStateDestroyed.bind(this), this, true);
    }

    this.updatePriceAxisWidgetsStates();
  }

  chart() {
    return this._chart;
  }

  getElement() {
    return this._rowElement;
  }

  updatePriceAxisWidgetsStates() {
    if (this._state === null) {
      return;
    }

    this._recreatePriceAxisWidgets();
    if (this._model().serieses().length === 0) {
      return;
    }

    if (this._leftPriceAxisWidget !== null) {
      const leftPriceScale = this._state.leftPriceScale();
      this._leftPriceAxisWidget.setPriceScale(ensureNotNull(leftPriceScale));
    }
    if (this._rightPriceAxisWidget !== null) {
      const rightPriceScale = this._state.rightPriceScale();
      this._rightPriceAxisWidget.setPriceScale(ensureNotNull(rightPriceScale));
    }
  }

  updatePriceAxisWidgets() {
    if (this._leftPriceAxisWidget !== null) {
      this._leftPriceAxisWidget.update();
    }
    if (this._rightPriceAxisWidget !== null) {
      this._rightPriceAxisWidget.update();
    }
  }

  stretchFactor() {
    return this._state !== null ? this._state.stretchFactor() : 0;
  }

  setStretchFactor(stretchFactor) {
    if (this._state) {
      this._state.setStretchFactor(stretchFactor);
    }
  }

  mouseEnterEvent(event) {
    if (!this._state) {
      return;
    }
    this._onMouseEvent();
    const x = event.localX;
    const y = event.localY;
    this._setCrosshairPosition(x, y, event);
  }

  mouseDownEvent(event) {
    this._onMouseEvent();
    this._mouseTouchDownEvent();
    this._setCrosshairPosition(event.localX, event.localY, event);
  }

  mouseMoveEvent(event) {
    if (!this._state) {
      return;
    }
    this._onMouseEvent();
    const x = event.localX;
    const y = event.localY;
    this._setCrosshairPosition(x, y, event);
  }

  mouseClickEvent(event) {
    if (this._state === null) {
      return;
    }
    this._onMouseEvent();
    this._setCrosshairPosition(event.localX, event.localY, event);
    this._fireClickedDelegate(event);
  }

  mouseDoubleClickEvent(event) {
    if (this._state === null) {
      return;
    }
    this._fireMouseClickDelegate(this._dblClicked, event);
  }

  doubleTapEvent(event) {
    this.mouseDoubleClickEvent(event);
  }

  pressedMouseMoveEvent(event) {
    this._onMouseEvent();
    this._pressedMouseTouchMoveEvent(event);
    this._setCrosshairPosition(event.localX, event.localY, event);
  }

  mouseUpEvent(event) {
    if (this._state === null) {
      return;
    }
    this._onMouseEvent();

    this._longTap = false;

    this._endScroll(event);
  }

  tapEvent(event) {
    if (this._state === null) {
      return;
    }
    this._fireClickedDelegate(event);
  }

  longTapEvent(event) {
    this._longTap = true;

    if (this._startTrackPoint === null) {
      const point = { x: event.localX, y: event.localY };
      this._startTrackingMode(point, point, event);
    }
  }

  mouseLeaveEvent(event) {
    if (this._state === null) {
      return;
    }
    this._onMouseEvent();

    this._state.model().setHoveredSource(null);
    this._clearCrosshairPosition();
  }

  clicked() {
    return this._clicked;
  }

  dblClicked() {
    return this._dblClicked;
  }

  pinchStartEvent() {
    this._prevPinchScale = 1;
    this._model().stopTimeScaleAnimation();
  }

  pinchEvent(middlePoint, scale) {
    if (!this._chart.options()['handleScale'].pinch) {
      return;
    }

    const zoomScale = (scale - this._prevPinchScale) * 5;
    this._prevPinchScale = scale;

    this._model().zoomTime(middlePoint.x, zoomScale);
  }

  touchStartEvent(event) {
    this._longTap = false;
    this._exitTrackingModeOnNextTry = this._startTrackPoint !== null;

    this._mouseTouchDownEvent();

    const crosshair = this._model().crosshairSource();
    if (this._startTrackPoint !== null && crosshair.visible()) {
      this._initCrosshairPosition = { x: crosshair.appliedX(), y: crosshair.appliedY() };
      this._startTrackPoint = { x: event.localX, y: event.localY };
    }
  }

  touchMoveEvent(event) {
    if (this._state === null) {
      return;
    }

    const x = event.localX;
    const y = event.localY;
    if (this._startTrackPoint !== null) {
      // tracking mode: move crosshair
      this._exitTrackingModeOnNextTry = false;
      const origPoint = ensureNotNull(this._initCrosshairPosition);
      const newX = origPoint.x + (x - this._startTrackPoint.x);
      const newY = origPoint.y + (y - this._startTrackPoint.y);
      this._setCrosshairPosition(newX, newY, event);
      return;
    }

    this._pressedMouseTouchMoveEvent(event);
  }

  touchEndEvent(event) {
    if (this.chart().options().trackingMode.exitMode === TrackingModeExitMode.OnTouchEnd) {
      this._exitTrackingModeOnNextTry = true;
    }
    this._tryExitTrackingMode();
    this._endScroll(event);
  }

  hitTest(x, y) {
    const state = this._state;
    if (state === null) {
      return null;
    }

    return hitTestPane(state, x, y);
  }

  setPriceAxisSize(width, position) {
    const priceAxisWidget = position === 'left' ? this._leftPriceAxisWidget : this._rightPriceAxisWidget;
    ensureNotNull(priceAxisWidget).setSize(size({ width, height: this._size.height }));
  }

  getSize() {
    return this._size;
  }

  setSize(newSize) {
    if (equalSizes(this._size, newSize)) {
      return;
    }

    this._size = newSize;
    this._isSettingSize = true;
    this._canvasBinding.resizeCanvasElement(newSize);
    this._topCanvasBinding.resizeCanvasElement(newSize);
    this._isSettingSize = false;
    this._paneCell.style.width = newSize.width + 'px';
    this._paneCell.style.height = newSize.height + 'px';
  }

  recalculatePriceScales() {
    const pane = ensureNotNull(this._state);
    pane.recalculatePriceScale(pane.leftPriceScale());
    pane.recalculatePriceScale(pane.rightPriceScale());

    for (const source of pane.dataSources()) {
      if (pane.isOverlay(source)) {
        const priceScale = source.priceScale();
        if (priceScale !== null) {
          pane.recalculatePriceScale(priceScale);
        }

        // for overlay drawings price scale is owner's price scale
        // however owner's price scale could not contain ds
        source.updateAllViews();
      }
    }
    for (const primitive of pane.primitives()) {
      primitive.updateAllViews();
    }
    try {
      pane.drawings()?.update?.();
    } catch (e) {
      reportDrawingError(e);
    }
  }

  getBitmapSize() {
    return this._canvasBinding.bitmapSize;
  }

  drawBitmap(ctx, x, y, addTopLayer) {
    const bitmapSize = this.getBitmapSize();
    if (bitmapSize.width > 0 && bitmapSize.height > 0) {
      ctx.drawImage(this._canvasBinding.canvasElement, x, y);

      if (addTopLayer) {
        const topLayer = this._topCanvasBinding.canvasElement;
        if (ctx !== null) {
          ctx.drawImage(topLayer, x, y);
        }
      }
    }
  }

  /**
   * Bereich zeichnen. Reihenfolge von unten nach oben: Hintergrund, Gitter, Kerzen und Indikatoren, Zeichnungen,
   * Fadenkreuz, Griffe. drawingsChanged ohne type: nur die Zeichnungen, der Chart darunter bleibt stehen.
   */
  paint(type, drawingsChanged = false) {
    if (this._state === null) {
      return;
    }

    const drawings = this._state.drawings();
    const drawingsOnly = type <= InvalidationLevel.Cursor && drawingsChanged && drawings !== null;
    if (type === InvalidationLevel.None && !drawingsOnly) {
      return;
    }

    if (type > InvalidationLevel.Cursor) {
      this.recalculatePriceScales();
    }

    if (type !== InvalidationLevel.None) {
      this._leftPriceAxisWidget?.paint(type);
      this._rightPriceAxisWidget?.paint(type);
    }

    const canvasOptions = {
      colorSpace: this._chart.options().layout.colorSpace,
    };

    if (type > InvalidationLevel.Cursor || drawingsOnly) {
      this._canvasBinding.applySuggestedBitmapSize();
      const target = tryCreateCanvasRenderingTarget2D(this._canvasBinding, canvasOptions);
      if (target !== null) {
        const canvas = this._canvasBinding.canvasElement;
        if (!drawingsOnly) {
          this._drawChart(target);
          this._underlay.invalidate();
        } else if (!this._underlay.restore(canvas, canvasOptions)) {
          this._drawChart(target);
          this._underlay.capture(canvas, canvasOptions);
        }
        this._drawDrawings(target, drawings?.paint);
      }
    }

    this._topCanvasBinding.applySuggestedBitmapSize();
    const topTarget = tryCreateCanvasRenderingTarget2D(this._topCanvasBinding, canvasOptions);
    if (topTarget !== null) {
      topTarget.useBitmapCoordinateSpace(({ context: ctx, bitmapSize }) => {
        ctx.clearRect(0, 0, bitmapSize.width, bitmapSize.height);
      });
      this._drawCrosshair(topTarget);
      this._drawSources(topTarget, sourceTopPaneViews);
      this._drawSources(topTarget, sourceLabelPaneViews);
      this._drawDrawings(topTarget, drawings?.paintTop);
    }
  }

  /** Alles unter den Zeichnungen. */
  _drawChart(target) {
    target.useBitmapCoordinateSpace((scope) => {
      this._drawBackground(scope);
    });
    if (this._state) {
      this._drawSources(target, sourceBottomPaneViews);
      this._drawGrid(target);
      this._drawSources(target, sourcePaneViews);
      this._drawSources(target, sourceLabelPaneViews);
    }
  }

  _drawDrawings(target, paint) {
    if (paint === undefined || this._state === null) {
      return;
    }
    target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => guarded(ctx, () => paint(ctx, mediaSize)));
  }

  leftPriceAxisWidget() {
    return this._leftPriceAxisWidget;
  }

  rightPriceAxisWidget() {
    return this._rightPriceAxisWidget;
  }

  drawAdditionalSources(target, paneViewsGetter) {
    this._drawSources(target, paneViewsGetter);
  }

  _onStateDestroyed() {
    if (this._state !== null) {
      this._state.onDestroyed().unsubscribeAll(this);
    }

    this._state = null;
  }

  _fireClickedDelegate(event) {
    this._fireMouseClickDelegate(this._clicked, event);
  }

  _fireMouseClickDelegate(delegate, event) {
    const x = event.localX;
    const y = event.localY;
    if (delegate.hasListeners()) {
      delegate.fire(this._model().timeScale().coordinateToIndex(x), { x, y }, event);
    }
  }

  _drawBackground({ context: ctx, bitmapSize }) {
    const { width, height } = bitmapSize;
    const model = this._model();
    const topColor = model.backgroundTopColor();
    const bottomColor = model.backgroundBottomColor();

    if (topColor === bottomColor) {
      clearRect(ctx, 0, 0, width, height, bottomColor);
    } else {
      clearRectWithGradient(ctx, 0, 0, width, height, topColor, bottomColor);
    }
  }

  _drawGrid(target) {
    const state = ensureNotNull(this._state);
    const paneView = state.grid().paneView();
    const renderer = paneView.renderer(state);

    if (renderer !== null) {
      renderer.draw(target, false);
    }
  }

  _drawCrosshair(target) {
    this._drawSourceImpl(target, sourcePaneViews, drawForeground, this._model().crosshairSource());
  }

  _drawSources(target, paneViewsGetter) {
    const state = ensureNotNull(this._state);
    const hoveredSplitSource = paneViewsGetter === sourcePaneViews ? this._hoveredSplitSource() : null;
    const hoveredSplitViews = hoveredSplitSource === null ? null : this._hoveredSplitSourcePaneViews(hoveredSplitSource, state);

    const panePrimitives = state.primitives();
    if (hoveredSplitViews === null || hoveredSplitSource === null) {
      const sources = state.orderedSourcesForRendering();
      this._drawSourceGroup(target, paneViewsGetter, drawBackground, panePrimitives, sources);
      this._drawSourceGroup(target, paneViewsGetter, drawForeground, panePrimitives, sources);

      return;
    }

    const sources = state.orderedSources();
    const sourcePaneViewsOverride = (source) =>
      source === hoveredSplitSource ? hoveredSplitViews.normalPaneViews : undefined;
    this._drawSourceGroup(target, paneViewsGetter, drawBackground, panePrimitives, sources, sourcePaneViewsOverride);
    this._drawSourceGroup(target, paneViewsGetter, drawForeground, panePrimitives, sources, sourcePaneViewsOverride);

    this._drawSourceImpl(target, paneViewsGetter, drawBackground, hoveredSplitSource, hoveredSplitViews.topPaneViews);
    this._drawSourceImpl(target, paneViewsGetter, drawForeground, hoveredSplitSource, hoveredSplitViews.topPaneViews);
  }

  _drawSourceGroup(
    target,
    paneViewsGetter,
    drawFn,
    panePrimitives,
    sources,
    sourcePaneViewsOverride
  ) {
    for (const panePrimitive of panePrimitives) {
      this._drawSourceImpl(target, paneViewsGetter, drawFn, panePrimitive);
    }

    if (sourcePaneViewsOverride === undefined) {
      for (const source of sources) {
        this._drawSourceImpl(target, paneViewsGetter, drawFn, source);
      }
      return;
    }

    for (const source of sources) {
      this._drawSourceImpl(target, paneViewsGetter, drawFn, source, sourcePaneViewsOverride(source));
    }
  }

  _hoveredSplitSource() {
    const state = ensureNotNull(this._state);
    const hoveredSource = state.model().hoveredSource()?.source;

    if (
      !state.model().options().hoveredSeriesOnTop ||
      hoveredSource === undefined
    ) {
      return null;
    }

    for (const source of state.orderedSources()) {
      if (source === hoveredSource) {
        return source;
      }
    }

    return null;
  }

  _hoveredSplitSourcePaneViews(source, pane) {
    const hoveredPaneViews = source.paneViewsForHoveredSourceOnTop?.(pane) ?? null;
    if (hoveredPaneViews === null || hoveredPaneViews.topPaneViews.length === 0) {
      return null;
    }

    return hoveredPaneViews;
  }

  _drawSourceImpl(
    target,
    paneViewsGetter,
    drawFn,
    source,
    paneViewsOverride
  ) {
    const state = ensureNotNull(this._state);
    const hoveredSource = state.model().hoveredSource();
    const isHovered = hoveredSource !== null && hoveredSource.source === source;
    const objecId = hoveredSource !== null && isHovered && hoveredSource.object !== undefined
      ? hoveredSource.object.hitTestData
      : undefined;

    const drawRendererFn = (renderer) => drawFn(renderer, target, isHovered, objecId);
    if (paneViewsOverride === undefined) {
      drawSourceViews(paneViewsGetter, drawRendererFn, source, state);
    } else {
      drawPaneViews(paneViewsOverride, drawRendererFn, state);
    }
  }

  _recreatePriceAxisWidgets() {
    if (this._state === null) {
      return;
    }
    const chart = this._chart;
    const leftAxisVisible = this._state.leftPriceScale().options().visible;
    const rightAxisVisible = this._state.rightPriceScale().options().visible;
    if (!leftAxisVisible && this._leftPriceAxisWidget !== null) {
      this._leftAxisCell.removeChild(this._leftPriceAxisWidget.getElement());
      this._leftPriceAxisWidget.destroy();
      this._leftPriceAxisWidget = null;
    }
    if (!rightAxisVisible && this._rightPriceAxisWidget !== null) {
      this._rightAxisCell.removeChild(this._rightPriceAxisWidget.getElement());
      this._rightPriceAxisWidget.destroy();
      this._rightPriceAxisWidget = null;
    }
    const rendererOptionsProvider = chart.model().rendererOptionsProvider();
    if (leftAxisVisible && this._leftPriceAxisWidget === null) {
      this._leftPriceAxisWidget = new PriceAxisWidget(this, chart.options(), rendererOptionsProvider, 'left');
      this._leftAxisCell.appendChild(this._leftPriceAxisWidget.getElement());
    }
    if (rightAxisVisible && this._rightPriceAxisWidget === null) {
      this._rightPriceAxisWidget = new PriceAxisWidget(this, chart.options(), rendererOptionsProvider, 'right');
      this._rightAxisCell.appendChild(this._rightPriceAxisWidget.getElement());
    }
  }

  _preventScroll(event) {
    return event.isTouch && this._longTap || this._startTrackPoint !== null;
  }

  _setCrosshairPosition(x, y, event) {
    x = Math.max(0, Math.min(x, this._size.width - 1));
    y = Math.max(0, Math.min(y, this._size.height - 1));

    this._model().setAndSaveCurrentPosition(x, y, event, ensureNotNull(this._state));
  }

  _clearCrosshairPosition() {
    this._model().clearCurrentPosition();
  }

  _tryExitTrackingMode() {
    if (this._exitTrackingModeOnNextTry) {
      this._startTrackPoint = null;
      this._clearCrosshairPosition();
    }
  }

  _startTrackingMode(startTrackPoint, crossHairPosition, event) {
    this._startTrackPoint = startTrackPoint;
    this._exitTrackingModeOnNextTry = false;
    this._setCrosshairPosition(crossHairPosition.x, crossHairPosition.y, event);
    const crosshair = this._model().crosshairSource();
    this._initCrosshairPosition = { x: crosshair.appliedX(), y: crosshair.appliedY() };
  }

  _model() {
    return this._chart.model();
  }

  _endScroll(event) {
    if (!this._isScrolling) {
      return;
    }

    const model = this._model();
    const state = this.state();

    model.endScrollPrice(state, state.defaultPriceScale());

    this._startScrollingPos = null;
    this._isScrolling = false;
    model.endScrollTime();

    if (this._scrollXAnimation !== null) {
      const startAnimationTime = performance.now();
      const timeScale = model.timeScale();

      this._scrollXAnimation.start(timeScale.rightOffset(), startAnimationTime);

      if (!this._scrollXAnimation.finished(startAnimationTime)) {
        model.setTimeScaleAnimation(this._scrollXAnimation);
      }
    }
  }

  _onMouseEvent() {
    this._startTrackPoint = null;
  }

  _mouseTouchDownEvent() {
    if (!this._state) {
      return;
    }

    this._model().stopTimeScaleAnimation();

    if (document.activeElement !== document.body && document.activeElement !== document.documentElement) {
      // If any focusable element except the page itself is focused, remove the focus
      ensureNotNull(document.activeElement).blur();
    } else {
      // Clear selection
      const selection = document.getSelection();
      if (selection !== null) {
        selection.removeAllRanges();
      }
    }

    const priceScale = this._state.defaultPriceScale();

    if (priceScale.isEmpty() || this._model().timeScale().isEmpty()) {
      return;
    }
  }

  _pressedMouseTouchMoveEvent(event) {
    if (this._state === null) {
      return;
    }

    const model = this._model();
    const timeScale = model.timeScale();

    if (timeScale.isEmpty()) {
      return;
    }

    const chartOptions = this._chart.options();
    const scrollOptions = chartOptions['handleScroll'];
    const kineticScrollOptions = chartOptions.kineticScroll;
    if (
      (!scrollOptions.pressedMouseMove || event.isTouch) &&
      (!scrollOptions.horzTouchDrag && !scrollOptions.vertTouchDrag || !event.isTouch)
    ) {
      return;
    }

    const priceScale = this._state.defaultPriceScale();

    const now = performance.now();

    if (this._startScrollingPos === null && !this._preventScroll(event)) {
      this._startScrollingPos = {
        x: event.clientX,
        y: event.clientY,
        timestamp: now,
        localX: event.localX,
        localY: event.localY,
      };
    }

    if (
      this._startScrollingPos !== null &&
      !this._isScrolling &&
      (this._startScrollingPos.x !== event.clientX || this._startScrollingPos.y !== event.clientY)
    ) {
      if (event.isTouch && kineticScrollOptions.touch || !event.isTouch && kineticScrollOptions.mouse) {
        const barSpacing = timeScale.barSpacing();
        this._scrollXAnimation = new KineticAnimation(
          KineticScrollConstants.MinScrollSpeed / barSpacing,
          KineticScrollConstants.MaxScrollSpeed / barSpacing,
          KineticScrollConstants.DumpingCoeff,
          KineticScrollConstants.ScrollMinMove / barSpacing
        );
        this._scrollXAnimation.addPosition(timeScale.kineticScrollPosition(), this._startScrollingPos.timestamp);
      } else {
        this._scrollXAnimation = null;
      }

      if (!priceScale.isEmpty()) {
        model.startScrollPrice(this._state, priceScale, event.localY);
      }

      model.startScrollTime(event.localX);
      this._isScrolling = true;
    }

    if (this._isScrolling) {
      // this allows scrolling not default price scales
      if (!priceScale.isEmpty()) {
        model.scrollPriceTo(this._state, priceScale, event.localY);
      }

      model.scrollTimeTo(event.localX);
      if (this._scrollXAnimation !== null) {
        this._scrollXAnimation.addPosition(timeScale.kineticScrollPosition(), now);
      }
    }
  }

  _canvasSuggestedBitmapSizeChangedHandler = () => {
    if (this._isSettingSize || this._state === null) {
      return;
    }

    this._model().lightUpdate();
  };

  _topCanvasSuggestedBitmapSizeChangedHandler = () => {
    if (this._isSettingSize || this._state === null) {
      return;
    }

    this._model().lightUpdate();
  };
}
