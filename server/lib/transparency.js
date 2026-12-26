// Transparency meter: a short checklist of what a county itself makes public
// about its budget. Every answer is a fact with a link; anything not checked
// stays "not checked yet" and never counts against the county.
//
// Answers come from what County Commons has already read (budget books in
// data/national/county-trails.json, state reports in state-finance.json and
// state-revenue.json, Idaho
// filings, Arkansas tenant corpora, federal single audits) and from hand or
// agent checks of county websites in data/national/transparency-checks.json,
// which win over anything derived here.
const fs = require('fs');
const path = require('path');
const { esc } = require('./corpus');
const { read } = require('./national-local');
const ROOT = path.join(__dirname, '..', '..');

// A perfect score is the goal the meter measures toward: every dollar traced
// to its receipt, and every action of the government on the record. "Yes" is
// set at the bar the best governments actually meet; `best` names one that
// meets it (see the /us/transparency page for sources).
const LEVELS = [
  ['plan', 'The plan', 'the budget'],
  ['open', 'Open format', 'can people and tools use it'],
  ['results', 'What happened', 'what really came in and went out'],
  ['dollars', 'Every dollar', 'down to the receipt'],
  ['activity', 'Every action', 'meetings, votes and records'],
  ['speed', 'Speed', 'the top of the scale'],
];
const ENG = { text: 'England’s councils, under the Local Government Transparency Code 2015', url: 'https://www.gov.uk/government/publications/local-government-transparency-code-2015/local-government-transparency-code-2015' };
const NYC = { text: 'Checkbook NYC (New York City Comptroller)', url: 'https://www.checkbooknyc.com' };
const OBS = { text: 'Georgia and New Zealand, top scorers (87 of 100) on the 2023 Open Budget Survey', url: 'https://internationalbudget.org/open-budget-survey' };
const TXS = { text: 'the Texas Comptroller’s Transparency Stars criteria', url: 'https://comptroller.texas.gov/transparency/local/stars/' };
const ITEMS = [
  ['proposed', 'Proposed budget first', 'The proposed budget is posted before the governing body votes on it, so people can weigh in.', 'plan', OBS],
  ['posted', 'Adopted budget', 'The adopted budget is free to read online.', 'plan', OBS],
  ['current', 'Current', 'The budget for the fiscal year now under way is posted.', 'plan', OBS],
  ['by_office', 'By office', 'Spending is shown department by department.', 'plan'],
  ['line_items', 'Line items', 'Inside each office, it shows what the money buys, like salaries, supplies and contracts.', 'plan'],
  ['adds_up', 'Adds up', 'The parts add to the total the county prints. County Commons checks this itself.', 'plan'],
  ['summary', 'Plain-language summary', 'A short “citizens budget” explains the budget in everyday words.', 'plan', OBS],
  ['history', 'History', 'At least five years of budgets and three years of payments stay online.', 'plan', TXS],
  ['searchable', 'Searchable', 'The budget is text or a spreadsheet, not a scanned picture.', 'open'],
  ['open_to_tools', 'Open to tools', 'It downloads without a bot check, so apps and research tools can read it.', 'open'],
  ['open_data', 'Open data', 'Budget or spending numbers come as a spreadsheet or data feed anyone can download.', 'open', NYC],
  ['free_reuse', 'Free to use', 'No sign-in, fee or license is needed to read, download or reuse it.', 'open'],
  ['in_year', 'Reports during the year', 'Monthly or quarterly reports compare spending so far with the budget.', 'results', OBS],
  ['actual', 'Actual spending', 'A year-end report shows what the county really spent, not just the plan.', 'results'],
  ['revenue', 'Where money comes from', 'Each tax, fee and grant the county takes in is shown.', 'results'],
  ['audit', 'Audit', 'An independent audit or state review is public.', 'results'],
  ['debt', 'Debt', 'What the county owes, to whom, and the yearly payments are shown.', 'results', TXS],
  ['pensions', 'Pensions', 'Retirement promises to workers, and how well funded they are, are shown.', 'results', TXS],
  ['payments', 'Every payment', 'Each payment is listed with who was paid, how much and when, posted at least every three months.', 'dollars', ENG],
  ['cards', 'Card spending', 'Purchases on county credit or purchasing cards are listed.', 'dollars', ENG],
  ['contracts', 'Contracts', 'Every contract award is posted with the company and amount, and the contract itself can be read.', 'dollars', ENG],
  ['pay', 'Pay by job', 'What each county job pays is public.', 'dollars', NYC],
  ['incentives', 'Tax breaks and deals', 'Tax abatements and economic development deals show who got what, and what they promised.', 'dollars', TXS],
  ['receipts', 'Receipts', 'The invoice or receipt behind each payment can be seen. We haven’t found any government that does this for every payment yet.', 'dollars'],
  ['meetings', 'Agendas and minutes', 'Agendas are posted before meetings and minutes after.', 'activity'],
  ['votes', 'Votes', 'How each elected official voted is recorded and posted.', 'activity'],
  ['video', 'Video', 'Meetings are streamed or recorded, and the recordings are posted.', 'activity'],
  ['records_log', 'Records requests', 'A log of public records requests and how each was answered is posted.', 'activity'],
  ['disclosures', 'Officials’ filings', 'The financial disclosure filings of every elected county official can be read online.', 'activity'],
  ['realtime', 'Daily or real time', 'Payments are posted within a day or in real time, not months later.', 'speed', NYC],
];

