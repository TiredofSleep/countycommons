// Build data/national/debt-pensions.json: what each county owes (debt) and
// how well its worker retirement plans are funded (pensions), from state-run
// sources that cover every county in a state at once.
//
// Usage:
//   node pipeline/state-debt-pensions.js tx            Texas Bond Review Board (fetched live)
//   node pipeline/state-debt-pensions.js ca            CalPERS public agency funded status (fetched live)
//   Debt only, each fetched live from the state agency whose county finance data
//   County Commons already uses (data/national/state-finance.json):
//     wa       Washington State Auditor, Schedule 09 (each bond, loan, lease)     → yes
//     ca-debt  California State Controller, Counties FTR debt and lease schedules → yes
//     nc       NC Local Government Commission, LGC-129 annual debt notices (PDF;
//              needs Python with pymupdf)                                        → yes
//     ga       Georgia DCA, RLGF Part XI, each county's filed workbook (needs
//              Python with xlrd)                                                  → yes, or partly when debts are lumped
//     ny       NY State Comptroller debt data, by type                            → partly
//     tn       Tennessee Comptroller TAG debt export, by type                     → partly
//     mn       Minnesota State Auditor County Finances raw data, Debt sheet       → partly
//     wi       Wisconsin DOR County and Municipal Revenues and Expenditures       → partly
//     mi       Michigan Treasury F-65, Table 7 (data.michigan.gov ArcGIS Hub)     → partly
//     va       Virginia APA Comparative Report, Exhibits E and G                  → partly
//   node pipeline/state-debt-pensions.js il <files…>   Illinois Comptroller local government
//                                                      databases (dataYYYY.accdb, newest first
//                                                      wins per county; Windows only, reads
//                                                      them with the Access engine)
//   node pipeline/state-debt-pensions.js ar <pdf>     Arkansas (APERS) audited employer schedules, saved copy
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

// Minimal zip reader (stdlib only): { name: () => Buffer } for each file in the archive.
function unzip(buf) {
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
    files[name] = () => {
      const start = off + 30 + buf.readUInt16LE(off + 26) + buf.readUInt16LE(off + 28);
      const data = buf.subarray(start, start + csize);
      return method === 8 ? zlib.inflateRawSync(data) : data;
    };
    p += 46 + nl + xl + cl;
  }
  return files;
}

// Minimal .xlsx reader (stdlib only): a worksheet → array of rows (arrays of values).
// sheet: omitted = first worksheet; a string = the sheet with that name; a number = that sheet's position.
function readXlsx(buf, sheet) {
  const files = unzip(buf);
  const read = (name) => (files[name] ? files[name]().toString('utf8') : null);
  const unx = (t) => t.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
  const ss = [];
  const sst = read('xl/sharedStrings.xml');
  if (sst) for (const m of sst.matchAll(/<si>([\s\S]*?)<\/si>/g)) ss.push(unx([...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((x) => x[1]).join('')));
  let sheetName = Object.keys(files).filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/.test(k)).sort()[0];
  if (sheet !== undefined) {
    const list = [...read('xl/workbook.xml').matchAll(/<sheet [^>]*?name="([^"]*)"[^>]*?r:id="([^"]*)"/g)].map((m) => ({ name: unx(m[1]), rid: m[2] }));
    const s = typeof sheet === 'number' ? list[sheet] : list.find((x) => x.name === sheet);
    if (!s) throw new Error(`no sheet "${sheet}" (sheets: ${list.map((x) => x.name).join(', ')})`);
    const rel = read('xl/_rels/workbook.xml.rels').match(new RegExp(`<Relationship [^>]*Id="${s.rid}"[^>]*>`))[0];
    sheetName = 'xl/' + rel.match(/Target="([^"]*)"/)[1].replace(/^\/?xl\//, '');
  }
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

// Loose county name match: "St Clair" = "St. Clair County", "DEKALB" = "DeKalb County".
const normName = (s) => String(s).toLowerCase().replace(/\bsaint\b/g, 'st').replace(/\bcounty\b/g, '').replace(/[^a-z]/g, '');
function countyFinder(st) {
  const m = new Map();
  for (const c of COUNTIES) if (c.st === st) m.set(normName(c.name), c);
  return (name) => m.get(normName(name)) || null;
}

const andList = (a) => (a.length > 1 ? a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1] : a[0] || '');
const num0 = (v) => (v == null || v === '' || v === 'NULL' || Number.isNaN(Number(v)) ? 0 : Number(v));
const plural = (n, one, many) => `${n} ${n === 1 ? one : many || one + 's'}`;

// Simple CSV line parser (quoted fields, doubled quotes).
function csvRow(l) {
  const o = []; let c = '', q = false;
  for (let i = 0; i < l.length; i++) {
    const ch = l[i];
    if (q) { if (ch === '"') { if (l[i + 1] === '"') { c += '"'; i++; } else q = false; } else c += ch; }
    else if (ch === '"') q = true; else if (ch === ',') { o.push(c); c = ''; } else c += ch;
  }
  o.push(c);
  return o;
}

// Run a Python helper (isolated mode) on a downloaded file; returns parsed JSON from stdout.
function python(script, ...argv) {
  const s = execFileSync('python', ['-I', '-c', script, ...argv], { maxBuffer: 1 << 28, encoding: 'utf8' });
  return JSON.parse(s);
}

