// bxai-Chart. Grundlage: Lightweight Charts™ 5.3.0 © TradingView, Inc. (Apache 2.0, siehe LICENSE und NOTICE), geändert für bxai.one
export function drawBackground(
  renderer,
  target,
  isHovered,
  hitTestData
) {
  if (renderer.drawBackground) {
    renderer.drawBackground(target, isHovered, hitTestData);
  }
}

export function drawForeground(
  renderer,
  target,
  isHovered,
  hitTestData
) {
  renderer.draw(target, isHovered, hitTestData);
}

export function drawSourceViews(
  paneViewsGetter,
  drawRendererFn,
  source,
  pane
) {
  const views = paneViewsGetter(source, pane);
  drawPaneViews(views, drawRendererFn, pane);
}

export function drawPaneViews(
  views,
  drawRendererFn,
  pane
) {
  for (const view of views) {
    const renderer = view.renderer(pane);
    if (renderer !== null) {
      drawRendererFn(renderer);
    }
  }
}
