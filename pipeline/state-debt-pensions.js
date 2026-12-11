// Build data/national/debt-pensions.json: what each county owes (debt) and
// how well its worker retirement plans are funded (pensions), from state-run
// sources that cover every county in a state at once.
//
// Usage:
//   node pipeline/state-debt-pensions.js tx            Texas Bond Review Board (fetched live)
//   node pipeline/state-debt-pensions.js ca            CalPERS public agency funded status (fetched live)
//   node pipeline/state-debt-pensions.js il <files…>   Illinois Comptroller local government
//                                                      databases (dataYYYY.accdb, newest first
//                                                      wins per county; Windows only, reads
//                                                      them with the Access engine)
//   options: --cache <dir>  keep downloaded pages here (default: OS temp folder)
//
// Output: { generated, sources: { key: { agency, title, as_of, source_page, scope } },
//           counties: { geoid: { debt?: { v, note, url, source }, pensions?: { … } } } }
//   v = 'yes' when the source meets the meter bar for that county
//       (debt: each issue plus yearly payments; pensions: the county's own plan funding),
//       otherwise 'partly' with the note saying what is missing.
// Re-running a source replaces only that source's entries.
//
// Sources checked and not used (see the source notes at the bottom of this file).
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'data', 'national', 'debt-pensions.json');
const COUNTIES = require(path.join(ROOT, 'data', 'national', 'counties.json')).counties;

