// How residents can formally ask for change, by state: the county and city
// governing bodies, how local laws are made, the right (or not) to speak at
// meetings, notice rules, and local initiative law. Every fact is checked
// against the statute or an official source before a state is turned on
// (config/civic-law.json); states not listed get general guidance only.
const fs = require('fs');
const path = require('path');
const { esc } = require('./corpus');
const F = path.join(__dirname, '..', '..', 'config', 'civic-law.json');

let C = { m: 0, d: null };
function law(st) {
  try { const m = fs.statSync(F).mtimeMs; if (m !== C.m) C = { m, d: JSON.parse(fs.readFileSync(F, 'utf8')) }; } catch (e) { return null; }
  return (C.d.states || {})[st] || null;
}

// Does the county act by ordinance or by order here? (Texas counties act by order.)
const acts = (st) => { const L = law(st); const a = L && L.county && L.county.acts; return ['order', 'resolution', 'local law'].includes(a) ? a : 'ordinance'; };

// A cite list only when the text doesn't already carry its cites inline, like "(RCW 42.30.240)".
const cite = (x, text) => x && !/\([^)]*\d[^)]*\)/.test(String(text || '')) ? ` <span class="soft">(${esc(x)})</span>` : '';

// The box: "The rules in <State>", every fact with its source.
function box(st, stateName, opts) {
  const L = law(st);
  const o = opts || {};
  if (!L) return `<div class="issue" style="display:block;border-left:3px solid var(--partial)"><b>The rules in ${esc(stateName)}</b><p class="src" style="margin:4px 0 0;max-width:none">We haven’t finished checking ${esc(stateName)}’s laws on local government yet, so these documents use general wording. Your county or city clerk can tell you the local procedure. <a href="/us/build">Help us check it →</a></p></div>`;
  const li = (h, t) => t ? `<li style="margin:0 0 6px"><b>${h}:</b> ${t}</li>` : '';
  const k = L.county || {}, ci = L.city || {};
  return `<div class="issue" style="display:block;border-left:3px solid var(--sourced)"><b>The rules in ${esc(stateName)}</b>
<ul style="margin:6px 0 0;padding-left:18px">
${k.none ? li('Counties', esc(k.text || 'No county government.')) : ''}${k.none ? '' : li('Counties', `${esc(k.lawmaking || '')}${k.introduce ? ' ' + esc(k.introduce) : ''}${cite((k.cites || []).join('; '), (k.lawmaking || '') + (k.introduce || ''))}`)}
${o.city === false ? '' : ci.none ? li('Cities', esc(ci.text || 'No separate city governments.')) : li('Cities', `${esc(ci.lawmaking || '')}${ci.introduce ? ' ' + esc(ci.introduce) : ''}${cite((ci.cites || []).join('; '), (ci.lawmaking || '') + (ci.introduce || ''))}`)}
${L.comment ? li('Speaking at meetings', `${esc(L.comment.text)}${cite(L.comment.cite, L.comment.text)}`) : ''}
${L.notice ? li('Meeting notice', `${esc(L.notice.text)}${cite(L.notice.cite, L.notice.text)}`) : ''}
${L.petition_answer ? li('Answers to petitions', `${esc(L.petition_answer.text)}${cite(L.petition_answer.cite, L.petition_answer.text)}`) : ''}
${L.initiative ? li('Ballot initiatives (facts only)', `${esc([L.initiative.county, L.initiative.city].filter(Boolean).join(' '))}${cite(L.initiative.cite, [L.initiative.county, L.initiative.city].join(' '))} County Commons doesn’t run or take sides on ballot measures.`) : ''}
${L.legislators ? li('Your state legislators', [L.legislators, ...(L.legislators.also || [])].map(x => `<a href="${esc(x.url)}" rel="noopener">${esc(x.label || 'Find yours')}</a>`).join(' · ')) : ''}
</ul>
<p class="src" style="margin:6px 0 0;max-width:none">Checked against ${(L.sources || []).map(s => `<a href="${esc(s.url)}" rel="noopener">${esc(s.label)}</a>`).join(', ') || 'state law'}. General information, not legal advice.</p></div>`;
}

// Dated legislative deadlines still ahead (config/deadlines.json), soonest first.
let DL = { m: 0, d: null };
function upcoming(st, days) {
  const f = path.join(__dirname, '..', '..', 'config', 'deadlines.json');
  try { const m = fs.statSync(f).mtimeMs; if (m !== DL.m) DL = { m, d: JSON.parse(fs.readFileSync(f, 'utf8')) }; } catch (e) { return []; }
  const today = new Date().toISOString().slice(0, 10), end = new Date(Date.now() + (days || 120) * 864e5).toISOString().slice(0, 10);
  return (DL.d.items || []).filter(x => (!st || x.st === st) && x.date >= today && x.date <= end).sort((a, b) => a.date.localeCompare(b.date));
}
const when = (d) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
function comingUp(st, days) {
  const xs = upcoming(st, days); if (!xs.length) return '';
  return `<div class="issue" style="display:block;border-left:3px solid var(--accent)"><b>Coming up</b><ul style="margin:4px 0 0;padding-left:18px">${xs.map(x => `<li style="margin:0 0 4px"><b>${esc(when(x.date))}:</b> ${esc(x.text)} <a class="soft" href="${esc(x.url)}" rel="noopener" style="font-size:13px">(${esc(x.label)})</a></li>`).join('')}</ul></div>`;
}

module.exports = { law, acts, box, upcoming, comingUp };
