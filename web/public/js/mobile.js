// Handy-Ansicht (bis 760px und Finger-Tablets, siehe PHONE_MQ in util.js): Tab-Leiste unten (Watchlist, Chart, Märkte; iPad: oben),
// Stift-Knopf für die Zeichenwerkzeuge und „⋮“-Blatt (Analyse-Hub) mit den Funktionen, die auf dem
// Handy aus der Leiste ausgeblendet sind. Alles steuert die vorhandenen Knöpfe an, damit
// Desktop und Handy dieselbe Logik benutzen.

import { $, store, fmtNum, priceDigits, swipeDown, phoneMq, designLabel, viewLabel, velocityTracker, slideOut, IOS_EASE, haptic, pullToRefresh } from './util.js';
import { logoHtml } from './watchlist.js';
import { t, locale, lang, LANGS, setLang } from './i18n.js';
import { currentUser, logout } from './boot.js';
import { accountAction } from './account.js';
import { passkeySupported } from './passkey.js';
import { initQuoteSheet } from './quotesheet.js';
import { initSymbolHead } from './symhead.js';
import { drawFavs } from './drawfavs.js';

const mq = phoneMq;

// ---------------------------------------------------------------- Tablet (iPad & Co.)
// Breiter als das Handy und mit dem Finger bedient: Aufbau wie am PC, aber mit fingergroßen Knöpfen
// (style.css, html.tablet). Im Hochformat (bis 1100 px Breite) liegt die Watchlist als Schublade über
// dem Chart (html.tablet-drawer). iPads melden sich in Safari als „Macintosh“ – erkennbar an den Touch-Punkten.
const coarseMq = matchMedia('(pointer: coarse)');
const iPad = navigator.maxTouchPoints > 1 && /iPad|Macintosh/.test(navigator.userAgent);
export const isTablet = () => !mq.matches && innerWidth > 760 && (coarseMq.matches || iPad); // z. B. iPad mit Trackpad
export const isDrawer = () => isTablet() && innerHeight > innerWidth && innerWidth <= 1100;
const drawerHooks = [];
function markTablet() {
  const root = document.documentElement;
  const was = root.classList.contains('tablet-drawer');
  root.classList.toggle('tablet', isTablet());
  root.classList.toggle('tablet-drawer', isDrawer());
  root.classList.toggle('no-fs', !root.requestFullscreen);
  if (was !== isDrawer()) drawerHooks.forEach((f) => f(isDrawer()));
}
markTablet();
addEventListener('resize', markTablet);
mq.addEventListener('change', markTablet); // auch beim Umschalten der Ansicht (design.js), vor allen anderen Empfängern
coarseMq.addEventListener('change', markTablet);

// Safari: Seite nicht mit zwei Fingern zoomen (ignoriert maximum-scale seit iOS 10). Das blockiert nur
// Safaris eigene Zoom-Geste – Zoomen im Chart läuft über Touch-Ereignisse und bleibt.
for (const ev of ['gesturestart', 'gesturechange']) document.addEventListener(ev, (e) => e.preventDefault(), { passive: false });

// ---------------------------------------------------------------- Bildschirmhöhe messen
// 100dvh/100vh stimmen je nach Browser nicht mit der wirklich sichtbaren Fläche überein (Safari
// mit Adressleiste unten, Android-Navigationsleiste …). Deshalb die echte Höhe messen und als
// --app-h setzen; neu messen beim Drehen und wenn die Adressleiste ein-/ausfährt.
// Gemessen wird ein unsichtbares fixes Element über die ganze Fläche (inset: 0): Das stimmt im
// Browser wie als Home-Bildschirm-App, während innerHeight in der iOS-App teils zu klein ist.
// (Nicht visualViewport.height: Die Bildschirmtastatur soll die Seite nicht stauchen.)
let fullProbe = null;
function fitViewport() {
  if (!fullProbe) {
    fullProbe = document.createElement('div');
    fullProbe.style.cssText = 'position:fixed;top:0;bottom:0;left:0;width:0;visibility:hidden;pointer-events:none';
    document.documentElement.append(fullProbe);
  }
  let h = Math.max(fullProbe.getBoundingClientRect().height, window.innerHeight);
  // iOS-Fehler als Home-Bildschirm-App: innerHeight/100dvh/inset:0 ziehen die Statusleiste ab
  // (z. B. 797 statt 844), obwohl die Seite darunter liegt und safe-area-inset-top sie nochmal
  // freihält – unten bliebe eine Lücke. Dort zählt die volle Höhe (100lvh). Nicht im Browser:
  // da ist 100lvh die Höhe bei eingeklappter Adressleiste und damit zu groß.
  if (matchMedia('(display-mode: standalone)').matches || navigator.standalone) {
    fullProbe.style.height = '100lvh';
    fullProbe.style.bottom = 'auto';
    h = Math.max(h, fullProbe.getBoundingClientRect().height);
  }
  h = Math.round(h);
  if (h > 0) document.documentElement.style.setProperty('--app-h', h + 'px');
  if (location.hash === '#vp' || sessionStorage.getItem('fvVp')) showViewportInfo();
  else document.getElementById('vpInfo')?.remove();
}
// Messanzeige auch in der Home-Bildschirm-App (dort gibt es keine Adresszeile für #vp):
// 5× schnell auf den Chart-Tab (Handy) oder den Verbindungspunkt ● oben rechts tippen schaltet sie an/aus. Gezählt wird pointerup, nicht click:
// iOS schluckt bei schnellen Tipps Klicks (Doppeltipp-Erkennung).
let vpTaps = [];
addEventListener('pointerup', (e) => {
  if (!e.target.closest?.('[data-tab="chart"], #conn')) return;
  const now = Date.now();
  vpTaps = [...vpTaps.filter((t) => now - t < 3000), now];
  if (vpTaps.length < 5) return;
  vpTaps = [];
  if (sessionStorage.getItem('fvVp')) sessionStorage.removeItem('fvVp');
  else sessionStorage.setItem('fvVp', '1');
  fitViewport();
}, true);
fitViewport();
addEventListener('resize', fitViewport);
addEventListener('orientationchange', () => setTimeout(fitViewport, 250));
addEventListener('pageshow', fitViewport);
visualViewport?.addEventListener('resize', fitViewport);
addEventListener('hashchange', fitViewport);

/** Messwerte einblenden (bxai.one/#vp) – zum Nachsehen, was ein Handy wirklich meldet. */
function showViewportInfo() {
  let box = document.getElementById('vpInfo');
  if (!box) {
    box = document.createElement('pre');
    box.id = 'vpInfo';
    box.style.cssText = 'position:fixed;left:8px;top:50%;z-index:99999;margin:0;padding:8px 10px;font:12px/1.4 monospace;background:rgba(0,0,0,.85);color:#0f0;border:1px solid #0f0;border-radius:6px;pointer-events:none;white-space:pre';
    document.body.append(box);
    const probe = document.createElement('div');
    probe.id = 'vpProbe';
    probe.style.cssText = 'position:fixed;visibility:hidden;pointer-events:none;padding:env(safe-area-inset-top) 0 env(safe-area-inset-bottom);height:100dvh;width:0;top:0';
    document.body.append(probe);
    // weitere Höhen: 100lvh/100svh und ein fixes Element über die ganze Fläche (inset:0)
    for (const [id, css] of [['vpL', 'height:100lvh;top:0'], ['vpS', 'height:100svh;top:0'], ['vpI', 'top:0;bottom:0']]) {
      const d = document.createElement('div');
      d.id = id;
      d.style.cssText = 'position:fixed;visibility:hidden;pointer-events:none;width:0;' + css;
      document.body.append(d);
    }
  }
  const p = getComputedStyle(document.getElementById('vpProbe'));
  const rect = (id) => document.getElementById(id).getBoundingClientRect();
  const ins = rect('vpI');
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  box.textContent = [
    `innerHeight   ${innerHeight}`,
    `visualVP      ${Math.round(visualViewport?.height ?? 0)}`,
    `100dvh        ${parseFloat(p.height)}`,
    `100lvh/svh    ${Math.round(rect('vpL').height)} / ${Math.round(rect('vpS').height)}`,
    `fixed inset0  ${Math.round(ins.top)}…${Math.round(ins.bottom)}`,
    `clientHeight  ${document.documentElement.clientHeight}`,
    `dpr           ${devicePixelRatio}`,
    `screen        ${screen.width}×${screen.height}`,
    `safe top/bot  ${parseFloat(p.paddingTop)} / ${parseFloat(p.paddingBottom)}`,
    `app           ${Math.round(document.getElementById('app')?.getBoundingClientRect().height ?? 0)}`,
    `modus         ${standalone ? 'App (Home-Bildschirm)' : 'Browser'}`,
    `breite        ${innerWidth}`,
    `touch         ${navigator.maxTouchPoints} / ${matchMedia('(pointer: coarse)').matches ? 'Finger' : 'Maus'}`,
    `ansicht       ${mq.matches ? 'Handy' : isDrawer() ? 'Tablet hochkant' : isTablet() ? 'Tablet quer' : 'PC'}`,
  ].join('\n');
}

/**
 * Zwei-Finger-Zoom im Chart: nur vergrößern/verkleinern, nicht verschieben. Die Stelle, die beim Aufsetzen
 * zwischen den Fingern lag, bleibt fest; Bewegen der Finger ändert nur die Spanne:
 * Spanne = Start / (Fingerabstand-Verhältnis)^Tempo.
 * Solange zwei Finger aufliegen, sind Verschieben und Pinch des Chart-Kerns aus (er bekommt die Ereignisse
 * weiter, sein Fingerzustand bleibt also stimmig) – sonst verschiebt er mit, und unsere Korrektur käme erst
 * einen Frame später (Ruckeln). Wieder an erst, wenn alle Finger oben sind: sonst springt der Chart, wenn
 * ein Finger liegen bleibt.
 * Tempo: Chart-Einstellungen → „Zoom-Tempo mit zwei Fingern“ (pinchSpeed, Standard 2×; 1× = wie bisher).
 */
