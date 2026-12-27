// Bilder zum Aufkleben auf den Chart: Icons (einfarbig, 24 × 24), Sticker (bunt) und die Emoji-Auswahl.
// Icons und Sticker sind eigene Vektorbilder. Aus denselben Daten entsteht das Bild im Chart (Canvas) und in der
// Auswahl (SVG). Emojis kommen aus der Schrift des Geräts.
import { t as tr } from './i18n.js';
import { EMOJI_FONT, FONT, contrast } from './drawkit.js';

// ---------------------------------------------------------------- Bausteine für Pfade
const C = (x, y, r) => `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0z`;
const E = (x, y, a, b) => `M${x - a} ${y}a${a} ${b} 0 1 0 ${2 * a} 0a${a} ${b} 0 1 0 ${-2 * a} 0z`;
const R = (x, y, w, h, r = 0) => `M${x + r} ${y}h${w - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${h - 2 * r}a${r} ${r} 0 0 1 ${-r} ${r}h${2 * r - w}a${r} ${r} 0 0 1 ${-r} ${-r}v${2 * r - h}a${r} ${r} 0 0 1 ${r} ${-r}z`;
/** Stern/Zacken: n Spitzen, Radien außen/innen. */
const star = (cx, cy, n, ro, ri, turn = -90) => Array.from({ length: n * 2 }, (_, i) => {
  const a = ((turn + (i * 180) / n) * Math.PI) / 180, r = i % 2 ? ri : ro;
  return `${i ? 'L' : 'M'}${(cx + r * Math.cos(a)).toFixed(2)} ${(cy + r * Math.sin(a)).toFixed(2)}`;
}).join('') + 'z';