// Cached binary download to a file path (for files a Python helper reads).
async function getFile(url, ext) {
  const b = await getBuf(url);
  const f = path.join(CACHE, url.replace(/^https?:\/\//, '').replace(/[^a-z0-9._-]+/gi, '_').slice(0, 150) + ext);
  if (!fs.existsSync(f)) fs.writeFileSync(f, b);
  return f;
}

// "The biggest" when some are left out, else "It is" / "They are".
const lead = (n, max = 4) => (n > max ? 'The biggest' : n === 1 ? 'It is' : 'They are');

// "A ($1), B ($2) and 3 more."
function biggest(items, label, max = 4) {
  const top = [...items].sort((a, b) => b.amt - a.amt).slice(0, max);
  const rest = items.length - top.length;
  const parts = top.map(label);
  if (rest > 0) parts.push(`${rest} more`);
  return andList(parts);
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

// ─────────────────── Washington State Auditor (FIT, Schedule 09) ───────────────────
// Every county's annual report includes Schedule 09, its schedule of liabilities:
// one line per bond, loan or lease, with the balance at the start and end of the
// year, what was added, what was paid down, and (often) the final maturity date.
// Pensions, OPEB, compensated absences and claims are on it too; they are left out.
async function washington() {
  const SRC = 'wa_sao';
  const API = 'https://portal.sao.wa.gov/FIT/api';
  const snaps = (await get(`${API}/Snapshots?$select=id,code,type,barsYearUsed&$orderby=id desc&$top=10`, { json: true })).value;
  const snap = snaps.find((s) => s.type === 'Milestone') || snaps[0];
  const yr = snap.barsYearUsed;
  const govs = (await get(`${API}/Snapshots(${snap.id})/localGovernments?$filter=govTypeCode eq '06'&$select=mcag,commonName,fiscalYearEnd`, { json: true })).value;
  const rows = (await get(`${API}/Snapshots(${snap.id})/schedule9s?$filter=govTypeCode eq '06' and year ge ${yr - 2}`, { json: true })).value;
  const LEASE = new Set([26351, 26352, 26356, 76415]); // leases, installment purchases, subscription IT
  const CLAIMS = new Set([76417]); // self-insurance claims, filed among revenue debt
  const find = countyFinder('WA');
  const out = {}; const unmatched = []; const warnings = []; const missing = [];
  let yes = 0, zero = 0;
  for (const g of govs) {
    const c = find(g.commonName);
    if (!c) { unmatched.push(g.commonName); continue; }
    const mine = rows.filter((r) => r.mcag === g.mcag);
    const y = Math.max(0, ...mine.map((r) => r.year));
    if (!y) { missing.push(c.name); continue; }
    const cur = mine.filter((r) => r.year === y);
    const debt = cur.filter((r) => r.bonanzaCategoryId === 1 && !CLAIMS.has(r.debtCategoryItemId));
    const leases = cur.filter((r) => LEASE.has(r.debtCategoryItemId) && num0(r.ending) > 0);
    const owed = debt.filter((r) => num0(r.ending) > 0);
    const total = owed.reduce((a, r) => a + num0(r.ending), 0);
    const paid = debt.reduce((a, r) => a + num0(r.reductions), 0);
    const leaseTotal = leases.reduce((a, r) => a + num0(r.ending), 0);
    const url = `https://portal.sao.wa.gov/FIT/explore/government/${g.mcag}/finances`;
    const asOf = `December 31, ${y}`;
    const leaseText = leaseTotal > 0 ? ` It also lists ${money(leaseTotal)} owed on ${plural(leases.length, 'lease or installment purchase', 'leases and installment purchases')}, line by line.` : '';
    if (!owed.length) {
      zero++;
      out[c.geoid] = { debt: { v: 'yes', source: SRC, url,
        note: `${c.name}'s ${y} annual report to the Washington State Auditor lists no bonds or loans owed as of ${asOf}` + (paid > 0 ? `, after paying off the last ${money(paid)} that year.` : '.') + leaseText } };
      continue;
    }
    const last = owed.reduce((a, r) => Math.max(a, r.maturityDate ? Number(r.maturityDate.slice(0, 4)) : 0), 0);
    const kinds = [];
    const go = owed.filter((r) => r.bonanzaTypeId === 1).reduce((a, r) => a + num0(r.ending), 0);
    const rev = total - go;
    if (go && rev) kinds.push(`${money(go)} is backed by county taxes and ${money(rev)} by money from county services such as utilities.`);
    const parts = [
      `${c.name}'s ${y} annual report to the Washington State Auditor lists ${money(total)} in bonds and loans owed as of ${asOf}, across ${plural(owed.length, 'debt')}, ${owed.length === 1 ? 'with what is still owed and what was paid on it' : 'each with what is still owed and what was paid on it'} that year.`,
      `${lead(owed.length)}: ${biggest(owed.map((r) => ({ amt: num0(r.ending), d: r.description })), (x) => `${String(x.d || 'unnamed').trim()} (${money(x.amt)})`)}.`,
      ...kinds,
      `The county paid down ${money(paid)} of what it owed in ${y}` + (last ? `, and the last payment is due in ${last}.` : '.'),
      'Bonds are owed to the investors who bought them; loans are owed to the lender named on each line.'
    ];
    out[c.geoid] = { debt: { v: 'yes', source: SRC, url, note: parts.join(' ') + leaseText + ' The schedule does not show interest or the payments due in later years.' } };
    if (y < yr) warnings.push(`${c.name}: latest filing is ${y}`);
    yes++;
  }
  return {
    key: SRC,
    source: {
      agency: 'Washington State Auditor’s Office',
      title: `Schedule 09 (schedule of liabilities) in county annual reports, ${yr} and earlier, from the Financial Intelligence Tool`,
      as_of: `${yr}-12-31`, source_page: 'https://portal.sao.wa.gov/FIT/', data: `${API}/Snapshots(${snap.id})/schedule9s`,
      scope: 'Each bond, loan and lease a county lists on its Schedule 09, with the year’s payments. Pensions, retiree health, unused leave and claims are left out. Counties that have not filed the latest year use their last filed year.'
    },
    kind: 'debt', out, unmatched, warnings, missing, summary: { yes, zero, counties: Object.keys(out).length }
  };
}

// ─────────────── California State Controller (Counties FTR raw data) ───────────────
// The Counties Financial Transactions Report has one row per debt: bonds and COPs,
// other long-term debt (loans, notes, equipment financing), construction financing
// and leases, each with its purpose, final year, principal paid and interest paid in
// the year, what is left, and the part due in the next year.
async function californiaDebt() {
  const SRC = 'ca_sco';
  const BTN = 'https://bythenumbers.sco.ca.gov';
  const views = await get(`${BTN}/api/views.json?limit=500`, { json: true });
  const pick = views.filter((v) => /^Counties Raw Data for Fiscal Year \d{4}-\d{2}$/.test(v.name)).sort((a, b) => b.name.localeCompare(a.name))[0];
  if (!pick) throw new Error('no "Counties Raw Data for Fiscal Year" dataset found');
  const meta = await get(`${BTN}/api/views/${pick.id}.json`, { json: true });
  const fy = Number(pick.name.match(/(\d{4})-(\d{2})$/)[1]) + 1;
  const buf = await getBuf(`${BTN}/api/views/${pick.id}/files/${meta.blobId}?download=true&filename=${encodeURIComponent(meta.blobFilename)}`);
  const sheet = (name) => { const r = readXlsx(buf, name); const h = r[0]; return r.slice(1).filter((x) => x && x[0]).map((x) => Object.fromEntries(h.map((k, i) => [k, x[i]]))); };
  const ents = sheet('1 ENTITIES');
  const debts = [];
  for (const r of sheet('30 CIX_LT_DEBT')) debts.push({ ent: r['Entity Name'], kind: 'bond', type: r['Debt Type'], purpose: r['Purpose of Debt'], end: num0(r['Principal Payable, End of Fiscal Year']), paid: num0(r['Principal Paid in Current Fiscal Year']), int: num0(r['Interest Paid in Current Fiscal Year']), next: num0(r['Principal Payable, Current Portion']), last: num0(r['Ending Maturity Year']) });
  for (const r of sheet('31 CIX_OTHER_LT_DEBT')) debts.push({ ent: r['Entity Name'], kind: 'other', type: r['Debt Type'], purpose: r['Purpose of Debt'], end: num0(r['Principal Outstanding, End of Fiscal Year']), paid: num0(r['Principal Paid in Current Fiscal Year']), int: num0(r['Interest Paid in Current Fiscal Year']), next: num0(r['Principal Outstanding, Current Portion']), last: num0(r['Ending Maturity Year']) });
  for (const r of sheet('32 CIX_CONST_FIN')) debts.push({ ent: r['Entity Name'], kind: 'other', type: r['Debt Type'], purpose: r['Purpose of Debt '] || r['Purpose of Debt'], end: num0(r['Principal Outstanding, End of Fiscal Year']), paid: num0(r['Principal Paid in Current Fiscal Year']), int: num0(r['Interest Paid in Current Fiscal Year']), next: num0(r['Principal Outstanding, Current Portion']), last: num0(r['Ending Maturity Year']) });
  for (const r of sheet('33 CIX_LEASE_OBLIG')) debts.push({ ent: r['Entity Name'], kind: 'lease', type: r['Debt Type'], purpose: r['Purpose of Debt'], lessor: r['Name of Lessor'], end: num0(r['Ending Balances of Current Fiscal Year_Principal']), paid: num0(r['Principal Paid in Current Fiscal Year_Principal']), int: num0(r['Interest Paid in Current Fiscal Year_Interest']), next: num0(r['Ending Balances, Current Portion_Principal']), last: num0(r['Ending Maturity Year']) });
  const recon = new Map(sheet('34 CIX_DEBT_SERV_RECON').map((r) => [r['Entity Name'], r]));
  const find = countyFinder('CA');
  const out = {}; const unmatched = []; const warnings = [];
  let yes = 0, zero = 0;
  const seen = new Set();
  const typeWord = (t) => ({ 'General Obligation Bonds': 'voter-approved bonds', 'Revenue Bonds': 'revenue bonds', 'Certificates of Participation': 'certificates of participation', 'Pension Obligation Bonds': 'pension bonds', 'Other Agency Debt': 'other agency debt', Loans: 'loan', Notes: 'note', Lease: 'lease', 'Other Contract': 'contract', Other: 'other debt' }[t] || String(t || 'debt').toLowerCase());
  const asOf = `June 30, ${fy}`;
  const url = `${BTN}/d/${pick.id}`;
  for (const e of ents) {
    const c = find(e['Entity Name']);
    if (!c) { unmatched.push(e['Entity Name']); continue; }
    seen.add(c.geoid);
    const mine = debts.filter((d) => d.ent === e['Entity Name']);
    const owed = mine.filter((d) => d.end > 0);
    const paid = mine.reduce((a, d) => a + d.paid, 0), int = mine.reduce((a, d) => a + d.int, 0);
    if (!owed.length) {
      const rc = recon.get(e['Entity Name']);
      const pay = rc ? num0(rc['Total Debt Payments from Debt Forms_Governmental Funds_Debt Payments from Debt Forms']) + num0(rc['Total Debt Payments from Debt Forms_Enterprise Funds_Debt Payments from Debt Forms']) + num0(rc['Total Debt Payments from Debt Forms_Internal Service Fund_Debt Payments from Debt Forms']) : 0;
      zero++;
      out[c.geoid] = { debt: { v: 'yes', source: SRC, url,
        note: `${c.name}'s fiscal ${fy} report to the California State Controller lists no bonds, loans or leases still owed as of ${asOf}` + (pay > 0 || paid > 0 ? `, after paying off the last of its debt that year.` : '.') } };
      continue;
    }
    const total = owed.reduce((a, d) => a + d.end, 0), next = owed.reduce((a, d) => a + d.next, 0);
    const byKind = (k) => owed.filter((d) => d.kind === k).reduce((a, d) => a + d.end, 0);
    const split = [[byKind('bond'), 'bonds and certificates of participation'], [byKind('other'), 'loans, notes and equipment financing'], [byKind('lease'), 'leases']].filter((x) => x[0] > 0).map(([v, l]) => `${money(v)} in ${l}`);
    const last = owed.reduce((a, d) => Math.max(a, d.last), 0);
    const lessors = [...new Set(owed.filter((d) => d.kind === 'lease' && d.lessor && d.lessor !== 'NULL').map((d) => String(d.lessor).trim()))];
    const parts = [
      `${c.name}'s fiscal ${fy} report to the California State Controller lists ${money(total)} still owed as of ${asOf}, across ${plural(owed.length, 'debt')}, ${owed.length === 1 ? 'with its' : 'each with its'} purpose, payments and final year` + (split.length > 1 ? `: ${andList(split)}.` : '.'),
      `${lead(owed.length)}: ${biggest(owed.map((d) => ({ ...d, amt: d.end })), (d) => `${String(d.purpose || 'unnamed').trim()} (${typeWord(d.type)}, ${money(d.amt)}${d.last ? `, paid off by ${d.last}` : ''})`)}.`,
      `That year the county paid ${money(paid)} in principal and ${money(int)} in interest` + (next > 0 ? `, and about ${money(next)} in principal is due in the next year` : '') + (last ? `. The last payment is due in ${last}.` : '.'),
      'Bonds and certificates are owed to the investors who bought them' + (lessors.length ? `; leases are owed to the lessor named in the report, such as ${andList(lessors.slice(0, 2))}.` : '.')
    ];
    out[c.geoid] = { debt: { v: 'yes', source: SRC, url, note: parts.join(' ') } };
    yes++;
  }
  const missing = COUNTIES.filter((c) => c.st === 'CA' && !seen.has(c.geoid)).map((c) => c.name);
  return {
    key: SRC,
    source: {
      agency: 'California State Controller’s Office',
      title: `${pick.name} (Counties Financial Transactions Report: long-term debt, other long-term debt, construction financing and lease schedules)`,
      as_of: `${fy}-06-30`, source_page: url, data: url,
      scope: 'Each debt a county reports to the State Controller, with its purpose, final year, principal and interest paid that year, and principal due the next year. Conduit debt issued for others is left out.'
    },
    kind: 'debt', out, unmatched, warnings, missing, summary: { yes, zero, counties: Object.keys(out).length }
  };
}

// ─────────────── New York State Comptroller (debt data, by type) ───────────────
// Every county's annual financial report includes a schedule of debt by type
// (bonds, bond anticipation notes, installment purchase contracts…): balance at
// the start and end of the year, debt issued, and debt paid. Totals by type only.
async function newYork() {
  const SRC = 'ny_osc';
  const BASE = 'https://wwe1.osc.state.ny.us/localgov/findata';
  const PAGE = `${BASE}/financial-data-for-local-governments.cfm`;
  const page = await get(PAGE);
  const years = [...page.matchAll(/name="selSingYear"[\s\S]*?<\/select>/g)].flatMap((m) => [...m[0].matchAll(/value="(\d{4})"/g)].map((x) => Number(x[1]))).sort((a, b) => b - a);
  const y1 = years[0], y0 = years[1];
  const parse = (txt) => { const L = txt.split(/\r?\n/).filter(Boolean); const h = csvRow(L[0]); return L.slice(1).map((l) => Object.fromEntries(csvRow(l).map((v, i) => [h[i], v]))).filter((r) => r.SUB_GOVT_TYPE === 'County'); };
  const debt = { [y1]: parse(await get(`${BASE}/level3zip/${y1}_debtdetail.csv`)), [y0]: parse(await get(`${BASE}/level3zip/${y0}_debtdetail.csv`)) };
  // Which counties filed each year, and any lease liability they carry (from the full county data).
  const zip = unzip(await getBuf(`${BASE}/level3zip/county_all_years.zip`));
  const filed = {}; const leases = {};
  for (const y of [y1, y0]) {
    filed[y] = new Set(); leases[y] = {};
    const f = zip[`${y}_County.csv`]; if (!f) continue;
    const L = f().toString('utf8').split(/\r?\n/); const h = csvRow(L[0]);
    const iN = h.indexOf('ENTITY_NAME'), iS = h.indexOf('ACCOUNT_CODE_SECTION'), iD = h.indexOf('ACCOUNT_CODE_NARRATIVE'), iA = h.indexOf('AMOUNT');
    for (const l of L.slice(1)) {
      if (!l) continue; const r = csvRow(l); const nm = normName(r[iN].replace(/^County of /, ''));
      filed[y].add(nm);
      if (r[iS] === 'GL' && /lease liabilit|subscription.*liabilit/i.test(r[iD])) leases[y][nm] = (leases[y][nm] || 0) + num0(r[iA]);
    }
  }
  const label = { Bond: 'bonds', 'Bond Anticipation Note': 'bond anticipation notes (short-term loans until bonds are sold)', 'Capital Note': 'capital notes', 'Installment Purchase Contract': 'installment purchase contracts', 'Tax Anticipation Note': 'tax anticipation notes (short-term loans until taxes come in)', 'Revenue Anticipation Note': 'revenue anticipation notes (short-term loans until state or federal aid comes in)', 'Budget Note': 'budget notes', Other: 'other debt' };
  const find = countyFinder('NY');
  const out = {}; const warnings = []; const missing = [];
  const counts = { partly: 0, yes: 0 };
  for (const c of COUNTIES.filter((x) => x.st === 'NY')) {
    const nm = normName(c.name);
    const y = filed[y1].has(nm) ? y1 : filed[y0].has(nm) ? y0 : null;
    if (!y) { missing.push(c.name); continue; }
    const rows = debt[y].filter((r) => find(r.ENTITY_NAME) === c);
    const end = rows.map((r) => ({ t: r.DEBT_TYPE_DESC, v: num0(r.ENDING_YEAR_BALANCE_SUM), paid: num0(r.DEBT_PAID_FOR_FISCAL_PERIOD) }));
    const total = end.reduce((a, r) => a + r.v, 0), paid = end.reduce((a, r) => a + r.paid, 0);
    const lease = leases[y][nm] || 0;
    if (total <= 0) {
      if (lease > 0) {
        out[c.geoid] = { debt: { v: 'partly', source: SRC, url: PAGE, note: `${c.name}'s ${y} annual financial report to the New York State Comptroller lists no bonds or notes owed at the end of ${y}. It does report ${money(lease)} owed on leases and software subscriptions, as one total, without each one or the yearly payments.` } };
        counts.partly++;
      } else {
        out[c.geoid] = { debt: { v: 'yes', source: SRC, url: PAGE, note: `${c.name}'s ${y} annual financial report to the New York State Comptroller lists no bonds, notes or other debt owed at the end of ${y} (December 31, ${y}).` } };
        counts.yes++;
      }
      continue;
    }
    const list = end.filter((r) => r.v > 0).sort((a, b) => b.v - a.v).map((r) => `${money(r.v)} in ${label[r.t] || r.t.toLowerCase()}`);
    out[c.geoid] = { debt: { v: 'partly', source: SRC, url: PAGE,
      note: `${c.name} reported ${money(total)} in debt to the New York State Comptroller at the end of ${y}` + (list.length > 1 ? `: ${andList(list)}.` : `, all of it in ${list[0].replace(/^\$[\d,]+ in /, '')}.`) +
        ` It paid off ${money(paid)} that year.` + (lease > 0 ? ` It also reports ${money(lease)} owed on leases and software subscriptions.` : '') + ' The report gives totals by type, not each bond issue, who holds it or the yearly payments ahead.' } };
    counts.partly++;
    if (y !== y1) warnings.push(`${c.name}: latest filing is ${y}`);
  }
  return {
    key: SRC,
    source: {
      agency: 'New York State Comptroller',
      title: `Financial Data for Local Governments: debt data, ${y1} and ${y0} (counties)`,
      as_of: String(y1), source_page: PAGE, data: `${BASE}/level3zip/${y1}_debtdetail.csv`,
      scope: 'Debt each county reports in its annual financial report, by type: balance at the end of the year and debt paid that year. New York City’s five boroughs are not in it.'
    },
    kind: 'debt', out, unmatched: [], warnings, missing, summary: counts
  };
}

// ─────────────── Tennessee Comptroller (TAG debt export) ───────────────
// The Comptroller audits every county and exports each one's debt at year end by
// type (bonds, notes, other loans, capital leases) and by part of government
// (the county itself, its school department, other units). Totals only.
async function tennessee() {
  const SRC = 'tn_comptroller';
  const PAGE = 'https://comptroller.tn.gov/office-functions/la/e-services/tag-tableau/tag-exports.html';
  const page = await get(PAGE);
  const href = (page.match(/href="([^"]*D\d{4}-\d{4}%20All%20Debt\.xlsx)"/) || [])[1];
  if (!href) throw new Error('no debt export link on the TAG exports page');
  const DATA = new URL(href, PAGE).href;
  const rows = readXlsx(await getBuf(DATA)).slice(1).filter((r) => r && r[0]);
  const find = countyFinder('TN');
  const by = new Map();
  for (const r of rows) { const k = r[0]; if (!by.has(k)) by.set(k, []); by.get(k).push({ fy: Number(r[2]), part: r[4], partName: r[5], type: r[6], amt: num0(r[7]) }); }
  const word = { 'Bonds Payable': 'bonds', 'Notes Payable': 'notes', 'Other Loans Payable': 'other loans', 'Other Loans': 'other loans', 'Capital Leases Payable': 'capital leases', 'Long-Term Liabilities': 'long-term debt' };
  const out = {}; const unmatched = []; const warnings = [];
  const counts = { partly: 0, yes: 0 };
  let maxFy = 0;
  for (const [nm, list] of by) {
    const c = find(nm);
    if (!c) { unmatched.push(nm); continue; }
    const fy = Math.max(...list.map((x) => x.fy)); maxFy = Math.max(maxFy, fy);
    const cur = list.filter((x) => x.fy === fy);
    const main = cur.filter((x) => (x.part === 'PRI' || x.part === 'SCH') && word[x.type]);
    const types = {};
    for (const x of main) types[word[x.type]] = (types[word[x.type]] || 0) + x.amt;
    const total = Object.values(types).reduce((a, b) => a + b, 0);
    const school = main.filter((x) => x.part === 'SCH').reduce((a, x) => a + x.amt, 0);
    const others = cur.filter((x) => x.part !== 'PRI' && x.part !== 'SCH' && x.amt > 0);
    const guar = cur.filter((x) => /guarantee/i.test(x.type) && x.amt > 0).reduce((a, x) => a + x.amt, 0);
    const asOf = `fiscal ${fy} (June 30, ${fy})`;
    const extra = [];
    if (others.length) extra.push(`Separate county units also owe ${andList(others.map((x) => `${money(x.amt)} (${x.partName})`))}.`);
    if (guar) extra.push(`The county has also guaranteed ${money(guar)} of another group’s debt.`);
    if (total <= 0) {
      out[c.geoid] = { debt: { v: 'yes', source: SRC, url: PAGE, note: `The Tennessee Comptroller’s audit data lists no bonds, notes or loans owed by ${c.name} or its school department at the end of ${asOf}.` + (extra.length ? ' ' + extra.join(' ') : '') } };
      counts.yes++; continue;
    }
    const tl = Object.entries(types).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${money(v)} in ${k}`);
    out[c.geoid] = { debt: { v: 'partly', source: SRC, url: PAGE,
      note: `The Tennessee Comptroller’s audit data lists ${money(total)} owed by ${c.name}` + (school > 0 ? ' and its school department' : '') + ` at the end of ${asOf}` + (tl.length > 1 ? `: ${andList(tl)}.` : `, all of it in ${tl[0].replace(/^\$[\d,]+ in /, '')}.`) +
        (school > 0 && school < total ? ` Of that, ${money(school)} is owed by the school department.` : '') + (extra.length ? ' ' + extra.join(' ') : '') +
        ' It gives totals by type, not each bond issue, who holds it or the yearly payments.' } };
    counts.partly++;
  }
  for (const [nm, list] of by) { const fy = Math.max(...list.map((x) => x.fy)); if (fy < maxFy) warnings.push(`${nm}: latest audit year is ${fy}`); }
  return {
    key: SRC,
    source: {
      agency: 'Tennessee Comptroller of the Treasury',
      title: `TAG data exports: debt by county, fiscal 2007–${maxFy}`,
      as_of: `${maxFy}-06-30`, source_page: PAGE, data: DATA,
      scope: 'Debt owed at the end of each audited fiscal year, by type and by part of county government. Totals only.'
    },
    kind: 'debt', out, unmatched, warnings, summary: counts
  };
}

// ─────────────── Minnesota State Auditor (County Finances raw data) ───────────────
async function minnesota() {
  const SRC = 'mn_osa';
  const PAGE = 'https://www.osa.state.mn.us/reports-data-analysis/reports/all-county-reports/';
  const SF = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'national', 'state-finance.json'), 'utf8')).states.MN;
  const DATA = SF.download_url;
  const r = readXlsx(await getBuf(DATA), 'Debt');
  const h = r[0]; const rows = r.slice(1).filter((x) => x && x[1]).map((x) => Object.fromEntries(h.map((k, i) => [k, x[i]])));
  const find = countyFinder('MN');
  const out = {}; const unmatched = []; const counts = { partly: 0, yes: 0 }; let fyMax = 0;
  const bondCols = [['GenObligation', 'general obligation bonds'], ['GenObTaxIncr', 'tax increment bonds'], ['RevenueTaxIncr', 'tax increment revenue bonds'], ['SpecAssessment', 'special assessment bonds'], ['GenObRevenue', 'general obligation revenue bonds'], ['Revenue', 'revenue bonds'], ['Other', 'other bonds']];
  for (const x of rows) {
    const c = find(x.GovEntityName);
    if (!c) { unmatched.push(x.GovEntityName); continue; }
    const fy = Number(x.FinancialYear); fyMax = Math.max(fyMax, fy);
    const parts = bondCols.map(([k, l]) => [num0(x[k]), l]);
    const olt = num0(x.OLTBegin) + num0(x.OLTAdjustment) + num0(x.OLTIssued) - num0(x.OLTPaid);
    const st = num0(x.ShortTermBegin) + num0(x.ShortTermIssued) - num0(x.ShortTermPaid);
    parts.push([olt, 'other long-term debt (such as loans and leases)'], [st, 'short-term debt']);
    const list = parts.filter(([v]) => v > 0).sort((a, b) => b[0] - a[0]);
    const total = list.reduce((a, [v]) => a + v, 0);
    const paid = num0(x.BondPaidYr) + num0(x.OLTPaid) + num0(x.ShortTermPaid);
    if (total <= 0) {
      out[c.geoid] = { debt: { v: 'yes', source: SRC, url: PAGE, note: `${c.name} reported no bonds or other debt to the Minnesota State Auditor at the end of ${fy} (December 31, ${fy}).` } };
      counts.yes++; continue;
    }
    const tl = list.map(([v, l]) => `${money(v)} in ${l}`);
    out[c.geoid] = { debt: { v: 'partly', source: SRC, url: PAGE,
      note: `${c.name} reported ${money(total)} in debt to the Minnesota State Auditor at the end of ${fy}` + (tl.length > 1 ? `: ${andList(tl)}.` : `, all of it in ${list[0][1]}.`) +
        ` It paid off ${money(paid)} that year. The report gives totals by type, not each bond issue, who holds it or the yearly payments ahead.` } };
    counts.partly++;
  }
  return {
    key: SRC,
    source: { agency: 'Minnesota Office of the State Auditor', title: `${fyMax} Minnesota County Finances Report, raw data (Debt sheet)`, as_of: `${fyMax}-12-31`, source_page: PAGE, data: DATA,
      scope: 'Bonds outstanding by type, other long-term debt and short-term debt each county reports to the State Auditor, with what was paid that year. Totals only.' },
    kind: 'debt', out, unmatched, warnings: [], summary: counts
  };
}

// ─────────────── Wisconsin Department of Revenue (County and Municipal Revenues and Expenditures) ───────────────
async function wisconsin() {
  const SRC = 'wi_dor';
  const SF = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'national', 'state-finance.json'), 'utf8')).states.WI;
  const PAGE = SF.source_page, DATA = SF.download_url, fy = SF.fy;
  const r = readXlsx(await getBuf(DATA), 'Counties');
  const h = r[0]; const rows = r.slice(1).filter((x) => x && x[3]).map((x) => Object.fromEntries(h.map((k, i) => [k, x[i]])));
  const find = countyFinder('WI');
  const out = {}; const unmatched = []; const counts = { partly: 0, yes: 0 };
  for (const x of rows) {
    const c = find(x.CountyName);
    if (!c) { unmatched.push(x.CountyName); continue; }
    const go = num0(x['Total General Obligation Debt']), ds = num0(x['Total Debt Service']);
    if (go <= 0 && ds <= 0) {
      out[c.geoid] = { debt: { v: 'yes', source: SRC, url: PAGE, note: `${c.name} reported no general obligation debt and no debt payments to the Wisconsin Department of Revenue for ${fy}.` } };
      counts.yes++; continue;
    }
    out[c.geoid] = { debt: { v: 'partly', source: SRC, url: PAGE,
      note: `${c.name} reported ${money(go)} in general obligation debt (debt backed by county taxes) to the Wisconsin Department of Revenue for ${fy}${ds > 0 ? `, and ${money(ds)} in debt payments (principal and interest) that year` : ''}.` +
        ' The report gives one total, not each bond issue, who holds it or the payments ahead. Debt paid only from a county service’s own income (revenue bonds) is not in this total.' } };
    counts.partly++;
  }
  return {
    key: SRC,
    source: { agency: 'Wisconsin Department of Revenue', title: `County and Municipal Revenues and Expenditures, ${fy} (Counties sheet: total general obligation debt and debt service)`, as_of: String(fy), source_page: PAGE, data: DATA,
      scope: 'Each county’s total general obligation debt and its debt payments for the year. Totals only; revenue bonds are not included.' },
    kind: 'debt', out, unmatched, warnings: [], summary: counts
  };
}

// ─────────────── Michigan Department of Treasury (F-65, Table 7 indebtedness) ───────────────
// The F-65 county files moved from Socrata to data.michigan.gov's ArcGIS Hub. Only
// non-zero fields are stored, so a county that filed with no debt has no Table 7 rows.
async function michigan() {
  const SRC = 'mi_treasury';
  const HUB = 'https://data.michigan.gov';
  const items = (await get(`${HUB}/api/search/v1/collections/all/items?q=F65%20County&limit=50`, { json: true })).features
    .map((f) => ({ id: f.id, title: f.properties.title, m: f.properties.title.match(/^FY(\d{4}) F65 County$/) })).filter((x) => x.m).sort((a, b) => b.m[1] - a.m[1]);
  const layers = [];
  for (const it of items.slice(0, 2)) {
    const info = await get(`https://www.arcgis.com/sharing/rest/content/items/${it.id}?f=json`, { json: true });
    layers.push({ fy: Number(it.m[1]), id: it.id, url: info.url + '/0/query' });
  }
  const q = async (L, where, fields, distinct) => {
    const all = []; let off = 0;
    for (;;) {
      const j = await get(`${L.url}?where=${encodeURIComponent(where)}&outFields=${fields}&returnGeometry=false&f=json&resultOffset=${off}&resultRecordCount=2000${distinct ? '&returnDistinctValues=true' : ''}`, { json: true });
      if (j.error) throw new Error(`ArcGIS error: ${JSON.stringify(j.error)}`);
      all.push(...j.features.map((f) => f.attributes)); if (!j.exceededTransferLimit) break; off += j.features.length;
    }
    return all;
  };
  const find = countyFinder('MI');
  const data = new Map(); // geoid → { fy, layer, f: { field: value } }
  const unmatched = new Set();
  for (const L of layers) {
    const filers = await q(L, '1=1', 'LU_NAME', true);
    const t7 = await q(L, "FIELD_NAME like 'T7R%'", 'LU_NAME,FIELD_NAME,FIELD_DATA');
    for (const f of filers) {
      const c = find(f.LU_NAME); if (!c) { unmatched.add(f.LU_NAME); continue; }
      if (!data.has(c.geoid)) data.set(c.geoid, { c, L, f: {}, nm: f.LU_NAME });
    }
    for (const r of t7) { const c = find(r.LU_NAME); const d = c && data.get(c.geoid); if (d && d.L === L) d.f[r.FIELD_NAME] = num0(r.FIELD_DATA); }
  }
  const out = {}; const counts = { partly: 0, yes: 0 }; const warnings = [];
  for (const { c, L, f } of data.values()) {
    const v = (k) => f[k] || 0;
    const total = v('T7R9C4'), st = v('T7R13C4'), paid = v('T7R9C3') + v('T7R13C3');
    const interest = ['T7R14C1', 'T7R15C1', 'T7R16C1', 'T7R17C1', 'T7R18C1'].reduce((a, k) => a + v(k), 0);
    const url = `${HUB}/datasets/${L.id}`;
    if (total <= 0 && st <= 0) {
      out[c.geoid] = { debt: { v: 'yes', source: SRC, url, note: `${c.name}'s fiscal ${L.fy} F-65 report to the Michigan Department of Treasury lists no long-term or short-term debt at the end of the year.` } };
      counts.yes++; continue;
    }
    const types = [['T7R3C4', 'general obligation bonds'], ['T7R4C4', 'revenue bonds'], ['T7R5C4', 'unlimited tax bonds'], ['T7R6C4', 'limited tax bonds'], ['T7R7C4', 'notes'], ['T7R8C4', 'other debt']].map(([k, l]) => [v(k), l]);
    const sum = types.reduce((a, [x]) => a + x, 0);
    const tl = Math.abs(sum - total) <= 1 ? types.filter(([x]) => x > 0).map(([x, l]) => `${money(x)} in ${l}`) : [];
    if (!tl.length && total > 0) warnings.push(`${c.name}: debt types add to ${money(sum)}, total ${money(total)}`);
    out[c.geoid] = { debt: { v: 'partly', source: SRC, url,
      note: `${c.name} reported ${money(total)} in long-term debt to the Michigan Department of Treasury at the end of fiscal ${L.fy}, on its F-65 report` + (tl.length > 1 ? `: ${andList(tl)}.` : '.') +
        (st > 0 ? ` It also owed ${money(st)} in short-term debt.` : '') + ` It paid off ${money(paid)} and paid ${money(interest)} in interest that year.` +
        ' The report gives totals by type, not each bond issue, who holds it or the payments ahead.' } };
    counts.partly++;
    if (L.fy !== layers[0].fy) warnings.push(`${c.name}: latest F-65 is fiscal ${L.fy}`);
  }
  const missing = COUNTIES.filter((c) => c.st === 'MI' && !data.has(c.geoid)).map((c) => c.name);
  return {
    key: SRC,
    source: { agency: 'Michigan Department of Treasury', title: `F-65 annual local unit fiscal report, counties, fiscal ${layers.map((l) => l.fy).join(' and ')} (Table 7, indebtedness)`, as_of: `fiscal ${layers[0].fy}`,
      source_page: `${HUB}/datasets/${layers[0].id}`, data: layers.map((l) => l.url.replace(/\/query$/, '')).join(' '),
      scope: 'Long-term debt by type (start, added, paid, end of year), short-term debt and interest each county reports on its F-65. Totals only.' },
    kind: 'debt', out, unmatched: [...unmatched], warnings, missing, summary: counts
  };
}

// ─────────────── Virginia Auditor of Public Accounts (Comparative Report, Exhibits E and G) ───────────────
async function virginia() {
  const SRC = 'va_apa';
  const SF = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'national', 'state-finance.json'), 'utf8')).states.VA;
  const PAGE = SF.source_page, DATA = SF.download_url, fy = SF.fy;
  const buf = await getBuf(DATA);
  // Rows in the City and County sections (towns come last and have no county geoid).
  const rowsOf = (name) => {
    const m = new Map(); let sec = null;
    for (const x of readXlsx(buf, name)) {
      if (!x) continue;
      const h = String(x[1] || '').match(/(City|County|Town) of:/); if (h) { sec = h[1]; continue; }
      if (sec && sec !== 'Town' && /^\d+$/.test(String(x[0])) && x[2] != null) m.set('51' + String(x[2]).padStart(3, '0'), x);
    }
    return m;
  };
  const G = rowsOf('Exhibit G'), E = rowsOf('Exhibit E');
  const geo = new Map(COUNTIES.filter((c) => c.st === 'VA').map((c) => [c.geoid, c]));
  const out = {}; const unmatched = []; const counts = { partly: 0, yes: 0 }; const missing = [];
  for (const [g, x] of G) {
    const c = geo.get(g);
    if (!c) { unmatched.push(`${x[1]} (${g})`); continue; }
    const pop = num0(x[17]);
    if (!(pop > 0)) { missing.push(c.name + ' (no data in this edition)'); continue; }
    const bonds = num0(x[3]), lit = num0(x[4]), other = num0(x[5]), temp = num0(x[6]), total = num0(x[7]);
    const e = E.get(g) || [];
    const red = num0(e[10]), int = num0(e[14]);
    const asOf = `June 30, ${fy}`;
    if (total <= 0) {
      out[c.geoid] = { debt: { v: 'yes', source: SRC, url: PAGE, note: `${c.name} reported no outstanding debt as of ${asOf}, in the Virginia Auditor of Public Accounts’ Comparative Report for fiscal ${fy}.` } };
      counts.yes++; continue;
    }
    const tl = [[bonds, 'bonds and bond anticipation loans'], [lit, 'state Literary Fund loans for school buildings'], [other, 'other long-term obligations'], [temp, 'temporary loans']].filter(([v]) => v > 0).map(([v, l]) => `${money(v)} in ${l}`);
    out[c.geoid] = { debt: { v: 'partly', source: SRC, url: PAGE,
      note: `${c.name} reported ${money(total)} in debt as of ${asOf}, in the Virginia Auditor of Public Accounts’ Comparative Report for fiscal ${fy}` + (tl.length > 1 ? `: ${andList(tl)}.` : '.') +
        (red || int ? ` Its general government paid ${money(red)} in principal and ${money(int)} in interest that year.` : '') +
        ' The report gives totals by type, not each bond issue, who holds it or the yearly payments ahead.' } };
    counts.partly++;
  }
  return {
    key: SRC,
    source: { agency: 'Virginia Auditor of Public Accounts', title: `Comparative Report of Local Government Revenues and Expenditures, fiscal ${fy} (Exhibit G: Summary of Outstanding Debt; Exhibit E: Debt Service)`, as_of: `${fy}-06-30`, source_page: PAGE, data: DATA,
      scope: 'Gross debt by type for each county and independent city, and principal and interest paid by general government. Totals only.' },
    kind: 'debt', out, unmatched, warnings: [], missing, summary: counts
  };
}

