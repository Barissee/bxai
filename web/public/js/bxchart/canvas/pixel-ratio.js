// bxai-Chart. Grundlage: fancy-canvas 2.1.0 (TradingView, MIT, siehe NOTICE), neu geschrieben für bxai.one
/** Beobachtet window.devicePixelRatio (Zoom im Browser, Fenster auf einen anderen Bildschirm gezogen). */
export class DevicePixelRatioObservable {
  _observers = [];
  _query = null;

  constructor(win) {
    this._window = win;
    this._listener = () => this._onResolutionChanged();
    this._install();
  }

  dispose() {
    this._uninstall();
    this._window = null;
  }

  get value() {
    return this._window.devicePixelRatio;
  }

  subscribe(next) {
    this._observers.push(next);
  }

  _install() {
    this._query = this._window.matchMedia(`all and (resolution: ${this._window.devicePixelRatio}dppx)`);
    this._query.addEventListener('change', this._listener);
  }

  _uninstall() {
    this._query?.removeEventListener('change', this._listener);
    this._query = null;
  }

  _onResolutionChanged() {
    for (const next of this._observers) next(this._window.devicePixelRatio);
    this._uninstall();
    this._install();
  }
}
