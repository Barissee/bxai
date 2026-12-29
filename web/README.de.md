# bxai – ausführliche Anleitung

[English](README.md)

Kurse von TradingView (inoffiziell, über `@mathieuc/tradingview`), dargestellt mit einem eigenen
Chart (`public/js/bxchart/`, siehe „Der Chart“). Aufbau wie eine Profi-Chartplattform:
Werkzeuge links, Chart in der Mitte, Watchlist rechts.

## Starten

```
cd web
npm install      # nur beim ersten Mal
npm start
```

Dann im Browser: http://localhost:3000 (nur auf diesem Rechner erreichbar).

Alle Daten landen neben `web/`: Konten in `acc_data/`, Optionsdaten in `opt_data/`, das Kerzen-Archiv in `candle_data/`.

## Funktionen

**Kopfleiste**
- Symbolsuche mit Filter (Aktien, Krypto, Forex, Indizes, Futures, CFD, Fonds). Einfach im Chart
  lostippen öffnet die Suche.
- Zeitrahmen 1m … 1M, Charttypen (Kerzen, hohle Kerzen, Heikin Ashi, OHLC-Balken, Linie, Fläche, Basislinie)
- Indikatoren: Volumen, SMA, EMA, WMA, Bollinger, Donchian, VWAP, RSI, MACD, Stochastik, ATR, CCI.
- Squeeze in 3 Stufen, 9-13-Zählung, RS-Rating 1–99 mit RS-Linie und erwartete Bewegung aus Optionspreisen
  (`public/js/proind.js`, Rechenteil `public/js/indmath.js`; Server: `/api/rs`, `/api/options/move`).
  In der Legende ein-/ausblenden, Einstellungen (Länge, Quelle, Farben), entfernen.
- **Elliott**: Anzeige für eine automatische Wellenanalyse. Die Erkennung selbst ist nicht enthalten (siehe „Elliott-Erkennung“)
- Rückgängig / Wiederholen, Hell/Dunkel, Screenshot (PNG inkl. Zeichnungen), Vollbild, Watchlist ein/aus
- Ansicht wechseln (PC und iPad: Farbpalette oben rechts): am PC die iPad-Seite zeigen und am iPad die PC-Seite. Gilt je
  Gerät; am Handy ändert sich nichts. `js/design.js` ersetzt dafür in den @media-Regeln „Maus/Finger“ durch die gewählte
  Ansicht. Code, der vom Aufbau der Seite abhängt, fragt deshalb `phoneMq` (`util.js`); was wirklich an der Bedienung
  hängt (z. B. Zeichnen mit dem Finger), fragt weiter `matchMedia('(pointer: coarse)')` bzw. `mouseMq`.
- Stil wechseln (Konto-Menü): Apple (`apple.css`) oder Klassisch (nur `style.css`). Gilt je Gerät; das Handy bleibt beim
  Apple-Stil. Die Finger-Bedienung für beide steht in `touch.css`.

**Zeichenwerkzeuge (links)** – kleines Dreieck oder Rechtsklick öffnet weitere Werkzeuge der Gruppe
- Linien: Trendlinie, Strahl, Infolinie, verlängerte Linie, Trendwinkel, Pfeil, horizontale Linie/Strahl, vertikale Linie,
  Fadenkreuzlinie
- Kanäle (parallel, Regression, flach, getrennt) und Pitchforks (normal, Schiff, modifiziert, Inside)
- 11 Fibonacci- und 4 Gann-Werkzeuge
- Prognose und Messen: Long-/Short-Position, Positionsprognose, Kerzenmuster, Geisterkurs, Sektor, verankerter VWAP,
  Volumenprofile, Preis- und Zeitbereich
- Muster: XABCD, Cypher, Kopf und Schultern, ABCD, Dreieck, Three Drives; Zyklische Linien, Zeitzyklen, Sinuslinie
- Elliott-Wellen von Hand: Impuls 0-5, Korrektur 0-ABC, Dreieck 0-ABCDE, Doppelkombi 0-WXY, Dreifachkombi 0-WXYXZ
- Pinsel und Leuchtstift: gedrückt halten und zeichnen, das Werkzeug bleibt in der Hand, bis „Fertig“, Enter oder Esc
- Formen: Rechteck (auch gedreht), Kreis, Ellipse, Dreieck, Bogen, Kurven, Pfeile; Pfad und Linienzug enden mit
  Doppelklick, Enter, Esc, Rechtsklick oder „Fertig“ (Linienzug: Klick auf den ersten Punkt schließt die Fläche)
- Notizen: Text, Notiz, Kursnotiz, Stecknadel, Tabelle, Callout, Kommentar, Preislabel, Wegweiser, Flagge, Bild, X-Post, Idee
- Emojis, Sticker und Icons: erst auswählen, dann in den Chart klicken
- Options-Levels: Call Wall, Put Wall, Max Pain, Options-Profile
- Magnet (rastet an Hoch/Tief/Eröffnung/Schluss ein), Zeichenmodus halten, ausblenden, alle löschen

Zeichnungen anklicken = auswählen (Farbe, Stärke, Linienart, duplizieren, löschen), an den Griffen
verschieben. Doppelklick öffnet die Einstellungen, bei Notizen den Text. Zeichnungen werden je Symbol gespeichert
(`drawings2.<Symbol>`), Bilder verkleinert (höchstens 1000 px) in eigenen Einträgen (`drawimg.<Nummer>`, zusammen etwa 2 MB, denn sie werden bei jedem Start mitgeladen).

**Elliott-Analyse** (nur mit eingebauter Erkennung): Knopf „Elliott“ in der Kopfleiste schaltet die automatische Zählung
ein. Gezeichnet werden Haupt- und Unterwellen, die Fortsetzung gestrichelt. Die Legenden-Zeile zeigt Muster und Grad;
dort lässt sich die Zählung ausblenden, einstellen oder entfernen.

