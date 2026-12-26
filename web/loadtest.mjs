// Lasttest: node loadtest.mjs [http://localhost:3999] [nutzer=300] [konto=lasttest] [passwort=lasttest123]
// Simuliert viele Besucher gleichzeitig: Chart laden (REST), Live-Kerzen und Watchlist-Kurse (WebSocket).
// Daten gibt es nur mit Anmeldung: der Test legt je 5 Besucher ein Konto an (konto1, konto2 …) – ein einzelnes Konto
// bremst der Server (limits.js). Nur gegen einen Test-Server laufen lassen (FV_USERDATA = eigener Ordner,
// FV_REG_PER_DAY=1000), nicht gegen bxai.one.
import WebSocket from 'ws';

const BASE = process.argv[2] || 'http://localhost:3999';
const USERS = Number(process.argv[3]) || 300;
const NAME = process.argv[4] || 'lasttest';
const PASS = process.argv[5] || 'lasttest123';

async function login(n) {
  // jedes Konto von einer eigenen Adresse (der Server nimmt je Adresse nur 3 neue Konten in der Stunde an)
  const post = (path) => fetch(`${BASE}/api/auth/${path}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-FV': '1', 'cf-connecting-ip': `10.9.${n >> 8}.${n & 255}` }, body: JSON.stringify({ name: NAME + n, password: PASS }),
  });
  let r = await post('login');
  if (r.status === 401) r = await post('register');
  if (!r.ok) throw new Error(`Anmeldung fehlgeschlagen (HTTP ${r.status}): ${(await r.json().catch(() => ({}))).error || ''}`);
  const sid = /fv_sid=([0-9a-f]{64})/.exec(r.headers.get('set-cookie') || '')?.[1];
  if (!sid) throw new Error('Kein Sitzungs-Cookie bekommen');
  return `fv_sid=${sid}`;
}
const COOKIES = [];
for (let n = 1; n <= Math.ceil(USERS / 5); n++) COOKIES.push(await login(n));
const SYMBOLS = ['BINANCE:BTCUSDT', 'BINANCE:ETHUSDT', 'NASDAQ:AAPL', 'NASDAQ:NVDA', 'NASDAQ:TSLA', 'FX:EURUSD'];
const TFS = ['1', '5', '60', 'D'];
const WATCH = ['BINANCE:BTCUSDT', 'BINANCE:ETHUSDT', 'NASDAQ:AAPL', 'NASDAQ:MSFT', 'NASDAQ:AMZN', 'FX:EURUSD', 'TVC:GOLD'];
const pick = (a, i) => a[i % a.length];

const t0 = Date.now();
const rest = await Promise.all(Array.from({ length: USERS }, async (_, i) => {
  const s = Date.now();
  const r = await fetch(`${BASE}/api/candles?symbol=${encodeURIComponent(pick(SYMBOLS, i))}&tf=${pick(TFS, i * 7)}&count=1500`, { headers: { Cookie: pick(COOKIES, i) } }).catch((e) => ({ status: 'ERR ' + e.message }));
  const n = r.ok ? (await r.json()).length : 0;
  return { status: r.status, ms: Date.now() - s, n };
}));
const ok = rest.filter((r) => r.status === 200);
const ms = ok.map((r) => r.ms).sort((a, b) => a - b);
console.log(`REST: ${USERS} Anfragen in ${Date.now() - t0} ms – ok ${ok.length}, Status:`, Object.entries(rest.reduce((m, r) => ((m[r.status] = (m[r.status] || 0) + 1), m), {})), `Median ${ms[ms.length >> 1]} ms, p95 ${ms[Math.floor(ms.length * 0.95)]} ms`);

const wsUrl = BASE.replace(/^http/, 'ws') + '/ws';
let bars = 0, quotes = 0, errors = 0;
const firstBar = [];
const sockets = await Promise.all(Array.from({ length: USERS }, (_, i) => new Promise((res) => {
  const ws = new WebSocket(wsUrl, { headers: { Cookie: pick(COOKIES, i) } });
  const s = Date.now();
  let got = false;
  ws.on('open', () => {
    ws.send(JSON.stringify({ type: 'subscribe', symbol: pick(SYMBOLS, i), tf: pick(TFS, i * 7) }));
    ws.send(JSON.stringify({ type: 'quotes', symbols: WATCH }));
    res(ws);
  });
  ws.on('message', (raw) => {
    const m = JSON.parse(raw);
    if (m.type === 'bars') { bars++; if (!got) { got = true; firstBar.push(Date.now() - s); } }
    else if (m.type === 'quote') quotes++;
    else if (/error/i.test(m.type)) { errors++; if (errors < 5) console.log('Fehler:', m.error); }
  });
  ws.on('error', () => res(ws));
})));
await new Promise((r) => setTimeout(r, 20_000));
firstBar.sort((a, b) => a - b);
console.log(`WS: ${USERS} Verbindungen, 20 s – erste Kerzen bei ${firstBar.length}/${USERS} (Median ${firstBar[firstBar.length >> 1]} ms), Kerzen-Updates ${bars}, Kurs-Updates ${quotes}, Fehler ${errors}`);
for (const ws of sockets) ws.close();
process.exit(0);
