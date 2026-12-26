// bxai-Chart. Grundlage: Lightweight Charts™ 5.3.0 © TradingView, Inc. (Apache 2.0, siehe LICENSE und NOTICE), geändert für bxai.one
import { bindCanvasElementBitmapSizeTo } from '../canvas/index.js';

import { ensureNotNull } from '../helpers/assertions.js';

export function createBoundCanvas(parentElement, size) {
  const doc = ensureNotNull(parentElement.ownerDocument);
  const canvas = doc.createElement('canvas');
  parentElement.appendChild(canvas);

  const binding = bindCanvasElementBitmapSizeTo(canvas, {
    type: 'device-pixel-content-box',
    options: {
      allowResizeObserver: true,
    },
    transform: (bitmapSize, canvasElementClientSize) => ({
      width: Math.max(bitmapSize.width, canvasElementClientSize.width),
      height: Math.max(bitmapSize.height, canvasElementClientSize.height),
    }),
  });
  binding.resizeCanvasElement(size);
  return binding;
}

export function releaseCanvas(canvas) {
  // This function fixes the iOS Safari error "Total canvas memory use exceeds the maximum limit".
  // Seems that iOS Safari stores canvas elements for some additional time internally.
  // So if we create/destroy a lot of canvas elements in a short period of time we can get this error.
  // We resize the canvas to 1x1 pixels to force it to release memmory resources.
  canvas.width = 1;
  canvas.height = 1;
  canvas.getContext('2d')?.clearRect(0, 0, 1, 1);
}