// ---------------------------------------------------------------- Icons: s = Striche (2 px), f = Flächen, n = Zeichen im vollen Kreis
export const ICONS = [
  ['Pfeile', {
    up: { s: 'M12 20V5M5.5 11.5L12 5l6.5 6.5' },
    down: { s: 'M12 4v15M5.5 12.5L12 19l6.5-6.5' },
    left: { s: 'M20 12H5M11.5 5.500L5 12l6.500 6.500' },
    right: { s: 'M4 12h15M12.500 5.500L19 12l-6.500 6.500' },
    upright: { s: 'M6 18L18 6M8.500 6H18v9.500' },
    downright: { s: 'M6 6l12 12M18 8.500V18H8.500' },
    upleft: { s: 'M18 18L6 6M15.500 6H6v9.500' },
    downleft: { s: 'M18 6L6 18M6 8.500V18h9.500' },
    turndown: { s: 'M6 20V10a5 5 0 0110 0v8M12.500 14.500L16 18l3.500-3.500' },
    turnup: { s: 'M6 4v10a5 5 0 0010 0V6M12.500 9.500L16 6l3.500 3.500' },
    updown: { s: 'M8 20V5M4.500 8.500L8 5l3.500 3.500M16 4v15M12.500 15.500L16 19l3.500-3.500' },
    refresh: { s: 'M19.500 12a7.500 7.500 0 11-2.400-5.500L20 9.300M20 4.300v5h-5' },
    caretup: { f: 'M12 5.500l8.500 12h-17z' },
    caretdown: { f: 'M12 18.500l-8.500-12h17z' },
  }],
  ['Börse', {
    trendup: { s: 'M3 17l6-6 4 4 8-9M15.500 6H21v5.500' },
    trenddown: { s: 'M3 7l6 6 4-4 8 9M15.500 18H21v-5.500' },
    bars: { f: R(3.5, 12, 4, 8.5, 1) + R(10, 4, 4, 16.5, 1) + R(16.5, 8.5, 4, 12, 1) },
    candles: { s: 'M6.500 4v16M17.500 3v16', f: R(4, 8, 5, 8, 1) + R(15, 6, 5, 9, 1) },
    dollar: { s: 'M12 3v18M16.700 8c-.8-1.700-2.500-2.500-4.700-2.500-2.700 0-4.700 1.200-4.700 3.300 0 4.500 9.600 2 9.600 6.500 0 2.200-2 3.300-4.900 3.300-2.300 0-4.200-.8-5.200-2.600' },
    euro: { s: 'M18.500 6.300A7.500 7.500 0 1018.500 17.700M3.500 10.200h9.500M3.500 13.800h8.500' },
    bitcoin: { s: 'M8.500 5.500h5a3.200 3.200 0 010 6.400h-5zM8.500 11.900h5.800a3.300 3.300 0 010 6.600H8.500zM6 5.500h2.500M6 18.500h2.500M10.300 3v2.500M13.300 3v2.500M10.300 18.500V21M13.300 18.500V21' },
    percent: { s: 'M18.500 5.500l-13 13' + C(7.5, 7.5, 2.7) + C(16.5, 16.5, 2.7) },
    target: { s: C(12, 12, 8.7) + C(12, 12, 4.8), f: C(12, 12, 1.7) },
    crosshair: { s: C(12, 12, 6.3) + 'M12 2.500v5.500M12 16v5.500M2.500 12H8M16 12h5.500' },
    wallet: { s: 'M4 7.500A2.500 2.500 0 016.500 5H17v3M4 7.500V17a2.500 2.500 0 002.500 2.500H20V8H4.500', f: C(16, 13.8, 1.5) },
    bank: { s: 'M3.500 9.500L12 4l8.500 5.500zM6 10v7M10 10v7M14 10v7M18 10v7M3.500 20h17' },
    scale: { s: 'M12 4v16M7.500 20h9M5.500 7h13M5.500 7l-3 6.500a3.200 3.200 0 006 0zM18.500 7l-3 6.500a3.200 3.200 0 006 0z' },
    briefcase: { s: R(3.5, 8, 17, 11.5, 2) + 'M9 8V5.500h6V8M3.500 13h17' },
    pie: { s: 'M11 4.500a8 8 0 108.500 8.500H11zM14.500 3.500a7 7 0 016 6h-6z' },
    coins: { s: E(9, 7, 5.5, 2.7) + 'M3.500 7v5c0 1.500 2.500 2.700 5.500 2.700s5.500-1.200 5.500-2.700V7M9.500 14.700V17c0 1.500 2.500 2.700 5.500 2.700s5.500-1.200 5.500-2.700v-5c0-1.300-2.300-2.500-5.500-2.700' },
    factory: { s: 'M3.500 20V10.500L9 14v-3.500l5.500 3.500V4.500h5V20z' },
    oil: { f: 'M12 3s6.700 7.200 6.700 11.300a6.700 6.700 0 01-13.400 0C5.300 10.200 12 3 12 3z' },
  }],
  ['Zeichen', {
    check: { s: 'M4.500 12.500l5 5L20 6.500' },
    cross: { s: 'M6 6l12 12M18 6L6 18' },
    plus: { s: 'M12 4.500v15M4.500 12h15' },
    minus: { s: 'M4.500 12h15' },
    checkcircle: { s: C(12, 12, 8.7) + 'M8 12.300l2.800 2.800L16 9.500' },
    crosscircle: { s: C(12, 12, 8.7) + 'M9 9l6 6M15 9l-6 6' },
    question: { s: C(12, 12, 8.7) + 'M9.600 9.700a2.500 2.500 0 113.700 2.200c-.9.500-1.300 1-1.300 1.900', f: C(12, 16.8, 1.2) },
    info: { s: C(12, 12, 8.7) + 'M12 11v5.700', f: C(12, 7.6, 1.3) },
    warning: { s: 'M12 4l9 15.500H3zM12 10v4.200', f: C(12, 16.9, 1.1) },
    ban: { s: C(12, 12, 8.7) + 'M6 6l12 12' },
    star: { f: star(12, 12.6, 5, 9.6, 4.1) },
    heart: { f: 'M12 20.500S3.300 15.500 3.300 9.300A4.700 4.700 0 0112 6.700a4.700 4.700 0 018.700 2.600c0 6.200-8.700 11.200-8.700 11.200z' },
    flag: { s: 'M5.500 3.500v17.500', f: 'M5.500 4h13.300l-3 4.300 3 4.300H5.500z' },
    bookmark: { f: 'M6.500 3.500h11v17L12 16.500l-5.500 4z' },
    tag: { s: 'M12.700 3.500h7.800v7.800l-9.200 9.200-7.800-7.800z', f: C(16.6, 7.4, 1.5) },
    bell: { s: 'M10 19.500a2.200 2.200 0 004 0', f: 'M12 3a1.500 1.500 0 011.500 1.500v.6A5.700 5.700 0 0117.700 10.600c0 4 1.800 5.400 1.800 6.900h-15c0-1.500 1.800-2.900 1.800-6.900A5.700 5.700 0 0110.500 5.100v-.6A1.500 1.500 0 0112 3z' },
    lock: { s: 'M8 11V8a4 4 0 018 0v3', f: R(5, 11, 14, 9.5, 2) },
    unlock: { s: 'M8 11V7.500a4 4 0 017.700-1.500', f: R(5, 11, 14, 9.5, 2) },
    key: { s: C(8, 15.5, 4.2) + 'M11 12.500l8-8M16 7.500l3 3M13.500 10l2 2' },
    eye: { s: 'M2.500 12S6 5.500 12 5.500 21.500 12 21.500 12 18 18.500 12 18.500 2.500 12 2.500 12z', f: C(12, 12, 3) },
    search: { s: C(10.5, 10.5, 6.5) + 'M15.500 15.500l5 5' },
    clock: { s: C(12, 12, 8.7) + 'M12 7v5.300l3.500 2' },
    calendar: { s: R(4, 5.5, 16, 15, 2) + 'M4 10.500h16M8.500 3v4M15.500 3v4' },
    hourglass: { s: 'M6 3.500h12M6 20.500h12M7.500 3.500c0 5 4.500 5.500 4.500 8.500s-4.500 3.500-4.500 8.500M16.500 3.500c0 5-4.500 5.500-4.500 8.500s4.500 3.500 4.500 8.500' },
  }],
  ['Zahlen', {
    n1: { n: '1' }, n2: { n: '2' }, n3: { n: '3' }, n4: { n: '4' }, n5: { n: '5' }, n6: { n: '6' }, n7: { n: '7' }, n8: { n: '8' }, n9: { n: '9' },
    nA: { n: 'A' }, nB: { n: 'B' }, nC: { n: 'C' }, nD: { n: 'D' }, nL: { n: 'L' }, nS: { n: 'S' },
  }],
  ['Dinge', {
    rocket: { s: 'M8.5 10.5l-4.700.700 2.700-4.700 4.500-.8M13.500 15.500l-.7 4.700 4.700-2.700.8-4.500M6.500 16.500c-2 .7-2.800 4.300-2.800 4.300s3.600-.8 4.300-2.800', f: 'M21.500 2.500c-7 .2-11.700 3.300-13.500 8.500l5 5c5.200-1.800 8.300-6.500 8.500-13.500zM15.300 10.600a1.900 1.900 0 100-3.800 1.900 1.900 0 000 3.800z' },
    bulb: { s: 'M9.500 17.800h5M10.300 20.700h3.400M9.300 15.300a6 6 0 115.400 0c-.4.300-.7.800-.7 1.300h-4c0-.5-.3-1-.7-1.300z' },
    bolt: { f: 'M13.800 2.500L5 13.500h5.800L9.300 21.500 19 10h-6.500z' },
    fire: { f: 'M12.500 2.500c.8 4 6 5.800 6 11.500a6.500 6.500 0 01-13 0c0-3 1.700-4.600 2.700-6.800 1 .8 1.700 1.800 1.900 2.900 1.700-2 2.600-4.700 2.400-7.600z' },
    trophy: { s: 'M7.500 4h9v6a4.500 4.500 0 01-9 0zM7.500 6h-3c0 3 1 5 3.500 5M16.500 6h3c0 3-1 5-3.500 5M12 14.500V18M8 20.500h8M10 18h4' },
    crown: { f: 'M3 8l5 4 4-6.500L16 12l5-4-2 10.500H5z' },
    diamond: { s: 'M7 4.500h10l4.500 5.500L12 20.500 2.500 10zM2.500 10h19M12 20.500L8 10l2-5.500M12 20.500L16 10l-2-5.500' },
    shield: { s: 'M12 3.300l7.700 2.900v5.300c0 4.700-3 7.800-7.700 9.400-4.700-1.600-7.700-4.700-7.700-9.400V6.200z' },
    robot: { s: R(5, 8.500, 14, 10, 2.5) + 'M12 8.500V5.500M2.700 12v3.500M21.300 12v3.500', f: C(9, 13, 1.4) + C(15, 13, 1.4) + C(12, 4.200, 1.400) },
    chat: { s: 'M4 5.500h16v11h-8.500L7 20.300v-3.800H4z' },
    megaphone: { s: 'M4 10v4.300h3l9.500 5V5L7 10zM19.500 9.300a4 4 0 010 5.500' },
    mail: { s: R(3.3, 5.800, 17.400, 12.800, 1.500) + 'M3.800 7l8.200 6.500L20.200 7' },
    news: { s: 'M4 5h12.500v14.500H6a2 2 0 01-2-2zM16.500 9H20v8.500a2 2 0 01-2 2h-1.500M7 9h6.500M7 12.500h6.500M7 16h3.500' },
    phone: { s: R(7, 3, 10, 18, 2) + 'M11 17.700h2' },
    home: { s: 'M3.500 11.500L12 4.500l8.500 7M6 10v9.500h12V10M10 19.500v-5h4v5' },
    globe: { s: C(12, 12, 8.7) + 'M3.300 12h17.400M12 3.300c4.800 5.500 4.800 11.900 0 17.400M12 3.300c-4.800 5.500-4.800 11.900 0 17.400' },
    user: { s: C(12, 8, 4) + 'M4.500 20.300c.8-4.200 3.700-6.200 7.500-6.200s6.700 2 7.500 6.200' },
    thumbup: { s: 'M7.500 11v9M3.500 11h4v9h-4zM7.500 11l4-7.500c1.700 0 2.700 1.200 2.500 2.800L13.500 9.500h5a2 2 0 012 2.400l-1.300 6.500a2 2 0 01-2 1.600H7.500' },
    thumbdown: { s: 'M7.500 13V4M3.500 13h4V4h-4zM7.500 13l4 7.500c1.700 0 2.700-1.200 2.500-2.800l-.5-3.200h5a2 2 0 002-2.400L19.200 5.600a2 2 0 00-2-1.600H7.500' },
    smile: { s: C(12, 12, 8.7) + 'M8 14c1.900 2.700 6.100 2.700 8 0', f: C(9, 9.500, 1.200) + C(15, 9.500, 1.200) },
    frown: { s: C(12, 12, 8.7) + 'M8 16c1.900-2.700 6.100-2.700 8 0', f: C(9, 9.500, 1.200) + C(15, 9.500, 1.200) },
    magnet: { s: 'M5.500 4v8a6.500 6.500 0 0013 0V4h-4.300v8a2.200 2.200 0 01-4.400 0V4zM5.500 8h4.300M14.200 8h4.300' },
    gift: { s: R(3.500, 8, 17, 4.500, 0.800) + 'M5 12.500v8h14v-8M12 8v12.500M12 8C9 8 7.500 6.800 7.500 5.300 7.500 3 11 2.800 12 8zM12 8c3 0 4.500-1.200 4.500-2.700C16.500 3 13 2.800 12 8z' },
    coffee: { s: 'M5 9h11.500v6a4.500 4.500 0 01-4.500 4.500H9.500A4.500 4.500 0 015 15zM16.500 10.500h1.700a2.500 2.500 0 010 5h-1.900M8.500 3.500v2.500M13 3.500v2.500' },
    play: { f: 'M7 4.500l13 7.500-13 7.500z' },
    pause: { f: R(6, 4.500, 4.200, 15, 1) + R(13.800, 4.500, 4.200, 15, 1) },
    stop: { f: R(5.500, 5.500, 13, 13, 2) },
  }],
  ['Natur & Reise', {
    sun: { s: 'M12 2.500v2.500M12 19v2.500M2.500 12H5M19 12h2.500M5.300 5.300L7 7M17 17l1.700 1.700M18.700 5.300L17 7M7 17l-1.700 1.700', f: C(12, 12, 4.300) },
    moon: { f: 'M20 14.500A8.700 8.700 0 119.500 4a7 7 0 0010.500 10.500z' },
    cloud: { s: 'M7 18.500a4.300 4.300 0 01-.4-8.600 5.500 5.500 0 0110.700 1.200 3.800 3.800 0 01-.5 7.400z' },
    snow: { s: 'M12 3v18M4.200 7.500l15.600 9M19.800 7.500l-15.600 9M9.500 4.500L12 7l2.500-2.500M9.500 19.500L12 17l2.500 2.500' },
    leaf: { s: 'M5 19.500c0-9 5-14.500 15-15 .5 10-5 15.500-12.500 14M5 19.500c2-5 5-8 9-10' },
    paw: { f: E(12, 16, 4.800, 4) + E(5.500, 11, 2, 2.700) + E(18.500, 11, 2, 2.700) + E(9.300, 6.500, 2, 2.900) + E(14.700, 6.500, 2, 2.900) },
    plane: { f: 'M21 4.200c-1-1-2.600-.7-3.800.5L14 8 4.500 5.500 3 7l7.500 4.500-3.300 3.500-2.700-.4-1.300 1.200 3.500 1.900 1.900 3.500 1.200-1.300-.4-2.700 3.600-3.300L17.500 21l1.500-1.500L16.500 10l3.200-3.200c1.200-1.200 2.100-1.800 1.300-2.600z' },
    car: { s: 'M4 12l2-5.500h12l2 5.500v6H4zM4 12h16M6 18v2M18 18v2', f: C(7.500, 15, 1.200) + C(16.500, 15, 1.200) },
    ship: { s: 'M3.500 14h17l-2.500 5.500H6zM7 14V9h10v5M11 9V4.500h3V9' },
    truck: { s: 'M2.500 6h11.500v10.500H2.500zM14 10h4l3.500 3.500v3H14', f: C(7, 17.500, 2.200) + C(17.500, 17.500, 2.200) },
    anchor: { s: C(12, 5.500, 2) + 'M12 7.500v13M8.500 11h7M4 13.500c.3 4 3.700 7 8 7s7.700-3 8-7' },
    mountain: { f: 'M2 19.500L9 7l4 6.500L15.500 10 22 19.500z' },
  }],
];

