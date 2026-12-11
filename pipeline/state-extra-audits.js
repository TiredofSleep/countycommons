// Build data/national/extra-audits.json: the transparency-meter item `audit` (the county's latest
// independent audit is posted) from state agencies that post every county's audit.
//
// Usage:
//   node pipeline/state-extra-audits.js [--cache <dir>]
//     --cache <dir>  keep downloaded pages here (default: OS temp folder).
//                    Re-runs read from the cache, so they are fast and make no new requests.
//
// Output: { generated, sources: { key: { agency, title, as_of, source_page } },
//           counties: { geoid: { audit: { v, note, url } } } }
//
// Sources:
//   IA  Iowa Auditor of State, audit report search (county financial statement audits).
//   NE  Nebraska Auditor of Public Accounts, audit/waiver search (APA audits and CPA audits filed).
//   IN  Indiana State Board of Accounts, audit report search (an "examination" counts as partly).
//   VA  Virginia Auditor of Public Accounts, local government annual financial reports (counties and cities).
//   KS  Kansas Department of Administration, Municipal Services, municipal audits filed (counties).
//   IL  Illinois Comptroller, Local Government Warehouse (audits filed with the annual financial report).
//   SD  South Dakota Department of Legislative Audit, county audit reports.
//   AZ  Arizona Auditor General, county reports (a county that has not filed its audits gets "no").
//   FL  Florida Auditor General, county audit reports filed with it.
//   MN  Minnesota Office of the State Auditor, audit reports (county financial statements).
//
// Rules (same as pipeline/state-extra-weak.js):
//   Only counties with no audit yet: not in data/national/audits-fac.json (federal single audits),
//   not already answered by another data/national/extra-*.json file or a hand check.
//   Only fiscal 2023 or later, and only an audit seen in that county's own listing at the source.
//   A narrower state review (an examination or agreed-upon procedures) is "partly", and the note says so.
//
// Every run rebuilds the whole file from the cache plus any new downloads.
// If a site blocks a request (403, 429, bot check), the script stops that source and says so;
// it never retries another way.
//
// Checked and not used (2026-12-11):
//   GA  Dept. of Audits and Accounts shows filing status only in a Power BI dashboard; no audit files posted.
//   ND  State Auditor's report search is Power BI only.
//   AL  Examiners of Public Accounts report table: its data service answered 403.
//   MS  Office of the State Auditor answered 403.
//   MI  Treasury's local government pages answered 403.
//   TN  Comptroller's report search runs through an outside search service; not used (3 counties).
//   MT  Local Government Services posts audits only in a Salesforce portal (not a government web address).
//   TX  No state agency posts county audits (they are done by private firms and posted by each county).
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'data', 'national', 'extra-audits.json');
const NAT = path.join(ROOT, 'data', 'national');
const COUNTIES = require(path.join(NAT, 'counties.json')).counties;
const readJSON = (f) => { try { return JSON.parse(fs.readFileSync(path.join(NAT, f), 'utf8')); } catch { return null; } };
const FAC = (readJSON('audits-fac.json') || {}).counties || {};
// Audits already answered elsewhere (other statewide batches and hand checks of county websites).
const HAVE = new Set();
for (const f of ['extra-ky-sd.json', 'extra-weak.json']) {
  const d = readJSON(f);
  for (const [g, o] of Object.entries((d && d.counties) || {})) if (o && o.audit) HAVE.add(g);
}
for (const [g, o] of Object.entries(((readJSON('transparency-checks.json') || {}).counties) || {})) if (o && o.items && o.items.audit) HAVE.add(g);

const args = process.argv.slice(2);
const opt = (k) => { const i = args.indexOf(k); if (i < 0) return null; const v = args[i + 1]; args.splice(i, 2); return v; };
const CACHE = opt('--cache') || path.join(os.tmpdir(), 'extra-audits-cache');
fs.mkdirSync(CACHE, { recursive: true });
const TODAY = new Date().toISOString().slice(0, 10);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

// ---------- fetching (cached, plain requests, stop on any block) ----------

