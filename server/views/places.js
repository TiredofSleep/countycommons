const { esc, money } = require('../lib/corpus');
const { layout } = require('./layout');

// The municipalities index + per-city budget pages. Where county government was
// abolished (Middlesex, MA), this is where the money that actually governs
// people lives. Same rules as the county money trail: every figure cited.

const cap = v => '$' + Math.round(v).toLocaleString('en-US');
// A dated, sourced line about what a government is doing now (news, votes, notices).
const nowItem = (n) => `<li style="margin:6px 0"><span class="src" style="font-variant-numeric:tabular-nums">${esc(n.date || '')}</span> ${esc(n.text)}${n.source && n.source.url ? ` <a class="src" href="${esc(n.source.url)}" rel="noopener">${esc(n.source.label || 'source')} ↗</a>` : ''}${n.also && n.also.url ? ` <a class="src" href="${esc(n.also.url)}" rel="noopener">${esc(n.also.label || 'source')} ↗</a>` : ''}</li>`;
// A measure on the ballot: facts only. This site takes no side and opens no vote on it.
function ballotBox(b) {
  if (!b) return '';
  return `<section><div class="issue" style="display:block;border:2px solid var(--ink)">
<div class="eyebrow">On the ballot${b.election_date ? ' · ' + esc(b.election_date) : ''}</div>
<h2 style="margin:4px 0 8px;text-transform:none;letter-spacing:0;font-family:var(--sans)">${esc(b.title)}</h2>
${b.lead ? `<p>${esc(b.lead)}</p>` : ''}
${(b.points || []).length ? `<ul style="max-width:70ch;padding-left:22px">${b.points.map(x => `<li style="margin:5px 0">${esc(x)}</li>`).join('')}</ul>` : ''}
${(b.sources || []).length ? `<p class="src">Sources: ${b.sources.map(s => `<a href="${esc(s.url)}" rel="noopener">${esc(s.label)}</a>`).join(' · ')}</p>` : ''}
<p class="src" style="margin:8px 0 0"><b>This site takes no side on ballot measures.</b> It shows what the measure is, from the government's own papers and the news, and opens no vote on it. Voters decide.</p>
</div></section>`;
}
const pctOf = (part, whole) => whole ? Math.round((part / whole) * 1000) / 10 : 0;

function placesPage(data, index) {
  const { county } = data;
  const places = (index.places || []).slice().sort((a, b) => (b.pop || 0) - (a.pop || 0)); // no populations: keep the listed order
  const ingested = places.filter(p => p.ingested);

  const row = (p) => `
<tr>
  <td>${p.ingested ? `<a href="/places/${esc(p.slug)}"><b>${esc(p.name)}</b></a> <span class="chip c-ok">✓ walk it here</span>` : `<b>${esc(p.name)}</b>`}</td>
  <td class="src">${esc(p.kind)}</td>
  <td class="num">${p.pop ? p.pop.toLocaleString('en-US') : '—'}</td>
  <td class="src">${p.budget_url ? `<a href="${esc(p.budget_url)}" rel="noopener">its budget →</a>` : (p.website ? `<a href="${esc(p.website)}" rel="noopener">official site</a>` : '')}</td>
</tr>`;

  const body = `
<header class="page">
  <div class="eyebrow">${esc(county.name)}, ${esc(county.state)} · city and town budgets</div>
  <h1>The cities and towns of ${esc(county.name.replace(/ County$/, ''))}</h1>
  <div class="src">${esc(index.note || '')}</div>
</header>

${(index.now && index.now.length) ? `<section>
<h2>What’s happening now <span class="sub">— as of ${esc(index.now_as_of || '')}</span></h2>
<ul style="max-width:75ch;padding-left:22px;list-style:none">${index.now.slice().sort((a, b) => String(b.date).localeCompare(String(a.date))).map(nowItem).join('')}</ul>
</section>` : ''}
${ingested.length ? `<section>
<h2>Walk a budget here <span class="sub">— ingested and re-added to the dollar</span></h2>
${ingested.map(p => `<a class="issue" style="display:block;text-decoration:none;border-left:3px solid var(--accent)" href="/places/${esc(p.slug)}"><b style="font-size:16px">${esc(p.name)}</b> <span class="src">· ${esc(p.kind)} ${p.pop ? '· ' + p.pop.toLocaleString('en-US') + ' residents ' : ''}· walk the budget →</span></a>`).join('')}
</section>` : ''}

<section>
<h2>Every municipality <span class="sub">— ${places.length} of ${index.total_municipalities || places.length} listed</span></h2>
<table class="plain">
<thead><tr><th>Place</th><th>Type</th><th class="num">Residents${index.pop_year ? ` (${esc(index.pop_year)})` : ' (2020)'}</th><th>Budget</th></tr></thead>
<tbody>${places.map(row).join('')}</tbody>
</table>
<p class="src">${esc(index.pop_note || 'Populations are the 2020 U.S. Census.')} More cities and towns — and more ingested budgets — are being added. To ask for a city or town to be added, see <a href="/petitions">petitions</a>.</p>
</section>`;

  return layout({
    title: `Cities & towns — ${county.platform_name}`, current: '/places', body, county,
    description: `The cities and towns of ${county.name}, ${county.state} — city and town budgets by department. Populations sourced, budgets linked, some walkable line-by-line.`
  });
}

