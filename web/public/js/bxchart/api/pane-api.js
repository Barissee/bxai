// bxai-Chart. Grundlage: Lightweight Charts™ 5.3.0 © TradingView, Inc. (Apache 2.0, siehe LICENSE und NOTICE), geändert für bxai.one
import { SeparatorConstants } from '../gui/pane-separator.js';

import { assert } from '../helpers/assertions.js';

import { PriceScaleApi } from './price-scale-api.js';

export class PaneApi {
  constructor(
    chartWidget,
    seriesApiGetter,
    pane,
    chartApi
  ) {
    this._chartWidget = chartWidget;
    this._pane = pane;
    this._seriesApiGetter = seriesApiGetter;
    this._chartApi = chartApi;
  }

  getHeight() {
    return this._pane.height();
  }

  /** Oberkante des Bereichs im Chart in Pixeln (gerechnet, ohne den Browser neu messen zu lassen). */
  getTop() {
    const panes = this._chartWidget.model().panes();
    let top = 0;
    for (const pane of panes) {
      if (pane === this._pane) {
        break;
      }
      top += pane.height() + SeparatorConstants.SeparatorHeight;
    }
    return top;
  }

  setHeight(height) {
    const chartModel = this._chartWidget.model();
    const paneIndex = chartModel.getPaneIndex(this._pane);
    chartModel.changePanesHeight(paneIndex, height);
  }

  getStretchFactor() {
    return this._pane.stretchFactor();
  }

  setStretchFactor(stretchFactor) {
    this._pane.setStretchFactor(stretchFactor);
    this._chartWidget.model().fullUpdate();
  }

  paneIndex() {
    return this._chartWidget.model().getPaneIndex(this._pane);
  }

  moveTo(paneIndex) {
    const currentIndex = this.paneIndex();

    if (currentIndex === paneIndex) {
      return;
    }

    assert(paneIndex >= 0 && paneIndex < this._chartWidget.paneWidgets().length, 'Invalid pane index');

    this._chartWidget.model().movePane(currentIndex, paneIndex);
  }

  getSeries() {
    return this._pane.series().map((source) => this._seriesApiGetter(source)) ?? [];
  }

  getHTMLElement() {
    const widgets = this._chartWidget.paneWidgets();
    if (!widgets || widgets.length === 0 || !widgets[this.paneIndex()]) {
      return null;
    }
    return widgets[this.paneIndex()].getElement();
  }

  /**
   * Zeichnungen fest in diesen Bereich einbauen. Sie werden mit den Kerzen in dasselbe Bild gemalt.
   * layer (null = keine):
   *   update()          der Chart hat neu gerechnet, die Achsen stehen fest, gleich wird gezeichnet
   *   paint(ctx, size)  über Kerzen und Indikatoren, unter dem Fadenkreuz (CSS-Pixel, 0/0 = links oben im Bereich)
   *   paintTop(ctx, size) über dem Fadenkreuz, z. B. Griffe
   * Ergebnis: Funktion, die nur die Zeichnungen neu malt (im nächsten Bild; Kerzen und Achsen bleiben stehen).
   */
  setDrawings(layer) {
    const model = this._chartWidget.model();
    this._pane.setDrawings(layer);
    model.lightUpdate();
    return () => model.drawingsUpdate();
  }

  attachPrimitive(primitive) {
    this._pane.attachPrimitive(primitive);
    if (primitive.attached) {
      primitive.attached({
        chart: this._chartApi,
        requestUpdate: () => this._pane.model().fullUpdate(),
      });
    }
  }

  detachPrimitive(primitive) {
    this._pane.detachPrimitive(primitive);
  }

  priceScale(priceScaleId) {
    const priceScale = this._pane.priceScaleById(priceScaleId);
    if (priceScale === null) {
      throw new Error(`Cannot find price scale with id: ${priceScaleId}`);
    }
    return new PriceScaleApi(this._chartWidget, priceScaleId, this.paneIndex());
  }

  setPreserveEmptyPane(preserve) {
    this._pane.setPreserveEmptyPane(preserve);
  }

  preserveEmptyPane() {
    return this._pane.preserveEmptyPane();
  }

  addCustomSeries(
    customPaneView,
    options = {},
    paneIndex = 0
  ) {
    return this._chartApi.addCustomSeries(customPaneView, options, paneIndex);
  }

  addSeries(
  definition,
  options = {}
  ) {
    return this._chartApi.addSeries(definition, options, this.paneIndex());
  }
}
