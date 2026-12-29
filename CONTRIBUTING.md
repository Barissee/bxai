# Contributing

Bug reports, ideas and pull requests are welcome, in English or German.

- **Never post your TradingView login.** Remove cookies, passwords and the contents of `web/.env` from logs and screenshots.
- **Bugs:** say what you did, what you expected and what happened, plus your browser and Node.js version.
- **Larger changes:** open an issue first, so nobody does the work twice.
- **Before a pull request:** start the app, try your change, and run `node test/timer.mjs` in `web/` if you touched times or
  trading hours. If you added or changed an indicator or a drawing tool, run `node test/claude-katalog.mjs --bauen`.
- **Texts in the app** are written in German in the code. Add the English version in `web/public/js/i18n.js`.

By contributing, you agree that your work is published under the [MIT license](LICENSE).
