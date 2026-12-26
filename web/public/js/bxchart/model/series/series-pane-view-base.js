// bxai-Chart. Grundlage: Lightweight Charts™ 5.3.0 © TradingView, Inc. (Apache 2.0, siehe LICENSE und NOTICE), geändert für bxai.one
import { visibleTimedValues } from '../time-data.js';

export class SeriesPaneViewBase {
  _invalidated = true;
  _dataInvalidated = true;
  _optionsInvalidated = true;
  _items = [];
  _itemRows = null; // Zeilen zu _items beim letzten Aufbau (gleiche Reihenfolge)
  _changedFrom = 0; // ab dieser Zeile hat sich seit dem letzten Aufbau etwas geändert
  _itemsVisibleRange = null;
  _lastConflationKey = -1;

  constructor(series, model, extendedVisibleRange) {
    this._series = series;
    this._model = model;
    this._extendedVisibleRange = extendedVisibleRange;
  }

  /** tailOnly (bei 'data'): nur die letzte Zeile ist neu oder anders, siehe DataLayer._getUpdateResponse. */
  update(updateType, tailOnly = false) {
    this._invalidated = true;
    if (updateType === 'data') {
      this._dataInvalidated = true;
      this._changedFrom = tailOnly ? Math.min(this._changedFrom, Math.max(0, this._series.bars().size() - 1)) : 0;
    }
    if (updateType === 'options') {
      this._optionsInvalidated = true;
    }
  }

  renderer() {
    if (!this._series.visible()) {
      return null;
    }

    this._makeValid();

    return this._itemsVisibleRange === null ? null : this._renderer;
  }

  hitTest(x, y) {
    if (!this._series.visible()) {
      return null;
    }

    this._makeValid();
    if (this._itemsVisibleRange === null) {
      return null;
    }

    return this._hitTestImpl(x, y);
  }

  _hitTestImpl(x, y) {
    return null;
  }

  /**
   * Zeichen-Elemente aller Zeilen (Kerzen, Linienpunkte) aufbauen. Bei einem Live-Kurs entsteht nur das letzte neu,
   * sonst behalten unveränderte Zeilen an derselben Stelle der Zeitachse ihr Element (1 Minute: bis 40.000 je
   * Serie – alle bei jedem Kurs neu anzulegen ruckelt auf dem Handy dauerhaft).
   */
  _itemsFromRows(rows, create) {
    const oldRows = this._itemRows, oldItems = this._items;
    const from = Math.min(this._changedFrom, oldItems.length, rows.length);
    this._changedFrom = Infinity;
    if (from > 0 && oldRows !== null) {
      oldItems.length = from;
      oldRows.length = from;
      for (let i = from; i < rows.length; i++) {
        oldRows.push(rows[i]);
        oldItems.push(create(rows[i]));
      }
      return oldItems;
    }
    const items = new Array(rows.length);
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const old = oldRows !== null && oldRows[i] === row ? oldItems[i] : undefined;
      items[i] = old !== undefined && old.time === row.index ? old : create(row);
    }
    this._itemRows = rows.slice();
    return items;
  }

  _updateOptions() {
    const colorer = this._series.barColorer();
    const rows = this._series.conflatedBars() === this._series.bars() ? this._itemRows : null;
    this._items = this._items.map((item, i) => ({
      ...item,
      ...colorer.barStyle(item.time, rows !== null ? { value: rows[i] } : undefined),
    }));
  }

  _clearVisibleRange() {
    this._itemsVisibleRange = null;
  }

  _makeValid() {
    // If the conflation setting or factor changed (due to zoom/barSpacing),
    // we must rebuild raw items from series data.
    const timeScale = this._model.timeScale();
    const conflationEnabled = timeScale.options().enableConflation;
    const currentConflationKey = conflationEnabled ? timeScale.conflationFactor() : 0;
    if (currentConflationKey !== this._lastConflationKey) {
      this._dataInvalidated = true;
      this._changedFrom = 0;
      this._lastConflationKey = currentConflationKey;
    }

    if (this._dataInvalidated) {
      if (conflationEnabled) {
        this._changedFrom = 0; // zusammengefasste Kerzen haben andere Zeilen als die Serie
      }
      this._fillRawPoints();
      this._dataInvalidated = false;
    }

    if (this._optionsInvalidated) {
      this._updateOptions();
      this._optionsInvalidated = false;
    }

    if (this._invalidated) {
      this._makeValidImpl();
      this._invalidated = false;
    }
  }

  _makeValidImpl() {
    const priceScale = this._series.priceScale();
    const timeScale = this._model.timeScale();

    this._clearVisibleRange();

    if (timeScale.isEmpty() || priceScale.isEmpty()) {
      return;
    }

    const visibleBars = timeScale.visibleStrictRange();
    if (visibleBars === null) {
      return;
    }

    if (this._series.bars().size() === 0) {
      return;
    }

    const firstValue = this._series.firstValue();
    if (firstValue === null) {
      return;
    }

    this._itemsVisibleRange = visibleTimedValues(this._items, visibleBars, this._extendedVisibleRange);
    this._convertToCoordinates(priceScale, timeScale, firstValue.value);

    this._prepareRendererData();
  }
}