// ---------------------------------------------------------------- Sticker: Lagen im 100er-Kasten
// ['p', Pfad, Füllung, Strich?, Breite?] oder ['t', Text, x, y, Größe, Farbe]. Drumherum ein weißer Rand.
const INK = '#1b2130', GREEN = '#089981', RED = '#f23645', BLUE = '#2962ff', ORANGE = '#ff9800', GOLD = '#ffc53d', DARKGOLD = '#c98a10';
const EYES = (x1, x2, y, r = 3.4) => [['p', C(x1, y, r) + C(x2, y, r), INK], ['p', C(x1 + 1.100, y - 1.200, r * 0.36) + C(x2 + 1.100, y - 1.200, r * 0.36), '#fff']];
const DRAWN = {
  rocket: { name: 'Rakete', turn: 38, l: [
    ['p', 'M42 72c0 12 8 22 8 22s8-10 8-22z', ORANGE], ['p', 'M46 72c0 7 4 13 4 13s4-6 4-13z', GOLD],
    ['p', 'M32 44L17 62v15l17-9zM68 44l15 18v15l-17-9z', RED], ['p', 'M50 5c15 12 21 30 18 52l-5 13H37l-5-13C29 35 35 17 50 5z', '#eef1f7'],
    ['p', 'M50 5c7 5.500 12 12.500 15 20.500H35C38 17.500 43 10.500 50 5z', RED], ['p', 'M34.500 63h31L63 70H37z', '#9aa3b5'], ['p', C(50, 40, 8.5), BLUE, INK, 3], ['p', C(47.500, 37.500, 2.300), '#fff'],
  ] },
  moon: { name: 'Mond', l: [
    ['p', 'M66 8a43 43 0 100 84C46 84 36 68 36 50S46 16 66 8z', GOLD], ['p', C(27, 34, 4.500) + C(20, 56, 3) + C(33, 74, 4), '#eaa91c'],
    ['p', star(74, 32, 5, 11, 4.700), GOLD], ['p', star(82, 62, 5, 7, 3), GOLD],
  ] },
  bull: { name: 'Bulle', l: [
    ['p', 'M30 30C13 31 5 20 8 6c5 9 13 11 25 12zM70 30c17 1 25-10 22-24-5 9-13 11-25 12z', '#f3e6cd', INK, 2.500],
    ['p', 'M26 36L8 38c2 9 9 12 20 10zM74 36l18 2c-2 9-9 12-20 10z', '#067a67'],
    ['p', 'M50 15c18 0 27 9 26 24-1 12-6 20-9 31-3 12-9 19-17 19s-14-7-17-19c-3-11-8-19-9-31-1-15 8-24 26-24z', GREEN],
    ['p', E(50, 72, 17, 13), '#bfeade'], ['p', E(43.500, 71, 2.800, 3.800) + E(56.500, 71, 2.800, 3.800), INK], ['p', 'M43 80c4 3 10 3 14 0', 'none', INK, 2.500], ...EYES(38, 62, 44, 4.500),
    ['p', 'M31 35l12 4M69 35l-12 4', 'none', INK, 3.500],
  ] },
  bear: { name: 'Bär', l: [
    ['p', C(23, 26, 14) + C(77, 26, 14), RED], ['p', C(23, 26, 7) + C(77, 26, 7), '#ffc2c8'], ['p', E(50, 54, 38, 36), RED],
    ['p', E(50, 67, 18, 14.500), '#ffdfe2'], ['p', 'M43 59c0-3 14-3 14 0s-4 7-7 7-7-4-7-7z', INK], ['p', 'M50 66v5M42 74c3 3 13 3 16 0', 'none', INK, 2.500], ...EYES(35, 65, 46, 4.500),
    ['p', 'M27 36l13 4M73 36l-13 4', 'none', INK, 3.500],
  ] },
  diamond: { name: 'Diamant', l: [
    ['p', 'M26 16h48l20 25-44 48L6 41z', '#4fc3f7'], ['p', 'M26 16L6 41h25zM74 16l20 25H69z', '#81d4fa'], ['p', 'M26 16h48L69 41H31z', '#b3e5fc'], ['p', 'M31 41h38L50 89z', '#29b6f6'],
    ['p', 'M26 16h48l20 25-44 48L6 41zM6 41h88M26 16l5 25 19 48 19-48 5-25', 'none', '#0277bd', 2.500],
  ] },
  fire: { name: 'Feuer', l: [
    ['p', 'M53 6c4 20 29 28 29 55a32 32 0 01-64 0c0-15 9-22 14-33 5 4 8 9 9 14 8-10 13-22 12-36z', '#ff6d00'], ['p', 'M51 42c4 11 16 15 16 29a17 17 0 01-34 0c0-9 6-13 8-19 3 2 5 4 5 7 4-5 6-11 5-17z', GOLD],
  ] },
  coin: { name: 'Bitcoin-Münze', l: [
    ['p', C(50, 50, 43), DARKGOLD], ['p', C(50, 50, 38), GOLD], ['p', C(50, 50, 31), 'none', DARKGOLD, 2.500],
    ['p', 'M40 32h13a9 9 0 010 18H40zM40 50h16a9.500 9.500 0 010 19H40zM34 32h6M34 69h6M45 25v7M53 25v7M45 69v7M53 69v7', 'none', '#7a4f05', 5],
  ] },
  moneybag: { name: 'Geldsack', l: [
    ['p', 'M36 8c5 3 9-2 14-2s9 5 14 2l-6 18H42z', '#b98a3e'], ['p', 'M42 26h16c14 10 27 28 27 46 0 13-10 20-35 20S15 85 15 72c0-18 13-36 27-46z', '#d8a854'], ['p', R(38, 23, 24, 7, 3.500), '#8a6224'],
    ['p', 'M50 44v36M59 52c-2-3-5-4-9-4-5 0-9 2-9 6.500 0 8 18 4 18 12.500 0 4.500-4 7-9 7-5 0-8-1.500-10-5', 'none', '#6b4a16', 4.500],
  ] },
  trophy: { name: 'Pokal', l: [
    ['p', 'M27 18H12c0 18 6 28 21 30M73 18h15c0 18-6 28-21 30', 'none', DARKGOLD, 6], ['p', 'M26 10h48v26c0 16-10 26-24 26S26 52 26 36z', GOLD], ['p', 'M34 16h7v24c0 5 1 9 3 12-7-3-10-9-10-16z', '#ffe49a'],
    ['p', 'M45 61h10v14H45z', DARKGOLD], ['p', R(31, 75, 38, 13, 3), '#5b4636'], ['p', star(52, 34, 5, 10, 4.300), '#fff'],
  ] },
  target: { name: 'Zielscheibe', l: [
    ['p', C(46, 54, 38), RED], ['p', C(46, 54, 28), '#fff'], ['p', C(46, 54, 18), RED], ['p', C(46, 54, 8), '#fff'],
    ['p', 'M46 54L78 22', 'none', INK, 4.500], ['p', 'M74 26V12L86 4v10h10L88 26z', BLUE],
  ] },
  alarm: { name: 'Wecker', l: [
    ['p', 'M24 84l-7 9M76 84l7 9', 'none', INK, 6], ['p', E(24, 20, 13, 11) + E(76, 20, 13, 11), RED], ['p', C(50, 54, 37), RED], ['p', C(50, 54, 29), '#fff'],
    ['p', 'M50 36v18l12 8', 'none', INK, 5], ['p', C(50, 54, 3.500), INK],
  ] },
  bolt: { name: 'Blitz', l: [['p', 'M58 4L16 56h28l-8 40 48-56H54z', GOLD, DARKGOLD, 2.500]] },
  whale: { name: 'Wal', l: [
    ['p', 'M52 22c0-8-6-12-12-11M52 22c0-8 6-12 12-11', 'none', '#81d4fa', 5],
    ['p', 'M7 62c0-20 18-34 42-34 21 0 33 10 38 22 2-6 0-13-6-17 9-2 14 3 15 9 4-4 5-1 3 4-1 24-18 40-46 40C27 86 7 78 7 62z', BLUE],
    ['p', 'M8 66c12 8 33 11 53 4-5 11-16 16-30 16-13-1-21-8-23-20z', '#cfdcff'], ['p', 'M52 70c2 9 10 13 17 12-1-7-6-12-12-14z', '#1e48c8'], ...EYES(27, 27, 56, 4),
  ] },
  greencandle: { name: 'Grüne Kerze', l: [
    ['p', R(47, 3, 6, 94, 3), '#067a67'], ['p', R(28, 18, 44, 62, 7), GREEN], ...EYES(41, 59, 42, 4.300), ['p', 'M38 55c5 9 19 9 24 0z', '#fff', INK, 2.500],
  ] },
  redcandle: { name: 'Rote Kerze', l: [
    ['p', R(47, 3, 6, 94, 3), '#b71c2b'], ['p', R(28, 18, 44, 62, 7), RED], ...EYES(41, 59, 42, 4.300), ['p', 'M39 63c5-8 17-8 22 0', 'none', INK, 3.500], ['p', 'M66 50c3 5 5 7 5 10a4.500 4.500 0 01-9 0c0-3 2-5 4-10z', '#81d4fa'],
  ] },
  crown: { name: 'Krone', l: [
    ['p', 'M10 30l20 18 20-34 20 34 20-18-9 50H19z', GOLD], ['p', R(19, 72, 62, 11, 3), DARKGOLD], ['p', C(10, 27, 5) + C(50, 11, 5.500) + C(90, 27, 5), GOLD], ['p', C(50, 60, 6), RED], ['p', C(32, 63, 4) + C(68, 63, 4), BLUE],
  ] },
  warnsign: { name: 'Achtung', l: [
    ['p', 'M44 11a7 7 0 0112 0l37 66a7 7 0 01-6 10H13a7 7 0 01-6-10z', INK], ['p', 'M47 19a3.500 3.500 0 016 0l32 56a3.500 3.500 0 01-3 5H18a3.500 3.500 0 01-3-5z', GOLD], ['p', 'M45 36h10l-2 24h-6z' + C(50, 69, 5), INK],
  ] },
  stopsign: { name: 'Stoppschild', l: [
    ['p', 'M31 6h38l25 25v38L69 94H31L6 69V31z', '#fff'], ['p', 'M33 11h34l22 22v34L67 89H33L11 67V33z', RED], ['t', 'STOP', 50, 51.500, 25, '#fff'],
  ] },
};
/** Wort-Sticker: Form und Farben; mehrere Zeilen mit „|“. */
const WORDS = [
  ['tothemoon', 'TO THE|MOON!', 'bubble', BLUE], ['hodl', 'HODL', 'slab', ORANGE], ['buythedip', 'BUY|THE DIP', 'burst', GREEN], ['breakout', 'BREAK|OUT', 'burst', BLUE],
  ['fakeout', 'FAKE|OUT', 'burst', RED], ['long', 'LONG ▲', 'slab', GREEN], ['short', 'SHORT ▼', 'slab', RED], ['entry', 'EINSTIEG', 'tag', BLUE], ['exit', 'AUSSTIEG', 'tag', ORANGE],
  ['takeprofit', 'TAKE PROFIT', 'stamp', GREEN], ['stoploss', 'STOP LOSS', 'stamp', RED], ['fomo', 'FOMO', 'bubble', RED], ['wait', 'ABWARTEN', 'slab', '#787b86'], ['news', 'NEWS', 'tag', RED],
  ['bullrun', 'BULL|RUN', 'burst', ORANGE], ['bearmarket', 'BEAR|MARKET', 'slab', '#5d1a22'], ['oversold', 'ÜBERVERKAUFT', 'stamp', BLUE], ['overbought', 'ÜBERKAUFT', 'stamp', ORANGE],
  ['confirmed', 'BESTÄTIGT', 'stamp', GREEN], ['notrade', 'KEIN TRADE', 'stamp', '#787b86'],
];
const M = document.createElement('canvas').getContext('2d');
const HEAVY = `800 30px ${FONT}`;
const built = new Map();
/** Sticker als { w, h, turn, l (Lagen) }; Wort-Sticker werden beim ersten Mal nach ihrer Textbreite gebaut. */
export function stickerOf(id) {
  if (built.has(id)) return built.get(id);
  let s = null;
  if (DRAWN[id]) s = { w: 100, h: 100, turn: 0, ...DRAWN[id] };
  else {
    const w = WORDS.find((x) => x[0] === id);
    if (w) s = wordSticker(...w);
  }
  if (s) built.set(id, s);
  return s;
}
function wordSticker(id, text, form, col) {
  const rows = tr(text).split('|');
  M.font = HEAVY;
  const tw = Math.max(...rows.map((s) => M.measureText(s).width)), fg = contrast(col);
  const lines = (cx, cy, color, size = 30) => rows.map((s, i) => ['t', s, cx, cy + (i - (rows.length - 1) / 2) * size * 1.080, size, color]);
  const name = rows.join(' ');
  if (form === 'burst') {
    const ro = tw / 2 + 34, c = ro + 2;
    return { name, w: 2 * c, h: 2 * c, turn: -8, l: [['p', star(c, c, 16, ro, ro * 0.84), col], ['p', C(c, c, ro * 0.74), 'none', fg, 2.500], ...lines(c, c + 1, fg, 28)] };
  }
  const w = tw + 44, h = rows.length * 33 + 24;
  if (form === 'bubble') {
    return { name, w, h: h + 18, turn: -5, l: [['p', R(0, 0, w, h, 18), col], ['p', `M${w * 0.22} ${h - 6}l-6 24 28-22z`, col], ...lines(w / 2, h / 2 + 1, fg)] };
  }
  if (form === 'tag') {
    return { name, w: w + 16, h, turn: 0, l: [['p', `M${w - 6} 0L${w + 16} ${h / 2}L${w - 6} ${h}H8a8 8 0 01-8-8V8a8 8 0 018-8z`, col], ['p', C(14, h / 2, 5), '#fff'], ...lines(w / 2 + 8, h / 2 + 1, fg)] };
  }
  if (form === 'stamp') {
    return { name, w, h, turn: -9, l: [['p', R(0, 0, w, h, 9), '#fff'], ['p', R(5, 5, w - 10, h - 10, 6), 'none', col, 4], ['p', R(11, 11, w - 22, h - 22, 3), 'none', col, 1.500], ...lines(w / 2, h / 2 + 1, col, 28)] };
  }
  return { name, w, h, turn: -4, l: [['p', `M8 0H${w}L${w - 8} ${h}H0z`, col], ...lines(w / 2, h / 2 + 1, fg)] };
}
export const STICKERS = [['Bilder', Object.keys(DRAWN)], ['Wörter', WORDS.map((w) => w[0])]];

