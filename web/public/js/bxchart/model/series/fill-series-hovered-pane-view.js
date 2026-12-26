// bxai-Chart. Grundlage: Lightweight Charts™ 5.3.0 © TradingView, Inc. (Apache 2.0, siehe LICENSE und NOTICE), geändert für bxai.one
export class FillSeriesCompositeRenderer {
  constructor(
    fillRenderer,
    lineRenderer,
    shouldDrawLine,
    shouldDrawLineOnTop
  ) {
    this._fillRenderer = fillRenderer;
    this._lineRenderer = lineRenderer;
    this._shouldDrawLine = shouldDrawLine;
    this._shouldDrawLineOnTop = shouldDrawLineOnTop;
  }

  draw(target, isHovered, hitTestData) {
    this._fillRenderer.draw(target, isHovered, hitTestData);
    if (this._shouldDrawLine() && (!isHovered || !this._shouldDrawLineOnTop())) {
      this._lineRenderer.draw(target, isHovered, hitTestData);
    }
  }
}

export class FillSeriesLinePaneView {
  constructor(lineRenderer, shouldRender) {
    this._lineRenderer = lineRenderer;
    this._shouldRender = shouldRender;
  }

  renderer() {
    return this._shouldRender() ? this._lineRenderer : null;
  }
}
