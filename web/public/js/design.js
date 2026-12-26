// Aussehen der Seite. Zwei Dinge lassen sich umschalten, beide gemerkt je Gerät (nicht im Konto):
//   * Ansicht: PC-Seite oder iPad-Seite. Von selbst bekommt ein Gerät mit Maus die PC-Seite, eins, das nur mit dem Finger
//     bedient wird, die iPad-Seite. Der Knopf mit der Farbpalette oben rechts zeigt die jeweils andere (main.js, mobile.js).
//   * Stil: „Apple“ (apple.css) oder „Klassisch“ (nur style.css), im Konto-Menü. Das Handy (auch quer) bleibt bei Apple.
// Klassisches Skript im Kopf der Seite: so stimmt das Aussehen schon beim ersten Bild und im Anmeldefenster.
(() => {
  const link = document.getElementById('appleCss');
  if (!link) return;
  const load = (key, ok) => { try { const v = localStorage.getItem(key); return ok.includes(v) ? v : null; } catch { return null; } };
  const save = (key, v) => { try { v ? localStorage.setItem(key, v) : localStorage.removeItem(key); } catch { /* ohne Speicher: gilt bis zum Neuladen */ } };
  const changed = () => dispatchEvent(new Event('bx:design'));

  // ---------------------------------------------------------------- Ansicht: PC oder iPad
  // Welche Seite man sieht, entscheiden die @media-Regeln der CSS-Dateien und phoneMq (util.js): an der Breite und Höhe, und
  // daran, ob es Maus (hover: hover, pointer: fine) oder Finger (hover: none, pointer: coarse) gibt. Ist eine Ansicht gewählt,
  // steht dort statt Maus/Finger „immer“ bzw. „nie“. Breite und Höhe zählen weiter: Handys und schmale Fenster behalten ihre
  // Ansicht. Alles, was wirklich von der Bedienung abhängt (z. B. Zeichnen mit dem Finger), fragt weiter matchMedia() direkt.
  const VIEW = 'fv.view', VIEWS = ['pc', 'ipad'];
  const IPAD = '(min-width: 761px) and (hover: none) and (pointer: coarse) and (min-height: 500px)';
  const ALWAYS = '(min-width: 0px)', NEVER = '(max-width: 0px)';
  const FEATURE = /\(\s*(hover|pointer)\s*:\s*(\w+)\s*\)/g;
  let view = load(VIEW, VIEWS); // null: wie es zum Gerät passt
  const adapt = (query) => (view ? query.replace(FEATURE, (_, name, v) => ((v === 'none' || v === 'coarse') === (view === 'ipad') ? ALWAYS : NEVER)) : query);

  const original = new WeakMap(); // MediaList einer Regel -> ihr Text in der CSS-Datei
  /** Alle Regeln, die den Aufbau der Seite bestimmen, auf die gewählte Ansicht stellen (oder zurück). */
  function adaptRules() {
    const walk = (list) => {
      for (const r of list) {
        if (!r.media || !r.cssRules) continue;
        if (!original.has(r.media)) original.set(r.media, r.media.mediaText);
        const text = original.get(r.media);
        // nur die Aufteilung PC / Handy und iPad (761 bzw. 760 px), nicht z. B. „@media (hover: none)“ für klebende Hover-Farben
        if (/min-width: ?761px|min-height: ?500px/.test(text) && /hover|pointer/.test(text)) {
          const want = adapt(text);
          if (r.media.mediaText !== want) r.media.mediaText = want;
        }
        walk(r.cssRules);
      }
    };
    for (const s of document.styleSheets) {
      try { walk(s.cssRules); } catch { /* noch nicht geladen */ }
    }
  }
  // Safari lädt eine CSS-Datei neu, wenn sich ihr media ändert (applyStyle), und führt dieses Skript manchmal aus, bevor alle da
  // sind: nach jedem Laden noch einmal
  for (const l of document.querySelectorAll('link[rel="stylesheet"]')) l.addEventListener('load', () => { if (view) adaptRules(); });
  const lists = new Set(); // Funktionen, die ihre Abfrage nach dem Umschalten neu stellen
  /** Wie matchMedia(), aber die gewählte Ansicht zählt mit: für alles, was vom Aufbau der Seite abhängt. */
  function layoutMq(query) {
    const out = new EventTarget();
    let mq = null, was;
    const check = () => {
      if (mq.matches === was) return;
      was = mq.matches;
      out.dispatchEvent(new Event('change'));
    };
    const ask = () => {
      mq?.removeEventListener('change', check);
      mq = matchMedia(adapt(query));
      mq.addEventListener('change', check);
    };
    ask();
    was = mq.matches;
    Object.defineProperty(out, 'matches', { get: () => mq.matches });
    lists.add(() => { ask(); check(); });
    return out;
  }
  function setView(v) {
    view = v;
    adaptRules();
    for (const again of lists) again();
    changed();
    dispatchEvent(new Event('resize')); // Höhen, Breiten und Schubladen neu ausrechnen
  }

  // ---------------------------------------------------------------- Stil: Apple oder Klassisch
  const STYLE = 'fv.design';
  const PHONE = '(max-width: 760px), (max-height: 499px) and (hover: none) and (pointer: coarse)';
  let classic = load(STYLE, ['classic']) === 'classic';
  const applyStyle = () => {
    const want = classic ? PHONE : 'all';
    if ((link.media || 'all') !== want) link.media = want;
  };

  applyStyle();
  if (view) setView(view);

  window.bxDesign = {
    layoutMq,
    /** Welche Seite ist gerade zu sehen: 'pc' oder 'ipad'? */
    get view() { return matchMedia(adapt(IPAD)).matches ? 'ipad' : 'pc'; },
    /** Zur jeweils anderen Ansicht wechseln. Passt sie ohnehin zum Gerät, wird nichts mehr vorgegeben. */
    toggleView() {
      const to = this.view === 'ipad' ? 'pc' : 'ipad';
      const natural = matchMedia(IPAD).matches ? 'ipad' : 'pc';
      save(VIEW, to === natural ? null : to);
      setView(to === natural ? null : to);
    },
    get classic() { return classic; },
    toggle() {
      classic = !classic;
      save(STYLE, classic ? 'classic' : null);
      applyStyle();
      changed();
    },
  };
  // in einem anderen Fenster umgeschaltet
  addEventListener('storage', (e) => {
    if ((e.key === STYLE || e.key === null) && (load(STYLE, ['classic']) === 'classic') !== classic) { classic = !classic; applyStyle(); changed(); }
    if ((e.key === VIEW || e.key === null) && load(VIEW, VIEWS) !== view) setView(load(VIEW, VIEWS));
  });
  // Fenster am PC über die Handy-Breite gezogen: dann wechselt das Aussehen auch
  matchMedia(PHONE).addEventListener('change', () => { if (classic) changed(); });
})();
