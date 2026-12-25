// Build data/national/extra-ky-sd.json: transparency-meter answers for every
// county in Kentucky and South Dakota, from two statewide sources that list
// each county's money line by line.
//
// Usage:
//   node pipeline/state-extra-ky-sd.js ky     Kentucky Department for Local Government,
//                                             "Census-Receipts" and "Census-Disburse" reports
//   node pipeline/state-extra-ky-sd.js sd     South Dakota Department of Legislative Audit,
//                                             County Annual Report Database
//   node pipeline/state-extra-ky-sd.js all    both (default)
//   options: --cache <dir>  keep downloaded files here (default: OS temp folder)
//
// Output: { generated, sources: { key: { agency, title, as_of, source_page, ... } },
//           counties: { geoid: { <item>: { v, note, url } } } }
// Items filled:
//   KY  posted, current (only while the fiscal year is still under way), revenue, actual
//   SD  revenue, actual, debt, history
// Re-running one state replaces only that state's counties.
//
// Both sites answer a form POST, not a link, so each url is the report's landing
// page and the note says to choose the county.
//
// Requests go through plain curl with its default settings (no added headers):
// the South Dakota site turns away some non-curl clients. Any block (403, 429, bot
// check) stops the run; it is never retried another way.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'data', 'national', 'extra-ky-sd.json');
const COUNTIES = require(path.join(ROOT, 'data', 'national', 'counties.json')).counties;

const args = process.argv.slice(2);
const opt = (k) => { const i = args.indexOf(k); if (i < 0) return null; const v = args[i + 1]; args.splice(i, 2); return v; };
const CACHE = opt('--cache') || path.join(os.tmpdir(), 'state-extra-ky-sd-cache');
fs.mkdirSync(CACHE, { recursive: true });
const today = new Date().toISOString().slice(0, 10);

const big = (x) => { const a = Math.abs(x); return a >= 1e9 ? '$' + (x / 1e9).toFixed(2) + ' billion' : a >= 1e6 ? '$' + (x / 1e6).toFixed(1) + ' million' : '$' + Math.round(x).toLocaleString('en-US'); };
const norm = (s) => String(s || '').toLowerCase().replace(/\bcounty\b/g, '').replace(/[^a-z]/g, '');
const listAnd = (a) => a.length <= 1 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1];
// Catch-all or cut-off line names ("Other", "Miscellaneous revenues", "Receipts")
// say nothing on their own, so they are left out of the "biggest" lists (they
// still count in the totals).
const VAGUE = /^(.{0,3}|other( [a-z]+)?|misc[a-z]*( [a-z]+)?|receipts?|reimbursements?|refunds?|other receipts)$/i;
const countiesIn = (st) => new Map(COUNTIES.filter((c) => c.st === st).map((c) => [norm(c.name), c]));

// ── Fetching: plain curl, cached ────────────────────────────────────────────
function curl(key, url, form, jar) {
  const f = path.join(CACHE, key);
  if (fs.existsSync(f) && fs.statSync(f).size > 0) return fs.readFileSync(f, 'latin1');
  const a = ['-s', '-o', f, '-w', '%{http_code}', '--max-time', '600'];
  if (jar) a.push('-b', jar, '-c', jar);
  for (const [k, v] of Object.entries(form || {})) a.push('--data-urlencode', `${k}=${v}`);
  a.push(url);
  const code = execFileSync('curl', a, { encoding: 'utf8', maxBuffer: 1 << 20 }).trim();
  const body = fs.existsSync(f) ? fs.readFileSync(f, 'latin1') : '';
  const fail = (why) => { try { fs.unlinkSync(f); } catch (e) { /* none */ } throw new Error(`${why} at ${url}`); };
  if (code === '403' || code === '429') fail(`blocked (${code})`);
  if (code !== '200') fail(`HTTP ${code}`);
  if (/_Incapsula_Resource|cf-chl|captcha|Request Rejected/i.test(body.slice(0, 3000))) fail('bot check');
  return body;
}