// ─────────────── Georgia Department of Community Affairs (RLGF Part XI) ───────────────
// Each county's Report of Local Government Finances lists its debts in Part XI, one
// line per debt issue chosen by purpose (revenue bonds, general obligation bonds,
// other long-term loans such as GEFA or USDA, capital leases), each with the year's
// beginning and ending balance, amount retired and interest paid. Short-term and
// special assessment debt are one line each, and extra issues go on an "OTHER" line.
const GA_PY = `
import sys, json, xlrd
b = xlrd.open_workbook(sys.argv[1])
def sheet(n):
    for s in b.sheets():
        if s.name.strip().lower() == n: return s
out = {'rows': []}
for pg in ('page 5', 'page 6'):
    s = sheet(pg)
    if s is None: continue
    sec = None
    for r in range(s.nrows):
        v = s.row_values(r)
        t = str(v[0]).strip()
        if t.lower().startswith('part'):
            sec = None; continue
        if t.lower().startswith('section') or t.lower().startswith('  section') or 'Section ' in t[:12]:
            sec = t; continue
        if sec and len(v) >= 6 and all(isinstance(x, (int, float)) for x in v[1:6]) and not t.lower().startswith('total'):
            out['rows'].append({'sec': sec, 'what': t, 'beg': v[1], 'new': v[2], 'ret': v[3], 'end': v[4], 'int': v[5]})
print(json.dumps(out))
`;
async function georgia() {
  const SRC = 'ga_dca';
  const SF = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'national', 'state-finance.json'), 'utf8'));
  const PAGE = SF.states.GA.source_page;
  const list = Object.entries(SF.counties).filter(([, r]) => r.st === 'GA' && /\.xlsx?$/i.test(r.url || ''));
  const geo = new Map(COUNTIES.filter((c) => c.st === 'GA').map((c) => [c.geoid, c]));
  const secWord = (s) => /revenue bond/i.test(s) ? 'revenue bonds' : /general obligation/i.test(s) ? 'general obligation bonds' : /other long-term/i.test(s) ? 'loans' : /capital lease/i.test(s) ? 'capital leases' : /short term/i.test(s) ? 'short-term notes' : /special assessment/i.test(s) ? 'special assessment debt' : 'debt';
  const out = {}; const warnings = []; const counts = { yes: 0, partly: 0, zero: 0 };
  for (const [g, r] of list) {
    const c = geo.get(g); if (!c) continue;
    let rows;
    try { rows = python(GA_PY, await getFile(r.url, path.extname(r.url))).rows; } catch (e) { warnings.push(`${c.name}: ${e.message.split('\n')[0]}`); continue; }
    rows = rows.filter((x) => /debt|lease|notes|assessment/i.test(x.sec) && !/other debt costs|cash|equity/i.test(x.sec + x.what));
    const fyLabel = r.fy_label || SF.states.GA.fy_label;
    const lines = rows.filter((x) => x.end > 0 || x.ret > 0 || x.int > 0);
    const owed = rows.filter((x) => x.end > 0);
    const total = owed.reduce((a, x) => a + x.end, 0), ret = rows.reduce((a, x) => a + x.ret, 0), int = rows.reduce((a, x) => a + x.int, 0);
    const lumped = owed.filter((x) => /^other|^all short|^special assess/i.test(x.what) || /short term|special assessment/i.test(x.sec));
    const head = `${c.name}'s Report of Local Government Finances to the Georgia Department of Community Affairs, for ${fyLabel}`;
    if (!lines.length) {
      out[g] = { debt: { v: 'yes', source: SRC, url: r.url, note: `${head}, lists no debt: no bonds, loans, capital leases or short-term notes at the end of the year.` } };
      counts.zero++; continue;
    }
    if (total <= 0) {
      out[g] = { debt: { v: 'yes', source: SRC, url: r.url, note: `${head}, lists no debt left at the end of the year. It paid off its last ${money(ret)} and paid ${money(int)} in interest that year.` } };
      counts.zero++; continue;
    }
    const what = (x) => {
      const w = secWord(x.sec);
      if (/short term|special assessment/i.test(x.sec)) return w;
      if (/^other/i.test(x.what)) return `${w} for other purposes`;
      if (/^none$/i.test(x.what)) return `${w} with no purpose given`;
      if (/^(GEFA|WIFIA|USDA|EPA|FHA|FmHA|SRF)$/.test(x.what)) return `${w} from ${x.what}`;
      return `${w} for ${/[a-z]/.test(x.what) ? x.what.toLowerCase() : x.what}`;
    };
    const items = owed.map((x) => ({ amt: x.end, d: what(x) }));
    const full = !lumped.length;
    out[g] = { debt: { v: full ? 'yes' : 'partly', source: SRC, url: r.url,
      note: `${head}, lists ${money(total)} in debt at the end of the year, one line per debt with its purpose, the amount paid off and the interest paid. ${lead(items.length, 5)}: ` +
        `${biggest(items, (x) => `${x.d} (${money(x.amt)})`, 5)}. That year it paid off ${money(ret)} and paid ${money(int)} in interest.` +
        ' Bonds are owed to the investors who bought them, and loans and leases to the lender; the report gives the purpose of each debt, and names the lender only for some loans.' +
        (full ? ' It does not show the payments due in later years.' : ` Some of it (${money(lumped.reduce((a, x) => a + x.end, 0))}) is reported as one combined line, so not every debt is shown on its own, and it does not show the payments due in later years.`) } };
    counts[full ? 'yes' : 'partly']++;
  }
  const done = new Set(Object.keys(out));
  const missing = COUNTIES.filter((c) => c.st === 'GA' && !done.has(c.geoid)).map((c) => c.name);
  return {
    key: SRC,
    source: { agency: 'Georgia Department of Community Affairs', title: 'Report of Local Government Finances (RLGF), Part XI: debt outstanding, issued and retired, each county’s latest filed year', as_of: `fiscal ${SF.states.GA.fy}`, source_page: PAGE, data: PAGE,
      scope: 'Each debt issue a county lists by purpose (revenue bonds, general obligation bonds, other long-term loans, capital leases), with the year’s payments and interest. The numbers are as the county filed them.' },
    kind: 'debt', out, unmatched: [], warnings, missing, summary: counts
  };
}