// ---------------------------------------------------------------- Malen
const paths = new Map();
const P = (d) => {
  let p = paths.get(d);
  if (!p) paths.set(d, (p = new Path2D(d)));
  return p;
};
export const iconOf = (id) => {
  for (const [, set] of ICONS) if (set[id]) return set[id];
  return null;
};
/** Icon mittig um den Nullpunkt, size × size px, in der Farbe col. */
export function paintIcon(ctx, id, size, col) {
  const ic = iconOf(id);
  if (!ic) return;
  const k = size / 24;
  ctx.scale(k, k);
  ctx.translate(-12, -12);
  ctx.fillStyle = ctx.strokeStyle = col;
  ctx.lineWidth = 2;
  ctx.lineCap = ctx.lineJoin = 'round';
  if (ic.n) {
    ctx.beginPath();
    ctx.arc(12, 12, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = contrast(col);
    ctx.font = `700 14px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(ic.n, 12, 12.700);
    return;
  }
  if (ic.f) ctx.fill(P(ic.f), 'evenodd');
  if (ic.s) ctx.stroke(P(ic.s));
}
/** Sticker mittig um den Nullpunkt, w px breit. */
export function paintSticker(ctx, id, w) {
  const s = stickerOf(id);
  if (!s) return;
  const k = w / s.w;
  ctx.scale(k, k);
  if (s.turn) ctx.rotate((s.turn * Math.PI) / 180);
  ctx.translate(-s.w / 2, -s.h / 2);
  ctx.lineCap = ctx.lineJoin = 'round';
  // weißer Rand ringsum, mit weichem Schatten
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, .35)';
  ctx.shadowBlur = 5;
  ctx.strokeStyle = ctx.fillStyle = '#fff';
  for (const [t, d, fill, , sw] of s.l) {
    if (t !== 'p') continue;
    ctx.lineWidth = 9 + (fill === 'none' ? sw || 0 : 0);
    ctx.stroke(P(d));
  }
  ctx.restore();
  for (const l of s.l) {
    if (l[0] === 't') {
      const [, text, x, y, size, col] = l;
      ctx.font = `800 ${size}px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = col;
      ctx.fillText(text, x, y);
      continue;
    }
    const [, d, fill, stroke, sw] = l;
    if (fill !== 'none') {
      ctx.fillStyle = fill;
      ctx.fill(P(d));
    }
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = sw;
      ctx.stroke(P(d));
    }
  }
}
export function paintEmoji(ctx, ch, size) {
  ctx.font = `${size}px ${EMOJI_FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#000';
  ctx.fillText(ch, 0, size * 0.060);
}

// ---------------------------------------------------------------- Auswahl (SVG)
export function iconSvg(id) {
  const ic = iconOf(id);
  if (!ic) return '';
  if (ic.n) return `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10" fill="currentColor"/><text x="12" y="17" text-anchor="middle" font-size="14" font-weight="700" fill="var(--panel)">${ic.n}</text></svg>`;
  return `<svg viewBox="0 0 24 24" aria-hidden="true">${ic.f ? `<path d="${ic.f}" fill="currentColor" fill-rule="evenodd"/>` : ''}${ic.s ? `<path d="${ic.s}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>` : ''}</svg>`;
}
export function stickerSvg(id) {
  const s = stickerOf(id);
  if (!s) return '';
  const pad = 8, turn = s.turn ? ` transform="rotate(${s.turn} ${s.w / 2} ${s.h / 2})"` : '';
  // gedrehte Sticker brauchen etwas mehr Platz
  const a = (Math.abs(s.turn) * Math.PI) / 180, bw = s.w * Math.cos(a) + s.h * Math.sin(a) + 2 * pad, bh = s.w * Math.sin(a) + s.h * Math.cos(a) + 2 * pad;
  const rim = s.l.filter((l) => l[0] === 'p').map(([, d, fill, , sw]) => `<path d="${d}" fill="none" stroke="#fff" stroke-width="${9 + (fill === 'none' ? sw || 0 : 0)}"/>`).join('');
  const body = s.l.map((l) => (l[0] === 't'
    ? `<text x="${l[2]}" y="${l[3] + l[4] * 0.350}" text-anchor="middle" font-size="${l[4]}" font-weight="800" fill="${l[5]}">${l[1]}</text>`
    : `<path d="${l[1]}" fill="${l[2]}"${l[3] ? ` stroke="${l[3]}" stroke-width="${l[4]}"` : ''}/>`)).join('');
  return `<svg viewBox="${(s.w - bw) / 2} ${(s.h - bh) / 2} ${bw} ${bh}" aria-hidden="true"><g stroke-linecap="round" stroke-linejoin="round"${turn}>${rim}${body}</g></svg>`;
}