// CSV → array of objects keyed by trimmed header. One record per line (the
// Kentucky files end lines with a bare CR and never wrap a field). A quote inside
// a quoted field closes it only before a comma or the line's end, because some
// descriptions carry a stray unescaped quote (SHERIFF"S).
function csv(text) {
  const rows = [];
  for (const line of text.split(/\r\n|\r|\n/)) {
    if (!line) continue;
    const row = []; let f = '', q = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (q) {
        if (ch === '"' && line[i + 1] === '"') { f += '"'; i++; }
        else if (ch === '"' && (i + 1 === line.length || line[i + 1] === ',')) q = false;
        else f += ch;
      } else if (ch === '"' && f === '') q = true;
      else if (ch === ',') { row.push(f); f = ''; }
      else f += ch;
    }
    row.push(f); rows.push(row);
  }
  const h = rows[0].map((x) => x.trim());
  return rows.slice(1).filter((r) => r.length > 1).map((r) => Object.fromEntries(h.map((k, i) => [k, (r[i] || '').trim()])));
}

// ───────────────────── Kentucky Department for Local Government ─────────────────────
// Every fiscal court files a quarterly report with the department on the state's
// uniform chart of accounts. The "Census" reports return every county's lines in
// one CSV: for receipts, the original budget, amendments and money received to
// date; for spending, the original budget, amendments, transfers and claims paid.
// Fayette and Jefferson (merged city-county governments) don't file these reports.
// Kentucky counties' fiscal year runs July 1 to June 30; FY2026 = July 2025 to June 2026.
const KY_PAGE = 'https://kydlgweb.ky.gov/Counties/16_CountyHome.cfm';

// Plain names for the uniform chart's receipt codes that every county uses the
// same way (checked against the descriptions counties give them). Other codes
// show the county's own description for that line.
const KY_NAMES = {
  4101: 'real estate tax', 4102: 'personal property tax', 4103: 'motor vehicle tax', 4104: 'delinquent property taxes',
  4130: 'bank franchise tax', 4131: 'franchise tax', 4134: 'occupational license tax', 4135: 'deed transfer tax',
  4139: 'net profits tax', 4502: 'federal prisoner payments', 4503: 'federal reimbursements', 4504: 'federal grants',
  4510: 'state grants', 4518: 'county road aid', 4519: 'municipal road aid', 4520: 'election cost repayment',
  4529: 'mineral severance tax', 4537: 'state prisoner payments', 4801: 'interest',
};

function kyFetch() {
  const home = curl('ky-home.html', KY_PAGE);
  const form = home.slice(home.indexOf('id="formReports"'));
  const fys = [...form.slice(form.indexOf('name="FY"')).matchAll(/<option value="(\d{4})"/g)].map((m) => +m[1]).sort((a, b) => b - a);
  const nums = new Map([...form.slice(0, form.indexOf('name="Report"')).matchAll(/<option value="(\d+)">([^<]+)/g)].map((m) => [m[1], m[2].trim()]));
  // Newest fiscal year with any rows (the newest one in the list is often empty).
  for (const fy of fys.slice(0, 3)) {
    const run = (report) => csv(curl(`ky-${report}-${fy}.csv`, KY_PAGE, { County: [...nums.keys()][0], Report: report, FY: String(fy), Submit: 'RUN' }));
    const rec = run('Census-Receipts');
    if (!rec.length) continue;
    return { fy, nums, rec, dis: run('Census-Disburse') };
  }
  throw new Error('no Kentucky fiscal year with data');
}