**Prognose und Fibonacci-Level:** Für jede gerade laufende Welle (auf allen angezeigten Ebenen) zeichnet die Seite
die Fortsetzung gestrichelt und dazu ein Fibonacci-Werkzeug – nur im Bereich der Welle (von den
Ankerpunkten bis zur Projektion), nicht übers ganze Chart:
- Korrekturwellen (2, 4, B, X, Dreiecksbeine): **Fib-Retracement** auf die vorige Welle (23,6 … 100 %, bei B auch 138,2 %).
- Antriebswellen (3, 5, C, Y, Z): **trendbasierte Fib-Extension** mit 3 Punkten (Welle 3 und 5 aus Welle 1,
  C aus A, Y aus W; abgetragen ab dem Start der laufenden Welle).

Wichtige Verhältnisse sind kräftig gezeichnet, schon erreichte blass, die Ungültigkeitsgrenze rot gepunktet. Alle Fibonacci- und
Gann-Werkzeuge gibt es auch zum Selberzeichnen (siehe unten). Das Menü am Elliott-Knopf listet Prognose und Stopp-Level
als Tabelle; beides lässt sich in den Einstellungen abschalten. Über den Schalter „Fib“ neben jeder Welle in
dieser Tabelle lässt sich jedes Fib-Werkzeug einzeln aus- und einblenden (wird gespeichert). Das 0-Level wird nicht gezeichnet.

Der kleine Pfeil neben „Elliott“ öffnet ein Menü zur **Kerzenanzahl**: Schnellwahl (200 … 5.000),
eigene Zahl eintippen (50 bis 20.000, Enter = analysieren) oder **„Alle“** für die ganze verfügbare
Historie. Braucht die Analyse mehr Kerzen, als der Chart geladen hat, lädt er sie automatisch nach
und zeigt danach die ganze Zählung.

**Ansicht:** Beim Wechsel von Symbol oder Zeitrahmen springt der Chart zu den neuesten Kerzen in
normaler Größe; Preisachsen skalieren automatisch, Volumen liegt unten, Indikator-Bereiche haben
Standardhöhe. Alt+R setzt die Ansicht jederzeit zurück.

**Tastatur:** Alt+R Ansicht zurücksetzen · Alt+T Trendlinie · Alt+H horizontal · Alt+V vertikal · Alt+F Fibonacci ·
Entf löschen · Esc abbrechen · Strg+Z / Strg+Y

**Watchlist:** mehrere Listen (Name oben anklicken: wechseln, neu, umbenennen, kopieren, löschen),
Live-Kurse mit farbigen Endziffern (grün gestiegen, rot gefallen), Änderung und Änderung %, Marker „D“ für
verzögerte Kurse und Punkt für vor-/nachbörslich bzw. geschlossen. Spaltenköpfe sortieren (nochmal klicken:
umkehren, dann manuell), manuell per Ziehen sortieren, ✕ beim Überfahren entfernt. Rechtsklick auf ein Symbol
öffnet sein Menü. Unten das aktive Symbol mit Details, Notiz und Menü; Details auch per Doppelklick.
Breite Ansicht über den Knopf oben.
Firmen-, Index-, Krypto- und Länder-Logos kommen über die Kursdaten (logoid); der Server lädt sie beim
ersten Abruf von TradingView und speichert sie in `.logo-cache/` (`GET /logo/<id>.svg`). Ohne Logo erscheint ein
Buchstabenkreis.

**Sprache:** Knopf „DE/EN“ oben rechts schaltet zwischen Deutsch und Englisch um (Texte, Menüs, Werkzeuge,
Indikatoren, Zahlen- und Datumsformat). Standard ist Englisch, bei deutscher Zeitzone Deutsch. Übersetzungen stehen in `public/js/i18n.js`:
im Code steht der deutsche Text in `t('…')`, das Wörterbuch `EN` liefert die englische Fassung.

## Aufbau

| Datei | Aufgabe |
| --- | --- |
| `datasource/tradingview.js` | Einzige Stelle, die TradingView kennt: Suche, Kerzen, Live-Kerzen, Live-Kurse |
| `server.js` | Webseite, `GET /api/search`, `GET /api/candles`, `GET /api/elliott`, WebSocket `/ws` |
| `accounts.js` | Konten: Anmeldung, Sitzungen, Daten je Konto (`acc_data/`), Passwort ändern, Konto löschen |
| `limits.js` | Bremsen je Konto: Plätze (gleichzeitige Abrufe) und Abrufe je Sekunde |
| `public/js/boot.js` | Anmeldebildschirm, Abgleich der Daten mit dem Server, zurück zur Anmeldung bei 401, Start ohne Server |
| `public/js/account.js` | Kontomenü: Passwort ändern, auf anderen Geräten abmelden, Konto löschen |
| `engine.js` | Steckplatz für eine eigene Elliott-Erkennung |
| `public/js/main.js` | Verbindet alles: Kopfleiste, Werkzeugleiste, Dialoge, Tastatur |
| `public/js/bxchart/` | Der Chart selbst: Zeitachse, Preisachsen, Kerzen und Linien, Fadenkreuz, Gesten, Zeichnen (siehe „Der Chart“) |
| `public/js/chart.js` | Verbindet Seite und Chart: Charttypen, Legenden, Umrechnung Zeit ↔ Position |
| `public/js/drawings.js` | Zeichenwerkzeuge (malen mit im Chart, `setDrawings`), Auswahl, Rückgängig |
| `public/js/linetools.js`, `fibtools.js`, `forecasttools.js`, `patterntools.js`, `shapetools.js`, `notetools.js` | Je Gruppe die Werkzeuge (Punkte, Griffe) und wie sie aussehen; gemeinsame Bausteine in `drawkit.js` |
| `public/js/artlib.js` | Eigene Icons und Sticker, Liste der Emojis |
| `public/js/drawing-edit.js` | Texteditor im Chart, Auswahl für Emojis/Sticker/Icons, Bild vom Gerät, Knopf „Fertig“, X-Post |
| `public/js/drawing-settings.js` | Einstellungen, Vorlagen und Sichtbarkeit der Zeichnungen |
| `public/js/indicators.js` | Indikator-Berechnung und -Verwaltung |
| `public/js/chartevents.js` | Marker unten im Chart, alle in einer Reihe nebeneinander (nie überlappend): E (Earnings), D (Dividende) an ihren Kerzen; Fahne (Wirtschaftstermine der Woche, Auswahl wie im Kalender › Wirtschaft) an ihrem Zeitpunkt, kommende gestrichelt; Blitz (alle News) an der jüngsten Kerze mit scrollbarem Kärtchen |
| `datasource/events.js` | `GET /api/events`: Earnings-Termine (SEC 8-K, EPS von Nasdaq), Dividenden (Nasdaq, sonst Yahoo), News (TradingView) |
| `datasource/xpost.js` | `GET /api/xpost`: Name, Text und Datum eines X-Posts für die gleichnamige Zeichnung |
| `public/js/elliott.js` | Elliott-Knopf: Analyse abrufen, Wellen zeichnen, Legende, Einstellungen |
| `public/js/watchlist.js` | Watchlist und Detailbereich |
| `public/js/hours.js` | Handelszeiten, Feiertage, und ob wirklich gehandelt wird (letzter Kurs) |
| `public/js/countdown.js` | Countdown bis Kerzenschluss an der Preisachse |
| `test/timer.mjs` | Prüfung von Countdown und „Markt geschlossen“ (Einzelfälle mit genauer Uhrzeit) |
| `public/js/i18n.js` | Sprache: `t()`, englisches Wörterbuch, Sprachwechsel |
| `public/js/live.js` | WebSocket mit automatischem Neuverbinden |