const cacheFile = (key, ext = '') => {
  const s = key.replace(/^https?:\/\//, '').replace(/[^a-z0-9._-]+/gi, '_');
  const name = s.length <= 180 ? s : s.slice(0, 120) + '_' + require('crypto').createHash('sha1').update(key).digest('hex').slice(0, 12);
  return path.join(CACHE, name + ext);
};

class Blocked extends Error {}

function checkBlock(r, url, head) {
  if (r.status === 403 || r.status === 429) throw new Blocked(`blocked (${r.status}) at ${url}`);
  if (head && /_Incapsula_Resource|cf-chl|challenge-platform|captcha/i.test(head)) throw new Blocked(`bot check at ${url}`);
}

// GET, or POST with a form body (string) or a JSON body (object). Cached by URL + body.
async function get(url, { json = false, body = null, headers = {} } = {}) {
  const raw = body == null ? null : typeof body === 'string' ? body : JSON.stringify(body);
  const f = cacheFile(url + (raw ? '?' + raw : ''));
  if (fs.existsSync(f)) { const s = fs.readFileSync(f, 'utf8'); return json ? JSON.parse(s) : s; }
  const ct = raw == null ? {} : { 'Content-Type': typeof body === 'string' ? 'application/x-www-form-urlencoded' : 'application/json' };
  const r = await fetch(url, { method: raw == null ? 'GET' : 'POST', body: raw, headers: { ...ct, ...headers } });
  const s = await r.text();
  checkBlock(r, url, s.slice(0, 3000));
  if (!r.ok) throw new Error(`HTTP ${r.status} at ${url}`);
  fs.writeFileSync(f, s);
  await sleep(300);
  return json ? JSON.parse(s) : s;
}

// Does a document link answer (first bytes only)? Cached per URL.
async function reachable(url) {
  const f = cacheFile(url, '.ok');
  if (fs.existsSync(f)) return fs.readFileSync(f, 'utf8') === '1';
  const r = await fetch(url, { headers: { Range: 'bytes=0-1023' } });
  await r.arrayBuffer();
  checkBlock(r, url, '');
  const ok = r.status === 200 || r.status === 206;
  fs.writeFileSync(f, ok ? '1' : '0');
  await sleep(200);
  return ok;
}

const unent = (s) => String(s).replace(/&amp;/g, '&').replace(/&#39;|&#039;|&rsquo;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ');
const strip = (s) => unent(String(s).replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();

// ---------- counties ----------

const normName = (s) => String(s).toLowerCase().replace(/Ã±|ñ/g, 'n').replace(/\bsaint\b/g, 'st').replace(/\b(county|parish)\b/g, '').replace(/[^a-z]/g, '');
function countiesOf(st) { return COUNTIES.filter((c) => c.st === st); }
const short = (c) => c.name.replace(/Ã±/g, 'ñ').replace(/ (County|Parish)$/, '');
const display = (c) => c.name.replace(/Ã±/g, 'ñ');
const needsAudit = (c) => !FAC[c.geoid] && !HAVE.has(c.geoid);
const need = (st) => countiesOf(st).filter(needsAudit);

// ---------- output ----------

const out = { generated: TODAY, sources: {}, counties: {} };
const counts = {};
function put(c, v, note, url) {
  if (!/^https:\/\//.test(url)) throw new Error(`url must be https: ${url}`);
  (out.counties[c.geoid] ||= {}).audit = { v, note, url };
  const k = `${c.st} ${v}`;
  counts[k] = (counts[k] || 0) + 1;
}
const skipped = [];
const skip = (c, why) => skipped.push(`${c.st} ${display(c)}: ${why}`);

const yearEnding = (m, d, y) => `the year ending ${MONTHS[m - 1]} ${+d}, ${y}`;

// ---------- IA: Auditor of State ----------

async function ia() {
  const base = 'https://www.auditor.iowa.gov/reports/audit-reports';
  out.sources.ia_aos = { agency: 'Iowa Auditor of State', title: 'Audit report search: county financial statement audits', as_of: TODAY, source_page: base };
  // County (EntityTypeID 25) financial statement audits (CategoryID 34), newest release first.
  const rows = [];
  for (let page = 1; page <= 60; page++) {
    const s = await get(`${base}?page=${page}&items=25&keyword=&EntityTypeID=25&CategoryID=34&ReleaseDate=&ReleaseDateTo=&ReportPeriodEnding=&ReportPeriodEndingTo=&FirmID=`);
    const got = [...s.matchAll(/<tr class="(?:odd|even)">([\s\S]*?)<\/tr>/g)].map((m) => {
      const td = [...m[1].matchAll(/<td>([\s\S]*?)<\/td>/g)].map((x) => strip(x[1]));
      const href = (m[1].match(/href="(\/reports\/file\/[^"]+\.pdf)"/) || [])[1];
      return { name: td[0], type: td[1], cat: td[2], released: td[3], period: td[4], firm: td[5], href };
    }).filter((r) => r.href);
    rows.push(...got);
    // Stop once a whole page was released before mid-2023 (fiscal 2023 audits come out after that).
    if (!got.length || got.every((r) => +r.released.slice(-4) < 2023 || (+r.released.slice(-4) === 2023 && +r.released.slice(0, 2) < 7))) break;
  }
  for (const c of need('IA')) {
    const mine = rows.filter((r) => normName(r.name) === normName(short(c)) && / County$/.test(r.name) && r.cat === 'Financial Statement')
      .map((r) => { const [m, d, y] = r.period.split('/').map(Number); return { ...r, m, d, y }; })
      .sort((a, b) => b.y - a.y || b.m - a.m);
    const r = mine[0];
    if (!r || r.y < 2023) { skip(c, r ? `latest audit is fiscal ${r.y}` : 'no county audit in the list'); continue; }
    const url = 'https://www.auditor.iowa.gov' + r.href;
    if (!(await reachable(url))) { skip(c, `report ${r.href} does not open`); continue; }
    const by = /Auditor of State/i.test(r.firm) ? 'done by the Auditor of State' : `done by ${r.firm.replace(/\.$/, '')}`;
    put(c, 'yes', `The Iowa Auditor of State posts the county’s audit for ${yearEnding(r.m, r.d, r.y)}, ${by}.`, url);
  }
}

// ---------- NE: Auditor of Public Accounts ----------

async function ne() {
  const url = 'https://www.nebraska.gov/auditor/reports/index.cgi';
  out.sources.ne_apa_audits = { agency: 'Nebraska Auditor of Public Accounts', title: 'Audit and waiver search: counties (audits by the Auditor and audits filed by CPA firms)', as_of: TODAY, source_page: url + '?audit=1' };
  const body = 'type=audit&csv=0&subtype=Counties&year=2026&year=2025&year=2024&year=2023&name=';
  const s = await get(url, { body });
  const t = (s.match(/<table[\s\S]*?<\/table>/) || [''])[0];
  // The results table is turned on its side: one row per field, one column per filing.
  const field = {};
  for (const m of t.matchAll(/<tr>([\s\S]*?)<\/tr>/g)) {
    const h = (m[1].match(/<th>([\s\S]*?)<\/th>/) || [])[1];
    if (h) field[strip(h)] = [...m[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((x) => x[1]);
  }
  const n = (field['Name of Subdivision'] || []).length;
  if (!n) throw new Error('NE: no results table');
  const rows = [];
  for (let i = 0; i < n; i++) {
    rows.push({ name: strip(field['Name of Subdivision'][i]), fy: +strip(field['Data for Fiscal Year'][i]), kind: strip(field['Filing Type'][i]), href: (field['Link to Report if Available'][i].match(/href="([^"]+)"/) || [])[1] });
  }
  for (const c of need('NE')) {
    const mine = rows.filter((r) => r.name === display(c) && r.kind === 'Audit' && r.href && r.fy >= 2023).sort((a, b) => b.fy - a.fy);
    let done = false;
    for (const r of mine) {
      const link = r.href.replace(/^http:/, 'https:');
      if (!(await reachable(link))) continue;
      const who = /APA_Reports/.test(link) ? 'its audit of the county' : 'the county’s audit, filed by its outside auditor,';
      put(c, 'yes', `The Nebraska Auditor of Public Accounts posts ${who} for ${yearEnding(6, 30, r.fy)}.`, link);
      done = true;
      break;
    }
    if (!done) skip(c, 'no audit filed for fiscal 2023 or later that opens');
  }
}

// ---------- IN: State Board of Accounts ----------

async function inSboa() {
  const api = 'https://audit.sboa.in.gov:8090/filings/search';
  out.sources.in_sboa = { agency: 'Indiana State Board of Accounts', title: 'Audit report search: county audits and examinations', as_of: TODAY, source_page: 'https://audit.sboa.in.gov/' };
  const d = await get(api, { json: true, body: { unitTypes: ['county'], pageNumber: 1, pageSize: 5000, sortColumn: 'reportDate', sortDescending: true } });
  const rows = (d.results || []).map((r) => { const [m, dd, y] = String(r.endDate || '').split('-').map(Number); return { ...r, m, d: dd, y }; });
  const AUDIT = /^(FEDERAL SINGLE AUDIT|FEDERAL COMPLIANCE AUDIT|FEDERAL FINANCIAL AUDIT|NONFEDERAL FINANCIAL AUDIT|CPA AUDIT FINANCIAL; SBA REVW|PRIVATE EXAMINER AUDIT)$/;
  for (const c of need('IN')) {
    const mine = rows.filter((r) => r.unitName === `${short(c).toUpperCase()} COUNTY` && r.y >= 2023 && r.pdfLink);
    const pick = (a) => a.sort((x, y) => y.y - x.y || y.m - x.m)[0];
    const aud = pick(mine.filter((r) => AUDIT.test(r.auditType)));
    const exam = pick(mine.filter((r) => r.auditType === 'EXAMINATION'));
    // SBOA examines county offices separately from the county's financial audit, so an examination
    // counts (as partly) only when there is no full audit for fiscal 2023 or later.
    const r = aud || exam;
    if (!r) { skip(c, 'no county audit or examination for fiscal 2023 or later'); continue; }
    const url = r.pdfLink.replace(/^http:/, 'https:');
    if (!(await reachable(url))) { skip(c, `report ${r.reportNumber} does not open`); continue; }
    if (r === aud) {
      const what = /SINGLE/.test(r.auditType) ? 'financial and federal single audit' : /PRIVATE EXAMINER|CPA/.test(r.auditType) ? 'financial audit by an outside firm' : 'financial audit';
      put(c, 'yes', `The Indiana State Board of Accounts posts the county’s ${what} for ${yearEnding(r.m, r.d, r.y)} (report ${r.reportNumber}).`, url);
    } else {
      put(c, 'partly', `The Indiana State Board of Accounts posts its examination of the county for ${yearEnding(r.m, r.d, r.y)} (report ${r.reportNumber}). An examination is a narrower state review, not a full financial audit.`, url);
    }
  }
}

// ---------- VA: Auditor of Public Accounts ----------

async function va() {
  const site = 'https://www.apa.virginia.gov';
  const page = `${site}/local-government/reports?type=financial-reports`;
  out.sources.va_apa = { agency: 'Virginia Auditor of Public Accounts', title: 'Local government reports: annual financial reports (audited) of counties and cities', as_of: TODAY, source_page: page };
  // The report list is loaded by the page's own public list call; find its id in the page scripts.
  const html = await get(page);
  let action = null;
  for (const src of [...new Set([...html.matchAll(/src="(\/_next\/static\/chunks\/[^"]+\.js)"/g)].map((m) => m[1]))]) {
    const js = await get(site + src);
    const m = js.match(/createServerReference\)\("([0-9a-f]+)",[^)]*"getLocalGovernmentReports"\)/);
    if (m) { action = m[1]; break; }
  }
  if (!action) throw new Error('VA: report list call not found in page scripts');
  const s = await get(page, { body: '[]', headers: { 'Next-Action': action, Accept: 'text/x-component', 'Content-Type': 'text/plain;charset=UTF-8' } });
  const line = s.split('\n').find((l) => /^1:\[/.test(l));
  if (!line) throw new Error('VA: report list not in the answer');
  const rows = JSON.parse(line.slice(2)).filter((r) => r.Category === 19 && r.Title);
  for (const c of need('VA')) {
    const city = / city$/.test(c.name);
    const nm = c.name.replace(/ (County|city)$/, '');
    const re = new RegExp(`^(\\d{4}) Annual Financial Report for ${city ? 'City' : 'County'} of ${nm.replace(/[.]/g, '\\.')}( - Delayed)?$`);
    const mine = rows.map((r) => ({ r, m: r.Title.trim().match(re) })).filter((x) => x.m && +x.m[1] >= 2023)
      .sort((a, b) => b.m[1] - a.m[1] || b.r.id - a.r.id);
    let done = false;
    for (const { r, m } of mine) {
      const url = `${site}/local-government/reports/Financial-Reports/${r.id}`;
      const p = await get(url);
      if (!/aria-label="download [^"]*Annual Financial Report[^"]*">Full Report/.test(p)) continue;
      const whose = city ? 'city’s' : 'county’s';
      put(c, 'yes', `The Virginia Auditor of Public Accounts posts the ${whose} audited annual financial report for ${yearEnding(6, 30, m[1])}.`, url);
      done = true;
      break;
    }
    if (!done) skip(c, 'no annual financial report for fiscal 2023 or later with a file');
  }
}

// ---------- KS: Department of Administration, Municipal Services ----------

async function ks() {
  const site = 'https://admin.ks.gov';
  const top = `${site}/offices/accounts-reports/local-government/municipal-services/municipal-audits`;
  out.sources.ks_doa = { agency: 'Kansas Department of Administration, Municipal Services', title: 'Municipal audits filed: counties', as_of: TODAY, source_page: top };
  const cats = [...(await get(top)).matchAll(/href="([^"]*\/municipal-audits\/categories\/[0-9a-f]+)">Municipal Audits - FY (\d{4})</g)].map((m) => ({ href: m[1], fy: +m[2] })).filter((x) => x.fy >= 2023);
  const files = [];
  for (const cat of cats) {
    const s = await get(site + cat.href);
    const sub = s.match(new RegExp(`href="([^"]*/categories/[0-9a-f]+)">FY ${cat.fy} - Counties<`));
    if (!sub) continue;
    const list = await get(site + sub[1]);
    for (const m of list.matchAll(/<a href="(\/browse\/files\/[0-9a-f]+\/download)">([^<]+)<\/a>/g)) files.push({ href: m[1], title: unent(m[2]).trim(), fy: cat.fy });
  }
  if (!files.length) throw new Error('KS: no county audit files found');
  for (const c of need('KS')) {
    // "Allen County (Incl. Single Audit) - 2024"; consolidated governments: "Unified Greeley County - 2024",
    // "Unified Government of Wyandotte County and Kansas City, Kansas - 2025".
    const mine = files.map((f) => ({ ...f, m: f.title.match(/^(?:Unified (?:Government of )?)?(.+?) County(?:\/KC| and Kansas City(?:, Kansas)?)?( \(([^)]*)\))? - (\d{4})$/) }))
      .filter((f) => f.m && normName(f.m[1]) === normName(short(c)) && +f.m[4] >= 2023)
      .sort((a, b) => +b.m[4] - +a.m[4]);
    let done = false;
    for (const f of mine) {
      const url = site + f.href;
      if (!(await reachable(url))) continue;
      const single = /single audit/i.test(f.m[3] || '') ? ', with its federal single audit' : '';
      const unified = /^Unified/.test(f.title) ? `audit of the ${f.title.replace(/ \(.*$| - \d{4}$/g, '').replace(/^Unified Greeley County$/, 'unified government of Greeley County')}` : 'county’s audit';
      put(c, 'yes', `The Kansas Department of Administration posts the ${unified} for ${yearEnding(12, 31, f.m[4])}${single}, as filed with the state.`, url);
      done = true;
      break;
    }
    if (!done) skip(c, 'no county audit filed for 2023 or later');
  }
}

// ---------- IL: Comptroller, Local Government Warehouse ----------

async function il() {
  const site = 'https://illinoiscomptroller.gov';
  const wh = `${site}/constituent-services/local-government/local-government-warehouse`;
  out.sources.il_ioc = { agency: 'Illinois Comptroller', title: 'Local Government Warehouse: annual audits filed with the annual financial report', as_of: TODAY, source_page: wh };
  for (const c of need('IL')) {
    // The warehouse spells some names without a space ("Dewitt"), so try both spellings.
    let opts = [];
    for (const term of [...new Set([short(c), short(c).replace(/\s+/g, '')])]) {
      opts = opts.concat(await get(`${site}/ioc/remoteData?component=Queries/LocalGoveWarehouseSearchService&method=getCounties&term=${encodeURIComponent(term)}`, { json: true }) || []);
    }
    const hit = opts.map((o) => o.match(/^(.+?) County\s+-\s+(\d{3}\/000\/00)$/)).find((m) => m && normName(m[1]) === normName(short(c)));
    if (!hit) { skip(c, 'county not found in the warehouse'); continue; }
    const p = await get(`${wh}/landingpage?code=${hit[2]}&searchtype=AuditSearch`);
    const sec = (p.match(/id="AnnualAudits"([\s\S]*?)<\/div>/) || [])[1] || '';
    const years = [...sec.matchAll(/<p class="files-years">FY: (\d{4})<\/p>\s*<ul[^>]*>([\s\S]*?)<\/ul>/g)]
      .map((m) => ({ fy: +m[1], link: (m[2].match(/href="(https:\/\/files\.illinoiscomptroller\.gov\/[^"]+\.pdf)"/i) || [])[1] }))
      .filter((y) => y.link && y.fy >= 2023).sort((a, b) => b.fy - a.fy);
    let done = false;
    for (const y of years) {
      if (!(await reachable(y.link))) continue;
      put(c, 'yes', `The Illinois Comptroller posts the county’s audit for fiscal year ${y.fy}, filed with its annual financial report.`, y.link);
      done = true;
      break;
    }
    if (!done) skip(c, 'no audit file for fiscal 2023 or later');
  }
}

// ---------- SD: Department of Legislative Audit ----------

async function sd() {
  const page = 'https://legislativeaudit.sd.gov/reports/reports.aspx';
  out.sources.sd_dla = { agency: 'South Dakota Department of Legislative Audit', title: 'Reports: county audit reports', as_of: TODAY, source_page: page };
  const s = await get(page);
  const rows = [...s.matchAll(/<a[^>]*href="((?:\/reports\/)?County\/[^"]+\.pdf)"[^>]*>([\s\S]*?)<\/a>/gi)].map((m) => {
    const t = strip(m[2]).match(/^(.+?) (\d{4})(?: & (\d{4}))?$/);
    return t && { href: m[1], name: t[1], y: +t[2], y2: t[3] ? +t[3] : null };
  }).filter(Boolean);
  if (!rows.length) throw new Error('SD: no county reports listed');
  for (const c of need('SD')) {
    const mine = rows.filter((r) => normName(r.name) === normName(short(c)) && r.y >= 2023).sort((a, b) => b.y - a.y);
    let done = false;
    for (const r of mine) {
      const url = new URL(r.href.replace(/ /g, '%20'), page).toString();
      if (!(await reachable(url))) continue;
      const period = r.y2 ? `the two years ending December 31, ${r.y}` : yearEnding(12, 31, r.y);
      put(c, 'yes', `The South Dakota Department of Legislative Audit posts the county’s audit for ${period}.`, url);
      done = true;
      break;
    }
    if (!done) skip(c, 'no county audit for 2023 or later');
  }
}

// ---------- AZ: Auditor General ----------

async function az() {
  const site = 'https://www.azauditor.gov';
  const page = `${site}/reports-publications/counties`;
  out.sources.az_oag = { agency: 'Arizona Auditor General', title: 'Reports and publications: counties (annual financial related reports)', as_of: TODAY, source_page: page };
  const form = await get(page);
  const sel = (form.match(/name="field_counties_target_id"[^>]*>([\s\S]*?)<\/select>/) || [])[1] || '';
  const ids = new Map([...sel.matchAll(/<option value="(\d+)">([^<]+)<\/option>/g)].map((m) => [normName(unent(m[2])), m[1]]));
  for (const c of need('AZ')) {
    const id = ids.get(normName(short(c)));
    if (!id) { skip(c, 'county not in the report filter'); continue; }
    const s = await get(`${page}?field_counties_target_id=${id}`);
    // One row per report: "<County> / June 30, 2025 / Annual Financial Related Reports", then its tags and summary.
    const parts = s.slice(s.indexOf('view-content')).split('<div class="views-row">').slice(1);
    const reps = parts.map((p) => {
      const h = p.match(/<a href="([^"]*)"[^>]*>\s*([^<]*?) \/ ([A-Z][a-z]+) (\d+), (\d{4}) \/ Annual Financial Related Reports</);
      const text = strip(p);
      return h && { href: h[1], who: h[2].trim(), m: MONTHS.indexOf(h[3]) + 1, d: +h[4], y: +h[5], text };
    }).filter((r) => r && normName(r.who) === normName(short(c))).sort((a, b) => b.y - a.y);
    const r = reps[0];
    if (!r || r.y < 2023) { skip(c, 'no annual financial report entry for fiscal 2023 or later'); continue; }
    const url = new URL(r.href, site).toString();
    const notFiled = r.text.match(/is not in compliance with Arizona law[^.]*has not completed and submitted its (fiscal years? [^.]*?) audited financial statements/);
    if (notFiled) {
      put(c, 'no', `The Arizona Auditor General reports that ${display(c)} has not completed and submitted its ${notFiled[1]} audited financial statements, as state law requires.`, url);
    } else if (/Financial Audit/.test(r.text)) {
      put(c, 'yes', `The Arizona Auditor General posts the county’s financial audit for ${yearEnding(r.m, r.d, r.y)}.`, url);
    } else skip(c, `latest entry (fiscal ${r.y}) is not a financial audit`);
  }
}

// ---------- FL: Auditor General, audit reports filed by counties ----------

async function fl() {
  const site = 'https://flauditor.gov/pages/';
  const page = site + 'counties_efiles.html';
  out.sources.fl_ag = { agency: 'Florida Auditor General', title: 'Reports submitted to the Auditor General: county audit reports', as_of: TODAY, source_page: page };
  const idx = await get(page);
  const pages = new Map([...idx.matchAll(/href="(county_efile%20pages\/[^"]+\.htm)">([^<]+)</g)].map((m) => [normName(unent(m[2])), m[1]]));
  for (const c of need('FL')) {
    const href = pages.get(normName(short(c)));
    if (!href) { skip(c, 'county not on the Auditor General list'); continue; }
    const s = await get(site + href);
    // "2024-25 Fiscal Year ... Original Report" (Florida county years end September 30).
    const reps = [...s.matchAll(/(\d{4})-(\d{2}) Fiscal Year[\s\S]*?href="([^"]+\.pdf)"/g)]
      .map((m) => ({ y: +m[1] + 1, href: m[3] })).filter((r) => r.y >= 2023).sort((a, b) => b.y - a.y);
    let done = false;
    for (const r of reps) {
      const url = new URL(r.href, site + href).toString();
      if (!(await reachable(url))) continue;
      put(c, 'yes', `The Florida Auditor General posts the county’s audit report for ${yearEnding(9, 30, r.y)}, as filed by the county.`, url);
      done = true;
      break;
    }
    if (!done) skip(c, 'no audit report for fiscal 2023 or later');
  }
}

// ---------- MN: Office of the State Auditor ----------

async function mn() {
  const site = 'https://www.osa.state.mn.us';
  const page = `${site}/audit-resources/reports/audit-reports/`;
  out.sources.mn_osa = { agency: 'Minnesota Office of the State Auditor', title: 'Audit reports: county financial statement audits', as_of: TODAY, source_page: page };
  const s = await get(page);
  const rows = [...s.matchAll(/href="(\/media\/[^"]+\.pdf)">([^<]+)</g)].map((m) => {
    const t = unent(m[2]).trim().match(/^(.+?) County (Financial Statements(?: and Management Letter)?|Financial and Compliance Report) - (\d{2})\/(\d{2})\/(\d{2})$/);
    return t && { href: m[1], name: t[1], m: +t[3], d: +t[4], y: 2000 + +t[5] };
  }).filter(Boolean);
  for (const c of need('MN')) {
    const mine = rows.filter((r) => normName(r.name) === normName(short(c)) && r.y >= 2023).sort((a, b) => b.y - a.y);
    const r = mine[0];
    if (!r) { skip(c, 'no county financial statement audit for 2023 or later'); continue; }
    const url = site + r.href;
    if (!(await reachable(url))) { skip(c, `report ${r.href} does not open`); continue; }
    put(c, 'yes', `The Minnesota State Auditor posts its audit of the county’s financial statements for ${yearEnding(r.m, r.d, r.y)}.`, url);
  }
}

// ---------- run ----------

(async () => {
  const sources = { ia, ne, in: inSboa, va, ks, il, sd, az, fl, mn };
  const failed = [];
  for (const [k, fn] of Object.entries(sources)) {
    try { await fn(); console.error(`${k}: done`); } catch (e) { failed.push(`${k}: ${e.message}`); console.error(`${k}: FAILED ${e.message}`); }
  }
  const sorted = {};
  for (const g of Object.keys(out.counties).sort()) sorted[g] = out.counties[g];
  out.counties = sorted;
  fs.writeFileSync(OUT, JSON.stringify(out, null, 1) + '\n');
  console.log(`wrote ${path.relative(ROOT, OUT)}: ${Object.keys(out.counties).length} counties`);
  for (const k of Object.keys(counts).sort()) console.log(`  ${k}: ${counts[k]}`);
  if (skipped.length) { console.log(`skipped (${skipped.length}):`); for (const s of skipped) console.log('  ' + s); }
  if (failed.length) { console.log('FAILED sources:'); for (const f of failed) console.log('  ' + f); process.exitCode = 1; }
})();