// ─────────────── North Carolina Local Government Commission (LGC-129 notices) ───────────────
// Each spring the LGC sends every unit with debt it approved a notice of the
// principal and interest due on each debt in the coming fiscal year (form LGC-129),
// with what is still owed on each. The PDF has two text layers; the Helvetica layer
// is clean, so only it is read.
const NC_PY = `
import sys, json, pymupdf
doc = pymupdf.open(sys.argv[1])
pages = []
for p in doc:
    spans = []
    for b in p.get_text('dict')['blocks']:
        for l in b.get('lines', []):
            for s in l['spans']:
                t = s['text'].strip()
                if t and s['font'].startswith('Helvetica'):
                    x0, y0, x1, y1 = s['bbox']; spans.append(((y0 + y1) / 2, x0, t))
    spans.sort()
    lines = []
    for y, x, t in spans:
        if lines and abs(lines[-1][0] - y) <= 2.5: lines[-1][1].append([round(x), t])
        else: lines.append([y, [[round(x), t]]])
    pages.append([sorted(l[1]) for l in lines])
print(json.dumps(pages))
`;
async function northCarolina() {
  const SRC = 'nc_lgc';
  const PAGE = 'https://www.nctreasurer.gov/divisions/state-and-local-government-finance/lgc/local-debt-management/debt-reports-and-notices';
  const page = await get(PAGE);
  const href = (page.match(/href="([^"]*annual-debt-payment-notices[^"]*)"/) || [])[1];
  if (!href) throw new Error('no annual debt payment notices link');
  const DATA = new URL(href.replace(/&amp;/g, '&'), PAGE).href;
  const pages = python(NC_PY, await getFile(DATA, '.pdf'));
  const amt = (s) => num0(String(s).replace(/[$,\s]/g, ''));
  const units = new Map(); let fyLabel = null, cur = null;
  for (const lines of pages) {
    for (const l of lines) {
      let first = l[0][1];
      const glued = first.match(/^(.*\S)\s+(\d{4}-\d{2})$/); // name and year sometimes come as one piece
      const yr = l[0][0] < 20 && (glued ? glued[2] : (l.find((x) => /^\d{4}-\d{2}$/.test(x[1])) || [])[1]);
      if (yr) { // a unit's header line: its name and the fiscal year
        fyLabel = yr;
        if (glued) first = glued[1];
        const hm = first.match(/^(.+?) COUNTY (NON )?GENERAL OBLIGATION$/);
        if (!hm) { cur = null; continue; }
        const key = hm[1] + '|' + (hm[2] ? 'non' : 'go');
        if (!units.has(key)) units.set(key, { county: hm[1], go: !hm[2], issues: [], totals: null });
        cur = units.get(key); continue;
      }
      if (!cur) continue;
      if (/^\d{2}\/\d{2}\/\d{4}$/.test(first) && l[1] && l[1][0] < 120) {
        const o = l.find((x) => x[0] >= 380 && x[0] < 460 && /\d/.test(x[1]));
        const k = first + '|' + l[1][1], a = o ? amt(o[1]) : 0;
        // An issue carried onto the next page repeats without its balance; two issues can share a date and name.
        if (a > 0 || !cur.issues.some((x) => x.k === k)) cur.issues.push({ k, date: first, d: l[1][1], amt: a });
      } else if (first === 'Totals' && l.length > 1) { // a unit that runs onto another page has an empty Totals line first
        const v = l.slice(1).map((x) => amt(x[1]));
        cur.totals = { owed: v[0] || 0, prin: v[1] || 0, int: v[2] || 0 };
      }
    }
  }
  const find = countyFinder('NC');
  const by = new Map(); const unmatched = [];
  for (const u of units.values()) {
    const c = find(u.county); if (!c) { unmatched.push(u.county); continue; }
    if (!by.has(c.geoid)) by.set(c.geoid, { c, units: [] });
    by.get(c.geoid).units.push(u);
  }
  const [y0, y1] = fyLabel ? [Number(fyLabel.slice(0, 4)), Number(fyLabel.slice(0, 2) + fyLabel.slice(5))] : [null, null];
  const out = {}; const warnings = []; let yes = 0;
  for (const { c, units: us } of by.values()) {
    const issues = us.flatMap((u) => u.issues);
    const t = us.reduce((a, u) => (u.totals ? { owed: a.owed + u.totals.owed, prin: a.prin + u.totals.prin, int: a.int + u.totals.int } : a), { owed: 0, prin: 0, int: 0 });
    const sumIssues = issues.reduce((a, x) => a + x.amt, 0);
    if (us.some((u) => !u.totals)) { warnings.push(`${c.name}: a unit has no totals line`); continue; }
    if (Math.abs(sumIssues - t.owed) > 2) warnings.push(`${c.name}: issues add to ${money(sumIssues)}, totals say ${money(t.owed)}`);
    const shown = issues.filter((x) => x.amt > 0);
    const note = [
      `The North Carolina Local Government Commission lists ${money(t.owed)} that ${c.name} owed on July 1, ${y0} on ${plural(issues.length, 'debt')} the Commission approved, ${issues.length === 1 ? 'with' : 'each with'} the principal and interest due in the year ending June 30, ${y1}.`,
      shown.length ? `${lead(shown.length)}: ${biggest(shown, (x) => `${x.d.replace(/\s+/g, ' ')} (${money(x.amt)}, from ${x.date.slice(-4)})`)}.` : '',
      `Due that year: ${money(t.prin)} in principal and ${money(t.int)} in interest, ${money(t.prin + t.int)} in all.`,
      'Bonds are owed to the investors who bought them; loans and installment deals are owed to the lender.',
      'Debt that does not need the Commission’s approval, such as some leases, is not on this list.'
    ].filter(Boolean).join(' ');
    out[c.geoid] = { debt: { v: 'yes', source: SRC, url: PAGE, note } };
    yes++;
  }
  const missing = COUNTIES.filter((c) => c.st === 'NC' && !by.has(c.geoid)).map((c) => c.name);
  return {
    key: SRC,
    source: { agency: 'North Carolina Department of State Treasurer, Local Government Commission', title: `Annual Debt Payment Notices (form LGC-129), fiscal ${fyLabel}`, as_of: y0 ? `${y0}-07-01` : null, source_page: PAGE, data: DATA,
      scope: 'Each debt the Local Government Commission approved for a county, with what is still owed and the principal and interest due in the coming fiscal year. Debt that does not need LGC approval is not included. A county with no LGC-approved debt is not listed, so it is not counted here.' },
    kind: 'debt', out, unmatched, warnings, missing, summary: { yes, counties: Object.keys(out).length }
  };
}