function cityBudgetPage(data, city) {
  const { county } = data;
  const m = city.meta;
  const depts = (city.departments || []).slice().sort((a, b) => b.amount - a.amount);
  // The headline total the departments foot to — a city may report on a
  // General-Fund basis (Cambridge) or an all-funds basis (Lowell); each city
  // file names its own basis so we never mix them or mislabel.
  const total = m.total || m.general_fund || depts.reduce((a, d) => a + d.amount, 0);
  const totalLabel = m.total_label || 'General Fund';
  const max = depts.reduce((a, d) => Math.max(a, d.amount), 1);
  const check = depts.reduce((a, d) => a + d.amount, 0);
  const foots = Math.round(check) === Math.round(total);
  const hasOther = depts.some(d => /^Other\b/.test(d.name));

  const fundsChips = (m.funds && m.funds.length)
    ? m.funds.map(f => `<span class="src">${esc(f.label)} <b>${cap(f.amount)}</b></span>`).join(' · ')
    : [
        `General Fund <b>${cap(m.general_fund)}</b>`,
        m.water_fund ? `Water (enterprise) ${cap(m.water_fund)}` : '',
        m.capital ? `Capital ${cap(m.capital)}` : ''
      ].filter(Boolean).map(s => `<span class="src">${s}</span>`).join(' · ');

  // Every amount clicks through to its source. Where a department names its own
  // page in the budget PDF, the link jumps straight there (#page=N); otherwise it
  // opens the document. The citation is always visible on hover and in the caption.
  const cite = (d) => {
    const href = d.page ? `${m.source.url}#page=${d.page}` : m.source.url;
    const where = d.page ? `p. ${d.page}` : (m.source.page || '');
    return { href, where };
  };
  const bar = (d) => {
    const c = cite(d);
    return `
<div class="issue" style="display:block">
  <div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;align-items:baseline">
    <b>${esc(d.name)}</b>
    <span style="white-space:nowrap"><a class="amt" href="${esc(c.href)}" rel="noopener" title="${esc(m.source.title)}${c.where ? ', ' + esc(c.where) : ''}">${cap(d.amount)}</a> <span class="src">· ${pctOf(d.amount, total)}%</span></span>
  </div>
  ${d.what ? `<p class="src" style="margin:4px 0 6px">${esc(d.what)}</p>` : ''}
  <div style="background:var(--rule);border-radius:2px;height:9px;overflow:hidden"><div style="width:${Math.max(0, pctOf(d.amount, max)).toFixed(1)}%;height:100%;background:var(--accent)"></div></div>
  <div class="src" style="margin-top:4px"><a href="${esc(c.href)}" rel="noopener">source: ${esc(m.source.title)}${c.where ? ', ' + esc(c.where) : ''} ↗</a></div>
</div>`;
  };

  const fact = (f) => `<li style="margin:5px 0">${esc(f)}</li>`;

  const body = `
<header class="page">
  <div class="eyebrow">${esc(m.city)}, ${esc(county.state)} · ${esc(m.fiscal_year)} ${esc(m.basis_label || 'adopted budget')}${m.kind ? ' · ' + esc(m.kind) : ''}</div>
  <h1>${esc(m.city)} — the money trail</h1>
  <div class="total"><a class="amt" href="${esc(m.source.url)}" rel="noopener">${cap(total)}</a></div>
  <div class="src">${esc(m.note || '')} Click any number to open the source. ${foots ? `<b>The pieces add up to the ${esc(totalLabel)} total exactly.</b>` : ''}</div>
  <div class="crumb" style="margin-top:8px"><a href="/places">← all ${esc(county.name.replace(/ County$/, ''))} cities & towns</a> · <a href="/budget">the county page</a></div>
</header>

<div class="bar" style="gap:14px;flex-wrap:wrap">
  ${fundsChips}
  ${m.population ? `<span class="src">· ${m.population.toLocaleString('en-US')} residents (${esc(m.pop_year || '2020')})</span>` : ''}
</div>

${ballotBox(city.ballot)}
${(city.now && city.now.length) ? `<section>
<h2>What’s happening now <span class="sub">— as of ${esc(city.now_as_of || '')}</span></h2>
<ul style="max-width:75ch;padding-left:22px;list-style:none">${city.now.slice().sort((a, b) => String(b.date).localeCompare(String(a.date))).map(nowItem).join('')}</ul>
<p class="src">News and public records, newest first. Facts only, each linked to where it came from.</p>
</section>` : ''}

<section>
<h2>Where the money goes <span class="sub">— ${esc(m.fiscal_year)}, ${esc(totalLabel)}</span></h2>
${depts.map(bar).join('')}
</section>

${(m.facts && m.facts.length) ? `<section>
<h2>Notes on this budget</h2>
<ul style="max-width:70ch;padding-left:22px">${m.facts.map(fact).join('')}</ul>
</section>` : ''}

<section>
<h2>Where these numbers come from</h2>
<p class="src">Every figure is from the <a href="${esc(m.source.url)}" rel="noopener">${esc(m.source.title)}</a>${m.source.page ? ` (${esc(m.source.page)})` : ''}${m.adopted ? `, adopted ${esc(m.adopted)}` : ''}. ${m.source.portal ? `${esc(m.city)} also runs an <a href="${esc(m.source.portal)}" rel="noopener">interactive open-budget portal</a>. ` : ''}This is ${esc(m.city)}'s own budget — set by ${esc(m.governing_body || 'the city')}, not by the county${m.county_abolished ? ' (which no longer governs)' : ''}.${hasOther ? ' The "Other" line is the total minus the pieces shown, so the tree still adds up to the dollar.' : ''}</p>
</section>`;

  return layout({
    title: `${m.city} budget — ${county.platform_name}`, current: '/places', body, county,
    description: `${m.city}, ${county.state}'s ${m.fiscal_year} adopted budget, by department — every figure sourced to the adopted budget book.`
  });
}

module.exports = { placesPage, cityBudgetPage, nowItem, ballotBox };
