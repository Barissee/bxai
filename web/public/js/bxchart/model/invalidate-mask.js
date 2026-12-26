// bxai-Chart. Grundlage: Lightweight Charts™ 5.3.0 © TradingView, Inc. (Apache 2.0, siehe LICENSE und NOTICE), geändert für bxai.one
export const InvalidationLevel = {
  None: 0,
  Cursor: 1,
  Light: 2,
  Full: 3,
};

function mergePaneInvalidation(beforeValue, newValue) {
  if (beforeValue === undefined) {
    return newValue;
  }
  const level = Math.max(beforeValue.level, newValue.level);
  const autoScale = beforeValue.autoScale || newValue.autoScale;
  return { level, autoScale };
}

export const TimeScaleInvalidationType = {
  FitContent: 0,
  ApplyRange: 1,
  ApplyBarSpacing: 2,
  ApplyRightOffset: 3,
  Reset: 4,
  Animation: 5,
  StopAnimation: 6,
};

export class InvalidateMask {
  _invalidatedPanes = new Map();
  _timeScaleInvalidations = [];
  _drawings = false;

  constructor(globalLevel) {
    this._globalLevel = globalLevel;
  }

  invalidatePane(paneIndex, invalidation) {
    const prevValue = this._invalidatedPanes.get(paneIndex);
    const newValue = mergePaneInvalidation(prevValue, invalidation);
    this._invalidatedPanes.set(paneIndex, newValue);
  }

  fullInvalidation() {
    return this._globalLevel;
  }

  invalidateForPane(paneIndex) {
    const paneInvalidation = this._invalidatedPanes.get(paneIndex);
    if (paneInvalidation === undefined) {
      return {
        level: this._globalLevel,
      };
    }
    return {
      level: Math.max(this._globalLevel, paneInvalidation.level),
      autoScale: paneInvalidation.autoScale,
    };
  }

  setFitContent() {
    this.stopTimeScaleAnimation();
    // modifies both bar spacing and right offset
    this._timeScaleInvalidations = [{ type: TimeScaleInvalidationType.FitContent }];
  }

  applyRange(range) {
    this.stopTimeScaleAnimation();
    // modifies both bar spacing and right offset
    this._timeScaleInvalidations = [{ type: TimeScaleInvalidationType.ApplyRange, value: range }];
  }

  setTimeScaleAnimation(animation) {
    this._removeTimeScaleAnimation();
    this._timeScaleInvalidations.push({ type: TimeScaleInvalidationType.Animation, value: animation });
  }

  stopTimeScaleAnimation() {
    this._removeTimeScaleAnimation();
    this._timeScaleInvalidations.push({ type: TimeScaleInvalidationType.StopAnimation });
  }

  resetTimeScale() {
    this.stopTimeScaleAnimation();
    // modifies both bar spacing and right offset
    this._timeScaleInvalidations = [{ type: TimeScaleInvalidationType.Reset }];
  }

  setBarSpacing(barSpacing) {
    this.stopTimeScaleAnimation();
    this._timeScaleInvalidations.push({ type: TimeScaleInvalidationType.ApplyBarSpacing, value: barSpacing });
  }

  setRightOffset(offset) {
    this.stopTimeScaleAnimation();
    this._timeScaleInvalidations.push({ type: TimeScaleInvalidationType.ApplyRightOffset, value: offset });
  }

  timeScaleInvalidations() {
    return this._timeScaleInvalidations;
  }

  drawingsChanged() {
    return this._drawings;
  }

  /** Verlangt nur neues Malen – keine andere Aufteilung, keine Änderung an Zeit- oder Preisskala. */
  isRepaintOnly() {
    if (this._globalLevel > InvalidationLevel.Light || this._timeScaleInvalidations.length !== 0) {
      return false;
    }
    for (const pane of this._invalidatedPanes.values()) {
      if (pane.level > InvalidationLevel.Light || pane.autoScale) {
        return false;
      }
    }
    return true;
  }

  merge(other) {
    for (const tsInvalidation of other._timeScaleInvalidations) {
      this._applyTimeScaleInvalidation(tsInvalidation);
    }

    this._globalLevel = Math.max(this._globalLevel, other._globalLevel);
    this._drawings ||= other._drawings;
    other._invalidatedPanes.forEach((invalidation, index) => {
      this.invalidatePane(index, invalidation);
    });
  }

  /** Nur die Zeichnungen haben sich geändert: Kerzen, Achsen und Zeitleiste bleiben, wie sie sind. */
  static drawings() {
    const mask = new InvalidateMask(InvalidationLevel.None);
    mask._drawings = true;
    return mask;
  }

  static light() {
    return new InvalidateMask(InvalidationLevel.Light);
  }

  static full() {
    return new InvalidateMask(InvalidationLevel.Full);
  }

  _applyTimeScaleInvalidation(invalidation) {
    switch (invalidation.type) {
      case TimeScaleInvalidationType.FitContent:
        this.setFitContent();
        break;
      case TimeScaleInvalidationType.ApplyRange:
        this.applyRange(invalidation.value);
        break;
      case TimeScaleInvalidationType.ApplyBarSpacing:
        this.setBarSpacing(invalidation.value);
        break;
      case TimeScaleInvalidationType.ApplyRightOffset:
        this.setRightOffset(invalidation.value);
        break;
      case TimeScaleInvalidationType.Reset:
        this.resetTimeScale();
        break;
      case TimeScaleInvalidationType.Animation:
        this.setTimeScaleAnimation(invalidation.value);
        break;
      case TimeScaleInvalidationType.StopAnimation:
        this._removeTimeScaleAnimation();
    }
  }

  _removeTimeScaleAnimation() {
    const index = this._timeScaleInvalidations.findIndex((inv) => inv.type === TimeScaleInvalidationType.Animation);
    if (index !== -1) {
      this._timeScaleInvalidations.splice(index, 1);
    }
  }
}
