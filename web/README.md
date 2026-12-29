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

## Connect Claude

bxai has a built-in connector (MCP with OAuth 2.1). Your own Claude can then read and change what you can do yourself in your
account: chart, indicators, drawings, watchlists, alerts, notes, settings, notifications and paper trading. It can also read
candles, quotes, news, calendars, the screener and options data.

- **Claude Code on the same computer:** run `claude mcp add --transport http bxai http://localhost:3000/mcp`, start Claude Code,
  type `/mcp` and sign in.
- **Claude on the web, desktop or phone:** these need an address Claude can reach over the internet, so bxai must run behind
  HTTPS on your own domain. Add the domain to `FV_HOSTS`, and have the proxy or tunnel pass on `Host` and
  `X-Forwarded-Proto: https`. Then open the account menu → "Connect to Claude …" and follow the steps there.

Good to know:

- You sign in on your own bxai page. Claude never sees your password, only a key you can remove in the account menu at any time.
- You choose between reading only and reading and changing. The last 40 changes can be undone in the account menu.
- Not possible for Claude: password, passkeys, sign-ins, deleting the account, the admin panel, uploading pictures.
- What Claude reads is sent to Anthropic, the company behind Claude.
- `acc_data/connector.json` holds the connections and the signing key. Keep it private. The daily backup leaves it out.
- Elliott wave analysis only works with [your own engine](#elliott-wave-engine).

## Drawing tools

Pick a tool on the left (small arrow or right-click opens the group) or with the pencil button on phones and tablets.

| Group | Tools |
| --- | --- |
| Lines | Trend line, ray, info line, extended line, trend angle, arrow, horizontal line and ray, vertical line, cross line |
| Channels and pitchforks | Parallel, regression, flat top/bottom and disjoint channel; standard, Schiff, modified Schiff and inside pitchfork |
| Fibonacci and Gann | 11 Fibonacci tools and 4 Gann tools |
| Patterns | XABCD, Cypher, head and shoulders, ABCD, triangle, three drives, five Elliott patterns drawn by hand, cyclic lines, time cycles, sine line |
| Forecast and measuring | Long and short position, position forecast, bar pattern, ghost feed, sector, anchored VWAP, volume profiles, price and date range |
| Brush, arrows and shapes | Brush, highlighter, arrow markers, rectangle, rotated rectangle, path, polyline, circle, ellipse, triangle, arc, curve, double curve |
| Notes | Text, note, price note, pin, table, callout, comment, price label, signpost, flag, picture, X post, idea |
| Pictures | Emojis, stickers and icons |

- Brush and highlighter stay active until you press "Done", Enter or Esc.
- Path and polyline end with a double-click, Enter, Esc, a right-click or "Done". Clicking the first point of a polyline closes it.
- Double-click a drawing to open its settings, or to edit the text of a note.
- Drawings are saved per symbol. Pictures are scaled down (up to 1000 px); all pictures of an account together may use about 2 MB.
- For an X post, the server asks X's public embed service for the name, text and date. If it does not answer, you can type them in.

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
| `connector.js` | Connecting Claude: sign-in (OAuth) and the `/mcp` interface |
| `connector-tools.js`, `connector-more.js`, `connector-draw.js`, `connector-kit.js` | The tools Claude can use |
| `connector-katalog.js` | Generated list of indicators and drawing tools for Claude |
| `datasource/` | Quotes, screener, calendar and options data |
| `datasource/xpost.js` | Name, text and date of an X post for the drawing of the same name |
| `alerts.js`, `push.js` | Price alerts and push notifications |
| `public/js/main.js` | Entry point of the web app |
| `public/js/connect.js`, `connections.js`, `remote.js` | Consent page, account menu entry, and showing changes made by Claude at once |
| `public/js/olderbars.js` | Loads older candles while you scroll back |
| `public/js/bxchart/` | The chart, based on TradingView Lightweight Charts™ |
| `public/js/drawings.js` | Drawing tools: selecting, moving, undo |
| `public/js/linetools.js`, `fibtools.js`, `forecasttools.js`, `patterntools.js`, `shapetools.js`, `notetools.js` | The tools of each group; shared parts in `drawkit.js` |
| `public/js/drawing-edit.js`, `drawing-settings.js`, `artlib.js` | Text editor and pickers, settings dialog, own icons and stickers |
| `public/js/i18n.js` | English translations (the source language is German) |
| `test/timer.mjs` | Tests for the candle countdown: `node test/timer.mjs` |
| `test/claude-katalog.mjs` | Checks that `connector-katalog.js` matches the code; `--bauen` rebuilds it |

Code comments are in German.
