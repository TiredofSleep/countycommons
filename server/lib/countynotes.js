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

function block(c) {
  const n = get(c.geoid); if (!n || !n.paras) return '';
  return `<section id="from-the-record"><h2>${esc(n.title)} <span class="sub">— from the state’s own records</span></h2>
<div class="issue" style="display:block;border-left:3px solid var(--dead)">${n.paras.map(p => `<p style="margin:0 0 8px">${esc(p)}</p>`).join('')}
<p class="src" style="max-width:none;margin:6px 0 0">Sources: ${(n.sources || []).map(s => `<a href="${esc(s.url)}" rel="noopener">${esc(s.label)}</a>`).join('; ')}. Checked ${esc(n.checked || '')}. ${n.more ? `<a href="${esc(n.more)}" style="font-weight:600">Other towns where this happened →</a> · ` : ''}<a href="/us/feedback?kind=correction&amp;from=${encodeURIComponent('/us/' + c.st.toLowerCase() + '/' + c.slug)}">Correct or add something →</a></p></div></section>`;
}

// Towns that no longer have a government ({ "Hartman": "why" }).
const gone = (geoid) => (get(geoid) || {}).gone || {};

module.exports = { get, block, gone };
