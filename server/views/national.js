// The national base template: one page for every U.S. county (and county
// equivalent) at countycommons.us/us/<st>/<county>, built only from national
// public datasets (data/national/counties.json, made by pipeline/national.js):
// Census population and area, EPA public water systems, Vera county jail
// data, and the state's election dates where we have them. Counties with a
// full County Commons site link straight to it. A gap is "not gathered yet",
// never hidden.
const fs = require('fs');
const NET = require('../lib/network');
const path = require('path');
const { esc } = require('../lib/corpus');
const B = require('../lib/national-blocks');
const RK = require('../lib/national-ranks');

const ROOT = path.join(__dirname, '..', '..');
let NAT = null;
function nat() {
  if (!NAT) {
    try { NAT = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'national', 'counties.json'), 'utf8')); }
    catch (e) { NAT = { states: {}, counties: [] }; }
    NAT.byState = {};
    for (const c of NAT.counties) (NAT.byState[c.st] = NAT.byState[c.st] || []).push(c);
  }
  return NAT;
}
const num = (x) => Math.round(x).toLocaleString('en-US');
const pct = (a, b) => { const p = (a - b) / b * 100; return (p >= 0 ? '+' : '−') + Math.abs(p).toFixed(1) + '%'; };
const ld = (x) => `<script type="application/ld+json">${JSON.stringify(x).replace(/</g, '\\u003c')}</script>`;

// Help keep this honest — on every national page too.
function honestBand(canonical) {
  const here = String(canonical || '').replace(/^https?:\/\/[^/]+/, '') || '/us';
  if (/^\/us\/(feedback|building)/.test(here)) return '';
  const btn = 'font-family:var(--mono);font-size:13.5px;font-weight:600;padding:8px 12px;border:1.5px solid var(--ink);color:var(--ink);background:var(--paper);text-decoration:none;white-space:nowrap';
  const fb = (k) => `/us/feedback?kind=${k}&from=${encodeURIComponent(here)}`;
  let last = null; try { last = require('../lib/building').lastUpdated(); } catch (e) { /* no history */ }
  return `<aside aria-label="Help keep this honest" style="border:1.5px dashed var(--ink);padding:14px 16px;margin:18px 0 0">
  <div style="font-family:var(--mono);font-weight:600;font-size:15px">Help keep this honest</div>
  <p class="src" style="margin:4px 0 10px;max-width:62ch">See something wrong, out of date, or missing on this page? Tell us — a person reads every note, and fixes are logged in public. County Commons is for every county, and we build more for any county on request.</p>
  <div style="display:flex;gap:8px;flex-wrap:wrap"><a href="${fb('correction')}" style="${btn}">Correct something</a><a href="${fb('add')}" style="${btn}">Add information</a><a href="${fb('document')}" style="${btn}">Send a document</a><a href="${fb('request')}" style="${btn}">Request more for this county</a><a href="/us/building" style="${btn};border-style:dashed">What's new${last ? ` · updated ${esc(last)}` : ''}</a></div>
</aside>`;
}

function page({ title, description, canonical, body, jsonld }) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<meta name="robots" content="index,follow">
<meta property="og:type" content="website"><meta property="og:site_name" content="County Commons">
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(description)}"><meta property="og:url" content="${esc(canonical)}"><meta property="og:image" content="https://countycommons.us/og/card.png"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta property="og:image:alt" content="County Commons: what we can agree on, county by county"><meta name="twitter:card" content="summary_large_image">
<link rel="canonical" href="${esc(canonical)}">
${jsonld ? ld(jsonld) : ''}
<link rel="stylesheet" href="/style.css?v=6"><link rel="icon" href="/favicon.svg">
</head>
<body><div class="wrap">
<nav class="site" aria-label="Site"><a href="/">County Commons</a><a href="/us">Every county</a><a href="/us/research">Research</a><a href="/us/act">Make a change</a><a href="/us/how">How change happens</a><a href="/us/build">Help build</a><a href="/us/about">About</a></nav>
${body}
${honestBand(canonical)}
<footer><b>County Commons is an independent civic project <a href="/us/about">built by one person</a>. It is not a government website</b> and has no affiliation with any government body. It computes and cites public records and never takes sides. A gap means "not gathered yet," never "hidden." ${NET.net().contact ? `Spot an error? ${esc(NET.net().contact)}.` : ''} Free to copy: <a href="/us/license">data under CC BY 4.0, code under MIT</a> · <a href="/us/copy">copy this for your county</a>.</footer>
</div><script src="/app.js" defer></script></body></html>`;
}

// "On this page": a jump list built from the page's own sections, so it never
// goes stale. Sections without an id get one from their heading.
function jumpNav(body, tour) {
  const seen = new Set(), titles = new Set(); const links = []; let sub = false;
  const slug = (t) => t.toLowerCase().replace(/&[a-z]+;|’/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
  const out = body.replace(/<section( id="([a-z0-9-]+)")?([^>]*)>(\s*)<h2([^>]*)>([^<]+)/g, (m, idAttr, id, rest, ws, h2a, title) => {
    const t = title.trim().replace(/\s+—.*$/, ''); if (!t) return m;
    let k = id || slug(t); if (!k || seen.has(k)) return m; seen.add(k);
    const short = t.replace(/\s+(from|in|about)\s+[A-Z][^,]*?(County|Parish|Borough|city|City|Area)$/, '').replace(/^Questions people ask$/, 'Questions').replace(/^How .+ compares$/, 'How it compares');
    if (k === 'what-works') sub = true; else if (sub && k === 'questions') sub = false;
    if (!(sub && k !== 'what-works') && !/^ww-/.test(k) && !titles.has(short)) { titles.add(short); links.push([k, short]); }
    return `<section id="${k}"${rest}>${ws}<h2${h2a}>${title}`;
  });
  if (links.length < 5) return out;
  const nav = `<nav aria-label="On this page" class="cc-jump" style="margin:14px 0 4px;padding:10px 12px;border:1px solid var(--rule);background:var(--card)"><b style="font-size:13px;font-family:var(--mono);text-transform:uppercase;letter-spacing:.06em">On this page</b>${tour ? ` <a href="${tour}" style="font-size:13px;margin-left:8px">▶ New here? Tour this page</a>` : ''}<div style="display:flex;flex-wrap:wrap;gap:4px 14px;margin-top:6px;font-size:14px">${links.map(([k, t]) => `<a href="#${k}">${t}</a>`).join('')}</div></nav>`;
  // After the "Change something" card when there is one, so the action comes first.
  const card = out.indexOf('<section id="change">');
  if (card >= 0) { const end = out.indexOf('</section>', card) + 10; return out.slice(0, end) + '\n' + nav + out.slice(end); }
  return out.replace('</header>', '</header>\n' + nav);
}

function countyPage(st, slug, opts) {
  const N = nat();
  const c = (N.byState[st] || []).find(x => x.slug === slug);
  if (!c) return null;
  const S = N.states[st] || { name: st };
  const place = `${c.name}, ${S.name}`;
  const canonical = `https://countycommons.us/us/${st.toLowerCase()}/${slug}`;
  const el = c.st && N.elections && N.elections[st];
  const w = c.water, j = c.jail;
  const ng = require('../lib/nogov').none(c);
  const QA = require('../lib/state-portals').faq(c).concat(require('../lib/national-local').faq(c));
  const facts = [
    c.pop2024 ? `<b>${num(c.pop2024)}</b> people (2024 Census estimate${c.pop2020 ? `, ${pct(c.pop2024, c.pop2020)} since 2020` : ''})` : '',
    c.land_sqmi ? `${num(c.land_sqmi)} square miles of land${c.pop2024 ? ` · ${num(c.pop2024 / c.land_sqmi)} people per square mile` : ''}` : ''
  ].filter(Boolean);

  const body = `
<header class="page">
  <div class="eyebrow">${esc(S.name)} · county ${esc(c.geoid)}</div>
  <h1>${esc(place)}</h1>
  <div class="src">${esc(c.name)}’s money, schools, water, jail, health and voting, from public records, each with its source, and how to change what you want changed here. ${c.site ? '' : `A full County Commons site (the budget line by line, your tax bill, audits, local offices) isn't built for ${esc(c.name)} yet — not gathered, never hidden.`}</div>
  ${facts.length ? `<p style="margin-top:10px">${facts.join('<br>')}</p>` : ''}
  <p style="margin:12px 0 0"><a href="/us/${esc(st.toLowerCase())}/${esc(slug)}/compare" style="display:inline-block;font-family:var(--mono);font-size:14px;font-weight:600;padding:9px 16px;border:1.5px solid var(--ink);text-decoration:none">How ${esc(c.name)} compares →</a> <span class="soft" style="font-size:13px">grants, spending and every budget line, beside counties its size, its neighbors, its state or the nation</span></p>
</header>
${require('../lib/nogov').notice(c)}
${actionCard(c, S.name, st, slug)}
${ng ? require('../lib/nogov').townList(c) : ''}
${require('../lib/countynotes').block(c)}
${c.site ? `<section><div class="issue" style="display:block;border-left:3px solid var(--accent)"><b>${esc(c.name)} has a full County Commons site.</b> <span class="src">The budget line by line, your tax bill explained, audits, local offices and elections: <a href="https://${esc(c.site)}/">${esc(c.site)} →</a></span></div></section>` : ''}
${require('../lib/common').block(c, opts)}
${petitionsBlock(S.name, `/us/${st.toLowerCase()}/${slug}`, c.name, c.geoid, c.site)}
${RK.keyFacts(c, N)}
${require('../lib/state-portals').countyBlock(c)}
${require('../lib/county-trails').block(c)}
${require('../lib/state-finance').block(c)}
${require('../lib/transparency').block(c)}
${require('../lib/national-local').finance(c)}
${ng ? '' : require('../lib/national-local').audit(c)}
${require('../lib/national-local').proptax(c)}
${require('../lib/national-local').labor(c)}

