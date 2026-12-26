// One city or town inside a county that has no county government of its own
// (config/no-county.json): /us/<st>/<county>/town/<slug>. What it takes in,
// spends and owes (Census of Governments; the state's own figures where a
// state publishes them), the 30-question meter, and petitions to its board.
// Website checks live in data/national/town-checks.json, keyed
// "<county geoid>:<town slug>", same shape and rules as the county checks.
const { esc } = require('../lib/corpus');
const { read } = require('../lib/national-local');
const NG = require('../lib/nogov');
const TR = require('../lib/transparency');

const big = (x) => x >= 1e9 ? '$' + (x / 1e9).toFixed(2) + ' billion' : x >= 1e6 ? '$' + (x / 1e6).toFixed(1) + ' million' : '$' + Math.round(x).toLocaleString('en-US');
const num = (x) => Math.round(x).toLocaleString('en-US');
const REV = { property: 'Property tax', sales: 'Sales and similar taxes', other_tax: 'Other taxes', charges: 'Fees and charges', misc: 'Interest and other income', federal: 'Federal grants', state: 'State aid', local: 'From other local governments' };
const FN = { schools: 'Schools', police: 'Police', fire: 'Fire', roads: 'Roads and streets', parks: 'Parks', libraries: 'Libraries', health: 'Health', hospitals: 'Hospitals', welfare: 'Help for people in need', trash: 'Trash', sewer: 'Sewer', housing: 'Housing', courts: 'Courts', jail: 'Jail', admin: 'Running the government', utilities: 'Water, power and other utilities', other: 'Everything else' };
const RIMF = 'https://municipalfinance.ri.gov/municipal-transparency/mtp-docs-data/all-data';
const DLS = 'https://dlsgateway.dor.state.ma.us/reports/rdPage.aspx?rdReport=ScheduleA.GeneralFund';
const OPM = { spend: 'https://data.ct.gov/d/e2qt-k238', pen: 'https://data.ct.gov/d/73q3-sgr8', bud: 'https://data.ct.gov/d/pcg4-s5rc' };
const day = (d) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', month: 'long', day: 'numeric', year: 'numeric' });
const isCt = (g) => g.startsWith('09');

const word = (kind) => (s) => String(s).replace(/county official/g, kind + ' official').replace(/county job/g, kind + ' job').replace(/on county credit/g, `on ${kind} credit`).replace(/the county/g, `the ${kind}`);
const govName = (t) => `the ${t.kind[0].toUpperCase() + t.kind.slice(1)} of ${t.name}`;

function find(c, slug) { return NG.towns(c).find(t => t.slug === slug) || null; }

// Town websites our checker could not read: say so and link them.
const WHY = { refused: 'turns away automated readers', rules: 'asks automated readers to stay out', norules: 'doesn’t give clear rules for automated readers', error: 'didn’t load for us', part: 'keeps some of its records where our automated reader can’t go' };
// A town whose terms of use ask people not to link to it: we link its public
// records anyway, and say so on the page.
function termsNote(c, t) { const u = ((read('town-checks.json') || {}).terms || {})[c.geoid + ':' + t.slug]; return u ? `<div class="issue" style="display:block"><b>A plain note about our links.</b> ${esc(u.note)} <a href="${esc(u.url)}" rel="noopener">Read the ${esc(t.kind)}’s terms</a>.</div>` : ''; }
function unread(c, t) { return ((read('town-checks.json') || {}).unread || {})[c.geoid + ':' + t.slug] || null; }

