// "The same host" (core 13.1.6): what one author controls. Usually a whole website. A service that many
// authors share gives each one a folder that starts with @ (https://host.example/@rhea/), and there only
// that folder counts: otherwise a neighbour could make an "unlock link" for somebody else's novel.
//
// Like homeOf in the spec repo (tools/lib/rules.js), and stricter in one way: some servers read //@rhea/,
// /%2F@rhea/ or /x/..%2F@rhea/ as /@rhea/, so those count as her folder too.

export function homeOf(address) {
  let u;
  try {
    u = new URL(address);
  } catch {
    return null;
  }
  let path = u.pathname;
  try {
    path = decodeURIComponent(path);
  } catch {
    /* odd characters: take it as it is */
  }
  const steps = [];
  for (const s of path.split(/[\\/]+/)) {
    if (s === '..') steps.pop();
    else if (s && s !== '.') steps.push(s);
  }
  const first = steps[0] || '';
  return first.length > 1 && first.startsWith('@') ? `${u.origin}/${first.toLowerCase()}` : u.origin;
}

export function sameHost(a, b) {
  const x = homeOf(a);
  return x !== null && x !== 'null' && x === homeOf(b);
}