<section>
<h2>Drinking water <span class="sub">— public water systems serving ${esc(c.name)}</span></h2>
${w && w.systems ? `<p><b>${num(w.systems)}</b> active community water system${w.systems === 1 ? '' : 's'} list ${esc(c.name)} in the area they serve, reporting ${num(w.pop_served)} people served in all (a system that crosses county lines counts its whole population).${w.top && w.top.length < w.systems ? ` The ${num(w.top.length)} largest are listed below; all ${num(w.systems)} are in <a href="https://www.epa.gov/enviro/sdwis-search" rel="noopener">EPA’s public records</a>.` : ''}</p>
<table class="plain"><tbody>${w.top.map(s => `<tr><td>${esc(s.name)}<br><span class="soft" style="font-size:12px">${esc(s.source || '')}${s.pwsid ? ' · ' + esc(s.pwsid) : ''}</span></td><td class="num">${num(s.pop)} served</td></tr>`).join('')}</tbody></table>
<p class="src">Source: <a href="https://www.epa.gov/enviro/sdwis-search" rel="noopener">U.S. EPA Safe Drinking Water Information System (SDWIS)</a>, active community systems, ${esc(N.sources.sdwis_date || '')}. Look up any system's violations and test results with EPA's search using its ID.</p>`
    : `<p>No active community water system lists ${esc(c.name)} in EPA's records — not gathered, never hidden.</p>`}
</section>

<section>
<h2>The jail <span class="sub">— people held in the county jail</span></h2>
${j ? `<p>About <b>${num(j.pop)}</b> people were held in ${esc(c.name)}'s jail, in Vera's latest figure (${esc(j.year)})${j.rate ? `, or ${num(j.rate)} per 100,000 residents ages 15–64` : ''}.${j.prev ? ` In ${esc(j.prev.year)} it was about ${num(j.prev.pop)}.` : ''}</p>
<p class="src">Source: <a href="https://github.com/vera-institute/incarceration-trends" rel="noopener">Vera Institute of Justice, Incarceration Trends</a> (built from federal Bureau of Justice Statistics jail surveys). Counties without their own jail, or that share one, may show no figure.</p>`
    : `<p>No county jail figure in the national data for ${esc(c.name)} — not gathered, never hidden. Some counties share a regional jail or have none.</p>`}
</section>

${B.schools(c, N)}
${B.health(c, N)}
${B.risk(c)}
${B.bridges(c)}
${B.housing(c)}
${B.grants(c, N)}
${B.arpa(c)}
${ng ? '' : B.places(c)}
${require('../lib/national-local').libraries(c)}
${require('../lib/national-local').healthAccess(c)}
${require('../lib/peers').block(c, N, { more: '/us/what-works' })}
${require('./whatworks').improveBlock(c, N, { more: '/us/what-works' })}

${require('../lib/national-local').faqSection(QA, c)}
${B.voting(S.name, c.name)}

<section>
<h2>Not here yet — ask for it</h2>
<p>The budget line by line, property tax rates, audits, local officials and offices for ${esc(c.name)} come from ${ng ? 'the records of its cities and towns' : "the county's own records"}, which we haven't gathered yet — not gathered, never hidden. County Commons is built out furthest for ${NET.flagshipLink()} — see what a full county site looks like — but it's for every county, and we build more on request. <a href="/us/feedback?kind=request&from=${encodeURIComponent('/us/' + st.toLowerCase() + '/' + c.slug)}"><b>Request a full site for ${esc(c.name)}</b></a> — each request is counted, and the most-requested counties go first.</p>
<p class="src">More of ${esc(S.name)}: <a href="/us/${esc(st.toLowerCase())}">the state government and every county in ${esc(S.name)}</a>.</p>
${RK.neighbors(c, N)}
</section>`;

  return page({
    title: ng ? `${place}: its cities and towns, their spending, property tax, jobs, schools, health and voting · County Commons` : `${place}: county spending, property tax, audit, jobs, schools, health, ARPA and voting · County Commons`,
    body: jumpNav(body, `/us/tour?st=${st.toLowerCase()}&amp;county=${encodeURIComponent(slug)}`),
    description: (() => { const sm = [require('../lib/state-portals').summary(c), require('../lib/national-local').summary(c)].filter(Boolean).join(', '); return `${place}${c.pop2024 ? ` (${num(c.pop2024)} people)` : ''}: ${sm ? sm + ' — plus ' : ''}schools, health, water, the jail, petitions and how to vote, from official public records with sources.`; })(),
    canonical,
    jsonld: [{ '@context': 'https://schema.org', '@type': 'AdministrativeArea', name: place, identifier: c.geoid,
      containedInPlace: { '@type': 'State', name: S.name }, url: canonical,
      geo: c.lat ? { '@type': 'GeoCoordinates', latitude: c.lat, longitude: c.lon } : undefined }, require('../lib/national-local').faqLd(QA)].filter(Boolean)
  });
}

function statePage(st) {
  const N = nat();
  const list = (N.byState[st] || []).slice().sort((a, b) => a.name.localeCompare(b.name));
  if (!list.length) return null;
  const S = N.states[st] || { name: st };
  const built = list.filter(c => c.site);
  const I = (N.stateInfo || {})[st] || {};
  const g = I.gov, f = I.fin, el = N.elections && N.elections[st];
  const big = (x) => x >= 1e9 ? '$' + (x / 1e9).toFixed(1).replace(/\.0$/, '') + ' billion' : '$' + (x / 1e6).toFixed(1).replace(/\.0$/, '') + ' million';
  // Census state finances: rows are [label, indent, dollars]. Spending by function
  // is the block under "General expenditure, by function:", checked against
  // the general-expenditure total.
  let money = '';
  if (f) {
    const R = f.rows, get = (l) => { const r = R.find(x => x[0] === l); return r ? r[2] : null; };
    const fi = R.findIndex(x => /by function/.test(x[0]));
    const fns = [];
    for (let i = fi + 1; i < R.length && R[i][1] >= 10; i++) if (R[i][2] !== null) fns.push(R[i]);
    const genExp = (R.filter(x => x[0] === 'General expenditure')[0] || [])[2];
    const fnSum = fns.reduce((s, x) => s + x[2], 0);
    const per = (x) => I.pop2024 ? ` · ${'$' + num(x / I.pop2024)} per resident` : '';
    const taxes = [['Individual income tax', 'Individual Income Taxes'], ['General sales tax', 'General Sales and Gross Receipts Taxes'], ['Selective sales taxes (fuel, tobacco, alcohol and others)', 'Selective Sales and Gross Receipts Taxes'], ['Corporate income tax', 'Corporations Net Income Taxes'], ['License taxes (vehicles, businesses, hunting and others)', 'License Taxes'], ['Property tax (state share)', 'Property Taxes'], ['Other taxes (severance, transfer and others)', 'Other Taxes']]
      .map(([l, k]) => [l, get(k)]).filter(x => x[1]).sort((a, b) => b[1] - a[1]);
    const totalExp = get('Total expenditure'), totalRev = get('Total revenue'), totTax = get('Total Taxes');
    money = `
<section id="money">
<h2>The state's money <span class="sub">— ${esc(S.name)} state government, fiscal ${esc(f.year)}</span></h2>
<p>The state government took in <b>${big(totalRev)}</b> and spent <b>${big(totalExp)}</b>${per(totalExp)}. It owed ${big(get('Debt at end of fiscal year') || 0)} in debt at year's end.</p>
<h3 style="margin-top:12px">Of every $100 it spends</h3>
${fns.slice().sort((a, b) => b[2] - a[2]).map(x => `<div style="display:flex;justify-content:space-between;gap:10px;padding:5px 0;border-bottom:1px solid var(--rule-soft)"><span>${esc(x[0])}</span><span class="num"><b>$${(x[2] / fnSum * 100).toFixed(2)}</b> <span class="soft" style="font-size:12.5px">· ${big(x[2])}</span></span></div>`).join('')}
<p class="src" style="max-width:none">${fnSum === genExp ? `✓ These ${fns.length} functions add to the state's general expenditure, ${big(genExp)}, exactly.` : `These functions add to ${big(fnSum)}; the table's general expenditure is ${big(genExp || 0)}.`} Money the state passes to counties, cities and school districts is counted in the function it pays for.</p>
<h3 style="margin-top:12px">Where its money comes from</h3>
<div style="display:flex;justify-content:space-between;gap:10px;padding:5px 0;border-bottom:1px solid var(--rule-soft)"><span><b>Taxes</b></span><span class="num"><b>${big(totTax)}</b></span></div>
${taxes.map(([l, v]) => `<div style="display:flex;justify-content:space-between;gap:10px;padding:4px 0 4px 14px;border-bottom:1px solid var(--rule-soft);font-size:14.5px"><span>${esc(l)}</span><span class="num">${big(v)}</span></div>`).join('')}
${[['From other governments (mostly federal aid)', 'Intergovernmental revenue'], ['Charges and fees (tuition, tolls, hospital charges)', 'Current charge'], ['Other general revenue (interest, rents, settlements)', 'Miscellaneous general revenue'], ['Pension and insurance trust earnings and contributions', 'Insurance trust revenue']].map(([l, k]) => get(k) ? `<div style="display:flex;justify-content:space-between;gap:10px;padding:5px 0;border-bottom:1px solid var(--rule-soft)"><span>${esc(l)}</span><span class="num">${big(get(k))}</span></div>` : '').join('')}
<p class="src" style="max-width:none">Source: <a href="${esc(f.table)}" rel="noopener">${esc(f.source)}</a>. These are the state government's own books — counties, cities and school districts are separate.</p>
</section>`;
  } else {
    money = `<section id="money"><h2>The state's money</h2><p>The Census Bureau's state government finance survey covers the 50 states; ${esc(S.name)}'s finances aren't in it — not gathered, never hidden.</p></section>`;
  }
  const agencies = g && g.agencies.length ? `<ul>${g.agencies.map(a => `<li><a href="${esc(a.url)}" rel="noopener">${esc(a.name)}</a></li>`).join('')}</ul>` : '';
  const body = `
<header class="page">
  <div class="eyebrow">County Commons · ${esc(S.name)}</div>
  <h1>${esc(S.name)}: state government and every county</h1>
  <div class="src">The state's own money — what it collects and what it spends on — its official offices, how to vote, and a page for each of its ${list.length} counties. Every number from official public records, with sources.</div>
  ${I.pop2024 ? `<p style="margin-top:10px"><b>${num(I.pop2024)}</b> people (2024 Census estimate${I.pop2020 ? `, ${pct(I.pop2024, I.pop2020)} since 2020` : ''}) · ${list.length} counties</p>` : ''}