// Answers for one town: the website check, plus what a state file proves.
function get(c, t) {
  const k = ((read('town-checks.json') || {}).towns || {})[c.geoid + ':' + t.slug];
  const items = { ...((k && k.items) || {}) };
  const ma = c.geoid.startsWith('25'), ri = c.geoid.startsWith('44'), stateUrl = ma ? DLS : ri ? RIMF : OPM.spend;
  if (t.state && !items.actual) items.actual = { v: 'partly', note: `The state publishes what the ${t.kind} spent in fiscal ${t.state.year}, ${ma ? 'purpose by purpose' : 'department by department'}: ${big(t.state.total)}${ma ? ' from its general fund' : ' in all'}. It is the state’s compiled file, not the ${t.kind}’s own year-end report.`, url: stateUrl };
  if (t.state && t.state.pensions && t.state.pensions.length && !items.pensions) { const [l, a] = t.state.pensions.reduce((s, p) => [s[0] + p[1], s[1] + p[2]], [0, 0]); items.pensions = { v: 'partly', note: `The state lists ${t.state.pensions.length === 1 ? 'the town’s own pension plan' : `the town’s ${t.state.pensions.length} pension plans`} for fiscal ${t.state.year}: ${big(l)} promised and ${big(a)} set aside. We haven’t found a newer schedule yet.`, url: OPM.pen }; }
  if (t.state && !items.open_data) items.open_data = { v: 'yes', note: `The state posts what every ${ma ? 'Massachusetts' : ri ? 'Rhode Island' : 'Connecticut'} city and town spent, ${ma ? 'purpose by purpose' : 'department by department'}, as a file anyone can download. ${t.name} is in it for fiscal ${t.state.year}.`, url: stateUrl };
  if (t.budget && t.budget.past.length >= 4 && !items.history) items.history = { v: 'partly', note: `The state lists the ${t.kind}’s adopted budget totals for fiscal ${t.budget.past[t.budget.past.length - 1][0]} through ${t.budget.year}. Those are totals, not full budgets, and not lists of payments.`, url: OPM.bud };
  if (!Object.keys(items).length) return null;
  return { items, checked: k && k.checked };
}
function score(c, t) { const g = get(c, t); if (!g || !g.checked) return null; const v = Object.values(g.items).map(x => x.v); return { yes: v.filter(x => x === 'yes').length, done: v.length, checked: g.checked }; }

// Beside towns of a like size in the same state that sent the Census their own
// figures. Schools, utilities and hospitals come out first, because some towns
// run them and some don't; so do payments to other governments, which are mostly
// what a town pays its regional school district.
const core = (t) => Object.entries(t.fn || {}).reduce((s, [k, v]) => s + (['schools', 'utilities', 'hospitals'].includes(k) ? 0 : v), 0) + (t.interest || 0);
const reported = (t) => t.kind !== 'borough' && t.pop && t.spend && (t.est || 0) < 50 && (t.rev || {}).property > 0 && core(t) > 0;
function peers(c, t) {
  if (!reported(t)) return '';
  const T = (read('towns.json') || {}).counties || {}, list = [];
  for (const g in T) if (g.slice(0, 2) === c.geoid.slice(0, 2)) for (const x of T[g]) if (!(g === c.geoid && x.slug === t.slug) && reported(x) && x.pop >= t.pop / 2 && x.pop <= t.pop * 2) list.push(x);
  if (list.length < 8) return '';
  const mid = (f) => { const a = list.map(f).sort((x, y) => x - y), m = a.length >> 1; return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2; };
  const rows = [['Everyday spending (not schools, utilities or hospitals)', x => core(x) / x.pop], ['Property tax collected', x => x.rev.property / x.pop], ['Debt owed', x => (x.debt || 0) / x.pop]];
  return `<h3>Beside places its size</h3>
<p>These are dollars per person, next to the middle of ${list.length} other ${esc(require('./national').stateName(c.st))} places with ${num(t.pop / 2)} to ${num(t.pop * 2)} people. Half are above the middle and half are below.</p>
<div style="overflow-x:auto;max-width:100%"><table class="plain"><thead><tr><th>Per person</th><th class="num">${esc(t.name)}</th><th class="num">Middle place</th></tr></thead><tbody>${rows.map(([l, f]) => `<tr><td>${esc(l)}</td><td class="num">$${num(f(t))}</td><td class="num">$${num(mid(f))}</td></tr>`).join('')}</tbody></table></div>
<p class="src" style="max-width:none">A higher or lower number isn’t good or bad by itself. A place with more jobs, visitors or older pipes can spend more for each resident. Payments to other governments, such as a regional school district, are left out too. Only places that sent the Census Bureau their own figures are counted.</p>`;
}