// How a county turns each box green — most with documents it already has.
const HOW = {
  proposed: 'Post the proposed budget on the county website when it goes to the governing body, with the hearing date.',
  posted: 'Post the adopted budget on the county website each year.',
  current: 'Post this year’s adopted budget as soon as it’s adopted.',
  by_office: 'Post the full budget document the county already prints, with a section for each office.',
  line_items: 'Include each office’s line items (salaries, supplies, contracts) in the posted budget.',
  summary: 'Post a one- or two-page summary: the total, where the money comes from, the biggest areas, and what changed.',
  history: 'Leave past budgets and annual reports online, and add each new one.',
  searchable: 'Post the original PDF from the county’s software instead of a scan.',
  open_to_tools: 'Make sure budget files download without a sign-in or bot check.',
  open_data: 'Export the budget and the check register to a spreadsheet (Excel or CSV) and post it beside the PDF.',
  free_reuse: 'Let anyone view and download without a sign-in or fee.',
  in_year: 'Post the monthly report the governing body already receives.',
  actual: 'Post the annual financial report each year.',
  revenue: 'Show revenue by source (each tax, fee and grant) in the budget or annual report.',
  audit: 'Post each audit or state review when it’s released, or link to it.',
  debt: 'Post the debt schedule from the budget or annual report.',
  pensions: 'Post the retirement-plan note from the annual report or audit.',
  payments: 'Export the monthly check or warrant register from the accounting system and post it each month.',
  cards: 'Post card statements or a transaction export each quarter.',
  contracts: 'Post signed contracts, or a list of contracts with links, as they’re approved.',
  pay: 'Post the salary ordinance or pay schedule.',
  incentives: 'Post tax abatement and incentive agreements, and a yearly list of them.',
  receipts: 'Attach the invoice to each posted payment, with personal details removed.',
  meetings: 'Post agendas before meetings and minutes after, on the website.',
  votes: 'Record each member’s vote in the minutes.',
  video: 'Record meetings (a phone on a tripod works) and post the recordings.',
  records_log: 'Use a records-request portal, or post a monthly log of requests and answers.',
  disclosures: 'Scan and post elected officials’ financial disclosure filings each year.',
  realtime: 'Post payments from the accounting system automatically each day.',
};