## Elliott-Erkennung

Eine automatische Erkennung ist **nicht enthalten**. Wer eine eigene hat, schreibt ein ES-Modul und trägt seinen Pfad in der
Umgebungsvariable `FV_ELLIOTT_ENGINE` ein:

```js
// bars: [{ time (Unix-Sekunden), open, high, low, close }]
export async function analyze(bars, { levels, patterns, fixed }) {
  return {
    pattern: {
      wave: 'IMPULSE',        // LEADING_DIAGONAL, ENDING_DIAGONAL, CORRECTION, TRIANGLE, COMBINATION, TRIPLE_COMBO
      degree: 'Primary',
      score: 0, normalized: 0,
      points: [{ time: 1783641600000, price: 57400, label: '0', projected: false } /* … */],  // time in ms
      subwaves: [],           // gleicher Aufbau
    },
  };
}
```

Abgefragt wird sie über `GET /api/elliott?symbol=BINANCE:BTCUSDT&tf=D&bars=500&levels=2&patterns=standard`. Eigene Punkte
lassen sich auch direkt in den Chart zeichnen (Browser-Konsole):

```js
fakeView.drawWaves([{ time: 1783641600, price: 57400, label: '0' }, { time: 1787011200, price: 80300, label: '1' }]);
fakeView.clearWaves();
```

## Hinweise

- Die Datenquelle ist nicht von TradingView freigegeben (Nutzungsbedingungen beachten) und kann
  bei Protokolländerungen ausfallen. Je nach Abo sind Historie und manche Börsen eingeschränkt.
- Intraday-Zeiten werden in Ortszeit angezeigt, Tages-/Wochenkerzen nach Datum.

## Konten und Sicherheit

- Alle Daten (`/api/…`, Logos, Live-Daten über `/ws`) gibt es nur mit Anmeldung. Ohne gültige Sitzung
  antwortet der Server mit 401, die Seite zeigt dann die Anmeldung. Direkt am Server (nicht über den
  Cloudflare-Tunnel) gehen `/api/account` und `/api/options/collector` auch ohne Anmeldung.
- Kontomenü (Personen-Symbol oben rechts, auf dem Handy im ⋯-Menü der Watchlist unter „Konto“): **Passwort ändern**
  (meldet alle anderen Geräte ab), **Auf anderen Geräten abmelden**, **Konto löschen** (löscht das Konto mit
  allen Daten und dem Chart-Hintergrund endgültig; Passwort nötig).
- **Start ohne Server:** Antwortet der Server nicht (Neustart, kein Netz), startet die App mit dem letzten Stand auf dem
  Gerät und gleicht ab, sobald er wieder da ist. Gibt es keinen vollständigen Stand (neues Gerät), wartet sie. Nie startet
  sie mit leeren Listen: Sie würde Standard-Listen anlegen und damit die echten im Konto überschreiben.
- **Abmelden** entfernt die Daten des Kontos vom Gerät (auf dem Server bleiben sie). Mitteilungen gehören zur Anmeldung:
  nach dem Abmelden pausieren sie auf diesem Gerät und laufen weiter, wenn sich dasselbe Konto dort wieder anmeldet.
- Der Server nimmt nur Anfragen an die eigenen Adressen an: `bxai.one` (auch Unteradressen), `localhost`,
  `127.0.0.1`, `[::1]` – Schutz gegen DNS-Rebinding. Weitere Adressen (z. B. die LAN-Adresse, wenn `HOST`
  geändert wurde) mit Komma getrennt in `FV_HOSTS`, etwa `set FV_HOSTS=192.168.1.10:3000`.
- Bremsen: 10 falsche Passwörter je Adresse in 10 Minuten, 20 je Benutzername in 15 Minuten; 3 neue Konten je
  Adresse und Stunde, insgesamt höchstens `FV_REG_PER_DAY` (Standard 200) in 24 Stunden; höchstens
  `FV_WS_PER_IP` (Standard 100) Live-Verbindungen je Adresse (IPv6: je /64-Netz).
- Je Konto (damit keins die anderen ausbremst): 24 Abrufe gleichzeitig (weitere warten), 600 auf einmal und danach 20 je
  Sekunde, 3 Elliott-Analysen gleichzeitig, 15 MB Daten, eine Hintergrund-Datei bis 95 MB (alle zusammen höchstens 5 GB,
  und nur, solange 5 GB auf der Platte frei bleiben), 250 Kurse je Live-Verbindung; die Sammler nehmen höchstens
  300 Symbole je Konto und 1500 insgesamt.
