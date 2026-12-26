// bxai-Chart. Grundlage: Lightweight Charts™ 5.3.0 © TradingView, Inc. (Apache 2.0, siehe LICENSE und NOTICE), geändert für bxai.one
import { isRunningOnClientSide } from './is-running-on-client-side.js';

export function isFF() {
  if (!isRunningOnClientSide) {
    return false;
  }
  return window.navigator.userAgent.toLowerCase().indexOf('firefox') > -1;
}

export function isIOS() {
  if (!isRunningOnClientSide) {
    return false;
  }
  return /iPhone|iPad|iPod/.test(window.navigator.platform);
}

export function isChrome() {
  if (!isRunningOnClientSide) {
    return false;
  }
  return window.chrome !== undefined;
}

// Determine whether the browser is running on windows.
export function isWindows() {
  if (!isRunningOnClientSide) {
    return false;
  }
  // more accurate if available
  if (
    navigator?.userAgentData?.platform
  ) {
    return navigator.userAgentData.platform === 'Windows';
  }
  return navigator.userAgent.toLowerCase().indexOf('win') >= 0;
}

// Determine whether the browser is Chromium based.
export function isChromiumBased() {
  if (!isRunningOnClientSide) {
    return false;
  }
  if (!navigator.userAgentData || !Array.isArray(navigator.userAgentData.brands)) { return false; }
  return navigator.userAgentData.brands.some(
    (brand) => {
      return brand.brand.includes('Chromium');
    }
  );
}
