// Passkeys im Browser (Face ID, Touch ID, Windows Hello): Optionen vom Server in das Format der WebAuthn-Schnittstelle
// bringen und die Antwort des Geräts für den Server verpacken (Binärdaten als base64url). Prüfen tut accounts.js/passkeys.js.
const HDR = { 'Content-Type': 'application/json', 'X-FV': '1' };

const b64u = (buf) => {
  const bytes = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const fromB64u = (s) => Uint8Array.from(atob(String(s).replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (String(s).length % 4)) % 4)), (c) => c.charCodeAt(0));

/** Kann dieser Browser Passkeys? */
export const passkeySupported = () => typeof window.PublicKeyCredential === 'function' && !!navigator.credentials?.get;

/** Hat das Gerät selbst eine Entsperrung (Face ID, Touch ID, Windows Hello)? */
export async function platformPasskey() {
  try {
    return passkeySupported() && (await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable());
  } catch {
    return false;
  }
}

async function post(path, body) {
  const r = await fetch('/api/auth/' + path, { method: 'POST', headers: HDR, body: JSON.stringify(body || {}) });
  const data = await r.json().catch(() => ({}));
  return { ok: r.ok, status: r.status, data };
}

/** Optionen zum Anmelden holen (vorab, damit der Tipp gleich das Gerät fragen kann – Safari verlangt das). */
export async function loginOptions() {
  const r = await post('passkey/options');
  if (!r.ok) throw Object.assign(new Error(r.data.error || 'Server error'), { code: r.data.code, status: r.status });
  return r.data.publicKey;
}

/** Mit Passkey anmelden. Liefert die Antwort des Servers { ok, status, data }. */
export async function passkeyLogin(publicKey) {
  const cred = await navigator.credentials.get({
    publicKey: {
      ...publicKey,
      challenge: fromB64u(publicKey.challenge),
      allowCredentials: (publicKey.allowCredentials || []).map((c) => ({ ...c, id: fromB64u(c.id) })),
    },
  });
  const r = cred.response;
  return post('passkey/login', {
    credential: {
      id: cred.id,
      rawId: b64u(cred.rawId),
      type: cred.type,
      response: {
        clientDataJSON: b64u(r.clientDataJSON),
        authenticatorData: b64u(r.authenticatorData),
        signature: b64u(r.signature),
        userHandle: r.userHandle ? b64u(r.userHandle) : null,
      },
    },
  });
}

/** Optionen zum Einrichten (braucht das Passwort des Kontos). */
export const registerOptions = (password) => post('passkey/register-options', { password });

/** Passkey auf diesem Gerät anlegen und beim Server speichern. */
export async function passkeyRegister(publicKey, name) {
  const cred = await navigator.credentials.create({
    publicKey: {
      ...publicKey,
      challenge: fromB64u(publicKey.challenge),
      user: { ...publicKey.user, id: fromB64u(publicKey.user.id) },
      excludeCredentials: (publicKey.excludeCredentials || []).map((c) => ({ ...c, id: fromB64u(c.id) })),
    },
  });
  const r = cred.response;
  return post('passkey/register', {
    name,
    credential: {
      id: cred.id,
      rawId: b64u(cred.rawId),
      type: cred.type,
      response: {
        clientDataJSON: b64u(r.clientDataJSON),
        attestationObject: b64u(r.attestationObject),
        transports: typeof r.getTransports === 'function' ? r.getTransports() : [],
      },
    },
  });
}

export async function passkeyList() {
  const r = await fetch('/api/auth/passkeys', { headers: { 'X-FV': '1' } });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return (await r.json()).passkeys || [];
}
export const passkeyDelete = (id) => post('passkey/delete', { id });

/** Name für den neuen Passkey: Gerät erkennen (iPhone, iPad, Mac, Windows …). */
export function deviceName() {
  const ua = navigator.userAgent;
  if (/iPhone/.test(ua)) return 'iPhone';
  if (/iPad/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) return 'iPad';
  if (/Mac/.test(ua)) return 'Mac';
  if (/Android/.test(ua)) return 'Android';
  if (/Windows/.test(ua)) return 'Windows';
  return 'Passkey';
}
