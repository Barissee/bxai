// Anmelden mit Face ID / Touch ID / Windows Hello (Passkeys, WebAuthn Level 2) – ohne Zusatzpaket.
// Hier nur die Prüfung der Daten des Geräts (CBOR, Signaturen); Speichern und Sitzungen macht accounts.js.
//
// Ablauf Einrichten: Optionen (Zufalls-Challenge) -> navigator.credentials.create() auf dem Gerät -> registration()
// prüft Herkunft, Challenge, Gerätedaten und liefert den öffentlichen Schlüssel zum Speichern.
// Ablauf Anmelden:  Optionen -> navigator.credentials.get() -> assertion() prüft die Signatur mit dem gespeicherten
// Schlüssel. Der private Schlüssel verlässt das Gerät nie; der Server kennt nur den öffentlichen.
import crypto from 'node:crypto';

const b64u = (buf) => Buffer.from(buf).toString('base64url');
const fromB64u = (s) => {
  if (typeof s !== 'string' || s.length > 20_000 || !/^[A-Za-z0-9_-]*={0,2}$/.test(s)) throw bad('Ungültige Daten');
  return Buffer.from(s, 'base64url');
};
const bad = (msg) => Object.assign(new Error(msg), { status: 400, code: 'PASSKEY' });

// ---------------------------------------------------------------- CBOR (RFC 8949, nur was WebAuthn braucht)
/** Einen CBOR-Wert ab pos lesen: { value, end }. Maps werden zu Map (COSE-Schlüssel sind Zahlen). */
function cbor(buf, pos = 0, depth = 0) {
  if (depth > 16) throw bad('CBOR zu tief verschachtelt');
  const need = (n) => { if (pos + n > buf.length) throw bad('CBOR unvollständig'); };
  need(1);
  const ib = buf[pos++], major = ib >> 5, info = ib & 31;
  let len;
  if (info < 24) len = info;
  else if (info === 24) { need(1); len = buf[pos]; pos += 1; }
  else if (info === 25) { need(2); len = buf.readUInt16BE(pos); pos += 2; }
  else if (info === 26) { need(4); len = buf.readUInt32BE(pos); pos += 4; }
  else if (info === 27) {
    need(8);
    const big = buf.readBigUInt64BE(pos);
    pos += 8;
    if (big > BigInt(Number.MAX_SAFE_INTEGER)) throw bad('CBOR-Zahl zu groß');
    len = Number(big);
  } else throw bad('CBOR: unbekannte Länge');
  switch (major) {
    case 0: return { value: len, end: pos };
    case 1: return { value: -1 - len, end: pos };
    case 2: need(len); return { value: buf.subarray(pos, pos + len), end: pos + len };
    case 3: need(len); return { value: buf.toString('utf8', pos, pos + len), end: pos + len };
    case 4: {
      if (len > 1000) throw bad('CBOR-Liste zu lang');
      const arr = [];
      for (let i = 0; i < len; i++) {
        const r = cbor(buf, pos, depth + 1);
        arr.push(r.value);
        pos = r.end;
      }
      return { value: arr, end: pos };
    }
    case 5: {
      if (len > 1000) throw bad('CBOR-Tabelle zu lang');
      const map = new Map();
      for (let i = 0; i < len; i++) {
        const k = cbor(buf, pos, depth + 1);
        const v = cbor(buf, k.end, depth + 1);
        map.set(k.value, v.value);
        pos = v.end;
      }
      return { value: map, end: pos };
    }
    case 6: return cbor(buf, pos, depth + 1); // Markierung: Inhalt nehmen
    default: // 7: einfache Werte
      if (info === 20) return { value: false, end: pos };
      if (info === 21) return { value: true, end: pos };
      if (info === 22 || info === 23) return { value: null, end: pos };
      throw bad('CBOR: nicht unterstützter Wert');
  }
}

// ---------------------------------------------------------------- Schlüssel
const ALGS = new Set([-7, -8, -257]); // ES256 (Apple, Google, Windows), Ed25519, RS256 (ältere Windows-Hello-Geräte)

/** COSE-Schlüssel (RFC 9053) -> Node-Schlüssel. */
function coseToKey(cose) {
  const kty = cose.get(1), alg = cose.get(3);
  if (!ALGS.has(alg)) throw bad('Dieses Gerät nutzt ein nicht unterstütztes Verfahren');
  let jwk;
  if (kty === 2 && alg === -7) {
    if (cose.get(-1) !== 1) throw bad('Nicht unterstützte Kurve');
    jwk = { kty: 'EC', crv: 'P-256', x: b64u(cose.get(-2)), y: b64u(cose.get(-3)) };
  } else if (kty === 1 && alg === -8) {
    if (cose.get(-1) !== 6) throw bad('Nicht unterstützte Kurve');
    jwk = { kty: 'OKP', crv: 'Ed25519', x: b64u(cose.get(-2)) };
  } else if (kty === 3 && alg === -257) {
    jwk = { kty: 'RSA', n: b64u(cose.get(-1)), e: b64u(cose.get(-2)) };
  } else throw bad('Nicht unterstützter Schlüssel');
  return { key: crypto.createPublicKey({ key: jwk, format: 'jwk' }), alg };
}

function verifySig(alg, pkB64u, data, sig) {
  const key = crypto.createPublicKey({ key: Buffer.from(pkB64u, 'base64url'), format: 'der', type: 'spki' });
  if (alg === -7) return crypto.verify('sha256', data, { key, dsaEncoding: 'der' }, sig);
  if (alg === -257) return crypto.verify('sha256', data, key, sig);
  if (alg === -8) return crypto.verify(null, data, key, sig);
  return false;
}