function kentucky(out) {
  const { fy, nums, rec, dis } = kyFetch();
  const idx = countiesIn('KY');
  const n = (x) => +x || 0;
  const quarter = (rows) => { const q = [...new Set(rows.map((r) => r.File_Type))].sort().pop() || ''; return +q.replace(/\D/g, '') || 0; };
  const fyLabel = `fiscal ${fy} (July ${fy - 1} to June ${fy})`;
  const underWay = today >= `${fy - 1}-07-01` && today <= `${fy}-06-30`;

  // A code's name: the plain name above, or the description this county gives it most.
  const nameOf = (code, rows) => {
    if (KY_NAMES[code]) return KY_NAMES[code];
    const n = {}; for (const r of rows) if (r.Code_MajorObject === code) { const t = r.Description.replace(/\s+/g, ' ').trim(); if (t) n[t] = (n[t] || 0) + 1; }
    // The county's own words go in quotes; one with a comma would read as two items.
    const top = Object.entries(n).sort((x, y) => y[1] - x[1])[0];
    return top && !top[0].includes(',') && !VAGUE.test(top[0]) ? `“${top[0].toLowerCase()}”` : 'other receipts';
  };

  const byC = (rows) => { const m = new Map(); for (const r of rows) { if (!m.has(r.County_Num)) m.set(r.County_Num, []); m.get(r.County_Num).push(r); } return m; };
  const R = byC(rec), D = byC(dis);
  const stats = { counties: 0, unmatched: [], missing: [] };

  for (const [num, name] of nums) {
    const c = idx.get(norm(name));
    if (!c) { stats.unmatched.push(name); continue; }
    // Spending lines coded 92xx ("reserved for transfers") are left out: that money
    // moves to another fund (receipt codes 4909/4910) and is budgeted and spent there.
    const rr = R.get(num) || [], dd = (D.get(num) || []).filter((r) => !/^92/.test(r.Code_MajorObject));
    if (!rr.length && !dd.length) { stats.missing.push(name); continue; }
    const it = {};
    const where = `On the Kentucky Department for Local Government’s county reports page, choose ${c.name}`;

    // Spending: budget (original + amendments + transfers, the state's “total available”)
    // against claims paid. Transfers count: counties move money from the 92xx reserve into
    // spending lines during the year.
    if (dd.length) {
      const plan = dd.reduce((s, r) => s + n(r.Budget_Original) + n(r.Budget_Amend) + n(r.Transfers), 0);
      const orig = dd.reduce((s, r) => s + n(r.Budget_Original), 0);
      // Say what was left out, so the figure can be matched to the county's own budget total.
      const held = (D.get(num) || []).filter((r) => /^92/.test(r.Code_MajorObject)).reduce((s, r) => s + n(r.Budget_Original), 0);
      const heldNote = held >= 50000 ? ` That first figure leaves out ${big(held)} set aside in reserve lines, to be moved later if needed.` : '';
      const spent = dd.reduce((s, r) => s + n(r.Claims_Allowed), 0);
      const q = quarter(dd);
      const lines = dd.length.toLocaleString('en-US');
      it.posted = { v: 'yes', note: `The Kentucky Department for Local Government shows ${c.name}’s ${fyLabel} budget, line by line: ${big(orig)} in spending as first adopted, ${big(plan)} after changes and transfers during the year, across ${lines} lines.${heldNote} ${where}, the year ${fy} and the “Census-Disburse” report.`, url: KY_PAGE };
      if (underWay) it.current = { v: 'yes', note: `${c.name}’s budget for ${fyLabel}, the year now under way, is on the Kentucky Department for Local Government’s site. ${where}, the year ${fy} and the “Census-Disburse” report.`, url: KY_PAGE };
      it.actual = q >= 4
        ? { v: 'yes', note: `The Kentucky Department for Local Government shows what ${c.name} spent in ${fyLabel}, line by line against its budget: ${big(spent)} spent of ${big(plan)} budgeted, counting changes and transfers during the year. ${where}, the year ${fy} and the “Census-Disburse” report.`, url: KY_PAGE }
        : { v: 'partly', note: `The Kentucky Department for Local Government shows ${c.name}’s spending against its budget through quarter ${q} of ${fyLabel}: ${big(spent)} spent of ${big(plan)} budgeted, counting changes and transfers so far. The full year isn’t in yet. ${where}, the year ${fy} and the “Census-Disburse” report.`, url: KY_PAGE };
    }

    // Receipts: every line except carry-forward balances and transfers between funds (49xx).
    const src = rr.filter((r) => /^4[1-8]\d\d$/.test(r.Code_MajorObject));
    if (src.length) {
      const plan = src.reduce((s, r) => s + n(r.Budget_Original) + n(r.Budget_Amend), 0);
      const got = src.reduce((s, r) => s + n(r.Rec_To_Date), 0);
      const by = {}; for (const r of src) by[r.Code_MajorObject] = (by[r.Code_MajorObject] || 0) + n(r.Rec_To_Date);
      const top = Object.entries(by).filter(([, v]) => v > 0).map(([k, v]) => [nameOf(k, src), v]).filter(([k]) => !VAGUE.test(k)).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, v]) => `${k} ${big(v)}`);
      // "Yes" when taxes have their own lines (41xx). Grants need no test: the uniform
      // chart codes them federal (4502-4504) or state (4510) for every county.
      const taxes = Object.keys(by).filter((k) => /^41/.test(k) && src.some((r) => r.Code_MajorObject === k && (n(r.Rec_To_Date) || n(r.Budget_Original))));
      const q = quarter(rr);
      const so = q >= 4 ? 'collected' : `collected through quarter ${q}`;
      const yes = taxes.length >= 2;
      it.revenue = { v: yes ? 'yes' : 'partly', note: `The Kentucky Department for Local Government shows where ${c.name}’s money came from in ${fyLabel}, line by line: ${big(plan)} planned, ${big(got)} ${so}. ${yes ? 'Each tax has its own line, and grants are listed as federal or state.' : `It lists ${taxes.length} tax line${taxes.length === 1 ? '' : 's'}.`} The biggest: ${listAnd(top)}. ${where}, the year ${fy} and the “Census-Receipts” report.`, url: KY_PAGE };
    }
    out.counties[c.geoid] = it;
    stats.counties++;
  }
  const missingKy = [...idx.values()].filter((c) => !out.counties[c.geoid]).map((c) => c.name);
  out.sources.ky_dlg = {
    agency: 'Kentucky Department for Local Government',
    title: `County reports: Census-Receipts and Census-Disburse, ${fyLabel}, quarter ${quarter(dis)}`,
    as_of: today,
    source_page: KY_PAGE,
    how: 'POST form: choose a county, the report and the fiscal year, then RUN. Each Census report returns every filing county as one CSV.',
    fy, current_filled: underWay,
    not_listed: missingKy,
  };
  console.log(`KY: fiscal ${fy}, ${stats.counties} counties${underWay ? '' : ' (fiscal year over, so "current" left blank)'}; not in the reports: ${missingKy.join(', ') || 'none'}${stats.unmatched.length ? '; unmatched: ' + stats.unmatched.join(', ') : ''}`);
}

