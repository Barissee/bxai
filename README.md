<h1 align="center">bxai.one: free, open-source TradingView alternative</h1>

<p align="center">
  Stock and crypto charts, unlimited indicators, volume profile, alerts, screener, options data and paper trading.<br>
  Self-hosted, in English and German, on desktop, iPad and phone.
</p>

<p align="center">
  <a href="https://bxai.one/"><b>https://bxai.one/</b></a> ·
  <a href="#install">Install</a> ·
  <a href="web/README.md">Documentation</a> ·
  <a href="web/README.de.md">Deutsch</a>
</p>

<p align="center">
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/github/license/Barissee/bxai"></a>
  <a href="https://github.com/Barissee/bxai/releases"><img alt="Latest release" src="https://img.shields.io/github/v/release/Barissee/bxai"></a>
  <img alt="Node.js 20 or newer" src="https://img.shields.io/badge/node-%E2%89%A5%2020-brightgreen">
</p>

![bxai candlestick chart with Bollinger Bands, volume, RSI, drawing tools and a watchlist](docs/chart.png)

## Compared with TradingView's free plan

| | bxai | TradingView free |
| --- | --- | --- |
| Indicators per chart | **unlimited** | 2 |
| Price alerts | **100** | 3 |
| Charts side by side | **4** | 1 |
| Volume profile, market profile | **yes** | no |
| Bar replay on minute charts | **yes** | no |
| Custom timeframes | **yes** | no |
| Ads | **none** | yes |

<sub>TradingView's figures come from its [pricing page](https://www.tradingview.com/pricing/), as of December 26, 2026.
Not included in bxai: Pine Script, broker connections and the TradingView community.</sub>

## Connect your own Claude

![Claude marks support and resistance on a bxai chart, draws the trend line and sets a price alert](docs/claude.png)

Ask in plain words, and Claude reads the chart, draws on it, sets alerts or changes indicators, only in the account you allow.
[How to connect](web/README.md#connect-claude)

## What it looks like

| Four charts at once | Paper trading with stop loss and take profit |
| --- | --- |
| ![Four trading charts side by side with different symbols and timeframes](docs/charts-4.png) | ![Paper trading with open positions, market profile, stop loss and take profit on the chart](docs/paper-trading.png) |

<p align="center"><img alt="bxai trading chart on a phone" src="docs/phone.png" width="260"></p>

<sub>All pictures use made-up sample prices. The conversation with Claude is an example.</sub>

## Features

- **Charts:** candles, hollow candles, Heikin Ashi, bars, line, area and baseline, on any timeframe
- **19 indicators:** VWAP, RSI, MACD, Bollinger Bands, market profile (TPO), three-stage squeeze, RS rating, expected move and more
- **More than 90 drawing tools:** trend lines, channels, pitchforks, Fibonacci, Gann, chart patterns (XABCD, head and shoulders, …),
  brush, shapes, notes, tables, pictures, stickers, volume profile and anchored VWAP
- **Bar replay and paper trading:** go through the past candle by candle and trade it with play money
- **Alerts:** checked on the server and sent to your phone, even when the app is closed (needs an HTTPS address)
- **Options data for US stocks:** implied volatility, skew, max pain, open interest, gamma and options flow
- **Markets:** stock, ETF and crypto screener, heatmap, seasonality, news, earnings and economic calendar
- **Works with Claude:** connect your own Claude and let it read your charts, draw, set alerts, change indicators and paper trade,
  only in the account you allow ([how it works](web/README.md#connect-claude))
- **Accounts:** sign in with a password or passkey, and keep lists, drawings and settings in sync on all devices

## Install

You need [Node.js](https://nodejs.org) 20 or newer and your own TradingView account, because the quotes come from there.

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
- How much history and real-time data you get depends on your TradingView plan.
- Automatic Elliott wave detection is not included. You can [plug in your own](web/README.md#elliott-wave-engine).
- bxai is an independent project. It is not affiliated with or endorsed by TradingView.
- Nothing here is financial advice.

## Take part

Found a bug or missing something? [Open an issue](https://github.com/Barissee/bxai/issues/new/choose). Code is welcome too, see
[CONTRIBUTING.md](CONTRIBUTING.md). If bxai is useful to you, a star helps other people find it.

## License

[MIT](LICENSE). Third-party parts keep their own licenses, see [THIRD-PARTY.md](THIRD-PARTY.md). The chart is based on
TradingView Lightweight Charts™ (Apache 2.0).
