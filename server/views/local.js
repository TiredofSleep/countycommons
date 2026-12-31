// Who signed, by how much they showed about being local. A signer can add a ZIP
// code or a street address; it is checked on this server (server/lib/localcheck.js),
// then thrown away. Every petition shows the count at each level, always, and the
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

const METHOD = 'We look up the ZIP code and the street in public U.S. Census files kept on our own server. The address is never shown, sent anywhere or kept. We keep only whether it matched, and a scrambled code so the same person isn’t counted twice. A match shows the address is real and in the right place. It does not prove who typed it, and it is not a check against the voter list. Checked counts under 20 are shown as a range, so no one stands out.';

// The two optional boxes on every sign form.
function fields(f, place, streets) {
  return `<fieldset style="border:1.5px solid var(--rule);padding:8px 12px 10px;margin:0;display:grid;gap:8px;min-width:0"><legend style="font-weight:600;padding:0 4px">Show you’re local <span class="soft" style="font-weight:400">(optional)</span></legend>
  <p class="src" style="margin:0">This helps show that signers live here. We check that it’s in ${esc(place)}, then throw it away. It’s never shown, shared or kept. If you show your name, people can see that it passed the check.</p>
  ${streets === false ? '' : `<label>Street address<input name="address" maxlength="120" autocomplete="street-address" style="${f}"></label>`}
  <label>ZIP code<input name="zip" maxlength="10" inputmode="numeric" autocomplete="postal-code" style="${f};max-width:9em"></label></fieldset>`;
}
const fieldsFor = (p, f, place) => { const l = levels(p); return l.length ? fields(f, place || placeOf(p), l.includes('street')) : ''; };

// After signing: what the check found, and a way to add an address later.
const SAID = {
  street: (w) => ['var(--sourced)', `✓ Your street address is in ${w}. Your signature now counts at the strongest level.`],
  zip: (w) => ['var(--sourced)', `✓ Your ZIP code is in ${w}, so your signature counts as “ZIP code checked.”`],
  outside: (w) => ['var(--dead)', `We didn’t find that ZIP code in ${w}. You’re still signed and counted. PO box ZIP codes are often missing from the Census files; the ZIP code where you live works best.`],
  none: () => ['var(--dead)', 'We couldn’t read that. Please add a five-digit ZIP code. You’re still signed and counted.']
};
const saidBox = (status, w) => SAID[status] ? `<p style="margin:10px 0 0;border-left:3px solid ${SAID[status](w)[0]};padding-left:10px"><b>${esc(SAID[status](w)[1])}</b></p>` : '';
function after(p, { participant, status, action, back, from, f, dark }) {
  const l = levels(p); if (!l.length) return '';
  const mine = require('../tally').localLevel(participant, p.id), w = placeOf(p), note = saidBox(status, w);
  if (mine === l[l.length - 1]) return note;
  const missed = mine === 'zip' && status === 'zip';
  return `${note}<form method="post" action="${esc(action)}" style="display:grid;gap:9px;max-width:520px;margin-top:12px">
  ${back ? `<input type="hidden" name="back" value="${esc(back)}">` : ''}${from ? `<input type="hidden" name="from" value="${esc(from)}">` : ''}
  ${missed ? '<p style="margin:0">Add a street address to count at the strongest level. If you gave one already, we didn’t find that street, so check the spelling. New and rural roads can be missing from the map.</p>' : ''}
  ${fields(f, w, l.includes('street'))}
  <button type="submit" style="justify-self:start;${dark};border:0;cursor:pointer">Make my signature count as local</button></form>`;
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
<p style="font-size:12px;margin:2px 0 8px">How this was checked: each ZIP code or address was looked up in public U.S. Census files, then thrown away. A match shows it is real and in ${esc(w === 'the county you signed from' ? 'the county the person signed from' : w)}. It does not prove who typed it, and it is not a check against the voter list. Checked counts under 20 are shown as a range.</p>`;
}
// One sentence for letters and stamps; nothing to say until someone is checked.
function sentence(p) {
  if (!p || !levels(p).length) return '';
  const T = require('../tally').localTally(p.id), k = levels(p).slice().reverse().find(x => T[x]);
  return k ? ` Of those, ${range(T[k])} ${means(p, k)}, checked against Census files.` : '';
}

module.exports = { fields, fieldsFor, saidBox, after, counts, narrow, printed, sentence, who, levels, range, placeOf, NAME };