// The ask that matters most right now, by budget season.
function timely(c, items) {
  if (items.proposed && items.proposed.v === 'yes') return null;
  const m = new Date().getMonth(), y = new Date().getFullYear();
  if (c.st === 'AR' && m >= 9) return `Arkansas counties budget by calendar year, so ${c.name}’s ${y + 1} budget is set before January 1. Now is when the proposed budget matters.`;
  if (c.st === 'TX' && m >= 6 && m <= 8) return `Most Texas counties start their fiscal year October 1, so next year’s budget is set in August or September. Now is when the proposed budget matters.`;
  return null;
}

const MON = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
// Is the fiscal year described by this label under way today? null = can't tell.
function inProgress(label, fy) {
  const m = [...String(label || '').matchAll(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\w*\.? (\d{4})/gi)];
  let start, end;
  if (m.length >= 2) { start = new Date(+m[0][2], MON[m[0][1].toLowerCase()], 1); const e = m[m.length - 1]; end = new Date(+e[2], MON[e[1].toLowerCase()] + 1, 0); }
  else if (/^\s*\d{4}\s*$/.test(String(label || '')) && fy) { start = new Date(+fy, 0, 1); end = new Date(+fy, 11, 31); }
  else return null;
  const now = new Date();
  return now >= start && now <= end;
}

const num = (x) => Math.round(x).toLocaleString('en-US');
const big = (x) => x >= 1e9 ? '$' + (x / 1e9).toFixed(2) + ' billion' : x >= 1e6 ? '$' + (x / 1e6).toFixed(1) + ' million' : '$' + num(x);
const encOnce = (u) => { try { return encodeURI(decodeURI(u)); } catch (e) { return u; } };

function fromTrail(t, it) {
  const url = t.url;
  // Only an adopted book proves anything here; a proposed one we happened to
  // read says nothing about what else the county posted (a website check does).
  if (t.basis === 'adopted') {
    it.posted = { v: 'yes', note: `Its ${t.title || 'adopted budget'} is on the county’s website.`, url };
    if (inProgress(t.fy_label, t.fy)) it.current = { v: 'yes', note: `It covers ${t.fy_label}, the fiscal year now under way.`, url };
  }
  if (t.stated_total) {
    const off = Math.abs(t.total - t.stated_total) / t.stated_total;
    it.adds_up = off <= 0.005
      ? { v: 'yes', note: `The ${t.grouped_by === 'department' ? 'departments' : 'groups'} add to ${big(t.total)}, the total it prints${t.stated_page ? ' on page ' + t.stated_page : ''}.`, url: t.stated_page ? encOnce(url) + '#page=' + t.stated_page : url }
      : { v: 'partly', note: t.stated_note || `The parts add to ${big(t.total)}; the printed total is ${big(t.stated_total)}.`, url: t.stated_page ? encOnce(url) + '#page=' + t.stated_page : url };
  }
  if (t.grouped_by === 'department' || t.funds.some(g => g.depts && g.depts.length)) {
    const allFunds = /^all funds/i.test(t.scope || '');
    const pg = (t.funds.find(g => g.depts && g.depts.length) || t.funds[0]).page;
    it.by_office = { v: 'yes', note: `It lists the budget office by office${allFunds ? '' : ` (${t.scope})`}.`, url: pg ? encOnce(url) + '#page=' + pg : url };
  }
}