function initPinchZoom(view, drawings) {
  const el = view.el;
  let p = null; // { d0, span0, anchor, x0, speed }
  let locked = false; // Gesten des Chart-Kerns gerade aus
  const info = (e) => {
    const r = el.getBoundingClientRect();
    const [a, b] = e.touches;
    return { d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), x: (a.clientX + b.clientX) / 2 - r.left - view.paneLeft };
  };
  const lock = (on) => {
    if (locked === on) return;
    locked = on;
    view.chart.applyOptions({ handleScroll: !on, handleScale: { pinch: !on } });
  };
  // Capture: vor dem Chart-Kern, damit er den zweiten Finger schon mit ausgeschalteten Gesten sieht
  el.addEventListener('touchstart', (e) => {
    p = null;
    if (e.touches.length !== 2 || drawings.tool !== 'cursor') return;
    const ts = view.chart.timeScale();
    const r = ts.getVisibleLogicalRange();
    const { d, x } = info(e);
    const anchor = ts.coordinateToLogical(x);
    if (!r || anchor == null || d < 10) return;
    lock(true);
    p = { d0: d, span0: r.to - r.from, anchor, x0: x, speed: Number(store.get('pinchSpeed', 2)) || 2 };
  }, { passive: true, capture: true });
  addEventListener('touchmove', (e) => {
    if (!p || e.touches.length !== 2) return;
    const ts = view.chart.timeScale();
    const { d } = info(e);
    const span = Math.min(100000, Math.max(5, p.span0 / Math.pow(d / p.d0, p.speed)));
    let from = p.anchor - (p.x0 / Math.max(1, ts.width())) * span;
    // nicht über die Grenze rechts (mind. 10 Kerzen im Bild, wie beim Verschieben)
    const n = view.bars.length;
    if (n) from = Math.min(from, n - Math.min(10, n));
    ts.setVisibleLogicalRange({ from, to: from + span });
  }, { passive: true });
  const end = (e) => {
    if (e.touches.length < 2) p = null;
    if (e.touches.length === 0) lock(false);
  };
  addEventListener('touchend', end, { passive: true });
  addEventListener('touchcancel', end, { passive: true });
}

// ---------------------------------------------------------------- Eigener Scrollbalken (Watchlist)
// Der Scrollbalken des Browsers lässt sich auf dem iPhone nicht vergrößern. Deshalb in der Handy-Ansicht
// ein eigener, 50 % größerer Balken (breiter und länger), der wie der echte beim Scrollen erscheint und
// danach ausblendet. Er lässt sich auch mit dem Finger ziehen.
function initListScrollbar(list) {
  const host = list.parentElement; // .panel (position: relative)
  const bar = document.createElement('div');
  bar.className = 'm-scrollthumb';
  host.append(bar);
  let hideTimer = 0, drag = null;
  const geo = () => {
    const track = list.clientHeight - 12; // oben/unten 6 px Luft
    const ratio = list.clientHeight / list.scrollHeight;
    // 1,5 × die normale Länge – aber höchstens so lang, dass die Hälfte des freien Wegs bleibt (sonst
    // füllt er bei kurzen Listen alles aus und bewegt sich nicht mehr)
    const nat = track * ratio;
    const len = Math.max(Math.min(54, track / 2), Math.min(nat * 1.5, nat + (track - nat) / 2));
    return { track, len, max: list.scrollHeight - list.clientHeight };
  };
  const place = () => {
    if (!mq.matches) return;
    const { track, len, max } = geo();
    if (max <= 1) return bar.classList.remove('show');
    const top = list.offsetTop + 6 + (track - len) * (list.scrollTop / max);
    bar.style.height = len + 'px';
    bar.style.transform = `translateY(${top}px)`;
  };
  const show = () => {
    if (!mq.matches) return;
    place();
    if (list.scrollHeight - list.clientHeight <= 1) return;
    bar.classList.add('show');
    clearTimeout(hideTimer);
    if (!drag) hideTimer = setTimeout(() => bar.classList.remove('show'), 900);
  };
  list.addEventListener('scroll', show, { passive: true });
  // ziehen: Balken folgt dem Finger, die Liste scrollt mit
  bar.addEventListener('pointerdown', (e) => {
    if (!bar.classList.contains('show')) return;
    e.preventDefault();
    bar.setPointerCapture(e.pointerId);
    drag = { y: e.clientY, top: list.scrollTop };
    bar.classList.add('drag');
    clearTimeout(hideTimer);
  });
  bar.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const { track, len, max } = geo();
    list.scrollTop = drag.top + ((e.clientY - drag.y) / Math.max(1, track - len)) * max;
  });
  const end = () => {
    if (!drag) return;
    drag = null;
    bar.classList.remove('drag');
    show();
  };
  bar.addEventListener('pointerup', end);
  bar.addEventListener('pointercancel', end);
}