// ───────────────────────────────── run ─────────────────────────────────
// ---- Arkansas: the state retirement system (APERS) -----------------------
// Every county's workers share one state plan. Two files on apers.org, both as
// of June 30, 2025: the system's GASB 67/68 report (how well the whole plan is
// funded) and the audited employer schedules (each county's share of the gap).
// Reads a saved copy of the schedules PDF; needs Python with pymupdf.
const AR = {
  page: 'https://apers.org/wp-content/uploads/APERS-June-30-2025-GASB-6768.pdf',
  data: 'https://apers.org/wp-content/uploads/APERS-June-30-2025-Leg-Audit-GASB-68-Report.pdf',
  asOf: '2025-06-30', funded: '85.04%', gap: 2098788995,
};
function arkansas(file) {
  const rows = python(`
import sys, json, re, pymupdf
d = pymupdf.open(sys.argv[1]); out = []
for i, p in enumerate(d):
    t = p.get_text(); sched = 2 if 'PENSION AMOUNTS BY EMPLOYER' in t.upper() and 'Schedule 2' in t else 1 if 'Schedule 1' in t else 0
    if not sched: continue
    lines = {}
    for w in p.get_text('words'): lines.setdefault(round((w[1] + w[3]) / 2 / 3), []).append(w)
    for ws in lines.values():
        s = [w[4] for w in sorted(ws, key=lambda w: w[0]) if w[4] != '$']
        if s[0] != 'County': continue
        n = next((k for k, x in enumerate(s) if re.fullmatch(r'\\(?[\\d,]+\\)?', x)), None)
        if n: out.append([sched, i + 1, ' '.join(s[1:n]), s[n:]])
print(json.dumps(out))
`, file);
  const out = {}; const unmatched = []; const warnings = [];
  const num = (s) => Number(String(s).replace(/[,%]/g, ''));
  const share = {}; for (const [sc, , name, v] of rows) if (sc === 1) share[name] = num(v[v.length - 1]);
  for (const c of COUNTIES.filter((x) => x.st === 'AR')) {
    const mine = rows.filter(([sc, , name]) => sc === 2 && (name === c.name || (name.startsWith(c.name + ',') && /District/.test(name))));
    if (!mine.some((r) => r[2] === c.name)) { unmatched.push(c.name); continue; }
    let total = 0;
    for (const [, , name, v] of mine) {
      const n = num(v[0]); total += n;
      const want = share[name] / 100 * AR.gap;
      if (!(Math.abs(n - want) < 50)) warnings.push(`${name}: ${n} is not its ${share[name]}% share (${Math.round(want)})`);
    }
    if (mine.length > 1) warnings.push(`${c.name}: added ${mine.map((r) => r[2]).join(' + ')}`);
    out[c.geoid] = { pensions: { v: 'yes', source: 'ar_apers', url: `${AR.data}#page=${mine[0][1]}`,
      note: `County workers are in the state retirement system, one plan shared by many public employers. The system’s own report says it had ${AR.funded} of the money it needs for promised pensions on ${longDate(AR.asOf)}. The state’s audited list of employers puts ${c.name}’s share of the shortfall at ${money(total)}.` } };
  }
  return { key: 'ar_apers', out, unmatched, missing: [], warnings, summary: { counties: Object.keys(out).length },
    source: { agency: 'Arkansas Public Employees Retirement System', title: 'GASB 67 and 68 report, and audited schedule of pension amounts by employer, June 30, 2025', as_of: AR.asOf, source_page: AR.page, data: AR.data, scope: 'One statewide plan shared by many public employers. Shows each county’s share of the shortfall. Any separate local plan is not included.' } };
}

// Oklahoma: OPERS posts an audited schedule with what every employer paid in and its share of the plan.
// The plan holds more than it owes, so there is no shortfall to share out.
const OK = {
  data: 'https://www.opers.ok.gov/wp-content/uploads/2026/04/03.A-OPERS-GASB-68-2025-Final-Report-with-Required-Communications.pdf',
  asOf: '2025-06-30', funded: '111.54%', paidIn: 324170652,
};
function oklahoma(file) {
  const got = python(`
import sys, json, re, pymupdf
d = pymupdf.open(sys.argv[1]); out = []; text = ''
for i, p in enumerate(d):
    t = p.get_text(); text += ' '.join(t.split()) + ' '
    if 'Schedule of Employer Allocations' not in t: continue
    L = [x.strip() for x in t.splitlines() if x.strip()]
    for k, x in enumerate(L):
        if re.fullmatch(r'[A-Z ]+ COUNTY', x) and re.fullmatch(r'9\\d\\d', L[k - 1]): out.append([i + 1, x[:-7], L[k + 1], L[k + 2]])
print(json.dumps({'rows': out, 'funded': '${OK.funded}' in text, 'total': '${OK.paidIn.toLocaleString('en-US')}' in text}))
`, file);
  if (!got.funded || !got.total) throw new Error('The report no longer shows the funded share or total this import expects');
  const key = (x) => x.toLowerCase().replace(/ county$/, '').replace(/[^a-z]/g, '');
  const num = (x) => Number(String(x).replace(/[,%]/g, ''));
  const out = {}; const missing = []; const warnings = []; const used = new Set();
  for (const c of COUNTIES.filter((x) => x.st === 'OK')) {
    const mine = got.rows.filter((r) => key(r[1]) === key(c.name));
    if (mine.length !== 1) { missing.push(c.name); continue; }
    const [page, name, paid, pct] = mine[0]; used.add(name);
    if (Math.abs(num(paid) / OK.paidIn * 100 - num(pct)) > 0.00001) warnings.push(`${c.name}: ${paid} is not ${pct} of the total`);
    out[c.geoid] = { pensions: { v: 'yes', source: 'ok_opers', url: `${OK.data}#page=${page}`,
      note: `County workers are in the state retirement system, one plan shared by many public employers. The system’s own report lists each one. ${c.name} paid in ${money(num(paid))} in the year that ended ${longDate(OK.asOf)}, about ${num(pct).toFixed(2)}% of what all employers paid. The whole plan had ${OK.funded} of the money it needs for promised pensions on that date.` } };
  }
  return { key: 'ok_opers', out, unmatched: got.rows.map((r) => r[1]).filter((n) => !used.has(n)), missing, warnings, summary: { counties: Object.keys(out).length },
    source: { agency: 'Oklahoma Public Employees Retirement System', title: 'Schedule of employer allocations and collective pension amounts (GASB 68 report), June 30, 2025', as_of: OK.asOf, source_page: OK.data, data: OK.data, scope: 'One statewide plan shared by many public employers. Shows what each county paid in and its share of the plan. Oklahoma and Tulsa counties are not in it. Any separate local plan is not included.' } };
}