</header>
${money}
${require('../lib/state-portals').stateBlock(st, list)}
<section id="government">
<h2>State government <span class="sub">— official sites</span></h2>
${g ? `<p>${g.website ? `Official state website: <a href="${esc(g.website)}" rel="noopener">${esc(g.website.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, ''))}</a>` : ''}${g.governor ? `<br>Governor: <a href="${esc(g.governor.url)}" rel="noopener">${esc(g.governor.name)}</a>` : ''}</p>${agencies}<p class="src">Source: <a href="${esc(g.src)}" rel="noopener">USA.gov state government directory</a>.</p>` : `<p>Not gathered yet — not hidden.</p>`}
</section>
${petitionsBlock(S.name, null, null)}
${B.voting(S.name)}
${built.length ? `<section><h2>Full County Commons sites in ${esc(S.name)}</h2><p>${built.map(c => `<a href="https://${esc(c.site)}/">${esc(c.name)}</a>`).join(' · ')} — the budget line by line, your tax bill, audits, offices and elections.</p></section>` : ''}
<section id="counties">
<h2>Every county in ${esc(S.name)} <span class="sub">— ${list.length}${built.length ? `; ★ has a full site` : ''}</span></h2>
<ul style="columns:2 220px;padding-left:18px">${list.map(c => `<li><a href="/us/${esc(st.toLowerCase())}/${esc(c.slug)}">${esc(c.name)}</a>${c.site ? ' ★' : ''} <span class="soft" style="font-size:12px">${c.pop2024 ? num(c.pop2024) : ''}</span></li>`).join('')}</ul>
<p class="src"><a href="/us">Every state</a></p>
</section>`;
  const desc = f ? (() => { const R = f.rows, gv = (l) => (R.find(x => x[0] === l) || [])[2]; return `${S.name} state government, fiscal ${f.year}: took in ${big(gv('Total revenue'))}, spent ${big(gv('Total expenditure'))} — by function, from Census records — plus official state offices, voting, and pages for all ${list.length} counties.`; })()
    : `${S.name}: official offices, voting, and public-records pages for all ${list.length} counties.`;
  return page({ title: `${S.name} state government: budget, spending, offices and all ${list.length} counties · County Commons`,
    description: desc, canonical: `https://countycommons.us/us/${st.toLowerCase()}`, body,
    jsonld: { '@context': 'https://schema.org', '@type': 'State', name: S.name, url: `https://countycommons.us/us/${st.toLowerCase()}`, containedInPlace: { '@type': 'Country', name: 'United States' } } });
}

// The transparency meter's standard: every item, the bar for "yes", who meets
// it, and the counties checked so far.
function transparencyPage() {
  const N = nat(); const T = require('../lib/transparency');
  const ex = (b) => b ? `<a href="${esc(b.url)}" rel="noopener">${esc(b.text)}</a>` : '<span class="soft">—</span>';
  const levels = T.LEVELS.map(([lv, name, sub], i) => `<h3>${i + 1}. ${esc(name)} <span class="sub">— ${esc(sub)}</span></h3>
<div style="overflow-x:auto;max-width:100%"><table class="plain"><thead><tr><th>Item</th><th>The bar for “yes”</th><th>Who meets it</th></tr></thead><tbody>${T.ITEMS.filter(x => x[3] === lv).map(([k, label, bar, , best]) => `<tr><td style="white-space:nowrap"><b>${esc(label)}</b></td><td>${esc(bar)}</td><td>${ex(best)}</td></tr>`).join('')}</tbody></table></div>`).join('');
  // Counties checked so far, by items met (only those with a website check).
  let X = null; try { X = JSON.parse(require('fs').readFileSync(path.join(__dirname, '..', '..', 'data', 'national', 'transparency-checks.json'), 'utf8')); } catch (e) { /* none */ }
  if (!N._byGeo) { N._byGeo = {}; for (const c of N.counties) N._byGeo[c.geoid] = c; }
  const rows = X ? Object.keys(X.counties).map(g => N._byGeo[g]).filter(Boolean).map(c => { const it = T.get(c).items; const v = Object.values(it); return { c, yes: v.filter(o => o.v === 'yes').length, partly: v.filter(o => o.v === 'partly').length, no: v.filter(o => o.v === 'no').length, done: v.length }; }).sort((a, b) => b.yes - a.yes || b.partly - a.partly || a.c.name.localeCompare(b.c.name)) : [];
  const S = (st) => (N.states[st] || {}).name || st;
  const body = `
<header class="page">
  <div class="eyebrow">County Commons · the United States</div>
  <h1>The transparency meter: what earns each box</h1>
  <div class="src">Everyone agrees government should be open about its money and its work. This page sets out exactly what County Commons checks on every county page, the bar for each box, and a real government that already meets that bar. A perfect score is all ${T.ITEMS.length}: every dollar traced to its receipt, and every meeting and vote on the record.</div>
</header>
<section>
<h2>How it works</h2>
<p><b>Every box a county doesn’t meet is a petition.</b> On any county page, each box that isn’t met links to a petition asking that county to publish it — counted by town, delivered to the county’s governing body at the goal, and marked answered when the box turns green. <a href="/us/ask">See every information petition →</a></p>
<p>Each item is <b>yes</b>, <b>partly</b> or <b>no</b>, with a plain note and a link to the page that proves it. An item nobody has checked says <b>not checked yet</b>, and that never counts against a county. Checks come from the budget books and state reports County Commons has read, federal and state audits, and visits to each county’s own website. We count what is public; we don’t judge why something isn’t. A county that publishes something we missed can tell us with the box on any page, and we fix it in public.</p>
<p>The bar for “yes” is set where the best governments already are, so it’s reachable. Two bars nobody has fully reached yet: the receipt behind every payment, and every payment posted the day it’s made by every county.</p>
</section>
<section>
<h2>The ${T.ITEMS.length} items</h2>
${levels}
</section>
<section>
<h2>Who sets the bar</h2>
<ul>
<li><b>Every payment, locally:</b> England’s Local Government Transparency Code 2015 makes county, district and larger parish councils post every payment over £500, card spending, and every contract and tender over £5,000, at least every three months. Many councils post monthly, as spreadsheets. <a href="https://www.gov.uk/government/publications/local-government-transparency-code-2015/local-government-transparency-code-2015" rel="noopener">The Code</a>.</li>
<li><b>Every payment, in the U.S.:</b> Checkbook NYC puts the city’s revenue, budget, payments, contracts and payroll in one place, updated daily, with a data feed, and its code is open for any government to reuse. <a href="https://www.checkbooknyc.com" rel="noopener">Checkbook NYC</a>.</li>
<li><b>Speed:</b> Brazil’s Complementary Law 131 of 2009 requires every level of government, cities included, to post spending as it happens. <a href="https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp131.htm" rel="noopener">The law</a>.</li>
<li><b>Contracts:</b> Ukraine has run public purchasing through its open ProZorro system by law since 2016. <a href="https://prozorro.gov.ua" rel="noopener">ProZorro</a>.</li>
<li><b>Budgets:</b> The International Budget Partnership’s Open Budget Survey grades eight budget documents, including a plain-language citizens budget and reports during the year; Georgia and New Zealand scored highest in 2023 (87 of 100). <a href="https://internationalbudget.org/open-budget-survey" rel="noopener">Open Budget Survey</a>.</li>
<li><b>Local finances in Texas:</b> the Comptroller’s Transparency Stars ask for five years of trends, three years of check registers, and pages on contracts, economic development deals, debt and pensions. <a href="https://comptroller.texas.gov/transparency/local/stars/" rel="noopener">Transparency Stars</a>.</li>
</ul>
</section>
<section>
<h2>Counties checked so far <span class="sub">— ${rows.length} with a website check</span></h2>
<p>Most of the ${N.counties.length.toLocaleString('en-US')} counties haven’t had a website check yet, so their pages show many “not checked yet” boxes. These are the counties we’ve looked at, most items met first. Every number links to its county’s page, where each box has its proof.</p>${T.unreadCount() ? `<p>We couldn’t read all of the website for ${T.unreadCount()} counties. Some turned our checker away, some ask automated readers to stay out, and some didn’t load. Each of those pages says so and links to the county’s own site, so you can look for yourself.</p>` : ''}
<p>${require('../lib/nogov').noneCount()} places have no county government at all, in Connecticut, Rhode Island, Massachusetts, Alaska and Hawaii. There is no county to check there. Where cities and towns govern instead, each one has its own page and its own meter instead, with the same questions. We’re checking the biggest ones first.</p>
<div style="overflow-x:auto;max-width:100%"><table class="plain"><thead><tr><th>County</th><th class="num">Met</th><th class="num">Partly</th><th class="num">Not met</th><th class="num">Not checked</th></tr></thead><tbody>${rows.map(r => `<tr><td><a href="/us/${esc(r.c.st.toLowerCase())}/${esc(r.c.slug)}#transparency">${esc(r.c.name)}, ${esc(S(r.c.st))}</a></td><td class="num">${r.yes}</td><td class="num">${r.partly}</td><td class="num">${r.no}</td><td class="num">${T.ITEMS.length - r.done}</td></tr>`).join('')}</tbody></table></div>
</section>`;
  return page({ title: 'Transparency meter: the standard, the bar for each item, and who meets it · County Commons',
    description: `The ${T.ITEMS.length}-item standard County Commons uses on every county page, from posting the budget to every payment, contract, vote and receipt, with the government that meets each bar.`,
    canonical: 'https://countycommons.us/us/transparency', body });
}

function whatWorksPage() {
  const N = nat();
  const body = `
<header class="page">
  <div class="eyebrow">County Commons · the United States</div>
  <h1>What has worked: local options with a track record</h1>
  <div class="src">Overdose deaths, the uninsured, doctor shortages, child poverty, hunger, housing, jails, bridges, broadband, jobs, schools, water, disaster losses and voter turnout — for each, approaches that cities, counties, schools and health departments have tried and evaluators have measured. Every county page shows how it compares with counties like it, and what evaluators have measured about approaches to each topic.</div>
</header>
${require('./whatworks').fullBody(null, N)}`;
  return page({ title: 'What works for local government: evidence-rated options on overdoses, health, poverty, housing, jails and more · County Commons',
    description: 'Local options with a measured track record — naloxone, crisis teams, tutoring, pretrial reminders, home visiting, hazard mitigation and more — with each clearinghouse rating, where it was done, and its limits.',
    canonical: 'https://countycommons.us/us/what-works', body });
}

// Every state with its county count, alphabetical (the opening page's state list).
function stateList() {
  const N = nat();
  return Object.keys(N.byState).map(st => ({ st, name: (N.states[st] || {}).name || st, n: N.byState[st].length })).sort((a, b) => a.name.localeCompare(b.name));
}
function countyCount() { return nat().counties.length; }

