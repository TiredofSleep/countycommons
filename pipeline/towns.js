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
    if (w) t.web = w;
    if (m) { t.spend = m.spend; t.revenue = m.revenue; t.debt = m.debt; t.schools = (m.fn.schools || 0); if (m.estimated >= 50) t.est = m.estimated; }
    if (walk[g + name.toLowerCase()]) t.walk = walk[g + name.toLowerCase()];
    (out[g] = out[g] || []).push(t); n++;
  }
  for (const a of Object.values(out)) a.sort((x, y) => (y.pop || 0) - (x.pop || 0) || x.name.localeCompare(y.name));
  fs.writeFileSync(path.join(NAT, 'towns.json'), JSON.stringify({ generated: new Date().toISOString().slice(0, 10), money_year: 2022, pop_year: 2024,
    sources: [{ label: 'U.S. Census Bureau, 2022 list of governments', url: 'https://www.census.gov/data/datasets/2022/econ/gus/public-use-files.html' }, { label: '2024 population estimates', url: 'https://www.census.gov/data/datasets/time-series/demo/popest/2020s-total-cities-and-towns.html' }, { label: '2022 Census of Governments: Finance', url: 'https://www.census.gov/data/datasets/2022/econ/local/public-use-datasets.html' }], counties: out }, null, 1));
  console.log(`${n} cities and towns in ${Object.keys(out).length} counties; no population: ${noPop.join(', ') || 'none'}; no money record: ${noMoney}; with a website: ${Object.values(out).flat().filter(t => t.web).length}`);
}

module.exports = { merged };
if (require.main === module) main(process.argv[2], process.argv[3]);
