// bxai-Chart. Grundlage: fancy-canvas 2.1.0 (TradingView, MIT, siehe NOTICE), neu geschrieben für bxai.one
import { DevicePixelRatioObservable } from './pixel-ratio.js';
import { equalSizes, size } from './size.js';

/**
 * Hält die Auflösung eines Canvas passend zu seiner Größe auf dem Bildschirm (scharf auf jedem Display). Die neue
 * Größe wird erst nur vorgeschlagen; übernommen wird sie beim nächsten Zeichnen (applySuggestedBitmapSize), weil
 * ein Canvas beim Ändern der Größe leer wird.
 */
class BitmapSizeBinding {
  _bitmapSizeChangedListeners = [];
  _suggestedBitmapSize = null;
  _suggestedBitmapSizeChangedListeners = [];
  _pixelRatio = null; // Weg 1: devicePixelRatio beobachten (Safari)
  _resizeObserver = null; // Weg 2: ResizeObserver mit device-pixel-content-box (Chrome, Edge, Firefox)

  constructor(canvasElement, transformBitmapSize, options) {
    this._canvasElement = canvasElement;
    this._canvasElementClientSize = size({
      width: canvasElement.clientWidth,
      height: canvasElement.clientHeight,
    });
    this._transformBitmapSize = transformBitmapSize ?? ((bitmapSize) => bitmapSize);
    this._allowResizeObserver = options?.allowResizeObserver ?? true;
    this._chooseAndInitObserver();
  }

  dispose() {
    if (this._canvasElement === null) {
      throw new Error('Object is disposed');
    }
    this._resizeObserver?.disconnect();
    this._resizeObserver = null;
    this._pixelRatio?.dispose();
    this._pixelRatio = null;
    this._suggestedBitmapSizeChangedListeners.length = 0;
    this._bitmapSizeChangedListeners.length = 0;
    this._canvasElement = null;
  }

  get canvasElement() {
    if (this._canvasElement === null) {
      throw new Error('Object is disposed');
    }
    return this._canvasElement;
  }

  get canvasElementClientSize() {
    return this._canvasElementClientSize;
  }

  get bitmapSize() {
    return size({ width: this.canvasElement.width, height: this.canvasElement.height });
  }

  get suggestedBitmapSize() {
    return this._suggestedBitmapSize;
  }

  /** Größe des Canvas in CSS-Pixeln setzen. */
  resizeCanvasElement(clientSize) {
    this._canvasElementClientSize = size(clientSize);
    this.canvasElement.style.width = `${clientSize.width}px`;
    this.canvasElement.style.height = `${clientSize.height}px`;
    this._invalidateBitmapSize();
  }

  subscribeBitmapSizeChanged(listener) {
    this._bitmapSizeChangedListeners.push(listener);
  }

  unsubscribeBitmapSizeChanged(listener) {
    this._bitmapSizeChangedListeners = this._bitmapSizeChangedListeners.filter((l) => l !== listener);
  }

  subscribeSuggestedBitmapSizeChanged(listener) {
    this._suggestedBitmapSizeChangedListeners.push(listener);
  }

  unsubscribeSuggestedBitmapSizeChanged(listener) {
    this._suggestedBitmapSizeChangedListeners = this._suggestedBitmapSizeChangedListeners.filter((l) => l !== listener);
  }

  applySuggestedBitmapSize() {
    if (this._suggestedBitmapSize === null) {
      return;
    }
    const oldSuggestedSize = this._suggestedBitmapSize;
    this._suggestedBitmapSize = null;
    this._resizeBitmap(oldSuggestedSize);
    this._emit(this._suggestedBitmapSizeChangedListeners, oldSuggestedSize, this._suggestedBitmapSize);
  }

  _resizeBitmap(newSize) {
    const oldSize = this.bitmapSize;
    if (equalSizes(oldSize, newSize)) {
      return;
    }
    this.canvasElement.width = newSize.width;
    this.canvasElement.height = newSize.height;
    this._emit(this._bitmapSizeChangedListeners, oldSize, newSize);
  }

  _suggestNewBitmapSize(newSize) {
    const oldSuggestedSize = this._suggestedBitmapSize;
    const finalNewSize = size(this._transformBitmapSize(newSize, this._canvasElementClientSize));
    const newSuggestedSize = equalSizes(this.bitmapSize, finalNewSize) ? null : finalNewSize;
    if (oldSuggestedSize === null && newSuggestedSize === null) {
      return;
    }
    if (oldSuggestedSize !== null && newSuggestedSize !== null && equalSizes(oldSuggestedSize, newSuggestedSize)) {
      return;
    }
    this._suggestedBitmapSize = newSuggestedSize;
    this._emit(this._suggestedBitmapSizeChangedListeners, oldSuggestedSize, newSuggestedSize);
  }

  _emit(listeners, oldSize, newSize) {
    for (const listener of [...listeners]) listener.call(this, oldSize, newSize);
  }

  _chooseAndInitObserver() {
    if (!this._allowResizeObserver) {
      this._initPixelRatio();
      return;
    }
    isDevicePixelContentBoxSupported().then((isSupported) => (isSupported ? this._initResizeObserver() : this._initPixelRatio()));
  }

  _initPixelRatio() {
    if (this._canvasElement === null) {
      return; // inzwischen abgebaut
    }
    const win = this._canvasElement.ownerDocument.defaultView;
    if (win === null) {
      throw new Error('No window is associated with the canvas');
    }
    this._pixelRatio = new DevicePixelRatioObservable(win);
    this._pixelRatio.subscribe(() => this._invalidateBitmapSize());
    this._invalidateBitmapSize();
  }

  _invalidateBitmapSize() {
    if (this._canvasElement === null) {
      return; // inzwischen abgebaut
    }
    const win = this._canvasElement.ownerDocument.defaultView;
    if (win === null) {
      return;
    }
    const ratio = this._pixelRatio?.value ?? win.devicePixelRatio;
    const rect = this._canvasElement.getClientRects()[0];
    this._suggestNewBitmapSize(rect !== undefined
      ? predictedBitmapSize(rect, ratio)
      : size({
        width: this._canvasElementClientSize.width * ratio,
        height: this._canvasElementClientSize.height * ratio,
      }));
  }

  _initResizeObserver() {
    if (this._canvasElement === null) {
      return; // inzwischen abgebaut
    }
    this._resizeObserver = new ResizeObserver((entries) => {
      const entrySize = entries.find((entry) => entry.target === this._canvasElement)?.devicePixelContentBoxSize?.[0];
      if (!entrySize) {
        return;
      }
      this._suggestNewBitmapSize(size({ width: entrySize.inlineSize, height: entrySize.blockSize }));
    });
    this._resizeObserver.observe(this._canvasElement, { box: 'device-pixel-content-box' });
  }
}

export function bindTo(canvasElement, target) {
  if (target.type === 'device-pixel-content-box') {
    return new BitmapSizeBinding(canvasElement, target.transform, target.options);
  }
  throw new Error('Unsupported binding target');
}

function isDevicePixelContentBoxSupported() {
  return new Promise((resolve) => {
    const ro = new ResizeObserver((entries) => {
      resolve(entries.every((entry) => 'devicePixelContentBoxSize' in entry));
      ro.disconnect();
    });
    ro.observe(document.body, { box: 'device-pixel-content-box' });
  }).catch(() => false);
}

function predictedBitmapSize(rect, ratio) {
  return size({
    width: Math.round(rect.left * ratio + rect.width * ratio) - Math.round(rect.left * ratio),
    height: Math.round(rect.top * ratio + rect.height * ratio) - Math.round(rect.top * ratio),
  });
}
