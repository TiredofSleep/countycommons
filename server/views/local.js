// Who signed, by how much they showed about being local. A signer can share a ZIP
// code, a street address or a phone; it is saved with the signature in the identity
// store, locked, and checked on this server (server/lib/localcheck.js). Every petition shows the count at each level, always, and the
// list can be narrowed to one level. Counts under 20 at a checked level show as a
// range, so no one stands out (CLAUDE.md rule 2).
const { esc } = require('../lib/corpus');
const LC = require('../lib/localcheck');
const LEVELS = ['zip', 'street'];
const who = (q) => LEVELS.includes(q) ? q : null;

// The place a petition's signers should live, in words.
function placeOf(p) {
  if (wide(p)) return 'the county you signed from';
  const g = LC.geoidOf(p.tenant), c = g && require('./national').countyByGeoid(g);
  return c ? c.name : 'the county';
}
const range = (n) => n >= 20 ? n.toLocaleString('en-US') : n >= 10 ? '10 to 19' : n >= 5 ? '5 to 9' : n ? 'fewer than 5' : 'none yet';
const wide = (p) => p.level === 'national' || p.level === 'state';
// Levels that can be checked for this petition ("street" needs a street map of the
// county; state and national petitions check that the ZIP code fits the county).
function levels(p) {
  if (wide(p)) return ['zip'];
  const g = LC.geoidOf(p.tenant);
  return !LC.covers(g) ? [] : LC.hasStreets(g) ? LEVELS : ['zip'];
}
const NAME = { zip: 'ZIP code checked', street: 'Street address checked' };
const means = (p, k) => wide(p) ? 'gave a ZIP code that fits their county' : k === 'street' ? `gave a street address found in ${placeOf(p)}` : `gave a ZIP code in ${placeOf(p)}`;

const METHOD = 'We look up the ZIP code and the street in public U.S. Census files kept on our own server, so nothing is sent anywhere. What you share is saved with your signature, locked, and never shown on this site. Your street address is printed for officials only if you check that box. A match shows the address is real and in the right place. It does not prove who typed it, and it is not a check against the voter list. Checked counts under 20 are shown as a range, so no one stands out.';