export function initMobile(opts = {}) {
  if (opts.tools?.drawings) initPinchZoom(opts.tools.drawings.view, opts.tools.drawings);
  const app = $('app'), hub = $('hub'), trade = $('tradePanel'), tabs = $('mTabs');

  // ---------------------------------------------------------------- Zustand der Bereiche
  const panelOpen = () => !app.classList.contains('no-panel');
  // iPad & Co. (Handy-Ansicht auf breitem Bildschirm): Option „Watchlist neben dem Chart“ (⋮-Menü) –
  // dann steht sie rechts wie am PC (html.wl-side), der Watchlist-Tab blendet sie ein/aus und
  // Symbol antippen lädt direkt den Chart. Andere Tabs/Blätter lassen sie stehen.
  const bigTouch = () => mq.matches && innerWidth > 760;
  const sideOn = () => bigTouch() && store.get('tabWlSide', false);
  const markSide = () => document.documentElement.classList.toggle('wl-side', sideOn());
  // Watchlist direkt umschalten (ohne Speichern), damit die Desktop-Einstellung erhalten bleibt.
  // Neben dem Chart schließt sie nur auf ausdrücklichen Wunsch (force).
  const setPanel = (on, force = false) => {
    if (!on && !force && sideOn()) return;
    app.classList.toggle('no-panel', !on);
    $('panelBtn').classList.toggle('on', on);
  };
  const setSide = (on) => {
    store.set('tabWlSide', on);
    markSide();
    setPanel(on, true);
  };
  // Breite der Watchlist daneben: Griff am linken Rand ziehen (Doppeltipp = Standardbreite). Eigene Breiten
  // fürs iPad (normal / breite Ansicht ⛶); die PC-Breite (panelW, main.js) bleibt unberührt.
  {
    const grip = $('panelResizer');
    const wideKey = () => app.classList.contains('wl-wide');
    const clampSide = (w) => Math.round(Math.max(260, Math.min(w, innerWidth - 420, 760)));
    const applySide = () => {
      for (const [k, p] of [['tabWlSideW', '--side-w'], ['tabWlSideWWide', '--side-w-wide']]) {
        const w = store.get(k, null);
        if (w) app.style.setProperty(p, clampSide(w) + 'px');
        else app.style.removeProperty(p);
      }
    };
    applySide();
    addEventListener('resize', applySide);
    // Capture an der Watchlist: vor dem PC-Ziehgriff (main.js), der sonst die PC-Breite ändern würde
    $('panel').addEventListener('pointerdown', (e) => {
      if (!sideOn() || e.target !== grip) return;
      e.stopPropagation();
      e.preventDefault();
      grip.setPointerCapture(e.pointerId);
      grip.classList.add('dragging');
      const wide = wideKey();
      const prop = wide ? '--side-w-wide' : '--side-w';
      const right = $('panel').getBoundingClientRect().right;
      let w = null;
      const move = (ev) => {
        w = clampSide(right - ev.clientX);
        app.style.setProperty(prop, w + 'px');
      };
      const up = () => {
        grip.removeEventListener('pointermove', move);
        grip.classList.remove('dragging');
        if (w) store.set(wide ? 'tabWlSideWWide' : 'tabWlSideW', w);
      };
      grip.addEventListener('pointermove', move);
      grip.addEventListener('pointerup', up, { once: true });
      grip.addEventListener('pointercancel', up, { once: true });
    }, true);
    $('panel').addEventListener('dblclick', (e) => {
      if (!sideOn() || e.target !== grip) return;
      e.stopPropagation();
      store.set(wideKey() ? 'tabWlSideWWide' : 'tabWlSideW', null);
      applySide();
    }, true);
  }
  const setHub = (on) => { if (hub.hidden === on) $('marketsBtn').click(); };
  const setTrade = (on) => { if (trade.hidden === on) $('tradeBtn').click(); };

  // Auf dem Handy startet immer der Chart (iPad mit Watchlist daneben: Chart und Watchlist)
  markSide();
  if (mq.matches) setPanel(sideOn(), true);
  initListScrollbar($('watchlist'));
  mq.addEventListener('change', () => {
    markSide();
    // zur PC-Ansicht: Watchlist wieder so, wie sie dort zuletzt war
    setPanel(mq.matches ? sideOn() : !isDrawer() && store.get('panel', true), true);
  });
  let wasSide = sideOn();
  addEventListener('resize', () => { // z. B. Split View: schmal = normale Handy-Ansicht
    markSide();
    if (sideOn() !== wasSide) setPanel((wasSide = sideOn()), true);
  });

  // Tablet im Hochformat: Watchlist als Schublade – startet zu, schließt nach der Symbolwahl und beim
  // Tippen daneben. Zurück im Querformat gilt wieder die gespeicherte Einstellung (Watchlist-Knopf).
  const scrim = document.createElement('div');
  scrim.className = 'tab-scrim';
  scrim.addEventListener('click', () => setPanel(false));
  app.append(scrim);
  if (isDrawer()) setPanel(false);
  drawerHooks.push((drawer) => { if (!mq.matches) setPanel(!drawer && store.get('panel', true)); });
  $('watchlist').addEventListener('click', (e) => {
    if (isDrawer() && e.target.closest('li[data-symbol]') && !e.target.closest('button, input')) setTimeout(() => setPanel(false), 150);
  });

  // ---------------------------------------------------------------- Blätter mit Griff
  // Watchlist und Märkte öffnen als halbes Blatt. Griff ziehen: hoch = Vollbild, runter = kleiner
  // bzw. schließen; antippen wechselt zwischen halb und Vollbild.
  function grip(sheetEl, close) {
    const g = document.createElement('div');
    g.className = 'm-grip';
    g.title = t('Ziehen: Größe ändern');
    sheetEl.prepend(g);
    swipeDown(sheetEl, close); // von überall nach unten wegwischen
    // Ziehen: runter per transform (GPU, kein neues Layout), hoch über die Höhe; beides einmal pro Bild.
    // Beim Loslassen zählt auch die Wucht: schnell runter = schließen, schnell hoch = Vollbild.
    let startY = 0, startH = 0, moved = false, dy = 0, raf = 0;
    const vel = velocityTracker();
    const paint = () => {
      raf = 0;
      if (dy >= 0) {
        sheetEl.style.height = '';
        sheetEl.style.transform = `translateY(${dy}px)`;
      } else {
        // über die Höchstgröße hinaus nur gedämpft (Gummiband)
        const appH = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--app-h')) || innerHeight;
        const want = startH - dy, max = appH - (sheetEl.matches('.m-dsheet, .m-hsheet') ? 0 : tabs.offsetHeight);
        sheetEl.style.transform = '';
        sheetEl.style.height = (want > max ? max + (want - max) * 0.25 : want) + 'px';
      }
    };
    g.addEventListener('pointerdown', (e) => {
      g.setPointerCapture(e.pointerId);
      startY = e.clientY;
      startH = sheetEl.getBoundingClientRect().height;
      moved = false;
      dy = 0;
      vel.reset();
      vel.add(e.clientY);
      sheetEl.classList.add('m-drag', 'm-dragging');
    });
    g.addEventListener('pointermove', (e) => {
      if (!g.hasPointerCapture(e.pointerId)) return;
      dy = e.clientY - startY;
      vel.add(e.clientY);
      if (Math.abs(dy) > 6) moved = true;
      if (moved) raf ||= requestAnimationFrame(paint);
    });
    const end = (e) => {
      if (!g.hasPointerCapture(e.pointerId)) return;
      g.releasePointerCapture(e.pointerId);
      cancelAnimationFrame(raf);
      raf = 0;
      const v = vel.get(); // px/ms, positiv = nach unten
      const h = startH - dy;
      const full = sheetEl.classList.contains('m-full');
      const appH = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--app-h')) || innerHeight;
      // Zeichen-/⋮-Blatt reichen bis ganz unten, die anderen nur bis zur Tab-Leiste
      const max = sheetEl.matches('.m-dsheet, .m-hsheet') ? appH : appH - tabs.offsetHeight;
      sheetEl.classList.remove('m-drag');
      if (!moved) {
        sheetEl.classList.remove('m-dragging');
        sheetEl.style.transform = '';
        sheetEl.style.height = '';
        return sheetEl.classList.toggle('m-full');
      }
      // schließen: schnell nach unten geschnippt oder weit genug gezogen
      if ((v > 0.5 && dy > 20) || (h < max * (full ? 0.3 : 0.38) && v > -0.2)) {
        sheetEl.style.height = '';
        return slideOut(sheetEl, close);
      }
      // von der aktuellen Lage aus weich in die neue Größe gleiten (Höhe und Verschiebung zugleich)
      const toFull = v < -0.5 || (h > max * 0.72 && v < 0.5);
      if (toFull !== full) haptic(); // spürbares Einrasten in der neuen Größe
      sheetEl.style.transition = `height .38s ${IOS_EASE}, transform .38s ${IOS_EASE}`;
      sheetEl.style.transform = '';
      sheetEl.style.height = '';
      sheetEl.classList.toggle('m-full', toFull);
      setTimeout(() => {
        sheetEl.style.transition = '';
        sheetEl.classList.remove('m-dragging');
      }, 400);
    };
    g.addEventListener('pointerup', end);
    g.addEventListener('pointercancel', end);
  }
  // Watchlist und Märkte sind ganze Seiten (Tabs) – ohne Ziehgriff

  // ---------------------------------------------------------------- Tab-Leiste
  function sync() {
    // geschlossene Blätter öffnen beim nächsten Mal wieder halb
    if (!panelOpen()) $('panel').classList.remove('m-full');
    if (hub.hidden) hub.classList.remove('m-full');
    const active = !hub.hidden ? 'markets' : panelOpen() && !sideOn() ? 'watchlist' : 'chart';
    for (const b of tabs.querySelectorAll('[data-tab]')) {
      const id = b.dataset.tab;
      if (id === 'trade') continue; // Order-Maske (trading.js) setzt das selbst
      b.classList.toggle('active', id === active);
      if (id === 'watchlist') b.classList.toggle('on', sideOn() && panelOpen()); // Watchlist daneben sichtbar
    }
  }
  const obs = new MutationObserver(sync);
  obs.observe(app, { attributes: true, attributeFilter: ['class'] });
  obs.observe(hub, { attributes: true, attributeFilter: ['hidden'] });
  obs.observe(trade, { attributes: true, attributeFilter: ['hidden'] });
  sync();

  tabs.addEventListener('click', (e) => {
    const b = e.target.closest('[data-tab]');
    if (!b) return;
    // wie in iOS: den schon offenen Tab nochmal antippen = Liste weich nach ganz oben
    if (b.classList.contains('active') && (b.dataset.tab === 'watchlist' || b.dataset.tab === 'markets')) {
      const page = b.dataset.tab === 'watchlist' ? $('panel') : hub;
      const up = [...page.querySelectorAll('*')].filter((n) => n.scrollTop > 0);
      if (up.length) {
        for (const n of up) n.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
    }
    switch (b.dataset.tab) {
      case 'watchlist': setHub(false); setPanel(sideOn() ? !panelOpen() : true, true); break;
      case 'chart': setHub(false); setPanel(false); break;
      case 'markets': setPanel(false); setHub(true); break;
    }
  });

  // ---------------------------------------------------------------- Vom linken Rand wischen = zurück
  // Wie in iOS-Apps: oberstes offenes Blatt (bzw. Watchlist/Märkte) folgt dem Finger nach rechts; weit genug oder
  // schnell = schließen, sonst zurückfedern. Nur als Home-Bildschirm-App – im Safari-Tab gehört die Geste dem Browser.
  const standalone = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
  if (standalone) {
    const EDGE = 22;
    const vel = velocityTracker();
    let eg = null, eraf = 0;
    const topTarget = () => {
      const sheets = [...document.querySelectorAll('.m-qsheet:not([hidden]), .m-dsheet:not([hidden]), .m-hsheet:not([hidden])')]
        .filter((el) => el.offsetParent !== null || getComputedStyle(el).position === 'fixed')
        .sort((x, y) => (Number(getComputedStyle(y).zIndex) || 0) - (Number(getComputedStyle(x).zIndex) || 0));
      if (sheets[0]) {
        const el = sheets[0];
        const x = el.querySelector('[data-q="close"], [data-m="close"], [data-close], .m-dx, .m-qx');
        return x ? { el, close: () => x.click() } : null;
      }
      if (!hub.hidden) return { el: hub, close: () => setHub(false) };
      if (panelOpen() && !sideOn()) return { el: $('panel'), close: () => setPanel(false) };
      return null;
    };
    const epaint = () => {
      eraf = 0;
      if (eg?.on) eg.el.style.transform = `translateX(${eg.dx}px)`;
    };
    document.addEventListener('touchstart', (e) => {
      eg = null;
      const p = e.touches[0];
      if (e.touches.length !== 1 || p.clientX > EDGE || !mq.matches) return;
      const tg = topTarget();
      if (tg) eg = { ...tg, x: p.clientX, y: p.clientY, dx: 0, on: false };
    }, { passive: true, capture: true });
    document.addEventListener('touchmove', (e) => {
      if (!eg) return;
      const p = e.touches[0];
      const dx = p.clientX - eg.x, dy = p.clientY - eg.y;
      if (!eg.on) {
        if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
        if (dx <= 0 || Math.abs(dy) > Math.abs(dx)) { eg = null; return; }
        eg.on = true;
        eg.x = p.clientX;
        eg.el.style.transition = 'none';
        eg.el.classList.add('m-edge');
        vel.reset();
      }
      eg.dx = Math.max(0, p.clientX - eg.x);
      vel.add(p.clientX);
      eraf ||= requestAnimationFrame(epaint);
    }, { passive: true, capture: true });
    const eend = () => {
      if (!eg?.on) { eg = null; return; }
      const { el, close, dx } = eg;
      eg = null;
      cancelAnimationFrame(eraf);
      eraf = 0;
      const v = vel.get();
      const w = el.offsetWidth || innerWidth;
      const done = (cb) => setTimeout(() => {
        cb?.();
        el.style.transition = 'none';
        el.style.transform = '';
        el.classList.remove('m-edge');
        requestAnimationFrame(() => { el.style.transition = ''; });
      }, 280);
      if (v > 0.4 || (dx > w * 0.35 && v > -0.2)) {
        haptic();
        el.style.transition = `transform 280ms ${IOS_EASE}`;
        el.style.transform = `translateX(${w}px)`;
        done(close);
      } else {
        el.style.transition = `transform 320ms ${IOS_EASE}`;
        el.style.transform = '';
        done();
      }
    };
    document.addEventListener('touchend', eend, { capture: true });
    document.addEventListener('touchcancel', eend, { capture: true });
  }

  // Symbol antippen öffnet auf dem Handy das Kursblatt (siehe unten); von dort geht es zum Chart.
  // Löschen, Wischen und das ⋯-Menü bleiben in der Watchlist.

  // ---------------------------------------------------------------- Stift: Zeichnungen als halbes Blatt
  // Kopf „Zeichnungen“ mit ✕, Kategorien (Favoriten – immer zuerst und beim Öffnen gewählt –, Werkzeuge
  // mit den Schaltern Magnet/Halten/Ausblenden/Löschen, Zeiger, Linien …) und Werkzeug-Karten mit Stern. Stern = Favorit; die Favoriten
  // gibt es als eigene Kategorie und – per Schalter unten – als schwebende Leiste auf dem Chart.
  const esc = (x) => String(x).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const T = opts.tools;
  const dsheet = document.createElement('section');
  dsheet.className = 'm-dsheet';
  dsheet.hidden = true;
  dsheet.innerHTML = `
    <div class="m-dtop">
      <div class="m-dhead"><span>${esc(t('Zeichnungen'))}</span><button type="button" class="m-dx" data-close title="${esc(t('Schließen'))}">✕</button></div>
      <div class="m-dchips"></div>
    </div>
    <div class="m-dbody"></div>
    <label class="m-dfoot"><span>${esc(t('Favoriten auf dem Chart anzeigen'))}</span><input type="checkbox" class="m-switch"></label>`;
  document.body.append(dsheet);
  const dbody = dsheet.querySelector('.m-dbody'), dchips = dsheet.querySelector('.m-dchips');
  const dfav = dsheet.querySelector('.m-dfoot input');

  // Favoriten (gespeichert, drawfavs.js) und schwebende Favoriten-Leiste auf dem Chart (auch am PC: Stern unten in der Werkzeugleiste)
  const isFav = (id) => drawFavs.has(id);
  const favBar = document.createElement('div');
  favBar.className = 'm-favbar';
  favBar.hidden = true;
  document.querySelector('.chart-area').append(favBar);

  // Abschnitte aus den Werkzeuggruppen: Überschriften in einer Gruppe (#Gann, #Volumen …) beginnen einen neuen Abschnitt.
  // CHIPS: Kategorien oben im Blatt und welche Abschnitte dazugehören.
  const CHIPS = [
    ['Linien', 'Linien', 'Kanäle', 'Pitchforks'],
    ['Gann und Fibonacci', 'Fibonacci', 'Gann'],
    ['Muster', 'Muster', 'Elliott', 'Zyklen'],
    ['Prognosen', 'Prognose', 'Volumen', 'Messen'],
    ['Formen', 'Pinsel', 'Pfeile', 'Formen'],
    ['Notizen', 'Text und Notizen', 'Bilder und Beiträge'],
    ['Emojis', 'Emojis und Symbole'],
    ['Options', 'Options'],
    ['Zeiger', 'Zeiger'],
  ];
  const sections = [];
  T?.groups.forEach((g) => {
    let cur = null;
    for (const x of g) {
      if (x.startsWith('#') || !cur) sections.push((cur = { title: x.startsWith('#') ? x.slice(1) : 'Zeiger', tools: [] })); // nur die Zeiger haben keine Überschrift
      if (!x.startsWith('#') && T.meta(x)) cur.tools.push(x);
    }
  });
  for (const s of sections) s.chip = CHIPS.find(([, ...titles]) => titles.includes(s.title))[0];
  const label = (id) => T.meta(id).label.replace(/\s*\(.*\)\s*$/, '');
  let chip = 'fav';
  let magnetMenu = false; // Unterauswahl Magnet-Stärke (über ⋮ an der Magnet-Kachel)

  const STAR = (on) => `<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z" fill="${on ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>`;
  const ICO = {
    magnet: '<svg viewBox="0 0 28 28" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M7 5v9a7 7 0 0014 0V5h-5v9a2 2 0 01-4 0V5z"/><path d="M7 9h5M16 9h5"/></svg>',
    magnetStrong: '<svg viewBox="0 0 28 28" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M7 5v9a7 7 0 0014 0V5h-5v9a2 2 0 01-4 0V5z"/><path d="M7 5h5v4H7zM16 5h5v4h-5z" fill="currentColor"/><path d="M9.5 1.5v1.5M14 1v2M18.5 1.5v1.5" stroke-linecap="round"/></svg>',
    stay: '<svg viewBox="0 0 28 28" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round"><path d="M4 20l1-4 9-9 3 3-9 9z"/><path d="M12 9l3 3"/><path d="M24 16a5 5 0 11-1.5-3.6"/><path d="M23 9.5v3h-3"/></svg>',
    hide: '<svg viewBox="0 0 28 28" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M3 14s4-7 11-7 11 7 11 7-4 7-11 7S3 14 3 14z"/><path d="M5 5l18 18"/></svg>',
    clear: '<svg viewBox="0 0 28 28" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M6 8h16M11 8V5h6v3M8 8l1 15h10l1-15"/></svg>',
    ruler: '<svg viewBox="0 0 28 28" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"><path d="M4 18L18 4l6 6L10 24z"/><path d="M8 14l2 2M11 11l3 3M14 8l2 2M17 5l1.5 1.5"/></svg>',
    eraser: '<svg viewBox="0 0 28 28" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"><path d="M5 18l9.5-9.5a2 2 0 012.8 0l3.2 3.2a2 2 0 010 2.8L14 21H8z"/><path d="M10.5 12.5l5 5M8 21h15"/></svg>',
    lock: '<svg viewBox="0 0 28 28" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="7" y="12" width="14" height="11" rx="2"/><path d="M10 12V9a4 4 0 018 0v3"/><circle cx="14" cy="17.5" r="1.3" fill="currentColor"/></svg>',
    unlock: '<svg viewBox="0 0 28 28" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="7" y="12" width="14" height="11" rx="2"/><path d="M10 12V9a4 4 0 017.6-1.7"/></svg>',
    show: '<svg viewBox="0 0 28 28" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M3 14s4-7 11-7 11 7 11 7-4 7-11 7S3 14 3 14z"/><circle cx="14" cy="14" r="3.2"/></svg>',
    zin: '<svg viewBox="0 0 28 28" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><circle cx="12.5" cy="12.5" r="7.5"/><path d="M18 18l6 6M9.5 12.5h6M12.5 9.5v6"/></svg>',
    zout: '<svg viewBox="0 0 28 28" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><circle cx="12.5" cy="12.5" r="7.5"/><path d="M18 18l6 6M9.5 12.5h6"/></svg>',
    dots: '<svg viewBox="0 0 24 24" width="20" height="20"><circle cx="12" cy="5.5" r="1.8" fill="currentColor"/><circle cx="12" cy="12" r="1.8" fill="currentColor"/><circle cx="12" cy="18.5" r="1.8" fill="currentColor"/></svg>',
    check: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
    back: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 6l-6 6 6 6"/></svg>',
  };

  // Chart zoomen (Vergrößern/Verkleinern-Kacheln): Zeitbereich um den rechten Rand stauchen/strecken
  const zoomChart = (f) => {
    const ts = T.drawings.view.chart.timeScale();
    const r = ts.getVisibleLogicalRange();
    if (!r) return;
    const span = (r.to - r.from) * f;
    if (span < 5 || span > 100000) return;
    ts.setVisibleLogicalRange({ from: r.to - span, to: r.to });
  };

  // Werkzeuge-Tab: Kacheln für Lineal, Radierer, Weiterzeichnen, Ausblenden, Sperren, Magnet, Löschen, Zoom
  function renderToolsTab() {
    const d = T.drawings, cur = curTool();
    if (magnetMenu) {
      const opt = (id, name, on) => `<button type="button" class="m-dopt" data-mag="${id}"><span>${esc(t(name))}</span>${on ? ICO.check : ''}</button>`;
      return `<button type="button" class="m-dopt m-dback" data-mag="back">${ICO.back}<span>${esc(t('Magnet'))}</span></button>`
        + opt('off', 'Aus', !d.magnet)
        + opt('weak', 'Schwacher Magnet', d.magnet && d.magnetMode === 'weak')
        + opt('strong', 'Starker Magnet', d.magnet && d.magnetMode !== 'weak')
        + `<p class="m-dnote">${esc(t('Schwach: rastet nur in der Nähe von Eröffnung, Hoch, Tief oder Schluss ein. Stark: immer.'))}</p>`;
    }
    const tile = (act, ico, name, { on = false, more = null, dim = false } = {}) =>
      `<div class="m-dtile${on ? ' on' : ''}${more ? ' has-more' : ''}${dim ? ' dim' : ''}">`
      + `<button type="button" class="m-dtmain" data-act="${act}">${ico}<span>${esc(t(name))}</span></button>`
      + (more ? `<button type="button" class="m-dtmore" data-more="${more}" title="${esc(t('Optionen'))}">${ICO.dots}</button>` : '')
      + '</div>';
    return '<div class="m-dtiles">'
      + tile('ruler', ICO.ruler, 'Lineal', { on: d.tool === 'measure' })
      + tile('eraser', ICO.eraser, 'Radierer', { on: d.tool === 'cursor' && cur === 'eraser' })
      + tile('stay', ICO.stay, 'Weiterzeichnen', { on: !!d.stayInTool })
      + tile('hide', d.hidden ? ICO.show : ICO.hide, d.hidden ? 'Zeichnungen einblenden' : 'Zeichnungen ausblenden', { on: d.hidden })
      + tile('lock', d.allLocked ? ICO.unlock : ICO.lock, d.allLocked ? 'Alle Zeichnungen entsperren' : 'Alle Zeichnungen sperren', { on: d.allLocked, dim: !d.items.length })
      + tile('magweak', ICO.magnet, 'Schwacher Magnet', { on: d.magnet && d.magnetMode === 'weak' })
      + tile('magstrong', ICO.magnetStrong, 'Starker Magnet', { on: d.magnet && d.magnetMode !== 'weak' })
      + tile('clear', ICO.clear, 'Alle Zeichnungen entfernen', { dim: !d.items.length })
      + tile('zin', ICO.zin, 'Vergrößern')
      + tile('zout', ICO.zout, 'Verkleinern')
      + '</div>';
  }
  const curTool = () => (T.drawings.tool === 'cursor' ? T.cursor() : T.drawings.tool);
  const card = (id, cur) => `<div class="m-dcard${id === cur ? ' active' : ''}" data-tool="${id}" role="button" tabindex="0">`
    + `<button type="button" class="m-dstar${isFav(id) ? ' on' : ''}" data-star="${id}" title="${esc(t('Favorit'))}">${STAR(isFav(id))}</button>`
    + `${T.meta(id).icon}<span>${esc(label(id))}</span></div>`;

  function renderDraw() {
    if (!T) return;
    const cur = curTool();
    dchips.innerHTML = [['fav', 'Favoriten'], ['tools', 'Werkzeuge'], ...CHIPS.map(([name]) => [name, name])]
      .map(([id, name]) => `<button type="button" data-chip="${esc(id)}" class="${id === chip ? 'active' : ''}">${esc(t(name))}</button>`).join('');
    dsheet.classList.toggle('m-dtools', chip === 'tools');
    if (chip === 'tools') {
      dbody.innerHTML = renderToolsTab();
      return;
    }
    let list;
    if (chip === 'fav') list = sections.map((s) => ({ ...s, tools: s.tools.filter(isFav) }));
    else list = sections.filter((s) => s.chip === chip);
    list = list.filter((s) => s.tools.length);
    dbody.innerHTML = list.length
      ? list.map((s) => `<div class="m-dsec">${esc(t(s.title))}</div><div class="m-dgrid">${s.tools.map((id) => card(id, cur)).join('')}</div>`).join('')
      : `<p class="m-dempty">${esc(t('Noch keine Favoriten. Tippe bei einem Werkzeug auf den Stern ☆, dann erscheint es hier.'))}</p>`;
  }
  function renderFavBar() {
    if (!T) return;
    const cur = curTool(), favs = drawFavs.list.filter((id) => T.meta(id));
    dfav.checked = drawFavs.bar;
    favBar.innerHTML = `<span class="fb-grip" title="${esc(t('Leiste verschieben'))}"></span>`
      + favs.map((id) => `<button type="button" data-tool="${id}" class="${id === cur ? 'active' : ''}" title="${esc(label(id))}">${mq.matches ? T.meta(id).icon : T.icon(id)}</button>`).join('');
    favBar.hidden = !drawFavs.bar || !favs.length;
    placeFavBar();
  }
  // PC: Leiste am Griff verschieben, die Stelle wird gemerkt (Handy und iPad: feste Stelle unten, siehe style.css)
  function placeFavBar() {
    favBar.style.left = favBar.style.top = '';
    if (mq.matches || favBar.hidden) return;
    const host = favBar.parentElement;
    // ohne gemerkte Stelle: oben in der Mitte, unter den Kurszahlen und der Leiste einer ausgewählten Zeichnung
    const pos = store.get('favBarPos', null) ?? { x: (host.clientWidth - favBar.offsetWidth) / 2, y: 54 };
    favBar.style.left = Math.max(4, Math.min(pos.x, host.clientWidth - favBar.offsetWidth - 4)) + 'px';
    favBar.style.top = Math.max(4, Math.min(pos.y, host.clientHeight - favBar.offsetHeight - 4)) + 'px';
  }
  favBar.addEventListener('pointerdown', (e) => {
    if (!e.target.closest('.fb-grip')) return;
    e.preventDefault();
    const box = favBar.getBoundingClientRect(), host = favBar.parentElement.getBoundingClientRect();
    const dx = e.clientX - box.left + host.left, dy = e.clientY - box.top + host.top;
    favBar.setPointerCapture(e.pointerId);
    const move = (ev) => {
      store.set('favBarPos', { x: ev.clientX - dx, y: ev.clientY - dy });
      placeFavBar();
    };
    const up = () => {
      favBar.removeEventListener('pointermove', move);
      favBar.removeEventListener('pointerup', up);
      favBar.removeEventListener('pointercancel', up);
    };
    favBar.addEventListener('pointermove', move);
    favBar.addEventListener('pointerup', up);
    favBar.addEventListener('pointercancel', up);
  });
  new ResizeObserver(placeFavBar).observe(favBar.parentElement);
  const setDraw = (on) => {
    dsheet.hidden = !on;
    if (!on) { dsheet.classList.remove('m-full'); magnetMenu = false; }
    $('mDrawBtn').classList.toggle('on', on);
    if (on) {
      chip = 'fav'; // beim Öffnen immer die Favoriten
      renderDraw();
      dbody.scrollTop = 0;
      dchips.scrollLeft = 0;
    }
  };
  grip(dsheet, () => setDraw(false));

  dsheet.addEventListener('click', (e) => {
    if (!T) return;
    const el = e.target.closest('[data-close],[data-star],[data-tool],[data-act],[data-chip],[data-more],[data-mag]');
    if (!el) return;
    if (el.dataset.close !== undefined) return setDraw(false);
    if (el.dataset.more === 'magnet') {
      magnetMenu = true;
      return renderDraw();
    }
    if (el.dataset.mag) {
      const d = T.drawings;
      if (el.dataset.mag === 'off') d.setMagnet(false);
      else if (el.dataset.mag !== 'back') d.setMagnetMode(el.dataset.mag);
      magnetMenu = false;
      return renderDraw();
    }
    if (el.dataset.star) {
      drawFavs.toggle(el.dataset.star);
      renderDraw();
    } else if (el.dataset.tool) {
      T.pick(el.dataset.tool);
      setDraw(false);
    } else if (el.dataset.chip) {
      chip = el.dataset.chip;
      magnetMenu = false;
      renderDraw();
      dbody.scrollTop = 0;
      dchips.querySelector('.active')?.scrollIntoView({ inline: 'nearest', block: 'nearest' });
    } else {
      const d = T.drawings, a = el.dataset.act;
      // Lineal und Radierer sind Werkzeuge: wählen und Blatt schließen, damit der Chart frei ist
      if (a === 'ruler' || a === 'eraser') {
        T.pick(a === 'ruler' ? 'measure' : (curTool() === 'eraser' && d.tool === 'cursor' ? 'cross' : 'eraser'));
        return setDraw(false);
      }
      if (a === 'magnet') d.setMagnet(!d.magnet);
      else if (a === 'magweak' || a === 'magstrong') {
        // schwach / stark wählen; die eingeschaltete Kachel nochmal tippen = Magnet aus
        const mode = a === 'magweak' ? 'weak' : 'strong';
        haptic();
        if (d.magnet && d.magnetMode === mode) d.setMagnet(false);
        else d.setMagnetMode(mode);
      }
      else if (a === 'stay') T.toggleStay();
      else if (a === 'hide') d.setHidden(!d.hidden);
      else if (a === 'lock') d.setAllLocked(!d.allLocked);
      else if (a === 'clear') T.clearAll();
      else if (a === 'zin') zoomChart(0.7);
      else if (a === 'zout') zoomChart(1 / 0.7);
      renderDraw();
    }
  });
  dfav.addEventListener('change', () => { drawFavs.bar = dfav.checked; });
  drawFavs.on('change', renderFavBar);
  mq.addEventListener('change', renderFavBar);
  favBar.addEventListener('click', (e) => {
    const b = e.target.closest('[data-tool]');
    if (b) T.pick(b.dataset.tool);
  });
  T?.drawings.on('tool', () => { renderFavBar(); if (!dsheet.hidden) renderDraw(); });
  renderFavBar();
  $('mDrawBtn').addEventListener('click', () => setDraw(dsheet.hidden));
  // Tippen außerhalb (Chart, Tabs …) schließt das Blatt
  document.addEventListener('pointerdown', (e) => {
    if (!dsheet.hidden && !dsheet.contains(e.target) && !e.target.closest?.('#mDrawBtn, [data-for="mDrawBtn"]')) setDraw(false);
  }, true);

  // ---------------------------------------------------------------- Watchlist-Seite (Handy)
  // Kopf mit ⋯ (Menü) und Lupe (Symbol hinzufügen), darunter die Listen als Chips, große Zeilen
  // (Logo, Kürzel, Name, Kurs, Änderung) und unten eine Mini-Leiste mit dem aktuellen Chart-Symbol.
  const wl = opts.watchlist;
  // Kopf oben im Chart (Logo, Name, Handelsphase, Kurs) mit Blatt „Handelszeiten und Daten“
  if (wl && opts.tools?.drawings) initSymbolHead({ wl, view: opts.tools.drawings.view, grip, mq, session: opts.session });

  // ---------------------------------------------------------------- Drehräder (Handy, iPad)
  // Auf einem Knopf unten hoch/runter wischen: In der Bildschirmmitte erscheint ein Drehrad, loslassen
  // übernimmt den Eintrag in der Mitte. Antippen ohne Wischen wirkt wie bisher.
  //   btn      Knopf (oder dessen Rahmen, wenn der Knopf neu gebaut wird)
  //   items()  Einträge der Reihe nach, current() der aktuelle, row(x) HTML einer Zeile, pick(x) übernehmen
  //   cls      zusätzliche Klasse fürs Rad, onStart() beim Beginn des Wischens
  const initWheel = ({ btn, items, current, row, pick, cls = '', onStart }) => {
    const ROW = 39; // Zeilenhöhe im Rad (px)
    const STEP = 30; // Fingerweg je Eintrag (px)
    const wheel = document.createElement('div');
    wheel.className = `m-wheel ${cls}`.trim();
    wheel.hidden = true;
    wheel.innerHTML = '<div class="m-wheel-band"></div><div class="m-wheel-list"></div>';
    document.body.append(wheel);
    const listEl = wheel.querySelector('.m-wheel-list');
    let g = null; // laufende Geste { y, start, list, pos, idx, active }
    let swallowClick = false;
    const wrap = (i, n) => ((i % n) + n) % n;
    // Zeilen nicht bei jeder Bewegung neu bauen (Logos würden neu geladen -> Flackern): je virtueller
    // Position i eine Zeile anlegen, solange sie im Bild ist wiederverwenden und nur verschieben.
    const rows = new Map(); // i -> Element
    const renderWheel = () => {
      const { list, pos } = g;
      const c = Math.round(pos);
      // Endlosschleife: Zeile i zeigt list[i mod n] – nach dem letzten kommt wieder das erste
      for (const [i, el] of rows) if (i < c - 4 || i > c + 4) { el.remove(); rows.delete(i); }
      for (let i = c - 4; i <= c + 4; i++) {
        let el = rows.get(i);
        if (!el) {
          el = document.createElement('div');
          el.className = 'm-wheel-row';
          el.innerHTML = row(list[wrap(i, list.length)]);
          listEl.append(el);
          rows.set(i, el);
        }
        const d = i - pos; // Abstand zur Mitte in Zeilen (gebrochen = weich)
        const rot = Math.max(-80, Math.min(80, -d * 20));
        el.style.transform = `translateY(${d * ROW}px) rotateX(${rot}deg)`;
        el.style.opacity = Math.max(0, 1 - Math.abs(d) * 0.28);
        el.classList.toggle('on', i === c);
      }
    };
    const clearWheel = () => {
      rows.clear();
      listEl.replaceChildren();
    };
    btn.addEventListener('pointerdown', (e) => {
      if (!mq.matches) return;
      const list = items();
      if (list.length < 2) return;
      const cur = Math.max(0, list.indexOf(current()));
      g = { y: e.clientY, start: cur, list, pos: cur, idx: cur, active: false, id: e.pointerId };
    });
    btn.addEventListener('pointermove', (e) => {
      if (!g || e.pointerId !== g.id) return;
      const dy = e.clientY - g.y;
      if (!g.active) {
        if (Math.abs(dy) < 10) return;
        g.active = true;
        onStart?.();
        btn.setPointerCapture(e.pointerId);
        clearWheel(); // neue Geste: Zeilen der letzten (andere Liste/Startpunkt) verwerfen
        wheel.hidden = false;
        wheel.classList.remove('out');
      }
      // hoch wischen = weiter in der Liste (wie ein Rad, das man nach oben dreht)
      g.pos = g.start - dy / STEP; // ohne Grenzen: das Rad dreht endlos
      const idx = wrap(Math.round(g.pos), g.list.length);
      if (idx !== g.idx) {
        g.idx = idx;
        navigator.vibrate?.(4);
      }
      renderWheel();
    });
    const end = (e) => {
      if (!g || e.pointerId !== g.id) return;
      const was = g;
      g = null;
      if (!was.active) return; // nur getippt: der Klick wirkt wie bisher
      swallowClick = true;
      setTimeout(() => (swallowClick = false), 400);
      const x = was.list[was.idx];
      wheel.classList.add('out');
      setTimeout(() => { if (!g) wheel.hidden = true; }, 220);
      if (e.type === 'pointerup' && x && x !== current()) pick(x);
    };
    btn.addEventListener('pointerup', end);
    btn.addEventListener('pointercancel', end);
    // auf document (Capture): läuft sicher vor dem Klick-Handler am Knopf selbst
    document.addEventListener('click', (e) => {
      if (swallowClick && btn.contains(e.target)) {
        swallowClick = false;
        e.stopImmediatePropagation();
        e.preventDefault();
      }
    }, true);
  };
  // Symbol-Knopf: Symbole der Watchlist, Reihenfolge wie angezeigt (Antippen: Suche)
  if (wl) {
    initWheel({
      btn: $('symbolBtn'),
      items: () => {
        const s = [...document.querySelectorAll('#watchlist li[data-symbol]')].map((li) => li.dataset.symbol);
        return s.length ? s : wl.list.symbols.filter((x) => !x.startsWith('###'));
      },
      current: () => wl.active,
      row: (sym) => `${logoHtml(sym, 22, wl.quotes[sym])}<span>${esc(sym.split(':').pop())}</span>`,
      pick: (sym) => wl.emit('pick', sym),
    });
  }
  // Zeit-Knopf: Zeiteinheiten wie im Menü, von klein nach groß (Antippen: Menü). Am Rahmen, weil der Knopf
  // bei jedem Laden neu gebaut wird.
  if (opts.timeframes) {
    const tfs = opts.timeframes;
    initWheel({
      btn: $('timeframes'),
      items: tfs.list,
      current: tfs.current,
      row: (tf) => `<span>${esc(tfs.label(tf))}</span>`,
      pick: tfs.pick,
      cls: 'm-wheel-tf',
      onStart: tfs.closeMenu,
    });
  }
  if (wl) {
    const panel = $('panel');
    const WICO = {
      more: '<svg viewBox="0 0 24 24" width="24" height="24"><circle cx="5" cy="12" r="1.9" fill="currentColor"/><circle cx="12" cy="12" r="1.9" fill="currentColor"/><circle cx="19" cy="12" r="1.9" fill="currentColor"/></svg>',
      search: '<svg viewBox="0 0 24 24" width="24" height="24"><circle cx="11" cy="11" r="6.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M16 16l4.5 4.5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
      edit: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><path d="M4 20l1.2-4.6L15.8 4.8a2 2 0 012.8 0l.6.6a2 2 0 010 2.8L8.6 18.8z"/><path d="M13.8 6.8l3.4 3.4"/></svg>',
      sort: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M8 4v16M4.5 16.5L8 20l3.5-3.5M16 20V4M12.5 7.5L16 4l3.5 3.5"/></svg>',
      rename: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M4 7h10M4 12h7M4 17h5"/><path d="M14.5 19.5l1-3.5 4.5-4.5 2.5 2.5-4.5 4.5z" stroke-linejoin="round"/></svg>',
      add: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
      lists: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><path d="M6 3.5h12v17l-6-3.8-6 3.8z"/><path d="M9 8h6M9 11.5h6" stroke-linecap="round"/></svg>',
      del: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><path d="M5 7h14M10 7V4.5h4V7M7 7l1 13h8l1-13"/></svg>',
      copy: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5.5A1.5 1.5 0 0014.5 4h-9A1.5 1.5 0 004 5.5v9A1.5 1.5 0 005.5 16H8"/></svg>',
      chev: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg>',
      back: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 6l-6 6 6 6"/></svg>',
      check: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
      logout: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M14 4.5H6.5a1 1 0 00-1 1v13a1 1 0 001 1H14M10 12h10M16.5 8.5L20 12l-3.5 3.5"/></svg>',
      style: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M12 3.5a8.5 8.5 0 100 17c1.3 0 2-.9 2-1.9 0-1.3-1-1.6-1-2.7 0-.9.7-1.6 1.7-1.6h2.1c2.1 0 3.7-1.5 3.7-3.6 0-4-3.8-7.2-8.5-7.2z"/><g fill="currentColor" stroke="none"><circle cx="7.6" cy="12" r="1.25"/><circle cx="9.7" cy="8" r="1.25"/><circle cx="14.3" cy="8" r="1.25"/></g></svg>',
      face: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M4 8V6a2 2 0 012-2h2M16 4h2a2 2 0 012 2v2M20 16v2a2 2 0 01-2 2h-2M8 20H6a2 2 0 01-2-2v-2"/><path d="M9 9v1.5M15 9v1.5M12 9v4l-1 .5M9.5 16c1.5 1 3.5 1 5 0"/></svg>',
      user: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><circle cx="12" cy="8.5" r="3.8"/><path d="M4.5 20a7.5 7.5 0 0115 0"/></svg>',
      key: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="15" r="4"/><path d="M11 12l8.5-8.5M16.5 6.5l2.5 2.5M14.5 8.5l2 2"/></svg>',
      link: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M10 14a4 4 0 005.7 0l3.1-3.1a4 4 0 00-5.7-5.7L12 6.3"/><path d="M14 10a4 4 0 00-5.7 0l-3.1 3.1a4 4 0 005.7 5.7L12 17.7"/></svg>',
      devices: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4.5" width="13" height="9.5" rx="1.2"/><path d="M6.5 18h6"/><rect x="17" y="9" width="4.5" height="10" rx="1"/></svg>',
      up: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 15l6-6 6 6"/></svg>',
    };

    // Kopf + Chips (oben in der Watchlist)
    const head = document.createElement('div');
    head.className = 'm-wlhead';
    head.innerHTML = `<button type="button" class="m-wlround" data-wl="menu" title="${esc(t('Mehr'))}">${WICO.more}</button>`
      + '<span class="brand-text"><span class="bx-word"><b>bx</b><i>ai</i><small>.one</small></span><span class="m-wlnav"></span></span>'
      + `<button type="button" class="m-wlround" data-wl="search" title="${esc(t('Symbol hinzufügen'))}">${WICO.search}</button>`
      + `<button type="button" class="m-wldone" data-wl="done" hidden>${esc(t('Fertig'))}</button>`;
    const chips = document.createElement('div');
    chips.className = 'm-wlchips';
    // Großer Titel wie in iOS-Apps: Name der Liste, darunter das Datum
    const title = document.createElement('h1');
    title.className = 'm-wltitle';
    panel.querySelector('.panel-head').before(head, title, chips);
    const renderChips = () => {
      title.innerHTML = `${esc(wl.list.name)}<small>${esc(new Date().toLocaleDateString(locale, { day: 'numeric', month: 'long' }))}</small>`;
      chips.hidden = wl.lists.length < 2; // eine einzige Liste braucht keinen Umschalter
      chips.innerHTML = wl.lists.map((l, i) => `<button type="button" data-list="${i}" class="${i === wl.current ? 'active' : ''}">${esc(l.name)}</button>`).join('');
      chips.querySelector('.active')?.scrollIntoView({ inline: 'nearest', block: 'nearest' });
    };
    renderChips();
    wl.on('change', renderChips);

    // Wie der große Titel in iOS: beim Hochscrollen klappen die Listen-Chips weg und der Name der Liste
    // steht klein in der Kopfzeile (statt des Logos); ganz oben wieder wie vorher. Mit Abstand (24/2 px), damit es nicht flackert.
    const nav = head.querySelector('.m-wlnav');
    const listEl = $('watchlist');
    let collapsed = false;
    const syncCollapse = () => {
      nav.textContent = wl.list.name;
      const want = collapsed ? listEl.scrollTop > 2 : listEl.scrollTop > 24;
      if (want === collapsed) return;
      collapsed = want;
      panel.classList.toggle('m-collapsed', want);
    };
    listEl.addEventListener('scroll', syncCollapse, { passive: true });
    wl.on('change', syncCollapse);
    syncCollapse();

    // Ziehen zum Aktualisieren: Kurse neu vom Server holen
    // nur wo der Kreisel sichtbar ist (gleiche Bedingung wie in touch.css), am PC mit Touchscreen also nicht
    if (opts.refreshQuotes) pullToRefresh(listEl, opts.refreshQuotes, { skip: () => !mq.matches || sideOn() || wl.holding || panel.classList.contains('m-wledit') || !!wl.swOpen });
    chips.addEventListener('click', (e) => {
      const b = e.target.closest('[data-list]');
      if (b) wl.switchList(Number(b.dataset.list));
    });

    // Bearbeiten: ✕ zum Entfernen an jeder Zeile, Antippen lädt dann kein Symbol
    const setEdit = (on) => {
      panel.classList.toggle('m-wledit', on);
      head.querySelector('[data-wl="search"]').hidden = on;
      head.querySelector('[data-wl="done"]').hidden = !on;
    };
    $('watchlist').addEventListener('click', (e) => {
      if (panel.classList.contains('m-wledit') && !e.target.closest('.rm')) e.stopPropagation();
    }, true);
    // Symbol antippen: Kursblatt (Kurs, Änderungen, kleiner Chart) statt direkt zum Chart
    const qs = initQuoteSheet({
      wl,
      grip,
      openChart: (s) => {
        setPanel(false);
        if (s !== wl.active) wl.emit('pick', s);
      },
      openTrade: (s) => {
        setPanel(false);
        if (s !== wl.active) wl.emit('pick', s);
        setTrade(true);
      },
    });
    // Kontextmenü (langes Drücken) → „Chart öffnen“
    wl.on('openChart', (s) => {
      setPanel(false);
      if (s !== wl.active) wl.emit('pick', s);
    });
    $('watchlist').addEventListener('click', (e) => {
      if (!mq.matches || sideOn() || panel.classList.contains('m-wledit')) return; // daneben: direkt zum Chart
      const li = e.target.closest('li[data-symbol]');
      if (!li || e.target.closest('.rm, .sw-acts')) return;
      if (wl.swOpen || Date.now() < wl.swIgnoreUntil) return; // Wischen: wie bisher (Zeile zurückschieben)
      e.stopPropagation();
      qs.open(li.dataset.symbol);
    }, true);
    tabs.addEventListener('click', () => qs.close()); // anderer Tab: Blatt zu
    const leaveEdit = new MutationObserver(() => { if (!panelOpen()) setEdit(false); });
    leaveEdit.observe(app, { attributes: true, attributeFilter: ['class'] });

    // ⋯-Menü: schwebt oben links (wie bei Börsen-Apps), mit Unterseiten „Sortieren nach“ und „Alle Watchlisten“
    const pop = document.createElement('div');
    pop.className = 'm-pop';
    pop.hidden = true;
    document.body.append(pop);
    const SORTS = [
      ['manual', 'Manuell', null],
      ['sym', 'Symbol A–Z', { key: 'sym', dir: 1 }],
      ['chp', 'Änderung % (größte zuerst)', { key: 'chp', dir: -1 }],
      ['chp+', 'Änderung % (kleinste zuerst)', { key: 'chp', dir: 1 }],
      ['lp', 'Letzter Kurs', { key: 'lp', dir: -1 }],
    ];
    const sortId = () => { const s = wl.list.sort; return !s ? 'manual' : s.key === 'chp' && s.dir > 0 ? 'chp+' : s.key; };
    const row = (id, ico, label, extra = '', disabled = false) => `<button type="button" data-pop="${id}"${disabled ? ' disabled' : ''}><span class="m-popico">${ico}</span><span class="m-poplbl">${esc(label)}</span>${extra}</button>`;
    function renderPop(page = 'main') {
      if (page === 'sort') {
        pop.innerHTML = `<button type="button" class="m-popback" data-pop="back">${WICO.back}<span>${esc(t('Sortieren nach'))}</span></button>`
          + SORTS.map(([id, label]) => row('sort:' + id, sortId() === id ? WICO.check : '', t(label))).join('');
      } else if (page === 'lists') {
        pop.innerHTML = `<button type="button" class="m-popback" data-pop="back">${WICO.back}<span>${esc(t('Alle Watchlisten'))}</span></button>`
          + wl.lists.map((l, i) => row('list:' + i, i === wl.current ? WICO.check : '', l.name, `<span class="m-pophint">${l.symbols.filter((x) => !x.startsWith('###')).length}</span>`)).join('');
      } else if (page === 'account') {
        // eigene Seite, damit das Hauptmenü nicht über den Bildschirm hinauswächst
        pop.innerHTML = `<button type="button" class="m-popback" data-pop="back">${WICO.back}<span>${esc(t('Konto'))}: ${esc(currentUser || '')}</span></button>`
          + (bigTouch() ? row('style', WICO.style, designLabel()) + '<hr>' : '')
          + row('acc-password', WICO.key, t('Passwort ändern …'))
          + (passkeySupported() ? row('acc-passkey', WICO.face, t('Face ID / Passkeys …')) : '')
          + row('acc-claude', WICO.link, t('Mit Claude verbinden …'))
          + row('acc-others', WICO.devices, t('Auf anderen Geräten abmelden'))
          + row('acc-delete', WICO.del, t('Konto löschen …'))
          + '<hr>'
          + row('logout', WICO.logout, t('Abmelden'));
      } else {
        pop.innerHTML = `<div class="m-pophead">${esc(wl.list.name)}</div>`
          + row('edit', WICO.edit, t('Bearbeiten'))
          + row('sort', WICO.sort, t('Sortieren nach'), `<span class="m-popchev">${WICO.chev}</span>`)
          + row('rename', WICO.rename, t('Umbenennen'))
          + row('add', WICO.add, t('Symbol hinzufügen'))
          + row('copy', WICO.copy, t('Symbole kopieren'), '', !wl.symbols.length)
          + '<hr>'
          + `<div class="m-pophead">${esc(t('Watchlisten'))}</div>`
          + row('lists', WICO.lists, t('Alle Watchlisten'), `<span class="m-popchev">${WICO.chev}</span>`)
          + row('new', WICO.add, t('Neue Liste erstellen'))
          + row('delete', WICO.del, t('Liste löschen'), '', wl.lists.length < 2)
          + '<hr>'
          + row('account', WICO.user, `${t('Konto')}: ${currentUser || ''}`, `<span class="m-popchev">${WICO.chev}</span>`);
      }
    }
    const openPop = () => {
      renderPop();
      pop.hidden = false;
      const r = head.querySelector('[data-wl="menu"]').getBoundingClientRect();
      pop.style.top = r.top + 'px';
      pop.style.left = r.left + 'px';
    };
    const closePop = () => (pop.hidden = true);
    pop.addEventListener('click', (e) => {
      const b = e.target.closest('[data-pop]');
      if (!b) return;
      const id = b.dataset.pop;
      if (id === 'back') return renderPop();
      if (id === 'sort' || id === 'lists' || id === 'account') return renderPop(id);
      closePop();
      if (id.startsWith('sort:')) return wl.setSort(SORTS.find((x) => x[0] === id.slice(5))[2]);
      if (id.startsWith('list:')) return wl.switchList(Number(id.slice(5)));
      if (id === 'edit') return setEdit(true);
      if (id === 'logout') return logout();
      if (id === 'style') return window.bxDesign?.toggle();
      if (accountAction(id)) return;
      if (id === 'add') return $('wlAdd').click();
      if (id === 'copy') return navigator.clipboard?.writeText(wl.symbols.join('\n')).catch(() => {});
      if (id === 'rename') {
        const n = prompt(t('Name der Liste'), wl.list.name);
        return n && wl.renameList(n);
      }
      if (id === 'new') {
        const n = prompt(t('Name der neuen Liste'), `${t('Liste')} ${wl.lists.length + 1}`);
        return n !== null && wl.createList(n);
      }
      if (id === 'delete' && confirm(t('Liste „{n}“ löschen?', { n: wl.list.name }))) wl.deleteList();
    });
    document.addEventListener('pointerdown', (e) => {
      if (!pop.hidden && !pop.contains(e.target) && !e.target.closest('[data-wl="menu"]')) closePop();
    }, true);
    head.addEventListener('click', (e) => {
      const b = e.target.closest('[data-wl]');
      if (!b) return;
      if (b.dataset.wl === 'menu') return pop.hidden ? openPop() : closePop();
      if (b.dataset.wl === 'search') return $('wlAdd').click();
      if (b.dataset.wl === 'done') return setEdit(false);
    });

    // Die Mini-Leiste unten (aktuelles Chart-Symbol) gibt es auf Wunsch nicht mehr (20.12.2026)
  }

  // ---------------------------------------------------------------- „⋮“: Analyse-Hub als halbes Blatt
  // Kopf mit Screenshot (links) und ✕ (rechts), oben kleine Karten (Einstellungen), groß Paper Trading,
  // dann „Tools“ und „Info“. Jede Karte löst den vorhandenen Knopf aus.
  const icon = (id) => $(id)?.querySelector('svg')?.outerHTML || '';
  const press = (id) => () => $(id).click();
  const nextLang = () => {
    const ids = Object.keys(LANGS);
    return ids[(ids.indexOf(lang) + 1) % ids.length];
  };
  const openHubTab = (id) => () => {
    setPanel(false);
    setHub(true);
    hub.querySelector(`[data-hub="${id}"]`)?.click();
  };
  const SVG = (d, w = 1.6) => `<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
  const HICO = {
    lang: SVG('<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.5 2.6 3.6 5.4 3.6 8.5s-1.1 5.9-3.6 8.5M12 3.5C9.5 6.1 8.4 8.9 8.4 12s1.1 5.9 3.6 8.5"/>'),
    esettings: SVG('<path d="M2 19l4-8 3 4 5-11 3 7 2-3 3 4"/><circle cx="18.5" cy="18.5" r="2.2"/>'),
    research: SVG('<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5M12 7.6v.4"/>'),
    options: SVG('<path d="M4 20V10M9 20V5M14 20v-7M19 20V8"/>'),
    calendar: SVG('<rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/>'),
    heatmap: SVG('<rect x="3.5" y="3.5" width="10" height="9" rx="1"/><rect x="15.5" y="3.5" width="5" height="9" rx="1"/><rect x="3.5" y="14.5" width="6" height="6" rx="1"/><rect x="11.5" y="14.5" width="9" height="6" rx="1"/>'),
  };
  const hsheet = document.createElement('section');
  hsheet.className = 'm-hsheet';
  hsheet.hidden = true;
  const hbody = document.createElement('div');
  hbody.className = 'm-hbody';
  hsheet.append(hbody);
  document.body.append(hsheet);
  grip(hsheet, () => setMore(false));

  let actions = {};
  function renderMore() {
    actions = {};
    const card = (id, label, ico, run, extra = '') => {
      actions[id] = run;
      return `<button type="button" class="m-hcard${extra}" data-run="${id}">${ico}<span>${esc(label)}</span></button>`;
    };
    const on = (b) => (b ? ' on' : '');
    const top = [
      card('settings', t('Chart-Einstellungen'), icon('chartSettingsBtn'), press('chartSettingsBtn')),
      card('theme', t('Hell / Dunkel'), icon('themeBtn'), press('themeBtn')),
      // Der Sprachknopf oben ist auf dem Handy ausgeblendet (sein Menü ginge dort nicht auf): direkt zur
      // nächsten Sprache wechseln – bei zwei Sprachen also umschalten
      card('lang', t('Sprache') + ' · ' + lang.toUpperCase() + ' → ' + nextLang().toUpperCase(), HICO.lang, () => setLang(nextLang())),
    ];
    hbody.innerHTML = `<div class="m-hhead"><button type="button" class="m-hround" data-run="shot" title="${esc(t('Screenshot'))}">${icon('shotBtn')}</button>`
      + `<span>${esc(t('Analyse-Hub'))}</span><button type="button" class="m-hround" data-close title="${esc(t('Schließen'))}">✕</button></div>`
      + `<div class="m-hgrid m-hsmall">${top.join('')}</div>`
      + `<div class="m-hgrid ${bigTouch() ? 'm-h3' : 'm-h2'}">${card('trade', t('Paper Trading'), icon('tradeBtn'), () => { setHub(false); setPanel(false); setTrade(trade.hidden); }, ' m-hbig' + on(!trade.hidden))}`
      + (bigTouch() ? card('wlside', t('Watchlist neben dem Chart'), icon('panelBtn'), () => setSide(!sideOn()), ' m-hbig' + on(sideOn())) : '')
      // Kursalarme (alerts.js): Liste, neuer Alarm, Mitteilungen dieses Geräts
      + card('alerts', t('Kursalarme'), icon('alertBtn'), () => { setHub(false); press('alertBtn')(); }, ' m-hbig' + on($('alertBtn').classList.contains('on')))
      + `</div>`
      + `<div class="m-hsec">${esc(t('Tools'))}</div>`
      + `<div class="m-hgrid m-h2">`
      + card('ind', t('Indikatoren'), icon('indicatorsBtn'), press('indicatorsBtn'))
      + card('cmp', t('Vergleichen'), icon('compareBtn'), press('compareBtn'))
      + card('elliott', 'Elliott', icon('elliottBtn'), press('elliottBtn'), on($('elliottBtn').classList.contains('on')))
      + card('replay', t('Replay'), icon('replayBtn'), press('replayBtn'), on($('replayBtn').classList.contains('active')))
      + `</div><div class="m-hgrid m-h3">`
      + card('esettings', t('Elliott-Einstellungen'), HICO.esettings, press('elliottMenuBtn'))
      + card('ctype', t('Charttyp'), $('chartTypeBtn').innerHTML, press('chartTypeBtn'))
      // Vollbild gibt es nicht überall (iPhone-Safari); dann Screenshot an dieser Stelle
      + (document.documentElement.requestFullscreen ? card('full', t('Vollbild'), icon('fullBtn'), press('fullBtn')) : card('shot2', t('Screenshot'), icon('shotBtn'), press('shotBtn')))
      + `</div><div class="m-hsec">${esc(t('Info'))}</div><div class="m-hgrid m-h2">`
      + card('research', t('Research'), HICO.research, openHubTab('research'))
      + card('options', t('Options Flow'), HICO.options, openHubTab('options'))
      + card('calendar', t('Kalender'), HICO.calendar, openHubTab('calendar'))
      + card('heatmap', t('Heatmap'), HICO.heatmap, openHubTab('heatmap'))
      + '</div>';
    actions.shot = press('shotBtn');
  }
  const setMore = (on) => {
    hsheet.hidden = !on;
    if (!on) hsheet.classList.remove('m-full');
    $('mMoreBtn').classList.toggle('on', on);
    if (on) { renderMore(); hbody.scrollTop = 0; }
  };
  hsheet.addEventListener('click', (e) => {
    const b = e.target.closest('[data-run],[data-close]');
    if (!b) return;
    setMore(false);
    if (b.dataset.run) actions[b.dataset.run]?.();
  });
  $('mMoreBtn').addEventListener('click', (e) => {
    e.stopPropagation();
    setMore(hsheet.hidden);
  });
  document.addEventListener('pointerdown', (e) => {
    if (!hsheet.hidden && !hsheet.contains(e.target) && !e.target.closest?.('#mMoreBtn, [data-for="mMoreBtn"]')) setMore(false);
  }, true);

  initDock(wl);
}

// ---------------------------------------------------------------- iPad: Werkzeug-Pille unten
// Große Knöpfe für die Funktionen, die am PC oben in der Leiste stehen. Jeder löst den vorhandenen
// (versteckten) Knopf aus und übernimmt dessen Zustand (an/aus, gesperrt) und Symbol. Sichtbar nur in
// der iPad-Ansicht (style.css); links bekommt die Symbol-Pille das Logo.
function initDock(wl) {
  const DOCK = [
    ['mDrawBtn', 'Zeichenwerkzeuge'], ['indicatorsBtn', 'Indikatoren'], ['layoutBtn', 'Chart-Layout'], ['elliottBtn', 'Elliott'],
    ['compareBtn', 'Vergleichen'], ['chartTypeBtn', 'Charttyp'], ['replayBtn', 'Replay'], ['tradeBtn', 'Paper Trading'], '|',
    ['shotBtn', 'Screenshot speichern'], ['fullBtn', 'Vollbild'], ['undoBtn', 'Rückgängig'], ['redoBtn', 'Wiederholen'], ['mMoreBtn', 'Mehr'],
  ];
  const dock = document.createElement('div');
  dock.className = 't-dock';
  for (const item of DOCK) {
    if (item === '|') { dock.insertAdjacentHTML('beforeend', '<span class="t-sep"></span>'); continue; }
    const [id, label] = item;
    const orig = $(id);
    if (!orig || (id === 'fullBtn' && !document.documentElement.requestFullscreen)) continue;
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.for = id;
    b.title = t(label);
    b.setAttribute('aria-label', t(label));
    const sync = () => {
      const svg = orig.querySelector('svg');
      const html = svg ? svg.outerHTML : '';
      if (b.dataset.icon !== html) { b.dataset.icon = html; b.innerHTML = html; }
      b.classList.toggle('on', orig.classList.contains('on') || orig.classList.contains('active'));
      b.disabled = orig.disabled;
    };
    sync();
    new MutationObserver(sync).observe(orig, { attributes: true, attributeFilter: ['class', 'disabled'], childList: true, subtree: true });
    b.addEventListener('click', (e) => { e.stopPropagation(); orig.click(); });
    dock.append(b);
  }
  $('mDrawBtn').before(dock);

  // Farbpalette oben rechts neben den Tabs, wie am PC in der Kopfleiste: zur PC-Ansicht wechseln (js/design.js)
  const design = document.createElement('button');
  design.type = 'button';
  design.className = 't-design';
  design.innerHTML = $('designBtn').querySelector('svg').outerHTML;
  const nameIt = () => { design.title = viewLabel(); design.setAttribute('aria-label', design.title); };
  nameIt();
  addEventListener('bx:design', nameIt);
  design.addEventListener('click', () => $('designBtn').click());
  $('mTabs').after(design);

  // Logo des Chart-Symbols vor dem Namen
  if (!wl) return;
  const logo = document.createElement('span');
  logo.className = 't-logo';
  $('symbolName').before(logo);
  const render = () => {
    const s = wl.active;
    const q = (s && wl.quotes[s]) || {};
    const key = s + '|' + (q.logoid || q['base-currency-logoid'] || '');
    if (logo.dataset.key === key) return;
    logo.dataset.key = key;
    logo.innerHTML = s ? logoHtml(s, 40, q) : '';
  };
  const prev = wl.renderFoot.bind(wl);
  wl.renderFoot = () => { prev(); render(); };
  render();
}
