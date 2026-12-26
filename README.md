# https://bxai.one/

**A free, open-source alternative to TradingView that you run yourself.**

Charts, drawing tools, indicators, alerts, screeners, options data and paper trading in one web app.
No subscription, no ads, no locked features. Works on desktop, iPad and phone, in English and German.

## What you get

| | |
| --- | --- |
| **Charts** | Up to 4 charts side by side, any timeframe including custom ones, candles, hollow candles, Heikin Ashi, bars, line, area, baseline |
| **Indicators** | No limit per chart: SMA, EMA, WMA, VWAP, Bollinger, Donchian, RSI, MACD, Stochastic, ATR, CCI, TPO / Market Profile, 3-stage squeeze, 9-13 count, RS rating, expected move from option prices |
| **Drawing tools** | Trend lines, channels, the full Fibonacci and Gann set, volume profile, anchored VWAP, long/short positions, manual Elliott waves |
| **Bar replay** | Step through past candles on any timeframe and trade them on paper |
| **Paper trading** | Market, limit and stop orders with stop loss and take profit |
| **Alerts** | Up to 100 per account, with push notifications to your phone |
| **Watchlists** | As many lists as you like, live quotes, synced between your devices |
| **Markets** | Stock, ETF and crypto screener, heatmap, seasonality, earnings, dividends, economic calendar, news |
| **Options** | Implied volatility, skew, expected move, max pain, open interest and flow for US stocks |

TradingView's free plan shows one chart per tab and sells more charts, indicators and alerts in
[paid plans](https://www.tradingview.com/pricing/). Here, those limits don't exist or are the same for everyone.

**What bxai does not replace:** the market data. It loads quotes with *your own* TradingView account, so real-time data and
history depend on your plan there. Pine Script, broker connections and the TradingView community are not included either.

## Get started

You need [Node.js](https://nodejs.org) 20 or newer and your own TradingView account.

```
git clone https://github.com/Barissee/bxai.git
cd bxai/web
npm install
npm start
```

On first start, bxai asks for your TradingView login. It is stored only on your computer, in `web/.env`.
Then open http://localhost:3000 and create an account.

More details: [documentation](web/README.md) · [ausführliche Anleitung auf Deutsch](web/README.de.md)

## Good to know

- Quotes come from TradingView through an unofficial interface. It can stop working at any time, and TradingView's
  [terms](https://www.tradingview.com/policies/) restrict automated access and passing data on to others. Run bxai for
  yourself, and check the terms before you do.
- Automatic Elliott wave detection is not included. You can [plug in your own](web/README.md#elliott-wave-engine).
- bxai is an independent project. It is not affiliated with or endorsed by TradingView.
- Nothing here is financial advice.

## License

[MIT](LICENSE). Third-party parts keep their own licenses, see [THIRD-PARTY.md](THIRD-PARTY.md). The chart is based on
TradingView Lightweight Charts™ (Apache 2.0).