// ---------------------------------------------------------------- Emojis nach Gruppen
export const EMOJIS = [
  ['Börse', '🚀 🌕 🌙 📈 📉 📊 💹 💰 💸 💵 💶 💷 💳 💎 🙌 🐂 🐻 🦍 🐋 🦈 🔥 💥 ⚡ ⭐ 🌟 ✨ 🎯 🏆 🥇 🥈 🥉 👑 🎰 🎲 ⏰ ⏳ 🔔 🔕 🔒 🔓 🔑 ⚖️ 🧲 🛑 🚧 ⚠️ ❗ ❓ ✅ ❌ ⛔ 🚫 💯 💣'],
  ['Gesichter', '😀 😃 😄 😁 😆 😅 😂 🤣 😊 🙂 🙃 😉 😍 😘 😎 🤩 🥳 🤔 🤨 😐 😑 😶 🙄 😏 😬 😴 🤤 😷 🤒 🤢 🤮 🥵 🥶 😵 🤯 🤠 😕 😟 🙁 😮 😲 😳 🥺 😨 😰 😢 😭 😱 😞 😓 😩 😤 😡 🤬 😈 👿 💀 👻 👽 🤖 💩'],
  ['Hände & Herzen', '👍 👎 👌 ✌️ 🤞 🤟 🤘 🤙 👈 👉 👆 👇 ☝️ ✋ 🖐️ 👋 ✊ 👊 👏 🙌 👐 🤲 🤝 🙏 💪 🧠 👀 👁️ ❤️ 🧡 💛 💚 💙 💜 🖤 💔'],
  ['Tiere & Natur', '🐂 🐻 🐼 🦁 🐯 🐺 🦊 🐶 🐱 🐰 🐸 🐵 🙈 🙉 🙊 🐔 🐧 🦅 🦉 🐢 🐍 🐙 🦀 🐟 🐬 🐳 🐘 🦄 🐝 🦋 🐌 ☀️ ⛅ ☁️ 🌧️ ⛈️ ❄️ 🌈 🌊 💧 🌪️ 🌋 🌍 🌎 🌏 🌲 🌴 🌵 🌱 🍀 🍁 🌹 🌻'],
  ['Essen', '🍕 🍔 🍟 🌭 🍿 🍎 🍌 🍒 🍓 🍉 🍇 🥑 🌽 🥕 🍞 🧀 🥚 🥩 🍩 🍪 🎂 🍫 🍭 ☕ 🍵 🥤 🍺 🍻 🥂 🍷 🍾'],
  ['Dinge & Reise', '💡 🔦 💻 📱 📞 📺 📷 🔍 📌 📍 📎 ✂️ 📝 ✏️ 📅 📋 📁 📰 📚 ✉️ 📦 🛒 🎁 🎉 🎊 🎈 🔧 🔨 ⚙️ 🧪 💊 🛡️ 🏦 🏠 🏭 ⛏️ 🛢️ ⛽ 🔋 🔌 🚗 🏎️ 🚚 🚂 ✈️ 🛫 🛬 🚁 🛸 🚢 ⚓ 🗽 🏖️ 🏝️ ⛰️'],
  ['Zeichen', '✅ ☑️ ✔️ ❌ ❎ ➕ ➖ ✖️ ❗ ❓ ‼️ ⁉️ 🔴 🟠 🟡 🟢 🔵 🟣 ⚫ ⚪ 🟥 🟧 🟨 🟩 🟦 ⬛ ⬜ 🔺 🔻 🔼 🔽 ▶️ ⏸️ ⏹️ ⏩ ⏪ ⬆️ ⬇️ ⬅️ ➡️ ↗️ ↘️ 🔄 ♻️ 🆕 🆙 🆗 🔝 1️⃣ 2️⃣ 3️⃣ 4️⃣ 5️⃣ 6️⃣ 7️⃣ 8️⃣ 9️⃣ 🔟'],
].map(([name, list]) => [name, list.split(' ')]);
