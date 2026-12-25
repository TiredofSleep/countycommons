// Build data/national/incentives.json: the tax breaks and deals a county gives
// to companies (meter item `incentives`), from state-run registries that cover
// every county in a state at once.
//
// Usage:
//   node pipeline/state-incentives.js tx     Texas Comptroller, Local Development Agreement
//                                            Database (Tax Code Ch. 312 abatements and Local
//                                            Government Code Ch. 380/381 agreements), fetched live
//   node pipeline/state-incentives.js ny     New York Authorities Budget Office, Industrial
//                                            Development Agencies' Project Data (data.ny.gov), live
//   node pipeline/state-incentives.js all    both
//   options: --cache <dir>  keep downloaded files here (default: OS temp folder)
//
// Output: { generated, sources: { key: { agency, title, as_of, source_page, data, scope } },
//           counties: { geoid: { v, note, url, source } } }
//   v = 'yes'    the state lists each deal the county itself made, with the company and
//                the terms
//       'partly' the state's self-reported list is empty for the county; or
//                the deals are listed, but a separate public authority made them, not
//                the county government (New York IDAs)
// Re-running a source replaces only that source's entries. When two sources cover one
// county, the stronger grade wins.
//
// Sources checked and not used are listed at the bottom of this file.
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'data', 'national', 'incentives.json');
const COUNTIES = require(path.join(ROOT, 'data', 'national', 'counties.json')).counties;