// ───────────────── South Dakota Department of Legislative Audit ─────────────────
// Each county files its annual report with the department; the County Annual Report
// Database shows the year-end amounts by fund and account (assets, liabilities,
// equity, revenue and spending), 2009 to the newest year filed.
const SD_PAGE = 'https://apps.sd.gov/DLASearches/countymenu.aspx';

function sdFetch() {
  const jar = path.join(CACHE, 'sd-cookies.txt');
  const page = curl('sd-menu.html', SD_PAGE, null, jar);
  const hidden = {};
  for (const m of page.matchAll(/<input type="hidden" name="([^"]+)" id="[^"]*" value="([^"]*)"/g)) hidden[m[1]] = m[2].replace(/&amp;/g, '&');
  const ysel = page.slice(page.indexOf('name="cmbYear"'));
  const years = [...ysel.slice(0, ysel.indexOf('</select>')).matchAll(/<option value="(\d{4})"/g)].map((m) => +m[1]).sort((a, b) => b - a);
  const blank = { cmbCounty: 'ALL', cmbYear: 'ALL', cmbFund: '', cmbAsset: '', cmbLiability: '', cmbEquity: '', cmbRevenue: '', cmbExpenditure: '' };
  const q = (key, year, kind, account) => {
    const f = { ...hidden, ...blank, cmbYear: String(year) };
    if (account) f[`cmb${kind}`] = account;
    f[`btnSearch${kind}`] = 'Search';
    return table(curl(`sd-${key}.html`, SD_PAGE, f, jar));
  };
  return { years, q };
}