// ---------------------------------------------------------------- Prüfungen
/** Gerätedaten (authenticatorData) zerlegen. */
function parseAuthData(ad) {
  if (ad.length < 37) throw bad('Gerätedaten zu kurz');
  const out = { rpIdHash: ad.subarray(0, 32), flags: ad[32], count: ad.readUInt32BE(33) };
  if (out.flags & 0x40) { // Schlüssel dabei (nur beim Einrichten)
    if (ad.length < 55) throw bad('Gerätedaten unvollständig');
    const idLen = ad.readUInt16BE(53);
    if (idLen > 1023 || 55 + idLen > ad.length) throw bad('Kennung des Passkeys ungültig');
    out.credId = ad.subarray(55, 55 + idLen);
    const k = cbor(ad, 55 + idLen);
    if (!(k.value instanceof Map)) throw bad('Schlüssel ungültig');
    out.cose = k.value;
  }
  return out;
}

/** Erwartete Herkunft: https://<rpId> (lokal zum Testen auch http://localhost:<port>). */
function originOk(origin, rpId) {
  try {
    const u = new URL(origin);
    if (u.hostname !== rpId) return false;
    return u.protocol === 'https:' || (u.protocol === 'http:' && (rpId === 'localhost' || rpId === '127.0.0.1'));
  } catch {
    return false;
  }
}

function clientData(b64, type, challenge, rpId) {
  const raw = fromB64u(b64);
  let c;
  try {
    c = JSON.parse(raw.toString('utf8'));
  } catch {
    throw bad('Ungültige Daten des Browsers');
  }
  if (c?.type !== type) throw bad('Falscher Vorgang');
  if (typeof c.challenge !== 'string' || c.challenge !== challenge) throw bad('Anfrage abgelaufen – bitte noch einmal versuchen');
  if (!originOk(c.origin, rpId)) throw bad('Falsche Herkunft');
  return { raw, hash: crypto.createHash('sha256').update(raw).digest() };
}

function checkFlags(a, rpId) {
  if (!crypto.timingSafeEqual(a.rpIdHash, crypto.createHash('sha256').update(rpId).digest())) throw bad('Passkey gehört zu einer anderen Seite');
  if (!(a.flags & 0x01)) throw bad('Keine Bestätigung am Gerät');
  if (!(a.flags & 0x04)) throw bad('Face ID / Code des Geräts wurde nicht geprüft');
}

/**
 * Einrichten prüfen. body: Antwort von navigator.credentials.create() (Binärfelder base64url).
 * Ergebnis: { id, pk (SPKI base64url), alg, count, transports } zum Speichern.
 */
export function registration(body, { challenge, rpId }) {
  const r = body?.response;
  if (!r || typeof body.id !== 'string') throw bad('Ungültige Daten');
  clientData(r.clientDataJSON, 'webauthn.create', challenge, rpId);
  const att = cbor(fromB64u(r.attestationObject)).value;
  if (!(att instanceof Map) || !Buffer.isBuffer(att.get('authData'))) throw bad('Ungültige Gerätedaten');
  // Herkunfts-Nachweis des Geräts (attestation) wird bewusst nicht verlangt („none“): jedes Gerät ist recht
  const a = parseAuthData(att.get('authData'));
  checkFlags(a, rpId);
  if (!a.credId || !a.cose) throw bad('Kein Schlüssel in den Gerätedaten');
  const id = b64u(a.credId);
  if (id !== body.id.replace(/=+$/, '')) throw bad('Kennung passt nicht');
  const { key, alg } = coseToKey(a.cose);
  const transports = Array.isArray(r.transports) ? r.transports.filter((x) => typeof x === 'string' && /^[a-z-]{2,20}$/.test(x)).slice(0, 6) : [];
  return { id, pk: b64u(key.export({ format: 'der', type: 'spki' })), alg, count: a.count, transports };
}

/**
 * Anmelden prüfen. cred: gespeicherter Passkey { id, pk, alg, count }. Liefert den neuen Zähler.
 * Wirft bei falscher Signatur oder zurückgelaufenem Zähler (Hinweis auf einen kopierten Schlüssel).
 */
export function assertion(body, cred, { challenge, rpId }) {
  const r = body?.response;
  if (!r) throw bad('Ungültige Daten');
  const cd = clientData(r.clientDataJSON, 'webauthn.get', challenge, rpId);
  const ad = fromB64u(r.authenticatorData);
  const a = parseAuthData(ad);
  checkFlags(a, rpId);
  const sig = fromB64u(r.signature);
  if (!verifySig(cred.alg, cred.pk, Buffer.concat([ad, cd.hash]), sig)) throw Object.assign(new Error('Passkey ungültig'), { status: 401, code: 'WRONG' });
  // Zähler: Geräte mit Zähler zählen hoch; synchronisierte Passkeys (iCloud, Google) melden immer 0
  if ((a.count || cred.count) && a.count <= cred.count) throw Object.assign(new Error('Passkey abgelehnt (Zähler stimmt nicht)'), { status: 401, code: 'WRONG' });
  return a.count;
}

/** Kennung aus der Antwort des Browsers (für die Suche nach dem gespeicherten Passkey). */
export function credentialId(body) {
  const id = typeof body?.rawId === 'string' ? body.rawId : body?.id;
  return typeof id === 'string' && /^[A-Za-z0-9_-]{16,1400}={0,2}$/.test(id) ? id.replace(/=+$/, '') : null;
}

export const newChallenge = () => b64u(crypto.randomBytes(32));
export const ALG_PARAMS = [-7, -8, -257].map((alg) => ({ type: 'public-key', alg }));