function fromState(r, S, it) {
  const yr = r.fy_label || (r.fy ? `fiscal ${r.fy}` : S.fy_label || 'fiscal ' + S.fy);
  // Kentucky's numbers are the final budgets printed in each fiscal court's
  // state audit, so they prove the audit and the actuals, not a posted budget.
  if (r.st === 'KY') {
    it.audit = { v: 'yes', note: `Its audit for ${yr}, by the ${S.agency}, is public.`, url: r.url };
    it.actual = { v: 'yes', note: `That audit shows what the county actually spent in ${yr}.`, url: r.url };
    return;
  }
  // States whose county numbers come as a spreadsheet or data feed anyone can download.
  if (/^(VA|MN|WI|CA|NY|FL|WA|TN|MI|PA|IA|IN|WY)$/.test(r.st)) it.open_data = { v: 'yes', note: `Its ${S.kind === 'actual' ? 'spending' : 'budget'} numbers can be downloaded as a spreadsheet or data file from the ${S.agency}.`, url: S.source_page };
  if (S.kind === 'actual') it.actual = { v: 'yes', note: `Its spending in ${yr} is posted by the ${S.agency}.`, url: r.url || S.source_page };
  else {
    it.posted = it.posted || { v: 'yes', note: `Its budget for ${yr} is posted by the ${S.agency}.`, url: r.url || S.source_page };
    const ip = inProgress(r.fy_label || S.fy_label, r.fy || S.fy);
    if (ip && !it.current) it.current = { v: 'yes', note: `The ${yr} budget, the year now under way, is posted by the ${S.agency}.`, url: r.url || S.source_page };
  }
}

function fromIdaho(t, it) {
  it.posted = it.posted || { v: 'yes', note: `Its fiscal ${t.fy} budget is posted on Transparent Idaho by the State Controller.`, url: encOnce(t.url) };
}

function fromArkansas(c, it) {
  if (c.st !== 'AR' || !c.site) return;
  let t = null; try { t = Object.values(require('./tenant').registry().tenants).find(x => x.host === c.site); } catch (e) { /* none */ }
  if (!t) return;
  const dir = path.join(ROOT, t.corpusDir);
  let docs, B, A;
  try { const d = JSON.parse(fs.readFileSync(path.join(dir, 'documents.json'), 'utf8')); docs = d.documents || d; } catch (e) { return; }
  try { B = JSON.parse(fs.readFileSync(path.join(dir, 'budget-2026.json'), 'utf8')); } catch (e) { B = null; }
  try { A = JSON.parse(fs.readFileSync(path.join(dir, 'audit-findings.json'), 'utf8')); } catch (e) { A = null; }
  const b = docs.find(x => B && B.meta && x.id === B.meta.document) || docs.find(x => /-budget-2026$/.test(x.id));
  if (b && B) {
    const weak = /proposed|requested/i.test(b.title);
    const where = /artransparency\.gov/.test(b.source_url) ? 'the state’s Arkansas Transparency site' : 'the county’s website';
    it.posted = { v: 'yes', note: `Its 2026 budget is posted on ${where}.`, url: b.source_url };
    it.current = weak ? { v: 'partly', note: `The 2026 budget it filed with the state shows ${/proposed/i.test(b.title) ? 'proposed' : 'requested'} amounts, not adopted ones.`, url: b.source_url }
      : { v: 'yes', note: 'The 2026 budget (Arkansas counties budget by calendar year) is posted.', url: b.source_url };
    it.by_office = { v: 'yes', note: 'It lists the budget office by office.', url: b.source_url };
    const kids = {}; for (const n of B.nodes) if (n.parent) kids[n.parent] = (kids[n.parent] || 0) + 1;
    const depth = (id, d) => { const n = B.nodes.find(x => x.id === id); return n && n.parent ? depth(n.parent, d + 1) : d; };
    const leaf = B.nodes.find(n => n.parent && !kids[n.id] && depth(n.id, 0) >= 2);
    if (leaf) it.line_items = { v: 'yes', note: 'Each office’s budget is broken into lines or categories, such as salaries and supplies.', url: b.source_url };
    const txt = (b.note || '') + ' ' + (b.source_note || '') + ' ' + ((B.meta && B.meta.note) || '');
    if (/\bOCR text layer\b|\btext layer\b.{0,40}\bscan|\bscan\b.{0,40}\btext layer\b/i.test(txt)) it.searchable = { v: 'partly', note: `The copy posted on ${where} is a scan with a rough text layer, so searching it is unreliable.`, url: b.source_url };
    else if (/\bscan(ned)?\b|\bOCR\b/i.test(txt)) it.searchable = { v: 'no', note: `The copy posted on ${where} is a scan, so its text can’t be searched or copied.`, url: b.source_url };
  }
  const v = A && A.verdicts && A.verdicts[0];
  const ld = v && v.source && docs.find(x => x.id === v.source.doc);
  if (ld && ld.source_url) {
    const full = !/limited review|financial and compliance/i.test((v.detail || '') + ' ' + ld.title);
    it.audit = { v: 'yes', note: `Arkansas Legislative Audit’s ${v.year} report on the county is public${full ? '' : ' (a limited review that year; the state alternates full audits and reviews)'}.`, url: ld.source_url };
    it.actual = { v: 'yes', note: `That report shows what the county actually took in and spent in ${v.year}.`, url: ld.source_url };
  }
}

