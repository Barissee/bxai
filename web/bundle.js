// Schneller Start: die Skripte der Seite (public/js ab boot.js, gut 40 Dateien) werden im Speicher zu wenigen
// verkleinerten Dateien gebündelt (esbuild). index.html bekommt beim Ausliefern
//   * die gebündelten Dateien (Prüfsumme im Namen, /dist/…) und <link rel="modulepreload"> für alle, die gleich
//     gebraucht werden – der Browser lädt sie parallel statt eine nach der anderen,
//   * an CSS und den übrigen Skripten einen Versions-Anhang ?v=<Prüfsumme>.
// Beides darf der Browser (und Cloudflare) ein Jahr lang behalten, ohne nachzufragen: Ändert sich eine Datei, ändert
// sich ihr Name bzw. Anhang. Nur index.html wird bei jedem Start neu gefragt (klein, meist „304 unverändert“).
//
// Ändert sich etwas in public/js, wird sofort neu gebündelt – Änderungen sind wie bisher nach dem Neuladen da.
// Klappt das Bündeln nicht (esbuild fehlt, Syntaxfehler in einer Datei), liefert der Server index.html unverändert
// aus und die Seite lädt die einzelnen Dateien wie früher. Aus: FV_BUNDLE=0; einmalig ohne: bxai.one/?nobundle
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

const IMMUTABLE = 'public, max-age=31536000, immutable';
const KEEP_BUILDS = 4; // Dateien älterer Stände noch so lange ausliefern (offene Seiten laden main.js erst nach der Anmeldung)
const hashOf = (buf) => crypto.createHash('sha256').update(buf).digest('base64url').slice(0, 12);

