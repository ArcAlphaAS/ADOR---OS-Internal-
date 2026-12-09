// Face ID / Touch ID para desbloquear la pantalla de reposo (WebAuthn local).
// Qué es y qué no: pide la verificación biométrica del dispositivo antes de volver a la app tras una
// ausencia. Protege la pantalla de alguien que toma tu teléfono desbloqueado y la deja abierta; NO
// reemplaza el inicio de sesión (la sesión sigue siendo la de Firebase) ni se verifica en un servidor.
const key = (uid) => `ador_facelock_${uid}`

const toBytes = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
const toB64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)))
const rand = (n = 32) => crypto.getRandomValues(new Uint8Array(n))

export async function faceLockSupported() {
  try {
    if (!window.PublicKeyCredential || !navigator.credentials?.create) return false
    return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()
  } catch {
    return false
  }
}

export function faceLockOn(uid) {
  try {
    return Boolean(uid && localStorage.getItem(key(uid)))
  } catch {
    return false
  }
}

export function disableFaceLock(uid) {
  try {
    localStorage.removeItem(key(uid))
  } catch { /* nada que quitar */ }
}

// Registra la biometría de este dispositivo (pide Face ID una vez). Devuelve true si quedó activa.
export async function enableFaceLock(uid, label) {
  try {
    const cred = await navigator.credentials.create({
      publicKey: {
        challenge: rand(),
        rp: { name: 'ADOR OS' },
        user: { id: new TextEncoder().encode(uid).slice(0, 64), name: label || 'ADOR OS', displayName: label || 'ADOR OS' },
        pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
        authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'discouraged' },
        timeout: 60000,
        attestation: 'none',
      },
    })
    if (!cred) return false
    localStorage.setItem(key(uid), toB64(cred.rawId))
    return true
  } catch {
    return false
  }
}

// Pide Face ID. true = verificado.
export async function verifyFaceLock(uid) {
  try {
    const id = localStorage.getItem(key(uid))
    if (!id) return true
    const res = await navigator.credentials.get({
      publicKey: {
        challenge: rand(),
        allowCredentials: [{ type: 'public-key', id: toBytes(id) }],
        userVerification: 'required',
        timeout: 60000,
      },
    })
    return Boolean(res)
  } catch {
    return false
  }
}