// States whose retirement system posts one schedule naming every county: rows are kept in data/national/pension-schedules.json.
const KYU = 'https://www.kyret.ky.gov/Employers/GASB/Current%20Audited%20Reports/2025%20GASB%2068%20CERS%20Proportionate%20Share%20Audit%20Report%20with%20Schedules.pdf';
const SCHED = {
  // The New York report lists employers by code, not name. Codes 10001-10057 follow the state's A-to-Z list of its 57
  // member counties, with St. Lawrence filed as "Saint" (before Saratoga). Tested against county audits: Chemung and
  // Putnam (exact share), Chautauqua and Wayne (exact dollars), Albany, St. Lawrence, Saratoga, Steuben, Sullivan, Ulster.
  ny: { key: 'ny_slrs', asOf: '2026-03-31', url: 'https://www.osc.ny.gov/files/retirement/resources/pdf/schedules-emp-allocations-pen-amounts-2026.pdf', page: 'https://www.osc.ny.gov/retirement/employers/gasb/about-statement-no-68', agency: 'New York State and Local Retirement System', title: 'Audited schedules of employer allocations and pension amounts, March 31, 2026',
    note: (c, p) => `County workers are in the state retirement system, shared by many public employers. Its own audited report lists each one by code number, not by name. The county codes follow the state’s A-to-Z list of counties, which makes ${c.name} ${p[0].name.replace('Employer ', '')}. On March 31, 2026, its share of the shortfall was ${money(p[0].amount)}. The whole plan had 97.78% of the money it needs for promised pensions.${/^(Monroe|Nassau|Suffolk|Westchester) /.test(c.name) ? ' Some county police are in a separate state plan, listed in the same report.' : ''}` },
  ky: { key: 'ky_cers', asOf: '2025-06-30', url: KYU, page: 'https://www.kyret.ky.gov/Employers/GASB/Pages/default.aspx', agency: 'Kentucky Public Pensions Authority', title: 'County Employees Retirement System: audited schedule of each employer’s share, June 30, 2025',
    note: (c, p) => `County workers are in the state’s County Employees Retirement System, shared by many local governments. Its own audited report lists each one. On June 30, 2025, ${/METRO|URBAN/.test(p[0].name) ? 'the merged city and county government' : c.name}’s share of the shortfall was ${money(p[0].amount)} in the main plan${p[1] ? ` and ${money(p[1].amount)} in the plan for hazardous jobs, such as police and fire` : ''}. The main plan had 65.34% of the money it needs for promised pensions${p[1] ? ', and the hazardous plan had 61.24%' : ''}. Some sheriffs and clerks are listed on their own lines and are not counted here.` },
  fl: { key: 'fl_frs', asOf: '2025-06-30', url: 'https://flauditor.gov/pages/pdf_files/2026-074.pdf', page: 'https://flauditor.gov/pages/pdf_files/2026-074.pdf', agency: 'Florida Auditor General', title: 'Florida Retirement System: audited schedules of pension amounts by employer, June 30, 2025',
    note: (c, p) => `County workers are in the Florida Retirement System, shared by many public employers. The state’s audited report on it lists each one. On June 30, 2025, the county commission’s share of the shortfall was ${money(p[0].amount)} in the main pension plan and ${money(p[1].amount)} in the retiree health subsidy plan. The sheriff and other elected offices are listed on their own lines and are not counted here. The main plan had 87.26% of the money it needs, and the health subsidy plan had 6.36%.` },
  la: { key: 'la_pers', asOf: '2025-12-31', url: 'https://img1.wsimg.com/blobby/go/07f1d526-18a0-4f8f-a2f1-4bc942f3edad/downloads/66a8b936-e5a5-461b-9c81-80e69f1ee878/GASB%2068%20AUDIT%2012-31-2025.pdf?ver=1798050332076', page: 'https://persla.org/gasb-68-reports', agency: 'Parochial Employees’ Retirement System of Louisiana', title: 'Audited schedules of pension amounts by employer, December 31, 2025',
    note: (c, p) => `Parish workers are in the Parochial Employees’ Retirement System, shared by many parish governments. Its own audited report lists each one. On December 31, 2025, the plan had more money than it needs for promised pensions. The parish government’s share of the extra was ${money(-p[0].amount)}. Offices with their own pension plans, such as the sheriff, are not counted here.` },
  ms: { key: 'ms_pers', asOf: '2025-06-30', url: 'https://www.pers.ms.gov/sites/default/files/Content/GASB%20Resource%20Materials/2025/Mississippi%20Retirement%20System%20GASB%2068%202025%20Final%20Report.pdf', page: 'https://www.pers.ms.gov/financial-overview', agency: 'Public Employees’ Retirement System of Mississippi', title: 'Audited schedule of employer allocations and pension amounts, June 30, 2025',
    note: (c, p) => `County workers are in the state retirement system, shared by many public employers. Its own audited report lists each one. On June 30, 2025, ${c.name}’s share of the shortfall was ${money(p[0].amount)}. The whole plan had 58.38% of the money it needs for promised pensions.` },
  ks: { key: 'ks_kpers', asOf: '2025-06-30', url: 'https://www.kspers.gov/reports/gasb68_fy2025.pdf', page: 'https://www.kspers.gov/employers/gasb', agency: 'Kansas Public Employees Retirement System', title: 'Audited schedules of pension amounts by employer, June 30, 2025',
    note: (c, p) => `County workers are in the state retirement system, shared by many public employers. Its own audited report lists each one. On June 30, 2025, ${c.name}’s share of the shortfall was ${money(p[0].amount)} in the plan for local governments${p[1] ? ` and ${money(p[1].amount)} in the plan for police and firefighters` : ''}. The whole state system had 75.26% of the money it needs for promised pensions.` },
  ia: { key: 'ia_ipers', asOf: '2025-06-30', url: 'https://ipers.org/media/203/download?inline', page: 'https://ipers.org/gasb-information-and-release-dates', agency: 'Iowa Public Employees’ Retirement System', title: 'Audited schedules of employer allocations and pension amounts, June 30, 2025',
    note: (c, p) => { const g = (k) => p.filter((x) => x.plan === k).reduce((a, x) => a + x.amount, 0); const e = -g('protection'); return `County workers are in the state retirement system, shared by many public employers. Its own audited report lists each one. On June 30, 2025, ${c.name}’s share of the shortfall was ${money(g('regular'))} for regular workers and ${money(g('sheriffs_deputies'))} for the sheriff and deputies.${e > 0 ? ` The group for other protection jobs had more than it needs, and the county’s share of that extra was ${money(e)}.` : ''} The whole system had 95.27% of the money it needs for promised pensions.`; } },
  in: { key: 'in_perf', asOf: '2025-06-30', url: 'https://www.in.gov/inprs/files/PERFUnauditedGASB682025.pdf', page: 'https://www.in.gov/inprs/about-us/financial-reports', agency: 'Indiana Public Retirement System', title: 'Public Employees’ Retirement Fund: schedule of employer allocation and pension amounts, June 30, 2025 (copy with employer names, marked unaudited)',
    note: (c, p) => `County workers are in the state’s Public Employees’ Retirement Fund, shared by many public employers. The state system’s own report has a page for each one. On June 30, 2025, ${c.name}’s share of the shortfall was ${money(p[0].amount)}. The whole fund had 83.70% of the money it needs for promised pensions. The copy that names each employer is marked unaudited. Any separate county plan is not counted here.` },
  nd: { key: 'nd_pers', asOf: '2025-06-30', url: 'https://www.ndpers.nd.gov/sites/default/files/documents/employer-additional-information/gasb/gasb-68-audited-schedule-2025.pdf', page: 'https://www.ndpers.nd.gov/employers/employer-resources/governmental-accounting-standards-board-information-gasb', agency: 'North Dakota Public Employees Retirement System', title: 'Audited schedules of employer allocations and pension amounts, June 30, 2025',
    note: (c, p) => { const m = p.filter((x) => x.plan === 'main').reduce((a, x) => a + x.amount, 0); const l = p.filter((x) => x.plan !== 'main').reduce((a, x) => a + x.amount, 0); return `County workers are in the state retirement system, shared by many public employers. Its own audited report lists each one. On June 30, 2025, ${c.name}’s share of the shortfall was ${money(m)} in the main plan${l > 0 ? ` and ${money(l)} in the law enforcement plan` : ''}.${l < 0 ? ` Its law enforcement plan had more than it needs, and the county’s share of that extra was ${money(-l)}.` : ''} The main plan had 73.63% of the money it needs for promised pensions.`; } },
  mt: { key: 'mt_pers', asOf: '2025-06-30', url: 'https://mpera.mt.gov/_docs/GASB/2026/PERS-Plan-Notes-and-Audit-Opinion.pdf', page: 'https://mpera.mt.gov/about/annualreports1/GASB_68/2026GASB68', agency: 'Montana Public Employee Retirement Administration', title: 'Audited employer schedules for the public employees’ and sheriffs’ plans, June 30, 2025',
    note: (c, p) => `County workers are in the state retirement system, shared by many public employers. Its own audited report lists each one. On June 30, 2025, ${c.name}’s share of the shortfall was ${money(p[0].amount)} in the public employees’ plan and ${money(p[1].amount)} in the sheriffs’ plan, which has its own report. The public employees’ plan had 76.32% of the money it needs for promised pensions, and the sheriffs’ plan had 83.97%.` },
  ut: { key: 'ut_urs', asOf: '2025-12-31', url: 'https://www.urs.org/documents/byfilename/@Public%20Web%20Documents@URS@Reports@ACFR@2025@2@@application@pdf/', page: 'https://newsroom.urs.org/2025_ACFR', agency: 'Utah Retirement Systems', title: 'Schedules of employer allocations and pension amounts, December 31, 2025',
    note: (c, p) => { const t = p.reduce((a, x) => a + x.amount, 0); return `County workers are in the state retirement system, which runs several plans shared by many public employers. Its own report lists each employer in each plan. On December 31, 2025, ${c.name}’s share came to a shortfall of ${money(t)}, adding up the ${p.length} plans that list it. The older main plan for local governments had 100.6% of the money it needs for promised pensions.`; } },
  id: { key: 'id_persi', asOf: '2026-06-30', url: 'https://www.persi.idaho.gov/docs/employers/gasb/GASB-68-2026-Base-Plan-Allocation-Report-26_11.pdf', page: 'https://www.persi.idaho.gov/employers-1/gasb/', agency: 'Public Employee Retirement System of Idaho', title: 'Base Plan schedule of employer allocations, June 30, 2026',
    note: (c, p) => `County workers are in the state retirement system, shared by many public employers. Its own report lists each one. On June 30, 2026, ${c.name}’s share was ${(p[0].share * 100).toFixed(2)}% of the plan, or about ${money(Math.round(p[0].amount / 1000) * 1000)} of its $1,247,697,614 shortfall. The whole plan had 95.54% of the money it needs for promised pensions.` },
  // The next states print several plans per county: amounts are added within a plan, never the percentages.
  va: { key: 'va_vrs', asOf: '2025-06-30', url: 'https://www.varetire.org/media/employers/pdf/financial-reporting/actuarial/gasb-68.pdf', page: 'https://www.varetire.org/media/employers/pdf/financial-reporting/actuarial/gasb-68.pdf', agency: 'Virginia Retirement System', title: 'Pension liability, assets and net amount for each local government plan, June 30, 2025',
    note: (c, p) => { const x = p[0], net = x.liability - x.assets; return `The state retirement system runs a separate plan for each local government and lists each one in its own report. On June 30, 2025, ${c.name}’s plan had ${money(x.assets)} set aside for ${money(x.liability)} in promised pensions. That is ${net > 0 ? `a shortfall of ${money(net)}` : `${money(-net)} more than it needs`}. Teachers’ pensions, and any other local plan, are not counted here.`; } },
  wv: { key: 'wv_cprb', asOf: '2025-06-30', url: 'https://www.wvretirement.com/forms/PERS-2025-AuditSch.pdf', page: 'https://www.wvretirement.com/GASB68-PERS.html', agency: 'West Virginia Consolidated Public Retirement Board', title: 'Audited schedules of employer allocations and pension amounts, June 30, 2025',
    note: (c, p) => { const a = sumP(p, 'PERS'), d = sumP(p, 'Deputy'); return `County workers are in the state retirement system, shared by many public employers. Its own audited reports list each one. On June 30, 2025, the main plan had 107.11% of the money it needs, and the county commission’s share of the extra was ${money(-a)}. The deputy sheriffs’ plan, in its own report, had 95.14%, and the county’s share of that shortfall was ${money(d)}. The linked report names the county by its number, then lists the dollars under that number.`; } },
  nc: { key: 'nc_osa', asOf: '2025-06-30', url: 'https://www.auditor.nc.gov/documents/reports/financial/fin-2025-3400-pension/open', page: 'https://www.auditor.nc.gov/documents/reports/financial/fin-2025-3400-pension', agency: 'North Carolina Office of the State Auditor', title: 'Audited pension schedules for the state-run local government plans, June 30, 2025',
    note: (c, p) => `County workers are in the state-run Local Governmental Employees’ Retirement System, shared by many local governments. The State Auditor’s report on it lists each one. On June 30, 2025, ${c.name}’s share of the shortfall was ${money(sumP(p, 'LGERS'))}. The whole plan had 85.68% of the money it needs for promised pensions.` },
  md: { key: 'md_srps', asOf: '2025-06-30', url: 'https://sra.maryland.gov/wp-content/uploads/2026/04/msrps-schedule_of_contr.-net_pension_liability_sch-ye06-30-2018_finalsigned_0.pdf', page: 'https://sra.maryland.gov/employers/gasb-no-68-maryland-state-retirement-and-pension-system/', agency: 'Maryland State Retirement and Pension System', title: 'Audited schedule of employer contributions and net pension liability, June 30, 2025',
    note: (c, p) => `This county has workers in the state retirement system, shared by many public employers. Its own audited report lists each one. On June 30, 2025, ${c.name}’s share of the shortfall was ${money(sumP(p, ''))}${p.length > 1 ? `, adding up its ${p.length} lines` : ''}. The whole system had 74.02% of the money it needs for promised pensions. Any separate county plan is not counted here.` },
  nj: { key: 'nj_dpb', asOf: '2025-06-30', url: 'https://nj.gov/treasury/pensions/documents/financial/gasb/gasb68-pers26.pdf', page: 'https://nj.gov/treasury/pensions/documents/financial/gasb/gasb68-pers26.pdf', agency: 'New Jersey Division of Pensions and Benefits', title: 'Audited schedules of employer allocations and pension amounts, June 30, 2025',
    note: (c, p) => `County workers are in state-run pension plans, shared by many public employers. The state’s own audited reports list each one. On June 30, 2025, ${c.name}’s share of the shortfall was ${money(sumP(p, 'PERS'))} in the public employees’ plan and ${money(sumP(p, 'PFRS'))} in the police and fire plan, which has its own report. County boards listed on their own lines are not counted here.` },
  mn: { key: 'mn_pera', asOf: '2025-06-30', url: 'https://www.mnpera.org/sites/default/files/2025-gasb-68-audit-opinion.pdf', page: 'https://www.mnpera.org/finance/gasb-68-toolkit', agency: 'Public Employees Retirement Association of Minnesota', title: 'Audited schedules of employer allocations and pension amounts, June 30, 2025',
    note: (c, p) => { const j = sumP(p, 'PERA Correctional'); return `County workers are in state-run pension plans, shared by many public employers. The system’s own audited report lists each one. On June 30, 2025, ${c.name}’s share of the shortfall was ${money(sumP(p, 'PERA General'))} in the general plan and ${money(sumP(p, 'PERA Police'))} in the police and fire plan.${j < 0 ? ` The plan for jail workers had more than it needs, and the county’s share of that extra was ${money(-j)}.` : ''} The general plan had 90.8% of the money it needs, and the police and fire plan had 91.8%.`; } },
  ne: { key: 'ne_apa', asOf: '2025-12-31', url: 'https://auditors.nebraska.gov/APA_Reports/2026/SA852-09182026-January_1_2025_through_December_31_2025_County_Employees_Retirement_Plan_Employer_GASB_68_Schedules_Audit_Report.pdf', page: 'https://npers.ne.gov/SelfService/public/howto/publications/GASB.jsp', agency: 'Nebraska Auditor of Public Accounts', title: 'County Employees Retirement Plan: audited employer schedules, December 31, 2025',
    note: (c, p) => `County workers are in a state-run retirement plan shared by most Nebraska counties. The State Auditor’s report on it lists each one. On December 31, 2025, the plan had 112.03% of the money it needs for promised pensions, and ${c.name}’s share of the extra was ${money(-p[0].amount)}.` },
  wa: { key: 'wa_drs', asOf: '2026-06-30', url: 'https://www.drs.wa.gov/wp-content/uploads/2026/10/2026-PEFI-Document-102226.pdf', page: 'https://www.drs.wa.gov/employer/ch15/', agency: 'Washington State Department of Retirement Systems', title: 'Participating Employer Financial Information, June 30, 2026',
    note: (c, p) => `County workers are in state-run pension plans, shared by many public employers. The state’s own report lists each one’s share. On June 30, 2026, the older main plan had 95.84% of the money it needs, and ${c.name}’s share of that shortfall was about ${money(Math.round(sumP(p, 'PERS Plan 1') / 1000) * 1000)}. The newer main plan had 112.16%, and the county’s share of the extra was about ${money(Math.round(-sumP(p, 'PERS Plan 2/3') / 1000) * 1000)}. We worked out the dollars from the printed shares.` },
  or: { key: 'or_pers', asOf: '2025-06-30', url: 'https://www.oregon.gov/pers/emp/Documents/GASB/2025/Oregon_Public_Employees_Retirement_System-GASB_68-FYE_6-30-2025.pdf', page: 'https://www.oregon.gov/pers/emp/pages/gasb.aspx', agency: 'Oregon Public Employees Retirement System', title: 'Audited schedules of employer allocations and pension amounts, June 30, 2025',
    note: (c, p) => `County workers are in the state retirement system, shared by many public employers. Its own audited report lists each one. On June 30, 2025, ${c.name}’s share of the shortfall was ${money(p[0].amount)}. Extra money an employer has paid in early can make its share smaller. The whole system had 79.9% of the money it needs for promised pensions.` },
  nv: { key: 'nv_pers', asOf: '2025-06-30', url: 'https://www.nvpers.org/sites/default/files/2026-07/GASB%2068%20FY25%20AUDIT%20REPORT%20-%20FINAL.pdf', page: 'https://www.nvpers.org/sites/default/files/2026-07/GASB%2068%20FY25%20AUDIT%20REPORT%20-%20FINAL.pdf', agency: 'Public Employees’ Retirement System of Nevada', title: 'Audited schedules of employer allocations and pension amounts, June 30, 2025',
    note: (c, p) => `${/City/.test(c.name) ? 'City' : 'County'} workers are in the state retirement system, shared by many public employers. Its own audited report lists each one. On June 30, 2025, ${c.name}’s share of the shortfall was ${money(p[0].amount)}. ${c.geoid === '32003' ? 'The Las Vegas police department and the county hospital are listed on their own lines and are not counted here.' : 'Hospitals and other boards listed on their own lines are not counted here.'}` },
  wy: { key: 'wy_wrs', asOf: '2025-12-31', url: 'https://retirement.wyo.gov/wp-content/uploads/6-23-2026-GASB.pdf', page: 'https://retirement.wyo.gov/About/Reports/', agency: 'Wyoming Retirement System', title: 'Audited schedules of employer allocations, December 31, 2025',
    note: (c, p) => { const k = (n) => money(Math.round(sumP(p, n) / 1000) * 1000), g = sumP(p, 'Public Employee'); return `County workers are in the state retirement system, shared by many public employers. Its own audited report lists each one’s share. On December 31, 2025, ${c.name}’s share of the shortfall was about ${g ? `${k('Public Employee')} in the public employee plan and ${k('Law Enforcement')} in the law enforcement plan` : `${k('Law Enforcement')} in the law enforcement plan, the only one that lists it`}. We worked out the dollars from the printed shares. The public employee plan had 91.08% of the money it needs, and the law enforcement plan had 96.16%.`; } },
  me: { key: 'me_pers', asOf: '2025-06-30', url: 'https://www.mainepers.org/wp-content/uploads/pdfs/GASB-68-reports/2025/FY25-GASB-68-Report_Final.pdf', page: 'https://www.mainepers.org/reports/gasb-reports-2/', agency: 'Maine Public Employees Retirement System', title: 'Audited schedules for the plan shared by local governments, June 30, 2025',
    note: (c, p) => `County workers are in a state-run plan shared by many local governments. Its own audited report lists each one. On June 30, 2025, ${c.name}’s share of the shortfall was ${money(sumP(p, ''))}${p.length > 1 ? ', counting its sheriff’s office' : ''}. The whole plan had 93.0% of the money it needs for promised pensions.` },
  nh: { key: 'nh_nhrs', asOf: '2025-06-30', url: 'https://www.nhrs.org/docs/default-source/gasb/final-gasb-68-audit-report-fy-2025-(002).pdf?sfvrsn=5b9a13b4_1', page: 'https://www.nhrs.org/employers/employer-resources/gasb/gasb-reports', agency: 'New Hampshire Retirement System', title: 'Audited schedules of employer allocations and pension amounts, June 30, 2025',
    note: (c, p) => `County workers are in the state retirement system, shared by many public employers. Its own audited report lists each one. On June 30, 2025, ${c.name}’s share of the shortfall was ${money(sumP(p, ''))}${p.length > 1 ? `, adding up its ${p.length} lines` : ''}.` },
};
const sumP = (p, k) => p.filter((x) => x.plan.startsWith(k)).reduce((a, x) => a + (x.amount || 0), 0);
function schedule(st) {
  const S = SCHED[st]; const rows = JSON.parse(fs.readFileSync(path.join(path.dirname(OUT), 'pension-schedules.json'), 'utf8')).states[st.toUpperCase()];
  const out = {}; const missing = [];
  for (const c of COUNTIES.filter((x) => x.st === st.toUpperCase())) {
    const r = rows.find((x) => x.geoid === c.geoid); if (!r) { missing.push(c.name); continue; }
    out[c.geoid] = { pensions: { v: 'yes', source: S.key, url: `${S.url}#page=${r.parts[0].page}`, note: S.note(c, r.parts) } };
  }
  return { key: S.key, out, unmatched: rows.filter((r) => !out[r.geoid]).map((r) => r.geoid), missing, warnings: [], summary: { counties: Object.keys(out).length },
    source: { agency: S.agency, title: S.title, as_of: S.asOf, source_page: S.page, data: S.url, scope: 'One plan shared by many public employers. Shows the main county government’s share. Offices listed on their own lines and any separate local plan are not included.' } };
}