/** publicDir: Ordner der Seite */
export function createBundler({ publicDir }) {
  const jsDir = path.join(publicDir, 'js');
  const off = process.env.FV_BUNDLE === '0';
  let esbuild = null; // wird beim ersten Bündeln geladen
  let current = null; // Promise<{ files: Map, entry, preload: [] } | null>
  const builds = []; // letzte Stände (für noch offene Seiten)
  let warned = '';
  const versions = new Map(); // Datei -> { key (Größe+Zeit), v }

  async function build() {
    if (off) return null;
    try {
      if (!esbuild) {
        const name = 'esbuild'; // als Variable: der exe-Bau (build-exe.mjs) soll esbuild nicht mit einpacken
        esbuild = await import(name);
      }
      const t0 = Date.now();
      const r = await esbuild.build({
        entryPoints: [path.join(jsDir, 'boot.js')],
        bundle: true,
        splitting: true, // main.js (nach der Anmeldung) bleibt eine eigene Datei
        format: 'esm',
        minify: true,
        keepNames: true,
        sourcemap: 'linked',
        target: ['es2022', 'safari16'],
        legalComments: 'none',
        banner: { js: '/* Chart: based on Lightweight Charts (c) TradingView, Inc., Apache License 2.0 - see /js/bxchart/NOTICE */' },
        write: false,
        outdir: path.join(publicDir, 'dist'),
        entryNames: '[name]-[hash]',
        chunkNames: '[name]-[hash]',
        metafile: true,
        logLevel: 'silent',
      });
      const files = new Map();
      for (const f of r.outputFiles) {
        const rel = '/dist/' + path.basename(f.path);
        files.set(rel, { data: Buffer.from(f.contents), type: rel.endsWith('.map') ? 'application/json; charset=utf-8' : 'text/javascript; charset=utf-8', etag: `"${hashOf(f.contents)}"` });
      }
      // Einstieg (boot) und alles, was er und main.js gleich brauchen
      const outs = r.metafile.outputs;
      const rel = (p) => '/dist/' + path.basename(p);
      const entryOut = Object.keys(outs).find((p) => outs[p].entryPoint && path.basename(outs[p].entryPoint) === 'boot.js' && !p.endsWith('.map'));
      if (!entryOut) throw new Error('Einstieg boot.js fehlt im Ergebnis');
      const preload = new Set();
      const walk = (p) => {
        for (const imp of outs[p]?.imports || []) {
          const target = Object.keys(outs).find((o) => o === imp.path || o.endsWith('/' + path.basename(imp.path)));
          if (!target || preload.has(rel(target))) continue;
          preload.add(rel(target));
          walk(target); // statische und dynamische Importe (main.js) gleich mitladen
        }
      };
      walk(entryOut);
      const b = { files, entry: rel(entryOut), preload: [...preload], at: Date.now() };
      builds.push(b);
      while (builds.length > KEEP_BUILDS) builds.shift();
      const kb = Math.round([...files.values()].filter((f) => !f.type.startsWith('application')).reduce((n, f) => n + f.data.length, 0) / 1024);
      console.log(`Skripte gebündelt: ${files.size / 2} Dateien, ${kb} KB (${Date.now() - t0} ms)`);
      warned = '';
      return b;
    } catch (e) {
      const msg = e?.errors?.[0] ? `${e.errors[0].text} (${e.errors[0].location?.file ? path.basename(e.errors[0].location.file) + ':' + e.errors[0].location.line : '?'})` : e.message;
      if (msg !== warned) console.warn('Bündeln nicht möglich – die Seite lädt die einzelnen Dateien:', msg);
      warned = msg;
      return null;
    }
  }

  // Änderungen in public/js: neu bündeln (kurz gesammelt, ein Speichern ändert oft mehrere Dateien)
  let timer = null;
  if (!off) {
    try {
      fs.watch(jsDir, { recursive: true }, () => {
        clearTimeout(timer);
        timer = setTimeout(() => { current = build(); }, 250);
      }).on('error', () => {});
    } catch { /* ohne Überwachung: neu gebündelt wird dann nur beim Neustart */ }
  }

  /** Versions-Anhang einer Datei (Prüfsumme des Inhalts), null wenn es sie nicht gibt. */
  async function versionOf(urlPath) {
    const file = path.join(publicDir, urlPath.replace(/^\/+/, ''));
    if (!file.startsWith(publicDir + path.sep)) return null;
    try {
      const st = await fsp.stat(file);
      const key = `${st.size}-${st.mtimeMs}`;
      const hit = versions.get(file);
      if (hit?.key === key) return hit.v;
      const v = hashOf(await fsp.readFile(file));
      versions.set(file, { key, v });
      return v;
    } catch {
      return null;
    }
  }

  return {
    /** Bündeln beim Start anstoßen (die erste Seite muss dann nicht warten). */
    warm() { current ??= build(); return current; },

    /** index.html für den Browser: Bündel und Versions-Anhänge eintragen (bei Problemen unverändert). */
    async page(html, url) {
      if (url?.searchParams?.has('nobundle')) return html;
      let out = html;
      // ?v= an lokale CSS-/JS-Dateien (nicht an absolute Adressen und nicht, wenn schon ein ? dran ist)
      const refs = [...out.matchAll(/(href|src)="((?:\/)?(?:[\w.-]+\/)*[\w.-]+\.(?:css|js))"/g)];
      for (const [whole, attr, ref] of refs) {
        if (ref.endsWith('/boot.js')) continue;
        const v = await versionOf(ref.startsWith('/') ? ref : '/' + ref);
        if (v) out = out.replace(whole, `${attr}="${ref}?v=${v}"`);
      }
      const b = await (current ??= build());
      if (!b) return out;
      const tag = /<script type="module" src="(?:\/)?js\/boot\.js"><\/script>/;
      if (!tag.test(out)) return out;
      const pre = b.preload.map((p) => `<link rel="modulepreload" href="${p}">`).join('');
      return out.replace(tag, `${pre}<script type="module" src="${b.entry}"></script>`);
    },

    /** /dist/… ausliefern (true = erledigt). */
    serve(urlPath, req, res) {
      if (!urlPath.startsWith('/dist/')) return false;
      let f = null;
      for (let i = builds.length - 1; i >= 0 && !f; i--) f = builds[i].files.get(urlPath);
      if (!f) {
        res.writeHead(404, { 'Cache-Control': 'no-store' });
        res.end();
        return true;
      }
      const headers = { 'Content-Type': f.type, 'Cache-Control': IMMUTABLE, ETag: f.etag };
      if (req.headers['if-none-match'] === f.etag) {
        res.writeHead(304, headers);
        return res.end(), true;
      }
      res.writeHead(200, headers);
      res.end(req.method === 'HEAD' ? undefined : f.data);
      return true;
    },

    /** Passt ?v= zum aktuellen Inhalt? Dann darf der Browser die Datei dauerhaft behalten. */
    async immutable(urlPath, v) {
      return !!v && (await versionOf(urlPath)) === v;
    },
  };
}