// Where money comes from, from a state report that lists every county's
// revenue by source (data/national/state-revenue.json, pipeline/state-revenue.js).
// "Yes" only where the state itemizes each tax, fee and grant; "partly" where it
// shows broad groups only.
function fromRevenue(c, it) {
  if (it.revenue) return;
  const R = read('state-revenue.json');
  const r = R && R.counties && R.counties[c.geoid];
  const S = r && R.states && R.states[r.st];
  if (!S || !r.top || !r.top.length) return;
  const fy = r.fy || S.fy;
  const whose = /\bcity$/i.test(c.name) ? 'the city’s' : 'the county’s';
  const list = r.top.map(s => `${s.name} ${big(s.amount)}`).join(', ');
  const more = r.n > r.top.length ? `, and ${r.n - r.top.length} more` : '';
  // Budget-based state sources show what the county expects to take in, not what came in.
  const came = /budget/i.test(S.title || '') ? 'expects its money to come from' : 'money came from';
  it.revenue = S.detail === 'account'
    ? { v: 'yes', note: `The ${S.agency} reports where ${came.startsWith('expects') ? (whose === 'the city’s' ? 'the city' : 'the county') + ' ' + came : whose + ' ' + came} in fiscal ${fy}, source by source. The biggest: ${list}${more}. In all, ${big(r.total)}.`, url: r.url }
    : { v: 'partly', note: `The ${S.agency} reports where ${came.startsWith('expects') ? (whose === 'the city’s' ? 'the city' : 'the county') + ' ' + came : whose + ' ' + came} in fiscal ${fy}. ${S.gap || 'It shows only broad groups, not each tax, fee and grant.'} The biggest: ${list}. In all, ${big(r.total)}.`, url: r.url };
}

// Debt and pensions from state-run sources that cover every county in a state
// (data/national/debt-pensions.json, pipeline/state-debt-pensions.js).
function fromDebtPensions(c, it) {
  const D = read('debt-pensions.json'); const d = D && D.counties && D.counties[c.geoid];
  if (!d) return;
  for (const k of ['actual', 'revenue', 'open_data', 'debt', 'pensions']) if (d[k] && !it[k]) it[k] = { v: d[k].v, note: d[k].note, url: d[k].url };
}

// Officials' filings, where a state agency posts every elected county
// official's disclosure (data/national/disclosure-states.json).
function fromDisclosureState(c, it) {
  const D = read('disclosure-states.json'); const d = D && D.states && D.states[c.st];
  if (d && !it.disclosures) it.disclosures = { v: d.v, note: d.note, url: d.url };
}

// Other statewide sources, one file per batch (data/national/extra-*.json,
// built by pipeline/state-extra-*.js and pipeline/state-incentives.js).
const EXTRA = ['extra-ky-sd.json', 'extra-weak.json', 'incentives.json', 'extra-audits.json'];
function fromExtra(c, it) {
  for (const f of EXTRA) {
    const D = read(f); const d = D && D.counties && D.counties[c.geoid];
    if (!d) continue;
    if (d.v) { if (!it.incentives) it.incentives = { v: d.v, note: d.note, url: d.url }; continue; }
    for (const [k, o] of Object.entries(d)) if (o && o.v && !it[k]) it[k] = { v: o.v, note: o.note, url: o.url };
  }
}