- Live-Verbindungen ohne Lebenszeichen (150 s) und solche, die nichts mehr abnehmen (4 MB Rückstau), trennt der Server.
- Zugangsdaten nur in `web/.env` eintragen, nie in die Vorlage `.env.example`. Die Sicherung (`backup.js`, Standard: aus) lässt alle `.env…`-Dateien aus.
- `acc_data/users.json` hat eine Sicherung `users.json.bak` (bei jeder Änderung neu geschrieben). Ist
  `users.json` beschädigt, lädt der Server die Sicherung; sind beide unlesbar, nimmt er keine Anmeldungen an
  (statt mit einer leeren Kontenliste weiterzumachen) – die Meldung steht in `server.log`.
- `sessions.json` enthält nur SHA-256-Werte der Anmelde-Cookies, nicht die Cookies selbst.
- `start-server.bat` legt `server.log` beim (Neu-)Start ab etwa 20 MB als `server.log.1` ab.

## Claude verbinden

Eingebaut ist ein Connector (MCP mit OAuth 2.1). Dein eigenes Claude kann damit in deinem Konto lesen und ändern, was du dort
selbst tun kannst: Chart, Indikatoren, Zeichnungen, Watchlists, Alarme, Notizen, Einstellungen, Mitteilungen und Paper Trading.
Dazu liest es Kerzen, Kurse, News, Kalender, Screener und Optionsdaten.

- **Claude Code auf demselben Rechner:** `claude mcp add --transport http bxai http://localhost:3000/mcp` ausführen, Claude Code
  starten, `/mcp` eintippen und anmelden.
- **Claude im Browser, am PC oder Handy:** braucht eine Adresse, die Claude über das Internet erreicht, also HTTPS mit eigener
  Domain. Die Domain in `FV_HOSTS` eintragen; Proxy oder Tunnel müssen `Host` und `X-Forwarded-Proto: https` weitergeben.
  Dann im Kontomenü „Mit Claude verbinden …“ öffnen und den Schritten folgen.
- Du meldest dich auf deiner eigenen bxai-Seite an. Claude sieht nie dein Passwort, sondern bekommt einen Schlüssel, den du im
  Kontomenü jederzeit entfernen kannst. Zur Wahl stehen „nur lesen“ und „lesen und ändern“; die letzten 40 Änderungen lassen
  sich dort zurücknehmen.
- Ausgenommen sind Passwort, Passkeys, Anmeldungen, Löschen des Kontos, Admin-Bereich und Hochladen von Bildern.
- Was Claude liest, wird an Anthropic, den Anbieter von Claude, übertragen.
- `acc_data/connector.json` enthält die Verbindungen und den Schlüssel zum Unterschreiben: nicht weitergeben. Die Sicherung lässt
  die Datei aus.
- Die Elliott-Analyse geht nur mit eigener Erkennung (siehe „Elliott-Erkennung“).
- Code: `connector.js` (Anmeldung, `/mcp`), `connector-tools.js`, `connector-more.js`, `connector-draw.js`, `connector-kit.js`
  (Werkzeuge), `public/js/connect.js`, `connections.js`, `remote.js`. Nach Änderungen an Indikatoren oder Zeichenwerkzeugen:
  `node test/claude-katalog.mjs --bauen`.

## Umgebungsvariablen