// The optional details, for "share more" on a sign form and for adding later.
function details(f, place) {
  return `<p class="src" style="margin:0">Every box is optional. A ZIP code or street address in ${esc(place)} shows officials you’re local. It’s saved with your signature and never shown on this site. If you show your name or city, people can see that it passed the check.</p>
  <label>ZIP code<input name="zip" maxlength="10" inputmode="numeric" autocomplete="postal-code" style="${f};max-width:9em"></label>
  <label>Street address<input name="address" maxlength="120" autocomplete="street-address" style="${f}"></label>
  <label>Phone<input name="phone" type="tel" maxlength="25" autocomplete="tel" style="${f};max-width:14em"></label>`;
}
const check = (name, html) => `<label style="display:flex;gap:8px;align-items:flex-start"><input type="checkbox" name="${name}" value="1" style="margin-top:4px;flex:none"> <span>${html}</span></label>`;
const PAPER = '<span class="soft">(Papers they receive can become public records.)</span>';
const addrBox = () => check('deliver_address', `Put my name and street address on the copy handed to officials. ${PAPER}`);
function fields(f, place) {
  return `<fieldset style="border:1.5px solid var(--rule);padding:8px 12px 10px;margin:0;display:grid;gap:8px;min-width:0"><legend style="font-weight:600;padding:0 4px">Share more <span class="soft" style="font-weight:400">(optional)</span></legend>
  ${details(f, place)}
  ${addrBox()}</fieldset>`;
}
// Everything a sign form asks, in one place. A city or a name is enough.
// o: { f: input style, state: the state to start on, askState, towns: a datalist id, place, check: offer the local check }
function ask(o) {
  const { f } = o, S = require('../lib/signer');
  return `<p style="margin:0">Share as much or as little as you like. Your city and state is enough.</p>
  <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px">
  <label><b>Your city or town</b><input name="town" maxlength="60" ${o.towns ? `list="${o.towns}" ` : ''}autocomplete="address-level2" style="${f}"></label>
  ${o.askState === false ? '' : `<label><b>State</b><select name="home_state" autocomplete="address-level1" style="${f}"><option value="">Choose…</option>${S.states().map(x => `<option${x.name === o.state ? ' selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>`}</div>
  <label><b>Your name</b> <span class="soft">(optional)</span><input name="name" maxlength="60" autocomplete="name" style="${f}"></label>
  <fieldset style="border:0;padding:0;margin:0;display:grid;gap:6px;min-width:0"><legend style="font-weight:600;padding:0">What can we show on this page?</legend>
  ${check('show_place', 'My city and state')}
  ${check('show', 'My first name and last initial (like “Maria G.”)')}
  <span class="soft" style="font-size:13.5px">Leave both empty and you’re counted, but nothing about you is shown.</span></fieldset>
  <details style="border:1.5px solid var(--rule);padding:8px 12px"><summary style="cursor:pointer;font-weight:600">+ Share more to strengthen your signature <span class="soft" style="font-weight:400">(optional)</span></summary>
  <div style="display:grid;gap:9px;margin-top:8px">
  ${o.check === false ? '' : details(f, o.place)}
  <label>Email <span class="soft">(to hear the answer)</span><input name="email" type="email" maxlength="120" autocomplete="email" style="${f}"></label>
  ${check('deliver', `Put my name and city on the copy handed to officials. ${PAPER}`)}
  ${o.check === false ? '' : addrBox()}</div></details>
  <div style="position:absolute;left:-9999px" aria-hidden="true"><label>Leave this empty <input name="website" tabindex="-1" autocomplete="off"></label></div>`;
}
const askFor = (p, o) => ask(Object.assign({ place: placeOf(p), check: levels(p).length > 0 }, o));
const SMALL = '<p class="src" style="margin:0">Only what you check is shown. Your email, phone and address never are. Nothing is sold.</p>';

// After signing: what the check found, and a way to add an address later.
const SAID = {
  street: (w) => ['var(--sourced)', `✓ Your street address is in ${w}. Your signature now counts at the strongest level.`],
  zip: (w) => ['var(--sourced)', `✓ Your ZIP code is in ${w}, so your signature counts as “ZIP code checked.”`],
  outside: (w) => ['var(--dead)', `Saved with your signature. We didn’t find that ZIP code in ${w}, so it isn’t counted as local. PO box ZIP codes are often missing from the Census files; the ZIP code where you live works best.`],
  none: () => ['var(--dead)', 'Saved with your signature. To be counted as local, add a five-digit ZIP code too.'],
  saved: () => ['var(--sourced)', '✓ Saved with your signature.'],
  removed: () => ['var(--sourced)', '✓ Your address, ZIP code and phone are deleted. You’re still signed and counted.']
};
const saidBox = (status, w) => SAID[status] ? `<p style="margin:10px 0 0;border-left:3px solid ${SAID[status](w)[0]};padding-left:10px"><b>${esc(SAID[status](w)[1])}</b></p>` : '';
function after(p, { participant, status, action, back, from, f, dark }) {
  const l = levels(p); if (!l.length) return '';
  const mine = require('../tally').localLevel(participant, p.id), w = placeOf(p), note = saidBox(status, w);
  const NAMES = { address: 'street address', zip: 'ZIP code', phone: 'phone' };
  const has = participant ? require('../identity').sharedFields(participant).map(k => NAMES[k]) : [];
  const hidden = `${back ? `<input type="hidden" name="back" value="${esc(back)}">` : ''}${from ? `<input type="hidden" name="from" value="${esc(from)}">` : ''}`;
  const kept = has.length ? `<form method="post" action="${esc(action)}" style="margin-top:10px">${hidden}<input type="hidden" name="remove" value="1"><span class="src">Saved with your signature: ${esc(has.join(', '))}.</span> <button type="submit" style="font:inherit;background:none;border:0;padding:6px 0;color:inherit;text-decoration:underline;cursor:pointer">Delete it</button></form>` : '';
  if (mine === l[l.length - 1]) return note + kept;
  const missed = mine === 'zip' && status === 'zip';
  return `${note}${kept}<form method="post" action="${esc(action)}" style="display:grid;gap:9px;max-width:520px;margin-top:12px">
  ${hidden}
  ${missed ? '<p style="margin:0">Add a street address to count at the strongest level. If you gave one already, we didn’t find that street, so check the spelling. New and rural roads can be missing from the map.</p>' : ''}
  ${fields(f, w)}
  <button type="submit" style="justify-self:start;${dark};border:0;cursor:pointer">Add it to my signature</button></form>`;
}

// The count at every level, each a link that narrows the list.
function counts(p, { here, who: at, print }) {
  const l = levels(p); if (!l.length || !p.support) return '';
  const T = require('../tally').localTally(p.id);
  const tab = (key, label, n) => { const on = (at || null) === key; return `<a href="${esc(here)}${key ? (here.includes('?') ? '&' : '?') + 'who=' + key : ''}#signers" ${on ? 'aria-current="true"' : ''} style="display:block;padding:9px 13px;border:1.5px solid var(--ink);text-decoration:none;${on ? 'background:var(--ink);color:var(--paper)' : 'background:var(--card);color:var(--ink)'}"><span style="display:block;font-size:13.5px">${label}</span><b style="font-size:18px">${n}</b></a>`; };
  return `<div id="signers" style="margin:14px 0 0"><b>Show signers by proof they’re local</b>
<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:6px">${tab(null, 'Everyone', p.support.toLocaleString('en-US'))}${l.map(k => tab(k, NAME[k], range(T[k]))).join('')}</div>
${at ? `<p style="margin:8px 0 0">Showing people who ${esc(means(p, at))}.${print ? ` <a href="${esc(print)}${print.includes('?') ? '&' : '?'}who=${at}">Print this list →</a>` : ''}</p>` : ''}
<details style="margin-top:6px"><summary class="src" style="cursor:pointer;text-decoration:underline">How we check</summary><p class="src" style="max-width:none;margin:4px 0 0">${METHOD}</p></details></div>`;
}
// The petition with its shown names narrowed to one level.
function narrow(p, at) {
  if (!at || !levels(p).includes(at)) return p;
  return Object.assign({}, p, { names: require('../tally').localTally(p.id).names[at], narrowed: at });
}
// The same counts for paper: no colors, no links.
function printed(p) {
  const l = levels(p); if (!l.length || !p.support) return '';
  const T = require('../tally').localTally(p.id), w = placeOf(p);
  return `<table style="margin:8px 0 4px"><tbody><tr><td>Everyone who signed</td><td style="text-align:right"><b>${p.support.toLocaleString('en-US')}</b></td></tr>${l.map(k => `<tr><td>Of those, ${esc(means(p, k))}</td><td style="text-align:right"><b>${range(T[k])}</b></td></tr>`).join('')}</tbody></table>
<p style="font-size:12px;margin:2px 0 8px">How this was checked: each ZIP code or address was looked up in public U.S. Census files. A match shows it is real and in ${esc(w === 'the county you signed from' ? 'the county the person signed from' : w)}. It does not prove who typed it, and it is not a check against the voter list. Checked counts under 20 are shown as a range.</p>`;
}
// One sentence for letters and stamps; nothing to say until someone is checked.
function sentence(p) {
  if (!p || !levels(p).length) return '';
  const T = require('../tally').localTally(p.id), k = levels(p).slice().reverse().find(x => T[x]);
  return k ? ` Of those, ${range(T[k])} ${means(p, k)}, checked against Census files.` : '';
}

module.exports = { ask, askFor, SMALL, fields, saidBox, after, counts, narrow, printed, sentence, who, levels, range, placeOf, NAME };
