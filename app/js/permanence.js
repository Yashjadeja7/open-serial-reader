// Checking seals and fingerprints (spec 6-permanence.md), with the browser's built-in cryptography. A
// seal says "the same person as before, and nothing changed on the way". It never says who that is.
//   - hashes: "sha256-<base64>" of a file's exact bytes; a mismatch means damaged or altered (3.1)
//   - signatures: novel.json.sig, made with the author's Ed25519 key from their profile (§4)
//   - pinning: the first key we accept for a novel is remembered; later signatures must use a remembered
//     key, unless the author's profile itself is signed with one and names a new key (4.3.1)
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

const forSigning = (k) => !k.use || k.use === 'sign';
const readable = (sig) => Boolean(sig && sig.kind === 'signature' && sig.algorithm === 'ed25519');

// The key this app remembers for the novel that made this seal, or null. When there is one, nothing else
// is needed: not the author's page, which may be gone or in other hands by now (4.2, step 2).
export async function rememberedKeyFor(bytes, sig, pinned) {
  if (!readable(sig) || !pinned || !pinned.length || !(await canCheckSeals())) return null;
  for (const k of pinned) if (await verifyEd25519(bytes, sig.signature, k)) return k;
  return null;
}

// Checks a seal in the order of 4.2. bytes: the signed file's exact bytes. sig: the parsed .sig file.
// profile + profileAddress: the author profile named in sig.key, as fetched. allowedProfiles: the novel's
// authors[].profile addresses. pinned: the keys remembered for this novel (none the first time).
// Returns { ok, reason, publicKey, unknown, keyChanged }.
export async function verifySignature(bytes, sig, { profile, profileAddress, allowedProfiles = [], pinned }) {
  if (!sig || sig.kind !== 'signature') return { ok: false, reason: 'not-a-signature' };
  if (sig.algorithm !== 'ed25519') return { ok: false, unknown: true, reason: 'unknown-algorithm' }; // "can't check" is not "invalid" (4.6)
  if (!(await canCheckSeals())) return { ok: false, unknown: true, reason: 'browser' };
  const remembered = await rememberedKeyFor(bytes, sig, pinned);
  if (remembered) return { ok: true, publicKey: remembered };
  const [profileUrl, keyId] = String(sig.key || '').split('#');
  if (!allowedProfiles.includes(profileUrl)) return { ok: false, reason: 'signer-not-an-author' };
  if (!profile) return { ok: false, unknown: true, reason: 'no-profile' }; // the author's page couldn't be reached
  if (profileAddress !== profileUrl) return { ok: false, reason: 'profile-mismatch' };
  const key = (Array.isArray(profile.keys) ? profile.keys : []).find((k) => k && k.id === keyId);
  if (!key) return { ok: false, reason: 'key-missing' };
  if (key.type !== 'ed25519') return { ok: false, unknown: true, reason: 'unknown-key-type' };
  if (!(await verifyEd25519(bytes, sig.signature, key.public_key))) return { ok: false, reason: 'signature-mismatch' };
  if (key.revoked) return { ok: false, reason: 'key-revoked' }; // never trusted for the first time
  if (!forSigning(key)) return { ok: false, reason: 'not-a-signing-key' };
  if (pinned && pinned.length) return { ok: false, keyChanged: true, reason: 'key-changed', publicKey: key.public_key };
  return { ok: true, publicKey: key.public_key };
}

// The author changed keys. May the app take the new ones without asking (4.3.1)? Only when the profile's own
// signature was made with a key it already remembers for this author, and the profile isn't an old one sent
// again (4.4). Same rules as newKeysAccepted in the reference code. Returns { ok, keys }.
export async function newKeysAccepted(profileBytes, sig, profile, profileAddress, { pinned = [], newest } = {}) {
  if (!profile || !readable(sig) || String(sig.key || '').split('#')[0] !== profileAddress) return { ok: false };
  if (newest && !(Date.parse(profile.updated) >= Date.parse(newest))) return { ok: false };
  if (!(await rememberedKeyFor(profileBytes, sig, pinned))) return { ok: false };
  const keys = (Array.isArray(profile.keys) ? profile.keys : []).filter((k) => k && k.type === 'ed25519' && !k.revoked && forSigning(k)).map((k) => k.public_key);
  return keys.length ? { ok: true, keys } : { ok: false };
}

// No going back in time (4.4).
export function isOlderThanSeen(data, newestSeen) {
  if (!newestSeen || !data.updated) return false;
  return Date.parse(data.updated) < Date.parse(newestSeen);
}
// What to remember as the newest: a date more than a day ahead is a wrong clock, or a trick to block updates.
export const newestSeen = (data, now = Date.now()) => (typeof data.updated === 'string' && Date.parse(data.updated) <= now + 86400000 ? data.updated : undefined);