const args = process.argv.slice(2);
const opt = (k) => { const i = args.indexOf(k); if (i < 0) return null; const v = args[i + 1]; args.splice(i, 2); return v; };
const CACHE = opt('--cache') || path.join(os.tmpdir(), 'state-incentives-cache');
fs.mkdirSync(CACHE, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const money = (n) => {
  const a = Math.abs(n);
  if (a >= 1e9) return '$' + (Math.round(n / 1e8) / 10) + ' billion';
  if (a >= 1e6) return '$' + (Math.round(n / 1e5) / 10) + ' million';
  return '$' + Math.round(n).toLocaleString('en-US');
};
const num = (n) => Math.round(n).toLocaleString('en-US');
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const longDate = (iso) => { const [y, m, d] = iso.slice(0, 10).split('-').map(Number); return `${MONTHS[m - 1]} ${d}, ${y}`; };
const plural = (n, one, many) => `${num(n)} ${n === 1 ? one : (many || one + 's')}`;
const norm = (s) => String(s || '').toLowerCase().replace(/\bcounty\b/g, '').replace(/[^a-z]/g, '');
const today = new Date().toISOString().slice(0, 10);

// Cached GET. Stops on any block (403/429/bot check): never retried another way.
async function get(url) {
  const f = path.join(CACHE, url.replace(/^https?:\/\//, '').replace(/[^a-z0-9._-]+/gi, '_').slice(0, 180));
  if (fs.existsSync(f)) return fs.readFileSync(f, 'utf8');
  const r = await fetch(url);
  if (r.status === 403 || r.status === 429) throw new Error(`blocked (${r.status}) at ${url}`);
  if (!r.ok) throw new Error(`HTTP ${r.status} at ${url}`);
  const s = await r.text();
  if (/_Incapsula_Resource|cf-chl|captcha/i.test(s.slice(0, 2000))) throw new Error(`bot check at ${url}`);
  fs.writeFileSync(f, s);
  await sleep(250);
  return s;
}

// RFC 4180 CSV → array of objects keyed by trimmed header.
function csv(text) {
  const s = text.replace(/^﻿/, '');
  const rows = []; let row = [], f = '', q = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (q) { if (ch === '"') { if (s[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += ch; }
    else if (ch === '"') q = true;
    else if (ch === ',') { row.push(f); f = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && s[i + 1] === '\n') i++; row.push(f); rows.push(row); row = []; f = ''; }
    else f += ch;
  }
  if (f || row.length) { row.push(f); rows.push(row); }
  const h = rows[0].map((x) => x.trim());
  return rows.slice(1).filter((r) => r.length > 1).map((r) => Object.fromEntries(h.map((k, i) => [k, (r[i] || '').trim()])));
}

const countiesIn = (st) => COUNTIES.filter((c) => c.st === st);

// Up to three company names, as the state lists them, joined in plain words.
const clean = (n) => String(n || '').trim().replace(/^"+|"+$/g, '').trim(); // as listed, minus wrapping quotes
function listNames(names) {
  const u = [...new Set(names.map(clean).filter(Boolean))].slice(0, 3);
  if (u.length <= 1) return u.join('');
  return u.slice(0, -1).join('; ') + ' and ' + u[u.length - 1];
}

// ───────────────────────── Texas Comptroller ─────────────────────────
// Senate Bill 1340 (2023) made the Comptroller post every local Chapter 380/381
// economic development agreement and every Chapter 312 tax abatement in one
// database. Local governments must report 380/381 agreements (Gov. Code
// 403.0246(c), HB 2404, 2021); appraisal districts report each abatement and
// every taxing unit in it (Tax Code 312.005). Each record names the company and
// the terms (the signed agreement PDF for 380/381; the yearly abatement percent
// for each taxing unit for 312).
async function texas() {
  const SRC = 'tx_comptroller';
  const API = 'https://api.comptroller.texas.gov/open-data/v1/tables';
  const FILES = 'https://assets.comptroller.texas.gov/open-data-files';
  const PAGE = 'https://comptroller.texas.gov/economy/development/search-tools/sb1340/search.php';
  const RESULTS = 'https://comptroller.texas.gov/economy/development/search-tools/sb1340/results.php';

  // "lastUpdated" stamp from the live API (the same feed the search page uses).
  const cols = ['agmt_nr', 'govt_name', 'govt_type', 'agmt_type', 'entity_nm', 'eff_dt', 'xpir_dt', 'prev_agmt_nr'];
  const p = new URLSearchParams({ draw: '1' });
  cols.forEach((d, i) => { p.set(`columns[${i}][data]`, d); p.set(`columns[${i}][name]`, ''); p.set(`columns[${i}][searchable]`, 'true'); p.set(`columns[${i}][orderable]`, 'true'); p.set(`columns[${i}][search][value]`, d === 'govt_type' ? 'County' : ''); p.set(`columns[${i}][search][regex]`, 'false'); });
  p.set('order[0][column]', '1'); p.set('order[0][dir]', 'asc'); p.set('start', '0'); p.set('length', '1'); p.set('search[value]', ''); p.set('search[regex]', 'false');
  const meta = JSON.parse(await get(`${API}/ch380?${p}`));
  const asOf = String(meta.lastUpdated || today).slice(0, 10);

  const a380 = csv(await get(`${FILES}/ch380.csv`)).filter((r) => r['Government Type'] === 'County');
  const a312 = csv(await get(`${FILES}/ch312-abatement-detail.csv`));

  const idx = new Map(countiesIn('TX').map((c) => [norm(c.name), c]));
  const per = new Map(); // geoid → { e380: [], e312: Map(recordId → info), old312: Set }
  const slot = (c) => { if (!per.has(c.geoid)) per.set(c.geoid, { e380: [], e312: new Map(), old312: new Set() }); return per.get(c.geoid); };
  const unmatched = new Set();

  // Chapter 380/381: agreements the county itself signed.
  for (const r of a380) {
    const c = idx.get(norm(r['Local Government Name']));
    if (!c) { unmatched.add(r['Local Government Name'] + ' (380/381)'); continue; }
    const xp = r['Expiration Date'] || '';
    if (xp && xp < today) continue; // ended by its own end date
    slot(c).e380.push({ nr: r['Agreement Number'], entity: r['Entity Name'], eff: r['Effective Date'] || '' });
  }

  // Chapter 312: abatements where the county is the lead or a participating taxing unit.
  // A record replaced by a newer one (New Record ID Linked to Older Record ID) is dropped.
  const replaced = new Set(a312.map((r) => r['New Record ID Linked to Older Record ID']).filter(Boolean));
  const mdY = (s) => { const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s || ''); return m ? `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}` : ''; };
  for (const r of a312) {
    const id = r['Record ID'];
    if (replaced.has(id)) continue;
    for (const k of ['Lead Taxing Unit Name', 'Taxing Unit Name']) {
      const m = /^(.+?)\s+County$/i.exec(r[k] || '');
      if (!m) continue;
      const c = idx.get(norm(m[1]));
      if (!c) continue; // e.g. "Fort Bend County Drainage District" never reaches here (not "… County")
      const s = slot(c);
      const xp = mdY(r['Expiration Date of Agreement']);
      const active = r['Abatement Status'] === 'Active' && (!xp || xp >= today);
      if (!active) { s.old312.add(id); continue; }
      if (!s.e312.has(id)) s.e312.set(id, { owner: r['Property Owner Name'], eff: mdY(r['Effective Date of Agreement']) });
    }
  }

  const out = {}; let yes = 0, none = 0;
  for (const c of countiesIn('TX')) {
    const short = c.name.replace(/ County$/, '');
    const url = `${RESULTS}?govt_type=County&govt_name=${encodeURIComponent(short)}`;
    const s = per.get(c.geoid) || { e380: [], e312: new Map(), old312: new Set() };
    const n312 = s.e312.size, n380 = s.e380.length, total = n312 + n380;
    if (!total) {
      const old = [...s.old312].filter((id) => !s.e312.has(id)).length;
      out[c.geoid] = {
        // An empty list is not proof: local governments report these themselves (Starr County's
        // 2025 audit shows $875,000 in abatements the state list lacks).
        v: 'partly', source: SRC, url,
        note: `The Texas Comptroller lists no active tax abatement agreements for this county as of ${longDate(asOf)}. It also lists no active Chapter 380 or 381 economic development agreements signed by the county. The list holds only what local governments report to the state, so an empty list doesn’t prove there are none.` +
          (old ? ` It shows ${plural(old, 'older tax abatement')} for the county that ${old === 1 ? 'has' : 'have'} ended.` : '')
      };
      none++; continue;
    }
    const parts = [];
    if (n312) parts.push(`${plural(n312, 'property tax break')} (Chapter 312 tax abatements)`);
    if (n380) parts.push(`${plural(n380, 'economic development agreement')} (Chapter 380 or 381)`);
    const recent = [
      ...[...s.e312.values()].map((x) => ({ name: x.owner, eff: x.eff })),
      ...s.e380.map((x) => ({ name: x.entity, eff: x.eff }))
    ].sort((a, b) => (b.eff || '').localeCompare(a.eff || ''));
    // Name only businesses and organizations, never a person (some deals are with individual artists).
    const ORG = /\b(LLC|L\.L\.C|Inc|Corp|Corporation|Company|Co|LP|L\.P|Ltd|LLP|Partners|Partnership|Holdings|Group|Council|Authority|Foundation|Association|Enterprises|Industries|Energy|Solar|Wind|Storage|Development|Properties|Express|Technology|Technologies|Systems|Services|Manufacturing|Logistics|Institute|Hospital|University|District)\b/i;
    const names = listNames(recent.map((x) => x.name).filter((n) => n && ORG.test(n) && !/\bdba\b|d\/b\/a/i.test(n)));
    out[c.geoid] = {
      v: 'yes', source: SRC, url,
      note: `The Texas Comptroller lists ${plural(total, 'active deal')} ${c.name} made with companies or groups as of ${longDate(asOf)}: ${parts.join(' and ')}. ` +
        `Each one names the company and its terms: how long it lasts and how much tax is cut or what the county pays` +
        (n380 ? ', with the signed agreement attached' : '') + '.' +
        (names ? (recent.length > 1 && names.includes(' and ') ? ` The newest include ${names}` : ` The newest is with ${names}`) + (/\.$/.test(names) ? '' : '.') : '')
    };
    yes++;
  }

  return {
    key: SRC,
    source: {
      agency: 'Texas Comptroller of Public Accounts',
      title: 'Local Development Agreement Database: Chapter 312 tax abatements and Chapter 380/381 economic development agreements',
      as_of: asOf, source_page: PAGE,
      data: `${FILES}/ch380.csv ${FILES}/ch312-abatement-detail.csv`,
      scope: 'Agreements in effect on or after Sept. 1, 2021, as reported by local governments (380/381) and appraisal districts (312). A county counts when it signed the 380/381 agreement or is a taxing unit in the abatement. Deals past their end date are left out.'
    },
    out, unmatched: [...unmatched], summary: { yes, with_deals: yes, no_active_deals: none }
  };
}

// ───────────────────────── New York Authorities Budget Office ─────────────────────────
// Every IDA reports each project to the ABO each year (Gen. Municipal Law 859,
// Public Authorities Law 2800): company, tax exemptions, PILOTs, and jobs promised
// vs. actual. An IDA is a separate public authority, not the county government,
// so county IDAs grade 'partly'. Counties with no county-wide IDA are left out.
// Agency → counties. Only IDAs that serve a whole county (or two). NYC IDA serves
// the five boroughs; its projects are split by ZIP code.
const NY_IDA = {
  'Albany County Industrial Development Agency': ['Albany'],
  'Allegany Industrial Development Agency': ['Allegany'],
  'Broome Industrial Development Agency': ['Broome'],
  'Cattaraugus Industrial Development Agency': ['Cattaraugus'],
  'Cayuga Industrial Development Agency': ['Cayuga'],
  'Chautauqua Industrial Development Agency': ['Chautauqua'],
  'Chemung Industrial Development Agency': ['Chemung'],
  'Chenango Industrial Development Agency': ['Chenango'],
  'Clinton County Industrial Development Agency': ['Clinton'],
  'Columbia Industrial Development Agency': ['Columbia'],
  'Cortland Industrial Development Agency': ['Cortland'],
  'Delaware County Industrial Development Agency': ['Delaware'],
  'Dutchess County Industrial Development Agency': ['Dutchess'],
  'Erie County Industrial Development Agency': ['Erie'],
  'Essex County Industrial Development Agency': ['Essex'],
  'Franklin County Industrial Development Agency': ['Franklin'],
  'Fulton County Industrial Development Agency': ['Fulton'],
  'Genesee County Industrial Development Agency': ['Genesee'],
  'Greene County Industrial Development Agency': ['Greene'],
  'Herkimer Industrial Development Agency': ['Herkimer'],
  'Jefferson Industrial Development Agency': ['Jefferson'],
  'Lewis County Industrial Development Agency': ['Lewis'],
  'Livingston County Industrial Development Agency': ['Livingston'],
  'Madison County Industrial Development Agency': ['Madison'],
  'Monroe Industrial Development Agency': ['Monroe'],
  'Montgomery County Industrial Development Agency': ['Montgomery'],
  'Nassau County Industrial Development Agency': ['Nassau'],
  'Niagara County Industrial Development Agency': ['Niagara'],
  'Oneida County Industrial Development Agency': ['Oneida'],
  'Onondaga County Industrial Development Agency': ['Onondaga'],
  'Ontario County Industrial Development Agency': ['Ontario'],
  'Orange County Industrial Development Agency': ['Orange'],
  'Orleans County Industrial Development Agency': ['Orleans'],
  'Oswego County Industrial Development Agency': ['Oswego'],
  'Otsego County Industrial Development Agency': ['Otsego'],
  'Putnam County Industrial Development Agency': ['Putnam'],
  'Rensselaer County Industrial Development Agency': ['Rensselaer'],
  'Rockland County Industrial Development Agency': ['Rockland'],
  'Saratoga County Industrial Development Agency': ['Saratoga'],
  'Schenectady County Industrial Development Agency': ['Schenectady'],
  'Schoharie County Industrial Development Agency': ['Schoharie'],
  'Schuyler County Industrial Development Agency': ['Schuyler'],
  'Seneca County Industrial Development Agency': ['Seneca'],
  'St. Lawrence County Industrial Development Agency': ['St. Lawrence'],
  'Steuben County Industrial Development Agency': ['Steuben'],
  'Suffolk County Industrial Development Agency': ['Suffolk'],
  'Sullivan County Industrial Development Agency': ['Sullivan'],
  'Tioga County Industrial Development Agency': ['Tioga'],
  'Tompkins County Industrial Development Agency': ['Tompkins'],
  'Ulster County Industrial Development Agency': ['Ulster'],
  'Warren and Washington Counties Industrial Development Agency': ['Warren', 'Washington'],
  'Wayne County Industrial Development Agency': ['Wayne'],
  'Westchester County Industrial Development Agency': ['Westchester'],
  'Wyoming County Industrial Development Agency': ['Wyoming'],
  'Yates County Industrial Development Agency': ['Yates'],
  'New York City Industrial Development Agency': ['New York', 'Kings', 'Bronx', 'Queens', 'Richmond']
};
// NYC ZIP code prefixes → county (borough).
function nycCounty(zip) {
  const z = String(zip || '').slice(0, 5);
  if (/^10[0-2]/.test(z)) return 'New York';
  if (/^103/.test(z)) return 'Richmond';
  if (/^104/.test(z)) return 'Bronx';
  if (/^112/.test(z)) return 'Kings';
  if (/^11(0|1|3|4|6)/.test(z)) return 'Queens';
  return null;
}

async function newYork() {
  const SRC = 'ny_abo';
  const DS = 'https://data.ny.gov/resource/9rtk-3fkw';
  const PAGE = 'https://data.ny.gov/Government-Finance/Industrial-Development-Agencies-Project-Data/9rtk-3fkw';
  const meta = JSON.parse(await get('https://data.ny.gov/api/views/9rtk-3fkw.json'));
  const updated = new Date((meta.rowsUpdatedAt || Date.now() / 1000) * 1000).toISOString().slice(0, 10);
  const latest = JSON.parse(await get(`${DS}.json?$select=authority_name,max(fiscal_year_end_date) as fy&$group=authority_name&$limit=500`));
  const fyOf = new Map(latest.map((r) => [r.authority_name, r.fy]));

  const byName = new Map(countiesIn('NY').map((c) => [c.name.replace(/ County$/, ''), c]));
  const missingIda = Object.keys(NY_IDA).filter((a) => !fyOf.has(a));
  const out = {}; let partly = 0;
  const f = (r, k) => Number(r[k]) || 0;

  for (const [ida, names] of Object.entries(NY_IDA)) {
    const fy = fyOf.get(ida);
    if (!fy) continue;
    const q = new URLSearchParams({ authority_name: ida, fiscal_year_end_date: fy, $limit: '5000' });
    const rows = JSON.parse(await get(`${DS}.json?${q}`));
    const csvUrl = `${DS}.csv?${new URLSearchParams({ authority_name: ida, fiscal_year_end_date: fy })}`;
    const joint = names.length > 1 && !/New York City/.test(ida);
    for (const nm of names) {
      const c = byName.get(nm);
      if (!c) continue;
      const mine = /New York City/.test(ida) ? rows.filter((r) => nycCounty(r.project_postal_code) === nm) : rows;
      if (!mine.length) continue;
      const n = mine.length;
      const exempt = mine.reduce((s, r) => s + f(r, 'total_exemptions'), 0);
      const pilot = mine.reduce((s, r) => s + f(r, 'total_pilot_made'), 0);
      const created = mine.reduce((s, r) => s + f(r, 'original_estimate_of_jobs_to_be_created'), 0);
      const retained = mine.reduce((s, r) => s + f(r, 'original_estimate_of_jobs_to_be_retained'), 0);
      const before = mine.reduce((s, r) => s + f(r, 'of_ftes_before_ida_status'), 0);
      const now = mine.reduce((s, r) => s + f(r, 'current_of_ftes'), 0);
      const top = mine.slice().sort((a, b) => f(b, 'total_exemptions') - f(a, 'total_exemptions'))[0];
      const fyText = `the year that ended ${longDate(fy)}`;
      const who = /New York City/.test(ida)
        ? 'the New York City Industrial Development Agency'
        : `the ${ida}`;
      let note = `New York's Authorities Budget Office lists ${plural(n, 'project')} that ${who} helped in ${fyText}` +
        (/New York City/.test(ida) ? ` with a project address in ${c.name}` : '') + '. ' +
        `Each one names the company, its tax breaks and its payments in place of taxes (PILOTs), and the jobs it promised and has now. ` +
        `That year the breaks added up to ${money(exempt)}, and companies paid ${money(pilot)} in PILOTs.`;
      if (created || retained || now) note += ` Companies said they would add ${num(created)} jobs and keep ${num(retained)}; they reported ${num(now)} jobs, compared with ${num(before)} before the deals.`;
      if (top && f(top, 'total_exemptions') > 0) note += ` The biggest break went to ${clean(top.applicant_name || top.project_name)} (${money(f(top, 'total_exemptions'))}).`;
      note += ` An IDA is a separate public agency set up for ` + (/New York City/.test(ida) ? 'the city' : joint ? 'Warren and Washington counties together' : 'the county') +
        ` under state law. Its own board, not the ${/New York City/.test(ida) ? 'city government' : joint ? 'county governments' : 'county government'}, signs these deals.`;
      out[c.geoid] = { v: 'partly', source: SRC, url: csvUrl, note };
      partly++;
    }
  }

  const covered = new Set(Object.keys(out));
  const left = countiesIn('NY').filter((c) => !covered.has(c.geoid)).map((c) => c.name);
  return {
    key: SRC,
    source: {
      agency: 'New York State Authorities Budget Office',
      title: "Industrial Development Agencies' Project Data (each IDA's newest reported fiscal year)",
      as_of: updated, source_page: PAGE, data: `${DS}.csv`,
      scope: 'Projects reported by county-wide industrial development agencies (and the New York City IDA, split by project ZIP code). IDAs are separate public authorities, so the county government is not the grantor. Town and city IDAs are left out.'
    },
    out, unmatched: missingIda, missing: left, summary: { partly }
  };
}

// ───────────────────────────────── run ─────────────────────────────────
function save(res) {
  const prev = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, 'utf8')) : { sources: {}, counties: {} };
  for (const [g, e] of Object.entries(prev.counties)) if (e.source === res.key) delete prev.counties[g];
  const rank = { yes: 2, partly: 1 };
  for (const [g, e] of Object.entries(res.out)) {
    const cur = prev.counties[g];
    if (!cur || rank[e.v] > rank[cur.v]) prev.counties[g] = e;
  }
  prev.sources[res.key] = res.source;
  prev.generated = today;
  const sorted = { generated: prev.generated, sources: prev.sources, counties: Object.fromEntries(Object.entries(prev.counties).sort(([a], [b]) => a.localeCompare(b))) };
  fs.writeFileSync(OUT, JSON.stringify(sorted, null, 1) + '\n');
  console.log(`${res.key}:`, JSON.stringify(res.summary));
  if (res.unmatched && res.unmatched.length) console.log('Not matched:', res.unmatched.join('; '));
  if (res.missing && res.missing.length) console.log(`Not filled (${res.missing.length}):`, res.missing.join('; '));
}

async function main() {
  const which = (args.shift() || '').toLowerCase();
  const run = { tx: [texas], ny: [newYork], all: [texas, newYork] }[which];
  if (!run) { console.error('Usage: node pipeline/state-incentives.js tx | ny | all [--cache dir]'); process.exit(1); }
  for (const fn of run) save(await fn());
  console.log('→', path.relative(ROOT, OUT));
}

main().catch((e) => { console.error(e.message); process.exit(1); });

// Source notes (checked 2026-12-11):
// - Indiana Gateway (gateway.ifionline.org): no public tax abatement (SB-1/CF-1)
//   report or download; abatement forms are not among its published reports.
// - Ohio Department of Development: Enterprise Zone and CRA agreements are
//   filed with the state, but only program-wide annual reports were found, no
//   per-agreement registry. Not used.
// - Louisiana ITEP (LED FastLane public search): a JavaScript app with no plain
//   download; the state Board of Commerce and Industry is the grantor, with
//   parish sign-off. Not used yet.
