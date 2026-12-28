// Symbole der Werkzeugleiste am PC: feine Linien (1 px) in einem Feld von 28 × 28, Ankerpunkte als kleine Ringe. Selbst gezeichnet.
// Halbe Koordinaten (5.5 statt 5): so liegt eine 1 px breite Linie genau auf einem Bildpunkt und wird scharf.
// Die Ringe haben die Farbe des Feldes dahinter (--tb-face, style.css), damit die Linie nicht durch sie hindurchscheint.

// w: Linienstärke; schräge und runde Formen wirken bei 1 px blasser als gerade und bekommen etwas mehr
const I = (d, w = 1) => `<svg viewBox="0 0 28 28" width="28" height="28" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const P = (d, more = '') => `<path d="${d}"${more}/>`;
const RING = (...pts) => pts.map(([x, y]) => `<circle class="tb-ring" cx="${x}" cy="${y}" r="2"/>`).join('');

// Teile, die in mehreren Symbolen vorkommen
const MAGNET = 'M6.500 23.500v-11a7.500 7.500 0 0115 0v11h-5v-11a2.500 2.500 0 00-5 0v11z';
const EYE = P('M2.500 12.500c2.700-4.300 6.200-6.500 10-6.500s7.300 2.200 10 6.500c-2.700 4.300-6.200 6.500-10 6.500s-7.300-2.200-10-6.500z');
const PENCIL = P('M4.500 19.500V16L15.700 4.700a1.700 1.700 0 012.400 0l1.200 1.200a1.700 1.700 0 010 2.400L8 19.500zM4.700 16.200l3.200 3.200M13.700 6.700l3.600 3.600');
const STAR = 'M14 4.500l2.900 6.300 6.900.8-5.100 4.700 1.400 6.800-6.100-3.400-6.100 3.400 1.400-6.800-5.100-4.700 6.900-.8z';

/** Werkzeuge mit eigenem Symbol; alle übrigen nehmen ihr gewohntes, dünn gezeichnet (thin). */
const TOOL_ICONS = {
  cross: I(P('M14.500 3v8M14.500 18v8M3 14.500h8M18 14.500h8')),
  trend: I(P('M5.500 22.500L22 6') + RING([5.5, 22.5], [22, 6]), 1.15),
  fib: I(P('M3 5.500h22M3 11.500h21.500M3 17.500h22M3.500 23.500H25') + RING([24.5, 11.5], [3.5, 23.5])),
  xabcd: I(P('M5.500 22.500L8.500 6.500 13 13.500zM13 13.500L20.500 6.500l3 13.500z') + RING([5.5, 22.5], [8.5, 6.5], [13, 13.5], [20.5, 6.5], [23.5, 20]), 1.1),
  long: I(P('M5.500 6.500H25M5 17.500h20M5.500 22.500H25M13.500 9.500v5h4') + RING([5.5, 6.5], [5.5, 22.5])),
  short: I(P('M5.500 5.500H25M5 10.500h20M5.500 22.500H25M17 14.700c-.4-.8-1.200-1.200-2.200-1.200-1.300 0-2.200.600-2.200 1.600 0 2.200 4.600 1 4.600 3.200 0 1-.9 1.700-2.300 1.700-1.100 0-2-.5-2.500-1.300') + RING([5.5, 5.5], [5.5, 22.5])),
  brush: I(P('M2.500 21.500c4.200-.8 4.200-4.800 6-8.200 1.900-3.500 7-3.800 8.900-.7 2 3.400-.4 8.900-6.200 8.900z') + P('M16.800 5.500c-1.700 2.300-.1 6 2.900 6 2.300 0 3.700-2.500 5.800-6'), 1.15),
  text: I(P('M7.500 9V6.500h14V9M14.500 6.500v17M12 23.500h5')),
  emoji: I(P('M6.500 3.500h15a3 3 0 013 3v13.300l-4.700 4.700H6.500a3 3 0 01-3-3v-15a3 3 0 013-3z') + P('M24.300 19.500h-2.800a2 2 0 00-2 2v2.800M10.500 15.500c1.500 2 5 2 6.500 0') + '<g fill="currentColor" stroke="none"><circle cx="11.200" cy="11.700" r=".9"/><circle cx="16.300" cy="11.700" r=".9"/></g>'),
};

/** Knöpfe der Leiste, die keine Zeichenwerkzeuge sind. */
export const BAR = {
  // Gewinnkurve einer Option: unten flach, ab dem Ausübungspreis steigend, dazu die Nulllinie
  options: I(P('M2.500 14.500h23', ' stroke-dasharray="2 2"') + P('M3.500 21.500h9L25 7')),
  range: I(P('M2.500 4.500v19M25.500 4.500v19M14 8.500c.6 3.700 1.800 4.900 5.500 5.500-3.700.6-4.900 1.800-5.500 5.500-.6-3.700-1.800-4.900-5.500-5.500 3.700-.6 4.900-1.800 5.500-5.500z')),
  ruler: I(P('M3.200 19.300L19.300 3.200a1 1 0 011.400 0l4.100 4.100a1 1 0 010 1.400L8.700 24.800a1 1 0 01-1.400 0l-4.100-4.100a1 1 0 010-1.400zM7 15.500l2 2M10 12.500l3 3M13 9.500l2 2M16 6.500l3 3'), 1.25),
  zoomIn: I('<circle cx="12.500" cy="12.500" r="8"/>' + P('M18.300 18.300L24 24M9 12.500h7M12.500 9v7')),
  zoomOut: I('<circle cx="12.500" cy="12.500" r="8"/>' + P('M18.300 18.300L24 24M9 12.500h7')),
  magnet: I(P(MAGNET + 'M6.500 19.500h5M16.500 19.500h5')),
  magnetStrong: I(P(MAGNET) + P('M6.500 19.500h5v4h-5zM16.500 19.500h5v4h-5z', ' fill="currentColor"')),
  stay: I(PENCIL + P('M16.500 18.500h8v6h-8zM18.500 18.500v-2a2 2 0 013.700-1M20.500 21v1'), 1.1),
  stayOn: I(PENCIL + P('M16.500 18.500h8v6h-8zM18.500 18.500v-2a2 2 0 014 0v2M20.500 21v1'), 1.1),
  unlocked: I('<rect x="6.500" y="12.500" width="15" height="11" rx="2"/>' + P('M9.500 12.500v-4a4 4 0 017.500-1.900M14 16.500v3')),
  locked: I('<rect x="6.500" y="12.500" width="15" height="11" rx="2"/>' + P('M10 12.500v-4a4 4 0 018 0v4M14 16.500v3')),
  eye: I(EYE + '<circle cx="12.500" cy="12.500" r="3.500"/>' + P('M14.500 25.500c1.700-.3 1.700-1.900 2.500-3.200.8-1.400 2.900-1.500 3.600-.2.8 1.400-.2 3.400-2.500 3.400zM21 21.500c.500-1.300 2-1.500 4-2.500'), 1.15),
  eyeOff: I(EYE + '<circle cx="12.500" cy="12.500" r="3.500"/>' + P('M4 22L21 3'), 1.15),
  trash: I(P('M5.500 7.500h17M10.500 7.500v-2a1 1 0 011-1h5a1 1 0 011 1v2M7.500 7.500l.9 15a1 1 0 001 1h9.200a1 1 0 001-1l.9-15')),
  star: I(P(STAR)),
  starOn: I(P(STAR, ' fill="currentColor"')),
};

/** Vorhandenes Symbol (28er-Feld, 1.5 px) in der feinen Art: 1 px Linie, um einen halben Bildpunkt verschoben, damit sie scharf ist. */
const thin = (svg) => svg
  .replace(/viewBox="0 0 28 28" width="\d+" height="\d+"/, 'viewBox="-.5 -.5 28 28" width="28" height="28"')
  .replace(/stroke-width="1\.[4-8]"/, 'stroke-width="1"')
  .replace(/<circle ([^>]*?)r="2" fill="currentColor"\/>/g, '<circle class="tb-ring" $1r="2"/>');

/** Symbol eines Werkzeugs für die Leiste und ihre Menüs. */
export const toolIcon = (id, icon) => TOOL_ICONS[id] || thin(icon || '');