// Alabama: the Examiners of Public Accounts print every county's yearly totals in one report.
// Rows are kept in data/national/alabama-fiscal-2025.json (each checked against the county's own page).
function alabama() {
  const URL = 'https://alaleg.gov/files/pdf/eopa/special_reports/Fiscal%20Statements%20All%20Counties%202.pdf';
  const A = JSON.parse(fs.readFileSync(path.join(path.dirname(OUT), 'alabama-fiscal-2025.json'), 'utf8')).counties; const out = {}; const missing = [];
  for (const c of COUNTIES.filter((x) => x.st === 'AL')) {
    const r = A[c.geoid], o = {}; const url = `${URL}#page=${r.page}`;
    if (r.spent) o.actual = { v: 'partly', source: 'al_eopa', url, note: `A state report shows ${c.name} spent ${money(r.spent)} in the year that ended September 30, 2025. It splits that by type of fund, not by office. The state had not audited these numbers yet.` };
    const t = r.debt[4]; // four counties show a dash; an unaudited dash is not proof of no debt, so they are left out
    if (t) {
      const parts = ['in bonds and warrants', 'in lease-purchase contracts', 'in short-term loans', 'in other debt'].map((n, i) => [r.debt[i], n]).filter((x) => x[0]).map((x) => `${money(x[0])} ${x[1]}`);
      const list = parts.length > 1 ? parts.slice(0, -1).join(', ') + ' and ' + parts[parts.length - 1] : 'all of it ' + parts[0].replace(/^\S+ /, '');
      o.debt = { v: 'partly', source: 'al_eopa', url, note: `A state report shows ${c.name} owed ${money(t)} on September 30, 2025${parts.length > 1 ? ': ' : ', '}${list}. It does not show the payments due in later years. The state had not audited these numbers yet.` };
    }
    if (Object.keys(o).length) out[c.geoid] = o; else missing.push(c.name);
  }
  return { key: 'al_eopa', out, unmatched: [], missing, warnings: [], summary: { counties: Object.keys(out).length },
    source: { agency: 'Alabama Department of Examiners of Public Accounts', title: 'Fiscal Statements for All Counties, 2024-2025 fiscal year (unaudited)', as_of: '2025-09-30', source_page: URL, data: URL, scope: 'Total spending by type of fund and debt by type for each county commission. Not audited. Counties marked N/A, and counties whose debt is only a dash, are left out.' } };
}

// South Carolina: the Revenue and Fiscal Affairs Office workbook (money in and out) and the State Treasurer's debt report.
// Rows are kept in data/national/south-carolina-fiscal-2025.json (sums checked for every county).
function southCarolina() {
  const RFA = 'https://rfa.sc.gov/media/10577', TR = 'https://treasurer.sc.gov/media/pc3lwahw/local-government-debt-report-fy2025-31226.pdf';
  const A = JSON.parse(fs.readFileSync(path.join(path.dirname(OUT), 'south-carolina-fiscal-2025.json'), 'utf8')).counties; const out = {}; const missing = [];
  for (const c of COUNTIES.filter((x) => x.st === 'SC')) {
    const r = A[c.geoid], o = {};
    if (r.spent) {
      o.actual = { v: 'partly', source: 'sc_state', url: RFA, note: `The state's 2025 Local Government Finance Report shows the county government spent ${money(r.spent)} in fiscal year 2025, split by purpose, such as ${money(r.safety)} for public safety. The state says this report does not replace an audit and leaves out some items.` };
      o.revenue = { v: 'partly', source: 'sc_state', url: RFA, note: `The state's 2025 Local Government Finance Report shows ${money(r.rev)} coming in for the county government in fiscal year 2025, by source, such as ${money(r.ptax)} in current property taxes${r.lost ? ` and ${money(r.lost)} in local option sales tax` : ''}. State grants, federal money and service charges are each one total, not listed one by one.` };
      o.open_data = { v: 'yes', source: 'sc_state', url: RFA, note: `A state office posts a free Excel file with a page for ${c.name}. It lists the county government's money in and money out by type for each year through fiscal year 2025.` };
    } else missing.push(c.name);
    if (r.debt) { // a zero total is left out: the table does not say whether it means no debt or no report
      const p = [[r.go, 'general obligation debt'], [r.revd, 'revenue debt']].filter((x) => x[0]);
      o.debt = { v: 'partly', source: 'sc_state', url: `${TR}#page=${r.dpage}`, note: `The State Treasurer's report shows the county owed ${money(r.debt)} on June 30, 2025${p.length > 1 ? `: ${money(p[0][0])} in ${p[0][1]} and ${money(p[1][0])} in ${p[1][1]}` : `, all of it ${p[0][1]}`}. It gives totals only, not each bond, who holds it or the yearly payments. The report is built from what local governments send in, so it can miss some debt.` };
    }
    if (Object.keys(o).length) out[c.geoid] = o;
  }
  return { key: 'sc_state', out, unmatched: [], missing, warnings: [], summary: { counties: Object.keys(out).length },
    source: { agency: 'South Carolina Revenue and Fiscal Affairs Office; South Carolina State Treasurer', title: 'Local Government Finance Report, fiscal 2025 (as of December 10, 2026); Local Government Debt Report, fiscal 2025', as_of: '2025-06-30', source_page: RFA, data: RFA, debt_data: TR, scope: 'Money in and out for each county government, by type, and total debt by type. Allendale and Williamsburg did not file their fiscal 2025 money report with the state.' } };
}