const args = process.argv.slice(2);
const opt = (k) => { const i = args.indexOf(k); if (i < 0) return null; const v = args[i + 1]; args.splice(i, 2); return v; };
const CACHE = opt('--cache') || path.join(os.tmpdir(), 'debt-pensions-cache');
fs.mkdirSync(CACHE, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const money = (n) => '$' + Math.round(n).toLocaleString('en-US');
const pct = (n) => (Math.round(n * 10) / 10).toFixed(1).replace(/\.0$/, '') + '%';
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const longDate = (iso) => { const [y, m, d] = iso.slice(0, 10).split('-').map(Number); return `${MONTHS[m - 1]} ${d}, ${y}`; };

// Cached GET. Stops on any block (403/429/challenge page): never retried another way.
async function get(url, { json = false } = {}) {
  const f = path.join(CACHE, url.replace(/^https?:\/\//, '').replace(/[^a-z0-9._-]+/gi, '_').slice(0, 200));
  if (fs.existsSync(f)) { const s = fs.readFileSync(f, 'utf8'); return json ? JSON.parse(s) : s; }
  const r = await fetch(url);
  if (r.status === 403 || r.status === 429) throw new Error(`blocked (${r.status}) at ${url}`);
  if (!r.ok) throw new Error(`HTTP ${r.status} at ${url}`);
  const s = await r.text();
  if (/_Incapsula_Resource|cf-chl|captcha/i.test(s.slice(0, 2000))) throw new Error(`bot check at ${url}`);
  fs.writeFileSync(f, s);
  await sleep(250);
  return json ? JSON.parse(s) : s;
}

// Cached binary GET (spreadsheets).
async function getBuf(url) {
  const f = path.join(CACHE, url.replace(/^https?:\/\//, '').replace(/[^a-z0-9._-]+/gi, '_').slice(0, 200) + '.bin');
  if (fs.existsSync(f)) return fs.readFileSync(f);
  const r = await fetch(url);
  if (r.status === 403 || r.status === 429) throw new Error(`blocked (${r.status}) at ${url}`);
  if (!r.ok) throw new Error(`HTTP ${r.status} at ${url}`);
  const b = Buffer.from(await r.arrayBuffer());
  fs.writeFileSync(f, b);
  await sleep(250);
  return b;
}

// Minimal .xlsx reader (stdlib only): first worksheet → array of rows (arrays of values).
function readXlsx(buf) {
  const zlib = require('zlib');
  let e = buf.length - 22;
  while (e >= 0 && buf.readUInt32LE(e) !== 0x06054b50) e--;
  if (e < 0) throw new Error('not a zip file');
  const n = buf.readUInt16LE(e + 10); let p = buf.readUInt32LE(e + 16);
  const files = {};
  for (let i = 0; i < n; i++) {
    const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20);
    const nl = buf.readUInt16LE(p + 28), xl = buf.readUInt16LE(p + 30), cl = buf.readUInt16LE(p + 32), off = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nl);
    files[name] = { method, csize, off };
    p += 46 + nl + xl + cl;
  }
  const read = (name) => {
    const z = files[name]; if (!z) return null;
    const start = z.off + 30 + buf.readUInt16LE(z.off + 26) + buf.readUInt16LE(z.off + 28);
    const data = buf.subarray(start, start + z.csize);
    return (z.method === 8 ? zlib.inflateRawSync(data) : data).toString('utf8');
  };
  const unx = (t) => t.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
  const ss = [];
  const sst = read('xl/sharedStrings.xml');
  if (sst) for (const m of sst.matchAll(/<si>([\s\S]*?)<\/si>/g)) ss.push(unx([...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((x) => x[1]).join('')));
  const sheetName = Object.keys(files).filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/.test(k)).sort()[0];
  const xml = read(sheetName);
  const col = (ref) => { let c = 0; for (const ch of ref.replace(/\d+/g, '')) c = c * 26 + ch.charCodeAt(0) - 64; return c - 1; };
  const rows = [];
  for (const rm of xml.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)) {
    const row = [];
    for (const cm of rm[1].matchAll(/<c r="([A-Z]+\d+)"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const t = (cm[2].match(/t="(\w+)"/) || [])[1]; const inner = cm[3] || '';
      const v = (inner.match(/<v>([\s\S]*?)<\/v>/) || [])[1];
      let val = null;
      if (t === 's') val = ss[Number(v)];
      else if (t === 'inlineStr') val = unx([...inner.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((x) => x[1]).join(''));
      else if (t === 'str') val = v == null ? null : unx(v);
      else if (v != null) val = Number(v);
      row[col(cm[1])] = val;
    }
    rows.push(row);
  }
  return rows;
}

function countyIndex(st) {
  const m = new Map();
  for (const c of COUNTIES) if (c.st === st) m.set(c.name.toLowerCase(), c);
  return m;
}

// ───────────────────────── Texas Bond Review Board ─────────────────────────
// Issue-by-issue data: "Debt Outstanding By Issuance Local By Year" (data.texas.gov 3qmf-seku).
// County pages on the BRB Data Center give the total (including $0 for counties
// with no debt) and the year-by-year schedule of principal and interest still owed.
async function texas() {
  const SRC = 'tx_brb';
  const DC = 'https://data.brb.texas.gov';
  const SODA = 'https://data.texas.gov/resource/3qmf-seku.json';
  const years = await get(`${SODA}?$select=fiscalyear&$where=governmenttype='COUNTY'&$group=fiscalyear&$order=fiscalyear DESC&$limit=1`, { json: true });
  const fy = Number(years[0].fiscalyear);
  const asOf = `${fy}-08-31`;
  const rows = await get(`${SODA}?$where=governmenttype='COUNTY' AND fiscalyear='${fy}'&$limit=50000`, { json: true });
  const issues = new Map(); // governmentid → rows
  for (const r of rows) { if (!issues.has(r.governmentid)) issues.set(r.governmentid, []); issues.get(r.governmentid).push(r); }

  const search = (await get(`${DC}/main_search.json`, { json: true })).data.filter((r) => r.government_type === 'COUNTY');
  const byName = new Map(search.map((r) => [r.issuer_name.toLowerCase(), r]));
  const idx = countyIndex('TX');
  const out = {}; const unmatched = []; const warnings = [];
  let yes = 0, zero = 0;
  for (const c of idx.values()) {
    const s = byName.get(c.name.toLowerCase());
    if (!s) { unmatched.push(c.name); continue; }
    const id = s.url.match(/\/(\d+)\.html$/)[1];
    const url = DC + s.url;
    const html = await get(url);
    const text = html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;|\s+/g, ' ');
    const m = text.match(/Debt Outstanding - Fiscal Year (\d{4}) - Tax Supported: \$([\d,]+) Revenue Supported: \$([\d,]+) Total Outstanding: \$([\d,]+)/);
    if (!m) { warnings.push(`${c.name}: no debt total on county page`); continue; }
    const pageFy = Number(m[1]);
    const [tax, rev, total] = [m[2], m[3], m[4]].map((x) => Number(x.replace(/,/g, '')));
    if (pageFy !== fy) warnings.push(`${c.name}: county page is fiscal ${pageFy}, data set is ${fy}`);
    const list = issues.get(id) || [];
    const sum = list.reduce((a, r) => a + Number(r.totalprincipaloutstanding || 0), 0);
    if (Math.abs(sum - total) > 1) warnings.push(`${c.name}: page total ${money(total)} vs issues ${money(sum)}`);
    const pageAsOf = longDate(`${pageFy}-08-31`);
    if (total === 0 && list.length === 0) {
      zero++;
      out[c.geoid] = { debt: { v: 'yes', source: SRC, url,
        note: `The Texas Bond Review Board lists no outstanding bond debt for ${c.name} as of ${pageAsOf}. (The board tracks bonds and other long-term debt that needs the Attorney General's approval.)` } };
      continue;
    }
    // Year-by-year schedule: principal + interest still owed at the end of each fiscal year.
    const csv = await get(`${DC}/charts/local/county/${id}/cab_cib_debtoutstanding_longitudinal.csv`);
    const sched = {};
    for (const line of csv.trim().split(/\r?\n/).slice(1)) {
      const [y, ...v] = line.split(',');
      sched[Number(y)] = v.map(Number).reduce((a, b) => a + (b || 0), 0);
    }
    const owedNow = sched[pageFy];
    const nextPay = owedNow != null && sched[pageFy + 1] != null ? owedNow - sched[pageFy + 1] : null;
    const lastPay = list.reduce((a, r) => Math.max(a, Number((r.maturitydate || '').slice(0, 4)) || 0), 0);
    const n = list.length;
    const parts = [`The Texas Bond Review Board lists ${money(total)} in ${c.name} debt as of ${pageAsOf}, across ${n} debt issue${n === 1 ? '' : 's'}, with yearly payments.`];
    if (tax && rev) parts.push(`${money(tax)} is backed by county taxes and ${money(rev)} by other money the county takes in.`);
    else if (rev) parts.push('All of it is backed by money the county takes in other than taxes.');
    else parts.push('All of it is backed by county taxes.');
    if (owedNow) {
      let s = `With interest, ${money(owedNow)} is still owed`;
      if (nextPay != null && nextPay > 0) s += `; about ${money(nextPay)} is due in the year ending ${longDate(`${pageFy + 1}-08-31`)}`;
      if (lastPay) s += `, and the last payment is due in ${lastPay}`;
      parts.push(s + '.');
    }
    parts.push('It is owed to the investors or lenders who bought the bonds and notes.');
    parts.push('It counts bonds and other long-term debt that needs the Attorney General’s approval, not short-term notes.');
    const full = n > 0 && owedNow > 0;
    if (!full) warnings.push(`${c.name}: missing issue list or schedule`);
    out[c.geoid] = { debt: { v: full ? 'yes' : 'partly', source: SRC, url,
      note: full ? parts.join(' ') : parts.join(' ') + ' The board’s data for this county does not include the full payment schedule.' } };
    if (full) yes++;
  }
  return {
    key: SRC,
    source: {
      agency: 'Texas Bond Review Board',
      title: `Local government debt outstanding, by issue, fiscal ${fy} (BRB Data Center and data.texas.gov "Debt Outstanding By Issuance Local By Year")`,
      as_of: asOf,
      source_page: 'https://data.brb.texas.gov/local/county/',
      data: 'https://data.texas.gov/d/3qmf-seku',
      scope: 'Bonds and other debt of a year or more that needs the Attorney General’s approval. Leaves out short-term notes and conduit debt issued for others.'
    },
    kind: 'debt', out, unmatched, warnings, summary: { yes, zero, counties: Object.keys(out).length }
  };
}

// ───────────────────── Illinois Comptroller (county AFRs) ─────────────────────
// Every Illinois county files an Annual Financial Report with the Comptroller.
// The bulk database carries its pension lines (IMRF, sheriff's SLEP plan, and
// other plans: total promised, assets, unfunded, percent funded) and its debt
// by type (beginning balance, issued, retired), but not each bond issue or the
// payments ahead.
function readAccdb(file) {
  if (process.platform !== 'win32') throw new Error('Reading .accdb needs Windows (Access database engine). Export to JSON on Windows first.');
  const ps = `
$c=New-Object System.Data.OleDb.OleDbConnection("Provider=Microsoft.ACE.OLEDB.16.0;Data Source=${file.replace(/'/g, "''")};Mode=Read")
$c.Open()
$out=@{}
foreach($q in @(@('units',"SELECT * FROM UnitData WHERE C1='CO'"),@('stats',"SELECT s.* FROM UnitStats s INNER JOIN UnitData u ON s.Code=u.Code WHERE u.C1='CO'"),@('debt',"SELECT i.* FROM Indebtedness i INNER JOIN UnitData u ON i.Code=u.Code WHERE u.C1='CO'"),@('pen',"SELECT p.* FROM Pensions p INNER JOIN UnitData u ON p.Code=u.Code WHERE u.C1='CO'"))){
  $cmd=$c.CreateCommand(); $cmd.CommandText=$q[1]
  $a=New-Object System.Data.OleDb.OleDbDataAdapter($cmd); $dt=New-Object System.Data.DataTable; [void]$a.Fill($dt)
  $rows=@(); foreach($r in $dt.Rows){ $o=@{}; foreach($col in $dt.Columns){ $v=$r[$col]; if($v -is [System.DBNull]){$v=$null}; $o[$col.ColumnName]=[string]$v }; $rows+=$o }
  $out[$q[0]]=$rows
}
$c.Close()
$out | ConvertTo-Json -Depth 4 -Compress`;
  const s = execFileSync('powershell', ['-NoProfile', '-Command', ps], { maxBuffer: 1 << 28, encoding: 'utf8' });
  return JSON.parse(s);
}

function illinois(files) {
  const SRC = 'il_comptroller';
  const PAGE = 'https://illinoiscomptroller.gov/constituent-services/local-government/local-government-warehouse';
  const DATA = 'https://illinoiscomptroller.gov/constituent-services/local-government/local-government-division/financial-databases/';
  const idx = countyIndex('IL');
  const found = new Map(); // code → { fy, unit, stats, debt, pen }
  for (const f of files) {
    const db = readAccdb(path.resolve(f));
    const by = (k) => new Map((db[k] || []).map((r) => [r.Code, r]));
    const stats = by('stats'), debt = by('debt'), pen = by('pen');
    for (const u of db.units || []) {
      if (found.has(u.Code)) continue; // newest file first wins
      const st = stats.get(u.Code), d = debt.get(u.Code), p = pen.get(u.Code);
      if (!st && !d && !p) continue;
      found.set(u.Code, { fy: Number((st || d || p).FY), unit: u, stats: st, debt: d, pen: p });
    }
  }
  const num = (v) => (v == null || v === '' ? 0 : Number(v));
  const out = {}; const unmatched = []; const warnings = [];
  const counts = { debt_yes: 0, debt_partly: 0, pen_yes: 0, pen_partly: 0 };
  const seen = new Set();
  let maxFy = 0;
  for (const rec of found.values()) {
    const nm = `${rec.unit.County} County`;
    let c = idx.get(nm.toLowerCase());
    if (!c) c = [...idx.values()].find((x) => x.name.toLowerCase().replace(/[^a-z]/g, '') === nm.toLowerCase().replace(/[^a-z]/g, ''));
    if (!c) { unmatched.push(nm); continue; }
    seen.add(c.geoid);
    maxFy = Math.max(maxFy, rec.fy);
    const entry = {};
    // Debt by type.
    const said = rec.stats && rec.stats.Debt;
    if (!rec.debt && rec.stats) {
      if (said === 'N') {
        entry.debt = { v: 'yes', source: SRC, url: PAGE,
          note: `${c.name} told the Illinois Comptroller it had no debt in fiscal ${rec.fy}, in its yearly financial report.` };
        counts.debt_yes++;
      } else {
        entry.debt = { v: 'partly', source: SRC, url: PAGE,
          note: `${c.name} told the Illinois Comptroller it had debt in fiscal ${rec.fy}, but its yearly financial report gives no debt amounts, bond issues or yearly payments.` };
        counts.debt_partly++;
      }
    }
    if (rec.debt) {
      const d = rec.debt;
      const sumRows = (code) => ['a', 'b', 'c', 'd', 'e'].reduce((a, l) => a + num(d[`${l}${code}`]), 0);
      const types = [
        ['general obligation bonds', sumRows(400), sumRows(406), sumRows(412)],
        ['revenue bonds', sumRows(401), sumRows(407), sumRows(413)],
        ['alternate revenue bonds', num(d.t402), num(d.t408), num(d.t414)],
        ['leases, notes and other contracts', num(d.t403), num(d.t409), num(d.t415)],
        ['other debt', num(d.t404), num(d.t410), num(d.t416)]
      ].map(([label, b, i, r]) => ({ label, end: b + i - r, retired: r }));
      const end = types.reduce((a, t) => a + t.end, 0);
      const retired = types.reduce((a, t) => a + t.retired, 0);
      if (end <= 0 && retired <= 0) {
        if (said === 'N') {
          entry.debt = { v: 'yes', source: SRC, url: PAGE,
            note: `${c.name} told the Illinois Comptroller it had no debt in fiscal ${rec.fy}, in its yearly financial report.` };
          counts.debt_yes++;
        } else {
          entry.debt = { v: 'partly', source: SRC, url: PAGE,
            note: `${c.name}'s fiscal ${rec.fy} financial report to the Illinois Comptroller lists no debt amounts. It does not list each bond issue or the yearly payments.` };
          counts.debt_partly++;
        }
      } else {
        const list = types.filter((t) => t.end > 0).map((t) => `${money(t.end)} in ${t.label}`);
        const join = list.length > 1 ? list.slice(0, -1).join(', ') + ' and ' + list[list.length - 1] : list[0];
        entry.debt = { v: 'partly', source: SRC, url: PAGE,
          note: `${c.name} reported ${money(end)} in debt to the Illinois Comptroller at the end of fiscal ${rec.fy}` + (list.length ? `: ${join}.` : '.') +
            ` It paid off ${money(retired)} that year. The report gives totals by type, not each bond issue or the yearly payments ahead.` };
        counts.debt_partly++;
      }
    }
    // Pensions: the county's own plans.
    if (rec.pen) {
      const p = rec.pen;
      const plans = []; const odd = [];
      const names = { IMRF: 'Illinois Municipal Retirement Fund (IMRF) plan for county workers', SLEP: 'IMRF plan for sheriff’s deputies (SLEP)', Police: 'police pension plan', Fire: 'fire pension plan', Other: 'pension plan outside IMRF' };
      for (const k of ['IMRF', 'SLEP', 'Police', 'Fire', 'Other']) {
        let best = null;
        for (const n of [3, 2, 1]) {
          const date = p[`${k}_t500_${n}`]; const tpl = num(p[`${k}_t501_${n}`]); const fnp = num(p[`${k}_t502_${n}`]);
          if (!date || !(tpl > 0) || !(fnp > 0)) continue;
          const nplRep = p[`${k}_t503_${n}`];
          if (nplRep != null && nplRep !== '' && Math.abs(num(nplRep) - (tpl - fnp)) > Math.max(1000, tpl * 0.01)) { warnings.push(`${c.name} ${k} col ${n}: numbers do not add up`); continue; }
          const ratio = (fnp / tpl) * 100;
          if (ratio < 5 || ratio > 200) { warnings.push(`${c.name} ${k} col ${n}: funded ${pct(ratio)} looks wrong`); if (n === 3 || !odd.some((o) => o.k === k)) odd.push({ k, date: date.slice(0, 10), tpl, fnp, ratio }); continue; }
          if (!best || date > best.date) best = { k, date: date.slice(0, 10), tpl, fnp, ratio };
        }
        if (best) { plans.push(best); const i = odd.findIndex((o) => o.k === k); if (i >= 0) odd.splice(i, 1); }
      }
      const oddText = odd.map((o) => `The report also lists its ${names[o.k]} at ${money(o.fnp)} saved toward ${money(o.tpl)} in promised benefits as of ${longDate(o.date)} (${pct(o.ratio)} funded). That is much higher than other Illinois counties report, so it is not counted here as the plan's funding level.`).join(' ');
      if (plans.length) {
        const s = plans.map((b) => {
          const gap = b.tpl - b.fnp;
          const tail = gap >= 0 ? `leaving ${money(gap)} not yet covered` : `which is ${money(-gap)} more than needed`;
          return `Its ${names[b.k]} was ${pct(b.ratio)} funded as of ${longDate(b.date)}: ${money(b.fnp)} saved toward ${money(b.tpl)} in promised benefits, ${tail}.`;
        });
        entry.pensions = { v: odd.length ? 'partly' : 'yes', source: SRC, url: PAGE,
          note: `${c.name} reported its pension funding to the Illinois Comptroller in its fiscal ${rec.fy} financial report. ` + s.join(' ') + (oddText ? ' ' + oddText : '') };
        counts[odd.length ? 'pen_partly' : 'pen_yes']++;
      } else {
        entry.pensions = { v: 'partly', source: SRC, url: PAGE,
          note: oddText ? `${c.name} reported pension numbers to the Illinois Comptroller in its fiscal ${rec.fy} financial report. ${oddText}` : `${c.name}'s fiscal ${rec.fy} financial report to the Illinois Comptroller does not include usable pension funding numbers (promised benefits, money saved, percent funded).` };
        counts.pen_partly++;
      }
    }
    if (Object.keys(entry).length) out[c.geoid] = entry;
  }
  const missing = [...idx.values()].filter((c) => !seen.has(c.geoid)).map((c) => c.name);
  return {
    key: SRC,
    source: {
      agency: 'Illinois Office of the Comptroller',
      title: `Local government Annual Financial Reports (county pension and debt pages), fiscal ${maxFy} and earlier`,
      as_of: `fiscal ${maxFy}`,
      source_page: PAGE,
      data: DATA,
      scope: 'Numbers each county reports about itself to the Comptroller each year. Pension lines follow GASB 68 (total pension liability, plan assets, percent funded). Debt is given as totals by type.'
    },
    kind: 'both', out, unmatched, warnings, missing, summary: counts
  };
}

// ───────────────────────────── California: CalPERS ─────────────────────────────
// CalPERS publishes the funded status of every public agency plan it runs, one
// row per rate plan, in two spreadsheets (non-pooled and pooled plans). Counties
// in CalPERS show up as "County of X". Counties that run their own system under
// the County Employees Retirement Law of 1937 (and San Francisco, which runs
// SFERS) are only partly covered when they also have a CalPERS plan.
async function california() {
  const SRC = 'ca_calpers';
  const PAGE = 'https://www.calpers.ca.gov/employers/actuarial-resources/public-agency-actuarial-valuation-reports';
  const FILES = ['https://www.calpers.ca.gov/documents/public-agency-non-pooled-plans/download?inline', 'https://www.calpers.ca.gov/documents/public-agency-pooled-plans/download?inline'];
  const OWN = { 'Alameda County': 'ACERA', 'Contra Costa County': 'CCCERA', 'Fresno County': 'Fresno CERA', 'Imperial County': 'ICERS', 'Kern County': 'KCERA', 'Los Angeles County': 'LACERA', 'Marin County': 'MCERA', 'Mendocino County': 'MCERA', 'Merced County': 'MCERA', 'Orange County': 'OCERS', 'Sacramento County': 'SCERS', 'San Bernardino County': 'SBCERA', 'San Diego County': 'SDCERA', 'San Joaquin County': 'SJCERA', 'San Mateo County': 'SamCERA', 'Santa Barbara County': 'SBCERS', 'Sonoma County': 'SCERA', 'Stanislaus County': 'StanCERA', 'Tulare County': 'TCERA', 'Ventura County': 'VCERA', 'San Francisco County': 'SFERS' };
  const idx = countyIndex('CA');
  const plans = new Map(); const unmatched = new Set(); let asOf = null;
  for (const u of FILES) {
    const rows = readXlsx(await getBuf(u));
    const h = rows.findIndex((r) => r && r[0] === 'Employer Name');
    const head = rows[h];
    const iAL = head.findIndex((x) => /^Accrued Liability as of/i.test(x || ''));
    const m = (head[iAL] || '').match(/as of (\w+ \d+, \d{4})/); if (m) asOf = m[1];
    for (const r of rows.slice(h + 1)) {
      const nm = (r[0] || '').trim();
      let cn = null;
      if (/^County of /i.test(nm)) cn = nm.replace(/^County of /i, '') + ' County';
      else if (/^City and County of San Francisco$/i.test(nm)) cn = 'San Francisco County';
      if (!cn) continue;
      const c = idx.get(cn.toLowerCase());
      if (!c) { unmatched.add(nm); continue; }
      const al = Number(r[iAL]), mva = Number(r[iAL + 1]);
      if (!(al > 0) || !(mva >= 0)) continue; // N/A rows (plan not valued this year)
      if (!plans.has(c.geoid)) plans.set(c.geoid, { c, list: [] });
      plans.get(c.geoid).list.push({ name: String(r[1] || '').trim(), al, mva, payroll: Number(r[iAL - 1]) || 0 });
    }
  }
  const label = (n) => ({ Miscellaneous: 'general workers', Safety: 'public safety workers', 'Safety Sheriff': 'sheriff’s staff', 'Safety Fire': 'firefighters', 'Safety County Peace Officer': 'county peace officers', 'Safety Local Prosecutor': 'prosecutors', 'Safety Police': 'police' }[n] || n.toLowerCase());
  const asOfIso = asOf ? new Date(asOf + ' UTC').toISOString().slice(0, 10) : null;
  const out = {}; let yes = 0, partly = 0;
  for (const { c, list } of plans.values()) {
    const al = list.reduce((a, p) => a + p.al, 0), mva = list.reduce((a, p) => a + p.mva, 0);
    const per = list.map((p) => `${pct((p.mva / p.al) * 100)} for ${label(p.name)}`);
    const perText = per.length > 1 ? per.slice(0, -1).join(', ') + ' and ' + per[per.length - 1] : per[0];
    const gap = al - mva;
    let note = `CalPERS, the state retirement system, reports that ${c.name}'s pension plans were ${pct((mva / al) * 100)} funded as of ${asOf}: ${money(mva)} saved toward ${money(al)} in promised benefits, ` +
      (gap >= 0 ? `leaving ${money(gap)} not yet covered.` : `which is ${money(-gap)} more than needed.`) +
      (list.length > 1 ? ` By plan: ${perText}.` : ` The plan covers ${label(list[0].name)}.`);
    const own = OWN[c.name];
    if (own) continue; // county runs its own system; CalPERS covers only part of it
    yes++;
    out[c.geoid] = { pensions: { v: own ? 'partly' : 'yes', source: SRC, url: PAGE, note } };
  }
  const covered = new Set(plans.keys());
  const missing = [...idx.values()].filter((c) => !covered.has(c.geoid)).map((c) => c.name + (OWN[c.name] ? ` (own system: ${OWN[c.name]})` : ''));
  return {
    key: SRC,
    source: {
      agency: 'California Public Employees’ Retirement System (CalPERS)',
      title: `Public Agency Non-Pooled and Pooled Plans Funded Status, as of ${asOf}`,
      as_of: asOfIso, source_page: PAGE, data: FILES.join(' '),
      scope: 'Funded status of each CalPERS rate plan, on a market value of assets basis. Counties that run their own retirement system are not in it.'
    },
    kind: 'pensions', out, unmatched: [...unmatched], warnings: [], missing, summary: { yes, partly }
  };
}

// ───────────────────────────────── run ─────────────────────────────────
async function main() {
  const which = (args.shift() || '').toLowerCase();
  let res;
  if (which === 'tx') res = await texas();
  else if (which === 'ca') res = await california();
  else if (which === 'il') { if (!args.length) throw new Error('il needs one or more dataYYYY.accdb files, newest first'); res = illinois(args); }
  else { console.error('Usage: node pipeline/state-debt-pensions.js tx | ca | il <dataYYYY.accdb…> [--cache dir]'); process.exit(1); }

  const prev = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, 'utf8')) : { sources: {}, counties: {} };
  // Drop this source's old entries.
  for (const [g, e] of Object.entries(prev.counties)) {
    for (const k of ['debt', 'pensions']) if (e[k] && e[k].source === res.key) delete e[k];
    if (!Object.keys(e).length) delete prev.counties[g];
  }
  const rank = { yes: 2, partly: 1 };
  for (const [g, e] of Object.entries(res.out)) {
    const cur = prev.counties[g] || (prev.counties[g] = {});
    for (const k of ['debt', 'pensions']) {
      if (!e[k]) continue;
      if (!cur[k] || rank[e[k].v] > rank[cur[k].v]) cur[k] = e[k]; // keep the stronger source when two cover a county
    }
  }
  prev.sources[res.key] = res.source;
  prev.generated = new Date().toISOString().slice(0, 10);
  const sorted = { generated: prev.generated, sources: prev.sources, counties: Object.fromEntries(Object.entries(prev.counties).sort(([a], [b]) => a.localeCompare(b))) };
  fs.writeFileSync(OUT, JSON.stringify(sorted, null, 1) + '\n');
  console.log(`${res.key}:`, JSON.stringify(res.summary));
  if (res.unmatched.length) console.log('Not matched to counties.json:', res.unmatched.join('; '));
  if (res.missing && res.missing.length) console.log(`In counties.json but not in the source (${res.missing.length}):`, res.missing.join('; '));
  if (res.warnings.length) console.log(`Warnings (${res.warnings.length}):\n  ` + res.warnings.join('\n  '));
  console.log('→', path.relative(ROOT, OUT));
}

main().catch((e) => { console.error(e.message); process.exit(1); });

// Source notes (checked 2026-12-11):
// - Texas County & District Retirement System (tcdrs.org): site sits behind an
//   Incapsula bot check; not used.
// - Illinois Municipal Retirement Fund (imrf.org): publishes only an employer
//   list, no per-employer funding; the county figures come from the
//   Comptroller's AFR database instead.
// - Missouri LAGERS (molagers.org): per-employer valuations are only in the
//   employer login (ECLIPSE); the public consolidated report has no
//   per-employer figures. Not used.
// - North Carolina LGC (nctreasurer.gov): no downloadable per-unit debt data
//   on its debt reports page. California CDIAC DebtWatch: a JavaScript app
//   with no plain download found yet. Not used.
