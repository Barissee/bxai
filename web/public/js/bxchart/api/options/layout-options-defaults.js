// bxai-Chart. Grundlage: Lightweight Charts™ 5.3.0 © TradingView, Inc. (Apache 2.0, siehe LICENSE und NOTICE), geändert für bxai.one
import { defaultFontFamily } from '../../helpers/make-font.js';

import { ColorType } from '../../model/layout-options.js';

export const layoutOptionsDefaults = {
  background: {
    type: ColorType.Solid,
    color: '#FFFFFF',
  },
  textColor: '#191919',
  fontSize: 12,
  fontFamily: defaultFontFamily,
  panes: {
    enableResize: true,
    separatorColor: '#E0E3EB',
    separatorHoverColor: 'rgba(178, 181, 189, 0.2)',
  },
  colorSpace: 'srgb',
  colorParsers: [],
};
