# bxai documentation

[Deutsch (ausführlicher)](README.de.md)

## Install and start

```
npm install      # first time only
npm start
```

The site runs at http://localhost:3000 and is reachable only from your own computer. All data is stored next to `web/`:
accounts in `acc_data/`, options data in `opt_data/`, the candle archive in `candle_data/`.

On Windows, `start-server.bat` starts the server and restarts it after a crash.

## TradingView login (required)

The server does not start without login data. `npm start` asks for it once and writes it to `web/.env`. You can also copy
`.env.example` to `.env` and fill it in yourself.

- **Option A (recommended, works with 2FA):** the cookies `sessionid` and `sessionid_sign`. Sign in to tradingview.com, press
  F12, open Application → Cookies, and save them as `TV_SESSION` and `TV_SIGNATURE`.
- **Option B:** `TV_USERNAME` and `TV_PASSWORD` (only without 2FA).

If TradingView rejects the login, the top bar shows a login error and the site continues with freely available data. Edits to
`.env` are picked up while the server is running. To enter everything again, delete `.env` and restart.

Never share `.env`. It is listed in `.gitignore` and is never sent to the browser.

## Settings

Set these as environment variables.

| Name | Meaning |
| --- | --- |
| `PORT`, `HOST` | Server address (default: port 3000, this computer only) |
| `FV_ADMINS` | User names with admin rights, separated by commas. Create the account first, then set this and restart |
| `FV_HOSTS` | Additional allowed addresses, such as your own domain |
| `FV_REG_PER_DAY` | New accounts allowed per day (default 200) |
| `FV_WIDGET_USERS` | Accounts whose watchlist is public at `/api/widget/<account>` |
| `FV_PUSH_SUBJECT` | Your own address (`https://` or `mailto:`) for push notifications |
| `FV_BACKUP=1` | Daily backup to the folders in `FV_BACKUP_DISK` and `FV_BACKUP_CLOUD` (off by default) |
| `FV_OPTCOLLECT=0`, `FV_CANDLECOLLECT=0` | Turn off the options and candle collectors, which save data for watchlist symbols |
| `FV_ELLIOTT_ENGINE` | Path to your own Elliott wave engine |

## Keyboard shortcuts

| Keys | Action |
| --- | --- |
| Alt+R | Reset the view |
| Alt+T / Alt+H / Alt+V | Trend line / horizontal line / vertical line |
| Alt+F | Fibonacci retracement |
| Ctrl+Z / Ctrl+Y | Undo / redo |
| Delete / Esc | Delete the drawing / cancel |

## Elliott wave engine

No engine is included, so the Elliott button reports that none is installed. To add your own, write an ES module and put its
path in `FV_ELLIOTT_ENGINE`:

```js
// bars: [{ time (Unix seconds), open, high, low, close }]
export async function analyze(bars, { levels, patterns, fixed }) {
  return {
    pattern: {
      wave: 'IMPULSE',        // LEADING_DIAGONAL, ENDING_DIAGONAL, CORRECTION, TRIANGLE, COMBINATION, TRIPLE_COMBO
      degree: 'Primary',
      score: 0, normalized: 0,
      points: [{ time: 1783641600000, price: 57400, label: '0', projected: false } /* … */],  // time in ms
      subwaves: [],           // same structure
    },
  };
}
```

## Where things are

| Path | Purpose |
| --- | --- |
| `server.js` | Web server, REST API and WebSocket |
| `accounts.js`, `passkeys.js`, `limits.js` | Accounts, sign-in and rate limits |
| `datasource/` | Quotes, screener, calendar and options data |
| `alerts.js`, `push.js` | Price alerts and push notifications |
| `public/js/main.js` | Entry point of the web app |
| `public/js/bxchart/` | The chart, based on TradingView Lightweight Charts™ |
| `public/js/i18n.js` | English translations (the source language is German) |
| `test/timer.mjs` | Tests for the candle countdown: `node test/timer.mjs` |

Code comments are in German.
