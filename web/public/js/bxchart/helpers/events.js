// bxai-Chart. Grundlage: Lightweight Charts™ 5.3.0 © TradingView, Inc. (Apache 2.0, siehe LICENSE und NOTICE), geändert für bxai.one
import { isChrome } from './browsers.js';
import { MouseEventButton } from './mouse-buttons.js';

export function preventScrollByWheelClick(el) {
  if (!isChrome()) {
    return;
  }

  el.addEventListener('mousedown', (e) => {
    if (e.button === MouseEventButton.Middle) {
      // prevent incorrect scrolling event
      e.preventDefault();
      return false;
    }
    return undefined;
  });
}