// Kansas, Iowa and Nevada: one state report lists what each county owes, by type (rows in data/national/state-debt-2026.json).
const DEBT3 = {
  ks: { key: 'ks_treasurer', asOf: '2026-06-30', on: 'June 30, 2026', who: 'The Kansas State Treasurer’s yearly report', url: 'https://www.kansasstatetreasurer.ks.gov/assets/files/BondInd2026.pdf', page: 'https://www.kansasstatetreasurer.ks.gov/bonds.html', listed: true, agency: 'Kansas State Treasurer', title: 'Summary of Bonds, Temporary Notes, and No Fund Warrants of Kansas Municipalities by County, June 30, 2026',
    names: { 'General obligation bonds': 'general obligation bonds', 'Road and bridge': 'road and bridge bonds' }, tail: 'This part of the report isn’t meant to cover revenue bonds, short-term notes or leases, but a county can list one here by mistake. It does not list each bond or the payments due in later years. County clerks sent in the numbers, and the state does not vouch for them.' },
  ia: { key: 'ia_treasurer', asOf: '2025-06-30', on: 'June 30, 2025', who: 'The Iowa State Treasurer’s yearly report', url: 'https://www.iowatreasurer.gov/media/cms/2025_Outstanding_Obligations_Summar_D16BDB2CBF82C.pdf', page: 'https://www.iowatreasurer.gov/for-governments/outstanding-obligations-report/download-reports', agency: 'Iowa State Treasurer', title: '2025 Outstanding Obligations Detail',
    names: { 'Short-term or anticipatory': 'short-term debt', 'All other issues': 'longer-term debt' }, tail: 'It counts bonds, notes and leases. It gives totals only, not each bond, who holds it or the payments due in later years.' },
  nv: { key: 'nv_taxation', asOf: '2026-06-30', on: 'June 30, 2026', who: 'The Nevada Department of Taxation’s yearly report', url: 'https://tax.nv.gov/wp-content/uploads/2026/09/FY-2025-26-INDEBTEDNESS-REPORT.pdf', page: 'https://tax.nv.gov/news-publications/local-government-finance-publications/', agency: 'Nevada Department of Taxation', title: 'Annual Local Government Indebtedness, June 30, 2026',
    names: { 'General obligation': 'general obligation debt', 'General obligation, revenue supported': 'general obligation debt paid from fees and other income', 'General obligation, special assessments': 'general obligation debt paid by special assessments', 'Medium-term financing': 'medium-term loans', 'Revenue bonds': 'revenue bonds', 'Special assessments': 'special assessment debt', 'Federal program loans': 'federal loans', 'Interim and other debt': 'other debt' }, tail: 'It gives totals by type, not each bond or who holds it. Districts with their own lines are not counted here.' },
};
function debt3(st) {
  const S = DEBT3[st], A = JSON.parse(fs.readFileSync(path.join(path.dirname(OUT), 'state-debt-2026.json'), 'utf8')).counties; const out = {}, missing = [];
  for (const c of COUNTIES.filter((x) => x.st === st.toUpperCase())) {
    const r = A[c.geoid]; if (!r) { missing.push(c.name); continue; }
    const p = Object.entries(r.parts).sort((a, b) => b[1] - a[1]).map(([k, v]) => [money(v), S.names[k]]);
    const list = p.length === 1 ? `, all of it ${p[0][1]}` : ': ' + p.slice(0, -1).map((x) => `${x[0]} in ${x[1]}`).join(', ') + ` and ${p[p.length - 1][0]} in ${p[p.length - 1][1]}`;
    out[c.geoid] = { debt: { v: 'partly', source: S.key, url: `${S.url}#page=${r.page}`, note: `${S.who} shows ${c.name} owed ${money(r.debt)} on ${S.on}${S.listed ? (p.length === 1 ? list.replace('all of it', 'all of it listed as') : list.replace(':', ', listed as')) : list}.${r.next ? ` About ${money(r.next)} in payments is due in the year that ends June 30, 2027.` : ''} ${S.tail}` } };
  }
  return { key: S.key, out, unmatched: [], missing, warnings: [], summary: { counties: Object.keys(out).length }, source: { agency: S.agency, title: S.title, as_of: S.asOf, source_page: S.page, data: S.url, scope: 'Totals by type for each county government. Counties with a dash or zero are left out.' } };
}

// North Carolina: the State Treasurer's report tool lists all 100 counties and offers each one's yearly figures as an Excel file.
function ncOpenData() {
  const URL = 'https://logos.nctreasurer.gov/Reporting/Report/External?applicationCode=AFIR'; const out = {};
  for (const c of COUNTIES.filter((x) => x.st === 'NC')) out[c.geoid] = { open_data: { v: 'yes', source: 'nc_afir', url: URL, note: `The North Carolina state treasurer’s report tool lists ${c.name} and offers its yearly money figures as an Excel file. It needs no sign-in.` } };
  return { key: 'nc_afir', out, unmatched: [], missing: [], warnings: [], summary: { counties: Object.keys(out).length }, source: { agency: 'North Carolina Department of State Treasurer', title: 'County and municipal annual financial information reports (report tool)', as_of: '2026-12-24', source_page: URL, data: URL, scope: 'All 100 counties were in the tool’s list when checked.' } };
}

// Indiana: the state's download files hold what each county spent in 2025 (General fund) and what it owed (rows in data/national/indiana-fiscal-2025.json).
function indianaFiscal() {
  const URL = 'https://gateway.ifionline.org/public/download.aspx';
  const A = JSON.parse(fs.readFileSync(path.join(path.dirname(OUT), 'indiana-fiscal-2025.json'), 'utf8')).counties; const out = {}, missing = [];
  for (const c of COUNTIES.filter((x) => x.st === 'IN')) {
    const r = A[c.geoid]; if (!r) { missing.push(c.name); continue; }
    const o = out[c.geoid] = {}, a = r.actual, d = r.debt;
    if (a) {
      const split = (a.none || 0) < a.spent * 0.9;
      o.actual = { v: 'yes', source: 'in_gateway', url: URL, note: `The report ${c.name} sent the state for 2025 shows what was really spent, by fund${split ? ', office' : ''} and kind of cost. The General fund spent ${money(a.spent)}, including ${money(a.pay)} on pay and benefits.${split && a.sheriff ? ` The sheriff’s office shows ${money(a.sheriff)}${a.jail ? `, and the jail shows ${money(a.jail)}` : ''}.` : ''}${a.moved ? ` Another ${money(a.moved)} was moved to other funds or listed as other payments, and is not counted here.` : ''}${split ? '' : ' It does not split the money by office.'} To see it, choose Annual Financial Reports, Disbursements by Fund and Department, County and 2025.` };
    }
    if (d) o.debt = { v: 'partly', source: 'in_gateway', url: URL, note: `The report ${c.name} sent the state for 2025 lists ${d.n === 1 ? 'one debt' : d.n + ' debts'} with ${money(d.owed)} still owed at the end of the year${d.due ? `, ${d.due === d.owed ? 'all of it' : 'including ' + money(d.due)} due within a year` : ''}. It does not show the payments due in later years. The county sent in these numbers, and the list may not have every debt. To see it, choose Annual Financial Reports, Debt, County and 2025.` };
  }
  return { key: 'in_gateway', out, unmatched: [], missing, warnings: [], summary: { counties: Object.keys(out).length }, source: { agency: 'Indiana Gateway for Government Units', title: 'Annual Financial Report download files, 2025 (Disbursements by Fund and Department; Debt)', as_of: '2025-12-31', source_page: URL, data: URL, scope: 'General fund spending and debts as each county reported them. Marion and Lawrence are left out of spending; so is Brown, which gives no breakdown. Marion and Floyd are left out of debt.' } };
}

async function main() {
  const which = (args.shift() || '').toLowerCase();
  let res;
  if (which === 'tx') res = await texas();
  else if (which === 'ca') res = await california();
  else if (which === 'ca-debt') res = await californiaDebt();
  else if (which === 'wa') res = await washington();
  else if (which === 'ny') res = await newYork();
  else if (which === 'tn') res = await tennessee();
  else if (which === 'mn') res = await minnesota();
  else if (which === 'wi') res = await wisconsin();
  else if (which === 'mi') res = await michigan();
  else if (which === 'va') res = await virginia();
  else if (which === 'ga') res = await georgia();
  else if (which === 'nc') res = await northCarolina();
  else if (which === 'ar') { if (!args.length) throw new Error('ar needs a saved copy of the APERS employer schedules PDF'); res = arkansas(path.resolve(args[0])); }
  else if (which === 'ok') { if (!args.length) throw new Error('ok needs a saved copy of the OPERS employer schedule PDF'); res = oklahoma(path.resolve(args[0])); }
  else if (/^pen-/.test(which) && SCHED[which.slice(4)]) res = schedule(which.slice(4)); // e.g. pen-ky
  else if (/^debt-(ks|ia|nv)$/.test(which)) res = debt3(which.slice(5));
  else if (which === 'nc-open') res = ncOpenData();
  else if (which === 'in-fiscal') res = indianaFiscal();
  else if (which === 'al') res = alabama();
  else if (which === 'sc') res = southCarolina();
  else if (which === 'il') { if (!args.length) throw new Error('il needs one or more dataYYYY.accdb files, newest first'); res = illinois(args); }
  else { console.error('Usage: node pipeline/state-debt-pensions.js tx | ca | ca-debt | wa | ny | tn | mn | wi | mi | va | ga | nc | ar <schedules.pdf> | ok <schedule.pdf> | al | sc | in-fiscal | nc-open | debt-ks | debt-ia | debt-nv | pen-ky (or any state in SCHED) | il <dataYYYY.accdb…> [--cache dir]'); process.exit(1); }

  const prev = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, 'utf8')) : { sources: {}, counties: {} };
  // Drop this source's old entries.
  for (const [g, e] of Object.entries(prev.counties)) {
    for (const k of ['actual', 'revenue', 'open_data', 'debt', 'pensions']) if (e[k] && e[k].source === res.key) delete e[k];
    if (!Object.keys(e).length) delete prev.counties[g];
  }
  // 'Yes' for debt needs the yearly payments ahead (as Texas and North Carolina show).
  // These sources list each debt but not future payments, so they are 'partly' unless the county owes nothing.
  const NOSCHED = ['wa_sao', 'ca_sco', 'ga_dca'];
  const ZERO = /\b(lists|reported|shows) no\b|no debt left|no bonds or loans|owed nothing/i;
  if (NOSCHED.includes(res.key)) for (const e of Object.values(res.out)) { const d = e.debt; if (d && d.v === 'yes' && !ZERO.test(d.note)) { d.v = 'partly'; if (!/later years/.test(d.note)) d.note += ' It does not show the payments due in later years.'; } }
  // A county that lists no debt on a form it fills in itself is not proof of no debt: the
  // section may just be blank. (Lowndes GA listed none; its 2025 audit shows $47.3 million.)
  const SELF = ['ga_dca', 'il_comptroller', 'mi_treasury', 'wi_dor', 'ny_osc', 'mn_osa'];
  if (SELF.includes(res.key)) for (const e of Object.values(res.out)) { const d = e.debt; if (d && d.v === 'yes' && /\b(lists|reported) no (?!debt left)|had no debt/i.test(d.note)) { d.v = 'partly'; d.note += ' The county fills in that report itself, and we have not checked it against the county’s audit.'; } }
  const rank = { yes: 2, partly: 1 };
  for (const [g, e] of Object.entries(res.out)) {
    const cur = prev.counties[g] || (prev.counties[g] = {});
    for (const k of ['actual', 'revenue', 'open_data', 'debt', 'pensions']) {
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
// - North Carolina LGC: the LGC-129 annual debt payment notices PDF is used
//   (nc). Its Bond Link Information workbook links per-unit ledgers but the
//   links do not survive outside Excel; not used. California CDIAC DebtWatch:
//   a JavaScript app with no plain download found yet; the State Controller's
//   FTR debt schedules are used instead (ca-debt).
// - Florida: neither EDR's county pages nor DFS publish a county debt download;
//   the Division of Bond Finance collects bond filings but posts no bulk file.
//   Not used.
// - Pennsylvania DCED county AFR: the statewide report is an ASP.NET report
//   viewer with no plain download; not used yet.
// - San Francisco files with the cities, not in the Counties FTR, so ca-debt
//   leaves it out. NC counties with no LGC-approved debt are not in the notices
//   and are left unchecked rather than marked zero.