function usPage() {
  const N = nat();
  const sts = Object.keys(N.byState).sort((a, b) => (N.states[a] || {}).name.localeCompare((N.states[b] || {}).name));
  const body = `
<header class="page">
  <div class="eyebrow">County Commons · the United States</div>
  <h1>Every state and county in the United States</h1>
  <div class="src">${num(N.counties.length)} counties and county equivalents, each with a page of national public records — population, drinking water, the county jail and how to vote — and ${N.counties.filter(c => c.site).length} with a full County Commons site — built out furthest for <a href="https://clarkar.countycommons.us/">Clark County, Arkansas</a>. It's for every county, and we build more for any county on request: <a href="/us/feedback?kind=request&from=/us">ask for yours</a>; the <a href="/us/building#requested">most-requested</a> go next. Each state has its own page too: what the state government collects and spends, its official offices, and how to vote. Pick a state.</div>
</header>
<form method="get" action="/" role="search" style="display:flex;gap:8px;flex-wrap:wrap;max-width:560px;margin:0 0 10px">
  <label for="cc-find" style="flex-basis:100%;font-weight:600">Find your county</label>
  <input id="cc-find" name="q" maxlength="80" placeholder="County or town, like “Arkadelphia”" style="font-size:16px;padding:10px 12px;border:1.5px solid var(--ink);background:var(--card);color:var(--ink);flex:1;min-width:220px">
  <button type="submit" style="font-family:var(--mono);font-size:15px;font-weight:600;padding:10px 18px;background:var(--ink);color:var(--paper);border:1.5px solid var(--ink)">Search</button>
</form>
<section><ul style="columns:3 160px;padding-left:18px">${sts.map(s => `<li><a href="/us/${esc(s.toLowerCase())}">${esc((N.states[s] || {}).name || s)}</a> <span class="soft" style="font-size:12px">${N.byState[s].length}</span></li>`).join('')}</ul></section>
<section><p class="src">Sources: U.S. Census Bureau (population estimates, gazetteer), U.S. EPA SDWIS (public water systems), Vera Institute of Justice (jail data), and state election offices. Built ${esc(N.generated || '')}.</p></section>`;
  return page({ title: 'Every U.S. state and county: budgets, public records and voting · County Commons',
    description: 'Public records for every county in the United States: population, drinking water systems, county jail figures and how to vote — each cited to its source.',
    canonical: 'https://countycommons.us/us', body });
}

function sitemapUrls() {
  const N = nat();
  const out = ['https://countycommons.us/us', 'https://countycommons.us/us/what-works', 'https://countycommons.us/us/transparency', 'https://countycommons.us/us/tour', 'https://countycommons.us/us/common-ground', 'https://countycommons.us/us/term-limits', 'https://countycommons.us/us/research/towns-without-government', 'https://countycommons.us/us/research/sales-tax-clawbacks', 'https://countycommons.us/us/research/arkansas-sales-tax-breaks', 'https://countycommons.us/us/research', 'https://countycommons.us/us/act', 'https://countycommons.us/us/how', 'https://countycommons.us/us/build', 'https://countycommons.us/us/about', 'https://countycommons.us/us/copy', 'https://countycommons.us/us/license'];
  for (const st of Object.keys(N.byState)) {
    out.push(`https://countycommons.us/us/${st.toLowerCase()}`);
    for (const c of N.byState[st]) {
      out.push(`https://countycommons.us/us/${st.toLowerCase()}/${c.slug}`, `https://countycommons.us/us/${st.toLowerCase()}/${c.slug}/compare`);
      const ng = require('../lib/nogov'); if (ng.none(c)) for (const t of ng.towns(c)) out.push(`https://countycommons.us/us/${st.toLowerCase()}/${c.slug}/town/${t.slug}`);
    }
  }
  return out;
}

// The national pages' own drop-box and "still building" page (same private
// store and public fix log as the county sites).
const KINDS = { correction: 'Correct something', add: 'Add information', document: 'Send a document', request: 'Request a full site for a county', problem: 'Something’s broken', idea: 'Suggest an idea' };
function feedbackPage({ from, kind, sent, error }) {
  kind = KINDS[kind] ? kind : 'correction';
  const f = 'font-family:var(--mono);font-size:14px;padding:8px 10px;border:1.5px solid var(--ink);background:var(--card);color:var(--ink);width:100%;box-sizing:border-box';
  const body = sent ? `<header class="page"><div class="eyebrow">County Commons · help keep this honest</div><h1>Got it — thank you</h1><div class="src">A person reads every note. When one leads to a fix, it’s logged on <a href="/us/building">what’s new</a>.</div></header><section><p><a href="${esc(sent)}">Back to where you were</a></p></section>`
    : `<header class="page"><div class="eyebrow">County Commons · help keep this honest</div><h1>${esc(KINDS[kind])}</h1><div class="src">These pages are built from national public records, and they’re still being built. If something’s wrong, out of date or missing for your county or state, you’re the best fact-checker we have.</div></header>
<section><form method="POST" action="/us/feedback" style="max-width:600px;display:flex;flex-direction:column;gap:14px">
${error ? `<p class="src" style="color:var(--dead)"><b>${esc(error)}</b></p>` : ''}
<fieldset style="border:0;padding:0;margin:0;display:flex;gap:8px;flex-wrap:wrap"><legend class="src" style="margin-bottom:6px">What kind of note?</legend>${Object.entries(KINDS).map(([k, v]) => `<label style="font-size:14px;border:1.5px solid var(--ink);padding:6px 10px"><input type="radio" name="kind" value="${k}"${k === kind ? ' checked' : ''}> ${esc(v)}</label>`).join('')}</fieldset>
<label>What should change, or what’s missing?<textarea name="message" required maxlength="5000" rows="6" style="${f};margin-top:6px;font-family:inherit;font-size:15px"></textarea></label>
<label>Where can we check? <span class="src">(a link to the record or document)</span><input name="source" maxlength="500" style="${f};margin-top:6px"></label>
<label>Which page?<input name="page" value="${esc(from || '')}" maxlength="300" style="${f};margin-top:6px"></label>
<label>How to reach you <span class="src">(optional)</span><input name="contact" maxlength="200" style="${f};margin-top:6px"></label>
<label style="display:flex;gap:8px;align-items:center;font-size:14px;flex-wrap:wrap"><input type="checkbox" name="credit" value="1"> <span>Credit me by name if it leads to a fix:</span> <input name="credit_name" maxlength="80" style="${f};width:auto;flex:1;min-width:160px"></label>
<input type="text" name="website" value="" tabindex="-1" autocomplete="off" aria-hidden="true" style="position:absolute;left:-9999px;height:1px;width:1px;overflow:hidden">
<button type="submit" style="font-family:var(--mono);font-size:15px;padding:11px 20px;background:var(--ink);color:var(--paper);border:1.5px solid var(--ink);align-self:flex-start">Send it</button></form>
<p class="src" style="max-width:62ch">Saved privately on our own server and read by a person; never published or shared. A note is a lead, not an edit — we check it against the record first. Rather email? brayden.ozark@gmail.com.</p></section>`;
  return page({ title: `${KINDS[kind]} · County Commons`, description: 'Correct something, add missing information, or send a document for any county page. A person reads every note.', canonical: 'https://countycommons.us/us/feedback', body });
}
function buildingPage() {
  const B = require('../lib/building');
  const fixes = B.corrections().slice().sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const ups = B.updates().slice(0, 50), notes = B.noteStats();
  const byDay = []; for (const u of ups) { const g = byDay[byDay.length - 1]; if (g && g.date === u.date) g.items.push(u.what); else byDay.push({ date: u.date, items: [u.what] }); }
  const body = `<header class="page"><div class="eyebrow">County Commons · still building</div><h1>Still building — what’s new, and what readers helped fix</h1><div class="src">A small, independent project built in public, one record at a time.${ups.length ? ` Last update: <b>${esc(ups[0].date)}</b>.` : ''} <a href="/us/feedback?kind=correction&from=/us/building">Help keep it honest</a>.</div></header>
<section id="requested">
<h2>Built for every county <span class="sub">— the most-requested go next</span></h2>
<p>${NET.flagshipLink() ? `County Commons is built out furthest for ${NET.flagshipLink()}: the budget` : `County Commons is for every county: the budget`} line by line, audits, petitions, offices and more. Every U.S. county has a starting page, and we build more for any county on request. Each request is counted here; the counties with the most requests get built next.</p>
${(() => { const rows = B.requestRows(); return rows.length ? `<div style="overflow-x:auto;max-width:100%"><table class="plain"><thead><tr><th>County</th><th class="num">Requests</th></tr></thead><tbody>${rows.map(r => `<tr><td><a href="${esc(r.url)}">${esc(r.label)}</a></td><td class="num">${r.n}</td></tr>`).join('')}</tbody></table></div>` : '<p class="src">No requests yet — yours would be the first.</p>'; })()}
<p><a href="/us/feedback?kind=request&from=/us/building" style="font-family:var(--mono);font-size:14px;font-weight:600;padding:9px 14px;border:1.5px solid var(--ink);color:var(--ink);background:var(--card);text-decoration:none">Request more for a county</a></p>
</section>
<section><h2>Fixed thanks to readers <span class="sub">— ${fixes.length}</span></h2>${fixes.length ? fixes.map(x => `<p><b>${esc(x.date)}</b> — ${esc(x.what)} <span class="src">${x.page ? esc(x.page) : ''}${x.credit ? ` · thanks to ${esc(x.credit)}` : ''}</span></p>`).join('') : '<p>None yet — the first one could be yours.</p>'}<p class="src">Notes received across all sites: ${notes.total}. Counts only; notes stay private.</p></section>
<section><h2>Recent updates</h2>${byDay.map(g => `<p style="margin:12px 0 2px"><b>${esc(g.date)}</b></p><ul style="margin:0 0 0 18px">${g.items.map(w => `<li>${esc(w)}</li>`).join('')}</ul>`).join('')}<p class="src">From the project’s public change history: <a href="https://github.com/TiredofSleep/countycommons" rel="noopener">github.com/TiredofSleep/countycommons</a>.</p></section>`;
  return page({ title: 'Still building: what’s new on County Commons', description: 'What changed lately on County Commons, and the corrections readers sent in.', canonical: 'https://countycommons.us/us/building', body });
}

