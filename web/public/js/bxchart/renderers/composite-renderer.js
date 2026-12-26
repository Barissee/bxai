// bxai-Chart. Grundlage: Lightweight Charts™ 5.3.0 © TradingView, Inc. (Apache 2.0, siehe LICENSE und NOTICE), geändert für bxai.one
export class CompositeRenderer {
  _renderers = [];

  setRenderers(renderers) {
    this._renderers = renderers;
  }

  draw(target, isHovered, hitTestData) {
    this._renderers.forEach((r) => {
      r.draw(target, isHovered, hitTestData);
    });
  }
}
