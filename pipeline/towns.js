// Places with no county government of their own (config/no-county.json).
//   1. data/national/towns.json: every city and town that governs inside each
//      county with no county government, with its people, website and money.
//   2. data/national/local.json: where one city-and-county government runs
//      everything, that government's figures become the county's.
// Inputs in <dir>: general.csv (Census 2022 list of governments), sub.csv
// (Census 2024 population estimates, sub-est2024.csv), web.json and
// gaps-found.json (websites, each opened and checked by hand or by script; the
// Census addresses are old, and some now lead to gambling sites, so an address
// that isn't in these files is never linked).
//   node pipeline/towns.js <dir> <cogDir>
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const NAT = path.join(ROOT, 'data', 'national');
const J = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const CFG = J(path.join(ROOT, 'config', 'no-county.json'));

function merged(counties, record, list) {
  const pop = Object.fromEntries(list.map(c => [c.geoid, c.pop2024 || 0]));
  for (const [g, m] of Object.entries(CFG.merged)) {
    const r = record(m.unit); if (!r) { console.error('no Census record for ' + m.name); continue; }
    const c = counties[g] = counties[g] || { gov: null, local: null };
    c.gov = { ...r, name: m.name, type: 'merged', pop: Math.max(r.pop || 0, pop[g] || 0) };
  }
}

function csv(text) {
  const rows = []; let row = [], f = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += ch; }
    else if (ch === '"') q = true;
    else if (ch === ',') { row.push(f); f = ''; }
    else if (ch === '\n') { row.push(f.replace(/\r$/, '')); rows.push(row); row = []; f = ''; }
    else f += ch;
  }
  if (f || row.length) { row.push(f); rows.push(row); }
  const h = rows.shift(); return rows.filter(r => r.length === h.length).map(r => Object.fromEntries(h.map((k, i) => [k, r[i]])));
}

// Connecticut's Office of Policy and Management publishes every town's spending
// by department and its pension plans (public domain, data.ct.gov). Files in
// <dir>/../ctopm: e2qt-k238.json (spending), 73q3-sgr8.json (pensions),
// pcg4-s5rc.json (adopted budgets, five years).
function connecticut(out, dir) {
  const d = path.join(dir, '..', 'ctopm'); if (!fs.existsSync(path.join(d, 'e2qt-k238.json'))) return;
  const up = (x) => String(x || '').toUpperCase().trim(), spend = {}, pen = {}, plan = {};
  for (const r of J(path.join(d, 'e2qt-k238.json'))) {
    const y = (spend[up(r.entity_name)] = spend[up(r.entity_name)] || {}), o = (y[r.year] = y[r.year] || { by: {}, total: 0 }), v = +r.total || 0;
    if (r.function_description === 'Total Expenditures') o.total = v; else if (/ Total$/.test(r.function_description)) o.by[r.function_description.replace(/ Total$/, '')] = v;
    else if (v && r.department_description !== r.function_description) (o.dept = o.dept || []).push([r.department_description, v]);
  }
  for (const r of J(path.join(d, '73q3-sgr8.json'))) (pen[up(r.entity_name)] = pen[up(r.entity_name)] || {}, pen[up(r.entity_name)][r.year] = pen[up(r.entity_name)][r.year] || []).push([r.c_2_plan_name, Math.round(+r.j_6_total_pension_liability || 0), Math.round(+r.j_8_plan_fiduciary_net || 0)]);
  const bud = {}; let nb = 0, odd = [];
  for (const r of J(path.join(d, 'pcg4-s5rc.json'))) (bud[up(r.entity_name)] = bud[up(r.entity_name)] || []).push(r);
  let n = 0;
  for (const g of Object.keys(out)) if (g.startsWith('09')) for (const t of out[g]) {
    if (t.kind === 'borough' || out[g].some(o => o !== t && o.name === t.name && o.kind === 'town' && t.kind === 'city')) continue; // the state lists towns, not boroughs inside them
    const rows = (bud[up(t.name)] || []).filter(r => +r.total_expenditures > 0).sort((a, b) => b.fiscal_period_of_budget - a.fiscal_period_of_budget), r = rows[0];
    if (r) {
      const v = (k) => Math.round(+r[k] || 0), parts = v('education_expenditures') + v('debt_service') + v('contingency_amount') + v('all_other_expenditures'), total = v('total_expenditures');
      if (Math.abs(parts - total) <= Math.max(1000, total * 0.001)) {
        const mill = (x) => +x > 0 && +x < 120 ? +x : null;
        t.budget = { year: +r.fiscal_period_of_budget, total, schools: v('education_expenditures'), debt: v('debt_service'), reserve: v('contingency_amount'), other: v('all_other_expenditures'), property: v('property_tax_revenue'), state: v('revenues_from_state_of_ct'),
          mill: mill(r.mill_rate_real_estate_personal), mill_cars: mill(r.mill_rate_motor_vehicle), adopted: String(r.date_budget_adopted || '').slice(0, 10) || null, past: rows.slice(1).map(x => [+x.fiscal_period_of_budget, Math.round(+x.total_expenditures)]) };
        nb++;
      } else odd.push(t.name + ' ' + parts + ' vs ' + total);
    }
    const s = spend[up(t.name)]; if (!s) continue;
    const y = Object.keys(s).filter(k => s[k].total > 0).sort().pop(); if (!y) continue;
    const sum = Object.values(s[y].by).reduce((a, b) => a + b, 0);
    if (Math.abs(sum - s[y].total) > Math.max(5000, s[y].total * 0.001)) { console.error('state parts do not add up: ' + t.name, sum, s[y].total); continue; }
    t.state = { year: +y, total: s[y].total, by: s[y].by, dept: (s[y].dept || []).sort((a, b) => b[1] - a[1]) };
    const p = pen[up(t.name)] && pen[up(t.name)][y]; if (p) t.state.pensions = p.filter(x => x[1] > 0);
    n++;
  }
  console.log('Connecticut state figures added for ' + n + ' towns; adopted budgets for ' + nb + (odd.length ? '; parts do not add up, left out: ' + odd.join('; ') : ''));
}