function fromFAC(c, it) {
  const A = read('audits-fac.json'); const a = A && A.counties && A.counties[c.geoid];
  if (a && !it.audit) it.audit = { v: 'yes', note: `Its fiscal ${a.year} single audit, by an independent auditor, is on the Federal Audit Clearinghouse.`, url: `https://app.fac.gov/dissemination/summary/${a.report_id}` };
}

// The state's own role: does a state agency post every county's budget or spending?
function stateRow(st) {
  const X = read('transparency-checks.json');
  if (X && X.states && X.states[st]) return X.states[st];
  const SF = read('state-finance.json'); const S = SF && SF.states && SF.states[st];
  if (S) return { v: 'yes', note: `The ${S.agency} posts every county’s ${S.kind === 'actual' ? 'spending' : 'budget'} in one place.`, url: S.source_page };
  if (st === 'AR') return { v: 'yes', note: 'The state’s Arkansas Transparency site posts every county’s budget, and Arkansas Legislative Audit reviews every county.', url: 'https://artransparency.gov' };
  if (st === 'ID') return { v: 'yes', note: 'The State Controller posts every county’s budget on Transparent Idaho.', url: 'https://transparent.idaho.gov' };
  return null;
}

function get(c) {
  const it = {};
  const SF = read('state-finance.json'), CT = read('county-trails.json'), ID = read('idaho-trails.json');
  fromArkansas(c, it);
  const r = SF && SF.counties && SF.counties[c.geoid];
  if (r && SF.states[r.st]) fromState(r, SF.states[r.st], it);
  const idt = ID && ID.counties && ID.counties[c.geoid];
  if (idt) fromIdaho(idt, it);
  const t = CT && CT.counties && CT.counties[c.geoid];
  if (t) fromTrail(t, it);
  fromFAC(c, it);
  fromRevenue(c, it);
  fromDebtPensions(c, it);
  fromDisclosureState(c, it);
  fromExtra(c, it);
  const X = read('transparency-checks.json'); const x = X && X.counties && X.counties[c.geoid];
  let checked = null;
  if (x) { Object.assign(it, x.items); checked = x.checked; }
  return { items: it, checked, state: stateRow(c.st) };
}

// County websites our checker couldn't read (data/national/unread-sites.json).
// The page says so and gives the link, so people can look for themselves.
const WHY = {
  refused: 'turned our checker away',
  partway: 'opened some pages for our checker, then turned it away',
  files: 'opened for our checker, but the files we needed didn’t',
  filesrules: 'opened for our checker, but its budget files and meeting papers sit on sites that ask automated readers like ours to stay out, so we did',
  papersrules: 'opened for our checker, but its meeting papers sit on a site that asks automated readers like ours to stay out, so we did',
  rules: 'asks automated readers like ours to stay out, so we did',
  rulespart: 'asks automated readers like ours to skip many of its pages, so we did',
  norules: 'didn’t give our checker clear rules for automated readers, so we stayed out',
  error: 'didn’t load for our checker',
  ours: 'is one our own safety check stopped us from reading in full'
};
function unread(c) {
  const D = read('unread-sites.json'); const u = D && D.counties && D.counties[c.geoid];
  return u && (u.sites || []).length ? u : null;
}
function unreadCount() { const D = read('unread-sites.json'); return D && D.counties ? Object.keys(D.counties).length : 0; }
function unreadBox(c) {
  const u = unread(c); if (!u) return '';
  const host = (x) => String(x).replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');
  const one = (s) => `Its ${esc(s.what)}, <a href="${esc(s.url)}" rel="noopener">${esc(host(s.url))}</a>, ${WHY[s.why] || WHY.error}.`;
  return `<div class="issue" style="display:block;border-left:3px solid var(--partial)"><b>We couldn’t read all of ${esc(c.name)}’s website.</b> ${u.sites.map(one).join(' ')} It may open fine for you, so take a look yourself. A blank box below only means we couldn’t check it.</div>`;
}

