// Das bxai.one-Logo in 3D-ASCII, dreht sich nach links um die eigene Achse
// (Browser-Fassung von ascii_logo/bxai_logo_3d.py).
//
// 1) Startbildschirm: eine Umdrehung (TURN_MS), endet mit der Vorderseite. Ist die App dann noch nicht
//    bereit (Ereignis „fv-ready“ aus main.js), dreht es weiter, höchstens 12 s. Klick oder Taste überspringt.
// 2) window.bxLogo.spin(pre, { turnMs, box, fps }) – dreht ohne Ende, z. B. als Hintergrund des Anmelde- und
//    Registrierungsfensters (boot.js) oder des Charts (chartbg.js; box = Fläche, an die das Raster passt,
//    sonst das Fenster). Gibt eine Funktion zum Anhalten zurück.
// Klassisches Skript direkt nach dem Markup, damit der Bildschirm sofort steht.
(() => {
  // ---- Einstellungen ------------------------------------------------------
  const TURN_MS = 3200;   // Startbildschirm: Dauer einer Umdrehung
  const BG_TURN_MS = 14000; // Anmeldefenster: Dauer einer Umdrehung (wie im Python-Original)
  const EASE = 0.45;      // 0 = gleichmäßig; >0 = verweilt, wenn die Front zu sehen ist
  const DEPTH = 3.0;      // Tiefe der Extrusion
  const STEP = 0.18;      // Abtastdichte der Oberfläche
  const COLS = 150;       // Zeichen pro Zeile (mehr = feiner, kleiner)
  const MAX_MS = 12000;   // Startbildschirm spätestens dann ausblenden
  const RAMP = '.,-~:;=!*#$@';
  // -------------------------------------------------------------------------

  const GLYPHS = {
    b: ['##.....', '##.....', '##.....', '##.....', '######.', '##...##', '##...##', '##...##', '##...##', '######.'],
    x: ['.......', '.......', '.......', '.......', '##...##', '.##.##.', '..###..', '..###..', '.##.##.', '##...##'],
    a: ['.......', '.......', '.......', '.......', '.######', '##...##', '##...##', '##...##', '##..###', '.######'],
    i: ['##', '##', '..', '..', '##', '##', '##', '##', '##', '##'],
    '.': ['..', '..', '..', '..', '..', '..', '..', '..', '##', '##'],
    o: ['.......', '.......', '.......', '.......', '.#####.', '##...##', '##...##', '##...##', '##...##', '.#####.'],
    n: ['.......', '.......', '.......', '.......', '######.', '##...##', '##...##', '##...##', '##...##', '##...##'],
    e: ['.......', '.......', '.......', '.......', '.#####.', '##...##', '#######', '##.....', '##...##', '.#####.'],
  };
  const TEXT = 'bxai.one';
  // Das Logo dreht sich immer – auch wenn „Animationen reduzieren“ an ist (bei Windows Server Standard).
  // Stehend statt drehend: hier true eintragen.
  const quick = false;
  const ease = (t) => t - EASE * Math.sin(t);

  // Oberflächenpunkte + Normalen des extrudierten Schriftzugs (einmal berechnet)
  const rowsTxt = [];
  for (let r = 0; r < 10; r++) rowsTxt.push([...TEXT].map((ch, k) => GLYPHS[ch][r] + (k < TEXT.length - 1 ? '.' : '')).join(''));
  const H = rowsTxt.length, W = rowsTxt[0].length;
  const filled = (r, c) => r >= 0 && r < H && c >= 0 && c < W && rowsTxt[r][c] === '#';
  const s = [], d = [];
  for (let v = STEP / 2; v < 1; v += STEP) s.push(v);
  for (let v = STEP / 2; v < DEPTH; v += STEP) d.push(v);
  const Pa = [], Na = [];
  const add = (x, y, z, nx, ny, nz) => { Pa.push(x - W / 2, -(y - H / 2), z - DEPTH / 2); Na.push(nx, -ny, nz); };
  for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) {
    if (!filled(r, c)) continue;
    for (const [z, nz] of [[0, -1], [DEPTH, 1]]) for (const v of s) for (const u of s) add(c + u, r + v, z, 0, 0, nz);
    for (const dd of d) for (const u of s) {
      if (!filled(r, c - 1)) add(c, r + u, dd, -1, 0, 0);
      if (!filled(r, c + 1)) add(c + 1, r + u, dd, 1, 0, 0);
      if (!filled(r - 1, c)) add(c + u, r, dd, 0, -1, 0);
      if (!filled(r + 1, c)) add(c + u, r + 1, dd, 0, 1, 0);
    }
  }
  const P = Float64Array.from(Pa), N = Float64Array.from(Na);
  const L = [-0.35, 0.45, -1.0];
  const ln = Math.hypot(L[0], L[1], L[2]) / 1.05;
  const lx = L[0] / ln, ly = L[1] / ln, lz = L[2] / ln;

  /** Zeichnet das Logo in ein <pre>, Raster passend zur Fenstergröße (bzw. zur Größe von `box`). */
  function createLogo(pre, box = null) {
    let cols = COLS, rows = 40, aspect = 0.5;
    const area = () => (box ? { w: box.clientWidth, h: box.clientHeight } : { w: innerWidth, h: innerHeight });
    function fit() {
      const { w: aw, h: ah } = area();
      if (!aw || !ah) return;
      const fs = Math.max(5, Math.min(16, aw / (COLS * 0.6)));
      pre.style.fontSize = fs + 'px';
      const probe = document.createElement('span');
      probe.textContent = 'M'.repeat(50);
      pre.append(probe);
      const b = probe.getBoundingClientRect();
      probe.remove();
      const cw = b.width / 50 || fs * 0.6, ch = b.height || fs;
      aspect = cw / ch;
      cols = Math.max(20, Math.floor(aw / cw));
      rows = Math.max(10, Math.floor(ah / ch));
    }
    function draw(a) {
      const cam = W * 1.8;
      const sx = Math.min((cols - 4) / (W * 1.05), (rows - 4) / aspect / (H * 1.6));
      const sy = sx * aspect; // Zeichen sind höher als breit
      const cx = cols / 2, cy = rows / 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      const n = cols * rows;
      const zbuf = new Float64Array(n).fill(Infinity);
      const out = new Array(n).fill(' ');
      for (let i = 0; i < P.length; i += 3) {
        const x = P[i] * ca + P[i + 2] * sa;
        const z = -P[i] * sa + P[i + 2] * ca;
        const persp = cam / (z + cam);
        const px = Math.trunc(cx + sx * x * persp);
        const py = Math.trunc(cy - sy * P[i + 1] * persp);
        if (px < 0 || px >= cols || py < 0 || py >= rows) continue;
        const k = py * cols + px;
        if (z >= zbuf[k]) continue;
        zbuf[k] = z;
        const lum = (N[i] * ca + N[i + 2] * sa) * lx + N[i + 1] * ly + (-N[i] * sa + N[i + 2] * ca) * lz;
        out[k] = RAMP[Math.min(RAMP.length - 1, Math.max(0, Math.trunc(lum * (RAMP.length - 1))))];
      }
      let txt = '';
      for (let r = 0; r < rows; r++) txt += out.slice(r * cols, (r + 1) * cols).join('') + '\n';
      pre.textContent = txt;
    }
    fit();
    if (box) {
      const ro = new ResizeObserver(fit);
      ro.observe(box);
      return { draw, destroy: () => ro.disconnect() };
    }
    addEventListener('resize', fit);
    return { draw, destroy: () => removeEventListener('resize', fit) };
  }

  /** Dreht ohne Ende (Hintergrund). Rückgabe: Anhalten. */
  function spin(pre, { turnMs = BG_TURN_MS, box = null, fps = 30 } = {}) {
    const logo = createLogo(pre, box);
    if (quick) { logo.draw(0); return logo.destroy; }
    const t0 = performance.now();
    let raf = 0, last = 0;
    const tick = (now) => {
      raf = requestAnimationFrame(tick);
      if (now - last < 1000 / fps) return; // 30 Bilder/s reichen
      last = now;
      logo.draw(ease((2 * Math.PI * ((now - t0) % turnMs)) / turnMs));
    };
    raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(raf); logo.destroy(); };
  }
  window.bxLogo = { spin };

  // ---- Startbildschirm -----------------------------------------------------
  const root = document.getElementById('splash');
  const term = document.getElementById('splashTerm');
  if (!root || !term) return;
  const start = performance.now();
  let ready = false, done = false;
  addEventListener('fv-ready', () => { ready = true; }, { once: true });
  const logo = createLogo(term);

  let turn = 0;
  function tick(now) {
    if (done) return;
    const el = now - start;
    // Nur am Ende einer Umdrehung (Vorderseite) ausblenden, sobald die App bereit ist
    const n = Math.floor(el / TURN_MS);
    if (n > turn && (ready || el > MAX_MS)) { logo.draw(0); return finish(); }
    turn = n;
    logo.draw(ease((2 * Math.PI * (el % TURN_MS)) / TURN_MS));
    requestAnimationFrame(tick);
  }

  function finish() {
    if (done) return;
    done = true;
    logo.destroy();
    root.classList.add('out');
    setTimeout(() => root.remove(), 400);
  }

  if (quick) {
    // Ohne Animation: Logo stehend zeigen, bis die App bereit ist
    logo.draw(0);
    const iv = setInterval(() => { if (ready || performance.now() - start > MAX_MS) { clearInterval(iv); finish(); } }, 100);
  } else requestAnimationFrame(tick);

  root.addEventListener('pointerdown', finish);
  addEventListener('keydown', function skip() { finish(); removeEventListener('keydown', skip); });
})();