// The Massachusetts Division of Local Services publishes every city and town's
// year-end general fund spending by purpose (Schedule A). Files in
// <dir>/../madls: ma25.json (fiscal 2025 by purpose), tot.json (yearly totals).
function massachusetts(out, dir) {
  const d = path.join(dir, '..', 'madls'); if (!fs.existsSync(path.join(d, 'ma25.json'))) return;
  const key = (x) => String(x || '').toLowerCase().replace(/[^a-z]/g, ''), by = {}, tot = {};
  for (const [k, v] of Object.entries(J(path.join(d, 'ma25.json')))) by[key(k)] = v;
  for (const [k, v] of Object.entries(J(path.join(d, 'tot.json')))) tot[key(k)] = v;
  const NAME = { 'Fixed Costs': 'Fixed costs, such as health insurance and pensions', 'Intergov Assessments': 'Charges from the state and regional agencies', 'Other Expenditures': 'Other', 'Culture and Recreation': 'Culture and recreation', 'General Government': 'General government', 'Public Safety': 'Public safety', 'Public Works': 'Public works', 'Human Services': 'Human services', 'Debt Service': 'Debt payments' };
  let n = 0; const miss = [];
  for (const g of Object.keys(out)) if (g.startsWith('25')) for (const t of out[g]) {
    const r = (by[key(t.name)] || {})['2025']; if (!r) { miss.push(t.name); continue; }
    const past = Object.entries(tot[key(t.name)] || {}).filter(([y]) => +y < 2025).map(([y, v]) => [+y, v]).sort((a, b) => b[0] - a[0]);
    t.state = { year: 2025, total: r.total, by: Object.fromEntries(Object.entries(r.by).filter(x => x[1] > 0).map(([k, v]) => [NAME[k] || k, v])), dept: [], past };
    n++;
  }
  console.log('Massachusetts state figures added for ' + n + ' towns' + (miss.length ? '; missing: ' + miss.join(', ') : ''));
}