const MARK = { yes: ['✓', 'Yes', 'var(--sourced)', 'var(--sourced-bg)'], partly: ['◐', 'Partly', 'var(--partial)', 'var(--partial-bg)'], no: ['✗', 'No', 'var(--dead)', 'var(--dead-bg)'] };

// The bars and the table, shared by county pages and town pages. `canAsk` is
// the county (petition links beside unmet boxes) or null; `word` fits the
// wording to the kind of government; `path` is the page a correction is about.
function draw(items, { name, path, blank = 'Not checked yet.', canAsk = null, word = (x) => x }) {
  const n = { yes: 0, partly: 0, no: 0 }; for (const k of Object.keys(items)) if (n[items[k].v] !== undefined) n[items[k].v]++;
  const done = n.yes + n.partly + n.no, open = ITEMS.length - done;
  const cell = (k, label) => { const m = items[k] && MARK[items[k].v]; return `<span title="${esc(label)}" style="flex:1;height:12px;${m ? `background:${m[2]};opacity:${items[k].v === 'partly' ? 0.55 : items[k].v === 'no' ? 0.25 : 1}` : 'border:1px dashed var(--rule)'}"></span>`; };
  const seg = LEVELS.map(([lv, name]) => `<span style="display:flex;gap:2px;flex:${ITEMS.filter(i => i[3] === lv).length}" title="${esc(name)}">${ITEMS.filter(i => i[3] === lv).map(([k, label]) => cell(k, label)).join('')}</span>`).join('');
  const link = (o) => o.url ? ` <a href="${esc(o.page ? encOnce(o.url).split('#')[0] + '#page=' + o.page : o.url)}" rel="noopener" class="soft" style="font-size:12px">source</a>` : '';
  const A = require('./asks'), c = canAsk;
  const row = ([k, label, what, , best]) => {
    const o = items[k], m = o && MARK[o.v];
    const ask = canAsk && (!o || o.v !== 'yes') ? A.askFor(k) : null;
    return `<tr><td style="white-space:nowrap;vertical-align:top"><span aria-hidden="true" style="display:inline-block;width:1.4em;color:${m ? m[2] : 'var(--ink-soft)'}">${m ? m[0] : '–'}</span><b>${esc(word(label))}</b></td><td style="vertical-align:top">${m ? `<b style="color:${m[2]}">${m[1]}.</b> ${esc(o.note || '')}${link(o)}` : `<span class="soft">${blank}</span>`}<br><span class="soft" style="font-size:12.5px">The bar: ${esc(word(what))}${best ? ` Who meets it: <a href="${esc(best.url)}" rel="noopener">${esc(best.text)}</a>.` : ''}</span>${ask ? (() => { const s = require('./requests').status(c.geoid, ask.id); return s ? `<br><span style="font-size:12.5px">${s.answered_at ? '✓ Records request answered ' + esc(s.answered_at) : s.overdue ? 'Records request filed ' + esc(s.filed_at) + ', no answer reported here yet' : 'Records request filed ' + esc(s.filed_at) + ', due about ' + esc(s.due)} · <a href="/us/${esc(c.st.toLowerCase())}/${esc(c.slug)}/ask/${esc(ask.id)}/request">status</a></span>` : ''; })() : ''}${ask ? `<br><a href="/us/${esc(c.st.toLowerCase())}/${esc(c.slug)}/ask/${esc(ask.id)}" style="font-size:13px;font-weight:600">Ask ${esc(c.name)} to post this — sign the petition →</a>` : ''}${!o || o.v !== 'yes' ? ` <a href="/us/feedback?kind=correction&from=${encodeURIComponent(path)}" class="soft" style="font-size:12px">Posted now? Show us</a>` : ''}</td></tr>`;
  };
  const rows = LEVELS.map(([lv, name, sub], i) => `<tr><td colspan="2" style="padding-top:${i ? 12 : 4}px"><b>${i + 1}. ${esc(name)}</b> <span class="soft" style="font-size:12.5px">— ${esc(sub)}</span></td></tr>${ITEMS.filter(x => x[3] === lv).map(row).join('')}`).join('');
  const summary = done
    ? `${n.yes} of ${done} checked item${done === 1 ? '' : 's'} met${n.partly ? `, ${n.partly} partly` : ''}${n.no ? `, ${n.no} not met` : ''}.${open ? ` ${open} not checked yet.` : ''}`
    : `Not checked yet for ${name}.`;
  return { summary, n, done, bars: `<div role="img" aria-label="${esc(summary)}" style="display:flex;gap:8px;max-width:520px;margin:6px 0 2px">${seg}</div>
<div aria-hidden="true" class="soft" style="display:flex;gap:8px;max-width:520px;font-size:11px;margin-bottom:12px">${LEVELS.map(([lv, nm]) => `<span style="flex:${ITEMS.filter(i => i[3] === lv).length};overflow:hidden;white-space:nowrap;text-overflow:ellipsis">${esc(nm)}</span>`).join('')}</div>`,
    table: `<div style="overflow-x:auto;max-width:100%"><table class="plain"><tbody>${rows}</tbody></table></div>` };
}

