// Eigener Chart-Hintergrund: Farbe, Farbverlauf, drehendes bxai.one-Logo (3D-ASCII aus splash.js), Foto oder
// Video (eigene Datei oder Link) hinter den Kerzen.
// Einstellungen im Speicher des Kontos (store, wird mit dem Server abgeglichen). Die eigene Datei liegt mit
// Konto auf dem Server (/api/userdata/wallpaper) und als Zwischenspeicher im Browser (IndexedDB); ohne
// Konto nur im Browser.
import { store } from './util.js';
import { currentUser, onLogout } from './boot.js';
import { t } from './i18n.js';

const MAX_WALL_BYTES = 95 * 1024 * 1024; // wie der Server (accounts.js MAX_MEDIA)

export const WALL_DEFAULTS = {
  wallMode: 'none', wallUrl: '', wallFit: 'cover', wallDim: 60, wallBlur: 0, wallSpeed: 1,
  wallColor: '#131722', wallColor2: '#2a2e39', wallAngle: 180,
  wallLogoColor: '#e6e6e6', wallLogoOpacity: 18, wallLogoTurn: 14, // drehendes Logo: Farbe, Deckkraft %, Sekunden je Umdrehung
  wallFileId: '', wallFileName: '', // Kennung/Name der Datei auf dem Server
};

// ---------------------------------------------------------------- IndexedDB (eine Datei)
const DB = 'fakeview-media', STORE = 'files', KEY = 'chartBackground';
function db() {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
async function tx(mode, fn) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const t = d.transaction(STORE, mode);
    const req = fn(t.objectStore(STORE));
    t.oncomplete = () => { d.close(); resolve(req?.result); };
    t.onerror = t.onabort = () => { d.close(); reject(t.error); };
  });
}
const owner = () => (currentUser || '').toLowerCase();
/** -> { file, id, user } (id = Kennung der Server-Datei, '' = nur lokal; user = Konto); ältere Speicherstände: ohne user bzw. nur die Datei. */
export const loadWallFile = () => tx('readonly', (s) => s.get(KEY))
  .then((v) => (v instanceof Blob ? { file: v, id: '' } : v?.file ? v : { file: null, id: '' }))
  .catch(() => ({ file: null, id: '' }));
export const saveWallFile = (file, id = '') => tx('readwrite', (s) => (file ? s.put({ file, id, user: owner() }, KEY) : s.delete(KEY)));
// Abmelden: Datei vom Gerät entfernen, wenn sie auch auf dem Server liegt
onLogout(async () => { if ((await loadWallFile()).id) await saveWallFile(null); });

