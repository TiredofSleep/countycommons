// Facts about one county from its own records that national data misses
// (config/county-notes.json), shown near the top of the county page.
const fs = require('fs');
const path = require('path');
const { esc } = require('./corpus');
const F = path.join(__dirname, '..', '..', 'config', 'county-notes.json');

let C = { m: 0, d: {} };
function get(geoid) {
  try { const m = fs.statSync(F).mtimeMs; if (m !== C.m) C = { m, d: JSON.parse(fs.readFileSync(F, 'utf8')) }; } catch (e) { return null; }
  return C.d[geoid] || null;
}

// A paragraph may carry a last day ({ text, until }): a meeting date disappears once it has passed.
const live = (ps) => ps.filter(p => typeof p === 'string' || !p.until || p.until >= new Date(Date.now() - 6 * 3600e3).toISOString().slice(0, 10)).map(p => p.text || p);

// On the matching petition's page: one line pointing to what is happening in that county now.
function forPetition(c, campaign) {
  const n = c && campaign && get(c.geoid);
  if (!n || n.petition !== campaign) return '';
  return `<p style="border-left:4px solid var(--accent);padding:6px 12px;margin:10px 0"><b>Happening now in ${esc(c.name)}:</b> <a href="/us/${c.st.toLowerCase()}/${esc(c.slug)}#from-the-record">${esc(n.title)} →</a></p>`;
}

function block(c) {
  const n = get(c.geoid); if (!n || !n.paras) return '';
  return `<section id="from-the-record"><h2>${esc(n.title)} <span class="sub">— ${esc(n.kicker || 'from the state’s own records')}</span></h2>
<div class="issue" style="display:block;border-left:3px solid var(--dead)">${live(n.paras).map(p => `<p style="margin:0 0 8px">${esc(p)}</p>`).join('')}
<p class="src" style="max-width:none;margin:6px 0 0">Sources: ${(n.sources || []).map(s => `<a href="${esc(s.url)}" rel="noopener">${esc(s.label)}</a>`).join('; ')}. Checked ${esc(n.checked || '')}. ${n.more ? `<a href="${esc(n.more)}" style="font-weight:600">Other towns where this happened →</a> · ` : ''}<a href="/us/feedback?kind=correction&amp;from=${encodeURIComponent('/us/' + c.st.toLowerCase() + '/' + c.slug)}">Correct or add something →</a></p></div></section>`;
}

// Towns that no longer have a government ({ "Hartman": "why" }).
const gone = (geoid) => (get(geoid) || {}).gone || {};

module.exports = { get, block, forPetition, gone };
