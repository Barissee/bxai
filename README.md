# bxai

Trading-Webseite zum Selberbetreiben: Chart mit Zeichenwerkzeugen und Indikatoren, Watchlists, Alarme, Screener, Heatmap,
Kalender, Optionsdaten, Bar-Replay und Paper Trading. Läuft am PC, auf dem iPad und auf dem Handy, Deutsch und Englisch.

## Starten

Du brauchst [Node.js](https://nodejs.org) ab Version 20 und ein **eigenes TradingView-Konto**.

```
cd web
npm install
npm start
```

Beim ersten Start fragt das Programm nach deinen TradingView-Daten. Sie bleiben auf deinem Rechner (`web/.env`); ohne sie
startet es nicht. Dann http://localhost:3000 öffnen und ein Konto anlegen. Alles Weitere steht in [web/README.md](web/README.md).

## Gut zu wissen

- Die Kurse kommen inoffiziell von TradingView. Beachte deren Nutzungsbedingungen; es kann jederzeit ausfallen.
- Eine automatische Elliott-Wellen-Erkennung ist nicht enthalten, nur die Anzeige dafür. Von Hand zeichnen geht.
- Keine Anlageberatung.

## English

Self-hosted trading web app: charts with drawing tools and indicators, watchlists, alerts, screener, heatmap, calendar,
options data, bar replay and paper trading. Needs Node.js 20 or newer and
**your own TradingView account** (asked for on first start, stored only in `web/.env`): `cd web`, `npm install`, `npm start`, then open
http://localhost:3000. The language switch is in the top right corner.

Quotes come unofficially from TradingView (mind their terms). Automatic Elliott wave detection is not included.
Not financial advice.

## Lizenz / License

[MIT](LICENSE). Fremde Teile behalten ihre eigenen Lizenzen / third-party parts keep their own licenses:
[THIRD-PARTY.md](THIRD-PARTY.md)
