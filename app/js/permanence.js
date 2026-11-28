// Checking that files are genuine (spec 6-permanence.md), with the browser's built-in cryptography.
//   - hashes: "sha256-<base64>" of a file's exact bytes; a mismatch means damaged or altered (3.1)
//   - signatures: novel.json.sig, made with the author's Ed25519 key from their profile (§4)
//   - pinning: the first key we accept for a novel id is remembered by its bytes; later signatures
//     must use a pinned key, unless the profile itself is signed by a pinned key (planned change, 4.3)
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

// bytes: the signed file's exact bytes. sig: the parsed .sig file. profile + profileAddress: the
// author profile named in sig.key, as fetched. allowedProfiles: the novel's authors[].profile addresses.
// pinned: public keys already trusted for this novel id (or undefined the first time).
// Returns { ok, reason, publicKey, unknown, keyChanged }.
export async function verifySignature(bytes, sig, { profile, profileAddress, allowedProfiles = [], pinned }) {
  if (!sig || sig.kind !== 'signature') return { ok: false, reason: 'not-a-signature' };
  if (sig.algorithm !== 'ed25519') return { ok: false, unknown: true, reason: 'unknown-algorithm' }; // "can't check" is not "invalid" (4.6)
  const [profileUrl, keyId] = String(sig.key || '').split('#');
  if (!allowedProfiles.includes(profileUrl)) return { ok: false, reason: 'signer-not-an-author' };
  if (!profile || profileAddress !== profileUrl) return { ok: false, reason: 'profile-mismatch' };
  const key = (profile.keys || []).find((k) => k.id === keyId);
  if (!key) return { ok: false, reason: 'key-missing' };
  if (key.type !== 'ed25519') return { ok: false, unknown: true, reason: 'unknown-key-type' };
  if (key.revoked) return { ok: false, reason: 'key-revoked' };
  if (pinned && pinned.length && !pinned.includes(key.public_key)) return { ok: false, keyChanged: true, reason: 'key-changed' };
  if (!(await verifyEd25519(bytes, sig.signature, key.public_key))) return { ok: false, reason: 'signature-mismatch' };
  return { ok: true, publicKey: key.public_key };
}

// Planned key change (4.3): a profile signed by a pinned key may add new keys; pin those too.
export async function keysFromSignedProfile(profileBytes, profileSig, profile, profileAddress, pinned) {
  if (!pinned || !pinned.length) return pinned || [];
  const check = await verifySignature(profileBytes, profileSig, { profile, profileAddress, allowedProfiles: [profileAddress], pinned });
  if (!check.ok) return pinned;
  const fresh = (profile.keys || []).filter((k) => k.type === 'ed25519' && !k.revoked).map((k) => k.public_key);
  return [...new Set([...pinned, ...fresh])];
}

// No going back in time (4.4).
export function isOlderThanSeen(data, newestSeen) {
  if (!newestSeen || !data.updated) return false;
  return Date.parse(data.updated) < Date.parse(newestSeen);
}