// "/us/ar/clark" -> { name: "Clark County, Arkansas", url: "/us/ar/clark" }
function countyByGeoid(geoid) { const N = nat(); if (!N._byGeo) { N._byGeo = {}; for (const c of N.counties) N._byGeo[c.geoid] = c; } const c = N._byGeo[geoid]; return c ? { name: c.name, state: (N.states[c.st] || {}).name || c.st, path: `/us/${c.st.toLowerCase()}/${c.slug}`, site: c.site || null } : null; }
function countyBySite(host) { return nat().counties.find(x => x.site === host) || null; }
function countyRec(st, slug) { const N = nat(); return (N.byState[String(st).toUpperCase()] || []).find(x => x.slug === slug) || null; }
function stateName(st) { const N = nat(); return (N.states[String(st).toUpperCase()] || {}).name || st; }
function countyName(st, slug) { const N = nat(); const c = (N.byState[String(st).toUpperCase()] || []).find(x => x.slug === slug); return c ? `${c.name}, ${(N.states[c.st] || {}).name || c.st}` : null; }

// Petitions anyone can sign from a national page: the national ones and this
// state's. County-level asks need a full county site (someone has to carry
// them to the county's own meeting), so those are offered as a request.
// The first thing on a county page: how to change something in this county.
function actionCard(c, stateName, st, slug) {
  const base = `/us/${st.toLowerCase()}/${slug}`;
  const A = require('../lib/asks'); const hasCounty = A.deliverable(c) && !require('../lib/nogov').limited(c);
  const btn = 'font-family:var(--mono);font-size:15px;font-weight:600;padding:10px 16px;border:1.5px solid var(--ink);color:var(--ink);text-decoration:none;display:inline-block;background:var(--card)';
  const dark = btn + ';background:var(--ink);color:var(--paper)';
  const tl = require('./termlimits').cfg() ? `<p class="src" style="max-width:none;margin:10px 0 0">Also, one ask for the whole country: <a href="/us/term-limits?from=${encodeURIComponent(base)}" style="font-weight:600">term limits for Congress →</a></p>` : '';
  const focus = (() => { try { if (!c.site) return ''; const k = A.tenantOf(c); return require('./focus').banner(require('../lib/corpus').load(k).county, `https://${k}.countycommons.us`); } catch (e) { return ''; } })();
  return `<section id="change">${focus}<div style="border:2px solid var(--ink);background:var(--card);padding:14px 16px">
<b style="font-size:20px">Change something in ${esc(c.name)}</b>
<p style="margin:4px 0 10px">${hasCounty ? `Sign petitions to ${esc(A.addressee(c))}, see your name added, and print the count to hand in. Or start your own, to the county, your town, your school board or the state.` : `Petition your town, your school board, the state or Congress, and print the count to hand in.`}</p>
<div style="display:flex;gap:8px;flex-wrap:wrap">${hasCounty ? `<a href="#common-ground" style="${dark}">Sign the four asks for ${esc(c.name)} ↓</a>` : ''}<a href="${base}/petition" style="${hasCounty ? btn : dark}">Petition at every level</a><a href="${base}/write" style="${btn}">Write your own</a></div>${tl}
${require('../lib/share').bar(`https://countycommons.us${base}${hasCounty ? '/common-ground' : ''}`, hasCounty ? `Four things most of us in ${c.name} can agree on. One form signs all four, and it takes a minute:` : `How to ask for change in ${c.name}, at every level:`, { label: `Share ${c.name}’s page`, image: hasCounty ? `${base}/post` : '' })}</div></section>`;
}

