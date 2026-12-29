// Erzeugt von test/claude-katalog.mjs – nicht von Hand ändern (neu bauen: node test/claude-katalog.mjs --bauen).
// Alle Indikatoren und Zeichenwerkzeuge der Seite mit ihren Einstellungen, für connector-more.js und connector-tools.js.
export default {
 "indicators": {
  "VOL": {
   "name": "Volume",
   "short": "Vol",
   "group": "General",
   "pane": "price",
   "params": [
    {
     "key": "ma",
     "label": "Moving average",
     "type": "number",
     "def": 20,
     "min": 0,
     "max": 500
    }
   ],
   "lines": [
    {
     "key": "vol",
     "label": "Vol",
     "kind": "hist"
    },
    {
     "key": "ma",
     "label": "MA",
     "color": "#9e9e9e",
     "width": 1
    }
   ]
  },
  "SMA": {
   "name": "Moving Average (SMA)",
   "short": "SMA",
   "group": "Trend",
   "pane": "price",
   "params": [
    {
     "key": "length",
     "label": "Length",
     "type": "number",
     "def": 20,
     "min": 1,
     "max": 1000
    },
    {
     "key": "source",
     "label": "Source",
     "type": "select",
     "def": "close",
     "options": [
      [
       "close",
       "Close"
      ],
      [
       "open",
       "Open"
      ],
      [
       "high",
       "High"
      ],
      [
       "low",
       "Low"
      ],
      [
       "hl2",
       "(H+L)/2"
      ],
      [
       "hlc3",
       "(H+L+C)/3"
      ]
     ]
    }
   ],
   "lines": [
    {
     "key": "v",
     "label": "SMA",
     "color": "#2962ff"
    }
   ]
  },
  "EMA": {
   "name": "Exponential Moving Average (EMA)",
   "short": "EMA",
   "group": "Trend",
   "pane": "price",
   "params": [
    {
     "key": "length",
     "label": "Length",
     "type": "number",
     "def": 50,
     "min": 1,
     "max": 1000
    },
    {
     "key": "source",
     "label": "Source",
     "type": "select",
     "def": "close",
     "options": [
      [
       "close",
       "Close"
      ],
      [
       "open",
       "Open"
      ],
      [
       "high",
       "High"
      ],
      [
       "low",
       "Low"
      ],
      [
       "hl2",
       "(H+L)/2"
      ],
      [
       "hlc3",
       "(H+L+C)/3"
      ]
     ]
    }
   ],
   "lines": [
    {
     "key": "v",
     "label": "EMA",
     "color": "#ff9800"
    }
   ]
  },
  "WMA": {
   "name": "Weighted Moving Average (WMA)",
   "short": "WMA",
   "group": "Trend",
   "pane": "price",
   "params": [
    {
     "key": "length",
     "label": "Length",
     "type": "number",
     "def": 20,
     "min": 1,
     "max": 1000
    },
    {
     "key": "source",
     "label": "Source",
     "type": "select",
     "def": "close",
     "options": [
      [
       "close",
       "Close"
      ],
      [
       "open",
       "Open"
      ],
      [
       "high",
       "High"
      ],
      [
       "low",
       "Low"
      ],
      [
       "hl2",
       "(H+L)/2"
      ],
      [
       "hlc3",
       "(H+L+C)/3"
      ]
     ]
    }
   ],
   "lines": [
    {
     "key": "v",
     "label": "WMA",
     "color": "#9c27b0"
    }
   ]
  },
  "BB": {
   "name": "Bollinger Bands",
   "short": "BB",
   "group": "Volatility",
   "pane": "price",
   "params": [
    {
     "key": "length",
     "label": "Length",
     "type": "number",
     "def": 20,
     "min": 2,
     "max": 500
    },
    {
     "key": "mult",
     "label": "Std. dev.",
     "type": "number",
     "def": 2,
     "min": 0.1,
     "max": 10
    }
   ],
   "lines": [
    {
     "key": "mid",
     "label": "Basis",
     "color": "#2962ff"
    },
    {
     "key": "up",
     "label": "Upper",
     "color": "#f23645",
     "width": 1
    },
    {
     "key": "lo",
     "label": "Lower",
     "color": "#089981",
     "width": 1
    }
   ]
  },
  "DC": {
   "name": "Donchian Channels",
   "short": "DC",
   "group": "Volatility",
   "pane": "price",
   "params": [
    {
     "key": "length",
     "label": "Length",
     "type": "number",
     "def": 20,
     "min": 1,
     "max": 500
    }
   ],
   "lines": [
    {
     "key": "up",
     "label": "Upper",
     "color": "#2962ff",
     "width": 1
    },
    {
     "key": "mid",
     "label": "Middle",
     "color": "#ff6d00",
     "width": 1
    },
    {
     "key": "lo",
     "label": "Lower",
     "color": "#2962ff",
     "width": 1
    }
   ]
  },
  "VWAP": {
   "name": "VWAP (daily)",
   "short": "VWAP",
   "group": "Volume",
   "pane": "price",
   "params": [],
   "lines": [
    {
     "key": "v",
     "label": "VWAP",
     "color": "#e91e63"
    }
   ]
  },
  "RSI": {
   "name": "Relative Strength Index (RSI)",
   "short": "RSI",
   "group": "Oscillators",
   "pane": "own",
   "params": [
    {
     "key": "length",
     "label": "Length",
     "type": "number",
     "def": 14,
     "min": 1,
     "max": 500
    },
    {
     "key": "source",
     "label": "Source",
     "type": "select",
     "def": "close",
     "options": [
      [
       "close",
       "Close"
      ],
      [
       "open",
       "Open"
      ],
      [
       "high",
       "High"
      ],
      [
       "low",
       "Low"
      ],
      [
       "hl2",
       "(H+L)/2"
      ],
      [
       "hlc3",
       "(H+L+C)/3"
      ]
     ]
    }
   ],
   "lines": [
    {
     "key": "v",
     "label": "RSI",
     "color": "#7e57c2"
    }
   ],
   "levels": [
    70,
    30
   ]
  },
  "MACD": {
   "name": "MACD",
   "short": "MACD",
   "group": "Oscillators",
   "pane": "own",
   "params": [
    {
     "key": "fast",
     "label": "Fast",
     "type": "number",
     "def": 12,
     "min": 1,
     "max": 500
    },
    {
     "key": "slow",
     "label": "Slow",
     "type": "number",
     "def": 26,
     "min": 1,
     "max": 500
    },
    {
     "key": "signal",
     "label": "Signal",
     "type": "number",
     "def": 9,
     "min": 1,
     "max": 500
    }
   ],
   "lines": [
    {
     "key": "hist",
     "label": "Histogram",
     "kind": "hist"
    },
    {
     "key": "macd",
     "label": "MACD",
     "color": "#2962ff"
    },
    {
     "key": "sig",
     "label": "Signal",
     "color": "#ff6d00"
    }
   ],
   "levels": [
    0
   ]
  },
  "STOCH": {
   "name": "Stochastic",
   "short": "Stoch",
   "group": "Oscillators",
   "pane": "own",
   "params": [
    {
     "key": "k",
     "label": "%K length",
     "type": "number",
     "def": 14,
     "min": 1,
     "max": 500
    },
    {
     "key": "smooth",
     "label": "%K smoothing",
     "type": "number",
     "def": 3,
     "min": 1,
     "max": 100
    },
    {
     "key": "d",
     "label": "%D smoothing",
     "type": "number",
     "def": 3,
     "min": 1,
     "max": 100
    }
   ],
   "lines": [
    {
     "key": "k",
     "label": "%K",
     "color": "#2962ff"
    },
    {
     "key": "d",
     "label": "%D",
     "color": "#ff6d00"
    }
   ],
   "levels": [
    80,
    20
   ]
  },
  "ATR": {
   "name": "Average True Range (ATR)",
   "short": "ATR",
   "group": "Volatility",
   "pane": "own",
   "params": [
    {
     "key": "length",
     "label": "Length",
     "type": "number",
     "def": 14,
     "min": 1,
     "max": 500
    }
   ],
   "lines": [
    {
     "key": "v",
     "label": "ATR",
     "color": "#f23645"
    }
   ]
  },
  "BVI": {
   "name": "Better Volume Indicator (LazyBear)",
   "short": "BVI",
   "group": "Volume",
   "pane": "own",
   "params": [
    {
     "key": "length",
     "label": "Lookback",
     "type": "number",
     "def": 8,
     "min": 1,
     "max": 500
    },
    {
     "key": "enableBarColors",
     "label": "Color bars (instead of histogram)",
     "type": "bool",
     "def": false
    },
    {
     "key": "use2Bars",
     "label": "Use 2-bar patterns",
     "type": "bool",
     "def": true
    },
    {
     "key": "lowVol",
     "label": "Low volume",
     "type": "bool",
     "def": true
    },
    {
     "key": "climaxUp",
     "label": "Climax up",
     "type": "bool",
     "def": true
    },
    {
     "key": "climaxDown",
     "label": "Climax down",
     "type": "bool",
     "def": true
    },
    {
     "key": "churn",
     "label": "Churn (high volume, little movement)",
     "type": "bool",
     "def": true
    },
    {
     "key": "climaxChurn",
     "label": "Climax + churn",
     "type": "bool",
     "def": true
    },
    {
     "key": "colLowVol",
     "label": "Low volume",
     "type": "color",
     "def": "#ffeb3b"
    },
    {
     "key": "colClimaxUp",
     "label": "Climax up",
     "type": "color",
     "def": "#ff5252"
    },
    {
     "key": "colClimaxDown",
     "label": "Climax down",
     "type": "color",
     "def": "#ffffff"
    },
    {
     "key": "colChurn",
     "label": "Churn",
     "type": "color",
     "def": "#4caf50"
    },
    {
     "key": "colClimaxChurn",
     "label": "Climax + churn",
     "type": "color",
     "def": "#8b008b"
    },
    {
     "key": "colDefault",
     "label": "Normal",
     "type": "color",
     "def": "#00ffff"
    }
   ],
   "lines": [
    {
     "key": "vol",
     "label": "Volume",
     "kind": "hist"
    },
    {
     "key": "ma",
     "label": "MA",
     "color": "#ff9800",
     "width": 2
    }
   ]
  },
  "VWMACD": {
   "name": "Volume Weighted MACD (LazyBear)",
   "short": "VWMACD",
   "group": "Volume",
   "pane": "own",
   "params": [
    {
     "key": "slow",
     "label": "Short period",
     "type": "number",
     "def": 12,
     "min": 1,
     "max": 500
    },
    {
     "key": "fast",
     "label": "Long period",
     "type": "number",
     "def": 26,
     "min": 1,
     "max": 500
    },
    {
     "key": "signal",
     "label": "Smoothing period",
     "type": "number",
     "def": 9,
     "min": 1,
     "max": 500
    },
    {
     "key": "easterEgg",
     "label": "Easter egg: show MACD line",
     "type": "bool",
     "def": false
    },
    {
     "key": "colUp",
     "label": "Rising",
     "type": "color",
     "def": "#4caf50"
    },
    {
     "key": "colFlat",
     "label": "Weakening",
     "type": "color",
     "def": "#ff9800"
    },
    {
     "key": "colDown",
     "label": "Falling",
     "type": "color",
     "def": "#ff5252"
    }
   ],
   "lines": [
    {
     "key": "hist",
     "label": "Histogram",
     "kind": "hist"
    },
    {
     "key": "d",
     "label": "MACD",
     "width": 4
    }
   ],
   "levels": [
    0
   ]
  },
  "TPO": {
   "name": "Time Price Opportunity (TPO, Market Profile)",
   "short": "TPO",
   "group": "Market profile",
   "pane": "price",
   "params": [
    {
     "key": "session",
     "label": "Profile",
     "type": "select",
     "def": "auto",
     "options": [
      [
       "auto",
       "Automatic"
      ],
      [
       "D",
       "Per day"
      ],
      [
       "W",
       "Per week"
      ],
      [
       "M",
       "Per month"
      ],
      [
       "Y",
       "Per year"
      ]
     ]
    },
    {
     "key": "period",
     "label": "TPO period (one letter)",
     "type": "select",
     "def": "auto",
     "options": [
      [
       "auto",
       "Automatic"
      ],
      [
       "5",
       "5 min"
      ],
      [
       "10",
       "10 min"
      ],
      [
       "15",
       "15 min"
      ],
      [
       "30",
       "30 min"
      ],
      [
       "60",
       "1 hour"
      ],
      [
       "120",
       "2 hours"
      ],
      [
       "240",
       "4 hours"
      ],
      [
       "D",
       "1 day"
      ],
      [
       "W",
       "1 week"
      ]
     ]
    },
    {
     "key": "rows",
     "label": "Rows per profile (approx.)",
     "type": "number",
     "def": 30,
     "min": 5,
     "max": 300
    },
    {
     "key": "va",
     "label": "Value area (%)",
     "type": "number",
     "def": 70,
     "min": 10,
     "max": 100
    },
    {
     "key": "ib",
     "label": "Initial balance (periods)",
     "type": "number",
     "def": 2,
     "min": 0,
     "max": 20
    },
    {
     "key": "count",
     "label": "Number of profiles (0 = all)",
     "type": "number",
     "def": 0,
     "min": 0,
     "max": 1000
    },
    {
     "key": "mode",
     "label": "Display",
     "type": "select",
     "def": "auto",
     "options": [
      [
       "auto",
       "Automatic"
      ],
      [
       "letters",
       "Letters"
      ],
      [
       "blocks",
       "Blocks"
      ]
     ]
    },
    {
     "key": "opacity",
     "label": "Block opacity (%)",
     "type": "number",
     "def": 50,
     "min": 5,
     "max": 100
    },
    {
     "key": "front",
     "label": "Draw in front of candles",
     "type": "bool",
     "def": false
    },
    {
     "key": "showPOC",
     "label": "Point of control (POC)",
     "type": "bool",
     "def": true
    },
    {
     "key": "nakedPOC",
     "label": "Extend naked POCs",
     "type": "bool",
     "def": true
    },
    {
     "key": "showVA",
     "label": "Value area",
     "type": "bool",
     "def": true
    },
    {
     "key": "showIB",
     "label": "Initial balance",
     "type": "bool",
     "def": true
    },
    {
     "key": "showSingle",
     "label": "Single prints",
     "type": "bool",
     "def": true
    },
    {
     "key": "showOC",
     "label": "Mark open and close",
     "type": "bool",
     "def": true
    },
    {
     "key": "colVA",
     "label": "Value area",
     "type": "color",
     "def": "#2962ff"
    },
    {
     "key": "colOut",
     "label": "Outside value area",
     "type": "color",
     "def": "#787b86"
    },
    {
     "key": "colPOC",
     "label": "Point of control (POC)",
     "type": "color",
     "def": "#ff9800"
    },
    {
     "key": "colIB",
     "label": "Initial balance",
     "type": "color",
     "def": "#00bcd4"
    },
    {
     "key": "colSingle",
     "label": "Single prints",
     "type": "color",
     "def": "#e040fb"
    },
    {
     "key": "colOpen",
     "label": "Open",
     "type": "color",
     "def": "#ffeb3b"
    },
    {
     "key": "colClose",
     "label": "Close",
     "type": "color",
     "def": "#f23645"
    }
   ],
   "lines": []
  },
  "COUNT913": {
   "name": "9-13 count (trend exhaustion)",
   "short": "9-13",
   "group": "Trend",
   "pane": "price",
   "params": [
    {
     "key": "mode",
     "label": "Count to 13",
     "type": "select",
     "def": "classic",
     "options": [
      [
       "classic",
       "Classic"
      ],
      [
       "combo",
       "Strict (from bar 1)"
      ]
     ]
    },
    {
     "key": "show",
     "label": "Show numbers",
     "type": "select",
     "def": "done",
     "options": [
      [
       "done",
       "Completed and current"
      ],
      [
       "all",
       "All, including cancelled"
      ],
      [
       "key",
       "Only 9 and 13"
      ]
     ]
    },
    {
     "key": "showCd",
     "label": "Count to 13",
     "type": "bool",
     "def": true
    },
    {
     "key": "showLines",
     "label": "Lines (support / resistance)",
     "type": "bool",
     "def": true
    },
    {
     "key": "recycle",
     "label": "Restart count to 13 on a new setup",
     "type": "bool",
     "def": true
    },
    {
     "key": "colBuy",
     "label": "After a downtrend (possible bottom)",
     "type": "color",
     "def": "#22ab94"
    },
    {
     "key": "colSell",
     "label": "After an uptrend (possible top)",
     "type": "color",
     "def": "#f23645"
    },
    {
     "key": "colCd",
     "label": "Count to 13",
     "type": "color",
     "def": "#ff9800"
    }
   ],
   "lines": []
  },
  "RSR": {
   "name": "RS rating 1–99 and RS line (strength vs. the market)",
   "short": "RS",
   "group": "Trend",
   "pane": "own",
   "params": [
    {
     "key": "bench",
     "label": "Compare with",
     "type": "select",
     "def": "AMEX:SPY",
     "options": [
      [
       "AMEX:SPY",
       "S&P 500"
      ],
      [
       "NASDAQ:QQQ",
       "Nasdaq 100"
      ],
      [
       "AMEX:DIA",
       "Dow Jones"
      ],
      [
       "AMEX:IWM",
       "Russell 2000"
      ],
      [
       "NASDAQ:SOXX",
       "Semiconductors"
      ],
      [
       "XETR:DAX",
       "DAX"
      ],
      [
       "BINANCE:BTCUSDT",
       "Bitcoin"
      ]
     ]
    },
    {
     "key": "ma",
     "label": "Moving average",
     "type": "number",
     "def": 50,
     "min": 2,
     "max": 300
    },
    {
     "key": "hi",
     "label": "New high of the line (bars)",
     "type": "number",
     "def": 250,
     "min": 10,
     "max": 500
    },
    {
     "key": "colLead",
     "label": "New high before the price",
     "type": "color",
     "def": "#e040fb"
    },
    {
     "key": "colBoth",
     "label": "New high together with the price",
     "type": "color",
     "def": "#22ab94"
    }
   ],
   "lines": [
    {
     "key": "rs",
     "label": "RS line",
     "color": "#2962ff"
    },
    {
     "key": "ma",
     "label": "Average",
     "color": "#ff9800",
     "width": 1
    },
    {
     "key": "hi",
     "label": "New highs",
     "kind": "dots"
    }
   ],
   "levels": [
    100
   ]
  },
  "SQUEEZE3": {
   "name": "Squeeze, 3 levels (calm before the breakout)",
   "short": "Squeeze",
   "group": "Volatility",
   "pane": "own",
   "params": [
    {
     "key": "length",
     "label": "Length",
     "type": "number",
     "def": 20,
     "min": 2,
     "max": 200
    },
    {
     "key": "bbMult",
     "label": "Bollinger bands: std. dev.",
     "type": "number",
     "def": 2,
     "min": 0.1,
     "max": 10
    },
    {
     "key": "kcHigh",
     "label": "Channel for strong squeeze",
     "type": "number",
     "def": 1,
     "min": 0.1,
     "max": 10
    },
    {
     "key": "kcMid",
     "label": "Channel for medium squeeze",
     "type": "number",
     "def": 1.5,
     "min": 0.1,
     "max": 10
    },
    {
     "key": "kcLow",
     "label": "Channel for light squeeze",
     "type": "number",
     "def": 2,
     "min": 0.1,
     "max": 10
    },
    {
     "key": "colHigh",
     "label": "Dot: strong squeeze",
     "type": "color",
     "def": "#ff9800"
    },
    {
     "key": "colMid",
     "label": "Dot: medium squeeze",
     "type": "color",
     "def": "#f23645"
    },
    {
     "key": "colLow",
     "label": "Dot: light squeeze",
     "type": "color",
     "def": "#8f939e"
    },
    {
     "key": "colOff",
     "label": "Dot: no squeeze",
     "type": "color",
     "def": "#22ab94"
    },
    {
     "key": "colUp",
     "label": "Momentum up, rising",
     "type": "color",
     "def": "#26c6da"
    },
    {
     "key": "colUpWeak",
     "label": "Momentum up, fading",
     "type": "color",
     "def": "#2962ff"
    },
    {
     "key": "colDn",
     "label": "Momentum down, rising",
     "type": "color",
     "def": "#e53935"
    },
    {
     "key": "colDnWeak",
     "label": "Momentum down, fading",
     "type": "color",
     "def": "#fbc02d"
    }
   ],
   "lines": [
    {
     "key": "mom",
     "label": "Momentum",
     "kind": "hist"
    },
    {
     "key": "sq",
     "label": "Squeeze dots",
     "kind": "dots"
    }
   ]
  },
  "EXPMOVE": {
   "name": "Expected move (from option prices)",
   "short": "Erw. Bewegung",
   "group": "Volatility",
   "pane": "price",
   "params": [
    {
     "key": "exp",
     "label": "Limits for",
     "type": "select",
     "def": "week",
     "options": [
      [
       "week",
       "Weekly expiry (Friday)"
      ],
      [
       "front",
       "Next expiry"
      ],
      [
       "month",
       "Monthly expiry (3rd Friday)"
      ],
      [
       "none",
       "None"
      ]
     ]
    },
    {
     "key": "method",
     "label": "Calculation",
     "type": "select",
     "def": "iv",
     "options": [
      [
       "iv",
       "Implied volatility (68 %)"
      ],
      [
       "straddle",
       "Straddle price × 0.85"
      ]
     ]
    },
    {
     "key": "cone",
     "label": "Cone across all expiries",
     "type": "bool",
     "def": true
    },
    {
     "key": "days",
     "label": "Cone up to (days)",
     "type": "number",
     "def": 45,
     "min": 1,
     "max": 800
    },
    {
     "key": "sigma2",
     "label": "Double range (95 %)",
     "type": "bool",
     "def": false
    },
    {
     "key": "labels",
     "label": "Label",
     "type": "bool",
     "def": true
    },
    {
     "key": "opacity",
     "label": "Opacity (%)",
     "type": "number",
     "def": 10,
     "min": 0,
     "max": 100
    },
    {
     "key": "colUp",
     "label": "Upper limit",
     "type": "color",
     "def": "#22ab94"
    },
    {
     "key": "colDn",
     "label": "Lower limit",
     "type": "color",
     "def": "#f23645"
    },
    {
     "key": "colCone",
     "label": "Cone",
     "type": "color",
     "def": "#2962ff"
    }
   ],
   "lines": []
  },
  "CCI": {
   "name": "Commodity Channel Index (CCI)",
   "short": "CCI",
   "group": "Oscillators",
   "pane": "own",
   "params": [
    {
     "key": "length",
     "label": "Length",
     "type": "number",
     "def": 20,
     "min": 1,
     "max": 500
    }
   ],
   "lines": [
    {
     "key": "v",
     "label": "CCI",
     "color": "#00897b"
    }
   ],
   "levels": [
    100,
    -100
   ]
  }
 },
 "drawings": {
  "trend": {
   "name": "Trend line",
   "n": 2,
   "inputs": [
    {
     "key": "extendLeft",
     "label": "Extend left",
     "type": "bool",
     "def": false
    },
    {
     "key": "extendRight",
     "label": "Extend right",
     "type": "bool",
     "def": false
    }
   ],
   "can": [
    "color",
    "line"
   ]
  },
  "ray": {
   "name": "Ray",
   "n": 2,
   "inputs": [
    {
     "key": "extendLeft",
     "label": "Extend left",
     "type": "bool",
     "def": false
    },
    {
     "key": "extendRight",
     "label": "Extend right",
     "type": "bool",
     "def": false
    }
   ],
   "can": [
    "color",
    "line"
   ]
  },
  "extended": {
   "name": "Extended line",
   "n": 2,
   "inputs": [],
   "can": [
    "color",
    "line"
   ]
  },
  "arrow": {
   "name": "Arrow",
   "n": 2,
   "inputs": [],
   "can": [
    "color",
    "line"
   ]
  },
  "hline": {
   "name": "Horizontal line",
   "n": 1,
   "inputs": [],
   "can": [
    "color",
    "line",
    "labels"
   ]
  },
  "hray": {
   "name": "Horizontal ray",
   "n": 1,
   "inputs": [],
   "can": [
    "color",
    "line",
    "labels"
   ]
  },
  "vline": {
   "name": "Vertical line",
   "n": 1,
   "inputs": [],
   "can": [
    "color",
    "line"
   ]
  },
  "channel": {
   "name": "Parallel channel",
   "n": 3,
   "inputs": [],
   "can": [
    "color",
    "line",
    "fill"
   ]
  },
  "fib": {
   "name": "Fibonacci retracement",
   "n": 2,
   "inputs": [
    {
     "key": "extendLeft",
     "label": "Extend left",
     "type": "bool",
     "def": false
    },
    {
     "key": "extendRight",
     "label": "Extend right",
     "type": "bool",
     "def": false
    },
    {
     "key": "reverse",
     "label": "Reverse",
     "type": "bool",
     "def": false
    },
    {
     "key": "showPrices",
     "label": "Show prices",
     "type": "bool",
     "def": true
    },
    {
     "key": "labelPos",
     "label": "Label",
     "type": "select",
     "def": "left",
     "options": [
      [
       "left",
       "Left"
      ],
      [
       "right",
       "Right"
      ]
     ]
    }
   ],
   "levels": [
    {
     "v": 0,
     "color": "#787b86",
     "on": false
    },
    {
     "v": 0.236,
     "color": "#f23645",
     "on": true
    },
    {
     "v": 0.382,
     "color": "#ff9800",
     "on": true
    },
    {
     "v": 0.5,
     "color": "#4caf50",
     "on": true
    },
    {
     "v": 0.618,
     "color": "#089981",
     "on": true
    },
    {
     "v": 0.786,
     "color": "#00bcd4",
     "on": true
    },
    {
     "v": 1,
     "color": "#787b86",
     "on": true
    },
    {
     "v": 1.618,
     "color": "#2962ff",
     "on": true
    },
    {
     "v": 2.618,
     "color": "#f23645",
     "on": false
    },
    {
     "v": 3.618,
     "color": "#9c27b0",
     "on": false
    },
    {
     "v": 4.236,
     "color": "#e91e63",
     "on": false
    }
   ],
   "can": [
    "color",
    "line",
    "fill",
    "labels"
   ]
  },
  "fibext": {
   "name": "Trend-based Fib extension",
   "n": 3,
   "inputs": [
    {
     "key": "extendLeft",
     "label": "Extend left",
     "type": "bool",
     "def": false
    },
    {
     "key": "extendRight",
     "label": "Extend right",
     "type": "bool",
     "def": false
    },
    {
     "key": "reverse",
     "label": "Reverse",
     "type": "bool",
     "def": false
    },
    {
     "key": "showPrices",
     "label": "Show prices",
     "type": "bool",
     "def": true
    },
    {
     "key": "labelPos",
     "label": "Label",
     "type": "select",
     "def": "left",
     "options": [
      [
       "left",
       "Left"
      ],
      [
       "right",
       "Right"
      ]
     ]
    }
   ],
   "levels": [
    {
     "v": 0,
     "color": "#787b86",
     "on": false
    },
    {
     "v": 0.382,
     "color": "#ff9800",
     "on": true
    },
    {
     "v": 0.618,
     "color": "#089981",
     "on": true
    },
    {
     "v": 1,
     "color": "#787b86",
     "on": true
    },
    {
     "v": 1.272,
     "color": "#00bcd4",
     "on": true
    },
    {
     "v": 1.618,
     "color": "#2962ff",
     "on": true
    },
    {
     "v": 2,
     "color": "#9c27b0",
     "on": false
    },
    {
     "v": 2.618,
     "color": "#f23645",
     "on": true
    },
    {
     "v": 3.618,
     "color": "#9c27b0",
     "on": false
    },
    {
     "v": 4.236,
     "color": "#e91e63",
     "on": false
    }
   ],
   "can": [
    "color",
    "line",
    "fill",
    "labels"
   ]
  },
  "rect": {
   "name": "Rectangle",
   "n": 2,
   "inputs": [],
   "can": [
    "color",
    "line",
    "fill"
   ]
  },
  "measure": {
   "name": "Price and date range",
   "n": 2,
   "inputs": [],
   "can": [
    "color",
    "line",
    "fill",
    "labels"
   ]
  },
  "long": {
   "name": "Long position",
   "n": 1,
   "inputs": [
    {
     "key": "profitColor",
     "label": "Profit background (target)",
     "type": "color",
     "def": "#089981"
    },
    {
     "key": "lossColor",
     "label": "Loss background (stop)",
     "type": "color",
     "def": "#f23645"
    }
   ],
   "can": [
    "color",
    "line",
    "fill",
    "labels"
   ]
  },
  "short": {
   "name": "Short position",
   "n": 1,
   "inputs": [
    {
     "key": "profitColor",
     "label": "Profit background (target)",
     "type": "color",
     "def": "#089981"
    },
    {
     "key": "lossColor",
     "label": "Loss background (stop)",
     "type": "color",
     "def": "#f23645"
    }
   ],
   "can": [
    "color",
    "line",
    "fill",
    "labels"
   ]
  },
  "text": {
   "name": "Text",
   "n": 1,
   "inputs": [],
   "can": [
    "color",
    "text"
   ],
   "size": "Font size"
  },
  "elliott5": {
   "name": "Elliott impulse wave (1·2·3·4·5)",
   "n": 6,
   "inputs": [
    {
     "key": "wave",
     "label": "Wave",
     "type": "bool",
     "def": true
    },
    {
     "key": "degree",
     "label": "Degree",
     "type": "select",
     "def": "auto",
     "options": [
      [
       "auto",
       "Automatic"
      ],
      [
       "supermillennium",
       "Supermillennium"
      ],
      [
       "millennium",
       "Millennium"
      ],
      [
       "submillennium",
       "Submillennium"
      ],
      [
       "grandsupercycle",
       "Grand Supercycle"
      ],
      [
       "supercycle",
       "Supercycle"
      ],
      [
       "cycle",
       "Cycle"
      ],
      [
       "primary",
       "Primary"
      ],
      [
       "intermediate",
       "Intermediate"
      ],
      [
       "minor",
       "Minor"
      ],
      [
       "minute",
       "minute"
      ],
      [
       "minuette",
       "Minuette"
      ],
      [
       "subminuette",
       "Subminuette"
      ],
      [
       "micro",
       "Micro"
      ],
      [
       "submicro",
       "Submicro"
      ],
      [
       "minuscule",
       "Minuscule"
      ]
     ]
    }
   ],
   "can": [
    "color",
    "line",
    "labels"
   ]
  },
  "elliott3": {
   "name": "Elliott correction wave (A·B·C)",
   "n": 4,
   "inputs": [
    {
     "key": "wave",
     "label": "Wave",
     "type": "bool",
     "def": true
    },
    {
     "key": "degree",
     "label": "Degree",
     "type": "select",
     "def": "auto",
     "options": [
      [
       "auto",
       "Automatic"
      ],
      [
       "supermillennium",
       "Supermillennium"
      ],
      [
       "millennium",
       "Millennium"
      ],
      [
       "submillennium",
       "Submillennium"
      ],
      [
       "grandsupercycle",
       "Grand Supercycle"
      ],
      [
       "supercycle",
       "Supercycle"
      ],
      [
       "cycle",
       "Cycle"
      ],
      [
       "primary",
       "Primary"
      ],
      [
       "intermediate",
       "Intermediate"
      ],
      [
       "minor",
       "Minor"
      ],
      [
       "minute",
       "minute"
      ],
      [
       "minuette",
       "Minuette"
      ],
      [
       "subminuette",
       "Subminuette"
      ],
      [
       "micro",
       "Micro"
      ],
      [
       "submicro",
       "Submicro"
      ],
      [
       "minuscule",
       "Minuscule"
      ]
     ]
    }
   ],
   "can": [
    "color",
    "line",
    "labels"
   ]
  },
  "elliottTri": {
   "name": "Elliott triangle wave (A·B·C·D·E)",
   "n": 6,
   "inputs": [
    {
     "key": "wave",
     "label": "Wave",
     "type": "bool",
     "def": true
    },
    {
     "key": "degree",
     "label": "Degree",
     "type": "select",
     "def": "auto",
     "options": [
      [
       "auto",
       "Automatic"
      ],
      [
       "supermillennium",
       "Supermillennium"
      ],
      [
       "millennium",
       "Millennium"
      ],
      [
       "submillennium",
       "Submillennium"
      ],
      [
       "grandsupercycle",
       "Grand Supercycle"
      ],
      [
       "supercycle",
       "Supercycle"
      ],
      [
       "cycle",
       "Cycle"
      ],
      [
       "primary",
       "Primary"
      ],
      [
       "intermediate",
       "Intermediate"
      ],
      [
       "minor",
       "Minor"
      ],
      [
       "minute",
       "minute"
      ],
      [
       "minuette",
       "Minuette"
      ],
      [
       "subminuette",
       "Subminuette"
      ],
      [
       "micro",
       "Micro"
      ],
      [
       "submicro",
       "Submicro"
      ],
      [
       "minuscule",
       "Minuscule"
      ]
     ]
    }
   ],
   "can": [
    "color",
    "line",
    "labels"
   ]
  },
  "elliottWXY": {
   "name": "Elliott double combination (W·X·Y)",
   "n": 4,
   "inputs": [
    {
     "key": "wave",
     "label": "Wave",
     "type": "bool",
     "def": true
    },
    {
     "key": "degree",
     "label": "Degree",
     "type": "select",
     "def": "auto",
     "options": [
      [
       "auto",
       "Automatic"
      ],
      [
       "supermillennium",
       "Supermillennium"
      ],
      [
       "millennium",
       "Millennium"
      ],
      [
       "submillennium",
       "Submillennium"
      ],
      [
       "grandsupercycle",
       "Grand Supercycle"
      ],
      [
       "supercycle",
       "Supercycle"
      ],
      [
       "cycle",
       "Cycle"
      ],
      [
       "primary",
       "Primary"
      ],
      [
       "intermediate",
       "Intermediate"
      ],
      [
       "minor",
       "Minor"
      ],
      [
       "minute",
       "minute"
      ],
      [
       "minuette",
       "Minuette"
      ],
      [
       "subminuette",
       "Subminuette"
      ],
      [
       "micro",
       "Micro"
      ],
      [
       "submicro",
       "Submicro"
      ],
      [
       "minuscule",
       "Minuscule"
      ]
     ]
    }
   ],
   "can": [
    "color",
    "line",
    "labels"
   ]
  },
  "elliottWXYXZ": {
   "name": "Elliott triple combo wave (W·X·Y·X·Z)",
   "n": 6,
   "inputs": [
    {
     "key": "wave",
     "label": "Wave",
     "type": "bool",
     "def": true
    },
    {
     "key": "degree",
     "label": "Degree",
     "type": "select",
     "def": "auto",
     "options": [
      [
       "auto",
       "Automatic"
      ],
      [
       "supermillennium",
       "Supermillennium"
      ],
      [
       "millennium",
       "Millennium"
      ],
      [
       "submillennium",
       "Submillennium"
      ],
      [
       "grandsupercycle",
       "Grand Supercycle"
      ],
      [
       "supercycle",
       "Supercycle"
      ],
      [
       "cycle",
       "Cycle"
      ],
      [
       "primary",
       "Primary"
      ],
      [
       "intermediate",
       "Intermediate"
      ],
      [
       "minor",
       "Minor"
      ],
      [
       "minute",
       "minute"
      ],
      [
       "minuette",
       "Minuette"
      ],
      [
       "subminuette",
       "Subminuette"
      ],
      [
       "micro",
       "Micro"
      ],
      [
       "submicro",
       "Submicro"
      ],
      [
       "minuscule",
       "Minuscule"
      ]
     ]
    }
   ],
   "can": [
    "color",
    "line",
    "labels"
   ]
  },
  "fibchannel": {
   "name": "Fib channel",
   "n": 3,
   "inputs": [],
   "levels": [
    {
     "v": 0,
     "color": "#787b86",
     "on": false
    },
    {
     "v": 0.236,
     "color": "#f23645",
     "on": true
    },
    {
     "v": 0.382,
     "color": "#ff9800",
     "on": true
    },
    {
     "v": 0.5,
     "color": "#4caf50",
     "on": true
    },
    {
     "v": 0.618,
     "color": "#089981",
     "on": true
    },
    {
     "v": 0.786,
     "color": "#00bcd4",
     "on": true
    },
    {
     "v": 1,
     "color": "#787b86",
     "on": true
    },
    {
     "v": 1.618,
     "color": "#2962ff",
     "on": true
    },
    {
     "v": 2.618,
     "color": "#f23645",
     "on": false
    }
   ],
   "can": [
    "color",
    "line",
    "fill",
    "labels"
   ]
  },
  "fibtime": {
   "name": "Fib time zone",
   "n": 2,
   "inputs": [],
   "levels": [
    {
     "v": 0,
     "color": "#f23645",
     "on": true
    },
    {
     "v": 1,
     "color": "#ff9800",
     "on": true
    },
    {
     "v": 2,
     "color": "#4caf50",
     "on": true
    },
    {
     "v": 3,
     "color": "#089981",
     "on": true
    },
    {
     "v": 5,
     "color": "#00bcd4",
     "on": true
    },
    {
     "v": 8,
     "color": "#2962ff",
     "on": true
    },
    {
     "v": 13,
     "color": "#9c27b0",
     "on": true
    },
    {
     "v": 21,
     "color": "#e91e63",
     "on": true
    },
    {
     "v": 34,
     "color": "#f23645",
     "on": true
    },
    {
     "v": 55,
     "color": "#ff9800",
     "on": true
    },
    {
     "v": 89,
     "color": "#4caf50",
     "on": true
    },
    {
     "v": 144,
     "color": "#089981",
     "on": true
    }
   ],
   "can": [
    "color",
    "line",
    "fill",
    "labels"
   ]
  },
  "fibfan": {
   "name": "Fib speed resistance fan",
   "n": 2,
   "inputs": [],
   "levels": [
    {
     "v": 0,
     "color": "#787b86",
     "on": true
    },
    {
     "v": 0.25,
     "color": "#ff9800",
     "on": true
    },
    {
     "v": 0.382,
     "color": "#ff9800",
     "on": true
    },
    {
     "v": 0.5,
     "color": "#4caf50",
     "on": true
    },
    {
     "v": 0.618,
     "color": "#089981",
     "on": true
    },
    {
     "v": 0.75,
     "color": "#00bcd4",
     "on": true
    },
    {
     "v": 1,
     "color": "#787b86",
     "on": true
    }
   ],
   "can": [
    "color",
    "line",
    "fill",
    "labels"
   ]
  },
  "fibtrendtime": {
   "name": "Trend-based Fib time",
   "n": 3,
   "inputs": [],
   "levels": [
    {
     "v": 0,
     "color": "#787b86",
     "on": true
    },
    {
     "v": 0.382,
     "color": "#ff9800",
     "on": true
    },
    {
     "v": 0.5,
     "color": "#4caf50",
     "on": true
    },
    {
     "v": 0.618,
     "color": "#089981",
     "on": true
    },
    {
     "v": 1,
     "color": "#787b86",
     "on": true
    },
    {
     "v": 1.382,
     "color": "#f23645",
     "on": true
    },
    {
     "v": 1.618,
     "color": "#2962ff",
     "on": true
    },
    {
     "v": 2,
     "color": "#9c27b0",
     "on": true
    },
    {
     "v": 2.618,
     "color": "#f23645",
     "on": true
    },
    {
     "v": 3,
     "color": "#9c27b0",
     "on": false
    },
    {
     "v": 3.618,
     "color": "#9c27b0",
     "on": true
    },
    {
     "v": 4.236,
     "color": "#e91e63",
     "on": true
    }
   ],
   "can": [
    "color",
    "line",
    "fill",
    "labels"
   ]
  },
  "fibcircles": {
   "name": "Fib circles",
   "n": 2,
   "inputs": [],
   "levels": [
    {
     "v": 0.236,
     "color": "#f23645",
     "on": true
    },
    {
     "v": 0.382,
     "color": "#ff9800",
     "on": true
    },
    {
     "v": 0.5,
     "color": "#4caf50",
     "on": true
    },
    {
     "v": 0.618,
     "color": "#089981",
     "on": true
    },
    {
     "v": 0.786,
     "color": "#00bcd4",
     "on": true
    },
    {
     "v": 1,
     "color": "#787b86",
     "on": true
    },
    {
     "v": 1.618,
     "color": "#2962ff",
     "on": true
    },
    {
     "v": 2.618,
     "color": "#f23645",
     "on": true
    }
   ],
   "can": [
    "color",
    "line",
    "fill",
    "labels"
   ]
  },
  "fibspiral": {
   "name": "Fib spiral",
   "n": 2,
   "inputs": [],
   "can": [
    "color",
    "line"
   ]
  },
  "fibarcs": {
   "name": "Fib speed resistance arcs",
   "n": 2,
   "inputs": [],
   "levels": [
    {
     "v": 0.236,
     "color": "#f23645",
     "on": true
    },
    {
     "v": 0.382,
     "color": "#ff9800",
     "on": true
    },
    {
     "v": 0.5,
     "color": "#4caf50",
     "on": true
    },
    {
     "v": 0.618,
     "color": "#089981",
     "on": true
    },
    {
     "v": 0.786,
     "color": "#00bcd4",
     "on": true
    },
    {
     "v": 1,
     "color": "#787b86",
     "on": true
    }
   ],
   "can": [
    "color",
    "line",
    "fill",
    "labels"
   ]
  },
  "fibwedge": {
   "name": "Fib wedge",
   "n": 3,
   "inputs": [],
   "levels": [
    {
     "v": 0.236,
     "color": "#f23645",
     "on": true
    },
    {
     "v": 0.382,
     "color": "#ff9800",
     "on": true
    },
    {
     "v": 0.5,
     "color": "#4caf50",
     "on": true
    },
    {
     "v": 0.618,
     "color": "#089981",
     "on": true
    },
    {
     "v": 0.786,
     "color": "#00bcd4",
     "on": true
    },
    {
     "v": 1,
     "color": "#787b86",
     "on": true
    }
   ],
   "can": [
    "color",
    "line",
    "fill",
    "labels"
   ]
  },
  "pitchfan": {
   "name": "Pitchfan",
   "n": 3,
   "inputs": [],
   "levels": [
    {
     "v": 0,
     "color": "#787b86",
     "on": true
    },
    {
     "v": 0.236,
     "color": "#f23645",
     "on": true
    },
    {
     "v": 0.382,
     "color": "#ff9800",
     "on": true
    },
    {
     "v": 0.5,
     "color": "#4caf50",
     "on": true
    },
    {
     "v": 0.618,
     "color": "#089981",
     "on": true
    },
    {
     "v": 0.786,
     "color": "#00bcd4",
     "on": true
    },
    {
     "v": 1,
     "color": "#787b86",
     "on": true
    }
   ],
   "can": [
    "color",
    "line",
    "fill",
    "labels"
   ]
  },
  "gannbox": {
   "name": "Gann box",
   "n": 2,
   "inputs": [],
   "levels": [
    {
     "v": 0,
     "color": "#787b86",
     "on": true
    },
    {
     "v": 0.25,
     "color": "#ff9800",
     "on": true
    },
    {
     "v": 0.382,
     "color": "#ff9800",
     "on": true
    },
    {
     "v": 0.5,
     "color": "#4caf50",
     "on": true
    },
    {
     "v": 0.618,
     "color": "#089981",
     "on": true
    },
    {
     "v": 0.75,
     "color": "#00bcd4",
     "on": true
    },
    {
     "v": 1,
     "color": "#787b86",
     "on": true
    }
   ],
   "can": [
    "color",
    "line",
    "fill",
    "labels"
   ]
  },
  "gannfixed": {
   "name": "Gann square fixed",
   "n": 2,
   "inputs": [
    {
     "key": "arcs",
     "label": "Arcs",
     "type": "bool",
     "def": true
    },
    {
     "key": "fan",
     "label": "Fan",
     "type": "bool",
     "def": true
    }
   ],
   "levels": [
    {
     "v": 0,
     "color": "#787b86",
     "on": true
    },
    {
     "v": 0.25,
     "color": "#ff9800",
     "on": true
    },
    {
     "v": 0.382,
     "color": "#ff9800",
     "on": true
    },
    {
     "v": 0.5,
     "color": "#4caf50",
     "on": true
    },
    {
     "v": 0.618,
     "color": "#089981",
     "on": true
    },
    {
     "v": 0.75,
     "color": "#00bcd4",
     "on": true
    },
    {
     "v": 1,
     "color": "#787b86",
     "on": true
    }
   ],
   "can": [
    "color",
    "line",
    "fill",
    "labels"
   ]
  },
  "gannsquare": {
   "name": "Gann square",
   "n": 2,
   "inputs": [
    {
     "key": "arcs",
     "label": "Arcs",
     "type": "bool",
     "def": true
    },
    {
     "key": "fan",
     "label": "Fan",
     "type": "bool",
     "def": true
    }
   ],
   "levels": [
    {
     "v": 0,
     "color": "#787b86",
     "on": true
    },
    {
     "v": 0.25,
     "color": "#ff9800",
     "on": true
    },
    {
     "v": 0.382,
     "color": "#ff9800",
     "on": true
    },
    {
     "v": 0.5,
     "color": "#4caf50",
     "on": true
    },
    {
     "v": 0.618,
     "color": "#089981",
     "on": true
    },
    {
     "v": 0.75,
     "color": "#00bcd4",
     "on": true
    },
    {
     "v": 1,
     "color": "#787b86",
     "on": true
    }
   ],
   "can": [
    "color",
    "line",
    "fill",
    "labels"
   ]
  },
  "gannfan": {
   "name": "Gann fan",
   "n": 2,
   "inputs": [],
   "levels": [
    {
     "v": 0.125,
     "color": "#f23645",
     "on": true
    },
    {
     "v": 0.25,
     "color": "#ff9800",
     "on": true
    },
    {
     "v": 0.333333,
     "color": "#4caf50",
     "on": true
    },
    {
     "v": 0.5,
     "color": "#089981",
     "on": true
    },
    {
     "v": 1,
     "color": "#2962ff",
     "on": true
    },
    {
     "v": 2,
     "color": "#00bcd4",
     "on": true
    },
    {
     "v": 3,
     "color": "#4caf50",
     "on": true
    },
    {
     "v": 4,
     "color": "#ff9800",
     "on": true
    },
    {
     "v": 8,
     "color": "#f23645",
     "on": true
    }
   ],
   "can": [
    "color",
    "line",
    "labels"
   ]
  },
  "infoline": {
   "name": "Info line",
   "n": 2,
   "inputs": [
    {
     "key": "showPrice",
     "label": "Price change",
     "type": "bool",
     "def": true
    },
    {
     "key": "showBars",
     "label": "Bars and duration",
     "type": "bool",
     "def": true
    },
    {
     "key": "showAngle",
     "label": "Angles",
     "type": "bool",
     "def": true
    }
   ],
   "can": [
    "color",
    "line",
    "labels"
   ]
  },
  "trendangle": {
   "name": "Trend angle",
   "n": 2,
   "inputs": [],
   "can": [
    "color",
    "line",
    "labels"
   ]
  },
  "crossline": {
   "name": "Cross line",
   "n": 1,
   "inputs": [],
   "can": [
    "color",
    "line"
   ]
  },
  "regression": {
   "name": "Regression trend",
   "n": 2,
   "inputs": [
    {
     "key": "source",
     "label": "Source",
     "type": "select",
     "def": "close",
     "options": [
      [
       "close",
       "Close"
      ],
      [
       "hlc3",
       "(H+L+C)/3"
      ],
      [
       "ohlc4",
       "(O+H+L+C)/4"
      ],
      [
       "hl2",
       "(H+L)/2"
      ],
      [
       "open",
       "Open"
      ]
     ]
    },
    {
     "key": "upDev",
     "label": "Upper deviation",
     "type": "number",
     "def": 2,
     "min": 0,
     "max": 10
    },
    {
     "key": "downDev",
     "label": "Lower deviation",
     "type": "number",
     "def": 2,
     "min": 0,
     "max": 10
    },
    {
     "key": "showUp",
     "label": "Upper line",
     "type": "bool",
     "def": true
    },
    {
     "key": "showDown",
     "label": "Lower line",
     "type": "bool",
     "def": true
    },
    {
     "key": "pearson",
     "label": "Show Pearson correlation",
     "type": "bool",
     "def": true
    },
    {
     "key": "extendLeft",
     "label": "Extend left",
     "type": "bool",
     "def": false
    },
    {
     "key": "extendRight",
     "label": "Extend right",
     "type": "bool",
     "def": false
    }
   ],
   "can": [
    "color",
    "line",
    "fill",
    "labels"
   ]
  },
  "flattop": {
   "name": "Flat top/bottom",
   "n": 3,
   "inputs": [],
   "can": [
    "color",
    "line",
    "fill"
   ]
  },
  "disjoint": {
   "name": "Disjoint channel",
   "n": 3,
   "inputs": [],
   "can": [
    "color",
    "line",
    "fill"
   ]
  },
  "posforecast": {
   "name": "Position forecast",
   "n": 2,
   "inputs": [],
   "can": [
    "color",
    "line",
    "fill",
    "labels"
   ]
  },
  "barspattern": {
   "name": "Bars pattern",
   "n": 2,
   "inputs": [
    {
     "key": "mode",
     "label": "Display",
     "type": "select",
     "def": "candles",
     "options": [
      [
       "candles",
       "Candles"
      ],
      [
       "bars",
       "Bars (OHLC)"
      ],
      [
       "line",
       "Line"
      ]
     ]
    },
    {
     "key": "mirror",
     "label": "Mirrored (price)",
     "type": "bool",
     "def": false
    },
    {
     "key": "flip",
     "label": "Flipped (time)",
     "type": "bool",
     "def": false
    },
    {
     "key": "opacity",
     "label": "Opacity (%)",
     "type": "number",
     "def": 50,
     "min": 5,
     "max": 100
    }
   ],
   "can": [
    "color",
    "line",
    "labels"
   ]
  },
  "ghostfeed": {
   "name": "Ghost feed",
   "n": 4,
   "inputs": [
    {
     "key": "noise",
     "label": "Noise (%)",
     "type": "number",
     "def": 80,
     "min": 0,
     "max": 400
    },
    {
     "key": "seed",
     "label": "Random seed",
     "type": "number",
     "def": 7,
     "min": 1,
     "max": 99999
    }
   ],
   "can": [
    "color",
    "line"
   ]
  },
  "sector": {
   "name": "Sector",
   "n": 3,
   "inputs": [],
   "can": [
    "color",
    "line",
    "fill"
   ]
  },
  "avwap": {
   "name": "Anchored VWAP",
   "n": 1,
   "inputs": [
    {
     "key": "source",
     "label": "Source",
     "type": "select",
     "def": "hlc3",
     "options": [
      [
       "close",
       "Close"
      ],
      [
       "hlc3",
       "(H+L+C)/3"
      ],
      [
       "ohlc4",
       "(O+H+L+C)/4"
      ],
      [
       "hl2",
       "(H+L)/2"
      ],
      [
       "open",
       "Open"
      ]
     ]
    },
    {
     "key": "band1",
     "label": "Band 1",
     "type": "bool",
     "def": true
    },
    {
     "key": "mult1",
     "label": "Band 1 multiplier",
     "type": "number",
     "def": 1,
     "min": 0.1,
     "max": 10
    },
    {
     "key": "band2",
     "label": "Band 2",
     "type": "bool",
     "def": false
    },
    {
     "key": "mult2",
     "label": "Band 2 multiplier",
     "type": "number",
     "def": 2,
     "min": 0.1,
     "max": 10
    },
    {
     "key": "band3",
     "label": "Band 3",
     "type": "bool",
     "def": false
    },
    {
     "key": "mult3",
     "label": "Band 3 multiplier",
     "type": "number",
     "def": 3,
     "min": 0.1,
     "max": 10
    }
   ],
   "can": [
    "color",
    "line",
    "fill",
    "labels"
   ]
  },
  "vprofile": {
   "name": "Fixed range volume profile",
   "n": 2,
   "inputs": [
    {
     "key": "rowSize",
     "label": "Ticks per row",
     "type": "number",
     "def": 24,
     "min": 1,
     "max": 100000
    },
    {
     "key": "volume",
     "label": "Volume",
     "type": "select",
     "def": "updown",
     "options": [
      [
       "updown",
       "Up/Down"
      ],
      [
       "total",
       "Total"
      ],
      [
       "delta",
       "Delta"
      ]
     ]
    },
    {
     "key": "valueArea",
     "label": "Value area volume (%)",
     "type": "number",
     "def": 70,
     "min": 1,
     "max": 100
    },
    {
     "key": "extendRight",
     "label": "Extend POC right",
     "type": "bool",
     "def": true
    },
    {
     "key": "showVA",
     "label": "Highlight value area",
     "type": "bool",
     "def": true
    },
    {
     "key": "showProfile",
     "label": "Volume profile",
     "type": "bool",
     "def": true
    },
    {
     "key": "showValues",
     "label": "Values",
     "type": "bool",
     "def": false
    },
    {
     "key": "valuesColor",
     "label": "Values",
     "type": "color",
     "def": "#787b86"
    },
    {
     "key": "widthPct",
     "label": "Width (% of range)",
     "type": "number",
     "def": 40,
     "min": 5,
     "max": 100
    },
    {
     "key": "placement",
     "label": "Placement",
     "type": "select",
     "def": "left",
     "options": [
      [
       "left",
       "Left"
      ],
      [
       "right",
       "Right"
      ]
     ]
    },
    {
     "key": "upColor",
     "label": "Up volume",
     "type": "color",
     "def": "#089981"
    },
    {
     "key": "downColor",
     "label": "Down volume",
     "type": "color",
     "def": "#f23645"
    },
    {
     "key": "vaUpColor",
     "label": "Value area up",
     "type": "color",
     "def": "#26a69a"
    },
    {
     "key": "vaDownColor",
     "label": "Value area down",
     "type": "color",
     "def": "#ef5350"
    },
    {
     "key": "opacity",
     "label": "Bar opacity (%)",
     "type": "number",
     "def": 45,
     "min": 5,
     "max": 100
    },
    {
     "key": "showVAH",
     "label": "VAH",
     "type": "bool",
     "def": true
    },
    {
     "key": "vAHColor",
     "label": "VAH",
     "type": "color",
     "def": "#ffeb3b"
    },
    {
     "key": "vAHWidth",
     "label": "VAH",
     "type": "width",
     "def": 1
    },
    {
     "key": "showVAL",
     "label": "VAL",
     "type": "bool",
     "def": true
    },
    {
     "key": "vALColor",
     "label": "VAL",
     "type": "color",
     "def": "#ffeb3b"
    },
    {
     "key": "vALWidth",
     "label": "VAL",
     "type": "width",
     "def": 1
    },
    {
     "key": "showPoc",
     "label": "POC",
     "type": "bool",
     "def": true
    },
    {
     "key": "pocColor",
     "label": "POC",
     "type": "color",
     "def": "#f23645"
    },
    {
     "key": "pocWidth",
     "label": "POC",
     "type": "width",
     "def": 2
    },
    {
     "key": "showDevPoc",
     "label": "Developing POC",
     "type": "bool",
     "def": false
    },
    {
     "key": "devPocColor",
     "label": "Developing POC",
     "type": "color",
     "def": "#787b86"
    },
    {
     "key": "devPocWidth",
     "label": "Developing POC",
     "type": "width",
     "def": 1
    },
    {
     "key": "showDevVA",
     "label": "Developing VA",
     "type": "bool",
     "def": false
    },
    {
     "key": "devVAColor",
     "label": "Developing VA",
     "type": "color",
     "def": "#00bcd4"
    },
    {
     "key": "devVAWidth",
     "label": "Developing VA",
     "type": "width",
     "def": 1
    }
   ],
   "can": [
    "labels"
   ]
  },
  "avprofile": {
   "name": "Anchored volume profile",
   "n": 1,
   "inputs": [
    {
     "key": "rowSize",
     "label": "Ticks per row",
     "type": "number",
     "def": 24,
     "min": 1,
     "max": 100000
    },
    {
     "key": "volume",
     "label": "Volume",
     "type": "select",
     "def": "updown",
     "options": [
      [
       "updown",
       "Up/Down"
      ],
      [
       "total",
       "Total"
      ],
      [
       "delta",
       "Delta"
      ]
     ]
    },
    {
     "key": "extendRight",
     "label": "Extend POC right",
     "type": "bool",
     "def": true
    },
    {
     "key": "showProfile",
     "label": "Volume profile",
     "type": "bool",
     "def": true
    },
    {
     "key": "showValues",
     "label": "Values",
     "type": "bool",
     "def": false
    },
    {
     "key": "valuesColor",
     "label": "Values",
     "type": "color",
     "def": "#787b86"
    },
    {
     "key": "widthPct",
     "label": "Width (%)",
     "type": "number",
     "def": 30,
     "min": 5,
     "max": 100
    },
    {
     "key": "dock",
     "label": "Stick to chart edge",
     "type": "select",
     "def": "none",
     "options": [
      [
       "none",
       "No (at anchor)"
      ],
      [
       "left",
       "Left"
      ],
      [
       "right",
       "Right"
      ]
     ]
    },
    {
     "key": "placement",
     "label": "Placement (not stuck)",
     "type": "select",
     "def": "left",
     "options": [
      [
       "left",
       "Left"
      ],
      [
       "right",
       "Right"
      ]
     ]
    },
    {
     "key": "upColor",
     "label": "Up volume",
     "type": "color",
     "def": "#089981"
    },
    {
     "key": "downColor",
     "label": "Down volume",
     "type": "color",
     "def": "#f23645"
    },
    {
     "key": "opacity",
     "label": "Bar opacity (%)",
     "type": "number",
     "def": 45,
     "min": 5,
     "max": 100
    },
    {
     "key": "showPoc",
     "label": "POC",
     "type": "bool",
     "def": true
    },
    {
     "key": "pocColor",
     "label": "POC",
     "type": "color",
     "def": "#f23645"
    },
    {
     "key": "pocWidth",
     "label": "POC",
     "type": "width",
     "def": 2
    },
    {
     "key": "showDevPoc",
     "label": "Developing POC",
     "type": "bool",
     "def": false
    },
    {
     "key": "devPocColor",
     "label": "Developing POC",
     "type": "color",
     "def": "#787b86"
    },
    {
     "key": "devPocWidth",
     "label": "Developing POC",
     "type": "width",
     "def": 1
    }
   ],
   "can": [
    "color",
    "labels"
   ]
  },
  "pricerange": {
   "name": "Price range",
   "n": 2,
   "inputs": [],
   "can": [
    "color",
    "line",
    "fill",
    "labels"
   ]
  },
  "daterange": {
   "name": "Date range",
   "n": 2,
   "inputs": [],
   "can": [
    "color",
    "line",
    "fill",
    "labels"
   ]
  },
  "pitchfork": {
   "name": "Pitchfork",
   "n": 3,
   "inputs": [
    {
     "key": "extendLines",
     "label": "Extend lines",
     "type": "bool",
     "def": true
    }
   ],
   "levels": [
    {
     "v": 0.25,
     "color": "#ff9800",
     "on": false
    },
    {
     "v": 0.382,
     "color": "#ff9800",
     "on": false
    },
    {
     "v": 0.5,
     "color": "#089981",
     "on": true
    },
    {
     "v": 0.618,
     "color": "#4caf50",
     "on": false
    },
    {
     "v": 0.75,
     "color": "#00bcd4",
     "on": false
    },
    {
     "v": 1,
     "color": "#2962ff",
     "on": true
    },
    {
     "v": 1.5,
     "color": "#9c27b0",
     "on": false
    },
    {
     "v": 1.75,
     "color": "#e91e63",
     "on": false
    },
    {
     "v": 2,
     "color": "#f23645",
     "on": false
    }
   ],
   "can": [
    "color",
    "line",
    "fill"
   ]
  },
  "schiff": {
   "name": "Schiff pitchfork",
   "n": 3,
   "inputs": [
    {
     "key": "extendLines",
     "label": "Extend lines",
     "type": "bool",
     "def": true
    }
   ],
   "levels": [
    {
     "v": 0.25,
     "color": "#ff9800",
     "on": false
    },
    {
     "v": 0.382,
     "color": "#ff9800",
     "on": false
    },
    {
     "v": 0.5,
     "color": "#089981",
     "on": true
    },
    {
     "v": 0.618,
     "color": "#4caf50",
     "on": false
    },
    {
     "v": 0.75,
     "color": "#00bcd4",
     "on": false
    },
    {
     "v": 1,
     "color": "#2962ff",
     "on": true
    },
    {
     "v": 1.5,
     "color": "#9c27b0",
     "on": false
    },
    {
     "v": 1.75,
     "color": "#e91e63",
     "on": false
    },
    {
     "v": 2,
     "color": "#f23645",
     "on": false
    }
   ],
   "can": [
    "color",
    "line",
    "fill"
   ]
  },
  "schiffmod": {
   "name": "Modified Schiff pitchfork",
   "n": 3,
   "inputs": [
    {
     "key": "extendLines",
     "label": "Extend lines",
     "type": "bool",
     "def": true
    }
   ],
   "levels": [
    {
     "v": 0.25,
     "color": "#ff9800",
     "on": false
    },
    {
     "v": 0.382,
     "color": "#ff9800",
     "on": false
    },
    {
     "v": 0.5,
     "color": "#089981",
     "on": true
    },
    {
     "v": 0.618,
     "color": "#4caf50",
     "on": false
    },
    {
     "v": 0.75,
     "color": "#00bcd4",
     "on": false
    },
    {
     "v": 1,
     "color": "#2962ff",
     "on": true
    },
    {
     "v": 1.5,
     "color": "#9c27b0",
     "on": false
    },
    {
     "v": 1.75,
     "color": "#e91e63",
     "on": false
    },
    {
     "v": 2,
     "color": "#f23645",
     "on": false
    }
   ],
   "can": [
    "color",
    "line",
    "fill"
   ]
  },
  "insidefork": {
   "name": "Inside pitchfork",
   "n": 3,
   "inputs": [
    {
     "key": "extendLines",
     "label": "Extend lines",
     "type": "bool",
     "def": true
    }
   ],
   "levels": [
    {
     "v": 0.25,
     "color": "#ff9800",
     "on": false
    },
    {
     "v": 0.382,
     "color": "#ff9800",
     "on": false
    },
    {
     "v": 0.5,
     "color": "#089981",
     "on": true
    },
    {
     "v": 0.618,
     "color": "#4caf50",
     "on": false
    },
    {
     "v": 0.75,
     "color": "#00bcd4",
     "on": false
    },
    {
     "v": 1,
     "color": "#2962ff",
     "on": true
    },
    {
     "v": 1.5,
     "color": "#9c27b0",
     "on": false
    },
    {
     "v": 1.75,
     "color": "#e91e63",
     "on": false
    },
    {
     "v": 2,
     "color": "#f23645",
     "on": false
    }
   ],
   "can": [
    "color",
    "line",
    "fill"
   ]
  },
  "xabcd": {
   "name": "XABCD pattern",
   "n": 5,
   "inputs": [],
   "can": [
    "color",
    "line",
    "fill",
    "labels"
   ]
  },
  "cypher": {
   "name": "Cypher pattern",
   "n": 5,
   "inputs": [],
   "can": [
    "color",
    "line",
    "fill",
    "labels"
   ]
  },
  "headshoulders": {
   "name": "Head and shoulders",
   "n": 7,
   "inputs": [],
   "can": [
    "color",
    "line",
    "fill",
    "labels"
   ]
  },
  "abcd": {
   "name": "ABCD pattern",
   "n": 4,
   "inputs": [],
   "can": [
    "color",
    "line",
    "labels"
   ]
  },
  "tripattern": {
   "name": "Triangle pattern",
   "n": 4,
   "inputs": [],
   "can": [
    "color",
    "line",
    "fill",
    "labels"
   ]
  },
  "threedrives": {
   "name": "Three drives pattern",
   "n": 7,
   "inputs": [],
   "can": [
    "color",
    "line",
    "labels"
   ]
  },
  "cyclelines": {
   "name": "Cyclic lines",
   "n": 2,
   "inputs": [
    {
     "key": "both",
     "label": "In both directions",
     "type": "bool",
     "def": false
    }
   ],
   "can": [
    "color",
    "line"
   ]
  },
  "timecycles": {
   "name": "Time cycles",
   "n": 2,
   "inputs": [
    {
     "key": "both",
     "label": "In both directions",
     "type": "bool",
     "def": false
    }
   ],
   "can": [
    "color",
    "line",
    "fill"
   ]
  },
  "sine": {
   "name": "Sine line",
   "n": 2,
   "inputs": [],
   "can": [
    "color",
    "line"
   ]
  },
  "brush": {
   "name": "Brush",
   "n": 0,
   "inputs": [],
   "can": [
    "color"
   ],
   "size": "Pen width"
  },
  "highlighter": {
   "name": "Highlighter",
   "n": 0,
   "color": "#ff9800",
   "inputs": [],
   "can": [
    "color"
   ],
   "size": "Pen width"
  },
  "arrowmarker": {
   "name": "Arrow marker",
   "n": 2,
   "color": "#2962ff",
   "inputs": [],
   "can": [
    "color",
    "text"
   ],
   "size": "Size"
  },
  "arrowup": {
   "name": "Arrow mark up",
   "n": 1,
   "color": "#089981",
   "inputs": [],
   "can": [
    "color",
    "text"
   ],
   "size": "Size"
  },
  "arrowdown": {
   "name": "Arrow mark down",
   "n": 1,
   "color": "#f23645",
   "inputs": [],
   "can": [
    "color",
    "text"
   ],
   "size": "Size"
  },
  "rotrect": {
   "name": "Rotated rectangle",
   "n": 3,
   "inputs": [],
   "can": [
    "color",
    "line",
    "fill"
   ]
  },
  "path": {
   "name": "Path",
   "n": 0,
   "inputs": [
    {
     "key": "endArrow",
     "label": "Arrow at the end",
     "type": "bool",
     "def": true
    },
    {
     "key": "startArrow",
     "label": "Arrow at the start",
     "type": "bool",
     "def": false
    }
   ],
   "can": [
    "color",
    "line"
   ]
  },
  "circle": {
   "name": "Circle",
   "n": 2,
   "inputs": [],
   "can": [
    "color",
    "line",
    "fill"
   ]
  },
  "ellipse": {
   "name": "Ellipse",
   "n": 2,
   "inputs": [],
   "can": [
    "color",
    "line",
    "fill"
   ]
  },
  "polyline": {
   "name": "Polyline",
   "n": 0,
   "inputs": [],
   "can": [
    "color",
    "line",
    "fill"
   ]
  },
  "triangle": {
   "name": "Triangle",
   "n": 3,
   "inputs": [],
   "can": [
    "color",
    "line",
    "fill"
   ]
  },
  "arc": {
   "name": "Arc",
   "n": 3,
   "inputs": [],
   "can": [
    "color",
    "line",
    "fill"
   ]
  },
  "curve": {
   "name": "Curve",
   "n": 2,
   "inputs": [],
   "can": [
    "color",
    "line"
   ]
  },
  "doublecurve": {
   "name": "Double curve",
   "n": 2,
   "inputs": [],
   "can": [
    "color",
    "line"
   ]
  },
  "note": {
   "name": "Note",
   "n": 1,
   "color": "#2962ff",
   "inputs": [
    {
     "key": "side",
     "label": "Position",
     "type": "select",
     "def": "auto",
     "options": [
      [
       "auto",
       "Automatic"
      ],
      [
       "up",
       "Above the point"
      ],
      [
       "down",
       "Below the point"
      ]
     ]
    }
   ],
   "can": [
    "color",
    "text"
   ],
   "size": "Font size"
  },
  "pricenote": {
   "name": "Price note",
   "n": 2,
   "color": "#2962ff",
   "inputs": [],
   "can": [
    "color",
    "text"
   ],
   "size": "Font size"
  },
  "pin": {
   "name": "Pin",
   "n": 1,
   "color": "#f23645",
   "inputs": [],
   "can": [
    "color",
    "text"
   ],
   "size": "Size"
  },
  "table": {
   "name": "Table",
   "n": 1,
   "color": "#2962ff",
   "inputs": [
    {
     "key": "header",
     "label": "Highlight the first row",
     "type": "bool",
     "def": true
    },
    {
     "key": "fixed",
     "label": "Pin to the screen (does not move with the chart)",
     "type": "bool",
     "def": false
    }
   ],
   "can": [
    "color"
   ],
   "size": "Font size"
  },
  "callout": {
   "name": "Callout",
   "n": 2,
   "color": "#2962ff",
   "inputs": [],
   "can": [
    "color",
    "text"
   ],
   "size": "Font size"
  },
  "comment": {
   "name": "Comment",
   "n": 1,
   "color": "#2962ff",
   "inputs": [],
   "can": [
    "color",
    "text"
   ],
   "size": "Font size"
  },
  "pricelabel": {
   "name": "Price label",
   "n": 1,
   "color": "#2962ff",
   "inputs": [],
   "can": [
    "color"
   ],
   "size": "Font size"
  },
  "signpost": {
   "name": "Signpost",
   "n": 2,
   "color": "#2962ff",
   "inputs": [],
   "can": [
    "color",
    "text"
   ],
   "size": "Font size"
  },
  "flagmark": {
   "name": "Flag mark",
   "n": 1,
   "color": "#2962ff",
   "inputs": [],
   "can": [
    "color"
   ],
   "size": "Size"
  },
  "image": {
   "name": "Image",
   "n": 1,
   "inputs": [
    {
     "key": "size",
     "label": "Width (px)",
     "type": "number",
     "def": 240,
     "min": 24,
     "max": 2400
    },
    {
     "key": "opacity",
     "label": "Opacity (%)",
     "type": "number",
     "def": 100,
     "min": 5,
     "max": 100
    }
   ],
   "can": []
  },
  "xpost": {
   "name": "X post",
   "n": 1,
   "inputs": [],
   "can": [],
   "size": "Font size"
  },
  "idea": {
   "name": "Idea",
   "n": 1,
   "inputs": [],
   "can": [],
   "size": "Font size"
  },
  "emoji": {
   "name": "Emojis",
   "n": 1,
   "inputs": [
    {
     "key": "size",
     "label": "Size (px)",
     "type": "number",
     "def": 44,
     "min": 14,
     "max": 800
    },
    {
     "key": "angle",
     "label": "Rotation (°)",
     "type": "number",
     "def": 0,
     "min": 0,
     "max": 359
    }
   ],
   "can": []
  },
  "sticker": {
   "name": "Stickers",
   "n": 1,
   "inputs": [
    {
     "key": "size",
     "label": "Size (px)",
     "type": "number",
     "def": 110,
     "min": 14,
     "max": 800
    },
    {
     "key": "angle",
     "label": "Rotation (°)",
     "type": "number",
     "def": 0,
     "min": 0,
     "max": 359
    }
   ],
   "can": []
  },
  "iconmark": {
   "name": "Icons",
   "n": 1,
   "color": "#2962ff",
   "inputs": [
    {
     "key": "size",
     "label": "Size (px)",
     "type": "number",
     "def": 40,
     "min": 14,
     "max": 800
    },
    {
     "key": "angle",
     "label": "Rotation (°)",
     "type": "number",
     "def": 0,
     "min": 0,
     "max": 359
    }
   ],
   "can": [
    "color"
   ]
  },
  "optCallWall": {
   "name": "Call wall (highest call open interest)",
   "n": 0,
   "data": true,
   "inputs": [
    {
     "key": "exp",
     "label": "Expiry",
     "type": "select",
     "def": "front",
     "options": [
      [
       "front",
       "Next expiry"
      ],
      [
       "all",
       "Alle Verfälle zusammen"
      ]
     ]
    },
    {
     "key": "showPrice",
     "label": "Preis in der Beschriftung",
     "type": "bool",
     "def": true
    }
   ],
   "can": [
    "color",
    "line",
    "labels"
   ]
  },
  "optPutWall": {
   "name": "Put wall (highest put open interest)",
   "n": 0,
   "data": true,
   "inputs": [
    {
     "key": "exp",
     "label": "Expiry",
     "type": "select",
     "def": "front",
     "options": [
      [
       "front",
       "Next expiry"
      ],
      [
       "all",
       "Alle Verfälle zusammen"
      ]
     ]
    },
    {
     "key": "showPrice",
     "label": "Preis in der Beschriftung",
     "type": "bool",
     "def": true
    }
   ],
   "can": [
    "color",
    "line",
    "labels"
   ]
  },
  "optMaxPain": {
   "name": "Max pain",
   "n": 0,
   "data": true,
   "inputs": [
    {
     "key": "exp",
     "label": "Expiry",
     "type": "select",
     "def": "front",
     "options": [
      [
       "front",
       "Next expiry"
      ],
      [
       "all",
       "Alle Verfälle zusammen"
      ]
     ]
    },
    {
     "key": "showPrice",
     "label": "Preis in der Beschriftung",
     "type": "bool",
     "def": true
    }
   ],
   "can": [
    "color",
    "line",
    "labels"
   ]
  },
  "optProfile": {
   "name": "Options-Profil · Open Interest",
   "n": 0,
   "data": true,
   "inputs": [
    {
     "key": "exp",
     "label": "Expiry",
     "type": "select",
     "def": "front",
     "options": [
      [
       "front",
       "Next expiry"
      ],
      [
       "all",
       "Alle Verfälle zusammen"
      ]
     ]
    },
    {
     "key": "metric",
     "label": "Balken aus",
     "type": "select",
     "def": "oi",
     "options": [
      [
       "oi",
       "Open interest"
      ],
      [
       "vol",
       "Optionsvolumen (heute)"
      ]
     ]
    },
    {
     "key": "widthPct",
     "label": "Breite (% des Charts)",
     "type": "number",
     "def": 24,
     "min": 5,
     "max": 70
    },
    {
     "key": "callColor",
     "label": "Farbe Calls",
     "type": "color",
     "def": "#22ab94"
    },
    {
     "key": "putColor",
     "label": "Farbe Puts",
     "type": "color",
     "def": "#f23645"
    },
    {
     "key": "opacity",
     "label": "Opacity (%)",
     "type": "number",
     "def": 50,
     "min": 5,
     "max": 100
    }
   ],
   "can": [
    "labels"
   ]
  }
 },
 "chartTypes": [
  [
   "candles",
   "Candles"
  ],
  [
   "hollow",
   "Hollow candles"
  ],
  [
   "heikin",
   "Heikin Ashi"
  ],
  [
   "bars",
   "Bars (OHLC)"
  ],
  [
   "line",
   "Line"
  ],
  [
   "area",
   "Area"
  ],
  [
   "baseline",
   "Baseline"
  ]
 ],
 "icons": [
  "up",
  "down",
  "left",
  "right",
  "upright",
  "downright",
  "upleft",
  "downleft",
  "turndown",
  "turnup",
  "updown",
  "refresh",
  "caretup",
  "caretdown",
  "trendup",
  "trenddown",
  "bars",
  "candles",
  "dollar",
  "euro",
  "bitcoin",
  "percent",
  "target",
  "crosshair",
  "wallet",
  "bank",
  "scale",
  "briefcase",
  "pie",
  "coins",
  "factory",
  "oil",
  "check",
  "cross",
  "plus",
  "minus",
  "checkcircle",
  "crosscircle",
  "question",
  "info",
  "warning",
  "ban",
  "star",
  "heart",
  "flag",
  "bookmark",
  "tag",
  "bell",
  "lock",
  "unlock",
  "key",
  "eye",
  "search",
  "clock",
  "calendar",
  "hourglass",
  "n1",
  "n2",
  "n3",
  "n4",
  "n5",
  "n6",
  "n7",
  "n8",
  "n9",
  "nA",
  "nB",
  "nC",
  "nD",
  "nL",
  "nS",
  "rocket",
  "bulb",
  "bolt",
  "fire",
  "trophy",
  "crown",
  "diamond",
  "shield",
  "robot",
  "chat",
  "megaphone",
  "mail",
  "news",
  "phone",
  "home",
  "globe",
  "user",
  "thumbup",
  "thumbdown",
  "smile",
  "frown",
  "magnet",
  "gift",
  "coffee",
  "play",
  "pause",
  "stop",
  "sun",
  "moon",
  "cloud",
  "snow",
  "leaf",
  "paw",
  "plane",
  "car",
  "ship",
  "truck",
  "anchor",
  "mountain"
 ],
 "stickers": [
  "rocket",
  "moon",
  "bull",
  "bear",
  "diamond",
  "fire",
  "coin",
  "moneybag",
  "trophy",
  "target",
  "alarm",
  "bolt",
  "whale",
  "greencandle",
  "redcandle",
  "crown",
  "warnsign",
  "stopsign",
  "tothemoon",
  "hodl",
  "buythedip",
  "breakout",
  "fakeout",
  "long",
  "short",
  "entry",
  "exit",
  "takeprofit",
  "stoploss",
  "fomo",
  "wait",
  "news",
  "bullrun",
  "bearmarket",
  "oversold",
  "overbought",
  "confirmed",
  "notrade"
 ]
};
