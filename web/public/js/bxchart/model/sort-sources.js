// bxai-Chart. Grundlage: Lightweight Charts™ 5.3.0 © TradingView, Inc. (Apache 2.0, siehe LICENSE und NOTICE), geändert für bxai.one
import { ensureNotNull } from '../helpers/assertions.js';

export function sortSources(sources) {
  return sources.slice().sort((s1, s2) => {
    return (ensureNotNull(s1.zorder()) - ensureNotNull(s2.zorder()));
  });
}