// Result table → rows { county, year, fund, fundDesc, account, desc, amount }.
function table(html) {
  const out = [];
  for (const m of html.matchAll(/<tr>\s*((?:<td[^>]*>[^<]*<\/td>\s*){8})<\/tr>/g)) {
    const td = [...m[1].matchAll(/<td[^>]*>([^<]*)<\/td>/g)].map((x) => x[1].replace(/&amp;/g, '&').trim());
    out.push({ county: td[0], year: +td[2], fund: td[3], fundDesc: td[4], account: td[5], desc: td[6], amount: +td[7].replace(/[,$]/g, '') || 0 });
  }
  return out;
}

function southDakota(out) {
  const { years, q } = sdFetch();
  const Y = years[0];
  const idx = countiesIn('SD');
  // Two newest years, so a county that hasn't filed the newest one still shows its last.
  const get = (kind) => [...q(`${kind.toLowerCase()}-${Y}`, Y, kind), ...q(`${kind.toLowerCase()}-${Y - 1}`, Y - 1, kind)];
  const rev = get('Revenue'), exp = get('Expenditure'), lia = get('Liability');
  // Years on file: every year's current property tax line (each county reports it).
  const hist = q('history-31100', 'ALL', 'Revenue', '31100');
  const yearsOf = new Map(); for (const r of hist) { if (!yearsOf.has(r.county)) yearsOf.set(r.county, new Set()); yearsOf.get(r.county).add(r.year); }
  for (const r of [...rev, ...exp, ...lia]) { if (!yearsOf.has(r.county)) yearsOf.set(r.county, new Set()); yearsOf.get(r.county).add(r.year); }

  const group = (rows) => { const m = new Map(); for (const r of rows) { const k = r.county + '|' + r.year; if (!m.has(k)) m.set(k, []); m.get(k).push(r); } return m; };
  const RV = group(rev), EX = group(exp), LI = group(lia);
  const counties = new Set([...rev, ...exp, ...lia, ...hist].map((r) => r.county));
  let filled = 0; const unmatched = [], stale = [];
  // Fiduciary funds (750) hold taxes the county collects for schools, towns and others.
  const own = (r) => r.fund !== '750';

  for (const name of counties) {
    const c = idx.get(norm(name));
    if (!c) { unmatched.push(name); continue; }
    const yr = [Y, Y - 1].find((y) => RV.has(name + '|' + y) || EX.has(name + '|' + y));
    if (!yr) continue;
    if (yr !== Y) stale.push(`${c.name} (${yr})`);
    const it = {};
    const where = `On the South Dakota Department of Legislative Audit’s County Annual Report Database, choose ${c.name} and the year ${yr}`;
    const late = yr !== Y ? ` Its ${Y} report isn’t in the database yet.` : '';

    const rv = (RV.get(name + '|' + yr) || []).filter(own);
    if (rv.length) {
      const src = rv.filter((r) => !/^37/.test(r.account)); // 37xxx: transfers in, loans, insurance and sales of property
      const total = src.reduce((s, r) => s + r.amount, 0);
      const by = {}; for (const r of src) { const k = r.desc.replace(/--Current$/, ''); by[k] = (by[k] || 0) + r.amount; }
      const top = Object.entries(by).filter(([k, v]) => v > 0 && !VAGUE.test(k)).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, v]) => `${k.toLowerCase()} ${big(v)}`);
      const taxes = new Set(src.filter((r) => /^31/.test(r.account) && r.amount).map((r) => r.account));
      const yes = taxes.size >= 2;
      it.revenue = { v: yes ? 'yes' : 'partly', note: `The South Dakota Department of Legislative Audit shows where ${c.name}’s money came from in ${yr}, account by account: ${big(total)} in all, not counting taxes it collects for other governments or money moved between its own funds. ${yes ? 'Each tax has its own line, and grants are listed as federal or state.' : 'It shows only one tax line.'} The biggest: ${listAnd(top)}.${late} ${where}, then search revenue.`, url: SD_PAGE };
    }

    const ex = (EX.get(name + '|' + yr) || []).filter(own);
    if (ex.length) {
      const spend = ex.filter((r) => !/^91/.test(r.account)); // 91xxx: transfers out and other financing uses
      const total = spend.reduce((s, r) => s + r.amount, 0);
      const by = {}; for (const r of spend) by[r.desc] = (by[r.desc] || 0) + r.amount;
      const top = Object.entries(by).filter(([k, v]) => v > 0 && !VAGUE.test(k)).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, v]) => `${k.toLowerCase()} ${big(v)}`);
      it.actual = { v: 'yes', note: `The South Dakota Department of Legislative Audit shows what ${c.name} actually spent in ${yr}, by office and purpose: ${big(total)}, not counting money moved between its own funds. The biggest: ${listAnd(top)}.${late} ${where}, then search spending.`, url: SD_PAGE };
    }

    const li = LI.get(name + '|' + yr) || [];
    if (li.length || rv.length) {
      const sum = (re) => li.filter((r) => re.test(r.account)).reduce((s, r) => s + r.amount, 0);
      const bonds = sum(/^(22600|24100)$/), notes = sum(/^20500$/), other = sum(/^24500$/), leases = sum(/^24000$/);
      const parts = [[bonds, 'bonds'], [notes, 'notes'], [other, 'other long-term debt'], [leases, 'software subscriptions']].filter(([v]) => v > 0).map(([v, k]) => `${big(v)} in ${k}`);
      const owed = parts.length ? `${c.name} owed ${listAnd(parts)} at the end of ${yr}` : `${c.name} reported no bonds, notes or other long-term debt at the end of ${yr}`;
      it.debt = { v: 'partly', note: `The South Dakota Department of Legislative Audit shows what the county owes. ${owed}. It doesn’t list each loan, who holds it, or the yearly payments.${late} ${where}, then search liabilities.`, url: SD_PAGE };
    }

    const ys = [...(yearsOf.get(name) || [])].sort((a, b) => a - b);
    if (ys.length) {
      it.history = { v: 'partly', note: `The South Dakota Department of Legislative Audit keeps ${c.name}’s year-end results for ${ys.length} years, ${ys[0]} to ${ys[ys.length - 1]}. It doesn’t have the county’s budgets or its payments. On the department’s County Annual Report Database, choose ${c.name} and any year.`, url: SD_PAGE };
    }
    if (Object.keys(it).length) { out.counties[c.geoid] = it; filled++; }
  }
  out.sources.sd_dla = {
    agency: 'South Dakota Department of Legislative Audit',
    title: `County Annual Report Database (year-end revenue, spending and liabilities by fund and account), ${years[years.length - 1]}-${Y}`,
    as_of: today,
    source_page: SD_PAGE,
    how: 'ASP.NET form: choose a county (or ALL), a year and a fund, then search an account group. Results are an HTML table.',
    year: Y,
    older_year_used: stale,
  };
  console.log(`SD: ${Y}, ${filled} counties; older year used for ${stale.join(', ') || 'none'}${unmatched.length ? '; unmatched: ' + unmatched.join(', ') : ''}`);
}