// Rhode Island's money-in lines, joined into plain groups.
const RIIN = [[/^(Current|Last|Prior).*(Levy|Property Tax)|^Interest & Penalty|^Other Local Property/, 'Property tax'], [/^PILOT & Tax Treaty/, 'Payments in place of property tax'], [/^Motor Vehicle|^MV Excise/, 'State payment that replaced the car tax'], [/^Meals/, 'Meals and hotel tax'], [/^Public Service Corp/, 'State tax on phone and cable companies, shared with towns'], [/^State PILOT/, 'State payment for places that pay no property tax, such as colleges and hospitals'], [/^Housing Aid/, 'State school building aid'], [/^Library/, 'State library aid'], [/^COVID|^CDBG|^SAFER|^COPS|^Other Federal/, 'Federal grants'], [/^Distressed|^Other State|^Property Reval/, 'Other state aid'], [/^Licenses/, 'Licenses and permits'], [/^Fines/, 'Fines'], [/^Rescue Run/, 'Ambulance bills'], [/^Police & Fire Detail/, 'Private jobs worked by police and fire'], [/^Departmental/, 'Department fees'], [/^Investment/, 'Interest earned']];
function riIn(x) {
  const m = {}; for (const [k, v] of Object.entries(x)) { const l = (RIIN.find(r => r[0].test(k)) || [0, 'Other'])[1]; m[l] = (m[l] || 0) + v; }
  const tot = Object.values(m).reduce((a, b) => a + b, 0);
  return Object.entries(m).filter(e => e[1] > 0).sort((a, b) => (a[0] === 'Other') - (b[0] === 'Other') || b[1] - a[1]).map(([k, v]) => [k, v, tot]);
}

function table(rows, head) { return `<div style="overflow-x:auto;max-width:100%"><table class="plain"><thead><tr><th>${head}</th><th class="num">Amount</th><th class="num">Share</th></tr></thead><tbody>${rows.map(([l, v, tot]) => `<tr><td>${esc(l)}</td><td class="num">$${num(v)}</td><td class="num">${tot ? (v / tot * 100 < 0.5 ? 'under 1' : Math.round(v / tot * 100)) + '%' : ''}</td></tr>`).join('')}</tbody></table></div>`; }

