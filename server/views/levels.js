// Petition at every level: from one county page, the four places a resident
// can ask for change — their city or town, the county, the state, and
// Congress. Each level shows who decides, the state's own rules for asking
// (config/civic-law.json, checked against the law), the petitions already open
// to sign, and a button to write your own. Facts only; the petitions are the
// signers' own words, attributed.
const { esc } = require('../lib/corpus');

const btn = 'font-family:var(--mono);font-size:14px;font-weight:600;padding:8px 14px;border:1.5px solid var(--ink);color:var(--ink);text-decoration:none;display:inline-block;background:var(--card)';
const dark = btn + ';background:var(--ink);color:var(--paper)';
const num = (n) => Number(n || 0).toLocaleString('en-US');

function page(c, nv) {
  const P = require('../priorities'); const A = require('../lib/asks'); const L = require('../lib/civiclaw').law(c.st) || null;
  const S = nv.stateName(c.st), base = `/us/${c.st.toLowerCase()}/${c.slug}`, from = `?from=${encodeURIComponent(base)}`;
  const NG = require('../lib/nogov');
  const hasCounty = A.deliverable(c) && !NG.limited(c);
  const li = (t) => t ? `<li style="margin:0 0 6px">${t}</li>` : '';
  const fact = (h, t) => t ? li(`<b>${h}:</b> ${esc(t)}`) : '';
  const list = (ps, n) => ps.length ? `<ul style="margin:6px 0 0;padding-left:18px">${ps.slice(0, n || 5).map(p => `<li style="margin:0 0 4px"><a href="${esc(nv.petitionUrl(p))}${/^\/us\//.test(nv.petitionUrl(p)) ? from : ''}">${esc(p.title)}</a> <span class="soft" style="font-size:13px">${num(p.support)} signed</span></li>`).join('')}</ul>${ps.length > (n || 5) ? `<p class="src" style="margin:4px 0 0">and ${num(ps.length - (n || 5))} more.</p>` : ''}` : '';
  const write = (to, label) => `<a href="${base}/write?kind=petition&amp;to=${to}" style="${dark}">Start a petition to ${label} →</a> <a href="${base}/write?kind=letter&amp;to=${to}" style="${btn}">Write a letter</a>${to === 'city' || to === 'county' ? ` <a href="${base}/write?kind=comment&amp;to=${to}" style="${btn}">Public comment</a>` : ''}`;
  const card = (n, eyebrow, h, decides, rules, open, actions, pre) => `<section class="lv" id="${eyebrow.toLowerCase().replace(/[^a-z]+/g, '-')}"><div class="eyebrow">${n}. ${esc(eyebrow)}</div><h2>${h}</h2>
<p class="src" style="max-width:none;margin:0 0 6px"><b>Usually decides:</b> ${decides}</p>
${rules ? `<ul style="margin:6px 0 0;padding-left:18px;font-size:15px">${rules}</ul>` : ''}
${pre ? `<div style="margin:10px 0 0">${pre}</div>` : ""}${open ? `<div style="margin:10px 0 0"><b>Open petitions you can sign</b>${open}</div>` : ''}
<div style="display:flex;gap:8px;flex-wrap:wrap;margin:12px 0 0">${actions}</div></section>`;

  // 1. City or town.
  const cityPets = P.allPublic().filter(p => /^city-/.test(p.level) && p.tenant === 'us:' + c.geoid);
  const ci = (L && L.city) || {};
  const city = ci.none ? card(1, 'City or town', 'No separate city or town government', 'nothing separate here: the county government does what cities do elsewhere.', li(esc(ci.text || '')), '', `<a href="#county" style="${btn}">Petition the county instead ↓</a>`) : card(1, 'City or town', 'Your city or town council',
    'city streets and sidewalks, local police, zoning and building permits inside town limits, and often water, sewer and trash.',
    L ? fact('How cities make local law', [ci.lawmaking, ci.introduce].filter(Boolean).join(' ')) + fact('Putting a city measure on the ballot', L.initiative && L.initiative.city) : '',
    list(cityPets) + (() => { const towns = NG.towns(c).length ? NG.towns(c).map(x => x.name) : (c.places || []).filter(x => x.kind === 'inc').map(x => x.name.replace(/ (city|town|village|borough|municipality|city and borough)$/i, '')); return towns.length ? `<p class="src" style="max-width:none;margin:8px 0 0"><b>Cities and towns in ${esc(c.name)}:</b> ${towns.slice(0, NG.none(c) ? 80 : 40).map(t => { const g = require('../lib/countynotes').gone(c.geoid)[t]; return g ? `${esc(t)} <span class="soft">(${esc(g)})</span>` : `<a href="${base}/write?kind=petition&amp;to=city&amp;town=${encodeURIComponent(t)}">${esc(t)}</a>`; }).join(', ')}${towns.length > (NG.none(c) ? 80 : 40) ? ' and more' : ''} <span class="soft">(U.S. Census). Pick yours to start.</span> ${NG.none(c) ? '' : 'If you live outside town limits, the county usually handles these.'}</p>` : ''; })(),
    write('city', 'your city or town'));

  // 3. School board.
  const D = require('../lib/districts').list(c);
  const schoolPets = P.allPublic().filter(p => /^school-/.test(p.level) && p.tenant === 'us:' + c.geoid);
  const money = (n) => n >= 1e6 ? '$' + (n / 1e6).toFixed(1) + ' million' : '$' + num(n);
  const school = card(3, 'School board', 'Your school board',
    'the school district’s budget, hiring the superintendent, school calendars and policies, and school building projects, within state law.',
    D.length ? D.slice(0, 12).map(d => li(`<a href="${base}/write?kind=petition&amp;to=school&amp;district=${esc(d.nces)}"><b>${esc(d.label)}</b></a>: ${num(d.enroll)} students, ${money(d.spend)} total spending${d.enroll && d.current ? `, about $${num(Math.round(d.current / d.enroll))} per student in day-to-day costs (not counting buildings)` : ''}`)).join('') + li(`<span class="soft">School finance figures for ${esc(c.schools.year)} from the U.S. Census Bureau’s survey of school system finances. School boards meet in public under ${esc(S)}’s open meetings law; ask the district office for the board’s public comment rules.</span>`)
      : li('<span class="soft">No school districts are listed for this county in the Census school finance survey.</span>'),
    list(schoolPets),
    D.length ? write('school', 'your school board') : '');

  // 2. County.
  const k = (L && L.county) || {};
  const countyPets = hasCounty ? P.listByLevel({ tenant: 'us:' + c.geoid, level: 'county' }).concat(A.tenantOf(c) !== 'us:' + c.geoid ? P.listByLevel({ tenant: A.tenantOf(c), level: 'county' }) : []) : [];
  const county = hasCounty ? card(2, 'County', `${esc(A.addressee(c).replace(/^the /, 'The '))}`,
    'the county budget and property tax rate, the jail and sheriff, county roads, courts’ budgets, elections and public records.',
    L ? fact('How the county makes local law', [k.lawmaking, k.introduce].filter(Boolean).join(' ')) + fact('Speaking at meetings', L.comment && L.comment.text) + fact('Meeting notice', L.notice && L.notice.text) + fact('Answers to petitions', L.petition_answer && L.petition_answer.text) + fact('Putting a county measure on the ballot', L.initiative && L.initiative.county) : '',
    list(countyPets),
    `<a href="${base}/common-ground" style="${dark}">Sign the four common ground asks →</a> ${write('county', 'the county').replace(dark, btn)} <a href="${base}/paperwork" style="${btn}">Draft ordinances and agenda requests</a>`)
    : card(2, 'County', NG.none(c) ? `${esc(c.name)} has no county government` : `A small county government`,
      NG.none(c) ? 'nothing at the county level here; cities, towns and the state do what counties do elsewhere.' : 'only a few things here, such as the courthouse, the jail or deed records; towns and the state do the rest.',
      L && k.text ? li(esc(k.text)) : '', '', `<a href="#city-or-town" style="${btn}">Petition your town instead ↑</a>`);

  // 4. State.
  const s = (L && L.state) || null;
  const statePets = P.listByLevel({ level: 'state', state: S });
  const legis = L && L.legislators ? [L.legislators, ...(L.legislators.also || [])] : [{ url: 'https://openstates.org/find_your_legislator/', label: 'Find your state legislators (Open States)' }];
  const state = card(4, 'State', s && s.none ? esc(s.text || 'No state legislature') : `The ${esc(S)} ${esc(s ? s.legislature : 'Legislature')}`,
    'state law, school funding formulas, state taxes, prisons, and what powers counties and cities have at all.',
    s ? fact('Testifying on a bill', s.testify) + fact('Getting a bill filed', s.bill_request) + fact('Statewide ballot initiatives (facts only)', s.initiative) : li('<span class="soft">We’re still checking this state’s rules for testifying and initiatives.</span>'),
    list(statePets),
    `${write('state', 'your state legislators')} ${legis.map(x => `<a href="${esc(x.url)}" rel="noopener" style="${btn}">${esc(x.label || 'Find yours')}</a>`).join(' ')}`, require('../lib/civiclaw').comingUp(c.st, 120));

  // 5. Congress.
  const natPets = P.listByLevel({ level: 'national' });
  const congress = card(5, 'Congress', 'Your U.S. Representative and Senators',
    'federal law, federal taxes and spending, and amendments to the Constitution.',
    li('Find your <a href="https://www.house.gov/representatives/find-your-representative" rel="noopener">Representative</a> and <a href="https://www.senate.gov/senators/senators-contact.htm" rel="noopener">Senators</a>. Petitions and letters go to their local offices or contact forms; ask for an answer in writing.'),
    list(natPets) + `<p class="src" style="max-width:none;margin:6px 0 0">One national ask: <a href="/us/term-limits">term limits for Congress →</a></p>`,
    write('congress', 'Congress'));

  const sources = L ? `<p class="src" style="max-width:none">Rules checked against ${(L.sources || []).slice(0, 6).map(x => `<a href="${esc(x.url)}" rel="noopener">${esc(x.label)}</a>`).join(', ')}${(L.sources || []).length > 6 ? ' and more' : ''}. General information, not legal advice.</p>`
    : `<p class="src" style="max-width:none">We haven’t finished checking ${esc(S)}’s laws on how residents can petition, so these pages use general wording. A city, county or legislative clerk can tell you the local procedure. <a href="/us/build">Help us check it →</a></p>`;
  const body = `<style>.lv{margin:26px 0 0;padding-top:14px;border-top:2px solid var(--ink)}.lv h2{font-family:var(--sans);text-transform:none;letter-spacing:0;font-size:clamp(20px,3.8vw,25px);line-height:1.2;margin:2px 0 6px}</style>
<header class="page"><div class="eyebrow">${esc(c.name)}, ${esc(S)} · petition at every level</div>
<h1>Ask for change where the decision is made</h1>
<div class="src" style="font-size:16px;max-width:64ch">Five kinds of government make decisions for ${esc(c.name)}. Each one below shows what it usually decides, ${esc(S)}’s rules for asking, petitions already open, and a button to write your own. Anything you start can be printed, emailed or posted for neighbors to sign.</div>
<nav aria-label="Levels" style="display:flex;gap:8px;flex-wrap:wrap;margin:12px 0 0"><a href="#city-or-town" style="${btn}">City or town</a><a href="#county" style="${btn}">County</a><a href="#school-board" style="${btn}">School board</a><a href="#state" style="${btn}">State</a><a href="#congress" style="${btn}">Congress</a></nav></header>
<section class="lv"><h2>What do you want to change?</h2><p class="src" style="max-width:none;margin:0 0 6px">Where it usually starts. It varies by place, so if a clerk says it belongs to someone else, ask them who.</p>
<table style="border-collapse:collapse;width:100%;font-size:15px"><tbody>${[
  ['Potholes, sidewalks, streetlights, stop signs, local parks', 'city-or-town', 'Your city or town (the county outside town limits)'],
  ['Zoning, a new development, building permits', 'city-or-town', 'Your city or town, or the county outside town limits'],
  ['The county budget, property tax rate, the jail, the sheriff, county roads', 'county', 'The county'],
  ['Public records the county keeps (payments, contracts, meeting minutes)', 'county', 'The county, by records request'],
  ['Schools: budget, calendars, school policies, buildings', 'school-board', 'Your school board'],
  ['State laws, state taxes, how schools are funded, prisons, state highways', 'state', 'Your state legislators'],
  ['Federal law, federal taxes, Social Security, the Postal Service, the Constitution', 'congress', 'Congress']
].map(([w, a, t]) => `<tr><td style="border-bottom:1px solid var(--rule);padding:5px 6px">${esc(w)}</td><td style="border-bottom:1px solid var(--rule);padding:5px 6px"><a href="#${a}" style="font-weight:600">${esc(t)} ↓</a></td></tr>`).join('')}</tbody></table></section>
${city}${county}${school}${state}${congress}
<section class="lv"><h2>Not sure which level?</h2><p>Ask who votes on it. If it’s the mayor or council, it’s the city. If it’s the ${esc(hasCounty ? A.addressee(c).replace(/^the /, '') : 'town')}, it’s the county. If it needs a new state law, it’s the legislature. <a href="/us/how">How change happens, step by step →</a></p>
${sources}
<p class="src" style="max-width:none">Signatures are counted, not verified. County Commons doesn’t take sides on candidates or ballot measures, and petitions can’t campaign for or against them.</p></section>`;
  return nv.page({ title: `Petition at every level from ${c.name}, ${S}: city, county, school board, state and Congress · County Commons`, description: `How residents of ${c.name}, ${S} can petition their city or town, the county, the school board, the state legislature and Congress: who decides what, the state's rules, open petitions, and a tool to write your own.`, canonical: `https://countycommons.us${base}/petition`, body });
}

module.exports = { page };
