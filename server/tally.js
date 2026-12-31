// The counting house — and the ONLY module allowed to see both stores at
// once (CLAUDE.md rule 1). Votes (civic) and registrations (identity) join
// here, in memory, at tally time; the join is never persisted, logged, or
// rendered. One purpose: the one-person-one-voice rule. When registered
// votes share an email or a phone, only the newest survives the count —
// double votes clear themselves the moment the tally is computed.
//
// What renders is aggregate only, plus one honest number: how many
// duplicates were collapsed. Never which ones, never whose.

const fs = require('fs');
const path = require('path');

const VOTES = path.join(__dirname, '..', 'data', 'civic-votes.json');
const IDENTS = path.join(__dirname, '..', 'data', 'identity-registrations.json');

// Reserved for the verified tiers (M5): small verified counts render as
// ranges. Tier 0 counts are anonymous and display exactly, instantly.
const FLOOR = 20;

function loadJson(p, fallback) {
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); }
  catch (e) { return fallback; }
}

const normEmail = e => String(e || '').trim().toLowerCase();
const normPhone = p => String(p || '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');

function tally(issue) {
  const votes = loadJson(VOTES, { votes: {} }).votes[issue] || {};
  const regs = loadJson(IDENTS, { registrations: {} }).registrations || {};

  // Oldest-first, so a later vote from the same registered person takes the
  // contact key and knocks the earlier vote out — last voice wins, same as
  // within a sitting.
  const entries = Object.entries(votes)
    .sort((a, b) => String(a[1].cast_at).localeCompare(String(b[1].cast_at)));
  const keep = new Map(entries);
  const owner = new Map();
  let removed = 0;
  for (const [part, v] of entries) {
    const r = regs[part] || {};
    const keys = [];
    if (normEmail(r.email)) keys.push('e:' + normEmail(r.email));
    if (normPhone(r.phone)) keys.push('p:' + normPhone(r.phone));
    for (const key of keys) {
      const prev = owner.get(key);
      if (prev && prev !== part && keep.has(prev)) { keep.delete(prev); removed++; }
      owner.set(key, part);
    }
  }

  const counts = { yes: 0, no: 0, skip: 0 };
  const connections = { resident: 0, 'works-here': 0, 'family-here': 0, elsewhere: 0, unsaid: 0 };
  for (const v of keep.values()) {
    counts[v.value]++;
    connections[connections[v.connection] !== undefined ? v.connection : 'unsaid']++;
  }
  return { total: keep.size, floor: FLOOR, counts, connections, duplicates_removed: removed };
}

// The copy of a petition handed to officials. Joins signatures (civic store)
// with what signers volunteered (identity store) in memory, here and only
// here, for the host's printable packet — never stored, logged or shown on a
// public page. Duplicates collapse the same way as votes (same email or phone,
// or the same name and town); a name appears only when its signer checked
// "put my name on the copy delivered to officials", and a street address only when
// they checked the box for that too.
const PRIORITIES = path.join(__dirname, '..', 'data', 'priorities.json');
function petitionPacket(id) {
  const p = (loadJson(PRIORITIES, { priorities: {} }).priorities || {})[id];
  if (!p) return null;
  const regs = loadJson(IDENTS, { registrations: {} }).registrations || {};
  const here = scopeOf(p), local = { zip: 0, street: 0 }, { shared } = require('./identity');
  const seen = new Set(); const byTown = {}; const names = []; let total = 0, removed = 0;
  const entries = Object.entries(p.supporters || {}).sort((a, b) => String(a[1].at).localeCompare(String(b[1].at)));
  for (const [part, s] of entries) {
    const r = regs[part] || {};
    const keys = [];
    if (normEmail(r.email)) keys.push('e:' + normEmail(r.email));
    const own = shared(r), phone = normPhone(own.phone || r.phone);
    if (phone) keys.push('p:' + phone);
    if (r.name && s.town) keys.push('n:' + String(r.name).trim().toLowerCase() + '|' + String(s.town).trim().toLowerCase());
    const l = r.local && here(r.local.geoid) ? r.local : null;
    if (l && l.code) keys.push('a:' + l.code);
    if (keys.some(k => seen.has(k))) { removed++; continue; }
    keys.forEach(k => seen.add(k));
    total++;
    if (l) { local.zip++; if (l.how === 'street') local.street++; }
    const town = s.town || 'Town not given';
    byTown[town] = (byTown[town] || 0) + 1;
    if ((s.deliver || s.deliver_address) && r.name) names.push({ name: String(r.name).trim(), town: [s.town, s.state].filter(Boolean).join(', '), address: s.deliver_address && own.address ? own.address + (own.zip ? ', ' + own.zip : '') : '', local: l ? l.how : null });
  }
  names.sort((a, b) => a.town.localeCompare(b.town) || a.name.localeCompare(b.name));
  return { id, total, duplicates_removed: removed, by_town: Object.entries(byTown).sort((a, b) => b[1] - a[1]), names, local };
}

// How many of a petition's signers showed they live there, and the names of those
// who chose to be named. Signatures and local checks join here, in memory; the
// result is counts per level plus names already public by choice. The registrations
// are re-read only when the file changes.
let IDS = { at: 0, regs: {} };
function registrations() {
  try { const at = fs.statSync(IDENTS).mtimeMs; if (at !== IDS.at) IDS = { at, regs: loadJson(IDENTS, {}).registrations || {} }; } catch (e) { IDS = { at: 0, regs: {} }; }
  return IDS.regs;
}
// Which counties count as local: the petition's county, any in its state, or all.
function scopeOf(p) {
  const level = p.level || p.target || 'county', LC = require('./lib/localcheck');
  if (level === 'national') return () => true;
  if (level === 'state') { const S = require('../data/national/counties.json').counties, NV = require('./views/national'); const c = S.find(x => NV.stateName(x.st) === p.state); return (g) => !!c && g.slice(0, 2) === c.geoid.slice(0, 2); }
  const home = LC.geoidOf(p.tenant); return (g) => !!home && g === home;
}
function localTally(id) {
  const P = require('./priorities'), p = P.get(id), out = { zip: 0, street: 0, names: { zip: [], street: [] } };
  if (!p) return out;
  const regs = registrations(), here = scopeOf(p), seen = new Set();
  for (const [part, s] of Object.entries(p.supporters || {})) {
    const l = (regs[part] || {}).local; if (!l || !here(l.geoid)) continue;
    if (l.code) { if (seen.has(l.code)) continue; seen.add(l.code); }
    for (const k of l.how === 'street' ? ['zip', 'street'] : ['zip']) { out[k]++; out.names[k].push(s); }
  }
  for (const k of ['zip', 'street']) out.names[k] = P.shownList(out.names[k]);
  return out;
}
// The level one signer reached on one petition, for their own page only.
function localLevel(participant, id) {
  const p = participant && require('./priorities').get(id), l = p && (registrations()[participant] || {}).local;
  return l && scopeOf(p)(l.geoid) ? l.how : null;
}

module.exports = { tally, petitionPacket, localTally, localLevel, FLOOR };