// ---------------------------------------------------------------- Server (nur mit Konto)
const WALL_API = '/api/userdata/wallpaper';
async function uploadWall(file) {
  // gar nicht erst hochladen, was der Server ohnehin ablehnt (bleibt dann nur auf diesem Gerät)
  if (file.size > MAX_WALL_BYTES) throw new Error(t('Datei zu groß (höchstens 95 MB)'));
  const r = await fetch(WALL_API, {
    method: 'PUT',
    headers: { 'X-FV': '1', 'Content-Type': file.type || 'application/octet-stream', 'X-FV-Name': encodeURIComponent(file.name || '') },
    body: file,
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || r.statusText);
  return d; // { id, type, name, size }
}
async function downloadWall(name) {
  const r = await fetch(WALL_API, { cache: 'no-cache' });
  if (!r.ok) return null;
  const blob = await r.blob();
  return { file: new File([blob], name || 'hintergrund', { type: blob.type }), id: r.headers.get('X-FV-Id') || '' };
}
const deleteWall = () => fetch(WALL_API, { method: 'DELETE', headers: { 'X-FV': '1' } }).catch(() => {});

// ---------------------------------------------------------------- Anzeige
const isVideoUrl = (u) => /\.(mp4|webm|ogv|ogg|mov|m4v)(\?|#|$)/i.test(u);

export class ChartWallpaper {
  /** @param area .chart-area, @param view ChartView */
  constructor(area, view) {
    this.area = area;
    this.view = view;
    this.cfg = { ...WALL_DEFAULTS, ...store.get('chartWallpaper', {}) };
    this.file = null; // gespeicherte Datei (Blob/File)
    this.fileId = ''; // Server-Kennung der Datei in this.file
    this.objUrl = null;
    this.el = document.createElement('div');
    this.el.className = 'chart-wall';
    this.el.hidden = true;
    this.area.prepend(this.el);
    document.addEventListener('visibilitychange', () => {
      const v = this.el.querySelector('video');
      if (v) document.hidden ? v.pause() : v.play().catch(() => {});
    });
  }

  async init() {
    // Datei eines anderen Kontos, das vorher an diesem Gerät angemeldet war: weder zeigen noch in dieses Konto hochladen
    const local = await loadWallFile();
    const mine = local.user != null ? local.user === owner() : !local.id || local.id === this.cfg.wallFileId;
    if (mine) ({ file: this.file, id: this.fileId } = local);
    this.apply(this.cfg, this.file);
    // Änderung von einem anderen Fenster/Gerät (boot.js): übernehmen, Datei ggf. vom Server holen
    addEventListener('fv-store', (e) => {
      if (e.detail.key !== 'chartWallpaper') return;
      this.cfg = { ...WALL_DEFAULTS, ...store.get('chartWallpaper', {}) };
      this.apply(this.cfg);
      this.sync();
    });
    await this.sync();
  }

  /** Datei mit dem Konto abgleichen: neuere vom Server holen bzw. eine nur lokale hochladen. */
  async sync() {
    if (!currentUser) return;
    const c = this.cfg;
    try {
      if (c.wallFileId && c.wallFileId !== this.fileId) {
        const got = await downloadWall(c.wallFileName);
        if (!got?.file || this.cfg.wallFileId !== c.wallFileId) return; // inzwischen wieder geändert
        this.file = got.file;
        this.fileId = c.wallFileId;
        await saveWallFile(this.file, this.fileId).catch(() => {});
        this.apply(this.cfg);
      } else if (!c.wallFileId && this.file && c.wallMode === 'file') {
        // Datei von früher (nur im Browser): einmal ins Konto übernehmen
        const meta = await uploadWall(this.file);
        this.fileId = meta.id;
        await saveWallFile(this.file, meta.id).catch(() => {});
        this.cfg = { ...this.cfg, wallFileId: meta.id, wallFileName: this.file.name || '' };
        store.set('chartWallpaper', this.cfg);
      }
    } catch (e) {
      console.warn('Hintergrund-Datei abgleichen:', e);
    }
  }

  /** Einstellungen + Datei anzeigen (auch zur Vorschau, ohne zu speichern). */
  apply(cfg, file = this.file) {
    const mode = cfg.wallMode;
    if (mode !== 'logo') this.#stopLogo();
    // drehendes bxai.one-Logo
    if (mode === 'logo') {
      const turn = Math.max(2, Math.min(120, Number(cfg.wallLogoTurn) || 14));
      let pre = this.el.querySelector('.chart-wall-logo');
      if (!pre || this.logoTurn !== turn) {
        this.#stopLogo();
        pre = document.createElement('pre');
        pre.className = 'chart-wall-logo';
        this.el.replaceChildren(pre);
        this.logoTurn = turn;
        this.stopLogo = window.bxLogo?.spin(pre, { box: this.el, turnMs: turn * 1000, fps: 24 }) || null;
      }
      this.current = null;
      Object.assign(this.el.style, { filter: '', inset: '', background: 'var(--bg)' });
      pre.style.color = cfg.wallLogoColor || WALL_DEFAULTS.wallLogoColor;
      pre.style.opacity = Math.max(0, Math.min(100, Number(cfg.wallLogoOpacity) || 18)) / 100;
      this.el.hidden = false;
      this.view.setWallpaper(true);
      return;
    }
    // Farbe / Farbverlauf: nur die Fläche einfärben
    if (mode === 'color' || mode === 'gradient') {
      const a = cfg.wallColor || WALL_DEFAULTS.wallColor, b = cfg.wallColor2 || WALL_DEFAULTS.wallColor2;
      this.el.replaceChildren();
      this.current = null;
      Object.assign(this.el.style, { filter: '', inset: '', background: mode === 'color' ? a : `linear-gradient(${Number(cfg.wallAngle) || 0}deg, ${a}, ${b})` });
      this.el.hidden = false;
      this.view.setWallpaper(true);
      return;
    }
    let src = null, video = false;
    if (mode === 'file' && file) {
      if (this.objUrl?.file !== file) {
        if (this.objUrl) URL.revokeObjectURL(this.objUrl.url);
        this.objUrl = { file, url: URL.createObjectURL(file) };
      }
      src = this.objUrl.url;
      video = String(file.type).startsWith('video/');
    } else if (mode === 'url' && /^(https?:|data:|blob:)/i.test(cfg.wallUrl.trim())) {
      src = cfg.wallUrl.trim();
      video = isVideoUrl(src);
    }
    const on = !!src;
    if (on && !this.current) this.el.style.background = ''; // vorher Farbe
    this.el.hidden = !on;
    this.view.setWallpaper(on);
    if (!on) {
      this.el.replaceChildren();
      this.current = null;
      return;
    }
    // Medium nur neu anlegen, wenn sich die Quelle ändert (sonst springt das Video zurück)
    let media = this.el.querySelector('img,video');
    if (this.current !== src) {
      this.current = src;
      media = document.createElement(video ? 'video' : 'img');
      if (video) Object.assign(media, { muted: true, loop: true, autoplay: true, playsInline: true, defaultMuted: true });
      media.className = 'chart-wall-media';
      media.src = src;
      if (!video) media.alt = '';
      const dim = document.createElement('div');
      dim.className = 'chart-wall-dim';
      this.el.replaceChildren(media, dim);
      if (video) media.play?.().catch(() => {});
    }
    const fit = cfg.wallFit;
    if (fit === 'tile' && media.tagName === 'IMG') {
      // Kacheln: als Hintergrundbild statt <img>
      media.style.cssText = `object-fit:none;opacity:0`;
      this.el.style.background = `url("${src.replace(/"/g, '%22')}") repeat`;
    } else {
      this.el.style.background = '';
      media.style.cssText = `object-fit:${{ cover: 'cover', contain: 'contain', fill: 'fill', center: 'none' }[fit] || 'cover'}`;
    }
    const blur = Math.max(0, Math.min(40, Number(cfg.wallBlur) || 0));
    this.el.style.filter = blur ? `blur(${blur}px)` : '';
    this.el.style.inset = blur ? `-${blur * 2}px` : ''; // unscharfe Ränder abschneiden
    this.el.querySelector('.chart-wall-dim').style.opacity = Math.max(0, Math.min(100, Number(cfg.wallDim) || 0)) / 100;
    if (media.tagName === 'VIDEO') media.playbackRate = Number(cfg.wallSpeed) || 1;
  }

  #stopLogo() {
    if (!this.stopLogo && !this.el.querySelector('.chart-wall-logo')) return;
    this.stopLogo?.();
    this.stopLogo = null;
    this.logoTurn = null;
    this.el.querySelector('.chart-wall-logo')?.remove();
  }

  /** Übernehmen und speichern. file: neue Datei, null = Datei löschen, undefined = behalten. */
  async save(cfg, file) {
    this.cfg = { ...WALL_DEFAULTS, ...cfg };
    if (file === undefined) {
      store.set('chartWallpaper', this.cfg);
      return this.apply(this.cfg);
    }
    // neue Datei: sofort zeigen, dann ins Konto hochladen; die Einstellungen (mit der neuen Kennung) erst
    // danach speichern, damit andere Geräte nicht nach einer Datei fragen, die noch nicht da ist
    this.file = file;
    this.fileId = '';
    this.apply(this.cfg);
    let id = '';
    try {
      if (currentUser && file) id = (await uploadWall(file)).id;
      else if (currentUser) await deleteWall();
    } catch (e) {
      await saveWallFile(file).catch(() => {});
      store.set('chartWallpaper', { ...this.cfg, wallFileId: '', wallFileName: file?.name || '' });
      throw new Error('Datei konnte nicht auf dem Server gespeichert werden: ' + e.message);
    }
    this.fileId = id;
    this.cfg = { ...this.cfg, wallFileId: id, wallFileName: file?.name || '' };
    store.set('chartWallpaper', this.cfg);
    try {
      await saveWallFile(file, id);
    } catch (e) {
      if (!id) throw new Error('Datei konnte nicht gespeichert werden: ' + e.message);
    }
  }
}
