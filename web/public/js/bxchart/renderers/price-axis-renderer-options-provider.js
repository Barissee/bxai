// bxai-Chart. Grundlage: Lightweight Charts™ 5.3.0 © TradingView, Inc. (Apache 2.0, siehe LICENSE und NOTICE), geändert für bxai.one
import { makeFont } from '../helpers/make-font.js';

const RendererConstants = {
  BorderSize: 1,
  TickLength: 5,
};

export class PriceAxisRendererOptionsProvider {
  _rendererOptions = {
    borderSize: RendererConstants.BorderSize,
    tickLength: RendererConstants.TickLength,
    fontSize: NaN,
    font: '',
    fontFamily: '',
    color: '',
    paneBackgroundColor: '',
    paddingBottom: 0,
    paddingInner: 0,
    paddingOuter: 0,
    paddingTop: 0,
    baselineOffset: 0,
  };

  constructor(chartModel) {
    this._chartModel = chartModel;
  }

  options() {
    const rendererOptions = this._rendererOptions;

    const currentFontSize = this._fontSize();
    const currentFontFamily = this._fontFamily();

    if (rendererOptions.fontSize !== currentFontSize || rendererOptions.fontFamily !== currentFontFamily) {
      rendererOptions.fontSize = currentFontSize;
      rendererOptions.fontFamily = currentFontFamily;
      rendererOptions.font = makeFont(currentFontSize, currentFontFamily);
      rendererOptions.paddingTop = 3.5 / 12 * currentFontSize; // 3,5 px bei Schriftgröße 12
      rendererOptions.paddingBottom = rendererOptions.paddingTop;
      rendererOptions.paddingInner = currentFontSize / 12 * rendererOptions.tickLength;
      rendererOptions.paddingOuter = currentFontSize / 12 * rendererOptions.tickLength;
      rendererOptions.baselineOffset = 0;
    }

    rendererOptions.color = this._textColor();
    rendererOptions.paneBackgroundColor = this._paneBackgroundColor();

    return this._rendererOptions;
  }

  _textColor() {
    return this._chartModel.options()['layout'].textColor;
  }

  _paneBackgroundColor() {
    return this._chartModel.backgroundTopColor();
  }

  _fontSize() {
    return this._chartModel.options()['layout'].fontSize;
  }

  _fontFamily() {
    return this._chartModel.options()['layout'].fontFamily;
  }
}
