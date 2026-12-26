// bxai-Chart. Grundlage: Lightweight Charts™ 5.3.0 © TradingView, Inc. (Apache 2.0, siehe LICENSE und NOTICE), geändert für bxai.one
import { isRunningOnClientSide } from '../../helpers/is-running-on-client-side.js';

import { TrackingModeExitMode } from '../../model/chart-model.js';

import { crosshairOptionsDefaults } from './crosshair-options-defaults.js';
import { gridOptionsDefaults } from './grid-options-defaults.js';
import { layoutOptionsDefaults } from './layout-options-defaults.js';
import { priceScaleOptionsDefaults } from './price-scale-options-defaults.js';
import { timeScaleOptionsDefaults } from './time-scale-options-defaults.js';

export function chartOptionsDefaults() {
  return {
    addDefaultPane: true,
    hoveredSeriesOnTop: true,
    width: 0,
    height: 0,
    autoSize: false,
    layout: layoutOptionsDefaults,
    crosshair: crosshairOptionsDefaults,
    grid: gridOptionsDefaults,
    overlayPriceScales: {
      ...priceScaleOptionsDefaults,
    },
    leftPriceScale: {
      ...priceScaleOptionsDefaults,
      visible: false,
    },
    rightPriceScale: {
      ...priceScaleOptionsDefaults,
      visible: true,
    },
    defaultVisiblePriceScaleId: 'right',
    timeScale: timeScaleOptionsDefaults,
    localization: {
      locale: isRunningOnClientSide ? navigator.language : '',
      dateFormat: 'dd MMM \'yy',
    },
    handleScroll: {
      mouseWheel: true,
      pressedMouseMove: true,
      horzTouchDrag: true,
      vertTouchDrag: true,
    },
    handleScale: {
      axisPressedMouseMove: {
        time: true,
        price: true,
      },
      axisDoubleClickReset: {
        time: true,
        price: true,
      },
      mouseWheel: true,
      pinch: true,
    },
    kineticScroll: {
      mouse: false,
      touch: true,
    },
    trackingMode: {
      exitMode: TrackingModeExitMode.OnNextTap,
    },
  };
}
