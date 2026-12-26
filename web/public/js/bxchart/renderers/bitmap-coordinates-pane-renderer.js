// bxai-Chart. Grundlage: Lightweight Charts™ 5.3.0 © TradingView, Inc. (Apache 2.0, siehe LICENSE und NOTICE), geändert für bxai.one
export class BitmapCoordinatesPaneRenderer {
  draw(target, isHovered, hitTestData) {
    target.useBitmapCoordinateSpace(
      (scope) => this._drawImpl(scope, isHovered, hitTestData)
    );
  }

  // public drawBackground(target: CanvasRenderingTarget2D, isHovered: boolean, hitTestData?: unknown): void {
  // 	target.useBitmapCoordinateSpace(
  // 		(scope: BitmapCoordinatesRenderingScope) => this._drawBackgroundImpl(scope, isHovered, hitTestData)
  // 	);
  // }

  // protected _drawBackgroundImpl(renderingScope: BitmapCoordsRenderingScope, isHovered: boolean, hitTestData?: unknown): void {}
}