function townPage(st, countySlug, slug) {
  const nv = require('./national');
  const c = nv.countyRec(st, countySlug); if (!c || !NG.none(c)) return null;
  const all = NG.towns(c), t = all.find(x => x.slug === slug); if (!t) return null;
  const base = `/us/${c.st.toLowerCase()}/${c.slug}`, here = `${base}/town/${t.slug}`;
  const T = read('towns.json') || {}, yr = T.money_year;
  const W = word(t.kind), g = get(c, t), M = TR.draw(g ? g.items : {}, { name: t.name, path: here, word: W, blank: unread(c, t) ? `Not checked: we couldn’t read ${(unread(c, t) || {}).why === 'part' ? 'all of ' : ''}the ${t.kind}’s website.` : undefined });
  const sec = [];
  const per = (x) => t.pop ? `$${num(x / t.pop)} a person` : '';
  sec.push(`<p><a href="${base}">← ${esc(c.name)}, ${esc(c.st)}</a></p>
<h1>${esc(t.name)}, ${esc(c.st)}</h1>
<p class="lead">${esc(govName(t)[0].toUpperCase() + govName(t).slice(1))} is ${t.kind === 'borough' ? 'a small government inside a town' : 'the local government here'}. ${esc(c.name)} has no county government, so ${t.kind === 'borough' ? 'the town and the borough do' : `the ${t.kind} does`} the local work.${t.pop ? ` About ${num(t.pop)} people live here (2024 estimate).` : ''}</p>
<p>${t.web ? `<a href="${esc(t.web)}" rel="noopener"><b>Open the ${esc(t.kind)}’s own website</b></a> · ` : 'We don’t have a working website for it yet. · '}<a href="${base}/write?kind=petition&amp;to=city&amp;town=${encodeURIComponent(t.name)}"><b>Start a petition to ${esc(govName(t))}</b></a>${t.walk ? ` · <a href="${esc(t.walk)}"><b>Walk its budget line by line</b></a>` : ''}</p>`);
  if (t.budget) {
    const b = t.budget, rows = [['Schools', b.schools, b.total], ['Debt payments', b.debt, b.total], ['Set aside for surprises', b.reserve, b.total], ['Everything else', b.other, b.total]].filter(r => r[1] > 0);
    sec.push(`<section id="budget"><h2>The budget it adopted <span class="sub">— fiscal ${b.year}, July ${b.year - 1} to June ${b.year}</span></h2>
<p>${esc(govName(t)[0].toUpperCase() + govName(t).slice(1))} planned to spend <b>${big(b.total)}</b>${b.adopted ? `, adopted ${esc(day(b.adopted))}` : ''}.${b.property ? ` It planned on ${big(b.property)} from property tax${b.state ? ` and ${big(b.state)} from the state` : ''}.` : ''}${b.mill ? ` The property tax rate was <b>${b.mill} mills</b>, which is $${b.mill.toFixed(2)} for each $1,000 of assessed value${b.mill_cars && b.mill_cars !== b.mill ? ` (${b.mill_cars} mills for cars)` : ''}. Connecticut <a href="https://www.cga.ct.gov/current/pub/chap_203.htm#sec_12-62a" rel="noopener">assesses property at 70%</a> of its true value.` : ''}</p>
${table(rows, 'Planned spending')}
${b.past.length ? `<p class="src" style="max-width:none">Earlier adopted totals: ${b.past.map(([y, v]) => `${y}, ${big(v)}`).join(' · ')}.</p>` : ''}
<p class="src" style="max-width:none">This is the newest year the state’s file has for every town. Source: Connecticut Office of Policy and Management, <a href="${OPM.bud}" rel="noopener">adopted municipal budgets</a>.</p></section>`);
  }
  // Money
  if (t.spend) {
    const rev = Object.entries(t.rev || {}).filter(([k, v]) => REV[k] && v > 0).sort((a, b) => b[1] - a[1]);
    const fn = Object.entries(t.fn || {}).filter(([k, v]) => FN[k] && v > 0).sort((a, b) => (a[0] === 'other') - (b[0] === 'other') || b[1] - a[1]);
    const rest = t.spend - fn.reduce((s, x) => s + x[1], 0) - (t.interest || 0);
    const rows = fn.map(([k, v]) => [FN[k], v, t.spend]); if (t.interest) rows.push(['Interest on debt', t.interest, t.spend]); if (rest > 0) rows.push(['Payments to other governments, such as a regional school district', rest, t.spend]);
    sec.push(`<section id="money"><h2>What it takes in, spends and owes <span class="sub">— ${yr}, the newest year the Census Bureau has for every government</span></h2>
<p>It spent <b>${big(t.spend)}</b>${t.pop ? ` (about ${per(t.spend)})` : ''} and owed <b>${t.debt ? big(t.debt) : 'nothing'}</b>${t.debt && t.pop ? ` (about ${per(t.debt)})` : ''}.${t.fn && !t.fn.schools ? ' Schools here are run by a separate district, or weren’t reported with the ' + esc(t.kind) + ', so they aren’t in these figures.' : ''}</p>
<h3>Where the money went</h3>${table(rows, 'Purpose')}
${rev.length ? `<h3>Where the money came from</h3>${table(rev.map(([k, v]) => [REV[k], v, t.revenue]), 'Source')}${t.rev.utility ? `<p class="src">Customers also paid $${num(t.rev.utility)} for utility service, which the Census Bureau counts apart.</p>` : ''}` : ''}
${peers(c, t)}
<p class="src" style="max-width:none">${t.est ? `The Census Bureau estimated ${t.est}% of these figures because the government didn’t report them. ` : ''}Spending includes big building projects, so one year can look unusual. Source: <a href="https://www.census.gov/data/datasets/2022/econ/local/public-use-datasets.html" rel="noopener">2022 Census of Governments: Finance</a>.</p></section>`);
  }
  if (t.state) {
    const s = t.state, ma = c.geoid.startsWith('25'), ri = c.geoid.startsWith('44'), by = Object.entries(s.by).filter(x => x[1] > 0).sort((a, b) => /^Other/.test(a[0]) - /^Other/.test(b[0]) || b[1] - a[1]);
    sec.push(`<section id="state-figures"><h2>What the state says it spent <span class="sub">— fiscal ${s.year}, by ${ma ? 'purpose' : 'department'}</span></h2>
<p>${ma ? `Massachusetts collects every city and town’s year-end spending in the same categories. For fiscal ${s.year}, July ${s.year - 1} to June ${s.year}, it lists <b>${big(s.total)}</b> from the general fund. Water, sewer and grant money is often in other funds, so it isn’t all here.` : ri ? `Rhode Island collects every city and town’s audited year-end spending in the same categories. For fiscal ${s.year}, the year that ended in ${s.year}, it lists <b>${big(s.total)}</b>.${s.school ? ` The school department keeps its own books: it spent <b>${big(s.school)}</b> in all, counting what the ${t.kind}, the state and the federal government paid in.` : ''}${s.why ? ' ' + s.why : ''}` : `Connecticut collects every town’s spending in the same categories. For fiscal ${s.year} it lists <b>${big(s.total)}</b>.`} The Census figures above count some things differently, so the totals won’t match.</p>
${table(by.map(([k, v]) => [k, v, s.total]), 'Purpose')}
${ri && s.past.length && Math.abs(s.total / s.past[0][1] - 1) > 0.15 ? `<p class="src" style="max-width:none">That is a big change from ${s.past[0][0]}. The state’s file doesn’t say why.</p>` : ''}
${ri ? `<h3>Where the money came from</h3>${table(riIn(s.in), 'Source')}` : ''}
${s.past && s.past.length ? `<p class="src" style="max-width:none">Earlier totals: ${s.past.map(([y, v]) => `${y}, ${big(v)}`).join(' · ')}.</p>` : ''}
${s.dept.length ? `<details><summary>See the departments</summary>${table(s.dept.map(([k, v]) => [k, v, s.total]), 'Department')}</details>` : ''}
${s.pensions && s.pensions.length ? `<h3>Pension plans the ${esc(t.kind)} runs</h3><div style="overflow-x:auto;max-width:100%"><table class="plain"><thead><tr><th>Plan</th><th class="num">Promised</th><th class="num">Set aside</th><th class="num">Funded</th></tr></thead><tbody>${s.pensions.map(([n, l, a]) => `<tr><td>${esc(n)}</td><td class="num">$${num(l)}</td><td class="num">$${num(a)}</td><td class="num">${Math.round(a / l * 100)}%</td></tr>`).join('')}</tbody></table></div>` : ''}
<p class="src" style="max-width:none">Source: ${ri ? `Rhode Island Division of Municipal Finance, <a href="${RIMF}" rel="noopener">Municipal Transparency Portal data</a>` : ma ? `Massachusetts Division of Local Services, <a href="${DLS}" rel="noopener">general fund spending by purpose</a>` : `Connecticut Office of Policy and Management, <a href="${OPM.spend}" rel="noopener">spending by department</a>`}${s.pensions && s.pensions.length ? ` and <a href="${OPM.pen}" rel="noopener">pension plans</a>` : ''}.</p></section>`);
  }
  sec.push(`<section id="transparency"><h2>Transparency meter <span class="sub">— what ${esc(t.name)} puts online about its money and its work</span></h2>
<p><b>${esc(M.summary)}</b> <span class="soft">A perfect score is all ${TR.ITEMS.length}: every dollar traced to its receipt, and every meeting and vote on the record.</span></p>
${M.bars}
${termsNote(c, t)}${(() => { const u = unread(c, t); return u ? `<div class="issue" style="display:block"><b>We couldn’t read ${u.why === 'part' ? 'all of ' : ''}this ${esc(t.kind)}’s website.</b> It ${esc(WHY[u.why] || WHY.error)}, so boxes that depend on it stay blank. That isn’t a mark against the ${esc(t.kind)}. <a href="${esc(u.url)}" rel="noopener">Open the site yourself</a>.</div>` : ''; })()}
<details${M.done ? '' : ' open'}><summary>See each item</summary>${M.table}</details>
<p class="src" style="max-width:none">Each item is a fact with a link, not a grade. “Not checked yet” never counts against a ${esc(t.kind)}. ${g && g.checked ? `Website checked ${esc(g.checked)}. ` : ''}<a href="/us/transparency">How the meter works</a></p></section>`);
  const i = all.indexOf(t), near = all.slice(Math.max(0, i - 3), i + 4).filter(x => x !== t);
  if (near.length) sec.push(`<section><h2>Others in ${esc(c.name)}</h2><p>${near.map(x => `<a href="${base}/town/${x.slug}">${esc(x.name)}</a>`).join(' · ')} · <a href="${base}#towns">all ${all.length}</a></p></section>`);
  return nv.page({ title: `${t.name}, ${c.st}: ${t.kind} budget, debt and what it posts online · County Commons`, description: `What the ${t.kind} of ${t.name} takes in, spends and owes, what it puts online, and how to petition it.`, canonical: 'https://countycommons.us' + here, body: sec.join('\n') });
}

module.exports = { townPage, find, get, score, unread };