// A county page's petitions: everything addressed to this county's governments.
function countyPetitions(P, stateName, countyPath, countyLabel, geoid, site) {
  const A = require('../lib/asks'), hasCounty = A.deliverable({ geoid }); const key = site ? String(site).split('.')[0] : null;
  const mine = P.allPublic().filter(p => (p.tenant === 'us:' + geoid || (key && p.tenant === key)) && (p.level === 'county' || /^(city|school)-/.test(p.level)))
    .sort((a, b) => b.support - a.support);
  const st = stateName ? P.listByLevel({ level: 'state', state: stateName }) : [];
  const nat = P.listByLevel({ level: 'national' });
  const from = `?from=${encodeURIComponent(countyPath)}`;
  const url = (p) => petitionUrl(p) + (/^\/us\//.test(petitionUrl(p)) ? from : '');
  const who = (p) => p.level === 'county' ? (p.to || 'the county') : /^city-/.test(p.level) ? String(p.level).slice(5).replace(/-/g, ' ').replace(/\b\w/g, x => x.toUpperCase()) + ' (town)' : 'a school board';
  const li = (p) => `<div class="issue" style="display:block"><a href="${esc(url(p))}" style="color:inherit;text-decoration:none"><b>${esc(p.title)}</b></a><p class="src" style="margin:4px 0 0">To ${esc(who(p))} · ${p.support.toLocaleString('en-US')} signed · <a href="${esc(url(p))}">Sign →</a></p></div>`;
  return `
<section id="petitions">
<h2>Petitions in ${esc(countyLabel)} <span class="sub">— to ${hasCounty ? 'the county, its towns and its' : 'its towns and'} school boards</span></h2>
${mine.length ? mine.slice(0, 12).map(li).join('') + (mine.length > 12 ? `<p class="src">and ${mine.length - 12} more on <a href="${countyPath}/petition">the every-level page</a>.</p>` : '') : `<p>No resident petitions here yet. <a href="${countyPath}/write?kind=petition" style="font-weight:600">Start the first one →</a></p>`}
<p style="margin:8px 0 0"><a href="${countyPath}/write?kind=petition" style="font-weight:600">Start a petition for ${esc(countyLabel)} →</a></p>
${st.length || nat.length ? `<p class="src" style="max-width:none">Also open, and counted from ${esc(countyLabel)}: ${st.length ? `${st.length} to ${esc(stateName)} lawmakers` : ''}${st.length && nat.length ? ' and ' : ''}${nat.length ? `${nat.length} to Congress` : ''}. <a href="${countyPath}/petition">See them by level →</a></p>` : ''}
</section>`;
}

function petitionsBlock(stateName, countyPath, countyLabel, geoid, site) {
  const P = require('../priorities');
  if (countyPath && geoid) return countyPetitions(P, stateName, countyPath, countyLabel, geoid, site);
  const local = geoid ? P.listByLevel({ tenant: 'us:' + geoid, level: 'county' }) : [];
  const nat = P.listByLevel({ level: 'national' });
  const st = stateName ? P.listByLevel({ level: 'state', state: stateName }) : [];
  if (!nat.length && !st.length && !local.length) return '';
  const from = countyPath ? `?from=${encodeURIComponent(countyPath)}` : '';
  const li = (p, goal) => `<div class="issue" style="display:block"><a href="/us/petitions/${esc(p.id)}${from}" style="color:inherit;text-decoration:none"><b>${esc(p.title)}</b></a><p class="src" style="margin:4px 0 0">${p.support.toLocaleString('en-US')} signed · goal ${goal.toLocaleString('en-US')} · <a href="/us/petitions/${esc(p.id)}${from}#sign">Read and sign →</a></p></div>`;
  return `
<section id="petitions">
<h2>Petitions you can sign${countyLabel ? ` from ${esc(countyLabel)}` : ''} <span class="sub">— counted by county, delivered at the goal</span></h2>
${local.length ? `<h3 style="margin-top:6px">${esc(countyLabel)} <span class="sub">— to ${esc(local[0].to || 'the county’s governing body')}</span></h3>${local.map(p => li(p, p.goal || 100)).join('')}` : ''}
${site ? `<p class="src" style="max-width:none">${esc(countyLabel)} has a full County Commons site with more petitions to its own officials: <a href="https://${esc(site)}/petitions">${esc(site)}/petitions</a>.</p>` : ''}
${st.length ? `<h3 style="margin-top:6px">All of ${esc(stateName)} <span class="sub">— to ${esc(stateName)} lawmakers and the governor</span></h3>${st.map(p => li(p, 2500)).join('')}` : ''}
${nat.length ? `<h3 style="margin-top:10px">Nationwide <span class="sub">— to Congress</span></h3>${nat.map(p => li(p, 5000)).join('')}` : ''}
<p class="src" style="max-width:none"><a href="/us/petitions">Search every petition in the country →</a></p>
<p class="src" style="max-width:none">Signatures are counted by the county they come from, so lawmakers can see where people want it. More county petitions — camera rules, court-date reminders, meetings online — run on full county sites, where someone can carry them to the county’s own meeting.${countyPath && !site ? ` <a href="/us/feedback?kind=request&from=${encodeURIComponent(countyPath)}">Request a full site${countyLabel ? ` for ${esc(countyLabel)}` : ''}</a>.` : ''}</p>
</section>`;
}

// Signing without a county page behind it (a link shared on Facebook): pick the
// state and type the county; the server matches it to a real county.
function countyChooser(p, f) {
  const N = nat();
  const st = p.level === 'state' ? Object.keys(N.states).find(k => N.states[k].name === p.state) : null;
  const states = Object.entries(N.states).sort((a, b) => a[1].name.localeCompare(b[1].name));
  const names = st ? (N.byState[st] || []).map(c => c.name) : [];
  return `<form method="post" action="/us/petitions/${esc(p.id)}/sign" style="display:grid;gap:8px;max-width:520px">
  <p style="margin:0">Your signature is counted for your county, so lawmakers see where people want it.</p>
  ${st ? `<input type="hidden" name="st" value="${esc(st)}">` : `<label><b>Your state</b><select name="st" required style="${f}"><option value="">Choose…</option>${states.map(([k, s]) => `<option value="${esc(k)}">${esc(s.name)}</option>`).join('')}</select></label>`}
  <label><b>Your county</b>${st ? ` <span class="soft">(in ${esc(p.state)})</span>` : ''}<input name="county_name" required maxlength="60" list="cc-counties" placeholder="e.g. Pulaski County" style="${f}"></label>
  ${names.length ? `<datalist id="cc-counties">${names.map(n => `<option value="${esc(n)}">`).join('')}</datalist>` : ''}
  <label><b>Your name</b><input name="name" required maxlength="60" autocomplete="name" style="${f}"></label>
  <label><b>Your town</b><input name="town" required maxlength="60" autocomplete="address-level2" style="${f}"></label>
  <label>Email <span class="soft">(optional — to hear when it’s delivered and answered)</span><input name="email" type="email" maxlength="120" style="${f}"></label>
  ${require('./local').fieldsFor(p, f + ';display:block', p.level === 'national' || p.level === 'state' ? 'your county' : null)}
  <label style="display:flex;gap:8px;align-items:flex-start"><input type="checkbox" name="deliver" value="1" style="margin-top:4px"> <span>Put my name and town on the copy delivered to officials. <span class="soft">(Unchecked: counted by county only.)</span></span></label>
  <label style="display:flex;gap:8px;align-items:flex-start"><input type="checkbox" name="show" value="1" style="margin-top:4px"> <span><b>Show my name on the petition</b>, as first name, last initial and town (like “Maria G., Arkadelphia”). <span class="soft">(Unchecked: you’re counted, but your name isn’t shown.)</span></span></label>
  <div style="position:absolute;left:-9999px" aria-hidden="true"><input name="website" tabindex="-1" autocomplete="off"></div>
  <button type="submit" style="justify-self:start;font-family:var(--mono);font-size:16px;font-weight:600;padding:12px 22px;background:var(--ink);color:var(--paper);border:0">Sign the petition</button>
  <p class="src" style="margin:0">Your email is never shown. Your name and town are shown only if you check the box above, and only as first name, last initial and town. Nothing is sold or shared.</p>
</form>`;
}
// "/us/ar/pulaski" from a state code and a typed county name ("Pulaski", "Pulaski County").
function matchCounty(st, typed) {
  const N = nat(); const list = N.byState[String(st || '').toUpperCase()] || [];
  const norm = (s) => String(s || '').toLowerCase().replace(/\b(county|parish|borough|census area|city and borough|municipality)\b/g, '').replace(/^st\.? /, 'saint ').replace(/[^a-z]/g, '');
  const want = norm(typed); if (!want) return null;
  // Connecticut's old county names go to a page that picks the planning region.
  if (String(st).toUpperCase() === 'CT' && ['hartford', 'newhaven', 'fairfield', 'litchfield', 'middlesex', 'newlondon', 'tolland', 'windham'].includes(want)) return '/us/ct/' + want.replace(/^new/, 'new-');
  const c = list.find(x => norm(x.name) === want || norm(x.name).replace(/planningregion$/, '') === want);
  return c ? `/us/${c.st.toLowerCase()}/${c.slug}` : null;
}

// The sign page for a state or national petition, on the national pages.
// "Ask your county to publish it": every information ask, and a chooser that
// takes anyone to their own county's petition (shareable without a county).
function askPage(campId, { error } = {}) {
  const A = require('../lib/asks'); const T = require('../lib/transparency');
  const C = campaignsFile(); const N = nat();
  const asks = C.campaigns.filter(c => c.level === 'county' && !c.hold && (c.meter || c.common));
  const camp = campId ? asks.find(c => c.id === campId) : null;
  if (campId && !camp) return null;
  const gen = (t) => String(t).replace(/\{county\}’s/g, 'your county’s').replace(/\{county\}/g, 'your county');
  const states = Object.entries(N.states).sort((a, b) => a[1].name.localeCompare(b[1].name));
  const f = 'font-size:16px;padding:8px;width:100%;box-sizing:border-box';
  const chooser = (id) => `<form method="get" action="/us/ask/${esc(id)}" style="display:grid;gap:8px;max-width:520px">
  <label><b>Your state</b><select name="st" required style="${f}"><option value="">Choose…</option>${states.map(([k, s]) => `<option value="${esc(k)}">${esc(s.name)}</option>`).join('')}</select></label>
  <label><b>Your county</b><input name="county" required maxlength="60" placeholder="e.g. Pulaski County" style="${f}"></label>
  <button type="submit" style="justify-self:start;font-family:var(--mono);font-size:16px;font-weight:600;padding:12px 22px;background:var(--ink);color:var(--paper);border:0">Go to my county’s petition</button>
</form>`;
  const items = (c) => (c.meter || []).map(k => (T.ITEMS.find(x => x[0] === k) || [])[1]).filter(Boolean).join(', ');
  const body = camp ? `
<header class="page"><div class="eyebrow">County Commons · ask your county</div>
<h1>${esc(gen(camp.title))}</h1>
<div class="src" style="font-size:15px">A petition to your county’s governing body, started by ${esc(C.started_by)}. Each county has its own copy, counted and delivered to its own officials.</div></header>
<section><h2>Why it matters</h2><p>${esc(gen(camp.why))}</p>${require('./petitions').sourcesLine({ src: camp.src, campaign: camp.id })}
${camp.meter ? `<p class="src" style="max-width:none">Transparency meter items this covers: ${esc(items(camp))}. <a href="/us/transparency">What earns each box →</a></p>` : ''}</section>
<section id="sign"><h2>Find your county’s petition</h2>
${error ? `<p class="src" style="color:var(--dead)">We couldn’t find that county in that state. Check the spelling, like “Pulaski County”.</p>` : ''}
${chooser(camp.id)}</section>
<section><p class="src" style="max-width:none"><a href="/us/ask">Every information petition →</a></p></section>` : `
<header class="page"><div class="eyebrow">County Commons · ask your county</div>
<h1>Ask your county to publish it</h1>
<div class="src" style="font-size:15px">Every county page has a transparency meter. Each box a county doesn’t meet yet is a petition here: sign it for your county, and at the goal it’s delivered to your county’s governing body, with the answer posted. When the county publishes it, the box turns green. After you sign, you can print a letter to your county’s elected officials and, in ${(() => { const n = require('../lib/requests').states().map(stateName).sort(); return n.length > 1 ? n.slice(0, -1).join(', ') + ' and ' + n[n.length - 1] : n[0] || 'some states'; })()}, one precise public records request for the records themselves, filed once per county with its answer posted for everyone.</div></header>
<section>${asks.map(c => `<div class="issue" style="display:block"><a href="/us/ask/${esc(c.id)}" style="color:inherit;text-decoration:none"><b>${esc(gen(c.title))}</b></a><p class="src" style="margin:4px 0 0">${c.meter ? `Covers: ${esc(items(c))} · ` : ""}<a href="/us/ask/${esc(c.id)}">Find your county’s petition →</a></p></div>`).join('')}
<p class="src" style="max-width:none">Every petition is started by ${esc(C.started_by)}, and asks for what the best governments already publish. <a href="/us/transparency">The standard, and who meets each bar →</a> · <a href="/us/petitions">Every other petition →</a></p></section>`;
  return page({ title: camp ? `Ask your county: ${gen(camp.title)} · County Commons` : 'Ask your county to publish it: information petitions for every county · County Commons',
    description: camp ? gen(camp.why).slice(0, 200) : 'Petitions asking every U.S. county to publish its budget, payments, contracts, votes, records requests and more, each tied to the County Commons transparency meter.',
    canonical: `https://countycommons.us/us/ask${camp ? '/' + camp.id : ''}`, body });
}

// On an information ask: what the transparency meter found in this county.
function meterFound(p) {
  if (!p.campaign || p.level !== 'county' || !/^us:/.test(String(p.tenant))) return '';
  const camp = require('../lib/asks').byId(p.campaign); if (!camp || !camp.meter) return '';
  const N = nat(); const c = N.counties.find(x => x.geoid === String(p.tenant).slice(3)); if (!c) return '';
  const T = require('../lib/transparency'); const it = T.get(c).items;
  const MARK = { yes: ['✓', 'Yes', 'var(--sourced)'], partly: ['◐', 'Partly', 'var(--partial)'], no: ['✗', 'No', 'var(--dead)'] };
  const rows = camp.meter.map(k => { const def = T.ITEMS.find(x => x[0] === k); if (!def) return ''; const o = it[k], m = o && MARK[o.v];
    return `<li><b>${esc(def[1])}:</b> ${m ? `<span style="color:${m[2]}">${m[0]} ${m[1]}.</span> ${esc(o.note || '')}${o.url ? ` <a href="${esc(o.url)}" rel="noopener" class="soft" style="font-size:12px">source</a>` : ''}` : '<span class="soft">Not checked yet.</span>'} <span class="soft" style="font-size:12.5px">The bar: ${esc(def[2])}</span></li>`; }).join('');
  return `<h3>What County Commons found in ${esc(c.name)}</h3><ul>${rows}</ul><p class="src" style="max-width:none">From the <a href="/us/${esc(c.st.toLowerCase())}/${esc(c.slug)}#transparency">transparency meter</a>. When ${esc(c.name)} posts it, the box turns green and this petition is marked answered. <a href="/us/transparency">What earns each box →</a></p>`;
}
// The state's own rule for delivering a petition at this level (config/civic-law.json), in a sentence or two.
function deliverHow(p, home) {
  const st = home ? home.path.split('/')[2].toUpperCase() : ((stateList().find(s => s.name === p.state) || {}).st || '');
  const L = st && require('../lib/civiclaw').law(st); if (!L) return '';
  // First two sentences; a period inside a cite like "(T.C.A. § 8-44-112)" doesn't end one.
  const two = (t) => String(t || '').split(/(?<=[a-z0-9)]\.)\s+(?=[A-Z])/).slice(0, 2).join(' ').trim();
  const lv = String(p.level || '');
  let t = '';
  if (lv === 'county') t = L.comment && L.comment.text ? 'Speaking at the meeting in ' + stateName(st) + ': ' + two(L.comment.text) : '';
  else if (/^city-/.test(lv)) t = L.city && L.city.introduce ? 'How cities take up a proposal in ' + stateName(st) + ': ' + two(L.city.introduce) : '';
  else if (/^school-/.test(lv)) t = 'School boards meet in public under ' + stateName(st) + '’s open meetings law. Ask the district office how to sign up for public comment.';
  else if (lv === 'state') t = L.state && L.state.testify ? 'Testifying in ' + stateName(st) + ': ' + two(L.state.testify) : '';
  return t ? esc(t) + ' <a href="' + (home ? home.path + '/petition' : '/us/how') + '">The full rules →</a>' : '';
}

