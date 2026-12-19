// Research: every Arkansas sales tax break and who can use it. Numbers and
// descriptions are the state's own (DFA's biennial report on state tax
// exemptions, Act 819 of 2019); the sorting by who can use each one is ours,
// from each law's own description. Facts only.
// Data: data/research/ar-sales-tax-breaks.json (built by pipeline/ar-tax-breaks.js).
const fs = require('fs');
const path = require('path');
const { esc } = require('../lib/corpus');
const ROOT = path.join(__dirname, '..', '..');

const GROUPS = [
  { id: 'anyone', title: 'Anyone', test: 'It depends only on what is bought or how it is sold. Any person can use it.' },
  { id: 'people', title: 'People in a certain situation', test: 'Open to individual people, but only those with low income, a disability, certain benefits, or veteran status.' },
  { id: 'work', title: 'Certain lines of work', test: 'Only for businesses or people doing a certain kind of work: farming, manufacturing, timber, oil and gas, rental cars, car washes, and others.' },
  { id: 'orgs', title: 'Certain organizations', test: 'Only for named organizations, nonprofits, schools, churches, or governments.' },
];
// Breaks where the buyer pays a different tax in place of sales tax.
const OTHER_TAX = { 80: 'Gasoline pays the state motor fuel tax instead.', 82: 'Dyed diesel pays a separate per-gallon tax instead.' };

const val = (s) => (s === 'cbe' ? null : s === '<0.1' ? 0.05 : Number(s));
const money = (s) => (s === 'cbe' ? '<span class="soft">can’t be estimated</span>' : s === '<0.1' ? 'under $0.1M' : `$${Number(s).toFixed(1)}M`);

function page(nv) {
  let D = null; try { D = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'research', 'ar-sales-tax-breaks.json'), 'utf8')); } catch (e) { /* not built */ }
  const src = (D && D.source) || 'https://www.dfa.arkansas.gov/wp-content/uploads/SalesTaxExemptionsFY2025.pdf';
  const items = (D && D.items) || [];
  const td = 'border-bottom:1px solid var(--rule);padding:6px;vertical-align:top';
  const byGroup = GROUPS.map(g => {
    const xs = items.filter(x => x.group === g.id).sort((a, b) => (val(b.fy25) ?? -1) - (val(a.fy25) ?? -1));
    return { ...g, xs, sum: xs.reduce((a, x) => a + (val(x.fy25) || 0), 0), cbe: xs.filter(x => x.fy25 === 'cbe').length };
  });

  const cards = `<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:10px">${byGroup.map(g => `<a href="#${g.id}" class="issue" style="display:block;text-decoration:none;color:inherit"><b>${esc(g.title)}</b><br><span style="font-size:24px;font-family:var(--mono)">${g.xs.length}</span> breaks<br><span class="src">about ${g.sum >= 1000 ? `$${(g.sum / 1000).toFixed(1)} billion` : `$${g.sum.toFixed(0)} million`} a year${g.cbe ? `, plus ${g.cbe} the state can’t estimate` : ''}</span></a>`).join('')}</div>
<p class="src" style="max-width:none">Dollar figures add up the state’s own estimates for the year that ended June 2025. The state doesn’t total them itself, because some overlap (food bought by a nonprofit counts under both), so treat the sums as rough.</p>`;

  const table = (g) => `<section id="${g.id}"><h2>${esc(g.title)} (${g.xs.length})</h2><p>${esc(g.test)}</p>
<div style="overflow-x:auto;max-width:100%"><table style="border-collapse:collapse;width:100%;font-size:14.5px"><thead><tr><th style="${td};text-align:left">The break</th><th style="${td};text-align:right;white-space:nowrap">State cost, 2025</th></tr></thead><tbody>
${g.xs.map(x => `<tr id="b${x.n}"><td style="${td}"><b>${esc(x.name)}</b><br>${esc(x.text)}${OTHER_TAX[x.n] ? ` <i>${esc(OTHER_TAX[x.n])}</i>` : ''}<br><span class="src">${esc(x.cite)}</span></td><td style="${td};text-align:right;white-space:nowrap">${money(x.fy25)}</td></tr>`).join('')}
</tbody></table></div></section>`;

  const body = `<header class="page"><div class="eyebrow">County Commons · research</div>
<h1>Every Arkansas sales tax break, and who can use it</h1>
<div class="src" style="font-size:16px;max-width:64ch">Arkansas law has ${items.length || 'many'} ways to pay less state sales tax, or none. Every two years the state estimates what each one costs. Here is every one, sorted by who can use it: anyone, people in a certain situation, certain lines of work, or certain organizations.</div></header>
<section>${items.length ? cards : '<p>Not gathered yet — not hidden.</p>'}</section>
${byGroup.map(table).join('')}
<section><h2>What this doesn’t cover</h2><ul style="padding-left:20px">
<li>The state’s numbers count only its own 6.5% sales tax, not city and county sales taxes.</li>
<li>The $2,500 limit on local tax for a single item isn’t here, because it’s a local tax rule. <a href="/us/research/sales-tax-clawbacks">What it costs counties →</a></li>
<li>Property tax and income tax breaks are separate. The same state report lists income tax breaks; they aren’t on this page yet.</li>
</ul></section>
<section><p class="src" style="max-width:none">Source: <a href="${esc(src)}" rel="noopener">Arkansas Department of Finance and Administration, Biennial Report on State Tax Exemptions, Discounts, Credits, and Deductions (January 2025)</a>, a report to the Governor and the Arkansas Legislative Council under Act 819 of 2019. Names, descriptions, law citations and costs are the state’s. The state notes its descriptions may not include every detail of who qualifies. Sorting by who can use each break is ours, from each law’s own description. Think we sorted one wrong? <a href="/us/feedback?kind=correction&amp;from=%2Fus%2Fresearch%2Farkansas-sales-tax-breaks">Tell us</a>.</p></section>`;
  return nv.page({ title: 'Every Arkansas sales tax break, and who can use it · County Commons', description: `All ${items.length} Arkansas sales tax exemptions, credits and reduced rates with the state’s own cost estimates, sorted by who can use them.`, canonical: 'https://countycommons.us/us/research/arkansas-sales-tax-breaks', body });
}

module.exports = { page };