// ── Main ───────────────────────────────────────────────────────────────────
const which = (args[0] || 'all').toLowerCase();
let out = { generated: today, sources: {}, counties: {} };
try { out = JSON.parse(fs.readFileSync(OUT, 'utf8')); } catch (e) { /* new file */ }
out.generated = today;
const drop = (st) => { for (const c of COUNTIES) if (c.st === st) delete out.counties[c.geoid]; };
if (which === 'ky' || which === 'all') { drop('KY'); delete out.sources.ky_dlg; kentucky(out); }
if (which === 'sd' || which === 'all') { drop('SD'); delete out.sources.sd_dla; southDakota(out); }
out.counties = Object.fromEntries(Object.entries(out.counties).sort(([a], [b]) => a.localeCompare(b)));
fs.writeFileSync(OUT, JSON.stringify(out, null, 1) + '\n');
const tally = {};
for (const [g, items] of Object.entries(out.counties)) {
  const st = (COUNTIES.find((c) => c.geoid === g) || {}).st;
  for (const [k, o] of Object.entries(items)) { const key = `${st} ${k} ${o.v}`; tally[key] = (tally[key] || 0) + 1; }
}
console.log(Object.entries(tally).sort().map(([k, v]) => `${k}: ${v}`).join('\n'));
console.log('wrote', path.relative(ROOT, OUT));