function usPetitionPage(p, { from, mine, signed, error, action, link: linkOver, rank, participant, local, who }) {
  const LOC = require('./local'); who = LOC.levels(p).includes(who) ? who : null;
  const P = require('../priorities');
  const r = p.campaign ? P.campaignRollup(p.campaign) : null;
  const isCity = /^city-/.test(String(p.level)), isSchool = /^school-/.test(String(p.level));
  const isCounty = p.level === 'county' || isCity || isSchool;
  const home = isCounty ? countyByGeoid(String(p.tenant).slice(3)) : null;
  if (home) from = home.path; // a county petition is signed by that county's residents
  const sd = isSchool && home ? (() => { const m = /^\/us\/([a-z]{2})\/([a-z0-9-]+)$/.exec(home.path); const cr = m && countyRec(m[1], m[2]); const x = cr && require('../lib/districts').byId(cr, String(p.level).slice(7)); return x ? x.label : null; })() : null;
  const to = isSchool ? (p.to || `the ${sd || 'school district'} school board`) : isCity ? (p.to || `the ${String(p.level).slice(5).replace(/-/g, ' ').replace(/\b\w/g, (x) => x.toUpperCase())} city or town council`) : isCounty ? (p.to || 'the county’s governing body') : p.level === 'national' ? 'your members of Congress' : `${p.state} state legislators and the governor`;
  const goal = isCounty ? (p.goal || 100) : p.level === 'national' ? 5000 : 2500;
  const m = /^\/us\/([a-z]{2})\/([a-z0-9-]+)$/.exec(from || '');
  const fromName = m ? countyName(m[1], m[2]) : null;
  const link = linkOver || `https://countycommons.us/us/petitions/${p.id}`;
  const places = r ? r.bySite.map(([k, n]) => [require('./petitions').placeName(k), n]).filter(([k]) => k).slice(0, 15) : [];
  const pct = Math.min(100, Math.round(p.support / goal * 100));
  const f = 'font-size:16px;padding:8px;width:100%;box-sizing:border-box';
  const btn = 'font-family:var(--mono);font-size:14px;font-weight:600;padding:8px 14px;border:1.5px solid var(--ink);color:var(--ink);text-decoration:none';
  const sols = require('../solutions').listForPetition(p.id);
  const err = { name: 'Please add your name — like signing a paper petition.', town: 'Please add your town.', county: 'We couldn’t find that county in that state — check the spelling, like “Pulaski County”.', junk: 'That didn’t look like a real signature.' }[error] || '';
  const body = `
<header class="page"><div class="eyebrow">County Commons · ${isCounty && home ? esc(home.name + ', ' + home.state) + ' petition' : p.level === 'national' ? 'national petition' : esc(p.state) + ' petition'}</div>
<h1>${esc(p.title)}</h1>
<div class="src" style="font-size:15px">A petition to <b>${esc(to)}</b>, started by ${esc(p.by || 'a resident')}.</div>
${require('../lib/share').bar(link, `Sign this petition: ${p.title}`, { label: 'Share it with neighbors', subject: 'Sign: ' + p.title })}</header>
<section id="sign">
${require('../lib/milestone').block(p.support, goal, `At the goal it’s printed, with the count by ${isCounty ? 'town' : 'county'}, and ${isCounty ? `sent by mail and email to ${esc(to)}` : `delivered to the offices of ${esc(to)}`}, and their answer is posted here.`)}
${places.length ? `<p class="src" style="max-width:none">Signed from: ${places.map(([k, n]) => `${esc(k)} <b>${n}</b>`).join(' · ')}</p>` : ''}
${LOC.counts(p, { here: `/us/petitions/${p.id}${from ? '?from=' + encodeURIComponent(from) : ''}`, who, print: p.campaign && home && require('../lib/asks').byId(p.campaign) ? `${home.path}/ask/${p.campaign}/print` : `/us/petitions/${p.id}/print` })}
${require('./printcount').signers(LOC.narrow(p, who))}
${mine ? `<p style="font-size:17px"><b>✓ You’ve signed this petition.</b> ${signed ? `You’re signer #${(rank || p.support).toLocaleString('en-US')}. Thank you — now pass it on.` : ''}</p>${LOC.after(p, { participant, status: local, action: `/us/petitions/${p.id}/local`, back: linkOver && action ? action.replace(/\/sign$/, '') : '', from, f: f + ';display:block', dark: btn + ';background:var(--ink);color:var(--paper)' })}` : `
<h2 style="text-transform:none;letter-spacing:0">Sign${fromName ? ` from ${esc(fromName)}` : ''}</h2>
${err ? `<p class="src" style="color:var(--dead)">${esc(err)}</p>` : ''}
${fromName ? `<form method="post" action="${esc(action || '/us/petitions/' + p.id + '/sign')}" style="display:grid;gap:8px;max-width:520px">
  <input type="hidden" name="from" value="${esc(from)}">
  <label><b>Your name</b><input name="name" required maxlength="60" autocomplete="name" style="${f}"></label>
  <label><b>Your town</b> <span class="soft">(in ${esc(fromName)})</span><input name="town" required maxlength="60" autocomplete="address-level2" style="${f}"></label>
  <label>Email <span class="soft">(optional — to hear when it’s delivered and answered)</span><input name="email" type="email" maxlength="120" style="${f}"></label>
  ${require('./local').fieldsFor(p, f + ';display:block', p.level === 'national' || p.level === 'state' ? 'your county' : null)}
  <label style="display:flex;gap:8px;align-items:flex-start"><input type="checkbox" name="deliver" value="1" style="margin-top:4px"> <span>Put my name and town on the copy delivered to officials. <span class="soft">(Unchecked: counted by county only.)</span></span></label>
  <label style="display:flex;gap:8px;align-items:flex-start"><input type="checkbox" name="show" value="1" style="margin-top:4px"> <span><b>Show my name on the petition</b>, as first name, last initial and town (like “Maria G., Arkadelphia”). <span class="soft">(Unchecked: you’re counted, but your name isn’t shown.)</span></span></label>
  <div style="position:absolute;left:-9999px" aria-hidden="true"><input name="website" tabindex="-1" autocomplete="off"></div>
  <button type="submit" style="justify-self:start;font-family:var(--mono);font-size:16px;font-weight:600;padding:12px 22px;background:var(--ink);color:var(--paper);border:0">Sign the petition</button>
  <p class="src" style="margin:0">Your email is never shown. Your name and town are shown only if you check the box above, and only as first name, last initial and town. Nothing is sold or shared.</p>
</form>` : countyChooser(p, f)}`}
</section>
${require('./printcount').trail({ official: require('./paperwork').officialFor(p), mine, to, how: deliverHow(p, home), write: home && isCounty ? `${home.path}/write?p=${encodeURIComponent(p.id)}` : null, share: `<a href="https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(link + '?via=fb')}" rel="noopener">Facebook</a> · <a href="sms:?&body=${encodeURIComponent('Sign: ' + p.title + ' ' + link + '?via=text')}">Text</a> · <a href="mailto:?subject=${encodeURIComponent('Sign: ' + p.title)}&body=${encodeURIComponent(link + '?via=email')}">Email</a>`, print: p.campaign && home && require('../lib/asks').byId(p.campaign) ? `${home.path}/ask/${p.campaign}/print` : `/us/petitions/${p.id}/print`, solutions: { href: `/us/petitions/${p.id}/solutions`, count: sols.length } })}
<section>
<h2>Why it matters</h2><p style="white-space:pre-line">${esc(p.why)}</p>
${meterFound(p)}
${require('./petitions').sourcesLine(p)}
${require('./petitions').solutionBox(p)}
${require('./petition-solutions').strip(`/us/petitions/${p.id}`, sols)}
</section>
${require('./requests').forPetition(p)}
<section id="share">
<h2>Share it</h2>
<div style="display:flex;gap:8px;flex-wrap:wrap"><a href="https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(link + '?via=fb')}" rel="noopener" style="${btn};background:var(--ink);color:var(--paper)">Share on Facebook</a><a href="sms:?&body=${encodeURIComponent('Sign: ' + p.title + ' ' + link + '?via=text')}" style="${btn}">Text it</a><a href="mailto:?subject=${encodeURIComponent('Sign: ' + p.title)}&body=${encodeURIComponent(link + '?via=email')}" style="${btn}">Email it</a></div>
<p class="src" style="max-width:none">This is a petition to elected officials. It doesn’t put anything on the ballot. Signatures are counted, not verified — one per browser — and the delivered copy removes duplicates. ${p.campaign ? `<a href="https://clarkar.countycommons.us/petitions/shared/${esc(p.campaign)}">Every place it’s open</a> · ` : ''}<a href="/us">Every county</a></p>
</section>`;
  return page({ title: `Sign: ${p.title} · County Commons`, description: p.support < 5 ? `A petition to ${to}. Be one of the first to sign — counted by county, delivered at ${goal.toLocaleString('en-US')} signatures.` : `${p.support.toLocaleString('en-US')} people have signed this petition to ${to}. Goal: ${goal.toLocaleString('en-US')}.`, canonical: link, body });
}

// ---- The national petitions directory: every shared ask, searchable ----
function campaignsFile() { try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'config', 'campaigns.json'), 'utf8')); } catch (e) { return { campaigns: [] }; } }
const genericTitle = (t) => String(t || '').replace(/\{county\}/g, 'each county').replace(/\{state\}/g, 'each state');
const LEVEL = { county: 'To county officials', state: 'To state lawmakers', national: 'To Congress' };
// Where a petition lives: a county site, or these national pages.
function petitionUrl(p) {
  if (p.id === 'congress-term-limits') return '/us/term-limits'; // has its own page and form
  if (p.level === 'national' || p.level === 'state' || /^us:/.test(String(p.tenant))) return `/us/petitions/${p.id}`;
  return `https://${p.tenant}.countycommons.us/petitions/${p.id}`;
}

