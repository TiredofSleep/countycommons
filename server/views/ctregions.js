// Connecticut abolished county government in 1960, and in 2022 the U.S. Census
// Bureau began using the state's 9 planning regions in place of its 8 old
// counties. Anyone who arrives by an old county name gets the regions that
// overlap it, and picks the one their town is in.
const { esc } = require('../lib/corpus');

// Regions that include towns from each old county (a town picks its own region).
const OLD = {
  hartford: ['capitol', 'naugatuck-valley'],
  'new-haven': ['south-central-connecticut', 'naugatuck-valley', 'lower-connecticut-river-valley'],
  fairfield: ['greater-bridgeport', 'western-connecticut', 'naugatuck-valley'],
  litchfield: ['northwest-hills', 'naugatuck-valley'],
  middlesex: ['lower-connecticut-river-valley'],
  'new-london': ['southeastern-connecticut', 'lower-connecticut-river-valley'],
  tolland: ['capitol', 'northeastern-connecticut'],
  windham: ['northeastern-connecticut', 'southeastern-connecticut']
};

function page(old, tail) {
  const nv = require('./national');
  const name = old.split('-').map(w => w[0].toUpperCase() + w.slice(1)).join(' ') + ' County';
  const all = ['capitol', 'greater-bridgeport', 'lower-connecticut-river-valley', 'naugatuck-valley', 'northeastern-connecticut', 'northwest-hills', 'south-central-connecticut', 'southeastern-connecticut', 'western-connecticut'];
  const rec = (s) => nv.countyRec('ct', s + '-planning-region');
  const link = (s, strong) => { const c = rec(s); return c ? `<li style="margin:0 0 6px"><a href="/us/ct/${esc(c.slug)}${esc(tail)}"${strong ? ' style="font-weight:600"' : ''}>${esc(c.name)}</a></li>` : ''; };
  const likely = OLD[old] || [];
  const body = `<header class="page"><div class="eyebrow">Connecticut</div>
<h1>${esc(name)} is now part of Connecticut’s planning regions</h1>
<div class="src" style="font-size:16px;max-width:64ch">Connecticut ended county government in 1960, and its towns do the work counties do elsewhere. Since 2022 the U.S. Census Bureau has used the state’s 9 planning regions instead of its 8 old counties, so County Commons does too. Pick the region your town is in.</div></header>
<section><h2 style="text-transform:none;letter-spacing:0;font-family:var(--sans)">Regions with towns from the old ${esc(name)}</h2><ul style="padding-left:20px">${likely.map(s => link(s, true)).join('')}</ul>
<h2 style="text-transform:none;letter-spacing:0;font-family:var(--sans);margin-top:16px">All 9 regions</h2><ul style="padding-left:20px">${all.map(s => link(s, false)).join('')}</ul>
<p class="src" style="max-width:none">Not sure which region? Your town hall can tell you, or check the <a href="https://www.census.gov/programs-surveys/geography/technical-documentation/county-changes/2020.html" rel="noopener">Census Bureau’s note on the change</a>.</p></section>`;
  return nv.page({ title: `${name}, Connecticut: find your planning region · County Commons`, description: `Connecticut replaced its counties with 9 planning regions for Census purposes. Find the region for a town in the old ${name}.`, canonical: `https://countycommons.us/us/ct/${old}`, body });
}

module.exports = { page };