// Rhode Island: audited spending by department and money in by source, from the
// state's Municipal Transparency Portal file (summed to rimf/ri.json).
function rhodeisland(out, dir) {
  const f = path.join(dir, '..', 'rimf', 'ri.json'); if (!fs.existsSync(f)) return;
  const R = J(f);
  // Years we don't use, and why: checked by hand against the state's file.
  const SKIP = { 'South Kingstown': [2024, 'The state’s file lists almost every 2024 line for this town twice, so we show 2023.'], Tiverton: [2024, 'The state’s file has no 2024 amounts for this town, so we show 2023.'] };
  const NAME = { Education: 'Schools (what the PLACE paid in)', OPEB: 'Health care for retired workers', 'Parks and Rec': 'Parks and recreation', 'Public Safety - Other': 'Other public safety', 'Police Department': 'Police', 'Fire Department': 'Fire', 'Centralized Information Technology': 'Computers and technology', 'Centralized Dispatch': 'Emergency dispatch', 'General Government': 'General government', 'Debt Service': 'Debt payments', 'Public Works': 'Public works', 'Social Services': 'Social services' };
  let n = 0; const miss = [];
  for (const g of Object.keys(out)) if (g.startsWith('44')) for (const t of out[g]) {
    const ys = R[t.name]; if (!ys) { miss.push(t.name); continue; }
    const sk = SKIP[t.name], y = Object.keys(ys).map(Number).filter(v => ys[v].total > 0 && !(sk && sk[0] === v)).sort((a, b) => b - a)[0], x = ys[y];
    const past = [1, 2, 3, 4].map(d => y - d).filter(v => ys[v] && ys[v].total > 0).map(v => [v, ys[v].total]);
    const sch = (R[t.name + ' school district'] || {})[y];
    t.state = { year: y, total: x.total, by: Object.fromEntries(Object.entries(x.by).filter(e => e[1] > 0).map(([k, v]) => [(NAME[k] || k).replace('PLACE', t.kind), v])), dept: [], past, in: x.in, levy: x.levy };
    if (sch && sch.total > 0) t.state.school = sch.total;
    if (sk) t.state.why = sk[1];
    n++;
  }
  console.log('Rhode Island state figures added for ' + n + ' towns' + (miss.length ? '; missing: ' + miss.join(', ') : ''));
}