function petitionsDirectory({ q, st }) {
  const P = require('../priorities');
  const C = campaignsFile();
  const N = nat();
  const stateName = st && N.states[st] ? N.states[st].name : null;
  const f = 'font-size:16px;padding:8px;border:1.5px solid var(--ink);background:var(--card);color:var(--ink)';
  let results = '';
  if (q) {
    const r = P.searchPublic(q, { state: stateName });
    const camp = (c) => { const meta = C.campaigns.find(x => x.id === c.campaign) || {}; return `<div class="issue" style="display:block"><span class="chip">${esc(LEVEL[meta.level] || 'Petition')}</span> <a href="/us/petitions/shared/${esc(c.campaign)}" style="color:inherit;text-decoration:none"><b>${esc(genericTitle(meta.title || c.sample.title))}</b></a><p class="src" style="margin:4px 0 0">Open in ${c.copies.toLocaleString('en-US')} place${c.copies === 1 ? '' : 's'}${stateName ? ` in ${esc(stateName)}` : ''} · ${require('../lib/milestone').shared(c.support, c.starter, c.copies)} · <a href="/us/petitions/shared/${esc(c.campaign)}${st ? `?state=${esc(st)}` : ''}">find yours →</a></p></div>`; };
    const one = (p) => `<div class="issue" style="display:block"><a href="${esc(petitionUrl(p))}" style="color:inherit;text-decoration:none"><b>${esc(p.title)}</b></a><p class="src" style="margin:4px 0 0">${esc(require('./petitions').placeName(p.tenant) || p.state || '')} · ${p.support.toLocaleString('en-US')} signed${p.by ? ` · started by ${esc(p.by)}` : ''}</p></div>`;
    results = `<section id="results"><h2>Results for “${esc(q)}”${stateName ? ` in ${esc(stateName)}` : ''} <span class="sub">— ${r.campaigns.length + r.petitions.length}</span></h2>
${r.campaigns.map(camp).join('')}${r.petitions.map(one).join('')}
${!r.campaigns.length && !r.petitions.length ? `<p>No petitions match. Try fewer words${stateName ? ', or search all states' : ''}.</p>` : ''}</section>`;
  }
  const rows = C.campaigns.filter(c => !c.hold).map(c => ({ c, r: P.campaignRollup(c.id) })).filter(x => x.r.copies.length);
  const group = (lvl) => rows.filter(x => x.c.level === lvl).sort((a, b) => b.r.total - a.r.total || b.r.copies.length - a.r.copies.length)
    .map(({ c, r }) => `<tr><td><a href="/us/petitions/shared/${esc(c.id)}">${esc(genericTitle(c.title))}</a></td><td class="num">${r.copies.length.toLocaleString('en-US')}</td><td class="num">${r.total.toLocaleString('en-US')}</td></tr>`).join('');
  const table = (lvl, head) => `<h3 style="margin-top:14px">${head}</h3><div style="overflow-x:auto;max-width:100%"><table class="plain"><thead><tr><th>Petition</th><th class="num">Places open</th><th class="num">Signed</th></tr></thead><tbody>${group(lvl)}</tbody></table></div>`;
  // Term limits has its own page and is only stored once someone signs, so the campaign list above never shows it.
  const TL = require('./termlimits'), tlc = TL.cfg();
  const tlSigned = tlc ? ((P.getPublic(TL.NAT_ID) || {}).support || 0) : 0;
  const tlBox = tlc ? `<div class="issue" style="display:block"><span class="chip">To Congress and your state</span> <a href="/us/term-limits"><b>Term limits for Congress</b></a><p class="src" style="margin:4px 0 0">One form, open in every state · ${tlSigned ? tlSigned.toLocaleString('en-US') + ' signed' : 'be one of the first to sign'} · <a href="/us/term-limits">read it and sign →</a></p></div>` : '';
  const tlHit = tlc && q && !P.getPublic(TL.NAT_ID) && /term|limit|congress/i.test(q);
  const states = Object.entries(N.states).sort((a, b) => a[1].name.localeCompare(b[1].name));
  const body = `
<header class="page"><div class="eyebrow">County Commons · petitions</div>
<h1>Petitions across the country</h1>
<div class="src">Residents’ requests to their county, their state and Congress. Many are shared: the same ask is open in many places at once, each copy addressed to that place’s own officials and counted toward its own goal. Every petition says who started it.</div></header>
<section>
<form method="get" action="/us/petitions" style="display:flex;gap:8px;flex-wrap:wrap;align-items:flex-end">
  <label style="flex:1;min-width:220px"><b>Search petitions</b><br><input name="q" value="${esc(q || '')}" placeholder="jail, water, gardens, checkbook…" style="${f};width:100%"></label>
  <label><b>State</b><br><select name="st" style="${f}"><option value="">All states</option>${states.map(([k, s]) => `<option value="${esc(k)}"${k === st ? ' selected' : ''}>${esc(s.name)}</option>`).join('')}</select></label>
  <button type="submit" style="font-family:var(--mono);font-size:15px;font-weight:600;padding:10px 18px;background:var(--ink);color:var(--paper);border:0">Search</button>
</form>
</section>
${tlHit ? results.replace(/— 0<\/span>/, '— 1</span>').replace(/<p>No petitions match\.[^<]*<\/p>/, '').replace('</h2>', () => '</h2>' + tlBox) : results}
<section id="shared">
<h2>Shared petitions</h2>
${tlBox}
${table('national', 'To Congress')}
${table('state', 'To state lawmakers')}
${table('county', 'To county officials — open in every county with a site')}
<p class="src">Find your county’s page at <a href="/us">countycommons.us/us</a> to sign one from there; signatures are counted by county.</p>
</section>`;
  return page({ title: q ? `Petitions matching “${q}” · County Commons` : 'Petitions across the country: search every county, state and national petition · County Commons',
    description: 'Search residents’ petitions to their county, their state and Congress — shared asks open in thousands of counties, counted by county, each with who started it and its sources.',
    canonical: 'https://countycommons.us/us/petitions' + (q ? `?q=${encodeURIComponent(q)}${st ? `&st=${st}` : ''}` : ''), body });
}

// One shared ask: every place it's open, by state, then by county.
function sharedRollupPage(campId, st) {
  const P = require('../priorities');
  const C = campaignsFile();
  const meta = C.campaigns.find(c => c.id === campId && !c.hold); if (!meta) return null;
  const r = P.campaignRollup(campId); if (!r.copies.length) return null;
  const N = nat();
  const where = (p) => /^us:/.test(String(p.tenant)) ? countyByGeoid(String(p.tenant).slice(3)) : (() => { const n = require('./petitions').placeName(p.tenant); return n ? { name: n.split(', ')[0], state: n.split(', ').slice(1).join(', ') } : null; })();
  const rows = r.copies.map(p => ({ p, w: p.level === 'state' ? { name: p.state, state: p.state } : p.level === 'national' ? { name: 'United States', state: '' } : where(p) })).filter(x => x.w);
  const byState = {}; for (const x of rows) { const s = x.w.state || '—'; (byState[s] = byState[s] || { n: 0, sig: 0, list: [] }); byState[s].n++; byState[s].sig += x.p.support; byState[s].list.push(x); }
  const stName = st && N.states[st] ? N.states[st].name : null;
  const pick = stName && byState[stName];
  const body = `
<header class="page"><div class="eyebrow">County Commons · shared petition</div>
<h1>${esc(genericTitle(meta.title))}</h1>
<div class="src">${esc(LEVEL[meta.level] || '')}. Open in <b>${r.copies.length.toLocaleString('en-US')}</b> place${r.copies.length === 1 ? '' : 's'} — ${require('../lib/milestone').shared(r.total, r.starter, r.copies.length)}. Each copy goes to that place’s own officials and counts toward its own goal. Started by ${esc(C.started_by || 'County Commons')}.</div></header>
${meta.level === 'national' ? `<section><p><a href="/us/petitions/${esc(r.copies[0].id)}"><b>Read and sign →</b></a></p></section>` : ''}
${pick ? `<section><h2>${esc(stName)} <span class="sub">— ${pick.n} place${pick.n === 1 ? '' : 's'}</span></h2>
<div style="overflow-x:auto;max-width:100%"><table class="plain"><tbody>${pick.list.sort((a, b) => a.w.name.localeCompare(b.w.name)).map(x => `<tr><td><a href="${esc(petitionUrl(x.p))}">${esc(x.w.name)}</a></td><td class="num">${x.p.support} signed</td></tr>`).join('')}</tbody></table></div>
<p class="src"><a href="/us/petitions/shared/${esc(campId)}">All states</a></p></section>` : ''}
${meta.level !== 'national' ? `<section><h2>By state <span class="sub">— pick yours to find your ${meta.level === 'state' ? 'state’s' : 'county’s'} copy</span></h2>
<div style="overflow-x:auto;max-width:100%"><table class="plain"><thead><tr><th>State</th><th class="num">Places</th><th class="num">Signed</th></tr></thead><tbody>${Object.entries(byState).sort((a, b) => a[0].localeCompare(b[0])).map(([s, x]) => { const code = Object.keys(N.states).find(k => N.states[k].name === s); return `<tr><td>${code ? `<a href="/us/petitions/shared/${esc(campId)}?state=${esc(code)}">${esc(s)}</a>` : esc(s)}</td><td class="num">${x.n}</td><td class="num">${x.sig}</td></tr>`; }).join('')}</tbody></table></div></section>` : ''}
<section><p class="src">${(meta.src || []).length ? `Sources for the facts in this petition: ${meta.src.map(s => `<a href="${esc(/^\//.test(s.url) ? NET.siteUrl(NET.net().flagship) + s.url : s.url)}" rel="noopener">${esc(s.label || s.url)}</a>`).join(' · ')}. ` : ''}<a href="/us/petitions">All petitions</a> · This is a petition to elected officials. It doesn’t put anything on the ballot.</p></section>`;
  return page({ title: `${genericTitle(meta.title)} — shared petition · County Commons`,
    description: `A shared petition open in ${r.copies.length} places: ${genericTitle(meta.title)}. Find your county’s or state’s copy.`,
    canonical: `https://countycommons.us/us/petitions/shared/${campId}${pick ? `?state=${st}` : ''}`, body });
}

// Every petition page the national pages own, for the sitemap.
function petitionSitemapUrls() {
  const P = require('../priorities');
  const out = ['https://countycommons.us/us/petitions'];

  for (const c of campaignsFile().campaigns) if (!c.hold && (!c.meter || P.campaignRollup(c.id).copies.length)) out.push(`https://countycommons.us/us/petitions/shared/${c.id}`);
  out.push('https://countycommons.us/us/ask'); for (const c of campaignsFile().campaigns) if (!c.hold && (c.meter || c.common) && c.level === 'county') out.push(`https://countycommons.us/us/ask/${c.id}`);
  for (const p of P.allPublic()) if (petitionUrl(p).startsWith('/us/')) out.push('https://countycommons.us' + petitionUrl(p));
  return out;
}


// The copy-it and license pages, on the national pages (links point at national routes).
function docPage(file, slug, description) {
  const md = fs.readFileSync(path.join(ROOT, file), 'utf8');
  const title = (md.match(/^#\s+(.+?)\s*$/m) || [])[1] || slug;
  const html = require('../lib/md').mdToHtml(md)
    .replace(/href="\/feedback/g, 'href="/us/feedback').replace(/href="\/copy"/g, 'href="/us/copy"')
    .replace(/href="\/license"/g, 'href="/us/license"').replace(/href="\/never"/g, `href="${NET.siteUrl(NET.net().flagship)}/never"`);
  return page({ title: title + ' · County Commons', description, canonical: 'https://countycommons.us/us/' + slug, body: '<div style="max-width:72ch">' + html + '</div>' });
}

module.exports = { askPage, countyBySite, countyRec, stateName, transparencyPage, page, stateList, countyCount, docPage, petitionsDirectory, sharedRollupPage, petitionSitemapUrls, petitionUrl, matchCounty, countyByGeoid, petitionsBlock, usPetitionPage, countyName, feedbackPage, buildingPage, countyPage, statePage, usPage, whatWorksPage, sitemapUrls };