function block(c) {
  if (require('./nogov').none(c)) return ''; // no county government, so nothing to score
  const { items, checked, state } = get(c);
  const { summary, bars, table } = draw(items, { name: c.name, path: '/us/' + c.st.toLowerCase() + '/' + c.slug, canAsk: require('./asks').deliverable(c) ? c : null, blank: unread(c) ? 'Not checked: we couldn’t read all of the county’s website.' : 'Not checked yet.' });
  const link = (o) => o.url ? ` <a href="${esc(o.page ? encOnce(o.url).split('#')[0] + '#page=' + o.page : o.url)}" rel="noopener" class="soft" style="font-size:12px">source</a>` : '';
  const sm = state && MARK[state.v];
  return `
<section id="transparency">
<h2>Transparency meter <span class="sub">— what ${esc(c.name)} puts online about its money and its work</span></h2>
<p><b>${esc(summary)}</b> <span class="soft">A perfect score is all ${ITEMS.length}: every dollar traced to its receipt, and every meeting and vote on the record.</span></p>
${bars}
${unreadBox(c)}
${(() => { const t = timely(c, items); const camp = t && require('./asks').askFor('proposed'); return t && camp && require('./asks').deliverable(c) ? `<div class="issue" style="display:block;border-left:3px solid var(--accent)"><b>Most timely right now:</b> ${esc(t)} <a href="/us/${esc(c.st.toLowerCase())}/${esc(c.slug)}/ask/${esc(camp.id)}">Ask ${esc(c.name)} to post it before the vote →</a></div>` : ''; })()}
<p class="src" style="max-width:none">Work for ${esc(c.name)}? Most boxes turn green by posting documents the county already has. <a href="/us/${esc(c.st.toLowerCase())}/${esc(c.slug)}/officials">How to turn each box green →</a> · <a href="/us/${esc(c.st.toLowerCase())}/${esc(c.slug)}/flyer">Print a one-page flyer of this meter</a></p>
<details><summary>See each item</summary>
${table}
</details>
${state ? `<p style="margin-top:10px"><b>The state’s part:</b> ${sm ? `<span style="color:${sm[2]}">${sm[0]}</span> ` : ''}${esc(state.note)}${link(state)} <span class="soft" style="font-size:12.5px">(This is about the state, so it isn’t counted above.)</span></p>` : ''}
<p class="src" style="max-width:none">Each item is a fact with a link, not a grade. “Not checked yet” never counts against a county. ${checked ? `County website checked ${esc(checked)}. ` : ''}A county that publishes something we missed can show us with the box below, and we’ll fix it. <a href="/us/transparency">How the meter works, and who sets each bar →</a></p>
</section>`;
}

module.exports = { get, block, draw, unread, unreadCount, ITEMS, LEVELS, HOW, inProgress };