| Name | Bedeutung |
| --- | --- |
| `PORT`, `HOST` | Adresse des Servers (Standard: 3000, nur dieser Rechner) |
| `FV_ADMINS` | Benutzernamen mit Admin-Rechten, mit Komma getrennt. Erst das Konto anlegen, dann eintragen und neu starten |
| `FV_HOSTS` | weitere erlaubte Adressen, z. B. die eigene Domain |
| `FV_WIDGET_USERS` | Konten, deren Watchlist `/api/widget/<konto>` ohne Anmeldung zeigt |
| `FV_PUSH_SUBJECT` | eigene Adresse (https:// oder mailto:) für Web-Push |
| `FV_BACKUP`, `FV_BACKUP_DISK`, `FV_BACKUP_CLOUD` | tägliche Sicherung (Standard: aus) |
| `FV_OPTCOLLECT=0`, `FV_CANDLECOLLECT=0` | Sammler für Optionsdaten bzw. Kerzen ausschalten |
| `FV_ELLIOTT_ENGINE` | Pfad zu einer eigenen Elliott-Erkennung |

## TradingView-Login (Pflicht)

Jeder braucht sein eigenes TradingView-Konto; ohne Zugangsdaten startet der Server nicht. Beim ersten `npm start` fragt er
danach und schreibt sie nach `web/.env`. Von Hand geht es auch: `web/.env.example` nach `web/.env` kopieren und ausfüllen.
Es gelten die Grenzen deines Abos, bei bezahlten Abos auch Echtzeitdaten. Der Server meldet sich beim Start an und erneuert den Token im Hintergrund selbst.

- **Variante A (empfohlen, geht auch mit 2FA):** Cookies `sessionid` und `sessionid_sign` aus dem Browser
  (eingeloggt auf tradingview.com → F12 → Anwendung → Cookies) als `TV_SESSION` / `TV_SIGNATURE`.
- **Variante B:** `TV_USERNAME` / `TV_PASSWORD` (nur ohne 2FA/Captcha). Die erhaltenen Cookies werden in
  `web/.tv-session.json` gemerkt und bei Ablauf automatisch erneuert.

Oben rechts erscheint dann der Kontoname (grün) bzw. „Login-Fehler“ (rot, Grund im Tooltip). Schlägt die Anmeldung
fehl (z. B. falsches Passwort), läuft die Seite mit den frei verfügbaren Daten weiter, bis die Daten stimmen. Mit Login liegt die Obergrenze bei 40.000 Kerzen (`TV_MAX_BARS`). `.env` und
`.tv-session.json` stehen in `.gitignore` und werden nie ausgeliefert oder geloggt.

**Ablauf der Anmeldung:** Der kurzlebige Websocket-Token wird alle paar Stunden automatisch über die Sitzung erneuert;
laufende Live-Abos starten danach mit dem neuen Token neu (ebenso nach Verbindungsabbrüchen, mit wachsender Pause).
Läuft die Sitzung selbst ab (Abmelden im Browser, Passwortwechsel, nach Monaten), meldet sich Variante B selbst neu an.
Bei Variante A erscheint „Login-Fehler“ – dann neue Cookies in `web/.env` eintragen; die Datei wird im laufenden
Betrieb neu gelesen, ein Neustart ist nicht nötig.

## Fibonacci- und Gann-Werkzeuge

In der Werkzeugleiste (Gruppe mit dem Fib-Symbol, Pfeil ›): Fib-Retracement, trendbasierte Fib-Extension, Fib-Kanal,
Fib-Zeitzonen, Fib-Speed-Resistance-Fächer, trendbasierte Fib-Zeit, Fib-Kreise, Fib-Spirale, Fib-Speed-Resistance-Bögen,
Fib-Keil, Pitchfan sowie Gann-Box, Gann-Quadrat (fest), Gann-Quadrat und Gann-Fächer. Werkzeuge mit drei Punkten
(Extension, Kanal, Trend-Zeit, Keil, Pitchfan) brauchen drei Klicks, die übrigen zwei. Code: public/js/fibtools.js.

## Linien- und Kanalwerkzeuge

**Linien** (Gruppe mit der Trendlinie): Trendlinie (Alt+T), Strahl, Infolinie (Preis-/Prozentänderung, Kerzen, Dauer,
Winkel), verlängerte Linie, Trendwinkel, Pfeil, horizontale Linie (Alt+H), horizontaler Strahl (Alt+J),
vertikale Linie (Alt+V), Fadenkreuzlinie (Alt+C).
**Kanäle**: paralleler Kanal, Regressionstrend (lineare Regression der Schlusskurse zwischen zwei Zeitpunkten,
±2 Standardabweichungen, Korrelation r), flaches Hoch/Tief, getrennter Kanal. Code: public/js/linetools.js.

## Prognose-, Volumen- und Messwerkzeuge

**Prognose:** Long-/Short-Position, Positionsprognose (Einstieg → Ziel; zeigt danach „Ziel erreicht“, „verfehlt“ oder
„offen“), Kerzenmuster (markierte Kerzen werden kopiert und hinter die letzte Kerze gesetzt, frei verschiebbar),
Geisterkurs (gedachter Kursverlauf als Kerzen durch 4 Punkte), Sektor.
**Volumen:** verankerter VWAP (mit ±1σ-Band), Volumenprofil mit festem Bereich bzw. verankert (24 Preisstufen,
Kauf-/Verkaufsvolumen, POC, Value Area 70 %). **Messen:** Preisbereich, Zeitbereich (mit Volumen), Preis- und Zeitbereich.
Code: public/js/forecasttools.js.

## Einstellungen für Zeichnungen und Indikatoren

Ein **Doppelklick** auf eine Zeichnung, das **Zahnrad** in der Auswahlleiste oder „Einstellungen …“ im Mehr-Menü öffnet den Einstellungsdialog. Er hat diese Reiter:

- **Eingaben:** die werkzeugspezifischen Werte, zum Beispiel:
  - **Volumenprofil:** Zeilen-Aufteilung, Zeilengröße, Kauf/Verkauf/Gesamt/Delta, Value Area (%), Breite, Platzierung, POC.
  - **VWAP:** Quelle und bis zu drei Bänder mit Multiplikator.
  - **Regression:** Abweichung oben und unten, Quelle, Verlängerung, Pearson.
  - **Fib:** Verlängern, Umkehren, Preise, Beschriftungsseite.
  - **Kerzenmuster:** Darstellung, Spiegeln, Umdrehen, Deckkraft.
  - **Geisterkurs:** Unruhe und Zufallsstart.
  - **Infolinie:** welche Angaben angezeigt werden.
  - **Gann-Quadrat:** Bögen und Fächer.
- **Stil:**
  - Farbe, Linienstärke und Linienart.
  - Hintergrund mit Deckkraft und Beschriftungen.
  - Bei Fib-/Gann-Werkzeugen die Level-Tabelle: jedes Level ein- und ausschaltbar, mit eigenem Wert und eigener Farbe.
- **Koordinaten:** Preis und Zeit (UTC) jedes Ankerpunkts.
- **Sichtbarkeit:** Ein/Aus je Zeitrahmen-Gruppe (Minuten, Stunden, Tage, Wochen, Monate).

Jede Änderung ist sofort im Chart zu sehen. **Abbrechen**, ✕ oder Esc nimmt sie zurück, **OK** übernimmt sie (mit Rückgängig-Schritt).

Über **Vorlage** stehen drei Aktionen bereit:
- **Als Standard speichern:** Neue Zeichnungen dieses Werkzeugs übernehmen die aktuellen Einstellungen.
- **Standard anwenden:** Die gespeicherten Standard-Einstellungen werden auf diese Zeichnung übertragen.
- **Werkseinstellungen:** Die ursprünglichen Einstellungen werden wiederhergestellt.

Indikatoren (Zahnrad in der Legende) haben einen eigenen Dialog mit diesen Reitern:
- **Eingaben:** die Parameter.
- **Stil:** je Linie ein/aus, Farbe, Stärke und Art, dazu die Level-Linien (zum Beispiel RSI 70/30) mit Wert, Farbe und Ein/Aus.
- **Sichtbarkeit:** je Zeitrahmen.

Die Level 0 sind bei Retracement und Extension standardmäßig ausgeschaltet.

Den Stil des **Volumenprofils** steuern diese Schalter:
- Profil ein/aus.
- Werte (Volumen je Zeile) mit Farbe.
- Breite und Platzierung.
- Farben für Kauf/Verkauf und, getrennt davon, für die Value Area.
- Deckkraft.
- VAH, VAL und POC: je Linie ein/aus, mit Farbe und Stärke.
- Entwickelnder POC und entwickelnde Value Area als Stufenlinie Kerze für Kerze.
- Histogramm-Rahmen.

## Bar-Replay und Paper Trading

**Replay** (Kopfleiste) spielt die Vergangenheit Kerze für Kerze ab:

1. Klicke auf **Replay** und dann in den Chart, um den Startpunkt zu wählen. Alles rechts davon wird ausgeblendet.
2. Steuere das Replay über die Leiste unten im Chart:
   - Startpunkt neu wählen.
   - Eine Kerze zurück (Umschalt+←).
   - Abspielen oder Pause (Umschalt+↓).
   - Eine Kerze vor (Umschalt+→).
   - Geschwindigkeit wählen, von 3 s bis 0,03 s je Kerze.
   - Datum und die Zahl der übrigen Kerzen ablesen.
3. Mit **Zur Echtzeit** endest du das Replay.

Symbol- und Zeitrahmenwechsel bleiben im Replay an derselben Zeit. Live-Kerzen werden währenddessen gesammelt und nach dem Beenden angezeigt.

**Paper Trading** (Kopfleiste) öffnet unter dem Chart ein Spielgeld-Konto (Start 100.000):

- **Orders:**
  - Kaufen und Verkaufen per Markt-, Limit- oder Stop-Order.
  - Stop-Loss und Take-Profit sind bei jeder neuen Order aus. Beim Einschalten schlägt die Maske 1 % bzw. 2 % Abstand vor.
  - Auf der falschen Seite des Kurses (z. B. Take-Profit unter dem Kurs bei Long) werden sie abgelehnt.
  - Wert, Risiko, Chance und Chance-Risiko-Verhältnis werden angezeigt.
- **Positionen:**
  - Eine Netto-Position je Symbol, die du aufstocken, verringern, schließen oder drehen kannst.
  - SL und TP lassen sich direkt in der Tabelle ändern.
  - Position, SL, TP und wartende Orders erscheinen als Linien im Chart.
- **Konto:**
  - Kontostand, Equity, offener und realisierter Gewinn/Verlust sowie Trefferquote.
  - Tabellen für Positionen, Orders und Verlauf.
  - „Konto zurücksetzen“ setzt ein neues Startkapital.

Es gibt zwei getrennte Konten:
- **Live** handelt mit Echtzeitkursen. Symbole mit offener Position oder Order werden immer überwacht. Was passiert, während die App geschlossen ist, prüft sie beim nächsten Öffnen anhand der Kerzen nach (Ausführung zum eingestellten Preis).
- **Replay** handelt mit den abgespielten Kerzen. Berührt eine Kerze Stop-Loss und Take-Profit zugleich, zählt vorsichtshalber der Stop-Loss.

Die Konten werden mit dem Benutzerkonto auf dem Server gespeichert.

## Märkte: Screener, Heatmap, Research, Kalender

Der Knopf **Märkte** in der Kopfleiste öffnet eine Ansicht über dem Chart. Sie hat vier Reiter und schließt mit Esc oder ✕. Ein Klick auf einen Wert lädt ihn in den Chart.

- **Screener:** US-Aktien (NASDAQ/NYSE/AMEX), US-ETFs und Krypto.
  - Schnellauswahl: Größte, Top-Gewinner/-Verlierer, Meistgehandelt, Ungewöhnliches Volumen, Beste seit Jahresbeginn.
  - Filter: Suche, Sektor, Kurs, Änderung %, Börsenwert/Fondsvolumen, Volumen, KGV, Dividendenrendite, TER.
  - Sortieren per Klick auf die Spaltenköpfe; „Mehr laden“ holt jeweils 100 weitere Treffer.
  - Je Zeile gibt es Research und „Zur Watchlist“.
- **Heatmap:** die 200 größten Werte. Aktien sind nach Sektor gruppiert, ETFs nach Anlageklasse, Krypto ohne Gruppen.
  - Zeitraum: 1T, 1W, 1M, 3M, YTD, 1J.
  - Kachelgröße nach Börsenwert oder gleich groß.
  - Ein Tooltip zeigt die Details; Strg+Klick öffnet Research.
- **Research** zu jedem Symbol:
  - Übersicht mit Kennzahlen und Wertentwicklung.
  - Saisonalität: kumulierte Jahresverläufe und Monatstabelle mit Durchschnitt und Anteil positiver Jahre, über 5, 10 oder 15 Jahre oder alle.
  - Earnings: nächster Termin, Schätzungen, letzte Zahlen mit Überraschung, Quartalsdiagramme.
  - Dividenden: Rendite, Ex-Tage, Ausschüttungsquote, Verlauf pro Jahr.
  - Finanzen: Margen und Jahrestabelle mit Diagramm.
  - News in der eingestellten Sprache.
- **Kalender:**
  - **Wirtschaft:** die Termine dieser Woche in der eigenen Zeitzone (umstellbar). Filter nach Wichtigkeit (standardmäßig Hoch und Mittel) und Währung. Heute ist markiert, vergangene Termine sind abgeblendet.
  - **Earnings:** Termine der Woche (US ab 1 Mrd. Börsenwert); bereits gemeldete mit Ist-, Schätz- und Überraschungswert.
  - **Dividenden:** Ex-Dividenden-Tage.
  - Earnings und Dividenden lassen sich für die letzte, diese oder die nächste Woche anzeigen.

Datenquellen:
- Screener, Heatmap, Kennzahlen, Earnings und News kommen vom TradingView-Scanner und -Newsfeed (inoffiziell, kann verzögert sein).
- Der Wirtschaftskalender kommt aus dem öffentlichen Wochen-Feed von Forex Factory. Der Server fragt ihn höchstens alle 30 Minuten ab.
- Die Ergebnisse werden auf dem Server kurz zwischengespeichert (`datasource/markets.js`).

## Symbol-Einstellungen

Das **Zahnrad am Symbolnamen** (Legende oben links) öffnet den Dialog „Einstellungen → Symbol“:

- **Kerzen:**
  - Farbe nach dem vorherigen Schlusskurs statt nach Eröffnung und Schluss.
  - Körper, Rahmen und Docht: jeweils ein/aus, mit eigener Farbe für steigend und fallend.
  - Unveränderte Farben folgen weiter dem hellen bzw. dunklen Design.
- **Daten:**
  - Handelszeit: normal, vor- und nachbörslich, nur vorbörslich, nur nachbörslich, 24 Std.
  - Verkürzte Tage (z. B. Heiligabend: US-Börsen nur bis 13:00 New York) und Feiertage kommen aus den Symbolangaben von
    TradingView (`days` und `early` in `/api/symbol`, ausgewertet in `hours.js`). Danach richten sich Hintergrund, Countdown
    und das Blatt „Handelszeiten“. Nach einem frühen Schluss sagt die Seite einmal am Tag, warum schon „nachbörslich“ dasteht.
  - **Ohne Kurs kein Countdown**, bei jedem Symbol. Die Meldung „offen“ von TradingView allein reicht nicht: Bei Gold, Devisen und
    Index-CFDs kommt sie auch an Feiertagen, bei Börsen fehlen manche kurzen Tage, und eingestellte Symbole gelten ewig als
    offen. Kommt 5 Minuten lang kein Kurs, verschwindet der Countdown (30 Minuten bei Symbolen, die auch sonst nicht jede Minute
    gehandelt werden); nach 10 Minuten steht „Markt geschlossen“ da. Mit dem nächsten Kurs ist beides sofort wieder normal.
    Wirtschaftsdaten haben nie einen Countdown. Nach jeder Änderung daran prüfen: `node test/timer.mjs`.
  - Hintergrund vor- und nachbörslich mit je einer Farbe und Deckkraft; gilt nur im Intraday-Chart mit erweiterter Handelszeit.
  - Kurse um Dividenden bereinigen.
  - Genauigkeit: Standard oder 1 bis 0,00000001.
  - Zeitzone der Uhrzeiten: Browser, Börse, UTC oder jede andere Zone.

Änderungen sind sofort zu sehen, und Abbrechen nimmt sie zurück. Die Einstellungen gelten für alle Symbole und bleiben im Browser gespeichert.

## Farbwähler

Jedes Farbfeld öffnet eine Farbpalette. Das gilt für Zeichnungen, Fib-/Gann-Level, Volumenprofil, Indikatoren und Symbol-Einstellungen; für Zeichnungen gibt es zusätzlich den Stift in der Auswahlleiste.

Die Palette enthält:
- Grautöne, 10 Grundfarben und je 6 hellere und dunklere Stufen.
- Eigene Farben über **+** (die letzten 10 werden gemerkt).
- Einen **Deckkraft**-Regler von 0 bis 100 %.

Änderungen sind sofort sichtbar. Farben mit Deckkraft werden als `#rrggbbaa` gespeichert.

## Dino an der ersten Kerze

Liefert die Datenquelle weniger Kerzen als angefragt, ist der Anfang der verfügbaren Kurshistorie
erreicht. Dann steht an der ersten Kerze ein Dinosaurier 🦖 (`public/js/dino.js`).

## Der Chart (`public/js/bxchart/`)

Eigener Chart in normalem JavaScript, ohne fremdes Paket. Grundlage ist der Quellcode von
[TradingView Lightweight Charts™](https://www.tradingview.com/lightweight-charts/) 5.3.0 (Apache 2.0; `LICENSE` und
`NOTICE` im Ordner müssen dabei bleiben, der Hersteller steht auch unten in den Chart-Einstellungen). Aufbau:
`api/` (Zugang von außen), `gui/` (Bereiche, Achsen, Maus und Finger), `model/` (Zeit- und Preisskala, Serien, Daten),
`renderers/` und `views/` (Zeichnen), `canvas/` (scharfes Bild auf jedem Display).

Eigene Teile und Änderungen gegenüber der Grundlage:
- **Zeichnungen gehören zum Chart** (`setDrawings` in `api/pane-api.js`, gemalt in `gui/pane-widget.js`): im selben
  Durchgang und in dasselbe Bild wie die Kerzen, von unten nach oben Kerzen → Zeichnungen → Fadenkreuz → Griffe. Ändert
  sich nur eine Zeichnung, holt der Bereich ein Zwischenbild der Kerzen zurück (`gui/pane-underlay.js`). Eine
  fehlerhafte Zeichnung kann den Chart nicht mitreißen (`helpers/guarded.js`).
- Live-Kurse fassen nur die letzte Kerze an (`tailOnly` in `model/data-layer.js`), nicht alle bis zu 40.000 je Linie.
- Fadenkreuz an jede Stelle setzen, auch rechts der letzten Kerze (`setCrosshairPoint`), Schwung anhalten (`stopScrolling`),
  gebrochene Positionen auf der Zeitachse (`logicalToCoordinate`), Oberkante eines Bereichs (`getTop`).
- Beim Scrollen bleiben mindestens 10 Kerzen im Bild; Preisschild immer mit dem aktuellen Kurs; Schilder höher und runder.

## Eigener Chart-Hintergrund (Foto/Video)

Zahnrad am Symbol → Reiter **Hintergrund**: eigene Datei (Foto oder Video) oder Link, Darstellung
(Ausfüllen/Einpassen/Strecken/Zentriert/Kacheln), Abdunkeln, Unschärfe und Video-Geschwindigkeit.
Die Datei bleibt nur im Browser (IndexedDB), Videos laufen stumm in Schleife (`public/js/chartbg.js`).

## Options Flow (Märkte → Options Flow)

Optionsdaten für US-Aktien, ETFs und Indizes (`datasource/options.js`, `public/js/optionsflow.js`):

- **Kette:** api.nasdaq.com (Bid/Ask/Letzter/Volumen/Open Interest, ca. 15 Min. verzögert). Symbole, die
  Nasdaq nicht hat (SPX, VIX …): TradingView-Options-Scanner + Open Interest der OCC (Vortag), dann ohne Volumen.
- **Eigene IV:** Black-Scholes (europäisch, mit Dividendenrendite q) per Bisektion aus der Mitte von Bid/Ask
  (sonst Letzter); nur Strikes zwischen 50 % und 160 % des Kurses. Zum Vergleich die IV von TradingView.
  Zins r: 3-Monats-T-Bill (`TVC:US03MY`, sonst 4 %), q: Dividendenrendite aus dem TradingView-Screener.
  VIX: Forward aus der Put-Call-Parität, IV nach Black-76.
- **Je Verfall:** Laufzeit bis 21:00 UTC, Forward F = S·e^((r−q)T), Smile aus OTM-Optionen, ATM-IV (linear auf F),
  Straddle am Strike nächst dem Kurs, erwartete Bewegung S·IV·√T, Skew IV(90 % F) − IV(110 % F), Call/Put-OI
  und -Volumen, Max Pain; Strikes innerhalb ±4 Standardabweichungen. Auswahl: alle Verfälle der nächsten
  10 Tage, danach höchstens einer pro Woche, maximal 30.
- **IV30:** in der Gesamtvarianz (IV²·T) auf 30 Tage interpoliert (Verfälle unter 3 Tagen ausgenommen).
- **HV:** 10/20/30/60 Tage aus Tagesschlusskursen (2 Jahre), HV30-Verlauf über 1 Jahr.
- **Flow:** größte Umsätze nach Prämie (Volumen × Preis × 100), „neu“ = Volumen > Open Interest.
- **Put/Call-Verlauf:** alphaquery.com. **Historie:** ein Tageswert (IV30, ATM, HV30, Kurs, P/C) je Symbol in
  `.options-cache/iv_history.json` – daraus entsteht mit der Zeit IV-Verlauf und IV-Rang.
- Zwischenspeicher: Kette 5 Min., Put/Call-Verlauf 10 Min. Alle Quellen werden mit ehrlichem User-Agent abgefragt.

## Better Volume Indicator (LazyBear)

Nachbau des Pine-Skripts „Better Volume Indicator [LazyBear]“ (Indikatoren → Volumen → BVI), Formeln
wörtlich übernommen (`betterVolume()` in `public/js/indicators.js`). Volumenbalken in sechs Signalfarben
(niedriges Volumen, Climax auf-/abwärts, Churn, Climax + Churn, normal) plus SMA des Volumens; alle Schalter
des Originals unter „Eingaben“, die Farben unter „Stil“. „Kerzen einfärben“ entspricht `barcolor()` und färbt
die Chartkerzen statt des Histogramms. Indikatoren können dafür in `compute()` ein Feld `__bars` liefern
(`barColors: true` in der Definition); Parameter können `type: 'bool'` oder `type: 'color'` haben.

## Volume Weighted MACD (LazyBear)

Nachbau von „Volume Weighted MACD [LazyBear]“ (Indikatoren → Volumen → VWMACD, `vwmacd()` in
`public/js/indicators.js`): volumengewichtete Durchschnitte ema(Volumen × Schluss) / ema(Volumen) über 12 und 26,
Differenz, Signal = EMA 9, Histogramm = Differenz − Signal. Farben: grün (über 0, steigend), rot (unter 0, fallend),
sonst orange – unter „Stil“ änderbar. Das „Easter Egg“ des Originals (MACD-Linie) lässt sich einschalten.

## Zeigerarten

Erste Schaltfläche der Werkzeugleiste (Pfeil daneben → Menü): **Kreuz** (Plus-Zeiger, Standard), **Punkt**, **Pfeil**,
**Demonstration** (jeder Klick im Chart wird mit einem gelben Kreis hervorgehoben, z. B. für Bildschirmaufnahmen) und
**Radierer** (eine Zeichnung anklicken löscht sie; gesperrte bleiben, Rückgängig geht). Die Wahl wird gespeichert.

## Ältere Historie mit größerer Zeiteinheit

Ist die ganze Historie einer Zeiteinheit geladen (Zähler „· max“) und der Anfang im Bild, fragt der Chart
„Mit welcher Zeiteinheit weitermachen?“ und bietet alle größeren Zeiteinheiten an. Die gewählte wird komplett
geladen; nur ihre Kerzen, die ganz vor der bisher ältesten liegen, werden vorn angehängt (ohne Überschneidung).
Das geht mehrfach hintereinander (z. B. 1m → 1h → 1T → 1W). Eine gestrichelte Linie mit „1T | 1h“ markiert jeden
Übergang; der Kerzen-Tooltip zeigt, was angehängt ist. Beim Wechsel von Symbol oder Zeiteinheit wird wieder normal
geladen. Code: `extendHistory()` in `public/js/main.js`, Trennlinie in `public/js/tfjoin.js`.

## Vergleichen / Kurse überlagern

Knopf **Vergleichen** (oben neben Indikatoren): ein anderes Symbol drüberlegen („Symbol hinzufügen …“) oder das
gleiche Symbol in einer anderen Zeiteinheit (größer oder kleiner). Jede Überlagerung wird auf die Kerzen des Charts
abgebildet: kleinere Zeiteinheiten werden je Chartkerze zusammengefasst, größere als Linie (Schluss der laufenden großen
Kerze) oder als große Kerzen-Kästen über ihre ganze Dauer gezeichnet. Skala je Überlagerung: Prozent (wie „Vergleichen“
bei TradingView), gleiche Preisachse, eigene Achse links oder übereinander ohne Achse. Legendenzeile mit Ein/Aus,
Einstellungen (Symbol, Zeiteinheit, Linie/Kerzen/Fläche, Skala, Farben) und Entfernen; Live-Werte über das Kurs-Abo.
Die Überlagerungen bleiben beim Symbol-/Zeitwechsel erhalten („gleiches Symbol“ folgt dem Chart). Code: `public/js/compare.js`.
Skala **„Frei verschiebbar“** (Standard beim gleichen Symbol): eigener Streifen mit eigener Skala, unabhängig vom Preis.
Am Griff oben (Name) verschieben, an der Kante unten die Höhe ändern; Lage und Höhe werden gespeichert.