function main(dir, cogDir) {
  const { record } = require('./lib-cog')(cogDir);
  const N = J(path.join(NAT, 'counties.json')).counties;
  const Lp = path.join(NAT, 'local.json'), L = J(Lp);
  merged(L.finance.counties, record, N);
  fs.writeFileSync(Lp, JSON.stringify(L));

  const key = (n) => n.toLowerCase().replace(/( town)? (city|town)$/, '').replace(/ town$/, ''); // “Methuen Town city” and “METHUEN TOWN” are one place
  const est = {}; // "st:code" → { name, pop } from cities (162) and New England towns (061)
  for (const r of csv(fs.readFileSync(path.join(dir, 'sub.csv'), 'latin1'))) {
    const code = r.SUMLEV === '162' ? r.PLACE : r.SUMLEV === '061' ? r.COUSUB : null;
    if (code && code !== '00000' && (r.SUMLEV === '162' || r.FUNCSTAT === 'A')) est[r.SUMLEV + r.STATE + code] = est[r.STATE + key(r.NAME)] = { name: r.NAME, pop: +r.POPESTIMATE2024 };
  }
  const web = J(path.join(dir, 'web.json')); const found = fs.existsSync(path.join(dir, 'gaps-found.json')) ? J(path.join(dir, 'gaps-found.json')) : {};
  // Budgets already walked line by line on a full County Commons site.
  const walk = {};
  for (const c of N) if (c.site) { const t = c.site.split('.')[0]; const f = path.join(ROOT, 'data', 'corpus-' + t, 'municipalities.json'); if (fs.existsSync(f)) for (const p of J(f).places || []) if (p.ingested) walk[c.geoid + p.name.toLowerCase()] = `https://${c.site}/places/${p.slug}`; }
  const out = {}; let n = 0, noPop = [], noMoney = 0;
  for (const r of csv(fs.readFileSync(path.join(dir, 'general.csv'), 'utf8'))) {
    const g = r.FIPS_STATE + r.FIPS_COUNTY; if (!CFG.none[g] || r.IS_ACTIVE !== 'Y') continue;
    const city = r.UNIT_TYPE.startsWith('2');
    const e = est[(city ? '162' : '061') + r.FIPS_STATE + r.FIPS_PLACE] || est[(city ? '061' : '162') + r.FIPS_STATE + r.FIPS_PLACE] || (city && est[r.FIPS_STATE + key(r.UNIT_NAME.replace(/^CITY OF /, ''))]);
    const plain = r.UNIT_NAME.replace(/^(CITY|TOWN|BOROUGH) OF /, '').toLowerCase().replace(/\b[a-z]/g, x => x.toUpperCase());
    const name = e ? e.name.replace(/ \(balance\)$/, '').replace(/( Town)? (city|town|borough)$/, '') : plain.replace(/ Association$/, '');
    const kind = (/^(CITY|TOWN|BOROUGH)/.exec(r.UNIT_NAME) || ['town'])[0].toLowerCase();
    if (!e) noPop.push(plain + ' ' + g);
    const m = record(g.slice(0, 2) + r.UNIT_TYPE[0] + g.slice(2) + r.CENSUS_ID_PID6); if (!m) noMoney++; // the finance file's id: state, type, county, unit
    const w = found[r.CENSUS_ID_GIDID] ? found[r.CENSUS_ID_GIDID].url : (web[r.CENSUS_ID_GIDID] || {}).u;
    const t = { name, kind, pop: e ? e.pop : null };
    if (w) t.web = w; // out-of-date Census addresses are corrected below, once the page address is known
    if (m) { t.spend = m.spend; t.revenue = m.revenue; t.debt = m.debt; t.schools = (m.fn.schools || 0); t.rev = m.rev; t.fn = m.fn; if (m.interest) t.interest = m.interest; if (m.estimated >= 50) t.est = m.estimated; }
    if (walk[g + name.toLowerCase()]) t.walk = walk[g + name.toLowerCase()];
    (out[g] = out[g] || []).push(t); n++;
  }
  for (const [g, a] of Object.entries(out)) {
    a.sort((x, y) => (y.pop || 0) - (x.pop || 0) || x.name.localeCompare(y.name));
    const slug = (x) => x.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    for (const t of a) t.slug = slug(t.name) + (a.filter(o => slug(o.name) === slug(t.name)).length > 1 ? '-' + t.kind : '');
    const FIX = J(path.join(ROOT, 'config', 'town-web-fixes.json')).web; for (const t of a) if (FIX[g + ':' + t.slug]) t.web = FIX[g + ':' + t.slug];
  }
  connecticut(out, dir);
  massachusetts(out, dir);
  rhodeisland(out, dir);
  fs.writeFileSync(path.join(NAT, 'towns.json'), JSON.stringify({ generated: new Date().toISOString().slice(0, 10), money_year: 2022, pop_year: 2024,
    sources: [{ label: 'U.S. Census Bureau, 2022 list of governments', url: 'https://www.census.gov/data/datasets/2022/econ/gus/public-use-files.html' }, { label: '2024 population estimates', url: 'https://www.census.gov/data/datasets/time-series/demo/popest/2020s-total-cities-and-towns.html' }, { label: '2022 Census of Governments: Finance', url: 'https://www.census.gov/data/datasets/2022/econ/local/public-use-datasets.html' }], counties: out }, null, 1));
  console.log(`${n} cities and towns in ${Object.keys(out).length} counties; no population: ${noPop.join(', ') || 'none'}; no money record: ${noMoney}; with a website: ${Object.values(out).flat().filter(t => t.web).length}`);
}

module.exports = { merged };
if (require.main === module) main(process.argv[2], process.argv[3]);
