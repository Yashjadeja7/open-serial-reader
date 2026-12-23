// Checking seals and fingerprints (spec 6-permanence.md), with the browser's built-in cryptography. A
// seal says "the same person as before, and nothing changed on the way". It never says who that is.
//   - hashes: "sha256-<base64>" of a file's exact bytes; a mismatch means damaged or altered (3.1)
//   - signatures: novel.json.sig, made with the author's Ed25519 key from their profile (§4)
//   - pinning: the first key we accept for a novel id is remembered by its bytes; later signatures
//     must use a pinned key, unless the profile itself is signed by a pinned key, or by the recovery key
//     remembered from before (planned change, 4.3)
//   - no going back: never accept a copy older than one we've already seen (4.4)
// Same rules as the reference tools/lib/integrity.js, which uses Node's crypto instead.

const subtle = globalThis.crypto.subtle;

const toB64 = (bytes) => {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
};
const fromB64url = (s) => {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4);
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
};

export async function hash(bytes) {
  return 'sha256-' + toB64(new Uint8Array(await subtle.digest('SHA-256', bytes)));
}

// true = matches, false = doesn't, null = no hash to check.
export async function checkHash(bytes, expected) {
  if (!expected) return null;
  return (await hash(bytes)) === expected;
}

async function verifyEd25519(bytes, signatureB64url, publicKeyB64url) {
  try {
    const key = await subtle.importKey('raw', fromB64url(publicKeyB64url), { name: 'Ed25519' }, false, ['verify']);
    return await subtle.verify({ name: 'Ed25519' }, key, fromB64url(signatureB64url), bytes);
  } catch {
    return false;
  }
}

// Older browsers can't check this kind of signature at all. That is "can't check", never "changed".
// (RFC 8032's first test key.)
let able = null;
export const canCheckSeals = () =>
  (able ||= subtle.importKey('raw', fromB64url('11qYAYKxCrfVS_7TyWQHOg7hcvPapiMlrwIaaPcHURo'), { name: 'Ed25519' }, false, ['verify']).then(
    () => true,
    () => false,
  ));

// The spec's example novels are sealed with a key whose secret is printed in the spec, for practice.
// Anyone can make this seal, so it says nothing.
export const PRACTICE_KEY = 'icNHRSKhmU7MgP3YxnVxJjsWdh3zPnJIc0_YKMdDDO8';

// bytes: the signed file's exact bytes. sig: the parsed .sig file. profile + profileAddress: the
// author profile named in sig.key, as fetched. allowedProfiles: the novel's authors[].profile addresses.
// pinned: public keys already trusted for this novel id (or undefined the first time).
// Returns { ok, reason, publicKey, unknown, keyChanged }.
export async function verifySignature(bytes, sig, { profile, profileAddress, allowedProfiles = [], pinned }) {
  if (!sig || sig.kind !== 'signature') return { ok: false, reason: 'not-a-signature' };
  if (sig.algorithm !== 'ed25519') return { ok: false, unknown: true, reason: 'unknown-algorithm' }; // "can't check" is not "invalid" (4.6)
  const [profileUrl, keyId] = String(sig.key || '').split('#');
  if (!allowedProfiles.includes(profileUrl)) return { ok: false, reason: 'signer-not-an-author' };
  if (!profile) return { ok: false, unknown: true, reason: 'no-profile' }; // the author's page couldn't be reached
  if (profileAddress !== profileUrl) return { ok: false, reason: 'profile-mismatch' };
  const key = (profile.keys || []).find((k) => k.id === keyId);
  if (!key) return { ok: false, reason: 'key-missing' };
  if (key.type !== 'ed25519') return { ok: false, unknown: true, reason: 'unknown-key-type' };
  if (key.revoked) return { ok: false, reason: 'key-revoked' };
  if (!forSigning(key)) return { ok: false, reason: 'not-a-signing-key' }; // a recovery key never seals a novel (4.3)
  if (!(await canCheckSeals())) return { ok: false, unknown: true, reason: 'browser' };
  const fits = await verifyEd25519(bytes, sig.signature, key.public_key);
  if (pinned && pinned.length && !pinned.includes(key.public_key)) return { ok: false, keyChanged: true, reason: 'key-changed', publicKey: key.public_key, fits };
  if (!fits) return { ok: false, reason: 'signature-mismatch' };
  return { ok: true, publicKey: key.public_key };
}

const forSigning = (k) => !k.use || k.use === 'sign';

// The author changed their seal. May the app take the new one without asking (4.3)? Only when the
// profile's own signature was made with a key it already trusts for this author: a pinned one, or a
// recovery key remembered from before. Same rules as newKeysAccepted in the reference code.
// Returns { ok, keys, recovery }: what to pin from now on, and the recovery keys to remember.
export async function acceptedHandover(profileBytes, profileSig, profile, profileAddress, { pinned = [], recovery = [] } = {}) {
  if (!profile || !profileSig || profileSig.kind !== 'signature' || profileSig.algorithm !== 'ed25519') return { ok: false };
  if (String(profileSig.key || '').split('#')[0] !== profileAddress || !(await canCheckSeals())) return { ok: false };
  const signedBy = async (keys) => {
    for (const k of keys) if (await verifyEd25519(profileBytes, profileSig.signature, k)) return true;
    return false;
  };
  const byRecovery = await signedBy(recovery);
  if (!byRecovery && !(await signedBy(pinned))) return { ok: false };
  const live = (Array.isArray(profile.keys) ? profile.keys : []).filter((k) => k && k.type === 'ed25519' && !k.revoked);
  const spare = live.filter((k) => k.use === 'recovery').map((k) => k.public_key);
  // A thief with the main key must not be able to throw out the recovery key: only it can do that.
  return { ok: true, keys: live.filter(forSigning).map((k) => k.public_key), recovery: byRecovery ? spare : [...new Set([...recovery, ...spare])] };
}

// No going back in time (4.4).
export function isOlderThanSeen(data, newestSeen) {
  if (!newestSeen || !data.updated) return false;
  return Date.parse(data.updated) < Date.parse(newestSeen);
}
